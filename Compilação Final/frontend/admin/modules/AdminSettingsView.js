// frontend/admin/modules/AdminSettingsView.js
// Dynamic .env settings form generator and hot-reload persistence handler.

import { escapeHtml } from './AdminTablesView.js';

export const adminSettingsMethods = {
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
  },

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

};
