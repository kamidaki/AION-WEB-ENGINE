// engine/src/net/AionNetGameAuthWorld.cpp
// GameServer (:7777) decryptor, SM_KEY setup, and Auth/Lobby/Character/World/Movement RX packet handlers.
#include "AionNetInternal.h"
#include "WebSystemPal.h"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>

namespace aion_wasm {
using namespace net_detail;

namespace net_detail {
bool HandleGameAuthWorldPacket(uint16_t op, ByteReader& r) {
  if (op == 0) { // SM_VERSION_CHECK
    uint8_t okCode = r.ReadU8();
    uint8_t gsId = r.ReadU8();
    char msg[96];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_VERSION_CHECK\",\"ok\":%s,\"serverId\":%u}", okCode == 0 ? "true" : "false", gsId);
    g_lastEventJson = msg;
    g_statusSummary = okCode == 0 ? "GS_VERSION_OK" : "GS_VERSION_FAIL";
  } else if (op == 1 && r.Remaining() >= 104) { // SM_STATS_INFO (412B Classic 5.0 full layout)
    uint32_t objId = r.ReadU32();
    uint32_t gameTime = r.ReadU32();
    uint16_t power = r.ReadU16();
    uint16_t health = r.ReadU16();
    uint16_t accuracy = r.ReadU16();
    uint16_t agility = r.ReadU16();
    uint16_t knowledge = r.ReadU16();
    uint16_t will = r.ReadU16();
    uint16_t waterRes = r.ReadU16();
    uint16_t windRes = r.ReadU16();
    uint16_t earthRes = r.ReadU16();
    uint16_t fireRes = r.ReadU16();
    uint16_t lightRes = r.ReadU16();
    uint16_t darkRes = r.ReadU16();
    uint16_t level = r.ReadU16();
    r.Skip(6); // 3*u16
    uint64_t expNeed = r.ReadU64();
    uint64_t expRec = r.ReadU64();
    uint64_t expShown = r.ReadU64();
    r.Skip(4);
    uint32_t maxHp = r.ReadU32();
    uint32_t hp = r.ReadU32();
    uint32_t maxMp = r.ReadU32();
    uint32_t mp = r.ReadU32();
    uint16_t maxDp = r.ReadU16();
    uint16_t dp = r.ReadU16();
    uint32_t maxSp = r.ReadU32();
    uint32_t sp = r.ReadU32();
    uint32_t maxFp = r.ReadU32();
    uint32_t fp = r.ReadU32();

    uint8_t flyState = 0, moveMask = 0;
    uint16_t mainHandPAtk = 0, offHandPAtk = 0, pdef = 0, mAtk = 0, mresist = 0;
    float attackRange = 1.5f, castSpeed = 1.0f;
    uint16_t attackSpeed = 1500, evasion = 0, parry = 0, block = 0;
    uint16_t mainHandPCrit = 0, offHandPCrit = 0, mainHandPAcc = 0, offHandPAcc = 0;
    uint16_t magicAcc = 0, magicCrit = 0, concentration = 0, magicBoost = 0;
    uint16_t magicSuppression = 0, healingBoost = 0, magicCritResist = 0;
    uint16_t pCritDamReduce = 0, mCritDamReduce = 0;
    uint32_t inventoryLimit = 27, inventorySize = 0, classId = 0, combatTalent = 0;
    bool hasExtended = false;
    if (r.Remaining() >= 112) {
      hasExtended = true;
      flyState = r.ReadU8();
      moveMask = r.ReadU8();
      mainHandPAtk = r.ReadU16();
      offHandPAtk = r.ReadU16();
      pdef = r.ReadU16();
      mAtk = r.ReadU16();
      mresist = r.ReadU16();
      attackRange = r.ReadF32();
      attackSpeed = r.ReadU16();
      evasion = r.ReadU16();
      parry = r.ReadU16();
      block = r.ReadU16();
      mainHandPCrit = r.ReadU16();
      offHandPCrit = r.ReadU16();
      mainHandPAcc = r.ReadU16();
      offHandPAcc = r.ReadU16();
      r.Skip(2); // offset 136 constant 2
      magicAcc = r.ReadU16();
      magicCrit = r.ReadU16();
      r.Skip(2); // offset 142
      castSpeed = r.ReadF32();
      concentration = r.ReadU16();
      magicBoost = r.ReadU16();
      magicSuppression = r.ReadU16();
      healingBoost = r.ReadU16();
      magicCritResist = r.ReadU16();
      pCritDamReduce = r.ReadU16();
      mCritDamReduce = r.ReadU16();
      r.Skip(2); // offset 162
      inventoryLimit = r.ReadU32();
      inventorySize = r.ReadU32();
      r.Skip(8); // 172, 176
      classId = r.ReadU32();
      r.Skip(8); // 184, 188
      r.Skip(16); // repose energy 192..207
      r.Skip(4); // salvation 208 + 3 pad
      combatTalent = r.ReadU32(); // offset 212
    }

    char msg[1536];
    std::snprintf(
      msg, sizeof(msg),
      "{\"type\":\"SM_STATS_INFO\",\"objectId\":%u,\"gameTime\":%u,\"level\":%u,"
      "\"exp\":%llu,\"maxExp\":%llu,\"recoverableExp\":%llu,"
      "\"hp\":%u,\"maxHp\":%u,\"mp\":%u,\"maxMp\":%u,\"dp\":%u,\"maxDp\":%u,"
      "\"sp\":%u,\"maxSp\":%u,\"fp\":%u,\"maxFp\":%u,"
      "\"power\":%u,\"health\":%u,\"accuracy\":%u,\"agility\":%u,\"knowledge\":%u,\"will\":%u,"
      "\"waterResist\":%u,\"windResist\":%u,\"earthResist\":%u,\"fireResist\":%u,\"lightResist\":%u,\"darkResist\":%u,"
      "\"hasExtended\":%s,\"flyState\":%u,\"moveMask\":%u,"
      "\"mainHandPAtk\":%u,\"offHandPAtk\":%u,\"physicalDefence\":%u,\"magicAttack\":%u,\"magicResist\":%u,"
      "\"attackRange\":%.3f,\"attackSpeed\":%u,\"evasion\":%u,\"parry\":%u,\"block\":%u,"
      "\"mainHandPCrit\":%u,\"offHandPCrit\":%u,\"mainHandPAcc\":%u,\"offHandPAcc\":%u,"
      "\"magicAccuracy\":%u,\"magicCrit\":%u,\"castSpeed\":%.3f,\"concentration\":%u,"
      "\"magicBoost\":%u,\"magicSuppression\":%u,\"healingBoost\":%u,"
      "\"spellResist\":%u,\"strikeResist\":%u,\"mCritDamReduce\":%u,"
      "\"inventoryLimit\":%u,\"inventorySize\":%u,\"classId\":%u,\"combatTalent\":%u}",
      objId, gameTime, level,
      static_cast<unsigned long long>(expShown),
      static_cast<unsigned long long>(expNeed),
      static_cast<unsigned long long>(expRec),
      hp, maxHp, mp, maxMp, dp, maxDp, sp, maxSp, fp, maxFp,
      power, health, accuracy, agility, knowledge, will,
      waterRes, windRes, earthRes, fireRes, lightRes, darkRes,
      hasExtended ? "true" : "false", flyState, moveMask,
      mainHandPAtk, offHandPAtk, pdef, mAtk, mresist,
      attackRange, attackSpeed, evasion, parry, block,
      mainHandPCrit, offHandPCrit, mainHandPAcc, offHandPAcc,
      magicAcc, magicCrit, castSpeed, concentration,
      magicBoost, magicSuppression, healingBoost,
      magicCritResist, pCritDamReduce, mCritDamReduce,
      inventoryLimit, inventorySize, classId, combatTalent
    );
    g_lastEventJson = msg;
  } else if (op == 198) { // SM_L2AUTH_LOGIN_CHECK (0xC6)
    uint32_t res = r.ReadU32();
    if (r.Remaining() >= 1283) r.Skip(1283);
    else if (r.Remaining() >= 579) r.Skip(579);
    std::string acc = r.ReadWStr();
    std::string out = "{\"type\":\"SM_L2AUTH_LOGIN_CHECK\",\"ok\":";
    out += (res == 0 ? "true" : "false");
    out += ",\"accountName\":";
    AppendJsonStr(out, acc);
    out.push_back('}');
    g_lastEventJson = std::move(out);
    g_statusSummary = res == 0 ? "GS_AUTHED" : "GS_AUTH_FAIL";
  } else if (op == 199) { // SM_CHARACTER_LIST (0xC7)
    uint8_t listType = r.ReadU8();
    uint32_t playOk2 = r.ReadU32();
    (void)playOk2;
    r.Skip(5);
    uint8_t count = r.ReadU8();
    std::string out = "{\"type\":\"SM_CHARACTER_LIST\",\"listType\":" + std::to_string(listType) + ",\"characters\":[";
    for (uint8_t i = 0; i < count && r.Remaining() >= 760; ++i) {
      uint32_t charId = r.ReadU32();
      std::string charName = r.ReadFixedWStr(25); // 52B
      uint32_t gender = r.ReadU32();
      uint32_t race = r.ReadU32();
      uint32_t classId = r.ReadU32();
      // PlayerAppearance (76B, AbstractPlayerInfoPacket.writePlayerInfo): voice, skin/hair/eye/lip RGB,
      // face (C), hair (H), 49 face/body sliders (C), height (F)
      const uint32_t voice = r.ReadU32();
      const uint32_t skinRGB = r.ReadU32();
      const uint32_t hairRGB = r.ReadU32();
      const uint32_t eyeRGB = r.ReadU32();
      const uint32_t lipRGB = r.ReadU32();
      const uint32_t face = r.ReadU8();
      const uint32_t hair = r.ReadU16();
      uint8_t sliders[49] = {0};
      for (int si = 0; si < 49; ++si) {
        sliders[si] = r.ReadU8();
      }
      const float height = r.ReadF32();
      r.Skip(4);  // raceSex
      uint32_t mapId = r.ReadU32();
      float cx = r.ReadF32(), cy = r.ReadF32(), cz = r.ReadF32();
      r.Skip(4); // heading
      uint32_t level = r.ReadU32();
      r.Skip(4); // titleId
      r.Skip(86 + 2 + 4); // legion + isLegionMember + lastOnline
      // Classic 5.0 AbstractPlayerInfoPacket visibleItems: 340B fixed block (up to 20 x 17B entries)
      std::vector<EquippedVisualItem> visItems;
      for (int slotIdx = 0; slotIdx < 20; ++slotIdx) {
        const uint8_t slotType = r.ReadU8();
        const uint32_t itemId = r.ReadU32();
        const uint32_t godStoneId = r.ReadU32();
        (void)godStoneId;
        const uint32_t color = r.ReadU32();
        const uint32_t unk = r.ReadU32();
        (void)unk;
        if (itemId != 0) {
          visItems.push_back({static_cast<uint32_t>(slotType), itemId, color});
        }
      }
      const uint32_t creationDate = r.ReadU32();
      const uint32_t deletionTime = r.ReadU32();
      r.Skip(2 + 2 + 8 + 8 + 100 + 4 + 4 + 12); // settings/mail/padding
      r.Skip(4); // banStart
      uint32_t banEnd = r.ReadU32();
      if (banEnd > 0) (void)r.ReadWStr();
      else r.Skip(2);

      if (i) out.push_back(',');
      char row[256];
      std::snprintf(
        row, sizeof(row),
        "{\"objectId\":%u,\"gender\":%u,\"race\":%u,\"classId\":%u,\"mapId\":%u,\"level\":%u,\"creationDate\":%u,\"deletionTime\":%u,\"x\":%.2f,\"y\":%.2f,\"z\":%.2f,\"name\":",
        charId, gender, race, classId, mapId, level, creationDate, deletionTime, cx, cy, cz
      );
      out += row;
      AppendJsonStr(out, charName);
      char app[240];
      std::snprintf(
        app, sizeof(app),
        ",\"appearance\":{\"voice\":%u,\"skinRGB\":%u,\"hairRGB\":%u,\"eyeRGB\":%u,\"lipRGB\":%u,\"face\":%u,\"hair\":%u,\"tattoo\":%u,\"faceContour\":%u,\"expression\":%u,\"faceExpression\":%u,\"height\":%.4f,\"sliders\":[",
        voice, skinRGB, hairRGB, eyeRGB, lipRGB, face, hair, sliders[0], sliders[1], sliders[2], sliders[3], height
      );
      out += app;
      for (int si = 0; si < 49; ++si) {
        if (si) out.push_back(',');
        out += std::to_string(sliders[si]);
      }
      out += "]}";
      AppendVisibleItemsJson(out, visItems);
      out.push_back('}');
    }
    out += "]}";
    g_lastEventJson = std::move(out);
    g_statusSummary = "CHAR_LIST";
  } else if (op == 176) { // SM_CHARACTER_SELECT (S_2ND_PASSWORD)
    const uint8_t mode = r.Remaining() >= 1 ? r.ReadU8() : 0;
    if (mode == 2 && r.Remaining() >= 11) {
      const uint16_t msgType = r.ReadU16();
      const uint8_t isWrong = r.ReadU8();
      const uint32_t wrongCount = r.ReadU32();
      const uint32_t maxWrong = r.ReadU32();
      char msg[192];
      std::snprintf(
        msg, sizeof(msg),
        "{\"type\":\"SM_CHARACTER_SELECT\",\"mode\":%u,\"messageType\":%u,\"wrong\":%s,\"wrongCount\":%u,\"maxWrong\":%u}",
        mode, msgType, isWrong ? "true" : "false", wrongCount, maxWrong
      );
      g_lastEventJson = msg;
    } else {
      char msg[96];
      std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_CHARACTER_SELECT\",\"mode\":%u}", mode);
      g_lastEventJson = msg;
    }
  } else if (op == 233) { // SM_NICKNAME_CHECK_RESPONSE (0x00E9)
    const uint8_t code = r.Remaining() >= 1 ? r.ReadU8() : 0;
    char msg[96];
    std::snprintf(
      msg, sizeof(msg),
      "{\"type\":\"SM_NICKNAME_CHECK_RESPONSE\",\"code\":%u,\"available\":%s}",
      code, code == 0 ? "true" : "false"
    );
    g_lastEventJson = msg;
  } else if (op == 200) { // SM_CREATE_CHARACTER (0xC8)
    uint32_t code = r.ReadU32();
    std::string out = "{\"type\":\"SM_CREATE_CHARACTER\",\"code\":" + std::to_string(code);
    if (code == 0 && r.Remaining() >= 170) {
      uint32_t charId = r.ReadU32();
      std::string charName = r.ReadFixedWStr(25);
      uint32_t gender = r.ReadU32();
      uint32_t race = r.ReadU32();
      uint32_t classId = r.ReadU32();
      const uint32_t voice = r.ReadU32();
      const uint32_t skinRGB = r.ReadU32();
      const uint32_t hairRGB = r.ReadU32();
      const uint32_t eyeRGB = r.ReadU32();
      const uint32_t lipRGB = r.ReadU32();
      const uint32_t face = r.ReadU8();
      const uint32_t hair = r.ReadU16();
      uint8_t sliders[49] = {0};
      for (int si = 0; si < 49; ++si) sliders[si] = r.ReadU8();
      const float height = r.ReadF32();
      r.Skip(4); // raceSex
      uint32_t mapId = r.ReadU32();
      float cx = r.ReadF32(), cy = r.ReadF32(), cz = r.ReadF32();
      r.Skip(4);
      uint32_t level = r.ReadU32();
      std::vector<EquippedVisualItem> visItems;
      if (r.Remaining() >= (4 + 86 + 2 + 4 + 340)) {
        r.Skip(4 + 86 + 2 + 4); // titleId + legion + isLegionMember + lastOnline
        for (int slotIdx = 0; slotIdx < 20; ++slotIdx) {
          const uint8_t slotType = r.ReadU8();
          const uint32_t itemId = r.ReadU32();
          const uint32_t godStoneId = r.ReadU32();
          (void)godStoneId;
          const uint32_t color = r.ReadU32();
          const uint32_t unk = r.ReadU32();
          (void)unk;
          if (itemId != 0) {
            visItems.push_back({static_cast<uint32_t>(slotType), itemId, color});
          }
        }
      }
      char row[256];
      std::snprintf(
        row, sizeof(row),
        ",\"character\":{\"objectId\":%u,\"gender\":%u,\"race\":%u,\"classId\":%u,\"mapId\":%u,\"level\":%u,\"x\":%.2f,\"y\":%.2f,\"z\":%.2f,\"name\":",
        charId, gender, race, classId, mapId, level, cx, cy, cz
      );
      out += row;
      AppendJsonStr(out, charName);
      char app[240];
      std::snprintf(
        app, sizeof(app),
        ",\"appearance\":{\"voice\":%u,\"skinRGB\":%u,\"hairRGB\":%u,\"eyeRGB\":%u,\"lipRGB\":%u,\"face\":%u,\"hair\":%u,\"tattoo\":%u,\"faceContour\":%u,\"expression\":%u,\"faceExpression\":%u,\"height\":%.4f,\"sliders\":[",
        voice, skinRGB, hairRGB, eyeRGB, lipRGB, face, hair, sliders[0], sliders[1], sliders[2], sliders[3], height
      );
      out += app;
      for (int si = 0; si < 49; ++si) {
        if (si) out.push_back(',');
        out += std::to_string(sliders[si]);
      }
      out += "]}";
      AppendVisibleItemsJson(out, visItems);
      out.push_back('}');
    }
    out.push_back('}');
    g_lastEventJson = std::move(out);
  } else if (op == 201) { // SM_DELETE_CHARACTER (0xC9)
    uint32_t code = r.ReadU32();
    uint32_t objId = r.ReadU32();
    uint32_t delTime = r.ReadU32();
    char msg[128];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_DELETE_CHARACTER\",\"code\":%u,\"objectId\":%u,\"deletionTime\":%u}", code, objId, delTime);
    g_lastEventJson = msg;
  } else if (op == 15) { // SM_PLAYER_SPAWN (S_WORLD 0x0F)
    g_selectedWorldId = r.ReadU32();
    r.Skip(4 + 5);
    float wx = r.ReadF32(), wy = r.ReadF32(), wz = r.ReadF32();
    uint8_t heading = r.ReadU8();
    g_inGame = true;
    char msg[160];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_PLAYER_SPAWN\",\"worldId\":%u,\"x\":%.3f,\"y\":%.3f,\"z\":%.3f,\"heading\":%u}", g_selectedWorldId, wx, wy, wz, heading);
    g_lastEventJson = msg;
    g_statusSummary = "IN_WORLD";
  } else if (op == 32) { // SM_PLAYER_INFO
    float x = r.ReadF32(), y = r.ReadF32(), z = r.ReadF32();
    uint32_t objId = r.ReadU32();
    uint32_t tplId = r.ReadU32();
    r.Skip(4 + 13 + 3 + 1 + 3 + 1);
    uint8_t race = r.ReadU8();
    uint8_t cls = r.ReadU8();
    uint8_t gender = r.ReadU8();
    r.Skip(1 + 9);
    uint8_t heading = r.ReadU8();
    std::string name = r.ReadWStr();

    auto& ent = g_worldEntities[objId];
    if (ent.localEntityId < 0) ent.localEntityId = static_cast<int32_t>(g_worldIdGen.GetNewDynamic());
    ent.serverObjId = objId;
    ent.isNpc = false;
    ent.templateId = tplId;
    ent.l10nId = 0;
    ent.name = name;
    ent.race = race;
    ent.playerClass = cls;
    ent.gender = gender;
    ent.x = x;
    ent.y = y;
    ent.z = z;
    ent.destX = x;
    ent.destY = y;
    ent.destZ = z;
    ent.vx = 0.0f;
    ent.vy = 0.0f;
    ent.vz = 0.0f;
    ent.heading = heading;
    ent.moveTypeMask = 0;
    ent.glideFlag = 0;
    ent.stateFlags = 0;
    ent.titleId = 0;
    ent.timestampMs = GetNetTimeMs();
    // Read trailing title/legion + hpPct + equippedItems block per SM_PLAYER_INFO.java
    if (r.Remaining() >= 18) {
      const uint16_t rawTitle = r.ReadU16();
      ent.titleId = (rawTitle == 0xFFFFu) ? 0u : static_cast<uint32_t>(rawTitle);
      r.Skip(4);  // mentorFlag + castingSkillId
      r.Skip(10); // legionId + emblem
      (void)r.ReadWStr(); // legionName
      if (r.Remaining() >= 8) {
        r.Skip(4); // hpPct u32
        ReadEquippedItemsBlock(r, ent.visibleItems);
      }
    }
    if (r.Remaining() >= 72) {
      ent.appearance.skinRGB = r.ReadU32();
      ent.appearance.hairRGB = r.ReadU32();
      ent.appearance.eyeRGB = r.ReadU32();
      ent.appearance.lipRGB = r.ReadU32();
      ent.appearance.face = r.ReadU8();
      ent.appearance.hair = r.ReadU16();
      r.Skip(48); // 48 face/body sliders written by AionServerPacket::writeAppearance()
      (void)r.ReadU8(); // voice
      ent.appearance.height = r.ReadF32();
      ent.appearance.present = true;
    }
    SyncWorldSnapshotForEntity(ent, true);

    std::string out = "{\"type\":\"SM_PLAYER_INFO\",\"objectId\":" + std::to_string(objId) +
      ",\"entityId\":" + std::to_string(ent.localEntityId) +
      ",\"titleId\":" + std::to_string(ent.titleId) +
      ",\"race\":" + std::to_string(race) + ",\"classId\":" + std::to_string(cls) + ",\"gender\":" + std::to_string(gender) +
      ",\"x\":" + std::to_string(x) + ",\"y\":" + std::to_string(y) + ",\"z\":" + std::to_string(z) +
      ",\"heading\":" + std::to_string(heading) + ",\"name\":";
    AppendJsonStr(out, name);
    AppendEntityAppearanceJson(out, ent.appearance);
    AppendVisibleItemsJson(out, ent.visibleItems);
    out.push_back('}');
    g_lastEventJson = std::move(out);
  } else if (op == 36 && r.Remaining() >= 12) { // SM_UPDATE_PLAYER_APPEARANCE (S_WIELD)
    uint32_t objId = r.ReadU32();
    r.Skip(4);
    std::vector<EquippedVisualItem> items;
    ReadEquippedItemsBlock(r, items);
    auto it = g_worldEntities.find(objId);
    if (it != g_worldEntities.end()) {
      it->second.visibleItems = items;
      SyncWorldSnapshotForEntity(it->second, true);
    }
    std::string out = "{\"type\":\"SM_UPDATE_PLAYER_APPEARANCE\",\"objectId\":" + std::to_string(objId);
    AppendVisibleItemsJson(out, items);
    out.push_back('}');
    g_lastEventJson = std::move(out);
  } else if (op == 14 && r.Remaining() >= 47) { // SM_NPC_INFO
    float x = r.ReadF32(), y = r.ReadF32(), z = r.ReadF32();
    uint32_t objId = r.ReadU32();
    uint32_t tplId = r.ReadU32();
    (void)r.ReadU32(); // visual template id
    uint8_t creatureType = r.ReadU8();
    uint16_t npcState = r.ReadU16();
    uint8_t heading = r.ReadU8();
    uint32_t l10nId = r.ReadU32();
    uint32_t titleId = r.ReadU32();
    r.Skip(2 + 1 + 4 + 4);
    (void)r.ReadWStr(); // masterName
    uint8_t hpPct = r.ReadU8();
    r.Skip(4);
    uint8_t lvl = r.ReadU8();

    auto& ent = g_worldEntities[objId];
    if (ent.localEntityId < 0) ent.localEntityId = static_cast<int32_t>(g_worldIdGen.GetNewDynamic());
    ent.serverObjId = objId;
    ent.isNpc = true;
    ent.templateId = tplId;
    ent.l10nId = l10nId;
    ent.titleId = (titleId == 0xFFFFFFFFu) ? 0u : titleId;
    ent.creatureType = creatureType;
    ent.entityState = npcState;
    ent.hpPct = hpPct;
    ent.level = lvl;
    ent.x = x;
    ent.y = y;
    ent.z = z;
    ent.destX = x;
    ent.destY = y;
    ent.destZ = z;
    ent.vx = 0.0f;
    ent.vy = 0.0f;
    ent.vz = 0.0f;
    ent.heading = heading;
    ent.moveTypeMask = 0;
    ent.glideFlag = 0;
    ent.stateFlags = 0;
    ent.timestampMs = GetNetTimeMs();
    // Never invent synthetic "NPC #..." labels here; resolve real localized names from client_npcs.xml + Strings.pak.
    SyncWorldSnapshotForEntity(ent, true);

    std::string out = "{\"type\":\"SM_NPC_INFO\",\"objectId\":" + std::to_string(objId) +
      ",\"entityId\":" + std::to_string(ent.localEntityId) +
      ",\"templateId\":" + std::to_string(tplId) + ",\"l10nId\":" + std::to_string(l10nId) +
      ",\"titleId\":" + std::to_string(titleId) + ",\"creatureType\":" + std::to_string(creatureType) +
      ",\"state\":" + std::to_string(npcState) +
      ",\"level\":" + std::to_string(lvl) + ",\"hpPct\":" + std::to_string(hpPct) +
      ",\"heading\":" + std::to_string(heading) +
      ",\"x\":" + std::to_string(x) + ",\"y\":" + std::to_string(y) + ",\"z\":" + std::to_string(z) + "}";
    g_lastEventJson = std::move(out);
  } else if (op == 3 && r.Remaining() >= 8) { // SM_STATUPDATE_HP
    uint32_t hp = r.ReadU32();
    uint32_t maxHp = r.ReadU32();
    char msg[96];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_STATUPDATE_HP\",\"hp\":%u,\"maxHp\":%u}", hp, maxHp);
    g_lastEventJson = msg;
  } else if (op == 4 && r.Remaining() >= 8) { // SM_STATUPDATE_MP
    uint32_t mp = r.ReadU32();
    uint32_t maxMp = r.ReadU32();
    char msg[96];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_STATUPDATE_MP\",\"mp\":%u,\"maxMp\":%u}", mp, maxMp);
    g_lastEventJson = msg;
  } else if (op == 6 && r.Remaining() >= 2) { // SM_STATUPDATE_DP
    uint16_t dp = r.ReadU16();
    char msg[64];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_STATUPDATE_DP\",\"dp\":%u}", dp);
    g_lastEventJson = msg;
  } else if (op == 8 && r.Remaining() >= 40) { // SM_STATUPDATE_EXP
    uint64_t curExp = r.ReadU64();
    uint64_t recExp = r.ReadU64();
    uint64_t maxExp = r.ReadU64();
    uint64_t curBoost = r.ReadU64();
    uint64_t maxBoost = r.ReadU64();
    std::string out = "{\"type\":\"SM_STATUPDATE_EXP\",\"exp\":" + std::to_string(curExp) +
      ",\"recoverableExp\":" + std::to_string(recExp) +
      ",\"maxExp\":" + std::to_string(maxExp) +
      ",\"curBoostExp\":" + std::to_string(curBoost) +
      ",\"maxBoostExp\":" + std::to_string(maxBoost) + "}";
    g_lastEventJson = std::move(out);
  } else if (op == 20 && r.Remaining() >= 22) { // SM_TELEPORT_LOC
    uint8_t portAnim = r.ReadU8();
    uint32_t mapId = r.ReadU32();
    uint32_t instId = r.ReadU32();
    float x = r.ReadF32(), y = r.ReadF32(), z = r.ReadF32();
    uint8_t heading = r.ReadU8();
    g_selectedWorldId = mapId;
    char msg[192];
    std::snprintf(
      msg, sizeof(msg),
      "{\"type\":\"SM_TELEPORT_LOC\",\"portAnimation\":%u,\"worldId\":%u,\"instanceId\":%u,\"x\":%.3f,\"y\":%.3f,\"z\":%.3f,\"heading\":%u}",
      portAnim, mapId, instId, x, y, z, heading
    );
    g_lastEventJson = msg;
  } else if (op == 203 && r.Remaining() >= 17) { // SM_POSITION
    uint32_t objId = r.ReadU32();
    float x = r.ReadF32(), y = r.ReadF32(), z = r.ReadF32();
    uint8_t heading = r.ReadU8();
    auto it = g_worldEntities.find(objId);
    if (it != g_worldEntities.end()) {
      it->second.x = x; it->second.y = y; it->second.z = z;
      it->second.destX = x; it->second.destY = y; it->second.destZ = z;
      it->second.vx = 0.0f; it->second.vy = 0.0f; it->second.vz = 0.0f;
      it->second.heading = heading;
      it->second.moveTypeMask = 0;
      it->second.stateFlags = 0;
      it->second.timestampMs = GetNetTimeMs();
      SyncWorldSnapshotForEntity(it->second, false);
    }
    char msg[160];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_POSITION\",\"objectId\":%u,\"x\":%.3f,\"y\":%.3f,\"z\":%.3f,\"heading\":%u}", objId, x, y, z, heading);
    g_lastEventJson = msg;
  } else if (op == 194 && r.Remaining() >= 21) { // SM_FORCED_MOVE
    uint32_t casterId = r.ReadU32();
    uint32_t targetId = r.ReadU32();
    r.Skip(1);
    float x = r.ReadF32(), y = r.ReadF32(), z = r.ReadF32();
    auto it = g_worldEntities.find(targetId);
    if (it != g_worldEntities.end()) {
      it->second.x = x; it->second.y = y; it->second.z = z;
      it->second.destX = x; it->second.destY = y; it->second.destZ = z;
      it->second.vx = 0.0f; it->second.vy = 0.0f; it->second.vz = 0.0f;
      it->second.moveTypeMask = 0;
      it->second.stateFlags = 0;
      it->second.timestampMs = GetNetTimeMs();
      SyncWorldSnapshotForEntity(it->second, false);
    }
    char msg[160];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_FORCED_MOVE\",\"casterId\":%u,\"objectId\":%u,\"x\":%.3f,\"y\":%.3f,\"z\":%.3f}", casterId, targetId, x, y, z);
    g_lastEventJson = msg;
  } else if (op == 41 && r.Remaining() >= 14) { // SM_TARGET_SELECTED
    uint32_t targetId = r.ReadU32();
    uint16_t level = r.ReadU16();
    uint32_t maxHp = r.ReadU32();
    uint32_t hp = r.ReadU32();
    char msg[128];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_TARGET_SELECTED\",\"objectId\":%u,\"level\":%u,\"maxHp\":%u,\"hp\":%u}", targetId, level, maxHp, hp);
    g_lastEventJson = msg;
  } else if (op == 80 && r.Remaining() >= 8) { // SM_TARGET_UPDATE
    uint32_t playerId = r.ReadU32();
    uint32_t targetId = r.ReadU32();
    char msg[96];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_TARGET_UPDATE\",\"playerObjectId\":%u,\"targetObjectId\":%u}", playerId, targetId);
    g_lastEventJson = msg;
  } else if (op == 25 && r.Remaining() >= 11) { // SM_SYSTEM_MESSAGE
    uint8_t chatType = r.ReadU8();
    r.Skip(1);
    uint32_t senderObj = r.ReadU32();
    uint32_t msgId = r.ReadU32();
    uint8_t paramCount = r.ReadU8();
    std::string out = "{\"type\":\"SM_SYSTEM_MESSAGE\",\"chatType\":" + std::to_string(chatType) +
      ",\"senderObjectId\":" + std::to_string(senderObj) +
      ",\"msgId\":" + std::to_string(msgId) + ",\"params\":[";
    for (uint8_t pi = 0; pi < paramCount && r.Remaining() > 0; ++pi) {
      if (pi) out.push_back(',');
      if (r.Remaining() >= 8 && r.PeekU16() == 0x24u) {
        r.Skip(2);
        uint32_t descId = r.ReadU32();
        r.Skip(2);
        out += "{\"descId\":" + std::to_string(descId) + "}";
      } else {
        std::string pStr = r.ReadWStr();
        AppendJsonStr(out, pStr);
      }
    }
    out += "]}";
    g_lastEventJson = std::move(out);
  } else if (op == 55 && r.Remaining() >= 18) { // SM_MOVE (Classic 5.0 full MovementMask + dead-reckoning)
    uint32_t objId = r.ReadU32();
    float x = r.ReadF32(), y = r.ReadF32(), z = r.ReadF32();
    uint8_t heading = r.ReadU8();
    uint8_t mask = r.ReadU8();
    float destX = x, destY = y, destZ = z;
    float vx = 0.0f, vy = 0.0f, vz = 0.0f;
    uint8_t glideFlag = 0;
    uint8_t stateFlags = (mask != 0) ? 0x01u : 0x00u;

    if ((mask & 0xC0u) == 0xC0u && r.Remaining() >= 12) {
      float f0 = r.ReadF32(), f1 = r.ReadF32(), f2 = r.ReadF32();
      if ((mask & 0x20u) == 0) {
        vx = f0; vy = f1; vz = f2;
        destX = x + f0; destY = y + f1; destZ = z + f2;
        stateFlags |= 0x08u;
      } else {
        destX = f0; destY = f1; destZ = f2;
        float dx = destX - x, dy = destY - y, dz = destZ - z;
        float dist = std::sqrt(dx * dx + dy * dy + dz * dz);
        if (dist > 0.001f) {
          constexpr float kDefaultMoveSpeed = 6.0f;
          vx = (dx / dist) * kDefaultMoveSpeed;
          vy = (dy / dist) * kDefaultMoveSpeed;
          vz = (dz / dist) * kDefaultMoveSpeed;
        }
        stateFlags |= 0x04u;
      }
    }
    if ((mask & 0x04u) != 0 && r.Remaining() >= 1) { // GLIDE
      glideFlag = r.ReadU8();
      if (glideFlag == 4 && r.Remaining() >= 1) r.Skip(1); // GEYSER locationId
      stateFlags |= 0x02u;
    }
    if ((mask & 0x08u) != 0) stateFlags |= 0x20u; // FALL
    if ((mask & 0x10u) != 0 && r.Remaining() >= 20) { // VEHICLE
      r.Skip(8);
      vx = r.ReadF32(); vy = r.ReadF32(); vz = r.ReadF32();
      stateFlags |= 0x10u;
    }
    if ((mask & 0xC4u) == 0xC4u && r.Remaining() >= 13) { // STARTMOVE_NEW trailing vector
      float nx = r.ReadF32(), ny = r.ReadF32(), nz = r.ReadF32();
      r.Skip(1);
      if ((mask & 0x20u) != 0) {
        destX = nx; destY = ny; destZ = nz;
        stateFlags |= 0x04u;
      } else {
        vx = nx; vy = ny; vz = nz;
        destX = x + nx; destY = y + ny; destZ = z + nz;
        stateFlags |= 0x08u;
      }
    }

    auto it = g_worldEntities.find(objId);
    if (it != g_worldEntities.end()) {
      auto& ent = it->second;
      ent.x = x;
      ent.y = y;
      ent.z = z;
      ent.destX = destX;
      ent.destY = destY;
      ent.destZ = destZ;
      ent.vx = vx;
      ent.vy = vy;
      ent.vz = vz;
      ent.heading = heading;
      ent.moveTypeMask = mask;
      ent.glideFlag = glideFlag;
      ent.stateFlags = stateFlags;
      ent.timestampMs = GetNetTimeMs();
      SyncWorldSnapshotForEntity(ent, false);
    }
    char msg[320];
    std::snprintf(
      msg, sizeof(msg),
      "{\"type\":\"SM_MOVE\",\"objectId\":%u,\"x\":%.3f,\"y\":%.3f,\"z\":%.3f,\"destX\":%.3f,\"destY\":%.3f,\"destZ\":%.3f,\"vx\":%.3f,\"vy\":%.3f,\"vz\":%.3f,\"heading\":%u,\"mask\":%u,\"glideFlag\":%u,\"isMoving\":%s}",
      objId, x, y, z, destX, destY, destZ, vx, vy, vz, heading, mask, glideFlag, (mask != 0) ? "true" : "false"
    );
    g_lastEventJson = msg;
  } else if (op == 22) { // SM_DELETE
    uint32_t objId = r.ReadU32();
    RemoveWorldSnapshotByObjId(objId);
    char msg[96];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_DELETE\",\"objectId\":%u}", objId);
    g_lastEventJson = msg;
  } else if (op == 39 && r.Remaining() >= 12) { // SM_TIME_CHECK (0x0027 / wire 0x003F)
    uint32_t serverUpTime = r.ReadU32();
    uint32_t nanoTime = r.ReadU32();
    uint32_t unixTime = r.ReadU32();
    uint32_t flag = (r.Remaining() >= 4) ? r.ReadU32() : 2u;
    char msg[192];
    std::snprintf(
      msg, sizeof(msg),
      "{\"type\":\"SM_TIME_CHECK\",\"serverUpTime\":%u,\"nanoTime\":%u,\"time\":%u,\"flag\":%u}",
      serverUpTime, nanoTime, unixTime, flag
    );
    g_lastEventJson = msg;
  } else if (op == 141) { // SM_PONG (0x008D / wire 0x0185)
    g_lastEventJson = "{\"type\":\"SM_PONG\"}";
  } else if (op == 38 && r.Remaining() >= 4) { // SM_GAME_TIME (0x0026 / wire 0x003E)
    uint32_t gameTime = r.ReadU32();
    char msg[96];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_GAME_TIME\",\"gameTime\":%u}", gameTime);
    g_lastEventJson = msg;
  } else if (op == 30 && r.Remaining() >= 3) { // SM_UI_SETTINGS (0x001E / wire 0x0036)
    uint8_t settingsType = r.ReadU8();
    uint16_t allocSize = r.ReadU16();
    size_t payloadBytes = r.Remaining();
    std::string b64 = (payloadBytes > 0) ? EncodeBase64Bytes(r.ptr + r.pos, payloadBytes) : "";
    std::string out = "{\"type\":\"SM_UI_SETTINGS\",\"settingsType\":" + std::to_string(settingsType) +
      ",\"allocSize\":" + std::to_string(allocSize) +
      ",\"byteLength\":" + std::to_string(payloadBytes) +
      ",\"dataB64\":";
    AppendJsonStr(out, b64);
    out.push_back('}');
    g_lastEventJson = std::move(out);
  } else if (op == 183 && r.Remaining() >= 9) { // SM_CUSTOM_SETTINGS (0x00B7 / wire 0x01AF)
    uint32_t objId = r.ReadU32();
    uint8_t unk = r.ReadU8();
    uint16_t display = r.ReadU16();
    uint16_t deny = r.ReadU16();
    auto it = g_worldEntities.find(objId);
    if (it != g_worldEntities.end()) {
      it->second.customDisplay = display;
      it->second.customDeny = deny;
      ++g_worldSpawnSeq;
    }
    char msg[160];
    std::snprintf(
      msg, sizeof(msg),
      "{\"type\":\"SM_CUSTOM_SETTINGS\",\"objectId\":%u,\"unk\":%u,\"display\":%u,\"deny\":%u}",
      objId, unk, display, deny
    );
    g_lastEventJson = msg;
  } else if (op == 24) { // SM_MESSAGE
    uint8_t chatType = r.ReadU8();
    r.Skip(1); // senderRace
    uint32_t senderObj = r.ReadU32();
    std::string senderName = r.ReadWStr();
    std::string message = r.ReadWStr();
    std::string out = "{\"type\":\"SM_MESSAGE\",\"chatType\":" + std::to_string(chatType) +
      ",\"senderObjectId\":" + std::to_string(senderObj) + ",\"senderName\":";
    AppendJsonStr(out, senderName);
    out += ",\"message\":";
    AppendJsonStr(out, message);
    out.push_back('}');
    g_lastEventJson = std::move(out);
  } else if (op == 0x11B && r.Remaining() >= 10) { // S_QUNA_BALANCE (quna_fix.h parity, no STS 6600)
    const uint16_t code = r.ReadU16();
    const uint64_t balance = r.ReadU64();
    const std::string balStr = std::to_string(balance);
    std::string out = "{\"type\":\"SM_QUNA_BALANCE\",\"code\":" + std::to_string(code) +
      ",\"balance\":\"";
    out += balStr;
    out += "\",\"paidQuna\":\"";
    out += balStr;
    out += "\",\"freeQuna\":\"0\"}";
    g_lastEventJson = std::move(out);
  } else {
    return false;
  }
  return true;
}
} // namespace net_detail

void NetGameReset() {
  g_gameKeyReady = false;
  g_inGame = false;
  g_selectedWorldId = 0;
  std::memset(g_gameServerKey, 0, sizeof(g_gameServerKey));
  std::memset(g_gameClientKey, 0, sizeof(g_gameClientKey));
  g_lastRxPlain.clear();
  g_worldEntities.clear();
  g_worldSnapshots.clear();
  g_worldSnapshotSeq = 0;
  g_worldSpawnSeq = 0;
  g_worldIdGen.Reset();
  g_worldEntitiesLazyJson = "[]";
}

const uint8_t* NetGetLastRxPlainPtr() {
  return g_lastRxPlain.empty() ? nullptr : g_lastRxPlain.data();
}

uint32_t NetGetLastRxPlainSize() {
  return static_cast<uint32_t>(g_lastRxPlain.size());
}

bool NetGameDecryptServerPacket(const uint8_t* bodyData, size_t bodyLen) {
  if (!bodyData || bodyLen < 5) return false;
  std::vector<uint8_t> plain(bodyData, bodyData + bodyLen);

  if (g_gameKeyReady) {
    uint8_t prev = plain[0];
    plain[0] ^= g_gameServerKey[0];
    for (size_t i = 1; i < plain.size(); ++i) {
      uint8_t curr = plain[i];
      plain[i] = static_cast<uint8_t>(curr ^ STATIC_GAME_KEY[i & 63] ^ g_gameServerKey[i & 7] ^ prev);
      prev = curr;
    }
    if (!ValidateGameServerHeader(plain.data(), plain.size())) {
      GetWebCrySystem()->GetWebLog()->LogError("CryNet Game packet validation failed (len=%u)", (unsigned)plain.size());
      return false;
    }
    IncrementGameKey(g_gameServerKey, plain.size());
  } else {
    if (!ValidateGameServerHeader(plain.data(), plain.size())) {
      GetWebCrySystem()->GetWebLog()->LogError("CryNet Game unencrypted header invalid (len=%u)", (unsigned)plain.size());
      return false;
    }
  }

  g_lastRxPlain = plain;
  ByteReader r{plain.data(), plain.size(), 0};
  const uint16_t wireOp = r.ReadU16();
  r.Skip(3); // static code (0x65) + flipped op
  const uint16_t op = DecodeServerOp(wireOp);

  if (op == 71) { // SM_KEY (0x47)
    const uint32_t encKey = r.ReadU32();
    const uint32_t baseKey = (encKey - 0x3FF2CC87u) ^ 0xCD92E451u;
    const uint8_t suffix[4] = {0xa1, 0x6c, 0x54, 0x87};
    for (int i = 0; i < 4; ++i) {
      uint8_t b = static_cast<uint8_t>((baseKey >> (i * 8)) & 0xFFu);
      g_gameServerKey[i] = b;
      g_gameClientKey[i] = b;
      g_gameServerKey[4 + i] = suffix[i];
      g_gameClientKey[4 + i] = suffix[i];
    }
    g_gameKeyReady = true;
    char msg[96];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_KEY\",\"baseKey\":%u}", baseKey);
    g_lastEventJson = msg;
    g_statusSummary = "GAME_KEY_READY";
    GetWebCrySystem()->GetWebLog()->Log("CryNet Game SM_KEY ready (baseKey=0x%08X)", baseKey);
    return true;
  }

  if (!HandleGameAuthWorldPacket(op, r) &&
      !HandleGameCombatMotionPacket(op, r) &&
      !HandleGameItemsQuestsPacket(op, r) &&
      !HandleGameSocialEndgamePacket(op, r)) {
    char msg[96];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_PACKET\",\"opcode\":%u,\"bytes\":%u}", op, (unsigned)r.Remaining());
    g_lastEventJson = msg;
  }
  return true;
}

} // namespace aion_wasm
