# Validation Matrix & Technical Evidence — AION WEB ENGINE

English version: [Portuguese version](./matriz-validacao.md)

> [!CAUTION]
> **PERMANENT DIRECTIVE:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.

---

## 1. Verified Validation Targets

| ID | Target | Command | Scope |
| :--- | :--- | :--- | :--- |
| **`VAL-01`** | Node + CryEngine WASM + Modularity Suite | `npm --prefix "Código Fonte - Aion Web Port" test` | Full Stages 1–8, WebGPU/PAK UI fidelity, and backend/frontend/engine modularity guard (`247/247` passing, 0 cycles, 0 files > 1,000 L) |
| **`VAL-02`** | Rust Launcher Unit Suite | `cargo test --manifest-path "Código Fonte - Aion Web Port\launcher\Cargo.toml"` | `.env` loader, Cloudflare tunnel, graceful shutdown, multi-version detection (`14/14` passing) |
| **`VAL-03`** | REA Binary Forensics | `rea` + Ghidra 12.1.4 | `STYPE_HOLE = 0x3Fu`, `CVisAreaManager`, `0x81` dialog stream (`0xed3d8`), `Version.dll` |
| **`VAL-04`** | C++20 CryEngine WASM Build | `cmd /c "Código Fonte - Aion Web Port\engine\build_wasm.bat"` | Compiles `56` modular units in `engine/src/{core,graphics,animation,physics,data,media,net,exports}/` (`-O3 -flto -msimd128`, `MAXIMUM_MEMORY=2GB`, `374` exports -> `Compilação Final/frontend/wasm/`) |
| **`VAL-05`** | Unified Build & Publish Pipeline | `cmd /c "Código Fonte - Aion Web Port\build and publish.bat"` | Standalone `Compilação Final/` (`v1.2.8`), `119`-file JS syntax gate, `91`-module recursive ESM gate (`js/app.js` + `admin/admin.js`), `release_manifest.json`, SHA-256 digests, and build report |
| **`VAL-06`** | Real Browser Boot Verification (`Compilação Final/`) | Standalone `Compilação Final/backend/server.js` + Headless Chrome (`WebGPU`, `WebGL2`, `/admin`) | `30/30` HTTP 200 endpoints, WebGPU & WebGL2 runtime boot, PAK mount, and all 9 `/admin` tabs with zero console, page, or network errors |
