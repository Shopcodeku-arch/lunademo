import { useSyncExternalStore } from 'react';

/** Penyimpanan lokal Perpustakaan: favorit, progres baca, dan preferensi (aman bila localStorage diblokir). */

const KEY = 'luna:library:v1';

type Lang = 'id' | 'en';
type Sort = 'popular' | 'latest' | 'new';

export interface KomikFav {
  id: string;
  title: string;
  cover?: string;
  /** Bahasa saat disimpan: komik English harus dibuka lagi dengan bab English. */
  lang?: Lang;
}
export interface KomikProgress {
  chapterId: string;
  label: string;
  at: number;
  lang?: Lang;
}

export interface LibraryState {
  favKomik: Record<string, KomikFav>;
  favDongeng: string[];
  progressKomik: Record<string, KomikProgress & { title?: string; cover?: string }>;
  readDongeng: Record<string, number>;
  fontSize: number;
  /** Bab / komik yang gambarnya gagal dimuat: id -> waktu kedaluwarsa. Disembunyikan sementara. */
  badChapters: Record<string, number>;
  badManga: Record<string, number>;
  /** Pilihan terakhir di katalog komik & pembaca (bertahan antar bab dan antar kunjungan). */
  komikLang: Lang;
  komikSort: Sort;
  komikHq: boolean;
}

const EMPTY: LibraryState = {
  favKomik: {},
  favDongeng: [],
  progressKomik: {},
  readDongeng: {},
  fontSize: 18,
  badChapters: {},
  badManga: {},
  komikLang: 'id',
  komikSort: 'popular',
  komikHq: false,
};

const isRecord = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);

let state: LibraryState = load();
const listeners = new Set<() => void>();

/** Membaca data lama dengan aman: bentuk yang rusak diganti bawaan supaya halaman tidak ikut error. */
function load(): LibraryState {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    if (!raw) return { ...EMPTY };
    const j = JSON.parse(raw);
    if (!isRecord(j)) return { ...EMPTY };
    return {
      favKomik: isRecord(j.favKomik) ? j.favKomik : {},
      favDongeng: Array.isArray(j.favDongeng) ? j.favDongeng.filter((s: unknown): s is string => typeof s === 'string') : [],
      progressKomik: isRecord(j.progressKomik) ? j.progressKomik : {},
      readDongeng: isRecord(j.readDongeng) ? j.readDongeng : {},
      fontSize: Number.isFinite(j.fontSize) ? Math.min(26, Math.max(15, Math.round(j.fontSize))) : EMPTY.fontSize,
      badChapters: isRecord(j.badChapters) ? j.badChapters : {},
      badManga: isRecord(j.badManga) ? j.badManga : {},
      komikLang: j.komikLang === 'en' ? 'en' : 'id',
      komikSort: j.komikSort === 'latest' || j.komikSort === 'new' ? j.komikSort : 'popular',
      komikHq: j.komikHq === true,
    };
  } catch {
    return { ...EMPTY };
  }
}

function notify() {
  listeners.forEach((l) => l());
}

function persist(next: LibraryState) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // penyimpanan penuh / diblokir: tetap simpan di memori selama sesi
  }
  notify();
}

// Tab lain mengubah data perpustakaan: ikut diperbarui
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) {
      state = load();
      notify();
    }
  });
}

function pruneExpired(m: Record<string, number>): Record<string, number> {
  const now = Date.now();
  return Object.fromEntries(Object.entries(m || {}).filter(([, exp]) => exp > now));
}

export const libraryStore = {
  get: () => state,
  subscribe(cb: () => void) {
    listeners.add(cb);
    return () => listeners.delete(cb);
  },
  toggleFavKomik(item: KomikFav) {
    const fav = { ...state.favKomik };
    if (fav[item.id]) delete fav[item.id];
    else fav[item.id] = item;
    persist({ ...state, favKomik: fav });
  },
  toggleFavDongeng(slug: string) {
    const has = state.favDongeng.includes(slug);
    persist({ ...state, favDongeng: has ? state.favDongeng.filter((s) => s !== slug) : [...state.favDongeng, slug] });
  },
  saveKomikProgress(mangaId: string, p: KomikProgress & { title?: string; cover?: string }) {
    const old = state.progressKomik[mangaId];
    // Tidak perlu menulis ulang bila isinya sama (hanya waktu yang berubah dalam hitungan detik)
    if (
      old &&
      old.chapterId === p.chapterId &&
      old.label === p.label &&
      old.lang === p.lang &&
      old.title === p.title &&
      old.cover === p.cover &&
      p.at - old.at < 60_000
    ) {
      return;
    }
    persist({ ...state, progressKomik: { ...state.progressKomik, [mangaId]: p } });
  },
  markDongengRead(slug: string) {
    persist({ ...state, readDongeng: { ...state.readDongeng, [slug]: Date.now() } });
  },
  markBadChapter(id: string, ttlMs = 12 * 3600_000) {
    persist({ ...state, badChapters: { ...pruneExpired(state.badChapters), [id]: Date.now() + ttlMs } });
  },
  unmarkBadChapter(id: string) {
    if (!state.badChapters[id]) return;
    const next = { ...state.badChapters };
    delete next[id];
    persist({ ...state, badChapters: next });
  },
  markBadManga(id: string, ttlMs = 12 * 3600_000) {
    if ((state.badManga[id] || 0) > Date.now()) return;
    persist({ ...state, badManga: { ...pruneExpired(state.badManga), [id]: Date.now() + ttlMs } });
  },
  setFontSize(size: number) {
    persist({ ...state, fontSize: Math.min(26, Math.max(15, Math.round(size))) });
  },
  setKomikPrefs(p: { lang?: Lang; sort?: Sort }) {
    persist({ ...state, komikLang: p.lang ?? state.komikLang, komikSort: p.sort ?? state.komikSort });
  },
  setKomikHq(on: boolean) {
    persist({ ...state, komikHq: on });
  },
};

export function useLibraryState(): LibraryState {
  return useSyncExternalStore(libraryStore.subscribe, libraryStore.get, libraryStore.get);
}
