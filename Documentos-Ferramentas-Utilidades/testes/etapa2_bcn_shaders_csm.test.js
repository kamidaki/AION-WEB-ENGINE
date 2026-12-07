// tests/etapa2_bcn_shaders_csm.test.js
// Etapa 2 Verification: Full BCn native mipmaps (skipping CPU RGBA fallback when desired),
// BC4/BC5 (3Dc), Cubemaps, compact formats (R5G6B5, A8, L8, A16B16G16R16F),
// 48B CGF orthogonal tangents & vertex color, ShaderMode (Skin SSS / Hair Kajiya-Kay / Terrain Array / Water),
// 2-Cascade Texel-Snapped CSM & Remote Player SM_PLAYER_INFO Appearance Tinting.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CryEngineWasmClient } from '../../Código Fonte - Aion Web Port/frontend/js/wasm/CryEngineWasmClient.js';
import { IRenderBackend } from '../../Código Fonte - Aion Web Port/frontend/js/ral/RAL.js';
import { ShaderVariantManager, ShaderMode } from '../../Código Fonte - Aion Web Port/frontend/js/ral/ShaderVariantManager.js';
import { computeCsmCascades } from '../../Código Fonte - Aion Web Port/frontend/js/ral/ShadowCascadeHelper.js';
import { WorldStreamingManager } from '../../Código Fonte - Aion Web Port/frontend/js/scene/WorldStreamingManager.js';

const AION_CLIENT_DIR = process.env.AION_CLIENT_PATH || 'D:\\GameForge\\aionclassic';

function makeFourCC(str) {
  return (
    str.charCodeAt(0) |
    (str.charCodeAt(1) << 8) |
    (str.charCodeAt(2) << 16) |
    (str.charCodeAt(3) << 24)
  ) >>> 0;
}

function buildDdsHeader({
  width,
  height,
  mipCount = 1,
  pfFlags = 0x4,
  fourCC = 0,
  rgbBitCount = 0,
  rMask = 0,
  gMask = 0,
  bMask = 0,
  aMask = 0,
  caps2 = 0,
  payloadBytes = 0
}) {
  const buf = new Uint8Array(128 + payloadBytes);
  const dv = new DataView(buf.buffer);
  buf[0] = 0x44; buf[1] = 0x44; buf[2] = 0x53; buf[3] = 0x20; // 'DDS '
  dv.setUint32(4, 124, true); // dwSize
  dv.setUint32(8, 0x1007 | (mipCount > 1 ? 0x20000 : 0), true); // dwFlags
  dv.setUint32(12, height, true);
  dv.setUint32(16, width, true);
  dv.setUint32(28, mipCount, true);
  dv.setUint32(76, 32, true); // ddspf.dwSize
  dv.setUint32(80, pfFlags, true);
  dv.setUint32(84, fourCC, true);
  dv.setUint32(88, rgbBitCount, true);
  dv.setUint32(92, rMask, true);
  dv.setUint32(96, gMask, true);
  dv.setUint32(100, bMask, true);
  dv.setUint32(104, aMask, true);
  dv.setUint32(108, 0x1000 | (caps2 ? 0x8 : 0), true);
  dv.setUint32(112, caps2, true);
  return buf;
}

function encodeGameServerPacket(op, payloadBytes) {
  const wireOp = (((op + 0xc4) & 0xffff) ^ 0xd4) & 0xffff;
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

test('Etapa 2: Full BCn Mips, BC4/BC5, Cubemaps, 48B Tangents, Shaders & 2-Cascade CSM', async (t) => {
  await t.test('1. DdsDecoder supports BC5/ATI2, BC4/ATI1, full mips, wantRgbaFallback=false, cubemaps & R5G6B5/A8/L8', async () => {
    const wasm = new CryEngineWasmClient();
    await wasm.init();

    // 1a. BC5 (ATI2) 8x8 with 3 mip levels (64B + 16B + 16B = 96B)
    const bc5Dds = buildDdsHeader({
      width: 8,
      height: 8,
      mipCount: 3,
      pfFlags: 0x4,
      fourCC: makeFourCC('ATI2'),
      payloadBytes: 96
    });
    // Set neutral normal (x=128, y=128) in block 0 endpoints
    bc5Dds[128 + 0] = 128; bc5Dds[128 + 1] = 128;
    bc5Dds[128 + 8] = 128; bc5Dds[128 + 9] = 128;

    const bc5NoCpu = wasm.loadDdsBytes(bc5Dds, 'norm_ati2.dds', { wantRgbaFallback: false });
    assert.ok(bc5NoCpu, 'ATI2 DDS must parse');
    assert.equal(bc5NoCpu.bcFormat, 6, 'ATI2 must map to DDS_FMT_BC5 (6)');
    assert.equal(bc5NoCpu.validMipCount, 3, 'All 3 mips (8x8, 4x4, 2x2) must be extracted');
    assert.equal(bc5NoCpu.levels.length, 3);
    assert.equal(bc5NoCpu.bcData.byteLength, 64);
    assert.equal(bc5NoCpu.bcAllData.byteLength, 96);
    assert.equal(bc5NoCpu.rgbaData, null, 'wantRgbaFallback=false must skip CPU DXT decompression');

    const bc5WithCpu = wasm.loadDdsBytes(bc5Dds, 'norm_ati2.dds', { wantRgbaFallback: true });
    assert.ok(bc5WithCpu.rgbaData && bc5WithCpu.rgbaData.byteLength === 8 * 8 * 4);
    // Neutral XY=(128,128) => Z reconstructed ~ 255
    assert.ok(bc5WithCpu.rgbaData[2] >= 250, `Expected reconstructed normal Z ~ 255, got ${bc5WithCpu.rgbaData[2]}`);

    // 1b. BC4 (ATI1) 8x8 (32B payload)
    const bc4Dds = buildDdsHeader({
      width: 8,
      height: 8,
      mipCount: 1,
      pfFlags: 0x4,
      fourCC: makeFourCC('ATI1'),
      payloadBytes: 32
    });
    const bc4 = wasm.loadDdsBytes(bc4Dds, 'mask_ati1.dds', { wantRgbaFallback: true });
    assert.equal(bc4.bcFormat, 5);
    assert.equal(bc4.bcData.byteLength, 32);
    assert.equal(bc4.rgbaData.byteLength, 256);

    // 1c. Uncompressed R5G6B5 4x4 -> pure red (0xF800) & white (0xFFFF)
    const rgb565Dds = buildDdsHeader({
      width: 4,
      height: 4,
      pfFlags: 0x40,
      rgbBitCount: 16,
      rMask: 0xF800,
      gMask: 0x07E0,
      bMask: 0x001F,
      payloadBytes: 4 * 4 * 2
    });
    const dv565 = new DataView(rgb565Dds.buffer, 128);
    dv565.setUint16(0, 0xF800, true);
    dv565.setUint16(2, 0x07E0, true);
    const dec565 = wasm.loadDdsBytes(rgb565Dds, 'tex_565.dds');
    assert.equal(dec565.bcFormat, 1);
    assert.deepEqual([...dec565.rgbaData.subarray(0, 8)], [255, 0, 0, 255, 0, 255, 0, 255]);

    // 1d. Uncompressed A8 2x2
    const a8Dds = buildDdsHeader({
      width: 2,
      height: 2,
      pfFlags: 0x2,
      rgbBitCount: 8,
      aMask: 0xFF,
      payloadBytes: 4
    });
    a8Dds.set([0, 64, 192, 255], 128);
    const decA8 = wasm.loadDdsBytes(a8Dds, 'alpha8.dds');
    assert.equal(decA8.rgbaData[3], 0);
    assert.equal(decA8.rgbaData[7], 64);
    assert.equal(decA8.rgbaData[15], 255);

    // 1e. DXT1 Cubemap (6 faces x 3 mips: 16x16=128B, 8x8=32B, 4x4=8B => 168B per face x 6 = 1008B)
    const cubeDds = buildDdsHeader({
      width: 16,
      height: 16,
      mipCount: 3,
      pfFlags: 0x4,
      fourCC: makeFourCC('DXT1'),
      caps2: 0xFE00, // DDSCAPS2_CUBEMAP | ALLFACES
      payloadBytes: 168 * 6
    });
    const decCube = wasm.loadDdsBytes(cubeDds, 'sky_cube.dds', { wantRgbaFallback: false });
    assert.equal(decCube.isCubemap, true);
    assert.equal(decCube.faceCount, 6);
    assert.equal(decCube.validMipCount, 3);
    assert.equal(decCube.levels.length, 18);
    assert.equal(decCube.bcAllData.byteLength, 1008);

    // 1f. Real shipped AION PAK cubemap & float16 DDS if client exists
    const defPak = path.join(AION_CLIENT_DIR, 'Textures', 'defaults', 'defaults.pak');
    if (fs.existsSync(defPak)) {
      const mRes = wasm.mountPak('defaults.pak', fs.readFileSync(defPak), { bindRoot: 'textures/defaults' });
      assert.equal(mRes.ok, true);
      const envCube = wasm.loadDdsFromPak('textures/defaults/default_cubemap.dds', { wantRgbaFallback: false });
      assert.ok(envCube, 'default_cubemap.dds must decode from defaults.pak');
      assert.equal(envCube.isCubemap, true);
      assert.equal(envCube.faceCount, 6);
      assert.equal(envCube.validMipCount, 9);
      assert.equal(envCube.rgbaData, null);

      const hdrAir = wasm.loadDdsFromPak('textures/defaults/mrt_airlight.dds');
      assert.ok(hdrAir && hdrAir.width === 512 && hdrAir.validMipCount === 10, 'mrt_airlight A16B16G16R16F must decode all 10 mips');
    }
  });

  await t.test('2. CGF 48-byte vertices contain finite orthogonal Gram-Schmidt tangents & vertexColor', async () => {
    const headPak = path.join(AION_CLIENT_DIR, 'Objects', 'pc', 'lf', 'Mesh', 'Mesh_Meshes_000.pak');
    if (!fs.existsSync(headPak)) return;

    const wasm = new CryEngineWasmClient();
    await wasm.init();
    assert.equal(wasm.mountPak('Mesh_Meshes_000.pak', fs.readFileSync(headPak)).ok, true);
    const mesh = wasm.loadCgfFromPak('lf001_head.cgf', 1.0);
    assert.ok(mesh && mesh.vertexCount === 943);
    assert.ok(mesh.vertices48 instanceof Uint8Array, 'CGF loader must export packed vertices48');
    assert.equal(mesh.vertices48.byteLength, mesh.vertexCount * 48);

    const dv = new DataView(mesh.vertices48.buffer, mesh.vertices48.byteOffset, mesh.vertices48.byteLength);
    let maxOrthoErr = 0;
    for (let i = 0; i < mesh.vertexCount; i++) {
      const off = i * 48;
      const nx = dv.getFloat32(off + 12, true);
      const ny = dv.getFloat32(off + 16, true);
      const nz = dv.getFloat32(off + 20, true);
      const tx = dv.getInt16(off + 32, true) / 32767;
      const ty = dv.getInt16(off + 34, true) / 32767;
      const tz = dv.getInt16(off + 36, true) / 32767;
      const hw = dv.getInt16(off + 38, true);
      const tLen = Math.hypot(tx, ty, tz);
      assert.ok(Math.abs(tLen - 1.0) < 0.02, `Tangent length must be ~1.0, got ${tLen}`);
      assert.ok(Math.abs(hw) === 32767, `Handedness must be +/-32767, got ${hw}`);
      const nLen = Math.hypot(nx, ny, nz) || 1.0;
      const dotNT = Math.abs((nx * tx + ny * ty + nz * tz) / nLen);
      if (dotNT > maxOrthoErr) maxOrthoErr = dotNT;
    }
    assert.ok(maxOrthoErr < 0.03, `Tangents must be orthogonal to normals, max |N.T|=${maxOrthoErr}`);
  });

  await t.test('3. RAL native BC5/Cube/MipChain/TextureArray upload & ShaderVariantManager AION modes', () => {
    const svm = new ShaderVariantManager();
    assert.equal(svm.resolveShaderMode('AION_Bg_Water'), ShaderMode.WATER);
    assert.equal(svm.resolveShaderMode('Illum', { hasSkinTint: true }), ShaderMode.SKIN_SSS);
    assert.equal(svm.resolveShaderMode('Illum', { hasHairTint: true }), ShaderMode.HAIR_ANISO);
    assert.equal(svm.resolveShaderMode('terrain_splat', { isTerrainArray: true }), ShaderMode.TERRAIN_SPLAT);

    globalThis.GPUTextureUsage = globalThis.GPUTextureUsage || { TEXTURE_BINDING: 0x04, COPY_DST: 0x02 };
    const created = [];
    const writes = [];
    const viewOpts = [];
    const gpu = new IRenderBackend({});
    gpu.capabilities.textureCompressionBC = true;
    gpu.allocatedTextures = new Set();
    gpu.device = {
      createTexture: (desc) => {
        created.push(desc);
        return { createView: (opts) => { viewOpts.push(opts); return { v: true }; } };
      },
      queue: {
        writeTexture: (dst, data, layout, size) => writes.push({ dst, len: data.byteLength, layout, size })
      }
    };

    // Upload 16x16 BC5 texture with 3 native mips without rgbaData
    const bcAll = new Uint8Array(256 + 64 + 16);
    const bc5Tex = gpu.createRawTexture({
      width: 16,
      height: 16,
      bcFormat: 6,
      bcBytesPerRow: 64,
      bcData: bcAll.subarray(0, 256),
      bcAllData: bcAll,
      validMipCount: 3,
      faceCount: 1,
      levels: [
        { face: 0, mip: 0, width: 16, height: 16, offset: 0, byteSize: 256, bytesPerRow: 64 },
        { face: 0, mip: 1, width: 8, height: 8, offset: 256, byteSize: 64, bytesPerRow: 32 },
        { face: 0, mip: 2, width: 4, height: 4, offset: 320, byteSize: 16, bytesPerRow: 16 }
      ]
    });
    assert.equal(bc5Tex._isBc5, true);
    assert.equal(created[0].format, 'bc5-rg-unorm');
    assert.equal(created[0].mipLevelCount, 3);
    assert.equal(writes.length, 3, 'All 3 native mip levels must upload individually');

    // Upload 6-face cubemap
    const cubeAll = new Uint8Array(128 * 6 + 32 * 6);
    const cubeLevels = [];
    let off = 0;
    for (let f = 0; f < 6; f++) {
      cubeLevels.push({ face: f, mip: 0, width: 16, height: 16, offset: off, byteSize: 128, bytesPerRow: 32 });
      off += 128;
      cubeLevels.push({ face: f, mip: 1, width: 8, height: 8, offset: off, byteSize: 32, bytesPerRow: 16 });
      off += 32;
    }
    const cubeTex = gpu.createRawTexture({
      width: 16,
      height: 16,
      bcFormat: 2,
      bcBytesPerRow: 32,
      bcData: cubeAll.subarray(0, 128),
      bcAllData: cubeAll,
      validMipCount: 2,
      isCubemap: true,
      faceCount: 6,
      levels: cubeLevels
    });
    assert.equal(cubeTex._isCubemap, true);
    assert.deepEqual(created[1].size, [16, 16, 6]);
    assert.equal(viewOpts[1]?.dimension, 'cube');
    assert.equal(writes.length, 3 + 12);

    // Create 2-layer terrain Texture2DArray
    const arrTex = gpu.createTextureArray([new Uint8Array(8 * 8 * 4), new Uint8Array(8 * 8 * 4)], 8, 8);
    assert.equal(arrTex._isArray, true);
    assert.equal(arrTex._layerCount, 2);
    assert.deepEqual(created[2].size, [8, 8, 2]);
    assert.equal(viewOpts[2]?.dimension, '2d-array');

    // Verify terrain single-draw Texture2DArray batch & vertexStride=48 in WorldStreamingManager
    const drawCallsLog = [];
    const wsm = new WorldStreamingManager({
      backend: {
        createBuffer: (k, d) => ({ k, len: d.byteLength }),
        createRawTexture: (d) => ({ tex: d }),
        createTextureArray: (l, w, h) => ({ _isArray: true, _layerCount: l.length, w, h }),
        drawIndexed: (mesh, _m, _vp, light, tex) => drawCallsLog.push({ mesh, light, tex }),
        deleteBuffer() {},
        deleteTexture() {}
      },
      levelInfo: {
        mapWidth: 128,
        surfaceTypes: [
          { id: 0, detailTexture: 'a.dds', detailScaleX: 0.2, detailScaleY: 0.2, projAxis: 0 },
          { id: 1, detailTexture: 'b.dds', detailScaleX: 0.2, detailScaleY: 0.2, projAxis: 0 }
        ]
      }
    });
    wsm.terrainDetailArrayTex = { _isArray: true, _layerCount: 2 };
    wsm._terrainDetailArrayBundle = { detailArray: wsm.terrainDetailArrayTex, detailArrayScales: [0.2, 0.2] };
    wsm._initWaterPlane = () => {};
    wsm.terrainTiles.set('0,0', {
      bounds: [0, 0, -128, 128, 10, 0],
      surfaceRanges: [{ surfaceId: 0, firstIndex: 0, indexCount: 6 }, { surfaceId: 1, firstIndex: 6, indexCount: 6 }],
      gpuMesh: { vertexCount: 4, indexCount: 12, vertexStride: 48, gpuVertexBuffer: {}, gpuIndexBuffer: {} }
    });
    wsm.waterPlane = { modelMatrix: new Float32Array(16), gpuMesh: { vertexCount: 4, indexCount: 6, gpuVertexBuffer: {}, gpuIndexBuffer: {} } };
    const vp = new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
    wsm.render(wsm.backend, vp, { cameraPos: [64, 5, -64] }, null);
    assert.equal(drawCallsLog[0].light.shaderName, 'terrain_splat', 'Terrain tile must render in 1 smooth Texture2DArray pass');
    assert.equal(drawCallsLog[1].light.shaderName, 'AION_Bg_Water', 'Water plane must use AION_Bg_Water shader');
    assert.equal(drawCallsLog[1].light.unlitMode, 0.0, 'Water plane must not be unlit');
  });

  await t.test('4. ShadowCascadeHelper generates 2 texel-snapped cascade ortho matrices (0..28m, 28..160m)', () => {
    const csmA = computeCsmCascades({
      cameraPos: [100.0, 20.0, -200.0],
      focusDir: [0, 0, -1],
      sunDir: [0.45, 0.78, 0.42],
      splits: [28.0, 160.0],
      shadowResolution: 2048,
      zeroToOneDepth: true
    });
    assert.deepEqual(csmA.splits, [28.0, 160.0]);
    assert.equal(csmA.matrices.length, 2);
    for (const m of csmA.matrices) {
      assert.equal(m.length, 16);
      for (const val of m) assert.ok(Number.isFinite(val), 'Shadow matrix entries must be finite');
    }

    // Moving by sub-texel fraction (< 0.1 * texelSize) must stay snapped on identical texel grid
    const eps = csmA.texelSizes[0] * 0.05;
    const csmB = computeCsmCascades({
      cameraPos: [100.0 + eps, 20.0, -200.0 + eps],
      focusDir: [0, 0, -1],
      sunDir: [0.45, 0.78, 0.42],
      splits: [28.0, 160.0],
      shadowResolution: 2048,
      zeroToOneDepth: true
    });
    const maxDiff = Math.abs(csmA.matrices[0][12] - csmB.matrices[0][12]);
    assert.ok(maxDiff < 1e-4, `Texel-snapped cascade translation must ignore sub-texel camera shifts (diff=${maxDiff})`);
  });

  await t.test('5. AionNet SM_PLAYER_INFO parses remote appearance block for _mask.dds tinting', async () => {
    const wasm = new CryEngineWasmClient();
    await wasm.init();
    wasm.resetGameNet();

    // Construct SM_PLAYER_INFO (op=32) with equipment mask=0 + 72B PlayerAppearance
    const chunks = [];
    const pushF32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setFloat32(0, v, true); chunks.push(b); };
    const pushU32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0, true); chunks.push(b); };
    const pushU16 = (v) => { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, v, true); chunks.push(b); };

    pushF32(1200.5); pushF32(1400.25); pushF32(250.0); // x, y, z
    pushU32(888123); // objectId
    pushU32(100001); // templateId
    chunks.push(new Uint8Array(4 + 13 + 3 + 1 + 3 + 1)); // padding/const markers
    chunks.push(new Uint8Array([0, 1, 1])); // race=0, class=1, gender=1
    chunks.push(new Uint8Array(10)); // state + 9B
    chunks.push(new Uint8Array([45])); // heading
    // Name UTF-16LE "Klara\0"
    const nameStr = 'Klara\0';
    const nameBytes = new Uint8Array(nameStr.length * 2);
    for (let i = 0; i < nameStr.length; i++) nameBytes[i * 2] = nameStr.charCodeAt(i);
    chunks.push(nameBytes);
    // Title/mentor/casting (6B) + Legion (10B + empty WStr 2B) + hpPct (4B) + equipMask (4B = 0)
    chunks.push(new Uint8Array(6 + 10 + 2 + 4 + 4));
    // 72B Appearance: skinRGB, hairRGB, eyeRGB, lipRGB, face, hair, 48B sliders, voice, height
    pushU32(0xFFE8C0A8);
    pushU32(0xFF2255CC);
    pushU32(0xFF113388);
    pushU32(0xFFCC6677);
    chunks.push(new Uint8Array([3])); // face
    pushU16(7); // hair
    chunks.push(new Uint8Array(48)); // sliders
    chunks.push(new Uint8Array([2])); // voice
    pushF32(1.08); // height

    const totalLen = chunks.reduce((a, b) => a + b.length, 0);
    const payload = new Uint8Array(totalLen);
    let pos = 0;
    for (const c of chunks) { payload.set(c, pos); pos += c.length; }

    const dec = wasm.gameDecryptServerPacket(encodeGameServerPacket(32, payload));
    assert.equal(dec.ok, true, 'SM_PLAYER_INFO packet must decode');
    assert.equal(dec.event?.type, 'SM_PLAYER_INFO');
    assert.equal(dec.event?.appearance?.skinRGB, 0xFFE8C0A8);
    assert.equal(dec.event?.appearance?.hairRGB, 0xFF2255CC);
    assert.equal(dec.event?.appearance?.face, 3);
    assert.equal(dec.event?.appearance?.hair, 7);

    const { entities } = wasm.getWorldEntities();
    assert.equal(entities[0]?.appearance?.skinRGB, 0xFFE8C0A8);
    assert.equal(entities[0]?.appearance?.hairRGB, 0xFF2255CC);
    const skinRgb = CryEngineWasmClient.aionColorToRgb(entities[0].appearance.skinRGB);
    // Windows COLORREF 0xAABBGGRR: 0xFFE8C0A8 => R=0xA8, G=0xC0, B=0xE8
    assert.ok(Math.abs(skinRgb[0] - 0xA8 / 255) < 0.01 && Math.abs(skinRgb[2] - 0xE8 / 255) < 0.01);
  });
});
