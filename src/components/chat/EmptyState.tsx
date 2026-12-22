import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, SendHorizontal } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { ModelVariant, UserProfile } from '../../types';
import { getModelDef } from '../../models';
import { BlackHole3D, type BlackHolePhase } from './BlackHole3D';
import { BlackHoleExplorer } from './BlackHoleExplorer';

interface PromptTemplate {
  text: string;
  prompt: string;
}

/** 9 template per mode → selalu tampil 3 baris mengambang per siklus, berganti otomatis ke 3 ide berikutnya. */
const TEMPLATE_POOL: Record<ModelVariant, PromptTemplate[]> = {
  pengetahuan: [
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
      text: 'Jelaskan cara kerja inflasi sehari-hari',
      prompt: 'Jelaskan cara kerja inflasi dan dampaknya bagi masyarakat dengan contoh sehari-hari.',
    },
    {
      text: 'Bagaimana cuaca dan kualitas udara hari ini?',
      prompt: 'Bagaimana kondisi cuaca dan kualitas udara di lokasi saya hari ini?',
    },
    {
      text: 'Ceritakan sejarah jalur rempah Nusantara',
      prompt: 'Jelaskan sejarah singkat jalur rempah Nusantara dan pengaruhnya terhadap perdagangan dunia.',
    },
    {
      text: 'Susun rencana belajar statistik 4 minggu',
      prompt: 'Susun rencana belajar 4 minggu untuk memahami dasar-dasar statistik dari nol, lengkap dengan target mingguan dan latihan soal.',
    },
    {
      text: 'Bandingkan energi surya, angin, dan nuklir',
      prompt: 'Buat perbandingan objektif kelebihan, kekurangan, dan potensi energi surya, angin, dan nuklir di Indonesia.',
    },
    {
      text: 'Jam berapa sekarang di Tokyo dan London?',
      prompt: 'Jam berapa dan hari apa sekarang di Jakarta, Tokyo, dan London?',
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
      text: 'Pilih prioritas buat minggu yang sibuk',
      prompt: 'Kerjaan dan urusan pribadiku lagi numpuk banget. Bantu aku ngobrol pelan-pelan buat nentuin mana yang penting dulu.',
    },
    {
      text: 'Lempar topik seru buat teman minum kopi',
      prompt: 'Lagi santai minum kopi nih, lemparin pertanyaan unik atau topik obrolan seru buat kita bahas!',
    },
    {
      text: 'Bikin playlist lagu malam biar rileks',
      prompt: 'Rekomendasiin suasana dan jenis lagu yang cocok buat playlist santai malam hari sebelum tidur.',
    },
    {
      text: 'Gimana caranya bilang tidak tanpa rasa bersalah?',
      prompt: 'Aku sering nggak enakan kalau mau menolak permintaan orang. Gimana cara bilang tidak dengan sopan tanpa rasa bersalah?',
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
      text: 'Rancang struktur REST API Express yang aman',
      prompt: 'Rancang struktur folder dan contoh kode dasar REST API yang aman menggunakan Express dan TypeScript lengkap dengan validasi input.',
    },
    {
      text: 'Optimasi query SQL yang mulai melambat',
      prompt: 'Bagaimana strategi sistematis mengoptimasi query SQL yang mulai lambat saat tabel sudah berisi jutaan baris?',
    },
    {
      text: 'Buatkan modal React aksesibel dan ringan',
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
    {
      text: 'Cara mencegah race condition di React hooks',
      prompt: 'Jelaskan penyebab race condition saat fetch data di React useEffect dan pola terbaik untuk mencegahnya dengan AbortController.',
    },
    {
      text: 'Buat regex validasi input nomor HP Indonesia',
      prompt: 'Buatkan regex TypeScript yang rapi untuk memvalidasi dan menormalisasi nomor HP Indonesia (+62 atau 08) lengkap dengan contoh kasus.',
    },
  ],
};

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const SLOTS_PER_BATCH = 3;
const IDLE_MS = 4000;
const CHAR_STAGGER_SUCK = 0.017;
const CHAR_DURATION_SUCK = 0.48;
const CHAR_STAGGER_SPAWN = 0.02;
const CHAR_DURATION_SPAWN = 0.44;
const MAX_STAGGER_TOTAL = 0.68;
const SEND_FLIGHT_MS = 260;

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
 * Layar awal obsidian monokrom dengan 3 template pertanyaan mengambang (tanpa kotak input):
 * - Huruf tersedot satu per satu masuk ke Black Hole 3D lalu 3 kalimat baru keluar satu per satu.
 * - Setiap baris memiliki ikon pesawat kertas di ujung kanan; klik langsung memainkan animasi kirim & memicu Lumi.
 * - Setiap fase memakai timer lokal di dalam useEffect-nya sendiri sehingga tidak pernah saling membatalkan.
 */
export const EmptyState: React.FC<EmptyStateProps> = ({ currentUser, selectedModel, onSendPrompt }) => {
  const model = getModelDef(selectedModel);
  const pool = useMemo(() => TEMPLATE_POOL[model.id] ?? TEMPLATE_POOL.pengetahuan, [model.id]);
  const batchCount = Math.max(1, Math.ceil(pool.length / SLOTS_PER_BATCH));
  const fullName = (currentUser.displayName || currentUser.username || 'Pengguna').trim();
  const firstName = fullName.split(/\s+/)[0] || 'Pengguna';

  const [batchIndex, setBatchIndex] = useState(0);
  const [phase, setPhase] = useState<BlackHolePhase>('spawning');
  const [paused, setPaused] = useState(false);
  const [sendingSlot, setSendingSlot] = useState<number | null>(null);
  const [explorerOpen, setExplorerOpen] = useState(false);
  const [reduced] = useState(() => prefersReducedMotion());

  const holeWrapRef = useRef<HTMLDivElement>(null);
  const slotRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const offsetsRef = useRef<Map<string, { dx: number; dy: number }>>(new Map());
  const fallbackYRef = useRef<number[]>([-160, -205, -250]);
  const mountedRef = useRef(true);
  const sendTimerRef = useRef<number | null>(null);
  const recoverTimerRef = useRef<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (sendTimerRef.current) window.clearTimeout(sendTimerRef.current);
      if (recoverTimerRef.current) window.clearTimeout(recoverTimerRef.current);
    };
  }, []);

  // Ambil tepat 3 template aktif untuk batch saat ini
  const activeItems = useMemo(() => {
    const start = (batchIndex % batchCount) * SLOTS_PER_BATCH;
    return Array.from({ length: SLOTS_PER_BATCH }, (_, slot) => pool[(start + slot) % pool.length]);
  }, [pool, batchIndex, batchCount]);

  const tokenizedItems = useMemo(() => activeItems.map((it) => tokenizeSentence(it.text)), [activeItems]);

  const maxChars = useMemo(
    () => Math.max(...tokenizedItems.map((t) => t.totalChars), 1),
    [tokenizedItems]
  );

  // Jarak stagger adaptif agar terasa satu per satu tanpa membuat siklus lambat
  const suckStagger = Math.min(CHAR_STAGGER_SUCK, MAX_STAGGER_TOTAL / maxChars);
  const spawnStagger = Math.min(CHAR_STAGGER_SPAWN, MAX_STAGGER_TOTAL / maxChars);
  const suckTotalMs = Math.round(((maxChars - 1) * suckStagger + CHAR_DURATION_SUCK) * 1000) + 120;
  const spawnTotalMs = Math.round(((maxChars - 1) * spawnStagger + CHAR_DURATION_SPAWN) * 1000) + 120;

  // Ukur vektor dari setiap karakter ke pusat Black Hole 3D (tanpa memicu setState/loop!)
  const measureOffsets = useCallback(() => {
    const hole = holeWrapRef.current;
    if (!hole) return;
    const holeRect = hole.getBoundingClientRect();
    const holeX = holeRect.left + holeRect.width * 0.5;
    const holeY = holeRect.top + holeRect.height * 0.5;

    const nextMap = new Map<string, { dx: number; dy: number }>();
    const nextFallbackY = [...fallbackYRef.current];

    slotRefs.current.forEach((btn, slot) => {
      if (!btn) return;
      const br = btn.getBoundingClientRect();
      const dyRow = holeY - (br.top + br.height * 0.5);
      if (Number.isFinite(dyRow) && dyRow < -20 && dyRow > -700) {
        nextFallbackY[slot] = Math.round(dyRow);
      }
      btn.querySelectorAll<HTMLElement>('[data-bh-char]').forEach((node) => {
        const key = node.dataset.bhChar;
        if (!key) return;
        const r = node.getBoundingClientRect();
        nextMap.set(key, {
          dx: holeX - (r.left + r.width * 0.5),
          dy: holeY - (r.top + r.height * 0.5),
        });
      });
    });

    if (nextMap.size > 0) offsetsRef.current = nextMap;
    fallbackYRef.current = nextFallbackY;
  }, []);

  // Re-ukur diam-diam saat posisi teks sedang idle (tanpa re-render tambahan)
  useLayoutEffect(() => {
    if (phase !== 'idle' || sendingSlot !== null) return;
    const raf = window.requestAnimationFrame(measureOffsets);
    return () => window.cancelAnimationFrame(raf);
  }, [phase, batchIndex, model.id, sendingSlot, measureOffsets]);

  useEffect(() => {
    const onResize = () => {
      if (phase === 'idle' && sendingSlot === null) measureOffsets();
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [phase, sendingSlot, measureOffsets]);

  // Reset siklus saat mode Lumi berganti
  const prevModelRef = useRef(model.id);
  useEffect(() => {
    if (prevModelRef.current === model.id) return;
    prevModelRef.current = model.id;
    setSendingSlot(null);
    setBatchIndex(0);
    setPhase('spawning');
  }, [model.id]);

  // Pemicu manual atau otomatis: ukur posisi karakter akurat lalu tarik ke lubang hitam
  const startSuck = useCallback(() => {
    if (sendingSlot !== null || phase !== 'idle') return;
    measureOffsets();
    setPhase('sucking');
  }, [sendingSlot, phase, measureOffsets]);

  // State machine independen per fase: setiap efek hanya mengelola timernya sendiri sehingga tidak pernah saling membatalkan!
  useEffect(() => {
    if (sendingSlot !== null || explorerOpen) return;

    if (phase === 'spawning') {
      const t = window.setTimeout(() => setPhase('idle'), reduced ? 160 : spawnTotalMs);
      return () => window.clearTimeout(t);
    }

    if (phase === 'sucking') {
      const t = window.setTimeout(() => {
        setBatchIndex((prev) => (prev + 1) % batchCount);
        setPhase('spawning');
      }, reduced ? 160 : suckTotalMs);
      return () => window.clearTimeout(t);
    }

    if (phase === 'idle' && !paused) {
      const t = window.setTimeout(() => {
        measureOffsets();
        setPhase('sucking');
      }, IDLE_MS);
      return () => window.clearTimeout(t);
    }

    return undefined;
  }, [phase, paused, sendingSlot, explorerOpen, batchCount, reduced, spawnTotalMs, suckTotalMs, measureOffsets]);

  // Kirim prompt otomatis dengan animasi pesawat kertas meluncur + aman bila batal (mis. modal login muncul)
  const handlePick = useCallback(
    (slot: number, item: PromptTemplate) => {
      if (sendingSlot !== null) return;
      if (sendTimerRef.current) window.clearTimeout(sendTimerRef.current);
      if (recoverTimerRef.current) window.clearTimeout(recoverTimerRef.current);

      setPaused(true);
      setSendingSlot(slot);

      sendTimerRef.current = window.setTimeout(() => {
        void onSendPrompt(item.prompt);
      }, reduced ? 80 : SEND_FLIGHT_MS);

      // Bila layar masih tetap berada di EmptyState (mis. harus login Google dulu), kembalikan agar tidak macet
      recoverTimerRef.current = window.setTimeout(() => {
        if (!mountedRef.current) return;
        setSendingSlot(null);
        setPaused(false);
        setPhase('idle');
      }, 900);
    },
    [sendingSlot, onSendPrompt, reduced]
  );

  // Hitung vektor ke pusat Black Hole per huruf
  const getVector = (slot: number, charIdx: number, totalChars: number) => {
    const key = `${slot}-${charIdx}`;
    if (phase === 'sucking') {
      const measured = offsetsRef.current.get(key);
      if (measured && Number.isFinite(measured.dx) && Number.isFinite(measured.dy)) {
        return measured;
      }
    }
    const norm = totalChars > 1 ? charIdx / (totalChars - 1) - 0.5 : 0;
    return {
      dx: -norm * 210,
      dy: fallbackYRef.current[slot] ?? -175 - slot * 42,
    };
  };

  const blackHolePhase: BlackHolePhase = sendingSlot !== null ? 'sucking' : phase;

  return (
    <div className="msg-in flex w-full flex-col items-center justify-center px-1 sm:px-2 pb-2 pt-0 text-center sm:py-2">
      {/* Aset 3D Black Hole monokrom di tengah — klik/sentuh untuk masuk ke tampilan 3D interaktif */}
      <div ref={holeWrapRef} className="relative z-10 flex items-center justify-center">
        <button
          type="button"
          onClick={() => setExplorerOpen(true)}
          aria-label="Masuk ke tampilan 3D Black Hole"
          title="Klik untuk masuk & putar Black Hole 3D"
          className="group relative flex items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40 cursor-pointer transition-transform duration-300 ease-out hover:scale-[1.04] active:scale-[0.95]"
        >
          <BlackHole3D
            phase={blackHolePhase}
            paused={explorerOpen}
            className="h-[172px] w-[272px] sm:h-[196px] sm:w-[316px] lg:h-[212px] lg:w-[344px]"
          />
        </button>
      </div>

      {/* Sapaan utama obsidian-putih bersih */}
      <div className="relative z-[5] mt-0.5 w-full max-w-2xl space-y-1 sm:mt-1">
        <h1
          data-testid="greeting"
          className="text-[22px] font-medium leading-[1.2] tracking-[-0.025em] text-white [overflow-wrap:anywhere] sm:text-[28px] lg:text-[31px]"
        >
          Halo {firstName}, apa yang ingin Anda tanyakan?
        </h1>
        <p className="text-[12px] font-normal tracking-[0.01em] text-[#8d909d] sm:text-[13px]">
          {model.name} · {model.badge}
        </p>
      </div>

      {/* 3 teks template mengambang TANPA kotak input — ujung kanan punya pesawat kertas klik kirim */}
      <div
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => {
          if (sendingSlot === null) setPaused(false);
        }}
        className="relative z-[6] mt-4 flex w-full max-w-md flex-col items-stretch sm:mt-5"
      >
        <div className="flex flex-col divide-y divide-white/[0.06]" role="list" aria-label="Saran pertanyaan">
          {activeItems.map((item, slot) => {
            const { words, totalChars } = tokenizedItems[slot];
            const isSendingThis = sendingSlot === slot;
            const isDimmedOut = sendingSlot !== null && !isSendingThis;
            const rowStaggerOffset = slot * 0.045;

            return (
              <motion.button
                key={`slot-${slot}`}
                ref={(el) => {
                  slotRefs.current[slot] = el;
                }}
                type="button"
                role="listitem"
                disabled={sendingSlot !== null}
                onClick={() => handlePick(slot, item)}
                animate={
                  isSendingThis
                    ? { x: 18, opacity: 0.15, scale: 0.985 }
                    : isDimmedOut
                      ? { opacity: 0, y: 8, scale: 0.97 }
                      : { x: 0, y: 0, opacity: 1, scale: 1 }
                }
                transition={{
                  duration: isSendingThis ? 0.24 : 0.18,
                  ease: [0.22, 1, 0.36, 1],
                }}
                whileTap={sendingSlot === null ? { scale: 0.985 } : undefined}
                aria-label={`Kirim pertanyaan: ${item.text}`}
                className="group relative flex w-full items-center justify-between gap-3 py-2 text-left transition-opacity focus:outline-none focus-visible:text-white disabled:cursor-default sm:py-2.5"
              >
                {/* Jejak cahaya foton tipis saat baris dikirim */}
                <AnimatePresence>
                  {isSendingThis && (
                    <motion.span
                      aria-hidden="true"
                      initial={{ scaleX: 0, opacity: 0.85 }}
                      animate={{ scaleX: 1, opacity: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
                      className="pointer-events-none absolute inset-x-0 bottom-0 h-px origin-left bg-gradient-to-r from-transparent via-white to-white"
                    />
                  )}
                </AnimatePresence>

                <span
                  key={`bh-row-${model.id}-${batchIndex}-${slot}`}
                  className="min-w-0 flex-1 text-[13.5px] font-normal leading-[1.45] tracking-[-0.005em] text-[#cfd3de] transition-colors duration-200 group-hover:text-white sm:text-[14.5px]"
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
                          const { dx, dy } = getVector(slot, idx, totalChars);
                          const norm = totalChars > 1 ? idx / (totalChars - 1) - 0.5 : 0;
                          const swirlAngle = Math.round(norm * 56 + 20);

                          if (reduced) {
                            return (
                              <motion.span
                                key={idx}
                                data-bh-char={`${slot}-${idx}`}
                                aria-hidden="true"
                                className="inline-block"
                                initial={{ opacity: phase === 'spawning' ? 0 : 1 }}
                                animate={{ opacity: phase === 'sucking' ? 0 : 1 }}
                                transition={{ duration: 0.16 }}
                              >
                                {char}
                              </motion.span>
                            );
                          }

                          const animateState =
                            phase === 'sucking'
                              ? {
                                  x: [0, dx * 0.24 + (norm >= 0 ? -9 : 9), dx],
                                  y: [0, dy * 0.36, dy],
                                  scale: [1, 0.72, 0.04],
                                  rotate: [0, -swirlAngle * 0.4, -swirlAngle],
                                  opacity: [1, 0.88, 0],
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
                                  x: dx * 0.88,
                                  y: dy * 0.94,
                                  scale: 0.08,
                                  rotate: swirlAngle * 0.75,
                                  opacity: 0,
                                }
                              : false;

                          const transitionConfig =
                            phase === 'sucking'
                              ? {
                                  duration: CHAR_DURATION_SUCK,
                                  delay: rowStaggerOffset + idx * suckStagger,
                                  times: [0, 0.36, 1],
                                  ease: [0.55, 0.03, 0.92, 0.22] as const,
                                }
                              : phase === 'spawning'
                                ? {
                                    duration: CHAR_DURATION_SPAWN,
                                    delay: rowStaggerOffset + idx * spawnStagger,
                                    ease: [0.16, 1, 0.3, 1] as const,
                                  }
                                : { duration: 0.18 };

                          return (
                            <motion.span
                              key={idx}
                              data-bh-char={`${slot}-${idx}`}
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
                  <span className="sr-only">{item.text}</span>
                </span>

                {/* Pesawat kertas di ujung teks — meluncur keren saat diklik */}
                <motion.span
                  aria-hidden="true"
                  className="ml-2 flex shrink-0 items-center justify-center"
                  animate={
                    isSendingThis
                      ? { x: [0, -5, 48], y: [0, 1, -8], scale: [1, 0.9, 1.15], rotate: [0, -8, -16], opacity: [1, 1, 0] }
                      : { x: 0, y: 0, scale: 1, rotate: 0, opacity: phase === 'sucking' ? 0.28 : 1 }
                  }
                  transition={{ duration: isSendingThis ? 0.28 : 0.22, ease: [0.22, 1, 0.36, 1] }}
                >
                  <SendHorizontal className="h-[15px] w-[15px] text-[#8d909d] transition-colors duration-200 group-hover:translate-x-0.5 group-hover:text-white" />
                </motion.span>
              </motion.button>
            );
          })}
        </div>

        {/* Tombol Ide berikutnya / indikator mengirim */}
        <div className="mt-2.5 flex h-6 items-center justify-center sm:mt-3">
          <AnimatePresence mode="wait">
            {sendingSlot !== null ? (
              <motion.span
                key="sending-status"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="luna-shimmer-text text-[12px] font-medium"
              >
                Mengirim ke Lumi…
              </motion.span>
            ) : (
              <motion.button
                key="next-idea"
                type="button"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={startSuck}
                disabled={phase !== 'idle'}
                className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[#8d909d] transition-colors hover:text-white disabled:opacity-45"
                aria-label="Tampilkan 3 ide pertanyaan berikutnya"
              >
                <RefreshCw className={`h-3 w-3 ${phase === 'sucking' ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>Ide berikutnya</span>
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Mode eksplorasi 3D fullscreen saat Black Hole diklik/disentuh */}
      <BlackHoleExplorer isOpen={explorerOpen} onClose={() => setExplorerOpen(false)} />
    </div>
  );
};
