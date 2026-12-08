// frontend/js/wasm/CryEngineWasmClient.js
// Native Browser CryEngine WebAssembly Runtime Facade
// Composes domain bridges: VFS, AssetDecoders, LevelSceneLoader, Animation, CharacterEntity, Physics, Media, Catalog & Net.

import {
  APPEARANCE_SLIDER_BYTE_MAP,
  rgbToAionColor,
  decodeCustomPresetDetailHex,
  serializeAppearance76,
  encodePasskey48,
  aionColorToRgb,
  aionAppearanceColorToRgb,
  aionDyeColorToRgb,
  sampleHeightFromTerrainMesh
} from './WasmAppearanceCodec.js';
import { wasmVfsMethods } from './WasmVfsBridge.js';
import { wasmAssetDecoderMethods } from './WasmAssetDecoders.js';
import { wasmLevelSceneMethods } from './WasmLevelSceneLoader.js';
import { wasmAnimationMethods } from './WasmAnimationBridge.js';
import { wasmCharacterEntityMethods } from './WasmCharacterEntityLoader.js';
import { wasmPhysicsMethods } from './WasmPhysicsBridge.js';
import { wasmMediaMethods } from './WasmMediaBridge.js';
import { wasmCatalogMethods } from './WasmCatalogBridge.js';
import { wasmNetMethods } from './WasmNetBridge.js';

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
      } catch { }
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
    } catch { }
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

  static APPEARANCE_SLIDER_BYTE_MAP = APPEARANCE_SLIDER_BYTE_MAP;
  static rgbToAionColor = rgbToAionColor;
  static decodeCustomPresetDetailHex = decodeCustomPresetDetailHex;
  static serializeAppearance76 = serializeAppearance76;
  static encodePasskey48 = encodePasskey48;
  static aionColorToRgb = aionColorToRgb;
  static aionAppearanceColorToRgb = aionAppearanceColorToRgb;
  static aionDyeColorToRgb = aionDyeColorToRgb;
  static sampleHeightFromTerrainMesh = sampleHeightFromTerrainMesh;
}

Object.assign(
  CryEngineWasmClient.prototype,
  wasmVfsMethods,
  wasmAssetDecoderMethods,
  wasmLevelSceneMethods,
  wasmAnimationMethods,
  wasmCharacterEntityMethods,
  wasmPhysicsMethods,
  wasmMediaMethods,
  wasmCatalogMethods,
  wasmNetMethods
);
