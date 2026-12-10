// engine/src/net/AionNetLogin.cpp
// LoginServer (:2106) handshake/auth/server-list codecs, session key accessors, and WorldEntitySnapshot getters.
#include "AionNetInternal.h"
#include "WebSystemPal.h"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>

namespace aion_wasm {
using namespace net_detail;

void NetSystemReset() {
  NetLoginReset();
  NetGameReset();
  g_txFrame.clear();
  g_lastEventJson = "{}";
  g_statusSummary = "OFFLINE";
}

void NetLoginReset() {
  g_loginBf.UpdateKey(STATIC_LOGIN_BLOWFISH_KEY, 16);
  g_loginFirstPacket = true;
  g_loginSessionId = 0;
  g_loginAuthed = false;
  g_accountId = 0;
  g_loginOk = 0;
  g_playOk1 = 0;
  g_playOk2 = 0;
  std::memset(g_rsaModulus, 0, sizeof(g_rsaModulus));
  std::memset(g_loginBlowfishKey, 0, sizeof(g_loginBlowfishKey));
  g_statusSummary = "LOGIN_READY";
}

bool NetLoginDecryptServerPacket(const uint8_t* bodyData, size_t bodyLen) {
  if (!bodyData || bodyLen < 8 || (bodyLen & 7) != 0) return false;
  std::vector<uint8_t> plain(bodyData, bodyData + bodyLen);
  g_loginBf.Decipher(plain.data(), plain.size());

  if (g_loginFirstPacket) {
    LoginDecXORPass(plain.data(), plain.size());
    g_loginFirstPacket = false;
    ByteReader r{plain.data(), plain.size(), 0};
    const uint8_t op = r.ReadU8();
    if (op != 0x00 || r.Remaining() < 168) {
      GetWebCrySystem()->GetWebLog()->LogError("CryNet Login SM_INIT invalid (op=0x%02X rem=%u)", op, (unsigned)r.Remaining());
      return false;
    }
    g_loginSessionId = r.ReadU32();
    const uint32_t proto = r.ReadU32();
    uint8_t scrambled[128] = {0};
    std::memcpy(scrambled, plain.data() + r.pos, 128);
    r.Skip(128);
    r.Skip(16); // zeros
    std::memcpy(g_loginBlowfishKey, plain.data() + r.pos, 16);
    UnscrambleRsaModulus(scrambled, g_rsaModulus);
    g_loginBf.UpdateKey(g_loginBlowfishKey, 16);

    char msg[160];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_INIT\",\"sessionId\":%u,\"protocol\":%u}", g_loginSessionId, proto);
    g_lastEventJson = msg;
    g_statusSummary = "SM_INIT";
    GetWebCrySystem()->GetWebLog()->Log("CryNet Login SM_INIT sid=%u proto=0x%X", g_loginSessionId, proto);
    return true;
  }

  if (!LoginVerifyChecksum(plain.data(), plain.size())) {
    GetWebCrySystem()->GetWebLog()->LogError("CryNet Login bad checksum (len=%u)", (unsigned)plain.size());
    return false;
  }

  ByteReader r{plain.data(), plain.size(), 0};
  const uint8_t op = r.ReadU8();
  if (op == 0x0B) { // SM_AUTH_GG
    uint32_t sid = r.ReadU32();
    char msg[96];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_AUTH_GG\",\"sessionId\":%u}", sid);
    g_lastEventJson = msg;
    g_statusSummary = "GG_AUTHED";
  } else if (op == 0x03) { // SM_LOGIN_OK
    g_accountId = r.ReadU32();
    g_loginOk = r.ReadU32();
    g_loginAuthed = true;
    char msg[128];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_LOGIN_OK\",\"accountId\":%u,\"loginOk\":%u}", g_accountId, g_loginOk);
    g_lastEventJson = msg;
    g_statusSummary = "LOGIN_OK";
  } else if (op == 0x01 || op == 0x06) { // SM_LOGIN_FAIL / SM_PLAY_FAIL
    uint32_t reason = r.ReadU8();
    char msg[96];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"%s\",\"reason\":%u}", op == 0x01 ? "SM_LOGIN_FAIL" : "SM_PLAY_FAIL", reason);
    g_lastEventJson = msg;
    g_statusSummary = op == 0x01 ? "LOGIN_FAIL" : "PLAY_FAIL";
  } else if (op == 0x04) { // SM_SERVER_LIST
    uint8_t count = r.ReadU8();
    uint8_t lastServer = r.ReadU8();
    std::string out = "{\"type\":\"SM_SERVER_LIST\",\"lastServer\":" + std::to_string(lastServer) + ",\"servers\":[";
    std::vector<uint8_t> ids;
    struct GsRow { uint8_t id; char ip[32]; uint32_t port; uint8_t age; uint8_t pvp; uint16_t cur; uint16_t load; uint8_t status; uint32_t bits; };
    std::vector<GsRow> rows;
    for (uint8_t i = 0; i < count && r.Remaining() >= 22; ++i) {
      GsRow g{};
      g.id = r.ReadU8();
      uint8_t ip0 = r.ReadU8(), ip1 = r.ReadU8(), ip2 = r.ReadU8(), ip3 = r.ReadU8();
      std::snprintf(g.ip, sizeof(g.ip), "%u.%u.%u.%u", ip0, ip1, ip2, ip3);
      g.port = r.ReadU32();
      g.age = r.ReadU8();
      g.pvp = r.ReadU8();
      g.cur = r.ReadU16();
      g.load = r.ReadU16();
      g.status = r.ReadU8();
      g.bits = r.ReadU32();
      r.Skip(1);
      rows.push_back(g);
    }
    uint16_t cntBlockLen = r.Remaining() >= 2 ? r.ReadU16() : 0;
    uint8_t cntFlag = (cntBlockLen >= 1 && r.Remaining() >= 1) ? r.ReadU8() : 0;
    std::vector<uint8_t> charCounts(256, 0);
    if (cntBlockLen > 1 && cntFlag == 0x01) {
      for (uint16_t k = 1; k < cntBlockLen && k < 256 && r.Remaining() >= 1; ++k) {
        charCounts[k] = r.ReadU8();
      }
    }
    for (size_t i = 0; i < rows.size(); ++i) {
      const auto& g = rows[i];
      if (i) out.push_back(',');
      char rowJson[256];
      std::snprintf(
        rowJson, sizeof(rowJson),
        "{\"id\":%u,\"ip\":\"%s\",\"port\":%u,\"ageLimit\":%u,\"pvp\":%s,\"curPlayers\":%u,\"loadLevel\":%u,\"online\":%s,\"bits\":%u,\"charCount\":%u}",
        g.id, g.ip, g.port, g.age, g.pvp ? "true" : "false", g.cur, g.load, g.status ? "true" : "false", g.bits, charCounts[g.id]
      );
      out += rowJson;
    }
    out += "]}";
    g_lastEventJson = std::move(out);
    g_statusSummary = "SERVER_LIST";
  } else if (op == 0x07) { // SM_PLAY_OK
    g_playOk1 = r.ReadU32();
    g_playOk2 = r.ReadU32();
    g_selectedServerId = r.ReadU8();
    char msg[128];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_PLAY_OK\",\"playOk1\":%u,\"playOk2\":%u,\"serverId\":%u}", g_playOk1, g_playOk2, g_selectedServerId);
    g_lastEventJson = msg;
    g_statusSummary = "PLAY_OK";
  } else {
    char msg[96];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_LOGIN_OP\",\"opcode\":%u}", op);
    g_lastEventJson = msg;
  }
  return true;
}

uint32_t NetLoginBuildAuthGG() {
  ByteWriter w;
  w.WriteU8(0x07);
  w.WriteU32(g_loginSessionId);
  w.WriteZeros(27);
  return WrapLoginTx(w.buf);
}

uint32_t NetLoginBuildLoginPacket(const char* username, const char* password) {
  uint8_t rsaPlain[128] = {0};
  if (username) {
    size_t ulen = std::min<size_t>(std::strlen(username), 31);
    std::memcpy(rsaPlain + 64, username, ulen);
  }
  if (password) {
    size_t plen = std::min<size_t>(std::strlen(password), 27);
    std::memcpy(rsaPlain + 96, password, plen);
  }
  // WebPort marker ncotp = 0x57454250 ("WEBP"), recognized by CM_LOGIN.java
  AionBlowfish::WriteLE32(rsaPlain + 0x7c, 0x57454250u);

  uint8_t rsaCipher[128] = {0};
  RsaEncrypt65537BE(rsaPlain, g_rsaModulus, rsaCipher);

  ByteWriter w;
  w.WriteU8(0x00);
  w.WriteU32(g_loginSessionId);
  w.WriteBytes(rsaCipher, 128);
  w.WriteZeros(16);
  return WrapLoginTx(w.buf);
}

uint32_t NetLoginBuildServerListPacket() {
  ByteWriter w;
  w.WriteU8(0x05);
  w.WriteU32(g_accountId);
  w.WriteU32(g_loginOk);
  w.WriteZeros(15);
  return WrapLoginTx(w.buf);
}

uint32_t NetLoginBuildPlayPacket(uint8_t serverId) {
  g_selectedServerId = serverId;
  ByteWriter w;
  w.WriteU8(0x02);
  w.WriteU32(g_accountId);
  w.WriteU32(g_loginOk);
  w.WriteU8(serverId);
  w.WriteZeros(14);
  return WrapLoginTx(w.buf);
}


void NetSetSessionKeys(uint32_t accountId, uint32_t loginOk, uint32_t playOk1, uint32_t playOk2, uint8_t serverId) {
  g_accountId = accountId;
  g_loginOk = loginOk;
  g_playOk1 = playOk1;
  g_playOk2 = playOk2;
  g_selectedServerId = serverId;
  g_loginAuthed = (accountId != 0);
}

const uint8_t* NetGetTxFramePtr() { return g_txFrame.empty() ? nullptr : g_txFrame.data(); }
uint32_t NetGetTxFrameSize() { return static_cast<uint32_t>(g_txFrame.size()); }
const char* NetGetLastEventJson() { return g_lastEventJson.c_str(); }
const char* NetGetStatusSummary() { return g_statusSummary.c_str(); }
uint32_t NetGetAccountId() { return g_accountId; }
uint32_t NetGetLoginOk() { return g_loginOk; }
uint32_t NetGetPlayOk1() { return g_playOk1; }
uint32_t NetGetPlayOk2() { return g_playOk2; }
uint32_t NetGetSelectedWorldId() { return g_selectedWorldId; }
uint32_t NetGetStateFlags() {
  return (g_loginAuthed ? 1u : 0u) | (g_gameKeyReady ? 2u : 0u) | (g_inGame ? 4u : 0u);
}

const uint8_t* WorldGetSnapshotsPtr() {
  return g_worldSnapshots.empty() ? nullptr : reinterpret_cast<const uint8_t*>(g_worldSnapshots.data());
}
uint32_t WorldGetSnapshotCount() { return static_cast<uint32_t>(g_worldSnapshots.size()); }
uint32_t WorldGetSnapshotStride() { return static_cast<uint32_t>(sizeof(WasmEntitySnapshot)); }
uint32_t WorldGetSnapshotVersion() { return g_worldSnapshotSeq; }
uint32_t WorldGetSpawnVersion() { return g_worldSpawnSeq; }

const char* WorldGetEntityMetaJson(uint32_t objectId) {
  auto it = g_worldEntities.find(objectId);
  if (it == g_worldEntities.end()) return "";
  const auto& e = it->second;
  std::string out = "{\"objectId\":" + std::to_string(e.serverObjId) +
    ",\"titleId\":" + std::to_string(e.titleId) +
    ",\"creatureType\":" + std::to_string(e.creatureType) +
    ",\"state\":" + std::to_string(e.entityState) +
    ",\"customDisplay\":" + std::to_string(e.customDisplay) +
    ",\"customDeny\":" + std::to_string(e.customDeny) + ",\"name\":";
  AppendJsonStr(out, e.name);
  AppendEntityAppearanceJson(out, e.appearance);
  AppendVisibleItemsJson(out, e.visibleItems);
  out.push_back('}');
  g_entityMetaJsonTmp = std::move(out);
  return g_entityMetaJsonTmp.c_str();
}

uint32_t WorldGetEntityCount() { return static_cast<uint32_t>(g_worldEntities.size()); }
const char* WorldGetEntitiesJson() {
  std::string out = "[";
  bool first = true;
  for (const auto& s : g_worldSnapshots) {
    auto it = g_worldEntities.find(s.objectId);
    if (it == g_worldEntities.end()) continue;
    const auto& e = it->second;
    if (!first) out.push_back(',');
    first = false;
    auto safeF = [](float v) -> float { return (std::isfinite(v) && v > -1e7f && v < 1e7f) ? v : 0.0f; };
    char buf[512];
    const int n = std::snprintf(
      buf, sizeof(buf),
      "{\"objectId\":%u,\"entityId\":%d,\"isNpc\":%s,\"templateId\":%u,\"l10nId\":%u,\"titleId\":%u,\"creatureType\":%u,\"state\":%u,\"race\":%u,\"classId\":%u,\"gender\":%u,\"hpPct\":%u,\"level\":%u,\"x\":%.3f,\"y\":%.3f,\"z\":%.3f,\"destX\":%.3f,\"destY\":%.3f,\"destZ\":%.3f,\"vx\":%.3f,\"vy\":%.3f,\"vz\":%.3f,\"heading\":%u,\"mask\":%u,\"glideFlag\":%u,\"name\":",
      e.serverObjId, e.localEntityId, e.isNpc ? "true" : "false", e.templateId, e.l10nId, e.titleId, e.creatureType, e.entityState,
      e.race, e.playerClass, e.gender, e.hpPct, e.level,
      safeF(e.x), safeF(e.y), safeF(e.z), safeF(e.destX), safeF(e.destY), safeF(e.destZ), safeF(e.vx), safeF(e.vy), safeF(e.vz), e.heading, e.moveTypeMask, e.glideFlag
    );
    if (n <= 0 || static_cast<size_t>(n) >= sizeof(buf)) {
      if (out.size() > 1 && out.back() == ',') out.pop_back();
      continue;
    }
    out.append(buf, static_cast<size_t>(n));
    AppendJsonStr(out, e.name);
    AppendEntityAppearanceJson(out, e.appearance);
    AppendVisibleItemsJson(out, e.visibleItems);
    out.push_back('}');
  }
  out.push_back(']');
  g_worldEntitiesLazyJson = std::move(out);
  return g_worldEntitiesLazyJson.c_str();
}

} // namespace aion_wasm
