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
| **`VAL-05`** | Unified Build & Publish Pipeline | `cmd /c "Código Fonte - Aion Web Port\build and publish.bat"` | Standalone `Compilação Final/` (`v1.2.9`), `120`-file JS syntax gate, recursive ESM gate (`js/app.js` + `admin/admin.js`), `release_manifest.json`, SHA-256 digests, and build report |
| **`VAL-06`** | Live Emulator Visual & Functional Parity (Lobby + Sanctum Gate `lc1a` / `dc1a`) | Standalone Host + Live Aion Classic 5.0 Emulator (`:2106`/`:7777`/`:10241`) + WebGPU Browser (`1280x720`) | Side-by-side verified parity against `Aion0000.jpg` and `Aion0006.jpg`: localized Loading tips, 3D Login (`119 FPS`), EULA, Server Select, Sanctuary + Delete modal, 3-step Creator (`76B`), `lc1a` Sanctum Gate (`39–49 FPS` via O(1) VFS index, multi-layer SkyDome, CSM shadows, native BGM, dark-sapphire front Studio Portrait, O(1) `.dds` icons in Inventory `[I]` 9x3 + Profile `[P]` `Info` tab, 639m `NewMap` Radar, borderless chat above portrait, Target Frame + gold ring, Skills `[K]`, Quests `[J]`, Map `[M]`, Menu `[O]`) with `0` console errors and `0` failed HTTP requests (`50/50`). |
| **`VAL-07`** | Remaining Native Parity & Multiplatform Backlog (Next Phases) | Full `Version.dll` C++ source audit, live combat in `Poeta` / `Inggison` Dummy, native XML/`font/` fidelity, real `Fly Gauge` (`SM_FLY_TIME`), HUD conditional visibility, native Options/Fullscreen/input isolation, pre-boot compatibility gate, Discord Activity, `L10N/MOB` mobile & APK WebView | Explicitly tracked open gaps: full function-by-function `Version.dll` equivalence matrix, real `Fly Gauge` flight-time markers/drain, complete Profile sub-tabs (`Stigma`, `Rank`, `Title`, `Account`, `Detailed Attributes`), removal of floating external Settings/Fullscreen icons, strict keyboard/mouse focus isolation, systematic live combat & animation validation, pre-boot browser compatibility gate, Discord Activity adaptation, and dedicated `L10N/MOB` touch HUD + Android WebView container. |
