// tests/vfs_and_l10n.test.js
// Phase 4: Dynamic Client VFS Discovery, Config/CFG Decoding, bindRoot/Priority Mounting,
// Loose-File & Range-206 Serving, Full Inflate Verification, and L10N String Lookup Tests.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import clientVfsService, { decodeSystemCfgBuffer, computePakMountMeta } from '../../Código Fonte - Aion Web Port/backend/ClientVfsService.js';
import { CryEngineWasmClient } from '../../Código Fonte - Aion Web Port/frontend/js/wasm/CryEngineWasmClient.js';
import server from '../../Código Fonte - Aion Web Port/backend/server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const AION_CLIENT_DIR = process.env.AION_CLIENT_PATH || 'D:\\GameForge\\aionclassic';

test('Phase 4 VFS, Config & L10N Pipeline', async (t) => {
  await t.test('1. decodeSystemCfgBuffer decodes bitwise-NOT obfuscated CryEngine CVars cleanly', () => {
    const plainLine = Buffer.from('g_cam_fov = 60\n-- comment\n', 'latin1');
    const hidden = Buffer.from('e_beach = "1"', 'latin1');
    for (let i = 0; i < hidden.length; i++) hidden[i] ^= 0xff;
    const decoded = decodeSystemCfgBuffer(Buffer.concat([plainLine, hidden, Buffer.from('\n')]));
    assert.equal(decoded.g_cam_fov, '60');
    assert.equal(decoded.e_beach, '1');
  });

  await t.test('2. computePakMountMeta assigns CryPak bindRoot and override priority cleanly', () => {
    const baseStrings = computePakMountMeta('Data/Strings/Strings.pak', 'BRA');
    assert.deepEqual(baseStrings, { key: 'data/strings/strings.pak', bindRoot: 'strings/', priority: 10 });

    const baseUi = computePakMountMeta('Data/ui/ui.pak', 'BRA');
    assert.deepEqual(baseUi, { key: 'data/ui/ui.pak', bindRoot: 'ui/', priority: 10 });

    const l10nData = computePakMountMeta('L10N/BRA/data/data.pak', 'BRA');
    assert.deepEqual(l10nData, { key: 'l10n/bra/data/data.pak', bindRoot: '', priority: 60 });

    const l10nPatch = computePakMountMeta('L10N/BRA/data/z_Patch001.pak', 'BRA');
    assert.deepEqual(l10nPatch, { key: 'l10n/bra/data/z_patch001.pak', bindRoot: '', priority: 80 });

    const l10nTex = computePakMountMeta('L10N/BRA/Textures/Textures.pak', 'BRA');
    assert.deepEqual(l10nTex, { key: 'l10n/bra/textures/textures.pak', bindRoot: 'textures/', priority: 65 });

    const inactiveLang = computePakMountMeta('L10N/DEU/data/z_Patch001.pak', 'BRA');
    assert.equal(inactiveLang.priority, 5);
  });

  await t.test('3. ClientVfsService blocks traversal and binaries while parsing real client config', () => {
    assert.equal(clientVfsService.isAllowedPakRel('../secret.pak'), false);
    assert.equal(clientVfsService.isAllowedPakRel('bin64/cef.pak'), false);
    assert.equal(clientVfsService.isAllowedLooseRel('bin64/aion.bin'), false);
    assert.equal(clientVfsService.isAllowedLooseRel('bin64/version.dll'), false);
    assert.equal(clientVfsService.isAllowedLooseRel('levels/login/.aion_cache/mission_mission0.xml'), true);

    if (!fs.existsSync(AION_CLIENT_DIR)) return;

    const cfg = clientVfsService.readClientConfiguration(AION_CLIENT_DIR);
    assert.equal(cfg.available, true);
    assert.ok(cfg.l10nLanguages.length > 0 && (cfg.l10nLanguages.includes('BRA') || cfg.l10nLanguages.includes('ENG')),
      `Expected BRA or ENG L10N pack in client, got ${JSON.stringify(cfg.l10nLanguages)}`);
    assert.ok(Object.keys(cfg.systemCfg).length > 5, 'Expected decoded system.cfg CVars');
    assert.ok(cfg.serverAddr && cfg.serverAddr.port > 0, 'Expected parsed bin64/config.ini serverAddr');
  });

  await t.test('4. HTTP /api/vfs/* endpoints serve client config, index and safe loose Range files', async () => {
    if (!fs.existsSync(AION_CLIENT_DIR)) return;

    const prevPath = process.env.AION_CLIENT_PATH;
    process.env.AION_CLIENT_PATH = AION_CLIENT_DIR;
    const reqHandler = server.listeners('request')[0];
    const testServer = http.createServer(reqHandler);
    await new Promise((resolve) => testServer.listen(0, '127.0.0.1', resolve));
    const port = testServer.address().port;
    try {
      const cfgRes = await fetch(`http://127.0.0.1:${port}/api/vfs/config`);
      assert.equal(cfgRes.status, 200);
      const cfgJson = await cfgRes.json();
      assert.equal(cfgJson.ok, true);
      assert.equal(cfgJson.available, true);

      const idxRes = await fetch(`http://127.0.0.1:${port}/api/vfs/index?prefix=Levels/login`);
      assert.equal(idxRes.status, 200);
      const idxJson = await idxRes.json();
      assert.equal(idxJson.ok, true);
      assert.ok(idxJson.pakCount > 100);

      const sysRangeRes = await fetch(`http://127.0.0.1:${port}/api/vfs/file?path=system.cfg`, {
        headers: { Range: 'bytes=0-31' }
      });
      assert.equal(sysRangeRes.status, 206);
      assert.equal((await sysRangeRes.arrayBuffer()).byteLength, 32);

      const blockedDllRes = await fetch(`http://127.0.0.1:${port}/api/vfs/file?path=bin64/version.dll`);
      assert.equal(blockedDllRes.status, 404);
      const blockedTravRes = await fetch(`http://127.0.0.1:${port}/api/vfs/file?path=../../Windows/System32/drivers/etc/hosts`);
      assert.equal(blockedTravRes.status, 404);
    } finally {
      await new Promise((resolve) => testServer.close(resolve));
      if (prevPath === undefined) delete process.env.AION_CLIENT_PATH;
      else process.env.AION_CLIENT_PATH = prevPath;
    }
  });

  await t.test('5. Live WASM VFS priority mount + chunked inflate + genuine L10N Portuguese Login strings', async () => {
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
      const sceneData = await client.discoverAndMountClientPaks(() => {}, { language: 'bra' });
      const isBra = sceneData.activeLanguage === 'bra';

      assert.ok(sceneData.activeLanguage === 'bra' || sceneData.activeLanguage === 'eng',
        `Expected activeLanguage bra or eng, got ${sceneData.activeLanguage}`);
      assert.ok(sceneData.mountedCount >= 8, `Expected >=8 boot PAKs mounted, got ${sceneData.mountedCount}`);
      assert.ok(sceneData.bytesFetchedOverNetwork < 12_000_000, `Expected <12MB boot fetch, got ${sceneData.bytesFetchedOverNetwork}`);
      assert.ok(sceneData.xmlUiSummary.stringCount >= 10000, `Expected >=10000 L10N strings loaded, got ${sceneData.xmlUiSummary.stringCount}`);
      assert.ok(sceneData.uiScreens?.login?.nodeCount > 5, 'Expected decoded UI_Login.xml tree');

      // Full multi-megabyte client_strings_ui.xml decompression check (EU ENG is ~1.5MB binary/UTF16, BRA is >3MB)
      const uiStrBuf = await client.readEntryBytesAsync('strings/client_strings_ui.xml');
      const minUiBytes = isBra ? 3_000_000 : 1_000_000;
      assert.ok(uiStrBuf && uiStrBuf.byteLength > minUiBytes, `Expected full >${minUiBytes}B client_strings_ui.xml, got ${uiStrBuf?.byteLength}`);

      // Authentic localized strings resolved from L10N priority override
      assert.equal(client.lookupString('STR_LOBBY_LOGIN__TITLE'), isBra ? 'Conectar' : 'Login');
      assert.equal(client.lookupString('STR_LOBBY_LOGIN__ACCOUNT'), isBra ? 'Conta' : 'Account');
      assert.equal(client.lookupString('STR_LOBBY_LOGIN__PASSWORD'), isBra ? 'Senha' : 'Password');
      assert.equal(client.lookupString('STR_LOBBY_LOGIN__OK'), 'OK');
      assert.equal(client.lookupString('STR_LOBBY_LOGIN__QUIT'), isBra ? 'Sair' : 'Quit');

      // Failed decode must not leak prior rootTag/nodeCount
      const missingXml = await client.decodeXmlFromPakAsync('ui/does_not_exist_phase4.xml');
      assert.equal(missingXml.ok, false);
      assert.equal(missingXml.rootTag, '');
      assert.equal(missingXml.nodeCount, 0);
      assert.equal(missingXml.tree, null);
    } finally {
      globalThis.fetch = origFetch;
      await new Promise((resolve) => testServer.close(resolve));
      if (prevPath === undefined) delete process.env.AION_CLIENT_PATH;
      else process.env.AION_CLIENT_PATH = prevPath;
    }
  });
});
