// frontend/js/net/protocol/ExtendedPacketCodecs.js
// Exact Aion Classic 5.0 wire codecs verified against game-server-gameforge Java writeImpl/readImpl:
// Server (payload starts at offset 5 of plaintext buffer):
//   SM_WEATHER (66), SM_MOTION (147), SM_TITLE_INFO (175), SM_BIND_POINT_INFO (235), SM_ABYSS_RANK (237).
// Client (wire opcode = (((op + 0xC4) ^ 0xE5) + 0x0C) ^ 0xDF):
//   CM_MOTION (71), CM_TITLE_SET (139).

export const EXT_SERVER_OPCODES = Object.freeze({
  SM_WEATHER: 66,
  SM_MOTION: 147,
  SM_TITLE_INFO: 175,
  SM_MACRO_LIST: 231,
  SM_BIND_POINT_INFO: 235,
  SM_ABYSS_RANK: 237
});

export const EXT_CLIENT_OPCODES = Object.freeze({
  CM_GATHER: 19,
  CM_MOTION: 71,
  CM_TITLE_SET: 139,
  CM_MACRO_CREATE: 175,
  CM_MACRO_DELETE: 176
});

export function encodeClassicClientOpcode(decodedOp) {
  return ((((((decodedOp + 0xC4) & 0xFFFF) ^ 0xE5) + 0x0C) & 0xFFFF) ^ 0xDF) & 0xFFFF;
}

export function encodeClassicServerOpcode(decodedOp) {
  return ((((decodedOp + 0xC4) & 0xFFFF) ^ 0xD4) & 0xFFFF);
}

const ABYSS_RANK_LABELS_PT = {
  1: 'Soldado Rank 9', 2: 'Soldado Rank 8', 3: 'Soldado Rank 7', 4: 'Soldado Rank 6',
  5: 'Soldado Rank 5', 6: 'Soldado Rank 4', 7: 'Soldado Rank 3', 8: 'Soldado Rank 2',
  9: 'Soldado Rank 1', 10: 'Oficial de 1 Estrela', 11: 'Oficial de 2 Estrelas',
  12: 'Oficial de 3 Estrelas', 13: 'Oficial de 4 Estrelas', 14: 'Oficial de 5 Estrelas',
  15: 'General', 16: 'Grande General', 17: 'Comandante', 18: 'Governador'
};

const ABYSS_RANK_LABELS_EN = {
  1: 'Soldier, Rank 9', 2: 'Soldier, Rank 8', 3: 'Soldier, Rank 7', 4: 'Soldier, Rank 6',
  5: 'Soldier, Rank 5', 6: 'Soldier, Rank 4', 7: 'Soldier, Rank 3', 8: 'Soldier, Rank 2',
  9: 'Soldier, Rank 1', 10: 'Army 1-Star Officer', 11: 'Army 2-Star Officer',
  12: 'Army 3-Star Officer', 13: 'Army 4-Star Officer', 14: 'Army 5-Star Officer',
  15: 'Army General', 16: 'Army Great General', 17: 'Army Commander', 18: 'Army Governor'
};

export function formatAbyssRankName(rankId, isPt = true) {
  const n = Number(rankId);
  if (!Number.isFinite(n) || n <= 0) return isPt ? 'Sem Rank' : 'Unranked';
  const id = Math.max(1, Math.min(18, Math.trunc(n)));
  return (isPt ? ABYSS_RANK_LABELS_PT[id] : ABYSS_RANK_LABELS_EN[id]) || `Rank ${id}`;
}

function asPlainU8(plain, headerBytes, minPayload) {
  if (!(plain instanceof Uint8Array) || !Number.isInteger(headerBytes) || headerBytes < 0) return null;
  if (plain.byteLength < headerBytes + minPayload) return null;
  return plain;
}

function readU64Safe(dv, offset) {
  const lo = dv.getUint32(offset, true);
  const hi = dv.getUint32(offset + 4, true);
  const val = hi * 4294967296 + lo;
  return val <= Number.MAX_SAFE_INTEGER ? val : Number.MAX_SAFE_INTEGER;
}

export function decodeSmWeather(plain, headerBytes = 5) {
  const buf = asPlainU8(plain, headerBytes, 2);
  if (!buf) return null;
  const count = buf[headerBytes + 1];
  const entries = [];
  for (let i = 0; i < count && headerBytes + 2 + i < buf.byteLength; i++) {
    entries.push(buf[headerBytes + 2 + i]);
  }
  return {
    type: 'SM_WEATHER',
    entries,
    primaryCode: entries.length > 0 ? entries[0] : 0
  };
}

export function decodeSmAbyssRank(plain, headerBytes = 5) {
  const buf = asPlainU8(plain, headerBytes, 69);
  if (!buf) return null;
  const dv = new DataView(buf.buffer, buf.byteOffset + headerBytes, buf.byteLength - headerBytes);
  return {
    type: 'SM_ABYSS_RANK',
    ap: readU64Safe(dv, 0),
    rankId: dv.getInt32(8, true),
    rankingPosition: dv.getInt32(12, true),
    percent: dv.getInt32(16, true),
    allKill: dv.getInt32(20, true),
    maxRank: dv.getInt32(24, true),
    dailyKill: dv.getInt32(28, true),
    dailyAp: readU64Safe(dv, 32),
    weeklyKill: dv.getInt32(40, true),
    weeklyAp: readU64Safe(dv, 44),
    lastKill: dv.getInt32(52, true),
    lastAp: readU64Safe(dv, 56)
  };
}

export function decodeSmBindPointInfo(plain, headerBytes = 5) {
  const buf = asPlainU8(plain, headerBytes, 22);
  if (!buf) return null;
  const dv = new DataView(buf.buffer, buf.byteOffset + headerBytes, buf.byteLength - headerBytes);
  const bindPointType = dv.getUint8(0); // 0 = Obelisk, 4 = Kisk (byte 1 is fixed server byte 0x01)
  const mapId = dv.getInt32(2, true);
  const x = dv.getFloat32(6, true);
  const y = dv.getFloat32(10, true);
  const z = dv.getFloat32(14, true);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  const kiskObjId = dv.getInt32(18, true);
  return {
    type: 'SM_BIND_POINT_INFO',
    bindPointType,
    isKisk: bindPointType === 4,
    cleared: bindPointType === 4 && kiskObjId === 0,
    mapId,
    x,
    y,
    z,
    kiskObjId
  };
}

export function decodeSmTitleInfo(plain, headerBytes = 5) {
  const buf = asPlainU8(plain, headerBytes, 2);
  if (!buf) return null;
  const dv = new DataView(buf.buffer, buf.byteOffset + headerBytes, buf.byteLength - headerBytes);
  const len = dv.byteLength;
  const action = dv.getUint8(0);
  if (action === 0) {
    if (len < 4) return null;
    const count = dv.getUint16(2, true);
    const titles = [];
    let off = 4;
    for (let i = 0; i < count && off + 9 <= len; i++) {
      titles.push({
        id: dv.getInt32(off, true),
        remainingSec: dv.getInt32(off + 4, true)
      });
      off += 9;
    }
    return { type: 'SM_TITLE_INFO', action, titles, truncated: titles.length < count };
  }
  if (action === 1) {
    // Verified against SM_TITLE_INFO.java: writeC(1) + writeH(titleId) + writeH(titleId) + writeH(bonusTitleId) [+ writeD(0)]
    if (len < 7) return null;
    return {
      type: 'SM_TITLE_INFO',
      action,
      titleId: dv.getInt16(1, true),
      bonusTitleId: dv.getInt16(5, true)
    };
  }
  if (action === 3) {
    if (len < 7) return null;
    return { type: 'SM_TITLE_INFO', action, playerObjId: dv.getInt32(1, true), titleId: dv.getInt16(5, true) };
  }
  if (action === 6) {
    if (len < 9) return null;
    return { type: 'SM_TITLE_INFO', action, titleId: dv.getInt32(1, true), playerObjId: dv.getInt32(5, true) };
  }
  return { type: 'SM_TITLE_INFO', action };
}

export function decodeSmMotion(plain, headerBytes = 5) {
  const buf = asPlainU8(plain, headerBytes, 3);
  if (!buf) return null;
  const dv = new DataView(buf.buffer, buf.byteOffset + headerBytes, buf.byteLength - headerBytes);
  const len = dv.byteLength;
  const action = dv.getUint8(0);
  if (action === 1) {
    const count = dv.getUint16(1, true);
    const motions = [];
    let off = 3;
    for (let i = 0; i < count && off + 7 <= len; i++) {
      motions.push({
        id: dv.getUint16(off, true),
        remainingSec: dv.getInt32(off + 2, true),
        active: dv.getUint8(off + 6) !== 0
      });
      off += 7;
    }
    return { type: 'SM_MOTION', action, motions, truncated: motions.length < count };
  }
  if (action === 2) {
    if (len < 7) return null;
    return { type: 'SM_MOTION', action, motionId: dv.getUint16(1, true), remainingSec: dv.getInt32(3, true) };
  }
  if (action === 5) {
    if (len < 6) return null;
    const count = dv.getUint16(1, true);
    const entries = [];
    let off = 3;
    for (let i = 0; i < count && off + 3 <= len; i++) {
      entries.push({ motionId: dv.getUint16(off, true), slot: dv.getUint8(off + 2) });
      off += 3;
    }
    if (entries.length === 0) return null;
    return { type: 'SM_MOTION', action, motionId: entries[0].motionId, slot: entries[0].slot, entries };
  }
  if (action === 6) {
    return { type: 'SM_MOTION', action, motionId: dv.getUint16(1, true) };
  }
  if (action === 7) {
    if (len < 19) return null;
    const playerId = dv.getInt32(1, true);
    const activeSlots = {};
    for (let s = 1; s <= 7; s++) {
      const mid = dv.getUint16(5 + (s - 1) * 2, true);
      if (mid > 0) activeSlots[s] = mid;
    }
    return { type: 'SM_MOTION', action, playerId, activeSlots };
  }
  return { type: 'SM_MOTION', action };
}

export function buildCmTitleSetPayload(titleId = -1, bonusTitleId = -1) {
  const buf = new ArrayBuffer(8);
  const dv = new DataView(buf);
  dv.setInt32(0, titleId | 0, true);
  dv.setInt32(4, bonusTitleId | 0, true);
  return new Uint8Array(buf);
}

export function buildCmMotionPayload(motionId = 0, slot = 1) {
  const buf = new ArrayBuffer(6);
  const dv = new DataView(buf);
  dv.setUint8(0, 4); // Classic 5.0 set-motion sub-command
  dv.setUint16(1, 1, true);
  dv.setUint16(3, Math.max(0, Number(motionId) | 0) & 0xFFFF, true);
  dv.setUint8(5, Math.max(1, Math.min(7, Number(slot) | 0)));
  return new Uint8Array(buf);
}

export function buildCmGatherPayload(actionId = 0) {
  const buf = new ArrayBuffer(4);
  new DataView(buf).setInt32(0, actionId | 0, true);
  return new Uint8Array(buf);
}

export function buildCmMacroCreatePayload(slot = 1, macroXml = '') {
  const str = String(macroXml || '');
  const buf = new ArrayBuffer(1 + (str.length + 1) * 2);
  const dv = new DataView(buf);
  dv.setUint8(0, Math.max(1, Math.min(12, Number(slot) | 0)));
  for (let i = 0; i < str.length; i++) {
    dv.setUint16(1 + i * 2, str.charCodeAt(i), true);
  }
  dv.setUint16(1 + str.length * 2, 0, true);
  return new Uint8Array(buf);
}

export function buildCmMacroDeletePayload(slot = 1) {
  return new Uint8Array([Math.max(1, Math.min(12, Number(slot) | 0))]);
}

export function decodeSmMacroList(plain, headerBytes = 5) {
  const buf = asPlainU8(plain, headerBytes, 7);
  if (!buf) return null;
  const dv = new DataView(buf.buffer, buf.byteOffset + headerBytes, buf.byteLength - headerBytes);
  const len = dv.byteLength;
  const playerObjectId = dv.getInt32(0, true);
  const clearList = dv.getUint8(4) !== 0;
  const count = Math.abs(dv.getInt16(5, true));
  const macros = [];
  let off = 7;
  for (let i = 0; i < count && off < len; i++) {
    const slot = dv.getUint8(off++);
    let xml = '';
    while (off + 1 < len) {
      const ch = dv.getUint16(off, true);
      off += 2;
      if (ch === 0) break;
      xml += String.fromCharCode(ch);
    }
    if (slot >= 1 && slot <= 12) macros.push({ slot, xml });
  }
  return { type: 'SM_MACRO_LIST', playerObjectId, clearList, macros };
}
