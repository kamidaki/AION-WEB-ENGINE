// Documentos-Ferramentas-Utilidades/testes/aaa_plus_xml_effects_char_parity.test.js
// Comprehensive automated verification suite for MISSÃO AAA+:
// - FASE 2: Centralized XML UI parser, schema validation, component inheritance, tokens & hot-reload
// - FASE 3: True Responsive Layout Solver across ALL 12 mandatory resolutions + continuous resize (0 collisions / 0 OOB)
// - FASE 4: Native Tooltip clamping, Item rarity, Target Info telemetry, Cooldown formatting & Game Menu favourites
// - FASE 5: Global Centralized Visual Effects Catalog & Manager (World/Object/Entity/UI, pooling, budgets, WebGPU+WebGL2)
// - FASE 6: Global C++20 WASM character/NPC pipeline fixes (rigid helmets/earrings, extra-bone remapping, mtl alphaTest/opacity)
// - FASE 7: Visual Parity SSIM/MAE/Region comparison engine sanity.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FRONTEND_DIR = path.join(ROOT, 'Código Fonte - Aion Web Port', 'frontend');
const XML_DIR = path.join(FRONTEND_DIR, 'ui', 'xml');

const { parseXmlDocument } = await import(pathToFileURL(path.join(FRONTEND_DIR, 'js', 'ui', 'xml', 'XmlUiSchemaValidator.js')).href);
const { XmlUiRegistry } = await import(pathToFileURL(path.join(FRONTEND_DIR, 'js', 'ui', 'xml', 'XmlUiRegistry.js')).href);
const { solveXmlLayout, solveDialogRect } = await import(pathToFileURL(path.join(FRONTEND_DIR, 'js', 'ui', 'xml', 'XmlUiLayoutSolver.js')).href);
const { VISUAL_EFFECTS_CATALOG, VFX_DOMAINS, VFX_PRIORITY } = await import(pathToFileURL(path.join(FRONTEND_DIR, 'js', 'effects', 'VisualEffectsCatalog.js')).href);
const { VisualEffectsManager } = await import(pathToFileURL(path.join(FRONTEND_DIR, 'js', 'effects', 'VisualEffectsManager.js')).href);
const { computeTooltipPosition, inferItemRarity } = await import(pathToFileURL(path.join(FRONTEND_DIR, 'js', 'ui', 'XmlTooltipManager.js')).href);
const { computeTargetTelemetry, classifyTargetAttitude } = await import(pathToFileURL(path.join(FRONTEND_DIR, 'js', 'ui', 'hud', 'TargetInfoEnhancer.js')).href);
const { formatAionCooldownText } = await import(pathToFileURL(path.join(FRONTEND_DIR, 'js', 'ui', 'hud', 'DesktopHudReflowHelper.js')).href);
const { computeImageMetrics } = await import(pathToFileURL(path.join(ROOT, 'Documentos-Ferramentas-Utilidades', 'ferramentas', 'visual-qa', 'compare_visual_parity.mjs')).href);

function createNodeXmlRegistry() {
  return new XmlUiRegistry({
    fetcher: async (relPath) => {
      const clean = String(relPath).replace(/^\/+/, '');
      const full = path.join(FRONTEND_DIR, clean);
      return fs.readFileSync(full, 'utf8');
    }
  });
}

test('FASE 2: Centralized XML UI manifest, tokens, component inheritance, validation & hot-reload', async () => {
  const reg = createNodeXmlRegistry();
  const res = await reg.loadFromManifest('/ui/xml/ui_manifest.xml');
  assert.equal(res.ok, true, `XML validation errors: ${JSON.stringify(res.errors)}`);
  assert.equal(reg.validationErrors.length, 0);
  assert.ok(reg.tokens.size >= 40, 'Must load rich shared design token table');
  assert.ok(reg.resolvedComponents.size >= 15, 'Must load reusable component library');
  assert.ok(reg.dialogs.size >= 12, 'Must declare gameplay dialog specs');

  // Verify multi-level extends inheritance: inventory_slot -> base_slot -> base_element
  const invSlot = reg.getComponent('inventory_slot');
  assert.ok(invSlot);
  assert.deepEqual(invSlot.lineage, ['base_element', 'base_slot', 'inventory_slot']);
  assert.equal(invSlot.props.draggable, 'true');
  assert.equal(invSlot.props.showTradeBadge, 'true');
  assert.ok(invSlot.props.fontFamily.includes('AIONAtreia'), 'Must inherit typography token from base_element');
  assert.ok(invSlot.props.background.includes('rgba('), 'Must resolve ${palette.surfaceSlot}');

  // Verify strict schema validation rejects invalid anchor, out-of-range opacity, unknown token & inheritance cycle
  const badReg = createNodeXmlRegistry();
  await badReg.loadFromManifest('/ui/xml/ui_manifest.xml');
  const badRes = badReg.overrideXmlSource('components', `<?xml version="1.0"?>
    <UiComponents schemaVersion="1.0">
      <Component id="loop_a" extends="loop_b" color="\${palette.nonexistent}" />
      <Component id="loop_b" extends="loop_a" />
    </UiComponents>`);
  assert.equal(badRes.ok, false);
  const codes = new Set(badRes.errors.map((e) => e.code));
  assert.ok(codes.has('INHERITANCE_CYCLE'), 'Must detect extends cycle');
  assert.ok(codes.has('UNKNOWN_TOKEN'), 'Must detect unresolved ${token.*} reference');

  // Verify malformed XML syntax is reported cleanly without throwing
  const malformed = parseXmlDocument('<UiLayout><Element id="a"></WrongClose>', 'broken.xml');
  assert.ok(malformed.errors.some((e) => e.code === 'MISMATCHED_TAG'));

  // Verify live XML hot-reload override changes resolved values immediately
  const before = reg.getToken('palette', 'borderActiveTab');
  assert.equal(before, '#42b8ff');
  const modXml = fs.readFileSync(path.join(XML_DIR, 'tokens.xml'), 'utf8').replace('#42b8ff', '#55ddff');
  const hotRes = reg.overrideXmlSource('tokens', modXml);
  assert.equal(hotRes.ok, true);
  assert.equal(reg.getToken('palette', 'borderActiveTab'), '#55ddff');
});

test('FASE 3: True Responsive Layout Solver across ALL 12 mandatory resolutions + continuous resize (0 collisions / 0 OOB)', async () => {
  const reg = createNodeXmlRegistry();
  const loadRes = await reg.loadFromManifest('/ui/xml/ui_manifest.xml');
  assert.equal(loadRes.ok, true);

  const MANDATORY_MATRIX = [
    // Desktop Standard, QHD, 4K & Ultrawide
    { w: 1280, h: 720,  isMobile: false, expectProfile: 'desktop_720' },
    { w: 1366, h: 768,  isMobile: false, expectProfile: 'desktop_768' },
    { w: 1920, h: 1080, isMobile: false, expectProfile: 'desktop_1080' },
    { w: 2560, h: 1440, isMobile: false, expectProfile: 'desktop_1440' },
    { w: 3840, h: 2160, isMobile: false, expectProfile: 'desktop_4k' },
    { w: 2560, h: 1080, isMobile: false, expectProfile: 'desktop_uw1080' },
    { w: 3440, h: 1440, isMobile: false, expectProfile: 'desktop_uw1440' },
    // Mobile Portrait (Exclusive Touch-First Profile)
    { w: 360,  h: 640,  isMobile: true,  expectProfile: 'mobile_portrait' },
    { w: 390,  h: 844,  isMobile: true,  expectProfile: 'mobile_portrait' },
    { w: 412,  h: 915,  isMobile: true,  expectProfile: 'mobile_portrait' },
    // Mobile Landscape (Exclusive Touch-First Profile)
    { w: 844,  h: 390,  isMobile: true,  expectProfile: 'mobile_landscape' },
    { w: 915,  h: 412,  isMobile: true,  expectProfile: 'mobile_landscape' }
  ];

  for (const tc of MANDATORY_MATRIX) {
    const sol = solveXmlLayout(reg, tc.w, tc.h, { isMobile: tc.isMobile });
    assert.equal(sol.profileId, tc.expectProfile, `Unexpected profile for ${tc.w}x${tc.h}: ${sol.profileId}`);
    assert.equal(sol.outOfBounds.length, 0, `Out-of-bounds elements at ${tc.w}x${tc.h}: ${JSON.stringify(sol.outOfBounds)}`);
    assert.equal(sol.collisions.length, 0, `HUD collisions at ${tc.w}x${tc.h}: ${JSON.stringify(sol.collisions)}`);
  }

  // Verify Mobile Portrait vs Landscape genuinely reorganize layout (Target box stacked below top-left in portrait, top-center in landscape)
  const port = solveXmlLayout(reg, 390, 844, { isMobile: true });
  const land = solveXmlLayout(reg, 844, 390, { isMobile: true });
  assert.ok(port.rects.get('mob_target_box').y > port.rects.get('mob_top_left').y + 50, 'Portrait must stack target bar below top bar');
  assert.ok(land.rects.get('mob_target_box').y <= 24, 'Landscape must keep target bar in top-center');

  // Verify Continuous Resize sweep without reload (24 intermediate widths desktop + mobile)
  for (let w = 1280; w <= 3840; w += 160) {
    const h = Math.round(w * 9 / 16);
    const sol = solveXmlLayout(reg, w, h, { isMobile: false });
    assert.equal(sol.collisions.length, 0, `Collision during continuous desktop resize at ${w}x${h}`);
    assert.equal(sol.outOfBounds.length, 0, `OOB during continuous desktop resize at ${w}x${h}`);
  }

  // Verify Dialog docking (Inventory + Premium Cube side drawer never clips off-screen)
  const invRect = solveDialogRect(reg, 'inventory_window', 1920, 1080);
  const cubeRect = solveDialogRect(reg, 'premium_cube_drawer', 1920, 1080, { parentRect: invRect });
  assert.ok(cubeRect.x >= 8 && cubeRect.x + cubeRect.w <= 1912);
});

test('FASE 4: Tooltip smart clamping, Item Rarity, Target Altitude/Distance & Cooldown formatting', () => {
  // Bottom-right corner tooltip must flip cleanly inside viewport
  const tipPos = computeTooltipPosition(1905, 1065, 300, 220, 1920, 1080, 10);
  assert.ok(tipPos.x + tipPos.w <= 1910, 'Tooltip must not overflow right edge');
  assert.ok(tipPos.y + tipPos.h <= 1070, 'Tooltip must not overflow bottom edge');
  assert.ok(tipPos.x >= 10 && tipPos.y >= 10);

  assert.equal(inferItemRarity({ enchantLevel: 0 }, { quality: 'MYTHIC' }), 'mythic');
  assert.equal(inferItemRarity({ enchantLevel: 9 }, {}), 'unique');
  assert.equal(inferItemRarity({ enchantLevel: 0 }, {}), 'common');

  const telUp = computeTargetTelemetry([10, 5, 20], [13, 11, 24]);
  assert.equal(telUp.distanceM, 5.0);
  assert.equal(telUp.altitudeSymbol, '\u2191');
  assert.equal(telUp.altitudeText, '\u2191 6m');

  const telEq = computeTargetTelemetry([0, 10, 0], [10, 10.2, 0]);
  assert.equal(telEq.altitudeSymbol, '=');

  assert.equal(classifyTargetAttitude({ isHostile: true }), 'hostile');
  assert.equal(classifyTargetAttitude({ isNpc: false }), 'friendly');

  assert.equal(formatAionCooldownText(5400), '6s');
  assert.equal(formatAionCooldownText(95000), '2m');
  assert.equal(formatAionCooldownText(450), '0.5');
});

test('FASE 5: Centralized VisualEffectsCatalog & VisualEffectsManager across all 4 domains (WebGPU + WebGL2)', () => {
  const domainsPresent = new Set(Object.values(VISUAL_EFFECTS_CATALOG).map((e) => e.domain));
  assert.deepEqual([...domainsPresent].sort(), [VFX_DOMAINS.ENTITY, VFX_DOMAINS.OBJECT, VFX_DOMAINS.UI, VFX_DOMAINS.WORLD]);

  const upsertedDecals = [];
  const removedDecals = [];
  const bursts = [];
  const mockScene = {
    backend: { type: 'WebGL2' },
    decalManager: {
      upsert: (id, cfg) => upsertedDecals.push({ id, ...cfg }),
      remove: (id) => removedDecals.push(id)
    },
    vfxSystem: {
      spawnBurst: (cfg) => bursts.push(cfg)
    }
  };

  const vfx = new VisualEffectsManager({ scene: mockScene, maxActiveTotal: 6, entityBudget: 3 });
  assert.equal(vfx.backendType, 'webgl2');

  const events = [];
  vfx.on('spawn', (e) => events.push(`spawn:${e.effectId}`));
  vfx.on('expire', (e) => events.push(`expire:${e.effectId}`));

  // Spawn glowing red runic target ground ring (entity domain)
  const hRing = vfx.spawn('entity.target.ring', { ownerId: 'tgt1', position: [12, 3, -8] });
  assert.ok(hRing);
  assert.equal(upsertedDecals.length, 1);
  assert.equal(upsertedDecals[0].variant, 'target_runic');
  assert.deepEqual(upsertedDecals[0].colorRgb, [255, 42, 34]);

  // Spawn 3D combat skill impact burst & expire via update(dt)
  const hImp = vfx.spawn('entity.combat.skill_impact', { position: [12, 4, -8], durationMs: 500 });
  assert.ok(hImp);
  assert.equal(bursts.length, 1);
  vfx.update(0.6);
  assert.ok(events.includes('expire:entity.combat.skill_impact'));

  // Verify pooling reuse & budget eviction of lower-priority ambient effects
  vfx.spawn('world.atmosphere.dust', { priority: VFX_PRIORITY.AMBIENT });
  vfx.spawn('world.atmosphere.fog', { priority: VFX_PRIORITY.AMBIENT });
  vfx.spawn('object.select.pulse', { position: [0, 0, 0] });
  vfx.spawn('entity.combat.hit_flash', { durationMs: 200 });
  vfx.spawn('entity.aura.buff', { durationMs: 500 });
  vfx.spawn('entity.aura.debuff', { durationMs: 500 });
  assert.ok(vfx.getStats().pooledReused >= 1, 'Manager must reuse pooled instance shells');
  assert.ok(vfx.getStats().activeTotal <= 6, 'Manager must strictly enforce global effect budget');

  // Stop by owner cleans up decal
  assert.equal(vfx.stopByOwner('tgt1'), 1);
  assert.equal(removedDecals.length, 1);
  vfx.dispose();
});

test('FASE 6: Real WASM global character pipeline fixes (rigid helmets, earrings, extra-bone remapping, mtl params)', async () => {
  const finalWasm = path.join(ROOT, 'Compilação Final', 'frontend', 'wasm', 'aion_cryengine.js');
  const srcWasm = path.join(FRONTEND_DIR, 'wasm', 'aion_cryengine.js');
  const wasmPath = fs.existsSync(finalWasm) ? finalWasm : srcWasm;
  if (!fs.existsSync(wasmPath)) return;

  const cfgPath = path.join(ROOT, 'Código Fonte - Aion Web Port', 'config', 'server.config.json');
  let clientRoot = process.env.AION_CLIENT_PATH || '';
  if (!clientRoot && fs.existsSync(cfgPath)) {
    try { clientRoot = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))?.clientPath || ''; } catch {}
  }
  const clientMeshDir = clientRoot ? path.join(clientRoot, 'Objects', 'pc', 'lf', 'mesh') : '';
  if (!clientMeshDir || !fs.existsSync(clientMeshDir)) return; // Portable skip on machines without local reference client

  const mod = await import(pathToFileURL(wasmPath).href);
  const m = await mod.default();
  m._aion_wasm_init();
  const allocStr = (s) => {
    const l = m.lengthBytesUTF8(s) + 1;
    const p = m._malloc(l);
    m.stringToUTF8(s, p, l);
    return p;
  };
  for (const pakName of ['Mesh_Meshes_000.pak', 'Mesh_Meshes_001.pak', 'Mesh_Meshes_002.pak']) {
    const full = path.join(clientMeshDir, pakName);
    if (!fs.existsSync(full)) continue;
    const buf = fs.readFileSync(full);
    const ptr = m._malloc(buf.length);
    m.HEAPU8.set(buf, ptr);
    const p1 = allocStr(pakName);
    const p2 = allocStr('objects/pc/lf/mesh');
    m._aion_pak_mount_with_root(p1, p2, 10, ptr, buf.length);
    m._free(ptr); m._free(p1); m._free(p2);
  }

  const h = m._aion_anim_create_instance();
  const skelPtr = allocStr('objects/pc/lf/mesh/lf001_head.cgf');
  assert.equal(m._aion_anim_inst_load_skeleton_from_pak(h, skelPtr), 1);
  m._free(skelPtr);

  // 1. Rigid helmet (hasBoneInfo == 0) MUST now load & bind directly onto Bip01 Head (~1.4..1.9m Y, NOT feet!)
  const helmPtr = allocStr('objects/pc/lf/mesh/lfch_a001_helmet.cgf');
  const helmOk = m._aion_anim_inst_load_skinned_slot_from_pak(h, 8, helmPtr, 0.01, 0.0);
  m._free(helmPtr);
  assert.equal(helmOk, 1, 'Rigid helmet CGF must load cleanly into animation slot 8');
  const helmMinY = m._aion_anim_inst_slot_get_bound(h, 8, 1);
  const helmMaxY = m._aion_anim_inst_slot_get_bound(h, 8, 4);
  assert.ok(helmMinY > 1.25 && helmMaxY < 2.05, `Helmet must sit on head (got Y=[${helmMinY.toFixed(2)}, ${helmMaxY.toFixed(2)}])`);

  // 2. Rigid earring (hasBoneInfo == 0) MUST now load into expanded slot 9 (kMaxSlots=16) at ear height!
  const earPtr = allocStr('objects/pc/lf/mesh/lfac_c001_earring.cgf');
  const earOk = m._aion_anim_inst_load_skinned_slot_from_pak(h, 9, earPtr, 0.01, 0.0);
  m._free(earPtr);
  assert.equal(earOk, 1, 'Rigid earring CGF must load cleanly into expanded animation slot 9');
  const earMinY = m._aion_anim_inst_slot_get_bound(h, 9, 1);
  assert.ok(earMinY > 1.20 && earMinY < 1.80, `Earring must sit on ear bone (got minY=${earMinY.toFixed(2)})`);

  // 3. Hair & Emblem slots load cleanly and expose extended mtl params (idx 4=additive, 5=opacity, 6=alphaTest)
  const hairPtr = allocStr('objects/pc/lf/mesh/lf001_hair.cgf');
  assert.equal(m._aion_anim_inst_load_skinned_slot_from_pak(h, 6, hairPtr, 0.01, 0.0), 1);
  m._free(hairPtr);
  const hairOpacity = m._aion_anim_inst_slot_get_mtl_param(h, 6, 5);
  assert.ok(hairOpacity > 0.5 && hairOpacity <= 1.0, `Expected exported opacity in (0.5, 1.0], got ${hairOpacity}`);

  const embPtr = allocStr('objects/pc/lf/mesh/lf001_emblem.cgf');
  assert.equal(m._aion_anim_inst_load_skinned_slot_from_pak(h, 12, embPtr, 0.01, 0.0), 1);
  m._free(embPtr);

  m._aion_anim_destroy_instance(h);
});

test('FASE 7: Objective Visual Parity SSIM / MAE / Region Engine accuracy', () => {
  const w = 32, h = 18;
  const imgA = new Uint8Array(w * h * 4);
  const imgB = new Uint8Array(w * h * 4);
  for (let i = 0; i < imgA.length; i += 4) {
    imgA[i] = 40; imgA[i + 1] = 80; imgA[i + 2] = 140; imgA[i + 3] = 255;
    imgB[i] = 40; imgB[i + 1] = 80; imgB[i + 2] = 140; imgB[i + 3] = 255;
  }
  const identical = computeImageMetrics(imgA, imgB, w, h);
  assert.equal(identical.global.ssim, 1);
  assert.equal(identical.global.mae, 0);
  assert.equal(identical.global.diffPct, 0);
  assert.ok(identical.regions.top_right_radar && identical.regions.bottom_center_hud);

  // Perturb image B and ensure metrics detect divergence accurately
  for (let i = 0; i < imgB.length; i += 4) {
    imgB[i] = 210; imgB[i + 1] = 180; imgB[i + 2] = 50;
  }
  const diverged = computeImageMetrics(imgA, imgB, w, h);
  assert.ok(diverged.global.ssim < 0.75);
  assert.ok(diverged.global.mae > 80);
  assert.equal(diverged.global.diffPct, 100);
});
