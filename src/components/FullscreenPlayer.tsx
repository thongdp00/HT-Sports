import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import mpegts from 'mpegts.js';
import {
  ArrowLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  RefreshCw,
} from 'lucide-react';
import type { MatchItem, NetworkProfile } from '../shared/types';
import { TeamBadge } from './TeamBadge';

interface FullscreenPlayerProps {
  match: MatchItem;
  playlist: MatchItem[];
  networkProfile: NetworkProfile;
  onNetworkProfileChange: (profile: NetworkProfile) => void;
  onSwitchMatch: (next: MatchItem) => void;
  onClose: () => void;
}

export function FullscreenPlayer({
  match,
  playlist,
  networkProfile,
  onSwitchMatch,
  onClose,
}: FullscreenPlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const mpegtsRef = useRef<mpegts.Player | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  const manualSelectRef = useRef(false);
  const [streamIdx, setStreamIdx] = useState(0);
  const [statusText, setStatusText] = useState('Đang kết nối luồng phát…');
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);

  const currentStream = match.streams[streamIdx] ?? match.streams[0];
  const currentMatchPos = playlist.findIndex((m) => m.id === match.id);

  // Reset server index when switching match
  useEffect(() => {
    manualSelectRef.current = false;
    setStreamIdx(0);
    setPlaybackError(null);
    setStatusText(`Đang chuyển kênh: ${match.title}`);
  }, [match.id, match.title]);

  const closingRef = useRef(false);
  const pushedHistoryRef = useRef(false);
  const hadNativeFsRef = useRef(false);

  const closeOnce = (fromPopState = false) => {
    if (closingRef.current) return;
    closingRef.current = true;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
    }
    if (!fromPopState && pushedHistoryRef.current && window.history.state?.htPlayer) {
      window.history.back();
    }
    onClose();
  };

  // Auto-enter fullscreen cleanly and ensure 1 single Back / Escape press returns to match list
  useEffect(() => {
    const el = containerRef.current;

    if (!window.history.state?.htPlayer) {
      window.history.pushState({ htPlayer: true }, '');
      pushedHistoryRef.current = true;
    }

    if (el && typeof el.requestFullscreen === 'function' && !document.fullscreenElement) {
      el.requestFullscreen().catch(() => {
        // Fallback smoothly to full-viewport CSS fullscreen inside sandboxed iframes
      });
    }

    const onFsChange = () => {
      const nowFs = Boolean(document.fullscreenElement);
      setIsNativeFullscreen(nowFs);
      if (nowFs) {
        hadNativeFsRef.current = true;
      } else if (hadNativeFsRef.current && !closingRef.current) {
        // User pressed Escape/Back to exit native fullscreen -> return directly to match selection in 1 press
        closeOnce(false);
      }
    };

    const onPopState = () => {
      if (!closingRef.current) {
        closeOnce(true);
      }
    };

    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('popstate', onPopState);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('popstate', onPopState);
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => undefined);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keyboard / Android TV remote handling inside fullscreen player
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'BrowserBack') {
        e.preventDefault();
        closeOnce(false);
      } else if (e.key === 'ArrowUp' || e.key === 'ChannelUp') {
        e.preventDefault();
        stepMatch(-1);
      } else if (e.key === 'ArrowDown' || e.key === 'ChannelDown') {
        e.preventDefault();
        stepMatch(1);
      } else {
        revealControls();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const revealControls = () => {
    setControlsVisible(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => setControlsVisible(false), 8000);
  };

  useEffect(() => {
    revealControls();
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match.id, streamIdx]);

  // Reuse <video> element and re-attach hls.js / mpegts.js cleanly for lag-free channel switching
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !currentStream) return;

    setPlaybackError(null);

    const destroyEngines = () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (mpegtsRef.current) {
        try {
          mpegtsRef.current.pause();
          mpegtsRef.current.unload();
          mpegtsRef.current.detachMediaElement();
          mpegtsRef.current.destroy();
        } catch {
          // Ignore teardown errors during rapid channel switching
        }
        mpegtsRef.current = null;
      }
      video.removeAttribute('src');
      video.load();
    };

    destroyEngines();

    const params = new URLSearchParams({ url: currentStream.url });
    if (currentStream.headers['Referer']) params.set('ref', currentStream.headers['Referer']);
    if (currentStream.headers['User-Agent']) params.set('ua', currentStream.headers['User-Agent']);
    const proxyUrl = `/api/stream-proxy?${params.toString()}`;
    const checkUrl = `/api/stream-check?${params.toString()}`;

    const lowerUrl = currentStream.url.toLowerCase();
    const isHls = currentStream.format === 'hls' || lowerUrl.includes('.m3u8');
    const isFlv = currentStream.format === 'flv' || /\.flv(\?|$)/i.test(lowerUrl);

    let effectDisposed = false;
    let engineCleanup: (() => void) | null = null;
    const checkController = new AbortController();

    const startPlayback = () => {
      if (effectDisposed) return;

      if (isHls && Hls.isSupported()) {
        let cancelled = false;
        let lastTime = -1;
        let stuckTicks = 0;
        let reloadedOnce = false;
        setStatusText(`Đang kết nối HLS · ${currentStream.label}`);

        const config =
          networkProfile === 'weak'
            ? {
                maxBufferLength: 16,
                maxMaxBufferLength: 32,
                backBufferLength: 4,
                liveSyncDuration: 4,
                liveMaxLatencyDuration: 12,
                maxLiveSyncPlaybackRate: 1.05,
                maxBufferHole: 1.0,
                nudgeOffset: 0.3,
                nudgeMaxRetry: 10,
                fragLoadingTimeOut: 12000,
                manifestLoadingTimeOut: 8000,
                levelLoadingTimeOut: 8000,
                fragLoadingMaxRetry: 4,
                manifestLoadingMaxRetry: 4,
                levelLoadingMaxRetry: 4,
                lowLatencyMode: false,
              }
            : networkProfile === 'hd'
              ? {
                  maxBufferLength: 12,
                  maxMaxBufferLength: 24,
                  backBufferLength: 4,
                  liveSyncDuration: 3,
                  liveMaxLatencyDuration: 9,
                  maxLiveSyncPlaybackRate: 1.05,
                  maxBufferHole: 0.8,
                  nudgeOffset: 0.25,
                  nudgeMaxRetry: 8,
                  fragLoadingTimeOut: 10000,
                  manifestLoadingTimeOut: 8000,
                  fragLoadingMaxRetry: 3,
                  lowLatencyMode: false,
                }
              : {
                  maxBufferLength: 14,
                  maxMaxBufferLength: 28,
                  backBufferLength: 4,
                  liveSyncDuration: 3.5,
                  liveMaxLatencyDuration: 11,
                  maxLiveSyncPlaybackRate: 1.05,
                  maxBufferHole: 0.9,
                  nudgeOffset: 0.3,
                  nudgeMaxRetry: 8,
                  fragLoadingTimeOut: 12000,
                  manifestLoadingTimeOut: 8000,
                  fragLoadingMaxRetry: 4,
                  lowLatencyMode: false,
                };

        const hls = new Hls(config);
        hlsRef.current = hls;

        const onPlaying = () => {
          if (cancelled) return;
          setPlaybackError(null);
          setStatusText(`Đang phát · ${currentStream.label}`);
        };
        video.addEventListener('playing', onPlaying);

        // Forward-only stall recovery: NEVER seek backwards to liveSyncPosition (that caused freeze->rewind loops)
        const watchdog = window.setInterval(() => {
          if (cancelled || video.paused || video.ended) return;
          const ct = video.currentTime;
          if (lastTime >= 0 && Math.abs(ct - lastTime) < 0.08) {
            stuckTicks += 1;
            if (stuckTicks === 2) {
              if (video.buffered.length > 0) {
                const bufEnd = video.buffered.end(video.buffered.length - 1);
                if (bufEnd - ct > 0.8) {
                  const forwardTarget = Math.min(bufEnd - 0.25, ct + 1.0);
                  if (forwardTarget > ct + 0.1) {
                    video.currentTime = forwardTarget;
                    video.play().catch(() => undefined);
                    setStatusText(`Đang vượt đoạn khựng · ${currentStream.label}`);
                    return;
                  }
                }
              }
              if (!reloadedOnce) {
                reloadedOnce = true;
                hls.startLoad();
                video.play().catch(() => undefined);
                setStatusText(`Đang tải tiếp luồng · ${currentStream.label}`);
              }
            } else if (stuckTicks >= 4) {
              if (streamIdx + 1 < match.streams.length) {
                cancelled = true;
                manualSelectRef.current = false;
                setStatusText('Luồng HLS bị đứng hình, đang tự chuyển server mượt hơn…');
                setStreamIdx((prev) => prev + 1);
              } else {
                hls.startLoad();
                stuckTicks = 0;
              }
            }
          } else {
            lastTime = ct;
            stuckTicks = 0;
            reloadedOnce = false;
          }
        }, 2000);

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (cancelled) return;
          setStatusText(`Đang phát · ${currentStream.label}`);
          video.play().catch(() => undefined);
        });

        hls.on(Hls.Events.ERROR, (_evt, data) => {
          if (cancelled) return;
          if (!data.fatal) {
            if (
              data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR ||
              data.details === Hls.ErrorDetails.BUFFER_NUDGE_ON_STALL
            ) {
              if (video.buffered.length > 0) {
                const bufEnd = video.buffered.end(video.buffered.length - 1);
                const nextTime = Math.min(bufEnd - 0.25, video.currentTime + 0.5);
                if (nextTime > video.currentTime + 0.08) {
                  video.currentTime = nextTime;
                }
              }
            } else if (data.details === Hls.ErrorDetails.FRAG_LOAD_ERROR || data.details === Hls.ErrorDetails.FRAG_LOAD_TIMEOUT) {
              hls.startLoad();
            }
            return;
          }

          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            if (streamIdx + 1 < match.streams.length) {
              cancelled = true;
              manualSelectRef.current = false;
              setStatusText('Mạng yếu hoặc server lỗi, đang tự chuyển link dự phòng…');
              setStreamIdx((prev) => prev + 1);
            } else {
              setPlaybackError('Không thể tải luồng phát trực tiếp từ máy chủ gốc. Vui lòng thử server hoặc trận khác.');
              setStatusText('Tạm gián đoạn kết nối');
            }
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
          } else {
            if (streamIdx + 1 < match.streams.length) {
              cancelled = true;
              manualSelectRef.current = false;
              setStatusText('Codec không tương thích, đang chuyển server dự phòng…');
              setStreamIdx((prev) => prev + 1);
            } else {
              setPlaybackError('Codec của luồng này không tương thích với trình duyệt. Vui lòng chọn server dự phòng.');
              setStatusText('Không tương thích codec');
            }
          }
        });

        hls.loadSource(proxyUrl);
        hls.attachMedia(video);

        engineCleanup = () => {
          cancelled = true;
          window.clearInterval(watchdog);
          video.removeEventListener('playing', onPlaying);
          destroyEngines();
        };
      } else if (isHls && video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = proxyUrl;
        video.play().catch(() => undefined);
        setStatusText(`Đang phát · ${currentStream.label}`);
      } else if (isFlv && mpegts.isSupported()) {
        let cancelled = false;
        let lastTime = -1;
        let stuckTicks = 0;

        const flvPlayer = mpegts.createPlayer(
          {
            type: 'flv',
            url: proxyUrl,
            isLive: true,
            cors: true,
          },
          {
            enableWorker: false,
            enableStashBuffer: networkProfile === 'weak',
            stashInitialSize: networkProfile === 'weak' ? 384 : 192,
            liveBufferLatencyChasing: false,
            lazyLoad: false,
            autoCleanupSourceBuffer: true,
            autoCleanupMaxBackwardDuration: 15,
            autoCleanupMinBackwardDuration: 8,
          }
        );
        mpegtsRef.current = flvPlayer;

        const onPlaying = () => {
          if (cancelled) return;
          setPlaybackError(null);
          setStatusText(`Đang phát FLV · ${currentStream.label}`);
        };
        video.addEventListener('playing', onPlaying);

        const watchdog = window.setInterval(() => {
          if (cancelled || video.paused || video.ended) return;
          const ct = video.currentTime;
          if (lastTime >= 0 && Math.abs(ct - lastTime) < 0.08) {
            stuckTicks += 1;
            if (stuckTicks === 2 && video.buffered.length > 0) {
              const bufEnd = video.buffered.end(video.buffered.length - 1);
              if (bufEnd - ct > 1.0) {
                video.currentTime = Math.min(bufEnd - 0.3, ct + 1.0);
                video.play().catch(() => undefined);
                return;
              }
            }
            if (stuckTicks >= 5 && streamIdx + 1 < match.streams.length) {
              cancelled = true;
              manualSelectRef.current = false;
              setStatusText('Luồng FLV tạm đứng hình, đang chuyển server dự phòng…');
              setStreamIdx((prev) => prev + 1);
            }
          } else {
            lastTime = ct;
            stuckTicks = 0;
          }
        }, 2000);

        flvPlayer.on(mpegts.Events.ERROR, (errorType) => {
          if (cancelled) return;
          cancelled = true;
          if (streamIdx + 1 < match.streams.length) {
            manualSelectRef.current = false;
            setStatusText('Luồng FLV tạm gián đoạn, đang chuyển server dự phòng…');
            setStreamIdx((prev) => prev + 1);
          } else {
            setPlaybackError(
              errorType === mpegts.ErrorTypes.NETWORK_ERROR
                ? 'Máy chủ FLV đang không phản hồi hoặc từ chối kết nối. Vui lòng thử server hoặc trận khác.'
                : 'Không thể giải mã luồng FLV trên trình duyệt hiện tại. Vui lòng chọn server HLS hoặc thử lại.'
            );
            setStatusText('Lỗi luồng FLV');
          }
        });

        flvPlayer.attachMediaElement(video);
        flvPlayer.load();
        Promise.resolve(flvPlayer.play()).catch(() => undefined);
        setStatusText(`Đang kết nối FLV · ${currentStream.label}`);

        engineCleanup = () => {
          cancelled = true;
          window.clearInterval(watchdog);
          video.removeEventListener('playing', onPlaying);
          destroyEngines();
        };
      } else {
        setPlaybackError('Trình duyệt hiện tại không hỗ trợ phát trực tiếp định dạng luồng này. Vui lòng chọn server HLS.');
        setStatusText('Không hỗ trợ định dạng');
      }
    };

    const isManual = manualSelectRef.current;
    setStatusText(`Đang kiểm tra luồng · ${currentStream.label}`);

    fetch(checkUrl, { signal: checkController.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((info: { ok?: boolean; status?: number; reason?: string } | null) => {
        if (effectDisposed) return;
        if (info && info.ok === false && typeof info.status === 'number' && info.status >= 400) {
          const isGeo = info.reason === 'geo';
          if (!isManual && streamIdx + 1 < match.streams.length) {
            setStatusText(
              isGeo
                ? 'Kênh BLV bị chặn vùng (geo), đang tự chuyển server khác…'
                : `Server trả lỗi ${info.status}, đang tự chuyển server dự phòng…`
            );
            setStreamIdx((prev) => prev + 1);
            return;
          }
          setPlaybackError(
            isGeo
              ? 'Kênh BLV này đang chặn IP nước ngoài (lỗi 403 vùng địa lý) trên bản Preview. Vui lòng chọn server khác (ví dụ Nhà Đài) hoặc xem trực tiếp trên app Android tại Việt Nam.'
              : `Máy chủ phát hiện đang từ chối kết nối (HTTP ${info.status}). Vui lòng chọn server khác.`
          );
          setStatusText(isGeo ? 'Chặn vùng địa lý (geo)' : `Lỗi máy chủ ${info.status}`);
          return;
        }
        startPlayback();
      })
      .catch(() => {
        if (!effectDisposed) {
          startPlayback();
        }
      });

    return () => {
      effectDisposed = true;
      checkController.abort();
      if (engineCleanup) {
        engineCleanup();
      } else {
        destroyEngines();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match.id, streamIdx, networkProfile]);

  const stepMatch = (delta: number) => {
    if (playlist.length <= 1 || currentMatchPos < 0) return;
    const nextIdx = (currentMatchPos + delta + playlist.length) % playlist.length;
    onSwitchMatch(playlist[nextIdx]);
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement && containerRef.current?.requestFullscreen) {
      containerRef.current.requestFullscreen().catch(() => undefined);
    } else if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
    }
  };

  return (
    <div
      ref={containerRef}
      data-state="fullscreen"
      role="dialog"
      aria-label={`Trình phát toàn màn hình ${match.title}`}
      className="fixed inset-0 z-50 bg-black flex flex-col justify-between overflow-hidden select-none"
      onMouseMove={revealControls}
      onPointerMove={revealControls}
      onPointerDown={revealControls}
      onClick={revealControls}
    >
      <video
        ref={videoRef}
        playsInline
        controls={false}
        className="relative z-0 w-full h-full object-contain bg-black"
      />

      {/* Fallback status card when external CDN blocks sandbox proxy */}
      {playbackError && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/80 px-6 pointer-events-none">
          <div className="pointer-events-auto max-w-lg w-full rounded-2xl bg-[#0f172a] border border-slate-700/80 p-6 text-center shadow-2xl">
            <div className="flex items-center justify-center gap-4 mb-4">
              <TeamBadge name={match.teamA} logoUrl={match.logoA} sizeClass="w-14 h-14" />
              <span className="text-slate-400 font-bold text-sm">VS</span>
              <TeamBadge name={match.teamB || match.source} logoUrl={match.logoB} sizeClass="w-14 h-14" />
            </div>
            <h2 className="text-lg font-bold text-white">{match.title}</h2>
            <p className="mt-1 text-xs text-sky-300">
              {match.source} · {match.displayTime}
            </p>
            <p className="mt-3 text-sm text-slate-300 leading-relaxed">{playbackError}</p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              {match.streams.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    manualSelectRef.current = false;
                    setStreamIdx((i) => (i + 1) % match.streams.length);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 px-4 py-2 text-sm font-semibold text-white transition-colors whitespace-nowrap cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  Thử server khác
                </button>
              )}
              <button
                type="button"
                onClick={() => stepMatch(1)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 px-4 py-2 text-sm font-semibold text-slate-100 transition-colors whitespace-nowrap cursor-pointer"
              >
                Trận tiếp theo
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Top overlay bar */}
      <div
        className={`absolute top-0 inset-x-0 z-20 bg-gradient-to-b from-black/85 via-black/45 to-transparent px-5 py-4 flex items-center justify-between gap-4 transition-opacity duration-200 ${
          controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => closeOnce(false)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 px-3.5 py-2 text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Thoát
          </button>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-bold text-white truncate">
              {match.title}
              {match.isLive && match.scoreA !== undefined && match.scoreB !== undefined && (
                <span className="ml-2.5 text-sky-300 tabular-nums">
                  {match.scoreA} - {match.scoreB}
                </span>
              )}
            </h1>
            <p className="text-xs text-slate-300 truncate">
              {match.source} · {match.displayTime} · {statusText}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 p-2 text-white transition-colors cursor-pointer"
            aria-label={isNativeFullscreen ? 'Thu nhỏ màn hình' : 'Phóng to toàn màn hình'}
          >
            {isNativeFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Bottom server switcher */}
      <div
        className={`absolute bottom-0 inset-x-0 z-20 bg-gradient-to-t from-black/90 via-black/55 to-transparent px-5 py-4 flex flex-wrap items-center justify-end gap-3 transition-opacity duration-200 ${
          controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          {match.streams.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                manualSelectRef.current = true;
                setStreamIdx(idx);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                idx === streamIdx
                  ? 'bg-sky-500 text-white'
                  : 'bg-white/10 text-slate-200 hover:bg-white/20'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
