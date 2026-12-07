/**
 * Pembaca aliran SSE bergaya OpenAI (data: {...}) yang tahan terhadap potongan di tengah baris.
 * Melaporkan teks (delta.content), alasan berhenti (finish_reason), penanda [DONE], dan galat di dalam aliran.
 */

export interface SseEvents {
  onText: (text: string) => void;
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
    const lines = this.buffer.split('\n');
    this.buffer = lines.pop() ?? '';
    for (const line of lines) this.line(line);
  }

  /** Akhir aliran: proses sisa baris terakhir. */
  end(): void {
    if (this.buffer) this.line(this.buffer);
    this.buffer = '';
  }

  private line(raw: string): void {
    const line = raw.trim();
    if (!line || line.startsWith(':') || !line.startsWith('data:')) return;
    const json = line.slice(5).trim();
    if (!json) return;
    if (json === '[DONE]') {
      this.sawDone = true;
      this.handlers.onDone?.();
      return;
    }
    let parsed: any;
    try {
      parsed = JSON.parse(json);
    } catch {
      return; // potongan JSON belum lengkap
    }
    this.events++;
    const choice = parsed?.choices?.[0];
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

/** Apakah pesan galat dari server AI menandakan konteks/percakapan terlalu panjang? */
export function isContextLengthError(status: number, detail: string): boolean {
  if (status === 413) return true;
  if (status !== 400 && status !== 422 && status !== 500) return false;
  return /context[_ ]length|maximum context|too (?:long|many tokens)|token limit|max(?:imum)? tokens?|reduce the length|exceeds? the (?:model|limit)|prompt is too long|request too large/i.test(detail);
}
