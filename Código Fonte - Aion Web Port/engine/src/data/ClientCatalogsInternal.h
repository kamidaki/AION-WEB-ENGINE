// engine/src/data/ClientCatalogsInternal.h
// Shared compact catalog structures and maps between XML indexers and ACLG v2 binary blob codec.
#pragma once

#include "ClientCatalogsAion.h"
#include <cstdint>
#include <string>
#include <unordered_map>
#include <vector>

namespace aion_wasm {
namespace catalog_detail {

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

extern std::unordered_map<uint32_t, CompactSkillEntry> g_skillsById;
extern std::unordered_map<std::string, uint32_t> g_skillIdByLowerName;
extern std::unordered_map<std::string, std::vector<CompactSkillLearnEntry>> g_skillLearnsByClass;
extern uint32_t g_totalSkillLearns;
extern std::unordered_map<uint32_t, CompactQuestEntry> g_questsById;
extern std::unordered_map<uint32_t, CompactFlyPathEntry> g_flyPathsById;
extern std::unordered_map<uint32_t, CompactZoneMapEntry> g_zoneMapsById;
extern std::unordered_map<std::string, uint32_t> g_zoneIdByLowerName;
extern std::unordered_map<uint32_t, CompactGoodsListEntry> g_goodsListsById;
extern std::string g_catalogLookupTmp;
extern std::vector<uint8_t> g_catalogBlob;

std::string ToAsciiUpper(const std::string& s);
std::string ToAsciiLower(const std::string& s);

} // namespace catalog_detail
} // namespace aion_wasm
