// engine-wasm/src/CryStaticModelAion.h
#pragma once

#include "stdafx.h"
#include "Geom.h"
#include "Node.h"
#include "Helper.h"
#include "Light.h"
#include <string>
#include <vector>

namespace aion_wasm {

struct AionMaterialDescriptor {
  int32_t chunkId = -1;
  int32_t mtlType = 1;
  uint32_t mtlFlags = 0;
  float mtlCollide = 0.0f;
  bool twoSided = false;
  bool additive = false;
  std::string name;
  std::string shaderName;
  std::string diffuseTex;
  std::string normalTex;
  std::string specularTex;
  std::string emissiveTex;
  std::string opacityTex;
  float diffuseColor[3] = {1.0f, 1.0f, 1.0f};
  float specularColor[3] = {1.0f, 1.0f, 1.0f};
  float ambientColor[3] = {1.0f, 1.0f, 1.0f};
  float specLevel = 0.28f;
  float specShininess = 36.0f;
  float selfIllum = 0.0f;
  float opacity = 1.0f;
  float alphaTest = 0.0f;
  std::vector<int32_t> childChunkIds;
};

struct CgfSubmesh {
  uint32_t firstIndex = 0;
  uint32_t indexCount = 0;
  int32_t materialId = 0;
  AionMaterialDescriptor material;
};

struct LoadedCgfMesh {
  std::vector<float> interleavedVerts; // [px, py, pz, nx, ny, nz, u, v] converted to WebGPU Y-up (-Z forward)
  std::vector<uint8_t> packedVerts48;  // 48B/vertex: pos(12) + nrm(12) + uv(8) + tangent_snorm16x4(8) + vcolor_rgba8(4) + pad(4)
  std::vector<uint8_t> vertexColorsRaw; // RGBA8 per visual vertex during emitGeom
  std::vector<uint32_t> indices;
  std::vector<uint32_t> geomVertexIndices; // Maps each expanded render vertex back to source CryVertex index (for CrySkinFull)
  std::vector<int32_t> vertexMeshChunkIds; // Source ChunkType_Mesh ChunkID per visual vertex (for multi-mesh skinned CGFs)
  std::vector<int32_t> vertexNodeChunkIds; // Optional source CNodeCGF ChunkID per visual vertex (used by CGA rigid node skinning)
  std::vector<float> collisionVerts;       // [px, py, pz] converted to WebGPU Y-up (-Z forward)
  std::vector<uint32_t> collisionIndices;  // Triangle indices into collisionVerts
  std::vector<CgfSubmesh> submeshes;
  uint32_t vertexCount = 0;
  uint32_t indexCount = 0;
  uint32_t collisionVertexCount = 0;
  uint32_t collisionIndexCount = 0;
  uint32_t cgfVersion = 0;
  uint32_t chunkCount = 0;
  uint32_t geomCount = 0;
  float minBounds[3] = {0.0f, 0.0f, 0.0f};
  float maxBounds[3] = {0.0f, 0.0f, 0.0f};
  std::string primaryDiffuseTexture;
  AionMaterialDescriptor material;
  std::vector<std::string> textureNames;
};

bool LoadCgfWithCryEngine(const char* virtualPath, float scale, LoadedCgfMesh& outMesh);
bool LoadCgfFromMemoryWithCryEngine(const char* virtualName, const uint8_t* data, size_t len, float scale, LoadedCgfMesh& outMesh);

} // namespace aion_wasm
