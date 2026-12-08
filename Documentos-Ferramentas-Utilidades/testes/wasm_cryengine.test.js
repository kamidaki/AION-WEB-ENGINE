// tests/wasm_cryengine.test.js
// Real WebAssembly CryEngine execution tests (CrySystem/zlib + Cry3DEngine CGF/DDS/H32),
// RAL raw/BC texture upload tests, and server WASM MIME + safe BYOC allowlist verification.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import createAionCryEngineWasm from '../../Compilação Final/frontend/wasm/aion_cryengine.js';
import { IRenderBackend } from '../../Código Fonte - Aion Web Port/frontend/js/ral/RAL.js';
import { CryEngineWasmClient } from '../../Código Fonte - Aion Web Port/frontend/js/wasm/CryEngineWasmClient.js';
import server from '../../Código Fonte - Aion Web Port/backend/server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const ROOT_DIR = path.join(REPO_ROOT, 'Código Fonte - Aion Web Port');
const FINAL_ROOT = path.join(REPO_ROOT, 'Compilação Final');
const AION_CLIENT_DIR = process.env.AION_CLIENT_PATH || 'D:\\GameForge\\aionclassic';

test('CryEngine WASM & WebGPU/WebGL2 RAL Pipeline', async (t) => {
  await t.test('1. Compiled WASM artifact exists with valid \\0asm header and JS glue', () => {
    const wasmPath = path.join(FINAL_ROOT, 'frontend', 'wasm', 'aion_cryengine.wasm');
    const jsPath = path.join(FINAL_ROOT, 'frontend', 'wasm', 'aion_cryengine.js');
    assert.ok(fs.existsSync(wasmPath), 'public/wasm/aion_cryengine.wasm must exist');
    assert.ok(fs.existsSync(jsPath), 'public/wasm/aion_cryengine.js must exist');
    const bytes = fs.readFileSync(wasmPath);
    assert.ok(bytes.length > 20000, 'WASM module size must be substantial (>20 KB)');
    assert.equal(bytes[0], 0x00);
    assert.equal(bytes[1], 0x61); // 'a'
    assert.equal(bytes[2], 0x73); // 's'
    assert.equal(bytes[3], 0x6d); // 'm'
  });

  await t.test('2. CryEngineWasmClient initializes C++ WebSystemPal and rejects malformed PAK safely', async () => {
    const client = new CryEngineWasmClient();
    await client.init();
    assert.ok(client.version.includes('AION-CryEngine-WASM'));
    assert.ok(client.getLogs().includes('AION Web CrySystem PAL initialized'));

    const badBuf = new Uint8Array([0x01, 0x02, 0x03, 0x04]).buffer;
    const badRes = client.mountPak('corrupt.pak', badBuf);
    assert.equal(badRes.ok, false);
  });

  await t.test('3. Mounts real AION Classic 5.0 PAKs in WASM and parses CGF (0x0750), DDS (BC1/DXT1), H32', async () => {
    const meshPak = path.join(AION_CLIENT_DIR, 'Objects', 'pc', 'lf', 'mesh', 'Mesh_Meshes_000.pak');
    const texPak = path.join(AION_CLIENT_DIR, 'Objects', 'pc', 'lf', 'texture', 'Texture_Textures_001.pak');
    const lvlPak = path.join(AION_CLIENT_DIR, 'Levels', 'login', 'Level.pak');
    if (!fs.existsSync(meshPak) || !fs.existsSync(texPak) || !fs.existsSync(lvlPak)) {
      return; // Skip if local read-only AION reference client is not present in CI environment
    }

    const client = new CryEngineWasmClient();
    await client.init();

    assert.equal(client.mountPak('Mesh_Meshes_000.pak', fs.readFileSync(meshPak)).ok, true);
    assert.equal(client.mountPak('Texture_Textures_001.pak', fs.readFileSync(texPak)).ok, true);
    assert.equal(client.mountPak('Level.pak', fs.readFileSync(lvlPak)).ok, true);

    const mesh = client.loadCgfFromPak('lf001_head.cgf', 1.0);
    assert.ok(mesh, 'lf001_head.cgf must parse cleanly inside WASM');
    assert.equal(mesh.cgfVersion, 0x0750);
    assert.equal(mesh.vertexCount, 943);
    assert.equal(mesh.indexCount, 3882);
    assert.ok(mesh.primaryTexture.toLowerCase().includes('lf001_head'));
    for (let i = 0; i < mesh.vertices.length; i++) {
      assert.ok(Number.isFinite(mesh.vertices[i]), 'Vertex float must be finite');
    }

    const dds = client.loadDdsFromPak('lf001_head_d24.dds');
    assert.ok(dds, 'lf001_head_d24.dds must decode inside WASM');
    assert.equal(dds.width, 512);
    assert.equal(dds.height, 256);
    assert.equal(dds.bcFormat, 2); // BC1 / DXT1
    assert.equal(dds.bcData.byteLength, 65536);
    assert.equal(dds.rgbaData.byteLength, 512 * 256 * 4);

    const terrain = client.buildTerrainH32FromPak('terrain/land_map.h32', 64, 180.0, 0.01);
    assert.ok(terrain, 'land_map.h32 must tessellate cleanly inside WASM');
    assert.equal(terrain.sourceDim, 1024);
    assert.equal(terrain.vertexCount, 64 * 64);
    assert.equal(terrain.indexCount, 63 * 63 * 6);
  });

  await t.test('4. IRenderBackend.createRawTexture supports WebGPU BC1/RGBA8 & WebGL2 S3TC/RGBA8', () => {
    globalThis.GPUTextureUsage = globalThis.GPUTextureUsage || { TEXTURE_BINDING: 0x04, COPY_DST: 0x02 };

    // 4a. Mock WebGPU with BC compression
    const writeCalls = [];
    const gpuCreated = [];
    const mockGpuBackend = new IRenderBackend({});
    mockGpuBackend.capabilities.textureCompressionBC = true;
    mockGpuBackend.allocatedTextures = new Set();
    mockGpuBackend.device = {
      createTexture: (desc) => {
        gpuCreated.push(desc);
        return { createView: () => ({ mockView: true }) };
      },
      queue: {
        writeTexture: (dst, data, layout, size) => {
          writeCalls.push({ dst, dataLen: data.byteLength, layout, size });
        }
      }
    };

    const bcData = new Uint8Array(64 * 8);
    const rgbaData = new Uint8Array(16 * 16 * 4);
    mockGpuBackend.createRawTexture({
      width: 16,
      height: 16,
      bcFormat: 2,
      bcBytesPerRow: 32,
      bcData,
      rgbaData
    });
    assert.equal(gpuCreated[0].format, 'bc1-rgba-unorm');
    assert.equal(writeCalls[0].layout.bytesPerRow, 32);

    // 4b. Mock WebGPU fallback without BC compression
    mockGpuBackend.capabilities.textureCompressionBC = false;
    mockGpuBackend.createRawTexture({
      width: 16,
      height: 16,
      bcFormat: 2,
      bcBytesPerRow: 32,
      bcData,
      rgbaData
    });
    assert.equal(gpuCreated[1].format, 'rgba8unorm');
    assert.equal(writeCalls[1].layout.bytesPerRow, 64);

    // 4c. Mock WebGL2 with S3TC compressedTexImage2D
    const compressedUploads = [];
    const mockGlBackend = new IRenderBackend({});
    mockGlBackend.extS3tc = {
      COMPRESSED_RGBA_S3TC_DXT1_EXT: 0x83F1,
      COMPRESSED_RGBA_S3TC_DXT3_EXT: 0x83F2,
      COMPRESSED_RGBA_S3TC_DXT5_EXT: 0x83F3
    };
    mockGlBackend.allocatedTextures = new Set();
    mockGlBackend.gl = {
      TEXTURE_2D: 0x0DE1,
      TEXTURE_WRAP_S: 0x2802,
      TEXTURE_WRAP_T: 0x2803,
      TEXTURE_MAG_FILTER: 0x2800,
      TEXTURE_MIN_FILTER: 0x2801,
      REPEAT: 0x2901,
      LINEAR: 0x2601,
      LINEAR_MIPMAP_LINEAR: 0x2703,
      RGBA: 0x1908,
      UNSIGNED_BYTE: 0x1401,
      createTexture: () => ({ id: 'gltex' }),
      bindTexture: () => {},
      texParameteri: () => {},
      texParameterf: () => {},
      compressedTexImage2D: (...args) => compressedUploads.push(args),
      texImage2D: () => {},
      generateMipmap: () => {}
    };
    mockGlBackend.createRawTexture({
      width: 16,
      height: 16,
      bcFormat: 2,
      bcBytesPerRow: 32,
      bcData,
      rgbaData
    });
    assert.equal(compressedUploads.length, 1);
    assert.equal(compressedUploads[0][2], 0x83F1);
  });

  await t.test('5. HTTP server serves .wasm with application/wasm and blocks invalid BYOC keys', async () => {
    const reqHandler = server.listeners('request')[0];
    const testServer = http.createServer(reqHandler);
    await new Promise((resolve) => testServer.listen(0, '127.0.0.1', resolve));
    const port = testServer.address().port;

    try {
      const wasmRes = await fetch(`http://127.0.0.1:${port}/wasm/aion_cryengine.wasm`);
      assert.equal(wasmRes.status, 200);
      assert.ok((wasmRes.headers.get('content-type') || '').includes('application/wasm'));
      const buf = new Uint8Array(await wasmRes.arrayBuffer());
      assert.equal(buf[0], 0x00);
      assert.equal(buf[1], 0x61);

      const badByoc = await fetch(`http://127.0.0.1:${port}/api/byoc/pak?key=../../etc/passwd`);
      assert.equal(badByoc.status, 404);

      const listByoc = await fetch(`http://127.0.0.1:${port}/api/byoc/paks`);
      assert.equal(listByoc.status, 200);
      const listJson = await listByoc.json();
      assert.equal(listJson.ok, true);
      assert.equal(listJson.supportsRange, true);

      // Verify HTTP 206 Partial Content Range response when BYOC PAK is available
      const byocPak = (listJson.paks || []).find((p) => p.sizeBytes > 1024);
      if (byocPak) {
        const rangeRes = await fetch(`http://127.0.0.1:${port}/api/byoc/pak?key=${encodeURIComponent(byocPak.key)}`, {
          headers: { Range: 'bytes=0-63' }
        });
        assert.equal(rangeRes.status, 206);
        const rBuf = new Uint8Array(await rangeRes.arrayBuffer());
        assert.equal(rBuf.length, 64);
      }
    } finally {
      await new Promise((resolve) => testServer.close(resolve));
    }
  });

  await t.test('6. Decodes real 0x0747 material maps & Level.pak terrain cover_low_000.dds in WASM', async () => {
    const meshPak = path.join(AION_CLIENT_DIR, 'Objects', 'pc', 'lf', 'mesh', 'Mesh_Meshes_000.pak');
    const texPak = path.join(AION_CLIENT_DIR, 'Objects', 'pc', 'lf', 'texture', 'Texture_Textures_001.pak');
    const lvlPak = path.join(AION_CLIENT_DIR, 'Levels', 'login', 'Level.pak');
    if (!fs.existsSync(meshPak) || !fs.existsSync(texPak) || !fs.existsSync(lvlPak)) {
      return;
    }

    const client = new CryEngineWasmClient();
    await client.init();
    assert.equal(client.mountPak('Level.pak', fs.readFileSync(lvlPak)).ok, true);
    assert.equal(client.mountPak('Texture_Textures_001.pak', fs.readFileSync(texPak)).ok, true);
    assert.equal(client.mountPak('Mesh_Meshes_000.pak', fs.readFileSync(meshPak)).ok, true);

    const headMesh = client.loadCgfFromPak('lf001_head.cgf', 1.0);
    assert.ok(headMesh && headMesh.material);
    assert.equal(headMesh.material.shaderName, 'AION_Ch_Face');
    assert.ok(headMesh.material.normalTex.toLowerCase().includes('_ddn.dds'));
    assert.ok(headMesh.material.specularTex.toLowerCase().includes('_sp.dds'));
    assert.ok(headMesh.material.emissiveTex.toLowerCase().includes('_illum.dds'));

    const bundle = await client.loadMaterialBundleForMesh(headMesh, 'lf001_head_d24.dds');
    assert.ok(bundle.diffuse, 'Must decode diffuse lf001_head_d24.dds');
    assert.ok(bundle.normal, 'Must decode normal lf001_head_d24_ddn.dds');
    assert.equal(bundle.emissive, null, 'AION_Ch_Face must NOT bind character *_illum.dds mask to additive emissive');
    const rawIllumMask = await client.loadDdsFromPakAsync('lf001_head_d24_illum.dds');
    assert.ok(rawIllumMask, 'WASM must still decode raw lf001_head_d24_illum.dds when requested directly');

    const coverTex = await client.loadDdsFromPakAsync('terrain/cover_low_000.dds');
    assert.ok(coverTex, 'Must decode Level.pak terrain/cover_low_000.dds');
    assert.ok(coverTex.width >= 256 && coverTex.height >= 256);
    assert.equal(coverTex.bcFormat, 2); // BC1 / DXT1
  });

  await t.test('7. Streaming Range VFS mounts 59MB/131MB PAKs via Central Directory with < 5MB I/O', async () => {
    const bigPak = path.join(AION_CLIENT_DIR, 'Objects', 'pc', 'lf', 'mesh', 'Mesh_Meshes_062.pak');
    const lfMesh = path.join(AION_CLIENT_DIR, 'Objects', 'pc', 'lf', 'mesh', 'Mesh_Meshes_000.pak');
    if (!fs.existsSync(bigPak) || !fs.existsSync(lfMesh)) {
      return;
    }

    // 7a. Central-Directory-only slice mount on 131 MB archive
    const client = new CryEngineWasmClient();
    await client.init();
    const fd = fs.openSync(bigPak, 'r');
    try {
      const total = fs.fstatSync(fd).size;
      const tailLen = Math.min(65536, total);
      const tailBuf = Buffer.alloc(tailLen);
      fs.readSync(fd, tailBuf, 0, tailLen, total - tailLen);
      const tp = client.module._malloc(tailLen);
      client.module.HEAPU8.set(tailBuf, tp);
      const cdOff = client.module._aion_pak_probe_eocd(tp, tailLen, total);
      client.module._free(tp);
      assert.ok(cdOff > 0);
      const cdSize = client.module._aion_pak_get_probe_cd_size();
      const magic = client.module._aion_pak_get_probe_magic();
      assert.ok(cdSize > 100 && cdSize < 100000);

      const cdBuf = Buffer.alloc(cdSize);
      fs.readSync(fd, cdBuf, 0, cdSize, cdOff);
      const cp = client.module._malloc(cdSize);
      client.module.HEAPU8.set(cdBuf, cp);
      const ok = client._withCStr('Mesh_Meshes_062.pak', (np) => client.module._aion_pak_mount_cd(np, cp, cdSize, magic));
      client.module._free(cp);
      assert.equal(ok, 1);

      const firstEntry = client.listEntries('.cgf')[0];
      assert.equal(firstEntry, 'AzphelApostleLF.cgf');
      let lOff = 0, cSz = 0;
      client._withCStr(firstEntry, (ep) => {
        lOff = client.module._aion_pak_get_entry_meta(ep, 1);
        cSz = client.module._aion_pak_get_entry_meta(ep, 2);
      });
      const sliceLen = Math.min(total - lOff, cSz + 512);
      const sliceBuf = Buffer.alloc(sliceLen);
      fs.readSync(fd, sliceBuf, 0, sliceLen, lOff);
      const sp = client.module._malloc(sliceLen);
      client.module.HEAPU8.set(sliceBuf, sp);
      const cachedOk = client._withCStr(firstEntry, (ep) => client.module._aion_pak_cache_entry_slice(ep, sp, sliceLen));
      client.module._free(sp);
      assert.equal(cachedOk, 1);

      const apostleMesh = client.loadCgfFromPak(firstEntry, 1.0);
      assert.ok(apostleMesh);
      assert.equal(apostleMesh.vertexCount, 22008);
      assert.equal(apostleMesh.indexCount, 104334);
      assert.ok(apostleMesh.material.normalTex.toLowerCase().includes('_ddn.dds'));
      assert.ok(apostleMesh.material.specularTex.toLowerCase().includes('_sp.dds'));
      assert.ok(apostleMesh.material.emissiveTex.toLowerCase().includes('_illum.dds'));
    } finally {
      fs.closeSync(fd);
    }

    // 7b. Live HTTP Range 206 streaming via mountPakStreamFromUrl on 59 MB Mesh_Meshes_000.pak
    const prevPath = process.env.AION_CLIENT_PATH;
    process.env.AION_CLIENT_PATH = AION_CLIENT_DIR;
    const reqHandler = server.listeners('request')[0];
    const testServer = http.createServer(reqHandler);
    await new Promise((resolve) => testServer.listen(0, '127.0.0.1', resolve));
    const port = testServer.address().port;
    try {
      const streamClient = new CryEngineWasmClient();
      const pakUrl = `http://127.0.0.1:${port}/api/byoc/pak?path=${encodeURIComponent('Objects/pc/lf/mesh/Mesh_Meshes_000.pak')}`;
      const mRes = await streamClient.mountPakStreamFromUrl('Mesh_Meshes_000.pak', pakUrl, fs.statSync(lfMesh).size);
      assert.equal(mRes.ok, true);
      assert.equal(mRes.mode, 'stream-range');

      const mesh = await streamClient.loadCgfFromPakAsync('lf001_head.cgf', 1.0);
      assert.ok(mesh);
      assert.equal(mesh.vertexCount, 943);
      assert.equal(mesh.indexCount, 3882);
      assert.ok(streamClient.bytesFetchedOverNetwork < 2_000_000, `Expected < 2MB streamed from 59MB PAK, got ${streamClient.bytesFetchedOverNetwork}`);
    } finally {
      await new Promise((resolve) => testServer.close(resolve));
      if (prevPath === undefined) delete process.env.AION_CLIENT_PATH;
      else process.env.AION_CLIENT_PATH = prevPath;
    }
  });

  await t.test('8. CryAnimation loads 105-bone lf.cgf + .caf 0x0829 + CrySkinFull deforms 5 skinned armor slots', async () => {
    const lfMeshPak = path.join(AION_CLIENT_DIR, 'Objects', 'pc', 'lf', 'mesh', 'Mesh_Meshes_000.pak');
    const lfTexPak = path.join(AION_CLIENT_DIR, 'Objects', 'pc', 'lf', 'mesh', 'Mesh_Textures_001.pak');
    const lfHeadTexPak = path.join(AION_CLIENT_DIR, 'Objects', 'pc', 'lf', 'texture', 'Texture_Textures_001.pak');
    const anim003Pak = path.join(AION_CLIENT_DIR, 'Objects', 'pc', 'lf', 'Animation', 'Animation_Animations_003.pak');
    if (!fs.existsSync(lfMeshPak) || !fs.existsSync(anim003Pak)) {
      return;
    }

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
      await client.mountPakStreamFromUrl('Mesh_Meshes_000.pak', '/api/byoc/pak?path=Objects/pc/lf/mesh/Mesh_Meshes_000.pak', fs.statSync(lfMeshPak).size, true);
      if (fs.existsSync(lfTexPak)) {
        await client.mountPakStreamFromUrl('Mesh_Textures_001.pak', '/api/byoc/pak?path=Objects/pc/lf/mesh/Mesh_Textures_001.pak', fs.statSync(lfTexPak).size, true);
      }
      if (fs.existsSync(lfHeadTexPak)) {
        await client.mountPakStreamFromUrl('Texture_Textures_001.pak', '/api/byoc/pak?path=Objects/pc/lf/texture/Texture_Textures_001.pak', fs.statSync(lfHeadTexPak).size, true);
      }
      await client.mountPakStreamFromUrl('Animation_Animations_003.pak', '/api/byoc/pak?path=Objects/pc/lf/Animation/Animation_Animations_003.pak', fs.statSync(anim003Pak).size, true);

      const anim = await client.initAnimationSystem({
        skeletonPath: 'lf.cgf',
        cafPath: 'lf_nidle_001_loop.caf',
        slots: [
          { slot: 0, path: 'lfch_a001_body.cgf', scale: 0.018, rootOffsetY: 0.0 },
          { slot: 1, path: 'lf001_head.cgf', scale: 0.018, rootOffsetY: 0.0, diffuseOverride: 'lf001_head_d24.dds' },
          { slot: 2, path: 'lfch_a001a_leg.cgf', scale: 0.018, rootOffsetY: 0.0, diffuseOverride: 'lfch_a001_leg.dds' },
          { slot: 3, path: 'lfch_a001a_hand.cgf', scale: 0.018, rootOffsetY: 0.0, diffuseOverride: 'lfch_a001_hand.dds' },
          { slot: 4, path: 'lfch_a001_foot.cgf', scale: 0.018, rootOffsetY: 0.0, diffuseOverride: 'lfch_a001_foot.dds' }
        ]
      });

      assert.ok(anim);
      assert.equal(anim.boneCount, 105);
      assert.equal(anim.boneNames[0], 'Bip01');
      assert.ok(anim.controllerCount >= 100);
      assert.ok(anim.duration >= 4.9 && anim.duration <= 5.1);
      assert.equal(anim.slots.length, 5);
      assert.equal(anim.slots[0].vertexCount, 1309);
      assert.equal(anim.slots[1].vertexCount, 943);
      assert.ok(anim.slots[0].materialBundle?.normal, 'Armor body slot must resolve _ddn normal map');

      assert.equal(client.updateAnimation(0.0), true);
      const t0 = new Float32Array(client.getSlotVerticesView(0));
      assert.equal(client.updateAnimation(2.5), true);
      const t25 = new Float32Array(client.getSlotVerticesView(0));
      let maxDelta = 0;
      for (let i = 0; i < t0.length; i += 8) {
        for (let k = 0; k < 3; k++) {
          assert.ok(Number.isFinite(t25[i + k]));
          maxDelta = Math.max(maxDelta, Math.abs(t25[i + k] - t0[i + k]));
        }
      }
      assert.ok(maxDelta > 0.01, `CrySkinFull must deform body vertices between t=0 and t=2.5s (got ${maxDelta})`);
    } finally {
      globalThis.fetch = origFetch;
      await new Promise((resolve) => testServer.close(resolve));
      if (prevPath === undefined) delete process.env.AION_CLIENT_PATH;
      else process.env.AION_CLIENT_PATH = prevPath;
    }
  });

  await t.test('9. CryPhysics registers native heightfield + entity boxes + brush.lst + accurate RayWorldIntersection', async () => {
    const levelPak = path.join(AION_CLIENT_DIR, 'Levels', 'login', 'Level.pak');
    if (!fs.existsSync(levelPak)) {
      return;
    }
    const client = new CryEngineWasmClient();
    await client.init();
    client.mountPak('Level.pak', fs.readFileSync(levelPak));

    const terrain = await client.buildTerrainH32FromPakAsync('terrain/land_map.h32', 64, 180.0, 0.008);
    assert.ok(terrain);
    const groundY = CryEngineWasmClient.sampleHeightFromTerrainMesh(terrain, 0, 0);

    const brush = await client.loadBrushScene('brush.lst', 0.08);
    assert.ok(brush);
    assert.equal(brush.geoms.length, 21);
    assert.equal(brush.instances.length, 257);

    const phys = client.registerPhysicsTerrainAndEntities([
      {
        label: 'Character: Daeva',
        preferredId: 100,
        minBounds: [-0.6, groundY, -0.6],
        maxBounds: [0.6, groundY + 2.8, 0.6]
      },
      {
        label: 'Prop: TestBox',
        preferredId: 101,
        minBounds: [8.0, groundY, -2.0],
        maxBounds: [12.0, groundY + 4.0, 2.0]
      }
    ]);
    assert.equal(phys.ok, true);
    assert.equal(phys.terrainOk, true);
    assert.equal(phys.entityCount, 3);

    const hitChar = client.raycastWorld([0, groundY + 1.4, 5.0], [0, 0, -1], 50.0);
    assert.equal(hitChar.hit, true);
    assert.equal(hitChar.entityId, 100);
    assert.equal(hitChar.isTerrain, false);

    const hitProp = client.raycastWorld([10.0, groundY + 1.5, 6.0], [0, 0, -1], 50.0);
    assert.equal(hitProp.hit, true);
    assert.equal(hitProp.entityId, 101);
    assert.equal(hitProp.isTerrain, false);

    const hitTerrain = client.raycastWorld([-20.0, groundY + 40.0, -20.0], [0, -1, 0], 100.0);
    assert.equal(hitTerrain.hit, true);
    assert.equal(hitTerrain.isTerrain, true);
  });

  await t.test('10. Dynamic Client PAK Discovery & CD-Only Boot mounts core dirs without showcase mock data', async () => {
    const levelPak = path.join(AION_CLIENT_DIR, 'Levels', 'login', 'Level.pak');
    if (!fs.existsSync(levelPak)) {
      return;
    }

    const prevPath = process.env.AION_CLIENT_PATH;
    process.env.AION_CLIENT_PATH = AION_CLIENT_DIR;
    const reqHandler = server.listeners('request')[0];
    const testServer = http.createServer(reqHandler);
    await new Promise((resolve) => testServer.listen(0, '127.0.0.1', resolve));
    const port = testServer.address().port;
    const origFetch = globalThis.fetch;
    globalThis.fetch = (u, opts) => origFetch(typeof u === 'string' && u.startsWith('/') ? `http://127.0.0.1:${port}${u}` : u, opts);
    try {
      const catRes = await fetch('/api/byoc/paks');
      const cat = await catRes.json();
      const keys = (cat.paks || []).map((p) => p.key);
      assert.ok(cat.pakCount > 50, `Dynamic discovery must find full client PAK catalog, got ${cat.pakCount}`);
      assert.ok(keys.includes('levels/login/level.pak'));
      assert.ok(keys.includes('data/ui/ui.pak'));
      assert.ok(keys.includes('data/fonts/fonts.pak'));
      assert.ok(keys.includes('data/strings/strings.pak'));
      assert.equal(keys.some((k) => k.startsWith('bin32/') || k.startsWith('bin64/')), false, 'CEF redistributable .pak files must be ignored');

      const streamClient = new CryEngineWasmClient();
      const sceneData = await streamClient.discoverAndMountClientPaks(() => {}, { language: 'bra' });
      assert.equal(sceneData.animationSystem, undefined, 'Showcase Daeva animationSystem must not be auto-spawned');
      assert.equal(sceneData.worldProps, undefined, 'Showcase hardcoded props must not be auto-spawned');
      assert.equal(sceneData.fontNameplateTex, undefined, 'Showcase Daeva [Lv.50] nameplate must not be auto-spawned');
      assert.ok(sceneData.fontSystem?.ok, 'FreeType2 font must load via dynamic discovery');
      assert.equal(sceneData.luaInit?.ok, true, 'Lua 4.1 init must pass');
      assert.ok(sceneData.xmlUiSummary?.decodedFiles >= 4, 'Must decode core ui_*.xml via WASM 0x80 decoder');
      assert.ok(sceneData.xmlUiSummary?.materialCount > 0, 'Must parse material definitions');
      assert.ok(streamClient.bytesFetchedOverNetwork < 12_000_000, `Expected < 12.0MB initial CD-only boot stream across discovered directories, got ${streamClient.bytesFetchedOverNetwork}`);
    } finally {
      globalThis.fetch = origFetch;
      await new Promise((resolve) => testServer.close(resolve));
      if (prevPath === undefined) delete process.env.AION_CLIENT_PATH;
      else process.env.AION_CLIENT_PATH = prevPath;
    }
  });

  await t.test('11. CryFont + FreeType 2 loads AIONAtreia.ttf via Range 206 and rasterizes RGBA8 glyphs', async () => {
    const fontsPak = path.join(AION_CLIENT_DIR, 'data', 'fonts', 'fonts.pak');
    if (!fs.existsSync(fontsPak)) {
      return;
    }

    const prevPath = process.env.AION_CLIENT_PATH;
    process.env.AION_CLIENT_PATH = AION_CLIENT_DIR;
    const reqHandler = server.listeners('request')[0];
    const testServer = http.createServer(reqHandler);
    await new Promise((resolve) => testServer.listen(0, '127.0.0.1', resolve));
    const port = testServer.address().port;
    try {
      const client = new CryEngineWasmClient();
      const pakUrl = `http://127.0.0.1:${port}/api/byoc/pak?path=data/fonts/fonts.pak`;
      const mRes = await client.mountPakStreamFromUrl('fonts.pak', pakUrl, fs.statSync(fontsPak).size, true);
      assert.equal(mRes.ok, true);

      const fontRes = await client.loadFontFromPakAsync('aionatreia.ttf');
      assert.equal(fontRes.ok, true);
      assert.ok(fontRes.glyphCount > 50, `Expected real glyph table, got ${fontRes.glyphCount}`);

      const tex = client.renderTextRgba('AION WEB ENGINE', 28, 0x7CEEFFFA);
      assert.ok(tex && tex.width > 40 && tex.height >= 24);
      assert.equal(tex.rgbaData.byteLength, tex.width * tex.height * 4);
      let nonBgPixels = 0;
      for (let i = 0; i < tex.rgbaData.length; i += 4) {
        if (tex.rgbaData[i] > 40 || tex.rgbaData[i + 1] > 40) nonBgPixels++;
      }
      assert.ok(nonBgPixels > 50, `Expected rasterized glyph foreground pixels, got ${nonBgPixels}`);
    } finally {
      await new Promise((resolve) => testServer.close(resolve));
      if (prevPath === undefined) delete process.env.AION_CLIENT_PATH;
      else process.env.AION_CLIENT_PATH = prevPath;
    }
  });

  await t.test('12. CryScriptSystem Lua 4.1 executes expressions, vectorlib and native C++ bindings', async () => {
    const client = new CryEngineWasmClient();
    await client.init();

    const mathRes = client.evalLua('6 * 7 + floor(3.9)');
    assert.equal(mathRes.ok, true);
    assert.equal(mathRes.output.trim(), '45');

    const cvarRes = client.evalLua('aion_cvar_set("r_phase", "fase4"); return aion_cvar_get("r_phase")');
    assert.equal(cvarRes.ok, true);
    assert.equal(cvarRes.output.trim(), 'fase4');

    const vecRes = client.evalLua('local v = vector(3, 4, 0); return format("%.1f", v.x + v.y)');
    assert.equal(vecRes.ok, true);
    assert.equal(vecRes.output.trim(), '7.0');
  });

  await t.test('13. CryInput maps DOM keyboard, mouse and gamepad events to CryEngine XKEY and ActionMap', async () => {
    const client = new CryEngineWasmClient();
    await client.init();

    client.feedKeyEvent('KeyW', true, 0);
    client.feedKeyEvent('Space', true, 0);
    client.feedKeyEvent('KeyC', true, 0);
    client.feedMouseMove(12.5, -4.0, 640, 360);
    const active = client.updateInput(true);
    assert.ok(active.moveZ < -0.5, `Expected negative forward moveZ, got ${active.moveZ}`);
    assert.ok(active.summary.includes('FWD'));
    assert.ok(active.summary.includes('JUMP'));
    assert.ok(active.summary.includes('ATK'));
    assert.ok(active.eventCount >= 4);

    client.clearInput();
    const idle = client.updateInput(true);
    assert.equal(idle.moveZ, 0);
    assert.equal(idle.summary, 'IDLE');
  });

  await t.test('14. CrySoundSystem inspects real OggS Vorbis PAK headers and queues 2D/3D/BGM commands', async () => {
    const uiSndPak = path.join(AION_CLIENT_DIR, 'Sounds', 'UI', 'UI.pak');
    const coreSndPak = path.join(AION_CLIENT_DIR, 'Sounds', 'Sounds.pak');
    if (!fs.existsSync(uiSndPak) || !fs.existsSync(coreSndPak)) {
      return;
    }

    const prevPath = process.env.AION_CLIENT_PATH;
    process.env.AION_CLIENT_PATH = AION_CLIENT_DIR;
    const reqHandler = server.listeners('request')[0];
    const testServer = http.createServer(reqHandler);
    await new Promise((resolve) => testServer.listen(0, '127.0.0.1', resolve));
    const port = testServer.address().port;
    try {
      const client = new CryEngineWasmClient();
      const uiRes = await client.mountPakStreamFromUrl('UI.pak', `http://127.0.0.1:${port}/api/byoc/pak?path=Sounds/UI/UI.pak`, fs.statSync(uiSndPak).size, true);
      const coreRes = await client.mountPakStreamFromUrl('Sounds.pak', `http://127.0.0.1:${port}/api/byoc/pak?path=Sounds/Sounds.pak`, fs.statSync(coreSndPak).size, true);
      assert.equal(uiRes.ok, true);
      assert.equal(coreRes.ok, true);

      const uiOgg = await client.inspectOggFromPakAsync('01open.ogg');
      assert.equal(uiOgg.valid, true);
      assert.ok(uiOgg.sampleRate >= 22050, `Expected valid Vorbis sampleRate, got ${uiOgg.sampleRate}`);
      assert.ok(uiOgg.channels >= 1);

      const ambOgg = await client.inspectOggFromPakAsync('ambient_chain.ogg');
      assert.equal(ambOgg.valid, true);
      assert.ok(ambOgg.sampleRate >= 22050);

      client.playSound2D('01open.ogg', 0.75, false);
      client.playSound3D('ambient_chain.ogg', [-3.2, 2.0, 2.2], 0.85, true, 2.0, 45.0);
      client.playMusic('login_bgm-light.ogg', 0.55, true);
      client.setAudioListener([0, 4, 8], [0, 0, -1], [0, 1, 0]);
      const cmds = client.pollSoundCommands();
      assert.equal(cmds.length, 4);
      assert.equal(cmds[0].type, 1);
      assert.equal(cmds[1].type, 2);
      assert.equal(cmds[2].type, 3);
      assert.equal(cmds[3].type, 6);
      assert.equal(client.pollSoundCommands().length, 0);
    } finally {
      await new Promise((resolve) => testServer.close(resolve));
      if (prevPath === undefined) delete process.env.AION_CLIENT_PATH;
      else process.env.AION_CLIENT_PATH = prevPath;
    }
  });
});
