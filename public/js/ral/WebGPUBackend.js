// public/js/ral/WebGPUBackend.js
// Native WebGPU Backend with WGSL Shaders and Reverse-Z Depth Support

import { IRenderBackend, BackendType } from './RAL.js';

const WGSL_SHADER = /* wgsl */ `
struct Uniforms {
  viewProjMatrix: mat4x4<f32>,
  modelMatrix: mat4x4<f32>,
  sunDir: vec4<f32>,
  sunColor: vec4<f32>,
  ambientColor: vec4<f32>,
  fogColor: vec4<f32>,
  params: vec4<f32> // x: fogDensity, y: hasTexture, z: pad, w: pad
};

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var s_sampler: sampler;
@group(0) @binding(2) var t_diffuse: texture_2d<f32>;

struct VertexInput {
  @location(0) position: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>
};

struct VertexOutput {
  @builtin(position) clipPosition: vec4<f32>,
  @location(0) worldNormal: vec3<f32>,
  @location(1) uv: vec2<f32>,
  @location(2) worldPos: vec3<f32>
};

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

@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
  let N = normalize(in.worldNormal);
  let L = normalize(u.sunDir.xyz);
  
  // CryEngine 1 Outdoor Half-Lambert Wrap Lighting
  let NdotL = max(0.20, dot(N, L) * 0.80 + 0.20);
  let diffuse = u.sunColor.rgb * NdotL;
  let ambient = u.ambientColor.rgb;
  
  var texColor = vec4<f32>(0.78, 0.75, 0.68, 1.0);
  if (u.params.y > 0.5) {
    texColor = textureSample(t_diffuse, s_sampler, in.uv);
  }
  
  let litColor = (ambient + diffuse) * texColor.rgb;
  
  // CryEngine Atmospheric Distance Fog (Natural haze)
  let dist = length(in.worldPos);
  let fogFactor = clamp(exp(-dist * u.params.x), 0.0, 1.0);
  let finalRgb = mix(u.fogColor.rgb, litColor, fogFactor);
  
  return vec4<f32>(finalRgb, texColor.a);
}
`;

export class WebGPUBackend extends IRenderBackend {
  constructor(canvas) {
    super(canvas);
    this.type = BackendType.WEBGPU;
    this.context = null;
    this.device = null;
    this.pipeline = null;
    this.depthTexture = null;
    this.depthView = null;
    this.defaultSampler = null;
    this.dummyTexture = null;
    this.uniformBuffer = null;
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

    this.device = await adapter.requestDevice();
    this.context = this.canvas.getContext('webgpu');
    if (!this.context) {
      throw new Error('Canvas does not support WebGPU context (context returned null).');
    }
    this.format = navigator.gpu.getPreferredCanvasFormat();

    this.context.configure({
      device: this.device,
      format: this.format,
      alphaMode: 'opaque'
    });

    this._createDepthTexture();
    this._createPipeline();
    this._createDummyTexture();

    this.defaultSampler = this.device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      mipmapFilter: 'linear',
      addressModeU: 'repeat',
      addressModeV: 'repeat'
    });

    // 256-byte aligned uniform buffer
    this.uniformBuffer = this.device.createBuffer({
      size: 256,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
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

    this.pipeline = this.device.createRenderPipeline({
      layout: 'auto',
      vertex: {
        module: shaderModule,
        entryPoint: 'vs_main',
        buffers: [
          // Vertex buffer 0: pos (vec3), norm (vec3), uv (vec2) -> 32 bytes stride
          {
            arrayStride: 32,
            attributes: [
              { shaderLocation: 0, offset: 0, format: 'float32x3' },
              { shaderLocation: 1, offset: 12, format: 'float32x3' },
              { shaderLocation: 2, offset: 24, format: 'float32x2' }
            ]
          }
        ]
      },
      fragment: {
        module: shaderModule,
        entryPoint: 'fs_main',
        targets: [{ format: this.format }]
      },
      primitive: {
        topology: 'triangle-list',
        cullMode: 'none'
      },
      depthStencil: {
        depthWriteEnabled: true,
        depthCompare: 'less',
        format: 'depth24plus'
      }
    });
  }

  _createDummyTexture() {
    this.dummyTexture = this.device.createTexture({
      size: [1, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
    });
    const whitePixel = new Uint8Array([255, 255, 255, 255]);
    this.device.queue.writeTexture(
      { texture: this.dummyTexture },
      whitePixel,
      { bytesPerRow: 4 },
      [1, 1]
    );
  }

  createBuffer(type, data, usage) {
    let gpuUsage = GPUBufferUsage.COPY_DST;
    if (type === 'vertex') gpuUsage |= GPUBufferUsage.VERTEX;
    if (type === 'index') gpuUsage |= GPUBufferUsage.INDEX;

    const buffer = this.device.createBuffer({
      size: Math.max(16, (data.byteLength + 3) & ~3),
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
    return buffer;
  }

  createTexture(image) {
    const texture = this.device.createTexture({
      size: [image.width, image.height, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
    });

    this.device.queue.copyExternalImageToTexture(
      { source: image },
      { texture: texture },
      [image.width, image.height]
    );

    return texture;
  }

  updateLiveTexture(image) {
    const w = image.width;
    const h = image.height;
    if (!this.liveTexture || this.liveTextureWidth !== w || this.liveTextureHeight !== h) {
      if (this.liveTexture) {
        try { this.liveTexture.destroy(); } catch {}
      }
      this.liveTexture = this.device.createTexture({
        size: [w, h, 1],
        format: 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
      });
      this.liveTextureWidth = w;
      this.liveTextureHeight = h;
    }

    this.device.queue.copyExternalImageToTexture(
      { source: image },
      { texture: this.liveTexture },
      [w, h]
    );

    return this.liveTexture;
  }

  deleteTexture(texture) {
    if (texture && texture !== this.liveTexture) {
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
    } catch (e) {
      console.warn('[WebGPUBackend] beginFrame notice:', e.message);
      this.currentPass = null;
    }
  }

  drawIndexed(mesh, modelMatrix, viewProjMatrix, lighting, texture) {
    if (this.disposed || !this.currentPass) return;

    // Pack Uniform Buffer data (256 bytes)
    const uData = new Float32Array(64);
    uData.set(viewProjMatrix, 0); // 16 floats (0-15)
    uData.set(modelMatrix, 16);    // 16 floats (16-31)
    
    // sunDir
    uData[32] = lighting.sunDir[0];
    uData[33] = lighting.sunDir[1];
    uData[34] = lighting.sunDir[2];
    uData[35] = 0.0;

    // sunColor
    uData[36] = lighting.sunColor[0];
    uData[37] = lighting.sunColor[1];
    uData[38] = lighting.sunColor[2];
    uData[39] = 1.0;

    // ambientColor
    uData[40] = lighting.ambientColor[0];
    uData[41] = lighting.ambientColor[1];
    uData[42] = lighting.ambientColor[2];
    uData[43] = 1.0;

    // fogColor
    uData[44] = lighting.fogColor[0];
    uData[45] = lighting.fogColor[1];
    uData[46] = lighting.fogColor[2];
    uData[47] = 1.0;

    // params (x: fogDensity, y: hasTexture)
    uData[48] = lighting.fogDensity;
    uData[49] = texture ? 1.0 : 0.0;
    uData[50] = 0.0;
    uData[51] = 0.0;

    this.device.queue.writeBuffer(this.uniformBuffer, 0, uData);

    const bindGroup = this.device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 1, resource: this.defaultSampler },
        { binding: 2, resource: texture ? texture.createView() : this.dummyTexture.createView() }
      ]
    });

    this.currentPass.setBindGroup(0, bindGroup);
    this.currentPass.setVertexBuffer(0, mesh.gpuVertexBuffer);
    this.currentPass.setIndexBuffer(mesh.gpuIndexBuffer, mesh.indexType === 32 ? 'uint32' : 'uint16');
    this.currentPass.drawIndexed(mesh.indexCount);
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
    if (this.liveTexture) {
      try { this.liveTexture.destroy(); } catch {}
      this.liveTexture = null;
    }
    if (this.depthTexture) {
      this.depthTexture.destroy();
      this.depthTexture = null;
    }
    if (this.uniformBuffer) {
      this.uniformBuffer.destroy();
      this.uniformBuffer = null;
    }
    if (this.dummyTexture) {
      this.dummyTexture.destroy();
      this.dummyTexture = null;
    }
    if (this.device) {
      this.device.destroy();
      this.device = null;
    }
  }
}
