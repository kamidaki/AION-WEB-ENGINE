// frontend/js/ral/webgpu/WebGPUResources.js
// WebGPU GPU buffer/texture lifecycle, ring uniform/bone/instance buffers, HDR/bloom/shadow render targets, and uniform packing.

import {
  UNIFORM_STRIDE,
  BONE_PALETTE_STRIDE,
  INITIAL_SKIN_SLOTS,
  SHADOW_RES
} from '../shaders/WebGPUShaders.js';

export const webgpuResourceMethods = {
  _allocateUniformRingBuffer(capacity) {
    if (this.uniformBuffer) {
      try { this.uniformBuffer.destroy(); } catch { }
    }
    this.maxDrawsCapacity = capacity;
    const uSize = UNIFORM_STRIDE * this.maxDrawsCapacity;
    this.uniformBuffer = this.device.createBuffer({
      size: uSize,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    this.uniformFrameStaging = new Float32Array((UNIFORM_STRIDE / 4) * this.maxDrawsCapacity);
    this.resourceStats.uniformBufferBytes = uSize + (this.instanceCapacityMatrices * 64) + ((this.bonePaletteCapacity || 0) * BONE_PALETTE_STRIDE);
    this._rebuildUniformBindGroup();
  },

  _rebuildUniformBindGroup() {
    if (!this.uniformBgl || !this.uniformBuffer || !this.bonePaletteBuffer) return;
    this.uniformBindGroup = this.device.createBindGroup({
      layout: this.uniformBgl,
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer, offset: 0, size: UNIFORM_STRIDE } },
        { binding: 1, resource: { buffer: this.bonePaletteBuffer, offset: 0, size: BONE_PALETTE_STRIDE } }
      ]
    });
  },

  _allocateBonePaletteBuffer(slotCapacity) {
    const cap = Math.max(INITIAL_SKIN_SLOTS, slotCapacity | 0);
    this.bonePaletteCapacity = cap;
    if (this.bonePaletteBuffer) {
      try { this.bonePaletteBuffer.destroy(); } catch { }
    }
    const byteSize = cap * BONE_PALETTE_STRIDE;
    this.bonePaletteBuffer = this.device.createBuffer({
      size: byteSize,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    const stagingFloats = (cap * BONE_PALETTE_STRIDE) / 4;
    if (!this.bonePaletteStaging || this.bonePaletteStaging.length < stagingFloats) {
      this.bonePaletteStaging = new Float32Array(stagingFloats);
    }
    for (let b = 0; b < 128; b++) {
      const off = b * 12;
      this.bonePaletteStaging[off + 0] = 1; this.bonePaletteStaging[off + 1] = 0; this.bonePaletteStaging[off + 2] = 0; this.bonePaletteStaging[off + 3] = 0;
      this.bonePaletteStaging[off + 4] = 0; this.bonePaletteStaging[off + 5] = 1; this.bonePaletteStaging[off + 6] = 0; this.bonePaletteStaging[off + 7] = 0;
      this.bonePaletteStaging[off + 8] = 0; this.bonePaletteStaging[off + 9] = 0; this.bonePaletteStaging[off + 10] = 1; this.bonePaletteStaging[off + 11] = 0;
    }
    this.device.queue.writeBuffer(this.bonePaletteBuffer, 0, this.bonePaletteStaging.buffer, 0, BONE_PALETTE_STRIDE);
    const uBytes = this.uniformBuffer ? this.uniformBuffer.size : 0;
    this.resourceStats.uniformBufferBytes = uBytes + (this.instanceCapacityMatrices * 64) + byteSize;
    this._rebuildUniformBindGroup();
  },

  _allocateInstanceBuffer(matrixCount) {
    if (this.instanceBuffer) {
      try { this.instanceBuffer.destroy(); } catch { }
    }
    this.instanceCapacityMatrices = matrixCount;
    this.instanceBuffer = this.device.createBuffer({
      size: matrixCount * 64,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
    });
    this.instanceFrameStaging = new Float32Array(matrixCount * 16);
    const boneBytes = this.bonePaletteBuffer ? this.bonePaletteBuffer.size : (this.bonePaletteCapacity * BONE_PALETTE_STRIDE);
    this.resourceStats.uniformBufferBytes = (UNIFORM_STRIDE * this.maxDrawsCapacity) + (matrixCount * 64) + boneBytes;
  },

  _destroyTargetTextures() {
    for (const key of ['depthTexture', 'hdrMsaaTex', 'depthMsaaTex', 'hdrResolveTex']) {
      if (this[key]) {
        try { this[key].destroy(); } catch { }
        this[key] = null;
      }
    }
    this.depthView = null;
    this.hdrMsaaView = null;
    this.depthMsaaView = null;
    this.hdrResolveView = null;
    for (const bt of this.bloomTargets) {
      if (bt?.tex) {
        try { bt.tex.destroy(); } catch { }
      }
    }
    this.bloomTargets = [];
    this._postBindGroups = null;
  },

  _createRenderTargets(reqW = null, reqH = null) {
    try {
      this._destroyTargetTextures();
      const w = Math.max(1, Math.round(Number(reqW) || this.canvas.width || 1));
      const h = Math.max(1, Math.round(Number(reqH) || this.canvas.height || 1));

      this.depthTexture = this.device.createTexture({
        size: [w, h],
        format: 'depth24plus',
        usage: GPUTextureUsage.RENDER_ATTACHMENT
      });
      this.depthView = this.depthTexture.createView();

      this.hdrMsaaTex = this.device.createTexture({
        size: [w, h],
        sampleCount: 4,
        format: 'rgba16float',
        usage: GPUTextureUsage.RENDER_ATTACHMENT
      });
      this.hdrMsaaView = this.hdrMsaaTex.createView();

      this.depthMsaaTex = this.device.createTexture({
        size: [w, h],
        sampleCount: 4,
        format: 'depth24plus',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
      });
      this.depthMsaaView = this.depthMsaaTex.createView();

      this.hdrResolveTex = this.device.createTexture({
        size: [w, h],
        sampleCount: 1,
        format: 'rgba16float',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
      });
      this.hdrResolveView = this.hdrResolveTex.createView();

      for (const div of [2, 4, 8, 4, 2]) {
        const bw = Math.max(1, Math.floor(w / div));
        const bh = Math.max(1, Math.floor(h / div));
        const tex = this.device.createTexture({
          size: [bw, bh],
          format: 'rgba16float',
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
        });
        this.bloomTargets.push({ w: bw, h: bh, tex, view: tex.createView() });
      }
    } catch (e) {
      console.warn('[WebGPUBackend] Render target notice:', e.message);
      this._destroyTargetTextures();
    }
  },

  _createShadowResources() {
    if (this.shadowDepthTex) {
      try { this.shadowDepthTex.destroy(); } catch { }
    }
    this.shadowDepthTex = this.device.createTexture({
      size: [SHADOW_RES, SHADOW_RES, 2],
      format: 'depth32float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
    });
    this.shadowLayerViews = [
      this.shadowDepthTex.createView({ dimension: '2d', baseArrayLayer: 0, arrayLayerCount: 1 }),
      this.shadowDepthTex.createView({ dimension: '2d', baseArrayLayer: 1, arrayLayerCount: 1 })
    ];
    this.shadowArrayView = this.shadowDepthTex.createView({ dimension: '2d-array', arrayLayerCount: 2 });
    this.shadowCmpSampler = this.device.createSampler({
      compare: 'less-equal',
      magFilter: 'linear',
      minFilter: 'linear'
    });
  },

  _createDummyTexture() {
    const mk1x1 = (rgba) => {
      const tex = this.device.createTexture({
        size: [1, 1, 1],
        format: 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
      });
      this.device.queue.writeTexture(
        { texture: tex },
        new Uint8Array(rgba),
        { bytesPerRow: 4, rowsPerImage: 1 },
        [1, 1, 1]
      );
      return tex;
    };
    this.dummyTexture = mk1x1([255, 255, 255, 255]);
    this.dummyTextureView = this.dummyTexture.createView();
    this.dummyNormalTexture = mk1x1([128, 128, 255, 255]);
    this.dummyNormalView = this.dummyNormalTexture.createView();
    this.dummyBlackTexture = mk1x1([0, 0, 0, 255]);
    this.dummyBlackView = this.dummyBlackTexture.createView();

    this.dummyCubeTexture = this.device.createTexture({
      size: [1, 1, 6],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
    });
    for (let f = 0; f < 6; f++) {
      this.device.queue.writeTexture(
        { texture: this.dummyCubeTexture, origin: [0, 0, f] },
        new Uint8Array([140, 170, 210, 255]),
        { bytesPerRow: 4, rowsPerImage: 1 },
        [1, 1, 1]
      );
    }
    this.dummyCubeView = this.dummyCubeTexture.createView({ dimension: 'cube' });

    this.dummyArrayTexture = this.device.createTexture({
      size: [1, 1, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
    });
    this.device.queue.writeTexture(
      { texture: this.dummyArrayTexture },
      new Uint8Array([128, 128, 128, 255]),
      { bytesPerRow: 4, rowsPerImage: 1 },
      [1, 1, 1]
    );
    this.dummyArrayView = this.dummyArrayTexture.createView({ dimension: '2d-array', arrayLayerCount: 1 });
  },

  createBuffer(type, data, _usage) {
    let gpuUsage = GPUBufferUsage.COPY_DST;
    if (type === 'vertex') gpuUsage |= GPUBufferUsage.VERTEX;
    if (type === 'index') gpuUsage |= GPUBufferUsage.INDEX;

    const allocSize = Math.max(16, (data.byteLength + 3) & ~3);
    const buffer = this.device.createBuffer({
      size: allocSize,
      usage: gpuUsage,
      mappedAtCreation: true
    });

    if (data instanceof Uint8Array) new Uint8Array(buffer.getMappedRange()).set(data);
    else if (data instanceof Float32Array) new Float32Array(buffer.getMappedRange()).set(data);
    else if (data instanceof Uint16Array) new Uint16Array(buffer.getMappedRange()).set(data);
    else if (data instanceof Uint32Array) new Uint32Array(buffer.getMappedRange()).set(data);
    buffer.unmap();
    this._trackBufferAlloc(buffer, allocSize);
    return buffer;
  },

  updateBuffer(buffer, data, offsetBytes = 0) {
    if (this.disposed || !this.device || !buffer || !data) return;
    this.device.queue.writeBuffer(buffer, offsetBytes, data);
  },

  deleteBuffer(bufOrMesh) {
    if (!bufOrMesh) return;
    const destroyOne = (b) => {
      if (b && typeof b.destroy === 'function') {
        this._trackBufferFree(b);
        try { b.destroy(); } catch { }
      }
    };
    if (typeof bufOrMesh.destroy === 'function') destroyOne(bufOrMesh);
    else {
      destroyOne(bufOrMesh.gpuVertexBuffer);
      destroyOne(bufOrMesh.gpuIndexBuffer);
    }
  },

  createTexture(image) {
    const w = Math.max(1, image.width || 1);
    const h = Math.max(1, image.height || 1);
    const mipProbeOk = (() => {
      if (w <= 4 || h <= 4) return false;
      try {
        const cv = typeof OffscreenCanvas !== 'undefined'
          ? new OffscreenCanvas(2, 2)
          : (typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: 2, height: 2 }) : null);
        return Boolean(cv && cv.getContext('2d'));
      } catch { return false; }
    })();
    const mipLevelCount = mipProbeOk ? (Math.floor(Math.log2(Math.max(w, h))) + 1) : 1;
    const texture = this.device.createTexture({
      size: [w, h, 1],
      mipLevelCount,
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
    });
    this.device.queue.copyExternalImageToTexture(
      { source: image },
      { texture, mipLevel: 0 },
      [w, h]
    );
    let totalBytes = w * h * 4;
    if (mipLevelCount > 1) {
      try {
        let mw = w;
        let mh = h;
        let prevSrc = image;
        for (let lvl = 1; lvl < mipLevelCount; lvl++) {
          mw = Math.max(1, mw >> 1);
          mh = Math.max(1, mh >> 1);
          const cv = typeof OffscreenCanvas !== 'undefined'
            ? new OffscreenCanvas(mw, mh)
            : Object.assign(document.createElement('canvas'), { width: mw, height: mh });
          const ctx = cv.getContext('2d');
          if (!ctx) break;
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(prevSrc, 0, 0, mw, mh);
          this.device.queue.copyExternalImageToTexture(
            { source: cv },
            { texture, mipLevel: lvl },
            [mw, mh]
          );
          totalBytes += mw * mh * 4;
          prevSrc = cv;
        }
      } catch { }
    }
    texture._mipLevelCount = mipLevelCount;
    this._trackTextureAlloc(texture, totalBytes);
    return texture;
  },

  deleteTexture(texture) {
    if (!texture || texture._destroyed) return;
    texture._destroyed = true;
    this.allocatedTextures?.delete?.(texture);
    this._trackTextureFree(texture);
    this.materialBindGroupCache?.clear?.();
    if (this.disposed || this._deviceLost || !this.device || !Array.isArray(this._pendingDestroyTextures)) {
      try { texture.destroy(); } catch { }
    } else {
      this._pendingDestroyTextures.push(texture);
    }
  },

  _writeShadowUniforms(modelMatrix, viewProjMatrix) {
    const slot = this.drawSlotIndex;
    if (slot < this.maxDrawsCapacity) this.drawSlotIndex++;
    else this._growUniformsNextFrame = true;
    const clampedSlot = Math.min(slot, this.maxDrawsCapacity - 1);
    const byteOffset = clampedSlot * UNIFORM_STRIDE;
    const strideFloats = UNIFORM_STRIDE >>> 2;
    const useBatched = Boolean(this.uniformFrameStaging && this.uniformFrameStaging.length >= (clampedSlot + 1) * strideFloats);
    const uData = useBatched
      ? this.uniformFrameStaging.subarray(clampedSlot * strideFloats, clampedSlot * strideFloats + 176)
      : this.uniformStaging;
    uData.set(viewProjMatrix, 0);
    if (modelMatrix) uData.set(modelMatrix, 16);
    if (!useBatched) this.device.queue.writeBuffer(this.uniformBuffer, byteOffset, uData);
    return byteOffset;
  },

  _writeCommonUniforms(modelMatrix, viewProjMatrix, lighting, texture, mesh) {
    const slot = this.drawSlotIndex;
    if (slot < this.maxDrawsCapacity) this.drawSlotIndex++;
    else this._growUniformsNextFrame = true;
    const clampedSlot = Math.min(slot, this.maxDrawsCapacity - 1);
    const byteOffset = clampedSlot * UNIFORM_STRIDE;
    const strideFloats = UNIFORM_STRIDE >>> 2;
    const useBatched = Boolean(this.uniformFrameStaging && this.uniformFrameStaging.length >= (clampedSlot + 1) * strideFloats);
    const uData = useBatched
      ? this.uniformFrameStaging.subarray(clampedSlot * strideFloats, clampedSlot * strideFloats + 176)
      : this.uniformStaging;
    uData.set(viewProjMatrix, 0);
    if (modelMatrix) uData.set(modelMatrix, 16);

    uData[32] = lighting.sunDir[0];
    uData[33] = lighting.sunDir[1];
    uData[34] = lighting.sunDir[2];
    uData[35] = Number(lighting.ignoreFog || 0.0);

    uData[36] = lighting.sunColor[0];
    uData[37] = lighting.sunColor[1];
    uData[38] = lighting.sunColor[2];
    uData[39] = Number.isFinite(lighting.opacity) ? lighting.opacity : 1.0;

    uData[40] = lighting.ambientColor[0];
    uData[41] = lighting.ambientColor[1];
    uData[42] = lighting.ambientColor[2];
    uData[43] = Number(lighting.alphaTest || 0.0);

    uData[44] = lighting.fogColor[0];
    uData[45] = lighting.fogColor[1];
    uData[46] = lighting.fogColor[2];

    const isMatBundle = Boolean(
      texture &&
      typeof texture === 'object' &&
      ('diffuse' in texture || 'normal' in texture || 'specular' in texture || 'emissive' in texture || 'detail' in texture || 'detailArray' in texture)
    );
    const liveTex = (t) => (t && !t._destroyed ? t : null);
    const detailTex = isMatBundle ? liveTex(texture.detail) : null;
    const detailArrayTex = isMatBundle ? liveTex(texture.detailArray) : null;
    const detailParams = detailTex ? (texture.detailParams || [0.15, 0.15, 0]) : null;
    uData[47] = detailParams ? (Math.round(detailParams[2] || 0) * 100 + Math.min(99, Math.max(1e-4, detailParams[0]))) : 0.0;

    const diffuseTex = isMatBundle ? liveTex(texture.diffuse) : liveTex(texture);
    const normalTex = isMatBundle ? liveTex(texture.normal) : null;
    const specularTex = isMatBundle ? liveTex(texture.specular) : null;
    const emissiveTex = detailTex || (isMatBundle ? liveTex(texture.emissive) : null);
    const envCubeTex = (isMatBundle ? liveTex(texture.envCube) : null) || liveTex(lighting.envCubemap);

    const allowNorm = lighting.normalMapping !== false;
    const allowSpec = lighting.specularMapping !== false;
    const isWaterMat = /water/i.test(lighting.shaderName || texture?.shaderName || '');
    const isLowWater = isWaterMat && (lighting.waterQuality === 'LOW' || Number(lighting.waterQuality) === 0);
    uData[48] = lighting.fogDensity;
    uData[49] = diffuseTex ? 1.0 : 0.0;
    uData[50] = allowSpec ? (lighting.specularStrength ?? 0.28) : 0.0;
    uData[51] = lighting.shininess ?? 36.0;

    const camPos = lighting.cameraPos || [0.0, 25.0, 45.0];
    uData[52] = camPos[0];
    uData[53] = camPos[1];
    uData[54] = camPos[2];
    const cg = lighting.colorGrading || this._colorGrade || null;
    this._lastGamma = cg?.gamma ?? lighting.gamma ?? 2.2;
    uData[55] = this._lastGamma;

    uData[56] = allowNorm ? ((isMatBundle && Number.isFinite(texture.normalStrength)) ? texture.normalStrength : 0.85) : 0.0;
    const rawSpecGain = (isMatBundle && Number.isFinite(texture.specularGain)) ? texture.specularGain : 1.8;
    uData[57] = allowSpec ? (isLowWater ? rawSpecGain * 0.45 : rawSpecGain) : 0.0;
    const matEmissive = (isMatBundle && Number.isFinite(texture.emissiveStrength)) ? texture.emissiveStrength : 0.0;
    const lightEmissive = Number.isFinite(lighting.emissiveStrength) ? lighting.emissiveStrength : 0.0;
    const rawEm = matEmissive < 0.0 ? matEmissive : (lightEmissive < 0.0 ? lightEmissive : Math.max(matEmissive, lightEmissive));
    uData[58] = detailParams ? (detailParams[1] || detailParams[0]) : rawEm;
    uData[59] = Number(lighting.unlitMode || 0.0);

    uData[60] = (normalTex && allowNorm) ? 1.0 : 0.0;
    uData[61] = (specularTex && allowSpec) ? 1.0 : 0.0;
    uData[62] = (emissiveTex && !detailTex) ? 1.0 : 0.0;
    uData[63] = Number.isFinite(lighting.diffuseGain) ? lighting.diffuseGain : 1.0;

    const tintMaskTex = isMatBundle ? liveTex(texture.tintMask) : null;
    const hasSkinTint = Boolean(tintMaskTex && Array.isArray(texture?.tintSkin));
    const hasHairTint = Boolean(tintMaskTex && Array.isArray(texture?.tintHair));

    const variant = this.shaderVariantManager.getOrCreateVariant({
      shaderName: lighting.shaderName || texture?.shaderName || 'Illum',
      hasNormalMap: Boolean(normalTex),
      hasSpecularMap: Boolean(specularTex),
      hasEmissiveMap: Boolean(emissiveTex && !detailTex),
      unlitMode: Number(lighting.unlitMode || 0.0),
      alphaTest: Number(lighting.alphaTest || 0.0),
      transparent: lighting.depthWrite === false || Boolean(lighting.additive),
      hasSkinTint,
      hasHairTint,
      isTerrainArray: Boolean(detailArrayTex)
    });
    const ptLights = Array.isArray(lighting.pointLights) ? lighting.pointLights : [];
    const ptCount = Math.min(4, ptLights.length);
    uData[64] = Number(lighting.timeSec || 0.0);
    uData[65] = variant.shaderMode;
    uData[66] = ptCount;
    uData[67] = (mesh?.vertexStride === 48 || mesh?.vertexStride === 64) ? 1.0 : 0.0;

    for (let li = 0; li < 4; li++) {
      const pBase = 68 + li * 4;
      const cBase = 84 + li * 4;
      const pl = ptLights[li];
      if (pl && li < ptCount) {
        const pos = pl.pos || [0, 0, 0];
        const col = pl.color || [1, 0.85, 0.65];
        uData[pBase] = Number(pos[0] || 0);
        uData[pBase + 1] = Number(pos[1] || 0);
        uData[pBase + 2] = Number(pos[2] || 0);
        uData[pBase + 3] = Math.max(0.1, Number(pl.radius || 8.0));
        uData[cBase] = Number(col[0] ?? 1.0);
        uData[cBase + 1] = Number(col[1] ?? 0.85);
        uData[cBase + 2] = Number(col[2] ?? 0.65);
        uData[cBase + 3] = Math.max(0, Number(pl.intensity ?? 1.0));
      } else {
        uData[pBase] = uData[pBase + 1] = uData[pBase + 2] = uData[pBase + 3] = 0;
        uData[cBase] = uData[cBase + 1] = uData[cBase + 2] = uData[cBase + 3] = 0;
      }
    }

    const writeTint = (base, rgb, requireMask = true) => {
      const on = Boolean((!requireMask || tintMaskTex) && Array.isArray(rgb));
      uData[base] = on ? rgb[0] : 0.5;
      uData[base + 1] = on ? rgb[1] : 0.5;
      uData[base + 2] = on ? rgb[2] : 0.5;
      uData[base + 3] = on ? 1.0 : 0.0;
    };
    writeTint(100, isMatBundle ? texture.tintSkin : null, true);
    writeTint(104, isMatBundle ? texture.tintHair : null, true);
    const waterTintRgb = (variant.shaderMode === 1 || variant.shaderMode === 8)
      ? ((isMatBundle && Array.isArray(texture.waterTint)) ? texture.waterTint : (Array.isArray(lighting.waterTint) ? lighting.waterTint : null))
      : null;
    writeTint(108, waterTintRgb || (isMatBundle ? texture.tintDye : null), !waterTintRgb);

    if (this._shadowCascadeMat[0]) uData.set(this._shadowCascadeMat[0], 112);
    if (this._shadowCascadeMat[1]) uData.set(this._shadowCascadeMat[1], 128);
    uData[144] = this._shadowSplits[0];
    uData[145] = this._shadowSplits[1];
    uData[146] = (this._shadowsRenderedThisFrame && lighting.shadows !== false) ? 1.0 : 0.0;
    uData[147] = this._hdrActiveThisFrame ? 1.0 : 0.0;

    uData[148] = (normalTex && normalTex._isBc5) ? 1.0 : 0.0;
    uData[149] = (envCubeTex && envCubeTex._isCubemap) ? 1.0 : 0.0;
    uData[150] = (detailArrayTex && detailArrayTex._isArray) ? 1.0 : 0.0;
    uData[151] = detailArrayTex ? 1.0 : 0.0;

    const dScales = (isMatBundle && Array.isArray(texture.detailArrayScales)) ? texture.detailArrayScales : [0.15, 0.15];
    uData[152] = Number(dScales[0]) || 0.15;
    uData[153] = Number(dScales[1]) || 0.15;
    uData[154] = Number(detailArrayTex?._layerCount || 1);
    uData[155] = 0.0;

    uData[156] = cg?.brightness ?? 1.0;
    uData[157] = cg?.contrast ?? 1.0;
    uData[158] = cg?.saturation ?? 1.0;
    uData[159] = cg?.colorProfile ?? 0.0;
    uData[160] = cg?.colorTemp ?? 0.0;
    uData[161] = cg?.sharpness ?? 0.0;
    uData[162] = Number.isFinite(Number(lighting.fogStart)) ? Math.max(0.0, Number(lighting.fogStart)) : 0.0;
    uData[163] = Number.isFinite(Number(lighting.fogEnd)) ? Math.max(0.0, Number(lighting.fogEnd)) : 0.0;
    writeTint(164, isMatBundle ? texture.tintEye : null, true);
    writeTint(168, isMatBundle ? texture.tintLip : null, true);

    if (!useBatched) this.device.queue.writeBuffer(this.uniformBuffer, byteOffset, uData);
    return { byteOffset, diffuseTex, normalTex, specularTex, emissiveTex, tintMaskTex, envCubeTex, detailArrayTex };
  },

  _writeBonePaletteSlot(lighting) {
    const pal = lighting?.bonePalette;
    if (!pal || pal.length < 12 || !this.bonePaletteBuffer) return 0;
    const slot = this.boneSlotIndex;
    if (slot >= this.bonePaletteCapacity) {
      this._growBoneBufferNextFrame = true;
      return 0;
    }
    this.boneSlotIndex = slot + 1;
    const numBones = Math.min(128, Math.floor(pal.length / 12));
    const floatsToCopy = numBones * 12;
    const stagingStart = (slot * BONE_PALETTE_STRIDE) / 4;
    if (numBones < 128) {
      this.bonePaletteStaging.set(this.bonePaletteStaging.subarray(0, 1536), stagingStart);
    }
    this.bonePaletteStaging.set(pal.length === floatsToCopy ? pal : pal.subarray(0, floatsToCopy), stagingStart);
    return slot * BONE_PALETTE_STRIDE;
  },

  _flushFrameStagingBuffers() {
    if (!this.device?.queue) return 0;
    let writes = 0;
    const usedDraws = Math.min(this.drawSlotIndex || 0, this.maxDrawsCapacity || 0);
    if (usedDraws > 0 && this.uniformBuffer && this.uniformFrameStaging) {
      this.device.queue.writeBuffer(this.uniformBuffer, 0, this.uniformFrameStaging.buffer, 0, usedDraws * UNIFORM_STRIDE);
      writes++;
    }
    const usedInstFloats = this.instanceOffsetFloats || 0;
    if (usedInstFloats > 0 && this.instanceBuffer && this.instanceFrameStaging) {
      this.device.queue.writeBuffer(this.instanceBuffer, 0, this.instanceFrameStaging.buffer, 0, usedInstFloats * 4);
      writes++;
    }
    const usedBones = Math.min(this.boneSlotIndex || 1, this.bonePaletteCapacity || 1) - 1;
    if (usedBones > 0 && this.bonePaletteBuffer && this.bonePaletteStaging) {
      this.device.queue.writeBuffer(
        this.bonePaletteBuffer,
        BONE_PALETTE_STRIDE,
        this.bonePaletteStaging.buffer,
        BONE_PALETTE_STRIDE,
        usedBones * BONE_PALETTE_STRIDE
      );
      writes++;
    }
    this._lastFrameBufferWrites = writes;
    return writes;
  }
};
