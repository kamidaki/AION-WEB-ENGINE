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
  VDLL_OPCODES,
  VersionDllSessionState,
  WebCompatibilityAdapter,
  buildGlobalTradeBuyPayload,
  collectShardEndpoints,
  computeGlobalTradeListingPrice,
  computeGlobalTradeUnitMinimum,
  decodeAionLookShopList,
  decodeBrLobbyHud,
  decodeBrTemplateSync,
  decodeDaevaPassSync,
  decodeQunaBalancePacket,
  formatAionLookCountdown,
  getCapabilitiesForVersion,
  isOfficialLegacyHost,
  isOfficialLegacyIp,
  parseClientLaunchFlags,
  resolveEndpointHost,
  sanitizeBrNpcDialogTitle,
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

test('Phase 1 (Etapa 4) - Full Version.dll parity: GSID, capFlags, packet suppression, 0x1E2-0x1E5 codecs, SM_STATS_INFO 412B, raw wire & GlobalTrade unit price', async () => {
  // 1. GlobalTrade unit price math (globaltrade_fix.h)
  assert.equal(computeGlobalTradeUnitMinimum(200000, 3), 66667);
  assert.equal(computeGlobalTradeUnitMinimum(200000, 10), 20000);
  assert.equal(computeGlobalTradeListingPrice(66667, 3), 200001);

  // 2. CLI normalization (-lang:BRA -> -cc:2 and -probability2)
  const braFlags = parseClientLaunchFlags('Aion.bin -lang:BRA -cc:1 -probability -probability2 -classic');
  assert.equal(braFlags.cc, '2');
  assert.equal(braFlags.probability2, true);
  assert.equal(braFlags.classic, true);

  // 3. Session state: early GSID, Bard hiding on BR, global + BR suppression & rollback
  const ss = new VersionDllSessionState();
  ss.onVersionCheckServerId(1);
  assert.equal(ss.isBardClassVisible(), true);
  assert.equal(ss.shouldSuppressClientWireOpcode(0x0146), true); // Global Change Channel
  assert.equal(ss.shouldSuppressClientWireOpcode(0x01B0), true); // Global Aion Shop
  assert.equal(ss.shouldSuppressClientWireOpcode(0x018C), true); // Global DaevaPass Unlock Advanced
  assert.equal(ss.shouldSuppressClientWireOpcode(0x0134), false); // Broker allowed on GF
  assert.equal(ss.isWidgetAllowed('player_info_dialog', 'tabbtn_account_info'), false);
  assert.equal(ss.isWidgetAllowed('inventory_dialog', 'charge_btn'), false);
  assert.equal(ss.isWidgetAllowed('inventory_dialog', 'inv_to_coin'), true);
  assert.equal(ss.isDialogBlocked(0x17F), true); // Aion Today blocked globally
  assert.deepEqual(ss.getVisibleStartBarWidgets().length, 5);

  // Switch to Battle Royale (GSID 3 + capFlags 0x0F)
  ss.onVersionCheckServerId(3);
  assert.equal(ss.isBardClassVisible(), false);
  ss.applyServerCapabilities(0x0F);
  assert.equal(ss.freeFlyEnabled, true);
  assert.equal(ss.disableFollow, true);
  assert.equal(ss.isChatInputLocked(), true);
  assert.equal(ss.shouldSuppressClientWireOpcode(0x0134), true); // Broker blocked in BR
  assert.equal(ss.shouldSuppressClientWireOpcode(0x00E9), true); // Chat blocked in BR for non-staff
  assert.equal(ss.shouldSuppressClientWireOpcode(0x018F), false); // DaevaPass reward claim NEVER suppressed
  assert.equal(ss.isWidgetAllowed('inventory_dialog', 'inv_to_coin'), false);
  assert.deepEqual(ss.getVisibleStartBarWidgets(), ['default_devapass', 'default_aionlook', 'default_game_menu']);
  assert.equal(sanitizeBrNpcDialogTitle('Lost Academy Dokkaebi', true), 'Battle Royale');

  // Staff unlocks chat in BR
  ss.isStaff = true;
  assert.equal(ss.isChatInputLocked(), false);
  assert.equal(ss.shouldSuppressClientWireOpcode(0x00E9), false);

  // Reset restores GameForge cleanly
  ss.resetSession();
  ss.onVersionCheckServerId(1);
  assert.equal(ss.isBrServerActive, false);
  assert.equal(ss.isBardClassVisible(), true);
  assert.equal(ss.shouldSuppressClientWireOpcode(0x0134), false);

  // 4. Siel Hammer success scope
  assert.equal(ss.shouldSuppressSielHammerStopNotice(), false);
  ss.runInSielHammerSuccessScope(() => {
    assert.equal(ss.shouldSuppressSielHammerStopNotice(), true);
  });
  assert.equal(ss.shouldSuppressSielHammerStopNotice(), false);

  // 5. Binary codec tests: 0x1E2 (Aion Look), 0x1E3 (Template Sync), 0x1E4 (BR Lobby), 0x1E5 (Daeva Pass)
  const nameBytes = Buffer.from('Celestial Wings', 'utf8');
  const lookPayload = Buffer.alloc(9 + 20 + nameBytes.length);
  lookPayload[0] = 0; lookPayload[1] = 1; lookPayload[2] = 0x31; // GF/Remake capFlags
  lookPayload.writeUInt32LE(1800000000, 3);
  lookPayload.writeUInt16LE(1, 7);
  lookPayload.writeUInt32LE(5001, 9);
  lookPayload.writeUInt32LE(187000100, 13);
  lookPayload.writeUInt32LE(1, 17);
  lookPayload.writeUInt32LE(250, 21);
  lookPayload[25] = 1; lookPayload[26] = 2;
  lookPayload.writeUInt16LE(nameBytes.length, 27);
  nameBytes.copy(lookPayload, 29);
  const decLook = decodeAionLookShopList(encodeServerGameFrame(0x1E2, lookPayload));
  assert.equal(decLook.ok, true);
  assert.equal(decLook.capFlags, 0x31);
  assert.equal(decLook.items[0].name, 'Celestial Wings');
  assert.equal(formatAionLookCountdown(3665, true, 0), '1 hora 01 minuto e 05 segundos');
  assert.equal(ss.canSubmitAionLookPurchase(5001, 1, 1, 1000), true);
  assert.equal(ss.canSubmitAionLookPurchase(5001, 1, 1, 1150), false); // 300ms dedup
  assert.equal(ss.canSubmitAionLookPurchase(5001, 1, 1, 1400), true);

  // 0x1E3 Template Sync
  const itName = Buffer.from('Espada BR', 'utf8');
  const syncPayload = Buffer.alloc(3 + 45 + 2 + itName.length + 2);
  syncPayload[0] = 0x03; // reset + forceLv1
  syncPayload.writeUInt16LE(1, 1);
  syncPayload.writeUInt32LE(100000001, 3);
  syncPayload.writeUInt32LE(777001, 7);
  syncPayload[11] = 65;
  syncPayload.writeUInt16LE(220, 12);
  syncPayload.writeUInt16LE(260, 14);
  syncPayload[47] = 0; // bonusCount
  syncPayload.writeUInt16LE(itName.length, 48);
  itName.copy(syncPayload, 50);
  syncPayload.writeUInt16LE(0, 50 + itName.length);
  const decSync = decodeBrTemplateSync(encodeServerGameFrame(0x1E3, syncPayload));
  assert.equal(decSync.ok, true);
  assert.equal(decSync.forceItemLv1, true);
  assert.equal(decSync.items[0].minDamage, 220);
  ss.applyTemplateSyncPacket(decSync);
  assert.equal(ss.resolveSyncedItem(100000001).level, 1);
  assert.equal(ss.resolveStringOverride(777001), 'Espada BR');

  // 0x1E4 BR Lobby HUD
  const hudPayload = Buffer.alloc(18);
  hudPayload[0] = 1; hudPayload.writeUInt16LE(42, 1); hudPayload[3] = 1;
  hudPayload[4] = 12; hudPayload[5] = 20; hudPayload[6] = 1;
  const decHud = decodeBrLobbyHud(encodeServerGameFrame(0x1E4, hudPayload));
  assert.equal(decHud.ok, true);
  assert.equal(decHud.onlinePlayers, 42);
  assert.equal(decHud.counts[0], 12);

  // 0x1E5 Daeva Pass Standard-Only
  const dpTitle = Buffer.from('Missao Diaria\0', 'utf16le');
  const dpDesc = Buffer.from('Derrote 5 alvos\0', 'utf16le');
  const dpPayload = Buffer.alloc(1 + 2 + 40 + 2 + 44 + 2 + 17 + dpTitle.length + dpDesc.length);
  let dpOff = 0;
  dpPayload[dpOff++] = 1; // protoVer
  dpPayload.writeUInt16LE(1, dpOff); dpOff += 2;
  dpPayload.writeUInt32LE(202612, dpOff); dpPayload.writeUInt32LE(30, dpOff + 4); dpOff += 40;
  dpPayload.writeUInt16LE(1, dpOff); dpOff += 2;
  dpPayload.writeUInt32LE(1, dpOff); dpPayload.writeUInt32LE(202612, dpOff + 4); dpPayload.writeUInt32LE(1, dpOff + 8);
  dpPayload.writeUInt32LE(166000001, dpOff + 12); dpPayload.writeUInt32LE(5, dpOff + 16);
  dpPayload.writeUInt32LE(999999999, dpOff + 28); // Premium must be zeroed!
  dpOff += 44;
  dpPayload.writeUInt16LE(1, dpOff); dpOff += 2;
  dpPayload.writeUInt32LE(9001, dpOff); dpPayload.writeUInt32LE(202612, dpOff + 4);
  dpPayload[dpOff + 8] = 1; dpPayload.writeUInt32LE(5, dpOff + 9); dpPayload.writeUInt32LE(200, dpOff + 13);
  dpOff += 17;
  dpTitle.copy(dpPayload, dpOff); dpOff += dpTitle.length;
  dpDesc.copy(dpPayload, dpOff);
  const decDp = decodeDaevaPassSync(encodeServerGameFrame(0x1E5, dpPayload));
  assert.equal(decDp.ok, true);
  assert.equal(decDp.rewards[0].basicItem1, 166000001);
  assert.equal(decDp.rewards[0].unlockItem1, 0);
  assert.equal(decDp.missions[0].title, 'Missao Diaria');

  // 6. WASM full 412B SM_STATS_INFO decode + custom raw wire TX build (CM_USE_CHARGE_SKILL 0x492)
  const wasm = new CryEngineWasmClient();
  await wasm.init();
  wasm.resetGameNet();
  const baseKey = 0x2468ACE0;
  const encKey = ((baseKey ^ 0xCD92E451) + 0x3FF2CC87) >>> 0;
  const smKeyP = Buffer.alloc(4); smKeyP.writeUInt32LE(encKey, 0);
  wasm.gameDecryptServerPacket(encodeServerGameFrame(71, smKeyP, null));
  const srvKey = Buffer.alloc(8);
  srvKey.writeUInt32LE(baseKey >>> 0, 0);
  srvKey[4] = 0xa1; srvKey[5] = 0x6c; srvKey[6] = 0x54; srvKey[7] = 0x87;

  const stats412 = Buffer.alloc(412);
  stats412.writeUInt32LE(10001, 0);
  stats412.writeUInt16LE(115, 8);  // power
  stats412.writeUInt16LE(1, 32);   // level
  stats412.writeUInt32LE(1625, 68); stats412.writeUInt32LE(1625, 72); // hp
  stats412.writeUInt32LE(230, 76); stats412.writeUInt32LE(230, 80); // mp
  stats412.writeUInt16LE(4000, 84); stats412.writeUInt16LE(0, 86); // dp
  stats412.writeUInt32LE(60000, 96); stats412.writeUInt32LE(45000, 100); // fp
  stats412.writeUInt16LE(232, 106); // mainHandPAtk
  stats412.writeUInt16LE(1565, 110); // pdef
  stats412.writeUInt16LE(1162, 120); // aspeed
  stats412.writeUInt16LE(733, 122);  // evasion
  stats412.writeUInt16LE(1139, 124); // parry
  stats412.writeUInt16LE(1042, 126); // block
  stats412.writeUInt16LE(89, 128);   // mainHandPCrit
  stats412.writeUInt16LE(991, 132);  // mainHandPAcc
  stats412.writeUInt16LE(254, 138);  // mAcc
  stats412.writeUInt16LE(50, 140);   // mCrit
  stats412.writeFloatLE(1.0, 144);   // castSpeed
  stats412.writeUInt16LE(14, 148);   // concentration
  stats412.writeUInt32LE(4143, 212); // combatTalent!
  const stRes = wasm.gameDecryptServerPacket(encodeServerGameFrame(1, stats412, srvKey));
  assert.equal(stRes.ok, true);
  assert.equal(stRes.event?.type, 'SM_STATS_INFO');
  assert.equal(stRes.event?.combatTalent, 4143);
  assert.equal(stRes.event?.mainHandPAtk, 232);
  assert.equal(stRes.event?.parry, 1139);
  assert.equal(stRes.event?.block, 1042);
  assert.equal(stRes.event?.fp, 45000);
  assert.ok(stRes.plain && stRes.plain.byteLength === 417);

  // Raw wire TX build for CM_USE_CHARGE_SKILL (0x492)
  const chargeTx = wasm.gameBuildRawWire(VDLL_OPCODES.CM_USE_CHARGE_SKILL_WIRE, null);
  assert.equal(chargeTx.byteLength, 7);

  // Proxy allows target=br (:2132)
  const brProxy = new AionWsTcpProxy({ allowLoopbackTestPorts: false });
  assert.equal(brProxy.resolveTarget('/ws/aion?target=br').ok, true);
  assert.equal(brProxy.resolveTarget('/ws/aion?target=br').port, 2132);
  brProxy.closeAll();
});
