/**
 * Utilitas nama/jalur berkas untuk fitur "Luna membuat berkas" (tanpa DOM, bisa diuji di Node).
 */

/** Bersihkan jalur berkas dari model: aman untuk nama unduhan dan isi ZIP. null bila tidak valid. */
export function sanitizeFilePath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let p = String(raw)
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/\\/g, '/')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '')
    .replace(/\/{2,}/g, '/');
  p = p.replace(/^(?:\.\/)+/, '').replace(/^\/+/, '');
  if (!p || p.endsWith('/')) return null;
  const segments = p.split('/').map((s) => s.trim());
  if (segments.some((s) => !s || s === '.' || s === '..')) return null;
  if (segments.some((s) => s.length > 120)) return null;
  p = segments.join('/');
  if (p.length > 240) return null;
  return p;
}

export function baseName(path: string): string {
  const i = path.lastIndexOf('/');
  return i >= 0 ? path.slice(i + 1) : path;
}

export function extName(path: string): string {
  const name = baseName(path);
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
}

/** Berkas yang isinya ditulis model sebagai Markdown/CSV lalu diubah menjadi format dokumen saat diunduh. */
export type ConvertedKind = 'docx' | 'pdf' | 'xlsx';

export function convertedKind(path: string): ConvertedKind | null {
  const ext = extName(path);
  return ext === 'docx' || ext === 'pdf' || ext === 'xlsx' ? ext : null;
}

const MIME: Record<string, string> = {
  html: 'text/html',
  htm: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  mjs: 'text/javascript',
  jsx: 'text/javascript',
  ts: 'text/typescript',
  tsx: 'text/typescript',
  json: 'application/json',
  md: 'text/markdown',
  markdown: 'text/markdown',
  txt: 'text/plain',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  xml: 'application/xml',
  svg: 'image/svg+xml',
  yaml: 'text/yaml',
  yml: 'text/yaml',
  py: 'text/x-python',
  php: 'text/x-php',
  java: 'text/x-java-source',
  c: 'text/x-c',
  cpp: 'text/x-c++',
  go: 'text/x-go',
  rs: 'text/x-rust',
  sql: 'application/sql',
  sh: 'application/x-sh',
  bat: 'text/plain',
  ini: 'text/plain',
  env: 'text/plain',
  toml: 'text/plain',
  vue: 'text/plain',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
  zip: 'application/zip',
};

export function mimeForPath(path: string): string {
  return MIME[extName(path)] || 'text/plain';
}

/** Nama bahasa untuk label kotak kode, dari ekstensi. */
const LANG_BY_EXT: Record<string, string> = {
  js: 'javascript', mjs: 'javascript', jsx: 'jsx', ts: 'typescript', tsx: 'tsx', py: 'python', rb: 'ruby',
  php: 'php', java: 'java', kt: 'kotlin', go: 'go', rs: 'rust', c: 'c', cpp: 'c++', cs: 'c#', h: 'c',
  html: 'html', htm: 'html', css: 'css', scss: 'scss', json: 'json', md: 'markdown', yml: 'yaml', yaml: 'yaml',
  sql: 'sql', sh: 'bash', bat: 'batch', xml: 'xml', svg: 'svg', vue: 'vue', csv: 'csv', txt: 'text',
  docx: 'dokumen', pdf: 'dokumen', xlsx: 'tabel',
};

export function languageForPath(path: string, fallback = ''): string {
  return LANG_BY_EXT[extName(path)] || fallback || 'text';
}

/** Berkas yang bisa dipratinjau langsung di halaman (disandbox). */
export function isPreviewable(path: string): boolean {
  const ext = extName(path);
  return ext === 'html' || ext === 'htm' || ext === 'svg';
}

/** Nama ZIP dari folder bersama semua berkas (mis. "toko-online/…" -> "toko-online.zip"), atau cadangan. */
export function zipNameFor(paths: string[], fallback = 'proyek-luna'): string {
  const firstSegments = new Set(paths.map((p) => (p.includes('/') ? p.split('/')[0] : '')));
  let base = fallback;
  if (firstSegments.size === 1) {
    const only = Array.from(firstSegments)[0];
    if (only) base = only;
  }
  base = base.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'proyek-luna';
  return `${base}.zip`;
}

/** Nama yang aman untuk berkas unduhan di perangkat (tanpa folder). */
export function downloadName(path: string): string {
  return baseName(path).replace(/[^\p{L}\p{N}._ -]+/gu, '_') || 'berkas-luna';
}
