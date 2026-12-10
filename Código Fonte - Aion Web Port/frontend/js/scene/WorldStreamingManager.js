// frontend/js/scene/WorldStreamingManager.js
// World Chunk & Terrain Streaming Facade — delegates terrain tiles, VRAM resource pool, and chunk rendering to scene/streaming/*.

import {
  resampleRgba,
  normalizeDetailRgba,
  groupTrianglesBySurface,
  terrainTileBuilderMethods
} from './streaming/TerrainTileBuilder.js';
import { streamingResourcePoolMethods } from './streaming/StreamingResourcePool.js';
import { worldChunkRendererMethods } from './streaming/WorldChunkRenderer.js';

export class WorldStreamingManager {
  constructor(options = {}) {
    this.wasm = options.wasmClient || null;
    this.backend = options.backend || null;
    this.preloadManager = options.preloadManager || this.wasm?.preloadManager || null;
    this.levelName = String(options.levelName || '').toLowerCase();
    this.levelInfo = options.levelInfo || { mapWorldSize: 3072.0, waterLevel: 0, vegetationFiles: [] };
    this.mapWorldSize = Number(this.levelInfo?.mapWorldSize) || 3072.0;
    this.h32Path = options.h32Path || (this.levelName ? `levels/${this.levelName}/terrain/land_map.h32` : null);
    this.coverTextureDesc = options.coverTexture || null;
    this.chunkSize = Number(options.chunkSize) || 128.0;
    this.activeRadiusChunks = Number(options.activeRadiusChunks) || 3;
    this.evictRadiusChunks = Math.max(this.activeRadiusChunks + 2, Number(options.evictRadiusChunks) || 5);
    this.physicsRadiusChunks = Math.max(1, Number(options.physicsRadiusChunks) || 1);
    this.terrainTileVerts = Number(options.terrainTileVerts) || 33;
    this.frameBudgetMs = Number(options.frameBudgetMs) || 5.5;
    this.maxConcurrentLoads = Number(options.maxConcurrentLoads) || 6;
    const optBudgetMb = Number(options.vramBudgetMb);
    this.vramBudgetBytes = Number.isFinite(Number(options.vramBudgetBytes))
      ? Math.max(0, Number(options.vramBudgetBytes))
      : ((Number.isFinite(optBudgetMb) && optBudgetMb > 0 ? Math.min(optBudgetMb, 384) : 384) * 1024 * 1024);

    this.chunks = new Map(); // "cx,cz" -> { cx, cz, key, minX, minZ, maxX, maxZ, instances: [] }
    this.terrainTiles = new Map(); // "cx,cz" -> { key, cx, cz, mesh, gpuMesh, bounds }
    this.terrainTextureGpu = null;
    this.terrainSurfaceLutTex = null;
    this.waterBumpTex = null;
    this.waterRipplesTex = null;
    this._waterMaterialBundle = null;
    this.levelWaterTint = Array.isArray(options.levelWaterTint) ? options.levelWaterTint : [0.10, 0.35, 0.36];
    this.detailLayerSize = Number(options.detailLayerSize) || 512;
    this._coverCtc = null;
    this.coarseTerrain = null;
    this.waterPlane = null;

    this.geomCache = new Map(); // geomPath -> { status, refCount, lastUsedAt, vramBytes, textureDescs, mesh, gpuMesh, ... }
    this.collisionGeomCache = new Map(); // geomPath -> decoupled CPU collision geometry protected near lastPlayerPos
    this.maxCollisionBytes = 96 * 1024 * 1024;
    this.lastPlayerPos = null;
    this.lodBias = 1.0;
    this._texRefMap = new Map(); // desc -> { gpuTex, refCount, bytes }
    this.gpuTexCache = this._texRefMap;
    this._geomRefCounts = new Map(); // geomPath -> number of retained chunks referencing this geometry
    this._retainedChunks = new Set(); // chunkKeys within evictRadiusChunks currently holding refCount
    this._physRegisteredChunks = new Set();
    this._physChunkEntities = new Map(); // chunkKey -> Array<{ entityId, geomPath }>
    this._physTerrainCenter = null;
    this._visAreas = Array.isArray(options.visAreas) ? options.visAreas : [];
    this._buildVisAreaPortalLinks?.();
    this.activeVisArea = null;
    this._lruTick = 0;
    this._uploadQueue = []; // { kind: 'tile'|'cgf', ... }
    this._inFlightGeoms = 0;
    this._activeChunkKeys = new Set();
    this._batchPools = new Map(); // geomPath -> { count, matrices: Float32Array }
    this._lastCamCx = null;
    this._lastCamCz = null;
    this._lastH32Ready = false;
    this._pendingGeomQueue = [];
    this._queuedGeomSet = new Set();
    this._batchLocatePending = false;
    this._ringOffsets = [];
    for (let dz = -this.activeRadiusChunks; dz <= this.activeRadiusChunks; dz++) {
      for (let dx = -this.activeRadiusChunks; dx <= this.activeRadiusChunks; dx++) {
        this._ringOffsets.push({ dx, dz, distSq: dx * dx + dz * dz });
      }
    }
    this._ringOffsets.sort((a, b) => a.distSq - b.distSq);

    this.stats = {
      totalStaticInstances: 0,
      activeChunks: 0,
      loadedTerrainTiles: 0,
      loadedGeoms: 0,
      evictedGeoms: 0,
      geomVramBytes: 0,
      textureVramBytes: 0,
      physicsEntities: 0,
      activeVisArea: null,
      pendingUploads: 0,
      renderedInstances: 0,
      instancedBatches: 0,
      drawCalls: 0
    };

    if (this.coverTextureDesc && this.backend?.createRawTexture) {
      try {
        this.terrainTextureGpu = this.backend.createRawTexture(this.coverTextureDesc);
      } catch {}
    }

    // Per-SurfaceType detail layers (leveldata.xml), high-res terrain/cover.ctc & native water normal/ripple maps
    this._detailBundles = null;
    this._detailLoadPromise = this._loadDetailTextures().catch(() => {});
    this._coverCtcPromise = this._loadTerrainCoverCtc().catch(() => {});
    this._waterTexPromise = this._loadWorldWaterTextures().catch(() => {});

    this._partitionStaticInstances(options.brushScene || null, options.objectsScene || null);
    this._initWaterPlane();
    this._h32Ready = Boolean(
      this.h32Path && (
        (typeof this.wasm?.isEntryCached === 'function' && this.wasm.isEntryCached(this.h32Path)) ||
        (this.wasm?.module?._aion_pak_is_entry_cached && this.wasm?._withCStr?.(this.h32Path, (p) => Boolean(this.wasm.module._aion_pak_is_entry_cached(p))))
      )
    );
    if (options.preloadCoarseTerrain !== false && this._h32Ready) {
      this._initCoarseBackdrop();
    }
    if (!this._h32Ready && this.wasm?.ensureEntryAvailable && this.h32Path) {
      this.wasm.ensureEntryAvailable(this.h32Path).then((ok) => {
        this._h32Ready = Boolean(ok);
        if (ok && !this.coarseTerrain && options.preloadCoarseTerrain !== false) {
          this._initCoarseBackdrop();
        }
      }).catch(() => {});
    }
  }

  setVramBudgetBytes(bytes) {
    const val = Number(bytes);
    if (Number.isFinite(val) && val >= 0) {
      this.vramBudgetBytes = val;
    }
  }

  setVisAreas(visAreas) {
    this._visAreas = Array.isArray(visAreas) ? visAreas : [];
    this._buildVisAreaPortalLinks?.();
  }


  static resampleRgba = resampleRgba;
  static normalizeDetailRgba = normalizeDetailRgba;
  static groupTrianglesBySurface = groupTrianglesBySurface;

  update(cameraPos = [0, 0, 0], forwardDir = null) {
    const camX = Number(cameraPos[0]) || 0;
    const camZ = Number(cameraPos[2]) || 0;
    const fLen = forwardDir ? Math.hypot(Number(forwardDir[0]) || 0, Number(forwardDir[2]) || 0) : 0;
    const fwdX = fLen > 1e-4 ? (Number(forwardDir[0]) / fLen) : 0;
    const fwdZ = fLen > 1e-4 ? (Number(forwardDir[2]) / fLen) : 0;
    const camCx = Math.floor(camX / this.chunkSize);
    const camCz = Math.floor(camZ / this.chunkSize);
    const ringChanged = (
      camCx !== this._lastCamCx ||
      camCz !== this._lastCamCz ||
      this._h32Ready !== this._lastH32Ready
    );

    if (ringChanged) {
      const cellChanged = (camCx !== this._lastCamCx || camCz !== this._lastCamCz);
      this._lastCamCx = camCx;
      this._lastCamCz = camCz;
      this._lastH32Ready = this._h32Ready;

      // 1. Update active chunk ring ordered center-first (_ringOffsets) + retained refCount ring
      this._activeChunkKeys.clear();
      const queuedTiles = new Set(this._uploadQueue.filter((q) => q.kind === 'tile').map((q) => q.key));
      let addedNewGeom = false;

      if (cellChanged) {
        const nextRetained = new Set();
        for (let dz = -this.evictRadiusChunks; dz <= this.evictRadiusChunks; dz++) {
          for (let dx = -this.evictRadiusChunks; dx <= this.evictRadiusChunks; dx++) {
            const key = `${camCx + dx},${camCz + dz}`;
            if (this.chunks.has(key)) nextRetained.add(key);
          }
        }
        for (const oldKey of this._retainedChunks) {
          if (!nextRetained.has(oldKey)) {
            this._adjustChunkGeomRefs(this.chunks.get(oldKey), -1);
          }
        }
        for (const newKey of nextRetained) {
          if (!this._retainedChunks.has(newKey)) {
            this._adjustChunkGeomRefs(this.chunks.get(newKey), +1);
          }
        }
        this._retainedChunks = nextRetained;
      }

      for (let o = 0; o < this._ringOffsets.length; o++) {
        const { dx, dz, distSq } = this._ringOffsets[o];
        const cx = camCx + dx;
        const cz = camCz + dz;
        const key = `${cx},${cz}`;
        this._activeChunkKeys.add(key);

        if (this._h32Ready && !this.terrainTiles.has(key) && !queuedTiles.has(key)) {
          const minCryX = cx * this.chunkSize;
          const minCryY = -(cz + 1) * this.chunkSize;
          if (minCryX >= 0 && minCryX < this.mapWorldSize && minCryY >= 0 && minCryY < this.mapWorldSize) {
            this._uploadQueue.push({ kind: 'tile', key, cx, cz, distSq });
            queuedTiles.add(key);
          }
        }

        const chunk = this.chunks.get(key);
        if (chunk) {
          for (let i = 0; i < chunk.instances.length; i++) {
            const inst = chunk.instances[i];
            if (!this.geomCache.has(inst.geomPath)) {
              this.geomCache.set(inst.geomPath, {
                status: 'loading',
                _started: false,
                refCount: this._geomRefCounts.get(inst.geomPath) || 0,
                lastUsedAt: ++this._lruTick,
                vramBytes: 0,
                textureDescs: []
              });
              if (!this._queuedGeomSet.has(inst.geomPath)) {
                this._queuedGeomSet.add(inst.geomPath);
                const isMajorArch = /(?:buildings|structures\/(?:buildings|city)|bridge|gate|tower|wall|arch|ground|floor|stair|pillar|temple)/i.test(inst.geomPath) && !/flag|banner|prop|decal/i.test(inst.geomPath);
                const isSmallProp = /flag|banner|curtain|props|grass|bush|flower/i.test(inst.geomPath);
                // Prioritize meshes along the camera's forward line of sight so structures never appear half-loaded
                let sightBias = 1.0;
                if (fLen > 1e-4) {
                  const toX = inst.wx - camX;
                  const toZ = inst.wz - camZ;
                  const toLen = Math.hypot(toX, toZ);
                  if (toLen > 2.0) {
                    const dotFwd = (toX * fwdX + toZ * fwdZ) / toLen;
                    sightBias = dotFwd > 0.2 ? 0.45 : (dotFwd > -0.2 ? 0.85 : 1.35);
                  } else {
                    sightBias = 0.25;
                  }
                }
                const baseScore = inst.isCollisionOnly
                  ? (distSq * 0.10)
                  : (isMajorArch ? (distSq * 0.25) : (isSmallProp ? (distSq + 3.0) : (distSq + 0.5)));
                this._pendingGeomQueue.push({ geomPath: inst.geomPath, distSq: baseScore * sightBias });
                addedNewGeom = true;
              }
            } else {
              const g = this.geomCache.get(inst.geomPath);
              g.lastUsedAt = ++this._lruTick;
              if (g.status === 'ready' && !inst._boundsResolved) {
                this._updateInstanceBoundsFromGeom(inst, g.localBounds);
              }
            }
          }
        }
      }

      if (addedNewGeom && this._pendingGeomQueue.length > 1) {
        this._pendingGeomQueue.sort((a, b) => a.distSq - b.distSq);
      }

      // Predictive Tier-4 proximity prefetch: warm 1-2 chunks ahead along camera/movement forward vector
      if (cellChanged && this.preloadManager && fLen > 1e-4) {
        const aheadItems = [];
        const seenAhead = new Set();
        const stepX = Math.round(fwdX);
        const stepZ = Math.round(fwdZ);
        if (stepX !== 0 || stepZ !== 0) {
          for (let step = this.activeRadiusChunks + 1; step <= this.activeRadiusChunks + 2; step++) {
            for (let lat = -1; lat <= 1; lat++) {
              const pcx = camCx + stepX * step + (-stepZ) * lat;
              const pcz = camCz + stepZ * step + stepX * lat;
              const pChunk = this.chunks.get(`${pcx},${pcz}`);
              if (!pChunk?.instances?.length) continue;
              for (let i = 0; i < pChunk.instances.length && aheadItems.length < 18; i++) {
                const gp = pChunk.instances[i].geomPath;
                if (!gp || this.geomCache.has(gp) || seenAhead.has(gp)) continue;
                seenAhead.add(gp);
                aheadItems.push({ path: gp, score: step * 10 + Math.abs(lat) });
              }
            }
          }
          if (aheadItems.length > 0) {
            this.preloadManager.scheduleProximityPrefetch(this.levelName, aheadItems);
          }
        }
      }

      // 2. Evict out-of-range terrain tiles and free GPU VRAM via backend.deleteBuffer
      if (cellChanged) {
        for (const [key, tile] of this.terrainTiles.entries()) {
          const distCheb = Math.max(Math.abs(tile.cx - camCx), Math.abs(tile.cz - camCz));
          if (distCheb > this.evictRadiusChunks) {
            this._disposeTileGpuResources(tile);
            this.terrainTiles.delete(key);
            this._terrainTilesVersion = (this._terrainTilesVersion || 0) + 1;
          }
        }
      }
    }

    // Trigger pending geom fetches when concurrency slots free up
    if (this._pendingGeomQueue.length > 0 && this._inFlightGeoms < this.maxConcurrentLoads && !this._batchLocatePending) {
      this._flushPendingGeomQueue();
    }

    // 3. Process GPU creation budget (default 4ms/frame) so framerate stays smooth during streaming
    if (this._uploadQueue.length > 1) {
      this._uploadQueue.sort((a, b) => (a.distSq || 0) - (b.distSq || 0));
    }
    const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    let uploadedThisFrame = 0;
    while (this._uploadQueue.length > 0 && uploadedThisFrame < 5) {
      const task = this._uploadQueue.shift();
      if (task.kind === 'tile') {
        if (this._activeChunkKeys.has(task.key) && !this.terrainTiles.has(task.key)) {
          const built = this._buildSingleTerrainTile(task.cx, task.cz);
          if (built) {
            this.terrainTiles.set(task.key, built);
            this._terrainTilesVersion = (this._terrainTilesVersion || 0) + 1;
            uploadedThisFrame++;
          }
        }
      } else if (task.kind === 'cgf') {
        this._uploadReadyGeom(task.geomPath);
        uploadedThisFrame++;
      }
      const elapsed = ((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - t0;
      if (elapsed >= this.frameBudgetMs) break;
    }

    // Enforce VRAM budget with LRU eviction (unreferenced refCount === 0 entries freed first)
    if (this.getTotalVramBytes() > this.vramBudgetBytes) {
      this.evictGeomCacheLru(this.vramBudgetBytes);
    }

    this.activeVisArea = this.getActiveVisArea(cameraPos);
    this.stats.activeVisArea = this.activeVisArea?.name || null;
    this.stats.activeChunks = this._activeChunkKeys.size;
    this.stats.loadedTerrainTiles = this.terrainTiles.size;
    this.stats.pendingUploads = this._uploadQueue.length;
    this.stats.physicsEntities = this.wasm?.getPhysicsEntityCount?.() || this.stats.physicsEntities || 0;
  }


  getStats() {
    return { ...this.stats };
  }

  dispose() {
    this._disposed = true;
    this.preloadManager?.cancelZonePrefetch?.(this.levelName);
    for (const list of this._physChunkEntities.values()) {
      for (const rec of list) {
        this.wasm?.unregisterPhysicsEntity?.(rec.entityId);
        if (rec.inst) rec.inst._physEntityId = -1;
      }
    }
    this._physChunkEntities.clear();
    this._physRegisteredChunks.clear();
    this._physTerrainCenter = null;

    if (this.terrainTextureGpu && this.backend?.deleteTexture) {
      this.backend.deleteTexture(this.terrainTextureGpu);
      this.terrainTextureGpu = null;
    }
    if (this._detailBundles && this.backend?.deleteTexture) {
      for (const b of this._detailBundles) if (b?.detail) this.backend.deleteTexture(b.detail);
    }
    if (this.terrainDetailArrayTex && this.backend?.deleteTexture) {
      this.backend.deleteTexture(this.terrainDetailArrayTex);
      this.terrainDetailArrayTex = null;
    }
    if (this.terrainSurfaceLutTex && this.backend?.deleteTexture) {
      this.backend.deleteTexture(this.terrainSurfaceLutTex);
      this.terrainSurfaceLutTex = null;
    }
    if (this.waterBumpTex && this.backend?.deleteTexture) {
      this.backend.deleteTexture(this.waterBumpTex);
      this.waterBumpTex = null;
    }
    if (this.waterRipplesTex && this.backend?.deleteTexture) {
      this.backend.deleteTexture(this.waterRipplesTex);
      this.waterRipplesTex = null;
    }
    this._waterMaterialBundle = null;
    this._coverCtc = null;
    this._terrainDetailArrayBundle = null;
    this._detailBundles = null;
    if (this._coarseRetiredIndexBuffer) {
      this.backend?.deleteBuffer?.(this._coarseRetiredIndexBuffer);
      this._coarseRetiredIndexBuffer = null;
    }
    for (const tile of this.terrainTiles.values()) {
      this._disposeTileGpuResources(tile);
    }
    if (this.backend?.deleteBuffer) {
      if (this.coarseTerrain?.gpuMesh) {
        this.backend.deleteBuffer(this.coarseTerrain.gpuMesh);
      }
      if (this.waterPlane?.gpuMesh) {
        this.backend.deleteBuffer(this.waterPlane.gpuMesh);
      }
    }
    this.lastPlayerPos = null;
    this.collisionGeomCache?.clear?.();
    for (const [gp, geom] of this.geomCache.entries()) {
      this._releaseGeomEntry(gp, geom);
    }
    for (const rec of this._texRefMap.values()) {
      this.backend?.deleteTexture?.(rec.gpuTex);
    }
    this._texRefMap.clear();
    this._geomRefCounts.clear();
    this._retainedChunks.clear();
    this.terrainTiles.clear();
    this.coarseTerrain = null;
    this.waterPlane = null;
    this.geomCache.clear();
    this._uploadQueue.length = 0;
    this._batchPools.clear();
  }
}

Object.assign(
  WorldStreamingManager.prototype,
  terrainTileBuilderMethods,
  streamingResourcePoolMethods,
  worldChunkRendererMethods
);
