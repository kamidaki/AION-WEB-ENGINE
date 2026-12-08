// engine/src/data/ClientCatalogsAion.cpp
// Streaming binary XML 0x80 catalog indexers and O(1) JSON lookups (skills, quests, fly paths, zones, goodslists).
#include "ClientCatalogsInternal.h"
#include "AionXmlAion.h"
#include "WebSystemPal.h"
#include <cctype>
#include <cstdio>
#include <cstdlib>
#include <cstring>

namespace aion_wasm {
namespace catalog_detail {

std::unordered_map<uint32_t, CompactSkillEntry> g_skillsById;
std::unordered_map<std::string, uint32_t> g_skillIdByLowerName;
std::unordered_map<std::string, std::vector<CompactSkillLearnEntry>> g_skillLearnsByClass;
uint32_t g_totalSkillLearns = 0;
std::unordered_map<uint32_t, CompactQuestEntry> g_questsById;
std::unordered_map<uint32_t, CompactFlyPathEntry> g_flyPathsById;
std::unordered_map<uint32_t, CompactZoneMapEntry> g_zoneMapsById;
std::unordered_map<std::string, uint32_t> g_zoneIdByLowerName;
std::unordered_map<uint32_t, CompactGoodsListEntry> g_goodsListsById;
std::string g_catalogLookupTmp;
std::vector<uint8_t> g_catalogBlob;

std::string ToAsciiUpper(const std::string& s) {
  std::string out;
  out.reserve(s.size());
  for (unsigned char c : s) {
    out.push_back(static_cast<char>(std::toupper(c)));
  }
  return out;
}

std::string ToAsciiLower(const std::string& s) {
  std::string out;
  out.reserve(s.size());
  for (unsigned char c : s) {
    out.push_back(static_cast<char>(std::tolower(c)));
  }
  return out;
}

} // namespace catalog_detail

using namespace catalog_detail;

namespace {
static void FormatSkillJson(const CompactSkillEntry& s, std::string& out) {
  out = "{\"id\":" + std::to_string(s.id);
  out += ",\"name\":"; XmlAppendJsonEscaped(out, s.name);
  out += ",\"desc\":"; XmlAppendJsonEscaped(out, s.desc);
  out += ",\"descLong\":"; XmlAppendJsonEscaped(out, s.descLong);
  out += ",\"type\":"; XmlAppendJsonEscaped(out, s.type);
  out += ",\"subType\":"; XmlAppendJsonEscaped(out, s.subType);
  out += ",\"skillCategory\":"; XmlAppendJsonEscaped(out, s.skillCategory);
  out += ",\"activationAttribute\":"; XmlAppendJsonEscaped(out, s.activationAttr);
  out += ",\"iconName\":"; XmlAppendJsonEscaped(out, s.iconName);
  out += ",\"costParam\":"; XmlAppendJsonEscaped(out, s.costParam);
  out += ",\"costEnd\":" + std::to_string(s.costEnd);
  out += ",\"delayId\":" + std::to_string(s.delayId);
  out += ",\"delayTimeMs\":" + std::to_string(s.delayTimeMs);
  out += ",\"castingDelayMs\":" + std::to_string(s.castingDelayMs);
  out += ",\"chainCategory\":"; XmlAppendJsonEscaped(out, s.chainCategory);
  out += ",\"chainLevel\":" + std::to_string(s.chainLevel);
  out += ",\"chainTimeMs\":" + std::to_string(s.chainTimeMs);
  out += ",\"firstTarget\":"; XmlAppendJsonEscaped(out, s.firstTarget);
  out += ",\"firstTargetValidDistance\":" + std::to_string(s.firstTargetDist);
  out += ",\"targetRange\":"; XmlAppendJsonEscaped(out, s.targetRange);
  out += ",\"targetSlot\":"; XmlAppendJsonEscaped(out, s.targetSlot);
  out += ",\"motionName\":"; XmlAppendJsonEscaped(out, s.motionName);
  out += ",\"fireFx\":"; XmlAppendJsonEscaped(out, s.fireFx);
  out += ",\"hitFx\":"; XmlAppendJsonEscaped(out, s.hitFx);
  out.push_back('}');
}

static void FormatZoneMapJson(const CompactZoneMapEntry& z, std::string& out) {
  char buf[256];
  std::snprintf(
    buf, sizeof(buf),
    ",\"worldWidth\":%.2f,\"worldHeight\":%.2f,\"offsetX\":%.2f,\"offsetY\":%.2f,\"mapWidth\":%.2f,\"mapHeight\":%.2f",
    z.worldWidth, z.worldHeight, z.offsetX, z.offsetY, z.mapWidth, z.mapHeight
  );
  out = "{\"id\":" + std::to_string(z.id);
  out += ",\"name\":"; XmlAppendJsonEscaped(out, z.name);
  out += ",\"mapCategory\":"; XmlAppendJsonEscaped(out, z.mapCategory);
  out += buf;
  out.push_back('}');
}

} // namespace

void CatalogSystemReset() {
  g_skillsById.clear();
  g_skillIdByLowerName.clear();
  g_skillLearnsByClass.clear();
  g_totalSkillLearns = 0;
  g_questsById.clear();
  g_flyPathsById.clear();
  g_zoneMapsById.clear();
  g_zoneIdByLowerName.clear();
  g_goodsListsById.clear();
  g_catalogLookupTmp.clear();
  g_catalogBlob.clear();
}

uint32_t CatalogIndexSkillsFromPak(const char* virtualPath) {
  uint32_t count = 0;
  XmlStreamTopEntriesFromPak(
    virtualPath,
    [](const std::string& tag) { return XmlEqualsAsciiLower(tag, "skill_base_client"); },
    [&count](const std::string&, const std::vector<std::pair<std::string, std::string>>& fields, const BinXmlNode*) {
      CompactSkillEntry s;
      for (const auto& kv : fields) {
        if (kv.second.empty()) continue;
        if (XmlEqualsAsciiLower(kv.first, "id")) s.id = static_cast<uint32_t>(std::strtoul(kv.second.c_str(), nullptr, 10));
        else if (XmlEqualsAsciiLower(kv.first, "name")) s.name = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "desc")) s.desc = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "desc_long")) s.descLong = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "type")) s.type = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "sub_type")) s.subType = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "skill_category")) s.skillCategory = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "activation_attribute")) s.activationAttr = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "skillicon_name")) s.iconName = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "cost_parameter")) s.costParam = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "cost_end")) s.costEnd = static_cast<uint32_t>(std::strtoul(kv.second.c_str(), nullptr, 10));
        else if (XmlEqualsAsciiLower(kv.first, "delay_id")) s.delayId = static_cast<uint32_t>(std::strtoul(kv.second.c_str(), nullptr, 10));
        else if (XmlEqualsAsciiLower(kv.first, "delay_time")) s.delayTimeMs = static_cast<uint32_t>(std::strtoul(kv.second.c_str(), nullptr, 10));
        else if (XmlEqualsAsciiLower(kv.first, "casting_delay")) s.castingDelayMs = static_cast<uint32_t>(std::strtoul(kv.second.c_str(), nullptr, 10));
        else if (XmlEqualsAsciiLower(kv.first, "chain_category_name")) s.chainCategory = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "prechain_category_name") || XmlEqualsAsciiLower(kv.first, "pre_chain_category_name")) s.preChainCategory = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "chain_category_level")) s.chainLevel = static_cast<uint32_t>(std::strtoul(kv.second.c_str(), nullptr, 10));
        else if (XmlEqualsAsciiLower(kv.first, "chain_time")) s.chainTimeMs = static_cast<uint32_t>(std::strtoul(kv.second.c_str(), nullptr, 10));
        else if (XmlEqualsAsciiLower(kv.first, "first_target")) s.firstTarget = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "first_target_valid_distance")) s.firstTargetDist = static_cast<uint32_t>(std::strtoul(kv.second.c_str(), nullptr, 10));
        else if (XmlEqualsAsciiLower(kv.first, "target_range")) s.targetRange = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "target_slot")) s.targetSlot = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "motion_name")) s.motionName = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "fire_fx")) s.fireFx = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "hit_fx")) s.hitFx = kv.second;
      }
      if (s.id != 0) {
        if (!s.name.empty()) g_skillIdByLowerName[ToAsciiLower(s.name)] = s.id;
        g_skillsById[s.id] = std::move(s);
        ++count;
      }
    },
    false
  );
  return count;
}

uint32_t CatalogGetSkillCount() { return static_cast<uint32_t>(g_skillsById.size()); }

const char* CatalogLookupSkillJson(uint32_t skillId) {
  auto it = g_skillsById.find(skillId);
  if (it == g_skillsById.end()) return "";
  FormatSkillJson(it->second, g_catalogLookupTmp);
  return g_catalogLookupTmp.c_str();
}

const char* CatalogLookupSkillByNameJson(const char* skillName) {
  if (!skillName || !*skillName) return "";
  auto itName = g_skillIdByLowerName.find(ToAsciiLower(skillName));
  if (itName == g_skillIdByLowerName.end()) return "";
  return CatalogLookupSkillJson(itName->second);
}

uint32_t CatalogIndexSkillLearnsFromPak(const char* virtualPath) {
  uint32_t count = 0;
  XmlStreamTopEntriesFromPak(
    virtualPath,
    [](const std::string& tag) { return XmlEqualsAsciiLower(tag, "client_skill_learn"); },
    [&count](const std::string&, const std::vector<std::pair<std::string, std::string>>& fields, const BinXmlNode*) {
      CompactSkillLearnEntry e;
      for (const auto& kv : fields) {
        if (kv.second.empty()) continue;
        if (XmlEqualsAsciiLower(kv.first, "id")) e.id = static_cast<uint32_t>(std::strtoul(kv.second.c_str(), nullptr, 10));
        else if (XmlEqualsAsciiLower(kv.first, "race")) e.race = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "class")) e.className = ToAsciiUpper(kv.second);
        else if (XmlEqualsAsciiLower(kv.first, "pc_level")) e.pcLevel = static_cast<uint16_t>(std::atoi(kv.second.c_str()));
        else if (XmlEqualsAsciiLower(kv.first, "skill")) e.skillName = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "skill_level")) e.skillLevel = static_cast<uint16_t>(std::atoi(kv.second.c_str()));
        else if (XmlEqualsAsciiLower(kv.first, "learntype")) e.learnType = static_cast<uint8_t>(std::atoi(kv.second.c_str()));
        else if (XmlEqualsAsciiLower(kv.first, "autolearn")) e.autoLearn = (XmlEqualsAsciiLower(kv.second, "true") || kv.second == "1") ? 1 : 0;
        else if (XmlEqualsAsciiLower(kv.first, "ui_display")) e.uiDisplay = static_cast<uint8_t>(std::atoi(kv.second.c_str()));
        else if (XmlEqualsAsciiLower(kv.first, "stigma_display")) e.stigmaDisplay = static_cast<uint8_t>(std::atoi(kv.second.c_str()));
      }
      if (!e.className.empty() && !e.skillName.empty()) {
        g_skillLearnsByClass[e.className].push_back(std::move(e));
        ++g_totalSkillLearns;
        ++count;
      }
    },
    false
  );
  return count;
}

uint32_t CatalogGetSkillLearnCount() { return g_totalSkillLearns; }

const char* CatalogLookupSkillLearnsJson(const char* className) {
  if (!className || !*className) return "[]";
  auto it = g_skillLearnsByClass.find(ToAsciiUpper(className));
  if (it == g_skillLearnsByClass.end()) return "[]";
  std::string out = "[";
  for (size_t i = 0; i < it->second.size(); ++i) {
    if (i) out.push_back(',');
    const auto& e = it->second[i];
    out += "{\"id\":" + std::to_string(e.id) + ",\"pcLevel\":" + std::to_string(e.pcLevel) +
      ",\"skillLevel\":" + std::to_string(e.skillLevel) + ",\"learnType\":" + std::to_string(e.learnType) +
      ",\"autoLearn\":" + std::string(e.autoLearn ? "true" : "false") +
      ",\"uiDisplay\":" + std::to_string(e.uiDisplay) +
      ",\"stigmaDisplay\":" + std::to_string(e.stigmaDisplay) + ",\"race\":";
    XmlAppendJsonEscaped(out, e.race);
    out += ",\"skill\":";
    XmlAppendJsonEscaped(out, e.skillName);
    out.push_back('}');
  }
  out.push_back(']');
  g_catalogLookupTmp = std::move(out);
  return g_catalogLookupTmp.c_str();
}

uint32_t CatalogIndexQuestsFromPak(const char* virtualPath) {
  uint32_t count = 0;
  XmlStreamTopEntriesFromPak(
    virtualPath,
    [](const std::string& tag) { return XmlEqualsAsciiLower(tag, "quest"); },
    [&count](const std::string&, const std::vector<std::pair<std::string, std::string>>& fields, const BinXmlNode*) {
      CompactQuestEntry q;
      for (const auto& kv : fields) {
        if (kv.second.empty()) continue;
        if (XmlEqualsAsciiLower(kv.first, "id")) q.id = static_cast<uint32_t>(std::strtoul(kv.second.c_str(), nullptr, 10));
        else if (XmlEqualsAsciiLower(kv.first, "name")) q.name = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "desc")) q.desc = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "category1")) q.category1 = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "category2")) q.category2 = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "f_mission")) q.fMission = static_cast<uint8_t>(std::atoi(kv.second.c_str()));
        else if (XmlEqualsAsciiLower(kv.first, "minlevel_permitted")) q.minLevel = static_cast<uint16_t>(std::atoi(kv.second.c_str()));
        else if (XmlEqualsAsciiLower(kv.first, "maxlevel_permitted")) q.maxLevel = static_cast<uint16_t>(std::atoi(kv.second.c_str()));
        else if (XmlEqualsAsciiLower(kv.first, "client_level")) q.clientLevel = static_cast<uint16_t>(std::atoi(kv.second.c_str()));
        else if (XmlEqualsAsciiLower(kv.first, "max_repeat_count")) q.maxRepeat = static_cast<uint16_t>(std::atoi(kv.second.c_str()));
        else if (XmlEqualsAsciiLower(kv.first, "reward_exp1")) q.rewardExp1 = static_cast<uint32_t>(std::strtoul(kv.second.c_str(), nullptr, 10));
        else if (XmlEqualsAsciiLower(kv.first, "reward_gold1")) q.rewardGold1 = static_cast<uint32_t>(std::strtoul(kv.second.c_str(), nullptr, 10));
        else if (XmlEqualsAsciiLower(kv.first, "class_permitted")) q.classPermitted = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "race_permitted")) q.racePermitted = kv.second;
      }
      if (q.id != 0) {
        g_questsById[q.id] = std::move(q);
        ++count;
      }
    },
    false
  );
  return count;
}

uint32_t CatalogGetQuestCount() { return static_cast<uint32_t>(g_questsById.size()); }

const char* CatalogLookupQuestJson(uint32_t questId) {
  auto it = g_questsById.find(questId);
  if (it == g_questsById.end()) return "";
  const auto& q = it->second;
  std::string out = "{\"id\":" + std::to_string(q.id);
  out += ",\"name\":"; XmlAppendJsonEscaped(out, q.name);
  out += ",\"desc\":"; XmlAppendJsonEscaped(out, q.desc);
  out += ",\"category1\":"; XmlAppendJsonEscaped(out, q.category1);
  out += ",\"category2\":"; XmlAppendJsonEscaped(out, q.category2);
  out += ",\"fMission\":" + std::to_string(q.fMission);
  out += ",\"minLevel\":" + std::to_string(q.minLevel);
  out += ",\"maxLevel\":" + std::to_string(q.maxLevel);
  out += ",\"clientLevel\":" + std::to_string(q.clientLevel);
  out += ",\"maxRepeat\":" + std::to_string(q.maxRepeat);
  out += ",\"rewardExp1\":" + std::to_string(q.rewardExp1);
  out += ",\"rewardGold1\":" + std::to_string(q.rewardGold1);
  out += ",\"classPermitted\":"; XmlAppendJsonEscaped(out, q.classPermitted);
  out += ",\"racePermitted\":"; XmlAppendJsonEscaped(out, q.racePermitted);
  out.push_back('}');
  g_catalogLookupTmp = std::move(out);
  return g_catalogLookupTmp.c_str();
}

static void ParseFlyEndpoint(const BinXmlNode& node, FlyPathEndpoint& ep) {
  for (const auto& c : node.children) {
    if (XmlEqualsAsciiLower(c.tag, "x")) ep.x = static_cast<float>(std::atof(c.text.c_str()));
    else if (XmlEqualsAsciiLower(c.tag, "y")) ep.y = static_cast<float>(std::atof(c.text.c_str()));
    else if (XmlEqualsAsciiLower(c.tag, "z")) ep.z = static_cast<float>(std::atof(c.text.c_str()));
    else if (XmlEqualsAsciiLower(c.tag, "world")) ep.world = c.text;
  }
}

uint32_t CatalogIndexFlyPathsFromPak(const char* virtualPath) {
  uint32_t count = 0;
  XmlStreamTopEntriesFromPak(
    virtualPath,
    [](const std::string& tag) { return XmlEqualsAsciiLower(tag, "path_group"); },
    [&count](const std::string&, const std::vector<std::pair<std::string, std::string>>& fields, const BinXmlNode* node) {
      CompactFlyPathEntry fp;
      for (const auto& kv : fields) {
        if (XmlEqualsAsciiLower(kv.first, "group_id")) fp.groupId = static_cast<uint32_t>(std::strtoul(kv.second.c_str(), nullptr, 10));
        else if (XmlEqualsAsciiLower(kv.first, "fixed_camera")) fp.fixedCamera = (XmlEqualsAsciiLower(kv.second, "true") || kv.second == "1") ? 1 : 0;
      }
      if (node) {
        for (const auto& ch : node->children) {
          if (XmlEqualsAsciiLower(ch.tag, "path")) {
            for (const auto& pc : ch.children) {
              if (XmlEqualsAsciiLower(pc.tag, "id")) fp.pathId = static_cast<uint32_t>(std::strtoul(pc.text.c_str(), nullptr, 10));
              else if (XmlEqualsAsciiLower(pc.tag, "file")) fp.file = pc.text;
            }
          } else if (XmlEqualsAsciiLower(ch.tag, "start")) {
            ParseFlyEndpoint(ch, fp.start);
          } else if (XmlEqualsAsciiLower(ch.tag, "end")) {
            ParseFlyEndpoint(ch, fp.end);
          }
        }
      }
      if (fp.groupId != 0) {
        g_flyPathsById[fp.groupId] = std::move(fp);
        ++count;
      }
    },
    true
  );
  return count;
}

uint32_t CatalogGetFlyPathCount() { return static_cast<uint32_t>(g_flyPathsById.size()); }

const char* CatalogLookupFlyPathJson(uint32_t groupId) {
  auto it = g_flyPathsById.find(groupId);
  if (it == g_flyPathsById.end()) return "";
  const auto& f = it->second;
  char sb[128], eb[128];
  std::snprintf(sb, sizeof(sb), "\"x\":%.2f,\"y\":%.2f,\"z\":%.2f", f.start.x, f.start.y, f.start.z);
  std::snprintf(eb, sizeof(eb), "\"x\":%.2f,\"y\":%.2f,\"z\":%.2f", f.end.x, f.end.y, f.end.z);
  std::string out = "{\"groupId\":" + std::to_string(f.groupId) +
    ",\"fixedCamera\":" + std::string(f.fixedCamera ? "true" : "false") +
    ",\"pathId\":" + std::to_string(f.pathId) + ",\"file\":";
  XmlAppendJsonEscaped(out, f.file);
  out += ",\"start\":{" + std::string(sb) + ",\"world\":";
  XmlAppendJsonEscaped(out, f.start.world);
  out += "},\"end\":{" + std::string(eb) + ",\"world\":";
  XmlAppendJsonEscaped(out, f.end.world);
  out += "}}";
  g_catalogLookupTmp = std::move(out);
  return g_catalogLookupTmp.c_str();
}

uint32_t CatalogIndexZoneMapsFromPak(const char* virtualPath) {
  uint32_t count = 0;
  XmlStreamTopEntriesFromPak(
    virtualPath,
    [](const std::string& tag) { return XmlEqualsAsciiLower(tag, "zonemap"); },
    [&count](const std::string&, const std::vector<std::pair<std::string, std::string>>& fields, const BinXmlNode*) {
      CompactZoneMapEntry z;
      for (const auto& kv : fields) {
        if (kv.second.empty()) continue;
        if (XmlEqualsAsciiLower(kv.first, "id")) z.id = static_cast<uint32_t>(std::strtoul(kv.second.c_str(), nullptr, 10));
        else if (XmlEqualsAsciiLower(kv.first, "name")) z.name = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "world_width")) z.worldWidth = static_cast<float>(std::atof(kv.second.c_str()));
        else if (XmlEqualsAsciiLower(kv.first, "world_height")) z.worldHeight = static_cast<float>(std::atof(kv.second.c_str()));
        else if (XmlEqualsAsciiLower(kv.first, "map_category")) z.mapCategory = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "offset_x")) z.offsetX = static_cast<float>(std::atof(kv.second.c_str()));
        else if (XmlEqualsAsciiLower(kv.first, "offset_y")) z.offsetY = static_cast<float>(std::atof(kv.second.c_str()));
        else if (XmlEqualsAsciiLower(kv.first, "map_width")) z.mapWidth = static_cast<float>(std::atof(kv.second.c_str()));
        else if (XmlEqualsAsciiLower(kv.first, "map_height")) z.mapHeight = static_cast<float>(std::atof(kv.second.c_str()));
      }
      if (z.id != 0) {
        if (!z.name.empty()) g_zoneIdByLowerName[ToAsciiLower(z.name)] = z.id;
        g_zoneMapsById[z.id] = std::move(z);
        ++count;
      }
    },
    false
  );
  return count;
}

uint32_t CatalogGetZoneMapCount() { return static_cast<uint32_t>(g_zoneMapsById.size()); }

const char* CatalogLookupZoneMapJson(uint32_t worldId) {
  auto it = g_zoneMapsById.find(worldId);
  if (it == g_zoneMapsById.end()) return "";
  FormatZoneMapJson(it->second, g_catalogLookupTmp);
  return g_catalogLookupTmp.c_str();
}

const char* CatalogLookupZoneMapByNameJson(const char* zoneName) {
  if (!zoneName || !*zoneName) return "";
  auto itName = g_zoneIdByLowerName.find(ToAsciiLower(zoneName));
  if (itName == g_zoneIdByLowerName.end()) return "";
  return CatalogLookupZoneMapJson(itName->second);
}

uint32_t CatalogIndexMultiItemsFromPak(const char* virtualPath) {
  return XmlIndexItemsFromPak(virtualPath);
}

uint32_t CatalogIndexNpcsFromPak(const char* virtualPath) {
  return XmlIndexNpcsFromPak(virtualPath);
}

uint32_t CatalogIndexGoodsListsFromPak(const char* virtualPath) {
  uint32_t count = 0;
  XmlStreamTopEntriesFromPak(
    virtualPath,
    [](const std::string& tag) { return XmlEqualsAsciiLower(tag, "client_npc_goodslist"); },
    [&count](const std::string&, const std::vector<std::pair<std::string, std::string>>& fields, const BinXmlNode* nested) {
      CompactGoodsListEntry g;
      for (const auto& kv : fields) {
        if (kv.second.empty()) continue;
        if (XmlEqualsAsciiLower(kv.first, "id")) g.id = static_cast<uint32_t>(std::strtoul(kv.second.c_str(), nullptr, 10));
        else if (XmlEqualsAsciiLower(kv.first, "name")) g.name = kv.second;
        else if (XmlEqualsAsciiLower(kv.first, "desc")) g.desc = kv.second;
      }
      if (nested) {
        for (const auto& ch : nested->children) {
          if (XmlEqualsAsciiLower(ch.tag, "goods_list")) {
            for (const auto& dataNode : ch.children) {
              for (const auto& itmNode : dataNode.children) {
                if (XmlEqualsAsciiLower(itmNode.tag, "item") && !itmNode.text.empty()) {
                  g.items.push_back(itmNode.text);
                }
              }
            }
          }
        }
      }
      if (g.id != 0) {
        g_goodsListsById[g.id] = std::move(g);
        ++count;
      }
    },
    true
  );
  return count;
}

uint32_t CatalogGetGoodsListCount() { return static_cast<uint32_t>(g_goodsListsById.size()); }

const char* CatalogLookupGoodsListJson(uint32_t listId) {
  auto it = g_goodsListsById.find(listId);
  if (it == g_goodsListsById.end()) return "";
  const auto& g = it->second;
  std::string out = "{\"id\":" + std::to_string(g.id);
  out += ",\"name\":"; XmlAppendJsonEscaped(out, g.name);
  out += ",\"desc\":"; XmlAppendJsonEscaped(out, g.desc);
  out += ",\"items\":[";
  for (size_t i = 0; i < g.items.size(); ++i) {
    if (i) out.push_back(',');
    XmlAppendJsonEscaped(out, g.items[i]);
  }
  out += "]}";
  g_catalogLookupTmp = std::move(out);
  return g_catalogLookupTmp.c_str();
}


void CatalogExportChainSources(std::vector<SkillChainSourceEntry>& out) {
  out.clear();
  out.reserve(g_skillsById.size() / 4);
  for (const auto& kv : g_skillsById) {
    const auto& s = kv.second;
    if (s.chainCategory.empty() && s.preChainCategory.empty()) continue;
    SkillChainSourceEntry e;
    e.id = s.id;
    e.name = s.name;
    e.skillCategory = s.skillCategory;
    e.chainCategory = s.chainCategory;
    e.preChainCategory = s.preChainCategory;
    e.chainLevel = s.chainLevel;
    e.chainTimeMs = s.chainTimeMs;
    out.push_back(std::move(e));
  }
}

} // namespace aion_wasm
