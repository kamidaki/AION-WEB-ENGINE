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
};

struct DecodedDdsResult {
  uint32_t width = 0;
  uint32_t height = 0;
  uint32_t mipCount = 1;
  DdsPixelFormatCode compressedFormat = DDS_FMT_UNKNOWN;
  uint32_t compressedBytesPerRow = 0;
  std::vector<uint8_t> compressedLevel0; // Raw BC1/BC2/BC3 blocks for native GPU upload
  std::vector<uint8_t> rgba8Level0;      // Software-decoded RGBA8 fallback for WebGPU/WebGL2
};

bool ParseAndDecodeDds(const uint8_t* bytes, size_t len, DecodedDdsResult& out);

} // namespace aion_wasm
