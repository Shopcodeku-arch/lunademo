import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { currentStep, type StepId, type StepItem } from '../../utils/processSteps';
import { AnalyzeIcon, CoderIcon, DoneIcon, ThinkIcon, WriteIcon } from '../icons/LumiIcons';

interface ProcessPanelProps {
  /** Langkah proses (hanya ada selama sesi berjalan; tidak disimpan ke database). */
  steps?: StepItem[];
  /** Catatan berpikir ringkas Lumi. */
  thinking?: string;
  /** Lama Lumi berpikir (ms), bila diketahui. */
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
 * Ikon SVG kustom sesuai tahap proses Lumi (berdasarkan aset ikon yang diunggah pengguna).
 */
function StepGlyph({ id, className = 'h-4 w-4' }: { id: StepId; className?: string }) {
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
    case 'attachment':
      return <AnalyzeIcon className={`${className} shrink-0`} />;
    case 'realtime':
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="5.6" />
          <path d="M2.6 8h10.8" strokeWidth={1.2} />
          <path d="M8 2.4c1.9 1.6 2.6 3.5 2.6 5.6S9.9 12 8 13.6C6.1 12 5.4 10.1 5.4 8S6.1 4 8 2.4Z" strokeWidth={1.2} />
        </svg>
      );
    case 'context':
    case 'think':
      return <ThinkIcon className={`${className} shrink-0`} />;
    case 'write':
      return <WriteIcon className={`${className} shrink-0`} />;
    case 'files':
      return <CoderIcon className={`${className} shrink-0`} />;
    case 'continue':
      return (
        <svg {...common}>
          <path d="M12.6 8a4.6 4.6 0 1 1-1.35-3.25" />
          <path d="M12.8 2.8v2.5h-2.5" />
        </svg>
      );
    case 'finish':
      return <DoneIcon className={`${className} shrink-0`} />;
  }
}

/** Ikon arsip untuk baris header proses yang sudah terlipat. */
function ArchiveReaderGlyph({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return <ThinkIcon className={`${className} shrink-0`} />;
}

function StepIcon({ id, status }: { id: StepId; status: StepItem['status'] }) {
  if (status === 'active') {
    return (
      <span className="mt-[1px] grid h-5 w-5 shrink-0 place-items-center text-white" aria-hidden="true">
        <span className="relative grid h-4 w-4 place-items-center">
          <StepGlyph id={id} className="h-3.5 w-3.5 animate-pulse" />
        </span>
      </span>
    );
  }
  if (status === 'done') {
    return (
      <span className="mt-[1px] grid h-5 w-5 shrink-0 place-items-center text-neutral-300" aria-hidden="true">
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
                <strong key={pi} className="font-semibold text-white">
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
 * Cuplikan catatan berpikir yang mengalir selagi Lumi masih berpikir (maks 3 baris terakhir).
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
      className={`luna-think-ticker relative mt-1 flex max-h-[3.9em] flex-col justify-end overflow-hidden text-[11.5px] leading-[1.35] text-[#8d909d]/90 ${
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
 * Panel proses & arsip berpikir Lumi:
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
  const expanded = open;
  const thinkStep = list.find((s) => s.id === 'think');
  const thinkingNow = activePhase && hasThinking && (!thinkStep || thinkStep.status === 'active' || thinkStep.status === 'done');
  const doneCount = list.filter((s) => s.status === 'done').length;

  let headerContent: React.ReactNode;
  if (activePhase && current) {
    headerContent = (
      <>
        <span className="grid h-4 w-4 shrink-0 place-items-center text-white">
          <StepGlyph id={current.item.id} className="h-3.5 w-3.5" />
        </span>
        <span className="min-w-0 truncate">
          <span className="luna-shimmer-text font-medium">{current.item.label}…</span>
          <span className="text-[#7f8392]">
            {' '}· {current.number}/{current.total}
          </span>
        </span>
        {totalMs >= 1000 && <span className="shrink-0 tabular-nums text-[#7f8392]">{formatDuration(totalMs)}</span>}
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
        <span className="grid h-4 w-4 shrink-0 place-items-center text-[#8d909d] transition-colors group-hover:text-white">
          <ArchiveReaderGlyph className="h-3.5 w-3.5" />
        </span>
        <span className="min-w-0 truncate text-[#8d909d] transition-colors group-hover:text-white">
          {parts.join(' · ')}
        </span>
      </>
    );
  }

  return (
    <div className="mb-2 max-w-full" data-testid="process-panel">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={expanded}
        className="group -ml-1.5 flex max-w-full items-center gap-1.5 rounded-lg px-1.5 py-1 text-left text-xs transition-colors hover:bg-white/[0.06]"
        title={expanded ? 'Tutup arsip proses' : 'Lihat arsip proses'}
      >
        {headerContent}
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#7f8392] transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:text-white ${
            expanded ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {/* Accordion halus untuk isi proses & arsip berpikir (tertutup rapi secara default) */}
      <div className="luna-collapse" data-open={expanded ? 'true' : 'false'}>
        <div>
          <div className="mt-1.5 border-l border-white/25 pl-3 pb-0.5">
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
                                ? 'text-white'
                                : s.status === 'done'
                                  ? 'text-[#cfd3de]'
                                  : 'text-[#7f8392]'
                            }
                          >
                            {s.label}
                            {s.detail ? <span className="text-[#7f8392]"> · {s.detail}</span> : null}
                          </span>
                          {!activePhase && stepMs >= 300 && (
                            <span className="shrink-0 tabular-nums text-[10.5px] text-[#7f8392]">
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
              <div className="mt-2.5 max-h-56 overflow-y-auto scrollbar-thin border-t border-white/[0.08] pt-2 pr-1 text-[11.5px] leading-relaxed text-[#a6aab8]">
                <div className="mb-1 flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.08em] text-[#7f8392]">
                  <StepGlyph id="think" className="h-3 w-3 text-neutral-300" />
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
