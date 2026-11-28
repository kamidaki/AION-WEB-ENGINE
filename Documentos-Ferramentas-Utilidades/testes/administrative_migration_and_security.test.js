// tests/administrative_migration_and_security.test.js
// Enterprise Test Suite: Admin Migration, Device Limit, Safe Disconnect, and Network Isolation
// Lost Academy Group — Verification Gate (Argon & Harness Standard)

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { sessionManager } from '../../Código Fonte - Aion Web Port/backend/SessionManager.js';
import { geoIPService } from '../../Código Fonte - Aion Web Port/backend/GeoIPService.js';
import { securityShield } from '../../Código Fonte - Aion Web Port/backend/SecurityShield.js';
import server, { startServerWithAutoPort } from '../../Código Fonte - Aion Web Port/backend/server.js';
import worker from '../../Código Fonte - Aion Web Port/cloudflare/worker.js';

test('Administrative Centralization, Session Governance & Network Security Suite', async (t) => {
  const origMaxPlayers = sessionManager.maxPlayers;
  const origMaxSessionsPerDev = sessionManager.maxSessionsPerDevice;

  t.after(async () => {
    sessionManager.maxPlayers = origMaxPlayers;
    sessionManager.maxSessionsPerDevice = origMaxSessionsPerDev;
    sessionManager.close();
  });

  // -------------------------------------------------------------------------
  // 1. Account Limit per Computer (Default: 1 account per device)
  // -------------------------------------------------------------------------
  await t.test('1. Account Limit per Computer: Strict enforcement with default 1 account per device', async () => {
    sessionManager.maxSessionsPerDevice = 1;
    sessionManager.maxPlayers = 100;

    const deviceAlpha = {
      ip: '192.168.3.45',
      deviceId: 'dev_computer_alpha',
      deviceFingerprint: 'fp_hardware_alpha',
      browser: 'Chrome 130',
      os: 'Windows 11'
    };

    // Account 1 on Computer Alpha: Allowed
    const res1 = sessionManager.acquireSession('account_alpha_1', 'tab_1', deviceAlpha);
    assert.equal(res1.ok, true, 'First account on Computer Alpha must succeed');
    assert.ok(res1.session.sessionId);

    // Account 2 on Computer Alpha: Blocked by computer limit, placed in Waiting Queue
    const res2 = sessionManager.acquireSession('account_alpha_2', 'tab_2', deviceAlpha);
    assert.equal(res2.ok, false, 'Second account on same Computer Alpha must be blocked');
    assert.equal(res2.code, 'ERR_MAX_DEVICE_SESSIONS_EXCEEDED');
    assert.ok(res2.queue?.ticketId, 'Blocked player must receive waiting queue ticket');
    assert.equal(res2.queue?.reason, 'DEVICE_LIMIT_EXCEEDED');

    // Account 1 on Computer Beta (different computer): Allowed
    const deviceBeta = {
      ip: '192.168.3.46',
      deviceId: 'dev_computer_beta',
      deviceFingerprint: 'fp_hardware_beta',
      browser: 'Firefox 132',
      os: 'Linux'
    };
    const resBeta = sessionManager.acquireSession('account_beta_1', 'tab_beta_1', deviceBeta);
    assert.equal(resBeta.ok, true, 'First account on Computer Beta must succeed independently');

    // Cleanup
    sessionManager.releaseSession(res1.session.sessionId);
    sessionManager.releaseSession(resBeta.session.sessionId);
    sessionManager.leaveQueue(res2.queue.ticketId);
  });

  // -------------------------------------------------------------------------
  // 2. DHCP / VPN Resilience: Computer Recognition across IP changes
  // -------------------------------------------------------------------------
  await t.test('2. DHCP & VPN Resilience: Persistent device identification across IP shifts', async () => {
    sessionManager.maxSessionsPerDevice = 1;

    // Player connects on IP 192.168.1.100
    const meta1 = {
      ip: '192.168.1.100',
      deviceId: 'persistent_token_9999',
      deviceFingerprint: 'fp_canvas_audio_9999'
    };
    const res1 = sessionManager.acquireSession('player_dhcp', 'client_inst_1', meta1);
    assert.equal(res1.ok, true);

    // IP changes due to DHCP or VPN to 10.8.0.2, but same hardware fingerprint / token
    const meta2 = {
      ip: '10.8.0.2',
      deviceId: 'persistent_token_9999',
      deviceFingerprint: 'fp_canvas_audio_9999'
    };

    // Attempting to open second account from new IP on the same computer: must be blocked
    const res2 = sessionManager.acquireSession('player_dhcp_alt', 'client_inst_2', meta2);
    assert.equal(res2.ok, false);
    assert.equal(res2.code, 'ERR_MAX_DEVICE_SESSIONS_EXCEEDED', 'Must detect same physical computer despite IP change');

    // Cleanup
    sessionManager.releaseSession(res1.session.sessionId);
    sessionManager.leaveQueue(res2.queue.ticketId);
  });

  // -------------------------------------------------------------------------
  // 3. Admin Waiting Queue Manual Connect (Bypasses Device Limit)
  // -------------------------------------------------------------------------
  await t.test('3. Admin Manual Connect: Authorized admin can manually connect queued player', async () => {
    sessionManager.maxSessionsPerDevice = 1;

    const device = {
      ip: '192.168.3.70',
      deviceId: 'dev_lan_station_70'
    };

    const s1 = sessionManager.acquireSession('lan_user_1', 'tab_1', device);
    assert.equal(s1.ok, true);

    // Second user on same computer enters queue
    const s2 = sessionManager.acquireSession('lan_user_2', 'tab_2', device);
    assert.equal(s2.ok, false);
    const ticketId = s2.queue.ticketId;
    assert.ok(ticketId);

    // Detailed queue verification
    const queueList = sessionManager.getQueueDetailed();
    assert.ok(queueList.length > 0);
    const queuedItem = queueList.find(q => q.ticketId === ticketId);
    assert.ok(queuedItem);
    assert.equal(queuedItem.accountId, 'lan_user_2');

    // Admin manually connects queued player
    const manualRes = sessionManager.adminManualConnect(ticketId, { username: 'AdminMaster', ip: '127.0.0.1' });
    assert.equal(manualRes.ok, true, 'Admin manual connect must succeed');
    assert.ok(manualRes.session?.sessionId);
    assert.equal(manualRes.session.accountId, 'lan_user_2');

    // Both sessions are now active
    assert.equal(sessionManager.getActiveSessionsCount(), 2);

    // Cleanup
    sessionManager.releaseSession(s1.session.sessionId);
    sessionManager.releaseSession(manualRes.session.sessionId);
  });

  // -------------------------------------------------------------------------
  // 4. Safe Disconnect Sequence (version.dll & GameServer Coordination)
  // -------------------------------------------------------------------------
  await t.test('4. Safe Disconnect Protocol: Graceful logout with character persistence verification', async () => {
    const s = sessionManager.acquireSession('char_logout_test', 'tab_logout', { ip: '127.0.0.1' });
    assert.equal(s.ok, true);

    // Admin requests safe disconnect
    const disconnectRes = await sessionManager.adminSafeDisconnect(
      'char_logout_test',
      { username: 'AdminSecOps', ip: '127.0.0.1' },
      null
    );

    assert.equal(disconnectRes.ok, true, 'Safe disconnect must be confirmed cleanly');
    assert.ok(disconnectRes.message.includes('com sucesso'));

    // Verify session is no longer active
    const status = sessionManager.getSessionStatus('char_logout_test');
    assert.equal(status.active, false);
  });

  // -------------------------------------------------------------------------
  // 5. Host Header Validation: lostacademygroup.com and lostacademygroup-ext.com
  // -------------------------------------------------------------------------
  await t.test('5. Custom Domain Validation: lostacademygroup.com and lostacademygroup-ext.com without port', () => {
    const req1 = { headers: { host: 'lostacademygroup.com' } };
    assert.equal(securityShield.validateHostHeader(req1), true, 'lostacademygroup.com must be valid');

    const req2 = { headers: { host: 'lostacademygroup-ext.com' } };
    assert.equal(securityShield.validateHostHeader(req2), true, 'lostacademygroup-ext.com must be valid');

    const req3 = { headers: { host: 'lostacademygroup.com:3000' } };
    assert.equal(securityShield.validateHostHeader(req3), true, 'lostacademygroup.com:3000 must be valid');

    const req4 = { headers: { host: 'lostacademygroup.local:3000' } };
    assert.equal(securityShield.validateHostHeader(req4), true, 'lostacademygroup.local:3000 must be valid');

    const req5 = { headers: { host: '192.168.3.100:3000' } };
    assert.equal(securityShield.validateHostHeader(req5), true, 'LAN IP host must be valid');
  });

  // -------------------------------------------------------------------------
  // 6. Anti-Spoofing: Direct LAN clients cannot forge CF-Connecting-IP
  // -------------------------------------------------------------------------
  await t.test('6. Anti-Spoofing: Reject forged CF-Connecting-IP from untrusted direct connections', () => {
    // Direct socket connection from an arbitrary LAN client (192.168.10.55) attempting to forge Cloudflare header
    const mockReq = {
      socket: { remoteAddress: '192.168.10.55' },
      headers: {
        'cf-connecting-ip': '8.8.8.8'
      }
    };

    const derivedIp = geoIPService.getEffectiveIp(mockReq);
    assert.equal(derivedIp, '192.168.10.55', 'Direct client cannot forge CF-Connecting-IP without trusted proxy');
  });

  // -------------------------------------------------------------------------
  // 7. Graceful Shutdown Stage 1: Lock Admissions toggle
  // -------------------------------------------------------------------------
  await t.test('7. Graceful Shutdown Stage 1: Lock Admissions toggle', async () => {
    const { setAdmissionsLocked, isAdmissionsLocked } = await import('../../Código Fonte - Aion Web Port/backend/server.js');
    setAdmissionsLocked(true);
    assert.equal(isAdmissionsLocked(), true);
    setAdmissionsLocked(false);
    assert.equal(isAdmissionsLocked(), false);
  });

  // -------------------------------------------------------------------------
  // 8. Graceful Shutdown Stage 2: adminSafeDisconnectAll clears active sessions and queue
  // -------------------------------------------------------------------------
  await t.test('8. Graceful Shutdown Stage 2: adminSafeDisconnectAll clears active sessions and queue', async () => {
    sessionManager.maxSessionsPerDevice = 5;
    const s1 = sessionManager.acquireSession('p_batch_1', 'tab_b1', { ip: '127.0.0.1', deviceId: 'dev_batch_1' });
    const s2 = sessionManager.acquireSession('p_batch_2', 'tab_b2', { ip: '127.0.0.1', deviceId: 'dev_batch_2' });
    assert.equal(s1.ok, true);
    assert.equal(s2.ok, true);
    assert.equal(sessionManager.getActiveSessionsCount(), 2);

    const result = await sessionManager.adminSafeDisconnectAll(
      { username: 'AdminShutdown' },
      null
    );

    assert.equal(result.ok, true);
    assert.equal(result.disconnectedCount, 2);
    assert.equal(sessionManager.getActiveSessionsCount(), 0);
    assert.equal(sessionManager.getQueueCount(), 0);
  });

  // -------------------------------------------------------------------------
  // 9. Cloudflare Edge Worker: Anti-scanner bot rejection & exploit payload defense
  // -------------------------------------------------------------------------
  await t.test('9. Cloudflare Edge Worker: Anti-scanner bot rejection & exploit payload defense', async () => {
    // 9a. Scanner bot block (403)
    const reqBot = new Request('http://localhost:3000/api/status', {
      headers: {
        'User-Agent': 'sqlmap/1.0',
        'CF-Connecting-IP': '198.51.100.1'
      }
    });
    const resBot = await worker.fetch(reqBot);
    assert.equal(resBot.status, 403, 'Scanner bot must receive 403 Forbidden');

    // 9b. Exploit payload inspection (path traversal -> 400)
    const reqTraversal = new Request('http://localhost:3000/api/status?file=../../etc/passwd', {
      headers: {
        'User-Agent': 'Mozilla/5.0 Chrome/130',
        'CF-Connecting-IP': '198.51.100.2'
      }
    });
    const resTraversal = await worker.fetch(reqTraversal);
    assert.equal(resTraversal.status, 400, 'Exploit payload must receive 400 Bad Request');

    // 9c. Administrative routes blocked at Edge (403)
    const reqAdminEdge = new Request('http://localhost:3000/api/admin/metrics', {
      headers: {
        'User-Agent': 'Mozilla/5.0 Chrome/130',
        'CF-Connecting-IP': '198.51.100.3'
      }
    });
    const resAdminEdge = await worker.fetch(reqAdminEdge);
    assert.equal(resAdminEdge.status, 403, 'Administrative routes must be blocked at Edge');

    // 9d. Unauthorized API connection rejected (401)
    const reqUnauthorized = new Request('http://localhost:3000/api/status', {
      headers: {
        'User-Agent': 'Mozilla/5.0 Chrome/130',
        'CF-Connecting-IP': '198.51.100.4'
      }
    });
    const resUnauthorized = await worker.fetch(reqUnauthorized);
    assert.equal(resUnauthorized.status, 401, 'API request without valid token/origin must receive 401');

    // 9e. Authorized request passes through with security headers
    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = async () => new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
      const reqAuthorized = new Request('http://localhost:3000/api/status', {
        headers: {
          'User-Agent': 'Mozilla/5.0 Chrome/130',
          'CF-Connecting-IP': '198.51.100.5',
          'Origin': 'http://localhost:3000'
        }
      });
      const resAuthorized = await worker.fetch(reqAuthorized);
      assert.equal(resAuthorized.status, 200);
      assert.equal(resAuthorized.headers.get('X-Content-Type-Options'), 'nosniff');
      assert.equal(resAuthorized.headers.get('X-Frame-Options'), 'SAMEORIGIN');
      assert.equal(resAuthorized.headers.get('X-XSS-Protection'), '1; mode=block');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  // -------------------------------------------------------------------------
  // 10. Cloudflare Edge Worker: Sliding-window rate limiting on edge requests
  // -------------------------------------------------------------------------
  await t.test('10. Cloudflare Edge Worker: Sliding-window rate limiting on edge requests', async () => {
    const burstIp = '203.0.113.88';
    let blocked = false;

    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = async () => new Response(JSON.stringify({ ok: true }), { status: 200 });

      // Trigger burst limit (> 25 API requests in 10s)
      for (let i = 0; i < 30; i++) {
        const req = new Request('http://localhost:3000/api/status', {
          headers: {
            'User-Agent': 'Mozilla/5.0 Chrome/130',
            'CF-Connecting-IP': burstIp,
            'Origin': 'http://localhost:3000'
          }
        });
        const res = await worker.fetch(req);
        if (res.status === 429) {
          blocked = true;
          const body = await res.json();
          assert.equal(body.error, 'Too Many Requests');
          break;
        }
      }
      assert.equal(blocked, true, 'Edge burst rate limit must trigger 429 Too Many Requests');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
