// frontend/js/storage/AssetPreloadManager.js
// Prioritized 4-Tier Asset Preloading & Predictive Prefetch Scheduler.
// Enforces concurrency limits, in-flight deduplication, AbortController cancellation on zone changes,
// and persistent VFS/OPFS/IndexedDB cache reuse without blocking first frame or main gameplay loops.

export const PreloadTier = Object.freeze({
  BOOT_CRITICAL: 1,
  SHARED_WORLD: 2,
  CURRENT_ZONE: 3,
  PROXIMITY_PREDICTIVE: 4
});

function normalizeAssetPath(raw) {
  return String(raw || '').trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
}

export class AssetPreloadManager {
  constructor(options = {}) {
    this.wasm = options.wasmClient || null;
    this.assetCache = options.assetCache || null;
    this.maxConcurrent = Math.max(1, Math.min(16, Number(options.maxConcurrent) || 6));
    this.loader = typeof options.loader === 'function' ? options.loader : null;
    this.locateBatchSize = Math.max(1, Number(options.locateBatchSize) || 12);

    this._queue = []; // Array<PreloadTask>
    this._queuedByKey = new Map(); // normalizedPath -> PreloadTask
    this._inFlight = new Map(); // normalizedPath -> { task, controller, promise }
    this._completedKeys = new Set(); // normalizedPath cached/verified in current session
    this._scopeControllers = new Map(); // scope -> Set<AbortController>
    this._seq = 0;
    this._activeZone = null;
    this._pumpScheduled = false;
    this._disposed = false;

    this.stats = {
      queued: 0,
      inFlight: 0,
      completed: 0,
      failed: 0,
      cancelled: 0,
      cacheHits: 0,
      deduped: 0,
      activeZone: null
    };
  }

  _syncLiveCounts() {
    this.stats.queued = this._queue.length;
    this.stats.inFlight = this._inFlight.size;
    this.stats.activeZone = this._activeZone;
  }

  enqueue(pathOrSpec, options = {}) {
    if (this._disposed) return false;
    const isObj = pathOrSpec && typeof pathOrSpec === 'object';
    const rawPath = isObj ? (pathOrSpec.path || pathOrSpec.key) : pathOrSpec;
    const key = normalizeAssetPath(rawPath);
    if (!key) return false;

    const tier = Math.max(
      PreloadTier.BOOT_CRITICAL,
      Math.min(PreloadTier.PROXIMITY_PREDICTIVE, Number(isObj ? (pathOrSpec.tier ?? options.tier) : options.tier) || PreloadTier.SHARED_WORLD)
    );
    const score = Number.isFinite(Number(isObj ? (pathOrSpec.score ?? options.score) : options.score))
      ? Number(isObj ? (pathOrSpec.score ?? options.score) : options.score)
      : 0;
    const scope = String((isObj ? (pathOrSpec.scope ?? options.scope) : options.scope) || 'global');
    const customLoader = (isObj && typeof pathOrSpec.loader === 'function')
      ? pathOrSpec.loader
      : (typeof options.loader === 'function' ? options.loader : null);

    // Already warm in session or already cached inside WASM VFS memory
    if (!options.force && (this._completedKeys.has(key) || this.wasm?.isEntryCached?.(key))) {
      this._completedKeys.add(key);
      this.stats.cacheHits++;
      this._syncLiveCounts();
      return false;
    }

    // Deduplicate in-flight requests
    if (this._inFlight.has(key)) {
      this.stats.deduped++;
      this._syncLiveCounts();
      return false;
    }

    // Deduplicate queued requests — elevate priority if a higher-tier consumer requests it
    const existing = this._queuedByKey.get(key);
    if (existing) {
      this.stats.deduped++;
      if (tier < existing.tier || (tier === existing.tier && score < existing.score)) {
        existing.tier = tier;
        existing.score = score;
        existing.scope = scope;
        if (customLoader) existing.loader = customLoader;
        this._sortQueue();
      }
      this._syncLiveCounts();
      return false;
    }

    const task = {
      key,
      tier,
      score,
      scope,
      seq: ++this._seq,
      loader: customLoader,
      cancelled: false
    };
    this._queue.push(task);
    this._queuedByKey.set(key, task);
    this._sortQueue();
    this._syncLiveCounts();
    this._schedulePump();
    return true;
  }

  enqueueBatch(items = [], options = {}) {
    if (!Array.isArray(items) || items.length === 0 || this._disposed) return 0;
    let added = 0;
    for (let i = 0; i < items.length; i++) {
      if (this.enqueue(items[i], options)) added++;
    }
    return added;
  }

  scheduleBootCritical(paths = []) {
    const defaults = paths.length > 0 ? paths : [
      'textures/waterbump.dds',
      'textures/water_ripples.dds',
      'textures/default_cubemap.dds',
      'textures/ui/v5_common.dds',
      'textures/ui/v5_hud_radar.dds',
      'textures/ui/v3_hud_radar_wnd.dds'
    ];
    return this.enqueueBatch(defaults, { tier: PreloadTier.BOOT_CRITICAL, scope: 'boot' });
  }

  scheduleSharedWorld(paths = []) {
    const defaults = paths.length > 0 ? paths : [
      'textures/ui/v5_map_icons.dds',
      'textures/ui/v5_common_skill.dds'
    ];
    return this.enqueueBatch(defaults, { tier: PreloadTier.SHARED_WORLD, scope: 'shared' });
  }

  scheduleZoneAssets(levelName, paths = []) {
    const normLevel = normalizeAssetPath(levelName);
    if (!normLevel) return 0;
    if (this._activeZone && this._activeZone !== normLevel) {
      this.cancelZonePrefetch(this._activeZone);
    }
    this._activeZone = normLevel;
    const zoneDefaults = [
      `levels/${normLevel}/terrain/cover.ctc`,
      `levels/${normLevel}/terrain/land_map.h32`,
      `levels/${normLevel}/staticdeferredlights.lst`,
      `levels/${normLevel}/materials.xml`
    ];
    const combined = paths.length > 0 ? [...zoneDefaults, ...paths] : zoneDefaults;
    this._syncLiveCounts();
    return this.enqueueBatch(combined, { tier: PreloadTier.CURRENT_ZONE, scope: `zone:${normLevel}` });
  }

  scheduleProximityPrefetch(levelName, scoredItems = []) {
    const normLevel = normalizeAssetPath(levelName || this._activeZone);
    if (!normLevel || !Array.isArray(scoredItems) || scoredItems.length === 0) return 0;
    if (this._activeZone && this._activeZone !== normLevel) return 0;
    return this.enqueueBatch(
      scoredItems.map((it) => (typeof it === 'string'
        ? { path: it, score: 0 }
        : { path: it.path || it.geomPath, score: Number(it.score) || 0, loader: it.loader })),
      { tier: PreloadTier.PROXIMITY_PREDICTIVE, scope: `proximity:${normLevel}` }
    );
  }

  cancelScope(scope) {
    const targetScope = String(scope || '');
    if (!targetScope) return 0;
    let cancelledCount = 0;

    for (let i = this._queue.length - 1; i >= 0; i--) {
      const task = this._queue[i];
      if (task.scope === targetScope || task.scope.startsWith(`${targetScope}:`)) {
        task.cancelled = true;
        this._queuedByKey.delete(task.key);
        this._queue.splice(i, 1);
        this.stats.cancelled++;
        cancelledCount++;
      }
    }

    for (const [sc, controllers] of this._scopeControllers.entries()) {
      if (sc === targetScope || sc.startsWith(`${targetScope}:`)) {
        for (const ctrl of controllers) {
          try { ctrl.abort(); } catch {}
          cancelledCount++;
        }
        controllers.clear();
        this._scopeControllers.delete(sc);
      }
    }
    this._syncLiveCounts();
    return cancelledCount;
  }

  cancelZonePrefetch(levelName) {
    const normLevel = normalizeAssetPath(levelName || this._activeZone);
    if (!normLevel) return 0;
    const c1 = this.cancelScope(`zone:${normLevel}`);
    const c2 = this.cancelScope(`proximity:${normLevel}`);
    if (this._activeZone === normLevel) {
      this._activeZone = null;
      this._syncLiveCounts();
    }
    return c1 + c2;
  }

  _sortQueue() {
    if (this._queue.length <= 1) return;
    this._queue.sort((a, b) => (a.tier - b.tier) || (a.score - b.score) || (a.seq - b.seq));
  }

  _schedulePump() {
    if (this._pumpScheduled || this._disposed) return;
    this._pumpScheduled = true;
    const run = () => {
      this._pumpScheduled = false;
      this._pump();
    };
    const nextTier = this._queue[0]?.tier ?? PreloadTier.PROXIMITY_PREDICTIVE;
    if (nextTier >= PreloadTier.PROXIMITY_PREDICTIVE && typeof requestIdleCallback === 'function') {
      requestIdleCallback(run, { timeout: 120 });
    } else if (typeof queueMicrotask === 'function') {
      queueMicrotask(run);
    } else {
      setTimeout(run, 0);
    }
  }

  _registerScopeController(scope, controller) {
    let set = this._scopeControllers.get(scope);
    if (!set) {
      set = new Set();
      this._scopeControllers.set(scope, set);
    }
    set.add(controller);
  }

  _unregisterScopeController(scope, controller) {
    const set = this._scopeControllers.get(scope);
    if (!set) return;
    set.delete(controller);
    if (set.size === 0) this._scopeControllers.delete(scope);
  }

  _pump() {
    if (this._disposed) return;
    while (this._inFlight.size < this.maxConcurrent && this._queue.length > 0) {
      const task = this._queue.shift();
      if (!task) break;
      this._queuedByKey.delete(task.key);
      if (task.cancelled) continue;
      this._startTask(task);
    }
    this._syncLiveCounts();
  }

  _startTask(task) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : { signal: { aborted: false }, abort() { this.signal.aborted = true; } };
    this._registerScopeController(task.scope, controller);

    const runTask = async () => {
      try {
        if (controller.signal.aborted || this._disposed) {
          this.stats.cancelled++;
          return;
        }
        const activeLoader = task.loader || this.loader || this._defaultVfsLoader.bind(this);
        const ok = await activeLoader(task.key, {
          tier: task.tier,
          scope: task.scope,
          signal: controller.signal
        });
        if (controller.signal.aborted || this._disposed) {
          this.stats.cancelled++;
          return;
        }
        if (ok !== false) {
          this._completedKeys.add(task.key);
          this.stats.completed++;
        } else {
          this.stats.failed++;
        }
      } catch (err) {
        if (controller.signal.aborted || err?.name === 'AbortError') {
          this.stats.cancelled++;
        } else {
          this.stats.failed++;
        }
      } finally {
        this._unregisterScopeController(task.scope, controller);
        this._inFlight.delete(task.key);
        this._syncLiveCounts();
        if (this._queue.length > 0 && !this._disposed) {
          this._schedulePump();
        }
      }
    };

    const promise = runTask();
    this._inFlight.set(task.key, { task, controller, promise });
    this._syncLiveCounts();
  }

  async _defaultVfsLoader(virtualPath, { signal } = {}) {
    if (signal?.aborted || !this.wasm) return false;
    if (this.wasm.isEntryCached?.(virtualPath)) return true;
    await this.wasm.locateAndMountMissingPaks?.([virtualPath]);
    if (signal?.aborted) return false;
    if (typeof this.wasm.ensureEntryAvailable === 'function') {
      return Boolean(await this.wasm.ensureEntryAvailable(virtualPath));
    }
    return true;
  }

  async flushIdle() {
    while (this._queue.length > 0 || this._inFlight.size > 0) {
      if (this._queue.length > 0 && this._inFlight.size < this.maxConcurrent) {
        this._pump();
      }
      const pending = [...this._inFlight.values()].map((entry) => entry.promise);
      if (pending.length === 0) break;
      await Promise.allSettled(pending);
    }
  }

  getStats() {
    this._syncLiveCounts();
    return { ...this.stats };
  }

  dispose() {
    this._disposed = true;
    for (const task of this._queue) task.cancelled = true;
    this._queue.length = 0;
    this._queuedByKey.clear();
    for (const controllers of this._scopeControllers.values()) {
      for (const ctrl of controllers) {
        try { ctrl.abort(); } catch {}
      }
    }
    this._scopeControllers.clear();
    this._inFlight.clear();
    this._syncLiveCounts();
  }
}
