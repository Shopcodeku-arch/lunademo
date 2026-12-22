import type { StepItem } from './utils/processSteps';

/** Berkas yang dilampirkan ke pesan (dokumen, arsip, video hasil unduhan, dsb.). */
export interface ChatFileAttachment {
  name: string;
  size: number;
  type?: string;
  /** Tautan untuk mengunduh: URL penyimpanan cloud, atau blob:/data: selama sesi berjalan. */
  url?: string;
  /** Data URL kecil (hasil alat seperti hapus latar belakang). Tidak dipakai untuk berkas unggahan. */
  dataUrl?: string;
  /** Lokasi berkas di Firebase Storage (dipakai saat menghapus obrolan). */
  storagePath?: string;
  /** Teks hasil bacaan dokumen yang diteruskan ke AI. */
  text?: string;
  /** Teks dipotong karena dokumen terlalu panjang. */
  truncated?: boolean;
  /** Jumlah halaman / slide / lembar yang terbaca. */
  pages?: number;
  /** Catatan singkat hasil pembacaan (mis. "PDF pindaian tanpa teks"). */
  note?: string;
  /** Lokasi penyimpanan permanen berkas ('storage' = Firebase Storage, 'firestore' = tersimpan langsung di database). */
  storageMode?: 'storage' | 'firestore';
}

export interface TikTokData {
  id: string;
  author: {
    username: string;
    nickname: string;
    avatar?: string;
    verified?: boolean;
    signature?: string;
  };
  description?: string;
  cover?: string;
  stats?: {
    likes?: number;
    comments?: number;
    views?: number;
    shares?: number;
    saves?: number;
  };
  hashtags?: Array<{ hashtagName: string }>;
  downloadUrl: string;
}

/** Jenis pesan khusus yang tampil sebagai catatan di tengah obrolan (bukan gelembung percakapan biasa). */
export type SystemNoteKind = 'model-switch' | 'locked';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: number;
  model?: string;
  isStreaming?: boolean;
  /** Pesan sistem khusus: pergantian model ('model-switch') atau penguncian percakapan ('locked'). Tidak dikirim ke AI. */
  kind?: SystemNoteKind;
  /** Pada 'model-switch': model sebelum dan sesudah. Pada 'locked': kategori penguncian ada di lockCategory. */
  fromModel?: ModelVariant;
  toModel?: ModelVariant;
  lockCategory?: 'jailbreak' | 'seksual' | 'berbahaya';
  /** Catatan berpikir ringkas Lumi (ditampilkan abu-abu kecil dan bisa dilipat). */
  thinking?: string;
  /** Lama Lumi berpikir, dalam milidetik. */
  thinkingMs?: number;
  /** Langkah proses selama Lumi bekerja ("Langkah 1 dari 5 …"). Hanya hidup selama sesi; tidak disimpan ke database. */
  steps?: StepItem[];
  /** Lumi menyarankan pindah ke model ini karena pertanyaannya di luar keahlian model aktif. */
  suggestModel?: ModelVariant;
  /** Jawaban sempat terpotong oleh server dan disambung otomatis sebanyak ini. */
  continuedParts?: number;
  imageUrl?: string;
  storagePath?: string;
  imageName?: string;
  /** Lokasi penyimpanan permanen gambar ('storage' = Firebase Storage, 'firestore' = tersimpan langsung di database). */
  storageMode?: 'storage' | 'firestore';
  tiktokData?: TikTokData;
  fileAttachment?: ChatFileAttachment;
  isProcessingTool?: boolean;
  processingToolType?: 'tiktok' | 'removebg';
  /** Pesan galat sementara (gagal menghubungi AI / alat). Tidak disimpan ke database dan tidak ikut dikirim ke AI. */
  isError?: boolean;
}

/** Penguncian per percakapan (bukan per akun): percakapan yang melanggar kebijakan tidak bisa dilanjutkan. */
export interface ChatLockState {
  locked?: boolean;
  lockReason?: 'jailbreak' | 'seksual' | 'berbahaya';
  lockedAt?: number;
}

export interface ChatSession extends ChatLockState {
  id: string;
  username: string;
  title: string;
  model: string;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
}

export interface ChatSummary extends ChatLockState {
  id: string;
  username: string;
  title: string;
  model: string;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface UserProfile {
  uid?: string;
  username: string;
  email?: string;
  displayName: string;
  photoURL?: string;
  avatarColor: string;
  hasPin?: boolean;
  createdAt: number;
  lastLoginAt: number;
  systemPrompt?: string;
}

/** Tiga model Luna. Nilai lama ('standard', 'pro') dinormalkan lewat normalizeModel() di src/models.ts. */
export type ModelVariant = 'pengetahuan' | 'teman' | 'coder';

export interface AttachedImage {
  dataUrl: string;
  name: string;
  size?: number;
  storagePath?: string;
  file?: File;
}

/** Berkas yang sedang dilampirkan di kolom pesan (belum terkirim). */
export interface AttachedFile extends ChatFileAttachment {
  /** Berkas asli, dipakai untuk mengunggah ke penyimpanan cloud setelah terkirim. */
  file?: File;
}

export interface SendOptions {
  image?: AttachedImage;
  fileAttachment?: AttachedFile;
}
