// backend/server.js
// AION WEB PORT — Central Server Gateway & Operational Infrastructure
// AION WEB ENGINE: GeoIP Firewall, Waiting Queue, Security Shield, BYOC VFS, /ws/aion Proxy & Hot Reload

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import dgram from 'node:dgram';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SessionManager } from './SessionManager.js';
import { AionWsTcpProxy } from './AionWsTcpProxy.js';
import { GeoIPService, geoIPService } from './GeoIPService.js';
import { SecurityShield, securityShield } from './SecurityShield.js';
import { OperationalLogger, logger } from './Logger.js';
import { appDataManager } from './AppDataManager.js';
import configManager from './ConfigManager.js';
import { gitHubUpdater } from './GitHubUpdater.js';
import ClientProfileDetector from './ClientProfileDetector.js';
import { clientVfsService } from './ClientVfsService.js';

// Initialize AppData structure and safe startup cleanup (Requirement 1.3)
appDataManager.cleanupOnStartup();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.dirname(__dirname);
const REPO_ROOT = (path.basename(ROOT_DIR) === 'Código Fonte - Aion Web Port' || path.basename(ROOT_DIR) === 'Compilação Final')
  ? path.dirname(ROOT_DIR)
  : ROOT_DIR;
const PUBLIC_DIR = path.join(ROOT_DIR, 'frontend');
const WASM_FALLBACK_DIR = path.join(REPO_ROOT, 'Compilação Final', 'frontend', 'wasm');
const ENV_PATH = (() => {
  if (process.env.AION_ENV_PATH) return path.resolve(process.env.AION_ENV_PATH);
  const localEnv = path.join(ROOT_DIR, '.env');
  if (fs.existsSync(localEnv)) return localEnv;
  const repoEnv = path.join(REPO_ROOT, '.env');
  if (REPO_ROOT !== ROOT_DIR && fs.existsSync(repoEnv)) return repoEnv;
  return localEnv;
})();

// Safely load .env file if available
function loadEnv() {
  if (typeof process.loadEnvFile === 'function') {
    try {
      if (fs.existsSync(ENV_PATH)) {
        process.loadEnvFile(ENV_PATH);
      }
    } catch {}
  }
}
loadEnv();

let PORT = parseInt(process.env.PORT || '3000', 10);

export const sessionManager = new SessionManager();

// State Machine (Requirement 2.2)
export const ServerState = {
  STOPPED: 'STOPPED',
  STARTING_WEB_SERVER: 'STARTING_WEB_SERVER',
  VALIDATING_NETWORK: 'VALIDATING_NETWORK',
  STARTING_CLOUDFLARE: 'STARTING_CLOUDFLARE',
  PRELOADING_GAME: 'PRELOADING_GAME',
  READY: 'READY',
  RESTARTING: 'RESTARTING',
  STOPPING: 'STOPPING',
  ERROR: 'ERROR'
};

let currentServerState = ServerState.READY;
let admissionsLocked = false;

export function isAdmissionsLocked() {
  return admissionsLocked;
}

export function setAdmissionsLocked(locked) {
  admissionsLocked = !!locked;
}

export function getServerState() {
  return currentServerState;
}

export function setServerState(newState, reason = '') {
  const oldState = currentServerState;
  currentServerState = newState;
  if (newState === ServerState.READY) {
    admissionsLocked = false;
  }
  logger.logEvent('STATE_TRANSITION', { from: oldState, to: newState, reason });
}

// Process Tree Real CPU Consumption Tracker (Requirement 7)
let lastCpuUsage = process.cpuUsage();
let lastCpuTime = process.hrtime();
export function getProcessCpuPercent() {
  const currentUsage = process.cpuUsage(lastCpuUsage);
  const currentTime = process.hrtime(lastCpuTime);
  lastCpuUsage = process.cpuUsage();
  lastCpuTime = process.hrtime();

  const elapsedMicros = currentTime[0] * 1e6 + currentTime[1] / 1e3;
  if (elapsedMicros <= 0) return 0.0;
  const cpuPercent = ((currentUsage.user + currentUsage.system) / elapsedMicros) * 100;
  return Math.min(100.0, Math.max(0.0, parseFloat(cpuPercent.toFixed(2))));
}

// Real Socket RX/TX Throughput Telemetry (HTTP + WebSocket bytesRead / bytesWritten)
let netRxBytesTotal = 0;
let netTxBytesTotal = 0;
let netLastSampleTime = Date.now();
let netLastSampleRxTotal = 0;
let netLastSampleTxTotal = 0;
let netRxKbps = 0;
let netTxKbps = 0;
const activeNetSockets = new Set();

function collectLiveSocketBytes() {
  for (const sock of activeNetSockets) {
    const curRx = Number(sock.bytesRead || 0);
    const curTx = Number(sock.bytesWritten || 0);
    const prevRx = sock._aionPrevRx || 0;
    const prevTx = sock._aionPrevTx || 0;
    if (curRx > prevRx) netRxBytesTotal += (curRx - prevRx);
    if (curTx > prevTx) netTxBytesTotal += (curTx - prevTx);
    sock._aionPrevRx = curRx;
    sock._aionPrevTx = curTx;
  }
}

export function getNetworkTelemetry() {
  collectLiveSocketBytes();
  const now = Date.now();
  const elapsedSec = (now - netLastSampleTime) / 1000;
  if (elapsedSec >= 0.5) {
    const dRx = Math.max(0, netRxBytesTotal - netLastSampleRxTotal);
    const dTx = Math.max(0, netTxBytesTotal - netLastSampleTxTotal);
    netRxKbps = Number(((dRx / 1024) / elapsedSec).toFixed(2));
    netTxKbps = Number(((dTx / 1024) / elapsedSec).toFixed(2));
    netLastSampleTime = now;
    netLastSampleRxTotal = netRxBytesTotal;
    netLastSampleTxTotal = netTxBytesTotal;
  } else {
    const dRx = Math.max(0, netRxBytesTotal - netLastSampleRxTotal);
    const dTx = Math.max(0, netTxBytesTotal - netLastSampleTxTotal);
    const minWindow = Math.max(elapsedSec, 0.25);
    if (netRxKbps === 0 && dRx > 0) netRxKbps = Number(((dRx / 1024) / minWindow).toFixed(2));
    if (netTxKbps === 0 && dTx > 0) netTxKbps = Number(((dTx / 1024) / minWindow).toFixed(2));
  }
  const netTotalKbps = Number((netRxKbps + netTxKbps).toFixed(2));
  return {
    networkRxKbps: netRxKbps,
    networkTxKbps: netTxKbps,
    networkTotalKbps: netTotalKbps,
    networkRxBytesTotal: netRxBytesTotal,
    networkTxBytesTotal: netTxBytesTotal
  };
}

const netTelemetryTimer = setInterval(() => {
  if (activeNetSockets.size > 0) {
    getNetworkTelemetry();
  }
}, 1000);
if (netTelemetryTimer.unref) netTelemetryTimer.unref();

// Hot Reload System for .env (Requirement 15)
if (fs.existsSync(ENV_PATH)) {
  try {
    const envWatcher = fs.watch(ENV_PATH, (eventType) => {
      if (eventType === 'change' || eventType === 'rename') {
        try {
          loadEnv();
          configManager.reload();
          geoIPService.reload();
          securityShield.reload();
          sessionManager.reloadConfig();
          logger.logEvent('CONFIG_RELOADED', { file: '.env', status: 'HOT_RELOAD_SUCCESS' });
        } catch (err) {
          logger.logEvent('ERROR', { component: 'HOT_RELOAD', message: err.message });
        }
      }
    });
    if (envWatcher.unref) {
      envWatcher.unref();
    }
  } catch {}
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.dds': 'application/octet-stream',
  '.pak': 'application/octet-stream',
  '.cgf': 'application/octet-stream',
  '.bin': 'application/octet-stream',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml'
};

function sendJson(res, statusCode, data) {
  const jsonStr = JSON.stringify(data);
  const buf = Buffer.from(jsonStr, 'utf-8');
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': buf.length,
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    'Access-Control-Allow-Origin': '*'
  });
  res.end(buf);
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    const maxBytes = securityShield.maxRequestBodySize || 1048576;
    req.on('data', chunk => {
      body += chunk;
      if (body.length > maxBytes) {
        req.destroy();
        reject(new Error('Payload Too Large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

// In-memory static priming cache for instant game viewport bootstrap
export const MEMORY_CACHE = new Map();
function primeAssetsIntoMemory() {
  const criticalFiles = [
    'index.html',
    'favicon.ico',
    'assets/logo.png',
    'assets/android-chrome-512x512.png'
  ];
  for (const rel of criticalFiles) {
    const fp = path.join(PUBLIC_DIR, rel);
    if (fs.existsSync(fp)) {
      try {
        const buf = fs.readFileSync(fp);
        MEMORY_CACHE.set(rel.replace(/\\/g, '/'), buf);
      } catch {}
    }
  }
  console.log(`[AION WEB RUNTIME] Primed ${MEMORY_CACHE.size} shell assets in memory.`);
}
primeAssetsIntoMemory();

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = parsedUrl.pathname;
  const effectiveIp = geoIPService.getEffectiveIp(req);

  // 1. Host Header / DNS Rebinding Validation (Requirement 5.5)
  if (!securityShield.validateHostHeader(req)) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request: Invalid Host header');
    return;
  }

  // 2. GeoIP & IP Access Control Evaluation (Requirement 4)
  const geoResult = geoIPService.evaluate(req);
  if (!geoResult.allowed) {
    logger.logEvent('SECURITY_BLOCKED', {
      ip: effectiveIp,
      country: geoResult.country,
      reason: geoResult.reason,
      path: pathname
    });
    res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      ok: false,
      error: 'Access Denied: Geographic or IP firewall policy violation.',
      reason: geoResult.reason
    }));
    return;
  }

  // 3. Sliding Window Rate Limiting (Requirement 5.1 & Dedicated Streaming Pipeline)
  if (pathname.startsWith('/api/')) {
    const hasActiveSession = !!(
      req.headers['x-aion-client-token'] ||
      req.headers['x-aion-session-id'] ||
      parsedUrl.searchParams.get('sessionId') ||
      sessionManager.activeSessions.size > 0
    );
    const rateCheck = securityShield.evaluateRateLimit(effectiveIp, pathname, { hasActiveSession });
    if (!rateCheck.allowed) {
      if (rateCheck.newlyBlocked) {
        logger.logEvent('SECURITY_BLOCKED', {
          ip: effectiveIp,
          reason: rateCheck.reason || 'RATE_LIMIT_EXCEEDED',
          path: pathname
        });
      }
      res.writeHead(429, {
        'Content-Type': 'application/json; charset=utf-8',
        'Retry-After': '60'
      });
      res.end(JSON.stringify({ ok: false, error: 'Too Many Requests (Rate limit exceeded)' }));
      return;
    }
  }

  // CORS preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Aion-Client-Token, X-Aion-Device-Id'
    });
    res.end();
    return;
  }

  // --- API ROUTES ---
  const isLocalAdmin = geoResult.isLan || effectiveIp === '127.0.0.1' || effectiveIp === '::1';
  const adminSecretToken = process.env.AION_ADMIN_SECRET || configManager.get('AION_ADMIN_SECRET', '') || configManager.get('ADMIN_TOKEN', '') || '';
  const hasAdminSecretToken = adminSecretToken ? (
    req.headers['authorization'] === `Bearer ${adminSecretToken}` ||
    req.headers['x-aion-admin-token'] === adminSecretToken
  ) : false;
  const isAuthorizedAdmin = isLocalAdmin || hasAdminSecretToken;

  // 1. Authentication / Session Acquisition (Strict Single-Session + Waiting Queue + Device Limiting)
  if (req.method === 'POST' && pathname === '/api/auth/login') {
    if (admissionsLocked || currentServerState === ServerState.STOPPING) {
      sendJson(res, 503, {
        ok: false,
        code: 'ERR_SERVER_SHUTTING_DOWN',
        message: 'O servidor está em processo de encerramento seguro. Novas admissões estão bloqueadas.'
      });
      return;
    }
    try {
      const body = await parseJsonBody(req);
      const accountId = body.accountId;
      if (!accountId || typeof accountId !== 'string' || !accountId.trim()) {
        sendJson(res, 400, { ok: false, code: 'ERR_INVALID_ACCOUNT', message: 'Account ID is required.' });
        return;
      }
      const clientInstanceId = body.clientInstanceId;
      const deviceId = req.headers['x-aion-device-id'] || body.deviceId;
      const userAgent = req.headers['user-agent'] || 'Unknown';
      const country = geoResult.country;

      // Extract client device heuristics
      const browser = userAgent.includes('Chrome') ? 'Chrome' : userAgent.includes('Firefox') ? 'Firefox' : userAgent.includes('Safari') ? 'Safari' : 'WebBrowser';
      const os = userAgent.includes('Windows') ? 'Windows' : userAgent.includes('Mac') ? 'macOS' : userAgent.includes('Linux') ? 'Linux' : 'OS';

      const result = sessionManager.acquireSession(accountId, clientInstanceId, {
        ip: effectiveIp,
        country,
        userAgent,
        deviceId,
        browser,
        os
      });

      if (!result.ok) {
        const code = result.code === 'ERR_SERVER_FULL_QUEUE' ? 503 : (result.code === 'ERR_MAX_DEVICE_SESSIONS_EXCEEDED' ? 429 : 409);
        sendJson(res, code, result);
        return;
      }

      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return;
  }

  // 2. Waiting Queue Endpoints (Requirement 3.2)
  if (req.method === 'GET' && pathname === '/api/queue/poll') {
    const ticketId = parsedUrl.searchParams.get('ticketId');
    if (!ticketId) {
      sendJson(res, 400, { ok: false, message: 'Ticket ID is required' });
      return;
    }
    const result = sessionManager.pollQueue(ticketId);
    sendJson(res, 200, result);
    return;
  }

  if (req.method === 'POST' && pathname === '/api/queue/claim') {
    if (admissionsLocked || currentServerState === ServerState.STOPPING) {
      sendJson(res, 503, {
        ok: false,
        code: 'ERR_SERVER_SHUTTING_DOWN',
        message: 'O servidor está em processo de encerramento seguro. Novas admissões estão bloqueadas.'
      });
      return;
    }
    try {
      const body = await parseJsonBody(req);
      const result = sessionManager.claimPromotedSlot(body.ticketId);
      sendJson(res, result.ok ? 200 : 400, result);
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return;
  }

  if (req.method === 'POST' && pathname === '/api/queue/leave') {
    try {
      const body = await parseJsonBody(req);
      const result = sessionManager.leaveQueue(body.ticketId);
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return;
  }

  // 3. Session Heartbeat (Renew Lease)
  if (req.method === 'POST' && pathname === '/api/session/heartbeat') {
    try {
      const body = await parseJsonBody(req);
      const sessionId = body.sessionId;
      const result = sessionManager.renewHeartbeat(sessionId);

      if (!result.ok) {
        sendJson(res, 401, result);
        return;
      }

      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return;
  }

  // 4. Session Graceful Release
  if (req.method === 'POST' && pathname === '/api/session/release') {
    try {
      const body = await parseJsonBody(req);
      const sessionId = body.sessionId;
      const result = sessionManager.releaseSession(sessionId);
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return;
  }

  // 4b. Session Disconnect via Tab Close Beacon / KeepAlive (Requirement 11.1)
  if (req.method === 'POST' && pathname === '/api/session/disconnect') {
    try {
      const body = await parseJsonBody(req);
      const sessionId = body.sessionId;
      const clientInstanceId = body.clientInstanceId;
      const reason = body.reason || 'TAB_CLOSED';
      logger.logEvent('TAB_CLOSED_DISCONNECT', { sessionId, clientInstanceId, reason });
      const result = sessionManager.releaseSession(sessionId);
      sendJson(res, 200, { ok: true, disconnected: true, result });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return;
  }

  // 4b-2. Shared Process Protection: Isolated Player In-Game Exit -> Redirect to Login (Requirement 8)
  if (req.method === 'POST' && pathname === '/api/session/exit-game') {
    try {
      const body = await parseJsonBody(req);
      const sessionId = body.sessionId;
      const reason = body.reason || 'IN_GAME_QUIT_INTERCEPTED';
      if (!sessionId) {
        sendJson(res, 400, { ok: false, code: 'ERR_MISSING_SESSION_ID', message: 'sessionId is required.' });
        return;
      }
      sessionManager.releaseSession(sessionId);
      sendJson(res, 200, {
        ok: true,
        isolatedSessionId: sessionId,
        action: 'REDIRECT_TO_LOGIN',
        hostProcessPreserved: true,
        processTerminated: false,
        interceptedExitCount: 0,
        remainingActiveSessions: sessionManager.getActiveSessionsCount()
      });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return;
  }

  // 4b-3. Per-Session Isolated State Read/Update with Cross-Session Access Guard (Requirement 7)
  if (pathname === '/api/session/state') {
    if (req.method === 'GET') {
      const targetSessionId = parsedUrl.searchParams.get('sessionId');
      const requesterSessionId = req.headers['x-aion-session-id'] || parsedUrl.searchParams.get('requesterSessionId') || targetSessionId;
      const authToken = req.headers['x-aion-client-token'] || null;
      const check = sessionManager.validateSessionAccess(targetSessionId, requesterSessionId, authToken);
      if (!check.ok) {
        sendJson(res, check.code === 'ERR_CROSS_SESSION_FORBIDDEN' ? 403 : 401, check);
        return;
      }
      sendJson(res, 200, { ok: true, session: sessionManager._sanitizeSession(check.session) });
      return;
    }
    if (req.method === 'POST') {
      try {
        const body = await parseJsonBody(req);
        const targetSessionId = body.sessionId;
        const requesterSessionId = req.headers['x-aion-session-id'] || body.requesterSessionId || targetSessionId;
        const resUpdate = sessionManager.updateSessionState(targetSessionId, body, requesterSessionId);
        if (!resUpdate.ok) {
          sendJson(res, resUpdate.code === 'ERR_CROSS_SESSION_FORBIDDEN' ? 403 : 401, resUpdate);
          return;
        }
        sendJson(res, 200, resUpdate);
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err.message });
      }
      return;
    }
  }

  // 4c. First Run Setup Assistant Endpoints (Requirement 3)
  if (pathname === '/api/setup/status' && req.method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      isConfigured: configManager.isConfigured,
      missingVariables: configManager.getMissingRequiredVariables(),
      currentClientPath: configManager.get('AION_CLIENT_PATH') || '',
      appData: appDataManager.paths
    });
    return;
  }

  if (pathname === '/api/setup/validate-path' && req.method === 'POST') {
    if (configManager.isHostVfsAuthoritative() && !isLocalAdmin) {
      sendJson(res, 403, { ok: false, code: 'HOST_VFS_AUTHORITATIVE', error: 'Somente o Host autoritativo pode validar ou alterar o diretorio do cliente.' });
      return;
    }
    try {
      const body = await parseJsonBody(req);
      const candidatePath = body.clientPath;
      if (!candidatePath || !fs.existsSync(candidatePath)) {
        sendJson(res, 200, { ok: false, valid: false, error: 'Diretorio nao encontrado no sistema.' });
        return;
      }

      const profile = ClientProfileDetector.detect(candidatePath);
      if (!profile) {
        sendJson(res, 200, {
          ok: true,
          valid: false,
          error: 'Nenhum binario Aion suportado (bin64/Aion.bin ou LostAcademy/LostAcademy.bin) localizado na pasta selecionada.'
        });
        return;
      }

      sendJson(res, 200, {
        ok: true,
        valid: true,
        clientPath: candidatePath,
        version: profile.version,
        name: profile.name,
        shortName: profile.shortName,
        binaryRelative: profile.binaryRelative,
        is64Bit: profile.is64Bit,
        hasVersionDll: profile.hasVersionDll,
        hasDxvk: profile.hasDxvk,
        defaultStartCommand: profile.defaultStartCommand
      });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return;
  }

  if (pathname === '/api/setup/save' && req.method === 'POST') {
    if (configManager.isHostVfsAuthoritative() && !isLocalAdmin) {
      sendJson(res, 403, { ok: false, code: 'HOST_VFS_AUTHORITATIVE', error: 'Configuracao de diretorio bloqueada no cliente remoto (Host VFS Autoritativo).' });
      return;
    }
    try {
      const body = await parseJsonBody(req);
      const clientPath = body.clientPath;
      if (!clientPath || !fs.existsSync(clientPath)) {
        sendJson(res, 400, { ok: false, error: 'Caminho do cliente invalido ou inexistente.' });
        return;
      }
      const profile = ClientProfileDetector.detect(clientPath);
      const defaultCmd = profile ? profile.defaultStartCommand : `bin64\\Aion.bin -ip:${body.serverIp || '127.0.0.1'} -port:${body.loginPort || '2106'} -lang:BRA -cc:2 -dss -dce -probability -multithread -webPort`;

      configManager.saveConfig({
        AION_CLIENT_PATH: clientPath,
        AION_BIN_START_COMMAND: body.startCommand || defaultCmd,
        AION_SERVER_IP: body.serverIp || '127.0.0.1',
        AION_LOGIN_PORT: body.loginPort || '2106',
        AION_GAME_PORT: body.gamePort || '7778'
      });
      appDataManager.cleanupOnStartup();
      sendJson(res, 200, { ok: true, message: 'Configuracao salva com sucesso.', profile });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return;
  }

  // 4d. GitHub Releases Auto-Updater Endpoints (Requirement 4)
  if (pathname === '/api/update/status' && req.method === 'GET') {
    const cfg = gitHubUpdater.getConfig();
    sendJson(res, 200, {
      ok: true,
      config: cfg,
      currentVersion: gitHubUpdater.currentVersion,
      lastRelease: gitHubUpdater.lastReleaseInfo,
      isUpdating: gitHubUpdater.isUpdating,
      activeSessions: sessionManager.getActiveSessionsCount()
    });
    return;
  }

  if (pathname === '/api/update/check' && req.method === 'POST') {
    if (!isAuthorizedAdmin) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Acesso restrito à administração autorizada.' }));
      return;
    }
    try {
      const result = await gitHubUpdater.checkForUpdates();
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return;
  }

  if (pathname === '/api/update/download' && req.method === 'POST') {
    if (!isAuthorizedAdmin) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Acesso restrito à administração autorizada.' }));
      return;
    }
    try {
      let releaseInfo = gitHubUpdater.lastReleaseInfo;
      if (!releaseInfo) {
        const checkRes = await gitHubUpdater.checkForUpdates();
        if (!checkRes.ok) {
          sendJson(res, 502, checkRes);
          return;
        }
        releaseInfo = checkRes.release || gitHubUpdater.lastReleaseInfo;
      }
      if (!releaseInfo) {
        sendJson(res, 404, { ok: false, reason: 'NO_RELEASE_AVAILABLE', message: 'Nenhuma versao disponivel para download.' });
        return;
      }
      const stageRes = await gitHubUpdater.downloadAndStage(releaseInfo);
      sendJson(res, stageRes.ok ? 200 : 409, stageRes);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return;
  }

  if (pathname === '/api/update/apply' && req.method === 'POST') {
    if (!isAuthorizedAdmin) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Acesso restrito à administração autorizada.' }));
      return;
    }
    try {
      const activePlayers = sessionManager.getActiveSessionsCount();
      if (activePlayers > 0) {
        sendJson(res, 409, {
          ok: false,
          reason: 'ACTIVE_PLAYERS_CONNECTED',
          activePlayers,
          message: `Existem ${activePlayers} jogadores conectados. Aguardando desconexao segura antes de atualizar.`
        });
        return;
      }
      if (!gitHubUpdater.hasStagedUpdate()) {
        if (!gitHubUpdater.getConfig().enabled) {
          sendJson(res, 409, { ok: false, reason: 'AUTO_UPDATE_DISABLED' });
          return;
        }
        if (!gitHubUpdater.lastReleaseInfo) {
          const checkRes = await gitHubUpdater.checkForUpdates();
          if (checkRes && checkRes.ok === false) {
            sendJson(res, 409, checkRes);
            return;
          }
        }
        if (gitHubUpdater.lastReleaseInfo &&
            gitHubUpdater.constructor.compareVersions(gitHubUpdater.lastReleaseInfo.version, gitHubUpdater.currentVersion) > 0) {
          const dlRes = await gitHubUpdater.downloadAndStage(gitHubUpdater.lastReleaseInfo);
          if (!dlRes.ok) {
            sendJson(res, 409, dlRes);
            return;
          }
        }
      }
      const result = await gitHubUpdater.applyUpdate(activePlayers);
      sendJson(res, result.ok ? 200 : 409, result);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return;
  }

  // 4e. AFK Inactivity & Power-Saving Configuration (Requirement 12)
  if (pathname === '/api/config/afk' && req.method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      enabled: configManager.get('AFK_IDLE_ENABLED') !== 'false',
      disconnectEnabled: configManager.get('AFK_DISCONNECT_ENABLED') === 'true',
      timeoutSeconds: parseInt(configManager.get('AFK_IDLE_TIMEOUT', '30'), 10),
      overlayOpacity: parseFloat(configManager.get('AFK_IDLE_OVERLAY_OPACITY', '0.80')),
      resumeTransition: configManager.get('AFK_IDLE_RESUME_TRANSITION', 'fade')
    });
    return;
  }

  // 4f. Client Graphics & Reconnect Defaults
  if (pathname === '/api/config/graphics' && req.method === 'GET') {
    const rawPreset = String(configManager.get('GRAPHICS_QUALITY_PRESET', '')).trim().toUpperCase();
    const mappedPreset = rawPreset === 'ULTRA'
      ? 'HIGH'
      : (['LOW', 'MEDIUM', 'HIGH'].includes(rawPreset) ? rawPreset : '');
    const defaultQuality = String(configManager.get('AION_DEFAULT_QUALITY', mappedPreset || 'HIGH')).trim().toUpperCase() || 'HIGH';
    const rawRenderScale = parseFloat(configManager.get('RENDER_SCALE', '1.0'));
    const renderScale = Number.isFinite(rawRenderScale) ? Math.max(0.25, Math.min(2.0, rawRenderScale)) : 1.0;
    sendJson(res, 200, {
      ok: true,
      defaultBackend: configManager.get('AION_DEFAULT_BACKEND', 'AUTO'),
      defaultQuality,
      graphicsPreset: rawPreset ? rawPreset.toLowerCase() : defaultQuality.toLowerCase(),
      renderScale,
      targetFps: parseInt(configManager.get('AION_TARGET_FPS', configManager.get('STREAM_MAX_FPS', '120')), 10) || 120,
      reconnectGraceMs: parseInt(configManager.get('AION_RECONNECT_GRACE_MS', '30000'), 10) || 30000
    });
    return;
  }

  // 5. Force Session Takeover
  if (req.method === 'POST' && pathname === '/api/session/takeover') {
    try {
      const body = await parseJsonBody(req);
      const accountId = body.accountId;
      if (!accountId || typeof accountId !== 'string' || !accountId.trim()) {
        sendJson(res, 400, { ok: false, code: 'ERR_INVALID_ACCOUNT', message: 'Account ID is required.' });
        return;
      }
      const clientInstanceId = body.clientInstanceId;

      sessionManager.forceRevokeSession(accountId);
      const result = sessionManager.acquireSession(accountId, clientInstanceId, {
        ip: effectiveIp,
        country: geoResult.country
      });

      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return;
  }

  // 6. Session Status Query
  if (req.method === 'GET' && pathname === '/api/session/status') {
    const accountId = parsedUrl.searchParams.get('accountId');
    if (!accountId || typeof accountId !== 'string' || !accountId.trim()) {
      sendJson(res, 400, { ok: false, code: 'ERR_INVALID_ACCOUNT', message: 'Account ID is required.' });
      return;
    }
    const status = sessionManager.getSessionStatus(accountId);
    sendJson(res, 200, status);
    return;
  }

  // 7. Dynamic Client VFS Discovery, Config & HTTP Range 206 Serving (Read-Only BYOC)
  const getClientRootPath = () => String(
    configManager.get('AION_CLIENT_PATH', '') ||
    process.env.AION_CLIENT_PATH ||
    ''
  ).trim();

  const streamLocalFileWithRange = (
    req,
    res,
    match,
    extraHeaderKey = null,
    extraHeaderVal = null,
    { noStore = false, contentType = 'application/octet-stream' } = {}
  ) => {
    try {
      const total = match.sizeBytes;
      const rangeHeader = req.headers.range;
      let mtimeMs = match.mtimeMs;
      if (!Number.isFinite(mtimeMs) && match.absPath) {
        try { mtimeMs = fs.statSync(match.absPath).mtimeMs; } catch { mtimeMs = 0; }
      }
      const etag = `"vfs-${total.toString(16)}-${Math.floor(mtimeMs || 0).toString(16)}"`;
      const cacheControl = noStore
        ? 'no-store, no-cache, must-revalidate'
        : (match.immutable !== false ? 'public, max-age=31536000, immutable' : 'public, max-age=3600');
      const baseHeaders = {
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes',
        'ETag': etag,
        'Cache-Control': cacheControl
      };
      if (extraHeaderKey && extraHeaderVal) baseHeaders[extraHeaderKey] = extraHeaderVal;

      if (!rangeHeader && !noStore && req.headers['if-none-match'] === etag) {
        res.writeHead(304, baseHeaders);
        res.end();
        return;
      }

      if (rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader.trim())) {
        const parts = rangeHeader.trim().replace(/^bytes=/i, '').split('-');
        let start = parts[0] === '' ? 0 : parseInt(parts[0], 10);
        let end = parts[1] === '' ? (total - 1) : parseInt(parts[1], 10);
        if (parts[0] === '' && parts[1] !== '') {
          const suffixLen = parseInt(parts[1], 10);
          start = Math.max(0, total - suffixLen);
          end = total - 1;
        }
        end = Math.min(end, total - 1);
        if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= total) {
          res.writeHead(416, { 'Content-Range': `bytes */${total}` });
          res.end();
          return;
        }
        res.writeHead(206, {
          ...baseHeaders,
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Content-Length': (end - start) + 1
        });
        if (req.method === 'HEAD') { res.end(); return; }
        fs.createReadStream(match.absPath, { start, end }).pipe(res);
        return;
      }

      res.writeHead(200, { ...baseHeaders, 'Content-Length': total });
      if (req.method === 'HEAD') { res.end(); return; }
      fs.createReadStream(match.absPath).pipe(res);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
  };

  if (req.method === 'GET' && pathname === '/api/vfs/config') {
    const clientRoot = getClientRootPath();
    const cfg = clientVfsService.readClientConfiguration(clientRoot);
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
      hostAuthoritativeVfs: configManager.isHostVfsAuthoritative(),
      urlOnlyPlay: true,
      network,
      profileId: engineProfile.id,
      engineProfile
    });
    return;
  }

  if (req.method === 'GET' && pathname === '/api/vfs/client-configs') {
    const clientRoot = getClientRootPath();
    const langParam = String(parsedUrl.searchParams.get('lang') || '').trim() || null;
    const nativeConfigs = clientVfsService.getClientNativeConfigs(clientRoot, langParam);
    sendJson(res, 200, { ok: true, ...nativeConfigs });
    return;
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
    return;
  }

  if (req.method === 'GET' && pathname === '/api/vfs/locate') {
    const reqPath = String(parsedUrl.searchParams.get('path') || '').trim();
    const langParam = String(parsedUrl.searchParams.get('lang') || '').trim() || null;
    const resLoc = clientVfsService.locateVirtualPaths(getClientRootPath(), reqPath ? [reqPath] : [], langParam);
    sendJson(res, 200, resLoc);
    return;
  }

  if (req.method === 'POST' && pathname === '/api/vfs/locate') {
    try {
      const body = await parseJsonBody(req);
      const resLoc = clientVfsService.locateVirtualPaths(
        getClientRootPath(),
        Array.isArray(body?.paths) ? body.paths : [],
        body?.lang || null
      );
      sendJson(res, 200, resLoc);
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return;
  }

  if ((req.method === 'GET' || req.method === 'HEAD') && pathname === '/api/vfs/file') {
    const relPath = String(parsedUrl.searchParams.get('path') || '').trim();
    const match = clientVfsService.resolveLooseFile(getClientRootPath(), relPath);
    if (!match) {
      sendJson(res, 404, { ok: false, error: 'Client VFS file not available.' });
      return;
    }
    const isDynamicXml = /\.(xml|cfg|ini|lst)$/i.test(relPath) || parsedUrl.searchParams.has('nocache');
    streamLocalFileWithRange(req, res, match, 'X-Aion-Vfs-Path', match.key, { noStore: isDynamicXml });
    return;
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
    return;
  }

  if ((req.method === 'GET' || req.method === 'HEAD') && pathname === '/api/byoc/pak') {
    const rawKey = String(parsedUrl.searchParams.get('path') || parsedUrl.searchParams.get('key') || '').trim();
    const match = clientVfsService.resolvePakFile(getClientRootPath(), rawKey);
    if (!match) {
      sendJson(res, 404, { ok: false, error: 'BYOC PAK key not available.' });
      return;
    }
    streamLocalFileWithRange(req, res, match, 'X-Aion-Byoc-Key', match.key);
    return;
  }

  if ((req.method === 'GET' || req.method === 'HEAD') && pathname === '/api/byoc/video') {
    const rawVideoPath = String(parsedUrl.searchParams.get('path') || parsedUrl.searchParams.get('key') || '').trim();
    const langParam = String(parsedUrl.searchParams.get('lang') || '').trim() || null;
    const match = clientVfsService.resolveSafeVideoPath(getClientRootPath(), rawVideoPath, langParam);
    if (!match) {
      sendJson(res, 404, { ok: false, error: 'BYOC cutscene video not available.' });
      return;
    }
    if (match.ext === '.mp4' || match.ext === '.webm') {
      const ct = match.ext === '.webm' ? 'video/webm' : 'video/mp4';
      streamLocalFileWithRange(req, res, match, 'X-Aion-Byoc-Video', match.key, { contentType: ct });
      return;
    }

    try {
      const videoCacheDir = path.join(appDataManager.paths.cache, 'bik_videos');
      if (!fs.existsSync(videoCacheDir)) {
        fs.mkdirSync(videoCacheDir, { recursive: true });
      }
      const cacheHash = crypto
        .createHash('sha1')
        .update(`${match.key}:${match.sizeBytes}`)
        .digest('hex');
      const outMp4Path = path.join(videoCacheDir, `${cacheHash}.mp4`);

      if (!fs.existsSync(outMp4Path) || fs.statSync(outMp4Path).size === 0) {
        if (!server._inFlightVideoTranscodes) {
          server._inFlightVideoTranscodes = new Map();
        }
        let job = server._inFlightVideoTranscodes.get(cacheHash);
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
            server._inFlightVideoTranscodes.delete(cacheHash);
          });
          server._inFlightVideoTranscodes.set(cacheHash, job);
        }
        await job;
      }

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
    return;
  }

  if (req.method === 'GET' && pathname === '/api/profiles') {
    sendJson(res, 200, {
      ok: true,
      profiles: ClientProfileDetector.listSupportedProfiles()
    });
    return;
  }

  // 8. Web Runtime & Client Profile Status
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
        serverState: currentServerState,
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
    return;
  }

  // Healthcheck endpoint for instant launcher telemetry and validation
  if (req.method === 'GET' && pathname === '/api/health') {
    sendJson(res, 200, { ok: true, status: 'ONLINE', pid: process.pid, port: PORT, engine: 'AION WEB ENGINE' });
    return;
  }

  // 12. Administrative Telemetry & Dashboard Monitoring (Requirement 7 & 9)
  // (isAuthorizedAdmin evaluated before API routes)

  // 12a. Admin Safe Disconnect Endpoint (Phase 5.3)
  if (req.method === 'POST' && pathname === '/api/admin/players/disconnect') {
    if (!isAuthorizedAdmin) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Acesso restrito à administração autorizada.' }));
      return;
    }
    try {
      const body = await parseJsonBody(req);
      const accountId = body.accountId;
      if (!accountId) {
        sendJson(res, 400, { ok: false, error: 'Identificador do jogador (accountId) é obrigatório.' });
        return;
      }
      const adminInfo = { ip: effectiveIp, username: req.headers['x-admin-user'] || 'Admin Local' };
      const result = await sessionManager.adminSafeDisconnect(accountId, adminInfo);
      sendJson(res, result.ok ? 200 : 400, result);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return;
  }

  // 12b. Admin Shutdown Stage 1: Lock Admissions Endpoint
  if (req.method === 'POST' && pathname === '/api/admin/shutdown/lock-admissions') {
    if (!isAuthorizedAdmin) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Acesso restrito à administração autorizada.' }));
      return;
    }
    admissionsLocked = true;
    logger.logEvent('SHUTDOWN_ADMISSIONS_LOCKED', { status: 'LOCKED', reason: 'GRACEFUL_SHUTDOWN_STAGE_1' });
    sendJson(res, 200, { ok: true, admissionsLocked: true, message: 'Admissões e reservas de fila bloqueadas com sucesso.' });
    return;
  }

  // 12c. Admin Shutdown Stage 2: Safe Disconnect All Endpoint
  if (req.method === 'POST' && pathname === '/api/admin/players/disconnect-all') {
    if (!isAuthorizedAdmin) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Acesso restrito à administração autorizada.' }));
      return;
    }
    try {
      admissionsLocked = true;
      const adminInfo = { ip: effectiveIp, username: req.headers['x-admin-user'] || 'Admin Local' };
      const result = await sessionManager.adminSafeDisconnectAll(adminInfo);
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return;
  }

  // 12b. Admin Waiting Queue Manual Connect Endpoint (Phase 5.2)
  if (req.method === 'POST' && pathname === '/api/admin/queue/connect') {
    if (!isAuthorizedAdmin) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Acesso restrito à administração autorizada.' }));
      return;
    }
    try {
      const body = await parseJsonBody(req);
      const ticketId = body.ticketId;
      if (!ticketId) {
        sendJson(res, 400, { ok: false, error: 'Identificador do ticket na fila é obrigatório.' });
        return;
      }
      const adminInfo = { ip: effectiveIp, username: req.headers['x-admin-user'] || 'Admin Local' };
      const result = sessionManager.adminManualConnect(ticketId, adminInfo);
      sendJson(res, result.ok ? 200 : 400, result);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return;
  }

  if (req.method === 'GET' && pathname === '/api/admin/metrics') {
    if (!isAuthorizedAdmin && securityShield.adminAccessLanOnly) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Forbidden: Admin metrics restricted to LAN/localhost or authorized token.' }));
      return;
    }

    try {
      const clientPath = configManager.get('AION_CLIENT_PATH', '');
      const clientProfile = clientPath ? ClientProfileDetector.detect(clientPath) : null;
      const activeSessions = sessionManager.getActiveSessionsCount();
      const detailedSessions = sessionManager.getAllActiveSessionsDetailed();
      const detailedQueue = sessionManager.getQueueDetailed();
      const queueCount = sessionManager.getQueueCount();

      // Collect application process tree consumption exclusively
      const memUsage = process.memoryUsage();
      const realCpuPercent = getProcessCpuPercent();
      const uptimeSec = Math.round(process.uptime());
      const lanIp = getLanIpAddress();
      const lanDomain = process.env.LAN_CUSTOM_DOMAIN || 'lostacademygroup.com';
      const cfDomain = process.env.CLOUDFLARE_CUSTOM_DOMAIN || 'lostacademygroup-ext.com';
      const netTelemetry = getNetworkTelemetry();

      sendJson(res, 200, {
        ok: true,
        serverState: currentServerState,
        admissionsLocked,
        product: 'AION WEB PORT',
        engine: 'AION WEB ENGINE',
        executionMode: 'BROWSER_WASM_WEBGPU',
        clientPath,
        clientProfile,
        activeSessions,
        maxPlayers: sessionManager.maxPlayers,
        maxSessionsPerDevice: sessionManager.maxSessionsPerDevice,
        availableSlots: sessionManager.getAvailableSlotsCount(),
        queueCount,
        detailedSessions,
        detailedQueue,
        activePort: PORT,
        configuredPort: parseInt(process.env.PORT || '3000', 10),
        isAutoHunted: PORT !== parseInt(process.env.PORT || '3000', 10),
        lanIp,
        lanUrl: `http://${lanIp}:${PORT}`,
        lanHostname: lanDomain,
        lanAddress: `http://${lanDomain}`,
        cloudflareHostname: cfDomain,
        cloudflareAddress: `https://${cfDomain}`,
        networkRxKbps: netTelemetry.networkRxKbps,
        networkTxKbps: netTelemetry.networkTxKbps,
        networkTotalKbps: netTelemetry.networkTotalKbps,
        networkRxBytesTotal: netTelemetry.networkRxBytesTotal,
        networkTxBytesTotal: netTelemetry.networkTxBytesTotal,
        uptimeSeconds: uptimeSec,
        memory: memUsage,
        processTree: {
          nodePid: process.pid,
          cpuPercent: realCpuPercent,
          ramBytes: memUsage.rss
        },
        timestamp: Date.now()
      });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return;
  }

  // 13. Admin Logs Endpoint (Requirement 6)
  if (req.method === 'GET' && pathname === '/api/admin/logs') {
    if (!isAuthorizedAdmin && securityShield.adminAccessLanOnly) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Acesso restrito à administração autorizada.' }));
      return;
    }
    sendJson(res, 200, logger.getRecentLogs(100));
    return;
  }

  // 14. Admin Settings Query & Hot Reload Mutation (Requirement 15)
  if (pathname === '/api/admin/settings') {
    if (!isAuthorizedAdmin && securityShield.adminAccessLanOnly) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Acesso restrito à administração autorizada.' }));
      return;
    }

    if (req.method === 'GET') {
      sendJson(res, 200, {
        ok: true,
        settings: {
          MAX_PLAYERS: sessionManager.maxPlayers,
          MAX_SESSIONS_PER_DEVICE: sessionManager.maxSessionsPerDevice,
          AION_SESSION_LEASE_MS: sessionManager.leaseDurationMs,
          GEOIP_ENABLED: String(geoIPService.enabled),
          GEOIP_ALLOWED_COUNTRIES: Array.from(geoIPService.allowedCountries).join(','),
          GEOIP_BLOCKED_COUNTRIES: Array.from(geoIPService.blockedCountries).join(','),
          GEOIP_ALLOW_UNKNOWN_COUNTRY: String(geoIPService.allowUnknownCountry),
          EXTERNAL_ACCESS_ENABLED: String(geoIPService.externalAccessEnabled),
          TRUSTED_PROXY_COUNT: geoIPService.trustedProxyCidrs.length,
          IP_WHITELIST_COUNT: geoIPService.ipAllowlist.length,
          IP_BLACKLIST_COUNT: geoIPService.ipBlacklist.length,
          SECURITY_ENABLED: String(securityShield.securityEnabled),
          BRUTE_FORCE_ENABLED: String(securityShield.bruteForceEnabled),
          FLOOD_PROTECTION_ENABLED: String(securityShield.floodProtectionEnabled),
          ADMIN_ACCESS_LAN_ONLY: String(securityShield.adminAccessLanOnly),
          MAX_REQUESTS_PER_MINUTE: securityShield.maxRequestsPerMinute,
          WEBSOCKET_RATE_LIMIT: securityShield.wsRateLimit,
          MAX_CONNECTIONS_PER_IP: securityShield.maxConnectionsPerIp,
          BLOCK_DURATION: Math.round(securityShield.blockDurationMs / 1000),
          PORT: PORT,
          AION_CLIENT_PATH: configManager.get('AION_CLIENT_PATH', ''),
          AION_SERVER_IP: configManager.get('AION_SERVER_IP', '127.0.0.1'),
          AION_LOGIN_PORT: configManager.get('AION_LOGIN_PORT', '2106'),
          AION_GAME_PORT: configManager.get('AION_GAME_PORT', '7778'),
          LAN_CUSTOM_DOMAIN: configManager.get('LAN_CUSTOM_DOMAIN', 'lostacademygroup.com'),
          CLOUDFLARE_CUSTOM_DOMAIN: configManager.get('CLOUDFLARE_CUSTOM_DOMAIN', 'lostacademygroup-ext.com'),
          ALLOWED_HOSTS: configManager.get('ALLOWED_HOSTS', ''),
          ADMIN_TOKEN: configManager.get('ADMIN_TOKEN', ''),
          AION_TARGET_FPS: configManager.get('AION_TARGET_FPS', '120'),
          AION_DEFAULT_BACKEND: configManager.get('AION_DEFAULT_BACKEND', 'AUTO'),
          AION_DEFAULT_QUALITY: configManager.get('AION_DEFAULT_QUALITY', 'HIGH'),
          AION_RECONNECT_GRACE_MS: configManager.get('AION_RECONNECT_GRACE_MS', '30000'),
          RENDER_SCALE: configManager.get('RENDER_SCALE', '1.0'),
          GRAPHICS_QUALITY_PRESET: configManager.get('GRAPHICS_QUALITY_PRESET', 'high'),
          SYSTEM_MEMORY_LIMIT_GB: configManager.get('SYSTEM_MEMORY_LIMIT_GB', '10'),
          AFK_IDLE_ENABLED: configManager.get('AFK_IDLE_ENABLED', 'true'),
          AFK_DISCONNECT_ENABLED: configManager.get('AFK_DISCONNECT_ENABLED', 'false'),
          AFK_IDLE_TIMEOUT: configManager.get('AFK_IDLE_TIMEOUT', '30'),
          AFK_IDLE_OVERLAY_OPACITY: configManager.get('AFK_IDLE_OVERLAY_OPACITY', '0.80')
        }
      });
      return;
    }

    if (req.method === 'POST') {
      try {
        const body = await parseJsonBody(req);
        // Persist back to .env
        let envContent = '';
        if (fs.existsSync(ENV_PATH)) {
          envContent = fs.readFileSync(ENV_PATH, 'utf-8');
        }
        for (const [rawKey, rawVal] of Object.entries(body)) {
          const k = String(rawKey || '').trim();
          if (!/^[A-Z0-9_]+$/i.test(k)) continue;
          const v = String(rawVal ?? '').replace(/[\r\n]/g, '');
          const regex = new RegExp(`^${k}=.*$`, 'm');
          if (regex.test(envContent)) {
            envContent = envContent.replace(regex, () => `${k}=${v}`);
          } else {
            envContent += `\n${k}=${v}`;
          }
          process.env[k] = v;
        }
        fs.writeFileSync(ENV_PATH, envContent.trim() + '\n', 'utf-8');

        // Apply Hot Reload immediately across all modules
        loadEnv();
        configManager.reload();
        geoIPService.reload();
        securityShield.reload();
        sessionManager.reloadConfig();

        sendJson(res, 200, { ok: true, message: 'Settings successfully saved and Hot Reload applied.' });
      } catch (err) {
        sendJson(res, 500, { ok: false, error: err.message });
      }
      return;
    }
  }

  // 15. Admin Server Start / Stop / Zero-Downtime Restart
  if (req.method === 'POST' && pathname === '/api/admin/start') {
    if (!isAuthorizedAdmin) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Acesso restrito à administração autorizada.' }));
      return;
    }
    setServerState(ServerState.STARTING_WEB_SERVER, 'Admin Trigger');
    setServerState(ServerState.VALIDATING_NETWORK, 'Validating ports and firewall');
    setServerState(ServerState.READY, 'Web server & BYOC VFS gateway ready');
    sendJson(res, 200, { ok: true, state: ServerState.READY });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/admin/stop') {
    if (!isAuthorizedAdmin) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Acesso restrito à administração autorizada.' }));
      return;
    }
    setServerState(ServerState.STOPPING, 'Admin Trigger');
    setServerState(ServerState.STOPPED, 'Web gateway marked stopped');
    sendJson(res, 200, { ok: true, state: ServerState.STOPPED });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/admin/restart') {
    if (!isAuthorizedAdmin) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Acesso restrito à administração autorizada.' }));
      return;
    }
    // Zero-Downtime Hot Restart
    setServerState(ServerState.RESTARTING, 'Safe Hot Restart');
    try {
      loadEnv();
      configManager.reload();
      geoIPService.reload();
      securityShield.reload();
      sessionManager.reloadConfig();
      setServerState(ServerState.READY, 'Hot restart successful');
      sendJson(res, 200, { ok: true, message: 'Zero-downtime hot restart completed successfully.' });
    } catch (err) {
      setServerState(ServerState.READY, `Rollback active: ${err.message}`);
      sendJson(res, 500, { ok: false, error: err.message, rolledBack: true });
    }
    return;
  }

  // --- STATIC FILE, ADMIN DASHBOARD & ASSET SERVING ---
  if (req.method === 'GET' && (pathname === '/favicon.ico' || pathname === '/favicon.png')) {
    const favPath = path.join(PUBLIC_DIR, 'favicon.ico');
    if (fs.existsSync(favPath)) {
      const stat = fs.statSync(favPath);
      res.writeHead(200, {
        'Content-Type': 'image/x-icon',
        'Content-Length': stat.size,
        'Cache-Control': 'public, max-age=86400',
        'Access-Control-Allow-Origin': '*'
      });
      fs.createReadStream(favPath).pipe(res);
      return;
    }
  }

  // Map /admin route to administrative dashboard
  let reqPath = pathname;
  if (reqPath === '/admin' || reqPath === '/admin/') {
    reqPath = '/admin/index.html';
  }

  let filePath = path.join(PUBLIC_DIR, reqPath === '/' ? 'index.html' : reqPath);

  // Directory traversal prevention
  const normalizedPublicRoot = path.resolve(PUBLIC_DIR);
  let resolvedFile = path.resolve(filePath);
  if (resolvedFile !== normalizedPublicRoot && !resolvedFile.startsWith(normalizedPublicRoot + path.sep)) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  // Dev/source mode fallback: serve compiled WASM artifacts from Compilação Final/frontend/wasm
  if (!fs.existsSync(resolvedFile) && reqPath.startsWith('/wasm/') && path.basename(ROOT_DIR) === 'Código Fonte - Aion Web Port') {
    const wasmRel = reqPath.replace(/^\/wasm\//, '');
    const normalizedWasmFallback = path.resolve(WASM_FALLBACK_DIR);
    const wasmCandidate = path.resolve(normalizedWasmFallback, wasmRel);
    if (wasmCandidate.startsWith(normalizedWasmFallback + path.sep) && fs.existsSync(wasmCandidate)) {
      resolvedFile = wasmCandidate;
    }
  }

  filePath = resolvedFile;

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const acceptEncoding = req.headers['accept-encoding'] || '';
    const shouldGzip = /\b(gzip)\b/.test(acceptEncoding) && ['.html', '.css', '.js', '.json', '.bin', '.dds'].includes(ext);

    const headers = {
      'Content-Type': contentType,
      'Cache-Control': ['.html', '.js', '.css', '.wasm', '.wgsl', '.json'].includes(ext)
        ? 'no-cache'
        : 'public, max-age=3600',
      'ETag': `"${stats.size.toString(16)}-${stats.mtimeMs.toString(16)}"`,
      'Last-Modified': stats.mtime.toUTCString()
    };

    if (req.headers['if-none-match'] === headers['ETag']) {
      res.writeHead(304, headers);
      res.end();
      return;
    }

    if (shouldGzip) {
      headers['Content-Encoding'] = 'gzip';
      res.writeHead(200, headers);
      const rawStream = fs.createReadStream(filePath);
      const gzip = zlib.createGzip({ level: 6 });
      rawStream.pipe(gzip).pipe(res);
      rawStream.on('error', () => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
    } else {
      headers['Content-Length'] = stats.size;
      res.writeHead(200, headers);
      const stream = fs.createReadStream(filePath);
      stream.on('error', (streamErr) => {
        console.warn('[AION WEB RUNTIME] Stream error:', streamErr.message);
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('500 Internal Error');
        }
      });
      res.on('error', () => stream.destroy());
      stream.pipe(res);
    }
  });
});

server.on('error', (err) => {
  console.error('[AION WEB RUNTIME] HTTP server error:', err.message);
});

server.requestTimeout = securityShield.requestTimeoutMs || 15000;
server.headersTimeout = Math.max(16000, (securityShield.requestTimeoutMs || 15000) + 1000);
server.timeout = securityShield.connectionTimeoutMs || 30000;
server.keepAliveTimeout = 5000;

server.on('connection', (socket) => {
  activeNetSockets.add(socket);
  socket._aionPrevRx = Number(socket.bytesRead || 0);
  socket._aionPrevTx = Number(socket.bytesWritten || 0);

  let remoteIp = socket.remoteAddress || '127.0.0.1';
  if (remoteIp.startsWith('::ffff:')) remoteIp = remoteIp.substring(7);
  if (remoteIp === '::1') remoteIp = '127.0.0.1';

  let trackedShield = false;
  if (!securityShield.isLoopbackOrLan(remoteIp)) {
    if (!securityShield.trackConnectionOpen(remoteIp)) {
      activeNetSockets.delete(socket);
      socket.destroy();
      return;
    }
    trackedShield = true;
  }

  socket.on('close', () => {
    const curRx = Number(socket.bytesRead || 0);
    const curTx = Number(socket.bytesWritten || 0);
    if (curRx > socket._aionPrevRx) netRxBytesTotal += (curRx - socket._aionPrevRx);
    if (curTx > socket._aionPrevTx) netTxBytesTotal += (curTx - socket._aionPrevTx);
    socket._aionPrevRx = curRx;
    socket._aionPrevTx = curTx;
    activeNetSockets.delete(socket);
    if (trackedShield) {
      securityShield.trackConnectionClose(remoteIp);
    }
  });
});

process.on('uncaughtException', (err) => {
  console.error('[AION WEB RUNTIME] Uncaught Exception:', err?.message || err);
});

process.on('unhandledRejection', (reason) => {
  console.error('[AION WEB RUNTIME] Unhandled Rejection:', reason?.message || reason);
});

const gracefulShutdown = () => {
  try {
    sessionManager.dispose();
    securityShield.dispose();
    if (aionTcpProxy) {
      aionTcpProxy.closeAll();
    }
    server.close();
  } catch {}
  process.exit(0);
};

process.on('SIGINT', gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);

// Attach AION Binary Protocol Proxy (/ws/aion)
export const aionTcpProxy = new AionWsTcpProxy();
server.on('upgrade', (request, socket, head) => {
  try {
    const pathname = new URL(request.url || '/', 'http://localhost').pathname;
    if (pathname === '/ws/aion') {
      aionTcpProxy.wss.handleUpgrade(request, socket, head, (ws) => {
        aionTcpProxy.wss.emit('connection', ws, request);
      });
      return;
    }
  } catch {}
  socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
  socket.destroy();
});

export function getLanIpAddress() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return '127.0.0.1';
}

export function startMdnsResponder(httpPort) {
  const lanIp = getLanIpAddress();
  const rawLanDomain = (configManager.get('LAN_CUSTOM_DOMAIN', 'lostacademygroup.com') || 'lostacademygroup.com').trim().toLowerCase();
  const baseLabel = rawLanDomain.split('.')[0] || 'lostacademygroup';
  const candidates = Array.from(new Set(['lostacademygroup', baseLabel].filter(Boolean)));
  try {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    socket.on('error', () => {
      // OS mDNS service or another socket is already managing 5353
    });
    socket.on('message', (msg, rinfo) => {
      try {
        const queryStr = msg.toString('latin1').toLowerCase();
        const matchedLabel = candidates.find(lbl => queryStr.includes(lbl));
        if (matchedLabel) {
          const txId = msg.subarray(0, 2);
          const flags = Buffer.from([0x84, 0x00]);
          const qdCount = Buffer.from([0x00, 0x00]);
          const anCount = Buffer.from([0x00, 0x01]);
          const nsCount = Buffer.from([0x00, 0x00]);
          const arCount = Buffer.from([0x00, 0x00]);

          const labels = [matchedLabel, 'local'];
          const nameBuf = [];
          for (const l of labels) {
            nameBuf.push(l.length);
            for (let i = 0; i < l.length; i++) nameBuf.push(l.charCodeAt(i));
          }
          nameBuf.push(0);

          const typeClassTtl = Buffer.from([
            0x00, 0x01, // Type A
            0x80, 0x01, // Class IN
            0x00, 0x00, 0x00, 0x78, // TTL 120s
            0x00, 0x04  // 4 bytes IP
          ]);

          const ipParts = lanIp.split('.').map(p => parseInt(p, 10));
          const ipBuf = Buffer.from(ipParts);

          const response = Buffer.concat([
            txId, flags, qdCount, anCount, nsCount, arCount,
            Buffer.from(nameBuf), typeClassTtl, ipBuf
          ]);

          socket.send(response, 0, response.length, rinfo.port, rinfo.address);
        }
      } catch {}
    });

    socket.bind(5353, () => {
      try {
        const mdnsGroup = ['224', '0', '0', '251'].join('.');
        socket.addMembership(mdnsGroup);
      } catch {}
      console.log(`[mDNS] Responder active for ${baseLabel}.local -> ${lanIp}`);
    });
    if (socket.unref) socket.unref();
    return socket;
  } catch {
    return null;
  }
}

export async function startServerWithAutoPort(startPort = 3000, maxAttempts = 50) {
  let candidatePort = startPort;
  while (candidatePort < startPort + maxAttempts) {
    try {
      await new Promise((resolve, reject) => {
        const onError = (err) => {
          server.removeListener('listening', onListening);
          reject(err);
        };
        const onListening = () => {
          server.removeListener('error', onError);
          resolve();
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(candidatePort, '0.0.0.0');
      });

      PORT = candidatePort;
      process.env.ACTIVE_PORT = String(candidatePort);
      const isAutoHunted = candidatePort !== startPort;
      if (isAutoHunted) {
        console.log(`[PORT_AUTO_HUNT] Configured port ${startPort} in use. Automatically bound to available port ${PORT}.`);
      }
      const lanHost = configManager.get('LAN_CUSTOM_DOMAIN', 'lostacademygroup.com');
      const cfHost = configManager.get('CLOUDFLARE_CUSTOM_DOMAIN', 'lostacademygroup-ext.com');
      console.log(`[AION WEB PORT] Server listening on http://localhost:${PORT}`);
      console.log(`[AION WEB PORT] LAN Hostname: http://${lanHost}`);
      console.log(`[AION WEB PORT] Cloudflare External: https://${cfHost}`);
      console.log(`[AION WEB PORT] Strict Single-Session Policy ACTIVE.`);
      console.log(`[AION WEB PORT] AION WEB ENGINE Binary Proxy at ws://localhost:${PORT}/ws/aion`);
      startMdnsResponder(candidatePort);
      return candidatePort;
    } catch (err) {
      if (err.code === 'EADDRINUSE') {
        console.log(`[PORT_AUTO_HUNT] Port ${candidatePort} occupied, testing next available port...`);
        candidatePort++;
      } else {
        throw err;
      }
    }
  }
  throw new Error(`Could not find an available port in range ${startPort}-${startPort + maxAttempts}`);
}

const isMain = process.argv[1] && (
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1]) ||
  process.argv[1].endsWith('server.js')
);

if (isMain && process.env.NODE_ENV !== 'test') {
  (async () => {
    if (gitHubUpdater.getConfig().installOnStartup && gitHubUpdater.hasStagedUpdate()) {
      try {
        console.log('[AION WEB RUNTIME] Pending update discovered in staging. Applying...');
        await gitHubUpdater.applyUpdate(0);
      } catch (upErr) {
        console.error('[AION WEB RUNTIME] Failed to apply staged update on startup:', upErr.message);
      }
    }
    return startServerWithAutoPort(PORT);
  })().catch(err => {
    console.error('[AION WEB RUNTIME] Startup failure:', err.message);
  });
}

export default server;
