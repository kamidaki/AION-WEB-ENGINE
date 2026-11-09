// public/js/ral/RAL.js
// Render Abstraction Layer (RAL) — Unified Multi-Backend Contract
// Supports exclusively WebGPU (Priority 1) and WebGL 2 (Functional Fallback 2).
// WebGL 1 has been completely removed per AAA+ Graphics Engine Directive.

export const BackendType = {
  WEBGPU: 'WebGPU',
  WEBGL2: 'WebGL 2'
};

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

  updateLiveTexture(image) {
    return this.createTexture(image);
  }

  deleteTexture(texture) {
    // Default no-op for backends without explicit texture disposal
  }

  beginFrame(clearColor, depth) {
    throw new Error('beginFrame() not implemented');
  }

  drawIndexed(mesh, modelMatrix, viewProjMatrix, lighting, texture) {
    throw new Error('drawIndexed() not implemented');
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
