// frontend/js/ral/shaders/WebGL2Shaders.js
// Dedicated GLSL ES 3.00 shader source library for WebGL2Backend (main PBR, skinned, instanced, CSM shadows, HDR bloom/ACES).

export const SHADOW_RES = 2048;

export const VS_GLSL = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUV;
layout(location = 7) in vec4 aTangent;
layout(location = 8) in vec4 aVColor;

uniform mat4 uModel;
uniform mat4 uViewProj;
uniform float uTime;
uniform float uShaderMode;
uniform float uUnlitMode;

out vec3 vWorldNormal;
out vec3 vWorldPos;
out vec2 vUV;
out vec4 vWorldTangent;
out vec4 vVColor;

void main() {
  vec4 worldPos = uModel * vec4(aPosition, 1.0);
  if (uShaderMode > 1.5 && uShaderMode < 2.5) {
    float tipWeight = clamp(1.0 - aUV.y, 0.0, 1.0);
    float swayAmp = (uUnlitMode > 1.5 ? 0.48 : 0.055) * tipWeight * tipWeight;
    float phase = worldPos.x * 0.045 + worldPos.z * 0.055 + worldPos.y * 0.035;
    float dx = sin(uTime * 0.92 + phase) * swayAmp + sin(uTime * 1.85 + phase * 1.7) * (swayAmp * 0.32);
    float dy = cos(uTime * 0.78 + phase * 1.3) * (swayAmp * 0.38);
    float dz = sin(uTime * 0.85 + phase * 1.1) * (swayAmp * 0.65);
    worldPos.xyz += vec3(dx * 0.35, dy, dz);
  }
  vWorldPos = worldPos.xyz;
  vec3 wn = mat3(uModel) * aNormal;
  float wnLen = length(wn);
  vWorldNormal = wnLen > 1e-5 ? (wn / wnLen) : vec3(0.0, 1.0, 0.0);
  vUV = aUV;
  vec3 wt = mat3(uModel) * aTangent.xyz;
  float wtLen = length(wt);
  vWorldTangent = vec4(wtLen > 1e-5 ? (wt / wtLen) : vec3(1.0, 0.0, 0.0), aTangent.w);
  vVColor = aVColor;
  gl_Position = uViewProj * worldPos;
}
`;

export const VS_SKINNED_GLSL = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUV;
layout(location = 7) in vec4 aTangent;
layout(location = 8) in vec4 aVColor;
layout(location = 9) in uvec4 aJoints;
layout(location = 10) in vec4 aWeights;

uniform mat4 uModel;
uniform mat4 uViewProj;
uniform sampler2D uBoneTex;

out vec3 vWorldNormal;
out vec3 vWorldPos;
out vec2 vUV;
out vec4 vWorldTangent;
out vec4 vVColor;

void fetchBoneMat(uint j, out vec4 r0, out vec4 r1, out vec4 r2) {
  int by = int(min(j, 127u));
  r0 = texelFetch(uBoneTex, ivec2(0, by), 0);
  r1 = texelFetch(uBoneTex, ivec2(1, by), 0);
  r2 = texelFetch(uBoneTex, ivec2(2, by), 0);
}

void main() {
  vec4 r0a, r1a, r2a, r0b, r1b, r2b, r0c, r1c, r2c, r0d, r1d, r2d;
  fetchBoneMat(aJoints.x, r0a, r1a, r2a);
  fetchBoneMat(aJoints.y, r0b, r1b, r2b);
  fetchBoneMat(aJoints.z, r0c, r1c, r2c);
  fetchBoneMat(aJoints.w, r0d, r1d, r2d);
  vec4 r0 = r0a * aWeights.x + r0b * aWeights.y + r0c * aWeights.z + r0d * aWeights.w;
  vec4 r1 = r1a * aWeights.x + r1b * aWeights.y + r1c * aWeights.z + r1d * aWeights.w;
  vec4 r2 = r2a * aWeights.x + r2b * aWeights.y + r2c * aWeights.z + r2d * aWeights.w;

  vec4 p4 = vec4(aPosition, 1.0);
  vec3 sPos = vec3(dot(r0, p4), dot(r1, p4), dot(r2, p4));
  vec3 sNrm = vec3(dot(r0.xyz, aNormal), dot(r1.xyz, aNormal), dot(r2.xyz, aNormal));
  float nLen = length(sNrm);
  sNrm = nLen > 1e-5 ? (sNrm / nLen) : aNormal;
  vec3 sTan = vec3(dot(r0.xyz, aTangent.xyz), dot(r1.xyz, aTangent.xyz), dot(r2.xyz, aTangent.xyz));

  vec4 worldPos = uModel * vec4(sPos, 1.0);
  vWorldPos = worldPos.xyz;
  vec3 wn = mat3(uModel) * sNrm;
  float wnLen = length(wn);
  vWorldNormal = wnLen > 1e-5 ? (wn / wnLen) : vec3(0.0, 1.0, 0.0);
  vUV = aUV;
  vec3 wt = mat3(uModel) * sTan;
  float wtLen = length(wt);
  vWorldTangent = vec4(wtLen > 1e-5 ? (wt / wtLen) : vec3(1.0, 0.0, 0.0), aTangent.w);
  // Skinned CryEngine character CGFs (AION_Ch_Face, PC heads/hair) pack facial morph/region IDs
  // into vertex colors rather than diffuse tint; keep skinned vVColor neutral white.
  vVColor = vec4(1.0);
  gl_Position = uViewProj * worldPos;
}
`;

export const VS_INSTANCED_GLSL = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUV;
layout(location = 3) in vec4 aInstCol0;
layout(location = 4) in vec4 aInstCol1;
layout(location = 5) in vec4 aInstCol2;
layout(location = 6) in vec4 aInstCol3;
layout(location = 7) in vec4 aTangent;
layout(location = 8) in vec4 aVColor;

uniform mat4 uViewProj;
uniform float uTime;
uniform float uShaderMode;
uniform float uUnlitMode;

out vec3 vWorldNormal;
out vec3 vWorldPos;
out vec2 vUV;
out vec4 vWorldTangent;
out vec4 vVColor;

void main() {
  mat4 uModelInst = mat4(aInstCol0, aInstCol1, aInstCol2, aInstCol3);
  vec4 worldPos = uModelInst * vec4(aPosition, 1.0);
  if (uShaderMode > 1.5 && uShaderMode < 2.5) {
    float tipWeight = clamp(1.0 - aUV.y, 0.0, 1.0);
    float swayAmp = (uUnlitMode > 1.5 ? 0.48 : 0.055) * tipWeight * tipWeight;
    float phase = worldPos.x * 0.045 + worldPos.z * 0.055 + worldPos.y * 0.035;
    float dx = sin(uTime * 0.92 + phase) * swayAmp + sin(uTime * 1.85 + phase * 1.7) * (swayAmp * 0.32);
    float dy = cos(uTime * 0.78 + phase * 1.3) * (swayAmp * 0.38);
    float dz = sin(uTime * 0.85 + phase * 1.1) * (swayAmp * 0.65);
    worldPos.xyz += vec3(dx * 0.35, dy, dz);
  }
  vWorldPos = worldPos.xyz;
  vec3 wn = (uModelInst * vec4(aNormal, 0.0)).xyz;
  float wnLen = length(wn);
  vWorldNormal = wnLen > 1e-5 ? (wn / wnLen) : vec3(0.0, 1.0, 0.0);
  vUV = aUV;
  vec3 wt = (uModelInst * vec4(aTangent.xyz, 0.0)).xyz;
  float wtLen = length(wt);
  vWorldTangent = vec4(wtLen > 1e-5 ? (wt / wtLen) : vec3(1.0, 0.0, 0.0), aTangent.w);
  vVColor = aVColor;
  gl_Position = uViewProj * worldPos;
}
`;

export const FS_GLSL = `#version 300 es
precision highp float;
precision highp sampler2DArray;
precision highp sampler2DShadow;

in vec3 vWorldNormal;
in vec3 vWorldPos;
in vec2 vUV;
in vec4 vWorldTangent;
in vec4 vVColor;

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
uniform sampler2D uTintMask;
uniform samplerCube uEnvCube;
uniform sampler2DArray uDetailArray;
uniform sampler2DShadow uShadowMap;
uniform int uHasTexture;
uniform int uHasNormalMap;
uniform int uHasSpecularMap;
uniform int uHasEmissiveMap;
uniform float uNormalStrength;
uniform float uSpecularGain;
uniform float uDiffuseGain;
uniform float uEmissiveStrength;
uniform float uUnlitMode;
uniform float uAlphaTest;
uniform float uOpacity;
uniform float uIgnoreFog;
uniform float uTime;
uniform float uShaderMode;
uniform float uHasVertexTangents;
uniform float uNormalIsBc5;
uniform float uHasEnvCube;
uniform float uHasDetailArray;
uniform vec4 uDetailArrayScales; // x: scaleA, y: scaleB, z: layerCount
uniform int uPointLightCount;
uniform vec4 uPointLightPos[4];
uniform vec4 uPointLightColor[4];
uniform vec4 uTerrainDetail;
uniform vec4 uTintSkin;
uniform vec4 uTintHair;
uniform vec4 uTintEye;
uniform vec4 uTintLip;
uniform vec4 uTintDye;
uniform mat4 uShadowMat0;
uniform mat4 uShadowMat1;
uniform vec4 uCascadeParams; // x: split0, y: split1, z: shadowsEnabled, w: hdrDirectOutput
uniform vec4 uColorGradeA;   // x: brightness, y: contrast, z: saturation, w: colorProfile
uniform vec4 uColorGradeB;   // x: colorTemp, y: sharpness, z: unused, w: unused

out vec4 fragColor;

vec3 safeNormalize(vec3 v, vec3 fallback) {
  float lenSq = dot(v, v);
  return lenSq > 1e-10 ? (v * inversesqrt(lenSq)) : fallback;
}

vec3 safePow3(vec3 x, vec3 p) {
  return pow(max(x, vec3(1e-5)), p);
}

vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 sanitizeHdr(vec3 c) {
  bvec3 bad = bvec3(isnan(c.x) || isinf(c.x), isnan(c.y) || isinf(c.y), isnan(c.z) || isinf(c.z));
  vec3 safe = vec3(bad.x ? 0.0 : c.x, bad.y ? 0.0 : c.y, bad.z ? 0.0 : c.z);
  return clamp(safe, vec3(0.0), vec3(65504.0));
}

vec3 cryNeutralToneMap(vec3 x) {
  vec3 col = sanitizeHdr(x);
  const float startComp = 0.76;
  float peak = max(col.r, max(col.g, col.b));
  if (peak < startComp) {
    return clamp(col, 0.0, 1.0);
  }
  float d = 1.0 - startComp;
  float newPeak = 1.0 - (d * d) / (peak + d - startComp);
  col *= newPeak / max(peak, 1e-5);
  float g = 1.0 / (0.15 * (peak - newPeak) + 1.0);
  return clamp(mix(vec3(newPeak), col, g), 0.0, 1.0);
}

vec3 applyColorProfileGl(vec3 mappedIn, float colorProfile, float colorTemp) {
  vec3 c = mappedIn;
  float temp = clamp(colorTemp, -0.5, 0.5);
  c *= vec3(1.0 + temp * 0.24, 1.0 + temp * 0.03, 1.0 - temp * 0.24);
  int pid = int(floor(colorProfile + 0.5));
  if (pid == 2) {
    c *= vec3(1.08, 1.02, 0.91);
  } else if (pid == 3) {
    c *= vec3(0.91, 0.99, 1.10);
  } else if (pid == 6) {
    c = vec3(c.r * 0.567 + c.g * 0.433, c.r * 0.242 + c.g * 0.758, c.g * 0.200 + c.b * 0.800);
  } else if (pid == 7) {
    c = vec3(c.r * 0.625 + c.g * 0.375, c.r * 0.300 + c.g * 0.700, c.g * 0.250 + c.b * 0.750);
  } else if (pid == 8) {
    c = vec3(c.r * 0.950 + c.g * 0.050, c.g * 0.433 + c.b * 0.567, c.g * 0.475 + c.b * 0.525);
  }
  return clamp(c, 0.0, 1.0);
}

vec3 applyColorGradeGl(vec3 hdrLinear, float brightness, float contrast, float saturation, float colorProfile, float colorTemp, float gammaVal) {
  int pid = int(floor(colorProfile + 0.5));
  float exposure = clamp(brightness > 0.01 ? brightness : 1.0, 0.35, 2.2);
  vec3 exposed = sanitizeHdr(hdrLinear * exposure);
  vec3 mapped = (pid == 4) ? acesToneMap(exposed) : cryNeutralToneMap(exposed);
  mapped = applyColorProfileGl(mapped, colorProfile, colorTemp);
  float invGamma = 1.0 / clamp(gammaVal, 1.2, 3.2);
  vec3 srgb = safePow3(mapped, vec3(invGamma));
  float effContrast = clamp(contrast > 0.01 ? contrast : 1.0, 0.5, 1.8) * ((pid == 1 || pid == 4) ? 1.08 : 1.0);
  float effSat = clamp(brightness > 0.01 ? saturation : 1.0, 0.0, 2.0) * (pid == 1 ? 1.24 : 1.0);
  srgb = clamp((srgb - vec3(0.5)) * effContrast + vec3(0.5), 0.0, 1.0);
  float luma = dot(srgb, vec3(0.2126, 0.7152, 0.0722));
  srgb = clamp(mix(vec3(luma), srgb, effSat), 0.0, 1.0);
  if (pid == 5) {
    vec3 q = vec3(31.0, 63.0, 31.0);
    srgb = floor(srgb * q + vec3(0.5)) / q;
  }
  return srgb;
}

vec4 finishOut(vec3 hdrLinear, float alpha) {
  vec3 cleanHdr = sanitizeHdr(hdrLinear);
  if (uCascadeParams.w > 0.5) {
    return vec4(cleanHdr, alpha);
  }
  return vec4(applyColorGradeGl(cleanHdr, uColorGradeA.x, uColorGradeA.y, uColorGradeA.z, uColorGradeA.w, uColorGradeB.x, uGamma), alpha);
}

float sampleShadowCascadePCF3x3(vec3 worldPos, vec3 biasN, vec3 sunDir, int cIdx) {
  float ndl = clamp(dot(biasN, sunDir), 0.0, 1.0);
  float baseBias = (cIdx == 0 ? 0.022 : 0.065);
  float slopeBias = (1.0 - ndl) * (cIdx == 0 ? 0.020 : 0.055);
  vec3 bp = worldPos + biasN * (baseBias + slopeBias);
  vec4 clip = (cIdx == 0 ? uShadowMat0 : uShadowMat1) * vec4(bp, 1.0);
  vec3 ndc = clip.xyz / max(clip.w, 1e-5);
  vec2 uv = ndc.xy * 0.5 + 0.5;
  float depth = ndc.z * 0.5 + 0.5;
  if (uv.x <= 0.002 || uv.x >= 0.998 || uv.y <= 0.002 || uv.y >= 0.998 || depth <= 0.0 || depth >= 1.0) {
    return 1.0;
  }
  float baseV = float(cIdx) * 0.5;
  float texelX = 1.0 / 2048.0;
  float texelY = 0.5 / 2048.0;
  float acc = 0.0;
  for (int oy = -1; oy <= 1; oy++) {
    for (int ox = -1; ox <= 1; ox++) {
      vec2 suv = vec2(clamp(uv.x + float(ox) * texelX, 0.001, 0.999), clamp(baseV + uv.y * 0.5 + float(oy) * texelY, baseV + 0.001, baseV + 0.499));
      acc += texture(uShadowMap, vec3(suv, depth));
    }
  }
  return acc / 9.0;
}

vec3 sampleTerrainDetailLayerGl(int layerIdx, vec3 worldPos, vec3 surfN, vec3 dPdx, vec3 dPdy, int maxLayers, bool hasLut, vec2 fallbackScale) {
  int clampedIdx = clamp(layerIdx, 0, maxLayers - 1);
  float sx = max(0.01, fallbackScale.x);
  float sy = max(0.01, fallbackScale.y);
  int axis = 0;
  if (hasLut) {
    vec4 lut = texelFetch(uSpecularMap, ivec2(clampedIdx, 0), 0);
    sx = max(0.008, lut.r * 0.5);
    sy = max(0.008, lut.g * 0.5);
    axis = int(floor(lut.b * 255.0 + 0.5));
  }
  float fIdx = float(clampedIdx);
  if (axis == 1) {
    vec2 uvX = vec2(-worldPos.z * sx, -worldPos.y * sy);
    return textureGrad(uDetailArray, vec3(uvX, fIdx), vec2(-dPdx.z * sx, -dPdx.y * sy), vec2(-dPdy.z * sx, -dPdy.y * sy)).rgb;
  }
  if (axis == 2) {
    vec2 uvY = vec2(worldPos.x * sx, -worldPos.y * sy);
    return textureGrad(uDetailArray, vec3(uvY, fIdx), vec2(dPdx.x * sx, -dPdx.y * sy), vec2(dPdy.x * sx, -dPdy.y * sy)).rgb;
  }
  vec2 uvZ = vec2(worldPos.x * sx, -worldPos.z * sy);
  vec3 topCol = textureGrad(uDetailArray, vec3(uvZ, fIdx), vec2(dPdx.x * sx, -dPdx.z * sy), vec2(dPdy.x * sx, -dPdy.z * sy)).rgb;
  float slope = 1.0 - abs(surfN.y);
  if (slope > 0.28) {
    float cliffS = max(sx * 0.55, 0.045);
    bool useX = abs(surfN.x) > abs(surfN.z);
    vec2 suv = useX ? vec2(-worldPos.z * cliffS, -worldPos.y * cliffS) : vec2(worldPos.x * cliffS, -worldPos.y * cliffS);
    vec2 sdx = useX ? vec2(-dPdx.z * cliffS, -dPdx.y * cliffS) : vec2(dPdx.x * cliffS, -dPdx.y * cliffS);
    vec2 sdy = useX ? vec2(-dPdy.z * cliffS, -dPdy.y * cliffS) : vec2(dPdy.x * cliffS, -dPdy.y * cliffS);
    vec3 sideCol = textureGrad(uDetailArray, vec3(suv, fIdx), sdx, sdy).rgb;
    return mix(topCol, sideCol, smoothstep(0.28, 0.62, slope));
  }
  return topCol;
}

void main() {
  bool isWorldWater = (uShaderMode > 0.5 && uShaderMode < 1.5);
  bool isLoginWater = (uShaderMode > 7.5);
  bool isTerrainSplat = (uShaderMode > 6.5 && uShaderMode < 7.5);
  vec2 sampleUv = vUV;
  if (isWorldWater || isLoginWater) {
    sampleUv = vUV + vec2(sin(uTime * 0.75 + vWorldPos.z * 0.14) * 0.012, uTime * 0.026);
  } else if (isTerrainSplat && uHasDetailArray > 0.5) {
    vec2 covDims = vec2(textureSize(uSampler, 0));
    vec2 halfTex = vec2(0.5) / max(covDims, vec2(1.0));
    sampleUv = clamp(vUV, halfTex, vec2(1.0) - halfTex);
  }
  vec3 dPdx = dFdx(vWorldPos);
  vec3 dPdy = dFdy(vWorldPos);
  vec2 dUVdx = dFdx(sampleUv);
  vec2 dUVdy = dFdy(sampleUv);
  vec3 baseN = safeNormalize(vWorldNormal, vec3(0.0, 1.0, 0.0)) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 geoN = safeNormalize(cross(dPdx, dPdy), baseN);
  vec3 N = safeNormalize(mix(baseN, geoN, 0.08), baseN);

  vec4 texColor = vec4(0.78, 0.75, 0.68, 1.0);
  if (uHasTexture > 0) {
    texColor = texture(uSampler, sampleUv);
  }

  float dist = length(vWorldPos - uCameraPos);
  float detFade = 1.0 - smoothstep(42.0, 185.0, dist);

  if (uHasDetailArray > 0.5 && isTerrainSplat) {
    int maxLayers = max(1, int(floor(uDetailArrayScales.z + 0.5)));
    ivec2 idDims = textureSize(uTintMask, 0);
    bool hasIdGrid = (idDims.x > 2 && idDims.y > 2);
    ivec2 lutDims = textureSize(uSpecularMap, 0);
    bool hasLut = (lutDims.x >= 64 && lutDims.y == 1);
    vec2 fallbackScale = vec2(max(0.02, uDetailArrayScales.x), max(0.02, uDetailArrayScales.y));
    vec3 blendedDet = vec3(0.5);
    if (hasIdGrid) {
      ivec2 maxIdx = idDims - ivec2(1);
      vec2 gc = clamp(vVColor.rg, 0.0, 1.0) * vec2(maxIdx);
      ivec2 i0 = ivec2(floor(gc));
      ivec2 i1 = min(i0 + ivec2(1), maxIdx);
      vec2 f = fract(gc);
      int l00 = int(floor(texelFetch(uTintMask, i0, 0).r * 255.0 + 0.5));
      int l10 = int(floor(texelFetch(uTintMask, ivec2(i1.x, i0.y), 0).r * 255.0 + 0.5));
      int l01 = int(floor(texelFetch(uTintMask, ivec2(i0.x, i1.y), 0).r * 255.0 + 0.5));
      int l11 = int(floor(texelFetch(uTintMask, i1, 0).r * 255.0 + 0.5));
      if (l00 == l10 && l00 == l01 && l00 == l11) {
        blendedDet = sampleTerrainDetailLayerGl(l00, vWorldPos, baseN, dPdx, dPdy, maxLayers, hasLut, fallbackScale);
      } else {
        vec3 c00 = sampleTerrainDetailLayerGl(l00, vWorldPos, baseN, dPdx, dPdy, maxLayers, hasLut, fallbackScale);
        vec3 c10 = (l10 == l00) ? c00 : sampleTerrainDetailLayerGl(l10, vWorldPos, baseN, dPdx, dPdy, maxLayers, hasLut, fallbackScale);
        vec3 c01 = (l01 == l00) ? c00 : sampleTerrainDetailLayerGl(l01, vWorldPos, baseN, dPdx, dPdy, maxLayers, hasLut, fallbackScale);
        vec3 c11 = (l11 == l00) ? c00 : sampleTerrainDetailLayerGl(l11, vWorldPos, baseN, dPdx, dPdy, maxLayers, hasLut, fallbackScale);
        blendedDet = mix(mix(c00, c10, f.x), mix(c01, c11, f.x), f.y);
      }
    } else {
      int la = clamp(int(floor(vVColor.r * 255.0 + 0.5)), 0, maxLayers - 1);
      int lb = clamp(int(floor(vVColor.g * 255.0 + 0.5)), 0, maxLayers - 1);
      float wb = clamp(vVColor.b, 0.0, 1.0);
      vec3 da = sampleTerrainDetailLayerGl(la, vWorldPos, baseN, dPdx, dPdy, maxLayers, hasLut, fallbackScale);
      vec3 db = (la == lb) ? da : sampleTerrainDetailLayerGl(lb, vWorldPos, baseN, dPdx, dPdy, maxLayers, hasLut, fallbackScale);
      blendedDet = mix(da, db, wb);
    }
    texColor.rgb *= mix(vec3(1.0), blendedDet * 2.0, detFade);
  } else if (uTerrainDetail.w > 0.5) {
    vec2 detUV = vec2(vWorldPos.x * uTerrainDetail.x, -vWorldPos.z * uTerrainDetail.y);
    if (uTerrainDetail.z > 1.5) {
      detUV = vec2(vWorldPos.x * uTerrainDetail.x, -vWorldPos.y * uTerrainDetail.y);
    } else if (uTerrainDetail.z > 0.5) {
      detUV = vec2(-vWorldPos.z * uTerrainDetail.x, -vWorldPos.y * uTerrainDetail.y);
    }
    vec3 det = texture(uEmissiveMap, detUV).rgb;
    texColor.rgb *= mix(vec3(1.0), det * 2.0, detFade);
  }

  if (!isTerrainSplat && !isWorldWater && (uTintSkin.w + uTintHair.w + uTintDye.w + uTintEye.w + uTintLip.w > 0.5)) {
    vec3 tm = texture(uTintMask, sampleUv).rgb;
    float wR = tm.r * uTintSkin.w;
    float wG = tm.g * uTintHair.w;
    float wB = tm.b * uTintDye.w;
    float wSum = clamp(wR + wG + wB, 0.0, 1.0);
    if (wSum > 0.001) {
      float invSum = min(1.0, 1.0 / max(wR + wG + wB, 1.0));
      vec3 maskTint = vec3(1.0 - wSum)
        + (uTintSkin.rgb * 1.32) * (wR * invSum)
        + (uTintHair.rgb * 1.50) * (wG * invSum)
        + (uTintDye.rgb * 1.55) * (wB * invSum);
      texColor.rgb = clamp(texColor.rgb * maskTint, vec3(0.0), vec3(1.0));
    }
    float unmaskedFace = clamp(1.0 - max(tm.r, tm.g) * 2.2, 0.0, 1.0);
    if (uTintEye.w > 0.5 && unmaskedFace > 0.1 && sampleUv.y < 0.56) {
      float el = dot(texColor.rgb, vec3(0.299, 0.587, 0.114));
      float irisW = unmaskedFace * smoothstep(0.08, 0.22, el) * (1.0 - smoothstep(0.50, 0.68, el)) * 0.62;
      texColor.rgb = mix(texColor.rgb, clamp(vec3(el * 1.45) * uTintEye.rgb, vec3(0.0), vec3(1.0)), irisW);
    }
    if (uTintLip.w > 0.5 && sampleUv.y >= 0.44 && sampleUv.y <= 0.88) {
      float redness = clamp((texColor.r - max(texColor.g, texColor.b)) * 4.5, 0.0, 1.0);
      float lipW = redness * clamp(1.0 - tm.g * 3.0, 0.0, 1.0) * 0.52;
      texColor.rgb = mix(texColor.rgb, clamp(texColor.rgb * 0.55 + uTintLip.rgb * 0.65, vec3(0.0), vec3(1.0)), lipW);
    }
  }

  float outAlpha = clamp(texColor.a * uOpacity, 0.0, 1.0);
  if (uAlphaTest > 0.0 && outAlpha < uAlphaTest) {
    discard;
  }

  float fogMixWeight = clamp(1.0 - uIgnoreFog, 0.0, 1.0);
  float fogStart = max(0.0, uColorGradeB.z);
  float fogEffDist = max(0.0, dist - fogStart);
  float fogFactor = mix(1.0, clamp(exp(-fogEffDist * uFogDensity), 0.0, 1.0), fogMixWeight);
  vec3 fogLinear = safePow3(uFogColor, vec3(2.2));

  if (uUnlitMode > 0.5) {
    vec3 baseUnlitLinear = safePow3(texColor.rgb, vec3(2.2)) * max(uDiffuseGain, 1.0);
    float glowBoost = 1.0;
    if (uUnlitMode < 1.5) {
      baseUnlitLinear *= safePow3(clamp(uAmbientColor, 0.0, 2.0), vec3(2.2));
      glowBoost = 1.0 + max(uEmissiveStrength, 0.0) * 0.45;
    }
    vec3 unlitFogged = sanitizeHdr(mix(fogLinear, baseUnlitLinear * glowBoost, fogFactor));
    if (uUnlitMode > 1.5 && uCascadeParams.w < 0.5) {
      fragColor = vec4(applyColorGradeGl(unlitFogged, uColorGradeA.x, uColorGradeA.y, uColorGradeA.z, uColorGradeA.w, uColorGradeB.x, uGamma), outAlpha);
    } else {
      fragColor = finishOut(unlitFogged, outAlpha);
    }
    return;
  }

  if (uHasNormalMap > 0) {
    float nStr = max(uNormalStrength, 0.65);
    vec4 nTex = texture(uNormalMap, sampleUv);
    vec3 nMap = nTex.xyz * 2.0 - vec3(1.0);
    if (uNormalIsBc5 > 0.5) {
      vec2 nxy = nTex.rg * 2.0 - vec2(1.0);
      nMap = vec3(nxy, sqrt(max(0.0, 1.0 - dot(nxy, nxy))));
    }
    if (uHasVertexTangents > 0.5) {
      vec3 T = safeNormalize(vWorldTangent.xyz, vec3(1.0, 0.0, 0.0));
      vec3 B = cross(baseN, T) * vWorldTangent.w;
      N = safeNormalize(baseN * max(0.25, nMap.z) + (T * nMap.x + B * nMap.y) * nStr, baseN);
    } else {
      vec3 r2perp = cross(dPdy, baseN);
      vec3 r1perp = cross(baseN, dPdx);
      vec3 T = r2perp * dUVdx.x + r1perp * dUVdy.x;
      vec3 B = r2perp * dUVdx.y + r1perp * dUVdy.y;
      float invmax = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-6));
      N = safeNormalize(baseN + (T * (nMap.x * invmax) + B * (nMap.y * invmax)) * nStr, baseN);
    }
  }

  vec3 L = safeNormalize(uSunDir, vec3(0.577, 0.707, 0.408));
  vec3 V = safeNormalize(uCameraPos - vWorldPos, vec3(0.0, 0.0, 1.0));
  vec3 wN = N;
  if (isWorldWater) {
    vec2 wp = vWorldPos.xz;
    float tScale = max(0.04, uDetailArrayScales.x);
    vec2 wUv1 = wp * (tScale * 0.32) + vec2(uTime * 0.028, uTime * 0.019);
    vec2 wUv2 = wp * (tScale * 0.54) + vec2(-uTime * 0.022, uTime * 0.031);
    vec2 bumpPerturb = vec2(0.0);
    if (uHasNormalMap > 0) {
      vec2 b1 = textureGrad(uNormalMap, wUv1, dPdx.xz * (tScale * 0.32), dPdy.xz * (tScale * 0.32)).xy * 2.0 - vec2(1.0);
      vec2 b2 = textureGrad(uNormalMap, wUv2, dPdx.xz * (tScale * 0.54), dPdy.xz * (tScale * 0.54)).xy * 2.0 - vec2(1.0);
      bumpPerturb = (b1 * 0.62 + b2 * 0.48) * 0.28;
    }
    if (uHasTexture > 0) {
      vec2 rUv = wp * (tScale * 0.78) + vec2(uTime * 0.015, -uTime * 0.024);
      vec2 rip = textureGrad(uSampler, rUv, dPdx.xz * (tScale * 0.78), dPdy.xz * (tScale * 0.78)).rg * 2.0 - vec2(1.0);
      bumpPerturb += rip * 0.14;
    }
    float swellX = sin(wp.x * 0.22 + wp.y * 0.14 + uTime * 0.85) * 0.055 + cos(wp.x * 0.48 - wp.y * 0.36 + uTime * 1.15) * 0.035;
    float swellZ = cos(wp.x * 0.18 - wp.y * 0.26 + uTime * 0.75) * 0.055 + sin(wp.x * 0.42 + wp.y * 0.52 - uTime * 1.05) * 0.035;
    wN = safeNormalize(vec3(bumpPerturb.x + swellX, 1.0, bumpPerturb.y + swellZ), vec3(0.0, 1.0, 0.0));
  } else if (isLoginWater) {
    vec2 p = vWorldPos.xz;
    float warp = sin(p.x * 0.24 + p.y * 0.19 + uTime * 0.65) * 1.45;
    float w1 = sin(p.x * 0.42 + warp + uTime * 1.15) * cos(p.y * 0.34 - uTime * 0.85);
    float w2 = cos(p.x * 0.82 - p.y * 0.52 + uTime * 1.45) * sin(p.y * 0.68 + warp * 0.6 + uTime * 0.95);
    float w3 = sin((p.x - p.y) * 1.35 + uTime * 1.80) * 0.35;
    wN = safeNormalize(vec3(w1 * 0.28 + w2 * 0.16 + w3 * 0.08, 1.0, w2 * 0.32 - w1 * 0.18 + w3 * 0.08), vec3(0.0, 1.0, 0.0));
  }
  vec3 H = safeNormalize(L + V, L);

  vec3 vtxColLinear = (isTerrainSplat || isWorldWater || isLoginWater) ? vec3(1.0) : safePow3(clamp(vVColor.rgb, 0.0, 1.0), vec3(2.2));
  vec3 baseLinear = safePow3(texColor.rgb, vec3(2.2)) * max(uDiffuseGain, 1.0) * vtxColLinear;

  float csmShadow = 1.0;
  if (uCascadeParams.z > 0.5 && dist < uCascadeParams.y) {
    float s0 = sampleShadowCascadePCF3x3(vWorldPos, baseN, L, 0);
    if (dist < uCascadeParams.x - 4.0) {
      csmShadow = s0;
    } else if (dist < uCascadeParams.x) {
      float s1 = sampleShadowCascadePCF3x3(vWorldPos, baseN, L, 1);
      csmShadow = mix(s0, s1, (dist - (uCascadeParams.x - 4.0)) / 4.0);
    } else {
      csmShadow = sampleShadowCascadePCF3x3(vWorldPos, baseN, L, 1);
    }
  }

  float rawNdotL = dot(wN, L);
  float nLitFactor = smoothstep(-0.15, 0.25, rawNdotL) * 0.78 + 0.22;
  float sunVis = mix(0.06, 1.0, csmShadow) * nLitFactor;

  float wrapNdotL = max(0.18, rawNdotL * 0.78 + 0.22);
  vec3 sssScatter = vec3(0.0);
  if (uShaderMode > 4.5 && uShaderMode < 5.5) {
    float halfL = clamp(rawNdotL * 0.5 + 0.5, 0.0, 1.0);
    wrapNdotL = max(0.24, halfL * halfL * 0.85 + 0.18);
    float wrapBand = smoothstep(-0.35, 0.2, rawNdotL) * (1.0 - smoothstep(0.05, 0.65, max(rawNdotL, 0.0)));
    sssScatter = vec3(0.98, 0.34, 0.20) * (wrapBand * 0.34 * mix(0.35, 1.0, csmShadow)) * baseLinear;
  }
  vec3 diffuse = uSunColor * wrapNdotL * sunVis;

  float hemiFactor = clamp(wN.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 groundBounce = uAmbientColor * 0.55;
  vec3 skyAmbient = uAmbientColor * 1.15;
  float aoFactor = clamp(0.72 + 0.28 * wN.y, 0.45, 1.0);
  vec3 ambient = mix(groundBounce, skyAmbient, hemiFactor) * aoFactor;

  float spLuma = dot(texture(uSpecularMap, sampleUv).rgb, vec3(0.299, 0.587, 0.114));
  float specStrength = (uSpecularStrength > 0.001) ? max(uSpecularStrength, 0.22) : 0.0;
  if (uHasSpecularMap > 0) {
    specStrength *= (0.25 + spLuma * max(uSpecularGain, 1.8));
  }
  float shininess = max(uShininess, 24.0);
  float specTerm = pow(max(dot(wN, H), 1e-5), shininess) * specStrength * sunVis;
  if (uShaderMode > 5.5 && uShaderMode < 6.5) {
    vec3 hairB = cross(baseN, vWorldTangent.xyz) * vWorldTangent.w;
    if (uHasVertexTangents < 0.5) {
      vec3 r2p = cross(dPdy, baseN);
      vec3 r1p = cross(baseN, dPdx);
      hairB = safeNormalize(r2p * dUVdx.y + r1p * dUVdy.y + cross(wN, vec3(0.0, 1.0, 0.0)) * 1e-4, vec3(0.0, 1.0, 0.0));
    }
    vec3 hairT = safeNormalize(hairB + wN * ((spLuma - 0.5) * 0.42), vec3(0.0, 1.0, 0.0));
    float dotTH = clamp(dot(hairT, H), -1.0, 1.0);
    float sinTH = max(sqrt(max(0.0, 1.0 - dotTH * dotTH)), 1e-5);
    float hairTintLuma = max(0.35, dot(uTintHair.rgb, vec3(0.299, 0.587, 0.114)));
    specTerm = (pow(sinTH, 28.0) * 0.72 + pow(sinTH, 12.0) * 0.28 * hairTintLuma) * specStrength * sunVis;
  }
  vec3 specular = uSunColor * specTerm;

  vec3 emissive = vec3(0.0);
  if (uHasEmissiveMap > 0) {
    vec3 emRaw = texture(uEmissiveMap, sampleUv).rgb;
    if (uEmissiveStrength < 0.0) {
      bool isFlame = uEmissiveStrength > -10.0;
      float fFlame = isFlame ? max(emRaw.r - 0.08, 0.0) : 0.0;
      float fNoise = 0.72 + 0.28 * sin(sampleUv.y * 18.0 - uTime * 4.2 + sin(sampleUv.x * 11.0 + uTime * 2.1));
      vec3 fCol = mix(vec3(0.96, 0.14, 0.02), vec3(1.0, 0.64, 0.14), clamp(fFlame * 2.2 * fNoise, 0.0, 1.0));
      float amp = isFlame ? abs(uEmissiveStrength) : (abs(uEmissiveStrength) - 10.0);
      float fPow = (fFlame > 0.0) ? pow(max(fFlame, 1e-5), 1.25) : 0.0;
      emissive = baseLinear * (emRaw.b * (isFlame ? 0.75 : amp)) + fCol * (fPow * amp * fNoise);
    } else {
      float pulse = (uShaderMode > 2.5 && uShaderMode < 3.5) ? (0.78 + 0.22 * sin(uTime * 3.4 + vWorldPos.y * 4.0)) : (0.92 + 0.08 * sin(uTime * 2.6));
      vec3 emClean = max(emRaw - vec3(0.045), vec3(0.0));
      emissive = safePow3(emClean, vec3(1.45)) * uEmissiveStrength * pulse;
    }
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
      vec3 pL = safeNormalize(toLight, vec3(0.0, 1.0, 0.0));
      vec3 pH = safeNormalize(pL + V, pL);
      float pNdotL = max(dot(wN, pL), 0.12);
      pointDiffuse += lColInt.rgb * (pNdotL * atten);
      float pSpec = pow(max(dot(wN, pH), 1e-5), shininess) * specStrength * atten;
      pointSpec += lColInt.rgb * pSpec;
    }
  }

  vec3 reflDir = reflect(-V, wN);
  vec3 envSample = safePow3(textureLod(uEnvCube, reflDir, 1.0).rgb, vec3(2.2));
  vec3 skyZenith = mix(fogLinear * 0.85 + vec3(0.10, 0.22, 0.42), vec3(0.34, 0.56, 0.88), 0.45);
  vec3 skyHorizon = mix(fogLinear * 1.15, vec3(0.68, 0.82, 0.96), 0.35);
  vec3 skyEnvFallback = mix(skyHorizon, skyZenith, clamp(reflDir.y, 0.0, 1.0));
  vec3 envColor = uHasEnvCube > 0.5 ? envSample : skyEnvFallback;
  float fresnel = 0.04 + 0.96 * pow(max(1.0 - clamp(dot(wN, V), 0.0, 1.0), 1e-5), 4.0);

  vec3 envReflect = vec3(0.0);
  if (!isTerrainSplat && !isWorldWater && !isLoginWater) {
    if (uHasSpecularMap > 0) {
      envReflect = envColor * (spLuma * fresnel * (uHasEnvCube > 0.5 ? 0.95 : 0.42));
    } else if (specStrength > 0.30) {
      envReflect = envColor * (fresnel * clamp((specStrength - 0.25) * 0.45, 0.0, 0.26));
    }
  }

  float finalAlpha = outAlpha;
  vec3 litLinear = vec3(0.0);
  if (isWorldWater) {
    float depthNorm = uHasVertexTangents > 0.5 ? clamp(vVColor.a, 0.0, 1.0) : 0.68;
    vec3 rawTint = (uTintDye.w > 0.5) ? uTintDye.rgb : vec3(0.09, 0.35, 0.37);
    vec3 tintLin = safePow3(clamp(rawTint, vec3(0.02), vec3(1.0)), vec3(2.2));
    vec3 shallowCol = tintLin * 1.55 + vec3(0.03, 0.11, 0.12);
    vec3 deepCol = tintLin * 0.36 + vec3(0.008, 0.038, 0.072);
    vec3 waterBody = mix(shallowCol, deepCol, smoothstep(0.04, 0.88, depthNorm));
    float waterFresnel = 0.03 + 0.97 * pow(max(1.0 - clamp(dot(wN, V), 0.0, 1.0), 1e-5), 5.0);
    float reflStrength = clamp(max(uSpecularGain, 1.0) * 0.42, 0.35, 0.95);
    vec3 waterEnv = mix(skyEnvFallback, envColor, uHasEnvCube > 0.5 ? 0.72 : 0.0) * (0.95 + 0.25 * clamp(dot(L, vec3(0.0, 1.0, 0.0)), 0.0, 1.0));
    float crispGlint = pow(max(dot(wN, H), 1e-5), 220.0) * 1.85;
    float broadSheen = pow(max(dot(wN, H), 1e-5), 36.0) * 0.22;
    vec3 waterSunSpec = uSunColor * (crispGlint + broadSheen) * mix(0.25, 1.0, csmShadow);
    float foamWave = 0.5 + 0.5 * sin(vWorldPos.x * 1.7 + vWorldPos.z * 1.3 + uTime * 2.2 + wN.x * 6.0);
    float shoreMask = (1.0 - smoothstep(0.02, 0.17, depthNorm)) * smoothstep(0.0, 0.04, depthNorm);
    vec3 foamCol = vec3(0.78, 0.88, 0.92) * (shoreMask * (0.35 + 0.45 * foamWave)) * (ambient + diffuse * 0.5);
    vec3 bodyLit = waterBody * (ambient * 0.95 + diffuse * 0.78);
    litLinear = mix(bodyLit, waterEnv, clamp(waterFresnel * reflStrength, 0.08, 0.88)) + waterSunSpec + foamCol;
    float shoreAlpha = smoothstep(0.005, 0.11, depthNorm);
    float baseOp = clamp(uOpacity, 0.25, 0.98);
    finalAlpha = clamp(shoreAlpha * mix(0.30, 0.90, clamp(waterFresnel * 0.72 + depthNorm * 0.58, 0.0, 1.0)) * baseOp + shoreMask * 0.25, 0.0, 0.96);
  } else if (isLoginWater) {
    vec3 deepWater = mix(vec3(0.007, 0.015, 0.038), fogLinear * 0.55, 0.45);
    vec3 shallowWater = mix(vec3(0.028, 0.068, 0.125), fogLinear * 1.15, 0.35);
    vec3 waterBody = mix(shallowWater, deepWater, clamp(max(dot(wN, V), 0.0), 0.0, 1.0));
    float swirlPhase = vWorldPos.x * 0.52 + vWorldPos.z * 0.38 + (wN.x * 4.2 + wN.z * 3.6) + uTime * 0.35;
    float ribbonWave = 0.5 + 0.5 * sin(swirlPhase * 2.1 + sin(swirlPhase * 0.85) * 1.6);
    float rippleBand = smoothstep(0.58, 0.92, ribbonWave);
    float crestRibbon = pow(smoothstep(0.76, 0.98, ribbonWave), 2.4);
    vec3 darkReflect = mix(vec3(0.008, 0.014, 0.034), fogLinear * 0.40, 0.5);
    vec3 brightTint = mix(vec3(0.24, 0.38, 0.58), vec3(0.62, 0.74, 0.88), crestRibbon);
    vec3 stylizedEnv = mix(darkReflect, brightTint, rippleBand);
    vec3 waterEnv = mix(stylizedEnv, envColor * 0.55 + brightTint * 0.45, uHasEnvCube > 0.5 ? 0.35 : 0.14);
    vec3 waterSunGlint = uSunColor * (pow(max(dot(wN, H), 1e-5), 180.0) * 1.15 * csmShadow);
    litLinear = waterBody * (ambient + diffuse * 0.70) + waterEnv * (0.24 + 0.68 * fresnel) + waterSunGlint;
    finalAlpha = clamp(0.88 + 0.10 * fresnel, 0.88, 0.98);
  } else {
    if (uShaderMode > 3.5 && uShaderMode < 4.5) {
      envReflect += (envColor * 0.45 + uSunColor * 0.30) * fresnel;
    }
    litLinear = (ambient + diffuse + pointDiffuse) * baseLinear + sssScatter + specular * 0.82 + pointSpec * 0.72 + emissive + envReflect;
  }

  litLinear = mix(fogLinear, litLinear, fogFactor);
  fragColor = finishOut(litLinear, finalAlpha);
}
`;

export const VS_SHADOW_GLSL = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
uniform mat4 uModel;
uniform mat4 uViewProj;
void main() { gl_Position = uViewProj * (uModel * vec4(aPosition, 1.0)); }
`;

export const VS_SHADOW_SKINNED_GLSL = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
layout(location = 9) in uvec4 aJoints;
layout(location = 10) in vec4 aWeights;
uniform mat4 uModel;
uniform mat4 uViewProj;
uniform sampler2D uBoneTex;
void fetchBoneMat(uint j, out vec4 r0, out vec4 r1, out vec4 r2) {
  int by = int(min(j, 127u));
  r0 = texelFetch(uBoneTex, ivec2(0, by), 0);
  r1 = texelFetch(uBoneTex, ivec2(1, by), 0);
  r2 = texelFetch(uBoneTex, ivec2(2, by), 0);
}
void main() {
  vec4 r0a, r1a, r2a, r0b, r1b, r2b, r0c, r1c, r2c, r0d, r1d, r2d;
  fetchBoneMat(aJoints.x, r0a, r1a, r2a);
  fetchBoneMat(aJoints.y, r0b, r1b, r2b);
  fetchBoneMat(aJoints.z, r0c, r1c, r2c);
  fetchBoneMat(aJoints.w, r0d, r1d, r2d);
  vec4 r0 = r0a * aWeights.x + r0b * aWeights.y + r0c * aWeights.z + r0d * aWeights.w;
  vec4 r1 = r1a * aWeights.x + r1b * aWeights.y + r1c * aWeights.z + r1d * aWeights.w;
  vec4 r2 = r2a * aWeights.x + r2b * aWeights.y + r2c * aWeights.z + r2d * aWeights.w;
  vec4 p4 = vec4(aPosition, 1.0);
  vec3 sPos = vec3(dot(r0, p4), dot(r1, p4), dot(r2, p4));
  gl_Position = uViewProj * (uModel * vec4(sPos, 1.0));
}
`;

export const VS_SHADOW_INST_GLSL = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
layout(location = 3) in vec4 aInstCol0;
layout(location = 4) in vec4 aInstCol1;
layout(location = 5) in vec4 aInstCol2;
layout(location = 6) in vec4 aInstCol3;
uniform mat4 uViewProj;
void main() {
  mat4 uModelInst = mat4(aInstCol0, aInstCol1, aInstCol2, aInstCol3);
  gl_Position = uViewProj * (uModelInst * vec4(aPosition, 1.0));
}
`;

export const FS_SHADOW_GLSL = `#version 300 es
precision highp float;
void main() {}
`;

export const VS_POST_GLSL = `#version 300 es
precision highp float;
out vec2 vUV;
void main() {
  vec2 pos[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
  vec2 p = pos[gl_VertexID];
  vUV = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

export const FS_PREFILTER_GLSL = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc;
uniform vec2 uTexelSize;
uniform float uThreshold;
out vec4 fragColor;
vec3 sanitizePost(vec3 c) {
  bvec3 bad = bvec3(isnan(c.x) || isinf(c.x), isnan(c.y) || isinf(c.y), isnan(c.z) || isinf(c.z));
  vec3 safe = vec3(bad.x ? 0.0 : c.x, bad.y ? 0.0 : c.y, bad.z ? 0.0 : c.z);
  return clamp(safe, vec3(0.0), vec3(65504.0));
}
void main() {
  vec3 c = (sanitizePost(texture(uSrc, vUV + vec2(-uTexelSize.x, -uTexelSize.y)).rgb) +
            sanitizePost(texture(uSrc, vUV + vec2( uTexelSize.x, -uTexelSize.y)).rgb) +
            sanitizePost(texture(uSrc, vUV + vec2(-uTexelSize.x,  uTexelSize.y)).rgb) +
            sanitizePost(texture(uSrc, vUV + vec2( uTexelSize.x,  uTexelSize.y)).rgb)) * 0.25;
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float contrib = max(0.0, luma - uThreshold) / max(luma, 1e-4);
  fragColor = vec4(sanitizePost(c * contrib), 1.0);
}
`;

export const FS_KAWASE_DOWN_GLSL = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc;
uniform vec2 uTexelSize;
out vec4 fragColor;
void main() {
  vec2 hp = uTexelSize * 0.5;
  vec3 sum = texture(uSrc, vUV).rgb * 4.0;
  sum += texture(uSrc, vUV - hp).rgb;
  sum += texture(uSrc, vUV + hp).rgb;
  sum += texture(uSrc, vUV + vec2(hp.x, -hp.y)).rgb;
  sum += texture(uSrc, vUV - vec2(hp.x, -hp.y)).rgb;
  fragColor = vec4(sum / 8.0, 1.0);
}
`;

export const FS_KAWASE_UP_GLSL = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc;
uniform vec2 uTexelSize;
out vec4 fragColor;
void main() {
  vec2 hp = uTexelSize * 0.5;
  vec3 sum = texture(uSrc, vUV + vec2(-hp.x * 2.0, 0.0)).rgb;
  sum += texture(uSrc, vUV + vec2(-hp.x, hp.y)).rgb * 2.0;
  sum += texture(uSrc, vUV + vec2(0.0, hp.y * 2.0)).rgb;
  sum += texture(uSrc, vUV + vec2(hp.x, hp.y)).rgb * 2.0;
  sum += texture(uSrc, vUV + vec2(hp.x * 2.0, 0.0)).rgb;
  sum += texture(uSrc, vUV + vec2(hp.x, -hp.y)).rgb * 2.0;
  sum += texture(uSrc, vUV + vec2(0.0, -hp.y * 2.0)).rgb;
  sum += texture(uSrc, vUV + vec2(-hp.x, -hp.y)).rgb * 2.0;
  fragColor = vec4(sum / 12.0, 1.0);
}
`;

export const FS_COMPOSITE_GLSL = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc;
uniform sampler2D uBloom;
uniform sampler2D uDepthTex;
uniform vec2 uTexelSize;
uniform float uIntensity;
uniform float uGamma;
uniform vec4 uColorGradeA;
uniform vec4 uColorGradeB;
out vec4 fragColor;
vec3 sanitizePost(vec3 c) {
  bvec3 bad = bvec3(isnan(c.x) || isinf(c.x), isnan(c.y) || isinf(c.y), isnan(c.z) || isinf(c.z));
  vec3 safe = vec3(bad.x ? 0.0 : c.x, bad.y ? 0.0 : c.y, bad.z ? 0.0 : c.z);
  return clamp(safe, vec3(0.0), vec3(65504.0));
}
void main() {
  vec3 sceneCol = sanitizePost(texture(uSrc, vUV).rgb);
  if (uColorGradeB.z > 0.01) {
    float cd = texture(uDepthTex, vUV).r;
    if (cd < 0.9992) {
      float cz = 450.0 / max(1800.0 - cd * 1799.75, 1e-4);
      float rot = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
      float occ = 0.0;
      for (int i = 0; i < 8; i++) {
        float fi = float(i) + 0.5;
        float ang = fi * 2.3999632 + rot;
        float rad = 2.5 + sqrt(fi / 8.0) * 8.5;
        vec2 suv = clamp(vUV + vec2(cos(ang), sin(ang)) * rad * uTexelSize, vec2(0.001), vec2(0.999));
        float nd = texture(uDepthTex, suv).r;
        float dz = cz - (450.0 / max(1800.0 - nd * 1799.75, 1e-4));
        occ += smoothstep(0.05, 0.30, dz) * (1.0 - smoothstep(1.2, 3.2, dz));
      }
      sceneCol *= (1.0 - clamp((occ * 0.125) * uColorGradeB.z * 1.35, 0.0, 0.48));
    }
  }
  if (uColorGradeB.y > 0.01) {
    vec2 o = uTexelSize;
    vec3 blur4 = (sanitizePost(texture(uSrc, vUV + vec2( o.x, 0.0)).rgb) +
                  sanitizePost(texture(uSrc, vUV + vec2(-o.x, 0.0)).rgb) +
                  sanitizePost(texture(uSrc, vUV + vec2( 0.0, o.y)).rgb) +
                  sanitizePost(texture(uSrc, vUV + vec2( 0.0,-o.y)).rgb)) * 0.25;
    sceneCol = max(vec3(0.0), sceneCol + (sceneCol - blur4) * (clamp(uColorGradeB.y, 0.0, 1.0) * 0.85));
  }
  float exposure = clamp(uColorGradeA.x > 0.01 ? uColorGradeA.x : 1.0, 0.35, 2.2);
  vec3 hdr = sanitizePost((sceneCol + sanitizePost(texture(uBloom, vUV).rgb) * uIntensity) * exposure);
  hdr = max(hdr, vec3(0.0));
  int pid = int(floor(uColorGradeA.w + 0.5));
  vec3 mapped = hdr;
  if (pid == 4) {
    mapped = clamp((hdr * (2.51 * hdr + 0.03)) / (hdr * (2.43 * hdr + 0.59) + 0.14), 0.0, 1.0);
  } else {
    const float startComp = 0.76;
    float peak = max(hdr.r, max(hdr.g, hdr.b));
    if (peak >= startComp) {
      float d = 1.0 - startComp;
      float newPeak = 1.0 - (d * d) / (peak + d - startComp);
      vec3 scaled = hdr * (newPeak / max(peak, 1e-5));
      float g = 1.0 / (0.15 * (peak - newPeak) + 1.0);
      mapped = mix(vec3(newPeak), scaled, g);
    }
    mapped = clamp(mapped, 0.0, 1.0);
  }
  float temp = clamp(uColorGradeB.x, -0.5, 0.5);
  mapped *= vec3(1.0 + temp * 0.24, 1.0 + temp * 0.03, 1.0 - temp * 0.24);
  if (pid == 2) mapped *= vec3(1.08, 1.02, 0.91);
  else if (pid == 3) mapped *= vec3(0.91, 0.99, 1.10);
  else if (pid == 6) mapped = vec3(mapped.r * 0.567 + mapped.g * 0.433, mapped.r * 0.242 + mapped.g * 0.758, mapped.g * 0.200 + mapped.b * 0.800);
  else if (pid == 7) mapped = vec3(mapped.r * 0.625 + mapped.g * 0.375, mapped.r * 0.300 + mapped.g * 0.700, mapped.g * 0.250 + mapped.b * 0.750);
  else if (pid == 8) mapped = vec3(mapped.r * 0.950 + mapped.g * 0.050, mapped.g * 0.433 + mapped.b * 0.567, mapped.g * 0.475 + mapped.b * 0.525);
  mapped = clamp(mapped, 0.0, 1.0);
  vec3 srgb = pow(max(mapped, vec3(1e-5)), vec3(1.0 / clamp(uGamma, 1.2, 3.2)));
  float ct = clamp(uColorGradeA.y > 0.01 ? uColorGradeA.y : 1.0, 0.5, 1.8) * ((pid == 1 || pid == 4) ? 1.08 : 1.0);
  float st = clamp(uColorGradeA.x > 0.01 ? uColorGradeA.z : 1.0, 0.0, 2.0) * (pid == 1 ? 1.24 : 1.0);
  srgb = clamp((srgb - vec3(0.5)) * ct + vec3(0.5), 0.0, 1.0);
  float luma = dot(srgb, vec3(0.2126, 0.7152, 0.0722));
  srgb = clamp(mix(vec3(luma), srgb, st), 0.0, 1.0);
  if (pid == 5) {
    vec3 q = vec3(31.0, 63.0, 31.0);
    srgb = floor(srgb * q + vec3(0.5)) / q;
  }
  fragColor = vec4(srgb, 1.0);
}
`;
