// engine-wasm/src/TerrainH32.h
#pragma once

#include <cstdint>
#include <vector>

namespace aion_wasm {

struct TerrainMeshBuffer {
  static constexpr uint8_t kSurfaceMask = 0x3Fu;
  static constexpr uint8_t kHoleSurfaceId = 0x3Fu;

  uint32_t gridRes = 0;
  uint32_t sourceWidth = 0;
  uint32_t vertexCount = 0;
  uint32_t indexCount = 0;
  std::vector<float> interleavedVerts; // [px, py, pz, nx, ny, nz, u, v]
  std::vector<uint32_t> indices;
  std::vector<uint8_t> surfaceIds; // H32 byte2 & 0x3F surface type index per vertex (0x3F = STYPE_HOLE)
};

bool BuildTerrainFromH32(
  const uint8_t* h32Bytes,
  size_t len,
  uint32_t gridRes,
  float worldSize,
  float heightScale,
  TerrainMeshBuffer& out);

bool BuildTerrainRegionFromH32(
  const uint8_t* h32Bytes,
  size_t len,
  uint32_t gridRes,
  float mapWorldSize,
  float heightScale,
  float centerCryX,
  float centerCryY,
  float regionSpan,
  TerrainMeshBuffer& out);

bool BuildTerrainTileFromH32(
  const uint8_t* h32Bytes,
  size_t len,
  uint32_t tileVerts,
  float mapWorldSize,
  float heightScale,
  float minCryX,
  float minCryY,
  float tileSpan,
  TerrainMeshBuffer& out);

} // namespace aion_wasm
