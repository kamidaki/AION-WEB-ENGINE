// frontend/js/ral/shaders/WebGPUShaders.js
// Dedicated WGSL shader source library and buffer layout constants for WebGPUBackend.

export const UNIFORM_STRIDE = 768;
export const BONE_PALETTE_STRIDE = 6144;
export const INITIAL_SKIN_SLOTS = 64;
export const INITIAL_DRAW_CAPACITY = 2048;
export const INITIAL_INSTANCE_MATRICES = 16384;
export const SHADOW_RES = 2048;

export const WGSL_SHADER = /* wgsl */ `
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
  terrainArrayScales: vec4<f32>, // x: scaleA, y: scaleB, z: layerCount, w: unused
  colorGradeA: vec4<f32>,        // x: brightness, y: contrast, z: saturation, w: colorProfile
  colorGradeB: vec4<f32>         // x: colorTemp, y: sharpness, z: unused, w: unused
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

fn safeNormalize(v: vec3<f32>, fallback: vec3<f32>) -> vec3<f32> {
  let lenSq = dot(v, v);
  if (lenSq > 1e-10) {
    return v * inverseSqrt(lenSq);
  }
  return fallback;
}

fn sanitizeHdr(c: vec3<f32>) -> vec3<f32> {
  // Replace NaN/Inf with 0 and clamp finite HDR highlights to fp16 max so specular peaks never speck black
  let isFin = (c == c) & (abs(c) < vec3<f32>(3.4e38));
  let safe = select(vec3<f32>(0.0), c, isFin);
  return clamp(safe, vec3<f32>(0.0), vec3<f32>(65504.0));
}

fn safePow3(x: vec3<f32>, p: vec3<f32>) -> vec3<f32> {
  return pow(max(x, vec3<f32>(1e-5)), p);
}

fn acesToneMap(x: vec3<f32>) -> vec3<f32> {
  let sx = sanitizeHdr(x);
  let a = 2.51;
  let b = 0.03;
  let c = 2.43;
  let d = 0.59;
  let e = 0.14;
  return clamp((sx * (a * sx + b)) / (sx * (c * sx + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

// CryEngine / Khronos PBR Neutral tone mapper: preserves exact albedo/artwork contrast & saturation in [0..0.76]
// without ACES midtone washout while smoothly compressing HDR bloom & emissive highlights above 0.76.
fn cryNeutralToneMap(x: vec3<f32>) -> vec3<f32> {
  var col = sanitizeHdr(x);
  let startComp = 0.76;
  let peak = max(col.r, max(col.g, col.b));
  if (peak < startComp) {
    return clamp(col, vec3<f32>(0.0), vec3<f32>(1.0));
  }
  let d = 1.0 - startComp;
  let newPeak = 1.0 - (d * d) / (peak + d - startComp);
  col = col * (newPeak / max(peak, 1e-5));
  let g = 1.0 / (0.15 * (peak - newPeak) + 1.0);
  return clamp(mix(vec3<f32>(newPeak), col, g), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn applyColorProfileLinear(mappedIn: vec3<f32>, colorProfile: f32, colorTemp: f32) -> vec3<f32> {
  var c = mappedIn;
  let temp = clamp(colorTemp, -0.5, 0.5);
  c = c * vec3<f32>(1.0 + temp * 0.24, 1.0 + temp * 0.03, 1.0 - temp * 0.24);
  let pid = i32(round(colorProfile));
  if (pid == 2) {
    c = c * vec3<f32>(1.08, 1.02, 0.91);
  } else if (pid == 3) {
    c = c * vec3<f32>(0.91, 0.99, 1.10);
  } else if (pid == 6) {
    // Protanopia clarity remix (shift reds toward gold/blue contrast)
    c = vec3<f32>(
      c.r * 0.567 + c.g * 0.433,
      c.r * 0.242 + c.g * 0.758,
      c.g * 0.200 + c.b * 0.800
    );
  } else if (pid == 7) {
    // Deuteranopia clarity remix
    c = vec3<f32>(
      c.r * 0.625 + c.g * 0.375,
      c.r * 0.300 + c.g * 0.700,
      c.g * 0.250 + c.b * 0.750
    );
  } else if (pid == 8) {
    // Tritanopia clarity remix
    c = vec3<f32>(
      c.r * 0.950 + c.g * 0.050,
      c.g * 0.433 + c.b * 0.567,
      c.g * 0.475 + c.b * 0.525
    );
  }
  return clamp(c, vec3<f32>(0.0), vec3<f32>(1.0));
}

fn applyColorGradeDisplay(hdrLinear: vec3<f32>, brightness: f32, contrast: f32, saturation: f32, colorProfile: f32, colorTemp: f32, gammaVal: f32) -> vec3<f32> {
  let pid = i32(round(colorProfile));
  let exposure = clamp(brightness, 0.35, 2.2);
  let exposed = sanitizeHdr(hdrLinear * exposure);
  var mapped = select(cryNeutralToneMap(exposed), acesToneMap(exposed), pid == 4);
  mapped = applyColorProfileLinear(mapped, colorProfile, colorTemp);
  let invGamma = 1.0 / clamp(gammaVal, 1.2, 3.2);
  var srgb = safePow3(mapped, vec3<f32>(invGamma));
  let effContrast = clamp(contrast, 0.5, 1.8) * select(1.0, 1.08, pid == 1 || pid == 4);
  let effSat = clamp(saturation, 0.0, 2.0) * select(1.0, 1.24, pid == 1);
  srgb = clamp((srgb - vec3<f32>(0.5)) * effContrast + vec3<f32>(0.5), vec3<f32>(0.0), vec3<f32>(1.0));
  let luma = dot(srgb, vec3<f32>(0.2126, 0.7152, 0.0722));
  srgb = clamp(mix(vec3<f32>(luma), srgb, effSat), vec3<f32>(0.0), vec3<f32>(1.0));
  if (pid == 5) {
    // 16-bit Classic RGB565 quantization
    let q = vec3<f32>(31.0, 63.0, 31.0);
    srgb = floor(srgb * q + vec3<f32>(0.5)) / q;
  }
  return srgb;
}

fn finishOutput(hdrLinear: vec3<f32>, alpha: f32) -> vec4<f32> {
  let cleanHdr = sanitizeHdr(hdrLinear);
  if (u.cascadeParams.w > 0.5) {
    return vec4<f32>(cleanHdr, alpha);
  }
  let br = select(1.0, u.colorGradeA.x, u.colorGradeA.x > 0.01);
  let ct = select(1.0, u.colorGradeA.y, u.colorGradeA.y > 0.01);
  let st = select(1.0, u.colorGradeA.z, u.colorGradeA.x > 0.01);
  let srgb = applyColorGradeDisplay(cleanHdr, br, ct, st, u.colorGradeA.w, u.colorGradeB.x, u.cameraPos.w);
  return vec4<f32>(srgb, alpha);
}

fn applyFoliageSway(worldPos: vec3<f32>, uv: vec2<f32>) -> vec3<f32> {
  let shaderMode = u.fxParams.y;
  if (shaderMode > 1.5 && shaderMode < 2.5) {
    let t = u.fxParams.x;
    let tipWeight = clamp(1.0 - uv.y, 0.0, 1.0);
    let isLargeBgDeform = u.materialParams.w > 1.5;
    let swayAmp = select(0.055, 0.48, isLargeBgDeform) * tipWeight * tipWeight;
    let phase = worldPos.x * 0.045 + worldPos.z * 0.055 + worldPos.y * 0.035;
    let dx = sin(t * 0.92 + phase) * swayAmp + sin(t * 1.85 + phase * 1.7) * (swayAmp * 0.32);
    let dy = cos(t * 0.78 + phase * 1.3) * (swayAmp * 0.38);
    let dz = sin(t * 0.85 + phase * 1.1) * (swayAmp * 0.65);
    return worldPos + vec3<f32>(dx * 0.35, dy, dz);
  }
  return worldPos;
}

@vertex
fn vs_main_32(in: VertexInput32) -> VertexOutput {
  var out: VertexOutput;
  let baseWp = (u.modelMatrix * vec4<f32>(in.position, 1.0)).xyz;
  let swayedWp = applyFoliageSway(baseWp, in.uv);
  let worldPos4 = vec4<f32>(swayedWp, 1.0);
  out.clipPosition = u.viewProjMatrix * worldPos4;
  out.worldPos = worldPos4.xyz;
  out.worldNormal = safeNormalize((u.modelMatrix * vec4<f32>(in.normal, 0.0)).xyz, vec3<f32>(0.0, 1.0, 0.0));
  out.uv = in.uv;
  out.worldTangent = vec4<f32>(1.0, 0.0, 0.0, 1.0);
  out.vcolor = vec4<f32>(1.0, 1.0, 1.0, 1.0);
  return out;
}

@vertex
fn vs_main_48(in: VertexInput48) -> VertexOutput {
  var out: VertexOutput;
  let baseWp = (u.modelMatrix * vec4<f32>(in.position, 1.0)).xyz;
  let swayedWp = applyFoliageSway(baseWp, in.uv);
  let worldPos4 = vec4<f32>(swayedWp, 1.0);
  out.clipPosition = u.viewProjMatrix * worldPos4;
  out.worldPos = worldPos4.xyz;
  out.worldNormal = safeNormalize((u.modelMatrix * vec4<f32>(in.normal, 0.0)).xyz, vec3<f32>(0.0, 1.0, 0.0));
  out.uv = in.uv;
  let wt = (u.modelMatrix * vec4<f32>(in.tangent.xyz, 0.0)).xyz;
  out.worldTangent = vec4<f32>(safeNormalize(wt, vec3<f32>(1.0, 0.0, 0.0)), in.tangent.w);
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
  out.worldNormal = safeNormalize((instModel * vec4<f32>(in.normal, 0.0)).xyz, vec3<f32>(0.0, 1.0, 0.0));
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
  out.worldNormal = safeNormalize((instModel * vec4<f32>(in.normal, 0.0)).xyz, vec3<f32>(0.0, 1.0, 0.0));
  out.uv = in.uv;
  let wt = (instModel * vec4<f32>(in.tangent.xyz, 0.0)).xyz;
  out.worldTangent = vec4<f32>(safeNormalize(wt, vec3<f32>(1.0, 0.0, 0.0)), in.tangent.w);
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
  let skinnedNrm = safeNormalize(nRaw, safeNormalize(in.normal, vec3<f32>(0.0, 1.0, 0.0)));
  let tRaw = vec3<f32>(dot(r0.xyz, in.tangent.xyz), dot(r1.xyz, in.tangent.xyz), dot(r2.xyz, in.tangent.xyz));

  let worldPos4 = u.modelMatrix * vec4<f32>(skinnedPos, 1.0);
  out.clipPosition = u.viewProjMatrix * worldPos4;
  out.worldPos = worldPos4.xyz;
  out.worldNormal = safeNormalize((u.modelMatrix * vec4<f32>(skinnedNrm, 0.0)).xyz, vec3<f32>(0.0, 1.0, 0.0));
  out.uv = in.uv;
  let wt = (u.modelMatrix * vec4<f32>(tRaw, 0.0)).xyz;
  out.worldTangent = vec4<f32>(safeNormalize(wt, vec3<f32>(1.0, 0.0, 0.0)), in.tangent.w);
  // Skinned CryEngine character CGFs (AION_Ch_Face, PC heads/hair) store facial morph/region masks
  // in the vertex color stream rather than diffuse tint; never multiply skinned albedo by vcolor.
  out.vcolor = vec4<f32>(1.0, 1.0, 1.0, 1.0);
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

fn sampleShadowCascadePCF3x3(worldPos: vec3<f32>, biasN: vec3<f32>, sunDir: vec3<f32>, cascadeIdx: i32) -> f32 {
  let ndl = clamp(dot(biasN, sunDir), 0.0, 1.0);
  let baseBias = select(0.11, 0.055, cascadeIdx == 0);
  let slopeBias = (1.0 - ndl) * select(0.08, 0.045, cascadeIdx == 0);
  let biasedPos = worldPos + biasN * (baseBias + slopeBias);
  var mat = u.shadowMat1;
  if (cascadeIdx == 0) {
    mat = u.shadowMat0;
  }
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
fn fs_main(in: VertexOutput, @builtin(front_facing) isFrontFacing: bool) -> @location(0) vec4<f32> {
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
  let facingSign = select(-1.0, 1.0, isFrontFacing);
  let baseN = safeNormalize(in.worldNormal, vec3<f32>(0.0, 1.0, 0.0)) * facingSign;
  let geoN = safeNormalize(cross(dPdx, dPdy), baseN);
  var N = safeNormalize(mix(baseN, geoN, 0.08), baseN);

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

  // AION character tint (<diffuse>_mask.dds: R skin, G hair, B dye).
  // Calibrated gain preserves natural CryEngine skin/hair tones without clipping diffuse (~0.58) to white.
  var tinted = detColor.rgb;
  tinted = mix(tinted, tinted * u.tintSkin.rgb * 1.32, tintMaskS.r * u.tintSkin.w);
  tinted = mix(tinted, tinted * u.tintHair.rgb * 1.50, tintMaskS.g * u.tintHair.w);
  tinted = mix(tinted, tinted * u.tintDye.rgb * 1.55, tintMaskS.b * u.tintDye.w);
  let texColor = vec4<f32>(tinted, detColor.a);

  let outAlpha = clamp(texColor.a * u.sunColor.w, 0.0, 1.0);
  if (u.ambientColor.w > 0.0 && outAlpha < u.ambientColor.w) {
    discard;
  }

  let fogMixWeight = clamp(1.0 - u.sunDir.w, 0.0, 1.0);
  let fogFactor = mix(1.0, clamp(exp(-dist * u.params.x), 0.0, 1.0), fogMixWeight);
  let fogLinear = safePow3(u.fogColor.rgb, vec3<f32>(2.2));

  if (u.materialParams.w > 0.5) {
    var baseUnlitLinear = safePow3(texColor.rgb, vec3<f32>(2.2)) * max(u.materialFlags.w, 1.0);
    var glowBoost = 1.0;
    if (u.materialParams.w < 1.5) {
      // Unlit mode 1.0 (VFX particles & floating combat text): apply per-emitter RGB tint & emissive bloom boost
      baseUnlitLinear = baseUnlitLinear * safePow3(clamp(u.ambientColor.rgb, vec3<f32>(0.0), vec3<f32>(2.0)), vec3<f32>(2.2));
      glowBoost = 1.0 + max(u.materialParams.z, 0.0) * 0.45;
    }
    let unlitFogged = sanitizeHdr(mix(fogLinear, baseUnlitLinear * glowBoost, fogFactor));
    if (u.materialParams.w > 1.5 && u.cascadeParams.w < 0.5) {
      let brU = select(1.0, u.colorGradeA.x, u.colorGradeA.x > 0.01);
      let ctU = select(1.0, u.colorGradeA.y, u.colorGradeA.y > 0.01);
      let stU = select(1.0, u.colorGradeA.z, u.colorGradeA.x > 0.01);
      return vec4<f32>(applyColorGradeDisplay(unlitFogged, brU, ctU, stU, u.colorGradeA.w, u.colorGradeB.x, u.cameraPos.w), outAlpha);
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
      let T = safeNormalize(in.worldTangent.xyz, vec3<f32>(1.0, 0.0, 0.0));
      let B = cross(baseN, T) * in.worldTangent.w;
      N = safeNormalize(baseN * max(0.25, nMap.z) + (T * nMap.x + B * nMap.y) * nStr, baseN);
    } else {
      let r2perp = cross(dPdy, baseN);
      let r1perp = cross(baseN, dPdx);
      let T = r2perp * dUVdx.x + r1perp * dUVdy.x;
      let B = r2perp * dUVdx.y + r1perp * dUVdy.y;
      let invmax = inverseSqrt(max(max(dot(T, T), dot(B, B)), 1e-6));
      N = safeNormalize(baseN + (T * (nMap.x * invmax) + B * (nMap.y * invmax)) * nStr, baseN);
    }
  }

  let L = safeNormalize(u.sunDir.xyz, vec3<f32>(0.577, 0.707, 0.408));
  let V = safeNormalize(u.cameraPos.xyz - in.worldPos, vec3<f32>(0.0, 0.0, 1.0));
  var wN = N;
  if (shaderMode > 0.5 && shaderMode < 1.5) {
    // Aion_System_WaterVolume / AION_Bg_Water: organic swirling liquid-mirror wave normals
    let p = in.worldPos.xz;
    let warp = sin(p.x * 0.24 + p.y * 0.19 + timeSec * 0.65) * 1.45;
    let w1 = sin(p.x * 0.42 + warp + timeSec * 1.15) * cos(p.y * 0.34 - timeSec * 0.85);
    let w2 = cos(p.x * 0.82 - p.y * 0.52 + timeSec * 1.45) * sin(p.y * 0.68 + warp * 0.6 + timeSec * 0.95);
    let w3 = sin((p.x - p.y) * 1.35 + timeSec * 1.80) * 0.35;
    wN = safeNormalize(vec3<f32>(w1 * 0.28 + w2 * 0.16 + w3 * 0.08, 1.0, w2 * 0.32 - w1 * 0.18 + w3 * 0.08), vec3<f32>(0.0, 1.0, 0.0));
  }
  let H = safeNormalize(L + V, L);

  // Vertex color multiplier for CGF meshes (terrain splat stores layer ids in vcolor)
  let vtxColLinear = select(
    safePow3(clamp(in.vcolor.rgb, vec3<f32>(0.0), vec3<f32>(1.0)), vec3<f32>(2.2)),
    vec3<f32>(1.0),
    shaderMode > 6.5
  );
  let baseLinear = safePow3(texColor.rgb, vec3<f32>(2.2)) * max(u.materialFlags.w, 1.0) * vtxColLinear;

  // 2-Cascade CSM shadow term
  var csmShadow = 1.0;
  if (u.cascadeParams.z > 0.5 && dist < u.cascadeParams.y) {
    let s0 = sampleShadowCascadePCF3x3(in.worldPos, baseN, L, 0);
    if (dist < u.cascadeParams.x - 4.0) {
      csmShadow = s0;
    } else if (dist < u.cascadeParams.x) {
      let s1 = sampleShadowCascadePCF3x3(in.worldPos, baseN, L, 1);
      csmShadow = mix(s0, s1, (dist - (u.cascadeParams.x - 4.0)) / 4.0);
    } else {
      csmShadow = sampleShadowCascadePCF3x3(in.worldPos, baseN, L, 1);
    }
  }

  let rawNdotL = dot(wN, L);
  let nLitFactor = smoothstep(-0.15, 0.25, rawNdotL) * 0.78 + 0.22;
  let sunVis = mix(0.06, 1.0, csmShadow) * nLitFactor;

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
  var specTerm = pow(max(dot(wN, H), 1e-5), shininess) * specStrength * sunVis;
  if (shaderMode > 5.5 && shaderMode < 6.5) {
    // Kajiya-Kay anisotropic hair highlight (strand direction along bitangent or derivative V)
    var hairB = cross(baseN, in.worldTangent.xyz) * in.worldTangent.w;
    if (!hasVtxTangents) {
      let r2p = cross(dPdy, baseN);
      let r1p = cross(baseN, dPdx);
      let dB = r2p * dUVdx.y + r1p * dUVdy.y;
      hairB = safeNormalize(dB + cross(wN, vec3<f32>(0.0, 1.0, 0.0)) * 1e-4, vec3<f32>(0.0, 1.0, 0.0));
    }
    let hairT = safeNormalize(hairB + wN * ((specLuma - 0.5) * 0.42), vec3<f32>(0.0, 1.0, 0.0));
    let dotTH = clamp(dot(hairT, H), -1.0, 1.0);
    let sinTH = max(sqrt(max(0.0, 1.0 - dotTH * dotTH)), 1e-5);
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
    emissive = safePow3(illumSample, vec3<f32>(2.2)) * max(u.materialParams.z, 0.65) * pulse;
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
      let pL = safeNormalize(toLight, vec3<f32>(0.0, 1.0, 0.0));
      let pH = safeNormalize(pL + V, pL);
      let pNdotL = max(dot(wN, pL), 0.12);
      pointDiffuse = pointDiffuse + lColInt.rgb * (pNdotL * atten);
      let pSpec = pow(max(dot(wN, pH), 1e-5), shininess) * specStrength * atten;
      pointSpec = pointSpec + lColInt.rgb * pSpec;
    }
  }

  // Cubemap environment reflection (armor metal & water/glass Fresnel)
  let reflDir = reflect(-V, wN);
  let envSample = safePow3(textureSampleLevel(t_envcube, s_sampler, reflDir, 1.0).rgb, vec3<f32>(2.2));
  let skyEnvFallback = mix(vec3<f32>(0.18, 0.24, 0.34), vec3<f32>(0.55, 0.72, 0.96), clamp(reflDir.y * 0.5 + 0.5, 0.0, 1.0));
  let envColor = select(skyEnvFallback, envSample, u.extraFlags.y > 0.5);
  let fresnel = 0.04 + 0.96 * pow(max(1.0 - clamp(dot(wN, V), 0.0, 1.0), 1e-5), 4.0);

  var envReflect = vec3<f32>(0.0);
  if (u.extraFlags.y > 0.5 && u.materialFlags.y > 0.5) {
    envReflect = envColor * (specLuma * fresnel * 0.85);
  }

  var finalAlpha = outAlpha;
  var waterColor = vec3<f32>(0.0);
  if (shaderMode > 0.5 && shaderMode < 1.5) {
    // Aion_System_WaterVolume: deep obsidian-navy body + high-contrast swirling mirror-ribbon ripples (Aion0000-0003 parity)
    let deepWater = mix(vec3<f32>(0.007, 0.015, 0.038), fogLinear * 0.55, 0.45);
    let shallowWater = mix(vec3<f32>(0.028, 0.068, 0.125), fogLinear * 1.15, 0.35);
    let viewSlope = clamp(max(dot(wN, V), 0.0), 0.0, 1.0);
    let waterBody = mix(shallowWater, deepWater, viewSlope);
    let swirlPhase = in.worldPos.x * 0.52 + in.worldPos.z * 0.38 + (wN.x * 4.2 + wN.z * 3.6) + timeSec * 0.35;
    let ribbonWave = 0.5 + 0.5 * sin(swirlPhase * 2.1 + sin(swirlPhase * 0.85) * 1.6);
    let rippleBand = smoothstep(0.58, 0.92, ribbonWave);
    let crestRibbon = pow(smoothstep(0.76, 0.98, ribbonWave), 2.4);
    let darkReflect = mix(vec3<f32>(0.008, 0.014, 0.034), fogLinear * 0.40, 0.5);
    let brightTint = mix(vec3<f32>(0.24, 0.38, 0.58), vec3<f32>(0.62, 0.74, 0.88), crestRibbon);
    let stylizedEnv = mix(darkReflect, brightTint, rippleBand);
    let waterEnv = mix(stylizedEnv, envColor * 0.55 + brightTint * 0.45, select(0.14, 0.35, u.extraFlags.y > 0.5));
    let waterSunGlint = u.sunColor.rgb * (pow(max(dot(wN, H), 1e-5), 180.0) * 1.15 * csmShadow);
    waterColor = (waterBody * (ambient + diffuse * 0.70) + waterEnv * (0.24 + 0.68 * fresnel) + waterSunGlint);
    finalAlpha = clamp(0.88 + 0.10 * fresnel, 0.88, 0.98);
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

export const WGSL_POST_SHADER = /* wgsl */ `
struct PostParams {
  texelSize: vec2<f32>,
  threshold: f32,
  intensity: f32,
  gamma: f32,
  brightness: f32,
  contrast: f32,
  saturation: f32,
  colorProfile: f32,
  colorTemp: f32,
  sharpness: f32,
  pad0: f32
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

fn sanitizePost(c: vec3<f32>) -> vec3<f32> {
  let isFin = (c == c) & (abs(c) < vec3<f32>(3.4e38));
  let safe = select(vec3<f32>(0.0), c, isFin);
  return clamp(safe, vec3<f32>(0.0), vec3<f32>(65504.0));
}

@fragment
fn fs_prefilter(in: FsOut) -> @location(0) vec4<f32> {
  let o = p.texelSize;
  let c0 = sanitizePost(textureSample(t_src, s_lin, in.uv + vec2<f32>(-o.x, -o.y)).rgb);
  let c1 = sanitizePost(textureSample(t_src, s_lin, in.uv + vec2<f32>( o.x, -o.y)).rgb);
  let c2 = sanitizePost(textureSample(t_src, s_lin, in.uv + vec2<f32>(-o.x,  o.y)).rgb);
  let c3 = sanitizePost(textureSample(t_src, s_lin, in.uv + vec2<f32>( o.x,  o.y)).rgb);
  let avg = (c0 + c1 + c2 + c3) * 0.25;
  let luma = dot(avg, vec3<f32>(0.2126, 0.7152, 0.0722));
  let contrib = max(0.0, luma - p.threshold) / max(luma, 1e-4);
  return vec4<f32>(sanitizePost(avg * contrib), 1.0);
}

@fragment
fn fs_kawase_down(in: FsOut) -> @location(0) vec4<f32> {
  let hp = p.texelSize * 0.5;
  var sum = sanitizePost(textureSample(t_src, s_lin, in.uv).rgb) * 4.0;
  sum = sum + sanitizePost(textureSample(t_src, s_lin, in.uv - hp).rgb);
  sum = sum + sanitizePost(textureSample(t_src, s_lin, in.uv + hp).rgb);
  sum = sum + sanitizePost(textureSample(t_src, s_lin, in.uv + vec2<f32>(hp.x, -hp.y)).rgb);
  sum = sum + sanitizePost(textureSample(t_src, s_lin, in.uv - vec2<f32>(hp.x, -hp.y)).rgb);
  return vec4<f32>(sanitizePost(sum / 8.0), 1.0);
}

@fragment
fn fs_kawase_up(in: FsOut) -> @location(0) vec4<f32> {
  let hp = p.texelSize * 0.5;
  var sum = sanitizePost(textureSample(t_src, s_lin, in.uv + vec2<f32>(-hp.x * 2.0, 0.0)).rgb);
  sum = sum + sanitizePost(textureSample(t_src, s_lin, in.uv + vec2<f32>(-hp.x, hp.y)).rgb) * 2.0;
  sum = sum + sanitizePost(textureSample(t_src, s_lin, in.uv + vec2<f32>(0.0, hp.y * 2.0)).rgb);
  sum = sum + sanitizePost(textureSample(t_src, s_lin, in.uv + vec2<f32>(hp.x, hp.y)).rgb) * 2.0;
  sum = sum + sanitizePost(textureSample(t_src, s_lin, in.uv + vec2<f32>(hp.x * 2.0, 0.0)).rgb);
  sum = sum + sanitizePost(textureSample(t_src, s_lin, in.uv + vec2<f32>(hp.x, -hp.y)).rgb) * 2.0;
  sum = sum + sanitizePost(textureSample(t_src, s_lin, in.uv + vec2<f32>(0.0, -hp.y * 2.0)).rgb);
  sum = sum + sanitizePost(textureSample(t_src, s_lin, in.uv + vec2<f32>(-hp.x, -hp.y)).rgb) * 2.0;
  return vec4<f32>(sanitizePost(sum / 12.0), 1.0);
}

@fragment
fn fs_hdr_composite(in: FsOut) -> @location(0) vec4<f32> {
  var sceneCol = sanitizePost(textureSample(t_src, s_lin, in.uv).rgb);
  if (p.sharpness > 0.01) {
    let o = p.texelSize;
    let n0 = sanitizePost(textureSample(t_src, s_lin, in.uv + vec2<f32>( o.x,  0.0)).rgb);
    let n1 = sanitizePost(textureSample(t_src, s_lin, in.uv + vec2<f32>(-o.x,  0.0)).rgb);
    let n2 = sanitizePost(textureSample(t_src, s_lin, in.uv + vec2<f32>( 0.0,  o.y)).rgb);
    let n3 = sanitizePost(textureSample(t_src, s_lin, in.uv + vec2<f32>( 0.0, -o.y)).rgb);
    let blur4 = (n0 + n1 + n2 + n3) * 0.25;
    sceneCol = max(vec3<f32>(0.0), sceneCol + (sceneCol - blur4) * (clamp(p.sharpness, 0.0, 1.0) * 0.85));
  }
  let bloomCol = sanitizePost(textureSample(t_bloom, s_lin, in.uv).rgb) * p.intensity;
  let exposure = clamp(select(1.0, p.brightness, p.brightness > 0.01), 0.35, 2.2);
  var hdr = sanitizePost((sceneCol + bloomCol) * exposure);
  let pid = i32(round(p.colorProfile));
  var mapped = hdr;
  if (pid == 4) {
    let a = 2.51; let b = 0.03; let c = 2.43; let d = 0.59; let e = 0.14;
    mapped = clamp((hdr * (a * hdr + b)) / (hdr * (c * hdr + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
  } else {
    let startComp = 0.76;
    let peak = max(hdr.r, max(hdr.g, hdr.b));
    if (peak >= startComp) {
      let d = 1.0 - startComp;
      let newPeak = 1.0 - (d * d) / (peak + d - startComp);
      let scaled = hdr * (newPeak / max(peak, 1e-5));
      let g = 1.0 / (0.15 * (peak - newPeak) + 1.0);
      mapped = mix(vec3<f32>(newPeak), scaled, g);
    }
    mapped = clamp(mapped, vec3<f32>(0.0), vec3<f32>(1.0));
  }
  let temp = clamp(p.colorTemp, -0.5, 0.5);
  mapped = mapped * vec3<f32>(1.0 + temp * 0.24, 1.0 + temp * 0.03, 1.0 - temp * 0.24);
  if (pid == 2) {
    mapped = mapped * vec3<f32>(1.08, 1.02, 0.91);
  } else if (pid == 3) {
    mapped = mapped * vec3<f32>(0.91, 0.99, 1.10);
  } else if (pid == 6) {
    mapped = vec3<f32>(mapped.r * 0.567 + mapped.g * 0.433, mapped.r * 0.242 + mapped.g * 0.758, mapped.g * 0.200 + mapped.b * 0.800);
  } else if (pid == 7) {
    mapped = vec3<f32>(mapped.r * 0.625 + mapped.g * 0.375, mapped.r * 0.300 + mapped.g * 0.700, mapped.g * 0.250 + mapped.b * 0.750);
  } else if (pid == 8) {
    mapped = vec3<f32>(mapped.r * 0.950 + mapped.g * 0.050, mapped.g * 0.433 + mapped.b * 0.567, mapped.g * 0.475 + mapped.b * 0.525);
  }
  mapped = clamp(mapped, vec3<f32>(0.0), vec3<f32>(1.0));
  let invGamma = 1.0 / clamp(p.gamma, 1.2, 3.2);
  var srgb = pow(max(mapped, vec3<f32>(1e-5)), vec3<f32>(invGamma));
  let ct = clamp(select(1.0, p.contrast, p.contrast > 0.01), 0.5, 1.8) * select(1.0, 1.08, pid == 1 || pid == 4);
  let st = clamp(select(1.0, p.saturation, p.brightness > 0.01), 0.0, 2.0) * select(1.0, 1.24, pid == 1);
  srgb = clamp((srgb - vec3<f32>(0.5)) * ct + vec3<f32>(0.5), vec3<f32>(0.0), vec3<f32>(1.0));
  let luma = dot(srgb, vec3<f32>(0.2126, 0.7152, 0.0722));
  srgb = clamp(mix(vec3<f32>(luma), srgb, st), vec3<f32>(0.0), vec3<f32>(1.0));
  if (pid == 5) {
    let q = vec3<f32>(31.0, 63.0, 31.0);
    srgb = floor(srgb * q + vec3<f32>(0.5)) / q;
  }
  return vec4<f32>(srgb, 1.0);
}
`;
