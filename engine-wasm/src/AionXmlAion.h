// engine-wasm/src/AionXmlAion.h
// Native C++ decoder for AION Classic 5.0 Binary XML (0x80), external materials.xml
// (<MaterialsLibrary> / material_client.xml) and clean-room TextEngine FixupText / Strings.pak.
#pragma once

#include <cstddef>
#include <cstdint>
#include <string>
#include <unordered_map>
#include <vector>

namespace aion_wasm {

struct BinXmlNode {
  std::string tag;
  std::string text;
  std::vector<std::pair<std::string, std::string>> attrs;
  std::vector<BinXmlNode> children;
};

struct ExternalMaterialDesc {
  std::string library;
  std::string name;
  std::string shader;
  float diffuse[3] = {1.0f, 1.0f, 1.0f};
  float specular[3] = {0.0f, 0.0f, 0.0f};
  float emissive[3] = {0.0f, 0.0f, 0.0f};
  float opacity = 1.0f;
  float alphaTest = 0.0f;
  std::vector<std::pair<std::string, std::string>> publicParams;
};

void XmlSystemReset();

// Decode AION 0x80 binary XML or plain UTF-8/UTF-16 XML into internal last-parsed tree + JSON.
bool XmlDecodeFromBytes(const char* virtualName, const uint8_t* data, size_t len);
bool XmlDecodeFromPak(const char* virtualPath);

// External CryEngine/AION materials.xml parser (Level.pak materials.xml & material.pak)
bool XmlLoadMaterialsFromPak(const char* virtualPath);

// Load UI string table entries from Strings.pak (client_strings_*.xml 0x80)
uint32_t XmlLoadStringsFromPak(const char* virtualPath);
const char* XmlLookupString(const char* strKey);
const char* XmlLookupStringById(uint32_t id);
const char* XmlFixupText(const char* rawText);

// Compact C++ streaming indexers for large catalogs (items/client_items.xml 46MB, npcs/client_npcs.xml 16MB)
uint32_t XmlIndexItemsFromPak(const char* virtualPath);
const char* XmlLookupItemJson(uint32_t itemId);
uint32_t XmlIndexNpcsFromPak(const char* virtualPath);
const char* XmlLookupNpcJson(uint32_t npcId);

const char* XmlGetLastRootTag();
uint32_t XmlGetLastNodeCount();
uint32_t XmlGetLastDecodedFilesCount();
const char* XmlGetLastJson();
const char* XmlGetMaterialsJson();
uint32_t XmlGetMaterialCount();
uint32_t XmlGetStringCount();

} // namespace aion_wasm
