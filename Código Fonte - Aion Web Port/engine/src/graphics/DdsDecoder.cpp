// engine-wasm/src/DdsDecoder.cpp
// Full-chain DDS decoder: BC1/BC2/BC3/BC4(ATI1)/BC5(ATI2), DX10 header,
// Cubemaps (6 faces x N mips), and uncompressed 8/16/24/32/16F formats -> RGBA8.
#include "DdsDecoder.h"
#include "dds.h"
#include <algorithm>
#include <cmath>
#include <cstring>

namespace aion_wasm {

namespace {

constexpr uint32_t kDdsCaps2Cubemap = 0x00000200u;

struct DdsHeaderDx10 {
  uint32_t dxgiFormat;
  uint32_t resourceDimension;
  uint32_t miscFlag;
  uint32_t arraySize;
  uint32_t miscFlags2;
};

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

inline float HalfToFloat(uint16_t h) {
  const uint32_t sign = (uint32_t(h & 0x8000u)) << 16;
  uint32_t exp = (h >> 10) & 0x1Fu;
  uint32_t mant = h & 0x03FFu;
  if (exp == 0) {
    if (mant == 0) return 0.0f;
    while ((mant & 0x0400u) == 0) {
      mant <<= 1;
      --exp;
    }
    ++exp;
    mant &= ~0x0400u;
  } else if (exp == 31) {
    return 0.0f;
  }
  const uint32_t fBits = sign | ((exp + 112u) << 23) | (mant << 13);
  float val = 0.0f;
  std::memcpy(&val, &fBits, sizeof(val));
  return val;
}

inline uint8_t ExtractMaskedChannel(uint32_t pixel, uint32_t mask, uint8_t fallback) {
  if (mask == 0u) return fallback;
  int shift = 0;
  uint32_t m = mask;
  while ((m & 1u) == 0u) {
    m >>= 1;
    ++shift;
  }
  const uint32_t maxVal = m;
  if (maxVal == 0u) return fallback;
  const uint32_t v = (pixel & mask) >> shift;
  if (maxVal == 255u) return static_cast<uint8_t>(v);
  return static_cast<uint8_t>((v * 255u + maxVal / 2u) / maxVal);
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

inline void DecodeBc4ChannelBlock(const uint8_t* blk, uint8_t outCh[16]) {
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
    outCh[i] = ap[aidx];
  }
}

inline uint32_t GetBlockBytes(DdsPixelFormatCode fmt) {
  return (fmt == DDS_FMT_BC1 || fmt == DDS_FMT_BC4) ? 8u : 16u;
}

void DecompressBlockSlice(const uint8_t* src, uint32_t width, uint32_t height, DdsPixelFormatCode fmt, uint8_t* outRgba) {
  const uint32_t blocksX = std::max<uint32_t>(1, (width + 3) / 4);
  const uint32_t blocksY = std::max<uint32_t>(1, (height + 3) / 4);
  const uint32_t blockBytes = GetBlockBytes(fmt);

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
      } else if (fmt == DDS_FMT_BC3) {
        DecodeDxtColorBlock(blk + 8, rgba, false);
        uint8_t alphaCh[16];
        DecodeBc4ChannelBlock(blk, alphaCh);
        for (int i = 0; i < 16; ++i) rgba[i][3] = alphaCh[i];
      } else if (fmt == DDS_FMT_BC4) {
        uint8_t redCh[16];
        DecodeBc4ChannelBlock(blk, redCh);
        for (int i = 0; i < 16; ++i) {
          rgba[i][0] = rgba[i][1] = rgba[i][2] = redCh[i];
          rgba[i][3] = 255;
        }
      } else { // DDS_FMT_BC5 (ATI2 / 3Dc): XY tangent normal with Z reconstruction
        uint8_t chX[16], chY[16];
        DecodeBc4ChannelBlock(blk, chX);
        DecodeBc4ChannelBlock(blk + 8, chY);
        for (int i = 0; i < 16; ++i) {
          const float nx = (float(chX[i]) / 255.0f) * 2.0f - 1.0f;
          const float ny = (float(chY[i]) / 255.0f) * 2.0f - 1.0f;
          const float nzSq = std::max(0.0f, 1.0f - nx * nx - ny * ny);
          const float nz = std::sqrt(nzSq);
          const float nz01 = std::max(0.0f, std::min(1.0f, nz * 0.5f + 0.5f));
          rgba[i][0] = chX[i];
          rgba[i][1] = chY[i];
          rgba[i][2] = static_cast<uint8_t>(nz01 * 255.0f + 0.5f);
          rgba[i][3] = 255;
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

inline float Clamp01(float x) {
  return x < 0.0f ? 0.0f : (x > 1.0f ? 1.0f : x);
}

void DecodeUncompressedSlice(
  const uint8_t* src,
  uint32_t width,
  uint32_t height,
  const DDS_PIXELFORMAT& pf,
  bool isFloat16x4,
  uint8_t* outRgba) {
  const size_t n = size_t(width) * size_t(height);
  if (isFloat16x4) {
    for (size_t i = 0; i < n; ++i) {
      const float r = Clamp01(HalfToFloat(ReadU16LE(src + i * 8 + 0)));
      const float g = Clamp01(HalfToFloat(ReadU16LE(src + i * 8 + 2)));
      const float b = Clamp01(HalfToFloat(ReadU16LE(src + i * 8 + 4)));
      const float a = Clamp01(HalfToFloat(ReadU16LE(src + i * 8 + 6)));
      outRgba[i * 4 + 0] = static_cast<uint8_t>(r * 255.0f + 0.5f);
      outRgba[i * 4 + 1] = static_cast<uint8_t>(g * 255.0f + 0.5f);
      outRgba[i * 4 + 2] = static_cast<uint8_t>(b * 255.0f + 0.5f);
      outRgba[i * 4 + 3] = static_cast<uint8_t>(a * 255.0f + 0.5f);
    }
    return;
  }

  const uint32_t bpp = pf.dwRGBBitCount;
  if (bpp == 32) {
    const uint32_t rM = pf.dwRBitMask ? pf.dwRBitMask : 0x00FF0000u;
    const uint32_t gM = pf.dwGBitMask ? pf.dwGBitMask : 0x0000FF00u;
    const uint32_t bM = pf.dwBBitMask ? pf.dwBBitMask : 0x000000FFu;
    const uint32_t aM = pf.dwABitMask;
    if (rM == 0x00FF0000u && gM == 0x0000FF00u && bM == 0x000000FFu) {
      for (size_t i = 0; i < n; ++i) {
        outRgba[i * 4 + 0] = src[i * 4 + 2];
        outRgba[i * 4 + 1] = src[i * 4 + 1];
        outRgba[i * 4 + 2] = src[i * 4 + 0];
        outRgba[i * 4 + 3] = (aM != 0u) ? src[i * 4 + 3] : 255;
      }
      return;
    }
    if (rM == 0x000000FFu && gM == 0x0000FF00u && bM == 0x00FF0000u) {
      for (size_t i = 0; i < n; ++i) {
        outRgba[i * 4 + 0] = src[i * 4 + 0];
        outRgba[i * 4 + 1] = src[i * 4 + 1];
        outRgba[i * 4 + 2] = src[i * 4 + 2];
        outRgba[i * 4 + 3] = (aM != 0u) ? src[i * 4 + 3] : 255;
      }
      return;
    }
    for (size_t i = 0; i < n; ++i) {
      const uint32_t px = ReadU32LE(src + i * 4);
      outRgba[i * 4 + 0] = ExtractMaskedChannel(px, rM, 0);
      outRgba[i * 4 + 1] = ExtractMaskedChannel(px, gM, 0);
      outRgba[i * 4 + 2] = ExtractMaskedChannel(px, bM, 0);
      outRgba[i * 4 + 3] = ExtractMaskedChannel(px, aM, 255);
    }
    return;
  }

  if (bpp == 24) {
    const bool isRgb = (pf.dwRBitMask == 0x000000FFu);
    for (size_t i = 0; i < n; ++i) {
      outRgba[i * 4 + 0] = isRgb ? src[i * 3 + 0] : src[i * 3 + 2];
      outRgba[i * 4 + 1] = src[i * 3 + 1];
      outRgba[i * 4 + 2] = isRgb ? src[i * 3 + 2] : src[i * 3 + 0];
      outRgba[i * 4 + 3] = 255;
    }
    return;
  }

  if (bpp == 16) {
    const bool isLumiAlpha = (pf.dwRBitMask == 0x00FFu && pf.dwGBitMask == 0u && pf.dwBBitMask == 0u && pf.dwABitMask == 0xFF00u);
    const uint32_t rM = pf.dwRBitMask ? pf.dwRBitMask : 0xF800u;
    const uint32_t gM = pf.dwGBitMask ? pf.dwGBitMask : 0x07E0u;
    const uint32_t bM = pf.dwBBitMask ? pf.dwBBitMask : 0x001Fu;
    for (size_t i = 0; i < n; ++i) {
      const uint16_t px = ReadU16LE(src + i * 2);
      if (isLumiAlpha) {
        const uint8_t l = uint8_t(px & 0xFFu);
        outRgba[i * 4 + 0] = l;
        outRgba[i * 4 + 1] = l;
        outRgba[i * 4 + 2] = l;
        outRgba[i * 4 + 3] = uint8_t((px >> 8) & 0xFFu);
      } else {
        outRgba[i * 4 + 0] = ExtractMaskedChannel(px, rM, 0);
        outRgba[i * 4 + 1] = ExtractMaskedChannel(px, gM, 0);
        outRgba[i * 4 + 2] = ExtractMaskedChannel(px, bM, 0);
        outRgba[i * 4 + 3] = ExtractMaskedChannel(px, pf.dwABitMask, 255);
      }
    }
    return;
  }

  if (bpp == 8) {
    const bool alphaOnly = (pf.dwABitMask == 0xFFu && pf.dwRBitMask == 0u);
    for (size_t i = 0; i < n; ++i) {
      const uint8_t v = src[i];
      if (alphaOnly) {
        outRgba[i * 4 + 0] = 255;
        outRgba[i * 4 + 1] = 255;
        outRgba[i * 4 + 2] = 255;
        outRgba[i * 4 + 3] = v;
      } else {
        outRgba[i * 4 + 0] = v;
        outRgba[i * 4 + 1] = v;
        outRgba[i * 4 + 2] = v;
        outRgba[i * 4 + 3] = 255;
      }
    }
  }
}

} // namespace

bool ParseAndDecodeDds(const uint8_t* bytes, size_t len, DecodedDdsResult& out, bool wantRgbaFallback) {
  if (!bytes || len < 4 + sizeof(DDS_HEADER)) return false;
  if (bytes[0] != 'D' || bytes[1] != 'D' || bytes[2] != 'S' || bytes[3] != ' ') return false;

  DDS_HEADER hdr{};
  std::memcpy(&hdr, bytes + 4, sizeof(DDS_HEADER));
  if (hdr.dwSize != 124 || hdr.dwWidth == 0 || hdr.dwHeight == 0) return false;

  out.width = hdr.dwWidth;
  out.height = hdr.dwHeight;
  out.mipCount = hdr.dwMipMapCount > 0 ? hdr.dwMipMapCount : 1;
  out.isCubemap = (hdr.dwCubemapFlags & kDdsCaps2Cubemap) != 0u;
  out.faceCount = out.isCubemap ? 6u : 1u;
  out.levels.clear();
  out.compressedLevel0.clear();
  out.compressedAllMips.clear();
  out.rgba8Level0.clear();
  out.rgba8AllMips.clear();

  size_t headerTotal = 4 + sizeof(DDS_HEADER);
  bool hasDx10 = false;
  DdsHeaderDx10 dx10{};
  if ((hdr.ddspf.dwFlags & DDS_FOURCC) != 0 && hdr.ddspf.dwFourCC == MAKEFOURCC('D','X','1','0')) {
    if (len < headerTotal + sizeof(DdsHeaderDx10)) return false;
    std::memcpy(&dx10, bytes + headerTotal, sizeof(DdsHeaderDx10));
    headerTotal += sizeof(DdsHeaderDx10);
    hasDx10 = true;
    if ((dx10.miscFlag & 0x4u) != 0u) {
      out.isCubemap = true;
      out.faceCount = 6u;
    }
  }

  const uint8_t* pixelPtr = bytes + headerTotal;
  const size_t avail = len - headerTotal;

  bool isFloat16x4 = false;
  bool isCompressed = false;
  uint32_t rawBytesPerPixel = 0;

  if (hasDx10) {
    switch (dx10.dxgiFormat) {
      case 70: case 71: case 72: out.compressedFormat = DDS_FMT_BC1; isCompressed = true; break;
      case 73: case 74: case 75: out.compressedFormat = DDS_FMT_BC2; isCompressed = true; break;
      case 76: case 77: case 78: out.compressedFormat = DDS_FMT_BC3; isCompressed = true; break;
      case 79: case 80: case 81: out.compressedFormat = DDS_FMT_BC4; isCompressed = true; break;
      case 82: case 83: case 84: out.compressedFormat = DDS_FMT_BC5; isCompressed = true; break;
      case 10: out.compressedFormat = DDS_FMT_RGBA8; isFloat16x4 = true; rawBytesPerPixel = 8; break;
      case 28: case 29: case 87: case 88:
        out.compressedFormat = DDS_FMT_RGBA8;
        rawBytesPerPixel = 4;
        break;
      default: return false;
    }
  } else if ((hdr.ddspf.dwFlags & DDS_FOURCC) != 0) {
    const uint32_t fcc = hdr.ddspf.dwFourCC;
    if (fcc == MAKEFOURCC('D','X','T','1')) {
      out.compressedFormat = DDS_FMT_BC1;
      isCompressed = true;
    } else if (fcc == MAKEFOURCC('D','X','T','2') || fcc == MAKEFOURCC('D','X','T','3')) {
      out.compressedFormat = DDS_FMT_BC2;
      isCompressed = true;
    } else if (fcc == MAKEFOURCC('D','X','T','4') || fcc == MAKEFOURCC('D','X','T','5')) {
      out.compressedFormat = DDS_FMT_BC3;
      isCompressed = true;
    } else if (fcc == MAKEFOURCC('A','T','I','1') || fcc == MAKEFOURCC('B','C','4','U')) {
      out.compressedFormat = DDS_FMT_BC4;
      isCompressed = true;
    } else if (fcc == MAKEFOURCC('A','T','I','2') || fcc == MAKEFOURCC('B','C','5','U')) {
      out.compressedFormat = DDS_FMT_BC5;
      isCompressed = true;
    } else if (fcc == 113u) { // D3DFMT_A16B16G16R16F
      out.compressedFormat = DDS_FMT_RGBA8;
      isFloat16x4 = true;
      rawBytesPerPixel = 8;
    } else {
      return false;
    }
  } else {
    const uint32_t bpp = hdr.ddspf.dwRGBBitCount;
    if (bpp != 32 && bpp != 24 && bpp != 16 && bpp != 8) return false;
    out.compressedFormat = DDS_FMT_RGBA8;
    rawBytesPerPixel = bpp / 8;
  }

  // Compute mip chain layout per face and determine exact valid mip count fitting in avail
  auto calcMipSize = [&](uint32_t w, uint32_t h, uint32_t& outBpr) -> size_t {
    if (isCompressed) {
      const uint32_t bx = std::max<uint32_t>(1, (w + 3) / 4);
      const uint32_t by = std::max<uint32_t>(1, (h + 3) / 4);
      const uint32_t bb = GetBlockBytes(out.compressedFormat);
      outBpr = bx * bb;
      return size_t(outBpr) * size_t(by);
    }
    outBpr = w * rawBytesPerPixel;
    return size_t(outBpr) * size_t(h);
  };

  uint32_t bpr0 = 0;
  const size_t level0Size = calcMipSize(out.width, out.height, bpr0);
  if (avail < level0Size) return false;

  // Cubemaps require all 6 faces; degrade safely to 1 face only if truncated mid-face
  if (out.isCubemap && avail < level0Size * 6u) {
    out.isCubemap = false;
    out.faceCount = 1u;
  }

  uint32_t validMips = 0;
  size_t perFaceTotal = 0;
  uint32_t maxDeclaredMips = std::min<uint32_t>(out.mipCount, 16u);
  for (uint32_t m = 0; m < maxDeclaredMips; ++m) {
    const uint32_t mw = std::max<uint32_t>(1u, out.width >> m);
    const uint32_t mh = std::max<uint32_t>(1u, out.height >> m);
    uint32_t mbpr = 0;
    const size_t msz = calcMipSize(mw, mh, mbpr);
    if ((perFaceTotal + msz) * out.faceCount > avail) break;
    perFaceTotal += msz;
    ++validMips;
    if (mw == 1u && mh == 1u) break;
  }
  if (validMips == 0) {
    validMips = 1;
    perFaceTotal = level0Size;
  }
  out.validMipCount = validMips;

  if (isCompressed) {
    out.compressedBytesPerRow = bpr0;
    const size_t totalCompressed = perFaceTotal * out.faceCount;
    out.compressedAllMips.assign(pixelPtr, pixelPtr + totalCompressed);
    out.compressedLevel0.assign(pixelPtr, pixelPtr + level0Size);
  } else {
    out.compressedBytesPerRow = out.width * 4;
  }

  const bool buildRgbaAll = !isCompressed || wantRgbaFallback;
  size_t rgbaCursor = 0;
  if (buildRgbaAll) {
    size_t totalRgbaBytes = 0;
    for (uint32_t f = 0; f < out.faceCount; ++f) {
      for (uint32_t m = 0; m < validMips; ++m) {
        const uint32_t mw = std::max<uint32_t>(1u, out.width >> m);
        const uint32_t mh = std::max<uint32_t>(1u, out.height >> m);
        totalRgbaBytes += size_t(mw) * size_t(mh) * 4u;
      }
    }
    out.rgba8AllMips.resize(totalRgbaBytes);
  }

  out.levels.reserve(size_t(out.faceCount) * validMips);
  for (uint32_t f = 0; f < out.faceCount; ++f) {
    size_t faceOff = size_t(f) * perFaceTotal;
    for (uint32_t m = 0; m < validMips; ++m) {
      const uint32_t mw = std::max<uint32_t>(1u, out.width >> m);
      const uint32_t mh = std::max<uint32_t>(1u, out.height >> m);
      uint32_t mbpr = 0;
      const size_t msz = calcMipSize(mw, mh, mbpr);
      const uint8_t* mipSrc = pixelPtr + faceOff;

      DdsMipLevelDesc desc{};
      desc.face = f;
      desc.mipLevel = m;
      desc.width = mw;
      desc.height = mh;
      desc.byteOffset = isCompressed ? static_cast<uint32_t>(faceOff) : 0u;
      desc.byteSize = isCompressed ? static_cast<uint32_t>(msz) : 0u;
      desc.bytesPerRow = isCompressed ? mbpr : (mw * 4u);

      if (buildRgbaAll) {
        const size_t rgbaSz = size_t(mw) * size_t(mh) * 4u;
        desc.rgbaByteOffset = static_cast<uint32_t>(rgbaCursor);
        desc.rgbaByteSize = static_cast<uint32_t>(rgbaSz);
        uint8_t* dst = out.rgba8AllMips.data() + rgbaCursor;
        if (isCompressed) {
          DecompressBlockSlice(mipSrc, mw, mh, out.compressedFormat, dst);
        } else {
          DecodeUncompressedSlice(mipSrc, mw, mh, hdr.ddspf, isFloat16x4, dst);
        }
        rgbaCursor += rgbaSz;
      }

      out.levels.push_back(desc);
      faceOff += msz;
    }
  }

  if (buildRgbaAll && !out.levels.empty() && out.levels[0].rgbaByteSize > 0) {
    out.rgba8Level0.assign(
      out.rgba8AllMips.data(),
      out.rgba8AllMips.data() + out.levels[0].rgbaByteSize
    );
  }
  return true;
}

} // namespace aion_wasm
