import React, { useEffect, useState } from 'react';
import { UserProfile } from '../types';
import { avatarGradientStyle, safeAvatarPhotoURL } from '../utils/avatar';

interface UserAvatarProps {
  user: Pick<UserProfile, 'photoURL' | 'displayName' | 'avatarColor'>;
  /** Kelas ukuran, mis. "h-8 w-8". */
  className?: string;
  ringClassName?: string;
  /** Kelas ukuran huruf inisial (opsional, otomatis menyesuaikan untuk ukuran standar). */
  textClassName?: string;
}

/**
 * Foto profil pengguna dengan estetika obsidian-perak Lumi AI.
 * Mendukung foto Google, foto unggahan kustom (aman tervalidasi), serta avatar inisial berdimensi
 * ketika foto belum ada atau gagal dimuat.
 */
export const UserAvatar: React.FC<UserAvatarProps> = ({
  user,
  className = 'h-8 w-8',
  ringClassName = 'ring-1 ring-white/25',
  textClassName = 'text-xs',
}) => {
  const safeSrc = safeAvatarPhotoURL(user.photoURL);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [safeSrc]);

  const initial = ((user.displayName || '?').trim().charAt(0) || '?').toUpperCase();

  if (safeSrc && !failed) {
    return (
      <img
        src={safeSrc}
        alt={user.displayName || 'Foto profil'}
        className={`${className} ${ringClassName} shrink-0 rounded-full bg-[#090b10] object-cover shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)] select-none`}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <div
      aria-label={user.displayName || 'Avatar pengguna'}
      className={`${className} ${ringClassName} ${textClassName} relative flex shrink-0 items-center justify-center overflow-hidden rounded-full font-bold tracking-tight text-white shadow-[0_6px_18px_-6px_rgba(0,0,0,0.75)] select-none`}
      style={avatarGradientStyle(user.avatarColor)}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-full bg-[radial-gradient(circle_at_30%_22%,rgba(255,255,255,0.22),transparent_58%)]"
      />
      <span className="relative drop-shadow-[0_1px_2px_rgba(0,0,0,0.55)]">{initial}</span>
    </div>
  );
};
