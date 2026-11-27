// engine-wasm/src/CryAnimationAion.h
// AION Classic 5.0 CryAnimation runtime:
//  - Skeleton loader (lf.cgf: 0x0290 BONE_ENTITY hierarchy + 0x0745 names + 0x0001 initial 4x3 matrices)
//  - Skinned character CGF loader (HasBoneInfo CryLink weights -> real CryAnimation CrySkinFull)
//  - Keyframe CAF loader (ver 0x0829 controllers + 0x0918 TIMING_CHUNK_DESC)
//  - Per-frame hierarchical FK + CPU WASM skinning emitting WebGPU Y-up stride-8 interleaved vertices

#pragma once

#include "CryStaticModelAion.h"
#include "CryAnimationBridge.h"
#include <cstdint>
#include <memory>
#include <string>
#include <unordered_map>
#include <vector>

namespace aion_wasm {

struct SkeletonBoneDesc {
  int32_t boneId = 0;
  int32_t parentId = -1;
  uint32_t nChildren = 0;
  uint32_t controllerId = 0;
  std::string name;
  float initPose43[12] = {1,0,0, 0,1,0, 0,0,1, 0,0,0};
  float relBind43[12]  = {1,0,0, 0,1,0, 0,0,1, 0,0,0};
};

struct CafKey0829 {
  int32_t timeTicks = 0;
  float pos[3] = {0.0f, 0.0f, 0.0f};
  float q_xyzw[4] = {0.0f, 0.0f, 0.0f, 1.0f};
};

struct CafControllerTrack {
  uint32_t controllerId = 0;
  std::vector<CafKey0829> keys;
};

struct LoadedCafAnimation {
  std::string name;
  float secsPerTick = 1.0f / 4800.0f;
  int32_t ticksPerFrame = 160;
  int32_t startFrame = 0;
  int32_t endFrame = 0;
  float durationSec = 1.0f;
  std::unordered_map<uint32_t, CafControllerTrack> tracksByControllerId;
};

struct SkinnedCharacterSlot {
  LoadedCgfMesh baseMesh;
  uint32_t numGeomVerts = 0;
  std::vector<uint32_t> renderVertToGeomVert; // len = baseMesh.vertexCount
  std::vector<float> skinPosXYZ;            // len = numGeomVerts * 3 (Cry Z-up)
  std::vector<float> skinNrmXYZ;            // len = numGeomVerts * 3 (Cry Z-up)
  std::unique_ptr<ICrySkinHandle> skinHandle;
  float scale = 0.01f;
  float rootOffsetY = 0.0f;
};

class CryAnimationRuntime {
public:
  void Reset();
  bool LoadSkeletonFromPak(const char* virtualPath);
  bool LoadSkeletonBytes(const uint8_t* data, size_t len);

  bool LoadCafFromPak(const char* virtualPath);
  bool LoadCafBytes(const char* name, const uint8_t* data, size_t len);

  bool LoadSkinnedMeshSlotFromPak(int slot, const char* virtualPath, float scale, float rootOffsetY);
  bool LoadSkinnedMeshSlotBytes(int slot, const char* debugName, const uint8_t* data, size_t len, float scale, float rootOffsetY);

  bool EvaluateAndSkin(float timeSec);

  uint32_t GetBoneCount() const { return static_cast<uint32_t>(m_bones.size()); }
  bool HasAnimation() const { return !m_activeCaf.tracksByControllerId.empty(); }
  float GetAnimationDuration() const { return m_activeCaf.durationSec; }
  uint32_t GetControllerCount() const { return static_cast<uint32_t>(m_activeCaf.tracksByControllerId.size()); }
  const char* GetAnimationName() const { return m_activeCaf.name.c_str(); }
  const char* GetBoneName(uint32_t idx) const;
  const float* GetGlobalBoneMatrices4x4() const { return m_globalBones44.empty() ? nullptr : m_globalBones44.data(); }

  const SkinnedCharacterSlot* GetSlot(int slot) const;

private:
  std::vector<SkeletonBoneDesc> m_bones;
  std::vector<float> m_initPoseFlat;     // 12 * N
  std::vector<float> m_globalBones44;    // 16 * N (row-major Matrix44 matching CrySkinFull::skin)
  LoadedCafAnimation m_activeCaf;
  static constexpr int kMaxSlots = 10; // body, head, leg, hand, foot, shoulder, hair + spare
  SkinnedCharacterSlot m_slots[kMaxSlots];
};

CryAnimationRuntime& GetGlobalAnimationRuntime();

} // namespace aion_wasm
