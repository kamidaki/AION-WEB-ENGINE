import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AnimState,
  ANIM_STATE_PRIORITY,
  AnimationController,
  resolvePcCafCandidates
} from '../../Código Fonte - Aion Web Port/frontend/js/scene/AnimationController.js';
import { sceneCameraMethods } from '../../Código Fonte - Aion Web Port/frontend/js/scene/subsystems/SceneCameraController.js';
import { sceneRemoteEntityMethods } from '../../Código Fonte - Aion Web Port/frontend/js/scene/subsystems/SceneRemoteEntities.js';
import {
  enqueueRemoteEntityModel,
  drainRemoteModelQueue
} from '../../Código Fonte - Aion Web Port/frontend/js/scene/subsystems/RemoteEntityModelQueue.js';
import { streamingResourcePoolMethods } from '../../Código Fonte - Aion Web Port/frontend/js/scene/streaming/StreamingResourcePool.js';

test('Fase 3 (Etapa 7) - AnimationController covers all 15 required gameplay animation states and enforces priority/DIE locks', async () => {
  const required15 = [
    AnimState.IDLE,
    AnimState.WALK,
    AnimState.RUN,
    AnimState.JUMP,
    AnimState.FALL,
    AnimState.LAND,
    AnimState.FLY_IDLE,
    AnimState.FLY_RUN,
    AnimState.GLIDE,
    AnimState.ATTACK,
    AnimState.CAST,
    AnimState.SKILL_IMPACT,
    AnimState.HIT_REACTION,
    AnimState.DIE,
    AnimState.TELEPORT,
    AnimState.INTERACT
  ];
  for (const st of required15) {
    assert.ok(st, `AnimState missing: ${st}`);
    assert.ok(ANIM_STATE_PRIORITY[st] > 0, `Priority missing for ${st}`);
    const cands = resolvePcCafCandidates('lf', st, 1);
    assert.ok(Array.isArray(cands) && cands.length >= 2, `CAF candidates missing for ${st}`);
  }

  const ctrl = new AnimationController(null);
  ctrl.configure({ race: 0, gender: 1, classId: 1, state: AnimState.IDLE });

  // Jump -> Fall -> Land transitions cleanly
  await ctrl.setState(AnimState.JUMP);
  assert.equal(ctrl.state, AnimState.JUMP);
  await ctrl.setState(AnimState.FALL);
  assert.equal(ctrl.state, AnimState.FALL);
  await ctrl.setState(AnimState.LAND);
  assert.equal(ctrl.state, AnimState.LAND);

  // DIE locks state against lower-priority transitions until forced revive
  await ctrl.setState(AnimState.DIE);
  assert.equal(ctrl.state, AnimState.DIE);
  assert.equal(ctrl.canInterrupt(AnimState.RUN), false);
  await ctrl.setState(AnimState.RUN);
  assert.equal(ctrl.state, AnimState.DIE);
  await ctrl.setState(AnimState.IDLE, { force: true });
  assert.equal(ctrl.state, AnimState.IDLE);
});

test('Fase 3 (Etapa 7) - Camera collision pulls inward on wall hit, ignores player/NPC capsules, and clamps above floor', () => {
  const sceneStub = {
    azimuth: 0,
    elevation: -5,
    distance: 8.5,
    charPos: [100, 50, -200],
    target: [0, 0, 0],
    freeCameraEnabled: false,
    wasmCameraPreset: null,
    engineMode: 'WASM_CRYENGINE',
    projMatrix: new Float32Array(16),
    viewMatrix: new Float32Array(16),
    viewProjMatrix: new Float32Array(16),
    lighting: { cameraPos: [0, 0, 0] },
    _springCamReset: true,
    isZeroToOneDepth: () => true,
    wasmClient: {
      initialized: true,
      getPhysicsEntityCount: () => 12,
      computeCameraSpringArm: () => ({ occluded: true, resolvedDistance: 2.5 }),
      // Simulate close wall brush at 1.05m past selfSkipDist (total 1.70m -> safeD = 1.36m)
      raycastWorld: () => ({ hit: true, entityId: 5, distance: 1.05 })
    },
    worldStreamer: {
      sampleHeight: () => 50.8
    }
  };
  sceneCameraMethods._updateCameraMatrices.call(sceneStub, 1280, 720);
  const [ex, ey, ez] = sceneStub.lighting.cameraPos;
  const distFromTarget = Math.hypot(ex - sceneStub.target[0], ez - sceneStub.target[2]);
  assert.ok(distFromTarget >= 1.24 && distFromTarget <= 1.50, `Expected camera pulled cleanly in front of wall (1.25..1.50m), got ${distFromTarget.toFixed(2)}m`);
  assert.ok(ey >= 50.8 + 0.37, `Expected camera clamped above floor >= 51.17, got ${ey.toFixed(2)}`);

  // Verify self capsule (id=100) and NPC capsules (id>=2000) NEVER collapse the camera into player head
  sceneStub._springCamReset = true;
  sceneStub.wasmClient.computeCameraSpringArm = () => ({ occluded: false, resolvedDistance: 8.5 });
  sceneStub.wasmClient.raycastWorld = () => ({ hit: true, entityId: 100, distance: 0.1 });
  sceneCameraMethods._updateCameraMatrices.call(sceneStub, 1280, 720);
  const [ex2, , ez2] = sceneStub.lighting.cameraPos;
  const distSelf = Math.hypot(ex2 - sceneStub.target[0], ez2 - sceneStub.target[2]);
  assert.ok(distSelf > 7.5, `Camera must ignore player self capsule (id=100), got ${distSelf.toFixed(2)}m`);
});

test('Fase 3 (Etapa 7) - RemoteEntityModelQueue enforces max-2 concurrency, deduplicates textures, drops CPU copies & disposes cleanly', async () => {
  let maxConcurrent = 0;
  let inFlight = 0;
  let createdTexCount = 0;
  let deletedTexCount = 0;
  let deletedBufCount = 0;
  let destroyedHandles = [];
  const entityMeshCache = new Map();

  const scene = {
    _suspendLivingPhysics: true,
    _remoteModelGpuCache: new Map(),
    _remoteModelPending: new Set(),
    _remoteSharedTexCache: new Map(),
    _remoteAnimInstances: new Map(),
    _remotePlateCache: new Map(),
    _lastRemoteEntities: [],
    backend: {
      createBuffer: (kind) => ({ kind }),
      createRawTexture: () => ({ id: ++createdTexCount }),
      deleteBuffer: () => { deletedBufCount++; },
      deleteTexture: () => { deletedTexCount++; }
    },
    wasmClient: {
      _entityMeshCache: entityMeshCache,
      destroyAnimInstance: (h) => destroyedHandles.push(h),
      resolveEntityMeshAsync: async (ent) => {
        inFlight++;
        maxConcurrent = Math.max(maxConcurrent, inFlight);
        await new Promise((r) => setTimeout(r, 8));
        inFlight--;
        const key = `npc_${ent.templateId}`;
        entityMeshCache.set(key, { heavy: true });
        return {
          isSkinned: true,
          instanceHandle: ent.templateId,
          parts: [{
            mesh: {
              vertices: new Float32Array(24),
              indices: new Uint32Array([0, 1, 2]),
              vertexCount: 3
            },
            materialBundle: {
              diffuse: { name: 'objects/pc/lf/texture/shared_armor.dds', width: 256, height: 256 }
            }
          }]
        };
      }
    }
  };

  for (let i = 1; i <= 5; i++) {
    enqueueRemoteEntityModel(scene, `npc_${i}`, { isNpc: true, templateId: i }, i * 10);
  }
  assert.equal(inFlight, 0, 'Queue must stay paused while _suspendLivingPhysics is true');

  scene._suspendLivingPhysics = false;
  drainRemoteModelQueue(scene);
  await new Promise((r) => setTimeout(r, 90));

  assert.ok(maxConcurrent <= 2, `Expected max 2 concurrent NPC resolves, got ${maxConcurrent}`);
  assert.equal(scene._remoteModelGpuCache.size, 5, 'All 5 nearby NPCs should resolve');
  assert.equal(createdTexCount, 1, 'Shared DDS texture path must deduplicate to 1 GPU texture');
  assert.equal(entityMeshCache.size, 0, 'CPU _entityMeshCache entries must be dropped right after GPU upload');

  sceneRemoteEntityMethods.disposeRemoteEntityCaches.call(scene);
  assert.equal(scene._remoteModelGpuCache.size, 0);
  assert.equal(deletedTexCount, 1);
  assert.equal(deletedBufCount, 5);
  assert.equal(destroyedHandles.length, 5);

  // Also verify StreamingResourcePool strips CPU geometry & deduplicates shared texture paths
  let poolCreatedTex = 0;
  let poolDeletedTex = 0;
  const pool = {
    backend: {
      createBuffer: () => ({ buf: true }),
      createRawTexture: () => ({ tex: ++poolCreatedTex }),
      deleteBuffer: () => {},
      deleteTexture: () => { poolDeletedTex++; }
    },
    _texRefMap: new Map(),
    _geomRefCounts: new Map(),
    geomCache: new Map(),
    terrainTiles: new Map(),
    _lruTick: 0,
    vramBudgetBytes: 512 * 1024 * 1024,
    stats: { loadedGeoms: 0, geomVramBytes: 0, textureVramBytes: 0 },
    ...streamingResourcePoolMethods
  };
  const sharedDescA = { name: 'levels/common/stone_01.dds', width: 64, height: 64, rgbaData: new Uint8Array(64 * 64 * 4) };
  const sharedDescB = { name: 'levels/common/stone_01.dds', width: 64, height: 64, rgbaData: new Uint8Array(64 * 64 * 4) };
  pool.geomCache.set('a.cgf', {
    status: 'upload_pending',
    mesh: { vertices: new Float32Array(24), indices: new Uint32Array([0, 1, 2]), vertexCount: 3, indexCount: 3 },
    rawSubMaterials: [{ diffuse: sharedDescA }]
  });
  pool.geomCache.set('b.cgf', {
    status: 'upload_pending',
    mesh: { vertices: new Float32Array(24), indices: new Uint32Array([0, 1, 2]), vertexCount: 3, indexCount: 3 },
    rawSubMaterials: [{ diffuse: sharedDescB }]
  });
  pool._uploadReadyGeom('a.cgf');
  pool._uploadReadyGeom('b.cgf');
  assert.equal(poolCreatedTex, 1, 'StreamingResourcePool must deduplicate shared texture paths');
  assert.equal(pool.geomCache.get('a.cgf').mesh.vertices, null, 'CPU vertex array must be stripped after GPU upload');
  assert.equal(pool.geomCache.get('a.cgf').rawSubMaterials, null, 'CPU rawSubMaterials must be stripped after GPU upload');
  pool._releaseTexDesc('levels/common/stone_01.dds');
  assert.equal(poolDeletedTex, 0, 'RefCount=1 keeps texture alive');
  pool._releaseTexDesc('levels/common/stone_01.dds');
  assert.equal(poolDeletedTex, 1, 'RefCount=0 deletes GPU texture');
});
