// engine/src/net/AionNetGameSocial.cpp
// GameServer (:7777) Social, Cutscene, Group/Alliance, Legion, Friends, Mail, Broker & Abyss Siege RX handlers.
#include "AionNetInternal.h"
#include "WebSystemPal.h"
#include <algorithm>
#include <cstdio>
#include <cstring>

namespace aion_wasm {
namespace net_detail {

bool HandleGameSocialEndgamePacket(uint16_t op, ByteReader& r) {
  if (op == 230 && r.Remaining() >= 4) { // SM_CHAT_INIT (0x00E6)
    const uint32_t tokLen = std::min<uint32_t>(256u, r.ReadU32());
    std::vector<uint8_t> tok(tokLen);
    for (uint32_t i = 0; i < tokLen && r.Remaining() >= 1; ++i) tok[i] = r.ReadU8();
    const std::string b64 = EncodeBase64Bytes(tok.data(), tok.size());
    std::string out = "{\"type\":\"SM_CHAT_INIT\",\"tokenLength\":" + std::to_string(tok.size()) + ",\"tokenBase64\":";
    AppendJsonStr(out, b64);
    out.push_back('}');
    g_lastEventJson = std::move(out);
  } else if (op == 104 && r.Remaining() >= 14) { // SM_PLAY_MOVIE (0x0068 / wire 0x01F8)
    const uint8_t isMovie = r.ReadU8();
    const uint32_t targetObjId = r.ReadU32();
    const uint32_t questId = r.ReadU32();
    const uint32_t cutsceneId = r.ReadU32();
    (void)r.ReadU8(); // unk
    const uint8_t cannotSkip = r.Remaining() >= 1 ? r.ReadU8() : 0u;
    char buf[224];
    std::snprintf(
      buf, sizeof(buf),
      "{\"type\":\"SM_PLAY_MOVIE\",\"isMovie\":%s,\"objectId\":%u,\"questId\":%u,\"cutsceneId\":%u,\"canSkip\":%s}",
      isMovie != 0 ? "true" : "false", targetObjId, questId, cutsceneId, cannotSkip == 0 ? "true" : "false"
    );
    g_lastEventJson = buf;
  } else if (op == 52 && r.Remaining() >= 6) { // SM_QUESTION_WINDOW (0x0034 / wire 0x002C)
    const uint32_t code = r.ReadU32();
    std::string params[3];
    for (int i = 0; i < 3; ++i) params[i] = r.ReadWStr();
    if (r.Remaining() >= 4) r.Skip(4);
    const uint8_t rangeCheck = r.Remaining() >= 1 ? r.ReadU8() : 0u;
    const uint32_t senderId = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    const uint32_t rangeOrCd = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    std::string out = "{\"type\":\"SM_QUESTION_WINDOW\",\"code\":" + std::to_string(code) +
      ",\"senderId\":" + std::to_string(senderId) +
      ",\"rangeOrCooldownSec\":" + std::to_string(rangeOrCd) +
      ",\"rangeCheck\":" + std::string(rangeCheck ? "true" : "false") + ",\"params\":[";
    for (int i = 0; i < 3; ++i) {
      if (i > 0) out.push_back(',');
      AppendJsonStr(out, params[i]);
    }
    out += "]}";
    g_lastEventJson = std::move(out);
  } else if (op == 53 && r.Remaining() >= 8) { // SM_CLOSE_QUESTION_WINDOW (0x0035)
    (void)r.ReadU32();
    const uint32_t msgId = r.ReadU32();
    std::string out = "{\"type\":\"SM_CLOSE_QUESTION_WINDOW\",\"msgId\":" + std::to_string(msgId) + ",\"params\":[";
    for (int i = 0; i < 3; ++i) {
      if (i > 0) out.push_back(',');
      AppendJsonStr(out, r.ReadWStr());
    }
    out += "]}";
    g_lastEventJson = std::move(out);
  } else if (op == 89 && r.Remaining() >= 50) { // SM_GROUP_INFO (0x0059)
    const uint32_t groupId = r.ReadU32();
    const uint32_t leaderId = r.ReadU32();
    const uint32_t lootRule = r.ReadU32();
    const uint32_t misc = r.ReadU32();
    const uint32_t common = r.ReadU32();
    const uint32_t superior = r.ReadU32();
    const uint32_t heroic = r.ReadU32();
    const uint32_t fabled = r.ReadU32();
    const uint32_t eternal = r.ReadU32();
    const uint32_t mythic = r.ReadU32();
    const uint32_t divinity = r.ReadU32();
    r.Skip(5); // 0x02(D) + 0x00(C)
    const uint32_t teamType = r.ReadU32();
    const uint32_t subType = r.ReadU32();
    const std::string gName = r.ReadWStr();
    char hdr[320];
    std::snprintf(
      hdr, sizeof(hdr),
      "{\"type\":\"SM_GROUP_INFO\",\"groupId\":%u,\"leaderId\":%u,\"lootRule\":%u,\"misc\":%u,\"teamType\":%u,\"subType\":%u,\"thresholds\":[%u,%u,%u,%u,%u,%u,%u],\"name\":",
      groupId, leaderId, lootRule, misc, teamType, subType, common, superior, heroic, fabled, eternal, mythic, divinity
    );
    std::string out = hdr;
    AppendJsonStr(out, gName);
    out.push_back('}');
    g_lastEventJson = std::move(out);
  } else if ((op == 90 || op == 246) && r.Remaining() >= 67) { // SM_GROUP_MEMBER_INFO (0x5A) / SM_ALLIANCE_MEMBER_INFO (0xF6)
    const uint32_t teamId = r.ReadU32();
    const uint32_t objId = r.ReadU32();
    const uint32_t maxHp = r.ReadU32(), hp = r.ReadU32();
    const uint32_t maxMp = r.ReadU32(), mp = r.ReadU32();
    const uint32_t maxFp = r.ReadU32(), fp = r.ReadU32();
    r.Skip(4);
    const uint32_t mapId = r.ReadU32();
    const uint32_t instId = r.ReadU32();
    const float mx = r.ReadF32(), my = r.ReadF32(), mz = r.ReadF32();
    const uint8_t clsId = r.ReadU8();
    const uint8_t gender = r.ReadU8();
    const uint8_t level = r.ReadU8();
    const uint8_t ev = r.ReadU8();
    r.Skip(1); // unk 0x01
    const uint8_t flyState = r.ReadU8();
    const uint8_t mentorOrZero = r.ReadU8();
    if (r.Remaining() >= 9) r.Skip(9);
    std::string mName;
    if ((ev == 5u || ev == 7u || ev == 13u) && r.Remaining() >= 2) {
      mName = r.ReadWStr();
    }
    char hdr[384];
    std::snprintf(
      hdr, sizeof(hdr),
      "{\"type\":\"%s\",\"groupId\":%u,\"objectId\":%u,\"hp\":%u,\"maxHp\":%u,\"mp\":%u,\"maxMp\":%u,\"fp\":%u,\"maxFp\":%u,\"mapId\":%u,\"instanceId\":%u,\"x\":%.3f,\"y\":%.3f,\"z\":%.3f,\"classId\":%u,\"gender\":%u,\"level\":%u,\"eventId\":%u,\"flyState\":%u,\"mentor\":%u,\"name\":",
      op == 90 ? "SM_GROUP_MEMBER_INFO" : "SM_ALLIANCE_MEMBER_INFO",
      teamId, objId, hp, maxHp, mp, maxMp, fp, maxFp, mapId, instId, mx, my, mz, clsId, gender, level, ev, flyState, mentorOrZero
    );
    std::string out = hdr;
    AppendJsonStr(out, mName);
    out.push_back('}');
    g_lastEventJson = std::move(out);
  } else if (op == 247) { // SM_LEAVE_GROUP_MEMBER (0xF7)
    g_lastEventJson = "{\"type\":\"SM_LEAVE_GROUP_MEMBER\"}";
  } else if (op == 245 && r.Remaining() >= 70) { // SM_ALLIANCE_INFO (0xF5)
    const uint16_t grpCount = r.ReadU16();
    const uint32_t groupId = r.ReadU32();
    const uint32_t leaderId = r.ReadU32();
    uint32_t vice[4] = {0, 0, 0, 0};
    for (int i = 0; i < 4; ++i) vice[i] = r.ReadU32();
    const uint32_t lootRule = r.ReadU32();
    const uint32_t misc = r.ReadU32();
    r.Skip(28 + 5); // 7 thresholds + 0x02(D) + 0x00(C)
    const uint32_t teamType = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    const uint32_t subType = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    char buf[320];
    std::snprintf(
      buf, sizeof(buf),
      "{\"type\":\"SM_ALLIANCE_INFO\",\"groupCount\":%u,\"allianceId\":%u,\"leaderId\":%u,\"viceCaptains\":[%u,%u,%u,%u],\"lootRule\":%u,\"misc\":%u,\"teamType\":%u,\"subType\":%u}",
      grpCount, groupId, leaderId, vice[0], vice[1], vice[2], vice[3], lootRule, misc, teamType, subType
    );
    g_lastEventJson = buf;
  } else if (op == 109 && r.Remaining() >= 20) { // SM_LEGION_INFO (0x006D)
    const std::string name = r.ReadWStr();
    const uint8_t lvl = r.ReadU8();
    const uint32_t rankPos = r.ReadU32();
    const uint16_t permDep = r.ReadU16();
    const uint16_t permCent = r.ReadU16();
    const uint16_t permLeg = r.ReadU16();
    const uint16_t permVol = r.ReadU16();
    const uint32_t contrib = r.ReadU32();
    r.Skip(12); // 3xD
    std::string anns = "[";
    for (int i = 0; i < 7 && r.Remaining() >= 2; ++i) {
      std::string msg = r.ReadWStr();
      if (msg.empty()) break;
      uint32_t ts = r.Remaining() >= 4 ? r.ReadU32() : 0u;
      if (anns.size() > 1) anns.push_back(',');
      anns += "{\"message\":";
      AppendJsonStr(anns, msg);
      anns += ",\"time\":" + std::to_string(ts) + "}";
    }
    anns.push_back(']');
    const std::string joinIntro = r.Remaining() >= 2 ? r.ReadWStr() : "";
    const uint8_t joinType = r.Remaining() >= 1 ? r.ReadU8() : 0u;
    const uint16_t joinMinLvl = r.Remaining() >= 2 ? r.ReadU16() : 1u;
    const uint32_t campAct = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    const uint32_t legAct = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    const uint32_t growthLvl = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    const uint32_t growthExp = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    if (r.Remaining() >= 4) r.Skip(4);
    const uint32_t essence = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    if (r.Remaining() >= 4) r.Skip(4);
    const uint32_t essencePiece = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    std::string out = "{\"type\":\"SM_LEGION_INFO\",\"name\":";
    AppendJsonStr(out, name);
    char nums[384];
    std::snprintf(
      nums, sizeof(nums),
      ",\"level\":%u,\"rankPos\":%u,\"permissions\":[%u,%u,%u,%u],\"contributionPoints\":%u,\"joinType\":%u,\"joinMinLevel\":%u,\"campaignActivity\":%u,\"legionActivity\":%u,\"growthLevel\":%u,\"growthExp\":%u,\"essence\":%u,\"essencePiece\":%u,\"joinIntro\":",
      lvl, rankPos, permDep, permCent, permLeg, permVol, contrib, joinType, joinMinLvl, campAct, legAct, growthLvl, growthExp, essence, essencePiece
    );
    out += nums;
    AppendJsonStr(out, joinIntro);
    out += ",\"announcements\":" + anns + "}";
    g_lastEventJson = std::move(out);
  } else if (op == 156 && r.Remaining() >= 3) { // SM_LEGION_MEMBERLIST (0x009C)
    const uint8_t isFirst = r.ReadU8();
    const int16_t rawCnt = static_cast<int16_t>(r.ReadU16());
    const bool isLast = rawCnt < 0;
    const uint16_t cnt = DecodeNegCount16(static_cast<uint16_t>(rawCnt));
    std::string mems = "[";
    for (uint16_t i = 0; i < cnt && r.Remaining() >= 16; ++i) {
      const uint32_t objId = r.ReadU32();
      const std::string name = r.ReadWStr();
      const uint8_t clsId = r.ReadU8();
      const uint32_t lvl = r.ReadU32();
      const uint8_t rank = r.ReadU8();
      const uint32_t worldId = r.ReadU32();
      const uint8_t online = r.ReadU8();
      const std::string intro = r.ReadWStr();
      const std::string nick = r.ReadWStr();
      const uint32_t lastOn = r.Remaining() >= 4 ? r.ReadU32() : 0u;
      const uint32_t srvId = r.Remaining() >= 4 ? r.ReadU32() : 0u;
      const uint32_t ptsToday = r.Remaining() >= 4 ? r.ReadU32() : 0u;
      const uint32_t ptsTotal = r.Remaining() >= 4 ? r.ReadU32() : 0u;
      if (i > 0) mems.push_back(',');
      char mb[256];
      std::snprintf(
        mb, sizeof(mb),
        "{\"objectId\":%u,\"classId\":%u,\"level\":%u,\"rank\":%u,\"worldId\":%u,\"online\":%s,\"lastOnline\":%u,\"serverId\":%u,\"todayPoints\":%u,\"totalPoints\":%u,\"name\":",
        objId, clsId, lvl, rank, worldId, online ? "true" : "false", lastOn, srvId, ptsToday, ptsTotal
      );
      mems += mb;
      AppendJsonStr(mems, name);
      mems += ",\"selfIntro\":";
      AppendJsonStr(mems, intro);
      mems += ",\"nickname\":";
      AppendJsonStr(mems, nick);
      mems.push_back('}');
    }
    mems.push_back(']');
    g_lastEventJson = std::string("{\"type\":\"SM_LEGION_MEMBERLIST\",\"isFirst\":") +
      (isFirst ? "true" : "false") + ",\"isLast\":" + (isLast ? "true" : "false") + ",\"members\":" + mems + "}";
  } else if (op == 131 && r.Remaining() >= 3) { // SM_FRIEND_LIST (0x0083)
    const uint16_t cnt = DecodeNegCount16(r.ReadU16());
    r.Skip(1);
    std::string fl = "[";
    for (uint16_t i = 0; i < cnt && r.Remaining() >= 16; ++i) {
      const uint32_t objId = r.ReadU32();
      const std::string name = r.ReadWStr();
      const uint32_t lvl = r.ReadU32();
      const uint32_t clsId = r.ReadU32();
      const uint8_t online = r.ReadU8();
      const uint32_t mapId = r.ReadU32();
      const uint32_t lastOn = r.ReadU32();
      const std::string note = r.ReadWStr();
      const uint8_t status = r.Remaining() >= 1 ? r.ReadU8() : 0u;
      const std::string memo = r.Remaining() >= 2 ? r.ReadWStr() : "";
      if (i > 0) fl.push_back(',');
      char fb[192];
      std::snprintf(
        fb, sizeof(fb),
        "{\"objectId\":%u,\"level\":%u,\"classId\":%u,\"online\":%s,\"mapId\":%u,\"lastOnline\":%u,\"status\":%u,\"name\":",
        objId, lvl, clsId, online ? "true" : "false", mapId, lastOn, status
      );
      fl += fb;
      AppendJsonStr(fl, name);
      fl += ",\"note\":";
      AppendJsonStr(fl, note);
      fl += ",\"memo\":";
      AppendJsonStr(fl, memo);
      fl.push_back('}');
    }
    fl.push_back(']');
    g_lastEventJson = "{\"type\":\"SM_FRIEND_LIST\",\"friends\":" + fl + "}";
  } else if (op == 222 && r.Remaining() >= 2) { // SM_FRIEND_RESPONSE (0x00DE)
    const std::string tgt = r.ReadWStr();
    const uint8_t code = r.Remaining() >= 1 ? r.ReadU8() : 0u;
    std::string out = "{\"type\":\"SM_FRIEND_RESPONSE\",\"code\":" + std::to_string(code) + ",\"name\":";
    AppendJsonStr(out, tgt);
    out.push_back('}');
    g_lastEventJson = std::move(out);
  } else if (op == 225 && r.Remaining() >= 2) { // SM_FRIEND_NOTIFY (0x00E1)
    const std::string tgt = r.ReadWStr();
    const uint8_t code = r.Remaining() >= 1 ? r.ReadU8() : 0u;
    std::string out = "{\"type\":\"SM_FRIEND_NOTIFY\",\"code\":" + std::to_string(code) + ",\"name\":";
    AppendJsonStr(out, tgt);
    out.push_back('}');
    g_lastEventJson = std::move(out);
  } else if (op == 160 && r.Remaining() >= 2) { // SM_MAIL_SERVICE (0x00A0)
    const uint8_t sid = r.ReadU8();
    if (sid == 0 && r.Remaining() >= 8) {
      const uint16_t tot = r.ReadU16(), unrd = r.ReadU16(), exp = r.ReadU16(), bc = r.ReadU16();
      char buf[160];
      std::snprintf(buf, sizeof(buf), "{\"type\":\"SM_MAIL_SERVICE\",\"serviceId\":0,\"totalCount\":%u,\"unreadCount\":%u,\"expressCount\":%u,\"blackCloudCount\":%u}", tot, unrd, exp, bc);
      g_lastEventJson = buf;
    } else if (sid == 1 && r.Remaining() >= 1) {
      const uint8_t msgId = r.ReadU8();
      g_lastEventJson = "{\"type\":\"SM_MAIL_SERVICE\",\"serviceId\":1,\"mailMessage\":" + std::to_string(msgId) + "}";
    } else if (sid == 2 && r.Remaining() >= 7) {
      const uint32_t pObjId = r.ReadU32();
      (void)r.ReadU8();
      const uint16_t cnt = DecodeNegCount16(r.ReadU16());
      std::string ls = "[";
      for (uint16_t i = 0; i < cnt && r.Remaining() >= 24; ++i) {
        const uint32_t objId = r.ReadU32();
        const std::string sender = r.ReadWStr();
        const std::string title = r.ReadWStr();
        const uint8_t isRead = r.ReadU8();
        const uint32_t ts = r.ReadU32();
        const uint32_t attItemObjId = r.ReadU32();
        const uint64_t kinah = r.ReadU64();
        (void)r.ReadU64(); // 0
        const uint8_t lType = r.ReadU8();
        if (i > 0) ls.push_back(',');
        char lb[224];
        std::snprintf(
          lb, sizeof(lb),
          "{\"objectId\":%u,\"read\":%s,\"timestamp\":%u,\"attachedItemObjId\":%u,\"attachedKinah\":%llu,\"letterType\":%u,\"sender\":",
          objId, isRead ? "true" : "false", ts, attItemObjId, static_cast<unsigned long long>(kinah), lType
        );
        ls += lb;
        AppendJsonStr(ls, sender);
        ls += ",\"title\":";
        AppendJsonStr(ls, title);
        ls.push_back('}');
      }
      ls.push_back(']');
      g_lastEventJson = "{\"type\":\"SM_MAIL_SERVICE\",\"serviceId\":2,\"playerObjectId\":" + std::to_string(pObjId) + ",\"letters\":" + ls + "}";
    } else if (sid == 3 && r.Remaining() >= 20) {
      const uint32_t recip = r.ReadU32();
      (void)r.ReadU32();
      (void)r.ReadU32();
      const uint32_t letterId = r.ReadU32();
      (void)r.ReadU32();
      const std::string sender = r.ReadWStr();
      const std::string title = r.ReadWStr();
      const std::string body = r.ReadWStr();
      uint32_t itemObjId = 0, itemTplId = 0;
      uint64_t itemCnt = 1;
      if (r.Remaining() >= 16) {
        const uint32_t v0 = r.ReadU32(), v1 = r.ReadU32(), v2 = r.ReadU32(), v3 = r.ReadU32();
        if (v0 != 0 && v1 != 0 && v2 == 1 && v3 == 0 && r.Remaining() >= 4) {
          itemObjId = v0;
          itemTplId = v1;
          DecodedItemBlobInfo b;
          ParseItemInfoBlob(r, b);
          itemCnt = b.count;
        } else if (r.Remaining() >= 4) {
          r.Skip(4);
        }
      }
      const uint64_t kinah = r.Remaining() >= 8 ? r.ReadU64() : 0ull;
      if (r.Remaining() >= 13) r.Skip(13);
      const uint8_t lType = r.Remaining() >= 1 ? r.ReadU8() : 0u;
      std::string out = "{\"type\":\"SM_MAIL_SERVICE\",\"serviceId\":3,\"recipientId\":" + std::to_string(recip) +
        ",\"objectId\":" + std::to_string(letterId) +
        ",\"attachedItemObjId\":" + std::to_string(itemObjId) +
        ",\"attachedItemId\":" + std::to_string(itemTplId) +
        ",\"attachedItemCount\":" + std::to_string(itemCnt) +
        ",\"attachedKinah\":" + std::to_string(kinah) +
        ",\"letterType\":" + std::to_string(lType) + ",\"sender\":";
      AppendJsonStr(out, sender);
      out += ",\"title\":";
      AppendJsonStr(out, title);
      out += ",\"message\":";
      AppendJsonStr(out, body);
      out.push_back('}');
      g_lastEventJson = std::move(out);
    } else if (sid == 5 && r.Remaining() >= 6) {
      const uint32_t lid = r.ReadU32();
      const uint8_t attT = r.ReadU8();
      g_lastEventJson = "{\"type\":\"SM_MAIL_SERVICE\",\"serviceId\":5,\"letterId\":" + std::to_string(lid) + ",\"attachmentType\":" + std::to_string(attT) + "}";
    } else if (sid == 6 && r.Remaining() >= 10) {
      r.Skip(8);
      const uint16_t cnt = r.ReadU16();
      std::string ids = "[";
      for (uint16_t i = 0; i < cnt && r.Remaining() >= 4; ++i) {
        if (i > 0) ids.push_back(',');
        ids += std::to_string(r.ReadU32());
      }
      ids.push_back(']');
      g_lastEventJson = "{\"type\":\"SM_MAIL_SERVICE\",\"serviceId\":6,\"deletedIds\":" + ids + "}";
    } else {
      g_lastEventJson = "{\"type\":\"SM_MAIL_SERVICE\",\"serviceId\":" + std::to_string(sid) + "}";
    }
  } else if (op == 145 && r.Remaining() >= 1) { // SM_BROKER_SERVICE (0x0091)
    const uint8_t bType = r.ReadU8();
    if (bType == 0 && r.Remaining() >= 9) { // SEARCHED_ITEMS
      const uint32_t itemsCount = r.ReadU32();
      r.Skip(1);
      const uint16_t startPage = r.ReadU16();
      const uint16_t sentCount = r.ReadU16();
      std::string items = "[";
      for (uint16_t i = 0; i < sentCount && r.Remaining() >= 170; ++i) {
        const uint32_t objId = r.ReadU32();
        const uint32_t tplId = r.ReadU32();
        const uint64_t price = r.ReadU64();
        const uint64_t avgPrice = r.ReadU64();
        const uint64_t cnt = r.ReadU64();
        const uint8_t soulBound = r.ReadU8();
        const uint8_t ench = r.ReadU8();
        if (r.Remaining() >= 136) r.Skip(136); // remaining bytes of EnchantInfoBlobEntry (SIZE=138)
        const std::string seller = r.ReadWStr();
        const std::string creator = r.ReadWStr();
        if (r.Remaining() >= 8) r.Skip(8);
        const uint8_t splitAvail = r.Remaining() >= 1 ? r.ReadU8() : 0u;
        if (i > 0) items.push_back(',');
        char ib[256];
        std::snprintf(
          ib, sizeof(ib),
          "{\"objectId\":%u,\"itemId\":%u,\"price\":%llu,\"averagePrice\":%llu,\"count\":%llu,\"soulBound\":%s,\"enchantLevel\":%u,\"splittingAvailable\":%s,\"seller\":",
          objId, tplId, static_cast<unsigned long long>(price), static_cast<unsigned long long>(avgPrice),
          static_cast<unsigned long long>(cnt), soulBound ? "true" : "false", ench, splitAvail ? "true" : "false"
        );
        items += ib;
        AppendJsonStr(items, seller);
        items += ",\"creator\":";
        AppendJsonStr(items, creator);
        items.push_back('}');
      }
      items.push_back(']');
      g_lastEventJson = "{\"type\":\"SM_BROKER_SERVICE\",\"action\":\"SEARCHED_ITEMS\",\"itemsCount\":" +
        std::to_string(itemsCount) + ",\"startPage\":" + std::to_string(startPage) + ",\"items\":" + items + "}";
    } else if (bType == 1 && r.Remaining() >= 6) { // REGISTERED_ITEMS
      r.Skip(4);
      const uint16_t cnt = r.ReadU16();
      std::string items = "[";
      for (uint16_t i = 0; i < cnt && r.Remaining() >= 170; ++i) {
        const uint32_t objId = r.ReadU32();
        const uint32_t tplId = r.ReadU32();
        const uint64_t price = r.ReadU64();
        const uint64_t itemCnt = r.ReadU64();
        (void)r.ReadU64();
        const uint8_t daysLeft = r.ReadU8();
        if (r.Remaining() >= 138) r.Skip(138);
        const std::string creator = r.ReadWStr();
        if (r.Remaining() >= 8) r.Skip(8);
        const uint8_t splitAvail = r.Remaining() >= 1 ? r.ReadU8() : 0u;
        if (i > 0) items.push_back(',');
        char ib[224];
        std::snprintf(
          ib, sizeof(ib),
          "{\"objectId\":%u,\"itemId\":%u,\"price\":%llu,\"count\":%llu,\"daysLeft\":%u,\"splittingAvailable\":%s,\"creator\":",
          objId, tplId, static_cast<unsigned long long>(price), static_cast<unsigned long long>(itemCnt), daysLeft, splitAvail ? "true" : "false"
        );
        items += ib;
        AppendJsonStr(items, creator);
        items.push_back('}');
      }
      items.push_back(']');
      g_lastEventJson = "{\"type\":\"SM_BROKER_SERVICE\",\"action\":\"REGISTERED_ITEMS\",\"items\":" + items + "}";
    } else if (bType == 4 && r.Remaining() >= 5) { // CANCEL_REGISTERED_ITEM
      const uint8_t unk = r.ReadU8();
      const uint32_t itemId = r.ReadU32();
      g_lastEventJson = "{\"type\":\"SM_BROKER_SERVICE\",\"action\":\"CANCEL\",\"unk\":" + std::to_string(unk) + ",\"itemId\":" + std::to_string(itemId) + "}";
    } else {
      g_lastEventJson = "{\"type\":\"SM_BROKER_SERVICE\",\"packetType\":" + std::to_string(bType) + "}";
    }
  } else if (op == 208 && r.Remaining() >= 3) { // SM_SIEGE_LOCATION_INFO (0x00D0)
    const uint8_t infoType = r.ReadU8();
    const uint16_t cnt = r.ReadU16();
    std::string locs = "[";
    for (uint16_t i = 0; i < cnt && r.Remaining() >= 44; ++i) {
      const uint32_t locId = r.ReadU32();
      const uint32_t legionId = r.ReadU32();
      const uint8_t emblemId = r.ReadU8();
      const uint8_t emblemType = r.ReadU8();
      r.Skip(2);
      r.Skip(4); // argb
      const uint8_t race = r.ReadU8();
      const uint8_t state = r.ReadU8();
      const uint8_t canTp = r.ReadU8();
      const uint8_t nextState = r.ReadU8();
      r.Skip(8);
      const uint32_t ownerSrvId = r.ReadU32();
      const uint32_t protectSec = r.ReadU32();
      const uint32_t resetSec = r.ReadU32();
      const uint32_t occCount = r.ReadU32();
      if (i > 0) locs.push_back(',');
      char sb[256];
      std::snprintf(
        sb, sizeof(sb),
        "{\"locationId\":%u,\"legionId\":%u,\"emblemId\":%u,\"emblemType\":%u,\"race\":%u,\"state\":%u,\"canTeleport\":%s,\"nextState\":%u,\"serverId\":%u,\"protectSeconds\":%u,\"resetSeconds\":%u,\"occupiedCount\":%u}",
        locId, legionId, emblemId, emblemType, race, state, canTp ? "true" : "false", nextState, ownerSrvId, protectSec, resetSec, occCount
      );
      locs += sb;
    }
    locs.push_back(']');
    g_lastEventJson = "{\"type\":\"SM_SIEGE_LOCATION_INFO\",\"infoType\":" + std::to_string(infoType) + ",\"locations\":" + locs + "}";
  } else if (op == 209 && r.Remaining() >= 8) { // SM_SIEGE_LOCATION_STATE (0x00D1)
    const uint32_t locId = r.ReadU32();
    const uint32_t state = r.ReadU32();
    g_lastEventJson = "{\"type\":\"SM_SIEGE_LOCATION_STATE\",\"locationId\":" + std::to_string(locId) + ",\"state\":" + std::to_string(state) + "}";
  } else {
    return false;
  }
  return true;
}

} // namespace net_detail
} // namespace aion_wasm
