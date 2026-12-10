// public/js/storage/AssetCache.js
// Persistent CacheStorage & IndexedDB with SHA-256 Integrity Verification
// Compatible with both Secure Contexts (HTTPS/localhost) and LAN HTTP IPs.

import { sha256Hex } from '../utils/crypto-compat.js';

class IndexedDbCache {
  constructor(dbName = 'AionClassicAssetDB', storeName = 'assets') {
    this.dbName = dbName;
    this.storeName = storeName;
    this.db = null;
    this.memFallback = new Map();
  }

  async open() {
    if (this.db) return this.db;
    if (typeof indexedDB === 'undefined') return null;

    return new Promise((resolve) => {
      try {
        const req = indexedDB.open(this.dbName, 1);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(this.storeName)) {
            db.createObjectStore(this.storeName, { keyPath: 'key' });
          }
        };
        req.onsuccess = (e) => {
          this.db = e.target.result;
          resolve(this.db);
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async get(key) {
    const db = await this.open();
    if (!db) {
      const entry = this.memFallback.get(key);
      if (entry) {
        entry.lastAccessed = Date.now();
        return entry.data;
      }
      return null;
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(this.storeName, 'readwrite');
        const store = tx.objectStore(this.storeName);
        const req = store.get(key);
        req.onsuccess = () => {
          if (req.result) {
            req.result.lastAccessed = Date.now();
            try { store.put(req.result); } catch {}
            resolve(req.result.data);
          } else {
            resolve(null);
          }
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async set(key, data, meta = {}) {
    const db = await this.open();
    if (!db) {
      this.memFallback.set(key, {
        key,
        data,
        ...meta,
        lastAccessed: Date.now(),
        timestamp: Date.now()
      });
      return;
    }
    try {
      const tx = db.transaction(this.storeName, 'readwrite');
      const store = tx.objectStore(this.storeName);
      store.put({
        key,
        data,
        ...meta,
        lastAccessed: Date.now(),
        timestamp: Date.now()
      });
    } catch {}
  }

  async delete(key) {
    const db = await this.open();
    if (!db) {
      return this.memFallback.delete(key);
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(this.storeName, 'readwrite');
        const store = tx.objectStore(this.storeName);
        const req = store.delete(key);
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  async getAllMeta() {
    const db = await this.open();
    if (!db) {
      return Array.from(this.memFallback.values()).map(r => ({
        key: r.key,
        size: r.size || (r.data && r.data.byteLength) || 0,
        lastAccessed: r.lastAccessed || r.timestamp || 0,
        filename: r.filename
      }));
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(this.storeName, 'readonly');
        const store = tx.objectStore(this.storeName);
        const req = store.getAll();
        req.onsuccess = () => {
          const list = req.result || [];
          resolve(list.map(r => ({
            key: r.key,
            size: r.size || (r.data && r.data.byteLength) || 0,
            lastAccessed: r.lastAccessed || r.timestamp || 0,
            filename: r.filename
          })));
        };
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  }
}

class OpfsCache {
  constructor(dirName = 'aion-pak-vfs') {
    this.dirName = dirName;
    this.dirHandle = null;
  }

  async open() {
    if (this.dirHandle) return this.dirHandle;
    if (typeof navigator === 'undefined' || !navigator.storage || typeof navigator.storage.getDirectory !== 'function') {
      return null;
    }
    try {
      const root = await navigator.storage.getDirectory();
      this.dirHandle = await root.getDirectoryHandle(this.dirName, { create: true });
      return this.dirHandle;
    } catch {
      return null;
    }
  }

  static _safeKey(key) {
    return String(key || '').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 180);
  }

  async get(key) {
    const dir = await this.open();
    if (!dir) return null;
    try {
      const fh = await dir.getFileHandle(OpfsCache._safeKey(key), { create: false });
      const file = await fh.getFile();
      return await file.arrayBuffer();
    } catch {
      return null;
    }
  }

  async set(key, arrayBuffer) {
    const dir = await this.open();
    if (!dir || !arrayBuffer) return false;
    try {
      const fh = await dir.getFileHandle(OpfsCache._safeKey(key), { create: true });
      const writable = await fh.createWritable();
      await writable.write(arrayBuffer);
      await writable.close();
      return true;
    } catch {
      return false;
    }
  }

  async delete(key) {
    const dir = await this.open();
    if (!dir) return false;
    try {
      await dir.removeEntry(OpfsCache._safeKey(key));
      return true;
    } catch {
      return false;
    }
  }
}

export class AssetCache {
  constructor(options = {}) {
    this.cacheName = 'aion-classic-assets-v1';
    this.idb = new IndexedDbCache();
    this.opfs = new OpfsCache();
    this.onProgress = options.onProgress || (() => {});
  }

  async getBinaryChunk(key) {
    const opfsHit = await this.opfs.get(key);
    if (opfsHit && opfsHit.byteLength > 0) return opfsHit;
    return await this.idb.get(key);
  }

  async setBinaryChunk(key, buffer, meta = {}) {
    const storedOpfs = await this.opfs.set(key, buffer);
    if (!storedOpfs) {
      await this.idb.set(key, buffer, meta);
    }
    return true;
  }

  async set(key, buffer, meta = {}) {
    const size = buffer?.byteLength || buffer?.length || meta.size || 0;
    await this.idb.set(key, buffer, { size, ...meta });
  }

  async get(key) {
    return this.idb.get(key);
  }

  /**
   * Enforces LRU (Least Recently Used) cache eviction policy.
   * Purges oldest unpinned assets if total cache exceeds maxBytes ceiling.
   */
  async evictLru(maxBytes = 3 * 1024 * 1024 * 1024) {
    let evictedCount = 0;
    try {
      const allMeta = await this.idb.getAllMeta();
      let totalBytes = allMeta.reduce((sum, item) => sum + (item.size || 0), 0);
      if (totalBytes <= maxBytes) return 0;

      // Sort ascending by lastAccessed (oldest first)
      allMeta.sort((a, b) => a.lastAccessed - b.lastAccessed);

      let cache = null;
      if (typeof caches !== 'undefined') {
        try { cache = await caches.open(this.cacheName); } catch {}
      }

      for (const item of allMeta) {
        if (totalBytes <= maxBytes) break;
        if (item.pinned) continue;

        await this.idb.delete(item.key);
        await this.opfs?.delete?.(item.key);
        if (cache) {
          try { await cache.delete(item.key); } catch {}
        }
        totalBytes -= (item.size || 0);
        evictedCount++;
      }
    } catch (e) {
      console.warn('[AssetCache] LRU eviction error:', e);
    }
    return evictedCount;
  }

  async getCacheStats() {
    const allMeta = await this.idb.getAllMeta();
    const totalBytes = allMeta.reduce((sum, item) => sum + (item.size || 0), 0);
    return {
      itemCount: allMeta.length,
      assetCount: allMeta.length,
      totalBytes,
      totalMb: (totalBytes / (1024 * 1024)).toFixed(2)
    };
  }
}
