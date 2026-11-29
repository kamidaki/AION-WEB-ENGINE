// frontend/js/scene/streaming/TerrainTileBuilder.js
// Terrain coarse backdrop, 64x64 heightmap tile synthesis, detail Texture2DArray normalization, water plane & height sampling.

import { Mat4 } from '../Math3D.js';

export function resampleRgba(rgba, srcW, srcH, dstW, dstH) {
  if (srcW === dstW && srcH === dstH && rgba.byteLength === dstW * dstH * 4) return rgba;
  const out = new Uint8Array(dstW * dstH * 4);
  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(srcH - 1, Math.floor((y * srcH) / dstH));
    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(srcW - 1, Math.floor((x * srcW) / dstW));
      const si = (sy * srcW + sx) * 4;
      const di = (y * dstW + x) * 4;
      out[di] = rgba[si];
      out[di + 1] = rgba[si + 1];
      out[di + 2] = rgba[si + 2];
      out[di + 3] = rgba[si + 3];
    }
  }
  return out;
}


export function normalizeDetailRgba(rgba, pixelCount) {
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

export function groupTrianglesBySurface(indices, surfaceIds) {
  const triCount = Math.floor(indices.length / 3);
  if (!surfaceIds || surfaceIds.length === 0 || triCount === 0) {
    return { indices, ranges: [{ surfaceId: -1, firstIndex: 0, indexCount: indices.length }] };
  }
  const triSurface = new Uint8Array(triCount);
  const counts = new Uint32Array(256);
  for (let t = 0; t < triCount; t++) {
    const a = surfaceIds[indices[t * 3]], b = surfaceIds[indices[t * 3 + 1]], c = surfaceIds[indices[t * 3 + 2]];
    let s = (a === b || a === c) ? a : (b === c ? b : a);
    if (s === 0x3F) {
      s = (a !== 0x3F) ? a : (b !== 0x3F ? b : (c !== 0x3F ? c : 0));
    }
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


export const terrainTileBuilderMethods = {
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
  },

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
    const normByPath = new Map();
    for (const p of paths) {
      const entry = byLower.get(p);
      if (!entry) continue;
      try {
        const desc = await this.wasm.loadDdsFromPakAsync(entry, { wantRgbaFallback: true });
        if (!desc?.rgbaData || !desc.width || !desc.height) continue;
        const rgbaData = normalizeDetailRgba(desc.rgbaData, desc.width * desc.height);
        normByPath.set(p, { width: desc.width, height: desc.height, rgbaData });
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

    if (typeof this.backend.createTextureArray === 'function' && normByPath.size > 0) {
      const LAYER_SIZE = 256;
      const layerRgbas = [];
      this._surfaceLayerById = new Uint8Array(64);
      let scaleSumX = 0;
      let scaleSumY = 0;
      let scaleN = 0;
      for (let sId = 0; sId < types.length && layerRgbas.length < 64; sId++) {
        const t = types[sId];
        const norm = normByPath.get(t?.detailTexture);
        if (!norm) {
          this._surfaceLayerById[sId] = 0;
          continue;
        }
        this._surfaceLayerById[sId] = layerRgbas.length;
        layerRgbas.push(resampleRgba(norm.rgbaData, norm.width, norm.height, LAYER_SIZE, LAYER_SIZE));
        scaleSumX += Number(t.detailScaleX) || 0.15;
        scaleSumY += Number(t.detailScaleY) || Number(t.detailScaleX) || 0.15;
        scaleN++;
      }
      if (layerRgbas.length > 0) {
        if (this.terrainDetailArrayTex) {
          this.backend?.deleteTexture?.(this.terrainDetailArrayTex);
        }
        this.terrainDetailArrayTex = this.backend.createTextureArray(layerRgbas, LAYER_SIZE, LAYER_SIZE);
        const avgScaleX = scaleN > 0 ? (scaleSumX / scaleN) : 0.15;
        const avgScaleY = scaleN > 0 ? (scaleSumY / scaleN) : 0.15;
        this._terrainDetailArrayBundle = {
          diffuse: this.terrainTextureGpu || null,
          detailArray: this.terrainDetailArrayTex,
          detailArrayScales: [avgScaleX, avgScaleY]
        };
      }
    }
    this.stats.detailLayers = texByPath.size;
  },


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
  },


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
    const grouped = groupTrianglesBySurface(mesh.indices, mesh.surfaceIds);
    let vertexStride = 32;
    let vertexData = mesh.vertices;
    if (mesh.surfaceIds && mesh.vertexCount >= 4) {
      vertexStride = 48;
      const vc = mesh.vertexCount;
      const gDim = Math.round(Math.sqrt(vc));
      const sMap = this._surfaceLayerById;
      const mapLayer = (sid) => {
        if (sid === 0x3F) return 0;
        return sMap ? (sMap[sid & 63] || 0) : (sid & 63);
      };
      const packed = new Uint8Array(vc * 48);
      const dv = new DataView(packed.buffer);
      const vBytes = new Uint8Array(v.buffer, v.byteOffset, vc * 32);
      for (let vi = 0; vi < vc; vi++) {
        const off = vi * 48;
        packed.set(vBytes.subarray(vi * 32, vi * 32 + 32), off);
        dv.setInt16(off + 32, 32767, true);
        dv.setInt16(off + 34, 0, true);
        dv.setInt16(off + 36, 0, true);
        dv.setInt16(off + 38, 32767, true);
        const sA = mesh.surfaceIds[vi];
        const lA = mapLayer(sA);
        let lB = lA;
        let wB = 0;
        if (gDim * gDim === vc) {
          const r = Math.floor(vi / gDim);
          const c = vi % gDim;
          let diffN = 0;
          const nbs = [
            r > 0 ? mesh.surfaceIds[vi - gDim] : sA,
            r + 1 < gDim ? mesh.surfaceIds[vi + gDim] : sA,
            c > 0 ? mesh.surfaceIds[vi - 1] : sA,
            c + 1 < gDim ? mesh.surfaceIds[vi + 1] : sA
          ];
          for (const ns of nbs) {
            if (ns !== sA && ns !== 0x3F) {
              lB = mapLayer(ns);
              diffN++;
            }
          }
          if (diffN > 0) wB = Math.min(128, diffN * 32);
        }
        packed[off + 40] = lA;
        packed[off + 41] = lB;
        packed[off + 42] = wB;
        packed[off + 43] = 255;
      }
      vertexData = packed;
    }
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
        vertexStride,
        gpuVertexBuffer: this.backend.createBuffer('vertex', vertexData, 'static'),
        gpuIndexBuffer: this.backend.createBuffer('index', grouped.indices, 'static')
      }
    };
  },


  sampleHeight(webX, webZ) {
    const cx = Math.floor(webX / this.chunkSize);
    const cz = Math.floor(webZ / this.chunkSize);
    const tile = this.terrainTiles.get(`${cx},${cz}`);
    if (tile?.mesh && this.wasm?.constructor?.sampleHeightFromTerrainMesh) {
      const h = this.wasm.constructor.sampleHeightFromTerrainMesh(tile.mesh, webX, webZ);
      return Number.isFinite(h) ? h : undefined;
    }
    if (this.coarseTerrain?.mesh && this.wasm?.constructor?.sampleHeightFromTerrainMesh) {
      const h = this.wasm.constructor.sampleHeightFromTerrainMesh(this.coarseTerrain.mesh, webX, webZ);
      return Number.isFinite(h) ? h : undefined;
    }
    return undefined;
  },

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

};
