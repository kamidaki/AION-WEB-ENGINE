// engine-wasm/src/TerrainH32.cpp
#include "TerrainH32.h"
#include <algorithm>
#include <cmath>

namespace aion_wasm {

bool BuildTerrainFromH32(
  const uint8_t* h32Bytes,
  size_t len,
  uint32_t gridRes,
  float worldSize,
  float heightScale,
  TerrainMeshBuffer& out) {
  if (!h32Bytes || len < 12 || gridRes < 2) return false;

  const size_t totalPoints = len / 3;
  const uint32_t hmapDim = static_cast<uint32_t>(std::floor(std::sqrt(static_cast<double>(totalPoints))));
  if (hmapDim < 2 || size_t(hmapDim) * size_t(hmapDim) > totalPoints) return false;

  const uint32_t res = std::min<uint32_t>(gridRes, hmapDim);
  const float baseHeight = 2000.0f;

  out.gridRes = res;
  out.sourceWidth = hmapDim;
  out.vertexCount = res * res;
  out.indexCount = (res - 1) * (res - 1) * 6;
  out.interleavedVerts.assign(size_t(out.vertexCount) * 8, 0.0f);
  out.surfaceIds.clear();
  out.surfaceIds.reserve(out.vertexCount);
  out.indices.clear();
  out.indices.reserve(out.indexCount);

  for (uint32_t gy = 0; gy < res; ++gy) {
    const uint32_t origY = std::min<uint32_t>((gy * hmapDim) / res, hmapDim - 1);
    const float v = float(gy) / float(res - 1);
    const float z = (v - 0.5f) * worldSize;
    for (uint32_t gx = 0; gx < res; ++gx) {
      const uint32_t origX = std::min<uint32_t>((gx * hmapDim) / res, hmapDim - 1);
      const size_t off = (size_t(origY) * hmapDim + origX) * 3;
      const uint16_t rawH = uint16_t(h32Bytes[off]) | (uint16_t(h32Bytes[off + 1]) << 8);
      const float y = std::max(0.0f, (float(rawH) - baseHeight) * heightScale);
      const float u = float(gx) / float(res - 1);
      const float x = (u - 0.5f) * worldSize;

      float* dst = &out.interleavedVerts[(size_t(gy) * res + gx) * 8];
      dst[0] = x;
      dst[1] = y;
      dst[2] = z;
      dst[6] = u;
      dst[7] = v;
      out.surfaceIds.push_back(h32Bytes[off + 2] & TerrainMeshBuffer::kSurfaceMask);
    }
  }

  for (uint32_t gy = 0; gy < res - 1; ++gy) {
    for (uint32_t gx = 0; gx < res - 1; ++gx) {
      const uint32_t i0 = gy * res + gx;
      if (out.surfaceIds[i0] == TerrainMeshBuffer::kHoleSurfaceId) {
        continue;
      }
      const uint32_t i1 = i0 + 1;
      const uint32_t i2 = (gy + 1) * res + gx;
      const uint32_t i3 = i2 + 1;
      out.indices.push_back(i0);
      out.indices.push_back(i2);
      out.indices.push_back(i1);
      out.indices.push_back(i1);
      out.indices.push_back(i2);
      out.indices.push_back(i3);
    }
  }
  out.indexCount = static_cast<uint32_t>(out.indices.size());

  for (size_t i = 0; i < out.indices.size(); i += 3) {
    const float* p0 = &out.interleavedVerts[size_t(out.indices[i]) * 8];
    const float* p1 = &out.interleavedVerts[size_t(out.indices[i + 1]) * 8];
    const float* p2 = &out.interleavedVerts[size_t(out.indices[i + 2]) * 8];
    const float ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const float vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    const float nx = uy * vz - uz * vy;
    const float ny = uz * vx - ux * vz;
    const float nz = ux * vy - uy * vx;
    for (int c = 0; c < 3; ++c) {
      float* vn = &out.interleavedVerts[size_t(out.indices[i + c]) * 8];
      vn[3] += nx;
      vn[4] += ny;
      vn[5] += nz;
    }
  }

  for (uint32_t v = 0; v < out.vertexCount; ++v) {
    float* vn = &out.interleavedVerts[size_t(v) * 8];
    const float lenSq = vn[3] * vn[3] + vn[4] * vn[4] + vn[5] * vn[5];
    if (lenSq > 1e-8f) {
      const float inv = 1.0f / std::sqrt(lenSq);
      vn[3] *= inv;
      vn[4] *= inv;
      vn[5] *= inv;
    } else {
      vn[3] = 0.0f;
      vn[4] = 1.0f;
      vn[5] = 0.0f;
    }
  }

  return true;
}

bool BuildTerrainRegionFromH32(
  const uint8_t* h32Bytes,
  size_t len,
  uint32_t gridRes,
  float mapWorldSize,
  float heightScale,
  float centerCryX,
  float centerCryY,
  float regionSpan,
  TerrainMeshBuffer& out) {
  if (!h32Bytes || len < 12 || gridRes < 2 || mapWorldSize <= 1.0f) return false;

  const size_t totalPoints = len / 3;
  const uint32_t hmapDim = static_cast<uint32_t>(std::floor(std::sqrt(static_cast<double>(totalPoints))));
  if (hmapDim < 2 || size_t(hmapDim) * size_t(hmapDim) > totalPoints) return false;

  const uint32_t res = gridRes;
  const float effScale = (heightScale > 0.0f) ? heightScale : 0.03125f;
  const float span = (regionSpan > 0.0f && regionSpan < mapWorldSize) ? regionSpan : mapWorldSize;
  const float halfSpan = span * 0.5f;
  float minWX = std::max(0.0f, std::min(mapWorldSize - span, centerCryX - halfSpan));
  float minWY = std::max(0.0f, std::min(mapWorldSize - span, centerCryY - halfSpan));
  if (span >= mapWorldSize) {
    minWX = 0.0f;
    minWY = 0.0f;
  }

  out.gridRes = res;
  out.sourceWidth = hmapDim;
  out.vertexCount = res * res;
  out.indexCount = (res - 1) * (res - 1) * 6;
  out.interleavedVerts.assign(size_t(out.vertexCount) * 8, 0.0f);
  out.surfaceIds.assign(size_t(out.vertexCount), 0);
  out.indices.clear();
  out.indices.reserve(out.indexCount);

  for (uint32_t gy = 0; gy < res; ++gy) {
    const float ty = float(gy) / float(res - 1);
    const float wy = minWY + ty * span;
    const float v = std::max(0.0f, std::min(1.0f, wy / mapWorldSize));
    const uint32_t iy = std::min<uint32_t>(
      static_cast<uint32_t>(std::lround(v * float(hmapDim - 1))),
      hmapDim - 1);
    for (uint32_t gx = 0; gx < res; ++gx) {
      const float tx = float(gx) / float(res - 1);
      const float wx = minWX + tx * span;
      const float u = std::max(0.0f, std::min(1.0f, wx / mapWorldSize));
      const uint32_t ix = std::min<uint32_t>(
        static_cast<uint32_t>(std::lround(u * float(hmapDim - 1))),
        hmapDim - 1);

      // Authentic Cry3DEngine land_map.h32 layout: column-major (ix * hmapDim + iy), heightScale = 0.03125f (1/32)
      const size_t off = (size_t(ix) * hmapDim + iy) * 3;
      const uint16_t rawH = uint16_t(h32Bytes[off]) | (uint16_t(h32Bytes[off + 1]) << 8);
      const float y = float(rawH) * effScale;

      const size_t vertIdx = size_t(gy) * res + gx;
      float* dst = &out.interleavedVerts[vertIdx * 8];
      dst[0] = wx;
      dst[1] = y;
      dst[2] = -wy;
      // Verified against cover_low_000.dds & cover.ctc (R^2 = 0.69 vs 0.027): u = CryY/S, v = CryX/S
      dst[6] = v;
      dst[7] = u;
      out.surfaceIds[vertIdx] = h32Bytes[off + 2] & TerrainMeshBuffer::kSurfaceMask;
    }
  }

  for (uint32_t gy = 0; gy < res - 1; ++gy) {
    for (uint32_t gx = 0; gx < res - 1; ++gx) {
      const uint32_t i0 = gy * res + gx;
      if (out.surfaceIds[i0] == TerrainMeshBuffer::kHoleSurfaceId) {
        continue;
      }
      const uint32_t i1 = i0 + 1;
      const uint32_t i2 = (gy + 1) * res + gx;
      const uint32_t i3 = i2 + 1;
      out.indices.push_back(i0);
      out.indices.push_back(i1);
      out.indices.push_back(i2);
      out.indices.push_back(i1);
      out.indices.push_back(i3);
      out.indices.push_back(i2);
    }
  }
  out.indexCount = static_cast<uint32_t>(out.indices.size());

  for (size_t i = 0; i < out.indices.size(); i += 3) {
    const float* p0 = &out.interleavedVerts[size_t(out.indices[i]) * 8];
    const float* p1 = &out.interleavedVerts[size_t(out.indices[i + 1]) * 8];
    const float* p2 = &out.interleavedVerts[size_t(out.indices[i + 2]) * 8];
    const float ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const float vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    const float nx = uy * vz - uz * vy;
    const float ny = uz * vx - ux * vz;
    const float nz = ux * vy - uy * vx;
    for (int c = 0; c < 3; ++c) {
      float* vn = &out.interleavedVerts[size_t(out.indices[i + c]) * 8];
      vn[3] += nx;
      vn[4] += ny;
      vn[5] += nz;
    }
  }

  for (uint32_t v = 0; v < out.vertexCount; ++v) {
    float* vn = &out.interleavedVerts[size_t(v) * 8];
    const float lenSq = vn[3] * vn[3] + vn[4] * vn[4] + vn[5] * vn[5];
    if (lenSq > 1e-8f) {
      const float inv = 1.0f / std::sqrt(lenSq);
      vn[3] *= inv;
      vn[4] *= inv;
      vn[5] *= inv;
    } else {
      vn[3] = 0.0f;
      vn[4] = 1.0f;
      vn[5] = 0.0f;
    }
  }

  return true;
}

bool BuildTerrainTileFromH32(
  const uint8_t* h32Bytes,
  size_t len,
  uint32_t tileVerts,
  float mapWorldSize,
  float heightScale,
  float minCryX,
  float minCryY,
  float tileSpan,
  TerrainMeshBuffer& out) {
  if (!h32Bytes || len < 12 || tileVerts < 2 || mapWorldSize <= 1.0f || tileSpan <= 0.0f) return false;

  const size_t totalPoints = len / 3;
  const uint32_t hmapDim = static_cast<uint32_t>(std::floor(std::sqrt(static_cast<double>(totalPoints))));
  if (hmapDim < 2 || size_t(hmapDim) * size_t(hmapDim) > totalPoints) return false;

  const uint32_t res = tileVerts;
  const float effScale = (heightScale > 0.0f) ? heightScale : 0.03125f;
  const float texelStep = mapWorldSize / float(hmapDim - 1);

  auto sampleRawHeight = [&](uint32_t ix, uint32_t iy) -> float {
    const uint32_t cx = std::min<uint32_t>(ix, hmapDim - 1);
    const uint32_t cy = std::min<uint32_t>(iy, hmapDim - 1);
    const size_t off = (size_t(cx) * hmapDim + cy) * 3;
    const uint16_t rawH = uint16_t(h32Bytes[off]) | (uint16_t(h32Bytes[off + 1]) << 8);
    return float(rawH) * effScale;
  };

  auto sampleBilinearHeight = [&](float wx, float wy) -> float {
    const float fx = std::max(0.0f, std::min(1.0f, wx / mapWorldSize)) * float(hmapDim - 1);
    const float fy = std::max(0.0f, std::min(1.0f, wy / mapWorldSize)) * float(hmapDim - 1);
    const uint32_t x0 = static_cast<uint32_t>(std::floor(fx));
    const uint32_t y0 = static_cast<uint32_t>(std::floor(fy));
    const uint32_t x1 = std::min<uint32_t>(x0 + 1, hmapDim - 1);
    const uint32_t y1 = std::min<uint32_t>(y0 + 1, hmapDim - 1);
    const float sx = fx - float(x0);
    const float sy = fy - float(y0);
    const float h00 = sampleRawHeight(x0, y0);
    const float h10 = sampleRawHeight(x1, y0);
    const float h01 = sampleRawHeight(x0, y1);
    const float h11 = sampleRawHeight(x1, y1);
    const float hx0 = h00 + (h10 - h00) * sx;
    const float hx1 = h01 + (h11 - h01) * sx;
    return hx0 + (hx1 - hx0) * sy;
  };

  out.gridRes = res;
  out.sourceWidth = hmapDim;
  out.vertexCount = res * res;
  out.indexCount = (res - 1) * (res - 1) * 6;
  out.interleavedVerts.assign(size_t(out.vertexCount) * 8, 0.0f);
  out.surfaceIds.assign(size_t(out.vertexCount), 0);
  out.indices.clear();
  out.indices.reserve(out.indexCount);

  for (uint32_t gy = 0; gy < res; ++gy) {
    const float ty = float(gy) / float(res - 1);
    const float wy = std::max(0.0f, std::min(mapWorldSize, minCryY + ty * tileSpan));
    const float v = wy / mapWorldSize;
    const uint32_t iy = std::min<uint32_t>(static_cast<uint32_t>(std::lround(v * float(hmapDim - 1))), hmapDim - 1);
    for (uint32_t gx = 0; gx < res; ++gx) {
      const float tx = float(gx) / float(res - 1);
      const float wx = std::max(0.0f, std::min(mapWorldSize, minCryX + tx * tileSpan));
      const float u = wx / mapWorldSize;
      const uint32_t ix = std::min<uint32_t>(static_cast<uint32_t>(std::lround(u * float(hmapDim - 1))), hmapDim - 1);

      const float y = sampleBilinearHeight(wx, wy);
      const float hL = sampleBilinearHeight(wx - texelStep, wy);
      const float hR = sampleBilinearHeight(wx + texelStep, wy);
      const float hD = sampleBilinearHeight(wx, wy - texelStep);
      const float hU = sampleBilinearHeight(wx, wy + texelStep);
      const float dYdX = (hR - hL) / (2.0f * texelStep);
      const float dYdWy = (hU - hD) / (2.0f * texelStep);
      float nx = -dYdX;
      float ny = 1.0f;
      float nz = dYdWy;
      const float invLen = 1.0f / std::sqrt(nx * nx + ny * ny + nz * nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const size_t vertIdx = size_t(gy) * res + gx;
      float* dst = &out.interleavedVerts[vertIdx * 8];
      dst[0] = wx;
      dst[1] = y;
      dst[2] = -wy;
      dst[3] = nx;
      dst[4] = ny;
      dst[5] = nz;
      // Verified against cover_low_000.dds & cover.ctc: u = CryY/S, v = CryX/S
      dst[6] = v;
      dst[7] = u;
      out.surfaceIds[vertIdx] = h32Bytes[(size_t(ix) * hmapDim + iy) * 3 + 2] & TerrainMeshBuffer::kSurfaceMask;
    }
  }

  for (uint32_t gy = 0; gy < res - 1; ++gy) {
    for (uint32_t gx = 0; gx < res - 1; ++gx) {
      const uint32_t i0 = gy * res + gx;
      if (out.surfaceIds[i0] == TerrainMeshBuffer::kHoleSurfaceId) {
        continue;
      }
      const uint32_t i1 = i0 + 1;
      const uint32_t i2 = (gy + 1) * res + gx;
      const uint32_t i3 = i2 + 1;
      out.indices.push_back(i0);
      out.indices.push_back(i1);
      out.indices.push_back(i2);
      out.indices.push_back(i1);
      out.indices.push_back(i3);
      out.indices.push_back(i2);
    }
  }
  out.indexCount = static_cast<uint32_t>(out.indices.size());
  return true;
}

} // namespace aion_wasm
