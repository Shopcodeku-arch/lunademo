import type { ModelVariant } from './types';

/**
 * Tiga model Luna. Satu-satunya tempat yang mendefinisikan nama, deskripsi, gaya, dan suhu (kreativitas) jawaban.
 * Prompt sistem tiap model disusun di src/services/lunaAI.ts.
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
  /** Dua usulan pertanyaan di layar awal. */
  suggestions: Array<{ title: string; subtitle: string; prompt: string }>;
}

export const MODELS: ModelDef[] = [
  {
    id: 'pengetahuan',
    name: 'Luna Pengetahuan',
    short: 'Pengetahuan',
    badge: 'Belajar & Riset',
    description: 'Jawaban akurat, runtut, dan baku untuk belajar, riset, dan analisis.',
    temperature: 0.4,
    placeholder: 'Tanyakan apa saja kepada Luna, atau ketik / untuk tools...',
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
    name: 'Luna Teman',
    short: 'Teman',
    badge: 'Ngobrol Santai',
    description: 'Teman ngobrol yang hangat, santai, dan peduli. Cocok untuk curhat dan bertukar ide.',
    temperature: 0.85,
    placeholder: 'Ceritakan apa saja ke Luna, aku siap dengerin...',
    suggestions: [
      {
        title: 'Lagi pengin curhat?',
        subtitle: 'Ceritakan harimu, Luna siap mendengarkan',
        prompt: 'Hai Luna, aku lagi pengin cerita soal hariku. Boleh dengerin?',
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
    name: 'Luna Coder',
    short: 'Coder',
    badge: 'Pemrograman',
    description: 'Spesialis kode: menulis, menjelaskan, dan memperbaiki program dengan teliti.',
    temperature: 0.2,
    placeholder: 'Tempel kode atau jelaskan program yang ingin dibuat...',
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
