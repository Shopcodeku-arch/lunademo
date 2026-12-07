import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';

interface CodeBodyProps {
  /** Kode yang sudah dirapikan (tanpa spasi/baris kosong di ujung). */
  code: string;
  /** Kode sedang ditulis: kotak mengikuti baris terbaru. */
  streaming: boolean;
  /** Label aksesibilitas kotak (mis. "Kode javascript"). */
  label: string;
}

/**
 * Kotak kode yang digulir DI DALAM kotaknya (tinggi dibatasi), jadi jawaban berisi kode panjang tidak memanjang
 * ke bawah. Dipakai bersama oleh blok kode biasa dan kartu berkas.
 */
export const CodeBody: React.FC<CodeBodyProps> = ({ code, streaming, label }) => {
  const [moreBelow, setMoreBelow] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  /** Saat kode sedang ditulis, kotak mengikuti baris terbaru, kecuali pengguna menggulir ke atas untuk membaca. */
  const followRef = useRef(true);
  const wasStreamingRef = useRef(false);

  const measure = useCallback(() => {
    const el = bodyRef.current;
    if (!el) return 0;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    setMoreBelow(distance > 8);
    return distance;
  }, []);

  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    // Juga pada pembaruan terakhir (saat penutup ``` tiba): baris terakhir yang masuk bersamaan tetap terlihat
    if ((streaming || wasStreamingRef.current) && followRef.current) el.scrollTop = el.scrollHeight;
    wasStreamingRef.current = streaming;
    measure();
  }, [code, streaming, measure]);

  const handleScroll = useCallback(() => {
    followRef.current = measure() < 32;
  }, [measure]);

  return (
    <div className="relative">
      <div
        ref={bodyRef}
        onScroll={handleScroll}
        tabIndex={0}
        role="region"
        aria-label={label}
        className="code-scroll scrollbar-thin max-h-[min(26rem,60vh)] overflow-auto bg-[#0a090f] p-3.5 font-mono text-[13px] leading-relaxed text-neutral-200 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-400/60 sm:p-4 sm:text-[13.5px]"
      >
        <pre className="!m-0 !bg-transparent !p-0 w-max min-w-full font-mono whitespace-pre [word-break:normal] [overflow-wrap:normal] [tab-size:2] selection:bg-indigo-500/30">
          <code>{code}</code>
        </pre>
      </div>
      {/* Penanda halus: masih ada kode di bawah yang bisa digulir */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 bottom-0 h-9 bg-gradient-to-t from-[#0a090f] to-transparent transition-opacity duration-150 ${
          moreBelow ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
};
