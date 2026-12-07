/**
 * Pemecah & penyiap Markdown untuk pesan chat (tanpa React, supaya mudah diuji).
 *
 * - splitMarkdownParts: memisahkan teks biasa dan blok kode (``` atau ~~~), termasuk blok yang belum
 *   selesai ditulis saat streaming.
 * - prepareTextPart: merapikan satu potongan teks sebelum dirender (tanda ** / == yang belum tertutup saat
 *   streaming, sintaks ==sorot==, dan penebalan kata kunci dari pertanyaan pengguna).
 */

import { sanitizeFilePath } from './filePath';

export type MdPart =
  | { type: 'text'; text: string }
  | {
      type: 'code';
      language: string;
      text: string;
      open: boolean;
      /** Jalur berkas bila blok ini ditandai sebagai berkas: ```html file="index.html" (atau ```html:index.html). */
      file?: string;
      /** Pagar pembuka (mis. "```" atau "````"); hanya diisi untuk blok yang belum tertutup. */
      marker?: string;
    };

/**
 * Pembuka blok kode: ``` atau ~~~ + info bahasa opsional. Bahasa boleh berisi simbol (c++, c#, objective-c).
 * Untuk ``` info tidak boleh memuat backtick lagi (aturan CommonMark), sehingga baris seperti
 * "```kode``` di tengah kalimat" tidak dianggap pembuka blok. Indentasi dibolehkan karena model sering
 * menaruh blok kode di dalam butir daftar.
 */
const FENCE_OPEN = /^([ \t]*)(?:(`{3,})[ \t]*([^\s`]*)([^`]*)|(~{3,})[ \t]*([^\s~]*)(.*))$/;

const FILE_ATTR = /(?:^|\s)(?:file(?:name)?|path|title|name)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"']+))/i;

/**
 * Baca info string pembuka blok kode. Mengenali:
 *   ```html file="index.html"   ```js filename=app.js   ```py title="main.py"   ```html:index.html
 * Mengembalikan bahasa (huruf kecil) dan jalur berkas yang sudah dibersihkan (bila ada).
 */
export function parseFenceInfo(langToken: string, rest: string): { language: string; file?: string } {
  let language = langToken;
  let file: string | undefined;

  const attr = FILE_ATTR.exec(rest || '');
  if (attr) file = sanitizeFilePath(attr[1] || attr[2] || attr[3]) || undefined;

  // bentuk "bahasa:jalur" (hanya bila jalurnya tampak seperti berkas: ada titik atau garis miring)
  const colon = language.indexOf(':');
  if (colon > 0) {
    const maybe = language.slice(colon + 1);
    if (/[./]/.test(maybe)) {
      if (!file) file = sanitizeFilePath(maybe) || undefined;
      language = language.slice(0, colon);
    }
  }
  return { language: language.toLowerCase(), file };
}

/**
 * Penutup: baris yang hanya berisi pagar. Pagar yang menempel di ujung baris kode ("}```") juga diterima
 * karena model kadang menuliskannya begitu.
 */
const FENCE_CLOSE = /^(.*?)(`{3,}|~{3,})[ \t]*$/;

/** Pagar penutup yang baru tertulis sebagian ("`" atau "``") di ujung blok yang sedang streaming. */
const PARTIAL_CLOSE = /^[ \t]*[`~]{1,2}[ \t]*$/;

export function splitMarkdownParts(raw: string): MdPart[] {
  const content = raw.includes('\r') ? raw.replace(/\r\n?/g, '\n') : raw;
  const parts: MdPart[] = [];
  let buf: string[] = [];
  let fence: { char: string; len: number; lang: string; indent: number; file?: string } | null = null;

  const flushText = () => {
    if (!buf.length) return;
    const text = buf.join('\n');
    buf = [];
    if (text.trim()) parts.push({ type: 'text', text });
  };

  const dedent = (line: string, indent: number) => {
    let i = 0;
    while (i < indent && (line[i] === ' ' || line[i] === '\t')) i++;
    return line.slice(i);
  };

  for (const line of content.split('\n')) {
    if (!fence) {
      const m = FENCE_OPEN.exec(line);
      if (m) {
        flushText();
        const marker = m[2] || m[5] || '```';
        const info = parseFenceInfo(m[3] ?? m[6] ?? '', m[4] ?? m[7] ?? '');
        fence = {
          char: marker[0],
          len: marker.length,
          lang: info.language,
          indent: m[1].length,
          file: info.file,
        };
      } else {
        buf.push(line);
      }
      continue;
    }

    const close = FENCE_CLOSE.exec(line);
    if (close && close[2][0] === fence.char && close[2].length >= fence.len) {
      if (close[1].trim()) buf.push(dedent(close[1], fence.indent).replace(/\s+$/, ''));
      parts.push({ type: 'code', language: fence.lang, text: buf.join('\n'), open: false, ...(fence.file ? { file: fence.file } : {}) });
      buf = [];
      fence = null;
      continue;
    }
    buf.push(dedent(line, fence.indent));
  }

  if (fence) {
    // Blok belum ditutup (streaming): tampilkan apa adanya, tanpa pagar penutup yang baru separuh tertulis
    if (buf.length && PARTIAL_CLOSE.test(buf[buf.length - 1])) buf.pop();
    parts.push({
      type: 'code',
      language: fence.lang,
      text: buf.join('\n'),
      open: true,
      marker: fence.char.repeat(fence.len),
      ...(fence.file ? { file: fence.file } : {}),
    });
  } else {
    flushText();
  }
  return parts;
}

/* ------------------------------------------------------------------ */
/* Penyiapan teks biasa                                                */
/* ------------------------------------------------------------------ */

const CODE_SPAN = /`[^`\n]*`/g;
const withoutCodeSpans = (s: string) => s.replace(CODE_SPAN, '');

/**
 * Saat streaming, pasangan ** atau == yang belum tertutup ditutup sementara supaya gaya tebal/sorotan
 * langsung terlihat. Isi `kode inline` (mis. `**kwargs`, `a == b`) tidak ikut dihitung.
 */
function closeDanglingMarks(text: string): string {
  const plain = withoutCodeSpans(text);
  let out = text;
  if ((plain.match(/\*\*/g) || []).length % 2 === 1) out += '**';
  const opens = (plain.match(/(?<!=)==(?=[^\s=])/g) || []).length;
  const closes = (plain.match(/(?<=[^\s=])==(?!=)/g) || []).length;
  if (opens > closes) out += '==';
  return out;
}

/** ==teks== diperlakukan seperti **teks** (lolos sanitasi HTML). Perbandingan seperti "a == b" dan isi `kode` tidak diubah. */
function applyHighlightMarks(text: string): string {
  if (!text.includes('==')) return text;
  return text
    .split(/(`[^`\n]*`)/)
    .map((seg, i) => (i % 2 === 1 ? seg : seg.replace(/(?<!=)==(?=[^\s=])([^=\n]*?[^\s=])==(?!=)/g, '**$1**')))
    .join('');
}

const STOPWORDS = new Set([
  'apa', 'apakah', 'siapa', 'bagaimana', 'kenapa', 'mengapa', 'kapan', 'dimana',
  'tolong', 'coba', 'bisa', 'mohon', 'jelaskan', 'buatkan', 'buat', 'cara', 'tips',
  'trik', 'tutorial', 'yang', 'di', 'ke', 'dari', 'pada', 'untuk', 'dengan', 'dan',
  'atau', 'ini', 'itu', 'tersebut', 'adalah', 'yaitu', 'yakni', 'saya', 'aku',
  'kamu', 'anda', 'luna', 'tentang', 'seperti', 'ada', 'tidak', 'bukan', 'dalam',
  'akan', 'sudah', 'telah', 'sedang', 'harus', 'lagi', 'saja', 'jika', 'bila',
  'halo', 'hai', 'hello', 'terima', 'kasih', 'makasih', 'gimoy', 'studio',
  'what', 'how', 'why', 'when', 'where', 'who', 'please', 'can', 'the', 'a',
  'an', 'in', 'on', 'at', 'to', 'for', 'with', 'and', 'or', 'is', 'are',
]);

/** Kata kunci dari pertanyaan pengguna (≥4 huruf, bukan kata umum). Maksimal 4 supaya jawaban tidak penuh sorotan. */
export function extractQuestionKeywords(question?: string): string[] {
  if (!question) return [];
  const words = question
    .toLowerCase()
    .replace(/[^\w\sÀ-ɏ]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w));
  return Array.from(new Set(words)).slice(0, 4);
}

/** Menebalkan kemunculan pertama kata kunci pada baris teks biasa (bukan kode, tautan, judul, atau tabel). */
function highlightKeyword(text: string, keyword: string): string {
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const alreadyBold = new RegExp(`\\*\\*[^\\*]*${escaped}[^\\*]*\\*\\*`, 'i');
  if (alreadyBold.test(text)) return text;

  const wordRegex = new RegExp(`(^|[^\\p{L}\\p{N}_])(${escaped})(?![\\p{L}\\p{N}_])`, 'iu');
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(#{1,6}\s|\||>)/.test(line) || /[`]|\]\(|https?:|\*\*|==/.test(line)) continue;
    if (wordRegex.test(line)) {
      lines[i] = line.replace(wordRegex, '$1**$2**');
      break;
    }
  }
  return lines.join('\n');
}

export function prepareTextPart(text: string, streaming: boolean, keywords: readonly string[]): string {
  let out = streaming ? closeDanglingMarks(text) : text;
  out = applyHighlightMarks(out);
  for (const kw of keywords) out = highlightKeyword(out, kw);
  return out;
}
