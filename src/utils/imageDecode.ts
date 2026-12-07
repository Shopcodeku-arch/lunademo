/**
 * Pembaca gambar yang tahan banting untuk foto dari galeri.
 *
 * Masalah yang diatasi:
 *  - Galeri Android/iOS sering memberi berkas dengan nama tanpa ekstensi, MIME kosong, atau MIME yang keliru.
 *    Karena itu format dikenali dari ISI berkas (byte awal), bukan dari nama atau MIME.
 *  - Foto kamera modern sangat besar (50–200 MP). Dekode penuh bisa gagal atau menghabiskan memori ponsel, jadi
 *    gambar diperkecil SAAT dekode (createImageBitmap) bila ukurannya sudah diketahui dari header.
 *  - Foto HEIC/HEIF (iPhone, sebagian Samsung/Xiaomi) tidak bisa dibuka peramban selain Safari. Bila dekode bawaan
 *    gagal, pengonversi WASM dimuat saat itu juga (tidak membebani muatan awal aplikasi).
 */

export type ImageFormat = 'jpeg' | 'png' | 'gif' | 'webp' | 'bmp' | 'avif' | 'heic' | 'tiff' | 'ico' | 'svg';

export interface ImageInfo {
  format: ImageFormat;
  mime: string;
  /** Ukuran tampilan (sudah mengikuti orientasi EXIF). Kosong bila tidak terbaca dari header. */
  width?: number;
  height?: number;
  /** Orientasi EXIF 1–8, bila ada (JPEG). */
  orientation?: number;
}

const MIME_BY_FORMAT: Record<ImageFormat, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  avif: 'image/avif',
  heic: 'image/heic',
  tiff: 'image/tiff',
  ico: 'image/x-icon',
  svg: 'image/svg+xml',
};

export const FORMAT_LABEL: Record<ImageFormat, string> = {
  jpeg: 'JPEG',
  png: 'PNG',
  gif: 'GIF',
  webp: 'WebP',
  bmp: 'BMP',
  avif: 'AVIF',
  heic: 'HEIC',
  tiff: 'TIFF',
  ico: 'ICO',
  svg: 'SVG',
};

/** Jumlah byte awal yang cukup untuk mengenali format dan membaca ukuran (header EXIF bisa puluhan KB). */
export const SNIFF_BYTES = 1024 * 1024;

/* ------------------------------ Mengenali format ------------------------------ */

function ascii(b: Uint8Array, start: number, length: number): string {
  let out = '';
  for (let i = start; i < start + length && i < b.length; i++) out += String.fromCharCode(b[i]);
  return out;
}

const u16be = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const u32be = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const u16le = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32le = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

/** Orientasi EXIF (1–8) dari segmen APP1; `start` menunjuk ke awal "Exif\0\0". */
function exifOrientation(b: Uint8Array, start: number, end: number): number | undefined {
  const t = start + 6;
  if (t + 8 > end) return undefined;
  const little = b[t] === 0x49 && b[t + 1] === 0x49;
  const big = b[t] === 0x4d && b[t + 1] === 0x4d;
  if (!little && !big) return undefined;
  const r16 = (o: number) => (little ? u16le(b, o) : u16be(b, o));
  const r32 = (o: number) => (little ? u32le(b, o) : u32be(b, o));
  const ifd = t + r32(t + 4);
  if (ifd + 2 > end) return undefined;
  const count = r16(ifd);
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > end) break;
    if (r16(entry) === 0x0112) {
      const v = r16(entry + 8);
      return v >= 1 && v <= 8 ? v : undefined;
    }
  }
  return undefined;
}

function parseJpeg(b: Uint8Array): ImageInfo {
  let width: number | undefined;
  let height: number | undefined;
  let orientation: number | undefined;
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = b[i + 1];
    if (marker === 0xff) {
      i++;
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) break;
    const size = u16be(b, i + 2);
    if (size < 2) break;
    if (marker === 0xe1 && ascii(b, i + 4, 4) === 'Exif' && orientation === undefined) {
      orientation = exifOrientation(b, i + 4, Math.min(b.length, i + 2 + size));
    }
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof && i + 9 <= b.length) {
      height = u16be(b, i + 5);
      width = u16be(b, i + 7);
      break;
    }
    i += 2 + size;
  }
  if (width && height && orientation && orientation >= 5) [width, height] = [height, width];
  return { format: 'jpeg', mime: MIME_BY_FORMAT.jpeg, width, height, orientation };
}

function parseWebp(b: Uint8Array): ImageInfo {
  const info: ImageInfo = { format: 'webp', mime: MIME_BY_FORMAT.webp };
  const chunk = ascii(b, 12, 4);
  try {
    if (chunk === 'VP8X' && b.length >= 30) {
      info.width = 1 + (b[24] | (b[25] << 8) | (b[26] << 16));
      info.height = 1 + (b[27] | (b[28] << 8) | (b[29] << 16));
    } else if (chunk === 'VP8L' && b.length >= 25 && b[20] === 0x2f) {
      info.width = 1 + (((b[22] & 0x3f) << 8) | b[21]);
      info.height = 1 + (((b[24] & 0x0f) << 10) | (b[23] << 2) | ((b[22] & 0xc0) >> 6));
    } else if (chunk === 'VP8 ' && b.length >= 30 && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
      info.width = u16le(b, 26) & 0x3fff;
      info.height = u16le(b, 28) & 0x3fff;
    }
  } catch {
    // ukuran tidak terbaca: tidak masalah, dekode tetap jalan
  }
  return info;
}

const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1']);
const AVIF_BRANDS = new Set(['avif', 'avis']);

/** Kenali format gambar dari byte awalnya. Mengembalikan null bila bukan gambar yang dikenal. */
export function sniffImage(bytes: Uint8Array): ImageInfo | null {
  const b = bytes;
  if (b.length < 4) return null;

  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return parseJpeg(b);

  if (b.length >= 24 && b[0] === 0x89 && ascii(b, 1, 3) === 'PNG') {
    return { format: 'png', mime: MIME_BY_FORMAT.png, width: u32be(b, 16), height: u32be(b, 20) };
  }

  const head6 = ascii(b, 0, 6);
  if (head6 === 'GIF87a' || head6 === 'GIF89a') {
    return { format: 'gif', mime: MIME_BY_FORMAT.gif, width: u16le(b, 6), height: u16le(b, 8) };
  }

  if (b.length >= 16 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return parseWebp(b);

  if (b[0] === 0x42 && b[1] === 0x4d && b.length >= 26) {
    const w = u32le(b, 18) | 0;
    const h = u32le(b, 22) | 0;
    return { format: 'bmp', mime: MIME_BY_FORMAT.bmp, width: Math.abs(w), height: Math.abs(h) };
  }

  if (b.length >= 12 && ascii(b, 4, 4) === 'ftyp') {
    const boxSize = Math.min(u32be(b, 0), b.length);
    const brands = [ascii(b, 8, 4)];
    for (let o = 16; o + 4 <= boxSize; o += 4) brands.push(ascii(b, o, 4));
    if (brands.some((x) => AVIF_BRANDS.has(x))) return { format: 'avif', mime: MIME_BY_FORMAT.avif };
    if (brands.some((x) => HEIC_BRANDS.has(x))) return { format: 'heic', mime: MIME_BY_FORMAT.heic };
    return null;
  }

  if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2a && b[3] === 0) || (b[0] === 0x4d && b[1] === 0x4d && b[2] === 0 && b[3] === 0x2a)) {
    return { format: 'tiff', mime: MIME_BY_FORMAT.tiff };
  }

  if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return { format: 'ico', mime: MIME_BY_FORMAT.ico };

  const text = ascii(b, 0, Math.min(b.length, 1024)).trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)?(<!doctype svg[^>]*>\s*)?<svg[\s>]/i.test(text)) {
    return { format: 'svg', mime: MIME_BY_FORMAT.svg };
  }
  return null;
}

/* ------------------------------ Membaca berkas ------------------------------ */

function readWithFileReader(blob: Blob): Promise<ArrayBuffer> {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error || new Error('FileReader gagal'));
    reader.readAsArrayBuffer(blob);
  });
}

/** Baca `limit` byte pertama sebuah berkas. Melempar galat bila berkas tidak bisa dibuka. */
export async function readHead(blob: Blob, limit = SNIFF_BYTES): Promise<Uint8Array> {
  const slice = blob.slice(0, Math.min(limit, blob.size));
  const buffer = typeof slice.arrayBuffer === 'function' ? await slice.arrayBuffer() : await readWithFileReader(slice);
  return new Uint8Array(buffer);
}

export function readAsDataURL(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Gagal membaca data gambar.'));
    reader.readAsDataURL(blob);
  });
}

/* ---------------------------------- Dekode ---------------------------------- */

export interface DecodedImage {
  /** Sumber yang bisa digambar ke canvas. */
  source: CanvasImageSource;
  /** Ukuran sumber (px), sudah mengikuti orientasi EXIF. */
  width: number;
  height: number;
  /** Panggil setelah selesai menggambar: melepas memori bitmap / URL sementara. */
  release: () => void;
}

/** Ukuran tujuan bila gambar lebih besar dari `maxDimension`; null bila tidak perlu diperkecil atau ukuran tak diketahui. */
function targetSize(info: ImageInfo | null, maxDimension: number): { width: number; height: number } | null {
  if (!info?.width || !info.height) return null;
  const longest = Math.max(info.width, info.height);
  if (longest <= maxDimension) return null;
  const scale = maxDimension / longest;
  return {
    width: Math.max(1, Math.round(info.width * scale)),
    height: Math.max(1, Math.round(info.height * scale)),
  };
}

async function decodeViaBitmap(blob: Blob, info: ImageInfo | null, maxDimension: number): Promise<DecodedImage> {
  if (typeof createImageBitmap !== 'function') throw new Error('createImageBitmap tidak tersedia');
  const target = targetSize(info, maxDimension);
  const variants: Array<ImageBitmapOptions | undefined> = [];
  // Diperkecil saat dekode: hemat memori untuk foto 50–200 MP
  if (target) {
    variants.push({
      imageOrientation: 'from-image',
      resizeWidth: target.width,
      resizeHeight: target.height,
      resizeQuality: 'high',
    } as ImageBitmapOptions);
  }
  variants.push({ imageOrientation: 'from-image' } as ImageBitmapOptions);
  variants.push(undefined);

  let lastError: unknown = new Error('Dekode bitmap gagal');
  for (const options of variants) {
    try {
      const bitmap = options ? await createImageBitmap(blob, options) : await createImageBitmap(blob);
      if (options?.resizeWidth && target) {
        // Pastikan hasilnya benar-benar berukuran tujuan (orientasi tidak tertukar); bila tidak, coba cara berikutnya
        const ratioWanted = target.width / target.height;
        const ratioGot = bitmap.width / bitmap.height;
        if (Math.abs(ratioWanted - ratioGot) / ratioWanted > 0.03) {
          bitmap.close?.();
          lastError = new Error('Ukuran bitmap tidak sesuai');
          continue;
        }
      }
      if (!bitmap.width || !bitmap.height) {
        bitmap.close?.();
        lastError = new Error('Bitmap kosong');
        continue;
      }
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close?.() };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Elemen gambar gagal memuat'));
    image.src = src;
  });
}

async function decodeViaImageElement(blob: Blob): Promise<DecodedImage> {
  let url: string | null = URL.createObjectURL(blob);
  let image: HTMLImageElement;
  try {
    image = await loadImageElement(url);
  } catch (firstError) {
    URL.revokeObjectURL(url);
    url = null;
    // Sebagian peramban gagal memuat URL objek dari berkas galeri; lewat data URL biasanya berhasil
    const dataUrl = await readAsDataURL(blob).catch(() => {
      throw firstError;
    });
    image = await loadImageElement(dataUrl);
  }
  try {
    await image.decode?.();
  } catch {
    // sudah termuat; decode() hanya memastikan piksel siap digambar
  }
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!width || !height) {
    if (url) URL.revokeObjectURL(url);
    throw new Error('Gambar tidak punya ukuran');
  }
  const objectUrl = url;
  return { source: image, width, height, release: () => objectUrl && URL.revokeObjectURL(objectUrl) };
}

/** Dekode bertahap: bitmap (diperkecil saat dekode) → elemen <img>. Melempar galat bila semuanya gagal. */
export async function decodeImage(blob: Blob, info: ImageInfo | null, maxDimension: number): Promise<DecodedImage> {
  const problems: string[] = [];
  const attempts: Array<[string, () => Promise<DecodedImage>]> = [
    ['bitmap', () => decodeViaBitmap(blob, info, maxDimension)],
    ['img', () => decodeViaImageElement(blob)],
  ];
  for (const [name, run] of attempts) {
    try {
      return await run();
    } catch (err: any) {
      problems.push(`${name}: ${err?.message || err}`);
    }
  }
  throw new Error(problems.join(' | '));
}

/** Ubah HEIC/HEIF menjadi JPEG dengan pengonversi WASM (dimuat saat dibutuhkan, ±3 MB). */
export async function convertHeicToJpeg(blob: Blob): Promise<Blob> {
  const { heicTo } = await import('heic-to/csp');
  return heicTo({ blob, type: 'image/jpeg', quality: 0.92 });
}
