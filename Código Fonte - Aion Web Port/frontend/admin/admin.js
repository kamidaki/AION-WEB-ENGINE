// public/admin/admin.js
// AION WEB PORT — Painel Administrativo & Telemetria
// AION WEB ENGINE — Operational Dashboard & Session Governance

class AdminDashboard {
  constructor() {
    this.activeTab = 'tab-overview';
    this.analyticsHistory = [];

    const params = new URLSearchParams(window.location.search);
    const urlToken = params.get('token');
    if (urlToken) {
      localStorage.setItem('aion_admin_token', urlToken);
    }

    this.state = {
      isOnline: false,
      cpu: 0,
      ramMb: 0,
      activeSessions: 0,
      queueCount: 0,
      maxPlayers: 100,
      stateName: 'STOPPED',
      detailedSessions: [],
      workers: []
    };

    this.initElements();
    this.bindEvents();
    this.startTelemetryLoop();

    const hash = window.location.hash.replace('#', '');
    if (hash && document.getElementById(hash)) {
      this.switchTab(hash);
    }
  }

  _getAdminHeaders(extra = {}) {
    const token = localStorage.getItem('aion_admin_token') || '';
    const headers = { ...extra };
    if (token) {
      headers['X-Aion-Admin-Token'] = token;
    }
    return headers;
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
    this.lblGeoipStatus = document.getElementById('lbl-geoip-status');
    this.lblExtAccess = document.getElementById('lbl-ext-access');
    this.lblUptime = document.getElementById('lbl-uptime');
    this.lblPreloading = document.getElementById('lbl-preloading');
    this.dockBadgePlayers = document.getElementById('dock-badge-players');
    this.dockBadgeQueue = document.getElementById('dock-badge-queue');

    // Tables & Logs
    this.tbodyPlayers = document.getElementById('tbody-players');
    this.tbodyQueue = document.getElementById('tbody-queue');
    this.tbodyProcesses = document.getElementById('tbody-processes');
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

    if (tabId === 'tab-overview' || tabId === 'tab-settings' || tabId === 'tab-network' || tabId === 'tab-security') {
      this.loadSettingsForm(tabId === 'tab-settings');
    }
  }

  async fetchTelemetry() {
    try {
      const res = await fetch('/api/admin/metrics', { headers: this._getAdminHeaders() });
      if (!res.ok) return;
      const data = await res.json();
      this.updateUI(data);
    } catch {}
  }

  updateUI(data) {
    const serverState = String(data.serverState || 'READY').toUpperCase();
    const isOnline = Boolean(data.ok && serverState !== 'STOPPED' && serverState !== 'ERROR');
    this.state.isOnline = isOnline;
    this.state.serverState = serverState;
    this.state.activeSessions = data.activeSessions || 0;
    this.state.maxPlayers = data.maxPlayers || 100;
    this.state.queueCount = data.queueCount || 0;
    this.state.detailedSessions = Array.isArray(data.detailedSessions) ? data.detailedSessions : [];
    this.state.workers = [];

    // Status Badges & Pills
    if (this.badgeStatus) {
      this.badgeStatus.textContent = isOnline ? 'ONLINE' : (serverState === 'ERROR' ? 'ERRO' : 'OFFLINE');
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
    const cpuValNum = Number(data.processTree?.cpuPercent || 0);
    const cpuVal = cpuValNum.toFixed(1);
    const ramVal = Math.round((data.processTree?.ramBytes || data.memory?.rss || 0) / (1024 * 1024));
    const netKbps = Number(data.networkTotalKbps || 0);

    if (this.valCpu) this.valCpu.textContent = `${cpuVal}%`;
    if (this.barCpu) this.barCpu.style.width = `${Math.min(100, cpuValNum * 2)}%`;
    if (this.valRam) this.valRam.textContent = `${ramVal} MB`;
    if (this.barRam) this.barRam.style.width = `${Math.min(100, (ramVal / 2048) * 100)}%`;
    if (this.valPlayers) this.valPlayers.textContent = this.state.activeSessions;
    if (this.barPlayers) this.barPlayers.style.width = `${Math.min(100, (this.state.activeSessions / Math.max(1, this.state.maxPlayers)) * 100)}%`;

    if (this.valNet) {
      this.valNet.textContent = netKbps >= 1024
        ? `${(netKbps / 1024).toFixed(2)} MB/s`
        : `${netKbps.toFixed(1)} KB/s`;
    }
    if (this.barNet) {
      this.barNet.style.width = `${Math.min(100, (netKbps / 5120) * 100)}%`;
    }

    if (this.dockBadgePlayers) this.dockBadgePlayers.textContent = this.state.activeSessions;
    if (this.dockBadgeQueue) this.dockBadgeQueue.textContent = this.state.queueCount;

    if (this.lblMaxPlayers) this.lblMaxPlayers.textContent = this.state.maxPlayers;
    if (this.lblSlotsFree) this.lblSlotsFree.textContent = Math.max(0, this.state.maxPlayers - this.state.activeSessions);
    if (this.lblQueueCount) this.lblQueueCount.textContent = this.state.queueCount;
    if (this.lblUptime) this.lblUptime.textContent = `${data.uptimeSeconds || 0}s`;
    if (this.lblState) {
      this.lblState.textContent = serverState;
      this.lblState.className = `tag ${isOnline ? 'green' : 'state-tag'}`;
    }
    if (this.lblPreloading) {
      if (isOnline) {
        this.lblPreloading.textContent = 'WASM / WEBGPU ATIVO';
        this.lblPreloading.className = 'tag green';
      } else {
        this.lblPreloading.textContent = 'AGUARDANDO ATIVAÇÃO';
        this.lblPreloading.className = 'tag';
      }
    }

    // Update Process Table dynamically (Launcher + Node.js HTTP/WS + Browser Engine)
    this.renderProcessesTable(data, cpuVal, ramVal);

    // Update Players & Queue Tables
    if (Array.isArray(data.detailedSessions)) {
      this.renderPlayersTable(data.detailedSessions);
    }
    if (Array.isArray(data.detailedQueue)) {
      this.renderQueueTable(data.detailedQueue);
    }

    // Analytics rolling chart
    this.analyticsHistory.push({ cpu: cpuValNum, netKbps });
    if (this.analyticsHistory.length > 30) this.analyticsHistory.shift();
    if (this.activeTab === 'tab-analytics') {
      this.renderAnalyticsChart();
    }
  }

  renderProcessesTable(data, cpuVal, ramVal) {
    if (!this.tbodyProcesses) return;
    const nodePid = data.processTree?.nodePid || '-';
    const workers = Array.isArray(data.processTree?.workers) ? data.processTree.workers : [];

    let rows = `
      <tr>
        <td><strong>Aion Web Engine.exe</strong></td>
        <td id="proc-launcher-pid">Desktop</td>
        <td>Launcher GUI Desktop & Monitor</td>
        <td id="proc-launcher-cpu">-</td>
        <td id="proc-launcher-ram">-</td>
        <td><span class="tag green">ATIVO</span></td>
      </tr>
      <tr>
        <td><strong>node.exe</strong></td>
        <td id="proc-node-pid">${escapeHtml(String(nodePid))}</td>
        <td>Central HTTP/WS Server Gateway</td>
        <td id="proc-node-cpu">${cpuVal}%</td>
        <td id="proc-node-ram">${ramVal} MB</td>
        <td><span class="tag green">ATIVO</span></td>
      </tr>
    `;

    rows += `
      <tr>
        <td><strong>Web Client (WASM/WebGPU)</strong></td>
        <td id="proc-aion-pid">-</td>
        <td>AION WEB ENGINE Local no Navegador (${this.state.activeSessions} sessões)</td>
        <td id="proc-aion-cpu">-</td>
        <td id="proc-aion-ram">-</td>
        <td id="proc-aion-status"><span class="tag green">NATIVO WEB</span></td>
      </tr>
    `;

    this.tbodyProcesses.innerHTML = rows;
  }

  renderAnalyticsChart() {
    const svg = document.getElementById('analytics-chart');
    if (!svg || this.analyticsHistory.length < 2) return;
    const n = this.analyticsHistory.length;
    const maxNet = Math.max(100, ...this.analyticsHistory.map(p => p.netKbps));
    const netPts = this.analyticsHistory.map((p, i) => {
      const x = Math.round((i / (n - 1)) * 800);
      const y = Math.round(185 - Math.min(1, p.netKbps / maxNet) * 160);
      return `${x},${y}`;
    }).join(' ');
    const cpuPts = this.analyticsHistory.map((p, i) => {
      const x = Math.round((i / (n - 1)) * 800);
      const y = Math.round(185 - Math.min(1, p.cpu / 100) * 160);
      return `${x},${y}`;
    }).join(' ');
    svg.innerHTML = `
      <polyline fill="none" stroke="#00d2ff" stroke-width="2" points="${netPts}"/>
      <polyline fill="none" stroke="#eab308" stroke-width="2" points="${cpuPts}"/>
    `;
  }

  renderPlayersTable(sessions) {
    if (!this.tbodyPlayers) return;
    const countEl = document.getElementById('players-table-count');
    if (countEl) countEl.textContent = `${sessions.length} Jogadores`;

    if (sessions.length === 0) {
      this.tbodyPlayers.innerHTML = '<tr><td colspan="7" class="empty-row">Nenhum jogador conectado no momento.</td></tr>';
      return;
    }

    this.tbodyPlayers.innerHTML = sessions.map(s => {
      const worker = this.state.workers.find(w => w.sessionId === s.sessionId);
      const pidNote = worker?.pid ? ` (PID ${worker.pid})` : '';
      return `
        <tr>
          <td><strong>${escapeHtml(String(s.accountId || '-'))}</strong><small>${escapeHtml(pidNote)}</small></td>
          <td>${escapeHtml(String(s.ip || '-'))}</td>
          <td><span class="tag green">${escapeHtml(String(s.country || 'BR'))}</span></td>
          <td>${escapeHtml(s.deviceId ? s.deviceId.substring(0, 10) + '...' : '-')}</td>
          <td>${escapeHtml(String(s.browser || '-'))} (${escapeHtml(String(s.os || '-'))})</td>
          <td>${Number(s.onlineDurationSec || 0)}s</td>
          <td>
            <button class="btn-action small secondary btn-revoke-player" data-account="${escapeHtml(String(s.accountId || ''))}">Desconectar</button>
          </td>
        </tr>
      `;
    }).join('');

    this.tbodyPlayers.querySelectorAll('.btn-revoke-player').forEach(btn => {
      btn.addEventListener('click', () => this.revokeSession(btn.getAttribute('data-account')));
    });
  }

  renderQueueTable(queueList) {
    if (!this.tbodyQueue) return;
    const countEl = document.getElementById('queue-table-count');
    if (countEl) countEl.textContent = `${queueList.length} em Espera`;

    if (queueList.length === 0) {
      this.tbodyQueue.innerHTML = '<tr><td colspan="7" class="empty-row">Nenhum jogador na fila de espera.</td></tr>';
      return;
    }

    this.tbodyQueue.innerHTML = queueList.map((q, idx) => `
      <tr>
        <td>#${q.position || idx + 1}</td>
        <td><code>${escapeHtml(String(q.ticketId || '-'))}</code></td>
        <td><strong>${escapeHtml(String(q.accountId || '-'))}</strong></td>
        <td>${Number(q.waitDurationSec ?? q.waitingSec ?? 0)}s</td>
        <td>${Number(q.estimatedWaitSec || 0)}s</td>
        <td><span class="tag yellow">${escapeHtml(String(q.status || 'WAITING'))}</span></td>
        <td>
          <button class="btn-action small primary btn-connect-queue" data-ticket="${escapeHtml(String(q.ticketId || ''))}">Conectar Agora</button>
        </td>
      </tr>
    `).join('');

    this.tbodyQueue.querySelectorAll('.btn-connect-queue').forEach(btn => {
      btn.addEventListener('click', () => this.connectQueueTicket(btn.getAttribute('data-ticket')));
    });
  }

  // ── Operations & Actions ─────────────────────────────────────────
  async toggleServer() {
    const endpoint = this.state.isOnline ? '/api/admin/stop' : '/api/admin/start';
    try {
      const res = await fetch(endpoint, { method: 'POST', headers: this._getAdminHeaders() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        alert('Falha ao alterar estado do servidor: ' + (data.error || data.message || `HTTP ${res.status}`));
      }
      await this.fetchTelemetry();
    } catch (e) {
      alert('Erro ao alterar estado do servidor: ' + e.message);
    }
  }

  async restartServer() {
    if (!confirm('Deseja realizar a reinicialização coordenada do servidor?')) return;
    try {
      const res = await fetch('/api/admin/restart', { method: 'POST', headers: this._getAdminHeaders() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        alert('Falha ao reiniciar: ' + (data.error || data.message || `HTTP ${res.status}`));
      }
      await this.fetchTelemetry();
    } catch (e) {
      alert('Erro ao reiniciar: ' + e.message);
    }
  }

  async revokeSession(accountId) {
    if (!accountId || !confirm(`Desconectar com segurança o jogador ${accountId}?`)) return;
    try {
      const res = await fetch('/api/admin/players/disconnect', {
        method: 'POST',
        headers: this._getAdminHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ accountId })
      });
      const data = await res.json();
      if (!data.ok) {
        alert('Falha ao desconectar: ' + (data.error || data.message || 'Erro'));
      }
      await this.fetchTelemetry();
    } catch (e) {
      alert('Erro na requisição: ' + e.message);
    }
  }

  async connectQueueTicket(ticketId) {
    if (!ticketId) return;
    try {
      const res = await fetch('/api/admin/queue/connect', {
        method: 'POST',
        headers: this._getAdminHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ ticketId })
      });
      const data = await res.json();
      if (!data.ok) {
        alert('Falha ao liberar vaga: ' + (data.error || data.message || 'Erro'));
      }
      await this.fetchTelemetry();
    } catch (e) {
      alert('Erro ao conectar ticket da fila: ' + e.message);
    }
  }

  // ── Logs Stream ─────────────────────────────────────────────────
  async fetchLogs() {
    if (this.activeTab !== 'tab-logs') return;
    try {
      const res = await fetch('/api/admin/logs', { headers: this._getAdminHeaders() });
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

  // ── Settings .env Form & Network/Security Labels ────────────────
  async loadSettingsForm(renderForm = true) {
    try {
      const res = await fetch('/api/admin/settings', { headers: this._getAdminHeaders() });
      if (!res.ok) return;
      const data = await res.json();
      const settings = data.settings || {};

      // Sync Overview, Network & Security summary panels with real backend configuration
      const geoActive = String(settings.GEOIP_ENABLED) === 'true';
      const countries = settings.GEOIP_ALLOWED_COUNTRIES || 'BR';
      const extEnabled = String(settings.EXTERNAL_ACCESS_ENABLED) === 'true';
      if (this.lblGeoipStatus) {
        this.lblGeoipStatus.textContent = geoActive ? `ATIVO (${countries})` : 'DESATIVADO';
        this.lblGeoipStatus.className = `tag ${geoActive ? 'green' : 'state-tag'}`;
      }
      if (this.lblExtAccess) {
        this.lblExtAccess.textContent = extEnabled ? 'EXTERNO + LAN' : 'LAN APENAS';
        this.lblExtAccess.className = `tag ${extEnabled ? 'green' : 'yellow'}`;
      }
      const elCountries = document.getElementById('net-allowed-countries');
      const elBlocked = document.getElementById('net-blocked-countries');
      const elUnknown = document.getElementById('net-allow-unknown');
      const elAccess = document.getElementById('net-access-mode');
      const elCf = document.getElementById('net-cloudflare-status');
      const elProxies = document.getElementById('net-trusted-proxies');
      const elWhitelist = document.getElementById('net-whitelist-count');
      const elBlacklist = document.getElementById('net-blacklist-count');
      const elRate = document.getElementById('sec-rate-limit');
      const elWsLimit = document.getElementById('sec-ws-limit');
      const elMaxConn = document.getElementById('sec-max-conn');
      const elBan = document.getElementById('sec-ban-duration');
      if (elCountries) elCountries.textContent = countries || 'Todos';
      if (elBlocked) elBlocked.textContent = settings.GEOIP_BLOCKED_COUNTRIES || 'Nenhum';
      if (elUnknown) elUnknown.textContent = String(settings.GEOIP_ALLOW_UNKNOWN_COUNTRY) === 'true' ? 'Permitidos' : 'Bloqueados';
      if (elAccess) elAccess.textContent = extEnabled ? 'EXTERNO + LAN' : 'LAN APENAS';
      if (elCf) elCf.textContent = extEnabled ? (settings.CLOUDFLARE_CUSTOM_DOMAIN || 'Ativo') : 'Desativado';
      if (elProxies) elProxies.textContent = `${settings.TRUSTED_PROXY_COUNT ?? 17} CIDRs Ativos`;
      if (elWhitelist) elWhitelist.textContent = `${settings.IP_WHITELIST_COUNT ?? 0} IPs / Faixas`;
      if (elBlacklist) elBlacklist.textContent = `${settings.IP_BLACKLIST_COUNT ?? 0} IPs / Faixas`;
      if (elRate) elRate.textContent = `${settings.MAX_REQUESTS_PER_MINUTE || 240} req/min`;
      if (elWsLimit) elWsLimit.textContent = `${settings.WEBSOCKET_RATE_LIMIT || 60} msg/s`;
      if (elMaxConn) elMaxConn.textContent = `${settings.MAX_CONNECTIONS_PER_IP || 20} Conexões`;
      if (elBan) elBan.textContent = `${settings.BLOCK_DURATION || 300} segundos`;

      if (!renderForm || !this.settingsContainer) return;

      const fields = [
        { key: 'MAX_PLAYERS', label: 'Limite Máximo de Jogadores', type: 'number', hot: true, desc: 'Quantidade de jogadores simultâneos antes da fila de espera.' },
        { key: 'MAX_SESSIONS_PER_DEVICE', label: 'Limite de Abas por Dispositivo', type: 'number', hot: true, desc: 'Quantidade máxima de sessões do jogo por computador.' },
        { key: 'AION_SESSION_LEASE_MS', label: 'Lease da Sessão (ms)', type: 'number', hot: true, desc: 'Tempo máximo sem heartbeat antes de liberar vaga.' },
        { key: 'GEOIP_ENABLED', label: 'GeoIP Firewall Ativo', type: 'select', options: ['true', 'false'], hot: true, desc: 'Habilita ou desabilita a filtragem geográfica por país.' },
        { key: 'GEOIP_ALLOWED_COUNTRIES', label: 'Países Permitidos (ISO-2)', type: 'text', hot: true, desc: 'Códigos dos países autorizados (ex: BR ou BR,AR).' },
        { key: 'GEOIP_BLOCKED_COUNTRIES', label: 'Países Bloqueados (ISO-2)', type: 'text', hot: true, desc: 'Códigos dos países estritamente bloqueados (ex: CN,RU).' },
        { key: 'GEOIP_ALLOW_UNKNOWN_COUNTRY', label: 'Permitir Países Desconhecidos', type: 'select', options: ['false', 'true'], hot: true, desc: 'Permite ou bloqueia IPs cuja localização não pôde ser resolvida.' },
        { key: 'EXTERNAL_ACCESS_ENABLED', label: 'Acesso Externo / Cloudflare', type: 'select', options: ['true', 'false'], hot: true, desc: 'Ativa ou desativa o acesso externo (false = apenas LAN).' },
        { key: 'ADMIN_ACCESS_LAN_ONLY', label: 'Administração Restrita à LAN', type: 'select', options: ['true', 'false'], hot: true, desc: 'Restringe acesso administrativo sem token à rede local.' },
        { key: 'MAX_REQUESTS_PER_MINUTE', label: 'Rate Limit (Req/min por IP)', type: 'number', hot: true, desc: 'Limite de requisições por minuto antes do ban temporário.' },
        { key: 'WEBSOCKET_RATE_LIMIT', label: 'WebSocket Rate Limit (msg/s)', type: 'number', hot: true, desc: 'Limite de pacotes WebSocket por segundo por jogador.' },
        { key: 'MAX_CONNECTIONS_PER_IP', label: 'Máximo de Conexões por IP', type: 'number', hot: true, desc: 'Teto simultâneo de conexões TCP de um mesmo IP.' },
        { key: 'BLOCK_DURATION', label: 'Duração do Ban de IP (segundos)', type: 'number', hot: true, desc: 'Tempo de bloqueio temporário aplicado a IPs maliciosos.' },
        { key: 'AION_CLIENT_PATH', label: 'Diretório do Cliente Aion', type: 'text', hot: true, desc: 'Pasta raiz da instalação oficial do Aion Classic.' },
        { key: 'AION_SERVER_IP', label: 'IP do Servidor de Jogo (Emulator)', type: 'text', hot: true, desc: 'IP de conexão do servidor de autenticação/jogo.' },
        { key: 'AION_LOGIN_PORT', label: 'Porta de Login (Emulator)', type: 'number', hot: true, desc: 'Porta TCP do Login Server (padrão 2106).' },
        { key: 'AION_GAME_PORT', label: 'Porta do Game Server', type: 'number', hot: true, desc: 'Porta TCP do Game Server (padrão 7777).' },
        { key: 'LAN_CUSTOM_DOMAIN', label: 'Domínio Personalizado LAN', type: 'text', hot: true, desc: 'Nome DNS mDNS/Local exibido no painel.' },
        { key: 'CLOUDFLARE_CUSTOM_DOMAIN', label: 'Domínio Cloudflare Tunnel', type: 'text', hot: true, desc: 'Hostname público do túnel Cloudflare.' },
        { key: 'AION_TARGET_FPS', label: 'Taxa de Quadros Alvo (FPS)', type: 'number', hot: true, desc: 'Limite alvo de quadros da AION WEB ENGINE no navegador.' },
        { key: 'AION_DEFAULT_BACKEND', label: 'Backend Gráfico Padrão', type: 'select', options: ['AUTO', 'WEBGPU', 'WEBGL2'], hot: true, desc: 'API gráfica preferencial para novos clientes.' },
        { key: 'AION_DEFAULT_QUALITY', label: 'Qualidade Gráfica Padrão', type: 'select', options: ['HIGH', 'MEDIUM', 'LOW'], hot: true, desc: 'Qualidade padrão de renderização na viewport.' },
        { key: 'RENDER_SCALE', label: 'Escala de Renderização', type: 'text', hot: true, desc: 'Fator de escala do canvas WebGPU/WebGL2 (ex: 1.0 ou 0.75).' },
        { key: 'GRAPHICS_QUALITY_PRESET', label: 'Preset Gráfico', type: 'select', options: ['low', 'medium', 'high', 'ultra'], hot: true, desc: 'Perfil de qualidade de renderização.' },
        { key: 'AFK_IDLE_ENABLED', label: 'Modo Economia AFK Ativo', type: 'select', options: ['true', 'false'], hot: true, desc: 'Reduz taxa de renderização e silencia áudio quando inativo.' },
        { key: 'AFK_DISCONNECT_ENABLED', label: 'Desconexão Automática AFK', type: 'select', options: ['false', 'true'], hot: true, desc: 'Desconecta sessões ociosas para liberar vagas.' },
        { key: 'AFK_IDLE_TIMEOUT', label: 'Timeout AFK (segundos)', type: 'number', hot: true, desc: 'Segundos sem interação antes de entrar em modo AFK.' },
        { key: 'SYSTEM_MEMORY_LIMIT_GB', label: 'Limite de RAM do Job Object (GB)', type: 'number', hot: false, desc: 'Teto de memória do grupo de processos no Launcher.' },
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
            <input class="setting-input" type="${f.type}" id="set-${f.key}" data-key="${f.key}" value="${escapeHtml(String(settings[f.key] ?? ''))}">
          `}
          <span class="setting-desc">${f.desc}</span>
        </div>
      `).join('');
    } catch {}
  }

  async saveSettings() {
    if (!this.settingsContainer) return;
    const inputs = this.settingsContainer.querySelectorAll('.setting-input');
    const updated = {};
    inputs.forEach(inp => {
      const key = inp.getAttribute('data-key');
      updated[key] = inp.value;
    });

    try {
      const res = await fetch('/api/admin/settings', {
        method: 'POST',
        headers: this._getAdminHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(updated)
      });
      const data = await res.json();
      if (data.ok) {
        alert('Configurações salvas com sucesso! Parâmetros Hot Reload aplicados imediatamente.');
        await this.fetchTelemetry();
        await this.loadSettingsForm(false);
      } else {
        alert('Erro ao salvar: ' + (data.error || 'Falha desconhecida'));
      }
    } catch (e) {
      alert('Erro na requisição: ' + e.message);
    }
  }

  startTelemetryLoop() {
    this.fetchTelemetry();
    this.loadSettingsForm(false);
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
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

window.addEventListener('DOMContentLoaded', () => {
  window.adminDashboard = new AdminDashboard();
});
