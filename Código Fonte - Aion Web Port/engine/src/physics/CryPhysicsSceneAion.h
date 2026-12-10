// engine-wasm/src/CryPhysicsSceneAion.h
// Authentic CryPhysics (CPhysicalWorld + CGeomManager) & CryEntitySystem (CIDGenerator) + AION brush.lst parser.
#pragma once

#include <cstdint>
#include <string>
#include <vector>

namespace aion_wasm {

struct BrushGeometryEntry {
  std::string filename;
  int32_t flags = 0;
  bool isCollisionOnly = false;
  float minBBox[3] = {0, 0, 0};
  float maxBBox[3] = {0, 0, 0};
};

struct BrushInstanceEntry {
  int32_t rawId = 0;
  int32_t geomIndex = -1;
  int32_t materialId = -1;
  int32_t flags = 0;
  uint32_t eventMask = 0;
  bool isCollisionOnly = false;
  // Column-major 4x4 WebGPU model matrix (converted from CryMatrix34 Z-up -> Y-up, scaled by user worldScale)
  float modelMatrix[16] = {1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1};
  float worldPos[3] = {0, 0, 0};
};

struct ParsedBrushScene {
  uint32_t version = 0;
  std::vector<BrushGeometryEntry> geoms;
  std::vector<BrushInstanceEntry> instances;
};

struct ParsedObjectsScene {
  uint32_t version = 0;
  uint32_t count = 0;
  // Flat packed records of 6 floats each: [wx, wy, wz, scale, yawRad, vegIdxFloat]
  std::vector<float> flatRecords;
};

struct RaycastResult {
  bool hit = false;
  int32_t entityId = -1;
  int32_t isTerrain = 0;
  float distance = 0.0f;
  float hitPos[3] = {0.0f, 0.0f, 0.0f};
  float hitNormal[3] = {0.0f, 1.0f, 0.0f};
  std::string entityLabel;
};

struct LivingPlayerState {
  bool active = false;
  int32_t entityId = -1;
  float pos[3] = {0.0f, 0.0f, 0.0f};
  float vel[3] = {0.0f, 0.0f, 0.0f};
  float groundHeight = 0.0f;
  float groundNormal[3] = {0.0f, 1.0f, 0.0f};
  bool bFlying = false;
  bool bOnStairs = false;
  bool bInWater = false;
  int32_t moveMode = 0; // 0=ground/air, 1=flight, 2=glide, 3=swim
  float camOffset[3] = {0.0f, 0.0f, 0.0f};
};

struct SpringArmResult {
  bool occluded = false;
  float hitDistance = 0.0f;
  float resolvedDistance = 0.0f;
  float cameraPos[3] = {0.0f, 0.0f, 0.0f};
  float hitPos[3] = {0.0f, 0.0f, 0.0f};
  float hitNormal[3] = {0.0f, 1.0f, 0.0f};
};

void PhysicsResetWorld();
bool PhysicsRegisterTerrainTriMesh(
  const float* verticesStride8,
  uint32_t vertCount,
  const uint32_t* indices,
  uint32_t indexCount,
  const uint8_t* surfaceIds = nullptr,
  uint32_t surfaceCount = 0
);
int32_t PhysicsRegisterEntityBox(const char* label, const float minBounds[3], const float maxBounds[3], int32_t preferredId = -1);
int32_t PhysicsRegisterEntityObb(
  const char* label,
  const float center[3],
  const float halfExtents[3],
  const float rot3x3ColMajor[9],
  int32_t preferredId = -1
);
int32_t PhysicsRegisterTriMesh(
  const char* label,
  const float* vertsStride3WebGpu,
  uint32_t vertCount,
  const uint32_t* indices,
  uint32_t indexCount,
  const float* modelMatrix16 = nullptr,
  int32_t preferredId = -1
);
bool PhysicsUpdateEntityBox(int32_t entityId, const float minBounds[3], const float maxBounds[3]);
bool PhysicsUnregisterEntity(int32_t entityId);
bool PhysicsRaycast(const float origin[3], const float dir[3], float maxDist, RaycastResult& outResult);
uint32_t PhysicsGetEntityCount();

int32_t PhysicsCreateLivingPlayer(float x, float y, float z, float radius = 0.4f, float height = 1.8f);
bool PhysicsSetLivingPlayerPos(float x, float y, float z, bool resetVelocity = true);
bool PhysicsStepLivingPlayer(
  float dt,
  float wishVelX,
  float wishVelY,
  float wishVelZ,
  int jumpFlag,
  int flyMode,
  LivingPlayerState& outState
);
bool PhysicsGetLivingPlayerState(LivingPlayerState& outState);
bool PhysicsComputeCameraSpringArm(
  float pivotX, float pivotY, float pivotZ,
  float camDirX, float camDirY, float camDirZ,
  float desiredDist,
  float minDist,
  float radiusPad,
  float smoothAlpha,
  bool resetHistory,
  SpringArmResult& outResult
);

bool ParseBrushLstFromPak(const char* virtualPath, float worldScale, ParsedBrushScene& outScene);
bool ParseBrushLstBytes(const uint8_t* data, size_t len, float worldScale, ParsedBrushScene& outScene);

bool ParseObjectsLstFromPak(const char* virtualPath, float mapWorldSize, ParsedObjectsScene& outObjects);
bool ParseObjectsLstBytes(const uint8_t* data, size_t len, float mapWorldSize, ParsedObjectsScene& outObjects);

} // namespace aion_wasm
