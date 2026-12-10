// frontend/js/net/protocol/LoginProtocolHandler.js
// LoginServer handshake, proxy control, server list, and server selection.

import { resolveEndpointHost } from '../WebCompatibilityAdapter.js';

export const loginProtocolMethods = {
  async connectLogin({ username, password, loginHost = null, loginPort = null, gameHost = null, gamePort = null } = {}) {
    if (!this.wasm?.initialized) {
      await this.wasm.init();
    }
    this.disconnect();
    this.wasm.resetNetSystem();
    this.credentials = { username: String(username || ''), password: String(password || '') };
    if (loginHost) this.loginHost = resolveEndpointHost(loginHost, { configuredHost: this.compat.configuredHost });
    if (loginPort) this.loginPort = loginPort;
    if (gameHost) this.gameHost = resolveEndpointHost(gameHost, { configuredHost: this.compat.configuredHost });
    if (gamePort) this.gamePortOverride = gamePort;
    this.compat.configuredHost = this.loginHost || this.compat.configuredHost || '127.0.0.1';
    this.servers = [];
    this.characters = [];
    this.selectedServer = null;
    this.selectedChar = null;

    const wsUrl = this._buildWsUrl('login', this.loginHost, this.loginPort);
    this._setPhase('LOGIN_CONNECTING', 'Conectando ao LoginServer (:2106)...');

    return new Promise((resolve, reject) => {
      const WSImpl = globalThis.WebSocket;
      if (!WSImpl) {
        const err = new Error('WebSocket unavailable in environment');
        this.onError(err.message);
        reject(err);
        return;
      }
      const ws = new WSImpl(wsUrl);
      ws.binaryType = 'arraybuffer';
      this.ws = ws;
      let settled = false;

      ws.onopen = () => {
        if (!settled) { settled = true; resolve(true); }
      };

      ws.onerror = () => {
        const msg = 'Falha na conexão WebSocket com LoginServer';
        this.onError(msg);
        if (!settled) { settled = true; reject(new Error(msg)); }
      };

      ws.onmessage = (evt) => {
        if (typeof evt.data === 'string') {
          this._handleProxyControl(evt.data, 'login');
          return;
        }
        const buf = evt.data instanceof ArrayBuffer ? new Uint8Array(evt.data) : new Uint8Array(evt.data);
        if (buf.byteLength < 2) return;
        const body = buf.subarray(2);
        this._handleLoginPacket(body);
      };

      ws.onclose = () => {
        if (this.ws === ws && this.phase !== 'GAME_CONNECTING' && this.phase !== 'CHAR_SELECT' && this.phase !== 'IN_WORLD') {
          this.ws = null;
          this._setPhase('DISCONNECTED', 'Sessão LoginServer encerrada');
        }
      };
    });
  },

  _handleProxyControl(jsonText, stage) {
    try {
      const msg = JSON.parse(jsonText);
      if (msg.type === 'PROXY_ERROR') {
        this.onError(`${stage}: ${msg.message || msg.code}`);
        this._setPhase('DISCONNECTED', msg.message || msg.code);
      } else if (msg.type === 'PROXY_CONNECTED') {
        this._setPhase(stage === 'login' ? 'LOGIN_AUTH' : 'GAME_CONNECTING', `TCP conectado (${msg.host}:${msg.port})`);
      }
    } catch {}
  },

  _handleLoginPacket(body) {
    const res = this.wasm.loginDecryptServerPacket(body);
    if (!res.ok || !res.event) return;
    const ev = res.event;

    if (ev.type === 'SM_INIT') {
      this._setPhase('LOGIN_AUTH', `SM_INIT sid=${ev.sessionId}`);
      this._sendFrame(this.wasm.loginBuildAuthGG());
    } else if (ev.type === 'SM_AUTH_GG') {
      const u = this.credentials?.username || '';
      const p = this.credentials?.password || '';
      this._sendFrame(this.wasm.loginBuildLogin(u, p));
    } else if (ev.type === 'SM_LOGIN_OK') {
      this._setPhase('LOGIN_AUTH', `Autenticado (accountId=${ev.accountId})`);
      this._sendFrame(this.wasm.loginBuildServerList());
    } else if (ev.type === 'SM_LOGIN_FAIL') {
      this.onError(`${ev.type} reason=${ev.reason}`);
      this._setPhase('DISCONNECTED', `${ev.type} (código ${ev.reason})`);
    } else if (ev.type === 'SM_PLAY_FAIL') {
      this.onPlayFail(ev);
      this._setPhase('SERVER_LIST', `SM_PLAY_FAIL (código ${ev.reason})`);
    } else if (ev.type === 'SM_SERVER_LIST') {
      this.lastServerId = Number(ev.lastServer || 0);
      this.servers = this.compat.normalizeServerList(
        Array.isArray(ev.servers) ? ev.servers : [],
        this.loginHost || this.compat.configuredHost
      );
      this._setPhase('SERVER_LIST', `${this.servers.length} servidor(es) disponível(is)`);
      this.onServers(this.servers, { lastServerId: this.lastServerId });
      if (this.autoSelectServerId !== null && this.servers.length > 0) {
        const chosen = this.servers.find((s) => s.id === this.autoSelectServerId) || this.servers[0];
        if (chosen) this.selectServer(chosen.id);
      }
    } else if (ev.type === 'SM_PLAY_OK') {
      const target = this.compat.selectServer(this.servers, ev.serverId, {
        fallbackHost: this.loginHost || this.compat.configuredHost,
        gameHostOverride: this.gameHost,
        gamePortOverride: this.gamePortOverride,
        forcePortOverride: Boolean(this.gamePortOverride)
      });
      this.selectedServer = target.raw;
      this.connectGame({ host: target.host, port: target.port }).catch((err) => {
        this.onError?.(err?.message || 'Falha ao conectar ao GameServer.');
        this.onPlayFail?.({ reason: err?.code || 'GAME_CONNECT_FAILED', message: err?.message || '' });
      });
    }
  },

  selectServer(serverId) {
    if (!this.wasm?.initialized) return false;
    return this._sendOrError(this.wasm.loginBuildPlay(serverId));
  },

  returnToServerSelect() {
    if (this.credentials?.username && this.credentials?.password) {
      return this.connectLogin({
        username: this.credentials.username,
        password: this.credentials.password,
        loginHost: this.loginHost,
        loginPort: this.loginPort,
        gameHost: this.gameHost,
        gamePort: this.gamePortOverride
      });
    }
    return Promise.resolve(false);
  }

};
