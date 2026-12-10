// backend/SessionManager.js
// AION WEB PORT — Session Security, Lease Governance & Device Correlation Facade
// Delegates waiting queue management to session/QueueManager.js and admin operations to session/AdminSessionOps.js.

import crypto from 'node:crypto';
import logger from './Logger.js';
import { queueManagerMethods } from './session/QueueManager.js';
import { adminSessionOpsMethods } from './session/AdminSessionOps.js';

export class SessionManager {
  constructor(options = {}) {
    this.leaseDurationMs = options.leaseDurationMs || parseInt(process.env.AION_SESSION_LEASE_MS || '15000', 10);
    this.maxPlayers = options.maxPlayers || parseInt(process.env.MAX_PLAYERS || '200', 10);
    this.maxSessionsPerDevice = options.maxSessionsPerDevice || parseInt(process.env.MAX_SESSIONS_PER_DEVICE || '150', 10);
    this.reservationTimeoutMs = options.reservationTimeoutMs || 30000;

    this.activeSessions = new Map();
    this.sessionToAccount = new Map();
    this.deviceSessions = new Map();
    this.deviceRegistry = new Map();
    this.fingerprintToDevice = new Map();

    this.waitingQueue = [];
    this.queueTickets = new Map();
    this.promotedTickets = new Map();
    this.adminApprovedSessions = new Map();

    this.reaperInterval = null;
    this.onSessionRemoved = typeof options.onSessionRemoved === 'function' ? options.onSessionRemoved : null;
  }

  _ensureReaper() {
    const hasItems = this.activeSessions.size > 0 || this.queueTickets.size > 0 || this.promotedTickets.size > 0;
    if (hasItems && !this.reaperInterval) {
      this.reaperInterval = setInterval(() => this.reapExpiredSessions(), 2000);
      if (this.reaperInterval.unref) {
        this.reaperInterval.unref();
      }
    } else if (!hasItems && this.reaperInterval) {
      clearInterval(this.reaperInterval);
      this.reaperInterval = null;
    }
  }

  dispose() {
    if (this.reaperInterval) {
      clearInterval(this.reaperInterval);
      this.reaperInterval = null;
    }
  }

  reloadConfig() {
    this.leaseDurationMs = parseInt(process.env.AION_SESSION_LEASE_MS || '15000', 10);
    this.maxPlayers = parseInt(process.env.MAX_PLAYERS || '200', 10);
    this.maxSessionsPerDevice = parseInt(process.env.MAX_SESSIONS_PER_DEVICE || '150', 10);
    logger.logEvent('CONFIG_RELOADED', {
      maxPlayers: this.maxPlayers,
      maxSessionsPerDevice: this.maxSessionsPerDevice,
      leaseDurationMs: this.leaseDurationMs
    });
  }

  _generateDeviceId(metadata = {}) {
    let resolvedId = null;

    const rawFp = metadata.deviceFingerprint || metadata.fingerprint;
    if (rawFp && typeof rawFp === 'string' && rawFp.length >= 8) {
      const knownId = this.fingerprintToDevice.get(rawFp.trim());
      if (knownId) resolvedId = knownId;
    }

    if (!resolvedId && metadata.deviceId && typeof metadata.deviceId === 'string' && metadata.deviceId.length >= 8) {
      resolvedId = metadata.deviceId.trim();
    }

    if (!resolvedId) {
      const ip = metadata.ip || '127.0.0.1';
      const userAgent = metadata.userAgent || 'Unknown';
      resolvedId = crypto.createHash('sha256').update(`${ip}::${userAgent}`).digest('hex').substring(0, 16);
    }

    const ip = metadata.ip || '127.0.0.1';
    let reg = this.deviceRegistry.get(resolvedId);
    if (!reg) {
      reg = {
        deviceId: resolvedId,
        primaryFingerprint: rawFp || null,
        knownIps: new Set([ip]),
        accounts: new Set(),
        firstSeen: Date.now(),
        lastSeen: Date.now()
      };
      this.deviceRegistry.set(resolvedId, reg);
    } else {
      reg.knownIps.add(ip);
      reg.lastSeen = Date.now();
      if (!reg.primaryFingerprint && rawFp) reg.primaryFingerprint = rawFp;
    }

    if (rawFp) {
      this.fingerprintToDevice.set(rawFp.trim(), resolvedId);
    }
    const maxReg = this.maxDeviceRegistrySize || 4096;
    if (this.deviceRegistry.size > maxReg) {
      const activeDeviceIds = new Set();
      for (const s of this.activeSessions.values()) {
        if (s?.deviceId) activeDeviceIds.add(s.deviceId);
      }
      const entries = [...this.deviceRegistry.entries()].sort((a, b) => (a[1].lastSeen || 0) - (b[1].lastSeen || 0));
      const evictedIds = new Set();
      for (const [devId] of entries) {
        if (this.deviceRegistry.size <= maxReg) break;
        if (activeDeviceIds.has(devId)) continue;
        this.deviceRegistry.delete(devId);
        evictedIds.add(devId);
      }
      if (evictedIds.size > 0) {
        for (const [fp, devId] of this.fingerprintToDevice.entries()) {
          if (evictedIds.has(devId)) this.fingerprintToDevice.delete(fp);
        }
      }
    }
    const maxFp = maxReg * 2;
    if (this.fingerprintToDevice.size > maxFp) {
      for (const [fp, devId] of this.fingerprintToDevice.entries()) {
        if (!this.deviceRegistry.has(devId)) this.fingerprintToDevice.delete(fp);
      }
      while (this.fingerprintToDevice.size > maxFp) {
        const oldestFp = this.fingerprintToDevice.keys().next().value;
        if (oldestFp === undefined) break;
        this.fingerprintToDevice.delete(oldestFp);
      }
    }
    return resolvedId;
  }

  acquireSession(accountId, clientInstanceId, metadata = {}, claimingTicketId = null) {
    const cleanAccountId = typeof accountId === 'string' ? accountId.trim() : accountId;
    if (!cleanAccountId) {
      return { ok: false, code: 'ERR_INVALID_ACCOUNT', message: 'Account ID is required.' };
    }
    metadata = metadata || {};
    accountId = cleanAccountId;

    const now = Date.now();
    const existing = this.activeSessions.get(accountId);

    if (existing) {
      const elapsed = now - existing.lastHeartbeat;
      if (elapsed < this.leaseDurationMs) {
        if (existing.clientInstanceId === clientInstanceId) {
          existing.lastHeartbeat = now;
          return {
            ok: true,
            reconnected: true,
            session: this._sanitizeSession(existing)
          };
        }

        return {
          ok: false,
          code: 'ERR_SESSION_ALREADY_ACTIVE',
          message: 'Another active game session already exists for this account.',
          activeSession: {
            sessionId: existing.sessionId,
            clientInstanceId: existing.clientInstanceId,
            ip: existing.ip,
            connectedAt: existing.createdAt,
            remainingLeaseMs: Math.max(0, this.leaseDurationMs - elapsed)
          }
        };
      }
      this._removeSession(existing.sessionId);
    }

    const deviceId = this._generateDeviceId(metadata);
    let devAccounts = this.deviceSessions.get(deviceId);
    if (!devAccounts) {
      devAccounts = new Set();
      this.deviceSessions.set(deviceId, devAccounts);
    }

    const isBypassAllowed = metadata.bypassDeviceLimit === true && metadata.adminAuthorized === true;

    if (!isBypassAllowed && devAccounts.size >= this.maxSessionsPerDevice && !devAccounts.has(accountId)) {
      const ticket = this._enqueuePlayer(accountId, clientInstanceId, deviceId, metadata, 'DEVICE_LIMIT_EXCEEDED');
      logger.logEvent('SECURITY_BLOCKED', {
        reason: 'MAX_DEVICE_SESSIONS_EXCEEDED',
        device: deviceId,
        ip: metadata.ip || '127.0.0.1',
        activeSessions: devAccounts.size
      });
      return {
        ok: false,
        code: 'ERR_MAX_DEVICE_SESSIONS_EXCEEDED',
        message: `Limite de contas simultâneas por computador atingido (${devAccounts.size}/${this.maxSessionsPerDevice}). Você foi posicionado na fila de espera.`,
        queue: {
          ticketId: ticket.ticketId,
          position: ticket.position,
          estimatedWaitMs: ticket.estimatedWaitMs,
          totalInQueue: this.waitingQueue.length,
          reason: 'DEVICE_LIMIT_EXCEEDED'
        }
      };
    }

    const isClaimingValidTicket = claimingTicketId && this.promotedTickets.has(claimingTicketId);
    const effectiveAllocated = this.activeSessions.size + this.promotedTickets.size;

    if (!isClaimingValidTicket && !isBypassAllowed && effectiveAllocated >= this.maxPlayers) {
      const ticket = this._enqueuePlayer(accountId, clientInstanceId, deviceId, metadata, 'SERVER_CAPACITY');
      logger.logEvent('QUEUE_ENTERED', {
        player: accountId,
        ticket: ticket.ticketId,
        position: ticket.position,
        ip: metadata.ip,
        reason: 'SERVER_CAPACITY'
      });
      return {
        ok: false,
        code: 'ERR_SERVER_FULL_QUEUE',
        message: 'Server has reached maximum capacity. You have been placed in the waiting queue.',
        queue: {
          ticketId: ticket.ticketId,
          position: ticket.position,
          estimatedWaitMs: ticket.estimatedWaitMs,
          totalInQueue: this.waitingQueue.length,
          reason: 'SERVER_CAPACITY'
        }
      };
    }

    const sessionId = crypto.randomUUID();
    const authToken = crypto.randomBytes(24).toString('hex');

    const session = {
      sessionId,
      authToken,
      executionContextId: `ctx_${sessionId}`,
      accountId,
      clientInstanceId: clientInstanceId || crypto.randomUUID(),
      deviceId,
      ip: metadata.ip || '127.0.0.1',
      country: metadata.country || 'UNKNOWN',
      userAgent: metadata.userAgent || 'Unknown',
      browser: metadata.browser || 'Unknown Browser',
      os: metadata.os || 'Unknown OS',
      createdAt: now,
      lastHeartbeat: now,
      isDisconnecting: false,
      clientTelemetry: {},
      inputState: {
        hasFocus: true,
        activeKeys: [],
        mouseButtons: 0,
        normX: 0.5,
        normY: 0.5,
        lastInputTimestamp: now,
        lastActionLatencyMs: 0
      },
      networkSyncState: {
        lastAckSeq: 0,
        packetsSent: 0,
        packetsReceived: 0,
        bytesSent: 0,
        bytesReceived: 0
      }
    };

    this.activeSessions.set(accountId, session);
    this.sessionToAccount.set(sessionId, accountId);
    devAccounts.add(accountId);

    const reg = this.deviceRegistry.get(deviceId);
    if (reg) reg.accounts.add(accountId);

    this._ensureReaper();

    if (isClaimingValidTicket) {
      this.promotedTickets.delete(claimingTicketId);
      this.queueTickets.delete(claimingTicketId);
    }

    logger.logEvent('PLAYER_CONNECTED', {
      player: accountId,
      session: sessionId,
      ip: session.ip,
      country: session.country,
      device: deviceId
    });

    return {
      ok: true,
      reconnected: false,
      session: this._sanitizeSession(session)
    };
  }

  renewHeartbeat(sessionId) {
    const accountId = this.sessionToAccount.get(sessionId);
    if (!accountId) {
      return { ok: false, code: 'ERR_SESSION_NOT_FOUND', message: 'Session does not exist or expired.' };
    }
    const session = this.activeSessions.get(accountId);
    if (!session || session.sessionId !== sessionId) {
      return { ok: false, code: 'ERR_SESSION_MISMATCH', message: 'Session invalidated.' };
    }
    session.lastHeartbeat = Date.now();
    return { ok: true, leaseExpiresInMs: this.leaseDurationMs };
  }

  releaseSession(sessionId) {
    const accountId = this.sessionToAccount.get(sessionId);
    if (!accountId) return { ok: false, code: 'ERR_SESSION_NOT_FOUND' };

    const session = this.activeSessions.get(accountId);
    if (session) {
      logger.logEvent('PLAYER_DISCONNECTED', {
        player: accountId,
        session: sessionId,
        ip: session.ip,
        reason: 'GRACEFUL_LOGOUT'
      });
    }

    this._removeSession(sessionId);
    this._promoteNextInQueue();
    return { ok: true, message: 'Session gracefully released.' };
  }

  forceRevokeSession(accountId) {
    const session = this.activeSessions.get(accountId);
    if (session) {
      logger.logEvent('SESSION_TERMINATED', {
        player: accountId,
        session: session.sessionId,
        reason: 'FORCE_TAKEOVER'
      });
      this._removeSession(session.sessionId);
      this._promoteNextInQueue();
      return { ok: true, revokedSessionId: session.sessionId };
    }
    return { ok: true, revokedSessionId: null };
  }

  getSessionStatus(accountId) {
    const session = this.activeSessions.get(accountId);
    if (!session) return { active: false };
    const elapsed = Date.now() - session.lastHeartbeat;
    if (elapsed >= this.leaseDurationMs) {
      this._removeSession(session.sessionId);
      this._promoteNextInQueue();
      return { active: false };
    }
    return {
      active: true,
      sessionId: session.sessionId,
      clientInstanceId: session.clientInstanceId,
      remainingLeaseMs: this.leaseDurationMs - elapsed
    };
  }

  _removeSession(sessionId) {
    const accountId = this.sessionToAccount.get(sessionId);
    if (!accountId) return;

    const session = this.activeSessions.get(accountId);
    if (session && session.deviceId) {
      const devAccounts = this.deviceSessions.get(session.deviceId);
      if (devAccounts) {
        devAccounts.delete(accountId);
        if (devAccounts.size === 0) {
          this.deviceSessions.delete(session.deviceId);
        }
      }
    }
    this.activeSessions.delete(accountId);
    this.sessionToAccount.delete(sessionId);
    this._ensureReaper();
    if (typeof this.onSessionRemoved === 'function') {
      try {
        this.onSessionRemoved(sessionId, accountId, session);
      } catch (err) {
        console.warn('[SessionManager] onSessionRemoved callback error:', err?.message || err);
      }
    }
  }

  _sanitizeSession(session) {
    return {
      sessionId: session.sessionId,
      authToken: session.authToken,
      executionContextId: session.executionContextId,
      accountId: session.accountId,
      clientInstanceId: session.clientInstanceId,
      createdAt: session.createdAt,
      leaseDurationMs: this.leaseDurationMs,
      clientTelemetry: session.clientTelemetry ? structuredClone(session.clientTelemetry) : {}
    };
  }

  getSessionById(sessionId) {
    if (!sessionId) return null;
    const accountId = this.sessionToAccount.get(sessionId);
    if (!accountId) return null;
    const session = this.activeSessions.get(accountId);
    if (!session || session.sessionId !== sessionId) return null;
    return session;
  }

  validateSessionAccess(targetSessionId, requesterSessionId, authToken = null) {
    if (!targetSessionId || !requesterSessionId) {
      return { ok: false, code: 'ERR_MISSING_SESSION_CONTEXT', message: 'Session identifier required.' };
    }
    if (targetSessionId !== requesterSessionId) {
      logger.logEvent('SECURITY_BLOCKED', {
        reason: 'CROSS_SESSION_ACCESS_VIOLATION',
        requesterSessionId,
        targetSessionId
      });
      return {
        ok: false,
        code: 'ERR_CROSS_SESSION_FORBIDDEN',
        message: 'Cross-session access or mutation is strictly forbidden.'
      };
    }
    const session = this.getSessionById(targetSessionId);
    if (!session) {
      return { ok: false, code: 'ERR_SESSION_NOT_FOUND', message: 'Session does not exist or expired.' };
    }
    if (authToken && session.authToken && authToken !== session.authToken) {
      return { ok: false, code: 'ERR_INVALID_AUTH_TOKEN', message: 'Session authorization token mismatch.' };
    }
    return { ok: true, session };
  }

  updateSessionState(sessionId, patch = {}, requesterSessionId = sessionId) {
    const check = this.validateSessionAccess(sessionId, requesterSessionId, patch.authToken);
    if (!check.ok) return check;
    const session = check.session;
    session.lastHeartbeat = Date.now();

    if (!session.clientTelemetry || typeof session.clientTelemetry !== 'object') {
      session.clientTelemetry = {};
    }
    if (patch.cameraState && typeof patch.cameraState === 'object') {
      session.clientTelemetry.cameraState = structuredClone(patch.cameraState);
    }
    if (patch.inputState && typeof patch.inputState === 'object') {
      session.clientTelemetry.inputState = structuredClone(patch.inputState);
    }
    return { ok: true, session: this._sanitizeSession(session) };
  }

  isolateAndRedirectSessionToLogin(sessionId, reason = 'IN_GAME_QUIT_INTERCEPTED') {
    const session = this.getSessionById(sessionId);
    if (!session) return { ok: false, code: 'ERR_SESSION_NOT_FOUND' };
    const accountId = session.accountId;
    logger.logEvent('SESSION_EXIT_ISOLATED', {
      player: accountId,
      session: sessionId,
      reason,
      action: 'REDIRECT_TO_LOGIN_PRESERVE_HOST_PROCESS',
      remainingActiveSessions: Math.max(0, this.activeSessions.size - 1)
    });

    this._removeSession(sessionId);
    this._promoteNextInQueue();

    return {
      ok: true,
      isolatedSessionId: sessionId,
      accountId,
      action: 'REDIRECT_TO_LOGIN',
      reason,
      hostProcessPreserved: true,
      remainingActiveSessions: this.activeSessions.size
    };
  }

  reapExpiredSessions() {
    if (this.activeSessions.size === 0 && this.queueTickets.size === 0 && this.promotedTickets.size === 0) {
      this._ensureReaper();
      return;
    }
    const now = Date.now();
    let freed = false;

    for (const [accountId, session] of this.activeSessions.entries()) {
      if (now - session.lastHeartbeat >= this.leaseDurationMs) {
        logger.logEvent('PLAYER_DISCONNECTED', {
          player: accountId,
          session: session.sessionId,
          ip: session.ip,
          reason: 'LEASE_TIMEOUT'
        });
        this._removeSession(session.sessionId);
        freed = true;
      }
    }

    for (const [tId, ticket] of this.queueTickets.entries()) {
      if (ticket.status === 'WAITING' && now - ticket.lastPoll > 30000) {
        this.leaveQueue(tId);
      } else if (ticket.status === 'PROMOTED' && now - ticket.promotedAt > this.reservationTimeoutMs) {
        this.promotedTickets.delete(tId);
        this.queueTickets.delete(tId);
        freed = true;
      }
    }

    if (freed) {
      this._promoteNextInQueue();
    }
  }

  getActiveSessionsCount() {
    this.reapExpiredSessions();
    return this.activeSessions.size;
  }

  getAvailableSlotsCount() {
    return Math.max(0, this.maxPlayers - (this.activeSessions.size + this.promotedTickets.size));
  }

  close() {
    if (this.reaperInterval) {
      clearInterval(this.reaperInterval);
    }
  }
}

Object.assign(SessionManager.prototype, queueManagerMethods, adminSessionOpsMethods);

export const sessionManager = new SessionManager();
export default sessionManager;
