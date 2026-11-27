// public/js/wasm/CryEngineWasmClient.js
// Native Browser CryEngine WebAssembly Runtime Bridge (Fase 2).
// Features:
//  - Streaming Central-Directory PAK VFS via HTTP Range (206) & File.slice() (multi-GB zero-RAM mount)
//  - Per-entry decompression inside CryEngine WASM (NCSOFT 32B XOR + CrySystem/zlib)
//  - Structured AION 0x0747 material parsing (diffuse, _ddn normal, _sp specular, _illum emissive)
//  - Real H32 heightmap terrain + cover_low_000.dds albedo & OPFS/IndexedDB caching

import { resolvePcCode, resolvePcCafCandidates, AnimState } from '../scene/AnimationController.js';

export class CryEngineWasmClient {
  constructor(options = {}) {
    this.module = null;
    this.initialized = false;
    this.version = '';
    this.mountedPaks = [];
    this.streamSources = new Map(); // pakName -> { kind: 'url'|'file', url?, file?, totalBytes }
    const isBrowser = typeof window !== 'undefined';
    this._wasmCacheBust = isBrowser ? '?v=phase2w1' : '';
    this.wasmUrl = options.wasmUrl || `../../wasm/aion_cryengine.js${this._wasmCacheBust}`;
    this.assetCache = options.assetCache || null;
    this.bytesFetchedOverNetwork = 0;
    this._probedWasm2Gb = null;
    this.memoryCapability = {
      supported2Gb: true,
      maxSupportedBytes: 2147483648,
      maxSupportedMb: 2048,
      memory64: false,
      deviceMemoryGb: (typeof navigator !== 'undefined' && Number.isFinite(Number(navigator.deviceMemory)))
        ? Number(navigator.deviceMemory)
        : null,
      fallbackReason: null
    };
  }

  probeWasmMemoryCapability() {
    const deviceMemGb = (typeof navigator !== 'undefined' && Number.isFinite(Number(navigator.deviceMemory)))
      ? Number(navigator.deviceMemory)
      : null;
    if (this._probedWasm2Gb === null) {
      try {
        if (typeof WebAssembly !== 'undefined' && typeof WebAssembly.Memory === 'function') {
          new WebAssembly.Memory({ initial: 1, maximum: 32768 });
          this._probedWasm2Gb = true;
        } else {
          this._probedWasm2Gb = false;
        }
      } catch {
        this._probedWasm2Gb = false;
      }
    }
    const supported2Gb = Boolean(this._probedWasm2Gb);
    let fallbackReason = null;
    if (!supported2Gb) {
      fallbackReason = 'wasm_2gb_max_rejected';
    } else if (deviceMemGb !== null && deviceMemGb <= 2) {
      fallbackReason = 'low_device_memory_hint';
    }
    const pageBytes = 65536;
    const targetMaxBytes = supported2Gb ? 2147483648 : 1073741824;
    let committedBytes = 0;
    if (this.module?.HEAPU8?.buffer) {
      committedBytes = this.module.HEAPU8.buffer.byteLength;
    }
    this.memoryCapability = {
      supported2Gb,
      maxSupportedBytes: targetMaxBytes,
      maxSupportedMb: Math.round(targetMaxBytes / (1024 * 1024)),
      committedBytes,
      memory64: false,
      pageBytes,
      deviceMemoryGb: deviceMemGb,
      fallbackReason
    };
    return this.memoryCapability;
  }

  setPakCacheBudget(maxBytes = 134217728) {
    if (!this.initialized || !this.module || typeof this.module._aion_pak_set_cache_budget !== 'function') {
      return false;
    }
    const clamped = Math.max(16 * 1024 * 1024, Math.min(512 * 1024 * 1024, Number(maxBytes) || (128 * 1024 * 1024)));
    this.module._aion_pak_set_cache_budget(clamped >>> 0);
    return true;
  }

  getMemoryDiagnostics() {
    const cap = this.probeWasmMemoryCapability();
    let wasmStats = null;
    if (this.initialized && this.module && typeof this.module._aion_memory_get_stats_json === 'function') {
      try {
        const ptr = this.module._aion_memory_get_stats_json();
        if (ptr) wasmStats = JSON.parse(this.module.UTF8ToString(ptr));
      } catch {}
    }
    const jsHeap = (typeof performance !== 'undefined' && performance.memory)
      ? {
          usedJsHeapBytes: performance.memory.usedJSHeapSize || 0,
          totalJsHeapBytes: performance.memory.totalJSHeapSize || 0,
          jsHeapLimitBytes: performance.memory.jsHeapSizeLimit || 0
        }
      : null;
    return {
      ...cap,
      ...(wasmStats || {}),
      jsHeap,
      bytesFetchedOverNetwork: this.bytesFetchedOverNetwork || 0
    };
  }

  async loadClientNativeConfigs() {
    try {
      const res = await fetch('/api/vfs/client-configs');
      if (!res.ok) return null;
      const data = await res.json();
      if (data && data.ok) {
        this.nativeConfigs = data;
        return data;
      }
    } catch {}
    return null;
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
    const cap = this.probeWasmMemoryCapability();
    const budgetBytes = !cap.supported2Gb
      ? 48 * 1024 * 1024
      : ((cap.deviceMemoryGb !== null && cap.deviceMemoryGb <= 2)
          ? 64 * 1024 * 1024
          : 128 * 1024 * 1024);
    this.setPakCacheBudget(budgetBytes);
    return this;
  }

  _withCStr(str, fn) {
    const m = this.module;
    const bytes = m.lengthBytesUTF8(String(str || '')) + 1;
    const ptr = m._malloc(bytes);
    if (!ptr) {
      throw new Error(`WASM _malloc(${bytes}) failed (OOM headroom exhausted)`);
    }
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

  mountPak(pakName, arrayBuffer, options = {}) {
    if (!this.initialized || !this.module) {
      throw new Error('CryEngineWasmClient not initialized');
    }
    const bytes = arrayBuffer instanceof Uint8Array
      ? arrayBuffer
      : new Uint8Array(arrayBuffer);
    const bindRoot = String(options.bindRoot || '');
    const priority = Number(options.priority || 0) | 0;
    const m = this.module;
    const dataPtr = m._malloc(bytes.byteLength);
    if (!dataPtr) {
      return { ok: false, error: 'WASM _malloc failed (OOM)', totalEntries: m._aion_pak_get_entry_count(), mode: 'memory' };
    }
    try {
      m.HEAPU8.set(bytes, dataPtr);
      const ok = this._withCStr(pakName, (namePtr) => {
        if (typeof m._aion_pak_mount_with_root === 'function' && (bindRoot || priority !== 0)) {
          return this._withCStr(bindRoot, (rootPtr) =>
            m._aion_pak_mount_with_root(namePtr, rootPtr, priority, dataPtr, bytes.byteLength)
          );
        }
        return m._aion_pak_mount(namePtr, dataPtr, bytes.byteLength);
      });
      const totalEntries = m._aion_pak_get_entry_count();
      if (ok) {
        this.mountedPaks.push({ name: pakName, bindRoot, priority, sizeBytes: bytes.byteLength, mode: 'memory' });
      }
      return { ok: Boolean(ok), totalEntries, mode: 'memory' };
    } finally {
      m._free(dataPtr);
    }
  }

  async mountLooseFileFromUrl(virtualPath, url, options = {}) {
    await this.init();
    const m = this.module;
    if (typeof m._aion_pak_register_loose_file !== 'function') return { ok: false };
    const bypassCache = Boolean(options.bypassCache);
    const safeKey = `vfs_loose_${String(virtualPath).replace(/[^a-zA-Z0-9._-]/g, '_').toLowerCase()}`;
    let buf = (!bypassCache && this.assetCache) ? await this.assetCache.getBinaryChunk(safeKey) : null;
    if (!buf) {
      const res = await fetch(url, bypassCache ? { cache: 'no-store' } : undefined);
      if (!res.ok) return { ok: false };
      buf = await res.arrayBuffer();
      this.bytesFetchedOverNetwork += buf.byteLength;
      if (!bypassCache && this.assetCache && buf.byteLength > 0) {
        await this.assetCache.setBinaryChunk(safeKey, buf, { filename: virtualPath, size: buf.byteLength });
      }
    }
    const bytes = new Uint8Array(buf instanceof ArrayBuffer ? buf : buf.buffer);
    if (bytes.byteLength === 0) return { ok: false };
    const ptr = m._malloc(bytes.byteLength);
    if (!ptr) return { ok: false, error: 'WASM _malloc failed (OOM)' };
    try {
      m.HEAPU8.set(bytes, ptr);
      const ok = this._withCStr(virtualPath, (vp) => m._aion_pak_register_loose_file(vp, ptr, bytes.byteLength));
      return { ok: Boolean(ok), bytes: bytes.byteLength };
    } finally {
      m._free(ptr);
    }
  }

  async loadClientConfig() {
    try {
      const res = await fetch('/api/vfs/config');
      if (!res.ok) return null;
      const cfg = await res.json();
      if (cfg && cfg.ok) {
        this.clientConfig = cfg;
        return cfg;
      }
    } catch {}
    return null;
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

  async mountPakStreamFromUrl(pakName, url, expectedSizeBytes = 0, supportsRangeHint = false, options = {}) {
    await this.init();
    const m = this.module;
    const bindRoot = String(options.bindRoot || '');
    const priority = Number(options.priority || 0) | 0;
    const safePakKey = String(pakName || 'pak').replace(/[^a-zA-Z0-9._-]/g, '_').toLowerCase();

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
      const cacheKey = `byoc_full_${safePakKey}_${totalBytes}`;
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
      return this.mountPak(pakName, fullBuf, { bindRoot, priority });
    }

    // 2. Streaming Central-Directory mount (reads ONLY tail 64 KB EOCD + Central Directory)
    const cdCacheKey = `byoc_cd_${safePakKey}_${totalBytes}`;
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
      ok = this._withCStr(pakName, (np) => {
        if (typeof m._aion_pak_mount_cd_with_root === 'function' && (bindRoot || priority !== 0)) {
          return this._withCStr(bindRoot, (rp) =>
            m._aion_pak_mount_cd_with_root(np, rp, priority, cp, cdRecord.cdBytes.byteLength, cdRecord.isAion)
          );
        }
        return m._aion_pak_mount_cd(np, cp, cdRecord.cdBytes.byteLength, cdRecord.isAion);
      });
    } finally {
      m._free(cp);
    }

    if (ok) {
      this.streamSources.set(pakName, { kind: 'url', url, totalBytes });
      this.mountedPaks.push({
        name: pakName,
        bindRoot,
        priority,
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

  isEntryCached(virtualPath) {
    if (!this.initialized || !this.module || !virtualPath) return false;
    return Boolean(this._withCStr(virtualPath, (p) => this.module._aion_pak_is_entry_cached(p)));
  }

  evictCachedEntry(virtualPath) {
    if (!this.initialized || !this.module || !virtualPath || typeof this.module._aion_pak_evict_entry !== 'function') {
      return false;
    }
    return Boolean(this._withCStr(virtualPath, (p) => this.module._aion_pak_evict_entry(p)));
  }

  async ensureAllEntryLayersAvailable(virtualPath) {
    if (!this.initialized || !virtualPath) return false;
    const m = this.module;
    if (typeof m._aion_pak_get_entry_layer_count !== 'function') {
      return this.ensureEntryAvailable(virtualPath);
    }
    const layers = [];
    this._withCStr(virtualPath, (p) => {
      const count = m._aion_pak_get_entry_layer_count(p);
      for (let i = 0; i < count; i++) {
        layers.push({
          idx: i,
          localOff: m._aion_pak_get_entry_layer_meta(i, 1),
          compSize: m._aion_pak_get_entry_layer_meta(i, 2),
          cached: Boolean(m._aion_pak_get_entry_layer_meta(i, 6)),
          pakName: m.UTF8ToString(m._aion_pak_get_entry_layer_pak_name(i))
        });
      }
    });
    if (layers.length === 0) return this.ensureEntryAvailable(virtualPath);

    let anyReady = false;
    for (const layer of layers) {
      if (layer.cached) {
        anyReady = true;
        continue;
      }
      if (!layer.pakName) continue;
      const src = this.streamSources.get(layer.pakName);
      if (!src) continue;
      const safePakKey = String(layer.pakName).replace(/[^a-zA-Z0-9._-]/g, '_').toLowerCase();
      const sliceKey = `byoc_slice_${safePakKey}_${virtualPath.replace(/[^a-zA-Z0-9._-]/g, '_').toLowerCase()}_${layer.compSize}`;
      let sliceBytes = null;
      if (this.assetCache) {
        const cached = await this.assetCache.getBinaryChunk(sliceKey);
        if (cached && cached.byteLength > 0) {
          sliceBytes = new Uint8Array(cached instanceof ArrayBuffer ? cached : cached.buffer);
        }
      }
      if (!sliceBytes) {
        const sliceLen = Math.min(src.totalBytes - layer.localOff, layer.compSize + 1024);
        if (src.kind === 'url') {
          sliceBytes = await this._fetchRangeBytes(src.url, layer.localOff, layer.localOff + sliceLen - 1);
        } else if (src.kind === 'file') {
          sliceBytes = new Uint8Array(await src.file.slice(layer.localOff, layer.localOff + sliceLen).arrayBuffer());
        }
        if (!sliceBytes || sliceBytes.byteLength === 0) continue;
        if (this.assetCache) {
          await this.assetCache.setBinaryChunk(sliceKey, sliceBytes.buffer, { filename: virtualPath, size: sliceBytes.byteLength });
        }
      }
      const sp = m._malloc(sliceBytes.byteLength);
      try {
        m.HEAPU8.set(sliceBytes, sp);
        const ok = this._withCStr(virtualPath, (p) => m._aion_pak_cache_entry_layer_slice(p, layer.idx, sp, sliceBytes.byteLength));
        if (ok) anyReady = true;
      } finally {
        m._free(sp);
      }
    }
    return anyReady || Boolean(this._withCStr(virtualPath, (p) => m._aion_pak_get_entry_meta(p, 0)));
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

    const safePakKey = String(pakName).replace(/[^a-zA-Z0-9._-]/g, '_').toLowerCase();
    const sliceKey = `byoc_slice_${safePakKey}_${virtualPath.replace(/[^a-zA-Z0-9._-]/g, '_').toLowerCase()}_${compSize}`;
    let sliceBytes = null;
    if (this.assetCache) {
      const cached = await this.assetCache.getBinaryChunk(sliceKey);
      if (cached && cached.byteLength > 0) {
        sliceBytes = new Uint8Array(cached instanceof ArrayBuffer ? cached : cached.buffer);
      }
    }

    if (!sliceBytes) {
      const sliceLen = Math.min(src.totalBytes - localOff, compSize + 1024);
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
    this._cafResolveCache = null;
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
    const mesh = this.loadCgfFromPak(virtualPath, scale);
    this.evictCachedEntry(virtualPath);
    return mesh;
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
    const tex = this.loadDdsFromPak(virtualPath);
    this.evictCachedEntry(virtualPath);
    return tex;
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
  }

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
  }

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
  }

  async buildTerrainTileFromH32FromPakAsync(virtualPath, tileVerts = 65, mapWorldSize = 3072.0, heightScale = 0.03125, minCryX = 0.0, minCryY = 0.0, tileSpan = 128.0) {
    const ready = await this.ensureEntryAvailable(virtualPath);
    if (!ready) return null;
    return this.buildTerrainTileFromH32FromPak(virtualPath, tileVerts, mapWorldSize, heightScale, minCryX, minCryY, tileSpan);
  }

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

    return {
      name: attrs.Name || clean,
      unitSize,
      xSize,
      ySize,
      mapWorldSize: xSize * unitSize,
      waterLevel: Number(attrs.WaterLevel) || 0,
      vegetationFiles,
      surfaceTypes
    };
  }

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
      const locateMissing = [];
      for (const ref of [diffuseOverride, mtlRaw.diffuseTex, mtlRaw.normalTex, mtlRaw.specularTex, mtlRaw.emissiveTex]) {
        for (const cand of expandTexCandidates(ref)) locateMissing.push(cand);
      }
      if (locateMissing.length > 0) {
        await this.locateAndMountMissingPaks?.(locateMissing);
      }
    }
    const allDds = ddsEntries || this.listEntries('.dds');
    const findMatch = (candidate) => {
      if (!candidate) return null;
      const cleanFull = String(candidate).replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
      const exactFull = allDds.find((e) => e.toLowerCase() === cleanFull);
      if (exactFull) return exactFull;
      const texAlt = cleanFull.includes('/mesh/') ? cleanFull.replace('/mesh/', '/texture/') : null;
      if (texAlt) {
        const altMatch = allDds.find((e) => e.toLowerCase() === texAlt);
        if (altMatch) return altMatch;
      }
      const base = cleanFull.split('/').pop();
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

    // AION character tint mask (<diffuse>_mask.dds): R = skin, G = hair, B = dye area.
    const maskPath = (diffBase && findMatch(diffBase + '_mask.dds')) || null;

    const [diffuse, normal, specular, emissive, tintMask] = await Promise.all([
      diffPath ? this.loadDdsFromPakAsync(diffPath) : Promise.resolve(null),
      normPath ? this.loadDdsFromPakAsync(normPath) : Promise.resolve(null),
      specPath ? this.loadDdsFromPakAsync(specPath) : Promise.resolve(null),
      illumPath ? this.loadDdsFromPakAsync(illumPath) : Promise.resolve(null),
      maskPath ? this.loadDdsFromPakAsync(maskPath) : Promise.resolve(null)
    ]);

    return {
      diffuse,
      normal,
      specular,
      emissive,
      tintMask,
      shaderName: mtl.shaderName || '',
      opacity: mtl.opacity ?? 1.0,
      alphaTest: mtl.alphaTest ?? 0.0,
      diffuseColor: mtl.diffuseColor || [1, 1, 1],
      specLevel: mtl.specLevel ?? 0.28,
      specShininess: mtl.specShininess ?? 36.0,
      selfIllum: mtl.selfIllum ?? 0.0
    };
  }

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
      for (const r of [cgfMesh.material?.diffuseTex, cgfMesh.material?.normalTex, cgfMesh.material?.specularTex, cgfMesh.material?.emissiveTex]) {
        pushRef(r);
      }
      for (const sm of subs) {
        const m = sm.material || {};
        pushRef(m.diffuseTex);
        pushRef(m.normalTex);
        pushRef(m.specularTex);
        pushRef(m.emissiveTex);
      }
      if (batchRefs.size > 0) {
        await this.locateAndMountMissingPaks?.([...batchRefs]);
      }
    }
    const resolvedDds = ddsEntries || this.listEntries('.dds');
    const bundles = [];
    for (const sm of subs) {
      const pseudoMesh = {
        name: cgfMesh.name,
        material: { ...(cgfMesh.material || {}), ...(sm.material || {}) }
      };
      const bundle = await this.loadMaterialBundleForMesh(pseudoMesh, sm.material?.diffuseTex || null, resolvedDds, true);
      bundle.twoSided = sm.material?.twoSided;
      bundle.additive = sm.material?.additive;
      bundles.push(bundle);
    }
    return bundles;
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
      const texLookups = [];
      for (const tRef of [diffuseTex, normalTex, specularTex, emissiveTex, s.diffuseOverride]) {
        const clean = String(tRef || '').trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
        if (!clean) continue;
        texLookups.push(clean);
        if (clean.includes('/mesh/')) texLookups.push(clean.replace('/mesh/', '/texture/'));
      }
      if (texLookups.length > 0) {
        await this.locateAndMountMissingPaks?.([...new Set(texLookups)]);
      }
      const resolvedSlotDds = this.listEntries('.dds');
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
        resolvedSlotDds
      );
      // 0x0747 mtlFlags bit 1: double-sided material. Single-sided cloth must be back-face culled or its
      // inner faces z-fight with the outer ones (flickering armor).
      materialBundle.twoSided = m._aion_anim_slot_get_mtl_param(s.slot, 3) > 0.5;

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

  /**
   * Picks the first existing .caf among the candidates. The answer is cached per candidate list:
   * locating paks (HTTP) and listing every mounted entry cost ~55ms, which made every idle/run switch lag.
   * With { fetch: true } the clip bytes are also pulled into the PAK cache (used for prewarming).
   */
  async resolveAnimationClipAsync(cafCandidates, { fetch = false } = {}) {
    await this.init();
    const list = (Array.isArray(cafCandidates) ? cafCandidates : [cafCandidates])
      .map((s) => String(s || '').trim().replace(/\\/g, '/').toLowerCase())
      .filter(Boolean);
    if (list.length === 0) return null;
    if (!this._cafResolveCache) this._cafResolveCache = new Map();
    const key = list.join('|');

    let chosen = this._cafResolveCache.get(key);
    if (chosen === undefined) {
      await this.locateAndMountMissingPaks?.(list);
      const allCafs = this.listEntries('.caf') || [];
      const byLower = new Map();
      const byBase = new Map();
      for (const c of allCafs) {
        const low = String(c).toLowerCase();
        byLower.set(low, c);
        const base = low.split('/').pop();
        if (base && !byBase.has(base)) byBase.set(base, c);
      }
      chosen = null;
      for (const cand of list) {
        chosen = byLower.get(cand) || byBase.get(cand.split('/').pop()) || null;
        if (chosen) break;
      }
      this._cafResolveCache.set(key, chosen);
    }
    if (chosen && fetch) await this.ensureEntryAvailable(chosen);
    return chosen;
  }

  async switchAnimationClipAsync(cafCandidates) {
    const chosen = await this.resolveAnimationClipAsync(cafCandidates);
    if (!chosen) return { ok: false };
    return this.loadCafAnimation(chosen);
  }

  async loadSkinnedCharacterAsync({
    race = 0,
    gender = 1,
    classId = 1,
    visibleItems = [],
    animState = AnimState.IDLE,
    scale = 0.01,
    appearance = null
  } = {}) {
    await this.init();
    await this.ensureClientCatalogsAsync?.();
    const code = resolvePcCode(race, gender);
    const meshDir = `objects/pc/${code}/mesh`;
    const skeletonPath = `${meshDir}/${code}.cgf`;

    // Fixed skinned slot per body part (C++ CryAnimationRuntime holds 10). Hair has its own slot so
    // a full armor set (torso/leg/glove/foot/shoulder) no longer pushes it out.
    const SLOT = { body: 0, head: 1, leg: 2, hand: 3, foot: 4, shoulder: 5, hair: 6, waist: 7 };
    const skinTint = CryEngineWasmClient.aionColorToRgb(appearance?.skinRGB);
    const hairTint = CryEngineWasmClient.aionColorToRgb(appearance?.hairRGB);
    const pad3 = (n) => String(Math.max(1, Number(n) || 1)).padStart(3, '0');

    const slotSpecs = [];
    const visList = Array.isArray(visibleItems) ? visibleItems.filter((x) => Number(x?.itemId) > 0) : [];
    const addResolvedPart = (pathCandidate, slotIdx, dyeColor = 0) => {
      if (!pathCandidate) return;
      slotSpecs.push({
        slot: slotIdx,
        path: pathCandidate,
        scale,
        rootOffsetY: 0.0,
        diffuseOverride: null,
        tint: { skin: skinTint, hair: hairTint, dye: CryEngineWasmClient.aionColorToRgb(dyeColor) }
      });
    };

    addResolvedPart(`${meshDir}/${code}${pad3(appearance?.face)}_head.cgf`, SLOT.head);
    addResolvedPart(`${meshDir}/${code}001_head.cgf`, SLOT.head);
    addResolvedPart(`${meshDir}/${code}${pad3(appearance?.hair)}_hair.cgf`, SLOT.hair);
    addResolvedPart(`${meshDir}/${code}001_hair.cgf`, SLOT.hair);
    for (const vis of visList) {
      const itemDef = this.lookupItemById?.(vis.itemId);
      const eqSlot = String(itemDef?.equipmentSlots || '').toLowerCase();
      if (eqSlot && !/torso|leg|glove|foot|shoulder|waist/.test(eqSlot)) continue;
      const meshName = (itemDef?.meshChange && itemDef.meshChange !== '0') ? itemDef.meshChange : itemDef?.mesh;
      if (!meshName) continue;
      const cleanM = meshName.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\.cgf$/i, '').toLowerCase();
      if (!cleanM) continue;
      const fullPath = cleanM.includes('/')
        ? `${cleanM}.cgf`
        : `${meshDir}/${cleanM.startsWith(code) ? cleanM : code + cleanM}.cgf`;
      const targetSlot = /torso|body/.test(eqSlot) ? SLOT.body
        : /leg/.test(eqSlot) ? SLOT.leg
        : /glove/.test(eqSlot) ? SLOT.hand
        : /foot/.test(eqSlot) ? SLOT.foot
        : /shoulder/.test(eqSlot) ? SLOT.shoulder
        : SLOT.waist;
      addResolvedPart(fullPath, targetSlot, vis.color);
    }

    const fallbackStarter = [
      { slot: SLOT.body, paths: [`${meshDir}/${code}ch_a001_body.cgf`] },
      { slot: SLOT.leg, paths: [`${meshDir}/${code}ch_a001a_leg.cgf`, `${meshDir}/${code}ch_a001_leg.cgf`] },
      { slot: SLOT.hand, paths: [`${meshDir}/${code}ch_a001a_hand.cgf`, `${meshDir}/${code}ch_a001_hand.cgf`] },
      { slot: SLOT.foot, paths: [`${meshDir}/${code}ch_a001_foot.cgf`] }
    ];
    for (const fb of fallbackStarter) {
      if (!slotSpecs.some((s) => s.slot === fb.slot)) {
        for (const p of fb.paths) {
          addResolvedPart(p, fb.slot);
        }
      }
    }

    const cafCandidates = resolvePcCafCandidates(code, animState, classId);
    const locateTargets = [
      skeletonPath,
      ...slotSpecs.map((s) => s.path),
      ...cafCandidates
    ];
    await this.locateAndMountMissingPaks?.(locateTargets);

    const allEntriesSet = new Set((this.listEntries('.cgf') || []).map((e) => e.toLowerCase()));
    const dedupSlots = [];
    const filledSlots = new Set();
    for (const sp of slotSpecs) {
      if (filledSlots.has(sp.slot)) continue;
      if (allEntriesSet.has(sp.path.toLowerCase())) {
        dedupSlots.push(sp);
        filledSlots.add(sp.slot);
      }
    }
    if (!allEntriesSet.has(skeletonPath.toLowerCase()) || dedupSlots.length === 0) {
      return { ok: false, code, slots: [] };
    }

    const allCafSet = new Set((this.listEntries('.caf') || []).map((e) => e.toLowerCase()));
    const matchedCaf = cafCandidates.find((c) => allCafSet.has(c.toLowerCase())) || cafCandidates[0];

    const animRes = await this.initAnimationSystem({
      skeletonPath,
      cafPath: matchedCaf,
      slots: dedupSlots
    });
    if (!animRes || !animRes.slots?.length) {
      return { ok: false, code, slots: [] };
    }
    for (const sl of animRes.slots) {
      const spec = dedupSlots.find((s) => s.slot === sl.slot);
      if (!sl.materialBundle) continue;
      sl.materialBundle.tint = spec?.tint || null;
      // Character DXT1 textures use 1-bit alpha for cut-outs (hair strands, fringes); opaque texels are 255.
      sl.materialBundle.alphaTest = Math.max(Number(sl.materialBundle.alphaTest) || 0, 0.5);
    }
    return {
      ok: true,
      code,
      race: Number(race) || 0,
      gender: Number(gender ?? 1),
      classId: Number(classId) || 1,
      animState,
      ...animRes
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
    const hasCollisionApi = typeof m._aion_scene_get_brush_instance_is_collision === 'function';
    const hasEventMaskApi = typeof m._aion_scene_get_brush_instance_event_mask === 'function';
    const instances = [];
    for (let i = 0; i < instCount; i++) {
      const ptr = m._aion_scene_get_brush_instance_matrix(i);
      const modelMatrix = ptr
        ? new Float32Array(m.HEAPF32.buffer, ptr, 16).slice()
        : new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
      instances.push({
        id: m._aion_scene_get_brush_instance_id(i),
        geomIndex: m._aion_scene_get_brush_instance_geom(i),
        isCollisionOnly: hasCollisionApi ? Boolean(m._aion_scene_get_brush_instance_is_collision(i)) : false,
        eventMask: hasEventMaskApi ? (m._aion_scene_get_brush_instance_event_mask(i) >>> 0) : 0,
        modelMatrix
      });
    }
    return { geoms, instances };
  }

  async loadObjectsLstScene(virtualPath = 'objects.lst', mapWorldSize = 3072.0) {
    if (!this.initialized || typeof this.module._aion_scene_parse_objects_lst_from_pak !== 'function') return null;
    if (!(await this.ensureEntryAvailable(virtualPath))) return null;
    const m = this.module;
    const ok = this._withCStr(virtualPath, (p) => m._aion_scene_parse_objects_lst_from_pak(p, mapWorldSize));
    if (!ok) return null;
    const count = m._aion_scene_get_object_count();
    const ptr = m._aion_scene_get_object_data_ptr();
    const records = (ptr && count > 0) ? new Float32Array(m.HEAPF32.buffer, ptr, count * 6).slice() : new Float32Array(0);
    return { count, records };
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

  /**
   * AION appearance / dye colors are 0x00RRGGBB ints (skinRGB, hairRGB, item color); the emulator builds
   * dyes with Integer.parseInt("1f87f5", 16) for "Dye: Blue". 0 means "no color".
   * Returns [r, g, b] in 0..1 or null.
   */
  static aionColorToRgb(value) {
    const v = Number(value) >>> 0;
    if (!v || (v & 0xFFFFFF) === 0) return null;
    return [((v >>> 16) & 0xFF) / 255, ((v >>> 8) & 0xFF) / 255, (v & 0xFF) / 255];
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
    const spanX = maxX - minX;
    const spanZ = maxZ - minZ;
    const u = Math.max(0, Math.min(1, (wx - minX) / (Math.abs(spanX) < 1e-4 ? 1e-4 : spanX))) * (gridDim - 1);
    const v = Math.max(0, Math.min(1, (wz - minZ) / (Math.abs(spanZ) < 1e-4 ? 1e-4 : spanZ))) * (gridDim - 1);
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
      rootTag: ok ? m.UTF8ToString(m._aion_xml_get_root_tag()) : '',
      nodeCount: ok ? m._aion_xml_get_node_count() : 0,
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
    if (!(await this.ensureAllEntryLayersAvailable(virtualPath))) return { count: 0, totalStrings: this.module._aion_xml_get_string_count() };
    const m = this.module;
    const count = this._withCStr(virtualPath, (p) => m._aion_xml_load_strings_from_pak(p));
    this.evictCachedEntry(virtualPath);
    return { count, totalStrings: m._aion_xml_get_string_count() };
  }

  async reloadXmlFromClient(virtualPath) {
    if (!this.initialized || !virtualPath) return { ok: false, rootTag: '', nodeCount: 0, tree: null };
    const cleanPath = String(virtualPath).trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
    try {
      const res = await fetch('/api/vfs/locate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths: [cleanPath], lang: this.clientConfig?.activeLanguage || null })
      });
      if (res.ok) {
        const json = await res.json();
        const match = json?.matches?.[cleanPath];
        if (match?.loose && match.relPath) {
          await this.mountLooseFileFromUrl(
            cleanPath,
            `/api/vfs/file?path=${encodeURIComponent(match.relPath)}&nocache=${Date.now()}`,
            { bypassCache: true }
          );
        }
      }
    } catch {}
    const decoded = await this.decodeXmlFromPakAsync(cleanPath);
    if (decoded.ok && this.uiScreens) {
      for (const [k, scr] of Object.entries(this.uiScreens)) {
        if (scr?.path?.toLowerCase() === cleanPath) {
          this.uiScreens[k] = {
            path: cleanPath,
            rootTag: decoded.rootTag,
            nodeCount: decoded.nodeCount,
            tree: decoded.tree
          };
        }
      }
    }
    return decoded;
  }

  lookupString(strKey) {
    if (!this.initialized || !strKey) return '';
    return this._withCStr(strKey, (kp) => this.module.UTF8ToString(this.module._aion_xml_lookup_string(kp)));
  }

  lookupStringById(id) {
    if (!this.initialized || !id || typeof this.module._aion_xml_lookup_string_by_id !== 'function') return '';
    return this.module.UTF8ToString(this.module._aion_xml_lookup_string_by_id(id >>> 0));
  }

  async indexItemsCatalogFromPakAsync(virtualPath = 'items/client_items.xml') {
    if (!this.initialized || typeof this.module._aion_xml_index_items_from_pak !== 'function') return 0;
    if (!(await this.ensureEntryAvailable(virtualPath))) return 0;
    const count = this._withCStr(virtualPath, (p) => this.module._aion_xml_index_items_from_pak(p));
    this.evictCachedEntry(virtualPath);
    return count;
  }

  lookupItemById(itemId) {
    const id = Number(itemId);
    if (!this.initialized || !Number.isFinite(id) || id <= 0 || typeof this.module._aion_xml_lookup_item_json !== 'function') return null;
    if (!this._itemJsonCache) this._itemJsonCache = new Map();
    if (this._itemJsonCache.has(id)) return this._itemJsonCache.get(id);
    const json = this.module.UTF8ToString(this.module._aion_xml_lookup_item_json(id >>> 0));
    let parsed = null;
    if (json) {
      try { parsed = JSON.parse(json); } catch {}
    }
    this._itemJsonCache.set(id, parsed);
    return parsed;
  }

  async indexNpcsCatalogFromPakAsync(virtualPath = 'npcs/client_npcs.xml') {
    if (!this.initialized || typeof this.module._aion_xml_index_npcs_from_pak !== 'function') return 0;
    if (!(await this.ensureEntryAvailable(virtualPath))) return 0;
    const count = this._withCStr(virtualPath, (p) => this.module._aion_xml_index_npcs_from_pak(p));
    this.evictCachedEntry(virtualPath);
    return count;
  }

  lookupNpcById(npcId) {
    const id = Number(npcId);
    if (!this.initialized || !Number.isFinite(id) || id <= 0 || typeof this.module._aion_xml_lookup_npc_json !== 'function') return null;
    if (!this._npcJsonCache) this._npcJsonCache = new Map();
    if (this._npcJsonCache.has(id)) return this._npcJsonCache.get(id);
    const json = this.module.UTF8ToString(this.module._aion_xml_lookup_npc_json(id >>> 0));
    let parsed = null;
    if (json) {
      try { parsed = JSON.parse(json); } catch {}
    }
    this._npcJsonCache.set(id, parsed);
    return parsed;
  }

  resolveServerDisplayName(serverId) {
    const idNum = Number(serverId);
    if (this._serverListNames?.has(idNum)) {
      return this._serverListNames.get(idNum);
    }
    return Number.isFinite(idNum) && idNum > 0 ? `Server #${idNum}` : '';
  }

  resolveNpcDisplayName(ent) {
    if (!ent) return '';
    const npc = ent.templateId ? this.lookupNpcById(ent.templateId) : null;
    if (npc?.desc) {
      const s = this.lookupString(npc.desc);
      if (s && s !== npc.desc) return s;
    }
    if (ent.l10nId) {
      const s = this.lookupStringById(ent.l10nId);
      if (s) return s;
    }
    if (npc?.name) return npc.name;
    return ent.name || (ent.templateId ? `#${ent.templateId}` : '');
  }

  fixupText(rawText) {
    if (!this.initialized || rawText === undefined || rawText === null) return String(rawText || '');
    return this._withCStr(String(rawText), (tp) => this.module.UTF8ToString(this.module._aion_xml_fixup_text(tp)));
  }

  // ---------- CryNet Wire Crypto & World Entities (Adapter-Profile Driven) ----------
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

  gameBuildTargetSelect(targetObjectId, selectTargetOfTarget = false) {
    if (!this.initialized || typeof this.module._aion_net_game_build_target_select !== 'function') return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_game_build_target_select(targetObjectId >>> 0, selectTargetOfTarget ? 1 : 0));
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

  gameBuildCreateCharacter({ accountName = '', charName = '', gender = 1, race = 0, classId = 1, heightPercent = 100 } = {}) {
    if (!this.initialized) return new Uint8Array(0);
    const m = this.module;
    return this._withCStr(accountName, (ap) =>
      this._withCStr(charName, (cp) =>
        this._copyTxFrame(m._aion_net_game_build_create_char(ap, cp, gender >>> 0, race >>> 0, classId >>> 0, heightPercent >>> 0))
      )
    );
  }

  gameBuildDeleteCharacter(objectId) {
    if (!this.initialized) return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_game_build_delete_char(objectId >>> 0));
  }

  gameBuildRestoreCharacter(objectId) {
    if (!this.initialized) return new Uint8Array(0);
    return this._copyTxFrame(this.module._aion_net_game_build_restore_char(objectId >>> 0));
  }

  async resolveWorldLevelName(worldId) {
    const idStr = String(worldId || '').trim();
    if (!idStr) return '';
    if (!this._worldIdMapPromise) {
      this._worldIdMapPromise = (async () => {
        const map = new Map();
        await this.locateAndMountMissingPaks?.(['world/worldid.xml', 'worldid.xml']);
        const wid = await this.decodeXmlFromPakAsync('world/worldid.xml');
        for (const node of (wid?.tree?.children || [])) {
          const widVal = String(node?.attrs?.id || '').trim();
          const nm = String(node?.text || node?.attrs?.name || '').trim().toLowerCase();
          if (widVal && nm) map.set(widVal, nm);
        }
        this._worldIdMap = map;
        return map;
      })();
    }
    const map = await this._worldIdMapPromise;
    return map.get(idStr) || '';
  }

  async resolveWorldDisplayName(worldId) {
    const code = await this.resolveWorldLevelName(worldId);
    if (!code) return String(worldId || '');
    const levelStringsPath = this.listEntries('.xml').find((e) => /(?:^|\/)strings\/client_strings_level\.xml$/i.test(e));
    if (levelStringsPath && !this._levelStringsLoaded) {
      await this.loadStringsFromPakAsync(levelStringsPath);
      this._levelStringsLoaded = true;
    }
    const baseCode = code.toUpperCase();
    const candidates = [baseCode];
    if (/\d[a-z]$/i.test(baseCode)) candidates.push(baseCode.slice(0, -1));
    for (const c of candidates) {
      const key = `STR_ZONE_NAME_${c}`;
      const localized = this.lookupString(key);
      if (localized && localized !== key) return localized;
    }
    return baseCode;
  }

  async ensureClientCatalogsAsync() {
    if (!this._catalogsPromise) {
      this._catalogsPromise = (async () => {
        const stringPaths = [
          'strings/client_strings_ui.xml',
          'strings/client_strings_level.xml',
          'strings/client_strings_msg.xml',
          'strings/client_strings_npc.xml',
          'strings/client_strings_monster.xml',
          'strings/client_strings_etc.xml',
          'strings/client_strings_dic_people.xml',
          'strings/client_strings_dic_monster.xml',
          'strings/client_strings_item.xml',
          'strings/client_strings_item2.xml',
          'strings/client_strings_quest.xml',
          'strings/client_strings_pc.xml',
          'strings/stringtable_dialog.xml',
          'strings/error/clienterrormsgs.xml'
        ];
        await this.locateAndMountMissingPaks?.([
          ...stringPaths,
          'ui/serverlist.xml',
          'data/ui/serverlist.xml',
          'pc/client_character_class_info.xml',
          'data/pc/client_character_class_info.xml',
          'pc/client_pcrace.xml',
          'items/client_items.xml',
          'npcs/client_npcs.xml',
          'data/npcs/client_npcs.xml'
        ]);
        const xmls = this.listEntries('.xml');
        for (const sp of stringPaths) {
          const found = xmls.find((e) => e.toLowerCase() === sp || e.toLowerCase().endsWith('/' + sp));
          if (found) await this.loadStringsFromPakAsync(found);
        }
        this._levelStringsLoaded = true;
        this._uiStringsLoaded = true;

        if (!this._serverListNames) {
          this._serverListNames = new Map();
          const srvPath = xmls.find((e) => /(?:^|\/)(?:ui\/)?serverlist\.xml$/i.test(e)) || 'ui/serverlist.xml';
          const srvXml = await this.decodeXmlFromPakAsync(srvPath);
          const walkSrv = (node) => {
            if (!node) return;
            if (node.tag === 'server') {
              const idNum = Number(node.attrs?.id ?? node.children?.find((c) => c.tag === 'id')?.text);
              const nameText = node.attrs?.name || node.children?.find((c) => c.tag === 'name')?.text || node.text || '';
              if (Number.isFinite(idNum) && idNum > 0 && nameText.trim()) {
                this._serverListNames.set(idNum, this.lookupString(nameText.trim()) || nameText.trim());
              }
            }
            for (const c of (node.children || [])) walkSrv(c);
          };
          walkSrv(srvXml?.tree);
        }

        if (!this._classInfoMap) {
          this._classInfoMap = new Map();
          const clsPath = xmls.find((e) => /(?:^|\/)pc\/client_character_class_info\.xml$/i.test(e)) || 'pc/client_character_class_info.xml';
          const clsXml = await this.decodeXmlFromPakAsync(clsPath);
          const infoByClassName = new Map();
          for (const node of (clsXml?.tree?.children || [])) {
            const getTag = (t) => node.children?.find((c) => c.tag === t)?.text?.trim() || '';
            const className = getTag('class_name');
            if (className) {
              infoByClassName.set(className.toLowerCase(), {
                xmlId: Number(getTag('id')) || 0,
                className,
                descRaw: getTag('desc')
              });
            }
          }
          this._classInfoByName = infoByClassName;

          // Classic 5.0 protocol classId -> authoritative L10N string key / ID from Strings.pak + client_character_class_info.xml
          const classicClassL10nRefs = {
            0: { key: 'STR_CLASS_NAME_WARRIOR', strId: 240000, xmlName: 'warrior' },
            1: { key: 'STR_CLASS_NAME_FIGHTER', strId: 240001, xmlName: 'fighter' },
            2: { key: 'STR_CLASS_NAME_KNIGHT', strId: 240002, xmlName: 'knight' },
            3: { key: 'STR_CLASS_NAME_SCOUT', strId: 240003, xmlName: 'scout' },
            4: { key: 'STR_CLASS_NAME_ASSASSIN', strId: 240004, xmlName: 'assassin' },
            5: { key: 'STR_CLASS_NAME_RANGER', strId: 240005, xmlName: 'ranger' },
            6: { key: 'STR_CLASS_NAME_MAGE', strId: 240006, xmlName: 'mage' },
            7: { key: 'STR_CLASS_NAME_WIZARD', strId: 240007, xmlName: 'wizard' },
            8: { key: 'STR_CLASS_NAME_ELEMENTALIST', strId: 240008, xmlName: 'elementallist' },
            9: { key: 'STR_CLASS_NAME_CLERIC', strId: 240009, xmlName: 'cleric' },
            10: { key: 'STR_CLASS_NAME_PRIEST', strId: 240010, xmlName: 'priest' },
            11: { key: 'STR_CLASS_NAME_CHANTER', strId: 240011, xmlName: 'chanter' },
            12: { key: 'STR_CLASS_NAME_MONK', strId: 907565, xmlName: 'monk' },
            13: { key: 'STR_CLASS_NAME_THUNDERER', strId: 907566, xmlName: 'thunderer' },
            15: { key: 'STR_CLASS_NAME_STRIKER', strId: 908460, xmlName: 'striker' },
            16: { key: 'STR_CLASS_NAME_BATTLEMASTER', strId: 908461, xmlName: 'battlemaster' },
            17: { key: 'STR_CLASS_NAME_ARTIST', strId: 1990003, xmlName: 'artist' },
            18: { key: 'STR_CLASS_NAME_ORCHESTRATOR', strId: 909301, xmlName: 'orchestrator' },
            19: { key: 'STR_CLASS_NAME_LUMINES', strId: 909302, xmlName: 'lumines' },
            20: { key: 'STR_CLASS_NAME_BARD', strId: 1990004, xmlName: 'bard' },
            21: { key: 'STR_CLASS_NAME_ENGINEER', strId: 913661, xmlName: 'engineer' },
            22: { key: 'STR_CLASS_NAME_GUNNER', strId: 913662, xmlName: 'gunner' },
            24: { key: 'STR_CLASS_NAME_REAPER', strId: 914615, xmlName: 'reaper' },
            25: { key: 'STR_CLASS_NAME_SOUL_REAPER', strId: 914138, xmlName: 'runeblade' }
          };
          for (const [cidStr, ref] of Object.entries(classicClassL10nRefs)) {
            const cid = Number(cidStr);
            const xmlInfo = infoByClassName.get(ref.xmlName);
            let loc = this.lookupString(ref.key);
            if (!loc || loc === ref.key) loc = this.lookupStringById(ref.strId);
            if ((!loc || loc === ref.key) && xmlInfo?.descRaw) {
              const s = this.lookupString(xmlInfo.descRaw);
              if (s && s !== xmlInfo.descRaw) loc = s;
            }
            if (loc && loc !== ref.key) {
              this._classInfoMap.set(cid, {
                id: cid,
                className: xmlInfo?.className || ref.xmlName,
                displayName: loc
              });
            }
          }
        }

        const itemPath = xmls.find((e) => /(?:^|\/)items\/client_items\.xml$/i.test(e)) || 'items/client_items.xml';
        await this.indexItemsCatalogFromPakAsync(itemPath);

        const npcPath = xmls.find((e) => /(?:^|\/)npcs\/client_npcs\.xml$/i.test(e)) || 'npcs/client_npcs.xml';
        await this.indexNpcsCatalogFromPakAsync(npcPath);
      })();
    }
    return this._catalogsPromise;
  }

  resolveClassDisplayNameSync(classId) {
    const id = Number(classId);
    if (this._classInfoMap?.has(id)) {
      return this._classInfoMap.get(id).displayName;
    }
    const rss = this.lookupString(`STR_RSS_CLASS_STATE_CLASS_${id}`);
    if (rss && !rss.startsWith('STR_')) return rss;
    return Number.isFinite(id) ? String(id) : '';
  }

  async resolveClassDisplayName(classId) {
    await this.ensureClientCatalogsAsync();
    return this.resolveClassDisplayNameSync(classId);
  }

  async resolveEntityMeshAsync(ent) {
    if (!ent) return null;
    await this.ensureClientCatalogsAsync();
    if (!this._entityMeshCache) this._entityMeshCache = new Map();

    const isNpc = Boolean(ent.isNpc);
    const visItems = Array.isArray(ent.visibleItems) ? ent.visibleItems.filter((x) => Number(x?.itemId) > 0) : [];
    const equipSig = visItems.map((x) => `${x.slot}:${x.itemId}`).sort().join(',');
    const cacheKey = isNpc
      ? `npc_${ent.templateId || 0}`
      : `pc_${ent.race || 0}_${ent.gender || 0}_${equipSig}`;
    if (this._entityMeshCache.has(cacheKey)) {
      return this._entityMeshCache.get(cacheKey);
    }

    const parts = [];

    if (isNpc && ent.templateId) {
      const npc = this.lookupNpcById(ent.templateId);
      if (npc && npc.dir && npc.mesh) {
        const cleanDir = npc.dir.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase();
        const meshLower = npc.mesh.toLowerCase();
        const leafDir = cleanDir.split('/').pop();
        const candidates = [
          `objects/${cleanDir}/${meshLower}.cgf`,
          `objects/${cleanDir}/mesh/${meshLower}.cgf`,
          `objects/npc/${leafDir}/${meshLower}.cgf`
        ];
        const modelScale = 0.01 * ((Number(npc.scale) || 100) / 100.0);
        await this.locateAndMountMissingPaks?.(candidates);
        for (const cgfPath of candidates) {
          const m = await this.loadCgfFromPakAsync(cgfPath, modelScale);
          if (m && m.vertices && m.indices && m.vertexCount > 0) {
            const materialBundle = await this.loadMaterialBundleForMesh(m, null, null);
            parts.push({ mesh: m, materialBundle, path: cgfPath });
            break;
          }
        }
      }
    } else if (!isNpc) {
      const racePrefix = Number(ent.race) === 1 ? 'd' : 'l';
      const genderChar = Number(ent.gender) === 0 ? 'm' : 'f';
      const code = `${racePrefix}${genderChar}`;
      const pcPartPaths = [];
      for (const vis of visItems) {
        const itemDef = this.lookupItemById(vis.itemId);
        const eqSlot = String(itemDef?.equipmentSlots || '').toLowerCase();
        if (eqSlot && !/torso|leg|glove|foot|shoulder|waist/.test(eqSlot)) continue;
        const meshName = (itemDef?.meshChange && itemDef.meshChange !== '0')
          ? itemDef.meshChange
          : itemDef?.mesh;
        if (meshName) {
          const cleanM = meshName.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\.cgf$/i, '').toLowerCase();
          if (!cleanM) continue;
          if (cleanM.includes('/')) {
            pcPartPaths.push(`${cleanM}.cgf`);
          } else if (cleanM.startsWith(code)) {
            pcPartPaths.push(`objects/pc/${code}/mesh/${cleanM}.cgf`);
          } else {
            pcPartPaths.push(`objects/pc/${code}/mesh/${code}${cleanM}.cgf`);
          }
        }
      }
      // Authentic base head/hair + verified Classic 5.0 starter body/armor set fallback when no torso/body loaded
      pcPartPaths.push(`objects/pc/${code}/mesh/${code}001_head.cgf`);
      pcPartPaths.push(`objects/pc/${code}/mesh/${code}001_hair.cgf`);

      const uniquePaths = [...new Set(pcPartPaths)];
      await this.locateAndMountMissingPaks?.(uniquePaths);
      const loadedMeshes = [];
      for (const cgfPath of uniquePaths) {
        const m = await this.loadCgfFromPakAsync(cgfPath, 0.01);
        if (m && m.vertices && m.indices && m.vertexCount > 0) {
          loadedMeshes.push({ mesh: m, path: cgfPath });
        }
      }
      const hasBodyMesh = loadedMeshes.some((p) => /_(?:body|torso)(?:[a-z0-9]*)?\.cgf$/i.test(p.path));
      if (!hasBodyMesh) {
        const starterParts = [
          `objects/pc/${code}/mesh/${code}ch_a001_body.cgf`,
          `objects/pc/${code}/mesh/${code}ch_a001_leg.cgf`,
          `objects/pc/${code}/mesh/${code}ch_a001_hand.cgf`,
          `objects/pc/${code}/mesh/${code}ch_a001_foot.cgf`,
          `objects/pc/${code}/mesh/${code}ch_a001_shoulder.cgf`
        ];
        await this.locateAndMountMissingPaks?.(starterParts);
        for (const sp of starterParts) {
          if (loadedMeshes.some((p) => p.path === sp)) continue;
          const m = await this.loadCgfFromPakAsync(sp, 0.01);
          if (m && m.vertices && m.indices && m.vertexCount > 0) {
            loadedMeshes.push({ mesh: m, path: sp });
          }
        }
      }
      if (loadedMeshes.length > 0) {
        const texRefs = new Set();
        const addTexRef = (r) => {
          const clean = String(r || '').trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
          if (!clean) return;
          texRefs.add(clean);
          if (clean.includes('/mesh/')) texRefs.add(clean.replace('/mesh/', '/texture/'));
        };
        for (const lm of loadedMeshes) {
          const mtl = lm.mesh.material || {};
          addTexRef(mtl.diffuseTex);
          addTexRef(mtl.normalTex);
          addTexRef(mtl.specularTex);
          addTexRef(mtl.emissiveTex);
        }
        if (texRefs.size > 0) {
          await this.locateAndMountMissingPaks?.([...texRefs]);
        }
        const allDds = this.listEntries('.dds');
        for (const lm of loadedMeshes) {
          const materialBundle = await this.loadMaterialBundleForMesh(lm.mesh, null, allDds, true);
          parts.push({ mesh: lm.mesh, materialBundle, path: lm.path });
        }
      }
    }

    if (parts.length === 0) {
      this._entityMeshCache.set(cacheKey, null);
      return null;
    }

    const result = {
      parts,
      mesh: parts[0].mesh,
      materialBundle: parts[0].materialBundle,
      path: parts[0].path,
      cacheKey
    };
    this._entityMeshCache.set(cacheKey, result);
    return result;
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

  async discoverAndMountClientPaks(onProgress = () => {}, options = {}) {
    await this.init();

    const cfg = await this.loadClientConfig();
    const activeLang = String(options.language || cfg?.activeLanguage || 'bra').trim().toLowerCase();
    let mountedCount = 0;
    let availablePaks = [];
    const looseEntries = [];
    const bootScopes = [
      /^levels\/login\//i,
      /^data\/(ui|strings|fonts|material|skydome)\//i,
      /^sounds\/ui\//i,
      /^textures\/ui\/ui\.pak$/i
    ];
    const langDataRe = new RegExp(`^l10n\\/${activeLang}\\/data\\/`, 'i');
    const langTexRe = new RegExp(`^l10n\\/${activeLang}\\/textures\\/textures\\.pak$`, 'i');

    try {
      const catalogRes = await fetch(`/api/byoc/paks?lang=${encodeURIComponent(activeLang)}`);
      if (catalogRes.ok) {
        const catalog = await catalogRes.json();
        if (catalog.ok && Array.isArray(catalog.paks)) {
          availablePaks = catalog.paks;
          const bootPaks = catalog.paks
            .filter((p) => {
              const k = String(p.key || p.relPath || '').toLowerCase();
              return bootScopes.some((re) => re.test(k)) || langDataRe.test(k) || langTexRe.test(k);
            })
            .sort((a, b) => ((a.priority || 0) - (b.priority || 0)) || ((a.sizeBytes || 0) - (b.sizeBytes || 0)));

          for (const pak of bootPaks) {
            try {
              const pakKey = String(pak.key || pak.relPath || pak.filename).toLowerCase();
              onProgress?.(`MONTANDO VFS CD-ONLY: ${pak.relPath || pak.filename}...`);
              const pakUrl = `/api/byoc/pak?path=${encodeURIComponent(pak.relPath || pakKey)}`;
              const res = await this.mountPakStreamFromUrl(
                pakKey,
                pakUrl,
                pak.sizeBytes || 0,
                Boolean(catalog.supportsRange),
                { bindRoot: pak.bindRoot || '', priority: pak.priority || 0 }
              );
              if (res.ok) mountedCount++;
            } catch (pakErr) {
              console.warn(`[CryWASM] Skipping client PAK ${pak.relPath || pak.filename}:`, pakErr?.message || pakErr);
            }
          }
        }
      }

      const vfsLoginRes = await fetch('/api/vfs/index?prefix=Levels/login');
      if (vfsLoginRes.ok) {
        const vfsLogin = await vfsLoginRes.json();
        if (vfsLogin.ok && Array.isArray(vfsLogin.looseFiles)) {
          const priorityLoose = vfsLogin.looseFiles.filter((f) =>
            /\.(xml|lst)$/i.test(f.key) && f.sizeBytes <= 1024 * 1024
          );
          for (const lf of priorityLoose) {
            const vpath = String(lf.key || '').replace(/^levels\/login\/\.aion_cache\//i, 'levels/login/');
            const mounted = await this.mountLooseFileFromUrl(vpath, `/api/vfs/file?path=${encodeURIComponent(lf.relPath)}`);
            if (mounted.ok) looseEntries.push(vpath);
          }
        }
      }
    } catch (err) {
      console.warn('[CryWASM] Client PAK discovery unavailable, continuing cleanly:', err?.message || err);
    }

    const cgfEntries = this.listEntries('.cgf');
    const ddsEntries = this.listEntries('.dds');
    const h32Entries = this.listEntries('.h32');
    const cafEntries = this.listEntries('.caf');
    const ttfEntries = this.listEntries('.ttf');
    const oggEntries = this.listEntries('.ogg');
    const xmlEntries = this.listEntries('.xml');

    // Load core UI/Dialog/Error L10N String Tables for boot (NPC catalog strings load on demand in ensureClientCatalogsAsync)
    onProgress?.('CARREGANDO TABELAS DE STRINGS L10N...');
    const stringTargets = [
      'strings/client_strings_ui.xml',
      'strings/client_strings_level.xml',
      'strings/stringtable_dialog.xml',
      'strings/client_strings_msg.xml',
      'strings/client_strings_pc.xml',
      'strings/error/clienterrormsgs.xml'
    ];
    for (const sPath of stringTargets) {
      const matched = xmlEntries.find((e) => e.toLowerCase() === sPath);
      if (matched) {
        await this.loadStringsFromPakAsync(matched);
      }
    }
    this._uiStringsLoaded = true;
    this._levelStringsLoaded = xmlEntries.some((e) => e.toLowerCase() === 'strings/client_strings_level.xml');

    let fontSystem = null;
    const preferredFont =
      ttfEntries.find((e) => /aionatreia\.ttf$/i.test(e)) ||
      ttfEntries[0] ||
      null;
    if (preferredFont) {
      onProgress?.('INICIALIZANDO CRYFONT (FREETYPE 2)...');
      const fRes = await this.loadFontFromPakAsync(preferredFont);
      if (fRes.ok) {
        fontSystem = fRes;
      }
    }

    const defaultUiSound = oggEntries.find((e) => /(?:^|\/)01open\.ogg$/i.test(e)) || oggEntries[0] || null;
    const defaultMusicTrack = oggEntries.find((e) => /login_bgm-light\.ogg$/i.test(e))
      || oggEntries.find((e) => /login_bgm-main\.ogg$/i.test(e))
      || null;

    let externalMaterials = [];
    const materialsXmlEntry =
      xmlEntries.find((e) => /^levels\/login\/materials\.xml$/i.test(e)) ||
      xmlEntries.find((e) => /(?:^|\/)materials\.xml$/i.test(e));
    if (materialsXmlEntry) {
      onProgress?.('CARREGANDO MATERIALS.XML DO CLIENTE...');
      const matRes = await this.loadMaterialsFromPakAsync(materialsXmlEntry);
      if (matRes.ok) externalMaterials = matRes.materials;
    }
    const matClientXml = xmlEntries.find((e) => /(?:^|\/)material_client\.xml$/i.test(e));
    if (matClientXml) {
      const matRes = await this.loadMaterialsFromPakAsync(matClientXml);
      if (matRes.ok && matRes.materials?.length > 0 && externalMaterials.length === 0) {
        externalMaterials = matRes.materials;
      }
    }

    const uiScreens = {};
    const uiScreenTargets = [
      { key: 'preload', pattern: /(?:^|\/)(?:ui\/)?ui_preload\.xml$/i },
      { key: 'colortable', pattern: /(?:^|\/)(?:ui\/)?ui_colortable\.xml$/i },
      { key: 'login', pattern: /(?:^|\/)ui_login\.xml$/i },
      { key: 'serverSelect', pattern: /(?:^|\/)ui_serverselect\.xml$/i },
      { key: 'charSelect', pattern: /(?:^|\/)ui_select\.xml$/i },
      { key: 'lobbySelect', pattern: /(?:^|\/)ui_lobby_select\.xml$/i },
      { key: 'charCreate', pattern: /(?:^|\/)ui_create\.xml$/i },
      { key: 'gameHud', pattern: /(?:^|\/)ui_game\.xml$/i },
      { key: 'gameHudS2', pattern: /(?:^|\/)ui_gamehud_s2\.xml$/i },
      { key: 'gameHudS1', pattern: /(?:^|\/)ui_gamehud_s1\.xml$/i },
      { key: 'hudSkinsS2', pattern: /(?:^|\/)preload\/hud_s2\.xml$/i },
      { key: 'hudSkinsS1', pattern: /(?:^|\/)preload\/hud_s1\.xml$/i },
      { key: 'basicStatus', pattern: /(?:^|\/)game_hud_s2\/basic_status_dialog\.xml$/i, fallback: /(?:^|\/)game_hud_s1\/basic_status_dialog\.xml$/i },
      { key: 'expBar', pattern: /(?:^|\/)game_hud_s2\/exp_bar_dialog\.xml$/i, fallback: /(?:^|\/)game_hud_s1\/exp_bar_dialog\.xml$/i },
      { key: 'subzoneName', pattern: /(?:^|\/)game_hud_s2\/subzone_name_dialog\.xml$/i, fallback: /(?:^|\/)game_hud_s1\/subzone_name_dialog\.xml$/i },
      { key: 'radarDialog', pattern: /(?:^|\/)game_hud_s2\/radar_dialog\.xml$/i, fallback: /(?:^|\/)game_hud_s1\/radar_dialog\.xml$/i },
      { key: 'quickbarDialog', pattern: /(?:^|\/)game_hud_s2\/quickbar_dialog\.xml$/i, fallback: /(?:^|\/)game_hud_s1\/quickbar_dialog\.xml$/i },
      { key: 'startDialog', pattern: /(?:^|\/)game_hud_s2\/start_dialog\.xml$/i, fallback: /(?:^|\/)game_hud_s1\/start_dialog\.xml$/i },
      { key: 'targetDialog', pattern: /(?:^|\/)game\/target_dialog\.xml$/i },
      { key: 'chatDialog', pattern: /(?:^|\/)game\/chat_dialog\.xml$/i }
    ];
    for (const target of uiScreenTargets) {
      const entry = xmlEntries.find((e) => target.pattern.test(e))
        || (target.fallback ? xmlEntries.find((e) => target.fallback.test(e)) : null);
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

    this.uiScreens = uiScreens;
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
      activeLanguage: activeLang,
      clientConfig: this.clientConfig || null,
      availablePaks,
      mountedCount,
      looseEntries,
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
      fontSystem,
      audioCatalog: {
        uiClick: defaultUiSound,
        musicTrack: defaultMusicTrack
      },
      luaInit
    };
  }

  async locateAndMountMissingPaks(virtualPaths = [], onProgress = null) {
    await this.init();
    const m = this.module;
    const exactEntries = new Set((this.listEntries('') || []).map((e) => String(e || '').toLowerCase()));
    const cleanWanted = [];
    for (const raw of (Array.isArray(virtualPaths) ? virtualPaths : [])) {
      const clean = String(raw || '').trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
      if (!clean) continue;
      // Exact full-path check prevents C++ basename fallback (e.g. levels/login/mission_mission0.xml)
      // from shadowing another level's PAK (e.g. levels/lf1/mission_mission0.xml).
      const existsExact = clean.includes('/')
        ? exactEntries.has(clean)
        : Boolean(this._withCStr(clean, (p) => m._aion_pak_get_entry_meta(p, 0)));
      if (!existsExact) cleanWanted.push(clean);
    }
    if (cleanWanted.length === 0) return { mounted: 0, matches: {} };

    let matches = {};
    try {
      const res = await fetch('/api/vfs/locate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths: cleanWanted, lang: this.clientConfig?.activeLanguage || null })
      });
      if (res.ok) {
        const json = await res.json();
        if (json?.ok && json.matches) matches = json.matches;
      }
    } catch {}

    let mounted = 0;
    const uniquePaks = new Map();
    for (const [vpath, matchInfo] of Object.entries(matches)) {
      if (matchInfo?.loose && matchInfo.relPath) {
        try {
          const lr = await this.mountLooseFileFromUrl(
            vpath,
            `/api/vfs/file?path=${encodeURIComponent(matchInfo.relPath)}&nocache=${Date.now()}`,
            { bypassCache: true }
          );
          if (lr.ok) mounted++;
        } catch {}
      } else if (matchInfo?.key && !uniquePaks.has(matchInfo.key)) {
        uniquePaks.set(matchInfo.key, matchInfo);
      }
    }
    for (const pak of uniquePaks.values()) {
      const alreadyMounted = this.streamSources.has(pak.key) || this.mountedPaks.some((mp) => mp.name === pak.key);
      if (alreadyMounted) continue;
      try {
        onProgress?.(`MONTANDO RECURSO DINÂMICO: ${pak.relPath || pak.filename}...`);
        const pakUrl = `/api/byoc/pak?path=${encodeURIComponent(pak.relPath || pak.key)}`;
        const mr = await this.mountPakStreamFromUrl(pak.key, pakUrl, pak.sizeBytes || 0, true, {
          bindRoot: pak.bindRoot || '',
          priority: pak.priority || 0
        });
        if (mr.ok) mounted++;
      } catch {}
    }
    return { mounted, matches };
  }

  _parseXmlAttrMap(attrText) {
    const out = {};
    const re = /([A-Za-z0-9_:-]+)\s*=\s*"([^"]*)"/g;
    let match;
    while ((match = re.exec(attrText)) !== null) {
      out[match[1]] = match[2];
    }
    return out;
  }

  _buildCrySkyboxFaces(tex12, tex34, tex5) {
    const S = 1800.0;
    const B = -450.0;
    const faces = [];
    const makeQuad = (id, tex, vertsData) => ({
      id,
      vertices: new Float32Array(vertsData),
      indices: new Uint32Array([0, 1, 2, 1, 3, 2]),
      texture: tex
    });
    if (tex12) {
      tex12.clamp = true;
      // North (-Z_web = +Y_cry): top half V 0.002..0.498
      faces.push(makeQuad('skybox_north', tex12, [
        -S,  S, -S,  0, 0,  1,  0.002, 0.002,
         S,  S, -S,  0, 0,  1,  0.998, 0.002,
        -S,  B, -S,  0, 0,  1,  0.002, 0.498,
         S,  B, -S,  0, 0,  1,  0.998, 0.498
      ]));
      // West (+X_web = +X_cry, Login_07 focal direction): bottom half V 0.998..0.502 per CRESky
      faces.push(makeQuad('skybox_west', tex12, [
         S,  S, -S, -1, 0,  0,  0.002, 0.998,
         S,  S,  S, -1, 0,  0,  0.998, 0.998,
         S,  B, -S, -1, 0,  0,  0.002, 0.502,
         S,  B,  S, -1, 0,  0,  0.998, 0.502
      ]));
    }
    if (tex34) {
      tex34.clamp = true;
      // South (+Z_web = -Y_cry): top half V 0.002..0.498
      faces.push(makeQuad('skybox_south', tex34, [
         S,  S,  S,  0, 0, -1,  0.002, 0.002,
        -S,  S,  S,  0, 0, -1,  0.998, 0.002,
         S,  B,  S,  0, 0, -1,  0.002, 0.498,
        -S,  B,  S,  0, 0, -1,  0.998, 0.498
      ]));
      // East (-X_web = -X_cry): bottom half V 0.998..0.502
      faces.push(makeQuad('skybox_east', tex34, [
        -S,  S,  S,  1, 0,  0,  0.002, 0.998,
        -S,  S, -S,  1, 0,  0,  0.998, 0.998,
        -S,  B,  S,  1, 0,  0,  0.002, 0.502,
        -S,  B, -S,  1, 0,  0,  0.998, 0.502
      ]));
    }
    if (tex5) {
      tex5.clamp = true;
      // Top (+Y_web = +Z_cry)
      faces.push(makeQuad('skybox_top', tex5, [
        -S,  S,  S,  0, -1, 0,  0.002, 0.002,
         S,  S,  S,  0, -1, 0,  0.998, 0.002,
        -S,  S, -S,  0, -1, 0,  0.002, 0.998,
         S,  S, -S,  0, -1, 0,  0.998, 0.998
      ]));
    }
    return faces;
  }

  async loadLevelSceneAssets(levelName = 'login', onProgress = () => {}, options = {}) {
    await this.init();
    const isLoginScene = /^login$/i.test(levelName);
    const levelPrefix = `levels/${String(levelName || 'login').toLowerCase()}`;
    const availablePaks = this.mountedPaks.length > 0 ? await (async () => {
      try {
        const r = await fetch(`/api/byoc/paks?lang=${encodeURIComponent(this.clientConfig?.activeLanguage || 'bra')}`);
        if (r.ok) { const j = await r.json(); return j.paks || []; }
      } catch {}
      return [];
    })() : [];

    // 1. Read mission_mission0.xml & leveldata.xml from mounted Level.pak / loose cache
    let missionXmlText = '';
    const missionBytes = await this.readEntryBytesAsync(`${levelPrefix}/mission_mission0.xml`);
    if (missionBytes && missionBytes.byteLength > 0) {
      missionXmlText = new TextDecoder('utf-8').decode(missionBytes);
    }

    const timeEnvs = [];
    for (const m of missionXmlText.matchAll(/<TimeEnvOption\s+([^>]+?)\/?>/gi)) {
      timeEnvs.push(this._parseXmlAttrMap(m[1]));
    }
    const wantTimeEnv = options?.timeEnvName ? String(options.timeEnvName).toLowerCase() : '';
    const activeTimeEnv =
      (wantTimeEnv ? timeEnvs.find((t) => (t.name || '').toLowerCase() === wantTimeEnv) : null) ||
      (isLoginScene ? timeEnvs.find((t) => /^login_07$/i.test(t.name || '')) : null) ||
      (isLoginScene ? timeEnvs.find((t) => /^login/i.test(t.name || '')) : null) ||
      timeEnvs.find((t) => /^daylight$/i.test(t.name || '')) ||
      timeEnvs.find((t) => /^default$/i.test(t.name || '')) ||
      timeEnvs[0] ||
      {};

    const cameraSources = [];
    for (const m of missionXmlText.matchAll(/<Entity\s+([^>]*EntityClass="CameraSource"[^>]*?)\/?>/gi)) {
      cameraSources.push(this._parseXmlAttrMap(m[1]));
    }
    const wantCamName = options?.cameraName ? String(options.cameraName).toLowerCase() : '';
    const activeCamRaw =
      (wantCamName ? cameraSources.find((c) => (c.Name || '').toLowerCase() === wantCamName) : null) ||
      (isLoginScene ? (cameraSources.find((c) => /^camera_login_07$/i.test(c.Name || '')) || cameraSources.find((c) => /^camera_login/i.test(c.Name || '')) || cameraSources[0]) : null) ||
      null;

    let cameraPreset = null;
    if (activeCamRaw && activeCamRaw.Pos) {
      const p = activeCamRaw.Pos.split(',').map(Number);
      const a = (activeCamRaw.Angles || '0,0,90').split(',').map(Number);
      if (p.length >= 3 && p.every(Number.isFinite)) {
        const pitchRad = (Number(a[0]) || 0) * (Math.PI / 180.0);
        const yawRad = (Number(a[2]) || 0) * (Math.PI / 180.0);
        // CryEngine CameraSource looks along -Y_cry at Angles=(0,0,0), turning +X at Yaw=+90
        const fxCry = Math.sin(yawRad) * Math.cos(pitchRad);
        const fyCry = -Math.cos(yawRad) * Math.cos(pitchRad);
        const fzCry = -Math.sin(pitchRad);
        const fovRad = Number(activeCamRaw.FOV);
        cameraPreset = {
          name: activeCamRaw.Name || 'Camera_Login_07',
          pos: [p[0], p[2], -p[1]],
          dir: [fxCry, fzCry, -fyCry],
          fovRad: Number.isFinite(fovRad) && fovRad > 0.2 ? fovRad : 1.5708,
          fovIsHorizontal: true,
          near: 0.5,
          far: Math.max(4000, Number(activeTimeEnv.view_dist) * 2.5 || 5000),
          allowOrbit: !isLoginScene,
          disableHoverParallax: isLoginScene
        };
      }
    }

    const parseRgb255 = (str, fallback) => {
      if (!str) return fallback;
      const parts = str.split(',').map((s) => Math.max(0, Math.min(1, Number(s) / 255.0)));
      return parts.length >= 3 && parts.every(Number.isFinite) ? [parts[0], parts[1], parts[2]] : fallback;
    };
    const sunMatch = missionXmlText.match(/<Lighting_000\s+([^>]+?)\/?>/i);
    const sunAttrs = sunMatch ? this._parseXmlAttrMap(sunMatch[1]) : {};
    const sunVecRaw = (sunAttrs.SunVector || '0.64,0.71,0.29').split(',').map(Number);
    const fogEnd = Math.max(100, Number(activeTimeEnv.fog_end) || 1200);
    const environmentLighting = {
      sunDir: sunVecRaw.length >= 3 ? [sunVecRaw[0], Math.abs(sunVecRaw[2]) || 0.35, -sunVecRaw[1]] : [0.58, 0.45, -0.68],
      sunColor: parseRgb255(activeTimeEnv.env_color, [0.95, 0.85, 0.72]),
      ambientColor: [0.42, 0.46, 0.54],
      fogColor: parseRgb255(activeTimeEnv.fog_color, [0.85, 0.80, 0.72]),
      fogDensity: Number((0.45 / fogEnd).toFixed(6))
    };

    // 2. Dynamically mount & load SkyBox + SkyDome referenced by TimeEnvOption
    const skyboxFaces = [];
    if (activeTimeEnv.sky_box_name && availablePaks.length > 0) {
      const segs = activeTimeEnv.sky_box_name.toLowerCase().split('.');
      const group = segs[0];
      const variant = segs[segs.length - 1];
      const skyPak =
        availablePaks.find((p) => p.key.startsWith(`data/skybox/${group}/`) && p.key.includes(variant)) ||
        availablePaks.find((p) => p.key.startsWith('data/skybox/') && p.key.includes(variant)) ||
        null;
      if (skyPak) {
        onProgress?.(`CARREGANDO SKYBOX: ${skyPak.filename}...`);
        const pakUrl = `/api/byoc/pak?path=${encodeURIComponent(skyPak.relPath || skyPak.key)}`;
        await this.mountPakStreamFromUrl(skyPak.key, pakUrl, skyPak.sizeBytes || 0, true, {
          bindRoot: skyPak.bindRoot || '',
          priority: skyPak.priority || 10
        });
        const skyDds = this.listEntries('.dds').filter((e) => e.toLowerCase().startsWith(skyPak.bindRoot || 'data/skybox/'));
        const f12 = skyDds.find((e) => /_12\.dds$/i.test(e));
        const f34 = skyDds.find((e) => /_34\.dds$/i.test(e));
        const f5 = skyDds.find((e) => /_5\.dds$/i.test(e));
        const [t12, t34, t5] = await Promise.all([
          f12 ? this.loadDdsFromPakAsync(f12) : null,
          f34 ? this.loadDdsFromPakAsync(f34) : null,
          f5 ? this.loadDdsFromPakAsync(f5) : null
        ]);
        skyboxFaces.push(...this._buildCrySkyboxFaces(t12, t34, t5));
      }
    }

    let skydome = null;
    if (activeTimeEnv.skydome_name) {
      const domeXmlName = `${activeTimeEnv.skydome_name.split('.')[0].toLowerCase()}.xml`;
      const xmlMatch = this.listEntries('.xml').find((e) => e.toLowerCase().endsWith(`/${domeXmlName}`) || e.toLowerCase() === domeXmlName);
      if (xmlMatch) {
        const decoded = await this.decodeXmlFromPakAsync(xmlMatch);
        const paramsNode = decoded?.tree?.children?.find((c) => /skydome/i.test(c.tag))?.children?.find((c) => /params/i.test(c.tag));
        const domeCgfPath = paramsNode?.attrs?.path?.replace(/\\/g, '/').toLowerCase();
        if (domeCgfPath) {
          onProgress?.(`MONTANDO SKYDOME: ${domeCgfPath.split('/').pop()}...`);
          await this.locateAndMountMissingPaks([domeCgfPath], onProgress);
          const domeMesh = await this.loadCgfFromPakAsync(domeCgfPath, 0.01);
          if (domeMesh) {
            const mtl = domeMesh.material || {};
            const texRefs = [mtl.diffuseTex, mtl.emissiveTex].filter(Boolean);
            await this.locateAndMountMissingPaks(texRefs, onProgress);
            const allDds = this.listEntries('.dds');
            const matBundle = await this.loadMaterialBundleForMesh(domeMesh, null, allDds);
            skydome = { mesh: domeMesh, materialBundle: matBundle };
          }
        }
      }
    }

    // 3. Dynamically resolve brush.lst instances near focus point / active camera
    // (For full-map streaming on non-login levels, rawBrushScene + rawObjectsScene + levelInfo are also returned.)
    const worldProps = [];
    const levelInfo = isLoginScene ? null : await this.parseLevelDataXml(levelName);
    const [brushScene, objectsScene] = await Promise.all([
      this.loadBrushScene(`${levelPrefix}/brush.lst`, 1.0),
      isLoginScene ? Promise.resolve(null) : this.loadObjectsLstScene(`${levelPrefix}/objects.lst`, levelInfo?.mapWorldSize || 3072.0)
    ]);
    const shouldPreloadSubset = isLoginScene;
    if (brushScene && brushScene.instances.length > 0 && shouldPreloadSubset) {
      const focusPos = Array.isArray(options?.focusPos) && options.focusPos.length >= 3
        ? options.focusPos
        : (cameraPreset?.pos || [0, 0, 0]);
      const isSelectCam = isLoginScene && /^camera_select/i.test(cameraPreset?.name || '');
      const hasV5SelectRoom = isSelectCam && brushScene.geoms.some((g) => /login_c50_select/i.test(g || ''));
      const maxBrushDist = isSelectCam ? 16.0 : (isLoginScene ? 750.0 : 300.0);
      const nearby = [];
      for (let i = 0; i < brushScene.instances.length; i++) {
        const inst = brushScene.instances[i];
        if (!isLoginScene && inst.isCollisionOnly) continue;
        const geomPath = String(brushScene.geoms[inst.geomIndex] || '').replace(/\\/g, '/').toLowerCase();
        if (!geomPath) continue;
        if (!isLoginScene && /collision_wall|walk_obstacle|occluder/i.test(geomPath)) continue;
        if (hasV5SelectRoom && /login_c27_select_/i.test(geomPath)) continue;
        const dx = inst.modelMatrix[12] - focusPos[0];
        const dy = inst.modelMatrix[13] - focusPos[1];
        const dz = inst.modelMatrix[14] - focusPos[2];
        const dist = Math.hypot(dx, dy, dz);
        if (dist <= maxBrushDist) {
          nearby.push({ inst, geomPath, dist });
        }
      }
      nearby.sort((a, b) => a.dist - b.dist);
      const activeInstances = nearby.slice(0, isLoginScene ? 48 : 160);
      if (activeInstances.length > 0) {
        onProgress?.(`RESOLVENDO ${activeInstances.length} OBJETOS DE ${levelName.toUpperCase()}...`);
        const uniqueGeoms = [...new Set(activeInstances.map((x) => x.geomPath))];
        await this.locateAndMountMissingPaks(uniqueGeoms, onProgress);

        const loadedGeoms = new Map();
        const ddsToLocate = new Set();
        for (const gp of uniqueGeoms) {
          const mesh = await this.loadCgfFromPakAsync(gp, 0.01);
          if (mesh) {
            loadedGeoms.set(gp, mesh);
            const mtl = mesh.material || {};
            if (mtl.diffuseTex) ddsToLocate.add(mtl.diffuseTex);
            if (mtl.normalTex) ddsToLocate.add(mtl.normalTex);
            if (mtl.specularTex) ddsToLocate.add(mtl.specularTex);
            if (mtl.emissiveTex) ddsToLocate.add(mtl.emissiveTex);
          }
        }
        if (ddsToLocate.size > 0) {
          onProgress?.('CARREGANDO TEXTURAS DDS DA CENA...');
          await this.locateAndMountMissingPaks([...ddsToLocate], onProgress);
        }
        const allDds = this.listEntries('.dds');
        const matBundles = new Map();
        for (const [gp, mesh] of loadedGeoms.entries()) {
          matBundles.set(gp, await this.loadMaterialBundleForMesh(mesh, null, allDds));
        }

        for (let idx = 0; idx < activeInstances.length; idx++) {
          const { inst, geomPath } = activeInstances[idx];
          const mesh = loadedGeoms.get(geomPath);
          if (!mesh) continue;
          const mb = matBundles.get(geomPath) || {};
          const shader = String(mb.shaderName || mesh.material?.shaderName || '');
          const opacity = mb.opacity ?? mesh.material?.opacity ?? 1.0;
          const isUnlitBg = /nolight|sky|aion_bg_/i.test(shader);
          const isTransparent =
            opacity < 0.999 ||
            (mb.diffuse && mb.diffuse.bcFormat === 4) ||
            /deform|flicker|transparent|cloud/i.test(shader);
          worldProps.push({
            id: `brush_${inst.id}_${idx}`,
            name: geomPath,
            label: geomPath.split('/').pop(),
            mesh,
            materialBundle: mb,
            modelMatrix: inst.modelMatrix,
            unlit: isUnlitBg,
            ignoreFog: isUnlitBg ? 1.0 : 0.0,
            isTransparent,
            depthWrite: !isTransparent,
            alphaTest: mesh.material?.alphaTest || 0.0,
            opacity
          });
        }
      }
    }

    // Dynamically compute Login viewport framing bounds from actual Billboard_01a geometry & decoded DDS content
    if (isLoginScene && cameraPreset && /^camera_login/i.test(cameraPreset.name || '')) {
      const bbProp = worldProps.find((p) => /billboard_01a/i.test(p.name) && p.mesh?.vertices?.length >= 8);
      if (bbProp) {
        const fwd = cameraPreset.dir;
        const fwdLen = Math.hypot(fwd[0], fwd[1], fwd[2]) || 1;
        const fx = fwd[0] / fwdLen, fy = fwd[1] / fwdLen, fz = fwd[2] / fwdLen;
        let rx = fz, ry = 0, rz = -fx;
        const rLen = Math.hypot(rx, ry, rz) || 1;
        rx /= rLen; rz /= rLen;
        const ux = ry * fz - rz * fy, uy = rz * fx - rx * fz, uz = rx * fy - ry * fx;
        const m = bbProp.modelMatrix;
        const verts = bbProp.mesh.vertices;
        let maxTanX = 0, maxTanY = 0;
        for (let vi = 0; vi < verts.length; vi += 8) {
          const lx = verts[vi], ly = verts[vi + 1], lz = verts[vi + 2];
          const wx = m[0] * lx + m[4] * ly + m[8] * lz + m[12];
          const wy = m[1] * lx + m[5] * ly + m[9] * lz + m[13];
          const wz = m[2] * lx + m[6] * ly + m[10] * lz + m[14];
          const dx = wx - cameraPreset.pos[0];
          const dy = wy - cameraPreset.pos[1];
          const dz = wz - cameraPreset.pos[2];
          const depth = dx * fx + dy * fy + dz * fz;
          if (depth > 0.1) {
            maxTanX = Math.max(maxTanX, Math.abs(dx * rx + dy * ry + dz * rz) / depth);
            maxTanY = Math.max(maxTanY, Math.abs(dx * ux + dy * uy + dz * uz) / depth);
          }
        }
        let uFraction = 1.0, vFraction = 1.0;
        const diffTex = bbProp.materialBundle?.diffuse;
        if (diffTex?.rgbaData && diffTex.width > 0 && diffTex.height > 0) {
          const w = diffTex.width, h = diffTex.height, data = diffTex.rgbaData;
          let minC = w, maxC = -1, minR = h, maxR = -1;
          const step = 4;
          for (let y = 0; y < h; y += step) {
            for (let x = 0; x < w; x += step) {
              const idx4 = (y * w + x) * 4;
              if (data[idx4] + data[idx4 + 1] + data[idx4 + 2] > 18) {
                if (x < minC) minC = x;
                if (x > maxC) maxC = x;
                if (y < minR) minR = y;
                if (y > maxR) maxR = y;
              }
            }
          }
          if (maxC > minC && maxR > minR) {
            uFraction = Math.min(1.0, Math.max(0.55, (maxC - minC) / w));
            vFraction = Math.min(1.0, Math.max(0.55, (maxR - minR) / h));
          }
        }
        if (maxTanX > 0.1 && maxTanY > 0.1) {
          cameraPreset.maxHalfTanX = maxTanX * uFraction;
          cameraPreset.maxHalfTanY = maxTanY * vFraction;
        }
      }
    }

    // 4. Dynamically resolve authentic Login BGM from Sounds/music if not yet mounted
    const musicCandidates = ['sounds/music/login_bgm-main.ogg', 'sounds/music/login_bgm-light.ogg'];
    await this.locateAndMountMissingPaks(musicCandidates, null);
    const oggs = this.listEntries('.ogg');
    const musicTrack =
      oggs.find((e) => /login_bgm-main\.ogg$/i.test(e)) ||
      oggs.find((e) => /login_bgm-light\.ogg$/i.test(e)) ||
      null;

    const charSelectAnchors = {};
    const particleEmitters = [];
    const deferredLights = [];
    if (missionXmlText) {
      if (isLoginScene) {
        for (const m of missionXmlText.matchAll(/<Entity\s+([^>]*Name="Character_Position_(?:LSelect|DSelect)"[^>]*?)\/?>/gi)) {
          const ea = this._parseXmlAttrMap(m[1]);
          const p = (ea.Pos || '').split(',').map(Number);
          const a = (ea.Angles || '0,0,180').split(',').map(Number);
          if (p.length >= 3 && p.every(Number.isFinite)) {
            const key = /LSelect/i.test(ea.Name || '') ? 'light' : 'dark';
            charSelectAnchors[key] = {
              pos: [p[0], p[2], -p[1]],
              yawRad: ((Number(a[2]) || 0) * Math.PI) / 180.0
            };
          }
        }
      }

      const camPos = cameraPreset?.pos || (Array.isArray(options?.focusPos) ? options.focusPos : null);
      const isSelectMode = Boolean(wantCamName && /^camera_select/i.test(wantCamName));
      const isLoginCamera = Boolean(isLoginScene && !isSelectMode);
      const layerMatchesContext = (layerName = '') => {
        if (!isLoginScene) return true;
        if (isSelectMode) return /^(?:select_fx|select_\[race\]|select_\[class\]|customization|fx)$/i.test(layerName);
        if (isLoginCamera) return /^(?:login_screen|fx)$/i.test(layerName) || /login/i.test(layerName);
        return true;
      };
      const withinFocus = (posArr, maxR = 260) => {
        if (!camPos) return true;
        const dx = posArr[0] - camPos[0];
        const dy = posArr[1] - camPos[1];
        const dz = posArr[2] - camPos[2];
        return (dx * dx + dy * dy + dz * dz) <= maxR * maxR;
      };

      for (const m of missionXmlText.matchAll(/<Entity\b([^>]*EntityClass="ParticleEffect"[^>]*)>([\s\S]*?)<\/Entity>/gi)) {
        const ea = this._parseXmlAttrMap(m[1]);
        const layer = ea.Layer || '';
        const p = (ea.Pos || '').split(',').map(Number);
        if (p.length < 3 || !p.every(Number.isFinite)) continue;
        const webPos = [p[0], p[2], -p[1]];
        if (!layerMatchesContext(layer) && !withinFocus(webPos, 160)) continue;
        if (!withinFocus(webPos, isLoginScene ? 450 : 280)) continue;

        const propMatch = m[2].match(/<Properties\s+([^>]*?)\/?>/i);
        const pa = propMatch ? this._parseXmlAttrMap(propMatch[1]) : {};
        if (pa.bActive === '0') continue;
        const eScaleParts = (ea.Scale || '1,1,1').split(',').map(Number);
        const entScale = Number.isFinite(eScaleParts[0]) ? eScaleParts[0] : 1.0;
        const propScale = Number(pa.Scale);
        particleEmitters.push({
          name: ea.Name || 'ParticleEffect',
          layer,
          pos: webPos,
          scale: entScale * (Number.isFinite(propScale) && propScale > 0 ? propScale : 1.0),
          effectName: pa.ParticleEffect || ea.Name || 'default'
        });
      }

      for (const m of missionXmlText.matchAll(/<Entity\b([^>]*EntityClass="DeferredLight"[^>]*)>([\s\S]*?)<\/Entity>/gi)) {
        const ea = this._parseXmlAttrMap(m[1]);
        const layer = ea.Layer || '';
        const p = (ea.Pos || '').split(',').map(Number);
        if (p.length < 3 || !p.every(Number.isFinite)) continue;
        const webPos = [p[0], p[2], -p[1]];
        if (!layerMatchesContext(layer) && !withinFocus(webPos, 160)) continue;
        if (!withinFocus(webPos, isLoginScene ? 450 : 280)) continue;

        const propMatch = m[2].match(/<Properties\s+([^>]*?)\/?>/i);
        const pa = propMatch ? this._parseXmlAttrMap(propMatch[1]) : {};
        if (pa.bActive === '0') continue;
        const clr = parseRgb255(pa.clrDiffuse || '1,1,1', [1.0, 0.9, 0.75]);
        // CryEngine clrDiffuse in Mission XML may already be normalized [0..1]
        const rawParts = (pa.clrDiffuse || '1,1,1').split(',').map(Number);
        const normColor = (rawParts.length >= 3 && rawParts.every(Number.isFinite) && Math.max(...rawParts) <= 1.0)
          ? [rawParts[0], rawParts[1], rawParts[2]]
          : clr;
        const mult = Number(pa.DiffuseMultiplier);
        const outerR = Number(pa.OuterRadius);
        deferredLights.push({
          name: ea.Name || 'DeferredLight',
          layer,
          pos: webPos,
          color: normColor,
          intensity: Number.isFinite(mult) && mult > 0 ? mult : 1.0,
          radius: Number.isFinite(outerR) && outerR > 0 ? outerR : 8.0
        });
      }
    }

    return {
      levelName,
      levelInfo,
      rawBrushScene: brushScene,
      rawObjectsScene: objectsScene,
      cameraPreset,
      charSelectAnchors,
      particleEmitters,
      deferredLights,
      environmentLighting,
      skyboxFaces,
      skydome,
      worldProps,
      timeEnv: activeTimeEnv,
      audioCatalog: {
        uiClick: oggs.find((e) => /(?:^|\/)01open\.ogg$/i.test(e)) || oggs[0] || null,
        musicTrack
      }
    };
  }
}
