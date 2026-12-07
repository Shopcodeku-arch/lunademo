/**
 * Bentuk dokumen pesan/obrolan di Firestore (murni TypeScript, tanpa SDK Firebase) supaya bisa diuji di Node dan
 * dipakai ulang oleh uji peramban.
 *
 *  - messageToCloudDoc: pesan -> dokumen (tanpa undefined, tanpa blob:/data URL besar, muat di batas 1 MiB)
 *  - cloudDocToMessage: dokumen -> pesan (kebalikannya; bidang khusus seperti catatan model dan kunci ikut kembali)
 *  - lockFields: status kunci percakapan dari dokumen obrolan
 */
import type { ChatFileAttachment, ChatMessage } from '../types';
import { normalizeModel } from '../models';

const MAX_CLOUD_DATA_URL_CHARS = 120_000; // gambar mini yang boleh disimpan langsung di dokumen
const MAX_CLOUD_DOC_BYTES = 950_000; // batas dokumen Firestore 1 MiB
const MAX_CLOUD_DOC_TEXT = 400_000; // karakter; dipangkas lagi per byte bila dokumen Firestore tidak muat
const MAX_CLOUD_THINKING = 8_000;

const utf8 = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8', { fatal: false });

/** Potong teks hingga paling banyak `maxBytes` byte UTF-8 (tanpa merusak karakter di ujungnya). */
function cutToBytes(text: string, maxBytes: number): string {
  const bytes = utf8.encode(text);
  if (bytes.length <= maxBytes) return text;
  return utf8Decoder.decode(bytes.slice(0, Math.max(0, maxBytes))).replace(/\uFFFD+$/, '');
}

/** Kunci obrolan (per percakapan) dari dokumen Firestore. */
export function lockFields(data: Record<string, any>): { locked?: true; lockReason?: 'jailbreak' | 'seksual' | 'berbahaya'; lockedAt?: number } {
  if (data.locked !== true) return {};
  const reason = data.lockReason;
  return {
    locked: true,
    lockReason: reason === 'jailbreak' || reason === 'seksual' || reason === 'berbahaya' ? reason : 'berbahaya',
    lockedAt: typeof data.lockedAt === 'number' ? data.lockedAt : undefined,
  };
}

export function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) return value.map(stripUndefined) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) out[k] = stripUndefined(v);
    }
    return out as T;
  }
  return value;
}

/** URL yang aman disimpan: https, jalur /api/ milik server sendiri, atau gambar mini. Tidak pernah blob: atau data URL besar. */
function cloudSafeUrl(url?: string): string | undefined {
  if (!url) return undefined;
  if (/^https:\/\//i.test(url) || url.startsWith('/api/')) return url;
  if (/^data:image\//i.test(url) && url.length <= MAX_CLOUD_DATA_URL_CHARS) return url;
  return undefined;
}

function fileToCloud(file: ChatFileAttachment): Record<string, unknown> {
  return stripUndefined({
    name: file.name,
    size: file.size || 0,
    type: file.type,
    url: cloudSafeUrl(file.url) ?? cloudSafeUrl(file.dataUrl),
    storagePath: file.storagePath,
    text: file.text ? file.text.slice(0, MAX_CLOUD_DOC_TEXT) : undefined,
    truncated: file.truncated || undefined,
    pages: file.pages,
    note: file.note,
  });
}

function byteLength(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

/** Bentuk dokumen pesan untuk Firestore: tanpa undefined, tanpa blob:/data URL besar, dan muat di batas 1 MiB. */
export function messageToCloudDoc(uid: string, chatId: string, m: ChatMessage): Record<string, unknown> {
  const data: Record<string, any> = {
    id: m.id,
    chatId,
    userId: uid,
    role: m.role,
    content: m.content ?? '',
    model: m.model || null,
    createdAt: m.createdAt || Date.now(),
  };
  const image = cloudSafeUrl(m.imageUrl);
  if (image) data.imageUrl = image;
  if (m.storagePath) data.storagePath = m.storagePath;
  if (m.imageName) data.imageName = m.imageName;
  if (m.tiktokData) data.tiktokData = m.tiktokData;
  if (m.fileAttachment) data.fileAttachment = fileToCloud(m.fileAttachment);
  if (m.kind) data.kind = m.kind;
  if (m.fromModel) data.fromModel = m.fromModel;
  if (m.toModel) data.toModel = m.toModel;
  if (m.lockCategory) data.lockCategory = m.lockCategory;
  if (m.thinking) data.thinking = m.thinking.slice(0, MAX_CLOUD_THINKING);
  if (typeof m.thinkingMs === 'number') data.thinkingMs = Math.round(m.thinkingMs);
  if (m.suggestModel) data.suggestModel = m.suggestModel;
  if (m.continuedParts) data.continuedParts = m.continuedParts;

  const clean = stripUndefined(data);

  // Dokumen Firestore dibatasi 1 MiB. Pangkas seperlunya per BYTE (bukan per karakter): teks dokumen dulu, lalu isi pesan.
  let size = byteLength(clean);
  if (size > MAX_CLOUD_DOC_BYTES && clean.fileAttachment?.text) {
    const text = String(clean.fileAttachment.text);
    const keep = utf8.encode(text).length - (size - MAX_CLOUD_DOC_BYTES) - 8_192;
    if (keep > 20_000) clean.fileAttachment.text = cutToBytes(text, keep);
    else delete clean.fileAttachment.text;
    clean.fileAttachment.truncated = true;
    size = byteLength(clean);
  }
  if (size > MAX_CLOUD_DOC_BYTES) {
    const content = String(clean.content);
    const note = '\n\n…[Pesan ini melebihi batas penyimpanan 1 MB per pesan, sehingga bagian akhirnya tidak tersimpan di riwayat]';
    const keep = utf8.encode(content).length - (size - MAX_CLOUD_DOC_BYTES) - 8_192 - utf8.encode(note).length;
    clean.content = cutToBytes(content, Math.max(10_000, keep)) + note;
  }
  return clean;
}

/** Dokumen pesan Firestore -> pesan di aplikasi. */
export function cloudDocToMessage(id: string, m: Record<string, any>): ChatMessage {
  return {
    id,
    role: m.role || 'user',
    content: m.content || '',
    createdAt: m.createdAt || Date.now(),
    model: m.model || undefined,
    imageUrl: m.imageUrl || undefined,
    storagePath: m.storagePath || undefined,
    imageName: m.imageName || undefined,
    tiktokData: m.tiktokData || undefined,
    fileAttachment: m.fileAttachment || undefined,
    kind: m.kind === 'model-switch' || m.kind === 'locked' ? m.kind : undefined,
    fromModel: m.fromModel ? normalizeModel(m.fromModel) : undefined,
    toModel: m.toModel ? normalizeModel(m.toModel) : undefined,
    lockCategory: m.lockCategory || undefined,
    thinking: typeof m.thinking === 'string' ? m.thinking : undefined,
    thinkingMs: typeof m.thinkingMs === 'number' ? m.thinkingMs : undefined,
    suggestModel: m.suggestModel ? normalizeModel(m.suggestModel) : undefined,
    continuedParts: typeof m.continuedParts === 'number' ? m.continuedParts : undefined,
  };
}
