// Documentos-Ferramentas-Utilidades/testes/native_xml_hud_parity.test.js
// Regression suite for Aion Classic 5.0 Native Desktop HUD/UI XML & Asset Parity:
// fontshader.xml, preset-vs-child-skin priority (v3_hud_radar), state="back" filtering,
// circular conic flygauge masking, dialog-local coordinates, zero duplicate DOM IDs,
// Version.dll InventoryFitGrid, and collision-free responsive Desktop HUD scaling.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  collectWidgetStateSkins,
  shouldPreferPresetOverChildSkin,
  resolveFontShaderStyle
} from '../../Código Fonte - Aion Web Port/frontend/js/ui/pak/PakStylePrimitives.js';
import { CryUiRenderer } from '../../Código Fonte - Aion Web Port/frontend/js/ui/CryUiRenderer.js';
import { computeDesktopHudScale } from '../../Código Fonte - Aion Web Port/frontend/js/ui/hud/DesktopHudReflowHelper.js';
import { computeInventoryFitGridLayout } from '../../Código Fonte - Aion Web Port/frontend/js/ui/dialogs/NativeInventoryAndProfileHelper.js';
import { resolveBraStringtableFixup } from '../../Código Fonte - Aion Web Port/frontend/js/ui/l10n/BraStringtableFixups.js';
import { populateOptionsKeymapAndPolish } from '../../Código Fonte - Aion Web Port/frontend/js/ui/dialogs/OptionsColorPanel.js';
import { gamePacketHandlerMethods } from '../../Código Fonte - Aion Web Port/frontend/js/net/protocol/GamePacketHandlers.js';
import { XmlTooltipManager } from '../../Código Fonte - Aion Web Port/frontend/js/ui/XmlTooltipManager.js';
import { detectPlatformRuntime, PlatformRuntime } from '../../Código Fonte - Aion Web Port/frontend/js/platform/PlatformRuntimeDetector.js';
import { scenePhysicsMovementMethods } from '../../Código Fonte - Aion Web Port/frontend/js/scene/subsystems/ScenePhysicsMovement.js';
import { populateProfileCombatTalent, openDetailedAttributesModal } from '../../Código Fonte - Aion Web Port/frontend/js/ui/dialogs/ProfileTabsRenderer.js';

function createMiniDom() {
  const byId = new Map();
  const makeEl = (tagName) => {
    const el = {
      tagName: String(tagName || 'div').toUpperCase(),
      _id: '',
      className: '',
      dataset: {},
      style: {},
      children: [],
      parentNode: null,
      textContent: '',
      title: '',
      classList: {
        _set: new Set(),
        add(...cls) { cls.forEach((c) => this._set.add(c)); },
        remove(...cls) { cls.forEach((c) => this._set.delete(c)); },
        toggle(c, force) {
          const on = force === undefined ? !this._set.has(c) : Boolean(force);
          if (on) this._set.add(c);
          else this._set.delete(c);
          return on;
        },
        contains(c) { return this._set.has(c); }
      },
      addEventListener() {},
      appendChild(child) {
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      querySelector(sel) {
        if (sel === '.cry-ui-xml-gauge-fill') {
          return this.children.find((c) => c.className.includes('cry-ui-xml-gauge-fill')) || null;
        }
        if (sel === '.cry-ui-widget-text') {
          return this.children.find((c) => c.className.includes('cry-ui-widget-text')) || null;
        }
        return null;
      }
    };
    Object.defineProperty(el, 'id', {
      get() { return el._id; },
      set(val) {
        if (el._id && byId.get(el._id) === el) byId.delete(el._id);
        el._id = String(val || '');
        if (el._id && !byId.has(el._id)) byId.set(el._id, el);
      }
    });
    return el;
  };
  return {
    createElement: makeEl,
    getElementById: (id) => byId.get(id) || null
  };
}

test('Native XML HUD Parity — 1. Preset vs Child Skin Priority fixes radar_bg (v3_hud_radar 326x331 vs v3_hud_radar_wnd 238x238)', () => {
  const mockRenderer = {
    skins: new Map([
      ['v3_hud_radar', { srcW: 326, srcH: 331 }],
      ['v3_hud_radar_wnd', { srcW: 238, srcH: 238 }]
    ]),
    presets: new Map([
      ['v3_hud_radar', { states: { normal: 'v3_hud_radar' } }]
    ]),
    _resolvePresetSkin(name) {
      return this.presets.get(name)?.states?.normal || null;
    }
  };
  assert.equal(
    shouldPreferPresetOverChildSkin(mockRenderer, 'v3_hud_radar', 'v3_hud_radar_wnd', 326, 331, 'image'),
    true,
    'radar_bg must prefer 326x331 v3_hud_radar preset over 238x238 v3_hud_radar_wnd child skin'
  );
  assert.equal(
    shouldPreferPresetOverChildSkin(mockRenderer, null, 'v3_hud_radar_wnd', 238, 238, 'image'),
    false,
    'radar_wnd without preset must render its child skin v3_hud_radar_wnd'
  );
});

test('Native XML HUD Parity — 2. collectWidgetStateSkins ignores state="back" damage overlay and preserves state 0/1 Sun/Moon', () => {
  const portraitNode = {
    tag: 'Widget',
    attrs: { name: 'portrait', type: '3dview' },
    children: [{ tag: 'Skin', attrs: { state: 'back', name: 'v4_pc_damage_s1' } }]
  };
  const pRes = collectWidgetStateSkins(portraitNode);
  assert.equal(pRes.defaultSkin, null, 'state="back" damage skin must not become default portrait background');
  assert.equal(pRes.stateSkins.back, 'v4_pc_damage_s1');

  const timeNoticeNode = {
    tag: 'Widget',
    attrs: { name: 'time_notice', type: 'static' },
    children: [
      { tag: 'Skin', attrs: { state: '0', name: 'v3_hud_map_sun' } },
      { tag: 'Skin', attrs: { state: '1', name: 'v3_hud_map_moon' } }
    ]
  };
  const tRes = collectWidgetStateSkins(timeNoticeNode);
  assert.equal(tRes.defaultSkin, 'v3_hud_map_sun', 'state="0" must be initial default skin');
  assert.equal(tRes.stateSkins['0'], 'v3_hud_map_sun');
  assert.equal(tRes.stateSkins['1'], 'v3_hud_map_moon');
});

test('Native XML HUD Parity — 3. fonts/fontshader.xml maps UI text to Vera/AionUiSans and quest titles to HanSrf', () => {
  const renderer = new CryUiRenderer({ rootEl: null });
  renderer._collectFontShaders({
    tag: 'fontshaders',
    children: [
      {
        tag: 'fontshader',
        attrs: { name: 'v3_button' },
        children: [
          { tag: 'font', attrs: { name: 'Vera', logical_size: '14', color: '0.9,0.92,0.95,1.0', over: '1.0,1.0,1.0,1.0', shadow: 'True' } }
        ]
      },
      {
        tag: 'fontshader',
        attrs: { name: 'v3_quest_title' },
        children: [
          { tag: 'font', attrs: { name: 'HanSrf', logical_size: '15' } }
        ]
      }
    ]
  });
  assert.equal(renderer.fontShaders.size, 2);
  const btnStyle = resolveFontShaderStyle(renderer, { font: 'v3_button' }, 1.0);
  assert.ok(btnStyle.fontStack.includes('AionUiSans'), 'Vera fontshader must resolve to AionUiSans stack');
  assert.equal(btnStyle.fontSize, 14);
  assert.ok(btnStyle.textShadow.length > 0, 'Shadow from fontshader.xml must produce CSS textShadow');

  const questStyle = resolveFontShaderStyle(renderer, { font: 'v3_quest_title' }, 1.0);
  assert.ok(questStyle.fontStack.includes('AionHanSrf'), 'HanSrf fontshader must resolve to AionHanSrf stack');
});

test('Native XML HUD Parity — 4. setGaugeValue uses circular conic mask on flygauge and inset clipPath on linear gauges', () => {
  const prevDoc = globalThis.document;
  globalThis.document = createMiniDom();
  try {
    const renderer = new CryUiRenderer({ rootEl: null });

    const flyWrap = document.createElement('div');
    flyWrap.dataset.xmlKind = 'flygauge';
    flyWrap.dataset.xmlWidget = 'fly_gauge01';
    flyWrap.dataset.gaugeAlign = 'circle';
    const flyFill = document.createElement('div');
    flyFill.className = 'cry-ui-xml-gauge-fill';
    flyWrap.appendChild(flyFill);

    renderer.setGaugeValue(flyWrap, 0.75, null);
    assert.equal(flyFill.style.clipPath, 'none');
    assert.match(flyFill.style.maskImage, /conic-gradient\(from 0deg, #000 0deg 270\.0deg, transparent 270\.0deg 360deg\)/);

    const hpWrap = document.createElement('div');
    hpWrap.dataset.xmlKind = 'gauge';
    hpWrap.dataset.xmlWidget = 'hp_gauge';
    hpWrap.dataset.gaugeAlign = 'left';
    const hpFill = document.createElement('div');
    hpFill.className = 'cry-ui-xml-gauge-fill';
    hpWrap.appendChild(hpFill);

    renderer.setGaugeValue(hpWrap, 0.5, '500/1000');
    assert.equal(hpFill.style.clipPath, 'inset(0 50.00% 0 0)');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Native XML HUD Parity — 5. localCoords dialog mounting preserves exact 1:1 XML coords & zero duplicate DOM IDs', () => {
  const prevDoc = globalThis.document;
  globalThis.document = createMiniDom();
  try {
    const renderer = new CryUiRenderer({ rootEl: null });
    const makeDlg = (name) => ({
      tag: 'Dialog',
      attrs: { name, frame: '4,5,384,102' },
      children: [
        { tag: 'Widget', attrs: { name: 'hp_gauge', type: 'gauge', frame: '111,33,240,17' } },
        { tag: 'Widget', attrs: { name: 'level', type: 'static', frame: '4,41,20,20' } }
      ]
    });

    const usedIds = new Set();
    const res1 = renderer.resolveDialogLayout(makeDlg('basic_status_dialog'), 1920, 1080, { localCoords: true });
    assert.equal(res1.dialogRect.localCoords, true);
    assert.equal(res1.dialogRect.refW, 384);
    assert.equal(res1.dialogRect.refH, 102);
    const hpItem = res1.items.find((i) => i.name === 'hp_gauge');
    assert.equal(hpItem.x, 111);
    assert.equal(hpItem.y, 33);

    const c1 = document.createElement('div');
    const c2 = document.createElement('div');
    const w1 = renderer._mountResolvedDialogItems(c1, res1.items, { dialogName: 'basic_status_dialog', usedIds });
    const res2 = renderer.resolveDialogLayout(makeDlg('target_dialog'), 1920, 1080, { localCoords: true });
    const w2 = renderer._mountResolvedDialogItems(c2, res2.items, { dialogName: 'target_dialog', usedIds });

    assert.equal(w1.get('hp_gauge').id, 'cry-ui-hp_gauge');
    assert.equal(w2.get('hp_gauge').id, 'cry-ui-target_dialog__hp_gauge');
    assert.notEqual(w1.get('level').id, w2.get('level').id, 'No duplicate DOM IDs allowed across HUD dialogs');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Native XML HUD Parity — 6. Version.dll InventoryFitGrid & Desktop HUD scale stay exact across capacities & resolutions', () => {
  const fit27 = computeInventoryFitGridLayout(27);
  assert.equal(fit27.unlockedRows, 3);
  assert.equal(fit27.hasExtend, true);
  assert.equal(fit27.needsScroll, false);
  assert.equal(fit27.extendY, 130);

  const fit135 = computeInventoryFitGridLayout(135);
  assert.equal(fit135.unlockedRows, 15);
  assert.equal(fit135.hasExtend, false);
  assert.equal(fit135.needsScroll, true);

  assert.equal(computeDesktopHudScale(1920, 1080, 1.0), 1.0, '1920x1080 must render at crisp 1:1 native XML pixel scale');
  const s720 = computeDesktopHudScale(1280, 720, 1.0);
  assert.ok(s720 > 0.85 && s720 < 1.0, `1280x720 must gently scale (${s720}) so Status+Quickbar+Start never collide`);
});

test('Native XML HUD Parity — 7. BraStringtableFixups repairs shifted BRA IDs, leaves ENG intact & silences chat tab placeholders', () => {
  assert.equal(resolveBraStringtableFixup('STR_DLG_START_MENU_SPECIAL_CRAFT', 'bra'), 'Bigorna de Siel');
  assert.equal(resolveBraStringtableFixup('STR_VENDOR_WORLD_DIALOG__TITLE', 'BRA'), 'Leilão Global');
  assert.equal(resolveBraStringtableFixup('STR_EQUIPMENT_CHANGE_DIALOG', 'bra'), 'Conjuntos de Equipamento');
  assert.equal(resolveBraStringtableFixup('STR_LOBBY_CREATE_DESCRIPTION_PRESET_01', 'bra'), 'Recomendados');
  assert.equal(resolveBraStringtableFixup('STR_DLG_START_MENU_SPECIAL_CRAFT', 'ENG'), null, 'ENG language must not receive BRA fixups');

  const renderer = new CryUiRenderer({
    rootEl: null,
    wasmClient: {
      clientConfig: { activeLanguage: 'bra' },
      lookupString: (k) => (k === 'STR_TEST_HYPHEN' ? 'Janela de bate -papo e palavra -chave' : k)
    }
  });
  assert.equal(renderer.tr('STR_CHAT_DIALOG__CHAT_TABFRAME_CH_TAB_1'), '');
  assert.equal(renderer.tr('STR_DLG_START_MENU_SPECIAL_CRAFT'), 'Bigorna de Siel');
  assert.equal(renderer.tr('STR_TEST_HYPHEN'), 'Janela de bate-papo e palavra-chave');
});

test('Native XML HUD Parity — 8. SM_SYSTEM_MESSAGE substitutes %0/[%0] params and cleans omitted resource placeholder', () => {
  const received = [];
  const mockClient = {
    ...gamePacketHandlerMethods,
    wasm: {
      gameDecryptServerPacket: () => ({
        ok: true,
        event: { type: 'SM_SYSTEM_MESSAGE', msgId: 1300051, params: [] }
      }),
      lookupStringById: (id) => (id === 1300051 ? 'Você não tem %0 suficiente para usar a habilidade.' : (id === 9001 ? 'HP' : '')),
      lookupString: (s) => s,
      fixupText: (s) => s
    },
    onChatMessage: (m) => received.push(m)
  };
  mockClient._handleGamePacket(new Uint8Array([1, 2]));
  assert.equal(received[0].message, 'Você não tem MP suficiente para usar a habilidade.');

  mockClient.wasm.gameDecryptServerPacket = () => ({
    ok: true,
    event: { type: 'SM_SYSTEM_MESSAGE', msgId: 1300051, params: [{ descId: 9001 }] }
  });
  mockClient._handleGamePacket(new Uint8Array([1, 2]));
  assert.equal(received[1].message, 'Você não tem HP suficiente para usar a habilidade.');
});

test('Native XML HUD Parity — 9. Options Key Mapping populates all 33 Aion Classic bindings cleanly', () => {
  const prevDoc = globalThis.document;
  globalThis.document = createMiniDom();
  try {
    const kmHost = document.createElement('div');
    const colTitle = document.createElement('div');
    const colKey = document.createElement('div');
    const colHot = document.createElement('div');
    const colHotEx = document.createElement('div');
    const keyInfo = document.createElement('div');
    const widgets = new Map([
      ['keymap_list', kmHost],
      ['col_title', colTitle],
      ['col_key', colKey],
      ['col_hotkey', colHot],
      ['col_hotkey_ex', colHotEx],
      ['key_info', keyInfo]
    ]);
    populateOptionsKeymapAndPolish({ widgets, dialogRect: { scale: 1 } }, true, '"AionUiSans", sans-serif');
    assert.equal(kmHost.children.length, 33, 'All 33 Aion Classic keybindings must render in keymap_list');
    assert.equal(colTitle.children[0].textContent, 'Categoria');
    assert.equal(colKey.children[0].textContent, 'Ação');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Native XML HUD Parity — 10. XmlTooltipManager resolves chainCategory to localized skill name instead of raw WFK_* ID', () => {
  const prevDoc = globalThis.document;
  const miniDoc = createMiniDom();
  miniDoc.body = miniDoc.createElement('body');
  globalThis.document = miniDoc;
  try {
    const collectText = (node) => [node.textContent || '', ...(node.children || []).map(collectText)].join(' ');
    const mgr = new XmlTooltipManager({
      wasm: {
        clientConfig: { activeLanguage: 'bra' },
        lookupSkillById: (id) => (id === 701
          ? { skillId: 701, desc: 'STR_SK_701', name: 'Ferocious_Strike', chainCategory: 'WFK_ChainE_1th' }
          : { skillId: 702, desc: 'STR_SK_702', name: 'Robust_Blow' }),
        lookupString: (k) => (k === 'STR_SK_701' ? 'Golpe Feroz I' : (k === 'STR_SK_702' ? 'Golpe Robusto I' : '')),
        chainQueryNext: (cat) => (cat === 'WFK_ChainE_1th' ? [{ skillId: 702, name: 'Robust_Blow' }] : [])
      },
      protocol: { selectedChar: { classId: 1 } },
      _cleanDisplayText: (s) => String(s || '').trim()
    });
    mgr.showSkillTooltip({ skillId: 701, label: 'Golpe Feroz I' }, 100, 100);
    const rendered = collectText(mgr.primaryEl);
    assert.ok(rendered.includes('Golpe Robusto I'), `Expected localized chain skill name in tooltip, got: ${rendered}`);
    assert.ok(!rendered.includes('WFK_ChainE_1th'), `Raw internal chain ID must not leak into tooltip: ${rendered}`);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Native XML HUD Parity — 11. PlatformRuntimeDetector normalizes mobile-web, mobile_web, mobile and ?mobile=1 aliases', () => {
  const baseEnv = (search) => ({
    window: { innerWidth: 844, innerHeight: 390, self: {}, top: {} },
    navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0', maxTouchPoints: 0 },
    location: { hostname: 'localhost', href: `http://localhost:3001/${search}`, search }
  });
  for (const q of ['?platform=mobile-web', '?platform=mobile_web', '?platform=mobile', '?mobile=1']) {
    const info = detectPlatformRuntime(baseEnv(q));
    assert.equal(info.runtime, PlatformRuntime.MOBILE_WEB, `Query ${q} must resolve to mobile-web`);
    assert.equal(info.isMobile, true, `Query ${q} must flag isMobile=true`);
    assert.equal(info.recommendedL10n, 'MOB', `Query ${q} must recommend MOB L10N`);
  }
  const desk = detectPlatformRuntime(baseEnv(''));
  assert.equal(desk.runtime, PlatformRuntime.DESKTOP_WEB);
  assert.equal(desk.isDesktop, true);
});

test('Native XML HUD Parity — 12. ScenePhysicsMovement skips PE_LIVING self-capsule on downward raycasts and blocks shin-height balustrade vaulting', () => {
  const livingId = 65535;
  const mockScene = {
    ...scenePhysicsMovementMethods,
    engineMode: 'WASM_CRYENGINE',
    hasInputFocus: () => true,
    _isWasmCameraLocked: () => false,
    activeKeys: new Set(['KeyW']),
    activeButtons: new Set(),
    charPos: [1342.97, 569.04, -1510.18],
    charRotY: 0,
    azimuth: 186,
    moveSpeed: 6.0,
    _flyMode: 0,
    _livingEntityId: livingId,
    decalManager: { removeDecal() {} },
    worldStreamer: { sampleHeight: () => 0, updatePhysicsAround() {} },
    wasmClient: {
      initialized: true,
      updateInput: () => ({ moveX: 0, moveZ: 0, summary: 'IDLE' }),
      hasLivingPlayer: () => true,
      getPhysicsEntityCount: () => 12,
      // Grounded stuck against a low 0.5m stone balustrade wall while PE_LIVING capsule overlaps ray origin
      stepLivingPlayer: () => ({ entityId: livingId, pos: [1342.97, 569.04, -1510.18], vel: [0, 0, 0], groundHeight: 569.04, bFlying: false }),
      raycastWorld: (orig, dir) => {
        // Horizontal shin-level probe at +0.45m hits solid stone balustrade wall
        if (Math.abs(dir[1]) < 0.01 && orig[1] < 569.7) {
          return { hit: true, isTerrain: false, entityId: 1129, distance: 0.4, hitPos: [orig[0], orig[1], orig[2] + 0.4], hitNormal: [0, 0, -1], label: 'bu_l_re_entrance_01c.cgf' };
        }
        // Downward probe initially hits PE_LIVING self-capsule top at prevY + 1.46m (must be skipped!)
        if (dir[1] < -0.5 && orig[1] > 569.3) {
          return { hit: true, isTerrain: false, entityId: livingId, distance: 0.1, hitPos: [orig[0], 570.50, orig[2]], hitNormal: [0, 1, 0], label: 'StaticEntity' };
        }
        return { hit: false };
      },
      setLivingPlayerPos: () => {}
    }
  };
  for (let i = 0; i < 10; i++) mockScene._updateSimulation(1 / 60);
  assert.ok(Math.abs(mockScene.charPos[1] - 569.04) < 0.05, `Character must NEVER self-rocket upward; got Y=${mockScene.charPos[1]}`);

  // Also verify _raycastEnvSkipDynamic skips entityId === livingId and finds real floor underneath
  let calls = 0;
  mockScene.wasmClient.raycastWorld = (orig) => {
    calls++;
    if (calls === 1) return { hit: true, isTerrain: false, entityId: livingId, distance: 0.1, hitPos: [orig[0], 570.5, orig[2]], hitNormal: [0, 1, 0], label: 'StaticEntity' };
    return { hit: true, isTerrain: false, entityId: 1132, distance: 1.5, hitPos: [orig[0], 569.04, orig[2]], hitNormal: [0, 1, 0], label: 'bu_l_re_entrance_01b.cgf' };
  };
  const envHit = mockScene._raycastEnvSkipDynamic([1342.97, 570.6, -1510.18], [0, -1, 0], 5.0, livingId);
  assert.equal(envHit.entityId, 1132);
  assert.equal(envHit.hitPos[1], 569.04);
});

test('Native XML HUD Parity — 13. ProfileTabsRenderer formats attackRange in meters/mm and pads Talento de Combate', () => {
  const prevDoc = globalThis.document;
  const miniDoc = createMiniDom();
  globalThis.document = miniDoc;
  try {
    const lblSpan = miniDoc.createElement('span');
    lblSpan.className = 'cry-ui-widget-text';
    lblSpan.textContent = 'Talento de Combate';
    const leftHeader = miniDoc.createElement('div');
    leftHeader.appendChild(lblSpan);
    leftHeader.querySelectorAll = () => [lblSpan];
    const combatEl = miniDoc.createElement('div');
    populateProfileCombatTalent(
      { _setStaticWidgetText: () => {} },
      { widgets: new Map([['status_left_page0', leftHeader], ['combat', combatEl]]) },
      { combatTalent: 3694 },
      true
    );
    assert.equal(lblSpan.style.paddingRight, '56px', 'Already-localized Talento de Combate label must still get right padding');

    const collectText = (n) => [n.textContent || '', ...(n.children || []).map(collectText)].join(' ');
    const runAttrs = (attackRange) => {
      const host = miniDoc.createElement('div');
      const rec = { el: miniDoc.createElement('div'), widgets: new Map([['status_page_grid', host]]), bodyHost: host, isPakXml: true };
      openDetailedAttributesModal(
        {
          _gameplayWindows: new Map(),
          _cleanDisplayText: (s) => s || '',
          tr: () => '',
          _createPakDialogWindow: () => rec,
          _clearDialogHost: () => { host.children = []; }
        },
        { attackRange },
        {},
        true
      );
      return collectText(host);
    };
    assert.ok(runAttrs(1.5).includes('1.5m'), 'Meter attackRange (1.5) must format as 1.5m instead of 0.0m');
    assert.ok(runAttrs(2000).includes('2.0m'), 'Millimeter attackRange (2000) must format as 2.0m');
  } finally {
    globalThis.document = prevDoc;
  }
});
