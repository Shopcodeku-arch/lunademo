/**
 * Jenis berkas: dipakai bersama oleh pembaca dokumen (fileText.ts), ikon, dan kartu berkas.
 * Tidak bergantung pada React atau DOM supaya mudah diuji.
 */

export type FileKind =
  | 'pdf'
  | 'word'
  | 'excel'
  | 'powerpoint'
  | 'csv'
  | 'text'
  | 'code'
  | 'data'
  | 'archive'
  | 'image'
  | 'audio'
  | 'video'
  | 'other';

const EXT_GROUPS: Record<Exclude<FileKind, 'other'>, string[]> = {
  pdf: ['pdf'],
  word: ['doc', 'docx', 'docm', 'dot', 'dotx', 'odt', 'rtf', 'pages'],
  excel: ['xls', 'xlsx', 'xlsm', 'xlsb', 'xltx', 'ods', 'numbers'],
  powerpoint: ['ppt', 'pptx', 'pptm', 'pps', 'ppsx', 'potx', 'odp', 'key'],
  csv: ['csv', 'tsv'],
  text: ['txt', 'md', 'markdown', 'log', 'text', 'rst', 'tex'],
  code: [
    'js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'py', 'java', 'c', 'h', 'cpp', 'hpp', 'cc', 'cs', 'go', 'rs', 'php',
    'rb', 'swift', 'kt', 'kts', 'dart', 'lua', 'r', 'sql', 'sh', 'bash', 'zsh', 'bat', 'ps1', 'html', 'htm',
    'css', 'scss', 'sass', 'less', 'vue', 'svelte', 'scala', 'pl', 'gradle',
  ],
  data: ['json', 'jsonc', 'ndjson', 'geojson', 'xml', 'yml', 'yaml', 'toml', 'ini', 'env', 'conf', 'cfg', 'properties'],
  archive: ['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'ico', 'avif', 'heic', 'heif', 'tif', 'tiff'],
  audio: ['mp3', 'wav', 'ogg', 'oga', 'm4a', 'flac', 'aac', 'opus', 'wma'],
  video: ['mp4', 'mov', 'mkv', 'avi', 'webm', 'm4v', '3gp', 'wmv', 'flv'],
};

const EXT_TO_KIND = new Map<string, FileKind>();
for (const [kind, list] of Object.entries(EXT_GROUPS)) {
  for (const ext of list) EXT_TO_KIND.set(ext, kind as FileKind);
}

/** Ekstensi huruf kecil tanpa titik ('' bila tidak ada). */
export function fileExtension(name: string): string {
  const base = (name || '').split(/[\\/]/).pop() || '';
  const i = base.lastIndexOf('.');
  return i > 0 && i < base.length - 1 ? base.slice(i + 1).toLowerCase() : '';
}

export function detectFileKind(name: string, mime?: string): FileKind {
  const byExt = EXT_TO_KIND.get(fileExtension(name));
  if (byExt) return byExt;
  const m = (mime || '').toLowerCase();
  if (m === 'application/pdf') return 'pdf';
  if (m.startsWith('image/')) return 'image';
  if (m.startsWith('audio/')) return 'audio';
  if (m.startsWith('video/')) return 'video';
  if (m === 'application/json' || m.endsWith('+json') || m.endsWith('/xml') || m.endsWith('+xml')) return 'data';
  if (m === 'text/csv') return 'csv';
  if (m.startsWith('text/')) return 'text';
  if (m.includes('zip') || m.includes('compressed') || m.includes('tar')) return 'archive';
  if (m.includes('wordprocessingml') || m === 'application/msword') return 'word';
  if (m.includes('spreadsheetml') || m === 'application/vnd.ms-excel') return 'excel';
  if (m.includes('presentationml') || m === 'application/vnd.ms-powerpoint') return 'powerpoint';
  return 'other';
}

export interface FileKindMeta {
  /** Nama jenis dalam bahasa Indonesia. */
  label: string;
  /** Warna lencana pada ikon (sengaja tidak ada yang ungu). */
  color: string;
}

export const KIND_META: Record<FileKind, FileKindMeta> = {
  pdf: { label: 'Dokumen PDF', color: '#E5484D' },
  word: { label: 'Dokumen Word', color: '#2F74E8' },
  excel: { label: 'Lembar kerja', color: '#1E9E63' },
  powerpoint: { label: 'Presentasi', color: '#EA5A24' },
  csv: { label: 'Tabel CSV', color: '#1E9E63' },
  text: { label: 'Dokumen teks', color: '#7C8596' },
  code: { label: 'Berkas kode', color: '#0E9AA7' },
  data: { label: 'Berkas data', color: '#B7791F' },
  archive: { label: 'Arsip', color: '#8B5E34' },
  image: { label: 'Gambar', color: '#2D9CDB' },
  audio: { label: 'Audio', color: '#D2509A' },
  video: { label: 'Video', color: '#E04F5F' },
  other: { label: 'Berkas', color: '#7C8596' },
};

/** Teks pendek pada lencana ikon: DOC, XLS, PPT, PDF, ZIP, JSON, ... */
export function fileBadgeLabel(name: string, kind: FileKind): string {
  if (kind === 'word') return 'DOC';
  if (kind === 'excel') return 'XLS';
  if (kind === 'powerpoint') return 'PPT';
  if (kind === 'pdf') return 'PDF';
  const ext = fileExtension(name).toUpperCase();
  if (!ext) return kind === 'other' ? 'FILE' : KIND_META[kind].label.slice(0, 3).toUpperCase();
  return ext.slice(0, 4);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

/** Satuan hitung halaman sesuai jenis berkas. */
export function pageUnit(kind: FileKind): string {
  if (kind === 'powerpoint') return 'slide';
  if (kind === 'excel') return 'lembar';
  if (kind === 'archive') return 'berkas';
  return 'halaman';
}
