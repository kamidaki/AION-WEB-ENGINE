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
#include "ClientCatalogsAion.h"
#include "PathAndSkillAion.h"
#include "CryMovieAion.h"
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
static aion_wasm::LivingPlayerState g_lastLivingState;
static aion_wasm::SpringArmResult g_lastSpringArm;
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
  aion_wasm::MovieSystemReset();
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
AION_EXPORT uint32_t aion_mesh_get_collision_vertex_count() { return g_lastMesh.collisionVertexCount; }
AION_EXPORT uint32_t aion_mesh_get_collision_index_count() { return g_lastMesh.collisionIndexCount; }
AION_EXPORT uint32_t aion_mesh_get_cgf_version() { return g_lastMesh.cgfVersion; }
AION_EXPORT uint32_t aion_mesh_get_chunk_count() { return g_lastMesh.chunkCount; }
AION_EXPORT const float* aion_mesh_get_vertices_ptr() {
  return g_lastMesh.interleavedVerts.empty() ? nullptr : g_lastMesh.interleavedVerts.data();
}
AION_EXPORT uint32_t aion_mesh_get_vertices48_bytes() {
  return static_cast<uint32_t>(g_lastMesh.packedVerts48.size());
}
AION_EXPORT const uint8_t* aion_mesh_get_vertices48_ptr() {
  return g_lastMesh.packedVerts48.empty() ? nullptr : g_lastMesh.packedVerts48.data();
}
AION_EXPORT const uint32_t* aion_mesh_get_indices_ptr() {
  return g_lastMesh.indices.empty() ? nullptr : g_lastMesh.indices.data();
}
AION_EXPORT const float* aion_mesh_get_collision_vertices_ptr() {
  return g_lastMesh.collisionVerts.empty() ? nullptr : g_lastMesh.collisionVerts.data();
}
AION_EXPORT const uint32_t* aion_mesh_get_collision_indices_ptr() {
  return g_lastMesh.collisionIndices.empty() ? nullptr : g_lastMesh.collisionIndices.data();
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
AION_EXPORT int aion_load_dds_from_pak_ex(const char* virtualPath, int wantRgbaFallback) {
  std::vector<uint8_t> ddsBytes;
  if (!aion_wasm::GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, ddsBytes)) {
    return 0;
  }
  g_lastTex = aion_wasm::DecodedDdsResult{};
  return aion_wasm::ParseAndDecodeDds(ddsBytes.data(), ddsBytes.size(), g_lastTex, wantRgbaFallback != 0) ? 1 : 0;
}

AION_EXPORT int aion_load_dds_from_pak(const char* virtualPath) {
  return aion_load_dds_from_pak_ex(virtualPath, 1);
}

AION_EXPORT int aion_load_dds_bytes_ex(const uint8_t* dataPtr, uint32_t byteSize, int wantRgbaFallback) {
  g_lastTex = aion_wasm::DecodedDdsResult{};
  return aion_wasm::ParseAndDecodeDds(dataPtr, byteSize, g_lastTex, wantRgbaFallback != 0) ? 1 : 0;
}

AION_EXPORT int aion_load_dds_bytes(const uint8_t* dataPtr, uint32_t byteSize) {
  return aion_load_dds_bytes_ex(dataPtr, byteSize, 1);
}

AION_EXPORT uint32_t aion_tex_get_width() { return g_lastTex.width; }
AION_EXPORT uint32_t aion_tex_get_height() { return g_lastTex.height; }
AION_EXPORT uint32_t aion_tex_get_mip_count() { return g_lastTex.mipCount; }
AION_EXPORT uint32_t aion_tex_get_valid_mip_count() { return g_lastTex.validMipCount; }
AION_EXPORT uint32_t aion_tex_get_is_cubemap() { return g_lastTex.isCubemap ? 1u : 0u; }
AION_EXPORT uint32_t aion_tex_get_face_count() { return g_lastTex.faceCount; }
AION_EXPORT uint32_t aion_tex_get_bc_format() { return static_cast<uint32_t>(g_lastTex.compressedFormat); }
AION_EXPORT uint32_t aion_tex_get_bc_bytes_per_row() { return g_lastTex.compressedBytesPerRow; }
AION_EXPORT uint32_t aion_tex_get_bc_size() { return static_cast<uint32_t>(g_lastTex.compressedLevel0.size()); }
AION_EXPORT const uint8_t* aion_tex_get_bc_ptr() {
  return g_lastTex.compressedLevel0.empty() ? nullptr : g_lastTex.compressedLevel0.data();
}
AION_EXPORT uint32_t aion_tex_get_bc_total_size() { return static_cast<uint32_t>(g_lastTex.compressedAllMips.size()); }
AION_EXPORT const uint8_t* aion_tex_get_bc_total_ptr() {
  return g_lastTex.compressedAllMips.empty() ? nullptr : g_lastTex.compressedAllMips.data();
}
AION_EXPORT uint32_t aion_tex_get_rgba_size() { return static_cast<uint32_t>(g_lastTex.rgba8Level0.size()); }
AION_EXPORT const uint8_t* aion_tex_get_rgba_ptr() {
  return g_lastTex.rgba8Level0.empty() ? nullptr : g_lastTex.rgba8Level0.data();
}
AION_EXPORT uint32_t aion_tex_get_rgba_total_size() { return static_cast<uint32_t>(g_lastTex.rgba8AllMips.size()); }
AION_EXPORT const uint8_t* aion_tex_get_rgba_total_ptr() {
  return g_lastTex.rgba8AllMips.empty() ? nullptr : g_lastTex.rgba8AllMips.data();
}
AION_EXPORT uint32_t aion_tex_get_mip_param(uint32_t flatIdx, int field) {
  if (flatIdx >= g_lastTex.levels.size()) return 0u;
  const auto& lvl = g_lastTex.levels[flatIdx];
  switch (field) {
    case 0: return lvl.face;
    case 1: return lvl.mipLevel;
    case 2: return lvl.width;
    case 3: return lvl.height;
    case 4: return lvl.byteOffset;
    case 5: return lvl.byteSize;
    case 6: return lvl.bytesPerRow;
    case 7: return lvl.rgbaByteOffset;
    case 8: return lvl.rgbaByteSize;
    default: return 0u;
  }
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
  aion_wasm::PhysicsGetLivingPlayerState(g_lastLivingState);
  return id;
}

AION_EXPORT int aion_phys_set_living_pos(float x, float y, float z, int resetVelocity) {
  const bool ok = aion_wasm::PhysicsSetLivingPlayerPos(x, y, z, resetVelocity != 0);
  if (ok) aion_wasm::PhysicsGetLivingPlayerState(g_lastLivingState);
  return ok ? 1 : 0;
}

AION_EXPORT int aion_phys_step_living(float dt, float wishVelX, float wishVelY, float wishVelZ, int jumpFlag, int flyMode) {
  return aion_wasm::PhysicsStepLivingPlayer(dt, wishVelX, wishVelY, wishVelZ, jumpFlag, flyMode, g_lastLivingState) ? 1 : 0;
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
         (g_lastLivingState.bOnStairs ? 4 : 0);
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
AION_EXPORT void aion_font_atlas_reset() { aion_wasm::FontAtlasReset(); }
AION_EXPORT const uint8_t* aion_font_atlas_get_rgba_ptr() { return aion_wasm::FontAtlasGetRgbaPtr(); }
AION_EXPORT uint32_t aion_font_atlas_get_width() { return aion_wasm::FontAtlasGetWidth(); }
AION_EXPORT uint32_t aion_font_atlas_get_height() { return aion_wasm::FontAtlasGetHeight(); }
AION_EXPORT uint32_t aion_font_atlas_get_version() { return aion_wasm::FontAtlasGetVersion(); }
AION_EXPORT uint32_t aion_font_atlas_get_glyph_count() { return aion_wasm::FontAtlasGetBakedGlyphCount(); }
AION_EXPORT const char* aion_font_atlas_layout_text_json(const char* utf8Text, uint32_t pixelHeight) {
  return aion_wasm::FontAtlasLayoutTextJson(utf8Text, pixelHeight);
}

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
AION_EXPORT int aion_sound_decode_wav_adpcm(const uint8_t* ptr, uint32_t len) {
  return aion_wasm::SoundDecodeWavAdpcmBytes(ptr, len) ? 1 : 0;
}
AION_EXPORT int aion_sound_decode_wav_adpcm_from_pak(const char* virtualPath) {
  return aion_wasm::SoundDecodeWavAdpcmFromPak(virtualPath) ? 1 : 0;
}
AION_EXPORT const uint8_t* aion_sound_get_decoded_wav_ptr() { return aion_wasm::SoundGetDecodedWavPtr(); }
AION_EXPORT uint32_t aion_sound_get_decoded_wav_size() { return aion_wasm::SoundGetDecodedWavSize(); }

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
AION_EXPORT const char* aion_xml_lookup_item_by_name_json(const char* itemName) {
  return aion_wasm::XmlLookupItemByNameJson(itemName);
}
AION_EXPORT uint32_t aion_xml_index_npcs_from_pak(const char* virtualPath) {
  return aion_wasm::XmlIndexNpcsFromPak(virtualPath);
}
AION_EXPORT const char* aion_xml_lookup_npc_json(uint32_t npcId) {
  return aion_wasm::XmlLookupNpcJson(npcId);
}
AION_EXPORT int aion_xml_decode_dialog_html_bytes(const uint8_t* ptr, uint32_t len) {
  return aion_wasm::XmlDecodeDialogHtmlBytes(ptr, len) ? 1 : 0;
}
AION_EXPORT int aion_xml_decode_dialog_html_from_pak(const char* virtualPath) {
  return aion_wasm::XmlDecodeDialogHtmlFromPak(virtualPath) ? 1 : 0;
}
AION_EXPORT const char* aion_xml_get_decoded_html() {
  return aion_wasm::XmlGetDecodedHtml();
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
AION_EXPORT uint32_t aion_net_game_build_create_char_76(
    const char* accountName, const char* charName, uint32_t gender, uint32_t race, uint32_t classId,
    const uint8_t* appearance76, uint32_t createType) {
  return aion_wasm::NetGameBuildCreateCharacterWithAppearance(
    accountName,
    charName,
    static_cast<uint8_t>(gender),
    static_cast<uint8_t>(race),
    static_cast<uint8_t>(classId),
    appearance76,
    static_cast<uint8_t>(createType)
  );
}
AION_EXPORT uint32_t aion_net_game_build_passkey(uint32_t type, const uint8_t* passkey48, const uint8_t* newPasskey48) {
  return aion_wasm::NetGameBuildCharacterPasskey(static_cast<uint8_t>(type), passkey48, newPasskey48);
}
AION_EXPORT uint32_t aion_net_game_build_check_nickname(const char* nickname) {
  return aion_wasm::NetGameBuildCheckNickname(nickname);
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
AION_EXPORT uint32_t aion_net_game_build_time_check(uint32_t nanoTime, uint32_t stat) {
  return aion_wasm::NetGameBuildTimeCheck(nanoTime, static_cast<uint8_t>(stat));
}
AION_EXPORT uint32_t aion_net_game_build_client_ping_state(uint32_t stateType, uint32_t value) {
  return aion_wasm::NetGameBuildClientPingState(static_cast<uint8_t>(stateType), value);
}
AION_EXPORT uint32_t aion_net_game_build_protocol_ping_ack(uint32_t token, const char* version) {
  return aion_wasm::NetGameBuildProtocolPingAck(token, version);
}
AION_EXPORT uint32_t aion_net_game_build_ui_settings_begin() {
  return aion_wasm::NetGameBuildUiSettingsBegin();
}
AION_EXPORT uint32_t aion_net_game_build_ui_settings(uint32_t settingsType, const uint8_t* data, uint32_t len) {
  return aion_wasm::NetGameBuildUiSettings(static_cast<uint8_t>(settingsType), data, len);
}
AION_EXPORT uint32_t aion_net_game_build_custom_settings(uint32_t display, uint32_t deny) {
  return aion_wasm::NetGameBuildCustomSettings(static_cast<uint16_t>(display), static_cast<uint16_t>(deny));
}
AION_EXPORT uint32_t aion_net_game_build_move_ex(
  float x, float y, float z, uint32_t heading, uint32_t mask,
  float x2, float y2, float z2, uint32_t glideFlag, uint32_t geyserId
) {
  return aion_wasm::NetGameBuildMoveEx(
    x, y, z, static_cast<uint8_t>(heading), static_cast<uint8_t>(mask),
    x2, y2, z2, static_cast<uint8_t>(glideFlag), static_cast<uint8_t>(geyserId)
  );
}
AION_EXPORT uint32_t aion_net_game_build_move_in_air(float x, float y, float z, uint32_t heading, float dx, float dy, float dz) {
  return aion_wasm::NetGameBuildMoveInAir(x, y, z, static_cast<uint8_t>(heading), dx, dy, dz);
}
AION_EXPORT uint32_t aion_net_game_build_attack(uint32_t targetObjectId, uint32_t attackNo, uint32_t timeMs, uint32_t attackType) {
  return aion_wasm::NetGameBuildAttack(targetObjectId, static_cast<uint8_t>(attackNo), static_cast<uint16_t>(timeMs), static_cast<uint8_t>(attackType));
}
AION_EXPORT uint32_t aion_net_game_build_cast_spell(
  uint32_t spellId, uint32_t level, uint32_t targetType, uint32_t targetObjectId,
  float tx, float ty, float tz, uint32_t hitTimeMs, uint32_t unk
) {
  return aion_wasm::NetGameBuildCastSpell(
    static_cast<uint16_t>(spellId), static_cast<uint8_t>(level), static_cast<uint8_t>(targetType),
    targetObjectId, tx, ty, tz, static_cast<uint16_t>(hitTimeMs), unk
  );
}
AION_EXPORT uint32_t aion_net_game_build_emotion(
  uint32_t emotionType, uint32_t targetOrArg, uint32_t emoteCode, float x, float y, float z, uint32_t heading
) {
  return aion_wasm::NetGameBuildEmotion(
    static_cast<uint8_t>(emotionType), targetOrArg, static_cast<uint16_t>(emoteCode), x, y, z, static_cast<uint8_t>(heading)
  );
}
AION_EXPORT uint32_t aion_net_game_build_revive(uint32_t reviveType) {
  return aion_wasm::NetGameBuildRevive(static_cast<uint8_t>(reviveType));
}
AION_EXPORT uint32_t aion_net_game_build_windstream(uint32_t teleportId, uint32_t distance, uint32_t state) {
  return aion_wasm::NetGameBuildWindstream(teleportId, distance, state);
}
AION_EXPORT uint32_t aion_net_game_build_equip_item(uint32_t action, uint32_t slotLo, uint32_t slotHi, uint32_t itemObjId, uint32_t subSlot) {
  return aion_wasm::NetGameBuildEquipItem(static_cast<uint8_t>(action), slotLo, slotHi, itemObjId, static_cast<uint8_t>(subSlot));
}
AION_EXPORT uint32_t aion_net_game_build_move_item(uint32_t itemObjId, uint32_t srcStorage, uint32_t dstStorage, uint32_t slot) {
  return aion_wasm::NetGameBuildMoveItem(itemObjId, static_cast<uint8_t>(srcStorage), static_cast<uint8_t>(dstStorage), static_cast<uint16_t>(slot));
}
AION_EXPORT uint32_t aion_net_game_build_split_item(uint32_t srcObjId, uint32_t amountLo, uint32_t amountHi, uint32_t srcStorage, uint32_t dstObjId, uint32_t dstStorage, uint32_t slot) {
  return aion_wasm::NetGameBuildSplitItem(srcObjId, amountLo, amountHi, static_cast<uint8_t>(srcStorage), dstObjId, static_cast<uint8_t>(dstStorage), static_cast<uint16_t>(slot));
}
AION_EXPORT uint32_t aion_net_game_build_use_item(uint32_t uniqueItemId, uint32_t useType, uint32_t arg1, uint32_t arg2) {
  return aion_wasm::NetGameBuildUseItem(uniqueItemId, static_cast<uint8_t>(useType), arg1, arg2);
}
AION_EXPORT uint32_t aion_net_game_build_show_dialog(uint32_t targetObjId) {
  return aion_wasm::NetGameBuildShowDialog(targetObjId);
}
AION_EXPORT uint32_t aion_net_game_build_dialog_select(uint32_t targetObjId, uint32_t dialogActionId, uint32_t rewardIndex, uint32_t lastPage, uint32_t questId, uint32_t unk) {
  return aion_wasm::NetGameBuildDialogSelect(targetObjId, static_cast<uint16_t>(dialogActionId), static_cast<uint16_t>(rewardIndex), static_cast<uint16_t>(lastPage), questId, static_cast<uint16_t>(unk));
}
AION_EXPORT uint32_t aion_net_game_build_close_dialog(uint32_t targetObjId) {
  return aion_wasm::NetGameBuildCloseDialog(targetObjId);
}
AION_EXPORT uint32_t aion_net_game_build_delete_quest(uint32_t questId) {
  return aion_wasm::NetGameBuildDeleteQuest(questId);
}
AION_EXPORT uint32_t aion_net_game_build_start_loot(uint32_t targetObjId, uint32_t action) {
  return aion_wasm::NetGameBuildStartLoot(targetObjId, static_cast<uint8_t>(action));
}
AION_EXPORT uint32_t aion_net_game_build_loot_item(uint32_t targetObjId, uint32_t index) {
  return aion_wasm::NetGameBuildLootItem(targetObjId, index);
}
AION_EXPORT uint32_t aion_net_game_build_buy_item_list(uint32_t sellerObjId, uint32_t tradeActionId, uint32_t count, const uint32_t* tuples4Ptr) {
  return aion_wasm::NetGameBuildBuyItemList(sellerObjId, static_cast<uint16_t>(tradeActionId), static_cast<uint16_t>(count), tuples4Ptr);
}
AION_EXPORT uint32_t aion_net_game_build_show_map() {
  return aion_wasm::NetGameBuildShowMap();
}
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
AION_EXPORT const uint8_t* aion_world_get_snapshots_ptr() { return aion_wasm::WorldGetSnapshotsPtr(); }
AION_EXPORT uint32_t aion_world_get_snapshot_count() { return aion_wasm::WorldGetSnapshotCount(); }
AION_EXPORT uint32_t aion_world_get_snapshot_stride() { return aion_wasm::WorldGetSnapshotStride(); }
AION_EXPORT uint32_t aion_world_get_snapshot_version() { return aion_wasm::WorldGetSnapshotVersion(); }
AION_EXPORT uint32_t aion_world_get_spawn_version() { return aion_wasm::WorldGetSpawnVersion(); }
AION_EXPORT const char* aion_world_get_entity_meta_json(uint32_t objectId) { return aion_wasm::WorldGetEntityMetaJson(objectId); }
AION_EXPORT uint32_t aion_world_get_entity_count() { return aion_wasm::WorldGetEntityCount(); }
AION_EXPORT const char* aion_world_get_entities_json() { return aion_wasm::WorldGetEntitiesJson(); }

// ---------- Etapa 5: ClientCatalogsAion Binary XML 0x80 Streaming Indexer & Blob Cache ----------
AION_EXPORT void aion_catalog_reset() { aion_wasm::CatalogSystemReset(); }
AION_EXPORT uint32_t aion_catalog_index_skills(const char* virtualPath) { return aion_wasm::CatalogIndexSkillsFromPak(virtualPath); }
AION_EXPORT uint32_t aion_catalog_get_skill_count() { return aion_wasm::CatalogGetSkillCount(); }
AION_EXPORT const char* aion_catalog_lookup_skill_json(uint32_t skillId) { return aion_wasm::CatalogLookupSkillJson(skillId); }
AION_EXPORT const char* aion_catalog_lookup_skill_by_name_json(const char* name) { return aion_wasm::CatalogLookupSkillByNameJson(name); }
AION_EXPORT uint32_t aion_catalog_index_skill_learns(const char* virtualPath) { return aion_wasm::CatalogIndexSkillLearnsFromPak(virtualPath); }
AION_EXPORT uint32_t aion_catalog_get_skill_learn_count() { return aion_wasm::CatalogGetSkillLearnCount(); }
AION_EXPORT const char* aion_catalog_lookup_skill_learns_json(const char* className) { return aion_wasm::CatalogLookupSkillLearnsJson(className); }
AION_EXPORT uint32_t aion_catalog_index_quests(const char* virtualPath) { return aion_wasm::CatalogIndexQuestsFromPak(virtualPath); }
AION_EXPORT uint32_t aion_catalog_get_quest_count() { return aion_wasm::CatalogGetQuestCount(); }
AION_EXPORT const char* aion_catalog_lookup_quest_json(uint32_t questId) { return aion_wasm::CatalogLookupQuestJson(questId); }
AION_EXPORT uint32_t aion_catalog_index_fly_paths(const char* virtualPath) { return aion_wasm::CatalogIndexFlyPathsFromPak(virtualPath); }
AION_EXPORT uint32_t aion_catalog_get_fly_path_count() { return aion_wasm::CatalogGetFlyPathCount(); }
AION_EXPORT const char* aion_catalog_lookup_fly_path_json(uint32_t groupId) { return aion_wasm::CatalogLookupFlyPathJson(groupId); }
AION_EXPORT uint32_t aion_catalog_index_zonemaps(const char* virtualPath) { return aion_wasm::CatalogIndexZoneMapsFromPak(virtualPath); }
AION_EXPORT uint32_t aion_catalog_get_zonemap_count() { return aion_wasm::CatalogGetZoneMapCount(); }
AION_EXPORT const char* aion_catalog_lookup_zonemap_json(uint32_t worldId) { return aion_wasm::CatalogLookupZoneMapJson(worldId); }
AION_EXPORT const char* aion_catalog_lookup_zonemap_by_name_json(const char* name) { return aion_wasm::CatalogLookupZoneMapByNameJson(name); }
AION_EXPORT uint32_t aion_catalog_index_items(const char* virtualPath) { return aion_wasm::CatalogIndexMultiItemsFromPak(virtualPath); }
AION_EXPORT uint32_t aion_catalog_index_npcs(const char* virtualPath) { return aion_wasm::CatalogIndexNpcsFromPak(virtualPath); }
AION_EXPORT uint32_t aion_catalog_index_goods_lists(const char* virtualPath) { return aion_wasm::CatalogIndexGoodsListsFromPak(virtualPath); }
AION_EXPORT uint32_t aion_catalog_get_goods_list_count() { return aion_wasm::CatalogGetGoodsListCount(); }
AION_EXPORT const char* aion_catalog_lookup_goods_list_json(uint32_t listId) { return aion_wasm::CatalogLookupGoodsListJson(listId); }
AION_EXPORT uint32_t aion_catalog_build_cache_blob(uint32_t kindMask) { return aion_wasm::CatalogBuildCacheBlob(kindMask); }
AION_EXPORT const uint8_t* aion_catalog_get_cache_blob_ptr() { return aion_wasm::CatalogGetCacheBlobPtr(); }
AION_EXPORT uint32_t aion_catalog_get_cache_blob_size() { return aion_wasm::CatalogGetCacheBlobSize(); }
AION_EXPORT uint32_t aion_catalog_load_cache_blob(const uint8_t* ptr, uint32_t len) { return aion_wasm::CatalogLoadCacheBlob(ptr, len); }

// ---------- Etapa 6: CPathFileReader / .seq Spline & SkillGraph / ChainGraph ----------
AION_EXPORT void aion_path_reset() { aion_wasm::PathAndSkillReset(); }
AION_EXPORT int aion_path_load_binary(const uint8_t* data, uint32_t len) { return aion_wasm::PathLoadBinaryBytes(data, len) ? 1 : 0; }
AION_EXPORT int aion_path_load_seq_bytes(const char* seqName, const uint8_t* data, uint32_t len) { return aion_wasm::PathLoadSeqBytes(seqName, data, len) ? 1 : 0; }
AION_EXPORT int aion_path_load_seq_from_pak(const char* virtualPath) { return aion_wasm::PathLoadSeqFromPak(virtualPath) ? 1 : 0; }
AION_EXPORT void aion_path_clear_obstacles() { aion_wasm::PathClearObstacles(); }
AION_EXPORT void aion_path_add_obstacle(float minX, float minY, float minZ, float maxX, float maxY, float maxZ) {
  aion_wasm::PathAddObstacleBox(minX, minY, minZ, maxX, maxY, maxZ);
}
AION_EXPORT int aion_path_check_los(float x1, float y1, float z1, float x2, float y2, float z2, float stepSize) {
  return aion_wasm::PathCheckLineOfSight(x1, y1, z1, x2, y2, z2, stepSize) ? 1 : 0;
}
AION_EXPORT const char* aion_path_find_detour_json(float startX, float startY, float startZ, float endX, float endY, float endZ) {
  return aion_wasm::PathFindDetourJson(startX, startY, startZ, endX, endY, endZ);
}
AION_EXPORT float aion_path_get_seq_duration() { return aion_wasm::PathGetSeqDurationSec(); }
AION_EXPORT uint32_t aion_path_get_seq_key_count() { return aion_wasm::PathGetSeqKeyCount(); }
AION_EXPORT const char* aion_path_eval_seq_json(float timeSec) { return aion_wasm::PathEvalSeqAtTimeJson(timeSec); }

AION_EXPORT void aion_chain_reset() { aion_wasm::ChainGraphReset(); }
AION_EXPORT int aion_chain_add_vertex(uint32_t skillId, uint32_t tier, uint32_t reqLevel) {
  return aion_wasm::ChainGraphAddVertex(skillId, tier, reqLevel) ? 1 : 0;
}
AION_EXPORT int aion_chain_add_edge(const char* preCat, uint32_t nextSkillId, const char* nextName, uint32_t reqLevel, uint32_t probPct, uint32_t timeWinMs) {
  return aion_wasm::ChainGraphAddEdge(preCat, nextSkillId, nextName, reqLevel, probPct, timeWinMs) ? 1 : 0;
}
AION_EXPORT uint32_t aion_chain_build_from_catalog() { return aion_wasm::ChainGraphBuildFromLoadedCatalog(); }
AION_EXPORT uint32_t aion_chain_get_edge_count() { return aion_wasm::ChainGraphGetEdgeCount(); }
AION_EXPORT const char* aion_chain_query_next_json(const char* triggerCatOrName, uint32_t classId, uint32_t weaponType) {
  return aion_wasm::ChainGraphQueryNextJson(triggerCatOrName, classId, weaponType);
}

// ---------- Etapa 8: CryMovie Cutscenes + ChatServer (:10241) + Domain G-H Social/Endgame ----------
AION_EXPORT void aion_movie_reset() { aion_wasm::MovieSystemReset(); }
AION_EXPORT uint32_t aion_movie_index_catalog(const char* virtualPath, int isMovieCatalog) {
  return aion_wasm::MovieIndexCatalogFromPak(virtualPath, isMovieCatalog != 0);
}
AION_EXPORT uint32_t aion_movie_get_catalog_count() { return aion_wasm::MovieGetCatalogCount(); }
AION_EXPORT const char* aion_movie_lookup_json(uint32_t cutsceneId, int isMovie) {
  return aion_wasm::MovieLookupJson(cutsceneId, isMovie != 0);
}
AION_EXPORT int aion_movie_load_seq_from_pak(const char* virtualPath) {
  return aion_wasm::MovieLoadSeqFromPak(virtualPath) ? 1 : 0;
}
AION_EXPORT int aion_movie_load_seq_bytes(const char* seqName, const uint8_t* ptr, uint32_t len) {
  return aion_wasm::MovieLoadSeqBytes(seqName, ptr, len) ? 1 : 0;
}
AION_EXPORT int aion_movie_load_subtitles_from_pak(const char* virtualPath) {
  return aion_wasm::MovieLoadSubtitlesFromPak(virtualPath) ? 1 : 0;
}
AION_EXPORT int aion_movie_load_subtitles_bytes(const uint8_t* ptr, uint32_t len) {
  return aion_wasm::MovieLoadSubtitlesBytes(ptr, len) ? 1 : 0;
}
AION_EXPORT int aion_movie_play(uint32_t cutsceneId, int isMovie, uint32_t objectId, uint32_t questId, int canSkip) {
  return aion_wasm::MoviePlay(cutsceneId, isMovie != 0, objectId, questId, canSkip != 0) ? 1 : 0;
}
AION_EXPORT void aion_movie_stop() { aion_wasm::MovieStop(); }
AION_EXPORT int aion_movie_step(float dtSec) { return aion_wasm::MovieStep(dtSec); }
AION_EXPORT const char* aion_movie_get_state_json() { return aion_wasm::MovieGetStateJson(); }

AION_EXPORT int aion_net_chat_decrypt_packet(const uint8_t* bodyPtr, uint32_t bodyLen) {
  return aion_wasm::NetChatDecodeServerPacket(bodyPtr, bodyLen) ? 1 : 0;
}
AION_EXPORT uint32_t aion_net_chat_build_ini() { return aion_wasm::NetChatBuildIni(); }
AION_EXPORT uint32_t aion_net_chat_build_signature_login(
  uint32_t gameServerId,
  uint32_t playerId,
  const char* identifierUtf8,
  const char* accountNameUtf8,
  const uint8_t* tokenPtr,
  uint32_t tokenLen
) {
  return aion_wasm::NetChatBuildSignatureLogin(
    static_cast<uint8_t>(gameServerId),
    playerId,
    identifierUtf8,
    accountNameUtf8,
    tokenPtr,
    tokenLen
  );
}
AION_EXPORT uint32_t aion_net_chat_build_join_channel(uint32_t requestId, const char* channelIdentUtf8) {
  return aion_wasm::NetChatBuildJoinChannel(requestId, channelIdentUtf8);
}
AION_EXPORT uint32_t aion_net_chat_build_leave_channel(uint32_t channelId) {
  return aion_wasm::NetChatBuildLeaveChannel(channelId);
}
AION_EXPORT uint32_t aion_net_chat_build_channel_message(uint32_t channelId, const char* textUtf8) {
  return aion_wasm::NetChatBuildChannelMessage(channelId, textUtf8);
}
AION_EXPORT uint32_t aion_net_chat_build_ping() { return aion_wasm::NetChatBuildPing(); }

AION_EXPORT uint32_t aion_net_game_build_chat_auth(uint32_t playerObjectId) {
  return aion_wasm::NetGameBuildChatAuth(playerObjectId);
}
AION_EXPORT uint32_t aion_net_game_build_play_movie_end(uint32_t type, uint32_t targetObjectId, uint32_t questId, uint32_t movieId, uint32_t canSkip) {
  return aion_wasm::NetGameBuildPlayMovieEnd(static_cast<uint8_t>(type), targetObjectId, questId, movieId, static_cast<uint8_t>(canSkip));
}
AION_EXPORT uint32_t aion_net_game_build_question_response(uint32_t questionId, uint32_t response, uint32_t senderId) {
  return aion_wasm::NetGameBuildQuestionResponse(questionId, static_cast<uint8_t>(response), senderId);
}
AION_EXPORT uint32_t aion_net_game_build_invite_to_group(uint32_t inviteType, const char* playerNameUtf8) {
  return aion_wasm::NetGameBuildInviteToGroup(static_cast<uint8_t>(inviteType), playerNameUtf8);
}
AION_EXPORT uint32_t aion_net_game_build_legion_action(uint32_t exOpcode, uint32_t arg1, const char* str1Utf8, const char* str2Utf8) {
  return aion_wasm::NetGameBuildLegionAction(static_cast<uint8_t>(exOpcode), arg1, str1Utf8, str2Utf8);
}
AION_EXPORT uint32_t aion_net_game_build_friend_add(const char* targetNameUtf8, const char* msgUtf8) {
  return aion_wasm::NetGameBuildFriendAdd(targetNameUtf8, msgUtf8);
}
AION_EXPORT uint32_t aion_net_game_build_friend_del(const char* targetNameUtf8) {
  return aion_wasm::NetGameBuildFriendDel(targetNameUtf8);
}
AION_EXPORT uint32_t aion_net_game_build_check_mail_list(uint32_t expressOnly) {
  return aion_wasm::NetGameBuildCheckMailList(static_cast<uint8_t>(expressOnly));
}
AION_EXPORT uint32_t aion_net_game_build_read_mail(uint32_t mailObjId) {
  return aion_wasm::NetGameBuildReadMail(mailObjId);
}
AION_EXPORT uint32_t aion_net_game_build_send_mail(
  const char* toUtf8, const char* titleUtf8, const char* msgUtf8,
  uint32_t itemObjId, uint32_t itemCount, uint32_t kinahLo, uint32_t kinahHi, uint32_t letterType
) {
  return aion_wasm::NetGameBuildSendMail(toUtf8, titleUtf8, msgUtf8, itemObjId, itemCount, kinahLo, kinahHi, static_cast<uint8_t>(letterType));
}
AION_EXPORT uint32_t aion_net_game_build_get_mail_attachment(uint32_t mailObjId, uint32_t attachType) {
  return aion_wasm::NetGameBuildGetMailAttachment(mailObjId, static_cast<uint8_t>(attachType));
}
AION_EXPORT uint32_t aion_net_game_build_delete_mail(uint32_t mailObjId) {
  return aion_wasm::NetGameBuildDeleteMail(mailObjId);
}
AION_EXPORT uint32_t aion_net_game_build_broker_list(uint32_t brokerObjId, uint32_t sortType, uint32_t page, uint32_t listMask) {
  return aion_wasm::NetGameBuildBrokerList(brokerObjId, static_cast<uint8_t>(sortType), static_cast<uint16_t>(page), static_cast<uint16_t>(listMask));
}
AION_EXPORT uint32_t aion_net_game_build_broker_registered(uint32_t brokerObjId) {
  return aion_wasm::NetGameBuildBrokerRegistered(brokerObjId);
}
AION_EXPORT uint32_t aion_net_game_build_broker_settle_list(uint32_t brokerObjId, uint32_t startPage) {
  return aion_wasm::NetGameBuildBrokerSettleList(brokerObjId, static_cast<uint16_t>(startPage));
}
AION_EXPORT uint32_t aion_net_game_build_broker_settle_account(uint32_t brokerObjId) {
  return aion_wasm::NetGameBuildBrokerSettleAccount(brokerObjId);
}
AION_EXPORT uint32_t aion_net_game_build_broker_buy_item(uint32_t brokerObjId, uint32_t itemUniqueId, uint32_t countLo, uint32_t countHi) {
  return aion_wasm::NetGameBuildBrokerBuyItem(brokerObjId, itemUniqueId, countLo, countHi);
}
AION_EXPORT uint32_t aion_net_game_build_broker_register_item(
  uint32_t brokerObjId, uint32_t itemUniqueId, uint32_t priceLo, uint32_t priceHi, uint32_t countLo, uint32_t countHi, uint32_t splitAvail
) {
  return aion_wasm::NetGameBuildBrokerRegisterItem(brokerObjId, itemUniqueId, priceLo, priceHi, countLo, countHi, static_cast<uint8_t>(splitAvail));
}
AION_EXPORT uint32_t aion_net_game_build_broker_cancel(uint32_t brokerObjId, uint32_t brokerItemId) {
  return aion_wasm::NetGameBuildBrokerCancel(brokerObjId, brokerItemId);
}

