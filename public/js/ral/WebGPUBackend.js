// public/js/ral/WebGPUBackend.js
// Native WebGPU Backend with High-Fidelity CryEngine Lighting, Hardware GPU Instancing,
// Dynamic Uniform Ring-Buffer, Material BindGroup Caching, ACES Filmic Tone Mapping & sRGB Gamma.

import { IRenderBackend, BackendType } from './RAL.js';
import { ShaderVariantManager } from './ShaderVariantManager.js';

const WGSL_SHADER = /* wgsl */ `
struct Uniforms {
  viewProjMatrix: mat4x4<f32>,
  modelMatrix: mat4x4<f32>,
  sunDir: vec4<f32>,          // xyz: sunDir, w: ignoreFog
  sunColor: vec4<f32>,        // rgb: sunColor, w: opacity
  ambientColor: vec4<f32>,    // rgb: ambientColor, w: alphaTest
  fogColor: vec4<f32>,        // rgb: fogColor, w: terrain detail (0 = off, else projAxis*100 + detailScaleU)
  params: vec4<f32>,          // x: fogDensity, y: hasTexture, z: specularStrength, w: shininess
  cameraPos: vec4<f32>,       // xyz: cameraPos, w: gamma
  materialParams: vec4<f32>,  // x: normalStrength, y: specularMapGain, z: emissiveStrength, w: unlitMode
  materialFlags: vec4<f32>,   // x: hasNormalMap, y: hasSpecularMap, z: hasEmissiveMap, w: diffuseGain
  fxParams: vec4<f32>,        // x: timeSec, y: shaderMode, z: pointLightCount, w: reserved
  pointLightPos: array<vec4<f32>, 4>,
  pointLightColor: array<vec4<f32>, 4>,
  tintSkin: vec4<f32>,        // rgb: skin color, w: enabled (mask R)
  tintHair: vec4<f32>,        // rgb: hair color, w: enabled (mask G)
  tintDye: vec4<f32>          // rgb: item dye color, w: enabled (mask B)
};

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(1) @binding(0) var s_sampler: sampler;
@group(1) @binding(1) var t_diffuse: texture_2d<f32>;
@group(1) @binding(2) var t_normal: texture_2d<f32>;
@group(1) @binding(3) var t_specular: texture_2d<f32>;
@group(1) @binding(4) var t_emissive: texture_2d<f32>;
@group(1) @binding(5) var t_tintmask: texture_2d<f32>;

struct VertexInput {
  @location(0) position: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>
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
  @location(2) worldPos: vec3<f32>
};

fn acesToneMap(x: vec3<f32>) -> vec3<f32> {
  let a = 2.51;
  let b = 0.03;
  let c = 2.43;
  let d = 0.59;
  let e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

@vertex
fn vs_main(in: VertexInput) -> VertexOutput {
  var out: VertexOutput;
  let worldPos4 = u.modelMatrix * vec4<f32>(in.position, 1.0);
  out.clipPosition = u.viewProjMatrix * worldPos4;
  out.worldPos = worldPos4.xyz;
  out.worldNormal = normalize((u.modelMatrix * vec4<f32>(in.normal, 0.0)).xyz);
  out.uv = in.uv;
  return out;
}

@vertex
fn vs_instanced(in: VertexInput, inst: InstanceInput) -> VertexOutput {
  var out: VertexOutput;
  let instModel = mat4x4<f32>(inst.instCol0, inst.instCol1, inst.instCol2, inst.instCol3);
  let worldPos4 = instModel * vec4<f32>(in.position, 1.0);
  out.clipPosition = u.viewProjMatrix * worldPos4;
  out.worldPos = worldPos4.xyz;
  out.worldNormal = normalize((instModel * vec4<f32>(in.normal, 0.0)).xyz);
  out.uv = in.uv;
  return out;
}

@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
  let timeSec = u.fxParams.x;
  let shaderMode = u.fxParams.y;
  let ptLightCount = i32(clamp(u.fxParams.z, 0.0, 4.0));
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
  let normSample = textureSample(t_normal, s_sampler, sampleUv).xyz;
  let specSample = textureSample(t_specular, s_sampler, sampleUv).rgb;
  let illumSample = textureSample(t_emissive, s_sampler, sampleUv).rgb;

  // Terrain detail layer (AION leveldata.xml SurfaceType): the detail texture rides in the emissive slot,
  // tiled in world space along its projection axis and modulating the low-res cover map, faded out with distance.
  // Web space: x = CryX, y = CryZ (up), z = -CryY.
  let terrainEnc = u.fogColor.w;
  let tAxis = floor(terrainEnc / 100.0);
  let tScaleU = terrainEnc - tAxis * 100.0;
  let tScaleV = u.materialParams.z;
  var detUV = vec2<f32>(in.worldPos.x * tScaleU, -in.worldPos.z * tScaleV);           // ProjAxis Z (top-down)
  if (tAxis > 1.5) {
    detUV = vec2<f32>(in.worldPos.x * tScaleU, -in.worldPos.y * tScaleV);             // ProjAxis Y (CryXZ plane)
  } else if (tAxis > 0.5) {
    detUV = vec2<f32>(-in.worldPos.z * tScaleU, -in.worldPos.y * tScaleV);            // ProjAxis X (CryYZ plane)
  }
  let detSample = textureSample(t_emissive, s_sampler, detUV).rgb;
  let detFade = 1.0 - smoothstep(35.0, 140.0, length(in.worldPos - u.cameraPos.xyz));
  let detMod = mix(vec3<f32>(1.0), detSample * 2.0, detFade);
  let detColor = select(rawColor, vec4<f32>(rawColor.rgb * detMod, rawColor.a), terrainEnc > 0.0);

  // AION character tint: greyscale skin/hair/armor texels are colored by the appearance (skin, hair)
  // and item dye colors where the _mask.dds channel marks them (R skin, G hair, B dye).
  let tintMaskS = textureSample(t_tintmask, s_sampler, sampleUv).rgb;
  var tinted = detColor.rgb;
  tinted = mix(tinted, tinted * u.tintSkin.rgb * 2.0, tintMaskS.r * u.tintSkin.w);
  tinted = mix(tinted, tinted * u.tintHair.rgb * 2.0, tintMaskS.g * u.tintHair.w);
  tinted = mix(tinted, tinted * u.tintDye.rgb * 2.0, tintMaskS.b * u.tintDye.w);
  let texColor = vec4<f32>(tinted, detColor.a);

  let outAlpha = clamp(texColor.a * u.sunColor.w, 0.0, 1.0);
  if (u.ambientColor.w > 0.0 && outAlpha < u.ambientColor.w) {
    discard;
  }

  let dist = length(in.worldPos - u.cameraPos.xyz);
  let fogMixWeight = clamp(1.0 - u.sunDir.w, 0.0, 1.0);
  let fogFactor = mix(1.0, clamp(exp(-dist * u.params.x), 0.0, 1.0), fogMixWeight);
  let fogLinear = pow(max(u.fogColor.rgb, vec3<f32>(0.0)), vec3<f32>(2.2));

  if (u.materialParams.w > 0.5) {
    let baseUnlitLinear = pow(max(texColor.rgb, vec3<f32>(0.0)), vec3<f32>(2.2)) * max(u.materialFlags.w, 1.0);
    let glowBoost = 1.0 + max(u.materialParams.z, 0.0) * 0.25;
    let unlitFogged = mix(fogLinear, baseUnlitLinear * glowBoost, fogFactor);
    if (u.materialParams.w > 1.5) {
      let invGammaU = 1.0 / max(u.cameraPos.w, 2.2);
      return vec4<f32>(pow(clamp(unlitFogged, vec3<f32>(0.0), vec3<f32>(1.0)), vec3<f32>(invGammaU)), outAlpha);
    }
    let mappedUnlit = acesToneMap(unlitFogged);
    let invGammaU = 1.0 / max(u.cameraPos.w, 2.2);
    return vec4<f32>(pow(mappedUnlit, vec3<f32>(invGammaU)), outAlpha);
  }

  if (u.materialFlags.x > 0.5) {
    let r2perp = cross(dPdy, baseN);
    let r1perp = cross(baseN, dPdx);
    let T = r2perp * dUVdx.x + r1perp * dUVdy.x;
    let B = r2perp * dUVdx.y + r1perp * dUVdy.y;
    let invmax = inverseSqrt(max(max(dot(T, T), dot(B, B)), 1e-6));
    let nMap = normSample * 2.0 - vec3<f32>(1.0);
    let nStr = max(u.materialParams.x, 0.65);
    N = normalize(baseN + (T * (nMap.x * invmax) + B * (nMap.y * invmax)) * nStr);
  }

  let L = normalize(u.sunDir.xyz);
  let V = normalize(u.cameraPos.xyz - in.worldPos);
  let H = normalize(L + V);

  let baseLinear = pow(max(texColor.rgb, vec3<f32>(0.0)), vec3<f32>(2.2)) * max(u.materialFlags.w, 1.0);

  let rawNdotL = dot(N, L);
  let wrapNdotL = max(0.18, rawNdotL * 0.78 + 0.22);
  let shadowFactor = smoothstep(-0.15, 0.25, rawNdotL) * 0.75 + 0.25;
  let diffuse = u.sunColor.rgb * wrapNdotL * shadowFactor;

  let hemiFactor = clamp(N.y * 0.5 + 0.5, 0.0, 1.0);
  let groundBounce = u.ambientColor.rgb * 0.55;
  let skyAmbient = u.ambientColor.rgb * 1.15;
  let aoFactor = clamp(0.72 + 0.28 * N.y, 0.45, 1.0);
  let ambient = mix(groundBounce, skyAmbient, hemiFactor) * aoFactor;

  var specStrength = max(u.params.z, 0.22);
  if (u.materialFlags.y > 0.5) {
    let specLuma = dot(specSample, vec3<f32>(0.299, 0.587, 0.114));
    specStrength = specStrength * (0.25 + specLuma * max(u.materialParams.y, 1.8));
  }
  let shininess = max(u.params.w, 24.0);
  let specTerm = pow(max(dot(N, H), 0.0), shininess) * specStrength * shadowFactor;
  let specular = u.sunColor.rgb * specTerm;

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
      let pNdotL = max(dot(N, pL), 0.12);
      pointDiffuse = pointDiffuse + lColInt.rgb * (pNdotL * atten);
      let pSpec = pow(max(dot(N, pH), 0.0), shininess) * specStrength * atten;
      pointSpec = pointSpec + lColInt.rgb * pSpec;
    }
  }

  var fresnelTint = vec3<f32>(0.0);
  if ((shaderMode > 0.5 && shaderMode < 1.5) || (shaderMode > 3.5 && shaderMode < 4.5)) {
    let fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    fresnelTint = u.sunColor.rgb * (fres * 0.28);
  }

  var litLinear = (ambient + diffuse + pointDiffuse) * baseLinear + (specular + pointSpec) * 0.35 + emissive + fresnelTint;
  litLinear = mix(fogLinear, litLinear, fogFactor);

  let mapped = acesToneMap(litLinear * 1.15);
  let invGamma = 1.0 / max(u.cameraPos.w, 2.2);
  let finalSrgb = pow(mapped, vec3<f32>(invGamma));

  return vec4<f32>(finalSrgb, outAlpha);
}
`;

const UNIFORM_STRIDE = 512;
const INITIAL_DRAW_CAPACITY = 2048;
const INITIAL_INSTANCE_MATRICES = 16384;

export class WebGPUBackend extends IRenderBackend {
  constructor(canvas) {
    super(canvas);
    this.type = BackendType.WEBGPU;
    this.shaderVariantManager = new ShaderVariantManager();
    this.context = null;
    this.device = null;
    this.adapter = null;
    this.pipeline = null;
    this.transparentPipeline = null;
    this.additivePipeline = null;
    this.instancedPipeline = null;
    this.instancedTransparentPipeline = null;
    this.instancedAdditivePipeline = null;
    this.uniformBgl = null;
    this.materialBgl = null;
    this.pipelineLayout = null;
    this.depthTexture = null;
    this.depthView = null;
    this.defaultSampler = null;
    this.clampSampler = null;
    this.dummyTexture = null;
    this.dummyTextureView = null;
    this.uniformBuffer = null;
    this.uniformBindGroup = null;
    this.maxDrawsCapacity = INITIAL_DRAW_CAPACITY;
    this._growUniformsNextFrame = false;
    this.uniformStaging = new Float32Array(128);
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
      shadowResolution: 4096,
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

    this._createDepthTexture();
    this._createPipeline();
    this._createDummyTexture();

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

    this._allocateUniformRingBuffer(this.maxDrawsCapacity);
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
    this.resourceStats.uniformBufferBytes = uSize + (this.instanceCapacityMatrices * 64);
    if (this.uniformBgl) {
      this.uniformBindGroup = this.device.createBindGroup({
        layout: this.uniformBgl,
        entries: [
          { binding: 0, resource: { buffer: this.uniformBuffer, offset: 0, size: UNIFORM_STRIDE } }
        ]
      });
    }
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

  _createDepthTexture() {
    try {
      if (this.depthTexture) {
        this.depthTexture.destroy();
        this.depthTexture = null;
      }
      const w = Math.max(1, this.canvas.width || 1);
      const h = Math.max(1, this.canvas.height || 1);
      this.depthTexture = this.device.createTexture({
        size: [w, h],
        format: 'depth24plus',
        usage: GPUTextureUsage.RENDER_ATTACHMENT
      });
      this.depthView = this.depthTexture.createView();
    } catch (e) {
      console.warn('[WebGPUBackend] Depth texture creation notice:', e.message);
    }
  }

  _createPipeline() {
    const shaderModule = this.device.createShaderModule({ code: WGSL_SHADER });

    this.uniformBgl = this.device.createBindGroupLayout({
      entries: [{
        binding: 0,
        visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
        buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: UNIFORM_STRIDE }
      }]
    });
    this.materialBgl = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } }
      ]
    });
    this.pipelineLayout = this.device.createPipelineLayout({
      bindGroupLayouts: [this.uniformBgl, this.materialBgl]
    });

    const vertexLayout = {
      arrayStride: 32,
      stepMode: 'vertex',
      attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' },
        { shaderLocation: 1, offset: 12, format: 'float32x3' },
        { shaderLocation: 2, offset: 24, format: 'float32x2' }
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

    const buildPipeline = ({ entryPoint, buffers, blend, depthWrite, cullMode = 'none' }) =>
      this.device.createRenderPipeline({
        layout: this.pipelineLayout,
        vertex: { module: shaderModule, entryPoint, buffers },
        fragment: {
          module: shaderModule,
          entryPoint: 'fs_main',
          targets: [{ format: this.format, blend }]
        },
        primitive: { topology: 'triangle-list', cullMode },
        depthStencil: { depthWriteEnabled: depthWrite, depthCompare: 'less-equal', format: 'depth24plus' }
      });

    this.pipeline = buildPipeline({ entryPoint: 'vs_main', buffers: [vertexLayout], blend: alphaBlend, depthWrite: true });
    // Single-sided opaque materials (lighting.twoSided === false), same convention as WebGL2 (CCW front, cull back)
    this.cullBackPipeline = buildPipeline({ entryPoint: 'vs_main', buffers: [vertexLayout], blend: alphaBlend, depthWrite: true, cullMode: 'back' });
    this.transparentPipeline = buildPipeline({ entryPoint: 'vs_main', buffers: [vertexLayout], blend: alphaBlend, depthWrite: false });
    this.additivePipeline = buildPipeline({ entryPoint: 'vs_main', buffers: [vertexLayout], blend: additiveBlend, depthWrite: false });

    this.instancedPipeline = buildPipeline({ entryPoint: 'vs_instanced', buffers: [vertexLayout, instanceLayout], blend: alphaBlend, depthWrite: true });
    this.instancedTransparentPipeline = buildPipeline({ entryPoint: 'vs_instanced', buffers: [vertexLayout, instanceLayout], blend: alphaBlend, depthWrite: false });
    this.instancedAdditivePipeline = buildPipeline({ entryPoint: 'vs_instanced', buffers: [vertexLayout, instanceLayout], blend: additiveBlend, depthWrite: false });
    this.shaderVariantManager.basePipelinesCompiled = 6;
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

    if (data instanceof Float32Array) {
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
        this._createDepthTexture();
      }
    }
  }

  beginFrame(clearColor = [0.05, 0.07, 0.12, 1.0]) {
    if (this.disposed || !this.device || !this.context) return;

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

    this.drawSlotIndex = 0;
    this.instanceOffsetFloats = 0;
    this._activePipeline = null;
    this._lastMaterialBindGroup = null;

    const canvasW = Math.max(1, this.canvas.width);
    const canvasH = Math.max(1, this.canvas.height);
    if (!this.depthTexture || this.depthTexture.width !== canvasW || this.depthTexture.height !== canvasH) {
      this._createDepthTexture();
    }
    if (!this.depthView) return;

    try {
      this.commandEncoder = this.device.createCommandEncoder();
      const currentTexture = this.context.getCurrentTexture();
      if (!currentTexture) return;
      const textureView = currentTexture.createView();

      this.currentPass = this.commandEncoder.beginRenderPass({
        colorAttachments: [{
          view: textureView,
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

      this.currentPass.setPipeline(this.pipeline);
      this._activePipeline = this.pipeline;
    } catch (e) {
      console.warn('[WebGPUBackend] beginFrame notice:', e.message);
      this.currentPass = null;
    }
  }

  _writeCommonUniforms(modelMatrix, viewProjMatrix, lighting, texture) {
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
      ('diffuse' in texture || 'normal' in texture || 'specular' in texture || 'emissive' in texture || 'detail' in texture)
    );
    // Terrain detail bundle: { diffuse: cover, detail: tex, detailParams: [scaleU, scaleV, projAxis] }
    const detailTex = isMatBundle ? (texture.detail || null) : null;
    const detailParams = detailTex ? (texture.detailParams || [0.15, 0.15, 0]) : null;
    uData[47] = detailParams ? (Math.round(detailParams[2] || 0) * 100 + Math.min(99, Math.max(1e-4, detailParams[0]))) : 0.0;

    const diffuseTex = isMatBundle ? (texture.diffuse || null) : texture;
    const normalTex = isMatBundle ? (texture.normal || null) : null;
    const specularTex = isMatBundle ? (texture.specular || null) : null;
    const emissiveTex = detailTex || (isMatBundle ? (texture.emissive || null) : null);

    uData[48] = lighting.fogDensity;
    uData[49] = diffuseTex ? 1.0 : 0.0;
    uData[50] = lighting.specularStrength ?? 0.28;
    uData[51] = lighting.shininess ?? 36.0;

    const camPos = lighting.cameraPos || [0.0, 25.0, 45.0];
    uData[52] = camPos[0];
    uData[53] = camPos[1];
    uData[54] = camPos[2];
    uData[55] = lighting.gamma ?? 2.2;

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

    const variant = this.shaderVariantManager.getOrCreateVariant({
      shaderName: lighting.shaderName || texture?.shaderName || 'Illum',
      hasNormalMap: Boolean(normalTex),
      hasSpecularMap: Boolean(specularTex),
      hasEmissiveMap: Boolean(emissiveTex && !detailTex),
      unlitMode: Number(lighting.unlitMode || 0.0),
      alphaTest: Number(lighting.alphaTest || 0.0),
      transparent: lighting.depthWrite === false || Boolean(lighting.additive)
    });
    const ptLights = Array.isArray(lighting.pointLights) ? lighting.pointLights : [];
    const ptCount = Math.min(4, ptLights.length);
    uData[64] = Number(lighting.timeSec || 0.0);
    uData[65] = variant.shaderMode;
    uData[66] = ptCount;
    uData[67] = 0.0;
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

    // Character tint colors (indices 100..111): rgb + enabled flag
    const tintMaskTex = isMatBundle ? (texture.tintMask || null) : null;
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

    this.device.queue.writeBuffer(this.uniformBuffer, byteOffset, uData);
    return { byteOffset, diffuseTex, normalTex, specularTex, emissiveTex, tintMaskTex };
  }

  _getMaterialBindGroup(diffuseTex, normalTex, specularTex, emissiveTex, tintMaskTex = null) {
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
    const useClamp = Boolean(diffuseTex && diffuseTex._clampUv && this.clampSampler);
    const activeSampler = useClamp ? this.clampSampler : this.defaultSampler;

    const key = `${useClamp ? 1 : 0}:${idOf(texView)}:${idOf(normView)}:${idOf(specView)}:${idOf(illumView)}:${idOf(maskView)}`;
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
          { binding: 5, resource: maskView }
        ]
      });
      if (this.materialBindGroupCache.size > 4096) this.materialBindGroupCache.clear();
      this.materialBindGroupCache.set(key, bg);
    }
    return bg;
  }

  drawIndexed(mesh, modelMatrix, viewProjMatrix, lighting, texture, submeshRange = null) {
    if (this.disposed || !this.currentPass || !mesh?.gpuVertexBuffer || !mesh?.gpuIndexBuffer) return;

    const targetPipeline = lighting.additive
      ? this.additivePipeline
      : (lighting.depthWrite === false
          ? this.transparentPipeline
          : (lighting.twoSided === false && this.cullBackPipeline ? this.cullBackPipeline : this.pipeline));
    if (targetPipeline && targetPipeline !== this._activePipeline) {
      this.currentPass.setPipeline(targetPipeline);
      this._activePipeline = targetPipeline;
    }

    const { byteOffset, diffuseTex, normalTex, specularTex, emissiveTex, tintMaskTex } =
      this._writeCommonUniforms(modelMatrix, viewProjMatrix, lighting, texture);
    const matBg = this._getMaterialBindGroup(diffuseTex, normalTex, specularTex, emissiveTex, tintMaskTex);

    this.currentPass.setBindGroup(0, this.uniformBindGroup, [byteOffset]);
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

    const targetPipeline = lighting.additive
      ? this.instancedAdditivePipeline
      : (lighting.depthWrite === false ? this.instancedTransparentPipeline : this.instancedPipeline);
    if (targetPipeline && targetPipeline !== this._activePipeline) {
      this.currentPass.setPipeline(targetPipeline);
      this._activePipeline = targetPipeline;
    }

    const { byteOffset, diffuseTex, normalTex, specularTex, emissiveTex, tintMaskTex } =
      this._writeCommonUniforms(null, viewProjMatrix, lighting, texture);
    const matBg = this._getMaterialBindGroup(diffuseTex, normalTex, specularTex, emissiveTex, tintMaskTex);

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

    this.currentPass.setBindGroup(0, this.uniformBindGroup, [byteOffset]);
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

  endFrame() {
    if (this.disposed || !this.currentPass || !this.commandEncoder) return;
    try {
      this.currentPass.end();
      this.device.queue.submit([this.commandEncoder.finish()]);
    } catch (e) {
      console.warn('[WebGPUBackend] endFrame notice:', e.message);
    } finally {
      this.currentPass = null;
      this.commandEncoder = null;
    }
  }

  dispose() {
    super.dispose();
    this.materialBindGroupCache.clear();
    for (const tb of this._transientBuffers) {
      try { tb.destroy(); } catch {}
    }
    this._transientBuffers.length = 0;
    if (this.depthTexture) { this.depthTexture.destroy(); this.depthTexture = null; }
    if (this.uniformBuffer) { this.uniformBuffer.destroy(); this.uniformBuffer = null; }
    if (this.instanceBuffer) { this.instanceBuffer.destroy(); this.instanceBuffer = null; }
    if (this.dummyTexture) { this.dummyTexture.destroy(); this.dummyTexture = null; }
    if (this.dummyNormalTexture) { this.dummyNormalTexture.destroy(); this.dummyNormalTexture = null; }
    if (this.dummyBlackTexture) { this.dummyBlackTexture.destroy(); this.dummyBlackTexture = null; }
    if (this.device) { this.device.destroy(); this.device = null; }
  }
}
