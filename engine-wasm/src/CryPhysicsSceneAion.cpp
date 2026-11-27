// engine-wasm/src/CryPhysicsSceneAion.cpp
// Genuine CryPhysics CPhysicalWorld + CryEntitySystem CIDGenerator integration + AION brush.lst loader.

#include "CryPhysicsSceneAion.h"
#include "WebSystemPal.h"

// Include genuine CryEntitySystem IDGenerator
#include "IDGenerator.h"

// Include genuine CryPhysics interface (uses crycommon_wasm/Cry_Math.h + primitives.h + physinterface.h)
#include "Cry_Math.h"
#include "primitives.h"
#include "physinterface.h"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <memory>
#include <unordered_map>

// Declare CryPhysics entry point
extern "C" IPhysicalWorld* CreatePhysicalWorld(struct ISystem* pSys);

void CStream::Debug(const char* /*sTxt*/) {}

namespace aion_wasm {

namespace {

struct RegisteredPhysEntity {
  int32_t id = -1;
  std::string label;
  IPhysicalEntity* physEnt = nullptr;
  phys_geometry* physGeom = nullptr;
};

static IPhysicalWorld* g_physWorld = nullptr;
static CIDGenerator g_idGenerator;
static std::vector<RegisteredPhysEntity> g_entities;
static std::unordered_map<IPhysicalEntity*, size_t> g_entLookup;
static IPhysicalEntity* g_terrainEnt = nullptr;
static phys_geometry* g_terrainGeom = nullptr;
static bool g_hasHeightfield = false;
static std::vector<uint16_t> g_hfData;
static std::vector<uint16_t> g_hfFlags;

// Coordinate conversions matching CryStaticModelAion:
// WebGPU Y-up (wx, wy, wz) <-> CryEngine Z-up (cx = wx, cy = -wz, cz = wy)
static vectorf ToCry(const float w[3]) {
  return vectorf(w[0], -w[2], w[1]);
}

static void ToWebGpu(const vectorf& c, float outW[3]) {
  outW[0] = c.x;
  outW[1] = c.z;
  outW[2] = -c.y;
}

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

static IPhysicalWorld* EnsureWorld() {
  if (!g_physWorld) {
    ISystem* sys = InitWebCryEngineRuntime();
    g_physWorld = CreatePhysicalWorld(sys);
    if (g_physWorld) {
      g_physWorld->Init();
      // Configure spatial grid centered around origin in Cry Z-up
      g_physWorld->SetupEntityGrid(2, vectorf(-256.0f, -256.0f, 0.0f), 64, 64, 8.0f, 8.0f);
    }
  }
  return g_physWorld;
}

} // namespace

void PhysicsResetWorld() {
  if (g_physWorld) {
    g_physWorld->SetHeightfieldData(nullptr);
    g_physWorld->Shutdown(1);
    g_physWorld->Release();
    g_physWorld = nullptr;
  }
  g_entities.clear();
  g_entLookup.clear();
  g_terrainEnt = nullptr;
  g_terrainGeom = nullptr;
  g_hasHeightfield = false;
  g_hfData.clear();
  g_hfFlags.clear();
  g_idGenerator.Reset();
  EnsureWorld();
}

bool PhysicsRegisterTerrainTriMesh(const float* verticesStride8, uint32_t vertCount, const uint32_t* /*indices*/, uint32_t /*indexCount*/) {
  if (!verticesStride8 || vertCount < 4) return false;
  IPhysicalWorld* world = EnsureWorld();
  if (!world) return false;

  if (g_terrainEnt) {
    world->DestroyPhysicalEntity(g_terrainEnt);
    g_terrainEnt = nullptr;
  }
  if (g_terrainGeom) {
    world->GetGeomManager()->UnregisterGeometry(g_terrainGeom);
    g_terrainGeom = nullptr;
  }
  if (g_hasHeightfield) {
    world->SetHeightfieldData(nullptr);
    g_hasHeightfield = false;
  }

  const uint32_t gridRes = static_cast<uint32_t>(std::lround(std::sqrt(static_cast<double>(vertCount))));
  if (gridRes < 2 || gridRes * gridRes != vertCount) {
    GetWebCrySystem()->GetWebLog()->Log("CryPhysics terrain requires square height grid (vertCount=%u)", vertCount);
    return false;
  }

  // Convert all terrain vertices from WebGPU Y-up to Cry Z-up to determine true regular grid bounds
  std::vector<vectorf> cryPts(vertCount);
  float minCx = 1e30f, maxCx = -1e30f;
  float minCy = 1e30f, maxCy = -1e30f;
  float minCz = 1e30f, maxCz = -1e30f;
  for (uint32_t i = 0; i < vertCount; ++i) {
    const vectorf c = ToCry(verticesStride8 + i * 8);
    cryPts[i] = c;
    minCx = std::min(minCx, c.x); maxCx = std::max(maxCx, c.x);
    minCy = std::min(minCy, c.y); maxCy = std::max(maxCy, c.y);
    minCz = std::min(minCz, c.z); maxCz = std::max(maxCz, c.z);
  }

  const float spanX = std::max(1e-3f, maxCx - minCx);
  const float spanY = std::max(1e-3f, maxCy - minCy);
  const float spanZ = std::max(1.0f, maxCz - minCz);
  const float stepX = spanX / static_cast<float>(gridRes - 1);
  const float stepY = spanY / static_cast<float>(gridRes - 1);
  const float heightScale = spanZ / 65000.0f;

  // Determine whether input rows/cols match Cry +X / +Y order or reversed (ToCry mirrors wz -> -cy)
  const bool flipCol = cryPts[gridRes - 1].x < cryPts[0].x;
  const bool flipRow = cryPts[(gridRes - 1) * gridRes].y < cryPts[0].y;

  g_hfData.assign(vertCount, 0);
  g_hfFlags.assign(vertCount, 0);
  for (uint32_t iy = 0; iy < gridRes; ++iy) {
    const uint32_t srcRow = flipRow ? (gridRes - 1 - iy) : iy;
    for (uint32_t ix = 0; ix < gridRes; ++ix) {
      const uint32_t srcCol = flipCol ? (gridRes - 1 - ix) : ix;
      const float cz = cryPts[srcRow * gridRes + srcCol].z;
      const long q = std::lround(static_cast<double>(cz - minCz) / static_cast<double>(heightScale));
      g_hfData[ix + iy * gridRes] = static_cast<uint16_t>(std::max(0L, std::min(65535L, q)));
    }
  }

  primitives::heightfield hf;
  hf.Basis.SetIdentity();
  hf.bOriented = 0;
  hf.origin.Set(minCx, minCy, minCz);
  hf.size.set(static_cast<int>(gridRes - 1), static_cast<int>(gridRes - 1));
  hf.stride.set(1, static_cast<int>(gridRes));
  hf.step.set(stepX, stepY);
  hf.stepr.set(1.0f / stepX, 1.0f / stepY);
  hf.pdata = g_hfData.data();
  hf.heightscale = heightScale;
  hf.pflags = g_hfFlags.data();
  hf.typemask = 1;
  hf.typehole = 255;
  hf.typepower = 0;

  world->SetHeightfieldData(&hf);
  g_hasHeightfield = true;

  // Expand entity spatial grid so all terrain-bounded props & rays fall inside the active grid
  const float gridSpanX = std::max(512.0f, spanX + 64.0f);
  const float gridSpanY = std::max(512.0f, spanY + 64.0f);
  world->SetupEntityGrid(
    2,
    vectorf(minCx - 32.0f, minCy - 32.0f, 0.0f),
    64, 64,
    gridSpanX / 64.0f, gridSpanY / 64.0f
  );

  GetWebCrySystem()->GetWebLog()->Log(
    "CryPhysics registered native heightfield (%ux%u, step=%.2fx%.2f, z=%.2f..%.2f)",
    gridRes, gridRes, stepX, stepY, minCz, maxCz
  );
  return true;
}

int32_t PhysicsRegisterEntityBox(const char* label, const float minBounds[3], const float maxBounds[3], int32_t preferredId) {
  if (!minBounds || !maxBounds) return -1;
  IPhysicalWorld* world = EnsureWorld();
  if (!world) return -1;

  // Compute Cry Z-up center & half-extents cleanly from WebGPU Y-up min/max
  const vectorf cMin = ToCry(minBounds);
  const vectorf cMax = ToCry(maxBounds);
  const vectorf realMin(std::min(cMin.x, cMax.x), std::min(cMin.y, cMax.y), std::min(cMin.z, cMax.z));
  const vectorf realMax(std::max(cMin.x, cMax.x), std::max(cMin.y, cMax.y), std::max(cMin.z, cMax.z));

  primitives::box bx;
  bx.Basis.SetIdentity();
  bx.bOriented = 0;
  bx.center = (realMin + realMax) * 0.5f;
  bx.size = (realMax - realMin) * 0.5f;
  bx.size.x = std::max(0.05f, bx.size.x);
  bx.size.y = std::max(0.05f, bx.size.y);
  bx.size.z = std::max(0.05f, bx.size.z);

  IGeometry* geom = world->GetGeomManager()->CreatePrimitive(primitives::box::type, &bx);
  if (!geom) return -1;
  phys_geometry* pGeom = world->GetGeomManager()->RegisterGeometry(geom, 1);
  if (!pGeom) {
    world->GetGeomManager()->DestroyGeometry(geom);
    return -1;
  }

  WORD entId = (preferredId > 0 && preferredId < 65535 && !g_idGenerator.IsUsed(static_cast<WORD>(preferredId)))
    ? static_cast<WORD>(preferredId)
    : g_idGenerator.GetNewStatic();
  if (preferredId > 0 && preferredId < 65535 && !g_idGenerator.IsUsed(static_cast<WORD>(preferredId))) {
    g_idGenerator.Mark(entId);
  }

  pe_params_pos ppos;
  ppos.pos.Set(0, 0, 0);
  IPhysicalEntity* pEnt = world->CreatePhysicalEntity(PE_STATIC, &ppos, nullptr, 0, entId);
  if (!pEnt) {
    world->GetGeomManager()->UnregisterGeometry(pGeom);
    return -1;
  }

  pe_geomparams gp;
  gp.flags = geom_collides;
  gp.flagsCollider = geom_colltype0;
  pEnt->AddGeometry(pGeom, &gp, 0);

  RegisteredPhysEntity rec;
  rec.id = static_cast<int32_t>(entId);
  rec.label = label ? label : ("Entity_" + std::to_string(rec.id));
  rec.physEnt = pEnt;
  rec.physGeom = pGeom;
  const size_t idx = g_entities.size();
  g_entities.push_back(std::move(rec));
  g_entLookup[pEnt] = idx;
  return static_cast<int32_t>(entId);
}

bool PhysicsUpdateEntityBox(int32_t entityId, const float minBounds[3], const float maxBounds[3]) {
  IPhysicalWorld* world = EnsureWorld();
  if (!world || !minBounds || !maxBounds) return false;
  for (size_t i = 0; i < g_entities.size(); ++i) {
    auto& rec = g_entities[i];
    if (rec.id != entityId || !rec.physEnt) continue;

    const vectorf cMin = ToCry(minBounds);
    const vectorf cMax = ToCry(maxBounds);
    const vectorf realMin(std::min(cMin.x, cMax.x), std::min(cMin.y, cMax.y), std::min(cMin.z, cMax.z));
    const vectorf realMax(std::max(cMin.x, cMax.x), std::max(cMin.y, cMax.y), std::max(cMin.z, cMax.z));
    primitives::box bx;
    bx.Basis.SetIdentity();
    bx.bOriented = 0;
    bx.center = (realMin + realMax) * 0.5f;
    bx.size = (realMax - realMin) * 0.5f;
    bx.size.x = std::max(0.05f, bx.size.x);
    bx.size.y = std::max(0.05f, bx.size.y);
    bx.size.z = std::max(0.05f, bx.size.z);

    IGeometry* geom = world->GetGeomManager()->CreatePrimitive(primitives::box::type, &bx);
    if (!geom) return false;
    phys_geometry* pGeom = world->GetGeomManager()->RegisterGeometry(geom, 1);
    if (!pGeom) {
      world->GetGeomManager()->DestroyGeometry(geom);
      return false;
    }

    rec.physEnt->RemoveGeometry(0);
    if (rec.physGeom) world->GetGeomManager()->UnregisterGeometry(rec.physGeom);
    rec.physGeom = pGeom;
    pe_geomparams gp;
    gp.flags = geom_collides;
    gp.flagsCollider = geom_colltype0;
    rec.physEnt->AddGeometry(pGeom, &gp, 0);
    return true;
  }
  return false;
}

bool PhysicsRaycast(const float origin[3], const float dir[3], float maxDist, RaycastResult& outResult) {
  outResult = RaycastResult{};
  IPhysicalWorld* world = EnsureWorld();
  if (!world || !origin || !dir) return false;

  vectorf cryOrg = ToCry(origin);
  vectorf cryDir = ToCry(dir);
  const float len = cryDir.len();
  if (len < 1e-6f) return false;
  cryDir *= (maxDist > 0.0f ? maxDist : 500.0f) / len;

  ray_hit hits[4];
  std::memset(hits, 0, sizeof(hits));
  const int nHits = world->RayWorldIntersection(
    cryOrg,
    cryDir,
    ent_all,
    rwi_stop_at_pierceable | rwi_ignore_noncolliding,
    hits,
    4
  );
  if (nHits <= 0) return false;

  // Prefer closest non-negative distance hit
  int best = -1;
  float bestDist = 1e12f;
  for (int i = 0; i < nHits; ++i) {
    if (hits[i].dist >= 0.0f && hits[i].dist < bestDist && hits[i].pCollider) {
      bestDist = hits[i].dist;
      best = i;
    }
  }
  if (best < 0) return false;

  const ray_hit& h = hits[best];
  outResult.hit = true;
  outResult.distance = h.dist;
  ToWebGpu(h.pt, outResult.hitPos);
  ToWebGpu(h.n, outResult.hitNormal);

  if (h.bTerrain || h.pCollider == g_terrainEnt) {
    outResult.isTerrain = 1;
    outResult.entityId = 0;
    outResult.entityLabel = "Terrain (land_map.h32)";
  } else {
    auto it = g_entLookup.find(h.pCollider);
    if (it != g_entLookup.end()) {
      outResult.entityId = g_entities[it->second].id;
      outResult.entityLabel = g_entities[it->second].label;
    } else {
      outResult.entityId = world->GetPhysicalEntityId(h.pCollider);
      outResult.entityLabel = "StaticEntity";
    }
  }
  return true;
}

uint32_t PhysicsGetEntityCount() {
  return static_cast<uint32_t>(g_entities.size() + (g_hasHeightfield ? 1 : 0));
}

// ---------- AION brush.lst parser (Cry3DEngine SExportedBrushHeader/Geom + AION 108B instance record) ----------
bool ParseBrushLstFromPak(const char* virtualPath, float worldScale, ParsedBrushScene& outScene) {
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes)) return false;
  return ParseBrushLstBytes(bytes.data(), bytes.size(), worldScale, outScene);
}

static bool ContainsCaseInsensitive(const std::string& hay, const char* needle) {
  if (!needle || !*needle) return false;
  std::string low;
  low.reserve(hay.size());
  for (unsigned char c : hay) low.push_back(static_cast<char>(std::tolower(c)));
  return low.find(needle) != std::string::npos;
}

static bool IsCollisionBrushGeomPath(const std::string& fn) {
  return ContainsCaseInsensitive(fn, "collision_wall") ||
         ContainsCaseInsensitive(fn, "walk_obstacle") ||
         ContainsCaseInsensitive(fn, "occluder") ||
         ContainsCaseInsensitive(fn, "nodraw") ||
         ContainsCaseInsensitive(fn, "phys_proxy");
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
