# System Architecture — AION WEB ENGINE

Portuguese version (canonical): [Versão em Português (PT-BR)](./arquitetura.md)

> [!IMPORTANT]
> **PERMANENT ARCHITECTURAL DIRECTIVE:**
> `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"` (never perform, consider, or design remote game video/frame streaming).
> All C++20 CryEngine logic in WebAssembly, WebGPU / WebGL 2.0 rendering, Web Audio + ADPCM decoding, and Aion Classic 5.0 packet cryptography run locally inside the player's browser.

---

## 1. End-to-End Architecture Overview

```mermaid
flowchart TB
    subgraph Repo["Repository Layout AION-WEB-ENGINE"]
        SRC["Código Fonte - Aion Web Port/<br/>backend/, frontend/, engine/, launcher/, cloudflare/, android-webview/"]
        BIN["Compilação Final/<br/>Standalone Runtime (.exe, backend/, frontend/wasm/, node_modules/)"]
        DOC["Documentos-Ferramentas-Utilidades/<br/>documentacao/, RoadMap/, diagramas/, testes/, ferramentas/, scripts/"]
    end

    subgraph Browser["Player Browser (URL-Only Access)"]
        SW["Service Worker (/sw.js v1.4.0)<br/>Static shell & XML UI cache + direct pass-through for /api & /ws"]
        WASM["aion_cryengine.wasm<br/>PAK VFS, CGF/CHR/CAF/CGA, H32, CryPhysics, XML 0x80, HTML 0x81, AionNet"]
        RAL["RAL: WebGPUBackend / WebGL2Backend + VisualEffectsManager<br/>Native BCn Mips, CSM 2x2048, HDR MSAA 4x, Bloom, 64B GPU Skinning"]
        OPFS["OPFS / IndexedDB (AssetCache)<br/>.pak Slice Cache + ACLG v2 Catalogs"]
        SW --> WASM
        WASM <--> RAL
        WASM <--> OPFS
    end

    subgraph Host["Host Web Port (Authoritative)"]
        SRV["backend/server.js<br/>Immutable HTTP Range 206 + ETag 304 + Hardened Admin & Anti-CSRF"]
        VFS["ClientVfsService.js<br/>Read-only Host access to client .pak archives"]
        SESS["SessionManager.js + GeoIP + SecurityShield<br/>Isolated FIFO Sessions + Device Limits + WAF + WS Upgrade Guard"]
        PROXY["AionWsTcpProxy.js (/ws/aion)<br/>Binary WebSocket-TCP relay for Login/Game/Chat"]
        SRV --> VFS
        SRV --> SESS
        SRV --> PROXY
    end

    Browser <==>|"HTTPS Range 206 / ETag"| Host
    Browser <==>|"WSS /ws/aion?target=login,game,chat"| PROXY
```

---

## 2. Repository Directory Boundaries & Modular Layout

- **[`Código Fonte - Aion Web Port/`](../../Código%20Fonte%20-%20Aion%20Web%20Port/)**: Pure source tree with zero compiled runtime executables or `.wasm` outputs, structured across **149 JS modules + 18 CSS modules + 6 XML UI definitions**, zero files exceeding `1,000` lines, and zero circular dependencies:
  - `backend/` (**27 JS modules**): Thin facade `server.js` backed by `runtime/` (`ServerState`, `TelemetryCollector`, `NetworkBootstrap`), `http/` (`HttpHelpers`, `SecurityMiddleware`, `StaticFileServer`), `routes/` (`AuthSessionRoutes`, `SetupConfigRoutes`, `UpdateRoutes`, `VfsByocRoutes`, `AdminRoutes`), `session/` (`QueueManager`, `AdminSessionOps`), `vfs/` (`ClientConfigParsers`, `PakDirectoryScanner`), `updater/` (`UpdateTransfer`), and core services (`ConfigManager`, `SessionManager`, `ClientVfsService`, `AionWsTcpProxy`, `SecurityShield`, `GeoIPService`, `ClientProfileDetector`, `AppDataManager`, `GitHubUpdater`, `Logger`).
  - `frontend/` (**122 JS modules + 18 CSS modules + 6 declarative XML UI files**): Facade entrypoints delegating to `js/app/`, `js/ral/{shaders,webgpu,webgl2}/`, `js/wasm/` (10 domain bridges), `js/scene/{subsystems,streaming}/`, `js/effects/` (`VisualEffectsCatalog.js`, `VisualEffectsManager.js`), `js/net/protocol/`, `ui/xml/` (`ui_manifest.xml`, `tokens.xml`, `components.xml`, `desktop_hud.xml`, `desktop_dialogs.xml`, `mobile_hud.xml`), `js/ui/{xml,assets,pak,screens,hud,dialogs,mobile}/`, `js/platform/`, `css/modules/`, `sw.js` (`v1.4.0`), and `admin/{modules,styles}/`.
  - `engine/` (**56 C/C++ domain units + 5 CMake modules**): Thin `CMakeLists.txt` + `cmake/` staging scripts + `src/{core,graphics,animation,physics,data,media,net,exports}/` with zero loose root files, zero > `1,000`-line units, rigid character slots + multi-mesh skinning + extra-bone remapping + negative-determinant winding fixes, and all `374` C WASM ABI exports preserved.
  - `launcher/`, `cloudflare/`, and `android-webview/`: Rust Desktop Manager (`Aion Web Engine.exe`), hardened Cloudflare Edge Worker Shield, and Phase 3 Kotlin/Gradle Android WebView container.
- **[`Compilação Final/`](../../Compilação%20Final/)**: Standalone deployable bundle containing `Aion Web Engine.exe`, `backend/`, `frontend/` (including compiled `frontend/wasm/aion_cryengine.wasm` & `.js`), production `node_modules/`, `.env.example`, `release_manifest.json`, and `SHA256SUMS`.
- **[`Documentos-Ferramentas-Utilidades/`](../../Documentos-Ferramentas-Utilidades/)**: Bilingual technical docs, `RoadMap/`, diagrams, automated tests (`architecture_modularity.test.js`, security & parity suites), tooling (`compare_visual_parity.mjs`, `build_l10n_mob.mjs`), and release helpers.

---

## 3. Data Flow & Execution Model

- **Zero-Copy World State:** Entity snapshots (`WasmEntitySnapshot[]`, 64 bytes per entity) live directly inside `WebAssembly.Memory` for O(1) frame ingestion by `AionScene.js` without JSON serialization in the hot loop.
- **Dev BYOC (Phase 1) vs Centralized Host VFS (Phase 2):** BYOC applies to early development; with `HOST_VFS_AUTHORITATIVE=true`, only the HOST accesses client files while remote browsers consume immutable byte ranges cached locally via OPFS/IndexedDB and `/sw.js`.
