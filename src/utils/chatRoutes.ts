/**
 * Alamat layar obrolan.
 *
 *   /              beranda (obrolan kosong)
 *   /new           obrolan baru
 *   /chat/{id}     obrolan tersimpan; setiap obrolan punya ID sendiri
 *   /c/{id}        singkatan yang dialihkan ke /chat/{id}
 *
 * Murni TypeScript (tanpa DOM/React) supaya bisa diuji di Node.
 */

export const NEW_CHAT_PATH = '/new';

/** ID obrolan buatan Luna: "chat_<waktu>_<acak>"; ID bawaan Firestore (20 huruf/angka) juga lolos. */
const CHAT_ID_RE = /^[A-Za-z0-9_-]{3,100}$/;

export type ChatRoute =
  /** Obrolan tersimpan dengan ID yang sahih. `alias` = ditulis lewat /c/{id} (alamat dirapikan ke /chat/{id}). */
  | { kind: 'chat'; id: string; alias: boolean }
  /** /chat/… dengan ID yang bentuknya mustahil (huruf aneh, terlalu panjang): pasti bukan obrolan milik siapa pun. */
  | { kind: 'invalid-chat' }
  /** /new atau /chat tanpa ID. */
  | { kind: 'new' }
  /** Beranda: "/" atau alamat lain yang tidak dikenal (layar obrolan kosong). */
  | { kind: 'home' };

function safeDecode(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

/** Baca alamat (pathname yang sudah dinormalkan: tanpa garis miring ganda/akhiran) menjadi rute obrolan. */
export function parseChatRoute(pathname: string): ChatRoute {
  const parts = pathname.split('/').filter(Boolean);
  if (parts.length === 0) return { kind: 'home' };

  const head = parts[0].toLowerCase();
  if (head === 'new' && parts.length === 1) return { kind: 'new' };

  if (head === 'chat' || head === 'c') {
    if (parts.length === 1) return { kind: 'new' };
    if (parts.length > 2) return { kind: 'invalid-chat' };
    const id = safeDecode(parts[1]);
    if (!id || !CHAT_ID_RE.test(id)) return { kind: 'invalid-chat' };
    return { kind: 'chat', id, alias: head === 'c' };
  }
  return { kind: 'home' };
}

/** Alamat tetap sebuah obrolan. */
export function chatPath(id: string): string {
  return `/chat/${encodeURIComponent(id)}`;
}

/** Alamat lengkap (untuk disalin), berdasarkan origin saat ini. */
export function chatUrl(id: string, origin: string): string {
  return `${origin.replace(/\/+$/, '')}${chatPath(id)}`;
}

/** Pesan peringatan saat alamat obrolan tidak ditemukan. */
export const MISSING_CHAT_MESSAGE = 'Chat dengan ID tersebut tidak ada atau sudah terhapus.';
