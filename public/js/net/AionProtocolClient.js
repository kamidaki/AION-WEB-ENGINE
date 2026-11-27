// public/js/net/AionProtocolClient.js
// Browser-Native AION Network Session Client
// Drives CryEngine WASM cryptographic state machines (Blowfish/RSA 'WEBP'/SM_KEY/Rolling-XOR)
// directly inside the browser over /ws/aion binary TCP relay.

import { WebCompatibilityAdapter, resolveEndpointHost } from './WebCompatibilityAdapter.js';

export class AionProtocolClient {
  constructor(wasmClient, options = {}) {
    this.wasm = wasmClient;
    this.ws = null;
    this.phase = 'DISCONNECTED'; // DISCONNECTED | LOGIN_CONNECTING | LOGIN_AUTH | SERVER_LIST | GAME_CONNECTING | CHAR_SELECT | IN_WORLD
    this.credentials = null;
    this.servers = [];
    this.characters = [];
    this.selectedServer = null;
    this.selectedChar = null;
    this.qunaBalance = null;
    this.autoEnterFirstChar = Boolean(options.autoEnterFirstChar);
    this.autoSelectServerId = options.autoSelectServerId || null;
    this.wsBaseUrl = options.wsBaseUrl || null;
    this.loginHost = options.loginHost || null;
    this.loginPort = options.loginPort || null;
    this.gameHost = options.gameHost || null;
    this.gamePortOverride = options.gamePort || null;
    this.compat = options.compatibilityAdapter || new WebCompatibilityAdapter({
      configuredHost: this.loginHost || '127.0.0.1',
      versionKey: options.versionKey || 'classic'
    });
    this._pingTimer = null;
    this._destroyed = false;

    this.onStatus = options.onStatus || (() => {});
    this.onServers = options.onServers || (() => {});
    this.onCharacters = options.onCharacters || (() => {});
    this.onCharacterCreated = options.onCharacterCreated || (() => {});
    this.onCharacterDeleted = options.onCharacterDeleted || (() => {});
    this.onPlayerSpawn = options.onPlayerSpawn || (() => {});
    this.onPlayerStats = options.onPlayerStats || (() => {});
    this.onWorldEntities = options.onWorldEntities || (() => {});
    this.onChatMessage = options.onChatMessage || (() => {});
    this.onQunaBalance = options.onQunaBalance || (() => {});
    this.onError = options.onError || (() => {});
    this._pendingCharacters = [];
    this.playerStats = null;
  }

  _buildWsUrl(target, host, port) {
    const base = this.wsBaseUrl
      || (typeof window !== 'undefined'
        ? `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws/aion`
        : 'ws://127.0.0.1:3000/ws/aion');
    const url = new URL(base);
    url.searchParams.set('target', target);
    if (host) url.searchParams.set('host', host);
    if (port) url.searchParams.set('port', String(port));
    return url.toString();
  }

  _setPhase(phase, detail = '') {
    this.phase = phase;
    this.onStatus({
      phase,
      detail,
      net: this.wasm?.getNetStatus?.() || null
    });
  }

  _sendFrame(frame) {
    if (!frame || frame.byteLength < 2) return false;
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(frame);
      return true;
    }
    return false;
  }

  _sendOrError(frame) {
    const ok = this._sendFrame(frame);
    if (!ok) {
      this.onError('Conexão com o servidor encerrada. Faça login novamente.');
      return false;
    }
    return true;
  }

  _clearTimers() {
    if (this._pingTimer) {
      clearInterval(this._pingTimer);
      this._pingTimer = null;
    }
  }

  _startPingTimer() {
    this._clearTimers();
    this._pingTimer = setInterval(() => {
      if (this.phase === 'CHAR_SELECT' || this.phase === 'IN_WORLD') {
        const pingFrame = this.wasm?.gameBuildPing?.();
        if (pingFrame) this._sendFrame(pingFrame);
      }
    }, 25000);
    if (this._pingTimer.unref) this._pingTimer.unref();
  }

  disconnect() {
    this._clearTimers();
    this.characters = [];
    this._pendingCharacters = [];
    this.selectedChar = null;
    this.playerStats = null;
    this.selectedTarget = null;
    if (this.ws) {
      const s = this.ws;
      this.ws = null;
      try { s.close(1000, 'Client disconnect'); } catch {}
    }
    this._setPhase('DISCONNECTED', 'Desconectado');
  }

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
  }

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
  }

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
    } else if (ev.type === 'SM_LOGIN_FAIL' || ev.type === 'SM_PLAY_FAIL') {
      this.onError(`${ev.type} reason=${ev.reason}`);
      this._setPhase('DISCONNECTED', `${ev.type} (código ${ev.reason})`);
    } else if (ev.type === 'SM_SERVER_LIST') {
      this.servers = this.compat.normalizeServerList(
        Array.isArray(ev.servers) ? ev.servers : [],
        this.loginHost || this.compat.configuredHost
      );
      this._setPhase('SERVER_LIST', `${this.servers.length} servidor(es) disponível(is)`);
      this.onServers(this.servers);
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
      this.connectGame({ host: target.host, port: target.port });
    }
  }

  selectServer(serverId) {
    if (!this.wasm?.initialized) return false;
    return this._sendOrError(this.wasm.loginBuildPlay(serverId));
  }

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

  connectGame({ host = null, port = null } = {}) {
    this._clearTimers();
    if (this.ws) {
      const prev = this.ws;
      this.ws = null;
      try { prev.close(1000, 'Switching to GameServer'); } catch {}
    }
    this.wasm.resetGameNet();
    this.characters = [];
    this._pendingCharacters = [];
    this.selectedChar = null;
    this.playerStats = null;
    this.selectedTarget = null;
    const effectivePort = port || this.gamePortOverride;
    const wsUrl = this._buildWsUrl('game', host || this.gameHost, effectivePort);
    this._setPhase('GAME_CONNECTING', `Conectando ao GameServer (:${effectivePort || '?'})...`);

    return new Promise((resolve, reject) => {
      const WSImpl = globalThis.WebSocket;
      const ws = new WSImpl(wsUrl);
      ws.binaryType = 'arraybuffer';
      this.ws = ws;
      let settled = false;

      ws.onopen = () => {
        if (!settled) { settled = true; resolve(true); }
      };

      ws.onerror = () => {
        const msg = 'Falha na conexão WebSocket com GameServer';
        this.onError(msg);
        if (!settled) { settled = true; reject(new Error(msg)); }
      };

      ws.onmessage = (evt) => {
        if (typeof evt.data === 'string') {
          this._handleProxyControl(evt.data, 'game');
          return;
        }
        const buf = evt.data instanceof ArrayBuffer ? new Uint8Array(evt.data) : new Uint8Array(evt.data);
        if (buf.byteLength < 2) return;
        this._handleGamePacket(buf.subarray(2));
      };

      ws.onclose = () => {
        this._clearTimers();
        if (this.ws === ws) {
          this.ws = null;
          this._setPhase('DISCONNECTED', 'Sessão GameServer encerrada');
        }
      };
    });
  }

  _handleGamePacket(body) {
    const res = this.wasm.gameDecryptServerPacket(body);
    if (!res.ok || !res.event) return;
    const ev = res.event;

    if (ev.type === 'SM_KEY') {
      this._sendFrame(this.wasm.gameBuildVersionCheck());
    } else if (ev.type === 'SM_VERSION_CHECK') {
      if (ev.ok) {
        this._sendFrame(this.wasm.gameBuildL2AuthCheck());
      } else {
        this.onError('GameServer rejeitou protocolo/versão');
      }
    } else if (ev.type === 'SM_L2AUTH_LOGIN_CHECK') {
      if (ev.ok) {
        this._sendFrame(this.wasm.gameBuildCharacterList());
      } else {
        this.onError('GameServer falhou autenticação L2Auth');
      }
    } else if (ev.type === 'SM_CHARACTER_LIST') {
      const page = Array.isArray(ev.characters) ? ev.characters : [];
      if (ev.listType === 0) {
        this._pendingCharacters = [...page];
        // Live GameServer-GameForge always sends page listType=0 followed by final listType=2
        if (page.length === 0) return;
      } else {
        this._pendingCharacters = [...(this._pendingCharacters || []), ...page];
      }
      if (ev.listType === 1) return;
      this.characters = this._pendingCharacters || [];
      this._setPhase('CHAR_SELECT', `${this.characters.length} personagem(ns)`);
      this._startPingTimer();
      this.onCharacters(this.characters);
      if (this.autoEnterFirstChar && this.characters.length > 0) {
        this.enterWorld(this.characters[0].objectId);
      }
    } else if (ev.type === 'SM_CREATE_CHARACTER') {
      if (ev.code === 0 && ev.character) {
        this.characters = [...(this.characters || []), ev.character];
        this.onCharacters(this.characters);
      }
      this.onCharacterCreated(ev);
    } else if (ev.type === 'SM_DELETE_CHARACTER') {
      if (ev.objectId) {
        this.characters = (this.characters || []).filter((c) => c.objectId !== ev.objectId);
        this.onCharacters(this.characters);
      }
      this.onCharacterDeleted(ev);
    } else if (ev.type === 'SM_STATS_INFO') {
      this.playerStats = ev;
      this.onPlayerStats(ev);
    } else if (ev.type === 'SM_STATUPDATE_HP') {
      this.playerStats = { ...(this.playerStats || {}), hp: ev.hp, maxHp: ev.maxHp };
      this.onPlayerStats(this.playerStats);
    } else if (ev.type === 'SM_STATUPDATE_MP') {
      this.playerStats = { ...(this.playerStats || {}), mp: ev.mp, maxMp: ev.maxMp };
      this.onPlayerStats(this.playerStats);
    } else if (ev.type === 'SM_STATUPDATE_DP') {
      this.playerStats = { ...(this.playerStats || {}), dp: ev.dp };
      this.onPlayerStats(this.playerStats);
    } else if (ev.type === 'SM_STATUPDATE_EXP') {
      this.playerStats = { ...(this.playerStats || {}), exp: ev.exp, maxExp: ev.maxExp, recoverableExp: ev.recoverableExp };
      this.onPlayerStats(this.playerStats);
    } else if (ev.type === 'SM_TELEPORT_LOC') {
      this._setPhase('IN_WORLD', `Teletransportando (Mapa ${ev.worldId})...`);
      this.onPlayerSpawn(ev);
    } else if (ev.type === 'SM_POSITION' || ev.type === 'SM_FORCED_MOVE') {
      if (this.selectedChar && ev.objectId === this.selectedChar.objectId) {
        this.onServerPositionCorrection?.(ev);
      } else {
        const world = this.wasm.getWorldEntities();
        this.onWorldEntities(world.entities, ev);
      }
    } else if (ev.type === 'SM_TARGET_SELECTED' || ev.type === 'SM_TARGET_UPDATE') {
      if (ev.type === 'SM_TARGET_SELECTED') {
        this.selectedTarget = ev.objectId ? ev : null;
      } else if (this.selectedChar && ev.playerObjectId === this.selectedChar.objectId) {
        this.selectedTarget = ev.targetObjectId ? { ...(this.selectedTarget || {}), objectId: ev.targetObjectId } : null;
      }
      this.onTargetChanged?.(this.selectedTarget, ev);
    } else if (ev.type === 'SM_PLAYER_SPAWN') {
      this._setPhase('IN_WORLD', `Em jogo (Mapa ${ev.worldId})`);
      this._sendFrame(this.wasm.gameBuildLevelReady());
      this._startPingTimer();
      this.onPlayerSpawn(ev);
    } else if (
      ev.type === 'SM_PLAYER_INFO' ||
      ev.type === 'SM_UPDATE_PLAYER_APPEARANCE' ||
      ev.type === 'SM_NPC_INFO' ||
      ev.type === 'SM_MOVE' ||
      ev.type === 'SM_DELETE'
    ) {
      const world = this.wasm.getWorldEntities();
      this.onWorldEntities(world.entities, ev);
    } else if (ev.type === 'SM_SYSTEM_MESSAGE') {
      const rawMsg = this.wasm.lookupStringById?.(ev.msgId) || '';
      const formatted = rawMsg ? this.wasm.fixupText(rawMsg) : `[SysMsg #${ev.msgId}]`;
      this.onChatMessage({
        chatType: ev.chatType ?? 25,
        senderObjectId: ev.senderObjectId || 0,
        senderName: '',
        message: formatted
      });
    } else if (ev.type === 'SM_MESSAGE') {
      const cleanText = this.wasm.fixupText(ev.message || '');
      this.onChatMessage({
        chatType: ev.chatType || 0,
        senderObjectId: ev.senderObjectId || 0,
        senderName: ev.senderName || '',
        message: cleanText
      });
    } else if (ev.type === 'SM_QUNA_BALANCE') {
      const state = this.compat.applyServerEvent(ev);
      this.qunaBalance = state;
      this.onQunaBalance(state);
    }
  }

  enterWorld(objectId) {
    if (!this.wasm?.initialized) return false;
    this.selectedChar = this.characters.find((c) => c.objectId === objectId) || { objectId };
    return this._sendOrError(this.wasm.gameBuildEnterWorld(objectId));
  }

  createCharacter({ charName, gender = 1, race = 0, classId = 1, heightPercent = 100 } = {}) {
    if (!this.wasm?.initialized) return false;
    return this._sendOrError(
      this.wasm.gameBuildCreateCharacter({
        accountName: this.credentials?.username || '',
        charName,
        gender,
        race,
        classId,
        heightPercent
      })
    );
  }

  deleteCharacter(objectId) {
    if (!this.wasm?.initialized) return false;
    return this._sendOrError(this.wasm.gameBuildDeleteCharacter(objectId));
  }

  sendMove(x, y, z, heading = 0, mask = 0xE0) {
    if (this.phase !== 'IN_WORLD') return false;
    return this._sendFrame(this.wasm.gameBuildMove(x, y, z, heading, mask, x, y, z));
  }

  sendTargetSelect(objectId, selectTargetOfTarget = false) {
    if (this.phase !== 'IN_WORLD') return false;
    return this._sendFrame(this.wasm.gameBuildTargetSelect(objectId >>> 0, selectTargetOfTarget));
  }

  sendChat(utf8Message, chatType = 0) {
    if (this.phase !== 'IN_WORLD' || !utf8Message) return false;
    return this._sendFrame(this.wasm.gameBuildChat(chatType, String(utf8Message)));
  }
}
