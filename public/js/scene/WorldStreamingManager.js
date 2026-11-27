// public/js/scene/WorldStreamingManager.js
// Full-Map Spatial Streaming, Terrain Tile Pagination, Asset Budget Queue & GPU Instanced Batching.
// Coordinates cleanly in WebGPU Y-up meters: X in [0..mapWorldSize], Z in [-mapWorldSize..0] (CryY = -Z).

import { Mat4 } from './Math3D.js';

export class WorldStreamingManager {
  constructor(options = {}) {
    this.wasm = options.wasmClient || null;
    this.backend = options.backend || null;
    this.levelName = String(options.levelName || '').toLowerCase();
    this.levelInfo = options.levelInfo || { mapWorldSize: 3072.0, waterLevel: 0, vegetationFiles: [] };
    this.mapWorldSize = Number(this.levelInfo?.mapWorldSize) || 3072.0;
    this.h32Path = options.h32Path || (this.levelName ? `levels/${this.levelName}/terrain/land_map.h32` : null);
    this.coverTextureDesc = options.coverTexture || null;
    this.chunkSize = Number(options.chunkSize) || 128.0;
    this.activeRadiusChunks = Number(options.activeRadiusChunks) || 3;
    this.evictRadiusChunks = Math.max(this.activeRadiusChunks + 2, Number(options.evictRadiusChunks) || 5);
    this.terrainTileVerts = Number(options.terrainTileVerts) || 33;
    this.frameBudgetMs = Number(options.frameBudgetMs) || 4.0;
    this.maxConcurrentLoads = Number(options.maxConcurrentLoads) || 12;

    this.chunks = new Map(); // "cx,cz" -> { cx, cz, key, minX, minZ, maxX, maxZ, instances: [] }
    this.terrainTiles = new Map(); // "cx,cz" -> { key, cx, cz, mesh, gpuMesh, bounds }
    this.terrainTextureGpu = null;
    this.coarseTerrain = null;
    this.waterPlane = null;

    this.geomCache = new Map(); // geomPath -> { status: 'loading'|'ready'|'failed', mesh, gpuMesh, submeshMaterials, localBounds, radius }
    this.gpuTexCache = new WeakMap();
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

    // Per-SurfaceType detail layers (leveldata.xml); filled asynchronously, tiles fall back to cover-only until ready.
    this._detailBundles = null;
    this._detailLoadPromise = this._loadDetailTextures().catch(() => {});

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
        instances: []
      };
      this.chunks.set(key, ch);
    }
    return ch;
  }

  _partitionStaticInstances(brushScene, objectsScene) {
    const s = this.chunkSize;
    let total = 0;

    if (brushScene?.instances?.length && Array.isArray(brushScene.geoms)) {
      for (let i = 0; i < brushScene.instances.length; i++) {
        const inst = brushScene.instances[i];
        if (!inst || inst.isCollisionOnly || (inst.eventMask && inst.eventMask !== 0)) continue;
        const geomPath = String(brushScene.geoms[inst.geomIndex] || '').replace(/\\/g, '/').toLowerCase();
        if (!geomPath || /collision_wall|walk_obstacle|occluder|bu_id_transform_shadow/i.test(geomPath)) continue;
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
          isVegetation: false,
          maxDist: 1200.0,
          aabb: new Float32Array([wx - 6, wy - 2, wz - 6, wx + 6, wy + 12, wz + 6]),
          radius: 8.0 * scaleApprox,
          _boundsResolved: false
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
  }

  _initCoarseBackdrop() {
    if (!this.wasm?.buildTerrainRegionFromH32FromPak || !this.h32Path || !this.backend?.createBuffer) return;
    try {
      // Grid cells must align with the 128m detail chunks so the backdrop can be cut out exactly where
      // detail tiles exist: (mapWorldSize / 32m) + 1 vertices per side (97 for a 3072m map).
      const coarseCell = this.chunkSize / 4;
      const coarseVerts = Math.max(2, Math.round(this.mapWorldSize / coarseCell) + 1);
      const mesh = this.wasm.buildTerrainRegionFromH32FromPak(
        this.h32Path,
        coarseVerts,
        this.mapWorldSize,
        0.03125,
        this.mapWorldSize * 0.5,
        this.mapWorldSize * 0.5,
        this.mapWorldSize
      );
      if (mesh?.vertices && mesh?.indices) {
        const verts = mesh.vertices.slice();
        for (let i = 1; i < verts.length; i += 8) verts[i] -= 0.45; // Avoid Z-fighting beneath detailed 128m tiles
        // Chunk key of every coarse triangle (by centroid) so loaded detail tiles can hide it.
        const triCount = Math.floor(mesh.indices.length / 3);
        const triChunkKeys = new Array(triCount);
        const v = mesh.vertices, idx = mesh.indices;
        for (let t = 0; t < triCount; t++) {
          const a = idx[t * 3] * 8, b = idx[t * 3 + 1] * 8, c = idx[t * 3 + 2] * 8;
          const cxw = (v[a] + v[b] + v[c]) / 3;
          const czw = (v[a + 2] + v[b + 2] + v[c + 2]) / 3;
          triChunkKeys[t] = `${Math.floor(cxw / this.chunkSize)},${Math.floor(czw / this.chunkSize)}`;
        }
        this._coarseTriChunkKeys = triChunkKeys;
        this._coarseAllIndices = mesh.indices;
        this._coarseBuiltForVersion = -1;
        this.coarseTerrain = {
          mesh,
          modelMatrix: Mat4.create(),
          gpuMesh: {
            vertexCount: mesh.vertexCount,
            indexCount: mesh.indexCount,
            indexType: 32,
            gpuVertexBuffer: this.backend.createBuffer('vertex', verts, 'static'),
            gpuIndexBuffer: this.backend.createBuffer('index', mesh.indices, 'static')
          }
        };
      }
    } catch {}
  }

  /**
   * Loads each SurfaceType's DetailTexture and builds draw bundles indexed by terrain surface id
   * (the per-vertex id from land_map.h32 indexes leveldata.xml <SurfaceTypes> in order).
   * AION detail textures are fully colored; only their luminance pattern is kept (normalized to mean 0.5)
   * so the shader's cover * detail * 2 keeps the cover map's color and brightness at every distance.
   */
  async _loadDetailTextures() {
    const types = Array.isArray(this.levelInfo?.surfaceTypes) ? this.levelInfo.surfaceTypes : [];
    if (!types.length || !this.wasm?.loadDdsFromPakAsync || !this.backend?.createRawTexture) return;
    const paths = [...new Set(types.map((t) => t.detailTexture).filter(Boolean))];
    try { await this.wasm.locateAndMountMissingPaks?.(paths); } catch {}
    const byLower = new Map((this.wasm.listEntries?.('.dds') || []).map((e) => [e.toLowerCase(), e]));

    const texByPath = new Map();
    for (const p of paths) {
      const entry = byLower.get(p);
      if (!entry) continue;
      try {
        const desc = await this.wasm.loadDdsFromPakAsync(entry);
        if (!desc?.rgbaData || !desc.width || !desc.height) continue;
        const rgbaData = WorldStreamingManager.normalizeDetailRgba(desc.rgbaData, desc.width * desc.height);
        texByPath.set(p, this.backend.createRawTexture({ width: desc.width, height: desc.height, rgbaData, generateMips: true }));
      } catch {}
    }
    if (this._disposed) return;
    this._detailBundles = types.map((t) => {
      const tex = texByPath.get(t.detailTexture);
      if (!tex) return null;
      return {
        diffuse: this.terrainTextureGpu || null,
        detail: tex,
        detailParams: [Number(t.detailScaleX) || 0.15, Number(t.detailScaleY) || Number(t.detailScaleX) || 0.15, Number(t.projAxis) || 0]
      };
    });
    this.stats.detailLayers = texByPath.size;
  }

  static normalizeDetailRgba(rgba, pixelCount) {
    let sum = 0;
    for (let i = 0; i < pixelCount; i++) {
      const o = i * 4;
      sum += rgba[o] * 0.299 + rgba[o + 1] * 0.587 + rgba[o + 2] * 0.114;
    }
    const mean = Math.max(8, sum / Math.max(1, pixelCount));
    const k = 128 / mean;
    const out = new Uint8Array(pixelCount * 4);
    for (let i = 0; i < pixelCount; i++) {
      const o = i * 4;
      const l = Math.min(255, Math.round((rgba[o] * 0.299 + rgba[o + 1] * 0.587 + rgba[o + 2] * 0.114) * k));
      out[o] = l; out[o + 1] = l; out[o + 2] = l; out[o + 3] = 255;
    }
    return out;
  }

  /** Reorders tile indices so triangles of the same surface type are contiguous; returns draw ranges. */
  static groupTrianglesBySurface(indices, surfaceIds) {
    const triCount = Math.floor(indices.length / 3);
    if (!surfaceIds || surfaceIds.length === 0 || triCount === 0) {
      return { indices, ranges: [{ surfaceId: -1, firstIndex: 0, indexCount: indices.length }] };
    }
    const triSurface = new Uint8Array(triCount);
    const counts = new Uint32Array(256);
    for (let t = 0; t < triCount; t++) {
      const a = surfaceIds[indices[t * 3]], b = surfaceIds[indices[t * 3 + 1]], c = surfaceIds[indices[t * 3 + 2]];
      const s = (a === b || a === c) ? a : (b === c ? b : a);
      triSurface[t] = s;
      counts[s]++;
    }
    const offsets = new Uint32Array(256);
    const ranges = [];
    let acc = 0;
    for (let s = 0; s < 256; s++) {
      if (!counts[s]) continue;
      offsets[s] = acc;
      ranges.push({ surfaceId: s, firstIndex: acc * 3, indexCount: counts[s] * 3 });
      acc += counts[s];
    }
    const out = new Uint32Array(triCount * 3);
    for (let t = 0; t < triCount; t++) {
      const dst = offsets[triSurface[t]]++ * 3;
      out[dst] = indices[t * 3];
      out[dst + 1] = indices[t * 3 + 1];
      out[dst + 2] = indices[t * 3 + 2];
    }
    return { indices: out, ranges };
  }

  _initWaterPlane() {
    const wl = Number(this.levelInfo?.waterLevel);
    if (!Number.isFinite(wl) || wl <= 0.5 || !this.backend?.createBuffer) return;
    const S = this.mapWorldSize;
    const verts = new Float32Array([
      0, wl,  0,   0, 1, 0,  0, 0,
      S, wl,  0,   0, 1, 0,  16, 0,
      0, wl, -S,   0, 1, 0,  0, 16,
      S, wl, -S,   0, 1, 0,  16, 16
    ]);
    const indices = new Uint32Array([0, 1, 2, 1, 3, 2]);
    this.waterPlane = {
      waterLevel: wl,
      modelMatrix: Mat4.create(),
      gpuMesh: {
        vertexCount: 4,
        indexCount: 6,
        indexType: 32,
        gpuVertexBuffer: this.backend.createBuffer('vertex', verts, 'static'),
        gpuIndexBuffer: this.backend.createBuffer('index', indices, 'static')
      }
    };
  }

  _uploadTexCached(desc) {
    if (!desc || !this.backend?.createRawTexture) return null;
    if (this.gpuTexCache.has(desc)) return this.gpuTexCache.get(desc);
    const gpuTex = this.backend.createRawTexture(desc);
    this.gpuTexCache.set(desc, gpuTex);
    return gpuTex;
  }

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
  }

  _buildSingleTerrainTile(cx, cz) {
    if (!this.wasm?.buildTerrainTileFromH32FromPak || !this.h32Path || !this.backend?.createBuffer) return null;
    const s = this.chunkSize;
    const minCryX = cx * s;
    const minCryY = -(cz + 1) * s;
    if (minCryX < 0 || minCryX >= this.mapWorldSize || minCryY < 0 || minCryY >= this.mapWorldSize) {
      return null;
    }
    const mesh = this.wasm.buildTerrainTileFromH32FromPak(
      this.h32Path,
      this.terrainTileVerts,
      this.mapWorldSize,
      0.03125,
      minCryX,
      minCryY,
      s
    );
    if (!mesh?.vertices || !mesh?.indices) return null;
    const v = mesh.vertices;
    let minY = Infinity, maxY = -Infinity;
    for (let i = 1; i < v.length; i += 8) {
      if (v[i] < minY) minY = v[i];
      if (v[i] > maxY) maxY = v[i];
    }
    const grouped = WorldStreamingManager.groupTrianglesBySurface(mesh.indices, mesh.surfaceIds);
    return {
      key: `${cx},${cz}`,
      cx,
      cz,
      mesh,
      surfaceRanges: grouped.ranges,
      bounds: [minCryX, minY, -(minCryY + s), minCryX + s, maxY, -minCryY],
      gpuMesh: {
        vertexCount: mesh.vertexCount,
        indexCount: mesh.indexCount,
        indexType: 32,
        gpuVertexBuffer: this.backend.createBuffer('vertex', mesh.vertices, 'static'),
        gpuIndexBuffer: this.backend.createBuffer('index', grouped.indices, 'static')
      }
    };
  }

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
      if (!mesh?.vertices || !mesh?.indices || !this.backend?.createBuffer) {
        entry.status = 'failed';
        return;
      }
      const subMats = (typeof this.wasm.loadSubmeshMaterialsForMesh === 'function')
        ? await this.wasm.loadSubmeshMaterialsForMesh(mesh, null)
        : [await this.wasm.loadMaterialBundleForMesh(mesh, null, null)];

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
  }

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
  }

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
          const sortScore = isArch ? dist * 0.45 : (isCommon ? dist * 0.75 : dist);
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
      this.geomCache.set(gp, { status: 'loading', _started: true });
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
          const mesh = await this.wasm.loadCgfFromPakAsync(gp, 0.01);
          if (!mesh?.vertices || !mesh?.indices) {
            this.geomCache.set(gp, { status: 'failed', _started: true });
            return;
          }
          loadedMeshes.set(gp, mesh);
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
        } catch {
          this.geomCache.set(gp, { status: 'failed', _started: true });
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
          const subMats = (typeof this.wasm.loadSubmeshMaterialsForMesh === 'function')
            ? await this.wasm.loadSubmeshMaterialsForMesh(mesh, allDds)
            : [await this.wasm.loadMaterialBundleForMesh(mesh, null, allDds, true)];
          entry.mesh = mesh;
          entry.localBounds = mesh.bounds || [-2, 0, -2, 2, 4, 2];
          entry.rawSubMaterials = subMats;
          entry.status = 'upload_pending';
          this._uploadReadyGeom(gp);
          if (entry.status === 'ready') uploaded++;
        } catch {
          entry.status = 'failed';
        }
      }));
    }
    return { loaded: uploaded };
  }

  _uploadReadyGeom(geomPath) {
    const entry = this.geomCache.get(geomPath);
    if (!entry || entry.status !== 'upload_pending' || !entry.mesh || !this.backend?.createBuffer) return;
    const mesh = entry.mesh;
    const gpuMesh = {
      vertexCount: mesh.vertexCount,
      indexCount: mesh.indexCount,
      indexType: 32,
      gpuVertexBuffer: this.backend.createBuffer('vertex', mesh.vertices, 'static'),
      gpuIndexBuffer: this.backend.createBuffer('index', mesh.indices, 'static')
    };
    const submeshes = (Array.isArray(mesh.submeshes) && mesh.submeshes.length > 0)
      ? mesh.submeshes
      : [{ firstIndex: 0, indexCount: mesh.indexCount, material: mesh.material || {} }];
    const gpuSubMaterials = (entry.rawSubMaterials || []).map((mb, idx) => {
      const smMtl = submeshes[idx]?.material || mesh.material || {};
      const diffuse = this._uploadTexCached(mb?.diffuse);
      const normal = this._uploadTexCached(mb?.normal);
      const specular = this._uploadTexCached(mb?.specular);
      const emissive = this._uploadTexCached(mb?.emissive);
      const gpuMaterial = (diffuse || normal || specular || emissive)
        ? {
            diffuse,
            normal,
            specular,
            emissive,
            normalStrength: 0.85,
            emissiveStrength: smMtl.selfIllum || mb?.selfIllum || 0.75
          }
        : null;
      return {
        gpuMaterial,
        gpuTexture: diffuse,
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
    entry.status = 'ready';
    this.stats.loadedGeoms++;
  }

  update(cameraPos = [0, 0, 0]) {
    const camX = Number(cameraPos[0]) || 0;
    const camZ = Number(cameraPos[2]) || 0;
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

      // 1. Update active chunk ring ordered center-first (_ringOffsets)
      this._activeChunkKeys.clear();
      const queuedTiles = new Set(this._uploadQueue.filter((q) => q.kind === 'tile').map((q) => q.key));
      let addedNewGeom = false;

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
              this.geomCache.set(inst.geomPath, { status: 'loading', _started: false });
              if (!this._queuedGeomSet.has(inst.geomPath)) {
                this._queuedGeomSet.add(inst.geomPath);
                const priorityPenalty = /levels\/common\//i.test(inst.geomPath) ? distSq : distSq + 0.5;
                this._pendingGeomQueue.push({ geomPath: inst.geomPath, distSq: priorityPenalty });
                addedNewGeom = true;
              }
            } else {
              const g = this.geomCache.get(inst.geomPath);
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

      // 2. Evict out-of-range terrain tiles and free GPU VRAM via backend.deleteBuffer
      if (cellChanged) {
        for (const [key, tile] of this.terrainTiles.entries()) {
          const distCheb = Math.max(Math.abs(tile.cx - camCx), Math.abs(tile.cz - camCz));
          if (distCheb > this.evictRadiusChunks) {
            this.backend?.deleteBuffer?.(tile.gpuMesh);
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
    while (this._uploadQueue.length > 0) {
      const task = this._uploadQueue.shift();
      if (task.kind === 'tile') {
        if (this._activeChunkKeys.has(task.key) && !this.terrainTiles.has(task.key)) {
          const built = this._buildSingleTerrainTile(task.cx, task.cz);
          if (built) {
            this.terrainTiles.set(task.key, built);
            this._terrainTilesVersion = (this._terrainTilesVersion || 0) + 1;
          }
        }
      } else if (task.kind === 'cgf') {
        this._uploadReadyGeom(task.geomPath);
      }
      const elapsed = ((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - t0;
      if (elapsed >= this.frameBudgetMs) break;
    }

    this.stats.activeChunks = this._activeChunkKeys.size;
    this.stats.loadedTerrainTiles = this.terrainTiles.size;
    this.stats.pendingUploads = this._uploadQueue.length;
  }

  sampleHeight(webX, webZ) {
    const cx = Math.floor(webX / this.chunkSize);
    const cz = Math.floor(webZ / this.chunkSize);
    const tile = this.terrainTiles.get(`${cx},${cz}`);
    if (tile?.mesh && this.wasm?.constructor?.sampleHeightFromTerrainMesh) {
      const h = this.wasm.constructor.sampleHeightFromTerrainMesh(tile.mesh, webX, webZ);
      if (Number.isFinite(h)) return h;
    }
    if (this.coarseTerrain?.mesh && this.wasm?.constructor?.sampleHeightFromTerrainMesh) {
      return this.wasm.constructor.sampleHeightFromTerrainMesh(this.coarseTerrain.mesh, webX, webZ);
    }
    return undefined;
  }

  // The coarse 32m backdrop interpolates over valleys, river beds and banks, so where a detail tile
  // exists it can sit meters above the real ground and hide props. Rebuild its index buffer without
  // the triangles of chunks that currently have a detail tile, whenever that set changes.
  _refreshCoarseCutout() {
    const coarse = this.coarseTerrain;
    if (!coarse?.gpuMesh || !this._coarseTriChunkKeys || !this.backend?.createBuffer) return;
    const version = this._terrainTilesVersion || 0;
    if (this._coarseBuiltForVersion === version) return;
    this._coarseBuiltForVersion = version;

    const all = this._coarseAllIndices;
    const keys = this._coarseTriChunkKeys;
    const kept = new Uint32Array(all.length);
    let n = 0;
    for (let t = 0; t < keys.length; t++) {
      if (this.terrainTiles.has(keys[t])) continue;
      kept[n++] = all[t * 3];
      kept[n++] = all[t * 3 + 1];
      kept[n++] = all[t * 3 + 2];
    }

    // Free the buffer replaced last time (not the one just used this frame) to stay safe with in-flight GPU work.
    if (this._coarseRetiredIndexBuffer) {
      this.backend.deleteBuffer?.(this._coarseRetiredIndexBuffer);
    }
    this._coarseRetiredIndexBuffer = coarse.gpuMesh.gpuIndexBuffer;
    coarse.gpuMesh.indexCount = n;
    coarse.gpuMesh.gpuIndexBuffer = n > 0
      ? this.backend.createBuffer('index', n === kept.length ? kept : kept.slice(0, n), 'static')
      : null;
  }

  render(backend, viewProjMatrix, lighting, culler) {
    if (!backend || !viewProjMatrix) return 0;
    let drawCalls = 0;

    if (culler) {
      culler.beginFrame(viewProjMatrix, lighting?.cameraPos || [0, 0, 0]);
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
    const visibleTiles = [];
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
    for (let i = 0; i < visibleTiles.length; i++) {
      const tile = visibleTiles[i];
      const tileMatrix = Mat4.identity(tile.modelMatrix || (tile.modelMatrix = Mat4.create()));
      const ranges = tile.surfaceRanges;
      // Distant tiles show no detail (it fades out by 140m), so draw them in one call with the cover map only.
      if (detailBundles && ranges && ranges.length > 0 && tile._distSq <= 256 * 256) {
        for (let r = 0; r < ranges.length; r++) {
          const range = ranges[r];
          const bundle = detailBundles[range.surfaceId] || this.terrainTextureGpu || null;
          backend.drawIndexed(tile.gpuMesh, tileMatrix, viewProjMatrix, tileLighting, bundle, range);
          drawCalls++;
        }
      } else {
        backend.drawIndexed(tile.gpuMesh, tileMatrix, viewProjMatrix, tileLighting, this.terrainTextureGpu || null);
        drawCalls++;
      }
      if (culler && tile._distSq <= 384 * 384) {
        const b = tile.bounds;
        if ((Number(camPos[1]) || 0) <= b[4] + 120) {
          culler.rasterizeOccluderAabb(b[0], b[1] - 5.0, b[2], b[3], b[1] - 0.5, b[5]);
        }
      }
    }

    // 3. Frustum + LOD + Hi-Z cull all static brush & vegetation instances, batch by geomPath
    for (const batch of this._batchPools.values()) batch.count = 0;

    let renderedInstances = 0;
    for (const chunkKey of this._activeChunkKeys) {
      const chunk = this.chunks.get(chunkKey);
      if (!chunk) continue;
      if (culler && !culler.testAabbFrustum(chunk.minX - 96, -200, chunk.minZ - 96, chunk.maxX + 96, 2000, chunk.maxZ + 96)) {
        continue;
      }

      const list = chunk.instances;
      for (let i = 0; i < list.length; i++) {
        const inst = list[i];
        const geom = this.geomCache.get(inst.geomPath);
        if (!geom || geom.status !== 'ready' || !geom.gpuMesh) continue;
        if (!inst._boundsResolved) this._updateInstanceBoundsFromGeom(inst, geom.localBounds);

        if (culler) {
          const res = culler.testInstance(inst.aabb, inst.radius, inst.maxDist);
          if (!res.visible) continue;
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
    const transparentBatches = [];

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
        backend.drawMeshInstanced(
          geom.gpuMesh,
          pool.matrices,
          pool.count,
          viewProjMatrix,
          {
            ...lighting,
            specularStrength: mat.specLevel ?? 0.3,
            shininess: mat.specShininess ?? 36.0,
            emissiveStrength: mat.selfIllum ?? 0.75,
            unlitMode: mat.unlit ? 2.0 : 0.0,
            depthWrite: true,
            additive: false,
            alphaTest: mat.alphaTest || 0.0,
            opacity: mat.opacity ?? 1.0,
            twoSided: mat.twoSided !== false
          },
          mat.gpuMaterial || mat.gpuTexture || null,
          sm
        );
        drawCalls++;
        instancedBatches++;
      }
    }

    for (const tb of transparentBatches) {
      backend.drawMeshInstanced(
        tb.gpuMesh,
        tb.pool.matrices,
        tb.pool.count,
        viewProjMatrix,
        {
          ...lighting,
          specularStrength: tb.mat.specLevel ?? 0.3,
          shininess: tb.mat.specShininess ?? 36.0,
          emissiveStrength: tb.mat.selfIllum ?? 0.75,
          unlitMode: tb.mat.unlit ? 2.0 : 0.0,
          depthWrite: false,
          additive: Boolean(tb.mat.additive),
          alphaTest: tb.mat.alphaTest || 0.0,
          opacity: tb.mat.opacity ?? 0.85,
          twoSided: tb.mat.twoSided !== false
        },
        tb.mat.gpuMaterial || tb.mat.gpuTexture || null,
        tb.sm
      );
      drawCalls++;
      instancedBatches++;
    }

    // 5. Render Water Plane from leveldata.xml WaterLevel
    if (this.waterPlane?.gpuMesh) {
      backend.drawIndexed(
        this.waterPlane.gpuMesh,
        this.waterPlane.modelMatrix,
        viewProjMatrix,
        {
          ...lighting,
          specularStrength: 0.75,
          shininess: 96.0,
          unlitMode: 1.0,
          depthWrite: false,
          additive: false,
          alphaTest: 0.0,
          opacity: 0.52,
          diffuseGain: 1.0,
          twoSided: true
        },
        null
      );
      drawCalls++;
    }

    this.stats.renderedInstances = renderedInstances;
    this.stats.instancedBatches = instancedBatches;
    this.stats.drawCalls = drawCalls;
    return drawCalls;
  }

  getStats() {
    return { ...this.stats };
  }

  dispose() {
    this._disposed = true;
    if (this._detailBundles && this.backend?.deleteTexture) {
      for (const b of this._detailBundles) if (b?.detail) this.backend.deleteTexture(b.detail);
    }
    this._detailBundles = null;
    if (this._coarseRetiredIndexBuffer) {
      this.backend?.deleteBuffer?.(this._coarseRetiredIndexBuffer);
      this._coarseRetiredIndexBuffer = null;
    }
    if (this.backend?.deleteBuffer) {
      for (const tile of this.terrainTiles.values()) {
        this.backend.deleteBuffer(tile.gpuMesh);
      }
      if (this.coarseTerrain?.gpuMesh) {
        this.backend.deleteBuffer(this.coarseTerrain.gpuMesh);
      }
      if (this.waterPlane?.gpuMesh) {
        this.backend.deleteBuffer(this.waterPlane.gpuMesh);
      }
      for (const geom of this.geomCache.values()) {
        if (geom.gpuMesh) this.backend.deleteBuffer(geom.gpuMesh);
      }
    }
    this.terrainTiles.clear();
    this.coarseTerrain = null;
    this.waterPlane = null;
    this.geomCache.clear();
    this._uploadQueue.length = 0;
    this._batchPools.clear();
  }
}
