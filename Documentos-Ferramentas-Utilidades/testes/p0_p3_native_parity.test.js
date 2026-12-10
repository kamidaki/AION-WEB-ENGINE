// Documentos-Ferramentas-Utilidades/testes/p0_p3_native_parity.test.js
// Automated regression suite for P0-P3 Mandatory Continuity & Native Windows Parity fixes (Fase 16).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  buildClassShowcaseVisibleItems
} from '../../Código Fonte - Aion Web Port/frontend/js/app/ClassShowcasePresets.js';
import {
  AnimState,
  resolvePcCafCandidates
} from '../../Código Fonte - Aion Web Port/frontend/js/scene/AnimationController.js';
import {
  parseStaticDeferredLightsLst
} from '../../Código Fonte - Aion Web Port/frontend/js/wasm/LevelEnvironmentHelpers.js';
import {
  sceneLobbyFastSwapMethods
} from '../../Código Fonte - Aion Web Port/frontend/js/scene/subsystems/SceneLobbyFastSwap.js';
import {
  scenePhysicsMovementMethods
} from '../../Código Fonte - Aion Web Port/frontend/js/scene/subsystems/ScenePhysicsMovement.js';
import {
  LobbyStageCache
} from '../../Código Fonte - Aion Web Port/frontend/js/app/LobbyStageCache.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, '../../Código Fonte - Aion Web Port');

test('P0.1/P0.2: WASM exports bone customization + BrushSceneLoader captures col_*/nowalk_* walls + capsule wall blocker', async () => {
  const { default: createWasm } = await import(
    pathToFileURL(path.join(SRC_ROOT, 'frontend/wasm/aion_cryengine.js')).href
  );
  const mod = await createWasm();
  assert.equal(typeof mod._aion_anim_inst_set_bone_custom, 'function');
  assert.equal(typeof mod._aion_anim_inst_clear_bone_customs, 'function');

  const brushCpp = fs.readFileSync(path.join(SRC_ROOT, 'engine/src/physics/BrushSceneLoader.cpp'), 'utf8');
  assert.match(brushCpp, /col_/i);
  assert.match(brushCpp, /nowalk_/i);

  assert.equal(typeof scenePhysicsMovementMethods._isPathBlockedByWall, 'function');
  const blockedCtx = {
    wasmClient: { initialized: true, raycastWorld() { return { hit: false }; } },
    _raycastEnvSkipDynamic(_origin, _dir, _dist) {
      return { hit: true, isTerrain: false, distance: 0.35, hitNormal: [0, 0.05, 1] };
    }
  };
  assert.equal(scenePhysicsMovementMethods._isPathBlockedByWall.call(blockedCtx, 0, 10, 0, 0, -1, 0.5, -1), true);

  const openCtx = {
    wasmClient: { initialized: true, raycastWorld() { return { hit: false }; } },
    _raycastEnvSkipDynamic() {
      return { hit: false };
    }
  };
  assert.equal(scenePhysicsMovementMethods._isPathBlockedByWall.call(openCtx, 0, 10, 0, 0, -1, 0.5, -1), false);

  const poolSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/scene/streaming/StreamingResourcePool.js'), 'utf8');
  assert.match(poolSrc, /_fallbackColPos/);
  assert.match(poolSrc, /_physHasPendingInRadius/);
});

test('P0.3: Same-map teleport (.goto sanctum) resolves levelName sync and relocates without reloading world', () => {
  const bridgeSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/wasm/WasmCatalogBridge.js'), 'utf8');
  assert.match(bridgeSrc, /resolveWorldLevelNameSync\s*\(/);

  const stgSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/app/StageTransitionController.js'), 'utf8');
  assert.match(stgSrc, /onSameMapRelocate/);
  assert.match(stgSrc, /relocateWithinCurrentWorld/);
  assert.match(stgSrc, /_worldTransitionInProgress/);

  const loaderSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/scene/subsystems/SceneWasmLoader.js'), 'utf8');
  assert.match(loaderSrc, /relocateWithinCurrentWorld\s*\(/);
});

test('P1.1/P1.3/P1.4: Single loading bar aligned with loading_intro01 + atomic stage transition curtain (no timeout race)', () => {
  const lsmSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/ui/LoadingScreenManager.js'), 'utf8');
  assert.match(lsmSrc, /has-embedded-bar/);
  assert.match(lsmSrc, /beginStageTransition\s*\(/);
  assert.match(lsmSrc, /endStageTransition\s*\(/);

  const cssSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/css/modules/overlays.css'), 'utf8');
  assert.match(cssSrc, /has-embedded-bar/);

  const charSelSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/ui/screens/CharSelectController.js'), 'utf8');
  assert.match(charSelSrc, /onStageTransitionBegin/);
  assert.match(charSelSrc, /onStageTransitionReady/);
  assert.doesNotMatch(charSelSrc, /Promise\.race\(\[.*setTimeout\(resolve,\s*500\)/);

  const wizardSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/ui/screens/CharCreateWizardController.js'), 'utf8');
  assert.match(wizardSrc, /onStageTransitionBegin/);
  assert.match(wizardSrc, /onStageTransitionReady/);
});

test('P1.2: Server Select scale calibrated with legible 15-16px names/charcounts and 20px icons', () => {
  const srvCss = fs.readFileSync(path.join(SRC_ROOT, 'frontend/css/modules/cry-lobby-ui.css'), 'utf8');
  assert.match(srvCss, /\.cry-ui-server-card-name[\s\S]{0,220}font-size:\s*16px/);
  assert.match(srvCss, /\.cry-ui-server-charcount[\s\S]{0,220}font-size:\s*15px/);
  assert.match(srvCss, /\.cry-ui-server-dot[\s\S]{0,220}width:\s*20px/);
});

test('P1.6/P1.7: Class Select presets (Soul Reaper helm, Cleric no-shield), 0,0,0 jet-black dye, .cal Asmo poses & obsidian floor', () => {
  // Soul Reaper includes spiked crown helm (125300045)
  const srItems = buildClassShowcaseVisibleItems(0, 1, 25);
  assert.ok(srItems.some((it) => it.slot === 4 && it.itemId === 125300045));

  // Cleric matches AAion0015: mace ONLY, NO shield in slot 2!
  const clericF = buildClassShowcaseVisibleItems(0, 1, 10);
  assert.ok(clericF.some((it) => it.slot === 1 && it.itemId === 100100005));
  assert.equal(clericF.some((it) => it.slot === 2), false);

  // Templar still carries Sword + Shield
  const templarM = buildClassShowcaseVisibleItems(0, 0, 2);
  assert.ok(templarM.some((it) => it.slot === 1 && it.itemId === 100000034));
  assert.ok(templarM.some((it) => it.slot === 2 && it.itemId === 115001380));

  // Official dm.cal / df.cal cross-race back-to-back CAF resolution
  const dmBrawlerCands = resolvePcCafCandidates('dm', AnimState.CLASS_SHOWCASE, 16);
  assert.equal(dmBrawlerCands[0], 'objects/pc/lm/animation/lm_nidle_battlemaster_create_001_loop.caf');
  const dfSoulReaperCands = resolvePcCafCandidates('df', AnimState.CLASS_SHOWCASE, 25);
  assert.equal(dfSoulReaperCands[0], 'objects/pc/lf/animation/lf_nidle_runeblade_create_001_loop.caf');
  const lfBardCands = resolvePcCafCandidates('lf', AnimState.CLASS_SHOWCASE, 20);
  assert.equal(lfBardCands[0], 'objects/pc/df/animation/df_nidle_bard_create_001_loop.caf');

  // '0,0,0' in client_items.xml means explicit jet-black dye, NOT null!
  const loaderSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/wasm/WasmCharacterEntityLoader.js'), 'utf8');
  assert.match(loaderSrc, /if\s*\(r === 0 && g === 0 && b === 0\)\s*\{\s*return \[4 \/ 255\.0, 4 \/ 255\.0, 8 \/ 255\.0\];/);

  // Reddish platform MRT mask suppressed & obsidian mirror water floor injected
  const decSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/wasm/WasmAssetDecoders.js'), 'utf8');
  assert.match(decSrc, /loginpaltform_illum/i);
  const lvlSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/wasm/WasmLevelSceneLoader.js'), 'utf8');
  assert.match(lvlSrc, /login_water/);

  // LobbyStageCache race key unified ('race')
  const cache = new LobbyStageCache();
  cache.setStageScene('race', 'Race_New', { ok: true });
  assert.deepEqual(cache.getStageScene('race', 'Race_New'), { ok: true });
});

test('P1.8/P1.9: Instant surgical hair/face slot swap & live 49-slider skeletal deformation', () => {
  assert.equal(typeof sceneLobbyFastSwapMethods.swapLobbyDynamicActors, 'function');
  assert.equal(typeof sceneLobbyFastSwapMethods.attachLobbyPartnerProps, 'function');
  assert.equal(typeof sceneLobbyFastSwapMethods.swapLocalCharacterSlotGpu, 'function');
  assert.equal(typeof sceneLobbyFastSwapMethods.applyCharacterBoneCustomSliders, 'function');

  const applied = [];
  const mockCtx = {
    wasmLocalAnimHandle: 7,
    wasmClient: {
      initialized: true,
      clearAnimBoneCustoms() {},
      setAnimBoneCustom(_h, name, skin, hier, off) {
        applied.push({ name, skin, hier, off });
      },
      updateAnimation() {},
      getInstanceBonePalette() { return new Float32Array(16); }
    },
    wasmSceneItems: []
  };
  const ok = sceneLobbyFastSwapMethods.applyCharacterBoneCustomSliders.call(mockCtx, {
    headSize: 100,
    waist: 80
  });
  assert.equal(ok, true);
  assert.ok(applied.length >= 5);
  assert.ok(applied.some((e) => e.name === 'Bip01 Head' && e.skin[0] > 1.0));
  assert.ok(applied.some((e) => e.name === 'Bip01 Spine' && e.skin[1] > 1.0));
});

test('P2: staticdeferredlights.lst decodes v1 (128B), v2 (216B), v3 (220B) + no forced 0.65/0.75 emissive floor', () => {
  // Build authentic CryEngine AION header (16B) + v1 (128B), v2 (216B) & v3 (220B) records
  const makeLst = (ver, stride, radOff, intOff) => {
    const buf = new ArrayBuffer(16 + stride);
    const u8 = new Uint8Array(buf);
    u8[0] = 0x41; u8[1] = 0x49; u8[2] = 0x4F; u8[3] = 0x4E; // "AION"
    const dv = new DataView(buf);
    dv.setUint32(4, 1, true);   // v1
    dv.setUint32(8, ver, true); // v2
    dv.setUint32(12, 1, true);  // count
    const base = 16;
    dv.setFloat32(base + 0x44, 100.0, true); // Cry X
    dv.setFloat32(base + 0x48, 200.0, true); // Cry Y
    dv.setFloat32(base + 0x4C, 50.0, true);  // Cry Z
    dv.setFloat32(base + 0x50, 0.2, true);   // R
    dv.setFloat32(base + 0x54, 0.5, true);   // G
    dv.setFloat32(base + 0x58, 1.0, true);   // B
    dv.setFloat32(base + radOff, 18.0, true); // radius
    dv.setFloat32(base + intOff, 1.5, true);  // intensity
    return u8;
  };

  const v1Lights = parseStaticDeferredLightsLst(makeLst(1, 128, 0x60, 0x64));
  assert.equal(v1Lights.length, 1);
  assert.equal(v1Lights[0].pos[0], 100);
  assert.equal(v1Lights[0].pos[1], 50);
  assert.equal(v1Lights[0].pos[2], -200);
  assert.ok(v1Lights[0].color[2] > v1Lights[0].color[0]);

  const v2Lights = parseStaticDeferredLightsLst(makeLst(2, 216, 0x60, 0x64));
  assert.equal(v2Lights.length, 1);
  assert.equal(v2Lights[0].radius, 18);

  const v3Lights = parseStaticDeferredLightsLst(makeLst(3, 220, 0x64, 0x68));
  assert.equal(v3Lights.length, 1);
  assert.equal(v3Lights[0].radius, 18);

  const wgsl = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/ral/shaders/WebGPUShaders.js'), 'utf8');
  const glsl = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/ral/shaders/WebGL2Shaders.js'), 'utf8');
  assert.doesNotMatch(wgsl, /max\s*\(\s*eStr\s*,\s*0\.65\s*\)/);
  assert.doesNotMatch(glsl, /max\s*\(\s*eStr\s*,\s*0\.65\s*\)/);
  assert.match(wgsl, /clamp\s*\(\s*tinted\s*\*\s*maskTint/);
  assert.match(glsl, /clamp\s*\(\s*texColor\.rgb\s*\*\s*maskTint/);
});
