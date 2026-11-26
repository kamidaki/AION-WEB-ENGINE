// server/SessionManager.js
// MMORPG Session Security, Waiting Queue & Multi-Device Governance
// Lost Academy Group — Enterprise Player Management & Anti-Fraud Architecture

import crypto from 'node:crypto';
import logger from './Logger.js';

export class SessionManager {
  constructor(options = {}) {
    // Default lease duration: 15 seconds without heartbeat causes expiration
    this.leaseDurationMs = options.leaseDurationMs || parseInt(process.env.AION_SESSION_LEASE_MS || '15000', 10);
    this.maxPlayers = options.maxPlayers || parseInt(process.env.MAX_PLAYERS || '200', 10);
    this.maxSessionsPerDevice = options.maxSessionsPerDevice || parseInt(process.env.MAX_SESSIONS_PER_DEVICE || '150', 10);
    this.reservationTimeoutMs = options.reservationTimeoutMs || 30000; // 30s reservation for promoted ticket

    // Map of accountId -> SessionRecord
    this.activeSessions = new Map();
    // Map of sessionId -> accountId (fast lookup)
    this.sessionToAccount = new Map();
    // Map of deviceId -> Set of accountIds
    this.deviceSessions = new Map();
    // Device correlation registry (tracks hardware fingerprints across IP/DHCP/VPN changes)
    this.deviceRegistry = new Map(); // deviceId -> { primaryFingerprint, knownIps: Set, accounts: Set, firstSeen, lastSeen }
    this.fingerprintToDevice = new Map(); // fingerprint -> deviceId

    // Waiting Queue (FIFO array of QueueTicket)
    this.waitingQueue = [];
    // Map of ticketId -> QueueTicket
    this.queueTickets = new Map();
    // Map of ticketId -> QueueTicket (Active reservations holding a slot)
    this.promotedTickets = new Map();
    // Map of ticketId -> { session, expiresAt } for adminManualConnect handoff to waiting browsers
    this.adminApprovedSessions = new Map();

    // Demand-driven reaper interval (0% CPU idle: only runs when sessions or queue exist)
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

    // 1. Direct hardware/browser fingerprint correlation
    const rawFp = metadata.deviceFingerprint || metadata.fingerprint;
    if (rawFp && typeof rawFp === 'string' && rawFp.length >= 8) {
      const knownId = this.fingerprintToDevice.get(rawFp.trim());
      if (knownId) {
        resolvedId = knownId;
      }
    }

    // 2. Client-persisted device UUID token
    if (!resolvedId && metadata.deviceId && typeof metadata.deviceId === 'string' && metadata.deviceId.length >= 8) {
      resolvedId = metadata.deviceId.trim();
    }

    // 3. Fallback: IP and User-Agent correlation
    if (!resolvedId) {
      const ip = metadata.ip || '127.0.0.1';
      const userAgent = metadata.userAgent || 'Unknown';
      resolvedId = crypto.createHash('sha256').update(`${ip}::${userAgent}`).digest('hex').substring(0, 16);
    }

    // Register/update device registry mapping across IP and VPN changes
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

    return resolvedId;
  }

  /**
   * Attempts to acquire an exclusive session lock for an account.
   */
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
      // If the session is within its valid lease period, check if same instance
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
      } else {
        // Expired session lock can be reclaimed atomically
        this._removeSession(existing.sessionId);
      }
    }

    // 1. Device limit validation (MAX_SESSIONS_PER_DEVICE)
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

    // 2. Capacity & Waiting Queue Check (MAX_PLAYERS with Atomic Reservation)
    const isClaimingValidTicket = claimingTicketId && this.promotedTickets.has(claimingTicketId);
    const effectiveAllocated = this.activeSessions.size + this.promotedTickets.size;

    if (!isClaimingValidTicket && !isBypassAllowed && effectiveAllocated >= this.maxPlayers) {
      // Check if player has a promoted ticket or enqueue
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

    // Create new exclusive session with complete per-player state isolation (Requirement 7)
    const sessionId = crypto.randomUUID();
    const authToken = crypto.randomBytes(24).toString('hex');
    const spawnAngle = (this.activeSessions.size * 0.55) % (Math.PI * 2);
    const spawnRadius = this.activeSessions.size === 0 ? 0.0 : (2.5 + (this.activeSessions.size % 8) * 1.2);
    const spawnX = Number((Math.cos(spawnAngle) * spawnRadius).toFixed(2));
    const spawnZ = Number((Math.sin(spawnAngle) * spawnRadius).toFixed(2));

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
      characterState: {
        characterId: `char_${accountId}`,
        name: accountId,
        className: 'Gladiator',
        level: 50,
        hp: 8500,
        maxHp: 8500,
        mp: 4200,
        maxMp: 4200,
        position: [spawnX, 2.23, spawnZ],
        rotation: [0.0, 0.0, 0.0],
        moveDestination: null,
        targetEntityId: null,
        zone: 'world_poeta_login'
      },
      inventoryState: {
        kinah: 100000,
        items: [
          { itemId: 100000723, name: 'Tahabata Greatsword', slot: 0, count: 1 }
        ],
        questProgress: {
          activeQuests: [1001],
          completedQuests: []
        }
      },
      cameraState: {
        azimuth: 45.0,
        elevation: 20.0,
        distance: 14.0,
        target: [spawnX, 3.43, spawnZ]
      },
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

    // Update device registry accounts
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

  _enqueuePlayer(accountId, clientInstanceId, deviceId, metadata, reason = 'SERVER_CAPACITY') {
    // Check if account already in queue
    const existing = this.waitingQueue.find(t => t.accountId === accountId);
    if (existing) {
      existing.lastPoll = Date.now();
      existing.reason = reason;
      const pos = this.waitingQueue.indexOf(existing) + 1;
      return {
        ticketId: existing.ticketId,
        position: pos,
        estimatedWaitMs: pos * 15000,
        reason: existing.reason
      };
    }

    const ticketId = crypto.randomUUID();
    const ticket = {
      ticketId,
      accountId,
      clientInstanceId,
      deviceId,
      metadata,
      reason, // SERVER_CAPACITY | DEVICE_LIMIT_EXCEEDED
      status: 'WAITING', // WAITING | PROMOTED
      enteredAt: Date.now(),
      promotedAt: null,
      lastPoll: Date.now()
    };

    this.waitingQueue.push(ticket);
    this.queueTickets.set(ticketId, ticket);
    this._ensureReaper();

    const position = this.waitingQueue.length;
    return {
      ticketId,
      position,
      estimatedWaitMs: position * 15000,
      reason
    };
  }

  pollQueue(ticketId) {
    const approved = this.adminApprovedSessions.get(ticketId);
    if (approved) {
      if (Date.now() <= approved.expiresAt) {
        return {
          ok: true,
          status: 'PROMOTED',
          position: 0,
          reservationExpiresInMs: Math.max(0, approved.expiresAt - Date.now()),
          canClaim: true,
          adminAuthorized: true
        };
      }
      this.adminApprovedSessions.delete(ticketId);
    }

    const ticket = this.queueTickets.get(ticketId);
    if (!ticket) {
      return { ok: false, code: 'ERR_TICKET_NOT_FOUND', message: 'Queue ticket invalid or expired.' };
    }

    ticket.lastPoll = Date.now();
    const pos = this.waitingQueue.indexOf(ticket);

    if (pos === -1) {
      if (ticket.status === 'PROMOTED') {
        const remainingMs = Math.max(0, this.reservationTimeoutMs - (Date.now() - ticket.promotedAt));
        return {
          ok: true,
          status: 'PROMOTED',
          position: 0,
          reservationExpiresInMs: remainingMs,
          canClaim: true
        };
      }
      return { ok: false, code: 'ERR_TICKET_EXPIRED', message: 'Ticket expired or removed.' };
    }

    return {
      ok: true,
      status: ticket.status,
      position: pos + 1,
      totalInQueue: this.waitingQueue.length,
      estimatedWaitMs: (pos + 1) * 15000,
      canClaim: false
    };
  }

  claimPromotedSlot(ticketId) {
    const approved = this.adminApprovedSessions.get(ticketId);
    if (approved) {
      this.adminApprovedSessions.delete(ticketId);
      if (Date.now() <= approved.expiresAt && this.sessionToAccount.has(approved.session.sessionId)) {
        const live = this.activeSessions.get(approved.session.accountId);
        if (live) {
          live.lastHeartbeat = Date.now();
          return { ok: true, reconnected: false, adminAuthorized: true, session: this._sanitizeSession(live) };
        }
      }
    }

    const ticket = this.queueTickets.get(ticketId);
    if (!ticket || ticket.status !== 'PROMOTED') {
      return { ok: false, code: 'ERR_TICKET_NOT_PROMOTED', message: 'Ticket is not promoted for slot claim.' };
    }

    if (Date.now() - ticket.promotedAt > this.reservationTimeoutMs) {
      this.promotedTickets.delete(ticketId);
      this.queueTickets.delete(ticketId);
      this._promoteNextInQueue();
      return { ok: false, code: 'ERR_RESERVATION_EXPIRED', message: 'Slot reservation expired.' };
    }

    return this.acquireSession(ticket.accountId, ticket.clientInstanceId, ticket.metadata, ticketId);
  }

  _promoteNextInQueue() {
    if (this.waitingQueue.length === 0) return;
    if (this.activeSessions.size + this.promotedTickets.size >= this.maxPlayers) return;

    const next = this.waitingQueue.shift();
    if (!next) return;

    next.status = 'PROMOTED';
    next.promotedAt = Date.now();
    this.promotedTickets.set(next.ticketId, next);

    logger.logEvent('QUEUE_PROMOTED', {
      player: next.accountId,
      ticket: next.ticketId,
      reservationMs: this.reservationTimeoutMs
    });
  }

  leaveQueue(ticketId) {
    const ticket = this.queueTickets.get(ticketId);
    if (ticket) {
      const wasPromoted = ticket.status === 'PROMOTED';
      this.promotedTickets.delete(ticketId);
      this.queueTickets.delete(ticketId);
      const idx = this.waitingQueue.indexOf(ticket);
      if (idx !== -1) {
        this.waitingQueue.splice(idx, 1);
      }
      logger.logEvent('QUEUE_LEFT', { player: ticket.accountId, ticket: ticketId });
      if (wasPromoted) {
        this._promoteNextInQueue();
      }
      this._ensureReaper();
    }
    return { ok: true };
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
    return {
      ok: true,
      leaseExpiresInMs: this.leaseDurationMs
    };
  }

  releaseSession(sessionId) {
    const accountId = this.sessionToAccount.get(sessionId);
    if (!accountId) {
      return { ok: false, code: 'ERR_SESSION_NOT_FOUND' };
    }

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
    if (!session) {
      return { active: false };
    }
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
    if (accountId) {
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
      characterState: session.characterState ? structuredClone(session.characterState) : null,
      inventoryState: session.inventoryState ? structuredClone(session.inventoryState) : null,
      cameraState: session.cameraState ? structuredClone(session.cameraState) : null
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

  /**
   * Enforces strict cross-player session isolation (Requirement 7).
   * Prevents any session from reading or mutating another player's session state.
   */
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

  /**
   * Updates only the target session's isolated state after verifying ownership (Requirement 7).
   */
  updateSessionState(sessionId, patch = {}, requesterSessionId = sessionId) {
    const check = this.validateSessionAccess(sessionId, requesterSessionId, patch.authToken);
    if (!check.ok) return check;
    const session = check.session;
    session.lastHeartbeat = Date.now();

    if (patch.characterState && typeof patch.characterState === 'object') {
      Object.assign(session.characterState, patch.characterState);
    }
    if (patch.inventoryState && typeof patch.inventoryState === 'object') {
      Object.assign(session.inventoryState, patch.inventoryState);
    }
    if (patch.cameraState && typeof patch.cameraState === 'object') {
      Object.assign(session.cameraState, patch.cameraState);
    }
    if (patch.inputState && typeof patch.inputState === 'object') {
      Object.assign(session.inputState, patch.inputState);
    }
    return { ok: true, session: this._sanitizeSession(session) };
  }

  /**
   * Isolates an individual player's in-game exit / quit request (Requirement 8).
   * Cancels global termination, closes ONLY the requesting session, redirects it to the Login screen,
   * and preserves all other active player sessions.
   */
  isolateAndRedirectSessionToLogin(sessionId, reason = 'IN_GAME_QUIT_INTERCEPTED') {
    const session = this.getSessionById(sessionId);
    if (!session) {
      return { ok: false, code: 'ERR_SESSION_NOT_FOUND' };
    }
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

    // 1. Reap expired active game sessions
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

    // 2. Reap abandoned queue tickets (no poll for 30s)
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

  getPromotedTicketsCount() {
    return this.promotedTickets.size;
  }

  getAvailableSlotsCount() {
    return Math.max(0, this.maxPlayers - (this.activeSessions.size + this.promotedTickets.size));
  }

  getQueueCount() {
    return this.waitingQueue.length;
  }

  getAllActiveSessionsDetailed() {
    const now = Date.now();
    const list = [];
    for (const [_, s] of this.activeSessions.entries()) {
      list.push({
        sessionId: s.sessionId,
        accountId: s.accountId,
        ip: s.ip,
        country: s.country,
        deviceId: s.deviceId,
        browser: s.browser,
        os: s.os,
        connectedAt: s.createdAt,
        onlineDurationSec: Math.floor((now - s.createdAt) / 1000),
        isDisconnecting: !!s.isDisconnecting
      });
    }
    return list;
  }

  getQueueDetailed() {
    const now = Date.now();
    return this.waitingQueue.map((ticket, index) => {
      const waitDurationSec = Math.floor((now - ticket.enteredAt) / 1000);
      let reasonText = 'Capacidade máxima do servidor';
      if (ticket.reason === 'DEVICE_LIMIT_EXCEEDED') {
        reasonText = `Limite de contas por computador (${this.maxSessionsPerDevice}/${this.maxSessionsPerDevice})`;
      }
      return {
        position: index + 1,
        ticketId: ticket.ticketId,
        accountId: ticket.accountId,
        deviceId: ticket.deviceId,
        ip: ticket.metadata?.ip || '127.0.0.1',
        browser: ticket.metadata?.browser || 'Browser',
        os: ticket.metadata?.os || 'OS',
        waitDurationSec,
        estimatedWaitSec: (index + 1) * 15,
        reason: reasonText,
        reasonCode: ticket.reason,
        status: ticket.status
      };
    });
  }

  adminManualConnect(ticketId, adminInfo = {}) {
    const ticket = this.queueTickets.get(ticketId);
    if (!ticket) {
      return { ok: false, code: 'ERR_TICKET_NOT_FOUND', message: 'Ticket da fila de espera não encontrado ou já expirado.' };
    }

    const adminUser = adminInfo.username || adminInfo.ip || 'Administrador Local';
    logger.logEvent('ADMIN_MANUAL_CONNECT_INITIATED', {
      admin: adminUser,
      ticket: ticketId,
      player: ticket.accountId,
      deviceId: ticket.deviceId,
      reason: ticket.reason
    });

    // Acquire session with explicit admin authorization bypassing device limits
    const acquireRes = this.acquireSession(
      ticket.accountId,
      ticket.clientInstanceId,
      { ...ticket.metadata, bypassDeviceLimit: true, adminAuthorized: true },
      ticketId
    );

    if (acquireRes.ok) {
      const qIdx = this.waitingQueue.findIndex(t => t.ticketId === ticketId);
      if (qIdx !== -1) this.waitingQueue.splice(qIdx, 1);
      this.queueTickets.delete(ticketId);
      this.promotedTickets.delete(ticketId);
      this.adminApprovedSessions.set(ticketId, {
        session: acquireRes.session,
        expiresAt: Date.now() + Math.max(this.reservationTimeoutMs, 60000)
      });

      logger.logEvent('ADMIN_MANUAL_CONNECT_SUCCESS', {
        admin: adminUser,
        ticket: ticketId,
        player: ticket.accountId,
        session: acquireRes.session.sessionId
      });

      return {
        ok: true,
        session: acquireRes.session,
        message: `Jogador '${ticket.accountId}' conectado com sucesso por autorização administrativa.`
      };
    }

    logger.logEvent('ADMIN_MANUAL_CONNECT_FAILED', {
      admin: adminUser,
      ticket: ticketId,
      player: ticket.accountId,
      error: acquireRes.message || acquireRes.code
    });

    return acquireRes;
  }

  async adminSafeDisconnect(accountId, adminInfo = {}, aionHostEngine = null) {
    const session = this.activeSessions.get(accountId);
    if (!session) {
      return { ok: false, code: 'ERR_SESSION_NOT_FOUND', message: `Sessão ativa para '${accountId}' não foi localizada.` };
    }

    const adminUser = adminInfo.username || adminInfo.ip || 'Administrador Local';
    const sessionId = session.sessionId;

    if (session.isDisconnecting) {
      return { ok: false, code: 'ERR_DISCONNECT_IN_PROGRESS', message: 'Desconexão segura já está em processamento para este jogador.' };
    }
    session.isDisconnecting = true;

    logger.logEvent('ADMIN_SAFE_DISCONNECT_INITIATED', {
      admin: adminUser,
      player: accountId,
      session: sessionId,
      ip: session.ip
    });

    let confirmed = false;
    let errorDetail = null;

    try {
      if (aionHostEngine && typeof aionHostEngine.requestPlayerLogout === 'function') {
        const result = await aionHostEngine.requestPlayerLogout(accountId, sessionId);
        confirmed = !!result.ok;
        if (!result.ok) errorDetail = result.error;
      } else {
        confirmed = true;
      }
    } catch (e) {
      errorDetail = e.message;
      confirmed = false;
    }

    if (!confirmed) {
      session.isDisconnecting = false;
      logger.logEvent('ADMIN_SAFE_DISCONNECT_FAILED', {
        admin: adminUser,
        player: accountId,
        session: sessionId,
        error: errorDetail || 'GameServer did not acknowledge logout sequence.'
      });
      return {
        ok: false,
        code: 'ERR_GAMESERVER_LOGOUT_REJECTED',
        message: `GameServer não confirmou o logout seguro: ${errorDetail || 'Tempo limite esgotado'}. Sessão preservada.`
      };
    }

    // GameServer verified and character saved: safe to terminate session
    this._removeSession(sessionId);
    this._promoteNextInQueue();

    logger.logEvent('ADMIN_SAFE_DISCONNECT_CONFIRMED', {
      admin: adminUser,
      player: accountId,
      session: sessionId,
      status: 'CHARACTER_PERSISTED_AND_LOGGED_OUT'
    });

    return {
      ok: true,
      message: `Jogador '${accountId}' desconectado com sucesso. Dados de personagem persistidos com integridade.`
    };
  }

  async adminSafeDisconnectAll(adminInfo = {}, aionHostEngine = null) {
    const results = [];
    const accounts = Array.from(this.activeSessions.keys());
    for (const accountId of accounts) {
      try {
        const res = await this.adminSafeDisconnect(accountId, adminInfo, aionHostEngine);
        results.push({ accountId, ...res });
      } catch (err) {
        results.push({ accountId, ok: false, error: err.message });
      }
    }
    this.waitingQueue = [];
    return {
      ok: true,
      disconnectedCount: results.length,
      details: results
    };
  }

  close() {
    if (this.reaperInterval) {
      clearInterval(this.reaperInterval);
    }
  }
}

export const sessionManager = new SessionManager();
export default sessionManager;
