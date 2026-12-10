// engine/src/data/AionXmlCatalogStream.cpp
// Zero-copy streaming 0x80 XML catalog traversal and compact item/NPC indexers.
#include "AionXmlInternal.h"
#include "WebSystemPal.h"
#include <cstdlib>
#include <cstring>

namespace aion_wasm {
using namespace xml_detail;

namespace {
static void ExtractItemFromNodeTree(const BinXmlNode& node, uint32_t& indexed) {
  if (EqualsAsciiLower(node.tag, "client_item") || EqualsAsciiLower(node.tag, "item")) {
    CompactItemEntry item;
    for (const auto& ch : node.children) {
      if (ch.text.empty()) continue;
      if (EqualsAsciiLower(ch.tag, "id")) item.id = static_cast<uint32_t>(std::strtoul(ch.text.c_str(), nullptr, 10));
      else if (EqualsAsciiLower(ch.tag, "name")) item.name = ch.text;
      else if (EqualsAsciiLower(ch.tag, "desc")) item.desc = ch.text;
      else if (EqualsAsciiLower(ch.tag, "mesh")) item.mesh = ch.text;
      else if (EqualsAsciiLower(ch.tag, "mesh_change")) item.meshChange = ch.text;
      else if (EqualsAsciiLower(ch.tag, "equipment_slots")) item.equipmentSlots = ch.text;
      else if (EqualsAsciiLower(ch.tag, "weapon_type")) item.weaponType = ch.text;
      else if (EqualsAsciiLower(ch.tag, "icon_name")) item.iconName = ch.text;
      else if (EqualsAsciiLower(ch.tag, "default_color_m")) item.defaultColorM = ch.text;
      else if (EqualsAsciiLower(ch.tag, "default_color_f")) item.defaultColorF = ch.text;
    }
    if (item.id != 0) {
      g_itemsById[item.id] = std::move(item);
      ++indexed;
    }
    return;
  }
  for (const auto& ch : node.children) {
    ExtractItemFromNodeTree(ch, indexed);
  }
}

static void ExtractNpcFromNodeTree(const BinXmlNode& node, uint32_t& indexed) {
  if (EqualsAsciiLower(node.tag, "npc_client")) {
    CompactNpcEntry npc;
    for (const auto& ch : node.children) {
      if (EqualsAsciiLower(ch.tag, "appearance")) {
        for (const auto& ap : ch.children) {
          if (ap.text.empty()) continue;
          if (EqualsAsciiLower(ap.tag, "pc_type")) npc.pcType = ap.text;
          else if (EqualsAsciiLower(ap.tag, "face_type")) npc.faceType = static_cast<uint16_t>(std::strtoul(ap.text.c_str(), nullptr, 10));
          else if (EqualsAsciiLower(ap.tag, "hair_type")) npc.hairType = static_cast<uint16_t>(std::strtoul(ap.text.c_str(), nullptr, 10));
          else if (EqualsAsciiLower(ap.tag, "face_color")) npc.faceColor = ap.text;
          else if (EqualsAsciiLower(ap.tag, "hair_color")) npc.hairColor = ap.text;
        }
        continue;
      }
      if (EqualsAsciiLower(ch.tag, "visible_equipments")) {
        for (const auto& eq : ch.children) {
          if (!eq.tag.empty() && !eq.text.empty()) npc.equipNames.emplace_back(AsciiLower(eq.tag), eq.text);
        }
        continue;
      }
      if (ch.text.empty()) continue;
      if (EqualsAsciiLower(ch.tag, "id")) npc.id = static_cast<uint32_t>(std::strtoul(ch.text.c_str(), nullptr, 10));
      else if (EqualsAsciiLower(ch.tag, "name")) npc.name = ch.text;
      else if (EqualsAsciiLower(ch.tag, "desc")) npc.desc = ch.text;
      else if (EqualsAsciiLower(ch.tag, "dir")) npc.dir = ch.text;
      else if (EqualsAsciiLower(ch.tag, "mesh")) npc.mesh = ch.text;
      else if (EqualsAsciiLower(ch.tag, "ui_type")) npc.uiType = ch.text;
      else if (EqualsAsciiLower(ch.tag, "cursor_type")) npc.cursorType = ch.text;
      else if (EqualsAsciiLower(ch.tag, "npc_function_type")) npc.npcFunctionType = ch.text;
      else if (EqualsAsciiLower(ch.tag, "npc_rating") || EqualsAsciiLower(ch.tag, "rating") || EqualsAsciiLower(ch.tag, "rank")) npc.rating = ch.text;
      else if (EqualsAsciiLower(ch.tag, "race_type") || EqualsAsciiLower(ch.tag, "race")) npc.race = ch.text;
      else if (EqualsAsciiLower(ch.tag, "scale")) npc.scale = std::atoi(ch.text.c_str());
      else if (EqualsAsciiLower(ch.tag, "title_desc")) {
        npc.titleDesc = static_cast<uint32_t>(std::strtoul(ch.text.c_str(), nullptr, 10));
        if (npc.titleDesc == 0) npc.titleKey = ch.text;
      } else if (EqualsAsciiLower(ch.tag, "npc_title")) npc.titleKey = ch.text;
    }
    if (npc.id != 0) {
      g_npcsById[npc.id] = std::move(npc);
      ++indexed;
    }
    return;
  }
  for (const auto& ch : node.children) {
    ExtractNpcFromNodeTree(ch, indexed);
  }
}

static bool StreamIndexBinXmlCatalog(const uint8_t* data, size_t len, bool isItems, uint32_t& outIndexed) {
  outIndexed = 0;
  if (!data || len < 4 || data[0] != 0x80) return false;
  size_t pos = 1;
  uint32_t strBytes = 0;
  if (!ReadVarint(data, len, pos, strBytes) || pos + strBytes > len) return false;
  const uint8_t* tbl = data + pos;
  size_t cur = pos + strBytes;

  uint32_t rootTagIdx = 0;
  if (!ReadVarint(data, len, cur, rootTagIdx) || cur >= len) return false;
  (void)rootTagIdx;
  const uint8_t rootFlags = data[cur++];
  if (rootFlags & 0x01) { uint32_t t = 0; if (!ReadVarint(data, len, cur, t)) return false; }
  if (rootFlags & 0x02) {
    uint32_t ac = 0;
    if (!ReadVarint(data, len, cur, ac) || ac > 4096) return false;
    for (uint32_t i = 0; i < ac; ++i) {
      uint32_t k = 0, v = 0;
      if (!ReadVarint(data, len, cur, k) || !ReadVarint(data, len, cur, v)) return false;
    }
  }
  if (!(rootFlags & 0x04)) return true;

  uint32_t entryCount = 0;
  if (!ReadVarint(data, len, cur, entryCount)) return false;
  for (uint32_t ei = 0; ei < entryCount && cur < len; ++ei) {
    uint32_t entryTagIdx = 0;
    if (!ReadVarint(data, len, cur, entryTagIdx) || cur >= len) return false;
    const uint8_t entryFlags = data[cur++];
    const std::string entryTag = ReadUtf16StringFromTable(tbl, strBytes, entryTagIdx);
    const bool wantedEntry = isItems
      ? (EqualsAsciiLower(entryTag, "client_item") || EqualsAsciiLower(entryTag, "item"))
      : EqualsAsciiLower(entryTag, "npc_client");

    if (entryFlags & 0x01) { uint32_t t = 0; if (!ReadVarint(data, len, cur, t)) return false; }
    if (entryFlags & 0x02) {
      uint32_t ac = 0;
      if (!ReadVarint(data, len, cur, ac) || ac > 4096) return false;
      for (uint32_t i = 0; i < ac; ++i) {
        uint32_t k = 0, v = 0;
        if (!ReadVarint(data, len, cur, k) || !ReadVarint(data, len, cur, v)) return false;
      }
    }
    if (!(entryFlags & 0x04)) continue;

    uint32_t fieldCount = 0;
    if (!ReadVarint(data, len, cur, fieldCount)) return false;
    CompactItemEntry item;
    CompactNpcEntry npc;
    for (uint32_t fi = 0; fi < fieldCount && cur < len; ++fi) {
      uint32_t fTagIdx = 0;
      if (!ReadVarint(data, len, cur, fTagIdx) || cur >= len) return false;
      const uint8_t fFlags = data[cur++];
      std::string val;
      if (fFlags & 0x01) {
        uint32_t txtIdx = 0;
        if (!ReadVarint(data, len, cur, txtIdx)) return false;
        if (wantedEntry) val = ReadUtf16StringFromTable(tbl, strBytes, txtIdx);
      }
      if (fFlags & 0x02) {
        uint32_t ac = 0;
        if (!ReadVarint(data, len, cur, ac) || ac > 4096) return false;
        for (uint32_t a = 0; a < ac; ++a) {
          uint32_t k = 0, v = 0;
          if (!ReadVarint(data, len, cur, k) || !ReadVarint(data, len, cur, v)) return false;
        }
      }
      if (fFlags & 0x04) {
        uint32_t cc = 0;
        if (!ReadVarint(data, len, cur, cc)) return false;
        const std::string subParent = (wantedEntry && !isItems) ? ReadUtf16StringFromTable(tbl, strBytes, fTagIdx) : std::string();
        const bool wantAppearance = !subParent.empty() && EqualsAsciiLower(subParent, "appearance");
        const bool wantEquips = !subParent.empty() && EqualsAsciiLower(subParent, "visible_equipments");
        if (wantAppearance || wantEquips) {
          for (uint32_t c = 0; c < cc && cur < len; ++c) {
            uint32_t cTagIdx = 0;
            if (!ReadVarint(data, len, cur, cTagIdx) || cur >= len) return false;
            const uint8_t cFlags = data[cur++];
            std::string cVal;
            if (cFlags & 0x01) {
              uint32_t cTxtIdx = 0;
              if (!ReadVarint(data, len, cur, cTxtIdx)) return false;
              cVal = ReadUtf16StringFromTable(tbl, strBytes, cTxtIdx);
            }
            if (cFlags & 0x02) {
              uint32_t cac = 0;
              if (!ReadVarint(data, len, cur, cac) || cac > 4096) return false;
              for (uint32_t a = 0; a < cac; ++a) {
                uint32_t k = 0, v = 0;
                if (!ReadVarint(data, len, cur, k) || !ReadVarint(data, len, cur, v)) return false;
              }
            }
            if (cFlags & 0x04) {
              uint32_t gcc = 0;
              if (!ReadVarint(data, len, cur, gcc)) return false;
              for (uint32_t g = 0; g < gcc; ++g) {
                if (!SkipBinXmlSubtree(data, len, cur, 4)) return false;
              }
            }
            if (cVal.empty()) continue;
            const std::string cTag = ReadUtf16StringFromTable(tbl, strBytes, cTagIdx);
            if (wantAppearance) {
              if (EqualsAsciiLower(cTag, "pc_type")) npc.pcType = std::move(cVal);
              else if (EqualsAsciiLower(cTag, "face_type")) npc.faceType = static_cast<uint16_t>(std::strtoul(cVal.c_str(), nullptr, 10));
              else if (EqualsAsciiLower(cTag, "hair_type")) npc.hairType = static_cast<uint16_t>(std::strtoul(cVal.c_str(), nullptr, 10));
              else if (EqualsAsciiLower(cTag, "face_color")) npc.faceColor = std::move(cVal);
              else if (EqualsAsciiLower(cTag, "hair_color")) npc.hairColor = std::move(cVal);
            } else {
              npc.equipNames.emplace_back(AsciiLower(cTag), std::move(cVal));
            }
          }
        } else {
          for (uint32_t c = 0; c < cc; ++c) {
            if (!SkipBinXmlSubtree(data, len, cur, 3)) return false;
          }
        }
      }
      if (!wantedEntry || val.empty()) continue;
      const std::string fTag = ReadUtf16StringFromTable(tbl, strBytes, fTagIdx);
      if (isItems) {
        if (EqualsAsciiLower(fTag, "id")) item.id = static_cast<uint32_t>(std::strtoul(val.c_str(), nullptr, 10));
        else if (EqualsAsciiLower(fTag, "name")) item.name = std::move(val);
        else if (EqualsAsciiLower(fTag, "desc")) item.desc = std::move(val);
        else if (EqualsAsciiLower(fTag, "mesh")) item.mesh = std::move(val);
        else if (EqualsAsciiLower(fTag, "mesh_change")) item.meshChange = std::move(val);
        else if (EqualsAsciiLower(fTag, "equipment_slots")) item.equipmentSlots = std::move(val);
        else if (EqualsAsciiLower(fTag, "weapon_type")) item.weaponType = std::move(val);
        else if (EqualsAsciiLower(fTag, "armor_type")) item.armorType = std::move(val);
        else if (EqualsAsciiLower(fTag, "item_type")) item.itemType = std::move(val);
        else if (EqualsAsciiLower(fTag, "quality")) item.quality = std::move(val);
        else if (EqualsAsciiLower(fTag, "icon_name")) item.iconName = std::move(val);
        else if (EqualsAsciiLower(fTag, "default_color_m")) item.defaultColorM = std::move(val);
        else if (EqualsAsciiLower(fTag, "default_color_f")) item.defaultColorF = std::move(val);
        else if (EqualsAsciiLower(fTag, "fx_name") || EqualsAsciiLower(fTag, "equip_fx")) item.fxName = std::move(val);
        else if (EqualsAsciiLower(fTag, "blade_fx")) item.bladeFx = std::move(val);
        else if (EqualsAsciiLower(fTag, "level")) item.level = static_cast<uint32_t>(std::strtoul(val.c_str(), nullptr, 10));
        else if (EqualsAsciiLower(fTag, "price")) item.price = static_cast<uint64_t>(std::strtoull(val.c_str(), nullptr, 10));
        else if (EqualsAsciiLower(fTag, "max_stack_count")) item.maxStackCount = std::max<uint32_t>(1u, static_cast<uint32_t>(std::strtoul(val.c_str(), nullptr, 10)));
        else if (EqualsAsciiLower(fTag, "min_damage")) item.minDamage = static_cast<uint32_t>(std::strtoul(val.c_str(), nullptr, 10));
        else if (EqualsAsciiLower(fTag, "max_damage")) item.maxDamage = static_cast<uint32_t>(std::strtoul(val.c_str(), nullptr, 10));
        else if (EqualsAsciiLower(fTag, "physical_defend")) item.physicalDefend = static_cast<uint32_t>(std::strtoul(val.c_str(), nullptr, 10));
        else if (EqualsAsciiLower(fTag, "magical_resist")) item.magicalResist = static_cast<uint32_t>(std::strtoul(val.c_str(), nullptr, 10));
        else if (EqualsAsciiLower(fTag, "lore")) item.lore = EqualsAsciiLower(val, "true") ? 1 : 0;
        else if (EqualsAsciiLower(fTag, "can_exchange")) item.canExchange = EqualsAsciiLower(val, "false") ? 0 : 1;
        else if (EqualsAsciiLower(fTag, "can_sell_to_npc")) item.canSellToNpc = EqualsAsciiLower(val, "false") ? 0 : 1;
      } else {
        if (EqualsAsciiLower(fTag, "id")) npc.id = static_cast<uint32_t>(std::strtoul(val.c_str(), nullptr, 10));
        else if (EqualsAsciiLower(fTag, "name")) npc.name = std::move(val);
        else if (EqualsAsciiLower(fTag, "desc")) npc.desc = std::move(val);
        else if (EqualsAsciiLower(fTag, "dir")) npc.dir = std::move(val);
        else if (EqualsAsciiLower(fTag, "mesh")) npc.mesh = std::move(val);
        else if (EqualsAsciiLower(fTag, "ui_type")) npc.uiType = std::move(val);
        else if (EqualsAsciiLower(fTag, "cursor_type")) npc.cursorType = std::move(val);
        else if (EqualsAsciiLower(fTag, "npc_function_type")) npc.npcFunctionType = std::move(val);
        else if (EqualsAsciiLower(fTag, "npc_rating") || EqualsAsciiLower(fTag, "rating") || EqualsAsciiLower(fTag, "rank")) npc.rating = std::move(val);
        else if (EqualsAsciiLower(fTag, "race_type") || EqualsAsciiLower(fTag, "race")) npc.race = std::move(val);
        else if (EqualsAsciiLower(fTag, "scale")) npc.scale = std::atoi(val.c_str());
        else if (EqualsAsciiLower(fTag, "title_desc")) {
          npc.titleDesc = static_cast<uint32_t>(std::strtoul(val.c_str(), nullptr, 10));
          if (npc.titleDesc == 0) npc.titleKey = std::move(val);
        } else if (EqualsAsciiLower(fTag, "npc_title")) npc.titleKey = std::move(val);
      }
    }
    if (wantedEntry) {
      if (isItems && item.id != 0) {
        if (!item.name.empty()) g_itemIdByLowerName[AsciiLower(item.name)] = item.id;
        g_itemsById[item.id] = std::move(item);
        ++outIndexed;
      } else if (!isItems && npc.id != 0) {
        g_npcsById[npc.id] = std::move(npc);
        ++outIndexed;
      }
    }
  }
  return true;
}

} // namespace

static bool EmitPlainCatalogEntries(
  const BinXmlNode& node,
  const std::function<bool(const std::string& entryTag)>& matchTag,
  const std::function<void(const std::string& entryTag, const std::vector<std::pair<std::string, std::string>>& flatFields, const BinXmlNode* nestedNode)>& onEntry
) {
  if (matchTag(node.tag)) {
    std::vector<std::pair<std::string, std::string>> fields;
    fields.reserve(node.children.size() + node.attrs.size());
    for (const auto& kv : node.attrs) fields.emplace_back(kv.first, kv.second);
    for (const auto& ch : node.children) fields.emplace_back(ch.tag, ch.text);
    onEntry(node.tag, fields, &node);
    return true;
  }
  for (const auto& ch : node.children) {
    EmitPlainCatalogEntries(ch, matchTag, onEntry);
  }
  return true;
}

bool XmlStreamTopEntriesFromPak(
  const char* virtualPath,
  const std::function<bool(const std::string& entryTag)>& matchTag,
  const std::function<void(const std::string& entryTag, const std::vector<std::pair<std::string, std::string>>& flatFields, const BinXmlNode* nestedNode)>& onEntry,
  bool parseNestedChildren
) {
  if (!virtualPath || !*virtualPath || !matchTag || !onEntry) return false;
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes) || bytes.empty()) return false;
  const uint8_t* data = bytes.data();
  const size_t len = bytes.size();

  if (data[0] != 0x80) {
    BinXmlNode root;
    uint32_t nodes = 0;
    if (!ParsePlainXmlBuffer(data, len, root, nodes)) return false;
    EmitPlainCatalogEntries(root, matchTag, onEntry);
    return true;
  }

  if (len < 4) return false;
  size_t pos = 1;
  uint32_t strBytes = 0;
  if (!ReadVarint(data, len, pos, strBytes) || pos + strBytes > len) return false;
  const uint8_t* tbl = data + pos;
  size_t cur = pos + strBytes;

  uint32_t rootTagIdx = 0;
  if (!ReadVarint(data, len, cur, rootTagIdx) || cur >= len) return false;
  (void)rootTagIdx;
  const uint8_t rootFlags = data[cur++];
  if (rootFlags & 0x01) { uint32_t t = 0; if (!ReadVarint(data, len, cur, t)) return false; }
  if (rootFlags & 0x02) {
    uint32_t ac = 0;
    if (!ReadVarint(data, len, cur, ac) || ac > 4096) return false;
    for (uint32_t i = 0; i < ac; ++i) {
      uint32_t k = 0, v = 0;
      if (!ReadVarint(data, len, cur, k) || !ReadVarint(data, len, cur, v)) return false;
    }
  }
  if (!(rootFlags & 0x04)) return true;

  uint32_t entryCount = 0;
  if (!ReadVarint(data, len, cur, entryCount)) return false;
  std::vector<std::pair<std::string, std::string>> fields;

  for (uint32_t ei = 0; ei < entryCount && cur < len; ++ei) {
    if (parseNestedChildren) {
      size_t saved = cur;
      uint32_t entryTagIdx = 0;
      if (!ReadVarint(data, len, cur, entryTagIdx) || cur >= len) return false;
      const std::string entryTag = ReadUtf16StringFromTable(tbl, strBytes, entryTagIdx);
      if (matchTag(entryTag)) {
        cur = saved;
        BinXmlNode entryNode;
        uint32_t cnt = 0;
        if (!ParseBinXmlNode(data, len, cur, tbl, strBytes, entryNode, cnt, 1)) return false;
        fields.clear();
        fields.reserve(entryNode.children.size() + entryNode.attrs.size());
        for (const auto& kv : entryNode.attrs) fields.emplace_back(kv.first, kv.second);
        for (const auto& ch : entryNode.children) fields.emplace_back(ch.tag, ch.text);
        onEntry(entryTag, fields, &entryNode);
      } else {
        cur = saved;
        if (!SkipBinXmlSubtree(data, len, cur, 1)) return false;
      }
      continue;
    }

    uint32_t entryTagIdx = 0;
    if (!ReadVarint(data, len, cur, entryTagIdx) || cur >= len) return false;
    const uint8_t entryFlags = data[cur++];
    const std::string entryTag = ReadUtf16StringFromTable(tbl, strBytes, entryTagIdx);
    const bool wantedEntry = matchTag(entryTag);
    fields.clear();

    if (entryFlags & 0x01) { uint32_t t = 0; if (!ReadVarint(data, len, cur, t)) return false; }
    if (entryFlags & 0x02) {
      uint32_t ac = 0;
      if (!ReadVarint(data, len, cur, ac) || ac > 4096) return false;
      for (uint32_t i = 0; i < ac; ++i) {
        uint32_t k = 0, v = 0;
        if (!ReadVarint(data, len, cur, k) || !ReadVarint(data, len, cur, v)) return false;
        if (wantedEntry) {
          fields.emplace_back(ReadUtf16StringFromTable(tbl, strBytes, k), ReadUtf16StringFromTable(tbl, strBytes, v));
        }
      }
    }
    if (!(entryFlags & 0x04)) {
      if (wantedEntry && !fields.empty()) onEntry(entryTag, fields, nullptr);
      continue;
    }

    uint32_t fieldCount = 0;
    if (!ReadVarint(data, len, cur, fieldCount)) return false;
    if (wantedEntry) fields.reserve(fieldCount);
    for (uint32_t fi = 0; fi < fieldCount && cur < len; ++fi) {
      uint32_t fTagIdx = 0;
      if (!ReadVarint(data, len, cur, fTagIdx) || cur >= len) return false;
      const uint8_t fFlags = data[cur++];
      std::string val;
      if (fFlags & 0x01) {
        uint32_t txtIdx = 0;
        if (!ReadVarint(data, len, cur, txtIdx)) return false;
        if (wantedEntry) val = ReadUtf16StringFromTable(tbl, strBytes, txtIdx);
      }
      if (fFlags & 0x02) {
        uint32_t ac = 0;
        if (!ReadVarint(data, len, cur, ac) || ac > 4096) return false;
        for (uint32_t a = 0; a < ac; ++a) {
          uint32_t k = 0, v = 0;
          if (!ReadVarint(data, len, cur, k) || !ReadVarint(data, len, cur, v)) return false;
        }
      }
      if (fFlags & 0x04) {
        uint32_t cc = 0;
        if (!ReadVarint(data, len, cur, cc)) return false;
        for (uint32_t c = 0; c < cc; ++c) {
          if (!SkipBinXmlSubtree(data, len, cur, 3)) return false;
        }
      }
      if (wantedEntry && !val.empty()) {
        fields.emplace_back(ReadUtf16StringFromTable(tbl, strBytes, fTagIdx), std::move(val));
      }
    }
    if (wantedEntry) onEntry(entryTag, fields, nullptr);
  }
  return true;
}


uint32_t XmlIndexItemsFromPak(const char* virtualPath) {
  if (!virtualPath || !*virtualPath) return 0;
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes) || bytes.empty()) return 0;
  uint32_t indexed = 0;
  if (bytes[0] == 0x80) {
    StreamIndexBinXmlCatalog(bytes.data(), bytes.size(), true, indexed);
  } else {
    BinXmlNode root;
    uint32_t nodes = 0;
    if (ParsePlainXmlBuffer(bytes.data(), bytes.size(), root, nodes)) {
      ExtractItemFromNodeTree(root, indexed);
    }
  }
  GetWebCrySystem()->GetWebLog()->Log(
    "CryXml indexed Items '%s': +%u (total=%u)",
    virtualPath, indexed, static_cast<unsigned>(g_itemsById.size())
  );
  return indexed;
}

const char* XmlLookupItemJson(uint32_t itemId) {
  auto it = g_itemsById.find(itemId);
  if (it == g_itemsById.end()) return "";
  const auto& e = it->second;
  std::string out = "{\"id\":" + std::to_string(e.id);
  out += ",\"name\":"; AppendJsonEscaped(out, e.name);
  out += ",\"desc\":"; AppendJsonEscaped(out, e.desc);
  out += ",\"mesh\":"; AppendJsonEscaped(out, e.mesh);
  out += ",\"meshChange\":"; AppendJsonEscaped(out, e.meshChange);
  out += ",\"equipmentSlots\":"; AppendJsonEscaped(out, e.equipmentSlots);
  out += ",\"weaponType\":"; AppendJsonEscaped(out, e.weaponType);
  out += ",\"armorType\":"; AppendJsonEscaped(out, e.armorType);
  out += ",\"itemType\":"; AppendJsonEscaped(out, e.itemType);
  out += ",\"quality\":"; AppendJsonEscaped(out, e.quality);
  out += ",\"iconName\":"; AppendJsonEscaped(out, e.iconName);
  if (!e.defaultColorM.empty() && e.defaultColorM != "0") {
    out += ",\"defaultColorM\":"; AppendJsonEscaped(out, e.defaultColorM);
  }
  if (!e.defaultColorF.empty() && e.defaultColorF != "0") {
    out += ",\"defaultColorF\":"; AppendJsonEscaped(out, e.defaultColorF);
  }
  if (!e.fxName.empty()) { out += ",\"fxName\":"; AppendJsonEscaped(out, e.fxName); }
  if (!e.bladeFx.empty()) { out += ",\"bladeFx\":"; AppendJsonEscaped(out, e.bladeFx); }
  out += ",\"level\":" + std::to_string(e.level);
  out += ",\"price\":" + std::to_string(e.price);
  out += ",\"maxStackCount\":" + std::to_string(e.maxStackCount);
  out += ",\"minDamage\":" + std::to_string(e.minDamage);
  out += ",\"maxDamage\":" + std::to_string(e.maxDamage);
  out += ",\"physicalDefend\":" + std::to_string(e.physicalDefend);
  out += ",\"magicalResist\":" + std::to_string(e.magicalResist);
  out += ",\"lore\":" + std::string(e.lore ? "true" : "false");
  out += ",\"canExchange\":" + std::string(e.canExchange ? "true" : "false");
  out += ",\"canSellToNpc\":" + std::string(e.canSellToNpc ? "true" : "false");
  out.push_back('}');
  g_catalogJsonTmp = std::move(out);
  return g_catalogJsonTmp.c_str();
}

const char* XmlLookupItemByNameJson(const char* itemName) {
  if (!itemName || !*itemName) return "";
  auto it = g_itemIdByLowerName.find(AsciiLower(itemName));
  if (it == g_itemIdByLowerName.end()) return "";
  return XmlLookupItemJson(it->second);
}

uint32_t XmlIndexNpcsFromPak(const char* virtualPath) {
  if (!virtualPath || !*virtualPath) return 0;
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes) || bytes.empty()) return 0;
  uint32_t indexed = 0;
  if (bytes[0] == 0x80) {
    StreamIndexBinXmlCatalog(bytes.data(), bytes.size(), false, indexed);
  } else {
    BinXmlNode root;
    uint32_t nodes = 0;
    if (ParsePlainXmlBuffer(bytes.data(), bytes.size(), root, nodes)) {
      ExtractNpcFromNodeTree(root, indexed);
    }
  }
  GetWebCrySystem()->GetWebLog()->Log(
    "CryXml indexed NPCs '%s': +%u (total=%u)",
    virtualPath, indexed, static_cast<unsigned>(g_npcsById.size())
  );
  return indexed;
}

const char* XmlLookupNpcJson(uint32_t npcId) {
  auto it = g_npcsById.find(npcId);
  if (it == g_npcsById.end()) return "";
  const auto& e = it->second;
  std::string out = "{\"id\":" + std::to_string(e.id);
  out += ",\"name\":"; AppendJsonEscaped(out, e.name);
  out += ",\"desc\":"; AppendJsonEscaped(out, e.desc);
  out += ",\"dir\":"; AppendJsonEscaped(out, e.dir);
  out += ",\"mesh\":"; AppendJsonEscaped(out, e.mesh);
  out += ",\"uiType\":"; AppendJsonEscaped(out, e.uiType);
  out += ",\"cursorType\":"; AppendJsonEscaped(out, e.cursorType);
  if (!e.npcFunctionType.empty()) { out += ",\"npcFunctionType\":"; AppendJsonEscaped(out, e.npcFunctionType); }
  if (!e.rating.empty()) { out += ",\"rating\":"; AppendJsonEscaped(out, e.rating); }
  if (!e.race.empty()) { out += ",\"race\":"; AppendJsonEscaped(out, e.race); }
  if (!e.titleKey.empty()) { out += ",\"titleKey\":"; AppendJsonEscaped(out, e.titleKey); }
  out += ",\"scale\":" + std::to_string(e.scale);
  out += ",\"titleDesc\":" + std::to_string(e.titleDesc);
  if (!e.pcType.empty()) {
    out += ",\"pcType\":"; AppendJsonEscaped(out, e.pcType);
    out += ",\"faceType\":" + std::to_string(e.faceType);
    out += ",\"hairType\":" + std::to_string(e.hairType);
    if (!e.faceColor.empty()) { out += ",\"faceColor\":"; AppendJsonEscaped(out, e.faceColor); }
    if (!e.hairColor.empty()) { out += ",\"hairColor\":"; AppendJsonEscaped(out, e.hairColor); }
  }
  if (!e.equipNames.empty()) {
    out += ",\"equipments\":{";
    for (size_t i = 0; i < e.equipNames.size(); ++i) {
      if (i > 0) out.push_back(',');
      AppendJsonEscaped(out, e.equipNames[i].first);
      out.push_back(':');
      AppendJsonEscaped(out, e.equipNames[i].second);
    }
    out.push_back('}');
  }
  out.push_back('}');
  g_catalogJsonTmp = std::move(out);
  return g_catalogJsonTmp.c_str();
}

} // namespace aion_wasm
