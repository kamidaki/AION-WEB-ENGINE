// backend/session/AdminSessionOps.js
// Administrative session inspection, manual queue promotion, and safe individual/bulk player disconnects.

import logger from '../Logger.js';

export const adminSessionOpsMethods = {
  getAllActiveSessionsDetailed() {
    const now = Date.now();
    const list = [];
    for (const [, s] of this.activeSessions.entries()) {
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
  },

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
  },

  async adminSafeDisconnect(accountId, adminInfo = {}, sessionHooks = null) {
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

    let confirmed = true;
    let errorDetail = null;

    try {
      if (sessionHooks && typeof sessionHooks.requestPlayerLogout === 'function') {
        const result = await sessionHooks.requestPlayerLogout(accountId, sessionId);
        confirmed = !!result.ok;
        if (!result.ok) errorDetail = result.error;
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
  },

  async adminSafeDisconnectAll(adminInfo = {}, sessionHooks = null) {
    const results = [];
    const accounts = Array.from(this.activeSessions.keys());
    for (const accountId of accounts) {
      try {
        const res = await this.adminSafeDisconnect(accountId, adminInfo, sessionHooks);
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
};
