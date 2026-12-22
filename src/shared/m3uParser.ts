import type { MatchItem, SourceGroup, SportId, StreamOption } from './types';

const BLOCKED_SOURCE_PATTERNS = [
  'vua san co',
  'vuasanco',
  'vua-san-co',
  'ga vang 24h',
  'gavang24h',
  'ga-vang-24h',
];

const META_GROUP_PREFIXES = ['info', 'updated ', 'cap nhat', 'thong bao'];

function stripDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

export function isBlockedSource(groupName: string, rawTitle = '', rawHeaders = ''): boolean {
  const haystack = stripDiacritics(`${groupName} ${rawTitle} ${rawHeaders}`).toLowerCase();
  return BLOCKED_SOURCE_PATTERNS.some((pattern) => haystack.includes(pattern));
}

export function isMetaGroup(groupName: string, title = '', url = ''): boolean {
  const g = stripDiacritics(groupName).toLowerCase().trim();
  if (!g) return true;
  if (META_GROUP_PREFIXES.some((prefix) => g.startsWith(prefix))) return true;
  if (title.toLowerCase().includes('updated ') && url.includes('no-signal')) return true;
  if (url.endsWith('/spo.m3u8')) return true;
  return false;
}

export function detectSport(rawTitle: string, logoUrl = ''): Exclude<SportId, 'all'> {
  const lower = stripDiacritics(rawTitle).toLowerCase();
  const logoLower = logoUrl.toLowerCase();

  if (rawTitle.includes('🏀') || logoLower.includes('/basketball/') || lower.includes('bong ro') || lower.includes('nba') || lower.includes('cba')) {
    return 'basketball';
  }
  if (rawTitle.includes('🎾') || logoLower.includes('/tennis/') || lower.includes('tennis') || lower.includes('atp') || lower.includes('wta')) {
    return 'tennis';
  }
  if (rawTitle.includes('🏐') || logoLower.includes('/volleyball/') || lower.includes('bong chuyen') || lower.includes('volley')) {
    return 'volleyball';
  }
  if (
    rawTitle.includes('🎱') ||
    rawTitle.includes('🎯') ||
    logoLower.includes('/snooker/') ||
    logoLower.includes('/billiards/') ||
    lower.includes('billiard') ||
    lower.includes('bi-a') ||
    lower.includes('snooker') ||
    lower.includes('pool')
  ) {
    return 'billiards';
  }
  if (rawTitle.includes('⚽') || logoLower.includes('/football/') || lower.includes(' vs ') || lower.includes('bong da')) {
    return 'football';
  }
  return 'other';
}

export function detectIsLive(rawTitle: string): boolean {
  return (
    rawTitle.includes('🟢') ||
    rawTitle.includes('🔴') ||
    rawTitle.includes('🟡') ||
    /\bLIVE\b/i.test(rawTitle) ||
    /\[LIVE\]/i.test(rawTitle) ||
    rawTitle.includes('Đang đá')
  );
}

export function cleanSourceName(groupName: string): string {
  const trimmed = groupName.trim();
  if (!trimmed) return 'Khác';
  return trimmed
    .replace(/\s+/g, ' ')
    .replace(/^LIVE FOOTBALL$/i, 'Live Football');
}

function parseExtinfAttribute(line: string, attr: string): string {
  const regex = new RegExp(`${attr}="([^"]*)"`, 'i');
  const match = line.match(regex);
  return match ? match[1].trim() : '';
}

function cleanDisplayTitle(raw: string): {
  title: string;
  teamA: string;
  teamB: string;
  scoreA?: number;
  scoreB?: number;
  timeText: string;
  dateText: string;
  commentator?: string;
  formatTag?: string;
} {
  let working = raw
    .replace(/^[🟢🔴🟡🔵⚪⚫\s]+/, '')
    .replace(/[⚽🏀🏐🎾🎱🎯🏈⚾🏒🏸🏓]+/g, ' ')
    .trim();

  // Extract trailing format tag like [hls], [hls 2], [flv]
  let formatTag: string | undefined;
  const formatMatch = working.match(/\[([^\]]{2,12})\]\s*$/);
  if (formatMatch) {
    formatTag = formatMatch[1].trim().toUpperCase();
    working = working.slice(0, formatMatch.index).trim();
  }

  // Extract kickoff time and optional date: "17:30 22/12 ..." or "17:30 ..."
  let timeText = '';
  let dateText = '';
  const timeDateMatch = working.match(/^(\d{1,2}:\d{2})\s+(\d{1,2}\/\d{1,2})\s+(.*)$/);
  if (timeDateMatch) {
    timeText = timeDateMatch[1];
    dateText = timeDateMatch[2];
    working = timeDateMatch[3].trim();
  } else {
    const timeOnlyMatch = working.match(/^(\d{1,2}:\d{2})\s+(.*)$/);
    if (timeOnlyMatch) {
      timeText = timeOnlyMatch[1];
      working = timeOnlyMatch[2].trim();
    }
  }

  // Extract commentator parentheses at the end e.g. (BLV TOMMY) or (HD KEN)
  let commentator: string | undefined;
  const commMatch = working.match(/\(([^)]{1,36})\)\s*$/);
  if (commMatch) {
    commentator = commMatch[1].trim();
    working = working.slice(0, commMatch.index).trim();
  }

  working = working.replace(/\s+/g, ' ').trim();
  let scoreA: number | undefined;
  let scoreB: number | undefined;
  let teamA = '';
  let teamB = '';

  const scoreVsMatch = working.match(/^(.+?)\s+(\d{1,3})\s*[-:]\s*(\d{1,3})\s+(.+)$/);
  if (scoreVsMatch) {
    teamA = scoreVsMatch[1].trim();
    scoreA = Number.parseInt(scoreVsMatch[2], 10);
    scoreB = Number.parseInt(scoreVsMatch[3], 10);
    teamB = scoreVsMatch[4].trim();
  } else {
    const vsParts = working.split(/\s+(?:vs|VS|v\.s\.?|–|-)\s+/);
    teamA = vsParts[0]?.trim() || working || 'Đội nhà';
    teamB = vsParts[1]?.trim() || '';
  }

  return {
    title: teamB ? `${teamA} vs ${teamB}` : working,
    teamA,
    teamB,
    scoreA,
    scoreB,
    timeText: timeText || '--:--',
    dateText,
    commentator,
    formatTag,
  };
}

function buildSortKey(timeText: string, dateText: string, isLive: boolean): number {
  const [hStr, mStr] = timeText.split(':');
  const h = Number.parseInt(hStr ?? '99', 10);
  const m = Number.parseInt(mStr ?? '99', 10);
  const [dStr, moStr] = (dateText || '').split('/');
  const d = Number.parseInt(dStr ?? '0', 10);
  const mo = Number.parseInt(moStr ?? '0', 10);
  const liveBoost = isLive ? 0 : 1_000_000;
  return liveBoost + mo * 10_000 + d * 1_000 + (Number.isFinite(h) ? h : 99) * 60 + (Number.isFinite(m) ? m : 99);
}

function detectFormat(url: string, formatTag?: string): 'hls' | 'flv' | 'other' {
  const lower = url.toLowerCase();
  const tag = (formatTag ?? '').toUpperCase();
  if (lower.includes('.m3u8') || tag.includes('HLS')) return 'hls';
  if (lower.includes('.flv') || tag.includes('FLV')) return 'flv';
  return 'other';
}

function detectQuality(commentator?: string, formatTag?: string, url = ''): 'HD' | 'SD' | 'AUTO' {
  const text = `${commentator ?? ''} ${formatTag ?? ''} ${url}`.toUpperCase();
  if (text.includes('HD') || text.includes('1080') || text.includes('720')) return 'HD';
  if (text.includes('SD') || text.includes('LOW') || text.includes('480')) return 'SD';
  return 'AUTO';
}

function safeLogoUrl(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export interface ParseEasportResult {
  matches: MatchItem[];
  sources: SourceGroup[];
  totalChannelsRaw: number;
  excludedVuaSanCoCount: number;
}

/**
 * Parses the #EXTM3U feed from https://livesport.io.vn/easport.
 * Strictly strips "Vua Sân Cỏ TV" and meta rows, groups multi-server links
 * under each match, and sorts HLS streams first for instant ExoPlayer / hls.js playback.
 */
export function parseEasportM3u(rawM3u: string): ParseEasportResult {
  const lines = rawM3u.split(/\r?\n/);
  let totalChannelsRaw = 0;
  let excludedVuaSanCoCount = 0;

  let currentExtinf = '';
  let currentHeaders: Record<string, string> = {};

  const matchMap = new Map<string, MatchItem>();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (line.startsWith('#EXTINF')) {
      currentExtinf = line;
      currentHeaders = {};
      continue;
    }

    if (line.startsWith('#EXTVLCOPT:')) {
      const opt = line.slice('#EXTVLCOPT:'.length);
      const eqIdx = opt.indexOf('=');
      if (eqIdx > 0) {
        const key = opt.slice(0, eqIdx).trim().toLowerCase();
        const val = opt.slice(eqIdx + 1).trim();
        if (val) {
          if (key === 'http-referrer' || key === 'http-referer') {
            currentHeaders['Referer'] = val;
          } else if (key === 'http-user-agent') {
            currentHeaders['User-Agent'] = val;
          } else if (key === 'http-origin') {
            currentHeaders['Origin'] = val;
          } else {
            currentHeaders[key] = val;
          }
        }
      }
      continue;
    }

    if (line.startsWith('#')) {
      continue;
    }

    // Stream URL line
    if (!currentExtinf) continue;

    totalChannelsRaw += 1;

    const rawGroup = parseExtinfAttribute(currentExtinf, 'group-title');
    const logoA = safeLogoUrl(parseExtinfAttribute(currentExtinf, 'tvg-logo'));
    const commaIdx = currentExtinf.lastIndexOf(',');
    const rawTitle = commaIdx >= 0 ? currentExtinf.slice(commaIdx + 1).trim() : '';
    const streamUrl = line;

    // Strictly remove "Vua Sân Cỏ TV" source entries
    const headersText = Object.values(currentHeaders).join(' ');
    if (isBlockedSource(rawGroup, rawTitle, headersText)) {
      excludedVuaSanCoCount += 1;
      currentExtinf = '';
      currentHeaders = {};
      continue;
    }

    if (isMetaGroup(rawGroup, rawTitle, streamUrl)) {
      currentExtinf = '';
      currentHeaders = {};
      continue;
    }

    // Parse inline pipe headers if present (url|Referer=...&User-Agent=...)
    let cleanUrl = streamUrl;
    const pipeIdx = streamUrl.indexOf('|');
    if (pipeIdx > 0) {
      cleanUrl = streamUrl.slice(0, pipeIdx).trim();
      const paramStr = streamUrl.slice(pipeIdx + 1);
      for (const pair of paramStr.split('&')) {
        const idx = pair.indexOf('=');
        if (idx > 0) {
          const k = pair.slice(0, idx).trim();
          const v = decodeURIComponent(pair.slice(idx + 1).trim());
          if (k && v) currentHeaders[k] = v;
        }
      }
    }

    try {
      const parsed = new URL(cleanUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        currentExtinf = '';
        currentHeaders = {};
        continue;
      }
    } catch {
      currentExtinf = '';
      currentHeaders = {};
      continue;
    }

    const source = cleanSourceName(rawGroup);
    const sport = detectSport(rawTitle, logoA);
    const isLive = detectIsLive(rawTitle);
    const parsedTitle = cleanDisplayTitle(rawTitle);
    const format = detectFormat(cleanUrl, parsedTitle.formatTag);
    const quality = detectQuality(parsedTitle.commentator, parsedTitle.formatTag, cleanUrl);

    const streamLabelParts: string[] = [];
    if (parsedTitle.commentator) streamLabelParts.push(parsedTitle.commentator);
    if (parsedTitle.formatTag) {
      streamLabelParts.push(parsedTitle.formatTag);
    } else {
      streamLabelParts.push(format.toUpperCase());
    }

    const dedupeKey = stripDiacritics(
      `${source}|${parsedTitle.timeText}|${parsedTitle.title}`
    ).toLowerCase();

    const streamOption: StreamOption = {
      id: `${dedupeKey.replace(/[^a-z0-9]/g, '').slice(0, 18)}_${matchMap.get(dedupeKey)?.streams.length ?? 0}`,
      label: streamLabelParts.join(' · ') || 'Server 1',
      url: cleanUrl,
      format,
      headers: { ...currentHeaders },
      quality,
      commentator: parsedTitle.commentator,
    };

    const existing = matchMap.get(dedupeKey);
    if (existing) {
      if (!existing.streams.some((s) => s.url === streamOption.url)) {
        existing.streams.push(streamOption);
      }
      if (isLive) existing.isLive = true;
      if (!existing.logoA && logoA) existing.logoA = logoA;
      if (existing.scoreA === undefined && parsedTitle.scoreA !== undefined) {
        existing.scoreA = parsedTitle.scoreA;
        existing.scoreB = parsedTitle.scoreB;
      }
    } else {
      const idBase = stripDiacritics(`${source}-${parsedTitle.title}-${parsedTitle.timeText}`)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 48);
      const displayTime =
        parsedTitle.dateText && !isLive
          ? `${parsedTitle.timeText} ${parsedTitle.dateText}`
          : parsedTitle.timeText;

      matchMap.set(dedupeKey, {
        id: `${idBase}-${matchMap.size}`,
        source,
        sport,
        isLive,
        timeText: parsedTitle.timeText,
        dateText: parsedTitle.dateText,
        displayTime,
        title: parsedTitle.title,
        teamA: parsedTitle.teamA,
        teamB: parsedTitle.teamB,
        logoA,
        scoreA: parsedTitle.scoreA,
        scoreB: parsedTitle.scoreB,
        commentator: parsedTitle.commentator,
        streams: [streamOption],
        sortKey: buildSortKey(parsedTitle.timeText, parsedTitle.dateText, isLive),
      });
    }

    currentExtinf = '';
    currentHeaders = {};
  }

  // Sort streams within each match: FLV first (continuous live stream), then HLS (_tsc.m3u8 preferred), then HD
  const matches = Array.from(matchMap.values()).map((match) => {
    const sortedStreams = [...match.streams].sort((a, b) => {
      const rank = (fmt: StreamOption['format']) => (fmt === 'flv' ? 0 : fmt === 'hls' ? 1 : 2);
      const rankDiff = rank(a.format) - rank(b.format);
      if (rankDiff !== 0) return rankDiff;
      if (a.format === 'hls') {
        const aTsc = a.url.toLowerCase().includes('_tsc.m3u8');
        const bTsc = b.url.toLowerCase().includes('_tsc.m3u8');
        if (aTsc !== bTsc) return aTsc ? -1 : 1;
      }
      if (a.quality !== b.quality) {
        if (a.quality === 'HD') return -1;
        if (b.quality === 'HD') return 1;
      }
      return 0;
    });
    return { ...match, streams: sortedStreams };
  });

  // Sort matches: Live first, then kickoff time
  matches.sort((a, b) => a.sortKey - b.sortKey);

  // Group matches by source
  const sourceMap = new Map<string, MatchItem[]>();
  for (const match of matches) {
    const list = sourceMap.get(match.source) ?? [];
    list.push(match);
    sourceMap.set(match.source, list);
  }

  // Prefer familiar TV sources first, matching user's reference feel
  const preferredOrder = [
    'Cola TV',
    'Xôi Lạc Z TV',
    'Sút Bóng TV',
    'Khô Gà TV',
    'Gà Vàng 33 TV',
    'Bia Ôm TV',
    'Giờ Vàng TV',
    'Phá Làng TV',
    'Chuối Chiên TV',
    'Sao Kê TV',
    'Live Football',
  ];

  const sources: SourceGroup[] = Array.from(sourceMap.entries())
    .map(([name, groupMatches]) => ({
      name,
      liveCount: groupMatches.filter((m) => m.isLive).length,
      upcomingCount: groupMatches.filter((m) => !m.isLive).length,
      matches: groupMatches,
    }))
    .sort((a, b) => {
      const idxA = preferredOrder.indexOf(a.name);
      const idxB = preferredOrder.indexOf(b.name);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return b.matches.length - a.matches.length;
    });

  return {
    matches,
    sources,
    totalChannelsRaw,
    excludedVuaSanCoCount,
  };
}

export function filterSourcesByCriteria(
  sources: SourceGroup[],
  sport: SportId,
  status: 'all' | 'live' | 'upcoming',
  query: string
): SourceGroup[] {
  const q = stripDiacritics(query).toLowerCase().trim();
  const result: SourceGroup[] = [];

  for (const group of sources) {
    const filtered = group.matches.filter((m) => {
      if (sport !== 'all' && m.sport !== sport) return false;
      if (status === 'live' && !m.isLive) return false;
      if (status === 'upcoming' && m.isLive) return false;
      if (q) {
        const hay = stripDiacritics(`${m.title} ${m.source} ${m.commentator ?? ''}`).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (filtered.length > 0) {
      result.push({
        name: group.name,
        liveCount: filtered.filter((m) => m.isLive).length,
        upcomingCount: filtered.filter((m) => !m.isLive).length,
        matches: filtered,
      });
    }
  }

  return result;
}

export function isHostAllowedOrPublic(urlString: string, allowedHosts: Set<string>): boolean {
  let parsed: URL;
  try {
    parsed = new URL(urlString);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return false;
  }

  // Block IPv4 private / link-local ranges
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return false;
    }
  }

  // Block raw IPv6 private/link-local literals
  if (host.includes(':')) return false;

  return allowedHosts.has(host);
}
