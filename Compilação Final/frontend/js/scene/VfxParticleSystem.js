// public/js/scene/VfxParticleSystem.js
// AION WEB ENGINE — CryEngine ParticleEffect & DeferredLight Runtime Renderer
// Converts parsed mission_mission0.xml ParticleEffect and DeferredLight entities into
// instanced billboard GPU particles and dynamic shader point lights.

const BUCKET_PALETTES = {
  gold: {
    texPath: 'effects/env/aura_light4_w.dds',
    ambient: [1.0, 0.78, 0.36],
    emissive: 1.45,
    additive: true,
    opacity: 0.52,
    driftSpeed: 0.42
  },
  magic: {
    texPath: 'effects/env/aura_blue.dds',
    ambient: [0.42, 0.78, 1.0],
    emissive: 1.55,
    additive: true,
    opacity: 0.48,
    driftSpeed: 0.55
  },
  smoke: {
    texPath: 'effects/env/ab1_smoke.dds',
    ambient: [0.72, 0.78, 0.88],
    emissive: 0.35,
    additive: false,
    opacity: 0.24,
    driftSpeed: 0.28
  }
};

export function classifyEffectBucket(effectName = '') {
  const s = String(effectName || '').toLowerCase();
  if (/smoke|dust|fog|mist|ash|cloud|steam/.test(s)) return 'smoke';
  if (/blue|mana|spirit|magic|ether|portal|soul|star|crystal|select|aether/.test(s)) return 'magic';
  return 'gold';
}

export class VfxParticleSystem {
  constructor({ wasmClient = null, backend = null, maxParticles = 160 } = {}) {
    this.wasmClient = wasmClient;
    this.backend = backend;
    this.maxParticles = maxParticles;
    this.emitters = [];
    this.deferredLights = [];
    this.particles = [];
    this.particleDensity = 1.0;
    this.unitQuadMesh = null;
    this.textures = {}; // bucket -> gpuTexture
    this._bucketScratch = {
      gold: new Float32Array(maxParticles * 16),
      magic: new Float32Array(maxParticles * 16),
      smoke: new Float32Array(maxParticles * 16)
    };
    this._bucketCounts = { gold: 0, magic: 0, smoke: 0 };
    this._texturesPromise = null;
    this._activePointLightsCount = 0;
  }

  setSceneEffects({ emitters = [], deferredLights = [], particleDensity = 1.0 } = {}) {
    this.emitters = Array.isArray(emitters) ? emitters : [];
    this.deferredLights = Array.isArray(deferredLights) ? deferredLights : [];
    this.particleDensity = Math.max(0.15, Math.min(1.5, Number(particleDensity) || 1.0));
    this._rebuildParticles();
  }

  _rebuildParticles() {
    this.particles.length = 0;
    if (this.emitters.length === 0) return;

    const targetTotal = Math.max(
      this.emitters.length,
      Math.min(this.maxParticles, Math.round(this.emitters.length * 4 * this.particleDensity))
    );
    const perEmitter = Math.max(1, Math.min(6, Math.floor(targetTotal / Math.max(1, this.emitters.length))));

    let seed = 1337;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < this.emitters.length && this.particles.length < this.maxParticles; i++) {
      const em = this.emitters[i];
      if (!Array.isArray(em?.pos) || em.pos.length < 3) continue;
      const bucket = classifyEffectBucket(em.effectName || em.name);
      const baseScale = Math.max(0.25, Math.min(3.5, Number(em.scale) || 1.0));

      for (let p = 0; p < perEmitter && this.particles.length < this.maxParticles; p++) {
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
          size: (bucket === 'smoke' ? 1.45 : 0.65) * baseScale * (0.65 + rand() * 0.7),
          bucket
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

      const mkSoftRadialTexture = (rgbTint) => {
        const size = 64;
        const rgba = new Uint8Array(size * size * 4);
        const half = (size - 1) * 0.5;
        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x++) {
            const dx = (x - half) / half;
            const dy = (y - half) / half;
            const d = Math.min(1, Math.hypot(dx, dy));
            const falloff = Math.pow(1 - d, 2.2);
            const off = (y * size + x) * 4;
            rgba[off] = Math.round(rgbTint[0] * 255);
            rgba[off + 1] = Math.round(rgbTint[1] * 255);
            rgba[off + 2] = Math.round(rgbTint[2] * 255);
            rgba[off + 3] = Math.round(falloff * 255);
          }
        }
        return this.backend.createRawTexture({ width: size, height: size, rgbaData: rgba, clamp: true });
      };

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
          gpuTex = mkSoftRadialTexture(spec.ambient);
        }
        this.textures[bucket] = gpuTex;
      }
    })();
    return this._texturesPromise;
  }

  update(dtSec = 0) {
    const dt = Math.max(0, Math.min(0.1, Number(dtSec) || 0));
    if (dt === 0 || this.particles.length === 0) return;

    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      const spec = BUCKET_PALETTES[p.bucket] || BUCKET_PALETTES.gold;
      p.life += dt * p.lifeRate;
      if (p.life >= 1.0) {
        p.life -= 1.0;
      }
      p.angle += dt * 0.45;
      p.x = p.originX + Math.cos(p.angle) * p.radius * (0.7 + 0.5 * p.life);
      p.z = p.originZ + Math.sin(p.angle) * p.radius * (0.7 + 0.5 * p.life);
      p.y = p.originY + (p.life * spec.driftSpeed * 2.2);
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

    const cx = Number(cameraPos[0] || 0);
    const cz = Number(cameraPos[2] || 0);

    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      const bucket = p.bucket in this._bucketScratch ? p.bucket : 'gold';
      const idx = this._bucketCounts[bucket];
      if (idx >= this.maxParticles) continue;

      const yaw = Math.atan2(cx - p.x, cz - p.z);
      const lifePulse = Math.sin(p.life * Math.PI);
      const s = p.size * (0.45 + 0.65 * lifePulse);
      const cosY = Math.cos(yaw) * s;
      const sinY = Math.sin(yaw) * s;

      const arr = this._bucketScratch[bucket];
      const off = idx * 16;
      arr[off + 0] = cosY; arr[off + 1] = 0; arr[off + 2] = -sinY; arr[off + 3] = 0;
      arr[off + 4] = 0;    arr[off + 5] = s; arr[off + 6] = 0;      arr[off + 7] = 0;
      arr[off + 8] = sinY; arr[off + 9] = 0; arr[off + 10] = cosY;  arr[off + 11] = 0;
      arr[off + 12] = p.x; arr[off + 13] = p.y; arr[off + 14] = p.z; arr[off + 15] = 1;
      this._bucketCounts[bucket]++;
    }

    let draws = 0;
    for (const [bucket, count] of Object.entries(this._bucketCounts)) {
      if (count <= 0) continue;
      const spec = BUCKET_PALETTES[bucket];
      const tex = this.textures[bucket] || null;
      const fxLighting = {
        ...lighting,
        sunDir: [0, 1, 0],
        sunColor: [0, 0, 0],
        ambientColor: spec.ambient,
        emissiveStrength: spec.emissive,
        unlitMode: 1.0,
        shaderName: 'TemplBeamProc',
        depthWrite: false,
        additive: spec.additive,
        opacity: spec.opacity,
        alphaTest: 0.0,
        twoSided: true
      };
      const mat = tex ? { diffuse: tex, emissive: tex, shaderName: 'TemplBeamProc' } : null;
      if (typeof backend.drawMeshInstanced === 'function') {
        backend.drawMeshInstanced(
          quadMesh,
          this._bucketScratch[bucket],
          count,
          viewProjMatrix,
          fxLighting,
          mat
        );
        draws++;
      }
    }
    return draws;
  }

  getStats() {
    return {
      emitterCount: this.emitters.length,
      activeParticles: this.particles.length,
      deferredLightCount: this.deferredLights.length,
      activePointLights: this._activePointLightsCount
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
    }
    this.unitQuadMesh = null;
    this.textures = {};
    this._texturesPromise = null;
  }
}

export default VfxParticleSystem;
