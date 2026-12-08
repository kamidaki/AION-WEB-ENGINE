// tests/phase2_wave2_anim_vfx_loading_ui.test.js
// Phase 2 Wave 2: CryAnimation State Machine & Skinned PC Loader, CryEngine VFX ParticleEffect & DeferredLight,
// Authentic Client DDS Loading Screens, Faithful UI_Login / UI_ServerSelect / UI_Select / UI_Create & .bik Skill Videos.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

import {
  AnimationController,
  AnimState,
  resolvePcCode,
  resolvePcCafCandidates
} from '../../Código Fonte - Aion Web Port/frontend/js/scene/AnimationController.js';
import { VfxParticleSystem, classifyEffectBucket } from '../../Código Fonte - Aion Web Port/frontend/js/scene/VfxParticleSystem.js';
import { LoadingScreenManager, resolveLoadingDdsCandidates } from '../../Código Fonte - Aion Web Port/frontend/js/ui/LoadingScreenManager.js';
import {
  CryUiRenderer,
  LAST_CHAR_STORAGE_KEY,
  CLASS_SKILL_VIDEO_PREFIX,
  getClassSkillVideos
} from '../../Código Fonte - Aion Web Port/frontend/js/ui/CryUiRenderer.js';
import { CryEngineWasmClient } from '../../Código Fonte - Aion Web Port/frontend/js/wasm/CryEngineWasmClient.js';
import { AionProtocolClient } from '../../Código Fonte - Aion Web Port/frontend/js/net/AionProtocolClient.js';
import server from '../../Código Fonte - Aion Web Port/backend/server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const ROOT_DIR = path.join(REPO_ROOT, 'Código Fonte - Aion Web Port');
const AION_CLIENT_DIR = process.env.AION_CLIENT_PATH || 'D:\\GameForge\\aionclassic';

function createMockElement(tagName = 'div') {
  const listeners = new Map();
  const classSet = new Set();
  const el = {
    tagName: String(tagName).toUpperCase(),
    id: '',
    type: '',
    value: '',
    src: '',
    textContent: '',
    tabIndex: 0,
    disabled: false,
    dataset: {},
    style: {},
    children: [],
    parentNode: null,
    classList: {
      add: (...cls) => cls.forEach((c) => c && classSet.add(c)),
      remove: (...cls) => cls.forEach((c) => classSet.delete(c)),
      toggle: (c, force) => {
        if (force === true) { classSet.add(c); return true; }
        if (force === false) { classSet.delete(c); return false; }
        if (classSet.has(c)) { classSet.delete(c); return false; }
        classSet.add(c);
        return true;
      },
      contains: (c) => classSet.has(c)
    },
    set className(v) {
      classSet.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classSet.add(c));
    },
    get className() {
      return [...classSet].join(' ');
    },
    set innerHTML(val) {
      if (val === '') el.children = [];
      el._innerHtml = val;
    },
    get innerHTML() {
      return el._innerHtml || '';
    },
    appendChild: (child) => {
      if (child) {
        child.parentNode = el;
        el.children.push(child);
      }
      return child;
    },
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent: async (evt) => {
      const e = { stopPropagation: () => {}, preventDefault: () => {}, ...evt };
      for (const fn of (listeners.get(e.type) || [])) {
        await fn(e);
      }
    },
    querySelector: (sel) => {
      const walk = (node) => {
        for (const ch of (node.children || [])) {
          if (sel.startsWith('#') && ch.id === sel.slice(1)) return ch;
          if (sel.startsWith('.') && ch.classList?.contains(sel.slice(1))) return ch;
          const nested = walk(ch);
          if (nested) return nested;
        }
        return null;
      };
      return walk(el);
    },
    querySelectorAll: (sel) => {
      const out = [];
      const walk = (node) => {
        for (const ch of (node.children || [])) {
          if (sel.startsWith('.') && ch.classList?.contains(sel.slice(1))) out.push(ch);
          else if (sel.startsWith('#') && ch.id === sel.slice(1)) out.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return out;
    },
    play: async () => {},
    focus: () => {}
  };
  return el;
}

test('Phase 2 Wave 2: Animations, VFX, Loading DDS & Faithful CryEngine UI', async (t) => {
  await t.test('1. AnimationController resolves PC CAF candidates across races/classes and cycles state machine cleanly', async () => {
    assert.equal(resolvePcCode(0, 1), 'lf');
    assert.equal(resolvePcCode(0, 0), 'lm');
    assert.equal(resolvePcCode(1, 1), 'df');
    assert.equal(resolvePcCode(1, 0), 'dm');

    const gladiatorCreate = resolvePcCafCandidates('df', AnimState.CREATE_IDLE, 1);
    assert.ok(
      gladiatorCreate[0].endsWith('df_nidle_custom_001_loop.caf') &&
      gladiatorCreate.some((p) => p.endsWith('df_nidle_warrior_create_001_loop.caf'))
    );
    const gunnerRun = resolvePcCafCandidates('dm', AnimState.RUN, 22);
    assert.ok(gunnerRun.some((p) => p.endsWith('dm_nrun_fast_001_loop.caf')));

    const switchedCalls = [];
    const mockWasm = {
      switchAnimationClipAsync: async (cands) => {
        switchedCalls.push(cands);
        return { ok: true, cafPath: cands[0], duration: 1.5, controllerCount: 100 };
      }
    };
    const ctrl = new AnimationController(mockWasm);
    ctrl.configure({ race: 0, gender: 1, classId: 1, state: AnimState.IDLE, durationSec: 2.0 });
    assert.equal(ctrl.step(0.5), 0.5);
    assert.equal(ctrl.step(2.0), 0.5); // wraps modulo 2.0

    await ctrl.setState(AnimState.RUN);
    assert.equal(ctrl.state, AnimState.RUN);
    assert.equal(switchedCalls.length, 1);
    assert.equal(ctrl.durationSec, 1.5);

    // Non-looping ATTACK returns back to IDLE once duration expires
    await ctrl.setState(AnimState.ATTACK);
    assert.equal(ctrl.state, AnimState.ATTACK);
    assert.equal(ctrl.loop, false);
    ctrl.step(2.0);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(ctrl.state, AnimState.IDLE);
  });

  await t.test('2. Real WASM loads skinned PC (lf.cgf + armor slots), switches Idle->Run CAF, decodes loading DDS & Login VFX', async () => {
    if (!fs.existsSync(AION_CLIENT_DIR)) return;

    const prevPath = process.env.AION_CLIENT_PATH;
    process.env.AION_CLIENT_PATH = AION_CLIENT_DIR;
    const reqHandler = server.listeners('request')[0];
    const testServer = http.createServer(reqHandler);
    await new Promise((resolve) => testServer.listen(0, '127.0.0.1', resolve));
    const port = testServer.address().port;
    const origFetch = globalThis.fetch;
    globalThis.fetch = (u, opts) => origFetch(typeof u === 'string' && u.startsWith('/') ? `http://127.0.0.1:${port}${u}` : u, opts);

    try {
      const client = new CryEngineWasmClient();
      await client.init();

      // 2a. Dynamic skinned PC loader (lf + starter armor + idle loop -> run loop)
      const pcRes = await client.loadSkinnedCharacterAsync({
        race: 0,
        gender: 1,
        classId: 1,
        animState: AnimState.IDLE,
        scale: 0.018
      });
      assert.equal(pcRes.ok, true, 'Expected loadSkinnedCharacterAsync to succeed for lf');
      assert.equal(pcRes.boneCount, 105);
      assert.ok(pcRes.slots.length >= 4, `Expected >=4 skinned slots, got ${pcRes.slots.length}`);

      const runCands = resolvePcCafCandidates('lf', AnimState.RUN, 1);
      const swRes = await client.switchAnimationClipAsync(runCands);
      assert.equal(swRes.ok, true, 'Expected live switch to RUN .caf');
      assert.ok(swRes.controllerCount >= 90);
      assert.equal(client.updateAnimation(0.0), true);
      const v0 = new Float32Array(client.getSlotVerticesView(0));
      assert.equal(client.updateAnimation(0.45), true);
      const v1 = new Float32Array(client.getSlotVerticesView(0));
      let moved = 0;
      for (let i = 0; i < v0.length; i += 8) {
        moved += Math.abs(v1[i] - v0[i]) + Math.abs(v1[i + 1] - v0[i + 1]);
      }
      assert.ok(moved > 0.5, `Expected skeletal vertex deformation on RUN animation (delta=${moved})`);

      // 2b. Authentic Loading DDS artwork
      assert.deepEqual(
        resolveLoadingDdsCandidates('lf1').slice(0, 2),
        ['textures/loading/loading_lf1.dds', 'textures/loading/loading_ci.dds']
      );
      const lsm = new LoadingScreenManager();
      const ciRes = await lsm.applyClientLoadingArtwork(client, 'ci');
      assert.equal(ciRes.ok, true);
      assert.equal(ciRes.path, 'textures/loading/loading_ci.dds');
      assert.ok(ciRes.width >= 512 && ciRes.height >= 256);

      const lf1Res = await lsm.applyClientLoadingArtwork(client, 'lf1');
      assert.equal(lf1Res.ok, true);
      assert.equal(lf1Res.path, 'textures/loading/loading_lf1.dds');

      // 2c. Login scene ParticleEffect & DeferredLight extraction
      await client.locateAndMountMissingPaks(['levels/login/mission_mission0.xml', 'levels/login/level.pak']);
      const loginData = await client.loadLevelSceneAssets('login', () => {}, { cameraName: 'Camera_Login_07' });
      assert.ok(Array.isArray(loginData.particleEmitters), 'particleEmitters must be an array');
      assert.ok(Array.isArray(loginData.deferredLights), 'deferredLights must be an array');
      assert.ok(loginData.particleEmitters.length >= 1, 'Expected ParticleEffect entities extracted from login mission_mission0.xml');

      // Test Select camera context picks Select layers & active DeferredLights
      const selectData = await client.loadLevelSceneAssets('login', () => {}, { cameraName: 'Camera_Select_Light' });
      assert.ok(selectData.particleEmitters.length >= 10, `Expected >=10 Select layer ParticleEffects, got ${selectData.particleEmitters.length}`);
      assert.ok(selectData.deferredLights.length >= 1, `Expected >=1 active Select DeferredLight, got ${selectData.deferredLights.length}`);
    } finally {
      globalThis.fetch = origFetch;
      await new Promise((resolve) => testServer.close(resolve));
      if (prevPath === undefined) delete process.env.AION_CLIENT_PATH;
      else process.env.AION_CLIENT_PATH = prevPath;
    }
  });

  await t.test('3. VfxParticleSystem updates particles, classifies buckets & feeds up to 4 nearest DeferredLights', () => {
    assert.equal(classifyEffectBucket('sys_loginstage_v4.v4.light'), 'gold');
    assert.equal(classifyEffectBucket('ab1_smoke_column'), 'smoke');
    assert.equal(classifyEffectBucket('aether_blue_portal'), 'magic');

    const instancedDraws = [];
    const mockBackend = {
      disposed: false,
      createBuffer: (_type, data) => ({ byteLength: data.byteLength, destroy: () => {} }),
      createRawTexture: (d) => ({ width: d.width, height: d.height, destroy: () => {} }),
      drawMeshInstanced: (_mesh, _mats, count, _vp, lighting) => {
        instancedDraws.push({ count, lighting });
      },
      deleteBuffer: () => {},
      deleteTexture: () => {}
    };

    const vfx = new VfxParticleSystem({ backend: mockBackend });
    vfx.setSceneEffects({
      emitters: [
        { name: 'p1', pos: [10, 2, 10], scale: 1.0, effectName: 'sys_loginstage_v4.v4.light' },
        { name: 'p2', pos: [14, 3, 12], scale: 1.2, effectName: 'mana_blue_aura' }
      ],
      deferredLights: [
        { name: 'l1', pos: [11, 4, 11], radius: 12, color: [1, 0.8, 0.4], intensity: 1.2 },
        { name: 'l2', pos: [50, 4, 50], radius: 10, color: [0.4, 0.8, 1], intensity: 0.8 },
        { name: 'l3', pos: [12, 4, 12], radius: 10, color: [1, 1, 1], intensity: 1.0 },
        { name: 'l4', pos: [15, 4, 14], radius: 10, color: [1, 0.6, 0.2], intensity: 1.1 },
        { name: 'l5', pos: [16, 4, 15], radius: 10, color: [0.2, 0.5, 1], intensity: 0.9 }
      ],
      particleDensity: 1.0
    });

    vfx.update(0.05);
    const nearest = vfx.getNearestPointLights([11, 2, 11], 4);
    assert.equal(nearest.length, 4, 'Must cap active shader point lights to 4 nearest');
    assert.equal(nearest[0].name, 'l1');

    const draws = vfx.render(mockBackend, new Float32Array(16), {}, [0, 5, 20]);
    assert.ok(draws >= 2, `Expected >=2 instanced VFX bucket draws, got ${draws}`);
    assert.equal(instancedDraws[0].lighting.shaderName, 'TemplBeamProc');
    vfx.dispose();
  });

  await t.test('4. CryUiRenderer faithfully omits Quit on Login, handles Server dblclick, Char Select memory & Class .bik videos', async () => {
    const prevDoc = globalThis.document;
    const prevWin = globalThis.window;
    const prevLS = globalThis.localStorage;
    const lsMap = new Map([[LAST_CHAR_STORAGE_KEY, '202']]);

    const mockRoot = createMockElement('div');
    globalThis.localStorage = {
      getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
      setItem: (k, v) => lsMap.set(k, String(v))
    };
    globalThis.window = { innerWidth: 1280, innerHeight: 720, addEventListener: () => {} };
    globalThis.document = {
      createElement: (tag) => createMockElement(tag),
      getElementById: (id) => (id === 'cry-ui-root' ? mockRoot : null),
      documentElement: { clientWidth: 1280, clientHeight: 720 }
    };

    try {
      const selectedServers = [];
      const enteredWorlds = [];
      const mockWasm = {
        initialized: true,
        uiScreens: {},
        listEntries: () => [],
        decodeXmlFromPakAsync: async () => ({ ok: false }),
        resolveClassDisplayNameSync: (cid) => ({ 1: 'Gladiador', 22: 'Atirador de Éter', 25: 'Vingador' }[cid] || `Class_${cid}`),
        resolveClassDisplayName: async (cid) => ({ 1: 'Gladiador', 22: 'Atirador de Éter', 25: 'Vingador' }[cid] || `Class_${cid}`),
        resolveWorldDisplayName: async () => 'Poeta',
        ensureClientCatalogsAsync: async () => {},
        lookupString: (k) => k
      };
      const mockProto = {
        maxCharacterSlots: 8,
        selectServer: (id) => selectedServers.push(id),
        enterWorld: (oid) => enteredWorlds.push(oid),
        disconnect: () => {}
      };
      const ui = new CryUiRenderer({ wasmClient: mockWasm, protocolClient: mockProto, rootEl: mockRoot });

      // 4a. Login XML mounts ok but strips login_exit (Quit-Yes) from rendered DOM
      const fakeLoginTree = {
        tag: 'Screen',
        attrs: { name: 'UI_Login' },
        children: [{
          tag: 'Dialog',
          attrs: { name: 'login_dialog', frame: '0,0,1280,960' },
          children: [
            { tag: 'Widget', attrs: { name: 'account', type: 'editbox', frame: '500,300,200,24' } },
            { tag: 'Widget', attrs: { name: 'password', type: 'editbox', frame: '500,340,200,24', flag: 'password' } },
            { tag: 'Widget', attrs: { name: 'ok', type: 'button', frame: '500,380,100,28', action: 'login_auth_server' } },
            { tag: 'Widget', attrs: { name: 'login_exit', type: 'button', frame: '620,380,100,28', action: 'Quit-Yes' } }
          ]
        }]
      };
      const parsedLayout = ui.resolveScreenLayout(fakeLoginTree, 1280, 720);
      assert.ok(parsedLayout.some((w) => w.name === 'login_exit'), 'XML layout still parses login_exit cleanly');
      ui._mountLoginDom(fakeLoginTree);
      assert.equal(mockRoot.querySelector('#cry-ui-login_exit'), null, 'Rendered Login DOM must omit Quit/Sair button');
      assert.ok(mockRoot.querySelector('#cry-ui-ok'), 'Rendered Login DOM must keep OK button');

      // 4b. Server Select supports double-click immediate entry
      await ui.renderServerSelectScreen([
        { id: 1, name: 'Brasil Classic', online: true, charCount: 2 },
        { id: 2, name: 'Test Offline', online: false, charCount: 0 }
      ]);
      const rows = mockRoot.querySelectorAll('.cry-ui-server-row');
      assert.equal(rows.length, 2);
      await rows[0].dispatchEvent({ type: 'dblclick' });
      assert.deepEqual(selectedServers, [1], 'Double-clicking online server row must invoke selectServer immediately');

      // 4c. Char Select auto-selects saved last character ID and renders real slot counter
      const fakeSelectTree = {
        tag: 'Screen',
        attrs: { name: 'UI_Select' },
        children: [{
          tag: 'Dialog',
          attrs: { name: 'select_char_dialog_new', frame: '0,0,1920,1080' },
          children: [
            { tag: 'Widget', attrs: { name: 'char_list', type: 'container', frame: '1400,200,400,400' } },
            { tag: 'Widget', attrs: { name: 'start_button', type: 'button', frame: '850,960,220,42' } }
          ]
        }]
      };
      mockWasm.uiScreens.charSelect = { tree: fakeSelectTree };
      await ui.renderCharSelectScreen([
        { objectId: 101, name: 'Alpha', race: 0, gender: 1, classId: 1, level: 10, mapId: 210010000, deletionTime: 0 },
        { objectId: 202, name: 'ObeliskMain', race: 0, gender: 1, classId: 22, level: 60, mapId: 210010000, deletionTime: 0 }
      ]);
      assert.equal(ui._selectedCharObjectId, 202, 'Char Select must auto-select last persisted character ID');
      const slotBadge = mockRoot.querySelector('#cry-ui-char-slot-counter');
      assert.ok(slotBadge && slotBadge.textContent.includes('2 / 8'), `Expected real slot count "2 / 8", got ${slotBadge?.textContent}`);

      // 4d. UI_Create skill videos map all 13 Classic 5.0 classes to existing .bik files and mount video player
      const requiredClasses = [1, 2, 4, 5, 7, 8, 10, 11, 13, 16, 19, 22, 25];
      const skillDir = path.join(AION_CLIENT_DIR, 'L10N', 'BRA', 'Data', 'CutScene', 'skill');
      for (const cid of requiredClasses) {
        assert.ok(CLASS_SKILL_VIDEO_PREFIX[cid], `Class ${cid} must map to .bik prefix`);
        const vids = getClassSkillVideos(cid);
        assert.equal(vids.length, 3);
        assert.ok(vids[0].url.startsWith('/api/byoc/video?path='));
        if (fs.existsSync(skillDir)) {
          assert.equal(fs.existsSync(path.join(skillDir, vids[0].filename)), true, `Expected .bik file ${vids[0].filename}`);
        }
      }

      mockWasm.uiScreens.charCreate = {
        tree: {
          tag: 'Screen',
          attrs: { name: 'UI_Create' },
          children: [{
            tag: 'Dialog',
            attrs: { name: 'create_class_dialog', frame: '0,0,1920,1080' },
            children: [
              { tag: 'Widget', attrs: { name: 'class_1', type: 'button', frame: '100,200,120,40' } },
              { tag: 'Widget', attrs: { name: 'class_10', type: 'button', frame: '100,250,120,40' } },
              { tag: 'Widget', attrs: { name: 'htmlview_class_detail', type: 'container', frame: '1750,200,420,380' } }
            ]
          }]
        }
      };
      globalThis.window.innerWidth = 1280;
      globalThis.window.innerHeight = 800;
      ui._createWizardState = { step: 2, race: 0, classId: 1, gender: 1, charName: '', skillVideoIdx: 0 };
      await ui._renderCreateWizardStep(2);
      const vidEl = mockRoot.querySelector('#cry-ui-class-skill-video');
      assert.ok(vidEl, 'Step 2 UI_Create must mount #cry-ui-class-skill-video');
      assert.ok(vidEl.src.includes('Gladiator_01.bik'), `Expected Gladiator video URL, got ${vidEl.src}`);
      const detailEl = mockRoot.querySelector('#cry-ui-htmlview_class_detail');
      assert.ok(detailEl, 'Step 2 UI_Create must mount #cry-ui-htmlview_class_detail');
      const dLeft = parseFloat(detailEl.style.left);
      const dWidth = parseFloat(detailEl.style.width);
      assert.ok(dLeft >= 12, `Expected left >= 12, got ${dLeft}`);
      assert.ok(dLeft + dWidth <= 1280, `Expected detail host right edge <= 1280, got ${dLeft + dWidth}`);
    } finally {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.localStorage = prevLS;
    }
  });

  await t.test('4b. AionProtocolClient starts keepalive ping in CHAR_SELECT and reports error on disconnected enterWorld', () => {
    const errors = [];
    const client = new AionProtocolClient({
      initialized: true,
      resetGameNet: () => {},
      gameDecryptServerPacket: () => ({
        ok: true,
        event: { type: 'SM_CHARACTER_LIST', listType: 2, characters: [{ objectId: 901, name: 'KeepAliveChar' }] }
      }),
      gameBuildPing: () => new Uint8Array([0x04, 0x00, 0xC6, 0x00]),
      gameBuildEnterWorld: () => new Uint8Array([0x06, 0x00, 0xAA, 0x00, 0x01, 0x00])
    }, {
      onError: (msg) => errors.push(msg)
    });

    client._handleGamePacket(new Uint8Array([0x01]));
    assert.equal(client.phase, 'CHAR_SELECT');
    assert.ok(client._pingTimer !== null, 'Receiving SM_CHARACTER_LIST must start _pingTimer in CHAR_SELECT');

    client.disconnect();
    assert.equal(client._pingTimer, null, 'disconnect() must clear _pingTimer');

    const sent = client.enterWorld(901);
    assert.equal(sent, false, 'enterWorld on closed/null socket must return false');
    assert.equal(errors.length, 1, 'enterWorld on closed socket must invoke onError');
  });

  await t.test('5. Zero-Emoji Policy compliance across all Wave 2 created & modified files', () => {
    const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    const filesToCheck = [
      'Código Fonte - Aion Web Port/frontend/js/scene/AnimationController.js',
      'Código Fonte - Aion Web Port/frontend/js/scene/VfxParticleSystem.js',
      'Código Fonte - Aion Web Port/frontend/js/ui/LoadingScreenManager.js',
      'Código Fonte - Aion Web Port/frontend/js/wasm/CryEngineWasmClient.js',
      'Código Fonte - Aion Web Port/frontend/js/scene/AionScene.js',
      'Código Fonte - Aion Web Port/frontend/js/ui/CryUiRenderer.js',
      'Código Fonte - Aion Web Port/frontend/js/net/AionProtocolClient.js',
      'Código Fonte - Aion Web Port/frontend/js/app.js',
      'Código Fonte - Aion Web Port/frontend/css/style.css',
      'Documentos-Ferramentas-Utilidades/testes/phase2_wave2_anim_vfx_loading_ui.test.js'
    ];
    for (const rel of filesToCheck) {
      const text = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf-8');
      assert.equal(emojiRe.test(text), false, `Disallowed emoji found in ${rel}`);
    }
  });
});
