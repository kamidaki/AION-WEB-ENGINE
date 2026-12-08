// engine-wasm/src/CryStaticModelAion.cpp
// Loads AION Classic 5.0 .cgf ("NCAion", 0x0750) AND standard CryEngine .cgf ("CryTek", 0x0744)
// using authentic CGeom, CNodeCGF, CHelper, CLight, and CXFile classes from Cry3DEngine.dll.

#include "CryStaticModelAion.h"
#include "WebSystemPal.h"
#include <algorithm>
#include <cctype>
#include <cstring>
#include <limits>
#include <unordered_map>

namespace aion_wasm {

namespace {

static std::string ExtractCleanString(const char* raw, size_t maxLen) {
  std::string out;
  for (size_t i = 0; i < maxLen && raw[i] != '\0'; ++i) {
    unsigned char ch = static_cast<unsigned char>(raw[i]);
    if (ch >= 32 && ch <= 126) out.push_back(static_cast<char>(ch));
  }
  return out;
}

static bool IsSupportedCgfVersion(uint32_t ver) {
  return ver == GeomFileVersion || ver == 0x0750u;
}

static bool IsSupportedCgfSignature(const FILE_HEADER& fh) {
  return (std::strncmp(fh.Signature, "CryTek", 6) == 0) ||
         (std::strncmp(fh.Signature, "NCAion", 6) == 0);
}

#pragma pack(push, 1)
// Reverse-engineered AION 5.0 MTL_CHUNK_DESC_0747 binary layout (2560 bytes total,
// verified against real AION 5.0 CGF chunks: TextureMap3[10] starting at byte +184).
struct AionTextureMapSlotRaw {
  char name[128];
  uint8_t extra[108]; // 128 + 108 = 236 bytes matching sizeof(TextureMap3)
};

struct AionMtlChunkDesc0747Raw {
  CHUNK_HEADER chdr;
  char name[64];
  char reserved[60];
  float alphaTest;
  int32_t mtlType;
  uint8_t col_d[3];
  uint8_t col_s[3];
  uint8_t col_a[3];
  uint8_t colPad[3];
  float specLevel;
  float specShininess;
  float selfIllum;
  float opacity;
  uint32_t aionFlags[2];
  AionTextureMapSlotRaw slots[10]; // 0:a, 1:d, 2:s, 3:o, 4:b(_ddn), 5:g(_illum), 6:fl(_matid), 7:rl(_sp), 8:subsurf, 9:det
};
#pragma pack(pop)

static_assert(sizeof(AionTextureMapSlotRaw) == 236, "TextureMap3 slot stride must be 236 bytes");
static_assert(offsetof(AionMtlChunkDesc0747Raw, slots) == 184, "AION 0x0747 slots must begin at offset 184");

static std::string ExtractShaderInParens(const std::string& mtlName) {
  const size_t l = mtlName.find('(');
  const size_t r = (l != std::string::npos) ? mtlName.find(')', l + 1) : std::string::npos;
  if (l != std::string::npos && r != std::string::npos && r > l + 1) {
    return mtlName.substr(l + 1, r - l - 1);
  }
  return "";
}

static bool ContainsCaseInsensitive(const std::string& hay, const char* needle) {
  if (!needle || !*needle) return false;
  std::string low;
  low.reserve(hay.size());
  for (unsigned char c : hay) low.push_back(static_cast<char>(std::tolower(c)));
  return low.find(needle) != std::string::npos;
}

static bool IsShortCollisionNodeName(const std::string& name) {
  std::string low;
  low.reserve(name.size());
  for (unsigned char c : name) low.push_back(static_cast<char>(std::tolower(c)));
  if (low == "col" || low == "$physics") return true;
  if (low.size() >= 4 && low.compare(0, 3, "col") == 0 && (low[3] == '_' || (low[3] >= '0' && low[3] <= '9'))) return true;
  if (low.size() >= 4 && low.compare(low.size() - 4, 4, "_col") == 0) return true;
  return false;
}

static bool IsOccluderNodeName(const std::string& name) {
  return ContainsCaseInsensitive(name, "occluder");
}

static bool IsNoDrawOrCollisionName(const std::string& name) {
  return IsShortCollisionNodeName(name) ||
         ContainsCaseInsensitive(name, "collision") ||
         ContainsCaseInsensitive(name, "nodraw") ||
         ContainsCaseInsensitive(name, "phys_proxy") ||
         ContainsCaseInsensitive(name, "walk_obstacle") ||
         IsOccluderNodeName(name);
}

static bool IsMaterialCollisionOnly(const AionMaterialDescriptor& mtl) {
  if (ContainsCaseInsensitive(mtl.name, "nodraw") ||
      ContainsCaseInsensitive(mtl.shaderName, "nodraw") ||
      ContainsCaseInsensitive(mtl.name, "collision") ||
      ContainsCaseInsensitive(mtl.name, "nowalk_obstacle") ||
      ContainsCaseInsensitive(mtl.name, "walk_obstacle")) {
    return true;
  }
  // In AION 5.0 0x0747 materials, mtlCollide >= 0.5 (flags 0xC0) marks physicalized surfaces;
  // treat it as invisible collision-only ONLY when it carries no diffuse texture.
  return mtl.mtlCollide >= 0.5f && mtl.diffuseTex.empty();
}

static bool ParseMaterialTextureRef(
  CXFile* f,
  const CHUNK_HEADER& ch,
  int offset,
  int nextChunkEnd,
  LoadedCgfMesh& outMesh,
  std::unordered_map<int32_t, AionMaterialDescriptor>& mtlByChunkId) {
  if (ch.ChunkType != ChunkType_Mtl) return false;
  const int chunkLen = (nextChunkEnd > offset) ? std::min(nextChunkEnd - offset, 16384) : 4096;
  if (chunkLen <= static_cast<int>(sizeof(CHUNK_HEADER))) return false;

  AionMaterialDescriptor desc;
  desc.chunkId = ch.ChunkID;

  auto recordTex = [&](const std::string& tex, std::string& targetSlot) {
    if (tex.empty()) return;
    if (targetSlot.empty()) targetSlot = tex;
    outMesh.textureNames.push_back(tex);
  };

  if (ch.ChunkVersion == 0x0747u && chunkLen >= 152) {
    // Common 0x0747 header up to mtlType (+144..+148) + 4B multi_mtl_counts / col_d
    uint8_t hdr152[152] = {0};
    if (f->FSeek(offset, SEEK_SET) == 0 && f->FRead(hdr152, sizeof(hdr152), 1) == 1) {
      char rawName[64] = {0};
      std::memcpy(rawName, hdr152 + 16, 64);
      desc.name = ExtractCleanString(rawName, 64);
      desc.shaderName = ExtractShaderInParens(desc.name);
      std::memcpy(&desc.alphaTest, hdr152 + 140, 4);
      std::memcpy(&desc.mtlType, hdr152 + 144, 4);

      if (desc.mtlType == 2) {
        // MTL_MULTI: Classic 5.0 0x0747 stores flags/collide at +2544/+2548 and childChunkIds at +2560
        // (compact variants < 2560B store them at +1348 and +1364).
        uint32_t multiCount = 0;
        std::memcpy(&multiCount, hdr152 + 148, 4);
        const int flagsOff = (chunkLen >= 2560) ? 2544 : 1348;
        const int idsOff = (chunkLen >= 2560) ? 2560 : 1364;
        if (chunkLen >= idsOff && f->FSeek(offset + flagsOff, SEEK_SET) == 0) {
          uint32_t tailFlags = 0;
          float tailCollide = 0.0f;
          if (f->FRead(&tailFlags, 4, 1) == 1 && f->FRead(&tailCollide, 4, 1) == 1) {
            desc.mtlFlags = tailFlags;
            desc.mtlCollide = tailCollide;
            desc.twoSided = (tailFlags & 2u) != 0;
            desc.additive = (tailFlags & 16u) != 0;
          }
          const uint32_t availIds = (chunkLen > idsOff) ? static_cast<uint32_t>((chunkLen - idsOff) / 4) : 0u;
          const uint32_t nRead = std::min<uint32_t>({multiCount, availIds, 256u});
          if (nRead > 0 && f->FSeek(offset + idsOff, SEEK_SET) == 0) {
            desc.childChunkIds.resize(nRead);
            f->FRead(desc.childChunkIds.data(), sizeof(int32_t), nRead);
          }
        }
        mtlByChunkId[ch.ChunkID] = desc;
        return true;
      }

      if (chunkLen >= static_cast<int>(sizeof(AionMtlChunkDesc0747Raw)) && f->FSeek(offset, SEEK_SET) == 0) {
        AionMtlChunkDesc0747Raw m747{};
        if (f->FRead(&m747, sizeof(m747), 1) == 1) {
          desc.diffuseColor[0] = float(m747.col_d[0]) / 255.0f;
          desc.diffuseColor[1] = float(m747.col_d[1]) / 255.0f;
          desc.diffuseColor[2] = float(m747.col_d[2]) / 255.0f;
          desc.specularColor[0] = float(m747.col_s[0]) / 255.0f;
          desc.specularColor[1] = float(m747.col_s[1]) / 255.0f;
          desc.specularColor[2] = float(m747.col_s[2]) / 255.0f;
          desc.ambientColor[0] = float(m747.col_a[0]) / 255.0f;
          desc.ambientColor[1] = float(m747.col_a[1]) / 255.0f;
          desc.ambientColor[2] = float(m747.col_a[2]) / 255.0f;
          desc.specLevel = m747.specLevel > 0.0f ? m747.specLevel : 0.28f;
          desc.specShininess = m747.specShininess > 1.0f ? m747.specShininess : 36.0f;
          desc.selfIllum = m747.selfIllum;
          desc.opacity = m747.opacity > 0.0f ? m747.opacity : 1.0f;
          if (chunkLen >= 2560 && f->FSeek(offset + 2544, SEEK_SET) == 0) {
            f->FRead(&desc.mtlFlags, 4, 1);
            f->FRead(&desc.mtlCollide, 4, 1);
            desc.twoSided = (desc.mtlFlags & 2u) != 0;
            desc.additive = (desc.mtlFlags & 16u) != 0;
          }
          recordTex(ExtractCleanString(m747.slots[1].name, 128), desc.diffuseTex);
          recordTex(ExtractCleanString(m747.slots[4].name, 128), desc.normalTex);
          recordTex(ExtractCleanString(m747.slots[7].name, 128), desc.specularTex);
          if (desc.specularTex.empty()) {
            recordTex(ExtractCleanString(m747.slots[2].name, 128), desc.specularTex);
          }
          recordTex(ExtractCleanString(m747.slots[5].name, 128), desc.emissiveTex);
          recordTex(ExtractCleanString(m747.slots[3].name, 128), desc.opacityTex);

          mtlByChunkId[ch.ChunkID] = desc;
          const bool isFallbackNoUv = (desc.diffuseTex.find("DefaultNoUVs") != std::string::npos);
          if (!IsMaterialCollisionOnly(desc) &&
              (outMesh.material.diffuseTex.empty() || (!isFallbackNoUv && outMesh.material.shaderName.empty() && !desc.diffuseTex.empty()))) {
            outMesh.material = desc;
          }
          return true;
        }
      }
    }
  } else if (ch.ChunkVersion == MTL_CHUNK_DESC_0746::VERSION) {
    if (f->FSeek(offset, SEEK_SET) == 0) {
      MTL_CHUNK_DESC_0746 m746{};
      if (f->FRead(&m746, sizeof(m746), 1) == 1) {
        desc.name = ExtractCleanString(m746.name, sizeof(m746.name));
        desc.shaderName = ExtractShaderInParens(desc.name);
        desc.mtlType = static_cast<int32_t>(m746.MtlType);
        desc.mtlFlags = static_cast<uint32_t>(m746.flags);
        desc.twoSided = (desc.mtlFlags & 2u) != 0;
        desc.additive = (desc.mtlFlags & 16u) != 0;
        recordTex(ExtractCleanString(m746.tex_d.name, sizeof(m746.tex_d.name)), desc.diffuseTex);
        recordTex(ExtractCleanString(m746.tex_b.name, sizeof(m746.tex_b.name)), desc.normalTex);
        recordTex(ExtractCleanString(m746.tex_s.name, sizeof(m746.tex_s.name)), desc.specularTex);
        recordTex(ExtractCleanString(m746.tex_g.name, sizeof(m746.tex_g.name)), desc.emissiveTex);
        mtlByChunkId[ch.ChunkID] = desc;
        if (!IsMaterialCollisionOnly(desc) && outMesh.material.diffuseTex.empty()) {
          outMesh.material = desc;
        }
        return true;
      }
    }
  } else if (ch.ChunkVersion == MTL_CHUNK_DESC_0745::VERSION) {
    if (f->FSeek(offset, SEEK_SET) == 0) {
      MTL_CHUNK_DESC_0745 m745{};
      if (f->FRead(&m745, sizeof(m745), 1) == 1) {
        desc.name = ExtractCleanString(m745.name, sizeof(m745.name));
        desc.shaderName = ExtractShaderInParens(desc.name);
        recordTex(ExtractCleanString(m745.tex_d.name, sizeof(m745.tex_d.name)), desc.diffuseTex);
        recordTex(ExtractCleanString(m745.tex_b.name, sizeof(m745.tex_b.name)), desc.normalTex);
        recordTex(ExtractCleanString(m745.tex_s.name, sizeof(m745.tex_s.name)), desc.specularTex);
        mtlByChunkId[ch.ChunkID] = desc;
        if (!IsMaterialCollisionOnly(desc) && outMesh.material.diffuseTex.empty()) {
          outMesh.material = desc;
        }
        return true;
      }
    }
  }

  // Fallback ASCII scan for unknown material variants
  if (f->FSeek(offset, SEEK_SET) == 0) {
    std::vector<char> raw(static_cast<size_t>(chunkLen), 0);
    if (f->FRead(raw.data(), 1, chunkLen) > 0) {
      std::string cur;
      for (int i = sizeof(CHUNK_HEADER); i < chunkLen; ++i) {
        const unsigned char c = static_cast<unsigned char>(raw[i]);
        if (c >= 32 && c <= 126) {
          cur.push_back(static_cast<char>(c));
        } else {
          if (cur.size() >= 5) {
            std::string low = cur;
            for (char& lc : low) lc = static_cast<char>(std::tolower(static_cast<unsigned char>(lc)));
            if (low.find(".dds") != std::string::npos || low.find(".tga") != std::string::npos || low.find(".bmp") != std::string::npos) {
              outMesh.textureNames.push_back(cur);
              if (low.find("_ddn.") != std::string::npos) recordTex(cur, desc.normalTex);
              else if (low.find("_sp.") != std::string::npos) recordTex(cur, desc.specularTex);
              else if (low.find("_illum.") != std::string::npos) recordTex(cur, desc.emissiveTex);
              else if (low.find("_mask.") != std::string::npos) recordTex(cur, desc.opacityTex);
              else if (desc.diffuseTex.empty()) desc.diffuseTex = cur;
            }
          }
          cur.clear();
        }
      }
    }
  }
  mtlByChunkId[ch.ChunkID] = desc;
  if (outMesh.material.diffuseTex.empty() && !desc.diffuseTex.empty()) {
    outMesh.material = desc;
  }
  return true;
}

static bool ParseCgfFromCXFile(CXFile* f, const char* debugName, float scale, LoadedCgfMesh& outMesh) {
  FILE_HEADER fh{};
  if (f->FRead(&fh, sizeof(fh), 1) != 1) return false;
  if (!IsSupportedCgfSignature(fh) || static_cast<uint32_t>(fh.FileType) != FileType_Geom || !IsSupportedCgfVersion(static_cast<uint32_t>(fh.Version))) {
    GetISystem()->GetILog()->LogError("Unsupported CGF header in %s (sig=%.6s ver=0x%X)", debugName, fh.Signature, fh.Version);
    return false;
  }

  outMesh.cgfVersion = static_cast<uint32_t>(fh.Version);

  if (f->FSeek(fh.ChunkTableOffset, SEEK_SET)) return false;
  int nChunks = 0;
  if (f->FRead(&nChunks, sizeof(nChunks), 1) != 1 || nChunks <= 0 || nChunks >= 100000) return false;
  outMesh.chunkCount = static_cast<uint32_t>(nChunks);

  std::vector<CHUNK_HEADER> chunks(static_cast<size_t>(nChunks));
  if (f->FRead(chunks.data(), sizeof(CHUNK_HEADER), nChunks) != nChunks) return false;

  // Compute accurate byte bounds per chunk by sorting FileOffsets so MTL chunks know exact byte length
  std::vector<int> sortedOffsets;
  sortedOffsets.reserve(static_cast<size_t>(nChunks) + 1);
  for (int i = 0; i < nChunks; ++i) sortedOffsets.push_back(chunks[i].FileOffset);
  if (fh.ChunkTableOffset > 0) sortedOffsets.push_back(fh.ChunkTableOffset);
  std::sort(sortedOffsets.begin(), sortedOffsets.end());

  std::vector<CBaseObj*> objs(static_cast<size_t>(nChunks), nullptr);
  std::unordered_map<int32_t, AionMaterialDescriptor> mtlByChunkId;
  std::vector<int32_t> mtlChunkOrder;
  int numObjs = 0;

  for (int i = 0; i < nChunks; ++i) {
    CBaseObj* obj = nullptr;
    switch (chunks[i].ChunkType) {
      case ChunkType_Node:
        obj = new CNodeCGF();
        break;
      case ChunkType_Mesh:
        obj = new CGeom();
        break;
      case ChunkType_Helper:
        obj = new CHelper();
        break;
      case ChunkType_Light:
        obj = new CLight();
        break;
      case ChunkType_Mtl: {
        auto itNext = std::upper_bound(sortedOffsets.begin(), sortedOffsets.end(), chunks[i].FileOffset);
        const int nextEnd = (itNext != sortedOffsets.end()) ? *itNext : (chunks[i].FileOffset + 4096);
        ParseMaterialTextureRef(f, chunks[i], chunks[i].FileOffset, nextEnd, outMesh, mtlByChunkId);
        mtlChunkOrder.push_back(chunks[i].ChunkID);
        break;
      }
      default:
        // Safely skip AION extended chunks (e.g. 0xCCCC0017) & bone chunks when loading static/base geometry
        break;
    }

    if (obj) {
      obj->Load(f, chunks[i].FileOffset); // Authentic Cry3DEngine CBaseObj::Load returns false on success
      objs[numObjs++] = obj;
    }
  }

  for (int i = 0; i < numObjs; ++i) {
    if (objs[i]) objs[i]->Bind(objs.data(), numObjs);
  }

  outMesh.interleavedVerts.clear();
  outMesh.packedVerts48.clear();
  outMesh.vertexColorsRaw.clear();
  outMesh.indices.clear();
  outMesh.geomVertexIndices.clear();
  outMesh.collisionVerts.clear();
  outMesh.collisionIndices.clear();
  outMesh.submeshes.clear();
  outMesh.vertexCount = 0;
  outMesh.indexCount = 0;
  outMesh.collisionVertexCount = 0;
  outMesh.collisionIndexCount = 0;
  outMesh.minBounds[0] = outMesh.minBounds[1] = outMesh.minBounds[2] = std::numeric_limits<float>::max();
  outMesh.maxBounds[0] = outMesh.maxBounds[1] = outMesh.maxBounds[2] = std::numeric_limits<float>::lowest();
  float colMinBounds[3] = {
    std::numeric_limits<float>::max(),
    std::numeric_limits<float>::max(),
    std::numeric_limits<float>::max()
  };
  float colMaxBounds[3] = {
    std::numeric_limits<float>::lowest(),
    std::numeric_limits<float>::lowest(),
    std::numeric_limits<float>::lowest()
  };

  // Group emitted faces by resolved material chunkId so multi-submaterial meshes draw with exact submesh textures/flags
  struct TriangleBucket {
    int32_t matChunkId = 0;
    AionMaterialDescriptor mat;
    std::vector<uint32_t> triIndices;
  };
  std::vector<TriangleBucket> buckets;
  std::unordered_map<int32_t, size_t> bucketByMatChunk;

  auto findFirstVisualMtl = [&]() -> const AionMaterialDescriptor* {
    for (int32_t cid : mtlChunkOrder) {
      auto it = mtlByChunkId.find(cid);
      if (it != mtlByChunkId.end() && it->second.mtlType != 2 && !IsMaterialCollisionOnly(it->second)) {
        return &it->second;
      }
    }
    return nullptr;
  };
  const AionMaterialDescriptor* fallbackVisualMtl = findFirstVisualMtl();

  // AION 5.0 exporters write CryFace::MatID as a GLOBAL index into the file's ordered list of
  // non-multi (leaf) material chunks, not as a local index into the node's MTL_MULTI children.
  // Example (na_l_yaupon_03c.cgf): leaf order [3 NoDraw, 6 Leaf, 10 Bark, 11 Bark], MULTI 9 -> [10, 11],
  // trunk faces carry MatID 2/3. Indexing childChunkIds[2/3] overflowed and fell back to the
  // texture-less MULTI descriptor, rendering those submeshes white.
  std::vector<int32_t> leafMtlOrder;
  leafMtlOrder.reserve(mtlChunkOrder.size());
  for (int32_t cid : mtlChunkOrder) {
    auto it = mtlByChunkId.find(cid);
    if (it != mtlByChunkId.end() && it->second.mtlType != 2) leafMtlOrder.push_back(cid);
  }
  auto resolveMultiChild = [&](const AionMaterialDescriptor& multi, int matId) -> int32_t {
    const auto& kids = multi.childChunkIds;
    if (kids.empty() || matId < 0) return -1;
    // 1) Global leaf index, accepted only when it is actually one of this MULTI's children.
    if (static_cast<size_t>(matId) < leafMtlOrder.size()) {
      const int32_t globalCid = leafMtlOrder[static_cast<size_t>(matId)];
      if (std::find(kids.begin(), kids.end(), globalCid) != kids.end()) return globalCid;
    }
    // 2) Classic CryEngine local child index.
    if (static_cast<size_t>(matId) < kids.size()) return kids[static_cast<size_t>(matId)];
    // 3) Max-style sub-material wrap-around.
    return kids[static_cast<size_t>(matId) % kids.size()];
  };

  auto emitCollisionFace = [&](CGeom* geom, const Matrix44* transformMat, int fi, std::unordered_map<int, uint32_t>& colDedup) {
    const CryFace& face = geom->m_pFaces[fi];
    uint32_t triIdx[3] = {0, 0, 0};
    for (int c = 0; c < 3; ++c) {
      const int vi = face[c];
      if (vi < 0 || vi >= geom->m_Chunk.nVerts) return;
      auto it = colDedup.find(vi);
      if (it != colDedup.end()) {
        triIdx[c] = it->second;
        continue;
      }
      Vec3 p = geom->m_pVertices[vi].p;
      if (transformMat) p = transformMat->TransformPointOLD(p);
      const float wx = p.x * scale;
      const float wy = p.z * scale;
      const float wz = -p.y * scale;
      const uint32_t outIdx = static_cast<uint32_t>(outMesh.collisionVerts.size() / 3);
      colDedup[vi] = outIdx;
      outMesh.collisionVerts.push_back(wx);
      outMesh.collisionVerts.push_back(wy);
      outMesh.collisionVerts.push_back(wz);
      colMinBounds[0] = std::min(colMinBounds[0], wx);
      colMinBounds[1] = std::min(colMinBounds[1], wy);
      colMinBounds[2] = std::min(colMinBounds[2], wz);
      colMaxBounds[0] = std::max(colMaxBounds[0], wx);
      colMaxBounds[1] = std::max(colMaxBounds[1], wy);
      colMaxBounds[2] = std::max(colMaxBounds[2], wz);
      triIdx[c] = outIdx;
    }
    outMesh.collisionIndices.push_back(triIdx[0]);
    outMesh.collisionIndices.push_back(triIdx[1]);
    outMesh.collisionIndices.push_back(triIdx[2]);
  };

  auto emitCollisionGeom = [&](CGeom* geom, const Matrix44* transformMat) {
    if (!geom || !geom->m_pVertices || !geom->m_pFaces || geom->m_Chunk.nVerts <= 0 || geom->m_Chunk.nFaces <= 0) {
      return;
    }
    std::unordered_map<int, uint32_t> colDedup;
    colDedup.reserve(static_cast<size_t>(geom->m_Chunk.nVerts));
    for (int fi = 0; fi < geom->m_Chunk.nFaces; ++fi) {
      emitCollisionFace(geom, transformMat, fi, colDedup);
    }
  };

  auto emitGeom = [&](CGeom* geom, const Matrix44* transformMat, int32_t nodeMatId, int32_t nodeChunkId = -1) {
    if (!geom || !geom->m_pVertices || !geom->m_pFaces || geom->m_Chunk.nVerts <= 0 || geom->m_Chunk.nFaces <= 0) {
      return;
    }
    outMesh.geomCount++;
    const int32_t meshChunkId = geom->m_ChunkHeader.ChunkID;

    // Detect mirrored sub-nodes (det3x3 < 0) and precompute inverse-transpose 3x3 for outward normals
    bool isMirroredNode = false;
    float nrmMat[9] = {1, 0, 0, 0, 1, 0, 0, 0, 1};
    bool hasCustomNrmMat = false;
    if (transformMat) {
      const float a00 = (*transformMat)(0, 0), a01 = (*transformMat)(0, 1), a02 = (*transformMat)(0, 2);
      const float a10 = (*transformMat)(1, 0), a11 = (*transformMat)(1, 1), a12 = (*transformMat)(1, 2);
      const float a20 = (*transformMat)(2, 0), a21 = (*transformMat)(2, 1), a22 = (*transformMat)(2, 2);
      const float c00 = a11 * a22 - a12 * a21;
      const float c01 = -(a10 * a22 - a12 * a20);
      const float c02 = a10 * a21 - a11 * a20;
      const float c10 = -(a01 * a22 - a02 * a21);
      const float c11 = a00 * a22 - a02 * a20;
      const float c12 = -(a00 * a21 - a01 * a20);
      const float c20 = a01 * a12 - a02 * a11;
      const float c21 = -(a00 * a12 - a02 * a10);
      const float c22 = a00 * a11 - a01 * a10;
      const float det = a00 * c00 + a01 * c01 + a02 * c02;
      if (det < -1e-7f) isMirroredNode = true;
      if (fabsf(det) > 1e-7f) {
        const float invDet = 1.0f / det;
        // Row-vector TransformVectorOLD multiplies n * M; for inverse-transpose of row-vector M,
        // v' = v * M -> n' = n * (M^-1)^T. Since c_ij is cofactor of (i,j), (M^-1)^T_{i,j} = c_ij / det.
        nrmMat[0] = c00 * invDet; nrmMat[1] = c01 * invDet; nrmMat[2] = c02 * invDet;
        nrmMat[3] = c10 * invDet; nrmMat[4] = c11 * invDet; nrmMat[5] = c12 * invDet;
        nrmMat[6] = c20 * invDet; nrmMat[7] = c21 * invDet; nrmMat[8] = c22 * invDet;
        hasCustomNrmMat = true;
      }
    }

    const AionMaterialDescriptor* nodeMtl = nullptr;
    if (nodeMatId >= 0) {
      auto it = mtlByChunkId.find(nodeMatId);
      if (it != mtlByChunkId.end()) nodeMtl = &it->second;
    }

    std::unordered_map<uint64_t, uint32_t> dedup;
    dedup.reserve(static_cast<size_t>(geom->m_Chunk.nVerts) * 2);
    std::unordered_map<int, uint32_t> colDedup;

    for (int fi = 0; fi < geom->m_Chunk.nFaces; ++fi) {
      const CryFace& face = geom->m_pFaces[fi];

      // Resolve effective face material via node's MTL_MULTI child array or direct single material
      int32_t resolvedCid = nodeMatId;
      const AionMaterialDescriptor* resolvedMtl = nodeMtl;
      if (nodeMtl && nodeMtl->mtlType == 2 && !nodeMtl->childChunkIds.empty()) {
        const int32_t childCid = resolveMultiChild(*nodeMtl, face.MatID);
        if (childCid >= 0) {
          resolvedCid = childCid;
          auto itSub = mtlByChunkId.find(resolvedCid);
          resolvedMtl = (itSub != mtlByChunkId.end()) ? &itSub->second : nullptr;
        }
      }
      if (!resolvedMtl) {
        resolvedMtl = fallbackVisualMtl;
        resolvedCid = resolvedMtl ? resolvedMtl->chunkId : 0;
        // File declares materials but every one is NoDraw/collision (col_*, weather volumes):
        // emit into physics collision mesh and do not emit untextured white triangles.
        if (!resolvedMtl && !mtlByChunkId.empty()) {
          emitCollisionFace(geom, transformMat, fi, colDedup);
          continue;
        }
      }
      if (resolvedMtl && IsMaterialCollisionOnly(*resolvedMtl)) {
        emitCollisionFace(geom, transformMat, fi, colDedup);
        continue; // Exclude collision/NoDraw triangles from visual geometry
      }
      if (resolvedMtl && resolvedMtl->mtlCollide >= 0.5f) {
        emitCollisionFace(geom, transformMat, fi, colDedup); // Physicalized visual surface: emit both collision & visual
      }

      uint32_t triVerts[3] = {0, 0, 0};
      bool validTri = true;
      for (int c = 0; c < 3; ++c) {
        const int vi = face[c];
        const int ti = (geom->m_pTexFaces) ? geom->m_pTexFaces[fi][c] : vi;
        if (vi < 0 || vi >= geom->m_Chunk.nVerts) {
          validTri = false;
          break;
        }

        const int safeTi = (geom->m_pUVs && ti >= 0 && ti < geom->m_Chunk.nTVerts) ? ti : -1;
        const uint64_t key = (uint64_t(uint32_t(vi)) << 32) | uint32_t(safeTi + 1);
        auto it = dedup.find(key);
        if (it != dedup.end()) {
          triVerts[c] = it->second;
          continue;
        }

        Vec3 p = geom->m_pVertices[vi].p;
        Vec3 n = geom->m_pVertices[vi].n;
        if (transformMat) {
          p = transformMat->TransformPointOLD(p);
          if (hasCustomNrmMat) {
            const float ox = n.x * nrmMat[0] + n.y * nrmMat[3] + n.z * nrmMat[6];
            const float oy = n.x * nrmMat[1] + n.y * nrmMat[4] + n.z * nrmMat[7];
            const float oz = n.x * nrmMat[2] + n.y * nrmMat[5] + n.z * nrmMat[8];
            const float nl = sqrtf(ox * ox + oy * oy + oz * oz);
            if (nl > 1e-6f) {
              n.x = ox / nl; n.y = oy / nl; n.z = oz / nl;
            }
          } else {
            n = transformMat->TransformVectorOLD(n);
          }
        }

        // Convert CryEngine coordinates (Z-up, Y-forward) to WebGPU/WebGL2 (Y-up, -Z-forward)
        const float wx = p.x * scale;
        const float wy = p.z * scale;
        const float wz = -p.y * scale;
        const float nx = n.x;
        const float ny = n.z;
        const float nz = -n.y;
        const float u = (safeTi >= 0) ? geom->m_pUVs[safeTi].u : 0.0f;
        const float v = (safeTi >= 0) ? geom->m_pUVs[safeTi].v : 0.0f;

        const uint32_t outIdx = static_cast<uint32_t>(outMesh.interleavedVerts.size() / 8);
        dedup[key] = outIdx;
        outMesh.interleavedVerts.push_back(wx);
        outMesh.interleavedVerts.push_back(wy);
        outMesh.interleavedVerts.push_back(wz);
        outMesh.interleavedVerts.push_back(nx);
        outMesh.interleavedVerts.push_back(ny);
        outMesh.interleavedVerts.push_back(nz);
        outMesh.interleavedVerts.push_back(u);
        outMesh.interleavedVerts.push_back(v);
        outMesh.geomVertexIndices.push_back(static_cast<uint32_t>(vi));
        outMesh.vertexMeshChunkIds.push_back(meshChunkId);
        outMesh.vertexNodeChunkIds.push_back(nodeChunkId);
        if (geom->m_pVcols) {
          outMesh.vertexColorsRaw.push_back(geom->m_pVcols[vi].r);
          outMesh.vertexColorsRaw.push_back(geom->m_pVcols[vi].g);
          outMesh.vertexColorsRaw.push_back(geom->m_pVcols[vi].b);
          outMesh.vertexColorsRaw.push_back(255u);
        } else {
          outMesh.vertexColorsRaw.push_back(255u);
          outMesh.vertexColorsRaw.push_back(255u);
          outMesh.vertexColorsRaw.push_back(255u);
          outMesh.vertexColorsRaw.push_back(255u);
        }
        triVerts[c] = outIdx;

        outMesh.minBounds[0] = std::min(outMesh.minBounds[0], wx);
        outMesh.minBounds[1] = std::min(outMesh.minBounds[1], wy);
        outMesh.minBounds[2] = std::min(outMesh.minBounds[2], wz);
        outMesh.maxBounds[0] = std::max(outMesh.maxBounds[0], wx);
        outMesh.maxBounds[1] = std::max(outMesh.maxBounds[1], wy);
        outMesh.maxBounds[2] = std::max(outMesh.maxBounds[2], wz);
      }
      if (!validTri) continue;

      auto bIt = bucketByMatChunk.find(resolvedCid);
      size_t bIdx = 0;
      if (bIt == bucketByMatChunk.end()) {
        bIdx = buckets.size();
        bucketByMatChunk[resolvedCid] = bIdx;
        TriangleBucket tb;
        tb.matChunkId = resolvedCid;
        if (resolvedMtl) tb.mat = *resolvedMtl;
        buckets.push_back(std::move(tb));
      } else {
        bIdx = bIt->second;
      }
      buckets[bIdx].triIndices.push_back(triVerts[0]);
      if (isMirroredNode) {
        buckets[bIdx].triIndices.push_back(triVerts[2]);
        buckets[bIdx].triIndices.push_back(triVerts[1]);
      } else {
        buckets[bIdx].triIndices.push_back(triVerts[1]);
        buckets[bIdx].triIndices.push_back(triVerts[2]);
      }
    }
  };

  auto isCollisionNode = [&](CNodeCGF* node) -> bool {
    const std::string nodeName = ExtractCleanString(node->m_Chunk.name, sizeof(node->m_Chunk.name));
    if (IsNoDrawOrCollisionName(nodeName)) return true;
    if (node->m_Chunk.MatID >= 0) {
      auto it = mtlByChunkId.find(node->m_Chunk.MatID);
      if (it != mtlByChunkId.end()) {
        const auto& m = it->second;
        if (m.mtlType != 2 && IsMaterialCollisionOnly(m)) return true;
        if (m.mtlType == 2 && !m.childChunkIds.empty()) {
          bool allCollision = true;
          for (int32_t cid : m.childChunkIds) {
            auto subIt = mtlByChunkId.find(cid);
            if (subIt == mtlByChunkId.end() || !IsMaterialCollisionOnly(subIt->second)) {
              allCollision = false;
              break;
            }
          }
          if (allCollision) return true;
        }
      }
    }
    return false;
  };

  bool sawBoundMeshNode = false;
  for (int i = 0; i < numObjs; ++i) {
    CBaseObj* obj = objs[i];
    if (!obj || obj->m_ChunkHeader.ChunkType != ChunkType_Node) continue;
    auto* node = static_cast<CNodeCGF*>(obj);
    if (!node->m_pObj || node->m_pObj->m_ChunkHeader.ChunkType != ChunkType_Mesh) continue;
    sawBoundMeshNode = true;
    Matrix44 mat = node->m_Chunk.tm;
    for (CNodeCGF* p = node->m_pParent; p; p = p->m_pParent) {
      mat = mat * p->m_Chunk.tm;
    }
    if (isCollisionNode(node)) {
      const std::string nodeName = ExtractCleanString(node->m_Chunk.name, sizeof(node->m_Chunk.name));
      if (!IsOccluderNodeName(nodeName)) {
        emitCollisionGeom(static_cast<CGeom*>(node->m_pObj), &mat);
      }
      continue; // Exclude collision/NoDraw/proxy mesh nodes from visual geometry
    }
    emitGeom(static_cast<CGeom*>(node->m_pObj), &mat, node->m_Chunk.MatID, node->m_ChunkHeader.ChunkID);
  }

  // Fallback: if a mesh chunk exists without any bound node, emit directly in local space
  if (!sawBoundMeshNode) {
    for (int i = 0; i < numObjs; ++i) {
      if (objs[i] && objs[i]->m_ChunkHeader.ChunkType == ChunkType_Mesh) {
        emitGeom(static_cast<CGeom*>(objs[i]), nullptr, -1);
      }
    }
  }

  for (int i = 0; i < numObjs; ++i) {
    delete objs[i];
  }

  // Pack contiguous submesh index slices
  for (const auto& b : buckets) {
    if (b.triIndices.empty()) continue;
    CgfSubmesh sm;
    sm.firstIndex = static_cast<uint32_t>(outMesh.indices.size());
    sm.indexCount = static_cast<uint32_t>(b.triIndices.size());
    sm.materialId = b.matChunkId;
    sm.material = b.mat;
    outMesh.indices.insert(outMesh.indices.end(), b.triIndices.begin(), b.triIndices.end());
    outMesh.submeshes.push_back(std::move(sm));
  }

  outMesh.vertexCount = static_cast<uint32_t>(outMesh.interleavedVerts.size() / 8);
  outMesh.indexCount = static_cast<uint32_t>(outMesh.indices.size());

  // Compute orthogonal Gram-Schmidt tangents + handedness and pack 48B vertices
  if (outMesh.vertexCount > 0) {
    const uint32_t vcCount = outMesh.vertexCount;
    std::vector<float> tan1(size_t(vcCount) * 3, 0.0f);
    std::vector<float> tan2(size_t(vcCount) * 3, 0.0f);
    for (uint32_t ti = 0; ti + 2 < outMesh.indexCount; ti += 3) {
      const uint32_t i0 = outMesh.indices[ti + 0];
      const uint32_t i1 = outMesh.indices[ti + 1];
      const uint32_t i2 = outMesh.indices[ti + 2];
      if (i0 >= vcCount || i1 >= vcCount || i2 >= vcCount) continue;
      const float* v0 = &outMesh.interleavedVerts[size_t(i0) * 8];
      const float* v1 = &outMesh.interleavedVerts[size_t(i1) * 8];
      const float* v2 = &outMesh.interleavedVerts[size_t(i2) * 8];
      const float x1 = v1[0] - v0[0], y1 = v1[1] - v0[1], z1 = v1[2] - v0[2];
      const float x2 = v2[0] - v0[0], y2 = v2[1] - v0[1], z2 = v2[2] - v0[2];
      const float s1 = v1[6] - v0[6], t1 = v1[7] - v0[7];
      const float s2 = v2[6] - v0[6], t2 = v2[7] - v0[7];
      const float det = s1 * t2 - s2 * t1;
      if (det > -1e-9f && det < 1e-9f) continue;
      const float signDet = det >= 0.0f ? 1.0f : -1.0f;
      const float sx = (x1 * t2 - x2 * t1) * signDet;
      const float sy = (y1 * t2 - y2 * t1) * signDet;
      const float sz = (z1 * t2 - z2 * t1) * signDet;
      const float bx = (x2 * s1 - x1 * s2) * signDet;
      const float by = (y2 * s1 - y1 * s2) * signDet;
      const float bz = (z2 * s1 - z1 * s2) * signDet;
      const uint32_t triIdx[3] = {i0, i1, i2};
      for (int c = 0; c < 3; ++c) {
        const size_t o = size_t(triIdx[c]) * 3;
        tan1[o + 0] += sx; tan1[o + 1] += sy; tan1[o + 2] += sz;
        tan2[o + 0] += bx; tan2[o + 1] += by; tan2[o + 2] += bz;
      }
    }

    outMesh.packedVerts48.resize(size_t(vcCount) * 48u, 0);
    for (uint32_t vi = 0; vi < vcCount; ++vi) {
      const float* srcV = &outMesh.interleavedVerts[size_t(vi) * 8];
      uint8_t* dst = &outMesh.packedVerts48[size_t(vi) * 48u];
      std::memcpy(dst, srcV, 32);

      float nx = srcV[3], ny = srcV[4], nz = srcV[5];
      const float nLenSq = nx * nx + ny * ny + nz * nz;
      if (nLenSq > 1e-8f) {
        const float invN = 1.0f / sqrtf(nLenSq);
        nx *= invN; ny *= invN; nz *= invN;
      } else {
        nx = 0.0f; ny = 1.0f; nz = 0.0f;
      }

      const size_t tOff = size_t(vi) * 3;
      const float txRaw = tan1[tOff + 0], tyRaw = tan1[tOff + 1], tzRaw = tan1[tOff + 2];
      const float nDotT = nx * txRaw + ny * tyRaw + nz * tzRaw;
      float tx = txRaw - nx * nDotT;
      float ty = tyRaw - ny * nDotT;
      float tz = tzRaw - nz * nDotT;
      float tLenSq = tx * tx + ty * ty + tz * tz;
      if (tLenSq < 1e-8f) {
        if (fabsf(ny) < 0.99f) {
          tx = nz; ty = 0.0f; tz = -nx;
        } else {
          tx = 0.0f; ty = -nz; tz = ny;
        }
        tLenSq = tx * tx + ty * ty + tz * tz;
      }
      if (tLenSq > 1e-10f) {
        const float invT = 1.0f / sqrtf(tLenSq);
        tx *= invT; ty *= invT; tz *= invT;
      } else {
        tx = 1.0f; ty = 0.0f; tz = 0.0f;
      }

      const float cx = ny * tz - nz * ty;
      const float cy = nz * tx - nx * tz;
      const float cz = nx * ty - ny * tx;
      const float handed = (cx * tan2[tOff + 0] + cy * tan2[tOff + 1] + cz * tan2[tOff + 2]) < 0.0f ? -1.0f : 1.0f;

      auto toSnorm16 = [](float val) -> int16_t {
        const float clamped = val < -1.0f ? -1.0f : (val > 1.0f ? 1.0f : val);
        return static_cast<int16_t>(clamped * 32767.0f + (clamped >= 0.0f ? 0.5f : -0.5f));
      };
      int16_t tPacked[4] = {
        toSnorm16(tx),
        toSnorm16(ty),
        toSnorm16(tz),
        static_cast<int16_t>(handed < 0.0f ? -32767 : 32767)
      };
      std::memcpy(dst + 32, tPacked, 8);

      const size_t cOff = size_t(vi) * 4u;
      if (cOff + 3 < outMesh.vertexColorsRaw.size()) {
        dst[40] = outMesh.vertexColorsRaw[cOff + 0];
        dst[41] = outMesh.vertexColorsRaw[cOff + 1];
        dst[42] = outMesh.vertexColorsRaw[cOff + 2];
        dst[43] = outMesh.vertexColorsRaw[cOff + 3];
      } else {
        dst[40] = 255u; dst[41] = 255u; dst[42] = 255u; dst[43] = 255u;
      }
    }
  }

  // Fallback physics proxy (CryEngine CStatObj::Physicalize): when no explicit col/NoDraw proxy exists,
  // build collision triangles from non-additive solid visual submeshes.
  if (outMesh.collisionIndices.empty() && outMesh.vertexCount > 0 && outMesh.indexCount >= 3) {
    outMesh.collisionVerts.resize(size_t(outMesh.vertexCount) * 3);
    for (uint32_t v = 0; v < outMesh.vertexCount; ++v) {
      outMesh.collisionVerts[size_t(v) * 3 + 0] = outMesh.interleavedVerts[size_t(v) * 8 + 0];
      outMesh.collisionVerts[size_t(v) * 3 + 1] = outMesh.interleavedVerts[size_t(v) * 8 + 1];
      outMesh.collisionVerts[size_t(v) * 3 + 2] = outMesh.interleavedVerts[size_t(v) * 8 + 2];
    }
    outMesh.collisionIndices.reserve(outMesh.indexCount);
    if (!outMesh.submeshes.empty()) {
      for (const auto& sm : outMesh.submeshes) {
        if (sm.material.additive) continue;
        const size_t end = std::min<size_t>(outMesh.indices.size(), size_t(sm.firstIndex) + sm.indexCount);
        outMesh.collisionIndices.insert(outMesh.collisionIndices.end(), outMesh.indices.begin() + sm.firstIndex, outMesh.indices.begin() + end);
      }
    } else {
      outMesh.collisionIndices = outMesh.indices;
    }
  }

  outMesh.collisionVertexCount = static_cast<uint32_t>(outMesh.collisionVerts.size() / 3);
  outMesh.collisionIndexCount = static_cast<uint32_t>(outMesh.collisionIndices.size());
  if ((outMesh.vertexCount == 0 || outMesh.indexCount == 0) &&
      (outMesh.collisionVertexCount == 0 || outMesh.collisionIndexCount == 0)) {
    outMesh.minBounds[0] = outMesh.minBounds[1] = outMesh.minBounds[2] = 0.0f;
    outMesh.maxBounds[0] = outMesh.maxBounds[1] = outMesh.maxBounds[2] = 0.0f;
    return false;
  }
  if (outMesh.vertexCount == 0 && outMesh.collisionVertexCount > 0) {
    outMesh.minBounds[0] = colMinBounds[0];
    outMesh.minBounds[1] = colMinBounds[1];
    outMesh.minBounds[2] = colMinBounds[2];
    outMesh.maxBounds[0] = colMaxBounds[0];
    outMesh.maxBounds[1] = colMaxBounds[1];
    outMesh.maxBounds[2] = colMaxBounds[2];
  }
  if (!outMesh.submeshes.empty() && !outMesh.submeshes[0].material.diffuseTex.empty()) {
    outMesh.material = outMesh.submeshes[0].material;
  }
  if (!outMesh.material.diffuseTex.empty()) {
    outMesh.primaryDiffuseTexture = outMesh.material.diffuseTex;
  } else if (!outMesh.textureNames.empty()) {
    outMesh.primaryDiffuseTexture = outMesh.textureNames[0];
  }
  return true;
}

} // namespace

bool LoadCgfWithCryEngine(const char* virtualPath, float scale, LoadedCgfMesh& outMesh) {
  ISystem* sys = GetISystem();
  if (!sys || !sys->GetIPak() || !virtualPath) return false;
  CXFile* f = new CXFile(sys->GetIPak());
  if (!f->FLoad(virtualPath)) {
    delete f;
    return false;
  }
  const bool ok = ParseCgfFromCXFile(f, virtualPath, scale, outMesh);
  f->FClose();
  delete f;
  return ok;
}

bool LoadCgfFromMemoryWithCryEngine(const char* virtualName, const uint8_t* data, size_t len, float scale, LoadedCgfMesh& outMesh) {
  if (!data || len < sizeof(FILE_HEADER)) return false;
  ISystem* sys = GetISystem();
  if (!sys || !sys->GetIPak()) return false;

  // Serve buffer transparently through CryPak virtual handle? Simpler: parse CGF directly using CXFile buffer semantics
  // Wait: reuse CryPak/CXFile by mounting as temporary store-ZIP or minimal IMemCryPak wrapper!
  // Let's mount an in-memory standard uncompressed ZIP entry or wrap directly via temporary IMemCryPak:
  struct MemOnlyPak final : public CWebCryPak {
    const uint8_t* m_ptr = nullptr;
    size_t m_size = 0;
    size_t m_pos = 0;
    FILE* m_fake = reinterpret_cast<FILE*>(uintptr_t(0x1001));
    FILE* FOpen(const char*, const char*, unsigned = 0) override { m_pos = 0; return m_fake; }
    FILE* FOpen(const char* n, const char* m, char*, int) override { return FOpen(n, m, 0); }
    size_t FRead(void* d, size_t l, size_t e, FILE* h) override {
      if (h != m_fake || !d || !l || !e) return 0;
      const size_t avail = m_pos < m_size ? m_size - m_pos : 0;
      const size_t n = std::min(avail, l * e);
      std::memcpy(d, m_ptr + m_pos, n);
      m_pos += n;
      return n / l;
    }
    int FSeek(FILE* h, long s, int md) override {
      if (h != m_fake) return -1;
      int64_t next = (md == SEEK_SET) ? s : (md == SEEK_CUR ? int64_t(m_pos) + s : int64_t(m_size) + s);
      if (next < 0 || next > int64_t(m_size)) return -1;
      m_pos = static_cast<size_t>(next);
      return 0;
    }
    long FTell(FILE* h) override { return (h == m_fake) ? static_cast<long>(m_pos) : -1L; }
    int FClose(FILE*) override { return 0; }
  } memPak;
  memPak.m_ptr = data;
  memPak.m_size = len;

  CXFile* f = new CXFile(&memPak);
  const bool loaded = f->FLoad(virtualName ? virtualName : "mem.cgf") != 0;
  const bool ok = loaded && ParseCgfFromCXFile(f, virtualName ? virtualName : "mem.cgf", scale, outMesh);
  f->FClose();
  delete f;
  CXFile::SetIPack(sys->GetIPak());
  return ok;
}

} // namespace aion_wasm
