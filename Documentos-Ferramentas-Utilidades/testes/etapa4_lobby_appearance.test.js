// tests/etapa4_lobby_appearance.test.js
// Etapa 4 Verification: Lobby 100% Web Parity (Server Cards, 8-Slot Sanctuary, Passkey PIN Pad,
// Interactive 76B PlayerAppearance Sliders/Palettes/Presets, Voice Preview & AionScene Live Tinting/Scale).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

import server from '../../Código Fonte - Aion Web Port/backend/server.js';
import { CryEngineWasmClient } from '../../Código Fonte - Aion Web Port/frontend/js/wasm/CryEngineWasmClient.js';
import { AionProtocolClient } from '../../Código Fonte - Aion Web Port/frontend/js/net/AionProtocolClient.js';
import {
  CryUiRenderer,
  resolveClassSymbolState,
  resolveServerStatusSkinName,
  packRgbBytesToAionColor,
  aionColorToCssHex,
  shuffleKeypadDigits
} from '../../Código Fonte - Aion Web Port/frontend/js/ui/CryUiRenderer.js';
import { AionScene } from '../../Código Fonte - Aion Web Port/frontend/js/scene/AionScene.js';
import { Mat4 } from '../../Código Fonte - Aion Web Port/frontend/js/scene/Math3D.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const ROOT_DIR = path.join(REPO_ROOT, 'Código Fonte - Aion Web Port');
const AION_CLIENT_DIR = process.env.AION_CLIENT_PATH || 'D:\\GameForge\\aionclassic';

function encodeGameServerPacket(op, payloadBytes) {
  const wireOp = ((op + 0xc4) & 0xffff) ^ 0xd4;
  const invOp = (~wireOp) & 0xffff;
  const buf = new Uint8Array(5 + payloadBytes.length);
  buf[0] = wireOp & 0xff;
  buf[1] = (wireOp >> 8) & 0xff;
  buf[2] = 0x65;
  buf[3] = invOp & 0xff;
  buf[4] = (invOp >> 8) & 0xff;
  buf.set(payloadBytes, 5);
  return buf;
}

function writeFixedWStr(buf, offset, str, maxChars = 25) {
  const s = String(str || '');
  const n = Math.min(maxChars, s.length);
  for (let i = 0; i < n; i++) {
    const c = s.charCodeAt(i);
    buf[offset + i * 2] = c & 0xff;
    buf[offset + i * 2 + 1] = (c >> 8) & 0xff;
  }
}

function buildPlayerInfoRecord(buf, base, opts = {}) {
  const dv = new DataView(buf.buffer);
  dv.setUint32(base + 0, opts.objectId ?? 1001, true);
  writeFixedWStr(buf, base + 4, opts.name || 'TestChar', 25);
  dv.setUint32(base + 56, opts.gender ?? 1, true);
  dv.setUint32(base + 60, opts.race ?? 0, true);
  dv.setUint32(base + 64, opts.classId ?? 1, true);

  const app = CryEngineWasmClient.serializeAppearance76(opts.appearance || {});
  buf.set(app, base + 68);

  dv.setUint32(base + 144, 100000 + (opts.race ?? 0) * 2 + (opts.gender ?? 1), true);
  dv.setUint32(base + 148, opts.mapId ?? 210010000, true);
  dv.setFloat32(base + 152, opts.x ?? 804.0, true);
  dv.setFloat32(base + 156, opts.y ?? 1365.0, true);
  dv.setFloat32(base + 160, opts.z ?? 118.0, true);
  dv.setUint32(base + 164, opts.heading ?? 0, true);
  dv.setUint32(base + 168, opts.level ?? 60, true);
  dv.setUint32(base + 172, opts.titleId ?? 0, true);
  dv.setUint32(base + 608, opts.creationDate ?? 0, true);
  dv.setUint32(base + 612, opts.deletionTime ?? 0, true);
}

function createMockElement(tagName = 'div') {
  const listeners = new Map();
  const classSet = new Set();
  const el = {
    tagName: String(tagName).toUpperCase(),
    id: '',
    type: '',
    name: '',
    value: '',
    src: '',
    title: '',
    min: '',
    max: '',
    step: '',
    maxLength: 0,
    readOnly: false,
    disabled: false,
    tabIndex: 0,
    textContent: '',
    innerText: '',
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
      el._innerHtml = String(val ?? '');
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
    removeChild: (child) => {
      const idx = el.children.indexOf(child);
      if (idx >= 0) {
        el.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    },
    remove: () => {
      if (el.parentNode) el.parentNode.removeChild(el);
    },
    focus: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 120, height: 30, right: 120, bottom: 30 }),
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent: async (evt) => {
      const e = { stopPropagation: () => {}, preventDefault: () => {}, target: el, ...evt };
      for (const fn of (listeners.get(e.type) || [])) {
        await fn(e);
      }
    },
    click: async () => {
      await el.dispatchEvent({ type: 'click' });
    },
    querySelector: (sel) => el.querySelectorAll(sel)[0] || null,
    querySelectorAll: (sel) => {
      const matches = [];
      const selector = String(sel || '').trim();
      const matchNode = (node) => {
        if (!selector) return false;
        if (selector.startsWith('#')) return node.id === selector.slice(1);
        if (selector.startsWith('.')) return Boolean(node.classList?.contains(selector.slice(1)));
        if (selector.startsWith('[data-xml-widget="')) {
          const val = selector.slice('[data-xml-widget="'.length, -2);
          return node.dataset?.xmlWidget === val;
        }
        return node.tagName === selector.toUpperCase();
      };
      const walk = (node) => {
        for (const ch of (node.children || [])) {
          if (matchNode(ch)) matches.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return matches;
    }
  };
  return el;
}

function makeMockCanvas() {
  return {
    width: 1280,
    height: 720,
    style: {},
    addEventListener: () => {},
    removeEventListener: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 })
  };
}

function makeMockBackend() {
  let nextTex = 1;
  let nextBuf = 1;
  return {
    name: 'mock-webgpu',
    isWebGPU: true,
    maxAnisotropy: 16,
    supportsBcTextures: true,
    createTextureFromRGBA: () => nextTex++,
    createRawTexture: () => nextTex++,
    createBuffer: () => nextBuf++,
    deleteTexture: () => {},
    deleteBuffer: () => {},
    beginFrame: () => {},
    endFrame: () => {},
    resize: () => {}
  };
}

test('Etapa 4 Lobby 100% Parity & Interactive 76B Appearance', async (t) => {
  await t.test('1. Appearance76 serializer, Preset hex decoder & WASM packet builders round-trip cleanly', async () => {
    assert.ok(Object.keys(CryEngineWasmClient.APPEARANCE_SLIDER_BYTE_MAP).length >= 42);
    assert.equal(CryEngineWasmClient.APPEARANCE_SLIDER_BYTE_MAP.create_slide_head_01, 4);
    assert.equal(CryEngineWasmClient.APPEARANCE_SLIDER_BYTE_MAP.create_slide_body_01, 28);
    assert.equal(CryEngineWasmClient.APPEARANCE_SLIDER_BYTE_MAP.create_slide_head_25, 45);

    const packed = CryEngineWasmClient.rgbToAionColor([210, 120, 95]);
    // Windows COLORREF 0xAABBGGRR: [210, 120, 95] => 0xFF5F78D2
    assert.equal(packed, 0xFF5F78D2 >>> 0);
    const rgbNorm = CryEngineWasmClient.aionColorToRgb(packed);
    assert.ok(Math.abs(rgbNorm[0] - 210 / 255) < 0.005);
    assert.ok(Math.abs(rgbNorm[1] - 120 / 255) < 0.005);
    assert.ok(Math.abs(rgbNorm[2] - 95 / 255) < 0.005);

    const hexStr = '11223344'.padEnd(86, 'A0');
    const decodedHexSliders = CryEngineWasmClient.decodeCustomPresetDetailHex(hexStr);
    assert.equal(decodedHexSliders.length, 49);
    assert.equal(decodedHexSliders[3], 0x11);
    assert.equal(decodedHexSliders[41], 0);

    const app76 = CryEngineWasmClient.serializeAppearance76({
      voice: 2,
      skinRGB: [220, 180, 160],
      hairRGB: '#442288',
      eyeRGB: '100,150,200',
      lipRGB: 0xFFB56969,
      face: 12,
      hair: 37,
      sliders: new Array(49).fill(7).map((_, i) => i + 1),
      create_slide_head_01: -24,
      create_slide_body_01: 42,
      height: 1.35 // clamped to 1.15
    });
    assert.equal(app76.length, 76);
    const adv = new DataView(app76.buffer);
    assert.equal(adv.getUint32(0, true), 2);
    assert.equal(adv.getUint32(4, true), 0xFFA0B4DC >>> 0);
    assert.equal(adv.getUint32(8, true), 0xFF882244 >>> 0);
    assert.equal(adv.getUint32(12, true), 0xFFC89664 >>> 0);
    assert.equal(adv.getUint32(16, true), 0xFFB56969 >>> 0);
    assert.equal(app76[20], 12);
    assert.equal(adv.getUint16(21, true), 37);
    assert.equal(app76[23 + 4], 256 - 24);
    assert.equal(app76[23 + 28], 42);
    assert.equal(app76[23 + 41], 0);
    assert.equal(app76[23 + 46], 0);
    assert.equal(app76[23 + 47], 0);
    assert.equal(app76[23 + 48], 0);
    assert.ok(Math.abs(adv.getFloat32(72, true) - 1.15) < 1e-5);

    const wasm = new CryEngineWasmClient();
    await wasm.init();

    // Legacy compatibility: 7-char accountName matches Test G exact 168B frame
    const legacyFrame = wasm.gameBuildCreateCharacter({
      accountName: 'tester1',
      charName: 'LegacyHero',
      gender: 1,
      race: 0,
      classId: 1,
      heightPercent: 108,
      createType: 0
    });
    assert.equal(legacyFrame.length, 168);
    assert.ok(Math.abs(new DataView(legacyFrame.buffer, legacyFrame.byteOffset).getFloat32(163, true) - 1.08) < 1e-4);
    assert.equal(legacyFrame[167], 0);

    // Rich appearance frame: 168B with full 76B embedded at offsets 91..166
    const customFrame = wasm.gameBuildCreateCharacter({
      accountName: 'tester1',
      charName: 'CustomHero',
      gender: 1,
      race: 0,
      classId: 5,
      createType: 1,
      appearance: {
        voice: 3,
        skinRGB: [230, 195, 175],
        hairRGB: [20, 40, 160],
        eyeRGB: [90, 180, 120],
        lipRGB: [200, 80, 95],
        face: 9,
        hair: 29,
        create_slide_head_02: 33,
        create_slide_body_04: -19,
        height: 1.09
      }
    });
    assert.equal(customFrame.length, 168);
    const cdv = new DataView(customFrame.buffer, customFrame.byteOffset);
    assert.equal(cdv.getUint32(91 + 0, true), 3);
    assert.equal(cdv.getUint32(91 + 8, true), 0xFFA02814 >>> 0);
    assert.equal(customFrame[91 + 20], 9);
    assert.equal(cdv.getUint16(91 + 21, true), 29);
    assert.equal(customFrame[91 + 23 + 5], 33);
    assert.equal(customFrame[91 + 23 + 31], 256 - 19);
    assert.ok(Math.abs(cdv.getFloat32(163, true) - 1.09) < 1e-4);
    assert.equal(customFrame[167], 1);

    // CM_CHARACTER_PASSKEY (0x01A0): type=3 (57B) & type=2 (105B)
    const pkAuth = wasm.gameBuildCharacterPasskey({ type: 3, passkey: '135790' });
    assert.equal(pkAuth.length, 57);
    const pkDv = new DataView(pkAuth.buffer, pkAuth.byteOffset);
    assert.equal(pkDv.getUint16(2, true), 0x01A0);
    assert.equal(pkAuth[7], 3);
    assert.equal(pkDv.getUint16(9, true), '1'.charCodeAt(0));
    assert.equal(pkDv.getUint16(19, true), '0'.charCodeAt(0));

    const pkEdit = wasm.gameBuildCharacterPasskey({ type: 2, passkey: '111111', newPasskey: '246801' });
    assert.equal(pkEdit.length, 105);
    const pkEditDv = new DataView(pkEdit.buffer, pkEdit.byteOffset);
    assert.equal(pkEdit[7], 2);
    assert.equal(pkEditDv.getUint16(57, true), '2'.charCodeAt(0));

    // CM_CHECK_NICKNAME (0x0143)
    const nickFrm = wasm.gameBuildCheckNickname('ElyosHero');
    assert.ok(nickFrm.length > 7);
    const nickDv = new DataView(nickFrm.buffer, nickFrm.byteOffset);
    assert.equal(nickDv.getUint16(2, true), 0x0143);
    assert.equal(nickDv.getUint16(7, true), 'E'.charCodeAt(0));
  });

  await t.test('2. WASM Server Packet Decoders decode full 76B appearance, deletionTime, SM_CHARACTER_SELECT & SM_NICKNAME_CHECK_RESPONSE', async () => {
    const wasm = new CryEngineWasmClient();
    await wasm.init();
    wasm.resetGameNet();

    // 2a. SM_CHARACTER_LIST (op 199) with full 49 sliders + creationDate + deletionTime
    const charListPayload = new Uint8Array(11 + 766);
    const clDv = new DataView(charListPayload.buffer);
    charListPayload[0] = 2;
    clDv.setUint32(1, 77777, true);
    charListPayload[10] = 1;
    const slidersIn = new Array(49).fill(0);
    slidersIn[4] = 0xE8;
    slidersIn[28] = 0x1A;
    slidersIn[45] = 0x22;
    buildPlayerInfoRecord(charListPayload, 11, {
      objectId: 9090,
      name: 'SlidersPro',
      gender: 1,
      race: 0,
      classId: 4,
      level: 45,
      creationDate: 1700000123,
      deletionTime: 1700086523,
      appearance: {
        voice: 2,
        skinRGB: 0xFFD9B29E,
        hairRGB: 0xFF3355AA,
        eyeRGB: 0xFF44AA66,
        lipRGB: 0xFFCC4455,
        face: 14,
        hair: 26,
        sliders: slidersIn,
        height: 1.07
      }
    });
    const clDec = wasm.gameDecryptServerPacket(encodeGameServerPacket(199, charListPayload));
    assert.equal(clDec.ok, true);
    assert.equal(clDec.event?.type, 'SM_CHARACTER_LIST');
    const c0 = clDec.event.characters[0];
    assert.equal(c0.objectId, 9090);
    assert.equal(c0.creationDate, 1700000123);
    assert.equal(c0.deletionTime, 1700086523);
    assert.equal(c0.appearance.voice, 2);
    assert.equal(c0.appearance.face, 14);
    assert.equal(c0.appearance.hair, 26);
    assert.equal(c0.appearance.sliders.length, 49);
    assert.equal(c0.appearance.sliders[4], 0xE8);
    assert.equal(c0.appearance.sliders[28], 0x1A);
    assert.equal(c0.appearance.sliders[45], 0x22);
    assert.ok(Math.abs(c0.appearance.height - 1.07) < 1e-4);

    // 2b. SM_CREATE_CHARACTER (op 200 / 0xC8)
    const createOkPayload = new Uint8Array(4 + 616 + 136);
    const crDv = new DataView(createOkPayload.buffer);
    crDv.setUint32(0, 0, true);
    buildPlayerInfoRecord(createOkPayload, 4, {
      objectId: 9191,
      name: 'BrandNew',
      classId: 22,
      appearance: { voice: 1, face: 5, hair: 11, create_slide_head_01: 18, height: 0.94 }
    });
    const crDec = wasm.gameDecryptServerPacket(encodeGameServerPacket(200, createOkPayload));
    assert.equal(crDec.ok, true);
    assert.equal(crDec.event?.type, 'SM_CREATE_CHARACTER');
    assert.equal(crDec.event?.code, 0);
    assert.equal(crDec.event?.character?.name, 'BrandNew');
    assert.equal(crDec.event?.character?.appearance?.hair, 11);
    assert.equal(crDec.event?.character?.appearance?.sliders?.[4], 18);

    // 2c. SM_CHARACTER_SELECT (op 176): mode 0, 1, 2
    const sel0 = wasm.gameDecryptServerPacket(encodeGameServerPacket(176, new Uint8Array([0])));
    assert.equal(sel0.event?.type, 'SM_CHARACTER_SELECT');
    assert.equal(sel0.event?.mode, 0);

    const sel2Payload = new Uint8Array(12);
    const s2Dv = new DataView(sel2Payload.buffer);
    sel2Payload[0] = 2;
    s2Dv.setUint16(1, 3, true);
    sel2Payload[3] = 1; // wrong
    s2Dv.setUint32(4, 2, true); // wrongCount
    s2Dv.setUint32(8, 5, true); // maxWrong
    const sel2 = wasm.gameDecryptServerPacket(encodeGameServerPacket(176, sel2Payload));
    assert.equal(sel2.ok, true);
    assert.equal(sel2.event?.type, 'SM_CHARACTER_SELECT');
    assert.equal(sel2.event?.mode, 2);
    assert.equal(sel2.event?.wrong, true);
    assert.equal(sel2.event?.wrongCount, 2);
    assert.equal(sel2.event?.maxWrong, 5);

    // 2d. SM_NICKNAME_CHECK_RESPONSE (op 233)
    const nickOk = wasm.gameDecryptServerPacket(encodeGameServerPacket(233, new Uint8Array([0])));
    assert.equal(nickOk.ok, true);
    assert.equal(nickOk.event?.type, 'SM_NICKNAME_CHECK_RESPONSE');
    assert.equal(nickOk.event?.code, 0);

    const nickBusy = wasm.gameDecryptServerPacket(encodeGameServerPacket(233, new Uint8Array([10])));
    assert.equal(nickBusy.event?.type, 'SM_NICKNAME_CHECK_RESPONSE');
    assert.equal(nickBusy.event?.code, 10);
  });

  await t.test('3. Real Client PAK Catalogs (CreateInfos, FeaturedPresets, XMLs & login voice preview)', async () => {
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
      const wasm = new CryEngineWasmClient();
      await wasm.init();

      const info = await wasm.loadCreateInfosAsync();
      for (const code of ['lm', 'lf', 'dm', 'df']) {
        assert.ok(info[code], `Missing CreateInfos entry for ${code}`);
        assert.ok(info[code].hairCount >= 40, `Expected >=40 hairs for ${code}, got ${info[code].hairCount}`);
        assert.ok(info[code].faceCount >= 20, `Expected >=20 faces for ${code}`);
        assert.ok(info[code].hairColors.length >= 10, `Expected >=10 hair colors for ${code}`);
        assert.ok(info[code].skinColors.length >= 10, `Expected >=10 skin colors for ${code}`);
        assert.ok(info[code].eyeColors.length >= 10, `Expected >=10 eye colors for ${code}`);
        assert.ok(info[code].lipColors.length >= 10, `Expected >=10 lip colors for ${code}`);
      }

      const featuredLf = await wasm.listFeaturedPresetsAsync('lf');
      assert.ok(featuredLf.length >= 1, 'Expected real FeaturedPresets for lf');
      const preset = await wasm.loadCustomPresetAsync(featuredLf[0].preset);
      assert.ok(preset, `Expected preset_${featuredLf[0].preset}.xml to decode cleanly`);
      assert.equal(preset.sliders.length, 49);
      assert.ok(preset.face >= 1 && preset.hair >= 1);
      assert.ok(preset.height >= 0.85 && preset.height <= 1.15);

      await wasm.locateAndMountMissingPaks([
        'ui/ui_serverselect.xml',
        'ui/select_char_dialog_new.xml',
        'ui/game/second_password_dialog.xml',
        'ui/UI_Create.xml'
      ]);
      for (const rel of ['ui_serverselect.xml', 'select_char_dialog_new.xml', 'second_password_dialog.xml', 'ui_create.xml']) {
        const found = (wasm.listEntries('.xml') || []).find((e) => e.toLowerCase().endsWith(rel));
        assert.ok(found, `Expected ${rel} mounted in VFS`);
        const dec = await wasm.decodeXmlFromPakAsync(found);
        assert.equal(dec.ok, true, `Expected ${found} XML to decode cleanly`);
      }

      const voiceRes = await wasm.playVoicePreviewAsync({ race: 0, gender: 1, classId: 5, voiceIdx: 0 });
      assert.equal(voiceRes.ok, true, 'Expected real vlogin1_*.ogg voice preview from login.pak');
      assert.ok(/vlogin1_.*\.ogg$/i.test(voiceRes.path));
    } finally {
      globalThis.fetch = origFetch;
      await new Promise((resolve) => testServer.close(resolve));
      if (prevPath === undefined) delete process.env.AION_CLIENT_PATH;
      else process.env.AION_CLIENT_PATH = prevPath;
    }
  });

  await t.test('4. AionProtocolClient handles PlayFail, Passkey prompt, Nickname check & 76B creation payload', () => {
    const sentFrames = [];
    const playFailEvents = [];
    const passkeyEvents = [];
    const nickEvents = [];
    const builtCustom = [];

    const mockWasm = {
      initialized: true,
      loginAccountName: 'AccTest',
      gameBuildCharacterPasskey: (args) => {
        sentFrames.push({ kind: 'passkey', args });
        return new Uint8Array([0x39, 0x00, 0xA0, 0x01, 0x00, 0x00, 0x00]);
      },
      gameBuildCheckNickname: (nick) => {
        sentFrames.push({ kind: 'nick', nick });
        return new Uint8Array([0x0D, 0x00, 0x43, 0x01, 0x00, 0x00, 0x00]);
      },
      gameBuildCreateCharacter: (args) => {
        builtCustom.push(args);
        return new Uint8Array(168);
      },
      gameBuildPing: () => new Uint8Array([0x04, 0x00, 0xC6, 0x00]),
      gameDecryptServerPacket: (bytes) => {
        const op = bytes[0];
        if (op === 176) return { ok: true, event: { type: 'SM_CHARACTER_SELECT', mode: 2, isWrong: true, wrongCount: 1, maxWrong: 5 } };
        if (op === 233) return { ok: true, event: { type: 'SM_NICKNAME_CHECK_RESPONSE', code: 0 } };
        return { ok: false };
      },
      loginDecryptServerPacket: () => ({ ok: true, event: { type: 'SM_PLAY_FAIL', reason: 9 } })
    };

    const proto = new AionProtocolClient(mockWasm, {
      onPlayFail: (ev) => playFailEvents.push(ev),
      onPasskeyPrompt: (ev) => passkeyEvents.push(ev),
      onNicknameCheck: (ev) => nickEvents.push(ev)
    });

    const transmitted = [];
    proto.ws = { readyState: 1, send: (buf) => transmitted.push(buf), close: () => {} };
    proto.phase = 'SERVER_LIST';

    proto._handleLoginPacket(new Uint8Array([0x01]));
    assert.equal(playFailEvents.length, 1);
    assert.equal(proto.phase, 'SERVER_LIST', 'SM_PLAY_FAIL must keep phase in SERVER_LIST');

    proto._handleGamePacket(new Uint8Array([176]));
    proto._handleGamePacket(new Uint8Array([233]));
    assert.equal(passkeyEvents.length, 1);
    assert.equal(passkeyEvents[0].wrongCount, 1);
    assert.equal(nickEvents.length, 1);
    assert.equal(nickEvents[0].code, 0);

    assert.equal(proto.submitPasskey({ type: 3, passkey: '135790' }), true);
    assert.equal(proto.checkNickname('ValidHero'), true);
    assert.equal(transmitted.length, 2);

    const sampleAppearance = { voice: 1, face: 8, hair: 22, hairRGB: 0xFFAA3311, height: 1.05 };
    proto.createCharacter({ charName: 'MyHero', gender: 1, race: 0, classId: 5, appearance: sampleAppearance });
    assert.equal(builtCustom.length, 1);
    assert.equal(builtCustom[0].appearance, sampleAppearance);

    proto.disconnect();
  });

  await t.test('5. CryUiRenderer & AionScene render Server Cards, 8-slot Sanctuary, Shuffled Passkey Pad & Step 3 live preview', async () => {
    const prevDoc = globalThis.document;
    const prevWin = globalThis.window;
    const prevRaf = globalThis.requestAnimationFrame;
    const prevLS = globalThis.localStorage;
    const lsMap = new Map();

    const mockRoot = createMockElement('div');
    const mockBody = createMockElement('body');
    globalThis.localStorage = {
      getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
      setItem: (k, v) => lsMap.set(k, String(v))
    };
    globalThis.requestAnimationFrame = () => 0;
    globalThis.window = { innerWidth: 1280, innerHeight: 720, addEventListener: () => {}, removeEventListener: () => {} };
    globalThis.document = {
      body: mockBody,
      hidden: false,
      pointerLockElement: null,
      hasFocus: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
      documentElement: { clientWidth: 1280, clientHeight: 720, style: { setProperty: () => {} } },
      createElement: (tag) => createMockElement(tag),
      getElementById: (id) => {
        if (id === 'cry-ui-root') return mockRoot;
        return mockRoot.querySelector(`#${id}`) || mockBody.querySelector(`#${id}`);
      }
    };

    try {
      // 5a. Exported helpers
      assert.equal(resolveClassSymbolState(1), '0');
      assert.equal(resolveClassSymbolState(10), '3');
      assert.equal(resolveServerStatusSkinName({ online: false }), 'v2_server_status_Gray');
      assert.equal(resolveServerStatusSkinName({ online: true, loadLevel: 3 }), 'v2_server_status_Red');
      assert.equal(packRgbBytesToAionColor([255, 16, 32]), 0xFF2010FF >>> 0);
      assert.equal(aionColorToCssHex(0xFF3C2B1A), '#1a2b3c');
      const digits = shuffleKeypadDigits();
      assert.deepEqual([...digits].sort(), ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);

      const passkeyCalls = [];
      const sanctuaryEvents = [];
      let returnToLoginCount = 0;

      const fakeCreateTree = {
        tag: 'Screen',
        attrs: { name: 'UI_Create' },
        children: [{
          tag: 'Dialog',
          attrs: { name: 'create_char_dialog', frame: '0,0,1920,1080' },
          children: [
            { tag: 'Widget', attrs: { name: 'char_name', type: 'editbox', frame: '800,900,200,30' } },
            { tag: 'Widget', attrs: { name: 'check_name', type: 'button', frame: '1010,900,80,30', text: 'Verificar' } },
            { tag: 'Widget', attrs: { name: 'next_button', type: 'button', frame: '900,960,120,36', text: 'Criar' } },
            { tag: 'Widget', attrs: { name: 'hair_color_01', type: 'button', frame: '100,200,24,24' } },
            { tag: 'Widget', attrs: { name: 'skin_color_02', type: 'button', frame: '130,200,24,24' } },
            { tag: 'Widget', attrs: { name: 'eye_color_03', type: 'button', frame: '160,200,24,24' } },
            { tag: 'Widget', attrs: { name: 'lip_color_04', type: 'button', frame: '190,200,24,24' } },
            { tag: 'Widget', attrs: { name: 'height_ruler', type: 'slide', frame: '100,240,180,20', min: '85', max: '115' } },
            { tag: 'Widget', attrs: { name: 'create_slide_head_01', type: 'slide', frame: '100,270,180,20', min: '-100', max: '100' } },
            { tag: 'Widget', attrs: { name: 'create_slide_body_01', type: 'slide', frame: '100,300,180,20', min: '-100', max: '100' } },
            { tag: 'Widget', attrs: { name: 'preset_btn_001', type: 'button', frame: '100,340,60,90' } },
            { tag: 'Widget', attrs: { name: 'create_head_detail_random', type: 'button', frame: '100,450,80,24' } },
            { tag: 'Widget', attrs: { name: 'create_body_detail_reset', type: 'button', frame: '190,450,80,24' } },
            { tag: 'Widget', attrs: { name: 'voice_listen', type: 'button', frame: '100,490,80,24' } }
          ]
        }]
      };

      const realWasm = new CryEngineWasmClient();
      await realWasm.init();
      const mockWasm = {
        initialized: true,
        constructor: CryEngineWasmClient,
        uiScreens: {
          serverSelect: {
            tree: {
              tag: 'Screen',
              attrs: { name: 'ui_serverselect' },
              children: [{
                tag: 'Dialog',
                attrs: { name: 'server_select_dialog', frame: '0,0,1920,1080' },
                children: [
                  { tag: 'Widget', attrs: { name: 'main_grid', type: 'static', skin: 'grid_bg', frame: '200,200,1520,600' } },
                  { tag: 'Widget', attrs: { name: 'start_button', type: 'button', frame: '860,840,200,40', text: 'Entrar' } },
                  { tag: 'Widget', attrs: { name: 'prev_button', type: 'button', frame: '620,840,200,40', text: 'Último servidor' } }
                ]
              }]
            }
          },
          charSelect: {
            tree: {
              tag: 'Screen',
              attrs: { name: 'UI_Select' },
              children: [{
                tag: 'Dialog',
                attrs: { name: 'select_char_dialog_new', frame: '0,0,1920,1080' },
                children: [
                  { tag: 'Widget', attrs: { name: 'char_list', type: 'container', frame: '1400,180,420,620' } },
                  { tag: 'Widget', attrs: { name: 'create_char_button', type: 'button', frame: '1400,820,200,36', text: 'Criar' } },
                  { tag: 'Widget', attrs: { name: 'select_server', type: 'button', frame: '1400,900,180,32', text: 'Reconectar' } }
                ]
              }]
            }
          },
          charCreate: { tree: fakeCreateTree }
        },
        listEntries: () => [],
        decodeXmlFromPakAsync: async () => ({ ok: false }),
        resolveClassDisplayNameSync: () => 'Gladiador',
        resolveWorldDisplayName: async () => 'Poeta',
        ensureClientCatalogsAsync: async () => {},
        resolveServerCardMeta: (id) => (id === 2
          ? { title: 'Classic Remake: Brasil', desc: 'Servidor clássico.', imageSkin: 'origin_server_dialog' }
          : null),
        loadCreateInfosAsync: async () => realWasm.loadCreateInfosAsync(),
        listFeaturedPresetsAsync: async () => [{ widgetPreset: '', preset: 'lf_01' }],
        loadCustomPresetAsync: async () => ({
          name: 'lf_01',
          face: 4,
          hair: 15,
          skinRGB: 0xFFEEC8B8,
          hairRGB: 0xFF993322,
          eyeRGB: 0xFF2266CC,
          lipRGB: 0xFFCC5566,
          sliders: new Array(49).fill(12).map((v, i) => (i === 41 ? 0 : v)),
          height: 1.06
        }),
        playVoicePreviewAsync: async () => ({ ok: true, path: 'vlogin1_fighter_fla.ogg' }),
        lookupString: (k) => (k === 'STR_LOBBY_SERVER__LAST_LOGIN' ? 'Último login' : '')
      };

      const scene = new AionScene(makeMockCanvas(), makeMockBackend(), {}, {
        engineMode: 'WASM_CRYENGINE',
        wasmClient: realWasm
      });
      scene.localCharWorldMatrix = Mat4.create();
      scene.localCharBaseMatrix = Mat4.create();
      scene.wasmSceneItems = [{
        isLocalSkinnedCharacter: true,
        gpuMaterial: { tintMask: 1, tintSkin: [1, 1, 1], tintHair: [1, 1, 1] },
        gpuSubmeshes: []
      }];
      let lastPreviewAppearance = null;

      const mockProto = {
        lastServerId: 2,
        maxCharacterSlots: 8,
        characters: [],
        submitPasskey: (args) => passkeyCalls.push(args),
        checkNickname: () => true,
        createCharacter: () => {},
        selectServer: () => {},
        returnToServerSelect: () => {}
      };

      const ui = new CryUiRenderer({
        wasmClient: mockWasm,
        protocolClient: mockProto,
        rootEl: mockRoot,
        onEnterCharSelect: (chars, previewChar) => sanctuaryEvents.push({ chars, previewChar }),
        onUpdateCharPreview: (previewChar) => {
          lastPreviewAppearance = previewChar.appearance;
          scene.updateLocalCharacterAppearance(previewChar.appearance);
        },
        onReturnToLogin: () => { returnToLoginCount += 1; }
      });

      // 5b. Server Cards + lastServer badge + offline playFail modal
      await ui.renderServerSelectScreen([
        { id: 1, name: 'Servidor Offline', online: false, charCount: 0, population: 0 },
        { id: 2, name: 'Classic Remake: Brasil', online: true, charCount: 3, population: 40 }
      ], { lastServerId: 2 });

      const cards = mockRoot.querySelectorAll('.cry-ui-server-card');
      const compatRows = mockRoot.querySelectorAll('.cry-ui-server-row');
      assert.equal(cards.length, 2);
      assert.equal(compatRows.length, 2);
      assert.ok(cards[1].classList.contains('selected'), 'Last server id=2 must be selected by default');
      const lastBadges = mockRoot.querySelectorAll('.cry-ui-server-card-lastlogin');
      assert.ok(lastBadges.some((b) => /Último login/i.test(b.textContent)), 'Server card must display Último login badge');

      ui.handlePlayFail({ reason: 9 });
      assert.ok(globalThis.document.getElementById('cry-ui-msgbox-backdrop'), 'handlePlayFail must open error dialog');
      ui.dismissMessageBox();

      // 5c. 0-character Sanctuary 8 slots + Reconectar invokes onReturnToLogin
      await ui.renderCharSelectScreen([]);
      assert.ok(sanctuaryEvents.some((ev) => ev.previewChar?._defaultEmpty === true), 'Empty char list must trigger Sanctuary 3D load with _defaultEmpty');
      const slotsEmpty = mockRoot.querySelectorAll('.cry-ui-char-slot');
      assert.equal(slotsEmpty.length, 8, 'Sanctuary must display all 8 fixed character slots when empty');
      assert.ok(slotsEmpty.every((s) => s.classList.contains('empty')));
      const reconnectBtn = mockRoot.querySelector('[data-xml-widget="select_server"]');
      assert.ok(reconnectBtn);
      await reconnectBtn.click();
      assert.equal(returnToLoginCount, 1, 'Clicking Reconectar from Sanctuary must restore login scene via onReturnToLogin');

      // 5d. Shuffled Passkey dialog (mode 1 auth) + digit keypad + backspace + submit
      await ui.openPasskeyDialog({ mode: 1 });
      const keypadBtns = [...mockBody.querySelectorAll('button'), ...mockRoot.querySelectorAll('button')]
        .filter((b) => /^[0-9]$/.test(String(b.textContent).trim()));
      assert.equal(keypadBtns.length, 10, 'Passkey virtual keypad must contain all 10 digits 0..9');
      const shownDigits = keypadBtns.map((b) => String(b.textContent).trim());
      assert.deepEqual([...shownDigits].sort(), ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);

      for (const ch of ['1', '2', '3', '4', '5', '6']) {
        const dBtn = keypadBtns.find((b) => String(b.textContent).trim() === ch);
        await dBtn.click();
      }
      const confirmPk = [...mockBody.querySelectorAll('button'), ...mockRoot.querySelectorAll('button')]
        .find((b) => /Confirmar|OK/i.test(String(b.textContent)));
      assert.ok(confirmPk);
      await confirmPk.click();
      assert.equal(passkeyCalls.length, 1);
      assert.equal(passkeyCalls[0].type, 3);
      assert.equal(passkeyCalls[0].passkey, '123456');

      // 5e. Char Create Step 3 interactive palette, sliders, preset, height_ruler & AionScene live scale update
      ui._createWizardState = {
        step: 3,
        race: 0,
        classId: 1,
        gender: 1,
        charName: '',
        appearance: {
          voice: 0,
          skinRGB: 0xFFDFC4B4,
          hairRGB: 0xFF3A2820,
          eyeRGB: 0xFF446688,
          lipRGB: 0xFFB56969,
          face: 1,
          hair: 1,
          sliders: new Array(49).fill(0),
          height: 1.0,
          heightPercent: 100
        }
      };
      await ui._renderCreateWizardStep(3);

      const hSlider = mockRoot.querySelector('[data-xml-widget="height_ruler"]');
      assert.ok(hSlider, 'Step 3 must wire height_ruler');
      hSlider.value = '112';
      await hSlider.dispatchEvent({ type: 'input' });
      assert.ok(Math.abs(ui._createWizardState.appearance.height - 1.12) < 1e-4);
      assert.ok(Math.abs(scene.wasmLocalCharScaleMul - 1.12) < 1e-4, 'height_ruler must scale AionScene localCharMatrix live');

      const headSlide1 = mockRoot.querySelector('[data-xml-widget="create_slide_head_01"]');
      assert.ok(headSlide1);
      headSlide1.value = '-30';
      await headSlide1.dispatchEvent({ type: 'input' });
      assert.equal(ui._createWizardState.appearance.sliders[4], 256 - 30);

      const hairSwatch1 = mockRoot.querySelector('[data-xml-widget="hair_color_01"]');
      assert.ok(hairSwatch1);
      await hairSwatch1.click();
      assert.ok(lastPreviewAppearance && lastPreviewAppearance.hairRGB !== 0);
      assert.ok(Array.isArray(scene.wasmSceneItems[0].gpuMaterial.tintHair));
      assert.notDeepEqual(scene.wasmSceneItems[0].gpuMaterial.tintHair, [1, 1, 1]);

      const presetBtn1 = mockRoot.querySelector('[data-xml-widget="preset_btn_001"]');
      assert.ok(presetBtn1);
      await presetBtn1.click();
      assert.equal(ui._createWizardState.appearance.hair, 15);
      assert.equal(ui._createWizardState.appearance.sliders[4], 12);
      assert.ok(Math.abs(scene.wasmLocalCharScaleMul - 1.06) < 1e-4);

      scene.destroy();
    } finally {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.localStorage = prevLS;
    }
  });
});
