// public/js/ui/AionGameUiOverlay.js
// AION WEB ENGINE — Authentic UI Controller backed by WASM 0x80 Binary XML screens
// (UI_Login.xml, ui_serverselect.xml, UI_Select.xml, ui_game.xml) & AionProtocolClient.

function countXmlWidgets(node, stats = { windows: 0, buttons: 0, edits: 0, labels: 0 }) {
  if (!node || typeof node !== 'object') return stats;
  const tag = String(node.tag || '').toLowerCase();
  if (tag.includes('dialog') || tag.includes('window') || tag.includes('frame') || tag.includes('pane')) {
    stats.windows++;
  } else if (tag.includes('button')) {
    stats.buttons++;
  } else if (tag.includes('edit')) {
    stats.edits++;
  } else if (tag.includes('static') || tag.includes('text') || tag.includes('html')) {
    stats.labels++;
  }
  if (Array.isArray(node.children)) {
    for (const c of node.children) countXmlWidgets(c, stats);
  }
  return stats;
}

export class AionGameUiOverlay {
  constructor(options = {}) {
    this.wasm = options.wasmClient || null;
    this.protocol = options.protocolClient || null;
    this.scene = options.scene || null;
    this.uiScreens = options.uiScreens || {};
    this.externalMaterials = options.externalMaterials || [];
    this.xmlUiSummary = options.xmlUiSummary || { decodedFiles: 0, materialCount: 0 };

    this.root = typeof document !== 'undefined' ? document.getElementById('wasm-net-drawer') : null;
    this.toggleBtn = typeof document !== 'undefined' ? document.getElementById('wasm-net-toggle') : null;
    this.statusLine = typeof document !== 'undefined' ? document.getElementById('wasm-net-status') : null;
    this.userInput = typeof document !== 'undefined' ? document.getElementById('wasm-login-user') : null;
    this.passInput = typeof document !== 'undefined' ? document.getElementById('wasm-login-pass') : null;
    this.connectBtn = typeof document !== 'undefined' ? document.getElementById('wasm-login-connect') : null;
    this.disconnectBtn = typeof document !== 'undefined' ? document.getElementById('wasm-login-disconnect') : null;
    this.serverListEl = typeof document !== 'undefined' ? document.getElementById('wasm-server-list') : null;
    this.charListEl = typeof document !== 'undefined' ? document.getElementById('wasm-char-list') : null;
    this.chatLogEl = typeof document !== 'undefined' ? document.getElementById('wasm-chat-log') : null;
    this.chatInput = typeof document !== 'undefined' ? document.getElementById('wasm-chat-input') : null;
    this.chatSendBtn = typeof document !== 'undefined' ? document.getElementById('wasm-chat-send') : null;
    this.xmlMetaEl = typeof document !== 'undefined' ? document.getElementById('wasm-xml-meta') : null;

    this._bound = false;
    this.bind();
  }

  describeUiScreens() {
    const names = Object.keys(this.uiScreens || {});
    if (names.length === 0) return 'UI XML 0x80 em espera';
    const parts = names.map((k) => {
      const s = this.uiScreens[k];
      const w = countXmlWidgets(s.tree);
      return `${k}(${s.nodeCount}n/${w.buttons}b)`;
    });
    return parts.join(' ');
  }

  bind() {
    if (this._bound) return;
    this._bound = true;

    if (this.xmlMetaEl) {
      this.xmlMetaEl.textContent = this.describeUiScreens();
    }

    if (this.toggleBtn && this.root) {
      this.toggleBtn.addEventListener('click', () => {
        const open = this.root.style.display !== 'none';
        this.root.style.display = open ? 'none' : 'flex';
        this.toggleBtn.textContent = open ? 'Login / Rede 5.0' : 'Ocultar Rede 5.0';
      });
    }

    if (this.connectBtn) {
      this.connectBtn.addEventListener('click', async () => {
        if (!this.protocol) return;
        const username = this.userInput?.value?.trim() || 'player';
        const password = this.passInput?.value || 'password';
        this.appendChatLine('Sistema', `Conectando ao LoginServer (:2106) como ${username}...`);
        try {
          await this.protocol.connectLogin({ username, password });
        } catch (err) {
          this.appendChatLine('Erro', err?.message || 'Falha ao conectar');
        }
      });
    }

    if (this.disconnectBtn) {
      this.disconnectBtn.addEventListener('click', () => {
        this.protocol?.disconnect();
        if (this.serverListEl) this.serverListEl.textContent = '';
        if (this.charListEl) this.charListEl.textContent = '';
      });
    }

    const doSendChat = () => {
      if (!this.protocol || !this.chatInput) return;
      const msg = this.chatInput.value.trim();
      if (!msg) return;
      this.chatInput.value = '';
      if (!this.protocol.sendChat(msg, 0)) {
        this.appendChatLine('Chat', 'Conecte e entre no mundo (:7777) para enviar SM_MESSAGE.');
      } else {
        this.appendChatLine('Você', msg);
      }
    };

    if (this.chatSendBtn) {
      this.chatSendBtn.addEventListener('click', doSendChat);
    }
    if (this.chatInput) {
      this.chatInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          doSendChat();
        }
      });
    }
  }

  updateStatus(statusObj) {
    if (!this.statusLine) return;
    const phase = statusObj?.phase || 'DISCONNECTED';
    const detail = statusObj?.detail || '';
    this.statusLine.textContent = detail ? `${phase}: ${detail}` : phase;
  }

  renderServers(servers) {
    if (!this.serverListEl) return;
    this.serverListEl.textContent = '';
    for (const s of (servers || [])) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'wasm-hud-btn';
      btn.textContent = `#${s.id} [${s.online ? 'ON' : 'OFF'}] ${s.curPlayers}p (${s.charCount || 0}c)`;
      btn.addEventListener('click', () => {
        this.protocol?.selectServer(s.id);
      });
      this.serverListEl.appendChild(btn);
    }
  }

  renderCharacters(chars) {
    if (!this.charListEl) return;
    this.charListEl.textContent = '';
    for (const c of (chars || [])) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'wasm-hud-btn wasm-hud-btn-accent';
      btn.textContent = `${c.name || `#${c.objectId}`} Lv.${c.level || 1}`;
      btn.addEventListener('click', () => {
        this.protocol?.enterWorld(c.objectId);
      });
      this.charListEl.appendChild(btn);
    }
  }

  appendChatLine(sender, text) {
    if (!this.chatLogEl) return;
    const row = document.createElement('div');
    row.className = 'wasm-chat-line';
    row.textContent = sender ? `[${sender}] ${text}` : String(text || '');
    this.chatLogEl.appendChild(row);
    while (this.chatLogEl.children.length > 24) {
      this.chatLogEl.removeChild(this.chatLogEl.firstChild);
    }
    this.chatLogEl.scrollTop = this.chatLogEl.scrollHeight;
  }
}
