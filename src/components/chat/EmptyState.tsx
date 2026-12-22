import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, SendHorizontal } from 'lucide-react';
import { motion } from 'motion/react';
import type { ModelVariant, UserProfile } from '../../types';
import { getModelDef } from '../../models';
import { BlackHole3D, type BlackHolePhase } from './BlackHole3D';

interface PromptTemplate {
  text: string;
  prompt: string;
}

/** Kumpulan template pertanyaan yang huruf demi huruf tersedot masuk & keluar dari Black Hole 3D. */
const TEMPLATE_POOL: Record<ModelVariant, PromptTemplate[]> = {
  pengetahuan: [
    {
      text: 'Jelaskan cara kerja inflasi dalam kehidupan',
      prompt: 'Jelaskan cara kerja inflasi dan dampaknya bagi masyarakat dengan contoh sehari-hari.',
    },
    {
      text: 'Apa yang terjadi di dunia hari ini?',
      prompt: 'Apa berita penting dan kejadian terbaru yang sedang terjadi di Indonesia dan dunia hari ini?',
    },
    {
      text: 'Siapa presiden Indonesia sekarang ini?',
      prompt: 'Siapa presiden dan wakil presiden Indonesia yang sedang menjabat sekarang ini?',
    },
    {
      text: 'Bagaimana lubang hitam melengkungkan waktu?',
      prompt: 'Jelaskan secara mudah dipahami bagaimana lubang hitam melengkungkan ruang dan waktu menurut teori relativitas umum.',
    },
    {
      text: 'Susun rencana belajar statistik 4 minggu',
      prompt: 'Susun rencana belajar 4 minggu untuk memahami dasar-dasar statistik dari nol, lengkap dengan target mingguan dan latihan soal.',
    },
    {
      text: 'Ceritakan sejarah jalur rempah Nusantara',
      prompt: 'Jelaskan sejarah singkat jalur rempah Nusantara dan pengaruhnya terhadap perdagangan dunia.',
    },
    {
      text: 'Bagaimana cuaca dan kualitas udara hari ini?',
      prompt: 'Bagaimana kondisi cuaca dan kualitas udara di lokasi saya hari ini?',
    },
    {
      text: 'Bandingkan energi surya, angin, dan nuklir',
      prompt: 'Buat perbandingan objektif kelebihan, kekurangan, dan potensi energi surya, angin, dan nuklir di Indonesia.',
    },
  ],
  teman: [
    {
      text: 'Aku pengin cerita soal hariku, dengerin yuk',
      prompt: 'Hai Lumi, aku lagi pengin cerita soal hariku. Boleh dengerin?',
    },
    {
      text: 'Ide kegiatan seru sendirian di rumah',
      prompt: 'Aku lagi bosan nih. Kasih ide kegiatan seru yang bisa kulakukan sendirian di rumah dong.',
    },
    {
      text: 'Cara tenang biar nggak overthinking malam ini',
      prompt: 'Aku sering overthinking pas malam sebelum tidur. Ada cara santai yang beneran ampuh buat nenangin pikiran?',
    },
    {
      text: 'Rekomendasi film ringan bikin hati hangat',
      prompt: 'Rekomendasiin 5 film atau serial yang ringan dan bikin hati hangat buat ditonton akhir pekan ini.',
    },
    {
      text: 'Bantu susun ucapan tulus untuk sahabatku',
      prompt: 'Bantu aku menulis ucapan selamat ulang tahun yang hangat, tulus, dan nggak klise buat sahabatku.',
    },
    {
      text: 'Ngobrol pelan buat pilih prioritas minggu ini',
      prompt: 'Kerjaan dan urusan pribadiku lagi numpuk banget. Bantu aku ngobrol pelan-pelan buat nentuin mana yang penting dulu.',
    },
    {
      text: 'Lempar topik seru buat teman minum kopi',
      prompt: 'Lagi santai minum kopi nih, lemparin pertanyaan unik atau topik obrolan seru buat kita bahas!',
    },
  ],
  coder: [
    {
      text: 'Buatkan rate limiter TypeScript yang rapi',
      prompt: 'Tuliskan implementasi TypeScript untuk antrean pembatas laju (rate limiter) dengan exponential backoff beserta contoh penggunaannya.',
    },
    {
      text: 'Bantu lacak bug sulit di kode aku',
      prompt: 'Saya punya bug yang sulit dicari. Informasi apa saja yang perlu saya kirim (kode, pesan error, langkah mereproduksi) agar kamu bisa menemukan akar masalahnya dengan cepat?',
    },
    {
      text: 'Rancang arsitektur REST API Express aman',
      prompt: 'Rancang struktur folder dan contoh kode dasar REST API yang aman menggunakan Express dan TypeScript lengkap dengan validasi input.',
    },
    {
      text: 'Optimasi query SQL yang mulai melambat',
      prompt: 'Bagaimana strategi sistematis mengoptimasi query SQL yang mulai lambat saat tabel sudah berisi jutaan baris?',
    },
    {
      text: 'Buatkan modal React aksesibel & ringan',
      prompt: 'Buatkan komponen modal dialog yang aksesibel (keyboard Escape, focus trap, aria attributes) dengan React, TypeScript, dan Tailwind CSS.',
    },
    {
      text: 'Bandingkan WebSocket, SSE, dan Polling',
      prompt: 'Bandingkan WebSocket, Server-Sent Events (SSE), dan Long Polling beserta kapan sebaiknya memilih masing-masing.',
    },
    {
      text: 'Tulis skrip Git rapikan branch lama',
      prompt: 'Buatkan skrip bash yang aman (dengan mode dry-run) untuk membersihkan branch Git lokal yang sudah di-merge.',
    },
  ],
};

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const IDLE_MS = 3200;
const CHAR_STAGGER_SUCK = 0.022;
const CHAR_DURATION_SUCK = 0.56;
const CHAR_STAGGER_SPAWN = 0.026;
const CHAR_DURATION_SPAWN = 0.52;
const MAX_STAGGER_TOTAL = 1.05;

interface CharEntry {
  char: string;
  idx: number;
}

interface WordGroup {
  word: string;
  chars: CharEntry[];
  isSpace: boolean;
}

/** Pisahkan kalimat per kata & karakter agar tidak memotong kata di tengah saat wrap di mobile. */
function tokenizeSentence(text: string): { words: WordGroup[]; totalChars: number } {
  const tokens = text.split(/(\s+)/);
  const words: WordGroup[] = [];
  let cursor = 0;

  for (const token of tokens) {
    if (!token) continue;
    const isSpace = /^\s+$/.test(token);
    const chars: CharEntry[] = Array.from(token).map((char) => ({ char, idx: cursor++ }));
    words.push({ word: token, chars, isSpace });
  }
  return { words, totalChars: Math.max(cursor, 1) };
}

interface EmptyStateProps {
  currentUser: UserProfile;
  selectedModel: ModelVariant;
  onSendPrompt: (prompt: string) => void | Promise<void>;
}

/**
 * Layar awal obsidian monokrom selaras dengan Black Hole 3D:
 * setiap huruf template pertanyaan tersedot satu per satu ke dalam horizon peristiwa,
 * lalu kalimat berbeda keluar satu per satu sesuai urutan baca.
 */
export const EmptyState: React.FC<EmptyStateProps> = ({ currentUser, selectedModel, onSendPrompt }) => {
  const model = getModelDef(selectedModel);
  const templates = useMemo(() => TEMPLATE_POOL[model.id] ?? TEMPLATE_POOL.pengetahuan, [model.id]);
  const fullName = (currentUser.displayName || currentUser.username || 'Pengguna').trim();
  const firstName = fullName.split(/\s+/)[0] || 'Pengguna';

  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<BlackHolePhase>('spawning');
  const [paused, setPaused] = useState(false);
  const [pullY, setPullY] = useState(-168);
  const [reduced] = useState(() => prefersReducedMotion());

  const holeWrapRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const textBoxRef = useRef<HTMLSpanElement>(null);
  const timerRef = useRef<number | null>(null);
  const charOffsetsRef = useRef<Map<number, { dx: number; dy: number }>>(new Map());
  const [offsetTick, setOffsetTick] = useState(0);

  const currentTemplate = templates[index % templates.length] ?? templates[0];
  const { words, totalChars } = useMemo(() => tokenizeSentence(currentTemplate.text), [currentTemplate.text]);

  // Jarak stagger adaptif supaya kalimat pendek maupun panjang tetap terasa lincah dan jelas satu per satu
  const suckStagger = Math.min(CHAR_STAGGER_SUCK, MAX_STAGGER_TOTAL / totalChars);
  const spawnStagger = Math.min(CHAR_STAGGER_SPAWN, MAX_STAGGER_TOTAL / totalChars);
  const suckTotalMs = Math.round(((totalChars - 1) * suckStagger + CHAR_DURATION_SUCK) * 1000) + 90;
  const spawnTotalMs = Math.round(((totalChars - 1) * spawnStagger + CHAR_DURATION_SPAWN) * 1000) + 90;

  // Ukur vektor persis dari setiap karakter menuju titik pusat Black Hole 3D
  const measureOffsets = useCallback(() => {
    const hole = holeWrapRef.current;
    const slot = slotRef.current;
    if (!hole || !slot) return;

    const holeRect = hole.getBoundingClientRect();
    const slotRect = slot.getBoundingClientRect();
    const holeX = holeRect.left + holeRect.width * 0.5;
    const holeY = holeRect.top + holeRect.height * 0.5;
    const slotCenterY = slotRect.top + slotRect.height * 0.5;
    const dyFallback = holeY - slotCenterY;
    if (Number.isFinite(dyFallback) && dyFallback < -30 && dyFallback > -560) {
      setPullY(Math.round(dyFallback));
    }

    const box = textBoxRef.current;
    if (!box) return;
    const nextMap = new Map<number, { dx: number; dy: number }>();
    const charNodes = box.querySelectorAll<HTMLElement>('[data-bh-char]');
    charNodes.forEach((node) => {
      const id = Number(node.dataset.bhChar);
      if (!Number.isFinite(id)) return;
      const r = node.getBoundingClientRect();
      nextMap.set(id, {
        dx: holeX - (r.left + r.width * 0.5),
        dy: holeY - (r.top + r.height * 0.5),
      });
    });
    if (nextMap.size > 0) {
      charOffsetsRef.current = nextMap;
      setOffsetTick((t) => t + 1);
    }
  }, []);

  // Re-ukur hanya saat posisi huruf sedang diam (tanpa transform animasi) supaya vektor ke Black Hole akurat
  useLayoutEffect(() => {
    if (phase !== 'idle') return;
    const raf = window.requestAnimationFrame(measureOffsets);
    return () => window.cancelAnimationFrame(raf);
  }, [currentTemplate.text, phase, measureOffsets]);

  useEffect(() => {
    const onResize = () => {
      if (phase === 'idle') measureOffsets();
    };
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    if (holeWrapRef.current) ro?.observe(holeWrapRef.current);
    if (slotRef.current) ro?.observe(slotRef.current);
    window.addEventListener('resize', onResize);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [measureOffsets, phase]);

  // Reset template saat mode Lumi berganti
  useEffect(() => {
    setIndex(0);
    setPhase('spawning');
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setPhase('idle'), reduced ? 160 : spawnTotalMs);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model.id, reduced]);

  const triggerCycle = useCallback(() => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    // Pastikan posisi setiap huruf akurat tepat sebelum tersedot masuk
    measureOffsets();
    setPhase('sucking');
    timerRef.current = window.setTimeout(() => {
      setIndex((prev) => (templates.length <= 1 ? 0 : (prev + 1) % templates.length));
      setPhase('spawning');
    }, reduced ? 180 : suckTotalMs);
  }, [measureOffsets, templates.length, reduced, suckTotalMs]);

  // Setelah index baru selesai render dalam fase spawning, jadwal transisi ke idle
  useEffect(() => {
    if (phase !== 'spawning') return;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setPhase('idle'), reduced ? 180 : spawnTotalMs);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [phase, index, reduced, spawnTotalMs]);

  // Siklus otomatis: diam -> huruf tersedot satu per satu -> huruf kalimat baru keluar satu per satu
  useEffect(() => {
    if (phase !== 'idle' || paused) return;
    timerRef.current = window.setTimeout(() => {
      triggerCycle();
    }, IDLE_MS);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [phase, paused, triggerCycle]);

  useEffect(
    () => () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    },
    []
  );

  // Hitung vektor ke pusat Black Hole: pakai hasil ukur saat sucking, fallback halus saat kalimat baru spawn
  const getVector = (charIdx: number, mode: BlackHolePhase) => {
    if (mode === 'sucking') {
      const measured = charOffsetsRef.current.get(charIdx);
      if (measured && Number.isFinite(measured.dx) && Number.isFinite(measured.dy)) {
        return measured;
      }
    }
    const norm = totalChars > 1 ? charIdx / (totalChars - 1) - 0.5 : 0;
    return { dx: -norm * 220, dy: pullY };
  };

  void offsetTick;

  return (
    <div className="msg-in flex w-full flex-col items-center justify-center px-1 pb-4 pt-1 text-center sm:px-2 sm:py-4">
      {/* Aset 3D Black Hole monokrom di tengah (z-10 agar tiap huruf benar-benar masuk ke balik horizon hitam) */}
      <div ref={holeWrapRef} className="relative z-10 flex items-center justify-center">
        <BlackHole3D
          phase={phase}
          className="h-[188px] w-[288px] sm:h-[232px] sm:w-[356px]"
        />
      </div>

      {/* Sapaan utama obsidian-putih bersih ala Gemini */}
      <div className="relative z-[5] mt-1 w-full max-w-xl space-y-1.5 sm:mt-2">
        <h1
          data-testid="greeting"
          className="text-[26px] font-medium leading-[1.2] tracking-[-0.025em] text-white [overflow-wrap:anywhere] sm:text-[36px]"
        >
          Halo {firstName}, apa yang ingin Anda tanyakan?
        </h1>
        <p className="text-[12.5px] font-normal tracking-[0.01em] text-[#8d909d] sm:text-[13px]">
          {model.name} · {model.badge}
        </p>
      </div>

      {/* Slot template pertanyaan: huruf tersedot satu per satu & kalimat baru muncul satu per satu berurutan */}
      <div
        ref={slotRef}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={() => setPaused(false)}
        className="relative z-[6] mt-7 flex min-h-[96px] w-full max-w-lg flex-col items-center justify-center sm:mt-8"
      >
        <button
          type="button"
          onClick={() => void onSendPrompt(currentTemplate.prompt)}
          className="group relative flex w-full max-w-[460px] items-center justify-between gap-3 rounded-2xl border border-white/[0.11] bg-white/[0.03] px-4 py-3.5 text-left transition-colors duration-200 hover:border-white/[0.26] hover:bg-white/[0.06] sm:px-5"
          aria-label={`Kirim pertanyaan: ${currentTemplate.text}`}
        >
          <span
            ref={textBoxRef}
            key={`bh-sentence-${model.id}-${index}`}
            className="min-w-0 flex-1 text-[13.5px] font-medium leading-[1.55] tracking-[-0.005em] text-[#e6e7ed] group-hover:text-white sm:text-[14.5px]"
          >
            {words.map((group, wi) => {
              if (group.isSpace) {
                return (
                  <span key={`sp-${wi}`} className="whitespace-pre">
                    {group.word}
                  </span>
                );
              }
              return (
                <span key={`w-${wi}`} className="inline-flex whitespace-nowrap">
                  {group.chars.map(({ char, idx }) => {
                    const { dx, dy } = getVector(idx, phase);
                    const norm = totalChars > 1 ? idx / (totalChars - 1) - 0.5 : 0;
                    const swirlAngle = Math.round(norm * 64 + 24);

                    if (reduced) {
                      return (
                        <motion.span
                          key={idx}
                          data-bh-char={idx}
                          className="inline-block"
                          initial={{ opacity: phase === 'spawning' ? 0 : 1 }}
                          animate={{ opacity: phase === 'sucking' ? 0 : 1 }}
                          transition={{ duration: 0.18 }}
                        >
                          {char}
                        </motion.span>
                      );
                    }

                    const animateState =
                      phase === 'sucking'
                        ? {
                            x: [0, dx * 0.22 + (norm >= 0 ? -10 : 10), dx],
                            y: [0, dy * 0.34, dy],
                            scale: [1, 0.72, 0.04],
                            rotate: [0, -swirlAngle * 0.45, -swirlAngle],
                            opacity: [1, 0.85, 0],
                          }
                        : {
                            x: 0,
                            y: 0,
                            scale: 1,
                            rotate: 0,
                            opacity: 1,
                          };

                    const initialState =
                      phase === 'spawning'
                        ? {
                            x: dx * 0.92,
                            y: dy * 0.96,
                            scale: 0.06,
                            rotate: swirlAngle * 0.85,
                            opacity: 0,
                          }
                        : false;

                    const transitionConfig =
                      phase === 'sucking'
                        ? {
                            duration: CHAR_DURATION_SUCK,
                            delay: idx * suckStagger,
                            times: [0, 0.36, 1],
                            ease: [0.55, 0.03, 0.92, 0.22] as const,
                          }
                        : phase === 'spawning'
                          ? {
                              duration: CHAR_DURATION_SPAWN,
                              delay: idx * spawnStagger,
                              ease: [0.16, 1, 0.3, 1] as const,
                            }
                          : { duration: 0.2 };

                    return (
                      <motion.span
                        key={idx}
                        data-bh-char={idx}
                        aria-hidden="true"
                        className="inline-block will-change-transform"
                        style={{ transformOrigin: 'center center' }}
                        initial={initialState}
                        animate={animateState}
                        transition={transitionConfig}
                      >
                        {char}
                      </motion.span>
                    );
                  })}
                </span>
              );
            })}
            <span className="sr-only">{currentTemplate.text}</span>
          </span>
          <SendHorizontal
            className="h-4 w-4 shrink-0 text-[#8d909d] transition-all duration-200 group-hover:translate-x-0.5 group-hover:text-white"
            aria-hidden="true"
          />
        </button>

        {/* Tombol kecil untuk memicu tarikan lubang hitam ke kalimat berikutnya */}
        <button
          type="button"
          onClick={triggerCycle}
          disabled={phase !== 'idle'}
          className="mt-3.5 inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[#7c7f8e] transition-colors hover:text-white disabled:opacity-40"
          aria-label="Tampilkan template pertanyaan lain"
        >
          <RefreshCw className={`h-3 w-3 ${phase === 'sucking' ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Ide berikutnya</span>
        </button>
      </div>
    </div>
  );
};
