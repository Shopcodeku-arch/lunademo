import React from 'react';
import { BookOpen, Code2, Heart } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { motion } from 'motion/react';
import type { ModelVariant } from '../types';
import { MODELS } from '../models';

interface ModelSelectorProps {
  selectedModel: ModelVariant;
  onSelectModel: (variant: ModelVariant) => void;
  className?: string;
  /** Model tidak bisa diganti selagi Luna menjawab (pergantian di tengah jawaban membingungkan konteksnya). */
  disabled?: boolean;
}

const LOOK: Record<ModelVariant, { Icon: LucideIcon; active: string; icon: string }> = {
  pengetahuan: { Icon: BookOpen, active: 'bg-violet-500/15 ring-violet-400/30', icon: 'text-violet-300' },
  teman: { Icon: Heart, active: 'bg-rose-500/15 ring-rose-400/30', icon: 'text-rose-300' },
  coder: { Icon: Code2, active: 'bg-emerald-500/15 ring-emerald-400/30', icon: 'text-emerald-300' },
};

/** Pemilih tiga model Luna: Pengetahuan, Teman, dan Coder. Daftar & deskripsi diambil dari src/models.ts. */
export const ModelSelector: React.FC<ModelSelectorProps> = ({ selectedModel, onSelectModel, className = '', disabled = false }) => {
  return (
    <div
      role="radiogroup"
      aria-label="Pilih model Luna"
      aria-disabled={disabled || undefined}
      className={`flex max-w-full items-center gap-0.5 rounded-2xl border border-neutral-800 bg-[#17161e] p-1 shadow-sm transition-opacity ${
        disabled ? 'opacity-60' : ''
      } ${className}`}
    >
      {MODELS.map((model) => {
        const selected = model.id === selectedModel;
        const { Icon, active, icon } = LOOK[model.id];
        return (
          <button
            key={model.id}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            onClick={() => onSelectModel(model.id)}
            title={disabled ? 'Tunggu Luna selesai menjawab untuk berganti model' : `${model.name} — ${model.description}`}
            className={`relative flex min-w-0 select-none items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs transition-colors active:scale-95 disabled:cursor-not-allowed disabled:active:scale-100 sm:px-3 ${
              selected ? 'font-semibold text-white' : 'text-neutral-400 hover:bg-[#1f1d28] hover:text-neutral-200'
            }`}
          >
            {selected && (
              <motion.span
                layoutId="luna-model-pill"
                transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                className={`absolute inset-0 rounded-xl ring-1 ${active}`}
                aria-hidden="true"
              />
            )}
            <Icon className={`relative h-3.5 w-3.5 shrink-0 ${selected ? icon : 'text-neutral-500'}`} />
            <span className="relative truncate">
              <span className="sm:hidden">{model.short}</span>
              <span className="hidden sm:inline">{model.name}</span>
            </span>
            {selected && (
              <span className="relative hidden rounded-md bg-black/25 px-1.5 py-0.5 text-[10px] font-medium text-neutral-300 md:inline-block">
                {model.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};
