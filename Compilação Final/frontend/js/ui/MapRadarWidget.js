// public/js/ui/MapRadarWidget.js
// Mini-map circular radar (v3_radar_mask.dds + newmap/<level>/<level>_a.dds + ZoneMap/<map>_map.dds),
// World Map canvas painter (inside CryUiRenderer's v3_map_dialog.xml host),
// and Transparent Map canvas painter (inside transparent_map_dialog.xml host).

import { getOrFetchZoneAnnotations, drawWorldMapAnnotations } from './MapAnnotationsHelper.js';
import { resolveEffectivePtLang } from './dialogs/DefaultOptionsHelper.js';
import { resolveNpcQuestMarker } from '../scene/QuestMarkerResolver.js';

// playerYawDeg follows scene.azimuth convention (0 deg = world -Z, decreasing clockwise).
export function computeRadarHeadingRad(playerYawDeg, uv = null) {
  const azRad = ((Number(playerYawDeg) || 0) * Math.PI) / 180;
  // ScenePhysicsMovement: forwardX = -sin(az), forwardZ = -cos(az) -> dCryX = -sin(az), dCryY = +cos(az).
  const dCryX = -Math.sin(azRad);
  const dCryY = Math.cos(azRad);
  let du = dCryX;
  let dv = -dCryY;
  if (uv?.croppedCity) {
    du = -dCryY;
    dv = -dCryX;
  } else if (uv?.croppedZone) {
    du = dCryY;
    dv = dCryX;
  }
  return Math.atan2(du, -dv);
}

export function computeZoneMapUv(cryX, cryY, zoneInfo = null, mapWorldSize = 3072) {
  const worldW = Number(zoneInfo?.worldWidth) > 0 ? Number(zoneInfo.worldWidth) : Math.max(1, Number(mapWorldSize) || 3072);
  const worldH = Number(zoneInfo?.worldHeight) > 0 ? Number(zoneInfo.worldHeight) : Math.max(1, Number(mapWorldSize) || 3072);
  const ox = Number(zoneInfo?.offsetX) || 0;
  const oy = Number(zoneInfo?.offsetY) || 0;
  const mapW = Number(zoneInfo?.mapWidth) || 0;
  const mapH = Number(zoneInfo?.mapHeight) || 0;
  // Cropped city NewMap textures (LC1/LC1a Sanctum 639m, DC1/DC1a Pandaemonium 705m) map CryEngine +X north (-V)
  // and +Y west (-U) from the top-right (worldWidth - offsetX, worldHeight - offsetY) corner.
  if (mapW > 0 && mapH > 0 && mapW < worldW * 0.45 && mapH < worldH * 0.45) {
    const u = Math.max(0, Math.min(1, (worldH - oy - Number(cryY)) / mapH));
    const v = Math.max(0, Math.min(1, (worldW - ox - Number(cryX)) / mapW));
    return { u, v, worldWidth: mapW, worldHeight: mapH, croppedCity: true };
  }
  // Cropped outdoor zone NewMap textures (e.g. LF1 Poeta 1540m ox=697, DF1 Ishalgen 2300m ox=740, DF1A Altgard 2790m)
  // place offset_x along CryEngine +Y (horizontal U) and offset_y along CryEngine +X (vertical V).
  if (mapW > 0 && mapH > 0 && mapW < worldW && mapH < worldH && ox >= 0 && oy >= 0 && (ox > 0 || oy > 0)) {
    const u = Math.max(0, Math.min(1, (Number(cryY) - ox) / mapW));
    const v = Math.max(0, Math.min(1, (Number(cryX) - oy) / mapH));
    return { u, v, worldWidth: mapW, worldHeight: mapH, croppedCity: false, croppedZone: true };
  }
  const u = Math.max(0, Math.min(1, (Number(cryX) - ox) / worldW));
  const v = Math.max(0, Math.min(1, 1.0 - ((Number(cryY) - oy) / worldH)));
  return { u, v, worldWidth: worldW, worldHeight: worldH, croppedCity: false };
}

const CONTINENT_DDS_MAP = {
  light: ['textures/ui/worldmap_light_1.dds', 'textures/ui/worldmap_globe.dds'],
  dark: ['textures/ui/worldmap_dark_1.dds', 'textures/ui/worldmap_globe.dds'],
  abyss: ['textures/ui/worldmap_abyss_1.dds', 'textures/ui/worldmap_globe.dds'],
  dragon: ['textures/ui/worldmap_dragon_1_new.dds', 'textures/ui/worldmap_globe.dds'],
  globe: ['textures/ui/worldmap_globe.dds']
};

export class MapRadarWidget {
  constructor(wasmClient, options = {}) {
    this.wasm = wasmClient || null;
    this.mapWorldSize = Number(options.mapWorldSize) || 3072;
    this._maxZoneCacheEntries = 8;
    this._zoneImageCache = new Map(); // key -> { canvas, width, height, zoneInfo, ddsPath }
    this._continentCache = new Map(); // regionKey -> { canvas, width, height, ddsPath }
    this._maskCanvas = null;
    this._loadingKeys = new Set();

    this.radarCanvas = null;
    this.fullMapModalEl = null;
    this.fullMapCanvas = null;
    this.fullMapInfoEl = null;
    this.transparentMapCanvas = null;
    this.isFullMapOpen = false;
    this.isTransparentMapOpen = false;
    this.fullMapZoom = 1.0;
    this.radarZoom = 1.0;
    this.activeContinent = null; // null = current zone map, or 'light' | 'dark' | 'abyss' | 'dragon' | 'globe'
    this.currentWorldId = 0;
    this.currentZoneName = '';
    this.currentLevelName = '';
    this.fullMapZoneName = '';
    this._repaintScheduled = false;
    this._skinRenderer = options.skinRenderer || null;
    this._radarSpriteImages = new Map();
  }

  setSkinRenderer(renderer) {
    this._skinRenderer = renderer || null;
  }

  cycleRadarZoom() {
    const steps = [1.0, 1.4, 0.72];
    const idx = steps.findIndex((v) => Math.abs(v - (this.radarZoom || 1.0)) < 0.08);
    this.radarZoom = steps[(idx + 1) % steps.length];
    return this.radarZoom;
  }

  _getRadarSpriteImage(skinName, size = 16) {
    if (!skinName || !this._skinRenderer?.renderSkinDataUrl || typeof Image === 'undefined') return null;
    const key = `${skinName}:${size}`;
    const existing = this._radarSpriteImages.get(key);
    if (existing !== undefined) return existing && existing.complete && existing.naturalWidth > 0 ? existing : null;
    const url = this._skinRenderer.renderSkinDataUrl(skinName, size, size);
    if (!url) {
      // Do not permanently cache null so icons resolve as soon as DDS atlases finish hydrating
      return null;
    }
    const img = new Image();
    img.src = url;
    this._radarSpriteImages.set(key, img);
    return img.complete && img.naturalWidth > 0 ? img : null;
  }

  setMarkerFilters(filters = {}) {
    this.markerFilters = { ...(this.markerFilters || {}), ...(filters || {}) };
    return this.markerFilters;
  }

  _shouldShowMapMarker(ent, marker) {
    const f = this.markerFilters;
    if (!f || !ent) return true;
    const skin = String(marker?.skin || '').toLowerCase();
    if (!ent.isNpc) {
      if ((ent.isHostile || ent.isEnemy) && f.group_3 === false) return false;
      if (f.group_2 === false && !ent.isHostile && !ent.isEnemy) return false;
      return true;
    }
    if (skin.includes('mission') || skin.includes('quest')) {
      return f.group_0 !== false && f.cb_show_0 !== false;
    }
    if (skin.includes('teleport') || skin.includes('warehouse') || skin.includes('stigma') || skin.includes('postbox') || skin.includes('bindstone') || skin.includes('merchant')) {
      if (f.group_1 === false) return false;
      if (skin.includes('merchant') && f.cb_show_1 === false) return false;
      if (skin.includes('warehouse') && f.cb_show_2 === false) return false;
      if (skin.includes('teleport') && f.cb_show_3 === false) return false;
      if (skin.includes('bindstone') && f.cb_show_4 === false) return false;
      if (skin.includes('postbox') && f.cb_show_5 === false) return false;
      if (skin.includes('stigma') && f.cb_show_6 === false) return false;
      return true;
    }
    if (skin.includes('gather')) return f.group_2 !== false;
    if (ent.isHostile) return f.group_3 !== false;
    return f.group_1 !== false;
  }

  _classifyRadarEntityMarker(ent, nearbyQuests = null, activeQuests = null) {
    if (!ent) return { skin: 'v5_radar_npc_icon1', fallbackColor: '#5ef27c', size: 7 };
    if (!ent.isNpc) {
      if (ent.isHostile || ent.isEnemy) return { skin: 'v5_radar_pc_enemy_icon1', fallbackColor: '#ff4642', size: 8 };
      if (ent.isPartyMember) return { skin: 'v5_radar_party_icon1', fallbackColor: '#48d6ff', size: 9 };
      return { skin: 'v5_radar_party_icon1', fallbackColor: '#4ad4ff', size: 7 };
    }
    // Check authentic per-NPC quest indicator via QuestMarkerResolver (SM_NEARBY_QUESTS + SM_QUEST_LIST)
    const qMarker = resolveNpcQuestMarker(ent, { nearbyQuests, activeQuests, wasmClient: this.wasm });
    if (qMarker) {
      if (qMarker === 'mission' || qMarker === 'mission_reward' || qMarker === 'mission_progress') {
        return { skin: 'v5_radar_mission_icon', fallbackColor: '#ffd54f', size: 13 };
      }
      if (qMarker === 'reward') {
        return { skin: 'v5_radar_important_quest_give_icon', fallbackColor: '#ffda47', size: 12 };
      }
      if (qMarker === 'quest_upcoming' || qMarker === 'progress') {
        return { skin: 'v5_radar_quest_give_icon', fallbackColor: '#b8c6d4', size: 11 };
      }
      return { skin: 'v5_radar_quest_give_icon', fallbackColor: '#56c8ff', size: 12 };
    }
    const hintText = `${ent.title || ''} ${ent.npcType || ''} ${ent.uiType || ''} ${ent.name || ''}`.toLowerCase();
    if (ent.isHostile) return { skin: 'v5_radar_pc_enemy_icon1', fallbackColor: '#ff4642', size: 7 };
    if (/teleporter|flight|voo|teleporte|airship/i.test(hintText)) return { skin: 'v5_radar_icon_teleport', fallbackColor: '#7be3ff', size: 11 };
    if (/warehouse|armaz|deposito|vault|legion.*bank/i.test(hintText)) return { skin: 'v5_radar_icon_warehouse', fallbackColor: '#f6d170', size: 11 };
    if (/stigma|estigma/i.test(hintText)) return { skin: 'v5_radar_icon_stigma_master', fallbackColor: '#c699ff', size: 11 };
    if (/mail|postbox|correio|caixa de correio/i.test(hintText)) return { skin: 'v5_radar_postbox_icon', fallbackColor: '#8ad4ff', size: 11 };
    if (/bind|obelisk|obelisco|kisk/i.test(hintText)) return { skin: 'v5_radar_bindstone_icon', fallbackColor: '#8cf0ff', size: 11 };
    if (/merchant|vendor|trader|shop|comerciante|mercador|vendedor|broker/i.test(hintText)) return { skin: 'v5_radar_icon_merchant', fallbackColor: '#ffd670', size: 11 };
    if (/gather|herb|ore|aether|coleta/i.test(hintText)) return { skin: 'v5_radar_gather_icon', fallbackColor: '#98f57b', size: 9 };
    return { skin: 'v5_radar_npc_icon1', fallbackColor: '#62ee80', size: 6 };
  }

  _putZoneCache(key, entry) {
    if (this._zoneImageCache.has(key)) {
      this._zoneImageCache.delete(key);
    } else if (this._zoneImageCache.size >= this._maxZoneCacheEntries) {
      const oldestKey = this._zoneImageCache.keys().next().value;
      if (oldestKey !== undefined) this._zoneImageCache.delete(oldestKey);
    }
    this._zoneImageCache.set(key, entry);
  }

  _getZoneCache(key) {
    if (!this._zoneImageCache.has(key)) return null;
    const entry = this._zoneImageCache.get(key);
    this._zoneImageCache.delete(key);
    this._zoneImageCache.set(key, entry);
    return entry;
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

    // Ask VFS to mount any unmounted newmap / zonemap PAKs for these paths first
    try {
      await this.wasm.locateAndMountMissingPaks?.(candidates);
    } catch {}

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
        const tex = await this.wasm.loadDdsFromPakAsync(target, { wantRgbaFallback: true });
        const canvas = this._rgbaToCanvas(tex);
        if (canvas) return { canvas, path: target };
      } catch {}
    }
    return { canvas: null, path: '' };
  }

  async _buildNewmapTiledCanvas(lvl) {
    if (!lvl || !this.wasm || typeof this.wasm.loadDdsFromPakAsync !== 'function' || typeof document === 'undefined') {
      return { canvas: null, path: '' };
    }
    const probePaths = [`textures/ui/newmap/${lvl}/${lvl}_000.dds`, `textures/ui/newmap/${lvl}/${lvl}_004.dds`];
    try {
      await this.wasm.locateAndMountMissingPaks?.(probePaths);
    } catch {}
    const ddsEntries = typeof this.wasm.listEntries === 'function' ? (this.wasm.listEntries('.dds') || []) : [];
    const prefix = `textures/ui/newmap/${lvl}/${lvl}_`;
    const numbered = [];
    for (const e of ddsEntries) {
      const low = String(e || '').replace(/\\/g, '/').toLowerCase();
      if (!low.startsWith(prefix)) continue;
      const m = new RegExp(`^textures/ui/newmap/${lvl}/${lvl}_(\\d{3})\\.dds$`).exec(low);
      if (m) numbered.push({ idx: Number(m[1]), entry: e });
    }
    if (numbered.length === 0) return { canvas: null, path: '' };
    numbered.sort((a, b) => a.idx - b.idx);
    const maxIdx = numbered[numbered.length - 1].idx;
    const gridN = maxIdx >= 9 ? 4 : (maxIdx >= 4 ? 3 : (maxIdx >= 1 ? 2 : 1));
    const totalTiles = gridN * gridN;
    const tileMap = new Map(numbered.filter((t) => t.idx < totalTiles).map((t) => [t.idx, t.entry]));
    if (tileMap.size === 0) return { canvas: null, path: '' };

    const outSize = gridN >= 3 ? 1024 : 512;
    const tileStep = outSize / gridN;
    const outCanvas = document.createElement('canvas');
    outCanvas.width = outSize;
    outCanvas.height = outSize;
    const ctx = outCanvas.getContext?.('2d');
    if (!ctx) return { canvas: null, path: '' };
    ctx.fillStyle = '#0c1622';
    ctx.fillRect(0, 0, outSize, outSize);

    let drawn = 0;
    // Authentic Aion Classic newmap tiles are column-major: col = floor(idx / N), row = idx % N
    const pairs = [...tileMap.entries()];
    await Promise.all(pairs.map(async ([idx, entry]) => {
      try {
        await this.wasm.ensureAllEntryLayersAvailable?.(entry);
        const tex = await this.wasm.loadDdsFromPakAsync(entry, { wantRgbaFallback: true });
        const tileCv = this._rgbaToCanvas(tex);
        if (!tileCv || tileCv._isVirtual) return;
        const col = Math.floor(idx / gridN);
        const row = idx % gridN;
        ctx.drawImage(tileCv, col * tileStep, row * tileStep, tileStep + 0.5, tileStep + 0.5);
        drawn++;
      } catch {}
    }));
    if (drawn === 0) return { canvas: null, path: '' };
    return { canvas: outCanvas, path: `textures/ui/newmap/${lvl}/${lvl}_000..${String(totalTiles - 1).padStart(3, '0')}.dds` };
  }

  async ensureContinentMapLoadedAsync(regionKey = 'light') {
    const key = String(regionKey || 'light').toLowerCase();
    if (this._continentCache.has(key)) return this._continentCache.get(key);
    const loadTag = `continent:${key}`;
    if (this._loadingKeys.has(loadTag)) return null;
    this._loadingKeys.add(loadTag);
    try {
      const candidates = CONTINENT_DDS_MAP[key] || CONTINENT_DDS_MAP.globe;
      const { canvas, path } = await this._findAndLoadDdsCanvas(candidates);
      const entry = {
        regionKey: key,
        ddsPath: path,
        canvas,
        width: canvas?.width || 1024,
        height: canvas?.height || 1024
      };
      this._continentCache.set(key, entry);
      return entry;
    } finally {
      this._loadingKeys.delete(loadTag);
    }
  }

  async ensureZoneMapLoadedAsync(worldId, levelName = '') {
    const wid = Number(worldId) || 0;
    const lvlClean = String(levelName || '').trim().toLowerCase();
    const cacheKey = wid > 0 ? wid : (lvlClean || 'globe');
    const cached = this._getZoneCache(cacheKey);
    if (cached) return cached;
    const loadTag = `zone:${cacheKey}`;
    if (this._loadingKeys.has(loadTag)) return null;
    this._loadingKeys.add(loadTag);

    try {
      const zoneInfo = (this.wasm?.lookupZoneMap?.(wid) || (lvlClean ? this.wasm?.lookupZoneMap?.(lvlClean) : null)) || null;
      const resolvedWorldLvl = (!lvlClean && !zoneInfo?.name && wid > 0)
        ? (await this.wasm?.resolveWorldLevelName?.(wid).catch(() => ''))
        : '';
      const lvl = String(lvlClean || zoneInfo?.name || resolvedWorldLvl || '').toLowerCase();
      const upperLvl = lvl.toUpperCase();
      const candidates = [];
      if (lvl) {
        candidates.push(
          `textures/ui/zonemap/${upperLvl}_map.dds`,
          `textures/ui/zonemap/${lvl}_map.dds`,
          `textures/ui/zonemap/${lvl}.dds`,
          `levels/${lvl}/${lvl}_map.dds`,
          `textures/ui/newmap/${lvl}/${lvl}_004.dds`,
          `textures/ui/newmap/${lvl}/${lvl}_a.dds`
        );
      }
      candidates.push('textures/ui/worldmap_globe.dds');

      const [tiledRes, maskRes] = await Promise.all([
        lvl ? this._buildNewmapTiledCanvas(lvl) : Promise.resolve({ canvas: null, path: '' }),
        this._maskCanvas
          ? Promise.resolve({ canvas: this._maskCanvas })
          : this._findAndLoadDdsCanvas(['textures/ui/v3_radar_mask.dds'])
      ]);
      const { canvas, path } = tiledRes?.canvas ? tiledRes : await this._findAndLoadDdsCanvas(candidates);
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
      this._putZoneCache(cacheKey, entry);
      return entry;
    } finally {
      this._loadingKeys.delete(loadTag);
    }
  }

  attachToRadarContainer(radarWrapEl, radarWidgetEl = null) {
    if (typeof document === 'undefined' || (!radarWrapEl && !radarWidgetEl)) return null;
    const host = radarWidgetEl || radarWrapEl;
    this._hasXmlFrame = Boolean(radarWidgetEl && radarWrapEl && radarWidgetEl !== radarWrapEl);
    if (this.radarCanvas && this.radarCanvas.parentNode === host) return this.radarCanvas;

    const canvas = document.createElement('canvas');
    canvas.className = 'cry-ui-radar-canvas';
    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    const baseSize = this._hasXmlFrame ? 238 : 160;
    const res = Math.round(baseSize * dpr);
    canvas.width = res;
    canvas.height = res;
    host.appendChild(canvas);
    this.radarCanvas = canvas;
    return canvas;
  }

  attachFullMapCanvas(hostEl, { width = 760, height = 560, infoEl = null } = {}) {
    if (typeof document === 'undefined' || !hostEl) return null;
    let canvas = hostEl.querySelector?.('.cry-ui-worldmap-canvas') || null;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.className = 'cry-ui-worldmap-canvas';
      canvas.width = Math.max(256, Math.round(width));
      canvas.height = Math.max(200, Math.round(height));
      hostEl.appendChild(canvas);
    }
    this.fullMapCanvas = canvas;
    if (infoEl) this.fullMapInfoEl = infoEl;
    return canvas;
  }

  attachTransparentMapCanvas(hostEl, { width = 520, height = 520 } = {}) {
    if (typeof document === 'undefined' || !hostEl) return null;
    let canvas = hostEl.querySelector?.('.cry-ui-alphamap-canvas') || null;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.className = 'cry-ui-alphamap-canvas';
      canvas.width = Math.max(256, Math.round(width));
      canvas.height = Math.max(256, Math.round(height));
      hostEl.appendChild(canvas);
    }
    this.transparentMapCanvas = canvas;
    this.isTransparentMapOpen = true;
    return canvas;
  }

  detachTransparentMapCanvas() {
    this.transparentMapCanvas = null;
    this.isTransparentMapOpen = false;
  }

  _scheduleFullMapRepaint() {
    if (this._repaintScheduled || (!this.isFullMapOpen && !this.isTransparentMapOpen) || !this._lastRadarArgs) return;
    this._repaintScheduled = true;
    const run = () => {
      this._repaintScheduled = false;
      if ((this.isFullMapOpen || this.isTransparentMapOpen) && this._lastRadarArgs) {
        this.renderRadarFrame(this._lastRadarArgs);
      }
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
    else setTimeout(run, 0);
  }

  setContinentView(regionKey = null) {
    this.activeContinent = regionKey ? String(regionKey).toLowerCase() : null;
    if (this.activeContinent) {
      this.ensureContinentMapLoadedAsync(this.activeContinent).then((entry) => {
        if (entry) this._scheduleFullMapRepaint();
      }).catch(() => {});
    }
  }

  setZoneViewByLevel(levelName, zoneTitle = '') {
    this.activeContinent = null;
    this.fullMapWorldId = 0;
    this.fullMapLevelName = String(levelName || '').toLowerCase();
    if (zoneTitle) this.fullMapZoneName = zoneTitle;
    if (this.fullMapLevelName) {
      this.ensureZoneMapLoadedAsync(0, this.fullMapLevelName).then((entry) => {
        if (entry) this._scheduleFullMapRepaint();
      }).catch(() => {});
    }
  }

  renderRadarFrame({ worldId = 0, levelName = '', playerPos = [0, 0, 0], playerYawDeg = 0, entities = [], nearbyQuests = null, activeQuests = null, flyState = null } = {}) {
    this._lastRadarArgs = { worldId, levelName, playerPos, playerYawDeg, entities, nearbyQuests, activeQuests, flyState };
    const wid = Number(worldId) || this.currentWorldId || 0;
    const lvl = String(levelName || this.currentLevelName || '').toLowerCase();
    const cached = (wid > 0 ? this._getZoneCache(wid) : null) || (lvl ? this._getZoneCache(lvl) : null);
    if (!cached && (wid > 0 || lvl)) {
      this.ensureZoneMapLoadedAsync(wid, lvl).catch(() => {});
    }

    const cryX = Number(playerPos?.[0]) || 0;
    const cryY = -(Number(playerPos?.[2]) || 0);
    const uv = computeZoneMapUv(cryX, cryY, cached?.zoneInfo, this.mapWorldSize);

    if (this.radarCanvas) {
      const ctx = this.radarCanvas.getContext?.('2d');
      if (ctx) {
        const w = this.radarCanvas.width;
        const h = this.radarCanvas.height;
        const cx = w * 0.5;
        const cy = h * 0.5;
        const r = Math.min(cx, cy) - 3;

        ctx.clearRect(0, 0, w, h);
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.clip();

        ctx.fillStyle = '#0c1622';
        ctx.fillRect(0, 0, w, h);
        const zoomFactor = Math.max(0.5, Math.min(2.0, Number(this.radarZoom) || 1.0));
        const zoomPixels = (uv.croppedCity ? 184 : 190) / zoomFactor;
        const mapWpx = cached?.width || 1024;
        const mapHpx = cached?.height || 1024;
        if (cached?.canvas && !cached.canvas._isVirtual) {
          const sx = Math.max(0, Math.min(mapWpx - 1, uv.u * mapWpx - zoomPixels * 0.5));
          const sy = Math.max(0, Math.min(mapHpx - 1, uv.v * mapHpx - zoomPixels * 0.5));
          const sw = Math.min(zoomPixels, mapWpx - sx);
          const sh = Math.min(zoomPixels, mapHpx - sy);
          try {
            ctx.drawImage(cached.canvas, sx, sy, Math.max(1, sw), Math.max(1, sh), 0, 0, w, h);
          } catch {}
        } else {
          ctx.strokeStyle = 'rgba(110, 175, 220, 0.14)';
          ctx.lineWidth = 1;
          for (let g = 18; g < w; g += 22) {
            ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, h); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(w, g); ctx.stroke();
          }
        }

        const radarRangeM = 140;
        const scalePxPerM = r / radarRangeM;
        const dprScale = w / 160;
        const list = Array.isArray(entities) ? entities : [];

        for (let i = 0; i < list.length; i++) {
          const ent = list[i];
          if (!ent) continue;
          let px, py;
          if (cached?.canvas && !cached.canvas._isVirtual) {
            const euv = computeZoneMapUv(ent.x, ent.y, cached?.zoneInfo, this.mapWorldSize);
            px = cx + ((euv.u - uv.u) * mapWpx) * (w / zoomPixels);
            py = cy + ((euv.v - uv.v) * mapHpx) * (h / zoomPixels);
          } else {
            const dx = (Number(ent.x) || 0) - cryX;
            const dy = (Number(ent.y) || 0) - cryY;
            px = cx + dx * scalePxPerM;
            py = cy - dy * scalePxPerM;
          }
          if (Math.hypot(px - cx, py - cy) > r - 5 * dprScale) continue;

          const marker = this._classifyRadarEntityMarker(ent, nearbyQuests, activeQuests);
          const spr = this._getRadarSpriteImage(marker.skin, marker.size);
          if (spr) {
            const sz = Math.round(marker.size * dprScale);
            ctx.drawImage(spr, px - sz * 0.5, py - sz * 0.5, sz, sz);
          } else {
            ctx.beginPath();
            ctx.fillStyle = marker.fallbackColor;
            ctx.strokeStyle = '#09121a';
            ctx.lineWidth = Math.max(0.8, 0.8 * dprScale);
            ctx.arc(px, py, 2.8 * dprScale, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
        }

        const hasMapTex = Boolean(cached?.canvas && !cached.canvas._isVirtual);
        const rad = computeRadarHeadingRad(playerYawDeg, hasMapTex ? uv : null);
        // Authentic CryEngine radar camera vision cone + native v5_radar_pc_icon directional pointer
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rad);
        if (typeof ctx.createRadialGradient === 'function') {
          const coneGrad = ctx.createRadialGradient(0, 0, 2 * dprScale, 0, 0, r * 0.88);
          coneGrad.addColorStop(0, 'rgba(218, 232, 248, 0.26)');
          coneGrad.addColorStop(1, 'rgba(218, 232, 248, 0.0)');
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.arc(0, 0, r * 0.88, -Math.PI * 0.5 - 0.46, -Math.PI * 0.5 + 0.46);
          ctx.closePath();
          ctx.fillStyle = coneGrad;
          ctx.fill();
        }

        const isFlying = Boolean(flyState?.isFlying || flyState?.isGliding);
        const pcSprite = this._getRadarSpriteImage(isFlying ? 'v5_radar_pc_icon_fly' : 'v5_radar_pc_icon', 18);
        if (pcSprite) {
          const ps = Math.round(18 * dprScale);
          ctx.drawImage(pcSprite, -ps * 0.5, -ps * 0.5, ps, ps);
        } else {
          ctx.beginPath();
          ctx.moveTo(0, -6 * dprScale);
          ctx.lineTo(4.5 * dprScale, 5 * dprScale);
          ctx.lineTo(0, 2.5 * dprScale);
          ctx.lineTo(-4.5 * dprScale, 5 * dprScale);
          ctx.closePath();
          ctx.fillStyle = '#fff5b8';
          ctx.strokeStyle = '#1b160c';
          ctx.lineWidth = 1.2 * dprScale;
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();

        ctx.restore();

        // Draw perimeter Flight Gauge arc + fallback bezel ONLY when native XML radar_dialog + fly_gauge01 is absent
        // (e.g. Mobile HUD or headless mode). On Desktop, native fly_gauge01 (v3_fly_gauge_fly_time01) renders this ring!
        if (!this._hasXmlFrame) {
          const fRatio = Number.isFinite(Number(flyState?.ratio)) ? Math.max(0, Math.min(1, Number(flyState.ratio))) : 1.0;
          const canFlyNow = Boolean(flyState?.canFly || flyState?.isFlying || flyState?.isGliding);
          const isActiveFly = Boolean(flyState?.isFlying || flyState?.isGliding);
          const isLow = flyState?.severity === 'critical' || fRatio <= 0.20;
          const isWarn = flyState?.severity === 'warning' || (fRatio > 0.20 && fRatio <= 0.40);

          if (fRatio > 0.005) {
            let arcColor = 'rgba(72, 168, 96, 0.72)';
            if (canFlyNow || fRatio < 0.999) {
              if (isLow) {
                const pulse = 0.68 + 0.32 * Math.sin(Date.now() * 0.012);
                arcColor = `rgba(255, 76, 76, ${pulse.toFixed(2)})`;
              } else if (isWarn) {
                arcColor = 'rgba(255, 186, 74, 0.94)';
              } else {
                arcColor = isActiveFly ? 'rgba(92, 236, 152, 0.96)' : 'rgba(64, 206, 118, 0.88)';
              }
            }
            ctx.strokeStyle = arcColor;
            ctx.lineWidth = (isActiveFly ? 2.4 : 1.9) * dprScale;
            ctx.lineCap = 'round';
            const startAng = -Math.PI * 0.5;
            const endAng = startAng + Math.PI * 2 * fRatio;
            ctx.beginPath();
            ctx.arc(cx, cy, r - 0.5 * dprScale, startAng, endAng);
            ctx.stroke();
            ctx.lineCap = 'butt';
          }

          ctx.strokeStyle = 'rgba(222, 194, 128, 0.78)';
          ctx.lineWidth = 1.2 * dprScale;
          ctx.beginPath();
          ctx.arc(cx, cy, r + 1.0 * dprScale, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = '#f5da88';
          ctx.font = `bold ${Math.round(9 * dprScale)}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText('N', cx, 11 * dprScale);
        }
      }
    }

    if (this.isFullMapOpen && this.fullMapCanvas) {
      const fWid = this.fullMapWorldId || wid;
      const fLvl = this.fullMapLevelName || lvl;
      const sameZone = (!this.fullMapLevelName || this.fullMapLevelName.replace(/^([ld]c1)a$/, '$1') === lvl.replace(/^([ld]c1)a$/, '$1'));
      const fullCached = (fWid > 0 ? this._getZoneCache(fWid) : null) || (fLvl ? this._getZoneCache(fLvl) : null);
      const fullLoadTag = `zone:${fWid > 0 ? fWid : (fLvl || 'globe')}`;
      if (!fullCached && (fWid > 0 || fLvl) && !this._loadingKeys.has(fullLoadTag)) {
        this.ensureZoneMapLoadedAsync(fWid, fLvl).then((entry) => {
          if (entry) this._scheduleFullMapRepaint();
        }).catch(() => {});
      }
      this._renderMapOntoCanvas(this.fullMapCanvas, {
        wid: fWid, cryX, cryY, uv, cached: fullCached,
        targetLevelName: fLvl,
        entities: sameZone ? entities : [],
        activeQuests, nearbyQuests: sameZone ? nearbyQuests : null,
        hidePlayerMarker: !sameZone,
        transparent: false,
        continent: this.activeContinent ? this._continentCache.get(this.activeContinent) : null
      });
    }
    if (this.isTransparentMapOpen && this.transparentMapCanvas) {
      this._renderMapOntoCanvas(this.transparentMapCanvas, {
        wid, cryX, cryY, uv, cached, targetLevelName: lvl, entities, activeQuests, nearbyQuests,
        transparent: true,
        continent: null
      });
    }
  }

  _renderMapOntoCanvas(targetCanvas, { wid, cryX, cryY, uv, cached, targetLevelName = '', entities, activeQuests, nearbyQuests, transparent = false, continent = null, hidePlayerMarker = false }) {
    if (!targetCanvas) return;
    const ctx = targetCanvas.getContext?.('2d');
    if (!ctx) return;
    const w = targetCanvas.width;
    const h = targetCanvas.height;

    ctx.clearRect(0, 0, w, h);
    ctx.save();
    if (transparent) ctx.globalAlpha = 0.68;

    const source = continent?.canvas && !continent.canvas._isVirtual
      ? continent
      : (cached?.canvas && !cached.canvas._isVirtual ? cached : null);

    if (source) {
      try {
        ctx.drawImage(source.canvas, 0, 0, w, h);
      } catch {}
    } else {
      ctx.fillStyle = transparent ? 'rgba(9, 17, 28, 0.52)' : '#09111c';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(130, 190, 235, 0.16)';
      ctx.lineWidth = 1;
      for (let gx = 40; gx < w; gx += 40) {
        ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
      }
      for (let gy = 40; gy < h; gy += 40) {
        ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
      }
    }

    ctx.globalAlpha = 1.0;
    if (!continent) {
      const levelCode = String(cached?.levelName || targetLevelName || this.currentLevelName || '').toLowerCase();
      const anno = levelCode ? getOrFetchZoneAnnotations(this.wasm, levelCode, () => this._scheduleFullMapRepaint()) : null;
      if (anno) {
        drawWorldMapAnnotations(ctx, {
          w,
          h,
          anno,
          transparent,
          filters: this.mapFilters || null,
          computeUv: (ax, ay) => computeZoneMapUv(ax, ay, cached?.zoneInfo, this.mapWorldSize)
        });
      }
      const list = Array.isArray(entities) ? entities : [];
      for (let i = 0; i < list.length; i++) {
        const ent = list[i];
        if (!ent) continue;
        const marker = this._classifyRadarEntityMarker(ent, nearbyQuests, activeQuests);
        if (!this._shouldShowMapMarker(ent, marker)) continue;
        const euv = computeZoneMapUv(ent.x, ent.y, cached?.zoneInfo, this.mapWorldSize);
        const ex = euv.u * w;
        const ey = euv.v * h;
        const spr = this._getRadarSpriteImage(marker.skin, marker.size);
        if (spr) {
          ctx.drawImage(spr, ex - marker.size * 0.5, ey - marker.size * 0.5, marker.size, marker.size);
        } else {
          ctx.beginPath();
          ctx.fillStyle = marker.fallbackColor || (ent.isNpc ? '#57ec7c' : '#58bdff');
          ctx.arc(ex, ey, 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (!hidePlayerMarker) {
        const px = uv.u * w;
        const py = uv.v * h;
        ctx.beginPath();
        ctx.fillStyle = '#ffe57f';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        ctx.arc(px, py, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();

    if (!transparent && this.fullMapInfoEl) {
      const qActiveCnt = activeQuests instanceof Map ? activeQuests.size : 0;
      const qNearCnt = nearbyQuests instanceof Map ? nearbyQuests.size : 0;
      const npcEntCnt = Array.isArray(entities) ? entities.length : 0;
      const nearbyTotal = Math.max(qNearCnt, npcEntCnt);
      const isPt = resolveEffectivePtLang({ wasm: this.wasm });
      const zoneTitle = this.activeContinent
        ? `Atreia (${this.activeContinent.toUpperCase()})`
        : (this.fullMapZoneName || this.currentZoneName || cached?.zoneInfo?.name || `${isPt ? 'Mapa' : 'Map'} ${wid}`);
      this.fullMapInfoEl.textContent = isPt
        ? `${zoneTitle}  |  X: ${Math.round(cryX)}  Y: ${Math.round(cryY)}  |  Missões Ativas: ${qActiveCnt}  |  Próximos: ${nearbyTotal}`
        : `${zoneTitle}  |  X: ${Math.round(cryX)}  Y: ${Math.round(cryY)}  |  Active Quests: ${qActiveCnt}  |  Nearby: ${nearbyTotal}`;
    }
  }

  /**
   * Synchronously toggles World Map painting state.
   * When `hostEl` is provided (always provided by CryUiRenderer's PAK `v3_map_dialog.xml`),
   * attaches the map canvas directly inside the authentic PAK dialog with zero generic wrapper chrome.
   */
  toggleFullMap(open = null, { worldId = 0, levelName = '', zoneName = '', protocol = null, hostEl = null, infoEl = null, width = 760, height = 560 } = {}) {
    if (typeof document === 'undefined') return false;
    const nextState = open === null ? !this.isFullMapOpen : Boolean(open);
    this.isFullMapOpen = nextState;
    if (worldId) this.fullMapWorldId = Number(worldId);
    if (levelName) this.fullMapLevelName = String(levelName).toLowerCase();
    if (zoneName) this.fullMapZoneName = zoneName;

    if (!nextState) {
      if (this.fullMapModalEl && !this._usesExternalHost) {
        this.fullMapModalEl.style.display = 'none';
      }
      this.fullMapCanvas = null;
      this.fullMapWorldId = 0;
      this.fullMapLevelName = '';
      this.fullMapZoneName = '';
      return false;
    }

    if (protocol?.sendShowMap) protocol.sendShowMap();
    const targetWid = this.fullMapWorldId || this.currentWorldId;
    const targetLvl = this.fullMapLevelName || this.currentLevelName;
    if (targetWid > 0 || targetLvl) {
      this.ensureZoneMapLoadedAsync(targetWid, targetLvl).then((entry) => {
        if (entry) this._scheduleFullMapRepaint();
      }).catch(() => {});
    }

    if (hostEl) {
      this._usesExternalHost = true;
      this.fullMapModalEl = hostEl;
      this.attachFullMapCanvas(hostEl, { width, height, infoEl });
      return true;
    }

    // Minimal headless fallback ONLY if called directly outside CryUiRenderer
    this._usesExternalHost = false;
    if (!this.fullMapModalEl) {
      const modal = document.createElement('div');
      modal.id = 'cry-ui-worldmap-modal';
      modal.className = 'cry-pak-dialog cry-pak-worldmap-dialog';
      const canvas = document.createElement('canvas');
      canvas.className = 'cry-ui-worldmap-canvas';
      canvas.width = width;
      canvas.height = height;
      const info = document.createElement('div');
      info.className = 'cry-ui-worldmap-footer';
      info.textContent = this.currentZoneName || 'Mapa';
      modal.appendChild(canvas);
      modal.appendChild(info);
      document.body.appendChild(modal);
      this.fullMapModalEl = modal;
      this.fullMapCanvas = canvas;
      this.fullMapInfoEl = info;
    }
    this.fullMapModalEl.style.display = 'block';
    return true;
  }

  dispose() {
    if (this.fullMapModalEl?.parentNode && !this._usesExternalHost) {
      this.fullMapModalEl.parentNode.removeChild(this.fullMapModalEl);
    }
    this.fullMapModalEl = null;
    this.fullMapCanvas = null;
    this.fullMapInfoEl = null;
    this.transparentMapCanvas = null;
    this.radarCanvas = null;
    this._maskCanvas = null;
    this.isFullMapOpen = false;
    this.isTransparentMapOpen = false;
    this._loadingKeys?.clear?.();
    this._radarSpriteImages?.clear?.();
    this._zoneImageCache.clear();
    this._continentCache.clear();
  }
}
