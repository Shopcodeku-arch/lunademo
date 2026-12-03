import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  Heart,
  Maximize2,
  MessageCircle,
  RotateCcw,
  Scissors,
  User,
  Video,
} from 'lucide-react';
import type { TikTokData } from '../../types';
import { tiktokProxyUrl } from '../../services/tiktok';
import { downloadFromUrl } from '../../utils/download';
import type { PreviewImage } from './ImageLightbox';

const compact = new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 });
const formatCount = (n?: number) => compact.format(Number(n) || 0);

/** Kerangka tunggu selama alat (TikTok / hapus latar) bekerja. */
export const ToolProgress: React.FC<{ type?: 'tiktok' | 'removebg' }> = ({ type }) => (
  <div
    role="status"
    aria-live="polite"
    className="relative w-full max-w-[18rem] overflow-hidden rounded-2xl border border-neutral-800 bg-[#16151d] p-3"
  >
    <div className="pointer-events-none absolute inset-0 animate-luna-shimmer bg-gradient-to-r from-transparent via-white/[0.07] to-transparent" />
    <div className="flex items-center gap-3">
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-neutral-800 text-violet-300">
        {type === 'tiktok' ? <Video className="h-5 w-5" /> : <Scissors className="h-5 w-5 text-cyan-300" />}
      </div>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="h-3.5 w-3/4 rounded bg-neutral-800" />
        <div className="h-3 w-1/2 rounded bg-neutral-800/80" />
      </div>
    </div>
    <div className="mt-3 h-20 rounded-xl bg-neutral-800/60" />
    <p className="mt-3 text-center text-xs text-neutral-400">
      {type === 'tiktok' ? 'Mengambil video TikTok tanpa watermark…' : 'Menghapus latar belakang gambar…'}
    </p>
  </div>
);

/** Kartu video TikTok: pemutar, statistik, tagar, dan tombol unduh (lewat proxy server Luna). */
export const TikTokCard: React.FC<{ data: TikTokData }> = ({ data }) => {
  const fileName = `tiktok_${data.id || 'video'}_nowm.mp4`;
  const name = data.author?.nickname || data.author?.username || 'TikTok Creator';

  return (
    <div className="mt-3 w-full max-w-[18rem] space-y-2.5 overflow-hidden rounded-2xl border border-neutral-700/80 bg-[#16151d] p-3 shadow-lg">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {data.author?.avatar ? (
            <img
              src={data.author.avatar}
              alt={name}
              loading="lazy"
              referrerPolicy="no-referrer"
              className="h-10 w-10 shrink-0 rounded-full border border-neutral-700 object-cover"
            />
          ) : (
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-neutral-800 text-neutral-400">
              <User className="h-5 w-5" />
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-xs font-semibold text-neutral-100 sm:text-sm">{name}</span>
              {data.author?.verified && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 fill-blue-400/20 text-blue-400" />}
            </div>
            <span className="block truncate font-mono text-[11px] text-neutral-400">@{data.author?.username || 'user'}</span>
          </div>
        </div>
        <span className="shrink-0 rounded-full border border-violet-500/30 bg-violet-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-violet-300">
          No Watermark
        </span>
      </div>

      <div className="overflow-hidden rounded-xl border border-neutral-800 bg-black">
        <video
          controls
          playsInline
          preload="metadata"
          poster={data.cover}
          src={tiktokProxyUrl(data.downloadUrl, { inline: true })}
          className="max-h-[240px] w-full bg-black object-contain"
        >
          Browser Anda tidak mendukung pemutar video.
        </video>
      </div>

      <div className="flex items-center justify-between border-t border-neutral-800/80 px-1 pt-2 text-xs">
        <span className="flex items-center gap-1.5 text-rose-400" title="Suka">
          <Heart className="h-4 w-4 fill-rose-500/20" />
          <span className="font-semibold">{formatCount(data.stats?.likes)}</span>
        </span>
        <span className="flex items-center gap-1.5 text-sky-400" title="Komentar">
          <MessageCircle className="h-4 w-4 fill-sky-500/20" />
          <span className="font-semibold">{formatCount(data.stats?.comments)}</span>
        </span>
        <span className="flex items-center gap-1.5 text-violet-400" title="Tayangan">
          <Eye className="h-4 w-4" />
          <span className="font-semibold">{formatCount(data.stats?.views)}</span>
        </span>
      </div>

      {data.hashtags && data.hashtags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {data.hashtags.slice(0, 6).map((h, i) => (
            <span key={i} className="rounded-md border border-neutral-800 bg-neutral-900 px-2 py-0.5 text-[10px] text-neutral-400">
              #{h.hashtagName}
            </span>
          ))}
        </div>
      )}

      <a
        href={tiktokProxyUrl(data.downloadUrl, { name: fileName })}
        download={fileName}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-violet-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-violet-400 active:scale-[0.99]"
      >
        <Download className="h-4 w-4" />
        Unduh video (tanpa watermark)
      </a>
    </div>
  );
};

/** Hasil hapus latar belakang: pratinjau di atas papan catur + unduh PNG transparan. */
export const ImageResultCard: React.FC<{
  url: string;
  name?: string;
  onPreview: (image: PreviewImage) => void;
}> = ({ url, name, onPreview }) => {
  const fileName = name || 'gambar_tanpa_latar.png';
  return (
    <div className="mt-3 w-full max-w-[16rem] space-y-2 overflow-hidden rounded-2xl border border-neutral-700/80 bg-[#16151d] p-2.5 shadow-lg">
      <button
        type="button"
        onClick={() => onPreview({ url, name: fileName })}
        className="checkerboard-pattern group/img relative flex w-full cursor-zoom-in items-center justify-center overflow-hidden rounded-xl border border-neutral-700 p-3"
        title="Klik untuk melihat ukuran penuh"
        aria-label="Lihat hasil ukuran penuh"
      >
        <img
          src={url}
          alt={fileName}
          decoding="async"
          className="max-h-36 w-auto rounded-lg object-contain transition-transform duration-200 group-hover/img:scale-[1.02]"
        />
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center gap-1.5 bg-black/40 text-xs font-medium text-white opacity-0 transition-opacity group-hover/img:opacity-100">
          <Maximize2 className="h-4 w-4" />
          Lihat penuh
        </span>
      </button>
      <button
        type="button"
        onClick={() => void downloadFromUrl(url, fileName)}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-emerald-500 px-4 py-2.5 text-xs font-semibold text-neutral-950 shadow-md transition hover:brightness-110 active:scale-[0.99]"
      >
        <Download className="h-4 w-4" />
        Unduh gambar (PNG transparan)
      </button>
    </div>
  );
};

/** Galat sementara saat Luna gagal menjawab. Tidak tersimpan di riwayat; "Coba lagi" meminta jawaban ulang. */
export const ErrorNotice: React.FC<{ message: string; onRetry?: () => void }> = ({ message, onRetry }) => (
  <div role="alert" className="w-full max-w-xl rounded-2xl border border-rose-500/30 bg-rose-500/[0.08] p-3.5">
    <div className="flex items-start gap-3">
      <div className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-rose-500/15 text-rose-300">
        <AlertTriangle className="h-[18px] w-[18px]" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-rose-100">Luna belum bisa menjawab</p>
        <p className="mt-1 break-words text-[13px] leading-relaxed text-rose-200/80">{message}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-rose-400/30 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-100 transition hover:bg-rose-500/25 active:scale-95"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Coba lagi
          </button>
        )}
      </div>
    </div>
  </div>
);
