// frontend/js/ral/webgl2/WebGL2Resources.js
// WebGL 2 program linking, uniform binding, vertex attribute setup, shadow/HDR FBOs, and buffer/texture lifecycle.

import {
  SHADOW_RES,
  VS_GLSL,
  VS_SKINNED_GLSL,
  VS_INSTANCED_GLSL,
  FS_GLSL,
  VS_SHADOW_GLSL,
  VS_SHADOW_SKINNED_GLSL,
  VS_SHADOW_INST_GLSL,
  FS_SHADOW_GLSL,
  VS_POST_GLSL,
  FS_PREFILTER_GLSL,
  FS_KAWASE_DOWN_GLSL,
  FS_KAWASE_UP_GLSL,
  FS_COMPOSITE_GLSL
} from '../shaders/WebGL2Shaders.js';

export const webgl2ResourceMethods = {
  _linkProgram(vsSource, fsSource) {
    const gl = this.gl;
    const vs = gl.createShader(gl.VERTEX_SHADER);
    gl.shaderSource(vs, vsSource);
    gl.compileShader(vs);
    if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
      throw new Error('VS Error: ' + gl.getShaderInfoLog(vs));
    }
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    gl.shaderSource(fs, fsSource);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      throw new Error('FS Error: ' + gl.getShaderInfoLog(fs));
    }
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    const linked = gl.getProgramParameter(prog, gl.LINK_STATUS);
    if (typeof gl.detachShader === 'function') {
      gl.detachShader(prog, vs);
      gl.detachShader(prog, fs);
    }
    if (typeof gl.deleteShader === 'function') {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    }
    if (!linked) {
      throw new Error('Program Link Error: ' + gl.getProgramInfoLog(prog));
    }
    return prog;
  },

  _collectUniformLocations(prog) {
    const gl = this.gl;
    const names = [
      'uModel', 'uViewProj', 'uSunDir', 'uSunColor', 'uAmbientColor',
      'uFogColor', 'uFogDensity', 'uCameraPos', 'uSpecularStrength', 'uShininess',
      'uGamma', 'uSampler', 'uNormalMap', 'uSpecularMap', 'uEmissiveMap', 'uTintMask',
      'uEnvCube', 'uDetailArray', 'uShadowMap',
      'uHasTexture', 'uHasNormalMap', 'uHasSpecularMap', 'uHasEmissiveMap',
      'uNormalStrength', 'uSpecularGain', 'uDiffuseGain', 'uEmissiveStrength', 'uUnlitMode', 'uAlphaTest', 'uOpacity', 'uIgnoreFog',
      'uTime', 'uShaderMode', 'uHasVertexTangents', 'uNormalIsBc5', 'uHasEnvCube', 'uHasDetailArray',
      'uDetailArrayScales', 'uPointLightCount',
      'uPointLightPos[0]', 'uPointLightPos[1]', 'uPointLightPos[2]', 'uPointLightPos[3]',
      'uPointLightColor[0]', 'uPointLightColor[1]', 'uPointLightColor[2]', 'uPointLightColor[3]',
      'uTerrainDetail', 'uTintSkin', 'uTintHair', 'uTintEye', 'uTintLip', 'uTintDye',
      'uShadowMat0', 'uShadowMat1', 'uCascadeParams', 'uColorGradeA', 'uColorGradeB', 'uBoneTex'
    ];
    const map = {};
    for (const n of names) map[n] = gl.getUniformLocation(prog, n);
    return map;
  },

  _createProgram() {
    const gl = this.gl;
    this.program = this._linkProgram(VS_GLSL, FS_GLSL);
    this.uniforms = this._collectUniformLocations(this.program);

    this.skinnedProgram = this._linkProgram(VS_SKINNED_GLSL, FS_GLSL);
    this.skinnedUniforms = this._collectUniformLocations(this.skinnedProgram);

    this.instancedProgram = this._linkProgram(VS_INSTANCED_GLSL, FS_GLSL);
    this.instancedUniforms = this._collectUniformLocations(this.instancedProgram);

    this.shadowProgram = this._linkProgram(VS_SHADOW_GLSL, FS_SHADOW_GLSL);
    this.shadowUniforms = {
      uModel: gl.getUniformLocation(this.shadowProgram, 'uModel'),
      uViewProj: gl.getUniformLocation(this.shadowProgram, 'uViewProj')
    };
    this.shadowSkinnedProgram = this._linkProgram(VS_SHADOW_SKINNED_GLSL, FS_SHADOW_GLSL);
    this.shadowSkinnedUniforms = {
      uModel: gl.getUniformLocation(this.shadowSkinnedProgram, 'uModel'),
      uViewProj: gl.getUniformLocation(this.shadowSkinnedProgram, 'uViewProj'),
      uBoneTex: gl.getUniformLocation(this.shadowSkinnedProgram, 'uBoneTex')
    };
    this.shadowInstProgram = this._linkProgram(VS_SHADOW_INST_GLSL, FS_SHADOW_GLSL);
    this.shadowInstUniforms = {
      uViewProj: gl.getUniformLocation(this.shadowInstProgram, 'uViewProj')
    };

    const mkPost = (fsSrc, names) => {
      const p = this._linkProgram(VS_POST_GLSL, fsSrc);
      const locs = {};
      for (const n of names) locs[n] = gl.getUniformLocation(p, n);
      return { prog: p, locs };
    };
    this.postPrograms = {
      prefilter: mkPost(FS_PREFILTER_GLSL, ['uSrc', 'uTexelSize', 'uThreshold']),
      down: mkPost(FS_KAWASE_DOWN_GLSL, ['uSrc', 'uTexelSize']),
      up: mkPost(FS_KAWASE_UP_GLSL, ['uSrc', 'uTexelSize']),
      composite: mkPost(FS_COMPOSITE_GLSL, ['uSrc', 'uBloom', 'uDepthTex', 'uTexelSize', 'uIntensity', 'uGamma', 'uColorGradeA', 'uColorGradeB'])
    };
    this.shaderVariantManager.basePipelinesCompiled = 10;

    this.instanceVbo = gl.createBuffer();
    this.allocatedBuffers.add(this.instanceVbo);
    if (typeof gl.createVertexArray === 'function') this.emptyVao = gl.createVertexArray();
    gl.useProgram(this.program);
  },

  _createDummyTexture() {
    const gl = this.gl;
    const mk = (rgba) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(rgba));
      return t;
    };
    this.dummyTexture = mk([255, 255, 255, 255]);
    this.dummyNormalTexture = mk([128, 128, 255, 255]);
    this.dummyBlackTexture = mk([0, 0, 0, 255]);

    if (!this.bonePaletteStaging || this.bonePaletteStaging.length < 1536) {
      this.bonePaletteStaging = new Float32Array(1536);
    }
    for (let b = 0; b < 128; b++) {
      const off = b * 12;
      this.bonePaletteStaging[off + 0] = 1; this.bonePaletteStaging[off + 1] = 0; this.bonePaletteStaging[off + 2] = 0; this.bonePaletteStaging[off + 3] = 0;
      this.bonePaletteStaging[off + 4] = 0; this.bonePaletteStaging[off + 5] = 1; this.bonePaletteStaging[off + 6] = 0; this.bonePaletteStaging[off + 7] = 0;
      this.bonePaletteStaging[off + 8] = 0; this.bonePaletteStaging[off + 9] = 0; this.bonePaletteStaging[off + 10] = 1; this.bonePaletteStaging[off + 11] = 0;
    }
    if (gl.RGBA32F && gl.FLOAT) {
      this.boneTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.boneTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 3, 128, 0, gl.RGBA, gl.FLOAT, this.bonePaletteStaging);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }

    if (gl.TEXTURE_CUBE_MAP) {
      this.dummyCubeTexture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.dummyCubeTexture);
      for (let f = 0; f < 6; f++) {
        gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([140, 170, 210, 255]));
      }
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    }

    if (gl.TEXTURE_2D_ARRAY && typeof gl.texImage3D === 'function') {
      this.dummyArrayTexture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.dummyArrayTexture);
      gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 128, 255]));
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    }
  },

  _createShadowResources() {
    const gl = this.gl;
    if (!gl.createFramebuffer) return;
    try {
      this.shadowDepthTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.shadowDepthTex);
      if (typeof gl.texStorage2D === 'function') {
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT32F || gl.DEPTH_COMPONENT24, SHADOW_RES, SHADOW_RES * 2);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24 || gl.DEPTH_COMPONENT, SHADOW_RES, SHADOW_RES * 2, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
      }
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (gl.TEXTURE_COMPARE_MODE && gl.COMPARE_REF_TO_TEXTURE) {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
      }
      this.shadowFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowDepthTex, 0);
      gl.drawBuffers?.([gl.NONE]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    } catch (e) {
      console.warn('[WebGL2Backend] Shadow atlas setup notice:', e.message);
      this.shadowFbo = null;
    }
  },

  _destroyHdrBloomResources() {
    const gl = this.gl;
    if (!gl) return;
    if (this.hdrMsaaFbo) gl.deleteFramebuffer(this.hdrMsaaFbo);
    if (this.hdrResolveFbo) gl.deleteFramebuffer(this.hdrResolveFbo);
    if (this.hdrColorRb) gl.deleteRenderbuffer(this.hdrColorRb);
    if (this.hdrDepthRb) gl.deleteRenderbuffer(this.hdrDepthRb);
    if (this.hdrResolveTex) gl.deleteTexture(this.hdrResolveTex);
    if (this.hdrResolveDepthTex) gl.deleteTexture(this.hdrResolveDepthTex);
    for (const bt of this.bloomTargets) {
      if (bt.fbo) gl.deleteFramebuffer(bt.fbo);
      if (bt.tex) gl.deleteTexture(bt.tex);
    }
    this.hdrMsaaFbo = this.hdrResolveFbo = this.hdrColorRb = this.hdrDepthRb = this.hdrResolveTex = this.hdrResolveDepthTex = null;
    this.bloomTargets = [];
    this._hdrTargetSize = null;
    this._depthBlitChecked = false;
  },

  _createHdrBloomResources(reqW = null, reqH = null) {
    const gl = this.gl;
    if (!gl.renderbufferStorageMultisample || !gl.blitFramebuffer || !gl.RGBA16F) return;
    try {
      this._destroyHdrBloomResources();
      const w = Math.max(1, Math.round(Number(reqW) || this.canvas.width || 1));
      const h = Math.max(1, Math.round(Number(reqH) || this.canvas.height || 1));
      let maxSamples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 4);
      if (typeof gl.getInternalformatParameter === 'function' && gl.SAMPLES) {
        try {
          const supported = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES);
          if (supported && typeof supported.length === 'number') {
            let best = 0;
            for (let i = 0; i < supported.length; i++) {
              if (supported[i] <= 4 && supported[i] > best) best = supported[i];
            }
            maxSamples = best;
          }
        } catch { }
      }
      const isComplete = () => (typeof gl.checkFramebufferStatus !== 'function')
        || gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;

      this.hdrMsaaFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.hdrMsaaFbo);
      this.hdrColorRb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.hdrColorRb);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, maxSamples, gl.RGBA16F, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.hdrColorRb);

      this.hdrDepthRb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.hdrDepthRb);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, maxSamples, gl.DEPTH24_STENCIL8, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, this.hdrDepthRb);
      if (!isComplete()) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        this._destroyHdrBloomResources();
        return;
      }

      this.hdrResolveFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.hdrResolveFbo);
      this.hdrResolveTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.hdrResolveTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.hdrResolveTex, 0);
      if (gl.DEPTH24_STENCIL8 && gl.DEPTH_STENCIL && gl.UNSIGNED_INT_24_8) {
        this.hdrResolveDepthTex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this.hdrResolveDepthTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH24_STENCIL8, w, h, 0, gl.DEPTH_STENCIL, gl.UNSIGNED_INT_24_8, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.TEXTURE_2D, this.hdrResolveDepthTex, 0);
        if (typeof gl.checkFramebufferStatus === 'function' && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.TEXTURE_2D, null, 0);
          gl.deleteTexture(this.hdrResolveDepthTex);
          this.hdrResolveDepthTex = null;
        }
      }

      if (!isComplete()) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        this._destroyHdrBloomResources();
        return;
      }

      for (const div of [2, 4, 8, 4, 2]) {
        const bw = Math.max(1, Math.floor(w / div));
        const bh = Math.max(1, Math.floor(h / div));
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, bw, bh, 0, gl.RGBA, gl.HALF_FLOAT, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        const fbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        this.bloomTargets.push({ w: bw, h: bh, tex, fbo });
        if (!isComplete()) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          this._destroyHdrBloomResources();
          return;
        }
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this._hdrTargetSize = [w, h];
    } catch (e) {
      console.warn('[WebGL2Backend] HDR MSAA FBO notice:', e.message);
      this._destroyHdrBloomResources();
    }
  },

  createBuffer(type, data, usage) {
    const gl = this.gl;
    const buffer = gl.createBuffer();
    const target = type === 'vertex' ? gl.ARRAY_BUFFER : gl.ELEMENT_ARRAY_BUFFER;
    gl.bindBuffer(target, buffer);
    gl.bufferData(target, data, usage === 'dynamic' ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    this.allocatedBuffers.add(buffer);
    this._trackBufferAlloc(buffer, data?.byteLength || 0);
    return buffer;
  },

  updateBuffer(buffer, data, offsetBytes = 0, type = 'vertex') {
    if (this.disposed || !this.gl || !buffer || !data) return;
    const gl = this.gl;
    const target = type === 'index' ? gl.ELEMENT_ARRAY_BUFFER : gl.ARRAY_BUFFER;
    gl.bindBuffer(target, buffer);
    gl.bufferSubData(target, offsetBytes, data);
  },

  deleteBuffer(bufOrMesh) {
    if (!this.gl || !bufOrMesh) return;
    const gl = this.gl;
    const del = (b) => {
      if (b && this.allocatedBuffers.has(b)) {
        this._trackBufferFree(b);
        gl.deleteBuffer(b);
        this.allocatedBuffers.delete(b);
      }
    };
    if (bufOrMesh.gpuVertexBuffer || bufOrMesh.gpuIndexBuffer) {
      del(bufOrMesh.gpuVertexBuffer);
      del(bufOrMesh.gpuIndexBuffer);
    } else {
      del(bufOrMesh);
    }
  },

  createTexture(image) {
    const gl = this.gl;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    if (this.extAnisotropic && this.maxAnisotropy > 1 && typeof gl.texParameterf === 'function') {
      gl.texParameterf(gl.TEXTURE_2D, this.extAnisotropic.TEXTURE_MAX_ANISOTROPY_EXT, this.maxAnisotropy);
    }
    this.allocatedTextures.add(texture);
    this._trackTextureAlloc(texture, (image.width || 1) * (image.height || 1) * 4);
    return texture;
  },

  deleteTexture(texture) {
    if (this.gl && texture) {
      this._trackTextureFree(texture);
      this.gl.deleteTexture(texture);
      this.allocatedTextures.delete(texture);
    }
  },

  _bindSharedMaterialAndUniforms(uLocs, viewProjMatrix, lighting, texture, mesh) {
    const gl = this.gl;
    if (typeof gl.depthMask === 'function') gl.depthMask(lighting.depthWrite !== false);
    if (typeof gl.blendFunc === 'function') gl.blendFunc(gl.SRC_ALPHA, lighting.additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
    if (lighting.twoSided === false) gl.enable(gl.CULL_FACE);
    else gl.disable(gl.CULL_FACE);

    gl.uniformMatrix4fv(uLocs.uViewProj, false, viewProjMatrix);
    gl.uniform3fv(uLocs.uSunDir, lighting.sunDir);
    gl.uniform3fv(uLocs.uSunColor, lighting.sunColor);
    gl.uniform3fv(uLocs.uAmbientColor, lighting.ambientColor);
    gl.uniform3fv(uLocs.uFogColor, lighting.fogColor);
    gl.uniform1f(uLocs.uFogDensity, lighting.fogDensity);
    if (uLocs.uUnlitMode) gl.uniform1f(uLocs.uUnlitMode, Number(lighting.unlitMode || 0.0));
    if (uLocs.uAlphaTest) gl.uniform1f(uLocs.uAlphaTest, Number(lighting.alphaTest || 0.0));
    if (uLocs.uOpacity) gl.uniform1f(uLocs.uOpacity, Number.isFinite(lighting.opacity) ? lighting.opacity : 1.0);
    if (uLocs.uIgnoreFog) gl.uniform1f(uLocs.uIgnoreFog, Number(lighting.ignoreFog || 0.0));
    if (uLocs.uCameraPos) gl.uniform3fv(uLocs.uCameraPos, lighting.cameraPos || [0.0, 25.0, 45.0]);
    const allowNorm = lighting.normalMapping !== false;
    const allowSpec = lighting.specularMapping !== false;
    const isWaterMat = /water/i.test(lighting.shaderName || texture?.shaderName || '');
    const isLowWater = isWaterMat && (lighting.waterQuality === 'LOW' || Number(lighting.waterQuality) === 0);
    if (uLocs.uSpecularStrength) gl.uniform1f(uLocs.uSpecularStrength, allowSpec ? (lighting.specularStrength ?? 0.28) : 0.0);
    if (uLocs.uShininess) gl.uniform1f(uLocs.uShininess, lighting.shininess ?? 36.0);
    const cg = lighting.colorGrading || this._colorGrade || null;
    this._lastGamma = cg?.gamma ?? lighting.gamma ?? 2.2;
    if (uLocs.uGamma) gl.uniform1f(uLocs.uGamma, this._lastGamma);
    if (uLocs.uColorGradeA) gl.uniform4f(uLocs.uColorGradeA, cg?.brightness ?? 1.0, cg?.contrast ?? 1.0, cg?.saturation ?? 1.0, cg?.colorProfile ?? 0.0);
    if (uLocs.uColorGradeB) {
      const fStart = Number.isFinite(Number(lighting.fogStart)) ? Math.max(0.0, Number(lighting.fogStart)) : 0.0;
      const fEnd = Number.isFinite(Number(lighting.fogEnd)) ? Math.max(0.0, Number(lighting.fogEnd)) : 0.0;
      gl.uniform4f(uLocs.uColorGradeB, cg?.colorTemp ?? 0.0, cg?.sharpness ?? 0.0, fStart, fEnd);
    }

    const isMatBundle = Boolean(
      texture &&
      typeof texture === 'object' &&
      ('diffuse' in texture || 'normal' in texture || 'specular' in texture || 'emissive' in texture || 'detail' in texture || 'detailArray' in texture)
    );
    const detailTex = isMatBundle ? (texture.detail || null) : null;
    const detailArrayTex = isMatBundle ? (texture.detailArray || null) : null;
    const dp = detailTex ? (texture.detailParams || [0.15, 0.15, 0]) : null;
    if (uLocs.uTerrainDetail) {
      gl.uniform4f(uLocs.uTerrainDetail, dp ? dp[0] : 0, dp ? (dp[1] || dp[0]) : 0, dp ? (dp[2] || 0) : 0, dp ? 1 : 0);
    }
    const diffuseTex = isMatBundle ? (texture.diffuse || null) : texture;
    const normalTex = isMatBundle ? (texture.normal || null) : null;
    const specularTex = isMatBundle ? (texture.specular || null) : null;
    const emissiveTex = detailTex || (isMatBundle ? (texture.emissive || null) : null);
    const envCubeTex = (isMatBundle ? texture.envCube : null) || lighting.envCubemap || null;

    gl.activeTexture(gl.TEXTURE0);
    if (diffuseTex) {
      gl.bindTexture(gl.TEXTURE_2D, diffuseTex);
      gl.uniform1i(uLocs.uHasTexture, 1);
    } else {
      gl.bindTexture(gl.TEXTURE_2D, this.dummyTexture);
      gl.uniform1i(uLocs.uHasTexture, 0);
    }
    gl.uniform1i(uLocs.uSampler, 0);

    if (uLocs.uNormalMap) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, normalTex || this.dummyNormalTexture || this.dummyTexture);
      gl.uniform1i(uLocs.uNormalMap, 1);
      gl.uniform1i(uLocs.uHasNormalMap, (normalTex && allowNorm) ? 1 : 0);
      gl.uniform1f(uLocs.uNormalStrength, allowNorm ? ((isMatBundle && Number.isFinite(texture.normalStrength)) ? texture.normalStrength : 0.85) : 0.0);
      if (uLocs.uNormalIsBc5) gl.uniform1f(uLocs.uNormalIsBc5, (normalTex && normalTex._isBc5) ? 1.0 : 0.0);
    }
    if (uLocs.uSpecularMap) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, specularTex || this.dummyTexture);
      gl.uniform1i(uLocs.uSpecularMap, 2);
      gl.uniform1i(uLocs.uHasSpecularMap, (specularTex && allowSpec) ? 1 : 0);
    }
    if (uLocs.uSpecularGain) {
      const rawSpecG = (isMatBundle && Number.isFinite(texture.specularGain)) ? texture.specularGain : 1.8;
      gl.uniform1f(uLocs.uSpecularGain, allowSpec ? (isLowWater ? rawSpecG * 0.45 : rawSpecG) : 0.0);
    }
    if (uLocs.uDiffuseGain) {
      gl.uniform1f(uLocs.uDiffuseGain, Number.isFinite(lighting.diffuseGain) ? lighting.diffuseGain : 1.0);
    }
    if (uLocs.uEmissiveMap) {
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, emissiveTex || this.dummyBlackTexture || this.dummyTexture);
      gl.uniform1i(uLocs.uEmissiveMap, 3);
      gl.uniform1i(uLocs.uHasEmissiveMap, (emissiveTex && !detailTex) ? 1 : 0);
      const matEm = (isMatBundle && Number.isFinite(texture.emissiveStrength)) ? texture.emissiveStrength : 0.0;
      const lightEm = Number.isFinite(lighting.emissiveStrength) ? lighting.emissiveStrength : 0.0;
      gl.uniform1f(uLocs.uEmissiveStrength, matEm < 0.0 ? matEm : (lightEm < 0.0 ? lightEm : Math.max(matEm, lightEm)));
    }
    const tintMaskTex = isMatBundle ? (texture.tintMask || null) : null;
    const variant = this.shaderVariantManager.getOrCreateVariant({
      shaderName: lighting.shaderName || texture?.shaderName || 'Illum',
      hasNormalMap: Boolean(normalTex),
      hasSpecularMap: Boolean(specularTex),
      hasEmissiveMap: Boolean(emissiveTex && !detailTex),
      unlitMode: Number(lighting.unlitMode || 0.0),
      alphaTest: Number(lighting.alphaTest || 0.0),
      transparent: lighting.depthWrite === false || Boolean(lighting.additive),
      hasSkinTint: Boolean(tintMaskTex && Array.isArray(texture?.tintSkin)),
      hasHairTint: Boolean(tintMaskTex && Array.isArray(texture?.tintHair)),
      isTerrainArray: Boolean(detailArrayTex)
    });
    if (uLocs.uTintMask) {
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, tintMaskTex || this.dummyBlackTexture || this.dummyTexture);
      gl.uniform1i(uLocs.uTintMask, 4);
      const setTint = (loc, rgb, requireMask = true) => {
        if (!loc) return;
        const on = Boolean((!requireMask || tintMaskTex) && Array.isArray(rgb));
        gl.uniform4f(loc, on ? rgb[0] : 0.5, on ? rgb[1] : 0.5, on ? rgb[2] : 0.5, on ? 1 : 0);
      };
      setTint(uLocs.uTintSkin, isMatBundle ? texture.tintSkin : null, true);
      setTint(uLocs.uTintHair, isMatBundle ? texture.tintHair : null, true);
      setTint(uLocs.uTintEye, isMatBundle ? texture.tintEye : null, true);
      setTint(uLocs.uTintLip, isMatBundle ? texture.tintLip : null, true);
      const waterTintRgb = (variant.shaderMode === 1 || variant.shaderMode === 8)
        ? ((isMatBundle && Array.isArray(texture.waterTint)) ? texture.waterTint : (Array.isArray(lighting.waterTint) ? lighting.waterTint : null))
        : null;
      setTint(uLocs.uTintDye, waterTintRgb || (isMatBundle ? texture.tintDye : null), !waterTintRgb);
    }
    if (uLocs.uEnvCube && gl.TEXTURE_CUBE_MAP) {
      gl.activeTexture(gl.TEXTURE5);
      const validCube = envCubeTex && envCubeTex._isCubemap;
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, validCube ? envCubeTex : this.dummyCubeTexture);
      gl.uniform1i(uLocs.uEnvCube, 5);
      if (uLocs.uHasEnvCube) gl.uniform1f(uLocs.uHasEnvCube, validCube ? 1.0 : 0.0);
    }
    if (uLocs.uDetailArray && gl.TEXTURE_2D_ARRAY) {
      gl.activeTexture(gl.TEXTURE6);
      const validArr = detailArrayTex && detailArrayTex._isArray;
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, validArr ? detailArrayTex : this.dummyArrayTexture);
      gl.uniform1i(uLocs.uDetailArray, 6);
      if (uLocs.uHasDetailArray) gl.uniform1f(uLocs.uHasDetailArray, validArr ? 1.0 : 0.0);
      if (uLocs.uDetailArrayScales) {
        const dScales = (isMatBundle && Array.isArray(texture.detailArrayScales)) ? texture.detailArrayScales : [0.15, 0.15];
        gl.uniform4f(uLocs.uDetailArrayScales, Number(dScales[0]) || 0.15, Number(dScales[1]) || 0.15, Number(detailArrayTex?._layerCount || 1), 0.0);
      }
    }
    if (uLocs.uShadowMap && this.shadowDepthTex) {
      gl.activeTexture(gl.TEXTURE7);
      gl.bindTexture(gl.TEXTURE_2D, this.shadowDepthTex);
      gl.uniform1i(uLocs.uShadowMap, 7);
    }
    if (uLocs.uShadowMat0) gl.uniformMatrix4fv(uLocs.uShadowMat0, false, this._shadowCascadeMat[0]);
    if (uLocs.uShadowMat1) gl.uniformMatrix4fv(uLocs.uShadowMat1, false, this._shadowCascadeMat[1]);
    if (uLocs.uCascadeParams) {
      gl.uniform4f(
        uLocs.uCascadeParams,
        this._shadowSplits[0],
        this._shadowSplits[1],
        (this._shadowsRenderedThisFrame && lighting.shadows !== false) ? 1.0 : 0.0,
        this._hdrActiveThisFrame ? 1.0 : 0.0
      );
    }

    if (uLocs.uTime) gl.uniform1f(uLocs.uTime, Number(lighting.timeSec || 0.0));
    if (uLocs.uShaderMode) gl.uniform1f(uLocs.uShaderMode, variant.shaderMode);
    if (uLocs.uHasVertexTangents) gl.uniform1f(uLocs.uHasVertexTangents, (mesh?.vertexStride === 48 || mesh?.vertexStride === 64) ? 1.0 : 0.0);

    const ptLights = Array.isArray(lighting.pointLights) ? lighting.pointLights : [];
    const ptCount = Math.min(4, ptLights.length);
    if (uLocs.uPointLightCount) gl.uniform1i(uLocs.uPointLightCount, ptCount);
    for (let li = 0; li < ptCount; li++) {
      const pl = ptLights[li];
      const pos = pl?.pos || [0, 0, 0];
      const col = pl?.color || [1, 0.85, 0.65];
      if (uLocs[`uPointLightPos[${li}]`]) {
        gl.uniform4f(uLocs[`uPointLightPos[${li}]`], Number(pos[0] || 0), Number(pos[1] || 0), Number(pos[2] || 0), Math.max(0.1, Number(pl?.radius || 8.0)));
      }
      if (uLocs[`uPointLightColor[${li}]`]) {
        gl.uniform4f(uLocs[`uPointLightColor[${li}]`], Number(col[0] ?? 1.0), Number(col[1] ?? 0.85), Number(col[2] ?? 0.65), Math.max(0, Number(pl?.intensity ?? 1.0)));
      }
    }
  },

  _bindVertexAttribs(mesh, instanced) {
    const gl = this.gl;
    const stride = mesh?.vertexStride === 64 ? 64 : (mesh?.vertexStride === 48 ? 48 : 32);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.gpuVertexBuffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 24);
    if (stride === 48 || stride === 64) {
      gl.enableVertexAttribArray(7);
      gl.vertexAttribPointer(7, 4, gl.SHORT, true, stride, 32);
      gl.enableVertexAttribArray(8);
      gl.vertexAttribPointer(8, 4, gl.UNSIGNED_BYTE, true, stride, 40);
      if (instanced) {
        gl.vertexAttribDivisor(7, 0);
        gl.vertexAttribDivisor(8, 0);
      }
    } else {
      gl.disableVertexAttribArray(7);
      gl.disableVertexAttribArray(8);
      gl.vertexAttrib4f(7, 1, 0, 0, 1);
      gl.vertexAttrib4f(8, 1, 1, 1, 1);
    }
    if (stride === 64) {
      gl.enableVertexAttribArray(9);
      gl.vertexAttribIPointer(9, 4, gl.UNSIGNED_BYTE, 64, 44);
      gl.enableVertexAttribArray(10);
      gl.vertexAttribPointer(10, 4, gl.UNSIGNED_BYTE, true, 64, 48);
      if (instanced) {
        gl.vertexAttribDivisor(9, 0);
        gl.vertexAttribDivisor(10, 0);
      }
    } else {
      gl.disableVertexAttribArray(9);
      gl.disableVertexAttribArray(10);
      if (typeof gl.vertexAttribI4ui === 'function') gl.vertexAttribI4ui(9, 0, 0, 0, 0);
      gl.vertexAttrib4f(10, 1, 0, 0, 0);
    }
    if (instanced) {
      gl.vertexAttribDivisor(0, 0);
      gl.vertexAttribDivisor(1, 0);
      gl.vertexAttribDivisor(2, 0);
    }
  },

  _bindBonePalette(bonePalette, uBoneTexLoc) {
    if (!this.boneTex || !this.gl) return;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE8);
    gl.bindTexture(gl.TEXTURE_2D, this.boneTex);
    if (bonePalette && bonePalette.length >= 12) {
      const numBones = Math.min(128, Math.floor(bonePalette.length / 12));
      const uploadFloats = numBones * 12;
      const src = bonePalette.length === uploadFloats ? bonePalette : bonePalette.subarray(0, uploadFloats);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 3, numBones, gl.RGBA, gl.FLOAT, src);
    } else if (this.bonePaletteStaging) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 3, 128, gl.RGBA, gl.FLOAT, this.bonePaletteStaging);
    }
    if (uBoneTexLoc !== null && uBoneTexLoc !== undefined) {
      gl.uniform1i(uBoneTexLoc, 8);
    }
  }
};
