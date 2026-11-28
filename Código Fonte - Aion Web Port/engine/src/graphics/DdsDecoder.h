// engine-wasm/src/DdsDecoder.h
#pragma once

#include "stdafx.h"
#include <cstdint>
#include <vector>

namespace aion_wasm {

enum DdsPixelFormatCode : uint32_t {
  DDS_FMT_UNKNOWN = 0,
  DDS_FMT_RGBA8 = 1,
  DDS_FMT_BC1 = 2, // DXT1
  DDS_FMT_BC2 = 3, // DXT3
  DDS_FMT_BC3 = 4, // DXT5
  DDS_FMT_BC4 = 5, // ATI1 / BC4U
  DDS_FMT_BC5 = 6, // ATI2 / BC5U (3Dc tangent normal XY)
};

struct DdsMipLevelDesc {
  uint32_t face = 0;
  uint32_t mipLevel = 0;
  uint32_t width = 0;
  uint32_t height = 0;
  uint32_t byteOffset = 0;
  uint32_t byteSize = 0;
  uint32_t bytesPerRow = 0;
  uint32_t rgbaByteOffset = 0;
  uint32_t rgbaByteSize = 0;
};

struct DecodedDdsResult {
  uint32_t width = 0;
  uint32_t height = 0;
  uint32_t mipCount = 1;
  uint32_t validMipCount = 1;
  bool isCubemap = false;
  uint32_t faceCount = 1;
  DdsPixelFormatCode compressedFormat = DDS_FMT_UNKNOWN;
  uint32_t compressedBytesPerRow = 0;
  std::vector<uint8_t> compressedLevel0; // Raw face-0 mip-0 blocks (legacy alias)
  std::vector<uint8_t> compressedAllMips; // Contiguous raw compressed blocks across faces x validMips
  std::vector<uint8_t> rgba8Level0;       // Software-decoded RGBA8 level 0 (empty when skipped & compressed)
  std::vector<uint8_t> rgba8AllMips;      // Contiguous RGBA8 mip levels when decoded/uncompressed
  std::vector<DdsMipLevelDesc> levels;
};

bool ParseAndDecodeDds(const uint8_t* bytes, size_t len, DecodedDdsResult& out, bool wantRgbaFallback = true);

} // namespace aion_wasm
