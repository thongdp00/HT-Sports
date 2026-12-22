import { useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { MatchItem, SourceGroup } from '../shared/types';
import { MatchCard } from './MatchCard';

interface SourceRowProps {
  group: SourceGroup;
  focusedMatchId?: string | null;
  onSelectMatch: (match: MatchItem) => void;
}

export function SourceRow({ group, focusedMatchId, onSelectMatch }: SourceRowProps) {
  const rowRef = useRef<HTMLDivElement | null>(null);

  const scrollRow = (dir: -1 | 1) => {
    const el = rowRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * 680, behavior: 'smooth' });
  };

  return (
    <section aria-label={`Nguồn ${group.name}`} className="mb-7 last:mb-2">
      <div className="flex items-center justify-between gap-4 mb-3 px-1">
        <div className="flex items-baseline gap-3 min-w-0">
          <h2 className="text-[20px] sm:text-[22px] font-bold tracking-tight text-white truncate">
            {group.name}
          </h2>
          <span className="text-xs text-slate-400 tabular-nums whitespace-nowrap shrink-0">
            {group.matches.length} trận
            {group.liveCount > 0 ? ` · ${group.liveCount} trực tiếp` : ''}
          </span>
        </div>

        <div className="hidden sm:flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => scrollRow(-1)}
            className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/15 text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
            aria-label={`Cuộn trái danh sách ${group.name}`}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => scrollRow(1)}
            className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/15 text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
            aria-label={`Cuộn phải danh sách ${group.name}`}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div
        ref={rowRef}
        data-tv-row="source"
        className="tv-scroll-row flex items-start gap-4 overflow-x-auto pb-2 px-1 -mx-1"
      >
        {group.matches.map((match) => (
          <MatchCard
            key={match.id}
            match={match}
            isFocused={focusedMatchId === match.id}
            onSelect={onSelectMatch}
          />
        ))}
      </div>
    </section>
  );
}
