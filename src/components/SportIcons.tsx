import type { SportId } from '../shared/types';

export function SportIcon({ sport, className = 'w-9 h-9' }: { sport: SportId; className?: string }) {
  switch (sport) {
    case 'football':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <circle cx="24" cy="24" r="20" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="1.5" />
          <polygon points="24,13 32,19 29,29 19,29 16,19" fill="#1e293b" />
          <path d="M24 4 L24 13 M32 19 L41 16 M29 29 L35 38 M19 29 L13 38 M16 19 L7 16" stroke="#1e293b" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M16 7 L24 4 L32 7 M42 26 L41 16 M24 44 L35 38 M13 38 L24 44 M6 26 L7 16" stroke="#1e293b" strokeWidth="2" strokeLinecap="round" opacity="0.7" />
        </svg>
      );
    case 'tennis':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <ellipse cx="26" cy="18" rx="10" ry="13" transform="rotate(24 26 18)" fill="#dc2626" fillOpacity="0.2" stroke="#22c55e" strokeWidth="3" />
          <path d="M22 8 L30 28 M17 16 L35 20 M20 26 L14 40" stroke="#e2e8f0" strokeWidth="2" strokeLinecap="round" />
          <circle cx="15" cy="30" r="8" fill="#a3e635" stroke="#65a30d" strokeWidth="1.5" />
          <path d="M9 26 C13 28 14 33 11 36 M21 26 C17 28 16 33 19 36" stroke="#f8fafc" strokeWidth="1.6" fill="none" />
        </svg>
      );
    case 'basketball':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <circle cx="24" cy="24" r="19.5" fill="#f97316" stroke="#c2410c" strokeWidth="1.5" />
          <path d="M5 24 H43 M24 5 V43 M10 10 C18 18 18 30 10 38 M38 10 C30 18 30 30 38 38" stroke="#7c2d12" strokeWidth="2.2" fill="none" />
        </svg>
      );
    case 'volleyball':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <circle cx="24" cy="24" r="19.5" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="1.5" />
          <path d="M24 24 C22 14 29 7 37 10 A19.5 19.5 0 0 1 43 24 Z" fill="#2563eb" />
          <path d="M24 24 C15 29 7 25 6 16 A19.5 19.5 0 0 1 24 4.5 Z" fill="#facc15" />
          <path d="M24 24 C32 30 30 40 22 43 A19.5 19.5 0 0 1 5.5 29 Z" fill="#e2e8f0" />
          <path d="M24 24 L24 4.5 M24 24 L42 30 M24 24 L7 31" stroke="#0f172a" strokeWidth="1.8" opacity="0.6" />
        </svg>
      );
    case 'billiards':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <circle cx="24" cy="24" r="19.5" fill="#fef08a" stroke="#ca8a04" strokeWidth="1.5" />
          <circle cx="24" cy="24" r="9.5" fill="#ffffff" />
          <text x="24" y="29" textAnchor="middle" fontSize="13" fontWeight="800" fill="#0f172a" fontFamily="Be Vietnam Pro, sans-serif">
            9
          </text>
        </svg>
      );
    case 'all':
    default:
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <rect x="6" y="10" width="36" height="24" rx="4" fill="#1e3a5f" stroke="#7dd3fc" strokeWidth="2.2" />
          <polygon points="20,16 32,22 20,28" fill="#f8fafc" />
          <path d="M16 38 H32" stroke="#93c5fd" strokeWidth="3" strokeLinecap="round" />
        </svg>
      );
  }
}
