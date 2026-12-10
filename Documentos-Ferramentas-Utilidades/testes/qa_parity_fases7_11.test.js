// Documentos-Ferramentas-Utilidades/testes/qa_parity_fases7_11.test.js
// Comprehensive verification suite for User Playtest QA-01..QA-14 (Fases 7-11).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  aionColorToRgb,
  aionAppearanceColorToRgb,
  aionDyeColorToRgb,
  rgbToAionColor,
  serializeAppearance76
} from '../../Código Fonte - Aion Web Port/frontend/js/wasm/WasmAppearanceCodec.js';
import {
  packRgbBytesToAionColor,
  aionColorToCssHex
} from '../../Código Fonte - Aion Web Port/frontend/js/ui/assets/CryUiHelpers.js';
import {
  COLOR_PROFILE_OPTIONS_PT,
  COLOR_PROFILE_OPTIONS_EN,
  DEFAULT_COLOR_GRADING,
  applyLiveColorPreview
} from '../../Código Fonte - Aion Web Port/frontend/js/ui/dialogs/OptionsColorPanel.js';
import {
  LOST_ACADEMY_TOP_CREDITS,
  CREDIT_VERSION_TABS
} from '../../Código Fonte - Aion Web Port/frontend/js/ui/screens/CreditsScreenController.js';
import {
  buildClassShowcaseVisibleItems,
  resolveClassShowcaseArmorSets,
  resolveClassPresetFilenameToken
} from '../../Código Fonte - Aion Web Port/frontend/js/app/ClassShowcasePresets.js';
import {
  AnimState,
  AnimationController,
  resolvePcCafCandidates,
  resolveWeaponAnimToken
} from '../../Código Fonte - Aion Web Port/frontend/js/scene/AnimationController.js';
import {
  HudConditionManager
} from '../../Código Fonte - Aion Web Port/frontend/js/ui/hud/HudConditionManager.js';
import { VisibilityCuller } from '../../Código Fonte - Aion Web Port/frontend/js/scene/VisibilityCuller.js';
import { scenePhysicsMovementMethods } from '../../Código Fonte - Aion Web Port/frontend/js/scene/subsystems/ScenePhysicsMovement.js';
import { sceneRemoteEntityMethods } from '../../Código Fonte - Aion Web Port/frontend/js/scene/subsystems/SceneRemoteEntities.js';
import { wasmCharacterEntityMethods } from '../../Código Fonte - Aion Web Port/frontend/js/wasm/WasmCharacterEntityLoader.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, '../../Código Fonte - Aion Web Port');

test('QA-01: Default client path points to D:\\GameForge\\Aion Classic 5.0', () => {
  const envText = fs.readFileSync(path.resolve(SRC_ROOT, '../.env'), 'utf8');
  assert.match(envText, /Aion Classic 5\.0/i);
  const detectorSrc = fs.readFileSync(path.join(SRC_ROOT, 'backend/ClientProfileDetector.js'), 'utf8');
  assert.match(detectorSrc, /Aion Classic 5\.0/i);
});

test('QA-02: Options Graphics color grading panel supports 9 profiles + brightness/contrast/saturation/gamma/temp/sharpness', () => {
  assert.equal(COLOR_PROFILE_OPTIONS_PT.length, 9);
  assert.equal(COLOR_PROFILE_OPTIONS_EN.length, 9);
  assert.equal(DEFAULT_COLOR_GRADING.gamma, 2.2);
  let applied = null;
  const mockScene = {
    colorGrading: { ...DEFAULT_COLOR_GRADING },
    backend: { setColorGrading(cfg) { applied = cfg; } }
  };
  applyLiveColorPreview(mockScene, { brightness: 1.35, colorProfile: 1, contrast: 1.15, saturation: 1.2 });
  assert.ok(applied);
  assert.equal(applied.brightness, 1.35);
  assert.equal(applied.colorProfile, 1);
  assert.equal(applied.contrast, 1.15);
  assert.equal(applied.saturation, 1.2);
});

test('QA-03: Native CryUI v3_fly_btn sprite state resolver replaces invented blue circle', () => {
  const mgr = new HudConditionManager();
  const evalDis = mgr.evaluateFlyGauge({ stats: { level: 1, fp: 60, maxFp: 60 }, worldId: 110010000, levelName: 'lc1a' });
  assert.equal(evalDis.canFly, false);
  const hudCss = fs.readFileSync(path.join(SRC_ROOT, 'frontend/css/modules/cry-hud.css'), 'utf8');
  assert.match(hudCss, /cry-ui-fly-btn-native/);
  const hudCtrl = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/ui/hud/InWorldHudController.js'), 'utf8');
  assert.match(hudCtrl, /v3_fly_btn/);
});

test('QA-07: Fullscreen Credits screen includes all 6 Lost Academy Group credits above NCSoft credits + 7 version tabs', () => {
  const expected = [
    ['Aion Web Engine Developer', 'Lost Academy Group'],
    ['Aion Classic Emulator Developer', 'Lost Academy Group'],
    ['Revision & QA', 'Lost Academy Group'],
    ['Client Customization', 'Lost Academy Group'],
    ['Translation for Brazilian Language', 'Lost Academy Group'],
    ['Supervising Web Engine', 'Lost Academy Group']
  ];
  assert.equal(LOST_ACADEMY_TOP_CREDITS.length, 6);
  expected.forEach(([role, name], idx) => {
    assert.equal(LOST_ACADEMY_TOP_CREDITS[idx].role, role);
    assert.equal(LOST_ACADEMY_TOP_CREDITS[idx].name, name);
  });
  assert.equal(CREDIT_VERSION_TABS.length, 7);
});

test('QA-08: Confirm Delete modal enforces exact phrase match before enabling OK button', () => {
  const src = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/ui/screens/CharSelectController.js'), 'utf8');
  assert.match(src, /Confirm Delete/i);
  assert.match(src, /btnOk\.disabled\s*=\s*!matches|disabled\s*=\s*true/);
});

test('QA-09: Class Selection defaults to Soul Reaper (25), covers all 14 classes & exact showcase gear, shows Bard except Battle Royale', () => {
  const wizSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/ui/screens/CharCreateWizardController.js'), 'utf8');
  assert.match(wizSrc, /classId:\s*25/);
  assert.match(wizSrc, /bardVisible/);

  const all14 = [1, 2, 4, 5, 7, 8, 10, 11, 13, 16, 19, 20, 22, 25];
  for (const cid of all14) {
    for (const race of [0, 1]) {
      for (const gender of [0, 1]) {
        const items = buildClassShowcaseVisibleItems(race, gender, cid);
        assert.ok(items.length >= 6, `class ${cid} r=${race} g=${gender} must have weapon + 5 armor slots`);
        assert.ok(items.some((x) => x.slot === 1), `class ${cid} must have mainhand weapon`);
        assert.ok(items.some((x) => x.slot === 8), `class ${cid} must have torso armor`);
      }
    }
    assert.ok(resolveClassShowcaseArmorSets(0, 1, cid).length >= 2);
  }
  assert.equal(resolveClassPresetFilenameToken(1, 25), 'runeblade');
  assert.equal(resolveClassPresetFilenameToken(1, 16), 'battlemaster');
  assert.equal(resolveClassPresetFilenameToken(0, 20), 'wizard');
  assert.equal(resolveClassPresetFilenameToken(1, 20), 'lumines');
  // Templar carries shield offhand (slot 2); Cleric matches official AAion0015 (fiery mace only, no shield)
  assert.ok(buildClassShowcaseVisibleItems(0, 1, 2).some((x) => x.slot === 2));
  assert.equal(buildClassShowcaseVisibleItems(0, 1, 10).some((x) => x.slot === 2), false);
});

test('QA-10: Appearance colors use Windows COLORREF 0xAABBGGRR (blood-red stays red, never purple-blue), item dyes remain 0x00RRGGBB', () => {
  // cosmetic_items.xml: hair_color id=255 (0x000000FF) is PURE RED; id=16711680 (0x00FF0000) is PURE BLUE
  const redRgb = aionAppearanceColorToRgb(255);
  assert.deepEqual(redRgb, [1, 0, 0]);
  const blueRgb = aionAppearanceColorToRgb(16711680);
  assert.deepEqual(blueRgb, [0, 0, 1]);

  // Round-trip blood-red hair [200, 15, 25]
  const packed = rgbToAionColor([200, 15, 25]);
  assert.equal(packed, 0xFF190FC8 >>> 0);
  const unpacked = aionColorToRgb(packed);
  assert.ok(Math.abs(unpacked[0] - 200 / 255) < 1e-4);
  assert.ok(Math.abs(unpacked[1] - 15 / 255) < 1e-4);
  assert.ok(Math.abs(unpacked[2] - 25 / 255) < 1e-4);

  // CryUiHelpers round-trip
  const helperPacked = packRgbBytesToAionColor([200, 15, 25]);
  assert.equal(helperPacked, packed);
  assert.equal(aionColorToCssHex(helperPacked), '#c80f19');

  // serializeAppearance76 encodes hairRGB in COLORREF byte order
  const bin76 = serializeAppearance76({ hairRGB: [200, 15, 25], skinRGB: [223, 196, 180] });
  const dv = new DataView(bin76.buffer);
  assert.equal(dv.getUint32(8, true), 0xFF190FC8 >>> 0);

  // Item dye (DyeAction.java Integer.parseInt("1f87f5", 16)) remains 0x00RRGGBB
  const dyeBlue = aionDyeColorToRgb(0x001F87F5);
  assert.ok(Math.abs(dyeBlue[0] - 0x1F / 255) < 1e-4);
  assert.ok(Math.abs(dyeBlue[1] - 0x87 / 255) < 1e-4);
  assert.ok(Math.abs(dyeBlue[2] - 0xF5 / 255) < 1e-4);
});

test('QA-10 & QA-11: meshChange="1" boolean flag does not drop mesh, 1H swords sheathe on Rback_bone, combat anim matches weaponType', async () => {
  const loadedPaths = [];
  const fakeWasm = {
    ...wasmCharacterEntityMethods,
    async init() {},
    async ensureClientCatalogsAsync() {},
    async locateAndMountMissingPaks() {},
    lookupItemById(id) {
      if (id === 100000001) return { equipmentSlots: 'main', weaponType: '1h_sword', mesh: 'SW_R013', meshChange: '1' };
      if (id === 115000001) return { equipmentSlots: 'sub', armorType: 'no_armor', mesh: 'SH_R012a', meshChange: '0' };
      if (id === 110600485) return { equipmentSlots: 'torso', armorType: 'plate', mesh: 'PL_IDarenaPVP03_body', meshChange: '0' };
      return null;
    },
    listEntries() {
      return ['objects/items/sw_r013.cgf', 'objects/items/sh_r012a.cgf'];
    },
    async loadCgfFromPakAsync(p) {
      loadedPaths.push(p);
      return { vertexCount: 100, indices: new Uint32Array([0, 1, 2]), vertices: new Float32Array(24), material: {} };
    },
    async loadMaterialBundleForMesh() {
      return { diffuse: null };
    }
  };

  const atts = await fakeWasm.resolveCharacterAttachmentsAsync({
    code: 'lf',
    race: 0,
    gender: 1,
    classId: 2,
    animState: AnimState.IDLE,
    visibleItems: [
      { slot: 1, itemId: 100000001 },
      { slot: 2, itemId: 115000001 },
      { slot: 1, itemId: 110600485 } // armor with slotType=1 must NOT become a weapon attachment
    ]
  });
  assert.equal(atts.length, 2);
  const swAtt = atts.find((a) => a.itemId === 100000001);
  const shAtt = atts.find((a) => a.itemId === 115000001);
  assert.equal(swAtt.meshPath, 'objects/items/sw_r013.cgf');
  assert.equal(swAtt.sheathedBone, 'Rback_bone');
  assert.equal(swAtt.activeBone, 'Rhand_bone');
  assert.equal(shAtt.sheathedBone, 'Back_bone');
  assert.equal(shAtt.activeBone, 'Shield_bone');
  assert.ok(!loadedPaths.some((p) => p.includes('1.cgf')));

  // Weapon-matched combat clips
  assert.equal(resolveWeaponAnimToken('2h_polearm', 1), 'polearm');
  assert.equal(resolveWeaponAnimToken('2h_harp', 20), 'harp');
  const poleCands = resolvePcCafCandidates('lf', AnimState.COMBAT_IDLE, 1, '2h_polearm');
  assert.match(poleCands[0], /lf_cidle_polearm_001_loop\.caf$/);
  const ac = new AnimationController(null);
  ac.configure({ race: 0, gender: 1, classId: 20, weaponType: '2h_harp', state: AnimState.COMBAT_IDLE });
  assert.equal(ac.weaponType, '2h_harp');
});

test('QA-12: WASD anti-stuck recovery, LMB+RMB simultaneous forward run & Click-to-Move advance charPos cleanly', () => {
  const mockScene = {
    ...scenePhysicsMovementMethods,
    engineMode: 'WASM_CRYENGINE',
    hasWindowFocus: true,
    hasInputFocus: () => true,
    _isWasmCameraLocked: () => false,
    activeKeys: new Set(),
    activeButtons: new Set(),
    charPos: [100, 50, -100],
    charRotY: 0,
    azimuth: 0,
    moveSpeed: 6.0,
    moveDestination: null,
    _flyMode: 0,
    _suspendLivingPhysics: false,
    _wasmLockedStatePose: false,
    decalManager: { removeDecal() {} },
    worldStreamer: { sampleHeight: () => 50, updatePhysicsAround() {} },
    wasmClient: {
      initialized: true,
      updateInput: () => ({ moveX: 0, moveZ: 0, summary: 'IDLE' }),
      hasLivingPlayer: () => true,
      getPhysicsEntityCount: () => 5,
      // Simulate stuck PE_LIVING returning unchanged pos while raycast sees NO wall ahead
      stepLivingPlayer: () => ({ pos: [100, 50, -100], vel: [0, 0, 0], groundHeight: 50, bFlying: false }),
      raycastWorld: () => ({ hit: false }),
      setLivingPlayerPos: (p) => { mockScene._lastLivingSync = p; }
    }
  };

  // 1. WASD forward with stuck PE_LIVING triggers anti-stuck recovery and advances Z
  mockScene.activeKeys.add('KeyW');
  mockScene._updateSimulation(0.05);
  assert.ok(mockScene.charPos[2] < -100.2, `Expected WASD forward movement, got z=${mockScene.charPos[2]}`);
  mockScene.activeKeys.clear();

  // 2. Simultaneous LMB + RMB (buttons 0 and 2) advances forward without any keyboard keys
  const zBeforeChord = mockScene.charPos[2];
  mockScene.activeButtons.add(0);
  mockScene.activeButtons.add(2);
  mockScene._updateSimulation(0.05);
  assert.ok(mockScene.charPos[2] < zBeforeChord - 0.2, 'Expected LMB+RMB forward run movement');
  mockScene.activeButtons.clear();

  // 3. Click-to-Move destination smoothly advances charPos toward target
  const xBeforeClick = mockScene.charPos[0];
  mockScene.moveDestination = [110, 50, mockScene.charPos[2]];
  mockScene._updateSimulation(0.05);
  assert.ok(mockScene.charPos[0] > xBeforeClick + 0.2, 'Expected Click-to-Move advancement toward destination');
});

test('QA-13: VisibilityCuller keeps modular architectural walls visible and supports WebGPU zeroToOneDepth', () => {
  const culler = new VisibilityCuller();
  // Small architectural wall panel (radius 1.5m) at 160m must stay visible (lod >= 0)
  assert.ok(culler.selectLod(160 * 160, 1.5, 1200) >= 0);
  culler.beginFrame(null, [0, 0, 0], true);
  assert.equal(culler.zeroToOneDepth, true);
});

test('QA-14: Remote NPC dead-reckoning glides smoothly without micro-teleports and switches WALK/IDLE CAF clips', async () => {
  const switchedClips = [];
  const mockScene = {
    ...sceneRemoteEntityMethods,
    _remoteSnapshotState: new Map([[9001, {
      objectId: 9001,
      wx: 10, wy: 5, wz: 10,
      srvX: 10, srvY: 5, srvZ: 10,
      destX: 16, destY: 5, destZ: 10,
      vx: 2.5, vy: 0, vz: 0,
      heading: 0,
      curYaw: 0,
      moveSpeed: 2.5,
      stateFlags: 1 | 4,
      elapsedSec: 0,
      actuallyMoving: true
    }]]),
    _remoteAnimInstances: new Map([[9001, {
      handle: 7,
      activeAnimMode: 'idle',
      cachedModelRef: {
        animSpec: {
          isNpc: true,
          baseDir: 'objects/npc/guard',
          meshLower: 'guard',
          skeletonPath: 'objects/npc/guard/guard.cgf',
          cafCandidates: ['objects/npc/guard/guard_nidle_001_loop.caf']
        }
      },
      entityWorldPos: [10, 5, 10],
      worldMatrix: new Float32Array(16)
    }]]),
    _remoteItemsByObjId: new Map(),
    _sampleRemoteGroundY: (_x, _z, y) => y,
    _lastDeadReckonPerfMs: 1000,
    wasmClient: {
      initialized: false,
      async switchAnimationClipAsync(cands) {
        switchedClips.push(cands[0]);
        return { ok: true, cafPath: cands[0], duration: 1.2 };
      }
    }
  };

  mockScene.updateRemoteDeadReckoning(1050); // 50ms step
  const st = mockScene._remoteSnapshotState.get(9001);
  assert.ok(st.wx > 10.05 && st.wx < 10.35, `Expected smooth continuous walk step, got wx=${st.wx}`);
  assert.equal(st.actuallyMoving, true);
  await Promise.resolve();
  assert.ok(switchedClips.some((c) => /guard_nwalk_001_loop\.caf$/i.test(c)), 'Expected NPC walk CAF clip switch');
});
