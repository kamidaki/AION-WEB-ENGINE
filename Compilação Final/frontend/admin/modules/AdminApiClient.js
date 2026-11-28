// frontend/admin/modules/AdminApiClient.js
// Authenticated admin REST API client (telemetry, server lifecycle, player disconnect, queue promotion, logs).

import { escapeHtml } from './AdminTablesView.js';

export const adminApiMethods = {
  _getAdminHeaders(extra = {}) {
    const token = localStorage.getItem('aion_admin_token') || '';
    const headers = { ...extra };
    if (token) {
      headers['X-Aion-Admin-Token'] = token;
    }
    return headers;
  },


  async fetchTelemetry() {
    try {
      const res = await fetch('/api/admin/metrics', { headers: this._getAdminHeaders() });
      if (!res.ok) return;
      const data = await res.json();
      this.updateUI(data);
    } catch {}
  },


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
  },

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
  },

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
  },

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
  },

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
};
