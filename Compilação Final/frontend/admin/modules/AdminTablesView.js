// frontend/admin/modules/AdminTablesView.js
// Telemetry dashboard DOM updaters, analytics chart canvas, and process/players/queue tables.

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}


export const adminTablesMethods = {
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
  },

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
  },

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
  },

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
  },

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
};
