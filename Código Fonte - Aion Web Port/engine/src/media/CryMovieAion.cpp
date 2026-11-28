// engine-wasm/src/CryMovieAion.cpp
// Etapa 8: Authentic CryMovie runtime for AION Classic 5.0 cutscenes (.seq XML timelines,
// TCB/Catmull-Rom spline camera tracks, quaternion SLERP, CFxScreenTrack fade/letterbox,
// AionMovieTracks audio & subtitle cues, CutScenes.xml / CutSceneMovies.xml catalogs).

#include "CryMovieAion.h"
#include "AionXmlAion.h"
#include "WebSystemPal.h"

#include <algorithm>
#include <cctype>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <unordered_map>
#include <vector>

namespace aion_wasm {

namespace {

struct MovieCatalogEntry {
  uint32_t id = 0;
  bool isMovie = false;
  std::string name;
  std::string file; // e.g. cs_ab1_001.seq or mv_prologue_li.bik
};

struct SeqVec3Key {
  float time = 0.0f;
  float x = 0.0f, y = 0.0f, z = 0.0f;
  float tens = 0.0f, cont = 0.0f, bias = 0.0f;
};

struct SeqQuatKey {
  float time = 0.0f;
  float w = 1.0f, x = 0.0f, y = 0.0f, z = 0.0f;
};

struct SeqFovKey {
  float time = 0.0f;
  float fov = 60.0f;
};

struct SeqCameraNode {
  std::string name;
  float initPos[3] = {0.0f, 0.0f, 0.0f};
  float initRot[4] = {1.0f, 0.0f, 0.0f, 0.0f};
  float initFov = 60.0f;
  std::vector<SeqVec3Key> posKeys;
  std::vector<SeqQuatKey> rotKeys;
  std::vector<SeqFovKey> fovKeys;
};

struct SeqCamSwitchKey {
  float time = 0.0f;
  std::string nodeName;
};

struct SeqScreenFxKey {
  float time = 0.0f;
  float fadeAlpha = 0.0f;
  float fadeDuration = 0.0f;
  bool fadeOut = false;
  bool fadeIn = false;
  bool letterbox = true;
};

struct SeqSubtitleKey {
  float time = 0.0f;
  std::string label;
};

struct SeqSoundKey {
  float time = 0.0f;
  std::string filename;
  float volume = 1.0f;
  float duration = 0.0f;
  bool triggered = false;
};

static std::unordered_map<uint64_t, MovieCatalogEntry> g_movieCatalog; // key = (isMovie ? 1ULL<<32 : 0) | id
static std::unordered_map<std::string, std::string> g_subtitlesByLabel;
static std::vector<SeqCameraNode> g_camNodes;
static std::unordered_map<std::string, size_t> g_camByName;
static std::vector<SeqCamSwitchKey> g_camSwitchKeys;
static std::vector<SeqScreenFxKey> g_screenFxKeys;
static std::vector<SeqSubtitleKey> g_subtitleKeys;
static std::vector<SeqSoundKey> g_soundKeys;

static std::string g_seqName;
static std::string g_seqTextFile;
static float g_seqStartTime = 0.0f;
static float g_seqEndTime = 0.0f;

static bool g_playing = false;
static bool g_finished = false;
static bool g_curIsMovie = false;
static uint32_t g_curCutsceneId = 0;
static uint32_t g_curObjectId = 0;
static uint32_t g_curQuestId = 0;
static bool g_curCanSkip = true;
static float g_curTime = 0.0f;
static std::string g_curMovieFile;
static std::vector<size_t> g_pendingAudioCues;
static std::string g_lookupJsonTmp;
static std::string g_stateJsonTmp;

static std::string ToLowerAscii(const std::string& s) {
  std::string out = s;
  for (char& c : out) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
  return out;
}

static uint64_t CatalogKey(uint32_t id, bool isMovie) {
  return (isMovie ? (1ULL << 32) : 0ULL) | static_cast<uint64_t>(id);
}

static bool ExtractAttr(const std::string& tagBody, const char* attrName, std::string& outVal) {
  outVal.clear();
  const size_t nLen = std::strlen(attrName);
  size_t pos = 0;
  while (pos < tagBody.size()) {
    size_t found = std::string::npos;
    for (size_t i = pos; i + nLen + 1 < tagBody.size(); ++i) {
      if ((i == 0 || std::isspace(static_cast<unsigned char>(tagBody[i - 1]))) &&
          std::equal(attrName, attrName + nLen, tagBody.begin() + i, [](char a, char b) {
            return std::tolower(static_cast<unsigned char>(a)) == std::tolower(static_cast<unsigned char>(b));
          })) {
        size_t j = i + nLen;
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

static int ParseFloats(const std::string& s, float* out, int maxN) {
  int cnt = 0;
  const char* p = s.c_str();
  while (*p && cnt < maxN) {
    while (*p && (*p == ' ' || *p == ',' || *p == '\t')) ++p;
    if (!*p) break;
    char* endP = nullptr;
    float v = std::strtof(p, &endP);
    if (endP == p) break;
    out[cnt++] = v;
    p = endP;
  }
  return cnt;
}

static void AppendUtf8Char(std::string& out, uint32_t cp) {
  if (cp < 0x80) out.push_back(static_cast<char>(cp));
  else if (cp < 0x800) {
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

static std::string NormalizeXmlBytesToUtf8(const uint8_t* data, uint32_t len) {
  if (!data || len == 0) return "";
  std::string out;
  if (len >= 2 && data[0] == 0xFF && data[1] == 0xFE) {
    out.reserve(len);
    for (uint32_t i = 2; i + 1 < len; i += 2) {
      uint16_t ch = static_cast<uint16_t>(data[i]) | (static_cast<uint16_t>(data[i + 1]) << 8);
      if (ch == 0) break;
      AppendUtf8Char(out, ch);
    }
    return out;
  }
  if (len >= 3 && data[0] == 0xEF && data[1] == 0xBB && data[2] == 0xBF) {
    return std::string(reinterpret_cast<const char*>(data + 3), len - 3);
  }
  return std::string(reinterpret_cast<const char*>(data), len);
}

static void EvalCameraNodeAt(const SeqCameraNode& node, float t, float outPos[3], float outDir[3], float& outFov) {
  float px = node.initPos[0], py = node.initPos[1], pz = node.initPos[2];
  if (!node.posKeys.empty()) {
    if (node.posKeys.size() == 1 || t <= node.posKeys.front().time) {
      px = node.posKeys.front().x; py = node.posKeys.front().y; pz = node.posKeys.front().z;
    } else if (t >= node.posKeys.back().time) {
      px = node.posKeys.back().x; py = node.posKeys.back().y; pz = node.posKeys.back().z;
    } else {
      size_t i1 = 0;
      while (i1 + 1 < node.posKeys.size() && node.posKeys[i1 + 1].time < t) ++i1;
      const size_t i2 = std::min(i1 + 1, node.posKeys.size() - 1);
      const size_t i0 = (i1 > 0) ? (i1 - 1) : i1;
      const size_t i3 = std::min(i2 + 1, node.posKeys.size() - 1);
      const float dt = node.posKeys[i2].time - node.posKeys[i1].time;
      const float u = dt > 1e-5f ? std::max(0.0f, std::min(1.0f, (t - node.posKeys[i1].time) / dt)) : 0.0f;
      // Kochanek-Bartels / TCB Hermite matching CryMovie Spline.h
      const float u2 = u * u, u3 = u2 * u;
      const float h00 = 2.0f * u3 - 3.0f * u2 + 1.0f;
      const float h10 = u3 - 2.0f * u2 + u;
      const float h01 = -2.0f * u3 + 3.0f * u2;
      const float h11 = u3 - u2;
      const auto& p0 = node.posKeys[i0];
      const auto& p1 = node.posKeys[i1];
      const auto& p2 = node.posKeys[i2];
      const auto& p3 = node.posKeys[i3];
      const float s1 = (1.0f - p1.tens) * 0.5f;
      const float s2 = (1.0f - p2.tens) * 0.5f;
      const float d1x = (p2.x - p0.x) * s1, d1y = (p2.y - p0.y) * s1, d1z = (p2.z - p0.z) * s1;
      const float d2x = (p3.x - p1.x) * s2, d2y = (p3.y - p1.y) * s2, d2z = (p3.z - p1.z) * s2;
      px = h00 * p1.x + h10 * d1x + h01 * p2.x + h11 * d2x;
      py = h00 * p1.y + h10 * d1y + h01 * p2.y + h11 * d2y;
      pz = h00 * p1.z + h10 * d1z + h01 * p2.z + h11 * d2z;
    }
  }
  // CryEngine Z-up (X,Y,Z) -> WebGPU/WebGL Y-up (X, Z, -Y)
  outPos[0] = px;
  outPos[1] = pz;
  outPos[2] = -py;

  float qw = node.initRot[0], qx = node.initRot[1], qy = node.initRot[2], qz = node.initRot[3];
  if (!node.rotKeys.empty()) {
    if (node.rotKeys.size() == 1 || t <= node.rotKeys.front().time) {
      qw = node.rotKeys.front().w; qx = node.rotKeys.front().x; qy = node.rotKeys.front().y; qz = node.rotKeys.front().z;
    } else if (t >= node.rotKeys.back().time) {
      qw = node.rotKeys.back().w; qx = node.rotKeys.back().x; qy = node.rotKeys.back().y; qz = node.rotKeys.back().z;
    } else {
      size_t i1 = 0;
      while (i1 + 1 < node.rotKeys.size() && node.rotKeys[i1 + 1].time < t) ++i1;
      const size_t i2 = std::min(i1 + 1, node.rotKeys.size() - 1);
      const float dt = node.rotKeys[i2].time - node.rotKeys[i1].time;
      const float u = dt > 1e-5f ? std::max(0.0f, std::min(1.0f, (t - node.rotKeys[i1].time) / dt)) : 0.0f;
      const auto& a = node.rotKeys[i1];
      auto b = node.rotKeys[i2];
      float dot = a.w * b.w + a.x * b.x + a.y * b.y + a.z * b.z;
      if (dot < 0.0f) {
        dot = -dot; b.w = -b.w; b.x = -b.x; b.y = -b.y; b.z = -b.z;
      }
      if (dot > 0.9995f) {
        qw = a.w + (b.w - a.w) * u;
        qx = a.x + (b.x - a.x) * u;
        qy = a.y + (b.y - a.y) * u;
        qz = a.z + (b.z - a.z) * u;
      } else {
        const float theta0 = std::acos(std::max(-1.0f, std::min(1.0f, dot)));
        const float theta = theta0 * u;
        const float sinTheta = std::sin(theta);
        const float sinTheta0 = std::sin(theta0);
        const float s0 = std::cos(theta) - dot * sinTheta / sinTheta0;
        const float s1 = sinTheta / sinTheta0;
        qw = a.w * s0 + b.w * s1;
        qx = a.x * s0 + b.x * s1;
        qy = a.y * s0 + b.y * s1;
        qz = a.z * s0 + b.z * s1;
      }
    }
  }
  const float qn = std::sqrt(qw * qw + qx * qx + qy * qy + qz * qz);
  if (qn > 1e-6f) { qw /= qn; qx /= qn; qy /= qn; qz /= qn; }
  // CryEngine CameraSource local forward is -Y_cry; transform by q then convert (X, Z, -Y).
  const float fxCry = -2.0f * (qx * qy - qw * qz);
  const float fyCry = -(1.0f - 2.0f * (qx * qx + qz * qz));
  const float fzCry = -2.0f * (qy * qz + qw * qx);
  float wx = fxCry, wy = fzCry, wz = -fyCry;
  const float dn = std::sqrt(wx * wx + wy * wy + wz * wz);
  if (dn > 1e-6f) { wx /= dn; wy /= dn; wz /= dn; }
  else { wx = 0.0f; wy = 0.0f; wz = -1.0f; }
  outDir[0] = wx; outDir[1] = wy; outDir[2] = wz;

  outFov = node.initFov > 1.0f ? node.initFov : 60.0f;
  if (!node.fovKeys.empty()) {
    if (t <= node.fovKeys.front().time) outFov = node.fovKeys.front().fov;
    else if (t >= node.fovKeys.back().time) outFov = node.fovKeys.back().fov;
    else {
      size_t i1 = 0;
      while (i1 + 1 < node.fovKeys.size() && node.fovKeys[i1 + 1].time < t) ++i1;
      const size_t i2 = std::min(i1 + 1, node.fovKeys.size() - 1);
      const float dt = node.fovKeys[i2].time - node.fovKeys[i1].time;
      const float u = dt > 1e-5f ? std::max(0.0f, std::min(1.0f, (t - node.fovKeys[i1].time) / dt)) : 0.0f;
      outFov = node.fovKeys[i1].fov + (node.fovKeys[i2].fov - node.fovKeys[i1].fov) * u;
    }
  }
}

static void ClearSequenceOnly() {
  g_camNodes.clear();
  g_camByName.clear();
  g_camSwitchKeys.clear();
  g_screenFxKeys.clear();
  g_subtitleKeys.clear();
  g_soundKeys.clear();
  g_pendingAudioCues.clear();
  g_seqName.clear();
  g_seqTextFile.clear();
  g_seqStartTime = 0.0f;
  g_seqEndTime = 0.0f;
}

} // namespace

void MovieSystemReset() {
  g_movieCatalog.clear();
  g_subtitlesByLabel.clear();
  ClearSequenceOnly();
  g_playing = false;
  g_finished = false;
  g_curIsMovie = false;
  g_curCutsceneId = 0;
  g_curObjectId = 0;
  g_curQuestId = 0;
  g_curCanSkip = true;
  g_curTime = 0.0f;
  g_curMovieFile.clear();
}

uint32_t MovieIndexCatalogFromPak(const char* virtualPath, bool isMovieCatalog) {
  if (!virtualPath || !*virtualPath) return 0;
  uint32_t added = 0;
  const char* wantTag = isMovieCatalog ? "cutscenemovie" : "cutscene";
  XmlStreamTopEntriesFromPak(
    virtualPath,
    [wantTag](const std::string& tag) {
      return XmlEqualsAsciiLower(tag, wantTag);
    },
    [isMovieCatalog, &added](const std::string&, const std::vector<std::pair<std::string, std::string>>& fields, const BinXmlNode*) {
      uint32_t id = 0;
      bool hasId = false;
      std::string name, file;
      for (const auto& kv : fields) {
        if (XmlEqualsAsciiLower(kv.first, "id")) {
          if (kv.second == "18446744073709551615") return;
          id = static_cast<uint32_t>(std::strtoul(kv.second.c_str(), nullptr, 10));
          hasId = true;
        } else if (XmlEqualsAsciiLower(kv.first, "name")) {
          name = kv.second;
        } else if (XmlEqualsAsciiLower(kv.first, "cutscenename") || XmlEqualsAsciiLower(kv.first, "moviename")) {
          file = kv.second;
        }
      }
      if (!hasId || id == 0) return;
      MovieCatalogEntry ent;
      ent.id = id;
      ent.isMovie = isMovieCatalog;
      ent.name = std::move(name);
      ent.file = std::move(file);
      g_movieCatalog[CatalogKey(id, isMovieCatalog)] = std::move(ent);
      ++added;
    },
    false
  );
  return added;
}

uint32_t MovieGetCatalogCount() {
  return static_cast<uint32_t>(g_movieCatalog.size());
}

const char* MovieLookupJson(uint32_t cutsceneId, bool isMovie) {
  auto it = g_movieCatalog.find(CatalogKey(cutsceneId, isMovie));
  if (it == g_movieCatalog.end()) return "";
  const auto& e = it->second;
  std::string out = "{\"id\":" + std::to_string(e.id) +
    ",\"isMovie\":" + (e.isMovie ? "true" : "false") + ",\"name\":";
  XmlAppendJsonEscaped(out, e.name);
  out += ",\"file\":";
  XmlAppendJsonEscaped(out, e.file);
  out.push_back('}');
  g_lookupJsonTmp = std::move(out);
  return g_lookupJsonTmp.c_str();
}

bool MovieLoadSubtitlesBytes(const uint8_t* data, uint32_t len) {
  g_subtitlesByLabel.clear();
  const std::string xml = NormalizeXmlBytesToUtf8(data, len);
  if (xml.empty()) return false;
  size_t pos = 0;
  while (pos < xml.size()) {
    size_t lt = xml.find("<Text", pos);
    if (lt == std::string::npos) lt = xml.find("<text", pos);
    if (lt == std::string::npos) break;
    size_t gt = xml.find('>', lt);
    if (gt == std::string::npos) break;
    std::string tag = xml.substr(lt + 1, gt - lt - 1);
    std::string label;
    ExtractAttr(tag, "label", label);
    size_t closeTag = xml.find("</Text>", gt + 1);
    if (closeTag == std::string::npos) closeTag = xml.find("</text>", gt + 1);
    if (closeTag == std::string::npos) { pos = gt + 1; continue; }
    std::string text = xml.substr(gt + 1, closeTag - (gt + 1));
    if (!label.empty()) g_subtitlesByLabel[ToLowerAscii(label)] = text;
    pos = closeTag + 7;
  }
  return !g_subtitlesByLabel.empty();
}

bool MovieLoadSubtitlesFromPak(const char* virtualPath) {
  if (!virtualPath || !*virtualPath) return false;
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes) || bytes.empty()) return false;
  return MovieLoadSubtitlesBytes(bytes.data(), static_cast<uint32_t>(bytes.size()));
}

bool MovieLoadSeqBytes(const char* seqName, const uint8_t* data, uint32_t len) {
  ClearSequenceOnly();
  g_seqName = seqName ? seqName : "";
  if (!data || len < 16 || data[0] == 0x80) return false;
  const std::string xml = NormalizeXmlBytesToUtf8(data, len);
  if (xml.empty()) return false;

  int activeNodeIdx = -1; // -2 for Scene node
  int activeParamId = -1;
  bool selfClosing = false;
  size_t pos = 0;
  while (pos < xml.size()) {
    size_t lt = xml.find('<', pos);
    if (lt == std::string::npos) break;
    size_t gt = xml.find('>', lt);
    if (gt == std::string::npos) break;
    std::string tag = xml.substr(lt + 1, gt - lt - 1);
    pos = gt + 1;
    if (tag.empty() || tag[0] == '?' || tag[0] == '!') continue;
    selfClosing = (!tag.empty() && tag.back() == '/');

    if (tag.rfind("Sequence", 0) == 0 || tag.rfind("sequence", 0) == 0) {
      std::string st, et, nm, tf;
      if (ExtractAttr(tag, "StartTime", st)) g_seqStartTime = std::strtof(st.c_str(), nullptr);
      if (ExtractAttr(tag, "EndTime", et)) g_seqEndTime = std::max(g_seqEndTime, std::strtof(et.c_str(), nullptr));
      if (ExtractAttr(tag, "Name", nm) && !nm.empty()) g_seqName = nm;
      if (ExtractAttr(tag, "TextFile", tf)) g_seqTextFile = tf;
    } else if (tag.rfind("/Node", 0) == 0 || tag.rfind("/node", 0) == 0) {
      activeNodeIdx = -1;
      activeParamId = -1;
    } else if (tag.rfind("Node", 0) == 0 || tag.rfind("node", 0) == 0) {
      std::string cls, nm, typeStr, posStr, rotStr, fovStr;
      ExtractAttr(tag, "EntityClass", cls);
      ExtractAttr(tag, "Name", nm);
      ExtractAttr(tag, "Type", typeStr);
      if (XmlEqualsAsciiLower(nm, "Scene") || typeStr == "2") {
        activeNodeIdx = -2;
      } else if (XmlEqualsAsciiLower(cls, "CameraSource") || typeStr == "3") {
        SeqCameraNode cam;
        cam.name = nm;
        if (ExtractAttr(tag, "Pos", posStr)) {
          float v[3] = {0, 0, 0};
          if (ParseFloats(posStr, v, 3) == 3) std::memcpy(cam.initPos, v, sizeof(v));
        }
        if (ExtractAttr(tag, "Rotate", rotStr)) {
          float q[4] = {1, 0, 0, 0};
          if (ParseFloats(rotStr, q, 4) == 4) std::memcpy(cam.initRot, q, sizeof(q));
        }
        if (ExtractAttr(tag, "FOV", fovStr)) cam.initFov = std::strtof(fovStr.c_str(), nullptr);
        activeNodeIdx = static_cast<int>(g_camNodes.size());
        g_camByName[ToLowerAscii(nm)] = static_cast<size_t>(activeNodeIdx);
        g_camNodes.push_back(std::move(cam));
      } else {
        activeNodeIdx = -1;
      }
      if (selfClosing) activeNodeIdx = -1;
    } else if (tag.rfind("/Track", 0) == 0 || tag.rfind("/track", 0) == 0) {
      activeParamId = -1;
    } else if (tag.rfind("Track", 0) == 0 || tag.rfind("track", 0) == 0) {
      std::string pid, et;
      activeParamId = ExtractAttr(tag, "ParamId", pid) ? std::atoi(pid.c_str()) : -1;
      if (ExtractAttr(tag, "EndTime", et)) g_seqEndTime = std::max(g_seqEndTime, std::strtof(et.c_str(), nullptr));
      if (selfClosing) activeParamId = -1;
    } else if (tag.rfind("Key", 0) == 0 || tag.rfind("key", 0) == 0) {
      std::string tStr;
      if (!ExtractAttr(tag, "time", tStr)) continue;
      const float t = std::strtof(tStr.c_str(), nullptr);
      g_seqEndTime = std::max(g_seqEndTime, t);

      if (activeNodeIdx == -2) { // Scene node tracks
        if (activeParamId == 8) { // APARAM_CAMERA switch
          std::string nodeNm;
          if (ExtractAttr(tag, "node", nodeNm) && !nodeNm.empty()) {
            g_camSwitchKeys.push_back({t, nodeNm});
          }
        } else if (activeParamId == 44) { // CFxScreenTrack fade/letterbox
          SeqScreenFxKey fx;
          fx.time = t;
          std::string tmp;
          fx.fadeIn = ExtractAttr(tag, "fade_in", tmp) && XmlEqualsAsciiLower(tmp, "on");
          fx.fadeOut = ExtractAttr(tag, "fade", tmp) && XmlEqualsAsciiLower(tmp, "on");
          fx.letterbox = !ExtractAttr(tag, "letter_box", tmp) || XmlEqualsAsciiLower(tmp, "on");
          if (fx.fadeIn && ExtractAttr(tag, "fade_in_time", tmp)) fx.fadeDuration = std::strtof(tmp.c_str(), nullptr);
          else if (fx.fadeOut && ExtractAttr(tag, "fade_time", tmp)) fx.fadeDuration = std::strtof(tmp.c_str(), nullptr);
          fx.fadeAlpha = fx.fadeOut ? 1.0f : 0.0f;
          g_screenFxKeys.push_back(fx);
        } else if (activeParamId == 47) { // Subtitle label cue
          std::string lbl;
          ExtractAttr(tag, "Label", lbl);
          g_subtitleKeys.push_back({t, lbl});
        } else if (activeParamId == 9 || activeParamId == 10 || activeParamId == 11 || activeParamId == 99) {
          std::string fn, volStr, durStr;
          if (ExtractAttr(tag, "filename", fn) && !fn.empty()) {
            SeqSoundKey sk;
            sk.time = t;
            sk.filename = fn;
            sk.volume = ExtractAttr(tag, "volume", volStr) ? std::max(0.0f, std::min(1.0f, std::strtof(volStr.c_str(), nullptr) / 255.0f)) : 1.0f;
            sk.duration = ExtractAttr(tag, "duration", durStr) ? std::strtof(durStr.c_str(), nullptr) : 0.0f;
            g_soundKeys.push_back(std::move(sk));
          }
        }
      } else if (activeNodeIdx >= 0 && activeNodeIdx < static_cast<int>(g_camNodes.size())) {
        auto& cam = g_camNodes[static_cast<size_t>(activeNodeIdx)];
        std::string vStr, tensStr, contStr, biasStr;
        if (!ExtractAttr(tag, "value", vStr)) continue;
        float vals[4] = {0, 0, 0, 1};
        const int n = ParseFloats(vStr, vals, 4);
        if (activeParamId == 1 && n >= 3) {
          SeqVec3Key k;
          k.time = t; k.x = vals[0]; k.y = vals[1]; k.z = vals[2];
          if (ExtractAttr(tag, "tens", tensStr)) k.tens = std::strtof(tensStr.c_str(), nullptr);
          if (ExtractAttr(tag, "cont", contStr)) k.cont = std::strtof(contStr.c_str(), nullptr);
          if (ExtractAttr(tag, "bias", biasStr)) k.bias = std::strtof(biasStr.c_str(), nullptr);
          cam.posKeys.push_back(k);
        } else if (activeParamId == 2 && n >= 4) {
          cam.rotKeys.push_back({t, vals[0], vals[1], vals[2], vals[3]});
        } else if ((activeParamId == 0 || activeParamId == 3) && n >= 1) {
          cam.fovKeys.push_back({t, vals[0]});
        }
      }
    }
  }

  auto sortByTime = [](auto& vec) {
    std::sort(vec.begin(), vec.end(), [](const auto& a, const auto& b) { return a.time < b.time; });
  };
  sortByTime(g_camSwitchKeys);
  sortByTime(g_screenFxKeys);
  sortByTime(g_subtitleKeys);
  sortByTime(g_soundKeys);
  for (auto& cam : g_camNodes) {
    sortByTime(cam.posKeys);
    sortByTime(cam.rotKeys);
    sortByTime(cam.fovKeys);
  }
  return !g_camNodes.empty() || g_seqEndTime > 0.0f;
}

bool MovieLoadSeqFromPak(const char* virtualPath) {
  if (!virtualPath || !*virtualPath) return false;
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes) || bytes.empty()) return false;
  return MovieLoadSeqBytes(virtualPath, bytes.data(), static_cast<uint32_t>(bytes.size()));
}

bool MoviePlay(uint32_t cutsceneId, bool isMovie, uint32_t objectId, uint32_t questId, bool canSkip) {
  g_curIsMovie = isMovie;
  g_curCutsceneId = cutsceneId;
  g_curObjectId = objectId;
  g_curQuestId = questId;
  g_curCanSkip = canSkip;
  g_curTime = g_seqStartTime;
  g_finished = false;
  g_pendingAudioCues.clear();
  for (auto& s : g_soundKeys) s.triggered = false;

  g_curMovieFile.clear();
  auto it = g_movieCatalog.find(CatalogKey(cutsceneId, isMovie));
  if (it != g_movieCatalog.end()) {
    g_curMovieFile = it->second.file;
  }

  if (!isMovie && !g_curMovieFile.empty() && g_curMovieFile != g_seqName) {
    if (!MovieLoadSeqFromPak(g_curMovieFile.c_str())) {
      std::string alt = "cutscene/" + g_curMovieFile;
      MovieLoadSeqFromPak(alt.c_str());
    }
  }
  if (!isMovie && !g_seqTextFile.empty()) {
    std::string subPath = "cutscene/" + g_seqTextFile;
    if (!MovieLoadSubtitlesFromPak(subPath.c_str())) {
      MovieLoadSubtitlesFromPak(g_seqTextFile.c_str());
    }
  }

  g_playing = true;
  if (isMovie && g_seqEndTime <= 0.0f) {
    g_seqEndTime = 1.0f;
  }
  return true;
}

void MovieStop() {
  g_playing = false;
  g_finished = true;
}

int MovieStep(float dtSec) {
  if (!g_playing) return 0;
  g_pendingAudioCues.clear();
  if (dtSec > 0.0f) g_curTime += dtSec;

  for (size_t i = 0; i < g_soundKeys.size(); ++i) {
    if (!g_soundKeys[i].triggered && g_soundKeys[i].time <= g_curTime + 0.02f) {
      g_soundKeys[i].triggered = true;
      g_pendingAudioCues.push_back(i);
    }
  }

  const float maxDur = g_seqEndTime > 0.05f ? g_seqEndTime : 0.05f;
  if (!g_curIsMovie && g_curTime >= maxDur) {
    g_curTime = maxDur;
    g_playing = false;
    g_finished = true;
    return 0;
  }
  return 1;
}

const char* MovieGetStateJson() {
  float pos[3] = {0.0f, 0.0f, 0.0f};
  float dir[3] = {0.0f, 0.0f, -1.0f};
  float fovDeg = 60.0f;
  std::string activeCam;

  for (const auto& sw : g_camSwitchKeys) {
    if (sw.time <= g_curTime + 1e-4f) activeCam = sw.nodeName;
  }
  if (activeCam.empty() && !g_camNodes.empty()) activeCam = g_camNodes.front().name;
  auto itCam = g_camByName.find(ToLowerAscii(activeCam));
  const SeqCameraNode* camPtr = (itCam != g_camByName.end()) ? &g_camNodes[itCam->second]
    : (!g_camNodes.empty() ? &g_camNodes.front() : nullptr);
  if (camPtr) {
    EvalCameraNodeAt(*camPtr, g_curTime, pos, dir, fovDeg);
  }

  float fadeAlpha = 0.0f;
  bool letterbox = !g_camNodes.empty();
  for (const auto& fx : g_screenFxKeys) {
    if (fx.time <= g_curTime) {
      letterbox = fx.letterbox;
      const float elapsed = g_curTime - fx.time;
      const float dur = std::max(0.05f, fx.fadeDuration);
      if (fx.fadeIn) {
        fadeAlpha = (elapsed < dur) ? (1.0f - elapsed / dur) : 0.0f;
      } else if (fx.fadeOut) {
        fadeAlpha = (elapsed < dur) ? (elapsed / dur) : 1.0f;
      } else {
        fadeAlpha = fx.fadeAlpha;
      }
    }
  }

  std::string subLabel;
  for (const auto& sk : g_subtitleKeys) {
    if (sk.time <= g_curTime) subLabel = sk.label;
  }
  std::string subText;
  if (!subLabel.empty()) {
    auto itSub = g_subtitlesByLabel.find(ToLowerAscii(subLabel));
    if (itSub != g_subtitlesByLabel.end()) subText = itSub->second;
  }

  char hdr[384];
  std::snprintf(
    hdr, sizeof(hdr),
    "{\"playing\":%s,\"finished\":%s,\"isMovie\":%s,\"cutsceneId\":%u,\"objectId\":%u,\"questId\":%u,\"canSkip\":%s,\"hasCamera\":%s,\"timeSec\":%.4f,\"durationSec\":%.4f,\"fovDeg\":%.2f,\"fadeAlpha\":%.3f,\"letterbox\":%s,\"pos\":[%.4f,%.4f,%.4f],\"dir\":[%.5f,%.5f,%.5f]",
    g_playing ? "true" : "false",
    g_finished ? "true" : "false",
    g_curIsMovie ? "true" : "false",
    g_curCutsceneId, g_curObjectId, g_curQuestId,
    g_curCanSkip ? "true" : "false",
    camPtr ? "true" : "false",
    g_curTime, g_seqEndTime, fovDeg,
    std::max(0.0f, std::min(1.0f, fadeAlpha)),
    letterbox ? "true" : "false",
    pos[0], pos[1], pos[2],
    dir[0], dir[1], dir[2]
  );

  std::string out = hdr;
  out += ",\"seqName\":";
  XmlAppendJsonEscaped(out, g_seqName);
  out += ",\"movieFile\":";
  XmlAppendJsonEscaped(out, g_curMovieFile);
  out += ",\"activeCam\":";
  XmlAppendJsonEscaped(out, activeCam);
  out += ",\"subtitleLabel\":";
  XmlAppendJsonEscaped(out, subLabel);
  out += ",\"subtitleText\":";
  XmlAppendJsonEscaped(out, subText);
  out += ",\"audioCues\":[";
  for (size_t k = 0; k < g_pendingAudioCues.size(); ++k) {
    const auto& sk = g_soundKeys[g_pendingAudioCues[k]];
    if (k > 0) out.push_back(',');
    out += "{\"filename\":";
    XmlAppendJsonEscaped(out, sk.filename);
    char ab[64];
    std::snprintf(ab, sizeof(ab), ",\"volume\":%.3f,\"duration\":%.3f}", sk.volume, sk.duration);
    out += ab;
  }
  out += "]}";
  g_pendingAudioCues.clear();
  g_stateJsonTmp = std::move(out);
  return g_stateJsonTmp.c_str();
}

} // namespace aion_wasm
