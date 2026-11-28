// engine-wasm/src/CryAnimationAion.cpp
#include "CryAnimationAion.h"
#include "WebSystemPal.h"
#include <algorithm>
#include <array>
#include <cctype>
#include <cmath>
#include <cstdlib>
#include <cstring>

namespace aion_wasm {

namespace {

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

static std::string LowerAscii(std::string s) {
  for (auto& c : s) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
  return s;
}

static std::string NormalizeSlashPath(std::string s) {
  for (auto& c : s) {
    if (c == '\\') c = '/';
    c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
  }
  while (!s.empty() && s.front() == '/') s.erase(s.begin());
  return s;
}

// Multiply 4x3 row-vector matrices: out = A * B (v' = (v * A) * B)
static void MulMat43(const float* A, const float* B, float* out) {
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
static void InvertRigid43(const float* M, float* outInv) {
  outInv[0] = M[0]; outInv[1] = M[3]; outInv[2] = M[6];
  outInv[3] = M[1]; outInv[4] = M[4]; outInv[5] = M[7];
  outInv[6] = M[2]; outInv[7] = M[5]; outInv[8] = M[8];
  const float tx = M[9], ty = M[10], tz = M[11];
  outInv[9]  = -(tx * outInv[0] + ty * outInv[3] + tz * outInv[6]);
  outInv[10] = -(tx * outInv[1] + ty * outInv[4] + tz * outInv[7]);
  outInv[11] = -(tx * outInv[2] + ty * outInv[5] + tz * outInv[8]);
}

static void InvertAffine43(const float M[12], float outInv[12]) {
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
static void Mat43ToQuatPos(const float M[12], float outPos[3], float outQ[4]) {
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

static void QuatPosToMat43(const float q[4], const float pos[3], float out[12]) {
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

static void SlerpQuat(const float qa[4], const float qb[4], float alpha, float outQ[4]) {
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

static void SampleTrack0829(const CafControllerTrack& track, float targetTick, float outPos[3], float outQ[4]) {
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

static bool SampleClipBone(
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

static bool IsUpperBodyBoneName(const std::string& lowerName) {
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

static const char* MapBoneSocketAlias(const std::string& lowerReq) {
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
static void ConvertCry43ToWeb44ColMajor(const float m[12], float scale, float rootOffsetY, float out[16]) {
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
static void ConvertCry43ToWeb3x4RowMajor(const float m[12], float scale, float rootOffsetY, float out[12]) {
  out[0] =  m[0]; out[1] =  m[6]; out[2]  = -m[3]; out[3]  =  m[9] * scale;
  out[4] =  m[2]; out[5] =  m[8]; out[6]  = -m[5]; out[7]  =  m[11] * scale + rootOffsetY;
  out[8] = -m[1]; out[9] = -m[7]; out[10] =  m[4]; out[11] = -m[10] * scale;
}

struct ChunkEntry {
  uint32_t type;
  uint32_t version;
  uint32_t pos;
  int32_t id;
  uint32_t endPos;
};

static bool ParseChunkDirectory(const uint8_t* data, size_t len, uint32_t& outVersion, std::vector<ChunkEntry>& outChunks) {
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

static void RemapSlotLinksToSkeleton(
  const std::vector<SkeletonBoneDesc>& skelBones,
  const uint8_t* data,
  const std::vector<ChunkEntry>& chunks,
  std::vector<RawVertexLinks>& perVertLinks,
  const char* debugName) {
  const ChunkEntry* namesCh = nullptr;
  const ChunkEntry* initCh = nullptr;
  for (const auto& c : chunks) {
    if (c.type == 0xcccc0005 && !namesCh) namesCh = &c;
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

  std::unordered_map<std::string, int32_t> skelByName;
  int32_t headIdx = -1;
  for (size_t i = 0; i < skelBones.size(); ++i) {
    skelByName.emplace(skelBones[i].lowerName, static_cast<int32_t>(i));
    if (skelBones[i].lowerName == "bip01 head") headIdx = static_cast<int32_t>(i);
  }

  const bool hasPartInit = initCh &&
    initCh->pos + 8 + static_cast<size_t>(partNames.size()) * 48 <= initCh->endPos;

  struct BoneMap { int32_t target = -1; bool rebase = false; float conv[12]; };
  std::vector<BoneMap> map(partNames.size());
  bool identity = partNames.size() <= skelBones.size();
  for (size_t i = 0; i < partNames.size(); ++i) {
    auto it = skelByName.find(LowerAscii(partNames[i]));
    if (it != skelByName.end()) {
      map[i].target = it->second;
      if (it->second != static_cast<int32_t>(i)) identity = false;
      continue;
    }
    identity = false;
    if (headIdx < 0 || !hasPartInit) continue;
    float partInit[12], headInv[12];
    const uint8_t* mp = data + initCh->pos + 8 + i * 48;
    for (int k = 0; k < 12; ++k) partInit[k] = ReadF32(mp + k * 4);
    InvertRigid43(skelBones[static_cast<size_t>(headIdx)].initPose43, headInv);
    MulMat43(partInit, headInv, map[i].conv);
    map[i].target = headIdx;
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
    "Remapped %zu part bones to skeleton for %s (%zu links attached to Bip01 Head)",
    partNames.size(), debugName ? debugName : "cgf", rebased
  );
}

// Quantize top-4 bone weights & indices into vertices (sum of uint8 weights = 255)
static void PackVertexJointsWeights(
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

void CryAnimationRuntime::Reset() {
  m_bones.clear();
  m_initPoseFlat.clear();
  m_curLocalPos3.clear();
  m_curLocalQuat4.clear();
  m_globalBones43.clear();
  m_globalBones44.clear();
  m_gpuPalette3x4.clear();
  m_modelScale = 0.01f;
  m_modelOffset[0] = m_modelOffset[1] = m_modelOffset[2] = 0.0f;
  m_rootOffsetY = 0.0f;
  for (auto& layer : m_layers) layer = AnimLayerState{};
  m_calClips.clear();
  m_cgaNodes.clear();
  m_cgaControllers.clear();
  m_cgaNodeByName.clear();
  m_cgaDurationSec = 1.0f;
  for (auto& s : m_slots) {
    s = SkinnedCharacterSlot{};
  }
}

bool CryAnimationRuntime::LoadSkeletonFromPak(const char* virtualPath) {
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes)) return false;
  return LoadSkeletonBytes(bytes.data(), bytes.size());
}

bool CryAnimationRuntime::LoadSkeletonBytes(const uint8_t* data, size_t len) {
  uint32_t ver = 0;
  std::vector<ChunkEntry> chunks;
  if (!ParseChunkDirectory(data, len, ver, chunks)) return false;

  const ChunkEntry* boneAnim = nullptr;
  const ChunkEntry* boneNames = nullptr;
  const ChunkEntry* boneInitPos = nullptr;
  for (const auto& c : chunks) {
    if (c.type == 0xcccc0003 && !boneAnim) boneAnim = &c;
    else if (c.type == 0xcccc0005 && !boneNames) boneNames = &c;
    else if (c.type == 0xcccc0012 && !boneInitPos) boneInitPos = &c;
  }
  if (!boneAnim || !boneInitPos) return false;
  if (boneAnim->pos + 20 > len) return false;

  const int32_t nBones = ReadI32(data + boneAnim->pos + 16);
  if (nBones <= 0 || nBones > 512) return false;
  if (boneAnim->pos + 20 + static_cast<size_t>(nBones) * 152 > boneAnim->endPos) return false;

  m_cgaNodes.clear();
  m_cgaControllers.clear();
  m_cgaNodeByName.clear();
  m_bones.clear();
  m_bones.resize(static_cast<size_t>(nBones));
  for (int32_t i = 0; i < nBones; ++i) {
    const uint8_t* bPtr = data + boneAnim->pos + 20 + static_cast<size_t>(i) * 152;
    m_bones[i].boneId = ReadI32(bPtr + 0);
    m_bones[i].parentId = ReadI32(bPtr + 4);
    m_bones[i].nChildren = ReadU32(bPtr + 8);
    m_bones[i].controllerId = ReadU32(bPtr + 12);
    m_bones[i].name = "Bone_" + std::to_string(i);
    m_bones[i].lowerName = LowerAscii(m_bones[i].name);
  }

  if (boneNames && boneNames->pos + 4 < boneNames->endPos) {
    uint32_t np = boneNames->pos + 4;
    for (int32_t i = 0; i < nBones && np < boneNames->endPos; ++i) {
      uint32_t end = np;
      while (end < boneNames->endPos && data[end] != 0) ++end;
      m_bones[i].name.assign(reinterpret_cast<const char*>(data + np), end - np);
      m_bones[i].lowerName = LowerAscii(m_bones[i].name);
      np = end + 1;
    }
  }

  if (boneInitPos->pos + 8 + static_cast<size_t>(nBones) * 48 > boneInitPos->endPos) {
    m_bones.clear();
    return false;
  }
  m_initPoseFlat.resize(static_cast<size_t>(nBones) * 12);
  for (int32_t i = 0; i < nBones; ++i) {
    const uint8_t* mPtr = data + boneInitPos->pos + 8 + static_cast<size_t>(i) * 48;
    for (int k = 0; k < 12; ++k) {
      const float val = ReadF32(mPtr + k * 4);
      m_bones[i].initPose43[k] = val;
      m_initPoseFlat[i * 12 + k] = val;
    }
    InvertRigid43(m_bones[i].initPose43, m_bones[i].invInitPose43);
  }

  m_curLocalPos3.resize(static_cast<size_t>(nBones) * 3);
  m_curLocalQuat4.resize(static_cast<size_t>(nBones) * 4);
  m_globalBones43.resize(static_cast<size_t>(nBones) * 12);
  for (int32_t i = 0; i < nBones; ++i) {
    const int32_t p = m_bones[i].parentId;
    if (p < 0 || p >= nBones) {
      std::memcpy(m_bones[i].relBind43, m_bones[i].initPose43, 12 * sizeof(float));
    } else {
      MulMat43(m_bones[i].initPose43, m_bones[p].invInitPose43, m_bones[i].relBind43);
    }
    Mat43ToQuatPos(m_bones[i].relBind43, &m_curLocalPos3[i * 3], &m_curLocalQuat4[i * 4]);
    std::memcpy(&m_globalBones43[i * 12], m_bones[i].initPose43, 12 * sizeof(float));

    const bool directUpper = IsUpperBodyBoneName(m_bones[i].lowerName);
    const bool parentUpper = (p >= 0 && p < i) ? m_bones[p].isUpperBody : false;
    const bool explicitLeg = m_bones[i].lowerName.find("thigh") != std::string::npos ||
                             m_bones[i].lowerName.find("calf") != std::string::npos ||
                             m_bones[i].lowerName.find("foot") != std::string::npos ||
                             m_bones[i].lowerName.find("toe") != std::string::npos ||
                             m_bones[i].lowerName == "bip01" ||
                             m_bones[i].lowerName == "bip01 pelvis";
    m_bones[i].isUpperBody = !explicitLeg && (directUpper || parentUpper);
  }

  RebuildPalettes(m_modelScale, m_rootOffsetY);
  GetWebCrySystem()->GetWebLog()->Log("CryAnimation skeleton loaded: %d bones", nBones);
  return true;
}

bool CryAnimationRuntime::LoadCalFromPak(const char* virtualPath) {
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes)) return false;
  std::string dirHint = NormalizeSlashPath(virtualPath ? virtualPath : "");
  const size_t sl = dirHint.find_last_of('/');
  dirHint = (sl == std::string::npos) ? "" : dirHint.substr(0, sl);
  return LoadCalBytes(dirHint.c_str(), bytes.data(), bytes.size());
}

static std::string CollapseDotPath(const std::string& p) {
  std::vector<std::string> parts;
  size_t i = 0;
  while (i < p.size()) {
    size_t j = p.find('/', i);
    if (j == std::string::npos) j = p.size();
    const std::string seg = p.substr(i, j - i);
    i = j + 1;
    if (seg.empty() || seg == ".") continue;
    if (seg == "..") {
      if (!parts.empty() && parts.back() != "..") parts.pop_back();
      continue;
    }
    parts.push_back(seg);
  }
  std::string res;
  for (size_t k = 0; k < parts.size(); ++k) {
    if (k > 0) res.push_back('/');
    res += parts[k];
  }
  return res;
}

bool CryAnimationRuntime::LoadCalBytes(const char* baseDirHint, const uint8_t* data, size_t len) {
  if (!data || len == 0) return false;
  m_calClips.clear();
  std::string animDir = "objects";
  std::string dirHint = CollapseDotPath(NormalizeSlashPath(baseDirHint ? baseDirHint : ""));

  size_t pos = 0;
  while (pos < len) {
    size_t eol = pos;
    while (eol < len && data[eol] != '\n' && data[eol] != '\r') ++eol;
    std::string line(reinterpret_cast<const char*>(data + pos), eol - pos);
    pos = eol;
    while (pos < len && (data[pos] == '\n' || data[pos] == '\r')) ++pos;

    const size_t cmt = line.find("//");
    if (cmt != std::string::npos) line.resize(cmt);
    const size_t eq = line.find('=');
    if (eq == std::string::npos) continue;

    auto trim = [](std::string s) {
      size_t a = 0;
      while (a < s.size() && std::isspace(static_cast<unsigned char>(s[a]))) ++a;
      size_t b = s.size();
      while (b > a && std::isspace(static_cast<unsigned char>(s[b - 1]))) --b;
      return s.substr(a, b - a);
    };
    const std::string key = LowerAscii(trim(line.substr(0, eq)));
    std::string val = trim(line.substr(eq + 1));
    if (!val.empty() && val[0] == '?') {
      val = trim(val.substr(1));
    }
    if (key.empty() || val.empty()) continue;

    if (key[0] == '$') {
      const std::string dirName = key.substr(1);
      if (dirName == "animationdir" || dirName == "animdir" || dirName == "animationdirectory" || dirName == "animdirectory") {
        std::string vNorm = NormalizeSlashPath(val);
        if (!vNorm.empty() && vNorm.rfind("objects/", 0) != 0) {
          animDir = CollapseDotPath(dirHint.empty() ? ("objects/" + vNorm) : (dirHint + "/" + vNorm));
        } else if (!vNorm.empty()) {
          animDir = CollapseDotPath(vNorm);
        }
      } else if (dirName == "modeloffsetx") {
        m_modelOffset[0] = strtof(val.c_str(), nullptr);
      } else if (dirName == "modeloffsety") {
        m_modelOffset[1] = strtof(val.c_str(), nullptr);
      } else if (dirName == "modeloffsetz") {
        m_modelOffset[2] = strtof(val.c_str(), nullptr);
      }
      continue;
    }

    std::string pNorm = NormalizeSlashPath(val);
    if (pNorm.rfind("objects/", 0) != 0) {
      if (pNorm.rfind("pc/", 0) == 0 || pNorm.rfind("npc/", 0) == 0 || pNorm.rfind("monster/", 0) == 0 ||
          pNorm.rfind("items/", 0) == 0 || pNorm.rfind("gathersource/", 0) == 0 || pNorm.rfind("misc/", 0) == 0) {
        pNorm = "objects/" + pNorm;
      } else if (!animDir.empty()) {
        pNorm = animDir + "/" + pNorm;
      }
    }
    pNorm = CollapseDotPath(pNorm);
    if (!m_calClips.count(key) && !pNorm.empty()) {
      m_calClips[key] = std::move(pNorm);
    }
  }
  return !m_calClips.empty();
}

const char* CryAnimationRuntime::ResolveCalClipPath(const char* logicalName) const {
  if (!logicalName || !*logicalName) return "";
  const std::string key = LowerAscii(logicalName);
  auto it = m_calClips.find(key);
  if (it != m_calClips.end()) return it->second.c_str();
  for (const auto& kv : m_calClips) {
    if (kv.first.rfind(key, 0) == 0) return kv.second.c_str();
  }
  return "";
}

bool CryAnimationRuntime::LoadCafFromPak(const char* virtualPath, int layer, float blendSec, bool loop) {
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes)) return false;
  return LoadCafBytes(virtualPath, bytes.data(), bytes.size(), layer, blendSec, loop);
}

bool CryAnimationRuntime::LoadCafBytes(const char* name, const uint8_t* data, size_t len, int layer, float blendSec, bool loop) {
  if (layer < 0 || layer >= kNumLayers) return false;
  uint32_t ver = 0;
  std::vector<ChunkEntry> chunks;
  if (!ParseChunkDirectory(data, len, ver, chunks)) return false;

  LoadedCafAnimation caf;
  caf.name = name ? name : "unnamed.caf";

  // First pass: TIMING chunk so 0x0826 controllers have accurate secsPerTick
  for (const auto& c : chunks) {
    if (c.type == 0xcccc000e && c.version == 0x0918 && c.pos + 64 <= c.endPos) {
      caf.secsPerTick = ReadF32(data + c.pos + 16);
      caf.ticksPerFrame = ReadI32(data + c.pos + 20);
      caf.startFrame = ReadI32(data + c.pos + 56);
      caf.endFrame = ReadI32(data + c.pos + 60);
      if (caf.secsPerTick <= 0.0f || caf.secsPerTick > 1.0f) caf.secsPerTick = 1.0f / 4800.0f;
      if (caf.ticksPerFrame <= 0) caf.ticksPerFrame = 160;
      const int32_t frameSpan = std::max(1, caf.endFrame - caf.startFrame);
      caf.durationSec = static_cast<float>(frameSpan * caf.ticksPerFrame) * caf.secsPerTick;
      break;
    }
  }

  for (const auto& c : chunks) {
    if (c.type != 0xcccc000d) continue;
    const uint32_t sz = (c.endPos > c.pos) ? (c.endPos - c.pos) : 0u;
    if (c.version == 0x0829 && c.pos + 8 <= c.endPos) {
      const uint32_t numKeys = ReadU32(data + c.pos + 0);
      const uint32_t ctrlId = ReadU32(data + c.pos + 4);
      const uint32_t availKeys = (c.endPos - (c.pos + 8)) / 32u;
      const uint32_t safeKeys = std::min(numKeys, availKeys);
      if (safeKeys == 0 || safeKeys > 100000) continue;

      CafControllerTrack track;
      track.controllerId = ctrlId;
      track.keys.resize(safeKeys);
      const uint8_t* kPtr = data + c.pos + 8;
      for (uint32_t k = 0; k < safeKeys; ++k, kPtr += 32) {
        track.keys[k].timeTicks = ReadI32(kPtr + 0);
        track.keys[k].pos[0] = ReadF32(kPtr + 4);
        track.keys[k].pos[1] = ReadF32(kPtr + 8);
        track.keys[k].pos[2] = ReadF32(kPtr + 12);
        track.keys[k].q_xyzw[0] = ReadF32(kPtr + 16);
        track.keys[k].q_xyzw[1] = ReadF32(kPtr + 20);
        track.keys[k].q_xyzw[2] = ReadF32(kPtr + 24);
        track.keys[k].q_xyzw[3] = ReadF32(kPtr + 28);
      }
      caf.tracks0829[ctrlId] = std::move(track);
    } else if (c.version == 0x0826) {
      std::unique_ptr<IControllerHandle> ch(BuildController0826Handle(data + c.pos, sz, caf.secsPerTick, 1.0f));
      if (ch) {
        caf.controllersById[ch->GetId()] = std::move(ch);
      }
    } else if (c.version == 0x0827 || c.version == 0x0828) {
      std::unique_ptr<IControllerHandle> ch(BuildController0827Handle(data + c.pos, sz, 1.0f));
      if (ch) {
        caf.controllersById[ch->GetId()] = std::move(ch);
      }
    }
  }

  if (caf.tracks0829.empty() && caf.controllersById.empty()) return false;

  auto& targetLayer = m_layers[layer];
  if (blendSec > 1e-3f && !m_bones.empty() && !m_curLocalPos3.empty() && !m_curLocalQuat4.empty()) {
    targetLayer.snapPos3 = m_curLocalPos3;
    targetLayer.snapQuat4 = m_curLocalQuat4;
    targetLayer.hasSnapshot = true;
    targetLayer.crossfadeDuration = blendSec;
    targetLayer.crossfadeElapsed = 0.0f;
  } else {
    targetLayer.hasSnapshot = false;
    targetLayer.crossfadeDuration = 0.0f;
    targetLayer.crossfadeElapsed = 0.0f;
  }

  targetLayer.clip = std::move(caf);
  targetLayer.active = true;
  targetLayer.loop = loop;
  targetLayer.timeSec = 0.0f;
  targetLayer.lastEvalAbsSec = 0.0f;
  targetLayer.layerWeight = 1.0f;
  GetWebCrySystem()->GetWebLog()->Log(
    "CryAnimation CAF layer=%d loaded: %s (tracks0829=%u ctrls=%u dur=%.2fs)",
    layer,
    targetLayer.clip.name.c_str(),
    static_cast<unsigned>(targetLayer.clip.tracks0829.size()),
    static_cast<unsigned>(targetLayer.clip.controllersById.size()),
    targetLayer.clip.durationSec
  );
  return true;
}

bool CryAnimationRuntime::StopLayer(int layer, float fadeOutSec) {
  if (layer < 0 || layer >= kNumLayers) return false;
  auto& l = m_layers[layer];
  if (!l.active) return false;
  if (layer == 1) {
    l.active = false;
    l.layerWeight = 0.0f;
    return true;
  }
  (void)fadeOutSec;
  return true;
}

bool CryAnimationRuntime::LoadCgaFromPak(const char* virtualPath, float scale) {
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes)) return false;
  return LoadCgaBytes(virtualPath, bytes.data(), bytes.size(), scale);
}

bool CryAnimationRuntime::LoadCgaBytes(const char* name, const uint8_t* data, size_t len, float scale) {
  uint32_t ver = 0;
  std::vector<ChunkEntry> chunks;
  if (!ParseChunkDirectory(data, len, ver, chunks)) return false;

  m_modelScale = (scale > 0.0f) ? scale : 0.01f;
  m_cgaNodes.clear();
  m_cgaControllers.clear();
  m_cgaNodeByName.clear();
  m_bones.clear();
  m_cgaSecsPerTick = 1.0f / 4800.0f;
  m_cgaTicksPerFrame = 160;
  m_cgaStartFrame = 0;
  m_cgaEndFrame = 0;
  m_cgaDurationSec = 1.0f;

  for (const auto& c : chunks) {
    if (c.type == 0xcccc000e && c.version == 0x0918 && c.pos + 64 <= c.endPos) {
      m_cgaSecsPerTick = ReadF32(data + c.pos + 16);
      m_cgaTicksPerFrame = ReadI32(data + c.pos + 20);
      m_cgaStartFrame = ReadI32(data + c.pos + 56);
      m_cgaEndFrame = ReadI32(data + c.pos + 60);
      if (m_cgaSecsPerTick <= 0.0f || m_cgaSecsPerTick > 1.0f) m_cgaSecsPerTick = 1.0f / 4800.0f;
      if (m_cgaTicksPerFrame <= 0) m_cgaTicksPerFrame = 160;
      const int32_t frameSpan = std::max(1, m_cgaEndFrame - m_cgaStartFrame);
      m_cgaDurationSec = static_cast<float>(frameSpan * m_cgaTicksPerFrame) * m_cgaSecsPerTick;
      break;
    }
  }

  std::unordered_map<int32_t, size_t> nodeByChunkId;
  for (const auto& c : chunks) {
    const uint32_t sz = (c.endPos > c.pos) ? (c.endPos - c.pos) : 0u;
    if (c.type == 0xcccc000b && c.version == 0x0823 && sz >= 220) {
      // NODE_CHUNK_DESC_0823 (220 bytes): chdr(16) + name[64](16..80) + objId(80) parentId(84) nChildren(88) matId(92)
      // flags(96..100) + tm[64](100..164) + pos[12](164..176) + rot[16](176..192) + scl[12](192..204)
      // + pos_cont_id(204) rot_cont_id(208) scl_cont_id(212) PropStrLen(216)
      CgaAnimatedNode nd;
      nd.chunkId = c.id;
      const char* rawName = reinterpret_cast<const char*>(data + c.pos + 16);
      size_t nmLen = 0;
      while (nmLen < 64 && rawName[nmLen] != 0) ++nmLen;
      nd.name.assign(rawName, nmLen);
      nd.lowerName = LowerAscii(nd.name);
      nd.objectId = ReadI32(data + c.pos + 80);
      nd.parentChunkId = ReadI32(data + c.pos + 84);
      // Notice Matrix44 tm is row-major 4x4 in cm; extract top-left 3x3 + row3 translation converted by scale
      for (int r = 0; r < 3; ++r) {
        nd.bindLocal43[r * 3 + 0] = ReadF32(data + c.pos + 100 + (r * 4 + 0) * 4);
        nd.bindLocal43[r * 3 + 1] = ReadF32(data + c.pos + 100 + (r * 4 + 1) * 4);
        nd.bindLocal43[r * 3 + 2] = ReadF32(data + c.pos + 100 + (r * 4 + 2) * 4);
      }
      nd.bindLocal43[9]  = ReadF32(data + c.pos + 100 + 12 * 4) * m_modelScale;
      nd.bindLocal43[10] = ReadF32(data + c.pos + 100 + 13 * 4) * m_modelScale;
      nd.bindLocal43[11] = ReadF32(data + c.pos + 100 + 14 * 4) * m_modelScale;

      nd.bindPos[0] = ReadF32(data + c.pos + 164) * m_modelScale;
      nd.bindPos[1] = ReadF32(data + c.pos + 168) * m_modelScale;
      nd.bindPos[2] = ReadF32(data + c.pos + 172) * m_modelScale;
      // CryQuat layout in Cry_Quat.h is (Vec3 v; float w) -> x,y,z,w or (w, x,y,z)? Notice CAnimObjectLoader::LoadNodeChunk uses node->m_rotate = pNodeChunk->rot
      nd.bindQuat[0] = ReadF32(data + c.pos + 176);
      nd.bindQuat[1] = ReadF32(data + c.pos + 180);
      nd.bindQuat[2] = ReadF32(data + c.pos + 184);
      nd.bindQuat[3] = ReadF32(data + c.pos + 188);
      nd.bindScale[0] = ReadF32(data + c.pos + 192);
      nd.bindScale[1] = ReadF32(data + c.pos + 196);
      nd.bindScale[2] = ReadF32(data + c.pos + 200);
      nd.posCtrlId = ReadI32(data + c.pos + 204);
      nd.rotCtrlId = ReadI32(data + c.pos + 208);
      nd.sclCtrlId = ReadI32(data + c.pos + 212);

      const uint32_t idx = static_cast<uint32_t>(m_cgaNodes.size());
      nodeByChunkId[nd.chunkId] = idx;
      m_cgaNodeByName[nd.lowerName] = idx;
      m_cgaNodes.push_back(std::move(nd));
    } else if (c.type == 0xcccc000d && c.version == 0x0826) {
      std::unique_ptr<IControllerHandle> ch(BuildController0826Handle(data + c.pos, sz, m_cgaSecsPerTick, m_modelScale));
      if (ch) {
        m_cgaControllers[c.id] = std::move(ch);
      }
    }
  }

  for (auto& nd : m_cgaNodes) {
    if (nd.parentChunkId > 0) {
      auto it = nodeByChunkId.find(nd.parentChunkId);
      if (it != nodeByChunkId.end()) nd.parentIdx = static_cast<int32_t>(it->second);
    }
  }
  if (m_cgaNodes.empty()) return false;

  const uint32_t nCgaNodes = static_cast<uint32_t>(m_cgaNodes.size());
  std::vector<uint8_t> bindDone(nCgaNodes, 0);
  auto computeBindGlobal = [&](auto& self, uint32_t idx) -> void {
    if (bindDone[idx]) return;
    bindDone[idx] = 1;
    auto& nd = m_cgaNodes[idx];
    if (nd.parentIdx >= 0 && static_cast<uint32_t>(nd.parentIdx) < nCgaNodes && nd.parentIdx != static_cast<int32_t>(idx)) {
      self(self, static_cast<uint32_t>(nd.parentIdx));
      MulMat43(nd.bindLocal43, m_cgaNodes[nd.parentIdx].bindGlobal43, nd.bindGlobal43);
    } else {
      std::memcpy(nd.bindGlobal43, nd.bindLocal43, 12 * sizeof(float));
    }
    InvertAffine43(nd.bindGlobal43, nd.invBindGlobal43);
  };
  for (uint32_t i = 0; i < nCgaNodes; ++i) {
    computeBindGlobal(computeBindGlobal, i);
  }

  m_slots[0] = SkinnedCharacterSlot{};
  m_slots[0].scale = m_modelScale;
  m_slots[0].rootOffsetY = 0.0f;
  if (LoadCgfFromMemoryWithCryEngine(name ? name : "cga", data, len, m_modelScale, m_slots[0].baseMesh) &&
      m_slots[0].baseMesh.vertexCount > 0 &&
      m_slots[0].baseMesh.packedVerts48.size() >= static_cast<size_t>(m_slots[0].baseMesh.vertexCount) * 48u) {
    const uint32_t rvCount = m_slots[0].baseMesh.vertexCount;
    m_slots[0].skinnedVerts64.assign(static_cast<size_t>(rvCount) * 64u, 0);
    for (uint32_t rv = 0; rv < rvCount; ++rv) {
      uint8_t* dst = &m_slots[0].skinnedVerts64[static_cast<size_t>(rv) * 64u];
      const uint8_t* src48 = &m_slots[0].baseMesh.packedVerts48[static_cast<size_t>(rv) * 48u];
      std::memcpy(dst, src48, 44);
      uint32_t bIdx = 0;
      if (rv < m_slots[0].baseMesh.vertexNodeChunkIds.size()) {
        auto itNode = nodeByChunkId.find(m_slots[0].baseMesh.vertexNodeChunkIds[rv]);
        if (itNode != nodeByChunkId.end()) {
          bIdx = std::min<uint32_t>(static_cast<uint32_t>(itNode->second), kMaxGpuSkinBones - 1);
        }
      }
      dst[44] = static_cast<uint8_t>(bIdx);
      dst[45] = dst[46] = dst[47] = 0;
      dst[48] = 255; dst[49] = dst[50] = dst[51] = 0;
    }
  }
  EvaluateCgaPoseAt(0.0f);
  GetWebCrySystem()->GetWebLog()->Log(
    "CryAnimation CGA loaded: %s (%u nodes, %u ctrls, dur=%.2fs)",
    name ? name : "cga",
    static_cast<unsigned>(m_cgaNodes.size()),
    static_cast<unsigned>(m_cgaControllers.size()),
    m_cgaDurationSec
  );
  return true;
}

bool CryAnimationRuntime::LoadSkinnedMeshSlotFromPak(int slot, const char* virtualPath, float scale, float rootOffsetY) {
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes)) return false;
  return LoadSkinnedMeshSlotBytes(slot, virtualPath, bytes.data(), bytes.size(), scale, rootOffsetY);
}

bool CryAnimationRuntime::LoadSkinnedMeshSlotBytes(int slot, const char* debugName, const uint8_t* data, size_t len, float scale, float rootOffsetY) {
  if (slot < 0 || slot >= kMaxSlots || m_bones.empty() || m_initPoseFlat.empty()) return false;

  SkinnedCharacterSlot outSlot;
  outSlot.scale = (scale > 0.0f) ? scale : 0.01f;
  outSlot.rootOffsetY = rootOffsetY;
  m_modelScale = outSlot.scale;
  m_rootOffsetY = rootOffsetY;

  if (!LoadCgfFromMemoryWithCryEngine(debugName, data, len, outSlot.scale, outSlot.baseMesh)) {
    return false;
  }
  outSlot.renderVertToGeomVert = outSlot.baseMesh.geomVertexIndices;

  uint32_t ver = 0;
  std::vector<ChunkEntry> chunks;
  if (!ParseChunkDirectory(data, len, ver, chunks)) return false;

  const ChunkEntry* meshCh = nullptr;
  for (const auto& c : chunks) {
    if (c.type == 0xcccc0000) {
      meshCh = &c;
      break;
    }
  }
  if (!meshCh || meshCh->pos + 36 > meshCh->endPos) return false;

  const uint8_t* mp = data + meshCh->pos;
  const uint8_t hasBoneInfo = mp[16];
  const int32_t nVerts = ReadI32(mp + 20);
  const int32_t nTVerts = ReadI32(mp + 24);
  const int32_t nFaces = ReadI32(mp + 28);
  if (!hasBoneInfo || nVerts <= 0 || nFaces <= 0) return false;

  const size_t vertStart = meshCh->pos + 36;
  const size_t linkStart = vertStart
    + static_cast<size_t>(nVerts) * 24
    + static_cast<size_t>(nFaces) * 20
    + static_cast<size_t>(nTVerts) * 8
    + (nTVerts > 0 ? static_cast<size_t>(nFaces) * 12 : 0);
  if (linkStart > meshCh->endPos) return false;

  std::vector<float> bindNormalsXYZ(static_cast<size_t>(nVerts) * 3, 0.0f);
  for (int32_t v = 0; v < nVerts; ++v) {
    const uint8_t* vp = data + vertStart + static_cast<size_t>(v) * 24;
    bindNormalsXYZ[v * 3 + 0] = ReadF32(vp + 12);
    bindNormalsXYZ[v * 3 + 1] = ReadF32(vp + 16);
    bindNormalsXYZ[v * 3 + 2] = ReadF32(vp + 20);
  }

  std::vector<RawVertexLinks> perVertLinks(static_cast<size_t>(nVerts));
  size_t lp = linkStart;
  for (int32_t v = 0; v < nVerts; ++v) {
    if (lp + 4 > meshCh->endPos) return false;
    const int32_t numLinks = ReadI32(data + lp);
    lp += 4;
    if (numLinks < 0 || numLinks > 16 || lp + static_cast<size_t>(numLinks) * 20 > meshCh->endPos) {
      return false;
    }
    perVertLinks[v].links.resize(static_cast<size_t>(numLinks));
    for (int32_t l = 0; l < numLinks; ++l) {
      perVertLinks[v].links[l].boneId = ReadI32(data + lp + 0);
      perVertLinks[v].links[l].ox     = ReadF32(data + lp + 4);
      perVertLinks[v].links[l].oy     = ReadF32(data + lp + 8);
      perVertLinks[v].links[l].oz     = ReadF32(data + lp + 12);
      perVertLinks[v].links[l].weight = ReadF32(data + lp + 16);
      lp += 20;
    }
  }

  RemapSlotLinksToSkeleton(m_bones, data, chunks, perVertLinks, debugName);

  // Build static 64B GPU Skinning vertex buffer reusing 48B TBN/VColor + joints(u8x4) + weights(u8x4)
  if (outSlot.baseMesh.vertexCount > 0 &&
      outSlot.baseMesh.packedVerts48.size() >= static_cast<size_t>(outSlot.baseMesh.vertexCount) * 48u &&
      outSlot.renderVertToGeomVert.size() == outSlot.baseMesh.vertexCount) {
    const uint32_t rvCount = outSlot.baseMesh.vertexCount;
    outSlot.skinnedVerts64.assign(static_cast<size_t>(rvCount) * 64u, 0);
    for (uint32_t rv = 0; rv < rvCount; ++rv) {
      uint8_t* dst = &outSlot.skinnedVerts64[static_cast<size_t>(rv) * 64u];
      const uint8_t* src48 = &outSlot.baseMesh.packedVerts48[static_cast<size_t>(rv) * 48u];
      std::memcpy(dst, src48, 44);
      const uint32_t gv = outSlot.renderVertToGeomVert[rv];
      if (gv < perVertLinks.size()) {
        PackVertexJointsWeights(perVertLinks[gv].links, dst + 44, dst + 48);
      } else {
        dst[44] = dst[45] = dst[46] = dst[47] = 0;
        dst[48] = 255; dst[49] = dst[50] = dst[51] = 0;
      }
    }
  }

  // Build optional Morph Targets from ChunkType_MeshMorphTarget (0xcccc000f)
  for (const auto& c : chunks) {
    if (c.type != 0xcccc000f) continue;
    const uint32_t sz = (c.endPos > c.pos) ? (c.endPos - c.pos) : 0u;
    if (sz < 24) continue; // nChunkIdMesh(4) + numMorphVertices(4) + pad... wait: header may have 16B or 8B
    uint32_t off = c.pos;
    if (ReadU32(data + off) == 0xcccc000fu) off += 16;
    if (off + 8 > c.endPos) continue;
    const uint32_t numMV = ReadU32(data + off + 4);
    const size_t mvBytes = static_cast<size_t>(numMV) * 16u;
    if (numMV == 0 || numMV > static_cast<uint32_t>(nVerts) || off + 8 + mvBytes >= c.endPos) continue;
    std::vector<RawMorphVertex> mverts(numMV);
    const uint8_t* mvPtr = data + off + 8;
    for (uint32_t mvi = 0; mvi < numMV; ++mvi, mvPtr += 16) {
      mverts[mvi].vertexId = ReadU32(mvPtr + 0);
      mverts[mvi].targetPos[0] = ReadF32(mvPtr + 4);
      mverts[mvi].targetPos[1] = ReadF32(mvPtr + 8);
      mverts[mvi].targetPos[2] = ReadF32(mvPtr + 12);
    }
    const char* namePtr = reinterpret_cast<const char*>(mvPtr);
    const size_t nameMax = static_cast<size_t>(data + c.endPos - mvPtr);
    size_t nl = 0;
    while (nl < nameMax && namePtr[nl] != 0) ++nl;
    SlotMorphEntry entry;
    entry.name.assign(namePtr, nl);
    entry.handle.reset(BuildCrySkinMorphFromLinks(
      perVertLinks,
      mverts,
      m_initPoseFlat.data(),
      static_cast<uint32_t>(m_bones.size())
    ));
    if (entry.handle && entry.handle->IsValid()) {
      outSlot.morphs.push_back(std::move(entry));
    }
  }

  outSlot.numGeomVerts = static_cast<uint32_t>(nVerts);
  outSlot.skinPosXYZ.resize(static_cast<size_t>(nVerts) * 3);
  outSlot.skinNrmXYZ.resize(static_cast<size_t>(nVerts) * 3);
  outSlot.skinHandle.reset(BuildCrySkinFullFromLinks(
    perVertLinks,
    bindNormalsXYZ,
    m_initPoseFlat.data(),
    static_cast<uint32_t>(m_bones.size())
  ));

  if (!outSlot.skinHandle || !outSlot.skinHandle->IsValid()) return false;

  m_slots[slot] = std::move(outSlot);
  return true;
}

void CryAnimationRuntime::EvaluateSkeletonPoseAt(float layer0TimeSec, float layer1TimeSec) {
  if (m_bones.empty()) return;
  const uint32_t nBones = static_cast<uint32_t>(m_bones.size());

  const auto& L0 = m_layers[0];
  const auto& L1 = m_layers[1];
  const float alpha0 = (L0.hasSnapshot && L0.crossfadeDuration > 1e-4f)
    ? std::max(0.0f, std::min(1.0f, L0.crossfadeElapsed / L0.crossfadeDuration))
    : 1.0f;
  const float alpha1 = (L1.active && L1.hasSnapshot && L1.crossfadeDuration > 1e-4f)
    ? std::max(0.0f, std::min(1.0f, L1.crossfadeElapsed / L1.crossfadeDuration))
    : (L1.active ? L1.layerWeight : 0.0f);

  m_curLocalPos3.resize(static_cast<size_t>(nBones) * 3);
  m_curLocalQuat4.resize(static_cast<size_t>(nBones) * 4);
  m_globalBones43.resize(static_cast<size_t>(nBones) * 12);

  for (uint32_t i = 0; i < nBones; ++i) {
    const auto& bone = m_bones[i];
    float pos0[3], q0[4];
    if (!L0.active || !SampleClipBone(L0.clip, bone, layer0TimeSec, L0.loop, pos0, q0)) {
      Mat43ToQuatPos(bone.relBind43, pos0, q0);
    }
    if (L0.hasSnapshot && alpha0 < 0.999f && (i * 4 + 3) < L0.snapQuat4.size()) {
      const float* sp = &L0.snapPos3[i * 3];
      const float* sq = &L0.snapQuat4[i * 4];
      for (int c = 0; c < 3; ++c) pos0[c] = sp[c] + (pos0[c] - sp[c]) * alpha0;
      float tmpQ[4];
      SlerpQuat(sq, q0, alpha0, tmpQ);
      std::memcpy(q0, tmpQ, 16);
    }

    if (L1.active && bone.isUpperBody && alpha1 > 1e-3f) {
      float pos1[3], q1[4];
      if (SampleClipBone(L1.clip, bone, layer1TimeSec, L1.loop, pos1, q1)) {
        for (int c = 0; c < 3; ++c) pos0[c] = pos0[c] + (pos1[c] - pos0[c]) * alpha1;
        float tmpQ[4];
        SlerpQuat(q0, q1, alpha1, tmpQ);
        std::memcpy(q0, tmpQ, 16);
      }
    }

    std::memcpy(&m_curLocalPos3[i * 3], pos0, 12);
    std::memcpy(&m_curLocalQuat4[i * 4], q0, 16);

    float local43[12];
    QuatPosToMat43(q0, pos0, local43);

    float* g43 = m_globalBones43.data() + i * 12;
    if (bone.parentId < 0 || static_cast<uint32_t>(bone.parentId) >= i) {
      std::memcpy(g43, local43, 12 * sizeof(float));
    } else {
      MulMat43(local43, m_globalBones43.data() + bone.parentId * 12, g43);
    }
  }
  RebuildPalettes(m_modelScale, m_rootOffsetY);
}

void CryAnimationRuntime::EvaluateCgaPoseAt(float timeSec) {
  if (m_cgaNodes.empty()) return;
  const uint32_t nNodes = static_cast<uint32_t>(m_cgaNodes.size());
  const float tWrap = (m_cgaDurationSec > 1e-4f) ? std::fmod(std::max(0.0f, timeSec), m_cgaDurationSec) : 0.0f;

  std::vector<float> locals(static_cast<size_t>(nNodes) * 12);
  for (uint32_t i = 0; i < nNodes; ++i) {
    const auto& nd = m_cgaNodes[i];
    float* local43 = &locals[static_cast<size_t>(i) * 12];
    std::memcpy(local43, nd.bindLocal43, 12 * sizeof(float));

    float pos[3] = {nd.bindPos[0], nd.bindPos[1], nd.bindPos[2]};
    float q[4] = {nd.bindQuat[0], nd.bindQuat[1], nd.bindQuat[2], nd.bindQuat[3]};
    float scl[3] = {nd.bindScale[0], nd.bindScale[1], nd.bindScale[2]};
    bool overrideLocal = false;

    if (nd.posCtrlId >= 0) {
      auto it = m_cgaControllers.find(nd.posCtrlId);
      if (it != m_cgaControllers.end() && it->second) {
        EvaluatedControllerSample s;
        it->second->Sample(tWrap, s);
        if (s.hasPos) {
          std::memcpy(pos, s.pos, 12);
          overrideLocal = true;
        }
      }
    }
    if (nd.rotCtrlId >= 0) {
      auto it = m_cgaControllers.find(nd.rotCtrlId);
      if (it != m_cgaControllers.end() && it->second) {
        EvaluatedControllerSample s;
        it->second->Sample(tWrap, s);
        if (s.hasRot) {
          std::memcpy(q, s.q_xyzw, 16);
          overrideLocal = true;
        }
      }
    }
    if (nd.sclCtrlId >= 0) {
      auto it = m_cgaControllers.find(nd.sclCtrlId);
      if (it != m_cgaControllers.end() && it->second) {
        EvaluatedControllerSample s;
        it->second->Sample(tWrap, s);
        if (s.hasScale) {
          std::memcpy(scl, s.scale, 12);
          overrideLocal = true;
        }
      }
    }
    if (overrideLocal) {
      QuatPosToMat43(q, pos, local43);
      for (int r = 0; r < 3; ++r) {
        local43[r * 3 + 0] *= scl[r];
        local43[r * 3 + 1] *= scl[r];
        local43[r * 3 + 2] *= scl[r];
      }
    }
  }

  m_globalBones43.resize(static_cast<size_t>(nNodes) * 12);
  std::vector<uint8_t> done(nNodes, 0);
  auto computeGlobal = [&](auto& self, uint32_t idx) -> void {
    if (done[idx]) return;
    done[idx] = 1;
    const auto& nd = m_cgaNodes[idx];
    const float* local43 = &locals[static_cast<size_t>(idx) * 12];
    float* g43 = &m_globalBones43[static_cast<size_t>(idx) * 12];
    if (nd.parentIdx >= 0 && static_cast<uint32_t>(nd.parentIdx) < nNodes && nd.parentIdx != static_cast<int32_t>(idx)) {
      self(self, static_cast<uint32_t>(nd.parentIdx));
      MulMat43(local43, &m_globalBones43[static_cast<size_t>(nd.parentIdx) * 12], g43);
    } else {
      std::memcpy(g43, local43, 12 * sizeof(float));
    }
  };
  for (uint32_t i = 0; i < nNodes; ++i) {
    computeGlobal(computeGlobal, i);
  }
  RebuildPalettes(1.0f, 0.0f);
}

void CryAnimationRuntime::RebuildPalettes(float scale, float rootOffsetY) {
  const uint32_t nBones = GetBoneCount();
  if (nBones == 0) return;

  m_globalBones44.resize(static_cast<size_t>(nBones) * 16);
  const uint32_t palCount = std::min(nBones, kMaxGpuSkinBones);
  m_gpuPalette3x4.resize(static_cast<size_t>(palCount) * 12);

  for (uint32_t i = 0; i < nBones; ++i) {
    const float* g43 = &m_globalBones43[i * 12];
    float* g44 = &m_globalBones44[i * 16];
    g44[0]  = g43[0];  g44[1]  = g43[1];  g44[2]  = g43[2];  g44[3]  = 0.0f;
    g44[4]  = g43[3];  g44[5]  = g43[4];  g44[6]  = g43[5];  g44[7]  = 0.0f;
    g44[8]  = g43[6];  g44[9]  = g43[7];  g44[10] = g43[8];  g44[11] = 0.0f;
    g44[12] = g43[9];  g44[13] = g43[10]; g44[14] = g43[11]; g44[15] = 1.0f;

    if (i < palCount) {
      float skin43[12];
      if (!m_bones.empty()) {
        MulMat43(m_bones[i].invInitPose43, g43, skin43);
        ConvertCry43ToWeb3x4RowMajor(skin43, scale, rootOffsetY, &m_gpuPalette3x4[i * 12]);
      } else if (i < m_cgaNodes.size()) {
        MulMat43(m_cgaNodes[i].invBindGlobal43, g43, skin43);
        ConvertCry43ToWeb3x4RowMajor(skin43, 1.0f, 0.0f, &m_gpuPalette3x4[i * 12]);
      } else {
        ConvertCry43ToWeb3x4RowMajor(g43, 1.0f, 0.0f, &m_gpuPalette3x4[i * 12]);
      }
    }
  }
}

void CryAnimationRuntime::SkinSlotsOnCpu() {
  if (m_bones.empty() || m_globalBones44.empty()) return;
  const uint32_t nBones = static_cast<uint32_t>(m_bones.size());

  for (auto& slot : m_slots) {
    if (!slot.skinHandle || !slot.skinHandle->IsValid()) continue;
    if (slot.renderVertToGeomVert.size() != slot.baseMesh.vertexCount) continue;

    slot.skinHandle->SkinPositionsAndNormals(
      m_globalBones44.data(),
      nBones,
      slot.skinPosXYZ.data(),
      slot.skinNrmXYZ.data()
    );
    for (const auto& mr : slot.morphs) {
      if (mr.handle && std::fabs(mr.weight) > 1e-4f) {
        mr.handle->ApplyMorph(m_globalBones44.data(), nBones, mr.weight, slot.skinPosXYZ.data());
      }
    }

    const float sc = slot.scale;
    float minB[3] = { 1e9f, 1e9f, 1e9f };
    float maxB[3] = { -1e9f, -1e9f, -1e9f };
    float* outVerts = slot.baseMesh.interleavedVerts.data();
    for (uint32_t rv = 0; rv < slot.baseMesh.vertexCount; ++rv) {
      const uint32_t gv = slot.renderVertToGeomVert[rv];
      if (gv >= slot.numGeomVerts) continue;
      const float wx = slot.skinPosXYZ[gv * 3 + 0] * sc;
      const float wy = slot.skinPosXYZ[gv * 3 + 2] * sc + slot.rootOffsetY;
      const float wz = -slot.skinPosXYZ[gv * 3 + 1] * sc;
      const float nx = slot.skinNrmXYZ[gv * 3 + 0];
      const float ny = slot.skinNrmXYZ[gv * 3 + 2];
      const float nz = -slot.skinNrmXYZ[gv * 3 + 1];

      outVerts[rv * 8 + 0] = wx;
      outVerts[rv * 8 + 1] = wy;
      outVerts[rv * 8 + 2] = wz;
      outVerts[rv * 8 + 3] = nx;
      outVerts[rv * 8 + 4] = ny;
      outVerts[rv * 8 + 5] = nz;

      minB[0] = std::min(minB[0], wx); minB[1] = std::min(minB[1], wy); minB[2] = std::min(minB[2], wz);
      maxB[0] = std::max(maxB[0], wx); maxB[1] = std::max(maxB[1], wy); maxB[2] = std::max(maxB[2], wz);
    }
    std::memcpy(slot.baseMesh.minBounds, minB, 12);
    std::memcpy(slot.baseMesh.maxBounds, maxB, 12);
  }
}

bool CryAnimationRuntime::EvaluateAndSkin(float timeSec, bool cpuSkinVertices) {
  if (!m_cgaNodes.empty()) {
    EvaluateCgaPoseAt(timeSec);
    return true;
  }
  if (m_bones.empty()) return false;
  const float tClamped = std::max(0.0f, timeSec);
  for (int li = 0; li < kNumLayers; ++li) {
    auto& l = m_layers[li];
    if (!l.active || !l.hasSnapshot || l.crossfadeDuration <= 1e-4f) continue;
    if (l.crossfadeElapsed < l.crossfadeDuration) {
      const float dt = (tClamped >= l.lastEvalAbsSec) ? (tClamped - l.lastEvalAbsSec) : tClamped;
      l.crossfadeElapsed = std::min(l.crossfadeDuration, l.crossfadeElapsed + dt);
    }
    l.lastEvalAbsSec = tClamped;
  }
  EvaluateSkeletonPoseAt(timeSec, m_layers[1].timeSec);
  if (cpuSkinVertices) SkinSlotsOnCpu();
  return true;
}

bool CryAnimationRuntime::AdvanceAndEvaluate(float dtSec, bool cpuSkinVertices) {
  const float dt = std::max(0.0f, dtSec);
  if (!m_cgaNodes.empty()) {
    m_layers[0].timeSec = (m_cgaDurationSec > 1e-4f)
      ? std::fmod(m_layers[0].timeSec + dt, m_cgaDurationSec)
      : (m_layers[0].timeSec + dt);
    EvaluateCgaPoseAt(m_layers[0].timeSec);
    return true;
  }
  if (m_bones.empty()) return false;

  for (int li = 0; li < kNumLayers; ++li) {
    auto& l = m_layers[li];
    if (!l.active) continue;
    l.crossfadeElapsed += dt;
    const float dur = std::max(0.05f, l.clip.durationSec);
    if (l.loop) {
      l.timeSec = std::fmod(l.timeSec + dt, dur);
    } else {
      l.timeSec += dt;
      if (l.timeSec >= dur) {
        if (li == 1) {
          l.active = false;
          l.timeSec = dur;
        } else {
          l.timeSec = dur;
        }
      }
    }
  }

  EvaluateSkeletonPoseAt(m_layers[0].timeSec, m_layers[1].timeSec);
  if (cpuSkinVertices) SkinSlotsOnCpu();
  return true;
}

bool CryAnimationRuntime::SetMorphWeight(const char* morphName, float weight) {
  if (!morphName || !*morphName) return false;
  const std::string target = LowerAscii(morphName);
  bool any = false;
  for (auto& slot : m_slots) {
    for (auto& mr : slot.morphs) {
      const std::string low = LowerAscii(mr.name);
      if (low == target || low == ("#" + target)) {
        mr.weight = weight;
        any = true;
      }
    }
  }
  return any;
}

uint32_t CryAnimationRuntime::GetMorphTargetCount(int slot) const {
  if (slot < 0 || slot >= kMaxSlots) return 0u;
  return static_cast<uint32_t>(m_slots[slot].morphs.size());
}

float CryAnimationRuntime::GetAnimationDuration(int layer) const {
  if (!m_cgaNodes.empty()) return m_cgaDurationSec;
  if (layer < 0 || layer >= kNumLayers) return 1.0f;
  return m_layers[layer].clip.durationSec;
}

uint32_t CryAnimationRuntime::GetControllerCount(int layer) const {
  if (!m_cgaNodes.empty()) return static_cast<uint32_t>(m_cgaControllers.size());
  if (layer < 0 || layer >= kNumLayers) return 0u;
  return static_cast<uint32_t>(m_layers[layer].clip.tracks0829.size() + m_layers[layer].clip.controllersById.size());
}

const char* CryAnimationRuntime::GetAnimationName(int layer) const {
  if (layer < 0 || layer >= kNumLayers) return "";
  return m_layers[layer].clip.name.c_str();
}

const char* CryAnimationRuntime::GetBoneName(uint32_t idx) const {
  if (!m_cgaNodes.empty()) {
    return (idx < m_cgaNodes.size()) ? m_cgaNodes[idx].name.c_str() : "";
  }
  return (idx < m_bones.size()) ? m_bones[idx].name.c_str() : "";
}

int32_t CryAnimationRuntime::FindBoneIndex(const char* boneName) const {
  if (!boneName || !*boneName) return -1;
  const std::string low = LowerAscii(boneName);

  if (!m_cgaNodes.empty()) {
    auto it = m_cgaNodeByName.find(low);
    return (it != m_cgaNodeByName.end()) ? static_cast<int32_t>(it->second) : -1;
  }

  for (size_t i = 0; i < m_bones.size(); ++i) {
    if (m_bones[i].lowerName == low) return static_cast<int32_t>(i);
  }
  const char* alias = MapBoneSocketAlias(low);
  if (alias) {
    for (size_t i = 0; i < m_bones.size(); ++i) {
      if (m_bones[i].lowerName == alias) return static_cast<int32_t>(i);
    }
  }
  return -1;
}

bool CryAnimationRuntime::GetBoneMatrix44Web(const char* boneName, float outMat44ColMajor[16]) const {
  const int32_t idx = FindBoneIndex(boneName);
  if (idx < 0) return false;
  return GetBoneMatrix44WebByIndex(static_cast<uint32_t>(idx), outMat44ColMajor);
}

bool CryAnimationRuntime::GetBoneMatrix44WebByIndex(uint32_t idx, float outMat44ColMajor[16]) const {
  if (!outMat44ColMajor || idx * 12u + 11u >= m_globalBones43.size()) return false;
  if (!m_cgaNodes.empty()) {
    ConvertCry43ToWeb44ColMajor(&m_globalBones43[idx * 12u], 1.0f, 0.0f, outMat44ColMajor);
    return true;
  }
  ConvertCry43ToWeb44ColMajor(&m_globalBones43[idx * 12u], m_modelScale, m_rootOffsetY, outMat44ColMajor);
  return true;
}

const SkinnedCharacterSlot* CryAnimationRuntime::GetSlot(int slot) const {
  if (slot < 0 || slot >= kMaxSlots || (m_slots[slot].baseMesh.vertexCount == 0 && !m_slots[slot].skinHandle)) {
    return nullptr;
  }
  return &m_slots[slot];
}

} // namespace aion_wasm
