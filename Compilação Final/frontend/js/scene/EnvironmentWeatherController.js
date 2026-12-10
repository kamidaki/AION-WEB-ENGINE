// frontend/js/scene/EnvironmentWeatherController.js
// Native CryEngine particles.lst decoder, continuous Atreia TimeEnvOption + SM_WEATHER lighting solver,
// elemental skill VFX style classifier, .prt objPath .cgf mesh cache, and entity.vfxState lighting helper.

function readAsciiZ(bytes, offset, maxLen) {
  let end = offset;
  const limit = Math.min(bytes.byteLength, offset + maxLen);
  while (end < limit && bytes[end] !== 0) end++;
  let out = '';
  for (let i = offset; i < end; i++) {
    const ch = bytes[i];
    if (ch >= 32 && ch < 127) out += String.fromCharCode(ch);
  }
  return out.trim();
}

/**
 * Parses CryEngine Aion levels/<lvl>/particles.lst (supports AION binary header + generic ASCII/XML entries).
 * Returns emitter records compatible with VfxParticleSystem.setSceneEffects().
 */
export function parseParticlesLst(rawBytes) {
  if (!(rawBytes instanceof Uint8Array) || rawBytes.byteLength < 8) return [];
  const emitters = [];
  const isAionBin = rawBytes[0] === 0x41 && rawBytes[1] === 0x49 && rawBytes[2] === 0x4F && rawBytes[3] === 0x4E;
  if (isAionBin && rawBytes.byteLength >= 16) {
    const dv = new DataView(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);
    const ver = dv.getUint32(4, true);
    const count = dv.getUint32(8, true);
    const countAlt = dv.getUint32(12, true);
    const recCount = (count > 0 && count <= 8192) ? count : ((countAlt > 0 && countAlt <= 8192) ? countAlt : 0);
    const bodyLen = rawBytes.byteLength - 16;
    const recSize = (ver <= 4 && recCount > 0 && (bodyLen % recCount) === 0) ? (bodyLen / recCount) : 0;
    if (recCount > 0 && recSize >= 80 && recSize <= 512) {
      for (let i = 0; i < recCount; i++) {
        const base = 16 + i * recSize;
        const name = readAsciiZ(rawBytes, base, 64);
        if (!name) continue;
        const cryX = dv.getFloat32(base + 64, true);
        const cryY = dv.getFloat32(base + 68, true);
        const cryZ = dv.getFloat32(base + 72, true);
        const scale = dv.getFloat32(base + 76, true);
        if (!Number.isFinite(cryX) || !Number.isFinite(cryY) || !Number.isFinite(cryZ)) continue;
        const objPath = recSize >= 144 ? readAsciiZ(rawBytes, base + 80, 64).replace(/\\/g, '/').toLowerCase() : '';
        emitters.push({
          name: `ParticlesLst_${i}`,
          layer: 'ParticlesLst',
          pos: [cryX, cryZ, -cryY],
          scale: Number.isFinite(scale) && scale > 0.05 && scale < 50 ? scale : 1.0,
          effectName: name,
          objPath: objPath.endsWith('.cgf') ? objPath : ''
        });
      }
      return emitters;
    }
    return emitters;
  }
  // Fallback text / XML listing parser (effectName x y z [scale] [objPath])
  let text = '';
  try {
    text = new TextDecoder('utf-8', { fatal: false }).decode(rawBytes);
  } catch {
    return emitters;
  }
  for (const m of text.matchAll(/<(?:Particle|Effect)\b([^>]+?)\/?>/gi)) {
    const attrs = {};
    for (const am of m[1].matchAll(/([A-Za-z0-9_]+)\s*=\s*"([^"]*)"/g)) attrs[am[1].toLowerCase()] = am[2];
    const effectName = (attrs.name || attrs.effect || attrs.particleeffect || '').trim();
    const parts = (attrs.pos || '').split(',').map(Number);
    if (!effectName || parts.length < 3 || !parts.every(Number.isFinite)) continue;
    const sc = Number(attrs.scale);
    emitters.push({
      name: `ParticlesLst_${emitters.length}`,
      layer: 'ParticlesLst',
      pos: [parts[0], parts[2], -parts[1]],
      scale: Number.isFinite(sc) && sc > 0 ? sc : 1.0,
      effectName,
      objPath: String(attrs.geometry || attrs.object || attrs.objpath || '').replace(/\\/g, '/').toLowerCase()
    });
  }
  if (emitters.length > 0) return emitters;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//') || line.startsWith(';')) continue;
    const cols = line.split(/[\s,;]+/);
    if (cols.length >= 4 && /^[A-Za-z0-9_.-]+$/.test(cols[0])) {
      const x = Number(cols[1]), y = Number(cols[2]), z = Number(cols[3]);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      const sc = Number(cols[4]);
      const obj = (cols[5] && /\.cgf$/i.test(cols[5])) ? cols[5].replace(/\\/g, '/').toLowerCase() : '';
      emitters.push({
        name: `ParticlesLst_${emitters.length}`,
        layer: 'ParticlesLst',
        pos: [x, z, -y],
        scale: Number.isFinite(sc) && sc > 0 ? sc : 1.0,
        effectName: cols[0],
        objPath: obj
      });
    }
  }
  return emitters;
}

const TOD_KEYFRAMES = [
  { min: 0,    sunMul: [0.32, 0.40, 0.68], ambMul: [0.44, 0.50, 0.74], fogMul: [0.30, 0.36, 0.56], elev: 0.25 },
  { min: 300,  sunMul: [0.45, 0.48, 0.72], ambMul: [0.54, 0.56, 0.76], fogMul: [0.46, 0.48, 0.66], elev: 0.28 },
  { min: 420,  sunMul: [1.06, 0.84, 0.68], ambMul: [0.92, 0.84, 0.80], fogMul: [0.98, 0.84, 0.74], elev: 0.42 },
  { min: 600,  sunMul: [1.02, 0.99, 0.96], ambMul: [1.00, 1.00, 1.00], fogMul: [1.00, 1.00, 1.00], elev: 0.78 },
  { min: 840,  sunMul: [1.00, 1.00, 1.00], ambMul: [1.00, 1.00, 1.00], fogMul: [1.00, 1.00, 1.00], elev: 0.84 },
  { min: 1080, sunMul: [1.10, 0.78, 0.56], ambMul: [0.90, 0.78, 0.74], fogMul: [0.96, 0.76, 0.64], elev: 0.38 },
  { min: 1260, sunMul: [0.48, 0.50, 0.76], ambMul: [0.56, 0.58, 0.80], fogMul: [0.44, 0.48, 0.68], elev: 0.28 },
  { min: 1440, sunMul: [0.32, 0.40, 0.68], ambMul: [0.44, 0.50, 0.74], fogMul: [0.30, 0.36, 0.56], elev: 0.25 }
];

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function mulRgb3(base, mul, wRgb = [1, 1, 1], blend = 0.65) {
  const r = Number(base?.[0] ?? 0.8);
  const g = Number(base?.[1] ?? 0.8);
  const b = Number(base?.[2] ?? 0.8);
  return [
    r * lerp(1.0, mul[0], blend) * wRgb[0],
    g * lerp(1.0, mul[1], blend) * wRgb[1],
    b * lerp(1.0, mul[2], blend) * wRgb[2]
  ];
}

export function classifyWeatherCode(weatherCode = 0) {
  const n = Number(weatherCode);
  const code = Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0;
  if (code === 0) return { code, label: 'clear', precipKind: 'none', precipIntensity: 0, sunScale: 1.0, fogScale: 1.0, tint: [1, 1, 1] };
  if (code <= 2) return { code, label: 'overcast', precipKind: 'none', precipIntensity: 0, sunScale: 0.78, fogScale: 1.35, tint: [0.88, 0.91, 0.96] };
  if (code <= 5) return { code, label: 'rain', precipKind: 'rain', precipIntensity: 0.55 + (code - 3) * 0.18, sunScale: 0.62, fogScale: 1.65, tint: [0.76, 0.82, 0.92] };
  if (code <= 7) return { code, label: 'storm', precipKind: 'rain', precipIntensity: 1.0, sunScale: 0.46, fogScale: 2.05, tint: [0.64, 0.72, 0.86] };
  return { code, label: 'snow', precipKind: 'snow', precipIntensity: Math.min(1.0, 0.5 + (code - 8) * 0.16), sunScale: 0.84, fogScale: 1.75, tint: [0.90, 0.94, 1.02] };
}

/**
 * Computes continuous TimeEnvOption lighting blended with SM_WEATHER conditions without mutating baseLighting.
 */
export function computeTimeOfDayAndWeatherLighting(baseLighting, gameMinutes = 720, weatherCode = 0, { weatherEnabled = true, timeBlend = 0.62 } = {}) {
  const base = baseLighting || {};
  const mins = Number.isFinite(Number(gameMinutes)) ? (((Number(gameMinutes) % 1440) + 1440) % 1440) : 720;
  let k0 = TOD_KEYFRAMES[0], k1 = TOD_KEYFRAMES[TOD_KEYFRAMES.length - 1];
  for (let i = 0; i < TOD_KEYFRAMES.length - 1; i++) {
    if (mins >= TOD_KEYFRAMES[i].min && mins <= TOD_KEYFRAMES[i + 1].min) {
      k0 = TOD_KEYFRAMES[i];
      k1 = TOD_KEYFRAMES[i + 1];
      break;
    }
  }
  const span = Math.max(1, k1.min - k0.min);
  const rawT = (mins - k0.min) / span;
  const t = rawT * rawT * (3 - 2 * rawT); // smoothstep
  const sunMul = [lerp(k0.sunMul[0], k1.sunMul[0], t), lerp(k0.sunMul[1], k1.sunMul[1], t), lerp(k0.sunMul[2], k1.sunMul[2], t)];
  const ambMul = [lerp(k0.ambMul[0], k1.ambMul[0], t), lerp(k0.ambMul[1], k1.ambMul[1], t), lerp(k0.ambMul[2], k1.ambMul[2], t)];
  const fogMul = [lerp(k0.fogMul[0], k1.fogMul[0], t), lerp(k0.fogMul[1], k1.fogMul[1], t), lerp(k0.fogMul[2], k1.fogMul[2], t)];
  const weather = weatherEnabled ? classifyWeatherCode(weatherCode) : classifyWeatherCode(0);
  const sunTint = [weather.tint[0] * weather.sunScale, weather.tint[1] * weather.sunScale, weather.tint[2] * weather.sunScale];
  const azim = ((mins - 360) / 1440) * Math.PI * 2.0;
  const elev = lerp(k0.elev, k1.elev, t);
  const horiz = Math.sqrt(Math.max(0.05, 1.0 - elev * elev));
  const baseDir = Array.isArray(base.sunDir) && base.sunDir.length >= 3 ? base.sunDir : [0.45, 0.78, 0.42];
  const dx = lerp(baseDir[0], Math.cos(azim) * horiz, timeBlend * 0.55);
  const dy = lerp(baseDir[1], elev, timeBlend * 0.55);
  const dz = lerp(baseDir[2], Math.sin(azim) * horiz, timeBlend * 0.55);
  const dLen = Math.hypot(dx, dy, dz) || 1.0;
  const baseFogD = Number(base.fogDensity || 0);
  return {
    sunDir: [dx / dLen, dy / dLen, dz / dLen],
    sunColor: mulRgb3(base.sunColor || [1.0, 0.96, 0.9], sunMul, sunTint, timeBlend),
    ambientColor: mulRgb3(base.ambientColor || [0.55, 0.62, 0.75], ambMul, weather.tint, timeBlend * 0.85),
    fogColor: mulRgb3(base.fogColor || [0.65, 0.78, 0.92], fogMul, weather.tint, timeBlend * 0.9),
    fogDensity: baseFogD > 0 ? Math.min(0.018, baseFogD * weather.fogScale) : (weather.precipIntensity > 0 ? 0.0012 * weather.precipIntensity : 0),
    weather
  };
}

export function resolveSkillVfxStyle(tpl = null, phase = 'impact') {
  const text = `${tpl?.name || ''} ${tpl?.subType || ''} ${tpl?.targetProperty || ''} ${tpl?.element || ''}`.toLowerCase();
  const isCast = phase === 'cast';
  if (/heal|cure|recover|revive|bless|light|holy/.test(text)) {
    return { bucket: 'gold', color: [0.62, 1.0, 0.68], motion: isCast ? 'ring' : 'spiral', radius: isCast ? 1.05 : 1.35 };
  }
  if (/fire|flame|blaze|burn|lava|inferno|meteor|flare/.test(text)) {
    return { bucket: 'gold', color: [1.0, 0.42, 0.14], motion: isCast ? 'spiral' : 'radial', radius: isCast ? 0.9 : 1.45 };
  }
  if (/ice|frost|cold|freeze|glacial|water|aqua|winter/.test(text)) {
    return { bucket: 'magic', color: [0.46, 0.88, 1.0], motion: isCast ? 'ring' : 'radial', radius: isCast ? 0.95 : 1.35 };
  }
  if (/wind|storm|thunder|lightning|shock|tempest|gale/.test(text)) {
    return { bucket: 'magic', color: [0.58, 0.98, 0.90], motion: isCast ? 'spiral' : 'radial', radius: 1.3 };
  }
  if (/earth|stone|root|poison|venom|nature|vine/.test(text)) {
    return { bucket: 'smoke', color: [0.58, 0.86, 0.36], motion: isCast ? 'ring' : 'radial', radius: 1.25 };
  }
  if (/dark|shadow|curse|doom|fear|soul|abyss|void|blood|drain/.test(text)) {
    return { bucket: 'magic', color: [0.76, 0.34, 1.0], motion: isCast ? 'spiral' : 'radial', radius: 1.35 };
  }
  if (/buff|shield|guard|barrier|stance|aura/.test(text)) {
    return { bucket: 'gold', color: [1.0, 0.88, 0.46], motion: 'ring', radius: 1.15 };
  }
  return { bucket: 'gold', color: [1.0, 0.78, 0.44], motion: isCast ? 'ring' : 'radial', radius: isCast ? 0.8 : 1.05 };
}

/**
 * Applies active entity.vfxState (hitFlashUntil, enchantGlow, spawnFadeStart) onto a draw lighting snapshot.
 */
export function applyEntityVfxStateToLighting(drawLighting, vfxState, nowPerfMs) {
  if (!drawLighting || !vfxState) return drawLighting;
  let out = drawLighting;
  const ensureClone = () => (out === drawLighting ? (out = { ...drawLighting }) : out);
  if (vfxState.hitFlashUntil > nowPerfMs) {
    const k = Math.max(0, Math.min(1, (vfxState.hitFlashUntil - nowPerfMs) / 220));
    const fc = Array.isArray(vfxState.hitFlashColor) ? vfxState.hitFlashColor : [1.0, 0.86, 0.65];
    const baseAmb = Array.isArray(drawLighting.ambientColor) ? drawLighting.ambientColor : [0.55, 0.58, 0.64];
    const c = ensureClone();
    c.ambientColor = [baseAmb[0] + fc[0] * k * 0.95, baseAmb[1] + fc[1] * k * 0.95, baseAmb[2] + fc[2] * k * 0.95];
    c.emissiveStrength = Math.max(Number(drawLighting.emissiveStrength) || 0, k * 0.75);
  }
  if (vfxState.enchantGlow) {
    const pulse = 0.65 + 0.35 * Math.sin(nowPerfMs * 0.006);
    const c = ensureClone();
    c.emissiveStrength = Math.max(Number(c.emissiveStrength) || 0, Math.min(1.2, (Number(vfxState.enchantGlow.emissive) || 1.2) * 0.28 * pulse));
  }
  if (vfxState.spawnFadeStart > 0 && vfxState.spawnFadeDuration > 0) {
    const elapsed = nowPerfMs - vfxState.spawnFadeStart;
    if (elapsed >= 0 && elapsed < vfxState.spawnFadeDuration) {
      const c = ensureClone();
      c.opacity = Math.max(0.08, Math.min(1.0, elapsed / vfxState.spawnFadeDuration)) * (Number.isFinite(Number(drawLighting.opacity)) ? Number(drawLighting.opacity) : 1.0);
    }
  }
  return out;
}

const _particleMeshInflight = new WeakMap();
const MAX_PARTICLE_OBJ_MESHES = 64;

export async function loadParticleObjMeshAsync(wasmClient, backend, meshCache, objPath) {
  if (!wasmClient || !backend || backend.disposed || !meshCache || !objPath) return null;
  const key = String(objPath).replace(/\\/g, '/').toLowerCase();
  if (meshCache.has(key)) return meshCache.get(key);
  let inflight = _particleMeshInflight.get(meshCache);
  if (!inflight) {
    inflight = new Map();
    _particleMeshInflight.set(meshCache, inflight);
  }
  if (inflight.has(key)) return inflight.get(key);
  const task = (async () => {
    try {
      if (typeof wasmClient.locateAndMountMissingPaks === 'function') {
        await wasmClient.locateAndMountMissingPaks([key]).catch(() => {});
      }
      if (backend.disposed) return null;
      const decoded = typeof wasmClient.loadCgfFromPakAsync === 'function'
        ? await wasmClient.loadCgfFromPakAsync(key, 0.01)
        : null;
      if (backend.disposed || !decoded?.indices?.length || (!decoded.vertices?.length && !decoded.vertices48?.length)) return null;
      const is48 = Boolean(decoded.vertices48?.byteLength > 0);
      const vData = is48 ? decoded.vertices48 : decoded.vertices;
      const gpuVertexBuffer = backend.createBuffer('vertex', vData, 'static');
      if (!gpuVertexBuffer) return null;
      const gpuIndexBuffer = backend.createBuffer('index', decoded.indices, 'static');
      if (!gpuIndexBuffer) {
        backend.deleteBuffer?.(gpuVertexBuffer);
        return null;
      }
      if (!meshCache.has(key) && meshCache.size >= MAX_PARTICLE_OBJ_MESHES) {
        const oldKey = meshCache.keys().next().value;
        const oldMesh = oldKey !== undefined ? meshCache.get(oldKey) : null;
        if (oldKey !== undefined) meshCache.delete(oldKey);
        if (oldMesh?.gpuVertexBuffer) backend.deleteBuffer?.(oldMesh.gpuVertexBuffer);
        if (oldMesh?.gpuIndexBuffer) backend.deleteBuffer?.(oldMesh.gpuIndexBuffer);
      }
      const mesh = {
        gpuVertexBuffer,
        gpuIndexBuffer,
        indexCount: decoded.indices.length,
        indexType: decoded.indices instanceof Uint32Array ? 32 : 16,
        vertexStride: is48 ? 48 : 32
      };
      meshCache.set(key, mesh);
      return mesh;
    } catch {
      return null;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, task);
  return task;
}
