// public/js/ral/RAL.js
// Render Abstraction Layer (RAL) — Unified Multi-Backend Contract
// Supports WebGPU, WebGL2, and WebGL1 fallbacks.

export const BackendType = {
  WEBGPU: 'WebGPU',
  WEBGL2: 'WebGL 2',
  WEBGL1: 'WebGL 1 (Legacy)'
};

export class IRenderBackend {
  constructor(canvas) {
    this.canvas = canvas;
    this.type = 'UNKNOWN';
    this.device = null;
    this.gl = null;
    this.disposed = false;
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

  dispose() {
    this.disposed = true;
  }
}

/**
 * Probes browser and hardware capabilities for WebGPU, WebGL2, WebGL1.
 */
export async function detectCapabilities() {
  const caps = {
    webgpuAvailable: false,
    webgl2Available: false,
    webgl1Available: false,
    recommendedBackend: BackendType.WEBGL2,
    adapterInfo: 'Generic Hardware',
    maxTextureSize: 2048,
    details: {}
  };

  // 1. Probe WebGPU
  if (typeof navigator !== 'undefined' && 'gpu' in navigator && navigator.gpu) {
    try {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) {
        caps.webgpuAvailable = true;
        caps.recommendedBackend = BackendType.WEBGPU;
        if (adapter.info) {
          caps.adapterInfo = `${adapter.info.vendor || ''} ${adapter.info.architecture || adapter.info.device || ''}`.trim() || 'WebGPU Compatible Adapter';
        } else {
          caps.adapterInfo = 'WebGPU Native Adapter';
        }
        caps.maxTextureSize = adapter.limits?.maxTextureDimension2D || 8192;
      }
    } catch (e) {
      console.warn('WebGPU probe failed:', e);
    }
  }

  // 2. Probe WebGL 2 & 1
  if (typeof document !== 'undefined' && document.createElement) {
    const testCanvas = document.createElement('canvas');
    try {
      const gl2 = testCanvas.getContext('webgl2');
      if (gl2) {
        caps.webgl2Available = true;
        if (!caps.webgpuAvailable) {
          caps.recommendedBackend = BackendType.WEBGL2;
        }
        caps.maxTextureSize = gl2.getParameter(gl2.MAX_TEXTURE_SIZE);
        const dbg = gl2.getExtension('WEBGL_debug_renderer_info');
        if (dbg) {
          caps.adapterInfo = gl2.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
        }
      }
    } catch (e) {}

    try {
      const gl1 = testCanvas.getContext('webgl') || testCanvas.getContext('experimental-webgl');
      if (gl1) {
        caps.webgl1Available = true;
        if (!caps.webgpuAvailable && !caps.webgl2Available) {
          caps.recommendedBackend = BackendType.WEBGL1;
        }
      }
    } catch (e) {}
  }

  return caps;
}
