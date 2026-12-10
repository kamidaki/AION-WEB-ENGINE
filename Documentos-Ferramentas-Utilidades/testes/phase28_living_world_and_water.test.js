// Documentos-Ferramentas-Utilidades/testes/phase28_living_world_and_water.test.js
// Phase 28 verification:
// 1. Remote monster/NPC .cal clip table + *_noweapon_001 + leafDir combat/locomotion resolution + nidle_001<->nidle_002 variety.
// 2. Permanent world BasicEntity .cga prop extraction & CryEngine transform math (filtering seasonal EventType balloons).
// 3. Water entry/exit splash VFX + audio, swim surface ripples, and underwater camera submersion fog/ambient tint.
// 4. Strict <= 1,000-line modularity budget on every touched module.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..', '..');
const srcDir = path.join(rootDir, 'Código Fonte - Aion Web Port');

const importSrc = (rel) => import(pathToFileURL(path.join(srcDir, rel)).href);

test('Phase 28A: RemoteCombatAnimHelper resolves calClips, noweapon variants, leafDir stems & idle variants', async () => {
  const {
    resolveRemoteActionCafCandidates,
    resolveRemoteLocomotionCafCandidates,
    pickRemoteIdleVariantCandidate
  } = await importSrc('frontend/js/scene/subsystems/RemoteCombatAnimHelper.js');

  const griffonSpec = {
    isNpc: true,
    baseDir: 'objects/monster/griffon',
    meshLower: 'griffon_pet',
    cafPath: 'objects/monster/griffon/griffon_nidle_001_loop.caf',
    calClips: {
      nidle_001: 'objects/monster/griffon/griffon_nidle_001_loop.caf',
      nidle_002: 'objects/monster/griffon/griffon_nidle_002_loop.caf',
      nwalk_001: 'objects/monster/griffon/griffon_nwalk_001_loop.caf',
      cattack_noweapon_001: 'objects/monster/griffon/griffon_cattack_noweapon_001.caf',
      cdamage_noweapon_001: 'objects/monster/griffon/griffon_cdamage_noweapon_001.caf',
      cdie_noweapon_001: 'objects/monster/griffon/griffon_cdie_noweapon_001.caf'
    }
  };

  const atk = resolveRemoteActionCafCandidates(griffonSpec, 'attack');
  assert.equal(atk[0], 'objects/monster/griffon/griffon_cattack_noweapon_001.caf');
  assert.ok(atk.includes('objects/monster/griffon/griffon_attack_001.caf'));

  const dmg = resolveRemoteActionCafCandidates(griffonSpec, 'hit');
  assert.equal(dmg[0], 'objects/monster/griffon/griffon_cdamage_noweapon_001.caf');

  const die = resolveRemoteActionCafCandidates(griffonSpec, 'die');
  assert.equal(die[0], 'objects/monster/griffon/griffon_cdie_noweapon_001.caf');

  const walk = resolveRemoteLocomotionCafCandidates(griffonSpec, 'walk');
  assert.equal(walk[0], 'objects/monster/griffon/griffon_nwalk_001_loop.caf');
  assert.ok(walk.includes('objects/monster/griffon/griffon_cwalk_noweapon_001_loop.caf'));

  // Staggered idle variant alternation between nidle_001 and nidle_002
  const rAnim = { handle: 7 };
  assert.equal(pickRemoteIdleVariantCandidate(griffonSpec, rAnim, 1001, 1000), null);
  const firstSwitch = pickRemoteIdleVariantCandidate(griffonSpec, rAnim, 1001, 20000);
  assert.equal(firstSwitch, 'objects/monster/griffon/griffon_nidle_002_loop.caf');
  const secondSwitch = pickRemoteIdleVariantCandidate(griffonSpec, rAnim, 1001, 45000);
  assert.equal(secondSwitch, 'objects/monster/griffon/griffon_nidle_001_loop.caf');
});

test('Phase 28B: LevelEnvironmentHelpers extracts permanent world .cga props & builds exact CryEngine transforms', async () => {
  const {
    buildCryEntityWorldMatrix,
    parseAnimatedBasicEntitiesFromMissionXml
  } = await importSrc('frontend/js/wasm/LevelEnvironmentHelpers.js');

  const sampleXml = `
    <Mission>
      <Entity EntityClass="BasicEntity" Name="Windmill1" Pos="246.7,1193.2,113.7" Angles="0,0,90" Scale="2,2,2">
        <Properties object_Model="Objects\\npc\\level_object\\windmill_gear\\windmill_gear_ani_01a.cga" />
      </Entity>
      <Entity EntityClass="BasicEntity" Name="EventBalloon" EventType="Anniversary" Pos="250,1200,120" Angles="0,0,0">
        <Properties object_Model="Objects\\event_object\\adbaloon_01a.cga" />
      </Entity>
      <Entity EntityClass="BasicEntity" Name="HiddenMarker" HiddenInGame="1" Pos="250,1200,120">
        <Properties object_Model="Objects\\test\\hidden.cga" />
      </Entity>
    </Mission>
  `;
  const parsed = parseAnimatedBasicEntitiesFromMissionXml(sampleXml, [250, 115, -1200], 300, 24);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].name, 'Windmill1');
  assert.equal(parsed[0].modelPath, 'objects/npc/level_object/windmill_gear/windmill_gear_ani_01a.cga');
  assert.deepEqual(parsed[0].pos, [246.7, 113.7, -1193.2]);

  // Verify Angles=(0,0,90) rotates +X=(1,0,0) to (0,0,-1) with Scale=2 => (0,0,-2) and positive determinant
  const mat = buildCryEntityWorldMatrix([10, 20, -30], [0, 0, 90], [2, 2, 2]);
  assert.equal(mat.length, 16);
  assert.ok(Math.abs(mat[0]) < 1e-5 && Math.abs(mat[1]) < 1e-5 && Math.abs(mat[2] - (-2)) < 1e-5);
  assert.ok(Math.abs(mat[12] - 10) < 1e-5 && Math.abs(mat[13] - 20) < 1e-5 && Math.abs(mat[14] - (-30)) < 1e-5);
  const det =
    mat[0] * (mat[5] * mat[10] - mat[6] * mat[9])
    - mat[4] * (mat[1] * mat[10] - mat[2] * mat[9])
    + mat[8] * (mat[1] * mat[6] - mat[2] * mat[5]);
  assert.ok(det > 7.9 && det < 8.1, `Expected right-handed scaled det ~8, got ${det}`);
});

test('Phase 28C: Water entry splash VFX/audio, swim ripples, and underwater camera tint', async () => {
  const { updateSwimmingAndBreath } = await importSrc('frontend/js/scene/subsystems/SceneLocomotionFeel.js');
  const bursts = [];
  const splashes = [];
  const hudPatches = [];
  const scene = {
    _flyMode: 0,
    charPos: [100, 50.0, -200],
    isSwimming: false,
    breathRatio: 1.0,
    isDrowning: false,
    vfxSystem: { spawnBurst: (cfg) => bursts.push(cfg) },
    soundBridge: { playWaterSplash: (vol, isStroke) => splashes.push({ vol, isStroke }) },
    cryUi: { hudStore: { patch: (p) => hudPatches.push(p) } },
    stopGlide: () => {}
  };

  // Dry ground
  assert.equal(updateSwimmingAndBreath(scene, 0.016, null, false), false);
  assert.equal(bursts.length, 0);

  // Enter deep water (waterY = 51.2 -> subDepth = 1.2m >= 0.95m)
  assert.equal(updateSwimmingAndBreath(scene, 0.016, 51.2, true), true);
  assert.equal(bursts.length, 1);
  assert.equal(bursts[0].count, 14);
  assert.equal(splashes.length, 1);
  assert.equal(splashes[0].isStroke, false);

  // Sustained swim movement generates ripples & stroke sound
  for (let i = 0; i < 6; i++) {
    updateSwimmingAndBreath(scene, 0.2, 51.2, true);
  }
  assert.ok(bursts.length >= 3, 'Expected periodic swim surface ripples');
  assert.ok(splashes.some((s) => s.isStroke === true), 'Expected swim stroke water audio');

  // Verify SceneWasmRenderer underwater camera submersion guard & shared CGA deduplication exist
  const rendererSrc = fs.readFileSync(path.join(srcDir, 'frontend/js/scene/subsystems/SceneWasmRenderer.js'), 'utf8');
  assert.ok(rendererSrc.includes('_isCameraUnderwater'));
  assert.ok(rendererSrc.includes('steppedCgaHandles'));
});

test('Phase 28D: All touched files respect strict <= 1,000-line modularity budget', () => {
  const files = [
    'frontend/js/scene/subsystems/RemoteCombatAnimHelper.js',
    'frontend/js/scene/subsystems/SceneRemoteEntities.js',
    'frontend/js/wasm/LevelEnvironmentHelpers.js',
    'frontend/js/wasm/WasmLevelSceneLoader.js',
    'frontend/js/scene/subsystems/SceneLocomotionFeel.js',
    'frontend/js/scene/subsystems/ScenePhysicsMovement.js',
    'frontend/js/scene/subsystems/SceneWasmRenderer.js',
    'frontend/js/audio/WebAudioSoundBridge.js'
  ];
  for (const rel of files) {
    const lines = fs.readFileSync(path.join(srcDir, rel), 'utf8').split('\n').length;
    assert.ok(lines <= 1000, `${rel} exceeded 1,000 lines (${lines})`);
  }
});
