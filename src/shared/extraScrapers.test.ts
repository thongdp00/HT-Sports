import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLivingInteriorHtml, buildAntliveMatches, ANTLIVE_UA, ANTLIVE_LOGO } from './extraScrapers';

test('parses LivingInterior escaped Next.js payload with live scores and HLS before FLV', () => {
  const payload = JSON.stringify({
    initialMatchBoard: {
      live: [
        {
          matchId: 'live1',
          date: '2026-12-22',
          time: '17:00',
          matchTime: 1797933600,
          status: 2,
          homeScores: 2,
          awayScores: 1,
          league: { name: 'V League' },
          home: { name: 'HAGL', logo: 'https://global-cdn.cdnx.tech/home.png' },
          away: { name: 'Ha Tinh', logo: 'https://global-cdn.cdnx.tech/away.png' },
          lives: [
            {
              id: 1,
              link: 'https://wncdnhls-global01.losartang.org/live/ch10.m3u8',
              linkHls: 'https://wncdnhls-global01.losartang.org/token/live/ch10.m3u8',
              linkFlv: 'https://wncdnflv-global.losartang.org/live/ch10.flv',
              commentator: 'Ngo Quyen',
            },
          ],
        },
      ],
      upcoming: [],
    },
  });
  const escapedHtml = `<script>self.__next_f.push([1,${JSON.stringify(payload)}])</script>`;
  const items = parseLivingInteriorHtml(escapedHtml);
  assert.equal(items.length, 1);
  assert.equal(items[0].source, 'LivingInterior');
  assert.equal(items[0].isLive, true);
  assert.equal(items[0].scoreA, 2);
  assert.equal(items[0].scoreB, 1);
  assert.equal(items[0].logoA, 'https://global-cdn.cdnx.tech/home.png');
  assert.equal(items[0].logoB, 'https://global-cdn.cdnx.tech/away.png');
  assert.equal(items[0].streams[0].format, 'hls');
  assert.equal(items[0].streams[2].format, 'flv');
});

test('builds Antilive BLV list with HLS before FLV SV2, logo, UA, and live channels sorted first', () => {
  const items = buildAntliveMatches(new Set(['08630179', '81372019']));
  assert.equal(items.length, 21);
  assert.equal(items[0].source, 'Antilive');
  assert.equal(items[0].title, 'MC Minh Anh');
  assert.equal(items[0].isLive, true);
  assert.equal(items[1].title, 'MC Xuka');
  assert.equal(items[1].isLive, true);
  assert.equal(items[2].isLive, false);
  assert.equal(items[0].logoA, ANTLIVE_LOGO);
  assert.equal(items[0].streams.length, 2);
  assert.equal(items[0].streams[0].format, 'hls');
  assert.equal(items[0].streams[1].format, 'flv');
  assert.equal(items[0].streams[0].headers['User-Agent'], ANTLIVE_UA);
});

