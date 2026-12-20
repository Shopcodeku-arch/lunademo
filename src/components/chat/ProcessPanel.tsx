import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Brain, Check, ChevronDown, Sparkles } from 'lucide-react';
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

/** Detik yang berjalan selama proses (diperbarui tiap 200ms agar timer mulus saat aktif). */
function useElapsed(startedAt: number | undefined, running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running || startedAt === undefined) return;
    setNow(Date.now());
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') setNow(Date.now());
    }, 200);
    return () => window.clearInterval(timer);
  }, [running, startedAt]);
  return startedAt === undefined ? 0 : Math.max(0, now - startedAt);
}

/** Render ringkas paragraf & **tebal** di dalam catatan berpikir */
function ReasoningText({ text, className = '' }: { text: string; className?: string }) {
  const blocks = useMemo(() => text.split(/\n{2,}/).filter((b) => b.trim().length > 0), [text]);
  return (
    <div className={`space-y-1.5 ${className}`}>
      {blocks.map((block, bi) => {
        const parts = block.split(/(\*\*[^*]+\*\*)/g);
        return (
          <p key={bi} className="whitespace-pre-wrap break-words leading-relaxed [overflow-wrap:anywhere]">
            {parts.map((part, pi) =>
              part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
                <strong key={pi} className="font-semibold text-violet-200/95">
                  {part.slice(2, -2)}
                </strong>
              ) : (
                <React.Fragment key={pi}>{part}</React.Fragment>
              ),
            )}
          </p>
        );
      })}
    </div>
  );
}

function StepNode({ status }: { status: StepItem['status'] }) {
  if (status === 'done') {
    return (
      <span className="relative z-10 mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-violet-500/20 text-violet-300 ring-1 ring-violet-400/35 transition-transform duration-200">
        <Check className="h-2.5 w-2.5" strokeWidth={3} />
      </span>
    );
  }
  if (status === 'active') {
    return (
      <span className="relative z-10 mt-0.5 grid h-4 w-4 shrink-0 place-items-center">
        <span className="absolute inset-0 rounded-full bg-violet-400/20 animate-ping [animation-duration:1.6s]" />
        <span className="luna-spinner h-4 w-4 rounded-full border-[1.75px] border-violet-400/25 border-t-violet-300" aria-hidden="true" />
      </span>
    );
  }
  return (
    <span className="relative z-10 mt-0.5 grid h-4 w-4 shrink-0 place-items-center" aria-hidden="true">
      <span className="h-2 w-2 rounded-full bg-neutral-700/80 ring-1 ring-white/10" />
    </span>
  );
}

/** Catatan berpikir live yang mengalir halus dengan pemudaran tepi atas bila panjang. */
const ThinkingTicker: React.FC<{ text: string }> = ({ text }) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [clipped, setClipped] = useState(false);

  useLayoutEffect(() => {
    const box = boxRef.current;
    const inner = innerRef.current;
    if (box && inner) setClipped(inner.offsetHeight > box.clientHeight + 2);
  }, [text]);

  return (
    <div
      ref={boxRef}
      className={`luna-think-ticker relative mt-2 flex max-h-[6.2em] flex-col justify-end overflow-hidden text-[12px] text-neutral-400/90 ${
        clipped ? 'is-clipped' : ''
      }`}
    >
      <div ref={innerRef}>
        <ReasoningText text={text} />
      </div>
    </div>
  );
};

/**
 * Panel "Pemikiran mendalam" & langkah kerja Luna bergaya ChatGPT/reasoning modern:
 * - Saat berpikir (belum ada teks jawaban): tampil terbuka dengan kartu obsidian-ungu halus, shimmer, timer live, & timeline langkah.
 * - Saat jawaban mulai mengalir / selesai: menciut rapi jadi satu baris tombol interaktif yang bisa dibuka kembali.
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
  const doneCount = list.filter((s) => s.status === 'done').length;
  const progressPct = list.length ? Math.min(100, Math.round(((doneCount + (current ? 0.5 : 0)) / list.length) * 100)) : 45;
  const thinkStep = list.find((s) => s.id === 'think');
  const thinkingNow = live && !answering && hasThinking && (!thinkStep || thinkStep.status === 'active' || thinkStep.status === 'done');

  const summaryTitle = live && current
    ? current.item.label
    : hasThinking
      ? thinkingMs
        ? `Berpikir selama ${formatDuration(thinkingMs)}`
        : 'Pemikiran mendalam'
      : totalMs >= 800
        ? `Selesai dalam ${formatDuration(totalMs)}`
        : 'Langkah selesai';

  const summaryMeta = live && current
    ? `Langkah ${current.number}/${current.total}${totalMs >= 500 ? ` · ${formatDuration(totalMs)}` : ''}`
    : [
        list.length ? `${doneCount || list.length} langkah` : '',
        !hasThinking && totalMs >= 800 ? '' : totalMs >= 800 && thinkingMs ? '' : totalMs >= 800 && !thinkingMs ? formatDuration(totalMs) : '',
      ]
        .filter(Boolean)
        .join(' · ');

  return (
    <div className="mb-3 max-w-full" data-testid="process-panel">
      <div
        className={`rounded-2xl border transition-all duration-300 ${
          forcedOpen
            ? 'border-violet-400/20 bg-gradient-to-b from-[#171127]/85 to-[#0f0b1a]/75 shadow-[0_12px_32px_-16px_rgba(124,58,237,0.4)]'
            : expanded
              ? 'border-white/[0.08] bg-[#100c1b]/70'
              : 'border-transparent bg-transparent'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            if (!forcedOpen) setOpen((v) => !v);
          }}
          aria-expanded={expanded}
          className={`group flex w-full max-w-full items-center gap-2.5 text-left text-[12.5px] transition-all duration-200 ${
            forcedOpen
              ? 'cursor-default px-3.5 py-2.5'
              : expanded
                ? 'rounded-t-2xl px-3.5 py-2.5 hover:bg-white/[0.03]'
                : '-ml-2 w-fit rounded-xl px-2 py-1 hover:bg-violet-500/[0.08]'
          }`}
          title={forcedOpen ? 'Luna sedang memproses' : expanded ? 'Sembunyikan pemikiran' : 'Lihat pemikiran & langkah'}
        >
          {live ? (
            <span className="relative grid h-5 w-5 shrink-0 place-items-center rounded-full bg-violet-500/15 text-violet-300 ring-1 ring-violet-400/30">
              <Sparkles className="h-3 w-3 animate-pulse" aria-hidden="true" />
            </span>
          ) : (
            <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-violet-500/10 text-violet-300/90 ring-1 ring-violet-400/20">
              <Brain className="h-3 w-3" aria-hidden="true" />
            </span>
          )}

          <span className="min-w-0 flex-1 truncate">
            {live ? (
              <span className="luna-shimmer-text font-medium">{summaryTitle}…</span>
            ) : (
              <span className="font-medium text-neutral-300 group-hover:text-white transition-colors">{summaryTitle}</span>
            )}
            {summaryMeta && (
              <span className="ml-2 text-[11.5px] tabular-nums text-neutral-500">{summaryMeta}</span>
            )}
          </span>

          {!forcedOpen && (
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 text-neutral-500 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:text-violet-300 ${
                expanded ? 'rotate-180 text-violet-300' : ''
              }`}
              aria-hidden="true"
            />
          )}
        </button>

        {forcedOpen && (
          <div className="relative mx-3.5 h-[2px] overflow-hidden rounded-full bg-white/[0.06]" aria-hidden="true">
            <div
              className="h-full rounded-full bg-gradient-to-r from-violet-600 via-purple-400 to-fuchsia-300 transition-[width] duration-500 ease-out"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}

        <div className="luna-collapse" data-open={expanded}>
          <div>
            <div className={`px-3.5 pb-3.5 ${forcedOpen ? 'pt-3' : 'pt-2 border-t border-white/[0.05]'}`}>
              {list.length > 0 && (
                <ol className="relative space-y-2.5">
                  {list.map((s, idx) => {
                    const stepDuration =
                      s.startedAt !== undefined && s.endedAt !== undefined && s.endedAt > s.startedAt
                        ? s.endedAt - s.startedAt
                        : 0;
                    const isLastStep = idx === list.length - 1;
                    return (
                      <li key={s.id} className="relative flex items-start gap-2.5 text-[12px] leading-snug">
                        {!isLastStep && (
                          <span
                            className={`absolute left-[7.5px] top-4 bottom-[-10px] w-px transition-colors duration-300 ${
                              s.status === 'done' ? 'bg-violet-400/35' : 'bg-white/[0.07]'
                            }`}
                            aria-hidden="true"
                          />
                        )}
                        <StepNode status={s.status} />
                        <div className="min-w-0 flex-1 pt-[1px]">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                            <span
                              className={
                                s.status === 'active'
                                  ? 'font-medium text-neutral-100'
                                  : s.status === 'done'
                                    ? 'text-neutral-300'
                                    : 'text-neutral-500'
                              }
                            >
                              {s.label}
                              {s.detail ? <span className="ml-1 text-neutral-500">· {s.detail}</span> : null}
                            </span>
                            {stepDuration >= 150 && (
                              <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-neutral-500">
                                {formatDuration(stepDuration)}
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

              {live && hasThinking && !list.some((s) => s.id === 'think' && s.status === 'active') && thinkingNow && (
                <ThinkingTicker text={thinking!} />
              )}

              {!live && hasThinking && (
                <div className={`${list.length > 0 ? 'mt-3 border-t border-white/[0.06] pt-2.5' : ''}`}>
                  <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-violet-300/80">
                    <Brain className="h-3 w-3" aria-hidden="true" />
                    <span>Catatan pemikiran</span>
                  </div>
                  <div className="max-h-60 overflow-y-auto pr-1.5 scrollbar-thin text-[12px] text-neutral-400">
                    <ReasoningText text={thinking!} />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
