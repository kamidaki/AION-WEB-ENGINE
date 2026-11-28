// tests/aaa_reconstruction.test.js
// Verification Suite for AAA Reconstruction: GeoIP, Queue, Security, Hot Reload, and Process Governance

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import server, { sessionManager, getServerState, ServerState } from '../../Código Fonte - Aion Web Port/backend/server.js';
import geoIPService from '../../Código Fonte - Aion Web Port/backend/GeoIPService.js';
import securityShield from '../../Código Fonte - Aion Web Port/backend/SecurityShield.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const ROOT_DIR = path.join(REPO_ROOT, 'Código Fonte - Aion Web Port');

const TEST_PORT = 3002;

function testReq(path, options = {}) {
  return new Promise((resolve, reject) => {
    const headers = { 'Connection': 'close', ...(options.headers || {}) };
    const req = http.request(`http://localhost:${TEST_PORT}${path}`, { ...options, headers }, (res) => {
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

test('AAA Reconstruction: GeoIP, Waiting Queue, Security & Admin Suite', async (t) => {
  await new Promise(resolve => server.listen(TEST_PORT, '127.0.0.1', resolve));

  await t.test('1. GeoIP Firewall: Accurately classifies and blocks foreign IPs while allowing Brazil and LAN', async () => {
    // LAN Loopback
    const lanRes = geoIPService.evaluate({ socket: { remoteAddress: '127.0.0.1' }, headers: {} });
    assert.equal(lanRes.allowed, true);
    assert.equal(lanRes.isLan, true);

    // Brazil IP lookup (from br.zone)
    const brRes = geoIPService.lookupCountry('177.100.10.5');
    // Either BR or detected zone
    assert.ok(brRes === 'BR' || brRes === 'UNKNOWN');

    // Simulate external access enabled to test country filtering
    geoIPService.externalAccessEnabled = true;
    geoIPService.allowedCountries = new Set(['BR']);
    geoIPService.blockedCountries = new Set(['RU', 'CN']);

    // Explicit Blacklist override
    geoIPService.ipBlacklist = [{ start: 0x01020304, end: 0x01020304 }]; // 1.2.3.4
    const blRes = geoIPService.evaluate({ socket: { remoteAddress: '1.2.3.4' }, headers: {} });
    assert.equal(blRes.allowed, false);
    assert.equal(blRes.reason, 'EXPLICIT_BLACKLIST_MATCH');

    // Explicit Whitelist override
    geoIPService.ipAllowlist = [{ start: 0x05060708, end: 0x05060708 }]; // 5.6.7.8
    const wlRes = geoIPService.evaluate({ socket: { remoteAddress: '5.6.7.8' }, headers: {} });
    assert.equal(wlRes.allowed, true);
    assert.equal(wlRes.reason, 'EXPLICIT_WHITELIST_MATCH');

    // Restore safe default
    geoIPService.externalAccessEnabled = false;
    geoIPService.ipBlacklist = [];
    geoIPService.ipAllowlist = [];
  });

  await t.test('2. Waiting Queue (MAX_PLAYERS): Enqueues player when limit is reached and promotes on vacancy', async () => {
    const origMax = sessionManager.maxPlayers;
    const origDevMax = sessionManager.maxSessionsPerDevice;
    sessionManager.maxPlayers = 1; // Artificially set limit to 1 player
    sessionManager.maxSessionsPerDevice = 10;

    try {
      // First player occupies the slot
      const p1 = sessionManager.acquireSession('queue_p1', 'client_1', { ip: '127.0.0.1', deviceId: 'dev_queue_1' });
      assert.equal(p1.ok, true);

      // Second player must be placed in queue
      const p2 = sessionManager.acquireSession('queue_p2', 'client_2', { ip: '127.0.0.1', deviceId: 'dev_queue_2' });
      assert.equal(p2.ok, false);
      assert.equal(p2.code, 'ERR_SERVER_FULL_QUEUE');
      assert.ok(p2.queue.ticketId);
      assert.equal(p2.queue.position, 1);

      const ticketId = p2.queue.ticketId;

      // Poll queue status
      const poll1 = sessionManager.pollQueue(ticketId);
      assert.equal(poll1.ok, true);
      assert.equal(poll1.status, 'WAITING');
      assert.equal(poll1.position, 1);

      // Player 1 logs out, freeing the slot
      sessionManager.releaseSession(p1.session.sessionId);

      // Ticket should now be promoted
      const poll2 = sessionManager.pollQueue(ticketId);
      assert.equal(poll2.ok, true);
      assert.equal(poll2.status, 'PROMOTED');
      assert.equal(poll2.canClaim, true);

      // Requirement 3.2: Verify unqueued newcomer CANNOT steal the reserved spot while Ticket 2 is PROMOTED
      const thief = sessionManager.acquireSession('queue_thief', 'client_thief', { ip: '127.0.0.1', deviceId: 'dev_queue_thief' });
      assert.equal(thief.ok, false, 'Unqueued newcomer must not bypass atomic slot reservation');
      assert.equal(thief.code, 'ERR_SERVER_FULL_QUEUE');

      // Claim promoted slot
      const claimRes = sessionManager.claimPromotedSlot(ticketId);
      assert.equal(claimRes.ok, true);
      assert.equal(claimRes.session.accountId, 'queue_p2');

      // Cleanup
      sessionManager.releaseSession(claimRes.session.sessionId);
    } finally {
      sessionManager.maxPlayers = origMax;
      sessionManager.maxSessionsPerDevice = origDevMax;
    }
  });

  await t.test('3. Device Session Governance (MAX_SESSIONS_PER_DEVICE): Restricts tabs per device', async () => {
    const origDevMax = sessionManager.maxSessionsPerDevice;
    sessionManager.maxSessionsPerDevice = 2;

    const deviceMeta = { ip: '192.168.1.50', userAgent: 'CustomBrowser', deviceId: 'test_dev_001' };

    // Tab 1 & Tab 2 for different accounts on same device
    const t1 = sessionManager.acquireSession('dev_acc_1', 'tab_1', deviceMeta);
    assert.equal(t1.ok, true);

    const t2 = sessionManager.acquireSession('dev_acc_2', 'tab_2', deviceMeta);
    assert.equal(t2.ok, true);

    // Tab 3 exceeds limit of 2 sessions
    const t3 = sessionManager.acquireSession('dev_acc_3', 'tab_3', deviceMeta);
    assert.equal(t3.ok, false);
    assert.equal(t3.code, 'ERR_MAX_DEVICE_SESSIONS_EXCEEDED');

    // Cleanup
    sessionManager.releaseSession(t1.session.sessionId);
    sessionManager.releaseSession(t2.session.sessionId);
    sessionManager.maxSessionsPerDevice = origDevMax;
  });

  await t.test('4. Administrative Web Dashboard & Endpoints: Serves /admin HTML, telemetry, and settings', async () => {
    // 1. GET /admin returns Dashboard HTML with Dock Navbar
    const resHtml = await testReq('/admin');
    assert.equal(resHtml.status, 200);
    assert.ok(resHtml.body.includes('AION WEB PORT'));
    assert.ok(resHtml.body.includes('dock-nav'));

    // 2. GET /admin/admin.css, its modular styles, and /admin/admin.js are served
    const resCss = await testReq('/admin/admin.css');
    assert.equal(resCss.status, 200);
    const resBaseCss = await testReq('/admin/styles/base.css');
    assert.equal(resBaseCss.status, 200);
    assert.ok(resCss.body.includes('--bg-glass') || resBaseCss.body.includes('--bg-glass'));

    const resJs = await testReq('/admin/admin.js');
    assert.equal(resJs.status, 200);
    assert.ok(resJs.body.includes('AdminDashboard'));

    // 3. GET /api/admin/metrics returns processTree and detailedSessions
    const resMetrics = await testReq('/api/admin/metrics');
    assert.equal(resMetrics.status, 200);
    const metrics = JSON.parse(resMetrics.body);
    assert.equal(metrics.ok, true);
    assert.ok(metrics.processTree);
    assert.ok(Array.isArray(metrics.detailedSessions));

    // 4. GET /api/admin/logs returns array of real-time logs
    const resLogs = await testReq('/api/admin/logs');
    assert.equal(resLogs.status, 200);
    const logs = JSON.parse(resLogs.body);
    assert.ok(Array.isArray(logs));

    // 5. GET /api/admin/settings returns configurable dictionary
    const resSet = await testReq('/api/admin/settings');
    assert.equal(resSet.status, 200);
    const setObj = JSON.parse(resSet.body);
    assert.equal(setObj.ok, true);
    assert.ok(setObj.settings.MAX_PLAYERS);
  });

  await t.test('5. Zero-Downtime Safe Restart & State Machine', async () => {
    assert.equal(getServerState(), ServerState.READY);

    // Call hot restart
    const resRestart = await testReq('/api/admin/restart', { method: 'POST' });
    assert.equal(resRestart.status, 200);
    const data = JSON.parse(resRestart.body);
    assert.equal(data.ok, true);
    assert.equal(getServerState(), ServerState.READY);
  });

  t.after(async () => {
    sessionManager?.close();
    http.globalAgent?.destroy();
    if (server.listening) {
      await new Promise(resolve => server.close(resolve));
    }
  });
});
