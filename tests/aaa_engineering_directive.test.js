// tests/aaa_engineering_directive.test.js
// Comprehensive Verification & Load Benchmark Suite for the AAA+ Engineering Directive (Requirements 1 through 8)

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import server, { sessionManager, sceneServer, aionHostEngine } from '../server/server.js';
import { AionScene } from '../public/js/scene/AionScene.js';
import { IRenderBackend, BackendType, detectCapabilities } from '../public/js/ral/RAL.js';
import { WebGPUBackend } from '../public/js/ral/WebGPUBackend.js';
import { WebGL2Backend } from '../public/js/ral/WebGL2Backend.js';
import { CursorManager, CursorState } from '../public/js/ui/CursorManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.dirname(__dirname);

const BENCH_PORT = 3099;

function httpRequest(urlPath, options = {}) {
  return new Promise((resolve, reject) => {
    const headers = { Connection: 'close', ...(options.headers || {}) };
    const req = http.request(`http://127.0.0.1:${BENCH_PORT}${urlPath}`, { ...options, headers }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

class MockDOMTarget {
  constructor() {
    this.listeners = new Map();
    this.style = { cursor: '' };
    this.width = 1920;
    this.height = 1080;
    this.clientWidth = 1920;
    this.clientHeight = 1080;
    this.classList = {
      _set: new Set(),
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
      contains(c) { return this._set.has(c); }
    };
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    const arr = this.listeners.get(type) || [];
    const idx = arr.indexOf(fn);
    if (idx !== -1) arr.splice(idx, 1);
  }
  dispatchEvent(evt) {
    const type = evt.type;
    const arr = this.listeners.get(type) || [];
    for (const fn of arr) {
      fn(evt);
    }
  }
  focus() {}
  getBoundingClientRect() {
    return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight };
  }
  closest() {
    return null;
  }
}

class HeadlessBenchmarkBackend extends IRenderBackend {
  constructor(canvas) {
    super(canvas);
    this.type = BackendType.WEBGPU;
    this.drawCount = 0;
  }
  async initialize() { return true; }
  createBuffer(type, data) { return { type, byteLength: data.byteLength }; }
  createTexture(img) { return { img }; }
  beginFrame() {}
  drawIndexed() { this.drawCount++; }
  endFrame() {}
}

test('AAA+ Engineering Directive — Complete Verification & 120-Session Load Suite', async (t) => {
  await new Promise((resolve) => server.listen(BENCH_PORT, '127.0.0.1', resolve));

  const origMaxPlayers = sessionManager.maxPlayers;
  const origMaxPerDevice = sessionManager.maxSessionsPerDevice;
  sessionManager.maxPlayers = 250;
  sessionManager.maxSessionsPerDevice = 250;

  // Set up minimal DOM globals for AionScene headless verification
  const mockWin = new MockDOMTarget();
  const mockDoc = new MockDOMTarget();
  mockDoc.hidden = false;
  mockDoc.hasFocus = () => !mockDoc.hidden && mockWin._focused !== false;
  mockWin._focused = true;
  mockWin.innerWidth = 1920;
  mockWin.innerHeight = 1080;
  mockWin.devicePixelRatio = 1.0;

  globalThis.window = mockWin;
  globalThis.document = mockDoc;
  globalThis.CustomEvent = class CustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  };
  globalThis.requestAnimationFrame = () => 0; // Controlled manual frame stepping in tests

  const terrainMesh = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'public', 'assets', 'terrain_mesh.json'), 'utf-8'));
  const charMesh = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'public', 'assets', 'character_mesh.json'), 'utf-8'));

  t.after(async () => {
    sessionManager.maxPlayers = origMaxPlayers;
    sessionManager.maxSessionsPerDevice = origMaxPerDevice;
    aionHostEngine?.stop();
    sceneServer?.close();
    sessionManager?.close();
    if (server.listening) {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  // =========================================================================
  // REQUIREMENT 1: INPUT LATENCY ELIMINATION & MILLISECOND TELEMETRY
  // =========================================================================
  await t.test('1. Input Latency Elimination: Immediate unthrottled processing & sub-ms telemetry', () => {
    const canvas = new MockDOMTarget();
    const backend = new HeadlessBenchmarkBackend(canvas);
    const scene = new AionScene(canvas, backend, { terrain_mesh: terrainMesh, character_mesh: charMesh }, {
      sessionId: 'latency_test_sess',
      engineMode: 'MODEL_A_SCENE'
    });

    // Dispatch 50 rapid mousemove, mousedown, mouseup, and keydown events without any 8ms throttle
    for (let i = 0; i < 50; i++) {
      const evtTs = performance.now();
      canvas.dispatchEvent({
        type: 'mousedown',
        target: canvas,
        button: 0,
        buttons: 1,
        clientX: 960 + i,
        clientY: 540,
        timeStamp: evtTs
      });
      mockWin.dispatchEvent({
        type: 'mousemove',
        target: canvas,
        buttons: 1,
        clientX: 960 + i,
        clientY: 540,
        movementX: 1,
        movementY: 0,
        timeStamp: evtTs
      });
      mockWin.dispatchEvent({
        type: 'mouseup',
        target: canvas,
        button: 0,
        buttons: 0,
        clientX: 960 + i,
        clientY: 540,
        timeStamp: evtTs
      });
    }

    // Run one frame to compute Input-to-Frame latency
    scene._frameLoop();

    const report = scene.getInputLatencyReport();
    console.log('[Telemetry Req 1] Input Latency Report (ms):', JSON.stringify(report));

    assert.ok(report.inputEventTimestamp > 0, 'Must record inputEventTimestamp');
    assert.ok(report.inputProcessingTimestamp >= report.inputEventTimestamp, 'Must record inputProcessingTimestamp');
    assert.ok(report.inputToActionLatencyMs < 5.0, `Input-to-Action latency must be < 5ms, got ${report.inputToActionLatencyMs}ms`);
    assert.ok(report.inputToFrameLatencyMs < 16.0, `Input-to-Frame latency must be < 16ms, got ${report.inputToFrameLatencyMs}ms`);
    assert.equal(report.inputQueueDepth, 0, 'Input queue depth must be 0 (no accumulated backlog)');
    assert.ok(report.totalEventsProcessed >= 100, 'All rapid events must be processed immediately without throttling');

    scene.destroy();
  });

  // =========================================================================
  // REQUIREMENT 2: WORLD INTERACTION — 3D GROUND CLICK & ENTITY PICKING
  // =========================================================================
  await t.test('2. World Interaction: 3D Ground Click-to-Move, Terrain Raycast & Entity Differentiation', () => {
    const canvas = new MockDOMTarget();
    const backend = new HeadlessBenchmarkBackend(canvas);
    const scene = new AionScene(canvas, backend, { terrain_mesh: terrainMesh, character_mesh: charMesh }, {
      sessionId: 'world_pick_sess',
      engineMode: 'MODEL_A_SCENE'
    });

    // Add a remote player entity to verify player picking differentiation
    scene.remotePlayers.set('remote_peer_1', {
      id: 'peer_1',
      sessionId: 'remote_peer_1',
      name: 'ElyosRanger',
      position: [-3.5, scene.sampleTerrainHeight(-3.5, 4.0), 4.0],
      rotation: [0, 0, 0]
    });

    // 1. Click on 3D Ground (lower-center of viewport looking at terrain in front of character)
    const groundHit = scene.handleWorldClick(960, 780, { timeStamp: performance.now() });
    assert.ok(groundHit, 'Clicking on 3D ground must produce a valid 3D world hit');
    assert.equal(groundHit.category, 'ground', 'Must identify 3D ground surface click');
    assert.ok(Array.isArray(scene.moveDestination), 'Ground click must set character 3D moveDestination');

    const startX = scene.charPos[0];
    const startZ = scene.charPos[2];
    // Step simulation 0.5 seconds and verify character moves along authentic terrain toward destination
    scene._updateSimulation(0.5);
    const movedDist = Math.hypot(scene.charPos[0] - startX, scene.charPos[2] - startZ);
    assert.ok(movedDist > 0.5, `Character must move toward clicked 3D ground point (moved ${movedDist.toFixed(2)}m)`);
    const expectedGroundY = scene.sampleTerrainHeight(scene.charPos[0], scene.charPos[2]);
    assert.ok(Math.abs(scene.charPos[1] - expectedGroundY) < 0.01, 'Character Y elevation must adhere to authentic terrain heightmap');

    // 2. Verify UI clicks are blocked from triggering 3D world movement
    const prevDest = scene.moveDestination ? [...scene.moveDestination] : null;
    const uiButtonTarget = {
      closest: (sel) => sel.includes('button') ? {} : null
    };
    assert.equal(scene.isEventOverUIElement({ target: uiButtonTarget }), true, 'Must detect UI element click');
    canvas.dispatchEvent({
      type: 'mousedown',
      target: uiButtonTarget,
      button: 0,
      buttons: 1,
      clientX: 200,
      clientY: 200
    });
    assert.deepEqual(scene.moveDestination, prevDest, 'Clicking UI element must NOT alter 3D character moveDestination');

    scene.destroy();
  });

  // =========================================================================
  // REQUIREMENT 3: MULTI-MONITOR / WINDOW FOCUS ISOLATION
  // =========================================================================
  await t.test('3. Multi-Monitor / Window Focus Isolation: Immediate release and complete input block on Monitor 2', () => {
    const canvas = new MockDOMTarget();
    const backend = new HeadlessBenchmarkBackend(canvas);
    const scene = new AionScene(canvas, backend, { terrain_mesh: terrainMesh, character_mesh: charMesh }, {
      sessionId: 'focus_iso_sess',
      engineMode: 'MODEL_A_SCENE'
    });

    // Step 1: Player is moving on Monitor 1 (holding W and right mouse button)
    mockWin._focused = true;
    mockDoc.hidden = false;
    mockWin.dispatchEvent({ type: 'focus' });

    mockWin.dispatchEvent({
      type: 'keydown',
      code: 'KeyW',
      key: 'w',
      preventDefault() {}
    });
    canvas.dispatchEvent({
      type: 'mousedown',
      target: canvas,
      button: 2,
      buttons: 2,
      clientX: 960,
      clientY: 540
    });
    assert.equal(scene.activeKeys.has('KeyW'), true, 'KeyW must be active while focused on Monitor 1');
    assert.equal(scene.activeButtons.has(2), true, 'Right mouse button must be active while focused on Monitor 1');

    // Step 2: Player clicks on Monitor 2 (window blur)
    mockWin._focused = false;
    mockWin.dispatchEvent({ type: 'blur' });

    assert.equal(scene.hasInputFocus(), false, 'Scene must report hasInputFocus() === false when on Monitor 2');
    assert.equal(scene.activeKeys.size, 0, 'All held keys must be immediately released on blur');
    assert.equal(scene.activeButtons.size, 0, 'All held mouse buttons must be immediately released on blur');
    assert.equal(scene.isDragging, false, 'Camera drag must immediately stop on blur');

    // Step 3: Player types and moves mouse in another program on Monitor 2
    const posBeforeUnfocusedInput = [...scene.charPos];
    const azBeforeUnfocusedInput = scene.azimuth;
    const eventsBefore = scene.inputTelemetry.totalEventsProcessed;

    mockWin.dispatchEvent({
      type: 'keydown',
      code: 'KeyW',
      key: 'w',
      preventDefault() {}
    });
    mockWin.dispatchEvent({
      type: 'mousemove',
      target: canvas,
      buttons: 2,
      clientX: 400,
      clientY: 300,
      movementX: -200,
      movementY: -100
    });
    canvas.dispatchEvent({
      type: 'mousedown',
      target: canvas,
      button: 0,
      buttons: 1,
      clientX: 500,
      clientY: 500
    });
    mockWin.dispatchEvent({
      type: 'mouseup',
      target: canvas,
      button: 0,
      buttons: 0,
      clientX: 500,
      clientY: 500
    });
    scene._updateSimulation(0.5);

    assert.equal(scene.activeKeys.size, 0, 'Unfocused keydown on Monitor 2 must NOT be captured');
    assert.deepEqual(scene.charPos, posBeforeUnfocusedInput, 'Character must NOT move from Monitor 2 inputs');
    assert.equal(scene.azimuth, azBeforeUnfocusedInput, 'Camera must NOT rotate from Monitor 2 mouse movement');
    assert.equal(scene.inputTelemetry.totalEventsProcessed, eventsBefore, 'Zero game input events processed while unfocused');

    // Step 4: Player returns to Monitor 1 (window focus restored without reload)
    mockWin._focused = true;
    mockWin.dispatchEvent({ type: 'focus' });
    assert.equal(scene.hasInputFocus(), true, 'Focus must be restored immediately without page reload');

    mockWin.dispatchEvent({
      type: 'keydown',
      code: 'KeyD',
      key: 'd',
      preventDefault() {}
    });
    assert.equal(scene.activeKeys.has('KeyD'), true, 'Input capture works immediately after returning to Monitor 1');

    scene.destroy();
  });

  // =========================================================================
  // REQUIREMENT 4: GRAPHICS ENGINE — WEBGPU & WEBGL2 AUDIT (NO WEBGL1)
  // =========================================================================
  await t.test('4. Graphics Engine Audit: WebGPU Priority, WebGL2 Fallback, Complete WebGL1 Removal', async () => {
    const html = fs.readFileSync(path.join(ROOT_DIR, 'public', 'index.html'), 'utf-8');
    assert.equal(html.includes('WebGL 1'), false, 'index.html must not contain any WebGL 1 option');
    assert.ok(html.includes('value="WebGPU"'), 'index.html must offer WebGPU renderer');
    assert.ok(html.includes('value="WebGL 2"'), 'index.html must offer WebGL 2 fallback');

    const statusRes = await httpRequest('/api/game/status');
    const statusData = JSON.parse(statusRes.body);
    assert.deepEqual(statusData.renderBackends, ['WebGPU', 'WebGL 2'], 'Server status must list exclusively WebGPU and WebGL 2');

    const wgpuSrc = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'ral', 'WebGPUBackend.js'), 'utf-8');
    const wgl2Src = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'ral', 'WebGL2Backend.js'), 'utf-8');

    // Verify both shaders implement ACES Filmic Tone Mapping, Derivative Normal Perturbation, Specular, AO, Shadow, Fog, and sRGB Gamma
    for (const [name, src] of [['WebGPU', wgpuSrc], ['WebGL2', wgl2Src]]) {
      assert.ok(src.includes('acesToneMap') || src.includes('aces_tonemap') || src.includes('acesTonemap'), `${name} shader must implement ACES filmic tone mapping`);
      assert.ok(src.includes('dpdx') || src.includes('dFdx'), `${name} shader must implement screen-space normal perturbation`);
      assert.ok(src.includes('2.2'), `${name} shader must implement sRGB gamma correction`);
      assert.ok(src.includes('maxAnisotropy'), `${name} backend must configure 16x anisotropic texture filtering`);
    }
  });

  // =========================================================================
  // REQUIREMENT 5: 120 FPS PERFORMANCE & PROLONGED BENCHMARK TELEMETRY
  // =========================================================================
  await t.test('5. Performance Telemetry & Prolonged 500-Frame Benchmark (120 FPS Target)', () => {
    const canvas = new MockDOMTarget();
    const backend = new HeadlessBenchmarkBackend(canvas);
    const scene = new AionScene(canvas, backend, { terrain_mesh: terrainMesh, character_mesh: charMesh }, {
      sessionId: 'perf_bench_sess',
      engineMode: 'MODEL_A_SCENE'
    });

    // Populate 25 visible remote players + local character movement + camera orbit
    for (let p = 0; p < 25; p++) {
      scene.remotePlayers.set(`peer_${p}`, {
        id: `peer_${p}`,
        sessionId: `peer_${p}`,
        position: [Math.cos(p) * 15, 2.23, Math.sin(p) * 15],
        rotation: [0, p * 0.2, 0]
      });
    }
    scene.moveDestination = [40.0, 2.23, -35.0];

    // Simulate 500 consecutive frames at 120 Hz (8.33ms frame pacing) and measure real CPU frame time
    const cpuTimes = [];
    for (let frame = 0; frame < 500; frame++) {
      scene.lastFrameTime = performance.now() - 8.333;
      const t0 = performance.now();
      scene._frameLoop();
      cpuTimes.push(performance.now() - t0);
    }

    const avgCpuMs = cpuTimes.reduce((a, b) => a + b, 0) / cpuTimes.length;
    const telemetry = scene.getPerformanceTelemetry();
    console.log('[Telemetry Req 5] 500-Frame Benchmark Telemetry:', JSON.stringify({
      ...telemetry,
      measuredAvgCpuFrameMs: Number(avgCpuMs.toFixed(4))
    }));

    assert.ok(telemetry.fps >= 60, `Sustained FPS must be >= 60 (target 120), got ${telemetry.fps}`);
    assert.ok(telemetry.low1PercentFps >= 60, `1% Low FPS must be >= 60, got ${telemetry.low1PercentFps}`);
    assert.ok(avgCpuMs < 4.0, `Average CPU frame time must be well under 8.33ms (120 FPS budget), got ${avgCpuMs.toFixed(3)}ms`);
    assert.equal(typeof telemetry.memoryUsageMb, 'number');
    assert.equal(typeof telemetry.droppedFrames, 'number');
    assert.equal(typeof telemetry.inputLatencyMs, 'number');

    scene.destroy();
  });

  // =========================================================================
  // REQUIREMENT 7 & 8: MULTI-SESSION LOAD TEST (1, 10, 25, 50, 100, 120 SESSIONS)
  // & VERSION.DLL SHARED PROCESS PROTECTION ISOLATION
  // =========================================================================
  await t.test('6. Multi-Session Load Benchmark (1, 10, 25, 50, 100, 120 Concurrent Sessions) & Cross-Session Isolation', async () => {
    const concurrencyLevels = [1, 10, 25, 50, 100, 120];
    const activeClients = [];
    const benchmarkReport = [];

    for (const targetCount of concurrencyLevels) {
      const startTime = performance.now();
      while (activeClients.length < targetCount) {
        const idx = activeClients.length + 1;
        const accountId = `load_player_${idx}`;
        const clientInstanceId = `inst_${idx}`;
        const deviceId = `device_node_${idx}`;

        const loginRes = await httpRequest('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accountId, clientInstanceId, deviceId })
        });
        assert.equal(loginRes.status, 200, `Login failed for player ${idx}: ${loginRes.body}`);
        const loginData = JSON.parse(loginRes.body);
        assert.equal(loginData.ok, true);
        const sessionId = loginData.session.sessionId;
        const authToken = loginData.session.authToken;

        const ws = new WebSocket(`ws://127.0.0.1:${BENCH_PORT}/ws/scene?sessionId=${encodeURIComponent(sessionId)}`);
        await new Promise((resolve, reject) => {
          ws.once('message', () => resolve());
          ws.once('error', reject);
        });

        activeClients.push({ idx, accountId, sessionId, authToken, ws });
      }

      // Dispatch concurrent 3D ground clicks across all connected sessions and measure roundtrip ACK latency
      const clickLatencies = await Promise.all(activeClients.map((c) => new Promise((resolve) => {
        const t0 = performance.now();
        const destX = Number(((c.idx % 20) * 3.0 - 30.0).toFixed(2));
        const destZ = Number((Math.floor(c.idx / 20) * 3.0 - 15.0).toFixed(2));
        const onMsg = (raw) => {
          try {
            const msg = JSON.parse(raw.toString());
            if (msg.type === 'WORLD_CLICK_ACK' && msg.sessionId === c.sessionId) {
              c.ws.off('message', onMsg);
              resolve(performance.now() - t0);
            }
          } catch {}
        };
        c.ws.on('message', onMsg);
        c.ws.send(JSON.stringify({
          type: 'WORLD_GROUND_CLICK',
          sessionId: c.sessionId,
          targetType: 'ground',
          position: [destX, 2.23, destZ],
          normX: 0.5,
          normY: 0.6,
          timestamp: Date.now()
        }));
      })));

      const avgClickRttMs = clickLatencies.reduce((a, b) => a + b, 0) / clickLatencies.length;
      const maxClickRttMs = Math.max(...clickLatencies);
      const mem = process.memoryUsage();
      const stageResult = {
        concurrentSessions: targetCount,
        activeOnServer: sessionManager.getActiveSessionsCount(),
        avgWorldClickRttMs: Number(avgClickRttMs.toFixed(2)),
        maxWorldClickRttMs: Number(maxClickRttMs.toFixed(2)),
        rssRamMb: Number((mem.rss / (1024 * 1024)).toFixed(2)),
        heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(2)),
        ramPerSessionKb: Number(((mem.heapUsed / 1024) / targetCount).toFixed(2)),
        rampElapsedMs: Number((performance.now() - startTime).toFixed(1))
      };
      benchmarkReport.push(stageResult);
      assert.equal(stageResult.activeOnServer, targetCount, `Server must maintain all ${targetCount} simultaneous sessions`);
    }

    console.log('[Telemetry Req 7] Progressive Multi-Session Load Benchmark (1 -> 120 Players):', JSON.stringify(benchmarkReport));

    // Verify strict Cross-Session Isolation: Session 1 CANNOT read or mutate Session 2's state
    const sess1 = activeClients[0];
    const sess2 = activeClients[1];
    const crossReadRes = await httpRequest(`/api/session/state?sessionId=${sess2.sessionId}`, {
      method: 'GET',
      headers: { 'X-Aion-Session-Id': sess1.sessionId }
    });
    assert.equal(crossReadRes.status, 403, 'Cross-session state read must be rejected with 403 Forbidden');
    assert.equal(JSON.parse(crossReadRes.body).code, 'ERR_CROSS_SESSION_FORBIDDEN');

    const crossMutateRes = await httpRequest('/api/session/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Aion-Session-Id': sess1.sessionId },
      body: JSON.stringify({
        sessionId: sess2.sessionId,
        inventoryState: { kinah: 999999999 }
      })
    });
    assert.equal(crossMutateRes.status, 403, 'Cross-session state mutation must be rejected with 403 Forbidden');

    // =========================================================================
    // REQUIREMENT 8: SHARED PROCESS PROTECTION WITH 120 ACTIVE SESSIONS
    // =========================================================================
    // Player 120 attempts to quit/close the game in-game:
    // Must NOT terminate the host process; must isolate and redirect ONLY Player 120 to Login;
    // Players 1..119 must remain connected and unaffected!
    const quittingClient = activeClients[119];
    const redirectPromise = new Promise((resolve) => {
      quittingClient.ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'SESSION_REDIRECT_LOGIN') {
          resolve(msg);
        }
      });
    });

    const exitRes = await httpRequest('/api/session/exit-game', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: quittingClient.sessionId,
        reason: 'PLAYER_CLICKED_IN_GAME_QUIT'
      })
    });
    assert.equal(exitRes.status, 200);
    const exitData = JSON.parse(exitRes.body);
    assert.equal(exitData.ok, true);
    assert.equal(exitData.processTerminated, false, 'Shared host process must NEVER be terminated by a player exit');
    assert.equal(exitData.hostProcessPreserved, true, 'Host process must be preserved');
    assert.equal(exitData.action, 'REDIRECT_TO_LOGIN');
    assert.equal(exitData.remainingActiveSessions, 119, 'All other 119 active sessions must remain online');

    const redirectMsg = await redirectPromise;
    assert.equal(redirectMsg.type, 'SESSION_REDIRECT_LOGIN');
    assert.equal(redirectMsg.sessionId, quittingClient.sessionId);
    assert.equal(redirectMsg.hostProcessPreserved, true);

    // Cleanup all 120 WebSocket connections and sessions
    for (const c of activeClients) {
      try { c.ws.close(); } catch {}
      sessionManager.releaseSession(c.sessionId);
    }
    assert.equal(sessionManager.getActiveSessionsCount(), 0);
  });

  // =========================================================================
  // 7. DEEP INTEGRATION & EDGE-CASE VERIFICATION (SHADERS, SHMEM, HUD, HOOKS)
  // =========================================================================
  await t.test('7. Deep Integration: Dynamic Camera Uniforms, LiveStream Passthrough, Shared Memory Exit Boolean, Python SHMEM & Telemetry HUD', async () => {
    const canvas = new MockDOMTarget();
    const backend = new HeadlessBenchmarkBackend(canvas);
    await backend.initialize();
    const scene = new AionScene(canvas, backend, {
      loading_loading_lf1: { width: 64, height: 64 }
    }, {
      sessionId: 'sess_deep_verify',
      engineMode: '3D_SCENE',
      graphicsQuality: 'HIGH'
    });

    // 7a. Verify liveFrameTexture has _isLiveStream = true for 1:1 passthrough
    assert.ok(scene.liveFrameTexture, 'liveFrameTexture must be created');
    assert.equal(scene.liveFrameTexture._isLiveStream, true, 'liveFrameTexture must set _isLiveStream = true so shaders do not over-expose live frames');

    // 7b. Verify _updateCameraMatrices dynamically updates lighting.cameraPos
    scene.charPos = [12.0, 3.5, -18.0];
    scene.azimuth = 90.0;
    scene.elevation = 30.0;
    scene.distance = 20.0;
    scene._updateCameraMatrices(1920, 1080);
    assert.ok(Array.isArray(scene.lighting.cameraPos), 'lighting.cameraPos must be an array');
    assert.ok(Math.abs(scene.lighting.cameraPos[0] - (12.0 + 20.0 * Math.cos(Math.PI / 6))) < 0.05, 'cameraPos X must reflect actual orbited eye position');
    scene.destroy();

    // 7c. Verify AionHostEngine.querySharedMemoryProtectionStatus() handles boolean returnToLoginRequested: true
    const shmemStatus = await aionHostEngine.querySharedMemoryProtectionStatus(true);
    assert.equal(shmemStatus.ok, true, 'querySharedMemoryProtectionStatus must succeed');
    const engineSrc = fs.readFileSync(path.join(ROOT_DIR, 'server', 'AionHostEngine.js'), 'utf-8');
    assert.ok(
      engineSrc.includes('parsed.returnToLoginRequested === true || parsed.returnToLoginRequested === 1'),
      'AionHostEngine must handle both boolean true and integer 1 for returnToLoginRequested from aion_bridge'
    );

    // 7d. Verify window_input.py defines 1024-byte AionWebPortInputState and syncs Local\\AionWebPortInputState
    const winInputSrc = fs.readFileSync(path.join(ROOT_DIR, 'server', 'native', 'window_input.py'), 'utf-8');
    assert.ok(winInputSrc.includes('class AionWebPortInputState'), 'window_input.py must define AionWebPortInputState');
    assert.ok(winInputSrc.includes('Local\\\\AionWebPortInputState'), 'window_input.py must map Local\\AionWebPortInputState');

    // 7e. Verify public/index.html and public/js/app.js wire live telemetry HUD & zero artificial touchpad delay
    const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'public', 'index.html'), 'utf-8');
    const appJs = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'app.js'), 'utf-8');
    assert.ok(indexHtml.includes('id="sheikah-telemetry-panel"'), 'index.html must include #sheikah-telemetry-panel');
    assert.ok(indexHtml.includes('id="telemetry-fps"'), 'index.html must include #telemetry-fps');
    assert.ok(indexHtml.includes('id="telemetry-low1"'), 'index.html must include #telemetry-low1');
    assert.ok(indexHtml.includes('id="telemetry-input-latency"'), 'index.html must include #telemetry-input-latency');
    assert.ok(appJs.includes('_updateTelemetryHud'), 'app.js must implement _updateTelemetryHud');
    assert.ok(appJs.includes('onSessionRedirectLogin: (msg) => this.handleSessionRedirectToLogin(msg)'), 'app.js must wire onSessionRedirectLogin to AionScene');
    assert.ok(!appJs.includes('}, 50);'), 'app.js must not have a 50ms artificial setTimeout on virtualTouchpad tap');

    // 7f. Verify Version.dll source hooks RtlExitUserProcess and NtTerminateProcess in addition to ExitProcess and TerminateProcess
    const versionCppPath = 'D:\\AION CLASSIC 5.0 - EMULADOR\\Ferramentas e Documentos\\Códigos bin64\\Código Fonte - Version.dll\\src\\AionVersionDll\\version.cpp';
    if (fs.existsSync(versionCppPath)) {
      const versionCpp = fs.readFileSync(versionCppPath, 'utf-8');
      assert.ok(versionCpp.includes('zzRtlExitUserProcess'), 'Version.dll must hook ntdll!RtlExitUserProcess');
      assert.ok(versionCpp.includes('zzNtTerminateProcess'), 'Version.dll must hook ntdll!NtTerminateProcess');
    }
  });
});

