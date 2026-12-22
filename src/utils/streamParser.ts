/**
 * Parser aliran jawaban Luna.
 *
 * Model diminta menulis jawabannya dengan dua jenis penanda khusus (lihat src/services/lunaPrompt.ts):
 *  1. Blok berpikir di awal jawaban:   <luna_think> ...catatan singkat... </luna_think>
 *  2. Sinyal kontrol di mana saja:      <<LUNA_BLOKIR:jailbreak>>, <<LUNA_SARAN:coder>>, <<LUNA_SELESAI>>
 *
 * Parser ini memisahkan teks berpikir dari jawaban akhir dan membuang sinyal kontrol dari teks, sambil tetap
 * benar bila penanda terpotong di antara dua potongan aliran (token SSE bisa memecah "<luna_th" + "ink>").
 * Murni TypeScript tanpa DOM, sehingga bisa diuji di Node.
 */
import { categoryFromMarker, type SafetyCategory } from '../shared/safety';
import type { ModelVariant } from '../types';

export type ControlSignal =
  | { type: 'lock'; category: SafetyCategory }
  | { type: 'suggest'; model: ModelVariant }
  | { type: 'done' };

export interface ParserHandlers {
  onThinking?: (chunk: string) => void;
  onAnswer?: (chunk: string) => void;
  onControl?: (signal: ControlSignal) => void;
}

export interface ParserResult {
  thinking: string;
  answer: string;
  controls: ControlSignal[];
  /** Model membuka <luna_think> tetapi tidak pernah menutupnya. */
  unclosedThinking: boolean;
}

const OPEN_TAGS = ['<lumi_think>', '<lumi_berpikir>', '<luna_think>', '<luna_berpikir>', '<thinking>', '<think>'];
const CLOSE_TAGS = ['</lumi_think>', '</lumi_berpikir>', '</luna_think>', '</luna_berpikir>', '</thinking>', '</think>'];
const MARKER_STARTS = ['<<lumi_', '<<luna_'];
const MAX_MARKER_LEN = 64;

const TOKEN_RE = /<(?:lumi_think|lumi_berpikir|luna_think|luna_berpikir|thinking|think)>|<\/(?:lumi_think|lumi_berpikir|luna_think|luna_berpikir|thinking|think)>|<<(?:LUMI|LUNA)_[A-Z_]+(?::[^>\n]{0,40})?>>/i;
const OPEN_RE = /^<(?:lumi_think|lumi_berpikir|luna_think|luna_berpikir|thinking|think)>/i;
const CLOSE_RE = /^<\/(?:lumi_think|lumi_berpikir|luna_think|luna_berpikir|thinking|think)>/i;

const VARIANTS: ModelVariant[] = ['coder', 'pengetahuan', 'teman'];

/** Bisa jadi awal dari sebuah penanda yang belum lengkap? (huruf besar/kecil diabaikan) */
function couldBeTokenPrefix(suffix: string): boolean {
  const s = suffix.toLowerCase();
  if (!s.startsWith('<')) return false;
  if (MARKER_STARTS.some((ms) => s.startsWith(ms))) return !s.includes('>>') && s.length <= MAX_MARKER_LEN;
  if (MARKER_STARTS.some((ms) => ms.startsWith(s))) return true; // "<", "<<", "<<l", ...
  return OPEN_TAGS.some((t) => t.startsWith(s)) || CLOSE_TAGS.some((t) => t.startsWith(s));
}

/** Panjang akhiran buffer yang harus ditahan karena mungkin awal penanda. */
function holdbackLength(buf: string): number {
  const from = Math.max(0, buf.length - MAX_MARKER_LEN);
  for (let i = buf.length - 1; i >= from; i--) {
    if (buf[i] === '<' && couldBeTokenPrefix(buf.slice(i))) {
      // jika ada '<' lebih awal yang juga cocok (mis. "<<"), ambil yang paling awal
      let j = i;
      while (j > from && buf[j - 1] === '<' && couldBeTokenPrefix(buf.slice(j - 1))) j--;
      return buf.length - j;
    }
  }
  return 0;
}

function parseMarker(raw: string): ControlSignal | null {
  const body = raw.slice(7, -2); // buang "<<LUMI_" atau "<<LUNA_" dan ">>"
  const [name, arg = ''] = body.split(':');
  switch (name.toUpperCase()) {
    case 'BLOKIR':
      return { type: 'lock', category: categoryFromMarker(arg) };
    case 'SARAN': {
      const v = arg.trim().toLowerCase();
      const model = VARIANTS.find((m) => v.startsWith(m));
      return model ? { type: 'suggest', model } : null;
    }
    case 'SELESAI':
      return { type: 'done' };
    default:
      return null;
  }
}

type Phase = 'start' | 'think' | 'answer';

export class LunaStreamParser {
  private phase: Phase = 'start';
  private buf = '';
  private skipWs = false;
  private thinkingText = '';
  private answerText = '';
  private readonly controls: ControlSignal[] = [];
  private closedThinking = false;

  constructor(private readonly handlers: ParserHandlers = {}) {}

  get thinking(): string {
    return this.thinkingText;
  }
  get answer(): string {
    return this.answerText;
  }
  get inThinking(): boolean {
    return this.phase === 'think';
  }

  push(chunk: string): void {
    if (!chunk) return;
    this.buf += chunk;
    this.drain(false);
  }

  /** Akhir aliran: keluarkan sisa buffer. */
  end(): ParserResult {
    this.drain(true);
    return {
      thinking: this.thinkingText,
      answer: this.answerText,
      controls: this.controls.slice(),
      unclosedThinking: this.phase === 'think' && !this.closedThinking,
    };
  }

  private emitThinking(text: string): void {
    if (!text) return;
    this.thinkingText += text;
    this.handlers.onThinking?.(text);
  }

  private emitAnswer(text: string): void {
    if (!text) return;
    if (this.skipWs) {
      text = text.replace(/^\s+/, '');
      if (!text) return;
      this.skipWs = false;
    }
    this.answerText += text;
    this.handlers.onAnswer?.(text);
  }

  private emitControl(signal: ControlSignal): void {
    this.controls.push(signal);
    this.handlers.onControl?.(signal);
  }

  private drain(final: boolean): void {
    // eslint-disable-next-line no-constant-condition
    while (true) {
      if (this.phase === 'start') {
        const trimmed = this.buf.replace(/^\s+/, '');
        if (!trimmed) {
          if (final) this.buf = '';
          return;
        }
        const open = OPEN_RE.exec(trimmed);
        if (open) {
          this.buf = trimmed.slice(open[0].length);
          this.phase = 'think';
          continue;
        }
        // Masih bisa menjadi tag pembuka yang belum lengkap? Tunggu data berikutnya.
        if (!final && trimmed.length < 16 && couldBeTokenPrefix(trimmed) && !MARKER_STARTS.some((ms) => trimmed.toLowerCase().startsWith(ms))) return;
        this.buf = trimmed;
        this.phase = 'answer';
        continue;
      }

      const m = TOKEN_RE.exec(this.buf);

      if (this.phase === 'think') {
        if (m) {
          const token = m[0];
          this.emitThinking(this.buf.slice(0, m.index));
          this.buf = this.buf.slice(m.index + token.length);
          if (CLOSE_RE.test(token)) {
            this.phase = 'answer';
            this.closedThinking = true;
            this.skipWs = true;
          } else if (token.startsWith('<<')) {
            const sig = parseMarker(token);
            if (sig) this.emitControl(sig);
          } // tag pembuka kedua di dalam berpikir: abaikan
          continue;
        }
        const hold = final ? 0 : holdbackLength(this.buf);
        this.emitThinking(this.buf.slice(0, this.buf.length - hold));
        this.buf = this.buf.slice(this.buf.length - hold);
        return;
      }

      // phase === 'answer'
      if (m) {
        const token = m[0];
        this.emitAnswer(this.buf.slice(0, m.index));
        this.buf = this.buf.slice(m.index + token.length);
        if (OPEN_RE.test(token)) {
          this.phase = 'think'; // blok berpikir kedua di tengah jawaban
          this.closedThinking = false;
        } else if (CLOSE_RE.test(token)) {
          // penutup nyasar: buang
        } else {
          const sig = parseMarker(token);
          if (sig) {
            this.emitControl(sig);
            // buang satu baris baru yang mengikuti penanda di awal jawaban
            if (!this.answerText) this.skipWs = true;
          }
        }
        continue;
      }
      const hold = final ? 0 : holdbackLength(this.buf);
      let out = this.buf.slice(0, this.buf.length - hold);
      let rest = this.buf.slice(this.buf.length - hold);
      if (final) {
        // penanda kontrol yang terpotong di ujung aliran: jangan tampilkan potongannya
        const lower = out.toLowerCase();
        for (const ms of MARKER_STARTS) {
          const dangling = lower.lastIndexOf(ms);
          if (dangling >= 0 && !out.slice(dangling).includes('>>')) {
            out = out.slice(0, dangling);
            break;
          }
        }
        rest = '';
      }
      this.emitAnswer(out);
      this.buf = rest;
      return;
    }
  }
}

/** Buang semua penanda khusus dari teks yang sudah lengkap (mis. riwayat lama atau salinan untuk dokumen). */
export function stripLunaMarkers(text: string): string {
  return text
    .replace(/<<(?:LUMI|LUNA)_[A-Z_]+(?::[^>\n]{0,40})?>>\s*/gi, '')
    .replace(/<(?:lumi_think|lumi_berpikir|luna_think|luna_berpikir|thinking|think)>[\s\S]*?<\/(?:lumi_think|lumi_berpikir|luna_think|luna_berpikir|thinking|think)>\s*/gi, '')
    .replace(/<\/?(?:lumi_think|lumi_berpikir|luna_think|luna_berpikir)>/gi, '');
}
