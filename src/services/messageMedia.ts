import type { ChatMessage } from '../types';
import { uploadToStorage } from './firebase';
import { compressImageToBudget, createThumbnail, dataUrlToBlob } from '../utils/imageOptimizer';
import { cloudSafeFileUrl, cloudSafeImageUrl } from './cloudMessage';

/**
 * Mengubah lampiran sebuah pesan menjadi versi yang tahan lama:
 * 1) Utamakan Firebase Storage (users/{uid}/chats/{chatId}/{images|files}/...).
 * 2) Bila Storage tidak tersedia / ditolak aturan / timeout, simpan otomatis langsung di database Firestore
 *    (gambar dikompres tajam <= 650 KB base64; berkas <= 480 KB disimpan sebagai data URL, dokumen teks disimpan utuh).
 */
export interface PendingMedia {
  /** Gambar yang dikirim (sudah dioptimalkan). */
  image?: Blob;
  /** Berkas asli yang dilampirkan. */
  file?: File;
}

export interface DurableResult {
  message: ChatMessage;
  /** Berkas gagal diunggah ke Storage dan tidak muat di dokumen Firestore. */
  fileNotStored: boolean;
  /** Gambar disimpan sebagai versi terkompresi di database Firestore (bukan Storage). */
  imageInDatabase: boolean;
  /** Berkas disimpan langsung di database Firestore (bukan Storage). */
  fileInDatabase: boolean;
  /** Gambar gagal disimpan penuh (hanya gambar mini). */
  imageDowngraded: boolean;
}

const IMAGE_TIMEOUT_MS = 20_000;
const FILE_TIMEOUT_MS = 45_000;
const MAX_FIRESTORE_IMAGE_CHARS = 680_000;
const MAX_FIRESTORE_FILE_BYTES = 480_000;

const isRemote = (url?: string) => !!url && /^https:\/\//i.test(url);

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Gagal membaca berkas')));
    reader.onerror = () => reject(reader.error || new Error('Gagal membaca berkas'));
    reader.readAsDataURL(blob);
  });
}

export async function makeMessageDurable(
  uid: string,
  chatId: string,
  msg: ChatMessage,
  media: PendingMedia = {}
): Promise<DurableResult> {
  let next: ChatMessage = { ...msg };
  let fileNotStored = false;
  let imageDowngraded = false;
  let imageInDatabase = false;
  let fileInDatabase = false;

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
      next.storageMode = 'storage';
    } catch (err) {
      console.info('Storage gambar tidak tersedia; menyimpan gambar langsung ke Firestore:', err);
      const source = msg.imageUrl.startsWith('data:') ? msg.imageUrl : media.image;
      if (source) {
        const compressed = await compressImageToBudget(source, MAX_FIRESTORE_IMAGE_CHARS).catch(() => null);
        const safeCompressed = cloudSafeImageUrl(compressed || undefined);
        if (safeCompressed) {
          next.imageUrl = safeCompressed;
          next.storageMode = 'firestore';
          imageInDatabase = true;
        } else if (msg.imageUrl.startsWith('data:')) {
          const thumb = await createThumbnail(msg.imageUrl).catch(() => undefined);
          const safeThumb = cloudSafeImageUrl(thumb);
          next.imageUrl = safeThumb;
          next.storageMode = safeThumb ? 'firestore' : undefined;
          imageDowngraded = true;
        } else {
          imageDowngraded = true;
          next.imageUrl = undefined;
        }
      }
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
      next = {
        ...next,
        fileAttachment: {
          ...file,
          url: uploaded.url,
          storagePath: uploaded.storagePath,
          storageMode: 'storage',
          dataUrl: undefined,
        },
      };
    } catch (err) {
      console.info('Storage berkas tidak tersedia; menyimpan cadangan ke Firestore:', err);
      if (media.file.size <= MAX_FIRESTORE_FILE_BYTES) {
        try {
          const dataUrl = await readBlobAsDataUrl(media.file);
          const safeDataUrl = dataUrl.length <= MAX_FIRESTORE_IMAGE_CHARS ? cloudSafeFileUrl(dataUrl) : undefined;
          if (safeDataUrl) {
            next = {
              ...next,
              fileAttachment: {
                ...file,
                url: safeDataUrl,
                dataUrl: safeDataUrl,
                storageMode: 'firestore',
              },
            };
            fileInDatabase = true;
          } else {
            throw new Error('Jenis berkas disimpan sebagai teks atau melewati batas dokumen');
          }
        } catch {
          if (file.text) {
            next = { ...next, fileAttachment: { ...file, url: undefined, dataUrl: undefined, storageMode: 'firestore' } };
            fileInDatabase = true;
          } else {
            fileNotStored = true;
            next = { ...next, fileAttachment: { ...file, url: undefined, dataUrl: undefined } };
          }
        }
      } else if (file.text) {
        next = { ...next, fileAttachment: { ...file, url: undefined, dataUrl: undefined, storageMode: 'firestore' } };
        fileInDatabase = true;
      } else {
        fileNotStored = true;
        next = { ...next, fileAttachment: { ...file, url: undefined, dataUrl: undefined } };
      }
    }
  }

  return { message: next, fileNotStored, imageInDatabase, fileInDatabase, imageDowngraded };
}
