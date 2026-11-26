// engine-wasm/src/CryFontAion.cpp
// Genuine FreeType 2 rasterizer integrated with CWebCryPak streaming (AIONAtreia.ttf / AsiaFontNHH).

#include "CryFontAion.h"
#include "WebSystemPal.h"

#include <ft2build.h>
#include FT_FREETYPE_H

#include <algorithm>
#include <cmath>
#include <cstring>

namespace aion_wasm {

namespace {

static FT_Library g_ftLib = nullptr;
static FT_Face g_ftFace = nullptr;
static std::vector<uint8_t> g_fontDataBuffer;
static std::string g_loadedFontPath;
static std::string g_loadedFamilyName;
static uint32_t g_totalGlyphCount = 0;

static void CleanupFace() {
  if (g_ftFace) {
    FT_Done_Face(g_ftFace);
    g_ftFace = nullptr;
  }
  g_fontDataBuffer.clear();
  g_loadedFontPath.clear();
  g_loadedFamilyName.clear();
  g_totalGlyphCount = 0;
}

static bool EnsureLibrary() {
  if (g_ftLib) return true;
  if (FT_Init_FreeType(&g_ftLib) != 0) {
    g_ftLib = nullptr;
    return false;
  }
  return true;
}

static std::vector<uint32_t> DecodeUtf8(const char* str) {
  std::vector<uint32_t> cps;
  if (!str) return cps;
  const uint8_t* p = reinterpret_cast<const uint8_t*>(str);
  while (*p) {
    uint8_t b0 = *p++;
    if (b0 < 0x80) {
      cps.push_back(b0);
    } else if ((b0 & 0xE0) == 0xC0 && (p[0] & 0xC0) == 0x80) {
      uint32_t cp = ((uint32_t)(b0 & 0x1F) << 6) | (uint32_t)(p[0] & 0x3F);
      p += 1;
      cps.push_back(cp);
    } else if ((b0 & 0xF0) == 0xE0 && (p[0] & 0xC0) == 0x80 && (p[1] & 0xC0) == 0x80) {
      uint32_t cp = ((uint32_t)(b0 & 0x0F) << 12) | ((uint32_t)(p[0] & 0x3F) << 6) | (uint32_t)(p[1] & 0x3F);
      p += 2;
      cps.push_back(cp);
    } else if ((b0 & 0xF8) == 0xF0 && (p[0] & 0xC0) == 0x80 && (p[1] & 0xC0) == 0x80 && (p[2] & 0xC0) == 0x80) {
      uint32_t cp = ((uint32_t)(b0 & 0x07) << 18) | ((uint32_t)(p[0] & 0x3F) << 12) | ((uint32_t)(p[1] & 0x3F) << 6) | (uint32_t)(p[2] & 0x3F);
      p += 3;
      cps.push_back(cp);
    } else {
      cps.push_back(0x3F); // '?'
    }
  }
  return cps;
}

} // namespace

void FontSystemReset() {
  CleanupFace();
  if (g_ftLib) {
    FT_Done_FreeType(g_ftLib);
    g_ftLib = nullptr;
  }
}

bool FontLoadFromPak(const char* virtualPath) {
  if (!virtualPath || !*virtualPath) return false;
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes) || bytes.empty()) {
    GetWebCrySystem()->GetWebLog()->LogError("CryFont failed to read font from VFS: %s", virtualPath);
    return false;
  }
  return FontLoadFromBytes(virtualPath, bytes.data(), bytes.size());
}

bool FontLoadFromBytes(const char* fontName, const uint8_t* data, size_t len) {
  if (!data || len < 64) return false;
  if (!EnsureLibrary()) return false;

  std::vector<uint8_t> copy(data, data + len);
  FT_Face nextFace = nullptr;
  if (FT_New_Memory_Face(g_ftLib, copy.data(), static_cast<FT_Long>(copy.size()), 0, &nextFace) != 0 || !nextFace) {
    GetWebCrySystem()->GetWebLog()->LogError("CryFont FreeType2 FT_New_Memory_Face failed for %s (%u B)", fontName ? fontName : "mem", (unsigned)len);
    return false;
  }

  FT_Error selErr = FT_Select_Charmap(nextFace, ft_encoding_unicode);
  if (selErr != 0) {
    GetWebCrySystem()->GetWebLog()->LogError("CryFont FT_Select_Charmap(unicode) err=%d (num_charmaps=%d)", selErr, nextFace->num_charmaps);
  }

  CleanupFace();
  g_fontDataBuffer = std::move(copy);
  g_ftFace = nextFace;
  g_loadedFontPath = fontName ? fontName : "memory.ttf";
  g_loadedFamilyName = g_ftFace->family_name ? g_ftFace->family_name : "AION TrueType";
  g_totalGlyphCount = static_cast<uint32_t>(std::max<long>(0, g_ftFace->num_glyphs));

  GetWebCrySystem()->GetWebLog()->Log(
    "CryFont FreeType2 loaded '%s' (family='%s', glyphs=%u, charmaps=%d, active=%d)",
    g_loadedFontPath.c_str(), g_loadedFamilyName.c_str(), g_totalGlyphCount, g_ftFace->num_charmaps, g_ftFace->charmap ? 1 : 0
  );
  return true;
}

bool FontMeasureText(const char* utf8Text, uint32_t pixelHeight, uint32_t& outW, uint32_t& outH) {
  outW = 0;
  outH = 0;
  if (!g_ftFace || !utf8Text || !*utf8Text) return false;

  const uint32_t clampedH = std::max(8u, std::min(128u, pixelHeight));
  FT_Set_Pixel_Sizes(g_ftFace, 0, clampedH);

  const std::vector<uint32_t> cps = DecodeUtf8(utf8Text);
  if (cps.empty()) return false;

  int32_t penX = 0;
  int32_t maxTop = 0;
  int32_t maxBottom = 0;
  FT_UInt prevGlyphIdx = 0;
  const bool hasKerning = FT_HAS_KERNING(g_ftFace) != 0;

  for (uint32_t cp : cps) {
    FT_UInt gIdx = FT_Get_Char_Index(g_ftFace, cp);
    if (hasKerning && prevGlyphIdx && gIdx) {
      FT_Vector delta{};
      if (FT_Get_Kerning(g_ftFace, prevGlyphIdx, gIdx, ft_kerning_default, &delta) == 0) {
        penX += static_cast<int32_t>(delta.x >> 6);
      }
    }
    if (FT_Load_Glyph(g_ftFace, gIdx, FT_LOAD_DEFAULT | FT_LOAD_NO_AUTOHINT | FT_LOAD_NO_BITMAP) == 0) {
      penX += static_cast<int32_t>(g_ftFace->glyph->advance.x >> 6);
      const int32_t top = static_cast<int32_t>(g_ftFace->glyph->metrics.horiBearingY >> 6);
      const int32_t h = static_cast<int32_t>(g_ftFace->glyph->metrics.height >> 6);
      maxTop = std::max(maxTop, top);
      maxBottom = std::max(maxBottom, std::max(0, h - top));
    }
    prevGlyphIdx = gIdx;
  }

  outW = static_cast<uint32_t>(std::max<int32_t>(8, std::min<int32_t>(1024, penX + 12)));
  outH = static_cast<uint32_t>(std::max<int32_t>(clampedH + 8, maxTop + maxBottom + 10));
  return true;
}

bool FontRenderTextRgba(const char* utf8Text, uint32_t pixelHeight, uint32_t rgbaColor, FontRenderResult& outResult) {
  outResult = FontRenderResult{};
  if (!g_ftFace || !utf8Text || !*utf8Text) return false;

  const uint32_t clampedH = std::max(8u, std::min(128u, pixelHeight));
  FT_Error pxErr = FT_Set_Pixel_Sizes(g_ftFace, 0, clampedH);
  if (pxErr != 0) {
    GetWebCrySystem()->GetWebLog()->LogError("CryFont FT_Set_Pixel_Sizes(%u) err=%d", clampedH, pxErr);
  }

  const std::vector<uint32_t> cps = DecodeUtf8(utf8Text);
  if (cps.empty()) return false;

  struct RasterGlyph {
    int32_t drawX = 0;
    int32_t top = 0;
    int32_t width = 0;
    int32_t rows = 0;
    std::vector<uint8_t> gray;
  };

  std::vector<RasterGlyph> glyphs;
  glyphs.reserve(cps.size());

  int32_t penX = 0;
  int32_t maxAscent = static_cast<int32_t>(clampedH * 3 / 4);
  int32_t maxDescent = static_cast<int32_t>(clampedH / 4);
  FT_UInt prevGlyphIdx = 0;
  const bool hasKerning = FT_HAS_KERNING(g_ftFace) != 0;

  for (uint32_t cp : cps) {
    FT_UInt gIdx = FT_Get_Char_Index(g_ftFace, cp);
    if (hasKerning && prevGlyphIdx && gIdx) {
      FT_Vector delta{};
      if (FT_Get_Kerning(g_ftFace, prevGlyphIdx, gIdx, ft_kerning_default, &delta) == 0) {
        penX += static_cast<int32_t>(delta.x >> 6);
      }
    }
    FT_Error loadErr = FT_Load_Glyph(g_ftFace, gIdx, FT_LOAD_RENDER | FT_LOAD_NO_AUTOHINT | FT_LOAD_NO_BITMAP);
    if (loadErr != 0) {
      GetWebCrySystem()->GetWebLog()->LogError("CryFont FT_Load_Glyph(cp=U+%04X, idx=%u) err=%d", cp, gIdx, loadErr);
      prevGlyphIdx = gIdx;
      continue;
    }

    FT_GlyphSlot slot = g_ftFace->glyph;
    RasterGlyph rg;
    rg.drawX = penX + slot->bitmap_left;
    rg.top = slot->bitmap_top;
    rg.width = slot->bitmap.width;
    rg.rows = slot->bitmap.rows;
    if (rg.width > 0 && rg.rows > 0 && slot->bitmap.buffer) {
      rg.gray.resize(static_cast<size_t>(rg.width) * static_cast<size_t>(rg.rows));
      const int pitch = std::abs(slot->bitmap.pitch);
      if (slot->bitmap.pixel_mode == ft_pixel_mode_mono) {
        for (int r = 0; r < rg.rows; ++r) {
          const uint8_t* srcRow = slot->bitmap.buffer + r * pitch;
          uint8_t* dstRow = rg.gray.data() + static_cast<size_t>(r) * rg.width;
          for (int c = 0; c < rg.width; ++c) {
            dstRow[c] = (srcRow[c >> 3] & (0x80 >> (c & 7))) ? 255 : 0;
          }
        }
      } else {
        for (int r = 0; r < rg.rows; ++r) {
          const uint8_t* srcRow = slot->bitmap.buffer + r * pitch;
          std::memcpy(rg.gray.data() + static_cast<size_t>(r) * rg.width, srcRow, static_cast<size_t>(rg.width));
        }
      }
    }
    maxAscent = std::max(maxAscent, rg.top);
    maxDescent = std::max(maxDescent, std::max(0, rg.rows - rg.top));
    glyphs.push_back(std::move(rg));
    penX += static_cast<int32_t>(slot->advance.x >> 6);
    prevGlyphIdx = gIdx;
  }

  const uint32_t padX = 8;
  const uint32_t padY = 6;
  const uint32_t outW = static_cast<uint32_t>(std::max<int32_t>(16, std::min<int32_t>(1024, penX + static_cast<int32_t>(padX * 2) + 2)));
  const uint32_t outH = static_cast<uint32_t>(std::max<int32_t>(16, std::min<int32_t>(256, maxAscent + maxDescent + static_cast<int32_t>(padY * 2) + 2)));
  const int32_t baselineY = static_cast<int32_t>(padY) + maxAscent;

  outResult.ok = true;
  outResult.width = outW;
  outResult.height = outH;
  outResult.glyphCount = static_cast<uint32_t>(glyphs.size());
  outResult.ascent = maxAscent;
  outResult.rgba8.assign(static_cast<size_t>(outW) * static_cast<size_t>(outH) * 4, 0);

  // Subtle translucent dark backing pill for readability over terrain/sky
  for (uint32_t y = 0; y < outH; ++y) {
    for (uint32_t x = 0; x < outW; ++x) {
      const size_t idx = (static_cast<size_t>(y) * outW + x) * 4;
      outResult.rgba8[idx + 0] = 6;
      outResult.rgba8[idx + 1] = 14;
      outResult.rgba8[idx + 2] = 24;
      outResult.rgba8[idx + 3] = 165;
    }
  }

  const uint8_t cr = static_cast<uint8_t>((rgbaColor >> 24) & 0xFF);
  const uint8_t cg = static_cast<uint8_t>((rgbaColor >> 16) & 0xFF);
  const uint8_t cb = static_cast<uint8_t>((rgbaColor >> 8) & 0xFF);
  const uint8_t ca = static_cast<uint8_t>(rgbaColor & 0xFF);

  auto blitPass = [&](int32_t offX, int32_t offY, uint8_t rCol, uint8_t gCol, uint8_t bCol, float alphaScale) {
    for (const auto& rg : glyphs) {
      if (rg.gray.empty()) continue;
      const int32_t baseDstX = static_cast<int32_t>(padX) + rg.drawX + offX;
      const int32_t baseDstY = baselineY - rg.top + offY;
      for (int32_t gy = 0; gy < rg.rows; ++gy) {
        const int32_t dy = baseDstY + gy;
        if (dy < 0 || dy >= static_cast<int32_t>(outH)) continue;
        for (int32_t gx = 0; gx < rg.width; ++gx) {
          const int32_t dx = baseDstX + gx;
          if (dx < 0 || dx >= static_cast<int32_t>(outW)) continue;
          const uint8_t cov = rg.gray[static_cast<size_t>(gy) * rg.width + gx];
          if (cov == 0) continue;
          const float srcA = (static_cast<float>(cov) / 255.0f) * (static_cast<float>(ca) / 255.0f) * alphaScale;
          const size_t idx = (static_cast<size_t>(dy) * outW + dx) * 4;
          const float dstA = static_cast<float>(outResult.rgba8[idx + 3]) / 255.0f;
          const float outA = srcA + dstA * (1.0f - srcA);
          outResult.rgba8[idx + 0] = static_cast<uint8_t>(std::min(255.0f, rCol * srcA + outResult.rgba8[idx + 0] * (1.0f - srcA)));
          outResult.rgba8[idx + 1] = static_cast<uint8_t>(std::min(255.0f, gCol * srcA + outResult.rgba8[idx + 1] * (1.0f - srcA)));
          outResult.rgba8[idx + 2] = static_cast<uint8_t>(std::min(255.0f, bCol * srcA + outResult.rgba8[idx + 2] * (1.0f - srcA)));
          outResult.rgba8[idx + 3] = static_cast<uint8_t>(std::min(255.0f, outA * 255.0f));
        }
      }
    }
  };

  // 1px shadow + crisp foreground glyph pass
  blitPass(1, 1, 0, 0, 0, 0.9f);
  blitPass(0, 0, cr, cg, cb, 1.0f);
  return true;
}

const char* FontGetLoadedName() { return g_loadedFontPath.c_str(); }
const char* FontGetFamilyName() { return g_loadedFamilyName.c_str(); }
uint32_t FontGetGlyphCount() { return g_totalGlyphCount; }
bool FontIsLoaded() { return g_ftFace != nullptr; }

} // namespace aion_wasm
