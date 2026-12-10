import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, '../../Código Fonte - Aion Web Port');
const toUrl = (rel) => 'file://' + path.join(SRC_ROOT, rel).replace(/\\/g, '/');

test('Phase 24: SceneLocomotionFeel handles shortest-arc yaw, smooth zoom, auto-follow camera, server speed & footsteps', async () => {
  const {
    smoothApproachAngleRad,
    stepSmoothCameraZoom,
    stepAutoFollowCamera,
    computeEffectiveMoveSpeed,
    resolveFootstepSurface,
    stepFootstepAudio
  } = await import(toUrl('frontend/js/scene/subsystems/SceneLocomotionFeel.js'));

  // Shortest-arc wrap across +/-PI
  const turned = smoothApproachAngleRad(3.05, -3.05, 10.0, 0.01);
  assert.ok(turned > 3.05, `Expected positive wrap toward -3.05 via +PI, got ${turned}`);

  // Smooth zoom damping toward _targetDistance
  const cam = { distance: 10.0, _targetDistance: 6.0 };
  stepSmoothCameraZoom(cam, 0.05);
  assert.ok(cam.distance < 10.0 && cam.distance > 6.0, `Expected damped zoom, got ${cam.distance}`);

  // Auto-follow camera swings azimuth behind charRotY unless LMB free-looking
  const followScene = { azimuth: 90, charRotY: 0, activeButtons: new Set() };
  stepAutoFollowCamera(followScene, 0.1, true, true);
  assert.equal(followScene.azimuth, 90, 'LMB free-look suppresses auto-follow');
  stepAutoFollowCamera(followScene, 0.1, true, false);
  assert.ok(followScene.azimuth > 90 && followScene.azimuth <= 180, `Expected follow toward 180, got ${followScene.azimuth}`);

  // Effective speed honors serverMoveSpeed, walkMode (0.42x), backpedal (0.62x)
  assert.equal(computeEffectiveMoveSpeed({ serverMoveSpeed: 7.8, moveSpeed: 6.0 }, {}), 7.8);
  assert.ok(Math.abs(computeEffectiveMoveSpeed({ serverMoveSpeed: 6.0 }, { walkMode: true }) - 2.52) < 1e-6);
  assert.ok(Math.abs(computeEffectiveMoveSpeed({ serverMoveSpeed: 6.0 }, { backpedal: true }) - 3.72) < 1e-6);

  // Surface-aware footstep audio
  assert.equal(resolveFootstepSurface({ currentLevelName: 'lc1' }), 'stone_marble');
  assert.equal(resolveFootstepSurface({ currentLevelName: 'lf1' }), 'grass');
  assert.equal(resolveFootstepSurface({ currentLevelName: 'lf1', isSwimming: true }), 'under_water');
  const played = [];
  const stepScene = { currentLevelName: 'lc1', soundBridge: { playFootstep: (s, v) => played.push({ s, v }) } };
  stepFootstepAudio(stepScene, 0.35, { moving: true, horizSpeed: 6.0, walkMode: false, flyMode: 0, isAirborne: false });
  assert.equal(played.length, 1);
  assert.equal(played[0].s, 'stone_marble');
});

test('Phase 24: Continuous Auto-Attack loop, smart entity interaction & non-duplicate mouse/flight controls', async () => {
  const { inWorldHotkeyMethods } = await import(toUrl('frontend/js/ui/hud/InWorldHotkeyController.js'));
  const sent = [];
  let pendingIntent = null;
  const ctx = {
    ...inWorldHotkeyMethods,
    _quickbars: [[{ type: 'attack' }], [], []],
    _initQuickbarsState() {},
    _resolveQuickbarBankIndex: (b) => b,
    protocol: {
      selectedChar: { objectId: 1, classId: 1 },
      playerStats: { attackSpeed: 1000, attackRange: 2.5 },
      selectedTarget: { objectId: 500, isNpc: true, isHostile: true, creatureType: 8, hpPercent: 100, x: 2, y: 0 },
      sendTargetSelect: (id) => sent.push(['target', id]),
      sendAttack: (id) => sent.push(['attack', id]),
      sendShowDialog: (id) => sent.push(['dialog', id]),
      sendStartLoot: (id, act) => sent.push(['loot', id, act])
    },
    scene: {
      charPos: [0, 0, 0],
      localPlayerObjectId: 1,
      _useLivingPhysics: true,
      _remoteSnapshotState: new Map([
        [500, { wx: 2, wy: 0, wz: 0, hpPct: 100 }],
        [600, { wx: 12, wy: 0, wz: 0, hpPct: 100 }],
        [700, { wx: 9, wy: 0, wz: 0, hpPct: 0 }]
      ]),
      faceWorldPoint() {},
      _syncImmediateMoveToServer() {},
      setPendingCombatIntent: (intent) => { pendingIntent = intent; },
      clearPendingCombatIntent: () => { pendingIntent = null; }
    }
  };

  // Pressing attack slot starts continuous auto-attack & ticks again after attackSpeed
  assert.equal(ctx.triggerQuickbarSlot(0, 0), true);
  assert.equal(ctx._autoAttackTargetId, 500);
  assert.equal(sent.filter((s) => s[0] === 'attack').length, 1);
  ctx._tickAutoAttack(ctx._autoAttackNextAtMs + 50);
  assert.equal(sent.filter((s) => s[0] === 'attack').length, 2, 'Auto-attack fires continuously after attackSpeed');

  // Dead target automatically stops auto-attack
  ctx.protocol.selectedTarget.hpPercent = 0;
  ctx._tickAutoAttack(ctx._autoAttackNextAtMs + 1500);
  assert.equal(ctx._autoAttackTargetId, 0, 'Auto-attack stops cleanly when target dies');

  // Right-click / dblclick on distant friendly NPC approaches before opening dialog
  pendingIntent = null;
  ctx.interactWithWorldEntity({ entity: { objectId: 600, isNpc: true, isHostile: false, creatureType: 38, hpPercent: 100 } });
  assert.equal(pendingIntent?.kind, 'talk');
  assert.equal(pendingIntent?.targetId, 600);
  pendingIntent.execute(true);
  assert.ok(sent.some((s) => s[0] === 'dialog' && s[1] === 600));

  // Right-click / dblclick on distant dead mob approaches before looting
  pendingIntent = null;
  ctx.interactWithWorldEntity({ entity: { objectId: 700, isNpc: true, isHostile: true, creatureType: 8, hpPercent: 0 } });
  assert.equal(pendingIntent?.kind, 'loot');
  assert.equal(pendingIntent?.targetId, 700);
  pendingIntent.execute(true);
  assert.ok(sent.some((s) => s[0] === 'loot' && s[1] === 700));

  // Verify duplicate mouse-orbit & PageUp/PageDown conflicts are removed from SceneInputController
  const inputSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/scene/subsystems/SceneInputController.js'), 'utf8');
  assert.doesNotMatch(inputSrc, /e\.code === 'PageUp' \|\| e\.code === 'PageDown'/);
  assert.doesNotMatch(inputSrc, /pickWasmWorldAtClientXY\(e\.clientX, e\.clientY\)/);
  const physSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/scene/subsystems/ScenePhysicsMovement.js'), 'utf8');
  assert.match(physSrc, /this\.autoRun/);
  assert.match(physSrc, /KeyQ/);
  assert.match(physSrc, /KeyE/);
  assert.match(physSrc, /stepFootstepAudio/);
});
