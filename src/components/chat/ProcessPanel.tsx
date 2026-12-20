import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Circle } from 'lucide-react';
import { currentStep, type StepItem } from '../../utils/processSteps';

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

function StepIcon({ status }: { status: StepItem['status'] }) {
  if (status === 'done') {
    return (
      <span className="mt-[3px] grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full bg-emerald-500/15 text-emerald-400">
        <Check className="h-2.5 w-2.5" strokeWidth={3} />
      </span>
    );
  }
  if (status === 'active') {
    return (
      <span
        className="luna-spinner mt-[3px] h-3.5 w-3.5 shrink-0 rounded-full border-2 border-violet-400/25 border-t-violet-300"
        aria-hidden="true"
      />
    );
  }
  return <Circle className="mt-[3px] h-3.5 w-3.5 shrink-0 text-neutral-700" strokeWidth={2} aria-hidden="true" />;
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
                <strong key={pi} className="font-semibold text-neutral-300">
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
 * Catatan berpikir yang mengalir: kecil, abu-abu, paling banyak tiga baris terakhir.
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
      className={`luna-think-ticker relative mt-1.5 flex max-h-[3.9em] flex-col justify-end overflow-hidden text-[11px] leading-[1.3] text-neutral-500 ${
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
 * Proses Luna yang terlihat: gaya ringkas seperti sebelumnya ("Langkah 1 dari 5: Menganalisis…"),
 * tanpa ikon bintang dan tanpa kotak besar.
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

  const forcedOpen = live && !answering;
  const expanded = forcedOpen || open;
  const thinkStep = list.find((s) => s.id === 'think');
  const thinkingNow = live && !answering && hasThinking && (!thinkStep || thinkStep.status === 'active' || thinkStep.status === 'done');

  const doneCount = list.filter((s) => s.status === 'done').length;

  let summary: React.ReactNode;
  if (live && current) {
    summary = (
      <>
        <span
          className="luna-spinner h-3.5 w-3.5 shrink-0 rounded-full border-2 border-violet-400/25 border-t-violet-300"
          aria-hidden="true"
        />
        <span className="min-w-0 truncate">
          <span className="font-medium text-neutral-300">
            Langkah {current.number} dari {current.total}
          </span>
          <span className="text-neutral-500"> · {current.item.label}…</span>
        </span>
        {totalMs >= 1000 && <span className="shrink-0 tabular-nums text-neutral-600">{formatDuration(totalMs)}</span>}
      </>
    );
  } else {
    const parts: string[] = [];
    if (list.length) parts.push(`${doneCount || list.length} langkah selesai`);
    if (hasThinking) parts.push(thinkingMs ? `berpikir ${formatDuration(thinkingMs)}` : 'proses berpikir');
    else if (totalMs >= 1000) parts.push(formatDuration(totalMs));
    summary = (
      <>
        <span className="grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full bg-emerald-500/15 text-emerald-400">
          <Check className="h-2.5 w-2.5" strokeWidth={3} />
        </span>
        <span className="min-w-0 truncate text-neutral-500">{parts.join(' · ') || 'Proses selesai'}</span>
      </>
    );
  }

  return (
    <div className="mb-2.5 max-w-full" data-testid="process-panel">
      {forcedOpen ? (
        <div className="flex items-center gap-2 text-xs">{summary}</div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={expanded}
          className="group -ml-1 flex max-w-full items-center gap-2 rounded-lg px-1 py-0.5 text-left text-xs transition-colors hover:bg-white/[0.04]"
          title={expanded ? 'Sembunyikan langkah' : 'Lihat langkah'}
        >
          {summary}
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 text-neutral-600 transition-transform duration-200 group-hover:text-neutral-400 ${expanded ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
      )}

      {expanded && (
        <div className="fade-in mt-1.5 border-l border-white/[0.07] pl-3">
          {list.length > 0 && (
            <ol className="space-y-1">
              {list.map((s, i) => (
                <li key={s.id} className="flex items-start gap-2 text-xs leading-snug">
                  <StepIcon status={s.status} />
                  <div className="min-w-0 flex-1">
                    <span
                      className={
                        s.status === 'active' ? 'text-neutral-200' : s.status === 'done' ? 'text-neutral-400' : 'text-neutral-600'
                      }
                    >
                      <span className="tabular-nums text-neutral-500">Langkah {i + 1}:</span> {s.label}
                      {s.detail ? <span className="text-neutral-500"> ({s.detail})</span> : null}
                    </span>
                    {s.id === 'think' && hasThinking && s.status === 'active' && live && <ThinkingTicker text={thinking!} />}
                  </div>
                </li>
              ))}
            </ol>
          )}

          {!live && hasThinking && (
            <div className="mt-2 max-h-52 overflow-y-auto scrollbar-thin pr-1 text-[11px] leading-relaxed text-neutral-500">
              <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-600">Catatan berpikir</div>
              <ReasoningBody text={thinking!} />
            </div>
          )}

          {live && hasThinking && !list.some((s) => s.id === 'think' && s.status === 'active') && thinkingNow && (
            <ThinkingTicker text={thinking!} />
          )}
        </div>
      )}
    </div>
  );
});
