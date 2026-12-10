// backend/routes/VfsByocRoutes.js
// Read-only BYOC Client VFS discovery, HTTP 206 Range PAK/file/video serving, profile catalog, status & health.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { sendJson, parseJsonBody, streamLocalFileWithRange } from '../http/HttpHelpers.js';
import { getServerState } from '../runtime/ServerState.js';
import ClientProfileDetector from '../ClientProfileDetector.js';
import { getQuestNpcIndexForClient } from '../vfs/QuestNpcIndexService.js';

const inFlightVideoTranscodes = new Map();

function transcodeBikToMp4(match, cacheDir) {
  if (!fs.existsSync(cacheDir)) {
    fs.mkdirSync(cacheDir, { recursive: true });
  }
  const cacheHash = crypto
    .createHash('sha1')
    .update(`${match.key}:${match.sizeBytes}`)
    .digest('hex');
  const outMp4Path = path.join(cacheDir, `${cacheHash}.mp4`);

  if (fs.existsSync(outMp4Path) && fs.statSync(outMp4Path).size > 0) {
    return Promise.resolve(outMp4Path);
  }

  let job = inFlightVideoTranscodes.get(cacheHash);
  if (!job) {
    job = new Promise((resolve, reject) => {
      const tmpPath = `${outMp4Path}.tmp_${process.pid}_${Date.now()}.mp4`;
      execFile(
        'ffmpeg',
        [
          '-y',
          '-v', 'error',
          '-i', match.absPath,
          '-c:v', 'libx264',
          '-preset', 'veryfast',
          '-crf', '23',
          '-pix_fmt', 'yuv420p',
          '-c:a', 'aac',
          '-b:a', '128k',
          '-movflags', '+faststart',
          tmpPath
        ],
        { timeout: 60000 },
        (err) => {
          if (err) {
            try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
            reject(err);
            return;
          }
          try {
            fs.renameSync(tmpPath, outMp4Path);
            resolve(outMp4Path);
          } catch (renameErr) {
            try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
            reject(renameErr);
          }
        }
      );
    }).finally(() => {
      inFlightVideoTranscodes.delete(cacheHash);
    });
    inFlightVideoTranscodes.set(cacheHash, job);
  }
  return job;
}

export async function handleVfsByocRoutes(req, res, ctx) {
  const {
    pathname,
    parsedUrl,
    isLocalAdmin,
    configManager,
    clientVfsService,
    appDataManager,
    sessionManager,
    securityShield,
    getActivePort
  } = ctx;

  const maxBodyBytes = securityShield.maxRequestBodySize || 1048576;
  const getClientRootPath = () => String(
    configManager.get('AION_CLIENT_PATH', '') ||
    process.env.AION_CLIENT_PATH ||
    ''
  ).trim();

  if (req.method === 'GET' && pathname === '/api/vfs/config') {
    const clientRoot = getClientRootPath();
    const cfg = clientVfsService.readClientConfiguration(clientRoot);
    const reqPlatform = String(parsedUrl.searchParams.get('platform') || req.headers['x-aion-platform'] || '').trim().toLowerCase();
    const reqLang = String(parsedUrl.searchParams.get('lang') || '').trim().toUpperCase();
    const hasMobL10n = Array.isArray(cfg.l10nLanguages) && cfg.l10nLanguages.some((l) => String(l).toUpperCase() === 'MOB');
    const isMobilePlatform = reqPlatform === 'mobile-web' || reqPlatform === 'android-webview';
    const resolvedActiveLang = (reqLang === 'MOB' || (isMobilePlatform && !reqLang)) && hasMobL10n
      ? 'MOB'
      : (reqLang && Array.isArray(cfg.l10nLanguages) && cfg.l10nLanguages.some((l) => String(l).toUpperCase() === reqLang)
          ? reqLang
          : cfg.activeLanguage);
    const detected = clientRoot ? ClientProfileDetector.detect(clientRoot) : null;
    const engineProfile = detected?.engineProfile || ClientProfileDetector.resolveProfileAdapter('aion-classic-5.0');
    const defaultHost = String(configManager.get('AION_SERVER_IP', '127.0.0.1') || '127.0.0.1').trim();
    const forceGamePortRaw = String(configManager.get('AION_FORCE_GAME_PORT', '') || '').trim();
    const forcedGamePort = forceGamePortRaw ? parseInt(forceGamePortRaw, 10) : null;
    const network = {
      loginHost: String(configManager.get('AION_LOGIN_HOST', defaultHost) || defaultHost).trim(),
      loginPort: parseInt(configManager.get('AION_LOGIN_PORT', '2106'), 10) || 2106,
      gameHost: String(configManager.get('AION_GAME_HOST', defaultHost) || defaultHost).trim(),
      gamePort: Number.isInteger(forcedGamePort) && forcedGamePort >= 1 && forcedGamePort <= 65535 ? forcedGamePort : null,
      chatHost: String(configManager.get('AION_CHAT_HOST', defaultHost) || defaultHost).trim(),
      chatPort: parseInt(configManager.get('AION_CHAT_PORT', '10241'), 10) || 10241
    };
    sendJson(res, 200, {
      ok: true,
      ...cfg,
      activeLanguage: resolvedActiveLang,
      desktopBaseLanguage: cfg.activeLanguage,
      mobileL10nAvailable: hasMobL10n,
      hostAuthoritativeVfs: configManager.isHostVfsAuthoritative(),
      urlOnlyPlay: true,
      network,
      profileId: engineProfile.id,
      engineProfile
    });
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/vfs/client-configs') {
    const clientRoot = getClientRootPath();
    const langParam = String(parsedUrl.searchParams.get('lang') || '').trim() || null;
    const nativeConfigs = clientVfsService.getClientNativeConfigs(clientRoot, langParam);
    sendJson(res, 200, { ok: true, ...nativeConfigs });
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/vfs/quest-npc-index') {
    const clientRoot = getClientRootPath();
    const idx = getQuestNpcIndexForClient(clientRoot);
    sendJson(res, 200, idx);
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/vfs/index') {
    const root = getClientRootPath();
    const force = parsedUrl.searchParams.get('refresh') === '1';
    const langParam = String(parsedUrl.searchParams.get('lang') || '').trim() || null;
    const prefix = String(parsedUrl.searchParams.get('prefix') || '').trim();
    const pakCatalog = clientVfsService.discoverPaks(root, force, langParam);
    const cfg = clientVfsService.readClientConfiguration(root);
    const detected = root ? ClientProfileDetector.detect(root) : null;
    const engineProfile = detected?.engineProfile || ClientProfileDetector.resolveProfileAdapter('aion-classic-5.0');
    const looseFiles = prefix ? clientVfsService.discoverLooseFiles(root, prefix) : [];
    sendJson(res, 200, {
      ok: true,
      available: cfg.available,
      activeLanguage: pakCatalog.activeLanguage,
      supportsRange: true,
      config: cfg,
      profileId: engineProfile.id,
      engineProfile,
      pakCount: pakCatalog.items.length,
      paks: pakCatalog.items.map(({ key, filename, relPath, bindRoot, priority, sizeBytes }) => ({
        key,
        filename,
        relPath,
        bindRoot,
        priority,
        sizeBytes
      })),
      looseFiles
    });
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/vfs/locate') {
    const reqPath = String(parsedUrl.searchParams.get('path') || '').trim();
    const langParam = String(parsedUrl.searchParams.get('lang') || '').trim() || null;
    const resLoc = clientVfsService.locateVirtualPaths(getClientRootPath(), reqPath ? [reqPath] : [], langParam);
    sendJson(res, 200, resLoc);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/vfs/locate') {
    try {
      const body = await parseJsonBody(req, maxBodyBytes);
      const resLoc = clientVfsService.locateVirtualPaths(
        getClientRootPath(),
        Array.isArray(body?.paths) ? body.paths : [],
        body?.lang || null
      );
      sendJson(res, 200, resLoc);
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return true;
  }

  if ((req.method === 'GET' || req.method === 'HEAD') && pathname === '/api/vfs/file') {
    const relPath = String(parsedUrl.searchParams.get('path') || '').trim();
    const match = clientVfsService.resolveLooseFile(getClientRootPath(), relPath);
    if (!match) {
      sendJson(res, 404, { ok: false, error: 'Client VFS file not available.' });
      return true;
    }
    const isDynamicXml = /\.(xml|cfg|ini|lst)$/i.test(relPath) || parsedUrl.searchParams.has('nocache');
    streamLocalFileWithRange(req, res, match, 'X-Aion-Vfs-Path', match.key, { noStore: isDynamicXml });
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/byoc/paks') {
    const force = parsedUrl.searchParams.get('refresh') === '1';
    const langParam = String(parsedUrl.searchParams.get('lang') || '').trim() || null;
    const { items, activeLanguage } = clientVfsService.discoverPaks(getClientRootPath(), force, langParam);
    sendJson(res, 200, {
      ok: true,
      available: items.length > 0,
      activeLanguage,
      supportsRange: true,
      pakCount: items.length,
      paks: items.map(({ key, filename, relPath, bindRoot, priority, sizeBytes }) => ({
        key,
        filename,
        relPath,
        bindRoot,
        priority,
        sizeBytes
      }))
    });
    return true;
  }

  if ((req.method === 'GET' || req.method === 'HEAD') && pathname === '/api/byoc/pak') {
    const rawKey = String(parsedUrl.searchParams.get('path') || parsedUrl.searchParams.get('key') || '').trim();
    const match = clientVfsService.resolvePakFile(getClientRootPath(), rawKey);
    if (!match) {
      sendJson(res, 404, { ok: false, error: 'BYOC PAK key not available.' });
      return true;
    }
    streamLocalFileWithRange(req, res, match, 'X-Aion-Byoc-Key', match.key);
    return true;
  }

  if ((req.method === 'GET' || req.method === 'HEAD') && pathname === '/api/byoc/video') {
    const rawVideoPath = String(parsedUrl.searchParams.get('path') || parsedUrl.searchParams.get('key') || '').trim();
    const langParam = String(parsedUrl.searchParams.get('lang') || '').trim() || null;
    const match = clientVfsService.resolveSafeVideoPath(getClientRootPath(), rawVideoPath, langParam);
    if (!match) {
      sendJson(res, 404, { ok: false, error: 'BYOC cutscene video not available.' });
      return true;
    }
    if (match.ext === '.mp4' || match.ext === '.webm') {
      const ct = match.ext === '.webm' ? 'video/webm' : 'video/mp4';
      streamLocalFileWithRange(req, res, match, 'X-Aion-Byoc-Video', match.key, { contentType: ct });
      return true;
    }

    try {
      const videoCacheDir = path.join(appDataManager.paths.cache, 'bik_videos');
      const outMp4Path = await transcodeBikToMp4(match, videoCacheDir);
      const st = fs.statSync(outMp4Path);
      streamLocalFileWithRange(
        req,
        res,
        { key: match.key, absPath: outMp4Path, sizeBytes: st.size },
        'X-Aion-Byoc-Video',
        match.key,
        { contentType: 'video/mp4' }
      );
    } catch (err) {
      sendJson(res, 502, { ok: false, error: `Video transcode failed: ${err?.message || err}` });
    }
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/profiles') {
    sendJson(res, 200, {
      ok: true,
      profiles: ClientProfileDetector.listSupportedProfiles()
    });
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/status') {
    try {
      const clientPath = configManager.get('AION_CLIENT_PATH', '');
      const clientProfile = clientPath ? ClientProfileDetector.detect(clientPath) : null;
      const engineProfile = clientProfile?.engineProfile || ClientProfileDetector.resolveProfileAdapter('aion-classic-5.0');
      sendJson(res, 200, {
        ok: true,
        product: 'AION WEB PORT',
        engine: 'AION WEB ENGINE',
        executionMode: 'BROWSER_WASM_WEBGPU',
        renderBackends: ['WebGPU', 'WebGL 2'],
        serverState: getServerState(),
        hostAuthoritativeVfs: configManager.isHostVfsAuthoritative(),
        urlOnlyPlay: true,
        chatProxyTarget: '/ws/aion?target=chat',
        clientPath: isLocalAdmin ? clientPath : (clientPath ? '[HOST_AUTHORITATIVE]' : ''),
        clientProfile,
        engineProfile,
        uptimeSeconds: Math.round(process.uptime()),
        activeSessions: sessionManager.getActiveSessionsCount(),
        maxPlayers: sessionManager.maxPlayers
      });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/health') {
    sendJson(res, 200, { ok: true, status: 'ONLINE', pid: process.pid, port: getActivePort(), engine: 'AION WEB ENGINE' });
    return true;
  }

  return false;
}
