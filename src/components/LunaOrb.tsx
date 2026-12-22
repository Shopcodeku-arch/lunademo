import React, { useId } from 'react';

interface LunaOrbProps {
  /** Faktor skala dari 100px. 0.32 = 32px. */
  size?: number;
  className?: string;
  /** true = Black Hole beranimasi (saat Lumi memproses/berpikir/menulis). false = diam statis. */
  animated?: boolean;
}

/**
 * Avatar profil Lumi: siluet Gargantua Black Hole monokrom (miring diagonal ~33°).
 * Animasi piringan akresi & cincin foton hanya berjalan saat `animated` bernilai true;
 * begitu jawaban selesai atau dihentikan, seluruh animasi berhenti total.
 */
export const LunaOrb: React.FC<LunaOrbProps> = ({ size = 0.32, className = '', animated = false }) => {
  const uid = useId().replace(/:/g, '');
  const dim = Math.max(16, Math.round(100 * size));
  const bladeId = `lumi-bh-blade-${uid}`;
  const haloId = `lumi-bh-halo-${uid}`;
  const lensTopId = `lumi-bh-lens-top-${uid}`;
  const lensBotId = `lumi-bh-lens-bot-${uid}`;
  const photonId = `lumi-bh-photon-${uid}`;

  return (
    <span
      aria-hidden="true"
      className={`lumi-bh-orb ${animated ? 'lumi-bh-orb-active' : ''} ${className}`}
      style={{ width: dim, height: dim }}
    >
      <svg
        viewBox="0 0 100 100"
        fill="none"
        className="h-full w-full overflow-visible"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <radialGradient id={haloId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.28" />
            <stop offset="48%" stopColor="#d4d8e4" stopOpacity="0.16" />
            <stop offset="76%" stopColor="#8a90a2" stopOpacity="0.05" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0" />
          </radialGradient>

          <linearGradient id={bladeId} x1="0%" y1="50%" x2="100%" y2="50%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
            <stop offset="16%" stopColor="#cfd4e2" stopOpacity="0.55" />
            <stop offset="34%" stopColor="#ffffff" stopOpacity="0.96" />
            <stop offset="50%" stopColor="#eef0f6" stopOpacity="0.88" />
            <stop offset="68%" stopColor="#ffffff" stopOpacity="0.96" />
            <stop offset="86%" stopColor="#cfd4e2" stopOpacity="0.52" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>

          <linearGradient id={lensTopId} x1="15%" y1="100%" x2="85%" y2="0%">
            <stop offset="0%" stopColor="#d5d9e6" stopOpacity="0.28" />
            <stop offset="45%" stopColor="#ffffff" stopOpacity="0.98" />
            <stop offset="82%" stopColor="#dfe3ef" stopOpacity="0.6" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0.08" />
          </linearGradient>

          <linearGradient id={lensBotId} x1="85%" y1="0%" x2="15%" y2="100%">
            <stop offset="0%" stopColor="#d5d9e6" stopOpacity="0.24" />
            <stop offset="45%" stopColor="#ffffff" stopOpacity="0.95" />
            <stop offset="82%" stopColor="#dfe3ef" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0.08" />
          </linearGradient>

          <linearGradient id={photonId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.98" />
            <stop offset="45%" stopColor="#d0d4e0" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0.95" />
          </linearGradient>
        </defs>

        {/* Halo korona tipis */}
        <circle cx="50" cy="50" r="46" fill={`url(#${haloId})`} className="lumi-bh-halo" />

        <g transform="rotate(-33 50 50)">
          {/* Lengkung gravitasi atas (di belakang event horizon) */}
          <path
            d="M21 48.5C22.5 29.5 34.5 19 50 19C65.5 19 77.5 29.5 79 48.5"
            stroke={`url(#${lensTopId})`}
            strokeWidth="7.5"
            strokeLinecap="round"
            className="lumi-bh-lens"
          />
          <path
            d="M25.5 48.5C27 33 36.8 24 50 24C63.2 24 73 33 74.5 48.5"
            stroke="#05060a"
            strokeWidth="2.8"
          />

          {/* Lengkung gravitasi bawah */}
          <path
            d="M22.5 51.5C24.5 70 35.8 80 50 80C64.2 80 75.5 70 77.5 51.5"
            stroke={`url(#${lensBotId})`}
            strokeWidth="6.4"
            strokeLinecap="round"
            className="lumi-bh-lens"
          />

          {/* Piringan akresi bagian belakang */}
          <ellipse cx="50" cy="50" rx="46" ry="3.8" fill={`url(#${bladeId})`} opacity="0.45" className="lumi-bh-blade" />

          {/* Event Horizon (inti hitam pekat) */}
          <circle cx="50" cy="50" r="22.8" fill="#020204" />

          {/* Cincin foton perak tajam */}
          <circle
            cx="50"
            cy="50"
            r="22.8"
            stroke={`url(#${photonId})`}
            strokeWidth="1.35"
            className="lumi-bh-photon"
          />
          <circle cx="50" cy="50" r="20.4" stroke="#ffffff" strokeOpacity="0.32" strokeWidth="0.7" />

          {/* Piringan akresi utama di depan event horizon */}
          <path
            d="M2 50.6C18 48.1 34 47.4 50 47.4C66 47.4 82 48.1 98 50.6C82 52.3 66 52.8 50 52.8C34 52.8 18 52.3 2 50.6Z"
            fill={`url(#${bladeId})`}
            className="lumi-bh-blade"
          />
          <path
            d="M11 49.9C24 48.9 37 48.6 50 48.6C63 48.6 76 48.9 89 49.9"
            stroke="#ffffff"
            strokeOpacity="0.95"
            strokeWidth="1.1"
            strokeLinecap="round"
          />
          <path
            d="M19 51.3C30 50.8 40 50.6 50 50.6C60 50.6 70 50.8 81 51.3"
            stroke="#06070c"
            strokeOpacity="0.72"
            strokeWidth="1"
            strokeLinecap="round"
          />

          {/* Orbit partikel foton hanya aktif saat memproses */}
          {animated && (
            <circle
              cx="50"
              cy="50"
              r="28.5"
              stroke="#ffffff"
              strokeOpacity="0.7"
              strokeWidth="1.3"
              strokeDasharray="16 62 8 92"
              strokeLinecap="round"
              className="lumi-bh-orbit"
            />
          )}
        </g>
      </svg>
    </span>
  );
};
