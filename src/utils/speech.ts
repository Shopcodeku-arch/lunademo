/**
 * Membacakan jawaban Luna dengan suara (Web Speech API).
 * - Markdown dibersihkan dulu (kode, tautan, simbol) supaya yang terdengar hanya kalimat.
 * - Teks dipecah per kalimat: Chrome berhenti sendiri bila satu ucapan terlalu panjang (±15 detik).
 */
const synth: SpeechSynthesis | null =
  typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;

let currentToken = 0;

export const speechSupported = (): boolean => synth !== null;

export function cleanForSpeech(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*\|?[\s:|-]{3,}\|?\s*$/gm, ' ')
    .replace(/[*_~|=#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toChunks(text: string, max = 200): string[] {
  const sentences = text.match(/[^.!?\n]+[.!?]*\s*/g) ?? [text];
  const chunks: string[] = [];
  let buf = '';
  for (const s of sentences) {
    if ((buf + s).length > max && buf) {
      chunks.push(buf.trim());
      buf = '';
    }
    if (s.length > max) {
      // kalimat sangat panjang: potong di spasi
      const words = s.split(/\s+/);
      for (const w of words) {
        if ((buf + ' ' + w).length > max && buf) {
          chunks.push(buf.trim());
          buf = '';
        }
        buf += (buf ? ' ' : '') + w;
      }
    } else {
      buf += s;
    }
  }
  if (buf.trim()) chunks.push(buf.trim());
  return chunks;
}

function pickIndonesianVoice(): SpeechSynthesisVoice | undefined {
  const voices = synth?.getVoices() ?? [];
  return voices.find((v) => /^id([-_]|$)/i.test(v.lang)) ?? voices.find((v) => /indonesia/i.test(v.name));
}

export function stopSpeaking(): void {
  currentToken++;
  synth?.cancel();
}

/** Mulai membaca. `onDone` dipanggil saat selesai, gagal, atau dihentikan oleh pembacaan lain. */
export function speak(markdown: string, onDone: () => void): void {
  if (!synth) {
    onDone();
    return;
  }
  const token = ++currentToken;
  synth.cancel();

  const chunks = toChunks(cleanForSpeech(markdown).slice(0, 4000));
  if (chunks.length === 0) {
    onDone();
    return;
  }

  const voice = pickIndonesianVoice();
  const finish = () => {
    if (token === currentToken) onDone();
  };

  chunks.forEach((chunk, i) => {
    const utterance = new SpeechSynthesisUtterance(chunk);
    utterance.lang = voice?.lang || 'id-ID';
    if (voice) utterance.voice = voice;
    utterance.onerror = finish;
    if (i === chunks.length - 1) utterance.onend = finish;
    synth.speak(utterance);
  });
}
