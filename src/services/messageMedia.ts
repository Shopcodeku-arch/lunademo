import type { ChatMessage } from '../types';
import { uploadToStorage } from './firebase';
import { createThumbnail, dataUrlToBlob } from '../utils/imageOptimizer';

/**
 * Mengubah lampiran sebuah pesan menjadi versi yang tahan lama:
 * gambar dan berkas diunggah ke Firebase Storage, dan pesan hanya menyimpan tautannya.
 * Data URL besar dan blob: tidak pernah disimpan ke Firestore (batas dokumen 1 MiB) maupun localStorage (±5 MB).
 */
export interface PendingMedia {
  /** Gambar yang dikirim (sudah dioptimalkan). */
  image?: Blob;
  /** Berkas asli yang dilampirkan. */
  file?: File;
}

export interface DurableResult {
  message: ChatMessage;
  /** Berkas gagal diunggah: hanya bisa diunduh selama sesi ini, tidak setelah dimuat ulang. */
  fileNotStored: boolean;
  /** Gambar gagal diunggah: yang tersimpan hanya gambar mini. */
  imageDowngraded: boolean;
}

const IMAGE_TIMEOUT_MS = 40_000;
const FILE_TIMEOUT_MS = 180_000;

const isRemote = (url?: string) => !!url && /^https:\/\//i.test(url);

export async function makeMessageDurable(
  uid: string,
  chatId: string,
  msg: ChatMessage,
  media: PendingMedia = {}
): Promise<DurableResult> {
  let next: ChatMessage = { ...msg };
  let fileNotStored = false;
  let imageDowngraded = false;

  // --- Gambar ---
  if (msg.imageUrl && !isRemote(msg.imageUrl)) {
    try {
      const blob = media.image ?? (msg.imageUrl.startsWith('data:') ? dataUrlToBlob(msg.imageUrl) : null);
      if (!blob) throw new Error('Sumber gambar tidak tersedia');
      const uploaded = await uploadToStorage(uid, chatId, 'images', blob, msg.imageName || 'gambar.jpg', {
        timeoutMs: IMAGE_TIMEOUT_MS,
        contentType: blob.type || undefined,
      });
      next.imageUrl = uploaded.url;
      next.storagePath = uploaded.storagePath;
    } catch (err) {
      console.info('Unggah gambar gagal; yang disimpan hanya gambar mini:', err);
      imageDowngraded = true;
      next.imageUrl = msg.imageUrl.startsWith('data:')
        ? await createThumbnail(msg.imageUrl).catch(() => undefined)
        : undefined;
    }
  }

  // --- Berkas ---
  const file = msg.fileAttachment;
  if (file && !isRemote(file.url) && media.file) {
    try {
      const uploaded = await uploadToStorage(uid, chatId, 'files', media.file, file.name, {
        timeoutMs: FILE_TIMEOUT_MS,
        contentType: media.file.type || undefined,
      });
      next = { ...next, fileAttachment: { ...file, url: uploaded.url, storagePath: uploaded.storagePath, dataUrl: undefined } };
    } catch (err) {
      console.info('Unggah berkas gagal; teks dokumen tetap disimpan:', err);
      fileNotStored = true;
      next = { ...next, fileAttachment: { ...file, url: undefined, dataUrl: undefined } };
    }
  }

  return { message: next, fileNotStored, imageDowngraded };
}
