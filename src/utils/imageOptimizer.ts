/**
 * Pengoptimal gambar di sisi klien untuk Luna (AI vision) dan penyimpanan.
 *
 * - Gambar diperkecil (maks 1600 px) dan dikompres supaya aman dikirim ke server
 *   (batas body Vercel 4,5 MB) dan tetap cukup tajam untuk dibaca AI (teks pada tangkapan layar tetap terbaca).
 * - Format asli dipertahankan bila memungkinkan: gambar kecil tidak disentuh sama sekali,
 *   PNG yang masih kecil tetap PNG, sisanya menjadi JPEG berlatar putih.
 * - Nama berkas selalu memakai ekstensi yang sesuai isi gambar (dulu PNG bisa berakhir bernama .jpg).
 */

export interface OptimizedImageResult {
  dataUrl: string;
  blob?: Blob;
  name: string;
  /** MIME isi gambar yang sebenarnya: image/jpeg, image/png, image/webp, atau image/gif. */
  mime: string;
  width: number;
  height: number;
  size: number;
}

export interface OptimizeOptions {
  /** Sisi terpanjang maksimum (px). Default 1600. */
  maxDimension?: number;
  /** Kualitas JPEG awal 0–1. Default 0.85. */
  quality?: number;
  fileName?: string;
  /** Batas panjang data URL hasil. Default MAX_IMAGE_DATA_URL_CHARS. */
  maxDataUrlChars?: number;
}

/**
 * Batas panjang satu data URL gambar yang dikirim ke AI.
 * Server menerima total 3,8 juta karakter gambar per permintaan (dua gambar @ 1,9 juta), di bawah batas 4,5 MB Vercel.
 */
export const MAX_IMAGE_DATA_URL_CHARS = 1_900_000;

const SUPPORTED_MIME = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

const DECODE_ERROR = 'Gambar ini tidak dapat dibaca. Coba format JPG, PNG, atau WebP.';

export function mimeFromDataUrl(dataUrl: string): string {
  const m = /^data:([^;,]+)[;,]/i.exec(dataUrl);
  return m ? m[1].toLowerCase() : '';
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',');
  const meta = dataUrl.slice(0, comma);
  const mime = mimeFromDataUrl(dataUrl) || 'application/octet-stream';
  const body = dataUrl.slice(comma + 1);
  if (!/;base64/i.test(meta)) return new Blob([decodeURIComponent(body)], { type: mime });
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Gagal membaca data gambar.'));
    reader.readAsDataURL(blob);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    if (/^https?:/i.test(src)) image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(DECODE_ERROR));
    image.src = src;
  });
}

function outputName(baseName: string, mime: string): string {
  return `${baseName}.${MIME_EXT[mime] || 'jpg'}`;
}

/** Ubah gambar apa pun (File, Blob, atau data URL) menjadi data URL yang ringan dan aman dikirim. */
export async function optimizeImage(
  source: File | Blob | string,
  options: OptimizeOptions = {}
): Promise<OptimizedImageResult> {
  const maxDimension = options.maxDimension ?? 1600;
  const startQuality = options.quality ?? 0.85;
  const maxChars = options.maxDataUrlChars ?? MAX_IMAGE_DATA_URL_CHARS;
  const rawName = options.fileName || (source instanceof File ? source.name : '') || 'gambar';
  const baseName = rawName.replace(/\.[^./\\]+$/, '') || 'gambar';

  const sourceMime = typeof source === 'string' ? mimeFromDataUrl(source) : (source.type || '').toLowerCase();

  let objectUrl: string | null = null;
  let src: string;
  if (typeof source === 'string') {
    src = source;
  } else {
    objectUrl = URL.createObjectURL(source);
    src = objectUrl;
  }

  try {
    const img = await loadImage(src);
    const width0 = img.naturalWidth || img.width;
    const height0 = img.naturalHeight || img.height;
    if (!width0 || !height0) throw new Error(DECODE_ERROR);

    // Jalur cepat: formatnya sudah didukung AI, ukurannya sudah kecil, tidak perlu diproses ulang.
    const rawChars = typeof source === 'string' ? source.length : Math.ceil(source.size * 1.37);
    if (
      SUPPORTED_MIME.has(sourceMime) &&
      Math.max(width0, height0) <= maxDimension &&
      rawChars <= Math.min(maxChars, 700_000)
    ) {
      const dataUrl = typeof source === 'string' ? source : await readAsDataUrl(source);
      return {
        dataUrl,
        blob: typeof source === 'string' ? dataUrlToBlob(dataUrl) : source,
        name: outputName(baseName, sourceMime),
        mime: sourceMime,
        width: width0,
        height: height0,
        size: typeof source === 'string' ? Math.round(source.length * 0.75) : source.size,
      };
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Peramban tidak mendukung pemrosesan gambar.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    let scale = Math.min(1, maxDimension / Math.max(width0, height0));
    let quality = startQuality;
    // PNG yang masih kecil dipertahankan sebagai PNG (tulisan pada tangkapan layar tetap tajam)
    let tryPng = sourceMime === 'image/png';
    let result = { dataUrl: '', mime: 'image/jpeg', width: 1, height: 1 };

    for (let attempt = 0; attempt < 6; attempt++) {
      const width = Math.max(1, Math.round(width0 * scale));
      const height = Math.max(1, Math.round(height0 * scale));
      canvas.width = width;
      canvas.height = height;

      if (tryPng) {
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const png = canvas.toDataURL('image/png');
        if (png.length <= Math.min(maxChars, 900_000)) {
          result = { dataUrl: png, mime: 'image/png', width, height };
          break;
        }
        tryPng = false;
      }

      // JPEG tidak mengenal transparansi: latar putih supaya tidak menjadi hitam
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      const jpeg = canvas.toDataURL('image/jpeg', quality);
      result = { dataUrl: jpeg, mime: 'image/jpeg', width, height };
      if (jpeg.length <= maxChars) break;

      quality = Math.max(0.5, quality - 0.12);
      scale *= 0.85;
    }

    const blob = dataUrlToBlob(result.dataUrl);
    return {
      dataUrl: result.dataUrl,
      blob,
      name: outputName(baseName, result.mime),
      mime: result.mime,
      width: result.width,
      height: result.height,
      size: blob.size,
    };
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Gambar mini (JPEG) untuk cadangan lokal. Dipakai bila gambar asli tidak bisa diunggah ke Storage:
 * localStorage hanya ±5 MB, jadi gambar penuh tidak boleh disimpan di sana.
 */
export async function createThumbnail(dataUrl: string, maxDimension = 480, quality = 0.7): Promise<string> {
  const img = await loadImage(dataUrl);
  const w0 = img.naturalWidth || img.width;
  const h0 = img.naturalHeight || img.height;
  if (!w0 || !h0) throw new Error(DECODE_ERROR);
  const scale = Math.min(1, maxDimension / Math.max(w0, h0));
  const width = Math.max(1, Math.round(w0 * scale));
  const height = Math.max(1, Math.round(h0 * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Peramban tidak mendukung pemrosesan gambar.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}
