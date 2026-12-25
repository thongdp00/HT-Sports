// server.ts
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import JSZip from "jszip";
import dotenv from "dotenv";
import { createServer as createViteServer } from "vite";

// src/shared/m3uParser.ts
var BLOCKED_SOURCE_PATTERNS = [
  "vua san co",
  "vuasanco",
  "vua-san-co",
  "ga vang 24h",
  "gavang24h",
  "ga-vang-24h"
];
var META_GROUP_PREFIXES = ["info", "updated ", "cap nhat", "thong bao"];
function stripDiacritics(input) {
  return input.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
}
function isBlockedSource(groupName, rawTitle = "", rawHeaders = "") {
  const haystack = stripDiacritics(`${groupName} ${rawTitle} ${rawHeaders}`).toLowerCase();
  return BLOCKED_SOURCE_PATTERNS.some((pattern) => haystack.includes(pattern));
}
function isMetaGroup(groupName, title = "", url = "") {
  const g = stripDiacritics(groupName).toLowerCase().trim();
  if (!g) return true;
  if (META_GROUP_PREFIXES.some((prefix) => g.startsWith(prefix))) return true;
  if (title.toLowerCase().includes("updated ") && url.includes("no-signal")) return true;
  if (url.endsWith("/spo.m3u8")) return true;
  return false;
}
function detectSport(rawTitle, logoUrl = "") {
  const lower = stripDiacritics(rawTitle).toLowerCase();
  const logoLower = logoUrl.toLowerCase();
  if (rawTitle.includes("\u{1F3C0}") || logoLower.includes("/basketball/") || lower.includes("bong ro") || lower.includes("nba") || lower.includes("cba")) {
    return "basketball";
  }
  if (rawTitle.includes("\u{1F3BE}") || logoLower.includes("/tennis/") || lower.includes("tennis") || lower.includes("atp") || lower.includes("wta")) {
    return "tennis";
  }
  if (rawTitle.includes("\u{1F3D0}") || logoLower.includes("/volleyball/") || lower.includes("bong chuyen") || lower.includes("volley")) {
    return "volleyball";
  }
  if (rawTitle.includes("\u{1F3B1}") || rawTitle.includes("\u{1F3AF}") || logoLower.includes("/snooker/") || logoLower.includes("/billiards/") || lower.includes("billiard") || lower.includes("bi-a") || lower.includes("snooker") || lower.includes("pool")) {
    return "billiards";
  }
  if (rawTitle.includes("\u26BD") || logoLower.includes("/football/") || lower.includes(" vs ") || lower.includes("bong da")) {
    return "football";
  }
  return "other";
}
function detectIsLive(rawTitle) {
  return rawTitle.includes("\u{1F7E2}") || rawTitle.includes("\u{1F534}") || rawTitle.includes("\u{1F7E1}") || /\bLIVE\b/i.test(rawTitle) || /\[LIVE\]/i.test(rawTitle) || rawTitle.includes("\u0110ang \u0111\xE1");
}
function cleanSourceName(groupName) {
  const trimmed = groupName.trim();
  if (!trimmed) return "Kh\xE1c";
  return trimmed.replace(/\s+/g, " ").replace(/^LIVE FOOTBALL$/i, "Live Football");
}
function parseExtinfAttribute(line, attr) {
  const regex = new RegExp(`${attr}="([^"]*)"`, "i");
  const match = line.match(regex);
  return match ? match[1].trim() : "";
}
function cleanDisplayTitle(raw) {
  let working = raw.replace(/^[🟢🔴🟡🔵⚪⚫\s]+/, "").replace(/[⚽🏀🏐🎾🎱🎯🏈⚾🏒🏸🏓]+/g, " ").trim();
  let formatTag;
  const formatMatch = working.match(/\[([^\]]{2,12})\]\s*$/);
  if (formatMatch) {
    formatTag = formatMatch[1].trim().toUpperCase();
    working = working.slice(0, formatMatch.index).trim();
  }
  let timeText = "";
  let dateText = "";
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
  let commentator;
  const commMatch = working.match(/\(([^)]{1,36})\)\s*$/);
  if (commMatch) {
    commentator = commMatch[1].trim();
    working = working.slice(0, commMatch.index).trim();
  }
  working = working.replace(/\s+/g, " ").trim();
  let scoreA;
  let scoreB;
  let teamA = "";
  let teamB = "";
  const scoreVsMatch = working.match(/^(.+?)\s+(\d{1,3})\s*[-:]\s*(\d{1,3})\s+(.+)$/);
  if (scoreVsMatch) {
    teamA = scoreVsMatch[1].trim();
    scoreA = Number.parseInt(scoreVsMatch[2], 10);
    scoreB = Number.parseInt(scoreVsMatch[3], 10);
    teamB = scoreVsMatch[4].trim();
  } else {
    const vsParts = working.split(/\s+(?:vs|VS|v\.s\.?|–|-)\s+/);
    teamA = vsParts[0]?.trim() || working || "\u0110\u1ED9i nh\xE0";
    teamB = vsParts[1]?.trim() || "";
  }
  return {
    title: teamB ? `${teamA} vs ${teamB}` : working,
    teamA,
    teamB,
    scoreA,
    scoreB,
    timeText: timeText || "--:--",
    dateText,
    commentator,
    formatTag
  };
}
function buildSortKey(timeText, dateText, isLive) {
  const [hStr, mStr] = timeText.split(":");
  const h = Number.parseInt(hStr ?? "99", 10);
  const m = Number.parseInt(mStr ?? "99", 10);
  const [dStr, moStr] = (dateText || "").split("/");
  const d = Number.parseInt(dStr ?? "0", 10);
  const mo = Number.parseInt(moStr ?? "0", 10);
  const liveBoost = isLive ? 0 : 1e6;
  return liveBoost + mo * 1e4 + d * 1e3 + (Number.isFinite(h) ? h : 99) * 60 + (Number.isFinite(m) ? m : 99);
}
function detectFormat(url, formatTag) {
  const lower = url.toLowerCase();
  const tag = (formatTag ?? "").toUpperCase();
  if (lower.includes(".m3u8") || tag.includes("HLS")) return "hls";
  if (lower.includes(".flv") || tag.includes("FLV")) return "flv";
  return "other";
}
function detectQuality(commentator, formatTag, url = "") {
  const text = `${commentator ?? ""} ${formatTag ?? ""} ${url}`.toUpperCase();
  if (text.includes("HD") || text.includes("1080") || text.includes("720")) return "HD";
  if (text.includes("SD") || text.includes("LOW") || text.includes("480")) return "SD";
  return "AUTO";
}
function safeLogoUrl(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return void 0;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return void 0;
  } catch {
    return void 0;
  }
}
function parseEasportM3u(rawM3u) {
  const lines = rawM3u.split(/\r?\n/);
  let totalChannelsRaw = 0;
  let excludedVuaSanCoCount = 0;
  let currentExtinf = "";
  let currentHeaders = {};
  const matchMap = /* @__PURE__ */ new Map();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (line.startsWith("#EXTINF")) {
      currentExtinf = line;
      currentHeaders = {};
      continue;
    }
    if (line.startsWith("#EXTVLCOPT:")) {
      const opt = line.slice("#EXTVLCOPT:".length);
      const eqIdx = opt.indexOf("=");
      if (eqIdx > 0) {
        const key = opt.slice(0, eqIdx).trim().toLowerCase();
        const val = opt.slice(eqIdx + 1).trim();
        if (val) {
          if (key === "http-referrer" || key === "http-referer") {
            currentHeaders["Referer"] = val;
          } else if (key === "http-user-agent") {
            currentHeaders["User-Agent"] = val;
          } else if (key === "http-origin") {
            currentHeaders["Origin"] = val;
          } else {
            currentHeaders[key] = val;
          }
        }
      }
      continue;
    }
    if (line.startsWith("#")) {
      continue;
    }
    if (!currentExtinf) continue;
    totalChannelsRaw += 1;
    const rawGroup = parseExtinfAttribute(currentExtinf, "group-title");
    const logoA = safeLogoUrl(parseExtinfAttribute(currentExtinf, "tvg-logo"));
    const commaIdx = currentExtinf.lastIndexOf(",");
    const rawTitle = commaIdx >= 0 ? currentExtinf.slice(commaIdx + 1).trim() : "";
    const streamUrl = line;
    const headersText = Object.values(currentHeaders).join(" ");
    if (isBlockedSource(rawGroup, rawTitle, headersText)) {
      excludedVuaSanCoCount += 1;
      currentExtinf = "";
      currentHeaders = {};
      continue;
    }
    if (isMetaGroup(rawGroup, rawTitle, streamUrl)) {
      currentExtinf = "";
      currentHeaders = {};
      continue;
    }
    let cleanUrl = streamUrl;
    const pipeIdx = streamUrl.indexOf("|");
    if (pipeIdx > 0) {
      cleanUrl = streamUrl.slice(0, pipeIdx).trim();
      const paramStr = streamUrl.slice(pipeIdx + 1);
      for (const pair of paramStr.split("&")) {
        const idx = pair.indexOf("=");
        if (idx > 0) {
          const k = pair.slice(0, idx).trim();
          const v = decodeURIComponent(pair.slice(idx + 1).trim());
          if (k && v) currentHeaders[k] = v;
        }
      }
    }
    try {
      const parsed = new URL(cleanUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        currentExtinf = "";
        currentHeaders = {};
        continue;
      }
    } catch {
      currentExtinf = "";
      currentHeaders = {};
      continue;
    }
    const source = cleanSourceName(rawGroup);
    const sport = detectSport(rawTitle, logoA);
    const isLive = detectIsLive(rawTitle);
    const parsedTitle = cleanDisplayTitle(rawTitle);
    const format = detectFormat(cleanUrl, parsedTitle.formatTag);
    const quality = detectQuality(parsedTitle.commentator, parsedTitle.formatTag, cleanUrl);
    const streamLabelParts = [];
    if (parsedTitle.commentator) streamLabelParts.push(parsedTitle.commentator);
    if (parsedTitle.formatTag) {
      streamLabelParts.push(parsedTitle.formatTag);
    } else {
      streamLabelParts.push(format.toUpperCase());
    }
    const dedupeKey = stripDiacritics(
      `${source}|${parsedTitle.timeText}|${parsedTitle.title}`
    ).toLowerCase();
    const streamOption = {
      id: `${dedupeKey.replace(/[^a-z0-9]/g, "").slice(0, 18)}_${matchMap.get(dedupeKey)?.streams.length ?? 0}`,
      label: streamLabelParts.join(" \xB7 ") || "Server 1",
      url: cleanUrl,
      format,
      headers: { ...currentHeaders },
      quality,
      commentator: parsedTitle.commentator
    };
    const existing = matchMap.get(dedupeKey);
    if (existing) {
      if (!existing.streams.some((s) => s.url === streamOption.url)) {
        existing.streams.push(streamOption);
      }
      if (isLive) existing.isLive = true;
      if (!existing.logoA && logoA) existing.logoA = logoA;
      if (existing.scoreA === void 0 && parsedTitle.scoreA !== void 0) {
        existing.scoreA = parsedTitle.scoreA;
        existing.scoreB = parsedTitle.scoreB;
      }
    } else {
      const idBase = stripDiacritics(`${source}-${parsedTitle.title}-${parsedTitle.timeText}`).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
      const displayTime = parsedTitle.dateText && !isLive ? `${parsedTitle.timeText} ${parsedTitle.dateText}` : parsedTitle.timeText;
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
        sortKey: buildSortKey(parsedTitle.timeText, parsedTitle.dateText, isLive)
      });
    }
    currentExtinf = "";
    currentHeaders = {};
  }
  const matches = Array.from(matchMap.values()).map((match) => {
    const sortedStreams = [...match.streams].sort((a, b) => {
      const rank = (fmt) => fmt === "flv" ? 0 : fmt === "hls" ? 1 : 2;
      const rankDiff = rank(a.format) - rank(b.format);
      if (rankDiff !== 0) return rankDiff;
      if (a.format === "hls") {
        const aTsc = a.url.toLowerCase().includes("_tsc.m3u8");
        const bTsc = b.url.toLowerCase().includes("_tsc.m3u8");
        if (aTsc !== bTsc) return aTsc ? -1 : 1;
      }
      if (a.quality !== b.quality) {
        if (a.quality === "HD") return -1;
        if (b.quality === "HD") return 1;
      }
      return 0;
    });
    return { ...match, streams: sortedStreams };
  });
  matches.sort((a, b) => a.sortKey - b.sortKey);
  const sourceMap = /* @__PURE__ */ new Map();
  for (const match of matches) {
    const list = sourceMap.get(match.source) ?? [];
    list.push(match);
    sourceMap.set(match.source, list);
  }
  const preferredOrder = [
    "Cola TV",
    "X\xF4i L\u1EA1c Z TV",
    "S\xFAt B\xF3ng TV",
    "Kh\xF4 G\xE0 TV",
    "G\xE0 V\xE0ng 33 TV",
    "Bia \xD4m TV",
    "Gi\u1EDD V\xE0ng TV",
    "Ph\xE1 L\xE0ng TV",
    "Chu\u1ED1i Chi\xEAn TV",
    "Sao K\xEA TV",
    "Live Football"
  ];
  const sources = Array.from(sourceMap.entries()).map(([name, groupMatches]) => ({
    name,
    liveCount: groupMatches.filter((m) => m.isLive).length,
    upcomingCount: groupMatches.filter((m) => !m.isLive).length,
    matches: groupMatches
  })).sort((a, b) => {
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
    excludedVuaSanCoCount
  };
}
function isHostAllowedOrPublic(urlString, allowedHosts) {
  let parsed;
  try {
    parsed = new URL(urlString);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  const host = parsed.hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "0.0.0.0" || host.endsWith(".local") || host.endsWith(".internal")) {
    return false;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10 || a === 127 || a === 0 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && b === 168) {
      return false;
    }
  }
  if (host.includes(":")) return false;
  return allowedHosts.has(host);
}

// src/shared/extraScrapers.ts
function mapExternalSport(rawSport = "", league = "") {
  const s = `${rawSport} ${league}`.toLowerCase();
  if (s.includes("basket") || s.includes("b\xF3ng r\u1ED5") || s.includes("nba")) return "basketball";
  if (s.includes("volley") || s.includes("b\xF3ng chuy\u1EC1n")) return "volleyball";
  if (s.includes("tennis") || s.includes("atp") || s.includes("wta")) return "tennis";
  if (s.includes("bia") || s.includes("billiard") || s.includes("snooker") || s.includes("pool")) return "billiards";
  return "football";
}
function safeHttpUrl(raw) {
  if (typeof raw !== "string") return void 0;
  const trimmed = raw.trim();
  if (!trimmed) return void 0;
  try {
    const u = new URL(trimmed);
    if (u.protocol === "https:" || u.protocol === "http:") return u.toString();
    return void 0;
  } catch {
    return void 0;
  }
}
function parseLivingInteriorHtml(html) {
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
  let chunk = html.slice(sliceStart, sliceStart + 18e5);
  if (escaped) {
    chunk = chunk.replace(/\\u0026/g, "&").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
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
    if (ch === "\\") {
      isEsc = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
    }
  }
  if (end <= 0) return [];
  let board;
  try {
    board = JSON.parse(chunk.slice(0, end));
  } catch {
    return [];
  }
  const combined = [
    ...Array.isArray(board.live) ? board.live.map((item) => ({ item, isLive: true })) : [],
    ...Array.isArray(board.upcoming) ? board.upcoming.map((item) => ({ item, isLive: false })) : []
  ];
  const results = [];
  const seenIds = /* @__PURE__ */ new Set();
  for (const { item, isLive } of combined) {
    const id = String(item.matchId ?? "").trim();
    if (!id || seenIds.has(id)) continue;
    const teamA = (item.home?.name ?? "").trim();
    const teamB = (item.away?.name ?? "").trim();
    if (!teamA && !teamB) continue;
    const streams = [];
    const seenUrls = /* @__PURE__ */ new Set();
    const lives = Array.isArray(item.lives) ? item.lives : [];
    for (const live of lives) {
      const comm = live.commentator?.trim() || void 0;
      const candidates = [
        { raw: live.linkHls, fmt: "hls", suffix: "HLS", quality: "HD" },
        { raw: live.link, fmt: "hls", suffix: "HLS 2", quality: "AUTO" },
        { raw: live.linkFlv, fmt: "flv", suffix: "FLV", quality: "AUTO" }
      ];
      for (const c of candidates) {
        const valid = safeHttpUrl(c.raw);
        if (!valid || seenUrls.has(valid)) continue;
        seenUrls.add(valid);
        streams.push({
          id: `living-${id}-${streams.length}`,
          label: comm ? `${comm} \xB7 ${c.suffix}` : c.suffix,
          url: valid,
          format: c.fmt,
          headers: {
            Referer: "https://www.livinginterior.in/",
            Origin: "https://www.livinginterior.in"
          },
          quality: c.quality,
          commentator: comm
        });
      }
    }
    if (streams.length === 0) continue;
    streams.sort((a, b) => {
      const rank = (fmt) => fmt === "flv" ? 0 : fmt === "hls" ? 1 : 2;
      const diff = rank(a.format) - rank(b.format);
      if (diff !== 0) return diff;
      if (a.quality !== b.quality) return a.quality === "HD" ? -1 : 1;
      return 0;
    });
    seenIds.add(id);
    const timeText = item.time?.trim() || "--:--";
    const rawDate = item.date?.trim() || "";
    const dateParts = rawDate.split("-");
    const dateText = dateParts.length === 3 ? `${dateParts[2]}/${dateParts[1]}` : "";
    const displayTime = !isLive && dateText ? `${timeText} ${dateText}` : timeText;
    const epoch = Number(item.matchTime ?? 0);
    const hasScore = typeof item.homeScores === "number" && Number.isFinite(item.homeScores) && typeof item.awayScores === "number" && Number.isFinite(item.awayScores);
    results.push({
      id: `livinginterior-${id}`,
      source: "LivingInterior",
      sport: mapExternalSport("", item.league?.name),
      isLive,
      timeText,
      dateText,
      displayTime,
      title: teamB ? `${teamA} vs ${teamB}` : teamA,
      teamA: teamA || "\u0110\u1ED9i nh\xE0",
      teamB,
      logoA: safeHttpUrl(item.home?.logo),
      logoB: safeHttpUrl(item.away?.logo),
      scoreA: hasScore && (isLive || (item.status ?? 0) >= 2) ? item.homeScores : void 0,
      scoreB: hasScore && (isLive || (item.status ?? 0) >= 2) ? item.awayScores : void 0,
      commentator: lives[0]?.commentator?.trim() || void 0,
      streams,
      sortKey: (isLive ? 0 : 1e6) + (epoch > 0 ? Math.floor(epoch / 60) % 9e5 : 999999)
    });
  }
  return results;
}
var ANTLIVE_LOGO = "https://raw.githubusercontent.com/quanlehong539/TVPub/refs/heads/main/AntLive_logo.webp";
var ANTLIVE_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36";
var ANTLIVE_BLV_CHANNELS = [
  { id: "18803049", name: "MC B\xE9 Soda", hlsUrl: "https://live02.sssjiwjs.app/live/18803049_tsc.m3u8", flvUrl: "https://live02.sssjiwjs.app/live/18803049_tsc.flv" },
  { id: "08630179", name: "MC Minh Anh", hlsUrl: "https://live02.sssjiwjs.app/live/08630179_tsc.m3u8", flvUrl: "https://live02.sssjiwjs.app/live/08630179_tsc.flv" },
  { id: "81372019", name: "MC Xuka", hlsUrl: "https://live02.sssjiwjs.app/live/81372019_tsc.m3u8", flvUrl: "https://live02.sssjiwjs.app/live/81372019_tsc.flv" },
  { id: "13089167", name: "BLV AK47", hlsUrl: "https://live02.sssjiwjs.app/live/13089167_tsc.m3u8", flvUrl: "https://live02.sssjiwjs.app/live/13089167_tsc.flv" },
  { id: "33168120", name: "BLV A Kim", hlsUrl: "https://live02.sssjiwjs.app/live/33168120_tsc.m3u8", flvUrl: "https://live02.sssjiwjs.app/live/33168120_tsc.flv" },
  { id: "05694781", name: "BLV Bon", hlsUrl: "https://live02.sssjiwjs.app/live/05694781_tsc.m3u8", flvUrl: "https://live02.sssjiwjs.app/live/05694781_tsc.flv" },
  { id: "79717045", name: "BLV Ch\xE1o H\xE0nh", hlsUrl: "https://live02.sssjiwjs.app/live/79717045_tsc.m3u8", flvUrl: "https://live02.sssjiwjs.app/live/79717045_tsc.flv" },
  { id: "85217803", name: "BLV Ch\xED Ph\xE8o", hlsUrl: "https://live02.sssjiwjs.app/live/85217803_tsc.m3u8", flvUrl: "https://live02.sssjiwjs.app/live/85217803_tsc.flv" },
  { id: "59907539", name: "BLV Gi\xE0ng A H\u1EE7", hlsUrl: "https://live02.sssjiwjs.app/live/59907539_tsc.m3u8", flvUrl: "https://live02.sssjiwjs.app/live/59907539_tsc.flv" },
  { id: "00654178", name: "BLV Gullit", hlsUrl: "https://live02.sssjiwjs.app/live/00654178_tsc.m3u8", flvUrl: "https://live02.sssjiwjs.app/live/00654178_tsc.flv" },
  { id: "02254511", name: "BLV H\u1EE9a V\u0103n C\u01B0\u1EDDng", hlsUrl: "https://live02.sssjiwjs.app/live/02254511_tsc.m3u8", flvUrl: "https://live02.sssjiwjs.app/live/02254511_tsc.flv" },
  { id: "03228629", name: "BLV H\u1EA7u Ka", hlsUrl: "https://live02.sssjiwjs.app/live/03228629_tsc.m3u8", flvUrl: "https://live02.sssjiwjs.app/live/03228629_tsc.flv" },
  { id: "85342749", name: "BLV Ji Chang Wook", hlsUrl: "https://live02.sssjiwjs.app/live/85342749_tsc.m3u8", flvUrl: "https://live02.sssjiwjs.app/live/85342749_tsc.flv" },
  { id: "56477455", name: "BLV Kem", hlsUrl: "https://live02.sssjiwjs.app/live/56477455_tsc.m3u8", flvUrl: "https://live02.sssjiwjs.app/live/56477455_tsc.flv" },
  { id: "37324344", name: "BLV Ken", hlsUrl: "https://live02.sssjiwjs.app/live/37324344_tsc.m3u8", flvUrl: "https://live02.sssjiwjs.app/live/37324344_tsc.flv" },
  { id: "84440961", name: "BLV Lucky", hlsUrl: "https://live02.sssjiwjs.app/live/84440961_tsc.m3u8", flvUrl: "https://live02.sssjiwjs.app/live/84440961_tsc.flv" },
  { id: "37130641", name: "BLV L\u1ECF", hlsUrl: "https://live02.sssjiwjs.app/live/37130641_tsc.m3u8", flvUrl: "https://live02.sssjiwjs.app/live/37130641_tsc.flv" },
  { id: "19312362", name: "BLV No Name", hlsUrl: "https://live02.sssjiwjs.app/live/19312362_tsc.m3u8", flvUrl: "https://live02.sssjiwjs.app/live/19312362_tsc.flv" },
  { id: "31523779", name: "BLV S\xF3i Hoang", hlsUrl: "https://live02.sssjiwjs.app/live/31523779_tsc.m3u8", flvUrl: "https://live02.sssjiwjs.app/live/31523779_tsc.flv" },
  { id: "57057843", name: "BLV Spidey", hlsUrl: "https://live02.sssjiwjs.app/live/57057843_tsc.m3u8", flvUrl: "https://live02.sssjiwjs.app/live/57057843_tsc.flv" },
  { id: "00580524", name: "BLV Th\u1EA1ch T\xFA", hlsUrl: "https://live02.sssjiwjs.app/live/00580524_tsc.m3u8", flvUrl: "https://live02.sssjiwjs.app/live/00580524_tsc.flv" }
];
function buildAntliveMatches(liveChannelIds = /* @__PURE__ */ new Set()) {
  const headers = { "User-Agent": ANTLIVE_UA };
  return ANTLIVE_BLV_CHANNELS.map((ch, idx) => {
    const isLive = liveChannelIds.has(ch.id);
    return {
      id: `antilive-${ch.id}`,
      source: "Antilive",
      sport: "football",
      isLive,
      timeText: isLive ? "\u0110ang ph\xE1t" : "Ch\u1EDD ph\xE1t",
      dateText: "",
      displayTime: isLive ? "TR\u1EF0C TI\u1EBEP" : "AntLive",
      title: ch.name,
      teamA: ch.name,
      teamB: "AntLive",
      logoA: ANTLIVE_LOGO,
      logoB: ANTLIVE_LOGO,
      commentator: ch.name,
      streams: [
        {
          id: `antilive-${ch.id}-flv`,
          label: `${ch.name} \xB7 FLV`,
          url: ch.flvUrl,
          format: "flv",
          headers,
          quality: "HD",
          commentator: ch.name
        },
        {
          id: `antilive-${ch.id}-hls`,
          label: `${ch.name} \xB7 HLS (SV2)`,
          url: ch.hlsUrl,
          format: "hls",
          headers,
          quality: "AUTO",
          commentator: ch.name
        }
      ],
      sortKey: (isLive ? 0 : 1e6) + idx
    };
  }).sort((a, b) => a.sortKey - b.sortKey);
}

// src/shared/fallbackMatches.ts
var FALLBACK_M3U = `#EXTM3U
#EXTINF:-1 tvg-logo="https://img.cltvap.cc/football/team/76db1148a0e8a7c8e98ab05814cab691.png!w80" group-title="Cola TV",\u{1F534} 17:30 \u26BD Konyaspor vs CLB Eyupspor (BLV GIA LANG) [hls]
#EXTVLCOPT:http-referrer=https://colatv.live/
https://live3979.zundrixmediapipeline.com/live/channel12.m3u8
#EXTINF:-1 tvg-logo="https://img.cltvap.cc/football/team/76db1148a0e8a7c8e98ab05814cab691.png!w80" group-title="Cola TV",18:00 22/12 \u26BD Rayong FC vs Bangkok Utd (BLV TOMMY) [hls]
https://live05.wecile.app/live/14830711.m3u8
#EXTINF:-1 tvg-logo="https://imgts.sportpulseapiz.com/football/team/l965mkyhpy5r1ge/image/small" group-title="Cola TV",\u{1F534} 17:00 \u26BD Kh\xE1nh H\xF2a vs \u0110\u1EA1i h\u1ECDc V\u0103n Hi\u1EBFn (BLV ANH MINH) [hls]
https://live05.yefpwmc.app/live/19919577_tsc.m3u8
#EXTINF:-1 tvg-logo="https://imgts.sportpulseapiz.com/basketball/team/j1l4rjzt04xm7vx/image/small" group-title="X\xF4i L\u1EA1c Z TV",\u{1F7E2} 13:30 22/12 \u{1F3C0} New Zealand Breakers vs Brisbane Bullets (HD TOMMY) [hls]
#EXTVLCOPT:http-user-agent=Mozilla/5.0 (Linux; Android 11)
https://live3979.zundrixmediapipeline.com/live/channel14.m3u8
#EXTINF:-1 tvg-logo="https://imgts.sportpulseapiz.com/football/team/jw2r09hny0vrz84/image/small" group-title="X\xF4i L\u1EA1c Z TV",18:00 22/12 \u26BD Ninh B\xECnh vs Th\u1EC3 C\xF4ng Viettel (HD NICK) [hls]
https://live3979.zundrixmediapipeline.com/live/channel15.m3u8
#EXTINF:-1 tvg-logo="https://imgts.sportpulseapiz.com/basketball/team/gy0or5gtdn7qwzv/image/small" group-title="X\xF4i L\u1EA1c Z TV",17:00 22/12 \u{1F3C0} Seoul Thunders vs Ulsan Phoebus (HD KOBE) [hls]
https://live3979.zundrixmediapipeline.com/live/channel16.m3u8
#EXTINF:-1 tvg-logo="https://imgts.sportpulseapiz.com/tennis/player/atp-alcaraz/image/small" group-title="S\xFAt B\xF3ng TV",\u{1F534} 16:30 \u{1F3BE} Carlos Alcaraz vs Jannik Sinner (BLV LEO) [hls]
https://live3979.zundrixmediapipeline.com/live/channel21.m3u8
#EXTINF:-1 tvg-logo="https://imgts.sportpulseapiz.com/volleyball/team/vtv-binhdien/image/small" group-title="S\xFAt B\xF3ng TV",19:00 22/12 \u{1F3D0} VTV B\xECnh \u0110i\u1EC1n Long An vs LPBank Ninh B\xECnh (BLV NAM) [hls]
https://live3979.zundrixmediapipeline.com/live/channel22.m3u8
#EXTINF:-1 tvg-logo="https://imgts.sportpulseapiz.com/football/team/fc749b5065db363497b7d93c966b0a51/image/small" group-title="Vua S\xE2n C\u1ECF TV",\u{1F7E2} 00:30 22/12 \u26BD Should Be Removed vs Blocked FC (Test)
https://blocked.example/live/removed.m3u8
#EXTINF:-1 tvg-logo="https://apiv3.apifootball.com/badges/8054_hoang-anh-gia-lai.jpg" group-title="Kh\xF4 G\xE0 TV",17:00 22/12 \u26BD Ho\xE0ng Anh Gia Lai vs H\u1ED3ng L\u0129nh H\xE0 T\u0129nh (BLV Kh\xF4 Cay) [hls]
#EXTVLCOPT:http-referrer=https://khoga1.live/
https://livecdn321.cdnfastter.xyz/live/live_753c90457f/index.m3u8
#EXTINF:-1 tvg-logo="https://imgts.sportpulseapiz.com/snooker/player/osullivan/image/small" group-title="G\xE0 V\xE0ng 33 TV",19:30 22/12 \u{1F3B1} Ronnie O'Sullivan vs Judd Trump (BLV BI-A) [hls]
https://live3979.zundrixmediapipeline.com/live/channel31.m3u8
`;
function buildFallbackMatchesResponse() {
  const parsed = parseEasportM3u(FALLBACK_M3U);
  return {
    updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    isFallback: true,
    totalChannelsRaw: parsed.totalChannelsRaw,
    excludedVuaSanCoCount: parsed.excludedVuaSanCoCount,
    totalMatches: parsed.matches.length,
    liveMatches: parsed.matches.filter((m) => m.isLive).length,
    sources: parsed.sources,
    matches: parsed.matches,
    sourceUrl: "https://livesport.io.vn/easport"
  };
}

// server.ts
dotenv.config();
var EASPORT_URL = "https://livesport.io.vn/easport";
var LIVING_INTERIOR_URL = "https://www.livinginterior.in/";
var BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
var CACHE_TTL_MS = 3e4;
var AUTO_REFRESH_INTERVAL_MS = 3e4;
var ANDROID_DIR = path.resolve(process.cwd(), "android-ht-sports");
var LOGO_FILE = path.resolve(process.cwd(), "public/assets/aistudio/HT_Sports_6f1011dc.webp");
var cachedMatches = null;
var lastValidEasportParsed = null;
var cacheTimestamp = 0;
var inflightFetch = null;
var allowedStreamHosts = /* @__PURE__ */ new Set([
  "live3979.zundrixmediapipeline.com",
  "live05.wecile.app",
  "live05.yefpwmc.app",
  "livecdn321.cdnfastter.xyz",
  "live02.sssjiwjs.app"
]);
var allowedImageHosts = /* @__PURE__ */ new Set([
  "imgts.sportpulseapiz.com",
  "img.cltvap.cc",
  "apiv3.apifootball.com",
  "global-cdn.cdnx.tech",
  "raw.githubusercontent.com"
]);
async function fetchTextWithTimeout(url, headers, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "GET",
      cache: "no-store",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "Cache-Control": "no-cache",
        Pragma: "no-cache",
        ...headers
      }
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}
async function fetchLivingInteriorMatches() {
  try {
    const html = await fetchTextWithTimeout(
      LIVING_INTERIOR_URL,
      { "User-Agent": BROWSER_UA, Accept: "text/html,*/*" },
      1e4
    );
    const items = parseLivingInteriorHtml(html);
    items.sort((a, b) => a.sortKey - b.sortKey);
    return items;
  } catch (err) {
    console.warn("LivingInterior fetch unavailable:", err instanceof Error ? err.message : String(err));
    return [];
  }
}
async function fetchAntliveMatches() {
  const liveIds = /* @__PURE__ */ new Set();
  await Promise.allSettled(
    ANTLIVE_BLV_CHANNELS.map(async (ch) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2200);
      try {
        const res = await fetch(ch.hlsUrl, {
          method: "GET",
          signal: controller.signal,
          headers: { "User-Agent": ANTLIVE_UA, Accept: "*/*" }
        });
        if (res.ok) {
          const text = await res.text();
          if (text.includes("#EXTM3U")) {
            liveIds.add(ch.id);
          }
        }
      } catch {
      } finally {
        clearTimeout(timer);
      }
    })
  );
  return buildAntliveMatches(liveIds);
}
function recordAllowedHosts(data) {
  for (const match of data.matches) {
    if (match.logoA) {
      try {
        allowedImageHosts.add(new URL(match.logoA).hostname.toLowerCase());
      } catch {
      }
    }
    if (match.logoB) {
      try {
        allowedImageHosts.add(new URL(match.logoB).hostname.toLowerCase());
      } catch {
      }
    }
    for (const s of match.streams) {
      try {
        allowedStreamHosts.add(new URL(s.url).hostname.toLowerCase());
      } catch {
      }
    }
  }
}
function buildExtraGroup(name, groupMatches) {
  if (groupMatches.length === 0) return null;
  return {
    name,
    liveCount: groupMatches.filter((m) => m.isLive).length,
    upcomingCount: groupMatches.filter((m) => !m.isLive).length,
    matches: groupMatches
  };
}
async function fetchAllSourcesFresh() {
  const [easportRes, livingRes, antliveRes] = await Promise.allSettled([
    fetchTextWithTimeout(
      EASPORT_URL,
      {
        // Non-browser IPTV UA required so livesport.io.vn returns #EXTM3U playlist
        "User-Agent": "okhttp/4.12.0",
        Accept: "*/*"
      },
      9e3
    ),
    fetchLivingInteriorMatches(),
    fetchAntliveMatches()
  ]);
  let baseParsed = null;
  let easportFresh = false;
  if (easportRes.status === "fulfilled") {
    const text = easportRes.value;
    if (text.includes("#EXTM3U") || text.includes("#EXTINF")) {
      baseParsed = parseEasportM3u(text);
      lastValidEasportParsed = baseParsed;
      easportFresh = true;
    }
  } else {
    console.warn("Easport live fetch unavailable:", easportRes.reason instanceof Error ? easportRes.reason.message : String(easportRes.reason));
  }
  if (!baseParsed && lastValidEasportParsed) {
    baseParsed = lastValidEasportParsed;
  }
  const livingMatches = livingRes.status === "fulfilled" ? livingRes.value : [];
  const antliveMatches = antliveRes.status === "fulfilled" ? antliveRes.value : buildAntliveMatches();
  if (!baseParsed && livingMatches.length === 0 && antliveMatches.length === 0) {
    if (cachedMatches) return cachedMatches;
    const fallback = buildFallbackMatchesResponse();
    recordAllowedHosts(fallback);
    cachedMatches = fallback;
    cacheTimestamp = Date.now();
    return fallback;
  }
  const extraGroups = [];
  const antliveGroup = buildExtraGroup("Antilive", antliveMatches);
  if (antliveGroup) extraGroups.push(antliveGroup);
  const livingGroup = buildExtraGroup("LivingInterior", livingMatches);
  if (livingGroup) extraGroups.push(livingGroup);
  const combinedSources = [
    ...baseParsed?.sources ?? [],
    ...extraGroups
  ];
  const combinedMatches = [
    ...baseParsed?.matches ?? [],
    ...antliveMatches,
    ...livingMatches
  ];
  const payload = {
    updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    isFallback: !easportFresh && !baseParsed,
    totalChannelsRaw: (baseParsed?.totalChannelsRaw ?? 0) + livingMatches.length + antliveMatches.length * 2,
    excludedVuaSanCoCount: baseParsed?.excludedVuaSanCoCount ?? 0,
    totalMatches: combinedMatches.length,
    liveMatches: combinedMatches.filter((m) => m.isLive).length,
    sources: combinedSources,
    matches: combinedMatches,
    sourceUrl: EASPORT_URL
  };
  recordAllowedHosts(payload);
  cachedMatches = payload;
  cacheTimestamp = Date.now();
  return payload;
}
async function getMatches(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedMatches && now - cacheTimestamp < CACHE_TTL_MS) {
    return cachedMatches;
  }
  if (!inflightFetch) {
    inflightFetch = fetchAllSourcesFresh().finally(() => {
      inflightFetch = null;
    });
  }
  return inflightFetch;
}
function resolveContainedFile(baseDir, relativePath) {
  const resolved = path.resolve(baseDir, relativePath);
  if (!resolved.startsWith(baseDir + path.sep)) return null;
  return resolved;
}
function detectLanguage(filePath) {
  if (filePath.endsWith(".kt")) return { language: "kotlin", category: "kotlin" };
  if (filePath.endsWith(".kts")) return { language: "kotlin", category: "config" };
  if (filePath.endsWith(".xml")) {
    if (filePath.includes("/layout/")) return { language: "xml", category: "layout" };
    if (filePath.includes("/res/")) return { language: "xml", category: "resource" };
    return { language: "xml", category: "config" };
  }
  if (filePath.endsWith(".md")) return { language: "markdown", category: "docs" };
  if (filePath.endsWith(".properties") || filePath.endsWith(".pro")) {
    return { language: "properties", category: "config" };
  }
  return { language: "text", category: "config" };
}
function collectAndroidFiles(dir, rootDir, out = []) {
  if (!fs.existsSync(dir)) return out;
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const abs = path.join(dir, entry.name);
    if (!abs.startsWith(rootDir + path.sep)) continue;
    if (entry.isDirectory()) {
      collectAndroidFiles(abs, rootDir, out);
    } else if (entry.isFile()) {
      const rel = path.relative(rootDir, abs).replace(/\\/g, "/");
      if (rel.endsWith(".webp") || rel.endsWith(".png") || rel.endsWith(".jpg")) continue;
      const content = fs.readFileSync(abs, "utf8");
      const { language, category } = detectLanguage(rel);
      out.push({
        path: rel,
        size: Buffer.byteLength(content, "utf8"),
        language,
        category,
        content
      });
    }
  }
  return out;
}
function rewriteHlsPlaylist(playlistText, baseUrl, ref, ua) {
  const wrapUrl = (target) => {
    let absolute;
    try {
      absolute = new URL(target, baseUrl).toString();
    } catch {
      return target;
    }
    try {
      allowedStreamHosts.add(new URL(absolute).hostname.toLowerCase());
    } catch {
      return target;
    }
    const params = new URLSearchParams({ url: absolute });
    if (ref) params.set("ref", ref);
    if (ua) params.set("ua", ua);
    return `/api/stream-proxy?${params.toString()}`;
  };
  return playlistText.split(/\r?\n/).map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;
    if (trimmed.startsWith("#")) {
      return line.replace(/URI="([^"]+)"/g, (_match, uri) => `URI="${wrapUrl(uri)}"`);
    }
    return wrapUrl(trimmed);
  }).join("\n");
}
async function startServer() {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "128kb" }));
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "ht-sports" });
  });
  app.get("/api/matches", async (req, res) => {
    const force = req.query.refresh === "1";
    const data = await getMatches(force);
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.json(data);
  });
  app.get("/api/image-proxy", async (req, res) => {
    const rawUrl = typeof req.query.url === "string" ? req.query.url : "";
    if (!rawUrl || !isHostAllowedOrPublic(rawUrl, allowedImageHosts)) {
      res.status(400).send("Disallowed image URL");
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6e3);
    try {
      const upstream = await fetch(rawUrl, {
        signal: controller.signal,
        headers: {
          "User-Agent": "Mozilla/5.0 (Linux; Android 11) AppleWebKit/537.36",
          Accept: "image/webp,image/avif,image/png,image/*,*/*;q=0.8"
        }
      });
      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }
      const contentType = upstream.headers.get("content-type") || "";
      if (!contentType.startsWith("image/")) {
        res.status(415).end();
        return;
      }
      res.setHeader("Content-Type", contentType);
      res.setHeader("Cache-Control", "public, max-age=86400");
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.send(buf);
    } catch {
      res.status(502).end();
    } finally {
      clearTimeout(timer);
    }
  });
  const buildForwardStreamRequest = (req) => {
    const rawUrl = typeof req.query.url === "string" ? req.query.url : "";
    const ref = typeof req.query.ref === "string" ? req.query.ref.slice(0, 512) : "";
    const ua = typeof req.query.ua === "string" ? req.query.ua.slice(0, 512) : "";
    if (!rawUrl || !isHostAllowedOrPublic(rawUrl, allowedStreamHosts)) {
      return null;
    }
    let safeRef = "";
    if (ref) {
      try {
        const parsedRef = new URL(ref);
        if (parsedRef.protocol === "http:" || parsedRef.protocol === "https:") {
          safeRef = parsedRef.toString();
        }
      } catch {
        safeRef = "";
      }
    }
    const forwardHeaders = {
      "User-Agent": ua || "Mozilla/5.0 (Linux; Android 11) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
      Accept: "*/*"
    };
    if (safeRef) {
      forwardHeaders["Referer"] = safeRef;
      try {
        forwardHeaders["Origin"] = new URL(safeRef).origin;
      } catch {
      }
    }
    return { rawUrl, safeRef, ua, forwardHeaders };
  };
  app.get("/api/stream-check", async (req, res) => {
    const reqInfo = buildForwardStreamRequest(req);
    if (!reqInfo) {
      res.json({ ok: false, status: 400, reason: "disallowed_host" });
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5e3);
    let clientClosed = false;
    res.on("close", () => {
      clientClosed = true;
      clearTimeout(timer);
      controller.abort();
    });
    try {
      const upstream = await fetch(reqInfo.rawUrl, {
        method: "GET",
        signal: controller.signal,
        redirect: "follow",
        headers: reqInfo.forwardHeaders
      });
      clearTimeout(timer);
      const blockReason = upstream.headers.get("x-block-reason") || void 0;
      upstream.body?.cancel().catch(() => void 0);
      controller.abort();
      if (!clientClosed && !res.headersSent) {
        res.setHeader("Cache-Control", "no-store");
        res.json({
          ok: upstream.ok,
          status: upstream.status,
          ...blockReason ? { reason: blockReason } : {}
        });
      }
    } catch {
      clearTimeout(timer);
      if (!clientClosed && !res.headersSent) {
        res.setHeader("Cache-Control", "no-store");
        res.json({ ok: false, status: 0, reason: "unreachable" });
      }
    }
  });
  app.get("/api/stream-proxy", async (req, res) => {
    const reqInfo = buildForwardStreamRequest(req);
    if (!reqInfo) {
      res.status(400).json({ error: "Stream host is not permitted" });
      return;
    }
    const { rawUrl, safeRef, ua, forwardHeaders } = reqInfo;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1e4);
    let clientClosed = false;
    res.on("close", () => {
      clientClosed = true;
      clearTimeout(timer);
      controller.abort();
    });
    try {
      const upstream = await fetch(rawUrl, {
        signal: controller.signal,
        redirect: "follow",
        headers: forwardHeaders
      });
      clearTimeout(timer);
      if (!upstream.ok) {
        const blockReason = upstream.headers.get("x-block-reason") || void 0;
        res.status(upstream.status).json({
          error: `Upstream HTTP ${upstream.status}`,
          ...blockReason ? { reason: blockReason } : {}
        });
        return;
      }
      const contentType = upstream.headers.get("content-type") || "";
      const lowerUrl = rawUrl.toLowerCase();
      const isPlaylist = lowerUrl.includes(".m3u8") || contentType.includes("mpegurl") || contentType.includes("x-mpegURL");
      const isFlv = lowerUrl.includes(".flv") || contentType.toLowerCase().includes("x-flv") || contentType.toLowerCase().includes("/flv");
      if (isPlaylist) {
        const text = await upstream.text();
        const rewritten = rewriteHlsPlaylist(text, upstream.url || rawUrl, safeRef, ua);
        res.setHeader("Content-Type", "application/vnd.apple.mpegurl; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        res.send(rewritten);
      } else if (upstream.body) {
        res.setHeader("Content-Type", isFlv ? "video/x-flv" : contentType || "video/mp2t");
        res.setHeader("Cache-Control", isFlv ? "no-store" : "public, max-age=10");
        res.setHeader("X-Accel-Buffering", "no");
        res.flushHeaders();
        const nodeStream = Readable.fromWeb(upstream.body);
        nodeStream.on("error", () => {
          if (!res.headersSent) {
            res.status(502).end();
          } else {
            res.end();
          }
        });
        nodeStream.pipe(res);
      } else {
        res.status(502).json({ error: "Empty upstream stream body" });
      }
    } catch {
      clearTimeout(timer);
      if (!clientClosed && !res.headersSent) {
        res.status(502).json({ error: "Stream upstream unreachable" });
      }
    }
  });
  app.get("/api/android-source", (_req, res) => {
    const files = collectAndroidFiles(ANDROID_DIR, ANDROID_DIR);
    res.json({
      projectName: "HT Sports Android TV",
      packageName: "vn.htsports.tv",
      minSdk: 21,
      targetSdk: 35,
      files
    });
  });
  app.get("/api/android-source/zip", async (_req, res) => {
    try {
      const zip = new JSZip();
      const files = collectAndroidFiles(ANDROID_DIR, ANDROID_DIR);
      const rootFolder = zip.folder("HT-Sports-Android-Kotlin");
      if (!rootFolder) {
        res.status(500).send("Could not initialize ZIP archive");
        return;
      }
      for (const file of files) {
        const checked = resolveContainedFile(ANDROID_DIR, file.path);
        if (checked) {
          rootFolder.file(file.path, file.content);
        }
      }
      if (fs.existsSync(LOGO_FILE)) {
        const logoBuf = fs.readFileSync(LOGO_FILE);
        rootFolder.file("app/src/main/res/drawable-nodpi/ic_ht_sports_logo.webp", logoBuf);
      }
      const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", 'attachment; filename="HT-Sports-Android-Kotlin.zip"');
      res.setHeader("Content-Length", String(buffer.length));
      res.send(buffer);
    } catch (err) {
      console.error("ZIP build error:", err);
      res.status(500).json({ error: "Failed to package Android project ZIP" });
    }
  });
  void getMatches(true);
  const autoRefreshTimer = setInterval(() => {
    void getMatches(true).catch(() => void 0);
  }, AUTO_REFRESH_INTERVAL_MS);
  autoRefreshTimer.unref?.();
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }
  const port = Number(process.env.PORT || 3e3);
  app.listen(port, "0.0.0.0", () => {
    console.log(`HT Sports server listening on http://localhost:${port}`);
  });
}
void startServer();
