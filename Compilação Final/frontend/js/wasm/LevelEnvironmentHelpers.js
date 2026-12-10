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
 * Verified via Ghidra Cry3DEngine.dll C3DEngine::LoadStaticDeferredLightSources (0x180142330):
 * Header (16 bytes): "AION", uint32 v1 (=1), uint32 v2 (1 | 2 | 3), uint32 count.
 *   v2 == 1 -> 128B (0x80): radius @ +0x60, intensity @ +0x64
 *   v2 == 2 -> 216B (0xD8): radius @ +0x60, intensity @ +0x64, projectorTex[64] @ +0x68
 *   v2 == 3 -> 220B (0xDC): innerRadius @ +0x60, radius @ +0x64, intensity @ +0x68, projectorTex[64] @ +0x6C
 */
export function parseStaticDeferredLightsLst(rawBytes) {
  if (!(rawBytes instanceof Uint8Array) || rawBytes.byteLength < 16) return [];
  if (rawBytes[0] !== 0x41 || rawBytes[1] !== 0x49 || rawBytes[2] !== 0x4F || rawBytes[3] !== 0x4E) {
    return [];
  }
  const dv = new DataView(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);
  const v2 = dv.getUint32(8, true);
  const count = dv.getUint32(12, true);
  let RECORD_SIZE = 220;
  let radiusOff = 0x64;
  let intensityOff = 0x68;
  if (v2 === 1) {
    RECORD_SIZE = 128;
    radiusOff = 0x60;
    intensityOff = 0x64;
  } else if (v2 === 2) {
    RECORD_SIZE = 216;
    radiusOff = 0x60;
    intensityOff = 0x64;
  } else if (v2 !== 3) {
    return [];
  }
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
    const radius = dv.getFloat32(base + radiusOff, true);
    const intensity = dv.getFloat32(base + intensityOff, true);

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
    const minDistToEdgeXZ = (px, pz) => {
      let best = Infinity;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        const vx = b[0] - a[0], vz = b[2] - a[2];
        const len2 = vx * vx + vz * vz;
        const u = len2 > 1e-6 ? Math.max(0, Math.min(1, ((px - a[0]) * vx + (pz - a[2]) * vz) / len2)) : 0;
        const dx = px - (a[0] + u * vx), dz = pz - (a[2] + u * vz);
        const d = Math.hypot(dx, dz);
        if (d < best) best = d;
      }
      return best;
    };
    const polyPts = pts.slice();
    const baseTris = triangulatePolygonXZ(pts);
    // Insert per-triangle centroids when large enough so shoreline rings (depthNorm ~0.06) smoothly blend to deeper water interior (up to 1.0)
    const triIndices = [];
    const edgeFadeMeters = 14.0;
    const depths = pts.map(() => 0.06);
    if (!isLoginMirror) {
      for (let ti = 0; ti + 2 < baseTris.length; ti += 3) {
        const i0 = baseTris[ti], i1 = baseTris[ti + 1], i2 = baseTris[ti + 2];
        const p0 = pts[i0], p1 = pts[i1], p2 = pts[i2];
        const mx = (p0[0] + p1[0] + p2[0]) / 3;
        const my = (p0[1] + p1[1] + p2[1]) / 3;
        const mz = (p0[2] + p1[2] + p2[2]) / 3;
        const edgeD = minDistToEdgeXZ(mx, mz);
        if (edgeD > 0.75) {
          const ci = polyPts.length;
          polyPts.push([mx, my, mz]);
          depths.push(Math.max(0.14, Math.min(1.0, edgeD / edgeFadeMeters)));
          triIndices.push(i0, i1, ci, i1, i2, ci, i2, i0, ci);
        } else {
          triIndices.push(i0, i1, i2);
        }
      }
    } else {
      triIndices.push(...baseTris);
    }
    const verts = new Float32Array(polyPts.length * 8);
    const v48Buf = new ArrayBuffer(polyPts.length * 48);
    const v48F = new Float32Array(v48Buf);
    const v48S = new Int16Array(v48Buf);
    const v48U = new Uint8Array(v48Buf);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let vi = 0; vi < polyPts.length; vi++) {
      const p = polyPts[vi];
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[2] < minZ) minZ = p[2];
      if (p[2] > maxZ) maxZ = p[2];
      const u = p[0] * tileScale, v = p[2] * tileScale;
      const o8 = vi * 8;
      verts[o8] = p[0]; verts[o8 + 1] = p[1]; verts[o8 + 2] = p[2];
      verts[o8 + 3] = 0; verts[o8 + 4] = 1; verts[o8 + 5] = 0;
      verts[o8 + 6] = u; verts[o8 + 7] = v;
      const o12 = vi * 12;
      v48F[o12] = p[0]; v48F[o12 + 1] = p[1]; v48F[o12 + 2] = p[2];
      v48F[o12 + 3] = 0; v48F[o12 + 4] = 1; v48F[o12 + 5] = 0;
      v48F[o12 + 6] = u; v48F[o12 + 7] = v;
      const o24 = vi * 24;
      v48S[o24 + 16] = 32767; v48S[o24 + 17] = 0; v48S[o24 + 18] = 0; v48S[o24 + 19] = 32767;
      const o48 = vi * 48;
      v48U[o48 + 40] = 255; v48U[o48 + 41] = 255; v48U[o48 + 42] = 255;
      v48U[o48 + 43] = Math.max(8, Math.min(255, Math.round((depths[vi] ?? 0.68) * 255)));
    }
    const vertices48 = new Uint8Array(v48Buf);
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
    const waterVolume = isLoginMirror ? null : {
      name: attrs.Name || `water_${volIdx}`,
      waterY: cy,
      bounds: [minX, cy - 60, minZ, maxX, cy, maxZ],
      polygonXZ: pts.map((p) => [p[0], p[2]])
    };
    out.push({
      id: `water_volume_${volIdx++}_${attrs.Name || 'wv'}`,
      name: attrs.Name || 'WaterVolume',
      label: attrs.Name || 'WaterVolume',
      mesh: {
        vertices: verts,
        vertices48: isLoginMirror ? null : vertices48,
        indices: new Uint32Array(triIndices),
        material: { shaderName, opacity, twoSided: true }
      },
      vertices48: isLoginMirror ? null : vertices48,
      waterVolume,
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

/**
 * Converts CryEngine Z-up entity Pos/Angles/Scale into Web Y-up column-major 4x4 matrix
 * via similarity transform C * (Rz * Ry * Rx * S) * C^T where C(x,y,z) = (x,z,-y).
 */
export function buildCryEntityWorldMatrix(posWeb, anglesDeg = [0, 0, 0], scaleCry = [1, 1, 1]) {
  const rx = ((Number(anglesDeg?.[0]) || 0) * Math.PI) / 180.0;
  const ry = ((Number(anglesDeg?.[1]) || 0) * Math.PI) / 180.0;
  const rz = ((Number(anglesDeg?.[2]) || 0) * Math.PI) / 180.0;
  const sx = Number.isFinite(Number(scaleCry?.[0])) && Number(scaleCry[0]) > 0 ? Number(scaleCry[0]) : 1.0;
  const sy = Number.isFinite(Number(scaleCry?.[1])) && Number(scaleCry[1]) > 0 ? Number(scaleCry[1]) : 1.0;
  const sz = Number.isFinite(Number(scaleCry?.[2])) && Number(scaleCry[2]) > 0 ? Number(scaleCry[2]) : 1.0;

  const cx = Math.cos(rx), sxR = Math.sin(rx);
  const cy = Math.cos(ry), syR = Math.sin(ry);
  const cz = Math.cos(rz), szR = Math.sin(rz);

  // R_cry = Rz * Ry * Rx (row-major elements r[row][col]) multiplied by diag(sx, sy, sz)
  const r00 = (cz * cy) * sx;
  const r01 = (cz * syR * sxR - szR * cx) * sy;
  const r02 = (cz * syR * cx + szR * sxR) * sz;
  const r10 = (szR * cy) * sx;
  const r11 = (szR * syR * sxR + cz * cx) * sy;
  const r12 = (szR * syR * cx - cz * sxR) * sz;
  const r20 = (-syR) * sx;
  const r21 = (cy * sxR) * sy;
  const r22 = (cy * cx) * sz;

  // Similarity transform W = C * R_cry * C^T (row-major -> column-major WebGL/WebGPU Mat4)
  // C = [[1,0,0],[0,0,1],[0,-1,0]] => W = [[r00, r02, -r01], [r20, r22, -r21], [-r10, -r12, r11]]
  return new Float32Array([
    r00, r20, -r10, 0,
    r02, r22, -r12, 0,
    -r01, -r21, r11, 0,
    Number(posWeb?.[0]) || 0, Number(posWeb?.[1]) || 0, Number(posWeb?.[2]) || 0, 1
  ]);
}

/**
 * Extracts permanent animated .cga BasicEntity/AnimObject world props from mission_mission0.xml,
 * filtering out seasonal EventType balloons and hidden editor markers.
 */
export function parseAnimatedBasicEntitiesFromMissionXml(missionXmlText, focusPos = null, maxDist = 420, maxCount = 24) {
  if (!missionXmlText || typeof missionXmlText !== 'string') return [];
  const out = [];
  for (const m of missionXmlText.matchAll(/<Entity\b([^>]*EntityClass="(?:BasicEntity|AnimObject)"[^>]*)>([\s\S]*?)<\/Entity>/gi)) {
    const ea = parseXmlAttrs(m[1]);
    if (ea.HiddenInGame === '1') continue;
    if (ea.EventType && String(ea.EventType).trim() !== '') continue;
    const pMatch = m[2].match(/<Properties\s+([^>]*?)\/?>/i);
    const pa = pMatch ? parseXmlAttrs(pMatch[1]) : {};
    const rawModel = String(pa.object_Model || '').replace(/\\/g, '/').replace(/^\/+/, '').trim();
    if (!rawModel || !/\.cga$/i.test(rawModel) || /event_object/i.test(rawModel)) continue;
    const p = (ea.Pos || '').split(',').map(Number);
    if (p.length < 3 || !p.every(Number.isFinite)) continue;
    const webPos = [p[0], p[2], -p[1]];
    let dist = 0;
    if (Array.isArray(focusPos) && focusPos.length >= 3) {
      dist = Math.hypot(webPos[0] - focusPos[0], webPos[1] - focusPos[1], webPos[2] - focusPos[2]);
      if (dist > maxDist) continue;
    }
    const ang = (ea.Angles || '0,0,0').split(',').map((v) => Number(v) || 0);
    const sc = (ea.Scale || '1,1,1').split(',').map((v) => {
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? n : 1.0;
    });
    out.push({
      name: ea.Name || 'BasicEntity',
      modelPath: rawModel.toLowerCase(),
      pos: webPos,
      anglesDeg: [ang[0] || 0, ang[1] || 0, ang[2] || 0],
      scaleCry: [sc[0] || 1, sc[1] || 1, sc[2] || 1],
      dist
    });
  }
  out.sort((a, b) => a.dist - b.dist);
  return out.slice(0, maxCount);
}

export async function hydrateAnimatedWorldPropsAsync(wasmClient, missionXmlText, focusPos = null, maxDist = 420) {
  if (!wasmClient || typeof wasmClient.loadCgaFromPakAsync !== 'function' || !missionXmlText) return [];
  const specs = parseAnimatedBasicEntitiesFromMissionXml(missionXmlText, focusPos, maxDist, 24);
  if (specs.length === 0) return [];
  const uniquePaths = [...new Set(specs.map((s) => s.modelPath))];
  try {
    await wasmClient.locateAndMountMissingPaks?.(uniquePaths, null);
  } catch { }
  const loadedByPath = new Map();
  for (const mp of uniquePaths) {
    try {
      const cga = await wasmClient.loadCgaFromPakAsync(mp, 0.01);
      if (cga && cga.ok && cga.vertexCount > 0) loadedByPath.set(mp, cga);
    } catch { }
  }
  const props = [];
  for (let i = 0; i < specs.length; i++) {
    const sp = specs[i];
    const cga = loadedByPath.get(sp.modelPath);
    if (!cga) continue;
    const mb = cga.materialBundle || {};
    const shader = String(mb.shaderName || cga.material?.shaderName || '');
    const opacity = mb.opacity ?? cga.material?.opacity ?? 1.0;
    const isTransparent = opacity < 0.999 || /deform|flicker|transparent|cloud|glass/i.test(shader);
    props.push({
      id: `world_cga_${i}_${sp.name}`,
      name: sp.modelPath,
      label: sp.modelPath.split('/').pop(),
      mesh: cga,
      materialBundle: mb,
      modelMatrix: buildCryEntityWorldMatrix(sp.pos, sp.anglesDeg, sp.scaleCry),
      isCga: true,
      animHandle: cga.instanceHandle >>> 0,
      animDuration: cga.duration || 1.0,
      bonePalette: cga.bonePalette || null,
      unlit: /nolight/i.test(shader),
      ignoreFog: 0.0,
      isTransparent,
      depthWrite: !isTransparent,
      alphaTest: mb.alphaTest || cga.material?.alphaTest || 0.0,
      opacity
    });
  }
  return props;
}
