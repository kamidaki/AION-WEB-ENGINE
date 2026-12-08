// tests/server_e2e.test.js
// End-to-End HTTP & WebSocket API Integration Test

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocket } from '../../Código Fonte - Aion Web Port/node_modules/ws/wrapper.mjs';
import server, { sessionManager, aionTcpProxy } from '../../Código Fonte - Aion Web Port/backend/server.js';

const PORT = 3001; // Use separate port for test server

function request(path, options = {}) {
  return new Promise((resolve, reject) => {
    const headers = { 'Connection': 'close', ...(options.headers || {}) };
    const req = http.request(`http://localhost:${PORT}${path}`, { ...options, headers }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    if (options.body) {
      req.write(options.body);
    }
    req.end();
  });
}

test('Server End-to-End & Protocol Integration Suite', async (t) => {
  // Start server on test port
  await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));

  await t.test('1. HTTP GET / returns index.html with 200 OK', async () => {
    const res = await request('/');
    assert.equal(res.status, 200);
    assert.ok(res.body.includes('<!DOCTYPE html>'));
    assert.ok(res.body.includes('AION'));
  });

  let aliceSessionId = null;

  await t.test('2. POST /api/auth/login acquires session lock', async () => {
    const res = await request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId: 'e2e_player_alice', clientInstanceId: 'browser_tab_1' })
    });
    assert.equal(res.status, 200);
    const data = JSON.parse(res.body);
    assert.equal(data.ok, true);
    assert.ok(data.session.sessionId);
    aliceSessionId = data.session.sessionId;
  });

  await t.test('3. POST /api/auth/login from Tab 2 for same account returns 409 Conflict', async () => {
    const res = await request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId: 'e2e_player_alice', clientInstanceId: 'browser_tab_2' })
    });
    assert.equal(res.status, 409);
    const data = JSON.parse(res.body);
    assert.equal(data.ok, false);
    assert.equal(data.code, 'ERR_SESSION_ALREADY_ACTIVE');
  });

  await t.test('4. Legacy /api/resources/manifest endpoint is permanently removed', async () => {
    const res = await request('/api/resources/manifest');
    assert.ok(res.status === 404 || res.status === 410, `Expected 404/410 on removed /api/resources/manifest, got ${res.status}`);
  });

  await t.test('5. Legacy static mock assets (terrain_mesh.json / character_mesh.json) are removed and /api/byoc/paks uses dynamic discovery', async () => {
    const resTerrain = await request('/assets/terrain_mesh.json');
    assert.equal(resTerrain.status, 404);

    const resChar = await request('/assets/character_mesh.json');
    assert.equal(resChar.status, 404);

    const resPaks = await request('/api/byoc/paks');
    assert.equal(resPaks.status, 200);
    const paksJson = JSON.parse(resPaks.body);
    assert.equal(paksJson.ok, true);
    assert.equal(typeof paksJson.pakCount, 'number');
  });

  await t.test('6. WebSocket /ws/aion binary proxy enforces strict target allowlist', async () => {
    const ws = new WebSocket(`ws://localhost:${PORT}/ws/aion?target=unauthorized_host:9999`);
    const closedCode = await new Promise((resolve) => {
      ws.once('close', (code) => resolve(code));
      ws.once('error', () => {});
    });
    assert.ok(closedCode === 1008 || closedCode === 1006, `Expected policy close on disallowed target, got ${closedCode}`);
  });

  await t.test('7. GET /api/status and /api/health return valid browser-native runtime status', async () => {
    const res = await request('/api/status');
    assert.equal(res.status, 200);
    const data = JSON.parse(res.body);
    assert.equal(data.ok, true);
    assert.equal(data.executionMode, 'BROWSER_WASM_WEBGPU');
    assert.equal(data.engine, 'AION WEB ENGINE');

    const healthRes = await request('/api/health');
    assert.equal(healthRes.status, 200);
    assert.equal(JSON.parse(healthRes.body).ok, true);
  });

  await t.test('8. Legacy streaming endpoints (/api/game/frame, /api/game/launch, /api/game/input) are completely removed', async () => {
    const frameRes = await request('/api/game/frame');
    assert.equal(frameRes.status, 404);
    const launchRes = await request('/api/game/launch', { method: 'POST', body: '{}' });
    assert.equal(launchRes.status, 404);
    const inputRes = await request('/api/game/input', { method: 'POST', body: '{}' });
    assert.equal(inputRes.status, 404);
  });

  // Teardown hook
  t.after(async () => {
    aionTcpProxy?.closeAll?.();
    sessionManager?.close();
    http.globalAgent?.destroy();
    if (server.listening) {
      await new Promise(resolve => server.close(resolve));
    }
  });
});
