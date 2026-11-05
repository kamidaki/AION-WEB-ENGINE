# Multi-Version Architecture — AION WEB ENGINE

<p align="center">
  <a href="../../development/ARCHITECTURE.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Default" /></a>
  <a href="./ARCHITECTURE.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Runtime-WebAssembly_MVP_%2B_SIMD-654FF0?style=flat-square&logo=webassembly&logoColor=white" alt="WebAssembly" />
  <img src="https://img.shields.io/badge/Graphics-WebGL_2.0_(GLSL_ES_3.00)-990000?style=flat-square&logo=webgl&logoColor=white" alt="WebGL 2.0" />
  <img src="https://img.shields.io/badge/Gateway-Node.js_Multi--Instance-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js" />
  <img src="https://img.shields.io/badge/Host_GUI-Rust_Win32_%2F_GDI%2B-000000?style=flat-square&logo=rust&logoColor=white" alt="Rust" />
</p>

<p align="center">
  <img src="../../../assets/svg/pipeline-flow.svg" alt="Animated Architectural Pipeline" width="100%" />
</p>

> [!IMPORTANT]
> **MULTI-INSTANCE ISOLATION & 100% PURE GAME VIEWPORT:**  
> The **AION WEB ENGINE** architecture strictly decouples the operator's management dashboard (`Aion Cloud Manager` in Rust Win32) from the WebGL 2.0 viewport delivered to players (`web/index.html`). Each registered client version runs inside an isolated OS worker process with its own port, cache manifest, and TCP bridge.

<p align="center">
  <img src="../../../assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. End-to-End Platform Topology

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc', 'primaryBorderColor': '#38bdf8', 'lineColor': '#38bdf8'}}}%%
flowchart TB
    subgraph Clients["WEB CLIENT LAYER (CONCURRENT BROWSER SESSIONS)"]
        B1["Browser Session #1<br/>&lt;canvas id='aion-viewport'&gt; + IndexedDB"]
        B2["Browser Session #N<br/>&lt;canvas id='aion-viewport'&gt; + IndexedDB"]
    end

    subgraph Edge["CENTRAL ROUTING & GATEWAY LAYER (:8080)"]
        GW["server/cloud_server.js (--mode gateway)<br/>HTTP 206 Range Router + WebSocket Upgrade"]
        IM["server/instance_manager.js<br/>Lifecycle & Health Orchestrator"]
        CL["server/config_loader.js<br/>Centralized aioncloud.properties Loader"]
        GW <--> IM
        IM --> CL
    end

    subgraph Workers["VERSION-ISOLATED WORKER LAYER"]
        W50["Worker #1 (:18081)<br/>classic-5.0-eu (BROWSER_READY)"]
        WPTS["Worker #2 (:18084)<br/>classic-5.0-eu-pts (BROWSER_READY)"]
        W48["Profile classic-4.8<br/>(NOT_BROWSER_READY — Blocked)"]
    end

    subgraph Native["LOCAL CLIENT ASSETS & EMULATOR LAYER"]
        PAK["Read-Only Virtual .pak Streamer<br/>(SHA-256 Verified IndexedDB Cache)"]
        EMU["Aion Classic 5.0 Emulator<br/>LoginServer :2106 | GameServer :7777"]
    end

    B1 <==>|"HTTP 206 + Binary WS"| GW
    B2 <==>|"HTTP 206 + Binary WS"| GW
    GW <==>|"/aion/classic-5.0-eu/*"| W50
    GW <==>|"/aion/classic-5.0-eu-pts/*"| WPTS
    GW -.->|"Honest HTTP 503"| W48
    W50 --> PAK
    W50 <==>|"Per-Session Independent TCP Bridge"| EMU
```

---

## 2. Startup & On-Demand `.pak` / `.wasm` Streaming Sequence

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc', 'primaryBorderColor': '#10b981', 'lineColor': '#38bdf8'}}}%%
sequenceDiagram
    autonumber
    actor Player as Player Browser
    participant SW as Service Worker + IndexedDB
    participant GW as Cloud Gateway (:8080)
    participant WK as Isolated Worker (:18081)
    participant Emu as LoginServer (:2106)

    Player->>GW: GET /aion/classic-5.0-eu/ (Loads index.html + runtime.js)
    GW->>WK: Proxies request to active instance worker
    WK-->>Player: Returns Pure Viewport + COOP/COEP Headers
    Player->>SW: Requests aion_engine.wasm + 7 .dds Textures + 6 .cgf Meshes
    alt Assets already verified in IndexedDB (Cache Hit)
        SW-->>Player: Serves immediately after SHA-256 validation
    else Cache Miss or Hash Mismatch
        SW->>WK: GET /api/pak-entry (HTTP 206 Partial Content)
        WK-->>SW: In-memory extracted binary stream (Zero disk mutation)
        SW->>SW: Computes SHA-256 and persists in IndexedDB
        SW-->>Player: Delivers verified buffer to WebGL 2.0
    end
    Player->>Player: Renders Native 3D Login Scene (60 FPS)
    Player->>WK: Connects Binary WebSocket (/ws/network)
    alt Emulator Online (:2106 Active)
        WK->>Emu: Opens dedicated per-session TCP socket
        Emu-->>WK: Sends Init packet (XOR Key / RSA)
        WK-->>Player: Relays binary frame to aion_engine.wasm
    else Emulator Offline (:2106 Unreachable)
        WK-->>Player: Signals offline state without interrupting 3D scene
        Player->>Player: Displays Native S3D Modal when user submits login
    end
```

---

## 3. Module Responsibilities Across Layers

| Module / Directory | Language | Architectural Responsibility |
| :--- | :---: | :--- |
| [`aioncloud.properties`](../../../aioncloud.properties) | `INI` | Single source of configuration with zero hardcoded paths or credentials. |
| [`server/config_loader.js`](../../../server/config_loader.js) | `Node.js` | Parses `aioncloud.properties`, resolves `${ENV:...}` placeholders, and exposes typed settings. |
| [`server/client_inspector.js`](../../../server/client_inspector.js) | `Node.js` | Read-only static inspection of `PE32+` (`bin64`) headers, `SHA-256` fingerprinting, and Wasm readiness grading. |
| [`server/instance_manager.js`](../../../server/instance_manager.js) | `Node.js` | Orchestrates worker processes, dynamic ports, health telemetry, and automated recovery. |
| [`server/cloud_server.js`](../../../server/cloud_server.js) | `Node.js` | Operates as the central Gateway (`--mode gateway`) or per-instance Worker (`--mode worker`). |
| [`src/wasm_engine/`](../../../src/wasm_engine/) | `C++17` | Unified entry point for all 12 engine subsystems compiled into `web/wasm/aion_engine.wasm`. |
| [`web/runtime.js`](../../../web/runtime.js) | `JavaScript` | WebAssembly loader, WebGL 2.0 renderer (`.dds` S3TC + `.cgf`), positional audio, and WebSocket bridge. |
| [`manager/src/main.rs`](../../../manager/src/main.rs) | `Rust` | Native Win32/GDI+ desktop dashboard (`Aion Game Cloud.exe`) with telemetry and System Tray integration. |

---

## 4. Architecture Decision Record (ADR) — Pure Browser Runtime & In-Browser Execution

### ADR-001: Deactivation of Remote Cloud Gaming / Streaming and Decommissioning of Option B
- **Context**: Preliminary experiments evaluated a native bridge ("Option B") communicating with `Aion.bin` on the host machine.
- **Architectural Invariant**: "Option B" and any runtime reliance on the Win64 desktop executable `Aion.bin` are **formally decommissioned for the player**. The game executes 100% locally inside modern web browsers with zero desktop launcher or installation requirements.
- **Outcome**: The compiled WebAssembly engine (`aion_engine.wasm`) is the **sole client execution authority** in the browser, processing on the local CPU and rendering on the local GPU.

### ADR-002: Reconstructed CryEngine Subsystems & WebAssembly Runtime Matrix
1. **Low-Level Win32 / POSIX Compatibility Layer (`src/wasm_engine/win32_compat/`)**:
   - Clean emulation of fundamental headers (`windows.h`, `dinput.h`, `winsock2.h`, `tchar.h`, `mmsystem.h`) without desktop OS privilege leakage.
2. **Execution of All 12 CryEngine Subsystems in WebAssembly (`aion_engine.wasm`)**:
   - `CrySystem`, `XRenderD3D9 (WebGL2/WebGPU bridge)`, `Cry3DEngine`, `CryPhysics`, `CryEntitySystem`, `CryAnimation`, `CrySoundSystem (WebAudio)`, `CryFont`, `CryInput`, `CryMovie`, `CryScriptSystem (Lua 5.0)`, and `Game (Aion client logic)`.
3. **Hardware-Accelerated Rendering (120 FPS)**:
   - Dedicated WebGL 2.0 context (`high-performance`), hardware DDS texture decompression (S3TC DXT1/DXT3/DXT5), VRAM-resident VAO/VBOs, and dynamic level-of-detail (LOD).

### ADR-003: Network Transport & Persistent Storage Pipeline
1. **Authoritative Network Gateway**:
   - WebSockets binary frames (`/ws/network`) mapped transparently to `LoginServer (:2106)` and `GameServer (:7777)` TCP sockets, upholding 100% server authority and original cryptographic handshakes.
2. **Persistent Storage (Zero Redownload)**:
   - `IndexedDB` for SHA-256 validated meshes, terrain `.h32`, and UI ASTs; `CacheStorage` for versioned runtime assets; `OPFS` for high-throughput zone streaming.
