// frontend/js/scene/streaming/StreamingResourcePool.js
// Spatial chunk partitioning, VRAM-budgeted geometry/texture LRU cache, async asset queue & preloading.

import { Mat4 } from '../Math3D.js';

export const streamingResourcePoolMethods = {
  _getOrCreateChunk(cx, cz) {
    const key = `${cx},${cz}`;
    let ch = this.chunks.get(key);
    if (!ch) {
      const s = this.chunkSize;
      ch = {
        key,
        cx,
        cz,
        minX: cx * s,
        maxX: (cx + 1) * s,
        minZ: cz * s,
        maxZ: (cz + 1) * s,
        boundMinX: cx * s - 96,
        boundMaxX: (cx + 1) * s + 96,
        boundMinZ: cz * s - 96,
        boundMaxZ: (cz + 1) * s + 96,
        instances: []
      };
      this.chunks.set(key, ch);
    }
    return ch;
  },

  _partitionStaticInstances(brushScene, objectsScene) {
    const s = this.chunkSize;
    let total = 0;

    if (brushScene?.instances?.length && Array.isArray(brushScene.geoms)) {
      for (let i = 0; i < brushScene.instances.length; i++) {
        const inst = brushScene.instances[i];
        if (!inst || (inst.eventMask && inst.eventMask !== 0)) continue;
        const geomPath = String(brushScene.geoms[inst.geomIndex] || '').replace(/\\/g, '/').toLowerCase();
        if (!geomPath || /bu_id_transform_shadow/i.test(geomPath)) continue;
        const isOccluderOnly = /occluder/i.test(geomPath);
        const isCollisionOnly = Boolean(
          !isOccluderOnly && (inst.isCollisionOnly || /(?:^|\/)(?:col_|nowalk_)|_col(?:_|\.)|collision_wall|walk_obstacle|nodraw|phys_proxy/i.test(geomPath))
        );
        const m = inst.modelMatrix;
        if (!m || m.length < 16) continue;
        const wx = m[12], wy = m[13], wz = m[14];
        const cx = Math.floor(wx / s);
        const cz = Math.floor(wz / s);
        const chunk = this._getOrCreateChunk(cx, cz);
        const scaleApprox = Math.max(
          Math.hypot(m[0], m[1], m[2]),
          Math.hypot(m[4], m[5], m[6]),
          Math.hypot(m[8], m[9], m[10]),
          0.1
        );
        chunk.instances.push({
          geomPath,
          modelMatrix: m,
          wx, wy, wz,
          scaleApprox,
          isCollisionOnly,
          isOccluderOnly,
          isVegetation: false,
          maxDist: 1200.0,
          aabb: new Float32Array([wx - 24 * scaleApprox, wy - 8 * scaleApprox, wz - 24 * scaleApprox, wx + 24 * scaleApprox, wy + 36 * scaleApprox, wz + 24 * scaleApprox]),
          radius: 28.0 * scaleApprox,
          _boundsResolved: false,
          _chunk: chunk,
          _visAreaName: null
        });
        total++;
      }
    }

    const vegFiles = Array.isArray(this.levelInfo?.vegetationFiles) ? this.levelInfo.vegetationFiles : [];
    if (objectsScene?.records?.length && vegFiles.length > 0) {
      const rec = objectsScene.records;
      const count = objectsScene.count || Math.floor(rec.length / 6);
      for (let i = 0; i < count; i++) {
        const b = i * 6;
        const vegIdx = Math.round(rec[b + 5]);
        const geomPath = vegFiles[vegIdx];
        if (!geomPath) continue;
        const wx = rec[b], wy = rec[b + 1], wz = rec[b + 2];
        const scale = rec[b + 3] || 1.0;
        const yawRad = rec[b + 4] || 0.0;
        const m = new Float32Array(16);
        Mat4.fromTranslationRotationScale(m, [wx, wy, wz], yawRad, [scale, scale, scale]);
        const cx = Math.floor(wx / s);
        const cz = Math.floor(wz / s);
        const chunk = this._getOrCreateChunk(cx, cz);
        chunk.instances.push({
          geomPath,
          modelMatrix: m,
          wx, wy, wz,
          scaleApprox: scale,
          isVegetation: true,
          maxDist: 650.0,
          aabb: new Float32Array([wx - 4, wy - 1, wz - 4, wx + 4, wy + 10, wz + 4]),
          radius: 6.0 * scale,
          _boundsResolved: false
        });
        total++;
      }
    }

    this.stats.totalStaticInstances = total;
  },


  _estimateTexBytes(desc) {
    if (!desc) return 0;
    if (desc.rgbaData?.byteLength) return desc.rgbaData.byteLength;
    if (desc.bcData?.byteLength) return desc.bcData.byteLength;
    if (Array.isArray(desc.mipLevels) && desc.mipLevels.length > 0) {
      let total = 0;
      for (const m of desc.mipLevels) total += m?.data?.byteLength || 0;
      if (total > 0) return total;
    }
    const w = Number(desc.width) || 0;
    const h = Number(desc.height) || 0;
    return w > 0 && h > 0 ? w * h * 4 : 0;
  },

  _resolveTexCacheKey(desc) {
    if (!desc) return null;
    if (typeof desc === 'string') return desc;
    const raw = desc.name || desc.path || desc.sourcePath || '';
    if (typeof raw === 'string' && raw.length > 0 && raw !== 'memory.dds') {
      return raw.replace(/\\/g, '/').toLowerCase();
    }
    return desc;
  },

  _uploadTexCached(desc) {
    if (!desc || !this.backend?.createRawTexture) return null;
    const key = this._resolveTexCacheKey(desc);
    const existing = this._texRefMap.get(key);
    if (existing) {
      existing.refCount++;
      this._recomputeTexVram();
      return existing.gpuTex;
    }
    const gpuTex = this.backend.createRawTexture(desc);
    if (!gpuTex) return null;
    const bytes = this._estimateTexBytes(desc);
    this._texRefMap.set(key, { gpuTex, refCount: 1, bytes });
    this._recomputeTexVram();
    return gpuTex;
  },

  _releaseTexDesc(descOrKey) {
    if (!descOrKey) return;
    const key = this._resolveTexCacheKey(descOrKey);
    const rec = this._texRefMap.get(key);
    if (!rec) return;
    rec.refCount = Math.max(0, rec.refCount - 1);
    if (rec.refCount === 0) {
      this._texRefMap.delete(key);
      this.backend?.deleteTexture?.(rec.gpuTex);
    }
    this._recomputeTexVram();
  },

  _recomputeTexVram() {
    let bytes = 0;
    for (const rec of this._texRefMap.values()) bytes += rec.bytes || 0;
    this.stats.textureVramBytes = bytes;
  },

  _recomputeGeomVram() {
    let bytes = 0;
    for (const entry of this.geomCache.values()) {
      if (entry.status === 'ready') bytes += entry.vramBytes || 0;
    }
    this.stats.geomVramBytes = bytes;
  },

  getTotalVramBytes() {
    let total = (this.stats.geomVramBytes || 0) + (this.stats.textureVramBytes || 0);
    for (const tile of this.terrainTiles.values()) {
      total += (tile.mesh?.vertices?.byteLength || 0) + (tile.mesh?.indices?.byteLength || 0);
    }
    if (this.coarseTerrain?.mesh) {
      total += (this.coarseTerrain.mesh.vertices?.byteLength || 0) + (this.coarseTerrain.mesh.indices?.byteLength || 0);
    }
    return total;
  },

  _adjustChunkGeomRefs(chunk, delta) {
    if (!chunk?.instances?.length) return;
    const seen = new Set();
    for (let i = 0; i < chunk.instances.length; i++) {
      const gp = chunk.instances[i].geomPath;
      if (!gp || seen.has(gp)) continue;
      seen.add(gp);
      const nextCount = Math.max(0, (this._geomRefCounts.get(gp) || 0) + delta);
      if (nextCount === 0) this._geomRefCounts.delete(gp);
      else this._geomRefCounts.set(gp, nextCount);
      const entry = this.geomCache.get(gp);
      if (entry) {
        entry.refCount = nextCount;
        if (delta > 0) entry.lastUsedAt = ++this._lruTick;
      }
    }
  },

  _ensureCollisionCache() {
    if (!this.collisionGeomCache) this.collisionGeomCache = new Map();
    if (!Number.isFinite(this.maxCollisionBytes)) this.maxCollisionBytes = 96 * 1024 * 1024;
    return this.collisionGeomCache;
  },

  _storeCollisionGeom(geomPath, colVerts, colIdxs, localBounds) {
    if (!geomPath || !(colVerts?.length >= 9) || !(colIdxs?.length >= 3)) return;
    const cache = this._ensureCollisionCache();
    const prev = cache.get(geomPath);
    const bytes = (colVerts.byteLength || colVerts.length * 4) + (colIdxs.byteLength || colIdxs.length * 4);
    cache.set(geomPath, {
      collisionVertices: colVerts,
      collisionIndices: colIdxs,
      localBounds: localBounds || null,
      bytes,
      lastUsedAt: ++this._lruTick
    });
    this._collisionCacheBytes = Math.max(0, (this._collisionCacheBytes || 0) - (prev?.bytes || 0)) + bytes;
    this.stats.collisionCacheBytes = this._collisionCacheBytes;
    const refPos = this.lastPlayerPos || this._lastPhysScanPos || null;
    if (this._collisionCacheBytes > this.maxCollisionBytes) {
      const s = this.chunkSize || 128;
      const cellKey = refPos ? `${Math.floor((Number(refPos[0]) || 0) / s)},${Math.floor((Number(refPos[2]) || 0) / s)}:${cache.size}` : `none:${cache.size}`;
      if (this._lastZeroColEvictKey !== cellKey) {
        const evicted = this.evictCollisionCacheLru(refPos, this.maxCollisionBytes);
        this._lastZeroColEvictKey = evicted === 0 ? cellKey : null;
      }
    }
  },

  _collectProtectedCollisionPaths(playerPos, protectRadius = 96.0) {
    const out = new Set();
    if (!playerPos || !this.chunks) return out;
    const px = Number(playerPos[0]) || 0;
    const pz = Number(playerPos[2]) || 0;
    const rSq = protectRadius * protectRadius;
    const s = this.chunkSize || 128;
    const rChunks = Math.ceil(protectRadius / s) + 1;
    const pcx = Math.floor(px / s);
    const pcz = Math.floor(pz / s);
    for (let dz = -rChunks; dz <= rChunks; dz++) {
      for (let dx = -rChunks; dx <= rChunks; dx++) {
        const ch = this.chunks.get(`${pcx + dx},${pcz + dz}`);
        if (!ch?.instances) continue;
        for (let i = 0; i < ch.instances.length; i++) {
          const inst = ch.instances[i];
          const b = inst.aabb;
          const ddx = b ? (px < b[0] ? b[0] - px : (px > b[3] ? px - b[3] : 0)) : (inst.wx - px);
          const ddz = b ? (pz < b[2] ? b[2] - pz : (pz > b[5] ? pz - b[5] : 0)) : (inst.wz - pz);
          if (ddx * ddx + ddz * ddz <= rSq) out.add(inst.geomPath);
        }
      }
    }
    return out;
  },

  _isGeomProtectedNearPlayer(geomPath, playerPos, protectRadius = 96.0) {
    return this._collectProtectedCollisionPaths(playerPos, protectRadius).has(geomPath);
  },

  evictCollisionCacheLru(playerPos = this.lastPlayerPos || this._lastPhysScanPos || null, maxBytes = this.maxCollisionBytes || (96 * 1024 * 1024)) {
    const cache = this._ensureCollisionCache();
    let total = 0;
    for (const rec of cache.values()) total += rec.bytes || 0;
    this._collisionCacheBytes = total;
    this.stats.collisionCacheBytes = total;
    if (total <= maxBytes) return 0;
    const protectedPaths = this._collectProtectedCollisionPaths(playerPos, 96.0);
    const victims = [];
    for (const [gp, rec] of cache.entries()) {
      if (protectedPaths.has(gp)) continue;
      victims.push({ gp, rec });
    }
    victims.sort((a, b) => (a.rec.lastUsedAt || 0) - (b.rec.lastUsedAt || 0));
    let evicted = 0;
    for (const v of victims) {
      if (total <= maxBytes) break;
      cache.delete(v.gp);
      total -= v.rec.bytes || 0;
      evicted++;
      for (const [chunkKey, list] of (this._physChunkEntities?.entries?.() || [])) {
        for (let i = list.length - 1; i >= 0; i--) {
          if (list[i].geomPath === v.gp) {
            this.wasm?.unregisterPhysicsEntity?.(list[i].entityId);
            if (list[i].inst) list[i].inst._physEntityId = -1;
            list.splice(i, 1);
          }
        }
        if (list.length === 0) {
          this._physChunkEntities.delete(chunkKey);
          this._physRegisteredChunks?.delete?.(chunkKey);
        }
      }
    }
    this._collisionCacheBytes = Math.max(0, total);
    this.stats.collisionCacheBytes = this._collisionCacheBytes;
    return evicted;
  },

  _releaseGeomEntry(geomPath, entry) {
    if (!entry) return;
    if (entry.gpuMesh) {
      this.backend?.deleteBuffer?.(entry.gpuMesh);
      entry.gpuMesh = null;
    }
    if (Array.isArray(entry.textureDescs)) {
      for (const desc of entry.textureDescs) {
        this._releaseTexDesc(desc);
      }
      entry.textureDescs = [];
    } else if (Array.isArray(entry.rawSubMaterials)) {
      const uniqueDescs = new Set();
      for (const mb of entry.rawSubMaterials) {
        if (mb?.diffuse) uniqueDescs.add(mb.diffuse);
        if (mb?.normal) uniqueDescs.add(mb.normal);
        if (mb?.specular) uniqueDescs.add(mb.specular);
        if (mb?.emissive) uniqueDescs.add(mb.emissive);
      }
      for (const desc of uniqueDescs) this._releaseTexDesc(desc);
    }
    const colRefPos = this.lastPlayerPos || this._lastPhysScanPos || null;
    const retainCol = Boolean(
      this.collisionGeomCache?.has(geomPath)
      && colRefPos
      && this._isGeomProtectedNearPlayer(geomPath, colRefPos, 96.0)
    );
    if (!retainCol) {
      for (const [chunkKey, list] of this._physChunkEntities.entries()) {
        for (let i = list.length - 1; i >= 0; i--) {
          if (list[i].geomPath === geomPath) {
            this.wasm?.unregisterPhysicsEntity?.(list[i].entityId);
            if (list[i].inst) list[i].inst._physEntityId = -1;
            list.splice(i, 1);
          }
        }
        if (list.length === 0) {
          this._physChunkEntities.delete(chunkKey);
          this._physRegisteredChunks.delete(chunkKey);
        }
      }
    }
    this.geomCache.delete(geomPath);
    this._queuedGeomSet.delete(geomPath);
    this._batchPools.delete(geomPath);
    this.stats.evictedGeoms = (this.stats.evictedGeoms || 0) + 1;
    this.stats.loadedGeoms = Math.max(0, (this.stats.loadedGeoms || 0) - 1);
    this.stats.physicsEntities = this.wasm?.getPhysicsEntityCount?.() || 0;
  },

  evictGeomCacheLru(maxBudgetBytes = this.vramBudgetBytes, options = {}) {
    const budget = Math.max(0, Number(maxBudgetBytes) || 0);
    let totalVram = this.getTotalVramBytes();
    if (totalVram <= budget) return 0;

    const activeGeomSet = new Set();
    for (const chunkKey of this._activeChunkKeys) {
      const chunk = this.chunks.get(chunkKey);
      if (!chunk) continue;
      for (let i = 0; i < chunk.instances.length; i++) {
        activeGeomSet.add(chunk.instances[i].geomPath);
      }
    }

    const candidates = [];
    for (const [geomPath, entry] of this.geomCache.entries()) {
      if (!entry || entry.status !== 'ready') continue;
      const rc = Number.isFinite(entry.refCount) ? entry.refCount : (this._geomRefCounts.get(geomPath) || 0);
      const isInActiveChunk = activeGeomSet.has(geomPath);
      if (options.onlyUnreferenced && rc > 0) continue;
      if (!options.forceEvictActive && isInActiveChunk && rc > 0) continue;
      candidates.push({
        geomPath,
        entry,
        refCount: rc,
        isInActiveChunk,
        lastUsedAt: Number.isFinite(entry.lastUsedAt) ? entry.lastUsedAt : 0
      });
    }

    // Strict LRU: evict refCount === 0 oldest entries first, then inactive retained entries by lastUsedAt.
    candidates.sort((a, b) => {
      const tierA = a.refCount <= 0 ? 0 : (a.isInActiveChunk ? 2 : 1);
      const tierB = b.refCount <= 0 ? 0 : (b.isInActiveChunk ? 2 : 1);
      if (tierA !== tierB) return tierA - tierB;
      return a.lastUsedAt - b.lastUsedAt;
    });

    let evicted = 0;
    for (const item of candidates) {
      if (totalVram <= budget) break;
      this._releaseGeomEntry(item.geomPath, item.entry);
      evicted++;
      this._recomputeGeomVram();
      totalVram = this.getTotalVramBytes();
    }
    return evicted;
  },

  _updateInstanceBoundsFromGeom(inst, localBounds) {
    if (!localBounds || inst._boundsResolved) return;
    const m = inst.modelMatrix;
    const lx0 = localBounds[0], ly0 = localBounds[1], lz0 = localBounds[2];
    const lx1 = localBounds[3], ly1 = localBounds[4], lz1 = localBounds[5];
    const lcx = (lx0 + lx1) * 0.5, lcy = (ly0 + ly1) * 0.5, lcz = (lz0 + lz1) * 0.5;
    const ex = Math.max(0.25, (lx1 - lx0) * 0.5);
    const ey = Math.max(0.25, (ly1 - ly0) * 0.5);
    const ez = Math.max(0.25, (lz1 - lz0) * 0.5);

    const wcx = m[0] * lcx + m[4] * lcy + m[8] * lcz + m[12];
    const wcy = m[1] * lcx + m[5] * lcy + m[9] * lcz + m[13];
    const wcz = m[2] * lcx + m[6] * lcy + m[10] * lcz + m[14];

    const wxExt = Math.abs(m[0]) * ex + Math.abs(m[4]) * ey + Math.abs(m[8]) * ez;
    const wyExt = Math.abs(m[1]) * ex + Math.abs(m[5]) * ey + Math.abs(m[9]) * ez;
    const wzExt = Math.abs(m[2]) * ex + Math.abs(m[6]) * ey + Math.abs(m[10]) * ez;

    inst.aabb[0] = wcx - wxExt;
    inst.aabb[1] = wcy - wyExt;
    inst.aabb[2] = wcz - wzExt;
    inst.aabb[3] = wcx + wxExt;
    inst.aabb[4] = wcy + wyExt;
    inst.aabb[5] = wcz + wzExt;
    inst.radius = Math.max(0.5, Math.hypot(wxExt, wyExt, wzExt));
    inst._boundsResolved = true;
    const ch = inst._chunk;
    if (ch) {
      if (inst.aabb[0] < ch.boundMinX) ch.boundMinX = inst.aabb[0];
      if (inst.aabb[3] > ch.boundMaxX) ch.boundMaxX = inst.aabb[3];
      if (inst.aabb[2] < ch.boundMinZ) ch.boundMinZ = inst.aabb[2];
      if (inst.aabb[5] > ch.boundMaxZ) ch.boundMaxZ = inst.aabb[5];
    }
    this._assignInstanceVisArea?.(inst);
  },

  _assignInstanceVisArea(inst) {
    if (!inst || inst.isVegetation || inst.isCollisionOnly || !this._visAreas?.length) return;
    const gp = inst.geomPath || '';
    // Exterior shells, towers, gates, bridges & terrain rocks always belong to the outdoor sector
    if (/(?:bankout|storeout|entrance|maindoor|foundation|rooftree|citystatue|streetgarden|bridge|gate|tower|exterior|wall_out|entrancerock)/i.test(gp)) {
      inst._visAreaName = null;
      return;
    }
    const a = inst.aabb;
    const cx = (a[0] + a[3]) * 0.5;
    const cy = (a[1] + a[4]) * 0.5;
    const cz = (a[2] + a[5]) * 0.5;
    const va = this.getActiveVisArea?.([cx, cy, cz], 6.0);
    if (va && a[4] <= (va.maxY ?? 1e6) + 10.0) {
      inst._visAreaName = va.name;
    } else {
      inst._visAreaName = null;
    }
  },


  async _streamGeomAssetAsync(geomPath, skipLocate = false) {
    const entry = this.geomCache.get(geomPath);
    if (!entry || entry.status !== 'loading') return;
    entry._started = true;
    this._inFlightGeoms++;
    try {
      if (!skipLocate) {
        await this.wasm.locateAndMountMissingPaks?.([geomPath]);
      }
      const mesh = await this.wasm.loadCgfFromPakAsync(geomPath, 0.01);
      const isOccluderOnly = /occluder/i.test(geomPath);
      const hasVisual = Boolean(!isOccluderOnly && mesh?.vertices?.length && mesh?.indices?.length && this.backend?.createBuffer);
      const hasCollision = Boolean(mesh?.collisionVertices?.length && mesh?.collisionIndices?.length);
      if (!mesh || (!hasVisual && !hasCollision && !(isOccluderOnly && mesh?.bounds))) {
        entry.status = 'failed';
        return;
      }
      entry.isOccluderOnly = isOccluderOnly;
      const subMats = hasVisual
        ? (typeof this.wasm.loadSubmeshMaterialsForMesh === 'function'
            ? await this.wasm.loadSubmeshMaterialsForMesh(mesh, null)
            : [await this.wasm.loadMaterialBundleForMesh(mesh, null, null)])
        : [];

      entry.mesh = mesh;
      entry.localBounds = mesh.bounds || [-2, 0, -2, 2, 4, 2];
      entry.rawSubMaterials = subMats;
      entry.status = 'upload_pending';
      this._uploadQueue.push({ kind: 'cgf', geomPath });
    } catch {
      entry.status = 'failed';
    } finally {
      this._inFlightGeoms = Math.max(0, this._inFlightGeoms - 1);
    }
  },

  async _flushPendingGeomQueue() {
    if (this._batchLocatePending || this._inFlightGeoms >= this.maxConcurrentLoads || this._pendingGeomQueue.length === 0) {
      return;
    }
    const slotsAvail = Math.max(1, this.maxConcurrentLoads - this._inFlightGeoms);
    const batch = [];
    while (batch.length < slotsAvail && this._pendingGeomQueue.length > 0) {
      const next = this._pendingGeomQueue.shift();
      if (!next) continue;
      this._queuedGeomSet.delete(next.geomPath);
      const entry = this.geomCache.get(next.geomPath);
      if (!entry || entry.status !== 'loading' || entry._started) continue;
      entry._started = true;
      batch.push(next.geomPath);
    }
    if (batch.length === 0) return;

    const lookahead = [];
    for (let i = 0; i < Math.min(20, this._pendingGeomQueue.length); i++) {
      lookahead.push(this._pendingGeomQueue[i].geomPath);
    }
    this._batchLocatePending = true;
    try {
      await this.wasm?.locateAndMountMissingPaks?.([...batch, ...lookahead]);
    } catch {} finally {
      this._batchLocatePending = false;
    }
    for (const gp of batch) {
      this._streamGeomAssetAsync(gp, true);
    }
  },

  async preloadNear(worldPos = [0, 0, 0], radiusMeters = 150, maxGeoms = 72) {
    if (!this.wasm || !this.backend?.createBuffer) return { loaded: 0 };
    const wx = Number(worldPos[0]) || 0;
    const wy = Number(worldPos[1]) || 0;
    const wz = Number(worldPos[2]) || 0;
    const s = this.chunkSize;
    const minCx = Math.floor((wx - radiusMeters) / s);
    const maxCx = Math.floor((wx + radiusMeters) / s);
    const minCz = Math.floor((wz - radiusMeters) / s);
    const maxCz = Math.floor((wz + radiusMeters) / s);

    const bestByGeom = new Map();
    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const chunk = this.chunks.get(`${cx},${cz}`);
        if (!chunk) continue;
        for (let i = 0; i < chunk.instances.length; i++) {
          const inst = chunk.instances[i];
          if (!inst?.geomPath || this.geomCache.has(inst.geomPath)) continue;
          const dist = Math.hypot(inst.wx - wx, inst.wy - wy, inst.wz - wz);
          if (dist > radiusMeters) continue;
          const isArch = /levels\/common\/.*(?:buildings|structures)/i.test(inst.geomPath);
          const isCommon = inst.geomPath.startsWith('levels/common/');
          const sortScore = inst.isCollisionOnly
            ? dist * 0.18
            : (isArch ? dist * 0.42 : (isCommon ? dist * 0.72 : dist));
          const prev = bestByGeom.get(inst.geomPath);
          if (!prev || sortScore < prev.sortScore) {
            bestByGeom.set(inst.geomPath, { geomPath: inst.geomPath, dist, sortScore });
          }
        }
      }
    }

    const targets = [...bestByGeom.values()]
      .sort((a, b) => a.sortScore - b.sortScore)
      .slice(0, Math.max(1, Number(maxGeoms) || 72))
      .map((x) => x.geomPath);
    if (targets.length === 0) return { loaded: 0 };

    for (const gp of targets) {
      this.geomCache.set(gp, {
        status: 'loading',
        _started: true,
        refCount: this._geomRefCounts.get(gp) || 0,
        lastUsedAt: ++this._lruTick,
        vramBytes: 0,
        textureDescs: []
      });
    }
    try {
      await this.wasm.locateAndMountMissingPaks?.(targets);
    } catch {}

    const loadedMeshes = new Map();
    const texRefs = new Set();
    const addTexRef = (r) => {
      const clean = String(r || '').trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
      if (!clean) return;
      texRefs.add(clean);
      if (clean.includes('/mesh/')) texRefs.add(clean.replace('/mesh/', '/texture/'));
    };

    for (let i = 0; i < targets.length; i += 8) {
      const slice = targets.slice(i, i + 8);
      await Promise.all(slice.map(async (gp) => {
        try {
          const isOcc = /occluder/i.test(gp);
          const mesh = await this.wasm.loadCgfFromPakAsync(gp, 0.01);
          const hasVisual = Boolean(!isOcc && mesh?.vertices?.length && mesh?.indices?.length);
          const hasCollision = Boolean(mesh?.collisionVertices?.length && mesh?.collisionIndices?.length);
          const hasBounds = Boolean(isOcc && Array.isArray(mesh?.bounds) && mesh.bounds.length >= 6);
          if (!mesh || (!hasVisual && !hasCollision && !hasBounds)) {
            this.geomCache.set(gp, { status: 'failed', _started: true, refCount: this._geomRefCounts.get(gp) || 0 });
            return;
          }
          loadedMeshes.set(gp, mesh);
          if (hasVisual) {
            const mtl = mesh.material || {};
            addTexRef(mtl.diffuseTex);
            addTexRef(mtl.normalTex);
            addTexRef(mtl.specularTex);
            addTexRef(mtl.emissiveTex);
            for (const sm of (mesh.submeshes || [])) {
              const m = sm.material || {};
              addTexRef(m.diffuseTex);
              addTexRef(m.normalTex);
              addTexRef(m.specularTex);
              addTexRef(m.emissiveTex);
            }
          }
        } catch {
          this.geomCache.set(gp, { status: 'failed', _started: true, refCount: this._geomRefCounts.get(gp) || 0 });
        }
      }));
    }

    if (texRefs.size > 0) {
      try {
        await this.wasm.locateAndMountMissingPaks?.([...texRefs]);
      } catch {}
    }

    const allDds = this.wasm.listEntries?.('.dds') || [];
    const loadedPairs = [...loadedMeshes.entries()];
    let uploaded = 0;
    for (let i = 0; i < loadedPairs.length; i += 8) {
      const slice = loadedPairs.slice(i, i + 8);
      await Promise.all(slice.map(async ([gp, mesh]) => {
        const entry = this.geomCache.get(gp);
        if (!entry) return;
        try {
          const isOcc = /occluder/i.test(gp);
          const hasVisual = Boolean(!isOcc && mesh?.vertices?.length && mesh?.indices?.length);
          const subMats = hasVisual
            ? (typeof this.wasm.loadSubmeshMaterialsForMesh === 'function'
                ? await this.wasm.loadSubmeshMaterialsForMesh(mesh, allDds)
                : [await this.wasm.loadMaterialBundleForMesh(mesh, null, allDds, true)])
            : [];
          entry.isOccluderOnly = isOcc;
          entry.mesh = mesh;
          entry.localBounds = mesh.bounds || [-2, 0, -2, 2, 4, 2];
          entry.rawSubMaterials = subMats;
          entry.status = 'upload_pending';
          this._uploadReadyGeom(gp, true);
          if (entry.status === 'ready') uploaded++;
        } catch {
          entry.status = 'failed';
        }
      }));
    }
    return { loaded: uploaded };
  },

  _uploadReadyGeom(geomPath, skipEvict = false) {
    const entry = this.geomCache.get(geomPath);
    if (!entry || entry.status !== 'upload_pending' || !entry.mesh) return;
    const mesh = entry.mesh;
    const isOccluderOnly = Boolean(entry.isOccluderOnly || /occluder/i.test(geomPath));
    const hasVisual = Boolean(!isOccluderOnly && mesh.vertices?.length && mesh.indices?.length && this.backend?.createBuffer);
    if (!hasVisual) {
      if (mesh.collisionVertices?.length >= 9 && mesh.collisionIndices?.length >= 3 && !isOccluderOnly) {
        this._storeCollisionGeom(geomPath, mesh.collisionVertices, mesh.collisionIndices, entry.localBounds);
      }
      entry.rawSubMaterials = null;
      entry.mesh = { vertices: null, vertices48: null, indices: null, collisionVertices: null, collisionIndices: null, bounds: mesh.bounds || null };
      entry.isOccluderOnly = isOccluderOnly;
      entry.gpuMesh = null;
      entry.submeshes = [];
      entry.gpuSubMaterials = [];
      entry.textureDescs = [];
      entry.vramBytes = 0;
      entry.refCount = this._geomRefCounts.get(geomPath) || 0;
      entry.lastUsedAt = ++this._lruTick;
      entry.status = 'ready';
      if (entry.localBounds && this._activeChunkKeys && this.chunks) {
        for (const ck of this._activeChunkKeys) {
          const ch = this.chunks.get(ck);
          if (!ch?.instances) continue;
          for (let i = 0; i < ch.instances.length; i++) {
            const inst = ch.instances[i];
            if (inst.geomPath === geomPath && !inst._boundsResolved) {
              this._updateInstanceBoundsFromGeom(inst, entry.localBounds);
            }
          }
        }
      }
      this._physHasPendingInRadius = true;
      this.stats.loadedGeoms++;
      return;
    }

    const use48 = Boolean(mesh.vertices48 && mesh.vertices48.byteLength > 0);
    const gpuMesh = {
      vertexCount: mesh.vertexCount,
      indexCount: mesh.indexCount,
      indexType: 32,
      vertexStride: use48 ? 48 : 32,
      gpuVertexBuffer: this.backend.createBuffer('vertex', use48 ? mesh.vertices48 : mesh.vertices, 'static'),
      gpuIndexBuffer: this.backend.createBuffer('index', mesh.indices, 'static')
    };
    const submeshes = (Array.isArray(mesh.submeshes) && mesh.submeshes.length > 0)
      ? mesh.submeshes
      : [{ firstIndex: 0, indexCount: mesh.indexCount, material: mesh.material || {} }];
    const textureDescs = [];
    const retainTex = (desc) => {
      const tex = this._uploadTexCached(desc);
      if (tex && desc) textureDescs.push(this._resolveTexCacheKey(desc));
      return tex;
    };
    const gpuSubMaterials = (entry.rawSubMaterials || []).map((mb, idx) => {
      const smMtl = submeshes[idx]?.material || mesh.material || {};
      const diffuse = retainTex(mb?.diffuse);
      const normal = retainTex(mb?.normal);
      const specular = retainTex(mb?.specular);
      const emissive = retainTex(mb?.emissive);
      const gpuMaterial = (diffuse || normal || specular || emissive)
        ? {
            diffuse,
            normal,
            specular,
            emissive,
            shaderName: smMtl.shaderName || mb?.shaderName || '',
            normalStrength: 0.85,
            emissiveStrength: smMtl.selfIllum || mb?.selfIllum || 0.0
          }
        : null;
      return {
        gpuMaterial,
        gpuTexture: diffuse,
        shaderName: smMtl.shaderName || mb?.shaderName || 'Illum',
        specLevel: mb?.specLevel ?? smMtl.specLevel ?? 0.3,
        specShininess: mb?.specShininess ?? smMtl.specShininess ?? 36.0,
        selfIllum: mb?.selfIllum ?? smMtl.selfIllum ?? 0.0,
        alphaTest: smMtl.alphaTest ?? mb?.alphaTest ?? 0.0,
        opacity: smMtl.opacity ?? mb?.opacity ?? 1.0,
        twoSided: smMtl.twoSided !== undefined ? smMtl.twoSided : true,
        additive: Boolean(smMtl.additive),
        isOpacityShift: /opacityshiftlayer/i.test(smMtl.shaderName || ''),
        unlit: /nolight|^sky\b/i.test(smMtl.shaderName || '')
      };
    });
    entry.gpuMesh = gpuMesh;
    entry.submeshes = submeshes;
    entry.gpuSubMaterials = gpuSubMaterials;
    entry.textureDescs = textureDescs;
    entry.vramBytes = ((use48 ? mesh.vertices48.byteLength : mesh.vertices?.byteLength) || 0) + (mesh.indices?.byteLength || 0);
    // Extract compact fallback collision geometry for solid architecture BEFORE releasing heavy CPU vertex arrays
    if ((!mesh.collisionVertices?.length || !mesh.collisionIndices?.length) && mesh.vertices?.length >= 24 && mesh.indices?.length >= 3) {
      const isSolidArch = /(?:structures\/|buildings|city\/|bu_|bridge|floor|road|stair|ground|rock|cliff|wall|gate|tower|pillar|arch|temple|sanctum|pandae|plaza|fence|railing|balustrade|fort|castle|house|ruin|statue|fountain|step)/i.test(geomPath);
      const isNonSolidProp = /tree|vege|canopy|event_object|pavilion|lamp|lantern|flag|banner|curtain|wreath|light|water|vine|leaf|grass|flower|bush|deco|giftbox|prop|portal|trigger|fx_|effect|cam_col|nocollid|shadow|glow|fog|cloud|carpet|rug|cloth|rope|sunbeam|godray|decal|windbox|mist/i.test(geomPath);
      if (isSolidArch && !isNonSolidProp) {
        const vc = Math.floor(mesh.vertices.length / 8);
        const pos3 = new Float32Array(vc * 3);
        for (let vi = 0; vi < vc; vi++) {
          pos3[vi * 3] = mesh.vertices[vi * 8];
          pos3[vi * 3 + 1] = mesh.vertices[vi * 8 + 1];
          pos3[vi * 3 + 2] = mesh.vertices[vi * 8 + 2];
        }
        entry._fallbackColPos = pos3;
        entry._fallbackColIdxs = mesh.indices instanceof Uint32Array ? new Uint32Array(mesh.indices) : Uint32Array.from(mesh.indices);
      }
    }
    // Release heavy CPU mesh reference after GPU upload without mutating shared _decodedCgfCache objects
    const nonSolidOcc = /arch|gate|bridge|fence|rail|window|door|stair|pillar|statue|fountain|canopy|gazebo|ruin|balustrade|tree|leaf/i.test(geomPath);
    entry._canBeSolidOccluder = !nonSolidOcc && gpuSubMaterials.length > 0 && gpuSubMaterials.every(
      (mt) => !mt || !(mt.opacity < 0.995 || mt.additive || mt.isOpacityShift || mt.alphaTest > 0 || mt.unlit)
    );
    entry.rawSubMaterials = null;
    const finalColV = mesh.collisionVertices?.length >= 9 ? mesh.collisionVertices : entry._fallbackColPos;
    const finalColI = mesh.collisionIndices?.length >= 3 ? mesh.collisionIndices : entry._fallbackColIdxs;
    if (finalColV?.length >= 9 && finalColI?.length >= 3) {
      this._storeCollisionGeom(geomPath, finalColV, finalColI, entry.localBounds);
      this._physHasPendingInRadius = true;
    }
    entry._fallbackColPos = null;
    entry._fallbackColIdxs = null;
    entry.mesh = {
      vertices: null,
      vertices48: null,
      indices: null,
      collisionVertices: null,
      collisionIndices: null,
      bounds: mesh.bounds || null
    };
    entry.refCount = this._geomRefCounts.get(geomPath) || 0;
    entry.lastUsedAt = ++this._lruTick;
    entry.status = 'ready';
    // Resolve exact transformed world AABBs for all active instances sharing this mesh immediately
    if (entry.localBounds && this._activeChunkKeys) {
      for (const ck of this._activeChunkKeys) {
        const ch = this.chunks?.get?.(ck);
        if (!ch?.instances) continue;
        for (let i = 0; i < ch.instances.length; i++) {
          const inst = ch.instances[i];
          if (inst.geomPath === geomPath && !inst._boundsResolved) {
            this._updateInstanceBoundsFromGeom(inst, entry.localBounds);
          }
        }
      }
    }
    this.stats.loadedGeoms++;
    this._recomputeGeomVram();
    if (!skipEvict && this.getTotalVramBytes() > this.vramBudgetBytes) {
      this.evictGeomCacheLru(this.vramBudgetBytes);
    }
  }

};
