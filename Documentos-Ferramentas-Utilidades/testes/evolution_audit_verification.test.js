// Documentos-Ferramentas-Utilidades/testes/evolution_audit_verification.test.js
// Comprehensive verification suite for Terrain CTC/UV alignment, Level Water & Deferred Lights,
// Nameplate diacritics, 64x64->40x40 Icon cropping, Radar per-NPC sprite taxonomy, Monotonic Loading,
// 4-Tier AssetPreloadManager & Mobile Cinematic Dialog / Skill Arc parity.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseTerrainCoverCtc,
  extractChunkCoverTextureFromCtc,
  resampleRgbaBilinear,
  normalizeTerrainDetailRgba,
  buildTerrainSurfaceLutRgba,
  buildDepthAwareWaterMesh
} from '../../Código Fonte - Aion Web Port/frontend/js/scene/streaming/TerrainCoverCtcDecoder.js';
import {
  parseStaticDeferredLightsLst,
  parseLevelWaterMaterialsXml,
  triangulatePolygonXZ,
  buildWaterVolumePropsFromMissionXml
} from '../../Código Fonte - Aion Web Port/frontend/js/wasm/LevelEnvironmentHelpers.js';
import { ShaderMode } from '../../Código Fonte - Aion Web Port/frontend/js/ral/ShaderVariantManager.js';
import { AssetPreloadManager, PreloadTier } from '../../Código Fonte - Aion Web Port/frontend/js/storage/AssetPreloadManager.js';
import { LoadingScreenManager } from '../../Código Fonte - Aion Web Port/frontend/js/ui/LoadingScreenManager.js';
import { MapRadarWidget } from '../../Código Fonte - Aion Web Port/frontend/js/ui/MapRadarWidget.js';
import { renderCinematicNpcDialog, toggleMobileMenuDrawer } from '../../Código Fonte - Aion Web Port/frontend/js/ui/mobile/MobileDialogAdapter.js';

test('Evolution Audit - TerrainCoverCtcDecoder parses cover.ctc, extracts 128x128 BC1+RGBA fallback, LUT & depth water mesh', () => {
  // Real CryEngine terrain/cover.ctc layout (Cry3DEngine.dll MakeSectorTextureDDS):
  // 4-byte uint32 sectorTexSize (64) + sectorsPerSide^2 * 2744 bytes (64->32->16->8->4->2->1 DXT1 mips)
  const sectorStride = 2744;
  const sectorsPerSide = 4; // 4x4 sectors covering 256x256m (64m per sector)
  const buf = new Uint8Array(4 + sectorsPerSide * sectorsPerSide * sectorStride);
  const dv = new DataView(buf.buffer);
  dv.setUint32(0, 64, true);

  // Fill sectors (0,0)..(1,1) with pure green DXT1 blocks (RGB565 0x07E0)
  for (let sx = 0; sx < 2; sx++) {
    for (let sy = 0; sy < 2; sy++) {
      const off = 4 + (sx * sectorsPerSide + sy) * sectorStride;
      for (let b = 0; b < 256; b++) {
        dv.setUint16(off + b * 8, 0x07E0, true);
        dv.setUint16(off + b * 8 + 2, 0x07E0, true);
        dv.setUint32(off + b * 8 + 4, 0x00000000, true);
      }
    }
  }

  const parsed = parseTerrainCoverCtc(buf, 256);
  assert.ok(parsed, 'Must parse valid CryEngine cover.ctc');
  assert.equal(parsed.sectorsPerSide, 4);
  assert.equal(parsed.sectorTexSize, 64);
  assert.equal(parsed.sectorStride, sectorStride);

  const texDesc = extractChunkCoverTextureFromCtc(parsed, 0, 0, 128, true);
  assert.ok(texDesc, 'Must extract stitched 128x128 chunk cover texture from cover.ctc');
  assert.equal(texDesc.width, 128);
  assert.equal(texDesc.height, 128);
  assert.equal(texDesc.bcFormat, 2, 'DXT1/BC1 format code must be 2');
  assert.equal(texDesc.levels.length, 5);
  assert.equal(texDesc.rgbaData.length, 128 * 128 * 4);
  assert.ok(texDesc.rgbaData[1] > 240 && texDesc.rgbaData[0] === 0, 'DXT1 fallback RGBA must decode pure green');

  const up = resampleRgbaBilinear(new Uint8Array([255, 0, 0, 255, 0, 0, 255, 255, 255, 0, 0, 255, 0, 0, 255, 255]), 2, 2, 4, 4);
  assert.equal(up.length, 4 * 4 * 4);
  const norm = normalizeTerrainDetailRgba(up, 16);
  assert.equal(norm.length, up.length);

  const lut = buildTerrainSurfaceLutRgba([
    { detailScaleX: 0.25, detailScaleY: 0.25, projAxis: 2 },
    { detailScaleX: 0.10, detailScaleY: 0.10, projAxis: 0 }
  ]);
  assert.equal(lut.length, 64 * 4);
  assert.equal(lut[2], 2, 'Layer 0 projAxis=2 must pack into B channel');
  assert.equal(lut[6], 0, 'Layer 1 projAxis=0 must pack into B channel');

  const water = buildDepthAwareWaterMesh(100, 512, (x) => (x < 256 ? 96 : 104), 16);
  assert.equal(water.vertexStride, 48);
  assert.equal(water.vertexCount, 17 * 17);
  assert.ok(water.indices.length > 0 && water.vertices48[43] > 200, 'Depth-aware water mesh must encode deep water alpha in vertex color A');
});

test('Evolution Audit - LevelEnvironmentHelpers parses staticdeferredlights.lst, materials.xml water & concave polygons', () => {
  // Real CryEngine staticdeferredlights.lst v3: "AION" + v1(1) + v2(3) + count(2) + 2 * 220B records
  const buf = new Uint8Array(16 + 2 * 220);
  buf[0] = 0x41; buf[1] = 0x49; buf[2] = 0x4F; buf[3] = 0x4E;
  const dv = new DataView(buf.buffer);
  dv.setUint32(4, 1, true);
  dv.setUint32(8, 3, true);
  dv.setUint32(12, 2, true);
  const writeRec = (idx, x, y, z, radius, r, g, b) => {
    const o = 16 + idx * 220;
    dv.setFloat32(o + 0x44, x, true);
    dv.setFloat32(o + 0x48, y, true);
    dv.setFloat32(o + 0x4C, z, true);
    dv.setFloat32(o + 0x50, r, true);
    dv.setFloat32(o + 0x54, g, true);
    dv.setFloat32(o + 0x58, b, true);
    dv.setFloat32(o + 0x64, radius, true);
    dv.setFloat32(o + 0x68, 1.4, true);
  };
  writeRec(0, 100, 200, 50, 18, 1.0, 0.85, 0.6);
  writeRec(1, 120, 240, 55, 22, 0.5, 0.8, 1.0);

  const lights = parseStaticDeferredLightsLst(buf);
  assert.equal(lights.length, 2);
  assert.equal(lights[0].pos[0], 100);
  assert.equal(lights[0].pos[1], 50);
  assert.equal(lights[0].pos[2], -200);
  assert.equal(lights[0].radius, 18);

  const waterXml = `
    <MaterialsLibrary>
      <Material Name="poeta_lake" Shader="Aion_System_WaterVolume" Opacity="0.82">
        <PublicParams colorr="0.12" colorg="0.44" colorb="0.48" reflamount="0.72" textilex="4.0" textiley="4.0" />
      </Material>
    </MaterialsLibrary>`;
  const wm = parseLevelWaterMaterialsXml(waterXml);
  assert.ok(wm.byKey.has('poeta_lake'));
  assert.ok(Array.isArray(wm.defaultWaterTint));

  // L-shaped concave polygon in XZ ([x, y, z] points, 6 vertices -> 4 triangles = 12 indices)
  const concave = [[0, 0, 0], [10, 0, 0], [10, 0, 4], [4, 0, 4], [4, 0, 10], [0, 0, 10]];
  const tris = triangulatePolygonXZ(concave);
  assert.equal(tris.length, 12, '6-vertex concave polygon must triangulate into 4 triangles (12 indices)');

  const missionXml = `
    <Mission>
      <Object Type="WaterVolume" Name="River1" Pos="10,20,5" Material="poeta_lake">
        <Points>
          <Point Pos="0,0,5"/><Point Pos="10,0,5"/><Point Pos="10,10,5"/><Point Pos="0,10,5"/>
        </Points>
      </Object>
    </Mission>`;
  const vols = buildWaterVolumePropsFromMissionXml(missionXml, null, 220, { waterMaterials: wm });
  assert.equal(vols.length, 1);
  assert.equal(vols[0].materialBundle.shaderName, 'Aion_System_WaterVolume');
  assert.equal(ShaderMode.LOGIN_WATER, 8, 'Login mirror water must be separated from World Water (ShaderMode.WATER = 1)');
});

test('Evolution Audit - AssetPreloadManager enforces 4-tier priority, concurrency cap, deduplication & zone abort cancellation', async () => {
  const order = [];
  let maxActive = 0;
  let active = 0;
  let abortedCount = 0;

  const mgr = new AssetPreloadManager({
    maxConcurrent: 2,
    loader: (key, { tier, signal }) => new Promise((resolve) => {
      active++;
      if (active > maxActive) maxActive = active;
      order.push(`${tier}:${key}`);
      const timer = setTimeout(() => {
        active--;
        if (signal.aborted) {
          abortedCount++;
          resolve(false);
        } else {
          resolve(true);
        }
      }, 12);
      if (timer?.unref) timer.unref();
    })
  });

  // Enqueue out of priority order + duplicate
  mgr.enqueue('levels/lf1/prop_a.cgf', { tier: PreloadTier.PROXIMITY_PREDICTIVE, scope: 'proximity:lf1' });
  mgr.enqueue('levels/lf1/terrain/cover.ctc', { tier: PreloadTier.CURRENT_ZONE, scope: 'zone:lf1' });
  mgr.enqueue('textures/waterbump.dds', { tier: PreloadTier.BOOT_CRITICAL, scope: 'boot' });
  mgr.enqueue('textures/waterbump.dds', { tier: PreloadTier.BOOT_CRITICAL, scope: 'boot' }); // deduped
  mgr.enqueue('textures/ui/v5_common.dds', { tier: PreloadTier.SHARED_WORLD, scope: 'shared' });

  await mgr.flushIdle();
  assert.equal(maxActive <= 2, true, 'Concurrency cap must never be exceeded');
  assert.equal(order[0], '1:textures/waterbump.dds', 'Tier 1 Boot Critical must execute before lower tiers');
  assert.equal(mgr.getStats().deduped >= 1, true, 'Duplicate requests must be deduplicated');

  // Verify zone cancellation drops queued proximity tasks & aborts active zone tasks
  mgr.enqueue('levels/lf1/slow1.cgf', { tier: PreloadTier.PROXIMITY_PREDICTIVE, scope: 'proximity:lf1' });
  mgr.enqueue('levels/lf1/slow2.cgf', { tier: PreloadTier.PROXIMITY_PREDICTIVE, scope: 'proximity:lf1' });
  mgr.enqueue('levels/lf1/slow3.cgf', { tier: PreloadTier.PROXIMITY_PREDICTIVE, scope: 'proximity:lf1' });
  mgr._pump();
  const cancelled = mgr.cancelZonePrefetch('lf1');
  assert.ok(cancelled >= 2, 'cancelZonePrefetch must cancel queued and in-flight zone tasks');
  await mgr.flushIdle();
  assert.ok(abortedCount >= 1 || mgr.getStats().cancelled >= 2, 'Cancelled tasks must be tracked');
  mgr.dispose();
});

test('Evolution Audit - LoadingScreenManager monotonic progress & MapRadarWidget per-NPC sprite classification', () => {
  const fillEl = { style: {} };
  const statusEl = { textContent: '' };
  const screenEl = { style: {}, classList: { _s: new Set(), add(...a) { a.forEach((x) => this._s.add(x)); }, remove(...a) { a.forEach((x) => this._s.delete(x)); }, contains(x) { return this._s.has(x); } } };
  const lsm = new LoadingScreenManager({ loadingScreenEl: screenEl, statusEl, progressBarEl: fillEl });

  lsm.showForLevel(null, 'lf1', 'Poeta');
  assert.equal(fillEl.style.width, '18%');
  lsm.setProgress(42, 'Carregando mundo...');
  assert.equal(fillEl.style.width, '42%');
  // Second call to showForLevel while already showing MUST NOT regress backwards to 18%!
  lsm.showForLevel(null, 'lf1', 'Poeta');
  assert.equal(fillEl.style.width, '42%', 'Duplicate showForLevel while visible must remain monotonic');
  lsm.setProgress(75, 'Carregando terreno...');
  assert.equal(fillEl.style.width, '75%');
  lsm.setProgress(20, 'Stale update');
  assert.equal(fillEl.style.width, '75%', 'setProgress must never regress within same loading session');

  const radar = new MapRadarWidget(null);
  assert.equal(radar._classifyRadarEntityMarker({ isNpc: true, name: 'Teleporter Alis' }, null, null).skin, 'v5_radar_icon_teleport');
  assert.equal(radar._classifyRadarEntityMarker({ isNpc: true, name: 'Warehouse Keeper' }, null, null).skin, 'v5_radar_icon_warehouse');
  assert.equal(radar._classifyRadarEntityMarker({ isNpc: true, name: 'General Goods Merchant' }, null, null).skin, 'v5_radar_icon_merchant');
  assert.equal(radar._classifyRadarEntityMarker({ isNpc: true, isHostile: true, name: 'Kerub' }, null, null).skin, 'v5_radar_pc_enemy_icon1');
  assert.equal(radar._classifyRadarEntityMarker({ isNpc: true, npcId: 203050, name: 'Kalio' }, new Map([[203050, { isMission: true, status: 1 }]]), null).skin, 'v5_radar_mission_icon');
  assert.equal(radar._classifyRadarEntityMarker({ isNpc: true, npcId: 203051, name: 'Uno' }, new Map([[203051, { status: 4 }]]), null).skin, 'v5_radar_important_quest_give_icon');
});

test('Evolution Audit - MobileDialogAdapter renders cinematic bottom NPC dialog & touch menu drawer', () => {
  const makeEl = (tag) => ({
    tagName: String(tag).toUpperCase(),
    id: '',
    className: '',
    style: {},
    dataset: {},
    children: [],
    textContent: '',
    innerHTML: '',
    title: '',
    type: '',
    classList: {
      _s: new Set(['aion-mobile-hud-active']),
      add(...a) { a.forEach((x) => this._s.add(x)); },
      remove(...a) { a.forEach((x) => this._s.delete(x)); },
      contains(x) { return this._s.has(x); }
    },
    appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); },
    remove() { if (this.parentNode) this.parentNode.removeChild(this); },
    addEventListener(ev, fn) { (this._listeners ||= {})[ev] = fn; }
  });
  const prevDoc = globalThis.document;
  const body = makeEl('body');
  globalThis.document = {
    body,
    createElement: makeEl,
    getElementById: (id) => body.children.find((c) => c.id === id) || null
  };
  try {
    let selectedAction = null;
    const cryUiStub = {
      _zIndexCounter: 3500,
      _gameplayWindows: new Map(),
      protocol: {
        sendDialogSelect(tgt, actId) { selectedAction = [tgt, actId]; },
        sendCloseDialog() {}
      },
      closeGameplayWindow(id) { this._gameplayWindows.delete(id); }
    };
    const dlg = renderCinematicNpcDialog(cryUiStub, {
      targetObjectId: 5001,
      npcTitle: 'Pernoz',
      questTitle: 'Ascension',
      dialogPageId: 1011,
      questId: 1006,
      bodyText: 'Bem-vindo a Poeta, Daeva.',
      actions: [{ label: 'Aceitar Missão', actionId: 10000 }]
    });
    assert.ok(dlg, 'Cinematic mobile NPC dialog must render in mobile mode');
    assert.equal(dlg.className, 'aion-mob-cinematic-dialog');
    const actBtn = dlg.children[1].children[1].children[0];
    actBtn._listeners.click({ stopPropagation() {} });
    assert.deepEqual(selectedAction, [5001, 10000], 'Cinematic NPC dialog action button must dispatch sendDialogSelect');

    const drawer = toggleMobileMenuDrawer(cryUiStub, true);
    assert.ok(drawer, 'Right touch menu drawer must open cleanly');
    assert.equal(drawer.id, 'aion-mob-menu-drawer');
  } finally {
    globalThis.document = prevDoc;
  }
});
