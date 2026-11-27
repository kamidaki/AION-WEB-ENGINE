// engine-wasm/src/CryWasmExports.cpp
// Exported C ABI exposing real CryEngine C++ WASM runtime to browser WebGPU/WebGL2 backends.

#include "WebSystemPal.h"
#include "CryStaticModelAion.h"
#include "DdsDecoder.h"
#include "TerrainH32.h"
#include "CryAnimationAion.h"
#include "CryPhysicsSceneAion.h"
#include "CryFontAion.h"
#include "CryInputAion.h"
#include "CrySoundAion.h"
#include "CryScriptAion.h"
#include "AionXmlAion.h"
#include "AionNetAion.h"
#include <cstdio>

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#include <emscripten/heap.h>
#include <malloc.h>
#define AION_EXPORT extern "C" EMSCRIPTEN_KEEPALIVE
#else
#define AION_EXPORT extern "C"
#endif

namespace {

static std::string g_memStatsJson;

static aion_wasm::LoadedCgfMesh g_lastMesh;
static aion_wasm::DecodedDdsResult g_lastTex;
static aion_wasm::TerrainMeshBuffer g_lastTerrain;
static aion_wasm::ParsedBrushScene g_lastBrushScene;
static aion_wasm::ParsedObjectsScene g_lastObjectsScene;
static aion_wasm::RaycastResult g_lastRayHit;
static aion_wasm::FontRenderResult g_lastFontRender;
static aion_wasm::OggVorbisHeaderInfo g_lastOggInfo;
static std::vector<uint8_t> g_lastPakEntryBytes;
static uint32_t g_lastProbeCdSize = 0;
static uint32_t g_lastProbeMagic = 0;
static aion_wasm::MountedPakEntry g_lastProbedEntry;
static std::vector<aion_wasm::MountedPakEntry> g_lastEntryLayers;

} // namespace

AION_EXPORT int aion_wasm_init() {
  auto* sys = aion_wasm::InitWebCryEngineRuntime();
  aion_wasm::PhysicsResetWorld();
  aion_wasm::FontSystemReset();
  aion_wasm::SoundSystemReset();
  aion_wasm::GetGlobalInputRuntime().ClearKeyState();
  aion_wasm::XmlSystemReset();
  aion_wasm::NetSystemReset();
  aion_wasm::ScriptSystemShutdown();
  aion_wasm::ScriptSystemInit();
  return sys ? 1 : 0;
}

AION_EXPORT const char* aion_wasm_version() {
  return "AION-CryEngine-WASM/5.0 (CrySystem+Cry3DEngine+CryAnimation+CryPhysics+CryEntitySystem+CryFont/FT2+CryInput+CrySound+CryScript/Lua4.1+CryNet/AionXml C++)";
}

AION_EXPORT const char* aion_wasm_get_logs() {
  return aion_wasm::GetWebCrySystem()->GetWebLog()->GetBufferedLogs().c_str();
}

AION_EXPORT int aion_pak_mount(const char* pakName, const uint8_t* bytesPtr, uint32_t byteSize) {
  if (!bytesPtr || byteSize == 0) return 0;
  return aion_wasm::GetWebCrySystem()->GetWebPak()->MountPakFromMemory(pakName, bytesPtr, byteSize) ? 1 : 0;
}

AION_EXPORT int aion_pak_mount_with_root(const char* pakName, const char* bindRoot, int priority, const uint8_t* bytesPtr, uint32_t byteSize) {
  if (!bytesPtr || byteSize == 0) return 0;
  return aion_wasm::GetWebCrySystem()->GetWebPak()->MountPakFromMemoryWithRoot(pakName, bindRoot, priority, bytesPtr, byteSize) ? 1 : 0;
}

AION_EXPORT int32_t aion_pak_probe_eocd(const uint8_t* tailPtr, uint32_t tailSize, uint32_t totalFileSize) {
  uint32_t cdOff = 0, cdSize = 0;
  bool isAion = false;
  if (!aion_wasm::CWebCryPak::ProbeEocdFromTail(tailPtr, tailSize, totalFileSize, cdOff, cdSize, isAion)) {
    g_lastProbeCdSize = 0;
    g_lastProbeMagic = 0;
    return -1;
  }
  g_lastProbeCdSize = cdSize;
  g_lastProbeMagic = isAion ? 1u : 0u;
  return static_cast<int32_t>(cdOff);
}

AION_EXPORT uint32_t aion_pak_get_probe_cd_size() { return g_lastProbeCdSize; }
AION_EXPORT uint32_t aion_pak_get_probe_magic() { return g_lastProbeMagic; }

AION_EXPORT int aion_pak_mount_cd(const char* pakName, const uint8_t* cdPtr, uint32_t cdSize, int isAionMagic) {
  return aion_wasm::GetWebCrySystem()->GetWebPak()->MountPakCentralDirectory(pakName, cdPtr, cdSize, isAionMagic != 0) ? 1 : 0;
}

AION_EXPORT int aion_pak_mount_cd_with_root(const char* pakName, const char* bindRoot, int priority, const uint8_t* cdPtr, uint32_t cdSize, int isAionMagic) {
  return aion_wasm::GetWebCrySystem()->GetWebPak()->MountPakCentralDirectoryWithRoot(pakName, bindRoot, priority, cdPtr, cdSize, isAionMagic != 0) ? 1 : 0;
}

AION_EXPORT int aion_pak_register_loose_file(const char* virtualPath, const uint8_t* dataPtr, uint32_t byteSize) {
  return aion_wasm::GetWebCrySystem()->GetWebPak()->RegisterLooseFile(virtualPath, dataPtr, byteSize) ? 1 : 0;
}

AION_EXPORT int aion_pak_is_entry_cached(const char* virtualPath) {
  return aion_wasm::GetWebCrySystem()->GetWebPak()->IsEntryCached(virtualPath) ? 1 : 0;
}

AION_EXPORT uint32_t aion_pak_get_entry_meta(const char* virtualPath, int fieldIdx) {
  g_lastProbedEntry = aion_wasm::MountedPakEntry{};
  if (!aion_wasm::GetWebCrySystem()->GetWebPak()->GetEntryMeta(virtualPath, g_lastProbedEntry)) {
    return 0;
  }
  switch (fieldIdx) {
    case 0: return 1u;
    case 1: return g_lastProbedEntry.localHeaderOffset;
    case 2: return g_lastProbedEntry.compressedSize;
    case 3: return g_lastProbedEntry.uncompressedSize;
    case 4: return g_lastProbedEntry.method;
    case 5: return g_lastProbedEntry.isAionMagic ? 1u : 0u;
    default: return 0u;
  }
}

AION_EXPORT const char* aion_pak_get_entry_pak_name(const char* virtualPath) {
  if (!aion_wasm::GetWebCrySystem()->GetWebPak()->GetEntryMeta(virtualPath, g_lastProbedEntry)) {
    return "";
  }
  return g_lastProbedEntry.pakName.c_str();
}

AION_EXPORT int aion_pak_cache_entry_slice(const char* virtualPath, const uint8_t* slicePtr, uint32_t sliceSize) {
  return aion_wasm::GetWebCrySystem()->GetWebPak()->CacheEntryFromLocalSlice(virtualPath, slicePtr, sliceSize) ? 1 : 0;
}

AION_EXPORT int aion_pak_evict_entry(const char* virtualPath) {
  return aion_wasm::GetWebCrySystem()->GetWebPak()->EvictCachedEntry(virtualPath) ? 1 : 0;
}

AION_EXPORT void aion_pak_set_cache_budget(uint32_t maxBytes) {
  aion_wasm::GetWebCrySystem()->GetWebPak()->SetCacheBudgetBytes(static_cast<size_t>(maxBytes));
}

AION_EXPORT const char* aion_memory_get_stats_json() {
  size_t pakBytes = 0, pakBudget = 0, pakEntries = 0;
  uint64_t pakLoadedTotal = 0, pakEvictedTotal = 0;
  uint32_t allocFailures = 0;
  aion_wasm::GetWebCrySystem()->GetWebPak()->GetPakCacheStats(
    pakBytes, pakBudget, pakEntries, pakLoadedTotal, pakEvictedTotal, allocFailures
  );
  uint64_t committedBytes = 0;
  uint64_t heapMaxBytes = 2147483648ULL;
  uint64_t heapUsedBytes = 0;
  uint64_t heapFreeBytes = 0;
#ifdef __EMSCRIPTEN__
  committedBytes = static_cast<uint64_t>(emscripten_get_heap_size());
  heapMaxBytes = static_cast<uint64_t>(emscripten_get_heap_max());
  struct mallinfo mi = mallinfo();
  heapUsedBytes = static_cast<uint64_t>(static_cast<size_t>(mi.uordblks));
  heapFreeBytes = static_cast<uint64_t>(static_cast<size_t>(mi.fordblks));
#endif
  char buf[512];
  std::snprintf(
    buf,
    sizeof(buf),
    "{\"wasmHeapUsedBytes\":%llu,\"wasmHeapFreeBytes\":%llu,\"wasmCommittedBytes\":%llu,"
    "\"wasmMaxBytes\":%llu,\"pakCacheBytes\":%llu,\"pakCacheBudgetBytes\":%llu,"
    "\"pakCachedEntries\":%llu,\"pakLoadedTotal\":%llu,\"pakEvictedTotal\":%llu,"
    "\"allocFailures\":%u}",
    static_cast<unsigned long long>(heapUsedBytes),
    static_cast<unsigned long long>(heapFreeBytes),
    static_cast<unsigned long long>(committedBytes),
    static_cast<unsigned long long>(heapMaxBytes),
    static_cast<unsigned long long>(pakBytes),
    static_cast<unsigned long long>(pakBudget),
    static_cast<unsigned long long>(pakEntries),
    static_cast<unsigned long long>(pakLoadedTotal),
    static_cast<unsigned long long>(pakEvictedTotal),
    static_cast<unsigned int>(allocFailures)
  );
  g_memStatsJson = buf;
  return g_memStatsJson.c_str();
}

AION_EXPORT uint32_t aion_pak_get_entry_layer_count(const char* virtualPath) {
  return static_cast<uint32_t>(aion_wasm::GetWebCrySystem()->GetWebPak()->GetEntryLayers(virtualPath, g_lastEntryLayers));
}

AION_EXPORT uint32_t aion_pak_get_entry_layer_meta(uint32_t layerIdx, int fieldIdx) {
  if (layerIdx >= g_lastEntryLayers.size()) return 0u;
  const auto& e = g_lastEntryLayers[layerIdx];
  switch (fieldIdx) {
    case 0: return 1u;
    case 1: return e.localHeaderOffset;
    case 2: return e.compressedSize;
    case 3: return e.uncompressedSize;
    case 4: return e.method;
    case 5: return e.isAionMagic ? 1u : 0u;
    case 6: return aion_wasm::GetWebCrySystem()->GetWebPak()->IsEntryLayerCached(e) ? 1u : 0u;
    default: return 0u;
  }
}

AION_EXPORT const char* aion_pak_get_entry_layer_pak_name(uint32_t layerIdx) {
  if (layerIdx >= g_lastEntryLayers.size()) return "";
  return g_lastEntryLayers[layerIdx].pakName.c_str();
}

AION_EXPORT int aion_pak_cache_entry_layer_slice(const char* virtualPath, uint32_t layerIdx, const uint8_t* slicePtr, uint32_t sliceSize) {
  return aion_wasm::GetWebCrySystem()->GetWebPak()->CacheEntryLayerFromLocalSlice(virtualPath, layerIdx, slicePtr, sliceSize) ? 1 : 0;
}

AION_EXPORT void aion_pak_clear() {
  aion_wasm::GetWebCrySystem()->GetWebPak()->ClearAllPaks();
}

AION_EXPORT int aion_pak_get_entry_count() {
  return aion_wasm::GetWebCrySystem()->GetWebPak()->GetTotalEntryCount();
}

AION_EXPORT const char* aion_pak_get_entry_name(int index) {
  return aion_wasm::GetWebCrySystem()->GetWebPak()->GetEntryPathByIndex(index);
}

AION_EXPORT uint32_t aion_pak_read_entry(const char* virtualPath) {
  g_lastPakEntryBytes.clear();
  if (!aion_wasm::GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, g_lastPakEntryBytes)) {
    return 0;
  }
  return static_cast<uint32_t>(g_lastPakEntryBytes.size());
}

AION_EXPORT const uint8_t* aion_pak_get_entry_data_ptr() {
  return g_lastPakEntryBytes.empty() ? nullptr : g_lastPakEntryBytes.data();
}

// ---------- CGF Loading (CryStaticModel + CGeom + CNodeCGF + CXFile) ----------
AION_EXPORT int aion_load_cgf_from_pak(const char* virtualPath, float scale) {
  g_lastMesh = aion_wasm::LoadedCgfMesh{};
  return aion_wasm::LoadCgfWithCryEngine(virtualPath, scale > 0.0f ? scale : 1.0f, g_lastMesh) ? 1 : 0;
}

AION_EXPORT int aion_load_cgf_bytes(const char* debugName, const uint8_t* dataPtr, uint32_t byteSize, float scale) {
  g_lastMesh = aion_wasm::LoadedCgfMesh{};
  return aion_wasm::LoadCgfFromMemoryWithCryEngine(debugName, dataPtr, byteSize, scale > 0.0f ? scale : 1.0f, g_lastMesh) ? 1 : 0;
}

AION_EXPORT uint32_t aion_mesh_get_vertex_count() { return g_lastMesh.vertexCount; }
AION_EXPORT uint32_t aion_mesh_get_index_count() { return g_lastMesh.indexCount; }
AION_EXPORT uint32_t aion_mesh_get_cgf_version() { return g_lastMesh.cgfVersion; }
AION_EXPORT uint32_t aion_mesh_get_chunk_count() { return g_lastMesh.chunkCount; }
AION_EXPORT const float* aion_mesh_get_vertices_ptr() {
  return g_lastMesh.interleavedVerts.empty() ? nullptr : g_lastMesh.interleavedVerts.data();
}
AION_EXPORT const uint32_t* aion_mesh_get_indices_ptr() {
  return g_lastMesh.indices.empty() ? nullptr : g_lastMesh.indices.data();
}
AION_EXPORT const char* aion_mesh_get_primary_texture() {
  return g_lastMesh.primaryDiffuseTexture.c_str();
}
AION_EXPORT const char* aion_mesh_get_mtl_normal_texture() {
  return g_lastMesh.material.normalTex.c_str();
}
AION_EXPORT const char* aion_mesh_get_mtl_specular_texture() {
  return g_lastMesh.material.specularTex.c_str();
}
AION_EXPORT const char* aion_mesh_get_mtl_emissive_texture() {
  return g_lastMesh.material.emissiveTex.c_str();
}
AION_EXPORT const char* aion_mesh_get_mtl_shader() {
  return g_lastMesh.material.shaderName.c_str();
}
AION_EXPORT float aion_mesh_get_mtl_param(int idx) {
  switch (idx) {
    case 0: return g_lastMesh.material.specLevel;
    case 1: return g_lastMesh.material.specShininess;
    case 2: return g_lastMesh.material.selfIllum;
    case 3: return g_lastMesh.material.opacity;
    case 4: return g_lastMesh.material.alphaTest;
    case 5: return g_lastMesh.material.diffuseColor[0];
    case 6: return g_lastMesh.material.diffuseColor[1];
    case 7: return g_lastMesh.material.diffuseColor[2];
    default: return 0.0f;
  }
}
AION_EXPORT float aion_mesh_get_bound(int idx) {
  if (idx >= 0 && idx < 3) return g_lastMesh.minBounds[idx];
  if (idx >= 3 && idx < 6) return g_lastMesh.maxBounds[idx - 3];
  return 0.0f;
}
AION_EXPORT uint32_t aion_mesh_get_submesh_count() {
  return static_cast<uint32_t>(g_lastMesh.submeshes.size());
}
AION_EXPORT uint32_t aion_mesh_get_submesh_first_index(uint32_t smIdx) {
  return (smIdx < g_lastMesh.submeshes.size()) ? g_lastMesh.submeshes[smIdx].firstIndex : 0u;
}
AION_EXPORT uint32_t aion_mesh_get_submesh_index_count(uint32_t smIdx) {
  return (smIdx < g_lastMesh.submeshes.size()) ? g_lastMesh.submeshes[smIdx].indexCount : 0u;
}
AION_EXPORT const char* aion_mesh_get_submesh_diffuse_tex(uint32_t smIdx) {
  return (smIdx < g_lastMesh.submeshes.size()) ? g_lastMesh.submeshes[smIdx].material.diffuseTex.c_str() : "";
}
AION_EXPORT const char* aion_mesh_get_submesh_normal_tex(uint32_t smIdx) {
  return (smIdx < g_lastMesh.submeshes.size()) ? g_lastMesh.submeshes[smIdx].material.normalTex.c_str() : "";
}
AION_EXPORT const char* aion_mesh_get_submesh_specular_tex(uint32_t smIdx) {
  return (smIdx < g_lastMesh.submeshes.size()) ? g_lastMesh.submeshes[smIdx].material.specularTex.c_str() : "";
}
AION_EXPORT const char* aion_mesh_get_submesh_emissive_tex(uint32_t smIdx) {
  return (smIdx < g_lastMesh.submeshes.size()) ? g_lastMesh.submeshes[smIdx].material.emissiveTex.c_str() : "";
}
AION_EXPORT const char* aion_mesh_get_submesh_shader(uint32_t smIdx) {
  return (smIdx < g_lastMesh.submeshes.size()) ? g_lastMesh.submeshes[smIdx].material.shaderName.c_str() : "";
}
AION_EXPORT float aion_mesh_get_submesh_param(uint32_t smIdx, int paramIdx) {
  if (smIdx >= g_lastMesh.submeshes.size()) return 0.0f;
  const auto& m = g_lastMesh.submeshes[smIdx].material;
  switch (paramIdx) {
    case 0: return m.specLevel;
    case 1: return m.specShininess;
    case 2: return m.selfIllum;
    case 3: return m.opacity;
    case 4: return m.alphaTest;
    case 5: return m.twoSided ? 1.0f : 0.0f;
    case 6: return m.additive ? 1.0f : 0.0f;
    default: return 0.0f;
  }
}

// ---------- DDS Texture Loading ----------
AION_EXPORT int aion_load_dds_from_pak(const char* virtualPath) {
  std::vector<uint8_t> ddsBytes;
  if (!aion_wasm::GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, ddsBytes)) {
    return 0;
  }
  g_lastTex = aion_wasm::DecodedDdsResult{};
  return aion_wasm::ParseAndDecodeDds(ddsBytes.data(), ddsBytes.size(), g_lastTex) ? 1 : 0;
}

AION_EXPORT int aion_load_dds_bytes(const uint8_t* dataPtr, uint32_t byteSize) {
  g_lastTex = aion_wasm::DecodedDdsResult{};
  return aion_wasm::ParseAndDecodeDds(dataPtr, byteSize, g_lastTex) ? 1 : 0;
}

AION_EXPORT uint32_t aion_tex_get_width() { return g_lastTex.width; }
AION_EXPORT uint32_t aion_tex_get_height() { return g_lastTex.height; }
AION_EXPORT uint32_t aion_tex_get_mip_count() { return g_lastTex.mipCount; }
AION_EXPORT uint32_t aion_tex_get_bc_format() { return static_cast<uint32_t>(g_lastTex.compressedFormat); }
AION_EXPORT uint32_t aion_tex_get_bc_bytes_per_row() { return g_lastTex.compressedBytesPerRow; }
AION_EXPORT uint32_t aion_tex_get_bc_size() { return static_cast<uint32_t>(g_lastTex.compressedLevel0.size()); }
AION_EXPORT const uint8_t* aion_tex_get_bc_ptr() {
  return g_lastTex.compressedLevel0.empty() ? nullptr : g_lastTex.compressedLevel0.data();
}
AION_EXPORT uint32_t aion_tex_get_rgba_size() { return static_cast<uint32_t>(g_lastTex.rgba8Level0.size()); }
AION_EXPORT const uint8_t* aion_tex_get_rgba_ptr() {
  return g_lastTex.rgba8Level0.empty() ? nullptr : g_lastTex.rgba8Level0.data();
}

// ---------- Terrain H32 Heightmap Loading ----------
AION_EXPORT int aion_build_h32_from_pak(const char* virtualPath, uint32_t gridRes, float worldSize, float heightScale) {
  std::vector<uint8_t> h32Bytes;
  if (!aion_wasm::GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, h32Bytes)) {
    return 0;
  }
  g_lastTerrain = aion_wasm::TerrainMeshBuffer{};
  return aion_wasm::BuildTerrainFromH32(h32Bytes.data(), h32Bytes.size(), gridRes, worldSize, heightScale, g_lastTerrain) ? 1 : 0;
}

AION_EXPORT int aion_build_h32_region_from_pak(
  const char* virtualPath,
  uint32_t gridRes,
  float mapWorldSize,
  float heightScale,
  float centerCryX,
  float centerCryY,
  float regionSpan) {
  std::vector<uint8_t> h32Bytes;
  if (!aion_wasm::GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, h32Bytes)) {
    return 0;
  }
  g_lastTerrain = aion_wasm::TerrainMeshBuffer{};
  return aion_wasm::BuildTerrainRegionFromH32(
    h32Bytes.data(), h32Bytes.size(), gridRes, mapWorldSize, heightScale, centerCryX, centerCryY, regionSpan, g_lastTerrain) ? 1 : 0;
}

AION_EXPORT int aion_build_h32_tile_from_pak(
  const char* virtualPath,
  uint32_t tileVerts,
  float mapWorldSize,
  float heightScale,
  float minCryX,
  float minCryY,
  float tileSpan) {
  std::vector<uint8_t> h32Bytes;
  if (!aion_wasm::GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, h32Bytes)) {
    return 0;
  }
  g_lastTerrain = aion_wasm::TerrainMeshBuffer{};
  return aion_wasm::BuildTerrainTileFromH32(
    h32Bytes.data(), h32Bytes.size(), tileVerts, mapWorldSize, heightScale, minCryX, minCryY, tileSpan, g_lastTerrain) ? 1 : 0;
}

AION_EXPORT uint32_t aion_terrain_get_vertex_count() { return g_lastTerrain.vertexCount; }
AION_EXPORT uint32_t aion_terrain_get_index_count() { return g_lastTerrain.indexCount; }
AION_EXPORT uint32_t aion_terrain_get_source_dim() { return g_lastTerrain.sourceWidth; }
AION_EXPORT const float* aion_terrain_get_vertices_ptr() {
  return g_lastTerrain.interleavedVerts.empty() ? nullptr : g_lastTerrain.interleavedVerts.data();
}
AION_EXPORT const uint32_t* aion_terrain_get_indices_ptr() {
  return g_lastTerrain.indices.empty() ? nullptr : g_lastTerrain.indices.data();
}
AION_EXPORT const uint8_t* aion_terrain_get_surface_ids_ptr() {
  return g_lastTerrain.surfaceIds.empty() ? nullptr : g_lastTerrain.surfaceIds.data();
}

// ---------- CryAnimation (lf.cgf Skeleton + .caf 0x0829 + CrySkinFull CPU/WASM Skinning) ----------
AION_EXPORT void aion_anim_reset() {
  aion_wasm::GetGlobalAnimationRuntime().Reset();
}

AION_EXPORT int aion_anim_load_skeleton_from_pak(const char* virtualPath) {
  return aion_wasm::GetGlobalAnimationRuntime().LoadSkeletonFromPak(virtualPath) ? 1 : 0;
}

AION_EXPORT int aion_anim_load_caf_from_pak(const char* virtualPath) {
  return aion_wasm::GetGlobalAnimationRuntime().LoadCafFromPak(virtualPath) ? 1 : 0;
}

AION_EXPORT int aion_anim_load_skinned_slot_from_pak(int slot, const char* virtualPath, float scale, float rootOffsetY) {
  return aion_wasm::GetGlobalAnimationRuntime().LoadSkinnedMeshSlotFromPak(slot, virtualPath, scale, rootOffsetY) ? 1 : 0;
}

AION_EXPORT int aion_anim_update(float timeSec) {
  return aion_wasm::GetGlobalAnimationRuntime().EvaluateAndSkin(timeSec) ? 1 : 0;
}

AION_EXPORT uint32_t aion_anim_get_bone_count() {
  return aion_wasm::GetGlobalAnimationRuntime().GetBoneCount();
}

AION_EXPORT uint32_t aion_anim_get_controller_count() {
  return aion_wasm::GetGlobalAnimationRuntime().GetControllerCount();
}

AION_EXPORT float aion_anim_get_duration() {
  return aion_wasm::GetGlobalAnimationRuntime().GetAnimationDuration();
}

AION_EXPORT const char* aion_anim_get_bone_name(uint32_t boneIndex) {
  return aion_wasm::GetGlobalAnimationRuntime().GetBoneName(boneIndex);
}

AION_EXPORT const float* aion_anim_get_bone_matrices_ptr() {
  return aion_wasm::GetGlobalAnimationRuntime().GetGlobalBoneMatrices4x4();
}

AION_EXPORT uint32_t aion_anim_slot_get_vertex_count(int slot) {
  const auto* s = aion_wasm::GetGlobalAnimationRuntime().GetSlot(slot);
  return s ? s->baseMesh.vertexCount : 0u;
}

AION_EXPORT uint32_t aion_anim_slot_get_index_count(int slot) {
  const auto* s = aion_wasm::GetGlobalAnimationRuntime().GetSlot(slot);
  return s ? s->baseMesh.indexCount : 0u;
}

AION_EXPORT const float* aion_anim_slot_get_vertices_ptr(int slot) {
  const auto* s = aion_wasm::GetGlobalAnimationRuntime().GetSlot(slot);
  return (s && !s->baseMesh.interleavedVerts.empty()) ? s->baseMesh.interleavedVerts.data() : nullptr;
}

AION_EXPORT const uint32_t* aion_anim_slot_get_indices_ptr(int slot) {
  const auto* s = aion_wasm::GetGlobalAnimationRuntime().GetSlot(slot);
  return (s && !s->baseMesh.indices.empty()) ? s->baseMesh.indices.data() : nullptr;
}

AION_EXPORT const char* aion_anim_slot_get_texture(int slot, int mapKind) {
  const auto* s = aion_wasm::GetGlobalAnimationRuntime().GetSlot(slot);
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

AION_EXPORT float aion_anim_slot_get_mtl_param(int slot, int idx) {
  const auto* s = aion_wasm::GetGlobalAnimationRuntime().GetSlot(slot);
  if (!s) return 0.0f;
  switch (idx) {
    case 0: return s->baseMesh.material.specLevel;
    case 1: return s->baseMesh.material.specShininess;
    case 2: return s->baseMesh.material.selfIllum;
    case 3: return s->baseMesh.material.twoSided ? 1.0f : 0.0f;
    default: return 0.0f;
  }
}

AION_EXPORT float aion_anim_slot_get_bound(int slot, int idx) {
  const auto* s = aion_wasm::GetGlobalAnimationRuntime().GetSlot(slot);
  if (!s) return 0.0f;
  if (idx >= 0 && idx < 3) return s->baseMesh.minBounds[idx];
  if (idx >= 3 && idx < 6) return s->baseMesh.maxBounds[idx - 3];
  return 0.0f;
}

// ---------- CryPhysics + CryEntitySystem + brush.lst Scene Placement ----------
AION_EXPORT void aion_phys_reset() {
  aion_wasm::PhysicsResetWorld();
}

AION_EXPORT int aion_phys_register_last_terrain() {
  if (g_lastTerrain.vertexCount < 3 || g_lastTerrain.indexCount < 3) return 0;
  return aion_wasm::PhysicsRegisterTerrainTriMesh(
    g_lastTerrain.interleavedVerts.data(),
    g_lastTerrain.vertexCount,
    g_lastTerrain.indices.data(),
    g_lastTerrain.indexCount
  ) ? 1 : 0;
}

AION_EXPORT int32_t aion_phys_register_box(const char* label, float minX, float minY, float minZ, float maxX, float maxY, float maxZ, int32_t preferredId) {
  const float minB[3] = {minX, minY, minZ};
  const float maxB[3] = {maxX, maxY, maxZ};
  return aion_wasm::PhysicsRegisterEntityBox(label, minB, maxB, preferredId);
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

// ---------- CryFont (FreeType 2 TTF Rasterizer -> RGBA8 GPU Atlas) ----------
AION_EXPORT int aion_font_load_from_pak(const char* virtualPath) {
  return aion_wasm::FontLoadFromPak(virtualPath) ? 1 : 0;
}

AION_EXPORT int aion_font_load_bytes(const char* name, const uint8_t* dataPtr, uint32_t byteSize) {
  return aion_wasm::FontLoadFromBytes(name, dataPtr, byteSize) ? 1 : 0;
}

AION_EXPORT int aion_font_render_text_rgba(const char* utf8Text, uint32_t pixelHeight, uint32_t rgbaColor) {
  return aion_wasm::FontRenderTextRgba(utf8Text, pixelHeight, rgbaColor, g_lastFontRender) ? 1 : 0;
}

AION_EXPORT uint32_t aion_font_get_width() { return g_lastFontRender.width; }
AION_EXPORT uint32_t aion_font_get_height() { return g_lastFontRender.height; }
AION_EXPORT uint32_t aion_font_get_rgba_size() { return static_cast<uint32_t>(g_lastFontRender.rgba8.size()); }
AION_EXPORT const uint8_t* aion_font_get_rgba_ptr() {
  return g_lastFontRender.rgba8.empty() ? nullptr : g_lastFontRender.rgba8.data();
}
AION_EXPORT const char* aion_font_get_loaded_name() { return aion_wasm::FontGetLoadedName(); }
AION_EXPORT const char* aion_font_get_family_name() { return aion_wasm::FontGetFamilyName(); }
AION_EXPORT uint32_t aion_font_get_glyph_count() { return aion_wasm::FontGetGlyphCount(); }

// ---------- CryInput (DOM Keyboard/Mouse/Gamepad -> CryEngine IInput & ActionMap) ----------
AION_EXPORT void aion_input_key_event(const char* domCode, int pressed, int modifiers) {
  aion_wasm::GetGlobalInputRuntime().FeedDomKey(domCode, pressed != 0, modifiers);
}

AION_EXPORT void aion_input_mouse_move(float dx, float dy, float absX, float absY) {
  aion_wasm::GetGlobalInputRuntime().FeedMouseMove(dx, dy, absX, absY);
}

AION_EXPORT void aion_input_mouse_button(int button, int pressed, int modifiers) {
  aion_wasm::GetGlobalInputRuntime().FeedMouseButton(button, pressed != 0, modifiers);
}

AION_EXPORT void aion_input_mouse_wheel(float deltaZ) {
  aion_wasm::GetGlobalInputRuntime().FeedMouseWheel(deltaZ);
}

AION_EXPORT void aion_input_gamepad(float lx, float ly, float rx, float ry, uint32_t buttonsMask) {
  aion_wasm::GetGlobalInputRuntime().FeedGamepadState(lx, ly, rx, ry, buttonsMask);
}

AION_EXPORT void aion_input_update(int hasFocus) {
  aion_wasm::GetGlobalInputRuntime().Update(hasFocus != 0);
}

AION_EXPORT void aion_input_clear() {
  aion_wasm::GetGlobalInputRuntime().ClearKeyState();
}

AION_EXPORT int aion_input_is_key_down(const char* domCode) {
  auto& inp = aion_wasm::GetGlobalInputRuntime();
  const int k = inp.GetKeyID(domCode);
  return (k != XKEY_NULL && inp.KeyDown(k)) ? 1 : 0;
}

AION_EXPORT uint32_t aion_input_get_action_mask() { return aion_wasm::GetGlobalInputRuntime().GetActionMask(); }
AION_EXPORT float aion_input_get_move_axis(int axis) {
  auto& inp = aion_wasm::GetGlobalInputRuntime();
  return axis == 0 ? inp.GetMoveAxisX() : inp.GetMoveAxisZ();
}
AION_EXPORT uint32_t aion_input_get_event_count() { return aion_wasm::GetGlobalInputRuntime().GetTotalEventsCount(); }
AION_EXPORT const char* aion_input_get_action_summary() { return aion_wasm::GetGlobalInputRuntime().GetActionSummary(); }

// ---------- CrySoundSystem (OggS Parser + 2D/3D Web Audio Command Queue) ----------
AION_EXPORT void aion_sound_reset() { aion_wasm::SoundSystemReset(); }

AION_EXPORT int aion_sound_inspect_ogg_from_pak(const char* virtualPath) {
  return aion_wasm::SoundInspectOggFromPak(virtualPath, g_lastOggInfo) ? 1 : 0;
}

AION_EXPORT uint32_t aion_sound_get_ogg_sample_rate() { return g_lastOggInfo.sampleRate; }
AION_EXPORT uint32_t aion_sound_get_ogg_channels() { return g_lastOggInfo.channels; }
AION_EXPORT int32_t aion_sound_get_ogg_bitrate() { return g_lastOggInfo.bitrateNominal; }

AION_EXPORT int32_t aion_sound_play_2d(const char* pakEntryPath, float volume, int loop) {
  return aion_wasm::SoundQueuePlay2D(pakEntryPath, volume, loop != 0);
}

AION_EXPORT int32_t aion_sound_play_3d(const char* pakEntryPath, float x, float y, float z, float volume, int loop, float minDist, float maxDist) {
  return aion_wasm::SoundQueuePlay3D(pakEntryPath, x, y, z, volume, loop != 0, minDist, maxDist);
}

AION_EXPORT int32_t aion_sound_play_music(const char* pakEntryPath, float volume, int loop) {
  return aion_wasm::SoundQueuePlayMusic(pakEntryPath, volume, loop != 0);
}

AION_EXPORT void aion_sound_stop_music() { aion_wasm::SoundQueueStopMusic(); }

AION_EXPORT void aion_sound_set_listener(float px, float py, float pz, float fx, float fy, float fz, float ux, float uy, float uz) {
  aion_wasm::SoundSetListener(px, py, pz, fx, fy, fz, ux, uy, uz);
}

AION_EXPORT void aion_sound_set_volumes(float masterVol, float sfxVol, float musicVol) {
  aion_wasm::SoundSetVolumes(masterVol, sfxVol, musicVol);
}

AION_EXPORT uint32_t aion_sound_poll_cmd_count() { return aion_wasm::SoundGetCommandCount(); }

AION_EXPORT uint32_t aion_sound_get_cmd_type(uint32_t idx) {
  const auto* c = aion_wasm::SoundGetCommand(idx);
  return c ? c->type : 0u;
}

AION_EXPORT int32_t aion_sound_get_cmd_channel(uint32_t idx) {
  const auto* c = aion_wasm::SoundGetCommand(idx);
  return c ? c->channelId : 0;
}

AION_EXPORT int aion_sound_get_cmd_loop(uint32_t idx) {
  const auto* c = aion_wasm::SoundGetCommand(idx);
  return (c && c->loop) ? 1 : 0;
}

AION_EXPORT const char* aion_sound_get_cmd_path(uint32_t idx) {
  const auto* c = aion_wasm::SoundGetCommand(idx);
  return c ? c->pakEntryPath.c_str() : "";
}

AION_EXPORT float aion_sound_get_cmd_float(uint32_t idx, int fieldIdx) {
  const auto* c = aion_wasm::SoundGetCommand(idx);
  if (!c) return 0.0f;
  switch (fieldIdx) {
    case 0: return c->pos[0];
    case 1: return c->pos[1];
    case 2: return c->pos[2];
    case 3: return c->forward[0];
    case 4: return c->forward[1];
    case 5: return c->forward[2];
    case 6: return c->up[0];
    case 7: return c->up[1];
    case 8: return c->up[2];
    case 9: return c->volume;
    case 10: return c->minDist;
    case 11: return c->maxDist;
    default: return 0.0f;
  }
}

AION_EXPORT void aion_sound_clear_cmds() { aion_wasm::SoundClearCommands(); }
AION_EXPORT uint32_t aion_sound_get_active_voices() { return aion_wasm::SoundGetActiveVoiceCount(); }
AION_EXPORT const char* aion_sound_get_active_music() { return aion_wasm::SoundGetActiveMusicPath(); }

// ---------- CryScriptSystem (Lua 4.1 VM + ICryPak + CryEngine Binds) ----------
AION_EXPORT int aion_script_eval(const char* luaCode) {
  if (!luaCode) return 0;
  return aion_wasm::ScriptExecuteBuffer(luaCode, std::strlen(luaCode)) ? 1 : 0;
}

AION_EXPORT int aion_script_exec_pak_file(const char* virtualPath) {
  return aion_wasm::ScriptExecuteFileFromPak(virtualPath) ? 1 : 0;
}

AION_EXPORT const char* aion_script_get_output() { return aion_wasm::ScriptGetLastOutput(); }
AION_EXPORT const char* aion_script_get_error() { return aion_wasm::ScriptGetLastError(); }
AION_EXPORT uint32_t aion_script_get_eval_count() { return aion_wasm::ScriptGetEvalCount(); }
AION_EXPORT const char* aion_script_get_cvar(const char* name) { return aion_wasm::ScriptGetCVar(name); }

// ---------- Fase 5: AION 0x80 Binary XML, External Materials & Strings.pak ----------
AION_EXPORT void aion_xml_reset() { aion_wasm::XmlSystemReset(); }
AION_EXPORT int aion_xml_decode_bytes(const char* virtualName, const uint8_t* dataPtr, uint32_t byteLen) {
  return aion_wasm::XmlDecodeFromBytes(virtualName, dataPtr, byteLen) ? 1 : 0;
}
AION_EXPORT int aion_xml_decode_from_pak(const char* virtualPath) {
  return aion_wasm::XmlDecodeFromPak(virtualPath) ? 1 : 0;
}
AION_EXPORT int aion_xml_load_materials_from_pak(const char* virtualPath) {
  return aion_wasm::XmlLoadMaterialsFromPak(virtualPath) ? 1 : 0;
}
AION_EXPORT uint32_t aion_xml_load_strings_from_pak(const char* virtualPath) {
  return aion_wasm::XmlLoadStringsFromPak(virtualPath);
}
AION_EXPORT const char* aion_xml_lookup_string(const char* key) {
  return aion_wasm::XmlLookupString(key);
}
AION_EXPORT const char* aion_xml_lookup_string_by_id(uint32_t id) {
  return aion_wasm::XmlLookupStringById(id);
}
AION_EXPORT uint32_t aion_xml_index_items_from_pak(const char* virtualPath) {
  return aion_wasm::XmlIndexItemsFromPak(virtualPath);
}
AION_EXPORT const char* aion_xml_lookup_item_json(uint32_t itemId) {
  return aion_wasm::XmlLookupItemJson(itemId);
}
AION_EXPORT uint32_t aion_xml_index_npcs_from_pak(const char* virtualPath) {
  return aion_wasm::XmlIndexNpcsFromPak(virtualPath);
}
AION_EXPORT const char* aion_xml_lookup_npc_json(uint32_t npcId) {
  return aion_wasm::XmlLookupNpcJson(npcId);
}
AION_EXPORT const char* aion_xml_fixup_text(const char* rawText) {
  return aion_wasm::XmlFixupText(rawText);
}
AION_EXPORT const char* aion_xml_get_root_tag() { return aion_wasm::XmlGetLastRootTag(); }
AION_EXPORT uint32_t aion_xml_get_node_count() { return aion_wasm::XmlGetLastNodeCount(); }
AION_EXPORT uint32_t aion_xml_get_decoded_count() { return aion_wasm::XmlGetLastDecodedFilesCount(); }
AION_EXPORT const char* aion_xml_get_json() { return aion_wasm::XmlGetLastJson(); }
AION_EXPORT const char* aion_xml_get_materials_json() { return aion_wasm::XmlGetMaterialsJson(); }
AION_EXPORT uint32_t aion_xml_get_material_count() { return aion_wasm::XmlGetMaterialCount(); }
AION_EXPORT uint32_t aion_xml_get_string_count() { return aion_wasm::XmlGetStringCount(); }

// ---------- Fase 5: AION Classic 5.0 CryNet Wire Crypto, Codecs & CIDGenerator ----------
AION_EXPORT void aion_net_reset() { aion_wasm::NetSystemReset(); }
AION_EXPORT void aion_net_login_reset() { aion_wasm::NetLoginReset(); }
AION_EXPORT int aion_net_login_decrypt_server(const uint8_t* bodyPtr, uint32_t bodyLen) {
  return aion_wasm::NetLoginDecryptServerPacket(bodyPtr, bodyLen) ? 1 : 0;
}
AION_EXPORT uint32_t aion_net_login_build_auth_gg() { return aion_wasm::NetLoginBuildAuthGG(); }
AION_EXPORT uint32_t aion_net_login_build_login(const char* user, const char* pass) {
  return aion_wasm::NetLoginBuildLoginPacket(user, pass);
}
AION_EXPORT uint32_t aion_net_login_build_server_list() { return aion_wasm::NetLoginBuildServerListPacket(); }
AION_EXPORT uint32_t aion_net_login_build_play(uint32_t serverId) {
  return aion_wasm::NetLoginBuildPlayPacket(static_cast<uint8_t>(serverId));
}
AION_EXPORT void aion_net_game_reset() { aion_wasm::NetGameReset(); }
AION_EXPORT int aion_net_game_decrypt_server(const uint8_t* bodyPtr, uint32_t bodyLen) {
  return aion_wasm::NetGameDecryptServerPacket(bodyPtr, bodyLen) ? 1 : 0;
}
AION_EXPORT uint32_t aion_net_game_build_version() { return aion_wasm::NetGameBuildVersionCheck(); }
AION_EXPORT uint32_t aion_net_game_build_l2auth() { return aion_wasm::NetGameBuildL2AuthCheck(); }
AION_EXPORT uint32_t aion_net_game_build_char_list() { return aion_wasm::NetGameBuildCharacterList(); }
AION_EXPORT uint32_t aion_net_game_build_enter_world(uint32_t objectId) {
  return aion_wasm::NetGameBuildEnterWorld(objectId);
}
AION_EXPORT uint32_t aion_net_game_build_level_ready() { return aion_wasm::NetGameBuildLevelReady(); }
AION_EXPORT uint32_t aion_net_game_build_create_char(
    const char* accountName, const char* charName, uint32_t gender, uint32_t race, uint32_t classId, uint32_t heightPct) {
  return aion_wasm::NetGameBuildCreateCharacter(
    accountName,
    charName,
    static_cast<uint8_t>(gender),
    static_cast<uint8_t>(race),
    static_cast<uint8_t>(classId),
    heightPct
  );
}
AION_EXPORT uint32_t aion_net_game_build_delete_char(uint32_t objectId) {
  return aion_wasm::NetGameBuildDeleteCharacter(objectId);
}
AION_EXPORT uint32_t aion_net_game_build_restore_char(uint32_t objectId) {
  return aion_wasm::NetGameBuildRestoreCharacter(objectId);
}
AION_EXPORT uint32_t aion_net_game_build_move(float x, float y, float z, uint32_t heading, uint32_t mask, float x2, float y2, float z2) {
  return aion_wasm::NetGameBuildMove(x, y, z, static_cast<uint8_t>(heading), static_cast<uint8_t>(mask), x2, y2, z2);
}
AION_EXPORT uint32_t aion_net_game_build_target_select(uint32_t targetObjectId, uint32_t selectTargetOfTarget) {
  return aion_wasm::NetGameBuildTargetSelect(targetObjectId, static_cast<uint8_t>(selectTargetOfTarget ? 1 : 0));
}
AION_EXPORT uint32_t aion_net_game_build_chat(uint32_t chatType, const char* utf8Message) {
  return aion_wasm::NetGameBuildChat(static_cast<uint8_t>(chatType), utf8Message);
}
AION_EXPORT uint32_t aion_net_game_build_ping() { return aion_wasm::NetGameBuildPing(); }
AION_EXPORT void aion_net_set_session_keys(uint32_t accountId, uint32_t loginOk, uint32_t playOk1, uint32_t playOk2, uint32_t serverId) {
  aion_wasm::NetSetSessionKeys(accountId, loginOk, playOk1, playOk2, static_cast<uint8_t>(serverId));
}
AION_EXPORT const uint8_t* aion_net_get_tx_ptr() { return aion_wasm::NetGetTxFramePtr(); }
AION_EXPORT uint32_t aion_net_get_tx_size() { return aion_wasm::NetGetTxFrameSize(); }
AION_EXPORT const char* aion_net_get_last_event_json() { return aion_wasm::NetGetLastEventJson(); }
AION_EXPORT const char* aion_net_get_status_summary() { return aion_wasm::NetGetStatusSummary(); }
AION_EXPORT uint32_t aion_net_get_account_id() { return aion_wasm::NetGetAccountId(); }
AION_EXPORT uint32_t aion_net_get_login_ok() { return aion_wasm::NetGetLoginOk(); }
AION_EXPORT uint32_t aion_net_get_play_ok1() { return aion_wasm::NetGetPlayOk1(); }
AION_EXPORT uint32_t aion_net_get_play_ok2() { return aion_wasm::NetGetPlayOk2(); }
AION_EXPORT uint32_t aion_net_get_selected_world_id() { return aion_wasm::NetGetSelectedWorldId(); }
AION_EXPORT uint32_t aion_net_get_state_flags() { return aion_wasm::NetGetStateFlags(); }
AION_EXPORT uint32_t aion_world_get_entity_count() { return aion_wasm::WorldGetEntityCount(); }
AION_EXPORT const char* aion_world_get_entities_json() { return aion_wasm::WorldGetEntitiesJson(); }

