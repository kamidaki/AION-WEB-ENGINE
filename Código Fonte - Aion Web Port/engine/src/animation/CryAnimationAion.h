// engine-wasm/src/CryAnimationAion.h
// AION Classic 5.0 CryAnimation Multi-Entity Runtime:
//  - Multi-instance handle pool (handle 0 = legacy default local PC; 1..N = remote PCs / NPCs / wings / CGAs)
//  - Skeleton loader (ChunkType_BoneAnim 0x0290 + BoneNameList 0x0745 + BoneInitialPos 0x0001)
//  - Skinned CGF loader (CryLink -> CrySkinFull + 64B GPU Skinning vertex buffer + CrySkinMorph targets)
//  - Animation list (.cal) & clip loader (.caf chunks 0x0826 / 0x0827 / 0x0828 / 0x0829 + TCB/BSpline/CryBone)
//  - 2-layer blending + smooth temporal crossfade + upper/lower-body masking
//  - Rigid .cga hierarchy animation (NODE_CHUNK_DESC_0823 + TCB/Bezier controllers)
//  - IBoneAttachment sockets (Rhand_bone, Lhand_bone, Shield_bone, Wing_bone, Rback_bone, Lback_bone, aliases)
//  - Compact bonePalette mat3x4[128] (12 floats/bone) for GPU Vertex Skinning

#pragma once

#include "CryStaticModelAion.h"
#include "CryAnimationBridge.h"
#include <array>
#include <cstdint>
#include <memory>
#include <string>
#include <unordered_map>
#include <vector>

namespace aion_wasm {

static constexpr uint32_t kMaxGpuSkinBones = 128;

struct SkeletonBoneDesc {
  int32_t boneId = 0;
  int32_t parentId = -1;
  uint32_t nChildren = 0;
  uint32_t controllerId = 0;
  std::string name;
  std::string lowerName;
  bool isUpperBody = false;
  float initPose43[12] = {1,0,0, 0,1,0, 0,0,1, 0,0,0};
  float invInitPose43[12] = {1,0,0, 0,1,0, 0,0,1, 0,0,0};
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
  std::unordered_map<uint32_t, CafControllerTrack> tracks0829;
  std::unordered_map<uint32_t, std::unique_ptr<IControllerHandle>> controllersById;
};

struct AnimLayerState {
  LoadedCafAnimation clip;
  bool active = false;
  bool loop = true;
  float timeSec = 0.0f;
  float layerWeight = 0.0f;
  float crossfadeElapsed = 0.0f;
  float crossfadeDuration = 0.0f;
  float lastEvalAbsSec = 0.0f;
  bool hasSnapshot = false;
  std::vector<float> snapPos3;  // 3 * nBones
  std::vector<float> snapQuat4; // 4 * nBones (xyzw)
};

struct CgaAnimatedNode {
  int32_t chunkId = -1;
  int32_t parentChunkId = -1;
  int32_t parentIdx = -1;
  int32_t objectId = -1;
  std::string name;
  std::string lowerName;
  float bindPos[3] = {0.0f, 0.0f, 0.0f};
  float bindQuat[4] = {0.0f, 0.0f, 0.0f, 1.0f};
  float bindScale[3] = {1.0f, 1.0f, 1.0f};
  float bindLocal43[12] = {1,0,0, 0,1,0, 0,0,1, 0,0,0};
  float bindGlobal43[12] = {1,0,0, 0,1,0, 0,0,1, 0,0,0};
  float invBindGlobal43[12] = {1,0,0, 0,1,0, 0,0,1, 0,0,0};
  int32_t posCtrlId = -1;
  int32_t rotCtrlId = -1;
  int32_t sclCtrlId = -1;
};

struct SlotMorphEntry {
  std::string name;
  float weight = 0.0f;
  std::unique_ptr<ICrySkinMorphHandle> handle;
};

struct SkinnedCharacterSlot {
  LoadedCgfMesh baseMesh;
  uint32_t numGeomVerts = 0;
  std::vector<uint32_t> renderVertToGeomVert; // len = baseMesh.vertexCount
  std::vector<uint8_t> skinnedVerts64;        // len = baseMesh.vertexCount * 64 (static GPU vertex buffer)
  std::vector<float> skinPosXYZ;              // len = numGeomVerts * 3 (Cry Z-up)
  std::vector<float> skinNrmXYZ;              // len = numGeomVerts * 3 (Cry Z-up)
  std::unique_ptr<ICrySkinHandle> skinHandle;
  std::vector<SlotMorphEntry> morphs;
  float scale = 0.01f;
  float rootOffsetY = 0.0f;
};

struct BoneCustomOverride {
  float skinScale[3] = {1.0f, 1.0f, 1.0f};
  float hierScale[3] = {1.0f, 1.0f, 1.0f};
  float posOffset[3] = {0.0f, 0.0f, 0.0f};
};

class CryAnimationRuntime {
public:
  void Reset();
  bool LoadSkeletonFromPak(const char* virtualPath);
  bool LoadSkeletonBytes(const uint8_t* data, size_t len);

  bool LoadCalFromPak(const char* virtualPath);
  bool LoadCalBytes(const char* baseDirHint, const uint8_t* data, size_t len);
  const char* ResolveCalClipPath(const char* logicalName) const;
  uint32_t GetCalClipCount() const { return static_cast<uint32_t>(m_calClips.size()); }

  bool LoadCafFromPak(const char* virtualPath, int layer = 0, float blendSec = 0.18f, bool loop = true);
  bool LoadCafBytes(const char* name, const uint8_t* data, size_t len, int layer = 0, float blendSec = 0.18f, bool loop = true);
  bool StopLayer(int layer, float fadeOutSec = 0.15f);

  bool LoadCgaFromPak(const char* virtualPath, float scale = 0.01f);
  bool LoadCgaBytes(const char* name, const uint8_t* data, size_t len, float scale = 0.01f);
  bool IsCga() const { return !m_cgaNodes.empty(); }

  bool LoadSkinnedMeshSlotFromPak(int slot, const char* virtualPath, float scale, float rootOffsetY);
  bool LoadSkinnedMeshSlotBytes(int slot, const char* debugName, const uint8_t* data, size_t len, float scale, float rootOffsetY);

  bool EvaluateAndSkin(float timeSec, bool cpuSkinVertices = true);
  bool AdvanceAndEvaluate(float dtSec, bool cpuSkinVertices = true);

  bool SetMorphWeight(const char* morphName, float weight);
  uint32_t GetMorphTargetCount(int slot = 0) const;
  bool SetBoneCustomTransform(
    int32_t boneIdx,
    float skinSx, float skinSy, float skinSz,
    float hierSx, float hierSy, float hierSz,
    float offX, float offY, float offZ
  );
  void ClearBoneCustomTransforms();

  uint32_t GetBoneCount() const {
    return m_cgaNodes.empty()
      ? static_cast<uint32_t>(m_bones.size())
      : static_cast<uint32_t>(m_cgaNodes.size());
  }
  bool HasAnimation() const {
    return m_layers[0].active || m_layers[1].active || !m_cgaControllers.empty();
  }
  float GetAnimationDuration(int layer = 0) const;
  uint32_t GetControllerCount(int layer = 0) const;
  const char* GetAnimationName(int layer = 0) const;
  const char* GetBoneName(uint32_t idx) const;
  int32_t FindBoneIndex(const char* boneName) const;
  bool GetBoneMatrix44Web(const char* boneName, float outMat44ColMajor[16]) const;
  bool GetBoneMatrix44WebByIndex(uint32_t idx, float outMat44ColMajor[16]) const;

  const float* GetGlobalBoneMatrices4x4() const { return m_globalBones44.empty() ? nullptr : m_globalBones44.data(); }
  const float* GetGpuBonePalette3x4() const { return m_gpuPalette3x4.empty() ? nullptr : m_gpuPalette3x4.data(); }
  uint32_t GetGpuBonePaletteFloatCount() const { return static_cast<uint32_t>(m_gpuPalette3x4.size()); }

  const SkinnedCharacterSlot* GetSlot(int slot) const;

private:
  void EvaluateSkeletonPoseAt(float layer0TimeSec, float layer1TimeSec);
  void EvaluateCgaPoseAt(float timeSec);
  void SkinSlotsOnCpu();
  void RebuildPalettes(float scale, float rootOffsetY);

  static constexpr int kNumLayers = 2;
  static constexpr int kMaxSlots = 16;

  std::vector<SkeletonBoneDesc> m_bones;
  std::vector<float> m_initPoseFlat;        // 12 * N (Cry Z-up cm)
  std::vector<float> m_curLocalPos3;        // 3 * N
  std::vector<float> m_curLocalQuat4;       // 4 * N (xyzw)
  std::vector<float> m_globalBones43;       // 12 * N (Cry Z-up)
  std::vector<float> m_globalBones44;       // 16 * N (row-major Matrix44 for CrySkinFull)
  std::vector<float> m_gpuPalette3x4;       // 12 * min(N, 128) (Web Y-up row-major 3xvec4 for GPU skinning)
  std::unordered_map<uint32_t, BoneCustomOverride> m_boneOverrides;
  float m_modelScale = 0.01f;
  float m_modelOffset[3] = {0.0f, 0.0f, 0.0f};
  float m_rootOffsetY = 0.0f;

  std::array<AnimLayerState, kNumLayers> m_layers;
  std::unordered_map<std::string, std::string> m_calClips;

  // Rigid .cga hierarchy state
  std::vector<CgaAnimatedNode> m_cgaNodes;
  std::unordered_map<int32_t, std::unique_ptr<IControllerHandle>> m_cgaControllers;
  std::unordered_map<std::string, uint32_t> m_cgaNodeByName;
  float m_cgaDurationSec = 1.0f;
  float m_cgaSecsPerTick = 1.0f / 4800.0f;
  int32_t m_cgaTicksPerFrame = 160;
  int32_t m_cgaStartFrame = 0;
  int32_t m_cgaEndFrame = 0;

  SkinnedCharacterSlot m_slots[kMaxSlots];
};

CryAnimationRuntime& GetGlobalAnimationRuntime();
uint32_t CreateAnimInstance();
bool DestroyAnimInstance(uint32_t handle);
CryAnimationRuntime* GetAnimInstance(uint32_t handle);
uint32_t GetActiveAnimInstanceCount();

} // namespace aion_wasm
