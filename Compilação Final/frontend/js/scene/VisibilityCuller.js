// public/js/scene/VisibilityCuller.js
// High-Performance CPU Visibility Pipeline for Full-Map 3D Rendering:
//  - 6-Plane Gribb-Hartmann Frustum Culling (zero per-frame allocations)
//  - Screen-Space Angular Size & Distance LOD Selection
//  - 64x36 Software Hi-Z Depth Buffer Conservative Occlusion Culling

export class VisibilityCuller {
  constructor(options = {}) {
    this.hiZWidth = Number(options.hiZWidth) || 64;
    this.hiZHeight = Number(options.hiZHeight) || 36;
    this.hiZ = new Float32Array(this.hiZWidth * this.hiZHeight);
    this.planes = new Float32Array(24); // 6 planes * (a, b, c, d)
    this.viewProj = new Float32Array(16);
    this.cameraPos = [0, 0, 0];
    this.lod0Distance = Number(options.lod0Distance) || 180.0;
    this.lod1Distance = Number(options.lod1Distance) || 560.0;
    this.maxDrawDistance = Number(options.maxDrawDistance) || 1400.0;
    this.minScreenSizeFactor = Number(options.minScreenSizeFactor) || 0.0008;
    this.zeroToOneDepth = false;
    this._projScratch = { x0: 0, x1: 0, y0: 0, y1: 0, nearZ: 0, farZ: 1 };
    this._testResultScratch = { visible: true, lod: 0, reason: '' };
    this.stats = {
      totalTested: 0,
      frustumCulled: 0,
      occlusionCulled: 0,
      lodCulled: 0,
      visibleCount: 0,
      occludersRasterized: 0
    };
  }

  clearHiZ() {
    this.hiZ.fill(1.0);
    this.stats.occludersRasterized = 0;
  }

  beginFrame(viewProjMatrix, cameraPos = [0, 0, 0], zeroToOneDepth = false) {
    this.zeroToOneDepth = Boolean(zeroToOneDepth);
    if (viewProjMatrix) {
      this.viewProj.set(viewProjMatrix);
      this.extractFrustumPlanes(this.viewProj);
    }
    this.cameraPos[0] = Number(cameraPos[0]) || 0;
    this.cameraPos[1] = Number(cameraPos[1]) || 0;
    this.cameraPos[2] = Number(cameraPos[2]) || 0;
    this.hiZ.fill(1.0);
    this.stats.totalTested = 0;
    this.stats.frustumCulled = 0;
    this.stats.occlusionCulled = 0;
    this.stats.lodCulled = 0;
    this.stats.visibleCount = 0;
    this.stats.occludersRasterized = 0;
  }

  extractFrustumPlanes(m) {
    const p = this.planes;
    const setPlane = (idx, a, b, c, d) => {
      const len = Math.hypot(a, b, c) || 1.0;
      const inv = 1.0 / len;
      const base = idx * 4;
      p[base] = a * inv;
      p[base + 1] = b * inv;
      p[base + 2] = c * inv;
      p[base + 3] = d * inv;
    };
    // Column-major viewProj matrix: row_r = [m[r], m[4+r], m[8+r], m[12+r]]
    setPlane(0, m[3] + m[0], m[7] + m[4], m[11] + m[8], m[15] + m[12]);  // Left
    setPlane(1, m[3] - m[0], m[7] - m[4], m[11] - m[8], m[15] - m[12]);  // Right
    setPlane(2, m[3] + m[1], m[7] + m[5], m[11] + m[9], m[15] + m[13]);  // Bottom
    setPlane(3, m[3] - m[1], m[7] - m[5], m[11] - m[9], m[15] - m[13]);  // Top
    setPlane(4, m[3] + m[2], m[7] + m[6], m[11] + m[10], m[15] + m[14]); // Near
    setPlane(5, m[3] - m[2], m[7] - m[6], m[11] - m[10], m[15] - m[14]); // Far
  }

  testAabbFrustum(minX, minY, minZ, maxX, maxY, maxZ) {
    const p = this.planes;
    for (let i = 0; i < 6; i++) {
      const b = i * 4;
      const nx = p[b], ny = p[b + 1], nz = p[b + 2], d = p[b + 3];
      const px = nx >= 0 ? maxX : minX;
      const py = ny >= 0 ? maxY : minY;
      const pz = nz >= 0 ? maxZ : minZ;
      if (nx * px + ny * py + nz * pz + d < 0) {
        return false;
      }
    }
    return true;
  }

  testSphereFrustum(cx, cy, cz, radius) {
    const p = this.planes;
    for (let i = 0; i < 6; i++) {
      const b = i * 4;
      if (p[b] * cx + p[b + 1] * cy + p[b + 2] * cz + p[b + 3] < -radius) {
        return false;
      }
    }
    return true;
  }

  selectLod(distSq, radius = 2.0, maxDist = this.maxDrawDistance) {
    // Keep modular architectural pieces (walls, pillars, arches) visible across full draw sightline
    const effectiveMax = Math.min(maxDist, Math.max(240.0, radius * 160.0));
    if (distSq > effectiveMax * effectiveMax) return -1;
    const angularRatio = radius / Math.sqrt(Math.max(1.0, distSq));
    if (distSq > 10000.0 && angularRatio < this.minScreenSizeFactor) return -1;
    if (distSq <= this.lod0Distance * this.lod0Distance) return 0;
    if (distSq <= this.lod1Distance * this.lod1Distance) return 1;
    return 1;
  }

  _projectAabbToHiZ(minX, minY, minZ, maxX, maxY, maxZ) {
    const m = this.viewProj;
    let ndcMinX = Infinity, ndcMaxX = -Infinity;
    let ndcMinY = Infinity, ndcMaxY = -Infinity;
    let ndcMinZ = Infinity, ndcMaxZ = -Infinity;

    for (let c = 0; c < 8; c++) {
      const x = (c & 1) ? maxX : minX;
      const y = (c & 2) ? maxY : minY;
      const z = (c & 4) ? maxZ : minZ;
      const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
      if (cw <= 0.05) return null; // Straddles near plane -> treat conservatively as visible / skip occluder
      const invW = 1.0 / cw;
      const nx = (m[0] * x + m[4] * y + m[8] * z + m[12]) * invW;
      const ny = (m[1] * x + m[5] * y + m[9] * z + m[13]) * invW;
      const rawZ = (m[2] * x + m[6] * y + m[10] * z + m[14]) * invW;
      const nz = this.zeroToOneDepth ? rawZ : (0.5 + 0.5 * rawZ);
      if (nx < ndcMinX) ndcMinX = nx;
      if (nx > ndcMaxX) ndcMaxX = nx;
      if (ny < ndcMinY) ndcMinY = ny;
      if (ny > ndcMaxY) ndcMaxY = ny;
      if (nz < ndcMinZ) ndcMinZ = nz;
      if (nz > ndcMaxZ) ndcMaxZ = nz;
    }

    if (ndcMaxX < -1 || ndcMinX > 1 || ndcMaxY < -1 || ndcMinY > 1 || ndcMaxZ < 0 || ndcMinZ > 1) {
      return null;
    }

    const w = this.hiZWidth;
    const h = this.hiZHeight;
    const x0 = Math.max(0, Math.min(w - 1, Math.floor(((ndcMinX + 1.0) * 0.5) * w)));
    const x1 = Math.max(0, Math.min(w - 1, Math.floor(((ndcMaxX + 1.0) * 0.5) * w)));
    // NDC Y=+1 is top (row 0), Y=-1 is bottom (row h-1)
    const y0 = Math.max(0, Math.min(h - 1, Math.floor(((1.0 - ndcMaxY) * 0.5) * h)));
    const y1 = Math.max(0, Math.min(h - 1, Math.floor(((1.0 - ndcMinY) * 0.5) * h)));
    const ps = this._projScratch;
    ps.x0 = x0;
    ps.x1 = x1;
    ps.y0 = y0;
    ps.y1 = y1;
    ps.nearZ = Math.max(0.0, Math.min(1.0, ndcMinZ));
    ps.farZ = Math.max(0.0, Math.min(1.0, ndcMaxZ));
    return ps;
  }

  /**
   * Rasterizes a large opaque occluder's conservative back depth (farZ) across interior cells
   * so geometry strictly behind this occluder is rejected without false positives.
   */
  rasterizeOccluderAabb(minX, minY, minZ, maxX, maxY, maxZ) {
    const cx = this.cameraPos[0], cy = this.cameraPos[1], cz = this.cameraPos[2];
    if (cx >= minX && cx <= maxX && cy >= minY && cy <= maxY && cz >= minZ && cz <= maxZ) {
      return false;
    }
    const proj = this._projectAabbToHiZ(minX, minY, minZ, maxX, maxY, maxZ);
    if (!proj) return false;
    const w = this.hiZWidth;
    const occludeZ = proj.farZ;
    for (let y = proj.y0; y <= proj.y1; y++) {
      const row = y * w;
      for (let x = proj.x0; x <= proj.x1; x++) {
        if (occludeZ < this.hiZ[row + x]) {
          this.hiZ[row + x] = occludeZ;
        }
      }
    }
    this.stats.occludersRasterized++;
    return true;
  }

  isAabbOccluded(minX, minY, minZ, maxX, maxY, maxZ) {
    if (!this.stats.occludersRasterized) return false;
    const cx = this.cameraPos[0], cy = this.cameraPos[1], cz = this.cameraPos[2];
    if (cx >= minX - 1.0 && cx <= maxX + 1.0 &&
        cy >= minY - 1.0 && cy <= maxY + 1.0 &&
        cz >= minZ - 1.0 && cz <= maxZ + 1.0) {
      return false;
    }
    const proj = this._projectAabbToHiZ(minX, minY, minZ, maxX, maxY, maxZ);
    if (!proj) return false;

    const w = this.hiZWidth;
    const testZ = proj.nearZ;
    const eps = 0.0005;
    for (let y = proj.y0; y <= proj.y1; y++) {
      const row = y * w;
      for (let x = proj.x0; x <= proj.x1; x++) {
        if (testZ <= this.hiZ[row + x] + eps) {
          return false; // At least one covered Hi-Z cell is not behind an occluder
        }
      }
    }
    return true;
  }

  testInstance(aabb, radius = 2.0, maxDist = this.maxDrawDistance) {
    this.stats.totalTested++;
    const minX = aabb[0], minY = aabb[1], minZ = aabb[2];
    const maxX = aabb[3], maxY = aabb[4], maxZ = aabb[5];

    const out = this._testResultScratch;
    if (!this.testAabbFrustum(minX, minY, minZ, maxX, maxY, maxZ)) {
      this.stats.frustumCulled++;
      out.visible = false; out.lod = -1; out.reason = 'frustum';
      return out;
    }

    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const dx = cx - this.cameraPos[0];
    const dy = cy - this.cameraPos[1];
    const dz = cz - this.cameraPos[2];
    const distSq = dx * dx + dy * dy + dz * dz;

    const lod = this.selectLod(distSq, radius, maxDist);
    if (lod < 0) {
      this.stats.lodCulled++;
      out.visible = false; out.lod = -1; out.reason = 'lod';
      return out;
    }

    if (this.isAabbOccluded(minX, minY, minZ, maxX, maxY, maxZ)) {
      this.stats.occlusionCulled++;
      out.visible = false; out.lod = -1; out.reason = 'occlusion';
      return out;
    }

    this.stats.visibleCount++;
    out.visible = true; out.lod = lod; out.reason = '';
    return out;
  }

  getStats() {
    return { ...this.stats };
  }
}
