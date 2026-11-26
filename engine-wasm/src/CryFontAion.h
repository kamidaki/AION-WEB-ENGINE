// engine-wasm/src/CryFontAion.h
// Genuine CryFont + FreeType 2 TrueType rasterizer for AION Classic 5.0 WASM (WebGPU/WebGL2 RGBA8 glyph atlas)
#pragma once

#include <cstdint>
#include <string>
#include <vector>

namespace aion_wasm {

struct FontRenderResult {
  bool ok = false;
  uint32_t width = 0;
  uint32_t height = 0;
  uint32_t glyphCount = 0;
  int32_t ascent = 0;
  std::vector<uint8_t> rgba8;
};

void FontSystemReset();
bool FontLoadFromPak(const char* virtualPath);
bool FontLoadFromBytes(const char* fontName, const uint8_t* data, size_t len);
bool FontMeasureText(const char* utf8Text, uint32_t pixelHeight, uint32_t& outW, uint32_t& outH);
bool FontRenderTextRgba(const char* utf8Text, uint32_t pixelHeight, uint32_t rgbaColor, FontRenderResult& outResult);
const char* FontGetLoadedName();
const char* FontGetFamilyName();
uint32_t FontGetGlyphCount();
bool FontIsLoaded();

} // namespace aion_wasm
