/*
 * Luna AI -> Overchat API
 * Referensi: Khafa - t.me/KhafaReal | Channel: https://t.me/khafaxyz
 *
 * Request dibuat persis seperti skrip referensi (endpoint, header, payload).
 * Dipanggil dari server (bukan dari browser) karena header Origin/Referer/User-Agent
 * tidak boleh diatur oleh browser dan Overchat tidak mengizinkan CORS.
 *
 * Dukungan gambar (vision): pesan pengguna boleh berisi array "content parts" berformat
 * OpenAI (`{ type: 'text' }` dan `{ type: 'image_url' }`). Bila Overchat menolak format itu,
 * app.ts mengulang permintaan tanpa gambar dan memberi tahu klien lewat header X-Luna-Vision.
 */
import { randomUUID } from 'node:crypto';

const OVERCHAT_ENDPOINT = 'https://api.overchat.ai/v1/chat/completions';
const OVERCHAT_ORIGIN = 'https://overchat.ai';
const OVERCHAT_MODEL = 'openai/gpt-4o';

export type OverchatContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface OverchatMessage {
  id: string;
  role: 'system' | 'user' | 'assistant';
  /** String biasa, atau array bagian (teks + gambar) untuk pesan yang membawa gambar. */
  content: string | OverchatContentPart[];
}

/** Batas aman: Vercel menolak body > 4,5 MB, jadi total gambar dibatasi di bawah itu. */
const MAX_IMAGES_PER_REQUEST = 3;
const MAX_IMAGE_CHARS = 3_000_000; // panjang string data URL per gambar
const MAX_TOTAL_IMAGE_CHARS = 3_800_000;
const DATA_IMAGE_RE = /^data:image\/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const HTTPS_URL_RE = /^https:\/\/[^\s"'<>]+$/i;

export class PayloadTooLargeError extends Error {
  status = 413;
}

function buildHeaders(): Record<string, string> {
  return {
    'User-Agent':
      'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Mobile Safari/537.36',
    'Referer': `${OVERCHAT_ORIGIN}/`,
    'Origin': OVERCHAT_ORIGIN,
    'Content-Type': 'application/json',
    'Accept': 'text/event-stream',
    'Sec-Fetch-Dest': 'empty',
    'Sec-Fetch-Mode': 'cors',
    'Sec-Fetch-Site': 'same-site',
    'X-Device-Language': 'id-ID',
    'X-Device-Platform': 'web',
    'X-Device-Version': '1.0.44',
    'X-Device-Uuid': randomUUID(),
  };
}

function normalizeImageUrl(part: any): string | null {
  const raw = typeof part?.image_url === 'string' ? part.image_url : part?.image_url?.url;
  if (typeof raw !== 'string') return null;
  const url = raw.trim();
  if (url.startsWith('data:')) {
    return url.length <= MAX_IMAGE_CHARS && DATA_IMAGE_RE.test(url) ? url : null;
  }
  return HTTPS_URL_RE.test(url) && url.length <= 2048 ? url : null;
}

/** Rapikan isi pesan: string atau array bagian. Mengembalikan null bila kosong. */
function normalizeContent(content: unknown, allowImages: boolean): string | OverchatContentPart[] | null {
  if (typeof content === 'string') return content.trim() ? content : null;

  if (Array.isArray(content)) {
    const parts: OverchatContentPart[] = [];
    for (const p of content as any[]) {
      if (!p || typeof p !== 'object') continue;
      if (p.type === 'text' && typeof p.text === 'string' && p.text.trim()) {
        parts.push({ type: 'text', text: p.text });
      } else if (p.type === 'image_url' && allowImages) {
        const url = normalizeImageUrl(p);
        if (url) parts.push({ type: 'image_url', image_url: { url } });
      }
    }
    if (parts.length === 0) return null;
    // Tanpa gambar, cukup string biasa (paling kompatibel dengan semua versi API)
    if (parts.every((p) => p.type === 'text')) {
      return parts.map((p) => (p as { text: string }).text).join('\n\n');
    }
    return parts;
  }

  if (content == null) return null;
  const asText = JSON.stringify(content);
  return asText && asText !== '{}' && asText !== '[]' ? asText : null;
}

/** Rapikan pesan dari klien: buang yang kosong/tidak valid, pastikan id & role benar, batasi gambar. */
export function normalizeMessages(input: unknown): OverchatMessage[] {
  if (!Array.isArray(input)) return [];
  const out: OverchatMessage[] = [];
  let sentImages = 0; // jumlah bagian gambar yang dikirim klien (sebelum divalidasi)
  for (const m of input as any[]) {
    if (!m || typeof m !== 'object') continue;
    if (Array.isArray(m.content)) {
      sentImages += (m.content as any[]).filter((p) => p && typeof p === 'object' && p.type === 'image_url').length;
    }
    const role = m.role === 'system' || m.role === 'assistant' ? m.role : 'user';
    const content = normalizeContent(m.content, role === 'user');
    if (content == null) continue;
    out.push({ id: typeof m.id === 'string' && m.id ? m.id : randomUUID(), role, content });
  }

  // Simpan hanya gambar terbaru; sisanya diganti catatan teks agar ukuran permintaan tetap aman.
  let kept = 0;
  let totalChars = 0;
  for (let i = out.length - 1; i >= 0; i--) {
    const c = out[i].content;
    if (!Array.isArray(c)) continue;
    const next: OverchatContentPart[] = [];
    for (const p of c) {
      if (p.type !== 'image_url') {
        next.push(p);
        continue;
      }
      const len = p.image_url.url.length;
      if (kept < MAX_IMAGES_PER_REQUEST && totalChars + len <= MAX_TOTAL_IMAGE_CHARS) {
        kept++;
        totalChars += len;
        next.push(p);
      } else {
        next.push({ type: 'text', text: '[Gambar sebelumnya tidak disertakan ulang]' });
      }
    }
    out[i].content = next;
  }

  // Klien mengirim gambar tetapi semuanya ditolak (terlalu besar / format tidak didukung): beri tahu, jangan diam-diam.
  if (sentImages > 0 && kept === 0) {
    throw new PayloadTooLargeError(
      'Gambar tidak dapat dikirim: ukurannya terlalu besar atau formatnya tidak didukung (gunakan JPG, PNG, WEBP, atau GIF yang lebih kecil).'
    );
  }
  return out;
}

export function hasImages(messages: OverchatMessage[]): boolean {
  return messages.some((m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'image_url'));
}

/** Versi tanpa gambar (cadangan bila Overchat menolak format gambar). */
export function stripImages(messages: OverchatMessage[]): OverchatMessage[] {
  return messages.map((m) => {
    if (!Array.isArray(m.content)) return m;
    const text = m.content
      .map((p) =>
        p.type === 'text'
          ? p.text
          : '[Gambar terlampir, tetapi sistem AI saat ini tidak dapat membaca isinya. Jangan berpura-pura melihatnya; sampaikan keterbatasan ini dengan jujur.]'
      )
      .join('\n\n');
    return { ...m, content: text };
  });
}

export interface OverchatOptions {
  /** 0 – 1.2. Persona Coder lebih rendah (presisi), Teman lebih tinggi (luwes). */
  temperature?: number;
  /**
   * Batas token jawaban. BAWAAN: tidak dikirim sama sekali, supaya jawaban tidak dipotong oleh batas buatan kita.
   * Bila server AI memaksa batas sendiri dan jawaban terpotong (finish_reason "length"), klien menyambungnya otomatis.
   * Hanya dipakai sebagai cadangan bila server AI menolak permintaan tanpa max_tokens.
   */
  maxTokens?: number;
}

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  const v = typeof n === 'number' && Number.isFinite(n) ? n : fallback;
  return Math.min(max, Math.max(min, v));
}

/** Kirim ke Overchat dan kembalikan Response mentah (SSE). */
export function requestOverchat(
  messages: OverchatMessage[],
  signal?: AbortSignal,
  options: OverchatOptions = {}
): Promise<Response> {
  const payload: Record<string, unknown> = {
    chatId: randomUUID(),
    frequency_penalty: 0,
    messages,
    model: OVERCHAT_MODEL,
    personaId: 'best-free-ai-chat-landing',
    presence_penalty: 0,
    stream: true,
    temperature: clamp(options.temperature, 0, 1.2, 0.5),
    top_p: 0.95,
  };
  if (typeof options.maxTokens === 'number' && Number.isFinite(options.maxTokens)) {
    payload.max_tokens = clamp(options.maxTokens, 256, 100_000, 16_000);
  }

  return fetch(OVERCHAT_ENDPOINT, {
    method: 'POST',
    headers: buildHeaders(),
    body: JSON.stringify(payload),
    signal,
  });
}

/** Baca seluruh aliran SSE lalu gabungkan token menjadi satu teks (mode non-stream). */
export async function collectOverchatText(res: Response): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let full = '';
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith(':') || !trimmed.startsWith('data: ')) continue;
      const jsonStr = trimmed.substring(6).trim();
      if (jsonStr === '[DONE]') continue;
      try {
        const token = JSON.parse(jsonStr).choices?.[0]?.delta?.content;
        if (token) full += token;
      } catch {
        // potongan JSON belum lengkap, abaikan
      }
    }
  }
  return full.trim();
}
