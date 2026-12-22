import React, { useEffect, useState } from 'react';
import { LibraryIcon } from '../components/icons/LumiIcons';

const SEEN_KEY = 'luna:libintro:at';

/** Sapaan hanya dimunculkan bila belum tampil dalam 90 detik terakhir (agar tidak mengganggu saat bolak-balik). */
export function shouldShowLibraryIntro(): boolean {
  try {
    const last = Number(sessionStorage.getItem(SEEN_KEY) || 0);
    return Date.now() - last > 90_000;
  } catch {
    return true;
  }
}

interface Props {
  /** Nama depan pengguna (bila sudah masuk). */
  name?: string;
  onDone: () => void;
}

export const LibraryIntro: React.FC<Props> = ({ name, onDone }) => {
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    try {
      sessionStorage.setItem(SEEN_KEY, String(Date.now()));
    } catch {
      // diabaikan
    }
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const t1 = setTimeout(() => setLeaving(true), reduce ? 900 : 2100);
    return () => clearTimeout(t1);
  }, []);

  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(onDone, 480);
    return () => clearTimeout(t);
  }, [leaving, onDone]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') setLeaving(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div
      role="status"
      aria-live="polite"
      onClick={() => setLeaving(true)}
      className={`lib-intro fixed inset-0 z-[90] cursor-pointer overflow-hidden bg-[#020204] transition-opacity duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
        leaving ? 'opacity-0' : 'opacity-100'
      }`}
    >
      {/* Cahaya horizon & cincin foton monokrom */}
      <div className="lib-intro-glow" aria-hidden="true" />
      <div className="lib-intro-ring" style={{ animationDelay: '0ms' }} aria-hidden="true" />
      <div className="lib-intro-ring" style={{ animationDelay: '360ms' }} aria-hidden="true" />
      <div className="lib-intro-slash" aria-hidden="true" />

      {/* Sapaan editorial */}
      <div className="relative z-10 flex h-full flex-col items-center justify-center px-6 text-center">
        <div className="lib-intro-badge">
          <LibraryIcon className="h-6 w-6 text-neutral-100" />
        </div>
        <h1 className="lib-intro-title mt-7 max-w-md break-words text-[30px] font-semibold leading-[1.12] tracking-[-0.03em] text-white sm:text-5xl">
          Ingin membaca apa{name ? ',' : ' hari ini?'}
          {name && (
            <>
              <br />
              <span className="bg-gradient-to-r from-neutral-100 via-neutral-300 to-neutral-500 bg-clip-text text-transparent">
                {name}?
              </span>
            </>
          )}
        </h1>
        <p className="lib-intro-sub mt-4 text-xs tracking-[0.16em] text-neutral-500 uppercase">
          Perpustakaan Lumi
        </p>
        <div className="lib-intro-bar mt-6" aria-hidden="true">
          <span />
        </div>
        <p className="lib-intro-skip mt-8 text-[11px] text-neutral-600">Ketuk untuk melewati</p>
      </div>
    </div>
  );
};
