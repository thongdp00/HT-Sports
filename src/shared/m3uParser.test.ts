import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseEasportM3u,
  isBlockedSource,
  filterSourcesByCriteria,
  isHostAllowedOrPublic,
} from './m3uParser';

const SAMPLE_M3U = `#EXTM3U
#EXTINF:-1 tvg-logo="https://upload.wikimedia.org/flag.gif" group-title="INFO",TONG KENH : 500
https://livesport.io.vn/spo.m3u8
#EXTINF:-1 tvg-logo="https://global-cdn.cdnx.tech/team/a.png" group-title="Vua Sân Cỏ TV",🟢 00:30 22/12 ⚽ Sporting vs Leganes (BLV A)
#EXTVLCOPT:http-referrer=https://vsc365.com/
https://cdn1-global.ebaclofen.org/live/pro1/index.m3u8
#EXTINF:-1 tvg-logo="https://imgts.sportpulseapiz.com/football/team/k82/image/small" group-title="Xôi Lạc Z TV",🔴 17:30 ⚽ Konyaspor vs CLB Eyupspor (MAX) [hls]
#EXTVLCOPT:http-user-agent=CustomAgent/1.0
#EXTVLCOPT:http-referrer=https://xlz.live/
https://live3979.zundrixmediapipeline.com/live/channel12.m3u8
#EXTINF:-1 tvg-logo="https://imgts.sportpulseapiz.com/football/team/k82/image/small" group-title="Xôi Lạc Z TV",🔴 17:30 ⚽ Konyaspor vs CLB Eyupspor (HD MAX) [flv]
https://live3979.zundrixmediapipeline.com/live/channel12.flv
#EXTINF:-1 tvg-logo="https://imgts.sportpulseapiz.com/basketball/team/b1/image/small" group-title="Cola TV",19:00 22/12 🏀 Lakers vs Celtics (BLV POCARI) [hls]
https://live05.wecile.app/live/lakers.m3u8
#EXTINF:-1 tvg-logo="https://imgts.sportpulseapiz.com/tennis/player/t1/image/small" group-title="Cola TV",20:30 22/12 🎾 Alcaraz vs Sinner (BLV LEO) [hls]
https://live05.wecile.app/live/tennis.m3u8
`;

test('strictly removes Vua Sân Cỏ TV and Gà Vàng 24h TV entries regardless of accents or casing', () => {
  assert.equal(isBlockedSource('Vua Sân Cỏ TV'), true);
  assert.equal(isBlockedSource('vua san co tv'), true);
  assert.equal(isBlockedSource('Cola TV', 'Match from VuaSanCo'), true);
  assert.equal(isBlockedSource('Gà Vàng 24h TV'), true);
  assert.equal(isBlockedSource('ga vang 24h tv'), true);
  assert.equal(isBlockedSource('Gà Vàng 33 TV'), false);
  assert.equal(isBlockedSource('Cola TV', 'Konyaspor vs Eyupspor'), false);

  const result = parseEasportM3u(SAMPLE_M3U);
  assert.equal(result.excludedVuaSanCoCount, 1);
  assert.equal(
    result.matches.some((m) => m.source.toLowerCase().includes('vua')),
    false
  );
  assert.equal(result.matches.length, 3);
});

test('deduplicates multi-stream matches and puts FLV streams before HLS', () => {
  const result = parseEasportM3u(SAMPLE_M3U);
  const konyaspor = result.matches.find((m) => m.title.includes('Konyaspor'));
  assert.ok(konyaspor);
  assert.equal(konyaspor.isLive, true);
  assert.equal(konyaspor.streams.length, 2);
  assert.equal(konyaspor.streams[0].format, 'flv');
  assert.equal(konyaspor.streams[1].format, 'hls');
  assert.equal(konyaspor.streams[1].headers['Referer'], 'https://xlz.live/');
  assert.equal(konyaspor.streams[1].headers['User-Agent'], 'CustomAgent/1.0');
});

test('filters by sport, live/upcoming status, and search query', () => {
  const result = parseEasportM3u(SAMPLE_M3U);
  const liveOnly = filterSourcesByCriteria(result.sources, 'all', 'live', '');
  assert.equal(liveOnly.length, 1);
  assert.equal(liveOnly[0].matches[0].sport, 'football');

  const tennisOnly = filterSourcesByCriteria(result.sources, 'tennis', 'upcoming', '');
  assert.equal(tennisOnly.length, 1);
  assert.equal(tennisOnly[0].matches[0].title, 'Alcaraz vs Sinner');

  const searchHit = filterSourcesByCriteria(result.sources, 'all', 'all', 'lakers');
  assert.equal(searchHit.length, 1);
  assert.equal(searchHit[0].matches[0].sport, 'basketball');
});

test('SSRF host guard blocks private IPs, localhost, and unallowlisted hosts', () => {
  const allowed = new Set(['live3979.zundrixmediapipeline.com', 'imgts.sportpulseapiz.com']);
  assert.equal(isHostAllowedOrPublic('https://live3979.zundrixmediapipeline.com/live/ch12.m3u8', allowed), true);
  assert.equal(isHostAllowedOrPublic('http://127.0.0.1:8080/secret', allowed), false);
  assert.equal(isHostAllowedOrPublic('http://169.254.169.254/latest/meta-data', allowed), false);
  assert.equal(isHostAllowedOrPublic('http://localhost/admin', allowed), false);
  assert.equal(isHostAllowedOrPublic('https://evil.example.com/stream.m3u8', allowed), false);
  assert.equal(isHostAllowedOrPublic('file:///etc/passwd', allowed), false);
});

test('extracts embedded scores from live match titles', () => {
  const m3uWithScore = `#EXTM3U
#EXTINF:-1 tvg-logo="https://imgts.sportpulseapiz.com/football/team/a/image/small" group-title="Cola TV",🔴 18:00 ⚽ Arsenal 2-1 Chelsea (HD) [hls]
https://live05.wecile.app/live/ars-che.m3u8
`;
  const result = parseEasportM3u(m3uWithScore);
  assert.equal(result.matches.length, 1);
  assert.equal(result.matches[0].isLive, true);
  assert.equal(result.matches[0].scoreA, 2);
  assert.equal(result.matches[0].scoreB, 1);
  assert.equal(result.matches[0].teamA, 'Arsenal');
  assert.equal(result.matches[0].teamB, 'Chelsea');
});

test('detects flv format from [FLV] tag even without .flv extension in URL', () => {
  const m3uTaggedFlv = `#EXTM3U
#EXTINF:-1 tvg-logo="https://imgts.sportpulseapiz.com/football/team/a/image/small" group-title="Cola TV",🔴 19:00 ⚽ Team A vs Team B (BLV X) [flv]
https://live05.wecile.app/live/stream123
`;
  const result = parseEasportM3u(m3uTaggedFlv);
  assert.equal(result.matches.length, 1);
  assert.equal(result.matches[0].streams[0].format, 'flv');
});


