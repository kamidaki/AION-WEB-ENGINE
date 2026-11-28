// engine-wasm/src/ClientCatalogsAion.h
// Etapa 5: On-demand C++ WASM binary XML 0x80 catalog indexers with compact persistent cache
// covering skills, skill_learns, quests, fly_path, zonemap, multi-file items and npcs.
#pragma once

#include <cstdint>
#include <string>
#include <vector>

namespace aion_wasm {

void CatalogSystemReset();

uint32_t CatalogIndexSkillsFromPak(const char* virtualPath);
uint32_t CatalogGetSkillCount();
const char* CatalogLookupSkillJson(uint32_t skillId);
const char* CatalogLookupSkillByNameJson(const char* skillName);

uint32_t CatalogIndexSkillLearnsFromPak(const char* virtualPath);
uint32_t CatalogGetSkillLearnCount();
const char* CatalogLookupSkillLearnsJson(const char* className);

uint32_t CatalogIndexQuestsFromPak(const char* virtualPath);
uint32_t CatalogGetQuestCount();
const char* CatalogLookupQuestJson(uint32_t questId);

uint32_t CatalogIndexFlyPathsFromPak(const char* virtualPath);
uint32_t CatalogGetFlyPathCount();
const char* CatalogLookupFlyPathJson(uint32_t groupId);

uint32_t CatalogIndexZoneMapsFromPak(const char* virtualPath);
uint32_t CatalogGetZoneMapCount();
const char* CatalogLookupZoneMapJson(uint32_t worldId);
const char* CatalogLookupZoneMapByNameJson(const char* zoneName);

uint32_t CatalogIndexMultiItemsFromPak(const char* virtualPath);
uint32_t CatalogIndexNpcsFromPak(const char* virtualPath);

uint32_t CatalogIndexGoodsListsFromPak(const char* virtualPath);
uint32_t CatalogGetGoodsListCount();
const char* CatalogLookupGoodsListJson(uint32_t listId);

// Compact binary cache serialization (magic 'ACLG' v1) for OPFS/AssetCache persistence
uint32_t CatalogBuildCacheBlob(uint32_t kindMask);
const uint8_t* CatalogGetCacheBlobPtr();
uint32_t CatalogGetCacheBlobSize();
uint32_t CatalogLoadCacheBlob(const uint8_t* ptr, uint32_t len);

// Bridge for PathAndSkillAion ChainGraph builder without duplicate XML parsing
struct SkillChainSourceEntry {
  uint32_t id = 0;
  std::string name;
  std::string skillCategory;
  std::string chainCategory;
  std::string preChainCategory;
  uint32_t chainLevel = 0;
  uint32_t chainTimeMs = 0;
};
void CatalogExportChainSources(std::vector<SkillChainSourceEntry>& out);

} // namespace aion_wasm
