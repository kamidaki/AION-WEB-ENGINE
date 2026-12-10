// tests/architectural_reorientation.test.js
// Comprehensive Verification Suite for AION Classic 5.0 Web Port Architectural Reorientation:
//  Test A: Zero Mock-Data & Strict GameServer/Multi-Shard Authority
//  Test B: Complete Elimination of Legacy LIVE_GAME Frame/JPEG Streaming
//  Test C: CryEngine XML as Single Source of Truth + Loose-File Hot-Reload Reflection
//  Test D: Native Full-Map WASM Parsers against Real Client PAKs (AION_CLIENT_PATH)
//  Test E: GPU Instancing (WebGPU + WebGL2), Frustum/LOD/Hi-Z Culling & 128m Chunk Streaming
//  Test F: Unlimited World Coordinates, Accurate CM_MOVE & Decoupled Free Camera

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

import server from '../../Código Fonte - Aion Web Port/backend/server.js';
import { configManager } from '../../Código Fonte - Aion Web Port/backend/ConfigManager.js';
import { SessionManager } from '../../Código Fonte - Aion Web Port/backend/SessionManager.js';
import { ClientVfsService } from '../../Código Fonte - Aion Web Port/backend/ClientVfsService.js';
import { selectGameServerEntry } from '../../Código Fonte - Aion Web Port/frontend/js/net/WebCompatibilityAdapter.js';
import { CryEngineWasmClient } from '../../Código Fonte - Aion Web Port/frontend/js/wasm/CryEngineWasmClient.js';
import { CryUiRenderer } from '../../Código Fonte - Aion Web Port/frontend/js/ui/CryUiRenderer.js';
import { IRenderBackend } from '../../Código Fonte - Aion Web Port/frontend/js/ral/RAL.js';
import { WebGPUBackend } from '../../Código Fonte - Aion Web Port/frontend/js/ral/WebGPUBackend.js';
import { WebGL2Backend } from '../../Código Fonte - Aion Web Port/frontend/js/ral/WebGL2Backend.js';
import { Mat4 } from '../../Código Fonte - Aion Web Port/frontend/js/scene/Math3D.js';
import { VisibilityCuller } from '../../Código Fonte - Aion Web Port/frontend/js/scene/VisibilityCuller.js';
import { WorldStreamingManager } from '../../Código Fonte - Aion Web Port/frontend/js/scene/WorldStreamingManager.js';
import { readJsModuleTree } from './_modular_source_helper.js';
import { AionScene } from '../../Código Fonte - Aion Web Port/frontend/js/scene/AionScene.js';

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
  buf[2] = 0x65; // GAME_STATIC_SERVER_BYTE
  buf[3] = invOp & 0xff;
  buf[4] = (invOp >> 8) & 0xff;
  buf.set(payloadBytes, 5);
  return buf;
}

function buildCharListPayload(characters) {
  // Header before count: listType(1) + playOk2(4) + unk(5) + count(1) = 11 bytes
  const perCharBytes = 768; // >= 760 required per AionNetAion SM_CHARACTER_LIST loop
  const buf = new Uint8Array(11 + characters.length * perCharBytes);
  const dv = new DataView(buf.buffer);
  buf[0] = 0; // listType
  dv.setUint32(1, 123456, true); // playOk2
  buf[10] = characters.length;

  characters.forEach((ch, idx) => {
    const base = 11 + idx * perCharBytes;
    dv.setUint32(base + 0, ch.objectId, true);
    // Fixed WStr (25 chars = 50B + 2B null = 52B at base+4..base+55)
    const nm = String(ch.name || '');
    for (let i = 0; i < Math.min(25, nm.length); i++) {
      dv.setUint16(base + 4 + i * 2, nm.charCodeAt(i), true);
    }
    dv.setUint32(base + 56, ch.gender ?? 1, true);
    dv.setUint32(base + 60, ch.race ?? 0, true);
    dv.setUint32(base + 64, ch.classId ?? 1, true);
    // +76 (appearance) + 4 (raceSex) = +80 -> base + 148
    dv.setUint32(base + 148, ch.mapId ?? 210010000, true);
    dv.setFloat32(base + 152, ch.x ?? 804.0, true);
    dv.setFloat32(base + 156, ch.y ?? 1365.0, true);
    dv.setFloat32(base + 160, ch.z ?? 118.0, true);
    // +4 (heading) -> level at base + 168
    dv.setUint32(base + 168, ch.level ?? 1, true);
    // +4 (titleId) + 92 (legion+lastOnline) -> visibleItems at base + 268 (20 * 17 = 340B)
    const vis = Array.isArray(ch.visibleItems) ? ch.visibleItems : [];
    vis.slice(0, 20).forEach((item, slotIdx) => {
      const vb = base + 268 + slotIdx * 17;
      buf[vb] = item.slot & 0xff;
      dv.setUint32(vb + 1, item.itemId >>> 0, true);
      dv.setUint32(vb + 5, 0, true);
      dv.setUint32(vb + 9, item.color >>> 0, true);
      dv.setUint32(vb + 13, 0, true);
    });
  });
  return buf;
}

function buildNpcInfoPayload({ x = 100, y = 200, z = 50, objectId = 9001, templateId = 203106, l10nId = 315001, level = 15, hpPct = 100 }) {
  const buf = new Uint8Array(64);
  const dv = new DataView(buf.buffer);
  dv.setFloat32(0, x, true);
  dv.setFloat32(4, y, true);
  dv.setFloat32(8, z, true);
  dv.setUint32(12, objectId, true);
  dv.setUint32(16, templateId, true);
  buf[27] = 30; // heading after 4+1+2 skip (pos 20..26)
  dv.setUint32(28, l10nId, true);
  // Skip 4+2+1+4+4 = 15 bytes -> masterName at 47 (2 bytes 0x0000 null utf16)
  buf[49] = hpPct & 0xff;
  // Skip 4 -> level at 54
  buf[54] = level & 0xff;
  return buf;
}

test('AION Classic 5.0 Architectural Reorientation — Tests A to F', async (t) => {
  await t.test('Test A: Zero mock data, strict multi-shard authority & authentic Classic 5.0 classes', async () => {
    // 1. SessionManager zero mock states
    const sm = new SessionManager();
    const acq = sm.acquireSession({
      username: 'auth_tester',
      clientInstanceId: 'tab-1',
      deviceFingerprint: 'fp-1'
    });
    assert.equal(acq.ok, true);
    assert.equal(acq.session.characterState, undefined, 'Must not fabricate characterState');
    assert.equal(acq.session.inventoryState, undefined, 'Must not fabricate inventoryState');
    assert.equal(acq.session.cameraState, undefined, 'Must not fabricate cameraState');

    // 2. /api/vfs/config gamePort null by default
    const origForcePort = process.env.AION_FORCE_GAME_PORT;
    delete process.env.AION_FORCE_GAME_PORT;
    const reqHandler = server.listeners('request')[0];
    const testSrv = http.createServer(reqHandler);
    await new Promise((r) => testSrv.listen(0, '127.0.0.1', r));
    const port = testSrv.address().port;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/vfs/config`);
      const cfg = await res.json();
      assert.equal(cfg.network.gamePort, null, 'Must not hardcode port 7777 in /api/vfs/config');
    } finally {
      if (origForcePort !== undefined) process.env.AION_FORCE_GAME_PORT = origForcePort;
      await new Promise((r) => testSrv.close(r));
    }

    // 3. selectGameServerEntry preserves shard ports & throws when missing
    const shards = [
      { id: 1, port: 7777, online: true },
      { id: 2, port: 7778, online: true },
      { id: 3, port: 7779, online: true }
    ];
    assert.equal(selectGameServerEntry(shards, 2).port, 7778);
    assert.equal(selectGameServerEntry(shards, 3).port, 7779);
    assert.throws(() => selectGameServerEntry([], 1), /SERVER_LIST_EMPTY/);
    assert.throws(() => selectGameServerEntry(shards, 99), /SERVER_NOT_FOUND/);

    // 4. WASM SM_CHARACTER_LIST (0, 1, 3) & SM_NPC_INFO zero fabricated labels
    const wasm = new CryEngineWasmClient();
    await wasm.init();

    for (const sampleChars of [
      [],
      [{ objectId: 101, name: 'TestA', classId: 16, level: 50, mapId: 220010000, visibleItems: [{ slot: 4, itemId: 100000723, color: 0 }] }],
      [
        { objectId: 1, name: 'One', classId: 1, level: 10 },
        { objectId: 2, name: 'Two', classId: 7, level: 20 },
        { objectId: 3, name: 'Three', classId: 16, level: 60 }
      ]
    ]) {
      wasm.resetGameNet();
      const pkt = encodeGameServerPacket(199, buildCharListPayload(sampleChars));
      const dec = wasm.gameDecryptServerPacket(pkt);
      assert.equal(dec.ok, true);
      assert.equal(dec.event?.type, 'SM_CHARACTER_LIST');
      assert.equal(dec.event?.characters?.length, sampleChars.length);
      if (sampleChars.length === 1) {
        assert.equal(dec.event.characters[0].visibleItems[0]?.itemId, 100000723);
      }
    }

    wasm.resetGameNet();
    const npcPkt = encodeGameServerPacket(14, buildNpcInfoPayload({ objectId: 5001, templateId: 203106, l10nId: 315001, level: 22 }));
    const npcDec = wasm.gameDecryptServerPacket(npcPkt);
    assert.equal(npcDec.ok, true);
    assert.equal(npcDec.event?.type, 'SM_NPC_INFO');
    assert.equal(npcDec.event?.l10nId, 315001);
    const { entities } = wasm.getWorldEntities();
    assert.equal(entities[0]?.name, '');
    assert.equal(/NPC #/i.test(JSON.stringify(npcDec.event)), false, 'SM_NPC_INFO must not fabricate NPC # strings');

    // 5. Real Classic 5.0 catalogs & classes when client present
    if (fs.existsSync(AION_CLIENT_DIR)) {
      const reqHandler2 = server.listeners('request')[0];
      const srv2 = http.createServer(reqHandler2);
      await new Promise((r) => srv2.listen(0, '127.0.0.1', r));
      const p2 = srv2.address().port;
      const origFetch = globalThis.fetch;
      globalThis.fetch = (u, opts) => origFetch(typeof u === 'string' && u.startsWith('/') ? `http://127.0.0.1:${p2}${u}` : u, opts);
      try {
        const c2 = new CryEngineWasmClient();
        const boot2 = await c2.discoverAndMountClientPaks(() => {}, { language: 'bra' });
        await c2.ensureClientCatalogsAsync();
        const isBra = boot2.activeLanguage === 'bra';
        assert.equal(c2.resolveClassDisplayNameSync(16), isBra ? 'Lutador' : 'Brawler', 'Class 16 must resolve to Classic 5.0 Brawler/Lutador, never Bard');
        const srv2Name = c2.resolveServerDisplayName(2);
        assert.ok(srv2Name && !/^Server #\d+$/i.test(srv2Name), `Expected real localized server 2 name, got ${srv2Name}`);
        if (isBra) assert.equal(srv2Name, 'Classic Remake: Brasil');
      } finally {
        globalThis.fetch = origFetch;
        await new Promise((r) => srv2.close(r));
      }
    }
  });

  await t.test('Test B: Complete elimination of legacy LIVE_GAME frame/JPEG streaming', () => {
    assert.equal(IRenderBackend.prototype.updateLiveTexture, undefined);
    assert.equal(WebGPUBackend.prototype.updateLiveTexture, undefined);
    assert.equal(WebGL2Backend.prototype.updateLiveTexture, undefined);

    for (const rel of ['frontend/js/ral/WebGPUBackend.js', 'frontend/js/ral/WebGL2Backend.js', 'frontend/js/scene/AionScene.js']) {
      const src = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');
      assert.equal(src.includes('updateLiveTexture'), false, `${rel} must not contain updateLiveTexture`);
      assert.equal(src.includes('_isLiveStream'), false, `${rel} must not contain _isLiveStream`);
      assert.equal(src.includes('streamLoopActive'), false, `${rel} must not contain streamLoopActive`);
      assert.equal(src.includes('uHasTexture == 2'), false, `${rel} must not contain uHasTexture == 2`);
      assert.equal(src.includes('LIVE_GAME'), false, `${rel} must not reference LIVE_GAME`);
    }
  });

  await t.test('Test C: CryEngine XML as single source of truth & hot-reload via isolated temp copy', async () => {
    // Strictly never modify the real AION_CLIENT_PATH — create an isolated temp loose XML client root
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aion-xml-hotreload-'));
    const tmpUiDir = path.join(tmpRoot, 'Data', 'UI');
    fs.mkdirSync(tmpUiDir, { recursive: true });
    const xmlPath = path.join(tmpUiDir, 'ui_login.xml');

    const buildLoginXml = (okFrame, colorStr) =>
      `<?xml version="1.0" encoding="utf-8"?>\n` +
      `<Screen name="UI_Login">\n` +
      `  <Dialog name="login_dialog" frame="0,0,1280,960">\n` +
      `    <Widget type="editbox" name="account" frame="440,360,220,30" text_color="1.0,1.0,1.0,1.0"/>\n` +
      `    <Widget type="editbox" name="password" flag="password" frame="440,400,220,30" text_color="1.0,1.0,1.0,1.0"/>\n` +
      `    <Widget type="button" name="ok" frame="${okFrame}" text="OK" text_color="${colorStr}"/>\n` +
      `  </Dialog>\n` +
      `</Screen>\n`;

    fs.writeFileSync(xmlPath, buildLoginXml('500,520,120,32', '1.0,1.0,1.0,1.0'), 'utf8');

    const prevClientPath = process.env.AION_CLIENT_PATH;
    process.env.AION_CLIENT_PATH = tmpRoot;
    configManager.lruCache.clear();
    const reqHandler = server.listeners('request')[0];
    const tmpSrv = http.createServer(reqHandler);
    await new Promise((r) => tmpSrv.listen(0, '127.0.0.1', r));
    const port = tmpSrv.address().port;
    const origFetch = globalThis.fetch;
    globalThis.fetch = (u, opts) => origFetch(typeof u === 'string' && u.startsWith('/') ? `http://127.0.0.1:${port}${u}` : u, opts);

    // Minimal DOM element tree for CryUiRenderer verification
    const origDoc = globalThis.document;
    const origWin = globalThis.window;
    const createMockEl = (tag) => {
      const el = {
        tagName: tag.toUpperCase(),
        children: [],
        style: {},
        dataset: {},
        id: '',
        className: '',
        _innerHTML: '',
        textContent: '',
        listeners: {},
        appendChild(c) { this.children.push(c); return c; },
        removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); },
        addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); },
        querySelectorAll() { return []; },
        querySelector() { return null; },
        focus() {}
      };
      Object.defineProperty(el, 'innerHTML', {
        get() { return this._innerHTML; },
        set(v) { this._innerHTML = String(v); if (!v) this.children = []; }
      });
      return el;
    };
    const rootEl = createMockEl('div');
    globalThis.document = {
      documentElement: { clientWidth: 1280, clientHeight: 720 },
      body: createMockEl('body'),
      createElement: (t) => createMockEl(t),
      getElementById: (id) => (id === 'cry-ui-root' ? rootEl : null)
    };
    globalThis.window = {
      innerWidth: 1280,
      innerHeight: 720,
      addEventListener() {},
      removeEventListener() {}
    };

    try {
      const wasm = new CryEngineWasmClient();
      await wasm.init();
      await wasm.loadClientConfig();
      const firstMount = await wasm.locateAndMountMissingPaks(['data/ui/ui_login.xml']);
      assert.ok(firstMount.matches['data/ui/ui_login.xml']?.loose, 'Loose override in temp dir must resolve');

      const firstTree = await wasm.decodeXmlFromPakAsync('data/ui/ui_login.xml');
      assert.equal(firstTree.ok, true);

      const ui = new CryUiRenderer({ wasmClient: wasm, rootEl });
      await ui.renderLoginScreen(firstTree.tree);
      let okBtn1 = rootEl.children.find((c) => c.dataset?.xmlWidget === 'ok');
      assert.ok(okBtn1);
      assert.equal(okBtn1.style.color, 'rgba(255, 255, 255, 1)');
      const origLeft = parseInt(okBtn1.style.left, 10);
      const origWidth = parseInt(okBtn1.style.width, 10);

      // Mutate XML only in isolated temp dir and trigger hot-reload without editing JS or CSS
      fs.writeFileSync(xmlPath, buildLoginXml('620,580,210,48', '1.0,0.0,0.0,1.0'), 'utf8');
      const reloadRes = await ui.reloadActiveUiXml('data/ui/ui_login.xml');
      assert.equal(reloadRes.ok, true);

      const okBtn2 = rootEl.children.find((c) => c.dataset?.xmlWidget === 'ok');
      assert.ok(okBtn2);
      assert.equal(okBtn2.style.color, 'rgba(255, 0, 0, 1)', 'Modified XML text_color must immediately update DOM');
      assert.ok(parseInt(okBtn2.style.left, 10) > origLeft, 'Modified XML frame X must move widget in DOM');
      assert.ok(parseInt(okBtn2.style.width, 10) > origWidth, 'Modified XML frame width must resize widget in DOM');
    } finally {
      globalThis.fetch = origFetch;
      if (origDoc === undefined) delete globalThis.document; else globalThis.document = origDoc;
      if (origWin === undefined) delete globalThis.window; else globalThis.window = origWin;
      await new Promise((r) => tmpSrv.close(r));
      if (prevClientPath === undefined) delete process.env.AION_CLIENT_PATH;
      else process.env.AION_CLIENT_PATH = prevClientPath;
      configManager.lruCache.clear();
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  await t.test('Test D: Native full-map WASM parsers against real AION Classic 5.0 client PAKs', async () => {
    if (!fs.existsSync(AION_CLIENT_DIR)) return;

    const wasm = new CryEngineWasmClient();
    await wasm.init();

    // 1. lc1/brush.lst
    const lc1Pak = path.join(AION_CLIENT_DIR, 'Levels', 'lc1', 'Level.pak');
    wasm.mountPak('levels/lc1/level.pak', fs.readFileSync(lc1Pak), { bindRoot: 'levels/lc1/', priority: 30 });
    const brush = await wasm.loadBrushScene('levels/lc1/brush.lst', 1.0);
    assert.equal(brush.geoms.length, 1117);
    assert.equal(brush.instances.length, 8359);
    const collCount = brush.instances.filter((i) => i.isCollisionOnly).length;
    assert.equal(collCount, 294); // 194 legacy + 100 recovered col_* / _col_ / nowalk_* wall colliders in lc1

    // 2. lf1/objects.lst + BuildTerrainTileFromH32 seam continuity + surfaceIds
    const lf1Pak = path.join(AION_CLIENT_DIR, 'Levels', 'lf1', 'Level.pak');
    wasm.mountPak('levels/lf1/level.pak', fs.readFileSync(lf1Pak), { bindRoot: 'levels/lf1/', priority: 30 });
    const objs = await wasm.loadObjectsLstScene('levels/lf1/objects.lst', 3072.0);
    assert.equal(objs.count, 10937);

    const tileA = wasm.buildTerrainTileFromH32FromPak('levels/lf1/terrain/land_map.h32', 65, 3072.0, 0.03125, 1024.0, 1024.0, 128.0);
    const tileB = wasm.buildTerrainTileFromH32FromPak('levels/lf1/terrain/land_map.h32', 65, 3072.0, 0.03125, 1152.0, 1024.0, 128.0);
    assert.ok(tileA && tileB);
    assert.equal(tileA.surfaceIds.length, 65 * 65);
    assert.ok(tileA.surfaceIds.some((s) => s > 0), 'surfaceIds must contain real H32 surface type IDs');
    // Check shared seam edge X=1152 (tileA gx=64 vs tileB gx=0 across several rows)
    for (const gy of [0, 16, 32, 48, 64]) {
      const idxA = (gy * 65 + 64) * 8;
      const idxB = (gy * 65 + 0) * 8;
      assert.ok(Math.abs(tileA.vertices[idxA + 1] - tileB.vertices[idxB + 1]) < 1e-4, 'Adjacent tile seam Y must match');
      assert.ok(Math.abs(tileA.vertices[idxA + 3] - tileB.vertices[idxB + 3]) < 1e-4, 'Adjacent tile seam normal X must be continuous');
      assert.ok(Math.abs(tileA.vertices[idxA + 4] - tileB.vertices[idxB + 4]) < 1e-4, 'Adjacent tile seam normal Y must be continuous');
    }

    // 3. Multi-submaterial CGF + NoDraw collision stripping
    const meshPak = path.join(AION_CLIENT_DIR, 'Levels', 'common', 'Mesh_Meshes_055.pak');
    wasm.mountPak('levels/common/mesh_meshes_055.pak', fs.readFileSync(meshPak), { bindRoot: 'levels/common/', priority: 20 });
    const triCgfPath = wasm.listEntries('.cgf').find((e) => /bu_l_triangle_02b\.cgf$/i.test(e));
    const triMesh = triCgfPath ? wasm.loadCgfFromPak(triCgfPath, 0.01) : null;
    assert.ok(triMesh);
    assert.equal(triMesh.submeshes.length, 2, 'bu_l_triangle_02b.cgf must emit 2 visual submeshes');
    assert.notEqual(triMesh.submeshes[0].material.diffuseTex, triMesh.submeshes[1].material.diffuseTex);

    // 4. Items & NPCs streaming BinXML C++ indexers
    const itemsPak = path.join(AION_CLIENT_DIR, 'Data', 'items', 'items.pak');
    const npcsPak = path.join(AION_CLIENT_DIR, 'Data', 'npcs', 'npcs.pak');
    wasm.mountPak('data/items/items.pak', fs.readFileSync(itemsPak), { bindRoot: 'items/', priority: 10 });
    wasm.mountPak('data/npcs/npcs.pak', fs.readFileSync(npcsPak), { bindRoot: 'npcs/', priority: 10 });
    const itemCount = await wasm.indexItemsCatalogFromPakAsync('items/client_items.xml');
    const npcCount = await wasm.indexNpcsCatalogFromPakAsync('npcs/client_npcs.xml');
    assert.ok(itemCount > 50000, `Expected >50k items indexed, got ${itemCount}`);
    assert.ok(npcCount > 30000, `Expected >30k NPCs indexed, got ${npcCount}`);
    assert.ok(wasm.lookupItemById(100000723)?.mesh, 'Item 100000723 must resolve mesh');
    assert.equal(wasm.lookupNpcById(203106)?.desc, 'STR_NPC_Alaus');
    assert.equal(wasm.lookupNpcById(700001)?.dir, 'NPC/Level_Object/oldcube');
    assert.equal(wasm.lookupNpcById(210126)?.mesh, 'FrillFaimam');
  });

  await t.test('Test E: GPU Instancing, Frustum/LOD/Hi-Z Culling & 128m Chunk Streaming', () => {
    assert.equal(typeof WebGPUBackend.prototype.drawMeshInstanced, 'function');
    assert.equal(typeof WebGPUBackend.prototype.deleteBuffer, 'function');
    assert.equal(typeof WebGL2Backend.prototype.drawMeshInstanced, 'function');
    assert.equal(typeof WebGL2Backend.prototype.deleteBuffer, 'function');

    const wgpuSrc = readJsModuleTree(path.join(ROOT_DIR, 'frontend/js/ral/WebGPUBackend.js'));
    assert.equal(wgpuSrc.includes('MAX_DRAWS_PER_FRAME = 256'), false, 'Old 256 draw cap must be removed');
    assert.ok(wgpuSrc.includes('vs_instanced'), 'WebGPU WGSL must support GPU instancing');

    // 1. VisibilityCuller verification
    const proj = Mat4.create();
    const view = Mat4.create();
    const vp = Mat4.create();
    Mat4.perspective(proj, 60 * Math.PI / 180, 16 / 9, 0.5, 1000.0);
    Mat4.lookAt(view, [0, 5, 10], [0, 5, -50], [0, 1, 0]);
    Mat4.multiply(vp, proj, view);

    const culler = new VisibilityCuller();
    culler.beginFrame(vp, [0, 5, 10]);
    culler.rasterizeOccluderAabb(-20, 0, -25, 20, 25, -20);

    const visibleRes = culler.testInstance([-2, 2, -15, 2, 6, -12], 3.0, 800.0);
    assert.equal(visibleRes.visible, true);

    const occludedRes = culler.testInstance([-2, 2, -48, 2, 6, -42], 3.0, 800.0);
    assert.equal(occludedRes.visible, false);
    assert.equal(occludedRes.reason, 'occlusion', 'Object strictly behind tall occluder wall must be Hi-Z occluded');

    const behindCamRes = culler.testInstance([-2, 2, 30, 2, 6, 35], 3.0, 800.0);
    assert.equal(behindCamRes.visible, false);
    assert.equal(behindCamRes.reason, 'frustum');

    const farLodRes = culler.testInstance([-1, 0, -900, 1, 2, -898], 1.5, 400.0);
    assert.equal(farLodRes.visible, false);
    assert.equal(farLodRes.reason, 'lod');

    // 2. WorldStreamingManager chunking, batching & eviction
    const instancedDraws = [];
    const deletedBuffers = [];
    const mockBackend = {
      createBuffer: (type, data) => ({ type, byteLength: data.byteLength }),
      deleteBuffer: (b) => deletedBuffers.push(b),
      drawIndexed: () => {},
      drawMeshInstanced: (mesh, mats, count, _vp, _l, _t, sm) => instancedDraws.push({ mesh, count, sm })
    };

    const geoms = ['objects/tree_a.cgf', 'objects/rock_b.cgf'];
    const instances = [];
    for (let i = 0; i < 2000; i++) {
      const wx = 1000 + (i % 40) * 16;
      const wz = -1000 - Math.floor(i / 40) * 16;
      const m = new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, wx, 5, wz, 1]);
      instances.push({ geomIndex: i % 2, modelMatrix: m, isCollisionOnly: false });
    }
    const streamer = new WorldStreamingManager({
      backend: mockBackend,
      levelName: 'lf1',
      levelInfo: { mapWorldSize: 3072.0, waterLevel: 0, vegetationFiles: [] },
      brushScene: { geoms, instances },
      chunkSize: 128.0,
      activeRadiusChunks: 2,
      evictRadiusChunks: 3,
      preloadCoarseTerrain: false
    });
    assert.ok(streamer.chunks.size > 4, 'Instances must be partitioned across multiple 128m chunks');

    // Seed ready meshes directly in geomCache to test pure batching & eviction
    for (const gp of geoms) {
      streamer.geomCache.set(gp, {
        status: 'ready',
        localBounds: [-1, 0, -1, 1, 3, 1],
        gpuMesh: { vertexCount: 16, indexCount: 24, indexType: 32, gpuVertexBuffer: {}, gpuIndexBuffer: {} },
        submeshes: [{ firstIndex: 0, indexCount: 24 }],
        gpuSubMaterials: [{}]
      });
    }
    // Seed a distant terrain tile beyond evictRadius to verify deleteBuffer eviction
    const fakeTileMesh = { gpuVertexBuffer: { id: 'v' }, gpuIndexBuffer: { id: 'i' } };
    streamer.terrainTiles.set('0,0', { cx: 0, cz: 0, gpuMesh: fakeTileMesh, bounds: [0, 0, -128, 128, 10, 0] });

    const lookAtTest = Mat4.create();
    Mat4.lookAt(lookAtTest, [1200, 35, -1200], [1200, 5, -1400], [0, 1, 0]);
    Mat4.multiply(vp, proj, lookAtTest);

    streamer.update([1200, 35, -1200]);
    assert.equal(deletedBuffers.includes(fakeTileMesh), true, 'Out-of-range tiles must trigger backend.deleteBuffer');

    streamer.render(mockBackend, vp, { sunDir: [0, 1, 0], sunColor: [1, 1, 1], ambientColor: [0.5, 0.5, 0.5], fogColor: [0, 0, 0], fogDensity: 0, cameraPos: [1200, 35, -1200] }, culler);
    const sStats = streamer.getStats();
    assert.ok(sStats.renderedInstances > 10, 'Visible nearby instances must render');
    assert.ok(sStats.instancedBatches <= 2 && sStats.instancedBatches < sStats.renderedInstances, 'Multiple identical meshes must batch into single instanced draws');
    streamer.dispose();
  });

  await t.test('Test F: Unlimited world coordinates, accurate CM_MOVE & decoupled Free Camera', () => {
    const noopTarget = {
      width: 1280, height: 720, clientWidth: 1280, clientHeight: 720,
      style: {}, listeners: {},
      classList: { add() {}, remove() {}, contains() { return false; } },
      addEventListener() {}, removeEventListener() {}, focus() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 })
    };
    const origWin = globalThis.window;
    const origDoc = globalThis.document;
    const origRaf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = () => 0;
    globalThis.document = { hidden: false, hasFocus: () => true, addEventListener() {}, removeEventListener() {} };
    globalThis.window = { innerWidth: 1280, innerHeight: 720, addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1 };

    const drawnMatrices = [];
    const mockBackend = {
      type: 'WebGPU',
      createBuffer: (type, data) => ({ type, data }),
      beginFrame() {},
      drawIndexed(_m, model) { drawnMatrices.push(new Float32Array(model)); },
      endFrame() {}
    };

    try {
      const scene = new AionScene(noopTarget, mockBackend, {}, { engineMode: 'WASM_CRYENGINE' });
      scene.running = false;
      scene.setWasmWorldOrigin({ worldId: 210010000, x: 1850.0, y: 1950.0, z: 140.0, heading: 0 });
      assert.equal(scene.charPos[0], 1850.0, 'Must allow coordinates > 240 without clamping');
      assert.equal(scene.charPos[2], -1950.0);

      // Register local player mesh
      scene.wasmSceneItems = [{
        id: 'local_pc_part_0',
        isLocalPlayer: true,
        gpuMesh: { vertexCount: 3, indexCount: 3, gpuVertexBuffer: {}, gpuIndexBuffer: {} },
        modelMatrix: new Float32Array(16)
      }];

      let moveEmitted = null;
      scene.onWasmPlayerMoved = (ax, ay, az, h) => { moveEmitted = { ax, ay, az, h }; };
      scene._lastNetMoveSentMs = 0;
      scene.activeKeys.add('KeyW');
      scene._updateSimulation(0.25);
      scene.activeKeys.clear();
      assert.ok(moveEmitted);
      assert.ok(Math.abs(moveEmitted.ax - scene.charPos[0]) < 1e-3);
      assert.ok(Math.abs(moveEmitted.ay - (-scene.charPos[2])) < 1e-3);

      scene._render();
      assert.ok(drawnMatrices.length > 0);
      assert.ok(Math.abs(drawnMatrices[0][12] - scene.charPos[0]) < 1e-3, 'isLocalPlayer matrix must track charPos X');
      assert.ok(Math.abs(drawnMatrices[0][14] - scene.charPos[2]) < 1e-3, 'isLocalPlayer matrix must track charPos Z');

      // Free Camera decoupling: WASD moves freeCameraPos without altering charPos or sending CM_MOVE
      const savedCharPos = [...scene.charPos];
      let cmMoveDuringFreeCam = false;
      scene.onWasmPlayerMoved = () => { cmMoveDuringFreeCam = true; };
      assert.equal(scene.toggleFreeCamera(true), true);
      scene.activeKeys.add('KeyW');
      scene._updateSimulation(0.25);
      scene.activeKeys.clear();
      assert.deepEqual(scene.charPos, savedCharPos, 'Free Camera must never alter player charPos');
      assert.equal(cmMoveDuringFreeCam, false, 'Free Camera must never emit CM_MOVE');
      assert.notDeepEqual(scene.freeCameraPos, [savedCharPos[0], savedCharPos[1] + 4.0, savedCharPos[2]]);
      scene.destroy();
    } finally {
      if (origRaf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = origRaf;
      if (origDoc === undefined) delete globalThis.document; else globalThis.document = origDoc;
      if (origWin === undefined) delete globalThis.window; else globalThis.window = origWin;
    }
  });

  await t.test('Test G: CM_CREATE_CHARACTER 76B appearance, SM_STATS_INFO EXP, local player dedup/stop & XML tabsheet toggling', async () => {
    const wasm = new CryEngineWasmClient();
    await wasm.init();

    // 1. Exact 76B appearance block -> height=1.0 and trailing type=0 at exact offsets (unencrypted pre-SM_KEY layout check)
    wasm.resetGameNet();
    const pkt = wasm.gameBuildCreateCharacter({ accountName: 'obelisk', charName: 'WebHero', gender: 1, race: 0, classId: 1, heightPercent: 100 });
    // 2B frameLen + 5B header + 4 accountId + 16 WStr("obelisk") + 52 WStr(25) + 12 (gender/race/class) + 76 appearance + 1 type = 168B
    assert.equal(pkt.byteLength, 168, 'CM_CREATE_CHARACTER must match exact 76B appearance block (168B total)');
    const dvTx = new DataView(pkt.buffer, pkt.byteOffset, pkt.byteLength);
    assert.ok(Math.abs(dvTx.getFloat32(163, true) - 1.0) < 1e-5, 'Height float must land at offset 163');
    assert.equal(pkt[167], 0, 'Trailing creation type byte must be 0');

    // 2. SM_STATS_INFO EXP fields
    const statsPayload = new Uint8Array(104);
    const dvStats = new DataView(statsPayload.buffer);
    dvStats.setUint32(0, 777, true);
    dvStats.setUint16(32, 25, true);
    dvStats.setBigUint64(40, 5000n, true); // expNeed (maxExp)
    dvStats.setBigUint64(48, 50n, true);   // expRecoverable
    dvStats.setBigUint64(56, 1234n, true); // expShown (exp)
    dvStats.setUint32(68, 2000, true);     // maxHp
    dvStats.setUint32(72, 1800, true);     // hp
    dvStats.setUint32(76, 1500, true);     // maxMp
    dvStats.setUint32(80, 1400, true);     // mp
    dvStats.setUint16(84, 4000, true);     // maxDp
    dvStats.setUint16(86, 1200, true);     // dp
    dvStats.setUint32(96, 60, true);       // maxFp
    dvStats.setUint32(100, 55, true);      // fp
    const statsDec = wasm.gameDecryptServerPacket(encodeGameServerPacket(1, statsPayload));
    assert.equal(statsDec.ok, true);
    assert.equal(statsDec.event.exp, 1234);
    assert.equal(statsDec.event.maxExp, 5000);
    assert.equal(statsDec.event.recoverableExp, 50);
    assert.equal(statsDec.event.fp, 55);

    // 3. SM_CREATE_CHARACTER visibleItems
    const charBytes = buildCharListPayload([{ objectId: 991, name: 'NewHero', classId: 1, level: 1, visibleItems: [{ slot: 4, itemId: 100000723, color: 0 }] }]);
    // Extract single 768B character block after 11B list header and wrap as SM_CREATE_CHARACTER [u32 code=0][writePlayerInfo]
    const createOkPayload = new Uint8Array(4 + 768);
    createOkPayload.set(charBytes.subarray(11), 4);
    const createOkDec = wasm.gameDecryptServerPacket(encodeGameServerPacket(200, createOkPayload));
    assert.equal(createOkDec.ok, true);
    assert.equal(createOkDec.event.code, 0);
    assert.equal(createOkDec.event.character.name, 'NewHero');
    assert.equal(createOkDec.event.character.visibleItems?.[0]?.itemId, 100000723);

    // 4. AionScene localPlayerObjectId dedup + elevated spawn Z preservation + stop mask=0x00
    const origWin = globalThis.window;
    const origDoc = globalThis.document;
    const origRaf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = () => 0;
    globalThis.document = { hidden: false, hasFocus: () => true, addEventListener() {}, removeEventListener() {} };
    globalThis.window = { innerWidth: 1280, innerHeight: 720, addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1 };
    const noopTarget = {
      width: 1280, height: 720, clientWidth: 1280, clientHeight: 720,
      style: {}, classList: { add() {}, remove() {}, contains: () => false },
      addEventListener() {}, removeEventListener() {}, focus() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 })
    };
    const mockBackend = {
      type: 'WebGPU',
      createBuffer: (type, data) => ({ type, data }),
      createRawTexture: () => ({}),
      beginFrame() {}, drawIndexed() {}, endFrame() {}
    };
    try {
      const scene = new AionScene(noopTarget, mockBackend, {}, { engineMode: 'WASM_CRYENGINE', wasmClient: wasm });
      scene.running = false;
      scene.worldStreamer = { sampleHeight: () => 500.0, update() {}, render() { return 0; }, dispose() {} };
      scene.setWasmWorldOrigin({ worldId: 110010000, x: 1500, y: 1500, z: 560.0, heading: 0 }, 777);
      assert.equal(scene.charPos[1], 560.0, 'Elevated bridge/temple spawn Z must not be dropped to underlying H32 terrain');

      const dummyMeshPart = [{ gpuMesh: { vertexCount: 3, indexCount: 3, gpuVertexBuffer: {}, gpuIndexBuffer: {} }, gpuTexture: null, gpuMaterial: null }];
      scene._remoteModelGpuCache = new Map([
        ['pc_0_0', dummyMeshPart],
        ['npc_203106', dummyMeshPart]
      ]);
      scene.setWasmRemoteEntities([
        { objectId: 777, isNpc: false, race: 0, gender: 0, name: 'LocalClone', x: 1500, y: 1500, z: 560 },
        { objectId: 888, isNpc: true, templateId: 203106, name: 'Guardian', x: 1510, y: 1505, z: 560 }
      ]);
      assert.equal(scene.wasmRemoteItems.some((it) => it.name.includes('LocalClone')), false, 'Local player objectId must be filtered from wasmRemoteItems');
      assert.equal(scene.wasmRemoteItems.some((it) => it.name.includes('Guardian')), true, 'Remote NPC must still populate wasmRemoteItems');

      const moveEvents = [];
      scene.onWasmPlayerMoved = (ax, ay, az, h, mask) => moveEvents.push({ ax, ay, az, h, mask });
      scene._lastNetMoveSentMs = 0;
      scene.activeKeys.add('KeyW');
      scene._updateSimulation(0.25);
      scene.activeKeys.clear();
      scene._updateSimulation(0.10);
      assert.equal(moveEvents.length, 2);
      assert.equal(moveEvents[0].mask, 0xE0);
      assert.equal(moveEvents[1].mask, 0x00, 'Releasing movement keys must send CM_MOVE stop packet (mask=0x00)');
      scene.destroy();
    } finally {
      if (origRaf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = origRaf;
      if (origDoc === undefined) delete globalThis.document; else globalThis.document = origDoc;
      if (origWin === undefined) delete globalThis.window; else globalThis.window = origWin;
    }

    // 5. CryUiRenderer tabsheet/tabpage hiding & switching
    const origDoc2 = globalThis.document;
    const mkEl = (tag) => {
      const classes = new Set();
      return {
        tagName: tag.toUpperCase(),
        style: {},
        dataset: {},
        children: [],
        listeners: {},
        classList: {
          add: (c) => classes.add(c),
          toggle: (c, f) => (f ? classes.add(c) : classes.delete(c)),
          contains: (c) => classes.has(c)
        },
        appendChild(c) { this.children.push(c); return c; },
        addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); },
        querySelector() { return null; }
      };
    };
    const container = mkEl('div');
    globalThis.document = { createElement: (t) => mkEl(t), getElementById: () => container };
    try {
      const ui = new CryUiRenderer({ wasmClient: wasm, rootEl: container });
      const dlgNode = {
        tag: 'Dialog',
        attrs: { name: 'test_tabs', frame: '0,0,400,200' },
        children: [{
          tag: 'Widget',
          attrs: { type: 'tabsheet', name: 'my_sheet', frame: '0,0,400,200' },
          children: [
            { tag: 'Widget', attrs: { type: 'tabpage', name: 'pg0', frame: '0,26,400,174' }, children: [{ tag: 'Widget', attrs: { type: 'static', name: 's0', frame: '5,5,50,20', text: 'Tab0' } }] },
            { tag: 'Widget', attrs: { type: 'tabpage', name: 'pg1', frame: '0,26,400,174' }, children: [{ tag: 'Widget', attrs: { type: 'static', name: 's1', frame: '5,5,50,20', text: 'Tab1' } }] },
            { tag: 'Widget', attrs: { type: 'tab', name: 'hdr', frame: '0,0,400,26' }, children: [
              { tag: 'Widget', attrs: { type: 'tabbutton', name: 'b0', frame: '0,0,60,26', text: '0' } },
              { tag: 'Widget', attrs: { type: 'tabbutton', name: 'b1', frame: '60,0,60,26', text: '1' } }
            ]}
          ]
        }]
      };
      const { items } = ui.resolveDialogLayout(dlgNode, 1280, 720, { refScreenW: 1920, refScreenH: 1080 });
      const widgets = ui._mountResolvedDialogItems(container, items);
      assert.notEqual(widgets.get('s0').style.display, 'none');
      assert.equal(widgets.get('s1').style.display, 'none', 'Inactive tabpage child must start hidden');
      ui.activateTabPage(container, 'my_sheet', 1);
      assert.equal(widgets.get('s0').style.display, 'none');
      assert.notEqual(widgets.get('s1').style.display, 'none', 'activateTabPage(1) must reveal page 1');
    } finally {
      if (origDoc2 === undefined) delete globalThis.document; else globalThis.document = origDoc2;
    }
  });

  await t.test('Test H: PC armor prefix mapping, LC1a->Santuário fallback, center-first streaming, Aion_BG_Base lighting & UI cleanup', async () => {
    // 1. resolveEntityMeshAsync item prefix & ch_a001 starter body fallback + LC1a zone fallback
    const wasmMock = Object.create(CryEngineWasmClient.prototype);
    wasmMock.initialized = true;
    wasmMock._catalogsPromise = Promise.resolve();
    wasmMock._entityMeshCache = new Map();
    wasmMock._worldIdMapPromise = Promise.resolve(new Map([['110030000', 'lc1a']]));
    wasmMock._levelStringsLoaded = true;
    wasmMock.listEntries = () => [];
    wasmMock.lookupString = (k) => (k === 'STR_ZONE_NAME_LC1' ? 'Santuário' : k);
    wasmMock.lookupItemById = (id) => (id === 110601375
      ? { id, mesh: 'PL_R105_Body', meshChange: '0', equipmentSlots: 'torso' }
      : null);
    const requestedCgfs = [];
    wasmMock.locateAndMountMissingPaks = async () => ({ mounted: 0, matches: {} });
    wasmMock.loadCgfFromPakAsync = async (p) => {
      requestedCgfs.push(p);
      return {
        name: p,
        vertexCount: 3,
        indexCount: 3,
        vertices: new Float32Array(24),
        indices: new Uint32Array([0, 1, 2]),
        material: { diffuseTex: '' }
      };
    };
    wasmMock.loadMaterialBundleForMesh = async () => ({ diffuse: null, normal: null, specular: null, emissive: null });

    const eqRes = await wasmMock.resolveEntityMeshAsync({
      isNpc: false,
      race: 0,
      gender: 1,
      visibleItems: [{ slot: 8, itemId: 110601375, color: 0 }]
    });
    assert.ok(eqRes?.parts?.some((p) => p.path === 'objects/pc/lf/mesh/lfpl_r105_body.cgf'), 'Equipped torso PL_R105_Body must resolve with lf prefix');

    requestedCgfs.length = 0;
    const nakedRes = await wasmMock.resolveEntityMeshAsync({ isNpc: false, race: 0, gender: 1, visibleItems: [] });
    assert.ok(nakedRes?.parts?.some((p) => p.path === 'objects/pc/lf/mesh/lfch_a001_body.cgf'), 'Empty visibleItems must fall back to lfch_a001_body.cgf starter mesh');

    const zoneName = await wasmMock.resolveWorldDisplayName(110030000);
    assert.equal(zoneName, 'Santuário', 'LC1a (110030000) must fall back to STR_ZONE_NAME_LC1 -> Santuário');

    // 2. WorldStreamingManager center-first ordering, preloadNear, and lit Aion_BG_Base
    const mockGpuBackend = {
      createBuffer: (type, data) => ({ type, data }),
      createRawTexture: () => ({}),
      deleteBuffer() {}
    };
    const fakeWasm = {
      listEntries: () => [],
      locateAndMountMissingPaks: async () => ({ mounted: 0 }),
      loadCgfFromPakAsync: async (p) => ({
        name: p,
        vertexCount: 3,
        indexCount: 3,
        bounds: [-1, 0, -1, 1, 2, 1],
        vertices: new Float32Array(24),
        indices: new Uint32Array([0, 1, 2]),
        submeshes: [{ firstIndex: 0, indexCount: 3, material: { shaderName: 'Aion_BG_Base' } }]
      }),
      loadSubmeshMaterialsForMesh: async () => [{ diffuse: null, twoSided: false, additive: false }]
    };
    const streamer = new WorldStreamingManager({
      wasmClient: fakeWasm,
      backend: mockGpuBackend,
      levelName: 'lc1a',
      levelInfo: { mapWorldSize: 3072, waterLevel: 0, vegetationFiles: [] },
      brushScene: {
        geoms: ['levels/common/light/structures/buildings/city/bu_l_re_entrance_01b.cgf'],
        instances: [{
          id: 1,
          geomIndex: 0,
          isCollisionOnly: false,
          modelMatrix: new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 1340,570,-1510,1])
        }]
      }
    });
    assert.deepEqual(streamer._ringOffsets[0], { dx: 0, dz: 0, distSq: 0 }, 'Ring offsets must be sorted center-first');
    const pre = await streamer.preloadNear([1343, 571, -1510], 150, 72);
    assert.equal(pre.loaded, 1);
    const geomEntry = streamer.geomCache.get('levels/common/light/structures/buildings/city/bu_l_re_entrance_01b.cgf');
    assert.equal(geomEntry?.status, 'ready');
    assert.equal(geomEntry?.gpuSubMaterials?.[0]?.unlit, false, 'Aion_BG_Base architecture must receive lighting (unlit === false)');
    streamer.dispose();

    // 3. CryUiRenderer overlap skipping & raw STR_* stripping
    const origDoc3 = globalThis.document;
    const origWin3 = globalThis.window;
    const mkDom = (tag) => {
      const classes = new Set();
      return {
        tagName: tag.toUpperCase(),
        id: '',
        style: {},
        dataset: {},
        children: [],
        listeners: {},
        classList: {
          add: (...cs) => cs.forEach((c) => classes.add(c)),
          toggle: (c, f) => (f ? classes.add(c) : classes.delete(c)),
          contains: (c) => classes.has(c)
        },
        appendChild(c) { this.children.push(c); return c; },
        addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); },
        querySelector() { return null; },
        focus() {}
      };
    };
    const rootEl = mkDom('div');
    const byId = new Map();
    const origCreate = (t) => {
      const el = mkDom(t);
      return new Proxy(el, {
        set(target, prop, val) {
          target[prop] = val;
          if (prop === 'id' && val) byId.set(val, target);
          return true;
        }
      });
    };
    globalThis.document = {
      documentElement: { clientWidth: 1280, clientHeight: 720 },
      body: rootEl,
      createElement: origCreate,
      getElementById: (id) => byId.get(id) || null
    };
    globalThis.window = { innerWidth: 1280, innerHeight: 720, addEventListener() {}, removeEventListener() {} };
    try {
      const fakeUiWasm = {
        initialized: true,
        lookupString: (k) => (k === 'STR_CHAT_DIALOG__CHAT_TABFRAME_CH_TAB_0' ? 'Todos' : k),
        listEntries: () => [],
        ensureClientCatalogsAsync: async () => {},
        resolveClassDisplayName: async () => 'Gladiador',
        resolveWorldDisplayName: async () => 'Santuário',
        uiScreens: {
          serverSelect: {
            tree: {
              tag: 'UI',
              children: [{
                tag: 'Dialog',
                attrs: { name: 'server_select_dialog', frame: '0,0,1920,1080', flag: 'alwaysfittoscreen' },
                children: [
                  { tag: 'Widget', attrs: { type: 'container', name: 'main_grid', frame: '600,300,500,400' } },
                  { tag: 'Widget', attrs: { type: 'container', name: 'serverList_origin', frame: '600,300,500,400' } },
                  { tag: 'Widget', attrs: { type: 'button', name: 'security_button', frame: '20,20,200,60', text: 'STR_SERVER_LIST_DIALOG_CONFIGURATION' } },
                  { tag: 'Widget', attrs: { type: 'static', name: 'raw_key_lbl', frame: '10,10,120,20', text: 'STR_UNLOCALIZED_KEY' } },
                  { tag: 'Widget', attrs: { type: 'button', name: 'start_button', frame: '800,900,200,40', text: 'OK' } }
                ]
              }]
            }
          },
          charSelect: {
            tree: {
              tag: 'UI',
              children: [{
                tag: 'Dialog',
                attrs: { name: 'select_char_dialog_new', frame: '0,0,1920,1080', flag: 'alwaysfittoscreen' },
                children: [
                  { tag: 'Widget', attrs: { type: 'static', name: 'char_reason', frame: '760,52,400,140' } },
                  { tag: 'Widget', attrs: { type: 'container', name: 'char_list', frame: '1400,200,380,400' } },
                  { tag: 'Widget', attrs: { type: 'button', name: 'select_delete', frame: '1500,900,72,98', text: 'Deletar' } },
                  { tag: 'Widget', attrs: { type: 'button', name: 'select_restore', frame: '1500,900,72,98', text: 'Restaurar' } },
                  { tag: 'Widget', attrs: { type: 'button', name: 'start_button', frame: '850,900,200,40', text: 'Começar' } }
                ]
              }]
            }
          },
          chatDialog: {
            tree: {
              tag: 'UI',
              children: [{
                tag: 'Dialog',
                attrs: { name: 'chat_dialog', frame: '0,645,394,154' },
                children: [{
                  tag: 'Widget',
                  attrs: { type: 'tabsheet', name: 'chat_tabframe', frame: '2,2,390,150' },
                  children: [
                    { tag: 'Widget', attrs: { type: 'tabpage', name: 'ch_tabpage_0', frame: '0,26,390,126' } },
                    { tag: 'Widget', attrs: { type: 'tabbutton', name: 'ch_tab_0', frame: '53,0,36,26', text: 'STR_CHAT_DIALOG__CHAT_TABFRAME_CH_TAB_0' } },
                    { tag: 'Widget', attrs: { type: 'tabbutton', name: 'ch_tab_1', frame: '90,0,47,26', text: 'STR_CHAT_DIALOG__CHAT_TABFRAME_CH_TAB_1' } },
                    { tag: 'Widget', attrs: { type: 'tabbutton', name: 'ch_tab_2', frame: '138,0,54,26', text: 'STR_CHAT_DIALOG__CHAT_TABFRAME_CH_TAB_2' } }
                  ]
                }]
              }]
            }
          }
        }
      };
      const ui = new CryUiRenderer({ wasmClient: fakeUiWasm, rootEl });
      await ui.renderServerSelectScreen([{ id: 1, name: 'Brasil', online: true, charCount: 1 }]);
      assert.equal(byId.get('cry-ui-serverList_origin'), undefined, 'Overlapping serverList_origin must be skipped');
      assert.equal(byId.get('cry-ui-security_button'), undefined, 'security_button must be skipped');
      assert.equal(byId.get('cry-ui-raw_key_lbl').children.length, 0, 'Unresolved STR_* label text must be stripped');

      byId.clear();
      await ui.renderCharSelectScreen([{ objectId: 101, name: 'TestHero', race: 0, gender: 1, classId: 1, level: 1, mapId: 110030000, deletionTime: 0 }]);
      assert.equal(byId.get('cry-ui-char_reason'), undefined, 'Empty char_reason banner must be skipped');
      assert.equal(byId.get('cry-ui-select_restore').style.display, 'none', 'select_restore must be hidden when selected char is active');
      assert.notEqual(byId.get('cry-ui-select_delete').style.display, 'none', 'select_delete must stay visible for active char');

      byId.clear();
      await ui.renderInWorldHud({ worldId: 110030000, x: 1343, y: 1510, z: 571 }, null);
      assert.equal(byId.get('cry-ui-ch_tab_2'), undefined, 'Secondary noisy chat tabs ch_tab_2..6 must be hidden');
      assert.equal(byId.get('cry-ui-ch_tab_0').textContent, 'Todos');
      assert.equal(byId.get('cry-ui-ch_tab_1').textContent, 'Combate');
    } finally {
      if (origDoc3 === undefined) delete globalThis.document; else globalThis.document = origDoc3;
      if (origWin3 === undefined) delete globalThis.window; else globalThis.window = origWin3;
    }
  });

  await t.test('Test I: Multi-layer L10N patch merging, case-insensitive string lookup, brush eventMask gating & WASM eviction', async () => {
    // 1. Helmet slot filtering + case-insensitive lookup
    const wasmUnit = new CryEngineWasmClient();
    await wasmUnit.init();
    wasmUnit.mountPak(
      'test_str.pak',
      Buffer.from(''), // ignored if loose
    );
    const sampleXml = Buffer.from('<strings><string><name>STR_LC1a_LGuard_GUIDE_01</name><body>Guardião Guia</body></string></strings>', 'utf8');
    wasmUnit._withCStr('strings/test_case.xml', (vp) => {
      const dp = wasmUnit.module._malloc(sampleXml.length);
      wasmUnit.module.HEAPU8.set(sampleXml, dp);
      wasmUnit.module._aion_pak_register_loose_file(vp, dp, sampleXml.length);
      wasmUnit.module._free(dp);
    });
    await wasmUnit.loadStringsFromPakAsync('strings/test_case.xml');
    assert.equal(wasmUnit.lookupString('str_lc1a_lguard_guide_01'), 'Guardião Guia', 'XmlLookupString must match keys case-insensitively');

    const wasmMeshMock = Object.create(CryEngineWasmClient.prototype);
    wasmMeshMock.initialized = true;
    wasmMeshMock._catalogsPromise = Promise.resolve();
    wasmMeshMock._entityMeshCache = new Map();
    wasmMeshMock.listEntries = () => [];
    wasmMeshMock.lookupItemById = (id) => {
      if (id === 110601375) return { id, mesh: 'PL_R105_Body', meshChange: '0', equipmentSlots: 'torso' };
      if (id === 125003444) return { id, mesh: 'PL_C002_Helmet', meshChange: '0', equipmentSlots: 'head' };
      return null;
    };
    const seenPcPaths = [];
    wasmMeshMock.locateAndMountMissingPaks = async () => ({ mounted: 0 });
    wasmMeshMock.loadCgfFromPakAsync = async (p) => {
      seenPcPaths.push(p);
      return { name: p, vertexCount: 3, indexCount: 3, vertices: new Float32Array(24), indices: new Uint32Array([0, 1, 2]), material: {} };
    };
    wasmMeshMock.loadMaterialBundleForMesh = async () => ({ diffuse: null });
    await wasmMeshMock.resolveEntityMeshAsync({
      isNpc: false,
      race: 0,
      gender: 1,
      visibleItems: [
        { slot: 8, itemId: 110601375, color: 0 },
        { slot: 2, itemId: 125003444, color: 0 }
      ]
    });
    assert.ok(seenPcPaths.includes('objects/pc/lf/mesh/lfpl_r105_body.cgf'), 'Equipped torso must load');
    assert.equal(seenPcPaths.some((p) => p.includes('helmet')), false, 'Bone-local helmet slot must be excluded so it does not appear at feet');

    if (!fs.existsSync(AION_CLIENT_DIR)) return;

    // 2. Real client PAK verification: multi-layer L10N merge, brush.lst eventThemeMask & stream eviction
    const vfs = new ClientVfsService();
    const cfg = vfs.readClientConfiguration(AION_CLIENT_DIR);
    const hasBra = Array.isArray(cfg.l10nLanguages) && cfg.l10nLanguages.includes('BRA');
    const testLang = hasBra ? 'BRA' : (cfg.activeLanguage || 'ENG');
    const langLow = testLang.toLowerCase();
    const { items } = vfs.discoverPaks(AION_CLIENT_DIR, true, testLang);
    const wasmReal = new CryEngineWasmClient();
    await wasmReal.init();

    const mountCdStream = (pakObj) => {
      const fd = fs.openSync(pakObj.absPath, 'r');
      const tailLen = Math.min(65536, pakObj.sizeBytes);
      const tail = Buffer.alloc(tailLen);
      fs.readSync(fd, tail, 0, tailLen, pakObj.sizeBytes - tailLen);
      const tp = wasmReal.module._malloc(tailLen);
      wasmReal.module.HEAPU8.set(tail, tp);
      const cdOff = wasmReal.module._aion_pak_probe_eocd(tp, tailLen, pakObj.sizeBytes);
      const cdSize = wasmReal.module._aion_pak_get_probe_cd_size();
      const isAion = wasmReal.module._aion_pak_get_probe_magic();
      wasmReal.module._free(tp);
      const cdBuf = Buffer.alloc(cdSize);
      fs.readSync(fd, cdBuf, 0, cdSize, cdOff);
      fs.closeSync(fd);
      const cp = wasmReal.module._malloc(cdSize);
      wasmReal.module.HEAPU8.set(cdBuf, cp);
      wasmReal._withCStr(pakObj.key, (np) => wasmReal._withCStr(pakObj.bindRoot || '', (rp) =>
        wasmReal.module._aion_pak_mount_cd_with_root(np, rp, pakObj.priority || 10, cp, cdSize, isAion)
      ));
      wasmReal.module._free(cp);
      wasmReal.streamSources.set(pakObj.key, {
        kind: 'file',
        totalBytes: pakObj.sizeBytes,
        file: {
          size: pakObj.sizeBytes,
          slice: (a, b) => ({
            arrayBuffer: async () => {
              const f = fs.openSync(pakObj.absPath, 'r');
              const len = Math.max(0, b - a);
              const buf = Buffer.alloc(len);
              fs.readSync(f, buf, 0, len, a);
              fs.closeSync(f);
              return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
            }
          })
        }
      });
    };

    for (const k of ['data/strings/strings.pak', `l10n/${langLow}/data/data.pak`, `l10n/${langLow}/data/z_patch001.pak`, 'levels/lc1a/level.pak']) {
      const pakObj = items.find((p) => p.key === k);
      if (pakObj) mountCdStream(pakObj);
    }

    const npcStrRes = await wasmReal.loadStringsFromPakAsync('strings/client_strings_npc.xml');
    await wasmReal.loadStringsFromPakAsync('strings/client_strings_monster.xml');
    assert.ok(npcStrRes.count > 10000, `Multi-layer client_strings_npc.xml merge must index > 10,000 strings (got ${npcStrRes.count})`);
    const str392030 = wasmReal.lookupStringById(392030);
    assert.ok(
      hasBra ? /^(Guardião Asmodiano|ASMODIAN Guardian|Asmodian Guardian)$/i.test(str392030) : /^Asmodian Guardian$/i.test(str392030),
      `z_patch001.pak / L10N data.pak must resolve 392030 cleanly (got "${str392030}")`
    );

    // Eviction on stream-backed PAK entries
    const okCover = await wasmReal.ensureEntryAvailable('levels/lc1a/terrain/cover_low_000.dds');
    assert.equal(okCover, true);
    assert.equal(wasmReal.isEntryCached('levels/lc1a/terrain/cover_low_000.dds'), true);
    const tex = await wasmReal.loadDdsFromPakAsync('levels/lc1a/terrain/cover_low_000.dds');
    assert.ok(tex && tex.width > 0);
    assert.equal(wasmReal.isEntryCached('levels/lc1a/terrain/cover_low_000.dds'), false, 'loadDdsFromPakAsync must evict decoded cached bytes from WASM memory');

    // brush.lst eventMask gating on LC1a (preserving isCollisionOnly strictly for collision proxies)
    const brush = await wasmReal.loadBrushScene('levels/lc1a/brush.lst', 1.0);
    assert.ok(brush && brush.instances.length > 0);
    const summerGateIdx = brush.geoms.findIndex((g) => /world_fobj_summervacation_gate\.cgf$/i.test(g));
    const wreathIdx = brush.geoms.findIndex((g) => /halloween_wreath_01a\.cgf$/i.test(g));
    const entranceIdx = brush.geoms.findIndex((g) => /bu_l_re_entrance_01b\.cgf$/i.test(g));
    assert.ok(summerGateIdx >= 0 && wreathIdx >= 0 && entranceIdx >= 0);
    const summerInst = brush.instances.find((x) => x.geomIndex === summerGateIdx);
    const wreathInst = brush.instances.find((x) => x.geomIndex === wreathIdx);
    const entranceInst = brush.instances.find((x) => x.geomIndex === entranceIdx);
    assert.notEqual(summerInst.eventMask, 0, 'Seasonal summer gate must carry non-zero eventMask');
    assert.notEqual(wreathInst.eventMask, 0, 'Seasonal Halloween wreath must carry non-zero eventMask');
    assert.equal(entranceInst.eventMask, 0, 'Permanent Sanctum entrance architecture must have eventMask === 0');
    assert.equal(entranceInst.isCollisionOnly, false, 'Permanent Sanctum entrance architecture must remain active');
  });
});
