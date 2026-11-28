// engine-wasm/src/CryMovieAion.h
// Etapa 8: Authentic CryMovie sequence runtime (.seq camera/FOV/fade/letterbox/audio/subtitle
// spline evaluation using CryEngine TCB/Catmull-Rom + Quaternion SLERP) + CutScenes.xml / CutSceneMovies.xml catalogs.
#pragma once

#include <cstdint>

namespace aion_wasm {

void MovieSystemReset();

// Indexes CutScenes.xml / cutscene/cutscenes.xml (isMovieCatalog=0)
// or cutscene/cutscenemovies.xml (isMovieCatalog=1), supporting both UTF-8/UTF-16LE XML and 0x80 Binary XML.
uint32_t MovieIndexCatalogFromPak(const char* virtualPath, bool isMovieCatalog);
uint32_t MovieGetCatalogCount();
const char* MovieLookupJson(uint32_t cutsceneId, bool isMovie);

bool MovieLoadSeqFromPak(const char* virtualPath);
bool MovieLoadSeqBytes(const char* seqName, const uint8_t* data, uint32_t len);
bool MovieLoadSubtitlesFromPak(const char* virtualPath);
bool MovieLoadSubtitlesBytes(const uint8_t* data, uint32_t len);

// Starts cutscene playback using loaded sequence (or resolves sequence from catalog by ID).
bool MoviePlay(uint32_t cutsceneId, bool isMovie, uint32_t objectId, uint32_t questId, bool canSkip);
void MovieStop();

// Advances timeline by dtSec and returns 1 if actively playing, 0 when finished or idle.
int MovieStep(float dtSec);
const char* MovieGetStateJson();

} // namespace aion_wasm
