// server/SessionManager.js
// MMORPG Session Security, Waiting Queue & Multi-Device Governance
// Lost Academy Group — Enterprise Player Management & Anti-Fraud Architecture

import crypto from 'node:crypto';
import logger from './Logger.js';

export class SessionManager {
  constructor(options = {}) {
    // Default lease duration: 15 seconds without heartbeat causes expiration
    this.leaseDurationMs = options.leaseDurationMs || parseInt(process.env.AION_SESSION_LEASE_MS || '15000', 10);
    this.maxPlayers = options.maxPlayers || parseInt(process.env.MAX_PLAYERS || '100', 10);
    this.maxSessionsPerDevice = options.maxSessionsPerDevice || parseInt(process.env.MAX_SESSIONS_PER_DEVICE || '3', 10);
    this.reservationTimeoutMs = options.reservationTimeoutMs || 30000; // 30s reservation for promoted ticket

    // Map of accountId -> SessionRecord
    this.activeSessions = new Map();
    // Map of sessionId -> accountId (fast lookup)
    this.sessionToAccount = new Map();
    // Map of deviceId -> Set of accountIds
    this.deviceSessions = new Map();

    // Waiting Queue (FIFO array of QueueTicket)
    this.waitingQueue = [];
    // Map of ticketId -> QueueTicket
    this.queueTickets = new Map();
    // Map of ticketId -> QueueTicket (Active reservations holding a slot)
    this.promotedTickets = new Map();

    // Demand-driven reaper interval (0% CPU idle: only runs when sessions or queue exist)
    this.reaperInterval = null;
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
    this.maxPlayers = parseInt(process.env.MAX_PLAYERS || '100', 10);
    this.maxSessionsPerDevice = parseInt(process.env.MAX_SESSIONS_PER_DEVICE || '3', 10);
    logger.logEvent('CONFIG_RELOADED', {
      maxPlayers: this.maxPlayers,
      maxSessionsPerDevice: this.maxSessionsPerDevice,
      leaseDurationMs: this.leaseDurationMs
    });
  }

  _generateDeviceId(metadata = {}) {
    if (metadata.deviceId && typeof metadata.deviceId === 'string' && metadata.deviceId.length > 5) {
      return metadata.deviceId.trim();
    }
    const ip = metadata.ip || '127.0.0.1';
    const userAgent = metadata.userAgent || 'Unknown';
    return crypto.createHash('sha256').update(`${ip}::${userAgent}`).digest('hex').substring(0, 16);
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

    if (devAccounts.size >= this.maxSessionsPerDevice && !devAccounts.has(accountId)) {
      logger.logEvent('SECURITY_BLOCKED', {
        reason: 'MAX_DEVICE_SESSIONS_EXCEEDED',
        device: deviceId,
        ip: metadata.ip || '127.0.0.1',
        activeSessions: devAccounts.size
      });
      return {
        ok: false,
        code: 'ERR_MAX_DEVICE_SESSIONS_EXCEEDED',
        message: `Maximum concurrent game sessions (${this.maxSessionsPerDevice}) for this device exceeded.`
      };
    }

    // 2. Capacity & Waiting Queue Check (MAX_PLAYERS with Atomic Reservation)
    const isClaimingValidTicket = claimingTicketId && this.promotedTickets.has(claimingTicketId);
    const effectiveAllocated = this.activeSessions.size + this.promotedTickets.size;

    if (!isClaimingValidTicket && effectiveAllocated >= this.maxPlayers) {
      // Check if player has a promoted ticket or enqueue
      const ticket = this._enqueuePlayer(accountId, clientInstanceId, deviceId, metadata);
      logger.logEvent('QUEUE_ENTERED', {
        player: accountId,
        ticket: ticket.ticketId,
        position: ticket.position,
        ip: metadata.ip
      });
      return {
        ok: false,
        code: 'ERR_SERVER_FULL_QUEUE',
        message: 'Server has reached maximum capacity. You have been placed in the waiting queue.',
        queue: {
          ticketId: ticket.ticketId,
          position: ticket.position,
          estimatedWaitMs: ticket.estimatedWaitMs,
          totalInQueue: this.waitingQueue.length
        }
      };
    }

    // Create new exclusive session
    const sessionId = crypto.randomUUID();
    const session = {
      sessionId,
      accountId,
      clientInstanceId: clientInstanceId || crypto.randomUUID(),
      deviceId,
      ip: metadata.ip || '127.0.0.1',
      country: metadata.country || 'UNKNOWN',
      userAgent: metadata.userAgent || 'Unknown',
      browser: metadata.browser || 'Unknown Browser',
      os: metadata.os || 'Unknown OS',
      createdAt: now,
      lastHeartbeat: now
    };

    this.activeSessions.set(accountId, session);
    this.sessionToAccount.set(sessionId, accountId);
    devAccounts.add(accountId);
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

  _enqueuePlayer(accountId, clientInstanceId, deviceId, metadata) {
    // Check if account already in queue
    const existing = this.waitingQueue.find(t => t.accountId === accountId);
    if (existing) {
      existing.lastPoll = Date.now();
      const pos = this.waitingQueue.indexOf(existing) + 1;
      return {
        ticketId: existing.ticketId,
        position: pos,
        estimatedWaitMs: pos * 15000
      };
    }

    const ticketId = crypto.randomUUID();
    const ticket = {
      ticketId,
      accountId,
      clientInstanceId,
      deviceId,
      metadata,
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
      estimatedWaitMs: position * 15000
    };
  }

  pollQueue(ticketId) {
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
    }
  }

  _sanitizeSession(session) {
    return {
      sessionId: session.sessionId,
      accountId: session.accountId,
      clientInstanceId: session.clientInstanceId,
      createdAt: session.createdAt,
      leaseDurationMs: this.leaseDurationMs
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
        onlineDurationSec: Math.floor((now - s.createdAt) / 1000)
      });
    }
    return list;
  }

  close() {
    if (this.reaperInterval) {
      clearInterval(this.reaperInterval);
    }
  }
}

export const sessionManager = new SessionManager();
export default sessionManager;
