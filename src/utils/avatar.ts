/**
 * Helper foto profil & warna avatar Lumi AI:
 * - Memvalidasi URL foto (hanya https/http atau raster base64 aman <= 200KB, menolak svg/javascript).
 * - Memotong tengah (center-crop) & mengecilkan foto unggahan menjadi 256×256 WebP/JPEG ringan.
 */

export interface AvatarSwatch {
  id: string;
  label: string;
  hex: string;
  ring: string;
}

export const AVATAR_SWATCHES: AvatarSwatch[] = [
  { id: 'obsidian', label: 'Obsidian Perak', hex: '#1c202b', ring: '#9ca3af' },
  { id: 'graphite', label: 'Grafit Gelap', hex: '#333844', ring: '#d1d5db' },
  { id: 'indigo', label: 'Indigo Malam', hex: '#312e81', ring: '#a5b4fc' },
  { id: 'abyss', label: 'Biru Samudra', hex: '#155e75', ring: '#67e8f9' },
  { id: 'emerald', label: 'Zamrud Senja', hex: '#065f46', ring: '#6ee7b7' },
  { id: 'plum', label: 'Plum Kosmik', hex: '#581c4c', ring: '#f0abfc' },
];

export const MAX_AVATAR_UPLOAD_BYTES = 12 * 1024 * 1024;
export const MAX_AVATAR_DATA_URL_LEN = 220_000;
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

/** Kembalikan URL foto yang aman dipakai di <img> dan disimpan di profil, atau undefined bila tidak aman. */
export function safeAvatarPhotoURL(raw?: string | null): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.length <= MAX_AVATAR_DATA_URL_LEN && SAFE_DATA_IMAGE_RE.test(trimmed)) {
    return trimmed;
  }
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
  } catch {
    return undefined;
  }
  return undefined;
}

/** Cek apakah URL foto merupakan foto unggahan lokal (data URL base64). */
export function isCustomDataAvatar(raw?: string | null): boolean {
  return typeof raw === 'string' && SAFE_DATA_IMAGE_RE.test(raw.trim());
}

/** Kembalikan warna hex yang aman dan selaras dengan tema obsidian Lumi. */
export function safeAvatarColor(color?: string): string {
  const fallback = AVATAR_SWATCHES[0].hex;
  if (!color || typeof color !== 'string') return fallback;
  const trimmed = color.trim();
  const m = trimmed.match(/^#([0-9a-f]{6})$/i);
  if (!m) return fallback;
  const r = parseInt(m[1].slice(0, 2), 16) / 255;
  const g = parseInt(m[1].slice(2, 4), 16) / 255;
  const b = parseInt(m[1].slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return trimmed;
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  const s = max === 0 ? 0 : d / max;
  // Selaraskan warna lama kuning/oranye yang mencolok ke obsidian perak
  if (s > 0.25 && h >= 20 && h <= 75) return AVATAR_SWATCHES[0].hex;
  return trimmed;
}

/** Buat gradasi radial halus untuk avatar inisial agar tampak berdimensi, bukan lingkaran datar. */
export function avatarGradientStyle(color?: string): { background: string } {
  const base = safeAvatarColor(color);
  return {
    background: `radial-gradient(circle at 30% 24%, color-mix(in srgb, ${base} 68%, #ffffff 32%) 0%, ${base} 56%, #05060a 100%)`,
  };
}

/**
 * Baca berkas gambar dari pengguna, potong kotak tengah (1:1), lalu kecilkan menjadi 256×256 WebP/JPEG
 * agar tajam di seluruh ukuran avatar sekaligus ringan disimpan di database.
 */
export async function processAvatarFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|gif)$/i.test(file.name)) {
    throw new Error('Pilih berkas gambar (JPG, PNG, atau WebP).');
  }
  if (file.size > MAX_AVATAR_UPLOAD_BYTES) {
    throw new Error('Ukuran foto maksimal 12 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gambar tidak dapat dibaca. Coba foto lain.'));
      el.src = objectUrl;
    });

    const sw = img.naturalWidth || img.width;
    const sh = img.naturalHeight || img.height;
    if (!sw || !sh) throw new Error('Dimensi foto tidak valid.');

    const side = Math.min(sw, sh);
    const sx = Math.round((sw - side) / 2);
    const sy = Math.round((sh - side) / 2);

    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Browser tidak mendukung pemrosesan gambar.');

    ctx.fillStyle = '#05060a';
    ctx.fillRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

    // Coba WebP lebih dulu (jauh lebih ringan), turun ke JPEG bila perlu
    let out = canvas.toDataURL('image/webp', 0.86);
    if (!out.startsWith('data:image/webp;') || out.length > MAX_AVATAR_DATA_URL_LEN) {
      out = canvas.toDataURL('image/jpeg', 0.84);
    }
    if (out.length > MAX_AVATAR_DATA_URL_LEN) {
      out = canvas.toDataURL('image/jpeg', 0.68);
    }
    if (out.length > MAX_AVATAR_DATA_URL_LEN || !SAFE_DATA_IMAGE_RE.test(out)) {
      throw new Error('Ukuran foto setelah dikompres masih terlalu besar. Pilih foto lain.');
    }
    return out;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
