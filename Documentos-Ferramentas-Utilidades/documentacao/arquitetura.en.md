# System Architecture — AION WEB ENGINE

English version: [Portuguese version](./arquitetura.md)

> [!IMPORTANT]
> **PERMANENT ARCHITECTURAL DIRECTIVE:**  
> `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"` (never perform, consider, or design game frame streaming).  
> All C++20 CryEngine logic in WebAssembly, WebGPU / WebGL 2.0 rendering, Web Audio + ADPCM decoding, and Classic 5.0 packet cryptography run locally in the player's browser.

---

## 1. End-to-End Architecture Overview

```mermaid
flowchart TB
    subgraph Repo["Repository Layout AION-WEB-ENGINE"]
        SRC["Código Fonte - Aion Web Port/<br/>backend/, frontend/, engine/, launcher/, cloudflare/"]
        BIN["Compilação Final/<br/>Standalone Runtime (.exe, backend/, frontend/wasm/, node_modules/)"]
        DOC["Documentos-Ferramentas-Utilidades/<br/>documentacao/, diagramas/, testes/, ferramentas/, scripts/, pacotes/"]
    end

    subgraph Browser["Player Browser (URL-Only Access)"]
        SW["Service Worker (/sw.js)<br/>Static shell cache + direct Range pass-through for /api & /ws"]
        WASM["aion_cryengine.wasm<br/>PAK VFS, CGF/CHR/CAF/CGA, H32, CryPhysics, XML 0x80, HTML 0x81, AionNet"]
        RAL["RAL: WebGPUBackend / WebGL2Backend<br/>Native BCn Mips, CSM 2x2048, HDR MSAA 4x, Bloom, 64B GPU Skinning"]
        OPFS["OPFS / IndexedDB (AssetCache)<br/>.pak Slice Cache + ACLG v2 Catalogs"]
        SW --> WASM
        WASM <--> RAL
        WASM <--> OPFS
    end

    subgraph Host["Host Web Port (Authoritative)"]
        SRV["backend/server.js<br/>Immutable HTTP Range 206 + ETag 304 + Loopback Admin Guard"]
        VFS["ClientVfsService.js<br/>Read-only Host access to client .pak archives"]
        SESS["SessionManager.js + GeoIP + SecurityShield<br/>Isolated FIFO Sessions + Device Limits + WAF"]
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

- **[`Código Fonte - Aion Web Port/`](../../Código%20Fonte%20-%20Aion%20Web%20Port/)**: Pure source tree with zero compiled runtime executables or `.wasm` outputs, structured across **135 domain modules** (120 JS + 15 CSS), zero files exceeding 1,000 lines, and zero circular dependencies:
  - `backend/` (**27 JS modules**): Thin facade `server.js` backed by `runtime/` (`ServerState`, `TelemetryCollector`, `NetworkBootstrap`), `http/` (`HttpHelpers`, `SecurityMiddleware`, `StaticFileServer`), `routes/` (`AuthSessionRoutes`, `SetupConfigRoutes`, `UpdateRoutes`, `VfsByocRoutes`, `AdminRoutes`), `session/` (`QueueManager`, `AdminSessionOps`), `vfs/` (`ClientConfigParsers`, `PakDirectoryScanner`), `updater/` (`UpdateTransfer`), and core services (`ConfigManager`, `SessionManager`, `ClientVfsService`, `AionWsTcpProxy`, `SecurityShield`, `GeoIPService`, `ClientProfileDetector`, `AppDataManager`, `GitHubUpdater`, `Logger`).
  - `frontend/` (**93 JS modules + 15 CSS modules**): Facade entrypoints delegating to domain submodules across `js/app/`, `js/ral/{shaders,webgpu,webgl2}/`, `js/wasm/` (10 domain bridges), `js/scene/{subsystems,streaming}/` (including `CryPrtParser.js`), `js/net/protocol/`, `js/ui/{assets,pak,screens,hud,dialogs,mobile}/`, `css/modules/` (10 stylesheets, including `cry-lobby-modals.css`), and `admin/{modules,styles}/`.
  - `engine/` (**56 C/C++ domain units + 5 CMake modules**): Thin `CMakeLists.txt` + `cmake/` staging scripts + `src/{core,graphics,animation,physics,data,media,net,exports}/` with zero loose root files, zero >1,000-line units, and all `374` C WASM ABI exports preserved.
- **[`Compilação Final/`](../../Compilação%20Final/)**: Standalone deployable bundle containing `Aion Web Engine.exe`, `backend/`, `frontend/` (including compiled `frontend/wasm/aion_cryengine.wasm` & `.js`), production `node_modules/`, `.env.example`, `release_manifest.json`, and `SHA256SUMS`. Runs cleanly without depending on source or utility directories.
- **[`Documentos-Ferramentas-Utilidades/`](../../Documentos-Ferramentas-Utilidades/)**: Technical bilingual docs, visual assets/diagrams, automated tests (including `architecture_modularity.test.js`), extraction/packaging tools, and release packaging helpers.

---

## 3. Data Flow & Execution Model

- **Zero-Copy World State:** Entity snapshots (`WasmEntitySnapshot[]`, 64 bytes per entity) live directly inside `WebAssembly.Memory` for O(1) frame ingestion by `AionScene.js` without JSON serialization in the hot loop.
- **Authoritative Host VFS vs Dev BYOC:** BYOC applies exclusively to local development; in production (`HOST_VFS_AUTHORITATIVE=true`), remote setup APIs return `403 Forbidden`, host paths are masked, and remote browsers stream immutable byte ranges cached locally via OPFS/IndexedDB and `/sw.js`.
