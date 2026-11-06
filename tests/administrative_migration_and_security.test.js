// tests/administrative_migration_and_security.test.js
// Enterprise Test Suite: Admin Migration, Device Limit, Safe Disconnect, and Network Isolation
// Lost Academy Group — Verification Gate (Argon & Harness Standard)

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { sessionManager } from '../server/SessionManager.js';
import { aionHostEngine } from '../server/AionHostEngine.js';
import { geoIPService } from '../server/GeoIPService.js';
import { securityShield } from '../server/SecurityShield.js';
import server, { startServerWithAutoPort } from '../server/server.js';

test('Administrative Centralization, Session Governance & Network Security Suite', async (t) => {
  const origMaxPlayers = sessionManager.maxPlayers;
  const origMaxSessionsPerDev = sessionManager.maxSessionsPerDevice;

  t.after(() => {
    sessionManager.maxPlayers = origMaxPlayers;
    sessionManager.maxSessionsPerDevice = origMaxSessionsPerDev;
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
      aionHostEngine
    );

    assert.equal(disconnectRes.ok, true, 'Safe disconnect must be confirmed by GameServer/HostEngine');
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
    const { setAdmissionsLocked, isAdmissionsLocked } = await import('../server/server.js');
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
      aionHostEngine
    );

    assert.equal(result.ok, true);
    assert.equal(result.disconnectedCount, 2);
    assert.equal(sessionManager.getActiveSessionsCount(), 0);
    assert.equal(sessionManager.getQueueCount(), 0);
  });
});
