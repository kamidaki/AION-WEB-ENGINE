// tests/cloud_isolation_and_telemetry.test.js
// Aion Classic 5.0 - True Multi-Session Cloud Gaming Isolation & Telemetry Verification Suite

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { AionHostEngine } from '../server/AionHostEngine.js';
import { ConfigManager } from '../server/ConfigManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.dirname(__dirname);

describe('Multi-Session Cloud Gaming Isolation & Telemetry Suite', () => {
  const dummyChildren = [];

  function spawnDummyWorkerPid() {
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      stdio: 'ignore',
      windowsHide: true
    });
    dummyChildren.push(child);
    return child.pid;
  }

  after(() => {
    for (const c of dummyChildren) {
      try { c.kill('SIGKILL'); } catch {}
    }
  });

  test('1. AionHostEngine enforces strict per-session worker frame and input isolation across 3 simultaneous players (zero screen mirroring)', async () => {
    const engine = new AionHostEngine({ rootDir: ROOT_DIR });
    const pid1 = spawnDummyWorkerPid();
    const pid2 = spawnDummyWorkerPid();
    const pid3 = spawnDummyWorkerPid();

    const registerWorker = (sid, acc, pid) => {
      const w = engine._createWorkerRecord(sid, sid, acc);
      w.pid = pid;
      w.status = 'running';
      w.lastCachedFrameTime = 5000;
      engine.workers.set(sid, w);
      engine.pidToWorkerKey.set(pid, sid);
      return w;
    };

    const w1 = registerWorker('sess_cloud_1', 'player_one', pid1);
    const w2 = registerWorker('sess_cloud_2', 'player_two', pid2);
    const w3 = registerWorker('sess_cloud_3', 'player_three', pid3);

    const frame1 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x01, 0x11, ...Buffer.alloc(120, 0x11)]);
    const frame2 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x02, 0x22, ...Buffer.alloc(120, 0x22)]);
    const frame3 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x03, 0x33, ...Buffer.alloc(120, 0x33)]);

    engine._publishFrame(frame1, 'sess_cloud_1');
    engine._publishFrame(frame2, 'sess_cloud_2');
    engine._publishFrame(frame3, 'sess_cloud_3');

    const got1 = await engine.captureFrame('sess_cloud_1');
    const got2 = await engine.captureFrame('sess_cloud_2');
    const got3 = await engine.captureFrame('sess_cloud_3');

    assert.ok(Buffer.compare(got1, frame1) === 0, 'Session 1 must receive strictly Worker 1 frame');
    assert.ok(Buffer.compare(got2, frame2) === 0, 'Session 2 must receive strictly Worker 2 frame');
    assert.ok(Buffer.compare(got3, frame3) === 0, 'Session 3 must receive strictly Worker 3 frame');
    assert.ok(Buffer.compare(got1, got2) !== 0 && Buffer.compare(got2, got3) !== 0, 'Sessions must NEVER mirror identical frames');

    // A 4th unlaunched session MUST NOT receive Session 1/2/3's screen
    const leaked = await engine.waitForFrame(0, 80, 'sess_unlaunched_4');
    assert.strictEqual(leaked, null, 'Unlaunched session must NEVER leak sibling player frames');

    // Input isolation: dispatching to sess_cloud_2 invalidates only w2 and blocks sess_unlaunched_4
    const sent2 = engine.dispatchInput({ sessionId: 'sess_cloud_2', type: 'keydown', key: 'W' });
    const blocked4 = engine.dispatchInput({ sessionId: 'sess_unlaunched_4', type: 'keydown', key: 'W' });
    assert.strictEqual(sent2, true);
    assert.strictEqual(blocked4, false, 'Unlaunched session input must be rejected instead of hitting sibling PID');
    assert.strictEqual(w2.lastCachedFrameTime, 0);
    assert.notStrictEqual(w1.lastCachedFrameTime, 0, 'Worker 1 frame cache must remain untouched by Worker 2 input');
    assert.notStrictEqual(w3.lastCachedFrameTime, 0, 'Worker 3 frame cache must remain untouched by Worker 2 input');

    // Independent frame sequences per session
    engine._publishFrame(frame2, 'sess_cloud_2');
    assert.strictEqual(engine.getFrameSeq('sess_cloud_1'), 1);
    assert.strictEqual(engine.getFrameSeq('sess_cloud_2'), 2);
    assert.strictEqual(engine.getFrameSeq('sess_cloud_3'), 1);
    assert.strictEqual(engine.getFrameSeq('sess_unlaunched_4'), 0);

    // Stopping session 1 must preserve sessions 2 & 3
    w1.pid = 0; // avoid killing external PID until after(); test worker map isolation
    engine.pidToWorkerKey.delete(pid1);
    engine.stopSessionWorker('sess_cloud_1');
    const summary = engine.getWorkersSummary();
    assert.strictEqual(summary.some(s => s.sessionId === 'sess_cloud_1'), false);
    assert.strictEqual(summary.some(s => s.sessionId === 'sess_cloud_2'), true);
    assert.strictEqual(summary.some(s => s.sessionId === 'sess_cloud_3'), true);
  });

  test('2. Live HTTP server exposes per-session frame routing, real RX/TX socket throughput, and multi-worker metrics', async () => {
    process.env.NODE_ENV = 'test';
    const mod = await import('../server/server.js');
    const testPort = await mod.startServerWithAutoPort(19450, 30);

    try {
      const dummyPidA = spawnDummyWorkerPid();
      const dummyPidB = spawnDummyWorkerPid();

      const wA = mod.aionHostEngine._createWorkerRecord('http_sess_a', 'http_sess_a', 'acc_alpha');
      wA.pid = dummyPidA;
      wA.status = 'running';
      mod.aionHostEngine.workers.set('http_sess_a', wA);
      mod.aionHostEngine.pidToWorkerKey.set(dummyPidA, 'http_sess_a');

      const wB = mod.aionHostEngine._createWorkerRecord('http_sess_b', 'http_sess_b', 'acc_beta');
      wB.pid = dummyPidB;
      wB.status = 'running';
      mod.aionHostEngine.workers.set('http_sess_b', wB);
      mod.aionHostEngine.pidToWorkerKey.set(dummyPidB, 'http_sess_b');

      const jpegA = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0xaa, ...Buffer.alloc(150, 0x55)]);
      const jpegB = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0xbb, ...Buffer.alloc(150, 0x77)]);
      mod.aionHostEngine._publishFrame(jpegA, 'http_sess_a');
      mod.aionHostEngine._publishFrame(jpegB, 'http_sess_b');
      mod.aionHostEngine._publishFrame(jpegB, 'http_sess_b');

      const resA = await fetch(`http://127.0.0.1:${testPort}/api/game/frame?sessionId=http_sess_a`);
      assert.strictEqual(resA.status, 200);
      assert.strictEqual(resA.headers.get('x-frame-seq'), '1');
      const bufA = Buffer.from(await resA.arrayBuffer());
      assert.ok(Buffer.compare(bufA, jpegA) === 0);

      const resB = await fetch(`http://127.0.0.1:${testPort}/api/game/frame?sessionId=http_sess_b`);
      assert.strictEqual(resB.status, 200);
      assert.strictEqual(resB.headers.get('x-frame-seq'), '2');
      const bufB = Buffer.from(await resB.arrayBuffer());
      assert.ok(Buffer.compare(bufB, jpegB) === 0);

      // Verify /api/admin/metrics real RX/TX socket counters and multi-worker process tree
      await new Promise(r => setTimeout(r, 300));
      const metricsRes = await fetch(`http://127.0.0.1:${testPort}/api/admin/metrics`);
      assert.strictEqual(metricsRes.status, 200);
      const metrics = await metricsRes.json();

      assert.strictEqual(metrics.ok, true);
      assert.ok(metrics.networkRxBytesTotal > 0, 'Real HTTP RX bytes counter must track socket traffic');
      assert.ok(metrics.networkTxBytesTotal > 0, 'Real HTTP TX bytes counter must track socket traffic');
      assert.ok(typeof metrics.networkTotalKbps === 'number' && metrics.networkTotalKbps >= 0);
      assert.ok(Array.isArray(metrics.processTree.workers) && metrics.processTree.workers.length >= 2);
      assert.ok(typeof metrics.lanUrl === 'string' && metrics.lanUrl.includes(String(testPort)));

      // Clean up test workers before shutdown without killing unrelated system PIDs
      wA.pid = 0;
      wB.pid = 0;
      mod.aionHostEngine.pidToWorkerKey.delete(dummyPidA);
      mod.aionHostEngine.pidToWorkerKey.delete(dummyPidB);
      mod.aionHostEngine.workers.delete('http_sess_a');
      mod.aionHostEngine.workers.delete('http_sess_b');
    } finally {
      const srv = mod.default || mod.server;
      if (srv) {
        try { srv.closeAllConnections?.(); } catch {}
        try { srv.close?.(); } catch {}
      }
    }
  });

  test('3. ConfigManager automated audit & zero-emoji invariant pass cleanly across codebase', () => {
    const findings = ConfigManager.runAutomatedAudit(ROOT_DIR);
    assert.strictEqual(findings.length, 0, `Unexpected audit findings: ${JSON.stringify(findings)}`);

    const emojiRegex = /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
    const filesToCheck = [
      'server/server.js',
      'server/AionHostEngine.js',
      'server/SessionManager.js',
      'server/ConfigManager.js',
      'public/js/app.js',
      'public/admin/admin.js',
      'launcher/src/main.rs',
      'launcher/src/bridge_main.rs'
    ];
    for (const rel of filesToCheck) {
      const content = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf-8');
      assert.strictEqual(emojiRegex.test(content), false, `Zero-emoji rule violated in ${rel}`);
    }
  });

  test('4. Dynamic Host validation, dead worker cleanup, queue waitDurationSec, and AFK disconnect config work accurately', async () => {
    const { SecurityShield } = await import('../server/SecurityShield.js');
    const { SessionManager } = await import('../server/SessionManager.js');

    const prevLan = process.env.LAN_CUSTOM_DOMAIN;
    const prevCf = process.env.CLOUDFLARE_CUSTOM_DOMAIN;
    try {
      process.env.LAN_CUSTOM_DOMAIN = 'customaion.internal';
      process.env.CLOUDFLARE_CUSTOM_DOMAIN = 'play-custom.example.org';
      const shield = new SecurityShield({ securityEnabled: true });

      assert.strictEqual(shield.validateHostHeader({ headers: { host: 'customaion.internal:3000' }, socket: { remoteAddress: '192.168.1.50' } }), true);
      assert.strictEqual(shield.validateHostHeader({ headers: { host: 'play-custom.example.org' }, socket: { remoteAddress: '127.0.0.1' } }), true);
      assert.strictEqual(shield.validateHostHeader({ headers: { host: 'random-tunnel-name.trycloudflare.com' }, socket: { remoteAddress: '127.0.0.1' } }), true);
      assert.strictEqual(shield.validateHostHeader({ headers: { host: 'evil.attacker.com' }, socket: { remoteAddress: '8.8.8.8' } }), false);
    } finally {
      if (prevLan === undefined) delete process.env.LAN_CUSTOM_DOMAIN; else process.env.LAN_CUSTOM_DOMAIN = prevLan;
      if (prevCf === undefined) delete process.env.CLOUDFLARE_CUSTOM_DOMAIN; else process.env.CLOUDFLARE_CUSTOM_DOMAIN = prevCf;
    }

    // Dead worker cleanup inside AionHostEngine.checkProcess()
    const engine = new AionHostEngine({ clientPath: 'D:\\GameForge\\aionclassic' });
    let killCount = 0;
    const fakeW = engine._createWorkerRecord('dead_sess', 'dead_sess', 'ghost_acc');
    fakeW.pid = 999999; // dead OS pid
    fakeW.status = 'running';
    fakeW.inputWorker = { stdin: { destroy() {} }, kill() { killCount++; } };
    fakeW.captureWorker = { stdout: { destroy() {} }, kill() { killCount++; } };
    engine.workers.set('dead_sess', fakeW);
    engine.pidToWorkerKey.set(999999, 'dead_sess');

    engine.checkProcess(true);
    assert.strictEqual(engine.workers.has('dead_sess'), false, 'Dead worker must be evicted by checkProcess');
    assert.strictEqual(killCount, 2, 'Capture and input daemons of dead worker must both be terminated');

    // Queue detail contract: waitDurationSec & reasonCode match launcher/admin UI expectations
    const sm = new SessionManager({ maxPlayers: 1, maxSessionsPerDevice: 5, leaseDurationMs: 10000 });
    try {
      const a1 = sm.acquireSession('acc1', 'tab1', { ip: '192.168.1.10', deviceId: 'd1' });
      assert.strictEqual(a1.ok, true);
      const q2 = sm.acquireSession('acc2', 'tab2', { ip: '192.168.1.11', deviceId: 'd2' });
      assert.strictEqual(q2.ok, false);
      assert.strictEqual(q2.code, 'ERR_SERVER_FULL_QUEUE');

      const qDetailed = sm.getQueueDetailed();
      assert.strictEqual(qDetailed.length, 1);
      assert.strictEqual(typeof qDetailed[0].waitDurationSec, 'number');
      assert.strictEqual(qDetailed[0].reasonCode, 'SERVER_CAPACITY');
      assert.ok(sm.adminManualConnect(qDetailed[0].ticketId).ok);
      assert.strictEqual(sm.pollQueue(qDetailed[0].ticketId).status, 'PROMOTED');
      assert.strictEqual(sm.claimPromotedSlot(qDetailed[0].ticketId).ok, true);
    } finally {
      sm.dispose();
    }
  });

  test('5. Remote admin/update/global-stop endpoints enforce 403 auth gate and app.js guards pre-session audio_mute', async () => {
    const appJs = fs.readFileSync(path.join(ROOT_DIR, 'public/js/app.js'), 'utf-8');
    const muteFnStart = appJs.indexOf('_syncHostAudioMute(shouldMute)');
    assert.ok(muteFnStart !== -1);
    const muteSnippet = appJs.slice(muteFnStart, muteFnStart + 180);
    assert.ok(muteSnippet.includes('if (!sid) return;'), 'Pre-session tabs must not send unscoped audio_mute');

    const mod = await import('../server/server.js');
    const testPort = await mod.startServerWithAutoPort(19899);
    try {
      const extHeaders = {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '200.160.2.3',
        'CF-IPCountry': 'BR'
      };
      for (const [m, p] of [
        ['POST', '/api/admin/start'],
        ['POST', '/api/admin/stop'],
        ['POST', '/api/admin/restart'],
        ['POST', '/api/admin/settings'],
        ['GET', '/api/admin/logs'],
        ['POST', '/api/update/check'],
        ['POST', '/api/update/download'],
        ['POST', '/api/update/apply'],
        ['POST', '/api/game/stop']
      ]) {
        const res = await fetch(`http://127.0.0.1:${testPort}${p}`, {
          method: m,
          headers: extHeaders,
          body: m === 'POST' ? '{}' : undefined
        });
        assert.strictEqual(res.status, 403, `Expected 403 for unauthenticated remote ${m} ${p}, got ${res.status}`);
      }
    } finally {
      const srv = mod.default || mod.server;
      if (srv) {
        try { srv.closeAllConnections?.(); } catch {}
        try { srv.close?.(); } catch {}
      }
    }
  });

  test('6. GET /api/config/graphics and /api/admin/settings reflect live config and hot reload', async () => {
    const os = await import('node:os');
    const { spawn } = await import('node:child_process');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aion-env-test-'));
    const tmpEnvPath = path.join(tmpDir, '.env');
    const adminToken = 'test_admin_secret_124';
    fs.writeFileSync(
      tmpEnvPath,
      [
        'PORT=19901',
        'ADMIN_ACCESS_LAN_ONLY=false',
        `AION_ADMIN_SECRET=${adminToken}`,
        `ADMIN_TOKEN=${adminToken}`,
        'MAX_PLAYERS=10',
        'MAX_SESSIONS_PER_DEVICE=1',
        'AION_DEFAULT_BACKEND=AUTO',
        'AION_DEFAULT_QUALITY=HIGH',
        'AION_TARGET_FPS=120',
        'AION_RECONNECT_GRACE_MS=30000'
      ].join('\n') + '\n',
      'utf-8'
    );
    const child = spawn(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { startServerWithAutoPort } from './server/server.js';
         const port = await startServerWithAutoPort(19901);
         console.log(JSON.stringify({ readyPort: port }));`
      ],
      {
        cwd: ROOT_DIR,
        env: {
          ...process.env,
          AION_ENV_PATH: tmpEnvPath,
          AION_ADMIN_SECRET: adminToken,
          ADMIN_TOKEN: adminToken
        },
        stdio: ['ignore', 'pipe', 'pipe']
      }
    );

    try {
      const testPort = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Timed out waiting for isolated server child startup')), 10000);
        let buf = '';
        child.stdout.on('data', (chunk) => {
          buf += chunk.toString();
          for (const line of buf.split(/\r?\n/)) {
            if (line.includes('readyPort')) {
              try {
                const parsed = JSON.parse(line.trim());
                if (parsed.readyPort) {
                  clearTimeout(timer);
                  resolve(parsed.readyPort);
                }
              } catch {}
            }
          }
        });
        child.once('exit', (code) => {
          clearTimeout(timer);
          reject(new Error(`Child server exited unexpectedly with code ${code}`));
        });
      });

      const adminHeaders = {
        'Content-Type': 'application/json',
        'X-Aion-Admin-Token': adminToken
      };

      const gfxRes = await fetch(`http://127.0.0.1:${testPort}/api/config/graphics`);
      assert.strictEqual(gfxRes.status, 200);
      const gfxJson = await gfxRes.json();
      assert.strictEqual(gfxJson.ok, true);
      assert.strictEqual(typeof gfxJson.defaultBackend, 'string');
      assert.strictEqual(typeof gfxJson.defaultQuality, 'string');
      assert.strictEqual(typeof gfxJson.targetFps, 'number');
      assert.strictEqual(typeof gfxJson.reconnectGraceMs, 'number');

      const settingsRes = await fetch(`http://127.0.0.1:${testPort}/api/admin/settings`, { headers: adminHeaders });
      assert.strictEqual(settingsRes.status, 200);
      const settingsJson = await settingsRes.json();
      assert.strictEqual(settingsJson.ok, true);
      for (const key of [
        'AION_SESSION_LEASE_MS',
        'GEOIP_BLOCKED_COUNTRIES',
        'GEOIP_ALLOW_UNKNOWN_COUNTRY',
        'TRUSTED_PROXY_COUNT',
        'IP_WHITELIST_COUNT',
        'IP_BLACKLIST_COUNT',
        'SECURITY_ENABLED',
        'BRUTE_FORCE_ENABLED',
        'FLOOD_PROTECTION_ENABLED',
        'ADMIN_ACCESS_LAN_ONLY',
        'WEBSOCKET_RATE_LIMIT',
        'MAX_CONNECTIONS_PER_IP',
        'AION_TARGET_FPS',
        'AION_DEFAULT_BACKEND',
        'AION_DEFAULT_QUALITY',
        'AION_RECONNECT_GRACE_MS',
        'AFK_IDLE_ENABLED',
        'AFK_DISCONNECT_ENABLED',
        'AFK_IDLE_TIMEOUT',
        'AFK_IDLE_OVERLAY_OPACITY'
      ]) {
        assert.notStrictEqual(settingsJson.settings[key], undefined, `Missing ${key} in /api/admin/settings`);
      }

      const postRes = await fetch(`http://127.0.0.1:${testPort}/api/admin/settings`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          AION_DEFAULT_BACKEND: 'WEBGL2',
          AION_DEFAULT_QUALITY: 'MEDIUM',
          AION_TARGET_FPS: '75',
          AION_RECONNECT_GRACE_MS: '45000',
          RENDER_SCALE: '0.75',
          GRAPHICS_QUALITY_PRESET: 'ultra',
          AUTO_UPDATE_ENABLED: 'false'
        })
      });
      assert.strictEqual(postRes.status, 200);

      const updatedGfxRes = await fetch(`http://127.0.0.1:${testPort}/api/config/graphics`);
      assert.strictEqual(updatedGfxRes.status, 200);
      const updatedGfx = await updatedGfxRes.json();
      assert.strictEqual(updatedGfx.defaultBackend, 'WEBGL2');
      assert.strictEqual(updatedGfx.defaultQuality, 'MEDIUM');
      assert.strictEqual(updatedGfx.graphicsPreset, 'ultra');
      assert.strictEqual(updatedGfx.renderScale, 0.75);
      assert.strictEqual(updatedGfx.targetFps, 75);
      assert.strictEqual(updatedGfx.reconnectGraceMs, 45000);

      const applyDisabledRes = await fetch(`http://127.0.0.1:${testPort}/api/update/apply`, {
        method: 'POST',
        headers: adminHeaders,
        body: '{}'
      });
      assert.strictEqual(applyDisabledRes.status, 409);
      const applyDisabledJson = await applyDisabledRes.json();
      assert.strictEqual(applyDisabledJson.reason, 'AUTO_UPDATE_DISABLED');

      const stopRes = await fetch(`http://127.0.0.1:${testPort}/api/admin/stop`, {
        method: 'POST',
        headers: adminHeaders,
        body: '{}'
      });
      assert.strictEqual(stopRes.status, 200);
      const stopJson = await stopRes.json();
      assert.strictEqual(stopJson.state, 'STOPPED');

      const metricsStoppedRes = await fetch(`http://127.0.0.1:${testPort}/api/admin/metrics`, { headers: adminHeaders });
      const metricsStopped = await metricsStoppedRes.json();
      assert.strictEqual(metricsStopped.serverState, 'STOPPED');
      assert.strictEqual(typeof metricsStopped.admissionsLocked, 'boolean');

      const startRes = await fetch(`http://127.0.0.1:${testPort}/api/admin/start`, {
        method: 'POST',
        headers: adminHeaders,
        body: '{}'
      });
      assert.strictEqual(startRes.status, 200);
      const startJson = await startRes.json();
      assert.strictEqual(startJson.state, 'READY');
    } finally {
      try { child.kill('SIGKILL'); } catch {}
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    }
  });

  test('7. Admin dock 1280px layout, AFK session-scoped mute, and zero emojis across updated code & docs', () => {
    const adminCss = fs.readFileSync(path.join(ROOT_DIR, 'public/admin/admin.css'), 'utf-8');
    assert.ok(adminCss.includes('@media (max-width: 1340px)'), 'Missing 1280px range media query in admin.css');
    assert.ok(adminCss.includes('.dock-actions') && adminCss.includes('flex-shrink: 0'), 'dock-actions must not shrink/clip');

    const adminJs = fs.readFileSync(path.join(ROOT_DIR, 'public/admin/admin.js'), 'utf-8');
    for (const id of [
      'net-blocked-countries',
      'net-allow-unknown',
      'net-trusted-proxies',
      'net-whitelist-count',
      'net-blacklist-count',
      'sec-ws-limit',
      'sec-max-conn'
    ]) {
      assert.ok(adminJs.includes(id), `admin.js must populate #${id}`);
    }

    const appJs = fs.readFileSync(path.join(ROOT_DIR, 'public/js/app.js'), 'utf-8');
    assert.ok(appJs.includes('/api/config/graphics'), 'app.js must query /api/config/graphics for default backend/quality');

    const sceneServerJs = fs.readFileSync(path.join(ROOT_DIR, 'server/SceneServer.js'), 'utf-8');
    assert.ok(
      sceneServerJs.includes('setAudioMuted(shouldMuteTarget, clientState.sessionId)'),
      'SceneServer AFK_STATE must scope mute/unmute to clientState.sessionId'
    );

    const emojiRegex = /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
    for (const relPath of [
      'public/admin/admin.css',
      'public/admin/admin.js',
      'public/admin/index.html',
      'public/js/app.js',
      'server/SceneServer.js',
      'server/server.js',
      'launcher/src/main.rs',
      'launcher/src/bridge_main.rs',
      'docs/releases/CHANGELOG.md',
      'docs/architecture/ARCHITECTURE.md'
    ]) {
      const content = fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf-8');
      assert.strictEqual(emojiRegex.test(content), false, `Unexpected emoji found in ${relPath}`);
    }
  });
});
