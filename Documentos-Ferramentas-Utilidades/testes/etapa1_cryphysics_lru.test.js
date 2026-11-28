// tests/etapa1_cryphysics_lru.test.js
// Etapa 1 Verification: Authentic H32 Holes (0x3F), CGF Collision Extraction,
// CryPhysics CTriMesh + OBB (bOriented=1) + PE_LIVING + Camera Spring-Arm,
// WorldStreamingManager refCount/LRU VRAM eviction & VisAreas.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { CryEngineWasmClient } from '../../Código Fonte - Aion Web Port/frontend/js/wasm/CryEngineWasmClient.js';
import { WorldStreamingManager } from '../../Código Fonte - Aion Web Port/frontend/js/scene/WorldStreamingManager.js';
import { AionScene } from '../../Código Fonte - Aion Web Port/frontend/js/scene/AionScene.js';
import { GRAPHICS_PRESETS } from '../../Código Fonte - Aion Web Port/frontend/js/config/GraphicsProfileManager.js';
import server from '../../Código Fonte - Aion Web Port/backend/server.js';

const AION_CLIENT_DIR = process.env.AION_CLIENT_PATH || 'D:\\GameForge\\aionclassic';

function buildSyntheticH32({ dim = 16, baseHeight = 2000, surfFn = null, heightFn = null } = {}) {
  const buf = new Uint8Array(dim * dim * 3);
  for (let ix = 0; ix < dim; ix++) {
    for (let iy = 0; iy < dim; iy++) {
      const off = (ix * dim + iy) * 3;
      const rawH = heightFn ? heightFn(ix, iy) : baseHeight;
      buf[off] = rawH & 0xFF;
      buf[off + 1] = (rawH >> 8) & 0xFF;
      buf[off + 2] = surfFn ? (surfFn(ix, iy) & 0x3F) : 2;
    }
  }
  return buf;
}

function makeMockBackend() {
  const deletedBuffers = [];
  const deletedTextures = [];
  let bufId = 1;
  let texId = 1;
  return {
    deletedBuffers,
    deletedTextures,
    createBuffer(kind, data) {
      return { id: bufId++, kind, byteLength: data?.byteLength || 0 };
    },
    createRawTexture(desc) {
      return { id: texId++, width: desc?.width || 4, height: desc?.height || 4 };
    },
    deleteBuffer(buf) {
      if (buf) deletedBuffers.push(buf);
    },
    deleteTexture(tex) {
      if (tex) deletedTextures.push(tex);
    },
    beginFrame() {},
    endFrame() {},
    drawIndexed() {},
    drawMeshInstanced() {}
  };
}

function makeMockCanvas() {
  return {
    width: 1280,
    height: 720,
    style: {},
    addEventListener() {},
    removeEventListener() {},
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 1280, height: 720 };
    }
  };
}

function registerLooseBytes(wasm, virtualPath, bytes) {
  const m = wasm.module;
  const ptr = m._malloc(bytes.byteLength);
  try {
    m.HEAPU8.set(bytes, ptr);
    return Boolean(wasm._withCStr(virtualPath, (vp) => m._aion_pak_register_loose_file(vp, ptr, bytes.byteLength)));
  } finally {
    m._free(ptr);
  }
}

test('Etapa 1: TerrainH32 holes (0x3F), CryPhysics CTriMesh/OBB/PE_LIVING, Camera Spring-Arm & LRU VRAM', async (t) => {
  await t.test('1. TerrainH32 preserves 0x3F holes in surfaceIds, omits hole triangles, and lets rays pass through', async () => {
    const wasm = new CryEngineWasmClient();
    await wasm.init();

    // Surface ID 30 tests full 6-bit mask (0x3F instead of old 0x1F truncation); 63 (0x3F) marks STYPE_HOLE.
    const h32 = buildSyntheticH32({
      dim: 16,
      baseHeight: 3200, // 3200 * 0.03125 = 100.0m
      surfFn: (ix, iy) => {
        if (ix >= 7 && ix <= 8 && iy >= 7 && iy <= 8) return 0x3F;
        if (ix === 2 && iy === 2) return 30;
        return 4;
      }
    });

    assert.equal(registerLooseBytes(wasm, 'levels/test_et1/terrain/land_map.h32', h32), true);
    const tile = wasm.buildTerrainTileFromH32FromPak('levels/test_et1/terrain/land_map.h32', 16, 30.0, 0.03125, 0.0, 0.0, 30.0);
    assert.ok(tile, 'Expected H32 terrain tile to build');
    assert.equal(tile.surfaceIds[2 * 16 + 2], 30, 'Surface ID 30 must not be masked down by 0x1F');

    const expectedHoleCells = 4; // (7,7), (7,8), (8,7), (8,8)
    const fullIndexCount = 15 * 15 * 6;
    assert.equal(
      tile.indices.length,
      fullIndexCount - expectedHoleCells * 6,
      'Hole cells (0x3F) must be omitted from rendered index buffer'
    );

    // JS sampleHeight must return NaN over hole cell (14..16, -(14..16)) and 100.0m over solid terrain.
    assert.equal(Number.isNaN(CryEngineWasmClient.sampleHeightFromTerrainMesh(tile, 15.0, -15.0)), true);
    const solidH = CryEngineWasmClient.sampleHeightFromTerrainMesh(tile, 4.0, -4.0);
    assert.ok(Math.abs(solidH - 100.0) < 0.01, `Expected 100.0m over solid ground, got ${solidH}`);

    // CryPhysics heightfield must collide on solid ground and pass cleanly through the hole cell.
    wasm.module._aion_phys_reset();
    assert.equal(wasm.module._aion_phys_register_last_terrain(), 1);
    const hitSolid = wasm.raycastWorld([4.0, 120.0, -4.0], [0, -1, 0], 60.0);
    assert.equal(hitSolid.hit, true, 'Raycast over solid cell must hit heightfield');
    assert.ok(Math.abs(hitSolid.hitPos[1] - 100.0) < 0.25, `Expected hit around Y=100m, got ${hitSolid.hitPos[1]}`);

    const hitHole = wasm.raycastWorld([15.0, 120.0, -15.0], [0, -1, 0], 60.0);
    assert.equal(hitHole.hit, false, 'Raycast straight through 0x3F hole cell must pass through without terrain hit');

    // Living player spawns on solid ground and stays grounded; over the hole cell falls under gravity.
    const pid = wasm.createLivingPlayer([4.0, 100.2, -4.0], 0.4, 1.8);
    assert.ok(pid > 0, 'Expected valid PE_LIVING entity id');
    for (let i = 0; i < 12; i++) wasm.stepLivingPlayer(1 / 60, 0, 0, 0, 0, 0);
    const grounded = wasm.stepLivingPlayer(1 / 60, 0, 0, 0, 0, 0);
    assert.ok(Math.abs(grounded.pos[1] - 100.0) < 0.35, `Living entity must stand on terrain Y~100, got ${grounded.pos[1]}`);

    wasm.setLivingPlayerPos([15.0, 100.2, -15.0], true);
    let holeState = null;
    for (let i = 0; i < 25; i++) holeState = wasm.stepLivingPlayer(1 / 60, 0, 0, 0, 0, 0);
    assert.equal(holeState.bFlying, true, 'Living entity over H32 hole must be airborne/falling');
    assert.ok(holeState.pos[1] < 99.0, `Living entity must fall through H32 hole, Y=${holeState.pos[1]}`);
  });

  await t.test('2. CryPhysics OBB (bOriented=1), CTriMesh staircase climbing, wall blocking & Camera Spring-Arm', async () => {
    const wasm = new CryEngineWasmClient();
    await wasm.init();
    wasm.module._aion_phys_reset();

    // a) Register flat ground TriMesh ([-20..20]^2 at Y=0)
    const floorVerts = new Float32Array([
      -20, 0, -20,
       20, 0, -20,
       20, 0,  20,
      -20, 0,  20
    ]);
    const floorIdx = new Uint32Array([0, 2, 1, 0, 3, 2]);
    const floorId = wasm.registerPhysicsTriMesh('FloorMesh', floorVerts, floorIdx);
    assert.ok(floorId > 0, 'Floor CTriMesh must register cleanly');

    // b) Register a 45-degree rotated OBB wall centered at (10, 1.5, 0) with halfExtents [4.0, 1.5, 0.25]
    const c45 = Math.SQRT1_2;
    const s45 = Math.SQRT1_2;
    const rot45 = [
       c45, 0, s45,
       0,   1, 0,
      -s45, 0, c45
    ];
    const obbId = wasm.registerPhysicsEntityObb('RotatedWallOBB', [10, 1.5, 0], [4.0, 1.5, 0.25], rot45);
    assert.ok(obbId > 0, 'Oriented box must register cleanly');

    // Ray at (10, 1.5, -5) along +Z hits center of rotated wall at (10, 1.5, 0)
    const centerHit = wasm.raycastWorld([10, 1.5, -5], [0, 0, 1], 10);
    assert.equal(centerHit.hit, true);
    assert.equal(centerHit.entityId, obbId);

    // Point (12.8, 1.5, 2.8) lies on the rotated local +X axis (at 4*c45=2.828, -4*s45),
    // whereas (12.8, 1.5, -2.8) lies OUTSIDE a thin 45deg rotated wall even though inside an unrotated AABB!
    const cornerMiss = wasm.raycastWorld([12.8, 1.5, -4.0], [0, 0, 1], 2.5);
    assert.equal(cornerMiss.hit, false, 'Ray passing outside rotated OBB corner must miss (proving bOriented=1)');

    // c) Build a 4-step walkable staircase TriMesh along +X from x=2.0..6.0 rising Y=0 -> +1.0m, plus a blocker wall at x=-2.0
    const stairV = [];
    const stairI = [];
    const addBoxTris = (x0, y0, z0, x1, y1, z1) => {
      const base = stairV.length / 3;
      stairV.push(
        x0, y0, z0,  x1, y0, z0,  x1, y0, z1,  x0, y0, z1,
        x0, y1, z0,  x1, y1, z0,  x1, y1, z1,  x0, y1, z1
      );
      stairI.push(
        base + 4, base + 7, base + 6, base + 4, base + 6, base + 5, // top +Y
        base + 0, base + 1, base + 2, base + 0, base + 2, base + 3, // bottom -Y
        base + 0, base + 4, base + 5, base + 0, base + 5, base + 1, // -Z
        base + 3, base + 2, base + 6, base + 3, base + 6, base + 7, // +Z
        base + 0, base + 3, base + 7, base + 0, base + 7, base + 4, // -X
        base + 1, base + 5, base + 6, base + 1, base + 6, base + 2  // +X
      );
    };
    addBoxTris(2.0, 0.0, -1.5, 3.0, 0.25, 1.5);
    addBoxTris(3.0, 0.0, -1.5, 4.0, 0.50, 1.5);
    addBoxTris(4.0, 0.0, -1.5, 5.0, 0.75, 1.5);
    addBoxTris(5.0, 0.0, -1.5, 7.0, 1.00, 1.5);
    // Solid barrier wall at x=-2.5..-2.0, z=-3..3, y=0..4
    addBoxTris(-2.5, 0.0, -3.0, -2.0, 4.0, 3.0);

    const stairsId = wasm.registerPhysicsTriMesh('SanctumStairs', new Float32Array(stairV), new Uint32Array(stairI));
    assert.ok(stairsId > 0);

    // Spawn player at (0, 0.1, 0), walk toward stairs (+X at 5 m/s) for ~1.25s
    wasm.createLivingPlayer([0.0, 0.1, 0.0], 0.4, 1.8);
    let st = null;
    for (let f = 0; f < 75; f++) {
      st = wasm.stepLivingPlayer(1 / 60, 5.0, 0, 0, 0, 0);
    }
    assert.ok(st.pos[0] > 4.0, `Expected player to climb across staircase past x=4, got x=${st.pos[0]}`);
    assert.ok(st.pos[1] >= 0.7, `Expected player to climb staircase height >=0.7m, got y=${st.pos[1]}`);

    // Now test solid barrier blocking along -X at x=-2.0
    wasm.setLivingPlayerPos([-0.8, 0.1, 0.0], true);
    for (let f = 0; f < 60; f++) {
      st = wasm.stepLivingPlayer(1 / 60, -6.0, 0, 0, 0, 0);
    }
    assert.ok(st.pos[0] >= -2.05, `Player must be blocked by solid TriMesh wall at x=-2.0, got x=${st.pos[0]}`);

    // d) Camera spring-arm occlusion & damped recovery (EntityCamera.cpp)
    // Player is at (-1.5, 0, 0), wall is at x=-2.0..-2.5 -> camera looking along -X from pivot (-1.5, 1.2, 0)
    // collides with wall at x=-2.0 (dist=0.5m) instead of penetrating to desiredDist=8.0m!
    const occludedArm = wasm.computeCameraSpringArm([-1.5, 1.2, 0], [-1, 0, 0], 8.0, {
      minDist: 0.4,
      radiusPad: 0.2,
      smoothAlpha: 0.25,
      resetHistory: true
    });
    assert.equal(occludedArm.occluded, true, 'Spring-arm must detect wall behind player');
    assert.ok(occludedArm.resolvedDistance < 1.0, `Camera must pull in before wall, got dist=${occludedArm.resolvedDistance}`);

    // Unregister obstacle & verify smooth spring recovery back toward desiredDist=8.0
    assert.equal(wasm.unregisterPhysicsEntity(stairsId), true);
    const rec1 = wasm.computeCameraSpringArm([-1.5, 1.2, 0], [-1, 0, 0], 8.0, { minDist: 0.4, smoothAlpha: 0.25 });
    const rec2 = wasm.computeCameraSpringArm([-1.5, 1.2, 0], [-1, 0, 0], 8.0, { minDist: 0.4, smoothAlpha: 0.25 });
    assert.equal(rec1.occluded, false);
    assert.ok(rec1.resolvedDistance > occludedArm.resolvedDistance && rec1.resolvedDistance < 8.0, 'First recovery step must ease smoothly');
    assert.ok(rec2.resolvedDistance > rec1.resolvedDistance, 'Subsequent recovery step must advance toward desiredDist');
  });

  await t.test('3. WorldStreamingManager refCount + LRU VRAM eviction (deleteBuffer/deleteTexture) + VisAreas + GRAPHICS_PRESETS', () => {
    assert.equal(GRAPHICS_PRESETS.LOW.vramBudgetMb, 256);
    assert.equal(GRAPHICS_PRESETS.MEDIUM.vramBudgetMb, 512);
    assert.equal(GRAPHICS_PRESETS.HIGH.vramBudgetMb, 1024);

    const backend = makeMockBackend();
    const sharedTex = { width: 512, height: 512, rgbaData: new Uint8Array(512 * 512 * 4) };
    const uniqueTexA = { width: 512, height: 512, rgbaData: new Uint8Array(512 * 512 * 4) };
    const uniqueTexB = { width: 512, height: 512, rgbaData: new Uint8Array(512 * 512 * 4) };

    const visAreas = [
      {
        name: 'VisAreaSanctumHall',
        isPortal: false,
        affectedBySun: false,
        ambientColor: [0.52, 0.48, 0.45],
        minY: 580,
        maxY: 605,
        bounds: [100, 580, -200, 140, 605, -160],
        polygonXZ: [[100, -200], [140, -200], [140, -160], [100, -160]]
      }
    ];

    const streamer = new WorldStreamingManager({
      backend,
      vramBudgetBytes: 120 * 1024, // Tight 120 KB budget for deterministic eviction test
      chunkSize: 128,
      activeRadiusChunks: 1,
      evictRadiusChunks: 2,
      preloadCoarseTerrain: false,
      visAreas,
      brushScene: {
        geoms: ['geom_active_0.cgf', 'geom_far_a.cgf', 'geom_far_b.cgf'],
        instances: [
          {
            id: 1,
            geomIndex: 0,
            modelMatrix: new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 32, 0, -32, 1]) // chunk (0,-1) active
          },
          {
            id: 2,
            geomIndex: 1,
            modelMatrix: new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 900, 0, -900, 1]) // far out of range
          },
          {
            id: 3,
            geomIndex: 2,
            modelMatrix: new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 950, 0, -950, 1]) // far out of range
          }
        ]
      }
    });

    // Inject 3 ready meshes via _uploadReadyGeom pipeline so texture refCounts + buffer byte accounting run identically to streaming.
    const makeReadyMesh = (texDesc, byteSeed = 64000) => {
      const v = new Float32Array(byteSeed / 4);
      const idx = new Uint32Array(300);
      return {
        mesh: {
          vertexCount: v.length / 8,
          indexCount: idx.length,
          vertices: v,
          indices: idx,
          bounds: [-1, 0, -1, 1, 2, 1],
          material: {},
          submeshes: [{ firstIndex: 0, indexCount: idx.length, material: {} }]
        },
        rawSubMaterials: [{ diffuse: texDesc, specular: sharedTex }]
      };
    };

    // Update at (32, 0, -32) -> chunk (0,-1) active & retained (refCount=1 on geom_active_0.cgf)
    streamer.update([32, 0, -32]);

    const addReady = (gp, texDesc) => {
      const data = makeReadyMesh(texDesc, 64000);
      streamer.geomCache.set(gp, {
        status: 'upload_pending',
        _started: true,
        mesh: data.mesh,
        rawSubMaterials: data.rawSubMaterials
      });
      // Temporarily raise budget during staging so we explicitly control eviction call order
      const savedBudget = streamer.vramBudgetBytes;
      streamer.vramBudgetBytes = Number.MAX_SAFE_INTEGER;
      streamer._uploadReadyGeom(gp);
      streamer.vramBudgetBytes = savedBudget;
    };

    addReady('geom_far_a.cgf', uniqueTexA);
    const farAGpu = streamer.geomCache.get('geom_far_a.cgf').gpuMesh;
    addReady('geom_far_b.cgf', uniqueTexB);
    addReady('geom_active_0.cgf', uniqueTexB);

    // Ensure refCounts match chunks: geom_far_a & geom_far_b have 0, geom_active_0 has 1
    assert.equal(streamer.geomCache.get('geom_far_a.cgf').refCount, 0);
    assert.equal(streamer.geomCache.get('geom_far_b.cgf').refCount, 0);
    assert.equal(streamer.geomCache.get('geom_active_0.cgf').refCount, 1);

    // Make geom_far_a older than geom_far_b and tighten budget so geom_far_a (LRU) is evicted while geom_active_0 & sharedTex stay alive.
    streamer.geomCache.get('geom_far_a.cgf').lastUsedAt = 1;
    streamer.geomCache.get('geom_far_b.cgf').lastUsedAt = 500;
    const evicted1 = streamer.evictGeomCacheLru(streamer.getTotalVramBytes() - 40000);
    assert.equal(evicted1, 1, 'Expected exact 1 LRU geometry eviction');
    assert.equal(streamer.geomCache.has('geom_far_a.cgf'), false, 'Oldest unreferenced geom_far_a must be evicted');
    assert.equal(streamer.geomCache.has('geom_far_b.cgf'), true, 'Newer geom_far_b must remain cached');
    assert.equal(streamer.geomCache.has('geom_active_0.cgf'), true, 'Referenced geom_active_0 must be protected');
    assert.ok(backend.deletedBuffers.includes(farAGpu), 'backend.deleteBuffer must be called for evicted geometry');
    assert.equal(backend.deletedTextures.length, 1, 'Only uniqueTexA (refCount=0) may be deleted; sharedTex remains held by active geom');

    // Now move player far away (> evictRadiusChunks) so geom_active_0 refCount drops to 0 and tight budget evicts everything unreferenced automatically in update().
    streamer.update([2000, 0, -2000]);
    assert.equal(streamer._geomRefCounts.get('geom_active_0.cgf') || 0, 0, 'Departing chunk must decrement refCount to 0');
    streamer.evictGeomCacheLru(0);
    assert.ok(streamer.stats.evictedGeoms >= 3, 'All 3 geometries must be evicted under budget pressure after refCount drops to 0');
    assert.equal(streamer.geomCache.size, 0);
    assert.equal(backend.deletedTextures.length, 3, 'All 3 textures must now be deleted once last holder is released');

    // VisArea containment query
    const inside = streamer.getActiveVisArea([120, 590, -180]);
    assert.equal(inside?.name, 'VisAreaSanctumHall');
    assert.equal(streamer.getActiveVisArea([50, 590, -180]), null);
    streamer.dispose();
  });

  await t.test('4. Real AION CGF collision separation & Sanctum VisArea XML + AionScene spring-arm wiring', async () => {
    const reqHandler = server.listeners('request')[0];
    if (!fs.existsSync(AION_CLIENT_DIR) || !reqHandler) return;

    const prevPath = process.env.AION_CLIENT_PATH;
    process.env.AION_CLIENT_PATH = AION_CLIENT_DIR;
    const testServer = http.createServer(reqHandler);
    await new Promise((resolve) => testServer.listen(0, '127.0.0.1', resolve));
    const port = testServer.address().port;
    const origFetch = globalThis.fetch;
    globalThis.fetch = (u, opts) => origFetch(typeof u === 'string' && u.startsWith('/') ? `http://127.0.0.1:${port}${u}` : u, opts);

    try {
      const client = new CryEngineWasmClient();
      await client.discoverAndMountClientPaks(() => {}, { language: 'bra' });
      const paths = [
        'levels/common/collision_wall/nodraw/nowalk_nocamera_32m.cgf',
        'levels/common/light/structures/buildings/city/bu_l_portstair_01a.cgf',
        'levels/common/housing/structures/props/bu_h_lf_retainingwall_08a.cgf',
        'levels/lc1/mission_mission0.xml'
      ];
      await client.locateAndMountMissingPaks(paths);

      const invisibleWall = await client.loadCgfFromPakAsync('levels/common/collision_wall/nodraw/nowalk_nocamera_32m.cgf', 0.01);
      assert.ok(invisibleWall, 'Pure collision CGF must extract collision mesh cleanly');
      assert.equal(invisibleWall.isCollisionOnly, true);
      assert.equal(invisibleWall.vertexCount, 0);
      assert.ok(invisibleWall.collisionVertexCount > 0 && invisibleWall.collisionIndexCount > 0);

      const stairMesh = await client.loadCgfFromPakAsync('levels/common/light/structures/buildings/city/bu_l_portstair_01a.cgf', 0.01);
      assert.ok(stairMesh && stairMesh.vertexCount > 0 && stairMesh.collisionIndexCount > 0, 'Stairs CGF must emit both visual mesh and separate col collision proxy');

      const wallMesh = await client.loadCgfFromPakAsync('levels/common/housing/structures/props/bu_h_lf_retainingwall_08a.cgf', 0.01);
      assert.ok(wallMesh && wallMesh.collisionIndexCount > 0, 'Solid wall without proxy must fall back cleanly to solid collision triangles');

      // Verify mission_mission0.xml VisArea parser on Sanctum (lc1)
      const xmlBytes = await client.readEntryBytesAsync('levels/lc1/mission_mission0.xml');
      assert.ok(xmlBytes && xmlBytes.byteLength > 0);
      const visAreas = client._parseVisAreasFromMissionXml(new TextDecoder('utf-8').decode(xmlBytes));
      assert.ok(visAreas.some((v) => !v.isPortal && /VisArea/i.test(v.name)), 'Expected Sanctum VisAreas parsed from mission_mission0.xml');

      // Verify AionScene wires setWasmWorldOrigin + PE_LIVING + camera spring-arm without throwing
      client.module._aion_phys_reset();
      const triId = client.registerPhysicsTriMesh('StairTest', stairMesh.collisionVertices, stairMesh.collisionIndices);
      assert.ok(triId > 0);
      const origWindow = globalThis.window;
      const origDoc = globalThis.document;
      const prevRaf = globalThis.requestAnimationFrame;
      globalThis.requestAnimationFrame = () => 0;
      globalThis.window = {
        addEventListener() {},
        removeEventListener() {},
        innerWidth: 1280,
        innerHeight: 720
      };
      globalThis.document = {
        hidden: false,
        hasFocus: () => true,
        addEventListener() {},
        pointerLockElement: null
      };
      try {
        const scene = new AionScene(makeMockCanvas(), makeMockBackend(), {}, {
          engineMode: 'WASM_CRYENGINE',
          wasmClient: client
        });
        scene.wasmClient = client;
        scene.setWasmWorldOrigin({ worldId: 110010000, x: 0, y: 0, z: 2.0, heading: 0 });
        assert.equal(client.hasLivingPlayer(), true);
        scene._updateCameraMatrices(1280, 720);
        assert.ok(Array.isArray(scene.lighting?.cameraPos) && Number.isFinite(scene.lighting.cameraPos[0]));
        scene.destroy();
      } finally {
        globalThis.requestAnimationFrame = prevRaf;
        globalThis.window = origWindow;
        if (origDoc === undefined) delete globalThis.document;
        else globalThis.document = origDoc;
      }
    } finally {
      globalThis.fetch = origFetch;
      await new Promise((resolve) => testServer.close(resolve));
      if (prevPath === undefined) delete process.env.AION_CLIENT_PATH;
      else process.env.AION_CLIENT_PATH = prevPath;
    }
  });
});
