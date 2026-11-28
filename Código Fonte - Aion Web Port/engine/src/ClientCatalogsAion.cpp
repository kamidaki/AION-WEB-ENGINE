// engine-wasm/src/ClientCatalogsAion.cpp
// Etapa 5: Streaming binary XML 0x80 catalog indexer & compact persistent blob serializer
// Reuses AionXmlAion streaming 0x80 parser for < 20ms indexing and < 0.05ms lookups.

#include "ClientCatalogsAion.h"
#include "AionXmlAion.h"
#include "WebSystemPal.h"

#include <cctype>
#include <cstdlib>
#include <cstring>
#include <string>
#include <unordered_map>
#include <vector>

namespace aion_wasm {

namespace {

static std::string ToAsciiUpper(const std::string& s) {
  std::string out;
  out.reserve(s.size());
  for (unsigned char c : s) {
    out.push_back(static_cast<char>(std::toupper(c)));
  }
  return out;
}

static std::string ToAsciiLower(const std::string& s) {
  std::string out;
  out.reserve(s.size());
  for (unsigned char c : s) {
    out.push_back(static_cast<char>(std::tolower(c)));
  }
  return out;
}

struct CompactSkillEntry {
  uint32_t id = 0;
  std::string name;
  std::string desc;
  std::string descLong;
  std::string type;
  std::string subType;
  std::string skillCategory;
  std::string activationAttr;
  std::string iconName;
  std::string costParam;
  std::string chainCategory;
  std::string preChainCategory;
  std::string firstTarget;
  std::string targetRange;
  std::string targetSlot;
  std::string motionName;
  std::string fireFx;
  std::string hitFx;
  uint32_t delayId = 0;
  uint32_t delayTimeMs = 0;
  uint32_t castingDelayMs = 0;
  uint32_t costEnd = 0;
  uint32_t chainLevel = 0;
  uint32_t chainTimeMs = 0;
  uint32_t firstTargetDist = 0;
};

struct CompactSkillLearnEntry {
  uint32_t id = 0;
  std::string race;
  std::string className;
  uint16_t pcLevel = 1;
  std::string skillName;
  uint16_t skillLevel = 1;
  uint8_t learnType = 0;
  uint8_t autoLearn = 0;
  uint8_t uiDisplay = 1;
  uint8_t stigmaDisplay = 0;
};

struct CompactQuestEntry {
  uint32_t id = 0;
  std::string name;
  std::string desc;
  std::string category1;
  std::string category2;
  uint8_t fMission = 0;
  uint16_t minLevel = 1;
  uint16_t maxLevel = 0;
  uint16_t clientLevel = 1;
  uint16_t maxRepeat = 1;
  uint32_t rewardExp1 = 0;
  uint32_t rewardGold1 = 0;
  std::string classPermitted;
  std::string racePermitted;
};

struct FlyPathEndpoint {
  float x = 0.0f;
  float y = 0.0f;
  float z = 0.0f;
  std::string world;
};

struct CompactFlyPathEntry {
  uint32_t groupId = 0;
  uint8_t fixedCamera = 0;
  uint32_t pathId = 0;
  std::string file;
  FlyPathEndpoint start;
  FlyPathEndpoint end;
};

struct CompactZoneMapEntry {
  uint32_t id = 0;
  std::string name;
  float worldWidth = 3072.0f;
  float worldHeight = 3072.0f;
  std::string mapCategory;
  float offsetX = 0.0f;
  float offsetY = 0.0f;
  float mapWidth = 512.0f;
  float mapHeight = 512.0f;
};

struct CompactGoodsListEntry {
  uint32_t id = 0;
  std::string name;
  std::string desc;
  std::vector<std::string> items;
};

static std::unordered_map<uint32_t, CompactSkillEntry> g_skillsById;
static std::unordered_map<std::string, uint32_t> g_skillIdByLowerName;
static std::unordered_map<std::string, std::vector<CompactSkillLearnEntry>> g_skillLearnsByClass;
static uint32_t g_totalSkillLearns = 0;
static std::unordered_map<uint32_t, CompactQuestEntry> g_questsById;
static std::unordered_map<uint32_t, CompactFlyPathEntry> g_flyPathsById;
static std::unordered_map<uint32_t, CompactZoneMapEntry> g_zoneMapsById;
static std::unordered_map<std::string, uint32_t> g_zoneIdByLowerName;
static std::unordered_map<uint32_t, CompactGoodsListEntry> g_goodsListsById;

static std::string g_catalogLookupTmp;
static std::vector<uint8_t> g_catalogBlob;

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

static void BlobWriteU8(std::vector<uint8_t>& b, uint8_t v) { b.push_back(v); }
static void BlobWriteU16(std::vector<uint8_t>& b, uint16_t v) {
  b.push_back(static_cast<uint8_t>(v & 0xFFu));
  b.push_back(static_cast<uint8_t>((v >> 8) & 0xFFu));
}
static void BlobWriteU32(std::vector<uint8_t>& b, uint32_t v) {
  b.push_back(static_cast<uint8_t>(v & 0xFFu));
  b.push_back(static_cast<uint8_t>((v >> 8) & 0xFFu));
  b.push_back(static_cast<uint8_t>((v >> 16) & 0xFFu));
  b.push_back(static_cast<uint8_t>((v >> 24) & 0xFFu));
}
static void BlobWriteF32(std::vector<uint8_t>& b, float v) {
  uint32_t bits = 0;
  std::memcpy(&bits, &v, 4);
  BlobWriteU32(b, bits);
}
static void BlobWriteStr(std::vector<uint8_t>& b, const std::string& s) {
  uint32_t n = static_cast<uint32_t>(std::min<size_t>(s.size(), 65535u));
  BlobWriteU16(b, static_cast<uint16_t>(n));
  if (n > 0) b.insert(b.end(), s.data(), s.data() + n);
}

struct BlobReader {
  const uint8_t* p = nullptr;
  size_t n = 0;
  size_t pos = 0;
  bool ok(size_t need) const { return pos + need <= n; }
  uint8_t u8() { return ok(1) ? p[pos++] : 0; }
  uint16_t u16() {
    if (!ok(2)) return 0;
    uint16_t v = static_cast<uint16_t>(p[pos]) | (static_cast<uint16_t>(p[pos + 1]) << 8);
    pos += 2;
    return v;
  }
  uint32_t u32() {
    if (!ok(4)) return 0;
    uint32_t v = static_cast<uint32_t>(p[pos]) | (static_cast<uint32_t>(p[pos + 1]) << 8) |
      (static_cast<uint32_t>(p[pos + 2]) << 16) | (static_cast<uint32_t>(p[pos + 3]) << 24);
    pos += 4;
    return v;
  }
  float f32() {
    uint32_t bits = u32();
    float f = 0.0f;
    std::memcpy(&f, &bits, 4);
    return f;
  }
  std::string str() {
    uint16_t len = u16();
    if (!ok(len)) { pos = n; return {}; }
    std::string s(reinterpret_cast<const char*>(p + pos), len);
    pos += len;
    return s;
  }
};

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

uint32_t CatalogBuildCacheBlob(uint32_t kindMask) {
  g_catalogBlob.clear();
  // Magic 'ACLG', version 2 (preserves preChainCategory & goodsLists), kindMask
  BlobWriteU32(g_catalogBlob, 0x474C4341u);
  BlobWriteU32(g_catalogBlob, 2u);
  BlobWriteU32(g_catalogBlob, kindMask);

  const bool incSkills = (kindMask & 1u) != 0;
  const bool incLearns = (kindMask & 2u) != 0;
  const bool incQuests = (kindMask & 4u) != 0;
  const bool incFly = (kindMask & 8u) != 0;
  const bool incZone = (kindMask & 16u) != 0;
  const bool incGoods = (kindMask & 32u) != 0;

  BlobWriteU32(g_catalogBlob, incSkills ? static_cast<uint32_t>(g_skillsById.size()) : 0u);
  if (incSkills) {
    for (const auto& kv : g_skillsById) {
      const auto& s = kv.second;
      BlobWriteU32(g_catalogBlob, s.id);
      BlobWriteStr(g_catalogBlob, s.name);
      BlobWriteStr(g_catalogBlob, s.desc);
      BlobWriteStr(g_catalogBlob, s.descLong);
      BlobWriteStr(g_catalogBlob, s.type);
      BlobWriteStr(g_catalogBlob, s.subType);
      BlobWriteStr(g_catalogBlob, s.skillCategory);
      BlobWriteStr(g_catalogBlob, s.activationAttr);
      BlobWriteStr(g_catalogBlob, s.iconName);
      BlobWriteStr(g_catalogBlob, s.costParam);
      BlobWriteStr(g_catalogBlob, s.chainCategory);
      BlobWriteStr(g_catalogBlob, s.preChainCategory);
      BlobWriteStr(g_catalogBlob, s.firstTarget);
      BlobWriteStr(g_catalogBlob, s.targetRange);
      BlobWriteStr(g_catalogBlob, s.targetSlot);
      BlobWriteStr(g_catalogBlob, s.motionName);
      BlobWriteStr(g_catalogBlob, s.fireFx);
      BlobWriteStr(g_catalogBlob, s.hitFx);
      BlobWriteU32(g_catalogBlob, s.delayId);
      BlobWriteU32(g_catalogBlob, s.delayTimeMs);
      BlobWriteU32(g_catalogBlob, s.castingDelayMs);
      BlobWriteU32(g_catalogBlob, s.costEnd);
      BlobWriteU32(g_catalogBlob, s.chainLevel);
      BlobWriteU32(g_catalogBlob, s.chainTimeMs);
      BlobWriteU32(g_catalogBlob, s.firstTargetDist);
    }
  }

  BlobWriteU32(g_catalogBlob, incLearns ? static_cast<uint32_t>(g_skillLearnsByClass.size()) : 0u);
  if (incLearns) {
    for (const auto& kv : g_skillLearnsByClass) {
      BlobWriteStr(g_catalogBlob, kv.first);
      BlobWriteU32(g_catalogBlob, static_cast<uint32_t>(kv.second.size()));
      for (const auto& e : kv.second) {
        BlobWriteU32(g_catalogBlob, e.id);
        BlobWriteStr(g_catalogBlob, e.race);
        BlobWriteU16(g_catalogBlob, e.pcLevel);
        BlobWriteStr(g_catalogBlob, e.skillName);
        BlobWriteU16(g_catalogBlob, e.skillLevel);
        BlobWriteU8(g_catalogBlob, e.learnType);
        BlobWriteU8(g_catalogBlob, e.autoLearn);
        BlobWriteU8(g_catalogBlob, e.uiDisplay);
        BlobWriteU8(g_catalogBlob, e.stigmaDisplay);
      }
    }
  }

  BlobWriteU32(g_catalogBlob, incQuests ? static_cast<uint32_t>(g_questsById.size()) : 0u);
  if (incQuests) {
    for (const auto& kv : g_questsById) {
      const auto& q = kv.second;
      BlobWriteU32(g_catalogBlob, q.id);
      BlobWriteStr(g_catalogBlob, q.name);
      BlobWriteStr(g_catalogBlob, q.desc);
      BlobWriteStr(g_catalogBlob, q.category1);
      BlobWriteStr(g_catalogBlob, q.category2);
      BlobWriteU8(g_catalogBlob, q.fMission);
      BlobWriteU16(g_catalogBlob, q.minLevel);
      BlobWriteU16(g_catalogBlob, q.maxLevel);
      BlobWriteU16(g_catalogBlob, q.clientLevel);
      BlobWriteU16(g_catalogBlob, q.maxRepeat);
      BlobWriteU32(g_catalogBlob, q.rewardExp1);
      BlobWriteU32(g_catalogBlob, q.rewardGold1);
      BlobWriteStr(g_catalogBlob, q.classPermitted);
      BlobWriteStr(g_catalogBlob, q.racePermitted);
    }
  }

  BlobWriteU32(g_catalogBlob, incFly ? static_cast<uint32_t>(g_flyPathsById.size()) : 0u);
  if (incFly) {
    for (const auto& kv : g_flyPathsById) {
      const auto& f = kv.second;
      BlobWriteU32(g_catalogBlob, f.groupId);
      BlobWriteU8(g_catalogBlob, f.fixedCamera);
      BlobWriteU32(g_catalogBlob, f.pathId);
      BlobWriteStr(g_catalogBlob, f.file);
      BlobWriteF32(g_catalogBlob, f.start.x);
      BlobWriteF32(g_catalogBlob, f.start.y);
      BlobWriteF32(g_catalogBlob, f.start.z);
      BlobWriteStr(g_catalogBlob, f.start.world);
      BlobWriteF32(g_catalogBlob, f.end.x);
      BlobWriteF32(g_catalogBlob, f.end.y);
      BlobWriteF32(g_catalogBlob, f.end.z);
      BlobWriteStr(g_catalogBlob, f.end.world);
    }
  }

  BlobWriteU32(g_catalogBlob, incZone ? static_cast<uint32_t>(g_zoneMapsById.size()) : 0u);
  if (incZone) {
    for (const auto& kv : g_zoneMapsById) {
      const auto& z = kv.second;
      BlobWriteU32(g_catalogBlob, z.id);
      BlobWriteStr(g_catalogBlob, z.name);
      BlobWriteF32(g_catalogBlob, z.worldWidth);
      BlobWriteF32(g_catalogBlob, z.worldHeight);
      BlobWriteStr(g_catalogBlob, z.mapCategory);
      BlobWriteF32(g_catalogBlob, z.offsetX);
      BlobWriteF32(g_catalogBlob, z.offsetY);
      BlobWriteF32(g_catalogBlob, z.mapWidth);
      BlobWriteF32(g_catalogBlob, z.mapHeight);
    }
  }

  BlobWriteU32(g_catalogBlob, incGoods ? static_cast<uint32_t>(g_goodsListsById.size()) : 0u);
  if (incGoods) {
    for (const auto& kv : g_goodsListsById) {
      const auto& g = kv.second;
      BlobWriteU32(g_catalogBlob, g.id);
      BlobWriteStr(g_catalogBlob, g.name);
      BlobWriteStr(g_catalogBlob, g.desc);
      BlobWriteU32(g_catalogBlob, static_cast<uint32_t>(g.items.size()));
      for (const auto& itm : g.items) BlobWriteStr(g_catalogBlob, itm);
    }
  }

  return static_cast<uint32_t>(g_catalogBlob.size());
}

const uint8_t* CatalogGetCacheBlobPtr() {
  return g_catalogBlob.empty() ? nullptr : g_catalogBlob.data();
}

uint32_t CatalogGetCacheBlobSize() {
  return static_cast<uint32_t>(g_catalogBlob.size());
}

uint32_t CatalogLoadCacheBlob(const uint8_t* ptr, uint32_t len) {
  if (!ptr || len < 32) return 0;
  BlobReader r{ptr, len, 0};
  const uint32_t magic = r.u32();
  const uint32_t ver = r.u32();
  const uint32_t mask = r.u32();
  (void)mask;
  if (magic != 0x474C4341u || (ver != 1u && ver != 2u)) return 0;

  uint32_t loaded = 0;
  const uint32_t skillCount = r.u32();
  for (uint32_t i = 0; i < skillCount && r.pos < r.n; ++i) {
    CompactSkillEntry s;
    s.id = r.u32();
    s.name = r.str();
    s.desc = r.str();
    s.descLong = r.str();
    s.type = r.str();
    s.subType = r.str();
    s.skillCategory = r.str();
    s.activationAttr = r.str();
    s.iconName = r.str();
    s.costParam = r.str();
    s.chainCategory = r.str();
    if (ver >= 2u) s.preChainCategory = r.str();
    s.firstTarget = r.str();
    s.targetRange = r.str();
    s.targetSlot = r.str();
    s.motionName = r.str();
    s.fireFx = r.str();
    s.hitFx = r.str();
    s.delayId = r.u32();
    s.delayTimeMs = r.u32();
    s.castingDelayMs = r.u32();
    s.costEnd = r.u32();
    s.chainLevel = r.u32();
    s.chainTimeMs = r.u32();
    s.firstTargetDist = r.u32();
    if (s.id != 0) {
      if (!s.name.empty()) g_skillIdByLowerName[ToAsciiLower(s.name)] = s.id;
      g_skillsById[s.id] = std::move(s);
      ++loaded;
    }
  }

  const uint32_t learnClassCount = r.u32();
  for (uint32_t ci = 0; ci < learnClassCount && r.pos < r.n; ++ci) {
    std::string cls = r.str();
    const uint32_t rows = r.u32();
    auto& vec = g_skillLearnsByClass[cls];
    vec.clear();
    vec.reserve(rows);
    for (uint32_t ri = 0; ri < rows && r.pos < r.n; ++ri) {
      CompactSkillLearnEntry e;
      e.className = cls;
      e.id = r.u32();
      e.race = r.str();
      e.pcLevel = r.u16();
      e.skillName = r.str();
      e.skillLevel = r.u16();
      e.learnType = r.u8();
      e.autoLearn = r.u8();
      e.uiDisplay = r.u8();
      e.stigmaDisplay = r.u8();
      vec.push_back(std::move(e));
      ++g_totalSkillLearns;
      ++loaded;
    }
  }

  const uint32_t questCount = r.u32();
  for (uint32_t i = 0; i < questCount && r.pos < r.n; ++i) {
    CompactQuestEntry q;
    q.id = r.u32();
    q.name = r.str();
    q.desc = r.str();
    q.category1 = r.str();
    q.category2 = r.str();
    q.fMission = r.u8();
    q.minLevel = r.u16();
    q.maxLevel = r.u16();
    q.clientLevel = r.u16();
    q.maxRepeat = r.u16();
    q.rewardExp1 = r.u32();
    q.rewardGold1 = r.u32();
    q.classPermitted = r.str();
    q.racePermitted = r.str();
    if (q.id != 0) {
      g_questsById[q.id] = std::move(q);
      ++loaded;
    }
  }

  const uint32_t flyCount = r.u32();
  for (uint32_t i = 0; i < flyCount && r.pos < r.n; ++i) {
    CompactFlyPathEntry f;
    f.groupId = r.u32();
    f.fixedCamera = r.u8();
    f.pathId = r.u32();
    f.file = r.str();
    f.start.x = r.f32();
    f.start.y = r.f32();
    f.start.z = r.f32();
    f.start.world = r.str();
    f.end.x = r.f32();
    f.end.y = r.f32();
    f.end.z = r.f32();
    f.end.world = r.str();
    if (f.groupId != 0) {
      g_flyPathsById[f.groupId] = std::move(f);
      ++loaded;
    }
  }

  const uint32_t zoneCount = r.u32();
  for (uint32_t i = 0; i < zoneCount && r.pos < r.n; ++i) {
    CompactZoneMapEntry z;
    z.id = r.u32();
    z.name = r.str();
    z.worldWidth = r.f32();
    z.worldHeight = r.f32();
    z.mapCategory = r.str();
    z.offsetX = r.f32();
    z.offsetY = r.f32();
    z.mapWidth = r.f32();
    z.mapHeight = r.f32();
    if (z.id != 0) {
      if (!z.name.empty()) g_zoneIdByLowerName[ToAsciiLower(z.name)] = z.id;
      g_zoneMapsById[z.id] = std::move(z);
      ++loaded;
    }
  }

  if (ver >= 2u && r.pos + 4 <= r.n) {
    const uint32_t goodsCount = r.u32();
    for (uint32_t i = 0; i < goodsCount && r.pos < r.n; ++i) {
      CompactGoodsListEntry g;
      g.id = r.u32();
      g.name = r.str();
      g.desc = r.str();
      const uint32_t itemCnt = r.u32();
      g.items.reserve(itemCnt);
      for (uint32_t j = 0; j < itemCnt && r.pos < r.n; ++j) g.items.push_back(r.str());
      if (g.id != 0) {
        g_goodsListsById[g.id] = std::move(g);
        ++loaded;
      }
    }
  }

  return loaded;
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
