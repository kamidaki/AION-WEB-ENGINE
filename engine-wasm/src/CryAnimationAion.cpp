// engine-wasm/src/CryAnimationAion.cpp
#include "CryAnimationAion.h"
#include "WebSystemPal.h"
#include <algorithm>
#include <cctype>
#include <cmath>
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

// Compute orthonormal inverse of rigid 4x3 row-vector matrix: M_inv = R^T with t_inv = -t * R^T
static void InvertRigid43(const float* M, float* outInv) {
  outInv[0] = M[0]; outInv[1] = M[3]; outInv[2] = M[6];
  outInv[3] = M[1]; outInv[4] = M[4]; outInv[5] = M[7];
  outInv[6] = M[2]; outInv[7] = M[5]; outInv[8] = M[8];
  const float tx = M[9], ty = M[10], tz = M[11];
  outInv[9]  = -(tx * outInv[0] + ty * outInv[3] + tz * outInv[6]);
  outInv[10] = -(tx * outInv[1] + ty * outInv[4] + tz * outInv[7]);
  outInv[11] = -(tx * outInv[2] + ty * outInv[5] + tz * outInv[8]);
}

// Convert quaternion (x,y,z,w) + translation to row-vector 4x3 matrix (proved against lf.cgf InitPose & nidle FK)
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

  float q1[4] = { k1.q_xyzw[0], k1.q_xyzw[1], k1.q_xyzw[2], k1.q_xyzw[3] };
  float dot = k0.q_xyzw[0] * q1[0] + k0.q_xyzw[1] * q1[1] + k0.q_xyzw[2] * q1[2] + k0.q_xyzw[3] * q1[3];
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
    outQ[c] = s0 * k0.q_xyzw[c] + s1 * q1[c];
    n2 += outQ[c] * outQ[c];
  }
  if (n2 > 1e-8f) {
    const float inv = 1.0f / std::sqrt(n2);
    for (int c = 0; c < 4; ++c) outQ[c] *= inv;
  }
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

} // namespace

CryAnimationRuntime& GetGlobalAnimationRuntime() {
  static CryAnimationRuntime g_anim;
  return g_anim;
}

void CryAnimationRuntime::Reset() {
  m_bones.clear();
  m_initPoseFlat.clear();
  m_globalBones44.clear();
  m_activeCaf = LoadedCafAnimation{};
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

  m_bones.clear();
  m_bones.resize(static_cast<size_t>(nBones));
  for (int32_t i = 0; i < nBones; ++i) {
    const uint8_t* bPtr = data + boneAnim->pos + 20 + static_cast<size_t>(i) * 152;
    m_bones[i].boneId = ReadI32(bPtr + 0);
    m_bones[i].parentId = ReadI32(bPtr + 4);
    m_bones[i].nChildren = ReadU32(bPtr + 8);
    m_bones[i].controllerId = ReadU32(bPtr + 12);
    m_bones[i].name = "Bone_" + std::to_string(i);
  }

  // Optional bone name list (BONENAMELIST_CHUNK_DESC_0745: int numEntities + null-terminated names)
  if (boneNames && boneNames->pos + 4 < boneNames->endPos) {
    uint32_t np = boneNames->pos + 4;
    for (int32_t i = 0; i < nBones && np < boneNames->endPos; ++i) {
      uint32_t end = np;
      while (end < boneNames->endPos && data[end] != 0) ++end;
      m_bones[i].name.assign(reinterpret_cast<const char*>(data + np), end - np);
      np = end + 1;
    }
  }

  // BoneInitialPos (BONEINITIALPOS_CHUNK_DESC_0001: uint nChunkIdMesh, uint numBones, float[numBones][4][3])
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
  }

  // Precompute relative bind transforms relBind = initPose[i] * inv(initPose[parent])
  for (int32_t i = 0; i < nBones; ++i) {
    const int32_t p = m_bones[i].parentId;
    if (p < 0 || p >= nBones) {
      std::memcpy(m_bones[i].relBind43, m_bones[i].initPose43, 12 * sizeof(float));
    } else {
      float invParent[12];
      InvertRigid43(m_bones[p].initPose43, invParent);
      MulMat43(m_bones[i].initPose43, invParent, m_bones[i].relBind43);
    }
  }

  // Populate default global matrices = initPose
  m_globalBones44.assign(static_cast<size_t>(nBones) * 16, 0.0f);
  for (int32_t i = 0; i < nBones; ++i) {
    float* g44 = m_globalBones44.data() + i * 16;
    const float* m43 = m_bones[i].initPose43;
    g44[0]  = m43[0];  g44[1]  = m43[1];  g44[2]  = m43[2];  g44[3]  = 0.0f;
    g44[4]  = m43[3];  g44[5]  = m43[4];  g44[6]  = m43[5];  g44[7]  = 0.0f;
    g44[8]  = m43[6];  g44[9]  = m43[7];  g44[10] = m43[8];  g44[11] = 0.0f;
    g44[12] = m43[9];  g44[13] = m43[10]; g44[14] = m43[11]; g44[15] = 1.0f;
  }

  GetWebCrySystem()->GetWebLog()->Log("CryAnimation skeleton loaded: %d bones", nBones);
  return true;
}

bool CryAnimationRuntime::LoadCafFromPak(const char* virtualPath) {
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes)) return false;
  return LoadCafBytes(virtualPath, bytes.data(), bytes.size());
}

bool CryAnimationRuntime::LoadCafBytes(const char* name, const uint8_t* data, size_t len) {
  uint32_t ver = 0;
  std::vector<ChunkEntry> chunks;
  if (!ParseChunkDirectory(data, len, ver, chunks)) return false;

  LoadedCafAnimation caf;
  caf.name = name ? name : "unnamed.caf";

  for (const auto& c : chunks) {
    if (c.type == 0xcccc000e && c.version == 0x0918 && c.pos + 64 <= c.endPos) {
      // TIMING_CHUNK_DESC_0918 (has 16-byte CHUNK_HEADER inside chunk at pos)
      caf.secsPerTick = ReadF32(data + c.pos + 16);
      caf.ticksPerFrame = ReadI32(data + c.pos + 20);
      caf.startFrame = ReadI32(data + c.pos + 56);
      caf.endFrame = ReadI32(data + c.pos + 60);
      if (caf.secsPerTick <= 0.0f || caf.secsPerTick > 1.0f) caf.secsPerTick = 1.0f / 4800.0f;
      if (caf.ticksPerFrame <= 0) caf.ticksPerFrame = 160;
      const int32_t frameSpan = std::max(1, caf.endFrame - caf.startFrame);
      caf.durationSec = static_cast<float>(frameSpan * caf.ticksPerFrame) * caf.secsPerTick;
    } else if (c.type == 0xcccc000d && c.version == 0x0829 && c.pos + 8 <= c.endPos) {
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
      caf.tracksByControllerId[ctrlId] = std::move(track);
    }
  }

  if (caf.tracksByControllerId.empty()) return false;
  m_activeCaf = std::move(caf);
  GetWebCrySystem()->GetWebLog()->Log(
    "CryAnimation CAF loaded: %s (%u tracks, %.2fs)",
    m_activeCaf.name.c_str(),
    static_cast<unsigned>(m_activeCaf.tracksByControllerId.size()),
    m_activeCaf.durationSec
  );
  return true;
}

bool CryAnimationRuntime::LoadSkinnedMeshSlotFromPak(int slot, const char* virtualPath, float scale, float rootOffsetY) {
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes)) return false;
  return LoadSkinnedMeshSlotBytes(slot, virtualPath, bytes.data(), bytes.size(), scale, rootOffsetY);
}

static std::string LowerAscii(std::string s) {
  for (auto& c : s) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
  return s;
}

// CryLink boneIds index the part file's OWN bone list (BoneNameList 0xcccc0005 + BoneInitialPos 0xcccc0012),
// not the character skeleton. Body/head parts carry the full 105-bone list in skeleton order, but hair
// files carry a single "Hair_Root" bone, so boneId 0 was resolved to Bip01 (hips) and hair floated at the
// waist. Remap every link by bone name; bones missing from the skeleton are re-expressed in the space of
// "Bip01 Head" using both bind poses (offset * partInit * inv(headInit)).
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
    const std::string low = LowerAscii(skelBones[i].name);
    skelByName.emplace(low, static_cast<int32_t>(i));
    if (low == "bip01 head") headIdx = static_cast<int32_t>(i);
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
  if (identity) return; // part uses the skeleton's own bone order (body, head, armor)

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

bool CryAnimationRuntime::LoadSkinnedMeshSlotBytes(int slot, const char* debugName, const uint8_t* data, size_t len, float scale, float rootOffsetY) {
  if (slot < 0 || slot >= kMaxSlots || m_bones.empty() || m_initPoseFlat.empty()) return false;

  SkinnedCharacterSlot outSlot;
  outSlot.scale = (scale > 0.0f) ? scale : 0.01f;
  outSlot.rootOffsetY = rootOffsetY;

  // 1. Parse base CGF via existing authentic Cry3DEngine loader (gets indices, UVs, 0x0747 PBR materials & geomVertexIndices)
  if (!LoadCgfFromMemoryWithCryEngine(debugName, data, len, outSlot.scale, outSlot.baseMesh)) {
    return false;
  }
  outSlot.renderVertToGeomVert = outSlot.baseMesh.geomVertexIndices;

  // 2. Parse raw mesh chunk from AION 0x0750 binary for CryLink per-vertex weights (comes right after Faces/UVs/TexFaces, before VertexColors)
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

  // Bind-pose normals from raw CryVertex array (24 bytes/vert: pos[3] + normal[3])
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
  GetWebCrySystem()->GetWebLog()->Log(
    "CrySkinFull built for slot %d (%s): %u geomVerts -> %u renderVerts",
    slot, debugName ? debugName : "cgf", m_slots[slot].numGeomVerts, m_slots[slot].baseMesh.vertexCount
  );
  return true;
}

bool CryAnimationRuntime::EvaluateAndSkin(float timeSec) {
  if (m_bones.empty()) return false;
  const uint32_t nBones = static_cast<uint32_t>(m_bones.size());

  float targetTick = 0.0f;
  if (HasAnimation() && m_activeCaf.durationSec > 1e-4f) {
    float wrapped = std::fmod(std::max(0.0f, timeSec), m_activeCaf.durationSec);
    if (wrapped < 0.0f) wrapped += m_activeCaf.durationSec;
    targetTick = static_cast<float>(m_activeCaf.startFrame * m_activeCaf.ticksPerFrame) + (wrapped / m_activeCaf.secsPerTick);
  }

  std::vector<float> global43(nBones * 12);
  m_globalBones44.resize(nBones * 16);

  for (uint32_t i = 0; i < nBones; ++i) {
    const auto& bone = m_bones[i];
    float local43[12];
    auto it = HasAnimation() ? m_activeCaf.tracksByControllerId.find(bone.controllerId) : m_activeCaf.tracksByControllerId.end();
    if (it != m_activeCaf.tracksByControllerId.end() && !it->second.keys.empty()) {
      float pos[3], q[4];
      SampleTrack0829(it->second, targetTick, pos, q);
      QuatPosToMat43(q, pos, local43);
    } else {
      std::memcpy(local43, bone.relBind43, 12 * sizeof(float));
    }

    float* g43 = global43.data() + i * 12;
    if (bone.parentId < 0 || static_cast<uint32_t>(bone.parentId) >= i) {
      std::memcpy(g43, local43, 12 * sizeof(float));
    } else {
      // CryModelState.cpp:768: *pmatGlobal = pBone->m_matRelativeToParent * parentGlobal
      MulMat43(local43, global43.data() + bone.parentId * 12, g43);
    }

    float* g44 = m_globalBones44.data() + i * 16;
    g44[0]  = g43[0];  g44[1]  = g43[1];  g44[2]  = g43[2];  g44[3]  = 0.0f;
    g44[4]  = g43[3];  g44[5]  = g43[4];  g44[6]  = g43[5];  g44[7]  = 0.0f;
    g44[8]  = g43[6];  g44[9]  = g43[7];  g44[10] = g43[8];  g44[11] = 0.0f;
    g44[12] = g43[9];  g44[13] = g43[10]; g44[14] = g43[11]; g44[15] = 1.0f;
  }

  for (auto& slot : m_slots) {
    if (!slot.skinHandle || !slot.skinHandle->IsValid()) continue;
    if (slot.renderVertToGeomVert.size() != slot.baseMesh.vertexCount) continue;

    slot.skinHandle->SkinPositionsAndNormals(
      m_globalBones44.data(),
      nBones,
      slot.skinPosXYZ.data(),
      slot.skinNrmXYZ.data()
    );

    const float sc = slot.scale;
    float minB[3] = { 1e9f, 1e9f, 1e9f };
    float maxB[3] = { -1e9f, -1e9f, -1e9f };
    float* outVerts = slot.baseMesh.interleavedVerts.data();
    for (uint32_t rv = 0; rv < slot.baseMesh.vertexCount; ++rv) {
      const uint32_t gv = slot.renderVertToGeomVert[rv];
      if (gv >= slot.numGeomVerts) continue;
      // Convert Cry Z-up to WebGPU Y-up (-Z forward), matching CryStaticModelAion.cpp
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
  return true;
}

const char* CryAnimationRuntime::GetBoneName(uint32_t idx) const {
  if (idx >= m_bones.size()) return "";
  return m_bones[idx].name.c_str();
}

const SkinnedCharacterSlot* CryAnimationRuntime::GetSlot(int slot) const {
  if (slot < 0 || slot >= kMaxSlots || !m_slots[slot].skinHandle) return nullptr;
  return &m_slots[slot];
}

} // namespace aion_wasm
