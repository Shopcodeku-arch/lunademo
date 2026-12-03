/**
 * Mendeteksi apakah sebuah pesan meminta menulis / memperbaiki kode.
 * Dipakai untuk MENAWARKAN pindah ke Luna Coder (bukan menolak), jadi lebih baik sedikit terlewat
 * daripada sering salah menawarkan: "program diet", "skrip video", atau "lagu Taylor Swift" bukan permintaan kode.
 */

// Boundary yang aman untuk "c++" dan "c#" (\b tidak bekerja untuk karakter non-huruf)
const B_START = '(?<![\\p{L}\\p{N}_])';
const B_END = '(?![\\p{L}\\p{N}_])';
const wordRe = (words: string[]) => new RegExp(`${B_START}(?:${words.join('|')})${B_END}`, 'iu');

/** Bahasa / teknologi yang hampir pasti membicarakan kode. */
const STRONG_TECH = wordRe([
  'python', 'javascript', 'typescript', 'nextjs', 'next\\.js', 'nodejs', 'node\\.js', 'html', 'css', 'tailwind',
  'php', 'laravel', 'c\\+\\+', 'c#', 'golang', 'kotlin', 'flutter', 'sql', 'mysql', 'postgresql', 'sqlite',
  'mongodb', 'powershell', 'django', 'flask', 'jquery', 'json',
]);

/** Kata yang juga kata sehari-hari (Java = pulau, Swift = penyanyi, Rust = karat, Express = cepat): butuh kata kode di dekatnya. */
const AMBIGUOUS_TECH = wordRe(['java', 'swift', 'rust', 'dart', 'react', 'vue', 'angular', 'express', 'bash', 'shell']);

const CODING_NOUN = wordRe([
  'kode', 'code', 'coding', 'koding', 'program', 'script', 'skrip', 'fungsi', 'function', 'komponen', 'component',
  'aplikasi', 'app', 'api', 'endpoint', 'query', 'library', 'framework', 'module', 'modul', 'class', 'bug', 'error',
  'compile', 'syntax', 'sintaks', 'algoritma', 'hook', 'backend', 'frontend', 'repository', 'repo',
]);

const CODING_ACTION = wordRe([
  'buat', 'bikin', 'tulis', 'koding', 'coding', 'code', 'skrip', 'script', 'fungsi', 'function', 'component',
  'komponen', 'algoritma', 'syntax', 'sintaks', 'query', 'endpoint', 'write', 'build', 'create', 'generate',
  'implement', 'implementasi', 'debug', 'perbaiki', 'fix',
]);

/** "skrip/script" untuk video, film, dsb. bukan kode. */
const MEDIA_CONTEXT = wordRe([
  'video', 'youtube', 'tiktok', 'film', 'podcast', 'konten', 'iklan', 'pidato', 'drama', 'naskah', 'reels?',
  'siaran', 'presentasi', 'dialog', 'webinar', 'vlog', 'shorts?', 'sketsa', 'teater',
]);

const EXPLICIT_ID: RegExp[] = [
  /(?:buat|bikin)(?:kan)?\s+(?:saya\s+|aku\s+)?(?:sebuah\s+)?(?:aplikasi|koding(?:an)?|coding(?:an)?|kode|skrip|script|software|web(?:site)?|landing page|bot|game|fitur)\b/,
  /tulis(?:kan)?\s+(?:saya\s+|aku\s+)?(?:sebuah\s+)?(?:aplikasi|koding(?:an)?|coding(?:an)?|kode|skrip|script|software|fungsi|function|algoritma)\b/,
  /rancang(?:kan)?\s+(?:aplikasi|kode|software|arsitektur kode)\b/,
  /bantu(?:in)?\s+(?:saya\s+)?(?:buat|bikin|tulis|coding|koding)\s+(?:aplikasi|kode|script|skrip|web)\b/,
  /\b(?:bantu(?:in)?|tolong|mau|ingin|yuk|ayo)\b[^.?!\n]{0,20}\b(?:coding|koding)\b/,
  /cara\s+(?:buat|bikin|koding|coding)\s+(?:aplikasi|website|script|skrip)\b/,
  /(?:koding|coding)(?:an)?\s+(?:untuk|buat|bikin)\b/,
  /source\s*code\s+(?:untuk|buat|bikin)\b/,
  /contoh\s+(?:koding(?:an)?|coding(?:an)?|source\s*code|skrip|script|syntax|sintaks)\b/,
  /debug(?:ging)?\s+(?:kode|script|skrip|program|error)\b/,
  /perbaiki\s+(?:kode|koding|error\s+kode|script|skrip|bug)\b/,
  /buat(?:kan)?\s+query\s+(?:sql|database|mongo)/,
];

const EXPLICIT_EN: RegExp[] = [
  /\b(?:write|create|build|generate|make|develop)\s+(?:me\s+)?(?:a\s+|an\s+)?(?:program|code|script|app|application|software|website|algorithm|function|component|bot)\b/,
  /\b(?:can you|please|help me)\s+(?:code|program|write (?:code|a script))\b/,
  /\b(?:debug|fix the bug|fix this error in (?:my|the) code)\b/,
  /\bhow to (?:code|program)\b/,
];

/** "buatkan program ...": program bisa berarti rencana (program diet), jadi butuh petunjuk bahwa ini perangkat lunak. */
const PROGRAM_REQUEST = /(?:buat|bikin|tulis|rancang)(?:kan)?\s+(?:saya\s+|aku\s+)?(?:sebuah\s+)?program\b/;
const PROGRAM_HINT = wordRe([
  'komputer', 'software', 'kode', 'script', 'skrip', 'fungsi', 'algoritma', 'variabel', 'looping', 'loop', 'input',
  'output', 'database', 'terminal', 'cli', 'api', 'kalkulator', 'console', 'konsol', 'cetak', 'print',
]);

export function isCodingRequest(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  const raw = text.trim();
  if (raw.length < 3) return false;

  // Blok kode / potongan kode yang ditempel pengguna
  if (
    raw.includes('```') ||
    /(?:^|\n)\s*(?:def\s+\w+\s*\(|function\s+\w+\s*\(|const\s+\w+\s*=\s*(?:\(|async)|import\s+.+\s+from\s+['"]|class\s+\w+\s*[{(:]|#include\s*<|public\s+static\s+void)/.test(raw)
  ) {
    return true;
  }

  let lower = raw.toLowerCase();

  // "skrip/script" untuk video, film, dsb. bukan kode (kecuali ada bahasa pemrograman di pesan)
  if (/\b(?:skrip|script)\b/.test(lower) && MEDIA_CONTEXT.test(lower) && !STRONG_TECH.test(lower)) {
    lower = lower.replace(/\b(?:skrip|script)\b/g, ' ');
  }

  if (EXPLICIT_ID.some((re) => re.test(lower)) || EXPLICIT_EN.some((re) => re.test(lower))) return true;

  if (PROGRAM_REQUEST.test(lower) && (PROGRAM_HINT.test(lower) || STRONG_TECH.test(lower))) return true;

  // Bahasa pemrograman + kata kerja pemrograman
  if (STRONG_TECH.test(lower) && CODING_ACTION.test(lower)) return true;
  if (AMBIGUOUS_TECH.test(lower) && CODING_NOUN.test(lower) && CODING_ACTION.test(lower)) return true;

  return false;
}
