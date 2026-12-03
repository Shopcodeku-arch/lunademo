import type { ChatFileAttachment, ChatMessage } from '../types';
import { detectFileKind, formatBytes, KIND_META, pageUnit } from './fileType';

/**
 * Lampiran dokumen.
 * Sekarang berkas disimpan terpisah di `message.fileAttachment` (isi pesan hanya teks yang diketik pengguna),
 * dan teks dokumen disisipkan ke prompt AI lewat buildDocumentBlock().
 *
 * Format lama (riwayat lama): "[File Terlampir: nama]\n~~~~~\nisi\n~~~~~\n\npesan" (``` juga dikenali)
 * tetap dikenali supaya obrolan lama tampil sebagai kartu berkas, bukan teks mentah.
 */
const LEGACY_RE = /^\[File Terlampir: ([^\]\n]+)\]\n(```|~~~~~)[^\n]*\n([\s\S]*?)\n\2\n*/;

export function splitLegacyAttachment(content: string): { name: string | null; body: string; text: string } {
  const m = LEGACY_RE.exec(content);
  if (!m) return { name: null, body: '', text: content };
  return { name: m[1], body: m[3], text: content.slice(m[0].length) };
}

/** Berkas + teks pengguna dari sebuah pesan, baik format baru maupun format lama. */
export function resolveAttachment(msg: Pick<ChatMessage, 'role' | 'content' | 'fileAttachment'>): {
  file: ChatFileAttachment | null;
  text: string;
} {
  if (msg.fileAttachment) return { file: msg.fileAttachment, text: msg.content };
  if (msg.role === 'user') {
    const s = splitLegacyAttachment(msg.content);
    if (s.name) return { file: { name: s.name, size: s.body.length, text: s.body }, text: s.text };
  }
  return { file: null, text: msg.content };
}

function describe(file: ChatFileAttachment): string {
  const kind = detectFileKind(file.name, file.type);
  const bits = [KIND_META[kind].label];
  if (file.size > 0) bits.push(formatBytes(file.size));
  if (file.pages) bits.push(`${file.pages} ${pageUnit(kind)}`);
  return bits.join(', ');
}

/** Blok teks yang disisipkan ke pesan AI untuk satu dokumen terlampir. */
export function buildDocumentBlock(file: ChatFileAttachment): string {
  if (file.text) {
    const lines = [`[Dokumen terlampir: ${file.name} (${describe(file)})]`, '~~~~~', file.text, '~~~~~'];
    if (file.truncated) {
      lines.push('[Catatan: dokumen terlalu panjang, hanya bagian awalnya yang disertakan. Sebutkan hal ini bila relevan.]');
    }
    return lines.join('\n');
  }
  return (
    `[Berkas terlampir: ${file.name} (${describe(file)}). Isi berkas tidak dapat dibaca` +
    `${file.note ? `: ${file.note}` : ''}. Sampaikan hal ini apa adanya kepada pengguna dan jangan menebak isinya.]`
  );
}
