// frontend/js/net/AionProtocolClient.js
// AION Network Protocol Facade — coordinates LoginServer, GameServer, and ChatServer WebSocket transport.

import { WebCompatibilityAdapter } from './WebCompatibilityAdapter.js';
import { loginProtocolMethods } from './protocol/LoginProtocolHandler.js';
import { gamePacketHandlerMethods } from './protocol/GamePacketHandlers.js';
import { gameCommandBuilderMethods } from './protocol/GameCommandBuilders.js';
import { chatServerClientMethods } from './protocol/ChatServerClient.js';

export class AionProtocolClient {
  constructor(wasmClient, options = {}) {
    this.wasm = wasmClient;
    this.ws = null;
    this.phase = 'DISCONNECTED'; // DISCONNECTED | LOGIN_CONNECTING | LOGIN_AUTH | SERVER_LIST | GAME_CONNECTING | CHAR_SELECT | IN_WORLD
    this.credentials = null;
    this.servers = [];
    this.lastServerId = 0;
    this.characters = [];
    this.maxCharacterSlots = 12;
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
    this.onSameMapRelocate = options.onSameMapRelocate || (() => {});
    this.onPlayerStats = options.onPlayerStats || (() => {});
    this.onTargetChanged = options.onTargetChanged || (() => {});
    this.onServerPositionCorrection = options.onServerPositionCorrection || (() => {});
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
    this.onAttackResponse = options.onAttackResponse || (() => {});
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
    this.onMacroListUpdate = options.onMacroListUpdate || (() => {});
    this.onBrokerUpdate = options.onBrokerUpdate || (() => {});
    this.onSiegeUpdate = options.onSiegeUpdate || (() => {});
    this.onChatChannelUpdate = options.onChatChannelUpdate || (() => {});
    this.onVersionDllState = options.onVersionDllState || (() => {});
    this.onAionLookShop = options.onAionLookShop || (() => {});
    this.onDaevaPassSync = options.onDaevaPassSync || (() => {});
    this.onBrLobbyHud = options.onBrLobbyHud || (() => {});
    this.onTemplateSync = options.onTemplateSync || (() => {});
    this.onSielHammerResult = options.onSielHammerResult || (() => {});
    this.onWeatherChange = options.onWeatherChange || (() => {});
    this.onAbyssRankUpdate = options.onAbyssRankUpdate || (() => {});
    this.onTitlesUpdate = options.onTitlesUpdate || (() => {});
    this.onMotionsUpdate = options.onMotionsUpdate || (() => {});
    this.onBindPointUpdate = options.onBindPointUpdate || (() => {});
    this.onError = options.onError || (() => {});
    this._brClientInfoSent = false;
    this._pendingCharacters = [];
    this.playerStats = null;
    this.resetCharacterSessionState();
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

  resetCharacterSessionState() {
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
    this.playerMacros = new Map();
    this._attackCounter = 0;
    this.rttMs = 0;
    this.gameTimeMinutes = 0;
    this.weatherCode = 0;
    this.weatherEntries = [];
    this.abyssRank = null;
    this.titles = [];
    this.activeTitleId = -1;
    this.bonusTitleId = -1;
    this.motions = [];
    this.activeMotionSlots = {};
    this.bindPoint = null;
    this.kiskBindPoint = null;
    this.devaPassActive = false;
    this.devaPassState = null;
    this.devaPassExtraItems = [];
    this.aionLookItems = [];
    this.brLobbyHud = null;
    this.templateOverrides = new Map();
    this.uiSettingsByType = new Map();
    this.customSettings = { objectId: 0, customDisplay: 0, customDeny: 0 };
    this.lootableCorpses = new Set();
  }

  disconnect() {
    this._clearTimers();
    this.disconnectChatServer();
    this.compat?.resetServerSession?.();
    this._brClientInfoSent = false;
    this.characters = [];
    this._pendingCharacters = [];
    this.selectedChar = null;
    this.playerStats = null;
    this.selectedTarget = null;
    this.resetCharacterSessionState();
    if (this.ws) {
      const s = this.ws;
      this.ws = null;
      try { s.close(1000, 'Client disconnect'); } catch {}
    }
    this._setPhase('DISCONNECTED', 'Desconectado');
  }

}

Object.assign(
  AionProtocolClient.prototype,
  loginProtocolMethods,
  gamePacketHandlerMethods,
  gameCommandBuilderMethods,
  chatServerClientMethods
);
