/**
 * Instruksi tambahan pengguna (Pengaturan → Persona AI).
 * Versi lama aplikasi menyimpan teks bawaan ini ke profil setiap pengguna, sehingga ikut terkirim ke AI
 * sebagai "instruksi tambahan" yang menggandakan identitas Luna. Teks bawaan tersebut dianggap kosong.
 */
const LEGACY_DEFAULTS = new Set([
  'Identitas Utama: Nama Anda adalah Luna. Anda adalah asisten kecerdasan buatan cerdas yang dibuat dan dikembangkan oleh Gimoy Studio.',
  'Anda adalah Luna, asisten AI cerdas yang dibuat oleh Gimoy Studio. Selalu jawab dengan ramah, terstruktur, dan informatif.',
]);

export function cleanCustomPrompt(value?: string | null): string {
  const v = (value ?? '').trim();
  return LEGACY_DEFAULTS.has(v) ? '' : v;
}
