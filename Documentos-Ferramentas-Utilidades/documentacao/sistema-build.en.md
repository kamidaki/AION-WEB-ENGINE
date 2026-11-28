# Build System, WASM Compilation & Publishing — AION WEB ENGINE

English version: [Portuguese version](./sistema-build.md)

---

## 1. Official Pipeline (`build and publish.bat`)

The unified repository build entrypoint is [`Código Fonte - Aion Web Port/build and publish.bat`](../../Código%20Fonte%20-%20Aion%20Web%20Port/build%20and%20publish.bat). Using relative paths rooted automatically at the repository root, it validates prerequisites, compiles WASM and Rust targets, runs all tests, halts immediately on failure, promotes clean standalone artifacts into [`Compilação Final/`](../../Compilação%20Final/), generates SHA-256 manifests and release ZIPs, and writes a technical build report into [`Documentos-Ferramentas-Utilidades/relatorios/`](../relatorios/).

---

## 2. Verified Sub-Builds

- **C++20 WebAssembly Engine (`engine/build_wasm.bat`):** Modular `CMakeLists.txt` + `5` scripts under `engine/cmake/` compiling `56` domain units across `engine/src/{core,graphics,animation,physics,data,media,net,exports}/` with Ninja + Emscripten (`-O3 -flto -msimd128`, `MAXIMUM_MEMORY=2GB`, `374` exported C entrypoints in `exported_functions.json`), outputting directly via `AION_WASM_OUTPUT_DIR` into `Compilação Final/frontend/wasm/` so source folders stay free of compiled outputs.
- **Rust Desktop Launcher (`launcher/Cargo.toml` v1.2.8):** Compiles `aion_web_engine.exe` with `build.rs`/`resource.rc` embedding the original `app_icon.ico`, `logo.png`, `hero_card_backdrop.png`, UI icons, and PE VersionInfo (`CompanyName = "Lost Academy Group"`, `ProductVersion = "1.2.8.0"`), published as `Compilação Final/Aion Web Engine.exe`.
- **Node.js Backend, Modular ES6 Frontend & Staging ESM Gate:** Validates syntax across all `119` JS files in `backend/` and `frontend/` (including `frontend/js/wasm/*.js`, skipping only `node_modules/` and compiled `frontend/wasm/`), uses qualified `robocopy /XD "%SRC_ROOT%\frontend\wasm"` so `frontend/js/wasm/` is preserved verbatim inside `Compilação Final/frontend/`, verifies the full recursive ESM import graph from both `js/app.js` and `admin/admin.js` (`91` modules) prior to atomic promotion, bumps Service Worker cache `aion-web-engine-static-v1.2.8`, and ships with production-only dependencies (`npm ci --omit=dev`).
