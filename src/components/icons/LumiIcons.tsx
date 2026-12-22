import React from 'react';
import type { ModelVariant } from '../../types';

export interface LumiIconProps {
  className?: string;
  strokeWidth?: number;
  title?: string;
}

const baseProps = (className?: string, title?: string) => ({
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  className: className ?? 'h-4 w-4 shrink-0',
  role: title ? ('img' as const) : undefined,
  'aria-hidden': title ? undefined : (true as const),
  'aria-label': title,
});

/**
 * Pengetahuan — Bohlam lampu dengan tanda tanya (?) dan enam sinar luar.
 * Disesuaikan dari aset ikon yang diunggah pengguna.
 */
export const KnowledgeIcon: React.FC<LumiIconProps> = ({ className, strokeWidth = 1.9, title }) => (
  <svg {...baseProps(className, title)} strokeWidth={strokeWidth}>
    {/* Enam sinar di sekeliling bohlam */}
    <line x1="4.7" y1="3.4" x2="6.1" y2="4.8" />
    <line x1="19.3" y1="3.4" x2="17.9" y2="4.8" />
    <line x1="2.2" y1="9.6" x2="4" y2="9.6" />
    <line x1="20" y1="9.6" x2="21.8" y2="9.6" />
    <line x1="4.8" y1="15.7" x2="6.1" y2="14.4" />
    <line x1="19.2" y1="15.7" x2="17.9" y2="14.4" />
    {/* Kubah bohlam */}
    <path d="M9.1 16.5v-.45a2.6 2.6 0 0 0-1-2.05A6.25 6.25 0 1 1 15.9 14a2.6 2.6 0 0 0-1 2.05v.45" />
    {/* Tanda tanya di dalam bohlam */}
    <path d="M9.9 7.8a2.2 2.2 0 1 1 3.15 1.95c-.7.35-1.05.75-1.05 1.45" strokeWidth={strokeWidth + 0.15} />
    <circle cx="12" cy="13.8" r="0.95" fill="currentColor" stroke="none" />
    {/* Leher dan dasar bohlam */}
    <line x1="9.2" y1="18.3" x2="14.8" y2="18.3" />
    <path d="M9.4 20.1h5.2a2.6 2.6 0 0 1-5.2 0Z" fill="currentColor" stroke="none" />
  </svg>
);

/**
 * Teman — Dua tangan membentuk bingkai di sekitar ikon hati.
 * Disesuaikan dari aset ikon yang diunggah pengguna.
 */
export const CompanionIcon: React.FC<LumiIconProps> = ({ className, strokeWidth = 1.75, title }) => (
  <svg {...baseProps(className, title)} strokeWidth={strokeWidth}>
    {/* Hati di tengah */}
    <path d="M12 14.35s-3.15-1.8-3.15-4a1.75 1.75 0 0 1 3.15-1.02 1.75 1.75 0 0 1 3.15 1.02c0 2.2-3.15 4-3.15 4Z" />
    {/* Tangan kiri */}
    <path d="M2 12.2l4-4.7c.7-.8 1.95-.75 2.7-.2l1.85 1.3c.65.45.8 1.35.3 1.95-.45.55-1.25.62-1.8.18l-1-.75c-.55-.42-1.3-.32-1.7.25L5.7 12.6a2.3 2.3 0 0 0 .25 2.75l2.65 2.85c.55.6.38 1.65-.42 1.85l-3.45-.85L2 19.7" />
    <path d="M2 12.2v7.5" />
    {/* Tangan kanan */}
    <path d="M22 12.2l-4-4.7c-.7-.8-1.95-.75-2.7-.2l-1.85 1.3c-.65.45-.8 1.35-.3 1.95.45.55 1.25.62 1.8.18l1-.75c.55-.42 1.3-.32 1.7.25l.65 2.37a2.3 2.3 0 0 1-.25 2.75l-2.65 2.85c-.55.6-.38 1.65.42 1.85l3.45-.85 2.73.5" />
    <path d="M22 12.2v7.5" />
  </svg>
);

/**
 * Coder — Heksagon bersudut lembut dengan simbol terminal >_.
 * Disesuaikan dari aset ikon yang diunggah pengguna.
 */
export const CoderIcon: React.FC<LumiIconProps> = ({ className, strokeWidth = 1.95, title }) => (
  <svg {...baseProps(className, title)} strokeWidth={strokeWidth}>
    <path d="M12 2.4c.55 0 1.1.15 1.58.43l6.12 3.53c.97.56 1.57 1.6 1.57 2.72v5.84c0 1.12-.6 2.16-1.57 2.72l-6.12 3.53a3.15 3.15 0 0 1-3.16 0l-6.12-3.53a3.14 3.14 0 0 1-1.57-2.72V9.08c0-1.12.6-2.16 1.57-2.72l6.12-3.53c.48-.28 1.03-.43 1.58-.43Z" />
    <path d="m7.9 9.1 3.3 3-3.3 3" strokeWidth={strokeWidth + 0.15} />
    <line x1="12.6" y1="15.1" x2="16.4" y2="15.1" strokeWidth={strokeWidth + 0.15} />
  </svg>
);

/**
 * Analisis / Cari Dokumen — Dokumen dengan kaca pembesar di sudut kiri atas.
 * Disesuaikan dari aset ikon yang diunggah pengguna.
 */
export const AnalyzeIcon: React.FC<LumiIconProps> = ({ className, strokeWidth = 1.7, title }) => (
  <svg {...baseProps(className, title)} strokeWidth={strokeWidth}>
    {/* Kaca pembesar */}
    <circle cx="8.1" cy="7.5" r="5.1" />
    <circle cx="8.1" cy="7.5" r="3.4" strokeWidth={strokeWidth - 0.35} />
    {/* Gagang diagonal */}
    <path d="m11.75 11.2 1.85 1.85" />
    <path d="m13.1 13.75 1.3-1.3 6.2 6.2a1.3 1.3 0 0 1-1.85 1.85l-6.2-6.2.55-.55Z" />
    <line x1="17.8" y1="19.3" x2="19.5" y2="17.6" />
    {/* Dokumen di belakang */}
    <path d="M13.2 4.3h2.9L19.4 7.6v6.9" />
    <path d="M15.9 4.3v3.4h3.5" />
    <path d="M6.2 13.1v7.2a1.3 1.3 0 0 0 1.3 1.3h8.3" />
    {/* Baris teks putus-putus */}
    <path d="M14.2 10.6h2.7M7.8 15.8h2.6M11.6 15.8h2.1M7.8 18.2h4.2" strokeWidth={strokeWidth - 0.3} />
  </svg>
);

/**
 * Menulis / Menyusun Jawaban — Dokumen dengan tangan memegang pensil menulis.
 * Disesuaikan dari aset ikon yang diunggah pengguna.
 */
export const WriteIcon: React.FC<LumiIconProps> = ({ className, strokeWidth = 1.65, title }) => (
  <svg {...baseProps(className, title)} strokeWidth={strokeWidth}>
    {/* Sudut lipatan dan bingkai dokumen */}
    <path d="M7.2 2.5H16.6v3.7" />
    <path d="M7.2 2.5 3.1 6.6v14.1a.9.9 0 0 0 .9.9h11.8a.9.9 0 0 0 .9-.9v-.5" />
    <path d="M3.1 6.6h3.2a.9.9 0 0 0 .9-.9V2.5" />
    {/* Baris teks */}
    <path d="M9.6 5.4h4.7M6.3 8.9h6.3M6.3 11.4h4.7M6.3 13.9h3.1M6.3 16.4h2.5M6.3 19.3h3.2" strokeWidth={strokeWidth - 0.2} />
    {/* Pensil miring */}
    <path d="m11.1 18.9.7-2.6 5.6-9.2a1.3 1.3 0 0 1 2.25 1.3L14 17.6l-2.9 1.3Z" />
    <line x1="16.1" y1="8.3" x2="18.3" y2="9.7" strokeWidth={strokeWidth - 0.2} />
    {/* Tangan memegang pensil */}
    <path d="M21.4 13.1c-1-.1-1.9-.6-2.6-1.1-.8-.6-1.8-.8-2.9-.4l-1.9.7c-.8.3-1.4 1.1-1.3 1.9l-1 1.6c-.4.6 0 1.4.7 1.5h3.1c.6 0 1.1-.2 1.6-.6.9.2 1.9.7 2.8 1.2h1.5" />
  </svg>
);

/**
 * Berpikir / Penalaran — Siluet kepala dengan gelembung pikiran ?? dan tanda tanya luar.
 * Disesuaikan dari aset ikon yang diunggah pengguna.
 */
export const ThinkIcon: React.FC<LumiIconProps> = ({ className, strokeWidth = 1.65, title }) => (
  <svg {...baseProps(className, title)} strokeWidth={strokeWidth}>
    {/* Lingkaran pikiran di belakang kepala */}
    <circle cx="7.4" cy="7.9" r="4.8" />
    {/* Dua tanda tanya kecil di dalam lingkaran */}
    <path d="M5.2 6.8a1.1 1.1 0 1 1 1.5 1.05c-.35.18-.5.42-.5.75" strokeWidth={strokeWidth - 0.15} />
    <circle cx="6.2" cy="9.95" r="0.45" fill="currentColor" stroke="none" />
    <path d="M8.3 7.2a1.1 1.1 0 1 1 1.5 1.05c-.35.18-.5.42-.5.75" strokeWidth={strokeWidth - 0.15} />
    <circle cx="9.3" cy="10.35" r="0.45" fill="currentColor" stroke="none" />
    {/* Profil kepala dan leher */}
    <path d="M10.8 4.2a6.4 6.4 0 0 1 7.6 5.6l1.35 2.4c.3.55-.05 1.25-.68 1.35l-1.02.15v2.2a2.1 2.1 0 0 1-2.1 2.1h-1.85a.9.9 0 0 0-.9.9v2.2H8.2v-6.5l-.85-1.95" />
    <path d="M11.7 5.7a3.4 3.4 0 0 1 3.7 3.4 3.4 3.4 0 0 1-3.5 3.4" strokeWidth={strokeWidth - 0.2} />
    {/* Tanda tanya kecil di luar depan dahi */}
    <path d="M19.8 4.3a1.3 1.3 0 1 1 1.75 1.25c-.45.22-.65.5-.65.9" strokeWidth={strokeWidth - 0.1} />
    <circle cx="20.8" cy="7.9" r="0.5" fill="currentColor" stroke="none" />
  </svg>
);

/**
 * Selesai / Terverifikasi — Lingkaran terbuka dengan tanda centang di kanan atas.
 * Disesuaikan dari aset ikon yang diunggah pengguna.
 */
export const DoneIcon: React.FC<LumiIconProps> = ({ className, strokeWidth = 2.05, title }) => (
  <svg {...baseProps(className, title)} strokeWidth={strokeWidth}>
    <path d="M12.2 3.1A8.9 8.9 0 1 0 20.9 11.7" />
    <path d="m7.7 11.4 3.6 3.6L20.5 5.6" strokeWidth={strokeWidth + 0.15} />
  </svg>
);

/** Memilih ikon kustom yang sesuai untuk ketiga mode Lumi. */
export const ModelIcon: React.FC<LumiIconProps & { model: ModelVariant }> = ({ model, ...props }) => {
  switch (model) {
    case 'coder':
      return <CoderIcon {...props} />;
    case 'teman':
      return <CompanionIcon {...props} />;
    case 'pengetahuan':
    default:
      return <KnowledgeIcon {...props} />;
  }
};
