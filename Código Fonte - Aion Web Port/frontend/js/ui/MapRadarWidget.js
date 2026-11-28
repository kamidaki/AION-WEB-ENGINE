// public/js/ui/MapRadarWidget.js
// Mini-map circular radar (v3_radar_mask.dds + ZoneMap/<map>_map.dds)
// and full-screen interactive Zone/World Map overlay ('M' hotkey)
// powered natively by WASM DDS decoder and zonemap.xml metadata.

export function computeZoneMapUv(cryX, cryY, zoneInfo = null, mapWorldSize = 3072) {
  const w = Number(zoneInfo?.worldWidth) > 0 ? Number(zoneInfo.worldWidth) : Math.max(1, Number(mapWorldSize) || 3072);
  const h = Number(zoneInfo?.worldHeight) > 0 ? Number(zoneInfo.worldHeight) : Math.max(1, Number(mapWorldSize) || 3072);
  const ox = Number(zoneInfo?.offsetX) || 0;
  const oy = Number(zoneInfo?.offsetY) || 0;
  const u = Math.max(0, Math.min(1, (Number(cryX) - ox) / w));
  const v = Math.max(0, Math.min(1, 1.0 - ((Number(cryY) - oy) / h)));
  return { u, v, worldWidth: w, worldHeight: h };
}

export class MapRadarWidget {
  constructor(wasmClient, options = {}) {
    this.wasm = wasmClient || null;
    this.mapWorldSize = Number(options.mapWorldSize) || 3072;
    this._zoneImageCache = new Map(); // worldId -> { canvas, width, height, zoneInfo, ddsPath }
    this._maskCanvas = null;
    this._worldGlobeCanvas = null;
    this._loadingWorldId = new Set();

    this.radarCanvas = null;
    this.fullMapModalEl = null;
    this.fullMapCanvas = null;
    this.fullMapInfoEl = null;
    this.isFullMapOpen = false;
    this.fullMapZoom = 1.0;
    this.currentWorldId = 0;
    this.currentZoneName = '';
  }

  _rgbaToCanvas(texDesc) {
    if (!texDesc || !texDesc.rgbaData || !texDesc.width || !texDesc.height) return null;
    if (typeof document === 'undefined') {
      return { width: texDesc.width, height: texDesc.height, _isVirtual: true };
    }
    const c = document.createElement('canvas');
    c.width = texDesc.width;
    c.height = texDesc.height;
    const ctx = c.getContext?.('2d');
    if (ctx && typeof ImageData !== 'undefined') {
      const clamped = new Uint8ClampedArray(texDesc.rgbaData.buffer, texDesc.rgbaData.byteOffset, texDesc.rgbaData.byteLength);
      const imgData = new ImageData(clamped, texDesc.width, texDesc.height);
      ctx.putImageData(imgData, 0, 0);
    }
    return c;
  }

  async _findAndLoadDdsCanvas(candidates = []) {
    if (!this.wasm || typeof this.wasm.loadDdsFromPakAsync !== 'function') return { canvas: null, path: '' };
    const ddsEntries = typeof this.wasm.listEntries === 'function' ? (this.wasm.listEntries('.dds') || []) : [];
    const lowerMap = new Map(ddsEntries.map((e) => [String(e).replace(/\\/g, '/').toLowerCase(), e]));

    for (const rawCand of candidates) {
      const clean = String(rawCand || '').replace(/\\/g, '/').toLowerCase();
      if (!clean) continue;
      let target = lowerMap.get(clean) || null;
      if (!target) {
        const base = clean.split('/').pop();
        target = ddsEntries.find((e) => e.toLowerCase().endsWith(`/${base}`) || e.toLowerCase() === base) || null;
      }
      if (!target) continue;
      try {
        await this.wasm.ensureAllEntryLayersAvailable?.(target);
        const tex = await this.wasm.loadDdsFromPakAsync(target);
        const canvas = this._rgbaToCanvas(tex);
        if (canvas) return { canvas, path: target };
      } catch {}
    }
    return { canvas: null, path: '' };
  }

  async ensureZoneMapLoadedAsync(worldId, levelName = '') {
    const wid = Number(worldId) || 0;
    if (this._zoneImageCache.has(wid)) return this._zoneImageCache.get(wid);
    if (this._loadingWorldId.has(wid)) return null;
    this._loadingWorldId.add(wid);

    try {
      const zoneInfo = (this.wasm?.lookupZoneMap?.(wid) || (levelName ? this.wasm?.lookupZoneMap?.(levelName) : null)) || null;
      const lvl = String(levelName || zoneInfo?.name || this.wasm?.resolveWorldLevelName?.(wid) || '').toLowerCase();
      const upperLvl = lvl.toUpperCase();
      const candidates = [];
      if (lvl) {
        candidates.push(
          `textures/UI/ZoneMap/${upperLvl}_map.dds`,
          `textures/ui/zonemap/${lvl}_map.dds`,
          `textures/UI/ZoneMap/${lvl}.dds`,
          `levels/${lvl}/${lvl}_map.dds`
        );
      }
      candidates.push('textures/UI/worldmap_globe.dds', 'textures/ui/worldmap_globe.dds');

      const [{ canvas, path }, maskRes] = await Promise.all([
        this._findAndLoadDdsCanvas(candidates),
        this._maskCanvas
          ? Promise.resolve({ canvas: this._maskCanvas })
          : this._findAndLoadDdsCanvas(['textures/UI/v3_radar_mask.dds', 'textures/ui/v3_radar_mask.dds'])
      ]);
      if (maskRes?.canvas && !this._maskCanvas) {
        this._maskCanvas = maskRes.canvas;
      }

      const entry = {
        worldId: wid,
        levelName: lvl,
        zoneInfo,
        ddsPath: path,
        canvas,
        width: canvas?.width || 512,
        height: canvas?.height || 512
      };
      this._zoneImageCache.set(wid, entry);
      return entry;
    } finally {
      this._loadingWorldId.delete(wid);
    }
  }

  attachToRadarContainer(radarWrapEl, radarWidgetEl = null) {
    if (typeof document === 'undefined' || (!radarWrapEl && !radarWidgetEl)) return null;
    const host = radarWidgetEl || radarWrapEl;
    if (this.radarCanvas && this.radarCanvas.parentNode === host) return this.radarCanvas;

    const canvas = document.createElement('canvas');
    canvas.className = 'cry-ui-radar-canvas';
    canvas.width = 126;
    canvas.height = 126;
    host.appendChild(canvas);
    this.radarCanvas = canvas;
    return canvas;
  }

  renderRadarFrame({ worldId = 0, levelName = '', playerPos = [0, 0, 0], playerYawDeg = 0, entities = [], nearbyQuests = null, activeQuests = null } = {}) {
    if (!this.radarCanvas) return;
    const ctx = this.radarCanvas.getContext?.('2d');
    if (!ctx) return;

    const w = this.radarCanvas.width;
    const h = this.radarCanvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const r = Math.min(cx, cy) - 3;

    const wid = Number(worldId) || this.currentWorldId || 0;
    const cached = this._zoneImageCache.get(wid) || null;
    if (!cached && wid > 0) {
      this.ensureZoneMapLoadedAsync(wid, levelName).catch(() => {});
    }

    const cryX = Number(playerPos?.[0]) || 0;
    const cryY = -(Number(playerPos?.[2]) || 0);
    const uv = computeZoneMapUv(cryX, cryY, cached?.zoneInfo, this.mapWorldSize);

    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();

    // Background terrain/zone texture slice centered around player
    ctx.fillStyle = '#0c1622';
    ctx.fillRect(0, 0, w, h);
    if (cached?.canvas && !cached.canvas._isVirtual) {
      const zoomPixels = 190;
      const sx = Math.max(0, Math.min(cached.width - 1, uv.u * cached.width - zoomPixels * 0.5));
      const sy = Math.max(0, Math.min(cached.height - 1, uv.v * cached.height - zoomPixels * 0.5));
      const sw = Math.min(zoomPixels, cached.width - sx);
      const sh = Math.min(zoomPixels, cached.height - sy);
      try {
        ctx.drawImage(cached.canvas, sx, sy, Math.max(1, sw), Math.max(1, sh), 0, 0, w, h);
      } catch {}
    } else {
      // Subtle grid fallback when zone DDS is still streaming
      ctx.strokeStyle = 'rgba(110, 175, 220, 0.14)';
      ctx.lineWidth = 1;
      for (let g = 18; g < w; g += 22) {
        ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, h); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(w, g); ctx.stroke();
      }
    }

    // Plot nearby NPCs / Monsters / Players within 140m radar radius
    const radarRangeM = 140;
    const scalePxPerM = r / radarRangeM;
    const list = Array.isArray(entities) ? entities : [];
    const hasRewardQuest = activeQuests instanceof Map
      ? [...activeQuests.values()].some((q) => Number(q?.status) === 4)
      : false;
    const hasNearbyQuest = nearbyQuests instanceof Map && nearbyQuests.size > 0;

    for (let i = 0; i < list.length; i++) {
      const ent = list[i];
      if (!ent) continue;
      const dx = (Number(ent.x) || 0) - cryX;
      const dy = (Number(ent.y) || 0) - cryY;
      const px = cx + dx * scalePxPerM;
      const py = cy - dy * scalePxPerM;
      if (Math.hypot(px - cx, py - cy) > r - 3) continue;

      ctx.beginPath();
      if (ent.isNpc) {
        ctx.fillStyle = (hasRewardQuest || hasNearbyQuest) ? '#ffd54f' : '#5ef27c';
      } else {
        ctx.fillStyle = '#53b8ff';
      }
      ctx.arc(px, py, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Center player orientation arrow
    const rad = ((Number(playerYawDeg) || 0) * Math.PI) / 180;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rad);
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4.5, 5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-4.5, 5);
    ctx.closePath();
    ctx.fillStyle = '#fff5b8';
    ctx.strokeStyle = '#1b160c';
    ctx.lineWidth = 1.2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();

    // Circular metallic ring + N cardinal indicator
    ctx.strokeStyle = 'rgba(204, 174, 108, 0.78)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#f5da88';
    ctx.font = 'bold 9px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('N', cx, 11);

    if (this.isFullMapOpen) {
      this._renderFullMapCanvas({ wid, cryX, cryY, uv, cached, entities, activeQuests, nearbyQuests });
    }
  }

  _renderFullMapCanvas({ wid, cryX, cryY, uv, cached, entities, activeQuests, nearbyQuests }) {
    if (!this.fullMapCanvas) return;
    const ctx = this.fullMapCanvas.getContext?.('2d');
    if (!ctx) return;
    const w = this.fullMapCanvas.width;
    const h = this.fullMapCanvas.height;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#09111c';
    ctx.fillRect(0, 0, w, h);

    if (cached?.canvas && !cached.canvas._isVirtual) {
      try {
        ctx.drawImage(cached.canvas, 0, 0, w, h);
      } catch {}
    } else {
      ctx.strokeStyle = 'rgba(130, 190, 235, 0.16)';
      ctx.lineWidth = 1;
      for (let gx = 40; gx < w; gx += 40) {
        ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
      }
      for (let gy = 40; gy < h; gy += 40) {
        ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
      }
    }

    const list = Array.isArray(entities) ? entities : [];
    for (let i = 0; i < list.length; i++) {
      const ent = list[i];
      if (!ent) continue;
      const euv = computeZoneMapUv(ent.x, ent.y, cached?.zoneInfo, this.mapWorldSize);
      const ex = euv.u * w;
      const ey = euv.v * h;
      ctx.beginPath();
      ctx.fillStyle = ent.isNpc ? '#57ec7c' : '#58bdff';
      ctx.arc(ex, ey, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player marker on full map
    const px = uv.u * w;
    const py = uv.v * h;
    ctx.beginPath();
    ctx.fillStyle = '#ffe57f';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 2;
    ctx.arc(px, py, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (this.fullMapInfoEl) {
      const qActiveCnt = activeQuests instanceof Map ? activeQuests.size : 0;
      const qNearCnt = nearbyQuests instanceof Map ? nearbyQuests.size : 0;
      const zoneTitle = this.currentZoneName || cached?.zoneInfo?.name || `Mapa ${wid}`;
      this.fullMapInfoEl.textContent = `${zoneTitle}  |  X: ${Math.round(cryX)}  Y: ${Math.round(cryY)}  |  Missões Ativas: ${qActiveCnt}  |  Próximas: ${qNearCnt}`;
    }
  }

  toggleFullMap(open = null, { worldId = 0, levelName = '', zoneName = '', protocol = null } = {}) {
    if (typeof document === 'undefined') return false;
    const nextState = open === null ? !this.isFullMapOpen : Boolean(open);
    this.isFullMapOpen = nextState;
    if (worldId) this.currentWorldId = Number(worldId);
    if (zoneName) this.currentZoneName = zoneName;

    if (!nextState) {
      if (this.fullMapModalEl) this.fullMapModalEl.style.display = 'none';
      return false;
    }

    if (protocol?.sendShowMap) protocol.sendShowMap();
    if (this.currentWorldId > 0) {
      this.ensureZoneMapLoadedAsync(this.currentWorldId, levelName).catch(() => {});
    }

    if (!this.fullMapModalEl) {
      const modal = document.createElement('div');
      modal.id = 'cry-ui-worldmap-modal';
      modal.className = 'cry-ui-window cry-ui-worldmap-window';

      const header = document.createElement('div');
      header.className = 'cry-ui-window-header';
      const title = document.createElement('span');
      title.textContent = `Mapa de Zona - ${this.currentZoneName || 'Atreia'}`;
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'cry-ui-window-close';
      closeBtn.textContent = 'X';
      closeBtn.addEventListener('click', () => this.toggleFullMap(false));
      header.appendChild(title);
      header.appendChild(closeBtn);

      const canvas = document.createElement('canvas');
      canvas.className = 'cry-ui-worldmap-canvas';
      canvas.width = 560;
      canvas.height = 440;

      const info = document.createElement('div');
      info.className = 'cry-ui-worldmap-footer';
      info.textContent = this.currentZoneName || 'Mapa';

      modal.appendChild(header);
      modal.appendChild(canvas);
      modal.appendChild(info);
      document.body.appendChild(modal);

      this.fullMapModalEl = modal;
      this.fullMapCanvas = canvas;
      this.fullMapInfoEl = info;
      this._fullMapTitleEl = title;
    }

    if (this._fullMapTitleEl) {
      this._fullMapTitleEl.textContent = `Mapa de Zona - ${this.currentZoneName || 'Atreia'}`;
    }
    this.fullMapModalEl.style.display = 'flex';
    return true;
  }

  dispose() {
    if (this.fullMapModalEl?.parentNode) {
      this.fullMapModalEl.parentNode.removeChild(this.fullMapModalEl);
    }
    this.fullMapModalEl = null;
    this.fullMapCanvas = null;
    this.radarCanvas = null;
  }
}
