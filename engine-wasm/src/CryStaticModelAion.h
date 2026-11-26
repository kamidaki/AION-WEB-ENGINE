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
};

struct LoadedCgfMesh {
  std::vector<float> interleavedVerts; // [px, py, pz, nx, ny, nz, u, v] converted to WebGPU Y-up (-Z forward)
  std::vector<uint32_t> indices;
  std::vector<uint32_t> geomVertexIndices; // Maps each expanded render vertex back to source CryVertex index (for CrySkinFull)
  uint32_t vertexCount = 0;
  uint32_t indexCount = 0;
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
