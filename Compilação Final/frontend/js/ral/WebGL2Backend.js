// frontend/js/ral/WebGL2Backend.js
// OpenGL ES 3.00 / WebGL 2 Render Backend Facade — delegates GLSL shaders to shaders/WebGL2Shaders.js
// and GPU resource/uniform/FBO management to webgl2/WebGL2Resources.js.

import { IRenderBackend, BackendType } from './RAL.js';
import { ShaderVariantManager } from './ShaderVariantManager.js';
import { SHADOW_RES } from './shaders/WebGL2Shaders.js';
import { webgl2ResourceMethods } from './webgl2/WebGL2Resources.js';

export class WebGL2Backend extends IRenderBackend {
  constructor(canvas) {
    super(canvas);
    this.type = BackendType.WEBGL2;
    this.shaderVariantManager = new ShaderVariantManager();
    this.gl = null;
    this.program = null;
    this.skinnedProgram = null;
    this.instancedProgram = null;
    this.shadowProgram = null;
    this.shadowSkinnedProgram = null;
    this.shadowInstProgram = null;
    this.postPrograms = null;
    this.uniforms = {};
    this.skinnedUniforms = {};
    this.instancedUniforms = {};
    this.boneTex = null;
    this.bonePaletteStaging = new Float32Array(128 * 3 * 4);
    this.instanceVbo = null;
    this.instanceVboByteCapacity = 0;
    this.dummyTexture = null;
    this.dummyNormalTexture = null;
    this.dummyBlackTexture = null;
    this.dummyCubeTexture = null;
    this.dummyArrayTexture = null;
    this.shadowDepthTex = null;
    this.shadowFbo = null;
    this.hdrMsaaFbo = null;
    this.hdrColorRb = null;
    this.hdrDepthRb = null;
    this.hdrResolveFbo = null;
    this.hdrResolveTex = null;
    this.hdrResolveDepthTex = null;
    this._aoEnabled = true;
    this.bloomTargets = [];
    this.emptyVao = null;
    this.extAnisotropic = null;
    this.extS3tc = null;
    this.extRgtc = null;
    this.maxAnisotropy = 1;
    this.allocatedBuffers = new Set();
    this.allocatedTextures = new Set();
    this._inShadowPass = false;
    this._shadowCascadeMat = [new Float32Array(16), new Float32Array(16)];
    this._shadowSplits = [28.0, 160.0];
    this._shadowsRenderedThisFrame = false;
    this._hdrActiveThisFrame = false;
    this._lastGamma = 2.2;
    this._colorGrade = { brightness: 1.0, contrast: 1.0, saturation: 1.0, colorProfile: 0, colorTemp: 0.0, sharpness: 0.0, gamma: 2.2 };
    this.frameTriangles = 0;
    this.lastGpuFrameTimeMs = null;
    this.extTimerQuery = null;
    this._timerQueries = [];
    this._activeTimerQuery = null;
    this._contextLost = false;
    this._depthBlitChecked = false;
    this._onContextLost = null;
    this._onContextRestored = null;
  }

  _isGlUnavailable() {
    return this.disposed || this._contextLost || !this.gl || (typeof this.gl.isContextLost === 'function' && this.gl.isContextLost());
  }

  setMaxAnisotropy(val) {
    const gl = this.gl;
    if (!this.extAnisotropic) {
      this.maxAnisotropy = 1;
      if (this.capabilities) this.capabilities.maxAnisotropy = 1;
      return 1;
    }
    const hwMax = (gl && typeof gl.getParameter === 'function')
      ? (gl.getParameter(this.extAnisotropic.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 16)
      : 16;
    const next = Math.max(1, Math.min(16, hwMax, Math.round(Number(val) || 1)));
    if (this.maxAnisotropy === next) return next;
    this.maxAnisotropy = next;
    if (this.capabilities) this.capabilities.maxAnisotropy = next;
    if (!this._isGlUnavailable() && typeof gl.texParameterf === 'function') {
      const prevUnit = typeof gl.getParameter === 'function' ? gl.getParameter(gl.ACTIVE_TEXTURE) : gl.TEXTURE0;
      const prevTex2d = typeof gl.getParameter === 'function' ? gl.getParameter(gl.TEXTURE_BINDING_2D) : null;
      const prevTexArr = (gl.TEXTURE_2D_ARRAY && typeof gl.getParameter === 'function') ? gl.getParameter(gl.TEXTURE_BINDING_2D_ARRAY) : null;
      for (const tex of this.allocatedTextures) {
        if (!tex || tex._isCubemap) continue;
        const target = tex._isArray && gl.TEXTURE_2D_ARRAY ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D;
        gl.bindTexture(target, tex);
        gl.texParameterf(target, this.extAnisotropic.TEXTURE_MAX_ANISOTROPY_EXT, next);
      }
      gl.bindTexture(gl.TEXTURE_2D, prevTex2d || null);
      if (gl.TEXTURE_2D_ARRAY) gl.bindTexture(gl.TEXTURE_2D_ARRAY, prevTexArr || null);
      if (prevUnit && typeof gl.activeTexture === 'function') gl.activeTexture(prevUnit);
    }
    return next;
  }

  setAmbientOcclusion(enabled) {
    this._aoEnabled = Boolean(enabled);
    if (this.capabilities) this.capabilities.ambientOcclusion = Boolean(this._aoEnabled && this.hdrResolveDepthTex);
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

  async initialize() {
    this.gl = this.canvas.getContext('webgl2', {
      alpha: false,
      depth: true,
      stencil: true,
      antialias: true,
      powerPreference: 'high-performance',
      desynchronized: true
    });

    if (!this.gl) {
      throw new Error('WebGL 2 is not supported on this platform.');
    }

    const gl = this.gl;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    if (typeof gl.enable === 'function' && gl.BLEND !== undefined) {
      gl.enable(gl.BLEND);
      if (typeof gl.blendFunc === 'function') {
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      }
    }

    if (typeof gl.getExtension === 'function') {
      this.extAnisotropic =
        gl.getExtension('EXT_texture_filter_anisotropic') ||
        gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
      if (this.extAnisotropic && typeof gl.getParameter === 'function') {
        this.maxAnisotropy = Math.min(
          16,
          gl.getParameter(this.extAnisotropic.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 16
        );
      }
      this.extS3tc = gl.getExtension('WEBGL_compressed_texture_s3tc') || gl.getExtension('WEBKIT_WEBGL_compressed_texture_s3tc');
      this.extRgtc = gl.getExtension('EXT_texture_compression_rgtc');
      this.extTimerQuery = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    }
    const extFloat = typeof gl.getExtension === 'function'
      ? gl.getExtension('EXT_color_buffer_float')
      : null;
    const hdrDisplay = typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(dynamic-range: high)').matches
      : false;

    const unsupported = [];
    if (!this.extAnisotropic) unsupported.push('EXT_texture_filter_anisotropic');
    if (!this.extS3tc) unsupported.push('WEBGL_compressed_texture_s3tc');
    if (!extFloat) unsupported.push('EXT_color_buffer_float');
    if (!hdrDisplay) unsupported.push('HDR Display Output');

    this.capabilities = {
      ...this.capabilities,
      backend: BackendType.WEBGL2,
      anisotropicFiltering: Boolean(this.extAnisotropic),
      maxAnisotropy: this.maxAnisotropy,
      textureCompressionS3TC: Boolean(this.extS3tc),
      textureCompressionBC: Boolean(this.extS3tc),
      hdrSupported: Boolean(hdrDisplay && extFloat),
      floatRenderTargets: Boolean(extFloat),
      msaaSamples: (typeof gl.getParameter === 'function' && gl.SAMPLES) ? (gl.getParameter(gl.SAMPLES) || 4) : 4,
      depthBufferBits: 24,
      colorSpace: 'srgb',
      toneMapping: 'ACES Filmic',
      shadowMapping: true,
      shadowResolution: SHADOW_RES,
      ambientOcclusion: false,
      normalMapping: true,
      specularMapping: true,
      mipmaps: true,
      alphaBlending: true,
      maxTextureSize: (typeof gl.getParameter === 'function' && gl.MAX_TEXTURE_SIZE) ? (gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096) : 4096,
      unsupportedFeatures: unsupported
    };

    this._createProgram();
    this._createDummyTexture();
    this._createShadowResources();
    if (extFloat) {
      this._createHdrBloomResources();
      this.capabilities.ambientOcclusion = Boolean(this.hdrResolveDepthTex && this._aoEnabled !== false);
    }
    if (this.canvas && typeof this.canvas.addEventListener === 'function' && !this._onContextLost) {
      this._onContextLost = (ev) => {
        ev?.preventDefault?.();
        this._contextLost = true;
        this._inShadowPass = false;
        this._activeTimerQuery = null;
        this._timerQueries.length = 0;
        console.warn('[WebGL2Backend] WebGL2 context lost.');
      };
      this._onContextRestored = () => {
        if (this.disposed || !this.gl) return;
        this._contextLost = false;
        this._depthBlitChecked = false;
        this.allocatedBuffers.clear();
        this.allocatedTextures.clear();
        this.initialize().then(() => {
          try { this.onContextRestored?.(); } catch { }
        }).catch((err) => console.error('[WebGL2Backend] Context restore failed:', err));
      };
      this.canvas.addEventListener('webglcontextlost', this._onContextLost, false);
      this.canvas.addEventListener('webglcontextrestored', this._onContextRestored, false);
    }
  }

  resize(width, height) {
    if (!this._isGlUnavailable() && width > 0 && height > 0) {
      this.gl.viewport(0, 0, width, height);
      if (this.capabilities.floatRenderTargets) {
        if (!this._hdrTargetSize || this._hdrTargetSize[0] !== width || this._hdrTargetSize[1] !== height) {
          this._createHdrBloomResources(width, height);
          this.capabilities.ambientOcclusion = Boolean(this.hdrResolveDepthTex && this._aoEnabled !== false);
        }
      }
    }
  }

  beginShadowPass(cascadeIdx, lightViewProjMatrix, splitDist = 28.0) {
    if (this._isGlUnavailable() || !this.shadowFbo) return false;
    const gl = this.gl;
    if (cascadeIdx === 0) this._shadowsRenderedThisFrame = false;
    this._shadowCascadeMat[cascadeIdx] = new Float32Array(lightViewProjMatrix);
    this._shadowSplits[cascadeIdx] = Number(splitDist) || (cascadeIdx === 0 ? 28.0 : 160.0);
    this._shadowsRenderedThisFrame = true;
    this._inShadowPass = true;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.enable(gl.SCISSOR_TEST);
    gl.viewport(0, cascadeIdx * SHADOW_RES, SHADOW_RES, SHADOW_RES);
    gl.scissor(0, cascadeIdx * SHADOW_RES, SHADOW_RES, SHADOW_RES);
    gl.colorMask(false, false, false, false);
    gl.depthMask(true);
    if (typeof gl.polygonOffset === 'function' && gl.POLYGON_OFFSET_FILL) {
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.2, 1.0);
    }
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.shadowProgram);
    return true;
  }

  endShadowPass() {
    const gl = this.gl;
    if (gl && this._inShadowPass) {
      if (gl.POLYGON_OFFSET_FILL) gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.disable(gl.SCISSOR_TEST);
      gl.colorMask(true, true, true, true);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    this._inShadowPass = false;
  }

  beginFrame(clearColor = [0.05, 0.07, 0.12, 1.0], _depth = 1.0, frameOptions = null) {
    if (this._isGlUnavailable()) return;
    const gl = this.gl;
    if (this._inShadowPass) this.endShadowPass();
    this.frameTriangles = 0;
    if (this.extTimerQuery && typeof gl.createQuery === 'function') {
      const disjoint = this._timerQueries.length > 0 ? gl.getParameter(this.extTimerQuery.GPU_DISJOINT_EXT) : false;
      while (this._timerQueries.length > 0) {
        const q = this._timerQueries[0];
        const avail = gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE);
        if (avail && !disjoint) {
          const ns = Number(gl.getQueryParameter(q, gl.QUERY_RESULT));
          if (Number.isFinite(ns) && ns >= 0 && ns < 5e8) {
            this.lastGpuFrameTimeMs = Number((ns * 1e-6).toFixed(2));
          }
          gl.deleteQuery(q);
          this._timerQueries.shift();
        } else if (disjoint) {
          gl.deleteQuery(q);
          this._timerQueries.shift();
        } else {
          break;
        }
      }
      if (this._timerQueries.length < 4 && !this._activeTimerQuery) {
        try {
          const q = gl.createQuery();
          gl.beginQuery(this.extTimerQuery.TIME_ELAPSED_EXT, q);
          this._activeTimerQuery = q;
        } catch {
          this._activeTimerQuery = null;
        }
      }
    }
    const wantHdr = frameOptions?.postProcess !== false && Boolean(this.hdrMsaaFbo && this.hdrResolveFbo);
    if (wantHdr && (!this._hdrTargetSize || this._hdrTargetSize[0] !== this.canvas.width || this._hdrTargetSize[1] !== this.canvas.height)) {
      this._createHdrBloomResources(this.canvas.width, this.canvas.height);
    }
    this._hdrActiveThisFrame = wantHdr && Boolean(this.hdrMsaaFbo);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this._hdrActiveThisFrame ? this.hdrMsaaFbo : null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    if (typeof gl.depthMask === 'function') gl.depthMask(true);
    gl.clearColor(clearColor[0], clearColor[1], clearColor[2], clearColor[3]);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | (gl.STENCIL_BUFFER_BIT || 0));
    gl.useProgram(this.program);
  }

  drawIndexed(mesh, modelMatrix, viewProjMatrix, lighting, texture, submeshRange = null) {
    if (this._isGlUnavailable() || !mesh?.gpuVertexBuffer || !mesh?.gpuIndexBuffer) return;
    const gl = this.gl;
    const isSkinned = mesh.vertexStride === 64;

    if (this._inShadowPass) {
      if (isSkinned && this.shadowSkinnedProgram) {
        gl.useProgram(this.shadowSkinnedProgram);
        gl.uniformMatrix4fv(this.shadowSkinnedUniforms.uModel, false, modelMatrix);
        gl.uniformMatrix4fv(this.shadowSkinnedUniforms.uViewProj, false, viewProjMatrix);
        this._bindBonePalette(lighting?.bonePalette, this.shadowSkinnedUniforms.uBoneTex);
      } else {
        gl.useProgram(this.shadowProgram);
        gl.uniformMatrix4fv(this.shadowUniforms.uModel, false, modelMatrix);
        gl.uniformMatrix4fv(this.shadowUniforms.uViewProj, false, viewProjMatrix);
      }
      this._bindVertexAttribs(mesh, false);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.gpuIndexBuffer);
      const indexType = mesh.indexType === 32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
      const bpi = mesh.indexType === 32 ? 4 : 2;
      const first = submeshRange ? (submeshRange.firstIndex >>> 0) : 0;
      const count = submeshRange ? (submeshRange.indexCount >>> 0) : (mesh.indexCount >>> 0);
      if (count > 0) gl.drawElements(gl.TRIANGLES, count, indexType, first * bpi);
      return;
    }

    if (isSkinned && this.skinnedProgram) {
      gl.useProgram(this.skinnedProgram);
      gl.uniformMatrix4fv(this.skinnedUniforms.uModel, false, modelMatrix);
      this._bindSharedMaterialAndUniforms(this.skinnedUniforms, viewProjMatrix, lighting, texture, mesh);
      this._bindBonePalette(lighting?.bonePalette, this.skinnedUniforms.uBoneTex);
    } else {
      gl.useProgram(this.program);
      gl.uniformMatrix4fv(this.uniforms.uModel, false, modelMatrix);
      this._bindSharedMaterialAndUniforms(this.uniforms, viewProjMatrix, lighting, texture, mesh);
    }
    this._bindVertexAttribs(mesh, false);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.gpuIndexBuffer);
    const indexType = mesh.indexType === 32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    const bytesPerIndex = mesh.indexType === 32 ? 4 : 2;
    const firstIndex = submeshRange ? (submeshRange.firstIndex >>> 0) : 0;
    const count = submeshRange ? (submeshRange.indexCount >>> 0) : (mesh.indexCount >>> 0);
    if (count > 0) {
      gl.drawElements(gl.TRIANGLES, count, indexType, firstIndex * bytesPerIndex);
      this.frameTriangles += (count / 3) | 0;
    }
  }

  drawMeshInstanced(mesh, instanceMatrices, instanceCount, viewProjMatrix, lighting, texture, submeshRange = null) {
    const count = Math.max(0, instanceCount | 0);
    if (this._isGlUnavailable() || count === 0 || !mesh?.gpuVertexBuffer || !mesh?.gpuIndexBuffer) return;
    const gl = this.gl;

    if (this._inShadowPass) {
      gl.useProgram(this.shadowInstProgram);
      gl.uniformMatrix4fv(this.shadowInstUniforms.uViewProj, false, viewProjMatrix);
    } else {
      gl.useProgram(this.instancedProgram);
      this._bindSharedMaterialAndUniforms(this.instancedUniforms, viewProjMatrix, lighting, texture, mesh);
    }
    this._bindVertexAttribs(mesh, true);

    const neededFloats = count * 16;
    const neededBytes = neededFloats * 4;
    const src = instanceMatrices.length === neededFloats
      ? instanceMatrices
      : instanceMatrices.subarray(0, neededFloats);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceVbo);
    if (neededBytes > this.instanceVboByteCapacity) {
      this.instanceVboByteCapacity = Math.max(neededBytes, 64 * 1024);
      gl.bufferData(gl.ARRAY_BUFFER, this.instanceVboByteCapacity, gl.DYNAMIC_DRAW);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, src);

    for (let col = 0; col < 4; col++) {
      const loc = 3 + col;
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 64, col * 16);
      gl.vertexAttribDivisor(loc, 1);
    }

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.gpuIndexBuffer);
    const indexType = mesh.indexType === 32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    const bytesPerIndex = mesh.indexType === 32 ? 4 : 2;
    const firstIndex = submeshRange ? (submeshRange.firstIndex >>> 0) : 0;
    const idxCount = submeshRange ? (submeshRange.indexCount >>> 0) : (mesh.indexCount >>> 0);
    if (idxCount > 0) {
      gl.drawElementsInstanced(gl.TRIANGLES, idxCount, indexType, firstIndex * bytesPerIndex, count);
      this.frameTriangles += ((idxCount / 3) | 0) * count;
    }

    for (let col = 0; col < 4; col++) {
      const loc = 3 + col;
      gl.vertexAttribDivisor(loc, 0);
      gl.disableVertexAttribArray(loc);
    }
    gl.useProgram(this.program);
  }

  _runBloomAndComposite() {
    const gl = this.gl;
    if (!this.postPrograms || this.bloomTargets.length < 5 || !this.hdrResolveTex) return;
    const sw = Math.max(1, this.canvas.width);
    const sh = Math.max(1, this.canvas.height);

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.hdrMsaaFbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.hdrResolveFbo);
    gl.blitFramebuffer(0, 0, sw, sh, 0, 0, sw, sh, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    if (this.hdrResolveDepthTex && this._aoEnabled !== false) {
      if (!this._depthBlitChecked && typeof gl.getError === 'function') gl.getError();
      gl.blitFramebuffer(0, 0, sw, sh, 0, 0, sw, sh, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      if (!this._depthBlitChecked) {
        this._depthBlitChecked = true;
        if (typeof gl.getError === 'function' && gl.getError() !== gl.NO_ERROR) {
          gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.TEXTURE_2D, null, 0);
          gl.deleteTexture(this.hdrResolveDepthTex);
          this.hdrResolveDepthTex = null;
          if (this.capabilities) this.capabilities.ambientOcclusion = false;
        }
      }
    }

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    if (this.emptyVao) gl.bindVertexArray(this.emptyVao);

    const [bt0, bt1, bt2, btUp4, btUp2] = this.bloomTargets;

    const runPass = (progObj, srcTex, targetFbo, w, h, extra) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo);
      gl.viewport(0, 0, w, h);
      gl.useProgram(progObj.prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, srcTex);
      if (progObj.locs.uSrc) gl.uniform1i(progObj.locs.uSrc, 0);
      if (progObj.locs.uTexelSize) gl.uniform2f(progObj.locs.uTexelSize, 1 / Math.max(1, extra?.srcW || w), 1 / Math.max(1, extra?.srcH || h));
      if (progObj.locs.uThreshold) gl.uniform1f(progObj.locs.uThreshold, 0.92);
      if (progObj.locs.uBloom && extra?.bloomTex) {
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, extra.bloomTex);
        gl.uniform1i(progObj.locs.uBloom, 1);
      }
      if (progObj.locs.uDepthTex && extra?.depthTex) {
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, extra.depthTex);
        gl.uniform1i(progObj.locs.uDepthTex, 2);
      }
      if (progObj.locs.uIntensity) gl.uniform1f(progObj.locs.uIntensity, 0.30);
      const cg = this._colorGrade || { brightness: 1.0, contrast: 1.0, saturation: 1.0, colorProfile: 0, colorTemp: 0.0, sharpness: 0.0, gamma: this._lastGamma || 2.2 };
      if (progObj.locs.uGamma) gl.uniform1f(progObj.locs.uGamma, cg.gamma ?? this._lastGamma ?? 2.2);
      if (progObj.locs.uColorGradeA) gl.uniform4f(progObj.locs.uColorGradeA, cg.brightness ?? 1.0, cg.contrast ?? 1.0, cg.saturation ?? 1.0, cg.colorProfile ?? 0);
      if (progObj.locs.uColorGradeB) gl.uniform4f(progObj.locs.uColorGradeB, cg.colorTemp ?? 0.0, cg.sharpness ?? 0.0, extra?.aoStrength || 0.0, 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    runPass(this.postPrograms.prefilter, this.hdrResolveTex, bt0.fbo, bt0.w, bt0.h, { srcW: sw, srcH: sh });
    runPass(this.postPrograms.down, bt0.tex, bt1.fbo, bt1.w, bt1.h, { srcW: bt0.w, srcH: bt0.h });
    runPass(this.postPrograms.down, bt1.tex, bt2.fbo, bt2.w, bt2.h, { srcW: bt1.w, srcH: bt1.h });
    runPass(this.postPrograms.up, bt2.tex, btUp4.fbo, btUp4.w, btUp4.h, { srcW: bt2.w, srcH: bt2.h });
    runPass(this.postPrograms.up, btUp4.tex, btUp2.fbo, btUp2.w, btUp2.h, { srcW: btUp4.w, srcH: btUp4.h });
    const aoStr = (this._aoEnabled !== false && this.hdrResolveDepthTex) ? 0.42 : 0.0;
    runPass(this.postPrograms.composite, this.hdrResolveTex, null, sw, sh, { bloomTex: btUp2.tex, depthTex: this.hdrResolveDepthTex || this.dummyTexture, aoStrength: aoStr });

    if (this.emptyVao) gl.bindVertexArray(null);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  endFrame() {
    if (!this._isGlUnavailable()) {
      if (this._hdrActiveThisFrame) {
        this._runBloomAndComposite();
      }
      if (this._activeTimerQuery && this.extTimerQuery) {
        try {
          this.gl.endQuery(this.extTimerQuery.TIME_ELAPSED_EXT);
          this._timerQueries.push(this._activeTimerQuery);
        } catch { }
        this._activeTimerQuery = null;
      }
      if (typeof this.gl.disable === 'function') this.gl.disable(this.gl.CULL_FACE);
      if (typeof this.gl.depthMask === 'function') this.gl.depthMask(true);
      if (typeof this.gl.blendFunc === 'function') {
        this.gl.blendFunc(this.gl.SRC_ALPHA, this.gl.ONE_MINUS_SRC_ALPHA);
      }
    }
  }

  dispose() {
    super.dispose();
    if (!this.gl) return;
    const gl = this.gl;

    for (const b of this.allocatedBuffers) gl.deleteBuffer(b);
    for (const t of this.allocatedTextures) gl.deleteTexture(t);
    this._destroyHdrBloomResources();
    if (this.shadowDepthTex) gl.deleteTexture(this.shadowDepthTex);
    if (this.shadowFbo) gl.deleteFramebuffer(this.shadowFbo);
    if (this.dummyTexture) gl.deleteTexture(this.dummyTexture);
    if (this.dummyNormalTexture) gl.deleteTexture(this.dummyNormalTexture);
    if (this.dummyBlackTexture) gl.deleteTexture(this.dummyBlackTexture);
    if (this.dummyCubeTexture) gl.deleteTexture(this.dummyCubeTexture);
    if (this.dummyArrayTexture) gl.deleteTexture(this.dummyArrayTexture);
    if (this.boneTex) { gl.deleteTexture(this.boneTex); this.boneTex = null; }
    for (const p of [this.program, this.skinnedProgram, this.instancedProgram, this.shadowProgram, this.shadowSkinnedProgram, this.shadowInstProgram]) {
      if (p) gl.deleteProgram(p);
    }
    if (this.postPrograms) {
      for (const p of Object.values(this.postPrograms)) gl.deleteProgram(p.prog);
    }
    if (this.emptyVao && typeof gl.deleteVertexArray === 'function') {
      gl.deleteVertexArray(this.emptyVao);
      this.emptyVao = null;
    }
    if (this._activeTimerQuery && typeof gl.deleteQuery === 'function') {
      try { gl.deleteQuery(this._activeTimerQuery); } catch { }
      this._activeTimerQuery = null;
    }
    for (const q of this._timerQueries) {
      try { gl.deleteQuery?.(q); } catch { }
    }
    this._timerQueries.length = 0;

    if (this.canvas && typeof this.canvas.removeEventListener === 'function') {
      if (this._onContextLost) this.canvas.removeEventListener('webglcontextlost', this._onContextLost);
      if (this._onContextRestored) this.canvas.removeEventListener('webglcontextrestored', this._onContextRestored);
      this._onContextLost = null;
      this._onContextRestored = null;
    }
    this.allocatedBuffers.clear();
    this.allocatedTextures.clear();
    this.gl = null;
  }
}

Object.assign(WebGL2Backend.prototype, webgl2ResourceMethods);
