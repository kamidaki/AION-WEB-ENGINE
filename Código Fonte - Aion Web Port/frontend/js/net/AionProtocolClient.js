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
    this.lastServerId = 0;
    this.characters = [];
    this.maxCharacterSlots = 8;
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
    this.chatHost = options.chatHost || null;
    this.chatPort = options.chatPort || 10241;
    this.autoConnectChat = options.autoConnectChat !== false;
    this.chatWs = null;
    this.chatPhase = 'DISCONNECTED';
    this.chatTokenBytes = null;
    this.chatChannels = new Map();
    this._chatReqSeq = 1;
    this._chatPingTimer = null;
    this.compat = options.compatibilityAdapter || new WebCompatibilityAdapter({
      configuredHost: this.loginHost || '127.0.0.1',
      versionKey: options.versionKey || 'classic'
    });
    this._pingTimer = null;
    this._destroyed = false;

    this.onStatus = options.onStatus || (() => {});
    this.onServers = options.onServers || (() => {});
    this.onPlayFail = options.onPlayFail || (() => {});
    this.onPasskeyPrompt = options.onPasskeyPrompt || (() => {});
    this.onNicknameCheck = options.onNicknameCheck || (() => {});
    this.onCharacters = options.onCharacters || (() => {});
    this.onCharacterCreated = options.onCharacterCreated || (() => {});
    this.onCharacterDeleted = options.onCharacterDeleted || (() => {});
    this.onPlayerSpawn = options.onPlayerSpawn || (() => {});
    this.onPlayerStats = options.onPlayerStats || (() => {});
    this._hasWorldEntitiesListener = typeof options.onWorldEntities === 'function';
    this.onWorldEntities = options.onWorldEntities || (() => {});
    this.onWorldSnapshot = typeof options.onWorldSnapshot === 'function' ? options.onWorldSnapshot : null;
    this.onChatMessage = options.onChatMessage || (() => {});
    this.onQunaBalance = options.onQunaBalance || (() => {});
    this.onPingRtt = options.onPingRtt || (() => {});
    this.onTimeCheck = options.onTimeCheck || (() => {});
    this.onGameTime = options.onGameTime || (() => {});
    this.onUiSettings = options.onUiSettings || (() => {});
    this.onCustomSettings = options.onCustomSettings || (() => {});
    // Etapa 6 Domain B Combat/Skills/Flight/Windstream/Die callbacks
    this.onAttack = options.onAttack || (() => {});
    this.onAttackStatus = options.onAttackStatus || (() => {});
    this.onCastSpell = options.onCastSpell || (() => {});
    this.onCastSpellResult = options.onCastSpellResult || (() => {});
    this.onSkillList = options.onSkillList || (() => {});
    this.onSkillRemove = options.onSkillRemove || (() => {});
    this.onSkillActivation = options.onSkillActivation || (() => {});
    this.onSkillCooldown = options.onSkillCooldown || (() => {});
    this.onSkillCancel = options.onSkillCancel || (() => {});
    this.onAbnormalState = options.onAbnormalState || (() => {});
    this.onAbnormalEffect = options.onAbnormalEffect || (() => {});
    this.onEmotion = options.onEmotion || (() => {});
    this.onLookAtObject = options.onLookAtObject || (() => {});
    this.onFlyTime = options.onFlyTime || (() => {});
    this.onWindstream = options.onWindstream || (() => {});
    this.onDie = options.onDie || (() => {});
    // Etapa 7 Domain C-F Inventory/Equip/Dialog/Quests/Loot/Shop/Gather callbacks
    this.onInventoryUpdate = options.onInventoryUpdate || (() => {});
    this.onCubeUpdate = options.onCubeUpdate || (() => {});
    this.onWarehouseUpdate = options.onWarehouseUpdate || (() => {});
    this.onPlayerAppearanceChanged = options.onPlayerAppearanceChanged || (() => {});
    this.onDialogWindow = options.onDialogWindow || (() => {});
    this.onQuestUpdate = options.onQuestUpdate || (() => {});
    this.onNearbyQuests = options.onNearbyQuests || (() => {});
    this.onLootUpdate = options.onLootUpdate || (() => {});
    this.onTradeList = options.onTradeList || (() => {});
    this.onGatherUpdate = options.onGatherUpdate || (() => {});
    this.onItemUsageAnimation = options.onItemUsageAnimation || (() => {});
    // Etapa 8 Domain G-H Cutscenes / ChatServer / Group / Legion / Friend / Mail / Broker / Siege
    this.onPlayMovie = options.onPlayMovie || (() => {});
    this.onQuestionWindow = options.onQuestionWindow || (() => {});
    this.onCloseQuestionWindow = options.onCloseQuestionWindow || (() => {});
    this.onGroupUpdate = options.onGroupUpdate || (() => {});
    this.onAllianceUpdate = options.onAllianceUpdate || (() => {});
    this.onLegionUpdate = options.onLegionUpdate || (() => {});
    this.onFriendUpdate = options.onFriendUpdate || (() => {});
    this.onMailUpdate = options.onMailUpdate || (() => {});
    this.onBrokerUpdate = options.onBrokerUpdate || (() => {});
    this.onSiegeUpdate = options.onSiegeUpdate || (() => {});
    this.onChatChannelUpdate = options.onChatChannelUpdate || (() => {});
    this.onError = options.onError || (() => {});
    this._pendingCharacters = [];
    this.playerStats = null;
    this.learnedSkills = new Map();
    this.skillCooldowns = new Map();
    this.activeBuffs = new Map();
    this.targetBuffs = new Map();
    this.activeCast = null;
    this.flyTime = { currentFp: 60000, maxFp: 60000 };
    this.windstreamState = null;
    this.inventoryItems = new Map();
    this.equippedItems = new Map();
    this.warehouseItems = new Map();
    this.kinah = 0;
    this.cubeExpands = { npc: 0, quest: 0, item: 0 };
    this.cubeSize = 27;
    this.activeQuests = new Map();
    this.completedQuests = new Map();
    this.nearbyQuests = new Map();
    this.activeDialog = null;
    this.activeLoot = null;
    this.activeShop = null;
    this.groupInfo = null;
    this.groupMembers = new Map();
    this.allianceInfo = null;
    this.allianceMembers = new Map();
    this.legionInfo = null;
    this.legionMembers = new Map();
    this.friends = new Map();
    this.mailboxState = { totalCount: 0, unreadCount: 0, expressCount: 0, blackCloudCount: 0 };
    this.mailboxLetters = new Map();
    this.activeLetter = null;
    this.brokerSearchItems = [];
    this.brokerRegisteredItems = [];
    this.siegeLocations = new Map();
    this.pendingQuestions = [];
    this.activeGather = null;
    this._attackCounter = 0;
    this.rttMs = 0;
    this.gameTimeMinutes = 0;
    this.uiSettingsByType = new Map();
    this.customSettings = { objectId: 0, customDisplay: 0, customDeny: 0 };
    this._lastPingSentPerfMs = 0;
    this._serverTimeOffsetMs = 0;
    this._pingCycleCount = 0;
    this.autoTimeCheckReply = options.autoTimeCheckReply !== false;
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
    this._pingCycleCount = 0;
    this._pingTimer = setInterval(() => {
      if (this.phase === 'CHAR_SELECT' || this.phase === 'IN_WORLD') {
        this._pingCycleCount++;
        this._lastPingSentPerfMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const pingFrame = this.wasm?.gameBuildPing?.();
        if (pingFrame) this._sendFrame(pingFrame);
        if (this.phase === 'IN_WORLD') {
          this.sendClientPingState(0, this.rttMs | 0);
          if ((this._pingCycleCount % 2) === 0) {
            this.sendTimeCheck(null, 0);
          }
        }
      }
    }, 25000);
    if (this._pingTimer.unref) this._pingTimer.unref();
  }

  sendTimeCheck(nanoTime32 = null, stat = 0) {
    if (!this.wasm?.gameBuildTimeCheck) return false;
    const nano = nanoTime32 !== null
      ? (nanoTime32 | 0)
      : (Math.trunc((typeof performance !== 'undefined' ? performance.now() : Date.now()) * 1000) | 0);
    const frame = this.wasm.gameBuildTimeCheck(nano, stat | 0);
    if (frame?.length) {
      this._sendFrame(frame);
      return true;
    }
    return false;
  }

  sendClientPingState(stateType = 0, value = 0) {
    if (!this.wasm?.gameBuildClientPingState) return false;
    const frame = this.wasm.gameBuildClientPingState(stateType | 0, value | 0);
    if (frame?.length) {
      this._sendFrame(frame);
      return true;
    }
    return false;
  }

  sendProtocolPingAck(token = 0, version = '5.0') {
    if (!this.wasm?.gameBuildProtocolPingAck) return false;
    const frame = this.wasm.gameBuildProtocolPingAck(token | 0, version);
    if (frame?.length) {
      this._sendFrame(frame);
      return true;
    }
    return false;
  }

  sendUiSettings(settingsType = 0, payloadBytes = null) {
    if (!this.wasm?.gameBuildUiSettings) return false;
    const frame = this.wasm.gameBuildUiSettings(settingsType | 0, payloadBytes);
    if (frame?.length) {
      this._sendFrame(frame);
      return true;
    }
    return false;
  }

  sendCustomSettings(customDisplay = 0, customDeny = 0) {
    if (!this.wasm?.gameBuildCustomSettings) return false;
    const frame = this.wasm.gameBuildCustomSettings(customDisplay & 0xFFFF, customDeny & 0xFFFF);
    if (frame?.length) {
      this.customSettings = {
        ...this.customSettings,
        customDisplay: customDisplay & 0xFFFF,
        customDeny: customDeny & 0xFFFF
      };
      this._sendFrame(frame);
      return true;
    }
    return false;
  }

  disconnect() {
    this._clearTimers();
    this.disconnectChatServer();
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
    } else if (ev.type === 'SM_CHARACTER_SELECT') {
      this.onPasskeyPrompt(ev);
    } else if (ev.type === 'SM_NICKNAME_CHECK_RESPONSE') {
      this.onNicknameCheck(ev);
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
      if (ev.type === 'SM_UPDATE_PLAYER_APPEARANCE') {
        if (this.selectedChar && ev.objectId === this.selectedChar.objectId) {
          this.selectedChar.visibleItems = Array.isArray(ev.visibleItems) ? ev.visibleItems : [];
        }
        this.onPlayerAppearanceChanged(ev);
      }
      if (this.onWorldSnapshot) {
        this.onWorldSnapshot(ev);
      }
      if (this._hasWorldEntitiesListener && (!this.onWorldSnapshot || ev.type !== 'SM_MOVE')) {
        const world = this.wasm.getWorldEntities();
        this.onWorldEntities(world.entities, ev);
      }
    } else if (ev.type === 'SM_INVENTORY_INFO') {
      if (ev.isFirstPacket) {
        this.inventoryItems.clear();
        this.equippedItems.clear();
      }
      this.cubeExpands = {
        npc: Number(ev.npcExpands ?? this.cubeExpands.npc) || 0,
        quest: Number(ev.questExpands ?? this.cubeExpands.quest) || 0,
        item: Number(ev.itemExpands ?? this.cubeExpands.item) || 0
      };
      this.cubeSize = 27 + (this.cubeExpands.npc + this.cubeExpands.quest + this.cubeExpands.item) * 9;
      for (const item of (Array.isArray(ev.items) ? ev.items : [])) {
        if (Number(item?.templateId) === 182400001) {
          this.kinah = Number(item.count || 0);
        }
        if (item?.equipped) {
          this.equippedItems.set(item.objectId, item);
          this.inventoryItems.delete(item.objectId);
        } else if (item?.objectId) {
          this.inventoryItems.set(item.objectId, item);
          this.equippedItems.delete(item.objectId);
        }
      }
      this.onInventoryUpdate({ event: ev, inventoryItems: this.inventoryItems, equippedItems: this.equippedItems, kinah: this.kinah, cubeSize: this.cubeSize });
    } else if (ev.type === 'SM_INVENTORY_ADD_ITEM') {
      for (const item of (Array.isArray(ev.items) ? ev.items : [])) {
        if (Number(item?.templateId) === 182400001) {
          this.kinah = Number(item.count || 0);
        }
        if (item?.equipped) {
          this.equippedItems.set(item.objectId, item);
          this.inventoryItems.delete(item.objectId);
        } else if (item?.objectId) {
          this.inventoryItems.set(item.objectId, item);
          this.equippedItems.delete(item.objectId);
        }
      }
      this.onInventoryUpdate({ event: ev, inventoryItems: this.inventoryItems, equippedItems: this.equippedItems, kinah: this.kinah, cubeSize: this.cubeSize });
    } else if (ev.type === 'SM_INVENTORY_UPDATE_ITEM') {
      const objId = Number(ev.objectId || ev.item?.objectId || 0);
      const prev = this.inventoryItems.get(objId) || this.equippedItems.get(objId) || {};
      const merged = {
        ...prev,
        ...(ev.item || {}),
        objectId: objId,
        templateId: (ev.item?.templateId && ev.item.templateId > 0) ? ev.item.templateId : (prev.templateId || 0)
      };
      if (Number(merged.templateId) === 182400001) {
        this.kinah = Number(merged.count || 0);
      }
      if (merged.equipped) {
        this.equippedItems.set(objId, merged);
        this.inventoryItems.delete(objId);
      } else {
        this.inventoryItems.set(objId, merged);
        this.equippedItems.delete(objId);
      }
      this.onInventoryUpdate({ event: ev, inventoryItems: this.inventoryItems, equippedItems: this.equippedItems, kinah: this.kinah, cubeSize: this.cubeSize });
    } else if (ev.type === 'SM_DELETE_ITEM') {
      const objId = Number(ev.objectId || 0);
      this.inventoryItems.delete(objId);
      this.equippedItems.delete(objId);
      for (const whMap of this.warehouseItems.values()) {
        whMap.delete(objId);
      }
      this.onInventoryUpdate({ event: ev, inventoryItems: this.inventoryItems, equippedItems: this.equippedItems, kinah: this.kinah, cubeSize: this.cubeSize });
    } else if (ev.type === 'SM_CUBE_UPDATE') {
      if (Number(ev.action) === 0 && Number(ev.storageType) === 0) {
        this.cubeExpands = {
          npc: Number(ev.npcExpands ?? this.cubeExpands.npc) || 0,
          quest: Number(ev.questExpands ?? this.cubeExpands.quest) || 0,
          item: Number(ev.itemExpands ?? this.cubeExpands.item) || 0
        };
        this.cubeSize = 27 + (this.cubeExpands.npc + this.cubeExpands.quest + this.cubeExpands.item) * 9;
      }
      this.onCubeUpdate({ event: ev, cubeSize: this.cubeSize, cubeExpands: this.cubeExpands });
    } else if (ev.type === 'SM_WAREHOUSE_INFO') {
      const whType = Number(ev.warehouseType || 0);
      let whMap = this.warehouseItems.get(whType);
      if (!whMap || ev.isFirstPacket) {
        whMap = new Map();
        this.warehouseItems.set(whType, whMap);
      }
      for (const item of (Array.isArray(ev.items) ? ev.items : [])) {
        if (item?.objectId) whMap.set(item.objectId, item);
      }
      this.onWarehouseUpdate({ event: ev, warehouseType: whType, items: whMap });
    } else if (ev.type === 'SM_ITEM_USAGE_ANIMATION') {
      this.onItemUsageAnimation(ev);
    } else if (ev.type === 'SM_DIALOG_WINDOW') {
      this.activeDialog = Number(ev.dialogPageId) === 0 ? null : ev;
      this.onDialogWindow(this.activeDialog, ev);
    } else if (ev.type === 'SM_QUEST_LIST') {
      this.activeQuests.clear();
      for (const q of (Array.isArray(ev.quests) ? ev.quests : [])) {
        if (q?.questId) this.activeQuests.set(Number(q.questId), q);
      }
      this.onQuestUpdate({ event: ev, activeQuests: this.activeQuests, completedQuests: this.completedQuests });
    } else if (ev.type === 'SM_QUEST_COMPLETED_LIST') {
      if (Number(ev.updateMode) === 1) this.completedQuests.clear();
      for (const q of (Array.isArray(ev.quests) ? ev.quests : [])) {
        if (q?.questId) this.completedQuests.set(Number(q.questId), q);
      }
      this.onQuestUpdate({ event: ev, activeQuests: this.activeQuests, completedQuests: this.completedQuests });
    } else if (ev.type === 'SM_QUEST_ACTION') {
      const qId = Number(ev.questId || 0);
      const act = Number(ev.actionType || 0);
      if (act === 1 || act === 2) {
        if (Number(ev.status) === 5) {
          this.activeQuests.delete(qId);
          this.completedQuests.set(qId, { questId: qId, completeCount: (this.completedQuests.get(qId)?.completeCount || 0) + 1 });
        } else {
          this.activeQuests.set(qId, {
            ...(this.activeQuests.get(qId) || {}),
            questId: qId,
            status: Number(ev.status || 3),
            vars: Number(ev.vars || 0),
            flags: Number(ev.flags || 0)
          });
        }
      } else if (act === 3) {
        this.activeQuests.delete(qId);
      } else if (act === 4) {
        const cur = this.activeQuests.get(qId);
        if (cur) cur.timerSec = Number(ev.timerSec || 0);
      } else if (act === 6) {
        this.activeQuests.delete(qId);
        this.completedQuests.set(qId, { questId: qId, completeCount: (this.completedQuests.get(qId)?.completeCount || 0) + 1 });
      }
      this.onQuestUpdate({ event: ev, activeQuests: this.activeQuests, completedQuests: this.completedQuests });
    } else if (ev.type === 'SM_NEARBY_QUESTS') {
      this.nearbyQuests.clear();
      for (const q of (Array.isArray(ev.quests) ? ev.quests : [])) {
        if (q?.questId) this.nearbyQuests.set(Number(q.questId), q);
      }
      this.onNearbyQuests(this.nearbyQuests, ev);
    } else if (ev.type === 'SM_LOOT_STATUS') {
      if (Number(ev.status) === 3 || Number(ev.status) === 1) {
        this.activeLoot = null;
      } else {
        this.activeLoot = { ...(this.activeLoot || { items: [] }), targetObjectId: ev.targetObjectId, status: ev.status };
      }
      this.onLootUpdate(this.activeLoot, ev);
    } else if (ev.type === 'SM_LOOT_ITEMLIST') {
      this.activeLoot = { targetObjectId: ev.targetObjectId, status: 2, items: Array.isArray(ev.items) ? ev.items : [] };
      this.onLootUpdate(this.activeLoot, ev);
    } else if (ev.type === 'SM_TRADELIST') {
      this.activeShop = ev;
      this.onTradeList(ev);
    } else if (ev.type === 'SM_GATHER_UPDATE') {
      this.activeGather = Number(ev.action) === 5 || Number(ev.action) === 6 ? null : ev;
      this.onGatherUpdate(ev);
    } else if (ev.type === 'SM_TIME_CHECK') {
      if (ev.time) {
        this._serverTimeOffsetMs = (Number(ev.time) * 1000) - Date.now();
      }
      if (this.autoTimeCheckReply) {
        this.sendTimeCheck(ev.nanoTime | 0, 1);
      }
      this.onTimeCheck({ ...ev, serverTimeOffsetMs: this._serverTimeOffsetMs });
    } else if (ev.type === 'SM_PONG') {
      const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (this._lastPingSentPerfMs > 0) {
        this.rttMs = Math.max(0, Math.round(nowPerf - this._lastPingSentPerfMs));
      }
      this.onPingRtt(this.rttMs, ev);
    } else if (ev.type === 'SM_GAME_TIME') {
      this.gameTimeMinutes = (ev.gameTime ?? 0) >>> 0;
      this.onGameTime(this.gameTimeMinutes, ev);
    } else if (ev.type === 'SM_UI_SETTINGS') {
      let decodedBytes = null;
      if (ev.dataB64 && typeof atob === 'function') {
        try {
          const bin = atob(ev.dataB64);
          decodedBytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) decodedBytes[i] = bin.charCodeAt(i);
        } catch {}
      } else if (ev.dataB64 && typeof Buffer !== 'undefined') {
        decodedBytes = new Uint8Array(Buffer.from(ev.dataB64, 'base64'));
      }
      const entry = { ...ev, bytes: decodedBytes };
      this.uiSettingsByType.set(ev.settingsType | 0, entry);
      this.onUiSettings(entry);
    } else if (ev.type === 'SM_CUSTOM_SETTINGS') {
      this.customSettings = {
        objectId: (ev.objectId ?? 0) >>> 0,
        customDisplay: (ev.display ?? 0) >>> 0,
        customDeny: (ev.deny ?? 0) >>> 0
      };
      this.onCustomSettings(this.customSettings, ev);
      if (this.onWorldSnapshot) this.onWorldSnapshot(ev);
    } else if (ev.type === 'SM_ATTACK') {
      const myId = this.selectedChar?.objectId;
      if (myId && ev.targetId === myId && this.playerStats?.maxHp) {
        this.playerStats.hp = Math.round((this.playerStats.maxHp * (ev.targetHpPct ?? 100)) / 100);
        this.onPlayerStats(this.playerStats);
      }
      if (this.selectedTarget && (this.selectedTarget.objectId === ev.targetId || this.selectedTarget.targetObjectId === ev.targetId)) {
        this.selectedTarget.hpPercent = ev.targetHpPct;
        this.onTargetChanged(this.selectedTarget, ev);
      }
      if (this.onWorldSnapshot) this.onWorldSnapshot(ev);
      this.onAttack(ev);
    } else if (ev.type === 'SM_ATTACK_STATUS') {
      const myId = this.selectedChar?.objectId;
      if (myId && ev.objectId === myId && this.playerStats) {
        if (ev.statusType === 21 || ev.statusType === 4) {
          this.playerStats.mp = Math.max(0, Math.min(this.playerStats.maxMp || 99999, (this.playerStats.mp || 0) + (ev.value || 0)));
        } else if (ev.statusType === 26) {
          this.playerStats.fp = Math.max(0, Math.min(this.playerStats.maxFp || 60000, (this.playerStats.fp || 0) + (ev.value || 0)));
        } else if (this.playerStats.maxHp) {
          this.playerStats.hp = Math.round((this.playerStats.maxHp * (ev.hpPercent ?? 100)) / 100);
        }
        this.onPlayerStats(this.playerStats);
      }
      if (this.selectedTarget && this.selectedTarget.objectId === ev.objectId) {
        this.selectedTarget.hpPercent = ev.hpPercent;
        this.onTargetChanged(this.selectedTarget, ev);
      }
      if (this.onWorldSnapshot) this.onWorldSnapshot(ev);
      this.onAttackStatus(ev);
    } else if (ev.type === 'SM_CASTSPELL') {
      const myId = this.selectedChar?.objectId;
      if (!myId || ev.effectorId === myId) {
        this.activeCast = { ...ev, startPerfMs: typeof performance !== 'undefined' ? performance.now() : Date.now() };
      }
      this.onCastSpell(ev);
    } else if (ev.type === 'SM_CASTSPELL_RESULT') {
      const myId = this.selectedChar?.objectId;
      if (this.activeCast && this.activeCast.effectorId === ev.effectorId && this.activeCast.spellId === ev.spellId) {
        this.activeCast = null;
      }
      if ((!myId || ev.effectorId === myId) && ev.cooldownMs > 0) {
        const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
        this.skillCooldowns.set(ev.spellId, nowPerf + ev.cooldownMs);
      }
      if (this.onWorldSnapshot) this.onWorldSnapshot(ev);
      this.onCastSpellResult(ev);
    } else if (ev.type === 'SM_SKILL_LIST') {
      for (const sk of (ev.skills || [])) {
        this.learnedSkills.set(sk.skillId, sk);
      }
      this.onSkillList(ev);
    } else if (ev.type === 'SM_SKILL_REMOVE') {
      this.learnedSkills.delete(ev.skillId);
      this.onSkillRemove(ev);
    } else if (ev.type === 'SM_SKILL_ACTIVATION') {
      const cur = this.learnedSkills.get(ev.skillId);
      if (cur) cur.isActive = Boolean(ev.active);
      this.onSkillActivation(ev);
    } else if (ev.type === 'SM_SKILL_COOLDOWN') {
      const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
      for (const cd of (ev.cooldowns || [])) {
        if (cd.remainingSec > 0) this.skillCooldowns.set(cd.skillId, nowPerf + cd.remainingSec * 1000);
        else this.skillCooldowns.delete(cd.skillId);
      }
      this.onSkillCooldown(ev);
    } else if (ev.type === 'SM_SKILL_CANCEL') {
      if (this.activeCast && this.activeCast.effectorId === ev.objectId) {
        this.activeCast = null;
      }
      this.onSkillCancel(ev);
    } else if (ev.type === 'SM_ABNORMAL_STATE') {
      const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
      this.activeBuffs.clear();
      for (const ef of (ev.effects || [])) {
        this.activeBuffs.set(ef.skillId, { ...ef, expirePerfMs: ef.remainingMs > 0 ? nowPerf + ef.remainingMs : 0 });
      }
      this.onAbnormalState(ev);
    } else if (ev.type === 'SM_ABNORMAL_EFFECT') {
      const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const map = new Map();
      for (const ef of (ev.effects || [])) {
        map.set(ef.skillId, { ...ef, expirePerfMs: ef.remainingMs > 0 ? nowPerf + ef.remainingMs : 0 });
      }
      this.targetBuffs.set(ev.objectId >>> 0, map);
      if (this.selectedChar?.objectId && ev.objectId === this.selectedChar.objectId) {
        this.activeBuffs = map;
      }
      this.onAbnormalEffect(ev);
    } else if (ev.type === 'SM_EMOTION') {
      if (this.onWorldSnapshot) this.onWorldSnapshot(ev);
      this.onEmotion(ev);
    } else if (ev.type === 'SM_LOOKATOBJECT') {
      this.onLookAtObject(ev);
    } else if (ev.type === 'SM_FLY_TIME') {
      this.flyTime = { currentFp: ev.currentFp >>> 0, maxFp: Math.max(1, ev.maxFp >>> 0) };
      if (this.playerStats) {
        this.playerStats.fp = this.flyTime.currentFp;
        this.playerStats.maxFp = this.flyTime.maxFp;
        this.onPlayerStats(this.playerStats);
      }
      this.onFlyTime(this.flyTime, ev);
    } else if (ev.type === 'SM_WINDSTREAM' || ev.type === 'SM_WINDSTREAM_ANNOUNCE') {
      this.windstreamState = ev;
      this.onWindstream(ev);
    } else if (ev.type === 'SM_DIE') {
      this.activeCast = null;
      this.onDie(ev);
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
    } else if (ev.type === 'SM_CHAT_INIT') {
      let tok = null;
      if (ev.tokenBase64) {
        if (typeof Buffer !== 'undefined') tok = new Uint8Array(Buffer.from(ev.tokenBase64, 'base64'));
        else if (typeof atob === 'function') {
          const bin = atob(ev.tokenBase64);
          tok = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) tok[i] = bin.charCodeAt(i);
        }
      }
      this.chatTokenBytes = tok;
      if (this.autoConnectChat && tok && tok.length > 0 && typeof WebSocket === 'function') {
        this.connectChatServer(tok);
      }
    } else if (ev.type === 'SM_PLAY_MOVIE') {
      this.onPlayMovie(ev);
    } else if (ev.type === 'SM_QUESTION_WINDOW') {
      const cleanParams = (ev.params || []).map((p) => (p ? this.wasm.fixupText(p) : ''));
      const q = { ...ev, params: cleanParams };
      this.pendingQuestions.push(q);
      this.onQuestionWindow(q);
    } else if (ev.type === 'SM_CLOSE_QUESTION_WINDOW') {
      this.pendingQuestions = [];
      this.onCloseQuestionWindow(ev);
    } else if (ev.type === 'SM_GROUP_INFO') {
      this.groupInfo = ev;
      this.onGroupUpdate({ info: this.groupInfo, members: this.groupMembers, event: ev });
    } else if (ev.type === 'SM_GROUP_MEMBER_INFO') {
      const oid = Number(ev.objectId || 0);
      if (Number(ev.groupId || 0) === 0 && Number(ev.eventId) === 0) {
        this.groupMembers.delete(oid);
      } else if (oid) {
        const prev = this.groupMembers.get(oid) || {};
        this.groupMembers.set(oid, { ...prev, ...ev, name: ev.name || prev.name || '' });
      }
      this.onGroupUpdate({ info: this.groupInfo, members: this.groupMembers, event: ev });
    } else if (ev.type === 'SM_LEAVE_GROUP_MEMBER') {
      this.groupInfo = null;
      this.groupMembers.clear();
      this.allianceInfo = null;
      this.allianceMembers.clear();
      this.onGroupUpdate({ info: null, members: this.groupMembers, event: ev });
      this.onAllianceUpdate({ info: null, members: this.allianceMembers, event: ev });
    } else if (ev.type === 'SM_ALLIANCE_INFO') {
      this.allianceInfo = ev;
      this.onAllianceUpdate({ info: this.allianceInfo, members: this.allianceMembers, event: ev });
    } else if (ev.type === 'SM_ALLIANCE_MEMBER_INFO') {
      const oid = Number(ev.objectId || 0);
      if (Number(ev.groupId || 0) === 0 && Number(ev.eventId) === 0) {
        this.allianceMembers.delete(oid);
      } else if (oid) {
        const prev = this.allianceMembers.get(oid) || {};
        this.allianceMembers.set(oid, { ...prev, ...ev, name: ev.name || prev.name || '' });
      }
      this.onAllianceUpdate({ info: this.allianceInfo, members: this.allianceMembers, event: ev });
    } else if (ev.type === 'SM_LEGION_INFO') {
      this.legionInfo = ev;
      this.onLegionUpdate({ info: this.legionInfo, members: this.legionMembers, event: ev });
    } else if (ev.type === 'SM_LEGION_MEMBERLIST') {
      if (ev.isFirst) this.legionMembers.clear();
      for (const m of (ev.members || [])) {
        if (m?.objectId) this.legionMembers.set(m.objectId, m);
      }
      this.onLegionUpdate({ info: this.legionInfo, members: this.legionMembers, event: ev });
    } else if (ev.type === 'SM_FRIEND_LIST') {
      this.friends.clear();
      for (const f of (ev.friends || [])) {
        if (f?.name) this.friends.set(f.name.toLowerCase(), f);
      }
      this.onFriendUpdate({ friends: this.friends, event: ev });
    } else if (ev.type === 'SM_FRIEND_NOTIFY') {
      const key = String(ev.name || '').toLowerCase();
      if (ev.code === 2) this.friends.delete(key);
      else if (this.friends.has(key)) this.friends.get(key).online = (ev.code === 0);
      this.onFriendUpdate({ friends: this.friends, event: ev });
    } else if (ev.type === 'SM_FRIEND_RESPONSE') {
      this.onFriendUpdate({ friends: this.friends, event: ev });
    } else if (ev.type === 'SM_MAIL_SERVICE') {
      const sid = Number(ev.serviceId);
      if (sid === 0) {
        this.mailboxState = {
          totalCount: Number(ev.totalCount || 0),
          unreadCount: Number(ev.unreadCount || 0),
          expressCount: Number(ev.expressCount || 0),
          blackCloudCount: Number(ev.blackCloudCount || 0)
        };
      } else if (sid === 2) {
        this.mailboxLetters.clear();
        for (const l of (ev.letters || [])) {
          if (l?.objectId) this.mailboxLetters.set(l.objectId, l);
        }
      } else if (sid === 3) {
        this.activeLetter = ev;
        const cur = this.mailboxLetters.get(ev.objectId);
        if (cur) cur.read = true;
      } else if (sid === 5) {
        if (this.activeLetter && this.activeLetter.objectId === ev.letterId) {
          if (Number(ev.attachmentType) === 0) this.activeLetter.attachedItemId = 0;
          else if (Number(ev.attachmentType) === 1) this.activeLetter.attachedKinah = 0;
        }
      } else if (sid === 6) {
        for (const id of (ev.deletedIds || [])) this.mailboxLetters.delete(id);
      }
      this.onMailUpdate({ state: this.mailboxState, letters: this.mailboxLetters, activeLetter: this.activeLetter, event: ev });
    } else if (ev.type === 'SM_BROKER_SERVICE') {
      if (ev.action === 'SEARCHED_ITEMS') this.brokerSearchItems = ev.items || [];
      else if (ev.action === 'REGISTERED_ITEMS') this.brokerRegisteredItems = ev.items || [];
      this.onBrokerUpdate({ searched: this.brokerSearchItems, registered: this.brokerRegisteredItems, event: ev });
    } else if (ev.type === 'SM_SIEGE_LOCATION_INFO') {
      if (Number(ev.infoType) === 0) this.siegeLocations.clear();
      for (const loc of (ev.locations || [])) {
        if (loc?.locationId) this.siegeLocations.set(loc.locationId, loc);
      }
      this.onSiegeUpdate({ locations: this.siegeLocations, event: ev });
    } else if (ev.type === 'SM_SIEGE_LOCATION_STATE') {
      const cur = this.siegeLocations.get(ev.locationId);
      if (cur) cur.state = ev.state;
      else this.siegeLocations.set(ev.locationId, { locationId: ev.locationId, state: ev.state });
      this.onSiegeUpdate({ locations: this.siegeLocations, event: ev });
    }
  }

  enterWorld(objectId) {
    if (!this.wasm?.initialized) return false;
    this.selectedChar = this.characters.find((c) => c.objectId === objectId) || { objectId };
    return this._sendOrError(this.wasm.gameBuildEnterWorld(objectId));
  }

  createCharacter({ charName, gender = 1, race = 0, classId = 1, heightPercent = 100, appearance = null, createType = 0 } = {}) {
    if (!this.wasm?.initialized) return false;
    return this._sendOrError(
      this.wasm.gameBuildCreateCharacter({
        accountName: this.credentials?.username || '',
        charName,
        gender,
        race,
        classId,
        heightPercent,
        appearance,
        createType
      })
    );
  }

  submitPasskey({ type = 3, passkey = '', newPasskey = '' } = {}) {
    if (!this.wasm?.initialized) return false;
    return this._sendOrError(this.wasm.gameBuildCharacterPasskey({ type, passkey, newPasskey }));
  }

  checkNickname(nickname) {
    if (!this.wasm?.initialized || !nickname) return false;
    return this._sendOrError(this.wasm.gameBuildCheckNickname(nickname));
  }

  deleteCharacter(objectId) {
    if (!this.wasm?.initialized) return false;
    return this._sendOrError(this.wasm.gameBuildDeleteCharacter(objectId));
  }

  sendMove(x, y, z, heading = 0, mask = 0xE0, x2 = x, y2 = y, z2 = z, glideFlag = 0, geyserId = 0) {
    if (this.phase !== 'IN_WORLD') return false;
    if ((mask & 0x04) !== 0 && this.wasm?.gameBuildMoveEx) {
      return this._sendFrame(this.wasm.gameBuildMoveEx(x, y, z, heading, mask, x2, y2, z2, glideFlag, geyserId));
    }
    return this._sendFrame(this.wasm.gameBuildMove(x, y, z, heading, mask, x2, y2, z2));
  }

  sendMoveInAir(x, y, z, heading = 0, dx = 0, dy = 0, dz = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildMoveInAir) return false;
    return this._sendFrame(this.wasm.gameBuildMoveInAir(x, y, z, heading, dx, dy, dz));
  }

  sendAttack(targetObjectId, attackNo = null, timeMs = 0, attackType = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildAttack) return false;
    const atkNo = attackNo === null ? ((this._attackCounter = (this._attackCounter + 1) & 0xFF)) : (attackNo & 0xFF);
    return this._sendFrame(this.wasm.gameBuildAttack(targetObjectId >>> 0, atkNo, timeMs & 0xFFFF, attackType & 0xFF));
  }

  sendCastSpell({ spellId = 0, level = 1, targetType = 0, targetObjectId = 0, x = 0, y = 0, z = 0, hitTimeMs = 0, unk = 0 } = {}) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildCastSpell) return false;
    return this._sendFrame(this.wasm.gameBuildCastSpell({ spellId, level, targetType, targetObjectId, x, y, z, hitTimeMs, unk }));
  }

  sendEmotion(emotionType = 0, targetOrArg = 0, emoteCode = 0, x = 0, y = 0, z = 0, heading = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildEmotion) return false;
    return this._sendFrame(this.wasm.gameBuildEmotion(emotionType, targetOrArg, emoteCode, x, y, z, heading));
  }

  sendToggleFly(flying = true) {
    return this.sendEmotion(flying ? 13 : 14);
  }

  sendGlide(gliding = true) {
    return this.sendEmotion(gliding ? 46 : 47);
  }

  sendRevive(reviveType = 1) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildRevive) return false;
    return this._sendFrame(this.wasm.gameBuildRevive(reviveType & 0xFF));
  }

  sendWindstream(teleportId = 0, distance = 0, state = 1) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildWindstream) return false;
    return this._sendFrame(this.wasm.gameBuildWindstream(teleportId >>> 0, distance >>> 0, state >>> 0));
  }

  sendTargetSelect(objectId, selectTargetOfTarget = false) {
    if (this.phase !== 'IN_WORLD') return false;
    return this._sendFrame(this.wasm.gameBuildTargetSelect(objectId >>> 0, selectTargetOfTarget));
  }

  sendChat(utf8Message, chatType = 0) {
    if (this.phase !== 'IN_WORLD' || !utf8Message) return false;
    return this._sendFrame(this.wasm.gameBuildChat(chatType, String(utf8Message)));
  }

  sendEquipItem(action = 0, slotMask = 0n, itemObjectId = 0, subSlot = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildEquipItem) return false;
    return this._sendFrame(this.wasm.gameBuildEquipItem(action, slotMask, itemObjectId, subSlot));
  }

  sendMoveItem(itemObjectId = 0, sourceStorage = 0, destinationStorage = 0, slot = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildMoveItem) return false;
    return this._sendFrame(this.wasm.gameBuildMoveItem(itemObjectId, sourceStorage, destinationStorage, slot));
  }

  sendSplitItem(sourceObjectId = 0, count = 1, sourceStorage = 0, destinationObjectId = 0, destinationStorage = 0, slot = -1) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildSplitItem) return false;
    return this._sendFrame(this.wasm.gameBuildSplitItem(sourceObjectId, count, sourceStorage, destinationObjectId, destinationStorage, slot));
  }

  sendUseItem(uniqueItemId = 0, useType = 0, arg1 = 0, arg2 = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildUseItem) return false;
    return this._sendFrame(this.wasm.gameBuildUseItem(uniqueItemId, useType, arg1, arg2));
  }

  sendShowDialog(targetObjectId = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildShowDialog) return false;
    return this._sendFrame(this.wasm.gameBuildShowDialog(targetObjectId));
  }

  sendDialogSelect(targetObjectId = 0, dialogActionId = 0, rewardIndex = 0, lastPage = 0, questId = 0, unk = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildDialogSelect) return false;
    return this._sendFrame(this.wasm.gameBuildDialogSelect(targetObjectId, dialogActionId, rewardIndex, lastPage, questId, unk));
  }

  sendCloseDialog(targetObjectId = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildCloseDialog) return false;
    this.activeDialog = null;
    return this._sendFrame(this.wasm.gameBuildCloseDialog(targetObjectId));
  }

  sendDeleteQuest(questId = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildDeleteQuest) return false;
    return this._sendFrame(this.wasm.gameBuildDeleteQuest(questId));
  }

  sendStartLoot(targetObjectId = 0, action = 2) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildStartLoot) return false;
    return this._sendFrame(this.wasm.gameBuildStartLoot(targetObjectId, action));
  }

  sendLootItem(targetObjectId = 0, index = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildLootItem) return false;
    return this._sendFrame(this.wasm.gameBuildLootItem(targetObjectId, index));
  }

  sendBuyItemList(sellerObjectId = 0, tradeActionId = 0, items = []) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildBuyItemList) return false;
    return this._sendFrame(this.wasm.gameBuildBuyItemList(sellerObjectId, tradeActionId, items));
  }

  sendShowMap() {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildShowMap) return false;
    return this._sendFrame(this.wasm.gameBuildShowMap());
  }

  // ---------- Etapa 8: ChatServer (:10241) + Domain G-H Actions ----------
  sendChatAuth() {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildChatAuth) return false;
    const objId = Number(this.selectedChar?.objectId || this.playerStats?.objectId || 0) >>> 0;
    return this._sendFrame(this.wasm.gameBuildChatAuth(objId));
  }

  disconnectChatServer() {
    if (this._chatPingTimer) {
      clearInterval(this._chatPingTimer);
      this._chatPingTimer = null;
    }
    if (this.chatWs) {
      try { this.chatWs.close(); } catch {}
      this.chatWs = null;
    }
    this.chatPhase = 'DISCONNECTED';
  }

  connectChatServer(tokenBytes = null) {
    if (tokenBytes) this.chatTokenBytes = tokenBytes;
    if (!this.wasm?.initialized || !this.chatTokenBytes) return false;
    this.disconnectChatServer();
    const url = this._buildWsUrl('chat', this.chatHost, this.chatPort);
    this.chatPhase = 'CHAT_CONNECTING';
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    this.chatWs = ws;
    let rxBuf = new Uint8Array(0);

    ws.onopen = () => {
      if (this.chatWs !== ws) return;
      this.chatPhase = 'CHAT_HANDSHAKE';
      const ini = this.wasm.netChatBuildIni?.();
      if (ini?.byteLength) ws.send(ini);
    };

    ws.onmessage = (evt) => {
      if (this.chatWs !== ws) return;
      const chunk = new Uint8Array(evt.data);
      const merged = new Uint8Array(rxBuf.length + chunk.length);
      merged.set(rxBuf, 0);
      merged.set(chunk, rxBuf.length);
      rxBuf = merged;
      while (rxBuf.length >= 2) {
        const frameLen = rxBuf[0] | (rxBuf[1] << 8);
        if (frameLen < 3) { rxBuf = new Uint8Array(0); break; }
        if (rxBuf.length < frameLen) break;
        const body = rxBuf.subarray(2, frameLen);
        rxBuf = rxBuf.subarray(frameLen);
        const ev = this.wasm.netChatDecryptPacket?.(body);
        if (ev) this._handleChatServerEvent(ev);
      }
    };

    ws.onclose = () => {
      if (this.chatWs === ws) this.disconnectChatServer();
    };
    return true;
  }

  _handleChatServerEvent(ev) {
    if (!ev) return;
    if (ev.type === 'SM_CHAT_INI') {
      const gsId = Number(this.selectedServer?.id || 1) & 0xFF;
      const pid = Number(this.selectedChar?.objectId || 0) >>> 0;
      const name = this.selectedChar?.name || '';
      const acc = this.credentials?.username || '';
      const ident = `${name}@${gsId}.AION`;
      const frame = this.wasm.netChatBuildSignatureLogin?.(gsId, pid, ident, acc, this.chatTokenBytes);
      if (frame?.byteLength && this.chatWs?.readyState === 1) this.chatWs.send(frame);
    } else if (ev.type === 'SM_PLAYER_AUTH_RESPONSE') {
      this.chatPhase = 'CHAT_AUTHED';
      if (this._chatPingTimer) clearInterval(this._chatPingTimer);
      this._chatPingTimer = setInterval(() => {
        if (this.chatWs?.readyState === 1 && this.wasm?.netChatBuildPing) {
          this.chatWs.send(this.wasm.netChatBuildPing());
        }
      }, 30000);
      if (this._chatPingTimer.unref) this._chatPingTimer.unref();
      this.onChatChannelUpdate({ type: 'AUTHED', channels: this.chatChannels });
    } else if (ev.type === 'SM_CHANNEL_RESPONSE') {
      this.chatChannels.set(Number(ev.channelId), { channelId: Number(ev.channelId), requestId: ev.requestId });
      this.onChatChannelUpdate({ type: 'JOINED', channelId: ev.channelId, channels: this.chatChannels });
    } else if (ev.type === 'SM_CHANNEL_CHATTING') {
      this.onChatMessage({
        chatType: 18,
        channelId: ev.channelId,
        senderObjectId: ev.senderClientId || 0,
        senderName: ev.senderName || '',
        message: this.wasm.fixupText(ev.text || '')
      });
    }
  }

  joinChatChannel(channelIdentifier) {
    if (this.chatWs?.readyState !== 1 || !this.wasm?.netChatBuildJoinChannel) return false;
    const reqId = (this._chatReqSeq++) >>> 0;
    const frame = this.wasm.netChatBuildJoinChannel(reqId, String(channelIdentifier || ''));
    if (!frame?.byteLength) return false;
    this.chatWs.send(frame);
    return true;
  }

  sendChannelChatMessage(channelId, text) {
    if (this.chatWs?.readyState !== 1 || !this.wasm?.netChatBuildChannelMessage || !text) return false;
    const frame = this.wasm.netChatBuildChannelMessage(channelId >>> 0, String(text));
    if (!frame?.byteLength) return false;
    this.chatWs.send(frame);
    return true;
  }

  sendPlayMovieEnd({ isMovie = false, targetObjectId = 0, questId = 0, cutsceneId = 0, canSkip = true } = {}) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildPlayMovieEnd) return false;
    return this._sendFrame(this.wasm.gameBuildPlayMovieEnd(isMovie ? 1 : 0, targetObjectId, questId, cutsceneId, canSkip ? 1 : 0));
  }

  sendQuestionResponse(questionId = 0, accepted = true, senderId = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildQuestionResponse) return false;
    return this._sendFrame(this.wasm.gameBuildQuestionResponse(questionId, accepted ? 1 : 0, senderId));
  }

  sendInviteToGroup(playerName, inviteType = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildInviteToGroup || !playerName) return false;
    return this._sendFrame(this.wasm.gameBuildInviteToGroup(inviteType, String(playerName)));
  }

  sendLegionAction(exOpcode = 0x08, arg1 = 0, str1 = '', str2 = '') {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildLegionAction) return false;
    return this._sendFrame(this.wasm.gameBuildLegionAction(exOpcode, arg1, str1, str2));
  }

  sendFriendAdd(targetName, message = '') {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildFriendAdd || !targetName) return false;
    return this._sendFrame(this.wasm.gameBuildFriendAdd(String(targetName), String(message || '')));
  }

  sendFriendDel(targetName) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildFriendDel || !targetName) return false;
    return this._sendFrame(this.wasm.gameBuildFriendDel(String(targetName)));
  }

  sendCheckMailList(expressOnly = false) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildCheckMailList) return false;
    return this._sendFrame(this.wasm.gameBuildCheckMailList(expressOnly ? 1 : 0));
  }

  sendReadMail(mailObjectId) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildReadMail) return false;
    return this._sendFrame(this.wasm.gameBuildReadMail(mailObjectId));
  }

  sendSendMail({ to = '', title = '', message = '', itemObjectId = 0, itemCount = 0, kinah = 0, letterType = 0 } = {}) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildSendMail || !to) return false;
    return this._sendFrame(this.wasm.gameBuildSendMail(to, title, message, itemObjectId, itemCount, kinah, letterType));
  }

  sendGetMailAttachment(mailObjectId, attachmentType = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildGetMailAttachment) return false;
    return this._sendFrame(this.wasm.gameBuildGetMailAttachment(mailObjectId, attachmentType));
  }

  sendDeleteMail(mailObjectId) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildDeleteMail) return false;
    return this._sendFrame(this.wasm.gameBuildDeleteMail(mailObjectId));
  }

  sendBrokerList(brokerObjectId = 0, sortType = 1, page = 0, listMask = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildBrokerList) return false;
    return this._sendFrame(this.wasm.gameBuildBrokerList(brokerObjectId, sortType, page, listMask));
  }

  sendBrokerRegistered(brokerObjectId = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildBrokerRegistered) return false;
    return this._sendFrame(this.wasm.gameBuildBrokerRegistered(brokerObjectId));
  }

  sendBrokerSettleList(brokerObjectId = 0, startPage = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildBrokerSettleList) return false;
    return this._sendFrame(this.wasm.gameBuildBrokerSettleList(brokerObjectId, startPage));
  }

  sendBrokerSettleAccount(brokerObjectId = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildBrokerSettleAccount) return false;
    return this._sendFrame(this.wasm.gameBuildBrokerSettleAccount(brokerObjectId));
  }

  sendBrokerBuyItem(brokerObjectId = 0, itemUniqueId = 0, count = 1) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildBrokerBuyItem) return false;
    return this._sendFrame(this.wasm.gameBuildBrokerBuyItem(brokerObjectId, itemUniqueId, count));
  }

  sendBrokerRegisterItem(brokerObjectId = 0, itemUniqueId = 0, price = 1, count = 1, splitAvailable = false) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildBrokerRegisterItem) return false;
    return this._sendFrame(this.wasm.gameBuildBrokerRegisterItem(brokerObjectId, itemUniqueId, price, count, splitAvailable));
  }

  sendBrokerCancel(brokerObjectId = 0, brokerItemId = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildBrokerCancel) return false;
    return this._sendFrame(this.wasm.gameBuildBrokerCancel(brokerObjectId, brokerItemId));
  }
}
