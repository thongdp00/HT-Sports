import { useState } from 'react';

function hashColor(name: string): string {
  const palette = [
    '#1d4ed8',
    '#b91c1c',
    '#047857',
    '#6d28d9',
    '#c2410c',
    '#0f766e',
    '#334155',
    '#be123c',
  ];
  let sum = 0;
  for (let i = 0; i < name.length; i++) {
    sum = (sum * 31 + name.charCodeAt(i)) >>> 0;
  }
  return palette[sum % palette.length];
}

function getInitials(name: string): string {
  const words = name
    .replace(/CLB|FC|SC|AC|AS|United|Utd/gi, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return (name.trim().slice(0, 2) || 'HT').toUpperCase();
}

export function TeamBadge({
  name,
  logoUrl,
  sizeClass = 'w-12 h-12',
}: {
  name: string;
  logoUrl?: string;
  sizeClass?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  const shouldRenderImg = Boolean(logoUrl) && !imgFailed;
  const proxiedSrc = logoUrl ? `/api/image-proxy?url=${encodeURIComponent(logoUrl)}` : '';

  if (shouldRenderImg) {
    return (
      <div
        className={`${sizeClass} shrink-0 rounded-full bg-white flex items-center justify-center p-1 shadow-sm border border-slate-200/80 overflow-hidden`}
      >
        <img
          src={proxiedSrc}
          alt={name}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-contain"
        />
      </div>
    );
  }

  const bg = hashColor(name || 'HT');
  const initials = getInitials(name || 'HT');

  return (
    <div
      className={`${sizeClass} shrink-0 rounded-full flex items-center justify-center text-white font-extrabold text-[13px] tracking-tight shadow-sm border-2 border-white/90 select-none`}
      style={{
        background: `radial-gradient(circle at 30% 25%, rgba(255,255,255,0.28), rgba(0,0,0,0.18)), ${bg}`,
      }}
      aria-label={name}
      title={name}
    >
      {initials}
    </div>
  );
}
