// engine/src/exports/WasmExportsGraphics.cpp
// Exported C ABI: CGF/MTL static model loader, DDS BCn/RGBA decoder, and Terrain H32 mesh builder.
#include "WasmExportsCommon.h"
#include "WebSystemPal.h"
#include "CryStaticModelAion.h"
#include "DdsDecoder.h"
#include "TerrainH32.h"

namespace aion_wasm {
TerrainMeshBuffer g_lastExportedTerrain;
} // namespace aion_wasm

namespace {
static aion_wasm::LoadedCgfMesh g_lastMesh;
static aion_wasm::DecodedDdsResult g_lastTex;
static aion_wasm::TerrainMeshBuffer& g_lastTerrain = aion_wasm::g_lastExportedTerrain;
} // namespace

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

