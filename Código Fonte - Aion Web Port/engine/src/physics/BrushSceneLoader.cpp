// engine/src/physics/BrushSceneLoader.cpp
// Parsers for AION level brush.lst (Cry3DEngine brushes + collision proxies) and objects.lst.
#include "CryPhysicsSceneAion.h"
#include "WebSystemPal.h"
#include <algorithm>
#include <cctype>
#include <cmath>
#include <cstring>

namespace aion_wasm {

namespace {
static uint16_t ReadU16(const uint8_t* p) {
  return static_cast<uint16_t>(p[0]) | (static_cast<uint16_t>(p[1]) << 8);
}

static uint32_t ReadU32(const uint8_t* p) {
  uint32_t v = 0;
  std::memcpy(&v, p, 4);
  return v;
}

static int32_t ReadI32(const uint8_t* p) {
  int32_t v = 0;
  std::memcpy(&v, p, 4);
  return v;
}

static float ReadF32(const uint8_t* p) {
  float v = 0.0f;
  std::memcpy(&v, p, 4);
  return v;
}
} // namespace

// ---------- AION brush.lst parser (Cry3DEngine SExportedBrushHeader/Geom + AION 108B instance record) ----------
bool ParseBrushLstFromPak(const char* virtualPath, float worldScale, ParsedBrushScene& outScene) {
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes)) return false;
  return ParseBrushLstBytes(bytes.data(), bytes.size(), worldScale, outScene);
}

static bool IsCollisionBrushGeomPath(const std::string& fn) {
  std::string low;
  low.reserve(fn.size());
  for (unsigned char c : fn) {
    char ch = static_cast<char>(std::tolower(c));
    low.push_back(ch == '\\' ? '/' : ch);
  }
  const size_t slash = low.rfind('/');
  const std::string base = (slash == std::string::npos) ? low : low.substr(slash + 1);
  if (base.rfind("col_", 0) == 0 || base.rfind("nowalk_", 0) == 0) return true;
  if (base.find("_col_") != std::string::npos || base.find("_col.") != std::string::npos) return true;
  return low.find("collision_wall") != std::string::npos ||
         low.find("walk_obstacle") != std::string::npos ||
         low.find("occluder") != std::string::npos ||
         low.find("nodraw") != std::string::npos ||
         low.find("phys_proxy") != std::string::npos;
}

bool ParseBrushLstBytes(const uint8_t* data, size_t len, float worldScale, ParsedBrushScene& outScene) {
  outScene = ParsedBrushScene{};
  if (!data || len < 19) return false;
  if (data[0] != 'C' || data[1] != 'R' || data[2] != 'Y') return false;

  const float sc = (worldScale > 0.0f) ? worldScale : 1.0f;
  // Verified AION brush.lst layout (formats/level/brush.py):
  // +0:"CRY"(3), +3:u32 version, +7:u32 mesh_block_size, +11:u32 titles_count
  outScene.version = ReadU32(data + 3);
  const uint32_t meshBlockSize = ReadU32(data + 7);
  const uint32_t titlesCount = ReadU32(data + 11);
  if (titlesCount > 4096u) return false;

  size_t p = 15;
  for (uint32_t i = 0; i < titlesCount; ++i) {
    if (p + 4 > len) return false;
    const uint32_t titleSize = ReadU32(data + p);
    p += (titleSize >= 4u ? static_cast<size_t>(titleSize) : 4u);
    if (p > len) return false;
  }

  if (p + 4 > len) return false;
  const uint32_t nGeom = ReadU32(data + p);
  p += 4;
  if (nGeom > 32768u) return false;

  outScene.geoms.resize(static_cast<size_t>(nGeom));
  for (uint32_t i = 0; i < nGeom; ++i) {
    if (p + 160 > len) return false;
    const uint32_t sz = ReadU32(data + p);
    char fnBuf[129] = {0};
    std::memcpy(fnBuf, data + p + 4, 128);
    std::string fn(fnBuf);
    std::replace(fn.begin(), fn.end(), '\\', '/');
    outScene.geoms[i].isCollisionOnly = IsCollisionBrushGeomPath(fn);
    outScene.geoms[i].filename = std::move(fn);
    outScene.geoms[i].flags = ReadI32(data + p + 132);
    outScene.geoms[i].minBBox[0] = ReadF32(data + p + 136);
    outScene.geoms[i].minBBox[1] = ReadF32(data + p + 140);
    outScene.geoms[i].minBBox[2] = ReadF32(data + p + 144);
    outScene.geoms[i].maxBBox[0] = ReadF32(data + p + 148);
    outScene.geoms[i].maxBBox[1] = ReadF32(data + p + 152);
    outScene.geoms[i].maxBBox[2] = ReadF32(data + p + 156);
    p += (sz >= 160u ? static_cast<size_t>(sz) : 160u);
  }

  if (p + 4 > len) return true;
  const uint32_t nBrushes = ReadU32(data + p);
  p += 4;
  const size_t nodeStride = 96u + (meshBlockSize >= 16u ? static_cast<size_t>(meshBlockSize - 16u) * 4u : 0u);
  if (nBrushes == 0 || nodeStride < 96u || p + static_cast<size_t>(nBrushes) * nodeStride > len) return true;

  outScene.instances.resize(static_cast<size_t>(nBrushes));
  for (uint32_t i = 0; i < nBrushes; ++i, p += nodeStride) {
    auto& b = outScene.instances[i];
    b.rawId = ReadI32(data + p + 4);
    b.geomIndex = ReadI32(data + p + 8);
    b.materialId = ReadI32(data + p + 12);
    b.flags = ReadI32(data + p + 16);
    b.eventMask = (nodeStride >= 92u) ? ReadU32(data + p + 88) : 0u;
    b.isCollisionOnly = (b.geomIndex >= 0 && static_cast<size_t>(b.geomIndex) < outScene.geoms.size())
      ? outScene.geoms[static_cast<size_t>(b.geomIndex)].isCollisionOnly
      : false;

    // 12 floats row-major CryMatrix34 starting at p+24 (p'_cry = R_cry * p_cry + t_cry)
    float m[12];
    for (int k = 0; k < 12; ++k) m[k] = ReadF32(data + p + 24 + k * 4);

    // Conjugate Cry Z-up 3x3 rotation R_c into WebGPU Y-up R_w = S * R_c * S^T,
    // where S = [[1,0,0],[0,0,1],[0,-1,0]], so row0 = [m00, m02, -m01], row1 = [m20, m22, -m21], row2 = [-m10, -m12, m11]
    // Stored in column-major 4x4 layout matching GLSL / WGSL mat4x4f:
    const float tx = m[3] * sc;
    const float ty = m[11] * sc;
    const float tz = -m[7] * sc;

    // Column 0
    b.modelMatrix[0]  = m[0];   b.modelMatrix[1]  = m[8];   b.modelMatrix[2]  = -m[4];  b.modelMatrix[3]  = 0.0f;
    // Column 1
    b.modelMatrix[4]  = m[2];   b.modelMatrix[5]  = m[10];  b.modelMatrix[6]  = -m[6];  b.modelMatrix[7]  = 0.0f;
    // Column 2
    b.modelMatrix[8]  = -m[1];  b.modelMatrix[9]  = -m[9];  b.modelMatrix[10] = m[5];   b.modelMatrix[11] = 0.0f;
    // Column 3 (translation)
    b.modelMatrix[12] = tx;     b.modelMatrix[13] = ty;     b.modelMatrix[14] = tz;     b.modelMatrix[15] = 1.0f;

    b.worldPos[0] = tx;
    b.worldPos[1] = ty;
    b.worldPos[2] = tz;
  }
  return true;
}

bool ParseObjectsLstFromPak(const char* virtualPath, float mapWorldSize, ParsedObjectsScene& outObjects) {
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes)) return false;
  return ParseObjectsLstBytes(bytes.data(), bytes.size(), mapWorldSize, outObjects);
}

bool ParseObjectsLstBytes(const uint8_t* data, size_t len, float mapWorldSize, ParsedObjectsScene& outObjects) {
  outObjects = ParsedObjectsScene{};
  if (!data || len < 4 || mapWorldSize <= 0.0f) return false;
  const uint32_t ver = ReadU32(data);
  if (ver != 0x10u) return false;
  outObjects.version = ver;
  const size_t recCount = (len - 4u) / 16u;
  outObjects.count = static_cast<uint32_t>(recCount);
  outObjects.flatRecords.resize(recCount * 6u);
  const float posScale = mapWorldSize / 65536.0f;
  const float radScale = 6.283185307179586f / 255.0f;
  for (size_t i = 0; i < recCount; ++i) {
    const uint8_t* rec = data + 4u + i * 16u;
    const uint16_t rx = ReadU16(rec + 0);
    const uint16_t ry = ReadU16(rec + 2);
    const uint16_t rz = ReadU16(rec + 4);
    const uint8_t vegIdx = rec[6];
    const float scale = ReadF32(rec + 8);
    const uint32_t headingRaw = ReadU32(rec + 12);
    const float wx = static_cast<float>(rx) * posScale;
    const float wz = -(static_cast<float>(ry) * posScale);
    const float wy = static_cast<float>(rz) * posScale;
    const float yawRad = static_cast<float>(headingRaw & 0xFFu) * radScale;
    float* dst = &outObjects.flatRecords[i * 6u];
    dst[0] = wx;
    dst[1] = wy;
    dst[2] = wz;
    dst[3] = (std::isfinite(scale) && scale > 0.0f && scale < 100.0f) ? scale : 1.0f;
    dst[4] = yawRad;
    dst[5] = static_cast<float>(vegIdx);
  }
  return true;
}

} // namespace aion_wasm
