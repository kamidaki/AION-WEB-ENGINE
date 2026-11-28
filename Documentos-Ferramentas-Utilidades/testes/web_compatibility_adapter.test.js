// tests/web_compatibility_adapter.test.js
// Verifies Phase 7 adaptation of legitimate Version.dll compatibility fixes
// (ip_fix, multiserver_fix, quna_fix, globaltrade_fix, charge_fix, inventory_fix,
// hair_color_fix, siel_hammer_fix, harp_fix) natively in AION WEB ENGINE.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_WEB_CAPABILITIES_BY_VERSION,
  QUNA_WIRE_OPCODE,
  WebCompatibilityAdapter,
  buildGlobalTradeBuyPayload,
  collectShardEndpoints,
  decodeQunaBalancePacket,
  getCapabilitiesForVersion,
  isOfficialLegacyHost,
  isOfficialLegacyIp,
  parseClientLaunchFlags,
  resolveEndpointHost,
  sanitizeGameServerIp,
  selectGameServerEntry
} from '../../Código Fonte - Aion Web Port/frontend/js/net/WebCompatibilityAdapter.js';
import { AionWsTcpProxy } from '../../Código Fonte - Aion Web Port/backend/AionWsTcpProxy.js';
import { CryEngineWasmClient } from '../../Código Fonte - Aion Web Port/frontend/js/wasm/CryEngineWasmClient.js';
import { AionProtocolClient } from '../../Código Fonte - Aion Web Port/frontend/js/net/AionProtocolClient.js';

const STATIC_GAME_KEY = Buffer.from('nKO/WctQ0AVLbpzfBkS6NevDYT8ourG5CRlmdjyJ72aswx4EPq1UgZhFMXH?3iI9', 'ascii');

function encodeServerGameFrame(op, payload, sKey = null) {
  const wireOp = (((op + 0xC4) & 0xFFFF) ^ 0xD4) & 0xFFFF;
  const invOp = (~wireOp) & 0xFFFF;
  const body = Buffer.alloc(5 + payload.length);
  body.writeUInt16LE(wireOp, 0);
  body[2] = 0x65;
  body.writeUInt16LE(invOp, 3);
  payload.copy(body, 5);
  if (sKey) {
    body[0] ^= sKey[0];
    let prev = body[0];
    for (let i = 1; i < body.length; i++) {
      body[i] ^= STATIC_GAME_KEY[i & 63] ^ sKey[i & 7] ^ prev;
      prev = body[i];
    }
    const val = sKey.readBigUInt64LE(0) + BigInt(body.length);
    sKey.writeBigUInt64LE(val, 0);
  }
  return body;
}

test('Phase 7 - ip_fix & multiserver_fix Web adaptation preserves exact endpoints & security allowlist', () => {
  assert.equal(isOfficialLegacyIp('70.5.0.18'), true);
  assert.equal(isOfficialLegacyIp('79.110.83.115'), true);
  assert.equal(isOfficialLegacyIp('127.0.0.1'), false);
  assert.equal(isOfficialLegacyHost('login.plaync.co.kr'), true);
  assert.equal(isOfficialLegacyHost('eu.aion.gameforge.com'), true);
  assert.equal(isOfficialLegacyHost('evil.example.com'), false);

  assert.equal(resolveEndpointHost('login.aion.gameforge.com', { configuredHost: '192.168.1.50' }), '192.168.1.50');
  assert.equal(resolveEndpointHost('70.5.0.18', { configuredHost: '127.0.0.1' }), '127.0.0.1');
  assert.equal(resolveEndpointHost('127.0.0.2', { configuredHost: '127.0.0.1' }), '127.0.0.2');

  const servers = [
    { id: 1, ip: '70.5.0.18', port: 7777, curPlayers: 10, loadLevel: 1, online: true, charCount: 2 },
    { id: 2, ip: '127.0.0.1', port: 7778, curPlayers: 4, loadLevel: 0, online: true, charCount: 1 },
    { id: 3, ip: '127.0.0.1', port: 7779, curPlayers: 8, loadLevel: 1, online: true, charCount: 3 }
  ];

  // Multi-server routing must keep exact serverId and distinct port even on shared loopback IP
  const gs1 = selectGameServerEntry(servers, 1, { fallbackHost: '10.0.0.5' });
  const gs2 = selectGameServerEntry(servers, 2, { fallbackHost: '10.0.0.5' });
  const gs3 = selectGameServerEntry(servers, 3, { fallbackHost: '10.0.0.5' });

  assert.equal(gs1.id, 1);
  assert.equal(gs1.host, '10.0.0.5'); // Official IP rewritten to active LoginServer host
  assert.equal(gs1.port, 7777);

  assert.equal(gs2.id, 2);
  assert.equal(gs2.host, '127.0.0.1');
  assert.equal(gs2.port, 7778);

  assert.equal(gs3.id, 3);
  assert.equal(gs3.host, '127.0.0.1');
  assert.equal(gs3.port, 7779); // Never overwritten by gs2 or gs1

  const shards = collectShardEndpoints(servers, { fallbackHost: '127.0.0.1' });
  assert.deepEqual(
    shards.map((s) => `${s.host}:${s.port}`),
    ['127.0.0.1:7777', '127.0.0.1:7778', '127.0.0.1:7779']
  );

  // Proxy validates multi-shard ports (including 7779) while blocking unknown external IPs
  const strictProxy = new AionWsTcpProxy({ allowLoopbackTestPorts: false });
  assert.equal(strictProxy.resolveTarget('/ws/aion?target=game&port=7779').ok, true);
  assert.equal(strictProxy.resolveTarget('/ws/aion?target=login&host=login.ncsoft.com&port=2106').host, '127.0.0.1');
  const blocked = strictProxy.resolveTarget('/ws/aion?target=login&host=198.51.100.42&port=2106');
  assert.equal(blocked.ok, false);
  assert.equal(blocked.code, 'TARGET_NOT_ALLOWED');
  strictProxy.closeAll();
});

test('Phase 7 - Quna S 0x11B (wire 0x10B), GlobalTrade, Charge, Inventory, HairColor, SielHammer & Harp capabilities', async () => {
  // 1. Capabilities check
  const classicCaps = getCapabilitiesForVersion('Classic');
  assert.equal(classicCaps.quna.serverOpcode, 0x11B);
  assert.equal(classicCaps.quna.wireOpcode, QUNA_WIRE_OPCODE);
  assert.equal(classicCaps.globalTrade.splitBuyEnabled, true);
  assert.equal(classicCaps.chargeSkills.fireClientOpcode, 0x3E0);
  assert.equal(classicCaps.inventory.singleListLayout, true);
  assert.equal(classicCaps.inventory.maxSlots, 135);
  assert.equal(classicCaps.sielHammer.autoResetResultProgress, true);
  assert.equal(classicCaps.hairColor.specialHairColorUnlocked, true);
  assert.equal(classicCaps.harp.weaponType, 19);
  assert.equal(DEFAULT_WEB_CAPABILITIES_BY_VERSION.classic.harp.suffix, '_harp');

  // 2. GlobalTrade payload helper (15->19 byte delta = +4 byte U32 count)
  const gtPayload = buildGlobalTradeBuyPayload(9876543210n, 25, { splitBuyEnabled: true });
  assert.equal(gtPayload.byteLength, 12);
  const gtView = new DataView(gtPayload.buffer);
  assert.equal(gtView.getBigUint64(0, true), 9876543210n);
  assert.equal(gtView.getUint32(8, true), 25);

  // 3. CLI flag parser
  const parsedFlags = parseClientLaunchFlags('bin64\\Aion.bin -ip:127.0.0.1 -port:2106 -lang:BRA -cc:2 -dss -dce -probability -nowebshop');
  assert.equal(parsedFlags.ip, '127.0.0.1');
  assert.equal(parsedFlags.port, 2106);
  assert.equal(parsedFlags.lang, 'BRA');
  assert.equal(parsedFlags.cc, '2');
  assert.equal(parsedFlags.nowebshop, true);

  // 4. Quna raw wire decoder parity (quna_fix.h)
  const qunaPayload = Buffer.alloc(10);
  qunaPayload.writeUInt16LE(0x0001, 0);
  qunaPayload.writeBigUInt64LE(450000n, 2);
  const rawFrame = encodeServerGameFrame(0x11B, qunaPayload);
  assert.equal(rawFrame.readUInt16LE(0), QUNA_WIRE_OPCODE);

  const decodedRaw = decodeQunaBalancePacket(rawFrame, { isWire: true });
  assert.equal(decodedRaw.ok, true);
  assert.equal(decodedRaw.code, 1);
  assert.equal(decodedRaw.balance, '450000');

  // 5. Genuine C++ WASM decryption via CryEngineWasmClient + AionProtocolClient SM_QUNA_BALANCE
  const wasm = new CryEngineWasmClient();
  await wasm.init();
  wasm.resetGameNet();

  // First deliver SM_KEY (opcode 71 = 0x47) so WASM game cipher initializes identically to server
  const baseKey = 0x13572468;
  const encKey = ((baseKey ^ 0xCD92E451) + 0x3FF2CC87) >>> 0;
  const smKeyPayload = Buffer.alloc(4);
  smKeyPayload.writeUInt32LE(encKey, 0);
  const smKeyFrame = encodeServerGameFrame(71, smKeyPayload, null);
  const keyRes = wasm.gameDecryptServerPacket(smKeyFrame);
  assert.equal(keyRes.ok, true);
  assert.equal(keyRes.event?.type, 'SM_KEY');

  // Build server-encrypted S 0x11B with matching server rolling key
  const srvKey = Buffer.alloc(8);
  srvKey.writeUInt32LE(baseKey >>> 0, 0);
  srvKey[4] = 0xa1; srvKey[5] = 0x6c; srvKey[6] = 0x54; srvKey[7] = 0x87;

  const qunaRes = wasm.gameDecryptServerPacket(encodeServerGameFrame(0x11B, qunaPayload, srvKey));
  assert.equal(qunaRes.ok, true);
  assert.equal(qunaRes.event?.type, 'SM_QUNA_BALANCE');
  assert.equal(qunaRes.event?.paidQuna, '450000');
  assert.equal(qunaRes.event?.freeQuna, '0');

  // Wire into AionProtocolClient callback & state
  let callbackBalance = null;
  const proto = new AionProtocolClient(wasm, {
    onQunaBalance: (q) => { callbackBalance = q; }
  });
  wasm.resetGameNet();
  wasm.gameDecryptServerPacket(smKeyFrame);
  const srvKey2 = Buffer.alloc(8);
  srvKey2.writeUInt32LE(baseKey >>> 0, 0);
  srvKey2[4] = 0xa1; srvKey2[5] = 0x6c; srvKey2[6] = 0x54; srvKey2[7] = 0x87;
  proto._handleGamePacket(encodeServerGameFrame(0x11B, qunaPayload, srvKey2));
  assert.equal(callbackBalance?.paidQuna, '450000');
  assert.equal(proto.qunaBalance?.paidQuna, '450000');

  // 6. Sanitized game server IP helper
  assert.equal(sanitizeGameServerIp('0.0.0.0', '10.1.2.3'), '10.1.2.3');
  assert.equal(sanitizeGameServerIp('192.168.0.55', '127.0.0.1'), '192.168.0.55');

  // 7. Documentation reflects REA classification rather than purely obsolete stub
  const docText = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'documentacao', 'engenharia-reversa', 'VERSION_DLL.md'), 'utf8');
  assert.ok(docText.includes('1325a5fafcccd1e470b6b18c0cf18dfd70b310464b121ea403192ce757834da2'));
  assert.ok(docText.includes('WebCompatibilityAdapter.js'));
  assert.ok(docText.includes('ADAPTADO PARA WEB'));
});
