// engine/src/net/AionNetGameBuilders.cpp
// GameServer (:7777) CM_* TX packet builders (Auth, Lobby, Appearance 76B, Movement, Combat, Inventory, Dialogs, Social, Broker).
#include "AionNetInternal.h"
#include <algorithm>
#include <cstdlib>
#include <cstring>

namespace aion_wasm {
using namespace net_detail;

uint32_t NetGameBuildVersionCheck() {
  ByteWriter w;
  w.WriteU16(192);    // Aion Classic 5.0 protocol version
  w.WriteU16(0);
  w.WriteU32(0);      // windowsEncoding
  w.WriteU32(10);     // windowsVersion
  w.WriteU32(19045);  // windowsSubVersion
  return WrapGameWireTx(242, w.buf); // CM_VERSION_CHECK (0x00F2)
}

uint32_t NetGameBuildL2AuthCheck() {
  ByteWriter w;
  w.WriteU32(g_playOk2);
  w.WriteU32(g_playOk1);
  w.WriteU32(g_accountId);
  w.WriteU32(g_loginOk);
  w.WriteU32(0);
  w.WriteU32(0);
  return WrapGameWireTx(287, w.buf); // CM_L2AUTH_LOGIN_CHECK (0x011F)
}

uint32_t NetGameBuildCharacterList() {
  ByteWriter w;
  w.WriteU32(g_playOk2);
  return WrapGameWireTx(284, w.buf); // CM_CHARACTER_LIST (0x011C)
}

uint32_t NetGameBuildEnterWorld(uint32_t objectId) {
  ByteWriter w;
  w.WriteU32(objectId);
  return WrapGameWireTx(234, w.buf); // CM_ENTER_WORLD (0x00EA)
}

uint32_t NetGameBuildLevelReady() {
  return WrapGameWireTx(235, {}); // CM_LEVEL_READY (0x00EB)
}

uint32_t NetGameBuildCreateCharacterWithAppearance(
    const char* accountName,
    const char* charName,
    uint8_t gender,
    uint8_t race,
    uint8_t classId,
    const uint8_t* appearance76,
    uint8_t createType) {
  ByteWriter w;
  w.WriteU32(g_accountId);
  w.WriteWStr(accountName ? accountName : "");
  // CHARNAME_MAX_LENGTH = 25 -> 26 UTF-16LE units (52 bytes) matching AbstractCharacterEditPacket.readS(25)
  std::vector<uint16_t> fixedName(26, 0);
  if (charName) {
    ByteWriter nw;
    nw.WriteWStr(charName);
    const size_t nUnits = std::min<size_t>(25, nw.buf.size() / 2);
    for (size_t i = 0; i < nUnits; ++i) {
      fixedName[i] = static_cast<uint16_t>(nw.buf[i * 2]) | (static_cast<uint16_t>(nw.buf[i * 2 + 1]) << 8);
    }
    fixedName[nUnits] = 0;
  }
  for (uint16_t ch : fixedName) w.WriteU16(ch);
  w.WriteU32(gender);
  w.WriteU32(race);
  w.WriteU32(classId);
  if (appearance76) {
    w.WriteBytes(appearance76, 76);
  } else {
    w.WriteU32(0);
    w.WriteU32(0xFFDFC4B4u);
    w.WriteU32(0xFF3A2820u);
    w.WriteU32(0xFF446688u);
    w.WriteU32(0xFFB56969u);
    w.WriteU8(1);
    w.WriteU16(1);
    w.WriteZeros(49);
    w.WriteF32(1.0f);
  }
  w.WriteU8(createType); // type=0 (create now), type=1 (open creation screen)
  return WrapGameWireTx(285, w.buf); // CM_CREATE_CHARACTER (0x011D / 0x0115 alias)
}

uint32_t NetGameBuildCreateCharacter(
    const char* accountName,
    const char* charName,
    uint8_t gender,
    uint8_t race,
    uint8_t classId,
    uint32_t heightPercent) {
  ByteWriter app;
  app.WriteU32(0); // voice
  app.WriteU32(0xFFDFC4B4u); // skinRGB
  app.WriteU32(0xFF3A2820u); // hairRGB
  app.WriteU32(0xFF446688u); // eyeRGB
  app.WriteU32(0xFFB56969u); // lipRGB
  app.WriteU8(1); // face
  app.WriteU16(1); // hair
  app.WriteZeros(49); // sliders
  const float hScale = static_cast<float>(std::max<uint32_t>(85, std::min<uint32_t>(115, heightPercent ? heightPercent : 100))) * 0.01f;
  app.WriteF32(hScale);
  return NetGameBuildCreateCharacterWithAppearance(accountName, charName, gender, race, classId, app.buf.data(), 0);
}

uint32_t NetGameBuildCharacterPasskey(uint8_t type, const uint8_t* passkey48, const uint8_t* newPasskey48) {
  ByteWriter w;
  w.WriteU8(type);
  w.WriteU8(0); // unk
  if (passkey48) w.WriteBytes(passkey48, 48);
  else w.WriteZeros(48);
  if (type == 2) {
    if (newPasskey48) w.WriteBytes(newPasskey48, 48);
    else w.WriteZeros(48);
  }
  return WrapGameWireTx(0x01A0u, w.buf); // CM_CHARACTER_PASSKEY (wire 0x01A0 / dec 0x00D2)
}

uint32_t NetGameBuildCheckNickname(const char* nickname) {
  ByteWriter w;
  w.WriteWStr(nickname ? nickname : "");
  return WrapGameWireTx(0x0143u, w.buf); // CM_CHECK_NICKNAME (wire 0x0143 / dec 0x00B1)
}

uint32_t NetGameBuildDeleteCharacter(uint32_t objectId) {
  ByteWriter w;
  w.WriteU32(g_playOk2);
  w.WriteU32(objectId);
  return WrapGameWireTx(282, w.buf); // CM_DELETE_CHARACTER (0x011A)
}

uint32_t NetGameBuildRestoreCharacter(uint32_t objectId) {
  ByteWriter w;
  w.WriteU32(g_playOk2);
  w.WriteU32(objectId);
  return WrapGameWireTx(283, w.buf); // CM_RESTORE_CHARACTER (0x011B)
}

uint32_t NetGameBuildMove(float x, float y, float z, uint8_t heading, uint8_t mask, float x2, float y2, float z2) {
  ByteWriter w;
  w.WriteF32(x);
  w.WriteF32(y);
  w.WriteF32(z);
  w.WriteU8(heading);
  w.WriteU8(mask);
  if ((mask & 0xC0u) == 0xC0u) {
    if ((mask & 0x20u) == 0x20u) {
      w.WriteF32(x2);
      w.WriteF32(y2);
      w.WriteF32(z2);
    } else {
      w.WriteF32(x2 - x);
      w.WriteF32(y2 - y);
      w.WriteF32(z2 - z);
    }
  }
  return WrapGameWireTx(194, w.buf); // CM_MOVE (0x00C2)
}

uint32_t NetGameBuildTargetSelect(uint32_t targetObjectId, uint8_t selectTargetOfTarget) {
  ByteWriter w;
  w.WriteU32(targetObjectId);
  w.WriteU8(selectTargetOfTarget ? 1 : 0);
  return WrapGameWireTx(0x00CDu, w.buf); // CM_TARGET_SELECT (AionPacketHandlerFactory: 0x00CD across all shards)
}

uint32_t NetGameBuildChat(uint8_t chatType, const char* utf8Message) {
  ByteWriter w;
  w.WriteU8(chatType);
  w.WriteWStr(utf8Message ? utf8Message : "");
  return WrapGameWireTx(0x0099u, w.buf); // CM_CHAT_MESSAGE_PUBLIC (wire 0x0099 / dec 0x001B C_SAY)
}

uint32_t NetGameBuildPing() {
  return WrapGameWireTx(0x00FEu, {}); // CM_PING (wire 0x00FE / dec 0x002C C_ALIVE)
}

uint32_t NetGameBuildTimeCheck(uint32_t nanoTime, uint8_t stat) {
  ByteWriter w;
  w.WriteU32(nanoTime);
  w.WriteU8(stat);
  w.WriteU32(0u);
  w.WriteU32(0u);
  return WrapGameWireTx(0x00E0u, w.buf); // CM_TIME_CHECK (wire 0x00E0 / dec 0x0012)
}

uint32_t NetGameBuildClientPingState(uint8_t stateType, uint32_t value) {
  ByteWriter w;
  w.WriteU8(stateType);
  w.WriteU32(value);
  return WrapGameWireTx(0x0222u, w.buf); // CM_CLIENT_PING_STATE (wire 0x0222 / dec 0x0150)
}

uint32_t NetGameBuildProtocolPingAck(uint32_t token, const char* version) {
  ByteWriter w;
  w.WriteU32(token);
  const char* v = (version && *version) ? version : "2/0/0";
  w.WriteBytes(reinterpret_cast<const uint8_t*>(v), std::strlen(v) + 1);
  return WrapGameWireTx(0x01D0u, w.buf); // CM_PROTOCOL_PING_ACK (wire 0x01D0 / dec 0x0122)
}

uint32_t NetGameBuildUiSettingsBegin() {
  return WrapGameWireTx(0x00E6u, {}); // CM_UI_SETTINGS_BEGIN (wire 0x00E6)
}

uint32_t NetGameBuildUiSettings(uint8_t settingsType, const uint8_t* data, uint32_t len) {
  ByteWriter w;
  w.WriteU8(settingsType);
  w.WriteU16(0x1C00u);
  w.WriteU16(static_cast<uint16_t>(std::min<uint32_t>(len, 0x1C00u)));
  if (data && len > 0) {
    w.WriteBytes(data, std::min<uint32_t>(len, 0x1C00u));
  }
  return WrapGameWireTx(0x00E8u, w.buf); // CM_UI_SETTINGS (wire 0x00E8 / dec 0x001A)
}

uint32_t NetGameBuildCustomSettings(uint16_t display, uint16_t deny) {
  ByteWriter w;
  w.WriteU16(display);
  w.WriteU16(deny);
  return WrapGameWireTx(0x009Eu, w.buf); // CM_CUSTOM_SETTINGS (wire 0x009E / dec 0xFFE4)
}

uint32_t NetGameBuildMoveEx(float x, float y, float z, uint8_t heading, uint8_t mask, float x2, float y2, float z2, uint8_t glideFlag, uint8_t geyserId) {
  ByteWriter w;
  w.WriteF32(x);
  w.WriteF32(y);
  w.WriteF32(z);
  w.WriteU8(heading);
  w.WriteU8(mask);
  if ((mask & 0xC0u) == 0xC0u) {
    if ((mask & 0x20u) == 0x20u) {
      w.WriteF32(x2);
      w.WriteF32(y2);
      w.WriteF32(z2);
    } else {
      w.WriteF32(x2 - x);
      w.WriteF32(y2 - y);
      w.WriteF32(z2 - z);
    }
  }
  if ((mask & 0x04u) != 0u) {
    w.WriteU8(glideFlag);
    if (glideFlag == 4u) w.WriteU8(geyserId);
  }
  return WrapGameWireTx(194, w.buf); // CM_MOVE (0x00C2)
}

uint32_t NetGameBuildMoveInAir(float x, float y, float z, uint8_t heading, float dx, float dy, float dz) {
  ByteWriter w;
  w.WriteF32(x);
  w.WriteF32(y);
  w.WriteF32(z);
  w.WriteU8(heading);
  w.WriteF32(dx);
  w.WriteF32(dy);
  w.WriteF32(dz);
  return WrapGameWireTx(0x00C3u, w.buf); // CM_MOVE_IN_AIR (0x00C3)
}

uint32_t NetGameBuildAttack(uint32_t targetObjectId, uint8_t attackNo, uint16_t timeMs, uint8_t attackType) {
  ByteWriter w;
  w.WriteU32(targetObjectId);
  w.WriteU8(attackNo);
  w.WriteU16(timeMs);
  w.WriteU8(attackType);
  return WrapGameWireTx(0x00D2u, w.buf); // CM_ATTACK (wire 0x00D2)
}

uint32_t NetGameBuildCastSpell(uint16_t spellId, uint8_t level, uint8_t targetType, uint32_t targetObjectId, float tx, float ty, float tz, uint16_t hitTimeMs, uint32_t unk) {
  ByteWriter w;
  w.WriteU16(spellId);
  w.WriteU8(level);
  w.WriteU8(targetType);
  if (targetType == 1u) {
    w.WriteF32(tx);
    w.WriteF32(ty);
    w.WriteF32(tz);
  } else if (targetType == 2u) {
    w.WriteF32(tx);
    w.WriteF32(ty);
    w.WriteF32(tz);
    for (int i = 0; i < 8; ++i) w.WriteF32(0.0f);
  } else {
    w.WriteU32(targetObjectId);
  }
  w.WriteU16(hitTimeMs);
  w.WriteU32(unk);
  return WrapGameWireTx(0x00D3u, w.buf); // CM_CASTSPELL (wire 0x00D3)
}

uint32_t NetGameBuildEmotion(uint8_t emotionType, uint32_t targetOrArg, uint16_t emoteCode, float x, float y, float z, uint8_t heading) {
  ByteWriter w;
  w.WriteU8(emotionType);
  if (emotionType == 21u) {
    w.WriteU16(emoteCode);
    w.WriteU32(targetOrArg);
  } else if (emotionType == 4u || emotionType == 5u) {
    w.WriteF32(x);
    w.WriteF32(y);
    w.WriteF32(z);
    w.WriteU8(heading);
  } else if (emotionType == 52u) {
    w.WriteU8(heading);
  } else if (emotionType == 53u || emotionType == 55u) {
    w.WriteU32(targetOrArg);
  }
  return WrapGameWireTx(0x00C9u, w.buf); // CM_EMOTION (wire 0x00C9)
}

uint32_t NetGameBuildRevive(uint8_t reviveType) {
  ByteWriter w;
  w.WriteU8(reviveType);
  return WrapGameWireTx(0x00E7u, w.buf); // CM_REVIVE (wire 0x00E7 / dec 0x000D)
}

uint32_t NetGameBuildWindstream(uint32_t teleportId, uint32_t distance, uint32_t state) {
  ByteWriter w;
  w.WriteU32(teleportId);
  w.WriteU32(distance);
  w.WriteU32(state);
  return WrapGameWireTx(0x013Cu, w.buf); // CM_WINDSTREAM (wire 0x013C)
}

uint32_t NetGameBuildEquipItem(uint8_t action, uint32_t slotLo, uint32_t slotHi, uint32_t itemObjId, uint8_t subSlot) {
  ByteWriter w;
  w.WriteU8(action);
  w.WriteU32(slotLo);
  w.WriteU32(slotHi);
  w.WriteU32(itemObjId);
  w.WriteU8(subSlot);
  return WrapGameWireTx(0x00C4u, w.buf); // CM_EQUIP_ITEM (wire 0x00C4 / dec 0x002E)
}

uint32_t NetGameBuildMoveItem(uint32_t itemObjId, uint8_t sourceStorage, uint8_t destStorage, uint16_t slot) {
  ByteWriter w;
  w.WriteU32(itemObjId);
  w.WriteU8(sourceStorage);
  w.WriteU8(destStorage);
  w.WriteU16(slot);
  return WrapGameWireTx(0x014Eu, w.buf); // CM_MOVE_ITEM (wire 0x014E / dec 0x00B4)
}

uint32_t NetGameBuildSplitItem(uint32_t srcObjId, uint32_t amountLo, uint32_t amountHi, uint8_t srcStorage, uint32_t dstObjId, uint8_t dstStorage, uint16_t slot) {
  ByteWriter w;
  w.WriteU32(srcObjId);
  w.WriteU32(amountLo);
  w.WriteU32(amountHi);
  w.WriteU8(srcStorage);
  w.WriteU32(dstObjId);
  w.WriteU8(dstStorage);
  w.WriteU16(slot);
  return WrapGameWireTx(0x014Fu, w.buf); // CM_SPLIT_ITEM (wire 0x014F / dec 0x00B5)
}

uint32_t NetGameBuildUseItem(uint32_t uniqueItemId, uint8_t useType, uint32_t arg1, uint32_t arg2) {
  ByteWriter w;
  w.WriteU32(uniqueItemId);
  w.WriteU8(useType);
  if (useType == 2u || useType == 5u) {
    w.WriteU32(arg1);
  } else if (useType == 6u) {
    w.WriteU32(arg1);
    w.WriteU32(arg2);
  }
  return WrapGameWireTx(0x00C7u, w.buf); // CM_USE_ITEM (wire 0x00C7 / dec 0x002D)
}

uint32_t NetGameBuildShowDialog(uint32_t targetObjectId) {
  ByteWriter w;
  w.WriteU32(targetObjectId);
  return WrapGameWireTx(0x00F6u, w.buf); // CM_SHOW_DIALOG (wire 0x00F6 / dec 0xFFFC)
}

uint32_t NetGameBuildDialogSelect(uint32_t targetObjectId, uint16_t dialogActionId, uint16_t rewardIndex, uint16_t lastPage, uint32_t questId, uint16_t unk) {
  ByteWriter w;
  w.WriteU32(targetObjectId);
  w.WriteU16(dialogActionId);
  w.WriteU16(rewardIndex);
  w.WriteU16(lastPage);
  w.WriteU32(questId);
  w.WriteU16(unk);
  return WrapGameWireTx(0x00F4u, w.buf); // CM_DIALOG_SELECT (wire 0x00F4 / dec 0xFFFE)
}

uint32_t NetGameBuildCloseDialog(uint32_t targetObjectId) {
  ByteWriter w;
  w.WriteU32(targetObjectId);
  return WrapGameWireTx(0x00F7u, w.buf); // CM_CLOSE_DIALOG (wire 0x00F7 / dec 0xFFFD)
}

uint32_t NetGameBuildDeleteQuest(uint32_t questId) {
  ByteWriter w;
  w.WriteU32(questId);
  return WrapGameWireTx(0x0122u, w.buf); // CM_DELETE_QUEST (wire 0x0122 / dec 0x0050)
}

uint32_t NetGameBuildStartLoot(uint32_t targetObjectId, uint8_t action) {
  ByteWriter w;
  w.WriteU32(targetObjectId);
  w.WriteU8(action);
  return WrapGameWireTx(0x0118u, w.buf); // CM_START_LOOT (wire 0x0118 / dec 0x006A)
}

uint32_t NetGameBuildLootItem(uint32_t targetObjectId, uint32_t index) {
  ByteWriter w;
  w.WriteU32(targetObjectId);
  w.WriteU32(index);
  return WrapGameWireTx(0x0119u, w.buf); // CM_LOOT_ITEM (wire 0x0119 / dec 0x006B)
}

uint32_t NetGameBuildBuyItemList(uint32_t sellerObjId, uint16_t tradeActionId, uint16_t count, const uint32_t* tuples4Ptr) {
  ByteWriter w;
  w.WriteU32(sellerObjId);
  w.WriteU16(tradeActionId);
  const uint16_t safeCount = (tuples4Ptr && count <= 36u) ? count : 0u;
  w.WriteU16(safeCount);
  for (uint16_t i = 0; i < safeCount; ++i) {
    const uint32_t* t = tuples4Ptr + static_cast<size_t>(i) * 4u;
    w.WriteU32(t[0]); // itemId / objectId
    w.WriteU32(t[1]); // count lo
    w.WriteU32(t[2]); // count hi
    w.WriteU32(t[3]); // tabId
  }
  return WrapGameWireTx(0x00C1u, w.buf); // CM_BUY_ITEM (wire 0x00C1 / dec 0x0033)
}

uint32_t NetGameBuildShowMap() {
  ByteWriter w;
  w.WriteU8(0u);
  return WrapGameWireTx(0x01AFu, w.buf); // CM_SHOW_MAP (wire 0x01AF / dec 0x00D5)
}


// ---------- Etapa 8: GameServer Domain G-H TX Builders ----------
uint32_t NetGameBuildChatAuth(uint32_t playerObjectId) {
  ByteWriter w;
  w.WriteU32(playerObjectId);
  w.WriteZeros(6);
  return WrapGameWireTx(0x017Cu, w.buf); // CM_CHAT_AUTH (wire 0x017C / dec 0x0086)
}

uint32_t NetGameBuildPlayMovieEnd(uint8_t type, uint32_t targetObjectId, uint32_t questId, uint32_t movieId, uint8_t canSkip) {
  ByteWriter w;
  w.WriteU8(type ? 1u : 0u);
  w.WriteU32(targetObjectId);
  w.WriteU32(questId);
  w.WriteU32(movieId);
  w.WriteU8(0u);
  w.WriteU8(canSkip ? 0u : 1u);
  return WrapGameWireTx(0x0123u, w.buf); // CM_PLAY_MOVIE_END (wire 0x0123 / dec 0x0051)
}

uint32_t NetGameBuildQuestionResponse(uint32_t questionId, uint8_t response, uint32_t senderId) {
  ByteWriter w;
  w.WriteU32(questionId);
  w.WriteU8(response);
  w.WriteU8(0u);
  w.WriteU16(0u);
  w.WriteU32(senderId);
  w.WriteU32(0u);
  w.WriteU16(0u);
  return WrapGameWireTx(0x00C0u, w.buf); // CM_QUESTION_RESPONSE (wire 0x00C0 / dec 0x0032)
}

uint32_t NetGameBuildInviteToGroup(uint8_t inviteType, const char* playerNameUtf8) {
  ByteWriter w;
  w.WriteU8(inviteType);
  w.WriteWStr(playerNameUtf8 ? playerNameUtf8 : "");
  return WrapGameWireTx(0x0113u, w.buf); // CM_INVITE_TO_GROUP (wire 0x0113 / dec 0x0061)
}

uint32_t NetGameBuildLegionAction(uint8_t exOpcode, uint32_t arg1, const char* str1Utf8, const char* str2Utf8) {
  ByteWriter w;
  w.WriteU8(exOpcode);
  if (exOpcode == 0x00 || exOpcode == 0x01 || exOpcode == 0x04 || exOpcode == 0x05 || exOpcode == 0x06 || exOpcode == 0x09 || exOpcode == 0x0A) {
    w.WriteU32(arg1);
    w.WriteWStr(str1Utf8 ? str1Utf8 : "");
  } else if (exOpcode == 0x0F) {
    w.WriteWStr(str1Utf8 ? str1Utf8 : "");
    w.WriteWStr(str2Utf8 ? str2Utf8 : "");
  } else if (exOpcode == 0x13) {
    w.WriteU32(arg1);
    w.WriteU32(static_cast<uint32_t>(str1Utf8 ? std::strtoul(str1Utf8, nullptr, 10) : 0ul));
  } else if (exOpcode == 0x15 || exOpcode == 0x11 || exOpcode == 0x12) {
    w.WriteU32(arg1);
  } else {
    w.WriteU32(arg1);
    w.WriteU16(0u);
  }
  return WrapGameWireTx(0x00FFu, w.buf); // CM_LEGION (wire 0x00FF / dec 0x0005)
}

uint32_t NetGameBuildFriendAdd(const char* targetNameUtf8, const char* messageUtf8) {
  ByteWriter w;
  w.WriteWStr(targetNameUtf8 ? targetNameUtf8 : "");
  w.WriteWStr(messageUtf8 ? messageUtf8 : "");
  return WrapGameWireTx(0x013Du, w.buf); // CM_FRIEND_ADD (wire 0x013D / dec 0x0047)
}

uint32_t NetGameBuildFriendDel(const char* targetNameUtf8) {
  ByteWriter w;
  w.WriteWStr(targetNameUtf8 ? targetNameUtf8 : "");
  return WrapGameWireTx(0x0102u, w.buf); // CM_FRIEND_DEL (wire 0x0102 / dec 0x0070)
}

uint32_t NetGameBuildCheckMailList(uint8_t expressOnly) {
  ByteWriter w;
  w.WriteU8(expressOnly ? 1u : 0u);
  return WrapGameWireTx(0x0167u, w.buf); // CM_CHECK_MAIL_LIST (wire 0x0167 / dec 0x008D)
}

uint32_t NetGameBuildReadMail(uint32_t mailObjId) {
  ByteWriter w;
  w.WriteU32(mailObjId);
  return WrapGameWireTx(0x0164u, w.buf); // CM_READ_MAIL (wire 0x0164 / dec 0x008E)
}

uint32_t NetGameBuildSendMail(
  const char* toUtf8, const char* titleUtf8, const char* msgUtf8,
  uint32_t itemObjId, uint32_t itemCount, uint32_t kinahLo, uint32_t kinahHi, uint8_t letterType
) {
  ByteWriter w;
  w.WriteWStr(toUtf8 ? toUtf8 : "");
  w.WriteWStr(titleUtf8 ? titleUtf8 : "");
  w.WriteWStr(msgUtf8 ? msgUtf8 : "");
  w.WriteU32(itemObjId);
  w.WriteU64(static_cast<uint64_t>(itemCount));
  w.WriteU32(kinahLo);
  w.WriteU32(kinahHi);
  w.WriteU8(letterType);
  return WrapGameWireTx(0x017Eu, w.buf); // CM_SEND_MAIL (wire 0x017E / dec 0x0084)
}

uint32_t NetGameBuildGetMailAttachment(uint32_t mailObjId, uint8_t attachmentType) {
  ByteWriter w;
  w.WriteU32(mailObjId);
  w.WriteU8(attachmentType);
  return WrapGameWireTx(0x016Au, w.buf); // CM_GET_MAIL_ATTACHMENT (wire 0x016A / dec 0x0098)
}

uint32_t NetGameBuildDeleteMail(uint32_t mailObjId) {
  ByteWriter w;
  w.WriteU16(1u);
  w.WriteU32(mailObjId);
  w.WriteU8(0u);
  return WrapGameWireTx(0x016Bu, w.buf); // CM_DELETE_MAIL (wire 0x016B / dec 0x0099)
}

uint32_t NetGameBuildBrokerList(uint32_t brokerObjId, uint8_t sortType, uint16_t page, uint16_t listMask) {
  ByteWriter w;
  w.WriteU32(brokerObjId);
  w.WriteU8(sortType);
  w.WriteU16(page);
  w.WriteU16(listMask);
  return WrapGameWireTx(0x0139u, w.buf); // CM_BROKER_LIST (wire 0x0139 / dec 0x004B)
}

uint32_t NetGameBuildBrokerRegistered(uint32_t brokerObjId) {
  ByteWriter w;
  w.WriteU32(brokerObjId);
  return WrapGameWireTx(0x0137u, w.buf); // CM_BROKER_REGISTERED (wire 0x0137 / dec 0x003D)
}

uint32_t NetGameBuildBrokerSettleList(uint32_t brokerObjId, uint16_t startPage) {
  ByteWriter w;
  w.WriteU32(brokerObjId);
  w.WriteU16(startPage);
  return WrapGameWireTx(0x0173u, w.buf); // CM_BROKER_SETTLE_LIST (wire 0x0173 / dec 0x0081)
}

uint32_t NetGameBuildBrokerSettleAccount(uint32_t brokerObjId) {
  ByteWriter w;
  w.WriteU32(brokerObjId);
  return WrapGameWireTx(0x0170u, w.buf); // CM_BROKER_SETTLE_ACCOUNT (wire 0x0170 / dec 0x0082)
}

uint32_t NetGameBuildBrokerBuyItem(uint32_t brokerObjId, uint32_t itemUniqueId, uint32_t countLo, uint32_t countHi) {
  ByteWriter w;
  w.WriteU32(brokerObjId);
  w.WriteU32(itemUniqueId);
  w.WriteU32(countLo);
  w.WriteU32(countHi);
  return WrapGameWireTx(0x0134u, w.buf); // CM_BUY_BROKER_ITEM (wire 0x0134 / dec 0x003E)
}

uint32_t NetGameBuildBrokerRegisterItem(
  uint32_t brokerObjId, uint32_t itemUniqueId, uint32_t priceLo, uint32_t priceHi, uint32_t countLo, uint32_t countHi, uint8_t splitAvail
) {
  ByteWriter w;
  w.WriteU32(brokerObjId);
  w.WriteU32(itemUniqueId);
  w.WriteU32(priceLo);
  w.WriteU32(priceHi);
  w.WriteU32(countLo);
  w.WriteU32(countHi);
  w.WriteU8(splitAvail ? 1u : 0u);
  return WrapGameWireTx(0x0135u, w.buf); // CM_REGISTER_BROKER_ITEM (wire 0x0135 / dec 0x003F)
}

uint32_t NetGameBuildBrokerCancel(uint32_t brokerObjId, uint32_t brokerItemId) {
  ByteWriter w;
  w.WriteU32(brokerObjId);
  w.WriteU32(brokerItemId);
  return WrapGameWireTx(0x0172u, w.buf); // CM_BROKER_CANCEL_REGISTERED (wire 0x0172 / dec 0x0080)
}

uint32_t NetGameBuildRawWire(uint16_t wireOp, const uint8_t* payload, uint32_t payloadLen) {
  std::vector<uint8_t> body;
  if (payload && payloadLen > 0u && payloadLen <= 65000u) {
    body.assign(payload, payload + payloadLen);
  }
  return WrapGameWireTx(wireOp, body);
}


} // namespace aion_wasm
