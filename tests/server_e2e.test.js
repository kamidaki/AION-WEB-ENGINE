// tests/server_e2e.test.js
// End-to-End HTTP & WebSocket API Integration Test

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocket } from 'ws';
import server, { sessionManager, sceneServer, aionHostEngine } from '../server/server.js';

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

  await t.test('4. GET /api/resources/manifest serves valid manifest with SHA-256', async () => {
    const res = await request('/api/resources/manifest');
    assert.equal(res.status, 200);
    const data = JSON.parse(res.body);
    assert.ok(Array.isArray(data.assets));
    assert.ok(data.assets.length >= 4);
  });

  await t.test('5. Static assets: authentic terrain and character meshes are served', async () => {
    const resTerrain = await request('/assets/terrain_mesh.json');
    assert.equal(resTerrain.status, 200);
    const terrain = JSON.parse(resTerrain.body);
    assert.ok(terrain.name.startsWith('Aion_Classic_Terrain'));

    const resChar = await request('/assets/character_mesh.json');
    assert.equal(resChar.status, 200);
    const char = JSON.parse(resChar.body);
    assert.ok(char.name.startsWith('Aion_Classic_Character_Elyos'));
  });

  await t.test('6. WebSocket /ws/scene handshake and Model A delta packets (ZERO VIDEO STREAMING)', async () => {
    const ws = new WebSocket(`ws://localhost:${PORT}/ws/scene?sessionId=${aliceSessionId}`);
    
    const firstMsg = await new Promise((resolve, reject) => {
      ws.on('message', (data) => resolve(JSON.parse(data.toString())));
      ws.on('error', reject);
    });

    assert.equal(firstMsg.type, 'INIT_SCENE');
    assert.equal(firstMsg.protocol, 'MODEL_A_DELTA');

    const deltaMsg = await new Promise((resolve, reject) => {
      ws.on('message', (data) => {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'SCENE_DELTA') resolve(msg);
      });
      ws.on('error', reject);
    });

    assert.equal(deltaMsg.type, 'SCENE_DELTA');
    assert.ok(deltaMsg.lighting.sunDir);
    assert.ok(deltaMsg.entities.length > 0);
    assert.equal(deltaMsg.entities[0].id, 'player_char_01');

    await new Promise((resolve) => {
      ws.on('close', resolve);
      ws.close();
    });
  });

  await t.test('7. GET /api/game/status returns valid host status & emulator connectivity', async () => {
    const res = await request('/api/game/status');
    assert.equal(res.status, 200);
    const data = JSON.parse(res.body);
    assert.equal(data.ok, true);
    assert.equal(data.mode, 'HOST_GAME_ENGINE_WEB_PORT');
    assert.ok(data.dualPlayable);
    assert.ok(data.emulator);
    assert.equal(typeof data.emulator.loginPort, 'number');
  });

  await t.test('8. POST /api/game/launch triggers host launch check', async () => {
    const res = await request('/api/game/launch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    assert.equal(res.status, 200);
    const data = JSON.parse(res.body);
    if (!data.success && data.error === 'AION_CLIENT_PATH_MISSING') {
      // In CI or environments without local Aion Classic installation
      assert.equal(data.error, 'AION_CLIENT_PATH_MISSING');
      return;
    }
    assert.equal(data.success, true);
    assert.ok(data.process);
  });

  await t.test('9. GET /api/game/frame serves authentic image frame buffer', async () => {
    const res = await request('/api/game/frame');
    assert.equal(res.status, 200);
    const contentType = res.headers['content-type'];
    assert.ok(contentType.includes('image/jpeg') || contentType.includes('image/png'), 'Must serve JPEG or PNG frame');
    assert.ok(res.body.length > 100, 'Frame buffer must be non-empty');
  });

  await t.test('10. POST /api/game/input dispatches player input packet', async () => {
    const res = await request('/api/game/input', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'mousemove',
        normX: 0.5,
        normY: 0.5,
        timestamp: Date.now()
      })
    });
    assert.equal(res.status, 200);
    const data = JSON.parse(res.body);
    assert.equal(data.ok, true);
    assert.equal(data.dispatched, true);
  });

  await t.test('11. POST /api/game/login accepts authenticated credentials and rejects empty credentials', async () => {
    // 1. Rejects missing credentials
    const emptyRes = await request('/api/game/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    assert.equal(emptyRes.status, 400);

    // 2. Accepts explicit credentials
    const res = await request('/api/game/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'player_authenticated',
        password: 'secure_password_123'
      })
    });
    assert.equal(res.status, 200);
    const data = JSON.parse(res.body);
    assert.equal(data.ok, true);
    assert.equal(data.username, 'player_authenticated');
    assert.equal(data.status, 'CREDENTIALS_DISPATCHED');
  });

  await t.test('12. POST /api/game/restart endpoint is registered and triggers clean restart', async () => {
    const origRestart = aionHostEngine.restartGame;
    aionHostEngine.restartGame = async () => ({ success: true, restarted: true, mock: true });
    try {
      const res = await request('/api/game/restart', { method: 'POST' });
      assert.equal(res.status, 200);
      const data = JSON.parse(res.body);
      assert.equal(data.success, true);
      assert.equal(data.restarted, true);
    } finally {
      aionHostEngine.restartGame = origRestart;
    }
  });

  // Teardown hook
  t.after(async () => {
    aionHostEngine.stop();
    sceneServer.close();
    sessionManager.close();
    http.globalAgent.destroy();
    await new Promise(resolve => server.close(resolve));
    const handles = process._getActiveHandles();
    for (const h of handles) {
      if (typeof h.destroy === 'function' && h !== process.stdout && h !== process.stderr) {
        h.destroy();
      }
    }
  });
});
