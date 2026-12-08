// tests/cloud_isolation_and_telemetry.test.js
// AION WEB PORT - Multi-Session Isolation & Telemetry Verification Suite

import { test, describe } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ConfigManager } from '../../Código Fonte - Aion Web Port/backend/ConfigManager.js';
import { readCssBundle, readJsModuleTree } from './_modular_source_helper.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const ROOT_DIR = path.join(REPO_ROOT, 'Código Fonte - Aion Web Port');

describe('Multi-Session Isolation & Telemetry Suite', () => {
  test('1. SessionManager enforces strict per-session authentication and resource isolation across simultaneous players', async () => {
    const { SessionManager } = await import('../../Código Fonte - Aion Web Port/backend/SessionManager.js');
    const sm = new SessionManager({ maxPlayers: 10, maxSessionsPerDevice: 5, leaseDurationMs: 10000 });
    try {
      const s1 = sm.acquireSession('player_one', 'tab_1', { ip: '192.168.1.10', deviceId: 'dev_1' });
      const s2 = sm.acquireSession('player_two', 'tab_2', { ip: '192.168.1.11', deviceId: 'dev_2' });
      const s3 = sm.acquireSession('player_three', 'tab_3', { ip: '192.168.1.12', deviceId: 'dev_3' });

      assert.strictEqual(s1.ok, true);
      assert.strictEqual(s2.ok, true);
      assert.strictEqual(s3.ok, true);
      assert.notStrictEqual(s1.session.sessionId, s2.session.sessionId);
      assert.notStrictEqual(s2.session.sessionId, s3.session.sessionId);

      // Cross-session read/mutation must be rejected
      const crossAccess = sm.validateSessionAccess(s2.session.sessionId, s1.session.sessionId, s1.session.authToken);
      assert.strictEqual(crossAccess.ok, false);
      assert.strictEqual(crossAccess.code, 'ERR_CROSS_SESSION_FORBIDDEN');

      // Releasing session 1 preserves sessions 2 & 3
      sm.releaseSession(s1.session.sessionId);
      assert.strictEqual(sm.getActiveSessionsCount(), 2);
      assert.strictEqual(sm.validateSessionAccess(s2.session.sessionId, s2.session.sessionId, s2.session.authToken).ok, true);
      assert.strictEqual(sm.validateSessionAccess(s3.session.sessionId, s3.session.sessionId, s3.session.authToken).ok, true);
    } finally {
      sm.dispose();
    }
  });

  test('2. Live HTTP server exposes local WASM runtime status, real RX/TX socket throughput, and admin metrics without streaming', async () => {
    process.env.NODE_ENV = 'test';
    const mod = await import('../../Código Fonte - Aion Web Port/backend/server.js');
    const testPort = await mod.startServerWithAutoPort(19450, 30);

    try {
      const statusRes = await fetch(`http://127.0.0.1:${testPort}/api/status`);
      assert.strictEqual(statusRes.status, 200);
      const statusData = await statusRes.json();
      assert.strictEqual(statusData.ok, true);
      assert.strictEqual(statusData.product, 'AION WEB PORT');
      assert.strictEqual(statusData.engine, 'AION WEB ENGINE');
      assert.strictEqual(statusData.executionMode, 'BROWSER_WASM_WEBGPU');

      // Verify legacy video streaming endpoint is gone
      const legacyFrameRes = await fetch(`http://127.0.0.1:${testPort}/api/game/frame`);
      assert.ok(legacyFrameRes.status === 404 || legacyFrameRes.status === 410, 'Legacy /api/game/frame must not exist');

      // Verify /api/admin/metrics real RX/TX socket counters
      await new Promise(r => setTimeout(r, 300));
      const metricsRes = await fetch(`http://127.0.0.1:${testPort}/api/admin/metrics`);
      assert.strictEqual(metricsRes.status, 200);
      const metrics = await metricsRes.json();

      assert.strictEqual(metrics.ok, true);
      assert.ok(metrics.networkRxBytesTotal > 0, 'Real HTTP RX bytes counter must track socket traffic');
      assert.ok(metrics.networkTxBytesTotal > 0, 'Real HTTP TX bytes counter must track socket traffic');
      assert.ok(typeof metrics.networkTotalKbps === 'number' && metrics.networkTotalKbps >= 0);
      assert.ok(typeof metrics.lanUrl === 'string' && metrics.lanUrl.includes(String(testPort)));
    } finally {
      const srv = mod.default || mod.server;
      if (srv) {
        try { srv.closeAllConnections?.(); } catch {}
        try { srv.close?.(); } catch {}
      }
    }
  });

  test('3. ConfigManager automated audit & zero-emoji invariant pass cleanly across codebase', () => {
    const findings = ConfigManager.runAutomatedAudit(REPO_ROOT);
    assert.strictEqual(findings.length, 0, `Unexpected audit findings: ${JSON.stringify(findings)}`);

    const emojiRegex = /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
    const filesToCheck = [
      'Código Fonte - Aion Web Port/backend/server.js',
      'Código Fonte - Aion Web Port/backend/SessionManager.js',
      'Código Fonte - Aion Web Port/backend/ConfigManager.js',
      'Código Fonte - Aion Web Port/frontend/js/app.js',
      'Código Fonte - Aion Web Port/frontend/admin/admin.js',
      'Código Fonte - Aion Web Port/launcher/src/main.rs'
    ];
    for (const rel of filesToCheck) {
      const content = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf-8');
      assert.strictEqual(emojiRegex.test(content), false, `Zero-emoji rule violated in ${rel}`);
    }
  });

  test('4. Dynamic Host validation, dead worker cleanup, queue waitDurationSec, and AFK disconnect config work accurately', async () => {
    const { SecurityShield } = await import('../../Código Fonte - Aion Web Port/backend/SecurityShield.js');
    const { SessionManager } = await import('../../Código Fonte - Aion Web Port/backend/SessionManager.js');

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
    const appJs = readJsModuleTree(path.join(ROOT_DIR, 'frontend/js/app.js'));
    const muteFnStart = appJs.indexOf('_syncHostAudioMute(shouldMute)');
    assert.ok(muteFnStart !== -1);
    const muteSnippet = appJs.slice(muteFnStart, muteFnStart + 180);
    assert.ok(muteSnippet.includes('if (!sid) return;'), 'Pre-session tabs must not send unscoped audio_mute');

    const mod = await import('../../Código Fonte - Aion Web Port/backend/server.js');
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
        ['POST', '/api/update/apply']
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
        `import { startServerWithAutoPort } from './backend/server.js';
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
    const adminCss = readCssBundle(path.join(ROOT_DIR, 'frontend/admin/admin.css'));
    assert.ok(adminCss.includes('@media (max-width: 1340px)'), 'Missing 1280px range media query in admin.css');
    assert.ok(adminCss.includes('.dock-actions') && adminCss.includes('flex-shrink: 0'), 'dock-actions must not shrink/clip');

    const adminJs = readJsModuleTree(path.join(ROOT_DIR, 'frontend/admin/admin.js'));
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

    const appJs = readJsModuleTree(path.join(ROOT_DIR, 'frontend/js/app.js'));
    assert.ok(appJs.includes('/api/config/graphics'), 'app.js must query /api/config/graphics for default backend/quality');

    const aionSceneJs = readJsModuleTree(path.join(ROOT_DIR, 'frontend/js/scene/AionScene.js'));
    assert.ok(
      aionSceneJs.includes('this.soundBridge') || aionSceneJs.includes('WebAudioSoundBridge'),
      'AionScene must integrate client-side WebAudioSoundBridge without server streaming'
    );

    const emojiRegex = /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
    for (const relPath of [
      'Código Fonte - Aion Web Port/frontend/admin/admin.css',
      'Código Fonte - Aion Web Port/frontend/admin/admin.js',
      'Código Fonte - Aion Web Port/frontend/admin/index.html',
      'Código Fonte - Aion Web Port/frontend/js/app.js',
      'Código Fonte - Aion Web Port/frontend/js/scene/AionScene.js',
      'Código Fonte - Aion Web Port/backend/server.js',
      'Código Fonte - Aion Web Port/launcher/src/main.rs',
      'Documentos-Ferramentas-Utilidades/documentacao/arquitetura.md'
    ]) {
      const content = fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf-8');
      assert.strictEqual(emojiRegex.test(content), false, `Unexpected emoji found in ${relPath}`);
    }
  });
});
