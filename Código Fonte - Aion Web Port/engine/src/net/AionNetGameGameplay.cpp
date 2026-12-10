// engine/src/net/AionNetGameGameplay.cpp
// GameServer (:7777) Combat/Motion/Skills and Inventory/Dialogs/Quests/Loot/Trade/Warehouse RX handlers.
#include "AionNetInternal.h"
#include "WebSystemPal.h"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>

namespace aion_wasm {
namespace net_detail {

bool HandleGameCombatMotionPacket(uint16_t op, ByteReader& r) {
  if (op == 54 && r.Remaining() >= 19) { // SM_ATTACK (0x0036 / wire 0x002E)
    const uint32_t attackerId = r.ReadU32();
    const uint8_t attackNo = r.ReadU8();
    const uint16_t timeVal = r.ReadU16();
    const uint8_t atkAnim = r.ReadU8();
    const uint8_t handAnim = r.ReadU8();
    const uint32_t targetId = r.ReadU32();
    const uint8_t targetHpPct = r.ReadU8();
    const uint8_t attackerHpPct = r.ReadU8();
    const uint16_t counterFlags = r.ReadU16();
    const uint16_t reservedH = r.ReadU16();
    (void)reservedH;
    float critX = 0.0f, critY = 0.0f, critZ = 0.0f;
    bool hasCritPos = false;
    if ((counterFlags == 1u || counterFlags == 2u || counterFlags == 1025u || counterFlags == 1026u) && r.Remaining() >= 13) {
      critX = r.ReadF32();
      critY = r.ReadF32();
      critZ = r.ReadF32();
      hasCritPos = true;
    }
    const uint8_t atkCount = r.Remaining() >= 1 ? r.ReadU8() : 0u;
    std::string resultsJson = "[";
    for (uint8_t i = 0; i < atkCount && r.Remaining() >= 6; ++i) {
      const int32_t dmg = static_cast<int32_t>(r.ReadU32());
      const int8_t atkStatus = static_cast<int8_t>(r.ReadU8());
      const uint8_t shieldType = r.ReadU8();
      uint32_t protectorId = 0, protectedDmg = 0, reflectedDmg = 0, mpAbsorbed = 0;
      if ((shieldType == 8u || shieldType == 10u) && r.Remaining() >= 12) {
        protectorId = r.ReadU32();
        protectedDmg = r.ReadU32();
        r.Skip(4);
      } else if (shieldType == 16u && r.Remaining() >= 28) {
        r.Skip(20);
        mpAbsorbed = r.ReadU32();
        r.Skip(4);
      } else if (shieldType != 0u && shieldType != 2u && r.Remaining() >= 28) {
        protectorId = r.ReadU32();
        protectedDmg = r.ReadU32();
        r.Skip(4);
        reflectedDmg = r.ReadU32();
        r.Skip(12);
      }
      if (i > 0) resultsJson.push_back(',');
      char rb[192];
      std::snprintf(
        rb, sizeof(rb),
        "{\"damage\":%d,\"attackStatus\":%d,\"shieldType\":%u,\"protectorId\":%u,\"protectedDamage\":%u,\"reflectedDamage\":%u,\"mpAbsorbed\":%u}",
        dmg, static_cast<int>(atkStatus), shieldType, protectorId, protectedDmg, reflectedDmg, mpAbsorbed
      );
      resultsJson += rb;
    }
    resultsJson.push_back(']');

    auto updateHp = [](uint32_t id, uint8_t hp) {
      auto it = g_worldEntities.find(id);
      if (it != g_worldEntities.end()) {
        it->second.hpPct = hp;
        SyncWorldSnapshotForEntity(it->second, false);
      }
    };
    updateHp(targetId, targetHpPct);
    updateHp(attackerId, attackerHpPct);

    char msg[256];
    std::snprintf(
      msg, sizeof(msg),
      "{\"type\":\"SM_ATTACK\",\"attackerId\":%u,\"attackNo\":%u,\"time\":%u,\"atkAnim\":%u,\"handAnim\":%u,\"targetId\":%u,\"targetHpPct\":%u,\"attackerHpPct\":%u,\"counterFlags\":%u,\"hasCritPos\":%s,\"critX\":%.3f,\"critY\":%.3f,\"critZ\":%.3f,\"results\":",
      attackerId, attackNo, timeVal, atkAnim, handAnim, targetId, targetHpPct, attackerHpPct, counterFlags,
      hasCritPos ? "true" : "false", critX, critY, critZ
    );
    g_lastEventJson = std::string(msg) + resultsJson + "}";
  } else if (op == 114 && r.Remaining() >= 1) { // SM_ATTACK_RESPONSE (0x0072 / S_ATTACK_RESULT)
    const uint8_t code = r.ReadU8();
    const uint8_t attackCount = (r.Remaining() >= 1) ? r.ReadU8() : 0u;
    char msg[96];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_ATTACK_RESPONSE\",\"code\":%u,\"attackCount\":%u}", code, attackCount);
    g_lastEventJson = msg;
  } else if (op == 5 && r.Remaining() >= 14) { // SM_ATTACK_STATUS (0x0005 / wire 0x001D)
    const uint32_t objId = r.ReadU32();
    const int32_t value = static_cast<int32_t>(r.ReadU32());
    const uint8_t statusType = r.ReadU8();
    const uint8_t hpPct = r.ReadU8();
    const uint16_t skillId = r.ReadU16();
    const uint16_t unk1 = r.ReadU16();
    (void)unk1;
    const uint16_t logId = r.Remaining() >= 2 ? r.ReadU16() : 0u;
    const uint32_t attackerId = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    auto it = g_worldEntities.find(objId);
    if (it != g_worldEntities.end()) {
      it->second.hpPct = hpPct;
      SyncWorldSnapshotForEntity(it->second, false);
    }
    char msg[224];
    std::snprintf(
      msg, sizeof(msg),
      "{\"type\":\"SM_ATTACK_STATUS\",\"objectId\":%u,\"value\":%d,\"statusType\":%u,\"hpPercent\":%u,\"skillId\":%u,\"logId\":%u,\"attackerId\":%u}",
      objId, value, statusType, hpPct, skillId, logId, attackerId
    );
    g_lastEventJson = msg;
  } else if (op == 33 && r.Remaining() >= 12) { // SM_CASTSPELL (0x0021 / wire 0x0031)
    const uint32_t effectorId = r.ReadU32();
    const uint16_t spellId = r.ReadU16();
    const uint8_t level = r.ReadU8();
    const uint8_t targetType = r.ReadU8();
    uint32_t targetObjId = 0;
    float tx = 0.0f, ty = 0.0f, tz = 0.0f;
    if (targetType == 1 && r.Remaining() >= 12) {
      tx = r.ReadF32(); ty = r.ReadF32(); tz = r.ReadF32();
    } else if (targetType == 2 && r.Remaining() >= 44) {
      tx = r.ReadF32(); ty = r.ReadF32(); tz = r.ReadF32();
      r.Skip(32);
    } else if (r.Remaining() >= 4) {
      targetObjId = r.ReadU32();
    }
    const uint16_t castDuration = r.Remaining() >= 2 ? r.ReadU16() : 0u;
    if (r.Remaining() >= 1) r.Skip(1);
    const float castSpeed = r.Remaining() >= 4 ? r.ReadF32() : 1.0f;
    const uint8_t allowBoost = r.Remaining() >= 1 ? r.ReadU8() : 0u;
    char msg[256];
    std::snprintf(
      msg, sizeof(msg),
      "{\"type\":\"SM_CASTSPELL\",\"effectorId\":%u,\"spellId\":%u,\"level\":%u,\"targetType\":%u,\"targetObjectId\":%u,\"x\":%.3f,\"y\":%.3f,\"z\":%.3f,\"castDurationMs\":%u,\"castSpeed\":%.3f,\"allowBoost\":%s}",
      effectorId, spellId, level, targetType, targetObjId, tx, ty, tz, castDuration, castSpeed, allowBoost ? "true" : "false"
    );
    g_lastEventJson = msg;
  } else if (op == 43 && r.Remaining() >= 18) { // SM_CASTSPELL_RESULT (0x002B / wire 0x003B)
    const uint32_t effectorId = r.ReadU32();
    const uint8_t targetType = r.ReadU8();
    uint32_t targetObjId = 0;
    float tx = 0.0f, ty = 0.0f, tz = 0.0f;
    if (targetType == 1 && r.Remaining() >= 12) {
      tx = r.ReadF32(); ty = r.ReadF32(); tz = r.ReadF32();
    } else if (targetType == 2 && r.Remaining() >= 44) {
      tx = r.ReadF32(); ty = r.ReadF32(); tz = r.ReadF32();
      r.Skip(32);
    } else if (r.Remaining() >= 4) {
      targetObjId = r.ReadU32();
    }
    const uint16_t spellId = r.Remaining() >= 2 ? r.ReadU16() : 0u;
    const uint8_t level = r.Remaining() >= 1 ? r.ReadU8() : 1u;
    const uint32_t cooldown = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    const uint16_t hitTime = r.Remaining() >= 2 ? r.ReadU16() : 0u;
    if (r.Remaining() >= 1) r.Skip(1);
    const uint8_t flags = r.Remaining() >= 1 ? r.ReadU8() : 0u;
    const uint8_t subKind = r.Remaining() >= 1 ? r.ReadU8() : 0u;
    uint8_t dashStatus = 0;
    if (subKind == 2u) {
      if (r.Remaining() >= 9) r.Skip(9);
    } else {
      dashStatus = r.Remaining() >= 1 ? r.ReadU8() : 0u;
      if ((dashStatus >= 1u && dashStatus <= 4u) || dashStatus == 6u || dashStatus == 8u) {
        if (r.Remaining() >= 13) r.Skip(13);
      }
    }
    const uint32_t motionVariant = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    const uint16_t effCount = r.Remaining() >= 2 ? r.ReadU16() : 0u;
    std::string effJson = "[";
    for (uint16_t i = 0; i < effCount && r.Remaining() >= 11; ++i) {
      const uint32_t effectedId = r.ReadU32();
      const uint8_t effectResult = r.ReadU8();
      const uint8_t effectedHpPct = r.ReadU8();
      const uint8_t effectorHpPct = r.ReadU8();
      const uint8_t spellStatus = r.ReadU8();
      const uint8_t successMask = r.ReadU8();
      if (r.Remaining() >= 2) r.Skip(2);
      const uint8_t carvedSignet = r.Remaining() >= 1 ? r.ReadU8() : 0u;
      if (spellStatus == 1u || spellStatus == 2u || spellStatus == 4u || spellStatus == 8u) {
        if (r.Remaining() >= 12) r.Skip(12);
      } else if (spellStatus == 16u) {
        if (r.Remaining() >= 1) r.Skip(1);
      }
      const uint8_t resCount = r.Remaining() >= 1 ? r.ReadU8() : 0u;
      std::string resJson = "[";
      for (uint8_t ri = 0; ri < resCount && r.Remaining() >= 5; ++ri) {
        const uint8_t rType = r.ReadU8();
        const int32_t rVal = static_cast<int32_t>(r.ReadU32());
        const int8_t rAtkSt = r.Remaining() >= 1 ? static_cast<int8_t>(r.ReadU8()) : 10;
        const uint8_t rShield = r.Remaining() >= 1 ? r.ReadU8() : 0u;
        if ((rShield == 8u || rShield == 10u) && r.Remaining() >= 12) r.Skip(12);
        else if (rShield != 0u && rShield != 2u && r.Remaining() >= 28) r.Skip(28);
        if (ri > 0) resJson.push_back(',');
        char rbuf[96];
        std::snprintf(rbuf, sizeof(rbuf), "{\"type\":%u,\"value\":%d,\"attackStatus\":%d}", rType, rVal, static_cast<int>(rAtkSt));
        resJson += rbuf;
      }
      resJson.push_back(']');

      auto itEd = g_worldEntities.find(effectedId);
      if (itEd != g_worldEntities.end()) {
        itEd->second.hpPct = effectedHpPct;
        SyncWorldSnapshotForEntity(itEd->second, false);
      }
      auto itEr = g_worldEntities.find(effectorId);
      if (itEr != g_worldEntities.end()) {
        itEr->second.hpPct = effectorHpPct;
        SyncWorldSnapshotForEntity(itEr->second, false);
      }

      if (i > 0) effJson.push_back(',');
      char eb[192];
      std::snprintf(
        eb, sizeof(eb),
        "{\"effectedId\":%u,\"effectResult\":%u,\"hpPct\":%u,\"effectorHpPct\":%u,\"spellStatus\":%u,\"successMask\":%u,\"signets\":%u,\"reserved\":",
        effectedId, effectResult, effectedHpPct, effectorHpPct, spellStatus, successMask, carvedSignet
      );
      effJson += eb;
      effJson += resJson;
      effJson.push_back('}');
    }
    effJson.push_back(']');

    char hdr[256];
    std::snprintf(
      hdr, sizeof(hdr),
      "{\"type\":\"SM_CASTSPELL_RESULT\",\"effectorId\":%u,\"targetType\":%u,\"targetObjectId\":%u,\"x\":%.3f,\"y\":%.3f,\"z\":%.3f,\"spellId\":%u,\"level\":%u,\"cooldownMs\":%u,\"hitTimeMs\":%u,\"flags\":%u,\"dashStatus\":%u,\"motionVariant\":%u,\"effects\":",
      effectorId, targetType, targetObjId, tx, ty, tz, spellId, level, cooldown, hitTime, flags, dashStatus, motionVariant
    );
    g_lastEventJson = std::string(hdr) + effJson + "}";
  } else if (op == 44 && r.Remaining() >= 2) { // SM_SKILL_LIST (0x002C / wire 0x0024)
    const uint16_t count = r.ReadU16();
    std::string skillsJson = "[";
    for (uint16_t i = 0; i < count && r.Remaining() >= 11; ++i) {
      const uint16_t skillId = r.ReadU16();
      const uint16_t skillLevel = r.ReadU16();
      r.Skip(1);
      const uint8_t barSize = r.ReadU8();
      const uint32_t flag = r.ReadU32();
      const uint8_t skillType = r.ReadU8();
      if (i > 0) skillsJson.push_back(',');
      char sb[128];
      std::snprintf(
        sb, sizeof(sb),
        "{\"skillId\":%u,\"level\":%u,\"barSize\":%u,\"flag\":%u,\"skillType\":%u}",
        skillId, skillLevel, barSize, flag, skillType
      );
      skillsJson += sb;
    }
    skillsJson.push_back(']');
    const uint32_t messageId = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    g_lastEventJson = "{\"type\":\"SM_SKILL_LIST\",\"messageId\":" + std::to_string(messageId) + ",\"skills\":" + skillsJson + "}";
  } else if (op == 45 && r.Remaining() >= 2) { // SM_SKILL_REMOVE (0x002D / wire 0x0025)
    const uint16_t skillId = r.ReadU16();
    g_lastEventJson = "{\"type\":\"SM_SKILL_REMOVE\",\"skillId\":" + std::to_string(skillId) + "}";
  } else if (op == 46 && r.Remaining() >= 3) { // SM_SKILL_ACTIVATION (0x002E / wire 0x0026)
    const uint16_t skillId = r.ReadU16();
    const uint8_t isActive = r.ReadU8();
    g_lastEventJson = "{\"type\":\"SM_SKILL_ACTIVATION\",\"skillId\":" + std::to_string(skillId) + ",\"active\":" + std::string(isActive ? "true" : "false") + "}";
  } else if (op == 51 && r.Remaining() >= 3) { // SM_SKILL_COOLDOWN (0x0033 / wire 0x0023)
    const uint16_t count = r.ReadU16();
    const uint8_t notify = r.ReadU8();
    std::string cdJson = "[";
    for (uint16_t i = 0; i < count && r.Remaining() >= 6; ++i) {
      const uint16_t skillId = r.ReadU16();
      const uint32_t remSec = r.ReadU32();
      if (i > 0) cdJson.push_back(',');
      cdJson += "{\"skillId\":" + std::to_string(skillId) + ",\"remainingSec\":" + std::to_string(remSec) + "}";
    }
    cdJson.push_back(']');
    g_lastEventJson = "{\"type\":\"SM_SKILL_COOLDOWN\",\"notify\":" + std::string(notify ? "true" : "false") + ",\"cooldowns\":" + cdJson + "}";
  } else if (op == 42 && r.Remaining() >= 6) { // SM_SKILL_CANCEL (0x002A / wire 0x003A)
    const uint32_t objId = r.ReadU32();
    const uint16_t skillId = r.ReadU16();
    g_lastEventJson = "{\"type\":\"SM_SKILL_CANCEL\",\"objectId\":" + std::to_string(objId) + ",\"skillId\":" + std::to_string(skillId) + "}";
  } else if ((op == 49 && r.Remaining() >= 15) || (op == 50 && r.Remaining() >= 20)) { // SM_ABNORMAL_STATE (49) / SM_ABNORMAL_EFFECT (50)
    const bool isOther = (op == 50);
    const uint32_t objectId = isOther ? r.ReadU32() : g_accountId;
    const uint8_t effectType = isOther ? r.ReadU8() : 0u;
    if (isOther) r.Skip(4);
    const uint32_t abnormals = r.ReadU32();
    r.Skip(isOther ? 4 : 8);
    const uint8_t slot = r.ReadU8();
    const uint16_t count = r.ReadU16();
    std::string effs = "[";
    for (uint16_t i = 0; i < count && r.Remaining() >= 23; ++i) {
      const uint32_t effectorId = r.ReadU32();
      const uint32_t tplId = r.ReadU32();
      const uint16_t skillId = r.ReadU16();
      const uint8_t skillLvl = r.ReadU8();
      const uint8_t targetSlot = r.ReadU8();
      const uint32_t remMs = r.ReadU32();
      const uint32_t signet = r.ReadU32();
      r.Skip(2);
      const uint8_t changed = r.ReadU8();
      if (i > 0) effs.push_back(',');
      char eb[192];
      std::snprintf(
        eb, sizeof(eb),
        "{\"effectorId\":%u,\"templateId\":%u,\"skillId\":%u,\"level\":%u,\"slot\":%u,\"remainingMs\":%u,\"signets\":%u,\"changed\":%s}",
        effectorId, tplId, skillId, skillLvl, targetSlot, remMs, signet, changed ? "true" : "false"
      );
      effs += eb;
    }
    effs.push_back(']');
    g_lastEventJson = std::string(isOther ? "{\"type\":\"SM_ABNORMAL_EFFECT\",\"objectId\":" : "{\"type\":\"SM_ABNORMAL_STATE\",\"objectId\":") +
      std::to_string(objectId) + ",\"effectType\":" + std::to_string(effectType) +
      ",\"abnormals\":" + std::to_string(abnormals) + ",\"slot\":" + std::to_string(slot) + ",\"effects\":" + effs + "}";
  } else if (op == 37 && r.Remaining() >= 11) { // SM_EMOTION (0x0025 / wire 0x003D)
    const uint32_t senderObj = r.ReadU32();
    const uint8_t et = r.ReadU8();
    const uint16_t state = r.ReadU16();
    const float speed = r.ReadF32();
    uint32_t targetObjId = 0, emotion = 0;
    uint16_t baseAtkSpd = 0, curAtkSpd = 0;
    if (et == 55u && r.Remaining() >= 4) {
      r.Skip(2);
      emotion = r.ReadU16();
    } else if ((et == 18u || (et >= 40u && et <= 43u)) && r.Remaining() >= 4) {
      targetObjId = r.ReadU32();
    } else if ((et == 4u || et == 5u) && r.Remaining() >= 13) {
      r.Skip(13);
    } else if (et == 6u && r.Remaining() >= 4) {
      emotion = r.ReadU32();
    } else if (et == 8u && r.Remaining() >= 8) {
      emotion = r.ReadU32();
      targetObjId = r.ReadU32();
    } else if (et == 21u && r.Remaining() >= 7) {
      targetObjId = r.ReadU32();
      emotion = r.ReadU16();
      r.Skip(1);
    } else if (et == 35u && r.Remaining() >= 4) {
      baseAtkSpd = r.ReadU16();
      curAtkSpd = r.ReadU16();
    } else if (et != 0u && et != 1u && et != 2u && et != 3u && et != 7u && et != 13u && et != 14u &&
               et != 24u && et != 25u && et != 26u && et != 27u && et != 38u && et != 39u &&
               et != 46u && et != 47u && et != 48u && r.Remaining() >= 4) {
      targetObjId = r.ReadU32();
    }
    auto itEnt = g_worldEntities.find(senderObj);
    if (itEnt != g_worldEntities.end()) {
      if (et == 13u || et == 46u) {
        itEnt->second.stateFlags |= 0x02u;
        SyncWorldSnapshotForEntity(itEnt->second, false);
      } else if (et == 14u || et == 47u || et == 48u) {
        itEnt->second.stateFlags &= ~0x02u;
        SyncWorldSnapshotForEntity(itEnt->second, false);
      }
    }
    char msg[224];
    std::snprintf(
      msg, sizeof(msg),
      "{\"type\":\"SM_EMOTION\",\"senderObjectId\":%u,\"emotionType\":%u,\"state\":%u,\"speed\":%.3f,\"targetObjectId\":%u,\"emotion\":%u,\"baseAttackSpeed\":%u,\"currentAttackSpeed\":%u}",
      senderObj, et, state, speed, targetObjId, emotion, baseAtkSpd, curAtkSpd
    );
    g_lastEventJson = msg;
  } else if (op == 40 && r.Remaining() >= 9) { // SM_LOOKATOBJECT (0x0028 / wire 0x0038)
    const uint32_t objId = r.ReadU32();
    const uint32_t targetId = r.ReadU32();
    const uint8_t heading = r.ReadU8();
    g_lastEventJson = "{\"type\":\"SM_LOOKATOBJECT\",\"objectId\":" + std::to_string(objId) +
      ",\"targetObjectId\":" + std::to_string(targetId) + ",\"heading\":" + std::to_string(heading) + "}";
  } else if (op == 244 && r.Remaining() >= 8) { // SM_FLY_TIME (0x00F4 / wire 0x016C)
    const uint32_t curFp = r.ReadU32();
    const uint32_t maxFp = r.ReadU32();
    g_lastEventJson = "{\"type\":\"SM_FLY_TIME\",\"currentFp\":" + std::to_string(curFp) + ",\"maxFp\":" + std::to_string(maxFp) + "}";
  } else if (op == 162 && r.Remaining() >= 5) { // SM_WINDSTREAM (0x00A2 / wire 0x01B2)
    const uint32_t unk1 = r.ReadU32();
    const uint8_t unk2 = r.ReadU8();
    g_lastEventJson = "{\"type\":\"SM_WINDSTREAM\",\"unk1\":" + std::to_string(unk1) + ",\"unk2\":" + std::to_string(unk2) + "}";
  } else if (op == 163 && r.Remaining() >= 13) { // SM_WINDSTREAM_ANNOUNCE (0x00A3 / wire 0x01B3)
    const uint32_t bidir = r.ReadU32();
    const uint32_t mapId = r.ReadU32();
    const uint32_t streamId = r.ReadU32();
    const uint8_t state = r.ReadU8();
    g_lastEventJson = "{\"type\":\"SM_WINDSTREAM_ANNOUNCE\",\"bidirectional\":" + std::to_string(bidir) +
      ",\"mapId\":" + std::to_string(mapId) + ",\"streamId\":" + std::to_string(streamId) + ",\"state\":" + std::to_string(state) + "}";
  } else if (op == 192 && r.Remaining() >= 8) { // SM_DIE (0x00C0 / wire 0x0150)
    const uint8_t allowSkill = r.ReadU8();
    const uint8_t allowItem = r.ReadU8();
    const uint32_t kiskTime = r.ReadU32();
    const uint8_t allowInstance = r.ReadU8();
    const uint8_t invasion = r.ReadU8();
    g_lastEventJson = std::string("{\"type\":\"SM_DIE\",\"allowReviveBySkill\":") + (allowSkill ? "true" : "false") +
      ",\"allowReviveByItem\":" + (allowItem ? "true" : "false") +
      ",\"remainingKiskSeconds\":" + std::to_string(kiskTime) +
      ",\"allowInstanceRevive\":" + (allowInstance ? "true" : "false") +
      ",\"invasion\":" + (invasion ? "true" : "false") + "}";
  } else {
    return false;
  }
  return true;
}

bool HandleGameItemsQuestsPacket(uint16_t op, ByteReader& r) {
  if (op == 26 && r.Remaining() >= 9) { // SM_INVENTORY_INFO (0x001A / wire 0x000A)
    const uint8_t isFirst = r.ReadU8();
    const uint8_t npcExp = r.ReadU8();
    const uint8_t questExp = r.ReadU8();
    const uint8_t itemExp = r.ReadU8();
    r.Skip(3);
    const uint16_t count = r.ReadU16();
    std::string itemsJson = "[";
    for (uint16_t i = 0; i < count && r.Remaining() >= 10; ++i) {
      const uint32_t objId = r.ReadU32();
      const uint32_t tplId = r.ReadU32();
      DecodedItemBlobInfo b;
      ParseItemInfoBlob(r, b);
      const uint16_t tailSlot = r.Remaining() >= 2 ? r.ReadU16() : 0xFFFFu;
      const uint8_t isCloth = r.Remaining() >= 1 ? r.ReadU8() : 0u;
      if (i > 0) itemsJson.push_back(',');
      AppendDecodedItemJson(itemsJson, objId, tplId, b, tailSlot, isCloth);
    }
    itemsJson.push_back(']');
    char hdr[192];
    std::snprintf(
      hdr, sizeof(hdr),
      "{\"type\":\"SM_INVENTORY_INFO\",\"isFirstPacket\":%s,\"npcExpands\":%u,\"questExpands\":%u,\"itemExpands\":%u,\"items\":",
      isFirst ? "true" : "false", npcExp, questExp, itemExp
    );
    g_lastEventJson = std::string(hdr) + itemsJson + "}";
  } else if (op == 27 && r.Remaining() >= 8) { // SM_INVENTORY_ADD_ITEM (0x001B / wire 0x000B)
    const uint32_t addMask = r.ReadU32();
    r.Skip(2);
    const uint16_t count = r.ReadU16();
    std::string itemsJson = "[";
    for (uint16_t i = 0; i < count && r.Remaining() >= 10; ++i) {
      const uint32_t objId = r.ReadU32();
      const uint32_t tplId = r.ReadU32();
      DecodedItemBlobInfo b;
      ParseItemInfoBlob(r, b);
      const uint16_t tailSlot = r.Remaining() >= 2 ? r.ReadU16() : 0xFFFFu;
      const uint8_t isCloth = r.Remaining() >= 1 ? r.ReadU8() : 0u;
      if (i > 0) itemsJson.push_back(',');
      AppendDecodedItemJson(itemsJson, objId, tplId, b, tailSlot, isCloth);
    }
    itemsJson.push_back(']');
    g_lastEventJson = "{\"type\":\"SM_INVENTORY_ADD_ITEM\",\"addMask\":" + std::to_string(addMask) + ",\"items\":" + itemsJson + "}";
  } else if (op == 28 && r.Remaining() >= 8) { // SM_DELETE_ITEM (0x001C / wire 0x0034)
    const uint32_t objId = r.ReadU32();
    const uint32_t delMask = r.ReadU32();
    g_lastEventJson = "{\"type\":\"SM_DELETE_ITEM\",\"objectId\":" + std::to_string(objId) + ",\"deleteMask\":" + std::to_string(delMask) + "}";
  } else if (op == 29 && r.Remaining() >= 6) { // SM_INVENTORY_UPDATE_ITEM (0x001D / wire 0x0035)
    const uint32_t objId = r.ReadU32();
    DecodedItemBlobInfo b;
    ParseItemInfoBlob(r, b);
    const uint32_t reason = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    std::string itemJson;
    AppendDecodedItemJson(itemJson, objId, 0u, b, 0xFFFFu, 0u);
    g_lastEventJson = "{\"type\":\"SM_INVENTORY_UPDATE_ITEM\",\"objectId\":" + std::to_string(objId) +
      ",\"reason\":" + std::to_string(reason) + ",\"item\":" + itemJson + "}";
  } else if (op == 129 && r.Remaining() >= 2) { // SM_CUBE_UPDATE (0x0081 / wire 0x0191)
    const uint8_t action = r.ReadU8();
    const uint8_t actionVal = r.ReadU8();
    uint32_t itemsCnt = 0;
    uint8_t npcExp = 0, questExp = 0, itemExp = 0;
    if (action == 0 && r.Remaining() >= 7) {
      itemsCnt = r.ReadU32();
      npcExp = r.ReadU8();
      questExp = r.ReadU8();
      itemExp = r.ReadU8();
    }
    char buf[224];
    std::snprintf(
      buf, sizeof(buf),
      "{\"type\":\"SM_CUBE_UPDATE\",\"action\":%u,\"storageType\":%u,\"itemsCount\":%u,\"npcExpands\":%u,\"questExpands\":%u,\"itemExpands\":%u}",
      action, actionVal, itemsCnt, npcExp, questExp, itemExp
    );
    g_lastEventJson = buf;
  } else if (op == 182 && r.Remaining() >= 28) { // SM_ITEM_USAGE_ANIMATION (0x00B6 / wire 0x01AE)
    const uint32_t pId = r.ReadU32();
    const uint32_t tId = r.ReadU32();
    const uint32_t itemObjId = r.ReadU32();
    const uint32_t itemId = r.ReadU32();
    const uint32_t timeMs = r.ReadU32();
    const uint8_t endFlag = r.ReadU8();
    const uint8_t unk = r.ReadU8();
    const uint8_t unk1 = r.ReadU8();
    const uint8_t unk2 = r.ReadU8();
    const uint32_t unk3 = r.ReadU32();
    (void)unk; (void)unk1; (void)unk2;
    char buf[256];
    std::snprintf(
      buf, sizeof(buf),
      "{\"type\":\"SM_ITEM_USAGE_ANIMATION\",\"playerObjectId\":%u,\"targetObjectId\":%u,\"itemObjectId\":%u,\"itemId\":%u,\"timeMs\":%u,\"end\":%u,\"cooldown\":%u}",
      pId, tId, itemObjId, itemId, timeMs, endFlag, unk3
    );
    g_lastEventJson = buf;
  } else if (op == 36 && r.Remaining() >= 12) { // SM_UPDATE_PLAYER_APPEARANCE (0x0024 / wire 0x003C)
    const uint32_t playerId = r.ReadU32();
    r.Skip(4);
    std::vector<EquippedVisualItem> items;
    ReadEquippedItemsBlock(r, items);
    auto itEnt = g_worldEntities.find(playerId);
    if (itEnt != g_worldEntities.end()) {
      itEnt->second.visibleItems = items;
      ++g_worldSpawnSeq;
    }
    std::string out = "{\"type\":\"SM_UPDATE_PLAYER_APPEARANCE\",\"objectId\":" + std::to_string(playerId);
    AppendVisibleItemsJson(out, items);
    out.push_back('}');
    g_lastEventJson = std::move(out);
  } else if (op == 60 && r.Remaining() >= 10) { // SM_DIALOG_WINDOW (0x003C / wire 0x01D4)
    const uint32_t targetObj = r.ReadU32();
    const uint16_t pageId = r.ReadU16();
    const uint32_t questId = r.ReadU32();
    if (r.Remaining() >= 2) r.Skip(2);
    const uint16_t extra = r.Remaining() >= 2 ? r.ReadU16() : 0u;
    char buf[192];
    std::snprintf(
      buf, sizeof(buf),
      "{\"type\":\"SM_DIALOG_WINDOW\",\"targetObjectId\":%u,\"dialogPageId\":%u,\"questId\":%u,\"extra\":%u}",
      targetObj, pageId, questId, extra
    );
    g_lastEventJson = buf;
  } else if (op == 70 && r.Remaining() >= 4) { // SM_QUEST_LIST (0x0046 / wire 0x01DE)
    r.Skip(2);
    const uint16_t cnt = DecodeNegCount16(r.ReadU16());
    std::string qs = "[";
    for (uint16_t i = 0; i < cnt && r.Remaining() >= 18; ++i) {
      const uint32_t qId = r.ReadU32();
      const uint8_t st = r.ReadU8();
      const uint32_t varsFlags = r.ReadU32();
      r.Skip(9);
      if (i > 0) qs.push_back(',');
      char eb[144];
      std::snprintf(
        eb, sizeof(eb),
        "{\"questId\":%u,\"status\":%u,\"vars\":%u,\"flags\":%u}",
        qId, st, varsFlags & 0x00FFFFFFu, (varsFlags >> 24) & 0xFFu
      );
      qs += eb;
    }
    qs.push_back(']');
    g_lastEventJson = "{\"type\":\"SM_QUEST_LIST\",\"quests\":" + qs + "}";
  } else if (op == 122 && r.Remaining() >= 4) { // SM_QUEST_COMPLETED_LIST (0x007A / wire 0x01EA)
    r.Skip(1);
    const uint8_t mode = r.ReadU8();
    const uint16_t cnt = DecodeNegCount16(r.ReadU16());
    std::string qs = "[";
    for (uint16_t i = 0; i < cnt && r.Remaining() >= 20; ++i) {
      const uint32_t qId = r.ReadU32();
      const uint32_t compCount = r.ReadU32();
      r.Skip(12);
      if (i > 0) qs.push_back(',');
      qs += "{\"questId\":" + std::to_string(qId) + ",\"completeCount\":" + std::to_string(compCount) + "}";
    }
    qs.push_back(']');
    g_lastEventJson = "{\"type\":\"SM_QUEST_COMPLETED_LIST\",\"updateMode\":" + std::to_string(mode) + ",\"quests\":" + qs + "}";
  } else if (op == 123 && r.Remaining() >= 5) { // SM_QUEST_ACTION (0x007B / wire 0x01EB)
    const uint8_t actType = r.ReadU8();
    const uint32_t qId = r.ReadU32();
    uint8_t status = 0;
    uint32_t vars = 0, flags = 0, timerSec = 0, sharerId = 0;
    uint8_t timerOn = 0, alliance = 0;
    if ((actType == 1u || actType == 2u) && r.Remaining() >= 8) {
      status = r.ReadU8();
      r.Skip(1);
      const uint32_t vf = r.ReadU32();
      vars = vf & 0x00FFFFFFu;
      flags = (vf >> 24) & 0xFFu;
    } else if (actType == 4u && r.Remaining() >= 5) {
      timerSec = r.ReadU32();
      timerOn = r.ReadU8();
    } else if (actType == 5u && r.Remaining() >= 8) {
      sharerId = r.ReadU32();
      alliance = r.ReadU8() != 0;
    }
    char buf[256];
    std::snprintf(
      buf, sizeof(buf),
      "{\"type\":\"SM_QUEST_ACTION\",\"actionType\":%u,\"questId\":%u,\"status\":%u,\"vars\":%u,\"flags\":%u,\"timerSec\":%u,\"timerActive\":%s,\"sharerId\":%u,\"shareAlliance\":%s}",
      actType, qId, status, vars, flags, timerSec, timerOn ? "true" : "false", sharerId, alliance ? "true" : "false"
    );
    g_lastEventJson = buf;
  } else if (op == 126 && r.Remaining() >= 3) { // SM_NEARBY_QUESTS (0x007E / wire 0x0196)
    r.Skip(1);
    const uint16_t cnt = DecodeNegCount16(r.ReadU16());
    std::string list = "[";
    for (uint16_t i = 0; i < cnt && r.Remaining() >= 4; ++i) {
      const uint32_t raw = r.ReadU32();
      const bool lockedSoon = (raw & (1u << 17)) != 0u;
      const uint32_t qId = raw & 0x1FFFFu;
      if (i > 0) list.push_back(',');
      list += "{\"questId\":" + std::to_string(qId) + ",\"upcoming\":" + std::string(lockedSoon ? "true" : "false") + "}";
    }
    list.push_back(']');
    g_lastEventJson = "{\"type\":\"SM_NEARBY_QUESTS\",\"quests\":" + list + "}";
  } else if (op == 204 && r.Remaining() >= 5) { // SM_LOOT_STATUS (0x00CC / wire 0x0144)
    const uint32_t objId = r.ReadU32();
    const uint8_t st = r.ReadU8();
    g_lastEventJson = "{\"type\":\"SM_LOOT_STATUS\",\"targetObjectId\":" + std::to_string(objId) + ",\"status\":" + std::to_string(st) + "}";
  } else if (op == 205 && r.Remaining() >= 6) { // SM_LOOT_ITEMLIST (0x00CD / wire 0x0145)
    const uint32_t objId = r.ReadU32();
    const uint16_t cnt = r.ReadU16();
    std::string items = "[";
    for (uint16_t i = 0; i < cnt && r.Remaining() >= 14; ++i) {
      const uint32_t idx = r.ReadU32();
      const uint32_t itemId = r.ReadU32();
      const uint32_t count = r.ReadU32();
      r.Skip(2);
      if (i > 0) items.push_back(',');
      char ib[128];
      std::snprintf(ib, sizeof(ib), "{\"index\":%u,\"itemId\":%u,\"count\":%u}", idx, itemId, count);
      items += ib;
    }
    items.push_back(']');
    g_lastEventJson = "{\"type\":\"SM_LOOT_ITEMLIST\",\"targetObjectId\":" + std::to_string(objId) + ",\"items\":" + items + "}";
  } else if (op == 35 && r.Remaining() >= 23) { // SM_GATHER_UPDATE (0x0023)
    const uint16_t skillId = r.ReadU16();
    const uint8_t action = r.ReadU8();
    const uint32_t itemId = r.ReadU32();
    const uint32_t success = r.ReadU32();
    const uint32_t failure = r.ReadU32();
    const uint32_t execSpd = r.ReadU32();
    const uint32_t delay = r.ReadU32();
    const uint32_t msgId = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    char buf[256];
    std::snprintf(
      buf, sizeof(buf),
      "{\"type\":\"SM_GATHER_UPDATE\",\"skillId\":%u,\"action\":%u,\"itemId\":%u,\"success\":%u,\"failure\":%u,\"executionSpeed\":%u,\"delayMs\":%u,\"msgId\":%u}",
      skillId, action, itemId, success, failure, execSpd, delay, msgId
    );
    g_lastEventJson = buf;
  } else if (op == 253 && r.Remaining() >= 15) { // SM_TRADELIST (0x00FD / wire 0x0115)
    const uint32_t targetObj = r.ReadU32();
    const uint8_t npcType = r.ReadU8();
    const uint32_t buyMod = r.ReadU32();
    const uint8_t showBuy = r.ReadU8();
    const uint8_t showSell = r.ReadU8();
    const uint16_t tabCount = r.ReadU16();
    std::string tabs = "[";
    for (uint16_t i = 0; i < tabCount && r.Remaining() >= 4; ++i) {
      if (i > 0) tabs.push_back(',');
      tabs += std::to_string(r.ReadU32());
    }
    tabs.push_back(']');
    const uint16_t limCount = r.Remaining() >= 2 ? r.ReadU16() : 0u;
    std::string lims = "[";
    for (uint16_t i = 0; i < limCount && r.Remaining() >= 16; ++i) {
      const uint32_t itemId = r.ReadU32();
      const uint32_t buyCnt = r.ReadU32();
      const uint32_t sellLim = r.ReadU32();
      const uint32_t tabId = r.ReadU32();
      if (i > 0) lims.push_back(',');
      char lb[144];
      std::snprintf(lb, sizeof(lb), "{\"itemId\":%u,\"buyCount\":%u,\"sellLimit\":%u,\"tabId\":%u}", itemId, buyCnt, sellLim, tabId);
      lims += lb;
    }
    lims.push_back(']');
    char hdr[192];
    std::snprintf(
      hdr, sizeof(hdr),
      "{\"type\":\"SM_TRADELIST\",\"targetObjectId\":%u,\"tradeNpcType\":%u,\"buyPriceModifier\":%u,\"showBuyTab\":%s,\"showSellTab\":%s,\"tabs\":",
      targetObj, npcType, buyMod, showBuy ? "true" : "false", showSell ? "true" : "false"
    );
    g_lastEventJson = std::string(hdr) + tabs + ",\"limitedItems\":" + lims + "}";
  } else if (op == 167 && r.Remaining() >= 7) { // SM_WAREHOUSE_INFO (0x00A7 / wire 0x01BF)
    const uint8_t isFirst = r.ReadU8();
    const uint8_t whType = r.ReadU8();
    r.Skip(1);
    const uint16_t expandLvl = r.ReadU16();
    const uint16_t cnt = r.ReadU16();
    std::string itemsJson = "[";
    for (uint16_t i = 0; i < cnt && r.Remaining() >= 10; ++i) {
      const uint32_t objId = r.ReadU32();
      const uint32_t tplId = r.ReadU32();
      DecodedItemBlobInfo b;
      ParseItemInfoBlob(r, b);
      const uint16_t slot = r.Remaining() >= 2 ? r.ReadU16() : 0u;
      if (i > 0) itemsJson.push_back(',');
      AppendDecodedItemJson(itemsJson, objId, tplId, b, slot, 0u);
    }
    itemsJson.push_back(']');
    char hdr[160];
    std::snprintf(
      hdr, sizeof(hdr),
      "{\"type\":\"SM_WAREHOUSE_INFO\",\"isFirstPacket\":%s,\"warehouseType\":%u,\"expandLevel\":%u,\"items\":",
      isFirst ? "true" : "false", whType, expandLvl
    );
    g_lastEventJson = std::string(hdr) + itemsJson + "}";
  } else {
    return false;
  }
  return true;
}

} // namespace net_detail
} // namespace aion_wasm
