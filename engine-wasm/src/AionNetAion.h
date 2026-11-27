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

// Last parsed packet event JSON & session state
const char* NetGetLastEventJson();
const char* NetGetStatusSummary();
uint32_t NetGetAccountId();
uint32_t NetGetLoginOk();
uint32_t NetGetPlayOk1();
uint32_t NetGetPlayOk2();
uint32_t NetGetSelectedWorldId();
uint32_t NetGetStateFlags(); // bit0=loginAuthed, bit1=gameKeyReady, bit2=inGame

// Replicated World Entities (mapped through CIDGenerator + SM_PLAYER_INFO / SM_NPC_INFO / SM_MOVE)
uint32_t WorldGetEntityCount();
const char* WorldGetEntitiesJson();

} // namespace aion_wasm
