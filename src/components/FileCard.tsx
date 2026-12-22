import React from 'react';
import { AlertCircle, Download, Loader2, X } from 'lucide-react';
import type { ChatFileAttachment } from '../types';
import { detectFileKind, formatBytes, KIND_META, pageUnit } from '../utils/fileType';
import { FileTypeIcon } from './FileTypeIcon';
import { cloudSafeFileUrl } from '../services/cloudMessage';

interface FileCardProps {
  file: Pick<ChatFileAttachment, 'name' | 'size' | 'type' | 'url' | 'dataUrl' | 'pages' | 'truncated' | 'note' | 'text'>;
  /** composer = di kolom pesan (bisa dihapus); message = di dalam gelembung chat. */
  variant?: 'composer' | 'message';
  /** Hanya untuk variant composer. */
  status?: 'reading' | 'ready';
  onRemove?: () => void;
  className?: string;
}

/** Kartu berkas: ikon jenis berkas, nama, jenis · ukuran, dan tombol unduh bila tersedia. */
export const FileCard: React.FC<FileCardProps> = ({ file, variant = 'message', status = 'ready', onRemove, className = '' }) => {
  const kind = detectFileKind(file.name, file.type);
  const rawHref = file.url || file.dataUrl;
  const href =
    cloudSafeFileUrl(file.url) ||
    cloudSafeFileUrl(file.dataUrl) ||
    (rawHref && /^blob:/i.test(rawHref) ? rawHref : undefined);
  const unreadable = !file.text && !!file.note && kind !== 'image';

  const meta: string[] = [KIND_META[kind].label];
  if (file.size > 0) meta.push(formatBytes(file.size));
  if (file.pages) meta.push(`${file.pages} ${pageUnit(kind)}`);

  let hint: React.ReactNode = null;
  if (variant === 'composer') {
    if (status === 'reading') {
      hint = (
        <span className="inline-flex items-center gap-1 text-neutral-200">
          <Loader2 className="h-3 w-3 animate-spin" />
          Membaca isi dokumen...
        </span>
      );
    } else if (unreadable) {
      hint = (
        <span className="inline-flex items-start gap-1 text-amber-300">
          <AlertCircle className="mt-px h-3 w-3 shrink-0" />
          <span className="min-w-0 break-words">{file.note}</span>
        </span>
      );
    } else if (file.text) {
      hint = <span className="text-emerald-400">{file.truncated ? 'Sebagian isi terbaca (dipotong)' : 'Isi dokumen terbaca'}</span>;
    }
  } else if (file.truncated) {
    hint = <span className="text-neutral-400">Hanya sebagian awal isi yang dibaca Lumi</span>;
  }

  const body = (
    <>
      <FileTypeIcon name={file.name} type={file.type} size={34} />
      <div className="min-w-0 flex-1 text-left">
        <div className="truncate text-[13px] font-semibold leading-snug text-[#f4f5f8]" title={file.name}>
          {file.name}
        </div>
        <div className="mt-0.5 truncate text-[11px] leading-snug text-neutral-400">{meta.join(' · ')}</div>
        {hint && <div className="mt-0.5 text-[11px] leading-snug">{hint}</div>}
      </div>
    </>
  );

  const shell = `flex w-full min-w-0 max-w-[20rem] items-center gap-3 rounded-2xl border border-white/[0.12] bg-[#0e0f15] p-2.5 ${className}`;

  if (variant === 'composer') {
    return (
      <div className={`${shell} relative pr-9`}>
        {body}
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full text-neutral-400 transition-colors hover:bg-neutral-700 hover:text-white"
            aria-label={`Hapus lampiran ${file.name}`}
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    );
  }

  if (href) {
    return (
      <a
        href={href}
        download={file.name}
        target="_blank"
        rel="noopener noreferrer"
        className={`${shell} group transition-colors hover:border-neutral-500 hover:bg-[#22212d]`}
        title={`Unduh ${file.name}`}
      >
        {body}
        <Download className="h-4 w-4 shrink-0 text-neutral-400 transition-colors group-hover:text-white" aria-hidden="true" />
      </a>
    );
  }

  return <div className={shell}>{body}</div>;
};
