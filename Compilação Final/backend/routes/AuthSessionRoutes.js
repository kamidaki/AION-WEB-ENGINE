// backend/routes/AuthSessionRoutes.js
// REST endpoints for session acquisition, waiting queue, lease heartbeat, isolated state, and graceful release.

import { sendJson, parseJsonBody } from '../http/HttpHelpers.js';
import { ServerState, getServerState, isAdmissionsLocked } from '../runtime/ServerState.js';

export async function handleAuthSessionRoutes(req, res, ctx) {
  const { pathname, parsedUrl, effectiveIp, geoResult, sessionManager, securityShield, logger } = ctx;
  const maxBodyBytes = securityShield.maxRequestBodySize || 1048576;

  // 1. Authentication / Session Acquisition (Strict Single-Session + Waiting Queue + Device Limiting)
  if (req.method === 'POST' && pathname === '/api/auth/login') {
    if (isAdmissionsLocked() || getServerState() === ServerState.STOPPING) {
      sendJson(res, 503, {
        ok: false,
        code: 'ERR_SERVER_SHUTTING_DOWN',
        message: 'O servidor está em processo de encerramento seguro. Novas admissões estão bloqueadas.'
      });
      return true;
    }
    try {
      const body = await parseJsonBody(req, maxBodyBytes);
      const accountId = body.accountId;
      if (!accountId || typeof accountId !== 'string' || !accountId.trim()) {
        sendJson(res, 400, { ok: false, code: 'ERR_INVALID_ACCOUNT', message: 'Account ID is required.' });
        return true;
      }
      const clientInstanceId = body.clientInstanceId;
      const deviceId = req.headers['x-aion-device-id'] || body.deviceId;
      const userAgent = req.headers['user-agent'] || 'Unknown';
      const country = geoResult.country;

      const browser = userAgent.includes('Chrome') ? 'Chrome' : userAgent.includes('Firefox') ? 'Firefox' : userAgent.includes('Safari') ? 'Safari' : 'WebBrowser';
      const osName = userAgent.includes('Windows') ? 'Windows' : userAgent.includes('Mac') ? 'macOS' : userAgent.includes('Linux') ? 'Linux' : 'OS';

      const result = sessionManager.acquireSession(accountId, clientInstanceId, {
        ip: effectiveIp,
        country,
        userAgent,
        deviceId,
        browser,
        os: osName
      });

      if (!result.ok) {
        const code = result.code === 'ERR_SERVER_FULL_QUEUE' ? 503 : (result.code === 'ERR_MAX_DEVICE_SESSIONS_EXCEEDED' ? 429 : 409);
        sendJson(res, code, result);
        return true;
      }

      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return true;
  }

  // 2. Waiting Queue Endpoints
  if (req.method === 'GET' && pathname === '/api/queue/poll') {
    const ticketId = parsedUrl.searchParams.get('ticketId');
    if (!ticketId) {
      sendJson(res, 400, { ok: false, message: 'Ticket ID is required' });
      return true;
    }
    const result = sessionManager.pollQueue(ticketId);
    sendJson(res, 200, result);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/queue/claim') {
    if (isAdmissionsLocked() || getServerState() === ServerState.STOPPING) {
      sendJson(res, 503, {
        ok: false,
        code: 'ERR_SERVER_SHUTTING_DOWN',
        message: 'O servidor está em processo de encerramento seguro. Novas admissões estão bloqueadas.'
      });
      return true;
    }
    try {
      const body = await parseJsonBody(req, maxBodyBytes);
      const result = sessionManager.claimPromotedSlot(body.ticketId);
      sendJson(res, result.ok ? 200 : 400, result);
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/queue/leave') {
    try {
      const body = await parseJsonBody(req, maxBodyBytes);
      const result = sessionManager.leaveQueue(body.ticketId);
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return true;
  }

  // 3. Session Heartbeat (Renew Lease)
  if (req.method === 'POST' && pathname === '/api/session/heartbeat') {
    try {
      const body = await parseJsonBody(req, maxBodyBytes);
      const result = sessionManager.renewHeartbeat(body.sessionId);
      if (!result.ok) {
        sendJson(res, 401, result);
        return true;
      }
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return true;
  }

  // 4. Session Graceful Release
  if (req.method === 'POST' && pathname === '/api/session/release') {
    try {
      const body = await parseJsonBody(req, maxBodyBytes);
      const result = sessionManager.releaseSession(body.sessionId);
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return true;
  }

  // 4b. Session Disconnect via Tab Close Beacon / KeepAlive
  if (req.method === 'POST' && pathname === '/api/session/disconnect') {
    try {
      const body = await parseJsonBody(req, maxBodyBytes);
      const sessionId = body.sessionId;
      const clientInstanceId = body.clientInstanceId;
      const reason = body.reason || 'TAB_CLOSED';
      logger.logEvent('TAB_CLOSED_DISCONNECT', { sessionId, clientInstanceId, reason });
      const result = sessionManager.releaseSession(sessionId);
      sendJson(res, 200, { ok: true, disconnected: true, result });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return true;
  }

  // 4b-2. Shared Process Protection: Isolated Player In-Game Exit -> Redirect to Login
  if (req.method === 'POST' && pathname === '/api/session/exit-game') {
    try {
      const body = await parseJsonBody(req, maxBodyBytes);
      const sessionId = body.sessionId;
      if (!sessionId) {
        sendJson(res, 400, { ok: false, code: 'ERR_MISSING_SESSION_ID', message: 'sessionId is required.' });
        return true;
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
    return true;
  }

  // 4b-3. Per-Session Isolated State Read/Update with Cross-Session Access Guard
  if (pathname === '/api/session/state') {
    if (req.method === 'GET') {
      const targetSessionId = parsedUrl.searchParams.get('sessionId');
      const requesterSessionId = req.headers['x-aion-session-id'] || parsedUrl.searchParams.get('requesterSessionId') || targetSessionId;
      const authToken = req.headers['x-aion-client-token'] || null;
      const check = sessionManager.validateSessionAccess(targetSessionId, requesterSessionId, authToken);
      if (!check.ok) {
        sendJson(res, check.code === 'ERR_CROSS_SESSION_FORBIDDEN' ? 403 : 401, check);
        return true;
      }
      sendJson(res, 200, { ok: true, session: sessionManager._sanitizeSession(check.session) });
      return true;
    }
    if (req.method === 'POST') {
      try {
        const body = await parseJsonBody(req, maxBodyBytes);
        const targetSessionId = body.sessionId;
        const requesterSessionId = req.headers['x-aion-session-id'] || body.requesterSessionId || targetSessionId;
        const resUpdate = sessionManager.updateSessionState(targetSessionId, body, requesterSessionId);
        if (!resUpdate.ok) {
          sendJson(res, resUpdate.code === 'ERR_CROSS_SESSION_FORBIDDEN' ? 403 : 401, resUpdate);
          return true;
        }
        sendJson(res, 200, resUpdate);
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err.message });
      }
      return true;
    }
  }

  // 5. Force Session Takeover
  if (req.method === 'POST' && pathname === '/api/session/takeover') {
    try {
      const body = await parseJsonBody(req, maxBodyBytes);
      const accountId = body.accountId;
      if (!accountId || typeof accountId !== 'string' || !accountId.trim()) {
        sendJson(res, 400, { ok: false, code: 'ERR_INVALID_ACCOUNT', message: 'Account ID is required.' });
        return true;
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
    return true;
  }

  // 6. Session Status Query
  if (req.method === 'GET' && pathname === '/api/session/status') {
    const accountId = parsedUrl.searchParams.get('accountId');
    if (!accountId || typeof accountId !== 'string' || !accountId.trim()) {
      sendJson(res, 400, { ok: false, code: 'ERR_INVALID_ACCOUNT', message: 'Account ID is required.' });
      return true;
    }
    const status = sessionManager.getSessionStatus(accountId);
    sendJson(res, 200, status);
    return true;
  }

  return false;
}
