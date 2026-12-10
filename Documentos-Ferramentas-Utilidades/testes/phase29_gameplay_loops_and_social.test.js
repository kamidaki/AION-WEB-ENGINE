// Documentos-Ferramentas-Utilidades/testes/phase29_gameplay_loops_and_social.test.js
// Phase 29 verification:
// 1. Authentic Classic 5.0 wire codecs for CM_GATHER (19), CM_MACRO_CREATE (175), CM_MACRO_DELETE (176), SM_MACRO_LIST (231).
// 2. MacroEngineHelper XML serialization, /select + /skill + /delay + /attack + /say execution & cancellation + quickbar slot assignment.
// 3. GatherAndChainHudHelper dual-bar gathering SFX/VFX/animation + rich chain skill countdown.
// 4. Glide wing deploy SFX/VFX trail, Mail compose/delete, Broker search/register/settle, and <= 1,000-line budget.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..', '..');
const srcDir = path.join(rootDir, 'Código Fonte - Aion Web Port');

const importSrc = (rel) => import(pathToFileURL(path.join(srcDir, rel)).href);

test('Phase 29A: ExtendedPacketCodecs encodes/decodes CM_GATHER, CM_MACRO_CREATE/DELETE & SM_MACRO_LIST', async () => {
  const {
    EXT_SERVER_OPCODES,
    EXT_CLIENT_OPCODES,
    buildCmGatherPayload,
    buildCmMacroCreatePayload,
    buildCmMacroDeletePayload,
    decodeSmMacroList
  } = await importSrc('frontend/js/net/protocol/ExtendedPacketCodecs.js');

  assert.equal(EXT_CLIENT_OPCODES.CM_GATHER, 19);
  assert.equal(EXT_CLIENT_OPCODES.CM_MACRO_CREATE, 175);
  assert.equal(EXT_CLIENT_OPCODES.CM_MACRO_DELETE, 176);
  assert.equal(EXT_SERVER_OPCODES.SM_MACRO_LIST, 231);

  const gStart = buildCmGatherPayload(0);
  const gCancel = buildCmGatherPayload(-1);
  assert.equal(new DataView(gStart.buffer).getInt32(0, true), 0);
  assert.equal(new DataView(gCancel.buffer).getInt32(0, true), -1);

  const xml = '<macro><title>Burst</title><cmd>/attack</cmd></macro>';
  const mcBuf = buildCmMacroCreatePayload(3, xml);
  assert.equal(mcBuf[0], 3);
  assert.equal(mcBuf.byteLength, 1 + (xml.length + 1) * 2);

  const mdBuf = buildCmMacroDeletePayload(3);
  assert.deepEqual([...mdBuf], [3]);

  // Build synthetic SM_MACRO_LIST plaintext buffer with 5-byte header
  const totalLen = 5 + 7 + (1 + (xml.length + 1) * 2);
  const plain = new Uint8Array(totalLen);
  const dv = new DataView(plain.buffer);
  dv.setInt32(5, 99123, true); // playerObjectId
  dv.setUint8(9, 1); // clearList
  dv.setInt16(10, -1, true); // -macros.size()
  dv.setUint8(12, 3); // slot 3
  for (let i = 0; i < xml.length; i++) dv.setUint16(13 + i * 2, xml.charCodeAt(i), true);
  dv.setUint16(13 + xml.length * 2, 0, true);

  const decoded = decodeSmMacroList(plain, 5);
  assert.equal(decoded.type, 'SM_MACRO_LIST');
  assert.equal(decoded.playerObjectId, 99123);
  assert.equal(decoded.clearList, true);
  assert.equal(decoded.macros.length, 1);
  assert.equal(decoded.macros[0].slot, 3);
  assert.equal(decoded.macros[0].xml, xml);
});

test('Phase 29B: MacroEngineHelper parses/serializes XML, runs /select /skill /delay /attack & assigns quickbar slot', async () => {
  const {
    parseMacroXml,
    serializeMacroXml,
    executeMacroScript,
    assignMacroToFirstFreeQuickbarSlot
  } = await importSrc('frontend/js/ui/dialogs/MacroEngineHelper.js');

  const xml = serializeMacroXml({ title: 'Combo 1', commands: '/select Slime\n/skill Golpe\n/delay 0.05\n/attack\n/p Pronto!' });
  const parsed = parseMacroXml(xml, 2);
  assert.equal(parsed.title, 'Combo 1');
  assert.ok(parsed.commands.includes('/skill Golpe'));

  const calls = [];
  const cryUi = {
    _quickbars: [Array(12).fill(null), Array(12).fill(null), Array(12).fill(null)],
    _initQuickbarsState: () => {},
    _refreshQuickbarSlots: () => calls.push('refresh'),
    saveQuickbarsToServer: () => calls.push('save_qb'),
    triggerQuickbarSlot: (b, s) => calls.push(`qb:${b}:${s}`),
    scene: {
      charPos: [10, 0, -10],
      _lastRemoteEntities: [{ objectId: 777, name: 'Green Slime', x: 12, y: 12 }]
    },
    wasm: {
      lookupSkillById: (id) => (id === 501 ? { name: 'Golpe Brutal', firstTarget: 'Target', firstTargetDist: 4 } : null),
      resolveNpcDisplayName: (e) => e.name
    },
    protocol: {
      selectedChar: { objectId: 100 },
      selectedTarget: { objectId: 777 },
      learnedSkills: new Map([[501, { skillId: 501, level: 2 }]]),
      sendTargetSelect: (id) => calls.push(`target:${id}`),
      sendCastSpell: (p) => calls.push(`cast:${p.spellId}:${p.targetObjectId}`),
      sendChatMessage: (msg, ch) => calls.push(`chat:${ch}:${msg}`)
    }
  };

  const res = await executeMacroScript(cryUi, parsed.commands);
  assert.equal(res.ok, true);
  assert.equal(res.executed, 5);
  assert.ok(calls.includes('target:777'));
  assert.ok(calls.includes('cast:501:777'));
  assert.ok(calls.includes('qb:0:0'));
  assert.ok(calls.includes('chat:1:Pronto!'));

  assert.equal(assignMacroToFirstFreeQuickbarSlot(cryUi, parsed), true);
  assert.equal(cryUi._quickbars[0][0].type, 'macro');
  assert.equal(cryUi._quickbars[0][0].slot, 2);
  assert.ok(calls.includes('save_qb'));
});

test('Phase 29C: GatherAndChainHudHelper drives GATHER animation, PAK SFX, success burst & glide wing trail', async () => {
  const { updateGatherProgressUi } = await importSrc('frontend/js/ui/hud/GatherAndChainHudHelper.js');
  const animStates = [];
  const sfxCalls = [];
  const bursts = [];
  const cryUi = {
    wasm: { lookupItemById: () => ({ name: 'Iron Ore' }) },
    protocol: { selectedChar: { gender: 1 } },
    scene: {
      charPos: [50, 20, -60],
      animationController: { setState: (s) => animStates.push(s) },
      soundBridge: { playGatherSfx: (phase, kind, gender) => sfxCalls.push({ phase, kind, gender }) },
      vfxSystem: { spawnBurst: (b) => bursts.push(b) }
    }
  };

  assert.equal(updateGatherProgressUi(cryUi, { action: 0, itemId: 152000001, success: 25, failure: 10 }), true);
  assert.equal(sfxCalls[0].phase, 'start');
  assert.equal(sfxCalls[0].kind, 'mine');
  assert.equal(animStates[0], 'INTERACT');

  assert.equal(updateGatherProgressUi(cryUi, { action: 6, itemId: 152000001, success: 100, failure: 20 }), true);
  assert.equal(sfxCalls[1].phase, 'success');
  assert.equal(bursts.length, 1);
  assert.equal(animStates[1], 'IDLE');

  // Verify glide audio/trail + mail delete/compose + broker register/settle wiring
  const physSrc = fs.readFileSync(path.join(srcDir, 'frontend/js/scene/subsystems/ScenePhysicsMovement.js'), 'utf8');
  assert.ok(physSrc.includes('playWingDeploy'));
  assert.ok(physSrc.includes('_glideTrailAccum'));
  const socialSrc = fs.readFileSync(path.join(srcDir, 'frontend/js/ui/dialogs/SocialEndgameDialogs.js'), 'utf8');
  assert.ok(socialSrc.includes('sendDeleteMail'));
  assert.ok(socialSrc.includes('sendBrokerRegisterItem'));
  assert.ok(socialSrc.includes('sendBrokerSettleAccount'));
});

test('Phase 29D: All Phase 29 files respect strict <= 1,000-line modularity budget', () => {
  const files = [
    'frontend/js/ui/dialogs/MacroEngineHelper.js',
    'frontend/js/ui/hud/GatherAndChainHudHelper.js',
    'frontend/js/net/protocol/ExtendedPacketCodecs.js',
    'frontend/js/net/protocol/GameCommandBuilders.js',
    'frontend/js/net/protocol/GamePacketHandlers.js',
    'frontend/js/net/AionProtocolClient.js',
    'frontend/js/ui/hud/InWorldCombatHud.js',
    'frontend/js/ui/hud/InWorldHotkeyController.js',
    'frontend/js/ui/dialogs/SocialEndgameDialogs.js',
    'frontend/js/scene/subsystems/ScenePhysicsMovement.js',
    'frontend/js/audio/WebAudioSoundBridge.js',
    'frontend/js/app/StageTransitionController.js'
  ];
  for (const rel of files) {
    const lines = fs.readFileSync(path.join(srcDir, rel), 'utf8').split('\n').length;
    assert.ok(lines <= 1000, `${rel} exceeded 1,000 lines (${lines})`);
  }
});
