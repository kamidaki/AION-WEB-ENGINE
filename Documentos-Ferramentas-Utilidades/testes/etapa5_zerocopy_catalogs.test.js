// tests/etapa5_zerocopy_catalogs.test.js
// Etapa 5 Verification: Zero-Copy WasmEntitySnapshot[], Dead-Reckoning SM_MOVE,
// Domain A Heartbeat/Settings Opcodes, and ClientCatalogsAion Streaming + ACLG Cache.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';

import server from '../../Código Fonte - Aion Web Port/backend/server.js';
import { CryEngineWasmClient } from '../../Código Fonte - Aion Web Port/frontend/js/wasm/CryEngineWasmClient.js';
import { AionProtocolClient } from '../../Código Fonte - Aion Web Port/frontend/js/net/AionProtocolClient.js';
import { AionScene } from '../../Código Fonte - Aion Web Port/frontend/js/scene/AionScene.js';
import { AssetCache } from '../../Código Fonte - Aion Web Port/frontend/js/storage/AssetCache.js';

const AION_CLIENT_DIR = process.env.AION_CLIENT_PATH || 'D:\\GameForge\\aionclassic';

function encodeGameServerPacket(op, payloadBytes) {
  const wireOp = ((op + 0xc4) & 0xffff) ^ 0xd4;
  const invOp = (~wireOp) & 0xffff;
  const buf = new Uint8Array(5 + payloadBytes.length);
  buf[0] = wireOp & 0xff;
  buf[1] = (wireOp >> 8) & 0xff;
  buf[2] = 0x65;
  buf[3] = invOp & 0xff;
  buf[4] = (invOp >> 8) & 0xff;
  buf.set(payloadBytes, 5);
  return buf;
}

function decodeTxWireOpcode(frameBytes) {
  const buf = Buffer.from(frameBytes);
  // Pre-SM_KEY TX frame layout: [u16 frameLen][u16 wireOp][u8 static][u16 ~wireOp][payload...]
  assert.ok(buf.length >= 7, `Expected TX frame >= 7 bytes, got ${buf.length}`);
  const wireOp = buf.readUInt16LE(2);
  const invOp = buf.readUInt16LE(5);
  assert.equal((wireOp ^ invOp) & 0xffff, 0xffff, 'TX wireOp complement check failed');
  return wireOp;
}

function buildNpcInfoPayload({
  objectId = 500001,
  templateId = 210150,
  l10nId = 100200,
  x = 810.0,
  y = 2560.0,
  z = 118.5,
  heading = 60,
  hpPct = 100,
  level = 12
} = {}) {
  const parts = [];
  const pushF32 = (v) => {
    const b = Buffer.alloc(4);
    b.writeFloatLE(v, 0);
    parts.push(b);
  };
  const pushU32 = (v) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(v >>> 0, 0);
    parts.push(b);
  };
  const pushU16 = (v) => {
    const b = Buffer.alloc(2);
    b.writeUInt16LE(v & 0xffff, 0);
    parts.push(b);
  };
  const pushZ = (n) => parts.push(Buffer.alloc(n, 0));

  pushF32(x);
  pushF32(y);
  pushF32(z);
  pushU32(objectId);
  pushU32(templateId);
  pushZ(4 + 1 + 2);
  parts.push(Buffer.from([heading & 0xff]));
  pushU32(l10nId);
  pushZ(4 + 2 + 1 + 4 + 4);
  pushU16(0); // masterName UTF-16LE NUL
  parts.push(Buffer.from([hpPct & 0xff]));
  pushZ(4);
  parts.push(Buffer.from([level & 0xff]));
  return Buffer.concat(parts);
}

function buildMovePayload({
  objectId = 500001,
  x = 810.0,
  y = 2560.0,
  z = 118.5,
  heading = 60,
  mask = 0x00,
  vecX = 0,
  vecY = 0,
  vecZ = 0,
  glideFlag = 0,
  geyserId = 0,
  vx = 0,
  vy = 0,
  vz = 0,
  endX = 0,
  endY = 0,
  endZ = 0
} = {}) {
  const parts = [];
  const pushF32 = (v) => {
    const b = Buffer.alloc(4);
    b.writeFloatLE(v, 0);
    parts.push(b);
  };
  const pushU32 = (v) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(v >>> 0, 0);
    parts.push(b);
  };
  pushU32(objectId);
  pushF32(x);
  pushF32(y);
  pushF32(z);
  parts.push(Buffer.from([heading & 0xff, mask & 0xff]));

  if ((mask & 0xc0) === 0xc0) {
    pushF32(vecX);
    pushF32(vecY);
    pushF32(vecZ);
  }
  if ((mask & 0x04) !== 0) {
    parts.push(Buffer.from([glideFlag & 0xff]));
    if ((glideFlag & 0xff) === 4) {
      parts.push(Buffer.from([geyserId & 0xff]));
    }
  }
  if ((mask & 0x10) !== 0) {
    pushU32(0);
    pushU32(0);
    pushF32(vx);
    pushF32(vy);
    pushF32(vz);
  }
  if ((mask & 0xc4) === 0xc4) {
    pushF32(endX);
    pushF32(endY);
    pushF32(endZ);
    parts.push(Buffer.from([0]));
  }
  return Buffer.concat(parts);
}

function createMockGpuBackend() {
  let nextId = 1;
  return {
    type: 'webgpu',
    isWebGPU: true,
    createVertexBuffer: () => ({ id: nextId++ }),
    createIndexBuffer: () => ({ id: nextId++ }),
    createTextureFromRGBA: () => ({ id: nextId++ }),
    createTexture: () => ({ id: nextId++ }),
    createMaterial: (p) => ({ id: nextId++, ...p }),
    deleteBuffer: () => {},
    deleteTexture: () => {},
    beginFrame: () => {},
    endFrame: () => {},
    resize: () => {},
    drawIndexed: () => {}
  };
}

function createMinimalDomScene() {
  const canvas = {
    width: 1280,
    height: 720,
    style: {},
    clientWidth: 1280,
    clientHeight: 720,
    addEventListener: () => {},
    removeEventListener: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 })
  };
  const scene = new AionScene(canvas, createMockGpuBackend(), {}, { graphicsQuality: 'MEDIUM' });
  scene.running = false;
  return scene;
}

test('Etapa 5 - Zero-Copy WasmEntitySnapshot[], Dead-Reckoning SM_MOVE, Domain A Packets & ClientCatalogsAion', async (t) => {
  await t.test('1. WasmEntitySnapshot 64B struct layout, zero-copy TypedArray view & enhanced SM_MOVE parsing', async () => {
    const wasm = new CryEngineWasmClient();
    await wasm.init();
    wasm.resetGameNet();

    const emptyView = wasm.getWorldEntitySnapshotsView();
    assert.equal(emptyView.stride, 64, 'WasmEntitySnapshot stride must be exact 64 bytes');
    assert.equal(emptyView.wordsPerEntity, 16);
    assert.equal(emptyView.count, 0);

    // Spawn two NPCs -> bumps spawnVersion twice
    assert.equal(
      wasm.gameDecryptServerPacket(encodeGameServerPacket(14, buildNpcInfoPayload({ objectId: 500001, x: 100.0, y: 200.0, z: 50.0, level: 12 }))).ok,
      true
    );
    assert.equal(
      wasm.gameDecryptServerPacket(encodeGameServerPacket(14, buildNpcInfoPayload({ objectId: 500002, x: 110.0, y: 210.0, z: 51.0, level: 25 }))).ok,
      true
    );

    const vAfterSpawn = wasm.getWorldEntitySnapshotsView();
    assert.equal(vAfterSpawn.count, 2);
    const spawnVerBeforeMove = vAfterSpawn.spawnVersion;
    const snapVerBeforeMove = vAfterSpawn.snapshotVersion;

    // SM_MOVE relative velocity (mask = 0xC0 -> MovementMask without ABSOLUTE bit 0x20)
    const mvVel = wasm.gameDecryptServerPacket(
      encodeGameServerPacket(
        55,
        buildMovePayload({
          objectId: 500001,
          x: 102.0,
          y: 204.0,
          z: 50.5,
          heading: 30,
          mask: 0xc0,
          vecX: 4.5,
          vecY: -2.0,
          vecZ: 0.25
        })
      )
    );
    assert.equal(mvVel.ok, true);
    assert.equal(mvVel.event?.type, 'SM_MOVE');

    const vAfterVel = wasm.getWorldEntitySnapshotsView();
    assert.equal(vAfterVel.spawnVersion, spawnVerBeforeMove, 'SM_MOVE must NOT bump spawnVersion');
    assert.ok(vAfterVel.snapshotVersion > snapVerBeforeMove, 'SM_MOVE must bump snapshotVersion');

    const b0 = vAfterVel.baseWordOffset;
    assert.equal(vAfterVel.u32[b0] >>> 0, 500001);
    const packedStateVel = vAfterVel.u32[b0 + 5] >>> 0;
    const stateFlagsVel = (packedStateVel >>> 16) & 0xff;
    assert.equal(packedStateVel & 0xff, 30, 'heading updated');
    assert.equal((packedStateVel >>> 8) & 0xff, 0xc0, 'moveTypeMask');
    assert.equal(Boolean(stateFlagsVel & 1), true, 'isMoving bit set');
    assert.equal(Boolean(stateFlagsVel & 8), true, 'hasVelocity bit set');
    assert.ok(Math.abs(vAfterVel.f32[b0 + 6] - 102.0) < 1e-4);
    assert.ok(Math.abs(vAfterVel.f32[b0 + 12] - 4.5) < 1e-4);
    assert.ok(Math.abs(vAfterVel.f32[b0 + 13] - (-2.0)) < 1e-4);
    assert.ok(Math.abs(vAfterVel.f32[b0 + 14] - 0.25) < 1e-4);

    // SM_MOVE with GLIDE + ABSOLUTE dest + GEYSER (0xC0 | 0x20 | 0x04 = 0xE4)
    const mvGlide = wasm.gameDecryptServerPacket(
      encodeGameServerPacket(
        55,
        buildMovePayload({
          objectId: 500001,
          x: 105.0,
          y: 201.0,
          z: 58.0,
          heading: 45,
          mask: 0xe4,
          vecX: 120.0,
          vecY: 185.0,
          vecZ: 62.0,
          glideFlag: 4,
          geyserId: 7,
          endX: 120.0,
          endY: 185.0,
          endZ: 62.0
        })
      )
    );
    assert.equal(mvGlide.ok, true);
    const vAfterGlide = wasm.getWorldEntitySnapshotsView();
    const pmGlide = vAfterGlide.u32[vAfterGlide.baseWordOffset + 4] >>> 0;
    const psGlide = vAfterGlide.u32[vAfterGlide.baseWordOffset + 5] >>> 0;
    const sfGlide = (psGlide >>> 16) & 0xff;
    assert.equal((pmGlide >>> 23) & 0xff, 4, 'glideFlag packed into packedMeta bits 23..30');
    assert.equal(Boolean(sfGlide & 2), true, 'GLIDE stateFlag bit set');
    assert.equal(Boolean(sfGlide & 4), true, 'ABSOLUTE dest stateFlag bit set');
    assert.ok(Math.abs(vAfterGlide.f32[vAfterGlide.baseWordOffset + 9] - 120.0) < 1e-4);
    assert.ok(Math.abs(vAfterGlide.f32[vAfterGlide.baseWordOffset + 10] - 185.0) < 1e-4);
    assert.ok(Math.abs(vAfterGlide.f32[vAfterGlide.baseWordOffset + 11] - 62.0) < 1e-4);

    // SM_MOVE IMMEDIATE stop (mask = 0x00)
    wasm.gameDecryptServerPacket(
      encodeGameServerPacket(
        55,
        buildMovePayload({ objectId: 500001, x: 120.0, y: 185.0, z: 62.0, heading: 45, mask: 0x00 })
      )
    );
    const vAfterStop = wasm.getWorldEntitySnapshotsView();
    const sfStop = (vAfterStop.u32[vAfterStop.baseWordOffset + 5] >>> 16) & 0xff;
    assert.equal(Boolean(sfStop & 1), false, 'isMoving cleared on IMMEDIATE stop');
    assert.equal(vAfterStop.f32[vAfterStop.baseWordOffset + 12], 0);

    // Reconstructed getWorldEntities() preserves legacy contract
    const worldObjs = wasm.getWorldEntities();
    assert.equal(worldObjs.count, 2);
    assert.equal(worldObjs.entities[0].objectId, 500001);
    assert.equal(Math.round(worldObjs.entities[0].x), 120);

    // SM_DELETE removes 500001 via O(1) swap-pop leaving 500002 at index 0
    const delPl = Buffer.alloc(4);
    delPl.writeUInt32LE(500001, 0);
    wasm.gameDecryptServerPacket(encodeGameServerPacket(22, delPl));
    const vAfterDel = wasm.getWorldEntitySnapshotsView();
    assert.equal(vAfterDel.count, 1);
    assert.equal(vAfterDel.u32[vAfterDel.baseWordOffset] >>> 0, 500002);
    assert.ok(vAfterDel.spawnVersion > spawnVerBeforeMove, 'SM_DELETE must bump spawnVersion');
  });

  await t.test('2. Domain A Heartbeat & Settings packets + zero JSON rebuild on SM_MOVE in AionProtocolClient', async () => {
    const wasm = new CryEngineWasmClient();
    await wasm.init();
    wasm.resetGameNet();

    // Verify TX builders produce exact Classic 5.0 wire opcodes
    assert.equal(decodeTxWireOpcode(wasm.gameBuildTimeCheck(1234567, 1)), 0x00e0);
    assert.equal(decodeTxWireOpcode(wasm.gameBuildClientPingState(1, 25)), 0x0222);
    assert.equal(decodeTxWireOpcode(wasm.gameBuildProtocolPingAck(99, '5.0')), 0x01d0);
    assert.equal(decodeTxWireOpcode(wasm.gameBuildUiSettingsBegin()), 0x00e6);
    assert.equal(decodeTxWireOpcode(wasm.gameBuildUiSettings(2, new Uint8Array([0xaa, 0xbb, 0xcc]))), 0x00e8);
    assert.equal(decodeTxWireOpcode(wasm.gameBuildCustomSettings(0x001f, 0x0003)), 0x009e);

    // Wire AionProtocolClient with onWorldSnapshot + spy on getWorldEntities()
    let getWorldEntitiesCalls = 0;
    const origGetWorldEntities = wasm.getWorldEntities.bind(wasm);
    wasm.getWorldEntities = () => {
      getWorldEntitiesCalls++;
      return origGetWorldEntities();
    };

    const snapshotEvents = [];
    const rttEvents = [];
    const timeCheckEvents = [];
    const gameTimeEvents = [];
    const uiSettingsEvents = [];
    const customSettingsEvents = [];
    const sentFrames = [];

    const proto = new AionProtocolClient(wasm, {
      onWorldSnapshot: (ev) => snapshotEvents.push(ev),
      onPingRtt: (rtt) => rttEvents.push(rtt),
      onTimeCheck: (ev) => timeCheckEvents.push(ev),
      onGameTime: (min) => gameTimeEvents.push(min),
      onUiSettings: (ev) => uiSettingsEvents.push(ev),
      onCustomSettings: (cs) => customSettingsEvents.push(cs)
    });
    proto.ws = { readyState: 1, send: (f) => sentFrames.push(new Uint8Array(f)), close: () => {} };
    proto.phase = 'IN_WORLD';

    // Spawn entity -> SM_MOVE must NOT invoke getWorldEntities()
    proto._handleGamePacket(encodeGameServerPacket(14, buildNpcInfoPayload({ objectId: 700001 })));
    const callsAfterSpawn = getWorldEntitiesCalls;
    proto._handleGamePacket(
      encodeGameServerPacket(55, buildMovePayload({ objectId: 700001, x: 50, y: 60, z: 10, mask: 0xc0, vecX: 3, vecY: 0, vecZ: 0 }))
    );
    assert.equal(getWorldEntitiesCalls, callsAfterSpawn, 'SM_MOVE must NEVER trigger getWorldEntities() JSON rebuild when onWorldSnapshot is wired');
    assert.equal(snapshotEvents.length, 2);

    // SM_TIME_CHECK (op 39): 4B serverUpTime + 4B nanoTime + 4B unixTime + 4B flag
    const tcPl = Buffer.alloc(16);
    tcPl.writeUInt32LE(5555, 0);
    tcPl.writeUInt32LE(0x11223344, 4);
    tcPl.writeUInt32LE(1700000000, 8);
    tcPl.writeUInt32LE(2, 12);
    sentFrames.length = 0;
    proto._handleGamePacket(encodeGameServerPacket(39, tcPl));
    assert.equal(timeCheckEvents.length, 1);
    assert.equal(timeCheckEvents[0].nanoTime, 0x11223344);
    assert.equal(sentFrames.length, 1, 'SM_TIME_CHECK triggers automatic CM_TIME_CHECK reply');
    assert.equal(decodeTxWireOpcode(sentFrames[0]), 0x00e0);

    // SM_PONG (op 141) updates RTT from _lastPingSentPerfMs
    proto._lastPingSentPerfMs = performance.now() - 42;
    proto._handleGamePacket(encodeGameServerPacket(141, Buffer.alloc(0)));
    assert.equal(rttEvents.length, 1);
    assert.ok(proto.rttMs >= 30 && proto.rttMs < 2000, `Expected RTT ~42ms, got ${proto.rttMs}`);

    // SM_GAME_TIME (op 38)
    const gtPl = Buffer.alloc(4);
    gtPl.writeUInt32LE(720, 0);
    proto._handleGamePacket(encodeGameServerPacket(38, gtPl));
    assert.equal(proto.gameTimeMinutes, 720);
    assert.equal(gameTimeEvents[0], 720);

    // SM_UI_SETTINGS (op 30)
    const uiPl = Buffer.from([1, 0x10, 0x00, 0xde, 0xad, 0xbe, 0xef]);
    proto._handleGamePacket(encodeGameServerPacket(30, uiPl));
    assert.equal(uiSettingsEvents.length, 1);
    assert.equal(uiSettingsEvents[0].settingsType, 1);
    assert.deepEqual(Array.from(uiSettingsEvents[0].bytes), [0xde, 0xad, 0xbe, 0xef]);

    // SM_CUSTOM_SETTINGS (op 183)
    const csPl = Buffer.alloc(9);
    csPl.writeUInt32LE(700001, 0);
    csPl[4] = 0;
    csPl.writeUInt16LE(0x003c, 5);
    csPl.writeUInt16LE(0x0002, 7);
    proto._handleGamePacket(encodeGameServerPacket(183, csPl));
    assert.equal(customSettingsEvents.length, 1);
    assert.equal(customSettingsEvents[0].customDisplay, 0x003c);
    assert.equal(customSettingsEvents[0].customDeny, 0x0002);
  });

  await t.test('3. AionScene.syncWorldSnapshotsZeroCopy() & dead-reckoning kinematics without array churn', async () => {
    const prevDoc = globalThis.document;
    const prevWin = globalThis.window;
    const prevRaf = globalThis.requestAnimationFrame;
    const prevCaf = globalThis.cancelAnimationFrame;
    globalThis.document = {
      pointerLockElement: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      createElement: () => ({ getContext: () => null, style: {} }),
      getElementById: () => null
    };
    globalThis.window = {
      addEventListener: () => {},
      removeEventListener: () => {},
      devicePixelRatio: 1
    };
    globalThis.requestAnimationFrame = () => 0;
    globalThis.cancelAnimationFrame = () => {};

    try {
      const wasm = new CryEngineWasmClient();
      await wasm.init();
      wasm.resetGameNet();

      const scene = createMinimalDomScene();
      scene.wasmClient = wasm;
      scene.wasmTerrainMesh = null;

      // Avoid async PAK fetches during deterministic unit test by tracking setWasmRemoteEntities calls
      let fullRebuildCalls = 0;
      const origSetRemote = scene.setWasmRemoteEntities.bind(scene);
      scene.setWasmRemoteEntities = (entities) => {
        fullRebuildCalls++;
        // Populate deterministic gpuItems matching remote entity shape so matrix mutation can be verified directly
        const items = entities.map((ent, idx) => {
          const mm = new Float32Array(16);
          mm[0] = 1; mm[5] = 1; mm[10] = 1; mm[15] = 1;
          mm[12] = ent.x; mm[13] = ent.z; mm[14] = -ent.y;
          const pm = new Float32Array(16);
          pm[0] = 1; pm[5] = 1; pm[10] = 1; pm[15] = 1;
          pm[12] = ent.x; pm[13] = ent.z + 2.15; pm[14] = -ent.y;
          return [
            { id: `remote_ent_${ent.objectId}_0`, entityObjectId: ent.objectId, modelMatrix: mm, isRemoteEntity: true, basePosY: ent.z, gpuMesh: { id: idx + 1 } },
            { id: `remote_plate_${ent.objectId}`, entityObjectId: ent.objectId, modelMatrix: pm, isBillboard: true, billboardAnchor: [ent.x, ent.z + 2.15, -ent.y], gpuMesh: { id: idx + 100 } }
          ];
        }).flat();
        scene.wasmRemoteItems = items;
        scene._rebuildRemoteItemsByObjId(items);
      };

      // Spawn 1 NPC -> 1 rebuild call
      wasm.gameDecryptServerPacket(encodeGameServerPacket(14, buildNpcInfoPayload({ objectId: 900100, x: 100.0, y: 50.0, z: 20.0 })));
      assert.equal(scene.syncWorldSnapshotsZeroCopy(), true);
      assert.equal(fullRebuildCalls, 1);
      const itemsRefBeforeMove = scene.wasmRemoteItems;

      // SM_MOVE with velocity (vx = +4 m/s, vy_srv = -2 m/s => scene vz = +2 m/s, vz_srv = 0)
      wasm.gameDecryptServerPacket(
        encodeGameServerPacket(
          55,
          buildMovePayload({
            objectId: 900100,
            x: 100.0,
            y: 50.0,
            z: 20.0,
            heading: 15,
            mask: 0xc0,
            vecX: 4.0,
            vecY: -2.0,
            vecZ: 0.0
          })
        )
      );
      scene._lastDeadReckonPerfMs = 1000;
      assert.equal(scene.syncWorldSnapshotsZeroCopy(), true);
      assert.equal(fullRebuildCalls, 1, 'SM_MOVE must NOT trigger full remote mesh rebuild');
      assert.strictEqual(scene.wasmRemoteItems, itemsRefBeforeMove, 'wasmRemoteItems array must remain identical');

      // Step dead-reckoning forward in 50ms chunks (10 x 0.05s = 0.50s)
      for (let step = 1; step <= 10; step++) {
        scene.updateRemoteDeadReckoning(1000 + step * 50);
      }
      const entMesh = scene.wasmRemoteItems[0];
      const plate = scene.wasmRemoteItems[1];
      assert.ok(Math.abs(entMesh.modelMatrix[12] - 102.0) < 0.05, `Expected x ~102.0 after 0.5s * 4m/s, got ${entMesh.modelMatrix[12]}`);
      assert.ok(Math.abs(entMesh.modelMatrix[14] - (-49.0)) < 0.05, `Expected z ~-49.0 after 0.5s * +2m/s, got ${entMesh.modelMatrix[14]}`);
      assert.ok(Math.abs(plate.billboardAnchor[0] - 102.0) < 0.05, 'Nameplate billboard anchor tracks dead-reckoned position');
      assert.equal(entMesh._isMoving, true);

      // Stop moving -> snaps to server position & clears _isMoving
      wasm.gameDecryptServerPacket(
        encodeGameServerPacket(55, buildMovePayload({ objectId: 900100, x: 102.25, y: 48.75, z: 20.0, heading: 15, mask: 0x00 }))
      );
      scene.updateRemoteDeadReckoning(1600);
      assert.equal(entMesh._isMoving, false);
      assert.ok(Math.abs(entMesh.modelMatrix[12] - 102.25) < 0.01);
      assert.ok(Math.abs(entMesh.modelMatrix[14] - (-48.75)) < 0.01);
      assert.equal(typeof origSetRemote, 'function');
    } finally {
      if (prevDoc === undefined) delete globalThis.document;
      else globalThis.document = prevDoc;
      if (prevWin === undefined) delete globalThis.window;
      else globalThis.window = prevWin;
      if (prevRaf === undefined) delete globalThis.requestAnimationFrame;
      else globalThis.requestAnimationFrame = prevRaf;
      if (prevCaf === undefined) delete globalThis.cancelAnimationFrame;
      else globalThis.cancelAnimationFrame = prevCaf;
    }
  });

  await t.test('4. ClientCatalogsAion streaming binary XML 0x80 indexers + ACLG AssetCache persistence', async () => {
    assert.ok(fs.existsSync(AION_CLIENT_DIR), `Required reference client missing at ${AION_CLIENT_DIR}`);

    const prevPath = process.env.AION_CLIENT_PATH;
    process.env.AION_CLIENT_PATH = AION_CLIENT_DIR;
    const reqHandler = server.listeners('request')[0];
    const testServer = http.createServer(reqHandler);
    await new Promise((resolve) => testServer.listen(0, '127.0.0.1', resolve));
    const port = testServer.address().port;
    const origFetch = globalThis.fetch;
    globalThis.fetch = (u, opts) => origFetch(typeof u === 'string' && u.startsWith('/') ? `http://127.0.0.1:${port}${u}` : u, opts);

    try {
      const memChunks = new Map();
      const cache = new AssetCache({
        backend: {
          mode: 'memory',
          get: async (k) => memChunks.get(k) || null,
          set: async (k, v) => { memChunks.set(k, v); return true; },
          delete: async (k) => memChunks.delete(k)
        }
      });

      const wasm = new CryEngineWasmClient({ assetCache: cache });
      await wasm.init();

      await wasm.locateAndMountMissingPaks([
        'skills/client_skills.xml',
        'skills/client_skill_learns.xml',
        'quest/quest.xml',
        'flightpath/fly_path.xml',
        'world/zonemap.xml'
      ]);

      const firstLoad = await wasm.ensureExtendedGameCatalogsAsync();
      assert.equal(firstLoad.fromCache, false);
      assert.ok(firstLoad.counts.skills >= 12000, `Expected >=12000 skills, got ${firstLoad.counts.skills}`);
      assert.ok(firstLoad.counts.skillLearns >= 20000, `Expected >=20000 skillLearns, got ${firstLoad.counts.skillLearns}`);
      assert.ok(firstLoad.counts.quests >= 6000, `Expected >=6000 quests, got ${firstLoad.counts.quests}`);
      assert.ok(firstLoad.counts.flyPaths >= 200, `Expected >=200 flyPaths, got ${firstLoad.counts.flyPaths}`);
      assert.ok(firstLoad.counts.zonemaps >= 140, `Expected >=140 zonemaps, got ${firstLoad.counts.zonemaps}`);

      // O(1) lookups check
      const t0 = performance.now();
      const skill = wasm.lookupSkillById(1);
      const skillMs = performance.now() - t0;
      assert.ok(skill && skill.id === 1 && skill.name, 'Expected skill #1 decoded from client_skills.xml');
      assert.ok(skillMs < 5.0, `Expected instant skill lookup, took ${skillMs.toFixed(2)}ms`);

      const learnsGladiator = wasm.lookupSkillLearnsByClass('FIGHTER') || wasm.lookupSkillLearnsByClass('GLADIATOR');
      assert.ok(Array.isArray(learnsGladiator) && learnsGladiator.length > 0, 'Expected FIGHTER/GLADIATOR learn table');

      const quest = wasm.lookupQuestById(1001);
      assert.ok(quest && quest.id === 1001 && quest.name, 'Expected quest #1001 decoded from quest.xml');

      let flyGroupId = 0;
      let fly = null;
      for (let gid = 1; gid <= 50000; gid++) {
        const probe = wasm.lookupFlyPathById(gid);
        if (probe) {
          flyGroupId = gid;
          fly = probe;
          break;
        }
      }
      assert.ok(fly && fly.groupId === flyGroupId && fly.start && fly.end, 'Expected real fly_path group decoded from fly_path.xml');

      const poeta = wasm.lookupZoneMap(210010000);
      assert.ok(poeta && poeta.id === 210010000 && poeta.name, 'Expected Poeta zonemap 210010000');

      // ACLG cache persistence check: reset C++ memory, then reload from AssetCache binary blob
      wasm.resetGameCatalogs();
      assert.equal(wasm.getSkillCatalogCount(), 0);
      assert.equal(wasm.getQuestCatalogCount(), 0);

      const secondLoad = await wasm.ensureExtendedGameCatalogsAsync();
      assert.equal(secondLoad.fromCache, true, 'Second load must restore directly from ACLG persistent cache');
      assert.equal(secondLoad.counts.skills, firstLoad.counts.skills);
      assert.equal(secondLoad.counts.skillLearns, firstLoad.counts.skillLearns);
      assert.equal(secondLoad.counts.quests, firstLoad.counts.quests);
      assert.equal(secondLoad.counts.flyPaths, firstLoad.counts.flyPaths);
      assert.equal(secondLoad.counts.zonemaps, firstLoad.counts.zonemaps);

      // Verify restored entries identical
      assert.deepEqual(wasm.lookupSkillById(1), skill);
      assert.deepEqual(wasm.lookupQuestById(1001), quest);
      assert.deepEqual(wasm.lookupFlyPathById(flyGroupId), fly);
      assert.deepEqual(wasm.lookupZoneMap(210010000), poeta);
    } finally {
      globalThis.fetch = origFetch;
      await new Promise((resolve) => testServer.close(resolve));
      if (prevPath === undefined) delete process.env.AION_CLIENT_PATH;
      else process.env.AION_CLIENT_PATH = prevPath;
    }
  });
});
