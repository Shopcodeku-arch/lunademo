import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { LibraryIcon } from '../components/icons/LumiIcons';
import { Link, parseLibraryRoute } from '../utils/router';
import { setPageMeta } from '../utils/pageMeta';
import { DONGENG, FEATURED_SLUGS, getDongeng } from './dongengData';
import { DongengList, StoryCard, StoryReader } from './DongengView';
import { KomikCatalog, KomikDetailView, KomikReader } from './KomikView';
import { StoryCover } from './StoryCover';
import { LibraryIntro, shouldShowLibraryIntro } from './LibraryIntro';
import { useLibraryState } from './libraryStorage';
import { komikProxyUrl } from './komikApi';

const EASE = [0.16, 1, 0.3, 1] as const;

const HubCover: React.FC<{ src?: string }> = ({ src }) => {
  const [mode, setMode] = useState<'direct' | 'proxy' | 'failed'>('direct');
  useEffect(() => setMode('direct'), [src]);
  if (!src || mode === 'failed') return <LibraryIcon className="h-4 w-4 text-neutral-500" />;
  return (
    <img
      src={mode === 'proxy' ? komikProxyUrl(src) : src}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setMode((m) => (m === 'direct' ? 'proxy' : 'failed'))}
      className="h-full w-full object-cover"
    />
  );
};

/** Ilustrasi garis editorial halaman komik monokrom obsidian & perak. */
export const ComicArt: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg viewBox="0 0 180 140" fill="none" className={className} aria-hidden="true">
    <rect x="6" y="6" width="76" height="60" rx="5" fill="#0d0e14" stroke="#ffffff" strokeOpacity="0.16" />
    <rect x="90" y="6" width="84" height="34" rx="5" fill="#13151d" stroke="#ffffff" strokeOpacity="0.13" />
    <rect x="90" y="48" width="84" height="18" rx="4" fill="#0a0b10" stroke="#ffffff" strokeOpacity="0.11" />
    <rect x="6" y="74" width="52" height="60" rx="5" fill="#101219" stroke="#ffffff" strokeOpacity="0.14" />
    <rect x="66" y="74" width="108" height="60" rx="5" fill="#0c0d13" stroke="#ffffff" strokeOpacity="0.16" />
    <circle cx="44" cy="34" r="12" fill="#e5e7eb" fillOpacity="0.14" stroke="#ffffff" strokeOpacity="0.4" strokeWidth="1.2" />
    <circle cx="44" cy="34" r="6" fill="#020204" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="1" />
    <path d="M22 62C28 48 60 48 66 62" fill="#cfd3de" fillOpacity="0.14" />
    <rect x="102" y="18" width="44" height="3.5" rx="1.75" fill="#f4f5f8" fillOpacity="0.55" />
    <rect x="102" y="26" width="28" height="3" rx="1.5" fill="#8d909d" fillOpacity="0.45" />
    <path d="M78 122L162 84" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="1.4" strokeLinecap="round" />
    <path d="M76 116C104 92 128 112 164 88" stroke="#cfd3de" strokeOpacity="0.28" strokeWidth="1.2" strokeLinecap="round" />
    <circle cx="162" cy="84" r="2.5" fill="#ffffff" fillOpacity="0.85" />
  </svg>
);

const Hub: React.FC = () => {
  const lib = useLibraryState();

  useEffect(() => {
    setPageMeta({
      title: 'Perpustakaan Lumi: Baca Komik & Dongeng Indonesia Gratis',
      description:
        'Perpustakaan Lumi: baca komik online dan dongeng Indonesia (Si Kancil, Malin Kundang, Timun Mas, dan lainnya) gratis, bisa didengarkan, tanpa perlu akun.',
      path: '/perpustakaan',
    });
  }, []);

  const lastKomik = Object.entries(lib.progressKomik).sort((a, b) => b[1].at - a[1].at)[0];
  const lastStorySlug = Object.entries(lib.readDongeng).sort((a, b) => b[1] - a[1])[0]?.[0];
  const lastStory = lastStorySlug ? getDongeng(lastStorySlug) : undefined;
  const featured = FEATURED_SLUGS.map((s) => getDongeng(s)).filter((d): d is NonNullable<typeof d> => Boolean(d));

  return (
    <div className="relative space-y-12">
      {/* Header sinematik editorial */}
      <motion.header
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.55, ease: EASE }}
        className="relative border-b border-white/[0.08] pb-8"
      >
        <div className="pointer-events-none absolute -top-10 right-0 hidden h-40 w-40 rounded-full bg-white/[0.03] blur-3xl sm:block" aria-hidden="true" />
        <p className="text-[11px] font-medium tracking-[0.2em] text-neutral-500 uppercase">Perpustakaan Lumi</p>
        <div className="mt-3 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-xl">
            <h1 className="text-4xl font-semibold tracking-[-0.035em] text-white sm:text-5xl">Ruang Baca</h1>
            <p className="mt-3 text-[15px] leading-relaxed text-neutral-400">
              Komik pilihan dan dongeng Nusantara dalam satu arsip monokrom yang tenang. Gratis, tanpa akun, nyaman di layar mana pun.
            </p>
          </div>
          <nav aria-label="Kategori perpustakaan" className="flex shrink-0 items-center gap-6 text-sm">
            <Link
              to="/perpustakaan/komik"
              className="group relative pb-1.5 font-medium text-neutral-300 transition-colors hover:text-white"
            >
              Komik
              <span className="absolute inset-x-0 bottom-0 h-px scale-x-0 bg-white transition-transform duration-300 ease-out group-hover:scale-x-100" />
            </Link>
            <Link
              to="/perpustakaan/dongengid"
              className="group relative pb-1.5 font-medium text-neutral-300 transition-colors hover:text-white"
            >
              Dongeng ({DONGENG.length})
              <span className="absolute inset-x-0 bottom-0 h-px scale-x-0 bg-white transition-transform duration-300 ease-out group-hover:scale-x-100" />
            </Link>
          </nav>
        </div>
      </motion.header>

      {/* Lanjutkan membaca */}
      {(lastKomik || lastStory) && (
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.08, ease: EASE }}
          aria-label="Lanjutkan membaca"
        >
          <h2 className="text-[11px] font-medium tracking-[0.16em] text-neutral-500 uppercase">Lanjutkan membaca</h2>
          <div className="mt-3 grid divide-y divide-white/[0.07] border-y border-white/[0.08] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
            {lastKomik && (
              <Link
                to={`/perpustakaan/komik/${lastKomik[0]}/${lastKomik[1].chapterId}${lastKomik[1].lang === 'en' ? '?lang=en' : ''}`}
                className="group flex items-center gap-4 py-4 transition-colors sm:pr-6"
              >
                <span className="grid h-12 w-10 shrink-0 place-items-center overflow-hidden rounded-md border border-white/[0.08] bg-white/[0.03] text-neutral-400">
                  <HubCover src={lastKomik[1].cover} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-neutral-100 transition-colors group-hover:text-white">
                    {lastKomik[1].title || 'Komik'}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-neutral-500">Komik · {lastKomik[1].label}</span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-neutral-600 transition-all duration-200 group-hover:translate-x-1 group-hover:text-white" />
              </Link>
            )}
            {lastStory && (
              <Link
                to={`/perpustakaan/dongengid/${lastStory.slug}`}
                className={`group flex items-center gap-4 py-4 transition-colors ${lastKomik ? 'sm:pl-6' : ''}`}
              >
                <span className="relative h-12 w-10 shrink-0 overflow-hidden rounded-md border border-white/[0.08] bg-white/[0.03]">
                  <StoryCover slug={lastStory.slug} scene={lastStory.scene} hue={lastStory.hue} className="absolute inset-0 h-full w-full" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-neutral-100 transition-colors group-hover:text-white">
                    {lastStory.title}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-neutral-500">Dongeng · {lastStory.origin}</span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-neutral-600 transition-all duration-200 group-hover:translate-x-1 group-hover:text-white" />
              </Link>
            )}
          </div>
        </motion.section>
      )}

      {/* Dua koleksi utama */}
      <motion.section
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.55, delay: 0.14, ease: EASE }}
        aria-label="Koleksi utama"
        className="grid gap-5 md:grid-cols-2"
      >
        <Link
          to="/perpustakaan/komik"
          className="group relative flex flex-col justify-between gap-6 overflow-hidden rounded-2xl border border-white/[0.09] bg-[#0b0c12]/80 p-6 transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:border-white/[0.22] hover:bg-[#10121a] sm:flex-row sm:items-center"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100"
          />
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="text-[11px] font-medium tracking-[0.14em] text-neutral-500 uppercase">Koleksi 01</span>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white">Komik</h2>
            <p className="mt-2 text-sm leading-relaxed text-neutral-400">
              Judul populer dan terbaru dalam Bahasa Indonesia atau English. Simpan favorit dan lanjutkan dari bab terakhir.
            </p>
            <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-neutral-200 transition-colors group-hover:text-white">
              Jelajahi komik
              <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
            </span>
          </div>
          <div className="hidden w-36 shrink-0 sm:block">
            <ComicArt className="h-auto w-full opacity-90 transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.04]" />
          </div>
        </Link>

        <Link
          to="/perpustakaan/dongengid"
          className="group relative flex flex-col justify-between gap-6 overflow-hidden rounded-2xl border border-white/[0.09] bg-[#0b0c12]/80 p-6 transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:border-white/[0.22] hover:bg-[#10121a] sm:flex-row sm:items-center"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100"
          />
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="text-[11px] font-medium tracking-[0.14em] text-neutral-500 uppercase">Koleksi 02</span>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white">Dongeng Indonesia</h2>
            <p className="mt-2 text-sm leading-relaxed text-neutral-400">
              {DONGENG.length} cerita rakyat, legenda, dan fabel Nusantara. Dilengkapi pesan moral dan mode dengarkan.
            </p>
            <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-neutral-200 transition-colors group-hover:text-white">
              Jelajahi dongeng
              <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
            </span>
          </div>
          <div className="hidden w-36 shrink-0 grid-cols-3 gap-2 sm:grid">
            {['si-kancil-dan-buaya', 'malin-kundang', 'timun-mas'].map((slug, idx) => {
              const d = getDongeng(slug);
              if (!d) return null;
              return (
                <div
                  key={slug}
                  className="relative aspect-[2/3] overflow-hidden rounded-md border border-white/[0.12] bg-[#0e0f15] transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:-translate-y-1"
                  style={{ transitionDelay: `${idx * 45}ms` }}
                >
                  <StoryCover slug={d.slug} scene={d.scene} hue={d.hue} className="absolute inset-0 h-full w-full" />
                </div>
              );
            })}
          </div>
        </Link>
      </motion.section>

      {/* Rak pilihan dongeng */}
      <motion.section
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.55, delay: 0.22, ease: EASE }}
        aria-label="Pilihan dongeng"
      >
        <div className="flex items-end justify-between border-b border-white/[0.08] pb-3.5">
          <h2 className="text-lg font-semibold tracking-tight text-white">Pilihan untuk dibaca</h2>
          <Link
            to="/perpustakaan/dongengid"
            className="group inline-flex items-center gap-1 text-xs font-medium text-neutral-400 transition-colors hover:text-white"
          >
            Semua ({DONGENG.length})
            <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
          </Link>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 lg:grid-cols-6">
          {featured.map((d, i) => (
            <StoryCard key={d.slug} story={d} delay={0.04 * i} />
          ))}
        </div>
      </motion.section>

      {/* Catatan footer tenang */}
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-5 text-xs text-neutral-500">
        <span>Perpustakaan Lumi · Baca gratis tanpa perlu akun.</span>
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event('luna:whatsnew'))}
          className="inline-flex items-center gap-1 font-medium text-neutral-400 transition-colors hover:text-white"
        >
          Catatan pembaruan <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
      </footer>
    </div>
  );
};

interface LibraryProps {
  pathname: string;
  search: string;
  onAskLuna: (prompt: string) => void;
  /** Nama depan pengguna yang sudah masuk (untuk sapaan). */
  userName?: string;
}

export const Library: React.FC<LibraryProps> = ({ pathname, search, onAskLuna, userName }) => {
  const route = parseLibraryRoute(pathname);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [showIntro, setShowIntro] = useState(() => route.view === 'hub' && shouldShowLibraryIntro());
  const endIntro = useCallback(() => setShowIntro(false), []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [pathname]);

  let content: React.ReactNode;
  switch (route.view) {
    case 'komik':
      content = <KomikCatalog />;
      break;
    case 'komik-detail':
      content = <KomikDetailView key={`${route.id}${search}`} id={route.id} search={search} />;
      break;
    case 'komik-reader':
      content = (
        <KomikReader
          key={`${route.id}/${route.chapterId}${search}`}
          id={route.id}
          chapterId={route.chapterId}
          search={search}
          scrollRef={scrollRef}
        />
      );
      break;
    case 'dongeng':
      content = <DongengList />;
      break;
    case 'dongeng-story':
      content = <StoryReader key={route.slug} slug={route.slug} scrollRef={scrollRef} onAskLuna={onAskLuna} />;
      break;
    default:
      content = <Hub />;
  }

  return (
    <>
      {showIntro && <LibraryIntro name={userName} onDone={endIntro} />}
      <main ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-thin">
        <div className="mx-auto w-full max-w-5xl px-4 pb-20 pt-24 sm:px-8">{content}</div>
      </main>
    </>
  );
};
