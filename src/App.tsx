import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Tv } from 'lucide-react';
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
  { id: 'all', label: 'Tất cả' },
  { id: 'football', label: 'Bóng đá' },
  { id: 'tennis', label: 'Tennis' },
  { id: 'basketball', label: 'Bóng rổ' },
  { id: 'volleyball', label: 'Bóng chuyền' },
  { id: 'billiards', label: 'Billiards' },
];

const CACHE_STORAGE_KEY = 'ht_sports_matches_cache_v1';
const PROFILE_STORAGE_KEY = 'ht_sports_net_profile_v1';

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

  const [selectedSport, setSelectedSport] = useState<SportId>('all');
  const [activeMatch, setActiveMatch] = useState<MatchItem | null>(null);

  const [networkProfile, setNetworkProfile] = useState<NetworkProfile>(() => {
    try {
      const v = localStorage.getItem(PROFILE_STORAGE_KEY);
      if (v === 'weak' || v === 'auto' || v === 'hd') return v;
    } catch {
      // Ignore
    }
    return 'weak';
  });

  const fetchMatches = async (force = false) => {
    if (force) setRefreshing(true);
    else if (!data) setLoading(true);
    setErrorMsg(null);
    try {
      const url = force ? '/api/matches?refresh=1' : '/api/matches';
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as MatchesResponse;
      setData(json);
      try {
        localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(json));
      } catch {
        // Ignore quota errors
      }
    } catch {
      if (!data) {
        setErrorMsg('Không thể tải danh sách trận đấu lúc này. Hãy kiểm tra mạng và thử lại.');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void fetchMatches(false);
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
        {loading && !data && (
          <div className="py-24 flex flex-col items-center justify-center text-slate-300 gap-3">
            <Tv className="w-8 h-8 text-sky-300 animate-pulse" />
            <p className="text-sm font-medium">Đang tải danh sách trận đấu từ easport…</p>
          </div>
        )}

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
              Hãy chọn môn thể thao khác hoặc chuyển về trạng thái Tất cả.
            </p>
            <button
              type="button"
              onClick={() => setSelectedSport('all')}
              className="mt-4 rounded-lg bg-sky-600 hover:bg-sky-500 px-4 py-2 text-sm font-semibold text-white transition-colors cursor-pointer"
            >
              Hiển thị tất cả trận
            </button>
          </div>
        )}

        {filteredSources.map((group) => (
          <SourceRow
            key={group.name}
            group={group}
            focusedMatchId={activeMatch?.id}
            onSelectMatch={(match) => setActiveMatch(match)}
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
