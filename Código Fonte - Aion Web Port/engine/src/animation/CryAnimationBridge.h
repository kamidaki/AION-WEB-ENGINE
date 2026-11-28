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

struct EvaluatedControllerSample {
  float pos[3] = {0.0f, 0.0f, 0.0f};
  float q_xyzw[4] = {0.0f, 0.0f, 0.0f, 1.0f};
  float scale[3] = {1.0f, 1.0f, 1.0f};
  bool hasPos = false;
  bool hasRot = false;
  bool hasScale = false;
  bool isLooping = false;
  bool timeIsSeconds = false;
};

class IControllerHandle {
public:
  virtual ~IControllerHandle() = default;
  virtual uint32_t GetId() const = 0;
  virtual float GetTimeStart() const = 0;
  virtual float GetTimeEnd() const = 0;
  virtual bool IsTimeInSeconds() const = 0;
  virtual void Sample(float timeSecOrTick, EvaluatedControllerSample& outSample) = 0;
};

IControllerHandle* BuildController0826Handle(
  const uint8_t* chunkData,
  uint32_t chunkSize,
  float secsPerTick,
  float scale
);

IControllerHandle* BuildController0827Handle(
  const uint8_t* chunkData,
  uint32_t chunkSize,
  float scale
);

struct RawMorphVertex {
  uint32_t vertexId = 0;
  float targetPos[3] = {0.0f, 0.0f, 0.0f};
};

class ICrySkinMorphHandle {
public:
  virtual ~ICrySkinMorphHandle() = default;
  virtual bool IsValid() const = 0;
  virtual void ApplyMorph(
    const float* boneMatrices4x4RowMajor,
    uint32_t boneCount,
    float weight,
    float* inOutPosXYZ
  ) = 0;
};

ICrySkinMorphHandle* BuildCrySkinMorphFromLinks(
  const std::vector<RawVertexLinks>& perVertexLinks,
  const std::vector<RawMorphVertex>& morphVertices,
  const float* initPoseMatrices4x3,
  uint32_t numSkeletonBones
);

} // namespace aion_wasm
