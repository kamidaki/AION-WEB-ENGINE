// public/js/ral/RAL.js
// Render Abstraction Layer (RAL) — Unified Multi-Backend Contract
// Supports exclusively WebGPU (Priority 1) and WebGL 2 (Functional Fallback 2).
// WebGL 1 has been completely removed per AAA+ Graphics Engine Directive.

export const BackendType = {
  WEBGPU: 'WebGPU',
  WEBGL2: 'WebGL 2'
};

/** Full RGBA8 mip chain (level 0 = source) using a 2x2 box filter; odd edges clamp. */
export function buildRgbaMipChain(rgba, width, height) {
  const levels = [{ data: rgba, w: width, h: height }];
  let src = rgba, w = width, h = height;
  while (w > 1 || h > 1) {
    const nw = Math.max(1, w >> 1), nh = Math.max(1, h >> 1);
    const dst = new Uint8Array(nw * nh * 4);
    for (let y = 0; y < nh; y++) {
      const y0 = Math.min(h - 1, y * 2), y1 = Math.min(h - 1, y * 2 + 1);
      for (let x = 0; x < nw; x++) {
        const x0 = Math.min(w - 1, x * 2), x1 = Math.min(w - 1, x * 2 + 1);
        const a = (y0 * w + x0) * 4, b = (y0 * w + x1) * 4, c = (y1 * w + x0) * 4, d = (y1 * w + x1) * 4;
        const o = (y * nw + x) * 4;
        for (let k = 0; k < 4; k++) dst[o + k] = (src[a + k] + src[b + k] + src[c + k] + src[d + k] + 2) >> 2;
      }
    }
    levels.push({ data: dst, w: nw, h: nh });
    src = dst; w = nw; h = nh;
  }
  return levels;
}

export class IRenderBackend {
  constructor(canvas) {
    this.canvas = canvas;
    this.type = 'UNKNOWN';
    this.device = null;
    this.gl = null;
    this.disposed = false;
    this.capabilities = {
      backend: 'UNKNOWN',
      anisotropicFiltering: false,
      maxAnisotropy: 1,
      textureCompressionS3TC: false,
      textureCompressionBC: false,
      hdrSupported: false,
      floatRenderTargets: false,
      msaaSamples: 1,
      depthBufferBits: 24,
      colorSpace: 'srgb',
      toneMapping: 'ACES Filmic',
      shadowMapping: true,
      shadowResolution: 4096,
      ambientOcclusion: true,
      normalMapping: true,
      specularMapping: true,
      mipmaps: true,
      alphaBlending: true,
      unsupportedFeatures: []
    };
    this.resourceStats = {
      geometryBytes: 0,
      textureBytes: 0,
      uniformBufferBytes: 0,
      activeBuffers: 0,
      activeTextures: 0,
      loadedResources: 0,
      unloadedResources: 0
    };
    this._bufferByteSizes = new WeakMap();
    this._textureByteSizes = new WeakMap();
  }

  _trackBufferAlloc(buffer, byteLength) {
    if (!buffer || this._bufferByteSizes.has(buffer)) return;
    const sz = Math.max(0, Number(byteLength) || 0);
    this._bufferByteSizes.set(buffer, sz);
    this.resourceStats.geometryBytes += sz;
    this.resourceStats.activeBuffers++;
    this.resourceStats.loadedResources++;
  }

  _trackBufferFree(buffer) {
    if (!buffer || !this._bufferByteSizes.has(buffer)) return;
    const sz = this._bufferByteSizes.get(buffer) || 0;
    this._bufferByteSizes.delete(buffer);
    this.resourceStats.geometryBytes = Math.max(0, this.resourceStats.geometryBytes - sz);
    this.resourceStats.activeBuffers = Math.max(0, this.resourceStats.activeBuffers - 1);
    this.resourceStats.unloadedResources++;
  }

  _trackTextureAlloc(texture, byteLength) {
    if (!texture || this._textureByteSizes.has(texture)) return;
    const sz = Math.max(0, Number(byteLength) || 0);
    this._textureByteSizes.set(texture, sz);
    this.resourceStats.textureBytes += sz;
    this.resourceStats.activeTextures++;
    this.resourceStats.loadedResources++;
  }

  _trackTextureFree(texture) {
    if (!texture || !this._textureByteSizes.has(texture)) return;
    const sz = this._textureByteSizes.get(texture) || 0;
    this._textureByteSizes.delete(texture);
    this.resourceStats.textureBytes = Math.max(0, this.resourceStats.textureBytes - sz);
    this.resourceStats.activeTextures = Math.max(0, this.resourceStats.activeTextures - 1);
    this.resourceStats.unloadedResources++;
  }

  getResourceStats() {
    return {
      ...this.resourceStats,
      totalVramBytes: this.resourceStats.geometryBytes + this.resourceStats.textureBytes + this.resourceStats.uniformBufferBytes,
      shaderStats: typeof this.shaderVariantManager?.getStats === 'function'
        ? this.shaderVariantManager.getStats()
        : null
    };
  }

  async initialize() {
    throw new Error('initialize() must be implemented by backend.');
  }

  createBuffer(type, data, usage) {
    throw new Error('createBuffer() not implemented');
  }

  createTexture(image) {
    throw new Error('createTexture() not implemented');
  }

  /**
   * Uploads raw decoded or block-compressed (BC1-BC5 / S3TC / RGTC) 2D or Cubemap textures
   * with full native mip chains directly into WebGPU or WebGL 2.
   */
  createRawTexture({
    width,
    height,
    bcFormat = 0,
    bcBytesPerRow = 0,
    bcData = null,
    bcAllData = null,
    rgbaData = null,
    rgbaAllData = null,
    mipCount = 1,
    validMipCount = 1,
    isCubemap = false,
    faceCount = 1,
    levels = null,
    clamp = false,
    generateMips = true,
    noMips = false,
    filterNearest = false
  }) {
    if (!width || !height) {
      throw new Error('createRawTexture() requires non-zero width and height');
    }

    const faces = (isCubemap && faceCount === 6) ? 6 : 1;

    if (this.device) {
      const gpuBcFormats = {
        2: { format: 'bc1-rgba-unorm', blockBytes: 8 },
        3: { format: 'bc2-rgba-unorm', blockBytes: 16 },
        4: { format: 'bc3-rgba-unorm', blockBytes: 16 },
        5: { format: 'bc4-r-unorm', blockBytes: 8 },
        6: { format: 'bc5-rg-unorm', blockBytes: 16 }
      };
      const bcSpec = gpuBcFormats[bcFormat];
      const compressedPayload = (bcAllData && bcAllData.byteLength > 0) ? bcAllData : bcData;
      const canUseBc = Boolean(
        bcSpec &&
        compressedPayload &&
        compressedPayload.byteLength > 0 &&
        this.capabilities?.textureCompressionBC
      );

      if (canUseBc) {
        const blocksW = Math.max(1, Math.ceil(width / 4));
        const blocksH = Math.max(1, Math.ceil(height / 4));
        const alignedWidth = Math.max(4, blocksW * 4);
        const alignedHeight = Math.max(4, blocksH * 4);
        const bpr = bcBytesPerRow || (blocksW * bcSpec.blockBytes);
        const expectedMin = bpr * blocksH;
        const canMultiMip = Boolean(
          Array.isArray(levels) &&
          validMipCount > 1 &&
          (width % 4 === 0) &&
          (height % 4 === 0) &&
          bcAllData
        );

        if (compressedPayload.byteLength >= expectedMin) {
          try {
            const mipLevelsOut = canMultiMip ? Math.max(1, validMipCount) : 1;
            const tex = this.device.createTexture({
              size: [alignedWidth, alignedHeight, faces],
              mipLevelCount: mipLevelsOut,
              format: bcSpec.format,
              usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
            });
            let totalTracked = 0;
            if (canMultiMip) {
              for (const lvl of levels) {
                if (lvl.mip >= mipLevelsOut || lvl.face >= faces) continue;
                const slice = bcAllData.subarray(lvl.offset, lvl.offset + lvl.byteSize);
                if (slice.byteLength < lvl.byteSize) continue;
                const mbw = Math.max(1, Math.ceil(lvl.width / 4));
                const mbh = Math.max(1, Math.ceil(lvl.height / 4));
                this.device.queue.writeTexture(
                  { texture: tex, mipLevel: lvl.mip, origin: [0, 0, lvl.face] },
                  slice,
                  { offset: 0, bytesPerRow: lvl.bytesPerRow || (mbw * bcSpec.blockBytes), rowsPerImage: mbh },
                  [Math.max(4, mbw * 4), Math.max(4, mbh * 4), 1]
                );
                totalTracked += slice.byteLength;
              }
            } else {
              const lvl0Data = bcData || compressedPayload;
              this.device.queue.writeTexture(
                { texture: tex },
                lvl0Data,
                { offset: 0, bytesPerRow: bpr, rowsPerImage: blocksH },
                [alignedWidth, alignedHeight, 1]
              );
              totalTracked = bpr * blocksH;
            }
            tex._clampUv = Boolean(clamp);
            tex._isCubemap = faces === 6;
            tex._isBc5 = bcFormat === 6;
            tex._mipLevelCount = mipLevelsOut;
            tex._cachedView = tex.createView(faces === 6 ? { dimension: 'cube' } : undefined);
            this._trackTextureAlloc(tex, totalTracked);
            if (this.allocatedTextures) this.allocatedTextures.add(tex);
            return tex;
          } catch (bcErr) {
            console.warn('[RAL] WebGPU BC upload fallback to RGBA8:', bcErr?.message || bcErr);
          }
        }
      }

      if (!rgbaData || rgbaData.byteLength < width * height * 4) {
        throw new Error('createRawTexture() missing RGBA8 fallback data');
      }
      const hasNativeRgbaMips = Boolean(!noMips && Array.isArray(levels) && validMipCount > 1 && rgbaAllData);
      const wantGenMips = !noMips && generateMips !== false && faces === 1 && width > 4 && height > 4 && !filterNearest;
      const mipLevels = hasNativeRgbaMips
        ? null
        : (wantGenMips ? buildRgbaMipChain(rgbaData, width, height) : [{ data: rgbaData, w: width, h: height }]);
      const mipLevelCount = hasNativeRgbaMips ? Math.max(1, validMipCount) : mipLevels.length;
      const tex = this.device.createTexture({
        size: [width, height, faces],
        mipLevelCount,
        format: 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
      });
      let totalRgbaTracked = 0;
      if (hasNativeRgbaMips) {
        for (const lvl of levels) {
          if (lvl.mip >= mipLevelCount || lvl.face >= faces || !lvl.rgbaByteSize) continue;
          const slice = rgbaAllData.subarray(lvl.rgbaOffset, lvl.rgbaOffset + lvl.rgbaByteSize);
          this.device.queue.writeTexture(
            { texture: tex, mipLevel: lvl.mip, origin: [0, 0, lvl.face] },
            slice,
            { offset: 0, bytesPerRow: lvl.width * 4, rowsPerImage: lvl.height },
            [lvl.width, lvl.height, 1]
          );
          totalRgbaTracked += slice.byteLength;
        }
      } else {
        mipLevels.forEach((lvl, mipLevel) => {
          this.device.queue.writeTexture(
            { texture: tex, mipLevel },
            lvl.data,
            { offset: 0, bytesPerRow: lvl.w * 4, rowsPerImage: lvl.h },
            [lvl.w, lvl.h, 1]
          );
          totalRgbaTracked += lvl.data.byteLength;
        });
      }
      tex._clampUv = Boolean(clamp);
      tex._filterNearest = Boolean(filterNearest);
      tex._isCubemap = faces === 6;
      tex._isBc5 = false;
      tex._mipLevelCount = mipLevelCount;
      tex._cachedView = tex.createView(faces === 6 ? { dimension: 'cube' } : undefined);
      this._trackTextureAlloc(tex, totalRgbaTracked || (width * height * 4));
      if (this.allocatedTextures) this.allocatedTextures.add(tex);
      return tex;
    }

    if (this.gl) {
      const gl = this.gl;
      const tex = gl.createTexture();
      const target = (faces === 6 && gl.TEXTURE_CUBE_MAP) ? gl.TEXTURE_CUBE_MAP : gl.TEXTURE_2D;
      gl.bindTexture(target, tex);
      const wrapMode = clamp ? gl.CLAMP_TO_EDGE : gl.REPEAT;
      gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrapMode);
      gl.texParameteri(target, gl.TEXTURE_WRAP_T, wrapMode);
      if (faces === 6 && gl.TEXTURE_WRAP_R) gl.texParameteri(target, gl.TEXTURE_WRAP_R, wrapMode);
      gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filterNearest ? gl.NEAREST : gl.LINEAR);

      const s3tc = this.extS3tc || (typeof gl.getExtension === 'function'
        ? (gl.getExtension('WEBGL_compressed_texture_s3tc') || gl.getExtension('WEBKIT_WEBGL_compressed_texture_s3tc'))
        : null);
      const rgtc = this.extRgtc || (typeof gl.getExtension === 'function'
        ? gl.getExtension('EXT_texture_compression_rgtc')
        : null);
      const glBcFormats = {
        2: s3tc?.COMPRESSED_RGBA_S3TC_DXT1_EXT || 0,
        3: s3tc?.COMPRESSED_RGBA_S3TC_DXT3_EXT || 0,
        4: s3tc?.COMPRESSED_RGBA_S3TC_DXT5_EXT || 0,
        5: rgtc?.COMPRESSED_RED_RGTC1_EXT || 0,
        6: rgtc?.COMPRESSED_RED_GREEN_RGTC2_EXT || 0
      };

      let uploaded = false;
      let uploadedBytes = 0;
      const glFmt = glBcFormats[bcFormat] || 0;
      const hasMultiMips = Boolean(Array.isArray(levels) && levels.length > 0 && bcAllData && validMipCount > 1);
      if (glFmt && (bcData?.byteLength > 0 || hasMultiMips) && typeof gl.compressedTexImage2D === 'function') {
        try {
          if (hasMultiMips) {
            let maxLvl = 0;
            for (const lvl of levels) {
              if (lvl.face >= faces) continue;
              const uploadTarget = (faces === 6 && gl.TEXTURE_CUBE_MAP_POSITIVE_X)
                ? (gl.TEXTURE_CUBE_MAP_POSITIVE_X + lvl.face)
                : gl.TEXTURE_2D;
              const slice = bcAllData.subarray(lvl.offset, lvl.offset + lvl.byteSize);
              gl.compressedTexImage2D(uploadTarget, lvl.mip, glFmt, lvl.width, lvl.height, 0, slice);
              uploadedBytes += slice.byteLength;
              if (lvl.mip > maxLvl) maxLvl = lvl.mip;
            }
            if (gl.TEXTURE_MAX_LEVEL) gl.texParameteri(target, gl.TEXTURE_MAX_LEVEL, maxLvl);
            gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, (maxLvl > 0 && gl.LINEAR_MIPMAP_LINEAR) ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
          } else {
            const uploadTarget = (faces === 6 && gl.TEXTURE_CUBE_MAP_POSITIVE_X) ? gl.TEXTURE_CUBE_MAP_POSITIVE_X : gl.TEXTURE_2D;
            gl.compressedTexImage2D(uploadTarget, 0, glFmt, width, height, 0, bcData);
            uploadedBytes = bcData.byteLength;
            if (gl.TEXTURE_MAX_LEVEL) gl.texParameteri(target, gl.TEXTURE_MAX_LEVEL, 0);
            gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          }
          uploaded = true;
          tex._isBc5 = bcFormat === 6;
        } catch (s3tcErr) {
          console.warn('[RAL] WebGL2 compressed texture upload fallback to RGBA8:', s3tcErr?.message || s3tcErr);
        }
      }

      if (!uploaded) {
        if (!rgbaData || rgbaData.byteLength < width * height * 4) {
          throw new Error('createRawTexture() missing RGBA8 fallback data for WebGL2');
        }
        if (faces === 6 && Array.isArray(levels) && rgbaAllData && gl.TEXTURE_CUBE_MAP_POSITIVE_X) {
          let maxLvl = 0;
          for (const lvl of levels) {
            if (!lvl.rgbaByteSize || lvl.face >= 6) continue;
            const slice = rgbaAllData.subarray(lvl.rgbaOffset, lvl.rgbaOffset + lvl.rgbaByteSize);
            gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + lvl.face, lvl.mip, gl.RGBA, lvl.width, lvl.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, slice);
            uploadedBytes += slice.byteLength;
            if (lvl.mip > maxLvl) maxLvl = lvl.mip;
          }
          if (gl.TEXTURE_MAX_LEVEL) gl.texParameteri(target, gl.TEXTURE_MAX_LEVEL, maxLvl);
          gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, (maxLvl > 0 && gl.LINEAR_MIPMAP_LINEAR) ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
        } else {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgbaData);
          uploadedBytes = width * height * 4;
          if (!noMips && !filterNearest && generateMips !== false && width > 4 && height > 4 && typeof gl.generateMipmap === 'function') {
            gl.generateMipmap(gl.TEXTURE_2D);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
          } else {
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filterNearest ? gl.NEAREST : gl.LINEAR);
          }
        }
        tex._isBc5 = false;
      }

      tex._isCubemap = faces === 6;
      tex._filterNearest = Boolean(filterNearest);
      if (this.extAnisotropic && this.maxAnisotropy > 1 && target === gl.TEXTURE_2D && !filterNearest) {
        gl.texParameterf(gl.TEXTURE_2D, this.extAnisotropic.TEXTURE_MAX_ANISOTROPY_EXT, this.maxAnisotropy);
      }
      if (this.allocatedTextures) this.allocatedTextures.add(tex);
      this._trackTextureAlloc(tex, uploadedBytes || (width * height * 4));
      return tex;
    }

    throw new Error('createRawTexture() called without initialized WebGPU device or WebGL2 context');
  }

  /**
   * Creates a 2D Texture Array (with mipmaps) from uniform-size RGBA8 layers for smooth terrain splatting.
   */
  createTextureArray(layerRgbas, width, height) {
    if (!Array.isArray(layerRgbas) || layerRgbas.length === 0 || !width || !height) return null;
    const layers = layerRgbas.length;
    if (this.device) {
      const chains = layerRgbas.map((rgba) => buildRgbaMipChain(rgba, width, height));
      const mipLevelCount = chains[0].length;
      const tex = this.device.createTexture({
        size: [width, height, layers],
        mipLevelCount,
        format: 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
      });
      let total = 0;
      for (let li = 0; li < layers; li++) {
        const ch = chains[li];
        for (let m = 0; m < mipLevelCount; m++) {
          const lvl = ch[m];
          this.device.queue.writeTexture(
            { texture: tex, mipLevel: m, origin: [0, 0, li] },
            lvl.data,
            { offset: 0, bytesPerRow: lvl.w * 4, rowsPerImage: lvl.h },
            [lvl.w, lvl.h, 1]
          );
          total += lvl.data.byteLength;
        }
      }
      tex._isArray = true;
      tex._layerCount = layers;
      tex._cachedView = tex.createView({ dimension: '2d-array', arrayLayerCount: layers });
      this._trackTextureAlloc(tex, total);
      if (this.allocatedTextures) this.allocatedTextures.add(tex);
      return tex;
    }
    if (this.gl && this.gl.TEXTURE_2D_ARRAY) {
      const gl = this.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
      const mips = Math.max(1, Math.floor(Math.log2(Math.max(width, height))) + 1);
      if (typeof gl.texStorage3D === 'function') {
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY, mips, gl.RGBA8 || gl.RGBA, width, height, layers);
        for (let li = 0; li < layers; li++) {
          gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, li, width, height, 1, gl.RGBA, gl.UNSIGNED_BYTE, layerRgbas[li]);
        }
      } else {
        const packed = new Uint8Array(width * height * 4 * layers);
        for (let li = 0; li < layers; li++) packed.set(layerRgbas[li], li * width * height * 4);
        gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA, width, height, layers, 0, gl.RGBA, gl.UNSIGNED_BYTE, packed);
      }
      if (typeof gl.generateMipmap === 'function') gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR || gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
      if (this.extAnisotropic && this.maxAnisotropy > 1) {
        gl.texParameterf(gl.TEXTURE_2D_ARRAY, this.extAnisotropic.TEXTURE_MAX_ANISOTROPY_EXT, this.maxAnisotropy);
      }
      tex._isArray = true;
      tex._layerCount = layers;
      if (this.allocatedTextures) this.allocatedTextures.add(tex);
      this._trackTextureAlloc(tex, width * height * 4 * layers);
      return tex;
    }
    return null;
  }

  deleteTexture(texture) {
    // Default no-op for backends without explicit texture disposal
  }

  deleteBuffer(_bufferOrMesh) {
    // Default no-op for backends without explicit buffer disposal
  }

  beginFrame(clearColor, depth) {
    throw new Error('beginFrame() not implemented');
  }

  drawIndexed(mesh, modelMatrix, viewProjMatrix, lighting, texture, _submeshRange = null) {
    throw new Error('drawIndexed() not implemented');
  }

  drawMeshInstanced(mesh, instanceMatrices, instanceCount, viewProjMatrix, lighting, texture, submeshRange = null) {
    const count = Math.max(0, instanceCount | 0);
    for (let i = 0; i < count; i++) {
      const slice = instanceMatrices.subarray(i * 16, (i + 1) * 16);
      this.drawIndexed(mesh, slice, viewProjMatrix, lighting, texture, submeshRange);
    }
  }

  endFrame() {
    throw new Error('endFrame() not implemented');
  }

  resize(width, height) {
    // Default no-op
  }

  getCapabilityReport() {
    return {
      ...this.capabilities,
      backend: this.type,
      features: {
        ...this.capabilities,
        normalPerturbation: Boolean(this.capabilities.normalMapping),
        specularLighting: Boolean(this.capabilities.specularMapping),
        gammaCorrection: 'sRGB (1/2.2)',
        toneMapping: this.capabilities.toneMapping || 'ACES Filmic'
      },
      unsupportedFeatures: [...(this.capabilities.unsupportedFeatures || [])]
    };
  }

  dispose() {
    this.disposed = true;
  }
}

/**
 * Probes browser and hardware capabilities for WebGPU (Priority) and WebGL 2 (Fallback).
 * Explicitly identifies any unsupported hardware/API features.
 */
export async function detectCapabilities() {
  const hdrDisplay = typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(dynamic-range: high)').matches
    : false;

  const caps = {
    webgpuAvailable: false,
    webgl2Available: false,
    supportedBackends: [BackendType.WEBGPU, BackendType.WEBGL2],
    recommendedBackend: BackendType.WEBGL2,
    adapterInfo: 'Generic Hardware',
    maxTextureSize: 4096,
    maxAnisotropy: 1,
    hdrSupported: hdrDisplay,
    textureCompressionBC: false,
    textureCompressionS3TC: false,
    unsupportedFeatures: [],
    details: {
      mipmaps: true,
      anisotropicFiltering: false,
      normalMaps: true,
      specularMaps: true,
      shadowMapping: true,
      shadowResolution: 4096,
      ambientOcclusion: true,
      gammaCorrection: true,
      colorSpace: 'srgb',
      toneMapping: 'ACES Filmic',
      hdr: hdrDisplay,
      alphaBlending: true,
      depthBuffer: 'depth24plus',
      antiAliasing: 'MSAA / Subpixel',
      postProcessing: true
    }
  };

  // 1. Probe WebGPU (Primary Renderer)
  if (typeof navigator !== 'undefined' && 'gpu' in navigator && navigator.gpu) {
    try {
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (adapter) {
        caps.webgpuAvailable = true;
        caps.recommendedBackend = BackendType.WEBGPU;
        if (adapter.info) {
          caps.adapterInfo = `${adapter.info.vendor || ''} ${adapter.info.architecture || adapter.info.device || ''}`.trim() || 'WebGPU Compatible Adapter';
        } else {
          caps.adapterInfo = 'WebGPU Native Adapter';
        }
        caps.maxTextureSize = adapter.limits?.maxTextureDimension2D || 8192;
        caps.maxAnisotropy = 16;
        caps.details.anisotropicFiltering = true;
        if (adapter.features) {
          caps.textureCompressionBC = adapter.features.has('texture-compression-bc');
        }
        if (!caps.textureCompressionBC) {
          caps.unsupportedFeatures.push('texture-compression-bc');
        }
      }
    } catch (e) {
      console.warn('WebGPU probe failed:', e);
    }
  } else {
    caps.unsupportedFeatures.push('navigator.gpu (WebGPU API)');
  }

  // 2. Probe WebGL 2 (Functional Fallback)
  if (typeof document !== 'undefined' && document.createElement) {
    const testCanvas = document.createElement('canvas');
    try {
      const gl2 = testCanvas.getContext('webgl2');
      if (gl2) {
        caps.webgl2Available = true;
        if (!caps.webgpuAvailable) {
          caps.recommendedBackend = BackendType.WEBGL2;
        }
        caps.maxTextureSize = Math.max(caps.maxTextureSize, gl2.getParameter(gl2.MAX_TEXTURE_SIZE) || 4096);
        const dbg = gl2.getExtension('WEBGL_debug_renderer_info');
        if (dbg && !caps.webgpuAvailable) {
          caps.adapterInfo = gl2.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
        }
        const extAniso = gl2.getExtension('EXT_texture_filter_anisotropic') ||
                         gl2.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
        if (extAniso) {
          caps.maxAnisotropy = Math.max(caps.maxAnisotropy, gl2.getParameter(extAniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 16);
          caps.details.anisotropicFiltering = true;
        } else if (!caps.webgpuAvailable) {
          caps.unsupportedFeatures.push('EXT_texture_filter_anisotropic');
        }
        const extS3tc = gl2.getExtension('WEBGL_compressed_texture_s3tc') ||
                        gl2.getExtension('WEBKIT_WEBGL_compressed_texture_s3tc');
        caps.textureCompressionS3TC = Boolean(extS3tc);
        if (!extS3tc && !caps.textureCompressionBC) {
          caps.unsupportedFeatures.push('WEBGL_compressed_texture_s3tc');
        }
      } else {
        caps.unsupportedFeatures.push('WebGL2RenderingContext');
      }
    } catch (e) {
      caps.unsupportedFeatures.push('WebGL2RenderingContext');
    }
  }

  if (!caps.hdrSupported) {
    caps.unsupportedFeatures.push('HDR Display Output (dynamic-range: high)');
  }

  return caps;
}
