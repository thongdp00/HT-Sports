import type { MatchItem, SportId, StreamOption } from './types';

function mapExternalSport(rawSport = '', league = ''): Exclude<SportId, 'all'> {
  const s = `${rawSport} ${league}`.toLowerCase();
  if (s.includes('basket') || s.includes('bóng rổ') || s.includes('nba')) return 'basketball';
  if (s.includes('volley') || s.includes('bóng chuyền')) return 'volleyball';
  if (s.includes('tennis') || s.includes('atp') || s.includes('wta')) return 'tennis';
  if (s.includes('bia') || s.includes('billiard') || s.includes('snooker') || s.includes('pool')) return 'billiards';
  return 'football';
}

function safeHttpUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
    return undefined;
  } catch {
    return undefined;
  }
}

interface LivingInteriorRawMatch {
  matchId?: string;
  date?: string;
  time?: string;
  matchTime?: number;
  status?: number;
  homeScores?: number;
  awayScores?: number;
  league?: { name?: string };
  home?: { name?: string; logo?: string };
  away?: { name?: string; logo?: string };
  lives?: Array<{
    id?: number | string;
    link?: string;
    linkHls?: string;
    linkFlv?: string;
    commentator?: string;
  }>;
}

/**
 * Extracts live & upcoming matches with real logos, live scores, and direct .m3u8 links
 * from https://www.livinginterior.in Next.js flight payload (initialMatchBoard).
 */
export function parseLivingInteriorHtml(html: string): MatchItem[] {
  const escapedMarker = '\\"initialMatchBoard\\":';
  const rawMarker = '"initialMatchBoard":';
  let startIdx = html.indexOf(escapedMarker);
  let escaped = true;

  if (startIdx === -1) {
    startIdx = html.indexOf(rawMarker);
    escaped = false;
  }
  if (startIdx === -1) return [];

  const sliceStart = startIdx + (escaped ? escapedMarker.length : rawMarker.length);
  let chunk = html.slice(sliceStart, sliceStart + 1_800_000);
  if (escaped) {
    chunk = chunk
      .replace(/\\u0026/g, '&')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\');
  }

  let depth = 0;
  let end = -1;
  let inString = false;
  let isEsc = false;

  for (let i = 0; i < chunk.length; i++) {
    const ch = chunk[i];
    if (isEsc) {
      isEsc = false;
      continue;
    }
    if (ch === '\\') {
      isEsc = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
    }
  }

  if (end <= 0) return [];

  let board: { live?: LivingInteriorRawMatch[]; upcoming?: LivingInteriorRawMatch[] };
  try {
    board = JSON.parse(chunk.slice(0, end));
  } catch {
    return [];
  }

  const combined: Array<{ item: LivingInteriorRawMatch; isLive: boolean }> = [
    ...(Array.isArray(board.live) ? board.live.map((item) => ({ item, isLive: true })) : []),
    ...(Array.isArray(board.upcoming) ? board.upcoming.map((item) => ({ item, isLive: false })) : []),
  ];

  const results: MatchItem[] = [];
  const seenIds = new Set<string>();

  for (const { item, isLive } of combined) {
    const id = String(item.matchId ?? '').trim();
    if (!id || seenIds.has(id)) continue;

    const teamA = (item.home?.name ?? '').trim();
    const teamB = (item.away?.name ?? '').trim();
    if (!teamA && !teamB) continue;

    const streams: StreamOption[] = [];
    const seenUrls = new Set<string>();
    const lives = Array.isArray(item.lives) ? item.lives : [];

    for (const live of lives) {
      const comm = live.commentator?.trim() || undefined;
      const candidates: Array<{ raw: unknown; fmt: 'hls' | 'flv'; suffix: string; quality: 'HD' | 'AUTO' }> = [
        { raw: live.linkHls, fmt: 'hls', suffix: 'HLS', quality: 'HD' },
        { raw: live.link, fmt: 'hls', suffix: 'HLS 2', quality: 'AUTO' },
        { raw: live.linkFlv, fmt: 'flv', suffix: 'FLV', quality: 'AUTO' },
      ];
      for (const c of candidates) {
        const valid = safeHttpUrl(c.raw);
        if (!valid || seenUrls.has(valid)) continue;
        seenUrls.add(valid);
        streams.push({
          id: `living-${id}-${streams.length}`,
          label: comm ? `${comm} · ${c.suffix}` : c.suffix,
          url: valid,
          format: c.fmt,
          headers: {
            Referer: 'https://www.livinginterior.in/',
            Origin: 'https://www.livinginterior.in',
          },
          quality: c.quality,
          commentator: comm,
        });
      }
    }

    if (streams.length === 0) continue;

    streams.sort((a, b) => {
      const rank = (fmt: StreamOption['format']) => (fmt === 'flv' ? 0 : fmt === 'hls' ? 1 : 2);
      const diff = rank(a.format) - rank(b.format);
      if (diff !== 0) return diff;
      if (a.quality !== b.quality) return a.quality === 'HD' ? -1 : 1;
      return 0;
    });

    seenIds.add(id);

    const timeText = item.time?.trim() || '--:--';
    const rawDate = item.date?.trim() || '';
    const dateParts = rawDate.split('-');
    const dateText = dateParts.length === 3 ? `${dateParts[2]}/${dateParts[1]}` : '';
    const displayTime = !isLive && dateText ? `${timeText} ${dateText}` : timeText;
    const epoch = Number(item.matchTime ?? 0);

    const hasScore =
      typeof item.homeScores === 'number' &&
      Number.isFinite(item.homeScores) &&
      typeof item.awayScores === 'number' &&
      Number.isFinite(item.awayScores);

    results.push({
      id: `livinginterior-${id}`,
      source: 'LivingInterior',
      sport: mapExternalSport('', item.league?.name),
      isLive,
      timeText,
      dateText,
      displayTime,
      title: teamB ? `${teamA} vs ${teamB}` : teamA,
      teamA: teamA || 'Đội nhà',
      teamB,
      logoA: safeHttpUrl(item.home?.logo),
      logoB: safeHttpUrl(item.away?.logo),
      scoreA: hasScore && (isLive || (item.status ?? 0) >= 2) ? item.homeScores : undefined,
      scoreB: hasScore && (isLive || (item.status ?? 0) >= 2) ? item.awayScores : undefined,
      commentator: lives[0]?.commentator?.trim() || undefined,
      streams,
      sortKey: (isLive ? 0 : 1_000_000) + (epoch > 0 ? Math.floor(epoch / 60) % 900_000 : 999_999),
    });
  }

  return results;
}

export const ANTLIVE_LOGO =
  'https://raw.githubusercontent.com/quanlehong539/TVPub/refs/heads/main/AntLive_logo.webp';
export const ANTLIVE_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36';

export interface AntliveBlvChannel {
  id: string;
  name: string;
  hlsUrl: string;
  flvUrl: string;
}

export const ANTLIVE_BLV_CHANNELS: AntliveBlvChannel[] = [
  { id: '18803049', name: 'MC Bé Soda', hlsUrl: 'https://live02.sssjiwjs.app/live/18803049_tsc.m3u8', flvUrl: 'https://live02.sssjiwjs.app/live/18803049_tsc.flv' },
  { id: '08630179', name: 'MC Minh Anh', hlsUrl: 'https://live02.sssjiwjs.app/live/08630179_tsc.m3u8', flvUrl: 'https://live02.sssjiwjs.app/live/08630179_tsc.flv' },
  { id: '81372019', name: 'MC Xuka', hlsUrl: 'https://live02.sssjiwjs.app/live/81372019_tsc.m3u8', flvUrl: 'https://live02.sssjiwjs.app/live/81372019_tsc.flv' },
  { id: '13089167', name: 'BLV AK47', hlsUrl: 'https://live02.sssjiwjs.app/live/13089167_tsc.m3u8', flvUrl: 'https://live02.sssjiwjs.app/live/13089167_tsc.flv' },
  { id: '33168120', name: 'BLV A Kim', hlsUrl: 'https://live02.sssjiwjs.app/live/33168120_tsc.m3u8', flvUrl: 'https://live02.sssjiwjs.app/live/33168120_tsc.flv' },
  { id: '05694781', name: 'BLV Bon', hlsUrl: 'https://live02.sssjiwjs.app/live/05694781_tsc.m3u8', flvUrl: 'https://live02.sssjiwjs.app/live/05694781_tsc.flv' },
  { id: '79717045', name: 'BLV Cháo Hành', hlsUrl: 'https://live02.sssjiwjs.app/live/79717045_tsc.m3u8', flvUrl: 'https://live02.sssjiwjs.app/live/79717045_tsc.flv' },
  { id: '85217803', name: 'BLV Chí Phèo', hlsUrl: 'https://live02.sssjiwjs.app/live/85217803_tsc.m3u8', flvUrl: 'https://live02.sssjiwjs.app/live/85217803_tsc.flv' },
  { id: '59907539', name: 'BLV Giàng A Hủ', hlsUrl: 'https://live02.sssjiwjs.app/live/59907539_tsc.m3u8', flvUrl: 'https://live02.sssjiwjs.app/live/59907539_tsc.flv' },
  { id: '00654178', name: 'BLV Gullit', hlsUrl: 'https://live02.sssjiwjs.app/live/00654178_tsc.m3u8', flvUrl: 'https://live02.sssjiwjs.app/live/00654178_tsc.flv' },
  { id: '02254511', name: 'BLV Hứa Văn Cường', hlsUrl: 'https://live02.sssjiwjs.app/live/02254511_tsc.m3u8', flvUrl: 'https://live02.sssjiwjs.app/live/02254511_tsc.flv' },
  { id: '03228629', name: 'BLV Hầu Ka', hlsUrl: 'https://live02.sssjiwjs.app/live/03228629_tsc.m3u8', flvUrl: 'https://live02.sssjiwjs.app/live/03228629_tsc.flv' },
  { id: '85342749', name: 'BLV Ji Chang Wook', hlsUrl: 'https://live02.sssjiwjs.app/live/85342749_tsc.m3u8', flvUrl: 'https://live02.sssjiwjs.app/live/85342749_tsc.flv' },
  { id: '56477455', name: 'BLV Kem', hlsUrl: 'https://live02.sssjiwjs.app/live/56477455_tsc.m3u8', flvUrl: 'https://live02.sssjiwjs.app/live/56477455_tsc.flv' },
  { id: '37324344', name: 'BLV Ken', hlsUrl: 'https://live02.sssjiwjs.app/live/37324344_tsc.m3u8', flvUrl: 'https://live02.sssjiwjs.app/live/37324344_tsc.flv' },
  { id: '84440961', name: 'BLV Lucky', hlsUrl: 'https://live02.sssjiwjs.app/live/84440961_tsc.m3u8', flvUrl: 'https://live02.sssjiwjs.app/live/84440961_tsc.flv' },
  { id: '37130641', name: 'BLV Lỏ', hlsUrl: 'https://live02.sssjiwjs.app/live/37130641_tsc.m3u8', flvUrl: 'https://live02.sssjiwjs.app/live/37130641_tsc.flv' },
  { id: '19312362', name: 'BLV No Name', hlsUrl: 'https://live02.sssjiwjs.app/live/19312362_tsc.m3u8', flvUrl: 'https://live02.sssjiwjs.app/live/19312362_tsc.flv' },
  { id: '31523779', name: 'BLV Sói Hoang', hlsUrl: 'https://live02.sssjiwjs.app/live/31523779_tsc.m3u8', flvUrl: 'https://live02.sssjiwjs.app/live/31523779_tsc.flv' },
  { id: '57057843', name: 'BLV Spidey', hlsUrl: 'https://live02.sssjiwjs.app/live/57057843_tsc.m3u8', flvUrl: 'https://live02.sssjiwjs.app/live/57057843_tsc.flv' },
  { id: '00580524', name: 'BLV Thạch Tú', hlsUrl: 'https://live02.sssjiwjs.app/live/00580524_tsc.m3u8', flvUrl: 'https://live02.sssjiwjs.app/live/00580524_tsc.flv' },
];

export function buildAntliveMatches(liveChannelIds: Set<string> = new Set()): MatchItem[] {
  const headers = { 'User-Agent': ANTLIVE_UA };
  return ANTLIVE_BLV_CHANNELS.map((ch, idx): MatchItem => {
    const isLive = liveChannelIds.has(ch.id);
    return {
      id: `antilive-${ch.id}`,
      source: 'Antilive',
      sport: 'football',
      isLive,
      timeText: isLive ? 'Đang phát' : 'Chờ phát',
      dateText: '',
      displayTime: isLive ? 'TRỰC TIẾP' : 'AntLive',
      title: ch.name,
      teamA: ch.name,
      teamB: 'AntLive',
      logoA: ANTLIVE_LOGO,
      logoB: ANTLIVE_LOGO,
      commentator: ch.name,
      streams: [
        {
          id: `antilive-${ch.id}-flv`,
          label: `${ch.name} · FLV`,
          url: ch.flvUrl,
          format: 'flv',
          headers,
          quality: 'HD',
          commentator: ch.name,
        },
        {
          id: `antilive-${ch.id}-hls`,
          label: `${ch.name} · HLS (SV2)`,
          url: ch.hlsUrl,
          format: 'hls',
          headers,
          quality: 'AUTO',
          commentator: ch.name,
        },
      ],
      sortKey: (isLive ? 0 : 1_000_000) + idx,
    };
  }).sort((a, b) => a.sortKey - b.sortKey);
}

