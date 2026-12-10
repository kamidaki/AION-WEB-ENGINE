// frontend/js/wasm/WasmNetBridge.js
// Login/Game/Chat packet crypto, CM_* packet builders, session key sync & zero-copy world entity snapshots.

import { serializeAppearance76, encodePasskey48 } from './WasmAppearanceCodec.js';

export const wasmNetMethods = {
  resetNetSystem() {
    if (this.initialized) this.module._aion_net_reset();
    this.clearWorldEntityMetaCache();
  },

  resetLoginNet() {
    if (this.initialized) this.module._aion_net_login_reset();
  },

  resetGameNet() {
    if (this.initialized) this.module._aion_net_game_reset();
    this.clearWorldEntityMetaCache();
  },

  _copyTxFrame(frameLen) {
    if (!frameLen) return new Uint8Array(0);
    const m = this.module;
    const ptr = m._aion_net_get_tx_ptr();
    const sz = m._aion_net_get_tx_size();
    return new Uint8Array(m.HEAPU8.subarray(ptr, ptr + sz));
  },

  loginDecryptServerPacket(bodyBytes) {
    if (!this.initialized || !bodyBytes) return { ok: false, event: null };
    const bytes = bodyBytes instanceof Uint8Array ? bodyBytes : new Uint8Array(bodyBytes);
    const m = this.module;
    const ptr = m._malloc(Math.max(1, bytes.byteLength));
    try {
      if (bytes.byteLength > 0) m.HEAPU8.set(bytes, ptr);
      const ok = Boolean(m._aion_net_login_decrypt_server(ptr, bytes.byteLength));
      let event = null;
      if (ok) {
        try { event = JSON.parse(m.UTF8ToString(m._aion_net_get_last_event_json())); } catch { }
      }
      return {
        ok,
        event,
        status: m.UTF8ToString(m._aion_net_get_status_summary()),
        stateFlags: m._aion_net_get_state_flags()
      };
    } finally {
      m._free(ptr);
    }
  },

  loginBuildAuthGG() {
    if (!this.initialized) return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_login_build_auth_gg());
  },

  loginBuildLogin(username, password) {
    if (!this.initialized) return new Uint8Array(0);
    const m = this.module;
    return this._withCStr(username || '', (up) =>
      this._withCStr(password || '', (pp) =>
        this._copyTxFrame(m._aion_net_login_build_login(up, pp))
      )
    );
  },

  loginBuildServerList() {
    if (!this.initialized) return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_login_build_server_list());
  },

  loginBuildPlay(serverId = 1) {
    if (!this.initialized) return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_login_build_play(serverId >>> 0));
  },

  gameDecryptServerPacket(bodyBytes) {
    if (!this.initialized || !bodyBytes) return { ok: false, event: null };
    const bytes = bodyBytes instanceof Uint8Array ? bodyBytes : new Uint8Array(bodyBytes);
    const m = this.module;
    const ptr = m._malloc(Math.max(1, bytes.byteLength));
    try {
      if (bytes.byteLength > 0) m.HEAPU8.set(bytes, ptr);
      const ok = Boolean(m._aion_net_game_decrypt_server(ptr, bytes.byteLength));
      let event = null;
      if (ok) {
        try { event = JSON.parse(m.UTF8ToString(m._aion_net_get_last_event_json())); } catch { }
      }
      return {
        ok,
        event,
        plain: ok ? this.getLastRxPlainBytes() : null,
        status: m.UTF8ToString(m._aion_net_get_status_summary()),
        stateFlags: m._aion_net_get_state_flags()
      };
    } finally {
      m._free(ptr);
    }
  },

  getLastRxPlainBytes() {
    if (!this.initialized || typeof this.module._aion_net_get_last_rx_plain_ptr !== 'function') return null;
    const ptr = this.module._aion_net_get_last_rx_plain_ptr();
    const sz = this.module._aion_net_get_last_rx_plain_size();
    if (!ptr || !sz) return null;
    return new Uint8Array(this.module.HEAPU8.subarray(ptr, ptr + sz));
  },

  gameBuildRawWire(wireOp, payloadBytes = null) {
    if (!this.initialized || typeof this.module._aion_net_game_build_raw_wire !== 'function') return new Uint8Array(0);
    const m = this.module;
    const bytes = payloadBytes instanceof Uint8Array
      ? payloadBytes
      : (payloadBytes instanceof ArrayBuffer ? new Uint8Array(payloadBytes) : new Uint8Array(0));
    const ptr = bytes.byteLength > 0 ? m._malloc(bytes.byteLength) : 0;
    try {
      if (ptr && bytes.byteLength > 0) m.HEAPU8.set(bytes, ptr);
      return this._copyTxFrame(m._aion_net_game_build_raw_wire((wireOp >>> 0) & 0xFFFF, ptr, bytes.byteLength >>> 0));
    } finally {
      if (ptr) m._free(ptr);
    }
  },

  gameBuildVersionCheck() {
    if (!this.initialized) return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_game_build_version());
  },

  gameBuildL2AuthCheck() {
    if (!this.initialized) return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_game_build_l2auth());
  },

  gameBuildCharacterList() {
    if (!this.initialized) return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_game_build_char_list());
  },

  gameBuildEnterWorld(objectId) {
    if (!this.initialized) return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_game_build_enter_world(objectId >>> 0));
  },

  gameBuildLevelReady() {
    if (!this.initialized) return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_game_build_level_ready());
  },

  gameBuildMove(x, y, z, heading = 0, mask = 0xE0, x2 = x, y2 = y, z2 = z) {
    if (!this.initialized) return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_game_build_move(x, y, z, heading >>> 0, mask >>> 0, x2, y2, z2));
  },

  gameBuildTargetSelect(targetObjectId, selectTargetOfTarget = false) {
    if (!this.initialized || typeof this.module._aion_net_game_build_target_select !== 'function') return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_game_build_target_select(targetObjectId >>> 0, selectTargetOfTarget ? 1 : 0));
  },

  gameBuildChat(chatType, utf8Message) {
    if (!this.initialized) return new Uint8Array(0);
    return this._withCStr(utf8Message || '', (mp) =>
      this._copyTxFrame(this.module._aion_net_game_build_chat(chatType >>> 0, mp))
    );
  },

  gameBuildPing() {
    if (!this.initialized) return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_game_build_ping());
  },

  /** @param {number} nanoTime32 @param {number} [stat=0] */
  gameBuildTimeCheck(nanoTime32 = 0, stat = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_time_check !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_time_check(nanoTime32 | 0, stat | 0));
  },

  /** @param {number} stateType @param {number} [value=0] */
  gameBuildClientPingState(stateType = 0, value = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_client_ping_state !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_client_ping_state(stateType | 0, value | 0));
  },

  /** @param {number} token @param {string} [version='5.0'] */
  gameBuildProtocolPingAck(token = 0, version = '5.0') {
    if (!this.initialized || typeof this.module._aion_net_game_build_protocol_ping_ack !== 'function') return null;
    return this._withCStr(String(version ?? '5.0'), (verPtr) =>
      this._copyTxFrame(this.module._aion_net_game_build_protocol_ping_ack(token | 0, verPtr)));
  },

  gameBuildUiSettingsBegin() {
    if (!this.initialized || typeof this.module._aion_net_game_build_ui_settings_begin !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_ui_settings_begin());
  },

  /** @param {number} settingsType @param {Uint8Array|ArrayBuffer} payloadBytes */
  gameBuildUiSettings(settingsType = 0, payloadBytes = null) {
    if (!this.initialized || typeof this.module._aion_net_game_build_ui_settings !== 'function') return null;
    const m = this.module;
    const bytes = payloadBytes instanceof Uint8Array
      ? payloadBytes
      : (payloadBytes instanceof ArrayBuffer ? new Uint8Array(payloadBytes) : new Uint8Array(0));
    const ptr = bytes.length > 0 ? m._malloc(bytes.length) : 0;
    try {
      if (ptr && bytes.length > 0) {
        m.HEAPU8.set(bytes, ptr);
      }
      return this._copyTxFrame(m._aion_net_game_build_ui_settings(settingsType | 0, ptr, bytes.length | 0));
    } finally {
      if (ptr) m._free(ptr);
    }
  },

  /** @param {number} [customDisplay=0] @param {number} [customDeny=0] */
  gameBuildCustomSettings(customDisplay = 0, customDeny = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_custom_settings !== 'function') return null;
    return this._copyTxFrame(
      this.module._aion_net_game_build_custom_settings(customDisplay & 0xFFFF, customDeny & 0xFFFF)
    );
  },

  gameBuildMoveEx(x, y, z, heading = 0, mask = 0xE0, x2 = x, y2 = y, z2 = z, glideFlag = 0, geyserId = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_move_ex !== 'function') {
      return this.gameBuildMove(x, y, z, heading, mask, x2, y2, z2);
    }
    return this._copyTxFrame(
      this.module._aion_net_game_build_move_ex(x, y, z, heading >>> 0, mask >>> 0, x2, y2, z2, glideFlag >>> 0, geyserId >>> 0)
    );
  },

  gameBuildMoveInAir(x, y, z, heading = 0, dx = 0, dy = 0, dz = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_move_in_air !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_move_in_air(x, y, z, heading >>> 0, dx, dy, dz));
  },

  gameBuildAttack(targetObjectId, attackNo = 0, timeMs = 0, attackType = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_attack !== 'function') return null;
    return this._copyTxFrame(
      this.module._aion_net_game_build_attack(targetObjectId >>> 0, attackNo & 0xFF, timeMs & 0xFFFF, attackType & 0xFF)
    );
  },

  gameBuildCastSpell({ spellId = 0, level = 1, targetType = 0, targetObjectId = 0, x = 0, y = 0, z = 0, hitTimeMs = 0, unk = 0 } = {}) {
    if (!this.initialized || typeof this.module._aion_net_game_build_cast_spell !== 'function') return null;
    return this._copyTxFrame(
      this.module._aion_net_game_build_cast_spell(
        spellId & 0xFFFF, level & 0xFF, targetType & 0xFF, targetObjectId >>> 0,
        Number(x) || 0, Number(y) || 0, Number(z) || 0, hitTimeMs & 0xFFFF, unk >>> 0
      )
    );
  },

  gameBuildEmotion(emotionType = 0, targetOrArg = 0, emoteCode = 0, x = 0, y = 0, z = 0, heading = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_emotion !== 'function') return null;
    return this._copyTxFrame(
      this.module._aion_net_game_build_emotion(
        emotionType & 0xFF, targetOrArg >>> 0, emoteCode & 0xFFFF,
        Number(x) || 0, Number(y) || 0, Number(z) || 0, heading & 0xFF
      )
    );
  },

  gameBuildRevive(reviveType = 1) {
    if (!this.initialized || typeof this.module._aion_net_game_build_revive !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_revive(reviveType & 0xFF));
  },

  gameBuildWindstream(teleportId = 0, distance = 0, state = 1) {
    if (!this.initialized || typeof this.module._aion_net_game_build_windstream !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_windstream(teleportId >>> 0, distance >>> 0, state >>> 0));
  },

  gameBuildEquipItem(action = 0, slotMask = 0n, itemObjectId = 0, subSlot = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_equip_item !== 'function') return null;
    const maskBig = typeof slotMask === 'bigint' ? slotMask : BigInt(Math.max(0, Math.trunc(Number(slotMask) || 0)));
    const slotLo = Number(maskBig & 0xFFFFFFFFn) >>> 0;
    const slotHi = Number((maskBig >> 32n) & 0xFFFFFFFFn) >>> 0;
    return this._copyTxFrame(
      this.module._aion_net_game_build_equip_item(action & 0xFF, slotLo, slotHi, itemObjectId >>> 0, subSlot & 0xFF)
    );
  },

  gameBuildMoveItem(itemObjectId = 0, sourceStorage = 0, destinationStorage = 0, slot = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_move_item !== 'function') return null;
    return this._copyTxFrame(
      this.module._aion_net_game_build_move_item(itemObjectId >>> 0, sourceStorage & 0xFF, destinationStorage & 0xFF, slot & 0xFFFF)
    );
  },

  gameBuildSplitItem(sourceObjectId = 0, count = 1, sourceStorage = 0, destinationObjectId = 0, destinationStorage = 0, slot = -1) {
    if (!this.initialized || typeof this.module._aion_net_game_build_split_item !== 'function') return null;
    const amtBig = typeof count === 'bigint' ? count : BigInt(Math.max(0, Math.trunc(Number(count) || 0)));
    const amtLo = Number(amtBig & 0xFFFFFFFFn) >>> 0;
    const amtHi = Number((amtBig >> 32n) & 0xFFFFFFFFn) >>> 0;
    return this._copyTxFrame(
      this.module._aion_net_game_build_split_item(
        sourceObjectId >>> 0, amtLo, amtHi, sourceStorage & 0xFF,
        destinationObjectId >>> 0, destinationStorage & 0xFF, slot & 0xFFFF
      )
    );
  },

  gameBuildUseItem(uniqueItemId = 0, useType = 0, arg1 = 0, arg2 = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_use_item !== 'function') return null;
    return this._copyTxFrame(
      this.module._aion_net_game_build_use_item(uniqueItemId >>> 0, useType & 0xFF, arg1 >>> 0, arg2 >>> 0)
    );
  },

  gameBuildShowDialog(targetObjectId = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_show_dialog !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_show_dialog(targetObjectId >>> 0));
  },

  gameBuildDialogSelect(targetObjectId = 0, dialogActionId = 0, rewardIndex = 0, lastPage = 0, questId = 0, unk = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_dialog_select !== 'function') return null;
    return this._copyTxFrame(
      this.module._aion_net_game_build_dialog_select(
        targetObjectId >>> 0, dialogActionId >>> 0, rewardIndex & 0xFFFF,
        lastPage & 0xFFFF, questId >>> 0, unk & 0xFFFF
      )
    );
  },

  gameBuildCloseDialog(targetObjectId = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_close_dialog !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_close_dialog(targetObjectId >>> 0));
  },

  gameBuildDeleteQuest(questId = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_delete_quest !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_delete_quest(questId >>> 0));
  },

  gameBuildStartLoot(targetObjectId = 0, action = 2) {
    if (!this.initialized || typeof this.module._aion_net_game_build_start_loot !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_start_loot(targetObjectId >>> 0, action & 0xFF));
  },

  gameBuildLootItem(targetObjectId = 0, index = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_loot_item !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_loot_item(targetObjectId >>> 0, index >>> 0));
  },

  gameBuildBuyItemList(sellerObjectId = 0, tradeActionId = 0, items = []) {
    if (!this.initialized || typeof this.module._aion_net_game_build_buy_item_list !== 'function') return null;
    const list = Array.isArray(items) ? items : [];
    const m = this.module;
    const ptr = list.length > 0 ? m._malloc(list.length * 16) : 0;
    try {
      if (ptr) {
        const view = new Uint32Array(m.HEAPU8.buffer, ptr, list.length * 4);
        for (let i = 0; i < list.length; i++) {
          const entry = list[i] || {};
          const itemIdOrObj = Number(entry.itemId ?? entry.objectId ?? 0) >>> 0;
          const cntBig = typeof entry.count === 'bigint'
            ? entry.count
            : BigInt(Math.max(1, Math.trunc(Number(entry.count ?? 1) || 1)));
          const tabId = Number(entry.tabId ?? 0) >>> 0;
          view[i * 4] = itemIdOrObj;
          view[i * 4 + 1] = Number(cntBig & 0xFFFFFFFFn) >>> 0;
          view[i * 4 + 2] = Number((cntBig >> 32n) & 0xFFFFFFFFn) >>> 0;
          view[i * 4 + 3] = tabId;
        }
      }
      return this._copyTxFrame(
        m._aion_net_game_build_buy_item_list(sellerObjectId >>> 0, tradeActionId & 0xFF, list.length >>> 0, ptr)
      );
    } finally {
      if (ptr) m._free(ptr);
    }
  },

  gameBuildShowMap() {
    if (!this.initialized || typeof this.module._aion_net_game_build_show_map !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_show_map());
  },

  // ---------- Etapa 8: CryMovie Cutscenes + ChatServer (:10241) + Domain G-H ----------

  netChatDecryptPacket(bodyBytes) {
    if (!this.initialized || !bodyBytes || typeof this.module._aion_net_chat_decrypt_packet !== 'function') return null;
    const u8 = bodyBytes instanceof Uint8Array ? bodyBytes : new Uint8Array(bodyBytes);
    const m = this.module;
    const ptr = m._malloc(Math.max(1, u8.byteLength));
    try {
      if (u8.byteLength > 0) m.HEAPU8.set(u8, ptr);
      if (!m._aion_net_chat_decrypt_packet(ptr, u8.byteLength >>> 0)) return null;
      try { return JSON.parse(m.UTF8ToString(m._aion_net_get_last_event_json())); } catch { return null; }
    } finally {
      m._free(ptr);
    }
  },

  netChatBuildIni() {
    if (!this.initialized || typeof this.module._aion_net_chat_build_ini !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_chat_build_ini());
  },

  netChatBuildSignatureLogin(gameServerId = 1, playerId = 0, identifier = '', accountName = '', tokenBytes = null) {
    if (!this.initialized || typeof this.module._aion_net_chat_build_signature_login !== 'function') return null;
    const u8 = tokenBytes instanceof Uint8Array ? tokenBytes : new Uint8Array(tokenBytes || []);
    const m = this.module;
    const ptr = m._malloc(Math.max(1, u8.byteLength));
    try {
      if (u8.byteLength > 0) m.HEAPU8.set(u8, ptr);
      return this._withCStr(String(identifier || ''), (idp) =>
        this._withCStr(String(accountName || ''), (acp) =>
          this._copyTxFrame(m._aion_net_chat_build_signature_login(gameServerId & 0xFF, playerId >>> 0, idp, acp, ptr, u8.byteLength >>> 0))
        )
      );
    } finally {
      m._free(ptr);
    }
  },

  netChatBuildJoinChannel(requestId = 1, channelIdentifier = '') {
    if (!this.initialized || typeof this.module._aion_net_chat_build_join_channel !== 'function') return null;
    return this._withCStr(String(channelIdentifier || ''), (cp) =>
      this._copyTxFrame(this.module._aion_net_chat_build_join_channel(requestId >>> 0, cp))
    );
  },

  netChatBuildLeaveChannel(channelId = 0) {
    if (!this.initialized || typeof this.module._aion_net_chat_build_leave_channel !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_chat_build_leave_channel(channelId >>> 0));
  },

  netChatBuildChannelMessage(channelId = 0, text = '') {
    if (!this.initialized || typeof this.module._aion_net_chat_build_channel_message !== 'function') return null;
    return this._withCStr(String(text || ''), (tp) =>
      this._copyTxFrame(this.module._aion_net_chat_build_channel_message(channelId >>> 0, tp))
    );
  },

  netChatBuildPing() {
    if (!this.initialized || typeof this.module._aion_net_chat_build_ping !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_chat_build_ping());
  },

  gameBuildChatAuth(playerObjectId = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_chat_auth !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_chat_auth(playerObjectId >>> 0));
  },

  gameBuildPlayMovieEnd(type = 0, targetObjectId = 0, questId = 0, movieId = 0, canSkip = 1) {
    if (!this.initialized || typeof this.module._aion_net_game_build_play_movie_end !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_play_movie_end(type & 0xFF, targetObjectId >>> 0, questId >>> 0, movieId >>> 0, canSkip ? 1 : 0));
  },

  gameBuildQuestionResponse(questionId = 0, response = 1, senderId = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_question_response !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_question_response(questionId >>> 0, response & 0xFF, senderId >>> 0));
  },

  gameBuildInviteToGroup(inviteType = 0, playerName = '') {
    if (!this.initialized || typeof this.module._aion_net_game_build_invite_to_group !== 'function') return null;
    return this._withCStr(String(playerName || ''), (np) =>
      this._copyTxFrame(this.module._aion_net_game_build_invite_to_group(inviteType & 0xFF, np))
    );
  },

  gameBuildLegionAction(exOpcode = 0x08, arg1 = 0, str1 = '', str2 = '') {
    if (!this.initialized || typeof this.module._aion_net_game_build_legion_action !== 'function') return null;
    return this._withCStr(String(str1 || ''), (s1) =>
      this._withCStr(String(str2 || ''), (s2) =>
        this._copyTxFrame(this.module._aion_net_game_build_legion_action(exOpcode & 0xFF, arg1 >>> 0, s1, s2))
      )
    );
  },

  gameBuildFriendAdd(targetName = '', message = '') {
    if (!this.initialized || typeof this.module._aion_net_game_build_friend_add !== 'function') return null;
    return this._withCStr(String(targetName || ''), (tp) =>
      this._withCStr(String(message || ''), (mp) =>
        this._copyTxFrame(this.module._aion_net_game_build_friend_add(tp, mp))
      )
    );
  },

  gameBuildFriendDel(targetName = '') {
    if (!this.initialized || typeof this.module._aion_net_game_build_friend_del !== 'function') return null;
    return this._withCStr(String(targetName || ''), (tp) =>
      this._copyTxFrame(this.module._aion_net_game_build_friend_del(tp))
    );
  },

  gameBuildCheckMailList(expressOnly = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_check_mail_list !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_check_mail_list(expressOnly ? 1 : 0));
  },

  gameBuildReadMail(mailObjId = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_read_mail !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_read_mail(mailObjId >>> 0));
  },

  gameBuildSendMail(to = '', title = '', message = '', itemObjId = 0, itemCount = 0, kinah = 0, letterType = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_send_mail !== 'function') return null;
    const kb = typeof kinah === 'bigint' ? kinah : BigInt(Math.max(0, Math.trunc(Number(kinah) || 0)));
    return this._withCStr(String(to || ''), (tp) =>
      this._withCStr(String(title || ''), (tip) =>
        this._withCStr(String(message || ''), (mp) =>
          this._copyTxFrame(this.module._aion_net_game_build_send_mail(
            tp, tip, mp, itemObjId >>> 0, itemCount >>> 0,
            Number(kb & 0xFFFFFFFFn) >>> 0, Number((kb >> 32n) & 0xFFFFFFFFn) >>> 0, letterType & 0xFF
          ))
        )
      )
    );
  },

  gameBuildGetMailAttachment(mailObjId = 0, attachmentType = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_get_mail_attachment !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_get_mail_attachment(mailObjId >>> 0, attachmentType & 0xFF));
  },

  gameBuildDeleteMail(mailObjId = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_delete_mail !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_delete_mail(mailObjId >>> 0));
  },

  gameBuildBrokerList(brokerObjId = 0, sortType = 1, page = 0, listMask = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_broker_list !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_broker_list(brokerObjId >>> 0, sortType & 0xFF, page & 0xFFFF, listMask & 0xFFFF));
  },

  gameBuildBrokerRegistered(brokerObjId = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_broker_registered !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_broker_registered(brokerObjId >>> 0));
  },

  gameBuildBrokerSettleList(brokerObjId = 0, startPage = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_broker_settle_list !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_broker_settle_list(brokerObjId >>> 0, startPage & 0xFFFF));
  },

  gameBuildBrokerSettleAccount(brokerObjId = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_broker_settle_account !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_broker_settle_account(brokerObjId >>> 0));
  },

  gameBuildBrokerBuyItem(brokerObjId = 0, itemUniqueId = 0, count = 1) {
    if (!this.initialized || typeof this.module._aion_net_game_build_broker_buy_item !== 'function') return null;
    const cb = typeof count === 'bigint' ? count : BigInt(Math.max(1, Math.trunc(Number(count) || 1)));
    return this._copyTxFrame(this.module._aion_net_game_build_broker_buy_item(
      brokerObjId >>> 0, itemUniqueId >>> 0, Number(cb & 0xFFFFFFFFn) >>> 0, Number((cb >> 32n) & 0xFFFFFFFFn) >>> 0
    ));
  },

  gameBuildBrokerRegisterItem(brokerObjId = 0, itemUniqueId = 0, price = 1, count = 1, splitAvailable = false) {
    if (!this.initialized || typeof this.module._aion_net_game_build_broker_register_item !== 'function') return null;
    const pb = typeof price === 'bigint' ? price : BigInt(Math.max(1, Math.trunc(Number(price) || 1)));
    const cb = typeof count === 'bigint' ? count : BigInt(Math.max(1, Math.trunc(Number(count) || 1)));
    return this._copyTxFrame(this.module._aion_net_game_build_broker_register_item(
      brokerObjId >>> 0, itemUniqueId >>> 0,
      Number(pb & 0xFFFFFFFFn) >>> 0, Number((pb >> 32n) & 0xFFFFFFFFn) >>> 0,
      Number(cb & 0xFFFFFFFFn) >>> 0, Number((cb >> 32n) & 0xFFFFFFFFn) >>> 0,
      splitAvailable ? 1 : 0
    ));
  },

  gameBuildBrokerCancel(brokerObjId = 0, brokerItemId = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_broker_cancel !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_broker_cancel(brokerObjId >>> 0, brokerItemId >>> 0));
  },

  gameBuildCreateCharacter({ accountName = '', charName = '', gender = 1, race = 0, classId = 1, heightPercent = 100, appearance = null, createType = 0 } = {}) {
    if (!this.initialized) return new Uint8Array(0);
    const m = this.module;
    if (typeof m._aion_net_game_build_create_char_76 === 'function') {
      const appObj = appearance ? { ...appearance } : { heightPercent };
      if (appearance && appObj.height === undefined && heightPercent) appObj.heightPercent = heightPercent;
      const app76 = serializeAppearance76(appObj);
      const appPtr = m._malloc(76);
      try {
        m.HEAPU8.set(app76, appPtr);
        return this._withCStr(accountName, (ap) =>
          this._withCStr(charName, (cp) =>
            this._copyTxFrame(m._aion_net_game_build_create_char_76(
              ap, cp, gender >>> 0, race >>> 0, classId >>> 0, appPtr, (createType ? 1 : 0)
            ))
          )
        );
      } finally {
        m._free(appPtr);
      }
    }
    return this._withCStr(accountName, (ap) =>
      this._withCStr(charName, (cp) =>
        this._copyTxFrame(m._aion_net_game_build_create_char(ap, cp, gender >>> 0, race >>> 0, classId >>> 0, heightPercent >>> 0))
      )
    );
  },

  gameBuildCharacterPasskey({ type = 3, passkey = '', newPasskey = '' } = {}) {
    if (!this.initialized || typeof this.module._aion_net_game_build_passkey !== 'function') {
      return new Uint8Array(0);
    }
    const m = this.module;
    const p1 = encodePasskey48(passkey);
    const p2 = encodePasskey48(newPasskey);
    const ptr1 = m._malloc(48);
    const ptr2 = m._malloc(48);
    try {
      m.HEAPU8.set(p1, ptr1);
      m.HEAPU8.set(p2, ptr2);
      return this._copyTxFrame(m._aion_net_game_build_passkey(type >>> 0, ptr1, ptr2));
    } finally {
      m._free(ptr1);
      m._free(ptr2);
    }
  },

  gameBuildCheckNickname(nickname = '') {
    if (!this.initialized || typeof this.module._aion_net_game_build_check_nickname !== 'function') {
      return new Uint8Array(0);
    }
    return this._withCStr(String(nickname || ''), (np) =>
      this._copyTxFrame(this.module._aion_net_game_build_check_nickname(np))
    );
  },

  gameBuildDeleteCharacter(objectId) {
    if (!this.initialized) return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_game_build_delete_char(objectId >>> 0));
  },

  gameBuildRestoreCharacter(objectId) {
    if (!this.initialized) return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_game_build_restore_char(objectId >>> 0));
  },


  setNetSessionKeys(accountId, loginOk, playOk1, playOk2, serverId = 1) {
    if (!this.initialized) return;
    this.module._aion_net_set_session_keys(accountId >>> 0, loginOk >>> 0, playOk1 >>> 0, playOk2 >>> 0, serverId >>> 0);
  },

  getNetStatus() {
    if (!this.initialized) return { status: 'UNINITIALIZED', stateFlags: 0 };
    const m = this.module;
    return {
      status: m.UTF8ToString(m._aion_net_get_status_summary()),
      stateFlags: m._aion_net_get_state_flags(),
      accountId: m._aion_net_get_account_id(),
      loginOk: m._aion_net_get_login_ok(),
      playOk1: m._aion_net_get_play_ok1(),
      playOk2: m._aion_net_get_play_ok2(),
      selectedWorldId: m._aion_net_get_selected_world_id()
    };
  },


  clearWorldEntityMetaCache() {
    if (this._entityMetaCache) this._entityMetaCache.clear();
    this._entityMetaSpawnVersion = -1;
  },

  /**
   * Zero-copy view directly over WASM WasmEntitySnapshot[] (64B / 16 words per entity).
   * Callers must read synchronously before any WASM memory reallocation.
   */
  getWorldEntitySnapshotsView() {
    if (!this.initialized) {
      return { count: 0, stride: 64, wordsPerEntity: 16, baseWordOffset: 0, snapshotVersion: 0, spawnVersion: 0, u32: null, i32: null, f32: null };
    }
    const m = this.module;
    if (typeof m._aion_world_get_snapshots_ptr !== 'function') {
      return { count: 0, stride: 64, wordsPerEntity: 16, baseWordOffset: 0, snapshotVersion: 0, spawnVersion: 0, u32: null, i32: null, f32: null };
    }
    const count = m._aion_world_get_snapshot_count() | 0;
    const stride = (typeof m._aion_world_get_snapshot_stride === 'function' ? m._aion_world_get_snapshot_stride() : 64) | 0;
    const ptr = m._aion_world_get_snapshots_ptr() >>> 0;
    const snapshotVersion = typeof m._aion_world_get_snapshot_version === 'function' ? (m._aion_world_get_snapshot_version() >>> 0) : 0;
    const spawnVersion = typeof m._aion_world_get_spawn_version === 'function' ? (m._aion_world_get_spawn_version() >>> 0) : 0;
    const wordsPerEntity = (stride > 0 ? stride : 64) >>> 2;
    const buf = m.HEAPU8.buffer;
    const u32 = m.HEAPU32 && m.HEAPU32.buffer === buf ? m.HEAPU32 : new Uint32Array(buf);
    const i32 = m.HEAP32 && m.HEAP32.buffer === buf ? m.HEAP32 : new Int32Array(buf);
    const f32 = m.HEAPF32 && m.HEAPF32.buffer === buf ? m.HEAPF32 : new Float32Array(buf);
    return {
      count,
      stride: stride || 64,
      wordsPerEntity,
      baseWordOffset: ptr >>> 2,
      snapshotVersion,
      spawnVersion,
      u32,
      i32,
      f32
    };
  },

  getWorldEntityMeta(objectId, knownSpawnVersion = null) {
    if (!this.initialized) return null;
    const m = this.module;
    if (!this._entityMetaCache) this._entityMetaCache = new Map();
    const spawnVer = knownSpawnVersion !== null
      ? (knownSpawnVersion >>> 0)
      : (typeof m._aion_world_get_spawn_version === 'function' ? (m._aion_world_get_spawn_version() >>> 0) : 0);
    if (this._entityMetaSpawnVersion !== spawnVer) {
      this._entityMetaCache.clear();
      this._entityMetaSpawnVersion = spawnVer;
    }
    const id = objectId >>> 0;
    if (this._entityMetaCache.has(id)) {
      return this._entityMetaCache.get(id);
    }
    if (typeof m._aion_world_get_entity_meta_json !== 'function') return null;
    const meta = this._parseWasmJsonPtr(m._aion_world_get_entity_meta_json(id), null);
    if (meta) {
      this._entityMetaCache.set(id, meta);
    }
    return meta;
  },

  getWorldEntities() {
    if (!this.initialized) return { count: 0, entities: [] };
    const snap = this.getWorldEntitySnapshotsView();
    if (!snap.u32) {
      const m = this.module;
      const count = m._aion_world_get_entity_count();
      let entities = [];
      try {
        entities = JSON.parse(m.UTF8ToString(m._aion_world_get_entities_json()) || '[]');
      } catch { }
      return { count, entities };
    }
    if (snap.spawnVersion !== this._entityMetaSpawnVersion || snap.count === 0) {
      if (!this._entityMetaCache) this._entityMetaCache = new Map();
      if (snap.count === 0 || this._entityMetaSpawnVersion !== snap.spawnVersion) {
        this._entityMetaCache.clear();
        this._entityMetaSpawnVersion = snap.spawnVersion;
      }
    }
    const entities = new Array(snap.count);
    const { u32, i32, f32, baseWordOffset, wordsPerEntity } = snap;
    for (let i = 0; i < snap.count; i++) {
      const b = baseWordOffset + i * wordsPerEntity;
      const objectId = u32[b] >>> 0;
      const localEntityId = i32[b + 1] | 0;
      const templateId = u32[b + 2] >>> 0;
      const l10nId = u32[b + 3] >>> 0;
      const packedMeta = u32[b + 4] >>> 0;
      const packedState = u32[b + 5] >>> 0;
      const stateFlags = (packedState >>> 16) & 0xFF;
      const meta = this.getWorldEntityMeta(objectId, snap.spawnVersion) || {};
      const obj = {
        objectId,
        entityId: localEntityId,
        localEntityId,
        isNpc: (packedMeta & 1) !== 0,
        name: meta.name || '',
        templateId,
        l10nId,
        titleId: Number(meta.titleId || 0),
        creatureType: Number.isFinite(Number(meta.creatureType)) ? Number(meta.creatureType) : 255,
        state: Number(meta.state || 0),
        level: (packedState >>> 24) & 0xFF,
        race: (packedMeta >>> 1) & 0xF,
        classId: (packedMeta >>> 5) & 0xFF,
        gender: (packedMeta >>> 13) & 0x3,
        hpPct: (packedMeta >>> 15) & 0xFF,
        glideFlag: (packedMeta >>> 23) & 0xFF,
        x: f32[b + 6],
        y: f32[b + 7],
        z: f32[b + 8],
        heading: packedState & 0xFF,
        mask: (packedState >>> 8) & 0xFF,
        moveTypeMask: (packedState >>> 8) & 0xFF,
        stateFlags,
        isMoving: (stateFlags & 1) !== 0,
        destX: f32[b + 9],
        destY: f32[b + 10],
        destZ: f32[b + 11],
        vx: f32[b + 12],
        vy: f32[b + 13],
        vz: f32[b + 14],
        timestampMs: u32[b + 15] >>> 0,
        customDisplay: meta.customDisplay || 0,
        customDeny: meta.customDeny || 0,
        visibleItems: meta.visibleItems || []
      };
      if (meta.appearance) {
        obj.appearance = meta.appearance;
      }
      entities[i] = obj;
    }
    return { count: snap.count, entities };
  }

};
