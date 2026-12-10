// Documentos-Ferramentas-Utilidades/testes/phase26_shadows_animations_and_vfx.test.js
// Validates Phase 26 fixes: skinned NPC shadows & cascade retention, AION_Plants_Leaf foliage sway,
// NpcAnimationResolver leaf-dir .cal fallback, Obelisk bindpoint beam alignment, elemental blade VFX,
// and Level-Up golden pillar + PAK fanfare wiring.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, '..', '..', 'Código Fonte - Aion Web Port');

import { ShaderVariantManager, ShaderMode } from '../../Código Fonte - Aion Web Port/frontend/js/ral/ShaderVariantManager.js';
import { resolveNpcIdleAnimationAsync } from '../../Código Fonte - Aion Web Port/frontend/js/wasm/NpcAnimationResolver.js';
import { VfxParticleSystem } from '../../Código Fonte - Aion Web Port/frontend/js/scene/VfxParticleSystem.js';
import {
  classifyEquipmentVfxProfile,
  emitEquippedItemVfxStep,
  spawnLevelUpPillar
} from '../../Código Fonte - Aion Web Port/frontend/js/scene/EquipmentVfxHelper.js';

test('Phase 26: AION_Plants_Leaf & cloth/banners resolve to VEGETATION wind sway while bark stays solid', () => {
  const svm = new ShaderVariantManager();
  assert.equal(svm.resolveShaderMode('AION_Plants_Leaf'), ShaderMode.VEGETATION);
  assert.equal(svm.resolveShaderMode('AION_BG_Cloth'), ShaderMode.VEGETATION);
  assert.equal(svm.resolveShaderMode('AION_BG_Flag'), ShaderMode.VEGETATION);
  assert.equal(svm.resolveShaderMode('AION_Plants_Bark'), ShaderMode.ILLUM);
  assert.equal(svm.resolveShaderMode('AION_BG_Base'), ShaderMode.ILLUM);
});

test('Phase 26: NpcAnimationResolver falls back to leaf-directory .cal for variant NPCs', async () => {
  const calBytes = new TextEncoder().encode('nidle_001 = Monster\\Griffon\\Griffon_nidle_001_loop.caf\n');
  const mockWasm = {
    locateAndMountMissingPaks: async () => {},
    readEntryBytesAsync: async (p) => (p === 'objects/monster/griffon/griffon.cal' ? calBytes : null),
    listEntries: (ext) => (ext === '.caf' ? ['objects/monster/griffon/griffon_nidle_001_loop.caf'] : [])
  };
  const res = await resolveNpcIdleAnimationAsync(
    mockWasm,
    'objects/monster/griffon/griffon_custom_variant.cgf',
    'griffon_custom_variant.cgf'
  );
  assert.equal(res.calCand, 'objects/monster/griffon/griffon.cal');
  assert.equal(res.cafPath, 'objects/monster/griffon/griffon_nidle_001_loop.caf');
  assert.equal(res.calClips.nidle_001, 'objects/monster/griffon/griffon_nidle_001_loop.caf');
});

test('Phase 26: Obelisk bindpoint VFX aligns core transcendent beam to base and prevents oversized wall slabs', () => {
  const vfx = new VfxParticleSystem({});
  vfx._prtResolvedEffects.set('sys_bindpoint.bindpoint.point', [
    { name: 'sys_bindpoint.bindpoint.sparkle2', texPath: 'effects/sys/item_star_blue.dds', sizeMin: 1, sizeMax: 2, spreadRadius: 2.2, lifeMin: 1.5, lifeMax: 1.8, alpha: 1, color: [1, 0.96, 0.86] },
    { name: 'sys_bindpoint.bindpoint.beam', texPath: 'effects/sys/rays2.dds', sizeMin: 0.05, sizeMax: 0.1, spreadRadius: 2.0, lifeMin: 0.9, lifeMax: 2.0, alpha: 0.39, color: [0.05, 0.09, 0.87] },
    { name: 'sys_bindpoint.bindpoint.lights', texPath: 'effects/sys/heal_lights10.dds', sizeMin: 0.2, sizeMax: 0.2, spreadRadius: 1.75, lifeMin: 1.5, lifeMax: 2.0, alpha: 0.53, color: [1, 0.96, 0.86] }
  ]);
  vfx._prtResolvedEffects.set('sys_bindpoint.bindpoint.point_l', [
    { name: 'sys_bindpoint.bindpoint.cast0', texPath: 'effects/sys/type02upbeamw.dds', sizeMin: 1.8, sizeMax: 5.0, spreadRadius: 0.0, lifeMin: 2.4, lifeMax: 2.4, alpha: 0.27, color: [0.58, 0.97, 0.99] },
    { name: 'sys_bindpoint.bindpoint.point_l1', texPath: 'effects/sys/heal_lights12.dds', sizeMin: 0.5, sizeMax: 10.0, spreadRadius: 0.0, lifeMin: 1.8, lifeMax: 2.8, alpha: 0.47, color: [1, 1, 1] },
    { name: 'sys_bindpoint.bindpoint.beam1', texPath: 'effects/sys/rays2.dds', sizeMin: 0.1, sizeMax: 0.2, spreadRadius: 2.0, lifeMin: 0.9, lifeMax: 2.0, alpha: 0.39, color: [0.05, 0.09, 0.87] }
  ]);

  vfx.emitters = [{ name: 'bindpoint_point1', pos: [100, 120, -200], scale: 1.0, effectName: 'sys_bindpoint.bindpoint.point' }];
  vfx._rebuildParticles();
  // Regular bindpoint must have ZERO oversized 7m beam walls
  assert.equal(vfx.particles.filter((p) => p.heightY >= 6.0).length, 0);
  const thinRays = vfx.particles.filter((p) => p.isVerticalBeam);
  assert.ok(thinRays.length >= 3, 'Expected thin rising light rays on bindpoint.point');
  assert.ok(thinRays.every((p) => p.size <= 0.25 && p.heightY <= 3.2));

  vfx.emitters = [{ name: 'bindpoint_point4', pos: [806, 118.7, -1242], scale: 1.0, effectName: 'sys_bindpoint.bindpoint.Point_L' }];
  vfx._rebuildParticles();
  const coreBeams = vfx.particles.filter((p) => p.isVerticalBeam && p.size >= 1.0);
  assert.equal(coreBeams.length, 3, 'Expected cast0 (x2) + Point_L1 (x1) core transcendent beams');
  assert.ok(coreBeams.every((p) => p.originX === 806 && p.originZ === -1242), 'Core beam must stay centered on pedestal');
  assert.ok(coreBeams.every((p) => p.heightY >= 2.5 && p.heightY <= 4.5), 'Core beam height must be grounded and proportionate');
});

test('Phase 26: Equipment blade-axis VFX and Level-Up golden pillar spawn valid bursts', () => {
  assert.equal(classifyEquipmentVfxProfile('RS_RuneBlade01a')?.color[1], 1.0);
  assert.equal(classifyEquipmentVfxProfile('IDarenaPVP03_body')?.bucket, 'gold');
  assert.equal(classifyEquipmentVfxProfile('plain_sword', '', 10)?.bucket, 'gold');

  const bursts = [];
  const mockVfx = {
    particles: [],
    spawnBurst(opts) { bursts.push(opts); return opts.count || 1; }
  };
  const weaponMat = new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    10, 2, -5, 1
  ]);
  const state = {};
  emitEquippedItemVfxStep(mockVfx, [
    { name: 'RS_RuneBlade01a', attachKind: 'weapon', attachBone: 'Rhand_bone', modelMatrix: weaponMat }
  ], null, 1000, state);
  assert.equal(bursts.length, 1);
  assert.ok(bursts[0].position[1] > 2.05, 'Weapon VFX should emit along blade axis above hilt');

  const lvlCount = spawnLevelUpPillar(mockVfx, [10, 2, -5]);
  assert.ok(lvlCount >= 50);
  assert.equal(mockVfx.particles.length, 1);
  assert.equal(mockVfx.particles[0].styleSpec.texPath, 'effects/share/levelup_lights.dds');
  assert.equal(mockVfx.particles[0].isVerticalBeam, true);
});

test('Phase 26: Shadow cascade retention, remote NPC shadow range, and tight bias parity in WebGPU/WebGL2', () => {
  const swr = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/scene/subsystems/SceneWasmRenderer.js'), 'utf8');
  assert.doesNotMatch(swr, /rAnim\.lod\.lodTier\s*>\s*0/, 'Remote NPC shadow pass must use lod.castShadow up to 35m rather than stopping at lodTier 0 (15m)');
  const wgpuBe = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/ral/WebGPUBackend.js'), 'utf8');
  assert.doesNotMatch(wgpuBe, /this\._shadowCascadeMat\[1\]\s*=\s*null;/, 'Far cascade matrix must persist across throttled shadow frames');
  const wgpuSh = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/ral/shaders/WebGPUShaders.js'), 'utf8');
  const wgl2Sh = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/ral/shaders/WebGL2Shaders.js'), 'utf8');
  assert.match(wgpuSh, /select\(0\.065,\s*0\.022,\s*cascadeIdx == 0\)/);
  assert.match(wgl2Sh, /cIdx == 0 \? 0\.022 : 0\.065/);
});
