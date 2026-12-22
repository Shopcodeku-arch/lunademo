/**
 * Pengoptimal gambar di sisi klien untuk Luna (AI vision) dan penyimpanan.
 *
 * - Gambar diperkecil (maks 1600 px) dan dikompres supaya aman dikirim ke server
 *   (batas body Vercel 4,5 MB) dan tetap cukup tajam untuk dibaca AI (teks pada tangkapan layar tetap terbaca).
 * - Format dikenali dari ISI berkas, bukan dari nama/MIME (foto galeri sering bernama tanpa ekstensi atau ber-MIME kosong).
 * - Foto HEIC/HEIF dikonversi otomatis bila peramban tidak bisa membukanya.
 * - Format asli dipertahankan bila memungkinkan: gambar kecil tidak disentuh sama sekali,
 *   PNG yang masih kecil tetap PNG, sisanya menjadi JPEG berlatar putih.
 * - Bila gambar tidak bisa didekode tetapi formatnya dipahami AI dan ukurannya cukup kecil, gambar dikirim apa adanya
 *   (cadangan, seperti versi awal aplikasi).
 * - Nama berkas selalu memakai ekstensi yang sesuai isi gambar.
 */

import {
  FORMAT_LABEL,
  SNIFF_BYTES,
  convertHeicToJpeg,
  decodeImage,
  readAsDataURL,
  readHead,
  sniffImage,
  type DecodedImage,
  type ImageInfo,
} from './imageDecode';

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
  /** Dipanggil saat tahap yang lama dimulai (mis. konversi HEIC) agar antarmuka bisa menampilkannya. */
  onStatus?: (message: string) => void;
}

/** Galat baca gambar dengan pesan yang sudah ramah pengguna. */
export class ImageReadError extends Error {
  code: 'unreadable' | 'empty' | 'unsupported' | 'heic' | 'decode';
  constructor(code: ImageReadError['code'], message: string) {
    super(message);
    this.name = 'ImageReadError';
    this.code = code;
  }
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

const MSG_UNREADABLE =
  'Foto tidak bisa dibuka dari perangkat. Bila fotonya ada di Google Foto/iCloud, unduh dulu ke perangkat, lalu pilih lagi.';
const MSG_DECODE = 'Gambar ini tidak dapat diproses. Coba simpan ulang sebagai JPG atau PNG, lalu lampirkan lagi.';
const MSG_HEIC =
  'Foto HEIC ini tidak dapat diproses. Simpan ulang sebagai JPG (iPhone: Pengaturan > Kamera > Format > Paling Kompatibel) lalu coba lagi.';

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

function outputName(baseName: string, mime: string): string {
  return `${baseName}.${MIME_EXT[mime] || 'jpg'}`;
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob mengembalikan kosong'))), type, quality);
    } catch (err) {
      reject(err);
    }
  });
}

/** Ekspor canvas: toBlob (hemat memori); bila gagal, toDataURL. */
async function exportCanvas(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<{ blob: Blob; dataUrl: string }> {
  try {
    const blob = await canvasToBlob(canvas, type, quality);
    return { blob, dataUrl: await readAsDataURL(blob) };
  } catch {
    const dataUrl = canvas.toDataURL(type, quality);
    return { blob: dataUrlToBlob(dataUrl), dataUrl };
  }
}

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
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

  const input: Blob = typeof source === 'string' ? dataUrlToBlob(source) : source;
  const declaredMime = (input.type || '').toLowerCase();

  if (input.size === 0) throw new ImageReadError('empty', 'Berkas gambar kosong (0 byte). Pilih foto lain.');

  // 1. Kenali isi berkas (sekaligus memastikan berkasnya bisa dibuka)
  let info: ImageInfo | null;
  try {
    info = sniffImage(await readHead(input, SNIFF_BYTES));
  } catch (err) {
    console.warn('[Luna] Berkas gambar tidak bisa dibuka:', { name: rawName, type: declaredMime, size: input.size, err });
    throw new ImageReadError('unreadable', MSG_UNREADABLE);
  }

  const mime = info?.mime || (declaredMime.startsWith('image/') ? declaredMime : '');
  // Beri MIME yang benar pada salinan "tampilan" berkas (tanpa menyalin datanya)
  const typed = mime && mime !== declaredMime ? input.slice(0, input.size, mime) : input;
  const isHeic = info?.format === 'heic' || /\.(heic|heif)$/i.test(rawName) || /image\/hei[cf]/.test(declaredMime);

  if (info && ['tiff', 'ico'].includes(info.format)) {
    throw new ImageReadError('unsupported', `Format ${FORMAT_LABEL[info.format]} belum didukung. Gunakan JPG, PNG, WebP, atau HEIC.`);
  }

  const rawChars = Math.ceil(input.size * 1.37);
  const asIs = async (): Promise<OptimizedImageResult> => {
    const dataUrl = typeof source === 'string' ? source : await readAsDataURL(typed);
    const finalMime = info?.mime || mime;
    return {
      dataUrl,
      blob: typed,
      name: outputName(baseName, finalMime),
      mime: finalMime,
      width: info?.width ?? 0,
      height: info?.height ?? 0,
      size: input.size,
    };
  };

  // 2. Jalur cepat: formatnya sudah didukung AI, ukurannya sudah kecil, tidak perlu diproses ulang.
  if (
    info &&
    SUPPORTED_MIME.has(info.mime) &&
    info.width &&
    info.height &&
    Math.max(info.width, info.height) <= maxDimension &&
    (info.orientation ?? 1) === 1 &&
    rawChars <= Math.min(maxChars, 700_000)
  ) {
    return asIs();
  }

  // 3. Dekode (bertahap). HEIC yang tidak bisa dibuka peramban dikonversi lebih dulu.
  let decoded: DecodedImage | null = null;
  const problems: string[] = [];
  try {
    decoded = await decodeImage(typed, info, maxDimension);
  } catch (err) {
    problems.push(describeError(err));
  }

  if (!decoded && isHeic) {
    try {
      options.onStatus?.('Mengonversi foto HEIC...');
      const jpeg = await convertHeicToJpeg(typed);
      const jpegInfo = sniffImage(await readHead(jpeg, SNIFF_BYTES));
      decoded = await decodeImage(jpeg, jpegInfo, maxDimension);
    } catch (err) {
      problems.push(`heic: ${describeError(err)}`);
    }
  }

  if (!decoded) {
    // Cadangan seperti versi awal: format yang dipahami AI dan cukup kecil dikirim apa adanya
    if (info && SUPPORTED_MIME.has(info.mime) && rawChars <= maxChars) {
      console.warn('[Luna] Gambar dikirim apa adanya karena dekode gagal:', problems);
      return asIs();
    }
    console.warn('[Luna] Gagal membaca gambar:', { name: rawName, type: declaredMime, size: input.size, info, problems });
    if (isHeic) throw new ImageReadError('heic', MSG_HEIC);
    if (info && !SUPPORTED_MIME.has(info.mime) && !['avif', 'svg', 'bmp'].includes(info.format)) {
      throw new ImageReadError('unsupported', `Format ${FORMAT_LABEL[info.format]} belum didukung. Gunakan JPG, PNG, WebP, atau HEIC.`);
    }
    throw new ImageReadError('decode', MSG_DECODE);
  }

  // 4. Gambar ulang ke canvas dengan ukuran dan kualitas yang aman
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new ImageReadError('decode', 'Peramban tidak mendukung pemrosesan gambar.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const srcW = decoded.width;
    const srcH = decoded.height;
    let scale = Math.min(1, maxDimension / Math.max(srcW, srcH));
    let quality = startQuality;
    // PNG yang masih kecil dipertahankan sebagai PNG (tulisan pada tangkapan layar tetap tajam)
    let tryPng = info?.format === 'png';
    let result: { blob: Blob; dataUrl: string; mime: string; width: number; height: number } | null = null;

    for (let attempt = 0; attempt < 6; attempt++) {
      const width = Math.max(1, Math.round(srcW * scale));
      const height = Math.max(1, Math.round(srcH * scale));
      canvas.width = width;
      canvas.height = height;

      if (tryPng) {
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(decoded.source, 0, 0, width, height);
        const png = await exportCanvas(canvas, 'image/png');
        if (png.dataUrl.length <= Math.min(maxChars, 900_000)) {
          result = { ...png, mime: 'image/png', width, height };
          break;
        }
        tryPng = false;
      }

      // JPEG tidak mengenal transparansi: latar putih supaya tidak menjadi hitam
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(decoded.source, 0, 0, width, height);
      const jpeg = await exportCanvas(canvas, 'image/jpeg', quality);
      result = { ...jpeg, mime: 'image/jpeg', width, height };
      if (jpeg.dataUrl.length <= maxChars) break;

      quality = Math.max(0.5, quality - 0.12);
      scale *= 0.85;
    }

    if (!result) throw new ImageReadError('decode', MSG_DECODE);
    return {
      dataUrl: result.dataUrl,
      blob: result.blob,
      name: outputName(baseName, result.mime),
      mime: result.mime,
      width: result.width,
      height: result.height,
      size: result.blob.size,
    };
  } finally {
    decoded.release();
  }
}

/**
 * Gambar mini (JPEG) untuk cadangan lokal. Dipakai bila gambar asli tidak bisa diunggah ke Storage:
 * localStorage hanya ±5 MB, jadi gambar penuh tidak boleh disimpan di sana.
 */
export async function createThumbnail(dataUrl: string, maxDimension = 480, quality = 0.7): Promise<string> {
  const blob = dataUrlToBlob(dataUrl);
  const info = sniffImage(await readHead(blob, SNIFF_BYTES));
  const decoded = await decodeImage(blob, info, maxDimension).catch(() => {
    throw new ImageReadError('decode', MSG_DECODE);
  });
  try {
    const scale = Math.min(1, maxDimension / Math.max(decoded.width, decoded.height));
    const width = Math.max(1, Math.round(decoded.width * scale));
    const height = Math.max(1, Math.round(decoded.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Peramban tidak mendukung pemrosesan gambar.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(decoded.source, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    decoded.release();
  }
}

/**
 * Kompres gambar se-tajam mungkin agar muat di dokumen Firestore (< maxChars karakter base64).
 * Dipakai otomatis sebagai cadangan saat unggahan ke Firebase Storage gagal/dibatasi.
 */
export async function compressImageToBudget(source: File | Blob | string, maxChars = 680_000): Promise<string> {
  if (typeof source === 'string' && source.startsWith('data:image/') && source.length <= maxChars) {
    return source;
  }
  const res = await optimizeImage(source, {
    maxDimension: 1280,
    quality: 0.82,
    maxDataUrlChars: maxChars,
  });
  if (res.dataUrl.length <= maxChars) return res.dataUrl;
  const fallback = typeof source === 'string' ? source : res.dataUrl;
  return createThumbnail(fallback, 900, 0.72);
}
