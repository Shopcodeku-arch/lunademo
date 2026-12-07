/**
 * Langkah-langkah proses Luna ("Langkah 1: menganalisis …" sampai langkah terakhir).
 * Langkah dilaporkan oleh peristiwa NYATA dari alur pengiriman (bukan pengatur waktu pura-pura):
 * mulai membaca lampiran, mencari data terkini, menyusun konteks, berpikir, menulis, membuat berkas, menyambung jawaban.
 * Murni TypeScript (reducer) sehingga bisa diuji di Node.
 */
import type { ModelVariant } from '../types';

export type StepId = 'analyze' | 'attachment' | 'realtime' | 'context' | 'think' | 'write' | 'files' | 'continue' | 'finish';
export type StepStatus = 'pending' | 'active' | 'done' | 'skipped';

export interface StepEvent {
  id: StepId;
  status: 'start' | 'done' | 'skip';
  /** Keterangan tambahan, mis. "bagian 2" atau "3 berkas". */
  detail?: string;
}

export interface StepItem {
  id: StepId;
  label: string;
  status: StepStatus;
  detail?: string;
  startedAt?: number;
  endedAt?: number;
}

export interface PlanInput {
  model: ModelVariant;
  realtime: boolean;
  hasImage: boolean;
  hasFile: boolean;
  hasHistory: boolean;
  think: boolean;
}

const MODEL_LABELS: Record<ModelVariant, { analyze: string; think: string; write: string }> = {
  coder: { analyze: 'Menganalisis kebutuhan kode', think: 'Merancang solusi', write: 'Menulis kode dan penjelasan' },
  pengetahuan: { analyze: 'Memahami pertanyaan', think: 'Menyusun penalaran', write: 'Menyusun jawaban' },
  teman: { analyze: 'Membaca ceritamu', think: 'Memikirkan balasan', write: 'Mengetik balasan' },
};

const COMMON_LABELS: Record<'realtime' | 'context' | 'files' | 'continue' | 'finish', string> = {
  realtime: 'Mencari data terkini',
  context: 'Mengingat percakapan sebelumnya',
  files: 'Membuat berkas',
  continue: 'Menyambung jawaban panjang',
  finish: 'Merapikan hasil',
};

function attachmentLabel(hasImage: boolean, hasFile: boolean): string {
  if (hasImage && hasFile) return 'Membaca gambar dan dokumen';
  return hasImage ? 'Melihat gambar' : 'Membaca dokumen';
}

export function labelFor(id: StepId, model: ModelVariant, extra?: { hasImage?: boolean; hasFile?: boolean }): string {
  const m = MODEL_LABELS[model];
  switch (id) {
    case 'analyze':
      return m.analyze;
    case 'think':
      return m.think;
    case 'write':
      return m.write;
    case 'attachment':
      return attachmentLabel(!!extra?.hasImage, !!extra?.hasFile);
    default:
      return COMMON_LABELS[id];
  }
}

/** Rencana awal langkah sesuai permintaan (urutan = urutan kejadian). */
export function planSteps(input: PlanInput): StepItem[] {
  const ids: StepId[] = ['analyze'];
  if (input.hasImage || input.hasFile) ids.push('attachment');
  if (input.realtime) ids.push('realtime');
  if (input.hasHistory) ids.push('context');
  if (input.think) ids.push('think');
  ids.push('write', 'finish');
  return ids.map((id) => ({
    id,
    label: labelFor(id, input.model, { hasImage: input.hasImage, hasFile: input.hasFile }),
    status: 'pending' as StepStatus,
  }));
}

const ORDER: StepId[] = ['analyze', 'attachment', 'realtime', 'context', 'think', 'write', 'files', 'continue', 'finish'];
const rank = (id: StepId) => ORDER.indexOf(id);

/**
 * Terapkan satu peristiwa. Memulai sebuah langkah otomatis menyelesaikan langkah sebelumnya yang masih aktif
 * dan melewati langkah sebelumnya yang tidak pernah dimulai, sehingga daftar selalu bergerak maju dengan rapi.
 * Langkah dinamis ('files', 'continue') disisipkan sebelum 'finish' saat pertama kali muncul.
 */
export function applyStepEvent(
  steps: StepItem[],
  ev: StepEvent,
  model: ModelVariant = 'pengetahuan',
  now: number = Date.now()
): StepItem[] {
  let list = steps.slice();
  let idx = list.findIndex((s) => s.id === ev.id);

  if (idx < 0) {
    if (ev.status === 'skip') return list;
    const item: StepItem = { id: ev.id, label: labelFor(ev.id, model), status: 'pending' };
    let at = list.findIndex((s) => rank(s.id) > rank(ev.id));
    if (at < 0) at = list.length;
    list.splice(at, 0, item);
    idx = at;
  }

  if (ev.status === 'start') {
    list = list.map((s, i) => {
      if (i >= idx) return s;
      if (s.status === 'active') return { ...s, status: 'done' as StepStatus, endedAt: now };
      if (s.status === 'pending') return { ...s, status: 'skipped' as StepStatus };
      return s;
    });
    list[idx] = {
      ...list[idx],
      status: 'active',
      detail: ev.detail ?? list[idx].detail,
      startedAt: list[idx].startedAt ?? now,
    };
  } else if (ev.status === 'done') {
    list[idx] = { ...list[idx], status: 'done', detail: ev.detail ?? list[idx].detail, endedAt: now, startedAt: list[idx].startedAt ?? now };
  } else {
    if (list[idx].status === 'pending') list[idx] = { ...list[idx], status: 'skipped' };
  }
  return list;
}

/** Selesaikan semuanya (akhir proses): yang aktif jadi selesai, yang belum dimulai dilewati. */
export function finishAllSteps(steps: StepItem[], now: number = Date.now()): StepItem[] {
  return steps.map((s) =>
    s.status === 'active'
      ? { ...s, status: 'done' as StepStatus, endedAt: now }
      : s.status === 'pending'
        ? { ...s, status: 'skipped' as StepStatus }
        : s
  );
}

/** Langkah yang sedang berjalan (atau yang terakhir selesai) beserta nomornya di antara langkah yang tidak dilewati. */
export function currentStep(steps: StepItem[]): { number: number; total: number; item: StepItem } | null {
  const visible = steps.filter((s) => s.status !== 'skipped');
  if (!visible.length) return null;
  let idx = visible.findIndex((s) => s.status === 'active');
  if (idx < 0) {
    idx = 0;
    for (let i = visible.length - 1; i >= 0; i--) {
      if (visible[i].status === 'done') {
        idx = i;
        break;
      }
    }
  }
  return { number: idx + 1, total: visible.length, item: visible[idx] };
}

export function stepsDoneCount(steps: StepItem[]): number {
  return steps.filter((s) => s.status === 'done').length;
}
