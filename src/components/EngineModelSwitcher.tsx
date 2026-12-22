import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { ENGINE_MODELS, getEngineModelDef } from '../models';
import { DoneIcon, EngineBrandIcon } from './icons/LumiIcons';

interface EngineModelSwitcherProps {
  selectedEngineId: string;
  onSelectEngine: (id: string) => void;
  disabled?: boolean;
}

/**
 * Pemilih model mesin AI di header atas (tepat di samping tulisan "Lumi").
 * Setiap model menampilkan ikon masing-masing (lumi-soul 1.1 memakai ikon Black Hole).
 * Menambah model baru (mis. Claude Anthropic) cukup menambahkan item baru di ENGINE_MODELS (src/models.ts).
 */
export const EngineModelSwitcher: React.FC<EngineModelSwitcherProps> = ({
  selectedEngineId,
  onSelectEngine,
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const active = getEngineModelDef(selectedEngineId);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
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

  const availableCount = ENGINE_MODELS.filter((m) => m.available).length;

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1 sm:flex-none">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Model aktif: ${active.name} (${active.provider}). Klik untuk memilih model.`}
        data-testid="engine-model-switcher"
        className={`flex h-8 max-w-full min-w-0 items-center gap-1 sm:gap-1.5 rounded-full border px-2 sm:px-2.5 text-xs font-medium transition-all active:scale-[0.97] cursor-pointer disabled:cursor-not-allowed disabled:opacity-55 ${
          open
            ? 'border-white/30 bg-white/[0.12] text-white'
            : 'border-white/[0.11] bg-white/[0.04] text-neutral-200 hover:border-white/25 hover:bg-white/[0.09] hover:text-white'
        }`}
      >
        <EngineBrandIcon icon={active.icon} className="h-[15px] w-[15px] sm:h-[17px] sm:w-[17px] shrink-0 text-white" />
        <span className="min-w-0 truncate font-mono text-[11px] sm:text-[11.5px] tracking-tight">{active.name}</span>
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
            aria-label="Daftar model AI"
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="fixed left-3 right-3 top-[72px] z-50 w-auto sm:absolute sm:left-0 sm:right-auto sm:top-full sm:mt-2.5 sm:w-[292px] overflow-hidden rounded-2xl border border-white/[0.14] bg-[#0b0c12]/98 p-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.82)] backdrop-blur-xl"
          >
            <div className="flex items-center justify-between px-2.5 pt-1.5 pb-2 border-b border-white/[0.08]">
              <span className="text-[11px] font-semibold tracking-wide text-neutral-300">
                Pilih Model AI
              </span>
              <span className="rounded-full border border-white/[0.12] bg-white/[0.05] px-2 py-0.5 text-[10px] font-medium text-neutral-300">
                {availableCount} tersedia
              </span>
            </div>

            <div className="mt-1 flex flex-col gap-0.5">
              {ENGINE_MODELS.map((model) => {
                const selected = model.id === active.id;
                return (
                  <button
                    key={model.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    disabled={!model.available}
                    onClick={() => {
                      if (!model.available) return;
                      onSelectEngine(model.id);
                      setOpen(false);
                    }}
                    className={`group flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2.5 text-left transition-colors ${
                      selected
                        ? 'bg-white/[0.11] text-white'
                        : model.available
                          ? 'text-neutral-300 hover:bg-white/[0.06] hover:text-white cursor-pointer'
                          : 'cursor-not-allowed text-neutral-500 opacity-60'
                    }`}
                  >
                    <span
                      className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl border transition-colors ${
                        selected
                          ? 'border-white/25 bg-white/[0.10] text-white'
                          : 'border-white/[0.08] bg-white/[0.03] text-neutral-300 group-hover:text-white'
                      }`}
                    >
                      <EngineBrandIcon icon={model.icon} className="h-[19px] w-[19px]" />
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[12.5px] font-semibold leading-tight text-white">
                          {model.name}
                        </span>
                        {model.badge && (
                          <span className="rounded-full border border-white/[0.14] bg-white/[0.06] px-1.5 py-0 text-[9.5px] font-medium text-neutral-200">
                            {model.badge}
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 block text-[10.5px] text-neutral-400">
                        {model.provider}
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-snug text-neutral-400 line-clamp-2">
                        {model.description}
                      </span>
                    </span>

                    {selected && <DoneIcon className="mt-1 h-4 w-4 shrink-0 text-white" />}
                  </button>
                );
              })}
            </div>

            <div className="mt-1 border-t border-white/[0.07] px-2.5 py-1.5 text-[10.5px] text-neutral-500">
              Siap diperluas untuk model AI lainnya.
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
