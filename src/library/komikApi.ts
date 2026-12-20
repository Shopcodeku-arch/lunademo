/** Klien API komik Luna (/api/library/komik...). Respons detail di-cache selama sesi. */

export type KomikLang = 'id' | 'en';
export type KomikSort = 'popular' | 'latest' | 'new';

export interface KomikItem {
  id: string;
  title: string;
  description: string;
  cover?: string;
  status?: string;
  year?: number | null;
  tags: string[];
  author?: string;
}

export interface KomikChapter {
  id: string;
  chapter: string | null;
  volume: string | null;
  title: string;
  pages: number;
  publishAt: string;
  group?: string;
  /** Versi lain dari bab yang sama (grup berbeda), dipakai bila versi utama gagal dimuat. */
  alts?: Array<{ id: string; group?: string; pages: number }>;
}

export interface KomikList {
  items: KomikItem[];
  total: number;
  offset: number;
  limit: number;
}

export interface KomikDetail {
  manga: KomikItem;
  chapters: KomikChapter[];
  lang: KomikLang;
  fallbackLang?: KomikLang;
}

/** Alamat proxy gambar komik untuk cadangan jika CDN MangaDex diblokir jaringan pengguna. */
export function komikProxyUrl(url: string): string {
  return `/api/library/komik/img?url=${encodeURIComponent(url)}`;
}

export interface KomikPages {
  mangaId?: string;
  chapter: string | null;
  title: string;
  pages: string[];
  pagesHQ: string[];
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { signal });
  } catch (err: any) {
    if (err?.name === 'AbortError') throw err;
    throw new Error('Tidak bisa terhubung ke server Luna. Periksa koneksi internet lalu coba lagi.');
  }
  const data: any = await res.json().catch(() => null);
  if (!res.ok || !data) {
    if (res.status === 404 && !data) {
      throw new Error('Server komik Luna belum aktif (404). Pastikan folder api/ ikut ter-deploy.');
    }
    const err: any = new Error(data?.error || `Server membalas HTTP ${res.status}.`);
    err.broken = Boolean(data?.broken); // bab terbukti rusak (gambar tidak dapat dimuat)
    throw err;
  }
  return data as T;
}

/** Permintaan yang dipakai bersama (cache) tidak ikut dibatalkan saat satu pemakainya pergi: hanya penantinya yang berhenti menunggu. */
function withSignal<T>(p: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return p;
  const aborted = () => new DOMException('Aborted', 'AbortError');
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) return reject(aborted());
    const onAbort = () => reject(aborted());
    signal.addEventListener('abort', onAbort, { once: true });
    p.then(
      (v) => {
        signal.removeEventListener('abort', onAbort);
        resolve(v);
      },
      (e) => {
        signal.removeEventListener('abort', onAbort);
        reject(e);
      }
    );
  });
}

const DETAIL_TTL = 10 * 60_000;
// Alamat gambar bab dari server gambar MangaDex hanya berlaku sebentar; simpan secukupnya agar bolak-balik antar bab terasa cepat
const CHAPTER_TTL = 8 * 60_000;

interface Cached<T> {
  at: number;
  p: Promise<T>;
  value?: T;
}
const detailCache = new Map<string, Cached<KomikDetail>>();
const chapterCache = new Map<string, Cached<KomikPages>>();

/** Batasi jumlah cache supaya sesi baca yang panjang tidak menumpuk memori (yang tertua dibuang dulu). */
function trimCache<T>(m: Map<string, Cached<T>>, max: number) {
  while (m.size > max) {
    const oldest = m.keys().next().value;
    if (oldest === undefined) break;
    m.delete(oldest);
  }
}

export const komikApi = {
  list(
    p: { q?: string; sort?: KomikSort; lang?: KomikLang; offset?: number; limit?: number },
    signal?: AbortSignal
  ) {
    const params = new URLSearchParams();
    if (p.q) params.set('q', p.q);
    params.set('sort', p.sort || 'popular');
    params.set('lang', p.lang || 'id');
    params.set('offset', String(p.offset || 0));
    params.set('limit', String(p.limit || 24));
    return getJson<KomikList>(`/api/library/komik?${params.toString()}`, signal);
  },

  detail(id: string, lang: KomikLang = 'id', signal?: AbortSignal): Promise<KomikDetail> {
    const key = `${id}|${lang}`;
    let entry = detailCache.get(key);
    if (!entry || Date.now() - entry.at > DETAIL_TTL) {
      const fresh: Cached<KomikDetail> = {
        at: Date.now(),
        p: getJson<KomikDetail>(`/api/library/komik/${id}?lang=${lang}`).then(
          (d) => {
            fresh.value = d;
            return d;
          },
          (e) => {
            if (detailCache.get(key) === fresh) detailCache.delete(key); // jangan cache kegagalan
            throw e;
          }
        ),
      };
      detailCache.delete(key); // urutan sisip diperbarui
      detailCache.set(key, fresh);
      trimCache(detailCache, 30);
      entry = fresh;
    }
    return withSignal(entry.p, signal);
  },

  /** Detail yang sudah pernah dimuat (tanpa menunggu jaringan), untuk tampilan awal yang langsung terisi. */
  peekDetail(id: string, lang: KomikLang = 'id'): KomikDetail | null {
    const entry = detailCache.get(`${id}|${lang}`);
    return entry && Date.now() - entry.at <= DETAIL_TTL ? entry.value ?? null : null;
  },

  /** Daftar halaman bab. `fresh` = lewati cache dan minta server gambar baru (setelah gambar gagal dimuat). */
  chapter(chapterId: string, signal?: AbortSignal, fresh = false): Promise<KomikPages> {
    let entry = chapterCache.get(chapterId);
    if (fresh || !entry || Date.now() - entry.at > CHAPTER_TTL) {
      const created: Cached<KomikPages> = {
        at: Date.now(),
        p: getJson<KomikPages>(`/api/library/komik/chapter/${chapterId}`).then(
          (c) => {
            created.value = c;
            return c;
          },
          (e) => {
            if (chapterCache.get(chapterId) === created) chapterCache.delete(chapterId);
            throw e;
          }
        ),
      };
      chapterCache.delete(chapterId);
      chapterCache.set(chapterId, created);
      trimCache(chapterCache, 12);
      entry = created;
    }
    return withSignal(entry.p, signal);
  },
};

/** Penanda rusak: id -> waktu kedaluwarsa (ms). */
export type BadMap = Record<string, number>;
export const isBad = (bad: BadMap, id: string) => (bad[id] || 0) > Date.now();

/** Buang bab rusak dari daftar; bila versi utama rusak, versi alternatif yang sehat dipromosikan. */
export function dropBadChapters(chapters: KomikChapter[], bad: BadMap): KomikChapter[] {
  const out: KomikChapter[] = [];
  for (const c of chapters) {
    const cands = [{ id: c.id, group: c.group, pages: c.pages }, ...(c.alts || [])].filter((x) => !isBad(bad, x.id));
    if (!cands.length) continue;
    const [first, ...rest] = cands;
    out.push({ ...c, id: first.id, group: first.group, pages: first.pages, alts: rest.length ? rest : undefined });
  }
  return out;
}

/** Label pendek (untuk dropdown): "Bab 12" / "Oneshot". */
export function chapterShort(c: Pick<KomikChapter, 'chapter'>): string {
  return c.chapter != null ? `Bab ${c.chapter}` : 'Oneshot';
}

export function chapterLabel(c: Pick<KomikChapter, 'chapter' | 'title'>): string {
  const n = c.chapter != null ? `Bab ${c.chapter}` : 'Oneshot';
  return c.title ? `${n}: ${c.title}` : n;
}
