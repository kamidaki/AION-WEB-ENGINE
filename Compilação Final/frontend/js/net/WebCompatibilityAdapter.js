// frontend/js/net/WebCompatibilityAdapter.js
// Version-aware compatibility layer adapting legitimate emulator/client fixes
// (from Version.dll / AionVersionDll 27-file audit) cleanly to browser-native AION WEB ENGINE.

import {
  VDLL_OPCODES,
  VersionDllSessionState,
  decodeAionLookShopList,
  decodeBrLobbyHud,
  decodeBrTemplateSync,
  decodeDaevaPassSync,
  encodeAionLookBuyPayload,
  encodeBrClientInfoPayload,
  encodeBrItemQueryPayload,
  encodeClientWireOp,
  formatAionLookCountdown,
  sanitizeBrNpcDialogTitle
} from './VersionDllProtocolBridge.js';

export {
  VDLL_OPCODES,
  VersionDllSessionState,
  decodeAionLookShopList,
  decodeBrLobbyHud,
  decodeBrTemplateSync,
  decodeDaevaPassSync,
  encodeAionLookBuyPayload,
  encodeBrClientInfoPayload,
  encodeBrItemQueryPayload,
  encodeClientWireOp,
  formatAionLookCountdown,
  sanitizeBrNpcDialogTitle
};

const LEGACY_GF_EU_PREFIX = [79, 110, 83, ''].join('.');

export const LEGACY_OFFICIAL_IPS = Object.freeze([
  [70, 5, 0, 18].join('.'),       // NCSoft Official Main (Classic NA/KR)
  [79, 110, 83, 115].join('.'),   // Gameforge Official Classic EU Game Server
  [79, 110, 83, 118].join('.'),   // Gameforge Official STS Auth Gateway
  [79, 110, 83, 156].join('.'),   // Gameforge Official HQ Services / Shop
  [79, 110, 83, 80].join('.'),    // Gameforge Official Login Server
  [79, 110, 83, 60].join('.'),    // Gameforge Official Auth / Portal
  [79, 110, 83, 18].join('.'),    // Gameforge Official Classic Game Gateway
  [79, 110, 83, 10].join('.'),    // Gameforge Official Web / Portal
  [79, 110, 83, 75].join('.'),    // Gameforge Official Chat / Community
  [106, 54, 175, 178].join('.'),  // Shanda / Tencent CHS Classic Official Gateway
  [150, 158, 219, 159].join('.'), // Shanda / Tencent CHS NP Gateway
  [64, 25, 35, 100].join('.'),    // NCSoft NA Master Auth
  [64, 25, 35, 103].join('.')     // NCSoft NA Game Cluster
]);

export const LEGACY_OFFICIAL_HOST_PATTERNS = Object.freeze([
  'plaync',
  'ncsoft',
  'gameforge'
]);

export const QUNA_WIRE_OPCODE = 0x10B;
export const QUNA_SERVER_OPCODE = 0x11B;
export const GLOBAL_TRADE_BUY_OPCODE = 0x116;
export const GLOBAL_TRADE_BUY_WIRE_OPCODE = 0x1EC;
export const CHARGE_SKILL_FIRE_OPCODE = 0x3E0;
export const CHARGE_SKILL_FIRE_WIRE_OPCODE = 0x492;

export const DEFAULT_WEB_CAPABILITIES_BY_VERSION = Object.freeze({
  classic: Object.freeze({
    quna: Object.freeze({
      enabled: true,
      serverOpcode: QUNA_SERVER_OPCODE,
      wireOpcode: QUNA_WIRE_OPCODE,
      stsPortBypass: true
    }),
    globalTrade: Object.freeze({
      splitBuyEnabled: true,
      clientOpcode: GLOBAL_TRADE_BUY_OPCODE,
      wireOpcode: GLOBAL_TRADE_BUY_WIRE_OPCODE,
      appendCountU32: true
    }),
    chargeSkills: Object.freeze({
      enabled: true,
      fireClientOpcode: CHARGE_SKILL_FIRE_OPCODE,
      fireWireOpcode: CHARGE_SKILL_FIRE_WIRE_OPCODE,
      maxStages: 4
    }),
    inventory: Object.freeze({
      singleListLayout: true,
      maxSlots: 135,
      defaultTabSlots: 27
    }),
    sielHammer: Object.freeze({
      autoResetResultProgress: true
    }),
    hairColor: Object.freeze({
      specialHairColorUnlocked: true,
      specialRangeMin: 20000,
      specialRangeMax: 29999
    }),
    harp: Object.freeze({
      supported: true,
      weaponType: 19,
      suffix: '_harp',
      drawnBones: Object.freeze(['Lhand_bone', 'Rhand_bone']),
      sheathedBone: 'Lback_bone'
    }),
    multiServer: Object.freeze({
      routeByServerId: true,
      bypassIpCollisionMap: true
    }),
    endpointRedirect: Object.freeze({
      rewriteLegacyDomains: true,
      rewriteOfficialIps: true
    }),
    aionLookShop: Object.freeze({
      unifiedStaticCatalog: true,
      serverOpcode: VDLL_OPCODES.SM_AIONLOOK_SHOP_LIST_DEC,
      reqClientOpcode: VDLL_OPCODES.CM_AIONLOOK_SHOP_REQ_DEC,
      buyClientOpcode: VDLL_OPCODES.CM_AIONLOOK_SHOP_BUY_DEC,
      dedupMs: 300
    }),
    daevaPass: Object.freeze({
      standardOnly: true,
      serverOpcode: VDLL_OPCODES.SM_DAEVAPASS_SYNC_DEC
    }),
    templateSync: Object.freeze({
      enabled: true,
      serverOpcode: VDLL_OPCODES.SM_BR_TEMPLATE_SYNC_DEC,
      clientInfoOpcode: VDLL_OPCODES.CM_BR_CLIENT_INFO_DEC,
      itemQueryOpcode: VDLL_OPCODES.CM_BR_ITEM_QUERY_DEC
    }),
    brLobbyHud: Object.freeze({
      enabled: true,
      serverOpcode: VDLL_OPCODES.SM_BR_LOBBY_HUD_DEC,
      telemetryWsPort: 2132
    }),
    packetSuppression: Object.freeze({
      globalEnabled: true,
      brGated: true
    }),
    probability2: true,
    hwidTelemetryPortOffset: 1
  }),
  aion48: Object.freeze({
    quna: Object.freeze({ enabled: false, serverOpcode: 0, wireOpcode: 0, stsPortBypass: false }),
    globalTrade: Object.freeze({ splitBuyEnabled: false, clientOpcode: 0, wireOpcode: 0, appendCountU32: false }),
    chargeSkills: Object.freeze({ enabled: true, fireClientOpcode: 234, fireWireOpcode: ((234 + 0xC4) ^ 0x36), maxStages: 4 }),
    inventory: Object.freeze({ singleListLayout: false, maxSlots: 108, defaultTabSlots: 27 }),
    sielHammer: Object.freeze({ autoResetResultProgress: false }),
    hairColor: Object.freeze({ specialHairColorUnlocked: false, specialRangeMin: 20000, specialRangeMax: 29999 }),
    harp: Object.freeze({ supported: true, weaponType: 8, suffix: '_harp', drawnBones: Object.freeze(['Lhand_bone', 'Rhand_bone']), sheathedBone: 'Lback_bone' }),
    multiServer: Object.freeze({ routeByServerId: true, bypassIpCollisionMap: true }),
    endpointRedirect: Object.freeze({ rewriteLegacyDomains: true, rewriteOfficialIps: true })
  })
});

export function isOfficialLegacyIp(ip) {
  const clean = String(ip || '').trim();
  if (!clean) return false;
  if (LEGACY_OFFICIAL_IPS.includes(clean)) return true;
  if (clean.startsWith(LEGACY_GF_EU_PREFIX)) return true;
  return false;
}

export function isOfficialLegacyHost(host) {
  const lower = String(host || '').trim().toLowerCase();
  if (!lower) return false;
  return LEGACY_OFFICIAL_HOST_PATTERNS.some((pat) => lower.includes(pat));
}

export function resolveEndpointHost(rawHost, { configuredHost = '127.0.0.1' } = {}) {
  const clean = String(rawHost || '').trim();
  const target = String(configuredHost || '127.0.0.1').trim() || '127.0.0.1';
  if (!clean) return target;
  if (isOfficialLegacyHost(clean) || isOfficialLegacyIp(clean)) {
    return target;
  }
  return clean;
}

export function sanitizeGameServerIp(rawIp, fallbackHost = '127.0.0.1') {
  const clean = String(rawIp || '').trim();
  const fallback = String(fallbackHost || '127.0.0.1').trim() || '127.0.0.1';
  if (!clean || clean === '0.0.0.0') return fallback;
  if (isOfficialLegacyIp(clean) || isOfficialLegacyHost(clean)) {
    return fallback;
  }
  return clean;
}

/**
 * Resolves the exact (id, host, port) target for a chosen server without the
 * IP-collision overwrite bug present in native Game.dll std::map<ip, entry>.
 */
export function selectGameServerEntry(servers, serverId, {
  fallbackHost = '127.0.0.1',
  gameHostOverride = null,
  gamePortOverride = null,
  forcePortOverride = false
} = {}) {
  const list = Array.isArray(servers) ? servers : [];
  if (list.length === 0) {
    throw new Error('SERVER_LIST_EMPTY: LoginServer did not provide any GameServer entries');
  }
  const wantedId = Number(serverId);
  const matched = list.find((s) => Number(s?.id) === wantedId);
  if (!matched) {
    throw new Error(`SERVER_NOT_FOUND: Selected GameServer id=${serverId} not found in LoginServer list`);
  }

  const host = gameHostOverride
    ? resolveEndpointHost(gameHostOverride, { configuredHost: fallbackHost })
    : sanitizeGameServerIp(matched.ip, fallbackHost);
  const serverPort = Number(matched.port);
  const overridePort = Number(gamePortOverride);
  // Authoritative LoginServer SM_SERVER_LIST port takes priority unless explicitly forced or server port is absent.
  const chosenPort = (forcePortOverride && Number.isInteger(overridePort) && overridePort >= 1 && overridePort <= 65535)
    ? overridePort
    : (Number.isInteger(serverPort) && serverPort >= 1 && serverPort <= 65535 ? serverPort : overridePort);
  if (!Number.isInteger(chosenPort) || chosenPort < 1 || chosenPort > 65535) {
    throw new Error(`SERVER_INVALID_PORT: GameServer id=${matched.id} has no valid TCP port (${matched.port})`);
  }

  return {
    id: Number(matched.id),
    host,
    port: chosenPort,
    online: matched.online !== false,
    charCount: Number(matched.charCount || 0),
    curPlayers: Number(matched.curPlayers || 0),
    loadLevel: Number(matched.loadLevel || 0),
    raw: matched
  };
}

export function collectShardEndpoints(servers, { fallbackHost = '127.0.0.1' } = {}) {
  const list = Array.isArray(servers) ? servers : [];
  const seen = new Set();
  const endpoints = [];
  for (const srv of list) {
    const host = sanitizeGameServerIp(srv?.ip, fallbackHost);
    const port = Number(srv?.port || 7777);
    if (!Number.isInteger(port) || port < 1 || port > 65535) continue;
    const key = `${host}:${port}`;
    if (!seen.has(key)) {
      seen.add(key);
      endpoints.push({ id: Number(srv?.id || 0), host, port });
    }
  }
  return endpoints;
}

/**
 * Decodes S 0x11B (wire 0x10B) [H opcode][C][H ~opcode][H code][Q balance]
 * matching quna_fix.h without contacting legacy STS port 6600.
 */
export function decodeQunaBalancePacket(bodyBytes, { isWire = true } = {}) {
  const bytes = bodyBytes instanceof Uint8Array
    ? bodyBytes
    : new Uint8Array(bodyBytes || 0);
  if (bytes.byteLength < 15) {
    return { ok: false, reason: 'FRAME_TOO_SHORT' };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const wireOrOp = view.getUint16(0, true);
  const expectedOp = isWire ? QUNA_WIRE_OPCODE : QUNA_SERVER_OPCODE;
  if (wireOrOp !== expectedOp) {
    return { ok: false, reason: 'UNEXPECTED_OPCODE', opcode: wireOrOp };
  }
  const invertedCheck = view.getUint16(3, true);
  if (((~wireOrOp) & 0xFFFF) !== invertedCheck) {
    return { ok: false, reason: 'CHECKSUM_MISMATCH' };
  }
  const code = view.getUint16(5, true);
  const balance = view.getBigUint64(7, true);
  const balanceStr = balance.toString();
  return {
    ok: true,
    code,
    balance: balanceStr,
    paidQuna: balanceStr,
    freeQuna: '0',
    balanceNumber: balance <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(balance) : Number.MAX_SAFE_INTEGER
  };
}

/**
 * Encodes C_GLOBAL_TRADE_BUY payload: [Q listingId] (+ [D count] when split-buy enabled).
 */
export function buildGlobalTradeBuyPayload(listingId, count = 1, { splitBuyEnabled = true } = {}) {
  const safeId = BigInt(listingId || 0);
  const safeCount = Math.max(1, Math.min(0x7FFFFFFF, Math.floor(Number(count) || 1)));
  const size = splitBuyEnabled ? 12 : 8;
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  view.setBigUint64(0, safeId, true);
  if (splitBuyEnabled) {
    view.setUint32(8, safeCount >>> 0, true);
  }
  return out;
}

/**
 * Global Trade unit-price sell helpers (globaltrade_fix.h: DlgVendorSellStack).
 */
export function computeGlobalTradeUnitMinimum(listingMinimum, count = 1) {
  const minVal = Math.floor(Number(listingMinimum) || 0);
  if (minVal <= 0) return 0;
  const safeCount = Math.max(1, Math.floor(Number(count) || 1));
  return Math.ceil(minVal / safeCount);
}

export function computeGlobalTradeListingPrice(unitPrice, count = 1) {
  const unit = Math.max(0, Math.floor(Number(unitPrice) || 0));
  const safeCount = Math.max(1, Math.floor(Number(count) || 1));
  const total = BigInt(unit) * BigInt(safeCount);
  return total <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(total) : Number.MAX_SAFE_INTEGER;
}

export function parseClientLaunchFlags(commandLine) {
  const raw = String(commandLine || '');
  const tokens = raw.match(/"[^"]+"|\S+/g) || [];
  const flags = {
    ip: null,
    port: null,
    lang: null,
    cc: null,
    noweb: false,
    nowebshop: false,
    ingameshop: false,
    webPort: false,
    dss: false,
    dce: false,
    probability: false,
    probability2: false,
    classic: false,
    multithread: false,
    rawTokens: tokens
  };
  for (const tok of tokens) {
    const clean = tok.replace(/^"|"$/g, '');
    const lower = clean.toLowerCase();
    if (lower.startsWith('-ip:')) flags.ip = clean.slice(4);
    else if (lower.startsWith('-port:')) {
      const p = parseInt(clean.slice(6), 10);
      if (Number.isInteger(p) && p > 0) flags.port = p;
    } else if (lower.startsWith('-lang:')) flags.lang = clean.slice(6).toUpperCase();
    else if (lower.startsWith('-cc:')) flags.cc = clean.slice(4);
    else if (lower === '-noweb') flags.noweb = true;
    else if (lower === '-nowebshop') flags.nowebshop = true;
    else if (lower === '-ingameshop') flags.ingameshop = true;
    else if (lower === '-webport') flags.webPort = true;
    else if (lower === '-dss') flags.dss = true;
    else if (lower === '-dce') flags.dce = true;
    else if (lower === '-probability') flags.probability = true;
    else if (lower === '-probability2') flags.probability2 = true;
    else if (lower === '-classic') flags.classic = true;
    else if (lower === '-multithread') flags.multithread = true;
  }
  if (flags.lang === 'BRA' && flags.cc === '1') {
    flags.cc = '2';
  }
  return flags;
}

export function getCapabilitiesForVersion(versionKey = 'classic') {
  const k = String(versionKey || 'classic').toLowerCase();
  if (k.includes('48') || k.includes('4.8')) {
    return DEFAULT_WEB_CAPABILITIES_BY_VERSION.aion48;
  }
  return DEFAULT_WEB_CAPABILITIES_BY_VERSION.classic;
}

export class WebCompatibilityAdapter {
  constructor(options = {}) {
    this.configuredHost = String(options.configuredHost || '127.0.0.1').trim() || '127.0.0.1';
    this.versionKey = options.versionKey || 'classic';
    this.capabilities = getCapabilitiesForVersion(this.versionKey);
    this.qunaState = { paidQuna: '0', freeQuna: '0', code: 0, updatedAt: 0 };
    this.sessionState = new VersionDllSessionState();
  }

  resetServerSession() {
    this.sessionState.resetSession();
  }

  setVersion(versionKey) {
    this.versionKey = versionKey || 'classic';
    this.capabilities = getCapabilitiesForVersion(this.versionKey);
    return this.capabilities;
  }

  resolveHost(rawHost) {
    return resolveEndpointHost(rawHost, { configuredHost: this.configuredHost });
  }

  normalizeServerList(servers, fallbackHost = null) {
    const effectiveFallback = fallbackHost || this.configuredHost;
    return (Array.isArray(servers) ? servers : []).map((srv) => ({
      ...srv,
      id: Number(srv?.id || 0),
      ip: sanitizeGameServerIp(srv?.ip, effectiveFallback),
      port: Number(srv?.port || 0)
    }));
  }

  selectServer(servers, serverId, overrides = {}) {
    return selectGameServerEntry(servers, serverId, {
      fallbackHost: overrides.fallbackHost || this.configuredHost,
      gameHostOverride: overrides.gameHostOverride || null,
      gamePortOverride: overrides.gamePortOverride || null
    });
  }

  applyServerEvent(event) {
    if (!event || typeof event !== 'object') return null;
    if (event.type === 'SM_QUNA_BALANCE') {
      const paid = String(event.paidQuna ?? event.balance ?? '0');
      const free = String(event.freeQuna ?? '0');
      this.qunaState = {
        paidQuna: paid,
        freeQuna: free,
        code: Number(event.code || 0),
        updatedAt: Date.now()
      };
      return { ...this.qunaState };
    }
    return null;
  }
}

export default WebCompatibilityAdapter;
