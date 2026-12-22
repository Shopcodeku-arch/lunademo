import React, { useId } from 'react';
import type { ModelVariant } from '../../types';
import type { EngineModelIconId } from '../../models';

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

/**
 * Artefak — Ikon folder terbuka bergaris tegas dengan penutup depan miring ke kanan.
 * Disesuaikan dari aset ikon yang diunggah pengguna.
 */
export const ArtifactIcon: React.FC<LumiIconProps> = ({ className, strokeWidth = 1.95, title }) => (
  <svg {...baseProps(className, title)} strokeWidth={strokeWidth}>
    {/* Panel belakang dengan tab kiri atas */}
    <path d="M2.25 18.85V5.55a1.35 1.35 0 0 1 1.35-1.35h3.55c.4 0 .78.18 1.04.48l1.24 1.42c.26.3.64.48 1.04.48h6.88a1.35 1.35 0 0 1 1.35 1.35v1.6" />
    {/* Penutup depan folder miring ke kanan */}
    <path d="M2.25 18.85 4.82 10.7a1.3 1.3 0 0 1 1.24-.92h14.42c.9 0 1.54.88 1.26 1.74l-2.32 7.22a1.3 1.3 0 0 1-1.24.91H3.2c-.66 0-1.15-.63-.95-1.2Z" />
  </svg>
);

/**
 * Perpustakaan — Dua buku berdiri perspektif isometrik dengan punggung melengkung
 * dan ruang negatif pada bagian atas halaman.
 * Disesuaikan dari aset ikon yang diunggah pengguna.
 */
export const LibraryIcon: React.FC<LumiIconProps> = ({ className, title }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    className={className ?? 'h-4 w-4 shrink-0'}
    role={title ? 'img' : undefined}
    aria-hidden={title ? undefined : true}
    aria-label={title}
  >
    {/* Buku belakang (kiri atas) */}
    <path d="M2.9 6.6c0-1 .52-1.62 1.42-2.08l6.22-3.2c.66-.34 1.34.03 1.34.72v.95c0 .25-.14.47-.36.59l-.45.23c-.18.09-.38.07-.55-.02L5.68 6.26c-.98.5-.76 1.62.28 1.88.38.1.8.04 1.17-.15l6.46-3.3c.65-.33 1.38.05 1.38.75v.55c0 .31-.18.6-.46.74L7.7 10.2c-.46.24-.82.66-.82 1.2v6.9c0 .33-.29.58-.62.54-1.56-.18-3.36-.88-3.36-2.34V6.6Z" />
    {/* Buku depan (kanan bawah) */}
    <path d="M8.85 10.75c0-1.08.56-1.76 1.54-2.26l5.95-3.04c.66-.34 1.36.04 1.36.76v1.08c0 .28-.16.54-.41.67l-.45.23c-.2.1-.43.09-.61-.02l-4.56 2.33c-1.02.52-.82 1.7.26 1.98.4.1.84.03 1.24-.17l6.95-3.55c.72-.37 1.58.15 1.58.96v8.35c0 .54-.3 1.03-.78 1.27l-7.22 3.68c-1.62.82-4.85.1-4.85-1.92v-10.34Z" />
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

/**
 * Ikon model mesin AI untuk pemilih model di header atas (samping tulisan "Lumi").
 * - `blackhole`: ikon Gargantua Black Hole monokrom khas Lumi (statis & tajam)
 * - `claude`: ikon starburst khas Anthropic Claude (siap dipakai saat model Claude ditambahkan)
 * - `openai`: ikon simpul geometris OpenAI (siap dipakai)
 * - `gemini`: ikon bintang 4-sudut Gemini (siap dipakai)
 */
export const EngineBrandIcon: React.FC<{
  icon: EngineModelIconId;
  className?: string;
}> = ({ icon, className = 'h-4 w-4 shrink-0' }) => {
  const uid = useId().replace(/:/g, '');

  if (icon === 'blackhole') {
    const bladeId = `lumi-eng-bh-blade-${uid}`;
    const ringId = `lumi-eng-bh-ring-${uid}`;
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <defs>
          <linearGradient id={bladeId} x1="0" y1="12" x2="24" y2="12" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0" />
            <stop offset="20%" stopColor="currentColor" stopOpacity="0.65" />
            <stop offset="50%" stopColor="currentColor" stopOpacity="1" />
            <stop offset="80%" stopColor="currentColor" stopOpacity="0.65" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={ringId} x1="5" y1="5" x2="19" y2="19" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.95" />
            <stop offset="50%" stopColor="currentColor" stopOpacity="0.5" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0.95" />
          </linearGradient>
        </defs>
        <g transform="rotate(-33 12 12)">
          <path
            d="M5.5 11.4C6 7 8.7 4.8 12 4.8C15.3 4.8 18 7 18.5 11.4"
            stroke="currentColor"
            strokeOpacity="0.88"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <path
            d="M6.2 12.7C6.8 16.9 9.1 19 12 19C14.9 19 17.2 16.9 17.8 12.7"
            stroke="currentColor"
            strokeOpacity="0.72"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <circle cx="12" cy="12" r="5.3" fill="#05060a" stroke={`url(#${ringId})`} strokeWidth="0.9" />
          <path
            d="M0.8 12.2C5.2 11.2 8.6 10.9 12 10.9C15.4 10.9 18.8 11.2 23.2 12.2C18.8 13.0 15.4 13.2 12 13.2C8.6 13.2 5.2 13.0 0.8 12.2Z"
            fill={`url(#${bladeId})`}
          />
          <line x1="3.4" y1="11.9" x2="20.6" y2="11.9" stroke="currentColor" strokeOpacity="0.95" strokeWidth="0.75" strokeLinecap="round" />
        </g>
      </svg>
    );
  }

  if (icon === 'claude') {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <path d="M12 2.2c.55 0 1 .45 1 1v5.15l3.64-3.64a1 1 0 1 1 1.42 1.42L14.4 9.8l5.15-.01a1 1 0 1 1 0 2h-5.15l3.66 3.66a1 1 0 0 1-1.42 1.42L13 13.2v5.6a1 1 0 1 1-2 0v-5.6l-3.64 3.67a1 1 0 0 1-1.42-1.42L9.6 11.8H4.45a1 1 0 1 1 0-2H9.6L5.94 6.13a1 1 0 0 1 1.42-1.42L11 8.35V3.2c0-.55.45-1 1-1Z" />
      </svg>
    );
  }

  if (icon === 'openai') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
        <circle cx="12" cy="12" r="3.2" />
        <path d="M12 2.8a4.6 4.6 0 0 1 4.4 3.2A4.6 4.6 0 0 1 20 12a4.6 4.6 0 0 1-3.6 6A4.6 4.6 0 0 1 12 21.2a4.6 4.6 0 0 1-4.4-3.2A4.6 4.6 0 0 1 4 12a4.6 4.6 0 0 1 3.6-6A4.6 4.6 0 0 1 12 2.8Z" />
      </svg>
    );
  }

  if (icon === 'gemini') {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <path d="M12 2c.35 5.45 4.55 9.65 10 10-5.45.35-9.65 4.55-10 10-.35-5.45-4.55-9.65-10-10 5.45-.35 9.65-4.55 10-10Z" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />
    </svg>
  );
};
