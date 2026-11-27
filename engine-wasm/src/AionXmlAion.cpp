// engine-wasm/src/AionXmlAion.cpp
// Genuine C++ parser for AION Classic 5.0 Binary XML (0x80), plain <MaterialsLibrary> XML,
// and clean-room TextEngine::FixupText / Strings.pak localization lookups.

#include "AionXmlAion.h"
#include "WebSystemPal.h"

#include <algorithm>
#include <cctype>
#include <cstdlib>
#include <cstring>
#include <sstream>

namespace aion_wasm {

namespace {

static std::string g_lastRootTag;
static uint32_t g_lastNodeCount = 0;
static uint32_t g_totalDecodedFiles = 0;
static std::string g_lastJson = "{}";
static std::vector<ExternalMaterialDesc> g_materials;
static std::string g_materialsJson = "[]";
static std::unordered_map<std::string, std::string> g_strings;
static std::unordered_map<std::string, std::string> g_stringsLower;
static std::unordered_map<uint32_t, std::string> g_stringsById;

static std::string AsciiLower(const std::string& s) {
  std::string out;
  out.reserve(s.size());
  for (unsigned char c : s) {
    out.push_back(static_cast<char>(std::tolower(c)));
  }
  return out;
}

struct CompactItemEntry {
  uint32_t id = 0;
  std::string name;
  std::string desc;
  std::string mesh;
  std::string meshChange;
  std::string equipmentSlots;
  std::string iconName;
};

struct CompactNpcEntry {
  uint32_t id = 0;
  std::string name;
  std::string desc;
  std::string dir;
  std::string mesh;
  int32_t scale = 100;
  uint32_t titleDesc = 0;
};

static std::unordered_map<uint32_t, CompactItemEntry> g_itemsById;
static std::unordered_map<uint32_t, CompactNpcEntry> g_npcsById;
static std::string g_lookupTmp;
static std::string g_fixupTmp;
static std::string g_catalogJsonTmp;

static void AppendUtf8(std::string& out, uint32_t cp) {
  if (cp < 0x80) {
    out.push_back(static_cast<char>(cp));
  } else if (cp < 0x800) {
    out.push_back(static_cast<char>(0xC0 | (cp >> 6)));
    out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
  } else if (cp < 0x10000) {
    out.push_back(static_cast<char>(0xE0 | (cp >> 12)));
    out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
    out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
  } else {
    out.push_back(static_cast<char>(0xF0 | (cp >> 18)));
    out.push_back(static_cast<char>(0x80 | ((cp >> 12) & 0x3F)));
    out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
    out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
  }
}

static void AppendJsonEscaped(std::string& out, const std::string& s) {
  out.push_back('"');
  for (unsigned char c : s) {
    switch (c) {
      case '"': out += "\\\""; break;
      case '\\': out += "\\\\"; break;
      case '\b': out += "\\b"; break;
      case '\f': out += "\\f"; break;
      case '\n': out += "\\n"; break;
      case '\r': out += "\\r"; break;
      case '\t': out += "\\t"; break;
      default:
        if (c < 0x20) {
          char buf[8];
          std::snprintf(buf, sizeof(buf), "\\u%04x", (unsigned)c);
          out += buf;
        } else {
          out.push_back(static_cast<char>(c));
        }
    }
  }
  out.push_back('"');
}

static bool ReadVarint(const uint8_t* buf, size_t len, size_t& pos, uint32_t& outVal) {
  uint32_t val = 0;
  uint32_t shift = 0;
  while (pos < len && shift <= 28) {
    uint8_t b = buf[pos++];
    val |= static_cast<uint32_t>(b & 0x7F) << shift;
    if ((b & 0x80) == 0) {
      outVal = val;
      return true;
    }
    shift += 7;
  }
  return false;
}

static std::string ReadUtf16StringFromTable(const uint8_t* tbl, size_t tblBytes, uint32_t u16Index) {
  const size_t startByte = static_cast<size_t>(u16Index) * 2;
  if (startByte + 1 >= tblBytes) return {};
  std::string res;
  size_t p = startByte;
  while (p + 1 < tblBytes) {
    uint16_t ch = static_cast<uint16_t>(tbl[p]) | (static_cast<uint16_t>(tbl[p + 1]) << 8);
    p += 2;
    if (ch == 0) break;
    if (ch >= 0xD800 && ch <= 0xDBFF && p + 1 < tblBytes) {
      uint16_t lo = static_cast<uint16_t>(tbl[p]) | (static_cast<uint16_t>(tbl[p + 1]) << 8);
      if (lo >= 0xDC00 && lo <= 0xDFFF) {
        p += 2;
        uint32_t cp = 0x10000 + (((static_cast<uint32_t>(ch - 0xD800) << 10) | (lo - 0xDC00)));
        AppendUtf8(res, cp);
        continue;
      }
    }
    AppendUtf8(res, ch);
  }
  return res;
}

static bool ParseBinXmlNode(
  const uint8_t* buf, size_t len, size_t& pos,
  const uint8_t* strTbl, size_t strTblBytes,
  BinXmlNode& outNode, uint32_t& ioCount, int depth = 0
) {
  if (depth > 96 || pos >= len) return false;
  uint32_t tagIdx = 0;
  if (!ReadVarint(buf, len, pos, tagIdx)) return false;
  if (pos >= len) return false;
  const uint8_t flags = buf[pos++];
  outNode.tag = ReadUtf16StringFromTable(strTbl, strTblBytes, tagIdx);
  ++ioCount;

  if (flags & 0x01) {
    uint32_t txtIdx = 0;
    if (!ReadVarint(buf, len, pos, txtIdx)) return false;
    outNode.text = ReadUtf16StringFromTable(strTbl, strTblBytes, txtIdx);
  }
  if (flags & 0x02) {
    uint32_t attrCount = 0;
    if (!ReadVarint(buf, len, pos, attrCount) || attrCount > 4096) return false;
    outNode.attrs.reserve(attrCount);
    for (uint32_t i = 0; i < attrCount; ++i) {
      uint32_t k = 0, v = 0;
      if (!ReadVarint(buf, len, pos, k) || !ReadVarint(buf, len, pos, v)) return false;
      outNode.attrs.emplace_back(
        ReadUtf16StringFromTable(strTbl, strTblBytes, k),
        ReadUtf16StringFromTable(strTbl, strTblBytes, v)
      );
    }
  }
  if (flags & 0x04) {
    uint32_t childCount = 0;
    if (!ReadVarint(buf, len, pos, childCount) || childCount > 65536) return false;
    outNode.children.resize(childCount);
    for (uint32_t i = 0; i < childCount; ++i) {
      if (!ParseBinXmlNode(buf, len, pos, strTbl, strTblBytes, outNode.children[i], ioCount, depth + 1)) {
        return false;
      }
    }
  }
  return true;
}

static bool ParseBinaryXmlBuffer(const uint8_t* data, size_t len, BinXmlNode& outRoot, uint32_t& outNodeCount) {
  outNodeCount = 0;
  if (!data || len < 4 || data[0] != 0x80) return false;
  size_t pos = 1;
  uint32_t strBytes = 0;
  if (!ReadVarint(data, len, pos, strBytes)) return false;
  if (pos + strBytes > len) return false;
  const uint8_t* tbl = data + pos;
  size_t treePos = pos + strBytes;
  return ParseBinXmlNode(data, len, treePos, tbl, strBytes, outRoot, outNodeCount, 0);
}

// Minimal plain XML parser (handles UTF-8 or UTF-16LE BOM plain XML like Level.pak materials.xml)
static std::string DecodePlainXmlToUtf8(const uint8_t* data, size_t len) {
  if (!data || len == 0) return {};
  if (len >= 2 && data[0] == 0xFF && data[1] == 0xFE) {
    std::string out;
    for (size_t p = 2; p + 1 < len; p += 2) {
      uint16_t ch = static_cast<uint16_t>(data[p]) | (static_cast<uint16_t>(data[p + 1]) << 8);
      if (ch && ch != 0xFEFF) AppendUtf8(out, ch);
    }
    return out;
  }
  size_t start = 0;
  if (len >= 3 && data[0] == 0xEF && data[1] == 0xBB && data[2] == 0xBF) start = 3;
  return std::string(reinterpret_cast<const char*>(data + start), len - start);
}

static bool ParsePlainXmlBuffer(const uint8_t* data, size_t len, BinXmlNode& outRoot, uint32_t& outNodeCount) {
  outNodeCount = 0;
  std::string xml = DecodePlainXmlToUtf8(data, len);
  if (xml.empty()) return false;

  std::vector<BinXmlNode> stack;
  size_t p = 0;
  const size_t n = xml.size();
  auto skipWs = [&]() {
    while (p < n && std::isspace(static_cast<unsigned char>(xml[p]))) ++p;
  };

  while (p < n) {
    size_t lt = xml.find('<', p);
    if (lt == std::string::npos) break;
    if (lt > p && !stack.empty()) {
      std::string txt = xml.substr(p, lt - p);
      bool hasNonWs = false;
      for (char ch : txt) if (!std::isspace(static_cast<unsigned char>(ch))) { hasNonWs = true; break; }
      if (hasNonWs) stack.back().text += txt;
    }
    p = lt + 1;
    if (p >= n) break;
    if (xml[p] == '?' || xml[p] == '!') {
      if (p + 2 < n && xml[p] == '!' && xml[p + 1] == '-' && xml[p + 2] == '-') {
        size_t endc = xml.find("-->", p + 3);
        p = (endc == std::string::npos) ? n : endc + 3;
      } else {
        size_t endq = xml.find('>', p);
        p = (endq == std::string::npos) ? n : endq + 1;
      }
      continue;
    }
    if (xml[p] == '/') {
      size_t gt = xml.find('>', p + 1);
      p = (gt == std::string::npos) ? n : gt + 1;
      if (stack.size() > 1) {
        BinXmlNode done = std::move(stack.back());
        stack.pop_back();
        stack.back().children.push_back(std::move(done));
      } else if (stack.size() == 1) {
        outRoot = std::move(stack.back());
        stack.pop_back();
        return true;
      }
      continue;
    }

    BinXmlNode node;
    ++outNodeCount;
    size_t tagStart = p;
    while (p < n && !std::isspace(static_cast<unsigned char>(xml[p])) && xml[p] != '>' && xml[p] != '/') ++p;
    node.tag = xml.substr(tagStart, p - tagStart);

    bool selfClose = false;
    while (p < n) {
      skipWs();
      if (p >= n) break;
      if (xml[p] == '/') {
        selfClose = true;
        size_t gt = xml.find('>', p);
        p = (gt == std::string::npos) ? n : gt + 1;
        break;
      }
      if (xml[p] == '>') {
        ++p;
        break;
      }
      size_t kStart = p;
      while (p < n && xml[p] != '=' && !std::isspace(static_cast<unsigned char>(xml[p])) && xml[p] != '>') ++p;
      std::string k = xml.substr(kStart, p - kStart);
      skipWs();
      std::string v;
      if (p < n && xml[p] == '=') {
        ++p;
        skipWs();
        if (p < n && (xml[p] == '"' || xml[p] == '\'')) {
          char q = xml[p++];
          size_t vStart = p;
          while (p < n && xml[p] != q) ++p;
          v = xml.substr(vStart, p - vStart);
          if (p < n) ++p;
        }
      }
      if (!k.empty()) node.attrs.emplace_back(std::move(k), std::move(v));
    }

    if (selfClose) {
      if (stack.empty()) {
        outRoot = std::move(node);
        return true;
      }
      stack.back().children.push_back(std::move(node));
    } else {
      stack.push_back(std::move(node));
    }
  }

  if (!stack.empty()) {
    while (stack.size() > 1) {
      BinXmlNode done = std::move(stack.back());
      stack.pop_back();
      stack.back().children.push_back(std::move(done));
    }
    outRoot = std::move(stack.back());
    return true;
  }
  return !outRoot.tag.empty();
}

static void SerializeNodeToJson(const BinXmlNode& node, std::string& out, int depth = 0, uint32_t maxNodes = 80000, uint32_t* written = nullptr) {
  uint32_t local = 0;
  if (!written) written = &local;
  (*written)++;
  out += "{\"tag\":";
  AppendJsonEscaped(out, node.tag);
  if (!node.text.empty()) {
    out += ",\"text\":";
    AppendJsonEscaped(out, node.text);
  }
  if (!node.attrs.empty()) {
    out += ",\"attrs\":{";
    for (size_t i = 0; i < node.attrs.size(); ++i) {
      if (i) out.push_back(',');
      AppendJsonEscaped(out, node.attrs[i].first);
      out.push_back(':');
      AppendJsonEscaped(out, node.attrs[i].second);
    }
    out.push_back('}');
  }
  if (!node.children.empty() && depth < 32 && *written < maxNodes) {
    out += ",\"children\":[";
    for (size_t i = 0; i < node.children.size() && *written < maxNodes; ++i) {
      if (i) out.push_back(',');
      SerializeNodeToJson(node.children[i], out, depth + 1, maxNodes, written);
    }
    out.push_back(']');
  }
  out.push_back('}');
}

static void ParseVec3Attr(const std::string& str, float out[3]) {
  std::stringstream ss(str);
  std::string item;
  int idx = 0;
  while (std::getline(ss, item, ',') && idx < 3) {
    out[idx++] = std::strtof(item.c_str(), nullptr);
  }
}

static void ExtractMaterialsRecursive(const BinXmlNode& node, const std::string& curLib) {
  std::string nextLib = curLib;
  if (node.tag == "Library") {
    for (const auto& kv : node.attrs) {
      if (kv.first == "Name" && !kv.second.empty()) nextLib = kv.second;
    }
  } else if (node.tag == "Material") {
    ExternalMaterialDesc mat;
    mat.library = curLib;
    for (const auto& kv : node.attrs) {
      if (kv.first == "Name") mat.name = kv.second;
      else if (kv.first == "Shader") mat.shader = kv.second;
      else if (kv.first == "Diffuse") ParseVec3Attr(kv.second, mat.diffuse);
      else if (kv.first == "Specular") ParseVec3Attr(kv.second, mat.specular);
      else if (kv.first == "Emissive") ParseVec3Attr(kv.second, mat.emissive);
      else if (kv.first == "Opacity") mat.opacity = std::strtof(kv.second.c_str(), nullptr);
      else if (kv.first == "AlphaTest") mat.alphaTest = std::strtof(kv.second.c_str(), nullptr);
    }
    for (const auto& ch : node.children) {
      if (ch.tag == "PublicParams") {
        mat.publicParams = ch.attrs;
      }
    }
    if (!mat.name.empty() || !mat.shader.empty()) {
      g_materials.push_back(std::move(mat));
    }
  } else if (node.tag == "material_client" || node.tag == "material") {
    ExternalMaterialDesc mat;
    mat.library = node.tag;
    for (const auto& ch : node.children) {
      if (ch.tag == "material_name") mat.name = ch.text;
      else if (ch.tag == "id") mat.shader = (node.tag == "material" ? "SurfaceMat#" : "ClientMaterial#") + ch.text;
    }
    if (!mat.name.empty()) g_materials.push_back(std::move(mat));
  }
  for (const auto& ch : node.children) {
    ExtractMaterialsRecursive(ch, nextLib);
  }
}

static void RebuildMaterialsJson() {
  std::string out = "[";
  for (size_t i = 0; i < g_materials.size(); ++i) {
    const auto& m = g_materials[i];
    if (i) out.push_back(',');
    out += "{\"library\":"; AppendJsonEscaped(out, m.library);
    out += ",\"name\":"; AppendJsonEscaped(out, m.name);
    out += ",\"shader\":"; AppendJsonEscaped(out, m.shader);
    char num[160];
    std::snprintf(
      num, sizeof(num),
      ",\"diffuse\":[%.3f,%.3f,%.3f],\"opacity\":%.3f,\"alphaTest\":%.3f",
      m.diffuse[0], m.diffuse[1], m.diffuse[2], m.opacity, m.alphaTest
    );
    out += num;
    if (!m.publicParams.empty()) {
      out += ",\"publicParams\":{";
      for (size_t j = 0; j < m.publicParams.size(); ++j) {
        if (j) out.push_back(',');
        AppendJsonEscaped(out, m.publicParams[j].first);
        out.push_back(':');
        AppendJsonEscaped(out, m.publicParams[j].second);
      }
      out.push_back('}');
    }
    out.push_back('}');
  }
  out.push_back(']');
  g_materialsJson = std::move(out);
}

static void ExtractStringsRecursive(const BinXmlNode& node, uint32_t& added) {
  if (node.tag == "string" || node.tag == "client_error_msg") {
    std::string key;
    std::string body;
    uint32_t strId = 0;
    for (const auto& ch : node.children) {
      if (ch.tag == "name") key = ch.text;
      else if (ch.tag == "body") body = ch.text;
      else if (ch.tag == "id" && !ch.text.empty()) {
        strId = static_cast<uint32_t>(std::strtoul(ch.text.c_str(), nullptr, 10));
      }
    }
    if (!key.empty()) {
      g_strings[key] = body;
      g_stringsLower[AsciiLower(key)] = body;
    }
    if (strId != 0) {
      g_stringsById[strId] = body;
    }
    if (!key.empty() || strId != 0) {
      ++added;
    }
    return;
  }
  for (const auto& ch : node.children) {
    ExtractStringsRecursive(ch, added);
  }
}

static bool EqualsAsciiLower(const std::string& s, const char* lowerLit) {
  size_t i = 0;
  for (; i < s.size() && lowerLit[i] != '\0'; ++i) {
    if (static_cast<char>(std::tolower(static_cast<unsigned char>(s[i]))) != lowerLit[i]) return false;
  }
  return i == s.size() && lowerLit[i] == '\0';
}

static bool SkipBinXmlSubtree(const uint8_t* buf, size_t len, size_t& pos, int depth = 0) {
  if (depth > 96 || pos >= len) return false;
  uint32_t tagIdx = 0;
  if (!ReadVarint(buf, len, pos, tagIdx) || pos >= len) return false;
  (void)tagIdx;
  const uint8_t flags = buf[pos++];
  if (flags & 0x01) {
    uint32_t txtIdx = 0;
    if (!ReadVarint(buf, len, pos, txtIdx)) return false;
  }
  if (flags & 0x02) {
    uint32_t attrCount = 0;
    if (!ReadVarint(buf, len, pos, attrCount) || attrCount > 4096) return false;
    for (uint32_t i = 0; i < attrCount; ++i) {
      uint32_t k = 0, v = 0;
      if (!ReadVarint(buf, len, pos, k) || !ReadVarint(buf, len, pos, v)) return false;
    }
  }
  if (flags & 0x04) {
    uint32_t childCount = 0;
    if (!ReadVarint(buf, len, pos, childCount) || childCount > 65536) return false;
    for (uint32_t i = 0; i < childCount; ++i) {
      if (!SkipBinXmlSubtree(buf, len, pos, depth + 1)) return false;
    }
  }
  return true;
}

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
      else if (EqualsAsciiLower(ch.tag, "icon_name")) item.iconName = ch.text;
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
      if (ch.text.empty()) continue;
      if (EqualsAsciiLower(ch.tag, "id")) npc.id = static_cast<uint32_t>(std::strtoul(ch.text.c_str(), nullptr, 10));
      else if (EqualsAsciiLower(ch.tag, "name")) npc.name = ch.text;
      else if (EqualsAsciiLower(ch.tag, "desc")) npc.desc = ch.text;
      else if (EqualsAsciiLower(ch.tag, "dir")) npc.dir = ch.text;
      else if (EqualsAsciiLower(ch.tag, "mesh")) npc.mesh = ch.text;
      else if (EqualsAsciiLower(ch.tag, "scale")) npc.scale = std::atoi(ch.text.c_str());
      else if (EqualsAsciiLower(ch.tag, "title_desc")) npc.titleDesc = static_cast<uint32_t>(std::strtoul(ch.text.c_str(), nullptr, 10));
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
        for (uint32_t c = 0; c < cc; ++c) {
          if (!SkipBinXmlSubtree(data, len, cur, 3)) return false;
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
        else if (EqualsAsciiLower(fTag, "icon_name")) item.iconName = std::move(val);
      } else {
        if (EqualsAsciiLower(fTag, "id")) npc.id = static_cast<uint32_t>(std::strtoul(val.c_str(), nullptr, 10));
        else if (EqualsAsciiLower(fTag, "name")) npc.name = std::move(val);
        else if (EqualsAsciiLower(fTag, "desc")) npc.desc = std::move(val);
        else if (EqualsAsciiLower(fTag, "dir")) npc.dir = std::move(val);
        else if (EqualsAsciiLower(fTag, "mesh")) npc.mesh = std::move(val);
        else if (EqualsAsciiLower(fTag, "scale")) npc.scale = std::atoi(val.c_str());
        else if (EqualsAsciiLower(fTag, "title_desc")) npc.titleDesc = static_cast<uint32_t>(std::strtoul(val.c_str(), nullptr, 10));
      }
    }
    if (wantedEntry) {
      if (isItems && item.id != 0) {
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

void XmlSystemReset() {
  g_lastRootTag.clear();
  g_lastNodeCount = 0;
  g_totalDecodedFiles = 0;
  g_lastJson = "{}";
  g_materials.clear();
  g_materialsJson = "[]";
  g_strings.clear();
  g_stringsLower.clear();
  g_stringsById.clear();
  g_itemsById.clear();
  g_npcsById.clear();
}

bool XmlDecodeFromBytes(const char* virtualName, const uint8_t* data, size_t len) {
  if (!data || len == 0) return false;
  BinXmlNode root;
  uint32_t nodes = 0;
  bool ok = (data[0] == 0x80)
    ? ParseBinaryXmlBuffer(data, len, root, nodes)
    : ParsePlainXmlBuffer(data, len, root, nodes);
  if (!ok) {
    g_lastRootTag.clear();
    g_lastNodeCount = 0;
    g_lastJson = "{}";
    return false;
  }

  g_lastRootTag = root.tag;
  g_lastNodeCount = nodes;
  ++g_totalDecodedFiles;

  std::string json;
  json.reserve(std::min<size_t>(len * 2, 131072));
  SerializeNodeToJson(root, json);
  g_lastJson = std::move(json);

  GetWebCrySystem()->GetWebLog()->Log(
    "CryXml decoded '%s' (%s, root=<%s>, nodes=%u)",
    virtualName ? virtualName : "mem.xml",
    (data[0] == 0x80) ? "0x80-BinXML" : "PlainXML",
    g_lastRootTag.c_str(),
    g_lastNodeCount
  );
  return true;
}

bool XmlDecodeFromPak(const char* virtualPath) {
  if (!virtualPath || !*virtualPath) return false;
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes) || bytes.empty()) {
    return false;
  }
  return XmlDecodeFromBytes(virtualPath, bytes.data(), bytes.size());
}

bool XmlLoadMaterialsFromPak(const char* virtualPath) {
  if (!virtualPath || !*virtualPath) return false;
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes) || bytes.empty()) {
    return false;
  }
  BinXmlNode root;
  uint32_t nodes = 0;
  bool ok = (bytes[0] == 0x80)
    ? ParseBinaryXmlBuffer(bytes.data(), bytes.size(), root, nodes)
    : ParsePlainXmlBuffer(bytes.data(), bytes.size(), root, nodes);
  if (!ok) {
    g_lastRootTag.clear();
    g_lastNodeCount = 0;
    g_lastJson = "{}";
    return false;
  }

  const size_t before = g_materials.size();
  ExtractMaterialsRecursive(root, "");
  RebuildMaterialsJson();
  GetWebCrySystem()->GetWebLog()->Log(
    "CryXml loaded materials from '%s': +%u entries (total=%u)",
    virtualPath, static_cast<unsigned>(g_materials.size() - before), static_cast<unsigned>(g_materials.size())
  );
  return true;
}

uint32_t XmlLoadStringsFromPak(const char* virtualPath) {
  if (!virtualPath || !*virtualPath) return 0;
  std::vector<std::vector<uint8_t>> layerBuffers;
  if (!GetWebCrySystem()->GetWebPak()->ReadAllEntryLayers(virtualPath, layerBuffers) || layerBuffers.empty()) {
    return 0;
  }

  uint32_t added = 0;
  for (const auto& bytes : layerBuffers) {
    if (bytes.empty()) continue;
    BinXmlNode root;
    uint32_t nodes = 0;
    const bool ok = (bytes[0] == 0x80)
      ? ParseBinaryXmlBuffer(bytes.data(), bytes.size(), root, nodes)
      : ParsePlainXmlBuffer(bytes.data(), bytes.size(), root, nodes);
    if (ok) {
      ExtractStringsRecursive(root, added);
    }
  }
  GetWebCrySystem()->GetWebLog()->Log(
    "CryXml indexed Strings '%s' (%u layers): +%u (total=%u)",
    virtualPath, static_cast<unsigned>(layerBuffers.size()), added, static_cast<unsigned>(g_strings.size())
  );
  return added;
}

const char* XmlLookupString(const char* strKey) {
  if (!strKey || !*strKey) return "";
  auto it = g_strings.find(strKey);
  if (it != g_strings.end()) {
    g_lookupTmp = it->second;
    return g_lookupTmp.c_str();
  }
  auto itLow = g_stringsLower.find(AsciiLower(strKey));
  if (itLow != g_stringsLower.end()) {
    g_lookupTmp = itLow->second;
    return g_lookupTmp.c_str();
  }
  return strKey;
}

const char* XmlLookupStringById(uint32_t id) {
  if (id == 0) return "";
  auto it = g_stringsById.find(id);
  if (it != g_stringsById.end()) {
    g_lookupTmp = it->second;
    return g_lookupTmp.c_str();
  }
  return "";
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
  out += ",\"iconName\":"; AppendJsonEscaped(out, e.iconName);
  out.push_back('}');
  g_catalogJsonTmp = std::move(out);
  return g_catalogJsonTmp.c_str();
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
  out += ",\"scale\":" + std::to_string(e.scale);
  out += ",\"titleDesc\":" + std::to_string(e.titleDesc);
  out.push_back('}');
  g_catalogJsonTmp = std::move(out);
  return g_catalogJsonTmp.c_str();
}

// Clean-room implementation inspired by TextEngine.dll FixupText:
// Resolves string keys, strips/normalizes AION rich-text tags such as [%web:url;label],
// [color:...]...[/color], [br], etc.
const char* XmlFixupText(const char* rawText) {
  if (!rawText) return "";
  std::string src = XmlLookupString(rawText);
  std::string out;
  out.reserve(src.size());

  for (size_t i = 0; i < src.size();) {
    if (src[i] == '[') {
      size_t close = src.find(']', i);
      if (close != std::string::npos) {
        std::string tag = src.substr(i + 1, close - i - 1);
        if (tag == "br" || tag == "BR") {
          out.push_back('\n');
          i = close + 1;
          continue;
        }
        if (tag.rfind("%web:", 0) == 0) {
          size_t semi = tag.find(';');
          if (semi != std::string::npos) {
            out += tag.substr(semi + 1);
          } else {
            out += tag.substr(5);
          }
          i = close + 1;
          continue;
        }
        if (tag.rfind("color:", 0) == 0 || tag == "/color" || tag.rfind("font:", 0) == 0 || tag == "/font") {
          i = close + 1;
          continue;
        }
      }
    }
    out.push_back(src[i++]);
  }
  g_fixupTmp = std::move(out);
  return g_fixupTmp.c_str();
}

const char* XmlGetLastRootTag() { return g_lastRootTag.c_str(); }
uint32_t XmlGetLastNodeCount() { return g_lastNodeCount; }
uint32_t XmlGetLastDecodedFilesCount() { return g_totalDecodedFiles; }
const char* XmlGetLastJson() { return g_lastJson.c_str(); }
const char* XmlGetMaterialsJson() { return g_materialsJson.c_str(); }
uint32_t XmlGetMaterialCount() { return static_cast<uint32_t>(g_materials.size()); }
uint32_t XmlGetStringCount() { return static_cast<uint32_t>(g_strings.size()); }

} // namespace aion_wasm
