// backend/routes/AdminRoutes.js
// Administrative monitoring, telemetry metrics, logs, safe player disconnect, hot-reload settings & lifecycle control.

import fs from 'node:fs';
import { sendJson, parseJsonBody } from '../http/HttpHelpers.js';
import { rejectUnauthorizedAdmin } from '../http/SecurityMiddleware.js';
import {
  ServerState,
  getServerState,
  setServerState,
  isAdmissionsLocked,
  setAdmissionsLocked,
  reloadAllSubsystems
} from '../runtime/ServerState.js';
import { getProcessCpuPercent, getNetworkTelemetry } from '../runtime/TelemetryCollector.js';
import { getLanIpAddress } from '../runtime/NetworkBootstrap.js';
import ClientProfileDetector from '../ClientProfileDetector.js';

const ALLOWED_MUTABLE_SETTINGS = new Set([
  'PORT',
  'AUTO_START_APPLICATION',
  'AUTO_START_WEB_SERVER',
  'MAX_PLAYERS',
  'MAX_SESSIONS_PER_DEVICE',
  'AION_SESSION_LEASE_MS',
  'SESSION_LEASE_MS',
  'AION_RECONNECT_GRACE_MS',
  'GEOIP_ENABLED',
  'GEOIP_ALLOWED_COUNTRIES',
  'GEOIP_BLOCKED_COUNTRIES',
  'GEOIP_ALLOW_UNKNOWN_COUNTRY',
  'IP_ALLOWLIST',
  'IP_BLACKLIST',
  'IP_RANGE_ALLOWLIST',
  'IP_RANGE_BLACKLIST',
  'EXTERNAL_ACCESS_ENABLED',
  'SECURITY_ENABLED',
  'BRUTE_FORCE_ENABLED',
  'RATE_LIMIT_ENABLED',
  'FLOOD_PROTECTION_ENABLED',
  'WEBSOCKET_RATE_LIMIT',
  'MAX_CONNECTIONS_PER_IP',
  'MAX_REQUESTS_PER_MINUTE',
  'MAX_REQUEST_BODY_SIZE',
  'REQUEST_TIMEOUT',
  'CONNECTION_TIMEOUT',
  'BLOCK_DURATION',
  'TRUSTED_PROXY_CIDRS',
  'ADMIN_ACCESS_LAN_ONLY',
  'AION_CLIENT_PATH',
  'HOST_VFS_AUTHORITATIVE',
  'AION_CLIENT_PROFILE',
  'AION_LOGIN_HOST',
  'AION_LOGIN_PORT',
  'AION_GAME_HOST',
  'AION_GAME_PORT',
  'AION_CHAT_HOST',
  'AION_CHAT_PORT',
  'AION_SERVER_IP',
  'AION_FORCE_GAME_PORT',
  'AION_LANG_PARAM',
  'AION_CC_PARAM',
  'AION_TARGET_FPS',
  'TARGET_FPS',
  'AION_DEFAULT_BACKEND',
  'AION_DEFAULT_QUALITY',
  'RENDER_SCALE',
  'GRAPHICS_QUALITY_PRESET',
  'SYSTEM_MEMORY_LIMIT_GB',
  'SYSTEM_CPU_CAP_PERCENT',
  'SYSTEM_CPU_AFFINITY_MASK',
  'AUTO_UPDATE_ENABLED',
  'UPDATE_GITHUB_OWNER',
  'UPDATE_GITHUB_REPOSITORY',
  'UPDATE_GITHUB_CHANNEL',
  'UPDATE_CHECK_INTERVAL',
  'UPDATE_REQUIRED',
  'UPDATE_DOWNLOAD_RATE_LIMIT',
  'UPDATE_MAX_DOWNLOAD_SIZE',
  'UPDATE_TIMEOUT',
  'UPDATE_RETRY_COUNT',
  'UPDATE_INSTALL_ON_STARTUP',
  'UPDATE_VERIFY_SIGNATURE',
  'UPDATE_BACKUP_ENABLED',
  'AFK_IDLE_ENABLED',
  'AFK_DISCONNECT_ENABLED',
  'AFK_IDLE_TIMEOUT',
  'AFK_IDLE_OVERLAY_OPACITY',
  'AFK_IDLE_RESUME_TRANSITION',
  'LAN_CUSTOM_DOMAIN',
  'CLOUDFLARE_CUSTOM_DOMAIN',
  'ALLOWED_HOSTS'
]);

const NO_CORS = { allowCors: false };

export async function handleAdminRoutes(req, res, ctx) {
  const {
    pathname,
    effectiveIp,
    isAuthorizedAdmin,
    envPath,
    sessionManager,
    configManager,
    geoIPService,
    securityShield,
    logger,
    getActivePort
  } = ctx;

  if (!pathname.startsWith('/api/admin/')) return false;

  const maxBodyBytes = securityShield.maxRequestBodySize || 1048576;

  // Admin Safe Disconnect
  if (req.method === 'POST' && pathname === '/api/admin/players/disconnect') {
    if (!isAuthorizedAdmin) {
      rejectUnauthorizedAdmin(res);
      return true;
    }
    try {
      const body = await parseJsonBody(req, maxBodyBytes);
      const accountId = body.accountId;
      if (!accountId) {
        sendJson(res, 400, { ok: false, error: 'Identificador do jogador (accountId) é obrigatório.' });
        return true;
      }
      const adminInfo = { ip: effectiveIp, username: req.headers['x-admin-user'] || 'Admin Local' };
      const result = await sessionManager.adminSafeDisconnect(accountId, adminInfo);
      sendJson(res, result.ok ? 200 : 400, result);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return true;
  }

  // Admin Shutdown Stage 1: Lock Admissions
  if (req.method === 'POST' && pathname === '/api/admin/shutdown/lock-admissions') {
    if (!isAuthorizedAdmin) {
      rejectUnauthorizedAdmin(res);
      return true;
    }
    setAdmissionsLocked(true);
    logger.logEvent('SHUTDOWN_ADMISSIONS_LOCKED', { status: 'LOCKED', reason: 'GRACEFUL_SHUTDOWN_STAGE_1' });
    sendJson(res, 200, { ok: true, admissionsLocked: true, message: 'Admissões e reservas de fila bloqueadas com sucesso.' });
    return true;
  }

  // Admin Shutdown Stage 2: Safe Disconnect All
  if (req.method === 'POST' && pathname === '/api/admin/players/disconnect-all') {
    if (!isAuthorizedAdmin) {
      rejectUnauthorizedAdmin(res);
      return true;
    }
    try {
      setAdmissionsLocked(true);
      const adminInfo = { ip: effectiveIp, username: req.headers['x-admin-user'] || 'Admin Local' };
      const result = await sessionManager.adminSafeDisconnectAll(adminInfo);
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return true;
  }

  // Admin Waiting Queue Manual Connect
  if (req.method === 'POST' && pathname === '/api/admin/queue/connect') {
    if (!isAuthorizedAdmin) {
      rejectUnauthorizedAdmin(res);
      return true;
    }
    try {
      const body = await parseJsonBody(req, maxBodyBytes);
      const ticketId = body.ticketId;
      if (!ticketId) {
        sendJson(res, 400, { ok: false, error: 'Identificador do ticket na fila é obrigatório.' });
        return true;
      }
      const adminInfo = { ip: effectiveIp, username: req.headers['x-admin-user'] || 'Admin Local' };
      const result = sessionManager.adminManualConnect(ticketId, adminInfo);
      sendJson(res, result.ok ? 200 : 400, result);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return true;
  }

  // Admin Telemetry Metrics
  if (req.method === 'GET' && pathname === '/api/admin/metrics') {
    if (!isAuthorizedAdmin) {
      rejectUnauthorizedAdmin(res, 'Forbidden: Admin metrics restricted to LAN/localhost or authorized token.');
      return true;
    }
    try {
      const activePort = getActivePort();
      const clientPath = configManager.get('AION_CLIENT_PATH', '');
      const clientProfile = clientPath ? ClientProfileDetector.detect(clientPath) : null;
      const activeSessions = sessionManager.getActiveSessionsCount();
      const detailedSessions = sessionManager.getAllActiveSessionsDetailed();
      const detailedQueue = sessionManager.getQueueDetailed();
      const queueCount = sessionManager.getQueueCount();

      const memUsage = process.memoryUsage();
      const realCpuPercent = getProcessCpuPercent();
      const uptimeSec = Math.round(process.uptime());
      const lanIp = getLanIpAddress();
      const lanDomain = process.env.LAN_CUSTOM_DOMAIN || 'lostacademygroup.com';
      const cfDomain = process.env.CLOUDFLARE_CUSTOM_DOMAIN || 'lostacademygroup-ext.com';
      const netTelemetry = getNetworkTelemetry();

      sendJson(res, 200, {
        ok: true,
        serverState: getServerState(),
        admissionsLocked: isAdmissionsLocked(),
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
        activePort,
        configuredPort: parseInt(process.env.PORT || '3000', 10),
        isAutoHunted: activePort !== parseInt(process.env.PORT || '3000', 10),
        lanIp,
        lanUrl: `http://${lanIp}:${activePort}`,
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
      }, NO_CORS);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message }, NO_CORS);
    }
    return true;
  }

  // Admin Logs
  if (req.method === 'GET' && pathname === '/api/admin/logs') {
    if (!isAuthorizedAdmin) {
      rejectUnauthorizedAdmin(res);
      return true;
    }
    sendJson(res, 200, logger.getRecentLogs(100), NO_CORS);
    return true;
  }

  // Admin Settings Query & Hot Reload Mutation
  if (pathname === '/api/admin/settings') {
    if (!isAuthorizedAdmin) {
      rejectUnauthorizedAdmin(res);
      return true;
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
          PORT: getActivePort(),
          AION_CLIENT_PATH: configManager.get('AION_CLIENT_PATH', ''),
          AION_SERVER_IP: configManager.get('AION_SERVER_IP', '127.0.0.1'),
          AION_LOGIN_PORT: configManager.get('AION_LOGIN_PORT', '2106'),
          AION_GAME_PORT: configManager.get('AION_GAME_PORT', '7778'),
          LAN_CUSTOM_DOMAIN: configManager.get('LAN_CUSTOM_DOMAIN', 'lostacademygroup.com'),
          CLOUDFLARE_CUSTOM_DOMAIN: configManager.get('CLOUDFLARE_CUSTOM_DOMAIN', 'lostacademygroup-ext.com'),
          ALLOWED_HOSTS: configManager.get('ALLOWED_HOSTS', ''),
          ADMIN_TOKEN_CONFIGURED: Boolean(configManager.get('AION_ADMIN_SECRET', '') || configManager.get('ADMIN_TOKEN', '')),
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
      }, NO_CORS);
      return true;
    }

    if (req.method === 'POST') {
      try {
        const body = await parseJsonBody(req, maxBodyBytes);
        let envContent = '';
        if (fs.existsSync(envPath)) {
          envContent = fs.readFileSync(envPath, 'utf-8');
        }
        const rejectedKeys = [];
        for (const [rawKey, rawVal] of Object.entries(body)) {
          const k = String(rawKey || '').trim().toUpperCase();
          if (!ALLOWED_MUTABLE_SETTINGS.has(k)) {
            rejectedKeys.push(rawKey);
            continue;
          }
          const v = String(rawVal ?? '').replace(/[\r\n]/g, '');
          const regex = new RegExp(`^${k}=.*$`, 'm');
          if (regex.test(envContent)) {
            envContent = envContent.replace(regex, () => `${k}=${v}`);
          } else {
            envContent += `\n${k}=${v}`;
          }
          process.env[k] = v;
        }
        fs.writeFileSync(envPath, envContent.trim() + '\n', 'utf-8');

        reloadAllSubsystems({ envPath, configManager, geoIPService, securityShield, sessionManager });
        sendJson(res, 200, {
          ok: true,
          message: 'Settings successfully saved and Hot Reload applied.',
          ignoredKeys: rejectedKeys
        }, NO_CORS);
      } catch (err) {
        sendJson(res, 500, { ok: false, error: err.message }, NO_CORS);
      }
      return true;
    }
  }

  // Admin Server Start / Stop / Zero-Downtime Restart
  if (req.method === 'POST' && pathname === '/api/admin/start') {
    if (!isAuthorizedAdmin) {
      rejectUnauthorizedAdmin(res);
      return true;
    }
    setServerState(ServerState.STARTING_WEB_SERVER, 'Admin Trigger');
    setServerState(ServerState.VALIDATING_NETWORK, 'Validating ports and firewall');
    setServerState(ServerState.READY, 'Web server & BYOC VFS gateway ready');
    sendJson(res, 200, { ok: true, state: ServerState.READY }, NO_CORS);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/admin/stop') {
    if (!isAuthorizedAdmin) {
      rejectUnauthorizedAdmin(res);
      return true;
    }
    setServerState(ServerState.STOPPING, 'Admin Trigger');
    setServerState(ServerState.STOPPED, 'Web gateway marked stopped');
    sendJson(res, 200, { ok: true, state: ServerState.STOPPED }, NO_CORS);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/admin/restart') {
    if (!isAuthorizedAdmin) {
      rejectUnauthorizedAdmin(res);
      return true;
    }
    setServerState(ServerState.RESTARTING, 'Safe Hot Restart');
    try {
      reloadAllSubsystems({ envPath, configManager, geoIPService, securityShield, sessionManager });
      setServerState(ServerState.READY, 'Hot restart successful');
      sendJson(res, 200, { ok: true, message: 'Zero-downtime hot restart completed successfully.' }, NO_CORS);
    } catch (err) {
      setServerState(ServerState.READY, `Rollback active: ${err.message}`);
      sendJson(res, 500, { ok: false, error: err.message, rolledBack: true }, NO_CORS);
    }
    return true;
  }

  return false;
}
