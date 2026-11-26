// engine-wasm/src/DdsDecoder.cpp
#include "DdsDecoder.h"
#include "dds.h"
#include <algorithm>
#include <cstring>

namespace aion_wasm {

namespace {

inline uint16_t ReadU16LE(const uint8_t* p) {
  return uint16_t(p[0]) | (uint16_t(p[1]) << 8);
}

inline uint32_t ReadU32LE(const uint8_t* p) {
  return uint32_t(p[0]) | (uint32_t(p[1]) << 8) | (uint32_t(p[2]) << 16) | (uint32_t(p[3]) << 24);
}

inline uint64_t ReadU64LE(const uint8_t* p) {
  return uint64_t(ReadU32LE(p)) | (uint64_t(ReadU32LE(p + 4)) << 32);
}

inline void DecodeRgb565(uint16_t c, uint8_t& r, uint8_t& g, uint8_t& b) {
  uint8_t r5 = (c >> 11) & 0x1F;
  uint8_t g6 = (c >> 5) & 0x3F;
  uint8_t b5 = c & 0x1F;
  r = uint8_t((r5 << 3) | (r5 >> 2));
  g = uint8_t((g6 << 2) | (g6 >> 4));
  b = uint8_t((b5 << 3) | (b5 >> 2));
}

inline void DecodeDxtColorBlock(const uint8_t* blk, uint8_t outRgba[16][4], bool dxt1AlphaMode) {
  const uint16_t c0 = ReadU16LE(blk);
  const uint16_t c1 = ReadU16LE(blk + 2);
  uint8_t pal[4][4];
  DecodeRgb565(c0, pal[0][0], pal[0][1], pal[0][2]);
  pal[0][3] = 255;
  DecodeRgb565(c1, pal[1][0], pal[1][1], pal[1][2]);
  pal[1][3] = 255;

  if (!dxt1AlphaMode || c0 > c1) {
    pal[2][0] = uint8_t((2 * pal[0][0] + pal[1][0]) / 3);
    pal[2][1] = uint8_t((2 * pal[0][1] + pal[1][1]) / 3);
    pal[2][2] = uint8_t((2 * pal[0][2] + pal[1][2]) / 3);
    pal[2][3] = 255;

    pal[3][0] = uint8_t((pal[0][0] + 2 * pal[1][0]) / 3);
    pal[3][1] = uint8_t((pal[0][1] + 2 * pal[1][1]) / 3);
    pal[3][2] = uint8_t((pal[0][2] + 2 * pal[1][2]) / 3);
    pal[3][3] = 255;
  } else {
    pal[2][0] = uint8_t((pal[0][0] + pal[1][0]) / 2);
    pal[2][1] = uint8_t((pal[0][1] + pal[1][1]) / 2);
    pal[2][2] = uint8_t((pal[0][2] + pal[1][2]) / 2);
    pal[2][3] = 255;

    pal[3][0] = 0;
    pal[3][1] = 0;
    pal[3][2] = 0;
    pal[3][3] = 0;
  }

  const uint32_t lut = ReadU32LE(blk + 4);
  for (int i = 0; i < 16; ++i) {
    const int idx = (lut >> (i * 2)) & 0x3;
    outRgba[i][0] = pal[idx][0];
    outRgba[i][1] = pal[idx][1];
    outRgba[i][2] = pal[idx][2];
    outRgba[i][3] = pal[idx][3];
  }
}

void DecompressDxt(const uint8_t* src, uint32_t width, uint32_t height, DdsPixelFormatCode fmt, std::vector<uint8_t>& outRgba) {
  outRgba.assign(size_t(width) * size_t(height) * 4, 255);
  const uint32_t blocksX = std::max<uint32_t>(1, (width + 3) / 4);
  const uint32_t blocksY = std::max<uint32_t>(1, (height + 3) / 4);
  const uint32_t blockBytes = (fmt == DDS_FMT_BC1) ? 8 : 16;

  for (uint32_t by = 0; by < blocksY; ++by) {
    for (uint32_t bx = 0; bx < blocksX; ++bx) {
      const uint8_t* blk = src + (size_t(by) * blocksX + bx) * blockBytes;
      uint8_t rgba[16][4];

      if (fmt == DDS_FMT_BC1) {
        DecodeDxtColorBlock(blk, rgba, true);
      } else if (fmt == DDS_FMT_BC2) {
        DecodeDxtColorBlock(blk + 8, rgba, false);
        const uint64_t alphaBits = ReadU64LE(blk);
        for (int i = 0; i < 16; ++i) {
          const uint8_t a4 = uint8_t((alphaBits >> (i * 4)) & 0xF);
          rgba[i][3] = uint8_t((a4 << 4) | a4);
        }
      } else { // DDS_FMT_BC3 / DXT5
        DecodeDxtColorBlock(blk + 8, rgba, false);
        const uint8_t a0 = blk[0];
        const uint8_t a1 = blk[1];
        uint8_t ap[8];
        ap[0] = a0;
        ap[1] = a1;
        if (a0 > a1) {
          for (int k = 1; k <= 6; ++k) ap[k + 1] = uint8_t(((7 - k) * a0 + k * a1) / 7);
        } else {
          for (int k = 1; k <= 4; ++k) ap[k + 1] = uint8_t(((5 - k) * a0 + k * a1) / 5);
          ap[6] = 0;
          ap[7] = 255;
        }
        uint64_t abits = 0;
        for (int b = 0; b < 6; ++b) abits |= (uint64_t(blk[2 + b]) << (b * 8));
        for (int i = 0; i < 16; ++i) {
          const uint8_t aidx = uint8_t((abits >> (i * 3)) & 0x7);
          rgba[i][3] = ap[aidx];
        }
      }

      for (uint32_t py = 0; py < 4; ++py) {
        const uint32_t y = by * 4 + py;
        if (y >= height) continue;
        for (uint32_t px = 0; px < 4; ++px) {
          const uint32_t x = bx * 4 + px;
          if (x >= width) continue;
          const int si = int(py * 4 + px);
          const size_t di = (size_t(y) * width + x) * 4;
          outRgba[di + 0] = rgba[si][0];
          outRgba[di + 1] = rgba[si][1];
          outRgba[di + 2] = rgba[si][2];
          outRgba[di + 3] = rgba[si][3];
        }
      }
    }
  }
}

} // namespace

bool ParseAndDecodeDds(const uint8_t* bytes, size_t len, DecodedDdsResult& out) {
  if (!bytes || len < 4 + sizeof(DDS_HEADER)) return false;
  if (bytes[0] != 'D' || bytes[1] != 'D' || bytes[2] != 'S' || bytes[3] != ' ') return false;

  DDS_HEADER hdr{};
  std::memcpy(&hdr, bytes + 4, sizeof(DDS_HEADER));
  if (hdr.dwSize != 124 || hdr.dwWidth == 0 || hdr.dwHeight == 0) return false;

  out.width = hdr.dwWidth;
  out.height = hdr.dwHeight;
  out.mipCount = hdr.dwMipMapCount > 0 ? hdr.dwMipMapCount : 1;

  const uint8_t* pixelPtr = bytes + 4 + sizeof(DDS_HEADER);
  const size_t avail = len - (4 + sizeof(DDS_HEADER));

  if ((hdr.ddspf.dwFlags & DDS_FOURCC) != 0) {
    const uint32_t fcc = hdr.ddspf.dwFourCC;
    if (fcc == MAKEFOURCC('D','X','T','1')) {
      out.compressedFormat = DDS_FMT_BC1;
    } else if (fcc == MAKEFOURCC('D','X','T','2') || fcc == MAKEFOURCC('D','X','T','3')) {
      out.compressedFormat = DDS_FMT_BC2;
    } else if (fcc == MAKEFOURCC('D','X','T','4') || fcc == MAKEFOURCC('D','X','T','5')) {
      out.compressedFormat = DDS_FMT_BC3;
    } else {
      return false;
    }

    const uint32_t blocksX = std::max<uint32_t>(1, (out.width + 3) / 4);
    const uint32_t blocksY = std::max<uint32_t>(1, (out.height + 3) / 4);
    const uint32_t blockBytes = (out.compressedFormat == DDS_FMT_BC1) ? 8 : 16;
    const size_t level0Size = size_t(blocksX) * size_t(blocksY) * blockBytes;
    if (avail < level0Size) return false;

    out.compressedBytesPerRow = blocksX * blockBytes;
    out.compressedLevel0.assign(pixelPtr, pixelPtr + level0Size);
    DecompressDxt(pixelPtr, out.width, out.height, out.compressedFormat, out.rgba8Level0);
    return true;
  }

  // Uncompressed 24-bit BGR / 32-bit BGRA or RGBA
  const uint32_t bpp = hdr.ddspf.dwRGBBitCount;
  if (bpp == 32 && avail >= size_t(out.width) * out.height * 4) {
    out.compressedFormat = DDS_FMT_RGBA8;
    out.compressedBytesPerRow = out.width * 4;
    out.rgba8Level0.resize(size_t(out.width) * out.height * 4);
    const bool isBgra = (hdr.ddspf.dwRBitMask == 0x00FF0000);
    for (size_t i = 0, n = size_t(out.width) * out.height; i < n; ++i) {
      const uint8_t c0 = pixelPtr[i * 4 + 0];
      const uint8_t c1 = pixelPtr[i * 4 + 1];
      const uint8_t c2 = pixelPtr[i * 4 + 2];
      const uint8_t c3 = (hdr.ddspf.dwABitMask != 0) ? pixelPtr[i * 4 + 3] : 255;
      out.rgba8Level0[i * 4 + 0] = isBgra ? c2 : c0;
      out.rgba8Level0[i * 4 + 1] = c1;
      out.rgba8Level0[i * 4 + 2] = isBgra ? c0 : c2;
      out.rgba8Level0[i * 4 + 3] = c3;
    }
    return true;
  }
  if (bpp == 24 && avail >= size_t(out.width) * out.height * 3) {
    out.compressedFormat = DDS_FMT_RGBA8;
    out.compressedBytesPerRow = out.width * 4;
    out.rgba8Level0.resize(size_t(out.width) * out.height * 4);
    for (size_t i = 0, n = size_t(out.width) * out.height; i < n; ++i) {
      out.rgba8Level0[i * 4 + 0] = pixelPtr[i * 3 + 2];
      out.rgba8Level0[i * 4 + 1] = pixelPtr[i * 3 + 1];
      out.rgba8Level0[i * 4 + 2] = pixelPtr[i * 3 + 0];
      out.rgba8Level0[i * 4 + 3] = 255;
    }
    return true;
  }

  return false;
}

} // namespace aion_wasm
