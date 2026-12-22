import type { ModelVariant } from './types';

/** Identitas model aktif Lumi yang dipakai di seluruh UI dan prompt sistem. */
export const LUMI_MODEL_VERSION = 'lumi-soul 1.1';

/**
 * Tiga mode Lumi. Satu-satunya tempat yang mendefinisikan nama, deskripsi, gaya, dan suhu (kreativitas) jawaban.
 * Prompt sistem tiap mode disusun di src/services/lunaPrompt.ts.
 */
export interface ModelDef {
  id: ModelVariant;
  /** Nama lengkap, mis. "Luna Pengetahuan". */
  name: string;
  /** Label pendek untuk tombol. */
  short: string;
  badge: string;
  description: string;
  /** Suhu sampling: rendah = presisi, tinggi = luwes. */
  temperature: number;
  /** Teks bantuan di kolom pesan. */
  placeholder: string;
  /** Satu-satunya bidang yang dikuasai model ini (dipakai di pesan pergantian model dan prompt). */
  domain: string;
  /** Contoh hal di luar bidang model ini, untuk saran pindah model. */
  outside: string;
  /** Dua usulan pertanyaan di layar awal. */
  suggestions: Array<{ title: string; subtitle: string; prompt: string }>;
}

export const MODELS: ModelDef[] = [
  {
    id: 'pengetahuan',
    name: 'Lumi Pengetahuan',
    short: 'Pengetahuan',
    badge: 'Belajar & Riset',
    description: 'Pendamping belajar pelajar & mahasiswa: jawaban akurat, runtut, dan baku untuk sekolah, riset, dan analisis.',
    temperature: 0.4,
    placeholder: 'Tanyakan apa saja kepada Lumi, atau ketik / untuk tools...',
    domain: 'pelajaran sekolah, belajar, riset, dan pengetahuan umum',
    outside: 'menulis kode program atau curhat dan ngobrol santai',
    suggestions: [
      {
        title: 'Jelaskan konsep dengan runtut',
        subtitle: 'Dari definisi, cara kerja, sampai contoh nyata',
        prompt: 'Jelaskan cara kerja inflasi dan dampaknya bagi masyarakat dengan contoh sehari-hari.',
      },
      {
        title: 'Susun rencana belajar',
        subtitle: 'Jadwal mingguan yang realistis untuk materi apa pun',
        prompt: 'Susun rencana belajar 4 minggu untuk memahami dasar-dasar statistik dari nol, lengkap dengan target mingguan dan latihan soal.',
      },
    ],
  },
  {
    id: 'teman',
    name: 'Lumi Teman',
    short: 'Teman',
    badge: 'Ngobrol Santai',
    description: 'Teman ngobrol yang hangat, santai, dan peduli. Cocok untuk curhat dan bertukar ide.',
    temperature: 0.85,
    placeholder: 'Ceritakan apa saja ke Lumi, aku siap dengerin...',
    domain: 'ngobrol santai, curhat, dan dukungan sehari-hari',
    outside: 'menulis kode program atau menjelaskan pelajaran dan materi riset',
    suggestions: [
      {
        title: 'Lagi pengin curhat?',
        subtitle: 'Ceritakan harimu, Lumi siap mendengarkan',
        prompt: 'Hai Lumi, aku lagi pengin cerita soal hariku. Boleh dengerin?',
      },
      {
        title: 'Cari ide seru',
        subtitle: 'Rekomendasi tontonan, kegiatan, atau obrolan ringan',
        prompt: 'Aku lagi bosan nih. Kasih ide kegiatan seru yang bisa kulakukan sendirian di rumah dong.',
      },
    ],
  },
  {
    id: 'coder',
    name: 'Lumi Coder',
    short: 'Coder',
    badge: 'Pemrograman',
    description: 'Full-stack developer: menulis, menjelaskan, memperbaiki program, dan membuat proyek kode lengkap.',
    temperature: 0.2,
    placeholder: 'Tempel kode atau jelaskan program yang ingin dibuat...',
    domain: 'pemrograman dan pengembangan full-stack (kode, proyek, debugging, deploy)',
    outside: 'pelajaran umum, pengetahuan non-teknis, atau curhat dan ngobrol santai',
    suggestions: [
      {
        title: 'Tulis kode lengkap',
        subtitle: 'Fungsi, skrip, API, atau komponen siap pakai',
        prompt: 'Tuliskan implementasi TypeScript untuk antrean pembatas laju (rate limiter) dengan exponential backoff beserta contoh penggunaannya.',
      },
      {
        title: 'Cari & perbaiki bug',
        subtitle: 'Tahu apa yang perlu dikirim agar bug cepat ketemu',
        prompt: 'Saya punya bug yang sulit dicari. Informasi apa saja yang perlu saya kirim (kode, pesan error, langkah mereproduksi) agar kamu bisa menemukan akar masalahnya dengan cepat?',
      },
    ],
  },
];

export const DEFAULT_MODEL: ModelVariant = 'pengetahuan';

const BY_ID: Record<ModelVariant, ModelDef> = {
  pengetahuan: MODELS[0],
  teman: MODELS[1],
  coder: MODELS[2],
};

/**
 * Ubah nilai apa pun (id baru, nilai lama 'standard'/'pro', atau label seperti "Luna Pro") menjadi ModelVariant.
 * Obrolan lama tetap terbuka: 'standard' dan 'pro' dulu bergaya baku, sama dengan Luna Pengetahuan.
 */
export function normalizeModel(value: unknown): ModelVariant {
  const v = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (v === 'coder' || /\bcoder\b/.test(v)) return 'coder';
  if (v === 'teman' || /\bteman\b/.test(v)) return 'teman';
  return 'pengetahuan';
}

export function getModelDef(value: unknown): ModelDef {
  return BY_ID[normalizeModel(value)];
}

/**
 * Daftar model mesin AI yang bisa dipilih di dropdown header samping logo "Lumi".
 * Saat ini hanya berisi lumi-soul 1.1 (ikon Black Hole).
 * Untuk menambah model baru nanti (misalnya Claude Anthropic), cukup tambahkan satu objek baru di array ENGINE_MODELS di bawah:
 *
 *   {
 *     id: 'claude-sonnet',
 *     name: 'Claude Sonnet',
 *     provider: 'Anthropic',
 *     description: 'Penalaran mendalam dan penulisan terstruktur.',
 *     icon: 'claude',
 *     available: true,
 *   }
 */
export type EngineModelIconId = 'blackhole' | 'claude' | 'openai' | 'gemini' | 'custom';

export interface EngineModelDef {
  id: string;
  name: string;
  provider: string;
  description: string;
  icon: EngineModelIconId;
  badge?: string;
  available: boolean;
}

export const ENGINE_MODELS: EngineModelDef[] = [
  {
    id: 'lumi-soul-1.1',
    name: LUMI_MODEL_VERSION,
    provider: 'Gimoy Studio',
    description: 'Model utama Lumi dengan pemahaman real-time, kode utuh, dan analisis dokumen.',
    icon: 'blackhole',
    badge: 'Utama',
    available: true,
  },
];

export const DEFAULT_ENGINE_MODEL_ID = ENGINE_MODELS[0].id;

export function getEngineModelDef(id?: string | null): EngineModelDef {
  if (!id) return ENGINE_MODELS[0];
  return ENGINE_MODELS.find((m) => m.id === id) ?? ENGINE_MODELS[0];
}

