// public/admin/admin.js
// Aion Classic 5.0 — Administrative Dashboard & Stream TV Engine
// Lost Academy Group — High-Precision Operational Dashboard & Real-Time Monitoring

class AdminDashboard {
  constructor() {
    this.activeTab = 'tab-overview';
    this.isStreamFocusActive = false;
    this.focusedPlayerId = null;
    this.streamAnimationId = null;
    this.lastFrameTime = performance.now();
    this.frameCount = 0;
    this.currentFps = 0;

    this.state = {
      isOnline: false,
      cpu: 0,
      ramMb: 0,
      activeSessions: 0,
      queueCount: 0,
      maxPlayers: 100,
      stateName: 'STOPPED'
    };

    this.initElements();
    this.bindEvents();
    this.startTelemetryLoop();

    const hash = window.location.hash.replace('#', '');
    if (hash && document.getElementById(hash)) {
      this.switchTab(hash);
    }
  }

  initElements() {
    this.dockNav = document.getElementById('dock-nav');
    this.btnToggle = document.getElementById('btn-toggle-server');
    this.btnRestart = document.getElementById('btn-restart-server');
    this.overviewToggle = document.getElementById('overview-toggle-switch');
    this.badgeStatus = document.getElementById('badge-server-status');

    // Overview elements
    this.valCpu = document.getElementById('val-cpu');
    this.barCpu = document.getElementById('bar-cpu');
    this.valRam = document.getElementById('val-ram');
    this.barRam = document.getElementById('bar-ram');
    this.valPlayers = document.getElementById('val-players');
    this.barPlayers = document.getElementById('bar-players');
    this.valNet = document.getElementById('val-net');
    this.barNet = document.getElementById('bar-net');

    this.lblState = document.getElementById('lbl-state');
    this.lblMaxPlayers = document.getElementById('lbl-max-players');
    this.lblSlotsFree = document.getElementById('lbl-slots-free');
    this.lblQueueCount = document.getElementById('lbl-queue-count');
    this.lblUptime = document.getElementById('lbl-uptime');
    this.dockBadgePlayers = document.getElementById('dock-badge-players');
    this.dockBadgeQueue = document.getElementById('dock-badge-queue');

    // Stream TV
    this.streamGridContainer = document.getElementById('stream-grid-container');
    this.streamFocusContainer = document.getElementById('stream-focus-container');
    this.streamCardsGrid = document.getElementById('stream-cards-grid');
    this.streamCanvas = document.getElementById('stream-canvas');
    this.streamCtx = this.streamCanvas.getContext('2d');
    this.btnCloseFocus = document.getElementById('btn-close-focus');
    this.focusPlayerName = document.getElementById('focus-player-name');
    this.focusPlayerSession = document.getElementById('focus-player-session');
    this.focusStreamStats = document.getElementById('focus-stream-stats');

    // Tables & Logs
    this.tbodyPlayers = document.getElementById('tbody-players');
    this.tbodyQueue = document.getElementById('tbody-queue');
    this.terminalLogs = document.getElementById('terminal-logs');
    this.selectLogFilter = document.getElementById('select-log-filter');
    this.btnClearLogs = document.getElementById('btn-clear-logs');
    this.settingsContainer = document.getElementById('settings-fields-container');
    this.btnSaveSettings = document.getElementById('btn-save-settings');
  }

  bindEvents() {
    // Dock tab switching
    this.dockNav.querySelectorAll('.dock-item').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetTab = btn.getAttribute('data-tab');
        this.switchTab(targetTab);
      });
    });

    // Toggle server buttons
    if (this.btnToggle) {
      this.btnToggle.addEventListener('click', () => this.toggleServer());
    }
    if (this.overviewToggle) {
      this.overviewToggle.addEventListener('click', () => this.toggleServer());
    }
    if (this.btnRestart) {
      this.btnRestart.addEventListener('click', () => this.restartServer());
    }

    // Stream TV close focus
    if (this.btnCloseFocus) {
      this.btnCloseFocus.addEventListener('click', () => this.closeStreamFocus());
    }

    // Logs filter & clear
    if (this.btnClearLogs) {
      this.btnClearLogs.addEventListener('click', () => {
        this.terminalLogs.innerHTML = '';
      });
    }

    // Settings save
    if (this.btnSaveSettings) {
      this.btnSaveSettings.addEventListener('click', () => this.saveSettings());
    }
  }

  switchTab(tabId) {
    this.activeTab = tabId;
    this.dockNav.querySelectorAll('.dock-item').forEach(b => {
      b.classList.toggle('active', b.getAttribute('data-tab') === tabId);
    });
    document.querySelectorAll('.view-panel').forEach(p => {
      p.classList.toggle('active', p.id === tabId);
    });

    if (tabId === 'tab-stream') {
      this.refreshStreamTvGrid();
    } else if (this.isStreamFocusActive && tabId !== 'tab-stream') {
      this.closeStreamFocus();
    }

    if (tabId === 'tab-settings') {
      this.loadSettingsForm();
    }
  }

  async fetchTelemetry() {
    try {
      const res = await fetch('/api/admin/metrics');
      if (!res.ok) return;
      const data = await res.json();
      this.updateUI(data);
    } catch {}
  }

  updateUI(data) {
    const isOnline = data.ok && data.hostStatus;
    this.state.isOnline = isOnline;
    this.state.activeSessions = data.activeSessions || 0;
    this.state.maxPlayers = data.maxPlayers || 100;
    this.state.queueCount = data.queueCount || 0;

    // Status Badges & Pills
    if (this.badgeStatus) {
      this.badgeStatus.textContent = isOnline ? 'ONLINE' : 'OFFLINE';
      this.badgeStatus.className = `status-pill ${isOnline ? 'online' : 'offline'}`;
    }
    if (this.btnToggle) {
      this.btnToggle.textContent = isOnline ? 'Desligar Servidor' : 'Ligar Servidor';
      this.btnToggle.className = `btn-action ${isOnline ? 'secondary' : 'primary'}`;
    }
    if (this.overviewToggle) {
      this.overviewToggle.classList.toggle('active', isOnline);
    }

    // Metrics
    const cpuVal = (data.processTree?.cpuPercent || 0.2).toFixed(1);
    const ramVal = Math.round((data.processTree?.ramBytes || data.memory?.rss || 45000000) / (1024 * 1024));
    
    if (this.valCpu) this.valCpu.textContent = `${cpuVal}%`;
    if (this.barCpu) this.barCpu.style.width = `${Math.min(100, cpuVal * 2)}%`;
    if (this.valRam) this.valRam.textContent = `${ramVal} MB`;
    if (this.barRam) this.barRam.style.width = `${Math.min(100, (ramVal / 2048) * 100)}%`;
    if (this.valPlayers) this.valPlayers.textContent = this.state.activeSessions;
    if (this.barPlayers) this.barPlayers.style.width = `${Math.min(100, (this.state.activeSessions / this.state.maxPlayers) * 100)}%`;

    if (this.dockBadgePlayers) this.dockBadgePlayers.textContent = this.state.activeSessions;
    if (this.dockBadgeQueue) this.dockBadgeQueue.textContent = this.state.queueCount;

    if (this.lblMaxPlayers) this.lblMaxPlayers.textContent = this.state.maxPlayers;
    if (this.lblSlotsFree) this.lblSlotsFree.textContent = Math.max(0, this.state.maxPlayers - this.state.activeSessions);
    if (this.lblQueueCount) this.lblQueueCount.textContent = this.state.queueCount;
    if (this.lblUptime) this.lblUptime.textContent = `${data.uptimeSeconds || 0}s`;
    if (this.lblState) {
      this.lblState.textContent = isOnline ? 'READY' : 'STOPPED';
      this.lblState.className = `tag ${isOnline ? 'green' : 'state-tag'}`;
    }

    // Update Process Table
    const nodeCpuEl = document.getElementById('proc-node-cpu');
    const nodeRamEl = document.getElementById('proc-node-ram');
    if (nodeCpuEl) nodeCpuEl.textContent = `${cpuVal}%`;
    if (nodeRamEl) nodeRamEl.textContent = `${ramVal} MB`;

    // Update Players Table if on Players Tab
    if (this.activeTab === 'tab-players' && Array.isArray(data.detailedSessions)) {
      this.renderPlayersTable(data.detailedSessions);
    }
  }

  renderPlayersTable(sessions) {
    if (!this.tbodyPlayers) return;
    const countEl = document.getElementById('players-table-count');
    if (countEl) countEl.textContent = `${sessions.length} Jogadores`;

    if (sessions.length === 0) {
      this.tbodyPlayers.innerHTML = '<tr><td colspan="7" class="empty-row">Nenhum jogador conectado no momento.</td></tr>';
      return;
    }

    this.tbodyPlayers.innerHTML = sessions.map(s => `
      <tr>
        <td><strong>${s.accountId}</strong></td>
        <td>${s.ip}</td>
        <td><span class="tag green">${s.country || 'BR'}</span></td>
        <td>${s.deviceId ? s.deviceId.substring(0, 10) + '...' : '-'}</td>
        <td>${s.browser} (${s.os})</td>
        <td>${s.onlineDurationSec}s</td>
        <td>
          <button class="btn-action small secondary" onclick="window.adminDashboard.revokeSession('${s.accountId}')">Revogar</button>
        </td>
      </tr>
    `).join('');
  }

  // ── Stream TV Engine (Requirement 10) ───────────────────────────
  async refreshStreamTvGrid() {
    if (!this.streamCardsGrid) return;
    try {
      const res = await fetch('/api/admin/metrics');
      const data = await res.json();
      const sessions = data.detailedSessions || [];
      const countEl = document.getElementById('stream-player-count');
      if (countEl) countEl.textContent = `${sessions.length} Jogadores`;

      if (sessions.length === 0) {
        this.streamCardsGrid.innerHTML = `
          <div class="stream-empty-state">
            <svg class="empty-icon" viewBox="0 0 24 24"><path d="M21 3H3c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h5v2h8v-2h5c1.1 0 1.99-.9 1.99-2L23 5c0-1.1-.9-2-2-2zm0 14H3V5h18v12z"/></svg>
            <p>Aguardando conexões de jogadores para iniciar a grade de transmissão.</p>
          </div>
        `;
        return;
      }

      this.streamCardsGrid.innerHTML = sessions.map((s, idx) => `
        <div class="stream-card" onclick="window.adminDashboard.openStreamFocus('${s.accountId}', '${s.sessionId}')">
          <img class="stream-thumb" src="/api/game/frame?thumb=1&t=${Date.now()}" alt="${s.accountId}">
          <div class="stream-card-info">
            <span class="stream-card-name">${s.accountId}</span>
            <span class="stream-card-fps">10 FPS</span>
          </div>
        </div>
      `).join('');
    } catch {}
  }

  openStreamFocus(accountId, sessionId) {
    this.isStreamFocusActive = true;
    this.focusedPlayerId = accountId;

    if (this.streamGridContainer) this.streamGridContainer.classList.add('hidden');
    if (this.streamFocusContainer) this.streamFocusContainer.classList.remove('hidden');

    if (this.focusPlayerName) this.focusPlayerName.textContent = accountId;
    if (this.focusPlayerSession) this.focusPlayerSession.textContent = `Sessão: ${sessionId.substring(0, 8)}...`;

    this.startFocusedStreamLoop();
  }

  closeStreamFocus() {
    this.isStreamFocusActive = false;
    this.focusedPlayerId = null;
    if (this.streamAnimationId) {
      cancelAnimationFrame(this.streamAnimationId);
      this.streamAnimationId = null;
    }

    if (this.streamFocusContainer) this.streamFocusContainer.classList.add('hidden');
    if (this.streamGridContainer) this.streamGridContainer.classList.remove('hidden');
  }

  startFocusedStreamLoop() {
    const frameImg = new Image();
    let isFetching = false;

    const render = () => {
      if (!this.isStreamFocusActive) return;

      const now = performance.now();
      if (!isFetching && (now - this.lastFrameTime >= 33)) { // Target ~30 FPS
        isFetching = true;
        frameImg.src = `/api/game/frame?t=${Date.now()}`;
        frameImg.onload = () => {
          if (this.streamCtx && this.isStreamFocusActive) {
            this.streamCtx.drawImage(frameImg, 0, 0, this.streamCanvas.width, this.streamCanvas.height);
            this.frameCount++;
            if (now - this.lastFrameTime >= 1000) {
              this.currentFps = Math.round((this.frameCount * 1000) / (now - this.lastFrameTime));
              this.frameCount = 0;
              if (this.focusStreamStats) {
                this.focusStreamStats.textContent = `${this.currentFps} FPS | 1080p | Transmissão Ativa`;
              }
            }
          }
          this.lastFrameTime = now;
          isFetching = false;
        };
        frameImg.onerror = () => {
          isFetching = false;
        };
      }

      this.streamAnimationId = requestAnimationFrame(render);
    };

    this.streamAnimationId = requestAnimationFrame(render);
  }

  // ── Operations & Actions ─────────────────────────────────────────
  async toggleServer() {
    const endpoint = this.state.isOnline ? '/api/admin/stop' : '/api/admin/start';
    try {
      await fetch(endpoint, { method: 'POST' });
      await this.fetchTelemetry();
    } catch (e) {
      alert('Erro ao alterar estado do servidor: ' + e.message);
    }
  }

  async restartServer() {
    if (!confirm('Deseja realizar a reinicialização coordenada do servidor?')) return;
    try {
      await fetch('/api/admin/restart', { method: 'POST' });
      await this.fetchTelemetry();
    } catch (e) {
      alert('Erro ao reiniciar: ' + e.message);
    }
  }

  async revokeSession(accountId) {
    if (!confirm(`Revogar a sessão do jogador ${accountId}?`)) return;
    try {
      await fetch('/api/session/takeover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId })
      });
      await this.fetchTelemetry();
    } catch {}
  }

  // ── Logs Stream ─────────────────────────────────────────────────
  async fetchLogs() {
    if (this.activeTab !== 'tab-logs') return;
    try {
      const res = await fetch('/api/admin/logs');
      const lines = await res.json();
      if (!Array.isArray(lines)) return;

      const filter = this.selectLogFilter?.value || 'ALL';
      const filtered = lines.filter(line => {
        if (filter === 'ALL') return true;
        if (filter === 'PLAYER') return line.includes('[PLAYER_');
        if (filter === 'QUEUE') return line.includes('[QUEUE_');
        if (filter === 'SECURITY') return line.includes('[SECURITY_') || line.includes('[GEOIP');
        if (filter === 'WARN') return line.includes('[WARN]') || line.includes('[ERROR]');
        return true;
      });

      this.terminalLogs.innerHTML = filtered.map(l => {
        let cls = 'info';
        if (l.includes('[WARN]')) cls = 'warn';
        else if (l.includes('[ERROR]')) cls = 'error';
        else if (l.includes('[SECURITY') || l.includes('[GEOIP')) cls = 'security';
        else if (l.includes('[PLAYER_')) cls = 'player';
        return `<div class="log-line ${cls}">${escapeHtml(l)}</div>`;
      }).join('');

      this.terminalLogs.scrollTop = this.terminalLogs.scrollHeight;
    } catch {}
  }

  // ── Settings .env Form ──────────────────────────────────────────
  async loadSettingsForm() {
    if (!this.settingsContainer) return;
    try {
      const res = await fetch('/api/admin/settings');
      const data = await res.json();
      const settings = data.settings || {};

      const fields = [
        { key: 'MAX_PLAYERS', label: 'Limite Máximo de Jogadores', type: 'number', hot: true, desc: 'Quantidade de jogadores simultâneos antes da fila de espera.' },
        { key: 'MAX_SESSIONS_PER_DEVICE', label: 'Limite de Abas por Dispositivo', type: 'number', hot: true, desc: 'Quantidade máxima de sessões do jogo por computador.' },
        { key: 'GEOIP_ENABLED', label: 'GeoIP Firewall Ativo', type: 'select', options: ['true', 'false'], hot: true, desc: 'Habilita ou desabilita a filtragem geográfica por país.' },
        { key: 'GEOIP_ALLOWED_COUNTRIES', label: 'Países Permitidos (ISO-2)', type: 'text', hot: true, desc: 'Códigos dos países autorizados (ex: BR ou BR,AR).' },
        { key: 'EXTERNAL_ACCESS_ENABLED', label: 'Acesso Externo / Cloudflare', type: 'select', options: ['true', 'false'], hot: true, desc: 'Ativa ou desativa o acesso externo (false = apenas LAN).' },
        { key: 'MAX_REQUESTS_PER_MINUTE', label: 'Rate Limit (Req/min por IP)', type: 'number', hot: true, desc: 'Limite de requisições por minuto antes do ban temporário.' },
        { key: 'BLOCK_DURATION', label: 'Duração do Ban de IP (segundos)', type: 'number', hot: true, desc: 'Tempo de bloqueio temporário aplicado a IPs maliciosos.' },
        { key: 'PORT', label: 'Porta HTTP Central', type: 'number', hot: false, desc: 'Porta principal de escuta (Requer reinicialização do servidor).' }
      ];

      this.settingsContainer.innerHTML = fields.map(f => `
        <div class="setting-group">
          <div class="setting-header">
            <label class="setting-label" for="set-${f.key}">${f.label}</label>
            <span class="setting-tag ${f.hot ? 'hot' : 'restart'}">${f.hot ? 'HOT RELOAD' : 'RESTART REQUIRED'}</span>
          </div>
          ${f.type === 'select' ? `
            <select class="setting-input" id="set-${f.key}" data-key="${f.key}">
              ${f.options.map(opt => `<option value="${opt}" ${String(settings[f.key]) === opt ? 'selected' : ''}>${opt}</option>`).join('')}
            </select>
          ` : `
            <input class="setting-input" type="${f.type}" id="set-${f.key}" data-key="${f.key}" value="${settings[f.key] || ''}">
          `}
          <span class="setting-desc">${f.desc}</span>
        </div>
      `).join('');
    } catch {}
  }

  async saveSettings() {
    const inputs = this.settingsContainer.querySelectorAll('.setting-input');
    const updated = {};
    inputs.forEach(inp => {
      const key = inp.getAttribute('data-key');
      updated[key] = inp.value;
    });

    try {
      const res = await fetch('/api/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated)
      });
      const data = await res.json();
      if (data.ok) {
        alert('Configurações salvas com sucesso! Parâmetros Hot Reload aplicados imediatamente.');
        this.fetchTelemetry();
      } else {
        alert('Erro ao salvar: ' + (data.error || 'Falha desconhecida'));
      }
    } catch (e) {
      alert('Erro na requisição: ' + e.message);
    }
  }

  startTelemetryLoop() {
    this.fetchTelemetry();
    setInterval(() => {
      if (!document.hidden) {
        this.fetchTelemetry();
      }
    }, 2000);
    setInterval(() => {
      if (!document.hidden && this.activeTab === 'tab-logs') {
        this.fetchLogs();
      }
    }, 2000);
  }
}

function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

window.addEventListener('DOMContentLoaded', () => {
  window.adminDashboard = new AdminDashboard();
});
