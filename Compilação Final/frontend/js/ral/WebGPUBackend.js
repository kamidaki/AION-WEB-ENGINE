// frontend/js/ral/WebGPUBackend.js
// Native WebGPU Render Backend Facade — delegates WGSL shaders to shaders/WebGPUShaders.js,
// pipelines to webgpu/WebGPUPipelines.js, and GPU resource/uniform buffers to webgpu/WebGPUResources.js.

import { IRenderBackend, BackendType } from './RAL.js';
import { ShaderVariantManager } from './ShaderVariantManager.js';
import {
  WGSL_SHADER,
  WGSL_POST_SHADER,
  INITIAL_SKIN_SLOTS,
  INITIAL_DRAW_CAPACITY,
  INITIAL_INSTANCE_MATRICES,
  SHADOW_RES
} from './shaders/WebGPUShaders.js';
import { webgpuPipelineMethods } from './webgpu/WebGPUPipelines.js';
import { webgpuResourceMethods } from './webgpu/WebGPUResources.js';

export class WebGPUBackend extends IRenderBackend {
  constructor(canvas) {
    super(canvas);
    this.type = BackendType.WEBGPU;
    this.shaderVariantManager = new ShaderVariantManager();
    this.context = null;
    this.device = null;
    this.adapter = null;
    this.pipelines = {};
    this.postPipelines = null;
    this.uniformBgl = null;
    this.materialBgl = null;
    this.shadowBgl = null;
    this.pipelineLayout = null;
    this.shadowPipelineLayout = null;
    this.postBgl = null;
    this.depthTexture = null;
    this.depthView = null;
    this.hdrMsaaTex = null;
    this.hdrMsaaView = null;
    this.depthMsaaTex = null;
    this.depthMsaaView = null;
    this.hdrResolveTex = null;
    this.hdrResolveView = null;
    this.bloomTargets = [];
    this._postBindGroups = null;
    this._postUniformStaging = new Float32Array(12);
    this.postUniformBuffer = null;
    this.shadowDepthTex = null;
    this.shadowLayerViews = [];
    this.shadowArrayView = null;
    this.shadowCmpSampler = null;
    this.shadowBindGroup = null;
    this.defaultSampler = null;
    this.clampSampler = null;
    this.linearPostSampler = null;
    this.dummyTexture = null;
    this.dummyTextureView = null;
    this.dummyCubeTexture = null;
    this.dummyCubeView = null;
    this.dummyArrayTexture = null;
    this.dummyArrayView = null;
    this.uniformBuffer = null;
    this.bonePaletteBuffer = null;
    this.bonePaletteCapacity = INITIAL_SKIN_SLOTS;
    this.bonePaletteStaging = new Float32Array(1536);
    this.boneSlotIndex = 1;
    this._growBoneBufferNextFrame = false;
    this.uniformBindGroup = null;
    this.maxDrawsCapacity = INITIAL_DRAW_CAPACITY;
    this._growUniformsNextFrame = false;
    this.uniformStaging = new Float32Array(176);
    this.maxAnisotropy = 16;
    this._aoEnabled = true;
    this.instanceBuffer = null;
    this.instanceCapacityMatrices = INITIAL_INSTANCE_MATRICES;
    this.instanceOffsetFloats = 0;
    this._growInstancesNextFrame = false;
    this._transientBuffers = [];
    this._pendingDestroyTextures = [];
    this._retiringDestroyTextures = [];
    this.materialBindGroupCache = new Map();
    this._nextTexViewId = 1;
    this._texViewIds = new WeakMap();
    this.drawSlotIndex = 0;
    this.currentPass = null;
    this.commandEncoder = null;
    this._inShadowPass = false;
    this._shadowCascadeMat = [null, null];
    this._shadowSplits = [28.0, 160.0];
    this._shadowsRenderedThisFrame = false;
    this._hdrActiveThisFrame = false;
    this._lastGamma = 2.2;
    this._colorGrade = { brightness: 1.0, contrast: 1.0, saturation: 1.0, colorProfile: 0, colorTemp: 0.0, sharpness: 0.0, gamma: 2.2 };
    this.validationErrors = [];
    this.deviceLostInfo = null;
    this.frameTriangles = 0;
    this.lastGpuFrameTimeMs = null;
    this._tsQuerySet = null;
    this._tsResolveBuffer = null;
    this._tsReadBuffer = null;
    this._tsReadPending = false;
    this._tsRecordedThisFrame = false;
  }

  async initialize() {
    if (!navigator.gpu) {
      throw new Error('WebGPU is not supported in this browser.');
    }

    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) {
      throw new Error('Failed to acquire WebGPU adapter.');
    }
    this.adapter = adapter;

    const requiredFeatures = [];
    if (adapter.features && adapter.features.has('texture-compression-bc')) {
      requiredFeatures.push('texture-compression-bc');
    }
    const wantTimestamp = Boolean(adapter.features && adapter.features.has('timestamp-query'));
    if (wantTimestamp) {
      requiredFeatures.push('timestamp-query');
    }

    try {
      this.device = await adapter.requestDevice(
        requiredFeatures.length > 0 ? { requiredFeatures } : undefined
      );
    } catch (devErr) {
      if (wantTimestamp) {
        const fallbackFeatures = requiredFeatures.filter((f) => f !== 'timestamp-query');
        this.device = await adapter.requestDevice(
          fallbackFeatures.length > 0 ? { requiredFeatures: fallbackFeatures } : undefined
        );
      } else {
        throw devErr;
      }
    }
    if (typeof this.device.addEventListener === 'function') {
      this.device.addEventListener('uncapturederror', (ev) => {
        const msg = ev?.error?.message || String(ev?.error || 'Unknown WebGPU error');
        if (this.validationErrors.length < 64) this.validationErrors.push(msg);
        console.error('[WebGPUBackend] Uncaptured GPU error:', msg);
      });
    }
    if (this.device.lost && typeof this.device.lost.then === 'function') {
      this.device.lost.then((info) => {
        this._deviceLost = true;
        this.deviceLostInfo = { reason: info?.reason || 'unknown', message: info?.message || '' };
        if (info?.reason !== 'destroyed') {
          console.error('[WebGPUBackend] GPU device lost:', this.deviceLostInfo);
          try { this.onDeviceLost?.(this.deviceLostInfo); } catch { }
        }
      }).catch(() => { });
    }

    const shaderModule = this.device.createShaderModule({ label: 'aion_main_wgsl', code: WGSL_SHADER });
    const postModule = this.device.createShaderModule({ label: 'aion_post_wgsl', code: WGSL_POST_SHADER });
    try {
      await Promise.all([
        this._validateShaderModule(shaderModule, 'aion_main_wgsl'),
        this._validateShaderModule(postModule, 'aion_post_wgsl')
      ]);
    } catch (compileErr) {
      try { this.dispose(); } catch { }
      throw compileErr;
    }

    this.context = this.canvas.getContext('webgpu');
    if (!this.context) {
      try { this.dispose(); } catch { }
      throw new Error('Canvas does not support WebGPU context (context returned null).');
    }
    this.format = navigator.gpu.getPreferredCanvasFormat();

    const hdrDisplay = typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(dynamic-range: high)').matches
      : false;

    const config = {
      device: this.device,
      format: this.format,
      alphaMode: 'opaque'
    };
    if (hdrDisplay) {
      config.toneMapping = { mode: 'extended' };
    }
    this.context.configure(config);

    this.capabilities = {
      ...this.capabilities,
      backend: BackendType.WEBGPU,
      anisotropicFiltering: true,
      maxAnisotropy: 16,
      textureCompressionBC: requiredFeatures.includes('texture-compression-bc'),
      textureCompressionS3TC: requiredFeatures.includes('texture-compression-bc'),
      hdrSupported: hdrDisplay,
      floatRenderTargets: true,
      msaaSamples: 4,
      depthBufferBits: 24,
      colorSpace: 'srgb',
      toneMapping: 'ACES Filmic',
      shadowMapping: true,
      shadowResolution: SHADOW_RES,
      ambientOcclusion: true,
      normalMapping: true,
      specularMapping: true,
      mipmaps: true,
      alphaBlending: true,
      maxTextureSize: adapter.limits?.maxTextureDimension2D || 8192,
      unsupportedFeatures: []
    };
    if (!this.capabilities.textureCompressionBC) {
      this.capabilities.unsupportedFeatures.push('texture-compression-bc');
    }
    if (!hdrDisplay) {
      this.capabilities.unsupportedFeatures.push('HDR Extended Tone Mapping');
    }

    this._createRenderTargets();
    this._createShadowResources();
    this._createDummyTexture();
    this._createPipelines(shaderModule, postModule);

    const aniso = Math.max(1, Math.min(16, Math.round(Number(this.maxAnisotropy) || 16)));
    this.defaultSampler = this.device.createSampler({
      magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear',
      addressModeU: 'repeat', addressModeV: 'repeat', maxAnisotropy: aniso
    });
    this.clampSampler = this.device.createSampler({
      magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear',
      addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge', maxAnisotropy: aniso
    });
    this.linearPostSampler = this.device.createSampler({
      magFilter: 'linear', minFilter: 'linear',
      addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge'
    });

    this._allocateUniformRingBuffer(this.maxDrawsCapacity);
    this._allocateBonePaletteBuffer(this.bonePaletteCapacity);
    this._allocateInstanceBuffer(this.instanceCapacityMatrices);
    this._initTimestampQueries();
  }

  _initTimestampQueries() {
    if (!this.device?.features?.has?.('timestamp-query') || typeof this.device.createQuerySet !== 'function') return;
    try {
      this._tsQuerySet = this.device.createQuerySet({ type: 'timestamp', count: 2 });
      this._tsResolveBuffer = this.device.createBuffer({
        size: 16,
        usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC
      });
      this._tsReadBuffer = this.device.createBuffer({
        size: 16,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
      });
      this.capabilities.gpuTimestampQuery = true;
    } catch {
      this._tsQuerySet = null;
      this._tsResolveBuffer = null;
      this._tsReadBuffer = null;
    }
  }

  resize(width, height) {
    if (!this.disposed && !this._deviceLost && this.device && width > 0 && height > 0) {
      if (!this.depthTexture || this.depthTexture.width !== width || this.depthTexture.height !== height) {
        this._createRenderTargets(width, height);
      }
    }
  }

  _flushRetiredTextures(destroyAll = false) {
    for (const tex of this._retiringDestroyTextures) {
      try { tex.destroy(); } catch { }
    }
    this._retiringDestroyTextures.length = 0;
    if (destroyAll) {
      for (const tex of this._pendingDestroyTextures) {
        try { tex.destroy(); } catch { }
      }
      this._pendingDestroyTextures.length = 0;
    } else if (this._pendingDestroyTextures.length > 0) {
      const tmp = this._retiringDestroyTextures;
      this._retiringDestroyTextures = this._pendingDestroyTextures;
      this._pendingDestroyTextures = tmp;
    }
  }

  _ensureFrameCommandState() {
    this._flushRetiredTextures(false);
    for (const tb of this._transientBuffers) {
      try { tb.destroy(); } catch { }
    }
    this._transientBuffers.length = 0;

    if (this._growUniformsNextFrame) {
      this._growUniformsNextFrame = false;
      this._allocateUniformRingBuffer(Math.min(32768, this.maxDrawsCapacity * 2));
    }
    if (this._growInstancesNextFrame) {
      this._growInstancesNextFrame = false;
      this._allocateInstanceBuffer(Math.min(131072, this.instanceCapacityMatrices * 2));
    }
    if (this._growBoneBufferNextFrame) {
      this._growBoneBufferNextFrame = false;
      this._allocateBonePaletteBuffer(Math.min(1024, this.bonePaletteCapacity * 2));
    }
    this.drawSlotIndex = 0;
    this.boneSlotIndex = 1;
    this.instanceOffsetFloats = 0;
    this._shadowsRenderedThisFrame = false;
    this._shadowCascadeMat[0] = null;
    this.commandEncoder = this.device.createCommandEncoder();
  }

  beginShadowPass(cascadeIdx, lightViewProjMatrix, splitDist = 28.0) {
    if (this.disposed || this._deviceLost || !this.device || !this.shadowLayerViews[cascadeIdx]) return false;
    if (!this.commandEncoder) this._ensureFrameCommandState();
    this._shadowCascadeMat[cascadeIdx] = new Float32Array(lightViewProjMatrix);
    this._shadowSplits[cascadeIdx] = Number(splitDist) || (cascadeIdx === 0 ? 28.0 : 160.0);
    this._shadowsRenderedThisFrame = true;
    this._inShadowPass = true;
    this._activePipeline = null;
    this.currentPass = this.commandEncoder.beginRenderPass({
      colorAttachments: [],
      depthStencilAttachment: {
        view: this.shadowLayerViews[cascadeIdx],
        depthClearValue: 1.0,
        depthLoadOp: 'clear',
        depthStoreOp: 'store'
      }
    });
    return true;
  }

  endShadowPass() {
    if (this.currentPass && this._inShadowPass) {
      try { this.currentPass.end(); } catch { }
    }
    this.currentPass = null;
    this._inShadowPass = false;
    this._activePipeline = null;
  }

  beginFrame(clearColor = [0.05, 0.07, 0.12, 1.0], _depth = 1.0, frameOptions = null) {
    if (this.disposed || this._deviceLost || !this.device || !this.context) return;

    if (!this.commandEncoder) this._ensureFrameCommandState();
    this._activePipeline = null;
    this._lastMaterialBindGroup = null;
    this._inShadowPass = false;
    this.frameTriangles = 0;
    this._tsRecordedThisFrame = false;

    const canvasW = Math.max(1, this.canvas.width);
    const canvasH = Math.max(1, this.canvas.height);
    if (!this.depthTexture || this.depthTexture.width !== canvasW || this.depthTexture.height !== canvasH) {
      this._createRenderTargets(canvasW, canvasH);
    }
    if (!this.depthView) {
      this.commandEncoder = null;
      return;
    }

    const wantHdr = frameOptions?.postProcess !== false && Boolean(this.hdrMsaaView && this.hdrResolveView && this.depthMsaaView);
    this._hdrActiveThisFrame = wantHdr;

    const tsWrites = (this._tsQuerySet && !this._tsReadPending)
      ? { querySet: this._tsQuerySet, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 }
      : undefined;
    if (tsWrites) this._tsRecordedThisFrame = true;

    try {
      if (wantHdr) {
        this.currentPass = this.commandEncoder.beginRenderPass({
          colorAttachments: [{
            view: this.hdrMsaaView,
            resolveTarget: this.hdrResolveView,
            clearValue: { r: clearColor[0], g: clearColor[1], b: clearColor[2], a: clearColor[3] },
            loadOp: 'clear',
            storeOp: 'discard'
          }],
          depthStencilAttachment: {
            view: this.depthMsaaView,
            depthClearValue: 1.0,
            depthLoadOp: 'clear',
            depthStoreOp: this._aoEnabled !== false ? 'store' : 'discard'
          },
          ...(tsWrites ? { timestampWrites: tsWrites } : {})
        });
      } else {
        const currentTexture = this.context.getCurrentTexture();
        if (!currentTexture) {
          this.commandEncoder = null;
          return;
        }
        this.currentPass = this.commandEncoder.beginRenderPass({
          colorAttachments: [{
            view: currentTexture.createView(),
            clearValue: { r: clearColor[0], g: clearColor[1], b: clearColor[2], a: clearColor[3] },
            loadOp: 'clear',
            storeOp: 'store'
          }],
          depthStencilAttachment: {
            view: this.depthView,
            depthClearValue: 1.0,
            depthLoadOp: 'clear',
            depthStoreOp: 'store'
          },
          ...(tsWrites ? { timestampWrites: tsWrites } : {})
        });
      }

      if (this.shadowBindGroup) {
        this.currentPass.setBindGroup(2, this.shadowBindGroup);
      }
    } catch (e) {
      console.warn('[WebGPUBackend] beginFrame notice:', e.message);
      this.currentPass = null;
      this.commandEncoder = null;
      this._inShadowPass = false;
    }
  }

  drawIndexed(mesh, modelMatrix, viewProjMatrix, lighting, texture, submeshRange = null) {
    if (this.disposed || !this.currentPass || !mesh?.gpuVertexBuffer || !mesh?.gpuIndexBuffer) return;

    const vertexStride = mesh.vertexStride === 64 ? 64 : (mesh.vertexStride === 48 ? 48 : 32);
    const targetPipeline = this._selectPipeline({ vertexStride, instanced: false, lighting });
    if (targetPipeline && targetPipeline !== this._activePipeline) {
      this.currentPass.setPipeline(targetPipeline);
      this._activePipeline = targetPipeline;
    }

    const boneByteOffset = vertexStride === 64 ? this._writeBonePaletteSlot(lighting) : 0;

    if (this._inShadowPass) {
      const byteOffset = this._writeShadowUniforms(modelMatrix, viewProjMatrix);
      this.currentPass.setBindGroup(0, this.uniformBindGroup, [byteOffset, boneByteOffset]);
      this.currentPass.setVertexBuffer(0, mesh.gpuVertexBuffer);
      this.currentPass.setIndexBuffer(mesh.gpuIndexBuffer, mesh.indexType === 32 ? 'uint32' : 'uint16');
      const firstIndex = submeshRange ? (submeshRange.firstIndex >>> 0) : 0;
      const count = submeshRange ? (submeshRange.indexCount >>> 0) : (mesh.indexCount >>> 0);
      if (count > 0) this.currentPass.drawIndexed(count, 1, firstIndex, 0, 0);
      return;
    }

    const { byteOffset, diffuseTex, normalTex, specularTex, emissiveTex, tintMaskTex, envCubeTex, detailArrayTex } =
      this._writeCommonUniforms(modelMatrix, viewProjMatrix, lighting, texture, mesh);
    const matBg = this._getMaterialBindGroup(diffuseTex, normalTex, specularTex, emissiveTex, tintMaskTex, envCubeTex, detailArrayTex);

    this.currentPass.setBindGroup(0, this.uniformBindGroup, [byteOffset, boneByteOffset]);
    if (matBg !== this._lastMaterialBindGroup) {
      this.currentPass.setBindGroup(1, matBg);
      this._lastMaterialBindGroup = matBg;
    }
    this.currentPass.setVertexBuffer(0, mesh.gpuVertexBuffer);
    this.currentPass.setIndexBuffer(mesh.gpuIndexBuffer, mesh.indexType === 32 ? 'uint32' : 'uint16');

    const firstIndex = submeshRange ? (submeshRange.firstIndex >>> 0) : 0;
    const count = submeshRange ? (submeshRange.indexCount >>> 0) : (mesh.indexCount >>> 0);
    if (count > 0) {
      this.currentPass.drawIndexed(count, 1, firstIndex, 0, 0);
      this.frameTriangles += (count / 3) | 0;
    }
  }

  drawMeshInstanced(mesh, instanceMatrices, instanceCount, viewProjMatrix, lighting, texture, submeshRange = null) {
    const count = Math.max(0, instanceCount | 0);
    if (this.disposed || !this.currentPass || count === 0 || !mesh?.gpuVertexBuffer || !mesh?.gpuIndexBuffer) return;

    const vertexStride = mesh.vertexStride === 48 ? 48 : 32;
    const targetPipeline = this._selectPipeline({ vertexStride, instanced: true, lighting });
    if (targetPipeline && targetPipeline !== this._activePipeline) {
      this.currentPass.setPipeline(targetPipeline);
      this._activePipeline = targetPipeline;
    }

    const neededFloats = count * 16;
    const srcSlice = instanceMatrices.length === neededFloats
      ? instanceMatrices
      : instanceMatrices.subarray(0, neededFloats);

    let instBuf = this.instanceBuffer;
    let instByteOffset = 0;
    const capFloats = this.instanceCapacityMatrices * 16;
    if (this.instanceOffsetFloats + neededFloats <= capFloats) {
      instByteOffset = this.instanceOffsetFloats * 4;
      if (this.instanceFrameStaging && this.instanceFrameStaging.length >= this.instanceOffsetFloats + neededFloats) {
        this.instanceFrameStaging.set(srcSlice, this.instanceOffsetFloats);
      } else {
        this.device.queue.writeBuffer(this.instanceBuffer, instByteOffset, srcSlice);
      }
      this.instanceOffsetFloats += neededFloats;
    } else {
      this._growInstancesNextFrame = true;
      instBuf = this.device.createBuffer({
        size: Math.max(64, neededFloats * 4),
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
      });
      this.device.queue.writeBuffer(instBuf, 0, srcSlice);
      this._transientBuffers.push(instBuf);
      instByteOffset = 0;
    }

    if (this._inShadowPass) {
      const byteOffset = this._writeShadowUniforms(null, viewProjMatrix);
      this.currentPass.setBindGroup(0, this.uniformBindGroup, [byteOffset, 0]);
      this.currentPass.setVertexBuffer(0, mesh.gpuVertexBuffer);
      this.currentPass.setVertexBuffer(1, instBuf, instByteOffset);
      this.currentPass.setIndexBuffer(mesh.gpuIndexBuffer, mesh.indexType === 32 ? 'uint32' : 'uint16');
      const firstIndex = submeshRange ? (submeshRange.firstIndex >>> 0) : 0;
      const indexCount = submeshRange ? (submeshRange.indexCount >>> 0) : (mesh.indexCount >>> 0);
      if (indexCount > 0) this.currentPass.drawIndexed(indexCount, count, firstIndex, 0, 0);
      return;
    }

    const { byteOffset, diffuseTex, normalTex, specularTex, emissiveTex, tintMaskTex, envCubeTex, detailArrayTex } =
      this._writeCommonUniforms(null, viewProjMatrix, lighting, texture, mesh);
    const matBg = this._getMaterialBindGroup(diffuseTex, normalTex, specularTex, emissiveTex, tintMaskTex, envCubeTex, detailArrayTex);

    this.currentPass.setBindGroup(0, this.uniformBindGroup, [byteOffset, 0]);
    if (matBg !== this._lastMaterialBindGroup) {
      this.currentPass.setBindGroup(1, matBg);
      this._lastMaterialBindGroup = matBg;
    }
    this.currentPass.setVertexBuffer(0, mesh.gpuVertexBuffer);
    this.currentPass.setVertexBuffer(1, instBuf, instByteOffset);
    this.currentPass.setIndexBuffer(mesh.gpuIndexBuffer, mesh.indexType === 32 ? 'uint32' : 'uint16');

    const firstIndex = submeshRange ? (submeshRange.firstIndex >>> 0) : 0;
    const indexCount = submeshRange ? (submeshRange.indexCount >>> 0) : (mesh.indexCount >>> 0);
    if (indexCount > 0) {
      this.currentPass.drawIndexed(indexCount, count, firstIndex, 0, 0);
      this.frameTriangles += ((indexCount / 3) | 0) * count;
    }
  }

  setMaxAnisotropy(val) {
    const next = Math.max(1, Math.min(16, Math.round(Number(val) || 1)));
    if (this.maxAnisotropy === next && this.defaultSampler) return next;
    this.maxAnisotropy = next;
    if (this.capabilities) this.capabilities.maxAnisotropy = next;
    if (this.device && !this.disposed && !this._deviceLost) {
      this.defaultSampler = this.device.createSampler({
        magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear',
        addressModeU: 'repeat', addressModeV: 'repeat', maxAnisotropy: next
      });
      this.clampSampler = this.device.createSampler({
        magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear',
        addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge', maxAnisotropy: next
      });
      this.materialBindGroupCache.clear();
      this._lastMaterialBindGroup = null;
    }
    return next;
  }

  setAmbientOcclusion(enabled) {
    this._aoEnabled = Boolean(enabled);
    if (this.capabilities) this.capabilities.ambientOcclusion = this._aoEnabled;
    return this._aoEnabled;
  }

  setColorGrading(cg = null) {
    if (!cg || typeof cg !== 'object') return;
    this._colorGrade = {
      brightness: Number.isFinite(Number(cg.brightness)) ? Math.max(0.4, Math.min(2.0, Number(cg.brightness))) : 1.0,
      contrast: Number.isFinite(Number(cg.contrast)) ? Math.max(0.5, Math.min(1.8, Number(cg.contrast))) : 1.0,
      saturation: Number.isFinite(Number(cg.saturation)) ? Math.max(0.0, Math.min(2.0, Number(cg.saturation))) : 1.0,
      colorProfile: Number.isFinite(Number(cg.colorProfile)) ? Math.max(0, Math.min(8, Math.round(Number(cg.colorProfile)))) : 0,
      colorTemp: Number.isFinite(Number(cg.colorTemp)) ? Math.max(-0.5, Math.min(0.5, Number(cg.colorTemp))) : 0.0,
      sharpness: Number.isFinite(Number(cg.sharpness)) ? Math.max(0.0, Math.min(1.0, Number(cg.sharpness))) : 0.0,
      gamma: Number.isFinite(Number(cg.gamma)) ? Math.max(1.2, Math.min(3.2, Number(cg.gamma))) : 2.2
    };
    this._lastGamma = this._colorGrade.gamma;
  }

  _runBloomAndComposite() {
    if (!this.postPipelines || this.bloomTargets.length < 5 || !this.hdrResolveView || !this.depthMsaaView) return;
    const [bt0, bt1, bt2, btUp4, btUp2] = this.bloomTargets;
    if (!this._postBindGroups) {
      const mkBg = (slotIdx, srcView, bloomView, depthView = null) => this.device.createBindGroup({
        layout: depthView ? this.compositeBgl : this.postBgl,
        entries: [
          { binding: 0, resource: { buffer: this.postUniformBuffer, offset: slotIdx * 256, size: 48 } },
          { binding: 1, resource: this.linearPostSampler },
          { binding: 2, resource: srcView },
          { binding: 3, resource: bloomView || this.dummyBlackView },
          ...(depthView ? [{ binding: 4, resource: depthView }] : [])
        ]
      });
      this._postBindGroups = [
        mkBg(0, this.hdrResolveView, null),
        mkBg(1, bt0.view, null),
        mkBg(2, bt1.view, null),
        mkBg(3, bt2.view, null),
        mkBg(4, btUp4.view, null),
        mkBg(5, this.hdrResolveView, btUp2.view, this.depthMsaaView)
      ];
    }

    const pAll = this._postAllStaging || (this._postAllStaging = new Float32Array(6 * 64));
    const cg = this._colorGrade || { brightness: 1.0, contrast: 1.0, saturation: 1.0, colorProfile: 0, colorTemp: 0.0, sharpness: 0.0, gamma: this._lastGamma || 2.2 };
    const packPostSlot = (slotIdx, texW, texH, threshold = 0.92, intensity = 0.30) => {
      const o = slotIdx * 64;
      pAll[o + 0] = 1 / Math.max(1, texW);
      pAll[o + 1] = 1 / Math.max(1, texH);
      pAll[o + 2] = threshold;
      pAll[o + 3] = intensity;
      pAll[o + 4] = cg.gamma ?? this._lastGamma ?? 2.2;
      pAll[o + 5] = cg.brightness ?? 1.0;
      pAll[o + 6] = cg.contrast ?? 1.0;
      pAll[o + 7] = cg.saturation ?? 1.0;
      pAll[o + 8] = cg.colorProfile ?? 0;
      pAll[o + 9] = cg.colorTemp ?? 0.0;
      pAll[o + 10] = cg.sharpness ?? 0.0;
      pAll[o + 11] = (slotIdx === 5 && this._aoEnabled !== false && this.depthMsaaView) ? 0.42 : 0.0;
    };
    const sw = Math.max(1, this.canvas.width);
    const sh = Math.max(1, this.canvas.height);
    packPostSlot(0, sw, sh, 0.92, 0.30);
    packPostSlot(1, bt0.w, bt0.h);
    packPostSlot(2, bt1.w, bt1.h);
    packPostSlot(3, bt2.w, bt2.h);
    packPostSlot(4, btUp4.w, btUp4.h);
    packPostSlot(5, sw, sh, 0.92, 0.30);
    this.device.queue.writeBuffer(this.postUniformBuffer, 0, pAll);

    const runPostPass = (slotIdx, pipeline, targetView) => {
      const pass = this.commandEncoder.beginRenderPass({
        colorAttachments: [{ view: targetView, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }]
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, this._postBindGroups[slotIdx]);
      pass.draw(3, 1, 0, 0);
      pass.end();
    };
    runPostPass(0, this.postPipelines.prefilter, bt0.view);
    runPostPass(1, this.postPipelines.down, bt1.view);
    runPostPass(2, this.postPipelines.down, bt2.view);
    runPostPass(3, this.postPipelines.up, btUp4.view);
    runPostPass(4, this.postPipelines.up, btUp2.view);

    const swapView = this.context.getCurrentTexture().createView();
    runPostPass(5, this.postPipelines.composite, swapView);
  }

  endFrame() {
    if (this.disposed || this._deviceLost || !this.currentPass || !this.commandEncoder) {
      this.currentPass = null;
      this.commandEncoder = null;
      this._inShadowPass = false;
      return;
    }
    try {
      this.currentPass.end();
      this.currentPass = null;
      if (this._hdrActiveThisFrame) {
        this._runBloomAndComposite();
      }
      const doTsResolve = Boolean(this._tsRecordedThisFrame && this._tsQuerySet && this._tsResolveBuffer && this._tsReadBuffer && !this._tsReadPending);
      if (doTsResolve) {
        this.commandEncoder.resolveQuerySet(this._tsQuerySet, 0, 2, this._tsResolveBuffer, 0);
        this.commandEncoder.copyBufferToBuffer(this._tsResolveBuffer, 0, this._tsReadBuffer, 0, 16);
      }
      this._flushFrameStagingBuffers();
      this.device.queue.submit([this.commandEncoder.finish()]);
      if (doTsResolve) {
        this._tsReadPending = true;
        const rb = this._tsReadBuffer;
        rb.mapAsync(GPUMapMode.READ).then(() => {
          if (!this.disposed && rb === this._tsReadBuffer) {
            const times = new BigInt64Array(rb.getMappedRange());
            const deltaNs = Number(times[1] - times[0]);
            if (Number.isFinite(deltaNs) && deltaNs >= 0 && deltaNs < 5e8) {
              this.lastGpuFrameTimeMs = Number((deltaNs * 1e-6).toFixed(2));
            }
          }
          try { rb.unmap(); } catch { }
          this._tsReadPending = false;
        }).catch(() => {
          this._tsReadPending = false;
        });
      }
    } catch (e) {
      console.warn('[WebGPUBackend] endFrame notice:', e.message);
    } finally {
      this.currentPass = null;
      this.commandEncoder = null;
      this._inShadowPass = false;
    }
  }

  dispose() {
    super.dispose();
    this.materialBindGroupCache.clear();
    this._flushRetiredTextures(true);
    for (const tb of this._transientBuffers) {
      try { tb.destroy(); } catch { }
    }
    this._transientBuffers.length = 0;
    this._destroyTargetTextures();
    try { this.context?.unconfigure?.(); } catch { }
    this.context = null;
    this.defaultSampler = null;
    this.clampSampler = null;
    this.linearPostSampler = null;
    this.shadowBindGroup = null;
    this.postPipelines = null;
    for (const key of [
      'shadowDepthTex', 'postUniformBuffer', 'uniformBuffer', 'bonePaletteBuffer',
      'instanceBuffer', 'dummyTexture', 'dummyNormalTexture', 'dummyBlackTexture',
      'dummyCubeTexture', 'dummyArrayTexture', '_tsQuerySet', '_tsResolveBuffer', '_tsReadBuffer', 'device'
    ]) {
      if (this[key]) {
        try { this[key].destroy(); } catch { }
        this[key] = null;
      }
    }
  }
}

Object.assign(WebGPUBackend.prototype, webgpuPipelineMethods, webgpuResourceMethods);
