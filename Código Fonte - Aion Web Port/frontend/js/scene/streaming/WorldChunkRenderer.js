// frontend/js/scene/streaming/WorldChunkRenderer.js
// Frustum/VisArea culled chunk rendering, instanced static mesh batching, CSM shadow casters & local CryPhysics sync.

import { Mat4 } from '../Math3D.js';

export const worldChunkRendererMethods = {
  render(backend, viewProjMatrix, lighting, culler) {
    if (!backend || !viewProjMatrix) return 0;
    let drawCalls = 0;

    if (culler) {
      culler.beginFrame(viewProjMatrix, lighting?.cameraPos || [0, 0, 0], backend?.type === 'WebGPU');
    }

    // 1. Coarse terrain backdrop (for distant mountain silhouette), cut out under loaded detail tiles
    this._refreshCoarseCutout();
    if (this.coarseTerrain?.gpuMesh && this.coarseTerrain.gpuMesh.indexCount > 0) {
      backend.drawIndexed(
        this.coarseTerrain.gpuMesh,
        this.coarseTerrain.modelMatrix,
        viewProjMatrix,
        {
          ...lighting,
          specularStrength: 0.05,
          shininess: 12.0,
          unlitMode: 0.0,
          depthWrite: true,
          alphaTest: 0.0,
          opacity: 1.0,
          twoSided: false
        },
        this.terrainTextureGpu || null
      );
      drawCalls++;
    }

    // 2. High-detail seamless 128m terrain tiles (sorted front-to-back for Early-Z and Hi-Z occlusion)
    const camPos = lighting?.cameraPos || [0, 0, 0];
    const visibleTiles = this._visibleTilesScratch || (this._visibleTilesScratch = []);
    visibleTiles.length = 0;
    for (const tile of this.terrainTiles.values()) {
      const b = tile.bounds;
      if (culler && !culler.testAabbFrustum(b[0], b[1], b[2], b[3], b[4], b[5])) {
        continue;
      }
      const dx = (b[0] + b[3]) * 0.5 - camPos[0];
      const dz = (b[2] + b[5]) * 0.5 - camPos[2];
      tile._distSq = dx * dx + dz * dz;
      visibleTiles.push(tile);
    }
    visibleTiles.sort((a, b) => a._distSq - b._distSq);

    const tileLighting = {
      ...lighting,
      specularStrength: 0.08,
      shininess: 16.0,
      unlitMode: 0.0,
      depthWrite: true,
      alphaTest: 0.0,
      opacity: 1.0,
      twoSided: false
    };
    const detailBundles = this._detailBundles;
    const arrayBundle = this.terrainDetailArrayTex ? this._terrainDetailArrayBundle : null;
    for (let i = 0; i < visibleTiles.length; i++) {
      const tile = visibleTiles[i];
      const tileMatrix = Mat4.identity(tile.modelMatrix || (tile.modelMatrix = Mat4.create()));
      const ranges = tile.surfaceRanges;
      // Distant tiles show no detail (it fades out by 185m), so draw them in one call with their cover map.
      const tileCover = tile.coverTex || this.terrainTextureGpu || null;
      if (arrayBundle && tile.gpuMesh?.vertexStride === 48 && tile._distSq <= 288 * 288) {
        if (!tile._splatBundle || tile._splatBundle.detailArray !== arrayBundle.detailArray || tile._splatBundle.diffuse !== tileCover) {
          tile._splatBundle = {
            diffuse: tileCover,
            specular: this.terrainSurfaceLutTex || arrayBundle.specular || null,
            tintMask: tile.surfaceIdTex || null,
            detailArray: arrayBundle.detailArray,
            detailArrayScales: arrayBundle.detailArrayScales
          };
        }
        backend.drawIndexed(
          tile.gpuMesh,
          tileMatrix,
          viewProjMatrix,
          { ...tileLighting, shaderName: 'terrain_splat', envCubemap: this.envCubemapTex || tileLighting.envCubemap },
          tile._splatBundle
        );
        drawCalls++;
      } else if (detailBundles && ranges && ranges.length > 0 && tile._distSq <= 256 * 256) {
        for (let r = 0; r < ranges.length; r++) {
          const range = ranges[r];
          const baseBundle = detailBundles[range.surfaceId];
          const bundle = baseBundle ? (tile.coverTex ? { ...baseBundle, diffuse: tileCover } : baseBundle) : tileCover;
          backend.drawIndexed(tile.gpuMesh, tileMatrix, viewProjMatrix, tileLighting, bundle, range);
          drawCalls++;
        }
      } else {
        backend.drawIndexed(tile.gpuMesh, tileMatrix, viewProjMatrix, tileLighting, tileCover);
        drawCalls++;
      }
    }

    // 3. Frustum + VisArea/Portal + LOD cull all static brush & vegetation instances, batch by geomPath
    for (const batch of this._batchPools.values()) batch.count = 0;
    const visibleVisAreas = this._computeVisibleVisAreas(camPos, culler);
    this._lastVisibleVisAreas = visibleVisAreas;

    let renderedInstances = 0;
    const frameTok = (this._hizFrameToken = ((this._hizFrameToken || 0) + 1) | 0);
    const lodScale = Math.max(0.4, Math.min(2.5, Number(this.lodBias) || 1.0));
    const visibleChunks = this._visibleChunksScratch || (this._visibleChunksScratch = []);
    visibleChunks.length = 0;
    const occList = this._occluderScratch || (this._occluderScratch = []);
    occList.length = 0;
    const isAxisAligned3D = (mm, scaleApprox) => {
      if (!mm || mm.length < 11) return true;
      const sc = Math.max(0.001, Math.abs(scaleApprox || 1));
      const tol = 0.14 * sc;
      // Each basis column must align tightly with a single principal world axis (guards yaw, pitch, and roll)
      for (let col = 0; col < 3; col++) {
        const ax = Math.abs(mm[col * 4]);
        const ay = Math.abs(mm[col * 4 + 1]);
        const az = Math.abs(mm[col * 4 + 2]);
        const maxC = Math.max(ax, ay, az);
        if ((ax + ay + az - maxC) > tol) return false;
      }
      return true;
    };

    for (const chunkKey of this._activeChunkKeys) {
      const chunk = this.chunks.get(chunkKey);
      if (!chunk) continue;
      const cMinX = chunk.boundMinX ?? (chunk.minX - 96);
      const cMaxX = chunk.boundMaxX ?? (chunk.maxX + 96);
      const cMinZ = chunk.boundMinZ ?? (chunk.minZ - 96);
      const cMaxZ = chunk.boundMaxZ ?? (chunk.maxZ + 96);
      if (culler && !culler.testAabbFrustum(cMinX, -200, cMinZ, cMaxX, 2000, cMaxZ)) {
        continue;
      }
      visibleChunks.push(chunk);
      if (!culler) continue;
      const list = chunk.instances;
      for (let i = 0; i < list.length; i++) {
        const inst = list[i];
        if (inst.isCollisionOnly || inst.isVegetation) continue;
        const geom = this.geomCache.get(inst.geomPath);
        if (!geom || geom.status !== 'ready') continue;
        if (!inst.isOccluderOnly && !geom.gpuMesh) continue;
        if (!inst._boundsResolved && geom.localBounds) this._updateInstanceBoundsFromGeom(inst, geom.localBounds);
        if (!inst._boundsResolved) continue;
        if (inst._visAreaName && !visibleVisAreas.has(inst._visAreaName)) continue;
        const a = inst.aabb;
        const ex = a[3] - a[0], ey = a[4] - a[1], ez = a[5] - a[2];
        if (!isAxisAligned3D(inst.modelMatrix, inst.scaleApprox)) continue;
        if (!inst.isOccluderOnly) {
          const largeAxes = (ex >= 6.0 ? 1 : 0) + (ey >= 6.0 ? 1 : 0) + (ez >= 6.0 ? 1 : 0);
          if (largeAxes < 2 || Math.min(ex, ey, ez) < 2.2) continue;
          if (geom._canBeSolidOccluder === undefined) {
            const nonSolid = /arch|gate|bridge|fence|rail|window|door|stair|pillar|statue|fountain|canopy|gazebo|ruin|balustrade|tree|leaf/i.test(inst.geomPath || '');
            const mats = geom.gpuSubMaterials || [];
            let allOpaque = !nonSolid && mats.length > 0;
            for (let mi = 0; allOpaque && mi < mats.length; mi++) {
              const mt = mats[mi];
              if (mt && (mt.opacity < 0.995 || mt.additive || mt.isOpacityShift || mt.alphaTest > 0 || mt.unlit)) allOpaque = false;
            }
            geom._canBeSolidOccluder = allOpaque;
          }
          if (!geom._canBeSolidOccluder) continue;
        }
        const dx = (a[0] + a[3]) * 0.5 - camPos[0];
        const dy = (a[1] + a[4]) * 0.5 - camPos[1];
        const dz = (a[2] + a[5]) * 0.5 - camPos[2];
        const dSq = Math.max(1.0, dx * dx + dy * dy + dz * dz);
        const maxEffD = Math.min(culler.maxDrawDistance || 1400, (inst.maxDist || 1200) / lodScale);
        if (dSq > maxEffD * maxEffD) continue;
        if (!culler.testAabbFrustum(a[0], a[1], a[2], a[3], a[4], a[5])) continue;
        const surfArea = ex * ey + ey * ez + ex * ez;
        inst._occScore = (inst.isOccluderOnly ? surfArea * 2.0 : surfArea) / dSq;
        occList.push(inst);
      }
    }
    if (culler && occList.length > 0) {
      occList.sort((a, b) => b._occScore - a._occScore);
      const maxOcc = Math.min(64, occList.length);
      for (let i = 0; i < maxOcc; i++) {
        const inst = occList[i];
        const a = inst.aabb;
        const minExt = Math.min(a[3] - a[0], a[4] - a[1], a[5] - a[2]);
        const inset = inst.isOccluderOnly ? Math.min(0.25, minExt * 0.1) : Math.min(2.0, Math.max(0.5, minExt * 0.30));
        if (a[3] - a[0] > inset * 2.2 && a[4] - a[1] > inset * 2.2 && a[5] - a[2] > inset * 2.2) {
          if (culler.rasterizeOccluderAabb(a[0] + inset, a[1] + inset, a[2] + inset, a[3] - inset, a[4] - inset, a[5] - inset)) {
            inst._occRasterFrame = frameTok;
          }
        }
      }
    }

    for (let ci = 0; ci < visibleChunks.length; ci++) {
      const chunk = visibleChunks[ci];
      const list = chunk.instances;
      for (let i = 0; i < list.length; i++) {
        const inst = list[i];
        if (inst.isCollisionOnly || inst.isOccluderOnly) continue;
        const geom = this.geomCache.get(inst.geomPath);
        if (!geom || geom.status !== 'ready' || !geom.gpuMesh) continue;
        geom.lastUsedAt = ++this._lruTick;
        if (!inst._boundsResolved) this._updateInstanceBoundsFromGeom(inst, geom.localBounds);
        if (inst._visAreaName && !visibleVisAreas.has(inst._visAreaName)) continue;

        if (culler && inst._occRasterFrame !== frameTok) {
          const res = culler.testInstance(inst.aabb, inst.radius, (inst.maxDist || 1200) / lodScale);
          if (!res.visible) continue;
        } else if (culler) {
          culler.stats.totalTested++;
          culler.stats.visibleCount++;
        }

        let pool = this._batchPools.get(inst.geomPath);
        if (!pool) {
          pool = { count: 0, capacity: 32, matrices: new Float32Array(32 * 16) };
          this._batchPools.set(inst.geomPath, pool);
        }
        if (pool.count >= pool.capacity) {
          const nextCap = pool.capacity * 2;
          const nextBuf = new Float32Array(nextCap * 16);
          nextBuf.set(pool.matrices);
          pool.matrices = nextBuf;
          pool.capacity = nextCap;
        }
        pool.matrices.set(inst.modelMatrix, pool.count * 16);
        pool.count++;
        renderedInstances++;
      }
    }

    // 4. Submit GPU instanced batches per submesh (multi-submaterial CGF fidelity)
    let instancedBatches = 0;
    const transparentBatches = this._transparentBatchesScratch || (this._transparentBatchesScratch = []);
    transparentBatches.length = 0;

    const batchLight = this._batchLightingScratch || (this._batchLightingScratch = {});
    Object.assign(batchLight, lighting);
    batchLight.envCubemap = this.envCubemapTex || lighting.envCubemap;

    for (const [geomPath, pool] of this._batchPools.entries()) {
      if (pool.count === 0) continue;
      const geom = this.geomCache.get(geomPath);
      if (!geom?.gpuMesh) continue;
      const subs = geom.submeshes || [{ firstIndex: 0, indexCount: geom.gpuMesh.indexCount }];
      const subMats = geom.gpuSubMaterials || [{}];
      for (let s = 0; s < subs.length; s++) {
        const sm = subs[s];
        const mat = subMats[s] || subMats[0] || {};
        if (mat.opacity < 0.995 || mat.additive || mat.isOpacityShift) {
          transparentBatches.push({ gpuMesh: geom.gpuMesh, pool, sm, mat });
          continue;
        }
        batchLight.shaderName = mat.shaderName || 'Illum';
        batchLight.specularStrength = mat.specLevel ?? 0.3;
        batchLight.shininess = mat.specShininess ?? 36.0;
        batchLight.emissiveStrength = mat.selfIllum ?? 0.0;
        batchLight.unlitMode = mat.unlit ? 2.0 : 0.0;
        batchLight.depthWrite = true;
        batchLight.additive = false;
        batchLight.alphaTest = mat.alphaTest || 0.0;
        batchLight.opacity = mat.opacity ?? 1.0;
        batchLight.twoSided = mat.twoSided !== false;
        backend.drawMeshInstanced(
          geom.gpuMesh,
          pool.matrices,
          pool.count,
          viewProjMatrix,
          batchLight,
          mat.gpuMaterial || mat.gpuTexture || null,
          sm
        );
        drawCalls++;
        instancedBatches++;
      }
    }

    for (const tb of transparentBatches) {
      batchLight.shaderName = tb.mat.shaderName || 'Illum';
      batchLight.specularStrength = tb.mat.specLevel ?? 0.3;
      batchLight.shininess = tb.mat.specShininess ?? 36.0;
      batchLight.emissiveStrength = tb.mat.selfIllum ?? 0.0;
      batchLight.unlitMode = tb.mat.unlit ? 2.0 : 0.0;
      batchLight.depthWrite = false;
      batchLight.additive = Boolean(tb.mat.additive);
      batchLight.alphaTest = tb.mat.alphaTest || 0.0;
      batchLight.opacity = tb.mat.opacity ?? 0.85;
      batchLight.twoSided = tb.mat.twoSided !== false;
      backend.drawMeshInstanced(
        tb.gpuMesh,
        tb.pool.matrices,
        tb.pool.count,
        viewProjMatrix,
        batchLight,
        tb.mat.gpuMaterial || tb.mat.gpuTexture || null,
        tb.sm
      );
      drawCalls++;
      instancedBatches++;
    }

    // 5. Render authentic CryEngine World Water Plane from leveldata.xml WaterLevel with native bump/ripple maps & depth alpha
    if (this.waterPlane?.gpuMesh) {
      const waterBundle = this._waterMaterialBundle || {
        diffuse: this.waterRipplesTex || null,
        normal: this.waterBumpTex || null,
        waterTint: Array.isArray(this.levelWaterTint) ? this.levelWaterTint : [0.10, 0.35, 0.36],
        specularGain: 2.0,
        detailArrayScales: [0.35, 0.35]
      };
      backend.drawIndexed(
        this.waterPlane.gpuMesh,
        this.waterPlane.modelMatrix,
        viewProjMatrix,
        {
          ...lighting,
          shaderName: 'AION_Bg_Water',
          envCubemap: this.envCubemapTex || lighting.envCubemap,
          waterTint: waterBundle.waterTint,
          specularStrength: 0.92,
          shininess: 140.0,
          unlitMode: 0.0,
          depthWrite: false,
          additive: false,
          alphaTest: 0.0,
          opacity: 0.88,
          diffuseGain: 1.0,
          twoSided: true
        },
        waterBundle
      );
      drawCalls++;
    }

    this.stats.renderedInstances = renderedInstances;
    this.stats.instancedBatches = instancedBatches;
    this.stats.drawCalls = drawCalls;
    return drawCalls;
  },

  renderShadowCasters(backend, lightViewProjMatrix, lighting, maxDistMeters = 165.0) {
    if (!backend || !lightViewProjMatrix) return 0;
    let casts = 0;
    const camPos = lighting?.cameraPos || [0, 0, 0];
    const maxTileDistSq = maxDistMeters * maxDistMeters;

    for (const tile of this.terrainTiles.values()) {
      const b = tile.bounds;
      const dx = (b[0] + b[3]) * 0.5 - camPos[0];
      const dz = (b[2] + b[5]) * 0.5 - camPos[2];
      if (dx * dx + dz * dz > maxTileDistSq + 16384) continue;
      const tileMatrix = tile.modelMatrix || Mat4.identity(Mat4.create());
      backend.drawIndexed(tile.gpuMesh, tileMatrix, lightViewProjMatrix, lighting, null);
      casts++;
    }

    const isFarCascade = maxDistMeters > 60.0;
    for (const batch of this._batchPools.values()) batch.count = 0;
    for (const chunkKey of this._activeChunkKeys) {
      const chunk = this.chunks.get(chunkKey);
      if (!chunk) continue;
      const cxMid = (chunk.minX + chunk.maxX) * 0.5 - camPos[0];
      const czMid = (chunk.minZ + chunk.maxZ) * 0.5 - camPos[2];
      if (cxMid * cxMid + czMid * czMid > (maxDistMeters + this.chunkSize) ** 2) continue;

      for (let i = 0; i < chunk.instances.length; i++) {
        const inst = chunk.instances[i];
        if (inst.isCollisionOnly || inst.isOccluderOnly) continue;
        if (inst._visAreaName && !this._lastVisibleVisAreas?.has(inst._visAreaName)) continue;
        const rad = Number(inst.radius) || 6.0;
        if (isFarCascade && rad < 2.2) continue;
        const idx = inst.wx - camPos[0];
        const idz = inst.wz - camPos[2];
        const distSq = idx * idx + idz * idz;
        if (!isFarCascade && rad < 0.75 && distSq > 324.0) continue;
        const reach = maxDistMeters + rad + 12.0;
        if (distSq > reach * reach) continue;
        const geom = this.geomCache.get(inst.geomPath);
        if (!geom || geom.status !== 'ready' || !geom.gpuMesh) continue;
        const firstMat = geom.gpuSubMaterials?.[0];
        if (firstMat && (firstMat.unlit || firstMat.additive || (Number.isFinite(firstMat.opacity) && firstMat.opacity < 0.5))) continue;
        let pool = this._batchPools.get(inst.geomPath);
        if (!pool) {
          pool = { count: 0, capacity: 32, matrices: new Float32Array(32 * 16) };
          this._batchPools.set(inst.geomPath, pool);
        }
        if (pool.count >= pool.capacity) {
          const nextCap = pool.capacity * 2;
          const nextBuf = new Float32Array(nextCap * 16);
          nextBuf.set(pool.matrices);
          pool.matrices = nextBuf;
          pool.capacity = nextCap;
        }
        pool.matrices.set(inst.modelMatrix, pool.count * 16);
        pool.count++;
      }
    }

    for (const [geomPath, pool] of this._batchPools.entries()) {
      if (pool.count === 0) continue;
      const geom = this.geomCache.get(geomPath);
      if (!geom?.gpuMesh) continue;
      backend.drawMeshInstanced(geom.gpuMesh, pool.matrices, pool.count, lightViewProjMatrix, lighting, null);
      casts++;
    }
    return casts;
  },

  _buildVisAreaPortalLinks() {
    if (!Array.isArray(this._visAreas) || this._visAreas.length === 0) return;
    const rooms = this._visAreas.filter((v) => v && !v.isPortal && v.bounds);
    for (const p of this._visAreas) {
      if (!p || !p.isPortal || !p.bounds) continue;
      const pb = p.bounds;
      const linked = [];
      for (const r of rooms) {
        const rb = r.bounds;
        if (
          pb[3] + 10.0 >= rb[0] && pb[0] - 10.0 <= rb[3] &&
          pb[5] + 10.0 >= rb[2] && pb[2] - 10.0 <= rb[5] &&
          pb[4] + 6.0 >= rb[1] && pb[1] - 6.0 <= rb[4]
        ) {
          linked.push(r.name);
        }
      }
      p._linkedVisAreas = linked;
    }
  },

  _computeVisibleVisAreas(camPos = [0, 0, 0], culler = null) {
    const visible = new Set();
    if (!this._visAreas?.length) return visible;
    const curVa = this.getActiveVisArea(camPos, 1.5);
    this.activeVisArea = curVa;
    if (curVa?.name) visible.add(curVa.name);
    const cx = Number(camPos[0]) || 0;
    const cy = Number(camPos[1]) || 0;
    const cz = Number(camPos[2]) || 0;
    for (let i = 0; i < this._visAreas.length; i++) {
      const p = this._visAreas[i];
      if (!p || !p.isPortal || !p._linkedVisAreas?.length || !p.bounds) continue;
      const b = p.bounds;
      const px = (b[0] + b[3]) * 0.5;
      const py = (b[1] + b[4]) * 0.5;
      const pz = (b[2] + b[5]) * 0.5;
      const hDistSq = (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
      if (hDistSq > 42.0 * 42.0 || Math.abs(py - cy) > 18.0) continue;
      if (culler && !culler.testAabbFrustum(b[0] - 2, b[1] - 2, b[2] - 2, b[3] + 2, b[4] + 2, b[5] + 2)) {
        continue;
      }
      for (const nm of p._linkedVisAreas) visible.add(nm);
    }
    return visible;
  },

  isPointHiddenByVisArea(pos) {
    if (!this._visAreas?.length || !pos) return false;
    const va = this.getActiveVisArea(pos, 2.0);
    if (!va?.name) return false;
    return !(this._lastVisibleVisAreas && this._lastVisibleVisAreas.has(va.name));
  },

  getActiveVisArea(pos = [0, 0, 0], topPadY = 0.5) {
    if (!this._visAreas || this._visAreas.length === 0) return null;
    const x = Number(pos[0]) || 0;
    const y = Number(pos[1]) || 0;
    const z = Number(pos[2]) || 0;
    let best = null;
    let bestArea = Infinity;
    for (let i = 0; i < this._visAreas.length; i++) {
      const va = this._visAreas[i];
      if (!va || va.isPortal) continue;
      const b = va.bounds;
      if (b && (x < b[0] || x > b[3] || z < b[2] || z > b[5])) continue;
      if (y < (va.minY ?? -1e6) - 1.5 || y > (va.maxY ?? 1e6) + topPadY) continue;
      const poly = va.polygonXZ;
      if (!Array.isArray(poly) || poly.length < 3) continue;
      let inside = false;
      for (let a = 0, c = poly.length - 1; a < poly.length; c = a++) {
        const xi = poly[a][0], zi = poly[a][1];
        const xj = poly[c][0], zj = poly[c][1];
        if (((zi > z) !== (zj > z)) && (x < ((xj - xi) * (z - zi)) / ((zj - zi) || 1e-12) + xi)) {
          inside = !inside;
        }
      }
      if (inside) {
        const area = b ? Math.max(0.1, (b[3] - b[0]) * (b[5] - b[2])) : 1.0;
        if (area < bestArea) {
          bestArea = area;
          best = va;
        }
      }
    }
    return best;
  },

  updatePhysicsAround(worldPos = [0, 0, 0], options = {}) {
    if (!this.wasm || (typeof this.wasm.registerPhysicsTriMesh !== 'function' && typeof this.wasm.registerPhysicsEntityObb !== 'function')) {
      return { registered: 0, unregistered: 0 };
    }
    const wx = Number(worldPos[0]) || 0;
    const wy = Number(worldPos[1]) || 0;
    const wz = Number(worldPos[2]) || 0;
    const force = Boolean(options.force);
    const budgetMs = Number.isFinite(Number(options.budgetMs)) ? Math.max(0.5, Number(options.budgetMs)) : 6.0;
    const regRadius = Number.isFinite(Number(options.radius)) ? Math.max(16, Number(options.radius)) : 64.0;
    const unregRadius = regRadius + 20.0;
    const regRadiusSq = regRadius * regRadius;
    const unregRadiusSq = unregRadius * unregRadius;

    const loadedGeoms = this.stats?.loadedGeoms || 0;
    if (!force && !this._physHasPendingInRadius && this._lastPhysScanPos && this._lastPhysGeomCount === loadedGeoms) {
      const scanDist = Math.hypot(wx - this._lastPhysScanPos[0], wz - this._lastPhysScanPos[2]);
      if (scanDist < 1.0) return { registered: 0, unregistered: 0 };
    }
    this._lastPhysScanPos = [wx, wy, wz];
    this.lastPlayerPos = [wx, wy, wz];
    this._lastPhysGeomCount = loadedGeoms;
    this._physHasPendingInRadius = false;

    if (this.h32Path && this._h32Ready && this.wasm.buildTerrainRegionFromH32FromPak && this.wasm.module?._aion_phys_register_last_terrain) {
      const movedDist = this._physTerrainCenter
        ? Math.hypot(wx - this._physTerrainCenter[0], wz - this._physTerrainCenter[2])
        : Infinity;
      if (movedDist > 64.0) {
        this.wasm.buildTerrainRegionFromH32FromPak(this.h32Path, 193, this.mapWorldSize, 0.03125, wx, -wz, 384.0);
        this.wasm.module._aion_phys_register_last_terrain();
        this._physTerrainCenter = [wx, wy, wz];
      }
    }

    const s = this.chunkSize;
    const pcx = Math.floor(wx / s);
    const pcz = Math.floor(wz / s);
    const physRange = Math.max(this.physicsRadiusChunks, 2);
    let unregistered = 0;
    let registered = 0;

    const distToInst2dSq = (inst, px, pz) => {
      const b = inst?.aabb;
      if (b && b.length >= 6) {
        const dx = px < b[0] ? (b[0] - px) : (px > b[3] ? (px - b[3]) : 0);
        const dz = pz < b[2] ? (b[2] - pz) : (pz > b[5] ? (pz - b[5]) : 0);
        return dx * dx + dz * dz;
      }
      const m = inst?.modelMatrix;
      if (!m) return 0;
      const r = Math.max(0, Number(inst.radius) || 0);
      const d = Math.max(0, Math.hypot(m[12] - px, m[14] - pz) - r);
      return d * d;
    };

    for (const [key, list] of this._physChunkEntities.entries()) {
      const [cxStr, czStr] = key.split(',');
      const distCheb = Math.max(Math.abs(Number(cxStr) - pcx), Math.abs(Number(czStr) - pcz));
      if (distCheb > physRange + 1) {
        for (const rec of list) {
          this.wasm.unregisterPhysicsEntity?.(rec.entityId);
          if (rec.inst) rec.inst._physEntityId = -1;
          unregistered++;
        }
        this._physChunkEntities.delete(key);
        this._physRegisteredChunks.delete(key);
      } else if (list.length > 0) {
        let writeIdx = 0;
        for (let i = 0; i < list.length; i++) {
          const rec = list[i];
          if (rec.inst && distToInst2dSq(rec.inst, wx, wz) > unregRadiusSq) {
            this.wasm.unregisterPhysicsEntity?.(rec.entityId);
            rec.inst._physEntityId = -1;
            unregistered++;
          } else {
            list[writeIdx++] = rec;
          }
        }
        list.length = writeIdx;
        if (writeIdx === 0) {
          this._physChunkEntities.delete(key);
          this._physRegisteredChunks.delete(key);
        }
      }
    }

    const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const candidates = [];
    for (let dz = -physRange; dz <= physRange; dz++) {
      for (let dx = -physRange; dx <= physRange; dx++) {
        const key = `${pcx + dx},${pcz + dz}`;
        const chunk = this.chunks.get(key);
        if (!chunk) continue;
        for (let i = 0; i < chunk.instances.length; i++) {
          const inst = chunk.instances[i];
          if (!inst || inst.isVegetation || (Number.isFinite(inst._physEntityId) && inst._physEntityId >= 0)) continue;
          if (/occluder/i.test(inst.geomPath)) continue;
          const colRec = this.collisionGeomCache?.get?.(inst.geomPath) || null;
          const geom = this.geomCache.get(inst.geomPath);
          if (!colRec && (!geom || geom.status !== 'ready' || !geom.mesh)) continue;
          const lBounds = colRec?.localBounds || geom?.localBounds;
          if (!inst._boundsResolved && lBounds) {
            this._updateInstanceBoundsFromGeom(inst, lBounds);
          }
          const dSq = distToInst2dSq(inst, wx, wz);
          if (dSq > regRadiusSq) continue;
          const hasCol = Boolean(
            (colRec?.collisionVertices?.length >= 9 && colRec?.collisionIndices?.length >= 3) ||
            (geom?.mesh?.collisionVertices?.length >= 9 && geom?.mesh?.collisionIndices?.length >= 3) ||
            (geom?._fallbackColPos?.length >= 9 && geom?._fallbackColIdxs?.length >= 3) ||
            (geom?.mesh?.vertices?.length >= 24 && geom?.mesh?.indices?.length >= 3)
          );
          if (!hasCol) continue;
          candidates.push({ key, inst, geom, colRec, dSq, prio: inst.isCollisionOnly ? 0 : 1 });
        }
      }
    }
    candidates.sort((a, b) => (a.prio - b.prio) || (a.dSq - b.dSq));

    for (let ci = 0; ci < candidates.length; ci++) {
      const { key, inst, geom, colRec } = candidates[ci];
      if (/vis_?occluder|portal_?plane|trigger_?box|cam_?col|cam_?block|nocollid|windbox|sound_?area/i.test(inst.geomPath || '')) continue;
      let colVerts = colRec?.collisionVertices || geom?.mesh?.collisionVertices;
      let colIdxs = colRec?.collisionIndices || geom?.mesh?.collisionIndices;
      if (colRec) colRec.lastUsedAt = ++this._lruTick;
      if (!colVerts?.length || !colIdxs?.length) {
        if (geom._fallbackColPos?.length >= 9 && geom._fallbackColIdxs?.length >= 3) {
          colVerts = geom._fallbackColPos;
          colIdxs = geom._fallbackColIdxs;
        } else if (geom.mesh.vertices?.length >= 24 && geom.mesh.indices?.length >= 3) {
          const isSolidArch = /(?:structures\/|buildings|city\/|bu_|bridge|floor|road|stair|ground|rock|cliff|wall|gate|tower|pillar|arch|temple|sanctum|pandae|plaza|fence|railing|balustrade|fort|castle|house|ruin|statue|fountain|step)/i.test(inst.geomPath);
          const isNonSolidProp = /tree|vege|canopy|event_object|pavilion|lamp|lantern|flag|banner|curtain|wreath|light|water|vine|leaf|grass|flower|bush|deco|giftbox|prop|portal|trigger|fx_|effect|cam_col|nocollid|shadow|glow|fog|cloud|carpet|rug|cloth|rope|sunbeam|godray|decal|windbox|mist/i.test(inst.geomPath);
          if (isSolidArch && !isNonSolidProp) {
            const vc = Math.floor(geom.mesh.vertices.length / 8);
            const pos3 = new Float32Array(vc * 3);
            for (let vi = 0; vi < vc; vi++) {
              pos3[vi * 3] = geom.mesh.vertices[vi * 8];
              pos3[vi * 3 + 1] = geom.mesh.vertices[vi * 8 + 1];
              pos3[vi * 3 + 2] = geom.mesh.vertices[vi * 8 + 2];
            }
            geom._fallbackColPos = pos3;
            geom._fallbackColIdxs = geom.mesh.indices instanceof Uint32Array ? new Uint32Array(geom.mesh.indices) : Uint32Array.from(geom.mesh.indices);
            colVerts = geom._fallbackColPos;
            colIdxs = geom._fallbackColIdxs;
          }
        }
      }
      if (colVerts?.length >= 9 && colIdxs?.length >= 3) {
        const entId = this.wasm.registerPhysicsTriMesh?.(
          inst.geomPath,
          colVerts,
          colIdxs,
          inst.modelMatrix,
          -1
        ) ?? -1;
        if (entId >= 0) {
          inst._physEntityId = entId;
          let list = this._physChunkEntities.get(key);
          if (!list) {
            list = [];
            this._physChunkEntities.set(key, list);
          }
          list.push({ inst, entityId: entId, geomPath: inst.geomPath });
          this._physRegisteredChunks.add(key);
          registered++;
        }
      }
      const elapsed = ((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - t0;
      if (elapsed >= budgetMs) {
        this._physHasPendingInRadius = true;
        break;
      }
    }

    const physCount = this.wasm?.getPhysicsEntityCount?.();
    this.stats.physicsEntities = Number.isFinite(physCount) ? physCount : (this.stats.physicsEntities ?? 0);
    return { registered, unregistered };
  }

};
