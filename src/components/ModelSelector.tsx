import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { ModelVariant } from '../types';
import { getModelDef, LUMI_MODEL_VERSION, MODELS } from '../models';
import { DoneIcon, ModelIcon } from './icons/LumiIcons';

interface ModelSelectorProps {
  selectedModel: ModelVariant;
  onSelectModel: (variant: ModelVariant) => void;
  className?: string;
  /** Model tidak bisa diganti selagi Lumi menjawab. */
  disabled?: boolean;
  /** `bar` = deretan pil penuh; `compact` = tombol dropdown ringkas untuk toolbar bawah composer. */
  variant?: 'bar' | 'compact';
}

/** Pemilih tiga mode Lumi (Pengetahuan, Teman, Coder) ditenagai lumi-soul 1.1. */
export const ModelSelector: React.FC<ModelSelectorProps> = ({
  selectedModel,
  onSelectModel,
  className = '',
  disabled = false,
  variant = 'bar',
}) => {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const activeDef = getModelDef(selectedModel);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (variant === 'compact') {
    return (
      <div ref={menuRef} className={`sm:relative min-w-0 ${className}`}>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen((prev) => !prev)}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={`Pilih model Lumi (${activeDef.name}, ${LUMI_MODEL_VERSION})`}
          title={
            disabled
              ? 'Tunggu Lumi selesai menjawab untuk berganti model'
              : `${activeDef.name} · ${LUMI_MODEL_VERSION}`
          }
          className={`flex h-8 max-w-full min-w-0 items-center gap-1 sm:gap-1.5 rounded-full border px-2 sm:px-3 text-[11px] sm:text-[12px] font-medium whitespace-nowrap transition-all active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-55 ${
            open
              ? 'border-white/30 bg-white/[0.12] text-white'
              : 'border-white/[0.10] bg-white/[0.04] text-neutral-200 hover:border-white/22 hover:bg-white/[0.08] hover:text-white'
          }`}
        >
          <ModelIcon model={activeDef.id} className="h-[14px] w-[14px] sm:h-[15px] sm:w-[15px] shrink-0 text-white" />
          <span className="min-w-0 truncate">{activeDef.short}</span>
          <ChevronDown
            className={`h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0 text-neutral-400 transition-transform duration-150 ${
              open ? 'rotate-180 text-white' : ''
            }`}
          />
        </button>

        <AnimatePresence>
          {open && (
            <motion.div
              role="listbox"
              aria-label={`Mode ${LUMI_MODEL_VERSION}`}
              initial={{ opacity: 0, y: 8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.98 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="absolute left-0 right-0 bottom-full mb-2 sm:left-auto sm:right-0 sm:mb-2.5 z-50 sm:w-[304px] overflow-hidden rounded-2xl border border-white/[0.14] bg-[#0b0c12]/98 p-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.75)] backdrop-blur-xl"
            >
              <div className="flex items-center justify-between px-2.5 pt-1.5 pb-2 border-b border-white/[0.08]">
                <span className="text-[11px] font-semibold tracking-wide text-neutral-300">
                  Pilih Mode Lumi
                </span>
                <span className="rounded-full border border-white/[0.14] bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] font-medium text-neutral-200">
                  {LUMI_MODEL_VERSION}
                </span>
              </div>

              <div className="mt-1 flex flex-col gap-0.5">
                {MODELS.map((model) => {
                  const selected = model.id === selectedModel;
                  return (
                    <button
                      key={model.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => {
                        onSelectModel(model.id);
                        setOpen(false);
                      }}
                      className={`group flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2.5 text-left transition-colors ${
                        selected
                          ? 'bg-white/[0.11] text-white'
                          : 'text-neutral-300 hover:bg-white/[0.06] hover:text-white'
                      }`}
                    >
                      <span
                        className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg border transition-colors ${
                          selected
                            ? 'border-white/25 bg-white/[0.12] text-white'
                            : 'border-white/[0.08] bg-white/[0.03] text-neutral-400 group-hover:text-neutral-200'
                        }`}
                      >
                        <ModelIcon model={model.id} className="h-4 w-4" />
                      </span>

                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="text-[12.5px] font-semibold leading-tight text-white">
                            {model.name}
                          </span>
                          <span className="truncate text-[10px] text-neutral-400">
                            · {model.badge}
                          </span>
                        </span>
                        <span className="mt-0.5 block text-[11px] leading-snug text-neutral-400 line-clamp-2">
                          {model.description}
                        </span>
                      </span>

                      {selected && (
                        <DoneIcon className="mt-1 h-4 w-4 shrink-0 text-white" />
                      )}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  return (
    <div
      role="radiogroup"
      aria-label="Pilih model Lumi"
      aria-disabled={disabled || undefined}
      className={`flex max-w-full items-center gap-0.5 rounded-2xl border border-white/[0.10] bg-[#0b0c12]/80 p-1 shadow-sm backdrop-blur-sm transition-opacity ${
        disabled ? 'opacity-60' : ''
      } ${className}`}
    >
      {MODELS.map((model) => {
        const selected = model.id === selectedModel;
        return (
          <button
            key={model.id}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            onClick={() => onSelectModel(model.id)}
            title={
              disabled
                ? 'Tunggu Lumi selesai menjawab untuk berganti model'
                : `${model.name} (${LUMI_MODEL_VERSION}) — ${model.description}`
            }
            className={`relative flex min-w-0 select-none items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs whitespace-nowrap transition-colors active:scale-95 disabled:cursor-not-allowed disabled:active:scale-100 sm:px-3 ${
              selected
                ? 'font-semibold text-white'
                : 'text-neutral-400 hover:bg-white/[0.05] hover:text-neutral-200'
            }`}
          >
            {selected && (
              <motion.span
                layoutId="lumi-model-pill"
                transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                className="absolute inset-0 rounded-xl bg-white/[0.12] ring-1 ring-white/25"
                aria-hidden="true"
              />
            )}
            <ModelIcon
              model={model.id}
              className={`relative h-3.5 w-3.5 shrink-0 ${selected ? 'text-white' : 'text-neutral-500'}`}
            />
            <span className="relative truncate">
              <span className="sm:hidden">{model.short}</span>
              <span className="hidden sm:inline">{model.name}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
};
