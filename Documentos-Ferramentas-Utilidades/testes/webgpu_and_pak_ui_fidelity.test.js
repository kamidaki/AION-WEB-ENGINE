// Documentos-Ferramentas-Utilidades/testes/webgpu_and_pak_ui_fidelity.test.js
// Regression test suite covering WebGPU/WebGL 2 rendering parity, 3D skinned character fidelity,
// upright lobby/create animation selection, and 100% PAK-driven CryEngine UI dialogs & hotkeys.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Mat4 } from '../../Código Fonte - Aion Web Port/frontend/js/scene/Math3D.js';
import { WebGPUBackend } from '../../Código Fonte - Aion Web Port/frontend/js/ral/WebGPUBackend.js';
import { AnimState, resolvePcCafCandidates } from '../../Código Fonte - Aion Web Port/frontend/js/scene/AnimationController.js';
import { CryUiRenderer } from '../../Código Fonte - Aion Web Port/frontend/js/ui/CryUiRenderer.js';
import {
  buildXmlDialogWindow,
  resolveDialogClientOffset,
  renderTiledNineSlice
} from '../../Código Fonte - Aion Web Port/frontend/js/ui/CryPakDialogChrome.js';
import { readCssBundle, readJsModuleTree } from './_modular_source_helper.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(__dirname, '../../Código Fonte - Aion Web Port/frontend');

function readFrontend(relPath) {
  const full = path.join(FRONTEND_DIR, relPath);
  if (relPath.endsWith('.css')) return readCssBundle(full);
  if (relPath.endsWith('.js')) return readJsModuleTree(full);
  return fs.readFileSync(full, 'utf8');
}

function createMockElement(tagName = 'div') {
  const listeners = new Map();
  const children = [];
  const classSet = new Set();
  const attrs = new Map();
  const el = {
    tagName: String(tagName).toUpperCase(),
    id: '',
    type: '',
    value: '',
    checked: false,
    title: '',
    placeholder: '',
    tabIndex: 0,
    style: {},
    dataset: {},
    parentNode: null,
    children,
    options: [],
    _text: '',
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v ?? ''); },
    get innerHTML() { return this._text; },
    set innerHTML(v) {
      this._text = String(v ?? '');
      if (this._text === '') {
        for (const ch of children) ch.parentNode = null;
        children.length = 0;
      }
    },
    get className() { return [...classSet].join(' '); },
    set className(v) {
      classSet.clear();
      for (const tok of String(v || '').split(/\s+/).filter(Boolean)) classSet.add(tok);
    },
    classList: {
      add: (...cls) => cls.forEach((c) => c && classSet.add(c)),
      remove: (...cls) => cls.forEach((c) => classSet.delete(c)),
      contains: (c) => classSet.has(c),
      toggle: (c, force) => {
        const has = classSet.has(c);
        const next = force !== undefined ? Boolean(force) : !has;
        if (next) classSet.add(c);
        else classSet.delete(c);
        return next;
      }
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode && child.parentNode !== this) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      child.parentNode = this;
      children.push(child);
      if (this.tagName === 'SELECT' && child.tagName === 'OPTION') {
        this.options.push(child);
      }
      return child;
    },
    removeChild(child) {
      const idx = children.indexOf(child);
      if (idx >= 0) children.splice(idx, 1);
      if (child) child.parentNode = null;
      return child;
    },
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    addEventListener(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    removeEventListener(ev, fn) {
      const arr = listeners.get(ev);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev) {
      const arr = listeners.get(ev.type) || [];
      for (const fn of [...arr]) fn(ev);
    },
    click() {
      this.dispatchEvent({ type: 'click', target: this, stopPropagation() {}, preventDefault() {} });
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: parseFloat(this.style.width) || 100, height: parseFloat(this.style.height) || 30 };
    },
    getContext() {
      return {
        imageSmoothingEnabled: true,
        clearRect() {},
        fillRect() {},
        drawImage() {},
        putImageData() {},
        beginPath() {},
        arc() {},
        clip() {},
        moveTo() {},
        lineTo() {},
        closePath() {},
        fill() {},
        stroke() {},
        save() {},
        restore() {},
        translate() {},
        rotate() {},
        fillText() {}
      };
    },
    toDataURL() { return 'data:image/png;base64,iVBORw0KGgo='; },
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (matchesSel(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    },
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
  };
  return el;
}

function matchesSel(el, sel) {
  if (!el || !sel) return false;
  for (const part of String(sel).split(',').map((s) => s.trim())) {
    if (part.startsWith('#') && el.id === part.slice(1)) return true;
    if (part.startsWith('.') && el.classList?.contains?.(part.slice(1))) return true;
    const attrM = /^\[([^=\]]+)="([^"]+)"\]$/.exec(part);
    if (attrM && el.getAttribute?.(attrM[1]) === attrM[2]) return true;
    if (el.tagName === part.toUpperCase()) return true;
  }
  return false;
}

function installMockDom() {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const body = createMockElement('body');
  const winListeners = new Map();
  const doc = {
    body,
    documentElement: { clientWidth: 1280, clientHeight: 720 },
    createElement: (tag) => createMockElement(tag),
    getElementById: (id) => {
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (ch.id === id) return ch;
          const found = walk(ch);
          if (found) return found;
        }
        return null;
      };
      return walk(body);
    },
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    querySelector: (sel) => body.querySelector(sel)
  };
  const win = {
    innerWidth: 1280,
    innerHeight: 720,
    addEventListener(ev, fn) {
      if (!winListeners.has(ev)) winListeners.set(ev, []);
      winListeners.get(ev).push(fn);
    },
    removeEventListener(ev, fn) {
      const arr = winListeners.get(ev);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchKeyDown(code, opts = {}) {
      const ev = {
        type: 'keydown',
        code,
        key: opts.key || code,
        shiftKey: Boolean(opts.shiftKey),
        ctrlKey: Boolean(opts.ctrlKey),
        altKey: Boolean(opts.altKey),
        target: opts.target || { tagName: 'CANVAS' },
        preventDefault() {},
        stopPropagation() {}
      };
      for (const fn of [...(winListeners.get('keydown') || [])]) fn(ev);
    }
  };
  globalThis.window = win;
  globalThis.document = doc;
  return () => {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  };
}

test('1. Math3D — perspective [0,1] vs [-1,1] NDC depth & polymorphic unprojectRay parity', () => {
  const fovy = Math.PI / 3;
  const aspect = 16 / 9;
  const near = 0.25;
  const far = 500.0;

  const projGl = new Float32Array(16);
  const projGpu = new Float32Array(16);
  Mat4.perspective(projGl, fovy, aspect, near, far, false);
  Mat4.perspective(projGpu, fovy, aspect, near, far, true);

  // Project a point at z = -near and z = -far (right-handed camera space)
  const projZ = (m, z) => (m[10] * z + m[14]) / (m[11] * z + m[15]);
  assert.ok(Math.abs(projZ(projGl, -near) - (-1.0)) < 1e-5, 'WebGL2 near plane must map to NDC z = -1');
  assert.ok(Math.abs(projZ(projGl, -far) - 1.0) < 1e-5, 'WebGL2 far plane must map to NDC z = +1');
  assert.ok(Math.abs(projZ(projGpu, -near) - 0.0) < 1e-5, 'WebGPU near plane must map to NDC z = 0');
  assert.ok(Math.abs(projZ(projGpu, -far) - 1.0) < 1e-5, 'WebGPU far plane must map to NDC z = +1');

  // Verify unprojectRay produces identical world ray for both backends (and supports 3..7 arg calls)
  const view = new Float32Array(16);
  Mat4.lookAt(view, [0, 5, 12], [0, 1, 0], [0, 1, 0]);
  const vpGl = new Float32Array(16);
  const vpGpu = new Float32Array(16);
  Mat4.multiply(vpGl, projGl, view);
  Mat4.multiply(vpGpu, projGpu, view);

  const rayGl = Mat4.unprojectRay(0.25, -0.15, vpGl, false);
  const rayGpu = Mat4.unprojectRay(0.25, -0.15, vpGpu, true);
  for (let i = 0; i < 3; i++) {
    assert.ok(Math.abs(rayGl.origin[i] - rayGpu.origin[i]) < 1e-3, `Ray origin[${i}] mismatch between GL2 and WebGPU`);
    assert.ok(Math.abs(rayGl.dir[i] - rayGpu.dir[i]) < 1e-3, `Ray dir[${i}] mismatch between GL2 and WebGPU`);
  }

  // 7-arg signature compatibility: (screenX, screenY, width, height, viewProj, cameraEye, zeroToOneDepth)
  const ray7 = Mat4.unprojectRay(800, 414, 1280, 720, vpGpu, [0, 5, 12], true);
  assert.ok(ray7 && Number.isFinite(ray7.dir[0]) && Number.isFinite(ray7.dir[1]) && Number.isFinite(ray7.dir[2]));
  const len = Math.hypot(ray7.dir[0], ray7.dir[1], ray7.dir[2]);
  assert.ok(Math.abs(len - 1.0) < 1e-4, '7-arg unprojectRay direction must be normalized');
});

test('2. WebGPUBackend & WebGL2Backend — WGSL/GLSL safety, skinned vcolor neutralization, tint parity & pre-context fallback', async () => {
  const wgslSrc = readFrontend('js/ral/WebGPUBackend.js');
  const glslSrc = readFrontend('js/ral/WebGL2Backend.js');
  const wasmClientSrc = readFrontend('js/wasm/CryEngineWasmClient.js');
  const sceneSrc = readFrontend('js/scene/AionScene.js');

  // WGSL must never use invalid select(mat4x4<f32>, ...)
  assert.ok(!/select\s*\(\s*mat4x4/.test(wgslSrc), 'WGSL must not call select() on mat4x4');
  assert.ok(wgslSrc.includes('fn safeNormalize('), 'WGSL must define safeNormalize');
  assert.ok(wgslSrc.includes('fn sanitizeHdr('), 'WGSL must define sanitizeHdr');
  assert.ok(glslSrc.includes('vec3 safeNormalize('), 'GLSL must define safeNormalize');

  // Skinned vertex shaders must neutralize morph-mask vertex colors to white (prevents rainbow face)
  assert.ok(
    /fn vs_skinned_64[\s\S]*?out\.vcolor\s*=\s*vec4<f32>\(1\.0,\s*1\.0,\s*1\.0,\s*1\.0\)/.test(wgslSrc),
    'WebGPU vs_skinned_64 must set neutral white vcolor for skinned character CGFs'
  );
  assert.ok(
    /VS_SKINNED_GLSL[\s\S]*?vVColor\s*=\s*vec4\(1\.0\)/.test(glslSrc),
    'WebGL2 VS_SKINNED_GLSL must set neutral white vVColor for skinned character CGFs'
  );

  // Calibrated skin/hair/dye tint gain parity across WebGPU and WebGL 2
  for (const [label, src] of [['WebGPU', wgslSrc], ['WebGL2', glslSrc]]) {
    assert.ok(src.includes('* 1.32'), `${label} shader must use calibrated 1.32 skin tint gain`);
    assert.ok(src.includes('* 1.50'), `${label} shader must use calibrated 1.50 hair tint gain`);
    assert.ok(src.includes('* 1.55'), `${label} shader must use calibrated 1.55 dye tint gain`);
  }

  // Character shader emissive mask guard (*_i.dds and *_illum.dds blocked for PC character materials)
  assert.ok(
    wasmClientSrc.includes('/_illum\\.dds$/i.test(illumPath)') && wasmClientSrc.includes('isCharMaterial'),
    'CryEngineWasmClient must prevent character *_illum.dds masks from binding to t_emissive'
  );

  // KeyL must NOT toggle pointer lock in AionScene.js (freed for Alliance window)
  assert.ok(!/e\.code\s*===\s*['"]KeyL['"]/.test(sceneSrc), 'AionScene must not hijack KeyL for pointer lock');
  assert.ok(sceneSrc.includes('zeroToOneDepth'), 'AionScene pickers must pass zeroToOneDepth to unprojectRay');

  // Pre-context WGSL compilation failure must fail BEFORE calling canvas.getContext('webgpu')
  const prevNav = globalThis.navigator;
  let getContextCalled = false;
  const mockCanvas = {
    width: 1280,
    height: 720,
    getContext() {
      getContextCalled = true;
      return { configure() {} };
    }
  };
  const mockDevice = {
    features: new Set(),
    limits: {},
    lost: new Promise(() => {}),
    addEventListener() {},
    createShaderModule() {
      return {
        async getCompilationInfo() {
          return { messages: [{ type: 'error', lineNum: 12, message: 'mock WGSL validation failure' }] };
        }
      };
    },
    destroy() {}
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      gpu: {
        async requestAdapter() {
          return {
            features: new Set(),
            limits: {},
            async requestDevice() { return mockDevice; }
          };
        },
        getPreferredCanvasFormat() { return 'bgra8unorm'; }
      }
    }
  });
  try {
    const backend = new WebGPUBackend(mockCanvas);
    await assert.rejects(
      () => backend.initialize(),
      /WGSL compilation failed/,
      'WebGPUBackend.initialize() must reject when WGSL fails getCompilationInfo'
    );
    assert.equal(getContextCalled, false, 'canvas.getContext("webgpu") must NOT be called before WGSL compilation passes');
  } finally {
    if (prevNav === undefined) delete globalThis.navigator;
    else Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNav });
  }
});

test('3. AnimationController — upright LOBBY_IDLE and CREATE_IDLE clip priority', () => {
  const lobbyClips = resolvePcCafCandidates('lf', AnimState.LOBBY_IDLE, 1);
  const createClips = resolvePcCafCandidates('lf', AnimState.CREATE_IDLE, 1);

  assert.ok(lobbyClips[0].endsWith('lf_nidle_warrior_lobby_001_loop.caf'), 'LOBBY_IDLE should try class lobby clip first');
  assert.ok(
    lobbyClips.indexOf('objects/pc/lf/animation/lf_nidle_001_loop.caf') <
    lobbyClips.indexOf('objects/pc/lf/animation/lf_nidle_warrior_create_001_loop.caf'),
    'LOBBY_IDLE must prioritize upright idle over crouched weapon-create pose'
  );
  assert.ok(
    createClips[0].endsWith('lf_nidle_custom_001_loop.caf') &&
    createClips.indexOf('objects/pc/lf/animation/lf_nidle_001_loop.caf') <
    createClips.indexOf('objects/pc/lf/animation/lf_nidle_warrior_create_001_loop.caf'),
    'CREATE_IDLE must prioritize upright custom/nidle pose ahead of crouched create pose'
  );
});

test('4. CryPakDialogChrome & style.css — authentic PAK chrome, 9-slice, v4 title offset, zero generic HUD chrome, safe DOM htmlview', () => {
  const cssSrc = readFrontend('css/style.css');
  assert.ok(!/\.cry-ui-dock-bar\b/.test(cssSrc), 'style.css must not retain generic .cry-ui-dock-bar');
  assert.ok(!/\.cry-ui-quickbars-dock\b/.test(cssSrc), 'style.css must not retain generic .cry-ui-quickbars-dock');
  assert.ok(!/\.cry-ui-window\s*\{/.test(cssSrc), 'style.css must not retain generic .cry-ui-window panel chrome');
  assert.ok(/\.cry-ui-skin\.cry-ui-qb-slot\s*\{\s*position:\s*absolute/m.test(cssSrc), 'PAK quickbar slots must keep absolute positioning');

  // Verify resolveDialogClientOffset distinguishes compact v4_dialog vs v3_dialog02
  const v4Off = resolveDialogClientOffset(null, { attrs: { preset: 'v4_dialog', flag: 'title;close' } });
  const v3Off = resolveDialogClientOffset(null, { attrs: { preset: 'v3_dialog02', flag: 'title;close' } });
  assert.equal(v4Off.titleH, 18, 'v4_dialog preset must use compact 18px titlebar offset');
  assert.equal(v3Off.titleH, 30, 'v3_dialog02 preset must use 30px titlebar offset');

  // Verify 9-slice draws corners + tiled edges without throwing
  const drawCalls = [];
  const mockCtx = { drawImage: (...args) => drawCalls.push(args) };
  renderTiledNineSlice(mockCtx, {}, {
    type: 'tiled',
    src_left_top: '0,0,8,8',
    src_middle_top: '8,0,16,8',
    src_right_top: '24,0,8,8',
    src_left_middle: '0,8,8,16',
    src_middle_middle: '8,8,16,16',
    src_right_middle: '24,8,8,16',
    src_left_bottom: '0,24,8,8',
    src_middle_bottom: '8,24,16,8',
    src_right_bottom: '24,24,8,8'
  }, 64, 48);
  assert.ok(drawCalls.length >= 9, `9-slice tiled draw should emit >= 9 drawImage calls, got ${drawCalls.length}`);

  // Verify htmlview parses prose with safe DOM nodes (never leaves raw <script> or inline handlers)
  const restore = installMockDom();
  try {
    const fakeRenderer = {
      fontFamilyName: 'AionFont',
      skins: new Map(),
      presets: new Map(),
      colorTable: new Map(),
      _resolvePresetSkin: () => null,
      renderSkinDataUrl: () => null,
      tr: (k) => k,
      _cleanDisplayText: (s) => s,
      closeGameplayWindow() {}
    };
    const dlgNode = {
      tag: 'Dialog',
      attrs: { name: 'test_html_dlg', frame: '0,0,400,300', preset: 'v3_dialog02', flag: 'title;close', title_text: 'Dialogo' },
      children: [
        {
          tag: 'Widget',
          attrs: { name: 'html_view', type: 'htmlview', frame: '10,10,360,220', text: '<script>alert(1)</script><p>Bem-vindo a Atreia</p>' },
          children: []
        }
      ]
    };
    const rec = buildXmlDialogWindow(fakeRenderer, { id: 'test-html', dialogNode: dlgNode, viewportW: 1280, viewportH: 720 });
    const hv = rec.widgets.get('html_view');
    assert.ok(hv, 'htmlview widget should be created');
    assert.equal(hv.querySelectorAll('script').length, 0, 'htmlview must never mount <script> elements');
  } finally {
    restore();
  }
});

test('5. CryUiRenderer — all 14 in-world hotkeys open PAK dialogs even when canvas hasInputFocus() === true', async () => {
  const restore = installMockDom();
  try {
    const sent = [];
    const proto = {
      phase: 'IN_WORLD',
      selectedChar: { objectId: 101, name: 'AtreiaHero', race: 0, gender: 1, classId: 1, level: 50, mapId: 210010000 },
      playerStats: { level: 50, hp: 5000, maxHp: 6000, mp: 2000, maxMp: 3000, dp: 2000 },
      kinah: 100000,
      cubeSize: 54,
      inventoryItems: new Map(),
      equippedItems: new Map(),
      learnedSkills: new Map(),
      activeQuests: new Map(),
      completedQuests: new Map(),
      nearbyQuests: new Map(),
      legionMembers: new Map(),
      friends: new Map(),
      sendShowMap: () => sent.push('MAP'),
      sendLegionAction: () => sent.push('LEGION')
    };
    // Explicitly simulate normal gameplay where AionScene.hasInputFocus() === true!
    const scene = {
      hasInputFocus: () => true,
      charPos: [500, 120, -600],
      azimuth: 0,
      backend: { type: 'WebGPU' }
    };
    const ui = new CryUiRenderer({ wasmClient: null, protocolClient: proto, scene });
    ui.rootEl = document.createElement('div');
    document.body.appendChild(ui.rootEl);
    await ui.renderInWorldHud({ worldId: 210010000, x: 500, y: 600, z: 120 }, proto.playerStats);

    assert.equal(document.querySelector('.cry-ui-dock-bar'), null, 'Generic .cry-ui-dock-bar must NOT be mounted');
    assert.equal(document.querySelector('.cry-ui-quickbars-dock'), null, 'Generic .cry-ui-quickbars-dock must NOT be mounted');
    assert.equal(document.querySelector('.cry-ui-window'), null, 'Generic .cry-ui-window must NOT be mounted');

    const cases = [
      ['KeyI', {}, 'cry-ui-inventory-window'],
      ['KeyP', {}, 'cry-ui-profile-window'],
      ['KeyK', {}, 'cry-ui-skillbook-window'],
      ['KeyJ', {}, 'cry-ui-quest-window'],
      ['KeyM', {}, 'cry-ui-worldmap-modal'],
      ['KeyN', {}, 'cry-ui-alphamap-window'],
      ['KeyG', {}, 'cry-ui-legion-window'],
      ['KeyG', { shiftKey: true }, 'cry-ui-search-legion-window'],
      ['KeyL', {}, 'cry-ui-alliance-window'],
      ['Semicolon', {}, 'cry-ui-party-panel'],
      ['KeyV', {}, 'cry-ui-friends-window'],
      ['KeyV', { shiftKey: true }, 'cry-ui-lfg-window'],
      ['KeyO', {}, 'cry-ui-system-menu-window'],
      ['KeyU', {}, 'cry-ui-macro-window']
    ];

    for (const [code, opts, expectedId] of cases) {
      window.dispatchKeyDown(code, opts);
      const el = document.getElementById(expectedId);
      assert.ok(el, `Hotkey ${opts.shiftKey ? 'Shift+' : ''}${code} must open #${expectedId}`);
      assert.ok(el.classList.contains('cry-pak-dialog'), `#${expectedId} must use PAK dialog chrome`);
      window.dispatchKeyDown('Escape');
      assert.equal(document.getElementById(expectedId), null, `Escape must close #${expectedId}`);
    }

    // Typing inside an <input> must still suppress hotkeys
    window.dispatchKeyDown('KeyM', { target: { tagName: 'INPUT' } });
    assert.equal(document.getElementById('cry-ui-worldmap-modal'), null, 'Hotkeys must stay suppressed while typing in <input>');

    // Browser modifier shortcuts (Ctrl+P, Ctrl+L, Alt+M) must NOT open game dialogs
    window.dispatchKeyDown('KeyP', { ctrlKey: true });
    assert.equal(document.getElementById('cry-ui-profile-window'), null, 'Ctrl+P must not hijack browser print shortcut');
    window.dispatchKeyDown('KeyM', { altKey: true });
    assert.equal(document.getElementById('cry-ui-worldmap-modal'), null, 'Alt+M must not open world map');

    // Async hydration (forceOpen=true) must re-render rather than auto-closing open PAK dialogs
    assert.equal(ui.toggleOptionsWindow({ lobby: false }), true);
    assert.ok(document.getElementById('cry-ui-options-window'), 'Options window should open');
    assert.equal(ui.toggleOptionsWindow({ lobby: false, forceOpen: true }), true, 'forceOpen=true hydration must keep Options open');
    assert.ok(document.getElementById('cry-ui-options-window'), 'Options window must stay open after async hydration');
    window.dispatchKeyDown('Escape');
    assert.equal(document.getElementById('cry-ui-options-window'), null, 'Escape must close Options window');

    // selectNextTarget() must handle CryEngineWasmClient.getWorldEntities() returning { count, entities }
    ui.wasm = { getWorldEntities: () => ({ count: 1, entities: [{ objectId: 777, x: 510, y: 600, z: 120 }] }) };
    let pickedId = 0;
    proto.sendTargetSelect = (id) => { pickedId = id; };
    assert.equal(ui.selectNextTarget(), 777, 'selectNextTarget must unwrap { count, entities } safely');
    assert.equal(pickedId, 777);

    // dispose() must detach keydown handler cleanly
    ui.dispose();
    window.dispatchKeyDown('KeyI');
    assert.equal(document.getElementById('cry-ui-inventory-window'), null, 'Disposed CryUiRenderer must not respond to keydown');
  } finally {
    restore();
  }
});
