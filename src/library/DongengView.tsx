import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  Headphones,
  MessageCircle,
  Minus,
  Pause,
  Play,
  Plus,
  Search,
  Share2,
  Square,
  X,
} from 'lucide-react';
import { Link } from '../utils/router';
import { setPageMeta } from '../utils/pageMeta';
import { copyText } from '../utils/clipboard';
import { DONGENG, Dongeng, DongengCategory, getDongeng, readMinutes } from './dongengData';
import { StoryCover } from './StoryCover';
import { libraryStore, useLibraryState } from './libraryStorage';
import { useCover } from './coverStore';

const EASE = [0.16, 1, 0.3, 1] as const;

/* ------------------------------ Kartu cerita ------------------------------ */

export const StoryCard: React.FC<{ story: Dongeng; className?: string; delay?: number }> = ({
  story,
  className = '',
  delay = 0,
}) => (
  <motion.div
    initial={{ opacity: 0, y: 14 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.45, delay, ease: EASE }}
  >
    <Link
      to={`/perpustakaan/dongengid/${story.slug}`}
      className={`group block rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${className}`}
    >
      <div className="relative aspect-[3/4] overflow-hidden rounded-xl border border-white/[0.09] bg-[#0d0e14] transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:-translate-y-1.5 group-hover:border-white/[0.26] group-hover:shadow-[0_18px_36px_-18px_rgba(255,255,255,0.22)]">
        <StoryCover
          slug={story.slug}
          scene={story.scene}
          hue={story.hue}
          className="absolute inset-0 h-full w-full transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.03]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-black/30 via-transparent to-white/[0.08] opacity-0 transition-opacity duration-300 group-hover:opacity-100"
        />
      </div>
      <h3 className="mt-3 line-clamp-2 text-[14px] font-medium leading-snug text-neutral-100 transition-colors group-hover:text-white">
        {story.title}
      </h3>
      <p className="mt-1 text-xs leading-snug text-neutral-500">
        {story.origin} · {readMinutes(story)} mnt
      </p>
    </Link>
  </motion.div>
);

/* ------------------------------ Daftar dongeng ------------------------------ */

type Filter = 'Semua' | DongengCategory | 'Favorit';
const FILTERS: Filter[] = ['Semua', 'Fabel', 'Legenda', 'Cerita Rakyat', 'Favorit'];

export const DongengList: React.FC = () => {
  const lib = useLibraryState();
  const [filter, setFilter] = useState<Filter>('Semua');
  const [q, setQ] = useState('');

  useEffect(() => {
    setPageMeta({
      title: 'Dongeng Indonesia: Kumpulan Cerita Rakyat, Legenda & Fabel Si Kancil | Perpustakaan Lumi',
      description:
        'Baca dongeng Indonesia gratis: Si Kancil, Malin Kundang, Bawang Merah Bawang Putih, Timun Mas, Sangkuriang, Danau Toba, dan banyak lagi, lengkap dengan pesan moral dan mode dengarkan.',
      path: '/perpustakaan/dongengid',
    });
  }, []);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return DONGENG.filter((d) => {
      if (filter === 'Favorit' && !lib.favDongeng.includes(d.slug)) return false;
      if (filter !== 'Semua' && filter !== 'Favorit' && d.category !== filter) return false;
      if (!needle) return true;
      return (
        d.title.toLowerCase().includes(needle) ||
        d.origin.toLowerCase().includes(needle) ||
        d.keywords.some((k) => k.includes(needle))
      );
    });
  }, [filter, q, lib.favDongeng]);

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
          <span className="text-neutral-300">Dongeng Indonesia</span>
        </nav>

        <header className="max-w-xl">
          <h1 className="text-3xl font-semibold tracking-[-0.03em] text-white sm:text-4xl">Dongeng Indonesia</h1>
          <p className="mt-2.5 text-[15px] leading-relaxed text-neutral-400">
            Kumpulan cerita rakyat, legenda, dan fabel dari berbagai daerah di Nusantara. Bisa dibaca langsung atau didengarkan.
          </p>
        </header>
      </motion.div>

      {/* Bar filter underline animasi + pencarian obsidian */}
      <div className="mt-8 flex flex-col gap-4 border-b border-white/[0.08] pb-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2" role="tablist" aria-label="Kategori dongeng">
          {FILTERS.map((f) => {
            const active = filter === f;
            return (
              <button
                key={f}
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(f)}
                className={`relative -mb-[13px] pb-3 text-[13px] font-medium whitespace-nowrap transition-colors ${
                  active ? 'text-white' : 'text-neutral-500 hover:text-neutral-200'
                }`}
              >
                {f}
                {f === 'Favorit' && lib.favDongeng.length > 0 ? ` (${lib.favDongeng.length})` : ''}
                {active && (
                  <motion.span
                    layoutId="dongeng-filter-line"
                    transition={{ duration: 0.28, ease: EASE }}
                    className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-white"
                  />
                )}
              </button>
            );
          })}
        </div>

        <div className="relative sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari judul atau daerah…"
            aria-label="Cari dongeng"
            className="h-9 w-full rounded-lg border border-white/[0.09] bg-[#0b0c12] pl-9 pr-8 text-sm text-neutral-100 outline-none placeholder:text-neutral-500 transition-colors focus:border-white/30 [&::-webkit-search-cancel-button]:hidden"
          />
          {q && (
            <button
              type="button"
              onClick={() => setQ('')}
              aria-label="Hapus pencarian"
              className="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded text-neutral-400 transition-colors hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {list.length === 0 ? (
        <p className="mt-16 text-center text-sm text-neutral-500">
          {filter === 'Favorit' ? 'Belum ada dongeng favorit. Ketuk Simpan di halaman cerita.' : 'Tidak ada dongeng yang cocok.'}
        </p>
      ) : (
        <div className="mt-8 grid grid-cols-2 gap-x-5 gap-y-9 sm:grid-cols-3 lg:grid-cols-4">
          {list.map((d, i) => (
            <StoryCard key={`${filter}-${d.slug}`} story={d} delay={Math.min(i * 0.03, 0.24)} />
          ))}
        </div>
      )}

      <p className="mt-14 border-t border-white/[0.08] pt-5 text-xs leading-relaxed text-neutral-500">
        Sampul berupa ilustrasi buatan Lumi. Untuk cerita tentang lokasi nyata, foto asli (Wikimedia Commons, lisensi terbuka) tampil di halaman cerita.
      </p>
    </div>
  );
};

/* ------------------------------ Suara (dengarkan) ------------------------------ */

function splitChunks(text: string, max = 200): string[] {
  const sentences = text.match(/[^.!?]+[.!?]*[”"]?\s*/g) || [text];
  const out: string[] = [];
  let cur = '';
  for (const s of sentences) {
    if ((cur + s).length > max && cur) {
      out.push(cur.trim());
      cur = s;
    } else {
      cur += s;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function useSpeech(texts: string[], resetKey: string) {
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  const [state, setState] = useState<'idle' | 'playing' | 'paused'>('idle');
  const [index, setIndex] = useState(-1);
  const idxRef = useRef(0);
  const tokenRef = useRef(0);
  const keepRef = useRef<SpeechSynthesisUtterance | null>(null);
  const voiceRef = useRef<SpeechSynthesisVoice | null>(null);
  const nativePausedRef = useRef(false);

  // Dengarkan event voiceschanged agar suara Bahasa Indonesia terdeteksi di Chrome/Android
  useEffect(() => {
    if (!supported) return;
    const synth = window.speechSynthesis;
    const pickVoice = () => {
      const voices = synth.getVoices();
      voiceRef.current =
        voices.find((v) => v.lang.toLowerCase() === 'id-id') ||
        voices.find((v) => v.lang.toLowerCase().startsWith('id')) ||
        null;
    };
    pickVoice();
    synth.addEventListener?.('voiceschanged', pickVoice);
    return () => {
      synth.removeEventListener?.('voiceschanged', pickVoice);
    };
  }, [supported]);

  const cancel = () => {
    tokenRef.current++;
    nativePausedRef.current = false;
    if (supported) window.speechSynthesis.cancel();
  };

  // Bersihkan suara saat berpindah cerita
  useEffect(() => {
    cancel();
    setState('idle');
    setIndex(-1);
    idxRef.current = 0;
    return cancel;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  const speakFrom = (start: number) => {
    if (!supported || texts.length === 0) return;
    const synth = window.speechSynthesis;
    synth.cancel();
    nativePausedRef.current = false;
    const token = ++tokenRef.current;
    setState('playing');

    const pickVoice = () =>
      voiceRef.current ||
      synth.getVoices().find((v) => v.lang.toLowerCase() === 'id-id') ||
      synth.getVoices().find((v) => v.lang.toLowerCase().startsWith('id')) ||
      null;

    const next = (k: number) => {
      if (token !== tokenRef.current) return;
      if (k >= texts.length) {
        setState('idle');
        setIndex(-1);
        idxRef.current = 0;
        return;
      }
      idxRef.current = k;
      setIndex(k);
      const chunks = splitChunks(texts[k]);
      let c = 0;
      const run = () => {
        if (token !== tokenRef.current) return;
        if (c >= chunks.length) {
          next(k + 1);
          return;
        }
        const u = new SpeechSynthesisUtterance(chunks[c++]);
        u.lang = 'id-ID';
        u.rate = 0.95;
        const voice = pickVoice();
        if (voice) u.voice = voice;
        u.onend = run;
        u.onerror = () => {
          if (token === tokenRef.current) {
            setState('idle');
            setIndex(-1);
            nativePausedRef.current = false;
          }
        };
        keepRef.current = u;
        synth.speak(u);
      };
      run();
    };
    next(start);
  };

  const play = () => {
    if (!supported) return;
    const synth = window.speechSynthesis;
    if (state === 'paused' && nativePausedRef.current && synth.paused) {
      synth.resume();
      nativePausedRef.current = false;
      setState('playing');
      return;
    }
    speakFrom(state === 'paused' ? idxRef.current : 0);
  };

  const pause = () => {
    if (!supported) return;
    const synth = window.speechSynthesis;
    if (synth.speaking && !synth.paused && typeof synth.pause === 'function') {
      synth.pause();
      nativePausedRef.current = true;
      setState('paused');
      return;
    }
    cancel();
    setState('paused');
  };

  return {
    supported,
    state,
    index,
    play,
    pause,
    stop: () => {
      cancel();
      setState('idle');
      setIndex(-1);
      idxRef.current = 0;
    },
  };
}

/* ------------------------------ Pembaca cerita ------------------------------ */

interface StoryReaderProps {
  slug: string;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  onAskLuna: (prompt: string) => void;
}

export const StoryReader: React.FC<StoryReaderProps> = ({ slug, scrollRef, onAskLuna }) => {
  const story = getDongeng(slug);
  const cover = useCover(story?.slug);
  const lib = useLibraryState();
  const [copied, setCopied] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [progress, setProgress] = useState(0);
  const paraRefs = useRef<Array<HTMLParagraphElement | null>>([]);
  const speech = useSpeech(story ? story.paragraphs : [], slug);

  useEffect(() => {
    setPhotoFailed(false);
  }, [slug]);

  useEffect(() => {
    if (!story) {
      setPageMeta({ title: 'Dongeng tidak ditemukan | Perpustakaan Lumi', path: `/perpustakaan/dongengid/${slug}`, noindex: true });
      return;
    }
    setPageMeta({
      title: `${story.title}: Dongeng ${story.category} dari ${story.origin} | Perpustakaan Lumi`,
      description: `${story.summary} Baca ceritanya lengkap dengan pesan moral di Perpustakaan Lumi.`,
      path: `/perpustakaan/dongengid/${story.slug}`,
    });
    libraryStore.markDongengRead(story.slug);
  }, [story, slug]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => {
      const max = el.scrollHeight - el.clientHeight;
      setProgress(max > 0 ? Math.min(100, Math.round((el.scrollTop / max) * 100)) : 0);
    };
    onScroll();
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [scrollRef, slug]);

  useEffect(() => {
    if (speech.index >= 0) {
      paraRefs.current[speech.index]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [speech.index]);

  if (!story) {
    return (
      <div className="py-20 text-center">
        <h1 className="text-2xl font-semibold text-white">Dongeng tidak ditemukan</h1>
        <p className="mt-2 text-sm text-neutral-400">Cerita yang kamu cari tidak ada atau tautannya salah.</p>
        <Link
          to="/perpustakaan/dongengid"
          className="mt-6 inline-flex items-center gap-2 rounded-lg bg-white px-5 py-2.5 text-sm font-medium text-neutral-950 transition hover:bg-neutral-200"
        >
          <ArrowLeft className="h-4 w-4" /> Lihat semua dongeng
        </Link>
      </div>
    );
  }

  const idx = DONGENG.findIndex((d) => d.slug === story.slug);
  const prev = idx > 0 ? DONGENG[idx - 1] : null;
  const next = idx < DONGENG.length - 1 ? DONGENG[idx + 1] : null;
  const isFav = lib.favDongeng.includes(story.slug);
  const fontSize = lib.fontSize;

  const share = async () => {
    const url = `${window.location.origin}/perpustakaan/dongengid/${story.slug}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: story.title, text: story.summary, url });
        return;
      }
    } catch {
      return;
    }
    if (await copyText(url)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const toolBtn =
    'inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.02] px-3 text-xs font-medium text-neutral-300 transition-colors hover:border-white/25 hover:bg-white/[0.06] hover:text-white active:scale-95';

  return (
    <motion.article
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: EASE }}
      className="mx-auto max-w-3xl"
    >
      {/* Progres membaca tipis di bawah header (hormati safe-area) */}
      <div className="pointer-events-none fixed inset-x-0 top-[calc(4rem+env(safe-area-inset-top))] z-40 h-[2px] bg-white/[0.04]" aria-hidden="true">
        <div
          className="h-full bg-gradient-to-r from-neutral-400 to-white transition-[width] duration-150"
          style={{ width: `${progress}%` }}
        />
      </div>

      <nav aria-label="Navigasi" className="mb-6 text-xs text-neutral-500">
        <Link to="/perpustakaan" className="transition-colors hover:text-white">Perpustakaan</Link>
        <span className="mx-1.5" aria-hidden="true">/</span>
        <Link to="/perpustakaan/dongengid" className="transition-colors hover:text-white">Dongeng Indonesia</Link>
      </nav>

      <header className="flex flex-col gap-6 border-b border-white/[0.08] pb-8 sm:flex-row sm:items-end">
        <div className="w-32 shrink-0 sm:w-40">
          <div className="relative aspect-[3/4] overflow-hidden rounded-xl border border-white/[0.12] bg-[#0d0e14] shadow-[0_20px_50px_-24px_rgba(255,255,255,0.2)]">
            <StoryCover slug={story.slug} scene={story.scene} hue={story.hue} label={`Sampul ${story.title}`} className="absolute inset-0 h-full w-full" />
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-medium tracking-[0.14em] text-neutral-400 uppercase">
            {story.category} · {story.origin} · {readMinutes(story)} menit baca
          </p>
          <h1 className="mt-2.5 text-3xl font-semibold leading-tight tracking-[-0.03em] text-white sm:text-4xl">{story.title}</h1>
          <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-neutral-400">{story.summary}</p>
        </div>
      </header>

      {/* Bar alat baca monokrom */}
      <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.08] py-3.5">
        {speech.supported && (
          <>
            {speech.state === 'playing' ? (
              <button onClick={speech.pause} className={`${toolBtn} border-white/30 bg-white/[0.12] text-white`}>
                <Pause className="h-3.5 w-3.5" /> Jeda
              </button>
            ) : (
              <button onClick={speech.play} className={`${toolBtn} border-white/25 bg-white/[0.09] text-white`}>
                {speech.state === 'paused' ? <Play className="h-3.5 w-3.5" /> : <Headphones className="h-3.5 w-3.5" />}
                {speech.state === 'paused' ? 'Lanjutkan' : 'Dengarkan'}
              </button>
            )}
            {speech.state !== 'idle' && (
              <button onClick={speech.stop} className={toolBtn} aria-label="Berhenti">
                <Square className="h-3 w-3" />
              </button>
            )}
          </>
        )}
        <div className="flex h-8 items-center rounded-lg border border-white/[0.1] bg-white/[0.02]">
          <button
            onClick={() => libraryStore.setFontSize(fontSize - 1)}
            className="grid h-8 w-8 place-items-center text-neutral-300 transition-colors hover:text-white"
            aria-label="Perkecil huruf"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="w-7 text-center text-xs tabular-nums text-neutral-400" aria-live="polite">{fontSize}</span>
          <button
            onClick={() => libraryStore.setFontSize(fontSize + 1)}
            className="grid h-8 w-8 place-items-center text-neutral-300 transition-colors hover:text-white"
            aria-label="Perbesar huruf"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
        <button onClick={() => libraryStore.toggleFavDongeng(story.slug)} className={toolBtn} aria-pressed={isFav}>
          <Bookmark className={`h-3.5 w-3.5 ${isFav ? 'fill-white text-white' : ''}`} />
          {isFav ? 'Tersimpan' : 'Simpan'}
        </button>
        <button onClick={share} className={toolBtn}>
          {copied ? <Check className="h-3.5 w-3.5 text-neutral-100" /> : <Share2 className="h-3.5 w-3.5" />}
          {copied ? 'Disalin' : 'Bagikan'}
        </button>
      </div>

      {/* Isi cerita editorial */}
      <div className="mx-auto mt-10 max-w-[65ch]" style={{ fontSize }}>
        {story.paragraphs.map((p, i) => (
          <p
            key={i}
            ref={(el) => {
              paraRefs.current[i] = el;
            }}
            className={`mb-6 rounded-lg leading-[1.92] text-[#e5e7ef] transition-colors duration-300 ${
              i === 0 ? 'first-letter:float-left first-letter:mr-3 first-letter:mt-1 first-letter:text-[3.2em] first-letter:font-semibold first-letter:leading-[0.82] first-letter:text-white' : ''
            } ${speech.index === i ? '-mx-3 bg-white/[0.08] px-3 py-1.5 text-white ring-1 ring-white/[0.12]' : ''}`}
          >
            {p}
          </p>
        ))}

        {cover && !photoFailed && (
          <figure className="mt-10 overflow-hidden rounded-xl border border-white/[0.09] bg-[#0b0c12]" style={{ fontSize: 12 }}>
            <img
              src={cover.url}
              alt={`Foto ${cover.credit.article}`}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setPhotoFailed(true)}
              className="max-h-72 w-full object-cover"
            />
            <figcaption className="px-4 py-3 leading-snug text-neutral-400">
              <span className="font-medium text-neutral-200">{cover.credit.article}.</span> Foto: {cover.credit.author} · {cover.credit.license} ·{' '}
              <a href={cover.credit.fileUrl} target="_blank" rel="noopener noreferrer" className="underline hover:text-white">
                Wikimedia Commons
              </a>
            </figcaption>
          </figure>
        )}

        <aside className="mt-11 border-y border-white/[0.1] py-7">
          <h2 className="text-[11px] font-medium tracking-[0.18em] text-neutral-400 uppercase">Pesan moral</h2>
          <p className="mt-3 text-[1.02em] leading-relaxed text-white">{story.moral}</p>
        </aside>

        <div className="mt-8" style={{ fontSize: 14 }}>
          <button
            onClick={() =>
              onAskLuna(
                `Saya baru membaca dongeng "${story.title}" dari ${story.origin}. Tolong jelaskan pesan moralnya dengan bahasa yang mudah dipahami anak-anak, lalu berikan tiga pertanyaan diskusi untuk dibicarakan bersama orang tua.`
              )
            }
            className="inline-flex items-center gap-2 rounded-lg bg-white px-5 py-2.5 text-sm font-medium text-neutral-950 transition-all hover:bg-neutral-200 active:scale-95"
          >
            <MessageCircle className="h-4 w-4" /> Diskusikan cerita ini dengan Lumi
          </button>
        </div>
      </div>

      {/* Sebelum / berikutnya */}
      <nav aria-label="Cerita lainnya" className="mt-14 grid grid-cols-2 gap-6 border-t border-white/[0.08] pt-6">
        {prev ? (
          <Link to={`/perpustakaan/dongengid/${prev.slug}`} className="group block">
            <span className="flex items-center gap-1 text-xs text-neutral-500">
              <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" /> Sebelumnya
            </span>
            <span className="mt-1 block text-sm font-medium text-neutral-200 transition-colors group-hover:text-white">
              {prev.title}
            </span>
          </Link>
        ) : <span />}
        {next ? (
          <Link to={`/perpustakaan/dongengid/${next.slug}`} className="group block text-right">
            <span className="flex items-center justify-end gap-1 text-xs text-neutral-500">
              Berikutnya <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
            </span>
            <span className="mt-1 block text-sm font-medium text-neutral-200 transition-colors group-hover:text-white">
              {next.title}
            </span>
          </Link>
        ) : <span />}
      </nav>
    </motion.article>
  );
};
