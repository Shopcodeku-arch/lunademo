import React from 'react';

export const DexterLoader: React.FC = () => {
  return (
    <div role="status" aria-live="polite" className="inline-flex items-center gap-2.5 py-1.5 select-none">
      <span className="luna-thinking-orb relative flex h-4 w-4 shrink-0 items-center justify-center" aria-hidden="true">
        <span className="absolute inset-0 animate-ping rounded-full bg-violet-500/35 [animation-duration:1.8s]" />
        <span className="relative h-2.5 w-2.5 rounded-full bg-gradient-to-tr from-violet-500 via-purple-400 to-fuchsia-300 shadow-[0_0_12px_rgba(167,139,250,0.85)]" />
      </span>
      <span className="luna-shimmer-text text-[13px] font-medium tracking-[-0.01em]">
        Luna sedang berpikir mendalam…
      </span>
    </div>
  );
};
