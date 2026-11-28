// tests/multi_version_profiles.test.js
// Verifies Phase 8 version-agnostic adapter profile registry across Browser, Server & HTTP API.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {
  getEngineProfile,
  listEngineProfiles,
  registerEngineProfile,
  resolveEngineProfile
} from '../../Código Fonte - Aion Web Port/frontend/js/profiles/EngineProfileRegistry.js';
import { CLIENT_VERSIONS, ClientProfileDetector } from '../../Código Fonte - Aion Web Port/backend/ClientProfileDetector.js';
import appServer from '../../Código Fonte - Aion Web Port/backend/server.js';

test('Phase 8 - EngineProfileRegistry resolves built-in & dynamically registered AION adapters', () => {
  const profiles = listEngineProfiles();
  const ids = profiles.map((p) => p.id);
  assert.ok(ids.includes('aion-classic-5.0'));
  assert.ok(ids.includes('aion-classic-legacy'));
  assert.ok(ids.includes('aion-4.8-lostacademy'));
  assert.ok(ids.includes('aion-generic'));

  const classicBase = getEngineProfile('aion-classic-5.0');
  assert.equal(classicBase.isPrimaryCompatibilityBase, true);
  assert.equal(classicBase.assetFormats.cgfVersion, 0x0750);
  assert.equal(classicBase.capabilities.quna.enabled, true);

  const retail48 = resolveEngineProfile({ version: CLIENT_VERSIONS.AION_48_LOST_ACADEMY });
  assert.equal(retail48.id, 'aion-4.8-lostacademy');
  assert.equal(retail48.assetFormats.cgfVersion, 0x0744);
  assert.equal(retail48.capabilities.quna.enabled, false);

  // Register a future custom adapter dynamically without editing core engine logic
  const custom = registerEngineProfile({
    id: 'aion-custom-test-7.0',
    family: 'custom',
    label: 'AION Custom Test Profile',
    protocolDialect: { revision: 215, capabilitiesKey: 'classic' }
  });
  assert.equal(custom.id, 'aion-custom-test-7.0');
  assert.equal(resolveEngineProfile('aion-custom-test-7.0').protocolDialect.revision, 215);
});

test('Phase 8 - ClientProfileDetector identifies Classic, 4.8 and Data-Only Generic AION layouts', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aion-profiles-'));
  try {
    // 1. Classic x64 layout
    const classicDir = path.join(tmpRoot, 'classic');
    fs.mkdirSync(path.join(classicDir, 'bin64'), { recursive: true });
    fs.writeFileSync(path.join(classicDir, 'bin64', 'Aion.bin'), Buffer.from('MZ'));
    const cProf = ClientProfileDetector.detect(classicDir);
    assert.equal(cProf.version, CLIENT_VERSIONS.CLASSIC);
    assert.equal(cProf.engineProfileId, 'aion-classic-5.0');
    assert.ok(cProf.engineProfile);

    // 2. 4.8 Lost Academy layout
    const retailDir = path.join(tmpRoot, 'retail48');
    fs.mkdirSync(path.join(retailDir, 'LostAcademy'), { recursive: true });
    fs.writeFileSync(path.join(retailDir, 'LostAcademy', 'LostAcademy.bin'), Buffer.from('MZ'));
    const rProf = ClientProfileDetector.detect(retailDir);
    assert.equal(rProf.version, CLIENT_VERSIONS.AION_48_LOST_ACADEMY);
    assert.equal(rProf.engineProfileId, 'aion-4.8-lostacademy');

    // 3. Extracted Data-only Web VFS layout (no Win32 executables required)
    const webOnlyDir = path.join(tmpRoot, 'webonly');
    fs.mkdirSync(path.join(webOnlyDir, 'Data'), { recursive: true });
    fs.mkdirSync(path.join(webOnlyDir, 'Levels'), { recursive: true });
    const gProf = ClientProfileDetector.detect(webOnlyDir);
    assert.equal(gProf.version, CLIENT_VERSIONS.GENERIC);
    assert.equal(gProf.engineProfileId, 'aion-generic');
    assert.equal(gProf.dataOnlyRoot, true);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Phase 8 - HTTP API /api/profiles & /api/vfs/config expose profile metadata cleanly', async () => {
  const reqHandler = appServer.listeners('request')[0];
  const server = http.createServer(reqHandler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const profRes = await fetch(`http://127.0.0.1:${port}/api/profiles`);
    assert.equal(profRes.status, 200);
    const profJson = await profRes.json();
    assert.equal(profJson.ok, true);
    assert.ok(Array.isArray(profJson.profiles));
    assert.ok(profJson.profiles.some((p) => p.id === 'aion-classic-5.0'));

    const cfgRes = await fetch(`http://127.0.0.1:${port}/api/vfs/config`);
    assert.equal(cfgRes.status, 200);
    const cfgJson = await cfgRes.json();
    assert.equal(cfgJson.ok, true);
    assert.ok(cfgJson.profileId);
    assert.ok(cfgJson.engineProfile?.uiDialect?.loginXml);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
