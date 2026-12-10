// Documentos-Ferramentas-Utilidades/testes/phase27_final_parity_and_mobile.test.js
// Validates Phase 27 polish: Sanctum QuestArea invisible trigger filtering, Soul Reaper chest VFX clearance,
// WebGL 2 hardware shadow polygonOffset parity with WebGPU, and Web Mobile HUD contracts.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, '..', '..', 'Código Fonte - Aion Web Port');

import { emitEquippedItemVfxStep } from '../../Código Fonte - Aion Web Port/frontend/js/scene/EquipmentVfxHelper.js';
import { isExcludedFromMainMobileArc } from '../../Código Fonte - Aion Web Port/frontend/js/ui/mobile/MobileSkillArcController.js';
import { selectFiveMobileConsumables } from '../../Código Fonte - Aion Web Port/frontend/js/ui/mobile/MobileConsumableRail.js';
import { MOBILE_GAME_ICONS } from '../../Código Fonte - Aion Web Port/frontend/js/ui/mobile/MobileHudEditController.js';

test('Phase 27: Sanctum QuestArea invisible trigger NPCs are filtered from 3D nameplates', () => {
  const src = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/scene/subsystems/SceneRemoteEntities.js'), 'utf8');
  assert.match(src, /npc_\[a-z0-9_\]\+_\\d\+\$/i, 'Must filter internal NPC_<name>_<questId> trigger markers');
  assert.match(src, /quest\\s\*area/i, 'Must filter <QuestArea> invisible helper NPCs');
  const lines = src.split('\n').length;
  assert.ok(lines <= 1000, `SceneRemoteEntities.js exceeded 1000 lines: ${lines}`);
});

test('Phase 27: WebGL 2 shadow pass applies slope-scaled polygonOffset matching WebGPU depthBias', () => {
  const src = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/ral/WebGL2Backend.js'), 'utf8');
  assert.match(src, /gl\.enable\(gl\.POLYGON_OFFSET_FILL\)/);
  assert.match(src, /gl\.polygonOffset\(1\.2,\s*1\.0\)/);
  assert.match(src, /gl\.disable\(gl\.POLYGON_OFFSET_FILL\)/);
});

test('Phase 27: Soul Reaper chest VFX stays below face height during Customization while blade stays bright', () => {
  const bursts = [];
  const mockVfx = { spawnBurst: (o) => { bursts.push(o); return o.count || 1; } };
  const mat = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  emitEquippedItemVfxStep(mockVfx, [
    { name: 'RS_RuneBlade01a_body', modelMatrix: mat },
    { name: 'RS_RuneBlade01a', attachKind: 'weapon', attachBone: 'Rhand_bone', modelMatrix: mat }
  ], null, 2000, {});
  assert.equal(bursts.length, 2);
  assert.ok(bursts[0].position[1] <= 0.80, 'Chest VFX anchor must stay below neck/face during zoomed customization');
  assert.equal(bursts[0].count, 1);
  assert.ok(bursts[1].count >= 3, 'Weapon blade VFX must retain strong emerald particles');
});

test('Phase 27: Web Mobile HUD contracts (5 clean skill slots, 5 vertical consumables, Return icon, PAK .dds icons)', () => {
  assert.equal(isExcludedFromMainMobileArc({ type: 'skill', skillName: 'co_p_return', label: 'Retornar' }), true);
  assert.equal(isExcludedFromMainMobileArc({ type: 'item', label: 'Poção de Vida Menor' }), true);
  assert.equal(isExcludedFromMainMobileArc({ type: 'skill', skillName: 'fi_ferociousstrike_g1', label: 'Golpe Feroz I' }), false);

  const inv = [
    { objectId: 1, templateId: 162000001, count: 10, name: 'Minor Life Potion' },
    { objectId: 2, templateId: 162000002, count: 10, name: 'Minor Mana Potion' },
    { objectId: 3, templateId: 164000076, count: 5, name: 'Greater Running Scroll' },
    { objectId: 4, templateId: 164000073, count: 5, name: 'Greater Courage Scroll' },
    { objectId: 5, templateId: 160000001, count: 3, name: 'Herb Food' }
  ];
  const five = selectFiveMobileConsumables(inv, null);
  assert.equal(five.filter(Boolean).length, 5);
  assert.ok(MOBILE_GAME_ICONS.attack.length > 0);
  assert.ok(MOBILE_GAME_ICONS.jump.length > 0);
  assert.ok(MOBILE_GAME_ICONS.target.length > 0);
  assert.ok(MOBILE_GAME_ICONS.swap.length > 0);
  assert.ok(MOBILE_GAME_ICONS.returnHome.includes('cbt_returnhome1'));
});
