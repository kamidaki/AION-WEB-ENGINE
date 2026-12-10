// frontend/js/wasm/WasmVfsBridge.js
// CryPak VFS mounting, HTTP Range (206) & File.slice() streaming, loose file overrides & PAK discovery.

export const wasmVfsMethods = {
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
        this._invalidateEntryIndex();
      }
      return { ok: Boolean(ok), totalEntries, mode: 'memory' };
    } finally {
      m._free(dataPtr);
    }
  },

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
      if (ok) this._invalidateEntryIndex();
      return { ok: Boolean(ok), bytes: bytes.byteLength };
    } finally {
      m._free(ptr);
    }
  },

  async loadClientConfig() {
    try {
      const platform = (typeof window !== 'undefined' && window.aionApp?.platformInfo) || null;
      const qs = new URLSearchParams();
      if (platform?.runtime) qs.set('platform', platform.runtime);
      if (platform?.preferMobileL10n) qs.set('lang', 'MOB');
      const query = qs.toString() ? `?${qs.toString()}` : '';
      const res = await fetch(`/api/vfs/config${query}`);
      if (!res.ok) return null;
      const cfg = await res.json();
      if (cfg && cfg.ok) {
        this.clientConfig = cfg;
        return cfg;
      }
    } catch { }
    return null;
  },

  async _fetchRangeBytes(url, start, end) {
    const res = await fetch(url, {
      headers: { Range: `bytes=${start}-${end}` },
      cache: 'no-store'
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
  },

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
      } catch { }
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
      this._invalidateEntryIndex();
    }
    return { ok: Boolean(ok), totalEntries: m._aion_pak_get_entry_count(), mode: 'stream-range' };
  },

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
      this._invalidateEntryIndex();
    }
    return { ok: Boolean(ok), totalEntries: m._aion_pak_get_entry_count(), mode: 'file-slice' };
  },

  isEntryCached(virtualPath) {
    if (!this.initialized || !this.module || !virtualPath) return false;
    return Boolean(this._withCStr(virtualPath, (p) => this.module._aion_pak_is_entry_cached(p)));
  },

  evictCachedEntry(virtualPath) {
    if (!this.initialized || !this.module || !virtualPath || typeof this.module._aion_pak_evict_entry !== 'function') {
      return false;
    }
    const key = String(virtualPath).toLowerCase();
    const hold = this._sharedEntryEvictHold?.get(key);
    if (hold) {
      hold.pendingEvict = true;
      hold.virtualPath = virtualPath;
      return true;
    }
    return Boolean(this._withCStr(virtualPath, (p) => this.module._aion_pak_evict_entry(p)));
  },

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
  },

  _touchSharedEntryHold(inflightKey, virtualPath, epoch) {
    if (!this._sharedEntryEvictHold) this._sharedEntryEvictHold = new Map();
    const prevHold = this._sharedEntryEvictHold.get(inflightKey);
    if (prevHold?.timer) clearTimeout(prevHold.timer);
    const hold = { pendingEvict: false, virtualPath, epoch, timer: null };
    hold.timer = setTimeout(() => {
      if (this._sharedEntryEvictHold?.get(inflightKey) !== hold) return;
      this._sharedEntryEvictHold.delete(inflightKey);
      if (hold.pendingEvict && hold.epoch === (this._vfsEpoch || 0) && !this._inFlightEntries?.has(inflightKey) && this.initialized && this.module?._aion_pak_evict_entry) {
        this._withCStr(hold.virtualPath, (p) => this.module._aion_pak_evict_entry(p));
      }
    }, 0);
    hold.timer?.unref?.();
    this._sharedEntryEvictHold.set(inflightKey, hold);
  },

  async ensureEntryAvailable(virtualPath) {
    if (!this.initialized || !virtualPath) return false;
    const m = this.module;
    const epoch = this._vfsEpoch || 0;
    const inflightKey = String(virtualPath).toLowerCase();
    const isCached = this._withCStr(virtualPath, (p) => m._aion_pak_is_entry_cached(p));
    if (isCached) {
      if (!this._cacheHitReaders) this._cacheHitReaders = new Map();
      const hits = (this._cacheHitReaders.get(inflightKey) || 0) + 1;
      this._cacheHitReaders.set(inflightKey, hits);
      if (hits === 1) {
        queueMicrotask(() => { this._cacheHitReaders?.delete(inflightKey); });
      }
      // Only defer eviction when another reader is concurrently sharing this cached slice in the same turn
      if (hits > 1 || this._sharedEntryEvictHold?.has(inflightKey)) {
        this._touchSharedEntryHold(inflightKey, virtualPath, epoch);
      }
      return true;
    }
    if (!this._inFlightEntries) this._inFlightEntries = new Map();
    const pending = this._inFlightEntries.get(inflightKey);
    if (pending) {
      pending.waiters++;
      return pending.promise;
    }
    const rec = { waiters: 1, promise: null };
    rec.promise = this._fetchAndCacheEntrySlice(virtualPath, m).then((ok) => {
      if (ok && epoch === (this._vfsEpoch || 0) && this._inFlightEntries?.get(inflightKey) === rec) {
        if (rec.waiters > 1 || this._sharedEntryEvictHold?.has(inflightKey)) {
          this._touchSharedEntryHold(inflightKey, virtualPath, epoch);
        } else {
          if (!this._cacheHitReaders) this._cacheHitReaders = new Map();
          this._cacheHitReaders.set(inflightKey, (this._cacheHitReaders.get(inflightKey) || 0) + 1);
          queueMicrotask(() => { this._cacheHitReaders?.delete(inflightKey); });
        }
      }
      return ok;
    }).finally(() => {
      if (this._inFlightEntries?.get(inflightKey) === rec) {
        this._inFlightEntries.delete(inflightKey);
      }
    });
    this._inFlightEntries.set(inflightKey, rec);
    return rec.promise;
  },

  async _fetchAndCacheEntrySlice(virtualPath, m) {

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
  },

  clearPaks() {
    if (!this.module) return;
    this.module._aion_pak_clear();
    this._vfsEpoch = (this._vfsEpoch || 0) + 1;
    this._inFlightEntries?.clear();
    this._cacheHitReaders?.clear();
    if (this._sharedEntryEvictHold) {
      for (const h of this._sharedEntryEvictHold.values()) {
        if (h?.timer) clearTimeout(h.timer);
      }
      this._sharedEntryEvictHold.clear();
    }
    this._cafResolveCache = null;
    this.mountedPaks = [];
    this.streamSources.clear();
    this._invalidateEntryIndex();
  },

  _invalidateEntryIndex() {
    this._entryIndexCache = null;
    if (this._missingLocateCache) this._missingLocateCache.clear();
  },

  _ensureEntryIndex() {
    if (!this.module) {
      return { count: 0, all: [], lowerSet: new Set(), byExt: new Map(), ddsByFull: new Map(), ddsByBase: new Map(), ddsList: [] };
    }
    const count = this.module._aion_pak_get_entry_count();
    if (this._entryIndexCache && this._entryIndexCache.count === count) {
      return this._entryIndexCache;
    }
    const all = new Array(count);
    const lowerSet = new Set();
    const byExt = new Map();
    const ddsByFull = new Map();
    const ddsByBase = new Map();
    const ddsList = [];
    for (let i = 0; i < count; i++) {
      const name = this.module.UTF8ToString(this.module._aion_pak_get_entry_name(i));
      all[i] = name;
      const low = name.toLowerCase();
      lowerSet.add(low);
      const dot = low.lastIndexOf('.');
      if (dot >= 0) {
        const ext = low.slice(dot);
        let bucket = byExt.get(ext);
        if (!bucket) { bucket = []; byExt.set(ext, bucket); }
        bucket.push(name);
        if (ext === '.dds') {
          if (!ddsByFull.has(low)) ddsByFull.set(low, name);
          const slash = low.lastIndexOf('/');
          const base = slash >= 0 ? low.slice(slash + 1) : low;
          if (base && !ddsByBase.has(base)) ddsByBase.set(base, name);
          ddsList.push({ orig: name, low, base });
        }
      }
    }
    this._entryIndexCache = { count, all, lowerSet, byExt, ddsByFull, ddsByBase, ddsList };
    return this._entryIndexCache;
  },

  listEntries(extFilter = null) {
    if (!this.module) return [];
    const idx = this._ensureEntryIndex();
    if (!extFilter) return idx.all.slice();
    const extLower = String(extFilter).toLowerCase();
    const exactBucket = idx.byExt.get(extLower);
    if (exactBucket) return exactBucket.slice();
    if (extLower.startsWith('.') && extLower.indexOf('.', 1) === -1) return [];
    return idx.all.filter((name) => name.toLowerCase().endsWith(extLower));
  },


  async readEntryBytesAsync(virtualPath) {
    if (!this.initialized || !virtualPath) return null;
    if (!(await this.ensureEntryAvailable(virtualPath))) return null;
    const m = this.module;
    const size = this._withCStr(virtualPath, (p) => m._aion_pak_read_entry(p));
    if (!size) return null;
    const ptr = m._aion_pak_get_entry_data_ptr();
    if (!ptr) return null;
    return new Uint8Array(m.HEAPU8.buffer, ptr, size).slice();
  },

  async discoverAndMountClientPaks(onProgress = () => { }, options = {}) {
    await this.init();

    const cfg = await this.loadClientConfig();
    const availLangs = Array.isArray(cfg?.l10nLanguages) ? cfg.l10nLanguages.map((l) => String(l).trim().toLowerCase()) : [];
    const reqLang = String(options.language || cfg?.activeLanguage || 'bra').trim().toLowerCase();
    const activeLang = (availLangs.length > 0 && !availLangs.includes(reqLang))
      ? String(cfg?.activeLanguage || availLangs[0] || reqLang).trim().toLowerCase()
      : reqLang;
    let mountedCount = 0;
    let availablePaks = [];
    const looseEntries = [];
    const bootScopes = [
      /^levels\/login\//i,
      /^data\/(ui|strings|fonts|material|skydome)\//i,
      /^sounds\/ui\//i,
      /^textures\/ui\/(ui|dialogs\/dialogs|skill_bg\/skill_bg)\.pak$/i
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
    const defaultUiClose = oggEntries.find((e) => /(?:^|\/)01close\.ogg$/i.test(e)) || defaultUiSound;
    const defaultUiHover = oggEntries.find((e) => /(?:^|\/)alert_rollover_a\.ogg$/i.test(e)) || null;
    const defaultUiError = oggEntries.find((e) => /(?:^|\/)alert_failed_a\.ogg$/i.test(e)) || defaultUiClose;
    const defaultUiInfo = oggEntries.find((e) => /(?:^|\/)alert_info_a\.ogg$/i.test(e)) || defaultUiSound;
    const defaultMusicTrack = oggEntries.find((e) => /login_bgm-main\.ogg$/i.test(e))
      || oggEntries.find((e) => /login_bgm-light\.ogg$/i.test(e))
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
      { key: 'chatDialog', pattern: /(?:^|\/)game\/chat_dialog\.xml$/i },
      { key: 'mobileHudProfile', pattern: /(?:^|\/)mobile\/mobile_hud_profile\.xml$/i },
      { key: 'mobileDialogRules', pattern: /(?:^|\/)mobile\/mobile_dialog_rules\.xml$/i },
      { key: 'mobileTouchRules', pattern: /(?:^|\/)mobile\/touch_rules\.xml$/i }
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
        uiClose: defaultUiClose,
        uiHover: defaultUiHover,
        uiError: defaultUiError,
        uiInfo: defaultUiInfo,
        musicTrack: defaultMusicTrack
      },
      luaInit
    };
  },

  async locateAndMountMissingPaks(virtualPaths = [], onProgress = null) {
    await this.init();
    const m = this.module;
    const idx = this._ensureEntryIndex();
    const exactEntries = idx.lowerSet;
    if (!this._missingLocateCache) this._missingLocateCache = new Set();
    const cleanWanted = [];
    const seenWanted = new Set();
    for (const raw of (Array.isArray(virtualPaths) ? virtualPaths : [])) {
      const clean = String(raw || '').trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
      if (!clean || seenWanted.has(clean) || this._missingLocateCache.has(clean)) continue;
      seenWanted.add(clean);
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
    } catch { }

    for (const reqPath of cleanWanted) {
      if (!matches[reqPath]) this._missingLocateCache.add(reqPath);
    }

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
        } catch { }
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
      } catch { }
    }
    return { mounted, matches };
  }

};
