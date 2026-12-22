import type { ChatMessage, ChatSession, ChatSummary, UserProfile } from '../types';
import { DEFAULT_MODEL, normalizeModel } from '../models';
import {
  listFirebaseChats,
  createFirebaseChat,
  getFirebaseChat,
  updateFirebaseChat,
  deleteFirebaseChat,
  deleteAllFirebaseChats,
  deleteFirebaseMessage,
  saveFirebaseMessage,
  updateFirebaseProfile,
} from './firebase';
import { deleteAllSharesForOwner, deleteSharesForChat } from './shareChat';

/* --------------------------------------------------------------------------
 * Cache lokal (localStorage)
 *
 * Firestore adalah sumber data utama untuk pengguna Google; localStorage hanya cadangan cepat / saat offline.
 * Kuota localStorage kecil (±5 MB), jadi pesan dibersihkan dulu: tidak ada blob:, tidak ada data URL besar,
 * dan teks dokumen dipotong.
 * -------------------------------------------------------------------------- */

const CACHE_PREFIX = 'luna_chats_';
const LOCAL_TEXT_CAP = 150_000;
const LOCAL_DATA_URL_CAP = 720_000;

function cacheKey(user: UserProfile): string {
  return (user.uid || user.username).trim().toLowerCase();
}

function readCache(key: string): Record<string, ChatSession> {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${key}`);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

/**
 * Tulis cache. Bila kuota penuh dan cache ini hanya salinan dari cloud (`evictable`), isi pesan obrolan
 * yang paling lama dikosongkan lebih dulu (akan dimuat ulang dari Firestore saat dibuka).
 */
function writeCache(key: string, chats: Record<string, ChatSession>, evictable: boolean): void {
  const storageKey = `${CACHE_PREFIX}${key}`;
  const attempt = () => localStorage.setItem(storageKey, JSON.stringify(chats));
  try {
    attempt();
    return;
  } catch {
    // lanjut ke pembersihan
  }
  if (evictable) {
    const oldestFirst = Object.values(chats).sort((a, b) => a.updatedAt - b.updatedAt);
    for (const chat of oldestFirst) {
      if (chat.messages.length === 0) continue;
      chat.messages = [];
      try {
        attempt();
        return;
      } catch {
        // coba obrolan berikutnya
      }
    }
  }
  console.warn('Penyimpanan peramban penuh: cache obrolan tidak dapat diperbarui.');
}

function localSafeUrl(url?: string): string | undefined {
  if (!url || url.startsWith('blob:')) return undefined;
  if (url.startsWith('data:') && url.length > LOCAL_DATA_URL_CAP) return undefined;
  return url;
}

function sanitizeMessageForCache(m: ChatMessage): ChatMessage {
  const out: ChatMessage = { ...m, isStreaming: false, isProcessingTool: false, imageUrl: localSafeUrl(m.imageUrl) };
  delete out.steps; // langkah proses hanya hidup selama sesi
  if (m.fileAttachment) {
    const f = m.fileAttachment;
    const cut = !!f.text && f.text.length > LOCAL_TEXT_CAP;
    out.fileAttachment = {
      ...f,
      url: localSafeUrl(f.url),
      dataUrl: localSafeUrl(f.dataUrl),
      text: f.text ? f.text.slice(0, LOCAL_TEXT_CAP) : undefined,
      truncated: f.truncated || cut || undefined,
    };
  }
  return out;
}

function summariesFromCache(chats: Record<string, ChatSession>): ChatSummary[] {
  return Object.values(chats)
    .map(({ id, username, title, model, pinned, createdAt, updatedAt, locked, lockReason, lockedAt }) => ({
      id,
      username,
      title,
      model: normalizeModel(model),
      pinned,
      createdAt,
      updatedAt,
      ...(locked ? { locked, lockReason, lockedAt } : {}),
    }))
    .sort((a, b) => {
      if (a.pinned && !b.pinned) return -1;
      if (!a.pinned && b.pinned) return 1;
      return b.updatedAt - a.updatedAt;
    });
}

/** Judul otomatis dari pesan pertama: teks yang diketik, kalau kosong nama berkas/gambar yang dilampirkan. */
function titleFromMessage(m: ChatMessage): string {
  const typed = (m.content || '').trim().split('\n')[0].trim();
  const fallback = m.fileAttachment?.name || m.imageName || '';
  return (typed || fallback).substring(0, 38);
}

/** Cadangan server (data/database.json) hanya untuk data lama yang berbasis username, bukan akun Google. */
async function serverDelete(url: string): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    await fetch(url, { method: 'DELETE', signal: controller.signal });
  } catch {
    // server cadangan bersifat opsional
  } finally {
    clearTimeout(timer);
  }
}

export function createDefaultUser(username: string, displayName?: string, email?: string): UserProfile {
  const clean = username.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '');
  const avatarColor = '#1c202b';
  const namePart = displayName?.trim() || clean.split('@')[0] || clean;
  return {
    username: clean,
    email: email || (clean.includes('@') ? clean : undefined),
    displayName: namePart,
    avatarColor,
    createdAt: Date.now(),
    lastLoginAt: Date.now(),
    systemPrompt: '',
  };
}

export interface DeleteOutcome {
  /** Tautan publik (bagikan) yang tidak berhasil dihapus; obrolannya sendiri sudah terhapus. */
  sharesFailed: boolean;
}

export interface ClearOutcome extends DeleteOutcome {
  deleted: number;
}

export const StorageService = {
  // Cek apakah server API online
  async checkBackend(): Promise<boolean> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2500);
      const res = await fetch('/api/health', { signal: controller.signal });
      clearTimeout(timeoutId);
      return res.ok;
    } catch {
      return false;
    }
  },

  /** Simpan perubahan profil (nama, foto profil, warna avatar, instruksi Lumi) ke Firestore agar tidak hilang saat dimuat ulang. */
  async updateProfile(user: UserProfile, updates: Partial<UserProfile>): Promise<UserProfile> {
    const updated: UserProfile = { ...user, ...updates, username: user.username, uid: user.uid };
    if (user.uid) {
      await updateFirebaseProfile(user.uid, {
        displayName: updated.displayName,
        ...(Object.prototype.hasOwnProperty.call(updates, 'photoURL')
          ? { photoURL: updated.photoURL || '' }
          : {}),
        avatarColor: updated.avatarColor,
        systemPrompt: updated.systemPrompt ?? '',
      });
    }
    return updated;
  },

  // Daftar obrolan: Firestore, dan bila gagal (offline) memakai cache lokal
  async listChats(user: UserProfile): Promise<ChatSummary[]> {
    const key = cacheKey(user);

    if (user.uid) {
      try {
        const remote = await listFirebaseChats(user.uid);
        const cache = readCache(key);
        const remoteIds = new Set(remote.map((c) => c.id));
        for (const id of Object.keys(cache)) {
          if (!remoteIds.has(id)) delete cache[id]; // sudah dihapus dari perangkat lain
        }
        for (const c of remote) {
          const cached = cache[c.id];
          if (cached) {
            cached.title = c.title;
            cached.pinned = c.pinned;
            cached.model = c.model;
            cached.updatedAt = c.updatedAt;
            cached.locked = c.locked;
            cached.lockReason = c.lockReason;
            cached.lockedAt = c.lockedAt;
          } else {
            cache[c.id] = { ...c, messages: [] };
          }
        }
        writeCache(key, cache, true);
        return remote;
      } catch (err) {
        console.warn('Firestore listChats gagal, memakai cache lokal:', err);
      }
    }

    return summariesFromCache(readCache(key));
  },

  /**
   * Buka satu obrolan. Mengembalikan `null` HANYA bila obrolan itu memang tidak ada (tidak pernah ada atau sudah dihapus).
   * Bila Firestore tidak bisa dihubungi dan tidak ada salinan lokal, melempar galat: tanpa itu, koneksi yang putus sesaat
   * akan terbaca sebagai "chat sudah terhapus" dan pengguna keliru dilempar ke /new.
   */
  async getChat(chatId: string, user: UserProfile): Promise<ChatSession | null> {
    const key = cacheKey(user);

    if (user.uid) {
      try {
        const remote = await getFirebaseChat(user.uid, chatId);
        const cache = readCache(key);
        if (remote) {
          cache[chatId] = { ...remote, messages: remote.messages.map(sanitizeMessageForCache) };
          writeCache(key, cache, true);
          return remote;
        }
        // Tidak ada di cloud (dihapus dari perangkat lain): buang salinan lokalnya juga
        if (cache[chatId]) {
          delete cache[chatId];
          writeCache(key, cache, true);
        }
        return null;
      } catch (err) {
        console.warn('Firestore getChat gagal, memakai cache lokal:', err);
        const cached = readCache(key)[chatId];
        // Salinan tanpa pesan = isinya sudah dikosongkan untuk menghemat kuota, bukan obrolan kosong sungguhan
        if (cached && cached.messages.length > 0) return cached;
        throw err;
      }
    }

    return readCache(key)[chatId] || null;
  },

  /** Buat obrolan baru. Untuk akun Google, melempar galat bila Firestore gagal (tidak membuat obrolan "hantu" yang hanya ada di perangkat). */
  async createChat(user: UserProfile, title?: string, model: string = DEFAULT_MODEL): Promise<ChatSession> {
    const key = cacheKey(user);
    const chatTitle = title?.trim() || 'Percakapan Baru';
    const normalizedModel = normalizeModel(model);

    if (user.uid) {
      const chat = await createFirebaseChat(user.uid, chatTitle, normalizedModel);
      const cache = readCache(key);
      cache[chat.id] = chat;
      writeCache(key, cache, true);
      return chat;
    }

    const id = `chat_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = Date.now();
    const chat: ChatSession = {
      id,
      username: key,
      title: chatTitle,
      model: normalizedModel,
      pinned: false,
      createdAt: now,
      updatedAt: now,
      messages: [],
    };
    const cache = readCache(key);
    cache[id] = chat;
    writeCache(key, cache, false);
    return chat;
  },

  async updateChat(
    chatId: string,
    user: UserProfile,
    updates: Partial<Pick<ChatSession, 'title' | 'pinned' | 'model' | 'locked' | 'lockReason' | 'lockedAt'>>
  ): Promise<void> {
    const key = cacheKey(user);
    const next = updates.model ? { ...updates, model: normalizeModel(updates.model) } : updates;

    const cache = readCache(key);
    if (cache[chatId]) {
      cache[chatId] = { ...cache[chatId], ...next, updatedAt: Date.now() };
      writeCache(key, cache, !!user.uid);
    }

    if (user.uid) await updateFirebaseChat(user.uid, chatId, next);
  },

  /**
   * Hapus satu obrolan dari database: pesan, berkas di Storage, dokumen obrolan, dan tautan publiknya.
   * Melempar galat bila obrolan gagal dihapus dari Firestore (cache lokal dibiarkan agar tidak ada data yang hilang diam-diam).
   */
  async deleteChat(chatId: string, user: UserProfile): Promise<DeleteOutcome> {
    const key = cacheKey(user);
    let sharesFailed = false;

    if (user.uid) {
      // Tautan publik dihapus lebih dulu supaya salinan obrolan tidak tetap bisa dibaca orang lain
      await deleteSharesForChat(user.uid, chatId).catch((err) => {
        console.warn('Tautan publik obrolan tidak dapat dihapus:', err);
        sharesFailed = true;
      });
      await deleteFirebaseChat(user.uid, chatId);
    } else {
      await serverDelete(`/api/chats/${encodeURIComponent(chatId)}?username=${encodeURIComponent(key)}`);
    }

    const cache = readCache(key);
    if (cache[chatId]) {
      delete cache[chatId];
      writeCache(key, cache, !!user.uid);
    }
    return { sharesFailed };
  },

  /** Hapus semua obrolan milik pengguna dari database. Melempar galat bila ada obrolan yang gagal dihapus. */
  async clearChats(user: UserProfile): Promise<ClearOutcome> {
    const key = cacheKey(user);

    if (!user.uid) {
      const count = Object.keys(readCache(key)).length;
      await serverDelete(`/api/chats?username=${encodeURIComponent(key)}`);
      writeCache(key, {}, false);
      return { deleted: count, sharesFailed: false };
    }

    const bulk = await deleteAllFirebaseChats(user.uid);

    const cache = readCache(key);
    for (const id of bulk.deleted) delete cache[id];
    writeCache(key, cache, true);

    let sharesFailed = false;
    if (bulk.failed.length === 0) {
      await deleteAllSharesForOwner(user.uid).catch((err) => {
        console.warn('Tautan publik tidak dapat dihapus:', err);
        sharesFailed = true;
      });
    }

    if (bulk.failed.length > 0) {
      throw Object.assign(
        new Error(`${bulk.failed.length} dari ${bulk.deleted.length + bulk.failed.length} obrolan gagal dihapus dari server.`),
        { code: String((bulk.failed[0].error as any)?.code || ''), partial: true }
      );
    }
    return { deleted: bulk.deleted.length, sharesFailed };
  },

  /** Hapus satu pesan (mis. jawaban lama saat "Buat ulang"). */
  async deleteMessage(chatId: string, user: UserProfile, messageId: string): Promise<void> {
    const key = cacheKey(user);
    const cache = readCache(key);
    if (cache[chatId]) {
      cache[chatId].messages = cache[chatId].messages.filter((m) => m.id !== messageId);
      writeCache(key, cache, !!user.uid);
    }
    if (user.uid) await deleteFirebaseMessage(user.uid, chatId, messageId);
  },

  /** Lepas cache obrolan di perangkat ini (dipanggil saat keluar akun agar riwayat tidak tertinggal di peramban). */
  clearLocalCache(user: UserProfile): void {
    try {
      localStorage.removeItem(`${CACHE_PREFIX}${cacheKey(user)}`);
    } catch {
      // abaikan
    }
  },

  /**
   * Simpan satu pesan (cache lokal + Firestore). ID pesan menjadi ID dokumen, jadi menyimpan ulang pesan yang sama
   * memperbarui, bukan menggandakan. Melempar galat bila Firestore gagal (cache lokal tetap tersimpan).
   */
  async saveMessage(chatId: string, user: UserProfile, message: ChatMessage): Promise<void> {
    if (message.isStreaming) return;
    const key = cacheKey(user);

    const cache = readCache(key);
    const chat = cache[chatId];
    let newTitle: string | null = null;
    if (chat) {
      const clean = sanitizeMessageForCache(message);
      const idx = chat.messages.findIndex((m) => m.id === message.id);
      if (idx >= 0) chat.messages[idx] = clean;
      else chat.messages.push(clean);
      chat.updatedAt = Date.now();
      if (chat.title === 'Percakapan Baru' && message.role === 'user') {
        const title = titleFromMessage(message);
        if (title) {
          chat.title = title;
          newTitle = title;
        }
      }
      writeCache(key, cache, !!user.uid);
    }

    if (user.uid) {
      await saveFirebaseMessage(user.uid, chatId, message);
      if (newTitle) updateFirebaseChat(user.uid, chatId, { title: newTitle }).catch(() => {});
    }
  },
};
