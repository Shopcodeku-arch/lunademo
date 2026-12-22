/**
 * Luna AI (klien) -> server Luna (/api/ai/chat) -> Overchat API.
 *
 * Browser TIDAK memanggil Overchat langsung: header Origin/Referer/User-Agent
 * tidak boleh diatur browser dan Overchat menolak CORS. Semua lewat server
 * (lihat server/overchat.ts). Referensi API: Khafa - t.me/KhafaReal.
 *
 * Tanpa batas pesan/jawaban:
 *  - tidak ada batas jumlah pesan riwayat atau panjang pesan; konteks dijatah per token (contextBudget.ts);
 *  - tidak ada batas panjang jawaban: jawaban yang terpotong (batas server AI, waktu habis di hosting, koneksi putus)
 *    disambung otomatis sampai selesai (utils/continuation.ts);
 *  - bila server AI menolak karena konteks terlalu besar, anggaran dikecilkan dan permintaan diulang.
 *
 * Gambar dikirim sebagai bagian `image_url` (format OpenAI). Dokumen dibaca di perangkat pengguna
 * (src/utils/fileText.ts) lalu isinya disisipkan sebagai teks ke pesan.
 */

import type { ChatFileAttachment, ChatMessage, ModelVariant } from '../types';
import { getModelDef } from '../models';
import { buildDocumentBlock, resolveAttachment } from '../utils/attachment';
import { MAX_IMAGE_DATA_URL_CHARS } from '../utils/imageOptimizer';
import { LunaStreamParser, stripLunaMarkers, type ControlSignal } from '../utils/streamParser';
import { SseReader, isContextLengthError } from '../utils/sse';
import { buildContinuationRequest, endsInsideCodeBlock, getOpenFence, mergeContinuation } from '../utils/continuation';
import { checkSafety, isSafetyCategory, typedTextOf, type SafetyCategory } from '../shared/safety';
import { deviceTimeZone, peekUserLocation } from '../utils/geo';
import type { StepEvent, StepId } from '../utils/processSteps';
import { buildLunaSystemPrompt, shouldThink, type PromptEnv, type PromptUser } from './lunaPrompt';
import { CONTEXT_BUDGET_TOKENS, estimateTokens, fitToBudget, type BudgetItem, type FitStats } from './contextBudget';
import type { AiMessage } from './aiTypes';

export type { AiMessage } from './aiTypes';
export { buildLunaSystemPrompt } from './lunaPrompt';

const AI_ENDPOINT = '/api/ai/chat';

/** Batas pengaman untuk satu jawaban yang disambung: ±40 bagian agar proyek/kode sangat panjang tidak terpotong. */
const MAX_PASSES = 40;
/** Bagian akhir jawaban yang dikirim ulang sebagai konteks saat menyambung (dipertahankan sangat besar agar kode utuh). */
const PARTIAL_CONTEXT_CHARS = 120_000;
/** Jumlah gambar riwayat yang dikirim ulang; server membatasi 3 gambar per permintaan dan hosting membatasi ukuran body. */
const MAX_HISTORY_IMAGES = 2;
const MAX_REQUEST_IMAGE_CHARS = 3_000_000;

function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/** Percakapan dihentikan karena melanggar kebijakan (dari pemeriksaan klien/server atau penanda model). */
export class PolicyError extends Error {
  readonly category: SafetyCategory;
  constructor(category: SafetyCategory, message?: string) {
    super(message || 'Percakapan ini dikunci karena melanggar kebijakan Lumi.');
    this.name = 'PolicyError';
    this.category = category;
  }
}

export interface LunaChatStreamOptions {
  modelVariant: ModelVariant;
  customPrompt?: string;
  /** Data akun untuk dikenali Luna (nama, tanggal bergabung, jumlah obrolan, dsb.). */
  user?: PromptUser;
  /** Riwayat percakapan SEBELUM pesan yang sedang dikirim (sudah dipotong setelah pergantian model oleh pemanggil). */
  recentMessages?: ChatMessage[];
  /** Model baru saja berganti di tengah obrolan ini. */
  switchedFrom?: ModelVariant;
  image?: { dataUrl: string; name?: string };
  /** Dokumen terlampir untuk pesan yang sedang dikirim (isi teksnya sudah dibaca di klien). */
  file?: ChatFileAttachment;
  /** Paksa minta/tidak minta catatan berpikir. Bawaan: ditentukan dari isi pertanyaan. */
  think?: boolean;
  /** Teks jawaban (sudah bersih dari penanda khusus). */
  onChunk: (chunk: string) => void;
  /** Catatan berpikir ringkas Luna. */
  onThinking?: (chunk: string) => void;
  /** Sinyal dari model: kunci percakapan, saran pindah model, atau selesai. */
  onControl?: (signal: ControlSignal) => void;
  /** Peristiwa langkah proses (lihat src/utils/processSteps.ts). */
  onStep?: (event: StepEvent) => void;
  /** Percakapan sangat panjang: bagian lama dipadatkan/dilepas dari ingatan Luna (tetap tersimpan di riwayat). */
  onContextTrimmed?: (stats: FitStats) => void;
  /** Dipanggil bila server AI tidak bisa membaca gambar dan jawaban dibuat tanpa melihatnya. */
  onVisionUnsupported?: () => void;
  signal?: AbortSignal;
  /** Batas menunggu byte pertama jawaban (ms). Bawaan STREAM_FIRST_BYTE_MS; diubah terutama untuk pengujian. */
  firstByteTimeoutMs?: number;
  /** Batas diam antar potongan jawaban (ms). Bawaan STREAM_IDLE_MS; diubah terutama untuk pengujian. */
  idleTimeoutMs?: number;
}

export interface LunaChatResult {
  answer: string;
  thinking: string;
  controls: ControlSignal[];
  /** Berapa kali jawaban disambung otomatis (0 = sekali jalan). */
  continuedParts: number;
  /** Jawaban berakhir dengan benar (bukan terputus). */
  finishedCleanly: boolean;
  /** Penyambungan gagal di tengah jalan; jawaban yang tampil mungkin belum lengkap. */
  interrupted: boolean;
  /** Pengguna menekan Berhenti. */
  aborted: boolean;
}

/* ------------------------- Menyusun pesan untuk AI ------------------------- */

function clipEnd(text: string, max: number): string {
  return text.length > max ? `…[bagian awal dipersingkat]…\n${text.slice(text.length - max)}` : text;
}

/** Gambar riwayat yang masih bisa dikirim ulang: data URL gambar yang cukup kecil atau tautan https (Firebase Storage). */
function sendableImageUrl(url?: string): string | null {
  if (!url) return null;
  if (/^data:image\/(?:png|jpe?g|webp|gif);base64,/i.test(url)) {
    return url.length <= MAX_IMAGE_DATA_URL_CHARS ? url : null;
  }
  return /^https:\/\//i.test(url) && url.length <= 2048 ? url : null;
}

function defaultInstruction(hasImage: boolean, hasDoc: boolean): string {
  if (hasImage && hasDoc) return 'Tolong jelaskan isi gambar dan dokumen yang saya lampirkan, lalu rangkum poin pentingnya.';
  if (hasImage) return 'Tolong jelaskan isi gambar ini secara rinci. Bila ada teks di dalamnya, bacakan juga.';
  return 'Tolong rangkum isi dokumen ini dan sebutkan poin-poin pentingnya.';
}

function hasPayload(m: ChatMessage): boolean {
  return !!(m.content?.trim() || m.imageUrl || m.fileAttachment);
}

function isUsableHistory(m: ChatMessage): boolean {
  return (
    (m.role === 'user' || m.role === 'assistant') &&
    !m.kind &&
    !m.isStreaming &&
    !m.isProcessingTool &&
    !m.isError &&
    hasPayload(m)
  );
}

/** Satu pesan pengguna: dokumen + teks, dengan gambar (bila ada) sebagai bagian terpisah. */
function buildUserMessage(opts: {
  text: string;
  file: ChatFileAttachment | null;
  imageName?: string;
  imageUrl: string | null;
  hadImage: boolean;
}): AiMessage {
  const { text, file, imageUrl, hadImage } = opts;
  const blocks: string[] = [];

  if (file) blocks.push(buildDocumentBlock(file));
  if (hadImage && !imageUrl) {
    blocks.push(`[Gambar terlampir sebelumnya: ${opts.imageName || 'gambar'}. Gambarnya tidak disertakan ulang.]`);
  }

  const typed = text.trim();
  const body = typed || (file || imageUrl ? defaultInstruction(!!imageUrl, !!file) : '');
  const full = [...blocks, body].filter(Boolean).join('\n\n');

  if (imageUrl) {
    return {
      id: generateUUID(),
      role: 'user',
      content: [
        { type: 'text', text: full },
        { type: 'image_url', image_url: { url: imageUrl } },
      ],
    };
  }
  return { id: generateUUID(), role: 'user', content: full };
}

export interface BuildMessagesInput {
  userPrompt: string;
  modelVariant: ModelVariant;
  customPrompt?: string;
  user?: PromptUser;
  recentMessages?: ChatMessage[];
  image?: { dataUrl: string; name?: string };
  file?: ChatFileAttachment;
  realtime?: { block: string | null; attempted: boolean };
  think?: boolean;
  switchedFrom?: ModelVariant;
  env?: PromptEnv;
  /** Anggaran token konteks (bawaan CONTEXT_BUDGET_TOKENS). */
  budget?: number;
  now?: Date;
}

function isCoarsePointer(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

function defaultEnv(): PromptEnv {
  return { location: peekUserLocation(), timeZone: deviceTimeZone(), mobile: isCoarsePointer() };
}

/** Riwayat -> pesan AI. Tidak ada batas jumlah/panjang pesan di sini; penjatahan dilakukan oleh fitToBudget. */
function historyItems(recent: ChatMessage[], currentImageChars: number): BudgetItem[] {
  const usable = recent.filter(isUsableHistory);

  const imageAllowed = new Set<number>();
  let chars = currentImageChars;
  let count = 0;
  for (let i = usable.length - 1; i >= 0 && count < MAX_HISTORY_IMAGES; i--) {
    if (usable[i].role !== 'user') continue;
    const url = sendableImageUrl(usable[i].imageUrl);
    if (!url || chars + url.length > MAX_REQUEST_IMAGE_CHARS) continue;
    imageAllowed.add(i);
    chars += url.length;
    count++;
  }

  return usable.map((m, i): BudgetItem => {
    if (m.role === 'assistant') {
      return { message: { id: generateUUID(), role: 'assistant', content: stripLunaMarkers(m.content).trim() } };
    }
    const { file: attached, text } = resolveAttachment(m);
    const imageUrl = imageAllowed.has(i) ? sendableImageUrl(m.imageUrl) : null;
    return {
      message: buildUserMessage({ text, file: attached, imageName: m.imageName, imageUrl, hadImage: !!m.imageUrl }),
      pinned: !!imageUrl || !!attached?.text,
    };
  });
}

/** Susun array pesan untuk server: system + riwayat (dijatah per token) + pesan terbaru (dengan gambar/dokumen). */
export function buildAiMessages(input: BuildMessagesInput): { messages: AiMessage[]; stats: FitStats } {
  const { userPrompt, modelVariant, image, file } = input;

  const system: AiMessage = {
    id: generateUUID(),
    role: 'system',
    content: buildLunaSystemPrompt({
      model: modelVariant,
      user: input.user,
      env: input.env ?? defaultEnv(),
      customPrompt: input.customPrompt,
      realtime: input.realtime,
      think: input.think,
      switchedFrom: input.switchedFrom,
      now: input.now,
    }),
  };

  const latest = buildUserMessage({
    text: userPrompt,
    file: file ?? null,
    imageName: image?.name,
    imageUrl: image?.dataUrl ?? null,
    hadImage: !!image?.dataUrl,
  });

  const history = historyItems(input.recentMessages ?? [], image?.dataUrl?.length ?? 0);
  const fitted = fitToBudget({ system, history, latest, budget: input.budget });

  if (fitted.stats.squeezed || fitted.stats.dropped || fitted.stats.latestClipped) {
    fitted.messages[0] = {
      ...system,
      content:
        String(system.content) +
        '\n\n[CATATAN KONTEKS] Percakapan ini sangat panjang, jadi bagian awalnya sudah dipadatkan atau dilepas dari ingatanmu agar muat. ' +
        'Kamu tetap memegang pesan-pesan terbaru. Bila pengguna menanyakan hal dari bagian awal yang tidak kamu lihat, katakan terus terang dan minta ia mengulang detailnya.',
    };
  }
  return fitted;
}

/* ---------------------------- Data real-time ---------------------------- */

// Kata kunci yang hampir pasti butuh data terkini (termasuk waktu dunia, pemimpin negara, & kondisi Bumi real-time)
const REALTIME_STRONG =
  /(\b(berita|headline|trending|viral|cuaca|prakiraan|suhu|kurs|nilai tukar|dolar|usd|bitcoin|btc|ethereum|kripto|crypto|skor|klasemen|terbaru|terkini|barusan|gempa|tsunami|erupsi|volkano|polusi|aqi|pm2\.?5|pm10|iss|satelit|ozon|eonet|usgs)\b|gunung berapi|kebakaran hutan|kualitas udara|kondisi bumi|data bumi|bencana alam|baru[- ]baru ini|hasil pertandingan|ada apa|apa yang (sedang )?terjadi|yang terjadi\s+(hari ini|sekarang|saat ini|di dunia|di indonesia)|siapa\s+(?:yang\s+menjadi\s+|sih\s+)?(presiden|wakil presiden|wapres|menteri|gubernur|wali kota|bupati|ceo|perdana menteri|raja|paus|sekjen|pelatih|juara)|(?:presiden|wakil presiden|wapres|perdana menteri|menteri|gubernur|ceo)\b.{0,28}\b(sekarang|saat ini|hari ini|terbaru|terkini|aktif)\b|harga\s+(emas|bbm|bensin|saham|beras|cabai|minyak)|^\s*\/cari\b)/i;
// Kata yang baru butuh data terkini bila disertai penanda waktu
const REALTIME_TOPIC =
  /\b(harga|jadwal|presiden|wapres|menteri|gubernur|pemimpin|ceo|juara|rilis|pemilu|kabar|update|peluncuran|diluncurkan|pemenang|badai|banjir|kejadian|peristiwa|terjadi|berita|negara|dunia)\b/i;
const REALTIME_TIMECUE =
  /\b(sekarang|saat ini|hari ini|tahun ini|bulan ini|minggu ini|kemarin|besok|malam ini|terkini|202[5-9])\b/i;
const TIME_ONLY = /^[^\n]{0,25}\b(jam|pukul|tanggal|hari)\s+(berapa|apa)\b[^\n]{0,18}$/i;
const WORLD_TIME_CUE = /\b(jam|pukul|waktu|tanggal)\b.{0,20}\b(di|kota|negara|zona|utc|gmt|wib|wita|wit|tokyo|jepang|london|new york|korea|seoul|singapura|mekkah|arab|usa|amerika|eropa|paris|dubai|sydney|jakarta)\b/i;

/** Perlukah mengambil data real-time (berita, web, cuaca, gempa, pemimpin terkini, dsb.) untuk pesan ini? */
export function needsRealtime(text: string): boolean {
  const t = text.trim().replace(/apa kabar/gi, '');
  if (!t || t.length > 600) return false;
  if (TIME_ONLY.test(t) && !WORLD_TIME_CUE.test(t) && !/(berita|kabar|cuaca|kurs|harga|gempa|terjadi|presiden)/i.test(t)) return false;
  return WORLD_TIME_CUE.test(t) || REALTIME_STRONG.test(t) || (REALTIME_TOPIC.test(t) && REALTIME_TIMECUE.test(t));
}

async function fetchRealtimeBlock(query: string, signal?: AbortSignal): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await fetch(`/api/realtime?q=${encodeURIComponent(query)}&tz=${encodeURIComponent(deviceTimeZone())}`, {
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data?.context === 'string' && data.context.trim() ? data.context : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/* ---------------------- Penjaga aliran yang macet ---------------------- */

/** Tunggu byte pertama sejak permintaan diterima (model bisa "berpikir" lama sebelum menulis). */
export const STREAM_FIRST_BYTE_MS = 70_000;
/** Jeda terpanjang antar potongan data sebelum aliran dianggap macet (koneksi setengah mati, proxy menggantung, dsb.). */
export const STREAM_IDLE_MS = 40_000;

class StreamIdleError extends Error {
  constructor() {
    super('Aliran jawaban berhenti mengirim data.');
    this.name = 'StreamIdleError';
  }
}

/**
 * reader.read() dengan batas waktu diam. Tanpa ini, koneksi yang menggantung membuat animasi "Luna sedang menjawab"
 * berputar selamanya (tombol Berhenti satu-satunya jalan keluar).
 */
function readWithIdleLimit<T>(read: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new StreamIdleError()), ms);
    read.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/* -------------------------------- Jaringan -------------------------------- */

interface Failure {
  status: number;
  detail: string;
  code?: string;
  category?: string;
}

async function postChat(messages: AiMessage[], temperature: number, signal?: AbortSignal): Promise<Response> {
  try {
    return await fetch(AI_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages, stream: true, temperature }),
      signal,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') throw err;
    throw new Error('Tidak bisa terhubung ke server Lumi. Periksa koneksi internet lalu coba lagi.');
  }
}

async function readFailure(res: Response): Promise<Failure> {
  const failure: Failure = { status: res.status, detail: '' };
  try {
    const data = await res.json();
    failure.detail = [data?.error, data?.detail].filter((x) => typeof x === 'string').join(' ');
    if (typeof data?.code === 'string') failure.code = data.code;
    if (typeof data?.category === 'string') failure.category = data.category;
  } catch {
    // bukan JSON
  }
  return failure;
}

function failureToError(f: Failure): Error {
  if (f.status === 404) {
    return new Error('Server AI Lumi tidak ditemukan (404 di /api/ai/chat). Buka alamat-situsmu/api/health untuk mengecek apakah server API aktif.');
  }
  if (f.status === 429) return new Error('Layanan AI sedang ramai. Tunggu sebentar lalu kirim ulang.');
  const clean = f.detail.replace(/\s+/g, ' ').trim();
  return new Error(clean && clean.length < 220 ? clean : `Server AI Lumi membalas HTTP ${f.status}. Coba lagi sebentar lagi.`);
}

/* -------------------------------- Streaming -------------------------------- */

/**
 * Kirim pesan ke Luna AI dan terima jawabannya per potongan (streaming), dengan penyambungan otomatis.
 * Bila `signal` dibatalkan di tengah jawaban, hasil sementara dikembalikan (tidak melempar galat).
 * Melempar PolicyError bila percakapan melanggar kebijakan, dan Error berpesan jelas bila gagal sebelum ada jawaban.
 */
export async function streamLunaChat(userPrompt: string, options: LunaChatStreamOptions): Promise<LunaChatResult> {
  const { modelVariant, signal } = options;
  const step = (id: StepId, status: StepEvent['status'], detail?: string) => options.onStep?.({ id, status, detail });
  const temperature = getModelDef(modelVariant).temperature;

  // Lapis pengaman sisi klien (server memeriksa lagi). Hanya teks yang diketik pengguna yang diperiksa.
  const verdict = checkSafety(typedTextOf(userPrompt));
  if (verdict.blocked && verdict.category) throw new PolicyError(verdict.category);

  const think =
    options.think ?? shouldThink({ text: userPrompt, model: modelVariant, hasFile: !!options.file, hasImage: !!options.image });

  // 1. Data real-time (hanya bila pertanyaan memerlukannya)
  const wantsRealtime = needsRealtime(userPrompt);
  let realtimeBlock: string | null = null;
  if (wantsRealtime) {
    step('realtime', 'start');
    realtimeBlock = await fetchRealtimeBlock(userPrompt, signal);
    step('realtime', 'done', realtimeBlock ? undefined : 'tidak tersedia');
  }
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

  // 2. Konteks percakapan
  const hasHistory = (options.recentMessages?.length ?? 0) > 0;
  if (hasHistory) step('context', 'start');
  const baseInput: BuildMessagesInput = {
    userPrompt,
    modelVariant,
    customPrompt: options.customPrompt,
    user: options.user,
    recentMessages: options.recentMessages,
    image: options.image,
    file: options.file,
    realtime: { block: realtimeBlock, attempted: wantsRealtime },
    think,
    switchedFrom: options.switchedFrom,
    env: defaultEnv(),
  };

  let budget = CONTEXT_BUDGET_TOKENS;
  let built = buildAiMessages({ ...baseInput, budget });
  const reportTrim = (stats: FitStats) => {
    if (stats.squeezed || stats.dropped || stats.latestClipped) options.onContextTrimmed?.(stats);
  };
  reportTrim(built.stats);
  if (hasHistory) step('context', 'done', built.stats.dropped || built.stats.squeezed ? 'dipadatkan' : undefined);

  // 3. Permintaan pertama; bila konteks terlalu besar bagi server AI, perkecil anggaran lalu ulangi
  let res: Response | null = null;
  for (let attempt = 0; ; attempt++) {
    const r = await postChat(built.messages, temperature, signal);
    if (r.ok) {
      res = r;
      break;
    }
    const failure = await readFailure(r);
    if (failure.code === 'luna_policy' && isSafetyCategory(failure.category)) throw new PolicyError(failure.category);
    if (isContextLengthError(failure.status, failure.detail) && attempt < 3) {
      budget = Math.max(6_000, Math.floor(budget * 0.55));
      built = buildAiMessages({ ...baseInput, budget });
      reportTrim({ ...built.stats, dropped: Math.max(1, built.stats.dropped) });
      continue;
    }
    throw failureToError(failure);
  }
  if (!res.body) throw new Error('Server AI Lumi tidak mengirim data.');
  if (res.headers.get('X-Luna-Vision') === 'unsupported') options.onVisionUnsupported?.();

  /* ----- Membaca jawaban, menyambung bila terpotong ----- */
  let existing = ''; // jawaban yang sudah tampil
  let thinking = '';
  const controls: ControlSignal[] = [];
  let continuedParts = 0;
  let finishedCleanly = false;
  let interrupted = false;
  let aborted = false;
  let stalled = 0;
  let thinkStarted = false;
  let writeStarted = false;
  let passNo = 1;
  let doneMarker = false;
  let lockedByModel = false;

  const startWrite = () => {
    if (writeStarted) return;
    writeStarted = true;
    step('write', 'start');
  };
  const sawFile = (text: string) => /(^|\n)[ \t]*(`{3,}|~{3,})[^\n]*\bfile(?:name)?\s*=/.test(text);
  let filesStarted = false;

  while (true) {
    const isFirst = passNo === 1;
    doneMarker = false;
    const startLen = existing.length;
    const fenceBefore = isFirst ? null : getOpenFence(existing);
    let pending = '';
    let merged = isFirst;

    const append = (text: string) => {
      if (!text) return;
      existing += text;
      options.onChunk(text);
      if (!filesStarted && sawFile(existing)) {
        filesStarted = true;
        step('files', 'start');
      }
    };
    const flushPending = (final: boolean) => {
      if (merged || (!final && pending.length < 600)) return;
      merged = true;
      const add = mergeContinuation(existing, pending, fenceBefore);
      pending = '';
      append(add);
    };

    const emitThinking = (chunk: string) => {
      if (!isFirst || !chunk) return;
      if (!thinkStarted) {
        chunk = chunk.replace(/^\s+/, '');
        if (!chunk) return;
        thinkStarted = true;
        step('think', 'start');
      }
      thinking += chunk;
      options.onThinking?.(chunk);
    };

    const parser = new LunaStreamParser({
      onThinking: emitThinking,
      onAnswer: (chunk) => {
        if (isFirst) startWrite();
        if (merged) append(chunk);
        else {
          pending += chunk;
          flushPending(false);
        }
      },
      onControl: (sig) => {
        controls.push(sig);
        options.onControl?.(sig);
        if (sig.type === 'lock') lockedByModel = true;
        if (sig.type === 'done') doneMarker = true;
      },
    });

    const sse = new SseReader({
      onText: (token) => parser.push(token),
      onReasoning: emitThinking,
    });
    let cut = false;
    let idleStalled = false;
    const reader = res!.body!.getReader();
    try {
      const decoder = new TextDecoder('utf-8');
      let gotData = false;
      while (true) {
        const { value, done } = await readWithIdleLimit(
          reader.read(),
          gotData ? (options.idleTimeoutMs ?? STREAM_IDLE_MS) : (options.firstByteTimeoutMs ?? STREAM_FIRST_BYTE_MS)
        );
        if (done) break;
        gotData = true;
        sse.push(decoder.decode(value, { stream: true }));
        if (lockedByModel) {
          reader.cancel().catch(() => {});
          break;
        }
      }
      sse.push(decoder.decode());
      sse.end();
    } catch (err: any) {
      if (signal?.aborted || err?.name === 'AbortError') aborted = true;
      else {
        cut = true;
        if (err instanceof StreamIdleError) {
          idleStalled = true;
          reader.cancel().catch(() => {}); // lepas koneksi yang macet
        }
      }
      try {
        sse.end();
      } catch {
        // abaikan
      }
    }
    parser.end();
    flushPending(true);

    if (aborted) break;
    if (lockedByModel) break;

    if (isFirst) {
      if (!existing.trim() && !thinking.trim()) {
        throw new Error(
          sse.error ||
            (idleStalled
              ? 'Lumi terlalu lama merespons dan koneksinya terputus. Coba kirim ulang pesanmu.'
              : 'Lumi tidak memberi jawaban. Coba kirim ulang pesanmu.')
        );
      }
      if (!existing.trim() && thinking.trim()) {
        // Blok berpikir tidak pernah ditutup: anggap seluruhnya sebagai jawaban agar tidak ada jawaban kosong
        startWrite();
        append(thinking);
        thinking = '';
      }
    }

    const progress = existing.length - startLen;
    stalled = !isFirst && progress < 4 ? stalled + 1 : 0;

    // Perlukah menyambung? Jangan pernah berhenti saat blok kode masih terbuka.
    const reason = sse.finishReason;
    const openCode = endsInsideCodeBlock(existing);
    let wantMore: boolean;
    if (reason === 'content_filter') wantMore = false;
    else if (openCode) wantMore = true;
    else if (doneMarker) wantMore = false;
    else if (reason === 'length') wantMore = true;
    else if (reason === 'stop') wantMore = false;
    else wantMore = cut || !sse.sawDone;

    if (!wantMore) {
      finishedCleanly = !cut && reason !== 'content_filter';
      break;
    }
    if (stalled >= 3 || passNo >= MAX_PASSES) {
      interrupted = true;
      break;
    }

    // Siapkan permintaan lanjutan
    passNo++;
    continuedParts++;
    step('continue', 'start', `bagian ${passNo}`);
    const cont = buildContinuationRequest(existing);
    const partial = clipEnd(cont.assistantContext, PARTIAL_CONTEXT_CHARS);

    let next: Response | null = null;
    let contBudget = budget;
    for (let attempt = 0; attempt < 4 && !next; attempt++) {
      const extra = estimateTokens(partial) + estimateTokens(cont.userPrompt) + 400;
      const rebuilt = buildAiMessages({ ...baseInput, think: false, budget: Math.max(8_000, contBudget - extra) });
      const messages = rebuilt.messages.slice();
      if (partial.trim()) messages.push({ id: generateUUID(), role: 'assistant', content: partial });
      messages.push({ id: generateUUID(), role: 'user', content: cont.userPrompt });
      try {
        const r = await postChat(messages, temperature, signal);
        if (r.ok && r.body) {
          next = r;
        } else {
          const failure = await readFailure(r);
          if (isContextLengthError(failure.status, failure.detail)) {
            contBudget = Math.floor(contBudget * 0.65);
            continue;
          }
          if ([429, 500, 502, 503, 504].includes(failure.status) && attempt < 3) {
            await new Promise((resolve) => setTimeout(resolve, 900 * (attempt + 1)));
            continue;
          }
          break;
        }
      } catch (err: any) {
        if (signal?.aborted || err?.name === 'AbortError') {
          aborted = true;
          break;
        }
        if (attempt < 3) {
          await new Promise((resolve) => setTimeout(resolve, 900 * (attempt + 1)));
          continue;
        }
        break;
      }
    }
    if (aborted) break;
    if (!next) {
      interrupted = true;
      break;
    }
    res = next;
  }

  step('finish', 'start');
  return {
    answer: existing.trimEnd(),
    thinking: thinking.trim(),
    controls,
    continuedParts,
    finishedCleanly,
    interrupted,
    aborted,
  };
}

/** Kategori penguncian dari hasil streaming (bila model mengirim penanda BLOKIR). */
export function lockCategoryFrom(controls: ControlSignal[]): SafetyCategory | null {
  for (const c of controls) if (c.type === 'lock') return c.category;
  return null;
}

/** Model yang disarankan Luna (penanda SARAN), bila ada. */
export function suggestedModelFrom(controls: ControlSignal[]): ModelVariant | null {
  for (const c of controls) if (c.type === 'suggest') return c.model;
  return null;
}
