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

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: number;
  model?: string;
  isStreaming?: boolean;
  imageUrl?: string;
  storagePath?: string;
  imageName?: string;
  tiktokData?: TikTokData;
  fileAttachment?: ChatFileAttachment;
  isProcessingTool?: boolean;
  processingToolType?: 'tiktok' | 'removebg';
  /** Pesan galat sementara (gagal menghubungi AI / alat). Tidak disimpan ke database dan tidak ikut dikirim ke AI. */
  isError?: boolean;
}

export interface ChatSession {
  id: string;
  username: string;
  title: string;
  model: string;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
}

export interface ChatSummary {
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
