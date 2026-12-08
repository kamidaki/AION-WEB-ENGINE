// tests/session_security.test.js
// Automated Acceptance Test Suite for MMORPG Strict Single-Session Policy

import test from 'node:test';
import assert from 'node:assert/strict';
import { SessionManager } from '../../Código Fonte - Aion Web Port/backend/SessionManager.js';

test('MMORPG Strict Single-Session Security Suite', async (t) => {
  const sm = new SessionManager({ leaseDurationMs: 500 }); // Fast lease for test

  await t.test('1. First tab can successfully acquire exclusive session', () => {
    const res = sm.acquireSession('player_alice', 'tab_instance_1');
    assert.equal(res.ok, true);
    assert.equal(res.reconnected, false);
    assert.ok(res.session.sessionId);
    assert.equal(res.session.accountId, 'player_alice');
    assert.equal(res.session.clientInstanceId, 'tab_instance_1');
  });

  await t.test('2. Second tab for same account is rejected with ERR_SESSION_ALREADY_ACTIVE (409 Conflict)', () => {
    const res = sm.acquireSession('player_alice', 'tab_instance_2');
    assert.equal(res.ok, false);
    assert.equal(res.code, 'ERR_SESSION_ALREADY_ACTIVE');
    assert.ok(res.activeSession);
    assert.equal(res.activeSession.clientInstanceId, 'tab_instance_1');
    assert.ok(res.activeSession.remainingLeaseMs > 0);
  });

  await t.test('3. Same tab refreshing with identical clientInstanceId is accepted as reconnected', () => {
    const res = sm.acquireSession('player_alice', 'tab_instance_1');
    assert.equal(res.ok, true);
    assert.equal(res.reconnected, true);
  });

  await t.test('4. Heartbeat renews lease for active session', () => {
    const status = sm.getSessionStatus('player_alice');
    assert.equal(status.active, true);
    const hbRes = sm.renewHeartbeat(status.sessionId);
    assert.equal(hbRes.ok, true);
    assert.equal(hbRes.leaseExpiresInMs, 500);
  });

  await t.test('5. Heartbeat with non-existent or forged sessionId is rejected', () => {
    const hbRes = sm.renewHeartbeat('forged-uuid-0000');
    assert.equal(hbRes.ok, false);
    assert.equal(hbRes.code, 'ERR_SESSION_NOT_FOUND');
  });

  await t.test('6. Graceful release of session frees exclusive lock', () => {
    const status = sm.getSessionStatus('player_alice');
    const relRes = sm.releaseSession(status.sessionId);
    assert.equal(relRes.ok, true);

    const postStatus = sm.getSessionStatus('player_alice');
    assert.equal(postStatus.active, false);
  });

  await t.test('7. Second tab can now acquire exclusive session after first tab released', () => {
    const res = sm.acquireSession('player_alice', 'tab_instance_2');
    assert.equal(res.ok, true);
    assert.equal(res.session.clientInstanceId, 'tab_instance_2');
  });

  await t.test('8. Force session takeover revokes old session and grants new lock to new tab', () => {
    const revokeRes = sm.forceRevokeSession('player_alice');
    assert.equal(revokeRes.ok, true);
    assert.ok(revokeRes.revokedSessionId);

    const newRes = sm.acquireSession('player_alice', 'tab_instance_3');
    assert.equal(newRes.ok, true);
    assert.equal(newRes.session.clientInstanceId, 'tab_instance_3');
  });

  await t.test('9. Abandoned session expires automatically after lease duration passes', async () => {
    // Wait 600ms (lease is 500ms)
    await new Promise(r => setTimeout(r, 600));

    const status = sm.getSessionStatus('player_alice');
    assert.equal(status.active, false);

    // Another tab can acquire cleanly without error
    const res = sm.acquireSession('player_alice', 'tab_instance_4');
    assert.equal(res.ok, true);
    assert.equal(res.session.clientInstanceId, 'tab_instance_4');
  });

  sm.close();
});
