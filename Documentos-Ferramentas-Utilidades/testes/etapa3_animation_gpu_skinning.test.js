// tests/etapa3_animation_gpu_skinning.test.js
// Etapa 3 Verification: Multi-Entity AnimInstance Pool, .cal scripts, .caf 0x0826/0x0827/0x0829 controllers,
// 2-layer crossfade + upper-body overlay, rigid .cga hierarchy, IBoneAttachment sockets,
// 64B GPU Vertex Skinning (WebGPU & WebGL2), CharacterLODManager & AionScene multi-entity runtime.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { CryEngineWasmClient } from '../../Código Fonte - Aion Web Port/frontend/js/wasm/CryEngineWasmClient.js';
import server from '../../Código Fonte - Aion Web Port/backend/server.js';
import { CharacterLODManager } from '../../Código Fonte - Aion Web Port/frontend/js/scene/CharacterLODManager.js';
import { WebGPUBackend } from '../../Código Fonte - Aion Web Port/frontend/js/ral/WebGPUBackend.js';
import { WebGL2Backend } from '../../Código Fonte - Aion Web Port/frontend/js/ral/WebGL2Backend.js';
import { AionScene } from '../../Código Fonte - Aion Web Port/frontend/js/scene/AionScene.js';
import { AnimState } from '../../Código Fonte - Aion Web Port/frontend/js/scene/AnimationController.js';
import { Mat4 } from '../../Código Fonte - Aion Web Port/frontend/js/scene/Math3D.js';

const AION_CLIENT_DIR = process.env.AION_CLIENT_PATH || 'D:\\GameForge\\aionclassic';

function crc32Ascii(str) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) & 0xFF;
    for (let b = 0; b < 8; b++) {
      crc = (crc & 1) ? ((crc >>> 1) ^ 0xEDB88320) : (crc >>> 1);
    }
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function writeCString(buf, offset, str, maxLen) {
  const n = Math.min(str.length, maxLen - 1);
  for (let i = 0; i < n; i++) buf[offset + i] = str.charCodeAt(i) & 0xFF;
  buf[offset + n] = 0;
}

function buildChunkFile(chunks, fileType = 0xFFFF0000, version = 0x0744) {
  const headerSize = 20;
  let totalPayload = 0;
  for (const ch of chunks) totalPayload += ch.data.byteLength;
  const tableOff = headerSize + totalPayload;
  const totalBytes = tableOff + 4 + chunks.length * 16;

  const out = new Uint8Array(totalBytes);
  const dv = new DataView(out.buffer);
  writeCString(out, 0, 'CryTek', 8);
  dv.setUint32(8, fileType >>> 0, true);
  dv.setUint32(12, version >>> 0, true);
  dv.setUint32(16, tableOff >>> 0, true);

  let pos = headerSize;
  const offsets = [];
  for (const ch of chunks) {
    offsets.push(pos);
    out.set(ch.data, pos);
    pos += ch.data.byteLength;
  }

  dv.setUint32(tableOff, chunks.length >>> 0, true);
  for (let i = 0; i < chunks.length; i++) {
    const ch = chunks[i];
    const tp = tableOff + 4 + i * 16;
    dv.setUint32(tp + 0, ch.type >>> 0, true);
    dv.setUint32(tp + 4, ch.version >>> 0, true);
    dv.setUint32(tp + 8, offsets[i] >>> 0, true);
    dv.setInt32(tp + 12, ch.id | 0, true);
  }
  return out;
}

function buildSyntheticSkeleton(bones) {
  // 0xcccc0003 BoneAnim (20 + N*152), 0xcccc0005 BoneNameList, 0xcccc0012 BoneInitialPos (8 + N*48)
  const boneAnim = new Uint8Array(20 + bones.length * 152);
  const baDv = new DataView(boneAnim.buffer);
  baDv.setUint32(0, 0xcccc0003, true);
  baDv.setUint32(4, 0x0290, true);
  baDv.setUint32(8, 20, true);
  baDv.setInt32(12, 1, true);
  baDv.setInt32(16, bones.length, true);
  for (let i = 0; i < bones.length; i++) {
    const off = 20 + i * 152;
    baDv.setInt32(off + 0, i, true);
    baDv.setInt32(off + 4, bones[i].parentId ?? -1, true);
    baDv.setUint32(off + 8, bones[i].nChildren ?? 0, true);
    baDv.setUint32(off + 12, crc32Ascii(bones[i].name), true);
  }

  let nameBytesLen = 4;
  for (const b of bones) nameBytesLen += b.name.length + 1;
  const boneNames = new Uint8Array(nameBytesLen);
  const bnDv = new DataView(boneNames.buffer);
  bnDv.setInt32(0, bones.length, true);
  let np = 4;
  for (const b of bones) {
    for (let i = 0; i < b.name.length; i++) boneNames[np++] = b.name.charCodeAt(i);
    boneNames[np++] = 0;
  }

  const initPos = new Uint8Array(8 + bones.length * 48);
  const ipDv = new DataView(initPos.buffer);
  ipDv.setUint32(0, bones.length, true);
  ipDv.setUint32(4, 0, true);
  for (let i = 0; i < bones.length; i++) {
    const pos = bones[i].pos || [0, 0, 0];
    const off = 8 + i * 48;
    const mat = [1, 0, 0, 0, 1, 0, 0, 0, 1, pos[0], pos[1], pos[2]];
    for (let k = 0; k < 12; k++) ipDv.setFloat32(off + k * 4, mat[k], true);
  }

  return buildChunkFile([
    { type: 0xcccc0003, version: 0x0290, id: 1, data: boneAnim },
    { type: 0xcccc0005, version: 0x0745, id: 2, data: boneNames },
    { type: 0xcccc0012, version: 0x0001, id: 3, data: initPos }
  ]);
}

function buildTimingChunk(id = 10, startFrame = 0, endFrame = 30, ticksPerFrame = 160, secsPerTick = 1 / 4800) {
  const buf = new Uint8Array(64);
  const dv = new DataView(buf.buffer);
  dv.setUint32(0, 0xcccc000e, true);
  dv.setUint32(4, 0x0918, true);
  dv.setInt32(12, id, true);
  dv.setFloat32(16, secsPerTick, true);
  dv.setInt32(20, ticksPerFrame, true);
  dv.setInt32(56, startFrame, true);
  dv.setInt32(60, endFrame, true);
  return { type: 0xcccc000e, version: 0x0918, id, data: buf };
}

function buildController0829(id, ctrlId, keys) {
  const buf = new Uint8Array(8 + keys.length * 32);
  const dv = new DataView(buf.buffer);
  dv.setUint32(0, keys.length, true);
  dv.setUint32(4, ctrlId >>> 0, true);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const off = 8 + i * 32;
    dv.setInt32(off + 0, k.tick | 0, true);
    dv.setFloat32(off + 4, k.pos[0], true);
    dv.setFloat32(off + 8, k.pos[1], true);
    dv.setFloat32(off + 12, k.pos[2], true);
    const q = k.quat || [0, 0, 0, 1];
    dv.setFloat32(off + 16, q[0], true);
    dv.setFloat32(off + 20, q[1], true);
    dv.setFloat32(off + 24, q[2], true);
    dv.setFloat32(off + 28, q[3], true);
  }
  return { type: 0xcccc000d, version: 0x0829, id, data: buf };
}

function buildController0826Tcb(id, ctrlId, ctrlType, keys) {
  // CONTROLLER_CHUNK_DESC_0826 = 32B header; CryTCB3Key : BaseKey3, BaseTCB = 36B; CryTCBQKey : BaseKeyQ, BaseTCB = 40B
  const keyBytes = ctrlType === 9 ? 36 : 40;
  const buf = new Uint8Array(32 + keys.length * keyBytes);
  const dv = new DataView(buf.buffer);
  dv.setUint32(0, 0xcccc000d, true);
  dv.setUint32(4, 0x0826, true);
  dv.setInt32(12, id, true);
  dv.setInt32(16, ctrlType, true); // 9 = CTRL_TCB3, 10 = CTRL_TCBQ
  dv.setInt32(20, keys.length, true);
  dv.setUint32(24, 0, true);
  dv.setUint32(28, ctrlId >>> 0, true);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const off = 32 + i * keyBytes;
    dv.setInt32(off + 0, k.tick | 0, true);
    if (ctrlType === 9) {
      dv.setFloat32(off + 4, k.val[0], true);
      dv.setFloat32(off + 8, k.val[1], true);
      dv.setFloat32(off + 12, k.val[2], true);
    } else {
      dv.setFloat32(off + 4, k.val[0], true);
      dv.setFloat32(off + 8, k.val[1], true);
      dv.setFloat32(off + 12, k.val[2], true);
      dv.setFloat32(off + 16, k.val[3], true);
    }
  }
  return { type: 0xcccc000d, version: 0x0826, id, data: buf };
}

function buildSyntheticCga() {
  // 2 hierarchical nodes: root (mesh tri 0) + blade child (mesh tri 1) with TCB3 position animation on blade
  const mkNode = (id, parentId, objId, name, pos, posCtrlId, rotCtrlId, tmTx = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]) => {
    const buf = new Uint8Array(220);
    const dv = new DataView(buf.buffer);
    dv.setUint32(0, 0xcccc000b, true);
    dv.setUint32(4, 0x0823, true);
    dv.setInt32(12, id, true);
    writeCString(buf, 16, name, 64);
    dv.setInt32(80, objId, true);
    dv.setInt32(84, parentId, true);
    dv.setInt32(88, 0, true);
    dv.setInt32(92, -1, true);
    for (let k = 0; k < 16; k++) dv.setFloat32(100 + k * 4, tmTx[k], true);
    dv.setFloat32(164, pos[0], true); dv.setFloat32(168, pos[1], true); dv.setFloat32(172, pos[2], true);
    dv.setFloat32(176, 0, true); dv.setFloat32(180, 0, true); dv.setFloat32(184, 0, true); dv.setFloat32(188, 1, true);
    dv.setFloat32(192, 1, true); dv.setFloat32(196, 1, true); dv.setFloat32(200, 1, true);
    dv.setInt32(204, posCtrlId, true);
    dv.setInt32(208, rotCtrlId, true);
    dv.setInt32(212, -1, true);
    dv.setInt32(216, 0, true);
    return { type: 0xcccc000b, version: 0x0823, id, data: buf };
  };

  const mkTriMesh = (id, p0, p1, p2) => {
    // MESH_CHUNK_DESC_0744: 16B chdr + HasBone(1), HasVCol(1), pad(2) + nVerts(4) + nTVerts(4) + nFaces(4) + VertAnimID(4) = 36B
    // verts: 3*24B, faces: 1*20B, uvs: 3*8B, texFaces: 1*12B
    const buf = new Uint8Array(36 + 3 * 24 + 20 + 3 * 8 + 12);
    const dv = new DataView(buf.buffer);
    dv.setUint32(0, 0xcccc0000, true);
    dv.setUint32(4, 0x0744, true);
    dv.setInt32(12, id, true);
    dv.setUint8(16, 0);
    dv.setUint8(17, 0);
    dv.setInt32(20, 3, true);
    dv.setInt32(24, 3, true);
    dv.setInt32(28, 1, true);
    dv.setInt32(32, -1, true);
    const pts = [p0, p1, p2];
    for (let v = 0; v < 3; v++) {
      const o = 36 + v * 24;
      dv.setFloat32(o + 0, pts[v][0], true); dv.setFloat32(o + 4, pts[v][1], true); dv.setFloat32(o + 8, pts[v][2], true);
      dv.setFloat32(o + 12, 0, true); dv.setFloat32(o + 16, 0, true); dv.setFloat32(o + 20, 1, true);
    }
    const fOff = 36 + 3 * 24;
    dv.setInt32(fOff + 0, 0, true); dv.setInt32(fOff + 4, 1, true); dv.setInt32(fOff + 8, 2, true);
    dv.setInt32(fOff + 12, 0, true); dv.setInt32(fOff + 16, 1, true);
    const uvOff = fOff + 20;
    for (let v = 0; v < 3; v++) {
      dv.setFloat32(uvOff + v * 8, v === 1 ? 1 : 0, true);
      dv.setFloat32(uvOff + v * 8 + 4, v === 2 ? 1 : 0, true);
    }
    const tfOff = uvOff + 24;
    dv.setInt32(tfOff + 0, 0, true); dv.setInt32(tfOff + 4, 1, true); dv.setInt32(tfOff + 8, 2, true);
    return { type: 0xcccc0000, version: 0x0744, id, data: buf };
  };

  // Timing: 0..30 frames = 1.0s (4800 ticks)
  const timing = buildTimingChunk(1, 0, 30, 160, 1 / 4800);
  const posCtrl = buildController0826Tcb(10, 1001, 9, [
    { tick: 0, val: [0, 0, 0] },
    { tick: 4800, val: [0, 0, 200] } // moves child +2.0m up in Cry Z -> +2.0m in Web Y
  ]);
  const meshRoot = mkTriMesh(20, [0, 0, 0], [100, 0, 0], [0, 100, 0]);
  const meshBlade = mkTriMesh(21, [0, 0, 0], [50, 0, 0], [0, 50, 0]);
  const nodeRoot = mkNode(30, -1, 20, 'RootFrame', [0, 0, 0], -1, -1);
  const nodeBlade = mkNode(31, 30, 21, 'MovingBlade', [0, 0, 0], 10, -1);
  return buildChunkFile([timing, posCtrl, meshRoot, meshBlade, nodeRoot, nodeBlade], 0xFFFF0000, 0x0744);
}

test('Etapa 3: Multi-Entity AnimInstance Pool, .cal/.caf/.cga, BoneAttachments & GPU Skinning 64B', async (t) => {
  await t.test('1. Multi-entity AnimInstanceHandle pool isolates independent skeletons & animations', async () => {
    const client = new CryEngineWasmClient();
    await client.init();
    const m = client.module;

    const skelBytes = buildSyntheticSkeleton([
      { name: 'Bip01', parentId: -1, pos: [0, 0, 0] },
      { name: 'Bip01 Spine', parentId: 0, pos: [0, 0, 100] },
      { name: 'Rhand_bone', parentId: 1, pos: [30, 0, 120] },
      { name: 'Wing_bone', parentId: 1, pos: [0, -10, 130] }
    ]);

    const handCtrlId = crc32Ascii('Rhand_bone');
    const cafA = buildChunkFile([
      buildTimingChunk(1, 0, 30, 160, 1 / 4800),
      buildController0829(2, handCtrlId, [
        { tick: 0, pos: [30, 0, 20] },
        { tick: 4800, pos: [30, 0, 120] }
      ])
    ], 0xFFFF0001, 0x0744);

    const spineCtrlId = crc32Ascii('Bip01 Spine');
    const cafB = buildChunkFile([
      buildTimingChunk(1, 0, 30, 160, 1 / 4800),
      buildController0829(2, spineCtrlId, [
        { tick: 0, pos: [0, 0, 100] },
        { tick: 4800, pos: [80, 0, 100] }
      ])
    ], 0xFFFF0001, 0x0744);

    const h1 = client.createAnimInstance();
    const h2 = client.createAnimInstance();
    assert.ok(h1 >= 1 && h2 >= 1 && h1 !== h2);
    assert.ok(client.getActiveAnimInstanceCount() >= 2);

    const loadBytes = (fn, bytes) => {
      const ptr = m._malloc(bytes.byteLength);
      try {
        m.HEAPU8.set(bytes, ptr);
        return fn(ptr, bytes.byteLength);
      } finally {
        m._free(ptr);
      }
    };
    const loadNamedBytes = (fn, name, bytes) => {
      const ptr = m._malloc(bytes.byteLength);
      try {
        m.HEAPU8.set(bytes, ptr);
        return client._withCStr(name, (np) => fn(np, ptr, bytes.byteLength));
      } finally {
        m._free(ptr);
      }
    };

    assert.equal(loadBytes((p, l) => m._aion_anim_inst_load_skeleton_bytes(h1, p, l), skelBytes), 1);
    assert.equal(loadBytes((p, l) => m._aion_anim_inst_load_skeleton_bytes(h2, p, l), skelBytes), 1);
    assert.equal(loadNamedBytes((np, p, l) => m._aion_anim_inst_load_caf_bytes(h1, np, p, l, 0, 0.0, 1), 'clipA.caf', cafA), 1);
    assert.equal(loadNamedBytes((np, p, l) => m._aion_anim_inst_load_caf_bytes(h2, np, p, l, 0, 0.0, 1), 'clipB.caf', cafB), 1);

    client.updateAnimation(0.5, { instanceHandle: h1, cpuSkin: false });
    client.updateAnimation(0.5, { instanceHandle: h2, cpuSkin: false });

    const mat1 = client.getInstanceBoneMatrix(h1, 'Rhand_bone');
    const mat2 = client.getInstanceBoneMatrix(h2, 'Rhand_bone');
    assert.ok(mat1 && mat2);
    // On h1: Rhand Z lifted +0.50m (Web Y = 1.0 + 0.70 = 1.70m), X stayed -0.30m
    // On h2: Spine shifted +0.40m X Cry (Web X = -0.70m), Web Y stayed 1.20m
    assert.ok(Math.abs(mat1[13] - 1.70) < 0.02, `h1 hand Y expected ~1.70, got ${mat1[13]}`);
    assert.ok(Math.abs(mat2[13] - 1.20) < 0.02, `h2 hand Y expected ~1.20, got ${mat2[13]}`);
    assert.ok(Math.abs(mat2[12] - 0.70) < 0.02, `h2 hand X expected ~0.70, got ${mat2[12]}`);

    assert.equal(client.destroyAnimInstance(h1), true);
    // Destroyed h1 fails lookup while h2 continues animating cleanly
    assert.equal(client.getInstanceBoneMatrix(h1, 'Rhand_bone'), null);
    assert.equal(client.updateAnimation(0.99, { instanceHandle: h2, cpuSkin: false }), true);
    assert.equal(client.destroyAnimInstance(h2), true);
  });

  await t.test('2. .cal script parser, 2-layer crossfade + upper-body overlay & IBoneAttachment socket aliases', async () => {
    const client = new CryEngineWasmClient();
    await client.init();
    const m = client.module;

    const skelBytes = buildSyntheticSkeleton([
      { name: 'Bip01', parentId: -1, pos: [0, 0, 0] },
      { name: 'Bip01 L Calf', parentId: 0, pos: [-15, 0, 40] },
      { name: 'Bip01 Spine', parentId: 0, pos: [0, 0, 100] },
      { name: 'Rhand_bone', parentId: 2, pos: [30, 0, 20] },
      { name: 'Lhand_bone', parentId: 2, pos: [-30, 0, 20] },
      { name: 'Shield_bone', parentId: 2, pos: [-35, 5, 25] },
      { name: 'Wing_bone', parentId: 2, pos: [0, -15, 35] },
      { name: 'Rback_bone', parentId: 2, pos: [15, -12, 30] },
      { name: 'Lback_bone', parentId: 2, pos: [-15, -12, 30] }
    ]);

    const h = client.createAnimInstance();
    const sPtr = m._malloc(skelBytes.byteLength);
    m.HEAPU8.set(skelBytes, sPtr);
    m._aion_anim_inst_load_skeleton_bytes(h, sPtr, skelBytes.byteLength);
    m._free(sPtr);

    // Parse .cal script with comments, $AnimationDir, ? optional lines
    const calText = [
      '// comment line',
      '$AnimationDir = ../animation',
      'nidle = lf_nidle_001_loop.caf',
      'nrun = ?lf_nrun_001_loop.caf',
      'attack = objects/pc/lf/animation/lf_cattack_1hand_run_001.caf'
    ].join('\n');
    const calBytes = new TextEncoder().encode(calText);
    const cPtr = m._malloc(calBytes.byteLength);
    m.HEAPU8.set(calBytes, cPtr);
    const calOk = client._withCStr('objects/pc/lf/mesh', (dirPtr) =>
      m._aion_anim_inst_load_cal_bytes(h, dirPtr, cPtr, calBytes.byteLength)
    );
    m._free(cPtr);
    assert.equal(calOk, 1);
    assert.equal(client.resolveCalClip(h, 'nidle'), 'objects/pc/lf/animation/lf_nidle_001_loop.caf');
    assert.equal(client.resolveCalClip(h, 'nrun'), 'objects/pc/lf/animation/lf_nrun_001_loop.caf');
    assert.equal(client.resolveCalClip(h, 'attack'), 'objects/pc/lf/animation/lf_cattack_1hand_run_001.caf');

    // Verify all 6 socket bones and aliases resolve to valid 4x4 matrices
    for (const alias of ['Rhand_bone', 'weapon_r', 'Lhand_bone', 'weapon_l', 'Shield_bone', 'shield', 'Wing_bone', 'wing', 'Rback_bone', 'back_weapon_r', 'Lback_bone', 'back_weapon_l']) {
      assert.ok(client._withCStr(alias, (bp) => m._aion_anim_inst_find_bone_index(h, bp)) >= 0, `Socket ${alias} must resolve`);
      const mat = client.getInstanceBoneMatrix(h, alias);
      assert.ok(mat && mat.length === 16, `Socket ${alias} matrix must compute`);
    }

    // Load Layer 0 (lower body leg moves +0.30m) + smooth crossfade + Layer 1 upper-body attack
    const calfCtrl = crc32Ascii('Bip01 L Calf');
    const handCtrl = crc32Ascii('Rhand_bone');
    const clipRun = buildChunkFile([
      buildTimingChunk(1, 0, 30, 160, 1 / 4800),
      buildController0829(2, calfCtrl, [
        { tick: 0, pos: [-15, 0, 40] },
        { tick: 4800, pos: [-15, 0, 70] }
      ]),
      buildController0829(3, handCtrl, [
        { tick: 0, pos: [30, 0, 20] },
        { tick: 4800, pos: [30, 0, 20] }
      ])
    ], 0xFFFF0001, 0x0744);

    const clipAttackUpper = buildChunkFile([
      buildTimingChunk(1, 0, 30, 160, 1 / 4800),
      buildController0829(2, calfCtrl, [
        { tick: 0, pos: [-15, 0, 999] } // MUST BE IGNORED on layer 1 (not upper body!)
      ]),
      buildController0829(3, handCtrl, [
        { tick: 0, pos: [30, 0, 120] },
        { tick: 4800, pos: [30, 0, 120] }
      ])
    ], 0xFFFF0001, 0x0744);

    const loadLayer = (name, bytes, layer, blendSec, loop) => {
      const p = m._malloc(bytes.byteLength);
      m.HEAPU8.set(bytes, p);
      const ok = client._withCStr(name, (np) => m._aion_anim_inst_load_caf_bytes(h, np, p, bytes.byteLength, layer, blendSec, loop ? 1 : 0));
      m._free(p);
      return ok;
    };

    assert.equal(loadLayer('run.caf', clipRun, 0, 0.0, true), 1);
    assert.equal(loadLayer('atk.caf', clipAttackUpper, 1, 0.0, false), 1);
    assert.equal(m._aion_anim_inst_advance(h, 0.5, 0), 1);

    const legMat = client.getInstanceBoneMatrix(h, 'Bip01 L Calf');
    const handMat = client.getInstanceBoneMatrix(h, 'Rhand_bone');
    // Lower leg ignored Layer 1's 999cm and followed Layer 0 (~0.55m height)
    assert.ok(legMat[13] < 1.0 && legMat[13] > 0.45, `Lower body must stay on Layer 0 (legY=${legMat[13]})`);
    // Upper hand followed Layer 1 (+1.20m above Spine=1.0 -> 2.20m)
    assert.ok(Math.abs(handMat[13] - 2.20) < 0.02, `Upper body must follow Layer 1 attack (handY=${handMat[13]})`);

    // Stop Layer 1 -> returns hand back to Layer 0 pose (1.20m)
    assert.equal(client.stopAnimationLayer(1, 0.0, h), true);
    client.updateAnimation(0.5, { instanceHandle: h, cpuSkin: false });
    const handAfter = client.getInstanceBoneMatrix(h, 'Rhand_bone');
    assert.ok(Math.abs(handAfter[13] - 1.20) < 0.02);
    client.destroyAnimInstance(h);
  });

  await t.test('3. Rigid .cga hierarchy builds per-node 64B GPU geometry & advances controller', async () => {
    const client = new CryEngineWasmClient();
    await client.init();
    const m = client.module;

    const cgaBytes = buildSyntheticCga();
    const h = client.createAnimInstance();
    const ptr = m._malloc(cgaBytes.byteLength);
    m.HEAPU8.set(cgaBytes, ptr);
    const ok = client._withCStr('synthetic_blade.cga', (np) => m._aion_anim_inst_load_cga_bytes(h, np, ptr, cgaBytes.byteLength, 0.01));
    m._free(ptr);
    assert.equal(ok, 1);
    assert.equal(m._aion_anim_inst_get_bone_count(h), 2);
    assert.equal(m._aion_anim_inst_get_controller_count(h, 0), 1);

    const s64 = client.getSlotSkinned64Data(0, h);
    assert.ok(s64 && s64.byteLength === 6 * 64, `Expected 6 vertices * 64B for synthetic CGA (got ${s64?.byteLength})`);
    // First 3 vertices bound to node 0, next 3 bound to node 1
    assert.equal(s64[0 * 64 + 44], 0);
    assert.equal(s64[0 * 64 + 48], 255);
    assert.equal(s64[3 * 64 + 44], 1);
    assert.equal(s64[3 * 64 + 48], 255);

    client.updateAnimation(0.5, { instanceHandle: h, cpuSkin: false });
    const pal = client.getInstanceBonePalette(h, true);
    assert.ok(pal && pal.length === 24);
    // Node 0 translation Y stays 0, Node 1 translation Y moves +1.0m at t=0.5s (palette row 1 w = idx 12 + 7)
    assert.ok(Math.abs(pal[7]) < 1e-4, 'Static CGA root node must stay at Y=0');
    assert.ok(Math.abs(pal[12 + 7] - 1.0) < 0.02, `Animated CGA child node Y expected ~1.0m at t=0.5s, got ${pal[12 + 7]}`);
    client.destroyAnimInstance(h);
  });

  await t.test('4. GPU skinning 64B vs CPU CrySkinFull equivalence, real .cal & .cga on AION client PAKs', async () => {
    if (!fs.existsSync(AION_CLIENT_DIR)) return;
    const lfMeshPak = path.join(AION_CLIENT_DIR, 'Objects', 'pc', 'lf', 'mesh', 'Mesh_Meshes_000.pak');
    const anim003Pak = path.join(AION_CLIENT_DIR, 'Objects', 'pc', 'lf', 'Animation', 'Animation_Animations_003.pak');
    const itemsXmlPak = path.join(AION_CLIENT_DIR, 'data', 'items', 'items.pak');
    if (!fs.existsSync(lfMeshPak) || !fs.existsSync(anim003Pak)) return;

    const prevPath = process.env.AION_CLIENT_PATH;
    process.env.AION_CLIENT_PATH = AION_CLIENT_DIR;
    const reqHandler = server.listeners('request')[0];
    const testServer = http.createServer(reqHandler);
    await new Promise((resolve) => testServer.listen(0, '127.0.0.1', resolve));
    const port = testServer.address().port;
    const origFetch = globalThis.fetch;
    globalThis.fetch = (u, opts) => origFetch(typeof u === 'string' && u.startsWith('/') ? `http://127.0.0.1:${port}${u}` : u, opts);

    try {
      const client = new CryEngineWasmClient();
      await client.init();
      await client.mountPakStreamFromUrl('lf_mesh.pak', '/api/byoc/pak?path=Objects/pc/lf/mesh/Mesh_Meshes_000.pak', fs.statSync(lfMeshPak).size, true);
      await client.mountPakStreamFromUrl('lf_anim3.pak', '/api/byoc/pak?path=Objects/pc/lf/Animation/Animation_Animations_003.pak', fs.statSync(anim003Pak).size, true);

      const h = client.createAnimInstance();
      const res = await client.initAnimationSystem({
        instanceHandle: h,
        skeletonPath: 'lf.cgf',
        calPath: 'lf.cal',
        cafPath: 'lf_nidle_001_loop.caf',
        slots: [{ slot: 0, path: 'lfch_a001_body.cgf', scale: 0.01 }],
        cpuSkin: true
      });
      assert.ok(res && res.slots.length === 1);
      assert.ok(res.calCount >= 5, `Expected real lf.cal clips >= 5, got ${res.calCount}`);
      const slot0 = res.slots[0];
      assert.ok(slot0.skinned64 && slot0.skinned64.byteLength === slot0.vertexCount * 64);

      // Evaluate at t=1.25s with cpuSkin=true AND compare GPU 64B vertex skinning formula against CrySkinFull
      assert.equal(client.updateAnimation(1.25, { instanceHandle: h, cpuSkin: true }), true);
      const cpuVerts = client.getSlotVerticesView(0, h);
      const pal = client.getInstanceBonePalette(h, true);
      assert.ok(cpuVerts && pal && pal.length === 105 * 12);

      const s64Dv = new DataView(slot0.skinned64.buffer, slot0.skinned64.byteOffset, slot0.skinned64.byteLength);
      let maxErr = 0;
      for (let v = 0; v < slot0.vertexCount; v++) {
        const b = v * 64;
        const px = s64Dv.getFloat32(b + 0, true);
        const py = s64Dv.getFloat32(b + 4, true);
        const pz = s64Dv.getFloat32(b + 8, true);
        let sx = 0, sy = 0, sz = 0;
        for (let k = 0; k < 4; k++) {
          const j = Math.min(slot0.skinned64[b + 44 + k], 127);
          const w = slot0.skinned64[b + 48 + k] / 255.0;
          if (w <= 0) continue;
          const mOff = j * 12;
          sx += w * (pal[mOff + 0] * px + pal[mOff + 1] * py + pal[mOff + 2] * pz + pal[mOff + 3]);
          sy += w * (pal[mOff + 4] * px + pal[mOff + 5] * py + pal[mOff + 6] * pz + pal[mOff + 7]);
          sz += w * (pal[mOff + 8] * px + pal[mOff + 9] * py + pal[mOff + 10] * pz + pal[mOff + 11]);
        }
        const err = Math.hypot(sx - cpuVerts[v * 8 + 0], sy - cpuVerts[v * 8 + 1], sz - cpuVerts[v * 8 + 2]);
        if (err > maxErr) maxErr = err;
      }
      assert.ok(maxErr < 0.002, `GPU 64B linear blend skinning must match CPU CrySkinFull within 2mm (maxErr=${maxErr})`);

      // Check real IBoneAttachment sockets & weaponType catalog extraction
      for (const bone of ['Rhand_bone', 'Lhand_bone', 'Shield_bone', 'Wing_bone', 'Rback_bone', 'Lback_bone']) {
        const bm = client.getInstanceBoneMatrix(h, bone);
        assert.ok(bm && bm.length === 16 && Number.isFinite(bm[13]), `Real socket ${bone} must evaluate on lf.cgf`);
      }

      if (fs.existsSync(itemsXmlPak)) {
        await client.mountPakStreamFromUrl('items.pak', '/api/byoc/pak?path=data/items/items.pak', fs.statSync(itemsXmlPak).size, true);
        await client.indexItemsCatalogFromPakAsync('client_items.xml');
        const sword = client.lookupItemById(100000001);
        assert.equal(sword?.weaponType, '1h_sword');
        assert.equal(sword?.equipmentSlots, 'main_or_sub');
      }

      client.destroyAnimInstance(h);
    } finally {
      globalThis.fetch = origFetch;
      await new Promise((resolve) => testServer.close(resolve));
      if (prevPath === undefined) delete process.env.AION_CLIENT_PATH;
      else process.env.AION_CLIENT_PATH = prevPath;
    }
  });

  await t.test('5. WebGPU & WebGL2 GPU Skinning 64B pipelines, CharacterLODManager & AionScene integration', async () => {
    // 5a. WebGPUBackend 64B pipeline & dynamic bone palette offset
    const prevGpuGlobals = {
      GPUBufferUsage: globalThis.GPUBufferUsage,
      GPUShaderStage: globalThis.GPUShaderStage,
      GPUTextureUsage: globalThis.GPUTextureUsage
    };
    if (!globalThis.GPUBufferUsage) globalThis.GPUBufferUsage = { UNIFORM: 64, VERTEX: 32, INDEX: 16, COPY_DST: 8 };
    if (!globalThis.GPUShaderStage) globalThis.GPUShaderStage = { VERTEX: 1, FRAGMENT: 2 };
    if (!globalThis.GPUTextureUsage) globalThis.GPUTextureUsage = { TEXTURE_BINDING: 4, COPY_DST: 2, RENDER_ATTACHMENT: 16 };

    const bindGroupLayouts = [];
    const pipelineConfigs = [];
    const writeCalls = [];
    const dynamicOffsetCalls = [];
    const mockGpuDevice = {
      createShaderModule: () => ({}),
      createTexture: () => ({ createView: () => ({}), destroy() {} }),
      createSampler: () => ({}),
      createBindGroupLayout: (desc) => { bindGroupLayouts.push(desc); return desc; },
      createBindGroup: (desc) => desc,
      createPipelineLayout: (desc) => desc,
      createRenderPipeline: (desc) => { pipelineConfigs.push(desc); return { desc }; },
      createBuffer: (desc) => ({ size: desc.size, destroy() {} }),
      createCommandEncoder: () => ({
        beginRenderPass: () => ({
          setPipeline() {},
          setBindGroup(idx, bg, offsets) { if (offsets) dynamicOffsetCalls.push(offsets); },
          setVertexBuffer() {},
          setIndexBuffer() {},
          drawIndexed() {},
          end() {}
        }),
        finish: () => ({})
      }),
      queue: {
        writeBuffer: (buf, offset, data) => writeCalls.push({ offset, len: data?.byteLength ?? data?.length ?? 0 }),
        writeTexture() {},
        submit() {}
      }
    };
    const gpuBackend = new WebGPUBackend({ width: 320, height: 240, getContext: () => ({ configure() {}, getCurrentTexture: () => ({ createView: () => ({}) }) }) });
    gpuBackend.device = mockGpuDevice;
    gpuBackend.context = gpuBackend.canvas.getContext();
    gpuBackend.format = 'bgra8unorm';
    gpuBackend.defaultSampler = {};
    gpuBackend.clampSampler = {};
    gpuBackend.linearPostSampler = {};
    gpuBackend._createRenderTargets();
    gpuBackend._createShadowResources();
    gpuBackend._createDummyTexture();
    gpuBackend._createPipelines();
    gpuBackend._allocateUniformRingBuffer(gpuBackend.maxDrawsCapacity);
    gpuBackend._allocateBonePaletteBuffer(gpuBackend.bonePaletteCapacity);
    gpuBackend._allocateInstanceBuffer(gpuBackend.instanceCapacityMatrices);

    assert.equal(gpuBackend.uniformBgl.entries.length, 2);
    assert.equal(gpuBackend.uniformBgl.entries[1].binding, 1);
    assert.equal(gpuBackend.uniformBgl.entries[1].buffer.minBindingSize, 6144);
    assert.ok(gpuBackend.pipelines.sdr_64_single_opaque, 'WebGPU must compile sdr_64_single_opaque');
    assert.ok(gpuBackend.pipelines.hdr_64_single_opaque, 'WebGPU must compile hdr_64_single_opaque');
    assert.ok(gpuBackend.shadowPipelines.single_64, 'WebGPU must compile shadowPipelines.single_64');

    const bonePalette = new Float32Array(128 * 12);
    for (let b = 0; b < 128; b++) { bonePalette[b * 12] = 1; bonePalette[b * 12 + 5] = 1; bonePalette[b * 12 + 10] = 1; }
    const skinnedMeshGpu = { vertexStride: 64, vertexCount: 3, indexCount: 3, indexType: 32, gpuVertexBuffer: {}, gpuIndexBuffer: {} };
    gpuBackend.beginShadowPass(0, new Float32Array(16), 28.0);
    gpuBackend.drawIndexed(skinnedMeshGpu, Mat4.create(), Mat4.create(), { bonePalette }, null);
    gpuBackend.endShadowPass();
    assert.ok(dynamicOffsetCalls.some((o) => o.length === 2 && o[1] === 6144), 'Shadow pass skinned draw must upload bone palette slot >= 1');
    gpuBackend.dispose();
    for (const [k, v] of Object.entries(prevGpuGlobals)) {
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
    }

    // 5b. WebGL2Backend 64B attributes & uBoneTex
    const attribIPointers = [];
    const uniformNames = [];
    const texImages = [];
    const texSubImages = [];
    const mockGl = {
      VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4,
      ARRAY_BUFFER: 5, ELEMENT_ARRAY_BUFFER: 6, STATIC_DRAW: 7, TEXTURE_2D: 8,
      RGBA: 9, RGBA32F: 10, FLOAT: 11, UNSIGNED_BYTE: 12, SHORT: 13, UNSIGNED_INT: 14, UNSIGNED_SHORT: 15,
      TEXTURE0: 0x84C0, TEXTURE8: 0x84C8, NEAREST: 0x2600, LINEAR: 0x2601, CLAMP_TO_EDGE: 0x812F,
      TEXTURE_MIN_FILTER: 100, TEXTURE_MAG_FILTER: 101, TEXTURE_WRAP_S: 102, TEXTURE_WRAP_T: 103,
      TRIANGLES: 4, COLOR_BUFFER_BIT: 1, DEPTH_BUFFER_BIT: 2, DEPTH_TEST: 3, BLEND: 4, CULL_FACE: 5,
      SRC_ALPHA: 6, ONE_MINUS_SRC_ALPHA: 7,
      createShader: () => ({}), shaderSource() {}, compileShader() {},
      getShaderParameter: () => true, getProgramParameter: () => true,
      createProgram: () => ({}), attachShader() {}, linkProgram() {}, useProgram() {},
      deleteProgram() {}, deleteShader() {}, deleteTexture() {}, deleteBuffer() {}, deleteFramebuffer() {},
      createBuffer: () => ({}), bindBuffer() {}, bufferData() {},
      createTexture: () => ({}), bindTexture() {}, activeTexture() {}, texParameteri() {},
      texImage2D: (...args) => texImages.push(args),
      texSubImage2D: (...args) => texSubImages.push(args),
      getUniformLocation: (_p, name) => { uniformNames.push(name); return name; },
      enableVertexAttribArray() {}, disableVertexAttribArray() {},
      vertexAttribPointer() {},
      vertexAttribIPointer: (...args) => attribIPointers.push(args),
      vertexAttrib4f() {}, vertexAttribI4ui() {},
      uniformMatrix4fv() {}, uniform1i() {}, uniform1f() {}, uniform3fv() {}, uniform4fv() {}, uniform4f() {},
      drawElements() {}, clearColor() {}, clear() {}, viewport() {}, enable() {}, disable() {}, depthMask() {}, blendFunc() {}
    };
    const gl2Backend = new WebGL2Backend({ width: 320, height: 240, getContext: () => mockGl });
    gl2Backend.gl = mockGl;
    gl2Backend._createProgram();
    gl2Backend._createDummyTexture();
    assert.ok(gl2Backend.skinnedProgram && gl2Backend.shadowSkinnedProgram);
    assert.ok(uniformNames.includes('uBoneTex'));
    assert.ok(texImages.some((a) => a[2] === mockGl.RGBA32F && a[3] === 3 && a[4] === 128));
    gl2Backend.drawIndexed(skinnedMeshGpu, Mat4.create(), Mat4.create(), { bonePalette }, null);
    assert.ok(attribIPointers.some((a) => a[0] === 9 && a[1] === 4 && a[2] === mockGl.UNSIGNED_BYTE && a[3] === 64 && a[4] === 44));
    assert.ok(texSubImages.length >= 1);
    gl2Backend.dispose();

    // 5c. CharacterLODManager tiers & AionScene multi-entity GPU skinning + BoneAttachment integration
    const lodMgr = new CharacterLODManager();
    assert.equal(lodMgr.evaluateEntityLod(60, { isLocalPlayer: true }).lodTier, 0);
    assert.equal(lodMgr.evaluateEntityLod(22).lodTier, 1);
    assert.equal(lodMgr.evaluateEntityLod(50).lodTier, 2);
    assert.equal(lodMgr.evaluateEntityLod(90).lodTier, 3);
    lodMgr.setSiegeOptimization(true);
    assert.equal(lodMgr.maxVisibleChars, 50);
    assert.equal(lodMgr.evaluateEntityLod(30).renderAttachments, false);

    // 5d. Verify AionScene 64B GPU upload & BoneAttachment world matrix composition
    const uploadedBuffers = [];
    const mockSceneBackend = {
      type: 'WebGPU',
      capabilities: { textureCompressionBC: false },
      createBuffer: (kind, data, usage) => {
        const entry = { kind, byteLength: data?.byteLength ?? 0, usage };
        uploadedBuffers.push(entry);
        return entry;
      },
      createRawTexture: () => ({}),
      deleteBuffer() {}
    };
    const fakeWasm = {
      initialized: true,
      updateAnimation: () => true,
      getInstanceBonePalette: () => bonePalette,
      getInstanceBoneMatrix: (_h, boneName, outMat) => {
        const m = new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0.25,1.15,-0.1,1]);
        if (outMat) { outMat.set(m); return outMat; }
        return m;
      },
      destroyAnimInstance: () => true
    };
    const sceneProto = AionScene.prototype;
    const sceneMock = Object.create(sceneProto);
    sceneMock.backend = mockSceneBackend;
    sceneMock.wasmClient = fakeWasm;
    sceneMock.wasmSceneItems = [];
    sceneMock.wasmSkyboxItems = [];
    sceneMock.wasmSkydomeItems = [];
    sceneMock.wasmRemoteItems = [];
    sceneMock._remoteAnimInstances = new Map();
    sceneMock._attachmentTmpBoneMat = new Float32Array(16);
    sceneMock.charLodManager = new CharacterLODManager();
    sceneMock.charPos = [10, 0, -5];
    sceneMock.charRotY = 0;
    sceneMock.metrics = {};
    sceneMock.shadowsEnabled = false;
    sceneMock.animationController = null;
    sceneMock.setWasmSceneData({
      animationSystem: {
        instanceHandle: 1,
        duration: 2.0,
        bonePalette,
        slots: [{
          slot: 0,
          name: 'lf_body',
          vertexCount: 3,
          skinned64: new Uint8Array(3 * 64),
          vertices: new Float32Array(24),
          indices: new Uint32Array([0, 1, 2]),
          bounds: [-0.5, 0, -0.5, 0.5, 1.8, 0.5]
        }],
        attachments: [{
          kind: 'weapon',
          boneName: 'Rhand_bone',
          activeBone: 'Rhand_bone',
          sheathedBone: 'Rback_bone',
          itemId: 100000001,
          meshPath: 'objects/items/sw_c001.cgf',
          mesh: { vertices: new Float32Array(24), vertices48: new Uint8Array(3 * 48), indices: new Uint32Array([0, 1, 2]) }
        }]
      }
    });
    sceneMock._uploadGpuResources();
    const skinnedItem = sceneMock.wasmSceneItems.find((it) => it.isLocalSkinnedCharacter);
    const attItem = sceneMock.wasmSceneItems.find((it) => it.isAttachment);
    assert.ok(skinnedItem?.gpuMesh?.vertexStride === 64 && skinnedItem.bufferUsage === 'static');
    assert.ok(uploadedBuffers.some((b) => b.byteLength === 3 * 64 && b.usage === 'static'));
    assert.ok(attItem && attItem.attachBone === 'Rhand_bone');
    sceneMock.destroy();
  });
});
