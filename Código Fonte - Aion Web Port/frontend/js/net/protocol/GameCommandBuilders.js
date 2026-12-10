// frontend/js/net/protocol/GameCommandBuilders.js
// Client-to-GameServer CM_* gameplay command transmitters (combat, movement, inventory, dialog, social, mail, broker).

import {
  VDLL_OPCODES,
  encodeAionLookBuyPayload,
  encodeBrClientInfoPayload,
  encodeBrItemQueryPayload
} from '../VersionDllProtocolBridge.js';
import { buildGlobalTradeBuyPayload } from '../WebCompatibilityAdapter.js';
import {
  EXT_CLIENT_OPCODES,
  encodeClassicClientOpcode,
  buildCmTitleSetPayload,
  buildCmMotionPayload,
  buildCmGatherPayload,
  buildCmMacroCreatePayload,
  buildCmMacroDeletePayload
} from './ExtendedPacketCodecs.js';

export const gameCommandBuilderMethods = {
  enterWorld(objectId) {
    if (!this.wasm?.initialized) return false;
    this.selectedChar = this.characters.find((c) => c.objectId === objectId) || { objectId };
    return this._sendOrError(this.wasm.gameBuildEnterWorld(objectId));
  },

  quitToCharSelect() {
    if (!this.wasm?.initialized || !this.ws || this.ws.readyState !== 1) return false;
    this.disconnectChatServer?.();
    this.selectedTarget = null;
    this.playerStats = null;
    // CM_QUIT (logical op 3 -> wire 0x00F1) with stayConnected=1 returns GameServer from IN_GAME to AUTHED cleanly
    const quitFrame = this.wasm.gameBuildRawWire?.(0x00F1, new Uint8Array([1]));
    const sent = quitFrame?.byteLength ? this._sendFrame(quitFrame) : false;
    this._setPhase('CHAR_SELECT', 'Retornando à seleção de personagem...');
    const tmr = setTimeout(() => {
      if (this.ws && this.ws.readyState === 1 && this.phase === 'CHAR_SELECT') {
        const listFrame = this.wasm?.gameBuildCharacterList?.();
        if (listFrame?.byteLength) this._sendFrame(listFrame);
      }
    }, 180);
    if (tmr?.unref) tmr.unref();
    return sent;
  },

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
  },

  submitPasskey({ type = 3, passkey = '', newPasskey = '' } = {}) {
    if (!this.wasm?.initialized) return false;
    return this._sendOrError(this.wasm.gameBuildCharacterPasskey({ type, passkey, newPasskey }));
  },

  checkNickname(nickname) {
    if (!this.wasm?.initialized || !nickname) return false;
    return this._sendOrError(this.wasm.gameBuildCheckNickname(nickname));
  },

  deleteCharacter(objectId) {
    if (!this.wasm?.initialized) return false;
    return this._sendOrError(this.wasm.gameBuildDeleteCharacter(objectId));
  },

  sendMove(x, y, z, heading = 0, mask = 0xE0, x2 = x, y2 = y, z2 = z, glideFlag = 0, geyserId = 0) {
    if (this.phase !== 'IN_WORLD') return false;
    if ((mask & 0x04) !== 0 && this.wasm?.gameBuildMoveEx) {
      return this._sendFrame(this.wasm.gameBuildMoveEx(x, y, z, heading, mask, x2, y2, z2, glideFlag, geyserId));
    }
    return this._sendFrame(this.wasm.gameBuildMove(x, y, z, heading, mask, x2, y2, z2));
  },

  sendMoveInAir(x, y, z, heading = 0, dx = 0, dy = 0, dz = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildMoveInAir) return false;
    return this._sendFrame(this.wasm.gameBuildMoveInAir(x, y, z, heading, dx, dy, dz));
  },

  sendAttack(targetObjectId, attackNo = null, timeMs = 0, attackType = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildAttack) return false;
    const atkNo = attackNo === null ? ((this._attackCounter = (this._attackCounter + 1) & 0xFF)) : (attackNo & 0xFF);
    return this._sendFrame(this.wasm.gameBuildAttack(targetObjectId >>> 0, atkNo, timeMs & 0xFFFF, attackType & 0xFF));
  },

  sendCastSpell({ spellId = 0, level = 1, targetType = 0, targetObjectId = 0, x = 0, y = 0, z = 0, hitTimeMs = 0, unk = 0 } = {}) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildCastSpell) return false;
    return this._sendFrame(this.wasm.gameBuildCastSpell({ spellId, level, targetType, targetObjectId, x, y, z, hitTimeMs, unk }));
  },

  sendEmotion(emotionType = 0, targetOrArg = 0, emoteCode = 0, x = 0, y = 0, z = 0, heading = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildEmotion) return false;
    return this._sendFrame(this.wasm.gameBuildEmotion(emotionType, targetOrArg, emoteCode, x, y, z, heading));
  },

  sendToggleFly(flying = true) {
    return this.sendEmotion(flying ? 13 : 14);
  },

  sendGlide(gliding = true) {
    return this.sendEmotion(gliding ? 46 : 47);
  },

  sendRevive(reviveType = 1) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildRevive) return false;
    return this._sendFrame(this.wasm.gameBuildRevive(reviveType & 0xFF));
  },

  sendWindstream(teleportId = 0, distance = 0, state = 1) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildWindstream) return false;
    return this._sendFrame(this.wasm.gameBuildWindstream(teleportId >>> 0, distance >>> 0, state >>> 0));
  },

  sendTargetSelect(objectId, selectTargetOfTarget = false) {
    if (this.phase !== 'IN_WORLD') return false;
    return this._sendFrame(this.wasm.gameBuildTargetSelect(objectId >>> 0, selectTargetOfTarget));
  },

  sendChat(utf8Message, chatType = 0) {
    if (this.phase !== 'IN_WORLD' || !utf8Message) return false;
    if (this.compat?.sessionState?.shouldSuppressClientWireOpcode(0x0099)) return false;
    return this._sendFrame(this.wasm.gameBuildChat(chatType, String(utf8Message)));
  },

  sendEquipItem(action = 0, slotMask = 0n, itemObjectId = 0, subSlot = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildEquipItem) return false;
    return this._sendFrame(this.wasm.gameBuildEquipItem(action, slotMask, itemObjectId, subSlot));
  },

  sendMoveItem(itemObjectId = 0, sourceStorage = 0, destinationStorage = 0, slot = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildMoveItem) return false;
    return this._sendFrame(this.wasm.gameBuildMoveItem(itemObjectId, sourceStorage, destinationStorage, slot));
  },

  sendSplitItem(sourceObjectId = 0, count = 1, sourceStorage = 0, destinationObjectId = 0, destinationStorage = 0, slot = -1) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildSplitItem) return false;
    return this._sendFrame(this.wasm.gameBuildSplitItem(sourceObjectId, count, sourceStorage, destinationObjectId, destinationStorage, slot));
  },

  sendUseItem(uniqueItemId = 0, useType = 0, arg1 = 0, arg2 = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildUseItem) return false;
    return this._sendFrame(this.wasm.gameBuildUseItem(uniqueItemId, useType, arg1, arg2));
  },

  sendShowDialog(targetObjectId = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildShowDialog) return false;
    return this._sendFrame(this.wasm.gameBuildShowDialog(targetObjectId));
  },

  sendDialogSelect(targetObjectId = 0, dialogActionId = 0, rewardIndex = 0, lastPage = 0, questId = 0, unk = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildDialogSelect) return false;
    return this._sendFrame(this.wasm.gameBuildDialogSelect(targetObjectId, dialogActionId, rewardIndex, lastPage, questId, unk));
  },

  sendCloseDialog(targetObjectId = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildCloseDialog) return false;
    this.activeDialog = null;
    return this._sendFrame(this.wasm.gameBuildCloseDialog(targetObjectId));
  },

  sendDeleteQuest(questId = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildDeleteQuest) return false;
    if (this.compat?.sessionState?.shouldSuppressClientWireOpcode(0x0122)) return false;
    return this._sendFrame(this.wasm.gameBuildDeleteQuest(questId));
  },

  sendStartLoot(targetObjectId = 0, action = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildStartLoot) return false;
    return this._sendFrame(this.wasm.gameBuildStartLoot(targetObjectId, action));
  },

  sendLootItem(targetObjectId = 0, index = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildLootItem) return false;
    return this._sendFrame(this.wasm.gameBuildLootItem(targetObjectId, index));
  },

  sendBuyItemList(sellerObjectId = 0, tradeActionId = 0, items = []) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildBuyItemList) return false;
    if (this.compat?.sessionState?.shouldSuppressClientWireOpcode(0x00C1)) return false;
    return this._sendFrame(this.wasm.gameBuildBuyItemList(sellerObjectId, tradeActionId, items));
  },

  sendShowMap() {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildShowMap) return false;
    return this._sendFrame(this.wasm.gameBuildShowMap());
  },

  // ---------- Etapa 8: ChatServer (:10241) + Domain G-H Actions ----------

  sendPlayMovieEnd({ isMovie = false, targetObjectId = 0, questId = 0, cutsceneId = 0, canSkip = true } = {}) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildPlayMovieEnd) return false;
    return this._sendFrame(this.wasm.gameBuildPlayMovieEnd(isMovie ? 1 : 0, targetObjectId, questId, cutsceneId, canSkip ? 1 : 0));
  },

  sendQuestionResponse(questionId = 0, accepted = true, senderId = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildQuestionResponse) return false;
    return this._sendFrame(this.wasm.gameBuildQuestionResponse(questionId, accepted ? 1 : 0, senderId));
  },

  sendInviteToGroup(playerName, inviteType = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildInviteToGroup || !playerName) return false;
    if (this.compat?.sessionState?.shouldSuppressClientWireOpcode(0x0113)) return false;
    return this._sendFrame(this.wasm.gameBuildInviteToGroup(inviteType, String(playerName)));
  },

  sendLegionAction(exOpcode = 0x08, arg1 = 0, str1 = '', str2 = '') {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildLegionAction) return false;
    if (this.compat?.sessionState?.shouldSuppressClientWireOpcode(0x00FD)) return false;
    return this._sendFrame(this.wasm.gameBuildLegionAction(exOpcode, arg1, str1, str2));
  },

  sendFriendAdd(targetName, message = '') {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildFriendAdd || !targetName) return false;
    if (this.compat?.sessionState?.shouldSuppressClientWireOpcode(0x013D)) return false;
    return this._sendFrame(this.wasm.gameBuildFriendAdd(String(targetName), String(message || '')));
  },

  sendFriendDel(targetName) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildFriendDel || !targetName) return false;
    if (this.compat?.sessionState?.shouldSuppressClientWireOpcode(0x0102)) return false;
    return this._sendFrame(this.wasm.gameBuildFriendDel(String(targetName)));
  },

  sendCheckMailList(expressOnly = false) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildCheckMailList) return false;
    return this._sendFrame(this.wasm.gameBuildCheckMailList(expressOnly ? 1 : 0));
  },

  sendReadMail(mailObjectId) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildReadMail) return false;
    return this._sendFrame(this.wasm.gameBuildReadMail(mailObjectId));
  },

  sendSendMail({ to = '', title = '', message = '', itemObjectId = 0, itemCount = 0, kinah = 0, letterType = 0 } = {}) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildSendMail || !to) return false;
    return this._sendFrame(this.wasm.gameBuildSendMail(to, title, message, itemObjectId, itemCount, kinah, letterType));
  },

  sendGetMailAttachment(mailObjectId, attachmentType = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildGetMailAttachment) return false;
    return this._sendFrame(this.wasm.gameBuildGetMailAttachment(mailObjectId, attachmentType));
  },

  sendDeleteMail(mailObjectId) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildDeleteMail) return false;
    return this._sendFrame(this.wasm.gameBuildDeleteMail(mailObjectId));
  },

  sendBrokerList(brokerObjectId = 0, sortType = 1, page = 0, listMask = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildBrokerList) return false;
    return this._sendFrame(this.wasm.gameBuildBrokerList(brokerObjectId, sortType, page, listMask));
  },

  sendBrokerRegistered(brokerObjectId = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildBrokerRegistered) return false;
    return this._sendFrame(this.wasm.gameBuildBrokerRegistered(brokerObjectId));
  },

  sendBrokerSettleList(brokerObjectId = 0, startPage = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildBrokerSettleList) return false;
    return this._sendFrame(this.wasm.gameBuildBrokerSettleList(brokerObjectId, startPage));
  },

  sendBrokerSettleAccount(brokerObjectId = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildBrokerSettleAccount) return false;
    return this._sendFrame(this.wasm.gameBuildBrokerSettleAccount(brokerObjectId));
  },

  sendBrokerBuyItem(brokerObjectId = 0, itemUniqueId = 0, count = 1) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildBrokerBuyItem) return false;
    return this._sendFrame(this.wasm.gameBuildBrokerBuyItem(brokerObjectId, itemUniqueId, count));
  },

  sendBrokerRegisterItem(brokerObjectId = 0, itemUniqueId = 0, price = 1, count = 1, splitAvailable = false) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildBrokerRegisterItem) return false;
    return this._sendFrame(this.wasm.gameBuildBrokerRegisterItem(brokerObjectId, itemUniqueId, price, count, splitAvailable));
  },

  sendBrokerCancel(brokerObjectId = 0, brokerItemId = 0) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildBrokerCancel) return false;
    if (this.compat?.sessionState?.shouldSuppressClientWireOpcode(0x0172)) return false;
    return this._sendFrame(this.wasm.gameBuildBrokerCancel(brokerObjectId, brokerItemId));
  },

  // ---------- Version.dll Custom Wire Builders (Charge, AionLook, TemplateSync, GlobalTrade) ----------

  sendRawWirePacket(wireOp, payloadBytes = null) {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildRawWire) return false;
    if (this.compat?.sessionState?.shouldSuppressClientWireOpcode(wireOp)) return false;
    return this._sendFrame(this.wasm.gameBuildRawWire(wireOp, payloadBytes));
  },

  sendChargeSkillFire() {
    return this.sendRawWirePacket(VDLL_OPCODES.CM_USE_CHARGE_SKILL_WIRE, null);
  },

  sendAionLookShopRequest(isPtBr = false) {
    return this.sendRawWirePacket(VDLL_OPCODES.CM_AIONLOOK_SHOP_REQ_WIRE, encodeBrClientInfoPayload(isPtBr));
  },

  sendAionLookShopBuy(lines = []) {
    const safe = Array.isArray(lines) ? lines : [];
    if (safe.length === 0) return false;
    const first = safe[0] || {};
    if (this.compat?.sessionState && !this.compat.sessionState.canSubmitAionLookPurchase(first.goodsId || 0, first.quantity || 1, safe.length)) {
      return false;
    }
    return this.sendRawWirePacket(VDLL_OPCODES.CM_AIONLOOK_SHOP_BUY_WIRE, encodeAionLookBuyPayload(safe));
  },

  sendBrClientInfo(isPtBr = false) {
    return this.sendRawWirePacket(VDLL_OPCODES.CM_BR_CLIENT_INFO_WIRE, encodeBrClientInfoPayload(isPtBr));
  },

  sendBrItemQuery(itemIds = []) {
    const payload = encodeBrItemQueryPayload(itemIds);
    if (payload.byteLength <= 2) return false;
    return this.sendRawWirePacket(VDLL_OPCODES.CM_BR_ITEM_QUERY_WIRE, payload);
  },

  sendGlobalTradeBuy(listingId, count = 1) {
    const split = this.compat?.capabilities?.globalTrade?.splitBuyEnabled !== false;
    const payload = buildGlobalTradeBuyPayload(listingId, count, { splitBuyEnabled: split });
    return this.sendRawWirePacket(VDLL_OPCODES.CM_GLOBAL_TRADE_BUY_WIRE, payload);
  },

  sendSetTitle(titleId = -1, bonusTitleId = -1) {
    return this.sendRawWirePacket(encodeClassicClientOpcode(EXT_CLIENT_OPCODES.CM_TITLE_SET), buildCmTitleSetPayload(titleId, bonusTitleId));
  },

  sendSetMotion(motionId = 0, slot = 1) {
    return this.sendRawWirePacket(encodeClassicClientOpcode(EXT_CLIENT_OPCODES.CM_MOTION), buildCmMotionPayload(motionId, slot));
  },

  sendGather(actionId = 0) {
    return this.sendRawWirePacket(encodeClassicClientOpcode(EXT_CLIENT_OPCODES.CM_GATHER), buildCmGatherPayload(actionId));
  },

  sendMacroCreate(slot = 1, macroXml = '') {
    return this.sendRawWirePacket(encodeClassicClientOpcode(EXT_CLIENT_OPCODES.CM_MACRO_CREATE), buildCmMacroCreatePayload(slot, macroXml));
  },

  sendMacroDelete(slot = 1) {
    return this.sendRawWirePacket(encodeClassicClientOpcode(EXT_CLIENT_OPCODES.CM_MACRO_DELETE), buildCmMacroDeletePayload(slot));
  },

  sendClaimDaevaPassReward(rewardId = 1) {
    const buf = new ArrayBuffer(4);
    new DataView(buf).setUint32(0, Math.max(0, Number(rewardId) | 0), true);
    return this.sendRawWirePacket(0x018F, new Uint8Array(buf));
  }
};
