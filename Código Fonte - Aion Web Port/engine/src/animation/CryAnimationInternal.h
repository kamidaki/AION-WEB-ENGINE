// engine/src/animation/CryAnimationInternal.h
// Internal math, chunk directory, link remap, and sampling helpers shared across animation translation units.
#pragma once

#include "CryAnimationAion.h"
#include <cstdint>
#include <string>
#include <vector>

namespace aion_wasm {
namespace anim_detail {

struct ChunkEntry {
  uint32_t type = 0;
  uint32_t version = 0;
  uint32_t pos = 0;
  int32_t id = 0;
  uint32_t endPos = 0;
};

uint32_t ReadU32(const uint8_t* p);
int32_t ReadI32(const uint8_t* p);
float ReadF32(const uint8_t* p);
std::string LowerAscii(std::string s);
std::string NormalizeSlashPath(std::string s);
void MulMat43(const float* A, const float* B, float* out);
void InvertRigid43(const float* M, float* outInv);
void InvertAffine43(const float M[12], float outInv[12]);
void Mat43ToQuatPos(const float M[12], float outPos[3], float outQ[4]);
void QuatPosToMat43(const float q[4], const float pos[3], float out[12]);
void SlerpQuat(const float qa[4], const float qb[4], float alpha, float outQ[4]);
void SampleTrack0829(const CafControllerTrack& track, float targetTick, float outPos[3], float outQ[4]);
bool SampleClipBone(
  const LoadedCafAnimation& clip,
  const SkeletonBoneDesc& bone,
  float timeSec,
  bool loop,
  float outPos[3],
  float outQ[4]
);
bool IsUpperBodyBoneName(const std::string& lowerName);
const char* MapBoneSocketAlias(const std::string& lowerReq);
void ConvertCry43ToWeb44ColMajor(const float m[12], float scale, float rootOffsetY, float out[16]);
void ConvertCry43ToWeb3x4RowMajor(const float m[12], float scale, float rootOffsetY, float out[12]);
bool ParseChunkDirectory(const uint8_t* data, size_t len, uint32_t& outVersion, std::vector<ChunkEntry>& out);
void RemapSlotLinksToSkeleton(
  const std::vector<SkeletonBoneDesc>& skelBones,
  const uint8_t* data,
  const std::vector<ChunkEntry>& chunks,
  std::vector<RawVertexLinks>& perVertLinks,
  const char* debugName
);
void PackVertexJointsWeights(
  const std::vector<RawCryLink>& links,
  uint8_t outJoints[4],
  uint8_t outWeights[4]
);

} // namespace anim_detail
} // namespace aion_wasm
