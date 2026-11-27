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
   * Uploads raw decoded or block-compressed (BC1/BC2/BC3 / S3TC) texture bytes from
   * CryEngine WASM memory directly into WebGPU or WebGL 2 without DOM Image encoding.
   */
  createRawTexture({ width, height, bcFormat = 0, bcBytesPerRow = 0, bcData = null, rgbaData = null, clamp = false, generateMips = false }) {
    if (!width || !height) {
      throw new Error('createRawTexture() requires non-zero width and height');
    }

    if (this.device) {
      const gpuBcFormats = {
        2: { format: 'bc1-rgba-unorm', blockBytes: 8 },
        3: { format: 'bc2-rgba-unorm', blockBytes: 16 },
        4: { format: 'bc3-rgba-unorm', blockBytes: 16 }
      };
      const bcSpec = gpuBcFormats[bcFormat];
      const canUseBc = Boolean(
        bcSpec &&
        bcData &&
        bcData.byteLength > 0 &&
        this.capabilities?.textureCompressionBC
      );

      if (canUseBc) {
        const blocksW = Math.max(1, Math.ceil(width / 4));
        const blocksH = Math.max(1, Math.ceil(height / 4));
        const alignedWidth = Math.max(4, blocksW * 4);
        const alignedHeight = Math.max(4, blocksH * 4);
        const bpr = bcBytesPerRow || (blocksW * bcSpec.blockBytes);
        const expectedMin = bpr * blocksH;
        if (bcData.byteLength >= expectedMin) {
          try {
            const tex = this.device.createTexture({
              size: [alignedWidth, alignedHeight, 1],
              format: bcSpec.format,
              usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
            });
            this.device.queue.writeTexture(
              { texture: tex },
              bcData,
              { offset: 0, bytesPerRow: bpr, rowsPerImage: blocksH },
              [alignedWidth, alignedHeight, 1]
            );
            tex._clampUv = Boolean(clamp);
            tex._cachedView = tex.createView();
            this._trackTextureAlloc(tex, bpr * blocksH);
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
      // WebGPU has no generateMipmap(); build the chain on the CPU (2x2 box filter) when asked,
      // e.g. for tiled terrain detail textures that would otherwise shimmer at distance.
      const mipLevels = generateMips ? buildRgbaMipChain(rgbaData, width, height) : [{ data: rgbaData, w: width, h: height }];
      const tex = this.device.createTexture({
        size: [width, height, 1],
        mipLevelCount: mipLevels.length,
        format: 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
      });
      mipLevels.forEach((lvl, mipLevel) => {
        this.device.queue.writeTexture(
          { texture: tex, mipLevel },
          lvl.data,
          { offset: 0, bytesPerRow: lvl.w * 4, rowsPerImage: lvl.h },
          [lvl.w, lvl.h, 1]
        );
      });
      tex._clampUv = Boolean(clamp);
      tex._cachedView = tex.createView();
      this._trackTextureAlloc(tex, width * height * 4);
      if (this.allocatedTextures) this.allocatedTextures.add(tex);
      return tex;
    }

    if (this.gl) {
      const gl = this.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      const wrapMode = clamp ? gl.CLAMP_TO_EDGE : gl.REPEAT;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapMode);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapMode);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

      const s3tc = this.extS3tc || (typeof gl.getExtension === 'function'
        ? (gl.getExtension('WEBGL_compressed_texture_s3tc') || gl.getExtension('WEBKIT_WEBGL_compressed_texture_s3tc'))
        : null);
      const glBcFormats = s3tc ? {
        2: s3tc.COMPRESSED_RGBA_S3TC_DXT1_EXT,
        3: s3tc.COMPRESSED_RGBA_S3TC_DXT3_EXT,
        4: s3tc.COMPRESSED_RGBA_S3TC_DXT5_EXT
      } : null;

      let uploaded = false;
      if (glBcFormats && glBcFormats[bcFormat] && bcData && bcData.byteLength > 0 && typeof gl.compressedTexImage2D === 'function') {
        try {
          gl.compressedTexImage2D(gl.TEXTURE_2D, 0, glBcFormats[bcFormat], width, height, 0, bcData);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          uploaded = true;
        } catch (s3tcErr) {
          console.warn('[RAL] WebGL2 S3TC upload fallback to RGBA8:', s3tcErr?.message || s3tcErr);
        }
      }

      if (!uploaded) {
        if (!rgbaData || rgbaData.byteLength < width * height * 4) {
          throw new Error('createRawTexture() missing RGBA8 fallback data for WebGL2');
        }
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgbaData);
        if (typeof gl.generateMipmap === 'function') {
          gl.generateMipmap(gl.TEXTURE_2D);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        } else {
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        }
      }

      if (this.extAnisotropic && this.maxAnisotropy > 1) {
        gl.texParameterf(gl.TEXTURE_2D, this.extAnisotropic.TEXTURE_MAX_ANISOTROPY_EXT, this.maxAnisotropy);
      }
      if (this.allocatedTextures) this.allocatedTextures.add(tex);
      this._trackTextureAlloc(tex, uploaded ? bcData.byteLength : (width * height * 4));
      return tex;
    }

    throw new Error('createRawTexture() called without initialized WebGPU device or WebGL2 context');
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
