// engine-wasm/src/AionNetAion.h
// Native C++ AION Classic 5.0 Wire Crypto & Binary Protocol Engine:
// - LoginServer (:2106): BlowfishCipher (PI S-boxes), XOR pass, XOR checksum, 1024-bit RSA ('WEBP')
// - GameServer (:7777): SM_KEY unwrap, EncryptionKeyPair rolling XOR, Classic 5.0 opcode codec
// - Clean-room packet codecs + CIDGenerator replicated world entity tracking.
#pragma once

#include <cstddef>
#include <cstdint>

namespace aion_wasm {

void NetSystemReset();

// LoginServer (:2106)
void NetLoginReset();
bool NetLoginDecryptServerPacket(const uint8_t* bodyData, size_t bodyLen);
uint32_t NetLoginBuildAuthGG();
uint32_t NetLoginBuildLoginPacket(const char* username, const char* password);
uint32_t NetLoginBuildServerListPacket();
uint32_t NetLoginBuildPlayPacket(uint8_t serverId);

// GameServer (:7777)
void NetGameReset();
bool NetGameDecryptServerPacket(const uint8_t* bodyData, size_t bodyLen);
uint32_t NetGameBuildVersionCheck();
uint32_t NetGameBuildL2AuthCheck();
uint32_t NetGameBuildCharacterList();
uint32_t NetGameBuildEnterWorld(uint32_t objectId);
uint32_t NetGameBuildLevelReady();
uint32_t NetGameBuildCreateCharacter(
  const char* accountName,
  const char* charName,
  uint8_t gender,
  uint8_t race,
  uint8_t classId,
  uint32_t heightPercent
);
uint32_t NetGameBuildCreateCharacterWithAppearance(
  const char* accountName,
  const char* charName,
  uint8_t gender,
  uint8_t race,
  uint8_t classId,
  const uint8_t* appearance76,
  uint8_t createType
);
uint32_t NetGameBuildCharacterPasskey(uint8_t type, const uint8_t* passkey48, const uint8_t* newPasskey48);
uint32_t NetGameBuildCheckNickname(const char* nickname);
uint32_t NetGameBuildDeleteCharacter(uint32_t objectId);
uint32_t NetGameBuildRestoreCharacter(uint32_t objectId);
uint32_t NetGameBuildMove(float x, float y, float z, uint8_t heading, uint8_t mask, float x2, float y2, float z2);
uint32_t NetGameBuildTargetSelect(uint32_t targetObjectId, uint8_t selectTargetOfTarget);
uint32_t NetGameBuildChat(uint8_t chatType, const char* utf8Message);
uint32_t NetGameBuildPing();

// Optional session key setter (e.g., testing/direct game connect)
void NetSetSessionKeys(uint32_t accountId, uint32_t loginOk, uint32_t playOk1, uint32_t playOk2, uint8_t serverId);

// TX packet frame output buffer ([2B LE totalLen][encryptedBody...])
const uint8_t* NetGetTxFramePtr();
uint32_t NetGetTxFrameSize();
const uint8_t* NetGetLastRxPlainPtr();
uint32_t NetGetLastRxPlainSize();
uint32_t NetGameBuildRawWire(uint16_t wireOp, const uint8_t* payload, uint32_t payloadLen);

// Last parsed packet event JSON & session state
const char* NetGetLastEventJson();
const char* NetGetStatusSummary();
uint32_t NetGetAccountId();
uint32_t NetGetLoginOk();
uint32_t NetGetPlayOk1();
uint32_t NetGetPlayOk2();
uint32_t NetGetSelectedWorldId();
uint32_t NetGetStateFlags(); // bit0=loginAuthed, bit1=gameKeyReady, bit2=inGame

// Etapa 5 Domain A Heartbeats & Client Settings builders
uint32_t NetGameBuildTimeCheck(uint32_t nanoTime, uint8_t stat);
uint32_t NetGameBuildClientPingState(uint8_t stateType, uint32_t value);
uint32_t NetGameBuildProtocolPingAck(uint32_t token, const char* version);
uint32_t NetGameBuildUiSettingsBegin();
uint32_t NetGameBuildUiSettings(uint8_t settingsType, const uint8_t* data, uint32_t len);
uint32_t NetGameBuildCustomSettings(uint16_t display, uint16_t deny);

// Etapa 6 Domain B TX builders
uint32_t NetGameBuildMoveEx(float x, float y, float z, uint8_t heading, uint8_t mask, float x2, float y2, float z2, uint8_t glideFlag, uint8_t geyserId);
uint32_t NetGameBuildMoveInAir(float x, float y, float z, uint8_t heading, float dx, float dy, float dz);
uint32_t NetGameBuildAttack(uint32_t targetObjectId, uint8_t attackNo, uint16_t timeMs, uint8_t attackType);
uint32_t NetGameBuildCastSpell(uint16_t spellId, uint8_t level, uint8_t targetType, uint32_t targetObjectId, float tx, float ty, float tz, uint16_t hitTimeMs, uint32_t unk);
uint32_t NetGameBuildEmotion(uint8_t emotionType, uint32_t targetOrArg, uint16_t emoteCode, float x, float y, float z, uint8_t heading);
uint32_t NetGameBuildRevive(uint8_t reviveType);
uint32_t NetGameBuildWindstream(uint32_t teleportId, uint32_t distance, uint32_t state);

// Etapa 7 Domains C-F (Inventory, Equip, Dialogs, Quests, Loot, Shop, Map) TX builders
uint32_t NetGameBuildEquipItem(uint8_t action, uint32_t slotLo, uint32_t slotHi, uint32_t itemObjId, uint8_t subSlot);
uint32_t NetGameBuildMoveItem(uint32_t itemObjId, uint8_t sourceStorage, uint8_t destStorage, uint16_t slot);
uint32_t NetGameBuildSplitItem(uint32_t srcObjId, uint32_t amountLo, uint32_t amountHi, uint8_t srcStorage, uint32_t dstObjId, uint8_t dstStorage, uint16_t slot);
uint32_t NetGameBuildUseItem(uint32_t uniqueItemId, uint8_t useType, uint32_t arg1, uint32_t arg2);
uint32_t NetGameBuildShowDialog(uint32_t targetObjectId);
uint32_t NetGameBuildDialogSelect(uint32_t targetObjectId, uint16_t dialogActionId, uint16_t rewardIndex, uint16_t lastPage, uint32_t questId, uint16_t unk);
uint32_t NetGameBuildCloseDialog(uint32_t targetObjectId);
uint32_t NetGameBuildDeleteQuest(uint32_t questId);
uint32_t NetGameBuildStartLoot(uint32_t targetObjectId, uint8_t action);
uint32_t NetGameBuildLootItem(uint32_t targetObjectId, uint32_t index);
uint32_t NetGameBuildBuyItemList(uint32_t sellerObjId, uint16_t tradeActionId, uint16_t count, const uint32_t* tuples4Ptr);
uint32_t NetGameBuildShowMap();

// Etapa 8: ChatServer (:10241) unencrypted [u16_le len][u8 op][payload] + Domain G-H Social/Cutscene/Endgame
bool NetChatDecodeServerPacket(const uint8_t* bodyData, size_t bodyLen);
uint32_t NetChatBuildIni();
uint32_t NetChatBuildSignatureLogin(
  uint8_t gameServerId,
  uint32_t playerId,
  const char* identifierUtf8,
  const char* accountNameUtf8,
  const uint8_t* tokenBytes,
  size_t tokenLen
);
uint32_t NetChatBuildJoinChannel(uint32_t requestId, const char* channelIdentifierUtf8);
uint32_t NetChatBuildLeaveChannel(uint32_t channelId);
uint32_t NetChatBuildChannelMessage(uint32_t channelId, const char* textUtf8);
uint32_t NetChatBuildPing();

uint32_t NetGameBuildChatAuth(uint32_t playerObjectId);
uint32_t NetGameBuildPlayMovieEnd(uint8_t type, uint32_t targetObjectId, uint32_t questId, uint32_t movieId, uint8_t canSkip);
uint32_t NetGameBuildQuestionResponse(uint32_t questionId, uint8_t response, uint32_t senderId);
uint32_t NetGameBuildInviteToGroup(uint8_t inviteType, const char* playerNameUtf8);
uint32_t NetGameBuildLegionAction(uint8_t exOpcode, uint32_t arg1, const char* str1Utf8, const char* str2Utf8);
uint32_t NetGameBuildFriendAdd(const char* targetNameUtf8, const char* messageUtf8);
uint32_t NetGameBuildFriendDel(const char* targetNameUtf8);
uint32_t NetGameBuildCheckMailList(uint8_t expressOnly);
uint32_t NetGameBuildReadMail(uint32_t mailObjId);
uint32_t NetGameBuildSendMail(const char* toUtf8, const char* titleUtf8, const char* msgUtf8, uint32_t itemObjId, uint32_t itemCount, uint32_t kinahLo, uint32_t kinahHi, uint8_t letterType);
uint32_t NetGameBuildGetMailAttachment(uint32_t mailObjId, uint8_t attachmentType);
uint32_t NetGameBuildDeleteMail(uint32_t mailObjId);
uint32_t NetGameBuildBrokerList(uint32_t brokerObjId, uint8_t sortType, uint16_t page, uint16_t listMask);
uint32_t NetGameBuildBrokerRegistered(uint32_t brokerObjId);
uint32_t NetGameBuildBrokerSettleList(uint32_t brokerObjId, uint16_t startPage);
uint32_t NetGameBuildBrokerSettleAccount(uint32_t brokerObjId);
uint32_t NetGameBuildBrokerBuyItem(uint32_t brokerObjId, uint32_t itemUniqueId, uint32_t countLo, uint32_t countHi);
uint32_t NetGameBuildBrokerRegisterItem(uint32_t brokerObjId, uint32_t itemUniqueId, uint32_t priceLo, uint32_t priceHi, uint32_t countLo, uint32_t countHi, uint8_t splitAvail);
uint32_t NetGameBuildBrokerCancel(uint32_t brokerObjId, uint32_t brokerItemId);

// Etapa 5 Zero-Copy Linear-Memory Entity Snapshot Buffer (64 bytes aligned per entity)
struct alignas(16) WasmEntitySnapshot {
  uint32_t objectId;      // +0
  int32_t  localEntityId; // +4
  uint32_t templateId;    // +8
  uint32_t l10nId;        // +12
  uint32_t packedMeta;    // +16: bit0=isNpc,[1..4]=race,[5..12]=classId,[13..14]=gender,[15..22]=hpPct,[23..30]=glideFlag,bit31=hasAppearance
  uint32_t packedState;   // +20: [0..7]=heading,[8..15]=moveTypeMask,[16..23]=stateFlags,[24..31]=level
  float    x;             // +24
  float    y;             // +28
  float    z;             // +32
  float    destX;         // +36
  float    destY;         // +40
  float    destZ;         // +44
  float    vx;            // +48
  float    vy;            // +52
  float    vz;            // +56
  uint32_t timestampMs;   // +60
};
static_assert(sizeof(WasmEntitySnapshot) == 64, "WasmEntitySnapshot must be exactly 64 bytes");

// Replicated World Entities (mapped through CIDGenerator + SM_PLAYER_INFO / SM_NPC_INFO / SM_MOVE)
const uint8_t* WorldGetSnapshotsPtr();
uint32_t WorldGetSnapshotCount();
uint32_t WorldGetSnapshotStride();
uint32_t WorldGetSnapshotVersion();
uint32_t WorldGetSpawnVersion();
const char* WorldGetEntityMetaJson(uint32_t objectId);
uint32_t WorldGetEntityCount();
const char* WorldGetEntitiesJson();

} // namespace aion_wasm
