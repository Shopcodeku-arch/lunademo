/**
 * Penjatah konteks: memastikan percakapan sepanjang apa pun tetap muat di jendela konteks model tanpa
 * memotong obrolan secara tiba-tiba. Urutannya:
 *   1. Semua pesan disertakan utuh selama muat.
 *   2. Bila tidak muat, pesan LAMA dipadatkan (awal + akhir dipertahankan) dan isi dokumen lama diringkas.
 *   3. Bila masih tidak muat, pesan terlama dibuang dari konteks (tetap tersimpan di riwayat pengguna).
 *   4. Pesan terbaru tidak pernah dibuang; bila sendirian melampaui kapasitas, bagian tengahnya dipadatkan.
 * Hasilnya melaporkan apa yang terjadi supaya antarmuka bisa memberi tahu pengguna.
 */
import type { AiMessage, ContentPart } from './aiTypes';

/** Perkiraan token yang dipakai (karakter / 3 untuk teks Indonesia + kode). Bila server menolak terlalu besar, anggaran diturunkan otomatis. */
export const CONTEXT_BUDGET_TOKENS = 160_000;
const IMAGE_TOKENS = 1_500;
const MESSAGE_OVERHEAD = 6;
const REPLY_RESERVE = 2_000;

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3);
}

export function messageTokens(m: AiMessage): number {
  if (typeof m.content === 'string') return estimateTokens(m.content) + MESSAGE_OVERHEAD;
  let t = MESSAGE_OVERHEAD;
  for (const p of m.content) t += p.type === 'text' ? estimateTokens(p.text) : IMAGE_TOKENS;
  return t;
}

export interface BudgetItem {
  message: AiMessage;
  /** Dokumen/gambar terbaru yang sebaiknya dipertahankan selama mungkin. */
  pinned?: boolean;
}

export interface FitStats {
  /** Jumlah pesan riwayat sebelum penjatahan. */
  total: number;
  kept: number;
  squeezed: number;
  dropped: number;
  /** Perkiraan token akhir. */
  tokens: number;
  budget: number;
  /** Pesan terbaru sendiri terlalu besar sehingga bagian tengahnya dipadatkan. */
  latestClipped: boolean;
}

const MARK = '…[bagian ini dipadatkan otomatis agar percakapan tetap muat]…';

/** Ambil awal dan akhir teks, buang bagian tengahnya. */
export function clipMiddle(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const keep = Math.max(80, maxChars - MARK.length - 4);
  const head = Math.ceil(keep * 0.65);
  const tail = keep - head;
  return `${text.slice(0, head).trimEnd()}\n${MARK}\n${text.slice(text.length - tail).trimStart()}`;
}

const DOC_BLOCK = /(\[Dokumen terlampir: [^\n]*\]\n)~{5}\n[\s\S]*?\n~{5}/g;

function mapText(m: AiMessage, fn: (text: string) => string): AiMessage {
  if (typeof m.content === 'string') return { ...m, content: fn(m.content) };
  const parts: ContentPart[] = m.content.map((p) => (p.type === 'text' ? { ...p, text: fn(p.text) } : p));
  return { ...m, content: parts };
}

/** Padatkan satu pesan lama. level 1 = ringan, level 2 = kuat. Gambar lama dibuang pada level 2. */
export function squeezeMessage(m: AiMessage, level: 1 | 2): AiMessage {
  const limit = level === 1 ? 1_400 : 500;
  let out = mapText(m, (text) => {
    // isi dokumen lama diringkas dulu karena biasanya bagian terbesar
    let t = text.replace(DOC_BLOCK, (_all, head) => `${head}[isi dokumen dipadatkan; minta pengguna melampirkannya lagi bila perlu]`);
    t = clipMiddle(t, limit);
    return t;
  });
  if (level === 2 && Array.isArray(out.content)) {
    const texts = out.content.filter((p) => p.type === 'text') as Array<{ type: 'text'; text: string }>;
    out = { ...out, content: texts.map((p) => p.text).join('\n\n') + '\n[Gambar lama tidak disertakan ulang]' };
  }
  return out;
}

export interface FitInput {
  system: AiMessage;
  history: BudgetItem[];
  latest: AiMessage;
  budget?: number;
  /** Jumlah pesan terbaru yang dijaga utuh selama memungkinkan. */
  keepRecent?: number;
}

export function fitToBudget(input: FitInput): { messages: AiMessage[]; stats: FitStats } {
  const budget = input.budget ?? CONTEXT_BUDGET_TOKENS;
  const keepRecent = input.keepRecent ?? 6;
  const stats: FitStats = {
    total: input.history.length,
    kept: input.history.length,
    squeezed: 0,
    dropped: 0,
    tokens: 0,
    budget,
    latestClipped: false,
  };

  let latest = input.latest;
  const systemTokens = messageTokens(input.system);
  const latestMax = Math.max(2_000, budget - systemTokens - REPLY_RESERVE);
  if (messageTokens(latest) > latestMax) {
    const maxChars = Math.max(2_000, (latestMax - IMAGE_TOKENS) * 3);
    latest = mapText(latest, (t) => clipMiddle(t, maxChars));
    stats.latestClipped = true;
  }

  const fixed = systemTokens + messageTokens(latest) + REPLY_RESERVE;
  const items = input.history.map((h) => ({ orig: h.message, message: h.message, pinned: !!h.pinned, level: 0 as 0 | 1 | 2 }));

  const sum = () => items.reduce((n, it) => n + messageTokens(it.message), 0);
  const fits = () => fixed + sum() <= budget;

  const squeezeAt = (idx: number, level: 1 | 2) => {
    const it = items[idx];
    if (it.level >= level) return;
    const before = it.level;
    items[idx] = { ...it, message: squeezeMessage(it.orig, level), level };
    if (before === 0) stats.squeezed++;
  };

  if (!fits()) {
    const n = items.length;
    const recentStart = Math.max(0, n - keepRecent);

    // 1) pesan lama non-sematan, dari yang terlama
    for (let i = 0; i < recentStart && !fits(); i++) if (!items[i].pinned) squeezeAt(i, 1);
    // 2) termasuk sematan lama
    for (let i = 0; i < recentStart && !fits(); i++) squeezeAt(i, 1);
    // 3) lebih kuat untuk pesan lama
    for (let i = 0; i < recentStart && !fits(); i++) squeezeAt(i, 2);
    // 4) pesan "terbaru" di luar dua terakhir
    for (let i = recentStart; i < n - 2 && !fits(); i++) squeezeAt(i, 1);
    for (let i = recentStart; i < n - 2 && !fits(); i++) squeezeAt(i, 2);
    // 5) buang yang terlama (kecuali dua terakhir)
    while (!fits() && items.length > 2) {
      items.shift();
      stats.dropped++;
    }
    // 6) dua terakhir pun terlalu besar: padatkan
    for (let i = 0; i < items.length && !fits(); i++) squeezeAt(i, 1);
  }

  stats.kept = items.length;
  const messages = [input.system, ...items.map((it) => it.message), latest];
  stats.tokens = messages.reduce((n, m) => n + messageTokens(m), 0);
  return { messages, stats };
}
