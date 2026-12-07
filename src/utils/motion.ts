/**
 * Preferensi gerakan.
 *
 * Perangkat bisa meminta gerakan dikurangi (`prefers-reduced-motion`). Luna menghormatinya dengan mengurangi gerakan
 * BESAR (geser, zoom, latar melayang), tetapi umpan balik kecil seperti pemuat dan gelombang Luna tetap hidup
 * (lihat src/index.css). "Animasi penuh" mengembalikan semuanya, dan disimpan di peramban.
 */
export type MotionPref = 'auto' | 'full';

const KEY = 'luna_motion';

export function getMotionPref(): MotionPref {
  try {
    return localStorage.getItem(KEY) === 'full' ? 'full' : 'auto';
  } catch {
    return 'auto';
  }
}

/** Pasang preferensi ke <html data-motion="full"> (dipakai oleh CSS). */
export function applyMotionPref(pref: MotionPref = getMotionPref()): void {
  if (typeof document === 'undefined') return;
  if (pref === 'full') document.documentElement.setAttribute('data-motion', 'full');
  else document.documentElement.removeAttribute('data-motion');
}

export function setMotionPref(pref: MotionPref): void {
  try {
    if (pref === 'full') localStorage.setItem(KEY, 'full');
    else localStorage.removeItem(KEY);
  } catch {
    // abaikan: pengaturan tetap berlaku selama halaman terbuka
  }
  applyMotionPref(pref);
}

/** Perangkat meminta gerakan dikurangi. */
export function deviceReducesMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}
