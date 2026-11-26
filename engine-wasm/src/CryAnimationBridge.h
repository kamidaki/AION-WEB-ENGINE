// engine-wasm/src/CryAnimationBridge.h
// Clean C++ boundary to authentic CryAnimation (CrySkinFull + CrySkinBuilder + CryVertexBinding)
// compiled inside the isolated cryanimation_wasm static library.
#pragma once

#include <cstdint>
#include <vector>

namespace aion_wasm {

struct RawCryLink {
  int boneId;
  float ox;
  float oy;
  float oz;
  float weight;
};

struct RawVertexLinks {
  std::vector<RawCryLink> links;
};

class ICrySkinHandle {
public:
  virtual ~ICrySkinHandle() = default;
  virtual bool IsValid() const = 0;
  virtual uint32_t GetVertexCount() const = 0;
  virtual uint32_t GetBoneCount() const = 0;
  virtual void SkinPositionsAndNormals(
    const float* boneMatrices4x4RowMajor,
    uint32_t boneCount,
    float* outPosXYZ,
    float* outNrmXYZ
  ) = 0;
};

ICrySkinHandle* BuildCrySkinFullFromLinks(
  const std::vector<RawVertexLinks>& perVertexLinks,
  const std::vector<float>& bindNormalsXYZ, // size = 3 * numVertices
  const float* initPoseMatrices4x3,        // size = 12 * numSkeletonBones
  uint32_t numSkeletonBones
);

} // namespace aion_wasm
