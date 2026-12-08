// engine/src/net/AionNetChat.cpp
// ChatServer (:10241) unencrypted framing and channel RX/TX codecs.
#include "AionNetInternal.h"
#include <algorithm>
#include <cstdio>
#include <cstring>

namespace aion_wasm {
using namespace net_detail;

// ---------- Etapa 8: ChatServer (:10241) Binary Framing & Codecs ----------
bool NetChatDecodeServerPacket(const uint8_t* bodyData, size_t bodyLen) {
  if (!bodyData || bodyLen < 1) return false;
  ByteReader r{bodyData, bodyLen, 0};
  const uint8_t op = r.ReadU8();
  if (op == 0x31) { // SM_CHAT_INI (0x4031)
    g_lastEventJson = "{\"type\":\"SM_CHAT_INI\",\"ok\":true}";
  } else if (op == 0x02) { // SM_PLAYER_AUTH_RESPONSE (0x4002)
    g_lastEventJson = "{\"type\":\"SM_PLAYER_AUTH_RESPONSE\",\"ok\":true}";
  } else if (op == 0x11 && r.Remaining() >= 9) { // SM_CHANNEL_RESPONSE (0x4011)
    (void)r.ReadU8(); // 0x40
    const uint32_t reqId = r.ReadU32();
    (void)r.ReadU16();
    const uint32_t channelId = r.ReadU32();
    char buf[160];
    std::snprintf(buf, sizeof(buf), "{\"type\":\"SM_CHANNEL_RESPONSE\",\"requestId\":%u,\"channelId\":%u}", reqId, channelId);
    g_lastEventJson = buf;
  } else if (op == 0x1A && r.Remaining() >= 24) { // SM_CHANNEL_CHATTING (0x001A)
    (void)r.ReadU8();
    r.Skip(8);
    const uint32_t channelId = r.ReadU32();
    const uint32_t senderClientId = r.ReadU32();
    r.Skip(5);
    const uint16_t idUnits = r.Remaining() >= 2 ? r.ReadU16() : 0u;
    const std::string ident = r.ReadWStrUnits(idUnits);
    const uint16_t txtUnits = r.Remaining() >= 2 ? r.ReadU16() : 0u;
    const std::string text = r.ReadWStrUnits(txtUnits);
    std::string senderName = ident;
    const size_t atPos = ident.find('@');
    if (atPos != std::string::npos) senderName = ident.substr(0, atPos);
    std::string out = "{\"type\":\"SM_CHANNEL_CHATTING\",\"channelId\":" + std::to_string(channelId) +
      ",\"senderClientId\":" + std::to_string(senderClientId) + ",\"senderName\":";
    AppendJsonStr(out, senderName);
    out += ",\"identifier\":";
    AppendJsonStr(out, ident);
    out += ",\"text\":";
    AppendJsonStr(out, text);
    out.push_back('}');
    g_lastEventJson = std::move(out);
  } else {
    g_lastEventJson = "{\"type\":\"SM_CHAT_OP\",\"opcode\":" + std::to_string(op) + "}";
  }
  return true;
}

uint32_t NetChatBuildIni() {
  ByteWriter w;
  w.WriteU8(0x40u);
  w.WriteU16(0u);
  w.WriteU32(0u);
  w.WriteU32(0u);
  w.WriteU32(0u);
  return WrapChatTx(0x30u, w.buf); // CM_CHAT_INI (0x4030)
}

uint32_t NetChatBuildSignatureLogin(
  uint8_t gameServerId,
  uint32_t playerId,
  const char* identifierUtf8,
  const char* accountNameUtf8,
  const uint8_t* tokenBytes,
  size_t tokenLen
) {
  ByteWriter w;
  w.WriteU16(0x0040u); // '@' UTF-16LE separator
  w.WriteU8(0u);
  w.WriteU32(1u);
  w.WriteU16(4u);
  (void)w.WriteWStrNoNull("AION");
  w.WriteU32(27u);
  w.WriteU32(gameServerId);
  w.WriteU32(0u);
  w.WriteU32(playerId);
  w.WriteU32(0u);
  w.WriteU32(0u);
  w.WriteU32(0u);
  const size_t idLenPos = w.buf.size();
  w.WriteU16(0u);
  const uint16_t idUnits = w.WriteWStrNoNull(identifierUtf8 ? identifierUtf8 : "");
  w.buf[idLenPos] = static_cast<uint8_t>(idUnits & 0xFF);
  w.buf[idLenPos + 1] = static_cast<uint8_t>((idUnits >> 8) & 0xFF);
  const size_t accLenPos = w.buf.size();
  w.WriteU16(0u);
  const uint16_t accUnits = w.WriteWStrNoNull(accountNameUtf8 ? accountNameUtf8 : "");
  w.buf[accLenPos] = static_cast<uint8_t>(accUnits & 0xFF);
  w.buf[accLenPos + 1] = static_cast<uint8_t>((accUnits >> 8) & 0xFF);
  const uint16_t safeTokLen = static_cast<uint16_t>(std::min<size_t>(256u, tokenLen));
  w.WriteU16(safeTokLen);
  if (tokenBytes && safeTokLen > 0) w.WriteBytes(tokenBytes, safeTokLen);
  return WrapChatTx(0x05u, w.buf); // CM_PLAYER_AUTH (0x4005)
}

uint32_t NetChatBuildJoinChannel(uint32_t requestId, const char* channelIdentifierUtf8) {
  ByteWriter w;
  w.WriteU8(0x40u);
  w.WriteU16(0u);
  w.WriteU32(requestId);
  w.WriteZeros(16);
  const size_t lenPos = w.buf.size();
  w.WriteU16(0u);
  const uint16_t units = w.WriteWStrNoNull(channelIdentifierUtf8 ? channelIdentifierUtf8 : "");
  w.buf[lenPos] = static_cast<uint8_t>(units & 0xFF);
  w.buf[lenPos + 1] = static_cast<uint8_t>((units >> 8) & 0xFF);
  w.WriteU32(0u);
  return WrapChatTx(0x10u, w.buf); // CM_CHANNEL_REQUEST (0x4010)
}

uint32_t NetChatBuildLeaveChannel(uint32_t channelId) {
  ByteWriter w;
  w.WriteU8(0u);
  w.WriteU16(0u);
  w.WriteZeros(16);
  w.WriteU32(channelId);
  return WrapChatTx(0x12u, w.buf); // CM_CHANNEL_LEAVE (0x0012)
}

uint32_t NetChatBuildChannelMessage(uint32_t channelId, const char* textUtf8) {
  ByteWriter w;
  w.WriteU16(0u);
  w.WriteU8(0u);
  w.WriteZeros(16);
  w.WriteU32(channelId);
  w.WriteU8(0u);
  const size_t lenPos = w.buf.size();
  w.WriteU16(0u);
  const uint16_t units = w.WriteWStrNoNull(textUtf8 ? textUtf8 : "");
  w.buf[lenPos] = static_cast<uint8_t>(units & 0xFF);
  w.buf[lenPos + 1] = static_cast<uint8_t>((units >> 8) & 0xFF);
  return WrapChatTx(0x18u, w.buf); // CM_CHANNEL_MESSAGE
}

uint32_t NetChatBuildPing() {
  ByteWriter w;
  w.WriteU8(0u);
  w.WriteU16(0u);
  w.WriteZeros(16);
  return WrapChatTx(0xFFu, w.buf); // CM_PING (0x00FF)
}


} // namespace aion_wasm
