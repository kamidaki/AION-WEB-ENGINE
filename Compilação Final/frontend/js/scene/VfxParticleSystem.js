// frontend/js/scene/VfxParticleSystem.js
// AION WEB ENGINE — CryEngine ParticleEffect (.prt) & DeferredLight Runtime Renderer
// Converts parsed mission_mission0.xml ParticleEffect and DeferredLight entities into
// authentic CryEngine .prt textured GPU billboard particles and dynamic shader point lights.

import { parseCryPrtLibrary, resolvePrtEffectEmitters } from './CryPrtParser.js';
import { loadParticleObjMeshAsync } from './EnvironmentWeatherController.js';

const BUCKET_PALETTES = {
  gold: { texPath: 'effects/env/aura_light4_w.dds', ambient: [1.0, 0.84, 0.48], emissive: 1.45, additive: true, opacity: 0.52, driftSpeed: 0.42 },
  magic: { texPath: 'effects/env/aura_blue.dds', ambient: [0.46, 0.82, 1.0], emissive: 1.55, additive: true, opacity: 0.48, driftSpeed: 0.55 },
  smoke: { texPath: 'effects/env/ab1_smoke.dds', ambient: [0.76, 0.82, 0.90], emissive: 0.25, additive: false, opacity: 0.20, driftSpeed: 0.28 }
};

export function classifyEffectBucket(effectName = '') {
  const s = String(effectName || '').toLowerCase();
  if (/smoke|dust|fog|mist|ash|cloud|steam/.test(s)) return 'smoke';
  if (/blue|mana|spirit|magic|ether|portal|soul|star|crystal|select|aether|water|ice|frost|wind|abyss|drana|tiamat|dread|cold|wave|rain|snow|beam/.test(s)) return 'magic';
  return 'gold';
}

export class VfxParticleSystem {
  constructor({ wasmClient = null, backend = null, maxParticles = 1024 } = {}) {
    this.wasmClient = wasmClient;
    this.backend = backend;
    this.maxParticles = maxParticles;
    this.allEmitters = []; this.emitters = []; this.deferredLights = []; this.particles = [];
    this.particleDensity = 1.0; this.spatialRadius = 180.0; this._lastFocusPos = null;
    this._weatherKind = 'none'; this._weatherIntensity = 0; this._weatherFocus = [0, 0, 0];
    this.unitQuadMesh = null; this.textures = {};
    this._customTextures = new Map(); this._objMeshCache = new Map();
    this._prtLibraries = new Map(); this._prtResolvedEffects = new Map();
    this._prtLoadGen = 0;
    this._bucketScratch = {
      gold: new Float32Array(maxParticles * 16),
      magic: new Float32Array(maxParticles * 16),
      smoke: new Float32Array(maxParticles * 16)
    };
    this._dynamicScratch = new Map(); // styleKey -> { arr, count, spec }
    this._bucketCounts = { gold: 0, magic: 0, smoke: 0 };
    this._texturesPromise = null;
    this._activePointLightsCount = 0;
  }

  setSceneEffects({ emitters = [], deferredLights = [], particleDensity = 1.0, focusPos = null } = {}) {
    this.allEmitters = Array.isArray(emitters) ? emitters : [];
    this.deferredLights = Array.isArray(deferredLights) ? deferredLights : [];
    this.particleDensity = Math.max(0.15, Math.min(1.5, Number(particleDensity) || 1.0));
    this._lastFocusPos = null;
    if (Array.isArray(focusPos) && focusPos.length >= 3 && this.allEmitters.length > 96) {
      this.updateSpatialFocus(focusPos, { force: true });
    } else {
      this.emitters = this.allEmitters.slice();
      this._rebuildParticles();
      if (this.wasmClient && this.emitters.length > 0) {
        this._hydratePrtLibrariesAsync(++this._prtLoadGen).catch(() => {});
      }
    }
  }

  updateSpatialFocus(focusPos = null, { force = false } = {}) {
    if (!Array.isArray(focusPos) || focusPos.length < 3 || this.allEmitters.length === 0) return;
    const fx = Number(focusPos[0]) || 0, fy = Number(focusPos[1]) || 0, fz = Number(focusPos[2]) || 0;
    this._weatherFocus = [fx, fy, fz];
    if (!force && this._lastFocusPos) {
      const moved = Math.hypot(fx - this._lastFocusPos[0], fy - this._lastFocusPos[1], fz - this._lastFocusPos[2]);
      if (moved < 24.0) return;
    }
    this._lastFocusPos = [fx, fy, fz];
    const r2 = this.spatialRadius * this.spatialRadius;
    const nearby = [];
    for (let i = 0; i < this.allEmitters.length; i++) {
      const em = this.allEmitters[i];
      const p = em?.pos;
      if (!Array.isArray(p) || p.length < 3) continue;
      const d2 = (p[0] - fx) * (p[0] - fx) + (p[1] - fy) * (p[1] - fy) + (p[2] - fz) * (p[2] - fz);
      if (d2 <= r2) nearby.push(em);
    }
    if (nearby.length === 0 && this.allEmitters.length <= 64) return;
    this.emitters = nearby;
    const oneShots = this.particles.filter((p) => p.oneShot || p.isWeather);
    this._rebuildParticles();
    const keepAmbient = Math.max(0, this.maxParticles - oneShots.length);
    if (this.particles.length > keepAmbient) this.particles.length = keepAmbient;
    for (let i = 0; i < oneShots.length && this.particles.length < this.maxParticles; i++) this.particles.push(oneShots[i]);
    if (this.wasmClient && this.emitters.length > 0) {
      this._hydratePrtLibrariesAsync(++this._prtLoadGen).catch(() => {});
    }
  }

  setWeather(precipKind = 'none', intensity = 0, focusPos = null) {
    const kind = (precipKind === 'rain' || precipKind === 'snow') ? precipKind : 'none';
    const amt = kind === 'none' ? 0 : Math.max(0, Math.min(1, Number(intensity) || 0));
    if (Array.isArray(focusPos) && focusPos.length >= 3) this._weatherFocus = [focusPos[0], focusPos[1], focusPos[2]];
    const desired = kind === 'none' ? 0 : Math.round((kind === 'rain' ? 140 : 96) * amt * Math.max(0.25, this.particleDensity));
    if (this._weatherKind === kind && Math.abs(this._weatherIntensity - amt) < 0.05) return;
    this._weatherKind = kind;
    this._weatherIntensity = amt;
    this.particles = this.particles.filter((p) => !p.isWeather);
    if (desired <= 0) return;
    const [fx, fy, fz] = this._weatherFocus;
    const isRain = kind === 'rain';
    const spec = {
      texPath: isRain ? 'effects/env/aura_blue.dds' : 'effects/env/ab1_smoke.dds',
      ambient: isRain ? [0.74, 0.86, 1.0] : [0.95, 0.97, 1.0],
      emissive: isRain ? 0.55 : 0.45,
      additive: isRain,
      opacity: isRain ? 0.34 : 0.62
    };
    const styleKey = `weather_${kind}`;
    for (let i = 0; i < desired && this.particles.length < this.maxParticles; i++) {
      const ox = (Math.random() - 0.5) * 38;
      const oy = Math.random() * 20;
      const oz = (Math.random() - 0.5) * 38;
      this.particles.push({
        bucket: isRain ? 'magic' : 'smoke',
        isWeather: true,
        isVerticalBeam: isRain,
        motion: kind,
        originX: ox, originY: oy, originZ: oz,
        x: fx + ox, y: fy + oy, z: fz + oz,
        radius: isRain ? 0.2 : 1.1,
        angle: Math.random() * 6.28,
        twinklePhase: 0,
        twinkleFreq: 0,
        life: Math.random(),
        lifeRate: isRain ? 1.45 : 0.24,
        size: isRain ? 0.055 : (0.12 + Math.random() * 0.12),
        heightY: isRain ? 0.95 : 0,
        driftSpeed: isRain ? -19.5 : (-2.1 - Math.random() * 1.1),
        styleKey, styleSpec: spec
      });
    }
  }

  async _hydratePrtLibrariesAsync(gen) {
    if (!this.wasmClient || typeof this.wasmClient.readEntryBytesAsync !== 'function') return;
    const libNames = new Set();
    for (const em of this.emitters) {
      const raw = String(em?.effectName || '').trim();
      const dot = raw.indexOf('.');
      if (dot > 1) libNames.add(raw.slice(0, dot).toLowerCase());
    }
    if (libNames.size === 0) return;

    const prtPaths = [...libNames].map((lib) => `effects/prt/${lib}.prt`);
    if (typeof this.wasmClient.locateAndMountMissingPaks === 'function') {
      try {
        await this.wasmClient.locateAndMountMissingPaks(prtPaths);
      } catch {}
    }

    const neededTextures = new Set();
    for (const lib of libNames) {
      if (!this._prtLibraries.has(lib)) {
        try {
          const bytes = await this.wasmClient.readEntryBytesAsync(`effects/prt/${lib}.prt`);
          const parsed = bytes ? parseCryPrtLibrary(bytes) : null;
          this._prtLibraries.set(lib, parsed);
        } catch {
          this._prtLibraries.set(lib, null);
        }
      }
    }

    let resolvedAny = false;
    for (const em of this.emitters) {
      const raw = String(em?.effectName || '').trim();
      const lower = raw.toLowerCase();
      const dot = lower.indexOf('.');
      if (dot <= 1) continue;
      const lib = this._prtLibraries.get(lower.slice(0, dot));
      if (!lib) continue;
      const specs = resolvePrtEffectEmitters(lib, raw);
      if (specs.length > 0) {
        this._prtResolvedEffects.set(lower, specs);
        resolvedAny = true;
        for (const sp of specs) {
          if (sp.texPath) neededTextures.add(sp.texPath);
        }
      }
    }

    if (neededTextures.size > 0 && typeof this.wasmClient.locateAndMountMissingPaks === 'function') {
      try {
        await this.wasmClient.locateAndMountMissingPaks([...neededTextures]);
      } catch {}
    }

    if (this.backend && !this.backend.disposed && typeof this.wasmClient.loadDdsFromPakAsync === 'function') {
      for (const texPath of neededTextures) {
        if (this._customTextures.has(texPath)) continue;
        try {
          const decoded = await this.wasmClient.loadDdsFromPakAsync(texPath);
          if (decoded && decoded.width > 0 && decoded.height > 0 && (decoded.rgbaData || decoded.bcData)) {
            const gpuTex = this.backend.createRawTexture({
              width: decoded.width,
              height: decoded.height,
              bcFormat: decoded.bcFormat || 0,
              bcBytesPerRow: decoded.bcBytesPerRow || 0,
              bcData: decoded.bcData || null,
              rgbaData: decoded.rgbaData || null,
              clamp: true
            });
            if (gpuTex) this._customTextures.set(texPath, gpuTex);
          }
        } catch {}
      }
    }

    if (resolvedAny && gen === this._prtLoadGen) {
      this._rebuildParticles();
    }
  }

  _rebuildParticles() {
    this.particles.length = 0;
    if (this.emitters.length === 0) return;

    let seed = 1337;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const targetDefault = Math.max(
      this.emitters.length,
      Math.min(this.maxParticles, Math.round(this.emitters.length * 4 * this.particleDensity))
    );
    const defaultPerEmitter = Math.max(1, Math.min(6, Math.floor(targetDefault / Math.max(1, this.emitters.length))));

    for (let i = 0; i < this.emitters.length && this.particles.length < this.maxParticles; i++) {
      const em = this.emitters[i];
      if (!Array.isArray(em?.pos) || em.pos.length < 3) continue;
      const effectName = String(em.effectName || em.name || '');
      const lowerEffect = effectName.toLowerCase();
      const prtSpecs = this._prtResolvedEffects.get(lowerEffect) || null;
      const baseScale = Math.max(0.25, Math.min(4.0, Number(em.scale) || 1.0));

      const libKey = lowerEffect.includes('.') ? lowerEffect.slice(0, lowerEffect.indexOf('.')) : '';
      const libWasLoaded = Boolean(libKey && this._prtLibraries.get(libKey));
      if (libWasLoaded && (!prtSpecs || prtSpecs.length === 0)) {
        // Effect was explicitly absent or empty in its real .prt library (e.g. env_login.V5.select)
        continue;
      }

      if (prtSpecs && prtSpecs.length > 0) {
        const isCandleGroup = /candle/i.test(lowerEffect);
        const isRaceKindFx = /sys_uifx\.kind\./i.test(lowerEffect);
        const isStageBeamFx = /sys_loginstage_v4\.v4\./i.test(lowerEffect);
        const isBindpointFx = /sys_bindpoint\.bindpoint\.|bindpoint_point/i.test(`${lowerEffect} ${em.name || ''}`);
        const isClassMagicFx = /env_login\.magic\.magic/i.test(lowerEffect);
        for (const sp of prtSpecs) {
          // Skip ground-projected rings / opaque radial spheres on class pedestal magic emitters (render clean sparks only)
          if (isClassMagicFx && /(?:^|\/)(?:thr|attck2|login_circle_01)\.dds$/i.test(sp.texPath)) continue;
          const isBindCoreBeam = isBindpointFx && /(?:type02upbeamw|heal_lights12)\.dds$|\.(?:cast0|point_l1)$/i.test(`${sp.name} ${sp.texPath}`);
          const isBindThinRay = isBindpointFx && !isBindCoreBeam && /(?:rays2\.dds$|\.beam\d*$)/i.test(`${sp.name} ${sp.texPath}`);
          const isBindMote = isBindpointFx && !isBindCoreBeam && !isBindThinRay;
          const isVerticalBeam = (isStageBeamFx && (/login_light\d\.dds$/i.test(sp.texPath) || /mon_longcircle\.dds$/i.test(sp.texPath))) || isBindCoreBeam || isBindThinRay;
          const isMainPillarBeam = (isStageBeamFx && /login_light\d\.dds$/i.test(sp.texPath)) || isBindCoreBeam;
          const isCandleGlow = isCandleGroup && /glowball|circle_big/i.test(`${sp.name} ${sp.texPath}`);
          const isCandle = isCandleGroup && !isCandleGlow || (/candle/i.test(sp.name) || /candle/i.test(sp.texPath));
          const isTinyMote = isBindMote || /item_star_blue|stage\.particle/i.test(`${lowerEffect} ${sp.name} ${sp.texPath}`) || ((isClassMagicFx || isStageBeamFx) && !isVerticalBeam && /rays2|rain_splash|heal_lights|fi_light|fx_star/i.test(sp.texPath));
          const isStar = !isCandleGroup && !isTinyMote && !isRaceKindFx && !isClassMagicFx && !isStageBeamFx && (/star|firefly|fx_star/i.test(sp.name) || /fx_star/i.test(sp.texPath));
          const isLight = !isCandleGroup && !isCandleGlow && !isRaceKindFx && !isTinyMote && !isVerticalBeam && (/light|sun|shaft|highlight|beam|rays/i.test(sp.name) || /loot_highlight|heal_lights|fi_light|rays/i.test(sp.texPath));
          const isSmoke = !isRaceKindFx && (/smoke|mist|fog|dust/i.test(sp.name) || /smoke/i.test(sp.texPath));

          const count = isBindCoreBeam
            ? (/type02upbeamw/i.test(sp.texPath) ? 2 : 1)
            : isBindThinRay
              ? Math.max(3, Math.round(6 * this.particleDensity))
              : isBindMote
                ? Math.max(4, Math.round(9 * this.particleDensity))
                : isMainPillarBeam
                  ? 1
                  : isVerticalBeam
                    ? 2
                    : isStar
                      ? Math.round(30 * this.particleDensity)
                      : isRaceKindFx
                        ? Math.round(3 * this.particleDensity)
                        : isTinyMote
                          ? Math.round(((isClassMagicFx || isStageBeamFx) ? 4 : 14) * this.particleDensity)
                          : isCandle
                            ? Math.round(2 * this.particleDensity)
                            : isCandleGlow
                              ? 1
                              : isLight
                                ? Math.round(3 * this.particleDensity)
                                : isSmoke
                                  ? Math.round(3 * this.particleDensity)
                                  : Math.round(6 * this.particleDensity);

          const spread = isMainPillarBeam
            ? 0.0
            : isBindThinRay
              ? 0.85 * baseScale
              : isBindMote
                ? 1.15 * baseScale
                : isVerticalBeam
                  ? 0.35 * baseScale
                  : isCandle || isCandleGlow
                    ? (isCandle ? 0.025 : 0.0) * baseScale
                    : isRaceKindFx
                      ? 0.14 * baseScale
                      : (isClassMagicFx || isStageBeamFx)
                        ? 0.65 * baseScale
                        : isTinyMote
                          ? Math.max(0.65, sp.spreadRadius) * baseScale
                          : sp.spreadRadius > 0
                            ? sp.spreadRadius * baseScale * (isLight ? 0.42 : 1.0)
                            : 1.6 * baseScale;
          const isDarkFx = /dark|df\d/i.test(`${lowerEffect} ${em.layer || ''}`);
          const toneTag = isCandle || isCandleGlow
            ? 'candle'
            : isVerticalBeam
              ? `${isBindCoreBeam ? 'bcore' : (isBindThinRay ? 'bray' : (isMainPillarBeam ? 'beam' : 'ray'))}_${isDarkFx ? 'd' : 'l'}`
              : (isClassMagicFx || isStageBeamFx)
                ? `cls_${isDarkFx ? 'd' : 'l'}`
                : sp.color.map((v) => v.toFixed(2)).join(',');
          const styleKey = `prt:${sp.texPath}|${toneTag}|${isSmoke ? 'a' : 'add'}|${isCandleGlow ? 'g' : (isRaceKindFx ? 'r' : 'n')}`;
          const styleSpec = {
            texPath: sp.texPath,
            ambient: isCandleGlow
              ? [1.0, 0.72, 0.30]
              : isCandle
                ? [1.0, 0.80, 0.40]
                : isBindpointFx
                  ? (isDarkFx ? [0.54, 0.68, 1.0] : [0.60, 0.90, 1.0])
                  : isRaceKindFx
                  ? (isDarkFx ? [1.0, 0.24, 0.10] : [0.88, 0.72, 1.0])
                  : isMainPillarBeam
                    ? (isDarkFx ? [1.0, 0.30, 0.24] : [0.65, 0.92, 1.0])
                    : isVerticalBeam
                      ? (isDarkFx ? [0.95, 0.32, 0.24] : [0.46, 0.86, 1.0])
                      : (isClassMagicFx || isStageBeamFx)
                        ? (isDarkFx ? [0.96, 0.42, 0.32] : [0.48, 0.78, 1.0])
                        : isTinyMote
                          ? [0.46, 0.74, 1.0]
                          : sp.color,
            emissive: isBindCoreBeam ? 1.65 : (isBindThinRay ? 1.45 : (isMainPillarBeam ? 1.85 : (isVerticalBeam ? 1.35 : (isStar ? 3.0 : (isRaceKindFx ? 2.4 : (isCandle ? 2.2 : (isCandleGlow ? 1.25 : (isTinyMote ? 1.75 : (isLight ? 1.15 : (isSmoke ? 0.12 : 1.4)))))))))),
            additive: !isSmoke,
            opacity: isBindCoreBeam
              ? (/type02upbeamw/i.test(sp.texPath) ? 0.34 : 0.28)
              : isBindThinRay
                ? 0.24
                : isBindMote
                  ? 0.56
                  : isMainPillarBeam
                    ? 0.62
                    : isVerticalBeam
                      ? 0.16
                      : isStar
                        ? 0.96
                        : isRaceKindFx
                          ? (/dark/i.test(lowerEffect) ? 0.68 : 0.48)
                          : isCandleGlow
                            ? 0.22
                            : isCandle
                              ? 0.85
                              : (isClassMagicFx || isStageBeamFx)
                                ? 0.36
                                : isTinyMote
                                  ? 0.52
                                  : isLight
                                    ? Math.min(0.14, sp.alpha * 0.30)
                                    : isSmoke
                                      ? 0.07
                                      : Math.min(0.85, sp.alpha),
            driftSpeed: isBindThinRay ? 0.34 : (isBindMote ? 0.44 : (isVerticalBeam ? 0.0 : (isStar ? 2.6 : (isRaceKindFx ? 0.08 : (isCandle ? 0.04 : (isCandleGlow ? 0.01 : (isTinyMote ? 0.32 : (isLight ? 0.45 : 0.75))))))))
          };

          for (let p = 0; p < count && this.particles.length < this.maxParticles; p++) {
            const angle = rand() * Math.PI * 2;
            const rNorm = Math.sqrt(rand());
            const rx = isBindpointFx ? Math.cos(angle) * rNorm * spread : (rand() * 2 - 1) * spread;
            const bindCoreH = (/type02upbeamw/i.test(sp.texPath) ? 4.2 : 2.8) * baseScale;
            const bindThinH = (1.6 + rand() * 1.4) * baseScale;
            const ry = isBindCoreBeam
              ? bindCoreH * 0.44
              : isBindThinRay
                ? (0.25 + rand() * 1.35) * baseScale + bindThinH * 0.35
                : isMainPillarBeam
                  ? 12.0 * baseScale
                  : isBindMote
                    ? (0.15 + rand() * 2.6) * baseScale
                    : isVerticalBeam
                      ? (3.5 + rand() * 3.0) * baseScale
                      : isStar
                        ? (rand() * 1.4 - 0.35) * spread * 1.15
                        : isRaceKindFx
                          ? (rand() * 2 - 1) * 0.10 * baseScale
                          : isTinyMote
                            ? (0.2 + rand() * 2.1) * baseScale
                            : isCandle
                              ? 0.02 + rand() * 0.05
                              : isCandleGlow
                                ? 0.04
                                : (rand() * 2 - 1) * spread * 0.35;
            const rz = isBindpointFx ? Math.sin(angle) * rNorm * spread : (rand() * 2 - 1) * spread;
            const rawSize = sp.sizeMin + rand() * Math.max(0.01, sp.sizeMax - sp.sizeMin);
            const size = isBindCoreBeam
              ? (/type02upbeamw/i.test(sp.texPath) ? 1.15 : 1.35) * baseScale
              : isBindThinRay
                ? (0.10 + rand() * 0.09) * baseScale
                : isMainPillarBeam
                  ? Math.max(1.85, sp.sizeMin * 1.65) * baseScale
                  : isBindMote
                    ? (0.08 + rand() * 0.14) * baseScale
                    : isVerticalBeam
                      ? Math.max(0.35, sp.sizeMin) * baseScale
                      : isStar
                        ? (1.15 + rand() * 1.25) * baseScale
                        : isRaceKindFx
                          ? Math.min(0.62, Math.max(0.22, rawSize * 0.45)) * baseScale
                          : isTinyMote
                            ? (0.04 + rand() * 0.07) * baseScale
                            : isCandle
                              ? (0.14 + rand() * 0.09) * baseScale
                              : isCandleGlow
                                ? 0.44 * baseScale
                                : isLight
                                  ? Math.min(6.5, Math.max(1.2, rawSize * 0.24)) * baseScale
                                  : Math.min(5.5, Math.max(0.28, rawSize * 0.28)) * baseScale;
            const heightY = isBindCoreBeam
              ? bindCoreH
              : isBindThinRay
                ? bindThinH
                : isMainPillarBeam
                  ? Math.min(28.0, Math.max(18.0, sp.sizeMax)) * baseScale
                  : isVerticalBeam
                    ? Math.min(10.0, Math.max(5.0, sp.sizeMax)) * baseScale
                    : 0;

            const lifeDur = Math.max(1.2, sp.lifeMin + rand() * Math.max(0.5, sp.lifeMax - sp.lifeMin));
            this.particles.push({
              originX: em.pos[0] + rx * (isStar ? 0.6 : 1.0),
              originY: em.pos[1] + ry,
              originZ: em.pos[2] + rz,
              x: em.pos[0] + rx,
              y: em.pos[1] + ry,
              z: em.pos[2] + rz,
              angle,
              radius: isVerticalBeam ? 0.0 : (isStar ? (1.8 + rNorm * 4.5) : (isRaceKindFx ? 0.04 : (isCandle ? 0.01 : (isCandleGlow ? 0.0 : (isTinyMote ? 0.12 + rand() * 0.25 : Math.min(4.0, spread * 0.22)))))),
              life: rand(),
              lifeRate: isVerticalBeam ? 0.22 : (isStar ? (0.14 + rand() * 0.22) : (1.0 / lifeDur)),
              twinkleFreq: isStar ? (2.2 + rand() * 3.8) : (isTinyMote ? (1.5 + rand() * 2.0) : (isCandle ? 3.5 : 0)),
              twinklePhase: rand() * Math.PI * 2,
              size,
              heightY,
              isVerticalBeam,
              bucket: classifyEffectBucket(effectName),
              styleKey,
              styleSpec,
              driftSpeed: styleSpec.driftSpeed,
              isStar,
              isLight
            });
          }
        }
        continue;
      }

      const bucket = classifyEffectBucket(effectName);
      for (let p = 0; p < defaultPerEmitter && this.particles.length < this.maxParticles; p++) {
        const angle = rand() * Math.PI * 2;
        const radius = (0.15 + rand() * 0.85) * baseScale;
        this.particles.push({
          originX: em.pos[0],
          originY: em.pos[1],
          originZ: em.pos[2],
          x: em.pos[0] + Math.cos(angle) * radius,
          y: em.pos[1] + rand() * baseScale * 1.4,
          z: em.pos[2] + Math.sin(angle) * radius,
          angle,
          radius,
          life: rand(),
          lifeRate: 0.18 + rand() * 0.25,
          twinkleFreq: 0,
          twinklePhase: 0,
          size: (bucket === 'smoke' ? 1.45 : 0.65) * baseScale * (0.65 + rand() * 0.7),
          bucket,
          styleKey: null,
          styleSpec: null,
          driftSpeed: (BUCKET_PALETTES[bucket] || BUCKET_PALETTES.gold).driftSpeed,
          isStar: false,
          isLight: false
        });
      }
    }
  }

  _ensureUnitQuadMesh() {
    if (this.unitQuadMesh || !this.backend || typeof this.backend.createBuffer !== 'function') return this.unitQuadMesh;
    const verts = new Float32Array([
      -0.5, -0.5, 0,  0, 0, 1,  0, 1,
       0.5, -0.5, 0,  0, 0, 1,  1, 1,
       0.5,  0.5, 0,  0, 0, 1,  1, 0,
      -0.5,  0.5, 0,  0, 0, 1,  0, 0
    ]);
    const idx = new Uint16Array([0, 1, 2, 0, 2, 3]);
    this.unitQuadMesh = {
      vertexCount: 4,
      indexCount: 6,
      indexType: 16,
      gpuVertexBuffer: this.backend.createBuffer('vertex', verts, 'static'),
      gpuIndexBuffer: this.backend.createBuffer('index', idx, 'static')
    };
    return this.unitQuadMesh;
  }

  _createSoftRadialTexture(rgbTint) {
    if (!this.backend || typeof this.backend.createRawTexture !== 'function') return null;
    const size = 64;
    const rgba = new Uint8Array(size * size * 4);
    const half = (size - 1) * 0.5;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (x - half) / half;
        const dy = (y - half) / half;
        const d = Math.min(1, Math.hypot(dx, dy));
        const falloff = Math.pow(1 - d, 2.4);
        const off = (y * size + x) * 4;
        rgba[off] = Math.round(rgbTint[0] * 255);
        rgba[off + 1] = Math.round(rgbTint[1] * 255);
        rgba[off + 2] = Math.round(rgbTint[2] * 255);
        rgba[off + 3] = Math.round(falloff * 255);
      }
    }
    return this.backend.createRawTexture({ width: size, height: size, rgbaData: rgba, clamp: true });
  }

  async ensureTexturesLoadedAsync() {
    if (!this.backend) return;
    if (this._texturesPromise) return this._texturesPromise;
    this._texturesPromise = (async () => {
      const texCandidates = Object.values(BUCKET_PALETTES).map((b) => b.texPath);
      if (this.wasmClient && typeof this.wasmClient.locateAndMountMissingPaks === 'function') {
        try {
          await this.wasmClient.locateAndMountMissingPaks(texCandidates);
        } catch {}
      }

      for (const [bucket, spec] of Object.entries(BUCKET_PALETTES)) {
        let gpuTex = null;
        if (this.wasmClient && typeof this.wasmClient.loadDdsFromPakAsync === 'function') {
          try {
            const decoded = await this.wasmClient.loadDdsFromPakAsync(spec.texPath);
            if (decoded && decoded.width > 0 && decoded.height > 0 && decoded.rgbaData) {
              gpuTex = this.backend.createRawTexture({
                width: decoded.width,
                height: decoded.height,
                bcFormat: decoded.bcFormat || 0,
                bcBytesPerRow: decoded.bcBytesPerRow || 0,
                bcData: decoded.bcData || null,
                rgbaData: decoded.rgbaData,
                clamp: true
              });
            }
          } catch {}
        }
        if (!gpuTex) {
          gpuTex = this._createSoftRadialTexture(spec.ambient);
        }
        this.textures[bucket] = gpuTex;
      }
    })();
    return this._texturesPromise;
  }

  spawnSkillBurst(pos = [0, 0, 0], { bucket = 'gold', count = 18, durationSec = 1.25, radius = 0.85, size = 0.95 } = {}) {
    if (!Array.isArray(pos) || pos.length < 3) return 0;
    const ox = Number(pos[0]) || 0;
    const oy = (Number(pos[1]) || 0) + 0.95;
    const oz = Number(pos[2]) || 0;
    const pal = BUCKET_PALETTES[bucket] || BUCKET_PALETTES.gold;
    const n = Math.max(4, Math.min(36, Number(count) || 18));
    const rate = 1.0 / Math.max(0.25, Number(durationSec) || 1.25);
    const maxCap = Math.max(this.maxParticles, 360);
    for (let i = 0; i < n; i++) {
      if (this.particles.length >= maxCap) {
        const dropIdx = this.particles.findIndex((p) => p.oneShot);
        if (dropIdx >= 0) this.particles.splice(dropIdx, 1);
        else break;
      }
      const ang = (i / n) * Math.PI * 2 + Math.random() * 0.45;
      const r = radius * (0.25 + Math.random() * 0.85);
      this.particles.push({
        bucket: BUCKET_PALETTES[bucket] ? bucket : 'gold',
        oneShot: true,
        originX: ox,
        originY: oy + (Math.random() - 0.35) * 0.6,
        originZ: oz,
        x: ox + Math.cos(ang) * r,
        y: oy,
        z: oz + Math.sin(ang) * r,
        radius: r,
        angle: ang,
        life: Math.random() * 0.18,
        lifeRate: rate * (0.85 + Math.random() * 0.35),
        size: size * (0.65 + Math.random() * 0.7),
        driftSpeed: pal.driftSpeed * (1.2 + Math.random() * 0.9),
        isStar: i % 3 === 0,
        isLight: i % 4 === 0,
        twinklePhase: Math.random() * 6.28,
        twinkleFreq: 5.0
      });
    }
    return n;
  }

  /**
   * Triggers a synchronized Character Selection class presentation effect:
   * hydrates the real native CryEngine .prt library (nselect_lobby / sys_lobby / striker_lobby / lumies_lobby),
   * spawns an immediate colored class aura burst around the character dais, and pulses a dynamic rim light.
   */
  triggerClassPresentationVfx(pos = [0, 0, 0], {
    prtEffectName = '',
    bucket = 'magic',
    color = [0.55, 0.85, 1.0],
    durationSec = 2.6,
    radius = 1.15
  } = {}) {
    if (!Array.isArray(pos) || pos.length < 3) return 0;
    // Remove previous character presentation bursts & temporary class rim lights
    this.particles = this.particles.filter((p) => !p.isClassPresentation);
    this.deferredLights = this.deferredLights.filter((l) => !l.isClassPresentation);
    this.emitters = this.emitters.filter((e) => !e.isClassPresentation);

    const ox = Number(pos[0]) || 0;
    const oy = Number(pos[1]) || 0;
    const oz = Number(pos[2]) || 0;
    const rgb = Array.isArray(color) && color.length >= 3 ? color : [0.55, 0.85, 1.0];

    // Add dynamic class accent rim light flanking the character dais
    this.deferredLights.push({
      name: 'CharSelect_Class_Presentation_Light',
      layer: 'Select_FX',
      pos: [ox, oy + 1.35, oz + 0.65],
      color: rgb,
      intensity: 1.65,
      radius: 7.5,
      isClassPresentation: true
    });

    // Hydrate real native .prt class effect asynchronously if specified
    if (prtEffectName && this.wasmClient) {
      this.emitters.push({
        name: 'CharSelect_Class_Prt',
        layer: 'Select_FX',
        pos: [ox, oy + 0.35, oz],
        scale: 1.0,
        effectName: prtEffectName,
        isClassPresentation: true
      });
      this._hydratePrtLibrariesAsync(++this._prtLoadGen).catch(() => {});
    }

    // Immediate synchronized class energy spiral & ground sparks (zero latency on character click)
    const count = 26;
    const rate = 1.0 / Math.max(0.8, Number(durationSec) || 2.6);
    const styleKey = `cls_pres:${rgb.map((v) => v.toFixed(2)).join(',')}`;
    const texPath = bucket === 'gold' ? BUCKET_PALETTES.gold.texPath : BUCKET_PALETTES.magic.texPath;
    const styleSpec = {
      texPath,
      ambient: rgb,
      emissive: 2.1,
      additive: true,
      opacity: 0.72,
      driftSpeed: 0.72
    };
    const maxCap = Math.max(this.maxParticles, 380);
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= maxCap) break;
      const ang = (i / count) * Math.PI * 2;
      const ringR = radius * (0.32 + (i % 5) * 0.16);
      const yOff = 0.12 + (i / count) * 1.45;
      this.particles.push({
        bucket: BUCKET_PALETTES[bucket] ? bucket : 'magic',
        oneShot: true,
        isClassPresentation: true,
        originX: ox,
        originY: oy + yOff,
        originZ: oz,
        x: ox + Math.cos(ang) * ringR,
        y: oy + yOff,
        z: oz + Math.sin(ang) * ringR,
        radius: ringR,
        angle: ang,
        life: (i % 6) * 0.035,
        lifeRate: rate * (0.85 + (i % 4) * 0.08),
        size: (i % 3 === 0 ? 0.42 : 0.24),
        driftSpeed: 0.65,
        styleKey,
        styleSpec,
        isStar: i % 2 === 0,
        isLight: i % 5 === 0,
        twinklePhase: ang,
        twinkleFreq: 4.5
      });
    }
    return count;
  }

  update(dtSec = 0) {
    const dt = Math.max(0, Math.min(0.1, Number(dtSec) || 0));
    if (dt === 0 || this.particles.length === 0) return;

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt * p.lifeRate;
      if (p.life >= 1.0) {
        if (p.oneShot) {
          this.particles.splice(i, 1);
          continue;
        }
        p.life -= 1.0;
      }
      p.angle += dt * (p.isStar ? 0.65 : 0.45);
      p.twinklePhase += dt * (p.twinkleFreq || 0);
      if (p.motion === 'rain' || p.motion === 'snow') {
        const [fx, fy, fz] = this._weatherFocus;
        p.originY += dt * (p.driftSpeed || -14.0);
        if (p.originY < -2.0) p.originY += 21.0;
        if (p.motion === 'rain') {
          p.originX -= dt * 1.4;
          if (p.originX < -19.0) p.originX += 38.0;
        }
        const sway = p.motion === 'snow' ? Math.sin(p.angle * 2.1) * 0.65 : 0;
        p.x = fx + p.originX + sway;
        p.y = fy + p.originY;
        p.z = fz + p.originZ + (p.motion === 'snow' ? Math.cos(p.angle * 1.7) * 0.55 : 0);
      } else if (p.motion === 'radial') {
        const drag = 1.0 - 0.55 * p.life;
        const dist = p.radius * (0.25 + p.life * 1.65 * drag);
        p.x = p.originX + Math.cos(p.angle) * dist;
        p.z = p.originZ + Math.sin(p.angle) * dist;
        p.y = p.originY + (p.velY ?? 1.8) * p.life - 1.9 * p.life * p.life;
      } else if (p.motion === 'ring') {
        const ringR = p.radius * (0.35 + p.life * 1.35);
        p.x = p.originX + Math.cos(p.angle) * ringR;
        p.z = p.originZ + Math.sin(p.angle) * ringR;
        p.y = p.originY + p.life * 0.35;
      } else if (p.motion === 'beam') {
        p.x = p.originX; p.y = p.originY; p.z = p.originZ;
      } else if (p.motion === 'spiral') {
        const sA = p.angle + p.life * 6.28; const sR = p.radius * (0.55 + 0.45 * p.life);
        p.x = p.originX + Math.cos(sA) * sR; p.z = p.originZ + Math.sin(sA) * sR;
        p.y = p.originY + p.life * Math.min(0.45, Math.max(0.14, p.radius * 1.8));
      } else {
        const swayR = p.radius * (0.7 + 0.5 * p.life);
        p.x = p.originX + Math.cos(p.angle) * swayR;
        p.z = p.originZ + Math.sin(p.angle) * swayR;
        p.y = p.originY + (p.life * (p.driftSpeed || 0.42) * 2.2);
      }
    }
  }

  getNearestPointLights(focusPos = [0, 0, 0], limit = 4) {
    if (!Array.isArray(this.deferredLights) || this.deferredLights.length === 0) {
      this._activePointLightsCount = 0;
      return [];
    }
    const fx = Number(focusPos[0] || 0);
    const fy = Number(focusPos[1] || 0);
    const fz = Number(focusPos[2] || 0);
    const ranked = [];
    for (let i = 0; i < this.deferredLights.length; i++) {
      const l = this.deferredLights[i];
      const lp = l.pos;
      if (!lp) continue;
      const dx = lp[0] - fx, dy = lp[1] - fy, dz = lp[2] - fz;
      const d2 = dx * dx + dy * dy + dz * dz;
      const maxDist = Math.max(25, (l.radius || 8) * 10);
      if (d2 <= maxDist * maxDist) {
        ranked.push({ light: l, d2 });
      }
    }
    ranked.sort((a, b) => a.d2 - b.d2);
    const selected = ranked.slice(0, limit).map((r) => r.light);
    this._activePointLightsCount = selected.length;
    return selected;
  }

  render(backend, viewProjMatrix, lighting, cameraPos = [0, 6, 12]) {
    if (!backend || backend.disposed || this.particles.length === 0) return 0;
    this.backend = backend;
    const quadMesh = this._ensureUnitQuadMesh();
    if (!quadMesh?.gpuVertexBuffer || !quadMesh?.gpuIndexBuffer) return 0;

    if (!this._texturesPromise) {
      this.ensureTexturesLoadedAsync().catch(() => {});
    }

    this._bucketCounts.gold = 0;
    this._bucketCounts.magic = 0;
    this._bucketCounts.smoke = 0;
    for (const dyn of this._dynamicScratch.values()) {
      dyn.count = 0;
    }

    const cx = Number(cameraPos[0] || 0);
    const cy = Number(cameraPos[1] || 0);
    const cz = Number(cameraPos[2] || 0);

    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      const lifePulse = Math.sin(p.life * Math.PI);
      const twinkle = p.isStar ? (0.45 + 0.55 * (0.5 + 0.5 * Math.sin(p.twinklePhase))) : 1.0;
      const sx = p.isVerticalBeam
        ? p.size * (0.90 + 0.14 * lifePulse)
        : p.size * (p.isLight ? (0.75 + 0.35 * lifePulse) : (0.35 + 0.75 * lifePulse)) * twinkle;
      const sy = p.isVerticalBeam && p.heightY > 0 ? p.heightY : sx;
      if (sx <= 0.001 || sy <= 0.001) continue;

      let fx = cx - p.x;
      let fy = p.isVerticalBeam ? 0 : (cy - p.y);
      let fz = cz - p.z;
      const fLen = Math.hypot(fx, fy, fz) || 1.0;
      fx /= fLen; fy /= fLen; fz /= fLen;
      let rx = fz;
      let rz = -fx;
      const rLen = Math.hypot(rx, rz);
      let ux = 0, uy = 1, uz = 0;
      if (rLen > 1e-4) {
        rx /= rLen; rz /= rLen;
        if (!p.isVerticalBeam) {
          ux = fy * rz;
          uy = fz * rx - fx * rz;
          uz = -fy * rx;
        }
      } else {
        rx = 1; rz = 0;
      }

      let arr, idx;
      if (p.styleKey && p.styleSpec) {
        let dyn = this._dynamicScratch.get(p.styleKey);
        if (!dyn) {
          dyn = { arr: new Float32Array(this.maxParticles * 16), count: 0, spec: p.styleSpec };
          this._dynamicScratch.set(p.styleKey, dyn);
        }
        if (dyn.count >= this.maxParticles) continue;
        arr = dyn.arr;
        idx = dyn.count++;
      } else {
        const bucket = p.bucket in this._bucketScratch ? p.bucket : 'gold';
        if (this._bucketCounts[bucket] >= this.maxParticles) continue;
        arr = this._bucketScratch[bucket];
        idx = this._bucketCounts[bucket]++;
      }

      const off = idx * 16;
      arr[off + 0] = rx * sx; arr[off + 1] = 0;       arr[off + 2] = rz * sx; arr[off + 3] = 0;
      arr[off + 4] = ux * sy; arr[off + 5] = uy * sy; arr[off + 6] = uz * sy; arr[off + 7] = 0;
      arr[off + 8] = fx * sx; arr[off + 9] = fy * sx; arr[off + 10] = fz * sx; arr[off + 11] = 0;
      arr[off + 12] = p.x;    arr[off + 13] = p.y;    arr[off + 14] = p.z;    arr[off + 15] = 1;
    }

    let draws = 0;
    const submitBatch = (arr, count, spec, tex) => {
      if (count <= 0 || typeof backend.drawMeshInstanced !== 'function') return;
      let targetMesh = quadMesh;
      if (spec.objPath && this.wasmClient) {
        const cachedObj = this._objMeshCache.get(spec.objPath);
        if (cachedObj?.gpuVertexBuffer && cachedObj?.gpuIndexBuffer) {
          targetMesh = cachedObj;
        } else if (!this._objMeshCache.has(spec.objPath)) {
          loadParticleObjMeshAsync(this.wasmClient, backend, this._objMeshCache, spec.objPath).catch(() => {});
        }
      }
      const fxLighting = {
        ...lighting,
        sunDir: [0, 1, 0],
        sunColor: [0, 0, 0],
        ambientColor: spec.ambient,
        emissiveStrength: spec.emissive,
        unlitMode: 1.0,
        ignoreFog: 0.9,
        shaderName: 'TemplBeamProc',
        depthWrite: false,
        additive: spec.additive,
        opacity: spec.opacity,
        alphaTest: 0.0,
        twoSided: true
      };
      const mat = tex ? { diffuse: tex, emissive: tex, shaderName: 'TemplBeamProc' } : null;
      backend.drawMeshInstanced(targetMesh, arr, count, viewProjMatrix, fxLighting, mat);
      draws++;
    };

    for (const [bucket, count] of Object.entries(this._bucketCounts)) {
      if (count <= 0) continue;
      submitBatch(this._bucketScratch[bucket], count, BUCKET_PALETTES[bucket], this.textures[bucket] || null);
    }

    for (const dyn of this._dynamicScratch.values()) {
      if (dyn.count <= 0) continue;
      const tex = this._customTextures.get(dyn.spec.texPath)
        || this.textures.gold
        || null;
      submitBatch(dyn.arr, dyn.count, dyn.spec, tex);
    }
    return draws;
  }

  spawnBurst({ position = [0, 1, 0], bucket = 'gold', count = 12, radius = 1.2, durationSec = 0.9, color = null, motion = 'radial', size = 0.42 } = {}) {
    const cx = Number(position[0]) || 0, cy = Number(position[1]) || 1, cz = Number(position[2]) || 0;
    const n = Math.max(1, Math.min(36, Math.round(Number(count)) || 12));
    const maxTotal = Math.max(this.maxParticles, 1024);
    const safeBucket = bucket in BUCKET_PALETTES ? bucket : 'gold';
    const basePal = BUCKET_PALETTES[safeBucket];
    let styleKey = null;
    let styleSpec = null;
    if (Array.isArray(color) && color.length >= 3) {
      const ch = (v, fb) => (Number.isFinite(Number(v)) ? Number(v) : fb);
      const rc = [ch(color[0], 1), ch(color[1], 0.85), ch(color[2], 0.45)];
      styleKey = `burst_${safeBucket}_${Math.round(rc[0] * 15)}_${Math.round(rc[1] * 15)}_${Math.round(rc[2] * 15)}`;
      styleSpec = { texPath: basePal.texPath, ambient: rc, emissive: 1.65, additive: safeBucket !== 'smoke', opacity: 0.72 };
    }
    const baseSize = Math.max(0.12, Math.min(2.2, Number(size) || 0.42));
    const ttl = Math.max(0.15, Math.min(4.0, Number(durationSec) || 0.9));
    const rate = 1.0 / ttl;
    for (let i = 0; i < n; i++) {
      if (this.particles.length >= maxTotal) {
        const dropIdx = this.particles.findIndex((p) => p.oneShot);
        if (dropIdx >= 0) this.particles.splice(dropIdx, 1);
        else break;
      }
      const ang = (i / n) * Math.PI * 2 + (Math.random() * 0.4);
      const rad = (0.25 + Math.random() * 0.75) * Math.max(0.08, Number(radius) || 1.2);
      this.particles.push({
        bucket: safeBucket,
        styleKey,
        styleSpec,
        motion: motion || 'radial',
        velY: 1.1 + Math.random() * 1.9,
        oneShot: true,
        isBurst: true,
        originX: cx,
        originY: cy,
        originZ: cz,
        x: cx + Math.cos(ang) * rad * (motion === 'spiral' ? 0.55 : 0.35),
        y: motion === 'spiral' ? cy : (cy + Math.random() * 0.4),
        z: cz + Math.sin(ang) * rad * (motion === 'spiral' ? 0.55 : 0.35),
        radius: rad,
        angle: ang,
        life: 0,
        lifeRate: rate * (0.85 + Math.random() * 0.3),
        size: baseSize * (0.68 + Math.random() * 0.65),
        driftSpeed: 0.65 + Math.random() * 0.45,
        isStar: i % 2 === 0,
        twinklePhase: ang,
        twinkleFreq: 4.0
      });
    }
    return n;
  }

  getStats() {
    return {
      emitterCount: this.emitters.length,
      activeParticles: this.particles.length,
      deferredLightCount: this.deferredLights.length,
      activePointLights: this._activePointLightsCount,
      prtLibrariesLoaded: this._prtLibraries.size
    };
  }

  dispose() {
    if (this.backend && !this.backend.disposed) {
      if (this.unitQuadMesh) {
        this.backend.deleteBuffer?.(this.unitQuadMesh);
      }
      for (const tex of Object.values(this.textures)) {
        if (tex) this.backend.deleteTexture?.(tex);
      }
      for (const tex of this._customTextures.values()) {
        if (tex) this.backend.deleteTexture?.(tex);
      }
      for (const m of this._objMeshCache.values()) {
        if (m?.gpuVertexBuffer) this.backend.deleteBuffer?.(m.gpuVertexBuffer);
        if (m?.gpuIndexBuffer) this.backend.deleteBuffer?.(m.gpuIndexBuffer);
      }
    }
    this.unitQuadMesh = null;
    this.textures = {};
    this._customTextures.clear();
    this._objMeshCache.clear();
    this._texturesPromise = null;
  }
}

export default VfxParticleSystem;
