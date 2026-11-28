// engine-wasm/src/PathAndSkillAion.cpp
// Etapa 6: CPathFileReader (.pth + LoS + .seq CryMovie spline evaluator) &
// SkillGraph / ChainGraph combo graph integrated with ClientCatalogsAion.

#include "PathAndSkillAion.h"
#include "AionXmlAion.h"
#include "ClientCatalogsAion.h"
#include "WebSystemPal.h"

#include <algorithm>
#include <cctype>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <unordered_map>

namespace aion_wasm {

namespace {

struct Vec3F {
  float x = 0.0f;
  float y = 0.0f;
  float z = 0.0f;
};

struct ObstacleBox {
  Vec3F minB;
  Vec3F maxB;
};

struct SeqPosKey {
  float timeSec = 0.0f;
  float x = 0.0f;
  float y = 0.0f;
  float z = 0.0f;
};

struct SeqRotKey {
  float timeSec = 0.0f;
  float qx = 0.0f;
  float qy = 0.0f;
  float qz = 0.0f;
  float qw = 1.0f;
};

static uint32_t g_pathMagic = 0;
static uint32_t g_pathVersion = 0;
static uint32_t g_pathSecX = 0;
static uint32_t g_pathSecY = 0;
static float g_pathBaseScale = 1.0f;
static std::vector<ObstacleBox> g_obstacles;
static std::string g_pathJsonTmp;

static float g_seqDurationSec = 0.0f;
static std::string g_seqName;
static std::vector<SeqPosKey> g_seqPosKeys;
static std::vector<SeqRotKey> g_seqRotKeys;
static std::string g_seqEvalJsonTmp;

struct SkillVertexNode {
  uint32_t skillId = 0;
  uint32_t tier = 0;
  uint32_t reqLevel = 1;
};

struct ChainEdgeEntry {
  std::string preCategory;
  uint32_t nextSkillId = 0;
  std::string nextName;
  std::string chainCategory;
  uint32_t reqLevel = 1;
  uint32_t probPercent = 100;
  uint32_t timeWindowMs = 5000;
};

static std::unordered_map<uint32_t, SkillVertexNode> g_skillVertices;
static std::unordered_map<std::string, std::vector<ChainEdgeEntry>> g_chainsByPreLower;
static uint32_t g_totalChainEdges = 0;
static std::string g_chainQueryJsonTmp;

static std::string ToLowerAscii(const char* s) {
  if (!s) return "";
  std::string out(s);
  for (char& c : out) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
  return out;
}

static bool ParseCsvFloats(const std::string& s, float* out, int maxCount, int& outCount) {
  outCount = 0;
  const char* p = s.c_str();
  while (*p && outCount < maxCount) {
    while (*p && (*p == ' ' || *p == ',' || *p == '\t')) ++p;
    if (!*p) break;
    char* endP = nullptr;
    float v = std::strtof(p, &endP);
    if (endP == p) break;
    out[outCount++] = v;
    p = endP;
  }
  return outCount > 0;
}

static bool ExtractXmlAttr(const std::string& tagBody, const char* attrName, std::string& outVal) {
  outVal.clear();
  const size_t nameLen = std::strlen(attrName);
  size_t pos = 0;
  while (pos < tagBody.size()) {
    size_t found = std::string::npos;
    for (size_t i = pos; i + nameLen + 1 < tagBody.size(); ++i) {
      if ((i == 0 || std::isspace(static_cast<unsigned char>(tagBody[i - 1]))) &&
          std::equal(attrName, attrName + nameLen, tagBody.begin() + i, [](char a, char b) {
            return std::tolower(static_cast<unsigned char>(a)) == std::tolower(static_cast<unsigned char>(b));
          })) {
        size_t j = i + nameLen;
        while (j < tagBody.size() && std::isspace(static_cast<unsigned char>(tagBody[j]))) ++j;
        if (j < tagBody.size() && tagBody[j] == '=') {
          found = j + 1;
          break;
        }
      }
    }
    if (found == std::string::npos) return false;
    while (found < tagBody.size() && std::isspace(static_cast<unsigned char>(tagBody[found]))) ++found;
    if (found >= tagBody.size()) return false;
    char q = tagBody[found];
    if (q != '"' && q != '\'') return false;
    ++found;
    size_t endQ = tagBody.find(q, found);
    if (endQ == std::string::npos) return false;
    outVal = tagBody.substr(found, endQ - found);
    return true;
  }
  return false;
}

// Infers Aion prerequisite chain step from *_2ND -> *_1TH, *_3RD -> *_2ND, *_4TH -> *_3RD
static std::string InferPrevChainCategory(const std::string& cat) {
  const std::string low = ToLowerAscii(cat.c_str());
  auto replaceTail = [&](const char* suffix, const char* prevSuffix) -> std::string {
    const size_t sl = std::strlen(suffix);
    if (low.size() > sl && low.compare(low.size() - sl, sl, suffix) == 0) {
      return cat.substr(0, cat.size() - sl) + prevSuffix;
    }
    return "";
  };
  std::string r = replaceTail("_2nd", "_1th");
  if (!r.empty()) return r;
  r = replaceTail("_2th", "_1th");
  if (!r.empty()) return r;
  r = replaceTail("_3rd", "_2nd");
  if (!r.empty()) return r;
  r = replaceTail("_3th", "_2nd");
  if (!r.empty()) return r;
  r = replaceTail("_4th", "_3rd");
  return r;
}

} // namespace

void PathAndSkillReset() {
  g_pathMagic = 0;
  g_pathVersion = 0;
  g_pathSecX = 0;
  g_pathSecY = 0;
  g_pathBaseScale = 1.0f;
  g_obstacles.clear();
  g_seqDurationSec = 0.0f;
  g_seqName.clear();
  g_seqPosKeys.clear();
  g_seqRotKeys.clear();
  ChainGraphReset();
}

bool PathLoadBinaryBytes(const uint8_t* data, size_t len) {
  if (!data || len < 24) return false;
  uint32_t magic = 0, version = 0, sx = 0, sy = 0;
  float scale = 1.0f;
  std::memcpy(&magic, data, 4);
  std::memcpy(&version, data + 4, 4);
  std::memcpy(&sx, data + 8, 4);
  std::memcpy(&sy, data + 12, 4);
  std::memcpy(&scale, data + 16, 4);

  // 'PATH' (0x48544150 or 0x50415448) matching CPathFileReader.cpp
  if (magic != 0x48544150u && magic != 0x50415448u) return false;
  g_pathMagic = magic;
  g_pathVersion = version;
  g_pathSecX = sx;
  g_pathSecY = sy;
  g_pathBaseScale = scale;
  return true;
}

void PathClearObstacles() {
  g_obstacles.clear();
}

void PathAddObstacleBox(float minX, float minY, float minZ, float maxX, float maxY, float maxZ) {
  ObstacleBox b;
  b.minB = { std::min(minX, maxX), std::min(minY, maxY), std::min(minZ, maxZ) };
  b.maxB = { std::max(minX, maxX), std::max(minY, maxY), std::max(minZ, maxZ) };
  g_obstacles.push_back(b);
}

bool PathCheckLineOfSight(float x1, float y1, float z1, float x2, float y2, float z2, float stepSize) {
  const float dx = x2 - x1;
  const float dy = y2 - y1;
  const float dz = z2 - z1;
  const float totalDist = std::sqrt(dx * dx + dy * dy + dz * dz);
  if (totalDist <= 0.001f || g_obstacles.empty()) return true;

  const float step = std::max(0.05f, stepSize);
  const float inv = 1.0f / totalDist;
  const float sx = dx * inv * step;
  const float sy = dy * inv * step;
  const float sz = dz * inv * step;
  const int nSteps = static_cast<int>(totalDist / step);

  float cx = x1, cy = y1, cz = z1;
  for (int i = 0; i < nSteps; ++i) {
    cx += sx;
    cy += sy;
    cz += sz;
    for (const auto& obs : g_obstacles) {
      if (cx >= obs.minB.x && cx <= obs.maxB.x &&
          cy >= obs.minB.y && cy <= obs.maxB.y &&
          cz >= obs.minB.z && cz <= obs.maxB.z) {
        return false;
      }
    }
  }
  return true;
}

const char* PathFindDetourJson(float startX, float startY, float startZ, float endX, float endY, float endZ) {
  std::vector<Vec3F> pts;
  pts.push_back({ startX, startY, startZ });

  if (!PathCheckLineOfSight(startX, startY, startZ, endX, endY, endZ, 0.75f)) {
    Vec3F cur{ startX, startY, startZ };
    for (const auto& obs : g_obstacles) {
      if (!PathCheckLineOfSight(cur.x, cur.y, cur.z, endX, endY, endZ, 0.75f)) {
        const float midY = (obs.minB.y + obs.maxB.y) * 0.5f;
        const float topZ = obs.maxB.z;
        const Vec3F d1{ obs.minB.x - 2.0f, midY, topZ };
        const Vec3F d2{ obs.maxB.x + 2.0f, midY, topZ };
        const float dist1 = std::hypot(d1.x - cur.x, d1.y - cur.y);
        const float dist2 = std::hypot(d2.x - cur.x, d2.y - cur.y);
        const Vec3F chosen = (dist1 <= dist2) ? d1 : d2;
        pts.push_back(chosen);
        cur = chosen;
      }
    }
  }
  pts.push_back({ endX, endY, endZ });

  g_pathJsonTmp = "[";
  char buf[96];
  for (size_t i = 0; i < pts.size(); ++i) {
    if (i > 0) g_pathJsonTmp.push_back(',');
    std::snprintf(buf, sizeof(buf), "{\"x\":%.3f,\"y\":%.3f,\"z\":%.3f}", pts[i].x, pts[i].y, pts[i].z);
    g_pathJsonTmp += buf;
  }
  g_pathJsonTmp.push_back(']');
  return g_pathJsonTmp.c_str();
}

bool PathLoadSeqBytes(const char* seqName, const uint8_t* data, size_t len) {
  g_seqDurationSec = 0.0f;
  g_seqName = seqName ? seqName : "";
  g_seqPosKeys.clear();
  g_seqRotKeys.clear();
  if (!data || len < 16 || data[0] == 0x80) return false;

  std::string xml(reinterpret_cast<const char*>(data), len);
  size_t pos = 0;
  int activeParamId = 0;
  while (pos < xml.size()) {
    size_t lt = xml.find('<', pos);
    if (lt == std::string::npos) break;
    size_t gt = xml.find('>', lt);
    if (gt == std::string::npos) break;
    std::string tag = xml.substr(lt + 1, gt - lt - 1);
    pos = gt + 1;
    if (tag.empty() || tag[0] == '?' || tag[0] == '!') continue;

    if (tag.rfind("Sequence", 0) == 0 || tag.rfind("sequence", 0) == 0) {
      std::string endT, nm;
      if (ExtractXmlAttr(tag, "EndTime", endT)) {
        g_seqDurationSec = std::max(g_seqDurationSec, std::strtof(endT.c_str(), nullptr));
      }
      if (ExtractXmlAttr(tag, "Name", nm) && !nm.empty()) g_seqName = nm;
    } else if (tag.rfind("Track", 0) == 0 || tag.rfind("track", 0) == 0) {
      std::string pid, endT;
      activeParamId = ExtractXmlAttr(tag, "ParamId", pid) ? std::atoi(pid.c_str()) : 0;
      if (ExtractXmlAttr(tag, "EndTime", endT)) {
        g_seqDurationSec = std::max(g_seqDurationSec, std::strtof(endT.c_str(), nullptr));
      }
    } else if (tag.rfind("/Track", 0) == 0 || tag.rfind("/track", 0) == 0) {
      activeParamId = 0;
    } else if ((tag.rfind("Key", 0) == 0 || tag.rfind("key", 0) == 0) && (activeParamId == 1 || activeParamId == 2)) {
      std::string tStr, vStr;
      if (ExtractXmlAttr(tag, "time", tStr) && ExtractXmlAttr(tag, "value", vStr)) {
        const float t = std::strtof(tStr.c_str(), nullptr);
        float vals[4] = {0, 0, 0, 1};
        int nVals = 0;
        if (ParseCsvFloats(vStr, vals, 4, nVals)) {
          if (activeParamId == 1 && nVals >= 3) {
            g_seqPosKeys.push_back({ t, vals[0], vals[1], vals[2] });
            g_seqDurationSec = std::max(g_seqDurationSec, t);
          } else if (activeParamId == 2 && nVals >= 4) {
            g_seqRotKeys.push_back({ t, vals[0], vals[1], vals[2], vals[3] });
          }
        }
      }
    }
  }

  std::sort(g_seqPosKeys.begin(), g_seqPosKeys.end(), [](const SeqPosKey& a, const SeqPosKey& b) {
    return a.timeSec < b.timeSec;
  });
  std::sort(g_seqRotKeys.begin(), g_seqRotKeys.end(), [](const SeqRotKey& a, const SeqRotKey& b) {
    return a.timeSec < b.timeSec;
  });
  return !g_seqPosKeys.empty();
}

bool PathLoadSeqFromPak(const char* virtualPath) {
  if (!virtualPath || !*virtualPath) return false;
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes) || bytes.empty()) {
    return false;
  }
  return PathLoadSeqBytes(virtualPath, bytes.data(), bytes.size());
}

float PathGetSeqDurationSec() { return g_seqDurationSec; }
uint32_t PathGetSeqKeyCount() { return static_cast<uint32_t>(g_seqPosKeys.size()); }

const char* PathEvalSeqAtTimeJson(float timeSec) {
  if (g_seqPosKeys.empty()) {
    g_seqEvalJsonTmp = "{\"valid\":false,\"x\":0,\"y\":0,\"z\":0,\"dx\":0,\"dy\":1,\"dz\":0,\"progress\":0}";
    return g_seqEvalJsonTmp.c_str();
  }
  const float maxT = std::max(g_seqDurationSec, g_seqPosKeys.back().timeSec);
  const float minT = g_seqPosKeys.front().timeSec;
  const float clampedT = std::max(minT, std::min(maxT, timeSec));
  const float progress = (maxT > minT) ? (clampedT - minT) / (maxT - minT) : 1.0f;

  // Locate enclosing segment [i1, i2] with Catmull-Rom neighbors [i0, i1, i2, i3]
  size_t i2 = 0;
  while (i2 + 1 < g_seqPosKeys.size() && g_seqPosKeys[i2 + 1].timeSec < clampedT) ++i2;
  const size_t i1 = std::min(i2, g_seqPosKeys.size() - 1);
  i2 = std::min(i1 + 1, g_seqPosKeys.size() - 1);
  const size_t i0 = (i1 > 0) ? (i1 - 1) : i1;
  const size_t i3 = std::min(i2 + 1, g_seqPosKeys.size() - 1);

  float u = 0.0f;
  const float segDt = g_seqPosKeys[i2].timeSec - g_seqPosKeys[i1].timeSec;
  if (segDt > 1e-5f) {
    u = std::max(0.0f, std::min(1.0f, (clampedT - g_seqPosKeys[i1].timeSec) / segDt));
  }

  auto catmull = [](float p0, float p1, float p2, float p3, float t) -> float {
    const float t2 = t * t;
    const float t3 = t2 * t;
    return 0.5f * (
      (2.0f * p1) +
      (-p0 + p2) * t +
      (2.0f * p0 - 5.0f * p1 + 4.0f * p2 - p3) * t2 +
      (-p0 + 3.0f * p1 - 3.0f * p2 + p3) * t3
    );
  };
  auto catmullTangent = [](float p0, float p1, float p2, float p3, float t) -> float {
    const float t2 = t * t;
    return 0.5f * (
      (-p0 + p2) +
      2.0f * (2.0f * p0 - 5.0f * p1 + 4.0f * p2 - p3) * t +
      3.0f * (-p0 + 3.0f * p1 - 3.0f * p2 + p3) * t2
    );
  };

  const auto& k0 = g_seqPosKeys[i0];
  const auto& k1 = g_seqPosKeys[i1];
  const auto& k2 = g_seqPosKeys[i2];
  const auto& k3 = g_seqPosKeys[i3];

  const float px = (i1 == i2) ? k1.x : catmull(k0.x, k1.x, k2.x, k3.x, u);
  const float py = (i1 == i2) ? k1.y : catmull(k0.y, k1.y, k2.y, k3.y, u);
  const float pz = (i1 == i2) ? k1.z : catmull(k0.z, k1.z, k2.z, k3.z, u);

  float dx = (i1 == i2) ? 0.0f : catmullTangent(k0.x, k1.x, k2.x, k3.x, u);
  float dy = (i1 == i2) ? 1.0f : catmullTangent(k0.y, k1.y, k2.y, k3.y, u);
  float dz = (i1 == i2) ? 0.0f : catmullTangent(k0.z, k1.z, k2.z, k3.z, u);
  const float dLen = std::sqrt(dx * dx + dy * dy + dz * dz);
  if (dLen > 1e-5f) { dx /= dLen; dy /= dLen; dz /= dLen; }

  char buf[256];
  std::snprintf(
    buf, sizeof(buf),
    "{\"valid\":true,\"x\":%.3f,\"y\":%.3f,\"z\":%.3f,\"dx\":%.4f,\"dy\":%.4f,\"dz\":%.4f,\"progress\":%.4f,\"duration\":%.3f}",
    px, py, pz, dx, dy, dz, progress, maxT
  );
  g_seqEvalJsonTmp = buf;
  return g_seqEvalJsonTmp.c_str();
}

void ChainGraphReset() {
  g_skillVertices.clear();
  g_chainsByPreLower.clear();
  g_totalChainEdges = 0;
  g_chainQueryJsonTmp.clear();
}

bool ChainGraphAddVertex(uint32_t skillId, uint32_t tier, uint32_t reqLevel) {
  if (skillId == 0) return false;
  g_skillVertices[skillId] = { skillId, tier, reqLevel };
  return true;
}

bool ChainGraphAddEdge(const char* preCategory, uint32_t nextSkillId, const char* nextName, uint32_t reqLevel, uint32_t probPercent, uint32_t timeWindowMs) {
  if (!preCategory || !*preCategory || nextSkillId == 0) return false;
  const std::string preLow = ToLowerAscii(preCategory);
  auto& vec = g_chainsByPreLower[preLow];
  for (const auto& existing : vec) {
    if (existing.nextSkillId == nextSkillId) return false;
  }
  ChainEdgeEntry edge;
  edge.preCategory = preCategory;
  edge.nextSkillId = nextSkillId;
  edge.nextName = nextName ? nextName : "";
  edge.chainCategory = preCategory;
  edge.reqLevel = reqLevel;
  edge.probPercent = probPercent ? probPercent : 100u;
  edge.timeWindowMs = timeWindowMs ? timeWindowMs : 5000u;
  vec.push_back(std::move(edge));
  ++g_totalChainEdges;
  return true;
}

uint32_t ChainGraphBuildFromLoadedCatalog() {
  std::vector<SkillChainSourceEntry> rows;
  CatalogExportChainSources(rows);
  for (const auto& s : rows) {
    ChainGraphAddVertex(s.id, s.chainLevel, 1);
    std::string pre = !s.preChainCategory.empty() ? s.preChainCategory : InferPrevChainCategory(s.chainCategory);
    if (!pre.empty()) {
      ChainGraphAddEdge(pre.c_str(), s.id, s.name.c_str(), s.chainLevel, 100u, s.chainTimeMs ? s.chainTimeMs : 5000u);
    }
  }
  return g_totalChainEdges;
}

uint32_t ChainGraphGetEdgeCount() {
  return g_totalChainEdges;
}

const char* ChainGraphQueryNextJson(const char* triggerCategoryOrSkillName, uint32_t playerClassId, uint32_t weaponType) {
  (void)playerClassId;
  (void)weaponType;
  if (!triggerCategoryOrSkillName || !*triggerCategoryOrSkillName) {
    g_chainQueryJsonTmp = "[]";
    return g_chainQueryJsonTmp.c_str();
  }
  const std::string key = ToLowerAscii(triggerCategoryOrSkillName);
  auto it = g_chainsByPreLower.find(key);
  if (it == g_chainsByPreLower.end() || it->second.empty()) {
    g_chainQueryJsonTmp = "[]";
    return g_chainQueryJsonTmp.c_str();
  }
  std::string out = "[";
  for (size_t i = 0; i < it->second.size(); ++i) {
    if (i > 0) out.push_back(',');
    const auto& e = it->second[i];
    out += "{\"skillId\":" + std::to_string(e.nextSkillId) + ",\"name\":";
    XmlAppendJsonEscaped(out, e.nextName);
    out += ",\"preCategory\":";
    XmlAppendJsonEscaped(out, e.preCategory);
    out += ",\"reqLevel\":" + std::to_string(e.reqLevel) +
      ",\"probability\":" + std::to_string(e.probPercent) +
      ",\"timeWindowMs\":" + std::to_string(e.timeWindowMs) + "}";
  }
  out.push_back(']');
  g_chainQueryJsonTmp = std::move(out);
  return g_chainQueryJsonTmp.c_str();
}

} // namespace aion_wasm
