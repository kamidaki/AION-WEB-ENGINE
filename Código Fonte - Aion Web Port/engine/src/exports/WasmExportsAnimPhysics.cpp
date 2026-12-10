// engine/src/exports/WasmExportsAnimPhysics.cpp
// Exported C ABI: CryAnimation multi-entity runtime, CryPhysics world/PE_LIVING/raycast, and brush.lst/objects.lst.
#include "WasmExportsCommon.h"
#include "CryAnimationAion.h"
#include "CryPhysicsSceneAion.h"

namespace {
static aion_wasm::TerrainMeshBuffer& g_lastTerrain = aion_wasm::g_lastExportedTerrain;
static aion_wasm::ParsedBrushScene g_lastBrushScene;
static aion_wasm::ParsedObjectsScene g_lastObjectsScene;
static aion_wasm::RaycastResult g_lastRayHit;
static aion_wasm::LivingPlayerState g_lastLivingState;
static aion_wasm::SpringArmResult g_lastSpringArm;
} // namespace

// ---------- CryAnimation (Multi-Entity Pool + .cal + .caf 0x0826..0x0829 + .cga + GPU Skinning + BoneAttachments) ----------
AION_EXPORT uint32_t aion_anim_create_instance() {
  return aion_wasm::CreateAnimInstance();
}

AION_EXPORT int aion_anim_destroy_instance(uint32_t handle) {
  return aion_wasm::DestroyAnimInstance(handle) ? 1 : 0;
}

AION_EXPORT uint32_t aion_anim_get_active_instance_count() {
  return aion_wasm::GetActiveAnimInstanceCount();
}

AION_EXPORT void aion_anim_inst_reset(uint32_t handle) {
  if (auto* rt = aion_wasm::GetAnimInstance(handle)) rt->Reset();
}

AION_EXPORT int aion_anim_inst_load_skeleton_from_pak(uint32_t handle, const char* virtualPath) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return (rt && rt->LoadSkeletonFromPak(virtualPath)) ? 1 : 0;
}

AION_EXPORT int aion_anim_inst_load_skeleton_bytes(uint32_t handle, const uint8_t* ptr, uint32_t len) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return (rt && ptr && len > 0 && rt->LoadSkeletonBytes(ptr, len)) ? 1 : 0;
}

AION_EXPORT int aion_anim_inst_load_cal_from_pak(uint32_t handle, const char* virtualPath) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return (rt && rt->LoadCalFromPak(virtualPath)) ? 1 : 0;
}

AION_EXPORT int aion_anim_inst_load_cal_bytes(uint32_t handle, const char* baseDir, const uint8_t* ptr, uint32_t len) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return (rt && ptr && len > 0 && rt->LoadCalBytes(baseDir, ptr, len)) ? 1 : 0;
}

AION_EXPORT const char* aion_anim_inst_get_cal_clip(uint32_t handle, const char* logicalName) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return rt ? rt->ResolveCalClipPath(logicalName) : "";
}

AION_EXPORT uint32_t aion_anim_inst_get_cal_count(uint32_t handle) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return rt ? rt->GetCalClipCount() : 0u;
}

AION_EXPORT int aion_anim_inst_load_caf_from_pak(uint32_t handle, const char* virtualPath, int layer, float blendSec, int loop) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return (rt && rt->LoadCafFromPak(virtualPath, layer, blendSec, loop != 0)) ? 1 : 0;
}

AION_EXPORT int aion_anim_inst_load_caf_bytes(uint32_t handle, const char* name, const uint8_t* ptr, uint32_t len, int layer, float blendSec, int loop) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return (rt && ptr && len > 0 && rt->LoadCafBytes(name, ptr, len, layer, blendSec, loop != 0)) ? 1 : 0;
}

AION_EXPORT int aion_anim_inst_stop_layer(uint32_t handle, int layer, float fadeOutSec) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return (rt && rt->StopLayer(layer, fadeOutSec)) ? 1 : 0;
}

AION_EXPORT int aion_anim_inst_load_cga_from_pak(uint32_t handle, const char* virtualPath, float scale) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return (rt && rt->LoadCgaFromPak(virtualPath, scale)) ? 1 : 0;
}

AION_EXPORT int aion_anim_inst_load_cga_bytes(uint32_t handle, const char* name, const uint8_t* ptr, uint32_t len, float scale) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return (rt && ptr && len > 0 && rt->LoadCgaBytes(name, ptr, len, scale)) ? 1 : 0;
}

AION_EXPORT int aion_anim_inst_load_skinned_slot_from_pak(uint32_t handle, int slot, const char* virtualPath, float scale, float rootOffsetY) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return (rt && rt->LoadSkinnedMeshSlotFromPak(slot, virtualPath, scale, rootOffsetY)) ? 1 : 0;
}

AION_EXPORT int aion_anim_inst_load_skinned_slot_bytes(uint32_t handle, int slot, const char* name, const uint8_t* ptr, uint32_t len, float scale, float rootOffsetY) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return (rt && ptr && len > 0 && rt->LoadSkinnedMeshSlotBytes(slot, name, ptr, len, scale, rootOffsetY)) ? 1 : 0;
}

AION_EXPORT int aion_anim_inst_update(uint32_t handle, float timeSec, int cpuSkinVertices) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return (rt && rt->EvaluateAndSkin(timeSec, cpuSkinVertices != 0)) ? 1 : 0;
}

AION_EXPORT int aion_anim_inst_advance(uint32_t handle, float dtSec, int cpuSkinVertices) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return (rt && rt->AdvanceAndEvaluate(dtSec, cpuSkinVertices != 0)) ? 1 : 0;
}

AION_EXPORT int aion_anim_inst_set_morph_weight(uint32_t handle, const char* morphName, float weight) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return (rt && rt->SetMorphWeight(morphName, weight)) ? 1 : 0;
}

AION_EXPORT uint32_t aion_anim_inst_get_morph_count(uint32_t handle, int slot) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return rt ? rt->GetMorphTargetCount(slot) : 0u;
}

AION_EXPORT int aion_anim_inst_set_bone_custom(
  uint32_t handle, int32_t boneIdx,
  float skinSx, float skinSy, float skinSz,
  float hierSx, float hierSy, float hierSz,
  float offX, float offY, float offZ
) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return (rt && rt->SetBoneCustomTransform(boneIdx, skinSx, skinSy, skinSz, hierSx, hierSy, hierSz, offX, offY, offZ)) ? 1 : 0;
}

AION_EXPORT void aion_anim_inst_clear_bone_customs(uint32_t handle) {
  if (auto* rt = aion_wasm::GetAnimInstance(handle)) rt->ClearBoneCustomTransforms();
}

AION_EXPORT uint32_t aion_anim_inst_get_bone_count(uint32_t handle) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return rt ? rt->GetBoneCount() : 0u;
}

AION_EXPORT uint32_t aion_anim_inst_get_controller_count(uint32_t handle, int layer) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return rt ? rt->GetControllerCount(layer) : 0u;
}

AION_EXPORT float aion_anim_inst_get_duration(uint32_t handle, int layer) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return rt ? rt->GetAnimationDuration(layer) : 1.0f;
}

AION_EXPORT const char* aion_anim_inst_get_bone_name(uint32_t handle, uint32_t boneIndex) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return rt ? rt->GetBoneName(boneIndex) : "";
}

AION_EXPORT int32_t aion_anim_inst_find_bone_index(uint32_t handle, const char* boneName) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return rt ? rt->FindBoneIndex(boneName) : -1;
}

AION_EXPORT int aion_anim_inst_get_bone_matrix(uint32_t handle, const char* boneName, float* outMat16) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return (rt && rt->GetBoneMatrix44Web(boneName, outMat16)) ? 1 : 0;
}

AION_EXPORT int aion_anim_inst_get_bone_matrix_by_idx(uint32_t handle, uint32_t idx, float* outMat16) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return (rt && rt->GetBoneMatrix44WebByIndex(idx, outMat16)) ? 1 : 0;
}

AION_EXPORT const float* aion_anim_inst_get_bone_palette_ptr(uint32_t handle) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return rt ? rt->GetGpuBonePalette3x4() : nullptr;
}

AION_EXPORT uint32_t aion_anim_inst_get_bone_palette_floats(uint32_t handle) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  return rt ? rt->GetGpuBonePaletteFloatCount() : 0u;
}

AION_EXPORT uint32_t aion_anim_inst_slot_get_vertex_count(uint32_t handle, int slot) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  const auto* s = rt ? rt->GetSlot(slot) : nullptr;
  return s ? s->baseMesh.vertexCount : 0u;
}

AION_EXPORT uint32_t aion_anim_inst_slot_get_index_count(uint32_t handle, int slot) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  const auto* s = rt ? rt->GetSlot(slot) : nullptr;
  return s ? s->baseMesh.indexCount : 0u;
}

AION_EXPORT const float* aion_anim_inst_slot_get_vertices_ptr(uint32_t handle, int slot) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  const auto* s = rt ? rt->GetSlot(slot) : nullptr;
  return (s && !s->baseMesh.interleavedVerts.empty()) ? s->baseMesh.interleavedVerts.data() : nullptr;
}

AION_EXPORT const uint8_t* aion_anim_inst_slot_get_skinned64_ptr(uint32_t handle, int slot) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  const auto* s = rt ? rt->GetSlot(slot) : nullptr;
  return (s && !s->skinnedVerts64.empty()) ? s->skinnedVerts64.data() : nullptr;
}

AION_EXPORT uint32_t aion_anim_inst_slot_get_skinned64_bytes(uint32_t handle, int slot) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  const auto* s = rt ? rt->GetSlot(slot) : nullptr;
  return s ? static_cast<uint32_t>(s->skinnedVerts64.size()) : 0u;
}

AION_EXPORT const uint32_t* aion_anim_inst_slot_get_indices_ptr(uint32_t handle, int slot) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  const auto* s = rt ? rt->GetSlot(slot) : nullptr;
  return (s && !s->baseMesh.indices.empty()) ? s->baseMesh.indices.data() : nullptr;
}

AION_EXPORT const char* aion_anim_inst_slot_get_texture(uint32_t handle, int slot, int mapKind) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  const auto* s = rt ? rt->GetSlot(slot) : nullptr;
  if (!s) return "";
  switch (mapKind) {
    case 0: return s->baseMesh.primaryDiffuseTexture.c_str();
    case 1: return s->baseMesh.material.normalTex.c_str();
    case 2: return s->baseMesh.material.specularTex.c_str();
    case 3: return s->baseMesh.material.emissiveTex.c_str();
    case 4: return s->baseMesh.material.shaderName.c_str();
    default: return "";
  }
}

AION_EXPORT float aion_anim_inst_slot_get_mtl_param(uint32_t handle, int slot, int idx) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  const auto* s = rt ? rt->GetSlot(slot) : nullptr;
  if (!s) return 0.0f;
  switch (idx) {
    case 0: return s->baseMesh.material.specLevel;
    case 1: return s->baseMesh.material.specShininess;
    case 2: return s->baseMesh.material.selfIllum;
    case 3: return s->baseMesh.material.twoSided ? 1.0f : 0.0f;
    case 4: return s->baseMesh.material.additive ? 1.0f : 0.0f;
    case 5: return s->baseMesh.material.opacity;
    case 6: return s->baseMesh.material.alphaTest;
    default: return 0.0f;
  }
}

AION_EXPORT float aion_anim_inst_slot_get_bound(uint32_t handle, int slot, int idx) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  const auto* s = rt ? rt->GetSlot(slot) : nullptr;
  if (!s) return 0.0f;
  if (idx >= 0 && idx < 3) return s->baseMesh.minBounds[idx];
  if (idx >= 3 && idx < 6) return s->baseMesh.maxBounds[idx - 3];
  return 0.0f;
}

AION_EXPORT uint32_t aion_anim_inst_slot_get_submesh_count(uint32_t handle, int slot) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  const auto* s = rt ? rt->GetSlot(slot) : nullptr;
  return s ? static_cast<uint32_t>(s->baseMesh.submeshes.size()) : 0u;
}

AION_EXPORT uint32_t aion_anim_inst_slot_get_submesh_first_index(uint32_t handle, int slot, int subIdx) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  const auto* s = rt ? rt->GetSlot(slot) : nullptr;
  if (!s || subIdx < 0 || static_cast<size_t>(subIdx) >= s->baseMesh.submeshes.size()) return 0u;
  return s->baseMesh.submeshes[subIdx].firstIndex;
}

AION_EXPORT uint32_t aion_anim_inst_slot_get_submesh_index_count(uint32_t handle, int slot, int subIdx) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  const auto* s = rt ? rt->GetSlot(slot) : nullptr;
  if (!s || subIdx < 0 || static_cast<size_t>(subIdx) >= s->baseMesh.submeshes.size()) return 0u;
  return s->baseMesh.submeshes[subIdx].indexCount;
}

AION_EXPORT const char* aion_anim_inst_slot_get_submesh_texture(uint32_t handle, int slot, int subIdx, int mapKind) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  const auto* s = rt ? rt->GetSlot(slot) : nullptr;
  if (!s || subIdx < 0 || static_cast<size_t>(subIdx) >= s->baseMesh.submeshes.size()) return "";
  const auto& m = s->baseMesh.submeshes[subIdx].material;
  switch (mapKind) {
    case 0: return m.diffuseTex.c_str();
    case 1: return m.normalTex.c_str();
    case 2: return m.specularTex.c_str();
    case 3: return m.emissiveTex.c_str();
    case 4: return m.shaderName.c_str();
    default: return "";
  }
}

AION_EXPORT float aion_anim_inst_slot_get_submesh_mtl_param(uint32_t handle, int slot, int subIdx, int idx) {
  auto* rt = aion_wasm::GetAnimInstance(handle);
  const auto* s = rt ? rt->GetSlot(slot) : nullptr;
  if (!s || subIdx < 0 || static_cast<size_t>(subIdx) >= s->baseMesh.submeshes.size()) return 0.0f;
  const auto& m = s->baseMesh.submeshes[subIdx].material;
  switch (idx) {
    case 0: return m.specLevel;
    case 1: return m.specShininess;
    case 2: return m.selfIllum;
    case 3: return m.twoSided ? 1.0f : 0.0f;
    case 4: return m.additive ? 1.0f : 0.0f;
    case 5: return m.opacity;
    case 6: return m.alphaTest;
    default: return 0.0f;
  }
}

// Legacy handle=0 wrappers preserved for full API backwards-compatibility
AION_EXPORT void aion_anim_reset() { aion_anim_inst_reset(0); }
AION_EXPORT int aion_anim_load_skeleton_from_pak(const char* virtualPath) { return aion_anim_inst_load_skeleton_from_pak(0, virtualPath); }
AION_EXPORT int aion_anim_load_caf_from_pak(const char* virtualPath) { return aion_anim_inst_load_caf_from_pak(0, virtualPath, 0, 0.18f, 1); }
AION_EXPORT int aion_anim_load_skinned_slot_from_pak(int slot, const char* virtualPath, float scale, float rootOffsetY) {
  return aion_anim_inst_load_skinned_slot_from_pak(0, slot, virtualPath, scale, rootOffsetY);
}
AION_EXPORT int aion_anim_update(float timeSec) { return aion_anim_inst_update(0, timeSec, 1); }
AION_EXPORT uint32_t aion_anim_get_bone_count() { return aion_anim_inst_get_bone_count(0); }
AION_EXPORT uint32_t aion_anim_get_controller_count() { return aion_anim_inst_get_controller_count(0, 0); }
AION_EXPORT float aion_anim_get_duration() { return aion_anim_inst_get_duration(0, 0); }
AION_EXPORT const char* aion_anim_get_bone_name(uint32_t boneIndex) { return aion_anim_inst_get_bone_name(0, boneIndex); }
AION_EXPORT const float* aion_anim_get_bone_matrices_ptr() { return aion_wasm::GetGlobalAnimationRuntime().GetGlobalBoneMatrices4x4(); }
AION_EXPORT uint32_t aion_anim_slot_get_vertex_count(int slot) { return aion_anim_inst_slot_get_vertex_count(0, slot); }
AION_EXPORT uint32_t aion_anim_slot_get_index_count(int slot) { return aion_anim_inst_slot_get_index_count(0, slot); }
AION_EXPORT const float* aion_anim_slot_get_vertices_ptr(int slot) { return aion_anim_inst_slot_get_vertices_ptr(0, slot); }
AION_EXPORT const uint32_t* aion_anim_slot_get_indices_ptr(int slot) { return aion_anim_inst_slot_get_indices_ptr(0, slot); }
AION_EXPORT const char* aion_anim_slot_get_texture(int slot, int mapKind) { return aion_anim_inst_slot_get_texture(0, slot, mapKind); }
AION_EXPORT float aion_anim_slot_get_mtl_param(int slot, int idx) { return aion_anim_inst_slot_get_mtl_param(0, slot, idx); }
AION_EXPORT float aion_anim_slot_get_bound(int slot, int idx) { return aion_anim_inst_slot_get_bound(0, slot, idx); }

// ---------- CryPhysics + CryEntitySystem + brush.lst Scene Placement ----------
AION_EXPORT void aion_phys_reset() {
  aion_wasm::PhysicsResetWorld();
  g_lastRayHit = aion_wasm::RaycastResult{};
  g_lastLivingState = aion_wasm::LivingPlayerState{};
  g_lastSpringArm = aion_wasm::SpringArmResult{};
}

AION_EXPORT int aion_phys_register_last_terrain() {
  if (g_lastTerrain.vertexCount < 4) return 0;
  return aion_wasm::PhysicsRegisterTerrainTriMesh(
    g_lastTerrain.interleavedVerts.data(),
    g_lastTerrain.vertexCount,
    g_lastTerrain.indices.data(),
    g_lastTerrain.indexCount,
    g_lastTerrain.surfaceIds.empty() ? nullptr : g_lastTerrain.surfaceIds.data(),
    static_cast<uint32_t>(g_lastTerrain.surfaceIds.size())
  ) ? 1 : 0;
}

AION_EXPORT int32_t aion_phys_register_box(const char* label, float minX, float minY, float minZ, float maxX, float maxY, float maxZ, int32_t preferredId) {
  const float minB[3] = {minX, minY, minZ};
  const float maxB[3] = {maxX, maxY, maxZ};
  return aion_wasm::PhysicsRegisterEntityBox(label, minB, maxB, preferredId);
}

AION_EXPORT int32_t aion_phys_register_obb(
  const char* label,
  float cx, float cy, float cz,
  float hx, float hy, float hz,
  const float* rot3x3ColMajor,
  int32_t preferredId
) {
  const float c[3] = {cx, cy, cz};
  const float h[3] = {hx, hy, hz};
  return aion_wasm::PhysicsRegisterEntityObb(label, c, h, rot3x3ColMajor, preferredId);
}

AION_EXPORT int32_t aion_phys_register_trimesh(
  const char* label,
  const float* verts3Ptr,
  uint32_t vertCount,
  const uint32_t* indicesPtr,
  uint32_t indexCount,
  const float* modelMatrix16Ptr,
  int32_t preferredId
) {
  return aion_wasm::PhysicsRegisterTriMesh(label, verts3Ptr, vertCount, indicesPtr, indexCount, modelMatrix16Ptr, preferredId);
}

AION_EXPORT int aion_phys_unregister_entity(int32_t entityId) {
  return aion_wasm::PhysicsUnregisterEntity(entityId) ? 1 : 0;
}

AION_EXPORT int aion_phys_update_box(int32_t entityId, float minX, float minY, float minZ, float maxX, float maxY, float maxZ) {
  const float minB[3] = {minX, minY, minZ};
  const float maxB[3] = {maxX, maxY, maxZ};
  return aion_wasm::PhysicsUpdateEntityBox(entityId, minB, maxB) ? 1 : 0;
}

AION_EXPORT int aion_phys_raycast(float ox, float oy, float oz, float dx, float dy, float dz, float maxDist) {
  const float org[3] = {ox, oy, oz};
  const float dir[3] = {dx, dy, dz};
  return aion_wasm::PhysicsRaycast(org, dir, maxDist, g_lastRayHit) ? 1 : 0;
}

AION_EXPORT int32_t aion_phys_get_hit_entity_id() { return g_lastRayHit.entityId; }
AION_EXPORT int32_t aion_phys_get_hit_is_terrain() { return g_lastRayHit.isTerrain; }
AION_EXPORT float aion_phys_get_hit_distance() { return g_lastRayHit.distance; }
AION_EXPORT float aion_phys_get_hit_vec(int idx) {
  if (idx >= 0 && idx < 3) return g_lastRayHit.hitPos[idx];
  if (idx >= 3 && idx < 6) return g_lastRayHit.hitNormal[idx - 3];
  return 0.0f;
}
AION_EXPORT const char* aion_phys_get_hit_label() { return g_lastRayHit.entityLabel.c_str(); }
AION_EXPORT uint32_t aion_phys_get_entity_count() { return aion_wasm::PhysicsGetEntityCount(); }

AION_EXPORT int32_t aion_phys_create_living(float x, float y, float z, float radius, float height) {
  const int32_t id = aion_wasm::PhysicsCreateLivingPlayer(x, y, z, radius, height);
  if (id < 0 || !aion_wasm::PhysicsGetLivingPlayerState(g_lastLivingState)) {
    g_lastLivingState = aion_wasm::LivingPlayerState{};
  }
  return id;
}

AION_EXPORT int aion_phys_set_living_pos(float x, float y, float z, int resetVelocity) {
  const bool ok = aion_wasm::PhysicsSetLivingPlayerPos(x, y, z, resetVelocity != 0);
  if (ok) aion_wasm::PhysicsGetLivingPlayerState(g_lastLivingState);
  return ok ? 1 : 0;
}

AION_EXPORT int aion_phys_step_living(float dt, float wishVelX, float wishVelY, float wishVelZ, int jumpFlag, int flyMode) {
  const bool ok = aion_wasm::PhysicsStepLivingPlayer(dt, wishVelX, wishVelY, wishVelZ, jumpFlag, flyMode, g_lastLivingState);
  if (!ok) g_lastLivingState = aion_wasm::LivingPlayerState{};
  return ok ? 1 : 0;
}

AION_EXPORT float aion_phys_get_living_vec(int idx) {
  if (idx >= 0 && idx < 3) return g_lastLivingState.pos[idx];
  if (idx >= 3 && idx < 6) return g_lastLivingState.vel[idx - 3];
  if (idx >= 6 && idx < 9) return g_lastLivingState.groundNormal[idx - 6];
  if (idx == 9) return g_lastLivingState.groundHeight;
  if (idx >= 10 && idx < 13) return g_lastLivingState.camOffset[idx - 10];
  return 0.0f;
}

AION_EXPORT int aion_phys_get_living_flags() {
  return (g_lastLivingState.active ? 1 : 0) |
         (g_lastLivingState.bFlying ? 2 : 0) |
         (g_lastLivingState.bOnStairs ? 4 : 0) |
         (g_lastLivingState.bInWater ? 8 : 0) |
         ((g_lastLivingState.moveMode & 3) << 4);
}

AION_EXPORT int32_t aion_phys_get_living_entity_id() {
  return g_lastLivingState.active ? g_lastLivingState.entityId : -1;
}

AION_EXPORT int aion_phys_camera_spring_arm(
  float pivotX, float pivotY, float pivotZ,
  float camDirX, float camDirY, float camDirZ,
  float desiredDist, float minDist, float radiusPad,
  float smoothAlpha, int resetHistory
) {
  return aion_wasm::PhysicsComputeCameraSpringArm(
    pivotX, pivotY, pivotZ,
    camDirX, camDirY, camDirZ,
    desiredDist, minDist, radiusPad,
    smoothAlpha, resetHistory != 0,
    g_lastSpringArm
  ) ? 1 : 0;
}

AION_EXPORT float aion_phys_get_cam_spring_vec(int idx) {
  if (idx >= 0 && idx < 3) return g_lastSpringArm.cameraPos[idx];
  if (idx >= 3 && idx < 6) return g_lastSpringArm.hitPos[idx - 3];
  if (idx >= 6 && idx < 9) return g_lastSpringArm.hitNormal[idx - 6];
  if (idx == 9) return g_lastSpringArm.resolvedDistance;
  if (idx == 10) return g_lastSpringArm.hitDistance;
  return 0.0f;
}

AION_EXPORT int aion_phys_get_cam_spring_flags() {
  return g_lastSpringArm.occluded ? 1 : 0;
}

AION_EXPORT int aion_scene_parse_brush_lst_from_pak(const char* virtualPath, float worldScale) {
  return aion_wasm::ParseBrushLstFromPak(virtualPath, worldScale, g_lastBrushScene) ? 1 : 0;
}

AION_EXPORT uint32_t aion_scene_get_brush_geom_count() {
  return static_cast<uint32_t>(g_lastBrushScene.geoms.size());
}

AION_EXPORT const char* aion_scene_get_brush_geom_name(uint32_t idx) {
  if (idx >= g_lastBrushScene.geoms.size()) return "";
  return g_lastBrushScene.geoms[idx].filename.c_str();
}

AION_EXPORT uint32_t aion_scene_get_brush_instance_count() {
  return static_cast<uint32_t>(g_lastBrushScene.instances.size());
}

AION_EXPORT int32_t aion_scene_get_brush_instance_geom(uint32_t idx) {
  if (idx >= g_lastBrushScene.instances.size()) return -1;
  return g_lastBrushScene.instances[idx].geomIndex;
}

AION_EXPORT int32_t aion_scene_get_brush_instance_id(uint32_t idx) {
  if (idx >= g_lastBrushScene.instances.size()) return -1;
  return g_lastBrushScene.instances[idx].rawId;
}

AION_EXPORT const float* aion_scene_get_brush_instance_matrix(uint32_t idx) {
  if (idx >= g_lastBrushScene.instances.size()) return nullptr;
  return g_lastBrushScene.instances[idx].modelMatrix;
}
AION_EXPORT int aion_scene_get_brush_geom_is_collision(uint32_t idx) {
  if (idx >= g_lastBrushScene.geoms.size()) return 0;
  return g_lastBrushScene.geoms[idx].isCollisionOnly ? 1 : 0;
}
AION_EXPORT int aion_scene_get_brush_instance_is_collision(uint32_t idx) {
  if (idx >= g_lastBrushScene.instances.size()) return 0;
  return g_lastBrushScene.instances[idx].isCollisionOnly ? 1 : 0;
}
AION_EXPORT uint32_t aion_scene_get_brush_instance_event_mask(uint32_t idx) {
  if (idx >= g_lastBrushScene.instances.size()) return 0u;
  return g_lastBrushScene.instances[idx].eventMask;
}

AION_EXPORT int aion_scene_parse_objects_lst_from_pak(const char* virtualPath, float mapWorldSize) {
  return aion_wasm::ParseObjectsLstFromPak(virtualPath, mapWorldSize, g_lastObjectsScene) ? 1 : 0;
}
AION_EXPORT uint32_t aion_scene_get_object_count() {
  return g_lastObjectsScene.count;
}
AION_EXPORT const float* aion_scene_get_object_data_ptr() {
  return g_lastObjectsScene.flatRecords.empty() ? nullptr : g_lastObjectsScene.flatRecords.data();
}

