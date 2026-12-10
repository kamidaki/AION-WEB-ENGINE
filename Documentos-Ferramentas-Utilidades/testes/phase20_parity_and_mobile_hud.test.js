import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, '../../Código Fonte - Aion Web Port');

const { parseCalText, normalizeCalClipCandidates } = await import(
  'file://' + path.join(SRC_ROOT, 'frontend/js/wasm/NpcAnimationResolver.js').replace(/\\/g, '/')
);
const { buildAutoAttackClipCandidates, buildSkillClipCandidates } = await import(
  'file://' + path.join(SRC_ROOT, 'frontend/js/scene/SkillActionResolver.js').replace(/\\/g, '/')
);
const { classifyEquipmentVfxProfile } = await import(
  'file://' + path.join(SRC_ROOT, 'frontend/js/scene/EquipmentVfxHelper.js').replace(/\\/g, '/')
);
const { classifyTargetAttitude, classifyTargetGrade } = await import(
  'file://' + path.join(SRC_ROOT, 'frontend/js/ui/hud/TargetInfoEnhancer.js').replace(/\\/g, '/')
);
const { resolveLevelDiffColor, classifyNpcServiceIcon, resolveNpcNameplateMeta } = await import(
  'file://' + path.join(SRC_ROOT, 'frontend/js/scene/NameplateCanvasRenderer.js').replace(/\\/g, '/')
);
const { isExcludedFromMainMobileArc } = await import(
  'file://' + path.join(SRC_ROOT, 'frontend/js/ui/mobile/MobileSkillArcController.js').replace(/\\/g, '/')
);
const { selectFiveMobileConsumables } = await import(
  'file://' + path.join(SRC_ROOT, 'frontend/js/ui/mobile/MobileConsumableRail.js').replace(/\\/g, '/')
);
const { MobileHudModeManager } = await import(
  'file://' + path.join(SRC_ROOT, 'frontend/js/ui/mobile/MobileHudModeManager.js').replace(/\\/g, '/')
);
const { MobileHudEditController } = await import(
  'file://' + path.join(SRC_ROOT, 'frontend/js/ui/mobile/MobileHudEditController.js').replace(/\\/g, '/')
);
const { inWorldHudMethods } = await import(
  'file://' + path.join(SRC_ROOT, 'frontend/js/ui/hud/InWorldHudController.js').replace(/\\/g, '/')
);
const { inWorldCombatHudMethods } = await import(
  'file://' + path.join(SRC_ROOT, 'frontend/js/ui/hud/InWorldCombatHud.js').replace(/\\/g, '/')
);

test('R1: parseCalText normalizes mailbox bird and griffon .cal paths under objects/', () => {
  const postEntries = parseCalText('nidle_001 = NPC\\Level_Object\\Postbox\\Pr_L_postbox_01a_loop.caf', 'objects/npc/level_object/postbox/');
  const postPaths = postEntries.flatMap((e) => e.candidates);
  assert.ok(postPaths.includes('objects/npc/level_object/postbox/pr_l_postbox_01a_loop.caf'));

  const grifEntries = parseCalText('nidle_001 = Monster\\Griffon\\Griffon_nidle_001_loop.caf', 'objects/monster/griffon/');
  const grifPaths = grifEntries.flatMap((e) => e.candidates);
  assert.ok(grifPaths.includes('objects/monster/griffon/griffon_nidle_001_loop.caf'));

  const rel = normalizeCalClipCandidates('local_idle.caf', 'objects/npc/custom/');
  assert.ok(rel.includes('objects/npc/custom/local_idle.caf'));
});

test('R7: SkillActionResolver emits weapon-specific combo and motion clip candidates', () => {
  const combo0 = buildAutoAttackClipCandidates('lm', '2hand', 0);
  const combo1 = buildAutoAttackClipCandidates('lm', '2hand', 1);
  assert.ok(combo0.length > 0 && combo1.length > 0);
  assert.notDeepEqual(combo0, combo1);
  const fireClips = buildSkillClipCandidates('lf', 'orb', { name: 'Flame Bolt', motionName: 'FireBall' }, 'fire');
  assert.ok(fireClips.some((c) => /fireball/i.test(c)));
});

test('R10: EquipmentVfxHelper maps Soul Reaper runeblade to green and IDarenaPVP03 to magma', () => {
  const soul = classifyEquipmentVfxProfile('objects/items/rs_runeblade01ac.cgf', 'AION_BG_OpacityShiftLayer');
  assert.ok(soul && soul.color[1] > 0.9 && soul.color[0] < 0.3);
  const magma = classifyEquipmentVfxProfile('objects/items/pa_idarenapvp03.cgf', 'AION_Char_Flame');
  assert.ok(magma && magma.color[0] > 0.9 && magma.color[2] < 0.2);
});

test('R4 & R6: Target attitude/grade and NPC nameplate meta honor CreatureType and service roles', () => {
  assert.equal(classifyTargetAttitude({ creatureType: 8 }), 'hostile');
  assert.equal(classifyTargetAttitude({ creatureType: 0 }), 'neutral');
  assert.equal(classifyTargetAttitude({ creatureType: 38 }), 'friendly');
  assert.equal(classifyTargetAttitude({ creatureType: 34 }), 'none');
  assert.equal(classifyTargetGrade({ rating: 'HERO' }), 'hero');
  assert.equal(classifyTargetGrade({}, { rating: 'LEGENDARY' }), 'legend');
  assert.equal(classifyTargetGrade({}, { rating: 'ELITE' }), 'elite');

  assert.notEqual(resolveLevelDiffColor(5, 25, true), resolveLevelDiffColor(35, 25, true));
  assert.equal(classifyNpcServiceIcon({ npcFunctionType: 'POSTBOX' }), 'mailbox');
  assert.equal(classifyNpcServiceIcon({ npcFunctionType: 'TELEPORT' }), 'teleporter');
  assert.equal(classifyNpcServiceIcon({ npcFunctionType: 'WAREHOUSE' }), 'warehouse');
  assert.equal(classifyNpcServiceIcon({ npcFunctionType: 'MERCHANT' }), 'shop');

  const meta = resolveNpcNameplateMeta({ isNpc: true, creatureType: 38, level: 20, name: 'Caixa de Correio' }, 10, null);
  assert.equal(meta.serviceIcon, 'mailbox');
  assert.equal(meta.category, 'serviceNpc');
});

test('R8: Desktop quickbar pager switches all 3 standard rows across pages 1..4 and places Return at C+=', () => {
  const ctx = { _quickbarPage: 1 };
  assert.equal(inWorldHudMethods._resolveQuickbarBankIndex.call(ctx, 0), 0);
  assert.equal(inWorldHudMethods._resolveQuickbarBankIndex.call(ctx, 1), 1);
  assert.equal(inWorldHudMethods._resolveQuickbarBankIndex.call(ctx, 2), 2);
  ctx._quickbarPage = 2;
  assert.equal(inWorldHudMethods._resolveQuickbarBankIndex.call(ctx, 0), 3);
  assert.equal(inWorldHudMethods._resolveQuickbarBankIndex.call(ctx, 1), 4);
  assert.equal(inWorldHudMethods._resolveQuickbarBankIndex.call(ctx, 2), 5);
  assert.equal(inWorldHudMethods._resolveQuickbarBankIndex.call(ctx, 6), 6);

  const qbCtx = {
    _quickbarPage: 1,
    _quickbars: Array.from({ length: 12 }, () => new Array(12).fill(null)),
    _initQuickbarsState() {},
    _cleanDisplayText: (s) => s,
    _refreshQuickbarSlots() {},
    seedStarterConsumablesOnQuickbar() {},
    wasm: {
      lookupSkillById: (id) => (id === 1001
        ? { skillId: 1001, name: 'Return', iconName: 'cbt_returnhome1', activationAttribute: 'ACTIVE' }
        : { skillId: id, name: 'Strike', iconName: 'live_fi_slash_g1', activationAttribute: 'ACTIVE' })
    }
  };
  inWorldCombatHudMethods.setSkillList.call(qbCtx, { skills: [{ skillId: 1001, level: 1 }, { skillId: 201, level: 1 }] });
  assert.equal(qbCtx._quickbars[2][11]?.skillId, 1001, 'Return skill must be placed at C+= (row 2, slot 11)');
  assert.equal(qbCtx._quickbars[0][1]?.skillId, 201, 'Active combat skill starts at slot 2 (index 1, after Attack)');
});

test('R5: Main mobile arc excludes Return/potions/scrolls and vertical rail selects 5 consumables incl. scrolls', () => {
  assert.equal(isExcludedFromMainMobileArc({ kind: 'skill', skillId: 1001, name: 'Retorno', iconName: 'cbt_returnhome1' }), true);
  assert.equal(isExcludedFromMainMobileArc({ kind: 'item', name: 'Minor Life Potion', iconName: 'icon_item_potion01' }), true);
  assert.equal(isExcludedFromMainMobileArc({ kind: 'item', name: 'Greater Running Scroll', iconName: 'icon_item_scroll01' }), true);
  assert.equal(isExcludedFromMainMobileArc({ kind: 'skill', skillId: 201, name: 'Golpe Feroz', iconName: 'live_fi_slash_g1' }), false);

  const inv = [
    { objectId: 1, templateId: 182400001, count: 99999, name: 'Kinah' },
    { objectId: 3, templateId: 162000002, count: 10, name: 'Minor Mana Potion' },
    { objectId: 2, templateId: 162000001, count: 10, name: 'Minor Life Potion' },
    { objectId: 4, templateId: 164000076, count: 5, name: 'Greater Running Scroll' },
    { objectId: 5, templateId: 164000073, count: 5, name: 'Greater Courage Scroll' },
    { objectId: 6, templateId: 160000001, count: 8, name: 'Herb Dumpling Food' },
    { objectId: 7, templateId: 100000001, count: 1, name: 'Iron Sword' }
  ];
  const wasmStub = {
    lookupItemById: (id) => id === 100000001 ? { equipmentSlots: 'MAIN_HAND', name: 'Iron Sword' } : null
  };
  const rail = selectFiveMobileConsumables(inv, wasmStub);
  assert.equal(rail.length, 5);
  assert.ok(rail.every(Boolean));
  assert.equal(rail[0].templateId, 162000001);
  assert.equal(rail[1].templateId, 162000002);
  assert.ok(rail.some((x) => x.templateId === 164000076));
  assert.ok(rail.some((x) => x.templateId === 164000073));
  assert.ok(rail.every((x) => x.templateId !== 182400001 && x.templateId !== 100000001));
});

test('R5: Mobile HUD JS files contain zero inline SVG strings and CSS removes solid box borders', () => {
  for (const rel of [
    'frontend/js/ui/mobile/MobileHudLayoutController.js',
    'frontend/js/ui/mobile/MobileSkillArcController.js',
    'frontend/js/ui/mobile/MobileDialogAdapter.js'
  ]) {
    const src = fs.readFileSync(path.join(SRC_ROOT, rel), 'utf8');
    assert.equal(src.includes('<svg'), false, `${rel} must not contain inline <svg>`);
  }
  const hudCss = fs.readFileSync(path.join(SRC_ROOT, 'frontend/css/modules/mobile-aion-hud.css'), 'utf8');
  assert.equal(/border\s*:\s*\d+px\s+solid/i.test(hudCss), false, 'mobile-aion-hud.css must not use solid pixel borders');
});

test('R5: MobileHudModeManager auto-pauses in Desktop mode portrait and resumes in landscape', () => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevStorage = globalThis.localStorage;
  const store = new Map();
  const bodyClasses = new Set();
  const children = [];
  const makeEl = (tag) => {
    const el = {
      tagName: tag.toUpperCase(),
      id: '',
      className: '',
      textContent: '',
      style: {},
      dataset: {},
      children: [],
      classList: {
        add: (...c) => c.forEach((x) => el._cls.add(x)),
        remove: (...c) => c.forEach((x) => el._cls.delete(x)),
        toggle: (x, f) => (f === undefined ? (el._cls.has(x) ? el._cls.delete(x) : el._cls.add(x)) : (f ? el._cls.add(x) : el._cls.delete(x))),
        contains: (x) => el._cls.has(x)
      },
      _cls: new Set(),
      appendChild: (c) => { el.children.push(c); c.parentNode = el; return c; },
      append: (...cs) => cs.forEach((c) => { el.children.push(c); c.parentNode = el; }),
      setAttribute: () => {},
      remove: () => { const i = children.indexOf(el); if (i >= 0) children.splice(i, 1); },
      addEventListener: () => {}
    };
    return el;
  };
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  };
  globalThis.window = {
    innerWidth: 844,
    innerHeight: 390,
    addEventListener: () => {},
    removeEventListener: () => {},
    requestAnimationFrame: (fn) => fn()
  };
  globalThis.document = {
    body: {
      classList: {
        add: (...c) => c.forEach((x) => bodyClasses.add(x)),
        remove: (...c) => c.forEach((x) => bodyClasses.delete(x)),
        toggle: (x, f) => (f ? bodyClasses.add(x) : bodyClasses.delete(x)),
        contains: (x) => bodyClasses.has(x)
      },
      appendChild: (el) => { children.push(el); return el; }
    },
    createElement: makeEl,
    getElementById: (id) => children.find((c) => c.id === id) || null
  };
  try {
    const scene = { isPaused: false, activeKeys: new Set(['KeyW']) };
    const cryUi = { scene, xmlUi: { applyResponsiveReflow: () => {} } };
    const mgr = new MobileHudModeManager(cryUi);
    assert.equal(mgr.getMode(), 'mobile');
    mgr.setMode('desktop');
    assert.equal(scene.isPaused, false);
    globalThis.window.innerWidth = 390;
    globalThis.window.innerHeight = 844;
    mgr.enforceOrientationAndLayout(false);
    assert.equal(scene.isPaused, true);
    assert.equal(scene.activeKeys.size, 0);
    assert.ok(globalThis.document.getElementById('aion-mob-rotate-overlay'));
    globalThis.window.innerWidth = 844;
    globalThis.window.innerHeight = 390;
    mgr.enforceOrientationAndLayout(false);
    assert.equal(scene.isPaused, false);
    assert.equal(globalThis.document.getElementById('aion-mob-rotate-overlay'), null);
    mgr.destroy();

    const fakeRoot = makeEl('div');
    fakeRoot.querySelectorAll = () => [];
    fakeRoot.querySelector = () => null;
    const edit = new MobileHudEditController(cryUi, { root: fakeRoot });
    edit.addExtraQuickbar();
    assert.equal(edit.state.extraBars.length, 1);
    const barId = edit.state.extraBars[0].id;
    edit.removeExtraQuickbar(barId);
    assert.equal(edit.state.extraBars.length, 0);
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.localStorage = prevStorage;
  }
});

test('Phase 21: DefaultOptionsHelper stages edits until commit/revert/resetDefaults and extra quickbar clears target box', async () => {
  const { DEFAULT_NATIVE_OPTION_CHECKBOXES, applyDefaultAndSavedOptionCheckboxes } = await import(
    'file://' + path.join(SRC_ROOT, 'frontend/js/ui/dialogs/DefaultOptionsHelper.js').replace(/\\/g, '/')
  );
  assert.equal(DEFAULT_NATIVE_OPTION_CHECKBOXES.cb_show_name_me, true);
  const prevStorage = globalThis.localStorage;
  const mem = new Map();
  globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
  try {
    let checked = false;
    let clickCb = null;
    const w = {
      dataset: {},
      classList: { toggle: () => {} },
      _setChecked: (v) => { checked = Boolean(v); w.dataset.checked = checked ? 'true' : 'false'; },
      addEventListener: (ev, fn) => { if (ev === 'click') clickCb = fn; }
    };
    const simulatePakClick = () => { checked = !checked; w.dataset.checked = checked ? 'true' : 'false'; clickCb(); };
    let sentSettings = 0;
    const cryUi = {
      _serverUiOptionPrefs: { cb_show_name_me: true, legacy_extra_key: 1 },
      protocol: { selectedChar: { objectId: 99 }, sendUiSettings: () => { sentSettings++; } }
    };
    const rec = { widgets: new Map([['cb_show_name_me', w]]) };
    applyDefaultAndSavedOptionCheckboxes(cryUi, rec);
    // Second bind on same rec must keep reading live rec._nativeOptState without stale closure
    const ctrl = applyDefaultAndSavedOptionCheckboxes(cryUi, rec);
    assert.equal(checked, true);
    simulatePakClick();
    assert.equal(sentSettings, 0, 'Toggle must not persist before OK/Apply');
    ctrl.revert();
    assert.equal(checked, true, 'Cancel/revert restores committed state');
    simulatePakClick();
    ctrl.commit();
    assert.equal(sentSettings, 1, 'OK/Apply persists via CM_UI_SETTINGS');
    assert.equal(cryUi._serverUiOptionPrefs.cb_show_name_me, false);
    ctrl.resetDefaults();
    assert.equal(checked, true);
    assert.equal('legacy_extra_key' in cryUi._serverUiOptionPrefs, false, 'resetDefaults drops non-default keys');
  } finally {
    globalThis.localStorage = prevStorage;
  }

  const editSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/ui/mobile/MobileHudEditController.js'), 'utf8');
  assert.match(editSrc, /top:\s*128\s*\+/);
  const decSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/wasm/WasmAssetDecoders.js'), 'utf8');
  assert.match(decSrc, /effSelfIllum\s*=\s*-2\.4/);
  assert.match(decSrc, /effSelfIllum\s*=\s*-10\.65/);
  assert.match(decSrc, /path:\s*cgfMesh\.path/);
});

test('Phase 21: appendChatMessage translates emulator channel-join lines on PT-BR presentation only', () => {
  const rows = [];
  const log = {
    children: rows,
    appendChild: (r) => rows.push(r),
    removeChild: () => rows.shift(),
    scrollTop: 0,
    scrollHeight: 0
  };
  const prevDoc = globalThis.document;
  globalThis.document = { createElement: () => ({ className: '', textContent: '' }) };
  try {
    const ctx = {
      _hudWidgets: { chatLog: log },
      wasm: { clientConfig: { activeLanguage: 'MOB', desktopBaseLanguage: 'BRA' } }
    };
    inWorldCombatHudMethods.appendChatMessage.call(ctx, { message: 'You have joined the Poeta trade channel.' });
    inWorldCombatHudMethods.appendChatMessage.call(ctx, { message: 'You have joined the LFG Channel.' });
    inWorldCombatHudMethods.appendChatMessage.call(ctx, { message: 'You have joined the Lutador Channel.' });
    assert.deepEqual(rows.map((r) => r.textContent), [
      'Você entrou no canal de comércio de Poeta.',
      'Você entrou no canal Procurando Grupo.',
      'Você entrou no canal Lutador.'
    ]);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Phase 21c: WebGL2 renderScale caps at 1.0x, cropped outdoor zone UV maps LF1/DF1, mobile PAK sheet blocks windowOpen override', async () => {
  const toUrl = (rel) => 'file://' + path.join(SRC_ROOT, rel).replace(/\\/g, '/');
  const { GraphicsProfileManager } = await import(toUrl('frontend/js/config/GraphicsProfileManager.js'));
  const { computeZoneMapUv } = await import(toUrl('frontend/js/ui/MapRadarWidget.js'));
  const { fitMobilePakDialog } = await import(toUrl('frontend/js/ui/mobile/MobileDialogAdapter.js'));

  const gpm = new GraphicsProfileManager();
  gpm.webSettings.renderScale = 1.25;
  const fakeScene = {
    backend: { type: 'webgl2' },
    renderScale: 1.25,
    setRenderScale(v) { this.renderScale = v; },
    setGraphicsQuality() {}
  };
  gpm.applyToScene(fakeScene);
  assert.equal(fakeScene.renderScale, 1.0, 'WebGL2 scene renderScale capped at 1.0');
  assert.equal(fakeScene.graphicsProfile.renderScale, 1.0, 'WebGL2 scene.graphicsProfile.renderScale capped at 1.0');

  const sceneSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/scene/AionScene.js'), 'utf8');
  assert.match(sceneSrc, /_isWebGl2Backend\(\)/);

  const lf1 = { worldWidth: 3072, worldHeight: 3072, offsetX: 697, offsetY: 0, mapWidth: 1540, mapHeight: 1540 };
  const akarios = computeZoneMapUv(837, 1217, lf1, 3072);
  const kabarah = computeZoneMapUv(311, 1920, lf1, 3072);
  assert.equal(akarios.croppedZone, true);
  assert.ok(akarios.u > 0.3 && akarios.u < 0.4 && akarios.v > 0.5 && akarios.v < 0.6, 'LF1 Akarios Town UV centered');
  assert.ok(kabarah.u > 0.75 && kabarah.u < 0.85 && kabarah.v > 0.15 && kabarah.v < 0.25, 'LF1 Kabarah Mine UV upper-right');

  const prevWin = globalThis.window;
  globalThis.window = { innerWidth: 844, innerHeight: 390 };
  try {
    const removed = [];
    const el = { style: { width: '700px', height: '700px' }, offsetWidth: 700, offsetHeight: 700, classList: { remove: (c) => removed.push(c) } };
    const sc = fitMobilePakDialog(el);
    assert.ok(700 * sc <= 380, `Expected scaled height <= 380 at 844x390, got ${(700 * sc).toFixed(1)}`);
    assert.ok(removed.includes('aion-vfx-window-open'));
    assert.equal(el.style.animation, 'none');
  } finally {
    globalThis.window = prevWin;
  }

  const fastSwapSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/scene/subsystems/SceneLobbyFastSwap.js'), 'utf8');
  assert.match(fastSwapSrc, /Number\.isFinite\(md\.selfIllum\)\s*\?\s*md\.selfIllum\s*:\s*item\.selfIllum/);
  const wgpuRes = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/ral/webgpu/WebGPUResources.js'), 'utf8');
  assert.match(wgpuRes, /lightEmissive\s*<\s*0\.0\s*\?\s*lightEmissive/);
  const wgl2Res = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/ral/webgl2/WebGL2Resources.js'), 'utf8');
  assert.match(wgl2Res, /lightEm\s*<\s*0\.0\s*\?\s*lightEm/);
  const hkSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/ui/hud/InWorldHotkeyController.js'), 'utf8');
  assert.match(hkSrc, /if\s*\(e\.shiftKey\s*&&\s*!e\.ctrlKey\s*&&\s*!e\.altKey\)\s*\{\s*if\s*\(slotIdx\s*>=\s*0\s*&&\s*slotIdx\s*<=\s*3\)/);
  const mobCss = fs.readFileSync(path.join(SRC_ROOT, 'frontend/css/modules/mobile-aion-dialogs.css'), 'utf8');
  assert.match(mobCss, /:not\(\.cry-pak-editbox\):not\(\.cry-pak-slider\)/);
});

test('Phase 22: radar heading projection, language precedence, CAL confirmation, spiral VFX bounds, icon reset & mobile drawer close', async () => {
  const toUrl = (rel) => 'file://' + path.join(SRC_ROOT, rel).replace(/\\/g, '/');
  const { computeRadarHeadingRad } = await import(toUrl('frontend/js/ui/MapRadarWidget.js'));
  const { resolveEffectivePtLang } = await import(toUrl('frontend/js/ui/dialogs/DefaultOptionsHelper.js'));
  const { resolveNpcIdleAnimationAsync } = await import(toUrl('frontend/js/wasm/NpcAnimationResolver.js'));
  const { hydrateMobileGameIcon } = await import(toUrl('frontend/js/ui/mobile/MobileHudEditController.js'));
  const { VfxParticleSystem } = await import(toUrl('frontend/js/scene/VfxParticleSystem.js'));

  const near = (a, b) => Math.abs(a - b) < 1e-5;
  assert.ok(near(computeRadarHeadingRad(0, null), 0), 'standard az=0 points north/up');
  assert.ok(near(computeRadarHeadingRad(-90, null), Math.PI * 0.5), 'standard az=-90 (turn CW right) points east/right');
  assert.ok(near(computeRadarHeadingRad(0, { croppedZone: true }), Math.PI * 0.5), 'croppedZone az=0 (+Y) points right');
  assert.ok(near(computeRadarHeadingRad(90, { croppedZone: true }), 0), 'croppedZone az=90 (-X) points up');
  assert.ok(near(computeRadarHeadingRad(0, { croppedCity: true }), -Math.PI * 0.5), 'croppedCity az=0 (+Y) points left');
  assert.ok(near(computeRadarHeadingRad(-90, { croppedCity: true }), 0), 'croppedCity az=-90 (+X) points up');

  assert.equal(resolveEffectivePtLang({ wasm: { clientConfig: { activeLanguage: 'enu', desktopBaseLanguage: 'bra' } } }), false);
  assert.equal(resolveEffectivePtLang({ wasm: { clientConfig: { activeLanguage: 'MOB', desktopBaseLanguage: 'BRA' } } }), true);

  assert.equal(parseCalText('nidle = "bad_quote.caf\'', 'objects/npc').length, 0, 'mismatched quotes rejected');
  assert.equal(parseCalText('nidle = "a.caf"garbage', 'objects/npc').length, 0, 'trailing token garbage rejected');
  assert.equal(parseCalText('nidle = bad_quote.caf"', 'objects/npc').length, 0, 'trailing stray quote rejected');
  const calRes = await resolveNpcIdleAnimationAsync({
    readEntryBytesAsync: async () => new TextEncoder().encode('nidle = first.caf\nnidle = second.caf\nghost = missing.caf\n'),
    listEntries: () => ['/first.caf', '/second.caf']
  }, '/root_prop.cgf', 'root_prop');
  assert.equal(calRes.cafPath, 'first.caf');
  assert.equal(calRes.calClips.nidle, 'first.caf', 'duplicate .cal key resolves first-wins');
  assert.equal(calRes.calClips.ghost, undefined, 'unconfirmed clip omitted when cafEntries non-empty');

  const vfx = new VfxParticleSystem({});
  const spawned = vfx.spawnBurst({ position: [0, 1, 0], count: 1.4, radius: 0.14, durationSec: 0.2, motion: 'spiral' });
  assert.equal(spawned, 1, 'spawnBurst rounds count and honors count=1');
  const p = vfx.particles[0];
  assert.equal(p.y, 1, 'spiral particle seeds at originY without downward pop');
  assert.ok(p.radius <= 0.14 + 1e-6, 'spawnBurst honors tight radius <= 0.14');
  vfx.update(0.08);
  assert.ok(p.y - p.originY > 0 && p.y - p.originY < 0.45, `spiral rise stays tight near weapon, got ${(p.y - p.originY).toFixed(3)}`);

  const { AnimState, resolvePcCafCandidates } = await import(toUrl('frontend/js/scene/AnimationController.js'));
  assert.equal(AnimState.REST, 'REST');
  const restClipsLf = resolvePcCafCandidates('lf', AnimState.REST, 1, '');
  assert.ok(restClipsLf[0].endsWith('/lf_ridle_001_loop.caf'), 'AnimState.REST prioritizes official lf_ridle_001_loop.caf loop');
  const restClipsDf = resolvePcCafCandidates('df', AnimState.REST, 1, '');
  assert.ok(restClipsDf.includes('objects/pc/lf/animation/lf_ridle_001_loop.caf'), 'Asmodian female falls back to lf_ridle_001_loop.caf');
  const restClipsDm = resolvePcCafCandidates('dm', AnimState.REST, 1, '');
  assert.ok(restClipsDm.includes('objects/pc/lm/animation/lm_ridle_001_loop.caf'), 'Asmodian male falls back to lm_ridle_001_loop.caf');
  const extrasCss = fs.readFileSync(path.join(SRC_ROOT, 'frontend/css/modules/mobile-aion-hud-extras.css'), 'utf8');
  assert.match(extrasCss, /@media \(max-width: 560px\) and \(orientation: portrait\)/);
  assert.match(extrasCss, /flex-direction:\s*column-reverse/);

  const { GraphicsProfileManager } = await import(toUrl('frontend/js/config/GraphicsProfileManager.js'));
  const gpm = new GraphicsProfileManager();
  gpm.webSettings.renderScale = 1.25;
  const mockScene = { backend: { type: 'webgl2' }, renderScale: 1.0, setRenderScale(v) { this.renderScale = v; }, setGraphicsQuality() {} };
  gpm.applyToScene(mockScene);
  assert.equal(mockScene.renderScale, 1.0);
  assert.equal(mockScene._requestedRenderScale, 1.25, 'applyToScene preserves un-clamped _requestedRenderScale');

  const decSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/wasm/WasmAssetDecoders.js'), 'utf8');
  assert.match(decSrc, /findMatch\(diffStemFull \+ '_glow\.dds', true\)/);
  const stgSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/app/StageTransitionController.js'), 'utf8');
  assert.match(stgSrc, /ev\?\.senderObjectId/);
  const hkSrc2 = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/ui/hud/InWorldHotkeyController.js'), 'utf8');
  assert.match(hkSrc2, /sendEmotion\?\.\(wantRest \? 2 : 3, 0\)/);
  assert.match(hkSrc2, /sendEmotion\?\.\(wantCombat \? 38 : 39, 0\)/);
  const remSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/scene/subsystems/SceneRemoteEntities.js'), 'utf8');
  assert.match(remSrc, /filter\(\(x\) => \(Number\(x\?\.itemId\) \|\| 0\) > 0\)/);
  const modeSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/ui/mobile/MobileHudModeManager.js'), 'utf8');
  assert.match(modeSrc, /const fitInFooter = gap >= 210/);
  assert.match(modeSrc, /if \(this\.cryUi\?._mobileHud\)/);

  const iconEl = { dataset: { mobIconSig: 'old', mobIconLoaded: '1' }, style: { backgroundImage: 'url("old.png")' } };
  await hydrateMobileGameIcon({ resolveIconDataUrlAsync: async () => null }, iconEl, ['missing_icon']);
  assert.equal(iconEl.style.backgroundImage, '', 'stale mobile icon cleared when new icon resolves null');
  assert.equal(iconEl.dataset.mobIconLoaded, '');

  const sceneSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/scene/AionScene.js'), 'utf8');
  assert.match(sceneSrc, /_requestedRenderScale/);
  const hkSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/ui/hud/InWorldHotkeyController.js'), 'utf8');
  assert.match(hkSrc, /e\.code === 'Comma' && !e\.shiftKey/);
  assert.match(hkSrc, /_toggleRestStance\(\)/);
  const mobDlgSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/ui/mobile/MobileDialogAdapter.js'), 'utf8');
  assert.match(mobDlgSrc, /\.aion-mob-drawer-backdrop/);
  const colorSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/ui/dialogs/OptionsColorPanel.js'), 'utf8');
  assert.match(colorSrc, /commitPreview:/);
});

test('Phase 23c: MapRadarWidget inflight multi-zone switch avoids microtask loop and portrait CSS clears mini-chat overlap', async () => {
  const toUrl = (rel) => 'file://' + path.join(SRC_ROOT, rel).replace(/\\/g, '/');
  const { MapRadarWidget } = await import(toUrl('frontend/js/ui/MapRadarWidget.js'));

  let releaseLoad = null;
  let loadCalls = 0;
  const radar = new MapRadarWidget({
    lookupZoneMap: (id) => (id === 110010000 || id === 'lc1' ? { name: 'lc1', worldWidth: 3072, worldHeight: 3072, offsetX: 1200, offsetY: 1200, mapWidth: 639, mapHeight: 639 } : null),
    locateAndMountMissingPaks: async () => {
      loadCalls++;
      await new Promise((r) => { releaseLoad = r; });
    },
    listEntries: () => [],
    loadDdsFromPakAsync: async () => null
  });
  radar.currentWorldId = 210010000;
  radar.currentLevelName = 'lf1';
  radar.currentZoneName = 'Poeta';
  radar._putZoneCache(210010000, { worldId: 210010000, levelName: 'lf1', canvas: { _isVirtual: true }, width: 512, height: 512 });

  let renderCount = 0;
  const origRender = radar.renderRadarFrame.bind(radar);
  radar.renderRadarFrame = (args) => {
    renderCount++;
    if (renderCount > 10) throw new Error('Infinite renderRadarFrame microtask loop detected');
    return origRender(args);
  };

  const fakeCtx = { clearRect() {}, save() {}, restore() {}, fillRect() {}, strokeRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, arc() {}, closePath() {}, fill() {}, stroke() {}, drawImage() {}, fillText() {}, strokeText() {}, measureText: () => ({ width: 20 }) };
  const fakeCanvas = { width: 512, height: 512, getContext: () => fakeCtx };
  const fakeHost = { querySelector: () => fakeCanvas, appendChild() {} };
  const prevDoc = globalThis.document;
  globalThis.document = { createElement: () => fakeCanvas };
  try {
    radar.toggleFullMap(true, { worldId: 110010000, levelName: 'lc1', zoneName: 'Sanctum', hostEl: fakeHost, infoEl: { textContent: '' } });
    radar.renderRadarFrame({ worldId: 210010000, levelName: 'lf1', playerPos: [844, 119, -1240], playerYawDeg: 0, entities: [] });
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(renderCount, 1, 'Inflight zone switch must not spin in microtask recursion');
    assert.equal(radar.currentZoneName, 'Poeta', 'Viewing another zone preserves player currentZoneName');
    assert.equal(radar.fullMapZoneName, 'Sanctum', 'fullMapZoneName tracks selected map zone');
    assert.equal(loadCalls >= 1, true);
    releaseLoad?.();
    await new Promise((r) => setTimeout(r, 35));
    assert.ok(renderCount <= 3, `Expected single post-load repaint, got ${renderCount}`);
    radar.toggleFullMap(false);
    assert.equal(radar.fullMapZoneName, '');
  } finally {
    globalThis.document = prevDoc;
  }

  const parityCss = fs.readFileSync(path.join(SRC_ROOT, 'frontend/css/modules/cry-xml-ui-parity.css'), 'utf8');
  assert.match(parityCss, /#aion-mobile-hud-root\.is-portrait\s+\.aion-mob-bottom-center:not\(\[data-mob-moved="1"\]\)/);
  assert.match(parityCss, /bottom:\s*calc\(258px\s*\+\s*var\(--safe-area-bottom\)\)\s*!important;/);
  assert.match(parityCss, /left:\s*calc\(64px\s*\+\s*var\(--safe-area-left\)\)\s*!important;/);
  assert.doesNotMatch(parityCss, /@keyframes\s+aionVfxWindowOpen\s*\{\s*from\s*\{\s*opacity:\s*0;/);
});
