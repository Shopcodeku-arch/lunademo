import React, { useEffect, useState } from 'react';
import { ArrowRight, BookOpen, Bug, Code2, FileText, Heart, Paperclip, Sparkles } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { motion } from 'motion/react';
import type { ModelVariant, UserProfile } from '../../types';
import { getModelDef } from '../../models';

/** Ikon & warna kartu saran per model (urutan sama dengan `suggestions` di src/models.ts). */
const SUGGESTION_STYLE: Record<ModelVariant, Array<{ Icon: LucideIcon; tint: string }>> = {
  pengetahuan: [
    { Icon: BookOpen, tint: 'text-violet-300' },
    { Icon: FileText, tint: 'text-sky-300' },
  ],
  teman: [
    { Icon: Heart, tint: 'text-rose-300' },
    { Icon: Sparkles, tint: 'text-amber-300' },
  ],
  coder: [
    { Icon: Code2, tint: 'text-emerald-300' },
    { Icon: Bug, tint: 'text-orange-300' },
  ],
};

const MODEL_CHIP: Record<ModelVariant, string> = {
  pengetahuan: 'border-violet-500/30 bg-violet-500/10 text-violet-200',
  teman: 'border-rose-500/30 bg-rose-500/10 text-rose-200',
  coder: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200',
};

function timeGreeting(date = new Date()): string {
  const hour = date.getHours();
  if (hour >= 4 && hour < 11) return 'Selamat pagi';
  if (hour >= 11 && hour < 15) return 'Selamat siang';
  if (hour >= 15 && hour < 18) return 'Selamat sore';
  return 'Selamat malam';
}

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Ukuran sapaan menurut panjang teks: nama panjang mengecil dan turun ke baris berikutnya, tidak pernah terpotong. */
function greetingSize(length: number): string {
  if (length > 56) return 'text-xl leading-snug sm:text-3xl';
  if (length > 34) return 'text-2xl leading-tight sm:text-4xl';
  return 'text-[32px] leading-[1.1] sm:text-5xl';
}

/**
 * Sapaan yang diketik huruf demi huruf. Berdiri sendiri supaya ketikannya tidak membuat bagian lain ikut dirender ulang.
 * Teks lengkap dipasang tak terlihat sebagai pemesan tinggi, jadi baris yang bertambah saat mengetik (nama panjang)
 * tidak menggeser isi layar ke atas sampai tertutup header.
 */
const Greeting: React.FC<{ text: string }> = ({ text }) => {
  const [typed, setTyped] = useState(() => (prefersReducedMotion() ? text : ''));
  const done = typed.length >= text.length;

  useEffect(() => {
    if (prefersReducedMotion()) {
      setTyped(text);
      return;
    }
    setTyped('');
    let i = 0;
    const timer = window.setInterval(() => {
      i++;
      setTyped(text.slice(0, i));
      if (i >= text.length) window.clearInterval(timer);
    }, 38);
    return () => window.clearInterval(timer);
  }, [text]);

  return (
    <>
      <h1
        aria-label={text}
        data-testid="greeting"
        className={`relative w-full font-semibold tracking-tight text-neutral-50 [overflow-wrap:anywhere] ${greetingSize(text.length)}`}
      >
        <span aria-hidden="true" className="invisible block">
          {text}
        </span>
        <span aria-hidden="true" className="absolute inset-x-0 top-0">
          {typed}
          {!done && (
            <span className="ml-1 inline-block h-[0.85em] w-[3px] translate-y-[0.08em] animate-pulse rounded-full bg-violet-400" />
          )}
        </span>
      </h1>
      <div className="min-h-[34px] sm:min-h-[50px]">
        {done && (
          <h2 className="msg-in text-xl font-medium leading-snug tracking-tight text-neutral-400 sm:text-3xl">
            Bagaimana Luna dapat membantu Anda hari ini?
          </h2>
        )}
      </div>
    </>
  );
};

interface EmptyStateProps {
  currentUser: UserProfile;
  selectedModel: ModelVariant;
  onSendPrompt: (prompt: string) => void | Promise<void>;
}

/** Layar awal: sapaan, model yang aktif, dan dua saran pertanyaan sesuai model. */
export const EmptyState: React.FC<EmptyStateProps> = ({ currentUser, selectedModel, onSendPrompt }) => {
  const model = getModelDef(selectedModel);
  const style = SUGGESTION_STYLE[model.id];
  const name = currentUser.displayName || currentUser.username || 'Pengguna';

  return (
    <div className="msg-in flex w-full flex-col items-start justify-center py-2 sm:py-6">
      <div className="w-full space-y-1.5 sm:space-y-2.5">
        <Greeting text={`${timeGreeting()}, ${name}`} />
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs">
        <span className={`rounded-full border px-2.5 py-1 font-semibold ${MODEL_CHIP[model.id]}`}>{model.name}</span>
        <span className="text-neutral-400">{model.description}</span>
      </div>

      <div className="mt-5 grid w-full grid-cols-1 gap-2.5 sm:mt-6 sm:grid-cols-2 sm:gap-3.5">
        {model.suggestions.map((item, idx) => {
          const { Icon, tint } = style[idx] ?? style[0];
          return (
            <motion.button
              key={`${model.id}-${idx}`}
              type="button"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, delay: 0.15 + idx * 0.06 }}
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.985 }}
              onClick={() => void onSendPrompt(item.prompt)}
              className="group flex flex-col justify-between rounded-2xl border border-neutral-800/80 bg-[#16151d]/90 p-3.5 text-left shadow-sm transition-colors duration-200 hover:border-neutral-700 hover:bg-[#211f2b] sm:p-4"
            >
              <div className="flex w-full items-start justify-between">
                <span className="rounded-xl bg-neutral-900/80 p-2 sm:p-2.5">
                  <Icon className={`h-5 w-5 ${tint}`} />
                </span>
                <ArrowRight className="h-4 w-4 text-neutral-400 opacity-0 transition-all group-hover:translate-x-1 group-hover:text-violet-400 group-hover:opacity-100" />
              </div>
              <div className="mt-2.5 sm:mt-3">
                <div className="break-words text-[13px] font-semibold text-neutral-100 group-hover:text-white sm:text-sm">{item.title}</div>
                <div className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-neutral-400 sm:mt-1">{item.subtitle}</div>
              </div>
            </motion.button>
          );
        })}
      </div>

      <p className="mt-4 flex items-center gap-1.5 text-xs text-neutral-500">
        <Paperclip className="h-3.5 w-3.5 shrink-0" />
        Bisa juga lampirkan gambar, PDF, Word, Excel, atau PowerPoint — Luna akan membacanya.
      </p>
    </div>
  );
};
