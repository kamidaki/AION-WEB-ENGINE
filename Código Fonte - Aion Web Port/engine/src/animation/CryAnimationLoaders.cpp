// engine/src/animation/CryAnimationLoaders.cpp
// Skeleton (.chr), animation list (.cal), clip (.caf), rigid hierarchy (.cga), and skinned slot loaders.
#include "CryAnimationInternal.h"
#include "WebSystemPal.h"
#include <algorithm>
#include <cctype>
#include <cmath>
#include <cstring>
#include <sstream>

namespace aion_wasm {
using namespace anim_detail;

bool CryAnimationRuntime::LoadSkeletonFromPak(const char* virtualPath) {
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes)) return false;
  return LoadSkeletonBytes(bytes.data(), bytes.size());
}

bool CryAnimationRuntime::LoadSkeletonBytes(const uint8_t* data, size_t len) {
  uint32_t ver = 0;
  std::vector<ChunkEntry> chunks;
  if (!ParseChunkDirectory(data, len, ver, chunks)) return false;

  const ChunkEntry* boneAnim = nullptr;
  const ChunkEntry* boneNames = nullptr;
  const ChunkEntry* boneInitPos = nullptr;
  for (const auto& c : chunks) {
    if (c.type == 0xcccc0003 && !boneAnim) boneAnim = &c;
    else if (c.type == 0xcccc0005 && !boneNames) boneNames = &c;
    else if (c.type == 0xcccc0012 && !boneInitPos) boneInitPos = &c;
  }
  if (!boneAnim || !boneInitPos) return false;
  if (boneAnim->pos + 20 > len) return false;

  const int32_t nBones = ReadI32(data + boneAnim->pos + 16);
  if (nBones <= 0 || nBones > 512) return false;
  if (boneAnim->pos + 20 + static_cast<size_t>(nBones) * 152 > boneAnim->endPos) return false;

  m_cgaNodes.clear();
  m_cgaControllers.clear();
  m_cgaNodeByName.clear();
  m_bones.clear();
  m_bones.resize(static_cast<size_t>(nBones));
  for (int32_t i = 0; i < nBones; ++i) {
    const uint8_t* bPtr = data + boneAnim->pos + 20 + static_cast<size_t>(i) * 152;
    m_bones[i].boneId = ReadI32(bPtr + 0);
    m_bones[i].parentId = ReadI32(bPtr + 4);
    m_bones[i].nChildren = ReadU32(bPtr + 8);
    m_bones[i].controllerId = ReadU32(bPtr + 12);
    m_bones[i].name = "Bone_" + std::to_string(i);
    m_bones[i].lowerName = LowerAscii(m_bones[i].name);
  }

  if (boneNames && boneNames->pos + 4 < boneNames->endPos) {
    uint32_t np = boneNames->pos + 4;
    for (int32_t i = 0; i < nBones && np < boneNames->endPos; ++i) {
      uint32_t end = np;
      while (end < boneNames->endPos && data[end] != 0) ++end;
      m_bones[i].name.assign(reinterpret_cast<const char*>(data + np), end - np);
      m_bones[i].lowerName = LowerAscii(m_bones[i].name);
      np = end + 1;
    }
  }

  if (boneInitPos->pos + 8 + static_cast<size_t>(nBones) * 48 > boneInitPos->endPos) {
    m_bones.clear();
    return false;
  }
  m_initPoseFlat.resize(static_cast<size_t>(nBones) * 12);
  for (int32_t i = 0; i < nBones; ++i) {
    const uint8_t* mPtr = data + boneInitPos->pos + 8 + static_cast<size_t>(i) * 48;
    for (int k = 0; k < 12; ++k) {
      const float val = ReadF32(mPtr + k * 4);
      m_bones[i].initPose43[k] = val;
      m_initPoseFlat[i * 12 + k] = val;
    }
    InvertRigid43(m_bones[i].initPose43, m_bones[i].invInitPose43);
  }

  m_curLocalPos3.resize(static_cast<size_t>(nBones) * 3);
  m_curLocalQuat4.resize(static_cast<size_t>(nBones) * 4);
  m_globalBones43.resize(static_cast<size_t>(nBones) * 12);
  for (int32_t i = 0; i < nBones; ++i) {
    const int32_t p = m_bones[i].parentId;
    if (p < 0 || p >= nBones) {
      std::memcpy(m_bones[i].relBind43, m_bones[i].initPose43, 12 * sizeof(float));
    } else {
      MulMat43(m_bones[i].initPose43, m_bones[p].invInitPose43, m_bones[i].relBind43);
    }
    Mat43ToQuatPos(m_bones[i].relBind43, &m_curLocalPos3[i * 3], &m_curLocalQuat4[i * 4]);
    std::memcpy(&m_globalBones43[i * 12], m_bones[i].initPose43, 12 * sizeof(float));

    const bool directUpper = IsUpperBodyBoneName(m_bones[i].lowerName);
    const bool parentUpper = (p >= 0 && p < i) ? m_bones[p].isUpperBody : false;
    const bool explicitLeg = m_bones[i].lowerName.find("thigh") != std::string::npos ||
                             m_bones[i].lowerName.find("calf") != std::string::npos ||
                             m_bones[i].lowerName.find("foot") != std::string::npos ||
                             m_bones[i].lowerName.find("toe") != std::string::npos ||
                             m_bones[i].lowerName == "bip01" ||
                             m_bones[i].lowerName == "bip01 pelvis";
    m_bones[i].isUpperBody = !explicitLeg && (directUpper || parentUpper);
  }

  RebuildPalettes(m_modelScale, m_rootOffsetY);
  GetWebCrySystem()->GetWebLog()->Log("CryAnimation skeleton loaded: %d bones", nBones);
  return true;
}

bool CryAnimationRuntime::LoadCalFromPak(const char* virtualPath) {
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes)) return false;
  std::string dirHint = NormalizeSlashPath(virtualPath ? virtualPath : "");
  const size_t sl = dirHint.find_last_of('/');
  dirHint = (sl == std::string::npos) ? "" : dirHint.substr(0, sl);
  return LoadCalBytes(dirHint.c_str(), bytes.data(), bytes.size());
}

static std::string CollapseDotPath(const std::string& p) {
  std::vector<std::string> parts;
  size_t i = 0;
  while (i < p.size()) {
    size_t j = p.find('/', i);
    if (j == std::string::npos) j = p.size();
    const std::string seg = p.substr(i, j - i);
    i = j + 1;
    if (seg.empty() || seg == ".") continue;
    if (seg == "..") {
      if (!parts.empty() && parts.back() != "..") parts.pop_back();
      continue;
    }
    parts.push_back(seg);
  }
  std::string res;
  for (size_t k = 0; k < parts.size(); ++k) {
    if (k > 0) res.push_back('/');
    res += parts[k];
  }
  return res;
}

bool CryAnimationRuntime::LoadCalBytes(const char* baseDirHint, const uint8_t* data, size_t len) {
  if (!data || len == 0) return false;
  m_calClips.clear();
  std::string animDir = "objects";
  std::string dirHint = CollapseDotPath(NormalizeSlashPath(baseDirHint ? baseDirHint : ""));

  size_t pos = 0;
  while (pos < len) {
    size_t eol = pos;
    while (eol < len && data[eol] != '\n' && data[eol] != '\r') ++eol;
    std::string line(reinterpret_cast<const char*>(data + pos), eol - pos);
    pos = eol;
    while (pos < len && (data[pos] == '\n' || data[pos] == '\r')) ++pos;

    const size_t cmt = line.find("//");
    if (cmt != std::string::npos) line.resize(cmt);
    const size_t eq = line.find('=');
    if (eq == std::string::npos) continue;

    auto trim = [](std::string s) {
      size_t a = 0;
      while (a < s.size() && std::isspace(static_cast<unsigned char>(s[a]))) ++a;
      size_t b = s.size();
      while (b > a && std::isspace(static_cast<unsigned char>(s[b - 1]))) --b;
      return s.substr(a, b - a);
    };
    const std::string key = LowerAscii(trim(line.substr(0, eq)));
    std::string val = trim(line.substr(eq + 1));
    if (!val.empty() && val[0] == '?') {
      val = trim(val.substr(1));
    }
    if (key.empty() || val.empty()) continue;

    if (key[0] == '$') {
      const std::string dirName = key.substr(1);
      if (dirName == "animationdir" || dirName == "animdir" || dirName == "animationdirectory" || dirName == "animdirectory") {
        std::string vNorm = NormalizeSlashPath(val);
        if (!vNorm.empty() && vNorm.rfind("objects/", 0) != 0) {
          animDir = CollapseDotPath(dirHint.empty() ? ("objects/" + vNorm) : (dirHint + "/" + vNorm));
        } else if (!vNorm.empty()) {
          animDir = CollapseDotPath(vNorm);
        }
      } else if (dirName == "modeloffsetx") {
        m_modelOffset[0] = strtof(val.c_str(), nullptr);
      } else if (dirName == "modeloffsety") {
        m_modelOffset[1] = strtof(val.c_str(), nullptr);
      } else if (dirName == "modeloffsetz") {
        m_modelOffset[2] = strtof(val.c_str(), nullptr);
      }
      continue;
    }

    std::string pNorm = NormalizeSlashPath(val);
    if (pNorm.rfind("objects/", 0) != 0) {
      if (pNorm.rfind("pc/", 0) == 0 || pNorm.rfind("npc/", 0) == 0 || pNorm.rfind("monster/", 0) == 0 ||
          pNorm.rfind("items/", 0) == 0 || pNorm.rfind("gathersource/", 0) == 0 || pNorm.rfind("misc/", 0) == 0) {
        pNorm = "objects/" + pNorm;
      } else if (!animDir.empty()) {
        pNorm = animDir + "/" + pNorm;
      }
    }
    pNorm = CollapseDotPath(pNorm);
    if (!m_calClips.count(key) && !pNorm.empty()) {
      m_calClips[key] = std::move(pNorm);
    }
  }
  return !m_calClips.empty();
}

const char* CryAnimationRuntime::ResolveCalClipPath(const char* logicalName) const {
  if (!logicalName || !*logicalName) return "";
  const std::string key = LowerAscii(logicalName);
  auto it = m_calClips.find(key);
  if (it != m_calClips.end()) return it->second.c_str();
  for (const auto& kv : m_calClips) {
    if (kv.first.rfind(key, 0) == 0) return kv.second.c_str();
  }
  return "";
}

bool CryAnimationRuntime::LoadCafFromPak(const char* virtualPath, int layer, float blendSec, bool loop) {
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes)) return false;
  return LoadCafBytes(virtualPath, bytes.data(), bytes.size(), layer, blendSec, loop);
}

bool CryAnimationRuntime::LoadCafBytes(const char* name, const uint8_t* data, size_t len, int layer, float blendSec, bool loop) {
  if (layer < 0 || layer >= kNumLayers) return false;
  uint32_t ver = 0;
  std::vector<ChunkEntry> chunks;
  if (!ParseChunkDirectory(data, len, ver, chunks)) return false;

  LoadedCafAnimation caf;
  caf.name = name ? name : "unnamed.caf";

  // First pass: TIMING chunk so 0x0826 controllers have accurate secsPerTick
  for (const auto& c : chunks) {
    if (c.type == 0xcccc000e && c.version == 0x0918 && c.pos + 64 <= c.endPos) {
      caf.secsPerTick = ReadF32(data + c.pos + 16);
      caf.ticksPerFrame = ReadI32(data + c.pos + 20);
      caf.startFrame = ReadI32(data + c.pos + 56);
      caf.endFrame = ReadI32(data + c.pos + 60);
      if (caf.secsPerTick <= 0.0f || caf.secsPerTick > 1.0f) caf.secsPerTick = 1.0f / 4800.0f;
      if (caf.ticksPerFrame <= 0) caf.ticksPerFrame = 160;
      const int32_t frameSpan = std::max(1, caf.endFrame - caf.startFrame);
      caf.durationSec = static_cast<float>(frameSpan * caf.ticksPerFrame) * caf.secsPerTick;
      break;
    }
  }

  for (const auto& c : chunks) {
    if (c.type != 0xcccc000d) continue;
    const uint32_t sz = (c.endPos > c.pos) ? (c.endPos - c.pos) : 0u;
    if (c.version == 0x0829 && c.pos + 8 <= c.endPos) {
      const uint32_t numKeys = ReadU32(data + c.pos + 0);
      const uint32_t ctrlId = ReadU32(data + c.pos + 4);
      const uint32_t availKeys = (c.endPos - (c.pos + 8)) / 32u;
      const uint32_t safeKeys = std::min(numKeys, availKeys);
      if (safeKeys == 0 || safeKeys > 100000) continue;

      CafControllerTrack track;
      track.controllerId = ctrlId;
      track.keys.resize(safeKeys);
      const uint8_t* kPtr = data + c.pos + 8;
      for (uint32_t k = 0; k < safeKeys; ++k, kPtr += 32) {
        track.keys[k].timeTicks = ReadI32(kPtr + 0);
        track.keys[k].pos[0] = ReadF32(kPtr + 4);
        track.keys[k].pos[1] = ReadF32(kPtr + 8);
        track.keys[k].pos[2] = ReadF32(kPtr + 12);
        track.keys[k].q_xyzw[0] = ReadF32(kPtr + 16);
        track.keys[k].q_xyzw[1] = ReadF32(kPtr + 20);
        track.keys[k].q_xyzw[2] = ReadF32(kPtr + 24);
        track.keys[k].q_xyzw[3] = ReadF32(kPtr + 28);
      }
      caf.tracks0829[ctrlId] = std::move(track);
    } else if (c.version == 0x0826) {
      std::unique_ptr<IControllerHandle> ch(BuildController0826Handle(data + c.pos, sz, caf.secsPerTick, 1.0f));
      if (ch) {
        caf.controllersById[ch->GetId()] = std::move(ch);
      }
    } else if (c.version == 0x0827 || c.version == 0x0828) {
      std::unique_ptr<IControllerHandle> ch(BuildController0827Handle(data + c.pos, sz, 1.0f));
      if (ch) {
        caf.controllersById[ch->GetId()] = std::move(ch);
      }
    }
  }

  if (caf.tracks0829.empty() && caf.controllersById.empty()) return false;

  auto& targetLayer = m_layers[layer];
  if (blendSec > 1e-3f && !m_bones.empty() && !m_curLocalPos3.empty() && !m_curLocalQuat4.empty()) {
    targetLayer.snapPos3 = m_curLocalPos3;
    targetLayer.snapQuat4 = m_curLocalQuat4;
    targetLayer.hasSnapshot = true;
    targetLayer.crossfadeDuration = blendSec;
    targetLayer.crossfadeElapsed = 0.0f;
  } else {
    targetLayer.hasSnapshot = false;
    targetLayer.crossfadeDuration = 0.0f;
    targetLayer.crossfadeElapsed = 0.0f;
  }

  targetLayer.clip = std::move(caf);
  targetLayer.active = true;
  targetLayer.loop = loop;
  targetLayer.timeSec = 0.0f;
  targetLayer.lastEvalAbsSec = 0.0f;
  targetLayer.layerWeight = 1.0f;
  GetWebCrySystem()->GetWebLog()->Log(
    "CryAnimation CAF layer=%d loaded: %s (tracks0829=%u ctrls=%u dur=%.2fs)",
    layer,
    targetLayer.clip.name.c_str(),
    static_cast<unsigned>(targetLayer.clip.tracks0829.size()),
    static_cast<unsigned>(targetLayer.clip.controllersById.size()),
    targetLayer.clip.durationSec
  );
  return true;
}


bool CryAnimationRuntime::LoadCgaFromPak(const char* virtualPath, float scale) {
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes)) return false;
  return LoadCgaBytes(virtualPath, bytes.data(), bytes.size(), scale);
}

bool CryAnimationRuntime::LoadCgaBytes(const char* name, const uint8_t* data, size_t len, float scale) {
  uint32_t ver = 0;
  std::vector<ChunkEntry> chunks;
  if (!ParseChunkDirectory(data, len, ver, chunks)) return false;

  m_modelScale = (scale > 0.0f) ? scale : 0.01f;
  m_cgaNodes.clear();
  m_cgaControllers.clear();
  m_cgaNodeByName.clear();
  m_bones.clear();
  m_cgaSecsPerTick = 1.0f / 4800.0f;
  m_cgaTicksPerFrame = 160;
  m_cgaStartFrame = 0;
  m_cgaEndFrame = 0;
  m_cgaDurationSec = 1.0f;

  for (const auto& c : chunks) {
    if (c.type == 0xcccc000e && c.version == 0x0918 && c.pos + 64 <= c.endPos) {
      m_cgaSecsPerTick = ReadF32(data + c.pos + 16);
      m_cgaTicksPerFrame = ReadI32(data + c.pos + 20);
      m_cgaStartFrame = ReadI32(data + c.pos + 56);
      m_cgaEndFrame = ReadI32(data + c.pos + 60);
      if (m_cgaSecsPerTick <= 0.0f || m_cgaSecsPerTick > 1.0f) m_cgaSecsPerTick = 1.0f / 4800.0f;
      if (m_cgaTicksPerFrame <= 0) m_cgaTicksPerFrame = 160;
      const int32_t frameSpan = std::max(1, m_cgaEndFrame - m_cgaStartFrame);
      m_cgaDurationSec = static_cast<float>(frameSpan * m_cgaTicksPerFrame) * m_cgaSecsPerTick;
      break;
    }
  }

  std::unordered_map<int32_t, size_t> nodeByChunkId;
  for (const auto& c : chunks) {
    const uint32_t sz = (c.endPos > c.pos) ? (c.endPos - c.pos) : 0u;
    if (c.type == 0xcccc000b && c.version == 0x0823 && sz >= 220) {
      // NODE_CHUNK_DESC_0823 (220 bytes): chdr(16) + name[64](16..80) + objId(80) parentId(84) nChildren(88) matId(92)
      // flags(96..100) + tm[64](100..164) + pos[12](164..176) + rot[16](176..192) + scl[12](192..204)
      // + pos_cont_id(204) rot_cont_id(208) scl_cont_id(212) PropStrLen(216)
      CgaAnimatedNode nd;
      nd.chunkId = c.id;
      const char* rawName = reinterpret_cast<const char*>(data + c.pos + 16);
      size_t nmLen = 0;
      while (nmLen < 64 && rawName[nmLen] != 0) ++nmLen;
      nd.name.assign(rawName, nmLen);
      nd.lowerName = LowerAscii(nd.name);
      nd.objectId = ReadI32(data + c.pos + 80);
      nd.parentChunkId = ReadI32(data + c.pos + 84);
      // Notice Matrix44 tm is row-major 4x4 in cm; extract top-left 3x3 + row3 translation converted by scale
      for (int r = 0; r < 3; ++r) {
        nd.bindLocal43[r * 3 + 0] = ReadF32(data + c.pos + 100 + (r * 4 + 0) * 4);
        nd.bindLocal43[r * 3 + 1] = ReadF32(data + c.pos + 100 + (r * 4 + 1) * 4);
        nd.bindLocal43[r * 3 + 2] = ReadF32(data + c.pos + 100 + (r * 4 + 2) * 4);
      }
      nd.bindLocal43[9]  = ReadF32(data + c.pos + 100 + 12 * 4) * m_modelScale;
      nd.bindLocal43[10] = ReadF32(data + c.pos + 100 + 13 * 4) * m_modelScale;
      nd.bindLocal43[11] = ReadF32(data + c.pos + 100 + 14 * 4) * m_modelScale;

      nd.bindPos[0] = ReadF32(data + c.pos + 164) * m_modelScale;
      nd.bindPos[1] = ReadF32(data + c.pos + 168) * m_modelScale;
      nd.bindPos[2] = ReadF32(data + c.pos + 172) * m_modelScale;
      // CryQuat layout in Cry_Quat.h is (Vec3 v; float w) -> x,y,z,w or (w, x,y,z)? Notice CAnimObjectLoader::LoadNodeChunk uses node->m_rotate = pNodeChunk->rot
      nd.bindQuat[0] = ReadF32(data + c.pos + 176);
      nd.bindQuat[1] = ReadF32(data + c.pos + 180);
      nd.bindQuat[2] = ReadF32(data + c.pos + 184);
      nd.bindQuat[3] = ReadF32(data + c.pos + 188);
      nd.bindScale[0] = ReadF32(data + c.pos + 192);
      nd.bindScale[1] = ReadF32(data + c.pos + 196);
      nd.bindScale[2] = ReadF32(data + c.pos + 200);
      nd.posCtrlId = ReadI32(data + c.pos + 204);
      nd.rotCtrlId = ReadI32(data + c.pos + 208);
      nd.sclCtrlId = ReadI32(data + c.pos + 212);

      const uint32_t idx = static_cast<uint32_t>(m_cgaNodes.size());
      nodeByChunkId[nd.chunkId] = idx;
      m_cgaNodeByName[nd.lowerName] = idx;
      m_cgaNodes.push_back(std::move(nd));
    } else if (c.type == 0xcccc000d && c.version == 0x0826) {
      std::unique_ptr<IControllerHandle> ch(BuildController0826Handle(data + c.pos, sz, m_cgaSecsPerTick, m_modelScale));
      if (ch) {
        m_cgaControllers[c.id] = std::move(ch);
      }
    }
  }

  for (auto& nd : m_cgaNodes) {
    if (nd.parentChunkId > 0) {
      auto it = nodeByChunkId.find(nd.parentChunkId);
      if (it != nodeByChunkId.end()) nd.parentIdx = static_cast<int32_t>(it->second);
    }
  }
  if (m_cgaNodes.empty()) return false;

  const uint32_t nCgaNodes = static_cast<uint32_t>(m_cgaNodes.size());
  std::vector<uint8_t> bindDone(nCgaNodes, 0);
  auto computeBindGlobal = [&](auto& self, uint32_t idx) -> void {
    if (bindDone[idx]) return;
    bindDone[idx] = 1;
    auto& nd = m_cgaNodes[idx];
    if (nd.parentIdx >= 0 && static_cast<uint32_t>(nd.parentIdx) < nCgaNodes && nd.parentIdx != static_cast<int32_t>(idx)) {
      self(self, static_cast<uint32_t>(nd.parentIdx));
      MulMat43(nd.bindLocal43, m_cgaNodes[nd.parentIdx].bindGlobal43, nd.bindGlobal43);
    } else {
      std::memcpy(nd.bindGlobal43, nd.bindLocal43, 12 * sizeof(float));
    }
    InvertAffine43(nd.bindGlobal43, nd.invBindGlobal43);
  };
  for (uint32_t i = 0; i < nCgaNodes; ++i) {
    computeBindGlobal(computeBindGlobal, i);
  }

  m_slots[0] = SkinnedCharacterSlot{};
  m_slots[0].scale = m_modelScale;
  m_slots[0].rootOffsetY = 0.0f;
  if (LoadCgfFromMemoryWithCryEngine(name ? name : "cga", data, len, m_modelScale, m_slots[0].baseMesh) &&
      m_slots[0].baseMesh.vertexCount > 0 &&
      m_slots[0].baseMesh.packedVerts48.size() >= static_cast<size_t>(m_slots[0].baseMesh.vertexCount) * 48u) {
    const uint32_t rvCount = m_slots[0].baseMesh.vertexCount;
    m_slots[0].skinnedVerts64.assign(static_cast<size_t>(rvCount) * 64u, 0);
    for (uint32_t rv = 0; rv < rvCount; ++rv) {
      uint8_t* dst = &m_slots[0].skinnedVerts64[static_cast<size_t>(rv) * 64u];
      const uint8_t* src48 = &m_slots[0].baseMesh.packedVerts48[static_cast<size_t>(rv) * 48u];
      std::memcpy(dst, src48, 44);
      uint32_t bIdx = 0;
      if (rv < m_slots[0].baseMesh.vertexNodeChunkIds.size()) {
        auto itNode = nodeByChunkId.find(m_slots[0].baseMesh.vertexNodeChunkIds[rv]);
        if (itNode != nodeByChunkId.end()) {
          bIdx = std::min<uint32_t>(static_cast<uint32_t>(itNode->second), kMaxGpuSkinBones - 1);
        }
      }
      dst[44] = static_cast<uint8_t>(bIdx);
      dst[45] = dst[46] = dst[47] = 0;
      dst[48] = 255; dst[49] = dst[50] = dst[51] = 0;
    }
  }
  EvaluateCgaPoseAt(0.0f);
  GetWebCrySystem()->GetWebLog()->Log(
    "CryAnimation CGA loaded: %s (%u nodes, %u ctrls, dur=%.2fs)",
    name ? name : "cga",
    static_cast<unsigned>(m_cgaNodes.size()),
    static_cast<unsigned>(m_cgaControllers.size()),
    m_cgaDurationSec
  );
  return true;
}

bool CryAnimationRuntime::LoadSkinnedMeshSlotFromPak(int slot, const char* virtualPath, float scale, float rootOffsetY) {
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes)) return false;
  return LoadSkinnedMeshSlotBytes(slot, virtualPath, bytes.data(), bytes.size(), scale, rootOffsetY);
}

bool CryAnimationRuntime::LoadSkinnedMeshSlotBytes(int slot, const char* debugName, const uint8_t* data, size_t len, float scale, float rootOffsetY) {
  if (slot < 0 || slot >= kMaxSlots || m_bones.empty() || m_initPoseFlat.empty()) return false;

  SkinnedCharacterSlot outSlot;
  outSlot.scale = (scale > 0.0f) ? scale : 0.01f;
  outSlot.rootOffsetY = rootOffsetY;
  m_modelScale = outSlot.scale;
  m_rootOffsetY = rootOffsetY;

  if (!LoadCgfFromMemoryWithCryEngine(debugName, data, len, outSlot.scale, outSlot.baseMesh)) {
    return false;
  }
  outSlot.renderVertToGeomVert = outSlot.baseMesh.geomVertexIndices;

  uint32_t ver = 0;
  std::vector<ChunkEntry> chunks;
  if (!ParseChunkDirectory(data, len, ver, chunks)) return false;

  // Collect ALL ChunkType_Mesh (0xcccc0000) chunks so multi-mesh skinned CGFs AND rigid bone-bound
  // character parts (helmets, crowns, masks, earrings with hasBoneInfo == 0) skin globally without loss.
  std::vector<const ChunkEntry*> meshChunks;
  for (const auto& c : chunks) {
    if (c.type == 0xcccc0000 && c.pos + 36 <= c.endPos) {
      meshChunks.push_back(&c);
    }
  }
  if (meshChunks.empty()) return false;

  auto findSkeletonBoneByNames = [&](std::initializer_list<const char*> candidates) -> int32_t {
    for (const char* cand : candidates) {
      const std::string lc = LowerAscii(cand);
      for (size_t bi = 0; bi < m_bones.size(); ++bi) {
        if (m_bones[bi].lowerName == lc) return static_cast<int32_t>(bi);
      }
    }
    return -1;
  };

  auto resolveRigidAttachBone = [&]() -> int32_t {
    const std::string ld = LowerAscii(debugName ? debugName : "");
    if (ld.find("lear") != std::string::npos) {
      const int32_t b = findSkeletonBoneByNames({"lear_bone", "bip01 head"});
      if (b >= 0) return b;
    }
    if (ld.find("earring") != std::string::npos || ld.find("rear") != std::string::npos) {
      const int32_t b = findSkeletonBoneByNames({"rear_bone", "lear_bone", "bip01 head"});
      if (b >= 0) return b;
    }
    if (ld.find("helmet") != std::string::npos || ld.find("hat") != std::string::npos ||
        ld.find("crown") != std::string::npos || ld.find("hair") != std::string::npos ||
        ld.find("head") != std::string::npos || ld.find("mask") != std::string::npos ||
        ld.find("glass") != std::string::npos || ld.find("beard") != std::string::npos) {
      const int32_t b = findSkeletonBoneByNames({"bip01 head", "head", "bip01 neck"});
      if (b >= 0) return b;
    }
    if (ld.find("wing") != std::string::npos) {
      const int32_t b = findSkeletonBoneByNames({"wing_bone", "back_bone", "bip01 spine1", "bip01 spine"});
      if (b >= 0) return b;
    }
    if (ld.find("emblem") != std::string::npos || ld.find("cloak") != std::string::npos || ld.find("cape") != std::string::npos) {
      const int32_t b = findSkeletonBoneByNames({"back_bone", "bip01 spine2", "bip01 spine1", "bip01 spine"});
      if (b >= 0) return b;
    }
    if (ld.find("tail") != std::string::npos) {
      const int32_t b = findSkeletonBoneByNames({"bip01 pelvis", "pelvis", "bip01"});
      if (b >= 0) return b;
    }
    const int32_t defHead = findSkeletonBoneByNames({"bip01 head", "bip01 spine1", "bip01 pelvis"});
    return defHead >= 0 ? defHead : 0;
  };

  std::unordered_map<int32_t, uint32_t> chunkBaseVertOffset;
  std::vector<float> bindNormalsXYZ;
  std::vector<RawVertexLinks> perVertLinks;
  bool anySkinnedChunk = false;
  bool anyRigidChunk = false;

  for (const ChunkEntry* meshCh : meshChunks) {
    const uint8_t* mp = data + meshCh->pos;
    const uint8_t hasBoneInfo = mp[16];
    const int32_t nVerts = ReadI32(mp + 20);
    const int32_t nTVerts = ReadI32(mp + 24);
    const int32_t nFaces = ReadI32(mp + 28);
    if (nVerts <= 0 || nFaces <= 0) continue;

    const size_t vertStart = meshCh->pos + 36;
    const size_t linkStart = vertStart
      + static_cast<size_t>(nVerts) * 24
      + static_cast<size_t>(nFaces) * 20
      + static_cast<size_t>(nTVerts) * 8
      + (nTVerts > 0 ? static_cast<size_t>(nFaces) * 12 : 0);
    if (vertStart + static_cast<size_t>(nVerts) * 24 > meshCh->endPos) continue;

    const uint32_t baseOff = static_cast<uint32_t>(perVertLinks.size());
    chunkBaseVertOffset[meshCh->id] = baseOff;
    bindNormalsXYZ.resize(static_cast<size_t>(baseOff + nVerts) * 3, 0.0f);
    perVertLinks.resize(static_cast<size_t>(baseOff + nVerts));

    if (hasBoneInfo && linkStart <= meshCh->endPos) {
      bool okChunk = true;
      size_t lp = linkStart;
      for (int32_t v = 0; v < nVerts; ++v) {
        const uint8_t* vp = data + vertStart + static_cast<size_t>(v) * 24;
        const size_t gi = static_cast<size_t>(baseOff + v);
        bindNormalsXYZ[gi * 3 + 0] = ReadF32(vp + 12);
        bindNormalsXYZ[gi * 3 + 1] = ReadF32(vp + 16);
        bindNormalsXYZ[gi * 3 + 2] = ReadF32(vp + 20);
        if (lp + 4 > meshCh->endPos) { okChunk = false; break; }
        const int32_t numLinks = ReadI32(data + lp);
        lp += 4;
        if (numLinks < 0 || numLinks > 16 || lp + static_cast<size_t>(numLinks) * 20 > meshCh->endPos) {
          okChunk = false; break;
        }
        perVertLinks[gi].links.resize(static_cast<size_t>(numLinks));
        for (int32_t l = 0; l < numLinks; ++l) {
          perVertLinks[gi].links[l].boneId = ReadI32(data + lp + 0);
          perVertLinks[gi].links[l].ox     = ReadF32(data + lp + 4);
          perVertLinks[gi].links[l].oy     = ReadF32(data + lp + 8);
          perVertLinks[gi].links[l].oz     = ReadF32(data + lp + 12);
          perVertLinks[gi].links[l].weight = ReadF32(data + lp + 16);
          lp += 20;
        }
      }
      if (okChunk) {
        anySkinnedChunk = true;
        continue;
      }
    }

    // Rigid character slot (hasBoneInfo == 0: helmets, hats, crowns, masks, earrings).
    // Measure vertex extent to detect bone-local coords (<85cm) vs character bind-space coords.
    const int32_t attachBone = resolveRigidAttachBone();
    const float* bm = m_bones[static_cast<size_t>(attachBone)].initPose43;
    const float* invBm = m_bones[static_cast<size_t>(attachBone)].invInitPose43;
    float maxAbsCoord = 0.0f;
    for (int32_t v = 0; v < nVerts; ++v) {
      const uint8_t* vp = data + vertStart + static_cast<size_t>(v) * 24;
      maxAbsCoord = std::max(maxAbsCoord, std::fabs(ReadF32(vp + 0)));
      maxAbsCoord = std::max(maxAbsCoord, std::fabs(ReadF32(vp + 4)));
      maxAbsCoord = std::max(maxAbsCoord, std::fabs(ReadF32(vp + 8)));
    }
    const bool isBoneLocal = (maxAbsCoord < 85.0f);
    for (int32_t v = 0; v < nVerts; ++v) {
      const uint8_t* vp = data + vertStart + static_cast<size_t>(v) * 24;
      const float vx = ReadF32(vp + 0), vy = ReadF32(vp + 4), vz = ReadF32(vp + 8);
      const float nx = ReadF32(vp + 12), ny = ReadF32(vp + 16), nz = ReadF32(vp + 20);
      const size_t gi = static_cast<size_t>(baseOff + v);
      RawCryLink rl{};
      rl.boneId = attachBone;
      rl.weight = 1.0f;
      if (isBoneLocal) {
        rl.ox = vx; rl.oy = vy; rl.oz = vz;
        // Rotate bone-local normal into skeleton bind-pose orientation
        bindNormalsXYZ[gi * 3 + 0] = nx * bm[0] + ny * bm[3] + nz * bm[6];
        bindNormalsXYZ[gi * 3 + 1] = nx * bm[1] + ny * bm[4] + nz * bm[7];
        bindNormalsXYZ[gi * 3 + 2] = nx * bm[2] + ny * bm[5] + nz * bm[8];
      } else {
        rl.ox = vx * invBm[0] + vy * invBm[3] + vz * invBm[6] + invBm[9];
        rl.oy = vx * invBm[1] + vy * invBm[4] + vz * invBm[7] + invBm[10];
        rl.oz = vx * invBm[2] + vy * invBm[5] + vz * invBm[8] + invBm[11];
        bindNormalsXYZ[gi * 3 + 0] = nx;
        bindNormalsXYZ[gi * 3 + 1] = ny;
        bindNormalsXYZ[gi * 3 + 2] = nz;
      }
      perVertLinks[gi].links.assign(1, rl);
    }
    anyRigidChunk = true;
  }

  const int32_t nVerts = static_cast<int32_t>(perVertLinks.size());
  if (nVerts <= 0 || (!anySkinnedChunk && !anyRigidChunk)) return false;

  // Remap each render vertex's (meshChunkId, localGeomVertIdx) to the unified global link index!
  if (outSlot.baseMesh.vertexMeshChunkIds.size() == outSlot.renderVertToGeomVert.size()) {
    for (size_t rv = 0; rv < outSlot.renderVertToGeomVert.size(); ++rv) {
      auto offIt = chunkBaseVertOffset.find(outSlot.baseMesh.vertexMeshChunkIds[rv]);
      if (offIt != chunkBaseVertOffset.end()) {
        outSlot.renderVertToGeomVert[rv] += offIt->second;
      }
    }
  }

  if (anySkinnedChunk) {
    RemapSlotLinksToSkeleton(m_bones, data, chunks, perVertLinks, debugName);
  }

  // Build static 64B GPU Skinning vertex buffer reusing 48B TBN/VColor + joints(u8x4) + weights(u8x4).
  // Recompute bind-pose position (and normal for rigid bone-local slots) from remapped perVertLinks
  // so parts with extra bones OR bone-local helmets/earrings align identically to CPU skinning!
  if (outSlot.baseMesh.vertexCount > 0 &&
      outSlot.baseMesh.packedVerts48.size() >= static_cast<size_t>(outSlot.baseMesh.vertexCount) * 48u &&
      outSlot.renderVertToGeomVert.size() == outSlot.baseMesh.vertexCount) {
    const uint32_t rvCount = outSlot.baseMesh.vertexCount;
    outSlot.skinnedVerts64.assign(static_cast<size_t>(rvCount) * 64u, 0);
    if (anyRigidChunk) {
      outSlot.baseMesh.minBounds[0] = outSlot.baseMesh.minBounds[1] = outSlot.baseMesh.minBounds[2] = 1e9f;
      outSlot.baseMesh.maxBounds[0] = outSlot.baseMesh.maxBounds[1] = outSlot.baseMesh.maxBounds[2] = -1e9f;
    }
    for (uint32_t rv = 0; rv < rvCount; ++rv) {
      uint8_t* dst = &outSlot.skinnedVerts64[static_cast<size_t>(rv) * 64u];
      const uint8_t* src48 = &outSlot.baseMesh.packedVerts48[static_cast<size_t>(rv) * 48u];
      std::memcpy(dst, src48, 44);
      const uint32_t gv = outSlot.renderVertToGeomVert[rv];
      if (gv < perVertLinks.size()) {
        const auto& links = perVertLinks[gv].links;
        float bx = 0.0f, by = 0.0f, bz = 0.0f, wSum = 0.0f;
        for (const auto& l : links) {
          if (l.boneId >= 0 && static_cast<size_t>(l.boneId) < m_bones.size() && l.weight > 0.0f) {
            const float* bm = m_bones[static_cast<size_t>(l.boneId)].initPose43;
            bx += (l.ox * bm[0] + l.oy * bm[3] + l.oz * bm[6] + bm[9]) * l.weight;
            by += (l.ox * bm[1] + l.oy * bm[4] + l.oz * bm[7] + bm[10]) * l.weight;
            bz += (l.ox * bm[2] + l.oy * bm[5] + l.oz * bm[8] + bm[11]) * l.weight;
            wSum += l.weight;
          }
        }
        if (wSum > 1e-4f) {
          const float invW = 1.0f / wSum;
          const float wx = (bx * invW) * outSlot.scale;
          const float wy = (bz * invW) * outSlot.scale + outSlot.rootOffsetY;
          const float wz = -(by * invW) * outSlot.scale;
          std::memcpy(dst + 0, &wx, 4);
          std::memcpy(dst + 4, &wy, 4);
          std::memcpy(dst + 8, &wz, 4);
          if (anyRigidChunk) {
            const float cnx = bindNormalsXYZ[static_cast<size_t>(gv) * 3 + 0];
            const float cny = bindNormalsXYZ[static_cast<size_t>(gv) * 3 + 1];
            const float cnz = bindNormalsXYZ[static_cast<size_t>(gv) * 3 + 2];
            const float wnx = cnx, wny = cnz, wnz = -cny;
            std::memcpy(dst + 12, &wnx, 4);
            std::memcpy(dst + 16, &wny, 4);
            std::memcpy(dst + 20, &wnz, 4);
            if (static_cast<size_t>(rv) * 8u + 5u < outSlot.baseMesh.interleavedVerts.size()) {
              outSlot.baseMesh.interleavedVerts[static_cast<size_t>(rv) * 8u + 0u] = wx;
              outSlot.baseMesh.interleavedVerts[static_cast<size_t>(rv) * 8u + 1u] = wy;
              outSlot.baseMesh.interleavedVerts[static_cast<size_t>(rv) * 8u + 2u] = wz;
              outSlot.baseMesh.interleavedVerts[static_cast<size_t>(rv) * 8u + 3u] = wnx;
              outSlot.baseMesh.interleavedVerts[static_cast<size_t>(rv) * 8u + 4u] = wny;
              outSlot.baseMesh.interleavedVerts[static_cast<size_t>(rv) * 8u + 5u] = wnz;
            }
            outSlot.baseMesh.minBounds[0] = std::min(outSlot.baseMesh.minBounds[0], wx);
            outSlot.baseMesh.minBounds[1] = std::min(outSlot.baseMesh.minBounds[1], wy);
            outSlot.baseMesh.minBounds[2] = std::min(outSlot.baseMesh.minBounds[2], wz);
            outSlot.baseMesh.maxBounds[0] = std::max(outSlot.baseMesh.maxBounds[0], wx);
            outSlot.baseMesh.maxBounds[1] = std::max(outSlot.baseMesh.maxBounds[1], wy);
            outSlot.baseMesh.maxBounds[2] = std::max(outSlot.baseMesh.maxBounds[2], wz);
          }
        }
        PackVertexJointsWeights(links, dst + 44, dst + 48);
      } else {
        dst[44] = dst[45] = dst[46] = dst[47] = 0;
        dst[48] = 255; dst[49] = dst[50] = dst[51] = 0;
      }
    }
  }

  // Build optional Morph Targets from ChunkType_MeshMorphTarget (0xcccc000f)
  for (const auto& c : chunks) {
    if (c.type != 0xcccc000f) continue;
    const uint32_t sz = (c.endPos > c.pos) ? (c.endPos - c.pos) : 0u;
    if (sz < 24) continue; // nChunkIdMesh(4) + numMorphVertices(4) + pad... wait: header may have 16B or 8B
    uint32_t off = c.pos;
    if (ReadU32(data + off) == 0xcccc000fu) off += 16;
    if (off + 8 > c.endPos) continue;
    const uint32_t numMV = ReadU32(data + off + 4);
    const size_t mvBytes = static_cast<size_t>(numMV) * 16u;
    if (numMV == 0 || numMV > static_cast<uint32_t>(nVerts) || off + 8 + mvBytes >= c.endPos) continue;
    std::vector<RawMorphVertex> mverts(numMV);
    const uint8_t* mvPtr = data + off + 8;
    for (uint32_t mvi = 0; mvi < numMV; ++mvi, mvPtr += 16) {
      mverts[mvi].vertexId = ReadU32(mvPtr + 0);
      mverts[mvi].targetPos[0] = ReadF32(mvPtr + 4);
      mverts[mvi].targetPos[1] = ReadF32(mvPtr + 8);
      mverts[mvi].targetPos[2] = ReadF32(mvPtr + 12);
    }
    const char* namePtr = reinterpret_cast<const char*>(mvPtr);
    const size_t nameMax = static_cast<size_t>(data + c.endPos - mvPtr);
    size_t nl = 0;
    while (nl < nameMax && namePtr[nl] != 0) ++nl;
    SlotMorphEntry entry;
    entry.name.assign(namePtr, nl);
    entry.handle.reset(BuildCrySkinMorphFromLinks(
      perVertLinks,
      mverts,
      m_initPoseFlat.data(),
      static_cast<uint32_t>(m_bones.size())
    ));
    if (entry.handle && entry.handle->IsValid()) {
      outSlot.morphs.push_back(std::move(entry));
    }
  }

  outSlot.numGeomVerts = static_cast<uint32_t>(nVerts);
  outSlot.skinPosXYZ.resize(static_cast<size_t>(nVerts) * 3);
  outSlot.skinNrmXYZ.resize(static_cast<size_t>(nVerts) * 3);
  outSlot.skinHandle.reset(BuildCrySkinFullFromLinks(
    perVertLinks,
    bindNormalsXYZ,
    m_initPoseFlat.data(),
    static_cast<uint32_t>(m_bones.size())
  ));

  if (!outSlot.skinHandle || !outSlot.skinHandle->IsValid()) return false;

  m_slots[slot] = std::move(outSlot);
  return true;
}


} // namespace aion_wasm
