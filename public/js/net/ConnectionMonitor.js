// public/js/net/ConnectionMonitor.js
// Aion Classic Web Port — Enterprise Server Connection Governance & Auto-Reconnect
// Monitors WebSocket and HTTP heartbeat, executes exponential backoff reconnection,
// protects client from infinite loops, and coordinates Sheikah BOTW disconnect UI.

export const ConnectionState = {
  CONNECTED: 'CONNECTED',
  UNSTABLE: 'UNSTABLE',
  DISCONNECTED: 'DISCONNECTED',
  RECONNECTING: 'RECONNECTING',
  RECONNECTED: 'RECONNECTED',
  FAILED: 'FAILED'
};

export class ConnectionMonitor {
  constructor(options = {}) {
    this.statusEndpoint = options.statusEndpoint || '/api/game/status';
    this.heartbeatIntervalMs = options.heartbeatIntervalMs || 4000;
    this.maxReconnectAttempts = options.maxReconnectAttempts || 15;
    this.initialBackoffMs = options.initialBackoffMs || 1500;
    this.maxBackoffMs = options.maxBackoffMs || 12000;
    this.backoffFactor = 1.5;

    this.onStateChange = options.onStateChange || (() => {});
    this.onReconnectSuccess = options.onReconnectSuccess || (() => {});
    this.onDisconnect = options.onDisconnect || (() => {});

    this.state = ConnectionState.CONNECTED;
    this.heartbeatTimer = null;
    this.reconnectTimer = null;
    this.currentAttempt = 0;
    this.consecutiveFailures = 0;
    this.isReconnecting = false;
    this.isStopped = false;

    // UI elements
    const doc = typeof document !== 'undefined' ? document : null;
    this.overlay = doc ? doc.getElementById('reconnect-overlay') : null;
    this.statusBadge = doc ? doc.getElementById('reconnect-status-badge') : null;
    this.titleText = doc ? doc.getElementById('reconnect-title') : null;
    this.descText = doc ? doc.getElementById('reconnect-desc') : null;
    this.attemptText = doc ? doc.getElementById('reconnect-attempt-info') : null;
    this.btnManualRetry = doc ? doc.getElementById('btn-reconnect-now') : null;

    this._bindUiEvents();
  }

  _bindUiEvents() {
    if (this.btnManualRetry) {
      this.btnManualRetry.addEventListener('click', (e) => {
        e.stopPropagation();
        this.triggerImmediateReconnect();
      });
    }
  }

  start() {
    this.isStopped = false;
    this._scheduleNextHeartbeat();
  }

  stop() {
    this.isStopped = true;
    if (this.heartbeatTimer) {
      clearTimeout(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  _scheduleNextHeartbeat() {
    if (this.isStopped || this.isReconnecting) return;
    if (this.heartbeatTimer) clearTimeout(this.heartbeatTimer);

    this.heartbeatTimer = setTimeout(async () => {
      await this._checkHeartbeat();
      if (!this.isStopped && !this.isReconnecting) {
        this._scheduleNextHeartbeat();
      }
    }, this.heartbeatIntervalMs);
  }

  async _checkHeartbeat() {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3500);

      const res = await fetch(this.statusEndpoint, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json().catch(() => ({ ok: true }));
        if (data.ok) {
          if (this.consecutiveFailures > 0) {
            this.consecutiveFailures = 0;
            this._transitionTo(ConnectionState.CONNECTED);
          }
        } else {
          this._handleHeartbeatFailure('Serviço reportou status degradado');
        }
      } else {
        this._handleHeartbeatFailure('HTTP Status: ' + res.status);
      }
    } catch (err) {
      this._handleHeartbeatFailure(err.message);
    }
  }

  _handleHeartbeatFailure(reason) {
    this.consecutiveFailures++;
    console.warn(`[ConnectionMonitor] Heartbeat probe failed (${this.consecutiveFailures}):`, reason);

    if (this.consecutiveFailures >= 2) {
      this.notifyDisconnected('Servidor indisponível ou conexão encerrada');
    } else {
      this._transitionTo(ConnectionState.UNSTABLE);
    }
  }

  /**
   * Called by WebSocket or HTTP probe when disconnection is confirmed.
   */
  notifyDisconnected(reason = 'Perda de conexão com o servidor') {
    if (this.state === ConnectionState.DISCONNECTED || this.isReconnecting) return;

    console.warn('[ConnectionMonitor] Disconnection detected:', reason);
    this._transitionTo(ConnectionState.DISCONNECTED);
    this.onDisconnect(reason);

    this.startAutoReconnect();
  }

  startAutoReconnect() {
    if (this.isReconnecting || this.isStopped) return;
    this.isReconnecting = true;
    this.currentAttempt = 0;
    this._attemptReconnect();
  }

  /**
   * Calculates exponential backoff delay with jitter.
   */
  calculateBackoffDelay(attempt = 0) {
    const expDelay = Math.min(
      this.maxBackoffMs,
      this.initialBackoffMs * Math.pow(this.backoffFactor, Math.max(0, attempt))
    );
    const jitter = Math.random() * 500;
    return Math.round(expDelay + jitter);
  }

  handleServerDisconnection(reason) {
    return this.notifyDisconnected(reason);
  }

  _attemptReconnect() {
    if (this.isStopped) return;
    this.currentAttempt++;

    if (this.currentAttempt > this.maxReconnectAttempts) {
      console.error('[ConnectionMonitor] Max reconnection attempts reached.');
      this._transitionTo(ConnectionState.FAILED);
      return;
    }

    this._transitionTo(ConnectionState.RECONNECTING, {
      attempt: this.currentAttempt,
      maxAttempts: this.maxReconnectAttempts
    });

    const nextDelay = this.calculateBackoffDelay(this.currentAttempt - 1);

    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);

    this.reconnectTimer = setTimeout(async () => {
      const success = await this._probeServerHealth();
      if (success) {
        this._handleReconnectSuccess();
      } else {
        this._attemptReconnect();
      }
    }, nextDelay);
  }

  async _probeServerHealth() {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);

      const res = await fetch(this.statusEndpoint, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (!res.ok) return false;
      const data = await res.json();
      return !!data.ok;
    } catch {
      return false;
    }
  }

  _handleReconnectSuccess() {
    console.log('[ConnectionMonitor] Server connection restored successfully.');
    this.isReconnecting = false;
    this.currentAttempt = 0;
    this.consecutiveFailures = 0;

    this._transitionTo(ConnectionState.RECONNECTED);

    setTimeout(() => {
      this._transitionTo(ConnectionState.CONNECTED);
      this.onReconnectSuccess();
      this._scheduleNextHeartbeat();
    }, 1200);
  }

  triggerImmediateReconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this._probeServerHealth().then((ok) => {
      if (ok) {
        this._handleReconnectSuccess();
      } else {
        this._attemptReconnect();
      }
    });
  }

  _transitionTo(newState, meta = {}) {
    this.state = newState;
    this._updateUi(newState, meta);
    this.onStateChange(newState, meta);
  }

  _updateUi(state, meta) {
    if (!this.overlay) return;

    switch (state) {
      case ConnectionState.CONNECTED:
        this.overlay.classList.add('fade-out');
        setTimeout(() => {
          if (this.state === ConnectionState.CONNECTED && this.overlay) {
            this.overlay.style.display = 'none';
            this.overlay.classList.remove('fade-out');
          }
        }, 500);
        break;

      case ConnectionState.UNSTABLE:
        // Subtle warning, don't block viewport yet
        break;

      case ConnectionState.DISCONNECTED:
      case ConnectionState.RECONNECTING:
        this.overlay.style.display = 'flex';
        this.overlay.classList.remove('fade-out');
        if (this.statusBadge) {
          this.statusBadge.className = 'sheikah-status-badge status-disconnected';
          this.statusBadge.textContent = 'SERVIDOR INDISPONÍVEL';
        }
        if (this.titleText) {
          this.titleText.textContent = 'CONEXÃO INTERROMPIDA';
        }
        if (this.descText) {
          this.descText.textContent = 'O servidor de Atreia está inacessível. O Web Engine está monitorando a rede.';
        }
        if (this.attemptText && meta.attempt) {
          this.attemptText.textContent = `Tentativa de reconexão automática: ${meta.attempt} de ${meta.maxAttempts}...`;
        }
        if (this.btnManualRetry) {
          this.btnManualRetry.style.display = 'flex';
          this.btnManualRetry.disabled = false;
        }
        break;

      case ConnectionState.RECONNECTED:
        if (this.statusBadge) {
          this.statusBadge.className = 'sheikah-status-badge status-connected';
          this.statusBadge.textContent = 'CONEXÃO RESTABELECIDA';
        }
        if (this.titleText) {
          this.titleText.textContent = 'RESTABELECENDO ATREIA';
        }
        if (this.descText) {
          this.descText.textContent = 'Sinal restabelecido. Restaurando a sessão do jogo...';
        }
        if (this.attemptText) {
          this.attemptText.textContent = 'Sincronizando estado do mundo...';
        }
        if (this.btnManualRetry) {
          this.btnManualRetry.style.display = 'none';
        }
        break;

      case ConnectionState.FAILED:
        if (this.statusBadge) {
          this.statusBadge.className = 'sheikah-status-badge status-failed';
          this.statusBadge.textContent = 'FALHA DE COMUNICAÇÃO';
        }
        if (this.titleText) {
          this.titleText.textContent = 'SERVIDOR OFFLINE';
        }
        if (this.descText) {
          this.descText.textContent = 'O servidor parece estar permanentemente desligado ou sem resposta na rede local.';
        }
        if (this.attemptText) {
          this.attemptText.textContent = 'Clique no botão abaixo para tentar reconectar manualmente.';
        }
        if (this.btnManualRetry) {
          this.btnManualRetry.style.display = 'flex';
          this.btnManualRetry.disabled = false;
        }
        break;
    }
  }
}
