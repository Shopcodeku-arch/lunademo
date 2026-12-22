import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, ArrowRight, ArrowUpDown, Bookmark, Loader2, RefreshCw, Search, X } from 'lucide-react';
import { LibraryIcon } from '../components/icons/LumiIcons';
import { Link, navigate } from '../utils/router';
import { setPageMeta } from '../utils/pageMeta';
import {
  KomikChapter,
  KomikDetail,
  KomikItem,
  KomikLang,
  KomikPages,
  KomikSort,
  chapterLabel,
  chapterShort,
  dropBadChapters,
  isBad,
  komikApi,
  komikProxyUrl,
} from './komikApi';
import { libraryStore, useLibraryState } from './libraryStorage';

const EASE = [0.16, 1, 0.3, 1] as const;

const CATALOG_TTL = 5 * 60_000;
const catalogCache = new Map<string, { items: KomikItem[]; total: number; at: number }>();
const catalogKey = (q: string, sort: KomikSort, lang: KomikLang) => `${q}|${sort}|${lang}`;
let lastQuery = '';

const CREDIT =
  'Data dan gambar komik bersumber dari MangaDex. Hak cipta karya ada pada pembuat dan penerbitnya masing-masing.';

const langQuery = (lang: KomikLang) => (lang === 'en' ? '?lang=en' : '');
const parseLang = (search: string): KomikLang => (new URLSearchParams(search).get('lang') === 'en' ? 'en' : 'id');

/* ------------------------------ Bagian kecil ------------------------------ */

const Cover: React.FC<{ src?: string; alt: string; className?: string }> = ({ src, alt, className = '' }) => {
  const [mode, setMode] = useState<'direct' | 'proxy' | 'failed'>('direct');
  useEffect(() => setMode('direct'), [src]);
  if (!src || mode === 'failed') {
    return (
      <div className={`grid place-items-center bg-[#0d0e14] text-neutral-600 ${className}`}>
        <LibraryIcon className="h-7 w-7" />
      </div>
    );
  }
  const resolved = mode === 'proxy' ? komikProxyUrl(src) : src;
  return (
    <img
      src={resolved}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setMode((m) => (m === 'direct' ? 'proxy' : 'failed'))}
      className={`bg-[#0d0e14] object-cover ${className}`}
    />
  );
};

const ErrorBox: React.FC<{ message: string; onRetry?: () => void }> = ({ message, onRetry }) => (
  <div role="alert" className="mx-auto mt-10 max-w-md rounded-xl border border-white/[0.12] bg-[#0b0c12] p-5 text-center">
    <p className="text-sm leading-relaxed text-neutral-200">{message}</p>
    {onRetry && (
      <button
        onClick={onRetry}
        className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-xs font-medium text-neutral-950 transition hover:bg-neutral-200 active:scale-95"
      >
        <RefreshCw className="h-3.5 w-3.5" /> Coba lagi
      </button>
    )}
  </div>
);

const Credit: React.FC = () => (
  <p className="mt-14 border-t border-white/[0.08] pt-5 text-xs leading-relaxed text-neutral-500">{CREDIT}</p>
);

const KomikCard: React.FC<{ item: KomikItem; lang: KomikLang; delay?: number }> = ({ item, lang, delay = 0 }) => (
  <motion.div
    initial={{ opacity: 0, y: 14 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.45, delay, ease: EASE }}
  >
    <Link
      to={`/perpustakaan/komik/${item.id}${langQuery(lang)}`}
      className="group block rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
    >
      <div className="relative aspect-[2/3] overflow-hidden rounded-xl border border-white/[0.09] bg-[#0d0e14] transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:-translate-y-1.5 group-hover:border-white/[0.26] group-hover:shadow-[0_18px_36px_-18px_rgba(255,255,255,0.22)]">
        <Cover
          src={item.cover}
          alt={`Sampul ${item.title}`}
          className="h-full w-full transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.03]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-black/30 via-transparent to-white/[0.08] opacity-0 transition-opacity duration-300 group-hover:opacity-100"
        />
      </div>
      <h3 className="mt-3 line-clamp-2 text-[14px] font-medium leading-snug text-neutral-100 transition-colors group-hover:text-white">
        {item.title}
      </h3>
      {item.tags.length > 0 && (
        <p className="mt-1 truncate text-xs text-neutral-500">{item.tags.slice(0, 2).join(' · ')}</p>
      )}
    </Link>
  </motion.div>
);

const SkeletonGrid: React.FC<{ n?: number }> = ({ n = 8 }) => (
  <div className="mt-8 grid grid-cols-2 gap-x-5 gap-y-9 sm:grid-cols-3 lg:grid-cols-4" aria-hidden="true">
    {Array.from({ length: n }, (_, i) => (
      <div key={i}>
        <div className="aspect-[2/3] animate-pulse rounded-xl bg-white/[0.05]" />
        <div className="mt-3 h-3 w-4/5 animate-pulse rounded bg-white/[0.06]" />
        <div className="mt-1.5 h-2.5 w-1/2 animate-pulse rounded bg-white/[0.04]" />
      </div>
    ))}
  </div>
);

/* ------------------------------ Katalog ------------------------------ */

const SORTS: Array<{ key: KomikSort; label: string }> = [
  { key: 'popular', label: 'Populer' },
  { key: 'latest', label: 'Terbaru' },
  { key: 'new', label: 'Baru' },
];

export const KomikCatalog: React.FC = () => {
  const lib = useLibraryState();
  const [tab, setTab] = useState<'jelajah' | 'favorit'>('jelajah');
  const [qInput, setQInput] = useState(lastQuery);
  const [q, setQ] = useState(lastQuery);
  const sort = lib.komikSort;
  const lang = lib.komikLang;
  const setSort = (s: KomikSort) => libraryStore.setKomikPrefs({ sort: s });
  const setLang = (l: KomikLang) => libraryStore.setKomikPrefs({ lang: l });
  const initial = catalogCache.get(catalogKey(lastQuery, sort, lang));
  const [items, setItems] = useState<KomikItem[]>(() => initial?.items ?? []);
  const [total, setTotal] = useState(() => initial?.total ?? 0);
  const [loading, setLoading] = useState(() => !initial);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const genRef = useRef(0);
  const retryRef = useRef(0);

  useEffect(() => {
    setPageMeta({
      title: 'Baca Komik Online Gratis Bahasa Indonesia | Perpustakaan Lumi',
      description:
        'Baca komik online gratis dalam bahasa Indonesia di Perpustakaan Lumi. Cari judul, simpan favorit, dan lanjutkan membaca dari bab terakhir.',
      path: '/perpustakaan/komik',
    });
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      const next = qInput.trim();
      lastQuery = next;
      setQ(next);
    }, 450);
    return () => clearTimeout(t);
  }, [qInput]);

  useEffect(() => {
    if (tab !== 'jelajah') return;
    const gen = ++genRef.current;
    const key = catalogKey(q, sort, lang);
    const forced = retryRef.current !== retry;
    retryRef.current = retry;
    setError(null);

    const cached = forced ? undefined : catalogCache.get(key);
    if (cached && Date.now() - cached.at < CATALOG_TTL) {
      setItems(cached.items);
      setTotal(cached.total);
      setLoading(false);
      return;
    }

    const ctrl = new AbortController();
    setLoading(true);
    setItems([]);
    komikApi
      .list({ q, sort, lang, offset: 0 }, ctrl.signal)
      .then((r) => {
        if (gen !== genRef.current) return;
        setItems(r.items);
        setTotal(r.total);
        catalogCache.set(key, { items: r.items, total: r.total, at: Date.now() });
      })
      .catch((e) => {
        if (e?.name !== 'AbortError' && gen === genRef.current) setError(e.message);
      })
      .finally(() => {
        if (gen === genRef.current) setLoading(false);
      });
    return () => ctrl.abort();
  }, [q, sort, lang, tab, retry]);

  const loadMore = useCallback(async () => {
    const gen = genRef.current;
    setLoading(true);
    setError(null);
    try {
      const r = await komikApi.list({ q, sort, lang, offset: items.length });
      if (gen !== genRef.current) return;
      const seen = new Set(items.map((p) => p.id));
      const merged = [...items, ...r.items.filter((x) => !seen.has(x.id))];
      const nextTotal = merged.length === items.length ? merged.length : r.total;
      setItems(merged);
      setTotal(nextTotal);
      catalogCache.set(catalogKey(q, sort, lang), { items: merged, total: nextTotal, at: Date.now() });
    } catch (e: any) {
      if (gen === genRef.current) setError(e.message);
    } finally {
      if (gen === genRef.current) setLoading(false);
    }
  }, [q, sort, lang, items]);

  const visibleItems = useMemo(() => items.filter((it) => !isBad(lib.badManga, it.id)), [items, lib.badManga]);
  const favs = Object.values(lib.favKomik);
  const continueList = useMemo(
    () =>
      Object.entries(lib.progressKomik)
        .sort((a, b) => b[1].at - a[1].at)
        .slice(0, 4),
    [lib.progressKomik]
  );

  return (
    <div>
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.48, ease: EASE }}
      >
        <nav aria-label="Navigasi" className="mb-4 text-xs text-neutral-500">
          <Link to="/perpustakaan" className="transition-colors hover:text-white">Perpustakaan</Link>
          <span className="mx-1.5" aria-hidden="true">/</span>
          <span className="text-neutral-300">Komik</span>
        </nav>

        <header className="max-w-xl">
          <h1 className="text-3xl font-semibold tracking-[-0.03em] text-white sm:text-4xl">Komik</h1>
          <p className="mt-2.5 text-[15px] leading-relaxed text-neutral-400">
            Katalog komik ramah keluarga. Cari judul, simpan favorit, dan lanjutkan membaca tepat dari bab terakhir.
          </p>
        </header>
      </motion.div>

      {continueList.length > 0 && (
        <section className="mt-8" aria-label="Lanjutkan membaca">
          <h2 className="text-[11px] font-medium tracking-[0.16em] text-neutral-500 uppercase">Lanjutkan membaca</h2>
          <div className="mt-3 grid gap-x-6 divide-y divide-white/[0.07] border-y border-white/[0.08] sm:grid-cols-2 sm:divide-y-0">
            {continueList.map(([id, p], i) => (
              <Link
                key={id}
                to={`/perpustakaan/komik/${id}/${p.chapterId}${langQuery(p.lang || 'id')}`}
                className={`group flex items-center gap-3.5 py-3.5 transition-colors ${i >= 2 ? 'sm:border-t sm:border-white/[0.07]' : ''}`}
              >
                <Cover src={p.cover} alt="" className="h-14 w-10 shrink-0 rounded-md border border-white/[0.09]" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-neutral-100 group-hover:text-white">{p.title || 'Komik'}</span>
                  <span className="mt-0.5 block truncate text-xs text-neutral-500">{p.label}</span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-neutral-600 transition-all duration-200 group-hover:translate-x-1 group-hover:text-white" />
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Bar tab underline animasi + filter monokrom */}
      <div className="mt-8 flex flex-col gap-4 border-b border-white/[0.08] pb-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex items-center gap-6" role="tablist" aria-label="Tampilan komik">
          {(['jelajah', 'favorit'] as const).map((key) => {
            const active = tab === key;
            return (
              <button
                key={key}
                role="tab"
                aria-selected={active}
                onClick={() => setTab(key)}
                className={`relative -mb-[13px] pb-3 text-[13px] font-medium whitespace-nowrap transition-colors ${
                  active ? 'text-white' : 'text-neutral-500 hover:text-neutral-200'
                }`}
              >
                {key === 'jelajah' ? 'Jelajahi' : `Favorit${favs.length ? ` (${favs.length})` : ''}`}
                {active && (
                  <motion.span
                    layoutId="komik-tab-line"
                    transition={{ duration: 0.28, ease: EASE }}
                    className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-white"
                  />
                )}
              </button>
            );
          })}
        </div>

        {tab === 'jelajah' && (
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500" />
              <input
                type="search"
                value={qInput}
                onChange={(e) => setQInput(e.target.value)}
                placeholder="Cari judul komik…"
                aria-label="Cari judul komik"
                className="h-9 w-full rounded-lg border border-white/[0.09] bg-[#0b0c12] pl-9 pr-8 text-sm text-neutral-100 outline-none placeholder:text-neutral-500 transition-colors focus:border-white/30 [&::-webkit-search-cancel-button]:hidden"
              />
              {qInput && (
                <button
                  type="button"
                  onClick={() => setQInput('')}
                  aria-label="Hapus pencarian"
                  className="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded text-neutral-400 transition-colors hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center rounded-lg border border-white/[0.09] bg-[#0b0c12] p-0.5 text-xs">
              {SORTS.map((s) => (
                <button
                  key={s.key}
                  onClick={() => setSort(s.key)}
                  disabled={!!q}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors disabled:opacity-40 ${
                    sort === s.key && !q ? 'bg-white text-neutral-950' : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            <div className="flex items-center rounded-lg border border-white/[0.09] bg-[#0b0c12] p-0.5 text-xs" role="group" aria-label="Bahasa komik">
              {(['id', 'en'] as const).map((l) => (
                <button
                  key={l}
                  onClick={() => setLang(l)}
                  className={`rounded-md px-2.5 py-1 font-medium uppercase transition-colors ${
                    lang === l ? 'bg-white text-neutral-950' : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {tab === 'favorit' ? (
        favs.length === 0 ? (
          <p className="mt-16 text-center text-sm text-neutral-500">Belum ada komik favorit. Ketuk Simpan di halaman komik.</p>
        ) : (
          <div className="mt-8 grid grid-cols-2 gap-x-5 gap-y-9 sm:grid-cols-3 lg:grid-cols-4">
            {favs.map((f, i) => (
              <KomikCard
                key={f.id}
                item={{ id: f.id, title: f.title, cover: f.cover, description: '', tags: [] }}
                lang={f.lang || 'id'}
                delay={Math.min(i * 0.03, 0.24)}
              />
            ))}
          </div>
        )
      ) : error && items.length === 0 ? (
        <ErrorBox message={error} onRetry={() => setRetry((n) => n + 1)} />
      ) : loading && items.length === 0 ? (
        <SkeletonGrid />
      ) : visibleItems.length === 0 ? (
        <p className="mt-16 text-center text-sm text-neutral-500">Tidak ada komik yang cocok{q ? ` dengan “${q}”` : ''}.</p>
      ) : (
        <>
          <div className="mt-8 grid grid-cols-2 gap-x-5 gap-y-9 sm:grid-cols-3 lg:grid-cols-4">
            {visibleItems.map((it, i) => (
              <KomikCard key={it.id} item={it} lang={lang} delay={Math.min((i % 8) * 0.03, 0.21)} />
            ))}
          </div>
          {error && <ErrorBox message={error} onRetry={loadMore} />}
          {items.length < total && !error && (
            <div className="mt-10 flex justify-center">
              <button
                onClick={loadMore}
                disabled={loading}
                className="inline-flex items-center gap-2 rounded-lg border border-white/[0.12] bg-[#0b0c12] px-5 py-2.5 text-sm font-medium text-neutral-200 transition-colors hover:border-white/30 hover:text-white disabled:opacity-60"
              >
                {loading && <Loader2 className="h-4 w-4 animate-spin" />} Muat lebih banyak
              </button>
            </div>
          )}
        </>
      )}
      <Credit />
    </div>
  );
};

/* ------------------------------ Detail komik ------------------------------ */

export const KomikDetailView: React.FC<{ id: string; search: string }> = ({ id, search }) => {
  const lang = parseLang(search);
  const lib = useLibraryState();
  const [data, setData] = useState<KomikDetail | null>(() => komikApi.peekDetail(id, lang));
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [newestFirst, setNewestFirst] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (data && dropBadChapters(data.chapters, lib.badChapters).length === 0) libraryStore.markBadManga(id);
  }, [data, lib.badChapters, id]);

  useEffect(() => {
    const ctrl = new AbortController();
    setError(null);
    komikApi
      .detail(id, lang, ctrl.signal)
      .then((d) => {
        if (ctrl.signal.aborted) return;
        setData(d);
        setPageMeta({
          title: `${d.manga.title} - Baca Komik Online | Perpustakaan Lumi`,
          description: d.manga.description ? d.manga.description.slice(0, 155) : `Baca komik ${d.manga.title} di Perpustakaan Lumi.`,
          path: `/perpustakaan/komik/${id}`,
        });
      })
      .catch((e) => {
        if (e?.name !== 'AbortError' && !ctrl.signal.aborted) setError(e.message);
      });
    return () => ctrl.abort();
  }, [id, lang, retry]);

  if (error) return <ErrorBox message={error} onRetry={() => setRetry((n) => n + 1)} />;

  if (!data) {
    return (
      <div className="animate-pulse" aria-busy="true">
        <div className="flex gap-6">
          <div className="aspect-[2/3] w-36 shrink-0 rounded-xl bg-white/[0.06] sm:w-44" />
          <div className="flex-1 space-y-3 pt-2">
            <div className="h-7 w-3/4 rounded bg-white/[0.06]" />
            <div className="h-3 w-1/3 rounded bg-white/[0.05]" />
            <div className="h-3 w-full rounded bg-white/[0.05]" />
          </div>
        </div>
      </div>
    );
  }

  const { manga } = data;
  const chapters = dropBadChapters(data.chapters, lib.badChapters);
  const isFav = Boolean(lib.favKomik[manga.id]);
  const progress = lib.progressKomik[manga.id];
  const first = chapters[0];
  const shown = newestFirst ? [...chapters].reverse() : chapters;
  const resume = progress && chapters.find((c) => c.id === progress.chapterId);
  const target = resume || first;
  const readLink = target ? `/perpustakaan/komik/${manga.id}/${target.id}${langQuery(lang)}` : null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.48, ease: EASE }}
    >
      <nav aria-label="Navigasi" className="mb-6 text-xs text-neutral-500">
        <Link to="/perpustakaan" className="transition-colors hover:text-white">Perpustakaan</Link>
        <span className="mx-1.5" aria-hidden="true">/</span>
        <Link to="/perpustakaan/komik" className="transition-colors hover:text-white">Komik</Link>
      </nav>

      <div className="flex flex-col gap-6 border-b border-white/[0.08] pb-8 sm:flex-row">
        <Cover
          src={manga.cover}
          alt={`Sampul ${manga.title}`}
          className="aspect-[2/3] w-36 shrink-0 rounded-xl border border-white/[0.12] shadow-[0_20px_50px_-24px_rgba(255,255,255,0.2)] sm:w-44"
        />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold leading-tight tracking-[-0.03em] text-white sm:text-4xl">{manga.title}</h1>
          <p className="mt-2 text-sm text-neutral-400">
            {[manga.author, manga.year, manga.status].filter(Boolean).join(' · ')}
          </p>
          {manga.tags.length > 0 && (
            <p className="mt-2 text-xs leading-relaxed text-neutral-500">{manga.tags.join(' · ')}</p>
          )}
          <div className="mt-5 flex flex-wrap gap-2.5">
            {readLink && (
              <Link
                to={readLink}
                className="inline-flex items-center gap-2 rounded-lg bg-white px-5 py-2.5 text-sm font-medium text-neutral-950 transition-all hover:bg-neutral-200 active:scale-95"
              >
                <LibraryIcon className="h-4 w-4" />
                {resume ? `Lanjutkan ${progress.label}` : 'Mulai membaca'}
              </Link>
            )}
            <button
              onClick={() => libraryStore.toggleFavKomik({ id: manga.id, title: manga.title, cover: manga.cover, lang })}
              aria-pressed={isFav}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.02] px-4 py-2.5 text-sm font-medium text-neutral-200 transition-colors hover:border-white/30 hover:text-white active:scale-95"
            >
              <Bookmark className={`h-4 w-4 ${isFav ? 'fill-white text-white' : ''}`} />
              {isFav ? 'Tersimpan' : 'Simpan'}
            </button>
          </div>
          {manga.description && (
            <div className="mt-6 max-w-2xl">
              <p className={`whitespace-pre-line text-sm leading-relaxed text-neutral-300 ${expanded ? '' : 'line-clamp-4'}`}>
                {manga.description}
              </p>
              {manga.description.length > 260 && (
                <button onClick={() => setExpanded(!expanded)} className="mt-1.5 text-xs font-medium text-neutral-200 underline decoration-white/30 underline-offset-4 hover:text-white">
                  {expanded ? 'Ringkas' : 'Selengkapnya'}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <section className="mt-8" aria-label="Daftar bab">
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
          <h2 className="text-base font-semibold text-white">{chapters.length} bab</h2>
          {chapters.length > 1 && (
            <button
              onClick={() => setNewestFirst(!newestFirst)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-400 transition-colors hover:text-white"
            >
              <ArrowUpDown className="h-3.5 w-3.5" /> {newestFirst ? 'Terbaru dulu' : 'Terlama dulu'}
            </button>
          )}
        </div>

        {chapters.length === 0 ? (
          <div className="mt-6 rounded-xl border border-white/[0.09] bg-[#0b0c12] p-5 text-sm leading-relaxed text-neutral-300">
            <p>
              {data.chapters.length > 0
                ? 'Semua bab komik ini gagal dimuat gambarnya, jadi disembunyikan. Silakan pilih komik lain.'
                : data.fallbackLang
                  ? `Belum ada bab dalam ${lang === 'id' ? 'Bahasa Indonesia' : 'Bahasa Inggris'}, tetapi tersedia dalam ${data.fallbackLang === 'en' ? 'English' : 'Bahasa Indonesia'}.`
                  : `Belum ada bab yang bisa dibaca di sini untuk bahasa ini.${lang === 'id' ? ' Coba pilih EN di halaman katalog.' : ''}`}
            </p>
            {data.fallbackLang && (
              <Link
                to={`/perpustakaan/komik/${manga.id}${langQuery(data.fallbackLang)}`}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-xs font-medium text-neutral-950 transition hover:bg-neutral-200 active:scale-95"
              >
                Buka versi {data.fallbackLang === 'en' ? 'English' : 'Bahasa Indonesia'}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-white/[0.06] border-b border-white/[0.06]">
            {shown.map((c) => {
              const isCurrent = progress?.chapterId === c.id;
              return (
                <li key={c.id}>
                  <Link
                    to={`/perpustakaan/komik/${manga.id}/${c.id}${langQuery(lang)}`}
                    className={`group -mx-2 flex items-center justify-between gap-4 rounded-lg px-2 py-3.5 transition-colors hover:bg-white/[0.04] ${
                      isCurrent ? 'bg-white/[0.06] ring-1 ring-white/[0.1]' : ''
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block break-words text-sm font-medium text-neutral-100 group-hover:text-white">{chapterLabel(c)}</span>
                      <span className="mt-0.5 block text-xs text-neutral-500">
                        {c.pages} halaman{c.group ? ` · ${c.group}` : ''}
                        {c.publishAt ? ` · ${new Date(c.publishAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}
                      </span>
                    </span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-neutral-600 transition-all duration-150 group-hover:translate-x-1 group-hover:text-white" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <Credit />
    </motion.div>
  );
};

/* ------------------------------ Pembaca komik ------------------------------ */

const IMAGE_TIMEOUT_MS = 25000;

function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement ?? null; p; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if (oy === 'auto' || oy === 'scroll') return p;
  }
  return null;
}

const PageImage: React.FC<{ sources: string[]; index: number; gen: number; onAllFailed: (gen: number) => void; onRetry: () => void }> = ({
  sources,
  index,
  gen,
  onAllFailed,
  onRetry,
}) => {
  const [srcIdx, setSrcIdx] = useState(0);
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [visible, setVisible] = useState(index < 2);
  const box = useRef<HTMLDivElement>(null);
  const src = sources[srcIdx];

  useEffect(() => {
    if (visible) return;
    const el = box.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { root: scrollParent(el), rootMargin: '1200px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);

  const failCurrent = useCallback(() => {
    if (srcIdx < sources.length - 1) setSrcIdx((i) => i + 1);
    else {
      setState('error');
      onAllFailed(gen);
    }
  }, [srcIdx, sources.length, onAllFailed, gen]);

  useEffect(() => {
    if (!visible || state !== 'loading' || !src) return;
    const t = setTimeout(failCurrent, IMAGE_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [visible, state, src, failCurrent]);

  return (
    <div ref={box} className={`relative w-full ${state === 'ok' ? '' : 'min-h-[60vh]'}`}>
      {state !== 'ok' && (
        <div className="absolute inset-0 grid place-items-center bg-white/[0.02] px-4 text-center text-xs text-neutral-500">
          {state === 'error' ? (
            <button
              onClick={() => {
                setSrcIdx(0);
                setState('loading');
                onRetry();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#0b0c12] px-4 py-2 text-neutral-200 transition-colors hover:border-white/30 hover:text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Muat ulang halaman {index + 1}
            </button>
          ) : (
            <Loader2 className="h-5 w-5 animate-spin" />
          )}
        </div>
      )}
      {visible && src && state !== 'error' && (
        <img
          key={src}
          src={src}
          alt={`Halaman ${index + 1}`}
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setState('ok')}
          onError={failCurrent}
          className={`mx-auto block h-auto w-full ${state === 'ok' ? '' : 'opacity-0'}`}
        />
      )}
    </div>
  );
};

const sameChapter = (a: KomikChapter, b: KomikChapter) =>
  a.chapter != null ? a.chapter === b.chapter && a.volume === b.volume : a.id === b.id;

export const KomikReader: React.FC<{
  id: string;
  chapterId: string;
  search: string;
  scrollRef: React.RefObject<HTMLDivElement | null>;
}> = ({ id, chapterId, search, scrollRef }) => {
  const lang = parseLang(search);
  const lib = useLibraryState();
  const [pages, setPages] = useState<KomikPages | null>(null);
  const [detail, setDetail] = useState<KomikDetail | null>(() => komikApi.peekDetail(id, lang));
  const [error, setError] = useState<string | null>(null);
  const [brokenErr, setBrokenErr] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);
  const [reload, setReload] = useState(0);
  const [altIdx, setAltIdx] = useState(0);
  const hq = lib.komikHq;
  const setHq = (on: boolean) => libraryStore.setKomikHq(on);
  const [progressPct, setProgressPct] = useState(0);
  const autoRefreshes = useRef(0);
  const handledGen = useRef(-1);
  const reloadRef = useRef(0);
  reloadRef.current = reload;

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const onScroll = () => {
      const max = scroller.scrollHeight - scroller.clientHeight;
      setProgressPct(max > 0 ? Math.min(100, Math.max(0, (scroller.scrollTop / max) * 100)) : 0);
    };
    onScroll();
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, [scrollRef, pages, chapterId]);

  useEffect(() => {
    setAltIdx(0);
    setGaveUp(false);
    setBrokenErr(false);
    autoRefreshes.current = 0;
    handledGen.current = reloadRef.current - 1;
  }, [chapterId]);

  const rawChapters: KomikChapter[] = detail?.chapters || [];
  const visibleChapters = useMemo(() => dropBadChapters(rawChapters, lib.badChapters), [rawChapters, lib.badChapters]);
  const idx = rawChapters.findIndex((c) => c.id === chapterId || c.alts?.some((a) => a.id === chapterId));
  const current = idx >= 0 ? rawChapters[idx] : null;
  const neighbor = (dir: 1 | -1): KomikChapter | null => {
    if (idx < 0) return null;
    for (let i = idx + dir; i >= 0 && i < rawChapters.length; i += dir) {
      const v = visibleChapters.find((x) => sameChapter(x, rawChapters[i]));
      if (v) return v;
    }
    return null;
  };
  const prev = neighbor(-1);
  const next = neighbor(1);
  const altChain = (current?.alts || []).filter((a) => !isBad(lib.badChapters, a.id));
  const effectiveId = altIdx > 0 && altChain[altIdx - 1] ? altChain[altIdx - 1].id : chapterId;
  const effectiveRef = useRef(effectiveId);
  effectiveRef.current = effectiveId;

  useEffect(() => {
    const ctrl = new AbortController();
    setPages(null);
    setError(null);
    setBrokenErr(false);
    komikApi
      .chapter(effectiveId, ctrl.signal, reload > 0)
      .then((p) => !ctrl.signal.aborted && setPages(p))
      .catch((e) => {
        if (e?.name === 'AbortError' || ctrl.signal.aborted) return;
        if (e?.broken) {
          libraryStore.markBadChapter(effectiveId);
          setBrokenErr(true);
        }
        setError(e.message);
      });
    return () => ctrl.abort();
  }, [effectiveId, reload]);

  useEffect(() => {
    const ctrl = new AbortController();
    komikApi
      .detail(id, lang, ctrl.signal)
      .then((d) => !ctrl.signal.aborted && setDetail(d))
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [id, lang]);

  useEffect(() => {
    if (error && altIdx < altChain.length) setAltIdx((n) => n + 1);
  }, [error, altChain.length, altIdx]);

  const requestRefresh = useCallback((gen: number) => {
    if (handledGen.current >= gen) return;
    handledGen.current = gen;
    if (autoRefreshes.current < 2) {
      autoRefreshes.current += 1;
      setReload((n) => n + 1);
    } else {
      libraryStore.markBadChapter(effectiveRef.current, 20 * 60_000);
      setGaveUp(true);
    }
  }, []);

  const forceRefresh = useCallback(() => {
    libraryStore.unmarkBadChapter(effectiveRef.current);
    autoRefreshes.current = 0;
    handledGen.current = reloadRef.current;
    setGaveUp(false);
    setReload((n) => n + 1);
  }, []);

  const label = current ? chapterLabel(current) : pages?.chapter ? `Bab ${pages.chapter}` : 'Membaca';
  const exhausted = (Boolean(error) && altIdx >= altChain.length) || gaveUp;
  const hidden = exhausted && (brokenErr || gaveUp);

  useEffect(() => {
    if (detail && rawChapters.length > 0 && visibleChapters.length === 0) libraryStore.markBadManga(id);
  }, [detail, rawChapters.length, visibleChapters.length, id]);

  useEffect(() => {
    setPageMeta({
      title: `${detail?.manga.title || 'Komik'} - ${label} | Perpustakaan Lumi`,
      path: `/perpustakaan/komik/${id}/${chapterId}`,
      noindex: true,
    });
  }, [detail, label, id, chapterId]);

  useEffect(() => {
    if (!pages) return;
    libraryStore.saveKomikProgress(id, {
      chapterId: current?.id || chapterId,
      label: current ? chapterLabel({ chapter: current.chapter, title: '' }) : label,
      at: Date.now(),
      lang,
      title: detail?.manga.title,
      cover: detail?.manga.cover,
    });
  }, [pages, id, chapterId, detail, current, label, lang]);

  const go = useCallback(
    (c: KomikChapter | null) => c && navigate(`/perpustakaan/komik/${id}/${c.id}${langQuery(lang)}`),
    [id, lang]
  );
  const selected = visibleChapters.find((c) => current && sameChapter(c, current));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowLeft' && prev) go(prev);
      else if (e.key === 'ArrowRight' && next) go(next);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [prev, next, go]);

  return (
    <div className="-mx-4 sm:-mx-8">
      <div className="pointer-events-none fixed inset-x-0 top-[calc(4rem+env(safe-area-inset-top))] z-40 h-[2px] bg-white/[0.04]" aria-hidden="true">
        <div
          className="h-full bg-gradient-to-r from-neutral-400 to-white transition-[width] duration-150 ease-out"
          style={{ width: `${progressPct}%` }}
        />
      </div>
      <div className="mx-auto max-w-3xl px-4 pb-4 sm:px-6">
        <div className="flex items-start justify-between gap-3">
          <Link to={`/perpustakaan/komik/${id}${langQuery(lang)}`} className="inline-flex min-w-0 items-center gap-1.5 text-xs text-neutral-400 transition-colors hover:text-white">
            <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{detail?.manga.title || 'Kembali'}</span>
          </Link>
          <label className="flex shrink-0 items-center gap-2 text-xs text-neutral-400">
            <input type="checkbox" checked={hq} onChange={(e) => setHq(e.target.checked)} className="accent-white" />
            Kualitas tinggi
          </label>
        </div>
        <h1 className="mt-2 break-words text-base font-semibold leading-snug text-white">{label}</h1>
        {altIdx > 0 && !exhausted && (
          <p className="mt-1 text-xs text-neutral-500">Memakai versi lain{altChain[altIdx - 1]?.group ? ` (${altChain[altIdx - 1].group})` : ''}.</p>
        )}
      </div>

      {exhausted ? (
        <div className="px-4">
          <ErrorBox
            message={hidden ? 'Gambar bab ini tidak dapat dimuat. Silakan coba lagi atau lanjut ke bab berikutnya.' : error || 'Bab ini tidak dapat dimuat.'}
            onRetry={() => {
              setAltIdx(0);
              forceRefresh();
            }}
          />
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {next && (
              <button onClick={() => go(next)} className="inline-flex items-center gap-2 rounded-lg bg-white px-5 py-2.5 text-sm font-medium text-neutral-950 transition hover:bg-neutral-200">
                Bab berikutnya <ArrowRight className="h-4 w-4" />
              </button>
            )}
            <Link to={visibleChapters.length ? `/perpustakaan/komik/${id}${langQuery(lang)}` : '/perpustakaan/komik'} className="inline-flex items-center gap-2 rounded-lg border border-white/[0.12] px-5 py-2.5 text-sm font-medium text-neutral-200 hover:bg-white/[0.06]">
              {visibleChapters.length ? 'Daftar bab' : 'Pilih komik lain'}
            </Link>
          </div>
        </div>
      ) : !pages ? (
        <div className="grid min-h-[50vh] place-items-center text-neutral-500"><Loader2 className="h-6 w-6 animate-spin" /></div>
      ) : (
        <div className="mx-auto max-w-3xl bg-black">
          {(hq ? pages.pagesHQ : pages.pages).map((src, i) => {
            const other = (hq ? pages.pages : pages.pagesHQ)[i];
            const sources = [src];
            if (other && other !== src) sources.push(other);
            sources.push(komikProxyUrl(src));
            if (other && other !== src) sources.push(komikProxyUrl(other));
            return <PageImage key={`${effectiveId}-${reload}-${hq}-${i}`} sources={sources} index={i} gen={reload} onAllFailed={requestRefresh} onRetry={forceRefresh} />;
          })}
        </div>
      )}

      {pages && !exhausted && (
        <div className="mx-auto mt-8 flex max-w-3xl flex-col items-center gap-3 px-4 text-center">
          <p className="text-sm text-neutral-400">Selesai membaca {label}.</p>
          {next ? (
            <button onClick={() => go(next)} className="inline-flex items-center gap-2 rounded-lg bg-white px-5 py-2.5 text-sm font-medium text-neutral-950 transition hover:bg-neutral-200 active:scale-95">
              Bab berikutnya <ArrowRight className="h-4 w-4" />
            </button>
          ) : (
            <Link to={`/perpustakaan/komik/${id}${langQuery(lang)}`} className="inline-flex items-center gap-2 rounded-lg border border-white/[0.12] px-5 py-2.5 text-sm font-medium text-neutral-200 hover:bg-white/[0.06]">
              Kembali ke daftar bab
            </Link>
          )}
        </div>
      )}

      <div className="sticky bottom-0 z-10 mt-8 border-t border-white/[0.08] bg-[#050609]/92 px-3 py-2.5 backdrop-blur pb-[max(0.625rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-3xl items-center gap-2">
          <button
            onClick={() => go(prev)}
            disabled={!prev}
            aria-label="Bab sebelumnya"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-white/[0.1] bg-[#0b0c12] text-neutral-200 transition-colors hover:border-white/30 hover:text-white disabled:opacity-30"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <select
            value={selected?.id || chapterId}
            onChange={(e) => go(visibleChapters.find((c) => c.id === e.target.value) || null)}
            aria-label="Pilih bab"
            className="h-10 min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#0b0c12] px-3.5 text-sm text-neutral-100 outline-none focus:border-white/35"
          >
            {!selected && <option value={chapterId}>{label}</option>}
            {visibleChapters.map((c) => (
              <option key={c.id} value={c.id}>{chapterShort(c)}</option>
            ))}
          </select>
          <button
            onClick={() => go(next)}
            disabled={!next}
            aria-label="Bab berikutnya"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-white/[0.1] bg-[#0b0c12] text-neutral-200 transition-colors hover:border-white/30 hover:text-white disabled:opacity-30"
          >
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
