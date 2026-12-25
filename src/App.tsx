import { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { filterSourcesByCriteria } from './shared/m3uParser';
import type {
  MatchItem,
  MatchesResponse,
  NetworkProfile,
  SportId,
} from './shared/types';
import { SportIcon } from './components/SportIcons';
import { SourceRow } from './components/SourceRow';
import { FullscreenPlayer } from './components/FullscreenPlayer';

const CATEGORIES: { id: SportId; label: string }[] = [
  { id: 'football', label: 'Bóng đá' },
  { id: 'tennis', label: 'Tennis' },
  { id: 'basketball', label: 'Bóng rổ' },
  { id: 'volleyball', label: 'Bóng chuyền' },
  { id: 'billiards', label: 'Billiards' },
];

const CACHE_STORAGE_KEY = 'ht_sports_matches_cache_v1';
const PROFILE_STORAGE_KEY = 'ht_sports_net_profile_v1';

const AUTO_REFRESH_INTERVAL_MS = 30_000;
const FOCUS_REFRESH_MIN_AGE_MS = 10_000;

export default function App() {
  const [data, setData] = useState<MatchesResponse | null>(() => {
    try {
      const cached = localStorage.getItem(CACHE_STORAGE_KEY);
      if (cached) return JSON.parse(cached) as MatchesResponse;
    } catch {
      // Ignore cache error
    }
    return null;
  });
  const [loading, setLoading] = useState<boolean>(!data);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [selectedSport, setSelectedSport] = useState<SportId>('football');
  const [activeMatch, setActiveMatch] = useState<MatchItem | null>(null);
  const lastMatchIdRef = useRef<string | null>(null);
  const hasDataRef = useRef<boolean>(Boolean(data));
  const inFlightRef = useRef<boolean>(false);
  const lastUpdatedAtRef = useRef<number>(0);

  const [networkProfile, setNetworkProfile] = useState<NetworkProfile>(() => {
    try {
      const v = localStorage.getItem(PROFILE_STORAGE_KEY);
      if (v === 'weak' || v === 'auto' || v === 'hd') return v;
    } catch {
      // Ignore
    }
    return 'weak';
  });

  useEffect(() => {
    hasDataRef.current = Boolean(data);
  }, [data]);

  const fetchMatches = async (force = true, options?: { silent?: boolean }) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    const silent = Boolean(options?.silent);
    if (!silent) {
      if (force) setRefreshing(true);
      else if (!hasDataRef.current) setLoading(true);
    }
    if (!silent) setErrorMsg(null);
    try {
      const url = force ? '/api/matches?refresh=1' : '/api/matches';
      const res = await fetch(url, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as MatchesResponse;
      lastUpdatedAtRef.current = Date.now();
      if (json.sources.length > 0 || !hasDataRef.current) {
        setData(json);
        hasDataRef.current = true;
        setErrorMsg(null);
        try {
          localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(json));
        } catch {
          // Ignore quota errors
        }
      }
    } catch {
      if (!hasDataRef.current) {
        setErrorMsg('Không thể tải danh sách trận đấu lúc này. Hãy kiểm tra mạng và thử lại.');
      }
    } finally {
      inFlightRef.current = false;
      setLoading(false);
      if (!silent) setRefreshing(false);
    }
  };

  useEffect(() => {
    void fetchMatches(true, { silent: true });

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchMatches(true, { silent: true });
      }
    }, AUTO_REFRESH_INTERVAL_MS);

    const onVisibilityOrFocus = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastUpdatedAtRef.current >= FOCUS_REFRESH_MIN_AGE_MS
      ) {
        void fetchMatches(true, { silent: true });
      }
    };

    const onOnline = () => {
      void fetchMatches(true, { silent: true });
    };

    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);
    window.addEventListener('online', onOnline);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
      window.removeEventListener('online', onOnline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(PROFILE_STORAGE_KEY, networkProfile);
    } catch {
      // Ignore
    }
  }, [networkProfile]);

  const filteredSources = useMemo(() => {
    if (!data) return [];
    return filterSourcesByCriteria(data.sources, selectedSport, 'all', '');
  }, [data, selectedSport]);

  const flatPlaylist = useMemo(
    () => filteredSources.flatMap((g) => g.matches),
    [filteredSources]
  );

  // Auto-focus first match card (or last viewed match) once data loads so TV Remote OK works immediately
  useEffect(() => {
    if (activeMatch || filteredSources.length === 0) return;
    if (document.activeElement && document.activeElement !== document.body) return;
    const selector = lastMatchIdRef.current
      ? `button[data-match-card="${lastMatchIdRef.current}"]`
      : 'button[data-match-card]';
    const target =
      document.querySelector<HTMLButtonElement>(selector) ??
      document.querySelector<HTMLButtonElement>('button[data-match-card]');
    target?.focus({ preventScroll: true });
  }, [filteredSources.length, activeMatch]);

  // Spatial D-pad / Android TV Remote arrow navigation across category bar & source shelves
  useEffect(() => {
    if (activeMatch) return;

    const getRows = (): HTMLButtonElement[][] => {
      const rows: HTMLButtonElement[][] = [];
      const navButtons = Array.from(
        document.querySelectorAll<HTMLButtonElement>('nav[data-tv-row="nav"] button')
      );
      if (navButtons.length > 0) rows.push(navButtons);

      const sourceRows = document.querySelectorAll<HTMLElement>('div[data-tv-row="source"]');
      sourceRows.forEach((row) => {
        const cards = Array.from(row.querySelectorAll<HTMLButtonElement>('button[data-match-card]'));
        if (cards.length > 0) rows.push(cards);
      });
      return rows;
    };

    const focusItem = (el: HTMLButtonElement | undefined) => {
      if (!el) return;
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key;
      if (
        key !== 'ArrowRight' &&
        key !== 'ArrowLeft' &&
        key !== 'ArrowDown' &&
        key !== 'ArrowUp' &&
        key !== 'Ok' &&
        key !== 'Select'
      ) {
        return;
      }

      const active = document.activeElement as HTMLButtonElement | null;

      if (key === 'Ok' || key === 'Select') {
        if (active && active.tagName === 'BUTTON') {
          e.preventDefault();
          active.click();
        }
        return;
      }

      const rows = getRows();
      if (rows.length === 0) return;

      let rowIdx = -1;
      let colIdx = -1;
      for (let r = 0; r < rows.length; r++) {
        const c = active ? rows[r].indexOf(active) : -1;
        if (c !== -1) {
          rowIdx = r;
          colIdx = c;
          break;
        }
      }

      e.preventDefault();
      if (rowIdx === -1) {
        // Nothing focused yet -> jump to first match card (or first category if empty)
        const targetRow = rows.length > 1 ? rows[1] : rows[0];
        focusItem(targetRow[0]);
        return;
      }

      if (key === 'ArrowRight') {
        focusItem(rows[rowIdx][Math.min(colIdx + 1, rows[rowIdx].length - 1)]);
      } else if (key === 'ArrowLeft') {
        focusItem(rows[rowIdx][Math.max(colIdx - 1, 0)]);
      } else if (key === 'ArrowDown') {
        const nextRow = Math.min(rowIdx + 1, rows.length - 1);
        const nextCol = Math.min(colIdx, rows[nextRow].length - 1);
        focusItem(rows[nextRow][nextCol]);
      } else if (key === 'ArrowUp') {
        const prevRow = Math.max(rowIdx - 1, 0);
        const prevCol = Math.min(colIdx, rows[prevRow].length - 1);
        focusItem(rows[prevRow][prevCol]);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeMatch, filteredSources]);

  return (
    <div className="ht-tv-backdrop min-h-screen flex flex-col text-slate-100">
      {/* Top TV Header: Brand logo + Sport category tile bar (matches 9.jpg) + Actions */}
      <header className="w-full max-w-[1440px] mx-auto px-4 sm:px-8 pt-4 pb-2">
        <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-4">
          {/* Brand Zone: HT Sports logo */}
          <div className="flex items-center gap-2.5 shrink-0">
            <img
              src="/assets/aistudio/HT_Sports_6f1011dc.webp"
              alt="HT Sports"
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-full object-cover shadow-lg border border-sky-400/35 shrink-0"
            />
            <span className="text-xl font-extrabold tracking-tight text-white whitespace-nowrap shrink-0">
              HT Sports
            </span>
          </div>

          {/* Minimal refresh control */}
          <div className="flex items-center shrink-0 xl:order-3">
            <button
              type="button"
              onClick={() => void fetchMatches(true)}
              disabled={refreshing}
              className="inline-flex items-center justify-center rounded-xl bg-white/8 hover:bg-white/15 border border-white/15 p-2.5 text-slate-200 hover:text-white transition-colors shrink-0 cursor-pointer disabled:opacity-60"
              aria-label="Làm mới lịch phát trực tiếp"
              title="Làm mới nguồn easport"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* Sport Category Tiles modeled closely after attached 9.jpg */}
          <nav
            data-tv-row="nav"
            aria-label="Danh mục môn thể thao"
            className="w-full xl:w-auto xl:order-2 tv-scroll-row flex items-stretch justify-start xl:justify-center gap-2.5 overflow-x-auto py-1"
          >
            {CATEGORIES.map((cat) => {
              const isActive = selectedSport === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setSelectedSport(cat.id)}
                  className={`tv-focusable shrink-0 w-[114px] sm:w-[126px] h-[72px] sm:h-[78px] rounded-[15px] flex flex-col items-center justify-center gap-1 transition-all duration-150 cursor-pointer border ${
                    isActive
                      ? 'bg-gradient-to-b from-[#5c94c6]/90 to-[#3e719f]/90 border-[#93d0ff] shadow-[0_0_22px_rgba(91,176,255,0.35)]'
                      : 'bg-[#1c232e]/72 hover:bg-[#273140]/88 border-slate-400/40'
                  }`}
                >
                  <SportIcon sport={cat.id} className="w-7 h-7 sm:w-8 sm:h-8" />
                  <span className="text-[13px] sm:text-[14px] font-bold text-white whitespace-nowrap leading-none">
                    {cat.label}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content: Grouped TV source rows */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-8 pt-3 pb-10">
        {errorMsg && !data && (
          <div className="my-12 rounded-2xl bg-slate-900/80 border border-slate-700 p-8 text-center">
            <p className="text-sm text-slate-200 mb-4">{errorMsg}</p>
            <button
              type="button"
              onClick={() => void fetchMatches(true)}
              className="rounded-lg bg-sky-600 hover:bg-sky-500 px-5 py-2 text-sm font-semibold text-white transition-colors cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        )}

        {!loading && filteredSources.length === 0 && (
          <div className="my-16 rounded-2xl bg-white/5 border border-white/10 p-10 text-center">
            <p className="text-base font-semibold text-white">Không có trận phù hợp bộ lọc</p>
            <p className="text-sm text-slate-300 mt-1.5">
              Hãy chọn môn thể thao khác để xem các trận đang phát.
            </p>
            <button
              type="button"
              onClick={() => setSelectedSport('football')}
              className="mt-4 rounded-lg bg-sky-600 hover:bg-sky-500 px-4 py-2 text-sm font-semibold text-white transition-colors cursor-pointer"
            >
              Xem Bóng đá
            </button>
          </div>
        )}

        {filteredSources.map((group) => (
          <SourceRow
            key={group.name}
            group={group}
            focusedMatchId={activeMatch?.id}
            onSelectMatch={(match) => {
              lastMatchIdRef.current = match.id;
              setActiveMatch(match);
            }}
          />
        ))}
      </main>

      {/* Auto-fullscreen player when any match is selected */}
      {activeMatch && (
        <FullscreenPlayer
          match={activeMatch}
          playlist={flatPlaylist}
          networkProfile={networkProfile}
          onNetworkProfileChange={setNetworkProfile}
          onSwitchMatch={(next) => setActiveMatch(next)}
          onClose={() => setActiveMatch(null)}
        />
      )}
    </div>
  );
}
