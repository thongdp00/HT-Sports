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
      if (a.format !== b.format) return a.format === 'hls' ? -1 : 1;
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
