/**
 * Membaca isi berkas lampiran menjadi teks agar bisa dipahami AI.
 * Berjalan sepenuhnya di browser (berkas tidak dikirim ke server mana pun untuk dibaca):
 *  - PDF               : pdfjs-dist (dimuat saat dibutuhkan saja)
 *  - DOCX / XLSX / PPTX: pembaca ZIP + XML tanpa pustaka tambahan (DecompressionStream bawaan browser)
 *  - ODT / ODS / ODP   : sama, dari content.xml
 *  - TXT, CSV, JSON, kode, dsb.: dibaca sebagai teks
 *  - ZIP               : daftar isi + isi berkas teks di dalamnya
 */
import { detectFileKind, fileExtension, type FileKind } from './fileType';

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
/**
 * Batas teks per berkas yang diteruskan ke AI (±80 ribu token). Dokumen yang lebih panjang tetap dibaca sampai batas ini
 * dan ditandai "dipotong" dengan jujur; jendela konteks model memang terbatas, tetapi obrolannya sendiri tidak.
 */
export const MAX_DOC_CHARS = 240_000;

const MAX_ENTRY_BYTES = 40 * 1024 * 1024; // batas isi satu entri ZIP setelah dibuka (anti "zip bomb")
const MAX_ZIP_ENTRIES = 5000;
const MAX_PDF_PAGES = 500;
const TEXT_READ_BYTES = 1024 * 1024;

export interface FileReadResult {
  kind: FileKind;
  /** Teks hasil bacaan. Kosong bila isi tidak dapat dibaca. */
  text: string;
  truncated: boolean;
  /** Jumlah halaman / slide / lembar / berkas di dalam arsip. */
  pages?: number;
  /** Penjelasan singkat untuk pengguna bila ada kendala atau catatan. */
  note?: string;
}

/* ------------------------------ Pembaca ZIP ------------------------------ */

interface ZipEntry {
  name: string;
  method: number;
  compSize: number;
  size: number;
  offset: number;
}

async function readZipDirectory(blob: Blob): Promise<ZipEntry[]> {
  const tailSize = Math.min(blob.size, 22 + 0xffff);
  const tail = new Uint8Array(await blob.slice(blob.size - tailSize).arrayBuffer());
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 0x05 && tail[i + 3] === 0x06) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Berkas bukan ZIP/Office yang valid atau rusak.');

  const dv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  const total = dv.getUint16(eocd + 10, true);
  const cdSize = dv.getUint32(eocd + 12, true);
  const cdOffset = dv.getUint32(eocd + 16, true);
  if (total === 0xffff || cdOffset === 0xffffffff || cdSize === 0xffffffff) {
    throw new Error('Arsip ZIP64 (sangat besar) belum didukung.');
  }

  const cd = new Uint8Array(await blob.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  const cdv = new DataView(cd.buffer, cd.byteOffset, cd.byteLength);
  const decoder = new TextDecoder('utf-8');
  const entries: ZipEntry[] = [];
  let p = 0;
  while (p + 46 <= cd.length && entries.length < MAX_ZIP_ENTRIES) {
    if (cdv.getUint32(p, true) !== 0x02014b50) break;
    const method = cdv.getUint16(p + 10, true);
    const compSize = cdv.getUint32(p + 20, true);
    const size = cdv.getUint32(p + 24, true);
    const nameLen = cdv.getUint16(p + 28, true);
    const extraLen = cdv.getUint16(p + 30, true);
    const commentLen = cdv.getUint16(p + 32, true);
    const offset = cdv.getUint32(p + 42, true);
    const name = decoder.decode(cd.subarray(p + 46, p + 46 + nameLen));
    entries.push({ name, method, compSize, size, offset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function readZipEntry(blob: Blob, entry: ZipEntry, maxBytes = MAX_ENTRY_BYTES): Promise<Uint8Array> {
  if (entry.size > maxBytes) throw new Error('Isi berkas di dalam arsip terlalu besar.');
  const head = new DataView(await blob.slice(entry.offset, entry.offset + 30).arrayBuffer());
  if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50) throw new Error('Arsip ZIP rusak.');
  const start = entry.offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const raw = blob.slice(start, start + entry.compSize);

  if (entry.method === 0) return new Uint8Array(await raw.arrayBuffer());
  if (entry.method !== 8) throw new Error('Metode kompresi arsip ini belum didukung.');
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Browser ini belum bisa membuka dokumen Office. Perbarui browser atau kirim sebagai PDF.');
  }

  const reader = raw.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error('Isi berkas di dalam arsip terlalu besar.');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

async function readEntryText(blob: Blob, entries: ZipEntry[], name: string): Promise<string | null> {
  const entry = entries.find((e) => e.name === name);
  if (!entry) return null;
  const bytes = await readZipEntry(blob, entry);
  return new TextDecoder('utf-8').decode(bytes).replace(/^﻿/, '');
}

/* ------------------------------- Pembantu XML ------------------------------- */

const NAMED_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeXml(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, g: string) => {
    if (g[0] === '#') {
      const code = g[1] === 'x' || g[1] === 'X' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      try {
        return String.fromCodePoint(code);
      } catch {
        return '';
      }
    }
    return NAMED_ENTITIES[g.toLowerCase()] ?? m;
  });
}

function xmlAttr(tag: string, name: string): string | undefined {
  const m = new RegExp(`\\b${name.replace(':', '\\:')}="([^"]*)"`).exec(tag);
  return m ? decodeXml(m[1]) : undefined;
}

/** Gabungkan semua <tagName>teks</tagName> di dalam potongan XML. */
function joinTextNodes(xml: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g');
  let out = '';
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) out += decodeXml(m[1]);
  return out;
}

function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, 'en', { numeric: true });
}

/* --------------------------------- DOCX --------------------------------- */

function docxParagraph(p: string): string {
  const style = /<w:pStyle\s+w:val="([^"]+)"/.exec(p)?.[1] || '';
  let prefix = '';
  const h = /^Heading([1-6])$/i.exec(style);
  if (h) prefix = `${'#'.repeat(Number(h[1]))} `;
  else if (/^Title$/i.test(style)) prefix = '# ';
  else if (/^List/i.test(style) || /<w:numPr>/.test(p)) prefix = '- ';

  let text = '';
  const re = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br\b[^>]*\/>|<w:cr\s*\/>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(p)) !== null) {
    if (m[1] !== undefined) text += decodeXml(m[1]);
    else if (m[0].startsWith('<w:tab')) text += '\t';
    else text += '\n';
  }
  text = text.replace(/\s+$/g, '');
  return text ? prefix + text : '';
}

function extractDocxXml(xml: string): string {
  interface Tbl {
    rows: string[];
    cells: string[];
    cell: string[] | null;
  }
  const out: string[] = [];
  const stack: Tbl[] = [];
  const add = (text: string) => {
    const top = stack[stack.length - 1];
    if (top && top.cell) top.cell.push(text);
    else out.push(text);
  };

  const token = /<w:tbl>|<\/w:tbl>|<w:tr[\s>]|<\/w:tr>|<w:tc[\s>]|<\/w:tc>|<w:p[\s>][\s\S]*?<\/w:p>/g;
  let m: RegExpExecArray | null;
  while ((m = token.exec(xml)) !== null) {
    const t = m[0];
    const top = stack[stack.length - 1];
    if (t === '<w:tbl>') {
      stack.push({ rows: [], cells: [], cell: null });
    } else if (t === '</w:tbl>') {
      const tb = stack.pop();
      if (tb) add(tb.rows.filter(Boolean).join(stack.length ? ' ; ' : '\n'));
    } else if (t.startsWith('<w:tr')) {
      if (top) top.cells = [];
    } else if (t === '</w:tr>') {
      if (top) {
        const row = top.cells.join(' | ').trim();
        if (row.replace(/[|\s]/g, '')) top.rows.push(row);
        top.cells = [];
      }
    } else if (t.startsWith('<w:tc')) {
      if (top) top.cell = [];
    } else if (t === '</w:tc>') {
      if (top && top.cell) {
        top.cells.push(top.cell.join(' ').replace(/\s+/g, ' ').trim());
        top.cell = null;
      }
    } else {
      const para = docxParagraph(t);
      if (para) add(para);
    }
  }
  return out.join('\n');
}

async function readDocx(blob: Blob): Promise<FileReadResult> {
  const entries = await readZipDirectory(blob);
  const xml = await readEntryText(blob, entries, 'word/document.xml');
  if (xml === null) throw new Error('Berkas Word ini tidak memiliki isi dokumen yang dapat dibaca.');
  const text = extractDocxXml(xml);
  return { kind: 'word', ...capText(text) };
}

/* --------------------------------- XLSX --------------------------------- */

function columnIndex(ref: string): number {
  const letters = /^[A-Za-z]+/.exec(ref)?.[0].toUpperCase() ?? '';
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function parseSharedStrings(xml: string): string[] {
  const out: string[] = [];
  const re = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    out.push(joinTextNodes(m[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, ''), 't'));
  }
  return out;
}

function cleanNumber(v: string): string {
  const n = Number(v);
  if (!v.trim() || !Number.isFinite(n)) return v;
  return String(parseFloat(n.toPrecision(12)));
}

/** ID format angka bawaan Excel yang berarti tanggal / waktu. */
const BUILTIN_DATE_FORMATS = new Set([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58,
]);

function isDateFormatCode(code: string): boolean {
  const stripped = code.replace(/"[^"]*"|\\.|\[[^\]]*\]|_.|\*./g, '');
  return /[ymdhs]/i.test(stripped);
}

/** Indeks gaya sel (atribut s) -> apakah berformat tanggal. */
function parseDateStyles(stylesXml: string | null): boolean[] {
  if (!stylesXml) return [];
  const custom = new Map<number, string>();
  for (const tag of stylesXml.match(/<numFmt\b[^>]*>/g) || []) {
    const id = Number(xmlAttr(tag, 'numFmtId'));
    if (Number.isFinite(id)) custom.set(id, xmlAttr(tag, 'formatCode') || '');
  }
  const cellXfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml)?.[1] || '';
  return (cellXfs.match(/<xf\b[^>]*>/g) || []).map((tag) => {
    const id = Number(xmlAttr(tag, 'numFmtId'));
    const code = custom.get(id);
    return code !== undefined ? isDateFormatCode(code) : BUILTIN_DATE_FORMATS.has(id);
  });
}

function excelSerialToString(serial: number, date1904: boolean): string {
  if (!Number.isFinite(serial) || serial < 0 || serial > 2958465) return String(serial);
  const days = Math.floor(serial);
  const ms = Math.round((serial - days) * 86_400_000);
  const base = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const iso = new Date(base + days * 86_400_000 + ms).toISOString();
  if (ms === 0) return iso.slice(0, 10);
  return days === 0 ? iso.slice(11, 19) : `${iso.slice(0, 10)} ${iso.slice(11, 19)}`;
}

interface SheetContext {
  shared: string[];
  dateStyles: boolean[];
  date1904: boolean;
}

function extractSheetRows(xml: string, ctx: SheetContext, maxRows: number, maxCols: number): string[] {
  const { shared, dateStyles, date1904 } = ctx;
  const rows: string[] = [];
  const rowRe = /<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g;
  let rm: RegExpExecArray | null;
  while ((rm = rowRe.exec(xml)) !== null && rows.length < maxRows) {
    const body = rm[1];
    if (!body) continue;
    const cells: string[] = [];
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cm: RegExpExecArray | null;
    let seq = 0;
    while ((cm = cellRe.exec(body)) !== null) {
      const attrs = cm[1];
      const inner = cm[2] ?? '';
      const ref = xmlAttr(attrs, 'r');
      const idx = ref ? columnIndex(ref) : seq;
      seq = idx + 1;
      if (idx < 0 || idx >= maxCols) continue;
      const type = xmlAttr(attrs, 't');
      let value = '';
      if (type === 'inlineStr') {
        value = joinTextNodes(inner, 't');
      } else {
        const raw = decodeXml(/<v>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? '');
        if (raw !== '') {
          if (type === 's') value = shared[Number(raw)] ?? '';
          else if (type === 'b') value = raw === '1' ? 'TRUE' : 'FALSE';
          else if (type === 'str' || type === 'e' || type === 'd') value = raw;
          else if (dateStyles[Number(xmlAttr(attrs, 's'))]) value = excelSerialToString(Number(raw), date1904);
          else value = cleanNumber(raw);
        } else {
          // Rumus tanpa nilai tersimpan: tampilkan rumusnya
          const formula = /<f\b[^>]*>([\s\S]+?)<\/f>/.exec(inner)?.[1];
          if (formula) value = `=${decodeXml(formula)}`;
        }
      }
      cells[idx] = value.replace(/\s*\n\s*/g, ' ').trim();
    }
    let last = cells.length - 1;
    while (last >= 0 && !cells[last]) last--;
    if (last < 0) continue;
    const line: string[] = [];
    for (let i = 0; i <= last; i++) line.push(cells[i] ?? '');
    rows.push(line.join(' | '));
  }
  return rows;
}

async function readXlsx(blob: Blob): Promise<FileReadResult> {
  const entries = await readZipDirectory(blob);
  const workbook = await readEntryText(blob, entries, 'xl/workbook.xml');
  if (workbook === null) throw new Error('Berkas Excel ini tidak memiliki lembar kerja yang dapat dibaca.');
  const relsXml = (await readEntryText(blob, entries, 'xl/_rels/workbook.xml.rels')) ?? '';
  const sharedXml = await readEntryText(blob, entries, 'xl/sharedStrings.xml');
  const ctx: SheetContext = {
    shared: sharedXml ? parseSharedStrings(sharedXml) : [],
    dateStyles: parseDateStyles(await readEntryText(blob, entries, 'xl/styles.xml')),
    date1904: /<workbookPr\b[^>]*date1904="(?:1|true)"/i.test(workbook),
  };

  const rels = new Map<string, string>();
  for (const tag of relsXml.match(/<Relationship\b[^>]*>/g) || []) {
    const id = xmlAttr(tag, 'Id');
    const target = xmlAttr(tag, 'Target');
    if (id && target) rels.set(id, target.startsWith('/') ? target.slice(1) : `xl/${target}`);
  }

  const sheets: Array<{ name: string; path: string }> = [];
  for (const tag of workbook.match(/<sheet\b[^>]*>/g) || []) {
    const name = xmlAttr(tag, 'name') || `Lembar ${sheets.length + 1}`;
    const rid = xmlAttr(tag, 'r:id');
    const path = (rid && rels.get(rid)) || `xl/worksheets/sheet${sheets.length + 1}.xml`;
    sheets.push({ name, path });
  }

  const parts: string[] = [];
  let used = 0;
  let truncated = false;
  for (const sheet of sheets.slice(0, 20)) {
    const xml = await readEntryText(blob, entries, sheet.path);
    if (xml === null) continue;
    const rows = extractSheetRows(xml, ctx, 2000, 80);
    const block = `## Lembar: ${sheet.name} (${rows.length} baris terbaca)\n${rows.join('\n')}`;
    parts.push(block);
    used += block.length;
    if (used > MAX_DOC_CHARS) {
      truncated = true;
      break;
    }
  }
  if (sheets.length > 20) truncated = true;
  const capped = capText(parts.join('\n\n'));
  return { kind: 'excel', ...capped, truncated: capped.truncated || truncated, pages: sheets.length };
}

/* --------------------------------- PPTX --------------------------------- */

function pptxParagraphs(xml: string): string[] {
  const clean = xml.replace(/<a:fld\b[\s\S]*?<\/a:fld>/g, '');
  const out: string[] = [];
  const re = /<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean)) !== null) {
    let text = '';
    const tok = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>|<a:br\b[^>]*\/>/g;
    let t: RegExpExecArray | null;
    while ((t = tok.exec(m[1])) !== null) text += t[1] !== undefined ? decodeXml(t[1]) : '\n';
    text = text.trim();
    if (text) out.push(text);
  }
  return out;
}

async function readPptx(blob: Blob): Promise<FileReadResult> {
  const entries = await readZipDirectory(blob);
  const slides = entries
    .filter((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e.name))
    .sort((a, b) => naturalCompare(a.name, b.name));
  if (slides.length === 0) throw new Error('Berkas PowerPoint ini tidak memiliki slide yang dapat dibaca.');

  // Catatan pembicara: petakan notesSlide -> slide lewat file rels
  const notesBySlide = new Map<string, string[]>();
  for (const n of entries.filter((e) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(e.name))) {
    const relName = n.name.replace('notesSlides/', 'notesSlides/_rels/') + '.rels';
    const rel = await readEntryText(blob, entries, relName);
    const slideTarget = rel && /Target="\.\.\/slides\/(slide\d+\.xml)"/.exec(rel)?.[1];
    if (!slideTarget) continue;
    const xml = await readEntryText(blob, entries, n.name);
    if (xml) notesBySlide.set(slideTarget, pptxParagraphs(xml));
  }

  const parts: string[] = [];
  let used = 0;
  let truncated = false;
  for (let i = 0; i < slides.length; i++) {
    const xml = await readEntryText(blob, entries, slides[i].name);
    if (xml === null) continue;
    const lines = pptxParagraphs(xml);
    const notes = notesBySlide.get(slides[i].name.split('/').pop() || '') || [];
    let block = `## Slide ${i + 1}\n${lines.join('\n') || '(tanpa teks)'}`;
    if (notes.length) block += `\nCatatan pembicara: ${notes.join(' ')}`;
    parts.push(block);
    used += block.length;
    if (used > MAX_DOC_CHARS) {
      truncated = i < slides.length - 1;
      break;
    }
  }
  const capped = capText(parts.join('\n\n'));
  return { kind: 'powerpoint', ...capped, truncated: capped.truncated || truncated, pages: slides.length };
}

/* ------------------------- OpenDocument (odt/ods/odp) ------------------------- */

function odfCellText(inner: string): string {
  return decodeXml(
    inner
      .replace(/<text:(?:tab|line-break)\s*\/>/g, ' ')
      .replace(/<text:s\b[^>]*\/>/g, ' ')
      .replace(/<\/text:p>/g, ' ')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function odfTableRows(tableXml: string): string[] {
  const rows: string[] = [];
  const rowRe = /<table:table-row\b[^>]*?(?:\/>|>([\s\S]*?)<\/table:table-row>)/g;
  let rm: RegExpExecArray | null;
  while ((rm = rowRe.exec(tableXml)) !== null && rows.length < 2000) {
    const body = rm[1];
    if (!body) continue;
    const cells: string[] = [];
    const cellRe = /<table:(?:covered-)?table-cell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/table:(?:covered-)?table-cell>)/g;
    let cm: RegExpExecArray | null;
    while ((cm = cellRe.exec(body)) !== null && cells.length < 80) {
      const text = odfCellText(cm[2] ?? '');
      const repeat = Math.min(Number(xmlAttr(cm[1], 'table:number-columns-repeated')) || 1, 50);
      for (let i = 0; i < repeat && cells.length < 80; i++) cells.push(text);
    }
    let last = cells.length - 1;
    while (last >= 0 && !cells[last]) last--;
    if (last >= 0) rows.push(cells.slice(0, last + 1).join(' | '));
  }
  return rows;
}

function odfToText(xml: string, kind: FileKind): { text: string; pages?: number } {
  let pages = 0;
  let s = xml
    .replace(/<office:(automatic-styles|font-face-decls|styles|scripts)\b[\s\S]*?<\/office:\1>/g, '')
    .replace(/<office:annotation\b[\s\S]*?<\/office:annotation>/g, '')
    .replace(/<text:(page-number|page-count|date|time|file-name)\b[\s\S]*?<\/text:\1>/g, '')
    .replace(/<text:(?:page-number|page-count|date|time|file-name)\b[^>]*\/>/g, '');

  s = s.replace(/<table:table\b([^>]*)>([\s\S]*?)<\/table:table>/g, (_m, attrs: string, body: string) => {
    const rows = odfTableRows(body);
    if (kind === 'excel') {
      pages++;
      return `\n\n## Lembar: ${xmlAttr(attrs, 'table:name') || pages}\n${rows.join('\n')}\n`;
    }
    return `\n${rows.join('\n')}\n`;
  });

  if (kind === 'powerpoint') {
    s = s.replace(/<draw:page(?=[\s>])[^>]*>/g, () => `\n\n## Slide ${++pages}\n`);
    s = s.replace(/<presentation:notes\b[^>]*>/g, '\nCatatan pembicara: ');
  }

  s = s
    .replace(/<text:h\b([^>]*)>/g, (_m, a: string) => `\n${'#'.repeat(Math.min(6, Number(xmlAttr(a, 'text:outline-level')) || 1))} `)
    .replace(/<text:list-item\b[^>]*>/g, '\n- ')
    .replace(/<text:tab\s*\/>/g, '\t')
    .replace(/<text:line-break\s*\/>/g, '\n')
    .replace(/<text:s\b([^>]*)\/>/g, (_m, a: string) => ' '.repeat(Math.min(Number(xmlAttr(a, 'text:c')) || 1, 8)))
    .replace(/<\/(?:text:p|text:h)>/g, '\n')
    .replace(/<[^>]+>/g, '');

  // Buang label catatan pembicara yang kosong
  s = decodeXml(s).replace(/\n?Catatan pembicara:[ \t]*(?=\n|$)/g, '');
  return { text: s, pages: pages || undefined };
}

async function readOpenDocument(blob: Blob, kind: FileKind): Promise<FileReadResult> {
  const entries = await readZipDirectory(blob);
  const xml = await readEntryText(blob, entries, 'content.xml');
  if (xml === null) throw new Error('Isi dokumen OpenDocument tidak ditemukan.');
  const { text, pages } = odfToText(xml, kind);
  return { kind, pages, ...capText(text) };
}

/* ----------------------------------- PDF ----------------------------------- */

let pdfjsPromise: Promise<any> | null = null;

function loadPdfjs(): Promise<any> {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const lib: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
      if (typeof window !== 'undefined') {
        const worker: any = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url');
        lib.GlobalWorkerOptions.workerSrc = worker.default;
      }
      return lib;
    })().catch((err) => {
      pdfjsPromise = null;
      throw err;
    });
  }
  return pdfjsPromise;
}

async function readPdf(blob: Blob): Promise<FileReadResult> {
  const pdfjs = await loadPdfjs();
  const data = new Uint8Array(await blob.arrayBuffer());
  let pdf: any;
  try {
    pdf = await pdfjs.getDocument({ data, isEvalSupported: false, verbosity: 0 }).promise;
  } catch (err: any) {
    if (err?.name === 'PasswordException') {
      return { kind: 'pdf', text: '', truncated: false, note: 'PDF ini dilindungi kata sandi, jadi isinya belum dapat dibaca.' };
    }
    throw new Error('PDF tidak dapat dibuka. Berkas mungkin rusak.');
  }

  const total: number = pdf.numPages;
  const limit = Math.min(total, MAX_PDF_PAGES);
  const pages: string[] = [];
  let used = 0;
  let readPages = 0;
  let truncated = total > limit;

  try {
    for (let p = 1; p <= limit; p++) {
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      const lines: string[] = [];
      let line = '';
      let lastY: number | null = null;
      let lastEnd = 0;
      for (const item of content.items as any[]) {
        if (typeof item.str !== 'string') continue;
        const x: number = item.transform?.[4] ?? 0;
        const y: number = item.transform?.[5] ?? 0;
        const h: number = item.height || 10;
        if (lastY !== null && Math.abs(y - lastY) > h * 0.6) {
          if (line.trim()) lines.push(line.trim());
          line = '';
          lastEnd = 0;
        } else if (line && x - lastEnd > h * 0.25 && !line.endsWith(' ') && !item.str.startsWith(' ')) {
          line += ' ';
        }
        line += item.str;
        lastY = y;
        lastEnd = x + (item.width || 0);
        if (item.hasEOL) {
          if (line.trim()) lines.push(line.trim());
          line = '';
          lastY = null;
          lastEnd = 0;
        }
      }
      if (line.trim()) lines.push(line.trim());
      page.cleanup?.();

      const pageText = lines.join('\n');
      readPages = p;
      if (pageText) {
        const block = `## Halaman ${p}\n${pageText}`;
        pages.push(block);
        used += block.length;
      }
      if (used > MAX_DOC_CHARS) {
        truncated = truncated || p < total;
        break;
      }
    }
  } finally {
    pdf.destroy?.();
  }

  const joined = pages.join('\n\n');
  if (joined.replace(/\s/g, '').length < 20) {
    return {
      kind: 'pdf',
      text: '',
      truncated: false,
      pages: total,
      note: 'PDF ini tampaknya hasil pindaian (berisi gambar, bukan teks), jadi isinya belum dapat dibaca.',
    };
  }
  const capped = capText(joined);
  return { kind: 'pdf', ...capped, truncated: capped.truncated || truncated, pages: total || readPages };
}

/* ------------------------------ Teks & arsip ZIP ------------------------------ */

function capText(raw: string): { text: string; truncated: boolean } {
  let text = raw
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\u0000/g, '')
    .trim();
  if (text.length <= MAX_DOC_CHARS) return { text, truncated: false };
  const cut = text.lastIndexOf('\n', MAX_DOC_CHARS);
  text = text.slice(0, cut > MAX_DOC_CHARS * 0.8 ? cut : MAX_DOC_CHARS).trimEnd();
  return { text, truncated: true };
}

function looksLikeText(bytes: Uint8Array): boolean {
  const n = Math.min(bytes.length, 4096);
  if (n === 0) return true;
  let odd = 0;
  for (let i = 0; i < n; i++) {
    const b = bytes[i];
    if (b === 0) return false;
    if (b < 7 || (b > 13 && b < 32 && b !== 27)) odd++;
  }
  return odd / n < 0.05;
}

async function readPlainText(blob: Blob, kind: FileKind): Promise<FileReadResult> {
  const bytes = new Uint8Array(await blob.slice(0, TEXT_READ_BYTES).arrayBuffer());
  if (!looksLikeText(bytes)) {
    return { kind, text: '', truncated: false, note: 'Isi berkas ini bukan teks biasa sehingga belum dapat dibaca.' };
  }
  const text = new TextDecoder('utf-8').decode(bytes).replace(/^﻿/, '');
  const capped = capText(text);
  return { kind, text: capped.text, truncated: capped.truncated || blob.size > TEXT_READ_BYTES };
}

const SKIP_IN_ZIP = /(^|\/)(node_modules|\.git|__MACOSX|dist|build|\.next|\.cache|coverage|vendor)\//i;

async function readZipArchive(blob: Blob): Promise<FileReadResult> {
  const entries = (await readZipDirectory(blob)).filter((e) => !e.name.endsWith('/'));
  const visible = entries.filter((e) => !SKIP_IN_ZIP.test(e.name) && !/(^|\/)\.DS_Store$/.test(e.name));

  const lines = visible.slice(0, 300).map((e) => `- ${e.name} (${e.size} B)`);
  let text = `Isi arsip (${visible.length} berkas${entries.length > visible.length ? `, ${entries.length - visible.length} berkas bawaan seperti node_modules/.git disembunyikan` : ''}):\n${lines.join('\n')}`;
  if (visible.length > 300) text += `\n... dan ${visible.length - 300} berkas lainnya`;

  const priority = (name: string) =>
    /(^|\/)(readme|package\.json|pyproject\.toml|requirements\.txt|tsconfig\.json)/i.test(name) ? 0 : 1;
  const readable = visible
    .filter((e) => {
      const kind = detectFileKind(e.name);
      return (kind === 'text' || kind === 'code' || kind === 'data' || kind === 'csv') && e.size <= 200 * 1024;
    })
    .sort((a, b) => priority(a.name) - priority(b.name) || naturalCompare(a.name, b.name));

  let truncated = false;
  for (const e of readable) {
    if (text.length > MAX_DOC_CHARS) {
      truncated = true;
      break;
    }
    try {
      const body = new TextDecoder('utf-8').decode(await readZipEntry(blob, e, 200 * 1024));
      if (body.includes('\u0000')) continue;
      text += `\n\n--- ${e.name} ---\n${body}`;
    } catch {
      // lewati entri yang gagal dibuka
    }
  }
  const capped = capText(text);
  return { kind: 'archive', ...capped, truncated: capped.truncated || truncated, pages: visible.length };
}

/* --------------------------------- Pintu masuk --------------------------------- */

const LEGACY_NOTE: Record<string, string> = {
  doc: 'Format .doc lama belum dapat dibaca. Simpan ulang sebagai .docx atau PDF lalu lampirkan lagi.',
  xls: 'Format .xls lama belum dapat dibaca. Simpan ulang sebagai .xlsx atau .csv lalu lampirkan lagi.',
  ppt: 'Format .ppt lama belum dapat dibaca. Simpan ulang sebagai .pptx atau PDF lalu lampirkan lagi.',
  rtf: 'Format RTF belum dapat dibaca. Simpan ulang sebagai .docx atau PDF lalu lampirkan lagi.',
};

/**
 * Baca isi berkas menjadi teks untuk AI. Tidak pernah melempar error: kendala dikembalikan lewat `note`.
 * Gambar tidak dibaca di sini (gambar dikirim langsung ke AI sebagai gambar).
 */
export async function readFileForAI(file: File | Blob, name?: string, mime?: string): Promise<FileReadResult> {
  const fileName = name ?? (file as File).name ?? '';
  const type = mime ?? file.type;
  const kind = detectFileKind(fileName, type);
  const ext = fileExtension(fileName);

  try {
    switch (kind) {
      case 'pdf':
        return await readPdf(file);
      case 'word':
        if (ext === 'docx' || ext === 'docm' || ext === 'dotx') return await readDocx(file);
        if (ext === 'odt') return await readOpenDocument(file, kind);
        break;
      case 'excel':
        if (ext === 'xlsx' || ext === 'xlsm' || ext === 'xltx') return await readXlsx(file);
        if (ext === 'ods') return await readOpenDocument(file, kind);
        break;
      case 'powerpoint':
        if (ext === 'pptx' || ext === 'pptm' || ext === 'ppsx' || ext === 'potx') return await readPptx(file);
        if (ext === 'odp') return await readOpenDocument(file, kind);
        break;
      case 'csv':
      case 'text':
      case 'code':
      case 'data':
        return await readPlainText(file, kind);
      case 'archive':
        if (ext === 'zip') return await readZipArchive(file);
        return { kind, text: '', truncated: false, note: 'Arsip jenis ini belum bisa dibuka. Kirim sebagai .zip agar isinya terbaca.' };
      case 'audio':
      case 'video':
        return { kind, text: '', truncated: false, note: 'Isi audio/video tidak dapat dibaca. Luna hanya menerima nama dan ukuran berkas.' };
      case 'image':
        return { kind, text: '', truncated: false };
      default:
        return await readPlainText(file, kind);
    }
    return { kind, text: '', truncated: false, note: LEGACY_NOTE[ext] || 'Format berkas ini belum dapat dibaca.' };
  } catch (err: any) {
    console.warn('Gagal membaca berkas:', fileName, err);
    return {
      kind,
      text: '',
      truncated: false,
      note: err?.message || 'Berkas tidak dapat dibaca. Pastikan berkas tidak rusak lalu coba lagi.',
    };
  }
}
