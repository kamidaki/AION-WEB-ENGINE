// tests/world_h32_authenticity.test.js
// Verifies Cry3DEngine H32 region elevation alignment, dynamic leveldata parsing,
// Select camera presets, and client XML/Strings catalog resolution (zero hardcoded mocks).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { CryEngineWasmClient } from '../../Código Fonte - Aion Web Port/frontend/js/wasm/CryEngineWasmClient.js';
import server from '../../Código Fonte - Aion Web Port/backend/server.js';

const AION_CLIENT_DIR = process.env.AION_CLIENT_PATH || 'D:\\GameForge\\aionclassic';

test('World H32 Region Elevation, LevelData & Client Catalogs', async () => {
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
    const boot = await client.discoverAndMountClientPaks(() => {}, { language: 'bra' });
    const isBra = boot.activeLanguage === 'bra';

    // 1. Dynamic worldid.xml + strings/client_strings_level.xml zone name
    const poeticCode = await client.resolveWorldLevelName(210010000);
    assert.equal(poeticCode, 'lf1');
    const poeticName = await client.resolveWorldDisplayName(210010000);
    assert.equal(poeticName, 'Poeta');

    // 2. Dynamic class name resolution from client strings / class info XML
    const glad = await client.resolveClassDisplayName(1);
    const chanter = await client.resolveClassDisplayName(11);
    assert.equal(glad, isBra ? 'Gladiador' : 'Gladiator');
    assert.equal(chanter, isBra ? 'Cantor' : 'Chanter');

    // 3. Official Character Select camera & lighting in Levels/login
    const selScene = await client.loadLevelSceneAssets('login', () => {}, {
      cameraName: 'Camera_Select_Light',
      timeEnvName: 'CH_CL_Select_LF'
    });
    assert.equal(selScene.cameraPreset?.name, 'Camera_Select_Light');
    assert.equal(selScene.timeEnv?.name, 'CH_CL_Select_LF');
    assert.ok(selScene.worldProps.length > 0, 'Expected architectural props around Camera_Select_Light');

    // 4. Exact Cry3DEngine H32 region alignment for Poeta (lf1) at Akarios Village spawn
    const levelInfo = await client.parseLevelDataXml('lf1');
    assert.equal(levelInfo?.mapWorldSize, 3072);
    await client.locateAndMountMissingPaks(['levels/lf1/terrain/land_map.h32']);
    const region = await client.buildTerrainRegionFromH32FromPakAsync(
      'levels/lf1/terrain/land_map.h32',
      192,
      levelInfo.mapWorldSize,
      0.03125,
      1185.88,
      1044.92,
      1024.0
    );
    assert.ok(region && region.vertexCount === 192 * 192);
    const sampledY = CryEngineWasmClient.sampleHeightFromTerrainMesh(region, 1185.88, -1044.92);
    assert.ok(Math.abs(sampledY - 137.75) < 1.5, `Expected Poeta spawn elevation ~137.75m, got ${sampledY}`);
  } finally {
    globalThis.fetch = origFetch;
    await new Promise((resolve) => testServer.close(resolve));
    if (prevPath === undefined) delete process.env.AION_CLIENT_PATH;
    else process.env.AION_CLIENT_PATH = prevPath;
  }
});
