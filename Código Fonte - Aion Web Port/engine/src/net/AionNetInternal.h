// engine/src/net/AionNetInternal.h
// Internal byte codecs, Blowfish/RSA/GameServer crypto, entity state, and domain packet dispatcher declarations.
#pragma once

#include "AionNetAion.h"
#include "WebSystemPal.h"
#include "IDGenerator.h"
#include <array>
#include <cstdint>
#include <cstring>
#include <string>
#include <unordered_map>
#include <vector>

namespace aion_wasm {
namespace net_detail {

static constexpr char STATIC_GAME_KEY[65] = "nKO/WctQ0AVLbpzfBkS6NevDYT8ourG5CRlmdjyJ72aswx4EPq1UgZhFMXH?3iI9";
static constexpr uint8_t GAME_STATIC_SERVER_BYTE = 0x65;
static constexpr uint8_t GAME_STATIC_CLIENT_BYTE = 0x6F;

void AppendJsonStr(std::string& out, const std::string& s);
void AppendUtf8Char(std::string& out, uint32_t cp);

struct ByteReader {
  const uint8_t* ptr = nullptr;
  size_t len = 0;
  size_t pos = 0;

  size_t Remaining() const { return pos < len ? len - pos : 0; }
  bool Skip(size_t n) {
    if (Remaining() < n) return false;
    pos += n;
    return true;
  }
  uint8_t ReadU8() { return pos < len ? ptr[pos++] : 0; }
  uint16_t PeekU16() const {
    if (Remaining() < 2) return 0;
    return static_cast<uint16_t>(ptr[pos]) | (static_cast<uint16_t>(ptr[pos + 1]) << 8);
  }
  uint16_t ReadU16() {
    if (Remaining() < 2) return 0;
    uint16_t v = static_cast<uint16_t>(ptr[pos]) | (static_cast<uint16_t>(ptr[pos + 1]) << 8);
    pos += 2;
    return v;
  }
  uint32_t ReadU32() {
    if (Remaining() < 4) return 0;
    uint32_t v = static_cast<uint32_t>(ptr[pos]) |
      (static_cast<uint32_t>(ptr[pos + 1]) << 8) |
      (static_cast<uint32_t>(ptr[pos + 2]) << 16) |
      (static_cast<uint32_t>(ptr[pos + 3]) << 24);
    pos += 4;
    return v;
  }
  uint64_t ReadU64() {
    const uint64_t lo = static_cast<uint64_t>(ReadU32());
    const uint64_t hi = static_cast<uint64_t>(ReadU32());
    return lo | (hi << 32);
  }
  int32_t ReadI32() { return static_cast<int32_t>(ReadU32()); }
  float ReadF32() {
    uint32_t u = ReadU32();
    float f = 0.0f;
    std::memcpy(&f, &u, 4);
    return f;
  }
  std::string ReadWStr() {
    std::string out;
    while (Remaining() >= 2) {
      uint16_t ch = ReadU16();
      if (ch == 0) break;
      AppendUtf8Char(out, ch);
    }
    return out;
  }
  std::string ReadFixedWStr(size_t charCount) {
    const size_t totalBytes = (charCount + 1) * 2;
    if (Remaining() < totalBytes) {
      Skip(Remaining());
      return {};
    }
    const size_t start = pos;
    std::string out = ReadWStr();
    pos = start + totalBytes;
    return out;
  }
  std::string ReadWStrUnits(size_t charUnits) {
    std::string out;
    for (size_t i = 0; i < charUnits && Remaining() >= 2; ++i) {
      uint16_t ch = ReadU16();
      if (ch != 0) AppendUtf8Char(out, ch);
    }
    return out;
  }
};

struct ByteWriter {
  std::vector<uint8_t> buf;
  void WriteU8(uint8_t v) { buf.push_back(v); }
  void WriteU16(uint16_t v) {
    buf.push_back(static_cast<uint8_t>(v & 0xFF));
    buf.push_back(static_cast<uint8_t>((v >> 8) & 0xFF));
  }
  void WriteU32(uint32_t v) {
    buf.push_back(static_cast<uint8_t>(v & 0xFF));
    buf.push_back(static_cast<uint8_t>((v >> 8) & 0xFF));
    buf.push_back(static_cast<uint8_t>((v >> 16) & 0xFF));
    buf.push_back(static_cast<uint8_t>((v >> 24) & 0xFF));
  }
  void WriteU64(uint64_t v) {
    WriteU32(static_cast<uint32_t>(v & 0xFFFFFFFFull));
    WriteU32(static_cast<uint32_t>((v >> 32) & 0xFFFFFFFFull));
  }
  void WriteF32(float f) {
    uint32_t u = 0;
    std::memcpy(&u, &f, 4);
    WriteU32(u);
  }
  void WriteBytes(const uint8_t* p, size_t n) {
    if (p && n) buf.insert(buf.end(), p, p + n);
  }
  void WriteZeros(size_t n) { buf.insert(buf.end(), n, 0); }
  uint16_t WriteWStrInternal(const char* utf8, bool appendNull) {
    uint16_t units = 0;
    if (utf8) {
      const uint8_t* p = reinterpret_cast<const uint8_t*>(utf8);
      while (*p) {
        uint32_t cp = *p++;
        if (cp >= 0x80) {
          if ((cp & 0xE0) == 0xC0 && (p[0] & 0xC0) == 0x80) {
            cp = ((cp & 0x1F) << 6) | (*p++ & 0x3F);
          } else if ((cp & 0xF0) == 0xE0 && (p[0] & 0xC0) == 0x80 && (p[1] & 0xC0) == 0x80) {
            cp = ((cp & 0x0F) << 12) | ((p[0] & 0x3F) << 6) | (p[1] & 0x3F);
            p += 2;
          } else if ((cp & 0xF8) == 0xF0 && (p[0] & 0xC0) == 0x80 && (p[1] & 0xC0) == 0x80 && (p[2] & 0xC0) == 0x80) {
            cp = ((cp & 0x07) << 18) | ((p[0] & 0x3F) << 12) | ((p[1] & 0x3F) << 6) | (p[2] & 0x3F);
            p += 3;
          }
        }
        if (cp <= 0xFFFF) {
          WriteU16(static_cast<uint16_t>(cp));
          ++units;
        } else {
          cp -= 0x10000;
          WriteU16(static_cast<uint16_t>(0xD800 + (cp >> 10)));
          WriteU16(static_cast<uint16_t>(0xDC00 + (cp & 0x3FF)));
          units += 2;
        }
      }
    }
    if (appendNull) WriteU16(0);
    return units;
  }
  void WriteWStr(const char* utf8) { (void)WriteWStrInternal(utf8, true); }
  uint16_t WriteWStrNoNull(const char* utf8) { return WriteWStrInternal(utf8, false); }
};

static constexpr uint8_t STATIC_LOGIN_BLOWFISH_KEY[16] = {
  0x6b, 0x60, 0xcb, 0x5b, 0x82, 0xce, 0x90, 0xb1,
  0xcc, 0x2b, 0x6c, 0x55, 0x6c, 0x6c, 0x6c, 0x6c
};

struct AionBlowfish {
  uint32_t P[18];
  uint32_t S[4][256];
  static uint32_t ReadLE32(const uint8_t* p);
  static void WriteLE32(uint8_t* p, uint32_t v);
  uint32_t F(uint32_t x) const;
  void Cipher(uint8_t* data, size_t len) const;
  void Decipher(uint8_t* data, size_t len) const;
  void UpdateKey(const uint8_t* key, size_t keyLen);
};

struct EquippedVisualItem {
  uint32_t slot = 0;
  uint32_t itemId = 0;
  uint32_t color = 0;
};

struct EntityAppearance {
  bool present = false;
  uint32_t skinRGB = 0xFFDFC4B4u;
  uint32_t hairRGB = 0xFF3A2820u;
  uint32_t eyeRGB = 0;
  uint32_t lipRGB = 0;
  uint16_t face = 1;
  uint16_t hair = 1;
  float height = 1.0f;
};

struct WorldEntityState {
  uint32_t serverObjId = 0;
  int32_t localEntityId = -1;
  size_t snapshotIdx = SIZE_MAX;
  bool isNpc = false;
  uint32_t templateId = 0;
  uint32_t l10nId = 0;
  uint32_t titleId = 0;
  uint8_t creatureType = 255;
  uint16_t entityState = 0;
  std::string name;
  uint8_t race = 0;
  uint8_t playerClass = 0;
  uint8_t gender = 0;
  uint8_t hpPct = 100;
  uint8_t level = 1;
  float x = 0.0f;
  float y = 0.0f;
  float z = 0.0f;
  float destX = 0.0f;
  float destY = 0.0f;
  float destZ = 0.0f;
  float vx = 0.0f;
  float vy = 0.0f;
  float vz = 0.0f;
  uint8_t heading = 0;
  uint8_t moveTypeMask = 0;
  uint8_t glideFlag = 0;
  uint8_t stateFlags = 0;
  uint16_t customDisplay = 0;
  uint16_t customDeny = 0;
  uint32_t timestampMs = 0;
  EntityAppearance appearance;
  std::vector<EquippedVisualItem> visibleItems;
};

struct DecodedItemBlobInfo {
  uint16_t clientMask = 0;
  uint64_t count = 1;
  std::string creator;
  uint32_t expireTime = 0;
  uint32_t tempExchangeTime = 0;
  uint64_t equippedSlotMask = 0;
  uint64_t allowedSlot1 = 0;
  uint64_t allowedSlot2 = 0;
  uint8_t soulBound = 0;
  uint8_t enchantLevel = 0;
  uint32_t skinTemplateId = 0;
  uint8_t optionalSockets = 0;
  uint8_t dyed = 0;
  uint32_t dyeRGB = 0;
  uint32_t godStoneId = 0;
  uint32_t buffSkillId = 0;
  uint32_t fusionTemplateId = 0;
  uint32_t chargePoints = 0;
};


extern AionBlowfish g_loginBf;
extern bool g_loginFirstPacket;
extern uint32_t g_loginSessionId;
extern uint8_t g_rsaModulus[128];
extern uint8_t g_loginBlowfishKey[16];

extern bool g_loginAuthed;
extern uint32_t g_accountId;
extern uint32_t g_loginOk;
extern uint32_t g_playOk1;
extern uint32_t g_playOk2;
extern uint8_t g_selectedServerId;
extern uint32_t g_selectedWorldId;

extern bool g_gameKeyReady;
extern bool g_inGame;
extern uint8_t g_gameServerKey[8];
extern uint8_t g_gameClientKey[8];

extern std::vector<uint8_t> g_txFrame;
extern std::vector<uint8_t> g_lastRxPlain;
extern std::string g_lastEventJson;
extern std::string g_statusSummary;

extern CIDGenerator g_worldIdGen;
extern std::unordered_map<uint32_t, WorldEntityState> g_worldEntities;
extern std::vector<WasmEntitySnapshot> g_worldSnapshots;
extern uint32_t g_worldSnapshotSeq;
extern uint32_t g_worldSpawnSeq;
extern uint32_t g_netClockFallbackMs;
extern std::string g_worldEntitiesLazyJson;
extern std::string g_entityMetaJsonTmp;

void LoginDecXORPass(uint8_t* data, size_t len);
bool LoginVerifyChecksum(const uint8_t* data, size_t len);
void LoginAppendChecksum(uint8_t* data, size_t len);
void UnscrambleRsaModulus(const uint8_t scrambled[128], uint8_t outModulus[128]);
void RsaEncrypt65537BE(const uint8_t plain[128], const uint8_t modBE[128], uint8_t cipherBE[128]);
uint32_t GetNetTimeMs();
std::string EncodeBase64Bytes(const uint8_t* data, size_t len);
uint16_t EncodeClientOp(uint16_t op);
uint16_t DecodeServerOp(uint16_t wireOp);
void IncrementGameKey(uint8_t key[8], size_t size);
bool ValidateGameServerHeader(const uint8_t* body, size_t len);
void AppendVisibleItemsJson(std::string& out, const std::vector<EquippedVisualItem>& items);
void ReadEquippedItemsBlock(ByteReader& r, std::vector<EquippedVisualItem>& outItems);
void AppendEntityAppearanceJson(std::string& out, const EntityAppearance& a);
uint16_t DecodeNegCount16(uint16_t rawVal);
void ParseItemInfoBlob(ByteReader& r, DecodedItemBlobInfo& out);
void AppendDecodedItemJson(std::string& out, uint32_t objId, uint32_t templateId, const DecodedItemBlobInfo& b, uint16_t tailSlot, uint8_t isCloth);
void FillSnapshotFromEntity(const WorldEntityState& e, WasmEntitySnapshot& snap);
void SyncWorldSnapshotForEntity(WorldEntityState& e, bool spawnMetaChanged);
void RemoveWorldSnapshotByObjId(uint32_t objId);
uint32_t WrapLoginTx(const std::vector<uint8_t>& plainPayload);
uint32_t WrapGameWireTx(uint16_t wireOp, const std::vector<uint8_t>& payload);
uint32_t WrapGameTx(uint16_t op, const std::vector<uint8_t>& payload);
uint32_t WrapChatTx(uint8_t op, const std::vector<uint8_t>& payload);

bool HandleGameAuthWorldPacket(uint16_t op, ByteReader& r);
bool HandleGameCombatMotionPacket(uint16_t op, ByteReader& r);
bool HandleGameItemsQuestsPacket(uint16_t op, ByteReader& r);
bool HandleGameSocialEndgamePacket(uint16_t op, ByteReader& r);

} // namespace net_detail
} // namespace aion_wasm
