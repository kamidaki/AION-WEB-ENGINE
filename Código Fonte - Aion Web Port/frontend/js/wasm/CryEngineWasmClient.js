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
    this._wasmCacheBust = isBrowser ? '?v=etapa8' : '';
    this._customWasmUrl = Boolean(options.wasmUrl);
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
    let modUrl = new URL(this.wasmUrl, import.meta.url).href;
    if (!this._customWasmUrl && typeof process !== 'undefined' && process.versions?.node) {
      const [{ existsSync }, { fileURLToPath }] = await Promise.all([
        import('node:fs'),
        import('node:url')
      ]);
      if (!existsSync(fileURLToPath(modUrl))) {
        const finalCandidate = new URL('../../../../Compilação Final/frontend/wasm/aion_cryengine.js', import.meta.url).href;
        if (existsSync(fileURLToPath(finalCandidate))) {
          modUrl = finalCandidate;
        }
      }
    }
    const factoryMod = await import(modUrl);
    const createWasm = factoryMod.default || factoryMod.createAionCryEngineWasm;
    if (typeof createWasm !== 'function') {
      throw new Error('Failed to load createAionCryEngineWasm module factory.');
    }
    const moduleOpts = {
      locateFile: (file) =>
        new URL(`${file}${file.endsWith('.wasm') ? this._wasmCacheBust : ''}`, modUrl).href
    };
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
  }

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
  }

  async loadDdsFromPakAsync(virtualPath, options = {}) {
    if (!virtualPath) return null;
    const ready = await this.ensureEntryAvailable(virtualPath);
    if (!ready) return null;
    const tex = this.loadDdsFromPak(virtualPath, options);
    this.evictCachedEntry(virtualPath);
    return tex;
  }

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
  }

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

    const ddsOpts = { wantRgbaFallback: this.preferBcNative ? false : true };
    const [diffuse, normal, specular, emissive, tintMask] = await Promise.all([
      diffPath ? this.loadDdsFromPakAsync(diffPath, ddsOpts) : Promise.resolve(null),
      normPath ? this.loadDdsFromPakAsync(normPath, ddsOpts) : Promise.resolve(null),
      specPath ? this.loadDdsFromPakAsync(specPath, ddsOpts) : Promise.resolve(null),
      illumPath ? this.loadDdsFromPakAsync(illumPath, ddsOpts) : Promise.resolve(null),
      maskPath ? this.loadDdsFromPakAsync(maskPath, ddsOpts) : Promise.resolve(null)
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

  // ---------- Etapa 3: CryAnimation Multi-Entity Pool + .cal + .caf (0x0826..0x0829) + .cga + GPU Skinning + BoneAttachments ----------
  createAnimInstance() {
    if (!this.initialized || typeof this.module?._aion_anim_create_instance !== 'function') return 0;
    return this.module._aion_anim_create_instance() >>> 0;
  }

  destroyAnimInstance(instanceHandle) {
    const h = Number(instanceHandle) || 0;
    if (!this.initialized || h <= 0 || typeof this.module?._aion_anim_destroy_instance !== 'function') return false;
    return Boolean(this.module._aion_anim_destroy_instance(h >>> 0));
  }

  getActiveAnimInstanceCount() {
    if (!this.initialized || typeof this.module?._aion_anim_get_active_instance_count !== 'function') return 0;
    return this.module._aion_anim_get_active_instance_count() >>> 0;
  }

  async loadCalForInstance(instanceHandle = 0, calPath = null) {
    if (!this.initialized || !calPath || typeof this.module?._aion_anim_inst_load_cal_from_pak !== 'function') return 0;
    const h = instanceHandle >>> 0;
    const clean = String(calPath).trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
    if (!clean) return 0;
    if (!(await this.ensureEntryAvailable(clean))) return 0;
    const ok = this._withCStr(clean, (p) => this.module._aion_anim_inst_load_cal_from_pak(h, p));
    return ok ? (this.module._aion_anim_inst_get_cal_count(h) >>> 0) : 0;
  }

  resolveCalClip(instanceHandle = 0, logicalName = '') {
    if (!this.initialized || !logicalName || typeof this.module?._aion_anim_inst_get_cal_clip !== 'function') return null;
    const h = instanceHandle >>> 0;
    const out = this._withCStr(String(logicalName), (p) => this.module.UTF8ToString(this.module._aion_anim_inst_get_cal_clip(h, p)));
    return out || null;
  }

  async _extractAnimSlotBundlesAndGeometry(m, handle, loadedSpecSlots) {
    const h = handle >>> 0;
    const loadedSlots = [];
    for (const s of loadedSpecSlots) {
      const vertexCount = m._aion_anim_inst_slot_get_vertex_count(h, s.slot);
      const indexCount = m._aion_anim_inst_slot_get_index_count(h, s.slot);
      const vtxPtr = m._aion_anim_inst_slot_get_vertices_ptr(h, s.slot);
      const idxPtr = m._aion_anim_inst_slot_get_indices_ptr(h, s.slot);
      const s64Bytes = typeof m._aion_anim_inst_slot_get_skinned64_bytes === 'function'
        ? m._aion_anim_inst_slot_get_skinned64_bytes(h, s.slot)
        : 0;
      const s64Ptr = s64Bytes > 0 && typeof m._aion_anim_inst_slot_get_skinned64_ptr === 'function'
        ? m._aion_anim_inst_slot_get_skinned64_ptr(h, s.slot)
        : 0;
      if (!idxPtr || vertexCount === 0 || indexCount === 0 || (!vtxPtr && !s64Ptr)) continue;

      const diffuseTex = m.UTF8ToString(m._aion_anim_inst_slot_get_texture(h, s.slot, 0));
      const normalTex = m.UTF8ToString(m._aion_anim_inst_slot_get_texture(h, s.slot, 1));
      const specularTex = m.UTF8ToString(m._aion_anim_inst_slot_get_texture(h, s.slot, 2));
      const emissiveTex = m.UTF8ToString(m._aion_anim_inst_slot_get_texture(h, s.slot, 3));
      const shaderName = m.UTF8ToString(m._aion_anim_inst_slot_get_texture(h, s.slot, 4));
      const texLookups = [];
      const pushTexLookup = (tRef) => {
        const clean = String(tRef || '').trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
        if (!clean) return;
        texLookups.push(clean);
        if (clean.includes('/mesh/')) texLookups.push(clean.replace('/mesh/', '/texture/'));
      };
      for (const tRef of [diffuseTex, normalTex, specularTex, emissiveTex, s.diffuseOverride]) {
        pushTexLookup(tRef);
      }

      const submeshCount = typeof m._aion_anim_inst_slot_get_submesh_count === 'function'
        ? (m._aion_anim_inst_slot_get_submesh_count(h, s.slot) >>> 0)
        : 0;
      const rawSubmeshes = [];
      for (let si = 0; si < submeshCount; si++) {
        const sd = m.UTF8ToString(m._aion_anim_inst_slot_get_submesh_texture(h, s.slot, si, 0));
        const sn = m.UTF8ToString(m._aion_anim_inst_slot_get_submesh_texture(h, s.slot, si, 1));
        const ss = m.UTF8ToString(m._aion_anim_inst_slot_get_submesh_texture(h, s.slot, si, 2));
        const se = m.UTF8ToString(m._aion_anim_inst_slot_get_submesh_texture(h, s.slot, si, 3));
        const ssh = m.UTF8ToString(m._aion_anim_inst_slot_get_submesh_texture(h, s.slot, si, 4));
        pushTexLookup(sd); pushTexLookup(sn); pushTexLookup(ss); pushTexLookup(se);
        rawSubmeshes.push({
          firstIndex: m._aion_anim_inst_slot_get_submesh_first_index(h, s.slot, si) >>> 0,
          indexCount: m._aion_anim_inst_slot_get_submesh_index_count(h, s.slot, si) >>> 0,
          material: {
            shaderName: ssh,
            diffuseTex: sd,
            normalTex: sn,
            specularTex: ss,
            emissiveTex: se,
            specLevel: m._aion_anim_inst_slot_get_submesh_mtl_param(h, s.slot, si, 0),
            specShininess: m._aion_anim_inst_slot_get_submesh_mtl_param(h, s.slot, si, 1),
            selfIllum: m._aion_anim_inst_slot_get_submesh_mtl_param(h, s.slot, si, 2),
            twoSided: m._aion_anim_inst_slot_get_submesh_mtl_param(h, s.slot, si, 3) > 0.5,
            additive: m._aion_anim_inst_slot_get_submesh_mtl_param(h, s.slot, si, 4) > 0.5,
            opacity: m._aion_anim_inst_slot_get_submesh_mtl_param(h, s.slot, si, 5) || 1.0,
            alphaTest: m._aion_anim_inst_slot_get_submesh_mtl_param(h, s.slot, si, 6) || 0.0
          }
        });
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
            specLevel: m._aion_anim_inst_slot_get_mtl_param(h, s.slot, 0),
            specShininess: m._aion_anim_inst_slot_get_mtl_param(h, s.slot, 1),
            selfIllum: m._aion_anim_inst_slot_get_mtl_param(h, s.slot, 2)
          }
        },
        s.diffuseOverride || null,
        resolvedSlotDds,
        true
      );
      materialBundle.twoSided = m._aion_anim_inst_slot_get_mtl_param(h, s.slot, 3) > 0.5;

      const submeshes = [];
      for (const rs of rawSubmeshes) {
        if (rs.indexCount === 0) continue;
        const smBundle = await this.loadMaterialBundleForMesh(
          { name: s.path, material: rs.material },
          s.diffuseOverride || null,
          resolvedSlotDds,
          true
        );
        smBundle.twoSided = rs.material.twoSided;
        smBundle.additive = rs.material.additive;
        smBundle.opacity = rs.material.opacity;
        smBundle.alphaTest = rs.material.alphaTest;
        submeshes.push({
          firstIndex: rs.firstIndex,
          indexCount: rs.indexCount,
          materialBundle: smBundle
        });
      }

      const skinned64 = (s64Ptr && s64Bytes === vertexCount * 64)
        ? new Uint8Array(m.HEAPU8.buffer, s64Ptr, s64Bytes).slice()
        : null;
      const vertices = vtxPtr
        ? new Float32Array(m.HEAPF32.buffer, vtxPtr, vertexCount * 8).slice()
        : new Float32Array(0);
      const morphCount = typeof m._aion_anim_inst_get_morph_count === 'function'
        ? (m._aion_anim_inst_get_morph_count(h, s.slot) >>> 0)
        : 0;

      loadedSlots.push({
        slot: s.slot,
        instanceHandle: h,
        label: s.label || s.path,
        name: s.path,
        vertexCount,
        indexCount,
        vertexStride: skinned64 ? 64 : 32,
        skinned64,
        vertices,
        indices: new Uint32Array(m.HEAPU32.buffer, idxPtr, indexCount).slice(),
        bounds: [0, 1, 2, 3, 4, 5].map((i) => m._aion_anim_inst_slot_get_bound(h, s.slot, i)),
        morphCount,
        materialBundle,
        submeshes: submeshes.length > 0 ? submeshes : null
      });
    }
    return loadedSlots;
  }

  async initAnimationSystem({
    skeletonPath = 'lf.cgf',
    cafPath = 'lf_nidle_001_loop.caf',
    calPath = null,
    slots = [],
    ddsEntries = null,
    instanceHandle = 0,
    useNewInstance = false,
    layer = 0,
    blendSec = 0.0,
    loop = true,
    cpuSkin = false
  } = {}) {
    await this.init();
    const m = this.module;
    const h = useNewInstance ? this.createAnimInstance() : (instanceHandle >>> 0);
    m._aion_anim_inst_reset(h);

    if (!(await this.ensureEntryAvailable(skeletonPath))) {
      if (useNewInstance && h > 0) this.destroyAnimInstance(h);
      return null;
    }
    const skelOk = this._withCStr(skeletonPath, (p) => m._aion_anim_inst_load_skeleton_from_pak(h, p));
    if (!skelOk) {
      if (useNewInstance && h > 0) this.destroyAnimInstance(h);
      return null;
    }

    const derivedCal = calPath || String(skeletonPath).replace(/\.cgf$/i, '.cal');
    const calCount = derivedCal ? await this.loadCalForInstance(h, derivedCal) : 0;

    let activeCafPath = cafPath;
    if ((!activeCafPath || !(await this.ensureEntryAvailable(activeCafPath))) && calCount > 0) {
      const fromCal = this.resolveCalClip(h, 'nidle') || this.resolveCalClip(h, 'idle');
      if (fromCal) activeCafPath = fromCal;
    }

    let cafOk = false;
    if (activeCafPath && await this.ensureEntryAvailable(activeCafPath)) {
      cafOk = Boolean(this._withCStr(activeCafPath, (p) =>
        m._aion_anim_inst_load_caf_from_pak(h, p, layer | 0, Number(blendSec) || 0.0, loop ? 1 : 0)
      ));
    }

    const okSpecSlots = [];
    for (const s of slots) {
      if (!s?.path) continue;
      if (!(await this.ensureEntryAvailable(s.path))) continue;
      const ok = this._withCStr(s.path, (p) =>
        m._aion_anim_inst_load_skinned_slot_from_pak(h, s.slot, p, s.scale ?? 0.01, s.rootOffsetY ?? 0.0)
      );
      if (ok) okSpecSlots.push(s);
    }
    if (okSpecSlots.length === 0) {
      if (useNewInstance && h > 0) this.destroyAnimInstance(h);
      return null;
    }

    m._aion_anim_inst_update(h, 0.0, cpuSkin ? 1 : 0);
    const loadedSlots = await this._extractAnimSlotBundlesAndGeometry(m, h, okSpecSlots);
    if (loadedSlots.length === 0) {
      if (useNewInstance && h > 0) this.destroyAnimInstance(h);
      return null;
    }

    const boneCount = m._aion_anim_inst_get_bone_count(h);
    const boneNames = [];
    for (let i = 0; i < boneCount; i++) {
      boneNames.push(m.UTF8ToString(m._aion_anim_inst_get_bone_name(h, i)));
    }

    return {
      instanceHandle: h,
      calCount,
      boneCount,
      controllerCount: m._aion_anim_inst_get_controller_count(h, layer | 0),
      duration: m._aion_anim_inst_get_duration(h, layer | 0),
      activeCaf: cafOk ? activeCafPath : '',
      boneNames,
      bonePalette: this.getInstanceBonePalette(h, true),
      slots: loadedSlots
    };
  }

  async loadCgaFromPakAsync(virtualPath, scale = 0.01, { instanceHandle = null } = {}) {
    await this.init();
    if (!virtualPath) return null;
    const clean = String(virtualPath).trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
    if (!(await this.ensureEntryAvailable(clean))) return null;
    const m = this.module;
    const ownHandle = instanceHandle === null || instanceHandle === undefined;
    const h = ownHandle ? this.createAnimInstance() : (instanceHandle >>> 0);
    const ok = Boolean(this._withCStr(clean, (p) => m._aion_anim_inst_load_cga_from_pak(h, p, scale)));
    if (!ok) {
      if (ownHandle && h > 0) this.destroyAnimInstance(h);
      return null;
    }
    m._aion_anim_inst_update(h, 0.0, 0);
    const extracted = await this._extractAnimSlotBundlesAndGeometry(m, h, [{ slot: 0, path: clean, label: clean }]);
    const slot0 = extracted[0] || null;
    if (!slot0) {
      if (ownHandle && h > 0) this.destroyAnimInstance(h);
      return null;
    }
    return {
      ok: true,
      isCga: true,
      path: clean,
      instanceHandle: h,
      nodeCount: m._aion_anim_inst_get_bone_count(h) >>> 0,
      controllerCount: m._aion_anim_inst_get_controller_count(h, 0) >>> 0,
      duration: m._aion_anim_inst_get_duration(h, 0),
      bonePalette: this.getInstanceBonePalette(h, true),
      ...slot0
    };
  }

  async loadCafAnimation(virtualPath, { instanceHandle = 0, layer = 0, blendSec = 0.18, loop = true } = {}) {
    if (!this.initialized || !virtualPath) return { ok: false };
    const h = instanceHandle >>> 0;
    let resolved = virtualPath;
    if (typeof resolved === 'string' && !resolved.toLowerCase().endsWith('.caf')) {
      const fromCal = this.resolveCalClip(h, resolved);
      if (fromCal) resolved = fromCal;
    }
    if (!(await this.ensureEntryAvailable(resolved))) return { ok: false };
    const m = this.module;
    const ok = Boolean(this._withCStr(resolved, (p) =>
      m._aion_anim_inst_load_caf_from_pak(h, p, layer | 0, Number(blendSec) || 0.0, loop ? 1 : 0)
    ));
    if (ok) m._aion_anim_inst_update(h, 0.0, 0);
    return {
      ok,
      instanceHandle: h,
      layer: layer | 0,
      cafPath: resolved,
      controllerCount: m._aion_anim_inst_get_controller_count(h, layer | 0),
      duration: m._aion_anim_inst_get_duration(h, layer | 0)
    };
  }

  stopAnimationLayer(layer = 1, fadeOutSec = 0.15, instanceHandle = 0) {
    if (!this.initialized || typeof this.module?._aion_anim_inst_stop_layer !== 'function') return false;
    return Boolean(this.module._aion_anim_inst_stop_layer(instanceHandle >>> 0, layer | 0, Number(fadeOutSec) || 0.0));
  }

  async resolveAnimationClipAsync(cafCandidates, { fetch = false, instanceHandle = 0 } = {}) {
    await this.init();
    const h = instanceHandle >>> 0;
    const rawList = Array.isArray(cafCandidates) ? cafCandidates : [cafCandidates];
    const expanded = [];
    for (const entry of rawList) {
      const clean = String(entry || '').trim().replace(/\\/g, '/').toLowerCase();
      if (!clean) continue;
      if (!clean.endsWith('.caf') && h >= 0) {
        const calPath = this.resolveCalClip(h, clean);
        if (calPath) expanded.push(calPath.toLowerCase());
      }
      expanded.push(clean);
    }
    const list = [...new Set(expanded)].filter((s) => s.endsWith('.caf'));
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

  async switchAnimationClipAsync(cafCandidates, options = {}) {
    const instanceHandle = options?.instanceHandle ?? 0;
    const chosen = await this.resolveAnimationClipAsync(cafCandidates, { instanceHandle });
    if (!chosen) return { ok: false };
    return this.loadCafAnimation(chosen, options);
  }

  async resolveCharacterAttachmentsAsync({
    code = 'lf',
    visibleItems = [],
    race = 0,
    gender = 1,
    classId = 1,
    scale = 0.01,
    animState = AnimState.IDLE
  } = {}) {
    await this.init();
    await this.ensureClientCatalogsAsync?.();
    const visList = Array.isArray(visibleItems) ? visibleItems.filter((x) => Number(x?.itemId) > 0) : [];
    const attachments = [];
    const racePrefix = Number(race) === 1 ? 'd' : 'l';
    const genderChar = Number(gender) === 0 ? 'm' : 'f';
    const effectiveCode = code || `${racePrefix}${genderChar}`;

    for (const vis of visList) {
      const itemDef = this.lookupItemById?.(vis.itemId);
      if (!itemDef) continue;
      const eqSlot = String(itemDef.equipmentSlots || '').toLowerCase();
      const wType = String(itemDef.weaponType || '').toLowerCase();
      const visSlot = Number(vis.slot) || 0;
      const rawMesh = (itemDef.meshChange && itemDef.meshChange !== '0') ? itemDef.meshChange : itemDef.mesh;
      const cleanM = String(rawMesh || '').trim().replace(/\\/g, '/').replace(/^\/+/, '').replace(/\.cgf$/i, '').toLowerCase();
      if (!cleanM) continue;

      if (eqSlot.includes('wing') || visSlot === 32768) {
        const wingCands = [
          cleanM.includes('/') ? `${cleanM}.cgf` : `objects/pc/wing/${effectiveCode}${cleanM}.cgf`,
          `objects/pc/wing/${racePrefix}f${cleanM}.cgf`,
          `objects/pc/wing/df${cleanM}.cgf`,
          `objects/pc/wing/${cleanM}.cgf`
        ];
        await this.locateAndMountMissingPaks?.(wingCands);
        const wingEntries = new Set((this.listEntries('.cgf') || []).map((e) => e.toLowerCase()));
        const matchedWing = wingCands.find((c) => wingEntries.has(c.toLowerCase()));
        if (matchedWing) {
          const wingMesh = await this.loadCgfFromPakAsync(matchedWing, scale);
          if (wingMesh && wingMesh.vertexCount > 0) {
            const mtl = wingMesh.material || {};
            await this.locateAndMountMissingPaks?.([mtl.diffuseTex, mtl.normalTex, mtl.specularTex, mtl.emissiveTex].filter(Boolean));
            const materialBundle = await this.loadMaterialBundleForMesh(wingMesh, null, this.listEntries('.dds'), true);
            materialBundle.twoSided = true;
            attachments.push({
              kind: 'wing',
              boneName: 'Wing_bone',
              activeBone: 'Wing_bone',
              sheathedBone: 'Wing_bone',
              itemId: vis.itemId,
              meshPath: matchedWing,
              mesh: wingMesh,
              materialBundle,
              dyeColor: vis.color || 0
            });
          }
        }
        continue;
      }

      const isWeaponOrShield = Boolean(wType) || /main|sub|shield/.test(eqSlot) || visSlot === 1 || visSlot === 2;
      if (!isWeaponOrShield) continue;

      const isShield = wType.includes('shield') || cleanM.startsWith('sh_');
      const isOffhand = visSlot === 2 || eqSlot === 'sub' || (eqSlot === 'main_or_sub' && attachments.some((a) => a.activeBone === 'Rhand_bone'));
      const activeBone = isShield ? 'Shield_bone' : (isOffhand ? 'Lhand_bone' : 'Rhand_bone');
      const sheathedBone = (isShield || isOffhand) ? 'Lback_bone' : 'Rback_bone';

      const wpnCands = cleanM.includes('/')
        ? [`${cleanM}.cgf`]
        : [`objects/items/${cleanM}.cgf`, `${cleanM}.cgf`];
      await this.locateAndMountMissingPaks?.(wpnCands);
      const wpnEntries = new Set((this.listEntries('.cgf') || []).map((e) => e.toLowerCase()));
      const matchedWpn = wpnCands.find((c) => wpnEntries.has(c.toLowerCase()));
      if (matchedWpn) {
        const wpnMesh = await this.loadCgfFromPakAsync(matchedWpn, scale);
        if (wpnMesh && wpnMesh.vertexCount > 0) {
          const mtl = wpnMesh.material || {};
          await this.locateAndMountMissingPaks?.([mtl.diffuseTex, mtl.normalTex, mtl.specularTex, mtl.emissiveTex].filter(Boolean));
          const materialBundle = await this.loadMaterialBundleForMesh(wpnMesh, null, this.listEntries('.dds'), true);
          attachments.push({
            kind: isShield ? 'shield' : 'weapon',
            weaponType: wType,
            boneName: (animState === AnimState.ATTACK || animState === AnimState.RUN) ? activeBone : activeBone,
            activeBone,
            sheathedBone,
            itemId: vis.itemId,
            meshPath: matchedWpn,
            mesh: wpnMesh,
            materialBundle,
            dyeColor: vis.color || 0
          });
        }
      }
    }
    return attachments;
  }

  async loadSkinnedCharacterAsync({
    race = 0,
    gender = 1,
    classId = 1,
    visibleItems = [],
    animState = AnimState.IDLE,
    scale = 0.01,
    appearance = null,
    instanceHandle = 0,
    useNewInstance = false,
    useGpuSkinning = true
  } = {}) {
    await this.init();
    await this.ensureClientCatalogsAsync?.();
    const code = resolvePcCode(race, gender);
    const meshDir = `objects/pc/${code}/mesh`;
    const skeletonPath = `${meshDir}/${code}.cgf`;
    const calPath = `${meshDir}/${code}.cal`;

    const heightNum = Number(appearance?.height);
    const heightMul = (Number.isFinite(heightNum) && heightNum >= 0.7 && heightNum <= 1.3) ? heightNum : 1.0;
    const effScale = scale * heightMul;
    const SLOT = { body: 0, head: 1, leg: 2, hand: 3, foot: 4, shoulder: 5, hair: 6, waist: 7 };
    const skinTint = CryEngineWasmClient.aionColorToRgb(appearance?.skinRGB);
    const hairTint = CryEngineWasmClient.aionColorToRgb(appearance?.hairRGB);
    const eyeTint = CryEngineWasmClient.aionColorToRgb(appearance?.eyeRGB);
    const lipTint = CryEngineWasmClient.aionColorToRgb(appearance?.lipRGB);
    const pad3 = (n) => String(Math.max(1, Number(n) || 1)).padStart(3, '0');

    const slotSpecs = [];
    const visList = Array.isArray(visibleItems) ? visibleItems.filter((x) => Number(x?.itemId) > 0) : [];
    const addResolvedPart = (pathCandidate, slotIdx, dyeColor = 0) => {
      if (!pathCandidate) return;
      slotSpecs.push({
        slot: slotIdx,
        path: pathCandidate,
        scale: effScale,
        rootOffsetY: 0.0,
        diffuseOverride: null,
        tint: { skin: skinTint, hair: hairTint, eye: eyeTint, lip: lipTint, dye: CryEngineWasmClient.aionColorToRgb(dyeColor) }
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
      calPath,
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
      calPath,
      slots: dedupSlots,
      instanceHandle,
      useNewInstance,
      cpuSkin: !useGpuSkinning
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

    const attachments = await this.resolveCharacterAttachmentsAsync({
      code,
      visibleItems: visList,
      race,
      gender,
      classId,
      scale,
      animState
    });

    return {
      ok: true,
      code,
      race: Number(race) || 0,
      gender: Number(gender ?? 1),
      classId: Number(classId) || 1,
      animState,
      attachments,
      ...animRes
    };
  }

  updateAnimation(timeSec, options = {}) {
    if (!this.initialized) return false;
    const h = (options?.instanceHandle ?? 0) >>> 0;
    const advance = Boolean(options?.advance);
    const cpuSkin = options?.cpuSkin !== undefined ? Boolean(options.cpuSkin) : (h === 0 && options?.instanceHandle === undefined);
    const m = this.module;
    if (advance && typeof m._aion_anim_inst_advance === 'function') {
      return Boolean(m._aion_anim_inst_advance(h, timeSec, cpuSkin ? 1 : 0));
    }
    if (typeof m._aion_anim_inst_update === 'function') {
      return Boolean(m._aion_anim_inst_update(h, timeSec, cpuSkin ? 1 : 0));
    }
    return Boolean(m._aion_anim_update(timeSec));
  }

  getInstanceBonePalette(instanceHandle = 0, copy = true) {
    if (!this.initialized) return null;
    const m = this.module;
    if (typeof m._aion_anim_inst_get_bone_palette_ptr !== 'function') return null;
    const h = instanceHandle >>> 0;
    const ptr = m._aion_anim_inst_get_bone_palette_ptr(h);
    const nFloats = m._aion_anim_inst_get_bone_palette_floats(h) >>> 0;
    if (!ptr || nFloats === 0) return null;
    const view = new Float32Array(m.HEAPF32.buffer, ptr, nFloats);
    return copy ? view.slice() : view;
  }

  getInstanceBoneMatrix(instanceHandle = 0, boneName = '', outMat16 = null) {
    if (!this.initialized || !boneName) return null;
    const m = this.module;
    if (typeof m._aion_anim_inst_get_bone_matrix !== 'function') return null;
    if (!this._boneMatTmpPtr) this._boneMatTmpPtr = m._malloc(64);
    const ok = this._withCStr(String(boneName), (bp) =>
      m._aion_anim_inst_get_bone_matrix(instanceHandle >>> 0, bp, this._boneMatTmpPtr)
    );
    if (!ok) return null;
    const view = new Float32Array(m.HEAPF32.buffer, this._boneMatTmpPtr, 16);
    if (outMat16 && outMat16.length >= 16) {
      outMat16.set(view);
      return outMat16;
    }
    return view.slice();
  }

  setMorphWeight(morphName, weight, instanceHandle = 0) {
    if (!this.initialized || !morphName || typeof this.module?._aion_anim_inst_set_morph_weight !== 'function') return false;
    return Boolean(this._withCStr(String(morphName), (mp) =>
      this.module._aion_anim_inst_set_morph_weight(instanceHandle >>> 0, mp, Number(weight) || 0.0)
    ));
  }

  getSlotVerticesView(slot, instanceHandle = 0) {
    if (!this.initialized) return null;
    const m = this.module;
    const h = instanceHandle >>> 0;
    const vtxCount = typeof m._aion_anim_inst_slot_get_vertex_count === 'function'
      ? m._aion_anim_inst_slot_get_vertex_count(h, slot)
      : m._aion_anim_slot_get_vertex_count(slot);
    const ptr = typeof m._aion_anim_inst_slot_get_vertices_ptr === 'function'
      ? m._aion_anim_inst_slot_get_vertices_ptr(h, slot)
      : m._aion_anim_slot_get_vertices_ptr(slot);
    if (!ptr || vtxCount <= 0) return null;
    return new Float32Array(m.HEAPF32.buffer, ptr, vtxCount * 8);
  }

  getSlotSkinned64Data(slot, instanceHandle = 0) {
    if (!this.initialized) return null;
    const m = this.module;
    const h = instanceHandle >>> 0;
    if (typeof m._aion_anim_inst_slot_get_skinned64_ptr !== 'function') return null;
    const bytes = m._aion_anim_inst_slot_get_skinned64_bytes(h, slot) >>> 0;
    const ptr = m._aion_anim_inst_slot_get_skinned64_ptr(h, slot);
    if (!ptr || bytes === 0) return null;
    return new Uint8Array(m.HEAPU8.buffer, ptr, bytes).slice();
  }

  getSlotBounds(slot, instanceHandle = 0) {
    if (!this.initialized) return [0, 0, 0, 0, 0, 0];
    const m = this.module;
    const h = instanceHandle >>> 0;
    if (typeof m._aion_anim_inst_slot_get_bound === 'function') {
      return [0, 1, 2, 3, 4, 5].map((i) => m._aion_anim_inst_slot_get_bound(h, slot, i));
    }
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

  getPhysicsEntityCount() {
    if (!this.initialized || typeof this.module._aion_phys_get_entity_count !== 'function') return 0;
    return this.module._aion_phys_get_entity_count() >>> 0;
  }

  registerPhysicsEntityObb(label, center, halfExtents, rot3x3ColMajor = null, preferredId = -1) {
    if (!this.initialized || typeof this.module._aion_phys_register_obb !== 'function') return -1;
    if (!center || !halfExtents) return -1;
    const m = this.module;
    let rotPtr = 0;
    if (rot3x3ColMajor && rot3x3ColMajor.length >= 9) {
      rotPtr = m._malloc(9 * 4);
      m.HEAPF32.set(rot3x3ColMajor instanceof Float32Array ? rot3x3ColMajor : new Float32Array(rot3x3ColMajor.slice(0, 9)), rotPtr >>> 2);
    }
    try {
      return this._withCStr(label || 'ObbEntity', (lp) =>
        m._aion_phys_register_obb(
          lp,
          Number(center[0]) || 0, Number(center[1]) || 0, Number(center[2]) || 0,
          Number(halfExtents[0]) || 0.5, Number(halfExtents[1]) || 0.5, Number(halfExtents[2]) || 0.5,
          rotPtr,
          preferredId
        )
      );
    } finally {
      if (rotPtr) m._free(rotPtr);
    }
  }

  registerPhysicsTriMesh(label, verticesStride3, indices, modelMatrix16 = null, preferredId = -1) {
    if (!this.initialized || typeof this.module._aion_phys_register_trimesh !== 'function') return -1;
    if (!verticesStride3 || !indices || verticesStride3.length < 9 || indices.length < 3) return -1;
    const m = this.module;
    const vCount = Math.floor(verticesStride3.length / 3);
    const iCount = indices.length;
    const vPtr = m._malloc(vCount * 3 * 4);
    const iPtr = m._malloc(iCount * 4);
    let mPtr = 0;
    try {
      const vArr = verticesStride3 instanceof Float32Array ? verticesStride3 : new Float32Array(verticesStride3);
      const iArr = indices instanceof Uint32Array ? indices : new Uint32Array(indices);
      m.HEAPF32.set(vArr.subarray(0, vCount * 3), vPtr >>> 2);
      m.HEAPU32.set(iArr, iPtr >>> 2);
      if (modelMatrix16 && modelMatrix16.length >= 16) {
        mPtr = m._malloc(16 * 4);
        const mArr = modelMatrix16 instanceof Float32Array ? modelMatrix16 : new Float32Array(modelMatrix16.slice(0, 16));
        m.HEAPF32.set(mArr, mPtr >>> 2);
      }
      return this._withCStr(label || 'TriMesh', (lp) =>
        m._aion_phys_register_trimesh(lp, vPtr, vCount, iPtr, iCount, mPtr, preferredId)
      );
    } finally {
      if (vPtr) m._free(vPtr);
      if (iPtr) m._free(iPtr);
      if (mPtr) m._free(mPtr);
    }
  }

  unregisterPhysicsEntity(entityId) {
    if (!this.initialized || entityId < 0 || typeof this.module._aion_phys_unregister_entity !== 'function') return false;
    return Boolean(this.module._aion_phys_unregister_entity(entityId));
  }

  createLivingPlayer(pos = [0, 0, 0], radius = 0.4, height = 1.8) {
    if (!this.initialized || typeof this.module._aion_phys_create_living !== 'function') return -1;
    return this.module._aion_phys_create_living(
      Number(pos[0]) || 0,
      Number(pos[1]) || 0,
      Number(pos[2]) || 0,
      Number(radius) || 0.4,
      Number(height) || 1.8
    );
  }

  hasLivingPlayer() {
    if (!this.initialized || typeof this.module._aion_phys_get_living_entity_id !== 'function') return false;
    return this.module._aion_phys_get_living_entity_id() >= 0;
  }

  setLivingPlayerPos(pos = [0, 0, 0], resetVelocity = true) {
    if (!this.initialized || typeof this.module._aion_phys_set_living_pos !== 'function') return false;
    return Boolean(this.module._aion_phys_set_living_pos(
      Number(pos[0]) || 0,
      Number(pos[1]) || 0,
      Number(pos[2]) || 0,
      resetVelocity ? 1 : 0
    ));
  }

  stepLivingPlayer(dt, wishVelOrX = [0, 0, 0], jumpOrY = 0, flyOrZ = 0, jumpOpt = 0, flyOpt = 0) {
    if (!this.initialized || typeof this.module._aion_phys_step_living !== 'function') return null;
    let wx = 0, wy = 0, wz = 0, jumpFlag = 0, flyMode = 0;
    if (Array.isArray(wishVelOrX) || ArrayBuffer.isView(wishVelOrX)) {
      wx = Number(wishVelOrX[0]) || 0;
      wy = Number(wishVelOrX[1]) || 0;
      wz = Number(wishVelOrX[2]) || 0;
      jumpFlag = jumpOrY | 0;
      flyMode = flyOrZ | 0;
    } else {
      wx = Number(wishVelOrX) || 0;
      wy = Number(jumpOrY) || 0;
      wz = Number(flyOrZ) || 0;
      jumpFlag = jumpOpt | 0;
      flyMode = flyOpt | 0;
    }
    const m = this.module;
    const ok = m._aion_phys_step_living(
      Number(dt) || 0,
      wx,
      wy,
      wz,
      jumpFlag,
      flyMode
    );
    if (!ok) return null;
    const flags = m._aion_phys_get_living_flags();
    return {
      active: Boolean(flags & 1),
      bFlying: Boolean(flags & 2),
      bOnStairs: Boolean(flags & 4),
      entityId: m._aion_phys_get_living_entity_id(),
      pos: [m._aion_phys_get_living_vec(0), m._aion_phys_get_living_vec(1), m._aion_phys_get_living_vec(2)],
      vel: [m._aion_phys_get_living_vec(3), m._aion_phys_get_living_vec(4), m._aion_phys_get_living_vec(5)],
      groundNormal: [m._aion_phys_get_living_vec(6), m._aion_phys_get_living_vec(7), m._aion_phys_get_living_vec(8)],
      groundHeight: m._aion_phys_get_living_vec(9),
      camOffset: [m._aion_phys_get_living_vec(10), m._aion_phys_get_living_vec(11), m._aion_phys_get_living_vec(12)]
    };
  }

  computeCameraSpringArm(pivot = [0, 0, 0], camDir = [0, 0, 1], desiredDist = 8.5, opts = {}) {
    if (!this.initialized || typeof this.module._aion_phys_camera_spring_arm !== 'function') return null;
    const m = this.module;
    const ok = m._aion_phys_camera_spring_arm(
      Number(pivot[0]) || 0,
      Number(pivot[1]) || 0,
      Number(pivot[2]) || 0,
      Number(camDir[0]) || 0,
      Number(camDir[1]) || 0,
      Number(camDir[2]) || 1,
      Number(desiredDist) || 8.5,
      Number(opts.minDist ?? 0.6),
      Number(opts.radiusPad ?? 0.25),
      Number(opts.smoothAlpha ?? 0.2),
      opts.resetHistory ? 1 : 0
    );
    if (!ok) return null;
    const flags = m._aion_phys_get_cam_spring_flags();
    return {
      occluded: Boolean(flags & 1),
      cameraPos: [m._aion_phys_get_cam_spring_vec(0), m._aion_phys_get_cam_spring_vec(1), m._aion_phys_get_cam_spring_vec(2)],
      hitPos: [m._aion_phys_get_cam_spring_vec(3), m._aion_phys_get_cam_spring_vec(4), m._aion_phys_get_cam_spring_vec(5)],
      hitNormal: [m._aion_phys_get_cam_spring_vec(6), m._aion_phys_get_cam_spring_vec(7), m._aion_phys_get_cam_spring_vec(8)],
      resolvedDistance: m._aion_phys_get_cam_spring_vec(9),
      hitDistance: m._aion_phys_get_cam_spring_vec(10)
    };
  }

  /**
   * Maps UI_Create.xml slider widget names and AbstractPlayerInfoPacket named fields
   * to the exact byte offset [0..48] inside the 49-byte slider/feature segment of PlayerAppearance (76B).
   */
  static APPEARANCE_SLIDER_BYTE_MAP = Object.freeze({
    tattoo: 0, feature2: 0,
    faceContour: 1, bump: 1,
    expression: 2, feature1: 2,
    faceExpression: 3,
    jawLine: 4, create_slide_head_01: 4,
    forehead: 5, create_slide_head_02: 5,
    eyeHeight: 6, create_slide_head_03: 6,
    eyeSpace: 7, create_slide_head_04: 7,
    eyeWidth: 8, create_slide_head_05: 8,
    eyeSize: 9, create_slide_head_06: 9,
    eyeShape: 10, create_slide_head_07: 10,
    eyeAngle: 11, create_slide_head_08: 11,
    browHeight: 12, create_slide_head_09: 12,
    browAngle: 13, create_slide_head_10: 13,
    browShape: 14, create_slide_head_11: 14,
    nose: 15, create_slide_head_12: 15,
    noseBridge: 16, create_slide_head_13: 16,
    noseWidth: 17, create_slide_head_14: 17,
    noseTip: 18, create_slide_head_15: 18,
    cheek: 19, create_slide_head_16: 19,
    lipHeight: 20, create_slide_head_17: 20,
    mouthSize: 21, create_slide_head_18: 21,
    lipSize: 22, create_slide_head_19: 22,
    smile: 23, create_slide_head_20: 23,
    lipShape: 24, create_slide_head_21: 24,
    jawHeigh: 25, create_slide_head_22: 25,
    chinJut: 26, create_slide_head_23: 26,
    earShape: 27, create_slide_head_24: 27,
    headSize: 28, create_slide_body_01: 28,
    neck: 29, create_slide_body_02: 29,
    neckLength: 30, create_slide_body_03: 30,
    shoulderSize: 31, create_slide_body_04: 31,
    torso: 32, create_slide_body_05: 32,
    chest: 33, create_slide_body_06: 33,
    waist: 34, create_slide_body_07: 34,
    hips: 35, create_slide_body_08: 35,
    armThickness: 36, create_slide_body_09: 36,
    handSize: 37, create_slide_body_10: 37,
    legThickness: 38, create_slide_body_11: 38,
    footSize: 39, create_slide_body_12: 39,
    facialRate: 40, create_slide_body_13: 40,
    armLength: 42, create_slide_body_15: 42,
    legLength: 43, create_slide_body_16: 43,
    shoulders: 44, create_slide_body_17: 44,
    faceShape: 45, create_slide_head_25: 45
  });

  static rgbToAionColor(value, fallback = 0xFFDFC4B4) {
    if (Array.isArray(value) && value.length >= 3) {
      const r = Math.max(0, Math.min(255, Math.round(Number(value[0]) || 0)));
      const g = Math.max(0, Math.min(255, Math.round(Number(value[1]) || 0)));
      const b = Math.max(0, Math.min(255, Math.round(Number(value[2]) || 0)));
      return ((0xFF << 24) | (r << 16) | (g << 8) | b) >>> 0;
    }
    if (typeof value === 'string') {
      const clean = value.trim();
      if (/^#[0-9a-f]{6}$/i.test(clean)) {
        return ((0xFF << 24) | parseInt(clean.slice(1), 16)) >>> 0;
      }
      const parts = clean.split(',').map((s) => Number(s.trim()));
      if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite)) {
        return CryEngineWasmClient.rgbToAionColor(parts, fallback);
      }
    }
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) return n >>> 0;
    return fallback >>> 0;
  }

  static decodeCustomPresetDetailHex(detailHex = '') {
    const clean = String(detailHex || '').trim();
    const out = new Array(49).fill(0);
    const numBytes = Math.min(43, Math.floor(clean.length / 2));
    for (let i = 0; i < numBytes; i++) {
      const b = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
      if (Number.isFinite(b)) {
        // Preset <detail> encodes 43 appearance slider bytes aligned starting at jawLine/contour area (offset 3..45)
        const dstIdx = i + 3;
        if (dstIdx < 49) out[dstIdx] = b & 0xFF;
      }
    }
    out[41] = 0;
    return out;
  }

  static serializeAppearance76(appearance = {}) {
    const app = (appearance && typeof appearance === 'object') ? appearance : {};
    const out = new Uint8Array(76);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, (Number(app.voice) || 0) >>> 0, true);
    dv.setUint32(4, CryEngineWasmClient.rgbToAionColor(app.skinRGB, 0xFFDFC4B4), true);
    dv.setUint32(8, CryEngineWasmClient.rgbToAionColor(app.hairRGB, 0xFF3A2820), true);
    dv.setUint32(12, CryEngineWasmClient.rgbToAionColor(app.eyeRGB, 0xFF446688), true);
    dv.setUint32(16, CryEngineWasmClient.rgbToAionColor(app.lipRGB, 0xFFB56969), true);
    out[20] = Math.max(0, Math.min(255, Number(app.face ?? 1) || 0)) & 0xFF;
    dv.setUint16(21, Math.max(0, Math.min(65535, Number(app.hair ?? 1) || 0)) >>> 0, true);

    const sliderSrc = Array.isArray(app.sliders) ? app.sliders : [];
    for (let i = 0; i < 49; i++) {
      out[23 + i] = Number(sliderSrc[i] ?? 0) & 0xFF;
    }
    for (const [key, byteIdx] of Object.entries(CryEngineWasmClient.APPEARANCE_SLIDER_BYTE_MAP)) {
      if (app[key] !== undefined && app[key] !== null) {
        const raw = Number(app[key]);
        out[23 + byteIdx] = (Number.isFinite(raw) ? (raw < 0 ? (256 + Math.max(-127, Math.round(raw))) : Math.min(255, Math.round(raw))) : 0) & 0xFF;
      }
    }
    if (app.sliderValues && typeof app.sliderValues === 'object') {
      for (const [key, val] of Object.entries(app.sliderValues)) {
        const byteIdx = CryEngineWasmClient.APPEARANCE_SLIDER_BYTE_MAP[key];
        if (byteIdx !== undefined) {
          const raw = Number(val);
          out[23 + byteIdx] = (Number.isFinite(raw) ? (raw < 0 ? (256 + Math.max(-127, Math.round(raw))) : Math.min(255, Math.round(raw))) : 0) & 0xFF;
        }
      }
    }
    out[23 + 41] = 0;
    out[23 + 46] = 0;
    out[23 + 47] = 0;
    out[23 + 48] = 0;

    const rawH = app.height !== undefined
      ? Number(app.height)
      : (Number(app.heightPercent || 100) * 0.01);
    const heightF = Math.max(0.85, Math.min(1.15, Number.isFinite(rawH) && rawH > 0 ? rawH : 1.0));
    dv.setFloat32(72, heightF, true);
    return out;
  }

  static encodePasskey48(pinStr = '') {
    const out = new Uint8Array(48);
    const clean = String(pinStr || '').slice(0, 23);
    for (let i = 0; i < clean.length; i++) {
      const code = clean.charCodeAt(i) & 0xFFFF;
      out[i * 2] = code & 0xFF;
      out[i * 2 + 1] = (code >>> 8) & 0xFF;
    }
    return out;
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
    const surf = terrain.surfaceIds;
    if (surf && surf.length >= gridDim * gridDim && surf[iz * gridDim + ix] === 0x3F) {
      return Number.NaN;
    }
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

  fontAtlasReset() {
    if (!this.initialized || typeof this.module._aion_font_atlas_reset !== 'function') return;
    this.module._aion_font_atlas_reset();
  }

  fontAtlasGetVersion() {
    if (!this.initialized || typeof this.module._aion_font_atlas_get_version !== 'function') return 0;
    return this.module._aion_font_atlas_get_version() >>> 0;
  }

  fontAtlasGetTextureData() {
    if (!this.initialized || typeof this.module._aion_font_atlas_get_rgba_ptr !== 'function') return null;
    const m = this.module;
    const ptr = m._aion_font_atlas_get_rgba_ptr() >>> 0;
    const width = m._aion_font_atlas_get_width() >>> 0;
    const height = m._aion_font_atlas_get_height() >>> 0;
    const version = m._aion_font_atlas_get_version() >>> 0;
    if (!ptr || !width || !height) return null;
    const byteLen = width * height * 4;
    return {
      width,
      height,
      version,
      glyphCount: typeof m._aion_font_atlas_get_glyph_count === 'function' ? (m._aion_font_atlas_get_glyph_count() >>> 0) : 0,
      rgba: new Uint8Array(m.HEAPU8.buffer, ptr, byteLen).slice()
    };
  }

  fontAtlasLayoutText(text, pixelHeight = 28) {
    if (!this.initialized || !text || typeof this.module._aion_font_atlas_layout_text_json !== 'function') return null;
    return this._withCStr(String(text), (tp) =>
      this._parseWasmJsonPtr(this.module._aion_font_atlas_layout_text_json(tp, pixelHeight >>> 0), null));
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

  decodeWavAdpcmBytes(rawBytes) {
    if (!this.initialized || !rawBytes || typeof this.module._aion_sound_decode_wav_adpcm !== 'function') return null;
    const bytes = rawBytes instanceof Uint8Array
      ? rawBytes
      : (rawBytes instanceof ArrayBuffer ? new Uint8Array(rawBytes) : null);
    if (!bytes || bytes.byteLength < 44) return null;
    const m = this.module;
    const ptr = m._malloc(bytes.byteLength);
    try {
      m.HEAPU8.set(bytes, ptr);
      if (!m._aion_sound_decode_wav_adpcm(ptr, bytes.byteLength >>> 0)) return null;
      const outPtr = m._aion_sound_get_decoded_wav_ptr() >>> 0;
      const outLen = m._aion_sound_get_decoded_wav_size() >>> 0;
      if (!outPtr || outLen < 44) return null;
      return m.HEAPU8.slice(outPtr, outPtr + outLen);
    } finally {
      m._free(ptr);
    }
  }

  async decodeWavAdpcmFromPakAsync(virtualPath) {
    if (!this.initialized || !virtualPath || typeof this.module._aion_sound_decode_wav_adpcm_from_pak !== 'function') return null;
    if (!(await this.ensureEntryAvailable(virtualPath))) return null;
    const m = this.module;
    const ok = this._withCStr(virtualPath, (vp) => m._aion_sound_decode_wav_adpcm_from_pak(vp));
    if (!ok) return null;
    const outPtr = m._aion_sound_get_decoded_wav_ptr() >>> 0;
    const outLen = m._aion_sound_get_decoded_wav_size() >>> 0;
    if (!outPtr || outLen < 44) return null;
    return m.HEAPU8.slice(outPtr, outPtr + outLen);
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

  lookupItemByName(itemName) {
    const key = String(itemName || '').trim().toLowerCase();
    if (!this.initialized || !key || typeof this.module._aion_xml_lookup_item_by_name_json !== 'function') return null;
    if (!this._itemByNameJsonCache) this._itemByNameJsonCache = new Map();
    if (this._itemByNameJsonCache.has(key)) return this._itemByNameJsonCache.get(key);
    const json = this._withCStr(key, (p) => this.module.UTF8ToString(this.module._aion_xml_lookup_item_by_name_json(p)));
    let parsed = null;
    if (json) {
      try { parsed = JSON.parse(json); } catch {}
    }
    this._itemByNameJsonCache.set(key, parsed);
    return parsed;
  }

  async ensureItemAndNpcCatalogsAsync() {
    if (!this.initialized) return { items: 0, npcs: 0 };
    if (!this._itemNpcIndexedPromise) {
      this._itemNpcIndexedPromise = (async () => {
        const xmls = typeof this.listEntries === 'function' ? this.listEntries('.xml') : [];
        const itemsPath = this._resolveCatalogPakPath(xmls, /(?:^|\/)items\/client_items\.xml$/i, null, ['items/client_items.xml', 'data/items/client_items.xml']);
        const npcsPath = this._resolveCatalogPakPath(xmls, /(?:^|\/)npcs\/client_npcs\.xml$/i, null, ['npcs/client_npcs.xml', 'data/npcs/client_npcs.xml']);
        const items = itemsPath ? await this.indexItemsCatalogFromPakAsync(itemsPath) : 0;
        const npcs = npcsPath ? await this.indexNpcsCatalogFromPakAsync(npcsPath) : 0;
        return { items, npcs };
      })().catch(() => ({ items: 0, npcs: 0 }));
    }
    return this._itemNpcIndexedPromise;
  }

  async ensureMovieCatalogsAsync() {
    if (!this.initialized) return { cutscenes: 0, movies: 0 };
    if (!this._movieCatalogPromise) {
      this._movieCatalogPromise = (async () => {
        if (typeof this.ensurePaksMountedForVirtualPaths === 'function') {
          await this.ensurePaksMountedForVirtualPaths(['cutscenes.xml', 'cs_ab1_001.seq']).catch(() => {});
        }
        const xmls = typeof this.listEntries === 'function' ? this.listEntries('.xml') : [];
        let cutscenes = 0;
        for (const cand of ['cutscene/cutscenes.xml', 'cutscenes.xml']) {
          const hit = xmls.find((e) => e.toLowerCase().endsWith(cand)) || cand;
          if (await this.ensureAllEntryLayersAvailable(hit).catch(() => false)) {
            cutscenes += this.movieIndexCatalog(hit, false);
          }
        }
        let movies = 0;
        const mvCand = xmls.find((e) => /(?:^|\/)cutscene\/cutscenemovies\.xml$/i.test(e)) || 'cutscene/cutscenemovies.xml';
        if (await this.ensureAllEntryLayersAvailable(mvCand).catch(() => false)) {
          movies = this.movieIndexCatalog(mvCand, true);
        }
        return { cutscenes, movies };
      })().catch(() => ({ cutscenes: 0, movies: 0 }));
    }
    return this._movieCatalogPromise;
  }

  prewarmSecondaryAssetsInBackground() {
    if (!this.initialized || this._bgPrewarmStarted) return;
    this._bgPrewarmStarted = true;
    const runPrewarm = () => {
      Promise.allSettled([
        this.ensureMovieCatalogsAsync(),
        this.ensurePaksMountedForVirtualPaths?.(['cutscene/cutscenes.xml', 'cs_ab1_001.seq'])
      ]).catch(() => {});
    };
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(() => runPrewarm(), { timeout: 4000 });
    } else {
      setTimeout(runPrewarm, 1500);
    }
  }

  decodeDialogHtmlBytes(dataBytes) {
    if (!this.initialized || !dataBytes || typeof this.module._aion_xml_decode_dialog_html_bytes !== 'function') {
      return { ok: false, html: '' };
    }
    const bytes = dataBytes instanceof Uint8Array ? dataBytes : new Uint8Array(dataBytes);
    if (bytes.byteLength === 0) return { ok: false, html: '' };
    const m = this.module;
    const ptr = m._malloc(bytes.byteLength);
    try {
      m.HEAPU8.set(bytes, ptr);
      const ok = Boolean(m._aion_xml_decode_dialog_html_bytes(ptr, bytes.byteLength));
      const html = ok && typeof m._aion_xml_get_decoded_html === 'function'
        ? m.UTF8ToString(m._aion_xml_get_decoded_html())
        : '';
      return { ok: ok && html.length > 0, html };
    } finally {
      m._free(ptr);
    }
  }

  async decodeDialogHtmlFromPakAsync(virtualPath) {
    if (!this.initialized || !virtualPath || typeof this.module._aion_xml_decode_dialog_html_from_pak !== 'function') {
      return { ok: false, path: virtualPath || '', html: '' };
    }
    if (!(await this.ensureAllEntryLayersAvailable(virtualPath))) {
      return { ok: false, path: virtualPath, html: '' };
    }
    const m = this.module;
    const ok = Boolean(this._withCStr(virtualPath, (p) => m._aion_xml_decode_dialog_html_from_pak(p)));
    const html = ok && typeof m._aion_xml_get_decoded_html === 'function'
      ? m.UTF8ToString(m._aion_xml_get_decoded_html())
      : '';
    return { ok: ok && html.length > 0, path: virtualPath, html };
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
    this.clearWorldEntityMetaCache();
  }

  resetLoginNet() {
    if (this.initialized) this.module._aion_net_login_reset();
  }

  resetGameNet() {
    if (this.initialized) this.module._aion_net_game_reset();
    this.clearWorldEntityMetaCache();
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

  /** @param {number} nanoTime32 @param {number} [stat=0] */
  gameBuildTimeCheck(nanoTime32 = 0, stat = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_time_check !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_time_check(nanoTime32 | 0, stat | 0));
  }

  /** @param {number} stateType @param {number} [value=0] */
  gameBuildClientPingState(stateType = 0, value = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_client_ping_state !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_client_ping_state(stateType | 0, value | 0));
  }

  /** @param {number} token @param {string} [version='5.0'] */
  gameBuildProtocolPingAck(token = 0, version = '5.0') {
    if (!this.initialized || typeof this.module._aion_net_game_build_protocol_ping_ack !== 'function') return null;
    return this._withCStr(String(version ?? '5.0'), (verPtr) =>
      this._copyTxFrame(this.module._aion_net_game_build_protocol_ping_ack(token | 0, verPtr)));
  }

  gameBuildUiSettingsBegin() {
    if (!this.initialized || typeof this.module._aion_net_game_build_ui_settings_begin !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_ui_settings_begin());
  }

  /** @param {number} settingsType @param {Uint8Array|ArrayBuffer} payloadBytes */
  gameBuildUiSettings(settingsType = 0, payloadBytes = null) {
    if (!this.initialized || typeof this.module._aion_net_game_build_ui_settings !== 'function') return null;
    const m = this.module;
    const bytes = payloadBytes instanceof Uint8Array
      ? payloadBytes
      : (payloadBytes instanceof ArrayBuffer ? new Uint8Array(payloadBytes) : new Uint8Array(0));
    const ptr = bytes.length > 0 ? m._malloc(bytes.length) : 0;
    try {
      if (ptr && bytes.length > 0) {
        m.HEAPU8.set(bytes, ptr);
      }
      return this._copyTxFrame(m._aion_net_game_build_ui_settings(settingsType | 0, ptr, bytes.length | 0));
    } finally {
      if (ptr) m._free(ptr);
    }
  }

  /** @param {number} [customDisplay=0] @param {number} [customDeny=0] */
  gameBuildCustomSettings(customDisplay = 0, customDeny = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_custom_settings !== 'function') return null;
    return this._copyTxFrame(
      this.module._aion_net_game_build_custom_settings(customDisplay & 0xFFFF, customDeny & 0xFFFF)
    );
  }

  gameBuildMoveEx(x, y, z, heading = 0, mask = 0xE0, x2 = x, y2 = y, z2 = z, glideFlag = 0, geyserId = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_move_ex !== 'function') {
      return this.gameBuildMove(x, y, z, heading, mask, x2, y2, z2);
    }
    return this._copyTxFrame(
      this.module._aion_net_game_build_move_ex(x, y, z, heading >>> 0, mask >>> 0, x2, y2, z2, glideFlag >>> 0, geyserId >>> 0)
    );
  }

  gameBuildMoveInAir(x, y, z, heading = 0, dx = 0, dy = 0, dz = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_move_in_air !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_move_in_air(x, y, z, heading >>> 0, dx, dy, dz));
  }

  gameBuildAttack(targetObjectId, attackNo = 0, timeMs = 0, attackType = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_attack !== 'function') return null;
    return this._copyTxFrame(
      this.module._aion_net_game_build_attack(targetObjectId >>> 0, attackNo & 0xFF, timeMs & 0xFFFF, attackType & 0xFF)
    );
  }

  gameBuildCastSpell({ spellId = 0, level = 1, targetType = 0, targetObjectId = 0, x = 0, y = 0, z = 0, hitTimeMs = 0, unk = 0 } = {}) {
    if (!this.initialized || typeof this.module._aion_net_game_build_cast_spell !== 'function') return null;
    return this._copyTxFrame(
      this.module._aion_net_game_build_cast_spell(
        spellId & 0xFFFF, level & 0xFF, targetType & 0xFF, targetObjectId >>> 0,
        Number(x) || 0, Number(y) || 0, Number(z) || 0, hitTimeMs & 0xFFFF, unk >>> 0
      )
    );
  }

  gameBuildEmotion(emotionType = 0, targetOrArg = 0, emoteCode = 0, x = 0, y = 0, z = 0, heading = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_emotion !== 'function') return null;
    return this._copyTxFrame(
      this.module._aion_net_game_build_emotion(
        emotionType & 0xFF, targetOrArg >>> 0, emoteCode & 0xFFFF,
        Number(x) || 0, Number(y) || 0, Number(z) || 0, heading & 0xFF
      )
    );
  }

  gameBuildRevive(reviveType = 1) {
    if (!this.initialized || typeof this.module._aion_net_game_build_revive !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_revive(reviveType & 0xFF));
  }

  gameBuildWindstream(teleportId = 0, distance = 0, state = 1) {
    if (!this.initialized || typeof this.module._aion_net_game_build_windstream !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_windstream(teleportId >>> 0, distance >>> 0, state >>> 0));
  }

  gameBuildEquipItem(action = 0, slotMask = 0n, itemObjectId = 0, subSlot = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_equip_item !== 'function') return null;
    const maskBig = typeof slotMask === 'bigint' ? slotMask : BigInt(Math.max(0, Math.trunc(Number(slotMask) || 0)));
    const slotLo = Number(maskBig & 0xFFFFFFFFn) >>> 0;
    const slotHi = Number((maskBig >> 32n) & 0xFFFFFFFFn) >>> 0;
    return this._copyTxFrame(
      this.module._aion_net_game_build_equip_item(action & 0xFF, slotLo, slotHi, itemObjectId >>> 0, subSlot & 0xFF)
    );
  }

  gameBuildMoveItem(itemObjectId = 0, sourceStorage = 0, destinationStorage = 0, slot = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_move_item !== 'function') return null;
    return this._copyTxFrame(
      this.module._aion_net_game_build_move_item(itemObjectId >>> 0, sourceStorage & 0xFF, destinationStorage & 0xFF, slot & 0xFFFF)
    );
  }

  gameBuildSplitItem(sourceObjectId = 0, count = 1, sourceStorage = 0, destinationObjectId = 0, destinationStorage = 0, slot = -1) {
    if (!this.initialized || typeof this.module._aion_net_game_build_split_item !== 'function') return null;
    const amtBig = typeof count === 'bigint' ? count : BigInt(Math.max(0, Math.trunc(Number(count) || 0)));
    const amtLo = Number(amtBig & 0xFFFFFFFFn) >>> 0;
    const amtHi = Number((amtBig >> 32n) & 0xFFFFFFFFn) >>> 0;
    return this._copyTxFrame(
      this.module._aion_net_game_build_split_item(
        sourceObjectId >>> 0, amtLo, amtHi, sourceStorage & 0xFF,
        destinationObjectId >>> 0, destinationStorage & 0xFF, slot & 0xFFFF
      )
    );
  }

  gameBuildUseItem(uniqueItemId = 0, useType = 0, arg1 = 0, arg2 = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_use_item !== 'function') return null;
    return this._copyTxFrame(
      this.module._aion_net_game_build_use_item(uniqueItemId >>> 0, useType & 0xFF, arg1 >>> 0, arg2 >>> 0)
    );
  }

  gameBuildShowDialog(targetObjectId = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_show_dialog !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_show_dialog(targetObjectId >>> 0));
  }

  gameBuildDialogSelect(targetObjectId = 0, dialogActionId = 0, rewardIndex = 0, lastPage = 0, questId = 0, unk = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_dialog_select !== 'function') return null;
    return this._copyTxFrame(
      this.module._aion_net_game_build_dialog_select(
        targetObjectId >>> 0, dialogActionId >>> 0, rewardIndex & 0xFFFF,
        lastPage & 0xFFFF, questId >>> 0, unk & 0xFFFF
      )
    );
  }

  gameBuildCloseDialog(targetObjectId = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_close_dialog !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_close_dialog(targetObjectId >>> 0));
  }

  gameBuildDeleteQuest(questId = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_delete_quest !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_delete_quest(questId >>> 0));
  }

  gameBuildStartLoot(targetObjectId = 0, action = 2) {
    if (!this.initialized || typeof this.module._aion_net_game_build_start_loot !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_start_loot(targetObjectId >>> 0, action & 0xFF));
  }

  gameBuildLootItem(targetObjectId = 0, index = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_loot_item !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_loot_item(targetObjectId >>> 0, index >>> 0));
  }

  gameBuildBuyItemList(sellerObjectId = 0, tradeActionId = 0, items = []) {
    if (!this.initialized || typeof this.module._aion_net_game_build_buy_item_list !== 'function') return null;
    const list = Array.isArray(items) ? items : [];
    const m = this.module;
    const ptr = list.length > 0 ? m._malloc(list.length * 16) : 0;
    try {
      if (ptr) {
        const view = new Uint32Array(m.HEAPU8.buffer, ptr, list.length * 4);
        for (let i = 0; i < list.length; i++) {
          const entry = list[i] || {};
          const itemIdOrObj = Number(entry.itemId ?? entry.objectId ?? 0) >>> 0;
          const cntBig = typeof entry.count === 'bigint'
            ? entry.count
            : BigInt(Math.max(1, Math.trunc(Number(entry.count ?? 1) || 1)));
          const tabId = Number(entry.tabId ?? 0) >>> 0;
          view[i * 4] = itemIdOrObj;
          view[i * 4 + 1] = Number(cntBig & 0xFFFFFFFFn) >>> 0;
          view[i * 4 + 2] = Number((cntBig >> 32n) & 0xFFFFFFFFn) >>> 0;
          view[i * 4 + 3] = tabId;
        }
      }
      return this._copyTxFrame(
        m._aion_net_game_build_buy_item_list(sellerObjectId >>> 0, tradeActionId & 0xFF, list.length >>> 0, ptr)
      );
    } finally {
      if (ptr) m._free(ptr);
    }
  }

  gameBuildShowMap() {
    if (!this.initialized || typeof this.module._aion_net_game_build_show_map !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_show_map());
  }

  // ---------- Etapa 8: CryMovie Cutscenes + ChatServer (:10241) + Domain G-H ----------
  movieReset() {
    if (this.initialized && typeof this.module._aion_movie_reset === 'function') this.module._aion_movie_reset();
  }

  movieIndexCatalog(virtualPath, isMovieCatalog = false) {
    if (!this.initialized || !virtualPath || typeof this.module._aion_movie_index_catalog !== 'function') return 0;
    return this._withCStr(String(virtualPath), (vp) => this.module._aion_movie_index_catalog(vp, isMovieCatalog ? 1 : 0) >>> 0);
  }

  movieGetCatalogCount() {
    if (!this.initialized || typeof this.module._aion_movie_get_catalog_count !== 'function') return 0;
    return this.module._aion_movie_get_catalog_count() >>> 0;
  }

  movieLookup(cutsceneId, isMovie = false) {
    if (!this.initialized || typeof this.module._aion_movie_lookup_json !== 'function') return null;
    const raw = this.module.UTF8ToString(this.module._aion_movie_lookup_json(cutsceneId >>> 0, isMovie ? 1 : 0));
    if (!raw) return null;
    try { return JSON.parse(raw); } catch { return null; }
  }

  movieLoadSeqFromPak(virtualPath) {
    if (!this.initialized || !virtualPath || typeof this.module._aion_movie_load_seq_from_pak !== 'function') return false;
    return this._withCStr(String(virtualPath), (vp) => Boolean(this.module._aion_movie_load_seq_from_pak(vp)));
  }

  movieLoadSeqBytes(seqName, bytes) {
    if (!this.initialized || !bytes || typeof this.module._aion_movie_load_seq_bytes !== 'function') return false;
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const m = this.module;
    const ptr = m._malloc(Math.max(1, u8.byteLength));
    try {
      if (u8.byteLength > 0) m.HEAPU8.set(u8, ptr);
      return this._withCStr(String(seqName || 'sequence.seq'), (np) => Boolean(m._aion_movie_load_seq_bytes(np, ptr, u8.byteLength >>> 0)));
    } finally {
      m._free(ptr);
    }
  }

  movieLoadSubtitlesFromPak(virtualPath) {
    if (!this.initialized || !virtualPath || typeof this.module._aion_movie_load_subtitles_from_pak !== 'function') return false;
    return this._withCStr(String(virtualPath), (vp) => Boolean(this.module._aion_movie_load_subtitles_from_pak(vp)));
  }

  movieLoadSubtitlesBytes(bytes) {
    if (!this.initialized || !bytes || typeof this.module._aion_movie_load_subtitles_bytes !== 'function') return false;
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const m = this.module;
    const ptr = m._malloc(Math.max(1, u8.byteLength));
    try {
      if (u8.byteLength > 0) m.HEAPU8.set(u8, ptr);
      return Boolean(m._aion_movie_load_subtitles_bytes(ptr, u8.byteLength >>> 0));
    } finally {
      m._free(ptr);
    }
  }

  moviePlay({ cutsceneId = 0, isMovie = false, objectId = 0, questId = 0, canSkip = true } = {}) {
    if (!this.initialized || typeof this.module._aion_movie_play !== 'function') return false;
    return Boolean(this.module._aion_movie_play(cutsceneId >>> 0, isMovie ? 1 : 0, objectId >>> 0, questId >>> 0, canSkip ? 1 : 0));
  }

  movieStop() {
    if (this.initialized && typeof this.module._aion_movie_stop === 'function') this.module._aion_movie_stop();
  }

  movieStep(dtSec = 0) {
    if (!this.initialized || typeof this.module._aion_movie_step !== 'function') return false;
    return Boolean(this.module._aion_movie_step(Number(dtSec) || 0));
  }

  movieGetState() {
    if (!this.initialized || typeof this.module._aion_movie_get_state_json !== 'function') return null;
    try { return JSON.parse(this.module.UTF8ToString(this.module._aion_movie_get_state_json())); } catch { return null; }
  }

  netChatDecryptPacket(bodyBytes) {
    if (!this.initialized || !bodyBytes || typeof this.module._aion_net_chat_decrypt_packet !== 'function') return null;
    const u8 = bodyBytes instanceof Uint8Array ? bodyBytes : new Uint8Array(bodyBytes);
    const m = this.module;
    const ptr = m._malloc(Math.max(1, u8.byteLength));
    try {
      if (u8.byteLength > 0) m.HEAPU8.set(u8, ptr);
      if (!m._aion_net_chat_decrypt_packet(ptr, u8.byteLength >>> 0)) return null;
      try { return JSON.parse(m.UTF8ToString(m._aion_net_get_last_event_json())); } catch { return null; }
    } finally {
      m._free(ptr);
    }
  }

  netChatBuildIni() {
    if (!this.initialized || typeof this.module._aion_net_chat_build_ini !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_chat_build_ini());
  }

  netChatBuildSignatureLogin(gameServerId = 1, playerId = 0, identifier = '', accountName = '', tokenBytes = null) {
    if (!this.initialized || typeof this.module._aion_net_chat_build_signature_login !== 'function') return null;
    const u8 = tokenBytes instanceof Uint8Array ? tokenBytes : new Uint8Array(tokenBytes || []);
    const m = this.module;
    const ptr = m._malloc(Math.max(1, u8.byteLength));
    try {
      if (u8.byteLength > 0) m.HEAPU8.set(u8, ptr);
      return this._withCStr(String(identifier || ''), (idp) =>
        this._withCStr(String(accountName || ''), (acp) =>
          this._copyTxFrame(m._aion_net_chat_build_signature_login(gameServerId & 0xFF, playerId >>> 0, idp, acp, ptr, u8.byteLength >>> 0))
        )
      );
    } finally {
      m._free(ptr);
    }
  }

  netChatBuildJoinChannel(requestId = 1, channelIdentifier = '') {
    if (!this.initialized || typeof this.module._aion_net_chat_build_join_channel !== 'function') return null;
    return this._withCStr(String(channelIdentifier || ''), (cp) =>
      this._copyTxFrame(this.module._aion_net_chat_build_join_channel(requestId >>> 0, cp))
    );
  }

  netChatBuildLeaveChannel(channelId = 0) {
    if (!this.initialized || typeof this.module._aion_net_chat_build_leave_channel !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_chat_build_leave_channel(channelId >>> 0));
  }

  netChatBuildChannelMessage(channelId = 0, text = '') {
    if (!this.initialized || typeof this.module._aion_net_chat_build_channel_message !== 'function') return null;
    return this._withCStr(String(text || ''), (tp) =>
      this._copyTxFrame(this.module._aion_net_chat_build_channel_message(channelId >>> 0, tp))
    );
  }

  netChatBuildPing() {
    if (!this.initialized || typeof this.module._aion_net_chat_build_ping !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_chat_build_ping());
  }

  gameBuildChatAuth(playerObjectId = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_chat_auth !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_chat_auth(playerObjectId >>> 0));
  }

  gameBuildPlayMovieEnd(type = 0, targetObjectId = 0, questId = 0, movieId = 0, canSkip = 1) {
    if (!this.initialized || typeof this.module._aion_net_game_build_play_movie_end !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_play_movie_end(type & 0xFF, targetObjectId >>> 0, questId >>> 0, movieId >>> 0, canSkip ? 1 : 0));
  }

  gameBuildQuestionResponse(questionId = 0, response = 1, senderId = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_question_response !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_question_response(questionId >>> 0, response & 0xFF, senderId >>> 0));
  }

  gameBuildInviteToGroup(inviteType = 0, playerName = '') {
    if (!this.initialized || typeof this.module._aion_net_game_build_invite_to_group !== 'function') return null;
    return this._withCStr(String(playerName || ''), (np) =>
      this._copyTxFrame(this.module._aion_net_game_build_invite_to_group(inviteType & 0xFF, np))
    );
  }

  gameBuildLegionAction(exOpcode = 0x08, arg1 = 0, str1 = '', str2 = '') {
    if (!this.initialized || typeof this.module._aion_net_game_build_legion_action !== 'function') return null;
    return this._withCStr(String(str1 || ''), (s1) =>
      this._withCStr(String(str2 || ''), (s2) =>
        this._copyTxFrame(this.module._aion_net_game_build_legion_action(exOpcode & 0xFF, arg1 >>> 0, s1, s2))
      )
    );
  }

  gameBuildFriendAdd(targetName = '', message = '') {
    if (!this.initialized || typeof this.module._aion_net_game_build_friend_add !== 'function') return null;
    return this._withCStr(String(targetName || ''), (tp) =>
      this._withCStr(String(message || ''), (mp) =>
        this._copyTxFrame(this.module._aion_net_game_build_friend_add(tp, mp))
      )
    );
  }

  gameBuildFriendDel(targetName = '') {
    if (!this.initialized || typeof this.module._aion_net_game_build_friend_del !== 'function') return null;
    return this._withCStr(String(targetName || ''), (tp) =>
      this._copyTxFrame(this.module._aion_net_game_build_friend_del(tp))
    );
  }

  gameBuildCheckMailList(expressOnly = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_check_mail_list !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_check_mail_list(expressOnly ? 1 : 0));
  }

  gameBuildReadMail(mailObjId = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_read_mail !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_read_mail(mailObjId >>> 0));
  }

  gameBuildSendMail(to = '', title = '', message = '', itemObjId = 0, itemCount = 0, kinah = 0, letterType = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_send_mail !== 'function') return null;
    const kb = typeof kinah === 'bigint' ? kinah : BigInt(Math.max(0, Math.trunc(Number(kinah) || 0)));
    return this._withCStr(String(to || ''), (tp) =>
      this._withCStr(String(title || ''), (tip) =>
        this._withCStr(String(message || ''), (mp) =>
          this._copyTxFrame(this.module._aion_net_game_build_send_mail(
            tp, tip, mp, itemObjId >>> 0, itemCount >>> 0,
            Number(kb & 0xFFFFFFFFn) >>> 0, Number((kb >> 32n) & 0xFFFFFFFFn) >>> 0, letterType & 0xFF
          ))
        )
      )
    );
  }

  gameBuildGetMailAttachment(mailObjId = 0, attachmentType = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_get_mail_attachment !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_get_mail_attachment(mailObjId >>> 0, attachmentType & 0xFF));
  }

  gameBuildDeleteMail(mailObjId = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_delete_mail !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_delete_mail(mailObjId >>> 0));
  }

  gameBuildBrokerList(brokerObjId = 0, sortType = 1, page = 0, listMask = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_broker_list !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_broker_list(brokerObjId >>> 0, sortType & 0xFF, page & 0xFFFF, listMask & 0xFFFF));
  }

  gameBuildBrokerRegistered(brokerObjId = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_broker_registered !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_broker_registered(brokerObjId >>> 0));
  }

  gameBuildBrokerSettleList(brokerObjId = 0, startPage = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_broker_settle_list !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_broker_settle_list(brokerObjId >>> 0, startPage & 0xFFFF));
  }

  gameBuildBrokerSettleAccount(brokerObjId = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_broker_settle_account !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_broker_settle_account(brokerObjId >>> 0));
  }

  gameBuildBrokerBuyItem(brokerObjId = 0, itemUniqueId = 0, count = 1) {
    if (!this.initialized || typeof this.module._aion_net_game_build_broker_buy_item !== 'function') return null;
    const cb = typeof count === 'bigint' ? count : BigInt(Math.max(1, Math.trunc(Number(count) || 1)));
    return this._copyTxFrame(this.module._aion_net_game_build_broker_buy_item(
      brokerObjId >>> 0, itemUniqueId >>> 0, Number(cb & 0xFFFFFFFFn) >>> 0, Number((cb >> 32n) & 0xFFFFFFFFn) >>> 0
    ));
  }

  gameBuildBrokerRegisterItem(brokerObjId = 0, itemUniqueId = 0, price = 1, count = 1, splitAvailable = false) {
    if (!this.initialized || typeof this.module._aion_net_game_build_broker_register_item !== 'function') return null;
    const pb = typeof price === 'bigint' ? price : BigInt(Math.max(1, Math.trunc(Number(price) || 1)));
    const cb = typeof count === 'bigint' ? count : BigInt(Math.max(1, Math.trunc(Number(count) || 1)));
    return this._copyTxFrame(this.module._aion_net_game_build_broker_register_item(
      brokerObjId >>> 0, itemUniqueId >>> 0,
      Number(pb & 0xFFFFFFFFn) >>> 0, Number((pb >> 32n) & 0xFFFFFFFFn) >>> 0,
      Number(cb & 0xFFFFFFFFn) >>> 0, Number((cb >> 32n) & 0xFFFFFFFFn) >>> 0,
      splitAvailable ? 1 : 0
    ));
  }

  gameBuildBrokerCancel(brokerObjId = 0, brokerItemId = 0) {
    if (!this.initialized || typeof this.module._aion_net_game_build_broker_cancel !== 'function') return null;
    return this._copyTxFrame(this.module._aion_net_game_build_broker_cancel(brokerObjId >>> 0, brokerItemId >>> 0));
  }

  gameBuildCreateCharacter({ accountName = '', charName = '', gender = 1, race = 0, classId = 1, heightPercent = 100, appearance = null, createType = 0 } = {}) {
    if (!this.initialized) return new Uint8Array(0);
    const m = this.module;
    if (typeof m._aion_net_game_build_create_char_76 === 'function') {
      const appObj = appearance ? { ...appearance } : { heightPercent };
      if (appearance && appObj.height === undefined && heightPercent) appObj.heightPercent = heightPercent;
      const app76 = CryEngineWasmClient.serializeAppearance76(appObj);
      const appPtr = m._malloc(76);
      try {
        m.HEAPU8.set(app76, appPtr);
        return this._withCStr(accountName, (ap) =>
          this._withCStr(charName, (cp) =>
            this._copyTxFrame(m._aion_net_game_build_create_char_76(
              ap, cp, gender >>> 0, race >>> 0, classId >>> 0, appPtr, (createType ? 1 : 0)
            ))
          )
        );
      } finally {
        m._free(appPtr);
      }
    }
    return this._withCStr(accountName, (ap) =>
      this._withCStr(charName, (cp) =>
        this._copyTxFrame(m._aion_net_game_build_create_char(ap, cp, gender >>> 0, race >>> 0, classId >>> 0, heightPercent >>> 0))
      )
    );
  }

  gameBuildCharacterPasskey({ type = 3, passkey = '', newPasskey = '' } = {}) {
    if (!this.initialized || typeof this.module._aion_net_game_build_passkey !== 'function') {
      return new Uint8Array(0);
    }
    const m = this.module;
    const p1 = CryEngineWasmClient.encodePasskey48(passkey);
    const p2 = CryEngineWasmClient.encodePasskey48(newPasskey);
    const ptr1 = m._malloc(48);
    const ptr2 = m._malloc(48);
    try {
      m.HEAPU8.set(p1, ptr1);
      m.HEAPU8.set(p2, ptr2);
      return this._copyTxFrame(m._aion_net_game_build_passkey(type >>> 0, ptr1, ptr2));
    } finally {
      m._free(ptr1);
      m._free(ptr2);
    }
  }

  gameBuildCheckNickname(nickname = '') {
    if (!this.initialized || typeof this.module._aion_net_game_build_check_nickname !== 'function') {
      return new Uint8Array(0);
    }
    return this._withCStr(String(nickname || ''), (np) =>
      this._copyTxFrame(this.module._aion_net_game_build_check_nickname(np))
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

  resolveServerCardMeta(serverId) {
    return this._serverListMeta?.get(Number(serverId)) || null;
  }

  async loadCreateInfosAsync() {
    if (this._createInfosCache) return this._createInfosCache;
    await this.init();
    await this.locateAndMountMissingPaks?.(['ui/CreateInfos.xml', 'CreateInfos.xml', 'data/ui/CreateInfos.xml']);
    const xmlPath = (this.listEntries('.xml') || []).find((e) => /(?:^|\/)createinfos\.xml$/i.test(e)) || 'CreateInfos.xml';
    const dec = await this.decodeXmlFromPakAsync(xmlPath);

    const DEFAULT_HAIR = [[36, 28, 24], [85, 54, 51], [160, 120, 74], [222, 188, 126], [190, 90, 78], [130, 82, 130], [72, 114, 152], [95, 82, 112], [220, 224, 232], [255, 255, 255]];
    const DEFAULT_SKIN = [[240, 220, 215], [248, 218, 209], [238, 198, 193], [223, 196, 180], [204, 168, 146], [182, 144, 122], [156, 118, 98], [207, 219, 234], [176, 188, 210], [140, 148, 174]];
    const DEFAULT_EYE = [[76, 62, 52], [116, 92, 68], [68, 102, 136], [88, 138, 116], [148, 118, 64], [142, 78, 142], [178, 72, 82], [166, 130, 192], [110, 146, 198], [200, 192, 170]];
    const DEFAULT_LIP = [[181, 105, 105], [209, 132, 132], [232, 148, 156], [184, 72, 84], [146, 56, 66], [218, 142, 120], [236, 182, 170], [158, 152, 184], [138, 112, 142], [196, 98, 126]];

    const catalog = {};
    for (const code of ['lm', 'lf', 'dm', 'df']) {
      catalog[code] = {
        hairCount: (code === 'lf' || code === 'df') ? 62 : 50,
        faceCount: 31,
        feature1Count: 7,
        feature2Count: 14,
        bumpCount: 5,
        expressionCount: 7,
        voiceCount: 4,
        hairColors: DEFAULT_HAIR,
        skinColors: DEFAULT_SKIN,
        eyeColors: DEFAULT_EYE,
        lipColors: DEFAULT_LIP
      };
    }

    const apps = dec?.tree?.children?.[0]?.children || [];
    for (const app of apps) {
      const nm = String(app.children?.find((c) => c.tag === 'name')?.text || '').trim().toLowerCase();
      const attrNode = app.children?.find((c) => c.tag === 'attr');
      if (!nm || !attrNode) continue;
      for (const rNode of (attrNode.children || [])) {
        const code = String(rNode.tag || '').toLowerCase();
        if (!catalog[code]) continue;
        const items = rNode.children || [];
        if (nm === 'hair') catalog[code].hairCount = Math.max(1, items.length);
        else if (nm === 'face') catalog[code].faceCount = Math.max(1, items.length);
        else if (nm === 'feature1') catalog[code].feature1Count = Math.max(1, items.length);
        else if (nm === 'feature2') catalog[code].feature2Count = Math.max(1, items.length);
        else if (nm === 'bump') catalog[code].bumpCount = Math.max(1, items.length);
        else if (nm === 'expression') catalog[code].expressionCount = Math.max(1, items.length);
        else if (nm === 'voice') catalog[code].voiceCount = Math.max(1, items.length);
        else if (['hair_color', 'skin_color', 'eye_color', 'lip_color'].includes(nm)) {
          const cols = items.map((it) => {
            const cText = it.children?.find((c) => c.tag === 'color')?.text || '';
            const parts = cText.split(',').map((s) => Number(s.trim()));
            return (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite))
              ? parts.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round(v))))
              : null;
          }).filter(Boolean);
          if (cols.length > 0) {
            if (nm === 'hair_color') catalog[code].hairColors = cols;
            else if (nm === 'skin_color') catalog[code].skinColors = cols;
            else if (nm === 'eye_color') catalog[code].eyeColors = cols;
            else if (nm === 'lip_color') catalog[code].lipColors = cols;
          }
        }
      }
    }
    this._createInfosCache = catalog;
    return catalog;
  }

  async listFeaturedPresetsAsync(code = 'lf') {
    await this.init();
    await this.locateAndMountMissingPaks?.(['custompreset/FeaturedPresets.xml', 'FeaturedPresets.xml', 'ui/FeaturedPresets.xml']);
    const p = (this.listEntries('.xml') || []).find((e) => /(?:^|\/)featuredpresets\.xml$/i.test(e)) || 'FeaturedPresets.xml';
    const dec = await this.decodeXmlFromPakAsync(p);
    const raceNode = (dec?.tree?.children || []).find((c) => String(c.tag || '').toLowerCase() === String(code || 'lf').toLowerCase());
    if (!raceNode) return [];
    const out = [];
    for (const item of (raceNode.children || [])) {
      const widgetPreset = item.children?.find((c) => c.tag === 'widget_preset')?.text?.trim() || '';
      const preset = item.children?.find((c) => c.tag === 'Preset')?.text?.trim() || '';
      if (preset) out.push({ widgetPreset, preset });
    }
    return out;
  }

  async loadCustomPresetAsync(presetName = '') {
    const clean = String(presetName || '').trim().replace(/^preset_/i, '').replace(/\.xml$/i, '');
    if (!clean) return null;
    await this.init();
    const candidates = [
      `custompreset/preset_${clean}.xml`,
      `preset_${clean}.xml`,
      `custompreset/preset_${clean.toLowerCase()}.xml`,
      `preset_${clean.toLowerCase()}.xml`
    ];
    await this.locateAndMountMissingPaks?.(candidates);
    const xmls = this.listEntries('.xml') || [];
    const match = xmls.find((e) => new RegExp(`(?:^|/)preset_${clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.xml$`, 'i').test(e));
    if (!match) return null;
    const dec = await this.decodeXmlFromPakAsync(match);
    const cp = dec?.tree?.children?.[0];
    if (!cp) return null;
    const getText = (tag) => cp.children?.find((c) => c.tag === tag)?.text?.trim() || '';
    const parseColorInt = (str, fb) => CryEngineWasmClient.rgbToAionColor(str, fb);
    const scaleF = Math.max(0.85, Math.min(1.15, Number(getText('scale')) || 1.0));
    return {
      name: getText('name') || clean,
      face: Math.max(1, (Number(getText('face_type')) || 0) + 1),
      hair: Math.max(1, (Number(getText('hair_type')) || 0) + 1),
      feature1: Number(getText('feat_type1')) || 0,
      feature2: Number(getText('feat_type2')) || 0,
      skinRGB: parseColorInt(getText('skin_color'), 0xFFDFC4B4),
      hairRGB: parseColorInt(getText('hair_color'), 0xFF3A2820),
      eyeRGB: parseColorInt(getText('eye_color'), 0xFF446688),
      lipRGB: parseColorInt(getText('lip_color'), 0xFFB56969),
      sliders: CryEngineWasmClient.decodeCustomPresetDetailHex(getText('detail')),
      height: scaleF
    };
  }

  async playVoicePreviewAsync({ race = 0, gender = 1, classId = 1, voiceIdx = 0 } = {}) {
    await this.init();
    const gCode = Number(gender) === 0 ? 'm' : 'f';
    const rCode = Number(race) === 1 ? 'd' : 'l';
    const letter = ['a', 'b', 'c', 'd'][Math.max(0, Math.min(3, Number(voiceIdx) || 0))] || 'a';
    const clsFolder = Number(classId) === 2 || Number(classId) === 1 ? 'fighter'
      : Number(classId) === 5 ? 'assassin'
      : Number(classId) === 4 ? 'ranger'
      : Number(classId) === 7 || Number(classId) === 8 ? 'mage'
      : Number(classId) === 11 ? 'chanter'
      : Number(classId) === 10 ? 'cleric'
      : 'assassin';
    const cand = `sounds/voice/login/vlogin1_${clsFolder}_${gCode}${rCode}${letter}.ogg`;
    await this.locateAndMountMissingPaks?.([cand, 'sounds/voice/login/vlogin1_assassin_fla.ogg']);
    const oggs = (this.listEntries('.ogg') || []).filter((e) => /vlogin/i.test(e));
    const exact = oggs.find((e) => e.toLowerCase().endsWith(`vlogin1_${clsFolder}_${gCode}${rCode}${letter}.ogg`))
      || oggs.find((e) => e.toLowerCase().includes(`_${gCode}${rCode}${letter}.ogg`))
      || oggs.find((e) => e.toLowerCase().includes(`${gCode}${rCode}${letter}.ogg`))
      || oggs[0];
    if (!exact) return { ok: false, path: null };
    this.playSound2D(exact, 0.85, false);
    return { ok: true, path: exact };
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
          this._serverListMeta = new Map();
          const srvPath = xmls.find((e) => /(?:^|\/)(?:ui\/)?serverlist\.xml$/i.test(e)) || 'ui/serverlist.xml';
          const srvXml = await this.decodeXmlFromPakAsync(srvPath);
          const walkSrv = (node) => {
            if (!node) return;
            if (node.tag === 'server') {
              const idNum = Number(node.attrs?.id ?? node.children?.find((c) => c.tag === 'id')?.text);
              const nameText = node.attrs?.name || node.children?.find((c) => c.tag === 'name')?.text || node.text || '';
              const bgImg = node.attrs?.bg_img || node.children?.find((c) => c.tag === 'bg_img')?.text || 'origin_server_dialog';
              if (Number.isFinite(idNum) && idNum > 0) {
                const display = nameText.trim() ? (this.lookupString(nameText.trim()) || nameText.trim()) : String(idNum);
                if (nameText.trim()) this._serverListNames.set(idNum, display);
                this._serverListMeta.set(idNum, { id: idNum, name: display, bgImg: String(bgImg || 'origin_server_dialog').trim() });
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

        const itemPaths = xmls.filter((e) => /(?:^|\/)items\/client_items[^/]*\.xml$/i.test(e));
        if (itemPaths.length > 0) {
          for (const itemPath of itemPaths) {
            await this.indexItemsCatalogFromPakAsync(itemPath);
          }
        } else {
          await this.indexItemsCatalogFromPakAsync('items/client_items.xml');
        }
        if (this._itemJsonCache) this._itemJsonCache.clear();

        const npcPaths = xmls.filter((e) => /(?:^|\/)npcs\/client_npcs[^/]*\.xml$/i.test(e));
        if (npcPaths.length > 0) {
          for (const npcPath of npcPaths) {
            await this.indexNpcsCatalogFromPakAsync(npcPath);
          }
        } else {
          await this.indexNpcsCatalogFromPakAsync('npcs/client_npcs.xml');
        }
        if (this._npcJsonCache) this._npcJsonCache.clear();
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

  async spawnLightweightAnimInstanceAsync({
    skeletonPath,
    calPath = null,
    cafPath = null,
    scale = 0.01
  } = {}) {
    if (!this.initialized || !this.module || !skeletonPath) return 0;
    const m = this.module;
    if (typeof m._aion_anim_create_instance !== 'function') return 0;
    if (!(await this.ensureEntryAvailable(skeletonPath))) return 0;
    const h = this.createAnimInstance();
    if (!h) return 0;
    const skelOk = this._withCStr(skeletonPath, (p) => m._aion_anim_inst_load_skeleton_from_pak(h, p));
    if (!skelOk) {
      this.destroyAnimInstance(h);
      return 0;
    }
    if (calPath) await this.loadCalForInstance(h, calPath);
    if (cafPath && await this.ensureEntryAvailable(cafPath)) {
      this._withCStr(cafPath, (p) => m._aion_anim_inst_load_caf_from_pak(h, p, 0, 0.0, 1));
    }
    // Scale hint is stored only when slots exist; ensure palette exists via update(0, cpuSkin=0)
    m._aion_anim_inst_update(h, 0.0, 0);
    return h;
  }

  async resolveEntityMeshAsync(ent) {
    if (!ent) return null;
    await this.ensureClientCatalogsAsync();
    if (!this._entityMeshCache) this._entityMeshCache = new Map();

    const isNpc = Boolean(ent.isNpc);
    const visItems = Array.isArray(ent.visibleItems) ? ent.visibleItems.filter((x) => Number(x?.itemId) > 0) : [];
    const equipSig = visItems.map((x) => `${x.slot}:${x.itemId}:${x.color || 0}`).sort().join(',');
    const app = ent.appearance || null;
    const appSig = app ? `${app.skinRGB || 0}_${app.hairRGB || 0}_${app.face || 0}_${app.hair || 0}` : '';
    const cacheKey = isNpc
      ? `npc_${ent.templateId || 0}`
      : `pc_${ent.race || 0}_${ent.gender || 0}_${appSig}_${equipSig}`;
    if (this._entityMeshCache.has(cacheKey)) {
      return this._entityMeshCache.get(cacheKey);
    }

    const parts = [];
    let isSkinned = false;
    let instanceHandle = 0;
    let duration = 0;
    let bonePalette = null;
    let animSpec = null;
    let attachments = [];
    const hasRealWasmAnim = Boolean(
      this.module &&
      typeof this.module._aion_anim_create_instance === 'function' &&
      (this.listEntries?.('.cgf') || []).length > 0
    );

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

        if (hasRealWasmAnim) {
          const cgfEntries = new Set((this.listEntries('.cgf') || []).map((e) => e.toLowerCase()));
          const matchedCgf = candidates.find((c) => cgfEntries.has(c.toLowerCase()));
          if (matchedCgf) {
            const baseDir = matchedCgf.replace(/\/[^/]+$/, '');
            const calCand = matchedCgf.replace(/\.cgf$/i, '.cal');
            const cafCands = [
              `${baseDir}/${meshLower}_nidle_001_loop.caf`,
              `${baseDir}/${meshLower}_nidle_001.caf`,
              `${baseDir}/${meshLower}_nidle.caf`,
              `${baseDir}/${meshLower}_cidle_001_loop.caf`,
              `${baseDir}/${meshLower}_cidle.caf`,
              `${meshLower}_nidle_001_loop.caf`,
              `${meshLower}_nidle.caf`
            ];
            await this.locateAndMountMissingPaks?.([calCand, ...cafCands]);
            const animRes = await this.initAnimationSystem({
              skeletonPath: matchedCgf,
              calPath: calCand,
              cafPath: cafCands[0],
              slots: [{ slot: 0, path: matchedCgf, scale: modelScale, rootOffsetY: 0.0 }],
              useNewInstance: true,
              cpuSkin: false
            });
            if (animRes && animRes.slots?.length > 0 && animRes.boneCount > 0) {
              isSkinned = true;
              instanceHandle = animRes.instanceHandle;
              duration = animRes.duration || 2.0;
              bonePalette = animRes.bonePalette || null;
              animSpec = {
                skeletonPath: matchedCgf,
                calPath: calCand,
                cafPath: animRes.activeCaf || cafCands[0],
                cafCandidates: cafCands,
                scale: modelScale
              };
              for (const sl of animRes.slots) {
                parts.push({
                  mesh: {
                    name: sl.name,
                    vertexCount: sl.vertexCount,
                    indexCount: sl.indexCount,
                    vertexStride: sl.vertexStride || 64,
                    skinned64: sl.skinned64,
                    vertices: sl.vertices,
                    indices: sl.indices,
                    bounds: sl.bounds
                  },
                  materialBundle: sl.materialBundle,
                  path: sl.name,
                  slotIndex: sl.slot,
                  isSkinned: true
                });
              }
            }
          }
        }

        if (parts.length === 0) {
          for (const cgfPath of candidates) {
            const m = await this.loadCgfFromPakAsync(cgfPath, modelScale);
            if (m && m.vertices && m.indices && m.vertexCount > 0) {
              const materialBundle = await this.loadMaterialBundleForMesh(m, null, null);
              parts.push({ mesh: m, materialBundle, path: cgfPath });
              break;
            }
          }
        }
      }
    } else if (!isNpc) {
      if (hasRealWasmAnim) {
        const skinned = await this.loadSkinnedCharacterAsync({
          race: ent.race ?? 0,
          gender: ent.gender ?? 1,
          classId: ent.classId ?? 1,
          visibleItems: visItems,
          animState: AnimState.IDLE,
          scale: 0.01,
          appearance: app,
          useNewInstance: true,
          useGpuSkinning: true
        });
        if (skinned && skinned.ok && skinned.slots?.length > 0) {
          const code = skinned.code || resolvePcCode(ent.race ?? 0, ent.gender ?? 1);
          isSkinned = true;
          instanceHandle = skinned.instanceHandle;
          duration = skinned.duration || 2.0;
          bonePalette = skinned.bonePalette || null;
          attachments = skinned.attachments || [];
          animSpec = {
            skeletonPath: `objects/pc/${code}/mesh/${code}.cgf`,
            calPath: `objects/pc/${code}/mesh/${code}.cal`,
            cafPath: skinned.activeCaf || '',
            code,
            classId: ent.classId ?? 1,
            scale: 0.01
          };
          for (const sl of skinned.slots) {
            parts.push({
              mesh: {
                name: sl.name,
                vertexCount: sl.vertexCount,
                indexCount: sl.indexCount,
                vertexStride: sl.vertexStride || 64,
                skinned64: sl.skinned64,
                vertices: sl.vertices,
                indices: sl.indices,
                bounds: sl.bounds
              },
              materialBundle: sl.materialBundle,
              path: sl.name,
              slotIndex: sl.slot,
              isSkinned: true
            });
          }
        }
      }

      if (parts.length === 0) {
        const racePrefix = Number(ent.race) === 1 ? 'd' : 'l';
        const genderChar = Number(ent.gender) === 0 ? 'm' : 'f';
        const code = `${racePrefix}${genderChar}`;
        const pad3 = (n) => String(Math.max(1, Number(n) || 1)).padStart(3, '0');
        const skinTint = CryEngineWasmClient.aionColorToRgb(app?.skinRGB);
        const hairTint = CryEngineWasmClient.aionColorToRgb(app?.hairRGB);
        const pcPartEntries = [];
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
            const p = cleanM.includes('/')
              ? `${cleanM}.cgf`
              : (cleanM.startsWith(code) ? `objects/pc/${code}/mesh/${cleanM}.cgf` : `objects/pc/${code}/mesh/${code}${cleanM}.cgf`);
            pcPartEntries.push({ path: p, dyeColor: vis.color || 0 });
          }
        }
        // Authentic base head/hair + verified Classic 5.0 starter body/armor set fallback when no torso/body loaded
        const faceNum = pad3(app?.face);
        const hairNum = pad3(app?.hair);
        pcPartEntries.push({ path: `objects/pc/${code}/mesh/${code}${faceNum}_head.cgf`, dyeColor: 0 });
        if (faceNum !== '001') pcPartEntries.push({ path: `objects/pc/${code}/mesh/${code}001_head.cgf`, dyeColor: 0 });
        pcPartEntries.push({ path: `objects/pc/${code}/mesh/${code}${hairNum}_hair.cgf`, dyeColor: 0 });
        if (hairNum !== '001') pcPartEntries.push({ path: `objects/pc/${code}/mesh/${code}001_hair.cgf`, dyeColor: 0 });

        const dyeByPath = new Map();
        const uniquePaths = [];
        for (const entry of pcPartEntries) {
          if (!dyeByPath.has(entry.path)) {
            dyeByPath.set(entry.path, entry.dyeColor);
            uniquePaths.push(entry.path);
          }
        }
        await this.locateAndMountMissingPaks?.(uniquePaths);
        const loadedMeshes = [];
        let loadedHead = false;
        let loadedHair = false;
        for (const cgfPath of uniquePaths) {
          const isHead = /_head\.cgf$/i.test(cgfPath);
          const isHair = /_hair\.cgf$/i.test(cgfPath);
          if ((isHead && loadedHead) || (isHair && loadedHair)) continue;
          const m = await this.loadCgfFromPakAsync(cgfPath, 0.01);
          if (m && m.vertices && m.indices && m.vertexCount > 0) {
            if (isHead) loadedHead = true;
            if (isHair) loadedHair = true;
            loadedMeshes.push({ mesh: m, path: cgfPath, dyeColor: dyeByPath.get(cgfPath) || 0 });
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
              loadedMeshes.push({ mesh: m, path: sp, dyeColor: 0 });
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
            materialBundle.tint = {
              skin: skinTint,
              hair: hairTint,
              dye: CryEngineWasmClient.aionColorToRgb(lm.dyeColor)
            };
            parts.push({ mesh: lm.mesh, materialBundle, path: lm.path });
          }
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
      cacheKey,
      isSkinned,
      instanceHandle,
      primaryHandleClaimed: false,
      duration,
      bonePalette,
      animSpec,
      attachments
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

  _parseWasmJsonPtr(ptr, fallback = null) {
    if (!ptr) return fallback;
    try {
      const raw = this.module.UTF8ToString(ptr);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  resetGameCatalogs() {
    if (!this.initialized || typeof this.module._aion_catalog_reset !== 'function') return;
    this.module._aion_catalog_reset();
  }

  async _indexCatalogFromPakAsync(virtualPath, wasmFnName) {
    if (!this.initialized || !virtualPath) return 0;
    const m = this.module;
    if (typeof m[wasmFnName] !== 'function') return 0;
    if (!(await this.ensureEntryAvailable(virtualPath))) return 0;
    const count = this._withCStr(virtualPath, (p) => m[wasmFnName](p)) >>> 0;
    this.evictCachedEntry(virtualPath);
    return count;
  }

  async indexSkillsCatalogFromPakAsync(virtualPath = 'data/skills/client_skills.xml') {
    return this._indexCatalogFromPakAsync(virtualPath, '_aion_catalog_index_skills');
  }

  getSkillCatalogCount() {
    if (!this.initialized || typeof this.module._aion_catalog_get_skill_count !== 'function') return 0;
    return this.module._aion_catalog_get_skill_count() >>> 0;
  }

  lookupSkillById(skillId) {
    if (!this.initialized || typeof this.module._aion_catalog_lookup_skill_json !== 'function') return null;
    return this._parseWasmJsonPtr(this.module._aion_catalog_lookup_skill_json(skillId >>> 0), null);
  }

  lookupSkillByName(skillName) {
    if (!this.initialized || !skillName || typeof this.module._aion_catalog_lookup_skill_by_name_json !== 'function') return null;
    return this._withCStr(String(skillName), (p) =>
      this._parseWasmJsonPtr(this.module._aion_catalog_lookup_skill_by_name_json(p), null));
  }

  async indexSkillLearnsFromPakAsync(virtualPath = 'data/skills/client_skill_learns.xml') {
    return this._indexCatalogFromPakAsync(virtualPath, '_aion_catalog_index_skill_learns');
  }

  getSkillLearnCatalogCount() {
    if (!this.initialized || typeof this.module._aion_catalog_get_skill_learn_count !== 'function') return 0;
    return this.module._aion_catalog_get_skill_learn_count() >>> 0;
  }

  lookupSkillLearnsByClass(className) {
    if (!this.initialized || !className || typeof this.module._aion_catalog_lookup_skill_learns_json !== 'function') return [];
    return this._withCStr(String(className), (p) =>
      this._parseWasmJsonPtr(this.module._aion_catalog_lookup_skill_learns_json(p), [])) || [];
  }

  async indexQuestsCatalogFromPakAsync(virtualPath = 'data/quest/quest.xml') {
    return this._indexCatalogFromPakAsync(virtualPath, '_aion_catalog_index_quests');
  }

  getQuestCatalogCount() {
    if (!this.initialized || typeof this.module._aion_catalog_get_quest_count !== 'function') return 0;
    return this.module._aion_catalog_get_quest_count() >>> 0;
  }

  lookupQuestById(questId) {
    if (!this.initialized || typeof this.module._aion_catalog_lookup_quest_json !== 'function') return null;
    return this._parseWasmJsonPtr(this.module._aion_catalog_lookup_quest_json(questId >>> 0), null);
  }

  async indexFlyPathsCatalogFromPakAsync(virtualPath = 'data/flightpath/fly_path.xml') {
    return this._indexCatalogFromPakAsync(virtualPath, '_aion_catalog_index_fly_paths');
  }

  getFlyPathCatalogCount() {
    if (!this.initialized || typeof this.module._aion_catalog_get_fly_path_count !== 'function') return 0;
    return this.module._aion_catalog_get_fly_path_count() >>> 0;
  }

  lookupFlyPathById(groupId) {
    if (!this.initialized || typeof this.module._aion_catalog_lookup_fly_path_json !== 'function') return null;
    return this._parseWasmJsonPtr(this.module._aion_catalog_lookup_fly_path_json(groupId >>> 0), null);
  }

  async indexZoneMapsCatalogFromPakAsync(virtualPath = 'data/world/zonemap.xml') {
    return this._indexCatalogFromPakAsync(virtualPath, '_aion_catalog_index_zonemaps');
  }

  getZoneMapCatalogCount() {
    if (!this.initialized || typeof this.module._aion_catalog_get_zonemap_count !== 'function') return 0;
    return this.module._aion_catalog_get_zonemap_count() >>> 0;
  }

  lookupZoneMap(worldIdOrName) {
    if (!this.initialized) return null;
    const m = this.module;
    if (typeof worldIdOrName === 'number' || /^\d+$/.test(String(worldIdOrName ?? ''))) {
      if (typeof m._aion_catalog_lookup_zonemap_json !== 'function') return null;
      return this._parseWasmJsonPtr(m._aion_catalog_lookup_zonemap_json(Number(worldIdOrName) >>> 0), null);
    }
    if (!worldIdOrName || typeof m._aion_catalog_lookup_zonemap_by_name_json !== 'function') return null;
    return this._withCStr(String(worldIdOrName), (p) =>
      this._parseWasmJsonPtr(m._aion_catalog_lookup_zonemap_by_name_json(p), null));
  }

  async indexGoodsListsFromPakAsync(virtualPath = 'npcs/client_npc_goodslist.xml') {
    return this._indexCatalogFromPakAsync(virtualPath, '_aion_catalog_index_goods_lists');
  }

  getGoodsListCatalogCount() {
    if (!this.initialized || typeof this.module._aion_catalog_get_goods_list_count !== 'function') return 0;
    return this.module._aion_catalog_get_goods_list_count() >>> 0;
  }

  lookupGoodsListById(listId) {
    if (!this.initialized || typeof this.module._aion_catalog_lookup_goods_list_json !== 'function') return null;
    return this._parseWasmJsonPtr(this.module._aion_catalog_lookup_goods_list_json(listId >>> 0), null);
  }

  exportCatalogCacheBlob(kindMask = 0x3F) {
    if (!this.initialized || typeof this.module._aion_catalog_build_cache_blob !== 'function') return null;
    const m = this.module;
    m._aion_catalog_build_cache_blob(kindMask >>> 0);
    const size = m._aion_catalog_get_cache_blob_size() >>> 0;
    const ptr = m._aion_catalog_get_cache_blob_ptr() >>> 0;
    if (!ptr || size === 0) return null;
    return m.HEAPU8.slice(ptr, ptr + size);
  }

  loadCatalogCacheBlob(blobBytes) {
    if (!this.initialized || !blobBytes || typeof this.module._aion_catalog_load_cache_blob !== 'function') return 0;
    const bytes = blobBytes instanceof Uint8Array
      ? blobBytes
      : (blobBytes instanceof ArrayBuffer ? new Uint8Array(blobBytes) : null);
    if (!bytes || bytes.byteLength === 0) return 0;
    const m = this.module;
    const ptr = m._malloc(bytes.byteLength);
    try {
      m.HEAPU8.set(bytes, ptr);
      return m._aion_catalog_load_cache_blob(ptr, bytes.byteLength >>> 0) >>> 0;
    } finally {
      m._free(ptr);
    }
  }

  _resolveCatalogPakPath(xmls, pattern, explicitPath = null, fallbacks = []) {
    if (explicitPath) return explicitPath;
    if (Array.isArray(xmls) && xmls.length > 0) {
      const hit = xmls.find((e) => pattern.test(e));
      if (hit) return hit;
    }
    return fallbacks[0] || '';
  }

  /**
   * Ensures extended game catalogs (skills, skill_learns, quests, fly_path, zonemap, goodslists)
   * are loaded in C++ memory, preferring the persistent OPFS/IndexedDB ACLG binary cache.
   */
  async ensureExtendedGameCatalogsAsync(options = {}) {
    if (!this.initialized) return { fromCache: false, counts: {} };
    const cacheKey = options.cacheKey || 'catalog_idx_v2_all';
    if (!options.forceReload && this.assetCache?.getBinaryChunk) {
      try {
        const cached = await this.assetCache.getBinaryChunk(cacheKey);
        if (cached && cached.byteLength > 12) {
          const restored = this.loadCatalogCacheBlob(cached);
          if (restored > 0) {
            this.chainBuildFromCatalog();
            return {
              fromCache: true,
              restored,
              counts: {
                skills: this.getSkillCatalogCount(),
                skillLearns: this.getSkillLearnCatalogCount(),
                quests: this.getQuestCatalogCount(),
                flyPaths: this.getFlyPathCatalogCount(),
                zonemaps: this.getZoneMapCatalogCount(),
                goodsLists: this.getGoodsListCatalogCount()
              }
            };
          }
        }
      } catch {}
    }

    const xmls = typeof this.listEntries === 'function' ? this.listEntries('.xml') : [];
    const skillsPath = this._resolveCatalogPakPath(xmls, /(?:^|\/)skills\/client_skills\.xml$/i, options.skillsPath, ['data/skills/client_skills.xml', 'skills/client_skills.xml']);
    const learnsPath = this._resolveCatalogPakPath(xmls, /(?:^|\/)skills\/client_skill_learns\.xml$/i, options.skillLearnsPath, ['data/skills/client_skill_learns.xml', 'skills/client_skill_learns.xml']);
    const questsPath = this._resolveCatalogPakPath(xmls, /(?:^|\/)quest\/quest\.xml$/i, options.questsPath, ['data/quest/quest.xml', 'quest/quest.xml']);
    const flyPath = this._resolveCatalogPakPath(xmls, /(?:^|\/)flightpath\/fly_path\.xml$/i, options.flyPathsPath, ['data/flightpath/fly_path.xml', 'flightpath/fly_path.xml']);
    const zonePath = this._resolveCatalogPakPath(xmls, /(?:^|\/)world\/zonemap\.xml$/i, options.zonemapsPath, ['data/world/zonemap.xml', 'world/zonemap.xml']);
    const goodsPath = this._resolveCatalogPakPath(xmls, /(?:^|\/)npcs\/client_npc_goodslist\.xml$/i, options.goodsListsPath, ['npcs/client_npc_goodslist.xml', 'data/npcs/client_npc_goodslist.xml']);

    const tryIndexWithFallbacks = async (primary, fallbacks, fnName) => {
      const tried = new Set();
      for (const candidate of [primary, ...fallbacks]) {
        if (!candidate || tried.has(candidate)) continue;
        tried.add(candidate);
        const count = await this._indexCatalogFromPakAsync(candidate, fnName);
        if (count > 0) return count;
      }
      return 0;
    };

    const counts = {
      skills: await tryIndexWithFallbacks(skillsPath, ['skills/client_skills.xml', 'data/skills/client_skills.xml'], '_aion_catalog_index_skills'),
      skillLearns: await tryIndexWithFallbacks(learnsPath, ['skills/client_skill_learns.xml', 'data/skills/client_skill_learns.xml'], '_aion_catalog_index_skill_learns'),
      quests: await tryIndexWithFallbacks(questsPath, ['quest/quest.xml', 'data/quest/quest.xml'], '_aion_catalog_index_quests'),
      flyPaths: await tryIndexWithFallbacks(flyPath, ['flightpath/fly_path.xml', 'data/flightpath/fly_path.xml'], '_aion_catalog_index_fly_paths'),
      zonemaps: await tryIndexWithFallbacks(zonePath, ['world/zonemap.xml', 'data/world/zonemap.xml'], '_aion_catalog_index_zonemaps'),
      goodsLists: await tryIndexWithFallbacks(goodsPath, ['npcs/client_npc_goodslist.xml', 'data/npcs/client_npc_goodslist.xml'], '_aion_catalog_index_goods_lists')
    };

    const total = counts.skills + counts.skillLearns + counts.quests + counts.flyPaths + counts.zonemaps + counts.goodsLists;
    if (counts.skills > 0) {
      this.chainBuildFromCatalog();
    }
    if (total > 0 && this.assetCache?.setBinaryChunk) {
      try {
        const blob = this.exportCatalogCacheBlob(0x3F);
        if (blob && blob.byteLength > 12) {
          await this.assetCache.setBinaryChunk(cacheKey, blob, { version: 2, counts });
        }
      } catch {}
    }
    return { fromCache: false, restored: total, counts };
  }

  pathReset() {
    if (this.initialized && typeof this.module._aion_path_reset === 'function') this.module._aion_path_reset();
  }

  pathLoadBinary(bytes) {
    if (!this.initialized || !bytes || typeof this.module._aion_path_load_binary !== 'function') return false;
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const m = this.module;
    const ptr = m._malloc(u8.byteLength);
    try {
      m.HEAPU8.set(u8, ptr);
      return Boolean(m._aion_path_load_binary(ptr, u8.byteLength >>> 0));
    } finally {
      m._free(ptr);
    }
  }

  pathLoadSeqBytes(seqName, bytes) {
    if (!this.initialized || !bytes || typeof this.module._aion_path_load_seq_bytes !== 'function') return false;
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const m = this.module;
    const ptr = m._malloc(u8.byteLength);
    try {
      m.HEAPU8.set(u8, ptr);
      return this._withCStr(String(seqName || 'flight.seq'), (np) => Boolean(m._aion_path_load_seq_bytes(np, ptr, u8.byteLength >>> 0)));
    } finally {
      m._free(ptr);
    }
  }

  async pathLoadSeqFromPakAsync(virtualPath) {
    if (!this.initialized || !virtualPath || typeof this.module._aion_path_load_seq_from_pak !== 'function') return false;
    if (!(await this.ensureEntryAvailable(virtualPath))) return false;
    return this._withCStr(virtualPath, (vp) => Boolean(this.module._aion_path_load_seq_from_pak(vp)));
  }

  pathGetSeqDuration() {
    if (!this.initialized || typeof this.module._aion_path_get_seq_duration !== 'function') return 0;
    return this.module._aion_path_get_seq_duration();
  }

  pathGetSeqKeyCount() {
    if (!this.initialized || typeof this.module._aion_path_get_seq_key_count !== 'function') return 0;
    return this.module._aion_path_get_seq_key_count() >>> 0;
  }

  pathClearObstacles() {
    if (this.initialized && typeof this.module._aion_path_clear_obstacles === 'function') {
      this.module._aion_path_clear_obstacles();
    }
  }

  pathAddObstacle(minVec3, maxVec3) {
    if (!this.initialized || typeof this.module._aion_path_add_obstacle !== 'function') return;
    this.module._aion_path_add_obstacle(
      Number(minVec3?.[0]) || 0, Number(minVec3?.[1]) || 0, Number(minVec3?.[2]) || 0,
      Number(maxVec3?.[0]) || 0, Number(maxVec3?.[1]) || 0, Number(maxVec3?.[2]) || 0
    );
  }

  pathEvalSeqAtTime(timeSec) {
    if (!this.initialized || typeof this.module._aion_path_eval_seq_json !== 'function') return null;
    return this._parseWasmJsonPtr(this.module._aion_path_eval_seq_json(Number(timeSec) || 0), null);
  }

  pathCheckLineOfSight(fromVec3, toVec3, stepSize = 0.5) {
    if (!this.initialized || typeof this.module._aion_path_check_los !== 'function') return true;
    return Boolean(
      this.module._aion_path_check_los(
        fromVec3[0], fromVec3[1], fromVec3[2],
        toVec3[0], toVec3[1], toVec3[2],
        Number(stepSize) || 0.5
      )
    );
  }

  pathFindDetour(startVec3, endVec3) {
    if (!this.initialized || typeof this.module._aion_path_find_detour_json !== 'function') return [];
    return this._parseWasmJsonPtr(
      this.module._aion_path_find_detour_json(startVec3[0], startVec3[1], startVec3[2], endVec3[0], endVec3[1], endVec3[2]),
      []
    ) || [];
  }

  chainReset() {
    if (this.initialized && typeof this.module._aion_chain_reset === 'function') this.module._aion_chain_reset();
  }

  chainAddEdge(preCategory, nextSkillId, nextName = '', reqLevel = 1, probPct = 100, timeWindowMs = 5000) {
    if (!this.initialized || !preCategory || typeof this.module._aion_chain_add_edge !== 'function') return false;
    return this._withCStr(String(preCategory), (pp) =>
      this._withCStr(String(nextName || ''), (np) =>
        Boolean(this.module._aion_chain_add_edge(pp, nextSkillId >>> 0, np, reqLevel >>> 0, probPct >>> 0, timeWindowMs >>> 0))
      )
    );
  }

  chainBuildFromCatalog() {
    if (!this.initialized || typeof this.module._aion_chain_build_from_catalog !== 'function') return 0;
    return this.module._aion_chain_build_from_catalog() >>> 0;
  }

  chainGetEdgeCount() {
    if (!this.initialized || typeof this.module._aion_chain_get_edge_count !== 'function') return 0;
    return this.module._aion_chain_get_edge_count() >>> 0;
  }

  chainQueryNext(triggerCatOrName, classId = 0, weaponType = 0) {
    if (!this.initialized || !triggerCatOrName || typeof this.module._aion_chain_query_next_json !== 'function') return [];
    return this._withCStr(String(triggerCatOrName), (tp) =>
      this._parseWasmJsonPtr(this.module._aion_chain_query_next_json(tp, classId >>> 0, weaponType >>> 0), [])
    ) || [];
  }

  clearWorldEntityMetaCache() {
    if (this._entityMetaCache) this._entityMetaCache.clear();
    this._entityMetaSpawnVersion = -1;
  }

  /**
   * Zero-copy view directly over WASM WasmEntitySnapshot[] (64B / 16 words per entity).
   * Callers must read synchronously before any WASM memory reallocation.
   */
  getWorldEntitySnapshotsView() {
    if (!this.initialized) {
      return { count: 0, stride: 64, wordsPerEntity: 16, baseWordOffset: 0, snapshotVersion: 0, spawnVersion: 0, u32: null, i32: null, f32: null };
    }
    const m = this.module;
    if (typeof m._aion_world_get_snapshots_ptr !== 'function') {
      return { count: 0, stride: 64, wordsPerEntity: 16, baseWordOffset: 0, snapshotVersion: 0, spawnVersion: 0, u32: null, i32: null, f32: null };
    }
    const count = m._aion_world_get_snapshot_count() | 0;
    const stride = (typeof m._aion_world_get_snapshot_stride === 'function' ? m._aion_world_get_snapshot_stride() : 64) | 0;
    const ptr = m._aion_world_get_snapshots_ptr() >>> 0;
    const snapshotVersion = typeof m._aion_world_get_snapshot_version === 'function' ? (m._aion_world_get_snapshot_version() >>> 0) : 0;
    const spawnVersion = typeof m._aion_world_get_spawn_version === 'function' ? (m._aion_world_get_spawn_version() >>> 0) : 0;
    const wordsPerEntity = (stride > 0 ? stride : 64) >>> 2;
    const buf = m.HEAPU8.buffer;
    const u32 = m.HEAPU32 && m.HEAPU32.buffer === buf ? m.HEAPU32 : new Uint32Array(buf);
    const i32 = m.HEAP32 && m.HEAP32.buffer === buf ? m.HEAP32 : new Int32Array(buf);
    const f32 = m.HEAPF32 && m.HEAPF32.buffer === buf ? m.HEAPF32 : new Float32Array(buf);
    return {
      count,
      stride: stride || 64,
      wordsPerEntity,
      baseWordOffset: ptr >>> 2,
      snapshotVersion,
      spawnVersion,
      u32,
      i32,
      f32
    };
  }

  getWorldEntityMeta(objectId, knownSpawnVersion = null) {
    if (!this.initialized) return null;
    const m = this.module;
    if (!this._entityMetaCache) this._entityMetaCache = new Map();
    const spawnVer = knownSpawnVersion !== null
      ? (knownSpawnVersion >>> 0)
      : (typeof m._aion_world_get_spawn_version === 'function' ? (m._aion_world_get_spawn_version() >>> 0) : 0);
    if (this._entityMetaSpawnVersion !== spawnVer) {
      this._entityMetaCache.clear();
      this._entityMetaSpawnVersion = spawnVer;
    }
    const id = objectId >>> 0;
    if (this._entityMetaCache.has(id)) {
      return this._entityMetaCache.get(id);
    }
    if (typeof m._aion_world_get_entity_meta_json !== 'function') return null;
    const meta = this._parseWasmJsonPtr(m._aion_world_get_entity_meta_json(id), null);
    if (meta) {
      this._entityMetaCache.set(id, meta);
    }
    return meta;
  }

  getWorldEntities() {
    if (!this.initialized) return { count: 0, entities: [] };
    const snap = this.getWorldEntitySnapshotsView();
    if (!snap.u32) {
      const m = this.module;
      const count = m._aion_world_get_entity_count();
      let entities = [];
      try {
        entities = JSON.parse(m.UTF8ToString(m._aion_world_get_entities_json()) || '[]');
      } catch {}
      return { count, entities };
    }
    if (snap.spawnVersion !== this._entityMetaSpawnVersion || snap.count === 0) {
      if (!this._entityMetaCache) this._entityMetaCache = new Map();
      if (snap.count === 0 || this._entityMetaSpawnVersion !== snap.spawnVersion) {
        this._entityMetaCache.clear();
        this._entityMetaSpawnVersion = snap.spawnVersion;
      }
    }
    const entities = new Array(snap.count);
    const { u32, i32, f32, baseWordOffset, wordsPerEntity } = snap;
    for (let i = 0; i < snap.count; i++) {
      const b = baseWordOffset + i * wordsPerEntity;
      const objectId = u32[b] >>> 0;
      const localEntityId = i32[b + 1] | 0;
      const templateId = u32[b + 2] >>> 0;
      const l10nId = u32[b + 3] >>> 0;
      const packedMeta = u32[b + 4] >>> 0;
      const packedState = u32[b + 5] >>> 0;
      const stateFlags = (packedState >>> 16) & 0xFF;
      const meta = this.getWorldEntityMeta(objectId, snap.spawnVersion) || {};
      const obj = {
        objectId,
        entityId: localEntityId,
        localEntityId,
        isNpc: (packedMeta & 1) !== 0,
        name: meta.name || '',
        templateId,
        l10nId,
        level: (packedState >>> 24) & 0xFF,
        race: (packedMeta >>> 1) & 0xF,
        classId: (packedMeta >>> 5) & 0xFF,
        gender: (packedMeta >>> 13) & 0x3,
        hpPct: (packedMeta >>> 15) & 0xFF,
        glideFlag: (packedMeta >>> 23) & 0xFF,
        x: f32[b + 6],
        y: f32[b + 7],
        z: f32[b + 8],
        heading: packedState & 0xFF,
        mask: (packedState >>> 8) & 0xFF,
        moveTypeMask: (packedState >>> 8) & 0xFF,
        stateFlags,
        isMoving: (stateFlags & 1) !== 0,
        destX: f32[b + 9],
        destY: f32[b + 10],
        destZ: f32[b + 11],
        vx: f32[b + 12],
        vy: f32[b + 13],
        vz: f32[b + 14],
        timestampMs: u32[b + 15] >>> 0,
        customDisplay: meta.customDisplay || 0,
        customDeny: meta.customDeny || 0,
        visibleItems: meta.visibleItems || []
      };
      if (meta.appearance) {
        obj.appearance = meta.appearance;
      }
      entities[i] = obj;
    }
    return { count: snap.count, entities };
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
          if (gp.toLowerCase().endsWith('.cga') && typeof this.loadCgaFromPakAsync === 'function') {
            const cga = await this.loadCgaFromPakAsync(gp, 0.01);
            if (cga && cga.ok) {
              loadedGeoms.set(gp, cga);
              continue;
            }
          }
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
          if (mesh.isCga && mesh.materialBundle) {
            matBundles.set(gp, mesh.materialBundle);
          } else {
            matBundles.set(gp, await this.loadMaterialBundleForMesh(mesh, null, allDds));
          }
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
            isCga: Boolean(mesh.isCga),
            animHandle: mesh.isCga ? (mesh.instanceHandle >>> 0) : 0,
            animDuration: mesh.isCga ? (mesh.duration || 1.0) : 0,
            bonePalette: mesh.isCga ? mesh.bonePalette : null,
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

    const visAreas = this._parseVisAreasFromMissionXml(missionXmlText);

    return {
      levelName,
      levelInfo,
      rawBrushScene: brushScene,
      rawObjectsScene: objectsScene,
      visAreas,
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

  _parseVisAreasFromMissionXml(missionXmlText) {
    if (!missionXmlText) return [];
    const out = [];
    for (const m of missionXmlText.matchAll(/<Object\b([^>]*Type="(?:VisArea|Portal)"[^>]*)>([\s\S]*?)<\/Object>/gi)) {
      const attrs = this._parseXmlAttrMap(m[1]);
      const type = String(attrs.Type || '');
      const height = Math.max(0.5, Number(attrs.Height) || 8.0);
      const pts = [];
      for (const pm of m[2].matchAll(/<Point\b([^>]+?)\/?>/gi)) {
        const pa = this._parseXmlAttrMap(pm[1]);
        const coords = (pa.Pos || '').split(',').map(Number);
        if (coords.length >= 3 && coords.every(Number.isFinite)) {
          pts.push([coords[0], coords[2], -coords[1]]);
        }
      }
      if (pts.length < 3) continue;
      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxZ = -Infinity;
      for (const p of pts) {
        if (p[0] < minX) minX = p[0];
        if (p[0] > maxX) maxX = p[0];
        if (p[1] < minY) minY = p[1];
        if (p[2] < minZ) minZ = p[2];
        if (p[2] > maxZ) maxZ = p[2];
      }
      const maxY = minY + height;
      const parseRgb = (str, fallback) => {
        const parts = String(str || '').split(',').map(Number);
        return (parts.length >= 3 && parts.every(Number.isFinite)) ? [parts[0], parts[1], parts[2]] : fallback;
      };
      out.push({
        name: attrs.Name || type,
        isPortal: /^Portal$/i.test(type),
        affectedBySun: attrs.AffectedBySun !== '0',
        skyOnly: attrs.SkyOnly === '1',
        hideEntitiesThroughPortals: attrs.HideEntitiesThroughPortals === '1',
        viewDistRatio: Number(attrs.ViewDistRatio) || 100,
        ambientColor: parseRgb(attrs.AmbientColor, [0.45, 0.45, 0.45]),
        dynAmbientColor: parseRgb(attrs.DynAmbientColor, [0, 0, 0]),
        height,
        minY,
        maxY,
        bounds: [minX, minY, minZ, maxX, maxY, maxZ],
        polygonXZ: pts.map((p) => [p[0], p[2]])
      });
    }
    return out;
  }
}
