// frontend/js/scene/CryPrtParser.js
// Clean-room parser for CryEngine binary .prt particle effect libraries (Effects/Effects_Meshes.pak).
// Decodes CRY v2 3007-byte particle records, group hierarchies, child sub-emitters, DDS paths, colors & bounds.

const PRT_HEADER_SIZE = 15;
const PRT_RECORD_STRIDE = 3007;

function readNullTermAscii(bytes, offset, maxLen) {
  let end = offset;
  const limit = Math.min(bytes.length, offset + maxLen);
  while (end < limit && bytes[end] !== 0) end++;
  let out = '';
  for (let i = offset; i < end; i++) out += String.fromCharCode(bytes[i]);
  return out.trim();
}

export function normalizePrtTexPath(rawPath = '') {
  const clean = String(rawPath || '').replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (!clean) return '';
  return clean.toLowerCase();
}

/**
 * Parses a CryEngine binary .prt library buffer into an indexed list of emitter definitions.
 */
export function parseCryPrtLibrary(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < PRT_HEADER_SIZE) {
    return null;
  }
  if (bytes[0] !== 0x43 || bytes[1] !== 0x52 || bytes[2] !== 0x59) { // 'CRY'
    return null;
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = dv.getUint32(3, true);
  const subVersion = dv.getUint32(7, true);
  const count = dv.getUint32(11, true);
  if (count <= 0 || PRT_HEADER_SIZE + count * PRT_RECORD_STRIDE > bytes.byteLength) {
    return null;
  }

  const records = [];
  const byLowerName = new Map();

  for (let i = 0; i < count; i++) {
    const base = PRT_HEADER_SIZE + i * PRT_RECORD_STRIDE;
    const name = readNullTermAscii(bytes, base + 0x000, 128);
    const texPath = normalizePrtTexPath(readNullTermAscii(bytes, base + 0x080, 128));
    const objPath = normalizePrtTexPath(readNullTermAscii(bytes, base + 0x180, 128));
    const childName = readNullTermAscii(bytes, base + 0x300, 128);
    const isGroup = dv.getUint32(base + 0x49c, true) === 1 && !texPath && !objPath;

    const rate = dv.getFloat32(base + 0x4c4, true);
    const spreadMinX = dv.getFloat32(base + 0x528, true);
    const spreadMaxX = dv.getFloat32(base + 0x52c, true);
    const spreadMinY = dv.getFloat32(base + 0x530, true);
    const spreadMaxY = dv.getFloat32(base + 0x534, true);

    const r0 = dv.getFloat32(base + 0x5ec, true);
    const g0 = dv.getFloat32(base + 0x5f0, true);
    const b0 = dv.getFloat32(base + 0x5f4, true);
    const aPeak = dv.getFloat32(base + 0x608, true);

    const lifeMin = dv.getFloat32(base + 0x70c, true);
    const lifeMax = dv.getFloat32(base + 0x710, true);
    const sizeMin = dv.getFloat32(base + 0x72c, true);
    const sizeMax = dv.getFloat32(base + 0x730, true);

    const validRgb = Number.isFinite(r0) && Number.isFinite(g0) && Number.isFinite(b0) && (r0 + g0 + b0) > 1.0 && r0 <= 255 && g0 <= 255 && b0 <= 255;
    const color = validRgb
      ? [Math.max(0.05, r0 / 255), Math.max(0.05, g0 / 255), Math.max(0.05, b0 / 255)]
      : [1.0, 0.96, 0.86];
    const alpha = (Number.isFinite(aPeak) && aPeak > 1 && aPeak <= 255)
      ? Math.max(0.06, Math.min(1.0, aPeak / 255))
      : 0.72;

    const sx = Number.isFinite(spreadMinX) && Number.isFinite(spreadMaxX)
      ? Math.max(Math.abs(spreadMinX), Math.abs(spreadMaxX))
      : 0;
    const sy = Number.isFinite(spreadMinY) && Number.isFinite(spreadMaxY)
      ? Math.max(Math.abs(spreadMinY), Math.abs(spreadMaxY))
      : 0;
    const spreadRadius = Math.max(0, Math.min(60, Math.max(sx, sy)));

    const rec = {
      index: i,
      name,
      lowerName: name.toLowerCase(),
      texPath,
      objPath,
      childName,
      isGroup,
      rate: Number.isFinite(rate) && rate > 0 && rate < 500 ? rate : 2.0,
      spreadRadius,
      color,
      alpha,
      lifeMin: Number.isFinite(lifeMin) && lifeMin > 0.05 && lifeMin < 120 ? lifeMin : 3.0,
      lifeMax: Number.isFinite(lifeMax) && lifeMax > 0.05 && lifeMax < 120 ? lifeMax : 6.0,
      sizeMin: Number.isFinite(sizeMin) && sizeMin > 0.01 && sizeMin < 200 ? sizeMin : 1.0,
      sizeMax: Number.isFinite(sizeMax) && sizeMax > 0.01 && sizeMax < 200 ? sizeMax : 2.0
    };
    records.push(rec);
    if (rec.lowerName) byLowerName.set(rec.lowerName, rec);
  }

  return { version, subVersion, count, records, byLowerName };
}

/**
 * Resolves a Mission XML ParticleEffect name (e.g. "env_login.V5.star") into concrete leaf render emitters
 * by expanding CryEngine group children and child sub-emitters inside the parsed .prt library.
 */
export function resolvePrtEffectEmitters(library, effectName) {
  if (!library?.records?.length || !effectName) return [];
  const lower = String(effectName).trim().toLowerCase();
  const root = library.byLowerName.get(lower);
  if (!root) return [];

  const resolved = [];
  const visited = new Set();

  const collectFrom = (rec, inheritedSpread = 0) => {
    if (!rec || visited.has(rec.index)) return;
    visited.add(rec.index);

    const effSpread = Math.max(inheritedSpread, rec.spreadRadius || 0);

    if (rec.isGroup) {
      // CryEngine .prt stores a group's child records immediately after the group header until the next
      // non-_sec group header (even when a child record retained a copied prefix like magicroom_effect.candle1).
      const parts = rec.lowerName.split('.');
      const libPrefix = parts.length >= 1 ? `${parts[0]}.` : '';
      const groupPrefix = parts.length >= 2 ? `${parts[0]}.${parts[1]}.` : `${rec.lowerName}.`;
      for (let j = rec.index + 1; j < library.records.length; j++) {
        const cand = library.records[j];
        if (cand.isGroup) {
          if (!cand.lowerName.startsWith(groupPrefix) || !cand.lowerName.includes('_sec')) break;
          continue;
        }
        if (libPrefix && !cand.lowerName.startsWith(libPrefix)) break;
        collectFrom(cand, effSpread);
      }
      return;
    }

    if (rec.childName) {
      const childRec = library.byLowerName.get(rec.childName.toLowerCase());
      if (childRec) {
        collectFrom(childRec, effSpread);
        // If parent is just a carrier with generic part.dds and spawns visible _sec child sprites, prefer the visible child
        if (/share\/part\.dds$/i.test(rec.texPath)) {
          return;
        }
      }
    }

    if (rec.texPath) {
      resolved.push({
        ...rec,
        spreadRadius: effSpread
      });
    }
  };

  collectFrom(root, 0);
  return resolved;
}
