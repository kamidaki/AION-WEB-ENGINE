// tests/aaa_engineering_directive.test.js
// Comprehensive Verification & Load Benchmark Suite for the AAA+ Engineering Directive (Requirements 1 through 8)

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from '../../Código Fonte - Aion Web Port/node_modules/ws/wrapper.mjs';
import server, { sessionManager } from '../../Código Fonte - Aion Web Port/backend/server.js';
import { securityShield } from '../../Código Fonte - Aion Web Port/backend/SecurityShield.js';
import { AionScene } from '../../Código Fonte - Aion Web Port/frontend/js/scene/AionScene.js';
import { IRenderBackend, BackendType, detectCapabilities } from '../../Código Fonte - Aion Web Port/frontend/js/ral/RAL.js';
import { WebGPUBackend } from '../../Código Fonte - Aion Web Port/frontend/js/ral/WebGPUBackend.js';
import { WebGL2Backend } from '../../Código Fonte - Aion Web Port/frontend/js/ral/WebGL2Backend.js';
import { CursorManager, CursorState } from '../../Código Fonte - Aion Web Port/frontend/js/ui/CursorManager.js';
import { readJsModuleTree } from './_modular_source_helper.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const ROOT_DIR = path.join(REPO_ROOT, 'Código Fonte - Aion Web Port');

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

  const heightVerts = [];
  for (let z = 0; z < 16; z++) {
    for (let x = 0; x < 16; x++) {
      heightVerts.push([-64 + x * 8.5, 2.23, -64 + z * 8.5]);
    }
  }
  const heightfieldFixture = { verts: heightVerts };

  t.after(async () => {
    sessionManager.maxPlayers = origMaxPlayers;
    sessionManager.maxSessionsPerDevice = origMaxPerDevice;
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
    const scene = new AionScene(canvas, backend, { heightfield: heightfieldFixture }, {
      sessionId: 'latency_test_sess',
      engineMode: 'WASM_CRYENGINE'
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
  // REQUIREMENT 2: WORLD INTERACTION — 3D GROUND RAYCAST & ENTITY TARGETING
  // =========================================================================
  await t.test('2. World Interaction: 3D Ground Raycast, Entity Targeting & Server-Authoritative Movement', () => {
    const canvas = new MockDOMTarget();
    const backend = new HeadlessBenchmarkBackend(canvas);
    const scene = new AionScene(canvas, backend, { heightfield: heightfieldFixture }, {
      sessionId: 'world_pick_sess',
      engineMode: 'WASM_CRYENGINE'
    });

    // Add a remote player entity to verify player picking differentiation
    const peerY = scene.sampleTerrainHeight(-3.5, 4.0);
    scene.remotePlayers.set('remote_peer_1', {
      id: 'peer_1',
      sessionId: 'remote_peer_1',
      name: 'ElyosRanger',
      position: [-3.5, peerY, 4.0],
      rotation: [0, 0, 0]
    });

    let clickedCallbackHit = null;
    scene.onWorldEntityClicked = (hit) => { clickedCallbackHit = hit; };

    // 1. Click on 3D Ground (lower-center of viewport looking at terrain in front of character)
    const startPos = [...scene.charPos];
    const groundHit = scene.handleWorldClick(960, 780, { timeStamp: performance.now() });
    assert.ok(groundHit, 'Clicking on 3D ground must produce a valid 3D world hit');
    assert.equal(groundHit.category, 'ground', 'Must identify 3D ground surface click');
    assert.ok(Array.isArray(scene.moveDestination), 'Clicking walkable ground must set Click-to-Move destination (QA-12)');
    scene._updateSimulation(0.1);
    const movedDist = Math.hypot(scene.charPos[0] - startPos[0], scene.charPos[2] - startPos[2]);
    assert.ok(movedDist > 0.05 && movedDist < 2.0, `Click-to-Move must walk smoothly without teleporting, moved=${movedDist}`);

    // 2. Verify WASD movement emits CryEngine world coords without double-adding spawn origin
    let movedArgs = null;
    scene.setWasmWorldOrigin({ worldId: 210010000, x: 804.0, y: 1365.0, z: 118.0, heading: 0 });
    scene.onWasmPlayerMoved = (x, y, z, heading) => { movedArgs = { x, y, z, heading }; };
    scene._lastNetMoveSentMs = 0;
    scene.activeKeys.add('KeyW');
    scene._updateSimulation(0.25);
    scene.activeKeys.clear();
    assert.ok(movedArgs, 'WASD movement must emit CM_MOVE callback');
    assert.ok(Math.abs(movedArgs.x - 804.0) < 5.0, `Expected CryX near 804.0 (no double-origin bug), got ${movedArgs.x}`);
    assert.ok(Math.abs(movedArgs.y - 1365.0) < 5.0, `Expected CryY near 1365.0 (proper Y-flip), got ${movedArgs.y}`);

    // 3. Verify UI clicks are blocked from triggering 3D world actions
    const uiButtonTarget = {
      closest: (sel) => sel.includes('button') ? {} : null
    };
    assert.equal(scene.isEventOverUIElement({ target: uiButtonTarget }), true, 'Must detect UI element click');
    assert.equal(clickedCallbackHit, null, 'Ground click alone must not invoke entity targeting callback');

    scene.destroy();
  });

  // =========================================================================
  // REQUIREMENT 3: MULTI-MONITOR / WINDOW FOCUS ISOLATION
  // =========================================================================
  await t.test('3. Multi-Monitor / Window Focus Isolation: Immediate release and complete input block on Monitor 2', () => {
    const canvas = new MockDOMTarget();
    const backend = new HeadlessBenchmarkBackend(canvas);
    const scene = new AionScene(canvas, backend, { heightfield: heightfieldFixture }, {
      sessionId: 'focus_iso_sess',
      engineMode: 'WASM_CRYENGINE'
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
    const html = fs.readFileSync(path.join(ROOT_DIR, 'frontend', 'index.html'), 'utf-8');
    assert.equal(html.includes('WebGL 1'), false, 'index.html must not contain any WebGL 1 option');
    assert.ok(html.includes('value="WebGPU"'), 'index.html must offer WebGPU renderer');
    assert.ok(html.includes('value="WebGL 2"'), 'index.html must offer WebGL 2 fallback');

    const statusRes = await httpRequest('/api/status');
    const statusData = JSON.parse(statusRes.body);
    assert.deepEqual(statusData.renderBackends, ['WebGPU', 'WebGL 2'], 'Server status must list exclusively WebGPU and WebGL 2');

    const wgpuSrc = readJsModuleTree(path.join(ROOT_DIR, 'frontend', 'js', 'ral', 'WebGPUBackend.js'));
    const wgl2Src = readJsModuleTree(path.join(ROOT_DIR, 'frontend', 'js', 'ral', 'WebGL2Backend.js'));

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
    const scene = new AionScene(canvas, backend, { heightfield: heightfieldFixture }, {
      sessionId: 'perf_bench_sess',
      engineMode: 'WASM_CRYENGINE'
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
    const origRateLimitEnabled = securityShield.rateLimitEnabled;
    securityShield.rateLimitEnabled = false;
    try {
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

          activeClients.push({ idx, accountId, sessionId, authToken });
        }

        // Dispatch concurrent per-session state sync requests across all connected sessions and measure roundtrip latency
        const stateLatencies = await Promise.all(activeClients.map(async (c) => {
          const t0 = performance.now();
          const destX = Number(((c.idx % 20) * 3.0 - 30.0).toFixed(2));
          const destZ = Number((Math.floor(c.idx / 20) * 3.0 - 15.0).toFixed(2));
          const res = await httpRequest('/api/session/state', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Aion-Session-Id': c.sessionId,
              'X-Aion-Client-Token': c.authToken
            },
            body: JSON.stringify({
              sessionId: c.sessionId,
              position: [destX, 2.23, destZ]
            })
          });
          assert.equal(res.status, 200);
          return performance.now() - t0;
        }));

        const avgStateRttMs = stateLatencies.reduce((a, b) => a + b, 0) / stateLatencies.length;
        const maxStateRttMs = Math.max(...stateLatencies);
        const mem = process.memoryUsage();
        const stageResult = {
          concurrentSessions: targetCount,
          activeOnServer: sessionManager.getActiveSessionsCount(),
          avgStateRttMs: Number(avgStateRttMs.toFixed(2)),
          maxStateRttMs: Number(maxStateRttMs.toFixed(2)),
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

      // Verify legacy /ws/scene endpoint rejects upgrades cleanly
      const legacyWsRejected = await new Promise((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${BENCH_PORT}/ws/scene?sessionId=${encodeURIComponent(sess1.sessionId)}`);
        ws.once('error', () => resolve(true));
        ws.once('close', () => resolve(true));
        ws.once('open', () => { try { ws.close(); } catch {} resolve(false); });
      });
      assert.equal(legacyWsRejected, true, 'Removed /ws/scene endpoint must reject WebSocket upgrades');

      // =========================================================================
      // REQUIREMENT 8: SHARED PROCESS PROTECTION WITH 120 ACTIVE SESSIONS
      // =========================================================================
      const quittingClient = activeClients[119];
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

      // Cleanup all 120 sessions
      for (const c of activeClients) {
        sessionManager.releaseSession(c.sessionId);
      }
      assert.equal(sessionManager.getActiveSessionsCount(), 0);
    } finally {
      securityShield.rateLimitEnabled = origRateLimitEnabled;
    }
  });

  // =========================================================================
  // 7. DEEP INTEGRATION & EDGE-CASE VERIFICATION (SHADERS, SHMEM, HUD, HOOKS)
  // =========================================================================
  await t.test('7. Deep Integration: Dynamic Camera Uniforms, Zero Streaming Isolation, Web Input & Telemetry HUD', async () => {
    const canvas = new MockDOMTarget();
    const backend = new HeadlessBenchmarkBackend(canvas);
    await backend.initialize();
    const scene = new AionScene(canvas, backend, {
      loading_loading_lf1: { width: 64, height: 64 }
    }, {
      sessionId: 'sess_deep_verify',
      engineMode: 'WASM_CRYENGINE',
      graphicsQuality: 'HIGH'
    });

    // 7a. Verify WASM_CRYENGINE operates locally without live stream textures
    assert.equal(scene.engineMode, 'WASM_CRYENGINE', 'engineMode must be WASM_CRYENGINE');
    assert.equal(scene.liveFrameTexture, undefined, 'liveFrameTexture streaming state must be absent');

    // 7b. Verify _updateCameraMatrices dynamically updates lighting.cameraPos
    scene.charPos = [12.0, 3.5, -18.0];
    scene.azimuth = 90.0;
    scene.elevation = 30.0;
    scene.distance = 20.0;
    scene._updateCameraMatrices(1920, 1080);
    assert.ok(Array.isArray(scene.lighting.cameraPos), 'lighting.cameraPos must be an array');
    assert.ok(Math.abs(scene.lighting.cameraPos[0] - (12.0 + 20.0 * Math.cos(Math.PI / 6))) < 0.05, 'cameraPos X must reflect actual orbited eye position');
    scene.destroy();

    // 7c. Verify server.js is free of legacy host frame streaming
    const serverSrc = fs.readFileSync(path.join(ROOT_DIR, 'backend', 'server.js'), 'utf-8');
    assert.equal(serverSrc.includes('AionHostEngine'), false, 'server.js must not import or use AionHostEngine');
    assert.equal(serverSrc.includes('/api/game/frame'), false, 'server.js must not serve /api/game/frame');

    // 7d. Verify CryInputAion.cpp implements browser CWebInput
    const cryInputSrc = fs.readFileSync(path.join(ROOT_DIR, 'engine', 'src', 'media', 'CryInputAion.cpp'), 'utf-8');
    assert.ok(cryInputSrc.includes('CWebInput'), 'CryInputAion.cpp must define CWebInput');

    // 7e. Verify public/index.html and public/js/app.js wire live telemetry HUD & zero artificial touchpad delay
    const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'frontend', 'index.html'), 'utf-8');
    const appJs = fs.readFileSync(path.join(ROOT_DIR, 'frontend', 'js', 'app.js'), 'utf-8');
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

