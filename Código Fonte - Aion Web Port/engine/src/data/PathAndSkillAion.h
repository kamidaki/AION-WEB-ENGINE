// engine-wasm/src/PathAndSkillAion.h
// Etapa 6: CPathFileReader (.pth + Line-of-Sight + .seq CryMovie flight/windstream spline)
// and SkillGraph / ChainGraph combo graph integrated with ClientCatalogsAion.
#pragma once

#include <cstdint>
#include <string>
#include <vector>

namespace aion_wasm {

void PathAndSkillReset();

// CPathFileReader ('PATH' 0x50415448 + delta-compressed grids + obstacles + LoS + .seq splines)
bool PathLoadBinaryBytes(const uint8_t* data, size_t len);
bool PathLoadSeqBytes(const char* seqName, const uint8_t* data, size_t len);
bool PathLoadSeqFromPak(const char* virtualPath);
void PathClearObstacles();
void PathAddObstacleBox(float minX, float minY, float minZ, float maxX, float maxY, float maxZ);
bool PathCheckLineOfSight(float x1, float y1, float z1, float x2, float y2, float z2, float stepSize = 0.5f);
const char* PathFindDetourJson(float startX, float startY, float startZ, float endX, float endY, float endZ);
float PathGetSeqDurationSec();
uint32_t PathGetSeqKeyCount();
const char* PathEvalSeqAtTimeJson(float timeSec);

// SkillGraph / ChainGraph clean-room resolver (Game.dll SkillGraph.cpp + ChainGraph)
void ChainGraphReset();
bool ChainGraphAddVertex(uint32_t skillId, uint32_t tier, uint32_t reqLevel);
bool ChainGraphAddEdge(const char* preCategory, uint32_t nextSkillId, const char* nextName, uint32_t reqLevel, uint32_t probPercent, uint32_t timeWindowMs);
uint32_t ChainGraphBuildFromLoadedCatalog();
uint32_t ChainGraphGetEdgeCount();
const char* ChainGraphQueryNextJson(const char* triggerCategoryOrSkillName, uint32_t playerClassId, uint32_t weaponType);

} // namespace aion_wasm
