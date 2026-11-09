# Development Manual — AION WEB ENGINE
## Compilation, Tri-Layer Architecture, and Test Verification Lifecycle

This document guides developers and technical contributors on the internal codebase structure, the strict separation between the three technological layers (Browser, Rust, and C++), and the official build pipeline.

---

## 1. Tri-Layer Modular System Structure

```text
AION-WEB-ENGINE/
├── launcher/                       # RUST & C++ LAYER (Launcher & Native Bridge)
│   ├── Cargo.toml                  # Cargo manifest defining aion_web_port and aion_bridge binaries
│   ├── build.rs                    # Compiles wic_jpeg.cpp via cc::Build and links ole32/windowscodecs
│   ├── resource.rc                 # Windows application icon and version metadata
│   └── src/
│       ├── main.rs                 # Native Desktop Launcher & Admin Control Center (egui / eframe)
│       ├── bridge_main.rs          # Native aion_bridge daemon (Job Object, SHM, WASAPI audio, input)
│       ├── client_profiles.rs      # Autonomous CryEngine client profile detection
│       ├── wic_jpeg.cpp            # C++ Core: WIC SIMD format converter (BGRA -> BGR 24bpp)
│       └── discord_webhook/        # Asynchronous security telemetry and event dispatcher
│
├── server/                         # ORCHESTRATION & INFRASTRUCTURE LAYER (Node.js)
│   ├── server.js                   # HTTP/HTTPS server, automatic port hunting (3000-3050), and routes
│   ├── AionHostEngine.js           # Aion.bin lifecycle management and aion_bridge invocation
│   ├── AppDataManager.js           # Strict AppData isolation (temp, logs, cache, state)
│   ├── ConfigManager.js            # Environment management (.env) with LRU cache and validation
│   ├── GeoIPService.js             # Geographic firewall (BR/LAN) and anti-spoofing defense
│   ├── GitHubUpdater.js            # Decoupled auto-update with SHA-256 manifest and rollback
│   ├── Logger.js                   # Structured security and operational audit logging
│   ├── SceneServer.js              # WebSocket server (/ws/scene), binary RPC, and delta sync
│   ├── SecurityShield.js           # Application WAF, sliding-window rate limiting, and sanitization
│   ├── SessionManager.js           # Multi-session governance, waiting queue, and safe disconnect
│   └── native/
│       └── aion_bridge.exe         # Compiled Rust/C++ native bridge binary
│
├── public/                         # BROWSER LAYER (Web Interface & Viewport)
│   ├── index.html                  # Main viewport with canvas and player HUD
│   ├── css/style.css               # Cinematic dark styling and responsive interface
│   ├── admin/                      # Web-based administrative dashboard (fallback to native GUI)
│   ├── assets/                     # Extracted 3D meshes, textures, and authentic manifests
│   └── js/
│       ├── app.js                  # Web client entry point and event orchestration
│       ├── net/                    # Connection monitor and automated jittered reconnection
│       ├── ral/                    # Render Abstraction Layer (WebGPU primary, WebGL2 fallback)
│       ├── scene/                  # AionScene (quad presentation, raycasting, and interpolation)
│       ├── security/               # Session governance and duplicate tab prevention
│       ├── storage/                # AssetCache backed by IndexedDB and CacheStorage
│       ├── ui/                     # Authentic cursor manager and mobile touchscreen controls
│       └── utils/                  # Universal cryptographic polyfills (UUID and SHA-256)
│
├── cloudflare/                     # EDGE INFRASTRUCTURE & TUNNELING
│   ├── worker.js                   # Cloudflare Edge Worker Shield (anti-bot, WAF, rate limit)
│   ├── cloudflared.yml             # Argo tunnel routing rules (HTTPS 443 without visible port)
│   └── start_cloudflare_tunnel.bat # Local tunnel initialization script
│
└── tests/                          # AUTOMATED TEST SUITE (107 TESTS)
    ├── aaa_engineering_directive.test.js
    ├── aaa_reconstruction.test.js
    ├── administrative_migration_and_security.test.js
    ├── botw_interaction_audit_suite.test.js
    ├── corrective_audit_suite.test.js
    ├── graphics_backends.test.js
    ├── rea_acceptance.test.js
    ├── server_e2e.test.js
    ├── session_security.test.js
    └── webport_requirements.test.js
```

---

## 2. Compiling Native Binaries (C++ & Rust)

The native infrastructure consists of two high-performance executables with strictly separated responsibilities:
1. `Aion Web Port.exe` (Rust): Autonomous administrative launcher, process governance, and operational GUI.
2. `aion_bridge.exe` (C++): Native game execution core, WIC SIMD graphics pipeline, kernel-space offscreen alignment, input injection, and shared memory synchronization with `version.dll`.

### 2.1 Compilation Prerequisites
- **MSVC C++ Build Tools:** Visual Studio 2022 C++ Build Tools (provides `cl.exe` and Windows 10/11 SDK to compile `server/native/aion_bridge.cpp` and `launcher/src/wic_jpeg.cpp`).
- **Rust Toolchain:** `rustc` 1.80+ and `cargo` installed (`rustup default stable-x86_64-pc-windows-msvc`).

### 2.2 Release Build Pipeline
Run in PowerShell from the repository root:

```powershell
# 1. Compile native C++ core (aion_bridge.exe)
.\scripts\build_cpp_bridge.bat

# 2. Compile Rust administrative launcher (Aion Web Port.exe)
cd launcher
cargo build --release --bin aion_web_port
cd ..

# 3. Synchronize primary executable to repository root
Copy-Item launcher\target\release\aion_web_port.exe "Aion Web Port.exe" -Force
Copy-Item launcher\target\release\aion_web_port.exe "dist\Aion Web Port.exe" -Force
```

### 2.3 Automated Release Packaging
To build and package the full distribution package in a single command:

```powershell
node scripts/build_release.js
```

The script compiles the C++ native core via `scripts/build_cpp_bridge.bat`, builds the Rust launcher via `cargo build --release`, computes SHA-256 digests, and generates the distribution zip package in `dist/`.

---

## 3. Automated Test Suite Execution

Technical conformity is verified by 10 automated test suites covering 107 rigorous checks:

```powershell
# Complete test suite execution
npm test
```

Expected output confirms 100% success with zero failed or skipped tests:
```text
[INFO] tests 107
[INFO] suites 5
[INFO] pass 107
[INFO] fail 0
[INFO] cancelled 0
[INFO] skipped 0
[INFO] todo 0
```

### 3.1 Executing Specific Suites:
- **AAA+ Engineering Directive:** `node --test tests/aaa_engineering_directive.test.js`
- **Session Security:** `npm run test:security`
- **Graphics Backends (WebGPU/WebGL2):** `npm run test:graphics`
- **REA Acceptance & Verification:** `npm run test:rea`
- **WebPort Architectural Requirements:** `npm run test:webport`
- **Administrative Centralization & Cloudflare:** `node --test tests/administrative_migration_and_security.test.js`
- **Rust Launcher Unit Tests:** `cargo test --manifest-path launcher/Cargo.toml`
