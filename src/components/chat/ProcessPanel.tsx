import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { currentStep, type StepId, type StepItem } from '../../utils/processSteps';

interface ProcessPanelProps {
  /** Langkah proses (hanya ada selama sesi berjalan; tidak disimpan ke database). */
  steps?: StepItem[];
  /** Catatan berpikir ringkas Luna. */
  thinking?: string;
  /** Lama Luna berpikir (ms), bila diketahui. */
  thinkingMs?: number;
  /** Jawaban masih dibuat. */
  live: boolean;
  /** Teks jawaban sudah mulai tampil. */
  answering: boolean;
}

/** 0,8 dtk · 12 dtk · 1 mnt 5 dtk */
export function formatDuration(ms: number): string {
  const s = Math.max(0, ms) / 1000;
  if (s < 10) return `${s.toFixed(1).replace('.', ',')} dtk`;
  if (s < 60) return `${Math.round(s)} dtk`;
  const m = Math.floor(s / 60);
  const rest = Math.round(s - m * 60);
  return rest ? `${m} mnt ${rest} dtk` : `${m} mnt`;
}

/** Detik yang berjalan selama proses (diperbarui tiap detik; berhenti bila tab tersembunyi atau proses selesai). */
function useElapsed(startedAt: number | undefined, running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running || startedAt === undefined) return;
    setNow(Date.now());
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running, startedAt]);
  return startedAt === undefined ? 0 : Math.max(0, now - startedAt);
}

/**
 * Ikon SVG monoline khusus sesuai tahap proses Luna (tanpa bintang/sparkle):
 * - analyze: buku/reader terbuka dengan garis pindai
 * - attachment: dokumen terlipat dengan baris teks
 * - realtime: bola dunia dengan busur meridian
 * - context: tumpukan lapisan memori
 * - think: gelombang konsentris penalaran
 * - write: mata pena minimalis
 * - files: lembar kode
 * - continue: panah sambungan melengkung
 * - finish: centang bersih dalam lingkaran
 */
function StepGlyph({ id, className = 'h-3.5 w-3.5' }: { id: StepId; className?: string }) {
  const common = {
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.4,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className: `${className} shrink-0`,
    'aria-hidden': true as const,
  };

  switch (id) {
    case 'analyze':
      // Reader / buku terbuka
      return (
        <svg {...common}>
          <path d="M2 3.5c2-.7 4-.7 6 .6 2-1.3 4-1.3 6-.6v8.8c-2-.7-4-.7-6 .6-2-1.3-4-1.3-6-.6V3.5Z" />
          <path d="M8 4.1v8.8" />
          <path d="M4.2 6.8h1.8M10 6.8h1.8" strokeWidth={1.2} />
        </svg>
      );
    case 'attachment':
      // Dokumen terlipat
      return (
        <svg {...common}>
          <path d="M4 2.2h5.2L12.5 5.5v8.3H4V2.2Z" />
          <path d="M9.1 2.2v3.4h3.4" />
          <path d="M6 8.3h4.5M6 10.8h3.2" strokeWidth={1.2} />
        </svg>
      );
    case 'realtime':
      // Globe meridian
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="5.6" />
          <path d="M2.6 8h10.8" strokeWidth={1.2} />
          <path d="M8 2.4c1.9 1.6 2.6 3.5 2.6 5.6S9.9 12 8 13.6C6.1 12 5.4 10.1 5.4 8S6.1 4 8 2.4Z" strokeWidth={1.2} />
        </svg>
      );
    case 'context':
      // Lapisan ingatan percakapan
      return (
        <svg {...common}>
          <path d="M8 2.3 13.6 5.3 8 8.3 2.4 5.3 8 2.3Z" />
          <path d="M2.4 8.2 8 11.2l5.6-3" />
          <path d="M2.4 11 8 14l5.6-3" />
        </svg>
      );
    case 'think':
      // Node & gelombang konsentris penalaran
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="1.9" fill="currentColor" stroke="none" />
          <circle cx="8" cy="8" r="4.3" strokeOpacity={0.75} />
          <path d="M3.2 4.3a6.2 6.2 0 0 1 9.6 0M12.8 11.7a6.2 6.2 0 0 1-9.6 0" strokeOpacity={0.55} strokeWidth={1.2} />
        </svg>
      );
    case 'write':
      // Mata pena
      return (
        <svg {...common}>
          <path d="M11.8 2.4 13.6 4.2 6.3 11.5l-3.4.9.9-3.4 8-6.6Z" />
          <path d="M9.9 4.3 11.7 6.1" strokeWidth={1.2} />
        </svg>
      );
    case 'files':
      // Lembar kode
      return (
        <svg {...common}>
          <path d="M3.6 2.5h8.8v11H3.6v-11Z" />
          <path d="M6.4 6.6 5.1 8l1.3 1.4M9.6 6.6 10.9 8 9.6 9.4" strokeWidth={1.25} />
        </svg>
      );
    case 'continue':
      // Panah lanjut melengkung
      return (
        <svg {...common}>
          <path d="M12.6 8a4.6 4.6 0 1 1-1.35-3.25" />
          <path d="M12.8 2.8v2.5h-2.5" />
        </svg>
      );
    case 'finish':
      // Centang dalam lingkaran
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="5.5" strokeOpacity={0.7} />
          <path d="m5.5 8.1 1.7 1.7 3.3-3.4" />
        </svg>
      );
  }
}

/** Ikon arsip kecil untuk baris header yang sudah terlipat. */
function ArchiveReaderGlyph({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`${className} shrink-0`}
      aria-hidden="true"
    >
      <path d="M2 3.5c2-.7 4-.7 6 .6 2-1.3 4-1.3 6-.6v8.8c-2-.7-4-.7-6 .6-2-1.3-4-1.3-6-.6V3.5Z" />
      <path d="M8 4.1v8.8" />
    </svg>
  );
}

function StepIcon({ id, status }: { id: StepId; status: StepItem['status'] }) {
  if (status === 'active') {
    return (
      <span className="mt-[1px] grid h-5 w-5 shrink-0 place-items-center text-violet-300" aria-hidden="true">
        <span className="relative grid h-4 w-4 place-items-center">
          <StepGlyph id={id} className="h-3.5 w-3.5 animate-pulse" />
        </span>
      </span>
    );
  }
  if (status === 'done') {
    return (
      <span className="mt-[1px] grid h-5 w-5 shrink-0 place-items-center text-violet-300/70" aria-hidden="true">
        <StepGlyph id={id} className="h-3.5 w-3.5" />
      </span>
    );
  }
  return (
    <span className="mt-[1px] grid h-5 w-5 shrink-0 place-items-center text-neutral-600" aria-hidden="true">
      <StepGlyph id={id} className="h-3.5 w-3.5" />
    </span>
  );
}

/** Render ringkas paragraf & **tebal** pada catatan berpikir. */
function ReasoningBody({ text }: { text: string }) {
  const blocks = useMemo(() => text.split(/\n{2,}/).filter((b) => b.trim().length > 0), [text]);
  return (
    <>
      {blocks.map((block, bi) => {
        const parts = block.split(/(\*\*[^*]+\*\*)/g);
        return (
          <p key={bi} className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] [&+p]:mt-1.5">
            {parts.map((part, pi) =>
              part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
                <strong key={pi} className="font-semibold text-neutral-200">
                  {part.slice(2, -2)}
                </strong>
              ) : (
                <React.Fragment key={pi}>{part}</React.Fragment>
              ),
            )}
          </p>
        );
      })}
    </>
  );
}

/**
 * Cuplikan catatan berpikir yang mengalir selagi Luna masih berpikir (maks 3 baris terakhir).
 */
const ThinkingTicker: React.FC<{ text: string }> = ({ text }) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [clipped, setClipped] = useState(false);

  useLayoutEffect(() => {
    const box = boxRef.current;
    const inner = innerRef.current;
    if (box && inner) setClipped(inner.offsetHeight > box.clientHeight + 1);
  }, [text]);

  return (
    <div
      ref={boxRef}
      className={`luna-think-ticker relative mt-1 flex max-h-[3.9em] flex-col justify-end overflow-hidden text-[11.5px] leading-[1.35] text-neutral-400/90 ${
        clipped ? 'is-clipped' : ''
      }`}
      aria-hidden="true"
    >
      <div ref={innerRef}>
        <ReasoningBody text={text} />
      </div>
    </div>
  );
};

/**
 * Panel proses & arsip berpikir Luna:
 * - Selama berpikir (belum menulis jawaban): menampilkan tahap aktif dengan ikon SVG kontekstual.
 * - Begitu jawaban mulai mengalir / selesai: otomatis terarsip jadi satu baris ringkas yang bisa dibuka-tutup halus.
 */
export const ProcessPanel = React.memo(function ProcessPanel({ steps, thinking, thinkingMs, live, answering }: ProcessPanelProps) {
  const [open, setOpen] = useState(false);

  const list = useMemo(() => (steps ?? []).filter((s) => s.status !== 'skipped'), [steps]);
  const current = useMemo(() => (steps ? currentStep(steps) : null), [steps]);
  const hasThinking = !!thinking && thinking.trim().length > 0;

  const startedAt = steps && steps.length ? steps.find((s) => s.startedAt !== undefined)?.startedAt : undefined;
  const lastEnd = steps && steps.length ? Math.max(0, ...steps.map((s) => s.endedAt ?? 0)) : 0;
  const elapsed = useElapsed(startedAt, live);
  const totalMs = live ? elapsed : startedAt !== undefined && lastEnd > startedAt ? lastEnd - startedAt : thinkingMs ?? 0;

  if (!list.length && !hasThinking) return null;

  const activePhase = live && !answering;
  const expanded = activePhase || open;
  const thinkStep = list.find((s) => s.id === 'think');
  const thinkingNow = activePhase && hasThinking && (!thinkStep || thinkStep.status === 'active' || thinkStep.status === 'done');
  const doneCount = list.filter((s) => s.status === 'done').length;

  let headerContent: React.ReactNode;
  if (activePhase && current) {
    headerContent = (
      <>
        <span className="grid h-4 w-4 shrink-0 place-items-center text-violet-300">
          <StepGlyph id={current.item.id} className="h-3.5 w-3.5" />
        </span>
        <span className="min-w-0 truncate">
          <span className="luna-shimmer-text font-medium">{current.item.label}…</span>
          <span className="text-neutral-500">
            {' '}· {current.number}/{current.total}
          </span>
        </span>
        {totalMs >= 1000 && <span className="shrink-0 tabular-nums text-neutral-500">{formatDuration(totalMs)}</span>}
      </>
    );
  } else {
    const duration = thinkingMs && thinkingMs >= 400 ? formatDuration(thinkingMs) : totalMs >= 1000 ? formatDuration(totalMs) : '';
    const parts: string[] = [];
    if (hasThinking) parts.push(duration ? `Berpikir ${duration}` : 'Arsip berpikir');
    else parts.push(duration ? `Selesai dalam ${duration}` : 'Selesai memproses');
    if (list.length > 0) parts.push(`${doneCount || list.length} langkah`);

    headerContent = (
      <>
        <span className="grid h-4 w-4 shrink-0 place-items-center text-neutral-400 transition-colors group-hover:text-violet-300">
          <ArchiveReaderGlyph className="h-3.5 w-3.5" />
        </span>
        <span className="min-w-0 truncate text-neutral-400 transition-colors group-hover:text-neutral-200">
          {parts.join(' · ')}
        </span>
      </>
    );
  }

  return (
    <div className="mb-2.5 max-w-full" data-testid="process-panel">
      {activePhase ? (
        <div className="flex items-center gap-2 py-0.5 text-xs">{headerContent}</div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={expanded}
          className="group -ml-1 flex max-w-full items-center gap-1.5 rounded-lg px-1.5 py-1 text-left text-xs transition-colors hover:bg-white/[0.04]"
          title={expanded ? 'Tutup arsip berpikir' : 'Buka arsip berpikir'}
        >
          {headerContent}
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 text-neutral-500 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:text-neutral-300 ${
              expanded ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>
      )}

      {/* Accordion halus untuk isi proses & arsip berpikir */}
      <div className="luna-collapse" data-open={expanded ? 'true' : 'false'}>
        <div>
          <div className="mt-1.5 border-l border-violet-400/20 pl-3 pb-0.5">
            {list.length > 0 && (
              <ol className="space-y-1.5">
                {list.map((s) => {
                  const stepMs =
                    s.startedAt !== undefined && s.endedAt !== undefined && s.endedAt > s.startedAt
                      ? s.endedAt - s.startedAt
                      : 0;
                  return (
                    <li key={s.id} className="flex items-start gap-2 text-xs leading-snug">
                      <StepIcon id={s.id} status={s.status} />
                      <div className="min-w-0 flex-1 pt-[2px]">
                        <div className="flex items-baseline justify-between gap-2">
                          <span
                            className={
                              s.status === 'active'
                                ? 'text-neutral-100'
                                : s.status === 'done'
                                  ? 'text-neutral-300'
                                  : 'text-neutral-500'
                            }
                          >
                            {s.label}
                            {s.detail ? <span className="text-neutral-500"> · {s.detail}</span> : null}
                          </span>
                          {!activePhase && stepMs >= 300 && (
                            <span className="shrink-0 tabular-nums text-[10.5px] text-neutral-500">
                              {formatDuration(stepMs)}
                            </span>
                          )}
                        </div>
                        {s.id === 'think' && hasThinking && s.status === 'active' && live && (
                          <ThinkingTicker text={thinking!} />
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}

            {!activePhase && hasThinking && (
              <div className="mt-2.5 max-h-56 overflow-y-auto scrollbar-thin border-t border-white/[0.06] pt-2 pr-1 text-[11.5px] leading-relaxed text-neutral-400">
                <div className="mb-1 flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.08em] text-neutral-500">
                  <StepGlyph id="think" className="h-3 w-3 text-violet-300/70" />
                  <span>Arsip catatan berpikir</span>
                </div>
                <ReasoningBody text={thinking!} />
              </div>
            )}

            {activePhase && hasThinking && !list.some((s) => s.id === 'think' && s.status === 'active') && thinkingNow && (
              <ThinkingTicker text={thinking!} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
});
