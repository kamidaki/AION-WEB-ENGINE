# Validation Matrix & Technical Evidence — AION WEB ENGINE

English version: [Portuguese version](./matriz-validacao.md)

> [!CAUTION]
> **PERMANENT DIRECTIVE:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.

---

## 1. Verified Validation Targets

| ID | Target | Command | Scope |
| :--- | :--- | :--- | :--- |
| **`VAL-01`** | Node + CryEngine WASM Test Suite | `npm --prefix "Código Fonte - Aion Web Port" test` | End-to-end backend/frontend/WASM/protocol Stages 1–8 & governance checks |
| **`VAL-02`** | Rust Launcher Unit Suite | `cargo test --manifest-path "Código Fonte - Aion Web Port\launcher\Cargo.toml"` | `.env` loader, Cloudflare tunnel, graceful shutdown, multi-version detection |
| **`VAL-03`** | REA Binary Forensics | `rea` + Ghidra 12.1.4 | `STYPE_HOLE = 0x3Fu`, `CVisAreaManager`, `0x81` dialog stream (`0xed3d8`), `Version.dll` |
| **`VAL-04`** | C++20 CryEngine WASM Build | `cmd /c "Código Fonte - Aion Web Port\engine\build_wasm.bat"` | `-O3 -flto -msimd128`, `MAXIMUM_MEMORY=2GB`, `374` exports -> `Compilação Final/frontend/wasm/` |
| **`VAL-05`** | Unified Build & Publish Pipeline | `cmd /c "Código Fonte - Aion Web Port\build and publish.bat"` | Standalone `Compilação Final/` (`v1.2.7`), recursive frontend ESM graph gate (`js/wasm/` preserved), `release_manifest.json`, SHA-256 digests, and execution report |
| **`VAL-06`** | Real Browser Boot Verification (`Compilação Final/`) | Standalone `Compilação Final/backend/server.js` + Chromium/WebView | Full boot past `"INICIALIZANDO SUBSISTEMAS..."`, PAK Range 206 mount, and `UI_Login.xml` render with zero failed network requests or console errors |
