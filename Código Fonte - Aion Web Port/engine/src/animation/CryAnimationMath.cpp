// engine/src/animation/CryAnimationMath.cpp
// Skeleton/quaternion math, CGF/CHR/CAF chunk directory parsing, link remapping, and multi-entity instance pool.
#include "CryAnimationInternal.h"
#include "WebSystemPal.h"
#include <algorithm>
#include <cctype>
#include <cmath>
#include <cstring>

namespace aion_wasm {
namespace anim_detail {

uint32_t ReadU32(const uint8_t* p) {
  uint32_t v = 0;
  std::memcpy(&v, p, 4);
  return v;
}

int32_t ReadI32(const uint8_t* p) {
  int32_t v = 0;
  std::memcpy(&v, p, 4);
  return v;
}

float ReadF32(const uint8_t* p) {
  float v = 0.0f;
  std::memcpy(&v, p, 4);
  return v;
}

std::string LowerAscii(std::string s) {
  for (auto& c : s) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
  return s;
}

std::string NormalizeSlashPath(std::string s) {
  for (auto& c : s) {
    if (c == '\\') c = '/';
    c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
  }
  while (!s.empty() && s.front() == '/') s.erase(s.begin());
  return s;
}

// Multiply 4x3 row-vector matrices: out = A * B (v' = (v * A) * B)
void MulMat43(const float* A, const float* B, float* out) {
  for (int i = 0; i < 3; ++i) {
    for (int j = 0; j < 3; ++j) {
      out[i * 3 + j] =
        A[i * 3 + 0] * B[0 * 3 + j] +
        A[i * 3 + 1] * B[1 * 3 + j] +
        A[i * 3 + 2] * B[2 * 3 + j];
    }
  }
  for (int j = 0; j < 3; ++j) {
    out[9 + j] =
      A[9 + 0] * B[0 * 3 + j] +
      A[9 + 1] * B[1 * 3 + j] +
      A[9 + 2] * B[2 * 3 + j] +
      B[9 + j];
  }
}

// Orthonormal inverse of rigid 4x3 row-vector matrix: M_inv = R^T, t_inv = -t * R^T
void InvertRigid43(const float* M, float* outInv) {
  outInv[0] = M[0]; outInv[1] = M[3]; outInv[2] = M[6];
  outInv[3] = M[1]; outInv[4] = M[4]; outInv[5] = M[7];
  outInv[6] = M[2]; outInv[7] = M[5]; outInv[8] = M[8];
  const float tx = M[9], ty = M[10], tz = M[11];
  outInv[9]  = -(tx * outInv[0] + ty * outInv[3] + tz * outInv[6]);
  outInv[10] = -(tx * outInv[1] + ty * outInv[4] + tz * outInv[7]);
  outInv[11] = -(tx * outInv[2] + ty * outInv[5] + tz * outInv[8]);
}

void InvertAffine43(const float M[12], float outInv[12]) {
  const float a00 = M[0], a01 = M[1], a02 = M[2];
  const float a10 = M[3], a11 = M[4], a12 = M[5];
  const float a20 = M[6], a21 = M[7], a22 = M[8];
  const float c00 = a11 * a22 - a12 * a21;
  const float c01 = a12 * a20 - a10 * a22;
  const float c02 = a10 * a21 - a11 * a20;
  const float det = a00 * c00 + a01 * c01 + a02 * c02;
  if (std::fabs(det) < 1e-10f) {
    InvertRigid43(M, outInv);
    return;
  }
  const float invDet = 1.0f / det;
  outInv[0] = c00 * invDet;
  outInv[1] = (a02 * a21 - a01 * a22) * invDet;
  outInv[2] = (a01 * a12 - a02 * a11) * invDet;
  outInv[3] = c01 * invDet;
  outInv[4] = (a00 * a22 - a02 * a20) * invDet;
  outInv[5] = (a02 * a10 - a00 * a12) * invDet;
  outInv[6] = c02 * invDet;
  outInv[7] = (a01 * a20 - a00 * a21) * invDet;
  outInv[8] = (a00 * a11 - a01 * a10) * invDet;
  const float tx = M[9], ty = M[10], tz = M[11];
  outInv[9]  = -(tx * outInv[0] + ty * outInv[3] + tz * outInv[6]);
  outInv[10] = -(tx * outInv[1] + ty * outInv[4] + tz * outInv[7]);
  outInv[11] = -(tx * outInv[2] + ty * outInv[5] + tz * outInv[8]);
}

// Extract (pos[3], q_xyzw[4]) from a rigid 4x3 row-vector transform matrix
void Mat43ToQuatPos(const float M[12], float outPos[3], float outQ[4]) {
  outPos[0] = M[9];
  outPos[1] = M[10];
  outPos[2] = M[11];
  // Remember in row-vector convention: p * R where row r = basis axis; R^T corresponds to column-vector matrix
  const float m00 = M[0], m01 = M[3], m02 = M[6];
  const float m10 = M[1], m11 = M[4], m12 = M[7];
  const float m20 = M[2], m21 = M[5], m22 = M[8];
  // Note: QuatPosToMat43 below sets out[0..2] = (1-2(yy+zz), 2(xy-wz), 2(xz+wy)) which is column-vector rotation!
  // Recover quaternion matching QuatPosToMat43 (notice off-diagonal sign matches M[1]=2(xy-wz), M[3]=2(xy+wz)):
  const float tr = M[0] + M[4] + M[8];
  if (tr > 0.0f) {
    const float s = std::sqrt(tr + 1.0f) * 2.0f;
    outQ[3] = 0.25f * s;
    outQ[0] = (M[7] - M[5]) / s;
    outQ[1] = (M[2] - M[6]) / s;
    outQ[2] = (M[3] - M[1]) / s;
  } else if (M[0] > M[4] && M[0] > M[8]) {
    const float s = std::sqrt(1.0f + M[0] - M[4] - M[8]) * 2.0f;
    outQ[3] = (M[7] - M[5]) / s;
    outQ[0] = 0.25f * s;
    outQ[1] = (M[1] + M[3]) / s;
    outQ[2] = (M[2] + M[6]) / s;
  } else if (M[4] > M[8]) {
    const float s = std::sqrt(1.0f + M[4] - M[0] - M[8]) * 2.0f;
    outQ[3] = (M[2] - M[6]) / s;
    outQ[0] = (M[1] + M[3]) / s;
    outQ[1] = 0.25f * s;
    outQ[2] = (M[5] + M[7]) / s;
  } else {
    const float s = std::sqrt(1.0f + M[8] - M[0] - M[4]) * 2.0f;
    outQ[3] = (M[3] - M[1]) / s;
    outQ[0] = (M[2] + M[6]) / s;
    outQ[1] = (M[5] + M[7]) / s;
    outQ[2] = 0.25f * s;
  }
  const float n2 = outQ[0]*outQ[0] + outQ[1]*outQ[1] + outQ[2]*outQ[2] + outQ[3]*outQ[3];
  if (n2 > 1e-8f) {
    const float inv = 1.0f / std::sqrt(n2);
    for (int i = 0; i < 4; ++i) outQ[i] *= inv;
  } else {
    outQ[0] = outQ[1] = outQ[2] = 0.0f; outQ[3] = 1.0f;
  }
  (void)m00; (void)m01; (void)m02; (void)m10; (void)m11; (void)m12; (void)m20; (void)m21; (void)m22;
}

void QuatPosToMat43(const float q[4], const float pos[3], float out[12]) {
  float x = q[0], y = q[1], z = q[2], w = q[3];
  const float n2 = x * x + y * y + z * z + w * w;
  if (n2 > 1e-8f) {
    const float inv = 1.0f / std::sqrt(n2);
    x *= inv; y *= inv; z *= inv; w *= inv;
  } else {
    x = y = z = 0.0f; w = 1.0f;
  }
  const float xx = x * x, yy = y * y, zz = z * z;
  const float xy = x * y, xz = x * z, yz = y * z;
  const float wx = w * x, wy = w * y, wz = w * z;

  out[0] = 1.0f - 2.0f * (yy + zz);
  out[1] = 2.0f * (xy - wz);
  out[2] = 2.0f * (xz + wy);

  out[3] = 2.0f * (xy + wz);
  out[4] = 1.0f - 2.0f * (xx + zz);
  out[5] = 2.0f * (yz - wx);

  out[6] = 2.0f * (xz - wy);
  out[7] = 2.0f * (yz + wx);
  out[8] = 1.0f - 2.0f * (xx + yy);

  out[9]  = pos[0];
  out[10] = pos[1];
  out[11] = pos[2];
}

void SlerpQuat(const float qa[4], const float qb[4], float alpha, float outQ[4]) {
  float q1[4] = { qb[0], qb[1], qb[2], qb[3] };
  float dot = qa[0]*q1[0] + qa[1]*q1[1] + qa[2]*q1[2] + qa[3]*q1[3];
  if (dot < 0.0f) {
    dot = -dot;
    for (int c = 0; c < 4; ++c) q1[c] = -q1[c];
  }
  float s0 = 1.0f - alpha, s1 = alpha;
  if (dot < 0.9995f) {
    const float theta = std::acos(std::min(1.0f, dot));
    const float sinTheta = std::sin(theta);
    if (sinTheta > 1e-5f) {
      s0 = std::sin((1.0f - alpha) * theta) / sinTheta;
      s1 = std::sin(alpha * theta) / sinTheta;
    }
  }
  float n2 = 0.0f;
  for (int c = 0; c < 4; ++c) {
    outQ[c] = s0 * qa[c] + s1 * q1[c];
    n2 += outQ[c] * outQ[c];
  }
  if (n2 > 1e-8f) {
    const float inv = 1.0f / std::sqrt(n2);
    for (int c = 0; c < 4; ++c) outQ[c] *= inv;
  } else {
    outQ[0] = outQ[1] = outQ[2] = 0.0f; outQ[3] = 1.0f;
  }
}

void SampleTrack0829(const CafControllerTrack& track, float targetTick, float outPos[3], float outQ[4]) {
  const auto& keys = track.keys;
  if (keys.empty()) {
    outPos[0] = outPos[1] = outPos[2] = 0.0f;
    outQ[0] = outQ[1] = outQ[2] = 0.0f; outQ[3] = 1.0f;
    return;
  }
  if (keys.size() == 1 || targetTick <= static_cast<float>(keys.front().timeTicks)) {
    std::memcpy(outPos, keys.front().pos, 12);
    std::memcpy(outQ, keys.front().q_xyzw, 16);
    return;
  }
  if (targetTick >= static_cast<float>(keys.back().timeTicks)) {
    std::memcpy(outPos, keys.back().pos, 12);
    std::memcpy(outQ, keys.back().q_xyzw, 16);
    return;
  }

  size_t lo = 0, hi = keys.size() - 1;
  while (lo + 1 < hi) {
    const size_t mid = (lo + hi) >> 1;
    if (static_cast<float>(keys[mid].timeTicks) <= targetTick) lo = mid;
    else hi = mid;
  }

  const auto& k0 = keys[lo];
  const auto& k1 = keys[lo + 1];
  const float span = static_cast<float>(k1.timeTicks - k0.timeTicks);
  const float alpha = (span > 1e-5f) ? std::max(0.0f, std::min(1.0f, (targetTick - static_cast<float>(k0.timeTicks)) / span)) : 0.0f;

  for (int c = 0; c < 3; ++c) {
    outPos[c] = k0.pos[c] + (k1.pos[c] - k0.pos[c]) * alpha;
  }
  SlerpQuat(k0.q_xyzw, k1.q_xyzw, alpha, outQ);
}

bool SampleClipBone(
  const LoadedCafAnimation& clip,
  const SkeletonBoneDesc& bone,
  float timeSec,
  bool loop,
  float outPos[3],
  float outQ[4]
) {
  float wrappedSec = std::max(0.0f, timeSec);
  if (clip.durationSec > 1e-4f) {
    wrappedSec = loop ? std::fmod(wrappedSec, clip.durationSec) : std::min(wrappedSec, clip.durationSec);
  }
  const float targetTick = static_cast<float>(clip.startFrame * clip.ticksPerFrame) + (wrappedSec / clip.secsPerTick);

  auto it0829 = clip.tracks0829.find(bone.controllerId);
  if (it0829 != clip.tracks0829.end() && !it0829->second.keys.empty()) {
    SampleTrack0829(it0829->second, targetTick, outPos, outQ);
    return true;
  }
  auto itCtrl = clip.controllersById.find(bone.controllerId);
  if (itCtrl != clip.controllersById.end() && itCtrl->second) {
    EvaluatedControllerSample smp;
    const float tArg = itCtrl->second->IsTimeInSeconds() ? wrappedSec : targetTick;
    itCtrl->second->Sample(tArg, smp);
    if (smp.hasPos) std::memcpy(outPos, smp.pos, 12);
    else {
      outPos[0] = bone.relBind43[9]; outPos[1] = bone.relBind43[10]; outPos[2] = bone.relBind43[11];
    }
    if (smp.hasRot) std::memcpy(outQ, smp.q_xyzw, 16);
    else {
      float dummyPos[3];
      Mat43ToQuatPos(bone.relBind43, dummyPos, outQ);
    }
    return true;
  }
  return false;
}

bool IsUpperBodyBoneName(const std::string& lowerName) {
  static const char* kUpperTokens[] = {
    "spine", "neck", "head", "clavicle", "upperarm", "forearm", "hand",
    "finger", "weapon", "shield", "wing", "back_bone", "rback", "lback",
    "bust", "mouth", "ear", "eye", "sup", "cl_bone"
  };
  for (const char* tok : kUpperTokens) {
    if (lowerName.find(tok) != std::string::npos) return true;
  }
  return false;
}

const char* MapBoneSocketAlias(const std::string& lowerReq) {
  if (lowerReq == "weapon_r" || lowerReq == "main_hand" || lowerReq == "right_hand") return "rhand_bone";
  if (lowerReq == "weapon_l" || lowerReq == "off_hand" || lowerReq == "left_hand") return "lhand_bone";
  if (lowerReq == "shield") return "shield_bone";
  if (lowerReq == "wing") return "wing_bone";
  if (lowerReq == "back_weapon_r" || lowerReq == "sheath_back_r") return "rback_bone";
  if (lowerReq == "back_weapon_l" || lowerReq == "sheath_back_l") return "lback_bone";
  if (lowerReq == "back_weapon" || lowerReq == "sheath_back") return "back_bone";
  if (lowerReq == "hip_r" || lowerReq == "sheath_hip_r") return "rhip_bone";
  if (lowerReq == "hip_l" || lowerReq == "sheath_hip_l") return "lhip_bone";
  return nullptr;
}

// Convert Cry Z-up 4x3 row-vector matrix + uniform scale into column-major 4x4 Web Y-up matrix
void ConvertCry43ToWeb44ColMajor(const float m[12], float scale, float rootOffsetY, float out[16]) {
  // col0 (x_w)
  out[0]  = m[0];
  out[1]  = m[2];
  out[2]  = -m[1];
  out[3]  = 0.0f;
  // col1 (y_w)
  out[4]  = m[6];
  out[5]  = m[8];
  out[6]  = -m[7];
  out[7]  = 0.0f;
  // col2 (z_w)
  out[8]  = -m[3];
  out[9]  = -m[5];
  out[10] = m[4];
  out[11] = 0.0f;
  // col3 (translation)
  out[12] = m[9] * scale;
  out[13] = m[11] * scale + rootOffsetY;
  out[14] = -m[10] * scale;
  out[15] = 1.0f;
}

// Convert Cry Z-up 4x3 skin matrix into 3xvec4 row-major Web Y-up matrix (dot(row, vec4(pos_web, 1.0)))
void ConvertCry43ToWeb3x4RowMajor(const float m[12], float scale, float rootOffsetY, float out[12]) {
  out[0] =  m[0]; out[1] =  m[6]; out[2]  = -m[3]; out[3]  =  m[9] * scale;
  out[4] =  m[2]; out[5] =  m[8]; out[6]  = -m[5]; out[7]  =  m[11] * scale + rootOffsetY;
  out[8] = -m[1]; out[9] = -m[7]; out[10] =  m[4]; out[11] = -m[10] * scale;
}


bool ParseChunkDirectory(const uint8_t* data, size_t len, uint32_t& outVersion, std::vector<ChunkEntry>& outChunks) {
  outChunks.clear();
  if (!data || len < 24) return false;
  outVersion = ReadU32(data + 12);
  const uint32_t chOff = ReadU32(data + 16);
  if (chOff + 4 > len) return false;
  const uint32_t numCh = ReadU32(data + chOff);
  if (numCh > 8192 || chOff + 4 + numCh * 16 > len) return false;

  outChunks.reserve(numCh);
  std::vector<uint32_t> sortedStarts;
  sortedStarts.reserve(numCh + 1);
  sortedStarts.push_back(chOff);

  for (uint32_t i = 0; i < numCh; ++i) {
    const uint8_t* p = data + chOff + 4 + i * 16;
    ChunkEntry ce{};
    ce.type = ReadU32(p + 0);
    ce.version = ReadU32(p + 4);
    ce.pos = ReadU32(p + 8);
    ce.id = ReadI32(p + 12);
    ce.endPos = static_cast<uint32_t>(len);
    if (ce.pos < len) {
      outChunks.push_back(ce);
      sortedStarts.push_back(ce.pos);
    }
  }
  std::sort(sortedStarts.begin(), sortedStarts.end());
  sortedStarts.erase(std::unique(sortedStarts.begin(), sortedStarts.end()), sortedStarts.end());

  for (auto& ce : outChunks) {
    auto it = std::upper_bound(sortedStarts.begin(), sortedStarts.end(), ce.pos);
    ce.endPos = (it != sortedStarts.end()) ? *it : static_cast<uint32_t>(len);
  }
  return !outChunks.empty();
}

void RemapSlotLinksToSkeleton(
  const std::vector<SkeletonBoneDesc>& skelBones,
  const uint8_t* data,
  const std::vector<ChunkEntry>& chunks,
  std::vector<RawVertexLinks>& perVertLinks,
  const char* debugName) {
  const ChunkEntry* animCh = nullptr;
  const ChunkEntry* namesCh = nullptr;
  const ChunkEntry* initCh = nullptr;
  for (const auto& c : chunks) {
    if (c.type == 0xcccc0003 && !animCh) animCh = &c;
    else if (c.type == 0xcccc0005 && !namesCh) namesCh = &c;
    else if (c.type == 0xcccc0012 && !initCh) initCh = &c;
  }
  if (!namesCh || namesCh->pos + 4 > namesCh->endPos) return;

  const int32_t nPartBones = ReadI32(data + namesCh->pos);
  if (nPartBones <= 0 || nPartBones > 512) return;
  std::vector<std::string> partNames;
  partNames.reserve(static_cast<size_t>(nPartBones));
  uint32_t np = namesCh->pos + 4;
  for (int32_t i = 0; i < nPartBones && np < namesCh->endPos; ++i) {
    uint32_t end = np;
    while (end < namesCh->endPos && data[end] != 0) ++end;
    partNames.emplace_back(reinterpret_cast<const char*>(data + np), end - np);
    np = end + 1;
  }

  // Parse part's own bone parent hierarchy (ChunkType_BoneAnim 0xcccc0003) so extra physics/cloth/cloak/tail
  // bones attach to their true skeleton ancestor rather than blindly rebasing onto Bip01 Head!
  std::vector<int32_t> partParents(partNames.size(), -1);
  if (animCh && animCh->pos + 20 <= animCh->endPos) {
    const int32_t animBones = ReadI32(data + animCh->pos + 16);
    if (animBones > 0 && animCh->pos + 20 + static_cast<size_t>(animBones) * 152 <= animCh->endPos) {
      const size_t limit = std::min(partParents.size(), static_cast<size_t>(animBones));
      for (size_t i = 0; i < limit; ++i) {
        const uint8_t* bPtr = data + animCh->pos + 20 + i * 152;
        partParents[i] = ReadI32(bPtr + 4);
      }
    }
  }

  std::unordered_map<std::string, int32_t> skelByName;
  for (size_t i = 0; i < skelBones.size(); ++i) {
    skelByName.emplace(skelBones[i].lowerName, static_cast<int32_t>(i));
  }

  auto findFirstSkel = [&](std::initializer_list<const char*> names) -> int32_t {
    for (const char* nm : names) {
      auto it = skelByName.find(nm);
      if (it != skelByName.end()) return it->second;
    }
    return -1;
  };

  const int32_t headIdx   = findFirstSkel({"bip01 head", "head"});
  const int32_t pelvisIdx = findFirstSkel({"bip01 pelvis", "pelvis", "bip01"});
  const int32_t spineIdx  = findFirstSkel({"back_bone", "bip01 spine2", "bip01 spine1", "bip01 spine", "bip01 pelvis"});
  const int32_t rearIdx   = findFirstSkel({"rear_bone", "bip01 head"});
  const int32_t learIdx   = findFirstSkel({"lear_bone", "bip01 head"});
  const std::string lowerDebug = LowerAscii(debugName ? debugName : "");

  const bool hasPartInit = initCh &&
    initCh->pos + 8 + static_cast<size_t>(partNames.size()) * 48 <= initCh->endPos;

  auto findNearestSkelBone = [&](const float partInit[12]) -> int32_t {
    int32_t bestIdx = -1;
    float bestDist2 = 1e30f;
    for (size_t s = 0; s < skelBones.size(); ++s) {
      const float dx = partInit[9]  - skelBones[s].initPose43[9];
      const float dy = partInit[10] - skelBones[s].initPose43[10];
      const float dz = partInit[11] - skelBones[s].initPose43[11];
      const float d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestDist2) {
        bestDist2 = d2;
        bestIdx = static_cast<int32_t>(s);
      }
    }
    return bestIdx;
  };

  struct BoneMap { int32_t target = -1; bool rebase = false; float conv[12]; };
  std::vector<BoneMap> map(partNames.size());
  bool identity = partNames.size() <= skelBones.size();

  for (size_t i = 0; i < partNames.size(); ++i) {
    const std::string lName = LowerAscii(partNames[i]);
    auto it = skelByName.find(lName);
    if (it != skelByName.end()) {
      map[i].target = it->second;
      if (it->second != static_cast<int32_t>(i)) identity = false;
      continue;
    }
    identity = false;
    if (!hasPartInit) continue;

    // 1. Walk part's own bone parent hierarchy to find the true skeleton ancestor
    int32_t targetIdx = -1;
    int32_t curP = partParents[i];
    for (int hop = 0; hop < 32 && curP >= 0 && static_cast<size_t>(curP) < partNames.size(); ++hop) {
      auto pIt = skelByName.find(LowerAscii(partNames[static_cast<size_t>(curP)]));
      if (pIt != skelByName.end()) {
        targetIdx = pIt->second;
        break;
      }
      curP = partParents[static_cast<size_t>(curP)];
    }

    // 2. Semantic fallback for standalone extra roots (emblem/cloak/tail/hair/earrings)
    if (targetIdx < 0) {
      const std::string hint = lName + " " + lowerDebug;
      if (hint.find("lear") != std::string::npos && learIdx >= 0) targetIdx = learIdx;
      else if ((hint.find("rear") != std::string::npos || hint.find("earring") != std::string::npos) && rearIdx >= 0) targetIdx = rearIdx;
      else if ((hint.find("emblem") != std::string::npos || hint.find("cloak") != std::string::npos || hint.find("cape") != std::string::npos || hint.find("mantle") != std::string::npos || hint.find("wing") != std::string::npos) && spineIdx >= 0) targetIdx = spineIdx;
      else if ((hint.find("tail") != std::string::npos || hint.find("skirt") != std::string::npos || hint.find("cloth") != std::string::npos) && pelvisIdx >= 0) targetIdx = pelvisIdx;
      else if ((hint.find("hair") != std::string::npos || hint.find("head") != std::string::npos || hint.find("helmet") != std::string::npos || hint.find("hat") != std::string::npos || hint.find("beard") != std::string::npos) && headIdx >= 0) targetIdx = headIdx;
    }

    float partInit[12];
    const uint8_t* mp = data + initCh->pos + 8 + i * 48;
    for (int k = 0; k < 12; ++k) partInit[k] = ReadF32(mp + k * 4);

    // 3. Universal spatial nearest skeleton bone fallback (works for ALL non-humanoid creature/monster NPCs)
    if (targetIdx < 0) {
      targetIdx = findNearestSkelBone(partInit);
    }
    if (targetIdx < 0) continue;

    float targetInv[12];
    InvertRigid43(skelBones[static_cast<size_t>(targetIdx)].initPose43, targetInv);
    MulMat43(partInit, targetInv, map[i].conv);
    map[i].target = targetIdx;
    map[i].rebase = true;
  }
  if (identity) return;

  size_t rebased = 0;
  for (auto& vl : perVertLinks) {
    for (auto& l : vl.links) {
      if (l.boneId < 0 || static_cast<size_t>(l.boneId) >= map.size()) continue;
      const BoneMap& bm = map[static_cast<size_t>(l.boneId)];
      if (bm.target < 0) continue;
      if (bm.rebase) {
        const float* c = bm.conv;
        const float x = l.ox, y = l.oy, z = l.oz;
        l.ox = x * c[0] + y * c[3] + z * c[6] + c[9];
        l.oy = x * c[1] + y * c[4] + z * c[7] + c[10];
        l.oz = x * c[2] + y * c[5] + z * c[8] + c[11];
        ++rebased;
      }
      l.boneId = bm.target;
    }
  }
  GetWebCrySystem()->GetWebLog()->Log(
    "Remapped %zu part bones to skeleton for %s (%zu extra-bone links hierarchy/spatially rebased)",
    partNames.size(), debugName ? debugName : "cgf", rebased
  );
}

// Quantize top-4 bone weights & indices into vertices (sum of uint8 weights = 255)
void PackVertexJointsWeights(
  const std::vector<RawCryLink>& links,
  uint8_t outJoints[4],
  uint8_t outWeights[4]
) {
  std::array<std::pair<float, uint8_t>, 16> sorted{};
  size_t n = 0;
  for (const auto& rl : links) {
    if (rl.weight <= 0.0f || n >= 16) continue;
    const int clampedBone = std::max(0, std::min(static_cast<int>(kMaxGpuSkinBones) - 1, rl.boneId));
    // Accumulate duplicates pointing at the same skeleton bone (e.g. rebased hair links)
    bool merged = false;
    for (size_t j = 0; j < n; ++j) {
      if (sorted[j].second == static_cast<uint8_t>(clampedBone)) {
        sorted[j].first += rl.weight;
        merged = true;
        break;
      }
    }
    if (!merged) {
      sorted[n++] = {rl.weight, static_cast<uint8_t>(clampedBone)};
    }
  }
  if (n == 0) {
    outJoints[0] = outJoints[1] = outJoints[2] = outJoints[3] = 0;
    outWeights[0] = 255; outWeights[1] = outWeights[2] = outWeights[3] = 0;
    return;
  }
  std::sort(sorted.begin(), sorted.begin() + n, [](const auto& a, const auto& b) {
    return a.first > b.first;
  });
  const size_t useN = std::min<size_t>(n, 4u);
  float sum = 0.0f;
  for (size_t i = 0; i < useN; ++i) sum += sorted[i].first;
  if (sum <= 1e-6f) sum = 1.0f;

  int rem = 255;
  for (size_t i = 0; i < 4; ++i) {
    if (i < useN) {
      outJoints[i] = sorted[i].second;
      int wq = (i + 1 == useN)
        ? rem
        : std::max(0, std::min(rem, static_cast<int>(std::lround((sorted[i].first / sum) * 255.0f))));
      outWeights[i] = static_cast<uint8_t>(wq);
      rem -= wq;
    } else {
      outJoints[i] = 0;
      outWeights[i] = 0;
    }
  }
}

} // namespace anim_detail

namespace {
struct AnimPoolState {
  uint32_t nextHandle = 1;
  std::unordered_map<uint32_t, std::unique_ptr<CryAnimationRuntime>> instances;
};

static AnimPoolState& GetAnimPool() {
  static AnimPoolState pool;
  return pool;
}
} // namespace

CryAnimationRuntime& GetGlobalAnimationRuntime() {
  static CryAnimationRuntime g_anim;
  return g_anim;
}

uint32_t CreateAnimInstance() {
  auto& pool = GetAnimPool();
  const uint32_t id = pool.nextHandle++;
  pool.instances[id] = std::make_unique<CryAnimationRuntime>();
  return id;
}

bool DestroyAnimInstance(uint32_t handle) {
  if (handle == 0) {
    GetGlobalAnimationRuntime().Reset();
    return true;
  }
  auto& pool = GetAnimPool();
  return pool.instances.erase(handle) > 0;
}

CryAnimationRuntime* GetAnimInstance(uint32_t handle) {
  if (handle == 0) return &GetGlobalAnimationRuntime();
  auto& pool = GetAnimPool();
  auto it = pool.instances.find(handle);
  return (it != pool.instances.end()) ? it->second.get() : nullptr;
}

uint32_t GetActiveAnimInstanceCount() {
  return 1u + static_cast<uint32_t>(GetAnimPool().instances.size());
}


} // namespace aion_wasm
