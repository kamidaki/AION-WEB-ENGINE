// frontend/js/ral/webgpu/WebGPUPipelines.js
// WebGPU bind group layouts, vertex layouts, render/shadow/post pipeline compilation, and material bind group cache.

import {
  WGSL_SHADER,
  WGSL_POST_SHADER,
  UNIFORM_STRIDE,
  BONE_PALETTE_STRIDE
} from '../shaders/WebGPUShaders.js';

export const webgpuPipelineMethods = {
  async _validateShaderModule(module, label) {
    if (!module || typeof module.getCompilationInfo !== 'function') return;
    const info = await module.getCompilationInfo();
    const errs = (info?.messages || []).filter((m) => m.type === 'error');
    if (errs.length > 0) {
      const detail = errs.map((m) => `${label}:${m.lineNum}:${m.linePos} ${m.message}`).join(' | ');
      this.validationErrors.push(detail);
      throw new Error(`WGSL compilation failed (${label}): ${detail}`);
    }
  },

  _createPipelines(precompiledMain = null, precompiledPost = null) {
    const shaderModule = precompiledMain || this.device.createShaderModule({ label: 'aion_main_wgsl', code: WGSL_SHADER });
    const postModule = precompiledPost || this.device.createShaderModule({ label: 'aion_post_wgsl', code: WGSL_POST_SHADER });

    this.uniformBgl = this.device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
          buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: UNIFORM_STRIDE }
        },
        {
          binding: 1,
          visibility: GPUShaderStage.VERTEX,
          buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: BONE_PALETTE_STRIDE }
        }
      ]
    });
    this._rebuildUniformBindGroup();
    this.materialBgl = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 6, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: 'cube' } },
        { binding: 7, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '2d-array' } }
      ]
    });
    this.shadowBgl = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'comparison' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth', viewDimension: '2d-array' } }
      ]
    });
    this.shadowBindGroup = this.device.createBindGroup({
      layout: this.shadowBgl,
      entries: [
        { binding: 0, resource: this.shadowCmpSampler },
        { binding: 1, resource: this.shadowArrayView }
      ]
    });

    this.pipelineLayout = this.device.createPipelineLayout({
      bindGroupLayouts: [this.uniformBgl, this.materialBgl, this.shadowBgl]
    });
    this.shadowPipelineLayout = this.device.createPipelineLayout({
      bindGroupLayouts: [this.uniformBgl]
    });

    const vertexLayout32 = {
      arrayStride: 32,
      stepMode: 'vertex',
      attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' },
        { shaderLocation: 1, offset: 12, format: 'float32x3' },
        { shaderLocation: 2, offset: 24, format: 'float32x2' }
      ]
    };
    const vertexLayout48 = {
      arrayStride: 48,
      stepMode: 'vertex',
      attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' },
        { shaderLocation: 1, offset: 12, format: 'float32x3' },
        { shaderLocation: 2, offset: 24, format: 'float32x2' },
        { shaderLocation: 7, offset: 32, format: 'snorm16x4' },
        { shaderLocation: 8, offset: 40, format: 'unorm8x4' }
      ]
    };
    const vertexLayout64 = {
      arrayStride: 64,
      stepMode: 'vertex',
      attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' },
        { shaderLocation: 1, offset: 12, format: 'float32x3' },
        { shaderLocation: 2, offset: 24, format: 'float32x2' },
        { shaderLocation: 7, offset: 32, format: 'snorm16x4' },
        { shaderLocation: 8, offset: 40, format: 'unorm8x4' },
        { shaderLocation: 9, offset: 44, format: 'uint8x4' },
        { shaderLocation: 10, offset: 48, format: 'unorm8x4' }
      ]
    };
    const instanceLayout = {
      arrayStride: 64,
      stepMode: 'instance',
      attributes: [
        { shaderLocation: 3, offset: 0, format: 'float32x4' },
        { shaderLocation: 4, offset: 16, format: 'float32x4' },
        { shaderLocation: 5, offset: 32, format: 'float32x4' },
        { shaderLocation: 6, offset: 48, format: 'float32x4' }
      ]
    };

    const alphaBlend = {
      color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }
    };
    const additiveBlend = {
      color: { srcFactor: 'src-alpha', dstFactor: 'one', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }
    };

    const buildMain = ({ hdr4x, vertexStride, instanced, blend, depthWrite, cullMode = 'none' }) => {
      const entryPoint = instanced
        ? (vertexStride === 48 ? 'vs_instanced_48' : 'vs_instanced_32')
        : (vertexStride === 64 ? 'vs_skinned_64' : (vertexStride === 48 ? 'vs_main_48' : 'vs_main_32'));
      const vLayout = vertexStride === 64 ? vertexLayout64 : (vertexStride === 48 ? vertexLayout48 : vertexLayout32);
      const buffers = instanced ? [vLayout, instanceLayout] : [vLayout];
      return this.device.createRenderPipeline({
        layout: this.pipelineLayout,
        vertex: { module: shaderModule, entryPoint, buffers },
        fragment: {
          module: shaderModule,
          entryPoint: 'fs_main',
          targets: [{ format: hdr4x ? 'rgba16float' : this.format, blend }]
        },
        primitive: { topology: 'triangle-list', cullMode },
        depthStencil: { depthWriteEnabled: depthWrite, depthCompare: 'less-equal', format: 'depth24plus' },
        multisample: { count: hdr4x ? 4 : 1 }
      });
    };

    const buildShadow = ({ vertexStride, instanced }) => {
      const entryPoint = instanced
        ? (vertexStride === 48 ? 'vs_shadow_instanced_48' : 'vs_shadow_instanced_32')
        : (vertexStride === 64 ? 'vs_shadow_skinned_64' : (vertexStride === 48 ? 'vs_shadow_48' : 'vs_shadow_32'));
      const vLayout = vertexStride === 64 ? vertexLayout64 : (vertexStride === 48 ? vertexLayout48 : vertexLayout32);
      return this.device.createRenderPipeline({
        layout: this.shadowPipelineLayout,
        vertex: { module: shaderModule, entryPoint, buffers: instanced ? [vLayout, instanceLayout] : [vLayout] },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: { depthWriteEnabled: true, depthCompare: 'less-equal', format: 'depth32float', depthBias: 1, depthBiasSlopeScale: 1.2 }
      });
    };

    let compiledCount = 0;
    this.pipelines = {};
    for (const hdr4x of [false, true]) {
      for (const vertexStride of [32, 48, 64]) {
        for (const instanced of [false, true]) {
          if (vertexStride === 64 && instanced) continue;
          const prefix = `${hdr4x ? 'hdr' : 'sdr'}_${vertexStride}_${instanced ? 'inst' : 'single'}`;
          this.pipelines[`${prefix}_opaque`] = buildMain({ hdr4x, vertexStride, instanced, blend: alphaBlend, depthWrite: true });
          this.pipelines[`${prefix}_cullback`] = buildMain({ hdr4x, vertexStride, instanced, blend: alphaBlend, depthWrite: true, cullMode: 'back' });
          this.pipelines[`${prefix}_transparent`] = buildMain({ hdr4x, vertexStride, instanced, blend: alphaBlend, depthWrite: false });
          this.pipelines[`${prefix}_additive`] = buildMain({ hdr4x, vertexStride, instanced, blend: additiveBlend, depthWrite: false });
          compiledCount += 4;
        }
      }
    }
    this.shadowPipelines = {
      single_32: buildShadow({ vertexStride: 32, instanced: false }),
      single_48: buildShadow({ vertexStride: 48, instanced: false }),
      single_64: buildShadow({ vertexStride: 64, instanced: false }),
      inst_32: buildShadow({ vertexStride: 32, instanced: true }),
      inst_48: buildShadow({ vertexStride: 48, instanced: true })
    };
    compiledCount += 5;
    this.pipeline = this.pipelines.sdr_32_single_opaque;

    this.postBgl = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } }
      ]
    });
    this.compositeBgl = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth', multisampled: true } }
      ]
    });
    const postLayout = this.device.createPipelineLayout({ bindGroupLayouts: [this.postBgl] });
    const compositeLayout = this.device.createPipelineLayout({ bindGroupLayouts: [this.compositeBgl] });
    const makePost = (entryPoint, targetFormat, layout = postLayout) =>
      this.device.createRenderPipeline({
        layout,
        vertex: { module: postModule, entryPoint: 'vs_quad' },
        fragment: { module: postModule, entryPoint, targets: [{ format: targetFormat }] },
        primitive: { topology: 'triangle-list' }
      });

    this.postPipelines = {
      prefilter: makePost('fs_prefilter', 'rgba16float'),
      down: makePost('fs_kawase_down', 'rgba16float'),
      up: makePost('fs_kawase_up', 'rgba16float'),
      composite: makePost('fs_hdr_composite', this.format, compositeLayout)
    };
    this.postUniformBuffer = this.device.createBuffer({
      size: 256 * 6,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    compiledCount += 4;
    this.shaderVariantManager.basePipelinesCompiled = compiledCount;
  },

  _getMaterialBindGroup(diffuseTex, normalTex, specularTex, emissiveTex, tintMaskTex = null, envCubeTex = null, detailArrayTex = null) {
    const viewOf = (tex, fallbackView) => tex
      ? (tex._cachedView || (tex._cachedView = tex.createView()))
      : fallbackView;
    const idOf = (v) => {
      let id = this._texViewIds.get(v);
      if (!id) {
        id = this._nextTexViewId++;
        this._texViewIds.set(v, id);
      }
      return id;
    };

    const texView = viewOf(diffuseTex, this.dummyTextureView || this.dummyTexture.createView());
    const normView = viewOf(normalTex, this.dummyNormalView || this.dummyTextureView);
    const specView = viewOf(specularTex, this.dummyTextureView);
    const illumView = viewOf(emissiveTex, this.dummyBlackView || this.dummyTextureView);
    const maskView = viewOf(tintMaskTex, this.dummyBlackView || this.dummyTextureView);
    const cubeView = (envCubeTex && envCubeTex._isCubemap && envCubeTex._cachedView)
      ? envCubeTex._cachedView
      : this.dummyCubeView;
    const arrView = (detailArrayTex && detailArrayTex._isArray && detailArrayTex._cachedView)
      ? detailArrayTex._cachedView
      : this.dummyArrayView;

    // When sampling a terrain 2D texture array, s_sampler MUST use repeat addressing so world-space detail
    // layers tile seamlessly; the shader clamps cover UVs to half-texel bounds when detailArrayTex is active.
    const useClamp = Boolean(diffuseTex && diffuseTex._clampUv && this.clampSampler && !(detailArrayTex && detailArrayTex._isArray));
    const activeSampler = useClamp ? this.clampSampler : this.defaultSampler;

    const key = `${useClamp ? 1 : 0}:${idOf(texView)}:${idOf(normView)}:${idOf(specView)}:${idOf(illumView)}:${idOf(maskView)}:${idOf(cubeView)}:${idOf(arrView)}`;
    let bg = this.materialBindGroupCache.get(key);
    if (!bg) {
      bg = this.device.createBindGroup({
        layout: this.materialBgl,
        entries: [
          { binding: 0, resource: activeSampler },
          { binding: 1, resource: texView },
          { binding: 2, resource: normView },
          { binding: 3, resource: specView },
          { binding: 4, resource: illumView },
          { binding: 5, resource: maskView },
          { binding: 6, resource: cubeView },
          { binding: 7, resource: arrView }
        ]
      });
      if (this.materialBindGroupCache.size > 4096) this.materialBindGroupCache.clear();
      this.materialBindGroupCache.set(key, bg);
    }
    return bg;
  },

  _selectPipeline({ vertexStride, instanced, lighting }) {
    const stride = instanced ? (vertexStride === 48 ? 48 : 32) : (vertexStride === 64 ? 64 : (vertexStride === 48 ? 48 : 32));
    if (this._inShadowPass) {
      return this.shadowPipelines[`${instanced ? 'inst' : 'single'}_${stride}`];
    }
    const mode = lighting.additive
      ? 'additive'
      : (lighting.depthWrite === false
        ? 'transparent'
        : (lighting.twoSided === false ? 'cullback' : 'opaque'));
    const prefix = `${this._hdrActiveThisFrame ? 'hdr' : 'sdr'}_${stride}_${instanced ? 'inst' : 'single'}`;
    return this.pipelines[`${prefix}_${mode}`];
  }
};
