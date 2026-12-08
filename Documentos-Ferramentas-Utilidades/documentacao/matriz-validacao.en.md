# Validation Matrix & Technical Evidence — AION WEB ENGINE

Portuguese version (canonical): [Versão em Português (PT-BR)](./matriz-validacao.md)

> [!CAUTION]
> **PERMANENT DIRECTIVE:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.

---

## 1. Verified Validation Targets (Release `1.2.9`)

| ID | Target | Command | Verified Scope |
| :--- | :--- | :--- | :--- |
| **`VAL-01`** | Node.js + CryEngine WASM + Security + Modularity Suite | `npm --prefix "Código Fonte - Aion Web Port" test` | Stages 1–8, WebGPU/PAK UI fidelity, XML UI, centralized VFX, public-release security hardening, and modularity guard (`280+` passing, `0` cycles, `0` files > `1,000` lines, `0` emojis) |
| **`VAL-02`** | Rust Launcher Unit Suite | `cargo test --manifest-path "Código Fonte - Aion Web Port\launcher\Cargo.toml"` | `.env` loader, CSPRNG secret generation, Cloudflare tunnel, graceful shutdown, multi-version detection (`14+` passing) |
| **`VAL-03`** | REA Binary Forensics | `rea` + Ghidra 12.1.4 | `STYPE_HOLE = 0x3Fu`, `CVisAreaManager`, `0x81` dialog stream (`0xed3d8`), `CryAnimation.dll` (`FUN_180012b80`, `FUN_180026d50`), and `Version.dll` |
| **`VAL-04`** | C++20 CryEngine WASM Build | `cmd /c "Código Fonte - Aion Web Port\engine\build_wasm.bat"` | Compiles `56` modular units across `engine/src/{core,graphics,animation,physics,data,media,net,exports}/` (`-O3 -flto -msimd128`, `MAXIMUM_MEMORY=2GB`, `374` exports -> `Compilação Final/frontend/wasm/`) |
| **`VAL-05`** | Unified Build & Publish Pipeline | `cmd /c "Código Fonte - Aion Web Port\build and publish.bat"` | Standalone `Compilação Final/` (`v1.2.9`), `149`-file JS syntax gate, recursive ESM gate (`js/app.js` + `admin/admin.js`), `ConfigManager.runAutomatedAudit('.')` (`0` findings), `release_manifest.json`, SHA-256 digests, and build report |
| **`VAL-06`** | Live Emulator Visual & Functional Parity (Lobby + Sanctum) | Standalone Host + Live Aion Classic 5.0 Emulator (`:2106`/`:7777`/`:10241`) + WebGPU Browser | Verified live with `0` console errors across Lobby Stages 0–4, Sanctum `lc1a` (`193 FPS` WebGPU at `1920x1080`), 3-row Quickbar, Target Info + ground runic ring, native tooltips with live comparison, Drag & Drop Inventory `[I]`, Profile `[P]` + Studio Portrait, Quests parchment `[J]`, Skills `[K]`, World Map `[M]`, and Game Menu `[O]`. |
| **`VAL-07`** | 12-Resolution Responsive Parity & Global Character/NPC Pipeline | `aaa_plus_xml_effects_char_parity.test.js` + `compare_visual_parity.mjs` + Live Browser QA | Verified `0` out-of-bounds and `0` collisions across all 7 Desktop resolutions (`1280x720..3840x2160` + Ultrawide) and 5 Mobile Portrait/Landscape resolutions (`360x640..915x412`, `201 FPS` WebGPU), native WASM loading of rigid helmets/earrings (`ok=1`), and objective SSIM/MAE comparison (`Game Menu MAE 17.34 / ΔLuma -1.6`). |
| **`VAL-08`** | Open Backlog & Honest Early-Stage Scope (< 40% Final Vision) | Ongoing Classic 5.0 roadmap + Phases 3–5 | Explicitly tracked open items: full MMORPG opcode/zone/instance breadth, physical Android `.apk` build (requires Android SDK), physical iOS Safari & Android hardware validation, Hi-Z occlusion culling, and Phase 4 modular multi-version expansion (Retail NA/EU, Classic EU). |
