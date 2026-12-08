// public/js/scene/DecalManager.js
// Etapa 6: Ground-projected Decals (Cry3DEngine DecalManager.cpp clean-room equivalent)
// Projects terrain-hugging selection rings, ground-target AoE reticles, and combat impact decals.

const TAU = Math.PI * 2;

function createRingTextureRGBA(size = 128, variant = 'target', colorRgb = [255, 208, 92]) {
  const rgba = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;
  const [cr, cg, cb] = colorRgb;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      let alpha = 0;

      if (variant === 'target_runic') {
        // Authentic Aion Classic 5.0 crisp semi-translucent runic ground target circle (AAion0033..0035)
        const outerRing = Math.exp(-Math.pow((r - 0.88) / 0.028, 2)) * 0.92;
        const midRing = Math.exp(-Math.pow((r - 0.74) / 0.020, 2)) * 0.65;
        const runeTicks = (Math.abs(Math.cos(ang * 8)) > 0.90 && r >= 0.75 && r <= 0.86) ? 0.62 : 0.0;
        const cardinalSpears = (Math.abs(Math.cos(ang * 2)) > 0.97 && r >= 0.70 && r <= 0.96) ? 0.80 : 0.0;
        const softDisc = r < 0.86 ? Math.pow(r / 0.86, 2.4) * 0.12 : 0;
        alpha = Math.min(0.86, outerRing + midRing + runeTicks + cardinalSpears + softDisc);
      } else if (variant === 'target') {
        const outerRing = Math.exp(-Math.pow((r - 0.84) / 0.055, 2));
        const innerRing = Math.exp(-Math.pow((r - 0.68) / 0.035, 2)) * 0.55;
        const tick = (Math.abs(Math.cos(ang * 4)) > 0.94 && r >= 0.72 && r <= 0.95) ? 0.9 : 0.0;
        const fill = r < 0.84 ? Math.pow(r / 0.84, 2.2) * 0.16 : 0;
        alpha = Math.min(1, outerRing + innerRing + tick + fill);
      } else if (variant === 'aoe') {
        const border = Math.exp(-Math.pow((r - 0.90) / 0.045, 2));
        const cross = (Math.abs(dx) < 0.03 || Math.abs(dy) < 0.03) && r < 0.88 ? 0.45 : 0;
        const core = r < 0.90 ? (0.14 + 0.18 * (r / 0.90)) : 0;
        alpha = Math.min(1, border + cross + core);
      } else {
        const pulse = r < 0.92 ? (1 - r / 0.92) * 0.7 : 0;
        alpha = Math.min(1, pulse);
      }

      const idx = (y * size + x) * 4;
      rgba[idx + 0] = cr;
      rgba[idx + 1] = cg;
      rgba[idx + 2] = cb;
      rgba[idx + 3] = Math.round(alpha * 255);
    }
  }
  return rgba;
}

export class DecalManager {
  constructor({ backend = null, gridSubdivs = 4 } = {}) {
    this.backend = backend;
    this.gridSubdivs = Math.max(2, Math.min(8, Number(gridSubdivs) || 4));
    this.decals = new Map(); // id -> decal descriptor + cached mesh
    this._texCache = new Map();
    this._seqId = 1;
  }

  _getOrCreateTexture(variant, colorRgb) {
    if (!this.backend) return null;
    const key = `${variant}:${colorRgb.join(',')}`;
    if (this._texCache.has(key)) return this._texCache.get(key);
    const size = 128;
    const rgba = createRingTextureRGBA(size, variant, colorRgb);
    const tex = typeof this.backend.createTextureFromRGBA === 'function'
      ? this.backend.createTextureFromRGBA(rgba, size, size, { srgb: true })
      : (typeof this.backend.createRawTexture === 'function'
        ? this.backend.createRawTexture({ width: size, height: size, rgbaData: rgba, bcFormat: 0 })
        : null);
    if (tex) this._texCache.set(key, tex);
    return tex;
  }

  _buildProjectedGridMesh(cx, cy, cz, radius, yawRad, sampleHeightFn) {
    if (!this.backend) return null;
    const canAlloc = (typeof this.backend.createVertexBuffer === 'function' && typeof this.backend.createIndexBuffer === 'function')
      || typeof this.backend.createBuffer === 'function';
    if (!canAlloc) return null;
    const n = this.gridSubdivs;
    const stride = 8; // pos3 + norm3 + uv2
    const verts = new Float32Array((n + 1) * (n + 1) * stride);
    const cosY = Math.cos(yawRad);
    const sinY = Math.sin(yawRad);

    let vi = 0;
    for (let j = 0; j <= n; j++) {
      const v = j / n;
      const ly = (v * 2 - 1) * radius;
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        const lx = (u * 2 - 1) * radius;
        const wx = cx + (lx * cosY - ly * sinY);
        const wz = cz + (lx * sinY + ly * cosY);
        let wy = cy;
        if (typeof sampleHeightFn === 'function') {
          const sampled = sampleHeightFn(wx, wz);
          if (Number.isFinite(sampled) && Math.abs(sampled - cy) <= 6.0) {
            wy = sampled;
          }
        }
        verts[vi + 0] = wx;
        verts[vi + 1] = wy + 0.06;
        verts[vi + 2] = wz;
        verts[vi + 3] = 0;
        verts[vi + 4] = 1;
        verts[vi + 5] = 0;
        verts[vi + 6] = u;
        verts[vi + 7] = v;
        vi += stride;
      }
    }

    const indices = new Uint16Array(n * n * 6);
    let ii = 0;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const a = j * (n + 1) + i;
        const b = a + 1;
        const c = a + (n + 1);
        const d = c + 1;
        indices[ii++] = a; indices[ii++] = c; indices[ii++] = b;
        indices[ii++] = b; indices[ii++] = c; indices[ii++] = d;
      }
    }

    const gpuVertexBuffer = typeof this.backend.createVertexBuffer === 'function'
      ? this.backend.createVertexBuffer(verts)
      : this.backend.createBuffer('vertex', verts, 'static');
    const gpuIndexBuffer = typeof this.backend.createIndexBuffer === 'function'
      ? this.backend.createIndexBuffer(indices)
      : this.backend.createBuffer('index', indices, 'static');
    return {
      gpuVertexBuffer,
      gpuIndexBuffer,
      vertexCount: (n + 1) * (n + 1),
      vertexStride: 32,
      indexCount: indices.length,
      indexType: 16,
      indexFormat: 'uint16'
    };
  }

  _releaseDecalMesh(decal) {
    if (!decal?.gpuMesh || !this.backend) return;
    if (decal.gpuMesh.gpuVertexBuffer) this.backend.deleteBuffer?.(decal.gpuMesh.gpuVertexBuffer);
    if (decal.gpuMesh.gpuIndexBuffer) this.backend.deleteBuffer?.(decal.gpuMesh.gpuIndexBuffer);
    decal.gpuMesh = null;
  }

  upsertDecal(id, {
    x = 0,
    y = 0,
    z = 0,
    radius = null,
    variant = null,
    colorRgb = null,
    ttlSec = 0,
    spinRadPerSec = 0.55,
    sampleHeight = null
  } = {}) {
    const key = String(id || `decal_${this._seqId++}`);
    let d = this.decals.get(key);
    const effRadius = Number.isFinite(Number(radius)) && Number(radius) > 0 ? Number(radius) : (d?.radius ?? 1.6);
    const effVariant = variant || d?.variant || 'target';
    const effColor = Array.isArray(colorRgb) ? colorRgb : (d?.colorRgb || [255, 208, 92]);
    const dirtyGeom = !d
      || Math.abs(d.x - x) > 0.04
      || Math.abs(d.y - y) > 0.04
      || Math.abs(d.z - z) > 0.04
      || Math.abs(d.radius - effRadius) > 0.05;

    if (!d) {
      d = {
        id: key,
        x, y, z, radius: effRadius,
        variant: effVariant,
        colorRgb: [...effColor],
        yawRad: 0,
        ageSec: 0,
        ttlSec: Math.max(0, Number(ttlSec) || 0),
        spinRadPerSec: Number(spinRadPerSec) || 0,
        gpuMesh: null,
        gpuTexture: this._getOrCreateTexture(effVariant, effColor),
        modelMatrix: new Float32Array([
          1, 0, 0, 0,
          0, 1, 0, 0,
          0, 0, 1, 0,
          0, 0, 0, 1
        ])
      };
      this.decals.set(key, d);
    } else {
      d.x = x; d.y = y; d.z = z;
      d.radius = effRadius;
      if (effVariant !== d.variant || effColor.join(',') !== d.colorRgb.join(',')) {
        d.variant = effVariant;
        d.colorRgb = [...effColor];
        d.gpuTexture = this._getOrCreateTexture(effVariant, effColor);
      }
      if (ttlSec > 0) {
        d.ttlSec = ttlSec;
        d.ageSec = 0;
      }
    }

    if (dirtyGeom && this.backend) {
      this._releaseDecalMesh(d);
      d.gpuMesh = this._buildProjectedGridMesh(x, y, z, effRadius, d.yawRad, sampleHeight);
    }
    return d;
  }

  upsert(id, opts = {}) {
    return this.upsertDecal(id, {
      ...opts,
      ttlSec: opts.ttlSec ?? opts.ttl ?? 0,
      spinRadPerSec: opts.spinRadPerSec ?? opts.spinSpeed ?? 0.55
    });
  }

  remove(id) {
    return this.removeDecal(id);
  }

  removeDecal(id) {
    const key = String(id || '');
    const d = this.decals.get(key);
    if (!d) return false;
    this._releaseDecalMesh(d);
    this.decals.delete(key);
    return true;
  }

  update(dtSec = 0, sampleHeight = null) {
    const dt = Math.max(0, Math.min(0.1, Number(dtSec) || 0));
    for (const [key, d] of this.decals.entries()) {
      d.ageSec += dt;
      if (d.ttlSec > 0 && d.ageSec >= d.ttlSec) {
        this._releaseDecalMesh(d);
        this.decals.delete(key);
        continue;
      }
      if (Math.abs(d.spinRadPerSec) > 0.001 && this.backend) {
        d.yawRad = (d.yawRad + d.spinRadPerSec * dt) % TAU;
        this._releaseDecalMesh(d);
        d.gpuMesh = this._buildProjectedGridMesh(d.x, d.y, d.z, d.radius, d.yawRad, sampleHeight);
      }
    }
  }

  getRenderItems() {
    const out = [];
    for (const d of this.decals.values()) {
      if (!d.gpuMesh || !d.gpuTexture) continue;
      const alphaFade = d.ttlSec > 0 ? Math.max(0.05, 1.0 - (d.ageSec / d.ttlSec)) : 0.88;
      out.push({
        id: `decal_${d.id}`,
        gpuMesh: d.gpuMesh,
        gpuTexture: d.gpuTexture,
        modelMatrix: d.modelMatrix,
        isTransparent: true,
        depthWrite: false,
        twoSided: true,
        unlit: true,
        ignoreFog: 0.65,
        selfIllum: 1.25,
        opacity: alphaFade
      });
    }
    return out;
  }

  dispose() {
    for (const d of this.decals.values()) {
      this._releaseDecalMesh(d);
    }
    this.decals.clear();
    if (this.backend?.deleteTexture) {
      for (const tex of this._texCache.values()) {
        this.backend.deleteTexture(tex);
      }
    }
    this._texCache.clear();
  }
}
