// public/js/ral/WebGPUBackend.js
// Native WebGPU Backend with CryEngine Lighting, Hardware GPU Instancing,
// 48B Orthogonal TBN + VertexColor, BC5 Normal Z-Reconstruction, Cubemap IBL,
// Terrain Texture2DArray Splatting, Skin SSS, Kajiya-Kay Hair, AION_Bg_Water,
// 2-Cascade CSM Shadows (2048x2048 PCF 3x3), HDR rgba16float MSAA 4x & Dual-Kawase Bloom.

import { IRenderBackend, BackendType } from './RAL.js';
import { ShaderVariantManager } from './ShaderVariantManager.js';

const WGSL_SHADER = /* wgsl */ `
struct Uniforms {
  viewProjMatrix: mat4x4<f32>,
  modelMatrix: mat4x4<f32>,
  sunDir: vec4<f32>,             // xyz: sunDir, w: ignoreFog
  sunColor: vec4<f32>,           // rgb: sunColor, w: opacity
  ambientColor: vec4<f32>,       // rgb: ambientColor, w: alphaTest
  fogColor: vec4<f32>,           // rgb: fogColor, w: terrain detail legacy enc
  params: vec4<f32>,             // x: fogDensity, y: hasTexture, z: specularStrength, w: shininess
  cameraPos: vec4<f32>,          // xyz: cameraPos, w: gamma
  materialParams: vec4<f32>,     // x: normalStrength, y: specularMapGain, z: emissiveStrength, w: unlitMode
  materialFlags: vec4<f32>,      // x: hasNormalMap, y: hasSpecularMap, z: hasEmissiveMap, w: diffuseGain
  fxParams: vec4<f32>,           // x: timeSec, y: shaderMode, z: pointLightCount, w: hasVertexTangents
  pointLightPos: array<vec4<f32>, 4>,
  pointLightColor: array<vec4<f32>, 4>,
  tintSkin: vec4<f32>,           // rgb: skin color, w: enabled
  tintHair: vec4<f32>,           // rgb: hair color, w: enabled
  tintDye: vec4<f32>,            // rgb: item dye color, w: enabled
  shadowMat0: mat4x4<f32>,
  shadowMat1: mat4x4<f32>,
  cascadeParams: vec4<f32>,      // x: split0, y: split1, z: shadowsEnabled, w: hdrDirectOutput
  extraFlags: vec4<f32>,         // x: normalIsBc5, y: hasEnvCubemap, z: hasDetailArray, w: hasDetailParams
  terrainArrayScales: vec4<f32>  // x: scaleA, y: scaleB, z: layerCount, w: unused
};

@group(0) @binding(0) var<uniform> u: Uniforms;
struct BonePalette {
  rows: array<vec4<f32>, 384>
};
@group(0) @binding(1) var<uniform> bonePalette: BonePalette;
@group(1) @binding(0) var s_sampler: sampler;
@group(1) @binding(1) var t_diffuse: texture_2d<f32>;
@group(1) @binding(2) var t_normal: texture_2d<f32>;
@group(1) @binding(3) var t_specular: texture_2d<f32>;
@group(1) @binding(4) var t_emissive: texture_2d<f32>;
@group(1) @binding(5) var t_tintmask: texture_2d<f32>;
@group(1) @binding(6) var t_envcube: texture_cube<f32>;
@group(1) @binding(7) var t_detail_array: texture_2d_array<f32>;

@group(2) @binding(0) var s_shadow_cmp: sampler_comparison;
@group(2) @binding(1) var t_shadow_csm: texture_depth_2d_array;

struct VertexInput32 {
  @location(0) position: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>
};

struct VertexInput48 {
  @location(0) position: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(7) tangent: vec4<f32>,
  @location(8) vcolor: vec4<f32>
};

struct VertexInput64 {
  @location(0) position: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(7) tangent: vec4<f32>,
  @location(8) vcolor: vec4<f32>,
  @location(9) joints: vec4<u32>,
  @location(10) weights: vec4<f32>
};

struct InstanceInput {
  @location(3) instCol0: vec4<f32>,
  @location(4) instCol1: vec4<f32>,
  @location(5) instCol2: vec4<f32>,
  @location(6) instCol3: vec4<f32>
};

struct VertexOutput {
  @builtin(position) clipPosition: vec4<f32>,
  @location(0) worldNormal: vec3<f32>,
  @location(1) uv: vec2<f32>,
  @location(2) worldPos: vec3<f32>,
  @location(3) worldTangent: vec4<f32>,
  @location(4) vcolor: vec4<f32>
};

fn acesToneMap(x: vec3<f32>) -> vec3<f32> {
  let a = 2.51;
  let b = 0.03;
  let c = 2.43;
  let d = 0.59;
  let e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn finishOutput(hdrLinear: vec3<f32>, alpha: f32) -> vec4<f32> {
  if (u.cascadeParams.w > 0.5) {
    return vec4<f32>(max(hdrLinear, vec3<f32>(0.0)), alpha);
  }
  let mapped = acesToneMap(max(hdrLinear, vec3<f32>(0.0)) * 1.15);
  let invGamma = 1.0 / max(u.cameraPos.w, 2.2);
  return vec4<f32>(pow(mapped, vec3<f32>(invGamma)), alpha);
}

@vertex
fn vs_main_32(in: VertexInput32) -> VertexOutput {
  var out: VertexOutput;
  let worldPos4 = u.modelMatrix * vec4<f32>(in.position, 1.0);
  out.clipPosition = u.viewProjMatrix * worldPos4;
  out.worldPos = worldPos4.xyz;
  out.worldNormal = normalize((u.modelMatrix * vec4<f32>(in.normal, 0.0)).xyz);
  out.uv = in.uv;
  out.worldTangent = vec4<f32>(1.0, 0.0, 0.0, 1.0);
  out.vcolor = vec4<f32>(1.0, 1.0, 1.0, 1.0);
  return out;
}

@vertex
fn vs_main_48(in: VertexInput48) -> VertexOutput {
  var out: VertexOutput;
  let worldPos4 = u.modelMatrix * vec4<f32>(in.position, 1.0);
  out.clipPosition = u.viewProjMatrix * worldPos4;
  out.worldPos = worldPos4.xyz;
  out.worldNormal = normalize((u.modelMatrix * vec4<f32>(in.normal, 0.0)).xyz);
  out.uv = in.uv;
  let wt = (u.modelMatrix * vec4<f32>(in.tangent.xyz, 0.0)).xyz;
  let wtLen = length(wt);
  out.worldTangent = vec4<f32>(select(vec3<f32>(1.0, 0.0, 0.0), wt / max(wtLen, 1e-5), wtLen > 1e-5), in.tangent.w);
  out.vcolor = in.vcolor;
  return out;
}

@vertex
fn vs_instanced_32(in: VertexInput32, inst: InstanceInput) -> VertexOutput {
  var out: VertexOutput;
  let instModel = mat4x4<f32>(inst.instCol0, inst.instCol1, inst.instCol2, inst.instCol3);
  let worldPos4 = instModel * vec4<f32>(in.position, 1.0);
  out.clipPosition = u.viewProjMatrix * worldPos4;
  out.worldPos = worldPos4.xyz;
  out.worldNormal = normalize((instModel * vec4<f32>(in.normal, 0.0)).xyz);
  out.uv = in.uv;
  out.worldTangent = vec4<f32>(1.0, 0.0, 0.0, 1.0);
  out.vcolor = vec4<f32>(1.0, 1.0, 1.0, 1.0);
  return out;
}

@vertex
fn vs_instanced_48(in: VertexInput48, inst: InstanceInput) -> VertexOutput {
  var out: VertexOutput;
  let instModel = mat4x4<f32>(inst.instCol0, inst.instCol1, inst.instCol2, inst.instCol3);
  let worldPos4 = instModel * vec4<f32>(in.position, 1.0);
  out.clipPosition = u.viewProjMatrix * worldPos4;
  out.worldPos = worldPos4.xyz;
  out.worldNormal = normalize((instModel * vec4<f32>(in.normal, 0.0)).xyz);
  out.uv = in.uv;
  let wt = (instModel * vec4<f32>(in.tangent.xyz, 0.0)).xyz;
  let wtLen = length(wt);
  out.worldTangent = vec4<f32>(select(vec3<f32>(1.0, 0.0, 0.0), wt / max(wtLen, 1e-5), wtLen > 1e-5), in.tangent.w);
  out.vcolor = in.vcolor;
  return out;
}

@vertex
fn vs_skinned_64(in: VertexInput64) -> VertexOutput {
  var out: VertexOutput;
  let b0 = min(in.joints.x, 127u) * 3u;
  let b1 = min(in.joints.y, 127u) * 3u;
  let b2 = min(in.joints.z, 127u) * 3u;
  let b3 = min(in.joints.w, 127u) * 3u;
  let w = in.weights;
  let r0 = bonePalette.rows[b0] * w.x + bonePalette.rows[b1] * w.y + bonePalette.rows[b2] * w.z + bonePalette.rows[b3] * w.w;
  let r1 = bonePalette.rows[b0 + 1u] * w.x + bonePalette.rows[b1 + 1u] * w.y + bonePalette.rows[b2 + 1u] * w.z + bonePalette.rows[b3 + 1u] * w.w;
  let r2 = bonePalette.rows[b0 + 2u] * w.x + bonePalette.rows[b1 + 2u] * w.y + bonePalette.rows[b2 + 2u] * w.z + bonePalette.rows[b3 + 2u] * w.w;
  let p4 = vec4<f32>(in.position, 1.0);
  let skinnedPos = vec3<f32>(dot(r0, p4), dot(r1, p4), dot(r2, p4));
  let nRaw = vec3<f32>(dot(r0.xyz, in.normal), dot(r1.xyz, in.normal), dot(r2.xyz, in.normal));
  let nLen = length(nRaw);
  let skinnedNrm = select(in.normal, nRaw / max(nLen, 1e-5), nLen > 1e-5);
  let tRaw = vec3<f32>(dot(r0.xyz, in.tangent.xyz), dot(r1.xyz, in.tangent.xyz), dot(r2.xyz, in.tangent.xyz));

  let worldPos4 = u.modelMatrix * vec4<f32>(skinnedPos, 1.0);
  out.clipPosition = u.viewProjMatrix * worldPos4;
  out.worldPos = worldPos4.xyz;
  out.worldNormal = normalize((u.modelMatrix * vec4<f32>(skinnedNrm, 0.0)).xyz);
  out.uv = in.uv;
  let wt = (u.modelMatrix * vec4<f32>(tRaw, 0.0)).xyz;
  let wtLen = length(wt);
  out.worldTangent = vec4<f32>(select(vec3<f32>(1.0, 0.0, 0.0), wt / max(wtLen, 1e-5), wtLen > 1e-5), in.tangent.w);
  out.vcolor = in.vcolor;
  return out;
}

@vertex
fn vs_shadow_32(in: VertexInput32) -> @builtin(position) vec4<f32> {
  let wp = u.modelMatrix * vec4<f32>(in.position, 1.0);
  return u.viewProjMatrix * wp;
}

@vertex
fn vs_shadow_48(in: VertexInput48) -> @builtin(position) vec4<f32> {
  let wp = u.modelMatrix * vec4<f32>(in.position, 1.0);
  return u.viewProjMatrix * wp;
}

@vertex
fn vs_shadow_skinned_64(in: VertexInput64) -> @builtin(position) vec4<f32> {
  let b0 = min(in.joints.x, 127u) * 3u;
  let b1 = min(in.joints.y, 127u) * 3u;
  let b2 = min(in.joints.z, 127u) * 3u;
  let b3 = min(in.joints.w, 127u) * 3u;
  let w = in.weights;
  let r0 = bonePalette.rows[b0] * w.x + bonePalette.rows[b1] * w.y + bonePalette.rows[b2] * w.z + bonePalette.rows[b3] * w.w;
  let r1 = bonePalette.rows[b0 + 1u] * w.x + bonePalette.rows[b1 + 1u] * w.y + bonePalette.rows[b2 + 1u] * w.z + bonePalette.rows[b3 + 1u] * w.w;
  let r2 = bonePalette.rows[b0 + 2u] * w.x + bonePalette.rows[b1 + 2u] * w.y + bonePalette.rows[b2 + 2u] * w.z + bonePalette.rows[b3 + 2u] * w.w;
  let p4 = vec4<f32>(in.position, 1.0);
  let skinnedPos = vec3<f32>(dot(r0, p4), dot(r1, p4), dot(r2, p4));
  let wp = u.modelMatrix * vec4<f32>(skinnedPos, 1.0);
  return u.viewProjMatrix * wp;
}

@vertex
fn vs_shadow_instanced_32(in: VertexInput32, inst: InstanceInput) -> @builtin(position) vec4<f32> {
  let instModel = mat4x4<f32>(inst.instCol0, inst.instCol1, inst.instCol2, inst.instCol3);
  return u.viewProjMatrix * (instModel * vec4<f32>(in.position, 1.0));
}

@vertex
fn vs_shadow_instanced_48(in: VertexInput48, inst: InstanceInput) -> @builtin(position) vec4<f32> {
  let instModel = mat4x4<f32>(inst.instCol0, inst.instCol1, inst.instCol2, inst.instCol3);
  return u.viewProjMatrix * (instModel * vec4<f32>(in.position, 1.0));
}

fn sampleShadowCascadePCF3x3(worldPos: vec3<f32>, biasN: vec3<f32>, cascadeIdx: i32) -> f32 {
  let biasedPos = worldPos + biasN * select(0.08, 0.035, cascadeIdx == 0);
  let mat = select(u.shadowMat1, u.shadowMat0, cascadeIdx == 0);
  let clip = mat * vec4<f32>(biasedPos, 1.0);
  let ndc = clip.xyz / max(clip.w, 1e-5);
  let uv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
  let depth = ndc.z;
  if (uv.x <= 0.002 || uv.x >= 0.998 || uv.y <= 0.002 || uv.y >= 0.998 || depth <= 0.0 || depth >= 1.0) {
    return 1.0;
  }
  let texel = 1.0 / 2048.0;
  var acc = 0.0;
  for (var oy = -1; oy <= 1; oy = oy + 1) {
    for (var ox = -1; ox <= 1; ox = ox + 1) {
      let off = vec2<f32>(f32(ox) * texel, f32(oy) * texel);
      acc = acc + textureSampleCompareLevel(t_shadow_csm, s_shadow_cmp, uv + off, cascadeIdx, depth);
    }
  }
  return acc / 9.0;
}

@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
  let timeSec = u.fxParams.x;
  let shaderMode = u.fxParams.y;
  let ptLightCount = i32(clamp(u.fxParams.z, 0.0, 4.0));
  let hasVtxTangents = u.fxParams.w > 0.5;
  var sampleUv = in.uv;
  if (shaderMode > 0.5 && shaderMode < 1.5) {
    sampleUv = in.uv + vec2<f32>(sin(timeSec * 1.15 + in.worldPos.z * 0.22) * 0.014, timeSec * 0.032);
  }

  let dPdx = dpdx(in.worldPos);
  let dPdy = dpdy(in.worldPos);
  let dUVdx = dpdx(sampleUv);
  let dUVdy = dpdy(sampleUv);
  let baseN = normalize(in.worldNormal);
  let geoN = normalize(cross(dPdx, dPdy));
  var N = normalize(mix(baseN, geoN, 0.08));

  let rawColor = select(
    vec4<f32>(0.78, 0.75, 0.68, 1.0),
    textureSample(t_diffuse, s_sampler, sampleUv),
    u.params.y > 0.5
  );
  let normSample = textureSample(t_normal, s_sampler, sampleUv);
  let specSample = textureSample(t_specular, s_sampler, sampleUv);
  let illumSample = textureSample(t_emissive, s_sampler, sampleUv).rgb;
  let tintMaskS = textureSample(t_tintmask, s_sampler, sampleUv).rgb;

  // Terrain detail array splatting or legacy single-layer detail
  let terrainEnc = u.fogColor.w;
  let tAxisLegacy = floor(terrainEnc / 100.0);
  let tScaleULegacy = terrainEnc - tAxisLegacy * 100.0;
  let tScaleVLegacy = u.materialParams.z;
  var detUVLegacy = vec2<f32>(in.worldPos.x * tScaleULegacy, -in.worldPos.z * tScaleVLegacy);
  if (tAxisLegacy > 1.5) {
    detUVLegacy = vec2<f32>(in.worldPos.x * tScaleULegacy, -in.worldPos.y * tScaleVLegacy);
  } else if (tAxisLegacy > 0.5) {
    detUVLegacy = vec2<f32>(-in.worldPos.z * tScaleULegacy, -in.worldPos.y * tScaleVLegacy);
  }
  let detSampleLegacy = textureSample(t_emissive, s_sampler, detUVLegacy).rgb;

  let maxLayers = max(1, i32(round(u.terrainArrayScales.z)));
  let layerA = clamp(i32(round(in.vcolor.r * 255.0)), 0, maxLayers - 1);
  let layerB = clamp(i32(round(in.vcolor.g * 255.0)), 0, maxLayers - 1);
  let weightB = clamp(in.vcolor.b, 0.0, 1.0);
  let arrScaleA = max(0.02, u.terrainArrayScales.x);
  let arrScaleB = max(0.02, u.terrainArrayScales.y);
  let arrUvA = vec2<f32>(in.worldPos.x * arrScaleA, -in.worldPos.z * arrScaleA);
  let arrUvB = vec2<f32>(in.worldPos.x * arrScaleB, -in.worldPos.z * arrScaleB);
  let dArrAdx = dpdx(arrUvA);
  let dArrAdy = dpdy(arrUvA);
  let dArrBdx = dpdx(arrUvB);
  let dArrBdy = dpdy(arrUvB);
  let detArrA = textureSampleGrad(t_detail_array, s_sampler, arrUvA, layerA, dArrAdx, dArrAdy).rgb;
  let detArrB = textureSampleGrad(t_detail_array, s_sampler, arrUvB, layerB, dArrBdx, dArrBdy).rgb;

  let dist = length(in.worldPos - u.cameraPos.xyz);
  let detFade = 1.0 - smoothstep(35.0, 140.0, dist);

  var detColor = rawColor;
  if (u.extraFlags.z > 0.5 && shaderMode > 6.5) {
    let blendedDet = mix(detArrA, detArrB, weightB);
    let detMod = mix(vec3<f32>(1.0), blendedDet * 2.0, detFade);
    detColor = vec4<f32>(rawColor.rgb * detMod, rawColor.a);
  } else if (terrainEnc > 0.0) {
    let detMod = mix(vec3<f32>(1.0), detSampleLegacy * 2.0, detFade);
    detColor = vec4<f32>(rawColor.rgb * detMod, rawColor.a);
  }

  // AION character tint (<diffuse>_mask.dds: R skin, G hair, B dye)
  var tinted = detColor.rgb;
  tinted = mix(tinted, tinted * u.tintSkin.rgb * 2.0, tintMaskS.r * u.tintSkin.w);
  tinted = mix(tinted, tinted * u.tintHair.rgb * 2.0, tintMaskS.g * u.tintHair.w);
  tinted = mix(tinted, tinted * u.tintDye.rgb * 2.0, tintMaskS.b * u.tintDye.w);
  let texColor = vec4<f32>(tinted, detColor.a);

  let outAlpha = clamp(texColor.a * u.sunColor.w, 0.0, 1.0);
  if (u.ambientColor.w > 0.0 && outAlpha < u.ambientColor.w) {
    discard;
  }

  let fogMixWeight = clamp(1.0 - u.sunDir.w, 0.0, 1.0);
  let fogFactor = mix(1.0, clamp(exp(-dist * u.params.x), 0.0, 1.0), fogMixWeight);
  let fogLinear = pow(max(u.fogColor.rgb, vec3<f32>(0.0)), vec3<f32>(2.2));

  if (u.materialParams.w > 0.5) {
    let baseUnlitLinear = pow(max(texColor.rgb, vec3<f32>(0.0)), vec3<f32>(2.2)) * max(u.materialFlags.w, 1.0);
    let glowBoost = 1.0 + max(u.materialParams.z, 0.0) * 0.25;
    let unlitFogged = mix(fogLinear, baseUnlitLinear * glowBoost, fogFactor);
    if (u.materialParams.w > 1.5 && u.cascadeParams.w < 0.5) {
      let invGammaU = 1.0 / max(u.cameraPos.w, 2.2);
      return vec4<f32>(pow(clamp(unlitFogged, vec3<f32>(0.0), vec3<f32>(1.0)), vec3<f32>(invGammaU)), outAlpha);
    }
    return finishOutput(unlitFogged, outAlpha);
  }

  if (u.materialFlags.x > 0.5) {
    let nStr = max(u.materialParams.x, 0.65);
    var nMap = normSample.xyz * 2.0 - vec3<f32>(1.0);
    if (u.extraFlags.x > 0.5) {
      let nxy = normSample.rg * 2.0 - vec2<f32>(1.0);
      let nz = sqrt(max(0.0, 1.0 - dot(nxy, nxy)));
      nMap = vec3<f32>(nxy, nz);
    }
    if (hasVtxTangents) {
      let T = normalize(in.worldTangent.xyz);
      let B = cross(baseN, T) * in.worldTangent.w;
      N = normalize(baseN * max(0.25, nMap.z) + (T * nMap.x + B * nMap.y) * nStr);
    } else {
      let r2perp = cross(dPdy, baseN);
      let r1perp = cross(baseN, dPdx);
      let T = r2perp * dUVdx.x + r1perp * dUVdy.x;
      let B = r2perp * dUVdx.y + r1perp * dUVdy.y;
      let invmax = inverseSqrt(max(max(dot(T, T), dot(B, B)), 1e-6));
      N = normalize(baseN + (T * (nMap.x * invmax) + B * (nMap.y * invmax)) * nStr);
    }
  }

  let L = normalize(u.sunDir.xyz);
  let V = normalize(u.cameraPos.xyz - in.worldPos);
  var wN = N;
  if (shaderMode > 0.5 && shaderMode < 1.5) {
    // AION_Bg_Water: animated wave surface normals
    let w1 = sin(in.worldPos.x * 0.45 + timeSec * 1.45) * cos(in.worldPos.z * 0.38 - timeSec * 1.10);
    let w2 = cos(in.worldPos.x * 0.85 - timeSec * 1.95) * sin(in.worldPos.z * 0.72 + timeSec * 1.35);
    wN = normalize(vec3<f32>(w1 * 0.14 + w2 * 0.08, 1.0, w2 * 0.14 - w1 * 0.08));
  }
  let H = normalize(L + V);

  // Vertex color multiplier for CGF meshes (terrain splat stores layer ids in vcolor)
  let vtxColLinear = select(
    pow(clamp(in.vcolor.rgb, vec3<f32>(0.0), vec3<f32>(1.0)), vec3<f32>(2.2)),
    vec3<f32>(1.0),
    shaderMode > 6.5
  );
  let baseLinear = pow(max(texColor.rgb, vec3<f32>(0.0)), vec3<f32>(2.2)) * max(u.materialFlags.w, 1.0) * vtxColLinear;

  // 2-Cascade CSM shadow term
  var csmShadow = 1.0;
  if (u.cascadeParams.z > 0.5 && dist < u.cascadeParams.y) {
    let s0 = sampleShadowCascadePCF3x3(in.worldPos, baseN, 0);
    if (dist < u.cascadeParams.x - 4.0) {
      csmShadow = s0;
    } else if (dist < u.cascadeParams.x) {
      let s1 = sampleShadowCascadePCF3x3(in.worldPos, baseN, 1);
      csmShadow = mix(s0, s1, (dist - (u.cascadeParams.x - 4.0)) / 4.0);
    } else {
      csmShadow = sampleShadowCascadePCF3x3(in.worldPos, baseN, 1);
    }
  }

  let rawNdotL = dot(wN, L);
  let nLitFactor = smoothstep(-0.15, 0.25, rawNdotL) * 0.75 + 0.25;
  let sunVis = mix(0.26, 1.0, csmShadow) * nLitFactor;

  var wrapNdotL = max(0.18, rawNdotL * 0.78 + 0.22);
  var sssScatter = vec3<f32>(0.0);
  if (shaderMode > 4.5 && shaderMode < 5.5) {
    // Skin Half-Lambert + warm Subsurface Scattering wrap
    let halfL = clamp(rawNdotL * 0.5 + 0.5, 0.0, 1.0);
    wrapNdotL = max(0.24, halfL * halfL * 0.85 + 0.18);
    let wrapBand = smoothstep(-0.35, 0.2, rawNdotL) * (1.0 - smoothstep(0.05, 0.65, max(rawNdotL, 0.0)));
    sssScatter = vec3<f32>(0.98, 0.34, 0.20) * (wrapBand * 0.34 * mix(0.35, 1.0, csmShadow)) * baseLinear;
  }
  let diffuse = u.sunColor.rgb * wrapNdotL * sunVis;

  let hemiFactor = clamp(wN.y * 0.5 + 0.5, 0.0, 1.0);
  let groundBounce = u.ambientColor.rgb * 0.55;
  let skyAmbient = u.ambientColor.rgb * 1.15;
  let aoFactor = clamp(0.72 + 0.28 * wN.y, 0.45, 1.0);
  let ambient = mix(groundBounce, skyAmbient, hemiFactor) * aoFactor;

  let specLuma = dot(specSample.rgb, vec3<f32>(0.299, 0.587, 0.114));
  var specStrength = max(u.params.z, 0.22);
  if (u.materialFlags.y > 0.5) {
    specStrength = specStrength * (0.25 + specLuma * max(u.materialParams.y, 1.8));
  }
  let shininess = max(u.params.w, 24.0);
  var specTerm = pow(max(dot(wN, H), 0.0), shininess) * specStrength * sunVis;
  if (shaderMode > 5.5 && shaderMode < 6.5) {
    // Kajiya-Kay anisotropic hair highlight (strand direction along bitangent or derivative V)
    var hairB = cross(baseN, in.worldTangent.xyz) * in.worldTangent.w;
    if (!hasVtxTangents) {
      let r2p = cross(dPdy, baseN);
      let r1p = cross(baseN, dPdx);
      let dB = r2p * dUVdx.y + r1p * dUVdy.y;
      hairB = normalize(dB + cross(wN, vec3<f32>(0.0, 1.0, 0.0)) * 1e-4 + vec3<f32>(0.0, 1e-5, 0.0));
    }
    let hairT = normalize(hairB + wN * ((specLuma - 0.5) * 0.42));
    let dotTH = dot(hairT, H);
    let sinTH = sqrt(max(0.0, 1.0 - dotTH * dotTH));
    let anisoPrimary = pow(sinTH, 28.0) * 0.72;
    let anisoSecondary = pow(sinTH, 12.0) * 0.28;
    let hairTintLuma = max(0.35, dot(u.tintHair.rgb, vec3<f32>(0.299, 0.587, 0.114)));
    specTerm = (anisoPrimary + anisoSecondary * hairTintLuma) * specStrength * sunVis;
  }
  var specular = u.sunColor.rgb * specTerm;

  var emissive = vec3<f32>(0.0);
  if (u.materialFlags.z > 0.5) {
    var pulse = 1.0;
    if (shaderMode > 2.5 && shaderMode < 3.5) {
      pulse = 0.85 + 0.15 * sin(timeSec * 3.0);
    }
    emissive = pow(max(illumSample, vec3<f32>(0.0)), vec3<f32>(2.2)) * max(u.materialParams.z, 0.65) * pulse;
  }

  var pointDiffuse = vec3<f32>(0.0);
  var pointSpec = vec3<f32>(0.0);
  for (var li = 0; li < 4; li = li + 1) {
    if (li >= ptLightCount) { break; }
    let lPosRad = u.pointLightPos[li];
    let lColInt = u.pointLightColor[li];
    let toLight = lPosRad.xyz - in.worldPos;
    let lDist = length(toLight);
    let radius = max(lPosRad.w, 0.1);
    if (lDist < radius) {
      let falloff = clamp(1.0 - (lDist / radius), 0.0, 1.0);
      let atten = falloff * falloff * max(lColInt.w, 0.0);
      let pL = normalize(toLight + vec3<f32>(1e-5));
      let pH = normalize(pL + V);
      let pNdotL = max(dot(wN, pL), 0.12);
      pointDiffuse = pointDiffuse + lColInt.rgb * (pNdotL * atten);
      let pSpec = pow(max(dot(wN, pH), 0.0), shininess) * specStrength * atten;
      pointSpec = pointSpec + lColInt.rgb * pSpec;
    }
  }

  // Cubemap environment reflection (armor metal & water/glass Fresnel)
  let reflDir = reflect(-V, wN);
  let envSample = pow(max(textureSampleLevel(t_envcube, s_sampler, reflDir, 1.0).rgb, vec3<f32>(0.0)), vec3<f32>(2.2));
  let skyEnvFallback = mix(vec3<f32>(0.18, 0.24, 0.34), vec3<f32>(0.55, 0.72, 0.96), clamp(reflDir.y * 0.5 + 0.5, 0.0, 1.0));
  let envColor = select(skyEnvFallback, envSample, u.extraFlags.y > 0.5);
  let fresnel = 0.04 + 0.96 * pow(1.0 - max(dot(wN, V), 0.0), 4.0);

  var envReflect = vec3<f32>(0.0);
  if (u.extraFlags.y > 0.5 && u.materialFlags.y > 0.5) {
    envReflect = envColor * (specLuma * fresnel * 0.85);
  }

  var finalAlpha = outAlpha;
  var waterColor = vec3<f32>(0.0);
  if (shaderMode > 0.5 && shaderMode < 1.5) {
    // AION_Bg_Water: deep absorption + Fresnel sky reflection + sun glitter
    let deepWater = vec3<f32>(0.025, 0.14, 0.22);
    let shallowWater = vec3<f32>(0.07, 0.34, 0.40);
    let waterBody = mix(shallowWater, deepWater, clamp(max(dot(wN, V), 0.0), 0.0, 1.0));
    let waterSunGlint = u.sunColor.rgb * (pow(max(dot(wN, H), 0.0), 192.0) * 1.45 * csmShadow);
    waterColor = (waterBody * (ambient + diffuse) + mix(vec3<f32>(0.0), envColor * 0.85, fresnel) + waterSunGlint);
    finalAlpha = clamp(0.46 + 0.48 * fresnel, 0.46, 0.96);
  } else if (shaderMode > 3.5 && shaderMode < 4.5) {
    envReflect = envReflect + (envColor * 0.4 + u.sunColor.rgb * 0.28) * fresnel;
  }

  var litLinear = select(
    (ambient + diffuse + pointDiffuse) * baseLinear + sssScatter + (specular + pointSpec) * 0.38 + emissive + envReflect,
    waterColor,
    shaderMode > 0.5 && shaderMode < 1.5
  );
  litLinear = mix(fogLinear, litLinear, fogFactor);
  return finishOutput(litLinear, finalAlpha);
}
`;

const WGSL_POST_SHADER = /* wgsl */ `
struct PostParams {
  texelSize: vec2<f32>,
  threshold: f32,
  intensity: f32,
  gamma: f32,
  pad0: f32,
  pad1: f32,
  pad2: f32
};

@group(0) @binding(0) var<uniform> p: PostParams;
@group(0) @binding(1) var s_lin: sampler;
@group(0) @binding(2) var t_src: texture_2d<f32>;
@group(0) @binding(3) var t_bloom: texture_2d<f32>;

struct FsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>
};

@vertex
fn vs_quad(@builtin(vertex_index) vid: u32) -> FsOut {
  var posArr = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>(3.0, -1.0),
    vec2<f32>(-1.0, 3.0)
  );
  let xy = posArr[vid];
  var out: FsOut;
  out.pos = vec4<f32>(xy, 0.0, 1.0);
  out.uv = vec2<f32>(xy.x * 0.5 + 0.5, 0.5 - xy.y * 0.5);
  return out;
}

@fragment
fn fs_prefilter(in: FsOut) -> @location(0) vec4<f32> {
  let o = p.texelSize;
  let c0 = textureSample(t_src, s_lin, in.uv + vec2<f32>(-o.x, -o.y)).rgb;
  let c1 = textureSample(t_src, s_lin, in.uv + vec2<f32>( o.x, -o.y)).rgb;
  let c2 = textureSample(t_src, s_lin, in.uv + vec2<f32>(-o.x,  o.y)).rgb;
  let c3 = textureSample(t_src, s_lin, in.uv + vec2<f32>( o.x,  o.y)).rgb;
  let avg = (c0 + c1 + c2 + c3) * 0.25;
  let luma = dot(avg, vec3<f32>(0.2126, 0.7152, 0.0722));
  let contrib = max(0.0, luma - p.threshold) / max(luma, 1e-4);
  return vec4<f32>(avg * contrib, 1.0);
}

@fragment
fn fs_kawase_down(in: FsOut) -> @location(0) vec4<f32> {
  let hp = p.texelSize * 0.5;
  var sum = textureSample(t_src, s_lin, in.uv).rgb * 4.0;
  sum = sum + textureSample(t_src, s_lin, in.uv - hp).rgb;
  sum = sum + textureSample(t_src, s_lin, in.uv + hp).rgb;
  sum = sum + textureSample(t_src, s_lin, in.uv + vec2<f32>(hp.x, -hp.y)).rgb;
  sum = sum + textureSample(t_src, s_lin, in.uv - vec2<f32>(hp.x, -hp.y)).rgb;
  return vec4<f32>(sum / 8.0, 1.0);
}

@fragment
fn fs_kawase_up(in: FsOut) -> @location(0) vec4<f32> {
  let hp = p.texelSize * 0.5;
  var sum = textureSample(t_src, s_lin, in.uv + vec2<f32>(-hp.x * 2.0, 0.0)).rgb;
  sum = sum + textureSample(t_src, s_lin, in.uv + vec2<f32>(-hp.x, hp.y)).rgb * 2.0;
  sum = sum + textureSample(t_src, s_lin, in.uv + vec2<f32>(0.0, hp.y * 2.0)).rgb;
  sum = sum + textureSample(t_src, s_lin, in.uv + vec2<f32>(hp.x, hp.y)).rgb * 2.0;
  sum = sum + textureSample(t_src, s_lin, in.uv + vec2<f32>(hp.x * 2.0, 0.0)).rgb;
  sum = sum + textureSample(t_src, s_lin, in.uv + vec2<f32>(hp.x, -hp.y)).rgb * 2.0;
  sum = sum + textureSample(t_src, s_lin, in.uv + vec2<f32>(0.0, -hp.y * 2.0)).rgb;
  sum = sum + textureSample(t_src, s_lin, in.uv + vec2<f32>(-hp.x, -hp.y)).rgb * 2.0;
  return vec4<f32>(sum / 12.0, 1.0);
}

@fragment
fn fs_hdr_composite(in: FsOut) -> @location(0) vec4<f32> {
  let sceneCol = textureSample(t_src, s_lin, in.uv).rgb;
  let bloomCol = textureSample(t_bloom, s_lin, in.uv).rgb * p.intensity;
  let hdr = max(sceneCol + bloomCol, vec3<f32>(0.0)) * 1.15;
  let a = 2.51;
  let b = 0.03;
  let c = 2.43;
  let d = 0.59;
  let e = 0.14;
  let mapped = clamp((hdr * (a * hdr + b)) / (hdr * (c * hdr + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
  let invGamma = 1.0 / max(p.gamma, 2.2);
  return vec4<f32>(pow(mapped, vec3<f32>(invGamma)), 1.0);
}
`;

const UNIFORM_STRIDE = 768;
const BONE_PALETTE_STRIDE = 6144;
const INITIAL_SKIN_SLOTS = 64;
const INITIAL_DRAW_CAPACITY = 2048;
const INITIAL_INSTANCE_MATRICES = 16384;
const SHADOW_RES = 2048;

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
    this.uniformStaging = new Float32Array(160);
    this.instanceBuffer = null;
    this.instanceCapacityMatrices = INITIAL_INSTANCE_MATRICES;
    this.instanceOffsetFloats = 0;
    this._growInstancesNextFrame = false;
    this._transientBuffers = [];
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

    this.device = await adapter.requestDevice(
      requiredFeatures.length > 0 ? { requiredFeatures } : undefined
    );
    this.context = this.canvas.getContext('webgpu');
    if (!this.context) {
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
    this._createPipelines();

    this.defaultSampler = this.device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      mipmapFilter: 'linear',
      addressModeU: 'repeat',
      addressModeV: 'repeat',
      maxAnisotropy: 16
    });
    this.clampSampler = this.device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      mipmapFilter: 'linear',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
      maxAnisotropy: 16
    });
    this.linearPostSampler = this.device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge'
    });

    this._allocateUniformRingBuffer(this.maxDrawsCapacity);
    this._allocateBonePaletteBuffer(this.bonePaletteCapacity);
    this._allocateInstanceBuffer(this.instanceCapacityMatrices);
  }

  _allocateUniformRingBuffer(capacity) {
    if (this.uniformBuffer) {
      try { this.uniformBuffer.destroy(); } catch {}
    }
    this.maxDrawsCapacity = capacity;
    const uSize = UNIFORM_STRIDE * this.maxDrawsCapacity;
    this.uniformBuffer = this.device.createBuffer({
      size: uSize,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    this.resourceStats.uniformBufferBytes = uSize + (this.instanceCapacityMatrices * 64) + ((this.bonePaletteCapacity || 0) * BONE_PALETTE_STRIDE);
    this._rebuildUniformBindGroup();
  }

  _rebuildUniformBindGroup() {
    if (!this.uniformBgl || !this.uniformBuffer || !this.bonePaletteBuffer) return;
    this.uniformBindGroup = this.device.createBindGroup({
      layout: this.uniformBgl,
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer, offset: 0, size: UNIFORM_STRIDE } },
        { binding: 1, resource: { buffer: this.bonePaletteBuffer, offset: 0, size: BONE_PALETTE_STRIDE } }
      ]
    });
  }

  _allocateBonePaletteBuffer(slotCapacity) {
    const cap = Math.max(INITIAL_SKIN_SLOTS, slotCapacity | 0);
    this.bonePaletteCapacity = cap;
    if (this.bonePaletteBuffer) {
      try { this.bonePaletteBuffer.destroy(); } catch {}
    }
    const byteSize = cap * BONE_PALETTE_STRIDE;
    this.bonePaletteBuffer = this.device.createBuffer({
      size: byteSize,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    const stagingFloats = (cap * BONE_PALETTE_STRIDE) / 4;
    if (!this.bonePaletteStaging || this.bonePaletteStaging.length < stagingFloats) {
      this.bonePaletteStaging = new Float32Array(stagingFloats);
    }
    for (let b = 0; b < 128; b++) {
      const off = b * 12;
      this.bonePaletteStaging[off + 0] = 1; this.bonePaletteStaging[off + 1] = 0; this.bonePaletteStaging[off + 2] = 0; this.bonePaletteStaging[off + 3] = 0;
      this.bonePaletteStaging[off + 4] = 0; this.bonePaletteStaging[off + 5] = 1; this.bonePaletteStaging[off + 6] = 0; this.bonePaletteStaging[off + 7] = 0;
      this.bonePaletteStaging[off + 8] = 0; this.bonePaletteStaging[off + 9] = 0; this.bonePaletteStaging[off + 10] = 1; this.bonePaletteStaging[off + 11] = 0;
    }
    this.device.queue.writeBuffer(this.bonePaletteBuffer, 0, this.bonePaletteStaging.buffer, 0, BONE_PALETTE_STRIDE);
    const uBytes = this.uniformBuffer ? this.uniformBuffer.size : 0;
    this.resourceStats.uniformBufferBytes = uBytes + (this.instanceCapacityMatrices * 64) + byteSize;
    this._rebuildUniformBindGroup();
  }

  _allocateInstanceBuffer(matrixCount) {
    if (this.instanceBuffer) {
      try { this.instanceBuffer.destroy(); } catch {}
    }
    this.instanceCapacityMatrices = matrixCount;
    this.instanceBuffer = this.device.createBuffer({
      size: matrixCount * 64,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
    });
    this.resourceStats.uniformBufferBytes = (UNIFORM_STRIDE * this.maxDrawsCapacity) + (matrixCount * 64);
  }

  _destroyTargetTextures() {
    for (const key of ['depthTexture', 'hdrMsaaTex', 'depthMsaaTex', 'hdrResolveTex']) {
      if (this[key]) {
        try { this[key].destroy(); } catch {}
        this[key] = null;
      }
    }
    for (const bt of this.bloomTargets) {
      if (bt?.tex) {
        try { bt.tex.destroy(); } catch {}
      }
    }
    this.bloomTargets = [];
  }

  _createRenderTargets() {
    try {
      this._destroyTargetTextures();
      const w = Math.max(1, this.canvas.width || 1);
      const h = Math.max(1, this.canvas.height || 1);

      this.depthTexture = this.device.createTexture({
        size: [w, h],
        format: 'depth24plus',
        usage: GPUTextureUsage.RENDER_ATTACHMENT
      });
      this.depthView = this.depthTexture.createView();

      this.hdrMsaaTex = this.device.createTexture({
        size: [w, h],
        sampleCount: 4,
        format: 'rgba16float',
        usage: GPUTextureUsage.RENDER_ATTACHMENT
      });
      this.hdrMsaaView = this.hdrMsaaTex.createView();

      this.depthMsaaTex = this.device.createTexture({
        size: [w, h],
        sampleCount: 4,
        format: 'depth24plus',
        usage: GPUTextureUsage.RENDER_ATTACHMENT
      });
      this.depthMsaaView = this.depthMsaaTex.createView();

      this.hdrResolveTex = this.device.createTexture({
        size: [w, h],
        sampleCount: 1,
        format: 'rgba16float',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
      });
      this.hdrResolveView = this.hdrResolveTex.createView();

      // Dual-Kawase mip chain (1/2, 1/4, 1/8 resolution)
      for (const div of [2, 4, 8]) {
        const bw = Math.max(1, Math.floor(w / div));
        const bh = Math.max(1, Math.floor(h / div));
        const tex = this.device.createTexture({
          size: [bw, bh],
          format: 'rgba16float',
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
        });
        this.bloomTargets.push({ w: bw, h: bh, tex, view: tex.createView() });
      }
      // Scratch up-pass target matching 1/4 and 1/2
      for (const div of [4, 2]) {
        const bw = Math.max(1, Math.floor(w / div));
        const bh = Math.max(1, Math.floor(h / div));
        const tex = this.device.createTexture({
          size: [bw, bh],
          format: 'rgba16float',
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
        });
        this.bloomTargets.push({ w: bw, h: bh, tex, view: tex.createView() });
      }
    } catch (e) {
      console.warn('[WebGPUBackend] Render target notice:', e.message);
    }
  }

  _createShadowResources() {
    if (this.shadowDepthTex) {
      try { this.shadowDepthTex.destroy(); } catch {}
    }
    this.shadowDepthTex = this.device.createTexture({
      size: [SHADOW_RES, SHADOW_RES, 2],
      format: 'depth32float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
    });
    this.shadowLayerViews = [
      this.shadowDepthTex.createView({ dimension: '2d', baseArrayLayer: 0, arrayLayerCount: 1 }),
      this.shadowDepthTex.createView({ dimension: '2d', baseArrayLayer: 1, arrayLayerCount: 1 })
    ];
    this.shadowArrayView = this.shadowDepthTex.createView({ dimension: '2d-array', arrayLayerCount: 2 });
    this.shadowCmpSampler = this.device.createSampler({
      compare: 'less-equal',
      magFilter: 'linear',
      minFilter: 'linear'
    });
  }

  _createPipelines() {
    const shaderModule = this.device.createShaderModule({ code: WGSL_SHADER });
    const postModule = this.device.createShaderModule({ code: WGSL_POST_SHADER });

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
        depthStencil: { depthWriteEnabled: true, depthCompare: 'less-equal', format: 'depth32float', depthBias: 2, depthBiasSlopeScale: 1.8 }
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

    // Post-processing Dual-Kawase + ACES pipelines
    this.postBgl = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } }
      ]
    });
    const postLayout = this.device.createPipelineLayout({ bindGroupLayouts: [this.postBgl] });
    const makePost = (entryPoint, targetFormat) =>
      this.device.createRenderPipeline({
        layout: postLayout,
        vertex: { module: postModule, entryPoint: 'vs_quad' },
        fragment: { module: postModule, entryPoint, targets: [{ format: targetFormat }] },
        primitive: { topology: 'triangle-list' }
      });

    this.postPipelines = {
      prefilter: makePost('fs_prefilter', 'rgba16float'),
      down: makePost('fs_kawase_down', 'rgba16float'),
      up: makePost('fs_kawase_up', 'rgba16float'),
      composite: makePost('fs_hdr_composite', this.format)
    };
    this.postUniformBuffer = this.device.createBuffer({
      size: 256 * 6,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    compiledCount += 4;
    this.shaderVariantManager.basePipelinesCompiled = compiledCount;
  }

  _createDummyTexture() {
    const mk1x1 = (rgba) => {
      const tex = this.device.createTexture({
        size: [1, 1, 1],
        format: 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
      });
      this.device.queue.writeTexture(
        { texture: tex },
        new Uint8Array(rgba),
        { bytesPerRow: 4, rowsPerImage: 1 },
        [1, 1, 1]
      );
      return tex;
    };
    this.dummyTexture = mk1x1([255, 255, 255, 255]);
    this.dummyTextureView = this.dummyTexture.createView();
    this.dummyNormalTexture = mk1x1([128, 128, 255, 255]);
    this.dummyNormalView = this.dummyNormalTexture.createView();
    this.dummyBlackTexture = mk1x1([0, 0, 0, 255]);
    this.dummyBlackView = this.dummyBlackTexture.createView();

    this.dummyCubeTexture = this.device.createTexture({
      size: [1, 1, 6],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
    });
    for (let f = 0; f < 6; f++) {
      this.device.queue.writeTexture(
        { texture: this.dummyCubeTexture, origin: [0, 0, f] },
        new Uint8Array([140, 170, 210, 255]),
        { bytesPerRow: 4, rowsPerImage: 1 },
        [1, 1, 1]
      );
    }
    this.dummyCubeView = this.dummyCubeTexture.createView({ dimension: 'cube' });

    this.dummyArrayTexture = this.device.createTexture({
      size: [1, 1, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
    });
    this.device.queue.writeTexture(
      { texture: this.dummyArrayTexture },
      new Uint8Array([128, 128, 128, 255]),
      { bytesPerRow: 4, rowsPerImage: 1 },
      [1, 1, 1]
    );
    this.dummyArrayView = this.dummyArrayTexture.createView({ dimension: '2d-array', arrayLayerCount: 1 });
  }

  createBuffer(type, data, _usage) {
    let gpuUsage = GPUBufferUsage.COPY_DST;
    if (type === 'vertex') gpuUsage |= GPUBufferUsage.VERTEX;
    if (type === 'index') gpuUsage |= GPUBufferUsage.INDEX;

    const allocSize = Math.max(16, (data.byteLength + 3) & ~3);
    const buffer = this.device.createBuffer({
      size: allocSize,
      usage: gpuUsage,
      mappedAtCreation: true
    });

    if (data instanceof Uint8Array) {
      new Uint8Array(buffer.getMappedRange()).set(data);
    } else if (data instanceof Float32Array) {
      new Float32Array(buffer.getMappedRange()).set(data);
    } else if (data instanceof Uint16Array) {
      new Uint16Array(buffer.getMappedRange()).set(data);
    } else if (data instanceof Uint32Array) {
      new Uint32Array(buffer.getMappedRange()).set(data);
    }
    buffer.unmap();
    this._trackBufferAlloc(buffer, allocSize);
    return buffer;
  }

  updateBuffer(buffer, data, offsetBytes = 0) {
    if (this.disposed || !this.device || !buffer || !data) return;
    this.device.queue.writeBuffer(buffer, offsetBytes, data);
  }

  deleteBuffer(bufOrMesh) {
    if (!bufOrMesh) return;
    const destroyOne = (b) => {
      if (b && typeof b.destroy === 'function') {
        this._trackBufferFree(b);
        try { b.destroy(); } catch {}
      }
    };
    if (typeof bufOrMesh.destroy === 'function') {
      destroyOne(bufOrMesh);
    } else {
      destroyOne(bufOrMesh.gpuVertexBuffer);
      destroyOne(bufOrMesh.gpuIndexBuffer);
    }
  }

  createTexture(image) {
    const texture = this.device.createTexture({
      size: [image.width, image.height, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
    });
    this.device.queue.copyExternalImageToTexture(
      { source: image },
      { texture },
      [image.width, image.height]
    );
    this._trackTextureAlloc(texture, image.width * image.height * 4);
    return texture;
  }

  deleteTexture(texture) {
    if (texture) {
      this._trackTextureFree(texture);
      try { texture.destroy(); } catch {}
    }
  }

  resize(width, height) {
    if (!this.disposed && this.device && width > 0 && height > 0) {
      if (!this.depthTexture || this.depthTexture.width !== width || this.depthTexture.height !== height) {
        this._createRenderTargets();
      }
    }
  }

  _ensureFrameCommandState() {
    for (const tb of this._transientBuffers) {
      try { tb.destroy(); } catch {}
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
    this._shadowCascadeMat[1] = null;
    this.commandEncoder = this.device.createCommandEncoder();
  }

  beginShadowPass(cascadeIdx, lightViewProjMatrix, splitDist = 28.0) {
    if (this.disposed || !this.device || !this.shadowLayerViews[cascadeIdx]) return false;
    if (!this.commandEncoder) {
      this._ensureFrameCommandState();
    }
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
      try { this.currentPass.end(); } catch {}
    }
    this.currentPass = null;
    this._inShadowPass = false;
    this._activePipeline = null;
  }

  beginFrame(clearColor = [0.05, 0.07, 0.12, 1.0], _depth = 1.0, frameOptions = null) {
    if (this.disposed || !this.device || !this.context) return;

    if (!this.commandEncoder) {
      this._ensureFrameCommandState();
    }
    this._activePipeline = null;
    this._lastMaterialBindGroup = null;
    this._inShadowPass = false;

    const canvasW = Math.max(1, this.canvas.width);
    const canvasH = Math.max(1, this.canvas.height);
    if (!this.depthTexture || this.depthTexture.width !== canvasW || this.depthTexture.height !== canvasH) {
      this._createRenderTargets();
    }
    if (!this.depthView) return;

    const wantHdr = frameOptions?.postProcess !== false && Boolean(this.hdrMsaaView && this.hdrResolveView);
    this._hdrActiveThisFrame = wantHdr;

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
            depthStoreOp: 'discard'
          }
        });
      } else {
        const currentTexture = this.context.getCurrentTexture();
        if (!currentTexture) return;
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
          }
        });
      }

      if (this.shadowBindGroup) {
        this.currentPass.setBindGroup(2, this.shadowBindGroup);
      }
    } catch (e) {
      console.warn('[WebGPUBackend] beginFrame notice:', e.message);
      this.currentPass = null;
    }
  }

  _writeShadowUniforms(modelMatrix, viewProjMatrix) {
    const slot = this.drawSlotIndex;
    if (slot < this.maxDrawsCapacity) {
      this.drawSlotIndex++;
    } else {
      this._growUniformsNextFrame = true;
    }
    const clampedSlot = Math.min(slot, this.maxDrawsCapacity - 1);
    const byteOffset = clampedSlot * UNIFORM_STRIDE;
    const uData = this.uniformStaging;
    uData.set(viewProjMatrix, 0);
    if (modelMatrix) uData.set(modelMatrix, 16);
    this.device.queue.writeBuffer(this.uniformBuffer, byteOffset, uData);
    return byteOffset;
  }

  _writeCommonUniforms(modelMatrix, viewProjMatrix, lighting, texture, mesh) {
    const slot = this.drawSlotIndex;
    if (slot < this.maxDrawsCapacity) {
      this.drawSlotIndex++;
    } else {
      this._growUniformsNextFrame = true;
    }
    const clampedSlot = Math.min(slot, this.maxDrawsCapacity - 1);
    const byteOffset = clampedSlot * UNIFORM_STRIDE;

    const uData = this.uniformStaging;
    uData.set(viewProjMatrix, 0);
    if (modelMatrix) uData.set(modelMatrix, 16);

    uData[32] = lighting.sunDir[0];
    uData[33] = lighting.sunDir[1];
    uData[34] = lighting.sunDir[2];
    uData[35] = Number(lighting.ignoreFog || 0.0);

    uData[36] = lighting.sunColor[0];
    uData[37] = lighting.sunColor[1];
    uData[38] = lighting.sunColor[2];
    uData[39] = Number.isFinite(lighting.opacity) ? lighting.opacity : 1.0;

    uData[40] = lighting.ambientColor[0];
    uData[41] = lighting.ambientColor[1];
    uData[42] = lighting.ambientColor[2];
    uData[43] = Number(lighting.alphaTest || 0.0);

    uData[44] = lighting.fogColor[0];
    uData[45] = lighting.fogColor[1];
    uData[46] = lighting.fogColor[2];

    const isMatBundle = Boolean(
      texture &&
      typeof texture === 'object' &&
      ('diffuse' in texture || 'normal' in texture || 'specular' in texture || 'emissive' in texture || 'detail' in texture || 'detailArray' in texture)
    );
    const detailTex = isMatBundle ? (texture.detail || null) : null;
    const detailArrayTex = isMatBundle ? (texture.detailArray || null) : null;
    const detailParams = detailTex ? (texture.detailParams || [0.15, 0.15, 0]) : null;
    uData[47] = detailParams ? (Math.round(detailParams[2] || 0) * 100 + Math.min(99, Math.max(1e-4, detailParams[0]))) : 0.0;

    const diffuseTex = isMatBundle ? (texture.diffuse || null) : texture;
    const normalTex = isMatBundle ? (texture.normal || null) : null;
    const specularTex = isMatBundle ? (texture.specular || null) : null;
    const emissiveTex = detailTex || (isMatBundle ? (texture.emissive || null) : null);
    const envCubeTex = (isMatBundle ? texture.envCube : null) || lighting.envCubemap || null;

    uData[48] = lighting.fogDensity;
    uData[49] = diffuseTex ? 1.0 : 0.0;
    uData[50] = lighting.specularStrength ?? 0.28;
    uData[51] = lighting.shininess ?? 36.0;

    const camPos = lighting.cameraPos || [0.0, 25.0, 45.0];
    uData[52] = camPos[0];
    uData[53] = camPos[1];
    uData[54] = camPos[2];
    this._lastGamma = lighting.gamma ?? 2.2;
    uData[55] = this._lastGamma;

    uData[56] = (isMatBundle && Number.isFinite(texture.normalStrength)) ? texture.normalStrength : 0.85;
    uData[57] = (isMatBundle && Number.isFinite(texture.specularGain)) ? texture.specularGain : 1.8;
    uData[58] = detailParams
      ? (detailParams[1] || detailParams[0])
      : ((isMatBundle && Number.isFinite(texture.emissiveStrength)) ? texture.emissiveStrength : (lighting.emissiveStrength ?? 0.85));
    uData[59] = Number(lighting.unlitMode || 0.0);

    uData[60] = normalTex ? 1.0 : 0.0;
    uData[61] = specularTex ? 1.0 : 0.0;
    uData[62] = (emissiveTex && !detailTex) ? 1.0 : 0.0;
    uData[63] = Number.isFinite(lighting.diffuseGain) ? lighting.diffuseGain : 1.0;

    const tintMaskTex = isMatBundle ? (texture.tintMask || null) : null;
    const hasSkinTint = Boolean(tintMaskTex && Array.isArray(texture?.tintSkin));
    const hasHairTint = Boolean(tintMaskTex && Array.isArray(texture?.tintHair));

    const variant = this.shaderVariantManager.getOrCreateVariant({
      shaderName: lighting.shaderName || texture?.shaderName || 'Illum',
      hasNormalMap: Boolean(normalTex),
      hasSpecularMap: Boolean(specularTex),
      hasEmissiveMap: Boolean(emissiveTex && !detailTex),
      unlitMode: Number(lighting.unlitMode || 0.0),
      alphaTest: Number(lighting.alphaTest || 0.0),
      transparent: lighting.depthWrite === false || Boolean(lighting.additive),
      hasSkinTint,
      hasHairTint,
      isTerrainArray: Boolean(detailArrayTex)
    });
    const ptLights = Array.isArray(lighting.pointLights) ? lighting.pointLights : [];
    const ptCount = Math.min(4, ptLights.length);
    uData[64] = Number(lighting.timeSec || 0.0);
    uData[65] = variant.shaderMode;
    uData[66] = ptCount;
    uData[67] = mesh?.vertexStride === 48 ? 1.0 : 0.0;

    for (let li = 0; li < 4; li++) {
      const pBase = 68 + li * 4;
      const cBase = 84 + li * 4;
      const pl = ptLights[li];
      if (pl && li < ptCount) {
        const pos = pl.pos || [0, 0, 0];
        const col = pl.color || [1, 0.85, 0.65];
        uData[pBase] = Number(pos[0] || 0);
        uData[pBase + 1] = Number(pos[1] || 0);
        uData[pBase + 2] = Number(pos[2] || 0);
        uData[pBase + 3] = Math.max(0.1, Number(pl.radius || 8.0));
        uData[cBase] = Number(col[0] ?? 1.0);
        uData[cBase + 1] = Number(col[1] ?? 0.85);
        uData[cBase + 2] = Number(col[2] ?? 0.65);
        uData[cBase + 3] = Math.max(0, Number(pl.intensity ?? 1.0));
      } else {
        uData[pBase] = uData[pBase + 1] = uData[pBase + 2] = uData[pBase + 3] = 0;
        uData[cBase] = uData[cBase + 1] = uData[cBase + 2] = uData[cBase + 3] = 0;
      }
    }

    const writeTint = (base, rgb) => {
      const on = Boolean(tintMaskTex && Array.isArray(rgb));
      uData[base] = on ? rgb[0] : 0.5;
      uData[base + 1] = on ? rgb[1] : 0.5;
      uData[base + 2] = on ? rgb[2] : 0.5;
      uData[base + 3] = on ? 1.0 : 0.0;
    };
    writeTint(100, isMatBundle ? texture.tintSkin : null);
    writeTint(104, isMatBundle ? texture.tintHair : null);
    writeTint(108, isMatBundle ? texture.tintDye : null);

    // CSM shadow matrices (floats 112..143)
    if (this._shadowCascadeMat[0]) uData.set(this._shadowCascadeMat[0], 112);
    if (this._shadowCascadeMat[1]) uData.set(this._shadowCascadeMat[1], 128);
    uData[144] = this._shadowSplits[0];
    uData[145] = this._shadowSplits[1];
    uData[146] = (this._shadowsRenderedThisFrame && lighting.shadows !== false) ? 1.0 : 0.0;
    uData[147] = this._hdrActiveThisFrame ? 1.0 : 0.0;

    uData[148] = (normalTex && normalTex._isBc5) ? 1.0 : 0.0;
    uData[149] = (envCubeTex && envCubeTex._isCubemap) ? 1.0 : 0.0;
    uData[150] = (detailArrayTex && detailArrayTex._isArray) ? 1.0 : 0.0;
    uData[151] = detailArrayTex ? 1.0 : 0.0;

    const dScales = (isMatBundle && Array.isArray(texture.detailArrayScales)) ? texture.detailArrayScales : [0.15, 0.15];
    uData[152] = Number(dScales[0]) || 0.15;
    uData[153] = Number(dScales[1]) || 0.15;
    uData[154] = Number(detailArrayTex?._layerCount || 1);
    uData[155] = 0.0;

    this.device.queue.writeBuffer(this.uniformBuffer, byteOffset, uData);
    return { byteOffset, diffuseTex, normalTex, specularTex, emissiveTex, tintMaskTex, envCubeTex, detailArrayTex };
  }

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

    const useClamp = Boolean(diffuseTex && diffuseTex._clampUv && this.clampSampler);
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
  }

  _writeBonePaletteSlot(lighting) {
    const pal = lighting?.bonePalette;
    if (!pal || pal.length < 12 || !this.bonePaletteBuffer) return 0;
    const slot = this.boneSlotIndex;
    if (slot >= this.bonePaletteCapacity) {
      this._growBoneBufferNextFrame = true;
      return 0;
    }
    this.boneSlotIndex = slot + 1;
    const numBones = Math.min(128, Math.floor(pal.length / 12));
    const floatsToCopy = numBones * 12;
    const stagingStart = (slot * BONE_PALETTE_STRIDE) / 4;
    if (numBones < 128) {
      this.bonePaletteStaging.set(this.bonePaletteStaging.subarray(0, 1536), stagingStart);
    }
    this.bonePaletteStaging.set(pal.length === floatsToCopy ? pal : pal.subarray(0, floatsToCopy), stagingStart);
    const byteOffset = slot * BONE_PALETTE_STRIDE;
    const slice = this.bonePaletteStaging.subarray(stagingStart, stagingStart + 1536);
    this.device.queue.writeBuffer(this.bonePaletteBuffer, byteOffset, slice);
    return byteOffset;
  }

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
      this.device.queue.writeBuffer(this.instanceBuffer, instByteOffset, srcSlice);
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
    }
  }

  _runBloomAndComposite() {
    if (!this.postPipelines || this.bloomTargets.length < 5 || !this.hdrResolveView) return;
    const bt0 = this.bloomTargets[0]; // 1/2 down
    const bt1 = this.bloomTargets[1]; // 1/4 down
    const bt2 = this.bloomTargets[2]; // 1/8 down
    const btUp4 = this.bloomTargets[3]; // 1/4 up
    const btUp2 = this.bloomTargets[4]; // 1/2 up

    const runPostPass = (slotIdx, pipeline, srcView, bloomView, targetView, texW, texH, threshold = 1.15, intensity = 0.42) => {
      const pData = new Float32Array([1 / Math.max(1, texW), 1 / Math.max(1, texH), threshold, intensity, this._lastGamma, 0, 0, 0]);
      const uOff = slotIdx * 256;
      this.device.queue.writeBuffer(this.postUniformBuffer, uOff, pData);
      const bg = this.device.createBindGroup({
        layout: this.postBgl,
        entries: [
          { binding: 0, resource: { buffer: this.postUniformBuffer, offset: uOff, size: 32 } },
          { binding: 1, resource: this.linearPostSampler },
          { binding: 2, resource: srcView },
          { binding: 3, resource: bloomView || this.dummyBlackView }
        ]
      });
      const pass = this.commandEncoder.beginRenderPass({
        colorAttachments: [{ view: targetView, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }]
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bg);
      pass.draw(3, 1, 0, 0);
      pass.end();
    };

    const sw = Math.max(1, this.canvas.width);
    const sh = Math.max(1, this.canvas.height);
    runPostPass(0, this.postPipelines.prefilter, this.hdrResolveView, null, bt0.view, sw, sh, 1.15, 0.42);
    runPostPass(1, this.postPipelines.down, bt0.view, null, bt1.view, bt0.w, bt0.h);
    runPostPass(2, this.postPipelines.down, bt1.view, null, bt2.view, bt1.w, bt1.h);
    runPostPass(3, this.postPipelines.up, bt2.view, null, btUp4.view, bt2.w, bt2.h);
    runPostPass(4, this.postPipelines.up, btUp4.view, null, btUp2.view, btUp4.w, btUp4.h);

    const swapView = this.context.getCurrentTexture().createView();
    runPostPass(5, this.postPipelines.composite, this.hdrResolveView, btUp2.view, swapView, sw, sh, 1.15, 0.42);
  }

  endFrame() {
    if (this.disposed || !this.currentPass || !this.commandEncoder) return;
    try {
      this.currentPass.end();
      this.currentPass = null;
      if (this._hdrActiveThisFrame) {
        this._runBloomAndComposite();
      }
      this.device.queue.submit([this.commandEncoder.finish()]);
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
    for (const tb of this._transientBuffers) {
      try { tb.destroy(); } catch {}
    }
    this._transientBuffers.length = 0;
    this._destroyTargetTextures();
    if (this.shadowDepthTex) { try { this.shadowDepthTex.destroy(); } catch {} this.shadowDepthTex = null; }
    if (this.postUniformBuffer) { try { this.postUniformBuffer.destroy(); } catch {} this.postUniformBuffer = null; }
    if (this.uniformBuffer) { try { this.uniformBuffer.destroy(); } catch {} this.uniformBuffer = null; }
    if (this.bonePaletteBuffer) { try { this.bonePaletteBuffer.destroy(); } catch {} this.bonePaletteBuffer = null; }
    if (this.instanceBuffer) { try { this.instanceBuffer.destroy(); } catch {} this.instanceBuffer = null; }
    if (this.dummyTexture) { try { this.dummyTexture.destroy(); } catch {} this.dummyTexture = null; }
    if (this.dummyNormalTexture) { try { this.dummyNormalTexture.destroy(); } catch {} this.dummyNormalTexture = null; }
    if (this.dummyBlackTexture) { try { this.dummyBlackTexture.destroy(); } catch {} this.dummyBlackTexture = null; }
    if (this.dummyCubeTexture) { try { this.dummyCubeTexture.destroy(); } catch {} this.dummyCubeTexture = null; }
    if (this.dummyArrayTexture) { try { this.dummyArrayTexture.destroy(); } catch {} this.dummyArrayTexture = null; }
    if (this.device) { try { this.device.destroy(); } catch {} this.device = null; }
  }
}
