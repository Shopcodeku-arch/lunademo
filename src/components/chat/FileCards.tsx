import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Copy, Download, Eye, EyeOff, FolderArchive, Loader2, Maximize2, RefreshCw, X } from 'lucide-react';
import { FileTypeIcon } from '../FileTypeIcon';
import { copyText } from '../../utils/clipboard';
import { downloadFromUrl } from '../../utils/download';
import { baseName, convertedKind, isPreviewable } from '../../utils/filePath';
import {
  buildFileBlob,
  buildZipBlob,
  byteLength,
  formatSize,
  kindLabel,
  lineCount,
  previewDocument,
} from '../../utils/lunaFiles';
import type { LunaFile } from '../../utils/lunaFiles';
import { CodeBody } from './CodeBody';

const BTN =
  'flex items-center gap-1.5 rounded-lg border border-neutral-700/60 bg-neutral-800/80 px-2.5 py-1 text-[11px] font-medium text-neutral-300 transition-colors hover:bg-neutral-700 hover:text-white active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-neutral-800/80 disabled:hover:text-neutral-300';

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  void downloadFromUrl(url, name);
  window.setTimeout(() => URL.revokeObjectURL(url), 15_000);
}

/** Dokumen pratinjau di kotak terisolasi: tanpa same-origin, jadi tidak bisa menyentuh data aplikasi/akun. */
const PreviewFrame: React.FC<{ doc: string; title: string; className: string }> = ({ doc, title, className }) => (
  <iframe
    data-testid="file-preview"
    title={title}
    srcDoc={doc}
    sandbox="allow-scripts allow-forms allow-modals"
    referrerPolicy="no-referrer"
    loading="lazy"
    className={`bg-white ${className}`}
  />
);

const FullscreenPreview: React.FC<{ doc: string; name: string; onClose: () => void; onReload: () => void; reloadKey: number }> = ({
  doc,
  name,
  onClose,
  onReload,
  reloadKey,
}) => {
  const closeRef = useRef<HTMLButtonElement>(null);

  // Fokus pindah ke tombol Tutup saat dibuka, dan kembali ke tombol pembukanya saat ditutup
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => opener?.focus?.();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Pratinjau layar penuh ${name}`}
      data-testid="file-preview-fullscreen"
      className="fade-in fixed inset-0 z-[90] flex flex-col bg-[#0b0a10]"
    >
      <div className="flex items-center gap-2 border-b border-neutral-800 bg-[#161b22] px-3 py-2 text-xs text-neutral-300">
        <Eye className="h-4 w-4 shrink-0 text-violet-300" />
        <span className="min-w-0 flex-1 truncate font-semibold text-neutral-100">{name}</span>
        <button type="button" onClick={onReload} className={BTN} aria-label="Muat ulang pratinjau">
          <RefreshCw className="h-3.5 w-3.5 text-neutral-400" />
          <span className="hidden min-[420px]:inline">Muat ulang</span>
        </button>
        <button ref={closeRef} type="button" onClick={onClose} className={BTN} aria-label="Tutup layar penuh" data-testid="file-preview-close">
          <X className="h-3.5 w-3.5 text-neutral-300" />
          <span>Tutup</span>
        </button>
      </div>
      <PreviewFrame key={reloadKey} doc={doc} title={`Pratinjau ${name}`} className="min-h-0 w-full flex-1" />
    </div>,
    document.body
  );
};

interface FileBubbleProps {
  path: string;
  language: string;
  text: string;
  /** Blok ini masih ditulis Luna. */
  streaming: boolean;
  /** Pesan ini berisi lebih dari satu berkas (proyek): kartu ringkas dulu, kode dibuka bila diperlukan. */
  inProject: boolean;
  /** Semua berkas dalam pesan ini (dibaca hanya saat pratinjau dibuka). */
  getFiles: () => LunaFile[];
}

/** Kartu berkas buatan Luna: ikon jenis berkas, nama, ukuran, pratinjau HTML/SVG, salin, dan unduh. */
export const FileBubble = React.memo(function FileBubble({ path, language, text, streaming, inProject, getFiles }: FileBubbleProps) {
  const converted = convertedKind(path);
  const previewable = isPreviewable(path);
  const name = baseName(path);
  const code = useMemo(() => text.replace(/\s+$/, ''), [text]);
  const lines = lineCount(code);

  const defaultExpanded = streaming || !(inProject || converted);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const touched = useRef(false);
  useEffect(() => {
    if (!touched.current) setExpanded(defaultExpanded);
  }, [defaultExpanded]);

  const [preview, setPreview] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const closeFullscreen = useCallback(() => setFullscreen(false), []);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);
  const later = (fn: () => void, ms: number) => timers.current.push(window.setTimeout(fn, ms));

  // pratinjau ditutup otomatis bila Luna menulis ulang berkas ini
  useEffect(() => {
    if (streaming) {
      setPreview(false);
      setFullscreen(false);
    }
  }, [streaming]);

  const doc = useMemo(() => (preview || fullscreen ? previewDocument({ path, language, text: code, open: false }, getFiles()) : ''), [
    preview,
    fullscreen,
    path,
    language,
    code,
    getFiles,
    reloadKey,
  ]);

  const handleCopy = async () => {
    if (await copyText(code)) {
      setCopied(true);
      later(() => setCopied(false), 2000);
    }
  };

  const handleDownload = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const built = await buildFileBlob({ path, language, text: code, open: false });
      saveBlob(built.blob, built.name);
    } catch {
      setError('Gagal membuat berkas. Coba salin isinya.');
      later(() => setError(''), 5000);
    } finally {
      setBusy(false);
    }
  };

  const toggle = () => {
    touched.current = true;
    setExpanded((v) => !v);
  };

  const meta = streaming ? (
    <span className="inline-flex items-center gap-1.5 text-violet-300">
      <span className="h-1.5 w-1.5 animate-ping rounded-full bg-violet-400" />
      Menulis berkas… {lines} baris
    </span>
  ) : converted ? (
    <span>
      {kindLabel(path)} · dibuat dari {lines} baris teks
    </span>
  ) : (
    <span>
      {kindLabel(path)} · {lines} baris · {formatSize(byteLength(code))}
    </span>
  );

  return (
    <div
      data-testid="file-card"
      data-path={path}
      className="my-3 max-w-full overflow-hidden rounded-2xl border border-neutral-700/80 bg-[#0a090f] shadow-xl transition-colors hover:border-neutral-600"
    >
      <div className="flex items-center gap-2 bg-[#161b22] px-3 py-2 text-xs sm:px-4">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={expanded}
          aria-label={`${expanded ? 'Sembunyikan' : 'Tampilkan'} isi ${name}`}
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60"
        >
          <FileTypeIcon name={name} size={24} className="shrink-0" />
          <span className="min-w-0">
            <span className="block truncate text-[13px] font-semibold text-neutral-100" title={path}>
              {path}
            </span>
            <span className="block truncate text-[11px] text-neutral-400">{meta}</span>
          </span>
          <ChevronDown className={`ml-auto h-4 w-4 shrink-0 text-neutral-500 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`} />
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          {previewable && (
            <button
              type="button"
              disabled={streaming}
              onClick={() => setPreview((v) => !v)}
              aria-pressed={preview}
              aria-label={`${preview ? 'Tutup pratinjau' : 'Pratinjau'} ${name}`}
              title={preview ? 'Tutup pratinjau' : 'Pratinjau'}
              data-testid="file-preview-toggle"
              className={BTN}
            >
              {preview ? <EyeOff className="h-3.5 w-3.5 text-violet-300" /> : <Eye className="h-3.5 w-3.5 text-violet-300" />}
              <span className="hidden min-[420px]:inline">{preview ? 'Tutup' : 'Pratinjau'}</span>
            </button>
          )}
          <button type="button" onClick={handleCopy} aria-label={`Salin isi ${name}`} title="Salin isi" className={BTN}>
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 text-neutral-400" />}
            <span className={`hidden sm:inline ${copied ? 'font-semibold text-emerald-400' : ''}`}>{copied ? 'Tersalin!' : 'Salin'}</span>
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={streaming || busy}
            aria-label={`Unduh ${name}`}
            title={`Unduh ${name}`}
            data-testid="file-download"
            className={BTN}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-400" /> : <Download className="h-3.5 w-3.5 text-cyan-400" />}
            <span className="hidden min-[420px]:inline">{busy ? 'Menyiapkan…' : 'Unduh'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="border-t border-rose-500/20 bg-rose-500/10 px-3 py-1.5 text-[11px] text-rose-200">
          {error}
        </div>
      )}

      {preview && !streaming && (
        <div className="border-t border-neutral-800">
          <div className="flex items-center gap-2 bg-[#12111a] px-3 py-1.5 text-[11px] text-neutral-400">
            <Eye className="h-3.5 w-3.5 shrink-0 text-violet-300" />
            <span className="min-w-0 flex-1 truncate">Pratinjau di kotak terisolasi</span>
            <button type="button" onClick={() => setReloadKey((k) => k + 1)} className={BTN} aria-label="Muat ulang pratinjau">
              <RefreshCw className="h-3.5 w-3.5 text-neutral-400" />
              <span className="hidden min-[420px]:inline">Muat ulang</span>
            </button>
            <button type="button" onClick={() => setFullscreen(true)} className={BTN} aria-label="Pratinjau layar penuh" data-testid="file-preview-fullscreen-open">
              <Maximize2 className="h-3.5 w-3.5 text-neutral-400" />
              <span className="hidden min-[420px]:inline">Layar penuh</span>
            </button>
          </div>
          {fullscreen ? (
            <div className="flex h-20 items-center justify-center bg-[#12111a] text-[11px] text-neutral-500">Pratinjau sedang terbuka di layar penuh</div>
          ) : (
            <PreviewFrame key={reloadKey} doc={doc} title={`Pratinjau ${name}`} className="h-[min(24rem,70vh)] w-full" />
          )}
        </div>
      )}

      {fullscreen && (
        <FullscreenPreview doc={doc} name={name} reloadKey={reloadKey} onReload={() => setReloadKey((k) => k + 1)} onClose={closeFullscreen} />
      )}

      {expanded && (
        <div className="border-t border-neutral-800">
          <CodeBody code={code} streaming={streaming} label={`Isi ${name}`} />
        </div>
      )}
    </div>
  );
});

interface ProjectBarProps {
  zipName: string;
  count: number;
  totalBytes: number;
  writing: boolean;
  getFiles: () => LunaFile[];
}

/** Ringkasan proyek (≥2 berkas, atau pengguna meminta ZIP) dengan tombol unduh semuanya sebagai ZIP. */
export const ProjectBar: React.FC<ProjectBarProps> = ({ zipName, count, totalBytes, writing, getFiles }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const handleZip = useCallback(async () => {
    if (busy || writing) return;
    setBusy(true);
    setError('');
    try {
      const built = await buildZipBlob(getFiles());
      saveBlob(built.blob, built.name);
    } catch {
      setError('Gagal membuat ZIP. Unduh berkasnya satu per satu.');
      timer.current = window.setTimeout(() => setError(''), 5000);
    } finally {
      setBusy(false);
    }
  }, [busy, writing, getFiles]);

  return (
    <div data-testid="project-bar" className="my-1 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-indigo-500/25 bg-indigo-500/[0.07] px-3.5 py-2.5">
      <span className="rounded-xl bg-indigo-500/15 p-2">
        <FolderArchive className="h-5 w-5 text-indigo-300" />
      </span>
      <div className="min-w-0 flex-1 basis-[9rem]">
        <div className="truncate text-[13px] font-semibold text-neutral-100" title={zipName}>
          {zipName.replace(/\.zip$/i, '')}
        </div>
        <div className="text-[11px] text-neutral-400">
          {count} berkas · {formatSize(totalBytes)}
          {writing && (
            <span className="ml-1.5 inline-flex items-center gap-1 text-violet-300">
              <span className="h-1.5 w-1.5 animate-ping rounded-full bg-violet-400" />
              Luna sedang menulis berkas…
            </span>
          )}
        </div>
      </div>
      <button
        type="button"
        onClick={handleZip}
        disabled={writing || busy}
        aria-label={`Unduh semua berkas sebagai ${zipName}`}
        data-testid="project-zip"
        className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-500 px-3 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-indigo-400 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-indigo-500 sm:w-auto sm:py-1.5"
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
        {busy ? 'Menyiapkan…' : 'Unduh semua (ZIP)'}
      </button>
      {error && (
        <div role="alert" className="w-full text-[11px] text-rose-300">
          {error}
        </div>
      )}
    </div>
  );
};
