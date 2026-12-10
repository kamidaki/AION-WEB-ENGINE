import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, '../../Código Fonte - Aion Web Port');
const toUrl = (rel) => 'file://' + path.join(SRC_ROOT, rel).replace(/\\/g, '/');

test('Phase 25: QuestNpcIndexService extracts ScriptDLL64 RTTI quest->NPC bindings and QuestMarkerResolver classifies !/?/mission/upcoming', async () => {
  const { extractQuestNpcIndexFromBuffer, getQuestNpcIndexForClient } = await import(toUrl('backend/vfs/QuestNpcIndexService.js'));
  const { resolveNpcQuestMarker, setQuestNpcIndexMap } = await import(toUrl('frontend/js/scene/QuestMarkerResolver.js'));

  const synthDll = Buffer.from([
    '.?AVCQElpis@QNSElpis@QNSQUEST_ID_1101@@',
    '.?AVCQMires@QNSMires@QNSQUEST_ID_1101@@',
    '.?AVCQWCherubimL_3_n@QNSWCherubimL_3_n@QNSQUEST_ID_Q1001@@',
    '.?AVCQKalio@QNSKalio@QNSQUEST_ID_Q1001@@'
  ].join('\0'), 'latin1');

  const parsed = extractQuestNpcIndexFromBuffer(synthDll);
  assert.deepEqual(parsed.byQuest['1101'], ['elpis', 'mires']);
  assert.equal(parsed.byQuest['1001'][0], 'kalio', 'Friendly talk NPC sorts ahead of monster trigger');

  // If real Aion Classic 5.0 client exists on disk, verify live ScriptDLL64 extraction (>4000 quests)
  if (fs.existsSync('D:\\GameForge\\Aion Classic 5.0\\bin64\\ScriptDLL64.dll')) {
    const live = getQuestNpcIndexForClient('D:\\GameForge\\Aion Classic 5.0');
    assert.equal(live.ok, true);
    assert.ok(live.questCount > 4000, `Expected >4000 quests from ScriptDLL64.dll, got ${live.questCount}`);
    assert.ok(live.byQuest['1101']?.includes('elpis'));
  }

  const qMap = setQuestNpcIndexMap(parsed.byQuest);
  const wasmMock = {
    lookupNpcById: (id) => (id === 203049 ? { name: 'Elpis', questAiName: 'Elpis' } : (id === 203057 ? { name: 'Mires' } : { name: 'Kalio' })),
    lookupQuestById: (id) => (id === 1001 ? { id, category1: 'mission', fMission: 1 } : { id, category1: 'important', fMission: 0 })
  };

  const elpisEnt = { objectId: 10, templateId: 203049, isNpc: true, isHostile: false, creatureType: 38 };
  const miresEnt = { objectId: 11, templateId: 203057, isNpc: true, isHostile: false, creatureType: 38 };
  const nearby = new Map([[1101, { questId: 1101, upcoming: false }]]);
  const activeEmpty = new Map();

  assert.equal(resolveNpcQuestMarker(elpisEnt, { nearbyQuests: nearby, activeQuests: activeEmpty, wasmClient: wasmMock, questNpcMap: qMap }), 'quest_important');
  assert.equal(resolveNpcQuestMarker(miresEnt, { nearbyQuests: nearby, activeQuests: activeEmpty, wasmClient: wasmMock, questNpcMap: qMap }), '');

  // Upcoming quest bit (1<<17) produces grey upcoming marker
  const nearbyUpcoming = new Map([[1101, { questId: 1101, upcoming: true }]]);
  assert.equal(resolveNpcQuestMarker(elpisEnt, { nearbyQuests: nearbyUpcoming, activeQuests: activeEmpty, wasmClient: wasmMock, questNpcMap: qMap }), 'quest_upcoming');

  // Active quest in REWARD status (4) gives turn-in marker to end NPC (Mires)
  const activeReward = new Map([[1101, { questId: 1101, status: 4 }]]);
  assert.equal(resolveNpcQuestMarker(miresEnt, { nearbyQuests: nearby, activeQuests: activeReward, wasmClient: wasmMock, questNpcMap: qMap }), 'reward');
});

test('Phase 25: Attack out-of-range backoff avoids TX flood, loot uses CM_START_LOOT action 0/1, inventory move uses 4 args & quickbar persists AWP1', async () => {
  const { inWorldHotkeyMethods } = await import(toUrl('frontend/js/ui/hud/InWorldHotkeyController.js'));
  const { inWorldCombatHudMethods } = await import(toUrl('frontend/js/ui/hud/InWorldCombatHud.js'));
  const { InventoryInteractionController } = await import(toUrl('frontend/js/ui/dialogs/InventoryInteractionController.js'));

  const sent = [];
  const ctx = {
    ...inWorldHotkeyMethods,
    ...inWorldCombatHudMethods,
    _quickbars: [[{ type: 'attack' }], [], []],
    _initQuickbarsState() {},
    _resolveQuickbarBankIndex: (b) => b,
    _refreshQuickbarSlots() {},
    protocol: {
      selectedChar: { objectId: 1, classId: 1 },
      playerStats: { attackSpeed: 1000, attackRange: 2.5 },
      selectedTarget: { objectId: 500, isNpc: true, isHostile: true, creatureType: 8, hpPercent: 100, x: 2, y: 0 },
      lootableCorpses: new Set([777]),
      inventoryItems: new Map([[901, { objectId: 901, templateId: 162000001, slot: 2 }]]),
      sendTargetSelect: (id) => sent.push(['target', id]),
      sendAttack: (id) => sent.push(['attack', id]),
      sendStartLoot: (id, act) => sent.push(['loot', id, act]),
      sendMoveItem: (...args) => sent.push(['move', ...args]),
      sendUiSettings: (type, bytes) => sent.push(['ui', type, new TextDecoder().decode(bytes)])
    },
    scene: {
      charPos: [0, 0, 0],
      localPlayerObjectId: 1,
      _remoteSnapshotState: new Map([
        [500, { wx: 2.0, wy: 0, wz: 0, hpPct: 100 }],
        [777, { wx: 2.4, wy: 0, wz: 0, hpPct: 0 }]
      ]),
      _lastRemoteEntities: [{ objectId: 777, isNpc: true, hpPercent: 0, x: 2.4, y: 0 }],
      faceWorldPoint() {},
      _syncImmediateMoveToServer() {},
      setPendingCombatIntent() {},
      clearPendingCombatIntent() {}
    }
  };

  // Rate-limit guard prevents rapid CM_ATTACK flood on consecutive SM_ATTACK_RESPONSE code=4
  ctx.startAutoAttack(500);
  const atkCount1 = sent.filter((s) => s[0] === 'attack').length;
  assert.equal(atkCount1, 1);
  ctx.handleAttackOutOfRange();
  ctx.handleAttackOutOfRange();
  ctx._tickAutoAttack(performance.now(), true);
  assert.equal(sent.filter((s) => s[0] === 'attack').length, 1, 'Out-of-range backoff must not immediately flood CM_ATTACK');
  ctx.handleAttackOutOfRange();
  ctx.handleAttackOutOfRange();
  assert.equal(ctx._autoAttackTargetId, 0, '4 consecutive out-of-range responses stop auto-attack loop cleanly');

  // Nearest lootable corpse sends CM_START_LOOT with action=0 (OPEN)
  ctx.protocol.selectedTarget = null;
  assert.equal(ctx._triggerNearestOrTargetLoot(), true);
  assert.ok(sent.some((s) => s[0] === 'loot' && s[1] === 777 && s[2] === 0), 'Loot sends CM_START_LOOT action=0');

  // Inventory slot swap passes exact 4 arguments (itemObjectId, sourceStorage=0, destStorage=0, slot=toIdx)
  const invCtrl = new InventoryInteractionController(ctx);
  invCtrl.swapInventorySlots(2, 7, ctx.protocol.inventoryItems.get(901));
  assert.deepEqual(sent.find((s) => s[0] === 'move'), ['move', 901, 0, 0, 7]);

  // Quickbar persistence encodes AWP1 payload into CM_UI_SETTINGS type 1
  ctx.saveQuickbarsToServer(true);
  const uiSaved = sent.find((s) => s[0] === 'ui');
  assert.ok(uiSaved && uiSaved[1] === 1 && uiSaved[2].startsWith('AWP1'), 'saveQuickbarsToServer emits AWP1 payload');

  // NpcTradeDialogs closes loot with action=1 and supports Warehouse Deposit tab
  const tradeSrc = fs.readFileSync(path.join(SRC_ROOT, 'frontend/js/ui/dialogs/NpcTradeDialogs.js'), 'utf8');
  assert.match(tradeSrc, /sendStartLoot\?\.\(lootEv\.targetObjectId, 1\)/);
  assert.match(tradeSrc, /sendMoveItem\?\.\(it\.objectId, 0, whType, -1\)/);
});
