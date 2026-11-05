// public/js/ral/WebGL1Backend.js
// WebGL 1.0 Legacy Compatibility Backend (GLSL ES 1.00)

import { IRenderBackend, BackendType } from './RAL.js';

const VS_GLSL1 = `
precision mediump float;

attribute vec3 aPosition;
attribute vec3 aNormal;
attribute vec2 aUV;

uniform mat4 uModel;
uniform mat4 uViewProj;

varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying vec2 vUV;

void main() {
  vec4 worldPos = uModel * vec4(aPosition, 1.0);
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(mat3(uModel[0].xyz, uModel[1].xyz, uModel[2].xyz) * aNormal);
  vUV = aUV;
  gl_Position = uViewProj * worldPos;
}
`;

const FS_GLSL1 = `
precision mediump float;

varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying vec2 vUV;

uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbientColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform sampler2D uSampler;
uniform bool uHasTexture;

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 L = normalize(uSunDir);

  // CryEngine 1 Outdoor Half-Lambert Wrap Lighting
  float NdotL = max(0.20, dot(N, L) * 0.80 + 0.20);
  vec3 diffuse = uSunColor * NdotL;
  vec3 ambient = uAmbientColor;

  vec4 texColor = vec4(0.78, 0.75, 0.68, 1.0);
  if (uHasTexture) {
    texColor = texture2D(uSampler, vUV);
  }

  vec3 litColor = (ambient + diffuse) * texColor.rgb;

  float dist = length(vWorldPos);
  float fogFactor = clamp(exp(-dist * uFogDensity), 0.0, 1.0);
  vec3 finalRgb = mix(uFogColor, litColor, fogFactor);

  gl_FragColor = vec4(finalRgb, texColor.a);
}
`;

export class WebGL1Backend extends IRenderBackend {
  constructor(canvas) {
    super(canvas);
    this.type = BackendType.WEBGL1;
    this.gl = null;
    this.program = null;
    this.uniforms = {};
    this.dummyTexture = null;
    this.allocatedBuffers = new Set();
    this.allocatedTextures = new Set();
  }

  async initialize() {
    this.gl = this.canvas.getContext('webgl', {
      alpha: false,
      depth: true,
      antialias: false
    }) || this.canvas.getContext('experimental-webgl');

    if (!this.gl) {
      throw new Error('WebGL 1 is not supported.');
    }

    const gl = this.gl;
    // Try to enable 32-bit index buffer extension if available
    this.uintExt = gl.getExtension('OES_element_index_uint');

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);

    this._createProgram();
    this._createDummyTexture();
  }

  _createProgram() {
    const gl = this.gl;
    const vs = gl.createShader(gl.VERTEX_SHADER);
    gl.shaderSource(vs, VS_GLSL1);
    gl.compileShader(vs);
    if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
      throw new Error('VS1 Error: ' + gl.getShaderInfoLog(vs));
    }

    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    gl.shaderSource(fs, FS_GLSL1);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      throw new Error('FS1 Error: ' + gl.getShaderInfoLog(fs));
    }

    this.program = gl.createProgram();
    gl.attachShader(this.program, vs);
    gl.attachShader(this.program, fs);
    gl.linkProgram(this.program);
    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) {
      throw new Error('Link Error: ' + gl.getProgramInfoLog(this.program));
    }

    gl.useProgram(this.program);
    this.uniforms = {
      uModel: gl.getUniformLocation(this.program, 'uModel'),
      uViewProj: gl.getUniformLocation(this.program, 'uViewProj'),
      uSunDir: gl.getUniformLocation(this.program, 'uSunDir'),
      uSunColor: gl.getUniformLocation(this.program, 'uSunColor'),
      uAmbientColor: gl.getUniformLocation(this.program, 'uAmbientColor'),
      uFogColor: gl.getUniformLocation(this.program, 'uFogColor'),
      uFogDensity: gl.getUniformLocation(this.program, 'uFogDensity'),
      uSampler: gl.getUniformLocation(this.program, 'uSampler'),
      uHasTexture: gl.getUniformLocation(this.program, 'uHasTexture')
    };

    this.attribs = {
      aPosition: gl.getAttribLocation(this.program, 'aPosition'),
      aNormal: gl.getAttribLocation(this.program, 'aNormal'),
      aUV: gl.getAttribLocation(this.program, 'aUV')
    };
  }

  _createDummyTexture() {
    const gl = this.gl;
    this.dummyTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.dummyTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
  }

  createBuffer(type, data, usage) {
    const gl = this.gl;
    const buffer = gl.createBuffer();
    const target = type === 'vertex' ? gl.ARRAY_BUFFER : gl.ELEMENT_ARRAY_BUFFER;
    gl.bindBuffer(target, buffer);
    gl.bufferData(target, data, gl.STATIC_DRAW);
    this.allocatedBuffers.add(buffer);
    return buffer;
  }

  createTexture(image) {
    const gl = this.gl;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    this.allocatedTextures.add(texture);
    return texture;
  }

  updateLiveTexture(image) {
    const gl = this.gl;
    if (!this.liveTexture) {
      this.liveTexture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.liveTexture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      this.liveTexWidth = image.width;
      this.liveTexHeight = image.height;
      this.allocatedTextures.add(this.liveTexture);
    } else {
      gl.bindTexture(gl.TEXTURE_2D, this.liveTexture);
      if (this.liveTexWidth === image.width && this.liveTexHeight === image.height) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, image);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        this.liveTexWidth = image.width;
        this.liveTexHeight = image.height;
      }
    }
    return this.liveTexture;
  }

  resize(width, height) {
    if (this.gl && !this.disposed) {
      this.gl.viewport(0, 0, width, height);
    }
  }

  deleteTexture(texture) {
    if (this.gl && texture && texture !== this.liveTexture) {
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

  drawIndexed(mesh, modelMatrix, viewProjMatrix, lighting, texture) {
    if (this.disposed || !this.gl) return;
    const gl = this.gl;

    gl.uniformMatrix4fv(this.uniforms.uModel, false, modelMatrix);
    gl.uniformMatrix4fv(this.uniforms.uViewProj, false, viewProjMatrix);
    gl.uniform3fv(this.uniforms.uSunDir, lighting.sunDir);
    gl.uniform3fv(this.uniforms.uSunColor, lighting.sunColor);
    gl.uniform3fv(this.uniforms.uAmbientColor, lighting.ambientColor);
    gl.uniform3fv(this.uniforms.uFogColor, lighting.fogColor);
    gl.uniform1f(this.uniforms.uFogDensity, lighting.fogDensity);

    gl.activeTexture(gl.TEXTURE0);
    if (texture) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(this.uniforms.uHasTexture, 1);
    } else {
      gl.bindTexture(gl.TEXTURE_2D, this.dummyTexture);
      gl.uniform1i(this.uniforms.uHasTexture, 0);
    }
    gl.uniform1i(this.uniforms.uSampler, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.gpuVertexBuffer);
    gl.enableVertexAttribArray(this.attribs.aPosition);
    gl.vertexAttribPointer(this.attribs.aPosition, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(this.attribs.aNormal);
    gl.vertexAttribPointer(this.attribs.aNormal, 3, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(this.attribs.aUV);
    gl.vertexAttribPointer(this.attribs.aUV, 2, gl.FLOAT, false, 32, 24);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.gpuIndexBuffer);
    const indexType = (mesh.indexType === 32 && this.uintExt) ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    gl.drawElements(gl.TRIANGLES, mesh.indexCount, indexType, 0);
  }

  endFrame() {}

  dispose() {
    super.dispose();
    if (!this.gl) return;
    const gl = this.gl;

    for (const b of this.allocatedBuffers) gl.deleteBuffer(b);
    for (const t of this.allocatedTextures) gl.deleteTexture(t);
    if (this.dummyTexture) gl.deleteTexture(this.dummyTexture);
    if (this.program) gl.deleteProgram(this.program);

    this.allocatedBuffers.clear();
    this.allocatedTextures.clear();
    this.gl = null;
  }
}
