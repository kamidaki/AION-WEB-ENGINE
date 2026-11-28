// public/js/scene/CombatTextManager.js
// Etapa 6: Scrolling Combat Text (SCT) using WASM 1024x1024 Shared Dynamic Glyph Atlas (CryFontAion).
// Eliminates per-hit texture churn by sharing one GPU glyph atlas texture across all floating combat numbers.

const SCT_PRESETS = {
  hit:    { px: 28, worldScale: 0.011, color: [1.0, 0.96, 0.88], ttl: 1.15, rise: 1.45, pop: 1.12 },
  recv:   { px: 28, worldScale: 0.011, color: [1.0, 0.36, 0.32], ttl: 1.15, rise: 1.35, pop: 1.10 },
  crit:   { px: 38, worldScale: 0.014, color: [1.0, 0.82, 0.18], ttl: 1.55, rise: 1.85, pop: 1.65 },
  heal:   { px: 28, worldScale: 0.011, color: [0.38, 0.96, 0.52], ttl: 1.25, rise: 1.50, pop: 1.18 },
  mana:   { px: 26, worldScale: 0.010, color: [0.42, 0.78, 1.0], ttl: 1.15, rise: 1.35, pop: 1.10 },
  status: { px: 28, worldScale: 0.011, color: [0.85, 0.88, 0.96], ttl: 1.15, rise: 1.25, pop: 1.20 }
};

export class CombatTextManager {
  constructor({ wasmClient = null, backend = null, maxActive = 32 } = {}) {
    this.wasmClient = wasmClient;
    this.backend = backend;
    this.maxActive = Math.max(8, Number(maxActive) || 32);
    this.entries = [];
    this.atlasGpuTex = null;
    this.uploadedAtlasVersion = -1;
    this._seq = 1;
  }

  _syncAtlasTexture(expectedVersion) {
    if (!this.backend?.createTextureFromRGBA || !this.wasmClient?.fontAtlasGetTextureData) return;
    if (this.atlasGpuTex && this.uploadedAtlasVersion === expectedVersion) return;

    const texData = this.wasmClient.fontAtlasGetTextureData();
    if (!texData?.rgba || !texData.width || !texData.height) return;

    if (this.atlasGpuTex && this.backend.deleteTexture) {
      this.backend.deleteTexture(this.atlasGpuTex);
      this.atlasGpuTex = null;
    }
    this.atlasGpuTex = this.backend.createTextureFromRGBA(texData.rgba, texData.width, texData.height, { srgb: true });
    this.uploadedAtlasVersion = texData.version;
  }

  _buildTextMesh(layout, presetScale) {
    if (!this.backend?.createVertexBuffer || !this.backend?.createIndexBuffer) return null;
    const quads = Array.isArray(layout?.quads) ? layout.quads : [];
    if (quads.length === 0) return null;

    const verts = new Float32Array(quads.length * 4 * 8);
    const indices = new Uint16Array(quads.length * 6);
    const halfW = (Number(layout.w) || 1) * 0.5;
    const halfH = (Number(layout.h) || 1) * 0.5;

    let vi = 0;
    let ii = 0;
    for (let qi = 0; qi < quads.length; qi++) {
      const [gx, gy, gw, gh, u0, v0, u1, v1] = quads[qi];
      const x0 = (gx - halfW) * presetScale;
      const x1 = (gx + gw - halfW) * presetScale;
      const yTop = (halfH - gy) * presetScale;
      const yBot = (halfH - (gy + gh)) * presetScale;

      const baseV = qi * 4;
      // Top-left
      verts[vi++] = x0; verts[vi++] = yTop; verts[vi++] = 0;
      verts[vi++] = 0;  verts[vi++] = 0;    verts[vi++] = 1;
      verts[vi++] = u0; verts[vi++] = v0;
      // Top-right
      verts[vi++] = x1; verts[vi++] = yTop; verts[vi++] = 0;
      verts[vi++] = 0;  verts[vi++] = 0;    verts[vi++] = 1;
      verts[vi++] = u1; verts[vi++] = v0;
      // Bottom-left
      verts[vi++] = x0; verts[vi++] = yBot; verts[vi++] = 0;
      verts[vi++] = 0;  verts[vi++] = 0;    verts[vi++] = 1;
      verts[vi++] = u0; verts[vi++] = v1;
      // Bottom-right
      verts[vi++] = x1; verts[vi++] = yBot; verts[vi++] = 0;
      verts[vi++] = 0;  verts[vi++] = 0;    verts[vi++] = 1;
      verts[vi++] = u1; verts[vi++] = v1;

      indices[ii++] = baseV + 0; indices[ii++] = baseV + 2; indices[ii++] = baseV + 1;
      indices[ii++] = baseV + 1; indices[ii++] = baseV + 2; indices[ii++] = baseV + 3;
    }

    return {
      gpuVertexBuffer: this.backend.createVertexBuffer(verts),
      gpuIndexBuffer: this.backend.createIndexBuffer(indices),
      vertexStride: 32,
      indexCount: indices.length,
      indexFormat: 'uint16'
    };
  }

  _releaseEntry(entry) {
    if (!entry?.gpuMesh || !this.backend) return;
    if (entry.gpuMesh.gpuVertexBuffer) this.backend.deleteBuffer?.(entry.gpuMesh.gpuVertexBuffer);
    if (entry.gpuMesh.gpuIndexBuffer) this.backend.deleteBuffer?.(entry.gpuMesh.gpuIndexBuffer);
    entry.gpuMesh = null;
  }

  spawn({ text = '', x = 0, y = 2.0, z = 0, kind = 'hit', driftJitter = 0 } = {}) {
    const cleanText = String(text || '').trim();
    if (!cleanText || !this.wasmClient?.fontAtlasLayoutText) return null;

    const preset = SCT_PRESETS[kind] || SCT_PRESETS.hit;
    const layout = this.wasmClient.fontAtlasLayoutText(cleanText, preset.px);
    if (!layout || !Array.isArray(layout.quads) || layout.quads.length === 0) return null;

    this._syncAtlasTexture(layout.v);
    const gpuMesh = this._buildTextMesh(layout, preset.worldScale);

    const jitterX = driftJitter || (((this._seq % 5) - 2) * 0.22);
    const entry = {
      id: `sct_${this._seq++}`,
      text: cleanText,
      kind,
      baseX: x + jitterX,
      baseY: y,
      baseZ: z,
      x: x + jitterX,
      y,
      z,
      ageSec: 0,
      ttlSec: preset.ttl,
      riseSpeed: preset.rise,
      popScale: preset.pop,
      color: [...preset.color],
      gpuMesh,
      modelMatrix: new Float32Array([
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        x + jitterX, y, z, 1
      ])
    };

    if (this.entries.length >= this.maxActive) {
      const oldest = this.entries.shift();
      this._releaseEntry(oldest);
    }
    this.entries.push(entry);
    return entry;
  }

  update(dtSec = 0, eyeCam = [0, 5, 10]) {
    const dt = Math.max(0, Math.min(0.1, Number(dtSec) || 0));
    const ex = Number(eyeCam[0]) || 0;
    const ez = Number(eyeCam[2]) || 0;

    for (let i = this.entries.length - 1; i >= 0; i--) {
      const e = this.entries[i];
      e.ageSec += dt;
      if (e.ageSec >= e.ttlSec) {
        this._releaseEntry(e);
        this.entries.splice(i, 1);
        continue;
      }

      const tNorm = e.ageSec / e.ttlSec;
      const easeOut = 1 - Math.pow(1 - tNorm, 2);
      e.y = e.baseY + easeOut * e.riseSpeed * e.ttlSec;

      const scaleMul = e.ageSec < 0.14
        ? (1.0 + (e.popScale - 1.0) * Math.sin((e.ageSec / 0.14) * Math.PI))
        : 1.0;

      const yaw = Math.atan2(ex - e.x, ez - e.z);
      const c = Math.cos(yaw) * scaleMul;
      const s = Math.sin(yaw) * scaleMul;
      const m = e.modelMatrix;
      m[0] = c;  m[1] = 0;        m[2] = -s; m[3] = 0;
      m[4] = 0;  m[5] = scaleMul; m[6] = 0;  m[7] = 0;
      m[8] = s;  m[9] = 0;        m[10] = c; m[11] = 0;
      m[12] = e.x; m[13] = e.y; m[14] = e.z; m[15] = 1;
    }
  }

  getRenderItems() {
    if (!this.atlasGpuTex || this.entries.length === 0) return [];
    const out = [];
    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      if (!e.gpuMesh) continue;
      const fade = Math.max(0.0, 1.0 - Math.max(0, (e.ageSec / e.ttlSec - 0.55) / 0.45));
      out.push({
        id: e.id,
        gpuMesh: e.gpuMesh,
        gpuTexture: this.atlasGpuTex,
        modelMatrix: e.modelMatrix,
        isTransparent: true,
        depthWrite: false,
        twoSided: true,
        unlit: true,
        ignoreFog: 1.0,
        ambientColor: e.color,
        selfIllum: 1.5,
        opacity: fade
      });
    }
    return out;
  }

  dispose() {
    for (const e of this.entries) {
      this._releaseEntry(e);
    }
    this.entries.length = 0;
    if (this.atlasGpuTex && this.backend?.deleteTexture) {
      this.backend.deleteTexture(this.atlasGpuTex);
      this.atlasGpuTex = null;
    }
  }
}
