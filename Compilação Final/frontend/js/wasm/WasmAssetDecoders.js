// frontend/js/wasm/WasmAssetDecoders.js
// Binary CGF mesh, DDS texture, H32 terrain heightmap, LevelData XML & 0x0747 material bundle decoders.

export const wasmAssetDecoderMethods = {
  loadCgfFromPak(virtualPath, scale = 0.04) {
    if (!this.initialized) throw new Error('WASM not initialized');
    const ok = this._withCStr(virtualPath, (p) => this.module._aion_load_cgf_from_pak(p, scale));
    if (!ok) return null;
    return this._extractLastMesh(virtualPath);
  },

  async loadCgfFromPakAsync(virtualPath, scale = 0.04) {
    if (!virtualPath) return null;
    if (!this._decodedCgfCache) this._decodedCgfCache = new Map();
    const cacheKey = `${String(virtualPath).toLowerCase()}@${Number(scale).toFixed(4)}`;
    if (this._decodedCgfCache.has(cacheKey)) {
      const hit = this._decodedCgfCache.get(cacheKey);
      if (hit && (hit.vertices?.length > 0 || hit.collisionVertices?.length > 0)) {
        this._decodedCgfCache.delete(cacheKey);
        this._decodedCgfCache.set(cacheKey, hit);
        return hit;
      }
      this._decodedCgfCache.delete(cacheKey);
    }
    const ready = await this.ensureEntryAvailable(virtualPath);
    if (!ready) return null;
    const mesh = this.loadCgfFromPak(virtualPath, scale);
    this.evictCachedEntry(virtualPath);
    if (mesh && mesh.vertexCount <= 32768) {
      if (this._decodedCgfCache.size >= 160) {
        const oldestKey = this._decodedCgfCache.keys().next().value;
        if (oldestKey !== undefined) this._decodedCgfCache.delete(oldestKey);
      }
      this._decodedCgfCache.set(cacheKey, mesh);
    }
    return mesh;
  },

  loadCgfBytes(debugName, arrayBuffer, scale = 0.04) {
    if (!this.initialized) throw new Error('WASM not initialized');
    const bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
    const ptr = this.module._malloc(bytes.byteLength);
    try {
      this.module.HEAPU8.set(bytes, ptr);
      const ok = this._withCStr(debugName, (namePtr) => {
        return this.module._aion_load_cgf_bytes(namePtr, ptr, bytes.byteLength, scale);
      });
      if (!ok) return null;
      return this._extractLastMesh(debugName);
    } finally {
      this.module._free(ptr);
    }
  },

  _extractLastMesh(name) {
    const m = this.module;
    const vertexCount = m._aion_mesh_get_vertex_count();
    const indexCount = m._aion_mesh_get_index_count();
    const cgfVersion = m._aion_mesh_get_cgf_version();
    const chunkCount = m._aion_mesh_get_chunk_count();
    const primaryTexture = m.UTF8ToString(m._aion_mesh_get_primary_texture());
    const normalTexture = m.UTF8ToString(m._aion_mesh_get_mtl_normal_texture());
    const specularTexture = m.UTF8ToString(m._aion_mesh_get_mtl_specular_texture());
    const emissiveTexture = m.UTF8ToString(m._aion_mesh_get_mtl_emissive_texture());
    const shaderName = m.UTF8ToString(m._aion_mesh_get_mtl_shader());
    const bounds = [0, 1, 2, 3, 4, 5].map((i) => m._aion_mesh_get_bound(i));

    const vtxPtr = m._aion_mesh_get_vertices_ptr();
    const idxPtr = m._aion_mesh_get_indices_ptr();
    const collisionVertexCount = typeof m._aion_mesh_get_collision_vertex_count === 'function'
      ? m._aion_mesh_get_collision_vertex_count()
      : 0;
    const collisionIndexCount = typeof m._aion_mesh_get_collision_index_count === 'function'
      ? m._aion_mesh_get_collision_index_count()
      : 0;
    const colVtxPtr = collisionVertexCount > 0 && typeof m._aion_mesh_get_collision_vertices_ptr === 'function'
      ? m._aion_mesh_get_collision_vertices_ptr()
      : 0;
    const colIdxPtr = collisionIndexCount > 0 && typeof m._aion_mesh_get_collision_indices_ptr === 'function'
      ? m._aion_mesh_get_collision_indices_ptr()
      : 0;

    const hasVisual = Boolean(vtxPtr && idxPtr && vertexCount > 0 && indexCount > 0);
    const hasCollision = Boolean(colVtxPtr && colIdxPtr && collisionVertexCount > 0 && collisionIndexCount > 0);
    if (!hasVisual && !hasCollision) {
      return null;
    }

    const vertices = hasVisual
      ? new Float32Array(m.HEAPF32.buffer, vtxPtr, vertexCount * 8).slice()
      : new Float32Array(0);
    const vtx48Bytes = (hasVisual && typeof m._aion_mesh_get_vertices48_bytes === 'function')
      ? m._aion_mesh_get_vertices48_bytes()
      : 0;
    const vtx48Ptr = (vtx48Bytes > 0 && typeof m._aion_mesh_get_vertices48_ptr === 'function')
      ? m._aion_mesh_get_vertices48_ptr()
      : 0;
    const vertices48 = (vtx48Ptr && vtx48Bytes === vertexCount * 48)
      ? new Uint8Array(m.HEAPU8.buffer, vtx48Ptr, vtx48Bytes).slice()
      : null;
    const indices = hasVisual
      ? new Uint32Array(m.HEAPU32.buffer, idxPtr, indexCount).slice()
      : new Uint32Array(0);
    const collisionVertices = hasCollision
      ? new Float32Array(m.HEAPF32.buffer, colVtxPtr, collisionVertexCount * 3).slice()
      : null;
    const collisionIndices = hasCollision
      ? new Uint32Array(m.HEAPU32.buffer, colIdxPtr, collisionIndexCount).slice()
      : null;
    const submeshes = [];
    const smCount = typeof m._aion_mesh_get_submesh_count === 'function' ? m._aion_mesh_get_submesh_count() : 0;
    for (let i = 0; i < smCount; i++) {
      submeshes.push({
        firstIndex: m._aion_mesh_get_submesh_first_index(i),
        indexCount: m._aion_mesh_get_submesh_index_count(i),
        material: {
          shaderName: m.UTF8ToString(m._aion_mesh_get_submesh_shader(i)),
          diffuseTex: m.UTF8ToString(m._aion_mesh_get_submesh_diffuse_tex(i)),
          normalTex: m.UTF8ToString(m._aion_mesh_get_submesh_normal_tex(i)),
          specularTex: m.UTF8ToString(m._aion_mesh_get_submesh_specular_tex(i)),
          emissiveTex: m.UTF8ToString(m._aion_mesh_get_submesh_emissive_tex(i)),
          specLevel: m._aion_mesh_get_submesh_param(i, 0),
          specShininess: m._aion_mesh_get_submesh_param(i, 1),
          selfIllum: m._aion_mesh_get_submesh_param(i, 2),
          opacity: m._aion_mesh_get_submesh_param(i, 3),
          alphaTest: m._aion_mesh_get_submesh_param(i, 4),
          twoSided: m._aion_mesh_get_submesh_param(i, 5) > 0.5,
          additive: m._aion_mesh_get_submesh_param(i, 6) > 0.5
        }
      });
    }

    return {
      name,
      vertexCount,
      indexCount,
      cgfVersion,
      chunkCount,
      primaryTexture,
      material: {
        shaderName,
        diffuseTex: primaryTexture,
        normalTex: normalTexture,
        specularTex: specularTexture,
        emissiveTex: emissiveTexture,
        specLevel: m._aion_mesh_get_mtl_param(0),
        specShininess: m._aion_mesh_get_mtl_param(1),
        selfIllum: m._aion_mesh_get_mtl_param(2),
        opacity: m._aion_mesh_get_mtl_param(3),
        alphaTest: m._aion_mesh_get_mtl_param(4),
        diffuseColor: [
          m._aion_mesh_get_mtl_param(5),
          m._aion_mesh_get_mtl_param(6),
          m._aion_mesh_get_mtl_param(7)
        ]
      },
      submeshes,
      bounds,
      vertices,
      vertices48,
      indices,
      isCollisionOnly: !hasVisual && hasCollision,
      collisionVertexCount,
      collisionIndexCount,
      collisionVertices,
      collisionIndices
    };
  },

  loadDdsFromPak(virtualPath, options = {}) {
    if (!this.initialized) throw new Error('WASM not initialized');
    const wantRgba = options.wantRgbaFallback !== false ? 1 : 0;
    const ok = this._withCStr(virtualPath, (p) =>
      typeof this.module._aion_load_dds_from_pak_ex === 'function'
        ? this.module._aion_load_dds_from_pak_ex(p, wantRgba)
        : this.module._aion_load_dds_from_pak(p)
    );
    if (!ok) return null;
    return this._extractLastTexture(virtualPath);
  },

  async loadDdsFromPakAsync(virtualPath, options = {}) {
    if (!virtualPath) return null;
    if (!this._decodedDdsCache) this._decodedDdsCache = new Map();
    const wantRgba = options.wantRgbaFallback !== false;
    const cacheKey = `${String(virtualPath).toLowerCase()}@${wantRgba ? 'rgba' : 'bc'}`;
    if (this._decodedDdsCache.has(cacheKey)) {
      const hit = this._decodedDdsCache.get(cacheKey);
      this._decodedDdsCache.delete(cacheKey);
      this._decodedDdsCache.set(cacheKey, hit);
      return hit;
    }
    const ready = await this.ensureEntryAvailable(virtualPath);
    if (!ready) return null;
    const tex = this.loadDdsFromPak(virtualPath, options);
    this.evictCachedEntry(virtualPath);
    if (tex) {
      const byteSize = (tex.rgbaAllData?.byteLength || tex.rgbaData?.byteLength || 0)
        + (tex.bcAllData?.byteLength || tex.bcData?.byteLength || 0);
      if (byteSize > 0 && byteSize <= 2 * 1024 * 1024) {
        if (this._decodedDdsCache.size >= 240) {
          const oldestKey = this._decodedDdsCache.keys().next().value;
          if (oldestKey !== undefined) this._decodedDdsCache.delete(oldestKey);
        }
        this._decodedDdsCache.set(cacheKey, tex);
      }
    }
    return tex;
  },

  loadDdsBytes(arrayBuffer, name = 'memory.dds', options = {}) {
    if (!this.initialized) throw new Error('WASM not initialized');
    const wantRgba = options.wantRgbaFallback !== false ? 1 : 0;
    const bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
    const ptr = this.module._malloc(bytes.byteLength);
    try {
      this.module.HEAPU8.set(bytes, ptr);
      const ok = this._withCStr(name, () =>
        typeof this.module._aion_load_dds_bytes_ex === 'function'
          ? this.module._aion_load_dds_bytes_ex(ptr, bytes.byteLength, wantRgba)
          : this.module._aion_load_dds_bytes(ptr, bytes.byteLength)
      );
      if (!ok) return null;
      return this._extractLastTexture(name);
    } finally {
      this.module._free(ptr);
    }
  },

  _extractLastTexture(name) {
    const m = this.module;
    const width = m._aion_tex_get_width();
    const height = m._aion_tex_get_height();
    const mipCount = m._aion_tex_get_mip_count();
    const validMipCount = typeof m._aion_tex_get_valid_mip_count === 'function'
      ? Math.max(1, m._aion_tex_get_valid_mip_count())
      : 1;
    const isCubemap = typeof m._aion_tex_get_is_cubemap === 'function'
      ? Boolean(m._aion_tex_get_is_cubemap())
      : false;
    const faceCount = typeof m._aion_tex_get_face_count === 'function'
      ? Math.max(1, m._aion_tex_get_face_count())
      : 1;
    const bcFormat = m._aion_tex_get_bc_format();
    const bcBytesPerRow = m._aion_tex_get_bc_bytes_per_row();
    const bcSize = m._aion_tex_get_bc_size();
    const bcPtr = m._aion_tex_get_bc_ptr();
    const bcTotalSize = typeof m._aion_tex_get_bc_total_size === 'function' ? m._aion_tex_get_bc_total_size() : bcSize;
    const bcTotalPtr = typeof m._aion_tex_get_bc_total_ptr === 'function' ? m._aion_tex_get_bc_total_ptr() : bcPtr;
    const rgbaSize = m._aion_tex_get_rgba_size();
    const rgbaPtr = m._aion_tex_get_rgba_ptr();
    const rgbaTotalSize = typeof m._aion_tex_get_rgba_total_size === 'function' ? m._aion_tex_get_rgba_total_size() : rgbaSize;
    const rgbaTotalPtr = typeof m._aion_tex_get_rgba_total_ptr === 'function' ? m._aion_tex_get_rgba_total_ptr() : rgbaPtr;

    const bcAllData = (bcTotalPtr && bcTotalSize > 0)
      ? new Uint8Array(m.HEAPU8.buffer, bcTotalPtr, bcTotalSize).slice()
      : null;
    const bcData = bcAllData
      ? (bcSize > 0 && bcSize <= bcAllData.byteLength ? bcAllData.subarray(0, bcSize) : bcAllData)
      : null;

    const rgbaAllData = (rgbaTotalPtr && rgbaTotalSize > 0)
      ? new Uint8Array(m.HEAPU8.buffer, rgbaTotalPtr, rgbaTotalSize).slice()
      : null;
    const rgbaData = rgbaAllData
      ? (rgbaSize > 0 && rgbaSize <= rgbaAllData.byteLength ? rgbaAllData.subarray(0, rgbaSize) : rgbaAllData)
      : null;

    let levels = null;
    if (typeof m._aion_tex_get_mip_param === 'function') {
      const totalLevels = faceCount * validMipCount;
      levels = [];
      for (let i = 0; i < totalLevels; i++) {
        levels.push({
          face: m._aion_tex_get_mip_param(i, 0),
          mip: m._aion_tex_get_mip_param(i, 1),
          width: m._aion_tex_get_mip_param(i, 2),
          height: m._aion_tex_get_mip_param(i, 3),
          offset: m._aion_tex_get_mip_param(i, 4),
          byteSize: m._aion_tex_get_mip_param(i, 5),
          bytesPerRow: m._aion_tex_get_mip_param(i, 6),
          rgbaOffset: m._aion_tex_get_mip_param(i, 7),
          rgbaByteSize: m._aion_tex_get_mip_param(i, 8)
        });
      }
    }

    return {
      name,
      width,
      height,
      mipCount,
      validMipCount,
      isCubemap,
      faceCount,
      bcFormat,
      bcBytesPerRow,
      bcData,
      bcAllData,
      rgbaData,
      rgbaAllData,
      levels
    };
  },

  buildTerrainH32FromPak(virtualPath, gridRes = 96, worldSize = 180.0, heightScale = 0.008) {
    if (!this.initialized) throw new Error('WASM not initialized');
    const ok = this._withCStr(virtualPath, (p) => {
      return this.module._aion_build_h32_from_pak(p, gridRes, worldSize, heightScale);
    });
    if (!ok) return null;

    const m = this.module;
    const sourceDim = m._aion_terrain_get_source_dim();
    const vertexCount = m._aion_terrain_get_vertex_count();
    const indexCount = m._aion_terrain_get_index_count();
    const vtxPtr = m._aion_terrain_get_vertices_ptr();
    const idxPtr = m._aion_terrain_get_indices_ptr();
    if (!vtxPtr || !idxPtr || vertexCount === 0 || indexCount === 0) {
      return null;
    }

    return {
      name: virtualPath,
      sourceDim,
      vertexCount,
      indexCount,
      vertices: new Float32Array(m.HEAPF32.buffer, vtxPtr, vertexCount * 8).slice(),
      indices: new Uint32Array(m.HEAPU32.buffer, idxPtr, indexCount).slice()
    };
  },

  async buildTerrainH32FromPakAsync(virtualPath, gridRes = 96, worldSize = 180.0, heightScale = 0.008) {
    const ready = await this.ensureEntryAvailable(virtualPath);
    if (!ready) return null;
    return this.buildTerrainH32FromPak(virtualPath, gridRes, worldSize, heightScale);
  },

  buildTerrainRegionFromH32FromPak(
    virtualPath,
    gridRes = 192,
    mapWorldSize = 3072.0,
    heightScale = 0.03125,
    centerCryX = 0.0,
    centerCryY = 0.0,
    regionSpan = 1024.0
  ) {
    if (!this.initialized) throw new Error('WASM not initialized');
    const ok = this._withCStr(virtualPath, (p) => {
      return this.module._aion_build_h32_region_from_pak(
        p,
        gridRes,
        mapWorldSize,
        heightScale,
        centerCryX,
        centerCryY,
        regionSpan
      );
    });
    if (!ok) return null;

    const m = this.module;
    const sourceDim = m._aion_terrain_get_source_dim();
    const vertexCount = m._aion_terrain_get_vertex_count();
    const indexCount = m._aion_terrain_get_index_count();
    const vtxPtr = m._aion_terrain_get_vertices_ptr();
    const idxPtr = m._aion_terrain_get_indices_ptr();
    if (!vtxPtr || !idxPtr || vertexCount === 0 || indexCount === 0) {
      return null;
    }

    return {
      name: virtualPath,
      sourceDim,
      mapWorldSize,
      centerCryX,
      centerCryY,
      regionSpan,
      vertexCount,
      indexCount,
      vertices: new Float32Array(m.HEAPF32.buffer, vtxPtr, vertexCount * 8).slice(),
      indices: new Uint32Array(m.HEAPU32.buffer, idxPtr, indexCount).slice()
    };
  },

  async buildTerrainRegionFromH32FromPakAsync(
    virtualPath,
    gridRes = 192,
    mapWorldSize = 3072.0,
    heightScale = 0.03125,
    centerCryX = 0.0,
    centerCryY = 0.0,
    regionSpan = 1024.0
  ) {
    const ready = await this.ensureEntryAvailable(virtualPath);
    if (!ready) return null;
    return this.buildTerrainRegionFromH32FromPak(
      virtualPath,
      gridRes,
      mapWorldSize,
      heightScale,
      centerCryX,
      centerCryY,
      regionSpan
    );
  },

  buildTerrainTileFromH32FromPak(
    virtualPath,
    tileVerts = 65,
    mapWorldSize = 3072.0,
    heightScale = 0.03125,
    minCryX = 0.0,
    minCryY = 0.0,
    tileSpan = 128.0
  ) {
    if (!this.initialized) throw new Error('WASM not initialized');
    const m = this.module;
    if (typeof m._aion_build_h32_tile_from_pak !== 'function') {
      return this.buildTerrainRegionFromH32FromPak(virtualPath, tileVerts, mapWorldSize, heightScale, minCryX + tileSpan * 0.5, minCryY + tileSpan * 0.5, tileSpan);
    }
    const ok = this._withCStr(virtualPath, (p) =>
      m._aion_build_h32_tile_from_pak(p, tileVerts, mapWorldSize, heightScale, minCryX, minCryY, tileSpan)
    );
    if (!ok) return null;
    const sourceDim = m._aion_terrain_get_source_dim();
    const vertexCount = m._aion_terrain_get_vertex_count();
    const indexCount = m._aion_terrain_get_index_count();
    const vtxPtr = m._aion_terrain_get_vertices_ptr();
    const idxPtr = m._aion_terrain_get_indices_ptr();
    const surfPtr = typeof m._aion_terrain_get_surface_ids_ptr === 'function' ? m._aion_terrain_get_surface_ids_ptr() : 0;
    if (!vtxPtr || !idxPtr || vertexCount === 0 || indexCount === 0) return null;
    return {
      name: virtualPath,
      sourceDim,
      mapWorldSize,
      minCryX,
      minCryY,
      tileSpan,
      vertexCount,
      indexCount,
      vertices: new Float32Array(m.HEAPF32.buffer, vtxPtr, vertexCount * 8).slice(),
      indices: new Uint32Array(m.HEAPU32.buffer, idxPtr, indexCount).slice(),
      surfaceIds: surfPtr ? new Uint8Array(m.HEAPU8.buffer, surfPtr, vertexCount).slice() : new Uint8Array(vertexCount)
    };
  },

  async buildTerrainTileFromH32FromPakAsync(virtualPath, tileVerts = 65, mapWorldSize = 3072.0, heightScale = 0.03125, minCryX = 0.0, minCryY = 0.0, tileSpan = 128.0) {
    const ready = await this.ensureEntryAvailable(virtualPath);
    if (!ready) return null;
    return this.buildTerrainTileFromH32FromPak(virtualPath, tileVerts, mapWorldSize, heightScale, minCryX, minCryY, tileSpan);
  },

  async parseLevelDataXml(levelName = 'lf1') {
    const clean = String(levelName || '').trim().toLowerCase();
    if (!clean) return null;
    const relPath = `levels/${clean}/leveldata.xml`;
    await this.locateAndMountMissingPaks?.([relPath]);
    const bytes = await this.readEntryBytesAsync(relPath);
    if (!bytes || bytes.byteLength === 0) return null;
    const text = new TextDecoder('utf-8').decode(bytes);
    const m = text.match(/<LevelInfo\s+([^>]+?)\/?>/i);
    if (!m) return null;
    const attrs = this._parseXmlAttrMap(m[1]);
    const unitSize = Number(attrs.HeightmapUnitSize) || 2;
    const xSize = Number(attrs.HeightmapXSize) || 1536;
    const ySize = Number(attrs.HeightmapYSize) || xSize;

    const vegetationFiles = [];
    const vegBlockMatch = text.match(/<Vegetation>([\s\S]*?)<\/Vegetation>/i);
    if (vegBlockMatch) {
      for (const om of vegBlockMatch[1].matchAll(/<Object\s+([^>]+?)\/?>/gi)) {
        const oa = this._parseXmlAttrMap(om[1]);
        if (oa.FileName) {
          vegetationFiles.push(oa.FileName.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase());
        }
      }
    }

    const surfaceTypes = [];
    const surfBlockMatch = text.match(/<SurfaceTypes>([\s\S]*?)<\/SurfaceTypes>/i);
    if (surfBlockMatch) {
      for (const sm of surfBlockMatch[1].matchAll(/<SurfaceType\s+([^>]+?)\/?>/gi)) {
        const sa = this._parseXmlAttrMap(sm[1]);
        surfaceTypes.push({
          name: sa.Name || '',
          detailTexture: (sa.DetailTexture || '').replace(/\\/g, '/').toLowerCase(),
          detailScaleX: Number(sa.DetailScaleX) || 1,
          detailScaleY: Number(sa.DetailScaleY) || 1,
          offsetU: Number(sa.Offset_U) || 0,
          offsetV: Number(sa.Offset_V) || 0,
          // CryEngine detail projection: Z = top-down (0), X (1), Y (2) for cliff/vertical layers
          projAxis: ({ Z: 0, X: 1, Y: 2 })[String(sa.ProjAxis || '').trim().toUpperCase()] ??
            ({ 2: 0, 0: 1, 1: 2 })[String(sa.ProjectAxis ?? '').trim()] ?? 0
        });
      }
    }

    const musicLibraries = [];
    const musBlockMatch = text.match(/<MusicLibrary>([\s\S]*?)<\/MusicLibrary>/i);
    if (musBlockMatch) {
      for (const lm of musBlockMatch[1].matchAll(/<Library\s+([^>]+?)\/?>/gi)) {
        const la = this._parseXmlAttrMap(lm[1]);
        if (la.File) {
          musicLibraries.push({ file: la.File.replace(/\\/g, '/').trim(), name: la.Name || '' });
        }
      }
    }

    return {
      name: attrs.Name || clean,
      unitSize,
      xSize,
      ySize,
      mapWorldSize: xSize * unitSize,
      waterLevel: Number(attrs.WaterLevel) || 0,
      vegetationFiles,
      surfaceTypes,
      musicLibraries
    };
  },

  /**
   * Resolves diffuse + companion AION maps (_ddn normal, _sp specular, _illum emissive)
   * from CGF 0x0747 material descriptors and mounted PAK entries.
   */
  async loadMaterialBundleForMesh(cgfMesh, diffuseOverride = null, ddsEntries = null, skipLocate = false) {
    const expandTexCandidates = (rawTex) => {
      const clean = String(rawTex || '').trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
      if (!clean) return [];
      const list = [clean];
      if (clean.includes('/mesh/')) list.push(clean.replace('/mesh/', '/texture/'));
      return list;
    };
    const mtlRaw = cgfMesh?.material || {};
    if (!skipLocate) {
      const locateSet = new Set();
      for (const ref of [diffuseOverride, mtlRaw.diffuseTex, mtlRaw.normalTex, mtlRaw.specularTex, mtlRaw.emissiveTex]) {
        for (const cand of expandTexCandidates(ref)) locateSet.add(cand);
      }
      // Also request companion _ddn / _sp / _illum / _mask maps when diffuse is known
      const primaryRef = diffuseOverride || mtlRaw.diffuseTex;
      if (primaryRef && /\.dds$/i.test(String(primaryRef))) {
        const stem = String(primaryRef).trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase().replace(/\.dds$/i, '');
        for (const suf of ['_ddn.dds', '_sp.dds', '_illum.dds', '_glow.dds', '_mask.dds']) {
          for (const cand of expandTexCandidates(stem + suf)) locateSet.add(cand);
        }
      }
      if (locateSet.size > 0) {
        await this.locateAndMountMissingPaks?.([...locateSet]);
      }
    }
    const vfsIdx = (!ddsEntries && typeof this._ensureEntryIndex === 'function') ? this._ensureEntryIndex() : null;
    const allDds = ddsEntries || (vfsIdx ? null : this.listEntries('.dds'));
    const normDds = (e) => String(e).replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
    const findMatch = (candidate, exactDirOnly = false) => {
      if (!candidate) return null;
      const cleanFull = normDds(candidate);
      if (vfsIdx) {
        const exact = vfsIdx.ddsByFull.get(cleanFull);
        if (exact) return exact;
        if (cleanFull.includes('/mesh/')) {
          const alt = vfsIdx.ddsByFull.get(cleanFull.replace('/mesh/', '/texture/'));
          if (alt) return alt;
        }
        if (exactDirOnly) return null;
        const slash = cleanFull.lastIndexOf('/');
        const base = slash >= 0 ? cleanFull.slice(slash + 1) : cleanFull;
        return vfsIdx.ddsByBase.get(base) || null;
      }
      const exactFull = allDds.find((e) => normDds(e) === cleanFull);
      if (exactFull) return exactFull;
      const texAlt = cleanFull.includes('/mesh/') ? cleanFull.replace('/mesh/', '/texture/') : null;
      if (texAlt) {
        const altMatch = allDds.find((e) => normDds(e) === texAlt);
        if (altMatch) return altMatch;
      }
      if (exactDirOnly) return null;
      const base = cleanFull.split('/').pop();
      return allDds.find((e) => normDds(e).split('/').pop() === base) || null;
    };
    const findDdsPredicate = (fn) => {
      if (vfsIdx) {
        for (let i = 0; i < vfsIdx.ddsList.length; i++) {
          if (fn(vfsIdx.ddsList[i].low)) return vfsIdx.ddsList[i].orig;
        }
        return null;
      }
      return allDds.find((e) => fn(e.toLowerCase())) || null;
    };

    const mtl = cgfMesh?.material || {};
    let diffPath = diffuseOverride
      ? (findMatch(diffuseOverride) || diffuseOverride)
      : findMatch(mtl.diffuseTex);

    if (!diffPath && cgfMesh?.name) {
      const stem = cgfMesh.name.replace(/\.cgf$/i, '').replace(/_lod\d+$/i, '').toLowerCase();
      const baseStem = stem.replace(/(\d)a_/, '$1_');
      const stemOnly = stem.split('/').pop();
      const baseStemOnly = baseStem.split('/').pop();
      diffPath =
        findMatch(`${stemOnly}.dds`) ||
        findMatch(`${baseStemOnly}.dds`) ||
        findDdsPredicate((b) =>
          (b.includes(stemOnly) || b.includes(baseStemOnly)) && !/_ddn\.dds$|_sp\.dds$|_illum\.dds$|_ilum\.dds$|_mask\.dds$|_matid\.dds$/i.test(b)
        ) ||
        null;
    }

    const diffStemFull = diffPath ? diffPath.replace(/\.dds$/i, '').replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase() : '';
    const diffBase = diffStemFull ? diffStemFull.split('/').pop() : '';
    const stemBase = diffBase.replace(/_d\d+$/i, '');

    const normPath =
      (diffStemFull && findMatch(diffStemFull + '_ddn.dds')) ||
      findMatch(mtl.normalTex) ||
      (stemBase ? findDdsPredicate((b) => b.startsWith(stemBase) && b.endsWith('_ddn.dds')) : null) ||
      null;

    let specPath =
      (diffStemFull && findMatch(diffStemFull + '_sp.dds')) ||
      findMatch(mtl.specularTex) ||
      (stemBase ? findDdsPredicate((b) => b.startsWith(stemBase) && b.endsWith('_sp.dds')) : null) ||
      null;

    let illumPath =
      (diffStemFull && findMatch(diffStemFull + '_glow.dds', true)) ||
      findMatch(mtl.emissiveTex) ||
      (diffStemFull && findMatch(diffStemFull + '_illum.dds')) ||
      (stemBase ? findDdsPredicate((b) => b.startsWith(stemBase) && b.endsWith('_illum.dds')) : null) ||
      null;

    // Suppress non-emissive channel masks (in Aion Classic 5.0 CryEngine 1.x, Aion_Char_Lux and general
    // objects/pc, objects/npc, objects/monster *_illum.dds files pack specular/mask scalars primarily in G/B,
    // NOT raw RGB emissive color). Preserve genuine RGB emissive glow maps on Flame/WeaponFlame shaders,
    // OpacityShiftLayer spectral aura submeshes, and explicit *_aura.dds / *_glow.dds assets.
    const shaderLow = String(mtl.shaderName || '').toLowerCase();
    const meshRefLow = `${diffPath || ''} ${cgfMesh?.path || ''} ${cgfMesh?.name || ''}`.replace(/\\/g, '/').toLowerCase();
    const isBodySkinOrHair = /aion_ch_face|aion_ch_hair|aion_ch_eye/.test(shaderLow)
      || /(?:^|\/|\s)(?:[ld][mf]\d{2,3}_(?:face|hair|eye|body|hand|foot|leg|emblem)|guild_emblem_)/i.test(diffBase || meshRefLow);
    const isAuraOrGlowSub = /opacityshiftlayer/.test(shaderLow) || /_(?:aura|glow)\.dds$/i.test(diffPath || '');
    const isFlameGlowShader = /aion_char_flame|aion_char_weaponflame/.test(shaderLow);
    const isCharLuxShader = /aion_char_lux/.test(shaderLow) && !isBodySkinOrHair;
    const isExplicitGlowFile = Boolean(illumPath && /_(?:aura|glow)\.dds$/i.test(illumPath));
    const isCharMaterial = /(?:^|\/|\s)objects\/(?:pc|npc|monster)\//i.test(meshRefLow)
      || /aion_char(?!.*(?:flame|lux))|aion_ch_|aiondiffuse/i.test(shaderLow);
    const isLoginPlatformMask = Boolean(illumPath && /loginpaltform_illum|loginplatform.*_illum|_matid\.dds$/i.test(illumPath));
    const hasExplicitSelfIllum = isFlameGlowShader || isCharLuxShader || isExplicitGlowFile || (!isCharMaterial && Number(mtl.selfIllum) > 0.05);
    if (isAuraOrGlowSub && diffPath) {
      illumPath = diffPath;
    } else if (illumPath && (
      isLoginPlatformMask ||
      (isBodySkinOrHair && !isFlameGlowShader && !isExplicitGlowFile) ||
      /_i\.dds$/i.test(illumPath) ||
      (isCharMaterial && !isFlameGlowShader && !isCharLuxShader && !isExplicitGlowFile && /_il?lum\.dds$/i.test(illumPath)) ||
      (!hasExplicitSelfIllum && (/_illum\.dds$/i.test(illumPath) || /_ilum\.dds$/i.test(illumPath)))
    )) {
      if ((isCharMaterial || isBodySkinOrHair) && !specPath && /_i\.dds$/i.test(illumPath)) specPath = illumPath;
      illumPath = null;
    }

    // AION character tint mask (<diffuse>_mask.dds): R = skin, G = hair, B = dye area.
    const maskPath = (diffStemFull && findMatch(diffStemFull + '_mask.dds')) || null;

    const ddsOpts = { wantRgbaFallback: this.preferBcNative ? false : true };
    const [diffuse, normal, specular, emissive, tintMask] = await Promise.all([
      diffPath ? this.loadDdsFromPakAsync(diffPath, ddsOpts) : Promise.resolve(null),
      normPath ? this.loadDdsFromPakAsync(normPath, ddsOpts) : Promise.resolve(null),
      specPath ? this.loadDdsFromPakAsync(specPath, ddsOpts) : Promise.resolve(null),
      illumPath ? this.loadDdsFromPakAsync(illumPath, ddsOpts) : Promise.resolve(null),
      maskPath ? this.loadDdsFromPakAsync(maskPath, ddsOpts) : Promise.resolve(null)
    ]);

    // Negative selfIllum encodes NCSoft CryCG sampleIRRAD channel-packed modes (R=FlameMask, G=fScattering, B=fIrradiance):
    //   (-10, 0) => AION_Char_Flame / WeaponFlame; <= -10 => Aion_Char_Lux neutral albedo irradiance.
    let effSelfIllum = Number(mtl.selfIllum) || 0.0;
    if (emissive && !isAuraOrGlowSub && !isExplicitGlowFile) {
      if (isFlameGlowShader) effSelfIllum = -2.4;
      else if (isCharLuxShader) effSelfIllum = -10.65;
    } else if (emissive && effSelfIllum <= 0.001) {
      effSelfIllum = isAuraOrGlowSub ? 2.0 : (isExplicitGlowFile ? 1.45 : effSelfIllum);
    }
    const forceAdditiveGlow = Boolean(isAuraOrGlowSub && /_(?:aura|glow)\.dds$/i.test(diffPath || ''));

    return {
      diffuse,
      normal,
      specular,
      emissive,
      tintMask,
      shaderName: mtl.shaderName || '',
      opacity: forceAdditiveGlow ? 0.86 : (mtl.opacity ?? 1.0),
      alphaTest: forceAdditiveGlow ? 0.0 : (mtl.alphaTest ?? 0.0),
      additive: forceAdditiveGlow || Boolean(mtl.additive),
      twoSided: forceAdditiveGlow ? true : mtl.twoSided,
      diffuseColor: mtl.diffuseColor || [1, 1, 1],
      specLevel: mtl.specLevel ?? 0.28,
      specShininess: mtl.specShininess ?? 36.0,
      selfIllum: effSelfIllum
    };
  },

  async loadSubmeshMaterialsForMesh(cgfMesh, ddsEntries = null) {
    const subs = Array.isArray(cgfMesh?.submeshes) ? cgfMesh.submeshes : [];
    if (subs.length <= 1) {
      const bundle = await this.loadMaterialBundleForMesh(cgfMesh, null, ddsEntries, Boolean(ddsEntries));
      return [bundle];
    }
    if (!ddsEntries) {
      const batchRefs = new Set();
      const pushRef = (r) => {
        const clean = String(r || '').trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
        if (!clean) return;
        batchRefs.add(clean);
        if (clean.includes('/mesh/')) batchRefs.add(clean.replace('/mesh/', '/texture/'));
      };
      const pushDiffuseAndCompanions = (r) => {
        pushRef(r);
        const clean = String(r || '').trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
        if (!clean || !clean.endsWith('.dds')) return;
        const stem = clean.slice(0, -4);
        for (const sfx of ['_ddn.dds', '_sp.dds', '_illum.dds', '_glow.dds', '_mask.dds']) pushRef(stem + sfx);
      };
      pushDiffuseAndCompanions(cgfMesh.material?.diffuseTex);
      for (const r of [cgfMesh.material?.normalTex, cgfMesh.material?.specularTex, cgfMesh.material?.emissiveTex]) {
        pushRef(r);
      }
      for (const sm of subs) {
        const m = sm.material || {};
        pushDiffuseAndCompanions(m.diffuseTex);
        pushRef(m.normalTex);
        pushRef(m.specularTex);
        pushRef(m.emissiveTex);
      }
      if (batchRefs.size > 0) {
        await this.locateAndMountMissingPaks?.([...batchRefs]);
      }
    }
    const bundles = [];
    for (const sm of subs) {
      const pseudoMesh = {
        name: cgfMesh.name,
        path: cgfMesh.path || cgfMesh.name || '',
        material: { ...(cgfMesh.material || {}), ...(sm.material || {}) }
      };
      const bundle = await this.loadMaterialBundleForMesh(pseudoMesh, sm.material?.diffuseTex || null, ddsEntries, true);
      bundle.twoSided = bundle.twoSided ?? sm.material?.twoSided;
      bundle.additive = Boolean(bundle.additive || sm.material?.additive);
      bundles.push(bundle);
    }
    return bundles;
  }

  // ---------- Etapa 3: CryAnimation Multi-Entity Pool + .cal + .caf (0x0826..0x0829) + .cga + GPU Skinning + BoneAttachments ----------
};
