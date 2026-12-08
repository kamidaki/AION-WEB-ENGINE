// frontend/js/wasm/LevelEnvironmentHelpers.js
// Native CryEngine level environment binary/XML decoders:
// - staticDeferredLights.lst (220-byte v3 records verified via Cry3DEngine.dll LoadStaticDeferredLightSources)
// - levels/<lvl>/materials.xml WaterVolume material definitions
// - Concave-safe XZ ear-clipping triangulator for river/lake WaterVolumes.

function readAsciiZ(bytes, offset, maxLen) {
  let end = offset;
  const limit = Math.min(bytes.byteLength, offset + maxLen);
  while (end < limit && bytes[end] !== 0) end++;
  if (end <= offset) return '';
  let s = '';
  for (let i = offset; i < end; i++) s += String.fromCharCode(bytes[i]);
  return s.trim();
}

/**
 * Parses CryEngine AION levels/<lvl>/staticdeferredlights.lst binary file.
 * Header (16 bytes): "AION", uint32 v1 (=1), uint32 v2 (=3), uint32 count.
 * Record (220 bytes / 0xDC):
 *   0x00 name[64], 0x40 uint32 flags, 0x44 float pos[3] (Cry X,Y,Z),
 *   0x50 float color[4] (RGBA), 0x60 float innerRadius, 0x64 float radius,
 *   0x68 float intensity, 0x6C projectorTex[64].
 */
export function parseStaticDeferredLightsLst(rawBytes) {
  if (!(rawBytes instanceof Uint8Array) || rawBytes.byteLength < 16) return [];
  if (rawBytes[0] !== 0x41 || rawBytes[1] !== 0x49 || rawBytes[2] !== 0x4F || rawBytes[3] !== 0x4E) {
    return [];
  }
  const dv = new DataView(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);
  const count = dv.getUint32(12, true);
  const RECORD_SIZE = 220;
  const maxCount = Math.min(count, Math.floor((rawBytes.byteLength - 16) / RECORD_SIZE));
  const lights = [];

  for (let i = 0; i < maxCount; i++) {
    const base = 16 + i * RECORD_SIZE;
    const cryX = dv.getFloat32(base + 0x44, true);
    const cryY = dv.getFloat32(base + 0x48, true);
    const cryZ = dv.getFloat32(base + 0x4C, true);
    const r = dv.getFloat32(base + 0x50, true);
    const g = dv.getFloat32(base + 0x54, true);
    const b = dv.getFloat32(base + 0x58, true);
    const radius = dv.getFloat32(base + 0x64, true);
    const intensity = dv.getFloat32(base + 0x68, true);

    if (!Number.isFinite(cryX) || !Number.isFinite(cryY) || !Number.isFinite(cryZ)) continue;
    if (!Number.isFinite(radius) || radius < 0.25 || radius > 300.0) continue;
    if (!Number.isFinite(intensity) || intensity <= 0.01) continue;

    const maxC = Math.max(r, g, b, 1e-4);
    const scaleC = maxC > 1.5 ? (1.0 / maxC) : 1.0;
    lights.push({
      name: readAsciiZ(rawBytes, base, 64) || `StaticDeferredLight_${i}`,
      layer: 'StaticDeferredLights',
      pos: [cryX, cryZ, -cryY],
      color: [
        Math.max(0, Math.min(1.5, r * scaleC)),
        Math.max(0, Math.min(1.5, g * scaleC)),
        Math.max(0, Math.min(1.5, b * scaleC))
      ],
      radius,
      intensity: Math.min(3.5, Math.max(0.05, intensity))
    });
  }
  return lights;
}

function parseXmlAttrs(attrText) {
  const out = {};
  const re = /([A-Za-z0-9_:-]+)\s*=\s*"([^"]*)"/g;
  let m;
  while ((m = re.exec(attrText)) !== null) {
    out[m[1]] = m[2];
  }
  return out;
}

/**
 * Parses levels/<lvl>/materials.xml to extract WaterVolume sub-materials and authentic CryEngine
 * water color/opacity/reflection/tiling parameters.
 */
export function parseLevelWaterMaterialsXml(xmlText) {
  const byKey = new Map();
  let defaultWaterTint = null;
  if (!xmlText || typeof xmlText !== 'string') {
    return { byKey, defaultWaterTint };
  }

  const registerMat = (groupName, subName, matAttrs, pubAttrs) => {
    const shader = String(matAttrs.Shader || '');
    const isWater = /water/i.test(shader) || /water/i.test(groupName) || /water/i.test(subName);
    if (!isWater) return;

    const r = Number(pubAttrs.colorr ?? pubAttrs.ColorR);
    const g = Number(pubAttrs.colorg ?? pubAttrs.ColorG);
    const b = Number(pubAttrs.colorb ?? pubAttrs.ColorB);
    const color = (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b))
      ? [Math.max(0.02, Math.min(1.0, r)), Math.max(0.02, Math.min(1.0, g)), Math.max(0.02, Math.min(1.0, b))]
      : [0.10, 0.35, 0.36];
    const opacityRaw = Number(pubAttrs.opacity ?? matAttrs.Opacity);
    const opacity = Number.isFinite(opacityRaw) ? Math.max(0.30, Math.min(0.96, opacityRaw)) : 0.86;
    const reflRaw = Number(pubAttrs.reflamount ?? pubAttrs.ReflAmount);
    const reflAmount = Number.isFinite(reflRaw) ? Math.max(0.15, Math.min(1.5, reflRaw)) : 0.65;
    const tileX = Math.max(0.05, Number(pubAttrs.textilex ?? pubAttrs.TexTileX) || 4.0);
    const tileY = Math.max(0.05, Number(pubAttrs.textiley ?? pubAttrs.TexTileY) || tileX);
    const animSpeed = Number.isFinite(Number(pubAttrs.animspeed)) ? Number(pubAttrs.animspeed) : 10.0;

    const entry = {
      name: subName || groupName,
      groupName,
      shader: shader || 'Aion_System_WaterVolume',
      color,
      opacity,
      reflAmount,
      tileX,
      tileY,
      animSpeed
    };

    const gLow = String(groupName || '').trim().toLowerCase();
    const sLow = String(subName || '').trim().toLowerCase();
    if (gLow && sLow) byKey.set(`${gLow}.${sLow}`, entry);
    if (sLow && !byKey.has(sLow)) byKey.set(sLow, entry);
    if (gLow && !byKey.has(gLow)) byKey.set(gLow, entry);

    if (!defaultWaterTint && !/login/i.test(gLow) && !/login/i.test(sLow) && /watervolume/i.test(shader)) {
      defaultWaterTint = color;
    }
  };

  // Match outer <Material Name="..."> ... <SubMaterials> ... </SubMaterials> ... </Material>
  for (const gm of xmlText.matchAll(/<Material\b([^>]*)>([\s\S]*?)<\/Material>/gi)) {
    const outerAttrs = parseXmlAttrs(gm[1]);
    const body = gm[2];
    const outerName = outerAttrs.Name || '';
    if (/<SubMaterials>/i.test(body)) {
      for (const sm of body.matchAll(/<Material\b([^>]*?)(?:\/>|>([\s\S]*?)<\/Material>)/gi)) {
        const subAttrs = parseXmlAttrs(sm[1]);
        const subBody = sm[2] || '';
        const pm = subBody.match(/<PublicParams\b([^>]*?)\/?>/i);
        const pubAttrs = pm ? parseXmlAttrs(pm[1]) : {};
        registerMat(outerName, subAttrs.Name || '', subAttrs, pubAttrs);
      }
    } else {
      const pm = body.match(/<PublicParams\b([^>]*?)\/?>/i);
      const pubAttrs = pm ? parseXmlAttrs(pm[1]) : {};
      registerMat(outerName, outerName, outerAttrs, pubAttrs);
    }
  }

  return { byKey, defaultWaterTint };
}

/**
 * Concave-safe 2D ear-clipping triangulation on polygon XZ coordinates (array of [x, y, z]).
 * Returns triangle indices into pts[]. Falls back to fan if polygon is degenerate.
 */
export function triangulatePolygonXZ(pts) {
  const n = Array.isArray(pts) ? pts.length : 0;
  if (n < 3) return [];
  if (n === 3) return [0, 1, 2];

  // Signed area in XZ plane to establish consistent winding
  let area2 = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    area2 += (a[0] * b[2] - b[0] * a[2]);
  }
  const ccw = area2 >= 0;

  const verts = [];
  for (let i = 0; i < n; i++) verts.push(i);

  const cross2 = (a, b, c) => (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
  const ptInTri = (p, a, b, c) => {
    const c1 = cross2(a, b, p);
    const c2 = cross2(b, c, p);
    const c3 = cross2(c, a, p);
    if (ccw) return c1 >= -1e-6 && c2 >= -1e-6 && c3 >= -1e-6;
    return c1 <= 1e-6 && c2 <= 1e-6 && c3 <= 1e-6;
  };

  const indices = [];
  let guard = n * n;
  while (verts.length > 3 && guard-- > 0) {
    let earFound = false;
    const m = verts.length;
    for (let i = 0; i < m; i++) {
      const iPrev = verts[(i + m - 1) % m];
      const iCur = verts[i];
      const iNext = verts[(i + 1) % m];
      const a = pts[iPrev];
      const b = pts[iCur];
      const c = pts[iNext];
      const cr = cross2(a, b, c);
      const isConvex = ccw ? (cr > 1e-6) : (cr < -1e-6);
      if (!isConvex) continue;

      let containsOther = false;
      for (let j = 0; j < m; j++) {
        const idx = verts[j];
        if (idx === iPrev || idx === iCur || idx === iNext) continue;
        if (ptInTri(pts[idx], a, b, c)) {
          containsOther = true;
          break;
        }
      }
      if (!containsOther) {
        indices.push(iPrev, iCur, iNext);
        verts.splice(i, 1);
        earFound = true;
        break;
      }
    }
    if (!earFound) break;
  }

  if (verts.length === 3) {
    indices.push(verts[0], verts[1], verts[2]);
    return indices;
  }

  // Fallback fan if input polygon self-intersected
  const fan = [];
  for (let i = 1; i < n - 1; i++) {
    fan.push(0, i, i + 1);
  }
  return fan;
}

export function buildWaterVolumePropsFromMissionXml(missionXmlText, focusPos = null, maxDist = 220, ctx = {}) {
  if (!missionXmlText) return [];
  const out = [];
  const matMap = ctx.waterMaterials?.byKey || null;
  const texBundle = ctx.worldWaterTexBundle || null;
  let volIdx = 0;
  for (const m of missionXmlText.matchAll(/<Object\b([^>]*Type="WaterVolume"[^>]*)>([\s\S]*?)<\/Object>/gi)) {
    const attrs = parseXmlAttrs(m[1]);
    if (attrs.WaterRender === '0') continue;
    const pts = [];
    for (const pm of m[2].matchAll(/<Point\b([^>]+?)\/?>/gi)) {
      const pa = parseXmlAttrs(pm[1]);
      const coords = (pa.Pos || '').split(',').map(Number);
      if (coords.length >= 3 && coords.every(Number.isFinite)) {
        pts.push([coords[0], coords[2], -coords[1]]);
      }
    }
    if (pts.length < 3) continue;
    let cx = 0, cy = 0, cz = 0;
    for (const p of pts) { cx += p[0]; cy += p[1]; cz += p[2]; }
    cx /= pts.length; cy /= pts.length; cz /= pts.length;
    if (focusPos) {
      const d = Math.hypot(cx - focusPos[0], cy - focusPos[1], cz - focusPos[2]);
      if (d > maxDist) continue;
    }
    const matAttr = String(attrs.Material || '').trim();
    const matLow = matAttr.toLowerCase();
    const isLoginMirror = Boolean(ctx.isLoginScene || /login/i.test(matLow) || /login/i.test(attrs.Name || ''));
    const matDef = (!isLoginMirror && matMap)
      ? (matMap.get(matLow) || matMap.get(matLow.split('.').pop() || '') || null)
      : null;
    const shaderName = isLoginMirror ? 'Login.login_watervolume' : 'Aion_System_WaterVolume';
    const opacity = isLoginMirror ? 0.92 : (matDef?.opacity ?? 0.86);
    const tileScale = matDef ? Math.max(0.05, Math.min(0.65, matDef.tileX * 0.04)) : 0.08;
    const triIndices = triangulatePolygonXZ(pts);
    const verts = [];
    for (const p of pts) {
      verts.push(p[0], p[1], p[2], 0, 1, 0, p[0] * tileScale, p[2] * tileScale);
    }
    const identityMat = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const matBundle = {
      shaderName,
      opacity,
      twoSided: true,
      diffuse: (!isLoginMirror && texBundle?.diffuse) ? texBundle.diffuse : null,
      normal: (!isLoginMirror && texBundle?.normal) ? texBundle.normal : null,
      waterTint: (!isLoginMirror && matDef?.color) ? matDef.color : null,
      specularGain: isLoginMirror ? 1.8 : Math.max(1.2, (matDef?.reflAmount ?? 0.75) * 2.2),
      detailArrayScales: [Math.max(0.12, tileScale * 2.5), Math.max(0.12, tileScale * 2.5)]
    };
    out.push({
      id: `water_volume_${volIdx++}_${attrs.Name || 'wv'}`,
      name: attrs.Name || 'WaterVolume',
      label: attrs.Name || 'WaterVolume',
      mesh: {
        vertices: new Float32Array(verts),
        indices: new Uint32Array(triIndices),
        material: { shaderName, opacity, twoSided: true }
      },
      materialBundle: matBundle,
      modelMatrix: identityMat,
      unlit: false,
      ignoreFog: 0.0,
      isTransparent: true,
      depthWrite: false,
      twoSided: true,
      alphaTest: 0.0,
      opacity
    });
  }
  return out;
}

export function parseVisAreasFromMissionXml(missionXmlText) {
  if (!missionXmlText) return [];
  const out = [];
  for (const m of missionXmlText.matchAll(/<Object\b([^>]*Type="(?:VisArea|Portal)"[^>]*)>([\s\S]*?)<\/Object>/gi)) {
    const attrs = parseXmlAttrs(m[1]);
    const type = String(attrs.Type || '');
    const height = Math.max(0.5, Number(attrs.Height) || 8.0);
    const pts = [];
    for (const pm of m[2].matchAll(/<Point\b([^>]+?)\/?>/gi)) {
      const pa = parseXmlAttrs(pm[1]);
      const coords = (pa.Pos || '').split(',').map(Number);
      if (coords.length >= 3 && coords.every(Number.isFinite)) {
        pts.push([coords[0], coords[2], -coords[1]]);
      }
    }
    if (pts.length < 3) continue;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxZ = -Infinity;
    for (const p of pts) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1];
      if (p[2] < minZ) minZ = p[2];
      if (p[2] > maxZ) maxZ = p[2];
    }
    const maxY = minY + height;
    const parseRgb = (str, fallback) => {
      const parts = String(str || '').split(',').map(Number);
      return (parts.length >= 3 && parts.every(Number.isFinite)) ? [parts[0], parts[1], parts[2]] : fallback;
    };
    out.push({
      name: attrs.Name || type,
      isPortal: /^Portal$/i.test(type),
      affectedBySun: attrs.AffectedBySun !== '0',
      skyOnly: attrs.SkyOnly === '1',
      hideEntitiesThroughPortals: attrs.HideEntitiesThroughPortals === '1',
      viewDistRatio: Number(attrs.ViewDistRatio) || 100,
      ambientColor: parseRgb(attrs.AmbientColor, [0.45, 0.45, 0.45]),
      dynAmbientColor: parseRgb(attrs.DynAmbientColor, [0, 0, 0]),
      height,
      minY,
      maxY,
      bounds: [minX, minY, minZ, maxX, maxY, maxZ],
      polygonXZ: pts.map((p) => [p[0], p[2]])
    });
  }
  return out;
}
