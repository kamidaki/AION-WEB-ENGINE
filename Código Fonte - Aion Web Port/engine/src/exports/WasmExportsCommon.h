// engine/src/exports/WasmExportsCommon.h
// Shared Emscripten extern "C" export macro and cross-domain buffer reference (terrain -> physics).
#pragma once

#include "TerrainH32.h"

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#include <emscripten/heap.h>
#include <malloc.h>
#define AION_EXPORT extern "C" EMSCRIPTEN_KEEPALIVE
#else
#define AION_EXPORT extern "C"
#endif

namespace aion_wasm {
extern TerrainMeshBuffer g_lastExportedTerrain;
} // namespace aion_wasm
