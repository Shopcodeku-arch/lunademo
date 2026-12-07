/**
 * Konteks percakapan saat Luna menjawab, dan catatan pergantian model.
 *
 * Saat pengguna berpindah model (Pengetahuan / Teman / Coder), obrolan sebelumnya "dihentikan": model baru tidak
 * membawa isi percakapan lama (tiap model hanya tahu bidangnya sendiri). Pergantian itu ditandai dengan pesan sistem
 * `kind: 'model-switch'` di tengah obrolan, dan riwayat yang dikirim ke AI dipotong sesudah catatan terakhir.
 *
 * Murni TypeScript (tanpa DOM/React) supaya bisa diuji di Node.
 */
import type { ChatMessage, ModelVariant } from '../types';
import { getModelDef } from '../models';

export interface ReplyContext {
  /** Pesan yang boleh dilihat model untuk menjawab (tanpa catatan sistem, sudah dipotong di catatan pergantian). */
  history: ChatMessage[];
  /** Model sebelumnya, selama Luna belum menjawab apa pun sejak pergantian (supaya ia tahu baru saja dipindah). */
  switchedFrom?: ModelVariant;
}

/**
 * Riwayat untuk menjawab pesan pengguna di indeks `userIndex`.
 *  - Catatan pergantian tepat setelah pertanyaan (pertanyaan diajukan ulang ke model baru): tidak ada konteks lama.
 *  - Selain itu: pesan setelah catatan pergantian terakhir sebelum pertanyaan.
 */
export function contextForReply(messages: ChatMessage[], userIndex: number): ReplyContext {
  const after = messages[userIndex + 1];
  if (after && after.kind === 'model-switch') return { history: [], switchedFrom: after.fromModel };

  let start = 0;
  let from: ModelVariant | undefined;
  for (let i = Math.min(userIndex, messages.length) - 1; i >= 0; i--) {
    if (messages[i].kind === 'model-switch') {
      start = i + 1;
      from = messages[i].fromModel;
      break;
    }
  }
  const history = messages.slice(start, userIndex).filter((m) => !m.kind);
  const answered = history.some((m) => m.role === 'assistant' && !m.isError);
  return { history, switchedFrom: from && !answered ? from : undefined };
}

/** Teks catatan pergantian model (juga disimpan sebagai `content` agar terbaca di tempat yang tidak memakai komponennya). */
export function switchNoteText(from: ModelVariant, to: ModelVariant): string {
  const a = getModelDef(from);
  const b = getModelDef(to);
  return (
    `Obrolan sebelumnya dengan ${a.name} dihentikan karena kamu pindah ke ${b.name}. ` +
    `${b.name} hanya membahas ${b.domain}; pertanyaan di luar itu akan disarankan ke model yang lebih tepat.`
  );
}

export type SwitchNoteAction =
  | { type: 'none' }
  | { type: 'add'; note: Pick<ChatMessage, 'role' | 'kind' | 'fromModel' | 'toModel' | 'content'> }
  /** Catatan terakhir diperbarui (pengguna berpindah lagi sebelum mengirim apa pun). */
  | { type: 'update'; id: string; note: Pick<ChatMessage, 'toModel' | 'content'> }
  /** Pengguna kembali ke model semula sebelum mengirim apa pun: catatannya dihapus. */
  | { type: 'remove'; id: string };

/**
 * Tentukan apa yang harus terjadi pada catatan pergantian saat pengguna memilih model `to`, bila model sebelumnya `from`.
 * Obrolan kosong tidak memerlukan catatan. Berpindah dua kali berturut-turut tanpa mengirim pesan digabung jadi satu.
 */
export function planSwitchNote(messages: ChatMessage[], from: ModelVariant, to: ModelVariant): SwitchNoteAction {
  if (from === to) return { type: 'none' };
  const meaningful = messages.some((m) => !m.kind && (m.role === 'user' || m.role === 'assistant'));
  if (!meaningful) return { type: 'none' };

  const last = messages[messages.length - 1];
  if (last && last.kind === 'model-switch' && last.fromModel) {
    if (last.fromModel === to) return { type: 'remove', id: last.id };
    return { type: 'update', id: last.id, note: { toModel: to, content: switchNoteText(last.fromModel, to) } };
  }
  return {
    type: 'add',
    note: { role: 'system', kind: 'model-switch', fromModel: from, toModel: to, content: switchNoteText(from, to) },
  };
}

/** Indeks pesan pengguna terakhir, atau -1. */
export function lastUserIndex(messages: ChatMessage[]): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user' && !messages[i].kind) return i;
  }
  return -1;
}
