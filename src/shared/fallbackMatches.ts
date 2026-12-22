import type { MatchesResponse } from './types';
import { parseEasportM3u } from './m3uParser';

/**
 * Deterministic fallback snapshot shaped identically to https://livesport.io.vn/easport
 * Used only if outbound network access is temporarily unavailable.
 * Vua Sân Cỏ TV is strictly excluded.
 */
const FALLBACK_M3U = `#EXTM3U
#EXTINF:-1 tvg-logo="https://img.cltvap.cc/football/team/76db1148a0e8a7c8e98ab05814cab691.png!w80" group-title="Cola TV",🔴 17:30 ⚽ Konyaspor vs CLB Eyupspor (BLV GIA LANG) [hls]
#EXTVLCOPT:http-referrer=https://colatv.live/
https://live3979.zundrixmediapipeline.com/live/channel12.m3u8
#EXTINF:-1 tvg-logo="https://img.cltvap.cc/football/team/76db1148a0e8a7c8e98ab05814cab691.png!w80" group-title="Cola TV",18:00 22/12 ⚽ Rayong FC vs Bangkok Utd (BLV TOMMY) [hls]
https://live05.wecile.app/live/14830711.m3u8
#EXTINF:-1 tvg-logo="https://imgts.sportpulseapiz.com/football/team/l965mkyhpy5r1ge/image/small" group-title="Cola TV",🔴 17:00 ⚽ Khánh Hòa vs Đại học Văn Hiến (BLV ANH MINH) [hls]
https://live05.yefpwmc.app/live/19919577_tsc.m3u8
#EXTINF:-1 tvg-logo="https://imgts.sportpulseapiz.com/basketball/team/j1l4rjzt04xm7vx/image/small" group-title="Xôi Lạc Z TV",🟢 13:30 22/12 🏀 New Zealand Breakers vs Brisbane Bullets (HD TOMMY) [hls]
#EXTVLCOPT:http-user-agent=Mozilla/5.0 (Linux; Android 11)
https://live3979.zundrixmediapipeline.com/live/channel14.m3u8
#EXTINF:-1 tvg-logo="https://imgts.sportpulseapiz.com/football/team/jw2r09hny0vrz84/image/small" group-title="Xôi Lạc Z TV",18:00 22/12 ⚽ Ninh Bình vs Thể Công Viettel (HD NICK) [hls]
https://live3979.zundrixmediapipeline.com/live/channel15.m3u8
#EXTINF:-1 tvg-logo="https://imgts.sportpulseapiz.com/basketball/team/gy0or5gtdn7qwzv/image/small" group-title="Xôi Lạc Z TV",17:00 22/12 🏀 Seoul Thunders vs Ulsan Phoebus (HD KOBE) [hls]
https://live3979.zundrixmediapipeline.com/live/channel16.m3u8
#EXTINF:-1 tvg-logo="https://imgts.sportpulseapiz.com/tennis/player/atp-alcaraz/image/small" group-title="Sút Bóng TV",🔴 16:30 🎾 Carlos Alcaraz vs Jannik Sinner (BLV LEO) [hls]
https://live3979.zundrixmediapipeline.com/live/channel21.m3u8
#EXTINF:-1 tvg-logo="https://imgts.sportpulseapiz.com/volleyball/team/vtv-binhdien/image/small" group-title="Sút Bóng TV",19:00 22/12 🏐 VTV Bình Điền Long An vs LPBank Ninh Bình (BLV NAM) [hls]
https://live3979.zundrixmediapipeline.com/live/channel22.m3u8
#EXTINF:-1 tvg-logo="https://imgts.sportpulseapiz.com/football/team/fc749b5065db363497b7d93c966b0a51/image/small" group-title="Vua Sân Cỏ TV",🟢 00:30 22/12 ⚽ Should Be Removed vs Blocked FC (Test)
https://blocked.example/live/removed.m3u8
#EXTINF:-1 tvg-logo="https://apiv3.apifootball.com/badges/8054_hoang-anh-gia-lai.jpg" group-title="Khô Gà TV",17:00 22/12 ⚽ Hoàng Anh Gia Lai vs Hồng Lĩnh Hà Tĩnh (BLV Khô Cay) [hls]
#EXTVLCOPT:http-referrer=https://khoga1.live/
https://livecdn321.cdnfastter.xyz/live/live_753c90457f/index.m3u8
#EXTINF:-1 tvg-logo="https://imgts.sportpulseapiz.com/snooker/player/osullivan/image/small" group-title="Gà Vàng 33 TV",19:30 22/12 🎱 Ronnie O'Sullivan vs Judd Trump (BLV BI-A) [hls]
https://live3979.zundrixmediapipeline.com/live/channel31.m3u8
`;

export function buildFallbackMatchesResponse(): MatchesResponse {
  const parsed = parseEasportM3u(FALLBACK_M3U);
  return {
    updatedAt: new Date().toISOString(),
    isFallback: true,
    totalChannelsRaw: parsed.totalChannelsRaw,
    excludedVuaSanCoCount: parsed.excludedVuaSanCoCount,
    totalMatches: parsed.matches.length,
    liveMatches: parsed.matches.filter((m) => m.isLive).length,
    sources: parsed.sources,
    matches: parsed.matches,
    sourceUrl: 'https://livesport.io.vn/easport',
  };
}
