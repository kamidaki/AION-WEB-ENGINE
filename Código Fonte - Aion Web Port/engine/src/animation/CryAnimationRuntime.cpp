// engine/src/animation/CryAnimationRuntime.cpp
// Pose evaluation, 2-layer crossfade blending, CGA evaluation, GPU bone palettes, CPU skinning, morphs & queries.
#include "CryAnimationInternal.h"
#include "WebSystemPal.h"
#include <algorithm>
#include <cctype>
#include <cmath>
#include <cstring>

namespace aion_wasm {
using namespace anim_detail;

void CryAnimationRuntime::Reset() {
  m_bones.clear();
  m_initPoseFlat.clear();
  m_curLocalPos3.clear();
  m_curLocalQuat4.clear();
  m_globalBones43.clear();
  m_globalBones44.clear();
  m_gpuPalette3x4.clear();
  m_boneOverrides.clear();
  m_modelScale = 0.01f;
  m_modelOffset[0] = m_modelOffset[1] = m_modelOffset[2] = 0.0f;
  m_rootOffsetY = 0.0f;
  for (auto& layer : m_layers) layer = AnimLayerState{};
  m_calClips.clear();
  m_cgaNodes.clear();
  m_cgaControllers.clear();
  m_cgaNodeByName.clear();
  m_cgaDurationSec = 1.0f;
  for (auto& s : m_slots) {
    s = SkinnedCharacterSlot{};
  }
}


bool CryAnimationRuntime::StopLayer(int layer, float fadeOutSec) {
  if (layer < 0 || layer >= kNumLayers) return false;
  auto& l = m_layers[layer];
  if (!l.active) return false;
  if (layer == 1) {
    l.active = false;
    l.layerWeight = 0.0f;
    return true;
  }
  (void)fadeOutSec;
  return true;
}


void CryAnimationRuntime::EvaluateSkeletonPoseAt(float layer0TimeSec, float layer1TimeSec) {
  if (m_bones.empty()) return;
  const uint32_t nBones = static_cast<uint32_t>(m_bones.size());

  const auto& L0 = m_layers[0];
  const auto& L1 = m_layers[1];
  const float alpha0 = (L0.hasSnapshot && L0.crossfadeDuration > 1e-4f)
    ? std::max(0.0f, std::min(1.0f, L0.crossfadeElapsed / L0.crossfadeDuration))
    : 1.0f;
  const float alpha1 = (L1.active && L1.hasSnapshot && L1.crossfadeDuration > 1e-4f)
    ? std::max(0.0f, std::min(1.0f, L1.crossfadeElapsed / L1.crossfadeDuration))
    : (L1.active ? L1.layerWeight : 0.0f);

  m_curLocalPos3.resize(static_cast<size_t>(nBones) * 3);
  m_curLocalQuat4.resize(static_cast<size_t>(nBones) * 4);
  m_globalBones43.resize(static_cast<size_t>(nBones) * 12);

  for (uint32_t i = 0; i < nBones; ++i) {
    const auto& bone = m_bones[i];
    float pos0[3], q0[4];
    if (!L0.active || !SampleClipBone(L0.clip, bone, layer0TimeSec, L0.loop, pos0, q0)) {
      Mat43ToQuatPos(bone.relBind43, pos0, q0);
    }
    if (L0.hasSnapshot && alpha0 < 0.999f && (i * 4 + 3) < L0.snapQuat4.size()) {
      const float* sp = &L0.snapPos3[i * 3];
      const float* sq = &L0.snapQuat4[i * 4];
      for (int c = 0; c < 3; ++c) pos0[c] = sp[c] + (pos0[c] - sp[c]) * alpha0;
      float tmpQ[4];
      SlerpQuat(sq, q0, alpha0, tmpQ);
      std::memcpy(q0, tmpQ, 16);
    }

    if (L1.active && bone.isUpperBody && alpha1 > 1e-3f) {
      float pos1[3], q1[4];
      if (SampleClipBone(L1.clip, bone, layer1TimeSec, L1.loop, pos1, q1)) {
        for (int c = 0; c < 3; ++c) pos0[c] = pos0[c] + (pos1[c] - pos0[c]) * alpha1;
        float tmpQ[4];
        SlerpQuat(q0, q1, alpha1, tmpQ);
        std::memcpy(q0, tmpQ, 16);
      }
    }

    std::memcpy(&m_curLocalPos3[i * 3], pos0, 12);
    std::memcpy(&m_curLocalQuat4[i * 4], q0, 16);

    float local43[12];
    if (!m_boneOverrides.empty()) {
      auto oit = m_boneOverrides.find(i);
      if (oit != m_boneOverrides.end()) {
        const auto& ov = oit->second;
        float adjPos[3] = { pos0[0] + ov.posOffset[0], pos0[1] + ov.posOffset[1], pos0[2] + ov.posOffset[2] };
        QuatPosToMat43(q0, adjPos, local43);
        for (int r = 0; r < 3; ++r) {
          local43[r * 3 + 0] *= ov.hierScale[r];
          local43[r * 3 + 1] *= ov.hierScale[r];
          local43[r * 3 + 2] *= ov.hierScale[r];
        }
      } else {
        QuatPosToMat43(q0, pos0, local43);
      }
    } else {
      QuatPosToMat43(q0, pos0, local43);
    }

    float* g43 = m_globalBones43.data() + i * 12;
    if (bone.parentId < 0 || static_cast<uint32_t>(bone.parentId) >= i) {
      std::memcpy(g43, local43, 12 * sizeof(float));
    } else {
      MulMat43(local43, m_globalBones43.data() + bone.parentId * 12, g43);
    }
  }
  RebuildPalettes(m_modelScale, m_rootOffsetY);
}

void CryAnimationRuntime::EvaluateCgaPoseAt(float timeSec) {
  if (m_cgaNodes.empty()) return;
  const uint32_t nNodes = static_cast<uint32_t>(m_cgaNodes.size());
  const float tWrap = (m_cgaDurationSec > 1e-4f) ? std::fmod(std::max(0.0f, timeSec), m_cgaDurationSec) : 0.0f;

  std::vector<float> locals(static_cast<size_t>(nNodes) * 12);
  for (uint32_t i = 0; i < nNodes; ++i) {
    const auto& nd = m_cgaNodes[i];
    float* local43 = &locals[static_cast<size_t>(i) * 12];
    std::memcpy(local43, nd.bindLocal43, 12 * sizeof(float));

    float pos[3] = {nd.bindPos[0], nd.bindPos[1], nd.bindPos[2]};
    float q[4] = {nd.bindQuat[0], nd.bindQuat[1], nd.bindQuat[2], nd.bindQuat[3]};
    float scl[3] = {nd.bindScale[0], nd.bindScale[1], nd.bindScale[2]};
    bool overrideLocal = false;

    if (nd.posCtrlId >= 0) {
      auto it = m_cgaControllers.find(nd.posCtrlId);
      if (it != m_cgaControllers.end() && it->second) {
        EvaluatedControllerSample s;
        it->second->Sample(tWrap, s);
        if (s.hasPos) {
          std::memcpy(pos, s.pos, 12);
          overrideLocal = true;
        }
      }
    }
    if (nd.rotCtrlId >= 0) {
      auto it = m_cgaControllers.find(nd.rotCtrlId);
      if (it != m_cgaControllers.end() && it->second) {
        EvaluatedControllerSample s;
        it->second->Sample(tWrap, s);
        if (s.hasRot) {
          std::memcpy(q, s.q_xyzw, 16);
          overrideLocal = true;
        }
      }
    }
    if (nd.sclCtrlId >= 0) {
      auto it = m_cgaControllers.find(nd.sclCtrlId);
      if (it != m_cgaControllers.end() && it->second) {
        EvaluatedControllerSample s;
        it->second->Sample(tWrap, s);
        if (s.hasScale) {
          std::memcpy(scl, s.scale, 12);
          overrideLocal = true;
        }
      }
    }
    if (overrideLocal) {
      QuatPosToMat43(q, pos, local43);
      for (int r = 0; r < 3; ++r) {
        local43[r * 3 + 0] *= scl[r];
        local43[r * 3 + 1] *= scl[r];
        local43[r * 3 + 2] *= scl[r];
      }
    }
  }

  m_globalBones43.resize(static_cast<size_t>(nNodes) * 12);
  std::vector<uint8_t> done(nNodes, 0);
  auto computeGlobal = [&](auto& self, uint32_t idx) -> void {
    if (done[idx]) return;
    done[idx] = 1;
    const auto& nd = m_cgaNodes[idx];
    const float* local43 = &locals[static_cast<size_t>(idx) * 12];
    float* g43 = &m_globalBones43[static_cast<size_t>(idx) * 12];
    if (nd.parentIdx >= 0 && static_cast<uint32_t>(nd.parentIdx) < nNodes && nd.parentIdx != static_cast<int32_t>(idx)) {
      self(self, static_cast<uint32_t>(nd.parentIdx));
      MulMat43(local43, &m_globalBones43[static_cast<size_t>(nd.parentIdx) * 12], g43);
    } else {
      std::memcpy(g43, local43, 12 * sizeof(float));
    }
  };
  for (uint32_t i = 0; i < nNodes; ++i) {
    computeGlobal(computeGlobal, i);
  }
  RebuildPalettes(1.0f, 0.0f);
}

void CryAnimationRuntime::RebuildPalettes(float scale, float rootOffsetY) {
  const uint32_t nBones = GetBoneCount();
  if (nBones == 0) return;

  m_globalBones44.resize(static_cast<size_t>(nBones) * 16);
  const uint32_t palCount = std::min(nBones, kMaxGpuSkinBones);
  m_gpuPalette3x4.resize(static_cast<size_t>(palCount) * 12);

  for (uint32_t i = 0; i < nBones; ++i) {
    const float* g43 = &m_globalBones43[i * 12];
    float* g44 = &m_globalBones44[i * 16];
    g44[0]  = g43[0];  g44[1]  = g43[1];  g44[2]  = g43[2];  g44[3]  = 0.0f;
    g44[4]  = g43[3];  g44[5]  = g43[4];  g44[6]  = g43[5];  g44[7]  = 0.0f;
    g44[8]  = g43[6];  g44[9]  = g43[7];  g44[10] = g43[8];  g44[11] = 0.0f;
    g44[12] = g43[9];  g44[13] = g43[10]; g44[14] = g43[11]; g44[15] = 1.0f;

    if (i < palCount) {
      float skin43[12];
      if (!m_bones.empty()) {
        if (!m_boneOverrides.empty()) {
          auto oit = m_boneOverrides.find(i);
          if (oit != m_boneOverrides.end()) {
            const auto& ov = oit->second;
            float scaledG43[12];
            for (int r = 0; r < 3; ++r) {
              scaledG43[r * 3 + 0] = g43[r * 3 + 0] * ov.skinScale[r];
              scaledG43[r * 3 + 1] = g43[r * 3 + 1] * ov.skinScale[r];
              scaledG43[r * 3 + 2] = g43[r * 3 + 2] * ov.skinScale[r];
            }
            scaledG43[9] = g43[9];
            scaledG43[10] = g43[10];
            scaledG43[11] = g43[11];
            MulMat43(m_bones[i].invInitPose43, scaledG43, skin43);
          } else {
            MulMat43(m_bones[i].invInitPose43, g43, skin43);
          }
        } else {
          MulMat43(m_bones[i].invInitPose43, g43, skin43);
        }
        ConvertCry43ToWeb3x4RowMajor(skin43, scale, rootOffsetY, &m_gpuPalette3x4[i * 12]);
      } else if (i < m_cgaNodes.size()) {
        MulMat43(m_cgaNodes[i].invBindGlobal43, g43, skin43);
        ConvertCry43ToWeb3x4RowMajor(skin43, 1.0f, 0.0f, &m_gpuPalette3x4[i * 12]);
      } else {
        ConvertCry43ToWeb3x4RowMajor(g43, 1.0f, 0.0f, &m_gpuPalette3x4[i * 12]);
      }
    }
  }
}

void CryAnimationRuntime::SkinSlotsOnCpu() {
  if (m_bones.empty() || m_globalBones44.empty()) return;
  const uint32_t nBones = static_cast<uint32_t>(m_bones.size());

  for (auto& slot : m_slots) {
    if (!slot.skinHandle || !slot.skinHandle->IsValid()) continue;
    if (slot.renderVertToGeomVert.size() != slot.baseMesh.vertexCount) continue;

    slot.skinHandle->SkinPositionsAndNormals(
      m_globalBones44.data(),
      nBones,
      slot.skinPosXYZ.data(),
      slot.skinNrmXYZ.data()
    );
    for (const auto& mr : slot.morphs) {
      if (mr.handle && std::fabs(mr.weight) > 1e-4f) {
        mr.handle->ApplyMorph(m_globalBones44.data(), nBones, mr.weight, slot.skinPosXYZ.data());
      }
    }

    const float sc = slot.scale;
    float minB[3] = { 1e9f, 1e9f, 1e9f };
    float maxB[3] = { -1e9f, -1e9f, -1e9f };
    float* outVerts = slot.baseMesh.interleavedVerts.data();
    for (uint32_t rv = 0; rv < slot.baseMesh.vertexCount; ++rv) {
      const uint32_t gv = slot.renderVertToGeomVert[rv];
      if (gv >= slot.numGeomVerts) continue;
      const float wx = slot.skinPosXYZ[gv * 3 + 0] * sc;
      const float wy = slot.skinPosXYZ[gv * 3 + 2] * sc + slot.rootOffsetY;
      const float wz = -slot.skinPosXYZ[gv * 3 + 1] * sc;
      const float nx = slot.skinNrmXYZ[gv * 3 + 0];
      const float ny = slot.skinNrmXYZ[gv * 3 + 2];
      const float nz = -slot.skinNrmXYZ[gv * 3 + 1];

      outVerts[rv * 8 + 0] = wx;
      outVerts[rv * 8 + 1] = wy;
      outVerts[rv * 8 + 2] = wz;
      outVerts[rv * 8 + 3] = nx;
      outVerts[rv * 8 + 4] = ny;
      outVerts[rv * 8 + 5] = nz;

      minB[0] = std::min(minB[0], wx); minB[1] = std::min(minB[1], wy); minB[2] = std::min(minB[2], wz);
      maxB[0] = std::max(maxB[0], wx); maxB[1] = std::max(maxB[1], wy); maxB[2] = std::max(maxB[2], wz);
    }
    std::memcpy(slot.baseMesh.minBounds, minB, 12);
    std::memcpy(slot.baseMesh.maxBounds, maxB, 12);
  }
}

bool CryAnimationRuntime::EvaluateAndSkin(float timeSec, bool cpuSkinVertices) {
  if (!m_cgaNodes.empty()) {
    EvaluateCgaPoseAt(timeSec);
    return true;
  }
  if (m_bones.empty()) return false;
  const float tClamped = std::max(0.0f, timeSec);
  for (int li = 0; li < kNumLayers; ++li) {
    auto& l = m_layers[li];
    if (!l.active || !l.hasSnapshot || l.crossfadeDuration <= 1e-4f) continue;
    if (l.crossfadeElapsed < l.crossfadeDuration) {
      const float dt = (tClamped >= l.lastEvalAbsSec) ? (tClamped - l.lastEvalAbsSec) : tClamped;
      l.crossfadeElapsed = std::min(l.crossfadeDuration, l.crossfadeElapsed + dt);
    }
    l.lastEvalAbsSec = tClamped;
  }
  EvaluateSkeletonPoseAt(timeSec, m_layers[1].timeSec);
  if (cpuSkinVertices) SkinSlotsOnCpu();
  return true;
}

bool CryAnimationRuntime::AdvanceAndEvaluate(float dtSec, bool cpuSkinVertices) {
  const float dt = std::max(0.0f, dtSec);
  if (!m_cgaNodes.empty()) {
    m_layers[0].timeSec = (m_cgaDurationSec > 1e-4f)
      ? std::fmod(m_layers[0].timeSec + dt, m_cgaDurationSec)
      : (m_layers[0].timeSec + dt);
    EvaluateCgaPoseAt(m_layers[0].timeSec);
    return true;
  }
  if (m_bones.empty()) return false;

  for (int li = 0; li < kNumLayers; ++li) {
    auto& l = m_layers[li];
    if (!l.active) continue;
    l.crossfadeElapsed += dt;
    const float dur = std::max(0.05f, l.clip.durationSec);
    if (l.loop) {
      l.timeSec = std::fmod(l.timeSec + dt, dur);
    } else {
      l.timeSec += dt;
      if (l.timeSec >= dur) {
        if (li == 1) {
          l.active = false;
          l.timeSec = dur;
        } else {
          l.timeSec = dur;
        }
      }
    }
  }

  EvaluateSkeletonPoseAt(m_layers[0].timeSec, m_layers[1].timeSec);
  if (cpuSkinVertices) SkinSlotsOnCpu();
  return true;
}

bool CryAnimationRuntime::SetMorphWeight(const char* morphName, float weight) {
  if (!morphName || !*morphName) return false;
  const std::string target = LowerAscii(morphName);
  bool any = false;
  for (auto& slot : m_slots) {
    for (auto& mr : slot.morphs) {
      const std::string low = LowerAscii(mr.name);
      if (low == target || low == ("#" + target)) {
        mr.weight = weight;
        any = true;
      }
    }
  }
  return any;
}

uint32_t CryAnimationRuntime::GetMorphTargetCount(int slot) const {
  if (slot < 0 || slot >= kMaxSlots) return 0u;
  return static_cast<uint32_t>(m_slots[slot].morphs.size());
}

bool CryAnimationRuntime::SetBoneCustomTransform(
  int32_t boneIdx,
  float skinSx, float skinSy, float skinSz,
  float hierSx, float hierSy, float hierSz,
  float offX, float offY, float offZ
) {
  if (boneIdx < 0 || static_cast<size_t>(boneIdx) >= m_bones.size()) return false;
  BoneCustomOverride ov;
  ov.skinScale[0] = std::max(0.35f, std::min(2.4f, skinSx));
  ov.skinScale[1] = std::max(0.35f, std::min(2.4f, skinSy));
  ov.skinScale[2] = std::max(0.35f, std::min(2.4f, skinSz));
  ov.hierScale[0] = std::max(0.5f, std::min(2.0f, hierSx));
  ov.hierScale[1] = std::max(0.5f, std::min(2.0f, hierSy));
  ov.hierScale[2] = std::max(0.5f, std::min(2.0f, hierSz));
  ov.posOffset[0] = std::max(-15.0f, std::min(15.0f, offX));
  ov.posOffset[1] = std::max(-15.0f, std::min(15.0f, offY));
  ov.posOffset[2] = std::max(-15.0f, std::min(15.0f, offZ));
  m_boneOverrides[static_cast<uint32_t>(boneIdx)] = ov;
  return true;
}

void CryAnimationRuntime::ClearBoneCustomTransforms() {
  m_boneOverrides.clear();
}

float CryAnimationRuntime::GetAnimationDuration(int layer) const {
  if (!m_cgaNodes.empty()) return m_cgaDurationSec;
  if (layer < 0 || layer >= kNumLayers) return 1.0f;
  return m_layers[layer].clip.durationSec;
}

uint32_t CryAnimationRuntime::GetControllerCount(int layer) const {
  if (!m_cgaNodes.empty()) return static_cast<uint32_t>(m_cgaControllers.size());
  if (layer < 0 || layer >= kNumLayers) return 0u;
  return static_cast<uint32_t>(m_layers[layer].clip.tracks0829.size() + m_layers[layer].clip.controllersById.size());
}

const char* CryAnimationRuntime::GetAnimationName(int layer) const {
  if (layer < 0 || layer >= kNumLayers) return "";
  return m_layers[layer].clip.name.c_str();
}

const char* CryAnimationRuntime::GetBoneName(uint32_t idx) const {
  if (!m_cgaNodes.empty()) {
    return (idx < m_cgaNodes.size()) ? m_cgaNodes[idx].name.c_str() : "";
  }
  return (idx < m_bones.size()) ? m_bones[idx].name.c_str() : "";
}

int32_t CryAnimationRuntime::FindBoneIndex(const char* boneName) const {
  if (!boneName || !*boneName) return -1;
  const std::string low = LowerAscii(boneName);

  if (!m_cgaNodes.empty()) {
    auto it = m_cgaNodeByName.find(low);
    return (it != m_cgaNodeByName.end()) ? static_cast<int32_t>(it->second) : -1;
  }

  for (size_t i = 0; i < m_bones.size(); ++i) {
    if (m_bones[i].lowerName == low) return static_cast<int32_t>(i);
  }
  const char* alias = MapBoneSocketAlias(low);
  if (alias) {
    for (size_t i = 0; i < m_bones.size(); ++i) {
      if (m_bones[i].lowerName == alias) return static_cast<int32_t>(i);
    }
  }
  return -1;
}

bool CryAnimationRuntime::GetBoneMatrix44Web(const char* boneName, float outMat44ColMajor[16]) const {
  const int32_t idx = FindBoneIndex(boneName);
  if (idx < 0) return false;
  return GetBoneMatrix44WebByIndex(static_cast<uint32_t>(idx), outMat44ColMajor);
}

bool CryAnimationRuntime::GetBoneMatrix44WebByIndex(uint32_t idx, float outMat44ColMajor[16]) const {
  if (!outMat44ColMajor || idx * 12u + 11u >= m_globalBones43.size()) return false;
  if (!m_cgaNodes.empty()) {
    ConvertCry43ToWeb44ColMajor(&m_globalBones43[idx * 12u], 1.0f, 0.0f, outMat44ColMajor);
    return true;
  }
  ConvertCry43ToWeb44ColMajor(&m_globalBones43[idx * 12u], m_modelScale, m_rootOffsetY, outMat44ColMajor);
  return true;
}

const SkinnedCharacterSlot* CryAnimationRuntime::GetSlot(int slot) const {
  if (slot < 0 || slot >= kMaxSlots || (m_slots[slot].baseMesh.vertexCount == 0 && !m_slots[slot].skinHandle)) {
    return nullptr;
  }
  return &m_slots[slot];
}

} // namespace aion_wasm
