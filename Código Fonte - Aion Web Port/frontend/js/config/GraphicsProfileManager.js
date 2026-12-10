// public/js/config/GraphicsProfileManager.js
// AION WEB ENGINE — Graphics Profiles, CryEngine CFG/DAT Import & Safe Browser Persistence.
// Preserves strict separation between read-only native client configs and local browser preferences.

export const GRAPHICS_PRESETS = {
  LOW: {
    id: 'LOW',
    label: 'Baixo (Desempenho)',
    renderScale: 0.72,
    viewDistance: 260,
    fogEnabled: true,
    shadows: false,
    postProcess: 'minimal',
    normalMapping: false,
    specularMapping: false,
    anisotropy: 2,
    particleDensity: 0.35,
    shaderQuality: 'LOW',
    waterQuality: 0,
    lodBias: 1.4,
    vramBudgetMb: 256,
    brightness: 1.0,
    contrast: 1.0,
    saturation: 1.0,
    gamma: 2.2,
    colorProfile: 0,
    colorTemp: 0.0,
    sharpness: 0.0
  },
  MEDIUM: {
    id: 'MEDIUM',
    label: 'Médio (Balanceado)',
    renderScale: 0.88,
    viewDistance: 460,
    fogEnabled: true,
    shadows: true,
    postProcess: 'standard',
    normalMapping: true,
    specularMapping: false,
    anisotropy: 4,
    particleDensity: 0.65,
    shaderQuality: 'MEDIUM',
    waterQuality: 1,
    lodBias: 1.0,
    vramBudgetMb: 512,
    brightness: 1.0,
    contrast: 1.0,
    saturation: 1.0,
    gamma: 2.2,
    colorProfile: 0,
    colorTemp: 0.0,
    sharpness: 0.0
  },
  HIGH: {
    id: 'HIGH',
    label: 'Alta Fidelidade',
    renderScale: 1.0,
    viewDistance: 720,
    fogEnabled: true,
    shadows: true,
    postProcess: 'aces',
    normalMapping: true,
    specularMapping: true,
    anisotropy: 16,
    particleDensity: 1.0,
    shaderQuality: 'HIGH',
    waterQuality: 2,
    lodBias: 0.85,
    vramBudgetMb: 1024,
    brightness: 1.0,
    contrast: 1.0,
    saturation: 1.0,
    gamma: 2.2,
    colorProfile: 0,
    colorTemp: 0.0,
    sharpness: 0.0
  },
  ULTRA: {
    id: 'ULTRA',
    label: 'Ultra CryEngine',
    renderScale: 1.25,
    viewDistance: 1050,
    fogEnabled: true,
    shadows: true,
    postProcess: 'aces_hdr',
    normalMapping: true,
    specularMapping: true,
    anisotropy: 16,
    particleDensity: 1.25,
    shaderQuality: 'ULTRA',
    waterQuality: 2,
    lodBias: 0.65,
    vramBudgetMb: 1024,
    brightness: 1.0,
    contrast: 1.0,
    saturation: 1.0,
    gamma: 2.2,
    colorProfile: 0,
    colorTemp: 0.0,
    sharpness: 0.0
  }
};

const IDB_DB_NAME = 'AionWebEngineProfiles';
const IDB_STORE_NAME = 'graphicsProfiles';
const IDB_KEY = 'activeWebProfile_v2';
const LS_PROFILE_KEY = 'aion_web_graphics_profile_v2';
const LS_USER_SETTINGS_KEY = 'aion_user_settings';

export class GraphicsProfileManager {
  constructor(options = {}) {
    this.storage = options.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    this.activePreset = 'HIGH';
    this.nativeClientConfigs = {
      available: false,
      systemCfg: { version: '', rawHeader: '', cvars: {} },
      systemOptionGraphics: { section: 'AION', options: {} },
      aionGraOpDeck: { version: 0, activeSlot: 0, presets: [] },
      scRenew: { shaderCacheVersion: '' }
    };
    this.webSettings = { ...GRAPHICS_PRESETS.HIGH, backend: 'AUTO', vsync: true };
    this._listeners = new Set();
  }

  onChange(fn) {
    if (typeof fn === 'function') this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emitChange() {
    const snap = this.getSnapshot();
    for (const fn of this._listeners) {
      try { fn(snap); } catch {}
    }
  }

  /**
   * Imports read-only native CryEngine client configs without modifying any source files.
   */
  loadFromNativeConfigs(nativeCfg) {
    if (!nativeCfg || typeof nativeCfg !== 'object') return this.getSnapshot();
    this.nativeClientConfigs = {
      available: Boolean(nativeCfg.available),
      activeLanguage: nativeCfg.activeLanguage || 'BRA',
      systemCfg: nativeCfg.systemCfg || { version: '', rawHeader: '', cvars: {} },
      systemOptionGraphics: nativeCfg.systemOptionGraphics || { section: 'AION', options: {} },
      aionGraOpDeck: nativeCfg.aionGraOpDeck || { version: 0, activeSlot: 0, presets: [] },
      scRenew: nativeCfg.scRenew || { shaderCacheVersion: '' }
    };

    // Derive sensible CryEngine baseline from system.cfg CVars while respecting user overrides
    const cvars = this.nativeClientConfigs.systemCfg?.cvars || {};
    const sysOpt = this.nativeClientConfigs.systemOptionGraphics?.options || {};
    const derived = this._deriveRecommendationsFromNative(cvars, sysOpt);
    if (!this._hasSavedUserOverride()) {
      this.activePreset = derived.preset;
      this.webSettings = {
        ...GRAPHICS_PRESETS[derived.preset],
        ...derived.overrides,
        backend: this.webSettings.backend || 'AUTO'
      };
    }
    this._emitChange();
    return this.getSnapshot();
  }

  _deriveRecommendationsFromNative(cvars = {}, sysOpt = {}) {
    const shaderModel = Number(cvars.r_ShaderModel || 4);
    const viewDist = Number(cvars.r_WaterReflections_MaxViewDist || 384);
    const weatherFx = String(sysOpt.WEATHER_FX ?? '1') !== '0';
    const vsync = String(sysOpt.VERTICAL_SYNC ?? '0') === '1';
    const fixedFrame = String(sysOpt.FIXED_FRAME ?? '0') === '1';

    let preset = 'HIGH';
    if (shaderModel <= 2) preset = 'LOW';
    else if (shaderModel === 3) preset = 'MEDIUM';
    else if (viewDist >= 512) preset = 'ULTRA';

    const detailDist = Number(cvars.r_DetailDistance);
    const clampedViewDist = Number.isFinite(detailDist) && detailDist > 0
      ? Math.max(240, Math.min(1050, Math.round(viewDist * 1.5)))
      : GRAPHICS_PRESETS[preset].viewDistance;
    const thirdPersonRange = Number(cvars.g_ThirdPersonRange);
    const camRotRatio = Number(cvars.g_cam_rot_ratio);
    const waterRenderDist = Number(cvars.e_water_render_distance);
    const waterTierRaw = Number(cvars.g_cfg_video_WATER);

    return {
      preset,
      overrides: {
        weatherEffects: weatherFx,
        vsync,
        fixedFrame,
        viewDistance: clampedViewDist,
        waterQuality: Number.isFinite(waterTierRaw) ? Math.max(0, Math.min(2, Math.round(waterTierRaw * 0.5))) : GRAPHICS_PRESETS[preset].waterQuality,
        thirdPersonRange: Number.isFinite(thirdPersonRange) ? Math.max(2.5, Math.min(20.0, thirdPersonRange)) : 5.95,
        camRotRatio: Number.isFinite(camRotRatio) ? Math.max(0.08, Math.min(0.60, camRotRatio)) : 0.22,
        waterRenderDistance: Number.isFinite(waterRenderDist) ? Math.max(128, Math.min(4096, waterRenderDist)) : 2048,
        lodBias: Number.isFinite(Number(cvars.sys_AdaptiveCharLOD))
          ? Math.max(0.5, Math.min(1.6, Number(cvars.sys_AdaptiveCharLOD)))
          : GRAPHICS_PRESETS[preset].lodBias
      }
    };
  }

  _hasSavedUserOverride() {
    try {
      const rawProfile = this.storage?.getItem?.(LS_PROFILE_KEY);
      if (rawProfile) return true;
      const rawUser = this.storage?.getItem?.(LS_USER_SETTINGS_KEY);
      if (rawUser) {
        const parsed = JSON.parse(rawUser);
        if (parsed && parsed.graphics) return true;
      }
    } catch {}
    return false;
  }

  async loadPersisted() {
    let loaded = null;
    if (typeof indexedDB !== 'undefined') {
      loaded = await new Promise((resolve) => {
        try {
          const req = indexedDB.open(IDB_DB_NAME, 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
              db.createObjectStore(IDB_STORE_NAME);
            }
          };
          req.onsuccess = () => {
            try {
              const db = req.result;
              const tx = db.transaction(IDB_STORE_NAME, 'readonly');
              const getReq = tx.objectStore(IDB_STORE_NAME).get(IDB_KEY);
              getReq.onsuccess = () => { db.close(); resolve(getReq.result || null); };
              getReq.onerror = () => { db.close(); resolve(null); };
            } catch {
              resolve(null);
            }
          };
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    }

    if (!loaded && this.storage) {
      try {
        const raw = this.storage.getItem(LS_PROFILE_KEY);
        if (raw) loaded = JSON.parse(raw);
      } catch {}
    }

    if (loaded && loaded.webSettings) {
      this.activePreset = loaded.activePreset || this.activePreset;
      this.webSettings = {
        ...(GRAPHICS_PRESETS[this.activePreset] || GRAPHICS_PRESETS.HIGH),
        ...loaded.webSettings
      };
    } else if (this.storage) {
      try {
        const legacy = JSON.parse(this.storage.getItem(LS_USER_SETTINGS_KEY) || '{}');
        if (legacy.graphics) {
          const key = String(legacy.graphics).toUpperCase();
          if (GRAPHICS_PRESETS[key]) {
            this.activePreset = key;
            this.webSettings = { ...GRAPHICS_PRESETS[key], backend: legacy.renderer || 'AUTO' };
          }
        }
      } catch {}
    }

    this._emitChange();
    return this.getSnapshot();
  }

  async savePersisted() {
    const payload = {
      activePreset: this.activePreset,
      webSettings: { ...this.webSettings },
      savedAt: Date.now()
    };
    try {
      this.storage?.setItem?.(LS_PROFILE_KEY, JSON.stringify(payload));
    } catch {}

    if (typeof indexedDB !== 'undefined') {
      await new Promise((resolve) => {
        try {
          const req = indexedDB.open(IDB_DB_NAME, 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
              db.createObjectStore(IDB_STORE_NAME);
            }
          };
          req.onsuccess = () => {
            try {
              const db = req.result;
              const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
              tx.objectStore(IDB_STORE_NAME).put(payload, IDB_KEY);
              tx.oncomplete = () => { db.close(); resolve(true); };
              tx.onerror = () => { db.close(); resolve(false); };
            } catch {
              resolve(false);
            }
          };
          req.onerror = () => resolve(false);
        } catch {
          resolve(false);
        }
      });
    }
    return payload;
  }

  selectPreset(presetId) {
    const raw = String(presetId || 'HIGH').trim().toUpperCase();
    // Support CryEngine aiongraopdeck.dat PRESET_1..PRESET_5 slots mapped onto web presets
    const deckMap = {
      PRESET_1: 'LOW',
      PRESET_2: 'MEDIUM',
      PRESET_3: 'HIGH',
      PRESET_4: 'ULTRA',
      PRESET_5: 'HIGH'
    };
    const key = deckMap[raw] || (GRAPHICS_PRESETS[raw] ? raw : 'HIGH');
    this.activePreset = key;
    this.webSettings = {
      ...this.webSettings,
      ...GRAPHICS_PRESETS[key]
    };
    this._emitChange();
    return this.getSnapshot();
  }

  setCustomOption(key, value) {
    const numKeys = new Set([
      'renderScale', 'viewDistance', 'anisotropy', 'particleDensity', 'waterQuality', 'lodBias',
      'brightness', 'contrast', 'saturation', 'gamma', 'colorProfile', 'colorTemp', 'sharpness'
    ]);
    const cleanVal = numKeys.has(key) ? Number(value) : value;
    this.activePreset = 'CUSTOM';
    this.webSettings = {
      ...this.webSettings,
      [key]: cleanVal,
      id: 'CUSTOM',
      label: 'Personalizado'
    };
    this._emitChange();
    return this.getSnapshot();
  }

  detectRecommendedPreset(hints = {}) {
    return detectRecommendedGraphicsPreset(hints);
  }

  applyToScene(scene, backend = null) {
    const s = this.webSettings;
    const targetBackend = backend || scene?.backend || null;
    if (scene) {
      const compatTier = (this.activePreset === 'ULTRA' || this.activePreset === 'HIGH')
        ? 'HIGH'
        : (this.activePreset === 'MEDIUM' ? 'MEDIUM' : (this.activePreset === 'LOW' ? 'LOW' : s.shaderQuality || 'HIGH'));
      if (typeof scene.setGraphicsQuality === 'function') {
        scene.setGraphicsQuality(compatTier);
      }
      let effScale = Number(s.renderScale);
      if (Number.isFinite(effScale)) {
        const isWebGl2 = String(targetBackend?.type || '').toLowerCase().includes('webgl');
        effScale = Math.max(0.5, Math.min(isWebGl2 ? 1.0 : 2.0, effScale));
        if (typeof scene.setRenderScale === 'function') scene.setRenderScale(effScale);
        else scene.renderScale = effScale;
        scene._requestedRenderScale = Math.max(0.5, Math.min(2.0, Number(s.renderScale)));
      }
      scene.graphicsProfile = {
        ...s,
        renderScale: Number.isFinite(effScale) ? effScale : s.renderScale,
        activePreset: this.activePreset
      };
      scene.shadowsEnabled = s.shadows !== false;
      scene.normalMappingEnabled = s.normalMapping !== false;
      scene.specularMappingEnabled = s.specularMapping !== false;
      scene.ambientOcclusionEnabled = s.ambientOcclusion !== false;
      scene.weatherEffectsEnabled = s.weatherEffects !== false;
      scene.fogEnabled = s.fogEnabled !== false;
      scene.waterQuality = s.waterQuality !== undefined ? s.waterQuality : 'HIGH';
      // Browser compositors pace requestAnimationFrame to display refresh (VSync); expose flag for scene frame pacing metadata.
      scene.vsyncEnabled = s.vsync !== false;
      scene.postProcessMode = String(s.postProcess || 'aces');
      scene.postProcessEnabled = s.postProcess !== false && s.postProcess !== 'minimal' && s.postProcess !== 'standard';
      if (typeof targetBackend?.setAmbientOcclusion === 'function') {
        targetBackend.setAmbientOcclusion(scene.ambientOcclusionEnabled);
      }
      const colorGrading = {
        brightness: Number.isFinite(Number(s.brightness)) ? Math.max(0.4, Math.min(2.0, Number(s.brightness))) : 1.0,
        contrast: Number.isFinite(Number(s.contrast)) ? Math.max(0.5, Math.min(1.8, Number(s.contrast))) : 1.0,
        saturation: Number.isFinite(Number(s.saturation)) ? Math.max(0.0, Math.min(2.0, Number(s.saturation))) : 1.0,
        gamma: Number.isFinite(Number(s.gamma)) ? Math.max(1.2, Math.min(3.2, Number(s.gamma))) : 2.2,
        colorProfile: Number.isFinite(Number(s.colorProfile)) ? Math.max(0, Math.min(8, Math.round(Number(s.colorProfile)))) : 0,
        colorTemp: Number.isFinite(Number(s.colorTemp)) ? Math.max(-0.5, Math.min(0.5, Number(s.colorTemp))) : 0.0,
        sharpness: Number.isFinite(Number(s.sharpness)) ? Math.max(0.0, Math.min(1.0, Number(s.sharpness))) : 0.0
      };
      scene.colorGrading = colorGrading;
      if (scene.lighting) {
        scene.lighting.gamma = colorGrading.gamma;
        scene.lighting.colorGrading = colorGrading;
      }
      if (targetBackend && typeof targetBackend.setColorGrading === 'function') {
        targetBackend.setColorGrading(colorGrading);
      }
      if (Number.isFinite(Number(s.anisotropy)) && targetBackend) {
        const clampedAniso = Math.max(1, Math.min(16, Number(s.anisotropy)));
        if (typeof targetBackend.setMaxAnisotropy === 'function') targetBackend.setMaxAnisotropy(clampedAniso);
        else targetBackend.maxAnisotropy = clampedAniso;
      }
      if (Number.isFinite(Number(s.lodBias))) {
        const bias = Math.max(0.25, Math.min(2.5, Number(s.lodBias)));
        scene.lodBias = bias;
        if (scene.worldStreamer) scene.worldStreamer.lodBias = bias;
        if (scene.charLodManager) scene.charLodManager.lodBias = bias;
      }
      if (Number.isFinite(Number(s.vramBudgetMb)) && typeof scene.worldStreamer?.setVramBudgetBytes === 'function') {
        scene.worldStreamer.setVramBudgetBytes(Number(s.vramBudgetMb) * 1024 * 1024);
      }
      if (Number.isFinite(Number(s.particleDensity)) && scene.vfxSystem) {
        scene.vfxSystem.particleDensity = Math.max(0.1, Math.min(2.0, Number(s.particleDensity)));
      }
      if (Number.isFinite(Number(s.viewDistance))) {
        const vd = Math.max(180, Math.min(1600, Number(s.viewDistance)));
        if (scene.visibilityCuller) scene.visibilityCuller.maxDrawDistance = vd;
        if (scene.charLodManager && typeof scene.charLodManager.setLODDistances === 'function') {
          const factor = Math.max(0.55, Math.min(1.4, vd / 720));
          scene.charLodManager.setLODDistances(15 * factor, 35 * factor, 70 * factor);
        }
      }
      if (scene.lighting) {
        if (s.fogEnabled === false) {
          if (scene.lighting.fogDensity > 0) scene._savedFogDensity = scene.lighting.fogDensity;
          scene.lighting.fogDensity = 0.0;
        } else if (scene.lighting.fogDensity === 0 && Number.isFinite(scene._savedFogDensity) && scene._savedFogDensity > 0) {
          scene.lighting.fogDensity = scene._savedFogDensity;
        }
      }
      const cvars = this.nativeClientConfigs?.systemCfg?.cvars || {};
      const thirdPersonRange = Number(s.thirdPersonRange ?? cvars.g_ThirdPersonRange);
      scene.nativeThirdPersonRange = Number.isFinite(thirdPersonRange) ? Math.max(2.5, Math.min(20.0, thirdPersonRange)) : 5.95;
      const camRot = Number(s.camRotRatio ?? cvars.g_cam_rot_ratio);
      scene.camRotRatio = Number.isFinite(camRot) ? Math.max(0.08, Math.min(0.60, camRot)) : 0.22;
      const waterDist = Number(s.waterRenderDistance ?? cvars.e_water_render_distance);
      scene.waterRenderDistance = Number.isFinite(waterDist) ? Math.max(128, Math.min(4096, waterDist)) : 2048;
    }
    if (backend && backend.shaderVariantManager) {
      backend.shaderVariantManager.setQualityTier(s.shaderQuality || 'HIGH', this.nativeClientConfigs?.scRenew?.shaderCacheVersion || '');
    }
    return this.getSnapshot();
  }

  getSnapshot() {
    return {
      activePreset: this.activePreset,
      webSettings: { ...this.webSettings },
      nativeDeckSlots: this.nativeClientConfigs.aionGraOpDeck?.presets?.length || 0,
      nativeDeckActiveSlot: this.nativeClientConfigs.aionGraOpDeck?.activeSlot ?? 0,
      shaderCacheVersion: this.nativeClientConfigs.scRenew?.shaderCacheVersion || '',
      cvarCount: Object.keys(this.nativeClientConfigs.systemCfg?.cvars || {}).length,
      systemOptionCount: Object.keys(this.nativeClientConfigs.systemOptionGraphics?.options || {}).length
    };
  }
}

export function detectRecommendedGraphicsPreset(hints = {}) {
  const nav = typeof navigator !== 'undefined' ? navigator : {};
  const backend = String(hints.backendType || '').toLowerCase();
  const maxTex = Number(hints.maxTextureSize) || 4096;
  const memGb = Number(hints.deviceMemory ?? nav.deviceMemory) || 4;
  const cores = Number(hints.hardwareConcurrency ?? nav.hardwareConcurrency) || 4;
  const mobile = Boolean(hints.isMobile);
  let score = 0;
  if (backend.includes('webgpu')) score += 3;
  else if (backend.includes('webgl')) score += 1;
  if (maxTex >= 16384) score += 2;
  else if (maxTex >= 8192) score += 1;
  if (memGb >= 8) score += 2;
  else if (memGb >= 4) score += 1;
  if (cores >= 8) score += 2;
  else if (cores >= 4) score += 1;
  if (mobile) score -= 3;
  if (score >= 8) return 'ULTRA';
  if (score >= 5) return 'HIGH';
  if (score >= 3) return 'MEDIUM';
  return 'LOW';
}

export default GraphicsProfileManager;
