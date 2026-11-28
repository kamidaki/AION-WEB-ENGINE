// public/js/ral/ShadowCascadeHelper.js
// Computes texel-snapped 2-cascade Directional Orthographic Shadow Matrices (0..28m, 28..160m)
// for WebGPU (depth 0..1) and WebGL2 (depth -1..1).

function normalize3(v) {
  const x = Number(v?.[0]) || 0;
  const y = Number(v?.[1]) || 0;
  const z = Number(v?.[2]) || 0;
  const len = Math.hypot(x, y, z) || 1.0;
  return [x / len, y / len, z / len];
}

function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}

function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function buildLightViewMatrix(eye, target, upHint) {
  const f = normalize3([target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]]);
  let s = cross3(f, upHint);
  if (Math.hypot(s[0], s[1], s[2]) < 1e-4) {
    s = cross3(f, [1, 0, 0]);
  }
  s = normalize3(s);
  const u = cross3(s, f);
  // Column-major 4x4 lookAt matrix (right-handed camera looking along -Z in view space)
  return new Float32Array([
    s[0], u[0], -f[0], 0,
    s[1], u[1], -f[1], 0,
    s[2], u[2], -f[2], 0,
    -dot3(s, eye), -dot3(u, eye), dot3(f, eye), 1
  ]);
}

function buildOrthoMatrix(left, right, bottom, top, near, far, zeroToOneDepth) {
  const rl = 1.0 / (right - left);
  const tb = 1.0 / (top - bottom);
  const nf = 1.0 / (near - far);
  const m = new Float32Array(16);
  m[0] = 2.0 * rl;
  m[5] = 2.0 * tb;
  m[10] = zeroToOneDepth ? (1.0 * nf) : (2.0 * nf);
  m[12] = -(right + left) * rl;
  m[13] = -(top + bottom) * tb;
  m[14] = zeroToOneDepth ? (near * nf) : ((far + near) * nf);
  m[15] = 1.0;
  return m;
}

function multiplyMat4(a, b) {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    const b0 = b[col * 4];
    const b1 = b[col * 4 + 1];
    const b2 = b[col * 4 + 2];
    const b3 = b[col * 4 + 3];
    out[col * 4 + 0] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[col * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[col * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[col * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

/**
 * Builds 2 texel-snapped cascade view-projection matrices centered near camera along focusDir.
 */
export function computeCsmCascades({
  cameraPos = [0, 2, 0],
  focusDir = [0, 0, -1],
  sunDir = [0.45, 0.78, 0.42],
  splits = [28.0, 160.0],
  shadowResolution = 2048,
  zeroToOneDepth = true
} = {}) {
  const L = normalize3(sunDir);
  const fwd = normalize3([focusDir[0], 0, focusDir[2]]);
  const camX = Number(cameraPos[0]) || 0;
  const camY = Number(cameraPos[1]) || 0;
  const camZ = Number(cameraPos[2]) || 0;

  const s0 = Math.max(8, Number(splits[0]) || 28.0);
  const s1 = Math.max(s0 + 16, Number(splits[1]) || 160.0);
  const res = Math.max(256, Number(shadowResolution) || 2048);

  const cascadeConfigs = [
    { forwardOffset: s0 * 0.42, radius: s0 * 0.85, depthPull: 160.0, depthFar: 320.0 },
    { forwardOffset: s1 * 0.38, radius: s1 * 0.65, depthPull: 220.0, depthFar: 460.0 }
  ];

  const matrices = [];
  const texelSizes = [];

  for (const cfg of cascadeConfigs) {
    const cx = camX + fwd[0] * cfg.forwardOffset;
    const cy = camY;
    const cz = camZ + fwd[2] * cfg.forwardOffset;

    const upHint = Math.abs(L[1]) > 0.95 ? [0, 0, 1] : [0, 1, 0];
    const originEye = [cx + L[0] * cfg.depthPull, cy + L[1] * cfg.depthPull, cz + L[2] * cfg.depthPull];
    const lightView = buildLightViewMatrix(originEye, [cx, cy, cz], upHint);

    // Snap light-space center to exact shadow texel increments to prevent edge shimmer
    const worldDiameter = cfg.radius * 2.0;
    const texelSize = worldDiameter / res;
    texelSizes.push(texelSize);

    const lsX = lightView[0] * cx + lightView[4] * cy + lightView[8] * cz + lightView[12];
    const lsY = lightView[1] * cx + lightView[5] * cy + lightView[9] * cz + lightView[13];
    const snapX = Math.round(lsX / texelSize) * texelSize;
    const snapY = Math.round(lsY / texelSize) * texelSize;
    const dx = snapX - lsX;
    const dy = snapY - lsY;
    lightView[12] += dx;
    lightView[13] += dy;

    const ortho = buildOrthoMatrix(-cfg.radius, cfg.radius, -cfg.radius, cfg.radius, 1.0, cfg.depthFar, zeroToOneDepth);
    matrices.push(multiplyMat4(ortho, lightView));
  }

  return {
    splits: [s0, s1],
    matrices,
    texelSizes
  };
}
