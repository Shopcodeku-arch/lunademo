import React, { useEffect } from 'react';
import { Download, ImageIcon, X } from 'lucide-react';
import { motion } from 'motion/react';
import { downloadFromUrl } from '../../utils/download';

export interface PreviewImage {
  url: string;
  name?: string;
}

interface ImageLightboxProps {
  image: PreviewImage;
  onClose: () => void;
}

/** Tampilan gambar ukuran penuh. Tutup dengan klik di luar, tombol X, atau tombol Esc. */
export const ImageLightbox: React.FC<ImageLightboxProps> = ({ image, onClose }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const fileName = image.name || 'gambar-luna.png';

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label={image.name || 'Gambar terlampir'}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm sm:p-8"
    >
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.95, opacity: 0 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="relative flex max-h-[90vh] max-w-5xl flex-col items-center overflow-hidden rounded-3xl border border-neutral-800 bg-[#121118] shadow-2xl"
      >
        <div className="flex w-full items-center justify-between gap-3 border-b border-neutral-800 bg-[#16151d]/80 px-5 py-3">
          <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-neutral-300">
            <ImageIcon className="h-4 w-4 shrink-0 text-sky-400" />
            <span className="truncate">{image.name || 'Gambar terlampir'}</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void downloadFromUrl(image.url, fileName)}
              className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-400 transition hover:bg-neutral-800 hover:text-white"
              title="Unduh gambar"
              aria-label="Unduh gambar"
            >
              <Download className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-400 transition hover:bg-neutral-800 hover:text-white"
              title="Tutup"
              aria-label="Tutup"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex max-h-[calc(90vh-60px)] items-center justify-center overflow-auto p-3 sm:p-5">
          <img
            src={image.url}
            alt={image.name || 'Gambar penuh'}
            className="max-h-[75vh] w-auto max-w-full rounded-xl object-contain shadow-md"
          />
        </div>
      </motion.div>
    </motion.div>
  );
};
