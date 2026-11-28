// public/js/scene/Math3D.js
// 3D Matrix, Vector & World Picking Raycast Mathematics for CryEngine Viewport

export const Mat4 = {
  create() {
    const out = new Float32Array(16);
    out[0] = 1; out[5] = 1; out[10] = 1; out[15] = 1;
    return out;
  },

  identity(out) {
    out.fill(0);
    out[0] = 1; out[5] = 1; out[10] = 1; out[15] = 1;
    return out;
  },

  perspective(out, fovYRad, aspect, near, far, zeroToOneDepth = false) {
    const f = 1.0 / Math.tan(fovYRad / 2.0);
    const rangeInv = 1.0 / (near - far);

    out.fill(0);
    out[0] = f / aspect;
    out[5] = f;
    out[11] = -1.0;
    if (zeroToOneDepth) {
      // Right-handed [0, +1] NDC Z matching WebGPU & Direct3D9 D3DXMatrixPerspectiveFovRH
      out[10] = far * rangeInv;
      out[14] = near * far * rangeInv;
    } else {
      // Right-handed [-1, +1] NDC Z matching OpenGL / WebGL 2.0
      out[10] = (near + far) * rangeInv;
      out[14] = near * far * rangeInv * 2.0;
    }
    return out;
  },

  lookAt(out, eye, target, up) {
    const eyex = eye[0], eyey = eye[1], eyez = eye[2];
    const upx = up[0], upy = up[1], upz = up[2];
    const targetx = target[0], targety = targety_val(target), targetz = target[2];

    let z0 = eyex - targetx;
    let z1 = eyey - targety;
    let z2 = eyez - targetz;
    let len = Math.hypot(z0, z1, z2);
    if (len === 0) len = 1;
    z0 /= len; z1 /= len; z2 /= len;

    let x0 = upy * z2 - upz * z1;
    let x1 = upz * z0 - upx * z2;
    let x2 = upx * z1 - upy * z0;
    len = Math.hypot(x0, x1, x2);
    if (len === 0) len = 1;
    x0 /= len; x1 /= len; x2 /= len;

    const y0 = z1 * x2 - z2 * x1;
    const y1 = z2 * x0 - z0 * x2;
    const y2 = z0 * x1 - z1 * x0;

    out[0] = x0; out[1] = y0; out[2] = z0; out[3] = 0;
    out[4] = x1; out[5] = y1; out[6] = z1; out[7] = 0;
    out[8] = x2; out[9] = y2; out[10] = z2; out[11] = 0;
    out[12] = -(x0 * eyex + x1 * eyey + x2 * eyez);
    out[13] = -(y0 * eyex + y1 * eyey + y2 * eyez);
    out[14] = -(z0 * eyex + z1 * eyey + z2 * eyez);
    out[15] = 1;
    return out;
  },

  multiply(out, a, b) {
    const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
    const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
    const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

    let b0 = b[0], b1 = b[1], b2 = b[2], b3 = b[3];
    out[0] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
    out[1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
    out[2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
    out[3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

    b0 = b[4]; b1 = b[5]; b2 = b[6]; b3 = b[7];
    out[4] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
    out[5] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
    out[6] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
    out[7] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

    b0 = b[8]; b1 = b[9]; b2 = b[10]; b3 = b[11];
    out[8] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
    out[9] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
    out[10] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
    out[11] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

    b0 = b[12]; b1 = b[13]; b2 = b[14]; b3 = b[15];
    out[12] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
    out[13] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
    out[14] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
    out[15] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
    return out;
  },

  fromTranslationRotationScale(out, pos, rotY, scale) {
    const s = Math.sin(rotY);
    const c = Math.cos(rotY);

    out[0] = c * scale[0];
    out[1] = 0;
    out[2] = -s * scale[0];
    out[3] = 0;

    out[4] = 0;
    out[5] = scale[1];
    out[6] = 0;
    out[7] = 0;

    out[8] = s * scale[2];
    out[9] = 0;
    out[10] = c * scale[2];
    out[11] = 0;

    out[12] = pos[0];
    out[13] = pos[1];
    out[14] = pos[2];
    out[15] = 1;
    return out;
  },

  invert(out, a) {
    const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
    const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
    const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

    const b00 = a00 * a11 - a01 * a10;
    const b01 = a00 * a12 - a02 * a10;
    const b02 = a00 * a13 - a03 * a10;
    const b03 = a01 * a12 - a02 * a11;
    const b04 = a01 * a13 - a03 * a11;
    const b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30;
    const b07 = a20 * a32 - a22 * a30;
    const b08 = a20 * a33 - a23 * a30;
    const b09 = a21 * a32 - a22 * a31;
    const b10 = a21 * a33 - a23 * a31;
    const b11 = a22 * a33 - a23 * a32;

    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return null;
    det = 1.0 / det;

    out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
    out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
    out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
    out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
    out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
    out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
    out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
    out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
    out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return out;
  },

  transformVec4(out, m, x, y, z, w) {
    out[0] = m[0] * x + m[4] * y + m[8] * z + m[12] * w;
    out[1] = m[1] * x + m[5] * y + m[9] * z + m[13] * w;
    out[2] = m[2] * x + m[6] * y + m[10] * z + m[14] * w;
    out[3] = m[3] * x + m[7] * y + m[11] * z + m[15] * w;
    return out;
  },

  /**
   * Unprojects 2D screen coordinates or NDC coordinates into a 3D world-space ray
   * matching Game.dll's CCamera::Unproject / 3D world picking routine (0x18016e5d0 -> 0x180182950).
   */
  unprojectRay(arg0, arg1, arg2, arg3, arg4, arg5, arg6) {
    let ndcX, ndcY, viewProjMatrix, cameraEye, zeroToOneDepth = false;
    if (arg2 && typeof arg2 === 'object' && arg2.length === 16) {
      ndcX = arg0;
      ndcY = arg1;
      viewProjMatrix = arg2;
      if (typeof arg3 === 'boolean') {
        cameraEye = null;
        zeroToOneDepth = arg3;
      } else {
        cameraEye = arg3;
        zeroToOneDepth = Boolean(arg4);
      }
    } else {
      ndcX = (2.0 * arg0) / Math.max(1, arg2) - 1.0;
      ndcY = 1.0 - (2.0 * arg1) / Math.max(1, arg3);
      viewProjMatrix = arg4;
      if (typeof arg5 === 'boolean') {
        cameraEye = null;
        zeroToOneDepth = arg5;
      } else {
        cameraEye = arg5;
        zeroToOneDepth = Boolean(arg6);
      }
    }

    if (!viewProjMatrix) return null;
    const invVP = new Float32Array(16);
    if (!Mat4.invert(invVP, viewProjMatrix)) {
      return null;
    }

    const nearVec = new Float32Array(4);
    const farVec = new Float32Array(4);
    const nearNdcZ = zeroToOneDepth ? 0.0 : -1.0;
    Mat4.transformVec4(nearVec, invVP, ndcX, ndcY, nearNdcZ, 1.0);
    Mat4.transformVec4(farVec, invVP, ndcX, ndcY, 1.0, 1.0);

    const invNearW = nearVec[3] !== 0 ? 1.0 / nearVec[3] : 1.0;
    const invFarW = farVec[3] !== 0 ? 1.0 / farVec[3] : 1.0;

    const nearWorld = [nearVec[0] * invNearW, nearVec[1] * invNearW, nearVec[2] * invNearW];
    const farWorld = [farVec[0] * invFarW, farVec[1] * invFarW, farVec[2] * invFarW];

    const origin = cameraEye ? [cameraEye[0], cameraEye[1], cameraEye[2]] : nearWorld;
    let dx = farWorld[0] - origin[0];
    let dy = farWorld[1] - origin[1];
    let dz = farWorld[2] - origin[2];
    const len = Math.hypot(dx, dy, dz) || 1.0;
    dx /= len; dy /= len; dz /= len;

    const dir = [dx, dy, dz];
    return {
      origin,
      dir,
      direction: dir,
      ndc: [ndcX, ndcY]
    };
  },

  intersectRaySphere(origin, direction, center, radius) {
    const ocX = origin[0] - center[0];
    const ocY = origin[1] - center[1];
    const ocZ = origin[2] - center[2];
    const b = ocX * direction[0] + ocY * direction[1] + ocZ * direction[2];
    const c = ocX * ocX + ocY * ocY + ocZ * ocZ - radius * radius;
    const disc = b * b - c;
    if (disc < 0) return null;
    const sqrtDisc = Math.sqrt(disc);
    const t0 = -b - sqrtDisc;
    const t1 = -b + sqrtDisc;
    const t = t0 >= 0 ? t0 : (t1 >= 0 ? t1 : -1);
    if (t < 0) return null;
    return t;
  }
};

function targety_val(target) {
  return target[1];
}
