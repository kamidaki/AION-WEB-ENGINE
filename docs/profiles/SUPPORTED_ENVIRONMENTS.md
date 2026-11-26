# Supported Environments (Browser-Native Architecture)

See the canonical platform and validation specifications:
- [browser-platform.md](../browser-platform.md)
- [rendering-backends.md](../rendering-backends.md)
- [validation-matrix.md](../validation-matrix.md)

## Summary
- **Primary Client Execution:** Modern Desktop/Mobile browsers supporting **WebAssembly** + **WebGPU** (with **WebGL2** fallback), IndexedDB/CacheStorage, and Web Audio API.
- **Legacy Windows Server Host (`Aion.bin -webPort` + `aion_bridge.exe`):** `OBSOLETO` (superseded by native in-browser CryEngine WASM execution).
