// frontend/js/scene/streaming/TerrainTileBuilder.js
// Terrain coarse backdrop, 128m H32 tiles with CryEngine cover.ctc high-res cover maps,
// per-tile surfaceId lookup grid, 64x1 per-surface LUT, bilinear detail Texture2DArray, and depth-aware water plane.

import { Mat4 } from '../Math3D.js';
import {
  parseTerrainCoverCtc,
  extractChunkCoverTextureFromCtc,
  resampleRgbaBilinear,
  normalizeTerrainDetailRgba,
  buildTerrainSurfaceLutRgba,
  buildDepthAwareWaterMesh
} from './TerrainCoverCtcDecoder.js';

export function resampleRgba(rgba, srcW, srcH, dstW, dstH) {
  return resampleRgbaBilinear(rgba, srcW, srcH, dstW, dstH);
}

export function normalizeDetailRgba(rgba, pixelCount) {
  return normalizeTerrainDetailRgba(rgba, pixelCount, 0.42);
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
      // Grid cells align with 128m detail chunks so the backdrop can be cut out cleanly where detail tiles exist.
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
        const invWorld = 1.0 / Math.max(1.0, this.mapWorldSize);
        for (let i = 0; i < verts.length; i += 8) {
          verts[i + 1] -= 0.45; // Avoid Z-fighting beneath detailed 128m tiles
          // Verified CryEngine cover_low_000.dds UV orientation (R^2 = 0.58 vs 0.027): u = CryY/S, v = CryX/S
          verts[i + 6] = Math.max(0.0, Math.min(1.0, (-verts[i + 2]) * invWorld));
          verts[i + 7] = Math.max(0.0, Math.min(1.0, verts[i + 0] * invWorld));
        }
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
        // Rebuild subdivided water plane now that terrain heightfield is available for shoreline depth alpha
        this._initWaterPlane();
      }
    } catch {}
  },

  async _loadTerrainCoverCtc() {
    if (!this.levelName || !this.wasm?.readEntryBytesAsync) return;
    const ctcPath = `levels/${this.levelName}/terrain/cover.ctc`;
    try {
      const raw = await this.wasm.readEntryBytesAsync(ctcPath);
      if (this._disposed || !raw || raw.byteLength < 2052) return;
      const parsed = parseTerrainCoverCtc(raw, this.mapWorldSize);
      if (!parsed) return;
      this._coverCtc = parsed;
      this.stats.coverCtcLoaded = true;
      // Upgrade any already-built terrain tiles from coarse cover_low_000.dds to native 1m/px cover.ctc
      for (const tile of this.terrainTiles.values()) {
        if (!tile.hasCtcCover) {
          this._upgradeTileWithCoverCtc(tile);
        }
      }
    } catch {}
  },

  async _loadWorldWaterTextures() {
    if (!this.wasm?.loadDdsFromPakAsync || !this.backend?.createRawTexture) return;
    try {
      await this.wasm.locateAndMountMissingPaks?.(['textures/waterbump.dds', 'textures/water_ripples.dds']);
      const [bumpDesc, rippleDesc] = await Promise.all([
        this.wasm.loadDdsFromPakAsync('textures/waterbump.dds').catch(() => null),
        this.wasm.loadDdsFromPakAsync('textures/water_ripples.dds').catch(() => null)
      ]);
      if (this._disposed) return;
      if (bumpDesc) this.waterBumpTex = this.backend.createRawTexture(bumpDesc);
      if (rippleDesc) this.waterRipplesTex = this.backend.createRawTexture(rippleDesc);
      this._waterMaterialBundle = {
        diffuse: this.waterRipplesTex || null,
        normal: this.waterBumpTex || null,
        waterTint: Array.isArray(this.levelWaterTint) ? this.levelWaterTint : [0.10, 0.35, 0.36],
        specularGain: 2.0,
        detailArrayScales: [0.35, 0.35]
      };
    } catch {}
  },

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
        const rgbaData = normalizeTerrainDetailRgba(desc.rgbaData, desc.width * desc.height, 0.42);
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
      const LAYER_SIZE = this.detailLayerSize || 512;
      const layerRgbas = [];
      const layerSpecs = [];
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
        layerRgbas.push(resampleRgbaBilinear(norm.rgbaData, norm.width, norm.height, LAYER_SIZE, LAYER_SIZE));
        layerSpecs.push(t);
        scaleSumX += Number(t.detailScaleX) || 0.15;
        scaleSumY += Number(t.detailScaleY) || Number(t.detailScaleX) || 0.15;
        scaleN++;
      }
      if (layerRgbas.length > 0) {
        if (this.terrainDetailArrayTex) {
          this.backend?.deleteTexture?.(this.terrainDetailArrayTex);
        }
        if (this.terrainSurfaceLutTex) {
          this.backend?.deleteTexture?.(this.terrainSurfaceLutTex);
        }
        this.terrainDetailArrayTex = this.backend.createTextureArray(layerRgbas, LAYER_SIZE, LAYER_SIZE);
        const lutRgba = buildTerrainSurfaceLutRgba(layerSpecs);
        this.terrainSurfaceLutTex = this.backend.createRawTexture({
          width: 64,
          height: 1,
          rgbaData: lutRgba,
          clamp: true,
          noMips: true,
          generateMips: false,
          filterNearest: true
        });
        const avgScaleX = scaleN > 0 ? (scaleSumX / scaleN) : 0.15;
        const avgScaleY = scaleN > 0 ? (scaleSumY / scaleN) : 0.15;
        this._terrainDetailArrayBundle = {
          diffuse: this.terrainTextureGpu || null,
          specular: this.terrainSurfaceLutTex,
          detailArray: this.terrainDetailArrayTex,
          detailArrayScales: [avgScaleX, avgScaleY]
        };
        // Rebuild surfaceId lookup textures on tiles built before surface mapping arrived
        for (const tile of this.terrainTiles.values()) {
          this._rebuildTileSurfaceIdTex(tile);
        }
      }
    }
    this.stats.detailLayers = texByPath.size;
  },

  _initWaterPlane() {
    const wl = Number(this.levelInfo?.waterLevel);
    if (!Number.isFinite(wl) || wl <= 0.5 || !this.backend?.createBuffer) return;
    if (this.waterPlane?.gpuMesh) {
      this.backend.deleteBuffer?.(this.waterPlane.gpuMesh);
    }
    const S = this.mapWorldSize;
    const hFn = this.coarseTerrain?.mesh ? ((wx, wz) => this.sampleHeight(wx, wz)) : null;
    const wm = buildDepthAwareWaterMesh(wl, S, hFn, 64);
    this.waterPlane = {
      waterLevel: wl,
      modelMatrix: Mat4.create(),
      gpuMesh: {
        vertexCount: wm.vertexCount,
        indexCount: wm.indexCount,
        indexType: 32,
        vertexStride: wm.vertexStride,
        gpuVertexBuffer: this.backend.createBuffer('vertex', wm.vertices48, 'static'),
        gpuIndexBuffer: this.backend.createBuffer('index', wm.indices, 'static')
      }
    };
  },

  _packTileVertices48(mesh, minCryX, minCryY, useCtcUv, ctcDim = 128) {
    const v = mesh.vertices;
    const vc = mesh.vertexCount;
    const gDim = Math.max(2, Math.round(Math.sqrt(vc)));
    const s = this.chunkSize;
    const invWorld = 1.0 / Math.max(1.0, this.mapWorldSize);
    const invS = 1.0 / Math.max(1.0, s);
    const invG = 1.0 / Math.max(1, gDim - 1);
    const sMap = this._surfaceLayerById;
    const mapLayer = (sid) => (sid === 0x3F ? 0 : (sMap ? (sMap[sid & 63] || 0) : (sid & 63)));

    const packed = new Uint8Array(vc * 48);
    const dv = new DataView(packed.buffer);
    const vBytes = new Uint8Array(v.buffer, v.byteOffset, vc * 32);

    for (let vi = 0; vi < vc; vi++) {
      const off = vi * 48;
      packed.set(vBytes.subarray(vi * 32, vi * 32 + 32), off);
      const wx = v[vi * 8 + 0];
      const wy = -v[vi * 8 + 2];
      let tu, tv;
      if (useCtcUv) {
        // Half-texel inset within 128x128 tile cover texture so adjacent chunks stitch seamlessly
        const lu = Math.max(0.0, Math.min(1.0, (wy - minCryY) * invS));
        const lv = Math.max(0.0, Math.min(1.0, (wx - minCryX) * invS));
        tu = (0.5 + lu * (ctcDim - 1)) / ctcDim;
        tv = (0.5 + lv * (ctcDim - 1)) / ctcDim;
      } else {
        tu = Math.max(0.0, Math.min(1.0, wy * invWorld));
        tv = Math.max(0.0, Math.min(1.0, wx * invWorld));
      }
      dv.setFloat32(off + 24, tu, true);
      dv.setFloat32(off + 28, tv, true);
      dv.setInt16(off + 32, 32767, true);
      dv.setInt16(off + 34, 0, true);
      dv.setInt16(off + 36, 0, true);
      dv.setInt16(off + 38, 32767, true);

      const gy = Math.floor(vi / gDim);
      const gx = vi - gy * gDim;
      const lA = mesh.surfaceIds ? mapLayer(mesh.surfaceIds[vi]) : 0;
      // vcolor.rg = exact normalized tile grid coordinate for shader 4-tap textureLoad(surfaceIdTex)
      packed[off + 40] = Math.round(gx * invG * 255);
      packed[off + 41] = Math.round(gy * invG * 255);
      packed[off + 42] = lA;
      packed[off + 43] = 255;
    }
    return packed;
  },

  _createTileSurfaceIdTex(mesh) {
    if (!mesh?.surfaceIds || !this.backend?.createRawTexture) return null;
    const vc = mesh.vertexCount;
    const gDim = Math.round(Math.sqrt(vc));
    if (gDim < 2 || gDim * gDim !== vc) return null;
    const sMap = this._surfaceLayerById;
    const mapLayer = (sid) => (sid === 0x3F ? 0 : (sMap ? (sMap[sid & 63] || 0) : (sid & 63)));
    const rgba = new Uint8Array(vc * 4);
    for (let i = 0; i < vc; i++) {
      const l = mapLayer(mesh.surfaceIds[i]);
      const o = i * 4;
      rgba[o] = l;
      rgba[o + 1] = l;
      rgba[o + 2] = 0;
      rgba[o + 3] = 255;
    }
    return this.backend.createRawTexture({
      width: gDim,
      height: gDim,
      rgbaData: rgba,
      clamp: true,
      noMips: true,
      generateMips: false,
      filterNearest: true
    });
  },

  _rebuildTileSurfaceIdTex(tile) {
    if (!tile?.mesh || !this.backend?.createRawTexture) return;
    if (tile.surfaceIdTex) this.backend.deleteTexture?.(tile.surfaceIdTex);
    tile.surfaceIdTex = this._createTileSurfaceIdTex(tile.mesh);
    tile._splatBundle = null;
  },

  _upgradeTileWithCoverCtc(tile) {
    if (!tile || !this._coverCtc || !this.backend?.createRawTexture || !this.backend?.createBuffer) return;
    const needRgba = !this.backend?.capabilities?.textureCompressionBC;
    const ctcDesc = extractChunkCoverTextureFromCtc(this._coverCtc, tile.minCryX, tile.minCryY, this.chunkSize, needRgba);
    if (!ctcDesc) return;
    const covTex = this.backend.createRawTexture(ctcDesc);
    if (!covTex) return;
    if (tile.coverTex) this.backend.deleteTexture?.(tile.coverTex);
    tile.coverTex = covTex;
    tile.hasCtcCover = true;
    tile._splatBundle = null;
    if (tile.gpuMesh?.vertexStride === 48 && tile.mesh) {
      const packed = this._packTileVertices48(tile.mesh, tile.minCryX, tile.minCryY, true, ctcDesc.width);
      const oldVb = tile.gpuMesh.gpuVertexBuffer;
      tile.gpuMesh.gpuVertexBuffer = this.backend.createBuffer('vertex', packed, 'static');
      if (oldVb) this.backend.deleteBuffer?.(oldVb);
    }
  },

  _disposeTileGpuResources(tile) {
    if (!tile || !this.backend) return;
    if (tile.gpuMesh) this.backend.deleteBuffer?.(tile.gpuMesh);
    if (tile.coverTex) {
      this.backend.deleteTexture?.(tile.coverTex);
      tile.coverTex = null;
    }
    if (tile.surfaceIdTex) {
      this.backend.deleteTexture?.(tile.surfaceIdTex);
      tile.surfaceIdTex = null;
    }
    tile._splatBundle = null;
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
    let coverTex = null;
    let ctcDim = 128;
    if (this._coverCtc && this.backend?.createRawTexture) {
      const needRgba = !this.backend?.capabilities?.textureCompressionBC;
      const ctcDesc = extractChunkCoverTextureFromCtc(this._coverCtc, minCryX, minCryY, s, needRgba);
      if (ctcDesc) {
        coverTex = this.backend.createRawTexture(ctcDesc);
        ctcDim = ctcDesc.width || 128;
      }
    }

    let vertexStride = 32;
    let vertexData = mesh.vertices;
    let surfaceIdTex = null;
    if (mesh.surfaceIds && mesh.vertexCount >= 4) {
      vertexStride = 48;
      vertexData = this._packTileVertices48(mesh, minCryX, minCryY, Boolean(coverTex), ctcDim);
      surfaceIdTex = this._createTileSurfaceIdTex(mesh);
    } else {
      const fixedVerts = mesh.vertices.slice();
      const invWorld = 1.0 / Math.max(1.0, this.mapWorldSize);
      for (let i = 0; i < fixedVerts.length; i += 8) {
        fixedVerts[i + 6] = Math.max(0.0, Math.min(1.0, (-fixedVerts[i + 2]) * invWorld));
        fixedVerts[i + 7] = Math.max(0.0, Math.min(1.0, fixedVerts[i + 0] * invWorld));
      }
      vertexData = fixedVerts;
    }

    return {
      key: `${cx},${cz}`,
      cx,
      cz,
      minCryX,
      minCryY,
      mesh,
      coverTex,
      hasCtcCover: Boolean(coverTex),
      surfaceIdTex,
      _splatBundle: null,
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
