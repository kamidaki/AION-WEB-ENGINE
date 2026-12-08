// engine/src/exports/WasmExportsDataCatalog.cpp
// Exported C ABI: Binary XML 0x80, HTML 0x81, ClientCatalogs ACLG v2, and Path/SkillChain graphs.
#include "WasmExportsCommon.h"
#include "AionXmlAion.h"
#include "ClientCatalogsAion.h"
#include "PathAndSkillAion.h"

// ---------- Fase 5: AION 0x80 Binary XML, External Materials & Strings.pak ----------
AION_EXPORT void aion_xml_reset() { aion_wasm::XmlSystemReset(); }
AION_EXPORT int aion_xml_decode_bytes(const char* virtualName, const uint8_t* dataPtr, uint32_t byteLen) {
  return aion_wasm::XmlDecodeFromBytes(virtualName, dataPtr, byteLen) ? 1 : 0;
}
AION_EXPORT int aion_xml_decode_from_pak(const char* virtualPath) {
  return aion_wasm::XmlDecodeFromPak(virtualPath) ? 1 : 0;
}
AION_EXPORT int aion_xml_load_materials_from_pak(const char* virtualPath) {
  return aion_wasm::XmlLoadMaterialsFromPak(virtualPath) ? 1 : 0;
}
AION_EXPORT uint32_t aion_xml_load_strings_from_pak(const char* virtualPath) {
  return aion_wasm::XmlLoadStringsFromPak(virtualPath);
}
AION_EXPORT const char* aion_xml_lookup_string(const char* key) {
  return aion_wasm::XmlLookupString(key);
}
AION_EXPORT const char* aion_xml_lookup_string_by_id(uint32_t id) {
  return aion_wasm::XmlLookupStringById(id);
}
AION_EXPORT uint32_t aion_xml_index_items_from_pak(const char* virtualPath) {
  return aion_wasm::XmlIndexItemsFromPak(virtualPath);
}
AION_EXPORT const char* aion_xml_lookup_item_json(uint32_t itemId) {
  return aion_wasm::XmlLookupItemJson(itemId);
}
AION_EXPORT const char* aion_xml_lookup_item_by_name_json(const char* itemName) {
  return aion_wasm::XmlLookupItemByNameJson(itemName);
}
AION_EXPORT uint32_t aion_xml_index_npcs_from_pak(const char* virtualPath) {
  return aion_wasm::XmlIndexNpcsFromPak(virtualPath);
}
AION_EXPORT const char* aion_xml_lookup_npc_json(uint32_t npcId) {
  return aion_wasm::XmlLookupNpcJson(npcId);
}
AION_EXPORT int aion_xml_decode_dialog_html_bytes(const uint8_t* ptr, uint32_t len) {
  return aion_wasm::XmlDecodeDialogHtmlBytes(ptr, len) ? 1 : 0;
}
AION_EXPORT int aion_xml_decode_dialog_html_from_pak(const char* virtualPath) {
  return aion_wasm::XmlDecodeDialogHtmlFromPak(virtualPath) ? 1 : 0;
}
AION_EXPORT const char* aion_xml_get_decoded_html() {
  return aion_wasm::XmlGetDecodedHtml();
}
AION_EXPORT const char* aion_xml_fixup_text(const char* rawText) {
  return aion_wasm::XmlFixupText(rawText);
}
AION_EXPORT const char* aion_xml_get_root_tag() { return aion_wasm::XmlGetLastRootTag(); }
AION_EXPORT uint32_t aion_xml_get_node_count() { return aion_wasm::XmlGetLastNodeCount(); }
AION_EXPORT uint32_t aion_xml_get_decoded_count() { return aion_wasm::XmlGetLastDecodedFilesCount(); }
AION_EXPORT const char* aion_xml_get_json() { return aion_wasm::XmlGetLastJson(); }
AION_EXPORT const char* aion_xml_get_materials_json() { return aion_wasm::XmlGetMaterialsJson(); }
AION_EXPORT uint32_t aion_xml_get_material_count() { return aion_wasm::XmlGetMaterialCount(); }
AION_EXPORT uint32_t aion_xml_get_string_count() { return aion_wasm::XmlGetStringCount(); }


// ---------- Etapa 5: ClientCatalogsAion Binary XML 0x80 Streaming Indexer & Blob Cache ----------
AION_EXPORT void aion_catalog_reset() { aion_wasm::CatalogSystemReset(); }
AION_EXPORT uint32_t aion_catalog_index_skills(const char* virtualPath) { return aion_wasm::CatalogIndexSkillsFromPak(virtualPath); }
AION_EXPORT uint32_t aion_catalog_get_skill_count() { return aion_wasm::CatalogGetSkillCount(); }
AION_EXPORT const char* aion_catalog_lookup_skill_json(uint32_t skillId) { return aion_wasm::CatalogLookupSkillJson(skillId); }
AION_EXPORT const char* aion_catalog_lookup_skill_by_name_json(const char* name) { return aion_wasm::CatalogLookupSkillByNameJson(name); }
AION_EXPORT uint32_t aion_catalog_index_skill_learns(const char* virtualPath) { return aion_wasm::CatalogIndexSkillLearnsFromPak(virtualPath); }
AION_EXPORT uint32_t aion_catalog_get_skill_learn_count() { return aion_wasm::CatalogGetSkillLearnCount(); }
AION_EXPORT const char* aion_catalog_lookup_skill_learns_json(const char* className) { return aion_wasm::CatalogLookupSkillLearnsJson(className); }
AION_EXPORT uint32_t aion_catalog_index_quests(const char* virtualPath) { return aion_wasm::CatalogIndexQuestsFromPak(virtualPath); }
AION_EXPORT uint32_t aion_catalog_get_quest_count() { return aion_wasm::CatalogGetQuestCount(); }
AION_EXPORT const char* aion_catalog_lookup_quest_json(uint32_t questId) { return aion_wasm::CatalogLookupQuestJson(questId); }
AION_EXPORT uint32_t aion_catalog_index_fly_paths(const char* virtualPath) { return aion_wasm::CatalogIndexFlyPathsFromPak(virtualPath); }
AION_EXPORT uint32_t aion_catalog_get_fly_path_count() { return aion_wasm::CatalogGetFlyPathCount(); }
AION_EXPORT const char* aion_catalog_lookup_fly_path_json(uint32_t groupId) { return aion_wasm::CatalogLookupFlyPathJson(groupId); }
AION_EXPORT uint32_t aion_catalog_index_zonemaps(const char* virtualPath) { return aion_wasm::CatalogIndexZoneMapsFromPak(virtualPath); }
AION_EXPORT uint32_t aion_catalog_get_zonemap_count() { return aion_wasm::CatalogGetZoneMapCount(); }
AION_EXPORT const char* aion_catalog_lookup_zonemap_json(uint32_t worldId) { return aion_wasm::CatalogLookupZoneMapJson(worldId); }
AION_EXPORT const char* aion_catalog_lookup_zonemap_by_name_json(const char* name) { return aion_wasm::CatalogLookupZoneMapByNameJson(name); }
AION_EXPORT uint32_t aion_catalog_index_items(const char* virtualPath) { return aion_wasm::CatalogIndexMultiItemsFromPak(virtualPath); }
AION_EXPORT uint32_t aion_catalog_index_npcs(const char* virtualPath) { return aion_wasm::CatalogIndexNpcsFromPak(virtualPath); }
AION_EXPORT uint32_t aion_catalog_index_goods_lists(const char* virtualPath) { return aion_wasm::CatalogIndexGoodsListsFromPak(virtualPath); }
AION_EXPORT uint32_t aion_catalog_get_goods_list_count() { return aion_wasm::CatalogGetGoodsListCount(); }
AION_EXPORT const char* aion_catalog_lookup_goods_list_json(uint32_t listId) { return aion_wasm::CatalogLookupGoodsListJson(listId); }
AION_EXPORT uint32_t aion_catalog_build_cache_blob(uint32_t kindMask) { return aion_wasm::CatalogBuildCacheBlob(kindMask); }
AION_EXPORT const uint8_t* aion_catalog_get_cache_blob_ptr() { return aion_wasm::CatalogGetCacheBlobPtr(); }
AION_EXPORT uint32_t aion_catalog_get_cache_blob_size() { return aion_wasm::CatalogGetCacheBlobSize(); }
AION_EXPORT uint32_t aion_catalog_load_cache_blob(const uint8_t* ptr, uint32_t len) { return aion_wasm::CatalogLoadCacheBlob(ptr, len); }

// ---------- Etapa 6: CPathFileReader / .seq Spline & SkillGraph / ChainGraph ----------
AION_EXPORT void aion_path_reset() { aion_wasm::PathAndSkillReset(); }
AION_EXPORT int aion_path_load_binary(const uint8_t* data, uint32_t len) { return aion_wasm::PathLoadBinaryBytes(data, len) ? 1 : 0; }
AION_EXPORT int aion_path_load_seq_bytes(const char* seqName, const uint8_t* data, uint32_t len) { return aion_wasm::PathLoadSeqBytes(seqName, data, len) ? 1 : 0; }
AION_EXPORT int aion_path_load_seq_from_pak(const char* virtualPath) { return aion_wasm::PathLoadSeqFromPak(virtualPath) ? 1 : 0; }
AION_EXPORT void aion_path_clear_obstacles() { aion_wasm::PathClearObstacles(); }
AION_EXPORT void aion_path_add_obstacle(float minX, float minY, float minZ, float maxX, float maxY, float maxZ) {
  aion_wasm::PathAddObstacleBox(minX, minY, minZ, maxX, maxY, maxZ);
}
AION_EXPORT int aion_path_check_los(float x1, float y1, float z1, float x2, float y2, float z2, float stepSize) {
  return aion_wasm::PathCheckLineOfSight(x1, y1, z1, x2, y2, z2, stepSize) ? 1 : 0;
}
AION_EXPORT const char* aion_path_find_detour_json(float startX, float startY, float startZ, float endX, float endY, float endZ) {
  return aion_wasm::PathFindDetourJson(startX, startY, startZ, endX, endY, endZ);
}
AION_EXPORT float aion_path_get_seq_duration() { return aion_wasm::PathGetSeqDurationSec(); }
AION_EXPORT uint32_t aion_path_get_seq_key_count() { return aion_wasm::PathGetSeqKeyCount(); }
AION_EXPORT const char* aion_path_eval_seq_json(float timeSec) { return aion_wasm::PathEvalSeqAtTimeJson(timeSec); }

AION_EXPORT void aion_chain_reset() { aion_wasm::ChainGraphReset(); }
AION_EXPORT int aion_chain_add_vertex(uint32_t skillId, uint32_t tier, uint32_t reqLevel) {
  return aion_wasm::ChainGraphAddVertex(skillId, tier, reqLevel) ? 1 : 0;
}
AION_EXPORT int aion_chain_add_edge(const char* preCat, uint32_t nextSkillId, const char* nextName, uint32_t reqLevel, uint32_t probPct, uint32_t timeWinMs) {
  return aion_wasm::ChainGraphAddEdge(preCat, nextSkillId, nextName, reqLevel, probPct, timeWinMs) ? 1 : 0;
}
AION_EXPORT uint32_t aion_chain_build_from_catalog() { return aion_wasm::ChainGraphBuildFromLoadedCatalog(); }
AION_EXPORT uint32_t aion_chain_get_edge_count() { return aion_wasm::ChainGraphGetEdgeCount(); }
AION_EXPORT const char* aion_chain_query_next_json(const char* triggerCatOrName, uint32_t classId, uint32_t weaponType) {
  return aion_wasm::ChainGraphQueryNextJson(triggerCatOrName, classId, weaponType);
}

