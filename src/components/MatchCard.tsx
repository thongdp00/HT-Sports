import type { MatchItem } from '../shared/types';
import { TeamBadge } from './TeamBadge';

interface MatchCardProps {
  match: MatchItem;
  isFocused?: boolean;
  onSelect: (match: MatchItem) => void;
}

/**
 * Clean light-surface TV card modeled directly after attached 9.jpg:
 * kickoff time centered on top, bright red "• LIVE" indicator when live,
 * dual circular team emblems centered inside, and bold white title directly below.
 */
export function MatchCard({ match, isFocused = false, onSelect }: MatchCardProps) {
  return (
    <button
      type="button"
      data-match-card={match.id}
      data-focused={isFocused ? 'true' : undefined}
      onClick={() => onSelect(match)}
      className="group w-[212px] sm:w-[228px] shrink-0 text-left flex flex-col items-center focus:outline-none cursor-pointer"
      aria-label={`Xem ${match.title} từ ${match.source}${match.isLive ? ' (Đang trực tiếp)' : ''}`}
    >
      <div
        className={`tv-focusable w-full h-[126px] rounded-[14px] bg-[#eaecef] group-hover:bg-white group-focus:bg-white group-focus:ring-3 group-focus:ring-[#67b7ff] group-focus:scale-[1.035] group-focus:shadow-[0_0_0_3px_#67b7ff,0_10px_26px_rgba(10,132,255,0.35)] transition-all duration-150 flex flex-col items-center justify-between px-4 py-3 shadow-[0_6px_18px_rgba(0,0,0,0.28)] ${
          isFocused ? 'ring-3 ring-[#67b7ff] scale-[1.035] bg-white' : ''
        }`}
      >
        <div className="w-full flex items-center justify-center gap-2 min-h-[24px]">
          <span className="text-[16px] font-semibold text-[#1e293b] tabular-nums tracking-tight whitespace-nowrap">
            {match.displayTime}
          </span>
          {match.isLive && (
            <span className="inline-flex items-center gap-1 rounded-[5px] bg-[#e53945] px-2 py-0.5 text-[11px] font-bold text-white leading-none whitespace-nowrap">
              <span className="w-1.5 h-1.5 rounded-full bg-white" aria-hidden="true" />
              LIVE
            </span>
          )}
        </div>

        <div className="flex-1 w-full flex items-center justify-center gap-2.5">
          <TeamBadge name={match.teamA} logoUrl={match.logoA} sizeClass="w-13 h-13" />
          {match.isLive && match.scoreA !== undefined && match.scoreB !== undefined ? (
            <span
              className="min-w-[38px] text-center text-[15px] font-extrabold text-[#0f172a] tabular-nums tracking-tight whitespace-nowrap"
              aria-label={`Tỷ số ${match.scoreA} - ${match.scoreB}`}
            >
              {match.scoreA}-{match.scoreB}
            </span>
          ) : (
            <span className="text-[10px] font-bold tracking-wider text-slate-400 select-none" aria-hidden="true">
              VS
            </span>
          )}
          <TeamBadge name={match.teamB || match.source} logoUrl={match.logoB} sizeClass="w-13 h-13" />
        </div>
      </div>

      <p className="mt-2.5 w-full text-center text-[13.5px] font-semibold leading-snug text-slate-100 group-hover:text-white line-clamp-2 px-1">
        {match.title}
      </p>
    </button>
  );
}
