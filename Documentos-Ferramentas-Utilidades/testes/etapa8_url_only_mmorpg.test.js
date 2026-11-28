// tests/etapa8_url_only_mmorpg.test.js
// Etapa 8 Verification: Macro-Fases 2-4 (Host VFS Autoritativo, URL-Only UX & Service Worker,
// ChatServer :10241, Multi-Session Isolation, CryMovie Cutscenes & Domain G-H Social/Endgame).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

import { CryEngineWasmClient } from '../../Código Fonte - Aion Web Port/frontend/js/wasm/CryEngineWasmClient.js';
import { AionProtocolClient } from '../../Código Fonte - Aion Web Port/frontend/js/net/AionProtocolClient.js';
import { CryUiRenderer } from '../../Código Fonte - Aion Web Port/frontend/js/ui/CryUiRenderer.js';
import { AionScene } from '../../Código Fonte - Aion Web Port/frontend/js/scene/AionScene.js';
import { AionWsTcpProxy } from '../../Código Fonte - Aion Web Port/backend/AionWsTcpProxy.js';
import { configManager } from '../../Código Fonte - Aion Web Port/backend/ConfigManager.js';
import { SessionManager } from '../../Código Fonte - Aion Web Port/backend/SessionManager.js';
import server from '../../Código Fonte - Aion Web Port/backend/server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(path.dirname(__filename), '..', '..');
const ROOT_DIR = path.join(REPO_ROOT, 'Código Fonte - Aion Web Port');
const FINAL_ROOT = path.join(REPO_ROOT, 'Compilação Final');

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

function decodeTxWireOpcode(frameBytes) {
  const buf = Buffer.from(frameBytes);
  assert.ok(buf.length >= 7, `Expected TX frame >= 7 bytes, got ${buf.length}`);
  const wireOp = buf.readUInt16LE(2);
  const invOp = buf.readUInt16LE(5);
  assert.equal((wireOp ^ invOp) & 0xffff, 0xffff, 'TX wireOp complement check failed');
  return wireOp;
}

function writeWStr(str) {
  const out = Buffer.alloc((str.length + 1) * 2);
  for (let i = 0; i < str.length; i++) {
    out.writeUInt16LE(str.charCodeAt(i), i * 2);
  }
  out.writeUInt16LE(0, str.length * 2);
  return out;
}

function writeWStrUnits(str) {
  const out = Buffer.alloc(str.length * 2);
  for (let i = 0; i < str.length; i++) {
    out.writeUInt16LE(str.charCodeAt(i), i * 2);
  }
  return out;
}

function makeFakeElement(tag = 'div', ownerDoc = null) {
  const listeners = new Map();
  const classes = new Set();
  const children = [];
  let textVal = '';
  const el = {
    tagName: tag.toUpperCase(),
    id: '',
    type: '',
    value: '',
    placeholder: '',
    className: '',
    dataset: {},
    style: {
      setProperty(k, v) { this[k] = v; },
      removeProperty(k) { delete this[k]; }
    },
    children,
    parentNode: null,
    classList: {
      add: (...cls) => cls.forEach((c) => classes.add(c)),
      remove: (...cls) => cls.forEach((c) => classes.delete(c)),
      contains: (c) => classes.has(c)
    },
    appendChild(child) {
      if (!child) return child;
      child.parentNode = this;
      children.push(child);
      if (child.id && ownerDoc?._byId) ownerDoc._byId.set(child.id, child);
      return child;
    },
    removeChild(child) {
      const idx = children.indexOf(child);
      if (idx >= 0) children.splice(idx, 1);
      if (child?.id && ownerDoc?._byId) ownerDoc._byId.delete(child.id);
      if (child) child.parentNode = null;
      return child;
    },
    remove() {
      this.parentNode?.removeChild?.(this);
    },
    querySelectorAll(sel) {
      const res = [];
      const walk = (n) => {
        for (const ch of (n.children || [])) {
          if (sel.startsWith('#') && ch.id === sel.slice(1)) res.push(ch);
          else if (sel.startsWith('.') && ch.classList?.contains?.(sel.slice(1))) res.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return res;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    addEventListener(evt, fn) {
      if (!listeners.has(evt)) listeners.set(evt, []);
      listeners.get(evt).push(fn);
    },
    removeEventListener() {},
    trigger(evt, evObj = {}) {
      for (const fn of (listeners.get(evt) || [])) fn({ stopPropagation() {}, preventDefault() {}, ...evObj });
    },
    focus() {},
    pause() {},
    getBoundingClientRect() { return { left: 0, top: 0, width: 1280, height: 720 }; },
    get innerHTML() { return ''; },
    set innerHTML(v) { if (!v) children.length = 0; },
    get textContent() { return textVal; },
    set textContent(v) { textVal = String(v ?? ''); },
    getContext() { return null; }
  };
  return el;
}

function makeFakeDom() {
  const byId = new Map();
  const fakeDoc = {
    _byId: byId,
    body: null,
    documentElement: null,
    addEventListener() {},
    removeEventListener() {},
    createElement(tag) { return makeFakeElement(tag, fakeDoc); },
    getElementById(id) { return byId.get(id) || null; },
    querySelectorAll() { return []; }
  };
  fakeDoc.body = makeFakeElement('body', fakeDoc);
  fakeDoc.documentElement = fakeDoc.body;
  return fakeDoc;
}

function httpRequest(port, urlPath, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: urlPath, method, headers },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks)
        }));
      }
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

test('Etapa 8 - Macro-Fases 2-4, Host VFS, URL-Only UX, ChatServer, CryMovie & Domain G-H', async (t) => {
  await t.test('1. Host VFS Autoritativo, headers imutaveis + ETag/304, ConfigManager e Proxy :10241', async () => {
    assert.equal(configManager.isHostVfsAuthoritative(), true);

    const proxy = new AionWsTcpProxy();
    const chatRes = proxy.resolveTarget('/ws/aion?target=chat');
    assert.equal(chatRes.ok, true);
    assert.equal(chatRes.target, 'chat');
    assert.equal(chatRes.port, 10241);
    const blockedChat = proxy.resolveTarget('/ws/aion?target=chat&host=169.254.169.254&port=80');
    assert.equal(blockedChat.ok, false);
    assert.equal(blockedChat.code, 'TARGET_NOT_ALLOWED');
    proxy.closeAll();

    // Service Worker & URL-Only index checks
    const swPath = path.join(ROOT_DIR, 'frontend', 'sw.js');
    assert.ok(fs.existsSync(swPath), 'public/sw.js must exist');
    const swText = fs.readFileSync(swPath, 'utf-8');
    assert.ok(swText.includes('app.js?v=etapa8') && swText.includes("url.pathname.startsWith('/api/')"));

    const wasmBytes = fs.readFileSync(path.join(FINAL_ROOT, 'frontend', 'wasm', 'aion_cryengine.wasm'));
    assert.equal(wasmBytes.subarray(0, 4).toString('binary'), '\x00asm');

    // HTTP Server Fixture for /api/status, /api/vfs/config, immutable /api/byoc/pak & ETag 304
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aion_etapa8_vfs_'));
    const pakDir = path.join(tmpDir, 'Data');
    fs.mkdirSync(pakDir, { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'bin64'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'bin64', 'Aion.bin'), Buffer.from('MZTEST'));
    fs.writeFileSync(path.join(pakDir, 'etapa8_test.pak'), Buffer.from('AION_VFS_IMMUTABLE_PAK_DATA'));

    const prevClient = process.env.AION_CLIENT_PATH;
    const prevRaw = configManager.rawConfig.AION_CLIENT_PATH;
    process.env.AION_CLIENT_PATH = tmpDir;
    configManager.rawConfig.AION_CLIENT_PATH = tmpDir;
    configManager.lruCache.clear();

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    try {
      const stRes = await httpRequest(port, '/api/status');
      assert.equal(stRes.status, 200);
      const stJson = JSON.parse(stRes.body.toString('utf-8'));
      assert.equal(stJson.hostAuthoritativeVfs, true);
      assert.equal(stJson.urlOnlyPlay, true);
      assert.equal(stJson.chatProxyTarget, '/ws/aion?target=chat');

      const cfgRes = await httpRequest(port, '/api/vfs/config');
      assert.equal(cfgRes.status, 200);
      const cfgJson = JSON.parse(cfgRes.body.toString('utf-8'));
      assert.equal(cfgJson.hostAuthoritativeVfs, true);
      assert.equal(cfgJson.network.chatPort, 10241);

      const pakRes = await httpRequest(port, '/api/byoc/pak?path=Data/etapa8_test.pak');
      assert.equal(pakRes.status, 200);
      assert.ok(String(pakRes.headers['cache-control'] || '').includes('immutable'));
      assert.ok(pakRes.headers['etag']);

      const notModRes = await httpRequest(port, '/api/byoc/pak?path=Data/etapa8_test.pak', {
        headers: { 'If-None-Match': pakRes.headers['etag'] }
      });
      assert.equal(notModRes.status, 304);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      if (prevClient === undefined) delete process.env.AION_CLIENT_PATH;
      else process.env.AION_CLIENT_PATH = prevClient;
      if (prevRaw === undefined) delete configManager.rawConfig.AION_CLIENT_PATH;
      else configManager.rawConfig.AION_CLIENT_PATH = prevRaw;
      configManager.lruCache.clear();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await t.test('2. Multi-Session MMORPG Isolation & ChatServer (:10241) Binary Handshake/Messaging', async () => {
    const sessMgr = new SessionManager({ maxPlayers: 10, maxSessionsPerDevice: 4 });
    const sA = sessMgr.acquireSession('PlayerAlpha', 'inst-a', { ip: '127.0.0.1', country: 'BR', deviceId: 'dev-a' });
    const sB = sessMgr.acquireSession('PlayerBeta', 'inst-b', { ip: '127.0.0.1', country: 'BR', deviceId: 'dev-b' });
    assert.equal(sA.ok, true);
    assert.equal(sB.ok, true);
    assert.notEqual(sA.session.sessionId, sB.session.sessionId);
    const crossDenied = sessMgr.validateSessionAccess(sA.session.sessionId, sB.session.sessionId, sB.session.clientToken);
    assert.equal(crossDenied.ok, false);
    assert.equal(crossDenied.code, 'ERR_CROSS_SESSION_FORBIDDEN');
    sessMgr.close();

    const wasm = new CryEngineWasmClient();
    await wasm.init();

    // ChatServer TX frame encoding: [u16 len][u8 opcode][payload]
    const iniFrame = wasm.netChatBuildIni();
    assert.equal(iniFrame.byteLength, 18);
    assert.equal(Buffer.from(iniFrame).readUInt16LE(0), 18);
    assert.equal(iniFrame[2], 0x30);

    const authFrame = wasm.netChatBuildSignatureLogin(1, 50001, 'Kael@1.AION', 'player1', new Uint8Array([1, 2, 3, 4]));
    assert.equal(Buffer.from(authFrame).readUInt16LE(0), authFrame.byteLength);
    assert.equal(authFrame[2], 0x05);

    const joinFrame = wasm.netChatBuildJoinChannel(7, '@\u0001trade_Sanctum\u00011.0.AION.KOR');
    assert.equal(joinFrame[2], 0x10);

    const msgFrame = wasm.netChatBuildChannelMessage(99, 'WTS Greater Running Scroll');
    assert.equal(msgFrame[2], 0x18);

    // ChatServer RX decoding: SM_CHAT_INI (0x31), SM_PLAYER_AUTH_RESPONSE (0x02), SM_CHANNEL_RESPONSE (0x11), SM_CHANNEL_CHATTING (0x1A)
    assert.equal(wasm.netChatDecryptPacket(Buffer.from([0x31, 0x40, 2, 0, 0, 0, 0, 0]))?.type, 'SM_CHAT_INI');
    assert.equal(wasm.netChatDecryptPacket(Buffer.from([0x02, 0x40, 1, 0, 0, 0, 0, 0, 0x22, 0x08]))?.type, 'SM_PLAYER_AUTH_RESPONSE');

    const chanRsp = Buffer.alloc(12);
    chanRsp[0] = 0x11; chanRsp[1] = 0x40;
    chanRsp.writeUInt32LE(7, 2);
    chanRsp.writeUInt32LE(404, 8);
    const chanEv = wasm.netChatDecryptPacket(chanRsp);
    assert.equal(chanEv.type, 'SM_CHANNEL_RESPONSE');
    assert.equal(chanEv.channelId, 404);

    const senderIdBuf = writeWStrUnits('Aria@1.AION');
    const txtBuf = writeWStrUnits('LFG Fire Temple');
    const chatMsgBody = Buffer.concat([
      Buffer.from([0x1A, 0]),
      Buffer.alloc(8),
      Buffer.from(new Uint32Array([404, 12345]).buffer),
      Buffer.alloc(5),
      Buffer.from(new Uint16Array(['Aria@1.AION'.length]).buffer),
      senderIdBuf,
      Buffer.from(new Uint16Array(['LFG Fire Temple'.length]).buffer),
      txtBuf
    ]);
    const chatEv = wasm.netChatDecryptPacket(chatMsgBody);
    assert.equal(chatEv.type, 'SM_CHANNEL_CHATTING');
    assert.equal(chatEv.channelId, 404);
    assert.equal(chatEv.senderName, 'Aria');
    assert.equal(chatEv.text, 'LFG Fire Temple');
  });

  await t.test('3. CryMovie In-Engine Cutscenes (Spline Camera + Quat SLERP + Subtitles + Audio + CM_PLAY_MOVIE_END)', async () => {
    const wasm = new CryEngineWasmClient();
    await wasm.init();

    const seqXml = `<Sequence EndTime="10.0" Flags="0" Name="cs_unit_test" StartTime="0" TextFile="cs_unit_test.xml">
 <Nodes>
  <Node GroupName="default" Id="0" Name="Scene" Type="2">
   <Track ParamId="8"><Key node="C01" time="0" /><Key node="C02" time="5.0" /></Track>
   <Track ParamId="44"><Key fade_in="on" fade_in_time="2.0" letter_box="on" time="0" /></Track>
   <Track ParamId="47"><Key Label="P01" time="0.5" /><Key time="4.0" /></Track>
   <Track ParamId="9"><Key filename="sounds\\cutscene\\AB1\\cs_ab1_001_bgm_L.ogg" time="0" volume="200" duration="10" /></Track>
  </Node>
  <Node EntityClass="CameraSource" FOV="55" Name="C01" Pos="100,200,50" Rotate="1,0,0,0" Type="3">
   <Track ParamId="1"><Key time="0" value="100,200,50" /><Key time="5.0" value="120,240,70" /></Track>
   <Track ParamId="2"><Key time="0" value="1,0,0,0" /><Key time="5.0" value="0.7071068,0,0,0.7071068" /></Track>
   <Track ParamId="0"><Key time="0" value="55" /><Key time="5.0" value="75" /></Track>
  </Node>
  <Node EntityClass="CameraSource" FOV="65" Name="C02" Pos="300,400,90" Rotate="1,0,0,0" Type="3" />
 </Nodes>
</Sequence>`;
    const subXml = Buffer.concat([
      Buffer.from([0xFF, 0xFE]),
      Buffer.from('<?xml version="1.0" encoding="utf-16"?><CutSceneText><Text label="P01">Salve Atreia.</Text></CutSceneText>', 'utf16le')
    ]);

    assert.equal(wasm.movieLoadSeqBytes('cs_unit_test.seq', Buffer.from(seqXml, 'utf-8')), true);
    assert.equal(wasm.movieLoadSubtitlesBytes(subXml), true);
    assert.equal(wasm.moviePlay({ cutsceneId: 901, isMovie: false, objectId: 42, questId: 1001, canSkip: true }), true);

    assert.equal(wasm.movieStep(2.5), true);
    const mid = wasm.movieGetState();
    assert.equal(mid.playing, true);
    assert.equal(mid.activeCam, 'C01');
    assert.equal(mid.letterbox, true);
    assert.equal(mid.subtitleLabel, 'P01');
    assert.equal(mid.subtitleText, 'Salve Atreia.');
    assert.ok(mid.audioCues.length === 1 && mid.audioCues[0].filename.includes('cs_ab1_001_bgm_L.ogg'));
    // CryEngine Z-up -> Web Y-up interpolation: x ~ 110, y(CryZ) ~ 60, z(-CryY) ~ -220
    assert.ok(Math.abs(mid.pos[0] - 110) < 2.0);
    assert.ok(Math.abs(mid.pos[1] - 60) < 2.0);
    assert.ok(Math.abs(mid.pos[2] - (-220)) < 2.0);
    assert.ok(Math.abs(mid.fovDeg - 65) < 2.0);

    // Cut to C02 at t=5.0..6.0
    assert.equal(wasm.movieStep(3.5), true);
    const cam2 = wasm.movieGetState();
    assert.equal(cam2.activeCam, 'C02');
    assert.ok(Math.abs(cam2.pos[0] - 300) < 0.1);

    // Finish sequence at 10s
    assert.equal(wasm.movieStep(5.0), false);
    const doneState = wasm.movieGetState();
    assert.equal(doneState.finished, true);

    // Real client CutScenes.xml + cs_ab1_001.seq check if available
    const cutPak = path.join('D:\\GameForge\\aionclassic', 'Data', 'cutscene', 'cutscene.pak');
    if (fs.existsSync(cutPak)) {
      wasm.mountPak('cutscene.pak', fs.readFileSync(cutPak));
      const added = wasm.movieIndexCatalog('CutScenes.xml', false);
      assert.ok(added > 100, `Expected >100 real CutScenes.xml entries, got ${added}`);
      const cs11 = wasm.movieLookup(11, false);
      assert.ok(cs11 && cs11.file.toLowerCase().includes('.seq'));
      assert.equal(wasm.movieLoadSeqFromPak('cs_ab1_001.seq'), true);
      wasm.moviePlay({ cutsceneId: 0, isMovie: false });
      wasm.movieStep(12.0);
      assert.equal(wasm.movieGetState().activeCam, 'C02');
    }

    // Scene override + CM_PLAY_MOVIE_END wiring
    const sentEnd = [];
    const origDoc3 = globalThis.document;
    const origWin3 = globalThis.window;
    const origRaf3 = globalThis.requestAnimationFrame;
    const origCaf3 = globalThis.cancelAnimationFrame;
    const fakeDoc3 = makeFakeDom();
    const mockCanvas = fakeDoc3.createElement('canvas');
    mockCanvas.width = 1280;
    mockCanvas.height = 720;
    mockCanvas.clientWidth = 1280;
    mockCanvas.clientHeight = 720;
    let nextGpuId = 1;
    const mockBackend = {
      type: 'webgpu',
      isWebGPU: true,
      resize() {},
      createVertexBuffer() { return { id: nextGpuId++ }; },
      createIndexBuffer() { return { id: nextGpuId++ }; },
      createTextureFromRGBA() { return { id: nextGpuId++ }; },
      createBuffer() { return { id: nextGpuId++ }; },
      updateBuffer() {},
      deleteBuffer() {},
      createTexture() { return { id: nextGpuId++ }; },
      createMaterial(p) { return { id: nextGpuId++, ...p }; },
      deleteTexture() {},
      beginFrame() {},
      endFrame() {},
      drawIndexed() {},
      dispose() {}
    };
    globalThis.document = fakeDoc3;
    globalThis.window = { innerWidth: 1280, innerHeight: 720, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
    globalThis.requestAnimationFrame = () => 1;
    globalThis.cancelAnimationFrame = () => {};
    let scene = null;
    try {
      scene = new AionScene(mockCanvas, mockBackend, {}, {
        engineMode: 'WASM_CRYENGINE',
        wasmClient: wasm,
        onCutsceneEnded: (cur) => {
          sentEnd.push(wasm.gameBuildPlayMovieEnd(cur.isMovie ? 1 : 0, cur.objectId, cur.questId, cur.cutsceneId, cur.canSkip ? 1 : 0));
        }
      });
      scene.running = false;
      wasm.movieLoadSeqBytes('cs_unit_test.seq', Buffer.from(seqXml, 'utf-8'));
      await scene.startCryMovieCutscene({ isMovie: false, objectId: 42, questId: 1001, cutsceneId: 901, canSkip: true });
      scene.stopCryMovieCutscene(true);
      assert.equal(sentEnd.length, 1);
      assert.equal(decodeTxWireOpcode(sentEnd[0]), 0x0123);
    } finally {
      scene?.dispose?.();
      globalThis.document = origDoc3;
      globalThis.window = origWin3;
      globalThis.requestAnimationFrame = origRaf3;
      globalThis.cancelAnimationFrame = origCaf3;
    }
  });

  await t.test('4. Domain G-H Codecs & UI (Question, Group/Alliance, Legion, Friends, Mail, Broker, Siege)', async () => {
    const wasm = new CryEngineWasmClient();
    await wasm.init();
    const sentFrames = [];
    const protocol = new AionProtocolClient(wasm, { autoConnectChat: false });
    protocol.phase = 'IN_WORLD';
    protocol.ws = { readyState: 1, send: (f) => sentFrames.push(new Uint8Array(f)) };

    const origDoc = globalThis.document;
    const origWin = globalThis.window;
    const fakeDoc = makeFakeDom();
    globalThis.document = fakeDoc;
    globalThis.window = { innerWidth: 1280, innerHeight: 720, addEventListener() {}, removeEventListener() {} };

    try {
      const ui = new CryUiRenderer({ wasmClient: wasm, protocolClient: protocol });
      ui.rootEl = fakeDoc.createElement('div');
      ui._hudWidgets = { hud: ui.rootEl };

      // SM_PLAY_MOVIE (op 104)
      const mvPayload = Buffer.alloc(15);
      mvPayload[0] = 0; mvPayload.writeUInt32LE(77, 1); mvPayload.writeUInt32LE(10000, 5); mvPayload.writeUInt32LE(11, 9);
      const mvDec = wasm.gameDecryptServerPacket(encodeGameServerPacket(104, mvPayload));
      assert.equal(mvDec.event.type, 'SM_PLAY_MOVIE');
      assert.equal(mvDec.event.cutsceneId, 11);

      // SM_QUESTION_WINDOW (op 52) + CM_QUESTION_RESPONSE (0x00C0)
      const qBuf = Buffer.concat([
        Buffer.from(new Uint32Array([60000]).buffer),
        writeWStr('Aria'), writeWStr(''), writeWStr(''),
        Buffer.from(new Uint32Array([0]).buffer),
        Buffer.from([0]),
        Buffer.from(new Uint32Array([555, 0]).buffer)
      ]);
      const qEv = wasm.gameDecryptServerPacket(encodeGameServerPacket(52, qBuf)).event;
      assert.equal(qEv.type, 'SM_QUESTION_WINDOW');
      assert.equal(qEv.code, 60000);
      assert.equal(qEv.params[0], 'Aria');
      protocol._handleGamePacket(encodeGameServerPacket(52, qBuf));
      const qModal = ui.showQuestionModal(qEv);
      assert.ok(qModal);
      protocol.sendQuestionResponse(qEv.code, true, qEv.senderId);
      assert.equal(decodeTxWireOpcode(sentFrames.at(-1)), 0x00C0);

      // SM_GROUP_INFO (op 89) + SM_GROUP_MEMBER_INFO (op 90)
      const gInfo = Buffer.concat([
        Buffer.from(new Uint32Array([9001, 1001, 0, 0, 1, 2, 3, 4, 5, 6, 7, 2]).buffer),
        Buffer.from([0]),
        Buffer.from(new Uint32Array([1, 0]).buffer),
        writeWStr('PtAtreia')
      ]);
      protocol._handleGamePacket(encodeGameServerPacket(89, gInfo));
      const gmBuf = Buffer.alloc(72);
      gmBuf.writeUInt32LE(9001, 0); gmBuf.writeUInt32LE(1002, 4);
      gmBuf.writeUInt32LE(5000, 8); gmBuf.writeUInt32LE(4200, 12);
      gmBuf[56] = 1; gmBuf[58] = 65; gmBuf[59] = 13; // ENTER=13
      protocol._handleGamePacket(encodeGameServerPacket(90, Buffer.concat([gmBuf, writeWStr('ClericBR')])));
      assert.equal(protocol.groupInfo.name, 'PtAtreia');
      assert.equal(protocol.groupMembers.get(1002).name, 'ClericBR');
      const partyEl = ui.updateGroupPartyPanel({ info: protocol.groupInfo, members: protocol.groupMembers });
      assert.ok(partyEl);

      // SM_LEGION_INFO (op 109) + SM_LEGION_MEMBERLIST (op 156) + CM_LEGION (0x00FF)
      const legBuf = Buffer.concat([
        writeWStr('LostAcademy'),
        Buffer.from([5]),
        Buffer.from(new Uint32Array([1]).buffer),
        Buffer.from(new Uint16Array([0xFFFF, 0x0FFF, 0x00FF, 0]).buffer),
        Buffer.from(new Uint32Array([12000, 0, 0, 0]).buffer),
        writeWStr(''), // 0 announcements terminator
        writeWStr('Bem vindo'),
        Buffer.from([0]), Buffer.from(new Uint16Array([1]).buffer),
        Buffer.from(new Uint32Array([10, 20, 2, 500, 0, 77, 0, 314, 0, 0]).buffer)
      ]);
      protocol._handleGamePacket(encodeGameServerPacket(109, legBuf));
      assert.equal(protocol.legionInfo.name, 'LostAcademy');
      assert.equal(protocol.legionInfo.essence, 77);
      protocol.sendLegionAction(0x08, 0, '', '');
      assert.equal(decodeTxWireOpcode(sentFrames.at(-1)), 0x00FF);

      // SM_FRIEND_LIST (op 131) + CM_FRIEND_ADD (0x013D) / DEL (0x0102)
      const flHead = Buffer.alloc(3); flHead.writeUInt16LE(0xFFFF, 0); // -1 count
      const flEntry = Buffer.concat([
        Buffer.from(new Uint32Array([888]).buffer),
        writeWStr('GladiadorX'),
        Buffer.from(new Uint32Array([65, 1]).buffer),
        Buffer.from([1]),
        Buffer.from(new Uint32Array([210040000, 0]).buffer),
        writeWStr('Nota'),
        Buffer.from([0]),
        writeWStr('')
      ]);
      protocol._handleGamePacket(encodeGameServerPacket(131, Buffer.concat([flHead, flEntry])));
      assert.equal(protocol.friends.get('gladiadorx').level, 65);
      protocol.sendFriendAdd('GladiadorX', '');
      assert.equal(decodeTxWireOpcode(sentFrames.at(-1)), 0x013D);

      // SM_MAIL_SERVICE (op 160 sid=0, sid=2) + CM_SEND_MAIL (0x017E)
      const mailList = Buffer.concat([
        Buffer.from([2]),
        Buffer.from(new Uint32Array([1001]).buffer),
        Buffer.from([0]),
        Buffer.from(new Uint16Array([0xFFFF]).buffer), // -1 letter
        Buffer.from(new Uint32Array([99001]).buffer),
        writeWStr('ShugoExpress'),
        writeWStr('Entrega'),
        Buffer.from([0]),
        Buffer.from(new Uint32Array([1700000000, 0]).buffer),
        Buffer.from(new BigUint64Array([50000n, 0n]).buffer),
        Buffer.from([1])
      ]);
      protocol._handleGamePacket(encodeGameServerPacket(160, mailList));
      assert.equal(protocol.mailboxLetters.get(99001).attachedKinah, 50000);
      assert.ok(ui.renderMailWindow());
      protocol.sendSendMail({ to: 'Aria', title: 'Oi', message: 'Tudo bem', kinah: 100 });
      assert.equal(decodeTxWireOpcode(sentFrames.at(-1)), 0x017E);

      // SM_BROKER_SERVICE (op 145 bType=0) + CM_BUY_BROKER_ITEM (0x0134)
      const brkBody = Buffer.concat([
        Buffer.from([0]),
        Buffer.from(new Uint32Array([1]).buffer),
        Buffer.from([0]),
        Buffer.from(new Uint16Array([0, 1]).buffer),
        Buffer.from(new Uint32Array([33001, 160000001]).buffer),
        Buffer.from(new BigUint64Array([250000n, 200000n, 5n]).buffer),
        Buffer.alloc(138), // EnchantInfoBlobEntry.SIZE = 138
        writeWStr('Vendedor'),
        writeWStr(''),
        Buffer.alloc(8),
        Buffer.from([1])
      ]);
      protocol._handleGamePacket(encodeGameServerPacket(145, brkBody));
      assert.equal(protocol.brokerSearchItems.length, 1);
      assert.equal(protocol.brokerSearchItems[0].price, 250000);
      assert.ok(ui.renderBrokerWindow('search'));
      protocol.sendBrokerBuyItem(500, 33001, 1);
      assert.equal(decodeTxWireOpcode(sentFrames.at(-1)), 0x0134);

      // SM_SIEGE_LOCATION_INFO (op 208) + SM_SIEGE_LOCATION_STATE (op 209)
      const siegeEntry = Buffer.alloc(44);
      siegeEntry.writeUInt32LE(4413, 0);
      siegeEntry.writeUInt32LE(777, 4);
      siegeEntry[16] = 1; // race=1 Asmo
      siegeEntry[17] = 0; // state=0 Protected
      const siegeBody = Buffer.concat([Buffer.from([0]), Buffer.from(new Uint16Array([1]).buffer), siegeEntry]);
      protocol._handleGamePacket(encodeGameServerPacket(208, siegeBody));
      const siegeState = Buffer.alloc(9);
      siegeState.writeUInt32LE(4413, 0);
      siegeState.writeUInt32LE(3, 4);
      protocol._handleGamePacket(encodeGameServerPacket(209, siegeState));
      assert.equal(protocol.siegeLocations.get(4413).state, 3);
      assert.ok(ui.renderSiegeWindow());

      // ChatServer sendChatAuth opcode 0x017C & invite 0x0113
      protocol.sendChatAuth();
      assert.equal(decodeTxWireOpcode(sentFrames.at(-1)), 0x017C);
      protocol.sendInviteToGroup('Kael', 0);
      assert.equal(decodeTxWireOpcode(sentFrames.at(-1)), 0x0113);

      ui.dispose();
    } finally {
      globalThis.document = origDoc;
      globalThis.window = origWin;
    }
  });
});
