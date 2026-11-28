// engine-wasm/src/CryAnimationBridge.cpp
// Compiled inside cryanimation_wasm using genuine CryAnimation headers & CrySkinFull/CrySkinBuilder.

#include "stdafx.h"
#include "CrySkinFull.h"
#include "CrySkinBuilder.h"
#include "CrySkinMorph.h"
#include "CrySkinMorphBuilder.h"
#include "CryVertexBinding.h"
#include "Controller.h"
#include "ControllerCryBone.h"
#include "ControllerPackedBSpline.h"
#include "ControllerTCB.h"
#include "CryAnimationBridge.h"
#include <algorithm>
#include <cmath>
#include <cstring>

// Satisfy CryAnimationBase global pointers if referenced by debug/log assertions
ISystem* g_pISystem = nullptr;
IConsole* g_pIConsole = nullptr;
ITimer* g_pITimer = nullptr;
ILog* g_pILog = nullptr;
ICryPak* g_pIPak = nullptr;
IStreamEngine* g_pIStreamEngine = nullptr;
IRenderer* g_pIRenderer = nullptr;
IPhysicalWorld* g_pIPhysicalWorld = nullptr;
I3DEngine* g_pI3DEngine = nullptr;
bool g_bProfilerOn = false;
CryAnimVars* g_pCVariables = nullptr;

namespace aion_wasm {

class CrySkinFullHandle final : public ICrySkinHandle {
public:
  CrySkinFull m_posSkin;
  CrySkinFull m_nrmSkin;
  uint32_t m_numVertices = 0;
  uint32_t m_numBones = 0;
  std::vector<Vec3> m_tmpOutPos;
  std::vector<Vec3> m_tmpOutNrm;
  std::vector<Matrix44> m_boneMatsPos;
  std::vector<Matrix44> m_boneMatsNrm;

  bool IsValid() const override {
    return m_numVertices > 0 && !m_posSkin.empty();
  }
  uint32_t GetVertexCount() const override { return m_numVertices; }
  uint32_t GetBoneCount() const override { return m_numBones; }

  void SkinPositionsAndNormals(
    const float* boneMatrices4x4RowMajor,
    uint32_t boneCount,
    float* outPosXYZ,
    float* outNrmXYZ
  ) override {
    if (!IsValid() || !boneMatrices4x4RowMajor || boneCount == 0) return;

    const uint32_t copyBones = std::min(boneCount, m_numBones);
    m_boneMatsPos.resize(std::max(m_numBones, m_posSkin.numBones()));
    m_boneMatsNrm.resize(std::max(m_numBones, m_nrmSkin.numBones()));
    for (auto& m : m_boneMatsPos) m.SetIdentity();
    for (auto& m : m_boneMatsNrm) m.SetIdentity();

    for (uint32_t b = 0; b < copyBones; ++b) {
      const float* src = boneMatrices4x4RowMajor + b * 16;
      std::memcpy(&m_boneMatsPos[b], src, sizeof(float) * 16);
      m_boneMatsNrm[b] = m_boneMatsPos[b];
      // Zero translation row (row 3) so normal skinning rotates directions cleanly via CrySkinFull::skin
      m_boneMatsNrm[b][3][0] = 0.0f;
      m_boneMatsNrm[b][3][1] = 0.0f;
      m_boneMatsNrm[b][3][2] = 0.0f;
    }

    m_tmpOutPos.resize(m_numVertices);
    m_posSkin.skin(m_boneMatsPos.data(), m_tmpOutPos.data());
    for (uint32_t v = 0; v < m_numVertices; ++v) {
      outPosXYZ[v * 3 + 0] = m_tmpOutPos[v].x;
      outPosXYZ[v * 3 + 1] = m_tmpOutPos[v].y;
      outPosXYZ[v * 3 + 2] = m_tmpOutPos[v].z;
    }

    if (outNrmXYZ && !m_nrmSkin.empty()) {
      m_tmpOutNrm.resize(m_numVertices);
      m_nrmSkin.skin(m_boneMatsNrm.data(), m_tmpOutNrm.data());
      for (uint32_t v = 0; v < m_numVertices; ++v) {
        Vec3 n = m_tmpOutNrm[v];
        const float len = std::sqrt(n.x * n.x + n.y * n.y + n.z * n.z);
        if (len > 1e-6f) {
          const float inv = 1.0f / len;
          outNrmXYZ[v * 3 + 0] = n.x * inv;
          outNrmXYZ[v * 3 + 1] = n.y * inv;
          outNrmXYZ[v * 3 + 2] = n.z * inv;
        } else {
          outNrmXYZ[v * 3 + 0] = 0.0f;
          outNrmXYZ[v * 3 + 1] = 0.0f;
          outNrmXYZ[v * 3 + 2] = 1.0f;
        }
      }
    }
  }
};

ICrySkinHandle* BuildCrySkinFullFromLinks(
  const std::vector<RawVertexLinks>& perVertexLinks,
  const std::vector<float>& bindNormalsXYZ,
  const float* initPoseMatrices4x3,
  uint32_t numSkeletonBones
) {
  if (perVertexLinks.empty() || !initPoseMatrices4x3 || numSkeletonBones == 0) {
    return nullptr;
  }

  const uint32_t nVerts = static_cast<uint32_t>(perVertexLinks.size());
  std::vector<CryVertexBinding> posBindings(nVerts);
  std::vector<CryVertexBinding> nrmBindings(nVerts);
  std::vector<Vec3> dummyVerts(nVerts, Vec3(0.0f, 0.0f, 0.0f));

  unsigned totalPosLinks = 0;
  uint32_t maxBoneUsed = 0;

  for (uint32_t v = 0; v < nVerts; ++v) {
    const auto& srcLinks = perVertexLinks[v].links;
    if (srcLinks.empty()) {
      CryLink fallback;
      fallback.BoneID = 0;
      fallback.offset = Vec3(0.0f, 0.0f, 0.0f);
      fallback.Blending = 1.0f;
      posBindings[v].push_back(fallback);
    } else {
      for (const auto& rl : srcLinks) {
        CryLink cl;
        cl.BoneID = (rl.boneId >= 0 && static_cast<uint32_t>(rl.boneId) < numSkeletonBones) ? rl.boneId : 0;
        cl.offset = Vec3(rl.ox, rl.oy, rl.oz);
        cl.Blending = rl.weight;
        maxBoneUsed = std::max(maxBoneUsed, static_cast<uint32_t>(cl.BoneID));
        posBindings[v].push_back(cl);
      }
      posBindings[v].sortByBlendingDescending();
      posBindings[v].normalizeBlendWeights();
    }
    totalPosLinks += static_cast<unsigned>(posBindings[v].size());

    // Build local-bone normal offsets using inverse (transpose) of initial pose 3x3 basis (CryGeometryInfo::newNormalLinks pattern)
    const Vec3 bn(
      (v * 3 + 2 < bindNormalsXYZ.size()) ? bindNormalsXYZ[v * 3 + 0] : 0.0f,
      (v * 3 + 2 < bindNormalsXYZ.size()) ? bindNormalsXYZ[v * 3 + 1] : 0.0f,
      (v * 3 + 2 < bindNormalsXYZ.size()) ? bindNormalsXYZ[v * 3 + 2] : 1.0f
    );
    for (const auto& pl : posBindings[v]) {
      const float* m43 = initPoseMatrices4x3 + pl.BoneID * 12;
      // InitPos rows r0..r2 are bone's X, Y, Z axes in world space -> project bn onto r0, r1, r2
      CryLink nl;
      nl.BoneID = pl.BoneID;
      nl.Blending = pl.Blending;
      nl.offset.x = bn.x * m43[0] + bn.y * m43[1] + bn.z * m43[2];
      nl.offset.y = bn.x * m43[3] + bn.y * m43[4] + bn.z * m43[5];
      nl.offset.z = bn.x * m43[6] + bn.y * m43[7] + bn.z * m43[8];
      nrmBindings[v].push_back(nl);
    }
  }

  auto* handle = new CrySkinFullHandle();
  handle->m_numVertices = nVerts;
  handle->m_numBones = std::max(numSkeletonBones, maxBoneUsed + 1);

  {
    ICrySkinSource posSrc(posBindings.data(), totalPosLinks, dummyVerts.data(), nVerts, nullptr, 0, nullptr);
    CrySkinBuilder posBuilder(&posSrc);
    posBuilder.initSkinFull(&handle->m_posSkin);
  }
  {
    ICrySkinSource nrmSrc(nrmBindings.data(), totalPosLinks, dummyVerts.data(), nVerts, nullptr, 0, nullptr);
    CrySkinBuilder nrmBuilder(&nrmSrc);
    nrmBuilder.initSkinFull(&handle->m_nrmSkin);
  }

  return handle;
}

namespace {

static uint32_t BridgeReadU32(const uint8_t* p) {
  uint32_t v = 0;
  std::memcpy(&v, p, 4);
  return v;
}

static int32_t BridgeReadI32(const uint8_t* p) {
  int32_t v = 0;
  std::memcpy(&v, p, 4);
  return v;
}

static float BridgeReadF32(const uint8_t* p) {
  float v = 0.0f;
  std::memcpy(&v, p, 4);
  return v;
}

class CryPackedOrBoneControllerHandle final : public IControllerHandle {
public:
  _smart_ptr<IController> m_ctrl;
  bool m_isTimeSeconds = false;
  bool m_hasPos = true;
  bool m_hasRot = true;
  bool m_hasScale = false;

  uint32_t GetId() const override { return m_ctrl ? static_cast<uint32_t>(m_ctrl->GetID()) : 0u; }
  float GetTimeStart() const override { return m_ctrl ? m_ctrl->GetTimeStart() : 0.0f; }
  float GetTimeEnd() const override { return m_ctrl ? m_ctrl->GetTimeEnd() : 0.0f; }
  bool IsTimeInSeconds() const override { return m_isTimeSeconds; }

  void Sample(float timeSecOrTick, EvaluatedControllerSample& outSample) override {
    outSample = EvaluatedControllerSample{};
    if (!m_ctrl) return;
    outSample.timeIsSeconds = m_isTimeSeconds;
    outSample.hasPos = m_hasPos;
    outSample.hasRot = m_hasRot;
    outSample.hasScale = m_hasScale;
    outSample.isLooping = m_ctrl->IsLooping();
    CryQuat q(1.0f, 0.0f, 0.0f, 0.0f);
    Vec3 p(0.0f, 0.0f, 0.0f);
    m_ctrl->GetValue(timeSecOrTick, q, p);
    outSample.pos[0] = p.x;
    outSample.pos[1] = p.y;
    outSample.pos[2] = p.z;
    outSample.q_xyzw[0] = q.v.x;
    outSample.q_xyzw[1] = q.v.y;
    outSample.q_xyzw[2] = q.v.z;
    outSample.q_xyzw[3] = q.w;
    if (m_hasScale) {
      const Vec3 sc = m_ctrl->GetScale(timeSecOrTick);
      outSample.scale[0] = sc.x;
      outSample.scale[1] = sc.y;
      outSample.scale[2] = sc.z;
    }
  }
};

class CryBezier3ControllerHandle final : public IControllerHandle {
public:
  uint32_t m_id = 0;
  float m_secsPerTick = 1.0f / 4800.0f;
  float m_scale = 0.01f;
  bool m_loop = false;
  struct Key {
    float tSec;
    float v[3];
    float tin[3];
    float tout[3];
  };
  std::vector<Key> m_keys;

  uint32_t GetId() const override { return m_id; }
  float GetTimeStart() const override { return m_keys.empty() ? 0.0f : m_keys.front().tSec; }
  float GetTimeEnd() const override { return m_keys.empty() ? 0.0f : m_keys.back().tSec; }
  bool IsTimeInSeconds() const override { return true; }

  void Sample(float tSec, EvaluatedControllerSample& outSample) override {
    outSample = EvaluatedControllerSample{};
    outSample.timeIsSeconds = true;
    outSample.hasPos = true;
    outSample.isLooping = m_loop;
    if (m_keys.empty()) return;
    if (m_keys.size() == 1 || tSec <= m_keys.front().tSec) {
      std::memcpy(outSample.pos, m_keys.front().v, 12);
      return;
    }
    if (tSec >= m_keys.back().tSec) {
      std::memcpy(outSample.pos, m_keys.back().v, 12);
      return;
    }
    size_t lo = 0, hi = m_keys.size() - 1;
    while (lo + 1 < hi) {
      const size_t mid = (lo + hi) >> 1;
      if (m_keys[mid].tSec <= tSec) lo = mid;
      else hi = mid;
    }
    const Key& k0 = m_keys[lo];
    const Key& k1 = m_keys[lo + 1];
    const float dt = std::max(1e-6f, k1.tSec - k0.tSec);
    const float u = std::max(0.0f, std::min(1.0f, (tSec - k0.tSec) / dt));
    const float u2 = u * u, u3 = u2 * u;
    const float h00 = 2.0f * u3 - 3.0f * u2 + 1.0f;
    const float h10 = u3 - 2.0f * u2 + u;
    const float h01 = -2.0f * u3 + 3.0f * u2;
    const float h11 = u3 - u2;
    for (int c = 0; c < 3; ++c) {
      outSample.pos[c] = h00 * k0.v[c] + h10 * k0.tout[c] + h01 * k1.v[c] + h11 * k1.tin[c];
    }
  }
};

} // namespace

IControllerHandle* BuildController0826Handle(
  const uint8_t* chunkData,
  uint32_t chunkSize,
  float secsPerTick,
  float scale
) {
  if (!chunkData || chunkSize < sizeof(CONTROLLER_CHUNK_DESC_0826)) return nullptr;
  const auto* desc = reinterpret_cast<const CONTROLLER_CHUNK_DESC_0826*>(chunkData);
  if (desc->chdr.ChunkType != ChunkType_Controller || desc->chdr.ChunkVersion != CONTROLLER_CHUNK_DESC_0826::VERSION) {
    return nullptr;
  }

  switch (desc->type) {
    case CTRL_BSPLINE_1O:
    case CTRL_BSPLINE_2O:
    case CTRL_BSPLINE_1C:
    case CTRL_BSPLINE_2C: {
      auto* ctrl = new CControllerPackedBSpline();
      ctrl->AddRef();
      if (!ctrl->Load(desc, static_cast<int>(chunkSize), scale)) {
        ctrl->Release();
        return nullptr;
      }
      auto* h = new CryPackedOrBoneControllerHandle();
      h->m_ctrl = ctrl;
      ctrl->Release();
      h->m_isTimeSeconds = false;
      h->m_hasPos = true;
      h->m_hasRot = true;
      return h;
    }
    case CTRL_CRYBONE: {
      const uint32_t needed = sizeof(CONTROLLER_CHUNK_DESC_0826) + static_cast<uint32_t>(std::max(0, desc->nKeys)) * sizeof(CryBoneKey);
      if (chunkSize < needed) return nullptr;
      auto* ctrl = new CControllerCryBone();
      ctrl->AddRef();
      if (!ctrl->Load(desc, scale)) {
        ctrl->Release();
        return nullptr;
      }
      auto* h = new CryPackedOrBoneControllerHandle();
      h->m_ctrl = ctrl;
      ctrl->Release();
      h->m_isTimeSeconds = false;
      h->m_hasPos = true;
      h->m_hasRot = true;
      return h;
    }
    case CTRL_TCB3: {
      const uint32_t needed = sizeof(CONTROLLER_CHUNK_DESC_0826) + static_cast<uint32_t>(std::max(0, desc->nKeys)) * sizeof(CryTCB3Key);
      if (desc->nKeys <= 0 || chunkSize < needed) return nullptr;
      auto* ctrl = new CControllerTCBVec3();
      ctrl->AddRef();
      if (!ctrl->Load(desc, secsPerTick > 0.0f ? secsPerTick : (1.0f / 4800.0f))) {
        ctrl->Release();
        return nullptr;
      }
      auto* h = new CryPackedOrBoneControllerHandle();
      h->m_ctrl = ctrl;
      ctrl->Release();
      h->m_isTimeSeconds = true;
      h->m_hasPos = true;
      h->m_hasRot = false;
      h->m_hasScale = true;
      return h;
    }
    case CTRL_TCBQ: {
      const uint32_t needed = sizeof(CONTROLLER_CHUNK_DESC_0826) + static_cast<uint32_t>(std::max(0, desc->nKeys)) * sizeof(CryTCBQKey);
      if (desc->nKeys <= 0 || chunkSize < needed) return nullptr;
      auto* ctrl = new CControllerTCBQuat();
      ctrl->AddRef();
      if (!ctrl->Load(desc, secsPerTick > 0.0f ? secsPerTick : (1.0f / 4800.0f))) {
        ctrl->Release();
        return nullptr;
      }
      auto* h = new CryPackedOrBoneControllerHandle();
      h->m_ctrl = ctrl;
      ctrl->Release();
      h->m_isTimeSeconds = true;
      h->m_hasPos = false;
      h->m_hasRot = true;
      return h;
    }
    case CTRL_BEZIER3: {
      if (desc->nKeys <= 0) return nullptr;
      const uint32_t payBytes = chunkSize - static_cast<uint32_t>(sizeof(CONTROLLER_CHUNK_DESC_0826));
      const uint32_t safeKeys = std::min(static_cast<uint32_t>(desc->nKeys), payBytes / 40u);
      if (safeKeys == 0) return nullptr;
      auto* h = new CryBezier3ControllerHandle();
      h->m_id = desc->nControllerId;
      h->m_secsPerTick = secsPerTick > 0.0f ? secsPerTick : (1.0f / 4800.0f);
      h->m_scale = (scale > 0.0f) ? scale : 0.01f;
      h->m_loop = (desc->nFlags & (CTRL_ORT_CYCLE | CTRL_ORT_LOOP)) != 0;
      h->m_keys.resize(safeKeys);
      const uint8_t* kp = chunkData + sizeof(CONTROLLER_CHUNK_DESC_0826);
      for (uint32_t k = 0; k < safeKeys; ++k, kp += 40) {
        h->m_keys[k].tSec = static_cast<float>(BridgeReadI32(kp + 0)) * h->m_secsPerTick;
        for (int c = 0; c < 3; ++c) {
          h->m_keys[k].v[c] = BridgeReadF32(kp + 4 + c * 4) * h->m_scale;
          h->m_keys[k].tin[c] = BridgeReadF32(kp + 16 + c * 4) * h->m_scale;
          h->m_keys[k].tout[c] = BridgeReadF32(kp + 28 + c * 4) * h->m_scale;
        }
      }
      return h;
    }
    default:
      return nullptr;
  }
}

IControllerHandle* BuildController0827Handle(
  const uint8_t* chunkData,
  uint32_t chunkSize,
  float scale
) {
  if (!chunkData || chunkSize < sizeof(CONTROLLER_CHUNK_DESC_0827)) return nullptr;
  const uint8_t* ptr = chunkData;
  uint32_t avail = chunkSize;
  if (avail >= 24 && BridgeReadU32(ptr) == 0xcccc000du && BridgeReadU32(ptr + 4) == 0x0827u) {
    ptr += 16;
    avail -= 16;
  }
  const auto* desc = reinterpret_cast<const CONTROLLER_CHUNK_DESC_0827*>(ptr);
  auto* ctrl = new CControllerCryBone();
  ctrl->AddRef();
  if (!ctrl->Load(desc, avail, scale)) {
    ctrl->Release();
    return nullptr;
  }
  auto* h = new CryPackedOrBoneControllerHandle();
  h->m_ctrl = ctrl;
  ctrl->Release();
  h->m_isTimeSeconds = false;
  h->m_hasPos = true;
  h->m_hasRot = true;
  return h;
}

class CrySkinMorphHandle final : public ICrySkinMorphHandle {
public:
  CrySkinMorph m_morphSkin;
  std::vector<Matrix44> m_boneMats;
  std::vector<Vec3d> m_tmpDest;
  uint32_t m_numVerts = 0;
  uint32_t m_numBones = 0;

  bool IsValid() const override { return m_numVerts > 0 && !m_morphSkin.empty(); }

  void ApplyMorph(const float* boneMatrices4x4RowMajor, uint32_t boneCount, float weight, float* inOutPosXYZ) override {
    if (!IsValid() || !boneMatrices4x4RowMajor || !inOutPosXYZ || boneCount == 0 || std::fabs(weight) < 1e-5f) return;
    const uint32_t copyBones = std::min(boneCount, m_numBones);
    m_boneMats.resize(std::max(m_numBones, m_morphSkin.numBones()));
    for (auto& m : m_boneMats) m.SetIdentity();
    for (uint32_t b = 0; b < copyBones; ++b) {
      std::memcpy(&m_boneMats[b], boneMatrices4x4RowMajor + b * 16, sizeof(float) * 16);
    }
    m_tmpDest.resize(m_numVerts);
    for (uint32_t v = 0; v < m_numVerts; ++v) {
      m_tmpDest[v] = Vec3d(inOutPosXYZ[v * 3 + 0], inOutPosXYZ[v * 3 + 1], inOutPosXYZ[v * 3 + 2]);
    }
    m_morphSkin.skin(m_boneMats.data(), weight, m_tmpDest.data());
    for (uint32_t v = 0; v < m_numVerts; ++v) {
      inOutPosXYZ[v * 3 + 0] = m_tmpDest[v].x;
      inOutPosXYZ[v * 3 + 1] = m_tmpDest[v].y;
      inOutPosXYZ[v * 3 + 2] = m_tmpDest[v].z;
    }
  }
};

ICrySkinMorphHandle* BuildCrySkinMorphFromLinks(
  const std::vector<RawVertexLinks>& perVertexLinks,
  const std::vector<RawMorphVertex>& morphVertices,
  const float* initPoseMatrices4x3,
  uint32_t numSkeletonBones
) {
  if (perVertexLinks.empty() || morphVertices.empty() || !initPoseMatrices4x3 || numSkeletonBones == 0) {
    return nullptr;
  }
  const uint32_t nVerts = static_cast<uint32_t>(perVertexLinks.size());
  std::vector<CryVertexBinding> posBindings(nVerts);
  std::vector<Vec3> bindVerts(nVerts, Vec3(0.0f, 0.0f, 0.0f));
  unsigned totalLinks = 0;

  for (uint32_t v = 0; v < nVerts; ++v) {
    const auto& src = perVertexLinks[v].links;
    if (src.empty()) {
      CryLink cl;
      cl.BoneID = 0;
      cl.offset = Vec3(0, 0, 0);
      cl.Blending = 1.0f;
      posBindings[v].push_back(cl);
    } else {
      Vec3 accum(0.0f, 0.0f, 0.0f);
      for (const auto& rl : src) {
        CryLink cl;
        cl.BoneID = (rl.boneId >= 0 && static_cast<uint32_t>(rl.boneId) < numSkeletonBones) ? rl.boneId : 0;
        cl.offset = Vec3(rl.ox, rl.oy, rl.oz);
        cl.Blending = rl.weight;
        posBindings[v].push_back(cl);
        const float* m = initPoseMatrices4x3 + cl.BoneID * 12;
        accum.x += (rl.ox * m[0] + rl.oy * m[3] + rl.oz * m[6] + m[9]) * rl.weight;
        accum.y += (rl.ox * m[1] + rl.oy * m[4] + rl.oz * m[7] + m[10]) * rl.weight;
        accum.z += (rl.ox * m[2] + rl.oy * m[5] + rl.oz * m[8] + m[11]) * rl.weight;
      }
      bindVerts[v] = accum;
    }
    totalLinks += static_cast<unsigned>(posBindings[v].size());
  }

  std::vector<Matrix44> invDef(numSkeletonBones);
  for (uint32_t b = 0; b < numSkeletonBones; ++b) {
    const float* m = initPoseMatrices4x3 + b * 12;
    Matrix44& dst = invDef[b];
    dst.SetIdentity();
    dst[0][0] = m[0]; dst[1][0] = m[1]; dst[2][0] = m[2];
    dst[0][1] = m[3]; dst[1][1] = m[4]; dst[2][1] = m[5];
    dst[0][2] = m[6]; dst[1][2] = m[7]; dst[2][2] = m[8];
    const float tx = m[9], ty = m[10], tz = m[11];
    dst[3][0] = -(tx * dst[0][0] + ty * dst[1][0] + tz * dst[2][0]);
    dst[3][1] = -(tx * dst[0][1] + ty * dst[1][1] + tz * dst[2][1]);
    dst[3][2] = -(tx * dst[0][2] + ty * dst[1][2] + tz * dst[2][2]);
  }

  std::vector<SMeshMorphTargetVertex> targets;
  targets.reserve(morphVertices.size());
  for (const auto& mv : morphVertices) {
    if (mv.vertexId >= nVerts) continue;
    SMeshMorphTargetVertex t{};
    t.nVertexId = mv.vertexId;
    t.ptVertex = Vec3(mv.targetPos[0], mv.targetPos[1], mv.targetPos[2]);
    targets.push_back(t);
  }
  if (targets.empty()) return nullptr;

  auto* handle = new CrySkinMorphHandle();
  handle->m_numVerts = nVerts;
  handle->m_numBones = numSkeletonBones;
  ICrySkinSource src(posBindings.data(), totalLinks, bindVerts.data(), nVerts, nullptr, 0, nullptr);
  CrySkinMorphBuilder builder(&src, invDef.data(), numSkeletonBones);
  builder.initSkinMorph(targets.data(), static_cast<unsigned>(targets.size()), &handle->m_morphSkin);
  if (!handle->IsValid()) {
    delete handle;
    return nullptr;
  }
  return handle;
}

} // namespace aion_wasm
