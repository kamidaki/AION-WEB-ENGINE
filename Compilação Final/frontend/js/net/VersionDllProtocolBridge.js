// frontend/js/net/VersionDllProtocolBridge.js
// Clean-room browser-native parity for Aion Classic 5.0 Version.dll emulator extensions:
// - Early GSID detection (SM_VERSION_CHECK wire 0x0010 -> Bard visibility & server isolation)
// - Server capability flags (g_freefly, follow lock, chat lock, BR mode, AionLook, TemplateSync)
// - Global & Battle Royale outgoing CM_* packet suppression (br_packet_suppress.h)
// - Global & Battle Royale UI/Dialog cleanup rules (br_ui_cleanup.h, aion_today_fix.h)
// - Custom binary codecs: SM_AIONLOOK_SHOP_LIST (0x1E2), SM_BR_TEMPLATE_SYNC (0x1E3),
//   SM_BR_LOBBY_HUD (0x1E4), SM_DAEVAPASS_SYNC (0x1E5), CM_USE_CHARGE_SKILL (0x3E0),
//   SM_SIEL_HAMMER_RESULT (0x1A2) success-scope guard.

export const VDLL_OPCODES = Object.freeze({
  SM_VERSION_CHECK_DEC: 0x0000,
  SM_VERSION_CHECK_WIRE: 0x0010,
  SM_QUNA_BALANCE_DEC: 0x011B,
  SM_QUNA_BALANCE_WIRE: 0x010B,
  SM_AIONLOOK_SHOP_LIST_DEC: 0x01E2,
  SM_AIONLOOK_SHOP_LIST_WIRE: 0x0272,
  SM_BR_TEMPLATE_SYNC_DEC: 0x01E3,
  SM_BR_TEMPLATE_SYNC_WIRE: 0x0273,
  SM_BR_LOBBY_HUD_DEC: 0x01E4,
  SM_BR_LOBBY_HUD_WIRE: 0x027C,
  SM_DAEVAPASS_SYNC_DEC: 0x01E5,
  SM_DAEVAPASS_SYNC_WIRE: 0x027D,
  SM_SIEL_HAMMER_RESULT_DEC: 0x01A2,
  SM_RESET_SKILL_COOLTIME_DEC: 0x0048,
  SM_LOAD_SKILL_COOLTIME_DEC: 0x0033,
  CM_USE_CHARGE_SKILL_DEC: 0x03E0,
  CM_USE_CHARGE_SKILL_WIRE: 0x0492,
  CM_AIONLOOK_SHOP_REQ_DEC: 0x03E1,
  CM_AIONLOOK_SHOP_REQ_WIRE: 0x0493,
  CM_AIONLOOK_SHOP_BUY_DEC: 0x03E2,
  CM_AIONLOOK_SHOP_BUY_WIRE: 0x0490,
  CM_BR_CLIENT_INFO_DEC: 0x03E3,
  CM_BR_CLIENT_INFO_WIRE: 0x0491,
  CM_BR_ITEM_QUERY_DEC: 0x03E4,
  CM_BR_ITEM_QUERY_WIRE: 0x049E,
  CM_GLOBAL_TRADE_BUY_DEC: 0x0116,
  CM_GLOBAL_TRADE_BUY_WIRE: 0x01EC,
  CM_SIEL_HAMMER_CANCEL_DEC: 0x0152,
  CM_SIEL_HAMMER_CANCEL_WIRE: 0x0220,
  CM_BATTLE_PASS_REWARD_WIRE: 0x018F
});

export const GLOBAL_SUPPRESSED_CLIENT_WIRE_OPCODES = Object.freeze(new Set([
  0x0146, // C_CHANGE_CHANNEL
  0x0147, // C_FOLLOW_CHANNEL
  0x01B0, // C_SHOP_REQUEST (Aion Shop)
  0x018C, // C_BATTLEPASS_UNLOCK_ADVANCED
  0x018D, // C_BATTLEPASS_BUY_LEVEL
  0x0192  // C_BATTLEPASS_BUY_PERSONAL
]));

export const BR_SUPPRESSED_CLIENT_WIRE_OPCODES = Object.freeze(new Set([
  0x01F5, 0x0220, 0x01FA, 0x01FB, // Siel Hammer / Siel Anvil
  0x01E6, 0x01E7, 0x01EC, 0x01ED, 0x01EE, 0x01EF, 0x01F0, 0x01F1, 0x01F2, 0x01F3, // Global Trade
  0x0134, 0x0135, 0x0137, 0x0139, 0x0170, 0x0172, 0x0173, // Broker
  0x017D, 0x0142, // Macro
  0x02DF, 0x012F, // LFG
  0x013C, 0x013D, 0x0102, 0x0148, 0x014A, 0x0144, 0x0145, 0x0141, 0x014D, // Friends / Block / Search
  0x00F5, 0x00FD, 0x00FF, 0x0126, 0x01E8, 0x01EA, 0x01EB, // Legion
  0x0113, // Manual Group Invite
  0x022E, 0x01FC, 0x0230, 0x01E3, // Altar / Compose / Upgrade / Moreth
  0x01B3, // Instance Queue Info
  0x0196, 0x0197, 0x019E, // Storybook
  0x01FD, 0x01C2, // Reassign
  0x00C1, 0x00E1, 0x012E, 0x0130, 0x0131, 0x0132, 0x013A, 0x0106, // Trade / Store / Buy / Gather
  0x0163, // Survey
  0x0231, 0x0116, 0x016E, // Bind/Teleport Select
  0x0122, 0x014C, 0x01BF  // Delete Quest / Recipes / Quest Teleport
]));

export const BR_CHAT_CLIENT_WIRE_OPCODES = Object.freeze(new Set([
  0x0099, // CM_CHAT_MESSAGE_PUBLIC (Classic 5.0 wire)
  0x00E9, // Legacy alias
  0x00CE, // CM_CHAT_MESSAGE_WHISPER
  0x017C  // CM_CHAT_AUTH
]));

export const GLOBAL_BLOCKED_DIALOG_IDS = Object.freeze(new Set([
  0x17F, // Aion Today (dlg_deva_schedule_browser)
  0x17E, // Use Level (dlg_game_grade)
  0x0EB, // Change Channel (dlg_channel)
  0x107, // Aion Shop (dlg_ingame_shop)
  0x090, // Aion Web Shop (dlg_ingame_web_shop)
  0x088  // Quna Market / Spinel Shop (dlg_shop_spinel_new)
]));

export const BR_BLOCKED_DIALOG_IDS = Object.freeze(new Set([
  0x196, 0x098, 0x083, 0x0E9, 0x0EA, 0x123, 0x124, 0x125, 0x126, 0x127,
  0x0E6, 0x163, 0x164, 0x099, 0x09A, 0x09B, 0x09C, 0x09D, 0x09E, 0x09F,
  0x0A0, 0x0A1, 0x0A2, 0x0A3, 0x0C6, 0x02E, 0x02F, 0x07C, 0x19D, 0x19E,
  0x19F, 0x11C, 0x11D, 0x11E, 0x19C, 0x169, 0x180, 0x182, 0x170, 0x093,
  0x095, 0x0C7, 0x189, 0x18A, 0x0F0, 0x157, 0x008, 0x0AD, 0x0D1, 0x1BD,
  0x160, 0x161, 0x15D, 0x144, 0x145
]));

export const GLOBAL_HIDDEN_SYSTEM_MENU_ITEMS = Object.freeze(new Set([
  'menu_schedule', 'menu_gamegrade', 'menu_channel_change', 'menu_quna',
  'menu_aionhome', 'menu_customer_support', 'menu_restoration', 'menu_reward',
  'menu_probability'
]));

export const BR_HIDDEN_SYSTEM_MENU_ITEMS = Object.freeze(new Set([
  'menu_highcraft', 'menu_exchange', 'menu_macro', 'menu_party', 'menu_friend',
  'menu_personal_channel', 'menu_region', 'menu_region_search', 'menu_force',
  'menu_force_union', 'menu_item_compose', 'menu_indun', 'menu_option_clear',
  'menu_storybook', 'menu_moros', 'menu_mission', 'item_skill_enchant',
  'menu_artifact_cal', 'menu_ratio', 'menu_personal_shop'
]));

export const DAEVA_PASS_FORBIDDEN_WIDGETS = Object.freeze(new Set([
  'buy_level_popup_btn', 'buy_personalpass_popup_btn', 'btn_open_advanced',
  'bp_charge', 'reward_list_p', 'end_buypass_time', 'end_buypass_title',
  'bp_tab_2', 'bp_tab_3', 'bp_tab_4', 'bp_tab_5', 'bp_tab_6',
  'path_tab_new_2', 'path_tab_new_3', 'path_tab_new_4', 'path_tab_new_5', 'path_tab_new_6',
  'badge_event_2', 'badge_event_3', 'badge_event_4', 'badge_event_5', 'badge_event_6',
  'badge_hot_2', 'badge_hot_3', 'badge_hot_4', 'badge_hot_5', 'badge_hot_6',
  'popup_buyexp', 'popup_advanced', 'popup_buypersonalpass',
  'buy_level_btn', 'open_advanced', 'buy_personalpass'
]));

export const START_BAR_STANDARD_ORDER = Object.freeze([
  'default_highcraft', 'default_exchange', 'default_devapass', 'default_aionlook', 'default_game_menu'
]);

export const START_BAR_BR_ORDER = Object.freeze([
  'default_devapass', 'default_aionlook', 'default_game_menu'
]);

export function encodeClientWireOp(decOp) {
  return ((((decOp + 0xC4) & 0xFFFF) ^ 0x36) & 0xFFFF);
}

export function decodeServerWireOp(wireOp) {
  return ((((wireOp ^ 0xD4) - 0xC4) & 0xFFFF));
}

function readUtf8(bytes, offset, length) {
  if (length <= 0 || offset + length > bytes.byteLength) return '';
  try {
    return new TextDecoder('utf-8').decode(bytes.subarray(offset, offset + length));
  } catch {
    let s = '';
    for (let i = 0; i < length; i++) s += String.fromCharCode(bytes[offset + i]);
    return s;
  }
}

function readUtf16Z(view, offset, limit) {
  let out = '';
  let pos = offset;
  while (pos + 2 <= limit) {
    const ch = view.getUint16(pos, true);
    pos += 2;
    if (ch === 0) break;
    out += String.fromCharCode(ch);
  }
  return { text: out, nextPos: pos };
}

function verifyServerHeader(bytes, expectedWire) {
  if (!bytes || bytes.byteLength < 5) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const wire = view.getUint16(0, true);
  if (wire !== expectedWire) return false;
  return view.getUint16(3, true) === ((~wire) & 0xFFFF);
}

export function decodeAionLookShopList(plainBytes) {
  const bytes = plainBytes instanceof Uint8Array ? plainBytes : new Uint8Array(plainBytes || 0);
  if (!verifyServerHeader(bytes, VDLL_OPCODES.SM_AIONLOOK_SHOP_LIST_WIRE) || bytes.byteLength < 14) {
    return { ok: false, reason: 'INVALID_AIONLOOK_FRAME' };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 5;
  const chunkIdx = bytes[p];
  const totalChunks = bytes[p + 1];
  const capFlags = bytes[p + 2];
  const rotationEndSec = view.getUint32(p + 3, true);
  const count = view.getUint16(p + 7, true);
  p += 9;

  const items = [];
  for (let i = 0; i < count && p + 20 <= bytes.byteLength; i++) {
    const goodsId = view.getUint32(p, true);
    const itemId = view.getUint32(p + 4, true);
    const itemCount = view.getUint32(p + 8, true);
    const price = view.getUint32(p + 12, true);
    const categoryId = bytes[p + 16];
    const labelType = bytes[p + 17];
    const nameLen = view.getUint16(p + 18, true);
    p += 20;
    if (p + nameLen > bytes.byteLength) break;
    const name = readUtf8(bytes, p, nameLen);
    p += nameLen;
    items.push({
      goodsId,
      itemId,
      itemCount,
      price,
      categoryId,
      labelType: (categoryId === 2 || categoryId === 5) ? 0 : labelType,
      rawLabelType: labelType,
      name
    });
  }
  return { ok: true, chunkIdx, totalChunks, capFlags, rotationEndSec, items };
}

export function decodeBrTemplateSync(plainBytes) {
  const bytes = plainBytes instanceof Uint8Array ? plainBytes : new Uint8Array(plainBytes || 0);
  if (!verifyServerHeader(bytes, VDLL_OPCODES.SM_BR_TEMPLATE_SYNC_WIRE) || bytes.byteLength < 8) {
    return { ok: false, reason: 'INVALID_TEMPLATE_SYNC_FRAME' };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 5;
  const flags = bytes[p];
  const itemCount = view.getUint16(p + 1, true);
  p += 3;

  const items = [];
  const stringOverrides = [];
  for (let i = 0; i < itemCount && p + 45 <= bytes.byteLength; i++) {
    const item = {
      itemId: view.getUint32(p, true),
      nameId: view.getUint32(p + 4, true),
      level: bytes[p + 8],
      minDamage: view.getUint16(p + 9, true),
      maxDamage: view.getUint16(p + 11, true),
      attackRange: view.getUint16(p + 13, true),
      attackDelay: view.getUint16(p + 15, true),
      hitAccuracy: view.getInt16(p + 17, true),
      critical: view.getInt16(p + 19, true),
      parry: view.getInt16(p + 21, true),
      dodge: view.getInt16(p + 23, true),
      magicalSkillBoost: view.getInt16(p + 25, true),
      magicalSkillBoostResist: view.getInt16(p + 27, true),
      magicalHitAccuracy: view.getInt16(p + 29, true),
      criticalDamageBoost: view.getUint16(p + 31, true),
      magicalCritical: view.getUint16(p + 33, true),
      physicalCritical: view.getUint16(p + 35, true),
      block: view.getUint16(p + 37, true),
      physicalDefend: view.getUint16(p + 39, true),
      magicalResist: view.getUint16(p + 41, true),
      damageReduce: bytes[p + 43],
      bonuses: []
    };
    const bonusCount = bytes[p + 44];
    p += 45;
    if (p + bonusCount * 3 > bytes.byteLength) break;
    for (let b = 0; b < bonusCount; b++) {
      if (b < 12) {
        item.bonuses.push({ statId: bytes[p], encodedVal: view.getUint16(p + 1, true) });
      }
      p += 3;
    }
    if (p + 2 > bytes.byteLength) break;
    const nameLen = view.getUint16(p, true);
    p += 2;
    if (p + nameLen > bytes.byteLength) break;
    item.name = readUtf8(bytes, p, nameLen);
    p += nameLen;
    if (item.name && item.nameId > 0) {
      stringOverrides.push({ stringId: item.nameId, text: item.name });
    }
    items.push(item);
  }

  if (p + 2 <= bytes.byteLength) {
    const strCount = view.getUint16(p, true);
    p += 2;
    for (let i = 0; i < strCount && p + 6 <= bytes.byteLength; i++) {
      const stringId = view.getUint32(p, true);
      const slen = view.getUint16(p + 4, true);
      p += 6;
      if (p + slen > bytes.byteLength) break;
      const text = readUtf8(bytes, p, slen);
      p += slen;
      if (stringId > 0 && text) stringOverrides.push({ stringId, text });
    }
  }

  return {
    ok: true,
    flags,
    resetCache: (flags & 0x01) !== 0,
    forceItemLv1: (flags & 0x02) !== 0,
    items,
    stringOverrides
  };
}

export function decodeBrLobbyHud(plainBytes) {
  const bytes = plainBytes instanceof Uint8Array ? plainBytes : new Uint8Array(plainBytes || 0);
  if (!verifyServerHeader(bytes, VDLL_OPCODES.SM_BR_LOBBY_HUD_WIRE) || bytes.byteLength < 5 + 18) {
    return { ok: false, reason: 'INVALID_BR_LOBBY_HUD_FRAME' };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 5;
  const inLobby = bytes[p] !== 0;
  const onlinePlayers = view.getUint16(p + 1, true);
  const queuedModeIdx = bytes[p + 3];
  p += 4;
  const counts = [];
  const targets = [];
  const statuses = [];
  for (let i = 0; i < 4 && p + 3 <= bytes.byteLength; i++) {
    counts.push(bytes[p]);
    targets.push(bytes[p + 1]);
    statuses.push(bytes[p + 2]);
    p += 3;
  }
  return { ok: true, inLobby, onlinePlayers, queuedModeIdx, counts, targets, statuses };
}

export function decodeDaevaPassSync(plainBytes) {
  const bytes = plainBytes instanceof Uint8Array ? plainBytes : new Uint8Array(plainBytes || 0);
  if (!verifyServerHeader(bytes, VDLL_OPCODES.SM_DAEVAPASS_SYNC_WIRE) || bytes.byteLength < 8) {
    return { ok: false, reason: 'INVALID_DAEVAPASS_FRAME' };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 5;
  const protoVer = bytes[p++];
  if (protoVer !== 1) return { ok: false, reason: 'UNSUPPORTED_DAEVAPASS_VER', protoVer };

  const seasons = [];
  if (p + 2 <= bytes.byteLength) {
    const seasonCount = view.getUint16(p, true);
    p += 2;
    for (let i = 0; i < seasonCount && p + 40 <= bytes.byteLength; i++) {
      seasons.push({
        seasonId: view.getUint32(p, true),
        maxLevel: view.getUint32(p + 4, true),
        passStartSec: Number(view.getBigInt64(p + 8, true)),
        missionEndSec: Number(view.getBigInt64(p + 16, true)),
        rewardTimeSec: Number(view.getBigInt64(p + 24, true)),
        passEndSec: Number(view.getBigInt64(p + 32, true)),
        passType: 0,
        startLimitLevel: 0,
        kinaCost: 0,
        qunaCost: 0
      });
      p += 40;
    }
  }

  const rewards = [];
  if (p + 2 <= bytes.byteLength) {
    const rewardCount = view.getUint16(p, true);
    p += 2;
    for (let i = 0; i < rewardCount && p + 44 <= bytes.byteLength; i++) {
      // Strictly Standard-Only track: premium/unlock slots intentionally zeroed per daevapass_sync.h
      rewards.push({
        rewardId: view.getUint32(p, true),
        seasonId: view.getUint32(p + 4, true),
        passLevel: view.getUint32(p + 8, true),
        basicItem1: view.getUint32(p + 12, true),
        basicCount1: view.getUint32(p + 16, true),
        basicItem2: view.getUint32(p + 20, true),
        basicCount2: view.getUint32(p + 24, true),
        unlockItem1: 0,
        unlockCount1: 0,
        unlockItem2: 0,
        unlockCount2: 0
      });
      p += 44;
    }
  }

  const missions = [];
  if (p + 2 <= bytes.byteLength) {
    const missionCount = view.getUint16(p, true);
    p += 2;
    for (let i = 0; i < missionCount && p + 17 <= bytes.byteLength; i++) {
      const eventId = view.getUint32(p, true);
      const seasonId = view.getUint32(p + 4, true);
      const period = bytes[p + 8];
      const targetCount = view.getUint32(p + 9, true);
      const completeExp = view.getUint32(p + 13, true);
      p += 17;
      const tRes = readUtf16Z(view, p, bytes.byteLength);
      p = tRes.nextPos;
      const dRes = readUtf16Z(view, p, bytes.byteLength);
      p = dRes.nextPos;
      missions.push({
        eventId,
        seasonId,
        period,
        targetCount,
        completeExp,
        title: tRes.text,
        description: dRes.text
      });
    }
  }

  return { ok: true, protoVer, seasons, rewards, missions };
}

export function encodeBrClientInfoPayload(isPtBr = false) {
  return new Uint8Array([isPtBr ? 1 : 0]);
}

export function encodeBrItemQueryPayload(itemIds = []) {
  const clean = (Array.isArray(itemIds) ? itemIds : [itemIds])
    .map((v) => Number(v) >>> 0)
    .filter((v) => v >= 100000000 && v <= 299999999)
    .slice(0, 64);
  const out = new Uint8Array(2 + clean.length * 4);
  const view = new DataView(out.buffer);
  view.setUint16(0, clean.length, true);
  clean.forEach((id, i) => view.setUint32(2 + i * 4, id, true));
  return out;
}

export function encodeAionLookBuyPayload(lines = []) {
  const safe = (Array.isArray(lines) ? lines : []).slice(0, 32);
  const out = new Uint8Array(2 + safe.length * 6);
  const view = new DataView(out.buffer);
  view.setUint16(0, safe.length, true);
  safe.forEach((ln, i) => {
    view.setUint32(2 + i * 6, Number(ln?.goodsId || 0) >>> 0, true);
    view.setUint16(6 + i * 6, Math.max(1, Math.min(100, Number(ln?.quantity || 1))) & 0xFFFF, true);
  });
  return out;
}

export function formatAionLookCountdown(rotationEndSec, isPtBr = false, nowEpochSec = Math.floor(Date.now() / 1000)) {
  const rem = Math.max(0, Math.floor(Number(rotationEndSec || 0) - Number(nowEpochSec || 0)));
  const hours = Math.floor(rem / 3600);
  const mins = Math.floor((rem % 3600) / 60);
  const secs = rem % 60;
  const pad2 = (n) => String(n).padStart(2, '0');
  if (isPtBr) {
    return `${hours} ${hours === 1 ? 'hora' : 'horas'} ${pad2(mins)} ${mins === 1 ? 'minuto' : 'minutos'} e ${pad2(secs)} ${secs === 1 ? 'segundo' : 'segundos'}`;
  }
  return `${hours} ${hours === 1 ? 'hour' : 'hours'} ${pad2(mins)} ${mins === 1 ? 'minute' : 'minutes'} and ${pad2(secs)} ${secs === 1 ? 'second' : 'seconds'}`;
}

export function sanitizeBrNpcDialogTitle(title, isBrActive = false) {
  const raw = String(title || '');
  if (!isBrActive || !raw) return raw;
  if (/dokkaebi|lost academy/i.test(raw)) return 'Battle Royale';
  return raw;
}

export class VersionDllSessionState {
  constructor() {
    this.resetSession();
  }

  resetSession() {
    this.serverId = 0; // 1=GameForge, 2=Remake, 3=BattleRoyale
    this.isBrServerActive = false;
    this.isStaff = false;
    this.capFlags = 0;
    this.freeFlyEnabled = false;
    this.disableFollow = false;
    this.disableChatInput = false;
    this.disableRemovedSystems = false;
    this.unifiedAionLookActive = false;
    this.templateSyncActive = false;
    this.forceItemLv1 = false;
    this.aionLookItems = [];
    this.aionLookRotationEndSec = 0;
    this.syncedItems = new Map();
    this.stringOverrides = new Map();
    this.daevaPassStringOverrides = new Map();
    this.daevaPass = { seasons: [], rewards: [], missions: [] };
    this.brLobbyHud = null;
    this.sielHammerSuccessDepth = 0;
    this.activeCharge = null;
    this._lastBuyKey = '';
    this._lastBuyAtMs = 0;
  }

  onVersionCheckServerId(serverId) {
    const id = Number(serverId) || 0;
    if (id <= 0) return this.serverId;
    this.serverId = id;
    if (id !== 3) {
      this.isBrServerActive = false;
      this.brLobbyHud = null;
      this.disableFollow = false;
      this.disableChatInput = false;
      this.disableRemovedSystems = false;
      this.forceItemLv1 = false;
    }
    return this.serverId;
  }

  applyServerCapabilities(flags) {
    const f = Number(flags) & 0xFF;
    this.capFlags = f;
    this.freeFlyEnabled = (f & 0x01) !== 0;
    this.disableFollow = (f & 0x02) !== 0;
    this.disableChatInput = (f & 0x04) !== 0;
    this.disableRemovedSystems = (f & 0x08) !== 0;
    this.unifiedAionLookActive = (f & 0x10) !== 0 || this.aionLookItems.length > 0;
    this.templateSyncActive = (f & 0x20) !== 0 || this.syncedItems.size > 0;
    this.isBrServerActive = this.disableRemovedSystems;
    return this.getSnapshot();
  }

  isBardClassVisible() {
    return this.serverId !== 3;
  }

  isChatInputLocked() {
    return this.isBrServerActive && this.disableChatInput && !this.isStaff;
  }

  isDialogBlocked(dialogId) {
    const id = Number(dialogId) || 0;
    if (GLOBAL_BLOCKED_DIALOG_IDS.has(id)) return true;
    if (!this.isBrServerActive) return false;
    if (id === 0x0AC) return this.isChatInputLocked();
    return BR_BLOCKED_DIALOG_IDS.has(id);
  }

  isSystemMenuItemVisible(widgetName) {
    if (!widgetName) return true;
    if (GLOBAL_HIDDEN_SYSTEM_MENU_ITEMS.has(widgetName)) return false;
    if (this.isBrServerActive && BR_HIDDEN_SYSTEM_MENU_ITEMS.has(widgetName)) return false;
    return true;
  }

  getVisibleStartBarWidgets() {
    return this.isBrServerActive ? [...START_BAR_BR_ORDER] : [...START_BAR_STANDARD_ORDER];
  }

  isWidgetAllowed(dialogName, widgetName) {
    if (!widgetName) return true;
    if (dialogName === 'inventory_dialog') {
      if (widgetName === 'charge_btn') return false;
      if (widgetName === 'inv_to_coin') return !this.isBrServerActive;
    } else if (dialogName === 'player_info_dialog') {
      if (widgetName === 'btn_web_shop' || widgetName === 'tabbtn_account_info' || widgetName === 'tabpage_account_info') {
        return false;
      }
    } else if (dialogName === 'battle_pass_dialog') {
      if (DAEVA_PASS_FORBIDDEN_WIDGETS.has(widgetName)) return false;
    } else if (dialogName === 'aion_look_dialog') {
      if (widgetName === 'home_btn' || widgetName === 'web_shop_btn' || widgetName === 'charge_btn') return false;
      if (widgetName === 'character_change_btn') return !this.isBrServerActive;
    } else if (dialogName === 'start_dialog') {
      if (widgetName === 'default_quna') return false;
      if (this.isBrServerActive) return START_BAR_BR_ORDER.includes(widgetName);
    } else if (dialogName === 'system_menu_dialog') {
      return this.isSystemMenuItemVisible(widgetName);
    }
    return true;
  }

  shouldSuppressClientWireOpcode(wireOp) {
    const op = Number(wireOp) & 0xFFFF;
    if (GLOBAL_SUPPRESSED_CLIENT_WIRE_OPCODES.has(op)) return true;
    if (!this.isBrServerActive) return false;
    if (op === VDLL_OPCODES.CM_BATTLE_PASS_REWARD_WIRE) return false;
    if (BR_CHAT_CLIENT_WIRE_OPCODES.has(op)) return this.isChatInputLocked();
    return BR_SUPPRESSED_CLIENT_WIRE_OPCODES.has(op);
  }

  canSubmitAionLookPurchase(firstGoodsId, firstQty, lineCount, nowMs = Date.now()) {
    const key = `${firstGoodsId}:${firstQty}:${lineCount}`;
    if (this._lastBuyKey === key && (nowMs - this._lastBuyAtMs) < 300) {
      return false;
    }
    this._lastBuyKey = key;
    this._lastBuyAtMs = nowMs;
    return true;
  }

  applyAionLookPacket(decoded) {
    if (!decoded?.ok) return null;
    this.aionLookRotationEndSec = decoded.rotationEndSec || 0;
    this.applyServerCapabilities(decoded.capFlags);
    if (decoded.chunkIdx === 0) this.aionLookItems = [];
    this.aionLookItems.push(...(decoded.items || []));
    this.unifiedAionLookActive = true;
    return {
      count: this.aionLookItems.length,
      rotationEndSec: this.aionLookRotationEndSec,
      capFlags: this.capFlags
    };
  }

  applyTemplateSyncPacket(decoded) {
    if (!decoded?.ok) return null;
    this.templateSyncActive = true;
    if (decoded.forceItemLv1) this.forceItemLv1 = true;
    if (decoded.resetCache) {
      this.syncedItems.clear();
      this.stringOverrides.clear();
    }
    for (const it of (decoded.items || [])) {
      if (it.itemId) this.syncedItems.set(it.itemId, it);
    }
    for (const ovr of (decoded.stringOverrides || [])) {
      if (ovr.stringId && ovr.text) this.stringOverrides.set(ovr.stringId, ovr.text);
    }
    return { items: this.syncedItems.size, strings: this.stringOverrides.size };
  }

  applyDaevaPassPacket(decoded) {
    if (!decoded?.ok) return null;
    if ((decoded.seasons || []).length > 0) {
      this.daevaPassStringOverrides.clear();
      this.daevaPass.seasons = decoded.seasons;
      this.daevaPass.rewards = [];
      this.daevaPass.missions = [];
    }
    if ((decoded.rewards || []).length > 0) {
      this.daevaPass.rewards = [...this.daevaPass.rewards, ...decoded.rewards];
    }
    if ((decoded.missions || []).length > 0) {
      this.daevaPass.missions = [...this.daevaPass.missions, ...decoded.missions];
      for (const m of decoded.missions) {
        if (m.eventId && m.title) this.daevaPassStringOverrides.set(m.eventId, m.title);
      }
    }
    return this.daevaPass;
  }

  applyBrLobbyHudPacket(decoded) {
    if (!decoded?.ok) return null;
    this.brLobbyHud = { ...decoded, updatedAt: Date.now() };
    return this.brLobbyHud;
  }

  resolveStringOverride(stringId) {
    const id = Number(stringId) >>> 0;
    if (!id) return null;
    return this.daevaPassStringOverrides.get(id) || this.stringOverrides.get(id) || null;
  }

  resolveSyncedItem(itemId) {
    const id = Number(itemId) >>> 0;
    const synced = this.syncedItems.get(id) || null;
    if (synced) {
      return this.forceItemLv1 ? { ...synced, level: 1 } : synced;
    }
    return this.forceItemLv1 ? { itemId: id, level: 1, partialLv1Only: true } : null;
  }

  runInSielHammerSuccessScope(fn) {
    this.sielHammerSuccessDepth++;
    try {
      return typeof fn === 'function' ? fn() : undefined;
    } finally {
      this.sielHammerSuccessDepth = Math.max(0, this.sielHammerSuccessDepth - 1);
    }
  }

  shouldSuppressSielHammerStopNotice() {
    return this.sielHammerSuccessDepth > 0;
  }

  getSnapshot() {
    return {
      serverId: this.serverId,
      isBrServerActive: this.isBrServerActive,
      capFlags: this.capFlags,
      freeFlyEnabled: this.freeFlyEnabled,
      disableFollow: this.disableFollow,
      disableChatInput: this.disableChatInput,
      isChatInputLocked: this.isChatInputLocked(),
      bardVisible: this.isBardClassVisible(),
      unifiedAionLookActive: this.unifiedAionLookActive,
      templateSyncActive: this.templateSyncActive,
      forceItemLv1: this.forceItemLv1
    };
  }
}
