import React from 'react';
import { Lock, Plus } from 'lucide-react';
import type { ChatMessage } from '../../types';
import { getModelDef } from '../../models';
import { SAFETY_REASON } from '../../shared/safety';
import { ModelIcon } from '../icons/LumiIcons';

interface SystemNoteProps {
  msg: ChatMessage;
  /** Mulai obrolan baru (dipakai pada catatan percakapan dikunci). */
  onNewChat?: () => void;
}

/** Warna sebutan model di catatan pergantian. */
const TINT: Record<string, string> = {
  pengetahuan: 'text-white',
  teman: 'text-neutral-200',
  coder: 'text-neutral-200',
};

/**
 * Catatan di tengah obrolan (bukan gelembung percakapan):
 *  - 'model-switch': pengguna berpindah model, obrolan sebelumnya dihentikan, model baru hanya tahu bidangnya.
 *  - 'locked': percakapan ini dikunci karena melanggar kebijakan (akun tetap aman; obrolan baru tetap bisa).
 */
export const SystemNote = React.memo(function SystemNote({ msg, onNewChat }: SystemNoteProps) {
  if (msg.kind === 'model-switch') {
    const from = getModelDef(msg.fromModel);
    const to = getModelDef(msg.toModel);
    return (
      <div role="note" className="w-full" data-testid="model-switch-note">
        <div className="flex items-center gap-3 text-[11px] font-medium text-[#8d909d]">
          <span className="h-px flex-1 bg-gradient-to-r from-transparent to-white/10" aria-hidden="true" />
          <span className="inline-flex max-w-[80%] items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1">
            <ModelIcon model={to.id} className="h-3.5 w-3.5 shrink-0 text-white" />
            <span className="truncate">
              Pindah ke <span className={TINT[to.id]}>{to.name}</span>
            </span>
          </span>
          <span className="h-px flex-1 bg-gradient-to-l from-transparent to-white/10" aria-hidden="true" />
        </div>
        <p className="mx-auto mt-2 max-w-xl text-center text-xs leading-relaxed text-[#8d909d] [overflow-wrap:anywhere]">
          Obrolan sebelumnya dengan <span className={`font-semibold ${TINT[from.id]}`}>{from.name}</span> dihentikan karena kamu pindah ke{' '}
          <span className={`font-semibold ${TINT[to.id]}`}>{to.name}</span>. {to.name} hanya membahas {to.domain}; pertanyaan di luar itu
          akan disarankan ke model yang lebih tepat.
        </p>
      </div>
    );
  }

  if (msg.kind === 'locked') {
    const reason = msg.lockCategory ? SAFETY_REASON[msg.lockCategory] : 'melanggar kebijakan penggunaan Lumi';
    return (
      <div
        role="alert"
        data-testid="locked-note"
        className="mx-auto w-full max-w-xl rounded-2xl border border-rose-500/25 bg-rose-500/[0.07] p-4 text-center"
      >
        <div className="mx-auto mb-2 grid h-9 w-9 place-items-center rounded-full bg-rose-500/15">
          <Lock className="h-[18px] w-[18px] text-rose-300" aria-hidden="true" />
        </div>
        <p className="text-sm font-semibold text-rose-100">Percakapan ini dikunci</p>
        <p className="mt-1 text-xs leading-relaxed text-rose-200/80 [overflow-wrap:anywhere]">
          Alasan: {reason}. Akun kamu tetap aman dan tidak diblokir — obrolan baru tetap bisa dimulai kapan saja.
        </p>
        {onNewChat && (
          <button
            type="button"
            onClick={onNewChat}
            className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#020204] transition-all hover:opacity-90 active:scale-95"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Mulai obrolan baru
          </button>
        )}
      </div>
    );
  }

  return null;
});
