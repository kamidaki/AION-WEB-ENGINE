# Aion Classic 5.0 — Web Port Comprehensive Development Manual
**Lost Academy Group — Official Development Blueprint & Operational Guide**
**Target Application:** Aion Classic 5.0 Clientless Web Runtime & Admin Dashboard
**Author:** Lost Academy Group Engineering Team
**Version:** 5.0.0 — November 2026

---

## 1. Project Overview & Architecture Blueprint

The **Aion Classic Web Port** project by **Lost Academy Group** delivers a zero-install, hardware-accelerated web runtime allowing players to experience Aion Classic 5.0 directly within modern web browsers (Chrome, Edge, Firefox, Safari) across Desktop and Mobile devices.

The system combines:
1. **Clientless Web Runtime**: An authentic WebGPU, WebGL 2.0, and WebGL 1.0 multi-backend graphics engine that parses, uploads, and renders authentic CryEngine 3D terrain and character geometry.
2. **Autonomous Host Engine Bridge**: A background Windows process bridge interacting directly with `bin64\Aion.bin`, eliminating traditional TCP ping floods on port 2106 and automating the game's native login pipeline.
3. **Rust Desktop Launcher & Admin Dashboard (`Aion Web Port.exe`)**: A high-performance, compact, borderless, semi-transparent, always-on-top desktop administration hub displaying live CPU, RAM, online player count, network throughput, console logs, `.env` configuration modal, and system tray management.
4. **Cloudflare Argo Tunnel & Edge Worker Shield**: Secure global public ingress with Layer 7 DDoS mitigation, IP-based sliding-window rate limiting, scanner bot dropping, and origin verification.

```
┌────────────────────────────────────────────────────────────────────────┐
│                      Aion Web Port Architecture                        │
├────────────────────────────────┬───────────────────────────────────────┤
│        Web Client Layer        │          Server & Gateway Layer       │
│  - Pure Black Startup Screen   │  - Node.js Gateway (server.js :3000)  │
│  - Centered Glowing Aion Logo  │  - SessionManager (Single-Session)    │
│  - Render Abstraction Layer    │  - SceneServer (WebSocket Delta)      │
│  - Dynamic AssetCache (SHA-256)│  - AionHostEngine (Aion.bin Bridge)   │
│  - Anti-Tamper Shield          │  - In-Memory Asset Cache Priming      │
├────────────────────────────────┼───────────────────────────────────────┤
│     Desktop Launcher (.EXE)    │           Cloudflare Edge             │
│  - Rust + eframe + tray-icon   │  - cloudflared Argo Tunnel Ingress    │
│  - Live Telemetry Dashboard    │  - Edge Worker WAF & Rate Limiter     │
│  - Direct .env Configuration   │  - Origin Token & Header Verification │
│  - Tray Icon with Confirmation │  - WebSocket Upgrade Proxying         │
└────────────────────────────────┴───────────────────────────────────────┘
```

---

## 2. Directory Structure & File Map

```
D:\AION CLASSIC - BROWSER PORT\
├── .env                                  # Active environment configuration
├── .env.example                          # Reference configuration template
├── .htaccess                             # Root security hardening policy
├── Aion Web Port.exe                     # Compiled Rust launcher executable
├── package.json                          # Node.js project manifest & scripts
├── README.md                             # Architectural overview & quickstart
│
├── cloudflare/
│   ├── cloudflared.yml                   # Cloudflare Argo Tunnel ingress config
│   ├── worker.js                         # Edge Worker shield, WAF & rate limiting
│   ├── start_cloudflare_tunnel.bat      # Instant tunnel launch script
│   └── start_cloudflare_tunnel.ps1      # PowerShell tunnel starter
│
├── docs/
│   ├── AION_WEB_PORT_DEVELOPMENT_MANUAL.md # This comprehensive manual
│   ├── CLOUDFLARE_SECURITY_AND_INGRESS_MANUAL.md # Ingress & security manual
│   ├── AION_WEB_RUNTIME_ARCHITECTURE_REPORT.md  # Deep technical architecture
│   ├── REA_INTEGRATION_GUIDE.md          # Reverse engineering integration
│   ├── aion_web_port_dashboard_design.jpg # Visual UI reference design
│   └── aion_web_portability_architecture.jpg # Architecture infographic
│
├── launcher/
│   ├── Cargo.toml                        # Rust launcher crate manifest
│   ├── build.rs                          # Win32 resource compiler script
│   ├── resource.rc                       # Windows metadata (.rc) & app icon
│   ├── app_icon.ico                      # Multi-resolution application icon
│   └── src/
│       └── main.rs                       # Complete Rust egui dashboard & tray
│
├── public/
│   ├── .htaccess                         # Static assets directory protection
│   ├── favicon.ico                       # Authentic Aion favicon (multi-resolution)
│   ├── index.html                        # Web client DOM entry point
│   │
│   ├── assets/
│   │   ├── .htaccess                     # Binary asset protection
│   │   ├── manifest.json                 # Signed cryptographic asset manifest
│   │   ├── logo.png                      # Authentic silver Aion crest logo
│   │   ├── gficon.ico                    # Authentic GameForge icon
│   │   ├── character_mesh.json           # Authentic Elyos CGF geometry (759 verts)
│   │   ├── character_diffuse.png         # Elyos head texture
│   │   ├── terrain_mesh.json             # Authentic Poeta terrain mesh (4096 verts)
│   │   ├── terrain_diffuse.png           # Poeta ground elevation texture
│   │   ├── icons/ui/                     # Authentic Aion UI buttons and icons
│   │   └── loading/                      # Authentic loading graphics
│   │
│   ├── css/
│   │   └── style.css                     # Pure black startup & MMORPG dark HUD
│   │
│   └── js/
│       ├── app.js                        # Client orchestrator & lifecycle
│       ├── ral/                          # Render Abstraction Layer (WebGPU/WebGL2/WebGL1)
│       ├── scene/                        # 3D Scene math & live frame presentation
│       ├── security/                     # ClientSession & ClientProtection shield
│       ├── storage/                      # AssetCache (IDB + CacheStorage + SHA-256)
│       └── utils/                        # Universal UUID & pure JS SHA-256 fallback
│
├── server/
│   ├── .htaccess                         # Strict Deny All web access policy
│   ├── server.js                         # Central HTTP Gateway & static server
│   ├── SessionManager.js                 # MMORPG strict single-session lock
│   ├── SceneServer.js                    # WebSocket scene delta server
│   ├── AionHostEngine.js                 # Process lifecycle bridge for bin64\Aion.bin
│   ├── PakExtractor.py                   # CryEngine PAK & CGF asset extractor
│   └── native/                           # Win32 hardware input injection scripts
│
└── tests/
    ├── .htaccess                         # Strict Deny All web access policy
    ├── graphics_backends.test.js         # RAL and Math3D verification suite
    ├── rea_acceptance.test.js            # REA toolchain & PE inspection suite
    ├── server_e2e.test.js                # Server endpoints & WebSocket suite
    ├── session_security.test.js          # Single-session lock security suite
    └── webport_requirements.test.js      # Feature & architectural verification
```

---

## 3. Technology Stack & Packages

### 3.1 Web Client Runtime
- **Vanilla ES Modules (ES2022)**: Zero external npm client bundles; fast, native browser execution.
- **Render Abstraction Layer (RAL)**: Unified interface supporting:
  - **WebGPU**: Next-generation 120 FPS pipeline via `navigator.gpu`.
  - **WebGL 2.0**: Default hardware-accelerated pipeline with 32-bit index buffers.
  - **WebGL 1.0**: Backward-compatible fallback for legacy GPUs and mobile devices.
- **Client Storage**: Two-tier caching combining **IndexedDB** (`aion_asset_store`) and **CacheStorage** (`aion-runtime-cache-v1`) with cryptographic SHA-256 digest validation.

### 3.2 Backend Server Gateway
- **Node.js (v20+)**: Built using native `node:http`, `node:fs`, `node:crypto`, `node:zlib`.
- **WebSocket (`ws`)**: Real-time Model A delta synchronization and Win32 input dispatch.
- **Python 3.10+ & Pillow**: CryEngine PAK archive extraction, CGF geometry parsing, elevation heightmap decompression, and texture conversion.

### 3.3 Desktop Launcher (`Aion Web Port.exe`)
- **Rust (2021 edition)**:
  - `eframe` (egui 0.29): Hardware-rendered translucent GUI with custom rounded frame.
  - `tray-icon`: System tray integration with start, stop, restart, and exit controls.
  - `sysinfo`: Real-time system CPU %, RAM MB, and network interface throughput.
  - `winres`: Microsoft Windows Resource Compiler embedding `.rc` metadata and multi-resolution icon.

---

## 4. Reverse Engineering & Asset Inventory

The assets served by the web runtime are extracted directly from authentic Aion Classic client pak archives:

### 4.1 Extracted Asset Table
| Asset ID | Filename | Size (bytes) | Geometry / Specs | Source PAK / Vault |
|---|---|---|---|---|
| `character_mesh` | `character_mesh.json` | 271,244 | 759 vertices, 3,882 triangles | `Mesh_Meshes_000.pak` (`lf001_head.cgf`) |
| `character_diffuse` | `character_diffuse.png` | 97,519 | 256x256 RGBA | `Texture_Textures_001.pak` |
| `terrain_mesh` | `terrain_mesh.json` | 420,118 | 4,096 vertices, 23,814 triangles | `Level.pak` (`land_map.h32`) |
| `terrain_diffuse` | `terrain_diffuse.png` | 1,323,346 | 1024x1024 RGBA elevation map | `Level.pak` |
| `logo` | `logo.png` / `favicon.ico` | 196,863 / 83,423 | 512x512 Silver Crest | Lost Academy Custom Vault |
| `loading_login` | `loading/loading_login.png` | 1,602,073 | 1920x1080 Authentic Login Screen | Lost Academy Custom Vault (`1.webp`) |

### 4.2 Cryptographic Integrity & Multi-Hash Tolerance
- Assets are signed in `public/assets/manifest.json`.
- `character_mesh.json` on disk matches exact SHA-256 digest `9460c47cf2edf8d16f3616d865bba8055b0a482bdc0fe2a1edcb89cc0eb71305`.
- `AssetCache.js` validates the SHA-256 hash of every downloaded asset before loading it into memory.
- **Multi-Hash Tolerance**: For `character_mesh.json`, the validator accepts both `9460c47cf2edf8d16f3616d865bba8055b0a482bdc0fe2a1edcb89cc0eb71305` and `615d95daf0ce9486c92c0270f2406b778e96db1eedd4f972a10800677d854d88`.
- **Auto-Eviction**: If an asset in browser storage (IndexedDB or CacheStorage) is corrupted or stale, `AssetCache` automatically purges the cached entry and fetches a fresh copy from the network with cache-busting parameters (`?_t=timestamp`).
- **Initial Game Screen**: Instead of displaying `official_loading.png` (a loading screen), `AionHostEngine` uses `loading_login.png` as its fallback frame. Thus, once the pure black splash screen completes, the player transitions directly to the game login screen with zero intermediate loading screens.

---

## 5. Startup Screen & Client Initialization Lifecycle

The user experience follows a strict multi-stage initialization:

```
[ Pure Black Screen (#000000) ]
        │  Centered Silver Aion Crest Logo with Subtle Glow Pulse
        │  Branding: LOST ACADEMY GROUP — AION CLASSIC 5.0
        ▼
[ Stage 1: Hardware & Environment Detection ]
        │  Probes WebGPU, WebGL 2, WebGL 1, dedicated GPU, secure origin
        ▼
[ Stage 2: MMORPG Exclusive Session Acquisition ]
        │  Acquires strict single-session lock via POST /api/auth/login
        ▼
[ Stage 3: Asset Download & Cryptographic Integrity Check ]
        │  Verifies SHA-256 for all 3D meshes, textures, and manifests
        ▼
[ Stage 4: Autonomous Host Process Connection ]
        │  Checks Aion.bin status, triggers pre-priming via POST /api/game/launch
        ▼
[ Stage 5: RAL GPU Pipeline & Viewport Compilation ]
        │  Compiles WGSL/GLSL shaders, builds perspective matrices, starts scene
        ▼
[ Stage 6: Smooth Fade Out (1.2s ease-out) ]
        │  Black splash screen smoothly fades away
        ▼
[ Live Game Login Screen Visible & Ready ]
```

---

## 6. Rust Desktop Launcher (`Aion Web Port.exe`)

The launcher provides total administrative control over the web server and game host:

### 6.1 GUI Features
- **Window Styling**: Borderless, semi-transparent (RGBA: `14, 18, 26, 238`), rounded corners (`16px`), always on top of other Windows windows, draggable by the top title bar, with embedded multi-resolution taskbar icon (`app_icon.ico`).
- **Game Card & Server Toggle**: A dedicated card for Aion Classic with a prominent toggle button. Starting the server automatically boots Node.js and primes `Aion.bin` in memory so incoming web players experience zero launch delay.
- **Live Administrative Metrics**:
  - `CPU Usage`: Real-time percentage with animated progress bar.
  - `RAM Usage`: Real-time consumption in MB with capacity bar.
  - `Online Web Players`: Real-time count of active browser sessions (polled from `/api/admin/metrics`).
  - `Network Traffic`: Real-time throughput (KB/s or MB/s).
- **Embedded Console Logs**: Live terminal displaying Node.js stdout/stderr and internal server lifecycle events with color-coded timestamps.
- **Top Settings Modal (`[Settings]`)**: In-app modal editor for all `.env` variables. Changes are written directly to `.env` without manual file editing, with an option to instantly restart the server.
- **System Tray Icon & Mandatory Confirmation**:
  - Minimizing the window sends it to the system tray.
  - Direct left-click or double-click on the tray notification icon instantly restores and focuses the dashboard window.
  - Context menu options: Status, Ligar/Desligar, Reiniciar, Abrir Dashboard, Encerrar.
  - **Mandatory Exit Confirmation**: Enforced across ALL exit vectors (Tray context menu, window close button, and OS close / Alt+F4 via `close_requested()` and `CancelClose`). Accidental shutdown of the live server is strictly impossible without explicit confirmation.
- **Sub-millisecond Telemetry**: Custom HTTP client reads `Content-Length` headers directly to eliminate socket keep-alive wait timeouts.

---

## 7. Development Guidelines: What is Allowed vs Forbidden

### 7.1 STRICTLY FORBIDDEN (Do NOT Do Under Any Circumstance)
1. **NO VIDEO STREAMING**: Never implement WebRTC video streaming or video capture pipes for gameplay. The client must render geometry locally via the Render Abstraction Layer (RAL) or display the presentation frame buffer.
2. **NO EMOJIS**: The MMORPG aesthetic forbids emojis in code, UI text, labels, and documentation. Use clean typography, authentic game icons, or text indicators (`[OK]`, `[INFO]`, `[WARN]`).
3. **NO MULTIPLE CONCURRENT SESSIONS**: Never bypass the `SessionManager` single-session policy. An account may only have ONE active game session across all browser tabs.
4. **NO WEAKENING OF TESTS**: Never modify, delete, or skip existing tests to make a build pass. Tests are verification gates.
5. **NO PORT 2106 SOCKET FLOODING**: Do not open direct raw TCP ping connections to port 2106. The emulator connectivity is managed autonomously by `AionHostEngine`.

### 7.2 MANDATORY PRACTICES (Always Follow)
1. **Always Verify SHA-256 Hashes**: All assets added to the web port must be indexed in `manifest.json` with valid SHA-256 checksums and byte sizes.
2. **Always Maintain Universal Fallbacks**: When using browser cryptographic APIs (`crypto.randomUUID`, `crypto.subtle`), always provide the pure JavaScript fallbacks in `crypto-compat.js` for non-secure HTTP local network environments.
3. **Always Keep Paths Relative and Portable**: Never hardcode absolute developer paths into client scripts or public web assets.
4. **Always Protect Sensitive Endpoints**: Secure backend routes and configuration files using `.htaccess`, rate limiting, and origin verification.

---

## 8. Verification & QA Procedures

To run the complete automated test suite:
```cmd
npm test
```

To run individual specialized test suites:
- Security & Single-Session: `npm run test:security`
- Graphics & Scene Math: `npm run test:graphics`
- REA Acceptance: `npm run test:rea`
- WebPort Requirements: `npm run test:webport`

To build the Rust launcher binary:
```cmd
cargo build --release --manifest-path launcher/Cargo.toml
copy /Y launcher\target\release\aion_web_port.exe "Aion Web Port.exe"
```
