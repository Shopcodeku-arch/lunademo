/**
 * Berkas & proyek buatan Luna (tanpa React/DOM, mudah diuji): mengumpulkan blok berpenanda `file="..."` dari jawaban,
 * menyiapkan pratinjau HTML/SVG yang aman, dan membuat Blob unduhan (teks apa adanya, atau Word/PDF/Excel dari Markdown/CSV).
 */
import { splitMarkdownParts } from './markdownParts';
import type { MdPart } from './markdownParts';
import { baseName, convertedKind, downloadName, extName, languageForPath, mimeForPath, zipNameFor } from './filePath';
import { createZip } from './zipWriter';

export interface LunaFile {
  path: string;
  language: string;
  text: string;
  /** Blok masih ditulis (streaming). */
  open: boolean;
}

/** Semua blok berkas dalam urutan tampil (jalur yang sama bisa muncul lebih dari sekali). */
export function filesFromParts(parts: MdPart[]): LunaFile[] {
  const out: LunaFile[] = [];
  for (const p of parts) {
    if (p.type !== 'code' || !p.file) continue;
    out.push({
      path: p.file,
      language: p.language || languageForPath(p.file),
      text: p.text.replace(/\s+$/, ''),
      open: p.open,
    });
  }
  return out;
}

export function filesFromMarkdown(markdown: string): LunaFile[] {
  return filesFromParts(splitMarkdownParts(markdown));
}

/** Satu berkas per jalur: isi terakhir yang menang, urutan menurut kemunculan pertama. */
export function latestFiles(files: LunaFile[]): LunaFile[] {
  // Map mempertahankan urutan kemunculan pertama, sedangkan set() menimpa isinya dengan yang terbaru
  const byPath = new Map<string, LunaFile>();
  for (const f of files) byPath.set(f.path, f);
  return Array.from(byPath.values());
}

const encoder = new TextEncoder();
export const byteLength = (text: string) => encoder.encode(text).length;

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0).replace('.', ',')} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

export function lineCount(text: string): number {
  return text ? text.split('\n').length : 0;
}

export interface ProjectInfo {
  count: number;
  zipName: string;
  totalBytes: number;
  /** Masih ada blok berkas yang sedang ditulis. */
  writing: boolean;
}

export function projectInfo(all: LunaFile[]): ProjectInfo {
  const files = latestFiles(all);
  return {
    count: files.length,
    zipName: zipNameFor(files.map((f) => f.path)),
    totalBytes: files.reduce((a, f) => a + byteLength(f.text), 0),
    writing: all.some((f) => f.open),
  };
}

/** Label jenis berkas untuk kartu ("HTML", "Word", "PDF", "Excel", "CSS", …). */
export function kindLabel(path: string): string {
  const conv = convertedKind(path);
  if (conv === 'docx') return 'Word';
  if (conv === 'pdf') return 'PDF';
  if (conv === 'xlsx') return 'Excel';
  const ext = extName(path);
  const names: Record<string, string> = {
    html: 'HTML', htm: 'HTML', css: 'CSS', js: 'JavaScript', jsx: 'React JSX', ts: 'TypeScript', tsx: 'React TSX',
    json: 'JSON', md: 'Markdown', txt: 'Teks', csv: 'CSV', svg: 'SVG', py: 'Python', php: 'PHP', java: 'Java',
    sql: 'SQL', sh: 'Shell', yml: 'YAML', yaml: 'YAML', xml: 'XML', vue: 'Vue', go: 'Go', rs: 'Rust',
  };
  return names[ext] || (ext ? ext.toUpperCase() : 'Berkas');
}

/* ------------------------------------------------------------------ pratinjau */

/** Selesaikan jalur relatif `ref` terhadap folder berkas HTML; null bila keluar dari akar proyek. */
export function resolveRelative(fromPath: string, ref: string): string | null {
  let r = ref.trim().split(/[?#]/)[0];
  if (!r || /^[a-z][a-z0-9+.-]*:/i.test(r) || r.startsWith('//')) return null; // URL absolut (http:, data:, //cdn)
  const dir = fromPath.includes('/') ? fromPath.slice(0, fromPath.lastIndexOf('/')) : '';
  const segments = r.startsWith('/') ? [] : dir ? dir.split('/') : [];
  r = r.replace(/^\/+/, '');
  for (const part of r.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!segments.length) return null;
      segments.pop();
    } else segments.push(part);
  }
  return segments.join('/') || null;
}

function findFile(files: LunaFile[], fromPath: string, ref: string): LunaFile | undefined {
  const resolved = resolveRelative(fromPath, ref);
  if (resolved) {
    const exact = files.find((f) => f.path === resolved);
    if (exact) return exact;
  }
  // cadangan: nama berkas yang sama bila hanya satu kandidat (mis. href="/style.css" padahal ada di folder)
  const name = baseName(ref.split(/[?#]/)[0]);
  const same = files.filter((f) => baseName(f.path) === name);
  return same.length === 1 ? same[0] : undefined;
}

const attr = (tag: string, name: string): string | undefined => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3]) : undefined;
};

/** Tempelkan CSS/JS berkas lain pada proyek yang sama ke dalam HTML supaya pratinjau berdiri sendiri. */
export function inlineLocalAssets(html: string, from: LunaFile, files: LunaFile[]): string {
  let out = html.replace(/<link\b[^>]*>/gi, (tag) => {
    const rel = (attr(tag, 'rel') || '').toLowerCase();
    const href = attr(tag, 'href');
    if (!rel.includes('stylesheet') || !href) return tag;
    const target = findFile(files, from.path, href);
    if (!target || extName(target.path) !== 'css') return tag;
    return `<style data-luna-src="${target.path.replace(/"/g, '')}">\n${target.text.replace(/<\/style/gi, '<\\/style')}\n</style>`;
  });
  out = out.replace(/<script\b([^>]*)>\s*<\/script>/gi, (whole, attrs: string) => {
    const src = attr(` ${attrs}`, 'src');
    if (!src) return whole;
    const type = (attr(` ${attrs}`, 'type') || '').toLowerCase();
    if (type === 'module') return whole; // modul dengan import relatif tidak bisa disatukan dengan aman
    const target = findFile(files, from.path, src);
    if (!target || !/^(js|mjs)$/.test(extName(target.path))) return whole;
    return `<script data-luna-src="${target.path.replace(/"/g, '')}">\n${target.text.replace(/<\/script/gi, '<\\/script')}\n</script>`;
  });
  return out;
}

/** Dokumen untuk iframe `srcdoc` (di-sandbox tanpa same-origin oleh komponen). */
export function previewDocument(file: LunaFile, all: LunaFile[]): string {
  const ext = extName(file.path);
  if (ext === 'svg') {
    return (
      '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;min-height:100%;background:#fff}' +
      'body{display:flex;align-items:center;justify-content:center;padding:12px;box-sizing:border-box}svg{max-width:100%;height:auto}</style></head><body>' +
      file.text +
      '</body></html>'
    );
  }
  const html = inlineLocalAssets(file.text, file, latestFiles(all));
  return /<!doctype|<html[\s>]/i.test(html) ? html : `<!doctype html><html><head><meta charset="utf-8"></head><body>${html}</body></html>`;
}

/* ------------------------------------------------------------------ unduhan */

export interface BuiltFile {
  blob: Blob;
  name: string;
}

const stem = (path: string) => baseName(path).replace(/\.[^.]+$/, '') || 'dokumen';

/** Isi berkas sebagai byte/Blob: Word/PDF/Excel dibuat dari Markdown/CSV, selain itu teks UTF-8 apa adanya. */
export async function buildFileBlob(file: LunaFile): Promise<BuiltFile> {
  const kind = convertedKind(file.path);
  const name = downloadName(file.path);
  if (kind === 'docx') {
    const { markdownToDocx } = await import('./docxWriter');
    return { blob: await markdownToDocx(file.text), name };
  }
  if (kind === 'pdf') {
    const { markdownToPdf } = await import('./pdfWriter');
    return { blob: await markdownToPdf(file.text), name };
  }
  if (kind === 'xlsx') {
    const { csvToXlsx } = await import('./xlsxWriter');
    return { blob: await csvToXlsx(file.text, { sheetName: stem(file.path) }), name };
  }
  return { blob: new Blob([file.text], { type: `${mimeForPath(file.path)};charset=utf-8` }), name };
}

/** Seluruh proyek sebagai satu ZIP (Word/PDF/Excel di dalamnya juga sudah berformat sebenarnya). */
export async function buildZipBlob(all: LunaFile[]): Promise<BuiltFile> {
  const files = latestFiles(all);
  const inputs = [];
  for (const f of files) {
    if (convertedKind(f.path)) {
      const built = await buildFileBlob(f);
      inputs.push({ path: f.path, data: new Uint8Array(await built.blob.arrayBuffer()) });
    } else {
      inputs.push({ path: f.path, data: f.text });
    }
  }
  return { blob: await createZip(inputs), name: zipNameFor(files.map((f) => f.path)) };
}
