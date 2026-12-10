// tests/etapa6_combat_flight_sct_audio.test.js
// Etapa 6 Verification: Domain B Combat/Skills/ChainGraph, Dynamic 1024x1024 Font Atlas + SCT,
// Ground Decals, MS/IMA-ADPCM WAV Decoding + Dual-Deck MusicSystem, CPathFileReader + .seq Splines,
// Flight/Glide/Windstream Physics & Networking, and Quickbars/Castbar/Chain/Buffs/Revive HUD.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';

import server from '../../Código Fonte - Aion Web Port/backend/server.js';
import { CryEngineWasmClient } from '../../Código Fonte - Aion Web Port/frontend/js/wasm/CryEngineWasmClient.js';
import { AionProtocolClient } from '../../Código Fonte - Aion Web Port/frontend/js/net/AionProtocolClient.js';
import { AionScene } from '../../Código Fonte - Aion Web Port/frontend/js/scene/AionScene.js';
import { DecalManager } from '../../Código Fonte - Aion Web Port/frontend/js/scene/DecalManager.js';
import { CombatTextManager } from '../../Código Fonte - Aion Web Port/frontend/js/scene/CombatTextManager.js';
import { WebAudioSoundBridge } from '../../Código Fonte - Aion Web Port/frontend/js/audio/WebAudioSoundBridge.js';
import { CryUiRenderer } from '../../Código Fonte - Aion Web Port/frontend/js/ui/CryUiRenderer.js';
import { AssetCache } from '../../Código Fonte - Aion Web Port/frontend/js/storage/AssetCache.js';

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

function decodeTxWireOpcode(frameBytes) {
  const buf = Buffer.from(frameBytes);
  assert.ok(buf.length >= 7, `Expected TX frame >= 7 bytes, got ${buf.length}`);
  const wireOp = buf.readUInt16LE(2);
  const invOp = buf.readUInt16LE(5);
  assert.equal((wireOp ^ invOp) & 0xffff, 0xffff, 'TX wireOp complement check failed');
  return wireOp;
}

function createMockGpuBackend() {
  let nextId = 1;
  const counts = { texturesCreated: 0, texturesDeleted: 0, buffersCreated: 0, buffersDeleted: 0 };
  return {
    type: 'webgpu',
    isWebGPU: true,
    counts,
    createVertexBuffer: () => { counts.buffersCreated++; return { id: nextId++ }; },
    createIndexBuffer: () => { counts.buffersCreated++; return { id: nextId++ }; },
    createTextureFromRGBA: () => { counts.texturesCreated++; return { id: nextId++ }; },
    createTexture: () => { counts.texturesCreated++; return { id: nextId++ }; },
    createMaterial: (p) => ({ id: nextId++, ...p }),
    deleteBuffer: () => { counts.buffersDeleted++; },
    deleteTexture: () => { counts.texturesDeleted++; },
    beginFrame: () => {},
    endFrame: () => {},
    resize: () => {},
    drawIndexed: () => {}
  };
}

function makeFakeElement(tag = 'div', ownerDoc = null) {
  const listeners = new Map();
  const classes = new Set();
  const children = [];
  let textVal = '';
  const el = {
    tagName: String(tag).toUpperCase(),
    id: '',
    type: '',
    title: '',
    value: '',
    disabled: false,
    dataset: {},
    style: {},
    children,
    parentNode: null,
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) {
          classes.add(c);
        } else {
          classes.delete(c);
        }
      },
      contains: (c) => classes.has(c)
    },
    set className(v) {
      classes.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
    },
    get className() {
      return [...classes].join(' ');
    },
    set textContent(v) {
      textVal = String(v ?? '');
    },
    get textContent() {
      return textVal;
    },
    set innerHTML(v) {
      if (v === '') children.length = 0;
      textVal = String(v ?? '');
    },
    get innerHTML() {
      return textVal;
    },
    appendChild(child) {
      if (child) {
        child.parentNode = el;
        children.push(child);
        if (child.id && ownerDoc?._byId) ownerDoc._byId.set(child.id, child);
      }
      return child;
    },
    remove() {
      if (!el.parentNode) return;
      const arr = el.parentNode.children;
      const idx = arr.indexOf(el);
      if (idx >= 0) arr.splice(idx, 1);
      if (el.id && ownerDoc?._byId) ownerDoc._byId.delete(el.id);
      el.parentNode = null;
    },
    querySelector(sel) {
      if (!sel) return null;
      if (sel.startsWith('#')) {
        const id = sel.slice(1);
        for (const ch of children) {
          if (ch.id === id) return ch;
          const nested = ch.querySelector?.(sel);
          if (nested) return nested;
        }
        return ownerDoc?._byId?.get(id) || null;
      }
      if (sel.startsWith('.')) {
        const cls = sel.slice(1);
        for (const ch of children) {
          if (ch.classList?.contains?.(cls)) return ch;
          const nested = ch.querySelector?.(sel);
          if (nested) return nested;
        }
      }
      return null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(ev = {}) {
      const type = ev.type || 'click';
      for (const fn of listeners.get(type) || []) fn(ev);
    },
    click() {
      el.dispatchEvent({ type: 'click', stopPropagation: () => {} });
    },
    focus: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
    getContext: () => ({ clearRect: () => {}, fillRect: () => {}, putImageData: () => {}, drawImage: () => {} })
  };
  return el;
}

function installDomGlobals() {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;

  const docListeners = new Map();
  const winListeners = new Map();
  const byId = new Map();
  const doc = {
    _byId: byId,
    activeElement: null,
    pointerLockElement: null,
    createElement: (tag) => makeFakeElement(tag, doc),
    getElementById: (id) => byId.get(id) || null,
    addEventListener: (t, fn) => {
      if (!docListeners.has(t)) docListeners.set(t, []);
      docListeners.get(t).push(fn);
    },
    removeEventListener: (t, fn) => {
      const arr = docListeners.get(t);
      if (!arr) return;
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    },
    dispatchEvent: (ev) => {
      for (const fn of docListeners.get(ev.type) || []) fn(ev);
    }
  };
  const body = makeFakeElement('body', doc);
  const rootEl = makeFakeElement('div', doc);
  rootEl.id = 'cry-ui-root';
  body.appendChild(rootEl);
  doc.body = body;
  doc.documentElement = body;

  globalThis.document = doc;
  globalThis.window = {
    AudioContext: class MockAudioContext {},
    addEventListener: (t, fn) => {
      if (!winListeners.has(t)) winListeners.set(t, []);
      winListeners.get(t).push(fn);
    },
    removeEventListener: (t, fn) => {
      const arr = winListeners.get(t);
      if (!arr) return;
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    },
    dispatchEvent: (ev) => {
      for (const fn of winListeners.get(ev.type) || []) fn(ev);
    },
    innerWidth: 1280,
    innerHeight: 720
  };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};

  return {
    doc,
    rootEl,
    restore() {
      if (prevDoc === undefined) delete globalThis.document;
      else globalThis.document = prevDoc;
      if (prevWin === undefined) delete globalThis.window;
      else globalThis.window = prevWin;
      if (prevRaf === undefined) delete globalThis.requestAnimationFrame;
      else globalThis.requestAnimationFrame = prevRaf;
      if (prevCaf === undefined) delete globalThis.cancelAnimationFrame;
      else globalThis.cancelAnimationFrame = prevCaf;
    }
  };
}

function buildMsAdpcmWav({ sampleRate = 22050 } = {}) {
  const blockAlign = 15; // 7-byte mono header + 8 nibble bytes (16 nibbles + 2 hdr = 18 samples)
  const samplesPerBlock = 18;
  const numCoefs = 7;
  const coefs = [
    [256, 0], [512, -256], [0, 0], [192, 64],
    [240, 0], [460, -208], [392, -232]
  ];
  const fmtSize = 22 + numCoefs * 4; // 50 bytes
  const dataSize = blockAlign;
  const totalSize = 12 + 8 + fmtSize + 8 + dataSize;
  const buf = Buffer.alloc(totalSize);

  let o = 0;
  buf.write('RIFF', o); o += 4;
  buf.writeUInt32LE(totalSize - 8, o); o += 4;
  buf.write('WAVE', o); o += 4;
  buf.write('fmt ', o); o += 4;
  buf.writeUInt32LE(fmtSize, o); o += 4;
  buf.writeUInt16LE(0x0002, o); o += 2; // MS-ADPCM
  buf.writeUInt16LE(1, o); o += 2; // mono
  buf.writeUInt32LE(sampleRate, o); o += 4;
  buf.writeUInt32LE(Math.round((sampleRate * blockAlign) / samplesPerBlock), o); o += 4;
  buf.writeUInt16LE(blockAlign, o); o += 2;
  buf.writeUInt16LE(4, o); o += 2; // bits per sample
  buf.writeUInt16LE(fmtSize - 18, o); o += 2;
  buf.writeUInt16LE(samplesPerBlock, o); o += 2;
  buf.writeUInt16LE(numCoefs, o); o += 2;
  for (const [c0, c1] of coefs) {
    buf.writeInt16LE(c0, o); o += 2;
    buf.writeInt16LE(c1, o); o += 2;
  }
  buf.write('data', o); o += 4;
  buf.writeUInt32LE(dataSize, o); o += 4;
  // Block header: pred=1, delta=256, samp1=1000, samp2=500
  buf.writeUInt8(1, o); o += 1;
  buf.writeInt16LE(256, o); o += 2;
  buf.writeInt16LE(1000, o); o += 2;
  buf.writeInt16LE(500, o); o += 2;
  for (let i = 0; i < 8; i++) buf.writeUInt8(0x2d, o + i);
  return new Uint8Array(buf);
}

function buildImaAdpcmWav({ sampleRate = 22050 } = {}) {
  const blockAlign = 20; // 4-byte mono header + 16 nibble bytes (32 nibbles + 1 hdr = 33 samples)
  const samplesPerBlock = 33;
  const fmtSize = 20;
  const dataSize = blockAlign;
  const totalSize = 12 + 8 + fmtSize + 8 + dataSize;
  const buf = Buffer.alloc(totalSize);

  let o = 0;
  buf.write('RIFF', o); o += 4;
  buf.writeUInt32LE(totalSize - 8, o); o += 4;
  buf.write('WAVE', o); o += 4;
  buf.write('fmt ', o); o += 4;
  buf.writeUInt32LE(fmtSize, o); o += 4;
  buf.writeUInt16LE(0x0011, o); o += 2; // IMA-ADPCM
  buf.writeUInt16LE(1, o); o += 2;
  buf.writeUInt32LE(sampleRate, o); o += 4;
  buf.writeUInt32LE(Math.round((sampleRate * blockAlign) / samplesPerBlock), o); o += 4;
  buf.writeUInt16LE(blockAlign, o); o += 2;
  buf.writeUInt16LE(4, o); o += 2;
  buf.writeUInt16LE(2, o); o += 2;
  buf.writeUInt16LE(samplesPerBlock, o); o += 2;
  buf.write('data', o); o += 4;
  buf.writeUInt32LE(dataSize, o); o += 4;
  buf.writeInt16LE(200, o); o += 2; // predictor
  buf.writeUInt8(12, o); o += 1;  // stepIndex
  buf.writeUInt8(0, o); o += 1;
  for (let i = 0; i < 16; i++) buf.writeUInt8(0x3a, o + i);
  return new Uint8Array(buf);
}

test('Etapa 6: Combate, Skills/Chains, Atlas SCT GPU, Decals, ADPCM/Music, Voo/Glide/Windstream & HUD', async (t) => {
  assert.ok(fs.existsSync(AION_CLIENT_DIR), `Required reference client missing at ${AION_CLIENT_DIR}`);

  const prevPath = process.env.AION_CLIENT_PATH;
  process.env.AION_CLIENT_PATH = AION_CLIENT_DIR;
  const reqHandler = server.listeners('request')[0];
  const testServer = http.createServer(reqHandler);
  await new Promise((resolve) => testServer.listen(0, '127.0.0.1', resolve));
  const port = testServer.address().port;
  const origFetch = globalThis.fetch;
  globalThis.fetch = (u, opts) => origFetch(typeof u === 'string' && u.startsWith('/') ? `http://127.0.0.1:${port}${u}` : u, opts);

  try {
    const memChunks = new Map();
    const cache = new AssetCache({
      backend: {
        mode: 'memory',
        get: async (k) => memChunks.get(k) || null,
        set: async (k, v) => { memChunks.set(k, v); return true; },
        delete: async (k) => memChunks.delete(k)
      }
    });

    const wasm = new CryEngineWasmClient({ assetCache: cache });
    await wasm.init();

    await wasm.locateAndMountMissingPaks([
      'aionatreia.ttf',
      'skills/client_skills.xml',
      'skills/client_skill_learns.xml',
      'quest/quest.xml',
      'flightpath/fly_path.xml',
      'world/zonemap.xml'
    ]);

    await t.test('1. CryFontAion Dynamic 1024x1024 Glyph Atlas + CombatTextManager Shared Texture', async () => {
      const fontRes = await wasm.loadFontFromPakAsync('aionatreia.ttf');
      assert.equal(fontRes.ok, true, 'Must load authentic AIONAtreia.ttf from fonts.pak');

      wasm.fontAtlasReset();
      const gpu = createMockGpuBackend();
      const sct = new CombatTextManager({ wasmClient: wasm, backend: gpu, maxActive: 16 });

      const e1 = sct.spawn({ text: '1542', x: 10, y: 2.0, z: -20, kind: 'hit' });
      assert.ok(e1 && e1.gpuMesh?.indexCount > 0);
      assert.equal(gpu.counts.texturesCreated, 1, 'First SCT spawn creates the shared 1024x1024 GPU atlas');

      const texData = wasm.fontAtlasGetTextureData();
      assert.equal(texData.width, 1024);
      assert.equal(texData.height, 1024);
      assert.ok(texData.glyphCount >= 4);

      const e2 = sct.spawn({ text: '1542', x: 11, y: 2.0, z: -21, kind: 'crit' });
      assert.ok(e2);
      const texAfterCrit = gpu.counts.texturesCreated;
      const e2b = sct.spawn({ text: '5421', x: 11.5, y: 2.0, z: -21, kind: 'crit' });
      assert.ok(e2b);
      assert.equal(gpu.counts.texturesCreated, texAfterCrit, 'Already-baked digits at matching pixel height reuse cached atlas version without GPU texture upload');

      sct.spawn({ text: '+420', x: 12, y: 2.0, z: -20, kind: 'heal' });
      sct.spawn({ text: 'Desvio', x: 13, y: 2.0, z: -20, kind: 'status' });
      assert.equal(sct.entries.length, 5);

      sct.update(0.1, [0, 5, 10]);
      assert.ok(e1.y > 2.0, 'SCT text rises smoothly over dtSec');
      const items = sct.getRenderItems();
      assert.equal(items.length, 5);
      assert.ok(items.every((it) => it.gpuTexture === sct.atlasGpuTex), 'All SCT entries share one GPU atlas texture');

      // Advance past TTL to verify GPU buffer eviction without leaking
      for (let i = 0; i < 20; i++) sct.update(0.1, [0, 5, 10]);
      assert.equal(sct.entries.length, 0);
      assert.equal(gpu.counts.buffersDeleted, 10, 'All expired vertex+index buffers freed cleanly');

      sct.dispose();
    });

    await t.test('2. CrySoundAion MS-ADPCM (0x0002) & IMA-ADPCM (0x0011) WAV + Dual-Deck MusicSystem', async () => {
      const msWav = buildMsAdpcmWav();
      const msPcm = wasm.decodeWavAdpcmBytes(msWav);
      assert.ok(msPcm && msPcm.length > 44);
      assert.equal(Buffer.from(msPcm.subarray(0, 4)).toString('ascii'), 'RIFF');
      assert.equal(Buffer.from(msPcm.subarray(8, 12)).toString('ascii'), 'WAVE');
      assert.equal(Buffer.from(msPcm).readUInt16LE(20), 1, 'Decoded MS-ADPCM outputs standard PCM format 1');
      assert.equal(Buffer.from(msPcm).readUInt16LE(34), 16, 'Decoded MS-ADPCM outputs 16-bit samples');
      assert.equal(Buffer.from(msPcm).readUInt32LE(40), 18 * 2, '18 decoded samples -> 36 bytes PCM16');

      const imaWav = buildImaAdpcmWav();
      const imaPcm = wasm.decodeWavAdpcmBytes(imaWav);
      assert.ok(imaPcm && imaPcm.length === 44 + 33 * 2, `Expected 110B PCM16 WAV from IMA-ADPCM, got ${imaPcm?.length}`);
      assert.equal(Buffer.from(imaPcm).readUInt16LE(20), 1);

      const dom = installDomGlobals();
      try {
        const bridge = new WebAudioSoundBridge(wasm);
        const started = [];
        const stopped = [];
        bridge.ctx = {
          state: 'running',
          currentTime: 10.0,
          createGain: () => {
            const g = { value: 1.0, cancelScheduledValues: () => {}, setValueAtTime: (v) => { g.value = v; }, linearRampToValueAtTime: () => {} };
            return { gain: g, connect: () => {} };
          },
          createBufferSource: () => {
            const src = {
              buffer: null,
              loop: false,
              connect: () => {},
              start: () => started.push(src),
              stop: (t) => stopped.push(t)
            };
            return src;
          }
        };
        bridge.musicGain = {};
        bridge.sfxGain = {};
        bridge._loadAudioBuffer = async (p) => ({ fakeAudioFor: p });

        bridge.setMusicTheme('sounds/music/poeta_theme.ogg', 1.5);
        await new Promise((r) => setTimeout(r, 10));
        assert.equal(bridge.activeMusicPath, 'sounds/music/poeta_theme.ogg');

        bridge.registerMoodTrack('combat', 'sounds/music/combat_theme.ogg');
        bridge.triggerMood('combat', 4.0);
        await new Promise((r) => setTimeout(r, 10));
        assert.equal(bridge.activeMusicPath, 'sounds/music/combat_theme.ogg');
        assert.ok(stopped.length >= 1, 'Crossfade stops previous music deck cleanly');

        bridge.updateMusicSystem(2.5);
        assert.equal(bridge.musicActiveMood, 'combat');
        bridge.updateMusicSystem(2.0);
        await new Promise((r) => setTimeout(r, 10));
        assert.equal(bridge.musicActiveMood, 'peace');
        assert.equal(bridge.activeMusicPath, 'sounds/music/poeta_theme.ogg');
      } finally {
        dom.restore();
      }
    });

    await t.test('3. PathAndSkillAion CPathFileReader (LoS + Detour), Real PAK .seq Spline & skills.pak ChainGraph', async () => {
      wasm.pathReset();
      wasm.pathClearObstacles();
      const pathHdr = Buffer.alloc(24);
      pathHdr.write('PATH', 0, 4, 'ascii');
      pathHdr.writeUInt32LE(1, 4);
      pathHdr.writeUInt32LE(8, 8);
      pathHdr.writeUInt32LE(8, 12);
      pathHdr.writeFloatLE(2.0, 16);
      assert.equal(wasm.pathLoadBinary(pathHdr), true);

      assert.equal(wasm.pathCheckLineOfSight([0, 0, 1], [20, 0, 1], 0.5), true);
      wasm.pathAddObstacle([8, -3, 0], [12, 3, 5]);
      assert.equal(wasm.pathCheckLineOfSight([0, 0, 1], [20, 0, 1], 0.5), false, 'LoS blocked by obstacle AABB');
      const detour = wasm.pathFindDetour([0, 0, 1], [20, 0, 1]);
      assert.ok(Array.isArray(detour) && detour.length >= 3, 'Detour generates intermediate waypoint(s) around obstacle');

      const seqEntries = wasm.listEntries('.seq');
      assert.ok(seqEntries.length > 0, 'Expected real .seq files mounted from flightpath.pak');
      const sampleSeq = seqEntries[0];
      const loadedOk = await wasm.pathLoadSeqFromPakAsync(sampleSeq);
      assert.equal(loadedOk, true, `Loaded real spline ${sampleSeq}`);
      const durSec = wasm.pathGetSeqDuration();
      const keyCount = wasm.pathGetSeqKeyCount();
      assert.ok(durSec > 0 && keyCount >= 2);
      const ptStart = wasm.pathEvalSeqAtTime(0);
      const ptMid = wasm.pathEvalSeqAtTime(durSec * 0.5);
      const ptEnd = wasm.pathEvalSeqAtTime(durSec);
      assert.equal(ptStart.valid, true);
      assert.ok(Math.abs(ptStart.progress) < 0.01);
      assert.ok(Math.abs(ptMid.progress - 0.5) < 0.05);
      assert.ok(Math.abs(ptEnd.progress - 1.0) < 0.01);

      const catRes = await wasm.ensureExtendedGameCatalogsAsync();
      assert.ok(catRes.counts.skills >= 12000);
      const builtEdges = wasm.chainGetEdgeCount();
      assert.ok(builtEdges > 50, `Expected real chain edges built from skills.pak, got ${builtEdges}`);

      // Also verify deterministic chain lookup with authentic WFK_ChainD_1th or explicit edge
      wasm.chainAddEdge('ETAPA6_TEST_1TH', 9902, 'Etapa 6 Followup', 1, 100, 4500);
      const q = wasm.chainQueryNext('ETAPA6_TEST_1TH', 1, 0);
      assert.equal(q.length, 1);
      assert.equal(q[0].skillId, 9902);
      assert.equal(q[0].timeWindowMs, 4500);
    });

    await t.test('4. AionNetAion Domain B Codec (17 SM_* Decoders + 7 CM_* TX Opcodes) & State Sync', () => {
      const events = {};
      const sentFrames = [];
      const proto = new AionProtocolClient(wasm, {
        onAttack: (ev) => { events.attack = ev; },
        onAttackStatus: (ev) => { events.atkStatus = ev; },
        onCastSpell: (ev) => { events.cast = ev; },
        onCastSpellResult: (ev) => { events.castRes = ev; },
        onSkillList: (ev) => { events.skillList = ev; },
        onSkillRemove: (ev) => { events.skillRemove = ev; },
        onSkillActivation: (ev) => { events.skillAct = ev; },
        onSkillCooldown: (ev) => { events.skillCd = ev; },
        onSkillCancel: (ev) => { events.skillCancel = ev; },
        onAbnormalState: (ev) => { events.abnState = ev; },
        onAbnormalEffect: (ev) => { events.abnEffect = ev; },
        onEmotion: (ev) => { events.emotion = ev; },
        onLookAtObject: (ev) => { events.lookAt = ev; },
        onFlyTime: (ft, ev) => { events.flyTime = ft; events.flyTimeEv = ev; },
        onWindstream: (ev) => { events.windstream = ev; },
        onDie: (ev) => { events.die = ev; }
      });
      proto.phase = 'IN_WORLD';
      proto.selectedChar = { objectId: 1001, classId: 1 };
      proto.playerStats = { hp: 1000, maxHp: 1000, mp: 500, maxMp: 500, fp: 60000, maxFp: 60000 };
      proto.ws = { readyState: 1, send: (f) => sentFrames.push(new Uint8Array(f)) };
      proto._sendFrame = (f) => { sentFrames.push(new Uint8Array(f)); return true; };

      // 1) SM_ATTACK (54)
      {
        const b = Buffer.alloc(26);
        b.writeUInt32LE(1001, 0); b.writeUInt8(1, 4); b.writeUInt16LE(700, 5);
        b.writeUInt8(1, 7); b.writeUInt8(0, 8); b.writeUInt32LE(2002, 9);
        b.writeUInt8(82, 13); b.writeUInt8(100, 14); b.writeUInt16LE(0, 15);
        b.writeUInt16LE(0, 17); b.writeUInt8(1, 19);
        b.writeInt32LE(345, 20); b.writeInt8(-128, 24); b.writeUInt8(0, 25);
        proto._handleGamePacket(encodeGameServerPacket(54, b));
        assert.equal(events.attack.attackerId, 1001);
        assert.equal(events.attack.results[0].damage, 345);
      }
      // 2) SM_ATTACK_STATUS (5)
      {
        const b = Buffer.alloc(20);
        b.writeUInt32LE(1001, 0); b.writeInt32LE(-120, 4); b.writeUInt8(7, 8);
        b.writeUInt8(88, 9); b.writeUInt16LE(500, 10); b.writeUInt16LE(0, 12);
        b.writeUInt16LE(1, 14); b.writeUInt32LE(2002, 16);
        proto._handleGamePacket(encodeGameServerPacket(5, b));
        assert.equal(events.atkStatus.value, -120);
        assert.equal(proto.playerStats.hp, 880);
      }
      // 3) SM_CASTSPELL (33)
      {
        const b = Buffer.alloc(20);
        b.writeUInt32LE(1001, 0); b.writeUInt16LE(310, 4); b.writeUInt8(2, 6);
        b.writeUInt8(0, 7); b.writeUInt32LE(2002, 8); b.writeUInt16LE(1500, 12);
        b.writeUInt8(0, 14); b.writeFloatLE(1.0, 15); b.writeUInt8(1, 19);
        proto._handleGamePacket(encodeGameServerPacket(33, b));
        assert.equal(events.cast.spellId, 310);
        assert.equal(events.cast.castDurationMs, 1500);
      }
      // 4) SM_CASTSPELL_RESULT (43)
      {
        const b = Buffer.alloc(46);
        b.writeUInt32LE(1001, 0); b.writeUInt8(0, 4); b.writeUInt32LE(2002, 5);
        b.writeUInt16LE(310, 9); b.writeUInt8(2, 11); b.writeUInt32LE(8000, 12);
        b.writeUInt16LE(0, 16); b.writeUInt8(0, 18); b.writeUInt8(0, 19);
        b.writeUInt8(0, 20); b.writeUInt8(0, 21); // subKind=0, dash=0
        b.writeUInt32LE(0, 22); // motionVariant
        b.writeUInt16LE(1, 26); // effCount=1
        b.writeUInt32LE(2002, 28); b.writeUInt8(0, 32); b.writeUInt8(65, 33); b.writeUInt8(88, 34);
        b.writeUInt8(0, 35); b.writeUInt8(1, 36); b.writeUInt16LE(0, 37); b.writeUInt8(0, 39);
        b.writeUInt8(1, 40); // resCount=1 -> wait r.Remaining >= 5
        b.writeUInt8(7, 41); b.writeInt32LE(510, 42);
        // extend 2B for atkSt + shield so loop consumes cleanly
        const b2 = Buffer.concat([b, Buffer.from([10, 0])]);
        proto._handleGamePacket(encodeGameServerPacket(43, b2));
        assert.equal(events.castRes.spellId, 310);
        assert.equal(events.castRes.cooldownMs, 8000);
        assert.ok(proto.skillCooldowns.get(310) > performance.now());
      }
      // 5..9) SM_SKILL_LIST (44), REMOVE (45), ACTIVATION (46), COOLDOWN (51), CANCEL (42)
      {
        const bList = Buffer.alloc(2 + 11 + 4);
        bList.writeUInt16LE(1, 0);
        bList.writeUInt16LE(310, 2); bList.writeUInt16LE(3, 4); bList.writeUInt8(1, 7); bList.writeUInt8(1, 12);
        proto._handleGamePacket(encodeGameServerPacket(44, bList));
        assert.equal(proto.learnedSkills.get(310)?.level, 3);

        const bAct = Buffer.alloc(3);
        bAct.writeUInt16LE(310, 0); bAct.writeUInt8(1, 2);
        proto._handleGamePacket(encodeGameServerPacket(46, bAct));
        assert.equal(proto.learnedSkills.get(310)?.isActive, true);

        const bCd = Buffer.alloc(9);
        bCd.writeUInt16LE(1, 0); bCd.writeUInt8(1, 2);
        bCd.writeUInt16LE(311, 3); bCd.writeUInt32LE(12, 5);
        proto._handleGamePacket(encodeGameServerPacket(51, bCd));
        assert.ok(proto.skillCooldowns.get(311) > performance.now());

        const bCan = Buffer.alloc(6);
        bCan.writeUInt32LE(1001, 0); bCan.writeUInt16LE(310, 4);
        proto._handleGamePacket(encodeGameServerPacket(42, bCan));
        assert.equal(events.skillCancel.skillId, 310);

        const bRem = Buffer.alloc(2);
        bRem.writeUInt16LE(310, 0);
        proto._handleGamePacket(encodeGameServerPacket(45, bRem));
        assert.equal(proto.learnedSkills.has(310), false);
      }
      // 10..11) SM_ABNORMAL_STATE (49) & SM_ABNORMAL_EFFECT (50)
      {
        const bSt = Buffer.alloc(15 + 23);
        bSt.writeUInt32LE(0, 0); bSt.writeUInt8(1, 12); bSt.writeUInt16LE(1, 13);
        bSt.writeUInt32LE(1001, 15); bSt.writeUInt32LE(0, 19); bSt.writeUInt16LE(777, 23);
        bSt.writeUInt8(1, 25); bSt.writeUInt8(1, 26); bSt.writeUInt32LE(15000, 27);
        proto._handleGamePacket(encodeGameServerPacket(49, bSt));
        assert.equal(proto.activeBuffs.has(777), true);

        const bEf = Buffer.alloc(20 + 23);
        bEf.writeUInt32LE(2002, 0); bEf.writeUInt8(1, 4); bEf.writeUInt16LE(1, 18);
        bEf.writeUInt32LE(1001, 20); bEf.writeUInt16LE(888, 28); bEf.writeUInt32LE(9000, 32);
        proto._handleGamePacket(encodeGameServerPacket(50, bEf));
        assert.equal(proto.targetBuffs.get(2002)?.has(888), true);
      }
      // 12..17) SM_EMOTION (37), LOOKAT (40), FLY_TIME (244), WINDSTREAM (162), ANNOUNCE (163), DIE (192)
      {
        const bEmo = Buffer.alloc(11);
        bEmo.writeUInt32LE(1001, 0); bEmo.writeUInt8(13, 4); bEmo.writeUInt16LE(2, 5); bEmo.writeFloatLE(9.5, 7);
        proto._handleGamePacket(encodeGameServerPacket(37, bEmo));
        assert.equal(events.emotion.emotionType, 13);

        const bLook = Buffer.alloc(9);
        bLook.writeUInt32LE(2002, 0); bLook.writeUInt32LE(1001, 4); bLook.writeUInt8(45, 8);
        proto._handleGamePacket(encodeGameServerPacket(40, bLook));
        assert.equal(events.lookAt.targetObjectId, 1001);

        const bFp = Buffer.alloc(8);
        bFp.writeUInt32LE(45000, 0); bFp.writeUInt32LE(60000, 4);
        proto._handleGamePacket(encodeGameServerPacket(244, bFp));
        assert.equal(proto.flyTime.currentFp, 45000);

        const bWs = Buffer.alloc(5);
        bWs.writeUInt32LE(1, 0); bWs.writeUInt8(2, 4);
        proto._handleGamePacket(encodeGameServerPacket(162, bWs));
        assert.equal(events.windstream.type, 'SM_WINDSTREAM');

        const bWa = Buffer.alloc(13);
        bWa.writeUInt32LE(1, 0); bWa.writeUInt32LE(210010000, 4); bWa.writeUInt32LE(5, 8); bWa.writeUInt8(2, 12);
        proto._handleGamePacket(encodeGameServerPacket(163, bWa));
        assert.equal(events.windstream.streamId, 5);

        const bDie = Buffer.alloc(8);
        bDie.writeUInt8(1, 0); bDie.writeUInt8(1, 1); bDie.writeUInt32LE(30, 2); bDie.writeUInt8(0, 6); bDie.writeUInt8(0, 7);
        proto._handleGamePacket(encodeGameServerPacket(192, bDie));
        assert.equal(events.die.allowReviveByItem, true);
        assert.equal(events.die.remainingKiskSeconds, 30);
      }

      // All 7 Domain B TX Opcodes
      sentFrames.length = 0;
      proto.sendAttack(2002, 1, 500, 0);
      proto.sendCastSpell({ spellId: 310, level: 2, targetType: 0, targetObjectId: 2002 });
      proto.sendEmotion(13);
      proto.sendRevive(1);
      proto.sendWindstream(5, 0, 1);
      proto.sendMove(10, 20, 30, 60, 0xE4, 10, 20, 30, 4, 2);
      proto.sendMoveInAir(10, 20, 35, 60, 0, 1, 0);
      assert.deepEqual(
        sentFrames.map(decodeTxWireOpcode),
        [0x00D2, 0x00D3, 0x00C9, 0x00E7, 0x013C, 0x00C2, 0x00C3],
        'All 7 Domain B TX opcodes encode with authentic Classic 5.0 wire opcodes'
      );
    });

    await t.test('5. AionScene Flight/Glide/Decal/Windstream & CryUiRenderer Quickbars/Chains/Tab-Target/Revive', () => {
      const dom = installDomGlobals();
      try {
        const canvas = {
          width: 1280,
          height: 720,
          clientWidth: 1280,
          clientHeight: 720,
          style: {},
          addEventListener: () => {},
          removeEventListener: () => {},
          getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 })
        };
        const gpu = createMockGpuBackend();
        const sentOps = [];
        const proto = new AionProtocolClient(wasm, {});
        proto.phase = 'IN_WORLD';
        proto.selectedChar = { objectId: 1001, classId: 1 };
        proto._sendFrame = (f) => { sentOps.push(decodeTxWireOpcode(f)); return true; };

        const emotionsFired = [];
        const wsFired = [];
        const scene = new AionScene(canvas, gpu, {}, {
          engineMode: 'WASM_CRYENGINE',
          wasmClient: wasm,
          graphicsQuality: 'low',
          onEmotionAction: (et) => emotionsFired.push(et),
          onWindstreamStep: (act, tid, st) => wsFired.push({ act, tid, st })
        });
        scene.setSelectedTargetDecal({ objectId: 2002, x: 15, y: -25, z: 3, isNpc: true });
        assert.ok(scene.decalManager.decals.has('target_ring'), 'DecalManager projects terrain target_ring');
        assert.ok(scene.decalManager.getRenderItems().length === 1);

        // Flight & Mid-Air Glide + no-glide zone check
        assert.equal(scene.toggleFlightMode(), 1);
        assert.equal(scene._flyMode, 1);
        assert.equal(scene.toggleFlightMode(), 0);
        assert.equal(scene._flyMode, 0);
        assert.deepEqual(emotionsFired.slice(0, 2), [13, 14]);

        scene.charPos = [5, 10, 5];
        scene.noGlideZones = [{ minX: 0, maxX: 10, minZ: 0, maxZ: 10 }];
        assert.equal(scene.startGlide(), false, 'No-glide zone blocks glide');
        scene.noGlideZones = [];
        assert.equal(scene.startGlide(), true);
        assert.equal(scene._flyMode, 2);
        assert.equal(scene.stopGlide(true), true);
        assert.equal(scene._flyMode, 0);
        assert.deepEqual(emotionsFired.slice(2, 4), [46, 47]);

        // Windstream spline traversal
        assert.equal(scene.startWindstreamFromLoaded(77), true);
        assert.deepEqual(wsFired[0], { act: 'ENTER', tid: 77, st: 0 });
        assert.ok(scene._inWindstream);

        // CryUiRenderer HUD + Tab-Target cycling + Quickbars + Chain Procs + Revive Dialog
        const cryUi = new CryUiRenderer({
          wasmClient: wasm,
          protocolClient: proto,
          scene,
          rootEl: dom.rootEl
        });
        cryUi._currentScreenMode = 'in_world';
        cryUi._mountEtapa6CombatHud();

        scene.setSelectedTargetDecal(null);
        scene._remoteSnapshotState.set(2002, { objectId: 2002, wx: 5, wy: 0, wz: 0 });
        scene._remoteSnapshotState.set(2003, { objectId: 2003, wx: 12, wy: 0, wz: 0 });
        scene.charPos = [0, 0, 0];

        sentOps.length = 0;
        assert.equal(cryUi.selectNextTarget(), 2002, 'Tab picks nearest remote target');
        scene.selectedTargetObjectId = 2002;
        proto.selectedTarget = { objectId: 2002, x: 5, y: 0, z: 0 };
        assert.equal(cryUi.selectNextTarget(), 2003, 'Second Tab cycles to next target');
        assert.deepEqual(sentOps, [0x00CD, 0x00CD]);

        // Find a real active skill from client_skills.xml (passives are intentionally excluded from quickbar auto-populate)
        let activeSkillId = 0;
        for (let id = 1; id < 3000; id++) {
          const tpl = wasm.lookupSkillById(id);
          if (tpl && tpl.activationAttribute && !/passive/i.test(String(tpl.activationAttribute))) {
            activeSkillId = id;
            break;
          }
        }
        assert.ok(activeSkillId > 0, 'Expected real active skill from skills.pak');

        cryUi.setSkillList({ skills: [{ skillId: activeSkillId, level: 2 }] });
        sentOps.length = 0;
        assert.equal(cryUi.triggerQuickbarSlot(0, 0), true, 'Out-of-range Slot 1 queues auto-approach intent');
        assert.ok(scene._pendingCombatIntent && scene._pendingCombatIntent.targetId === 2002, 'Auto-approach intent points at selected target');
        assert.deepEqual(sentOps, [], 'Out-of-range melee click does not emit premature CM_ATTACK');
        scene.clearPendingCombatIntent();
        scene.charPos = [3.5, 0, 0];
        assert.equal(cryUi.triggerQuickbarSlot(0, 0), true, 'In-range Slot 1 triggers CM_ATTACK on selected target');
        assert.equal(cryUi.triggerQuickbarSlot(0, 1), true, `In-range Slot 2 casts learned active skill #${activeSkillId}`);
        assert.deepEqual(sentOps, [0x00D2, 0x00D3]);

        // Cooldown gate blocks immediate recast until cooldown expires
        cryUi.handleSkillCooldowns([{ skillId: activeSkillId, remainingSec: 8 }]);
        assert.equal(cryUi.triggerQuickbarSlot(0, 1), false, 'Quickbar slot respects active cooldown');

        // Chain Skill proc & [Q] trigger
        cryUi.showChainSkillProc([{ skillId: 9902, name: 'Etapa 6 Followup', reqLevel: 1, timeWindowMs: 5000 }], 5000);
        assert.equal(cryUi._combatHud.chainPopup.style.display, 'flex');
        sentOps.length = 0;
        assert.equal(cryUi.triggerChainProc(0), true);
        assert.deepEqual(sentOps, [0x00D3]);

        // Revive dialog emits CM_REVIVE
        cryUi.handleDieEvent({ allowReviveByItem: true, allowReviveBySkill: false, remainingKiskSeconds: 0 });
        const reviveBtns = dom.doc.getElementById('cry-ui-revive-backdrop')?.children?.[0]?.children?.[2]?.children;
        assert.ok(reviveBtns?.length >= 2, 'SM_DIE mounts revive options dialog');
        sentOps.length = 0;
        reviveBtns[0].click();
        assert.deepEqual(sentOps, [0x00E7]);

        cryUi.dispose();
        scene.destroy();
      } finally {
        dom.restore();
      }
    });
  } finally {
    globalThis.fetch = origFetch;
    await new Promise((resolve) => testServer.close(resolve));
    if (prevPath === undefined) delete process.env.AION_CLIENT_PATH;
    else process.env.AION_CLIENT_PATH = prevPath;
  }
});
