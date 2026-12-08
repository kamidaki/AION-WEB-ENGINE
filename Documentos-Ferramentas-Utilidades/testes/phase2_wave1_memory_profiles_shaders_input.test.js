// tests/phase2_wave1_memory_profiles_shaders_input.test.js
// Phase 2 Wave 1: 2 GB WASM Linear Memory & Eviction, CryEngine CFG/DAT Parsers,
// /api/vfs/client-configs & /api/byoc/video, GraphicsProfileManager, ShaderVariantManager,
// RAL Resource/VRAM Counters, Global Native Cursor CSS, and Zero-Reflow Input Tests.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

import { CryEngineWasmClient } from '../../Código Fonte - Aion Web Port/frontend/js/wasm/CryEngineWasmClient.js';
import clientVfsService, {
  parseSystemCfgBuffer,
  parseSystemOptionGraphicsBuffer,
  parseAionGraOpDeckBuffer,
  parseScRenewBuffer
} from '../../Código Fonte - Aion Web Port/backend/ClientVfsService.js';
import server from '../../Código Fonte - Aion Web Port/backend/server.js';
import { GraphicsProfileManager, GRAPHICS_PRESETS } from '../../Código Fonte - Aion Web Port/frontend/js/config/GraphicsProfileManager.js';
import { ShaderVariantManager, ShaderMode } from '../../Código Fonte - Aion Web Port/frontend/js/ral/ShaderVariantManager.js';
import { IRenderBackend } from '../../Código Fonte - Aion Web Port/frontend/js/ral/RAL.js';
import { CursorManager, CursorState } from '../../Código Fonte - Aion Web Port/frontend/js/ui/CursorManager.js';
import { readCssBundle, readJsModuleTree } from './_modular_source_helper.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const ROOT_DIR = path.join(REPO_ROOT, 'Código Fonte - Aion Web Port');
const AION_CLIENT_DIR = process.env.AION_CLIENT_PATH || 'D:\\GameForge\\aionclassic';

test('Phase 2 Wave 1: 2 GB WASM Memory, Profiles, Shaders & Zero-Reflow Input', async (t) => {
  await t.test('1. WASM Engine exposes 2 GB max linear ceiling without upfront reservation and manages PAK cache budget', async () => {
    const client = new CryEngineWasmClient();
    await client.init();

    const cap = client.probeWasmMemoryCapability();
    assert.equal(cap.supported2Gb, true);
    assert.equal(cap.maxSupportedBytes, 2147483648);
    assert.equal(cap.maxSupportedMb, 2048);
    assert.equal(cap.memory64, false);

    const stats = client.getMemoryDiagnostics();
    assert.equal(stats.wasmMaxBytes, 2147483648);
    assert.ok(stats.wasmCommittedBytes >= 33554432, `Committed >= 32 MB, got ${stats.wasmCommittedBytes}`);
    assert.ok(stats.wasmCommittedBytes < 256 * 1024 * 1024, `Must NOT reserve 2 GB upfront, got ${stats.wasmCommittedBytes}`);
    assert.equal(stats.pakCacheBudgetBytes, 134217728, 'Default PAK cache budget must be 128 MB');
    assert.equal(stats.allocFailures, 0);

    // Budget adjustment & clamping (16 MB .. 512 MB)
    assert.equal(client.setPakCacheBudget(32 * 1024 * 1024), true);
    assert.equal(client.getMemoryDiagnostics().pakCacheBudgetBytes, 32 * 1024 * 1024);

    client.setPakCacheBudget(1024 * 1024); // clamps up to 16 MB
    assert.equal(client.getMemoryDiagnostics().pakCacheBudgetBytes, 16 * 1024 * 1024);

    client.setPakCacheBudget(900 * 1024 * 1024); // clamps down to 512 MB
    assert.equal(client.getMemoryDiagnostics().pakCacheBudgetBytes, 512 * 1024 * 1024);
  });

  await t.test('2. ClientVfsService parses system.cfg, SystemOptionGraphics.cfg, aiongraopdeck.dat & sc_renew.dat', () => {
    const sysLine = Buffer.from('-- [System-Configuration Ver1.0]\n', 'latin1');
    const hiddenLine = Buffer.from('r_ShaderModel = "4"\n', 'latin1');
    for (let i = 0; i < hiddenLine.length; i++) hiddenLine[i] ^= 0xff;
    const parsedCfg = parseSystemCfgBuffer(Buffer.concat([sysLine, hiddenLine]));
    assert.equal(parsedCfg.version, '1.0');
    assert.equal(parsedCfg.cvars.r_ShaderModel, '4');

    const parsedOpt = parseSystemOptionGraphicsBuffer(Buffer.from('[AION]\nUSE_MG = "1"\nWEATHER_FX = "1"\n', 'utf-8'));
    assert.equal(parsedOpt.section, 'AION');
    assert.equal(parsedOpt.options.USE_MG, '1');
    assert.equal(parsedOpt.options.WEATHER_FX, '1');

    // Synthetic aiongraopdeck.dat (1 preset of 396 bytes + 8 byte header: 4 + 24 name + 4 + 36*8 + 4 + 9*8 = 396)
    const deckBuf = Buffer.alloc(8 + 396, 0);
    deckBuf.writeUInt32LE(1, 0);
    deckBuf.writeUInt32LE(2, 4);
    const nameStr = 'Preset No. 1'; // 12 UTF-16LE chars = 24 bytes
    deckBuf.writeUInt32LE(nameStr.length, 8);
    Buffer.from(nameStr, 'utf16le').copy(deckBuf, 12);
    const c1Off = 8 + 4 + nameStr.length * 2;
    deckBuf.writeUInt32LE(36, c1Off);
    deckBuf.writeUInt32LE(101, c1Off + 4);
    deckBuf.writeInt32LE(4, c1Off + 8);
    const c2Off = c1Off + 4 + 36 * 8;
    deckBuf.writeUInt32LE(9, c2Off);
    deckBuf.writeUInt32LE(201, c2Off + 4);
    deckBuf.writeInt32LE(2, c2Off + 8);
    const parsedDeck = parseAionGraOpDeckBuffer(deckBuf);
    assert.equal(parsedDeck.version, 1);
    assert.equal(parsedDeck.activeSlot, 2);
    assert.equal(parsedDeck.presets.length, 1);
    assert.equal(parsedDeck.presets[0].name, 'Preset No. 1');
    assert.equal(parsedDeck.presets[0].primaryOptions[101], 4);
    assert.equal(parsedDeck.presets[0].extraOptions[201], 2);

    const parsedSc = parseScRenewBuffer(Buffer.from('13\n', 'utf-8'));
    assert.equal(parsedSc.shaderCacheVersion, '13');

    if (fs.existsSync(AION_CLIENT_DIR)) {
      const realCfgs = clientVfsService.getClientNativeConfigs(AION_CLIENT_DIR);
      assert.equal(realCfgs.available, true);
      assert.ok(Object.keys(realCfgs.systemCfg.cvars).length >= 40, 'Expected >= 40 CVars in real system.cfg');
      assert.ok(realCfgs.systemCfg.cvars.r_ShaderModel, 'Expected r_ShaderModel in system.cfg');
      assert.ok('USE_MG' in realCfgs.systemOptionGraphics.options, 'Expected USE_MG in SystemOptionGraphics.cfg');
      assert.equal(realCfgs.aionGraOpDeck.version, 1);
      assert.equal(realCfgs.aionGraOpDeck.presets.length, 5);
      assert.equal(realCfgs.aionGraOpDeck.presets[0].name, 'Preset No. 1');
      assert.equal(realCfgs.aionGraOpDeck.presets[4].name, 'Preset No. 5');
      assert.equal(Object.keys(realCfgs.aionGraOpDeck.presets[0].primaryOptions).length, 36);
      assert.equal(Object.keys(realCfgs.aionGraOpDeck.presets[0].extraOptions).length, 9);
      assert.equal(realCfgs.scRenew.shaderCacheVersion, '13');

      assert.equal(clientVfsService.resolveSafeVideoPath(AION_CLIENT_DIR, '../evil.bik'), null);
      assert.equal(clientVfsService.resolveSafeVideoPath(AION_CLIENT_DIR, 'bin64/version.dll'), null);
      const skillDir = path.join(AION_CLIENT_DIR, 'L10N', 'BRA', 'Data', 'CutScene', 'skill');
      if (fs.existsSync(skillDir)) {
        const biks = fs.readdirSync(skillDir).filter((f) => f.toLowerCase().endsWith('.bik'));
        if (biks.length > 0) {
          const resolved = clientVfsService.resolveSafeVideoPath(AION_CLIENT_DIR, biks[0]);
          assert.ok(resolved && resolved.ext === '.bik', `Expected resolved .bik for ${biks[0]}`);
        }
      }
    }
  });

  await t.test('3. Live HTTP /api/vfs/client-configs & /api/byoc/video routes work and block traversal', async () => {
    if (!fs.existsSync(AION_CLIENT_DIR)) return;

    const prevPath = process.env.AION_CLIENT_PATH;
    process.env.AION_CLIENT_PATH = AION_CLIENT_DIR;
    const reqHandler = server.listeners('request')[0];
    const testServer = http.createServer(reqHandler);
    await new Promise((resolve) => testServer.listen(0, '127.0.0.1', resolve));
    const port = testServer.address().port;

    try {
      const cfgRes = await fetch(`http://127.0.0.1:${port}/api/vfs/client-configs`);
      assert.equal(cfgRes.status, 200);
      const cfgJson = await cfgRes.json();
      assert.equal(cfgJson.ok, true);
      assert.equal(cfgJson.aionGraOpDeck.presets.length, 5);
      assert.equal(cfgJson.scRenew.shaderCacheVersion, '13');

      const blockedRes = await fetch(`http://127.0.0.1:${port}/api/byoc/video?path=../evil.bik`);
      assert.equal(blockedRes.status, 404);

      const skillDir = path.join(AION_CLIENT_DIR, 'L10N', 'BRA', 'Data', 'CutScene', 'skill');
      if (fs.existsSync(skillDir)) {
        const bikFiles = fs.readdirSync(skillDir)
          .filter((f) => f.toLowerCase().endsWith('.bik'))
          .map((name) => ({ name, size: fs.statSync(path.join(skillDir, name)).size }))
          .sort((a, b) => a.size - b.size);

        if (bikFiles.length > 0) {
          const smallest = bikFiles[0].name;
          const vidRes = await fetch(`http://127.0.0.1:${port}/api/byoc/video?path=${encodeURIComponent(smallest)}`);
          assert.equal(vidRes.status, 200);
          assert.equal(vidRes.headers.get('content-type'), 'video/mp4');
          const vidBuf = Buffer.from(await vidRes.arrayBuffer());
          assert.ok(vidBuf.length > 512, 'Transcoded MP4 must be non-empty');
          assert.ok(vidBuf.subarray(0, 32).toString('latin1').includes('ftyp'), 'Expected ISO Base Media MP4 ftyp header');

          const rangeRes = await fetch(`http://127.0.0.1:${port}/api/byoc/video?path=${encodeURIComponent(smallest)}`, {
            headers: { Range: 'bytes=0-63' }
          });
          assert.equal(rangeRes.status, 206);
          assert.equal((await rangeRes.arrayBuffer()).byteLength, 64);
        }
      }
    } finally {
      if (prevPath === undefined) delete process.env.AION_CLIENT_PATH;
      else process.env.AION_CLIENT_PATH = prevPath;
      await new Promise((resolve) => testServer.close(resolve));
    }
  });

  await t.test('4. GraphicsProfileManager manages presets, custom overrides, native import & persistence cleanly', async () => {
    const store = new Map();
    const mockStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v))
    };

    const mgr = new GraphicsProfileManager({ storage: mockStorage });
    mgr.loadFromNativeConfigs({
      available: true,
      activeLanguage: 'BRA',
      systemCfg: { version: '1.0', cvars: { r_ShaderModel: '4', r_WaterReflections_MaxViewDist: '384', sys_AdaptiveCharLOD: '1.0' } },
      systemOptionGraphics: { section: 'AION', options: { WEATHER_FX: '1', VERTICAL_SYNC: '0' } },
      aionGraOpDeck: { version: 1, activeSlot: 0, presets: [{ index: 0, name: 'Preset No. 1' }] },
      scRenew: { shaderCacheVersion: '13' }
    });

    assert.equal(mgr.activePreset, 'HIGH');
    mgr.selectPreset('ULTRA');
    assert.equal(mgr.webSettings.renderScale, GRAPHICS_PRESETS.ULTRA.renderScale);

    mgr.selectPreset('PRESET_2');
    assert.equal(mgr.activePreset, 'MEDIUM');

    mgr.selectPreset('PRESET_3');
    assert.equal(mgr.activePreset, 'HIGH');

    mgr.setCustomOption('renderScale', 1.15);
    assert.equal(mgr.activePreset, 'CUSTOM');
    assert.equal(mgr.webSettings.renderScale, 1.15);

    await mgr.savePersisted();

    const restored = new GraphicsProfileManager({ storage: mockStorage });
    await restored.loadPersisted();
    assert.equal(restored.activePreset, 'CUSTOM');
    assert.equal(restored.webSettings.renderScale, 1.15);

    const mockScene = {
      lighting: { fogDensity: 0.0006 },
      setGraphicsQuality(q) { this.graphicsQuality = q; },
      setRenderScale(s) { this.renderScale = s; }
    };
    const mockBackend = { shaderVariantManager: new ShaderVariantManager({ storage: mockStorage }) };
    restored.applyToScene(mockScene, mockBackend);
    assert.equal(mockScene.renderScale, 1.15);
    assert.equal(mockBackend.shaderVariantManager.qualityTier, 'HIGH');
  });

  await t.test('5. ShaderVariantManager & RAL resource counters track variants, sc_renew invalidation, and GPU bytes', () => {
    const store = new Map();
    const mockStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v))
    };
    const svm = new ShaderVariantManager({ storage: mockStorage });
    svm.syncScRenewVersion('13');
    assert.equal(svm.resolveShaderMode('Water'), ShaderMode.WATER);
    assert.equal(svm.resolveShaderMode('Vegetation'), ShaderMode.VEGETATION);
    assert.equal(svm.resolveShaderMode('TemplBeamProc'), ShaderMode.TEMPL_BEAM_PROC);
    assert.equal(svm.resolveShaderMode('Glass'), ShaderMode.GLASS);
    assert.equal(svm.resolveShaderMode('Illum'), ShaderMode.ILLUM);

    svm.getOrCreateVariant({ shaderName: 'Water', hasNormalMap: true });
    svm.getOrCreateVariant({ shaderName: 'Illum', hasSpecularMap: true });
    assert.equal(svm.getStats().activeVariants, 2);

    const invalidated = svm.syncScRenewVersion('14');
    assert.equal(invalidated, true);
    assert.equal(svm.getStats().invalidations, 1);
    assert.equal(svm.getStats().activeVariants, 0);

    globalThis.GPUTextureUsage = globalThis.GPUTextureUsage || { TEXTURE_BINDING: 0x04, COPY_DST: 0x02 };
    const dummyCanvas = { width: 1280, height: 720 };
    const gpuBackend = new IRenderBackend(dummyCanvas);
    gpuBackend.capabilities.textureCompressionBC = true;
    gpuBackend.device = {
      createTexture: (desc) => ({ ...desc, createView: () => ({ view: true }) }),
      queue: { writeTexture: () => { } }
    };

    const bufToken = { id: 'vb0' };
    gpuBackend._trackBufferAlloc(bufToken, 4096);
    const bcTex = gpuBackend.createRawTexture({
      width: 16,
      height: 16,
      bcFormat: 2,
      bcData: new Uint8Array(128)
    });
    const rgbaTex = gpuBackend.createRawTexture({
      width: 8,
      height: 8,
      rgbaData: new Uint8Array(256)
    });
    let rStats = gpuBackend.getResourceStats();
    assert.equal(rStats.geometryBytes, 4096);
    // 16x16 BC1 (128B) + 8x8 RGBA8 full 4-level mip chain (256+64+16+4 = 340B)
    assert.equal(rStats.textureBytes, 128 + 340);
    assert.equal(rgbaTex._mipLevelCount, 4);
    assert.equal(rStats.activeBuffers, 1);
    assert.equal(rStats.activeTextures, 2);
    assert.equal(rStats.loadedResources, 3);

    gpuBackend._trackBufferFree(bufToken);
    gpuBackend._trackTextureFree(bcTex);
    gpuBackend._trackTextureFree(rgbaTex);
    rStats = gpuBackend.getResourceStats();
    assert.equal(rStats.geometryBytes, 0);
    assert.equal(rStats.textureBytes, 0);
    assert.equal(rStats.activeBuffers, 0);
    assert.equal(rStats.activeTextures, 0);
    assert.equal(rStats.unloadedResources, 3);

    // WebGL2 RGBA8 path
    const glBackend = new IRenderBackend(dummyCanvas);
    glBackend.gl = {
      TEXTURE_2D: 0x0DE1,
      TEXTURE_WRAP_S: 1,
      TEXTURE_WRAP_T: 2,
      TEXTURE_MAG_FILTER: 3,
      TEXTURE_MIN_FILTER: 4,
      REPEAT: 5,
      LINEAR: 6,
      RGBA: 7,
      UNSIGNED_BYTE: 8,
      createTexture: () => ({ id: 'gltex' }),
      bindTexture: () => { },
      texParameteri: () => { },
      texImage2D: () => { }
    };
    glBackend.createRawTexture({ width: 4, height: 4, rgbaData: new Uint8Array(64) });
    assert.equal(glBackend.getResourceStats().textureBytes, 64);
  });

  await t.test('6. Native cursor CSS applies globally & AionScene caches canvas rect without per-mousemove reflows', () => {
    const css = readCssBundle(path.join(ROOT_DIR, 'frontend', 'css', 'style.css'));
    assert.ok(css.includes('--aion-active-cursor:'), 'CSS must define --aion-active-cursor');
    assert.ok(css.includes('cursor: var(--aion-active-cursor) !important;'), 'Global controls & CryUI must use --aion-active-cursor');
    assert.ok(!css.includes('/* Ensure UI controls never inherit the game cursor */'), 'Old OS cursor override comment must be replaced');

    const prevDocument = globalThis.document;
    let cssVarWritten = '';
    globalThis.document = {
      documentElement: {
        style: {
          setProperty: (k, v) => {
            if (k === '--aion-active-cursor') cssVarWritten = v;
          }
        }
      },
      querySelector: () => null
    };
    try {
      const dummyCanvas = { style: { cursor: '' } };
      const cm = new CursorManager(dummyCanvas);
      cm.setCursor(CursorState.ATTACK);
      assert.ok(cssVarWritten.includes('cursor_attack.png'), 'CursorManager must mirror active cursor onto --aion-active-cursor');
    } finally {
      globalThis.document = prevDocument;
    }

    const sceneSrc = readJsModuleTree(path.join(ROOT_DIR, 'frontend', 'js', 'scene', 'AionScene.js'));
    assert.ok(sceneSrc.includes('_getCachedCanvasRect()'), 'AionScene must cache canvas bounding rect');
    assert.ok(sceneSrc.includes('this._pendingHoverPick ='), 'mousemove must defer hover raycast to per-frame simulation');
    assert.ok(sceneSrc.includes('this.lighting.timeSec = now * 0.001;'), 'Render loop must advance shader uTime cleanly');
  });

  await t.test('7. Zero-Emoji Policy compliance across all Wave 1 modified & created source files', () => {
    const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    const filesToCheck = [
      'Código Fonte - Aion Web Port/engine/CMakeLists.txt',
      'Código Fonte - Aion Web Port/engine/src/core/WebSystemPal.h',
      'Código Fonte - Aion Web Port/engine/src/core/WebSystemPal.cpp',
      'Código Fonte - Aion Web Port/engine/src/core/WebPakVfs.cpp',
      'Código Fonte - Aion Web Port/engine/src/exports/WasmExportsCoreVfs.cpp',
      'Código Fonte - Aion Web Port/backend/ClientVfsService.js',
      'Código Fonte - Aion Web Port/backend/server.js',
      'Código Fonte - Aion Web Port/frontend/js/wasm/CryEngineWasmClient.js',
      'Código Fonte - Aion Web Port/frontend/js/config/GraphicsProfileManager.js',
      'Código Fonte - Aion Web Port/frontend/js/ral/ShaderVariantManager.js',
      'Código Fonte - Aion Web Port/frontend/js/ral/RAL.js',
      'Código Fonte - Aion Web Port/frontend/js/ral/WebGPUBackend.js',
      'Código Fonte - Aion Web Port/frontend/js/ral/WebGL2Backend.js',
      'Código Fonte - Aion Web Port/frontend/js/ui/CursorManager.js',
      'Código Fonte - Aion Web Port/frontend/js/scene/AionScene.js',
      'Código Fonte - Aion Web Port/frontend/js/app.js',
      'Código Fonte - Aion Web Port/frontend/index.html',
      'Código Fonte - Aion Web Port/frontend/css/style.css',
      'Documentos-Ferramentas-Utilidades/testes/phase2_wave1_memory_profiles_shaders_input.test.js'
    ];
    for (const rel of filesToCheck) {
      const text = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf-8');
      assert.equal(emojiRe.test(text), false, `Disallowed emoji found in ${rel}`);
    }
  });
});
