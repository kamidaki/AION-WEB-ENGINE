// backend/server.js
// AION WEB PORT — Modular HTTP/WebSocket Gateway Orchestrator
// Composes runtime state, security middleware, domain REST routers, static serving, and /ws/aion proxy.

import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SessionManager } from './SessionManager.js';
import { AionWsTcpProxy } from './AionWsTcpProxy.js';
import { geoIPService } from './GeoIPService.js';
import { securityShield } from './SecurityShield.js';
import { logger } from './Logger.js';
import { appDataManager } from './AppDataManager.js';
import configManager from './ConfigManager.js';
import { gitHubUpdater } from './GitHubUpdater.js';
import { clientVfsService } from './ClientVfsService.js';

import {
  ServerState,
  isAdmissionsLocked,
  setAdmissionsLocked,
  getServerState,
  setServerState,
  resolveEnvPath,
  loadEnvFile,
  setupEnvHotReload
} from './runtime/ServerState.js';
import {
  getProcessCpuPercent,
  getNetworkTelemetry,
  attachSocketTelemetry
} from './runtime/TelemetryCollector.js';
import {
  getLanIpAddress,
  startMdnsResponder,
  bindServerWithAutoPort
} from './runtime/NetworkBootstrap.js';
import { applyRequestSecurity } from './http/SecurityMiddleware.js';
import { MEMORY_CACHE, primeAssetsIntoMemory, serveStaticAsset } from './http/StaticFileServer.js';
import { handleAuthSessionRoutes } from './routes/AuthSessionRoutes.js';
import { handleSetupConfigRoutes } from './routes/SetupConfigRoutes.js';
import { handleUpdateRoutes } from './routes/UpdateRoutes.js';
import { handleVfsByocRoutes } from './routes/VfsByocRoutes.js';
import { handleAdminRoutes } from './routes/AdminRoutes.js';

export {
  ServerState,
  isAdmissionsLocked,
  setAdmissionsLocked,
  getServerState,
  setServerState,
  getProcessCpuPercent,
  getNetworkTelemetry,
  MEMORY_CACHE,
  getLanIpAddress,
  startMdnsResponder
};

// Initialize AppData structure and safe startup cleanup
appDataManager.cleanupOnStartup();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.dirname(__dirname);
const REPO_ROOT = (path.basename(ROOT_DIR) === 'Código Fonte - Aion Web Port' || path.basename(ROOT_DIR) === 'Compilação Final')
  ? path.dirname(ROOT_DIR)
  : ROOT_DIR;
const PUBLIC_DIR = path.join(ROOT_DIR, 'frontend');
const WASM_FALLBACK_DIR = path.join(REPO_ROOT, 'Compilação Final', 'frontend', 'wasm');
const ENV_PATH = resolveEnvPath(ROOT_DIR, REPO_ROOT);

loadEnvFile(ENV_PATH);
let PORT = parseInt(process.env.PORT || '3000', 10);

export const sessionManager = new SessionManager();

setupEnvHotReload({
  envPath: ENV_PATH,
  configManager,
  geoIPService,
  securityShield,
  sessionManager
});

primeAssetsIntoMemory(PUBLIC_DIR);

const ROUTE_HANDLERS = [
  handleAuthSessionRoutes,
  handleSetupConfigRoutes,
  handleUpdateRoutes,
  handleVfsByocRoutes,
  handleAdminRoutes
];

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = parsedUrl.pathname;

  const sec = applyRequestSecurity(req, res, parsedUrl, {
    geoIPService,
    securityShield,
    sessionManager,
    configManager,
    logger
  });
  if (sec.handled) return;

  const ctx = {
    pathname,
    parsedUrl,
    effectiveIp: sec.effectiveIp,
    geoResult: sec.geoResult,
    isLocalAdmin: sec.isLocalAdmin,
    isAuthorizedAdmin: sec.isAuthorizedAdmin,
    envPath: ENV_PATH,
    sessionManager,
    configManager,
    geoIPService,
    securityShield,
    appDataManager,
    gitHubUpdater,
    clientVfsService,
    logger,
    getActivePort: () => PORT
  };

  for (const routeHandler of ROUTE_HANDLERS) {
    if (await routeHandler(req, res, ctx)) {
      return;
    }
  }

  serveStaticAsset(req, res, pathname, {
    rootDir: ROOT_DIR,
    publicDir: PUBLIC_DIR,
    wasmFallbackDir: WASM_FALLBACK_DIR
  });
});

server.on('error', (err) => {
  console.error('[AION WEB RUNTIME] HTTP server error:', err.message);
});

server.requestTimeout = securityShield.requestTimeoutMs || 15000;
server.headersTimeout = Math.max(16000, (securityShield.requestTimeoutMs || 15000) + 1000);
server.timeout = securityShield.connectionTimeoutMs || 30000;
server.keepAliveTimeout = 5000;

attachSocketTelemetry(server, securityShield);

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
      if (!securityShield.validateHostHeader(request)) {
        socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      const effectiveIp = geoIPService.getEffectiveIp(request);
      const geoResult = geoIPService.evaluate(request);
      if (!geoResult.allowed || securityShield.isIpBlocked(effectiveIp)) {
        logger.logEvent('SECURITY_BLOCKED', {
          ip: effectiveIp,
          country: geoResult.country,
          reason: geoResult.allowed ? 'IP_TEMP_BLOCKED' : geoResult.reason,
          path: pathname
        });
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      const maxWsPerIp = Math.max(4, Number(process.env.AION_MAX_WS_PER_IP) || 16);
      if (!globalThis.__aionWsCountByIp) globalThis.__aionWsCountByIp = new Map();
      const curIpWs = globalThis.__aionWsCountByIp.get(effectiveIp) || 0;
      if (curIpWs >= maxWsPerIp) {
        logger.logEvent('SECURITY_BLOCKED', { ip: effectiveIp, country: geoResult.country, reason: 'WS_IP_CONN_LIMIT', path: pathname });
        socket.write('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      globalThis.__aionWsCountByIp.set(effectiveIp, curIpWs + 1);
      let ipSlotReleased = false;
      const decIp = () => {
        if (ipSlotReleased) return;
        ipSlotReleased = true;
        const next = (globalThis.__aionWsCountByIp.get(effectiveIp) || 1) - 1;
        if (next <= 0) globalThis.__aionWsCountByIp.delete(effectiveIp);
        else globalThis.__aionWsCountByIp.set(effectiveIp, next);
      };
      socket.once('close', decIp);
      try {
        aionTcpProxy.wss.handleUpgrade(request, socket, head, (ws) => {
          ws.once('close', decIp);
          aionTcpProxy.wss.emit('connection', ws, request);
        });
      } catch (err) {
        decIp();
        throw err;
      }
      return;
    }
  } catch {}
  socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
  socket.destroy();
});

export async function startServerWithAutoPort(startPort = 3000, maxAttempts = 50) {
  return bindServerWithAutoPort(server, startPort, maxAttempts, (boundPort) => {
    PORT = boundPort;
  });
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
