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
static IPhysicalEntity* g_livingEnt = nullptr;
static LivingPlayerState g_livingState{};
static int g_livingFlyMode = 0;
static float g_camSpringDist = -1.0f;
static SpringArmResult g_lastSpringArm{};
static float g_gridMinX = -256.0f;
static float g_gridMinY = -256.0f;
static float g_gridMaxX = 3840.0f;
static float g_gridMaxY = 3840.0f;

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
      if (auto* vars = g_physWorld->GetPhysVars()) {
        vars->gravity.Set(0.0f, 0.0f, -9.81f);
      }
      g_gridMinX = -256.0f;
      g_gridMinY = -256.0f;
      g_gridMaxX = 3840.0f;
      g_gridMaxY = 3840.0f;
      // Cover full AION 3km world span from initialization so registered entities are never orphaned on grid rebuild.
      g_physWorld->SetupEntityGrid(2, vectorf(g_gridMinX, g_gridMinY, 0.0f), 128, 128, 32.0f, 32.0f);
    }
  }
  return g_physWorld;
}

static int32_t RegisterPhysGeomEntity(
  const char* label,
  IGeometry* geom,
  int defSurfaceIdx,
  int32_t preferredId,
  bool dynamicId = false
) {
  IPhysicalWorld* world = EnsureWorld();
  if (!world || !geom) return -1;

  phys_geometry* pGeom = world->GetGeomManager()->RegisterGeometry(geom, defSurfaceIdx);
  if (!pGeom) {
    world->GetGeomManager()->DestroyGeometry(geom);
    return -1;
  }

  WORD entId = (preferredId > 0 && preferredId < 65535 && !g_idGenerator.IsUsed(static_cast<WORD>(preferredId)))
    ? static_cast<WORD>(preferredId)
    : (dynamicId ? g_idGenerator.GetNewDynamic() : g_idGenerator.GetNewStatic());
  if (preferredId > 0 && preferredId < 65535 && !g_idGenerator.IsUsed(static_cast<WORD>(preferredId))) {
    g_idGenerator.Mark(entId);
  }

  pe_params_pos ppos;
  ppos.pos.Set(0.0f, 0.0f, 0.0f);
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

static void SyncLivingStateLocked() {
  if (!g_livingEnt) {
    g_livingState.active = false;
    return;
  }
  pe_status_pos sp;
  if (g_livingEnt->GetStatus(&sp)) {
    ToWebGpu(sp.pos, g_livingState.pos);
  }
  pe_status_living sl;
  if (g_livingEnt->GetStatus(&sl)) {
    ToWebGpu(sl.vel, g_livingState.vel);
    g_livingState.groundHeight = sl.groundHeight;
    ToWebGpu(sl.groundSlope, g_livingState.groundNormal);
    g_livingState.bFlying = (sl.bFlying != 0);
    g_livingState.bOnStairs = (sl.bOnStairs != 0);
    ToWebGpu(sl.camOffset, g_livingState.camOffset);
  }
  g_livingState.active = true;
}

} // namespace

void PhysicsResetWorld() {
  if (g_physWorld) {
    if (g_livingEnt) {
      g_physWorld->DestroyPhysicalEntity(g_livingEnt);
      g_livingEnt = nullptr;
    }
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
  g_livingEnt = nullptr;
  g_livingState = LivingPlayerState{};
  g_livingFlyMode = 0;
  g_camSpringDist = -1.0f;
  g_lastSpringArm = SpringArmResult{};
  g_idGenerator.Reset();
  EnsureWorld();
}

bool PhysicsRegisterTerrainTriMesh(
  const float* verticesStride8,
  uint32_t vertCount,
  const uint32_t* /*indices*/,
  uint32_t /*indexCount*/,
  const uint8_t* surfaceIds,
  uint32_t surfaceCount
) {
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
  const bool hasSurf = (surfaceIds != nullptr && surfaceCount >= vertCount);

  g_hfData.assign(vertCount, 0);
  g_hfFlags.assign(vertCount, 0);
  for (uint32_t iy = 0; iy < gridRes; ++iy) {
    const uint32_t srcRow = flipRow ? (gridRes - 1 - iy) : iy;
    const uint32_t srcCellRow = (flipRow && iy < gridRes - 1) ? (gridRes - 2 - iy) : srcRow;
    for (uint32_t ix = 0; ix < gridRes; ++ix) {
      const uint32_t srcCol = flipCol ? (gridRes - 1 - ix) : ix;
      const uint32_t srcCellCol = (flipCol && ix < gridRes - 1) ? (gridRes - 2 - ix) : srcCol;
      const float cz = cryPts[srcRow * gridRes + srcCol].z;
      const long q = std::lround(static_cast<double>(cz - minCz) / static_cast<double>(heightScale));
      g_hfData[ix + iy * gridRes] = static_cast<uint16_t>(std::max(0L, std::min(65535L, q)));
      if (hasSurf) {
        g_hfFlags[ix + iy * gridRes] = static_cast<uint16_t>(surfaceIds[srcCellRow * gridRes + srcCellCol] & 0x3Fu);
      }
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
  hf.typemask = 0x3F;
  hf.typehole = 0x3F;
  hf.typepower = 0;

  world->SetHeightfieldData(&hf);
  g_hasHeightfield = true;

  // Expand entity spatial grid only when terrain bounds extend beyond current grid coverage
  if (minCx < g_gridMinX || maxCx > g_gridMaxX || minCy < g_gridMinY || maxCy > g_gridMaxY) {
    g_gridMinX = std::min(g_gridMinX, minCx - 64.0f);
    g_gridMinY = std::min(g_gridMinY, minCy - 64.0f);
    g_gridMaxX = std::max(g_gridMaxX, maxCx + 64.0f);
    g_gridMaxY = std::max(g_gridMaxY, maxCy + 64.0f);
    const float gridSpanX = std::max(512.0f, g_gridMaxX - g_gridMinX);
    const float gridSpanY = std::max(512.0f, g_gridMaxY - g_gridMinY);
    world->SetupEntityGrid(2, vectorf(g_gridMinX, g_gridMinY, 0.0f), 128, 128, gridSpanX / 128.0f, gridSpanY / 128.0f);
    // Re-register any existing entities into the resized spatial grid
    pe_params_pos refreshPos;
    for (const auto& rec : g_entities) {
      if (rec.physEnt) rec.physEnt->SetParams(&refreshPos);
    }
    if (g_livingEnt) {
      pe_params_pos lp;
      lp.pos = ToCry(g_livingState.pos);
      g_livingEnt->SetParams(&lp);
    }
  }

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
  return RegisterPhysGeomEntity(label, geom, 1, preferredId, false);
}

int32_t PhysicsRegisterEntityObb(
  const char* label,
  const float center[3],
  const float halfExtents[3],
  const float rot3x3ColMajor[9],
  int32_t preferredId
) {
  if (!center || !halfExtents) return -1;
  IPhysicalWorld* world = EnsureWorld();
  if (!world) return -1;

  auto safeNormCry = [](const float w[3], const vectorf& fallback) -> vectorf {
    vectorf v = ToCry(w);
    const float len = v.len();
    return (len > 1e-5f) ? (v / len) : fallback;
  };

  vectorf cu0(1.0f, 0.0f, 0.0f);
  vectorf cu1(0.0f, 0.0f, 1.0f);
  vectorf cu2(0.0f, -1.0f, 0.0f);
  if (rot3x3ColMajor) {
    cu0 = safeNormCry(rot3x3ColMajor + 0, cu0);
    cu1 = safeNormCry(rot3x3ColMajor + 3, cu1);
    cu2 = safeNormCry(rot3x3ColMajor + 6, cu2);
    // Re-orthogonalize and ensure right-handed basis for Cry quaternion conversion
    if ((cu0 ^ cu1) * cu2 < 0.0f) {
      cu2 = -cu2;
    }
  } else {
    cu1.Set(0.0f, 1.0f, 0.0f);
    cu2.Set(0.0f, 0.0f, 1.0f);
  }

  primitives::box bx;
  bx.bOriented = 1;
  bx.Basis.SetRow(0, cu0);
  bx.Basis.SetRow(1, cu1);
  bx.Basis.SetRow(2, cu2);
  bx.center = ToCry(center);
  bx.size.Set(
    std::max(0.05f, halfExtents[0]),
    std::max(0.05f, halfExtents[1]),
    std::max(0.05f, halfExtents[2])
  );

  IGeometry* geom = world->GetGeomManager()->CreatePrimitive(primitives::box::type, &bx);
  return RegisterPhysGeomEntity(label, geom, 1, preferredId, false);
}

int32_t PhysicsRegisterTriMesh(
  const char* label,
  const float* vertsStride3WebGpu,
  uint32_t vertCount,
  const uint32_t* indices,
  uint32_t indexCount,
  const float* modelMatrix16,
  int32_t preferredId
) {
  if (!vertsStride3WebGpu || !indices || vertCount < 3 || indexCount < 3) return -1;
  IPhysicalWorld* world = EnsureWorld();
  if (!world) return -1;

  bool flipWinding = false;
  if (modelMatrix16) {
    const float* m = modelMatrix16;
    const float det =
      m[0] * (m[5] * m[10] - m[9] * m[6]) -
      m[4] * (m[1] * m[10] - m[9] * m[2]) +
      m[8] * (m[1] * m[6] - m[5] * m[2]);
    flipWinding = (det < 0.0f);
  }

  std::vector<vectorf> cryVerts(vertCount);
  for (uint32_t v = 0; v < vertCount; ++v) {
    const float x = vertsStride3WebGpu[size_t(v) * 3 + 0];
    const float y = vertsStride3WebGpu[size_t(v) * 3 + 1];
    const float z = vertsStride3WebGpu[size_t(v) * 3 + 2];
    float wPt[3] = {x, y, z};
    if (modelMatrix16) {
      const float* m = modelMatrix16;
      wPt[0] = m[0] * x + m[4] * y + m[8] * z + m[12];
      wPt[1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      wPt[2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    }
    cryVerts[v] = ToCry(wPt);
  }

  std::vector<index_t> cryIndices;
  cryIndices.reserve(indexCount);
  const uint32_t triCount = indexCount / 3u;
  for (uint32_t t = 0; t < triCount; ++t) {
    uint32_t i0 = indices[size_t(t) * 3 + 0];
    uint32_t i1 = indices[size_t(t) * 3 + (flipWinding ? 2 : 1)];
    uint32_t i2 = indices[size_t(t) * 3 + (flipWinding ? 1 : 2)];
    if (i0 >= vertCount || i1 >= vertCount || i2 >= vertCount) continue;
    if (i0 == i1 || i1 == i2 || i0 == i2) continue;
    const vectorf e1 = cryVerts[i1] - cryVerts[i0];
    const vectorf e2 = cryVerts[i2] - cryVerts[i0];
    if ((e1 ^ e2).len2() < 1e-12f) continue;
    cryIndices.push_back(static_cast<index_t>(i0));
    cryIndices.push_back(static_cast<index_t>(i1));
    cryIndices.push_back(static_cast<index_t>(i2));
  }

  const int nTris = static_cast<int>(cryIndices.size() / 3);
  if (nTris <= 0) return -1;

  IGeometry* geom = world->GetGeomManager()->CreateMesh(
    strided_pointer<const vectorf>(cryVerts.data()),
    cryIndices.data(),
    nullptr,
    nTris,
    mesh_AABB | mesh_multicontact0,
    true,
    true,
    0.05f,
    2,
    4,
    2.5f
  );
  if (!geom) return -1;
  return RegisterPhysGeomEntity(label, geom, 0, preferredId, false);
}

bool PhysicsUnregisterEntity(int32_t entityId) {
  IPhysicalWorld* world = EnsureWorld();
  if (!world || entityId < 0) return false;
  for (size_t i = 0; i < g_entities.size(); ++i) {
    if (g_entities[i].id != entityId) continue;
    RegisteredPhysEntity rec = std::move(g_entities[i]);
    if (rec.physEnt) {
      g_entLookup.erase(rec.physEnt);
      world->DestroyPhysicalEntity(rec.physEnt, 0);
    }
    if (rec.physGeom) {
      world->GetGeomManager()->UnregisterGeometry(rec.physGeom);
    }
    if (entityId > 0 && entityId < 65535) {
      g_idGenerator.Remove(static_cast<WORD>(entityId));
    }
    if (i + 1 < g_entities.size()) {
      g_entities[i] = std::move(g_entities.back());
      if (g_entities[i].physEnt) g_entLookup[g_entities[i].physEnt] = i;
    }
    g_entities.pop_back();
    return true;
  }
  return false;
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
  return static_cast<uint32_t>(g_entities.size() + (g_hasHeightfield ? 1 : 0) + (g_livingEnt ? 1 : 0));
}

int32_t PhysicsCreateLivingPlayer(float x, float y, float z, float radius, float height) {
  IPhysicalWorld* world = EnsureWorld();
  if (!world) return -1;

  if (g_livingEnt) {
    world->DestroyPhysicalEntity(g_livingEnt);
    g_livingEnt = nullptr;
  }

  const float startW[3] = {x, y, z};
  const WORD entId = g_idGenerator.GetNewDynamic();

  pe_params_pos ppos;
  ppos.pos = ToCry(startW);
  g_livingEnt = world->CreatePhysicalEntity(PE_LIVING, &ppos, nullptr, 0, entId);
  if (!g_livingEnt) return -1;

  const float r = std::max(0.2f, std::min(radius, 2.0f));
  const float h = std::max(0.9f, std::min(height, 4.0f));
  const float hh = std::max(0.25f, (h - 2.0f * r) * 0.5f);
  const float stepHover = 0.15f;

  pe_player_dimensions pdim;
  pdim.heightPivot = 0.0f;
  pdim.heightEye = h * 0.88f;
  pdim.sizeCollider.Set(r, r, hh);
  pdim.heightCollider = hh + r + stepHover;
  pdim.headRadius = r * 0.5f;
  pdim.heightHead = std::max(pdim.heightEye, h - r * 0.5f);
  g_livingEnt->SetParams(&pdim);

  pe_player_dynamics pdyn;
  pdyn.kInertia = 9.0f;
  pdyn.kAirControl = 0.7f;
  pdyn.kAirResistance = 0.25f;
  pdyn.gravity = 18.0f;
  pdyn.mass = 80.0f;
  pdyn.minSlideAngle = 38.0f;
  pdyn.maxClimbAngle = 52.0f;
  pdyn.maxJumpAngle = 55.0f;
  pdyn.minFallAngle = 70.0f;
  pdyn.bSwimming = 0;
  pdyn.bActive = 1;
  g_livingEnt->SetParams(&pdyn);

  g_livingFlyMode = 0;
  g_livingState = LivingPlayerState{};
  g_livingState.active = true;
  g_livingState.entityId = static_cast<int32_t>(entId);
  g_livingState.pos[0] = x;
  g_livingState.pos[1] = y;
  g_livingState.pos[2] = z;
  SyncLivingStateLocked();
  return g_livingState.entityId;
}

bool PhysicsSetLivingPlayerPos(float x, float y, float z, bool resetVelocity) {
  if (!g_livingEnt) return false;
  const float w[3] = {x, y, z};
  pe_params_pos ppos;
  ppos.pos = ToCry(w);
  g_livingEnt->SetParams(&ppos);
  if (resetVelocity) {
    pe_action_move am;
    am.dir.Set(0.0f, 0.0f, 0.0f);
    am.iJump = 1;
    am.dt = 0.0f;
    g_livingEnt->Action(&am);
  }
  SyncLivingStateLocked();
  return true;
}

bool PhysicsStepLivingPlayer(
  float dt,
  float wishVelX,
  float wishVelY,
  float wishVelZ,
  int jumpFlag,
  int flyMode,
  LivingPlayerState& outState
) {
  IPhysicalWorld* world = EnsureWorld();
  if (!world || !g_livingEnt) return false;

  const int targetSwim = (flyMode != 0) ? 1 : 0;
  if (targetSwim != g_livingFlyMode) {
    g_livingFlyMode = targetSwim;
    pe_player_dynamics pdyn;
    pdyn.bSwimming = targetSwim;
    pdyn.gravity = (targetSwim != 0) ? 0.0f : 18.0f;
    g_livingEnt->SetParams(&pdyn);
  }

  const float clampedDt = std::max(0.0f, std::min(dt, 0.15f));
  const float maxSub = 1.0f / 60.0f;
  const int substeps = (clampedDt > 0.0f) ? std::max(1, static_cast<int>(std::ceil(clampedDt / maxSub))) : 0;
  const float subDt = (substeps > 0) ? (clampedDt / static_cast<float>(substeps)) : 0.0f;
  const float wishW[3] = {wishVelX, wishVelY, wishVelZ};
  const vectorf cryWish = ToCry(wishW);

  bool didJump = false;
  for (int s = 0; s < substeps; ++s) {
    pe_action_move am;
    am.dir = cryWish;
    am.iJump = (!didJump && jumpFlag > 0) ? jumpFlag : 0;
    am.dt = subDt;
    didJump = true;
    g_livingEnt->Action(&am);
    world->TimeStep(subDt, ent_all | ent_deleted);
  }

  SyncLivingStateLocked();
  outState = g_livingState;
  return true;
}

bool PhysicsGetLivingPlayerState(LivingPlayerState& outState) {
  if (!g_livingEnt) return false;
  SyncLivingStateLocked();
  outState = g_livingState;
  return true;
}

bool PhysicsComputeCameraSpringArm(
  float pivotX, float pivotY, float pivotZ,
  float camDirX, float camDirY, float camDirZ,
  float desiredDist,
  float minDist,
  float radiusPad,
  float smoothAlpha,
  bool resetHistory,
  SpringArmResult& outResult
) {
  outResult = SpringArmResult{};
  IPhysicalWorld* world = EnsureWorld();
  if (!world) return false;

  const float effDesired = std::max(0.1f, desiredDist);
  const float effMin = std::max(0.1f, std::min(minDist, effDesired));
  const float dLen = std::sqrt(camDirX * camDirX + camDirY * camDirY + camDirZ * camDirZ);
  const float ux = (dLen > 1e-6f) ? (camDirX / dLen) : 0.0f;
  const float uy = (dLen > 1e-6f) ? (camDirY / dLen) : 0.0f;
  const float uz = (dLen > 1e-6f) ? (camDirZ / dLen) : 1.0f;

  const float pivW[3] = {pivotX, pivotY, pivotZ};
  const float dirW[3] = {ux, uy, uz};
  const vectorf cryPivot = ToCry(pivW);
  const vectorf cryRay = ToCry(dirW) * effDesired;

  ray_hit hits[2];
  std::memset(hits, 0, sizeof(hits));
  const int nHits = world->RayWorldIntersection(
    cryPivot,
    cryRay,
    ent_terrain | ent_static | ent_sleeping_rigid | ent_rigid,
    rwi_stop_at_pierceable | rwi_ignore_noncolliding,
    hits,
    2,
    g_livingEnt,
    nullptr
  );

  float bestHitDist = 1e12f;
  int bestIdx = -1;
  for (int i = 0; i < nHits; ++i) {
    if (hits[i].pCollider && hits[i].dist >= 0.0f && hits[i].dist < bestHitDist) {
      bestHitDist = hits[i].dist;
      bestIdx = i;
    }
  }

  float targetDist = effDesired;
  if (bestIdx >= 0) {
    const ray_hit& h = hits[bestIdx];
    outResult.occluded = true;
    outResult.hitDistance = h.dist;
    ToWebGpu(h.pt, outResult.hitPos);
    ToWebGpu(h.n, outResult.hitNormal);
    targetDist = std::max(effMin, std::min(effDesired, h.dist - std::max(0.0f, radiusPad)));
  }

  if (resetHistory || g_camSpringDist < 0.0f || targetDist <= g_camSpringDist) {
    g_camSpringDist = targetDist;
  } else {
    const float alpha = std::max(0.05f, std::min(1.0f, smoothAlpha));
    g_camSpringDist += (targetDist - g_camSpringDist) * alpha;
  }

  outResult.resolvedDistance = g_camSpringDist;
  outResult.cameraPos[0] = pivotX + ux * g_camSpringDist;
  outResult.cameraPos[1] = pivotY + uy * g_camSpringDist;
  outResult.cameraPos[2] = pivotZ + uz * g_camSpringDist;
  g_lastSpringArm = outResult;
  return true;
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
