// frontend/js/net/protocol/GamePacketHandlers.js
// GameServer WS lifecycle and authoritative SM_* packet dispatch.

import {
  VDLL_OPCODES,
  decodeAionLookShopList,
  decodeBrLobbyHud,
  decodeBrTemplateSync,
  decodeDaevaPassSync
} from '../VersionDllProtocolBridge.js';
import {
  EXT_SERVER_OPCODES,
  decodeSmWeather,
  decodeSmAbyssRank,
  decodeSmBindPointInfo,
  decodeSmTitleInfo,
  decodeSmMotion,
  decodeSmMacroList
} from './ExtendedPacketCodecs.js';
import { parseMacroXml } from '../../ui/dialogs/MacroEngineHelper.js';

export const gamePacketHandlerMethods = {
  connectGame({ host = null, port = null } = {}) {
    this._clearTimers();
    if (this.ws) {
      const prev = this.ws;
      this.ws = null;
      try { prev.close(1000, 'Switching to GameServer'); } catch {}
    }
    this.wasm.resetGameNet();
    this.compat?.resetServerSession?.();
    this._brClientInfoSent = false;
    this.characters = [];
    this._pendingCharacters = [];
    this.selectedChar = null;
    this.playerStats = null;
    this.selectedTarget = null;
    this.resetCharacterSessionState?.();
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
  },

  _handleGamePacket(body) {
    const res = this.wasm.gameDecryptServerPacket(body);
    if (!res.ok || !res.event) return;
    const ev = res.event;

    if (ev.type === 'SM_KEY') {
      this._sendFrame(this.wasm.gameBuildVersionCheck());
    } else if (ev.type === 'SM_VERSION_CHECK') {
      if (ev.serverId && this.compat?.sessionState) {
        this.compat.sessionState.onVersionCheckServerId(ev.serverId);
        this.onVersionDllState?.(this.compat.sessionState.getSnapshot());
      }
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
      }
      this.onCharacterCreated(ev);
      if (ev.code === 0 && ev.character) {
        this.onCharacters(this.characters);
      }
    } else if (ev.type === 'SM_DELETE_CHARACTER') {
      if (ev.objectId) {
        const delTime = Number(ev.deletionTime || 0);
        if (delTime > 0) {
          this.characters = (this.characters || []).map((c) => (
            c.objectId === ev.objectId ? { ...c, deletionDate: delTime, deletionTime: delTime } : c
          ));
        } else {
          this.characters = (this.characters || []).filter((c) => c.objectId !== ev.objectId);
        }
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
      this.onPlayerSpawn({ ...ev, isTeleportLoc: true });
      if (typeof this.wasm?.gameBuildLevelReady === 'function') {
        this._sendFrame(this.wasm.gameBuildLevelReady());
      }
    } else if (ev.type === 'SM_POSITION' || ev.type === 'SM_FORCED_MOVE') {
      if (this.selectedChar && ev.objectId === this.selectedChar.objectId) {
        this.onServerPositionCorrection?.(ev);
      } else {
        const world = this.wasm.getWorldEntities();
        this.onWorldEntities(world.entities, ev);
      }
    } else if (ev.type === 'SM_TARGET_SELECTED' || ev.type === 'SM_TARGET_UPDATE') {
      const enrichTarget = (rawObj) => {
        const oid = Number(rawObj?.objectId || rawObj?.targetObjectId || 0);
        if (!oid) return null;
        if (this.selectedChar && Number(this.selectedChar.objectId) === oid) {
          return {
            ...rawObj,
            objectId: oid,
            name: this.selectedChar.name || '',
            level: Number(rawObj?.level || this.playerStats?.level || this.selectedChar.level || 1),
            isNpc: false,
            isSelf: true
          };
        }
        const worldEnts = this.wasm?.getWorldEntities?.()?.entities || [];
        const match = worldEnts.find((e) => Number(e?.objectId) === oid) || null;
        if (!match) return { ...rawObj, objectId: oid };
        const resName = match.isNpc ? (this.wasm?.resolveNpcDisplayName?.(match) || '') : (match.name || '');
        const cleanName = (resName && !/^#\d+$/.test(resName)) ? resName : (match.name || '');
        return {
          ...match,
          ...rawObj,
          objectId: oid,
          name: cleanName || rawObj?.name || '',
          level: Number(rawObj?.level || match.level || 1),
          x: Number.isFinite(Number(match.x)) ? Number(match.x) : Number(rawObj?.x || 0),
          y: Number.isFinite(Number(match.y)) ? Number(match.y) : Number(rawObj?.y || 0),
          z: Number.isFinite(Number(match.z)) ? Number(match.z) : Number(rawObj?.z || 0),
          isNpc: Boolean(match.isNpc)
        };
      };
      if (ev.type === 'SM_TARGET_SELECTED') {
        this.selectedTarget = ev.objectId ? enrichTarget(ev) : null;
      } else if (this.selectedChar && ev.playerObjectId === this.selectedChar.objectId) {
        this.selectedTarget = ev.targetObjectId ? enrichTarget({ ...(this.selectedTarget || {}), objectId: ev.targetObjectId }) : null;
      }
      this.onTargetChanged?.(this.selectedTarget, ev);
    } else if (ev.type === 'SM_PLAYER_SPAWN') {
      this._setPhase('IN_WORLD', `Em jogo (Mapa ${ev.worldId})`);
      this._sendFrame(this.wasm.gameBuildLevelReady());
      this._startPingTimer();
      this.onPlayerSpawn({ ...ev, isPlayerSpawn: true });
    } else if (
      ev.type === 'SM_PLAYER_INFO' ||
      ev.type === 'SM_UPDATE_PLAYER_APPEARANCE' ||
      ev.type === 'SM_NPC_INFO' ||
      ev.type === 'SM_MOVE' ||
      ev.type === 'SM_DELETE'
    ) {
      if (ev.type === 'SM_PLAYER_INFO' && this.phase === 'IN_WORLD' && this.selectedChar && Number(ev.objectId) === Number(this.selectedChar.objectId)) {
        this.onSameMapRelocate?.(ev);
      }
      if (ev.type === 'SM_UPDATE_PLAYER_APPEARANCE') {
        if (this.selectedChar && ev.objectId === this.selectedChar.objectId) {
          this.selectedChar.visibleItems = Array.isArray(ev.visibleItems) ? ev.visibleItems : [];
        }
        this.onPlayerAppearanceChanged(ev);
      }
      if (ev.type === 'SM_DELETE' && ev.objectId) {
        this.lootableCorpses?.delete?.(Number(ev.objectId));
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
      const stCode = Number(ev.status);
      const tid = Number(ev.targetObjectId || 0);
      if (!this.lootableCorpses) this.lootableCorpses = new Set();
      if (stCode === 0 && tid > 0) this.lootableCorpses.add(tid);
      else if (stCode === 1 && tid > 0) this.lootableCorpses.delete(tid);
      if (stCode === 3 || stCode === 1) {
        this.activeLoot = null;
      } else {
        this.activeLoot = { ...(this.activeLoot || { items: [] }), targetObjectId: tid, status: stCode };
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
    } else if (ev.type === 'SM_ATTACK_RESPONSE') {
      this.onAttackResponse?.(ev);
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
      const myId = Number(this.selectedChar?.objectId || 0);
      if (myId > 0 && Number(ev.effectorId) === myId) {
        this.activeCast = { ...ev, startPerfMs: typeof performance !== 'undefined' ? performance.now() : Date.now() };
      }
      this.onCastSpell(ev);
    } else if (ev.type === 'SM_CASTSPELL_RESULT') {
      const myId = Number(this.selectedChar?.objectId || 0);
      if (this.activeCast && this.activeCast.effectorId === ev.effectorId && this.activeCast.spellId === ev.spellId) {
        this.activeCast = null;
      }
      if (myId > 0 && Number(ev.effectorId) === myId && ev.cooldownMs > 0) {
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
      const oid = ev.objectId >>> 0;
      const isSelf = Boolean(this.selectedChar?.objectId && ev.objectId === this.selectedChar.objectId);
      const map = ev.isDelta === true
        ? new Map((isSelf ? this.activeBuffs : this.targetBuffs.get(oid)) || [])
        : new Map();
      for (const ef of (ev.effects || [])) {
        if (ev.isDelta === true && Number(ef.remainingMs) <= 0 && ef.removed) map.delete(ef.skillId);
        else map.set(ef.skillId, { ...ef, expirePerfMs: ef.remainingMs > 0 ? nowPerf + ef.remainingMs : 0 });
      }
      for (const [sid, entry] of map.entries()) {
        if (entry.expirePerfMs > 0 && entry.expirePerfMs <= nowPerf) map.delete(sid);
      }
      this.targetBuffs.set(oid, map);
      if (isSelf) this.activeBuffs = map;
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
      let msgBody = rawMsg || `[SysMsg #${ev.msgId}]`;
      const rawParams = Array.isArray(ev.params) ? ev.params : [];
      if (rawMsg) {
        rawParams.forEach((p, idx) => {
          let val = '';
          if (p && typeof p === 'object' && p.descId) {
            val = this.wasm.lookupStringById?.(p.descId) || '';
          } else if (p !== null && p !== undefined) {
            const s = String(p);
            val = /^STR_/i.test(s) ? (this.wasm.lookupString?.(s) || s) : s;
          }
          if (val) {
            msgBody = msgBody
              .replace(new RegExp(`\\[%(?:num|dic)?${idx}\\]`, 'gi'), val)
              .replace(new RegExp(`%(?:num|dic)?${idx}\\b`, 'gi'), val);
          }
        });
        const needsResourceFallback = /insuficiente|insufficient|not enough|falta|n[aã]o tem\b.*\bsuficiente/i.test(msgBody);
        msgBody = msgBody
          .replace(/\[%(?:num|dic)?0\]|%(?:num|dic)?0\b/gi, needsResourceFallback ? 'MP' : '')
          .replace(/\[%(?:num|dic)?\d+\]|%(?:num|dic)?\d+\b/gi, '')
          .replace(/\s+(?:de|da|do|from)\s*([.!?])$/i, '$1')
          .replace(/\s{2,}/g, ' ')
          .trim();
      }
      const formatted = rawMsg ? this.wasm.fixupText(msgBody) : msgBody;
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
    } else if (ev.type === 'SM_PACKET') {
      const op = Number(ev.opcode);
      const plain = res.plain || this.wasm?.getLastRxPlainBytes?.() || null;
      const ss = this.compat?.sessionState;
      if (op === VDLL_OPCODES.SM_AIONLOOK_SHOP_LIST_DEC && plain && ss) {
        const dec = decodeAionLookShopList(plain);
        if (dec.ok) {
          const summary = ss.applyAionLookPacket(dec);
          this.aionLookItems = Array.isArray(ss.aionLookItems) ? ss.aionLookItems : [];
          this.onAionLookShop?.({ ...dec, items: this.aionLookItems, summary });
          this.onVersionDllState?.(ss.getSnapshot());
          if (!this._brClientInfoSent && typeof this.sendBrClientInfo === 'function') {
            this._brClientInfoSent = true;
            const isBra = /^bra$/i.test(this.wasm?.clientConfig?.activeLanguage || '');
            this.sendBrClientInfo(isBra);
          }
        }
      } else if (op === VDLL_OPCODES.SM_BR_TEMPLATE_SYNC_DEC && plain && ss) {
        const dec = decodeBrTemplateSync(plain);
        if (dec.ok) {
          const summary = ss.applyTemplateSyncPacket(dec);
          this.onTemplateSync?.({ ...dec, summary });
          this.onVersionDllState?.(ss.getSnapshot());
        }
      } else if (op === VDLL_OPCODES.SM_BR_LOBBY_HUD_DEC && plain && ss) {
        const dec = decodeBrLobbyHud(plain);
        if (dec.ok) {
          const hud = ss.applyBrLobbyHudPacket(dec);
          this.brLobbyHud = hud;
          this.onBrLobbyHud?.(hud);
        }
      } else if (op === VDLL_OPCODES.SM_DAEVAPASS_SYNC_DEC && plain && ss) {
        const dec = decodeDaevaPassSync(plain);
        if (dec.ok) {
          const dp = ss.applyDaevaPassPacket(dec);
          this.devaPassState = dp;
          this.devaPassActive = Boolean(dp && Array.isArray(dp.seasons) && dp.seasons.length > 0);
          this.onDaevaPassSync?.({ ...dec, state: dp, active: this.devaPassActive });
        }
      } else if (op === EXT_SERVER_OPCODES.SM_WEATHER && plain) {
        const dec = decodeSmWeather(plain);
        if (dec) {
          this.weatherEntries = dec.entries;
          this.weatherCode = dec.primaryCode;
          this.onWeatherChange?.(dec);
        }
      } else if (op === EXT_SERVER_OPCODES.SM_ABYSS_RANK && plain) {
        const dec = decodeSmAbyssRank(plain);
        if (dec) {
          this.abyssRank = dec;
          this.onAbyssRankUpdate?.(dec);
        }
      } else if (op === EXT_SERVER_OPCODES.SM_BIND_POINT_INFO && plain) {
        const dec = decodeSmBindPointInfo(plain);
        if (dec) {
          if (dec.isKisk) this.kiskBindPoint = dec.cleared ? null : dec;
          else this.bindPoint = dec;
          this.onBindPointUpdate?.(dec);
        }
      } else if (op === EXT_SERVER_OPCODES.SM_MACRO_LIST && plain) {
        const dec = decodeSmMacroList(plain);
        if (dec) {
          if (!this.playerMacros) this.playerMacros = new Map();
          if (dec.clearList) this.playerMacros.clear();
          for (const mc of (dec.macros || [])) {
            this.playerMacros.set(mc.slot, parseMacroXml(mc.xml, mc.slot));
          }
          this.onMacroListUpdate?.(this.playerMacros, dec);
        }
      } else if (op === EXT_SERVER_OPCODES.SM_TITLE_INFO && plain) {
        const dec = decodeSmTitleInfo(plain);
        if (dec) {
          if (dec.action === 0) this.titles = dec.titles || [];
          else if (dec.action === 1) {
            this.activeTitleId = dec.titleId;
            this.bonusTitleId = dec.bonusTitleId;
            if (this.selectedChar) this.selectedChar.titleId = dec.titleId;
          } else if (dec.action === 6 && dec.titleId > 0 && (!this.selectedChar?.objectId || Number(dec.playerObjId) === Number(this.selectedChar.objectId)) && !this.titles.some((t) => t.id === dec.titleId)) {
            this.titles.push({ id: dec.titleId, remainingSec: 0 });
          }
          this.onTitlesUpdate?.({ ...dec, titles: this.titles, activeTitleId: this.activeTitleId, bonusTitleId: this.bonusTitleId });
        }
      } else if (op === EXT_SERVER_OPCODES.SM_MOTION && plain) {
        const dec = decodeSmMotion(plain);
        if (dec) {
          if (dec.action === 1) this.motions = dec.motions || [];
          else if (dec.action === 2 && dec.motionId > 0 && !this.motions.some((m) => m.id === dec.motionId)) {
            this.motions.push({ id: dec.motionId, remainingSec: dec.remainingSec || 0, active: false });
          } else if (dec.action === 5 && dec.slot >= 1 && dec.slot <= 7) {
            if (dec.motionId > 0) this.activeMotionSlots[dec.slot] = dec.motionId;
            else delete this.activeMotionSlots[dec.slot];
          } else if (dec.action === 6) {
            this.motions = this.motions.filter((m) => m.id !== dec.motionId);
          } else if (dec.action === 7 && (!this.selectedChar?.objectId || Number(dec.playerId) === Number(this.selectedChar.objectId))) {
            this.activeMotionSlots = { ...(dec.activeSlots || {}) };
          }
          this.onMotionsUpdate?.({ ...dec, motions: this.motions, activeSlots: this.activeMotionSlots });
        }
      } else if (op === VDLL_OPCODES.SM_SIEL_HAMMER_RESULT_DEC && ss) {
        const status = plain && plain.byteLength >= 6 ? plain[5] : 0;
        ss.runInSielHammerSuccessScope(() => {
          this.onSielHammerResult?.({ ok: status === 0, status, suppressLocalStopNotice: status === 0 });
        });
      } else if (op === VDLL_OPCODES.SM_RESET_SKILL_COOLTIME_DEC && plain && plain.byteLength >= 8) {
        const view = new DataView(plain.buffer, plain.byteOffset, plain.byteLength);
        const skillId = view.getUint16(5, true);
        const resetFlag = plain[7];
        if (skillId > 0) {
          this.skillCooldowns?.delete?.(skillId);
          this.onSkillCooldown?.({
            type: 'SM_RESET_SKILL_COOLTIME',
            skillId,
            resetFlag,
            cooldowns: [{ skillId, remainingMs: 0, cooldownSec: 0, reuseDelay: 0, reset: true }]
          });
        }
      }
    }
  }

};
