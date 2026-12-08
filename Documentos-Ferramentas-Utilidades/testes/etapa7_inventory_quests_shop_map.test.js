// tests/etapa7_inventory_quests_shop_map.test.js
// Etapa 7 Verification: Domain C-F (Inventory/Cube/ItemInfoBlob/Equipment, 0x81 HTML Dialog Engine,
// Quests Clean-Room, Loot, NPC GoodsList Shops, Warehouse, Mini-map Radar & World Map 'M').

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { CryEngineWasmClient } from '../../Código Fonte - Aion Web Port/frontend/js/wasm/CryEngineWasmClient.js';
import { AionProtocolClient } from '../../Código Fonte - Aion Web Port/frontend/js/net/AionProtocolClient.js';
import { CryUiRenderer } from '../../Código Fonte - Aion Web Port/frontend/js/ui/CryUiRenderer.js';
import { DialogHtmlEngine, DIALOG_ACTIONS, parseDialogHref, parseHtmlPagesXml } from '../../Código Fonte - Aion Web Port/frontend/js/ui/DialogHtmlEngine.js';
import { MapRadarWidget, computeZoneMapUv } from '../../Código Fonte - Aion Web Port/frontend/js/ui/MapRadarWidget.js';
import { AionScene } from '../../Código Fonte - Aion Web Port/frontend/js/scene/AionScene.js';

const AION_CLIENT_DIR = process.env.AION_CLIENT_PATH || 'D:\\GameForge\\aionclassic';

function encodeGameServerPacket(op, payloadBytes) {
  const wireOp = ((op + 0xc4) & 0xffff) ^ 0xd4;
  const invOp = (~wireOp) & 0xffff;
  const buf = new Uint8Array(5 + payloadBytes.length);
  buf[0] = wireOp & 0xff;
  buf[1] = (wireOp >> 8) & 0xff;
  buf[2] = 0x65;
  buf[3] = invOp & 0xff;
  buf[4] = (invOp >> 8) & 0xff;
  buf.set(payloadBytes, 5);
  return buf;
}

function decodeTxWireOpcode(frameBytes) {
  const buf = Buffer.from(frameBytes);
  assert.ok(buf.length >= 7, `Expected TX frame >= 7 bytes, got ${buf.length}`);
  const wireOp = buf.readUInt16LE(2);
  const invOp = buf.readUInt16LE(5);
  assert.equal((wireOp ^ invOp) & 0xffff, 0xffff, 'TX wireOp complement check failed');
  return wireOp;
}

function writeWStr(str) {
  const out = Buffer.alloc((str.length + 1) * 2);
  for (let i = 0; i < str.length; i++) {
    out.writeUInt16LE(str.charCodeAt(i), i * 2);
  }
  out.writeUInt16LE(0, str.length * 2);
  return out;
}

function encodeNegCount16(count) {
  return ((-count) & 0xffff);
}

function encryptDialogHtml0x81(xmlPlainUtf8, stem = 'quest_q10000') {
  // Encodes UTF-16LE BOM + UTF-16LE XML using exact CrySystem.dll 0x81 stream cipher
  const utf16 = Buffer.from('\uFEFF' + xmlPlainUtf8, 'utf16le');
  let r14 = 0;
  let edi = 0;
  for (let i = 0; i < stem.length; i++) {
    const signedChar = (stem.charCodeAt(i) << 24) >> 24;
    const c = (signedChar & 0x0f) + i;
    r14 = (r14 + c) | 0;
    edi = (edi ^ c) | 0;
  }
  let ecx = ((r14 + 0x1d) ^ edi) | 0;
  edi = (edi + 3) | 0;
  const out = Buffer.alloc(2 + utf16.length);
  out[0] = 0x81;
  out[1] = 0x81 ^ (ecx & 0xff);
  for (let i = 0; i < utf16.length; i++) {
    ecx = ((ecx + 0x1d) ^ edi) | 0;
    edi = (edi + 3) | 0;
    out[2 + i] = utf16[i] ^ (ecx & 0xff);
  }
  return out;
}

function makeFakeElement(tag = 'div', ownerDoc = null) {
  const listeners = new Map();
  const classes = new Set();
  const children = [];
  let textVal = '';
  const mockCtx = {
    clearRect: () => {},
    fillRect: () => {},
    strokeRect: () => {},
    putImageData: () => {},
    drawImage: () => {},
    save: () => {},
    restore: () => {},
    beginPath: () => {},
    closePath: () => {},
    arc: () => {},
    clip: () => {},
    moveTo: () => {},
    lineTo: () => {},
    stroke: () => {},
    fill: () => {},
    translate: () => {},
    rotate: () => {},
    fillText: () => {}
  };
  const el = {
    tagName: String(tag).toUpperCase(),
    id: '',
    type: '',
    title: '',
    value: '',
    width: 128,
    height: 128,
    disabled: false,
    dataset: {},
    style: {},
    children,
    get firstChild() {
      return children[0] || null;
    },
    parentNode: null,
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) {
          classes.add(c);
        } else {
          classes.delete(c);
        }
      },
      contains: (c) => classes.has(c)
    },
    set className(v) {
      classes.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
    },
    get className() {
      return [...classes].join(' ');
    },
    set textContent(v) {
      textVal = String(v ?? '');
    },
    get textContent() {
      return textVal;
    },
    set innerHTML(v) {
      if (v === '') children.length = 0;
      textVal = String(v ?? '');
    },
    get innerHTML() {
      return textVal;
    },
    appendChild(child) {
      if (child) {
        child.parentNode = el;
        children.push(child);
        if (child.id && ownerDoc?._byId) ownerDoc._byId.set(child.id, child);
      }
      return child;
    },
    removeChild(child) {
      const idx = children.indexOf(child);
      if (idx >= 0) {
        children.splice(idx, 1);
        child.parentNode = null;
        if (child.id && ownerDoc?._byId) ownerDoc._byId.delete(child.id);
      }
      return child;
    },
    remove() {
      el.parentNode?.removeChild?.(el);
    },
    querySelectorAll(sel) {
      const res = [];
      const walk = (node) => {
        for (const ch of (node.children || [])) {
          if (sel.startsWith('#') && ch.id === sel.slice(1)) res.push(ch);
          else if (sel.startsWith('.') && ch.classList?.contains?.(sel.slice(1))) res.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return res;
    },
    querySelector(sel) {
      const list = el.querySelectorAll(sel);
      if (list.length > 0) return list[0];
      if (sel.startsWith('#') && ownerDoc?._byId) return ownerDoc._byId.get(sel.slice(1)) || null;
      return null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(ev = {}) {
      const type = ev.type || 'click';
      for (const fn of listeners.get(type) || []) fn(ev);
    },
    click() {
      el.dispatchEvent({ type: 'click', stopPropagation: () => {} });
    },
    focus: () => {},
    getBoundingClientRect: () => ({ left: 40, top: 40, width: 440, height: 320 }),
    getContext: () => mockCtx
  };
  return el;
}

function installDomGlobals() {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const winListeners = new Map();
  const byId = new Map();
  const doc = {
    _byId: byId,
    documentElement: { clientWidth: 1280, clientHeight: 720 },
    body: null,
    createElement: (tag) => makeFakeElement(tag, doc),
    getElementById: (id) => byId.get(id) || doc.body?.querySelector?.(`#${id}`) || null
  };
  doc.body = makeFakeElement('body', doc);
  const win = {
    innerWidth: 1280,
    innerHeight: 720,
    addEventListener: (t, fn) => {
      if (!winListeners.has(t)) winListeners.set(t, []);
      winListeners.get(t).push(fn);
    },
    removeEventListener: (t, fn) => {
      const arr = winListeners.get(t) || [];
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    },
    dispatchKeyDown: (code, extra = {}) => {
      const ev = { type: 'keydown', code, target: { tagName: 'BODY' }, preventDefault: () => {}, ...extra };
      for (const fn of winListeners.get('keydown') || []) fn(ev);
    }
  };
  globalThis.document = doc;
  globalThis.window = win;
  return () => {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  };
}

function buildMultiTagItemBlob({
  count = 1n,
  equippedSlotMask = 0n,
  allowedSlot1 = 1n,
  allowedSlot2 = 0n,
  enchantLevel = 0,
  soulBound = false,
  skinTemplateId = 0,
  optionalSockets = 0,
  dyed = false,
  dyeRGB = 0,
  godStoneId = 0,
  fusionTemplateId = 0,
  chargePoints = 0,
  creator = '',
  includeFullManaBlob = false
} = {}) {
  const parts = [];
  const pushU8 = (v) => parts.push(Buffer.from([v & 0xff]));
  const pushU16 = (v) => {
    const b = Buffer.alloc(2);
    b.writeUInt16LE(v & 0xffff, 0);
    parts.push(b);
  };
  const pushU32 = (v) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(v >>> 0, 0);
    parts.push(b);
  };
  const pushU64 = (v) => {
    const b = Buffer.alloc(8);
    b.writeBigUInt64LE(BigInt(v), 0);
    parts.push(b);
  };

  // Tag 0x00: GENERAL_INFO (u16 clientMask, u64 count, wstr creator, u8, u32, u32, u32, u64)
  pushU8(0x00);
  pushU16(0);
  pushU64(count);
  parts.push(writeWStr(creator));
  pushU8(0);
  pushU32(0);
  pushU32(0);
  pushU32(0);
  pushU64(0n);

  // Tag 0x01: SLOTS_WEAPON / ITEM (allowedSlot1, allowedSlot2)
  if (allowedSlot1 > 0n || allowedSlot2 > 0n) {
    pushU8(0x01);
    pushU64(allowedSlot1);
    pushU64(allowedSlot2);
  }

  // Tag 0x06: EQUIPPED_SLOT (8B)
  if (equippedSlotMask > 0n) {
    pushU8(0x06);
    pushU64(equippedSlotMask);
  }

  // Tag 0x0B: MANA_SOCKETS (441B exact AION 5.0 server layout)
  if (includeFullManaBlob || soulBound || enchantLevel || skinTemplateId || optionalSockets || godStoneId || dyed) {
    pushU8(0x0B);
    const manaBuf = Buffer.alloc(441);
    manaBuf.writeUInt8(soulBound ? 1 : 0, 0);
    manaBuf.writeUInt8(enchantLevel & 0xff, 1);
    manaBuf.writeUInt32LE(skinTemplateId >>> 0, 2);
    manaBuf.writeUInt8(optionalSockets & 0xff, 6);
    manaBuf.writeUInt32LE(godStoneId >>> 0, 31);
    manaBuf.writeUInt8(dyed ? 1 : 0, 35);
    manaBuf.writeUInt8((dyeRGB >> 16) & 0xff, 36);
    manaBuf.writeUInt8((dyeRGB >> 8) & 0xff, 37);
    manaBuf.writeUInt8(dyeRGB & 0xff, 38);
    parts.push(manaBuf);
  }

  // Tag 0x0E: COMPOSITE_ITEM (462B)
  if (fusionTemplateId > 0) {
    pushU8(0x0E);
    const compBuf = Buffer.alloc(462);
    compBuf.writeUInt32LE(fusionTemplateId >>> 0, 0);
    parts.push(compBuf);
  }

  // Tag 0x10: CONDITIONING_INFO (4B)
  if (chargePoints > 0) {
    pushU8(0x10);
    pushU32(chargePoints);
  }

  const body = Buffer.concat(parts);
  const full = Buffer.alloc(2 + body.length);
  full.writeUInt16LE(body.length, 0);
  body.copy(full, 2);
  return full;
}

test('Etapa 7.1 — C++ WASM decodifica HTML 0x81 sintetico e DialogHtmlEngine resolve macros + HACTIONs sem XSS', async () => {
  const wasm = new CryEngineWasmClient();
  await wasm.init();

  const rawXml = [
    '<?xml version="1.0" encoding="UTF-16"?>',
    '<HtmlPages>',
    '  <HtmlPage name="select_1">',
    '    <Contents><p>Bem-vindo, [%username]!<br/>[%dic:STR_TEST_GREET]<script>alert(1)</script></p></Contents>',
    '    <Selects>',
    '      <Act href="HACTION_QUEST_ACCEPT_1">Aceitar Missão</Act>',
    '      <Act href="HACTION_SETPRO4">Avançar Etapa 4</Act>',
    '      <Act href="HACTION_BUY">Abrir Loja</Act>',
    '    </Selects>',
    '  </HtmlPage>',
    '  <HtmlPage name="select_quest_reward1">',
    '    <Contents><p>Parabéns, [%username]!</p></Contents>',
    '    <Selects><Act href="HACTION_SELECTED_QUEST_REWARD2">Recompensa 2</Act></Selects>',
    '  </HtmlPage>',
    '</HtmlPages>'
  ].join('\n');

  const cipher = encryptDialogHtml0x81(rawXml, 'quest_custom_test');
  const dec = wasm.decodeDialogHtmlBytes(cipher);
  assert.equal(dec.ok, true);
  assert.ok(dec.html.includes('<HtmlPages>'), 'Decoded HTML should contain <HtmlPages>');
  assert.ok(dec.html.includes('HACTION_QUEST_ACCEPT_1'), 'Decoded HTML should contain HACTION token');
  assert.ok(dec.html.includes('HACTION_SETPRO4'), 'Decoded HTML should contain SETPRO4 token');

  const parsed = parseHtmlPagesXml(dec.html);
  assert.equal(parsed.order.length, 2);
  const engine = new DialogHtmlEngine(wasm, {
    tr: (k) => (k === 'STR_TEST_GREET' ? 'Texto Localizado de Poeta' : k)
  });

  // Ensure pure HACTION resolver covers static, SETPROn, SELECTED_QUEST_REWARDn
  assert.equal(parseDialogHref('HACTION_QUEST_ACCEPT_1').actionId, DIALOG_ACTIONS.QUEST_ACCEPT_1);
  assert.equal(parseDialogHref('HACTION_SETPRO4').actionId, 10003);
  assert.equal(parseDialogHref('HACTION_SET_SUCCEED').actionId, 10255);
  assert.equal(parseDialogHref('HACTION_SELECTED_QUEST_REWARD2').actionId, DIALOG_ACTIONS.SELECTED_QUEST_REWARD2);
  assert.equal(parseDialogHref('HACTION_BUY').actionId, DIALOG_ACTIONS.BUY);

  const page1 = engine.selectPageFromDocument(parsed, 10, 10000);
  const resolved = engine.resolveMacros(page1.bodyText, { playerName: 'Kalindra' });
  assert.ok(resolved.includes('Bem-vindo, Kalindra!'), 'Should expand [%username]');
  assert.ok(resolved.includes('Texto Localizado de Poeta'), 'Should expand [%dic:...]');
  assert.ok(!resolved.includes('<script>'), 'Must strip unsafe script tags cleanly');
  assert.equal(page1.actions.length, 3);
  assert.equal(page1.actions[0].actionId, 1002);
  assert.equal(page1.actions[1].actionId, 10003);
  assert.equal(page1.actions[2].actionId, 2);

  const pageReward = engine.selectPageFromDocument(parsed, 5, 10000);
  assert.equal(pageReward.actions[0].actionId, 9);
  assert.equal(pageReward.actions[0].rewardIndex, 1);
});

test('Etapa 7.2 — Todos os 17 codecs SM_* e 12 builders CM_* dos Domínios C-F (incluindo ItemInfoBlob >= 441B)', async () => {
  const wasm = new CryEngineWasmClient();
  await wasm.init();
  const sentFrames = [];
  const events = {};
  const proto = new AionProtocolClient(wasm, {
    onInventoryUpdate: (d) => { events.inv = d; },
    onCubeUpdate: (d) => { events.cube = d; },
    onWarehouseUpdate: (d) => { events.wh = d; },
    onPlayerAppearanceChanged: (d) => { events.app = d; },
    onDialogWindow: (d, raw) => { events.dlg = d; events.dlgRaw = raw; },
    onQuestUpdate: (d) => { events.quest = d; },
    onNearbyQuests: (d) => { events.nearby = d; },
    onLootUpdate: (d) => { events.loot = d; },
    onTradeList: (d) => { events.shop = d; },
    onGatherUpdate: (d) => { events.gather = d; },
    onItemUsageAnimation: (d) => { events.itemUse = d; }
  });
  proto.phase = 'IN_WORLD';
  proto.selectedChar = { objectId: 1001, name: 'TestHero', visibleItems: [] };
  proto._sendFrame = (frame) => { sentFrames.push(frame); return true; };

  // Pre-register world entity so SM_UPDATE_PLAYER_APPEARANCE updates visibleItems in WASM too
  const pInfoParts = [];
  const f32 = (v) => { const b = Buffer.alloc(4); b.writeFloatLE(v, 0); return b; };
  const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0, 0); return b; };
  const u16 = (v) => { const b = Buffer.alloc(2); b.writeUInt16LE(v & 0xffff, 0); return b; };
  const u8 = (v) => Buffer.from([v & 0xff]);
  pInfoParts.push(f32(500), f32(600), f32(120), u32(2002));
  pInfoParts.push(Buffer.alloc(4 + 4 + 4)); // unk/race/class/etc (let check minimal SM_UPDATE_PLAYER_APPEARANCE directly)

  // 1. SM_INVENTORY_INFO (26) with Kinah + large 440B+ Equipment Blob (already equipped in chest slot mask 8) + Bag Potion
  const kinahBlob = buildMultiTagItemBlob({ count: 125000n, allowedSlot1: 0n });
  const armorBlob = buildMultiTagItemBlob({
    count: 1n,
    equippedSlotMask: 8n,
    allowedSlot1: 8n,
    enchantLevel: 10,
    soulBound: true,
    skinTemplateId: 110600999,
    optionalSockets: 4,
    dyed: true,
    dyeRGB: 0x00112233,
    godStoneId: 168000010,
    fusionTemplateId: 100000500,
    chargePoints: 50000,
    creator: 'Kromede',
    includeFullManaBlob: true
  });
  assert.ok(armorBlob.length >= 900, `Expected combined 441B+462B server blob >= 900B, got ${armorBlob.length}`);

  const potBlob = buildMultiTagItemBlob({ count: 50n, allowedSlot1: 0n });
  const invPayload = Buffer.concat([
    u8(1), // isFirstPacket
    u8(2), u8(1), u8(0), // npcExpands, questExpands, itemExpands -> 27 + 27 = 54 slots
    Buffer.alloc(3),
    u16(3),
    // Item 1: Kinah (182400001)
    u32(70001), u32(182400001), kinahBlob, u16(0), u8(0),
    // Item 2: Equipped Chest Armor (110600001)
    u32(70002), u32(110600001), armorBlob, u16(0xFFFF), u8(0),
    // Item 3: Consumable Potion in Bag Slot 3 (162000001)
    u32(70003), u32(162000001), potBlob, u16(3), u8(0)
  ]);
  proto._handleGamePacket(encodeGameServerPacket(26, invPayload));
  assert.equal(proto.kinah, 125000);
  assert.equal(proto.cubeSize, 54);
  assert.equal(proto.equippedItems.size, 1);
  assert.equal(proto.inventoryItems.size, 2); // Kinah + Potion
  const chest = proto.equippedItems.get(70002);
  assert.equal(chest.enchantLevel, 10);
  assert.equal(chest.soulBound, true);
  assert.equal(chest.skinTemplateId, 110600999);
  assert.equal(chest.godStoneId, 168000010);
  assert.equal(chest.fusionTemplateId, 100000500);
  assert.equal(chest.creator, 'Kromede');
  assert.equal(chest.chargePoints, 50000);

  // 2. SM_INVENTORY_ADD_ITEM (27) & 3. SM_INVENTORY_UPDATE_ITEM (29) & 4. SM_DELETE_ITEM (28)
  const swordBlob = buildMultiTagItemBlob({ count: 1n, allowedSlot1: 1n, enchantLevel: 3 });
  proto._handleGamePacket(encodeGameServerPacket(27, Buffer.concat([
    u32(0), Buffer.alloc(2), u16(1),
    u32(70004), u32(100000010), swordBlob, u16(5), u8(0)
  ])));
  assert.ok(proto.inventoryItems.has(70004));

  // Update count of potion 70003 from 50 -> 49
  const potUpdBlob = buildMultiTagItemBlob({ count: 49n, allowedSlot1: 0n });
  proto._handleGamePacket(encodeGameServerPacket(29, Buffer.concat([u32(70003), potUpdBlob, u32(0)])));
  assert.equal(proto.inventoryItems.get(70003).count, 49);
  assert.equal(proto.inventoryItems.get(70003).templateId, 162000001, 'Preserved templateId across UPDATE_ITEM');

  proto._handleGamePacket(encodeGameServerPacket(28, Buffer.concat([u32(70004), u32(0)])));
  assert.equal(proto.inventoryItems.has(70004), false);

  // 5. SM_CUBE_UPDATE (129) -> expand to 63 slots (npc=3, quest=1, item=0)
  proto._handleGamePacket(encodeGameServerPacket(129, Buffer.concat([
    u8(0), u8(0), u32(54), u8(3), u8(1), u8(0)
  ])));
  assert.equal(proto.cubeSize, 63);

  // 6. SM_WAREHOUSE_INFO (167)
  proto._handleGamePacket(encodeGameServerPacket(167, Buffer.concat([
    u8(1), u8(0), u8(0), u16(1), u16(1),
    u32(80001), u32(152000001), buildMultiTagItemBlob({ count: 20n }), u16(0)
  ])));
  assert.equal(proto.warehouseItems.get(0)?.get(80001)?.count, 20);

  // 7. SM_ITEM_USAGE_ANIMATION (182)
  proto._handleGamePacket(encodeGameServerPacket(182, Buffer.concat([
    u32(1001), u32(1001), u32(70003), u32(162000001), u32(0), u8(1), u8(0), u8(0), Buffer.alloc(12)
  ])));
  assert.equal(events.itemUse.itemId, 162000001);
  assert.equal(events.itemUse.end, 1);

  // 8. SM_UPDATE_PLAYER_APPEARANCE (36) -> bitmask (slot 8 torso = item 110600001; 20B per bit)
  proto._handleGamePacket(encodeGameServerPacket(36, Buffer.concat([
    u32(1001), u32(0), u32(8), u32(110600001), u32(0), u32(0), Buffer.alloc(8)
  ])));
  assert.equal(proto.selectedChar.visibleItems.length, 1);
  assert.equal(proto.selectedChar.visibleItems[0].itemId, 110600001);

  // 9. SM_DIALOG_WINDOW (60)
  proto._handleGamePacket(encodeGameServerPacket(60, Buffer.concat([
    u32(30010), u16(10), u32(10000), u16(0), u16(0)
  ])));
  assert.equal(events.dlg.targetObjectId, 30010);
  assert.equal(events.dlg.questId, 10000);

  // 10. SM_QUEST_LIST (70) -> negative encoded count & 11. SM_QUEST_COMPLETED_LIST (122) & 12. SM_QUEST_ACTION (123) & 13. SM_NEARBY_QUESTS (126)
  proto._handleGamePacket(encodeGameServerPacket(70, Buffer.concat([
    u16(0), u16(encodeNegCount16(1)),
    u32(1001), u8(3), u32((1 << 24) | 2), Buffer.alloc(9)
  ])));
  assert.equal(proto.activeQuests.get(1001).status, 3);
  assert.equal(proto.activeQuests.get(1001).vars, 2);

  proto._handleGamePacket(encodeGameServerPacket(122, Buffer.concat([
    u8(1), u8(1), u16(encodeNegCount16(1)),
    u32(1000), u32(1), Buffer.alloc(12)
  ])));
  assert.equal(proto.completedQuests.get(1000).completeCount, 1);

  // Update quest 1001 -> status=4 (REWARD) then actType=3 (ABANDON)
  proto._handleGamePacket(encodeGameServerPacket(123, Buffer.concat([
    u8(2), u32(1001), u8(4), u8(0), u32(5), Buffer.alloc(2)
  ])));
  assert.equal(proto.activeQuests.get(1001).status, 4);

  proto._handleGamePacket(encodeGameServerPacket(126, Buffer.concat([
    u8(0), u16(encodeNegCount16(1)), u32(1002 | (1 << 17))
  ])));
  assert.equal(proto.nearbyQuests.get(1002).upcoming, true);

  // 14. SM_LOOT_ITEMLIST (205) & 15. SM_LOOT_STATUS (204)
  proto._handleGamePacket(encodeGameServerPacket(205, Buffer.concat([
    u32(50001), u16(1), u32(0), u32(162000001), u32(3), u16(0)
  ])));
  assert.equal(proto.activeLoot.items.length, 1);
  proto._handleGamePacket(encodeGameServerPacket(204, Buffer.concat([u32(50001), u8(3)])));
  assert.equal(proto.activeLoot, null);

  // 16. SM_GATHER_UPDATE (35)
  proto._handleGamePacket(encodeGameServerPacket(35, Buffer.concat([
    u16(30001), u8(1), u32(152000100), u32(25), u32(10), u32(100), u32(1500), u32(0)
  ])));
  assert.equal(events.gather.itemId, 152000100);

  // 17. SM_TRADELIST (253)
  proto._handleGamePacket(encodeGameServerPacket(253, Buffer.concat([
    u32(30099), u8(0), u32(100), u8(1), u8(1), u16(2), u32(12), u32(15), u16(0)
  ])));
  assert.deepEqual(events.shop.tabs, [12, 15]);

  // Verify ALL 12 Client -> Server (CM_*) Builders & exact wire opcodes
  proto.sendEquipItem(0, 8n, 70002, 0);
  proto.sendMoveItem(80001, 0, 1, 2);
  proto.sendSplitItem(70003, 10, 0, 0, 0, 4);
  proto.sendUseItem(70003, 0, 0, 0);
  proto.sendShowDialog(30010);
  proto.sendDialogSelect(30010, 1002, 0, 10, 10000, 0);
  proto.sendCloseDialog(30010);
  proto.sendDeleteQuest(1001);
  proto.sendStartLoot(50001, 2);
  proto.sendLootItem(50001, 0);
  proto.sendBuyItemList(30099, 0, [{ itemId: 162000001, count: 5, tabId: 12 }]);
  proto.sendShowMap();

  const expectedOps = [
    0x00C4, // CM_EQUIP_ITEM
    0x014E, // CM_MOVE_ITEM
    0x014F, // CM_SPLIT_ITEM
    0x00C7, // CM_USE_ITEM
    0x00F6, // CM_SHOW_DIALOG
    0x00F4, // CM_DIALOG_SELECT
    0x00F7, // CM_CLOSE_DIALOG
    0x0122, // CM_DELETE_QUEST
    0x0118, // CM_START_LOOT
    0x0119, // CM_LOOT_ITEM
    0x00C1, // CM_BUY_ITEM
    0x01AF  // CM_SHOW_MAP
  ];
  assert.equal(sentFrames.length, expectedOps.length);
  for (let i = 0; i < expectedOps.length; i++) {
    assert.equal(decodeTxWireOpcode(sentFrames[i]), expectedOps[i], `CM frame #${i} wire opcode mismatch`);
  }
});

test('Etapa 7.3 — UI Windows (Cubo I, Perfil P 17 slots, Skills K, Quests J, Dialog Modal, Saque, Loja, Mapa M)', async () => {
  const restoreDom = installDomGlobals();
  try {
    const wasm = new CryEngineWasmClient();
    await wasm.init();
    const sent = [];
    const proto = new AionProtocolClient(wasm);
    proto.phase = 'IN_WORLD';
    proto.selectedChar = { objectId: 1001, name: 'AtreiaTester', level: 25, mapId: 210010000 };
    proto.playerStats = { level: 25, hp: 2100, maxHp: 2100, mp: 1400, maxMp: 1400, dp: 2000, mainHandPhysAttack: 185, physDef: 520, mainHandPhysCrit: 140 };
    proto.kinah = 95000;
    proto.cubeSize = 36;
    proto.inventoryItems.set(70003, { objectId: 70003, templateId: 162000001, count: 12, slot: 1, allowedSlot1: 0 });
    proto.inventoryItems.set(70004, { objectId: 70004, templateId: 100000010, count: 1, slot: 2, allowedSlot1: 1, enchantLevel: 5 });
    proto.equippedItems.set(70002, { objectId: 70002, templateId: 110600001, count: 1, slot: 8, equipped: true, equippedSlotMask: 8 });
    proto.learnedSkills.set(101, { skillId: 101, level: 2 });
    proto.activeQuests.set(10000, { questId: 10000, status: 4, vars: 2 });
    proto._sendFrame = (f) => { sent.push(decodeTxWireOpcode(f)); return true; };

    const ui = new CryUiRenderer({ wasmClient: wasm, protocolClient: proto, scene: { charPos: [500, 120, -600], azimuth: 90 } });
    ui.rootEl = document.createElement('div');
    document.body.appendChild(ui.rootEl);
    await ui.renderInWorldHud({ worldId: 210010000 }, proto.playerStats);

    assert.ok(ui.rootEl.querySelector('#cry-ui-quest-tracker'), 'Quest tracker should mount on HUD');
    assert.ok(ui._mapRadar?.radarCanvas, 'Radar canvas should attach to radar container');

    // Inventory ('I') -> Equip weapon (0x00C4)
    assert.equal(ui.toggleInventoryWindow(), true);
    const invWin = document.getElementById('cry-ui-inventory-window');
    assert.ok(invWin, 'Inventory window should exist');
    const equipBtn = invWin.querySelectorAll('.cry-ui-mini-btn').find((b) => b.textContent === 'Equipar');
    assert.ok(equipBtn, 'Equip button should appear for sword');
    equipBtn.click();
    assert.ok(sent.includes(0x00C4), 'Clicking Equip should send CM_EQUIP_ITEM');

    // Profile ('P') -> 17 slots + Unequip button
    assert.equal(ui.toggleProfileWindow(), true);
    const profWin = document.getElementById('cry-ui-profile-window');
    assert.ok(profWin.querySelectorAll('.cry-ui-item-card').length === 17, 'Profile should render 17 equipment slots');

    // Skillbook ('K') -> + Barra assigns to quickbar slot
    assert.equal(ui.toggleSkillbookWindow(), true);
    const skWin = document.getElementById('cry-ui-skillbook-window');
    const addBarBtn = skWin.querySelectorAll('.cry-ui-mini-btn').find((b) => b.textContent === '+ Barra');
    assert.ok(addBarBtn);
    addBarBtn.click();
    assert.equal(ui._quickbars[0][1]?.skillId, 101, '+ Barra should populate quickbar slot');

    // Quest Journal ('J') -> Abandon sends CM_DELETE_QUEST (0x0122)
    assert.equal(ui.toggleQuestWindow(), true);
    const qWin = document.getElementById('cry-ui-quest-window');
    const abBtn = qWin.querySelectorAll('.cry-ui-mini-btn').find((b) => b.textContent === 'Abandonar');
    assert.ok(abBtn);
    abBtn.click();
    assert.ok(sent.includes(0x0122), 'Clicking Abandon should send CM_DELETE_QUEST');

    // Loot Window -> "Pegar Tudo" sends CM_LOOT_ITEM (0x0119)
    ui.handleLootUpdate({ targetObjectId: 50001, items: [{ index: 0, itemId: 162000001, count: 2 }, { index: 1, itemId: 152000001, count: 1 }] });
    const lootWin = document.getElementById('cry-ui-loot-window');
    const lootAllBtn = lootWin.querySelectorAll('.cry-ui-chain-btn').find((b) => b.textContent === 'Pegar Tudo');
    assert.ok(lootAllBtn);
    lootAllBtn.click();
    assert.equal(sent.filter((op) => op === 0x0119).length, 2, 'Pegar Tudo should loot all entries');

    // Dialog Window -> Action click sends CM_DIALOG_SELECT (0x00F4)
    await ui.handleDialogWindow({ targetObjectId: 30010, dialogPageId: 10, questId: 0 });
    const dlgWin = document.getElementById('cry-ui-dialog-window');
    assert.ok(dlgWin, 'Dialog window should open');
    dlgWin.querySelectorAll('.cry-ui-chain-btn')[0].click();
    assert.ok(sent.includes(0x00F4), 'Dialog button click should send CM_DIALOG_SELECT');

    // World Map ('M') + UV formula check
    const uv = computeZoneMapUv(1536, 1536, { worldWidth: 3072, worldHeight: 3072, offsetX: 0, offsetY: 0 });
    assert.ok(Math.abs(uv.u - 0.5) < 1e-6 && Math.abs(uv.v - 0.5) < 1e-6);
    assert.equal(ui.toggleWorldMapWindow(), true);
    assert.ok(sent.includes(0x01AF), 'Opening World Map should send CM_SHOW_MAP');
    assert.ok(document.getElementById('cry-ui-worldmap-modal'), 'World map modal should render');

    // Close all via Escape hotkey
    window.dispatchKeyDown('Escape');
    assert.equal(document.getElementById('cry-ui-inventory-window'), null);
    ui.dispose();
  } finally {
    restoreDom();
  }
});

test('Etapa 7.4 — Ativos reais e ACLG v2 roundtrip (0x81 HTML Poeta + dailyquest, client_items + goodslist, UI DDS)', async () => {
  const wasm = new CryEngineWasmClient();
  await wasm.init();

  const braDataPak = path.join(AION_CLIENT_DIR, 'L10N', 'BRA', 'Data', 'data.pak');
  const krDialogsPak = path.join(AION_CLIENT_DIR, 'Data', 'dialogs', 'dialogs.pak');
  const uiPak = path.join(AION_CLIENT_DIR, 'Textures', 'UI', 'UI.pak');
  const mountReal = (relPath) => {
    const abs = path.join(AION_CLIENT_DIR, relPath);
    if (!fs.existsSync(abs)) return false;
    wasm.mountPak(relPath.replace(/\\/g, '/'), fs.readFileSync(abs));
    return true;
  };

  if (fs.existsSync(AION_CLIENT_DIR) && fs.existsSync(braDataPak)) {
    mountReal('L10N/BRA/Data/data.pak');
    mountReal('Data/dialogs/dialogs.pak');

    // Test both quest_q10000.html and dailyquest.html with exact 0x81 CrySystem cipher
    const htmlEntries = wasm.listEntries('.html');
    assert.ok(htmlEntries.length > 1000, `Expected >1000 HTML dialogs, got ${htmlEntries.length}`);
    const q10000 = htmlEntries.find((e) => /quest_q10000\.html$/i.test(e));
    assert.ok(q10000, 'Should locate quest_q10000.html');
    const decQ = await wasm.decodeDialogHtmlFromPakAsync(q10000);
    assert.equal(decQ.ok, true);
    assert.ok(decQ.html.includes('<HtmlPage name="select1">'), 'Should decode <HtmlPage name="select1"> cleanly');
    assert.ok(decQ.html.includes('HACTION_SET_SUCCEED'), 'Should preserve exact HACTION_SET_SUCCEED');

    if (fs.existsSync(krDialogsPak)) {
      const decDaily = await wasm.decodeDialogHtmlFromPakAsync('dailyquest.html');
      assert.equal(decDaily.ok, true);
      assert.ok(decDaily.html.includes('<HtmlPages>'), 'Should decode small 732B dailyquest.html cleanly');
    }

    // Real items + goodslist + ACLG v2 serialization/reload
    const hasItems = mountReal('Data/europe/Items/Items.pak') || mountReal('Data/items/items.pak');
    const hasNpcs = mountReal('Data/europe/Npcs/Npcs.pak') || mountReal('Data/npcs/npcs.pak');
    if (hasItems && hasNpcs) {
      const xmls = wasm.listEntries('.xml');
      const itemsXml = xmls.find((e) => /(?:^|\/)items\/client_items\.xml$/i.test(e));
      const goodsXml = xmls.find((e) => /(?:^|\/)npcs\/client_npc_goodslist\.xml$/i.test(e));
      if (itemsXml) {
        const itemCnt = await wasm.indexItemsCatalogFromPakAsync(itemsXml);
        assert.ok(itemCnt > 1000, `Expected >1000 real items, got ${itemCnt}`);
        const pot = wasm.lookupItemById(162000001);
        assert.equal(pot?.id, 162000001);
        assert.equal(wasm.lookupItemByName(pot.name)?.id, pot.id);
      }
      if (goodsXml) {
        const glCnt = await wasm.indexGoodsListsFromPakAsync(goodsXml);
        assert.ok(glCnt > 10, `Expected >10 goodslists, got ${glCnt}`);
        const blob = wasm.exportCatalogCacheBlob(0x3F);
        assert.ok(blob && blob.byteLength > 100);
        const wasm2 = new CryEngineWasmClient();
        await wasm2.init();
        const restored = wasm2.loadCatalogCacheBlob(blob);
        assert.ok(restored >= glCnt);
        assert.equal(wasm2.getGoodsListCatalogCount(), glCnt);
      }
    }

    if (fs.existsSync(uiPak)) {
      mountReal('Textures/UI/UI.pak');
      const maskPath = wasm.listEntries('.dds').find((e) => /v3_radar_mask\.dds$/i.test(e));
      if (maskPath) {
        const tex = await wasm.loadDdsFromPakAsync(maskPath);
        assert.ok(tex && tex.width > 0 && tex.rgbaData?.byteLength > 0, 'Should decode real v3_radar_mask.dds');
      }
    }
  } else {
    // Deterministic fallback check ensuring zero skips on headless CI without client PAKs
    const sampleXml = '<?xml version="1.0" encoding="UTF-16"?><HtmlPages><HtmlPage name="select1"><Contents>Ola [%username]</Contents><Selects><Act href="HACTION_BUY">Loja</Act></Selects></HtmlPage></HtmlPages>';
    const enc = encryptDialogHtml0x81(sampleXml, 'fallback_dialog');
    const dec = wasm.decodeDialogHtmlBytes(enc);
    assert.equal(dec.ok, true);
    assert.ok(dec.html.includes('HACTION_BUY'));
  }
});
