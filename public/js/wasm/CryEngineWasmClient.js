// public/js/wasm/CryEngineWasmClient.js
// Native Browser CryEngine WebAssembly Runtime Bridge (Fase 2).
// Features:
//  - Streaming Central-Directory PAK VFS via HTTP Range (206) & File.slice() (multi-GB zero-RAM mount)
//  - Per-entry decompression inside CryEngine WASM (NCSOFT 32B XOR + CrySystem/zlib)
//  - Structured AION 0x0747 material parsing (diffuse, _ddn normal, _sp specular, _illum emissive)
//  - Real H32 heightmap terrain + cover_low_000.dds albedo & OPFS/IndexedDB caching

export class CryEngineWasmClient {
  constructor(options = {}) {
    this.module = null;
    this.initialized = false;
    this.version = '';
    this.mountedPaks = [];
    this.streamSources = new Map(); // pakName -> { kind: 'url'|'file', url?, file?, totalBytes }
    const isBrowser = typeof window !== 'undefined';
    this._wasmCacheBust = isBrowser ? '?v=phase5' : '';
    this.wasmUrl = options.wasmUrl || `../../wasm/aion_cryengine.js${this._wasmCacheBust}`;
    this.assetCache = options.assetCache || null;
    this.bytesFetchedOverNetwork = 0;
  }

  async init() {
    if (this.initialized && this.module) {
      return this;
    }
    const modUrl = new URL(this.wasmUrl, import.meta.url).href;
    const factoryMod = await import(modUrl);
    const createWasm = factoryMod.default || factoryMod.createAionCryEngineWasm;
    if (typeof createWasm !== 'function') {
      throw new Error('Failed to load createAionCryEngineWasm module factory.');
    }
    const moduleOpts = this._wasmCacheBust
      ? {
          locateFile: (file) =>
            new URL(`../../wasm/${file}${file.endsWith('.wasm') ? this._wasmCacheBust : ''}`, import.meta.url).href
        }
      : undefined;
    this.module = await createWasm(moduleOpts);
    const ok = this.module._aion_wasm_init();
    if (!ok) {
      throw new Error('aion_wasm_init() returned failure.');
    }
    this.version = this.module.UTF8ToString(this.module._aion_wasm_version());
    this.initialized = true;
    return this;
  }

  _withCStr(str, fn) {
    const m = this.module;
    const bytes = m.lengthBytesUTF8(String(str || '')) + 1;
    const ptr = m._malloc(bytes);
    try {
      m.stringToUTF8(String(str || ''), ptr, bytes);
      return fn(ptr);
    } finally {
      m._free(ptr);
    }
  }

  getLogs() {
    if (!this.module) return '';
    return this.module.UTF8ToString(this.module._aion_wasm_get_logs());
  }

  mountPak(pakName, arrayBuffer) {
    if (!this.initialized || !this.module) {
      throw new Error('CryEngineWasmClient not initialized');
    }
    const bytes = arrayBuffer instanceof Uint8Array
      ? arrayBuffer
      : new Uint8Array(arrayBuffer);
    const m = this.module;
    const dataPtr = m._malloc(bytes.byteLength);
    try {
      m.HEAPU8.set(bytes, dataPtr);
      const ok = this._withCStr(pakName, (namePtr) => {
        return m._aion_pak_mount(namePtr, dataPtr, bytes.byteLength);
      });
      const totalEntries = m._aion_pak_get_entry_count();
      if (ok) {
        this.mountedPaks.push({ name: pakName, sizeBytes: bytes.byteLength, mode: 'memory' });
      }
      return { ok: Boolean(ok), totalEntries, mode: 'memory' };
    } finally {
      m._free(dataPtr);
    }
  }

  async _fetchRangeBytes(url, start, end) {
    const res = await fetch(url, {
      headers: { Range: `bytes=${start}-${end}` }
    });
    if (res.status !== 206 && res.status !== 200) {
      throw new Error(`Range HTTP ${res.status} for ${url}`);
    }
    const buf = await res.arrayBuffer();
    this.bytesFetchedOverNetwork += buf.byteLength;
    if (res.status === 200 && (end - start + 1) < buf.byteLength) {
      return new Uint8Array(buf.slice(start, end + 1));
    }
    return new Uint8Array(buf);
  }

  async mountPakStreamFromUrl(pakName, url, expectedSizeBytes = 0, supportsRangeHint = false) {
    await this.init();
    const m = this.module;

    // 1. Discover exact byte size and Range support via HEAD only if caller didn't provide metadata
    let totalBytes = expectedSizeBytes;
    let supportsRange = Boolean(supportsRangeHint);
    if (totalBytes <= 0 || !supportsRangeHint) {
      try {
        const headRes = await fetch(url, { method: 'HEAD' });
        if (headRes.ok) {
          const len = parseInt(headRes.headers.get('content-length') || '0', 10);
          if (len > 0) totalBytes = len;
          supportsRange = (headRes.headers.get('accept-ranges') || '').toLowerCase().includes('bytes');
        }
      } catch {}
    }

    // Fast path for tiny archives (< 250 KB) when cached/full download is trivial
    if (!supportsRange || (totalBytes > 0 && totalBytes <= 250000)) {
      const cacheKey = `byoc_full_${pakName}_${totalBytes}`;
      let fullBuf = this.assetCache ? await this.assetCache.getBinaryChunk(cacheKey) : null;
      if (!fullBuf) {
        const res = await fetch(url);
        if (!res.ok) return { ok: false, totalEntries: m._aion_pak_get_entry_count() };
        fullBuf = await res.arrayBuffer();
        this.bytesFetchedOverNetwork += fullBuf.byteLength;
        if (this.assetCache && fullBuf.byteLength > 0) {
          await this.assetCache.setBinaryChunk(cacheKey, fullBuf, { filename: pakName, size: fullBuf.byteLength });
        }
      }
      return this.mountPak(pakName, fullBuf);
    }

    // 2. Streaming Central-Directory mount (reads ONLY tail 64 KB EOCD + Central Directory)
    const cdCacheKey = `byoc_cd_${pakName}_${totalBytes}`;
    let cdRecord = null;
    if (this.assetCache) {
      const cachedCd = await this.assetCache.getBinaryChunk(cdCacheKey);
      if (cachedCd && cachedCd.byteLength > 8) {
        const hdr = new DataView(cachedCd instanceof ArrayBuffer ? cachedCd : cachedCd.buffer);
        const isAion = hdr.getUint32(0, true);
        const rawBytes = new Uint8Array(cachedCd instanceof ArrayBuffer ? cachedCd : cachedCd.buffer, 4);
        cdRecord = { cdBytes: rawBytes, isAion };
      }
    }

    if (!cdRecord) {
      const tailLen = Math.min(65536, totalBytes);
      const tailBytes = await this._fetchRangeBytes(url, totalBytes - tailLen, totalBytes - 1);
      const tp = m._malloc(tailBytes.byteLength);
      let cdOff = -1;
      let cdSize = 0;
      let isAion = 0;
      try {
        m.HEAPU8.set(tailBytes, tp);
        cdOff = m._aion_pak_probe_eocd(tp, tailBytes.byteLength, totalBytes);
        cdSize = m._aion_pak_get_probe_cd_size();
        isAion = m._aion_pak_get_probe_magic();
      } finally {
        m._free(tp);
      }
      if (cdOff < 0 || cdSize <= 0) {
        return { ok: false, totalEntries: m._aion_pak_get_entry_count() };
      }
      const cdBytes = await this._fetchRangeBytes(url, cdOff, cdOff + cdSize - 1);
      cdRecord = { cdBytes, isAion };
      if (this.assetCache && cdBytes.byteLength > 0) {
        const packed = new Uint8Array(4 + cdBytes.byteLength);
        new DataView(packed.buffer).setUint32(0, isAion, true);
        packed.set(cdBytes, 4);
        await this.assetCache.setBinaryChunk(cdCacheKey, packed.buffer, { filename: `${pakName}.cd`, size: packed.byteLength });
      }
    }

    const cp = m._malloc(cdRecord.cdBytes.byteLength);
    let ok = 0;
    try {
      m.HEAPU8.set(cdRecord.cdBytes, cp);
      ok = this._withCStr(pakName, (np) => m._aion_pak_mount_cd(np, cp, cdRecord.cdBytes.byteLength, cdRecord.isAion));
    } finally {
      m._free(cp);
    }

    if (ok) {
      this.streamSources.set(pakName, { kind: 'url', url, totalBytes });
      this.mountedPaks.push({
        name: pakName,
        sizeBytes: totalBytes,
        cdBytes: cdRecord.cdBytes.byteLength,
        mode: 'stream-range'
      });
    }
    return { ok: Boolean(ok), totalEntries: m._aion_pak_get_entry_count(), mode: 'stream-range' };
  }

  async mountPakStreamFromFile(file) {
    await this.init();
    const m = this.module;
    const totalBytes = file.size;

    const tailLen = Math.min(65536, totalBytes);
    const tailBytes = new Uint8Array(await file.slice(totalBytes - tailLen, totalBytes).arrayBuffer());
    const tp = m._malloc(tailBytes.byteLength);
    let cdOff = -1;
    let cdSize = 0;
    let isAion = 0;
    try {
      m.HEAPU8.set(tailBytes, tp);
      cdOff = m._aion_pak_probe_eocd(tp, tailBytes.byteLength, totalBytes);
      cdSize = m._aion_pak_get_probe_cd_size();
      isAion = m._aion_pak_get_probe_magic();
    } finally {
      m._free(tp);
    }
    if (cdOff < 0 || cdSize <= 0) {
      return { ok: false, totalEntries: m._aion_pak_get_entry_count() };
    }

    const cdBytes = new Uint8Array(await file.slice(cdOff, cdOff + cdSize).arrayBuffer());
    const cp = m._malloc(cdBytes.byteLength);
    let ok = 0;
    try {
      m.HEAPU8.set(cdBytes, cp);
      ok = this._withCStr(file.name, (np) => m._aion_pak_mount_cd(np, cp, cdBytes.byteLength, isAion));
    } finally {
      m._free(cp);
    }

    if (ok) {
      this.streamSources.set(file.name, { kind: 'file', file, totalBytes });
      this.mountedPaks.push({
        name: file.name,
        sizeBytes: totalBytes,
        cdBytes: cdBytes.byteLength,
        mode: 'file-slice'
      });
    }
    return { ok: Boolean(ok), totalEntries: m._aion_pak_get_entry_count(), mode: 'file-slice' };
  }

  async ensureEntryAvailable(virtualPath) {
    if (!this.initialized || !virtualPath) return false;
    const m = this.module;
    const isCached = this._withCStr(virtualPath, (p) => m._aion_pak_is_entry_cached(p));
    if (isCached) return true;

    let found = 0, localOff = 0, compSize = 0;
    let pakName = '';
    this._withCStr(virtualPath, (p) => {
      found = m._aion_pak_get_entry_meta(p, 0);
      if (found) {
        localOff = m._aion_pak_get_entry_meta(p, 1);
        compSize = m._aion_pak_get_entry_meta(p, 2);
        pakName = m.UTF8ToString(m._aion_pak_get_entry_pak_name(p));
      }
    });
    if (!found || !pakName) return false;

    const src = this.streamSources.get(pakName);
    if (!src) return false;

    const sliceKey = `byoc_slice_${pakName}_${virtualPath.replace(/[^a-zA-Z0-9._-]/g, '_').toLowerCase()}_${compSize}`;
    let sliceBytes = null;
    if (this.assetCache) {
      const cached = await this.assetCache.getBinaryChunk(sliceKey);
      if (cached && cached.byteLength > 0) {
        sliceBytes = new Uint8Array(cached instanceof ArrayBuffer ? cached : cached.buffer);
      }
    }

    if (!sliceBytes) {
      const sliceLen = Math.min(src.totalBytes - localOff, compSize + 512);
      if (src.kind === 'url') {
        sliceBytes = await this._fetchRangeBytes(src.url, localOff, localOff + sliceLen - 1);
      } else if (src.kind === 'file') {
        sliceBytes = new Uint8Array(await src.file.slice(localOff, localOff + sliceLen).arrayBuffer());
      }
      if (!sliceBytes || sliceBytes.byteLength === 0) return false;
      if (this.assetCache) {
        await this.assetCache.setBinaryChunk(sliceKey, sliceBytes.buffer, { filename: virtualPath, size: sliceBytes.byteLength });
      }
    }

    const sp = m._malloc(sliceBytes.byteLength);
    let ok = 0;
    try {
      m.HEAPU8.set(sliceBytes, sp);
      ok = this._withCStr(virtualPath, (p) => m._aion_pak_cache_entry_slice(p, sp, sliceBytes.byteLength));
    } finally {
      m._free(sp);
    }
    return Boolean(ok);
  }

  clearPaks() {
    if (!this.module) return;
    this.module._aion_pak_clear();
    this.mountedPaks = [];
    this.streamSources.clear();
  }

  listEntries(extFilter = null) {
    if (!this.module) return [];
    const count = this.module._aion_pak_get_entry_count();
    const entries = [];
    const extLower = extFilter ? String(extFilter).toLowerCase() : null;
    for (let i = 0; i < count; i++) {
      const name = this.module.UTF8ToString(this.module._aion_pak_get_entry_name(i));
      if (!extLower || name.toLowerCase().endsWith(extLower)) {
        entries.push(name);
      }
    }
    return entries;
  }

  loadCgfFromPak(virtualPath, scale = 0.04) {
    if (!this.initialized) throw new Error('WASM not initialized');
    const ok = this._withCStr(virtualPath, (p) => this.module._aion_load_cgf_from_pak(p, scale));
    if (!ok) return null;
    return this._extractLastMesh(virtualPath);
  }

  async loadCgfFromPakAsync(virtualPath, scale = 0.04) {
    const ready = await this.ensureEntryAvailable(virtualPath);
    if (!ready) return null;
    return this.loadCgfFromPak(virtualPath, scale);
  }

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
  }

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
    if (!vtxPtr || !idxPtr || vertexCount === 0 || indexCount === 0) {
      return null;
    }

    const vertices = new Float32Array(m.HEAPF32.buffer, vtxPtr, vertexCount * 8).slice();
    const indices = new Uint32Array(m.HEAPU32.buffer, idxPtr, indexCount).slice();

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
      bounds,
      vertices,
      indices
    };
  }

  loadDdsFromPak(virtualPath) {
    if (!this.initialized) throw new Error('WASM not initialized');
    const ok = this._withCStr(virtualPath, (p) => this.module._aion_load_dds_from_pak(p));
    if (!ok) return null;
    return this._extractLastTexture(virtualPath);
  }

  async loadDdsFromPakAsync(virtualPath) {
    if (!virtualPath) return null;
    const ready = await this.ensureEntryAvailable(virtualPath);
    if (!ready) return null;
    return this.loadDdsFromPak(virtualPath);
  }

  loadDdsBytes(arrayBuffer, name = 'memory.dds') {
    if (!this.initialized) throw new Error('WASM not initialized');
    const bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
    const ptr = this.module._malloc(bytes.byteLength);
    try {
      this.module.HEAPU8.set(bytes, ptr);
      const ok = this._withCStr(name, () => this.module._aion_load_dds_bytes(ptr, bytes.byteLength));
      if (!ok) return null;
      return this._extractLastTexture(name);
    } finally {
      this.module._free(ptr);
    }
  }

  _extractLastTexture(name) {
    const m = this.module;
    const width = m._aion_tex_get_width();
    const height = m._aion_tex_get_height();
    const mipCount = m._aion_tex_get_mip_count();
    const bcFormat = m._aion_tex_get_bc_format();
    const bcBytesPerRow = m._aion_tex_get_bc_bytes_per_row();
    const bcSize = m._aion_tex_get_bc_size();
    const bcPtr = m._aion_tex_get_bc_ptr();
    const rgbaSize = m._aion_tex_get_rgba_size();
    const rgbaPtr = m._aion_tex_get_rgba_ptr();

    const bcData = (bcPtr && bcSize > 0)
      ? new Uint8Array(m.HEAPU8.buffer, bcPtr, bcSize).slice()
      : null;
    const rgbaData = (rgbaPtr && rgbaSize > 0)
      ? new Uint8Array(m.HEAPU8.buffer, rgbaPtr, rgbaSize).slice()
      : null;

    return {
      name,
      width,
      height,
      mipCount,
      bcFormat,
      bcBytesPerRow,
      bcData,
      rgbaData
    };
  }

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
  }

  async buildTerrainH32FromPakAsync(virtualPath, gridRes = 96, worldSize = 180.0, heightScale = 0.008) {
    const ready = await this.ensureEntryAvailable(virtualPath);
    if (!ready) return null;
    return this.buildTerrainH32FromPak(virtualPath, gridRes, worldSize, heightScale);
  }

  /**
   * Resolves diffuse + companion AION maps (_ddn normal, _sp specular, _illum emissive)
   * from CGF 0x0747 material descriptors and mounted PAK entries.
   */
  async loadMaterialBundleForMesh(cgfMesh, diffuseOverride = null, ddsEntries = null) {
    const allDds = ddsEntries || this.listEntries('.dds');
    const findMatch = (candidate) => {
      if (!candidate) return null;
      const base = candidate.replace(/\\/g, '/').split('/').pop().toLowerCase();
      return allDds.find((e) => e.replace(/\\/g, '/').split('/').pop().toLowerCase() === base) || null;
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
        allDds.find((e) => {
          const b = e.toLowerCase();
          return (b.includes(stemOnly) || b.includes(baseStemOnly)) && !/_ddn\.dds$|_sp\.dds$|_illum\.dds$|_ilum\.dds$|_mask\.dds$|_matid\.dds$/i.test(b);
        }) ||
        null;
    }

    const diffBase = diffPath ? diffPath.replace(/\.dds$/i, '').replace(/\\/g, '/').split('/').pop().toLowerCase() : '';
    const stemBase = diffBase.replace(/_d\d+$/i, '');

    const normPath =
      (diffBase && findMatch(diffBase + '_ddn.dds')) ||
      findMatch(mtl.normalTex) ||
      (stemBase ? allDds.find((e) => e.toLowerCase().startsWith(stemBase) && e.toLowerCase().endsWith('_ddn.dds')) : null) ||
      null;

    const specPath =
      (diffBase && findMatch(diffBase + '_sp.dds')) ||
      findMatch(mtl.specularTex) ||
      (stemBase ? allDds.find((e) => e.toLowerCase().startsWith(stemBase) && e.toLowerCase().endsWith('_sp.dds')) : null) ||
      null;

    const illumPath =
      (diffBase && findMatch(diffBase + '_illum.dds')) ||
      findMatch(mtl.emissiveTex) ||
      (stemBase ? allDds.find((e) => e.toLowerCase().startsWith(stemBase) && e.toLowerCase().endsWith('_illum.dds')) : null) ||
      null;

    const [diffuse, normal, specular, emissive] = await Promise.all([
      diffPath ? this.loadDdsFromPakAsync(diffPath) : Promise.resolve(null),
      normPath ? this.loadDdsFromPakAsync(normPath) : Promise.resolve(null),
      specPath ? this.loadDdsFromPakAsync(specPath) : Promise.resolve(null),
      illumPath ? this.loadDdsFromPakAsync(illumPath) : Promise.resolve(null)
    ]);

    return {
      diffuse,
      normal,
      specular,
      emissive,
      shaderName: mtl.shaderName || '',
      specLevel: mtl.specLevel ?? 0.28,
      specShininess: mtl.specShininess ?? 36.0,
      selfIllum: mtl.selfIllum ?? 0.0
    };
  }

  static createProceduralGridTerrain(gridRes = 48, worldSize = 140.0) {
    const verts = new Float32Array(gridRes * gridRes * 8);
    const indices = new Uint32Array((gridRes - 1) * (gridRes - 1) * 6);
    const half = worldSize * 0.5;
    for (let z = 0; z < gridRes; z++) {
      for (let x = 0; x < gridRes; x++) {
        const u = x / (gridRes - 1);
        const v = z / (gridRes - 1);
        const wx = -half + u * worldSize;
        const wz = -half + v * worldSize;
        const wy = Math.sin(wx * 0.08) * Math.cos(wz * 0.08) * 1.4;
        const idx = (z * gridRes + x) * 8;
        verts[idx + 0] = wx;
        verts[idx + 1] = wy;
        verts[idx + 2] = wz;
        verts[idx + 3] = 0;
        verts[idx + 4] = 1;
        verts[idx + 5] = 0;
        verts[idx + 6] = u * 8.0;
        verts[idx + 7] = v * 8.0;
      }
    }
    let k = 0;
    for (let z = 0; z < gridRes - 1; z++) {
      for (let x = 0; x < gridRes - 1; x++) {
        const i0 = z * gridRes + x;
        const i1 = i0 + 1;
        const i2 = (z + 1) * gridRes + x;
        const i3 = i2 + 1;
        indices[k++] = i0; indices[k++] = i2; indices[k++] = i1;
        indices[k++] = i1; indices[k++] = i2; indices[k++] = i3;
      }
    }
    return {
      name: 'atreia_baseline_grid',
      sourceDim: gridRes,
      vertexCount: gridRes * gridRes,
      indexCount: indices.length,
      vertices: verts,
      indices
    };
  }

  // ---------- Fase 3: CryAnimation (Skeleton + .caf 0x0829 + CrySkinFull) ----------
  async initAnimationSystem({
    skeletonPath = 'lf.cgf',
    cafPath = 'lf_nidle_001_loop.caf',
    slots = [],
    ddsEntries = null
  } = {}) {
    await this.init();
    const m = this.module;
    m._aion_anim_reset();

    if (!(await this.ensureEntryAvailable(skeletonPath))) return null;
    const skelOk = this._withCStr(skeletonPath, (p) => m._aion_anim_load_skeleton_from_pak(p));
    if (!skelOk) return null;

    let cafOk = false;
    if (cafPath && await this.ensureEntryAvailable(cafPath)) {
      cafOk = Boolean(this._withCStr(cafPath, (p) => m._aion_anim_load_caf_from_pak(p)));
    }

    const loadedSlots = [];
    const allDds = ddsEntries || this.listEntries('.dds');
    for (const s of slots) {
      if (!s?.path) continue;
      if (!(await this.ensureEntryAvailable(s.path))) continue;
      const ok = this._withCStr(s.path, (p) =>
        m._aion_anim_load_skinned_slot_from_pak(s.slot, p, s.scale ?? 0.018, s.rootOffsetY ?? 0.0)
      );
      if (!ok) continue;

      const vertexCount = m._aion_anim_slot_get_vertex_count(s.slot);
      const indexCount = m._aion_anim_slot_get_index_count(s.slot);
      const vtxPtr = m._aion_anim_slot_get_vertices_ptr(s.slot);
      const idxPtr = m._aion_anim_slot_get_indices_ptr(s.slot);
      if (!vtxPtr || !idxPtr || vertexCount === 0 || indexCount === 0) continue;

      const diffuseTex = m.UTF8ToString(m._aion_anim_slot_get_texture(s.slot, 0));
      const normalTex = m.UTF8ToString(m._aion_anim_slot_get_texture(s.slot, 1));
      const specularTex = m.UTF8ToString(m._aion_anim_slot_get_texture(s.slot, 2));
      const emissiveTex = m.UTF8ToString(m._aion_anim_slot_get_texture(s.slot, 3));
      const shaderName = m.UTF8ToString(m._aion_anim_slot_get_texture(s.slot, 4));
      const materialBundle = await this.loadMaterialBundleForMesh(
        {
          name: s.path,
          material: {
            shaderName,
            diffuseTex,
            normalTex,
            specularTex,
            emissiveTex,
            specLevel: m._aion_anim_slot_get_mtl_param(s.slot, 0),
            specShininess: m._aion_anim_slot_get_mtl_param(s.slot, 1),
            selfIllum: m._aion_anim_slot_get_mtl_param(s.slot, 2)
          }
        },
        s.diffuseOverride || null,
        allDds
      );

      loadedSlots.push({
        slot: s.slot,
        label: s.label || s.path,
        name: s.path,
        vertexCount,
        indexCount,
        vertices: new Float32Array(m.HEAPF32.buffer, vtxPtr, vertexCount * 8).slice(),
        indices: new Uint32Array(m.HEAPU32.buffer, idxPtr, indexCount).slice(),
        bounds: [0, 1, 2, 3, 4, 5].map((i) => m._aion_anim_slot_get_bound(s.slot, i)),
        materialBundle
      });
    }

    if (loadedSlots.length === 0) return null;

    m._aion_anim_update(0.0);
    for (const ls of loadedSlots) {
      const view = this.getSlotVerticesView(ls.slot);
      if (view) ls.vertices.set(view);
      ls.bounds = [0, 1, 2, 3, 4, 5].map((i) => m._aion_anim_slot_get_bound(ls.slot, i));
    }

    const boneCount = m._aion_anim_get_bone_count();
    const boneNames = [];
    for (let i = 0; i < boneCount; i++) {
      boneNames.push(m.UTF8ToString(m._aion_anim_get_bone_name(i)));
    }

    return {
      boneCount,
      controllerCount: m._aion_anim_get_controller_count(),
      duration: m._aion_anim_get_duration(),
      activeCaf: cafOk ? cafPath : '',
      boneNames,
      slots: loadedSlots
    };
  }

  async loadCafAnimation(virtualPath) {
    if (!this.initialized || !virtualPath) return { ok: false };
    if (!(await this.ensureEntryAvailable(virtualPath))) return { ok: false };
    const m = this.module;
    const ok = Boolean(this._withCStr(virtualPath, (p) => m._aion_anim_load_caf_from_pak(p)));
    if (ok) m._aion_anim_update(0.0);
    return {
      ok,
      cafPath: virtualPath,
      controllerCount: m._aion_anim_get_controller_count(),
      duration: m._aion_anim_get_duration()
    };
  }

  updateAnimation(timeSec) {
    if (!this.initialized) return false;
    return Boolean(this.module._aion_anim_update(timeSec));
  }

  getSlotVerticesView(slot) {
    if (!this.initialized) return null;
    const m = this.module;
    const vtxCount = m._aion_anim_slot_get_vertex_count(slot);
    const ptr = m._aion_anim_slot_get_vertices_ptr(slot);
    if (!ptr || vtxCount <= 0) return null;
    return new Float32Array(m.HEAPF32.buffer, ptr, vtxCount * 8);
  }

  getSlotBounds(slot) {
    if (!this.initialized) return [0, 0, 0, 0, 0, 0];
    const m = this.module;
    return [0, 1, 2, 3, 4, 5].map((i) => m._aion_anim_slot_get_bound(slot, i));
  }

  // ---------- Fase 3: CryPhysics + CryEntitySystem + brush.lst ----------
  async loadBrushScene(virtualPath = 'brush.lst', worldScale = 0.08) {
    if (!this.initialized) return null;
    if (!(await this.ensureEntryAvailable(virtualPath))) return null;
    const m = this.module;
    const ok = this._withCStr(virtualPath, (p) => m._aion_scene_parse_brush_lst_from_pak(p, worldScale));
    if (!ok) return null;

    const geomCount = m._aion_scene_get_brush_geom_count();
    const geoms = [];
    for (let i = 0; i < geomCount; i++) {
      geoms.push(m.UTF8ToString(m._aion_scene_get_brush_geom_name(i)));
    }
    const instCount = m._aion_scene_get_brush_instance_count();
    const instances = [];
    for (let i = 0; i < instCount; i++) {
      const ptr = m._aion_scene_get_brush_instance_matrix(i);
      const modelMatrix = ptr
        ? new Float32Array(m.HEAPF32.buffer, ptr, 16).slice()
        : new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
      instances.push({
        id: m._aion_scene_get_brush_instance_id(i),
        geomIndex: m._aion_scene_get_brush_instance_geom(i),
        modelMatrix
      });
    }
    return { geoms, instances };
  }

  registerPhysicsTerrainAndEntities(entities = []) {
    if (!this.initialized) return { ok: false, entityIds: [], entityCount: 0 };
    const m = this.module;
    m._aion_phys_reset();
    const terrainOk = Boolean(m._aion_phys_register_last_terrain());
    const entityIds = [];
    for (const ent of entities) {
      const minB = ent.minBounds || [-0.5, 0, -0.5];
      const maxB = ent.maxBounds || [0.5, 2.0, 0.5];
      const assignedId = this._withCStr(ent.label || 'Entity', (lp) =>
        m._aion_phys_register_box(
          lp,
          minB[0], minB[1], minB[2],
          maxB[0], maxB[1], maxB[2],
          ent.preferredId ?? -1
        )
      );
      entityIds.push(assignedId);
    }
    return {
      ok: terrainOk || entityIds.length > 0,
      terrainOk,
      entityIds,
      entityCount: m._aion_phys_get_entity_count()
    };
  }

  registerPhysicsEntityBox(label, minBounds, maxBounds, preferredId = -1) {
    if (!this.initialized) return -1;
    const minB = minBounds || [-0.5, 0, -0.5];
    const maxB = maxBounds || [0.5, 2.0, 0.5];
    return this._withCStr(label || 'Entity', (lp) =>
      this.module._aion_phys_register_box(
        lp,
        minB[0], minB[1], minB[2],
        maxB[0], maxB[1], maxB[2],
        preferredId
      )
    );
  }

  updatePhysicsEntityBox(entityId, minBounds, maxBounds) {
    if (!this.initialized || entityId < 0) return false;
    return Boolean(this.module._aion_phys_update_box(
      entityId,
      minBounds[0], minBounds[1], minBounds[2],
      maxBounds[0], maxBounds[1], maxBounds[2]
    ));
  }

  raycastWorld(origin, dir, maxDist = 300.0) {
    if (!this.initialized || !origin || !dir) return { hit: false };
    const m = this.module;
    const hit = m._aion_phys_raycast(origin[0], origin[1], origin[2], dir[0], dir[1], dir[2], maxDist);
    if (!hit) return { hit: false };
    return {
      hit: true,
      entityId: m._aion_phys_get_hit_entity_id(),
      isTerrain: Boolean(m._aion_phys_get_hit_is_terrain()),
      distance: m._aion_phys_get_hit_distance(),
      hitPos: [m._aion_phys_get_hit_vec(0), m._aion_phys_get_hit_vec(1), m._aion_phys_get_hit_vec(2)],
      hitNormal: [m._aion_phys_get_hit_vec(3), m._aion_phys_get_hit_vec(4), m._aion_phys_get_hit_vec(5)],
      label: m.UTF8ToString(m._aion_phys_get_hit_label())
    };
  }

  static sampleHeightFromTerrainMesh(terrain, wx, wz) {
    if (!terrain?.vertices || terrain.vertexCount < 4) return 0;
    const gridDim = Math.round(Math.sqrt(terrain.vertexCount));
    if (gridDim * gridDim !== terrain.vertexCount) return terrain.vertices[Math.floor(terrain.vertexCount / 2) * 8 + 1] || 0;
    const verts = terrain.vertices;
    const minX = verts[0];
    const maxX = verts[(gridDim - 1) * 8];
    const minZ = verts[2];
    const maxZ = verts[((gridDim - 1) * gridDim) * 8 + 2];
    const u = Math.max(0, Math.min(1, (wx - minX) / Math.max(1e-4, maxX - minX))) * (gridDim - 1);
    const v = Math.max(0, Math.min(1, (wz - minZ) / Math.max(1e-4, maxZ - minZ))) * (gridDim - 1);
    const ix = Math.min(gridDim - 2, Math.floor(u));
    const iz = Math.min(gridDim - 2, Math.floor(v));
    const fx = u - ix;
    const fz = v - iz;
    const h00 = verts[(iz * gridDim + ix) * 8 + 1] || 0;
    const h10 = verts[(iz * gridDim + ix + 1) * 8 + 1] || 0;
    const h01 = verts[((iz + 1) * gridDim + ix) * 8 + 1] || 0;
    const h11 = verts[((iz + 1) * gridDim + ix + 1) * 8 + 1] || 0;
    return (h00 * (1 - fx) + h10 * fx) * (1 - fz) + (h01 * (1 - fx) + h11 * fx) * fz;
  }

  // ---------- Fase 4: CryPak Raw Entry, CryFont (FreeType 2), CryInput, CrySoundSystem, CryScriptSystem (Lua 4.1) ----------
  async readEntryBytesAsync(virtualPath) {
    if (!this.initialized || !virtualPath) return null;
    if (!(await this.ensureEntryAvailable(virtualPath))) return null;
    const m = this.module;
    const size = this._withCStr(virtualPath, (p) => m._aion_pak_read_entry(p));
    if (!size) return null;
    const ptr = m._aion_pak_get_entry_data_ptr();
    if (!ptr) return null;
    return new Uint8Array(m.HEAPU8.buffer, ptr, size).slice();
  }

  async loadFontFromPakAsync(virtualPath = 'aionatreia.ttf') {
    if (!this.initialized || !virtualPath) return { ok: false };
    if (!(await this.ensureEntryAvailable(virtualPath))) return { ok: false };
    const m = this.module;
    const ok = Boolean(this._withCStr(virtualPath, (p) => m._aion_font_load_from_pak(p)));
    return {
      ok,
      fontName: m.UTF8ToString(m._aion_font_get_loaded_name()),
      familyName: m.UTF8ToString(m._aion_font_get_family_name()),
      glyphCount: m._aion_font_get_glyph_count()
    };
  }

  renderTextRgba(text, pixelHeight = 28, rgbaColor = 0xE6F4FFFF) {
    if (!this.initialized || !text) return null;
    const m = this.module;
    const ok = this._withCStr(text, (tp) => m._aion_font_render_text_rgba(tp, pixelHeight >>> 0, rgbaColor >>> 0));
    if (!ok) return null;
    const width = m._aion_font_get_width();
    const height = m._aion_font_get_height();
    const size = m._aion_font_get_rgba_size();
    const ptr = m._aion_font_get_rgba_ptr();
    if (!ptr || size === 0 || width === 0 || height === 0) return null;
    return {
      text,
      width,
      height,
      bcFormat: 0,
      rgbaData: new Uint8Array(m.HEAPU8.buffer, ptr, size).slice()
    };
  }

  feedKeyEvent(domCode, pressed, modifiers = 0) {
    if (!this.initialized || !domCode) return;
    this._withCStr(domCode, (cp) => this.module._aion_input_key_event(cp, pressed ? 1 : 0, modifiers | 0));
  }

  feedMouseMove(dx, dy, absX, absY) {
    if (!this.initialized) return;
    this.module._aion_input_mouse_move(dx || 0, dy || 0, absX || 0, absY || 0);
  }

  feedMouseButton(button, pressed, modifiers = 0) {
    if (!this.initialized) return;
    this.module._aion_input_mouse_button(button | 0, pressed ? 1 : 0, modifiers | 0);
  }

  feedMouseWheel(deltaZ) {
    if (!this.initialized) return;
    this.module._aion_input_mouse_wheel(deltaZ || 0);
  }

  feedGamepadState(lx, ly, rx, ry, buttonsMask = 0) {
    if (!this.initialized) return;
    this.module._aion_input_gamepad(lx || 0, ly || 0, rx || 0, ry || 0, buttonsMask >>> 0);
  }

  updateInput(hasFocus = true) {
    if (!this.initialized) return { actionMask: 0, moveX: 0, moveZ: 0, summary: 'IDLE', eventCount: 0 };
    const m = this.module;
    m._aion_input_update(hasFocus ? 1 : 0);
    return {
      actionMask: m._aion_input_get_action_mask(),
      moveX: m._aion_input_get_move_axis(0),
      moveZ: m._aion_input_get_move_axis(1),
      eventCount: m._aion_input_get_event_count(),
      summary: m.UTF8ToString(m._aion_input_get_action_summary())
    };
  }

  clearInput() {
    if (this.initialized) this.module._aion_input_clear();
  }

  async inspectOggFromPakAsync(virtualPath) {
    if (!this.initialized || !virtualPath) return { valid: false };
    if (!(await this.ensureEntryAvailable(virtualPath))) return { valid: false };
    const m = this.module;
    const valid = Boolean(this._withCStr(virtualPath, (p) => m._aion_sound_inspect_ogg_from_pak(p)));
    return {
      valid,
      sampleRate: m._aion_sound_get_ogg_sample_rate(),
      channels: m._aion_sound_get_ogg_channels(),
      bitrate: m._aion_sound_get_ogg_bitrate()
    };
  }

  inspectOggFromPak(virtualPath) {
    if (!this.initialized || !virtualPath) return { valid: false };
    const m = this.module;
    const valid = Boolean(this._withCStr(virtualPath, (p) => m._aion_sound_inspect_ogg_from_pak(p)));
    return {
      valid,
      sampleRate: m._aion_sound_get_ogg_sample_rate(),
      channels: m._aion_sound_get_ogg_channels(),
      bitrate: m._aion_sound_get_ogg_bitrate()
    };
  }

  playSound2D(pakEntryPath, volume = 0.85, loop = false) {
    if (!this.initialized || !pakEntryPath) return -1;
    return this._withCStr(pakEntryPath, (p) => this.module._aion_sound_play_2d(p, volume, loop ? 1 : 0));
  }

  playSound3D(pakEntryPath, pos = [0, 0, 0], volume = 0.9, loop = false, minDist = 2.0, maxDist = 45.0) {
    if (!this.initialized || !pakEntryPath) return -1;
    return this._withCStr(pakEntryPath, (p) =>
      this.module._aion_sound_play_3d(p, pos[0], pos[1], pos[2], volume, loop ? 1 : 0, minDist, maxDist)
    );
  }

  playMusic(pakEntryPath, volume = 0.55, loop = true) {
    if (!this.initialized || !pakEntryPath) return -1;
    return this._withCStr(pakEntryPath, (p) => this.module._aion_sound_play_music(p, volume, loop ? 1 : 0));
  }

  stopMusic() {
    if (this.initialized) this.module._aion_sound_stop_music();
  }

  setAudioListener(pos, forward, up) {
    if (!this.initialized) return;
    this.module._aion_sound_set_listener(
      pos[0], pos[1], pos[2],
      forward[0], forward[1], forward[2],
      up[0], up[1], up[2]
    );
  }

  setAudioVolumes(master, sfx, music) {
    if (this.initialized) this.module._aion_sound_set_volumes(master, sfx, music);
  }

  pollSoundCommands() {
    if (!this.initialized) return [];
    const m = this.module;
    const count = m._aion_sound_poll_cmd_count();
    if (!count) return [];
    const cmds = [];
    for (let i = 0; i < count; i++) {
      cmds.push({
        type: m._aion_sound_get_cmd_type(i),
        channelId: m._aion_sound_get_cmd_channel(i),
        loop: Boolean(m._aion_sound_get_cmd_loop(i)),
        path: m.UTF8ToString(m._aion_sound_get_cmd_path(i)),
        pos: [m._aion_sound_get_cmd_float(i, 0), m._aion_sound_get_cmd_float(i, 1), m._aion_sound_get_cmd_float(i, 2)],
        forward: [m._aion_sound_get_cmd_float(i, 3), m._aion_sound_get_cmd_float(i, 4), m._aion_sound_get_cmd_float(i, 5)],
        up: [m._aion_sound_get_cmd_float(i, 6), m._aion_sound_get_cmd_float(i, 7), m._aion_sound_get_cmd_float(i, 8)],
        volume: m._aion_sound_get_cmd_float(i, 9),
        minDist: m._aion_sound_get_cmd_float(i, 10),
        maxDist: m._aion_sound_get_cmd_float(i, 11)
      });
    }
    m._aion_sound_clear_cmds();
    return cmds;
  }

  evalLua(code) {
    if (!this.initialized || !code) return { ok: false, output: '', error: 'Not initialized', evalCount: 0 };
    const m = this.module;
    let ok = Boolean(this._withCStr(code, (cp) => m._aion_script_eval(cp)));
    let output = m.UTF8ToString(m._aion_script_get_output());
    let error = m.UTF8ToString(m._aion_script_get_error());
    if (!ok && !/^\s*(return|local|function|if|for|while|repeat|do)\b/i.test(code) && !code.includes('=') && !code.includes('\n')) {
      const exprOk = Boolean(this._withCStr(`return ${code}`, (cp) => m._aion_script_eval(cp)));
      if (exprOk) {
        ok = true;
        output = m.UTF8ToString(m._aion_script_get_output());
        error = '';
      }
    }
    return {
      ok,
      output,
      error,
      evalCount: m._aion_script_get_eval_count()
    };
  }

  async execLuaFromPakAsync(virtualPath) {
    if (!this.initialized || !virtualPath) return { ok: false };
    if (!(await this.ensureEntryAvailable(virtualPath))) return { ok: false };
    const m = this.module;
    const ok = Boolean(this._withCStr(virtualPath, (p) => m._aion_script_exec_pak_file(p)));
    return {
      ok,
      output: m.UTF8ToString(m._aion_script_get_output()),
      error: m.UTF8ToString(m._aion_script_get_error()),
      evalCount: m._aion_script_get_eval_count()
    };
  }

  getCVar(name) {
    if (!this.initialized || !name) return '';
    return this._withCStr(name, (np) => this.module.UTF8ToString(this.module._aion_script_get_cvar(np)));
  }

  // ---------- Fase 5: AION 0x80 Binary XML, External Materials & Strings.pak ----------
  resetXmlSystem() {
    if (this.initialized) this.module._aion_xml_reset();
  }

  decodeXmlBytes(virtualName, dataBytes) {
    if (!this.initialized || !dataBytes) return { ok: false, rootTag: '', nodeCount: 0, tree: null };
    const bytes = dataBytes instanceof Uint8Array ? dataBytes : new Uint8Array(dataBytes);
    if (bytes.byteLength === 0) return { ok: false, rootTag: '', nodeCount: 0, tree: null };
    const m = this.module;
    const ptr = m._malloc(bytes.byteLength);
    try {
      m.HEAPU8.set(bytes, ptr);
      const ok = Boolean(this._withCStr(virtualName || 'memory.xml', (np) => m._aion_xml_decode_bytes(np, ptr, bytes.byteLength)));
      const jsonStr = ok ? m.UTF8ToString(m._aion_xml_get_json()) : '';
      let tree = null;
      if (jsonStr) {
        try { tree = JSON.parse(jsonStr); } catch {}
      }
      return {
        ok,
        rootTag: m.UTF8ToString(m._aion_xml_get_root_tag()),
        nodeCount: m._aion_xml_get_node_count(),
        decodedCount: m._aion_xml_get_decoded_count(),
        tree
      };
    } finally {
      m._free(ptr);
    }
  }

  async decodeXmlFromPakAsync(virtualPath) {
    if (!this.initialized || !virtualPath) return { ok: false, rootTag: '', nodeCount: 0, tree: null };
    if (!(await this.ensureEntryAvailable(virtualPath))) return { ok: false, rootTag: '', nodeCount: 0, tree: null };
    const m = this.module;
    const ok = Boolean(this._withCStr(virtualPath, (p) => m._aion_xml_decode_from_pak(p)));
    const jsonStr = ok ? m.UTF8ToString(m._aion_xml_get_json()) : '';
    let tree = null;
    if (jsonStr) {
      try { tree = JSON.parse(jsonStr); } catch {}
    }
    return {
      ok,
      path: virtualPath,
      rootTag: m.UTF8ToString(m._aion_xml_get_root_tag()),
      nodeCount: m._aion_xml_get_node_count(),
      decodedCount: m._aion_xml_get_decoded_count(),
      tree
    };
  }

  async loadMaterialsFromPakAsync(virtualPath) {
    if (!this.initialized || !virtualPath) return { ok: false, materialCount: 0, materials: [] };
    if (!(await this.ensureEntryAvailable(virtualPath))) return { ok: false, materialCount: 0, materials: [] };
    const m = this.module;
    const ok = Boolean(this._withCStr(virtualPath, (p) => m._aion_xml_load_materials_from_pak(p)));
    let materials = [];
    try {
      materials = JSON.parse(m.UTF8ToString(m._aion_xml_get_materials_json()) || '[]');
    } catch {}
    return {
      ok,
      materialCount: m._aion_xml_get_material_count(),
      materials
    };
  }

  async loadStringsFromPakAsync(virtualPath) {
    if (!this.initialized || !virtualPath) return { count: 0, totalStrings: 0 };
    if (!(await this.ensureEntryAvailable(virtualPath))) return { count: 0, totalStrings: this.module._aion_xml_get_string_count() };
    const m = this.module;
    const count = this._withCStr(virtualPath, (p) => m._aion_xml_load_strings_from_pak(p));
    return { count, totalStrings: m._aion_xml_get_string_count() };
  }

  lookupString(strKey) {
    if (!this.initialized || !strKey) return '';
    return this._withCStr(strKey, (kp) => this.module.UTF8ToString(this.module._aion_xml_lookup_string(kp)));
  }

  fixupText(rawText) {
    if (!this.initialized || rawText === undefined || rawText === null) return String(rawText || '');
    return this._withCStr(String(rawText), (tp) => this.module.UTF8ToString(this.module._aion_xml_fixup_text(tp)));
  }

  // ---------- Fase 5: AION Classic 5.0 CryNet Wire Crypto & World Entities ----------
  resetNetSystem() {
    if (this.initialized) this.module._aion_net_reset();
  }

  resetLoginNet() {
    if (this.initialized) this.module._aion_net_login_reset();
  }

  resetGameNet() {
    if (this.initialized) this.module._aion_net_game_reset();
  }

  _copyTxFrame(frameLen) {
    if (!frameLen) return new Uint8Array(0);
    const m = this.module;
    const ptr = m._aion_net_get_tx_ptr();
    const sz = m._aion_net_get_tx_size();
    return new Uint8Array(m.HEAPU8.subarray(ptr, ptr + sz));
  }

  loginDecryptServerPacket(bodyBytes) {
    if (!this.initialized || !bodyBytes) return { ok: false, event: null };
    const bytes = bodyBytes instanceof Uint8Array ? bodyBytes : new Uint8Array(bodyBytes);
    const m = this.module;
    const ptr = m._malloc(Math.max(1, bytes.byteLength));
    try {
      if (bytes.byteLength > 0) m.HEAPU8.set(bytes, ptr);
      const ok = Boolean(m._aion_net_login_decrypt_server(ptr, bytes.byteLength));
      let event = null;
      if (ok) {
        try { event = JSON.parse(m.UTF8ToString(m._aion_net_get_last_event_json())); } catch {}
      }
      return {
        ok,
        event,
        status: m.UTF8ToString(m._aion_net_get_status_summary()),
        stateFlags: m._aion_net_get_state_flags()
      };
    } finally {
      m._free(ptr);
    }
  }

  loginBuildAuthGG() {
    if (!this.initialized) return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_login_build_auth_gg());
  }

  loginBuildLogin(username, password) {
    if (!this.initialized) return new Uint8Array(0);
    const m = this.module;
    return this._withCStr(username || '', (up) =>
      this._withCStr(password || '', (pp) =>
        this._copyTxFrame(m._aion_net_login_build_login(up, pp))
      )
    );
  }

  loginBuildServerList() {
    if (!this.initialized) return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_login_build_server_list());
  }

  loginBuildPlay(serverId = 1) {
    if (!this.initialized) return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_login_build_play(serverId >>> 0));
  }

  gameDecryptServerPacket(bodyBytes) {
    if (!this.initialized || !bodyBytes) return { ok: false, event: null };
    const bytes = bodyBytes instanceof Uint8Array ? bodyBytes : new Uint8Array(bodyBytes);
    const m = this.module;
    const ptr = m._malloc(Math.max(1, bytes.byteLength));
    try {
      if (bytes.byteLength > 0) m.HEAPU8.set(bytes, ptr);
      const ok = Boolean(m._aion_net_game_decrypt_server(ptr, bytes.byteLength));
      let event = null;
      if (ok) {
        try { event = JSON.parse(m.UTF8ToString(m._aion_net_get_last_event_json())); } catch {}
      }
      return {
        ok,
        event,
        status: m.UTF8ToString(m._aion_net_get_status_summary()),
        stateFlags: m._aion_net_get_state_flags()
      };
    } finally {
      m._free(ptr);
    }
  }

  gameBuildVersionCheck() {
    if (!this.initialized) return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_game_build_version());
  }

  gameBuildL2AuthCheck() {
    if (!this.initialized) return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_game_build_l2auth());
  }

  gameBuildCharacterList() {
    if (!this.initialized) return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_game_build_char_list());
  }

  gameBuildEnterWorld(objectId) {
    if (!this.initialized) return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_game_build_enter_world(objectId >>> 0));
  }

  gameBuildLevelReady() {
    if (!this.initialized) return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_game_build_level_ready());
  }

  gameBuildMove(x, y, z, heading = 0, mask = 0xE0, x2 = x, y2 = y, z2 = z) {
    if (!this.initialized) return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_game_build_move(x, y, z, heading >>> 0, mask >>> 0, x2, y2, z2));
  }

  gameBuildChat(chatType, utf8Message) {
    if (!this.initialized) return new Uint8Array(0);
    return this._withCStr(utf8Message || '', (mp) =>
      this._copyTxFrame(this.module._aion_net_game_build_chat(chatType >>> 0, mp))
    );
  }

  gameBuildPing() {
    if (!this.initialized) return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_game_build_ping());
  }

  setNetSessionKeys(accountId, loginOk, playOk1, playOk2, serverId = 1) {
    if (!this.initialized) return;
    this.module._aion_net_set_session_keys(accountId >>> 0, loginOk >>> 0, playOk1 >>> 0, playOk2 >>> 0, serverId >>> 0);
  }

  getNetStatus() {
    if (!this.initialized) return { status: 'UNINITIALIZED', stateFlags: 0 };
    const m = this.module;
    return {
      status: m.UTF8ToString(m._aion_net_get_status_summary()),
      stateFlags: m._aion_net_get_state_flags(),
      accountId: m._aion_net_get_account_id(),
      loginOk: m._aion_net_get_login_ok(),
      playOk1: m._aion_net_get_play_ok1(),
      playOk2: m._aion_net_get_play_ok2(),
      selectedWorldId: m._aion_net_get_selected_world_id()
    };
  }

  getWorldEntities() {
    if (!this.initialized) return { count: 0, entities: [] };
    const m = this.module;
    const count = m._aion_world_get_entity_count();
    let entities = [];
    try {
      entities = JSON.parse(m.UTF8ToString(m._aion_world_get_entities_json()) || '[]');
    } catch {}
    return { count, entities };
  }

  async bootstrapByocScene(onProgress = () => {}) {
    await this.init();

    let mountedCount = 0;
    try {
      const catalogRes = await fetch('/api/byoc/paks');
      if (catalogRes.ok) {
        const catalog = await catalogRes.json();
        if (catalog.ok && Array.isArray(catalog.paks)) {
          const ordered = [...catalog.paks].sort((a, b) => (a.sizeBytes || 0) - (b.sizeBytes || 0));
          for (const pak of ordered) {
            try {
              onProgress?.(`INDEXANDO STREAM VFS: ${pak.filename}...`);
              const pakUrl = `/api/byoc/pak?key=${encodeURIComponent(pak.key)}`;
              const res = await this.mountPakStreamFromUrl(pak.filename, pakUrl, pak.sizeBytes || 0, Boolean(catalog.supportsRange));
              if (res.ok) mountedCount++;
            } catch (pakErr) {
              console.warn(`[CryWASM] Skipping BYOC ${pak.filename}:`, pakErr?.message || pakErr);
            }
          }
        }
      }
    } catch (err) {
      console.warn('[CryWASM] BYOC catalog unavailable, continuing in local drop mode:', err?.message || err);
    }

    const cgfEntries = this.listEntries('.cgf');
    const ddsEntries = this.listEntries('.dds');
    const h32Entries = this.listEntries('.h32');
    const cafEntries = this.listEntries('.caf');
    const ttfEntries = this.listEntries('.ttf');
    const oggEntries = this.listEntries('.ogg');

    let terrain = null;
    let terrainTexture = null;
    if (h32Entries.length > 0) {
      onProgress?.('DECODIFICANDO TERRENO .H32 E HEIGHTFIELD CRYPHYSICS...');
      terrain = await this.buildTerrainH32FromPakAsync(h32Entries[0], 64, 180.0, 0.008);
    }
    const coverTexName = ddsEntries.find((e) => /cover_low_000\.dds$/i.test(e)) || null;
    if (coverTexName) {
      terrainTexture = await this.loadDdsFromPakAsync(coverTexName);
    }
    if (!terrain) {
      terrain = CryEngineWasmClient.createProceduralGridTerrain(48, 140.0);
    }

    const terrainGroundY = CryEngineWasmClient.sampleHeightFromTerrainMesh(terrain, 0, 0);

    // 1. Initialize real C++ CryAnimation skeleton + .caf + CrySkinFull skinned character
    let animationSystem = null;
    const skelEntry = cgfEntries.find((e) => /(?:^|\/)lf\.cgf$/i.test(e)) || null;
    const defaultCaf = cafEntries.find((e) => /lf_nidle_001_loop\.caf$/i.test(e)) || cafEntries[0] || null;
    if (skelEntry) {
      onProgress?.('INICIALIZANDO CRYANIMATION (105 OSSOS + CRYSKINFULL)...');
      const slotSpecs = [
        { slot: 0, pattern: /(?:^|\/)lfch_a001_body\.cgf$/i, label: 'Elyos Armor Body' },
        { slot: 1, pattern: /(?:^|\/)lf001_head\.cgf$/i, label: 'Elyos Head', diffuseOverride: 'lf001_head_d24.dds' },
        { slot: 2, pattern: /(?:^|\/)lfch_a001a_leg\.cgf$/i, label: 'Elyos Greaves', diffuseOverride: 'lfch_a001_leg.dds' },
        { slot: 3, pattern: /(?:^|\/)lfch_a001a_hand\.cgf$/i, label: 'Elyos Gauntlets', diffuseOverride: 'lfch_a001_hand.dds' },
        { slot: 4, pattern: /(?:^|\/)lfch_a001_foot\.cgf$/i, label: 'Elyos Boots', diffuseOverride: 'lfch_a001_foot.dds' }
      ];
      const slots = [];
      for (const sp of slotSpecs) {
        const matchPath = cgfEntries.find((e) => sp.pattern.test(e));
        if (matchPath) {
          slots.push({
            slot: sp.slot,
            path: matchPath,
            label: sp.label,
            scale: 0.018,
            rootOffsetY: terrainGroundY - 0.14,
            diffuseOverride: sp.diffuseOverride || null
          });
        }
      }
      if (slots.length > 0) {
        animationSystem = await this.initAnimationSystem({
          skeletonPath: skelEntry,
          cafPath: defaultCaf,
          slots,
          ddsEntries
        });
      }
    }

    // 2. Fallback or preview static CGF mesh
    const preferredCgf =
      cgfEntries.find((e) => /lf001_head\.cgf$/i.test(e)) ||
      cgfEntries[0] ||
      null;
    const cgfMesh = !animationSystem && preferredCgf
      ? await this.loadCgfFromPakAsync(preferredCgf, 0.28)
      : null;
    const preferredDds =
      ddsEntries.find((e) => /lf001_head_d24\.dds$/i.test(e)) ||
      ddsEntries.find((e) => /lf001_head_d\d+\.dds$/i.test(e)) ||
      ddsEntries.find((e) => !/cover_low_/i.test(e)) ||
      null;
    const materialBundle = cgfMesh
      ? await this.loadMaterialBundleForMesh(cgfMesh, preferredDds, ddsEntries)
      : (animationSystem?.slots?.[0]?.materialBundle || {});

    // 3. Parse Level.pak brush.lst + load placed world props from Levels/common
    const brushScene = await this.loadBrushScene('brush.lst', 0.08);
    const propSpecs = [
      {
        pattern: /login_c50_select_01a\.cgf$/i,
        label: 'Prop: Select Pedestal',
        diffuseOverride: 'testbox/custom/login_c50_select_002.dds',
        scale: 0.0022,
        offsetX: -3.2,
        offsetZ: 2.2,
        alignBottomToGround: 0.0
      },
      {
        pattern: /testbox_01a\.cgf$/i,
        label: 'Prop: Relic Chest (testbox_01a)',
        scale: 0.004,
        offsetX: 3.4,
        offsetZ: -1.8,
        alignBottomToGround: 0.0
      },
      {
        pattern: /pr_r_loginplatform_04d\.cgf$/i,
        label: 'Prop: Rune Tower (loginplatform_04d)',
        scale: 0.0028,
        offsetX: -5.2,
        offsetZ: -4.2,
        alignBottomToGround: 0.0
      }
    ];
    const worldProps = [];
    const physicsEntities = [];

    if (animationSystem) {
      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      for (const sl of animationSystem.slots) {
        const b = sl.bounds || [0, 0, 0, 0, 0, 0];
        minX = Math.min(minX, b[0]); minY = Math.min(minY, b[1]); minZ = Math.min(minZ, b[2]);
        maxX = Math.max(maxX, b[3]); maxY = Math.max(maxY, b[4]); maxZ = Math.max(maxZ, b[5]);
      }
      physicsEntities.push({
        label: `Character: Daeva (${animationSystem.boneCount} bones)`,
        preferredId: 100,
        minBounds: [minX - 0.15, minY, minZ - 0.15],
        maxBounds: [maxX + 0.15, maxY + 0.05, maxZ + 0.15],
        slotKind: 'character'
      });
    }

    onProgress?.('CARREGANDO OBJETOS DO MUNDO (BRUSH.LST + LEVELS/COMMON)...');
    let nextPropId = 101;
    for (const ps of propSpecs) {
      const entry = cgfEntries.find((e) => ps.pattern.test(e));
      if (!entry) continue;
      const mesh = await this.loadCgfFromPakAsync(entry, ps.scale);
      if (!mesh) continue;
      const mat = await this.loadMaterialBundleForMesh(mesh, ps.diffuseOverride || null, ddsEntries);
      const b = mesh.bounds || [-1, 0, -1, 1, 2, 1];
      const groundY = CryEngineWasmClient.sampleHeightFromTerrainMesh(terrain, ps.offsetX, ps.offsetZ);
      const cx = (b[0] + b[3]) * 0.5;
      const cz = (b[2] + b[5]) * 0.5;
      const ty = groundY - b[1] + (ps.alignBottomToGround || 0);
      const tx = ps.offsetX - cx;
      const tz = ps.offsetZ - cz;
      const modelMatrix = new Float32Array([
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        tx, ty, tz, 1
      ]);
      const worldMin = [b[0] + tx, b[1] + ty, b[2] + tz];
      const worldMax = [b[3] + tx, b[4] + ty, b[5] + tz];
      const entityId = nextPropId++;
      worldProps.push({
        id: `wasm_prop_${entityId}`,
        physEntityId: entityId,
        name: entry,
        label: ps.label,
        mesh,
        materialBundle: mat,
        modelMatrix,
        worldBounds: [worldMin, worldMax]
      });
      physicsEntities.push({
        label: ps.label,
        preferredId: entityId,
        minBounds: worldMin,
        maxBounds: worldMax,
        slotKind: 'prop'
      });
    }

    onProgress?.('REGISTRANDO CRYPHYSICS (HEIGHTFIELD + COLISORES)...');
    const physicsSummary = this.registerPhysicsTerrainAndEntities(physicsEntities);

    // 4. Fase 4: CryFont (FreeType 2 + AIONAtreia.ttf), CryScriptSystem (Lua 4.1) & Audio Catalog
    let fontSystem = null;
    let fontNameplateTex = null;
    const preferredFont =
      ttfEntries.find((e) => /aionatreia\.ttf$/i.test(e)) ||
      ttfEntries.find((e) => /asiafontnhh-14px\.ttf$/i.test(e)) ||
      ttfEntries[0] ||
      null;
    if (preferredFont) {
      onProgress?.('CARREGANDO CRYFONT (FREETYPE 2)...');
      const fRes = await this.loadFontFromPakAsync(preferredFont);
      if (fRes.ok) {
        fontSystem = fRes;
        fontNameplateTex = this.renderTextRgba('Daeva [Lv.50]', 28, 0x7CEEFFFA);
      }
    }

    const defaultUiSound = oggEntries.find((e) => /(?:^|\/)01open\.ogg$/i.test(e)) || oggEntries[0] || null;
    const defaultAmbientSound = oggEntries.find((e) => /ambient_chain\.ogg$/i.test(e)) || null;
    const defaultMusicTrack = oggEntries.find((e) => /login_bgm-light\.ogg$/i.test(e))
      || oggEntries.find((e) => /login_bgm-main\.ogg$/i.test(e))
      || null;

    // 5. Fase 5: Decode authentic 0x80 UI Binary XML & External Materials XML
    const xmlEntries = this.listEntries('.xml');
    let externalMaterials = [];
    const materialsXmlEntry = xmlEntries.find((e) => /(?:^|\/)materials\.xml$/i.test(e));
    if (materialsXmlEntry) {
      onProgress?.('CARREGANDO MATERIALS.XML EXTERNO...');
      const matRes = await this.loadMaterialsFromPakAsync(materialsXmlEntry);
      if (matRes.ok) externalMaterials = matRes.materials;
    }
    const matClientXml = xmlEntries.find((e) => /(?:^|\/)material_client\.xml$/i.test(e));
    if (matClientXml) {
      const matRes = await this.loadMaterialsFromPakAsync(matClientXml);
      if (matRes.ok) externalMaterials = matRes.materials;
    }

    const uiScreens = {};
    const uiScreenTargets = [
      { key: 'login', pattern: /(?:^|\/)ui_login\.xml$/i },
      { key: 'serverSelect', pattern: /(?:^|\/)ui_serverselect\.xml$/i },
      { key: 'charSelect', pattern: /(?:^|\/)ui_select\.xml$/i },
      { key: 'gameHud', pattern: /(?:^|\/)ui_game\.xml$/i }
    ];
    for (const target of uiScreenTargets) {
      const entry = xmlEntries.find((e) => target.pattern.test(e));
      if (entry) {
        onProgress?.(`DECODIFICANDO UI 0x80: ${entry.split('/').pop()}...`);
        const decoded = await this.decodeXmlFromPakAsync(entry);
        if (decoded.ok) {
          uiScreens[target.key] = {
            path: entry,
            rootTag: decoded.rootTag,
            nodeCount: decoded.nodeCount,
            tree: decoded.tree
          };
        }
      }
    }

    const xmlUiSummary = {
      decodedFiles: this.module._aion_xml_get_decoded_count(),
      materialCount: this.module._aion_xml_get_material_count(),
      stringCount: this.module._aion_xml_get_string_count(),
      uiScreenNames: Object.keys(uiScreens),
      totalXmlEntries: xmlEntries.length
    };

    const luaInit = this.evalLua(
      'return format("Lua4.1 ok | PAK entries=%d | %s", aion_pak_count(), aion_xml_summary())'
    );

    return {
      mountedCount,
      totalEntries: this.module._aion_pak_get_entry_count(),
      bytesFetchedOverNetwork: this.bytesFetchedOverNetwork,
      cgfEntries,
      ddsEntries,
      h32Entries,
      cafEntries,
      ttfEntries,
      oggEntries,
      xmlEntries,
      externalMaterials,
      uiScreens,
      xmlUiSummary,
      terrain,
      terrainTexture,
      terrainGroundY,
      animationSystem,
      brushScene,
      worldProps,
      physicsSummary,
      fontSystem,
      fontNameplateTex,
      audioCatalog: {
        uiClick: defaultUiSound,
        ambientLoop: defaultAmbientSound,
        musicTrack: defaultMusicTrack
      },
      luaInit,
      cgfMesh,
      texture: materialBundle.diffuse || null,
      materialBundle
    };
  }
}
