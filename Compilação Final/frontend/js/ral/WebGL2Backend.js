// public/js/ral/WebGL2Backend.js
// OpenGL ES 3.00 / WebGL 2 Backend with full visual parity to WebGPUBackend:
// 48B TBN + VertexColor, BC5 Normal Z-Reconstruction, Cubemap IBL, Terrain Texture2DArray Splatting,
// Skin SSS, Kajiya-Kay Hair, AION_Bg_Water, 2-Cascade CSM Shadows (2048x2048 atlas PCF),
// HDR RGBA16F MSAA FBO & Dual-Kawase Bloom + ACES Filmic Tone Mapping.

import { IRenderBackend, BackendType } from './RAL.js';
import { ShaderVariantManager } from './ShaderVariantManager.js';

const SHADOW_RES = 2048;

const VS_GLSL = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUV;
layout(location = 7) in vec4 aTangent;
layout(location = 8) in vec4 aVColor;

uniform mat4 uModel;
uniform mat4 uViewProj;

out vec3 vWorldNormal;
out vec3 vWorldPos;
out vec2 vUV;
out vec4 vWorldTangent;
out vec4 vVColor;

void main() {
  vec4 worldPos = uModel * vec4(aPosition, 1.0);
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(mat3(uModel) * aNormal);
  vUV = aUV;
  vec3 wt = mat3(uModel) * aTangent.xyz;
  float wtLen = length(wt);
  vWorldTangent = vec4(wtLen > 1e-5 ? (wt / wtLen) : vec3(1.0, 0.0, 0.0), aTangent.w);
  vVColor = aVColor;
  gl_Position = uViewProj * worldPos;
}
`;

const VS_SKINNED_GLSL = `#version 300 es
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
  vWorldNormal = normalize(mat3(uModel) * sNrm);
  vUV = aUV;
  vec3 wt = mat3(uModel) * sTan;
  float wtLen = length(wt);
  vWorldTangent = vec4(wtLen > 1e-5 ? (wt / wtLen) : vec3(1.0, 0.0, 0.0), aTangent.w);
  vVColor = aVColor;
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
layout(location = 7) in vec4 aTangent;
layout(location = 8) in vec4 aVColor;

uniform mat4 uViewProj;

out vec3 vWorldNormal;
out vec3 vWorldPos;
out vec2 vUV;
out vec4 vWorldTangent;
out vec4 vVColor;

void main() {
  mat4 uModelInst = mat4(aInstCol0, aInstCol1, aInstCol2, aInstCol3);
  vec4 worldPos = uModelInst * vec4(aPosition, 1.0);
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize((uModelInst * vec4(aNormal, 0.0)).xyz);
  vUV = aUV;
  vec3 wt = (uModelInst * vec4(aTangent.xyz, 0.0)).xyz;
  float wtLen = length(wt);
  vWorldTangent = vec4(wtLen > 1e-5 ? (wt / wtLen) : vec3(1.0, 0.0, 0.0), aTangent.w);
  vVColor = aVColor;
  gl_Position = uViewProj * worldPos;
}
`;

const FS_GLSL = `#version 300 es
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
uniform vec4 uTintDye;
uniform mat4 uShadowMat0;
uniform mat4 uShadowMat1;
uniform vec4 uCascadeParams; // x: split0, y: split1, z: shadowsEnabled, w: hdrDirectOutput

out vec4 fragColor;

vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec4 finishOut(vec3 hdrLinear, float alpha) {
  if (uCascadeParams.w > 0.5) {
    return vec4(max(hdrLinear, vec3(0.0)), alpha);
  }
  vec3 mapped = acesToneMap(max(hdrLinear, vec3(0.0)) * 1.15);
  float invGamma = 1.0 / max(uGamma, 2.2);
  return vec4(pow(mapped, vec3(invGamma)), alpha);
}

float sampleShadowCascadePCF3x3(vec3 worldPos, vec3 biasN, int cIdx) {
  vec3 bp = worldPos + biasN * (cIdx == 0 ? 0.035 : 0.08);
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

  float dist = length(vWorldPos - uCameraPos);
  float detFade = 1.0 - smoothstep(35.0, 140.0, dist);

  if (uHasDetailArray > 0.5 && uShaderMode > 6.5) {
    float maxL = max(1.0, uDetailArrayScales.z) - 1.0;
    float la = clamp(floor(vVColor.r * 255.0 + 0.5), 0.0, maxL);
    float lb = clamp(floor(vVColor.g * 255.0 + 0.5), 0.0, maxL);
    float wb = clamp(vVColor.b, 0.0, 1.0);
    vec2 uva = vec2(vWorldPos.x * max(0.02, uDetailArrayScales.x), -vWorldPos.z * max(0.02, uDetailArrayScales.x));
    vec2 uvb = vec2(vWorldPos.x * max(0.02, uDetailArrayScales.y), -vWorldPos.z * max(0.02, uDetailArrayScales.y));
    vec3 da = texture(uDetailArray, vec3(uva, la)).rgb;
    vec3 db = texture(uDetailArray, vec3(uvb, lb)).rgb;
    texColor.rgb *= mix(vec3(1.0), mix(da, db, wb) * 2.0, detFade);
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

  float fogMixWeight = clamp(1.0 - uIgnoreFog, 0.0, 1.0);
  float fogFactor = mix(1.0, clamp(exp(-dist * uFogDensity), 0.0, 1.0), fogMixWeight);
  vec3 fogLinear = pow(max(uFogColor, vec3(0.0)), vec3(2.2));

  if (uUnlitMode > 0.5) {
    vec3 baseUnlitLinear = pow(max(texColor.rgb, vec3(0.0)), vec3(2.2));
    float glowBoost = 1.0 + max(uEmissiveStrength, 0.0) * 0.25;
    vec3 unlitFogged = mix(fogLinear, baseUnlitLinear * glowBoost, fogFactor);
    if (uUnlitMode > 1.5 && uCascadeParams.w < 0.5) {
      float invGammaU = 1.0 / max(uGamma, 2.2);
      fragColor = vec4(pow(clamp(unlitFogged, vec3(0.0), vec3(1.0)), vec3(invGammaU)), outAlpha);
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
      vec3 T = normalize(vWorldTangent.xyz);
      vec3 B = cross(baseN, T) * vWorldTangent.w;
      N = normalize(baseN * max(0.25, nMap.z) + (T * nMap.x + B * nMap.y) * nStr);
    } else {
      vec3 r2perp = cross(dPdy, baseN);
      vec3 r1perp = cross(baseN, dPdx);
      vec3 T = r2perp * dUVdx.x + r1perp * dUVdy.x;
      vec3 B = r2perp * dUVdx.y + r1perp * dUVdy.y;
      float invmax = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-6));
      N = normalize(baseN + (T * (nMap.x * invmax) + B * (nMap.y * invmax)) * nStr);
    }
  }

  vec3 L = normalize(uSunDir);
  vec3 V = normalize(uCameraPos - vWorldPos);
  vec3 wN = N;
  if (uShaderMode > 0.5 && uShaderMode < 1.5) {
    float w1 = sin(vWorldPos.x * 0.45 + uTime * 1.45) * cos(vWorldPos.z * 0.38 - uTime * 1.10);
    float w2 = cos(vWorldPos.x * 0.85 - uTime * 1.95) * sin(vWorldPos.z * 0.72 + uTime * 1.35);
    wN = normalize(vec3(w1 * 0.14 + w2 * 0.08, 1.0, w2 * 0.14 - w1 * 0.08));
  }
  vec3 H = normalize(L + V);

  vec3 vtxColLinear = (uShaderMode > 6.5) ? vec3(1.0) : pow(clamp(vVColor.rgb, 0.0, 1.0), vec3(2.2));
  vec3 baseLinear = pow(max(texColor.rgb, vec3(0.0)), vec3(2.2)) * vtxColLinear;

  float csmShadow = 1.0;
  if (uCascadeParams.z > 0.5 && dist < uCascadeParams.y) {
    float s0 = sampleShadowCascadePCF3x3(vWorldPos, baseN, 0);
    if (dist < uCascadeParams.x - 4.0) {
      csmShadow = s0;
    } else if (dist < uCascadeParams.x) {
      float s1 = sampleShadowCascadePCF3x3(vWorldPos, baseN, 1);
      csmShadow = mix(s0, s1, (dist - (uCascadeParams.x - 4.0)) / 4.0);
    } else {
      csmShadow = sampleShadowCascadePCF3x3(vWorldPos, baseN, 1);
    }
  }

  float rawNdotL = dot(wN, L);
  float nLitFactor = smoothstep(-0.15, 0.25, rawNdotL) * 0.75 + 0.25;
  float sunVis = mix(0.26, 1.0, csmShadow) * nLitFactor;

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
  float specStrength = max(uSpecularStrength, 0.22);
  if (uHasSpecularMap > 0) {
    specStrength *= (0.25 + spLuma * 1.8);
  }
  float shininess = max(uShininess, 24.0);
  float specTerm = pow(max(dot(wN, H), 0.0), shininess) * specStrength * sunVis;
  if (uShaderMode > 5.5 && uShaderMode < 6.5) {
    vec3 hairB = cross(baseN, vWorldTangent.xyz) * vWorldTangent.w;
    if (uHasVertexTangents < 0.5) {
      vec3 r2p = cross(dPdy, baseN);
      vec3 r1p = cross(baseN, dPdx);
      hairB = normalize(r2p * dUVdx.y + r1p * dUVdy.y + cross(wN, vec3(0.0, 1.0, 0.0)) * 1e-4 + vec3(0.0, 1e-5, 0.0));
    }
    vec3 hairT = normalize(hairB + wN * ((spLuma - 0.5) * 0.42));
    float dotTH = dot(hairT, H);
    float sinTH = sqrt(max(0.0, 1.0 - dotTH * dotTH));
    float hairTintLuma = max(0.35, dot(uTintHair.rgb, vec3(0.299, 0.587, 0.114)));
    specTerm = (pow(sinTH, 28.0) * 0.72 + pow(sinTH, 12.0) * 0.28 * hairTintLuma) * specStrength * sunVis;
  }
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
      float pNdotL = max(dot(wN, pL), 0.12);
      pointDiffuse += lColInt.rgb * (pNdotL * atten);
      float pSpec = pow(max(dot(wN, pH), 0.0), shininess) * specStrength * atten;
      pointSpec += lColInt.rgb * pSpec;
    }
  }

  vec3 reflDir = reflect(-V, wN);
  vec3 envSample = pow(max(textureLod(uEnvCube, reflDir, 1.0).rgb, vec3(0.0)), vec3(2.2));
  vec3 skyEnvFallback = mix(vec3(0.18, 0.24, 0.34), vec3(0.55, 0.72, 0.96), clamp(reflDir.y * 0.5 + 0.5, 0.0, 1.0));
  vec3 envColor = uHasEnvCube > 0.5 ? envSample : skyEnvFallback;
  float fresnel = 0.04 + 0.96 * pow(1.0 - max(dot(wN, V), 0.0), 4.0);

  vec3 envReflect = vec3(0.0);
  if (uHasEnvCube > 0.5 && uHasSpecularMap > 0) {
    envReflect = envColor * (spLuma * fresnel * 0.85);
  }

  float finalAlpha = outAlpha;
  vec3 litLinear = vec3(0.0);
  if (uShaderMode > 0.5 && uShaderMode < 1.5) {
    vec3 deepWater = vec3(0.025, 0.14, 0.22);
    vec3 shallowWater = vec3(0.07, 0.34, 0.40);
    vec3 waterBody = mix(shallowWater, deepWater, clamp(max(dot(wN, V), 0.0), 0.0, 1.0));
    vec3 waterSunGlint = uSunColor * (pow(max(dot(wN, H), 0.0), 192.0) * 1.45 * csmShadow);
    litLinear = waterBody * (ambient + diffuse) + mix(vec3(0.0), envColor * 0.85, fresnel) + waterSunGlint;
    finalAlpha = clamp(0.46 + 0.48 * fresnel, 0.46, 0.96);
  } else {
    if (uShaderMode > 3.5 && uShaderMode < 4.5) {
      envReflect += (envColor * 0.4 + uSunColor * 0.28) * fresnel;
    }
    litLinear = (ambient + diffuse + pointDiffuse) * baseLinear + sssScatter + (specular + pointSpec) * 0.38 + emissive + envReflect;
  }

  litLinear = mix(fogLinear, litLinear, fogFactor);
  fragColor = finishOut(litLinear, finalAlpha);
}
`;

const VS_SHADOW_GLSL = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
uniform mat4 uModel;
uniform mat4 uViewProj;
void main() { gl_Position = uViewProj * (uModel * vec4(aPosition, 1.0)); }
`;

const VS_SHADOW_SKINNED_GLSL = `#version 300 es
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

const VS_SHADOW_INST_GLSL = `#version 300 es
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

const FS_SHADOW_GLSL = `#version 300 es
precision highp float;
void main() {}
`;

const VS_POST_GLSL = `#version 300 es
precision highp float;
out vec2 vUV;
void main() {
  vec2 pos[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
  vec2 p = pos[gl_VertexID];
  vUV = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const FS_PREFILTER_GLSL = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc;
uniform vec2 uTexelSize;
uniform float uThreshold;
out vec4 fragColor;
void main() {
  vec3 c = (texture(uSrc, vUV + vec2(-uTexelSize.x, -uTexelSize.y)).rgb +
            texture(uSrc, vUV + vec2( uTexelSize.x, -uTexelSize.y)).rgb +
            texture(uSrc, vUV + vec2(-uTexelSize.x,  uTexelSize.y)).rgb +
            texture(uSrc, vUV + vec2( uTexelSize.x,  uTexelSize.y)).rgb) * 0.25;
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float contrib = max(0.0, luma - uThreshold) / max(luma, 1e-4);
  fragColor = vec4(c * contrib, 1.0);
}
`;

const FS_KAWASE_DOWN_GLSL = `#version 300 es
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

const FS_KAWASE_UP_GLSL = `#version 300 es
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

const FS_COMPOSITE_GLSL = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc;
uniform sampler2D uBloom;
uniform float uIntensity;
uniform float uGamma;
out vec4 fragColor;
void main() {
  vec3 hdr = (texture(uSrc, vUV).rgb + texture(uBloom, vUV).rgb * uIntensity) * 1.15;
  hdr = max(hdr, vec3(0.0));
  vec3 mapped = clamp((hdr * (2.51 * hdr + 0.03)) / (hdr * (2.43 * hdr + 0.59) + 0.14), 0.0, 1.0);
  fragColor = vec4(pow(mapped, vec3(1.0 / max(uGamma, 2.2))), 1.0);
}
`;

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
    this._createShadowResources();
    if (extFloat) {
      this._createHdrBloomResources();
    }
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
      'uGamma', 'uSampler', 'uNormalMap', 'uSpecularMap', 'uEmissiveMap', 'uTintMask',
      'uEnvCube', 'uDetailArray', 'uShadowMap',
      'uHasTexture', 'uHasNormalMap', 'uHasSpecularMap', 'uHasEmissiveMap',
      'uNormalStrength', 'uEmissiveStrength', 'uUnlitMode', 'uAlphaTest', 'uOpacity', 'uIgnoreFog',
      'uTime', 'uShaderMode', 'uHasVertexTangents', 'uNormalIsBc5', 'uHasEnvCube', 'uHasDetailArray',
      'uDetailArrayScales', 'uPointLightCount',
      'uPointLightPos[0]', 'uPointLightPos[1]', 'uPointLightPos[2]', 'uPointLightPos[3]',
      'uPointLightColor[0]', 'uPointLightColor[1]', 'uPointLightColor[2]', 'uPointLightColor[3]',
      'uTerrainDetail', 'uTintSkin', 'uTintHair', 'uTintDye',
      'uShadowMat0', 'uShadowMat1', 'uCascadeParams', 'uBoneTex'
    ];
    const map = {};
    for (const n of names) map[n] = gl.getUniformLocation(prog, n);
    return map;
  }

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
      composite: mkPost(FS_COMPOSITE_GLSL, ['uSrc', 'uBloom', 'uIntensity', 'uGamma'])
    };
    this.shaderVariantManager.basePipelinesCompiled = 10;

    this.instanceVbo = gl.createBuffer();
    this.allocatedBuffers.add(this.instanceVbo);
    if (typeof gl.createVertexArray === 'function') this.emptyVao = gl.createVertexArray();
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
  }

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
  }

  _destroyHdrBloomResources() {
    const gl = this.gl;
    if (!gl) return;
    if (this.hdrMsaaFbo) gl.deleteFramebuffer(this.hdrMsaaFbo);
    if (this.hdrResolveFbo) gl.deleteFramebuffer(this.hdrResolveFbo);
    if (this.hdrColorRb) gl.deleteRenderbuffer(this.hdrColorRb);
    if (this.hdrDepthRb) gl.deleteRenderbuffer(this.hdrDepthRb);
    if (this.hdrResolveTex) gl.deleteTexture(this.hdrResolveTex);
    for (const bt of this.bloomTargets) {
      if (bt.fbo) gl.deleteFramebuffer(bt.fbo);
      if (bt.tex) gl.deleteTexture(bt.tex);
    }
    this.hdrMsaaFbo = this.hdrResolveFbo = this.hdrColorRb = this.hdrDepthRb = this.hdrResolveTex = null;
    this.bloomTargets = [];
  }

  _createHdrBloomResources() {
    const gl = this.gl;
    if (!gl.renderbufferStorageMultisample || !gl.blitFramebuffer || !gl.RGBA16F) return;
    try {
      this._destroyHdrBloomResources();
      const w = Math.max(1, this.canvas.width || 1);
      const h = Math.max(1, this.canvas.height || 1);
      const maxSamples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 4);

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
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this._hdrTargetSize = [w, h];
    } catch (e) {
      console.warn('[WebGL2Backend] HDR MSAA FBO notice:', e.message);
      this._destroyHdrBloomResources();
    }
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
      if (this.capabilities.floatRenderTargets && width > 0 && height > 0) {
        if (!this._hdrTargetSize || this._hdrTargetSize[0] !== width || this._hdrTargetSize[1] !== height) {
          this._createHdrBloomResources();
        }
      }
    }
  }

  deleteTexture(texture) {
    if (this.gl && texture) {
      this._trackTextureFree(texture);
      this.gl.deleteTexture(texture);
      this.allocatedTextures.delete(texture);
    }
  }

  beginShadowPass(cascadeIdx, lightViewProjMatrix, splitDist = 28.0) {
    if (this.disposed || !this.gl || !this.shadowFbo) return false;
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
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.shadowProgram);
    return true;
  }

  endShadowPass() {
    const gl = this.gl;
    if (gl && this._inShadowPass) {
      gl.disable(gl.SCISSOR_TEST);
      gl.colorMask(true, true, true, true);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    this._inShadowPass = false;
  }

  beginFrame(clearColor = [0.05, 0.07, 0.12, 1.0], _depth = 1.0, frameOptions = null) {
    if (this.disposed || !this.gl) return;
    const gl = this.gl;
    this._inShadowPass = false;
    const wantHdr = frameOptions?.postProcess !== false && Boolean(this.hdrMsaaFbo && this.hdrResolveFbo);
    if (wantHdr && (!this._hdrTargetSize || this._hdrTargetSize[0] !== this.canvas.width || this._hdrTargetSize[1] !== this.canvas.height)) {
      this._createHdrBloomResources();
    }
    this._hdrActiveThisFrame = wantHdr && Boolean(this.hdrMsaaFbo);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this._hdrActiveThisFrame ? this.hdrMsaaFbo : null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(clearColor[0], clearColor[1], clearColor[2], clearColor[3]);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.program);
  }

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
    if (uLocs.uSpecularStrength) gl.uniform1f(uLocs.uSpecularStrength, lighting.specularStrength ?? 0.28);
    if (uLocs.uShininess) gl.uniform1f(uLocs.uShininess, lighting.shininess ?? 36.0);
    this._lastGamma = lighting.gamma ?? 2.2;
    if (uLocs.uGamma) gl.uniform1f(uLocs.uGamma, this._lastGamma);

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
      gl.uniform1i(uLocs.uHasNormalMap, normalTex ? 1 : 0);
      gl.uniform1f(uLocs.uNormalStrength, (isMatBundle && Number.isFinite(texture.normalStrength)) ? texture.normalStrength : 0.85);
      if (uLocs.uNormalIsBc5) gl.uniform1f(uLocs.uNormalIsBc5, (normalTex && normalTex._isBc5) ? 1.0 : 0.0);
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
    if (uLocs.uTime) gl.uniform1f(uLocs.uTime, Number(lighting.timeSec || 0.0));
    if (uLocs.uShaderMode) gl.uniform1f(uLocs.uShaderMode, variant.shaderMode);
    if (uLocs.uHasVertexTangents) gl.uniform1f(uLocs.uHasVertexTangents, mesh?.vertexStride === 48 ? 1.0 : 0.0);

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
  }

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

  drawIndexed(mesh, modelMatrix, viewProjMatrix, lighting, texture, submeshRange = null) {
    if (this.disposed || !this.gl || !mesh?.gpuVertexBuffer || !mesh?.gpuIndexBuffer) return;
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
    }
  }

  drawMeshInstanced(mesh, instanceMatrices, instanceCount, viewProjMatrix, lighting, texture, submeshRange = null) {
    const count = Math.max(0, instanceCount | 0);
    if (this.disposed || !this.gl || count === 0 || !mesh?.gpuVertexBuffer || !mesh?.gpuIndexBuffer) return;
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

    // Resolve MSAA RGBA16F renderbuffer into RGBA16F texture
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.hdrMsaaFbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.hdrResolveFbo);
    gl.blitFramebuffer(0, 0, sw, sh, 0, 0, sw, sh, gl.COLOR_BUFFER_BIT, gl.NEAREST);

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    if (this.emptyVao) gl.bindVertexArray(this.emptyVao);

    const bt0 = this.bloomTargets[0];
    const bt1 = this.bloomTargets[1];
    const bt2 = this.bloomTargets[2];
    const btUp4 = this.bloomTargets[3];
    const btUp2 = this.bloomTargets[4];

    const runPass = (progObj, srcTex, targetFbo, w, h, extra) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo);
      gl.viewport(0, 0, w, h);
      gl.useProgram(progObj.prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, srcTex);
      if (progObj.locs.uSrc) gl.uniform1i(progObj.locs.uSrc, 0);
      if (progObj.locs.uTexelSize) gl.uniform2f(progObj.locs.uTexelSize, 1 / Math.max(1, extra?.srcW || w), 1 / Math.max(1, extra?.srcH || h));
      if (progObj.locs.uThreshold) gl.uniform1f(progObj.locs.uThreshold, 1.15);
      if (progObj.locs.uBloom && extra?.bloomTex) {
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, extra.bloomTex);
        gl.uniform1i(progObj.locs.uBloom, 1);
      }
      if (progObj.locs.uIntensity) gl.uniform1f(progObj.locs.uIntensity, 0.42);
      if (progObj.locs.uGamma) gl.uniform1f(progObj.locs.uGamma, this._lastGamma);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    runPass(this.postPrograms.prefilter, this.hdrResolveTex, bt0.fbo, bt0.w, bt0.h, { srcW: sw, srcH: sh });
    runPass(this.postPrograms.down, bt0.tex, bt1.fbo, bt1.w, bt1.h, { srcW: bt0.w, srcH: bt0.h });
    runPass(this.postPrograms.down, bt1.tex, bt2.fbo, bt2.w, bt2.h, { srcW: bt1.w, srcH: bt1.h });
    runPass(this.postPrograms.up, bt2.tex, btUp4.fbo, btUp4.w, btUp4.h, { srcW: bt2.w, srcH: bt2.h });
    runPass(this.postPrograms.up, btUp4.tex, btUp2.fbo, btUp2.w, btUp2.h, { srcW: btUp4.w, srcH: btUp4.h });
    runPass(this.postPrograms.composite, this.hdrResolveTex, null, sw, sh, { bloomTex: btUp2.tex });

    if (this.emptyVao) gl.bindVertexArray(null);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  endFrame() {
    if (this.gl) {
      if (this._hdrActiveThisFrame) {
        this._runBloomAndComposite();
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
    if (this.program) gl.deleteProgram(this.program);
    if (this.skinnedProgram) gl.deleteProgram(this.skinnedProgram);
    if (this.instancedProgram) gl.deleteProgram(this.instancedProgram);
    if (this.shadowProgram) gl.deleteProgram(this.shadowProgram);
    if (this.shadowSkinnedProgram) gl.deleteProgram(this.shadowSkinnedProgram);
    if (this.shadowInstProgram) gl.deleteProgram(this.shadowInstProgram);
    if (this.postPrograms) {
      for (const p of Object.values(this.postPrograms)) gl.deleteProgram(p.prog);
    }

    this.allocatedBuffers.clear();
    this.allocatedTextures.clear();
    this.gl = null;
  }
}
