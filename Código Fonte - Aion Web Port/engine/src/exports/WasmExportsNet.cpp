// engine/src/exports/WasmExportsNet.cpp
// Exported C ABI: AION Classic 5.0 LoginServer, GameServer, ChatServer codecs & Zero-Copy WorldEntitySnapshots.
#include "WasmExportsCommon.h"
#include "AionNetAion.h"

// ---------- Fase 5: AION Classic 5.0 CryNet Wire Crypto, Codecs & CIDGenerator ----------
AION_EXPORT void aion_net_reset() { aion_wasm::NetSystemReset(); }
AION_EXPORT void aion_net_login_reset() { aion_wasm::NetLoginReset(); }
AION_EXPORT int aion_net_login_decrypt_server(const uint8_t* bodyPtr, uint32_t bodyLen) {
  return aion_wasm::NetLoginDecryptServerPacket(bodyPtr, bodyLen) ? 1 : 0;
}
AION_EXPORT uint32_t aion_net_login_build_auth_gg() { return aion_wasm::NetLoginBuildAuthGG(); }
AION_EXPORT uint32_t aion_net_login_build_login(const char* user, const char* pass) {
  return aion_wasm::NetLoginBuildLoginPacket(user, pass);
}
AION_EXPORT uint32_t aion_net_login_build_server_list() { return aion_wasm::NetLoginBuildServerListPacket(); }
AION_EXPORT uint32_t aion_net_login_build_play(uint32_t serverId) {
  return aion_wasm::NetLoginBuildPlayPacket(static_cast<uint8_t>(serverId));
}
AION_EXPORT void aion_net_game_reset() { aion_wasm::NetGameReset(); }
AION_EXPORT int aion_net_game_decrypt_server(const uint8_t* bodyPtr, uint32_t bodyLen) {
  return aion_wasm::NetGameDecryptServerPacket(bodyPtr, bodyLen) ? 1 : 0;
}
AION_EXPORT uint32_t aion_net_game_build_version() { return aion_wasm::NetGameBuildVersionCheck(); }
AION_EXPORT uint32_t aion_net_game_build_l2auth() { return aion_wasm::NetGameBuildL2AuthCheck(); }
AION_EXPORT uint32_t aion_net_game_build_char_list() { return aion_wasm::NetGameBuildCharacterList(); }
AION_EXPORT uint32_t aion_net_game_build_enter_world(uint32_t objectId) {
  return aion_wasm::NetGameBuildEnterWorld(objectId);
}
AION_EXPORT uint32_t aion_net_game_build_level_ready() { return aion_wasm::NetGameBuildLevelReady(); }
AION_EXPORT uint32_t aion_net_game_build_create_char(
    const char* accountName, const char* charName, uint32_t gender, uint32_t race, uint32_t classId, uint32_t heightPct) {
  return aion_wasm::NetGameBuildCreateCharacter(
    accountName,
    charName,
    static_cast<uint8_t>(gender),
    static_cast<uint8_t>(race),
    static_cast<uint8_t>(classId),
    heightPct
  );
}
AION_EXPORT uint32_t aion_net_game_build_create_char_76(
    const char* accountName, const char* charName, uint32_t gender, uint32_t race, uint32_t classId,
    const uint8_t* appearance76, uint32_t createType) {
  return aion_wasm::NetGameBuildCreateCharacterWithAppearance(
    accountName,
    charName,
    static_cast<uint8_t>(gender),
    static_cast<uint8_t>(race),
    static_cast<uint8_t>(classId),
    appearance76,
    static_cast<uint8_t>(createType)
  );
}
AION_EXPORT uint32_t aion_net_game_build_passkey(uint32_t type, const uint8_t* passkey48, const uint8_t* newPasskey48) {
  return aion_wasm::NetGameBuildCharacterPasskey(static_cast<uint8_t>(type), passkey48, newPasskey48);
}
AION_EXPORT uint32_t aion_net_game_build_check_nickname(const char* nickname) {
  return aion_wasm::NetGameBuildCheckNickname(nickname);
}
AION_EXPORT uint32_t aion_net_game_build_delete_char(uint32_t objectId) {
  return aion_wasm::NetGameBuildDeleteCharacter(objectId);
}
AION_EXPORT uint32_t aion_net_game_build_restore_char(uint32_t objectId) {
  return aion_wasm::NetGameBuildRestoreCharacter(objectId);
}
AION_EXPORT uint32_t aion_net_game_build_move(float x, float y, float z, uint32_t heading, uint32_t mask, float x2, float y2, float z2) {
  return aion_wasm::NetGameBuildMove(x, y, z, static_cast<uint8_t>(heading), static_cast<uint8_t>(mask), x2, y2, z2);
}
AION_EXPORT uint32_t aion_net_game_build_target_select(uint32_t targetObjectId, uint32_t selectTargetOfTarget) {
  return aion_wasm::NetGameBuildTargetSelect(targetObjectId, static_cast<uint8_t>(selectTargetOfTarget ? 1 : 0));
}
AION_EXPORT uint32_t aion_net_game_build_chat(uint32_t chatType, const char* utf8Message) {
  return aion_wasm::NetGameBuildChat(static_cast<uint8_t>(chatType), utf8Message);
}
AION_EXPORT uint32_t aion_net_game_build_ping() { return aion_wasm::NetGameBuildPing(); }
AION_EXPORT uint32_t aion_net_game_build_time_check(uint32_t nanoTime, uint32_t stat) {
  return aion_wasm::NetGameBuildTimeCheck(nanoTime, static_cast<uint8_t>(stat));
}
AION_EXPORT uint32_t aion_net_game_build_client_ping_state(uint32_t stateType, uint32_t value) {
  return aion_wasm::NetGameBuildClientPingState(static_cast<uint8_t>(stateType), value);
}
AION_EXPORT uint32_t aion_net_game_build_protocol_ping_ack(uint32_t token, const char* version) {
  return aion_wasm::NetGameBuildProtocolPingAck(token, version);
}
AION_EXPORT uint32_t aion_net_game_build_ui_settings_begin() {
  return aion_wasm::NetGameBuildUiSettingsBegin();
}
AION_EXPORT uint32_t aion_net_game_build_ui_settings(uint32_t settingsType, const uint8_t* data, uint32_t len) {
  return aion_wasm::NetGameBuildUiSettings(static_cast<uint8_t>(settingsType), data, len);
}
AION_EXPORT uint32_t aion_net_game_build_custom_settings(uint32_t display, uint32_t deny) {
  return aion_wasm::NetGameBuildCustomSettings(static_cast<uint16_t>(display), static_cast<uint16_t>(deny));
}
AION_EXPORT uint32_t aion_net_game_build_move_ex(
  float x, float y, float z, uint32_t heading, uint32_t mask,
  float x2, float y2, float z2, uint32_t glideFlag, uint32_t geyserId
) {
  return aion_wasm::NetGameBuildMoveEx(
    x, y, z, static_cast<uint8_t>(heading), static_cast<uint8_t>(mask),
    x2, y2, z2, static_cast<uint8_t>(glideFlag), static_cast<uint8_t>(geyserId)
  );
}
AION_EXPORT uint32_t aion_net_game_build_move_in_air(float x, float y, float z, uint32_t heading, float dx, float dy, float dz) {
  return aion_wasm::NetGameBuildMoveInAir(x, y, z, static_cast<uint8_t>(heading), dx, dy, dz);
}
AION_EXPORT uint32_t aion_net_game_build_attack(uint32_t targetObjectId, uint32_t attackNo, uint32_t timeMs, uint32_t attackType) {
  return aion_wasm::NetGameBuildAttack(targetObjectId, static_cast<uint8_t>(attackNo), static_cast<uint16_t>(timeMs), static_cast<uint8_t>(attackType));
}
AION_EXPORT uint32_t aion_net_game_build_cast_spell(
  uint32_t spellId, uint32_t level, uint32_t targetType, uint32_t targetObjectId,
  float tx, float ty, float tz, uint32_t hitTimeMs, uint32_t unk
) {
  return aion_wasm::NetGameBuildCastSpell(
    static_cast<uint16_t>(spellId), static_cast<uint8_t>(level), static_cast<uint8_t>(targetType),
    targetObjectId, tx, ty, tz, static_cast<uint16_t>(hitTimeMs), unk
  );
}
AION_EXPORT uint32_t aion_net_game_build_emotion(
  uint32_t emotionType, uint32_t targetOrArg, uint32_t emoteCode, float x, float y, float z, uint32_t heading
) {
  return aion_wasm::NetGameBuildEmotion(
    static_cast<uint8_t>(emotionType), targetOrArg, static_cast<uint16_t>(emoteCode), x, y, z, static_cast<uint8_t>(heading)
  );
}
AION_EXPORT uint32_t aion_net_game_build_revive(uint32_t reviveType) {
  return aion_wasm::NetGameBuildRevive(static_cast<uint8_t>(reviveType));
}
AION_EXPORT uint32_t aion_net_game_build_windstream(uint32_t teleportId, uint32_t distance, uint32_t state) {
  return aion_wasm::NetGameBuildWindstream(teleportId, distance, state);
}
AION_EXPORT uint32_t aion_net_game_build_equip_item(uint32_t action, uint32_t slotLo, uint32_t slotHi, uint32_t itemObjId, uint32_t subSlot) {
  return aion_wasm::NetGameBuildEquipItem(static_cast<uint8_t>(action), slotLo, slotHi, itemObjId, static_cast<uint8_t>(subSlot));
}
AION_EXPORT uint32_t aion_net_game_build_move_item(uint32_t itemObjId, uint32_t srcStorage, uint32_t dstStorage, uint32_t slot) {
  return aion_wasm::NetGameBuildMoveItem(itemObjId, static_cast<uint8_t>(srcStorage), static_cast<uint8_t>(dstStorage), static_cast<uint16_t>(slot));
}
AION_EXPORT uint32_t aion_net_game_build_split_item(uint32_t srcObjId, uint32_t amountLo, uint32_t amountHi, uint32_t srcStorage, uint32_t dstObjId, uint32_t dstStorage, uint32_t slot) {
  return aion_wasm::NetGameBuildSplitItem(srcObjId, amountLo, amountHi, static_cast<uint8_t>(srcStorage), dstObjId, static_cast<uint8_t>(dstStorage), static_cast<uint16_t>(slot));
}
AION_EXPORT uint32_t aion_net_game_build_use_item(uint32_t uniqueItemId, uint32_t useType, uint32_t arg1, uint32_t arg2) {
  return aion_wasm::NetGameBuildUseItem(uniqueItemId, static_cast<uint8_t>(useType), arg1, arg2);
}
AION_EXPORT uint32_t aion_net_game_build_show_dialog(uint32_t targetObjId) {
  return aion_wasm::NetGameBuildShowDialog(targetObjId);
}
AION_EXPORT uint32_t aion_net_game_build_dialog_select(uint32_t targetObjId, uint32_t dialogActionId, uint32_t rewardIndex, uint32_t lastPage, uint32_t questId, uint32_t unk) {
  return aion_wasm::NetGameBuildDialogSelect(targetObjId, static_cast<uint16_t>(dialogActionId), static_cast<uint16_t>(rewardIndex), static_cast<uint16_t>(lastPage), questId, static_cast<uint16_t>(unk));
}
AION_EXPORT uint32_t aion_net_game_build_close_dialog(uint32_t targetObjId) {
  return aion_wasm::NetGameBuildCloseDialog(targetObjId);
}
AION_EXPORT uint32_t aion_net_game_build_delete_quest(uint32_t questId) {
  return aion_wasm::NetGameBuildDeleteQuest(questId);
}
AION_EXPORT uint32_t aion_net_game_build_start_loot(uint32_t targetObjId, uint32_t action) {
  return aion_wasm::NetGameBuildStartLoot(targetObjId, static_cast<uint8_t>(action));
}
AION_EXPORT uint32_t aion_net_game_build_loot_item(uint32_t targetObjId, uint32_t index) {
  return aion_wasm::NetGameBuildLootItem(targetObjId, index);
}
AION_EXPORT uint32_t aion_net_game_build_buy_item_list(uint32_t sellerObjId, uint32_t tradeActionId, uint32_t count, const uint32_t* tuples4Ptr) {
  return aion_wasm::NetGameBuildBuyItemList(sellerObjId, static_cast<uint16_t>(tradeActionId), static_cast<uint16_t>(count), tuples4Ptr);
}
AION_EXPORT uint32_t aion_net_game_build_show_map() {
  return aion_wasm::NetGameBuildShowMap();
}
AION_EXPORT void aion_net_set_session_keys(uint32_t accountId, uint32_t loginOk, uint32_t playOk1, uint32_t playOk2, uint32_t serverId) {
  aion_wasm::NetSetSessionKeys(accountId, loginOk, playOk1, playOk2, static_cast<uint8_t>(serverId));
}
AION_EXPORT const uint8_t* aion_net_get_tx_ptr() { return aion_wasm::NetGetTxFramePtr(); }
AION_EXPORT uint32_t aion_net_get_tx_size() { return aion_wasm::NetGetTxFrameSize(); }
AION_EXPORT const uint8_t* aion_net_get_last_rx_plain_ptr() { return aion_wasm::NetGetLastRxPlainPtr(); }
AION_EXPORT uint32_t aion_net_get_last_rx_plain_size() { return aion_wasm::NetGetLastRxPlainSize(); }
AION_EXPORT uint32_t aion_net_game_build_raw_wire(uint32_t wireOp, const uint8_t* payloadPtr, uint32_t payloadLen) {
  return aion_wasm::NetGameBuildRawWire(static_cast<uint16_t>(wireOp & 0xFFFFu), payloadPtr, payloadLen);
}
AION_EXPORT const char* aion_net_get_last_event_json() { return aion_wasm::NetGetLastEventJson(); }
AION_EXPORT const char* aion_net_get_status_summary() { return aion_wasm::NetGetStatusSummary(); }
AION_EXPORT uint32_t aion_net_get_account_id() { return aion_wasm::NetGetAccountId(); }
AION_EXPORT uint32_t aion_net_get_login_ok() { return aion_wasm::NetGetLoginOk(); }
AION_EXPORT uint32_t aion_net_get_play_ok1() { return aion_wasm::NetGetPlayOk1(); }
AION_EXPORT uint32_t aion_net_get_play_ok2() { return aion_wasm::NetGetPlayOk2(); }
AION_EXPORT uint32_t aion_net_get_selected_world_id() { return aion_wasm::NetGetSelectedWorldId(); }
AION_EXPORT uint32_t aion_net_get_state_flags() { return aion_wasm::NetGetStateFlags(); }
AION_EXPORT const uint8_t* aion_world_get_snapshots_ptr() { return aion_wasm::WorldGetSnapshotsPtr(); }
AION_EXPORT uint32_t aion_world_get_snapshot_count() { return aion_wasm::WorldGetSnapshotCount(); }
AION_EXPORT uint32_t aion_world_get_snapshot_stride() { return aion_wasm::WorldGetSnapshotStride(); }
AION_EXPORT uint32_t aion_world_get_snapshot_version() { return aion_wasm::WorldGetSnapshotVersion(); }
AION_EXPORT uint32_t aion_world_get_spawn_version() { return aion_wasm::WorldGetSpawnVersion(); }
AION_EXPORT const char* aion_world_get_entity_meta_json(uint32_t objectId) { return aion_wasm::WorldGetEntityMetaJson(objectId); }
AION_EXPORT uint32_t aion_world_get_entity_count() { return aion_wasm::WorldGetEntityCount(); }
AION_EXPORT const char* aion_world_get_entities_json() { return aion_wasm::WorldGetEntitiesJson(); }


AION_EXPORT int aion_net_chat_decrypt_packet(const uint8_t* bodyPtr, uint32_t bodyLen) {
  return aion_wasm::NetChatDecodeServerPacket(bodyPtr, bodyLen) ? 1 : 0;
}
AION_EXPORT uint32_t aion_net_chat_build_ini() { return aion_wasm::NetChatBuildIni(); }
AION_EXPORT uint32_t aion_net_chat_build_signature_login(
  uint32_t gameServerId,
  uint32_t playerId,
  const char* identifierUtf8,
  const char* accountNameUtf8,
  const uint8_t* tokenPtr,
  uint32_t tokenLen
) {
  return aion_wasm::NetChatBuildSignatureLogin(
    static_cast<uint8_t>(gameServerId),
    playerId,
    identifierUtf8,
    accountNameUtf8,
    tokenPtr,
    tokenLen
  );
}
AION_EXPORT uint32_t aion_net_chat_build_join_channel(uint32_t requestId, const char* channelIdentUtf8) {
  return aion_wasm::NetChatBuildJoinChannel(requestId, channelIdentUtf8);
}
AION_EXPORT uint32_t aion_net_chat_build_leave_channel(uint32_t channelId) {
  return aion_wasm::NetChatBuildLeaveChannel(channelId);
}
AION_EXPORT uint32_t aion_net_chat_build_channel_message(uint32_t channelId, const char* textUtf8) {
  return aion_wasm::NetChatBuildChannelMessage(channelId, textUtf8);
}
AION_EXPORT uint32_t aion_net_chat_build_ping() { return aion_wasm::NetChatBuildPing(); }

AION_EXPORT uint32_t aion_net_game_build_chat_auth(uint32_t playerObjectId) {
  return aion_wasm::NetGameBuildChatAuth(playerObjectId);
}
AION_EXPORT uint32_t aion_net_game_build_play_movie_end(uint32_t type, uint32_t targetObjectId, uint32_t questId, uint32_t movieId, uint32_t canSkip) {
  return aion_wasm::NetGameBuildPlayMovieEnd(static_cast<uint8_t>(type), targetObjectId, questId, movieId, static_cast<uint8_t>(canSkip));
}
AION_EXPORT uint32_t aion_net_game_build_question_response(uint32_t questionId, uint32_t response, uint32_t senderId) {
  return aion_wasm::NetGameBuildQuestionResponse(questionId, static_cast<uint8_t>(response), senderId);
}
AION_EXPORT uint32_t aion_net_game_build_invite_to_group(uint32_t inviteType, const char* playerNameUtf8) {
  return aion_wasm::NetGameBuildInviteToGroup(static_cast<uint8_t>(inviteType), playerNameUtf8);
}
AION_EXPORT uint32_t aion_net_game_build_legion_action(uint32_t exOpcode, uint32_t arg1, const char* str1Utf8, const char* str2Utf8) {
  return aion_wasm::NetGameBuildLegionAction(static_cast<uint8_t>(exOpcode), arg1, str1Utf8, str2Utf8);
}
AION_EXPORT uint32_t aion_net_game_build_friend_add(const char* targetNameUtf8, const char* msgUtf8) {
  return aion_wasm::NetGameBuildFriendAdd(targetNameUtf8, msgUtf8);
}
AION_EXPORT uint32_t aion_net_game_build_friend_del(const char* targetNameUtf8) {
  return aion_wasm::NetGameBuildFriendDel(targetNameUtf8);
}
AION_EXPORT uint32_t aion_net_game_build_check_mail_list(uint32_t expressOnly) {
  return aion_wasm::NetGameBuildCheckMailList(static_cast<uint8_t>(expressOnly));
}
AION_EXPORT uint32_t aion_net_game_build_read_mail(uint32_t mailObjId) {
  return aion_wasm::NetGameBuildReadMail(mailObjId);
}
AION_EXPORT uint32_t aion_net_game_build_send_mail(
  const char* toUtf8, const char* titleUtf8, const char* msgUtf8,
  uint32_t itemObjId, uint32_t itemCount, uint32_t kinahLo, uint32_t kinahHi, uint32_t letterType
) {
  return aion_wasm::NetGameBuildSendMail(toUtf8, titleUtf8, msgUtf8, itemObjId, itemCount, kinahLo, kinahHi, static_cast<uint8_t>(letterType));
}
AION_EXPORT uint32_t aion_net_game_build_get_mail_attachment(uint32_t mailObjId, uint32_t attachType) {
  return aion_wasm::NetGameBuildGetMailAttachment(mailObjId, static_cast<uint8_t>(attachType));
}
AION_EXPORT uint32_t aion_net_game_build_delete_mail(uint32_t mailObjId) {
  return aion_wasm::NetGameBuildDeleteMail(mailObjId);
}
AION_EXPORT uint32_t aion_net_game_build_broker_list(uint32_t brokerObjId, uint32_t sortType, uint32_t page, uint32_t listMask) {
  return aion_wasm::NetGameBuildBrokerList(brokerObjId, static_cast<uint8_t>(sortType), static_cast<uint16_t>(page), static_cast<uint16_t>(listMask));
}
AION_EXPORT uint32_t aion_net_game_build_broker_registered(uint32_t brokerObjId) {
  return aion_wasm::NetGameBuildBrokerRegistered(brokerObjId);
}
AION_EXPORT uint32_t aion_net_game_build_broker_settle_list(uint32_t brokerObjId, uint32_t startPage) {
  return aion_wasm::NetGameBuildBrokerSettleList(brokerObjId, static_cast<uint16_t>(startPage));
}
AION_EXPORT uint32_t aion_net_game_build_broker_settle_account(uint32_t brokerObjId) {
  return aion_wasm::NetGameBuildBrokerSettleAccount(brokerObjId);
}
AION_EXPORT uint32_t aion_net_game_build_broker_buy_item(uint32_t brokerObjId, uint32_t itemUniqueId, uint32_t countLo, uint32_t countHi) {
  return aion_wasm::NetGameBuildBrokerBuyItem(brokerObjId, itemUniqueId, countLo, countHi);
}
AION_EXPORT uint32_t aion_net_game_build_broker_register_item(
  uint32_t brokerObjId, uint32_t itemUniqueId, uint32_t priceLo, uint32_t priceHi, uint32_t countLo, uint32_t countHi, uint32_t splitAvail
) {
  return aion_wasm::NetGameBuildBrokerRegisterItem(brokerObjId, itemUniqueId, priceLo, priceHi, countLo, countHi, static_cast<uint8_t>(splitAvail));
}
AION_EXPORT uint32_t aion_net_game_build_broker_cancel(uint32_t brokerObjId, uint32_t brokerItemId) {
  return aion_wasm::NetGameBuildBrokerCancel(brokerObjId, brokerItemId);
}


