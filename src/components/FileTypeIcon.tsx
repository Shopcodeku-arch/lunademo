import React from 'react';
import { detectFileKind, fileBadgeLabel, KIND_META, type FileKind } from '../utils/fileType';

interface FileTypeIconProps {
  name: string;
  type?: string;
  /** Lebar ikon dalam px (tinggi = 1,2 x lebar). */
  size?: number;
  className?: string;
}

/** Gambar kecil di tengah halaman sesuai jenis berkas. Area: x 9–31, y 17–28. */
function Glyph({ kind, color }: { kind: FileKind; color: string }) {
  switch (kind) {
    case 'excel':
    case 'csv':
      return (
        <g fill="none" stroke={color} strokeWidth="1.2" opacity="0.8">
          <rect x="9" y="17" width="22" height="11" rx="1.5" />
          <path d="M16.3 17v11M23.7 17v11M9 22.5h22" />
        </g>
      );
    case 'powerpoint':
      return (
        <g>
          <rect x="9" y="17" width="22" height="11" rx="1.5" fill="none" stroke={color} strokeWidth="1.2" opacity="0.8" />
          <rect x="13" y="22" width="3" height="4" rx="0.6" fill={color} opacity="0.85" />
          <rect x="18.5" y="20" width="3" height="6" rx="0.6" fill={color} opacity="0.85" />
          <rect x="24" y="23.5" width="3" height="2.5" rx="0.6" fill={color} opacity="0.85" />
        </g>
      );
    case 'code':
      return (
        <path
          d="M15 19l-4.5 4.5L15 28M25 19l4.5 4.5L25 28M22 18l-4 11"
          fill="none"
          stroke={color}
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    case 'data':
      return (
        <text x="20" y="27" textAnchor="middle" fontSize="12" fontWeight="800" fill={color} fontFamily="ui-monospace, Menlo, monospace">
          {'{ }'}
        </text>
      );
    case 'archive':
      return (
        <g fill={color} opacity="0.85">
          <rect x="18" y="4" width="3" height="2.4" rx="0.5" />
          <rect x="21" y="6.8" width="3" height="2.4" rx="0.5" />
          <rect x="18" y="9.6" width="3" height="2.4" rx="0.5" />
          <rect x="21" y="12.4" width="3" height="2.4" rx="0.5" />
          <rect x="17.2" y="15.4" width="7.6" height="9" rx="2" fill="none" stroke={color} strokeWidth="1.4" />
        </g>
      );
    case 'image':
      return (
        <g fill={color}>
          <path d="M9 28l6.5-8.5 4.2 5.2 3-3.2L31 28z" opacity="0.85" />
          <circle cx="26.5" cy="21" r="2.2" />
        </g>
      );
    case 'audio':
      return (
        <g fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M17.5 26V19l9-2v7" />
          <circle cx="15.3" cy="26.2" r="2.2" fill={color} stroke="none" />
          <circle cx="24.3" cy="24.2" r="2.2" fill={color} stroke="none" />
        </g>
      );
    case 'video':
      return (
        <g>
          <rect x="9" y="17" width="22" height="11" rx="2.2" fill={color} opacity="0.2" />
          <path d="M18 19.5l6.2 3-6.2 3z" fill={color} />
        </g>
      );
    default:
      // Dokumen, PDF, teks, dan lainnya: baris teks
      return (
        <g fill="#C3C8D8">
          <rect x="9" y="17" width="14" height="2.2" rx="1.1" />
          <rect x="9" y="21.6" width="22" height="2.2" rx="1.1" />
          <rect x="9" y="26.2" width="18" height="2.2" rx="1.1" />
        </g>
      );
  }
}

/**
 * Ikon berkas bergaya "halaman dengan sudut terlipat" + lencana jenis (PDF, DOC, XLS, ...).
 * Warna lencana mengikuti jenis berkas. Tidak ada warna ungu.
 */
export const FileTypeIcon: React.FC<FileTypeIconProps> = React.memo(({ name, type, size = 40, className }) => {
  const kind = detectFileKind(name, type);
  const meta = KIND_META[kind];
  const label = fileBadgeLabel(name, kind);
  const fontSize = label.length <= 3 ? 8 : label.length === 4 ? 6.8 : 5.8;
  const badgeW = Math.min(35, 9 + label.length * 5.4);

  return (
    <svg
      viewBox="0 0 40 48"
      width={size}
      height={Math.round(size * 1.2)}
      className={className}
      role="img"
      aria-label={meta.label}
      style={{ flexShrink: 0 }}
    >
      <path
        d="M7 2h18l12 12v27a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5z"
        fill="#F4F5F9"
        stroke="rgba(0,0,0,0.18)"
        strokeWidth="0.8"
      />
      <path d="M25 2v10.5a1.5 1.5 0 0 0 1.5 1.5H37z" fill="#D5D9E5" />
      <Glyph kind={kind} color={meta.color} />
      <rect x="0.5" y="30.5" width={badgeW} height="12" rx="3" fill={meta.color} />
      <text
        x={0.5 + badgeW / 2}
        y="39.2"
        textAnchor="middle"
        fontSize={fontSize}
        fontWeight="800"
        fill="#fff"
        letterSpacing="0.2"
        fontFamily="'Plus Jakarta Sans', system-ui, -apple-system, 'Segoe UI', sans-serif"
      >
        {label}
      </text>
    </svg>
  );
});
FileTypeIcon.displayName = 'FileTypeIcon';
