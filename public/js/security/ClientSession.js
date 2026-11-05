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
    this.heartbeatTimer = null;
    this.onDuplicateDetected = options.onDuplicateDetected || (() => {});
    this.onSessionRevoked = options.onSessionRevoked || (() => {});
    this.onSessionAcquired = options.onSessionAcquired || (() => {});

    // BroadcastChannel for cross-tab instant notification
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel('aion_session_bus');
      this.channel.onmessage = (event) => this._handleBroadcast(event);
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

  /**
   * Performs authentication and acquires exclusive single-session lock.
   */
  async acquire() {
    try {
      const resp = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: this.accountId,
          clientInstanceId: this.clientInstanceId
        })
      });

      const data = await resp.json();

      if (!resp.ok || !data.ok) {
        if (data.code === 'ERR_SESSION_ALREADY_ACTIVE') {
          this.onDuplicateDetected(data);
          return { ok: false, error: data };
        }
        throw new Error(data.message || 'Login failed');
      }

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
          const errData = await resp.json();
          this._stopHeartbeat();
          this.onSessionRevoked(errData);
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
        this.onSessionRevoked({ message: 'Session transferred to another browser window.' });
      }
    } else if (data.type === 'SESSION_TAKEOVER') {
      if (data.newClientInstanceId !== this.clientInstanceId && this.sessionId) {
        this._stopHeartbeat();
        this.sessionId = null;
        this.onSessionRevoked({ message: 'Session taken over by another window.' });
      }
    }
  }

  disconnect(reason = 'TAB_CLOSED') {
    this._stopHeartbeat();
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
}
