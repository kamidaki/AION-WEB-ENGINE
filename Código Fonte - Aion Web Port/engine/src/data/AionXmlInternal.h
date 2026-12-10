// engine/src/data/AionXmlInternal.h
// Internal shared XML/catalog/localization state and low-level codec helpers.
#pragma once

#include "AionXmlAion.h"
#include <cstdint>
#include <string>
#include <unordered_map>
#include <vector>

namespace aion_wasm {
namespace xml_detail {

struct CompactItemEntry {
  uint32_t id = 0;
  std::string name;
  std::string desc;
  std::string mesh;
  std::string meshChange;
  std::string equipmentSlots;
  std::string weaponType;
  std::string armorType;
  std::string itemType;
  std::string quality;
  std::string iconName;
  std::string defaultColorM;
  std::string defaultColorF;
  std::string fxName;
  std::string bladeFx;
  uint32_t level = 1;
  uint64_t price = 0;
  uint32_t maxStackCount = 1;
  uint32_t minDamage = 0;
  uint32_t maxDamage = 0;
  uint32_t physicalDefend = 0;
  uint32_t magicalResist = 0;
  uint8_t lore = 0;
  uint8_t canExchange = 1;
  uint8_t canSellToNpc = 1;
};

struct CompactNpcEntry {
  uint32_t id = 0;
  std::string name;
  std::string desc;
  std::string dir;
  std::string mesh;
  std::string uiType;
  std::string cursorType;
  std::string npcFunctionType;
  std::string rating;
  std::string race;
  std::string titleKey;
  std::string pcType;
  std::string faceColor;
  std::string hairColor;
  uint16_t faceType = 1;
  uint16_t hairType = 1;
  std::vector<std::pair<std::string, std::string>> equipNames;
  int32_t scale = 100;
  uint32_t titleDesc = 0;
};

extern std::string g_lastRootTag;
extern uint32_t g_lastNodeCount;
extern uint32_t g_totalDecodedFiles;
extern std::string g_lastJson;
extern std::vector<ExternalMaterialDesc> g_materials;
extern std::string g_materialsJson;
extern std::unordered_map<std::string, std::string> g_strings;
extern std::unordered_map<std::string, std::string> g_stringsLower;
extern std::unordered_map<uint32_t, std::string> g_stringsById;
extern std::unordered_map<uint32_t, CompactItemEntry> g_itemsById;
extern std::unordered_map<std::string, uint32_t> g_itemIdByLowerName;
extern std::unordered_map<uint32_t, CompactNpcEntry> g_npcsById;
extern std::string g_lookupTmp;
extern std::string g_fixupTmp;
extern std::string g_catalogJsonTmp;
extern std::string g_decodedDialogHtml;

std::string AsciiLower(const std::string& s);
void AppendUtf8(std::string& out, uint32_t cp);
void AppendJsonEscaped(std::string& out, const std::string& s);
bool ReadVarint(const uint8_t* buf, size_t len, size_t& pos, uint32_t& outVal);
std::string ReadUtf16StringFromTable(const uint8_t* tbl, size_t tblBytes, uint32_t u16Index);
bool ParseBinXmlNode(
  const uint8_t* buf,
  size_t len,
  size_t& pos,
  const uint8_t* strTbl,
  size_t strTblBytes,
  BinXmlNode& outNode,
  uint32_t& nodeCounter,
  int depth = 0
);
bool ParseBinaryXmlBuffer(const uint8_t* data, size_t len, BinXmlNode& outRoot, uint32_t& outNodeCount);
std::string DecodePlainXmlToUtf8(const uint8_t* data, size_t len);
bool ParsePlainXmlBuffer(const uint8_t* data, size_t len, BinXmlNode& outRoot, uint32_t& outNodeCount);
void SerializeNodeToJson(const BinXmlNode& node, std::string& out, int depth = 0, uint32_t maxNodes = 80000, uint32_t* written = nullptr);
bool EqualsAsciiLower(const std::string& s, const char* lowerLit);
bool SkipBinXmlSubtree(const uint8_t* buf, size_t len, size_t& pos, int depth = 0);

} // namespace xml_detail
} // namespace aion_wasm
