import React from 'react';
import { Maximize2 } from 'lucide-react';
import type { ChatMessage } from '../../types';
import { resolveAttachment } from '../../utils/attachment';
import { FileCard } from '../FileCard';
import type { PreviewImage } from './ImageLightbox';

/** Teks pengguna: **tebal** dan ==sorot== ditampilkan sebagai penekanan, selebihnya apa adanya. */
function renderUserText(content: string): React.ReactNode {
  if (!content.includes('**') && !content.includes('==')) return content;
  return content.split(/(\*\*[^*]+\*\*|==[^=]+==)/g).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="important-highlight">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('==') && part.endsWith('==') && part.length > 4) {
      return (
        <mark key={i} className="important-highlight">
          {part.slice(2, -2)}
        </mark>
      );
    }
    return part;
  });
}

interface UserMessageProps {
  msg: ChatMessage;
  onPreviewImage: (image: PreviewImage) => void;
}

/**
 * Pesan pengguna. Gambar, berkas, dan teks tampil sebagai tiga elemen terpisah:
 * yang terkirim memang berkasnya (kartu berkas yang bisa diunduh), bukan isi dokumen yang ditempel sebagai teks.
 */
export const UserMessage = React.memo(function UserMessage({ msg, onPreviewImage }: UserMessageProps) {
  const { file, text } = resolveAttachment(msg);

  return (
    <div className="flex w-full flex-col items-end gap-1.5">
      {msg.imageUrl && (
        <button
          type="button"
          onClick={() => onPreviewImage({ url: msg.imageUrl!, name: msg.imageName })}
          className="group/img relative max-w-[min(15rem,85%)] cursor-zoom-in overflow-hidden rounded-2xl border border-neutral-700/70 bg-neutral-900"
          title="Klik untuk melihat ukuran penuh"
          aria-label={`Perbesar gambar ${msg.imageName || 'lampiran'}`}
        >
          <img
            src={msg.imageUrl}
            alt={msg.imageName || 'Gambar lampiran'}
            loading="lazy"
            decoding="async"
            className="block max-h-52 w-auto max-w-full object-cover transition-transform duration-300 group-hover/img:scale-[1.03]"
          />
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center gap-1.5 bg-black/40 text-xs font-medium text-white opacity-0 transition-opacity group-hover/img:opacity-100">
            <Maximize2 className="h-4 w-4" />
            Perbesar
          </span>
        </button>
      )}

      {file && <FileCard file={file} variant="message" />}

      {text && (
        <div className="chat-wrap-down max-w-[88%] rounded-[22px] rounded-br-md border border-violet-300/15 bg-gradient-to-br from-[#271b45] via-[#1f1538] to-[#19112e] px-4 py-2.5 text-[15px] leading-relaxed text-[#f3effc] shadow-[0_10px_28px_-14px_rgba(91,33,182,0.55)] sm:max-w-[80%]">
          {renderUserText(text)}
        </div>
      )}
    </div>
  );
});
