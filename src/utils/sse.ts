/**
 * Pembaca aliran SSE bergaya OpenAI (data: {...}) yang tahan terhadap potongan di tengah baris.
 * Melaporkan teks (delta.content), alasan berhenti (finish_reason), penanda [DONE], dan galat di dalam aliran.
 */

export interface SseEvents {
  onText: (text: string) => void;
  onReasoning?: (text: string) => void;
  onFinish?: (reason: string) => void;
  onDone?: () => void;
  onError?: (message: string) => void;
}

export class SseReader {
  private buffer = '';
  /** Alasan berhenti terakhir yang dilaporkan server ('stop', 'length', ...). */
  finishReason: string | null = null;
  sawDone = false;
  error = '';
  /** Jumlah baris data yang berhasil dibaca (untuk mendeteksi aliran kosong). */
  events = 0;

  constructor(private readonly handlers: SseEvents) {}

  push(chunk: string): void {
    this.buffer += chunk;
    const lines = this.buffer.split(/\r?\n/);
    this.buffer = lines.pop() ?? '';
    for (const line of lines) this.line(line);
  }

  /** Akhir aliran: proses sisa baris terakhir. */
  end(): void {
    if (this.buffer) this.line(this.buffer);
    this.buffer = '';
  }

  private line(raw: string): void {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith(':') || !trimmed.startsWith('data:')) return;
    // Sebagian server (termasuk Overchat) kadang menggabungkan beberapa "data: {...}" dalam satu baris tanpa newline
    const frames = trimmed.split(/(?<=}|\])\s*data:/).map((part, idx) => (idx === 0 ? part.slice(5) : part).trim());
    for (const json of frames) {
      if (!json) continue;
      if (json === '[DONE]') {
        this.sawDone = true;
        this.handlers.onDone?.();
        continue;
      }
      let parsed: any;
      try {
        parsed = JSON.parse(json);
      } catch {
        // potongan JSON belum lengkap — abaikan
        continue;
      }
      this.events++;

      // Native Overchat reasoning stream: { event: "response.reasoning_summary.delta", data: { delta: "..." } }
      if (parsed?.event === 'response.reasoning_summary.delta') {
        const r = parsed?.data?.delta ?? parsed?.data?.text;
        if (typeof r === 'string' && r) this.handlers.onReasoning?.(r);
        continue;
      }

      const choice = parsed?.choices?.[0];
      // Standar reasoning_content / reasoning (DeepSeek / OpenAI-compatible)
      const reasoning = choice?.delta?.reasoning_content ?? choice?.delta?.reasoning;
      if (typeof reasoning === 'string' && reasoning) this.handlers.onReasoning?.(reasoning);

      const token = choice?.delta?.content ?? choice?.text;
      if (typeof token === 'string' && token) this.handlers.onText(token);
      const reason = choice?.finish_reason;
      if (typeof reason === 'string' && reason) {
        this.finishReason = reason;
        this.handlers.onFinish?.(reason);
      }
      if (parsed?.error) {
        this.error = typeof parsed.error === 'string' ? parsed.error : parsed.error?.message || 'Galat dari server AI';
        this.handlers.onError?.(this.error);
      }
    }
  }
}

/** Apakah pesan galat dari server AI menandakan konteks/percakapan terlalu panjang? */
export function isContextLengthError(status: number, detail: string): boolean {
  if (status === 413) return true;
  if (status !== 400 && status !== 422 && status !== 500) return false;
  return /context[_ ]length|maximum context|too (?:long|many tokens)|token limit|max(?:imum)? tokens?|reduce the length|exceeds? the (?:model|limit)|prompt is too long|request too large/i.test(detail);
}
