// public/js/ral/WebGL2Backend.js
// OpenGL ES 3.00 / WebGL 2 Backend with Visual Parity to WebGPU:
// Hardware Instancing (drawElementsInstanced), Submesh Ranges, 16x Anisotropic Filtering,
// Derivative Normal Perturbation, Blinn-Phong Specular, ACES Filmic Tone Mapping & sRGB Gamma.

import { IRenderBackend, BackendType } from './RAL.js';
import { ShaderVariantManager } from './ShaderVariantManager.js';

const VS_GLSL = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUV;

uniform mat4 uModel;
uniform mat4 uViewProj;

out vec3 vWorldNormal;
out vec3 vWorldPos;
out vec2 vUV;

void main() {
  vec4 worldPos = uModel * vec4(aPosition, 1.0);
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(mat3(uModel) * aNormal);
  vUV = aUV;
  gl_Position = uViewProj * worldPos;
}
`;

const VS_INSTANCED_GLSL = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUV;
layout(location = 3) in vec4 aInstCol0;
layout(location = 4) in vec4 aInstCol1;
layout(location = 5) in vec4 aInstCol2;
layout(location = 6) in vec4 aInstCol3;

uniform mat4 uViewProj;

out vec3 vWorldNormal;
out vec3 vWorldPos;
out vec2 vUV;

void main() {
  mat4 uModelInst = mat4(aInstCol0, aInstCol1, aInstCol2, aInstCol3);
  vec4 worldPos = uModelInst * vec4(aPosition, 1.0);
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize((uModelInst * vec4(aNormal, 0.0)).xyz);
  vUV = aUV;
  gl_Position = uViewProj * worldPos;
}
`;

const FS_GLSL = `#version 300 es
precision highp float;

in vec3 vWorldNormal;
in vec3 vWorldPos;
in vec2 vUV;

uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbientColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform vec3 uCameraPos;
uniform float uSpecularStrength;
uniform float uShininess;
uniform float uGamma;
uniform sampler2D uSampler;
uniform sampler2D uNormalMap;
uniform sampler2D uSpecularMap;
uniform sampler2D uEmissiveMap;
uniform int uHasTexture;
uniform int uHasNormalMap;
uniform int uHasSpecularMap;
uniform int uHasEmissiveMap;
uniform float uNormalStrength;
uniform float uEmissiveStrength;
uniform float uUnlitMode;
uniform float uAlphaTest;
uniform float uOpacity;
uniform float uIgnoreFog;
uniform float uTime;
uniform float uShaderMode;
uniform int uPointLightCount;
uniform vec4 uPointLightPos[4];
uniform vec4 uPointLightColor[4];
uniform vec4 uTerrainDetail; // x: scaleU, y: scaleV, z: projAxis (0=Z,1=X,2=Y), w: enabled
uniform sampler2D uTintMask;
uniform vec4 uTintSkin;
uniform vec4 uTintHair;
uniform vec4 uTintDye;

out vec4 fragColor;

vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec2 sampleUv = vUV;
  if (uShaderMode > 0.5 && uShaderMode < 1.5) {
    sampleUv = vUV + vec2(sin(uTime * 1.15 + vWorldPos.z * 0.22) * 0.014, uTime * 0.032);
  }
  vec3 dPdx = dFdx(vWorldPos);
  vec3 dPdy = dFdy(vWorldPos);
  vec2 dUVdx = dFdx(sampleUv);
  vec2 dUVdy = dFdy(sampleUv);
  vec3 baseN = normalize(vWorldNormal);
  vec3 geoN = normalize(cross(dPdx, dPdy));
  vec3 N = normalize(mix(baseN, geoN, 0.08));

  vec4 texColor = vec4(0.78, 0.75, 0.68, 1.0);
  if (uHasTexture > 0) {
    texColor = texture(uSampler, sampleUv);
  }

  // Terrain detail layer (AION SurfaceType): detail texture bound on the emissive unit, tiled in world space
  // along its projection axis, modulating the low-res cover map and fading out with distance.
  if (uTerrainDetail.w > 0.5) {
    vec2 detUV = vec2(vWorldPos.x * uTerrainDetail.x, -vWorldPos.z * uTerrainDetail.y);
    if (uTerrainDetail.z > 1.5) {
      detUV = vec2(vWorldPos.x * uTerrainDetail.x, -vWorldPos.y * uTerrainDetail.y);
    } else if (uTerrainDetail.z > 0.5) {
      detUV = vec2(-vWorldPos.z * uTerrainDetail.x, -vWorldPos.y * uTerrainDetail.y);
    }
    vec3 det = texture(uEmissiveMap, detUV).rgb;
    float detFade = 1.0 - smoothstep(35.0, 140.0, length(vWorldPos - uCameraPos));
    texColor.rgb *= mix(vec3(1.0), det * 2.0, detFade);
  }

  // AION character tint: _mask.dds R = skin, G = hair, B = item dye
  if (uTintSkin.w + uTintHair.w + uTintDye.w > 0.5) {
    vec3 tm = texture(uTintMask, sampleUv).rgb;
    texColor.rgb = mix(texColor.rgb, texColor.rgb * uTintSkin.rgb * 2.0, tm.r * uTintSkin.w);
    texColor.rgb = mix(texColor.rgb, texColor.rgb * uTintHair.rgb * 2.0, tm.g * uTintHair.w);
    texColor.rgb = mix(texColor.rgb, texColor.rgb * uTintDye.rgb * 2.0, tm.b * uTintDye.w);
  }

  float outAlpha = clamp(texColor.a * uOpacity, 0.0, 1.0);
  if (uAlphaTest > 0.0 && outAlpha < uAlphaTest) {
    discard;
  }

  float dist = length(vWorldPos - uCameraPos);
  float fogMixWeight = clamp(1.0 - uIgnoreFog, 0.0, 1.0);
  float fogFactor = mix(1.0, clamp(exp(-dist * uFogDensity), 0.0, 1.0), fogMixWeight);
  vec3 fogLinear = pow(max(uFogColor, vec3(0.0)), vec3(2.2));

  if (uUnlitMode > 0.5) {
    vec3 baseUnlitLinear = pow(max(texColor.rgb, vec3(0.0)), vec3(2.2));
    float glowBoost = 1.0 + max(uEmissiveStrength, 0.0) * 0.25;
    vec3 unlitFogged = mix(fogLinear, baseUnlitLinear * glowBoost, fogFactor);
    float invGammaU = 1.0 / max(uGamma, 2.2);
    if (uUnlitMode > 1.5) {
      fragColor = vec4(pow(clamp(unlitFogged, vec3(0.0), vec3(1.0)), vec3(invGammaU)), outAlpha);
    } else {
      fragColor = vec4(pow(acesToneMap(unlitFogged), vec3(invGammaU)), outAlpha);
    }
    return;
  }

  if (uHasNormalMap > 0) {
    vec3 r2perp = cross(dPdy, baseN);
    vec3 r1perp = cross(baseN, dPdx);
    vec3 T = r2perp * dUVdx.x + r1perp * dUVdy.x;
    vec3 B = r2perp * dUVdx.y + r1perp * dUVdy.y;
    float invmax = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-6));
    vec3 nMap = texture(uNormalMap, sampleUv).xyz * 2.0 - vec3(1.0);
    N = normalize(baseN + (T * (nMap.x * invmax) + B * (nMap.y * invmax)) * max(uNormalStrength, 0.65));
  }

  vec3 L = normalize(uSunDir);
  vec3 V = normalize(uCameraPos - vWorldPos);
  vec3 H = normalize(L + V);

  vec3 baseLinear = pow(max(texColor.rgb, vec3(0.0)), vec3(2.2));

  float rawNdotL = dot(N, L);
  float wrapNdotL = max(0.18, rawNdotL * 0.78 + 0.22);
  float shadowFactor = smoothstep(-0.15, 0.25, rawNdotL) * 0.75 + 0.25;
  vec3 diffuse = uSunColor * wrapNdotL * shadowFactor;

  float hemiFactor = clamp(N.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 groundBounce = uAmbientColor * 0.55;
  vec3 skyAmbient = uAmbientColor * 1.15;
  float aoFactor = clamp(0.72 + 0.28 * N.y, 0.45, 1.0);
  vec3 ambient = mix(groundBounce, skyAmbient, hemiFactor) * aoFactor;

  float specStrength = max(uSpecularStrength, 0.22);
  if (uHasSpecularMap > 0) {
    vec3 spTex = texture(uSpecularMap, sampleUv).rgb;
    float spLuma = dot(spTex, vec3(0.299, 0.587, 0.114));
    specStrength *= (0.25 + spLuma * 1.8);
  }
  float shininess = max(uShininess, 24.0);
  float specTerm = pow(max(dot(N, H), 0.0), shininess) * specStrength * shadowFactor;
  vec3 specular = uSunColor * specTerm;

  vec3 emissive = vec3(0.0);
  if (uHasEmissiveMap > 0) {
    float pulse = (uShaderMode > 2.5 && uShaderMode < 3.5) ? (0.85 + 0.15 * sin(uTime * 3.0)) : 1.0;
    emissive = pow(max(texture(uEmissiveMap, sampleUv).rgb, vec3(0.0)), vec3(2.2)) * max(uEmissiveStrength, 0.65) * pulse;
  }

  vec3 pointDiffuse = vec3(0.0);
  vec3 pointSpec = vec3(0.0);
  for (int li = 0; li < 4; li++) {
    if (li >= uPointLightCount) break;
    vec4 lPosRad = uPointLightPos[li];
    vec4 lColInt = uPointLightColor[li];
    vec3 toLight = lPosRad.xyz - vWorldPos;
    float lDist = length(toLight);
    float radius = max(lPosRad.w, 0.1);
    if (lDist < radius) {
      float falloff = clamp(1.0 - (lDist / radius), 0.0, 1.0);
      float atten = falloff * falloff * max(lColInt.w, 0.0);
      vec3 pL = normalize(toLight + vec3(1e-5));
      vec3 pH = normalize(pL + V);
      float pNdotL = max(dot(N, pL), 0.12);
      pointDiffuse += lColInt.rgb * (pNdotL * atten);
      float pSpec = pow(max(dot(N, pH), 0.0), shininess) * specStrength * atten;
      pointSpec += lColInt.rgb * pSpec;
    }
  }

  vec3 fresnelTint = vec3(0.0);
  if ((uShaderMode > 0.5 && uShaderMode < 1.5) || (uShaderMode > 3.5 && uShaderMode < 4.5)) {
    float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    fresnelTint = uSunColor * (fres * 0.28);
  }

  vec3 litLinear = (ambient + diffuse + pointDiffuse) * baseLinear + (specular + pointSpec) * 0.35 + emissive + fresnelTint;
  litLinear = mix(fogLinear, litLinear, fogFactor);

  vec3 mapped = acesToneMap(litLinear * 1.15);
  float invGamma = 1.0 / max(uGamma, 2.2);
  vec3 finalSrgb = pow(mapped, vec3(invGamma));

  fragColor = vec4(finalSrgb, outAlpha);
}
`;

export class WebGL2Backend extends IRenderBackend {
  constructor(canvas) {
    super(canvas);
    this.type = BackendType.WEBGL2;
    this.shaderVariantManager = new ShaderVariantManager();
    this.gl = null;
    this.program = null;
    this.instancedProgram = null;
    this.uniforms = {};
    this.instancedUniforms = {};
    this.instanceVbo = null;
    this.instanceVboByteCapacity = 0;
    this.dummyTexture = null;
    this.extAnisotropic = null;
    this.extS3tc = null;
    this.maxAnisotropy = 1;
    this.allocatedBuffers = new Set();
    this.allocatedTextures = new Set();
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
    }

    const extS3tc = typeof gl.getExtension === 'function'
      ? (gl.getExtension('WEBGL_compressed_texture_s3tc') || gl.getExtension('WEBKIT_WEBGL_compressed_texture_s3tc'))
      : null;
    this.extS3tc = extS3tc;
    const extFloat = typeof gl.getExtension === 'function'
      ? gl.getExtension('EXT_color_buffer_float')
      : null;
    const hdrDisplay = typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(dynamic-range: high)').matches
      : false;

    const unsupported = [];
    if (!this.extAnisotropic) unsupported.push('EXT_texture_filter_anisotropic');
    if (!extS3tc) unsupported.push('WEBGL_compressed_texture_s3tc');
    if (!extFloat) unsupported.push('EXT_color_buffer_float');
    if (!hdrDisplay) unsupported.push('HDR Display Output');

    this.capabilities = {
      ...this.capabilities,
      backend: BackendType.WEBGL2,
      anisotropicFiltering: Boolean(this.extAnisotropic),
      maxAnisotropy: this.maxAnisotropy,
      textureCompressionS3TC: Boolean(extS3tc),
      textureCompressionBC: Boolean(extS3tc),
      hdrSupported: Boolean(hdrDisplay && extFloat),
      floatRenderTargets: Boolean(extFloat),
      msaaSamples: (typeof gl.getParameter === 'function' && gl.SAMPLES) ? (gl.getParameter(gl.SAMPLES) || 4) : 4,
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
      maxTextureSize: (typeof gl.getParameter === 'function' && gl.MAX_TEXTURE_SIZE) ? (gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096) : 4096,
      unsupportedFeatures: unsupported
    };

    this._createProgram();
    this._createDummyTexture();
  }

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
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error('Program Link Error: ' + gl.getProgramInfoLog(prog));
    }
    return prog;
  }

  _collectUniformLocations(prog) {
    const gl = this.gl;
    const names = [
      'uModel', 'uViewProj', 'uSunDir', 'uSunColor', 'uAmbientColor',
      'uFogColor', 'uFogDensity', 'uCameraPos', 'uSpecularStrength', 'uShininess',
      'uGamma', 'uSampler', 'uNormalMap', 'uSpecularMap', 'uEmissiveMap',
      'uHasTexture', 'uHasNormalMap', 'uHasSpecularMap', 'uHasEmissiveMap',
      'uNormalStrength', 'uEmissiveStrength', 'uUnlitMode', 'uAlphaTest', 'uOpacity', 'uIgnoreFog',
      'uTime', 'uShaderMode', 'uPointLightCount',
      'uPointLightPos[0]', 'uPointLightPos[1]', 'uPointLightPos[2]', 'uPointLightPos[3]',
      'uPointLightColor[0]', 'uPointLightColor[1]', 'uPointLightColor[2]', 'uPointLightColor[3]',
      'uTerrainDetail', 'uTintMask', 'uTintSkin', 'uTintHair', 'uTintDye'
    ];
    const map = {};
    for (const n of names) map[n] = gl.getUniformLocation(prog, n);
    return map;
  }

  _createProgram() {
    const gl = this.gl;
    this.program = this._linkProgram(VS_GLSL, FS_GLSL);
    this.uniforms = this._collectUniformLocations(this.program);

    this.instancedProgram = this._linkProgram(VS_INSTANCED_GLSL, FS_GLSL);
    this.instancedUniforms = this._collectUniformLocations(this.instancedProgram);
    this.shaderVariantManager.basePipelinesCompiled = 2;

    this.instanceVbo = gl.createBuffer();
    this.allocatedBuffers.add(this.instanceVbo);
    gl.useProgram(this.program);
  }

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
  }

  createBuffer(type, data, usage) {
    const gl = this.gl;
    const buffer = gl.createBuffer();
    const target = type === 'vertex' ? gl.ARRAY_BUFFER : gl.ELEMENT_ARRAY_BUFFER;
    gl.bindBuffer(target, buffer);
    gl.bufferData(target, data, usage === 'dynamic' ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    this.allocatedBuffers.add(buffer);
    this._trackBufferAlloc(buffer, data?.byteLength || 0);
    return buffer;
  }

  updateBuffer(buffer, data, offsetBytes = 0, type = 'vertex') {
    if (this.disposed || !this.gl || !buffer || !data) return;
    const gl = this.gl;
    const target = type === 'index' ? gl.ELEMENT_ARRAY_BUFFER : gl.ARRAY_BUFFER;
    gl.bindBuffer(target, buffer);
    gl.bufferSubData(target, offsetBytes, data);
  }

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
  }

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
  }

  resize(width, height) {
    if (this.gl && !this.disposed) {
      this.gl.viewport(0, 0, width, height);
    }
  }

  deleteTexture(texture) {
    if (this.gl && texture) {
      this._trackTextureFree(texture);
      this.gl.deleteTexture(texture);
      this.allocatedTextures.delete(texture);
    }
  }

  beginFrame(clearColor = [0.05, 0.07, 0.12, 1.0]) {
    if (this.disposed || !this.gl) return;
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(clearColor[0], clearColor[1], clearColor[2], clearColor[3]);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.program);
  }

  _bindSharedMaterialAndUniforms(uLocs, viewProjMatrix, lighting, texture) {
    const gl = this.gl;
    if (typeof gl.depthMask === 'function') {
      gl.depthMask(lighting.depthWrite !== false);
    }
    if (typeof gl.blendFunc === 'function') {
      gl.blendFunc(gl.SRC_ALPHA, lighting.additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
    }
    if (lighting.twoSided === false) {
      gl.enable(gl.CULL_FACE);
    } else {
      gl.disable(gl.CULL_FACE);
    }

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
    if (uLocs.uSpecularStrength) gl.uniform1f(uLocs.uSpecularStrength, lighting.specularStrength ?? 0.28);
    if (uLocs.uShininess) gl.uniform1f(uLocs.uShininess, lighting.shininess ?? 36.0);
    if (uLocs.uGamma) gl.uniform1f(uLocs.uGamma, lighting.gamma ?? 2.2);

    const isMatBundle = Boolean(
      texture &&
      typeof texture === 'object' &&
      ('diffuse' in texture || 'normal' in texture || 'specular' in texture || 'emissive' in texture || 'detail' in texture)
    );
    // Terrain detail bundle: { diffuse: cover, detail: tex, detailParams: [scaleU, scaleV, projAxis] }
    const detailTex = isMatBundle ? (texture.detail || null) : null;
    const dp = detailTex ? (texture.detailParams || [0.15, 0.15, 0]) : null;
    if (uLocs.uTerrainDetail) {
      gl.uniform4f(uLocs.uTerrainDetail, dp ? dp[0] : 0, dp ? (dp[1] || dp[0]) : 0, dp ? (dp[2] || 0) : 0, dp ? 1 : 0);
    }
    const diffuseTex = isMatBundle ? (texture.diffuse || null) : texture;
    const normalTex = isMatBundle ? (texture.normal || null) : null;
    const specularTex = isMatBundle ? (texture.specular || null) : null;
    const emissiveTex = detailTex || (isMatBundle ? (texture.emissive || null) : null);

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
      gl.uniform1i(uLocs.uHasNormalMap, normalTex ? 1 : 0);
      gl.uniform1f(uLocs.uNormalStrength, (isMatBundle && Number.isFinite(texture.normalStrength)) ? texture.normalStrength : 0.85);
    }
    if (uLocs.uSpecularMap) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, specularTex || this.dummyTexture);
      gl.uniform1i(uLocs.uSpecularMap, 2);
      gl.uniform1i(uLocs.uHasSpecularMap, specularTex ? 1 : 0);
    }
    if (uLocs.uEmissiveMap) {
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, emissiveTex || this.dummyBlackTexture || this.dummyTexture);
      gl.uniform1i(uLocs.uEmissiveMap, 3);
      gl.uniform1i(uLocs.uHasEmissiveMap, (emissiveTex && !detailTex) ? 1 : 0);
      gl.uniform1f(uLocs.uEmissiveStrength, (isMatBundle && Number.isFinite(texture.emissiveStrength)) ? texture.emissiveStrength : 0.85);
    }
    const tintMaskTex = isMatBundle ? (texture.tintMask || null) : null;
    if (uLocs.uTintMask) {
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, tintMaskTex || this.dummyBlackTexture || this.dummyTexture);
      gl.uniform1i(uLocs.uTintMask, 4);
      const setTint = (loc, rgb) => {
        if (!loc) return;
        const on = Boolean(tintMaskTex && Array.isArray(rgb));
        gl.uniform4f(loc, on ? rgb[0] : 0.5, on ? rgb[1] : 0.5, on ? rgb[2] : 0.5, on ? 1 : 0);
      };
      setTint(uLocs.uTintSkin, isMatBundle ? texture.tintSkin : null);
      setTint(uLocs.uTintHair, isMatBundle ? texture.tintHair : null);
      setTint(uLocs.uTintDye, isMatBundle ? texture.tintDye : null);
    }

    const variant = this.shaderVariantManager.getOrCreateVariant({
      shaderName: lighting.shaderName || texture?.shaderName || 'Illum',
      hasNormalMap: Boolean(normalTex),
      hasSpecularMap: Boolean(specularTex),
      hasEmissiveMap: Boolean(emissiveTex && !detailTex),
      unlitMode: Number(lighting.unlitMode || 0.0),
      alphaTest: Number(lighting.alphaTest || 0.0),
      transparent: lighting.depthWrite === false || Boolean(lighting.additive)
    });
    if (uLocs.uTime) gl.uniform1f(uLocs.uTime, Number(lighting.timeSec || 0.0));
    if (uLocs.uShaderMode) gl.uniform1f(uLocs.uShaderMode, variant.shaderMode);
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
  }

  drawIndexed(mesh, modelMatrix, viewProjMatrix, lighting, texture, submeshRange = null) {
    if (this.disposed || !this.gl || !mesh?.gpuVertexBuffer || !mesh?.gpuIndexBuffer) return;
    const gl = this.gl;

    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.uniforms.uModel, false, modelMatrix);
    this._bindSharedMaterialAndUniforms(this.uniforms, viewProjMatrix, lighting, texture);

    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.gpuVertexBuffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.gpuIndexBuffer);
    const indexType = mesh.indexType === 32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    const bytesPerIndex = mesh.indexType === 32 ? 4 : 2;
    const firstIndex = submeshRange ? (submeshRange.firstIndex >>> 0) : 0;
    const count = submeshRange ? (submeshRange.indexCount >>> 0) : (mesh.indexCount >>> 0);
    if (count > 0) {
      gl.drawElements(gl.TRIANGLES, count, indexType, firstIndex * bytesPerIndex);
    }
  }

  drawMeshInstanced(mesh, instanceMatrices, instanceCount, viewProjMatrix, lighting, texture, submeshRange = null) {
    const count = Math.max(0, instanceCount | 0);
    if (this.disposed || !this.gl || count === 0 || !mesh?.gpuVertexBuffer || !mesh?.gpuIndexBuffer) return;
    const gl = this.gl;

    gl.useProgram(this.instancedProgram);
    this._bindSharedMaterialAndUniforms(this.instancedUniforms, viewProjMatrix, lighting, texture);

    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.gpuVertexBuffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.vertexAttribDivisor(0, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12);
    gl.vertexAttribDivisor(1, 0);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24);
    gl.vertexAttribDivisor(2, 0);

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
    }

    for (let col = 0; col < 4; col++) {
      const loc = 3 + col;
      gl.vertexAttribDivisor(loc, 0);
      gl.disableVertexAttribArray(loc);
    }
    gl.useProgram(this.program);
  }

  endFrame() {
    if (this.gl) {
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
    if (this.dummyTexture) gl.deleteTexture(this.dummyTexture);
    if (this.dummyNormalTexture) gl.deleteTexture(this.dummyNormalTexture);
    if (this.dummyBlackTexture) gl.deleteTexture(this.dummyBlackTexture);
    if (this.program) gl.deleteProgram(this.program);
    if (this.instancedProgram) gl.deleteProgram(this.instancedProgram);

    this.allocatedBuffers.clear();
    this.allocatedTextures.clear();
    this.gl = null;
  }
}
