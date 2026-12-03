import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  getDocs,
  query,
  orderBy,
  getDocFromServer,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import {
  getStorage,
  ref as storageRef,
  uploadBytesResumable,
  getDownloadURL,
  deleteObject,
  listAll,
} from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';
import type { UserProfile, ChatSession, ChatSummary, ChatMessage, ChatFileAttachment } from '../types';
import { DEFAULT_MODEL, normalizeModel } from '../models';

// Berkas konfigurasi boleh memuat `firestoreDatabaseId` (database Firestore bernama), boleh juga tidak.
const config = firebaseConfig as typeof firebaseConfig & { firestoreDatabaseId?: string };

// 1. Initialize Firebase App (Singleton)
//
// Domain login kustom: popup Google menampilkan "authDomain". Bila situs dibuka dari
// domain Gimoy Studio, pakai login.gimoystudio.my.id (halaman /__/auth/* diteruskan ke
// Firebase lewat rewrite di vercel.json). Di domain lain (localhost, *.vercel.app) tetap
// memakai domain bawaan Firebase supaya login tidak rusak.
const CUSTOM_AUTH_DOMAIN = 'login.gimoystudio.my.id';
const CUSTOM_AUTH_ROOT = 'gimoystudio.my.id';

function resolveAuthDomain(): string {
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === CUSTOM_AUTH_ROOT || host.endsWith(`.${CUSTOM_AUTH_ROOT}`)) {
      return CUSTOM_AUTH_DOMAIN;
    }
  }
  return config.authDomain;
}

export const app =
  getApps().length === 0 ? initializeApp({ ...config, authDomain: resolveAuthDomain() }) : getApp();

// 2. Auth Instance & Google Provider
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account',
});

// 3. Firestore Instance with configured database ID
export const db = config.firestoreDatabaseId ? getFirestore(app, config.firestoreDatabaseId) : getFirestore(app);

// 4. Firebase Storage Instance
export const storage = getStorage(app, config.storageBucket ? `gs://${config.storageBucket}` : undefined);

// 5. Standard Firestore Error Handler
export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

/** Galat Firestore yang membawa kode asli Firebase (permission-denied, unavailable, ...). */
export class FirestoreOpError extends Error {
  code: string;
  operationType: OperationType;
  path: string | null;
  constructor(message: string, code: string, operationType: OperationType, path: string | null) {
    super(message);
    this.name = 'FirestoreOpError';
    this.code = code;
    this.operationType = operationType;
    this.path = path;
  }
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new FirestoreOpError(JSON.stringify(errInfo), String((error as any)?.code || ''), operationType, path);
}

/** Pesan galat Firebase yang ramah untuk ditampilkan ke pengguna. */
export function friendlyFirebaseError(error: unknown): string {
  const code = String((error as any)?.code || '');
  const msg = error instanceof Error ? error.message : String(error);
  if (code.includes('permission-denied') || /permission-denied|insufficient permissions/i.test(msg)) {
    return 'Firebase menolak akses. Pastikan Anda sudah masuk dan aturan Firestore/Storage sudah dipublikasikan.';
  }
  if (code.includes('unauthenticated')) return 'Sesi login berakhir. Silakan masuk lagi.';
  if (code.includes('unavailable') || code.includes('network') || /offline|network/i.test(msg)) {
    return 'Tidak ada koneksi ke server. Periksa internet lalu coba lagi.';
  }
  if (code.includes('resource-exhausted')) return 'Kuota Firebase sedang habis. Coba lagi nanti.';
  return 'Terjadi kendala pada server. Coba lagi sebentar lagi.';
}

// 5. Validate Firestore Connection on boot
export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firebase client offline, falling back to local cache.');
      return false;
    }
    console.warn('Firestore test connection notice:', error);
    return true;
  }
}
testFirestoreConnection().catch(() => {});

// 6. Firebase Google Authentication Service
export async function signInWithGoogle(): Promise<UserProfile> {
  const result = await signInWithPopup(auth, googleProvider);
  const fbUser = result.user;

  const rawUsername =
    fbUser.email?.split('@')[0] ||
    fbUser.displayName?.toLowerCase().replace(/\s+/g, '_') ||
    `user_${fbUser.uid.substring(0, 6)}`;
  const cleanUsername = rawUsername.toLowerCase().replace(/[^a-z0-9_.-]/g, '');

  const userProfile: UserProfile = {
    uid: fbUser.uid,
    username: cleanUsername,
    email: fbUser.email || undefined,
    displayName: fbUser.displayName || cleanUsername,
    photoURL: fbUser.photoURL || undefined,
    avatarColor: '#8b5cf6',
    createdAt: Date.now(),
    lastLoginAt: Date.now(),
    systemPrompt: '',
  };

  // Sync to Firestore
  try {
    await saveFirebaseUser(userProfile);
  } catch (err) {
    console.warn('Could not save user to Firestore immediately:', err);
  }

  return userProfile;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export function subscribeAuth(callback: (user: FirebaseUser | null) => void) {
  return onAuthStateChanged(auth, callback);
}

// 7. Firestore User Profile Operations
export async function saveFirebaseUser(user: UserProfile): Promise<void> {
  if (!user.uid) return;
  const path = `users/${user.uid}`;
  try {
    const userRef = doc(db, 'users', user.uid);
    const existingSnap = await getDoc(userRef).catch(() => null);

    if (existingSnap && existingSnap.exists()) {
      const existing = existingSnap.data();
      await updateDoc(userRef, {
        lastLoginAt: Date.now(),
        displayName: user.displayName || existing.displayName,
        photoURL: user.photoURL || existing.photoURL,
        email: user.email || existing.email || '',
      });
    } else {
      await setDoc(userRef, {
        id: user.uid,
        username: user.username,
        displayName: user.displayName,
        email: user.email || '',
        photoURL: user.photoURL || '',
        avatarColor: user.avatarColor || '#8b5cf6',
        createdAt: user.createdAt || Date.now(),
        lastLoginAt: Date.now(),
        systemPrompt: user.systemPrompt || '',
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function getFirebaseUser(uid: string): Promise<UserProfile | null> {
  try {
    const userRef = doc(db, 'users', uid);
    const snap = await getDoc(userRef);
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      uid,
      username: data.username || uid,
      displayName: data.displayName || 'Pengguna Google',
      email: data.email || undefined,
      photoURL: data.photoURL || undefined,
      avatarColor: data.avatarColor || '#8b5cf6',
      createdAt: data.createdAt || Date.now(),
      lastLoginAt: data.lastLoginAt || Date.now(),
      systemPrompt: data.systemPrompt || undefined,
    };
  } catch (error) {
    console.error('Error fetching Firestore user:', error);
    return null;
  }
}

/** Simpan perubahan profil dari Pengaturan (nama, warna avatar, instruksi Luna). Dokumen dibuat bila belum ada. */
export async function updateFirebaseProfile(
  uid: string,
  updates: { displayName?: string; avatarColor?: string; systemPrompt?: string }
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await setDoc(doc(db, 'users', uid), stripUndefined(updates), { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// 8. Firestore Chats Operations

/** Daftar obrolan. Melempar galat bila gagal (pemanggil memakai cadangan lokal), bukan diam-diam mengembalikan daftar kosong. */
export async function listFirebaseChats(uid: string): Promise<ChatSummary[]> {
  const chatsCol = collection(db, 'users', uid, 'chats');
  const snap = await getDocs(query(chatsCol, orderBy('updatedAt', 'desc')));

  return snap.docs.map((docSnap) => {
    const data = docSnap.data();
    return {
      id: docSnap.id,
      username: data.username || uid,
      title: data.title || 'Percakapan Baru',
      model: normalizeModel(data.model),
      pinned: !!data.pinned,
      createdAt: data.createdAt || Date.now(),
      updatedAt: data.updatedAt || Date.now(),
    };
  });
}

export async function createFirebaseChat(uid: string, title: string, model: string = DEFAULT_MODEL): Promise<ChatSession> {
  const chatId = `chat_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const now = Date.now();
  const path = `users/${uid}/chats/${chatId}`;

  const newChatData = {
    id: chatId,
    userId: uid,
    username: uid,
    title,
    model: normalizeModel(model),
    pinned: false,
    createdAt: now,
    updatedAt: now,
  };

  try {
    await setDoc(doc(db, 'users', uid, 'chats', chatId), newChatData);
    return { ...newChatData, messages: [] };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

/* ---------------------------- Penyimpanan berkas ---------------------------- */

export interface UploadedFile {
  url: string;
  storagePath: string;
}

function safeFileName(name: string, fallback: string): string {
  const cleaned = (name || '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .slice(-80);
  return cleaned || fallback;
}

/**
 * Unggah gambar / berkas obrolan ke Firebase Storage di users/{uid}/chats/{chatId}/{images|files}/.
 * Melempar galat bila gagal atau melewati batas waktu (unggahan dibatalkan, tidak menggantung di latar belakang).
 */
export async function uploadToStorage(
  uid: string,
  chatId: string,
  kind: 'images' | 'files',
  data: Blob,
  fileName: string,
  options: { timeoutMs: number; contentType?: string }
): Promise<UploadedFile> {
  const storagePath = `users/${uid}/chats/${chatId}/${kind}/${Date.now()}_${safeFileName(
    fileName,
    kind === 'images' ? 'gambar.jpg' : 'berkas'
  )}`;
  const fileRef = storageRef(storage, storagePath);
  const task = uploadBytesResumable(fileRef, data, {
    contentType: options.contentType || data.type || undefined,
  });
  const timer = setTimeout(() => task.cancel(), options.timeoutMs);
  try {
    await new Promise<void>((resolve, reject) => {
      task.on('state_changed', undefined, reject, () => resolve());
    });
    return { url: await getDownloadURL(fileRef), storagePath };
  } finally {
    clearTimeout(timer);
  }
}

function isStorageNotFound(error: unknown): boolean {
  return String((error as any)?.code || '').includes('object-not-found');
}

/** Hapus satu berkas di Storage. Tidak melempar galat (berkas yang sudah tidak ada dianggap berhasil). */
export async function deleteFirebaseImage(storagePath: string): Promise<boolean> {
  if (!storagePath) return true;
  try {
    await deleteObject(storageRef(storage, storagePath));
    return true;
  } catch (error) {
    if (isStorageNotFound(error)) return true;
    console.warn('Penghapusan berkas Storage gagal:', storagePath, error);
    return false;
  }
}

/** Hapus seluruh isi sebuah folder di Storage (rekursif). Dipakai untuk menyapu sisa berkas obrolan. */
async function deleteStorageFolder(prefix: string, depth = 0): Promise<void> {
  if (depth > 4) return;
  try {
    const listing = await listAll(storageRef(storage, prefix));
    await Promise.all([
      ...listing.items.map((item) => deleteFirebaseImage(item.fullPath)),
      ...listing.prefixes.map((folder) => deleteStorageFolder(folder.fullPath, depth + 1)),
    ]);
  } catch (error) {
    // Aturan Storage bisa saja tidak mengizinkan list; berkas yang tercatat di pesan sudah dihapus terpisah.
    console.info('Penyapuan folder Storage dilewati:', prefix, error);
  }
}

/* ------------------------------- Pesan obrolan ------------------------------- */

const MAX_CLOUD_DATA_URL_CHARS = 120_000; // gambar mini yang boleh disimpan langsung di dokumen
const MAX_CLOUD_DOC_BYTES = 950_000; // batas dokumen Firestore 1 MiB
const MAX_CLOUD_DOC_TEXT = 40_000;

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) return value.map(stripUndefined) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) out[k] = stripUndefined(v);
    }
    return out as T;
  }
  return value;
}

/** URL yang aman disimpan: https, jalur /api/ milik server sendiri, atau gambar mini. Tidak pernah blob: atau data URL besar. */
function cloudSafeUrl(url?: string): string | undefined {
  if (!url) return undefined;
  if (/^https:\/\//i.test(url) || url.startsWith('/api/')) return url;
  if (/^data:image\//i.test(url) && url.length <= MAX_CLOUD_DATA_URL_CHARS) return url;
  return undefined;
}

function fileToCloud(file: ChatFileAttachment): Record<string, unknown> {
  return stripUndefined({
    name: file.name,
    size: file.size || 0,
    type: file.type,
    url: cloudSafeUrl(file.url) ?? cloudSafeUrl(file.dataUrl),
    storagePath: file.storagePath,
    text: file.text ? file.text.slice(0, MAX_CLOUD_DOC_TEXT) : undefined,
    truncated: file.truncated || undefined,
    pages: file.pages,
    note: file.note,
  });
}

function byteLength(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

/** Bentuk dokumen pesan untuk Firestore: tanpa undefined, tanpa blob:/data URL besar, dan muat di batas 1 MiB. */
export function messageToCloudDoc(uid: string, chatId: string, m: ChatMessage): Record<string, unknown> {
  const data: Record<string, any> = {
    id: m.id,
    chatId,
    userId: uid,
    role: m.role,
    content: m.content ?? '',
    model: m.model || null,
    createdAt: m.createdAt || Date.now(),
  };
  const image = cloudSafeUrl(m.imageUrl);
  if (image) data.imageUrl = image;
  if (m.storagePath) data.storagePath = m.storagePath;
  if (m.imageName) data.imageName = m.imageName;
  if (m.tiktokData) data.tiktokData = m.tiktokData;
  if (m.fileAttachment) data.fileAttachment = fileToCloud(m.fileAttachment);

  const clean = stripUndefined(data);
  if (byteLength(clean) > MAX_CLOUD_DOC_BYTES && clean.fileAttachment?.text) {
    clean.fileAttachment.text = String(clean.fileAttachment.text).slice(0, 120_000);
    clean.fileAttachment.truncated = true;
  }
  if (byteLength(clean) > MAX_CLOUD_DOC_BYTES && clean.fileAttachment?.text) {
    delete clean.fileAttachment.text;
  }
  if (byteLength(clean) > MAX_CLOUD_DOC_BYTES) {
    clean.content = String(clean.content).slice(0, 300_000);
  }
  return clean;
}

/** Simpan (atau perbarui) satu pesan. ID pesan dipakai sebagai ID dokumen, jadi menyimpan ulang tidak membuat duplikat. */
export async function saveFirebaseMessage(uid: string, chatId: string, message: ChatMessage): Promise<void> {
  const path = `users/${uid}/chats/${chatId}/messages/${message.id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'chats', chatId, 'messages', message.id), messageToCloudDoc(uid, chatId, message));
    await updateDoc(doc(db, 'users', uid, 'chats', chatId), { updatedAt: Date.now() }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/** Muat satu obrolan beserta pesannya. null = obrolan tidak ada; galat jaringan/izin dilempar (pemanggil memakai cache lokal). */
export async function getFirebaseChat(uid: string, chatId: string): Promise<ChatSession | null> {
  const chatSnap = await getDoc(doc(db, 'users', uid, 'chats', chatId));
  if (!chatSnap.exists()) return null;
  const chatData = chatSnap.data();

  const messagesCol = collection(db, 'users', uid, 'chats', chatId, 'messages');
  const msgSnap = await getDocs(query(messagesCol, orderBy('createdAt', 'asc')));

  const messages: ChatMessage[] = msgSnap.docs.map((mDoc) => {
    const m = mDoc.data();
    return {
      id: mDoc.id,
      role: m.role || 'user',
      content: m.content || '',
      createdAt: m.createdAt || Date.now(),
      model: m.model || undefined,
      imageUrl: m.imageUrl || undefined,
      storagePath: m.storagePath || undefined,
      imageName: m.imageName || undefined,
      tiktokData: m.tiktokData || undefined,
      fileAttachment: m.fileAttachment || undefined,
    };
  });

  return {
    id: chatId,
    username: chatData.username || uid,
    title: chatData.title || 'Percakapan',
    model: normalizeModel(chatData.model),
    pinned: !!chatData.pinned,
    createdAt: chatData.createdAt || Date.now(),
    updatedAt: chatData.updatedAt || Date.now(),
    messages,
  };
}

export async function updateFirebaseChat(
  uid: string,
  chatId: string,
  updates: { title?: string; pinned?: boolean; model?: string }
): Promise<void> {
  const path = `users/${uid}/chats/${chatId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'chats', chatId), {
      ...stripUndefined(updates),
      updatedAt: Date.now(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/* ------------------------------ Penghapusan ------------------------------ */

async function commitDeletes(refs: DocumentReference[]): Promise<void> {
  const PER_BATCH = 450; // batas Firestore 500 operasi per batch
  for (let i = 0; i < refs.length; i += PER_BATCH) {
    const batch = writeBatch(db);
    refs.slice(i, i + PER_BATCH).forEach((ref) => batch.delete(ref));
    await batch.commit();
  }
}

/**
 * Hapus satu obrolan sampai tuntas dari database:
 * semua pesan (Firestore tidak menghapus subkoleksi otomatis), dokumen obrolannya, lalu berkas gambar/dokumen di Storage.
 * Melempar galat bila penghapusan di Firestore gagal, supaya pemanggil tidak mengira sudah terhapus. Karena Firestore
 * dihapus lebih dulu, obrolan yang ditolak tetap utuh (gambarnya tidak lebih dulu hilang).
 */
export async function deleteFirebaseChat(uid: string, chatId: string): Promise<void> {
  const path = `users/${uid}/chats/${chatId}`;
  let storagePaths: string[] = [];
  try {
    const messagesCol = collection(db, 'users', uid, 'chats', chatId, 'messages');
    const msgSnap = await getDocs(messagesCol);

    // Catat lebih dulu jalur berkas di Storage, sebab setelah pesan terhapus jalurnya tidak bisa dibaca lagi
    const found = new Set<string>();
    msgSnap.docs.forEach((d) => {
      const m = d.data();
      if (typeof m.storagePath === 'string' && m.storagePath) found.add(m.storagePath);
      const filePath = m.fileAttachment?.storagePath;
      if (typeof filePath === 'string' && filePath) found.add(filePath);
    });
    storagePaths = Array.from(found);

    // 1. Semua pesan, lalu dokumen obrolan (urutan ini mencegah pesan yatim tanpa obrolan)
    await commitDeletes(msgSnap.docs.map((d) => d.ref));
    await deleteDoc(doc(db, 'users', uid, 'chats', chatId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }

  // 2. Berkas di Storage (upaya terbaik: kegagalan di sini tidak membatalkan penghapusan data obrolan)
  await Promise.all(storagePaths.map((p) => deleteFirebaseImage(p)));
  await deleteStorageFolder(`users/${uid}/chats/${chatId}`);
}

/** Hapus satu pesan beserta berkas Storage miliknya (dipakai saat "Buat ulang" menghapus jawaban lama). */
export async function deleteFirebaseMessage(uid: string, chatId: string, messageId: string): Promise<void> {
  const path = `users/${uid}/chats/${chatId}/messages/${messageId}`;
  let storagePaths: string[] = [];
  try {
    const ref = doc(db, 'users', uid, 'chats', chatId, 'messages', messageId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const m = snap.data();
      storagePaths = Array.from(
        new Set([m.storagePath, m.fileAttachment?.storagePath].filter((p): p is string => typeof p === 'string' && !!p)),
      );
    }
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  // Berkas di Storage dihapus setelah dokumennya (upaya terbaik)
  await Promise.all(storagePaths.map((p) => deleteFirebaseImage(p)));
}

export interface BulkDeleteResult {
  deleted: string[];
  failed: Array<{ id: string; error: unknown }>;
}

/** Hapus semua obrolan milik pengguna. Setiap obrolan diproses terpisah; yang gagal dilaporkan, tidak menghentikan sisanya. */
export async function deleteAllFirebaseChats(uid: string): Promise<BulkDeleteResult> {
  const chatSnap = await getDocs(collection(db, 'users', uid, 'chats'));
  const ids = chatSnap.docs.map((d) => d.id);
  const result: BulkDeleteResult = { deleted: [], failed: [] };

  const CONCURRENCY = 3;
  let cursor = 0;
  const worker = async () => {
    while (cursor < ids.length) {
      const id = ids[cursor++];
      try {
        await deleteFirebaseChat(uid, id);
        result.deleted.push(id);
      } catch (error) {
        result.failed.push({ id, error });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, ids.length) }, worker));
  return result;
}
