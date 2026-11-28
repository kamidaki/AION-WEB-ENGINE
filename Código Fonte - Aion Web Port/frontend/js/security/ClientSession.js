import { generateUUID } from '../utils/crypto-compat.js';

export class ClientSession {
  constructor(options = {}) {
    // Generate or retrieve persistent player identifier per browser client, preventing any hardcoded admin or default account
    const savedAccountId = (typeof sessionStorage !== 'undefined') ? sessionStorage.getItem('aion_account_id') : null;
    this.accountId = options.accountId || savedAccountId || ('player_' + (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID().substring(0, 8) : Math.random().toString(36).substring(2, 10)));
    if (typeof sessionStorage !== 'undefined' && this.accountId) {
      sessionStorage.setItem('aion_account_id', this.accountId);
    }
    
    // Smart Session Resumption: preserve clientInstanceId across F5 reloads in the same tab
    const savedInstanceId = (typeof sessionStorage !== 'undefined') ? sessionStorage.getItem('aion_client_instance_id') : null;
    this.clientInstanceId = savedInstanceId || generateUUID();
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem('aion_client_instance_id', this.clientInstanceId);
    }

    this.sessionId = (typeof sessionStorage !== 'undefined') ? sessionStorage.getItem('aion_active_session_id') : null;

    // Persistent device token across browser tabs and sessions (stored in localStorage)
    let persistentDeviceId = null;
    if (typeof localStorage !== 'undefined') {
      try {
        persistentDeviceId = localStorage.getItem('aion_device_token');
        if (!persistentDeviceId) {
          persistentDeviceId = 'dev_' + generateUUID().replace(/-/g, '').substring(0, 16);
          localStorage.setItem('aion_device_token', persistentDeviceId);
        }
      } catch {}
    }
    this.deviceId = options.deviceId || persistentDeviceId || ('dev_' + generateUUID().replace(/-/g, '').substring(0, 16));
    this.deviceFingerprint = this._generateFingerprint();

    this.heartbeatTimer = null;
    this.queuePollTimer = null;
    this.queueTicketId = null;
    this.onDuplicateDetected = options.onDuplicateDetected || (() => {});
    this.onSessionRevoked = options.onSessionRevoked || (() => {});
    this.onSessionAcquired = options.onSessionAcquired || (() => {});
    this.onQueueWaiting = options.onQueueWaiting || (() => {});
    this.onQueuePromoted = options.onQueuePromoted || (() => {});
    this.onQueueRejected = options.onQueueRejected || (() => {});

    // BroadcastChannel for cross-tab instant notification
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel('aion_session_bus');
      this.channel.onmessage = (event) => this._handleBroadcast(event);
      if (typeof this.channel.unref === 'function') {
        this.channel.unref();
      }
    }

    // Refresh & Disconnect security: Warn on accidental page reload during active gameplay
    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', (e) => {
        if (this.sessionId) {
          // Alert user before closing or refreshing during gameplay
          e.preventDefault();
          e.returnValue = '';
        }
      });
      window.addEventListener('pagehide', (event) => {
        // Disconnect immediately on tab close or navigation away unless entering bfcache
        if (!event.persisted && this.sessionId) {
          this.disconnect('PAGEHIDE_CLOSE');
        }
      });
    }
  }

  _generateFingerprint() {
    try {
      const parts = [
        typeof screen !== 'undefined' ? `${screen.width}x${screen.height}x${screen.colorDepth}` : '0',
        typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency || 4) : 4,
        typeof navigator !== 'undefined' ? (navigator.platform || 'unknown') : 'unknown',
        typeof Intl !== 'undefined' && Intl.DateTimeFormat ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC'
      ];
      // Simple non-blocking hash
      let hash = 0;
      const str = parts.join('::');
      for (let i = 0; i < str.length; i++) {
        hash = ((hash << 5) - hash) + str.charCodeAt(i);
        hash |= 0;
      }
      return 'fp_' + Math.abs(hash).toString(16);
    } catch {
      return 'fp_fallback';
    }
  }

  /**
   * Performs authentication and acquires exclusive single-session lock.
   */
  async acquire() {
    try {
      const resp = await fetch('/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Aion-Device-Id': this.deviceId,
          'X-Aion-Device-Fingerprint': this.deviceFingerprint
        },
        body: JSON.stringify({
          accountId: this.accountId,
          clientInstanceId: this.clientInstanceId,
          deviceId: this.deviceId,
          deviceFingerprint: this.deviceFingerprint
        })
      });

      const data = await resp.json();

      if (!resp.ok || !data.ok) {
        if (data.code === 'ERR_SESSION_ALREADY_ACTIVE') {
          this.onDuplicateDetected(data);
          return { ok: false, error: data };
        }
        const qInfo = data.queue || data.ticket;
        if ((data.code === 'ERR_SERVER_FULL_QUEUE' || data.code === 'ERR_MAX_DEVICE_SESSIONS_EXCEEDED') && qInfo && qInfo.ticketId) {
          this._startQueuePolling({ ...data, ticket: qInfo });
          return { ok: false, queued: true, ticket: qInfo, error: data };
        }
        throw new Error(data.message || 'Login failed');
      }

      this._stopQueuePolling();
      this.sessionId = data.session.sessionId;
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem('aion_active_session_id', this.sessionId);
      }
      this._startHeartbeat();
      this.onSessionAcquired(data.session);

      // Notify other tabs that this instance has claimed ownership
      if (this.channel) {
        this.channel.postMessage({
          type: 'SESSION_CLAIMED',
          accountId: this.accountId,
          clientInstanceId: this.clientInstanceId
        });
      }

      return { ok: true, session: data.session };
    } catch (err) {
      console.error('Session acquisition error:', err);
      return { ok: false, error: err.message };
    }
  }

  _startQueuePolling(initialData) {
    this._stopQueuePolling();
    const qObj = initialData.queue || initialData.ticket;
    const ticketId = qObj.ticketId;
    this.queueTicketId = ticketId;
    this.onQueueWaiting({ ...initialData, ticket: qObj });

    const pollOnce = async () => {
      if (!this.queueTicketId || this.queueTicketId !== ticketId) return;
      try {
        const res = await fetch(`/api/queue/poll?ticketId=${encodeURIComponent(ticketId)}`);
        const data = await res.json();
        if (!data.ok) {
          this._stopQueuePolling();
          this.onQueueRejected(data);
          return;
        }
        if (data.status === 'PROMOTED') {
          this._stopQueuePolling();
          const claimRes = await fetch('/api/queue/claim', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ticketId })
          });
          const claimData = await claimRes.json();
          if (claimData.ok && claimData.session) {
            this.sessionId = claimData.session.sessionId;
            if (typeof sessionStorage !== 'undefined') {
              sessionStorage.setItem('aion_active_session_id', this.sessionId);
            }
            this._startHeartbeat();
            this.onSessionAcquired(claimData.session);
            this.onQueuePromoted(claimData.session);
          } else {
            this.onQueueRejected(claimData);
          }
          return;
        }
        this.onQueueWaiting({ ...initialData, ...data });
      } catch (e) {
        console.warn('[ClientSession] Queue poll error:', e.message);
      }
    };

    this.queuePollTimer = setInterval(pollOnce, 2000);
  }

  _stopQueuePolling() {
    if (this.queuePollTimer) {
      clearInterval(this.queuePollTimer);
      this.queuePollTimer = null;
    }
    this.queueTicketId = null;
  }

  /**
   * Forcefully take over session from another active tab.
   */
  async forceTakeover() {
    try {
      const resp = await fetch('/api/session/takeover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: this.accountId,
          clientInstanceId: this.clientInstanceId
        })
      });

      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.message || 'Takeover failed');
      }

      this.sessionId = data.session.sessionId;
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem('aion_active_session_id', this.sessionId);
      }
      this._startHeartbeat();
      this.onSessionAcquired(data.session);

      if (this.channel) {
        this.channel.postMessage({
          type: 'SESSION_TAKEOVER',
          accountId: this.accountId,
          newClientInstanceId: this.clientInstanceId
        });
      }

      return { ok: true, session: data.session };
    } catch (err) {
      console.error('Takeover failed:', err);
      return { ok: false, error: err.message };
    }
  }

  /**
   * Proactively verifies session vitality or acquires a new session if expired.
   */
  async heartbeat() {
    if (!this.sessionId) {
      return this.acquire();
    }
    try {
      const resp = await fetch('/api/session/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: this.sessionId })
      });
      if (resp.ok) {
        this._startHeartbeat();
        return { ok: true, sessionId: this.sessionId };
      }
      console.warn('[ClientSession] Session lease invalid on server. Re-acquiring exclusive lock...');
      this.sessionId = null;
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.removeItem('aion_active_session_id');
      }
      return this.acquire();
    } catch (e) {
      console.warn('[ClientSession] Heartbeat request failed:', e.message);
      return { ok: false, error: e.message };
    }
  }

  _startHeartbeat() {
    this._stopHeartbeat();
    this.heartbeatTimer = setInterval(async () => {
      if (!this.sessionId) return;
      try {
        const resp = await fetch('/api/session/heartbeat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId: this.sessionId })
        });
        if (!resp.ok) {
          const errData = await resp.json().catch(() => ({}));
          this._stopHeartbeat();
          this.sessionId = null;
          if (typeof sessionStorage !== 'undefined') {
            sessionStorage.removeItem('aion_active_session_id');
          }
          this.onSessionRevoked({ status: resp.status, ...errData });
        }
      } catch (e) {
        console.warn('Heartbeat ping failed:', e);
      }
    }, 5000);
  }

  _stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  _handleBroadcast(event) {
    const data = event.data;
    if (!data || data.accountId !== this.accountId) return;

    if (data.type === 'SESSION_CLAIMED') {
      // If another tab claims the session while we are running, check instance
      if (data.clientInstanceId !== this.clientInstanceId && this.sessionId) {
        // Another tab has taken over
        this._stopHeartbeat();
        this.sessionId = null;
        this.onSessionRevoked({ code: 'ERR_SESSION_TAKEOVER', message: 'Sessão transferida para outra janela do navegador.' });
      }
    } else if (data.type === 'SESSION_TAKEOVER') {
      if (data.newClientInstanceId !== this.clientInstanceId && this.sessionId) {
        this._stopHeartbeat();
        this.sessionId = null;
        this.onSessionRevoked({ code: 'ERR_SESSION_TAKEOVER', message: 'Sessão assumida por outra janela do navegador.' });
      }
    }
  }

  disconnect(reason = 'TAB_CLOSED') {
    this._stopHeartbeat();
    this._stopQueuePolling();
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem('aion_active_session_id');
    }
    if (this.sessionId) {
      const sessionId = this.sessionId;
      const clientInstanceId = this.clientInstanceId;
      this.sessionId = null;
      const payload = JSON.stringify({ sessionId, clientInstanceId, reason });
      if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
        const blob = new Blob([payload], { type: 'application/json' });
        navigator.sendBeacon('/api/session/disconnect', blob);
      } else if (typeof fetch !== 'undefined') {
        fetch('/api/session/disconnect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          keepalive: true
        }).catch(() => {});
      }
    }
  }

  release() {
    this.disconnect('USER_RELEASE');
  }

  close() {
    this._stopHeartbeat();
    this._stopQueuePolling();
    if (this.channel) {
      try {
        this.channel.close();
      } catch {}
      this.channel = null;
    }
  }
}
