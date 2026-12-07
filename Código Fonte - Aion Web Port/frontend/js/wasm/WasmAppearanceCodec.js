// frontend/js/wasm/WasmAppearanceCodec.js
// Character appearance 76B binary serialization, AION color codecs, passkey UTF-16LE encoder & terrain height sampler.

/**
 * Maps UI_Create.xml slider widget names and AbstractPlayerInfoPacket named fields
 * to the exact byte offset [0..48] inside the 49-byte slider/feature segment of PlayerAppearance (76B).
 */
export const APPEARANCE_SLIDER_BYTE_MAP = Object.freeze({
  tattoo: 0, feature2: 0,
  faceContour: 1, bump: 1,
  expression: 2, feature1: 2,
  faceExpression: 3,
  jawLine: 4, create_slide_head_01: 4,
  forehead: 5, create_slide_head_02: 5,
  eyeHeight: 6, create_slide_head_03: 6,
  eyeSpace: 7, create_slide_head_04: 7,
  eyeWidth: 8, create_slide_head_05: 8,
  eyeSize: 9, create_slide_head_06: 9,
  eyeShape: 10, create_slide_head_07: 10,
  eyeAngle: 11, create_slide_head_08: 11,
  browHeight: 12, create_slide_head_09: 12,
  browAngle: 13, create_slide_head_10: 13,
  browShape: 14, create_slide_head_11: 14,
  nose: 15, create_slide_head_12: 15,
  noseBridge: 16, create_slide_head_13: 16,
  noseWidth: 17, create_slide_head_14: 17,
  noseTip: 18, create_slide_head_15: 18,
  cheek: 19, create_slide_head_16: 19,
  lipHeight: 20, create_slide_head_17: 20,
  mouthSize: 21, create_slide_head_18: 21,
  lipSize: 22, create_slide_head_19: 22,
  smile: 23, create_slide_head_20: 23,
  lipShape: 24, create_slide_head_21: 24,
  jawHeigh: 25, create_slide_head_22: 25,
  chinJut: 26, create_slide_head_23: 26,
  earShape: 27, create_slide_head_24: 27,
  headSize: 28, create_slide_body_01: 28,
  neck: 29, create_slide_body_02: 29,
  neckLength: 30, create_slide_body_03: 30,
  shoulderSize: 31, create_slide_body_04: 31,
  torso: 32, create_slide_body_05: 32,
  chest: 33, create_slide_body_06: 33,
  waist: 34, create_slide_body_07: 34,
  hips: 35, create_slide_body_08: 35,
  armThickness: 36, create_slide_body_09: 36,
  handSize: 37, create_slide_body_10: 37,
  legThickness: 38, create_slide_body_11: 38,
  footSize: 39, create_slide_body_12: 39,
  facialRate: 40, create_slide_body_13: 40,
  armLength: 42, create_slide_body_15: 42,
  legLength: 43, create_slide_body_16: 43,
  shoulders: 44, create_slide_body_17: 44,
  faceShape: 45, create_slide_head_25: 45
});

export function rgbToAionColor(value, fallback = 0xFFB4C4DF) {
  if (Array.isArray(value) && value.length >= 3) {
    const r = Math.max(0, Math.min(255, Math.round(Number(value[0]) || 0)));
    const g = Math.max(0, Math.min(255, Math.round(Number(value[1]) || 0)));
    const b = Math.max(0, Math.min(255, Math.round(Number(value[2]) || 0)));
    // Aion PlayerAppearance colors (skinRGB, hairRGB, eyeRGB, lipRGB) use Windows COLORREF 0xAABBGGRR
    return ((0xFF << 24) | (b << 16) | (g << 8) | r) >>> 0;
  }
  if (typeof value === 'string') {
    const clean = value.trim();
    if (/^#[0-9a-f]{6}$/i.test(clean)) {
      const hex = parseInt(clean.slice(1), 16);
      const r = (hex >>> 16) & 0xFF;
      const g = (hex >>> 8) & 0xFF;
      const b = hex & 0xFF;
      return ((0xFF << 24) | (b << 16) | (g << 8) | r) >>> 0;
    }
    const parts = clean.split(',').map((s) => Number(s.trim()));
    if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite)) {
      return rgbToAionColor(parts, fallback);
    }
  }
  const n = Number(value);
  if (Number.isFinite(n) && n > 0) return n >>> 0;
  return fallback >>> 0;
}

export function decodeCustomPresetDetailHex(detailHex = '') {
  const clean = String(detailHex || '').trim();
  const out = new Array(49).fill(0);
  const numBytes = Math.min(43, Math.floor(clean.length / 2));
  for (let i = 0; i < numBytes; i++) {
    const b = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    if (Number.isFinite(b)) {
      // Preset <detail> encodes 43 appearance slider bytes aligned starting at jawLine/contour area (offset 3..45)
      const dstIdx = i + 3;
      if (dstIdx < 49) out[dstIdx] = b & 0xFF;
    }
  }
  out[41] = 0;
  return out;
}

export function serializeAppearance76(appearance = {}) {
  const app = (appearance && typeof appearance === 'object') ? appearance : {};
  const out = new Uint8Array(76);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, (Number(app.voice) || 0) >>> 0, true);
  dv.setUint32(4, rgbToAionColor(app.skinRGB, 0xFFB4C4DF), true);
  dv.setUint32(8, rgbToAionColor(app.hairRGB, 0xFF20283A), true);
  dv.setUint32(12, rgbToAionColor(app.eyeRGB, 0xFF886644), true);
  dv.setUint32(16, rgbToAionColor(app.lipRGB, 0xFF6969B5), true);
  out[20] = Math.max(0, Math.min(255, Number(app.face ?? 1) || 0)) & 0xFF;
  dv.setUint16(21, Math.max(0, Math.min(65535, Number(app.hair ?? 1) || 0)) >>> 0, true);

  const sliderSrc = Array.isArray(app.sliders) ? app.sliders : [];
  for (let i = 0; i < 49; i++) {
    out[23 + i] = Number(sliderSrc[i] ?? 0) & 0xFF;
  }
  for (const [key, byteIdx] of Object.entries(APPEARANCE_SLIDER_BYTE_MAP)) {
    if (app[key] !== undefined && app[key] !== null) {
      const raw = Number(app[key]);
      out[23 + byteIdx] = (Number.isFinite(raw) ? (raw < 0 ? (256 + Math.max(-127, Math.round(raw))) : Math.min(255, Math.round(raw))) : 0) & 0xFF;
    }
  }
  if (app.sliderValues && typeof app.sliderValues === 'object') {
    for (const [key, val] of Object.entries(app.sliderValues)) {
      const byteIdx = APPEARANCE_SLIDER_BYTE_MAP[key];
      if (byteIdx !== undefined) {
        const raw = Number(val);
        out[23 + byteIdx] = (Number.isFinite(raw) ? (raw < 0 ? (256 + Math.max(-127, Math.round(raw))) : Math.min(255, Math.round(raw))) : 0) & 0xFF;
      }
    }
  }
  out[23 + 41] = 0;
  out[23 + 46] = 0;
  out[23 + 47] = 0;
  out[23 + 48] = 0;

  const rawH = app.height !== undefined
    ? Number(app.height)
    : (Number(app.heightPercent || 100) * 0.01);
  const heightF = Math.max(0.85, Math.min(1.15, Number.isFinite(rawH) && rawH > 0 ? rawH : 1.0));
  dv.setFloat32(72, heightF, true);
  return out;
}

export function encodePasskey48(pinStr = '') {
  const out = new Uint8Array(48);
  const clean = String(pinStr || '').slice(0, 23);
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i) & 0xFFFF;
    out[i * 2] = code & 0xFF;
    out[i * 2 + 1] = (code >>> 8) & 0xFF;
  }
  return out;
}

/**
 * AION PlayerAppearance colors (skinRGB, hairRGB, eyeRGB, lipRGB) use Windows COLORREF 0xAABBGGRR
 * (byte 0 = R, byte 1 = G, byte 2 = B; e.g. cosmetic_items.xml hair_color 255 = Red, 16711680 = Blue).
 * Returns [r, g, b] in 0..1 or null.
 */
export function aionAppearanceColorToRgb(value) {
  const v = Number(value) >>> 0;
  if (!v || (v & 0xFFFFFF) === 0) return null;
  return [(v & 0xFF) / 255, ((v >>> 8) & 0xFF) / 255, ((v >>> 16) & 0xFF) / 255];
}

/**
 * AION equipment item dye colors (vis.color, DyeAction.java) use 0x00RRGGBB ints
 * (e.g. Integer.parseInt("1f87f5", 16) for "Dye: Blue"). 0 means "no dye".
 * Returns [r, g, b] in 0..1 or null.
 */
export function aionDyeColorToRgb(value) {
  const v = Number(value) >>> 0;
  if (!v || (v & 0xFFFFFF) === 0) return null;
  return [((v >>> 16) & 0xFF) / 255, ((v >>> 8) & 0xFF) / 255, (v & 0xFF) / 255];
}

export function aionColorToRgb(value) {
  return aionAppearanceColorToRgb(value);
}

export function sampleHeightFromTerrainMesh(terrain, wx, wz) {
  if (!terrain?.vertices || terrain.vertexCount < 4) return 0;
  const gridDim = Math.round(Math.sqrt(terrain.vertexCount));
  if (gridDim * gridDim !== terrain.vertexCount) return terrain.vertices[Math.floor(terrain.vertexCount / 2) * 8 + 1] || 0;
  const verts = terrain.vertices;
  const minX = verts[0];
  const maxX = verts[(gridDim - 1) * 8];
  const minZ = verts[2];
  const maxZ = verts[((gridDim - 1) * gridDim) * 8 + 2];
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  const u = Math.max(0, Math.min(1, (wx - minX) / (Math.abs(spanX) < 1e-4 ? 1e-4 : spanX))) * (gridDim - 1);
  const v = Math.max(0, Math.min(1, (wz - minZ) / (Math.abs(spanZ) < 1e-4 ? 1e-4 : spanZ))) * (gridDim - 1);
  const ix = Math.min(gridDim - 2, Math.floor(u));
  const iz = Math.min(gridDim - 2, Math.floor(v));
  const fx = u - ix;
  const fz = v - iz;
  const surf = terrain.surfaceIds;
  if (surf && surf.length >= gridDim * gridDim && surf[iz * gridDim + ix] === 0x3F) {
    return Number.NaN;
  }
  const h00 = verts[(iz * gridDim + ix) * 8 + 1] || 0;
  const h10 = verts[(iz * gridDim + ix + 1) * 8 + 1] || 0;
  const h01 = verts[((iz + 1) * gridDim + ix) * 8 + 1] || 0;
  const h11 = verts[((iz + 1) * gridDim + ix + 1) * 8 + 1] || 0;
  return (h00 * (1 - fx) + h10 * fx) * (1 - fz) + (h01 * (1 - fx) + h11 * fx) * fz;
}
