// backend/session/QueueManager.js
// FIFO waiting queue, slot promotion reservations, polling, and detailed queue reporting.

import crypto from 'node:crypto';
import logger from '../Logger.js';

export const queueManagerMethods = {
  _enqueuePlayer(accountId, clientInstanceId, deviceId, metadata, reason = 'SERVER_CAPACITY') {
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
  },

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
  },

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
  },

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
  },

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
  },

  getPromotedTicketsCount() {
    return this.promotedTickets.size;
  },

  getQueueCount() {
    return this.waitingQueue.length;
  },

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
};
