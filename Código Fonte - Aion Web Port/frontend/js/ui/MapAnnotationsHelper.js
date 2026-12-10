// frontend/js/ui/MapAnnotationsHelper.js
// Lazily decodes official client_world_<level>.xml (subzones, windboxs, abyss castles, artifacts,
// recall obelisks, static service NPCs) and gamedata/client_zonemap_hotspot.xml, then draws authentic
// Aion Classic 5.0 region labels, hotspots, Windstream swirls, and icons on [M] / [N] maps.

import { classifyNpcServiceIcon } from '../scene/NameplateCanvasRenderer.js';

const _zoneAnnoCache = new Map();
const _zoneAnnoInflight = new Map();
const _zoneAnnoCallbacks = new Map();
let _hotspotsCache = null;
let _hotspotsPromise = null;

function childText(node, tag) {
  const ch = (node?.children || []).find((c) => String(c.tag || '').toLowerCase() === tag);
  return String(ch?.text || '').trim();
}

function parsePolygonCentroid(subNode) {
  const pi = (subNode?.children || []).find((c) => String(c.tag || '').toLowerCase() === 'points_info');
  const pts = (pi?.children || []).find((c) => String(c.tag || '').toLowerCase() === 'points')?.children || [];
  let sx = 0, sy = 0, n = 0;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const d of pts) {
    const x = Number(childText(d, 'x'));
    const y = Number(childText(d, 'y'));
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    sx += x; sy += y; n++;
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  if (n === 0) return null;
  return { x: sx / n, y: sy / n, span: Math.hypot(maxX - minX, maxY - minY) };
}

async function ensureHotspotsAsync(wasm) {
  if (_hotspotsCache) return _hotspotsCache;
  if (_hotspotsPromise) return _hotspotsPromise;
  _hotspotsPromise = (async () => {
    const out = new Map();
    try {
      const path = 'gamedata/client_zonemap_hotspot.xml';
      await wasm.locateAndMountMissingPaks?.([path]);
      const res = await wasm.decodeXmlFromPakAsync?.(path);
      for (const node of (res?.tree?.children || [])) {
        const world = childText(node, 'world').toLowerCase();
        const x = Number(childText(node, 'x'));
        const y = Number(childText(node, 'y'));
        const descKey = childText(node, 'desc');
        if (!world || !Number.isFinite(x) || !Number.isFinite(y)) continue;
        const label = (descKey && wasm.lookupString?.(descKey)) || childText(node, 'name');
        if (!label || label === descKey) continue;
        // Skip known community L10N/BRA mis-mapped hotspot strings on Sanctum (lc1) so clean native subzones stay authoritative
        if (world === 'lc1' && /bacia de tiamat|laborat[oó]rio de pesquisa|tropa da expedi[cç][aã]o|^para basear$/i.test(label.trim())) continue;
        if (!out.has(world)) out.set(world, []);
        out.get(world).push({ x, y, label });
      }
    } catch { }
    _hotspotsCache = out;
    return out;
  })();
  return _hotspotsPromise;
}

export function getOrFetchZoneAnnotations(wasm, levelCode, onReady = null) {
  const code = String(levelCode || '').trim().toLowerCase();
  if (!code || !wasm?.initialized) return null;
  if (_zoneAnnoCache.has(code)) return _zoneAnnoCache.get(code);
  if (typeof onReady === 'function') _zoneAnnoCallbacks.set(code, onReady);
  if (!_zoneAnnoInflight.has(code)) {
    const task = (async () => {
      const data = { subzones: [], hotspots: [], windstreams: [], castles: [], artifacts: [], recalls: [], services: [] };
      try {
        const [hotspotsMap] = await Promise.all([
          ensureHotspotsAsync(wasm),
          wasm.locateAndMountMissingPaks?.([`world/client_world_${code}.xml`])
        ]);
        data.hotspots = hotspotsMap.get(code) || [];
        const res = await wasm.decodeXmlFromPakAsync?.(`world/client_world_${code}.xml`);
        const root = res?.tree;
        if (root?.children) {
          const findGroup = (t) => (root.children.find((c) => String(c.tag || '').toLowerCase() === t)?.children || []);
          const seenNames = new Set();
          for (const sz of findGroup('subzones')) {
            const uiMap = childText(sz, 'ui_map').toLowerCase();
            if (uiMap && uiMap !== 'main' && uiMap !== 'all' && uiMap !== 'fly_path') continue;
            const key = childText(sz, 'string');
            if (!key) continue;
            const label = wasm.lookupString?.(key) || '';
            if (!label || label === key || seenNames.has(label.toLowerCase())) continue;
            const cen = parsePolygonCentroid(sz);
            if (!cen) continue;
            seenNames.add(label.toLowerCase());
            data.subzones.push({
              x: cen.x,
              y: cen.y,
              span: cen.span,
              priority: Number(childText(sz, 'priority')) || 0,
              label
            });
          }
          data.subzones.sort((a, b) => (b.priority - a.priority) || (b.span - a.span));

          for (const wb of findGroup('windboxs')) {
            const cen = parsePolygonCentroid(wb);
            if (cen) data.windstreams.push({ x: cen.x, y: cen.y });
          }
          for (const ca of [...findGroup('abyss_castle_areas'), ...findGroup('fortress_warfare_areas')]) {
            const cen = parsePolygonCentroid(ca);
            const key = childText(ca, 'string') || childText(ca, 'name');
            const label = (key && wasm.lookupString?.(key)) || '';
            if (cen) data.castles.push({ x: cen.x, y: cen.y, label: (label && label !== key) ? label : '' });
          }
          for (const ar of findGroup('artifact_infos')) {
            const pos = (ar.children || []).find((c) => String(c.tag || '').toLowerCase() === 'pos');
            const x = Number(childText(pos || ar, 'x'));
            const y = Number(childText(pos || ar, 'y'));
            if (Number.isFinite(x) && Number.isFinite(y)) data.artifacts.push({ x, y });
          }
          for (const rc of findGroup('recallareas')) {
            const cen = parsePolygonCentroid(rc);
            if (cen) data.recalls.push({ x: cen.x, y: cen.y });
          }
          // Deduplicated static city functional NPC icons (teleporter, warehouse, mailbox, broker, obelisk, soulhealer)
          const kept = [];
          const important = new Set(['teleporter', 'warehouse', 'mailbox', 'broker', 'obelisk', 'soulhealer', 'stigma']);
          for (const ni of findGroup('npc_infos')) {
            const nid = Number(childText(ni, 'nameid'));
            if (!nid) continue;
            const tpl = wasm.lookupNpcById?.(nid);
            if (!tpl) continue;
            const kind = classifyNpcServiceIcon(tpl, tpl.titleKey || '', tpl.name || '');
            if (!important.has(kind)) continue;
            const pos = (ni.children || []).find((c) => String(c.tag || '').toLowerCase() === 'pos');
            const x = Number(childText(pos || ni, 'x'));
            const y = Number(childText(pos || ni, 'y'));
            if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
            if (kept.some((k) => k.kind === kind && Math.hypot(k.x - x, k.y - y) < 38)) continue;
            kept.push({ x, y, kind });
            if (kept.length >= 48) break;
          }
          data.services = kept;
        }
      } catch { }
      _zoneAnnoCache.set(code, data);
      _zoneAnnoInflight.delete(code);
      const cb = _zoneAnnoCallbacks.get(code);
      _zoneAnnoCallbacks.delete(code);
      try { cb?.(data); } catch { }
      return data;
    })();
    _zoneAnnoInflight.set(code, task);
  }
  return null;
}

function drawWindstreamSwirl(ctx, x, y, r = 8) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = 'rgba(0,24,42,0.85)';
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  for (let a = 0; a < Math.PI * 3.1; a += 0.35) {
    const rr = (a / (Math.PI * 3.1)) * r;
    const px = Math.cos(a) * rr, py = Math.sin(a) * rr;
    if (a === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.strokeStyle = '#5ceeff';
  ctx.lineWidth = 1.7;
  ctx.stroke();
  ctx.restore();
}

export function drawWorldMapAnnotations(ctx, { w, h, anno, computeUv, transparent = false, filters = null }) {
  if (!ctx || !anno || typeof computeUv !== 'function') return;
  const placedBoxes = [];
  const canPlace = (x, y, bw, bh) => {
    const x0 = x - bw * 0.5, y0 = y - bh * 0.5;
    if (x0 < 6 || y0 < 6 || x0 + bw > w - 6 || y0 + bh > h - 6) return false;
    for (const b of placedBoxes) {
      if (!(x0 + bw < b.x0 || x0 > b.x1 || y0 + bh < b.y0 || y0 > b.y1)) return false;
    }
    placedBoxes.push({ x0, y0, x1: x0 + bw, y1: y0 + bh });
    return true;
  };
  const drawLabel = (text, x, y, { gold = false, size = 11 } = {}) => {
    ctx.font = `${gold ? '700' : '600'} ${size}px "AionUiSans","Segoe UI",sans-serif`;
    const tw = Math.ceil(ctx.measureText(text).width) + 8;
    const th = size + 5;
    if (!canPlace(x, y, tw, th)) return;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = 'rgba(6,10,18,0.92)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = gold ? '#ffd978' : (transparent ? '#e6e4d8' : '#f4f0e2');
    ctx.fillText(text, x, y);
  };

  // Windstream cyan swirls
  if (filters?.windstream !== false) {
    for (const ws of (anno.windstreams || [])) {
      const uv = computeUv(ws.x, ws.y);
      drawWindstreamSwirl(ctx, uv.u * w, uv.v * h, transparent ? 6 : 8);
    }
  }
  // Bind/recall obelisk diamonds
  const svcColors = { teleporter: '#5ee0ff', warehouse: '#f0b254', mailbox: '#fff1bc', broker: '#ffe074', obelisk: '#6cf0ff', soulhealer: '#80fce0', stigma: '#c88cff' };
  for (const rc of (anno.recalls || [])) {
    const uv = computeUv(rc.x, rc.y);
    const rx = uv.u * w, ry = uv.v * h;
    ctx.fillStyle = '#6cf0ff';
    ctx.strokeStyle = '#081520';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(rx, ry - 5); ctx.lineTo(rx + 4, ry); ctx.lineTo(rx, ry + 5); ctx.lineTo(rx - 4, ry); ctx.closePath();
    ctx.fill(); ctx.stroke();
  }
  if (filters?.npc !== false && !transparent) {
    for (const sv of (anno.services || [])) {
      const uv = computeUv(sv.x, sv.y);
      const sx = uv.u * w, sy = uv.v * h;
      ctx.fillStyle = svcColors[sv.kind] || '#ffe074';
      ctx.strokeStyle = 'rgba(0,0,0,0.9)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(sx, sy, 3.6, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
    }
  }
  // Castles, artifacts, hotspots (gold title style matching Aion0027.jpg / Aion0040.jpg)
  for (const ar of (anno.artifacts || [])) {
    const uv = computeUv(ar.x, ar.y);
    ctx.fillStyle = '#c290ff';
    ctx.strokeStyle = '#0c0818';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(uv.u * w, uv.v * h, 4.5, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
  }
  for (const ca of (anno.castles || [])) {
    const uv = computeUv(ca.x, ca.y);
    const cx = uv.u * w, cy = uv.v * h;
    ctx.fillStyle = '#ffd978';
    ctx.strokeStyle = '#181004';
    ctx.lineWidth = 1.8;
    ctx.fillRect(cx - 5, cy - 5, 10, 10);
    ctx.strokeRect(cx - 5, cy - 5, 10, 10);
    if (ca.label) drawLabel(ca.label, cx, cy - 12, { gold: true, size: transparent ? 10 : 12 });
  }
  for (const hs of (anno.hotspots || [])) {
    const uv = computeUv(hs.x, hs.y);
    const hx = uv.u * w, hy = uv.v * h;
    ctx.fillStyle = '#ffe27a';
    ctx.strokeStyle = '#141008';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(hx, hy - 5); ctx.lineTo(hx + 5, hy); ctx.lineTo(hx, hy + 5); ctx.lineTo(hx - 5, hy); ctx.closePath();
    ctx.fill(); ctx.stroke();
    drawLabel(hs.label, hx, hy - 11, { gold: true, size: transparent ? 9.5 : 11 });
  }
  // Subzone names (warm pale off-white with halo, collision-avoided)
  if (filters?.labels !== false) {
    const subSize = transparent ? 9.5 : 10.5;
    for (const sz of (anno.subzones || [])) {
      const uv = computeUv(sz.x, sz.y);
      drawLabel(sz.label, uv.u * w, uv.v * h, { gold: false, size: subSize });
    }
  }
}
