// engine-wasm/src/CryAnimationBridge.cpp
// Compiled inside cryanimation_wasm using genuine CryAnimation headers & CrySkinFull/CrySkinBuilder.

#include "stdafx.h"
#include "CrySkinFull.h"
#include "CrySkinBuilder.h"
#include "CryVertexBinding.h"
#include "CryAnimationBridge.h"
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

} // namespace aion_wasm
