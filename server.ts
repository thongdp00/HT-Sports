import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import JSZip from 'jszip';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { parseEasportM3u, isHostAllowedOrPublic } from './src/shared/m3uParser';
import {
  parseLivingInteriorHtml,
  buildAntliveMatches,
  ANTLIVE_BLV_CHANNELS,
  ANTLIVE_UA,
} from './src/shared/extraScrapers';
import { buildFallbackMatchesResponse } from './src/shared/fallbackMatches';
import type { AndroidFileEntry, MatchItem, MatchesResponse, SourceGroup } from './src/shared/types';

dotenv.config();

const EASPORT_URL = 'https://livesport.io.vn/easport';
const LIVING_INTERIOR_URL = 'https://www.livinginterior.in/';
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const CACHE_TTL_MS = 30_000;
const AUTO_REFRESH_INTERVAL_MS = 30_000;
const ANDROID_DIR = path.resolve(process.cwd(), 'android-ht-sports');
const LOGO_FILE = path.resolve(process.cwd(), 'public/assets/aistudio/HT_Sports_6f1011dc.webp');

let cachedMatches: MatchesResponse | null = null;
let lastValidEasportParsed: ReturnType<typeof parseEasportM3u> | null = null;
let cacheTimestamp = 0;
let inflightFetch: Promise<MatchesResponse> | null = null;

// Dynamic host allowlist learned strictly from trusted configured sports sources
const allowedStreamHosts = new Set<string>([
  'live3979.zundrixmediapipeline.com',
  'live05.wecile.app',
  'live05.yefpwmc.app',
  'livecdn321.cdnfastter.xyz',
  'live02.sssjiwjs.app',
]);
const allowedImageHosts = new Set<string>([
  'imgts.sportpulseapiz.com',
  'img.cltvap.cc',
  'apiv3.apifootball.com',
  'global-cdn.cdnx.tech',
  'raw.githubusercontent.com',
]);

async function fetchTextWithTimeout(url: string, headers: Record<string, string>, timeoutMs: number): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'Cache-Control': 'no-cache',
        Pragma: 'no-cache',
        ...headers,
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}


async function fetchLivingInteriorMatches(): Promise<MatchItem[]> {
  try {
    const html = await fetchTextWithTimeout(
      LIVING_INTERIOR_URL,
      { 'User-Agent': BROWSER_UA, Accept: 'text/html,*/*' },
      10000
    );
    const items = parseLivingInteriorHtml(html);
    items.sort((a, b) => a.sortKey - b.sortKey);
    return items;
  } catch (err) {
    console.warn('LivingInterior fetch unavailable:', err instanceof Error ? err.message : String(err));
    return [];
  }
}

async function fetchAntliveMatches(): Promise<MatchItem[]> {
  const liveIds = new Set<string>();
  await Promise.allSettled(
    ANTLIVE_BLV_CHANNELS.map(async (ch) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2200);
      try {
        const res = await fetch(ch.hlsUrl, {
          method: 'GET',
          signal: controller.signal,
          headers: { 'User-Agent': ANTLIVE_UA, Accept: '*/*' },
        });
        if (res.ok) {
          const text = await res.text();
          if (text.includes('#EXTM3U')) {
            liveIds.add(ch.id);
          }
        }
      } catch {
        // Channel offline or timed out
      } finally {
        clearTimeout(timer);
      }
    })
  );
  return buildAntliveMatches(liveIds);
}

function recordAllowedHosts(data: MatchesResponse): void {
  for (const match of data.matches) {
    if (match.logoA) {
      try {
        allowedImageHosts.add(new URL(match.logoA).hostname.toLowerCase());
      } catch {
        // Ignore invalid URL
      }
    }
    if (match.logoB) {
      try {
        allowedImageHosts.add(new URL(match.logoB).hostname.toLowerCase());
      } catch {
        // Ignore invalid URL
      }
    }
    for (const s of match.streams) {
      try {
        allowedStreamHosts.add(new URL(s.url).hostname.toLowerCase());
      } catch {
        // Ignore invalid URL
      }
    }
  }
}

function buildExtraGroup(name: string, groupMatches: MatchItem[]): SourceGroup | null {
  if (groupMatches.length === 0) return null;
  return {
    name,
    liveCount: groupMatches.filter((m) => m.isLive).length,
    upcomingCount: groupMatches.filter((m) => !m.isLive).length,
    matches: groupMatches,
  };
}

async function fetchAllSourcesFresh(): Promise<MatchesResponse> {
  const [easportRes, livingRes, antliveRes] = await Promise.allSettled([
    fetchTextWithTimeout(
      EASPORT_URL,
      {
        // Non-browser IPTV UA required so livesport.io.vn returns #EXTM3U playlist
        'User-Agent': 'okhttp/4.12.0',
        Accept: '*/*',
      },
      9000
    ),
    fetchLivingInteriorMatches(),
    fetchAntliveMatches(),
  ]);

  let baseParsed: ReturnType<typeof parseEasportM3u> | null = null;
  let easportFresh = false;
  if (easportRes.status === 'fulfilled') {
    const text = easportRes.value;
    if (text.includes('#EXTM3U') || text.includes('#EXTINF')) {
      baseParsed = parseEasportM3u(text);
      lastValidEasportParsed = baseParsed;
      easportFresh = true;
    }
  } else {
    console.warn('Easport live fetch unavailable:', easportRes.reason instanceof Error ? easportRes.reason.message : String(easportRes.reason));
  }

  // Keep last valid easport list during transient network blips instead of wiping rows
  if (!baseParsed && lastValidEasportParsed) {
    baseParsed = lastValidEasportParsed;
  }

  const livingMatches = livingRes.status === 'fulfilled' ? livingRes.value : [];
  const antliveMatches = antliveRes.status === 'fulfilled' ? antliveRes.value : buildAntliveMatches();

  if (!baseParsed && livingMatches.length === 0 && antliveMatches.length === 0) {
    if (cachedMatches) return cachedMatches;
    const fallback = buildFallbackMatchesResponse();
    recordAllowedHosts(fallback);
    cachedMatches = fallback;
    cacheTimestamp = Date.now();
    return fallback;
  }

  const extraGroups: SourceGroup[] = [];
  const antliveGroup = buildExtraGroup('Antilive', antliveMatches);
  if (antliveGroup) extraGroups.push(antliveGroup);
  const livingGroup = buildExtraGroup('LivingInterior', livingMatches);
  if (livingGroup) extraGroups.push(livingGroup);

  const combinedSources: SourceGroup[] = [
    ...(baseParsed?.sources ?? []),
    ...extraGroups,
  ];
  const combinedMatches: MatchItem[] = [
    ...(baseParsed?.matches ?? []),
    ...antliveMatches,
    ...livingMatches,
  ];

  const payload: MatchesResponse = {
    updatedAt: new Date().toISOString(),
    isFallback: !easportFresh && !baseParsed,
    totalChannelsRaw: (baseParsed?.totalChannelsRaw ?? 0) + livingMatches.length + antliveMatches.length * 2,
    excludedVuaSanCoCount: baseParsed?.excludedVuaSanCoCount ?? 0,
    totalMatches: combinedMatches.length,
    liveMatches: combinedMatches.filter((m) => m.isLive).length,
    sources: combinedSources,
    matches: combinedMatches,
    sourceUrl: EASPORT_URL,
  };

  recordAllowedHosts(payload);
  cachedMatches = payload;
  cacheTimestamp = Date.now();
  return payload;
}

async function getMatches(forceRefresh = false): Promise<MatchesResponse> {
  const now = Date.now();
  const effectiveTtl = lastValidEasportParsed ? CACHE_TTL_MS : 5_000;
  if (!forceRefresh && cachedMatches && now - cacheTimestamp < effectiveTtl) {
    return cachedMatches;
  }
  if (!inflightFetch) {
    inflightFetch = fetchAllSourcesFresh().finally(() => {
      inflightFetch = null;
    });
  }
  return inflightFetch;
}

function resolveContainedFile(baseDir: string, relativePath: string): string | null {
  const resolved = path.resolve(baseDir, relativePath);
  if (!resolved.startsWith(baseDir + path.sep)) return null;
  return resolved;
}

function detectLanguage(filePath: string): { language: string; category: AndroidFileEntry['category'] } {
  if (filePath.endsWith('.kt')) return { language: 'kotlin', category: 'kotlin' };
  if (filePath.endsWith('.kts')) return { language: 'kotlin', category: 'config' };
  if (filePath.endsWith('.xml')) {
    if (filePath.includes('/layout/')) return { language: 'xml', category: 'layout' };
    if (filePath.includes('/res/')) return { language: 'xml', category: 'resource' };
    return { language: 'xml', category: 'config' };
  }
  if (filePath.endsWith('.md')) return { language: 'markdown', category: 'docs' };
  if (filePath.endsWith('.properties') || filePath.endsWith('.pro')) {
    return { language: 'properties', category: 'config' };
  }
  return { language: 'text', category: 'config' };
}

function collectAndroidFiles(dir: string, rootDir: string, out: AndroidFileEntry[] = []): AndroidFileEntry[] {
  if (!fs.existsSync(dir)) return out;
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const abs = path.join(dir, entry.name);
    if (!abs.startsWith(rootDir + path.sep)) continue;
    if (entry.isDirectory()) {
      collectAndroidFiles(abs, rootDir, out);
    } else if (entry.isFile()) {
      const rel = path.relative(rootDir, abs).replace(/\\/g, '/');
      if (rel.endsWith('.webp') || rel.endsWith('.png') || rel.endsWith('.jpg')) continue;
      const content = fs.readFileSync(abs, 'utf8');
      const { language, category } = detectLanguage(rel);
      out.push({
        path: rel,
        size: Buffer.byteLength(content, 'utf8'),
        language,
        category,
        content,
      });
    }
  }
  return out;
}

function rewriteHlsPlaylist(playlistText: string, baseUrl: string, ref: string, ua: string): string {
  const wrapUrl = (target: string): string => {
    let absolute: string;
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
    if (ref) params.set('ref', ref);
    if (ua) params.set('ua', ua);
    return `/api/stream-proxy?${params.toString()}`;
  };

  return playlistText
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/g, (_match, uri: string) => `URI="${wrapUrl(uri)}"`);
      }
      return wrapUrl(trimmed);
    })
    .join('\n');
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '128kb' }));

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'ht-sports' });
  });

  // Live matches scraped from https://livesport.io.vn/easport (Vua Sân Cỏ TV excluded)
  app.get('/api/matches', async (req, res) => {
    const force = req.query.refresh === '1';
    const data = await getMatches(force);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.json(data);
  });

  // Safe image proxy for team logos (imgts.sportpulseapiz.com etc.)
  app.get('/api/image-proxy', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    if (!rawUrl || !isHostAllowedOrPublic(rawUrl, allowedImageHosts)) {
      res.status(400).send('Disallowed image URL');
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const upstream = await fetch(rawUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Linux; Android 11) AppleWebKit/537.36',
          Accept: 'image/webp,image/avif,image/png,image/*,*/*;q=0.8',
        },
      });
      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }
      const contentType = upstream.headers.get('content-type') || '';
      if (!contentType.startsWith('image/')) {
        res.status(415).end();
        return;
      }
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.send(buf);
    } catch {
      res.status(502).end();
    } finally {
      clearTimeout(timer);
    }
  });

  const buildForwardStreamRequest = (req: express.Request) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const ref = typeof req.query.ref === 'string' ? req.query.ref.slice(0, 512) : '';
    const ua = typeof req.query.ua === 'string' ? req.query.ua.slice(0, 512) : '';

    if (!rawUrl || !isHostAllowedOrPublic(rawUrl, allowedStreamHosts)) {
      return null;
    }

    let safeRef = '';
    if (ref) {
      try {
        const parsedRef = new URL(ref);
        if (parsedRef.protocol === 'http:' || parsedRef.protocol === 'https:') {
          safeRef = parsedRef.toString();
        }
      } catch {
        safeRef = '';
      }
    }

    const forwardHeaders: Record<string, string> = {
      'User-Agent': ua || 'Mozilla/5.0 (Linux; Android 11) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
      Accept: '*/*',
    };
    if (safeRef) {
      forwardHeaders['Referer'] = safeRef;
      try {
        forwardHeaders['Origin'] = new URL(safeRef).origin;
      } catch {
        // Ignore origin parse failure
      }
    }

    return { rawUrl, safeRef, ua, forwardHeaders };
  };

  // Lightweight upstream reachability/geo-block preflight so the browser player
  // never initializes mpegts.js / hls.js on a 403/geo-blocked stream URL.
  app.get('/api/stream-check', async (req, res) => {
    const reqInfo = buildForwardStreamRequest(req);
    if (!reqInfo) {
      res.json({ ok: false, status: 400, reason: 'disallowed_host' });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    let clientClosed = false;
    res.on('close', () => {
      clientClosed = true;
      clearTimeout(timer);
      controller.abort();
    });

    try {
      const upstream = await fetch(reqInfo.rawUrl, {
        method: 'GET',
        signal: controller.signal,
        redirect: 'follow',
        headers: reqInfo.forwardHeaders,
      });
      clearTimeout(timer);
      const blockReason = upstream.headers.get('x-block-reason') || undefined;
      upstream.body?.cancel().catch(() => undefined);
      controller.abort();
      if (!clientClosed && !res.headersSent) {
        res.setHeader('Cache-Control', 'no-store');
        res.json({
          ok: upstream.ok,
          status: upstream.status,
          ...(blockReason ? { reason: blockReason } : {}),
        });
      }
    } catch {
      clearTimeout(timer);
      if (!clientClosed && !res.headersSent) {
        res.setHeader('Cache-Control', 'no-store');
        res.json({ ok: false, status: 0, reason: 'unreachable' });
      }
    }
  });

  // Safe HLS stream proxy forwarding custom Referer & User-Agent headers
  app.get('/api/stream-proxy', async (req, res) => {
    const reqInfo = buildForwardStreamRequest(req);
    if (!reqInfo) {
      res.status(400).json({ error: 'Stream host is not permitted' });
      return;
    }
    const { rawUrl, safeRef, ua, forwardHeaders } = reqInfo;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    let clientClosed = false;
    res.on('close', () => {
      clientClosed = true;
      clearTimeout(timer);
      controller.abort();
    });

    try {
      const upstream = await fetch(rawUrl, {
        signal: controller.signal,
        redirect: 'follow',
        headers: forwardHeaders,
      });
      // Headers received: stop connect timeout so live FLV/TS streams stay open indefinitely
      clearTimeout(timer);

      if (!upstream.ok) {
        const blockReason = upstream.headers.get('x-block-reason') || undefined;
        res.status(upstream.status).json({
          error: `Upstream HTTP ${upstream.status}`,
          ...(blockReason ? { reason: blockReason } : {}),
        });
        return;
      }

      const contentType = upstream.headers.get('content-type') || '';
      const lowerUrl = rawUrl.toLowerCase();
      const isPlaylist =
        lowerUrl.includes('.m3u8') ||
        contentType.includes('mpegurl') ||
        contentType.includes('x-mpegURL');
      const isFlv =
        lowerUrl.includes('.flv') ||
        contentType.toLowerCase().includes('x-flv') ||
        contentType.toLowerCase().includes('/flv');

      if (isPlaylist) {
        const text = await upstream.text();
        const rewritten = rewriteHlsPlaylist(text, upstream.url || rawUrl, safeRef, ua);
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(rewritten);
      } else if (upstream.body) {
        res.setHeader('Content-Type', isFlv ? 'video/x-flv' : (contentType || 'video/mp2t'));
        res.setHeader('Cache-Control', isFlv ? 'no-store' : 'public, max-age=10');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders();
        const nodeStream = Readable.fromWeb(upstream.body as unknown as WebReadableStream);
        nodeStream.on('error', () => {
          if (!res.headersSent) {
            res.status(502).end();
          } else {
            res.end();
          }
        });
        nodeStream.pipe(res);
      } else {
        res.status(502).json({ error: 'Empty upstream stream body' });
      }
    } catch {
      clearTimeout(timer);
      if (!clientClosed && !res.headersSent) {
        res.status(502).json({ error: 'Stream upstream unreachable' });
      }
    }
  });

  // Android Kotlin + ExoPlayer project source inspector
  app.get('/api/android-source', (_req, res) => {
    const files = collectAndroidFiles(ANDROID_DIR, ANDROID_DIR);
    res.json({
      projectName: 'HT Sports Android TV',
      packageName: 'vn.htsports.tv',
      minSdk: 21,
      targetSdk: 35,
      files,
    });
  });

  // Download complete Android Studio Kotlin project as ZIP
  app.get('/api/android-source/zip', async (_req, res) => {
    try {
      const zip = new JSZip();
      const files = collectAndroidFiles(ANDROID_DIR, ANDROID_DIR);
      const rootFolder = zip.folder('HT-Sports-Android-Kotlin');
      if (!rootFolder) {
        res.status(500).send('Could not initialize ZIP archive');
        return;
      }
      for (const file of files) {
        const checked = resolveContainedFile(ANDROID_DIR, file.path);
        if (checked) {
          rootFolder.file(file.path, file.content);
        }
      }
      // Embed the user's HT Sports logo directly into Android drawable resources
      if (fs.existsSync(LOGO_FILE)) {
        const logoBuf = fs.readFileSync(LOGO_FILE);
        rootFolder.file('app/src/main/res/drawable-nodpi/ic_ht_sports_logo.webp', logoBuf);
      }
      const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="HT-Sports-Android-Kotlin.zip"');
      res.setHeader('Content-Length', String(buffer.length));
      res.send(buffer);
    } catch (err) {
      console.error('ZIP build error:', err);
      res.status(500).json({ error: 'Failed to package Android project ZIP' });
    }
  });

  // Warm cache on boot and continuously auto-refresh easport in the background
  void getMatches(true);
  const autoRefreshTimer = setInterval(() => {
    void getMatches(true).catch(() => undefined);
  }, AUTO_REFRESH_INTERVAL_MS);
  autoRefreshTimer.unref?.();

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`HT Sports server listening on http://localhost:${port}`);
  });
}

void startServer();
