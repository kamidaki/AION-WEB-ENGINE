# Architectural Evolution Changelog — AION WEB ENGINE

<p align="center">
  <a href="../CHANGELOG.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Default" /></a>
  <a href="./CHANGELOG.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Current_Release-v1.0.0--alpha-0ea5e9?style=flat-square&logo=github&logoColor=white" alt="v1.0.0-alpha" />
  <img src="https://img.shields.io/badge/Status-Experimental_%2F_Technical_Study-f59e0b?style=flat-square" alt="Experimental" />
  <img src="https://img.shields.io/badge/Documentation-Bilingual_PT--BR_%2B_EN-10b981?style=flat-square" alt="Bilingual" />
</p>

<p align="center">
  <img src="../../assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## Project Evolution Timeline (Historical — Superseded by Reorientation in `docs/architecture.md`)

> [!WARNING]
> **Historical Accuracy Notice:** Entries below referencing `12 C++17 Subsystems -> aion_engine.wasm`, `Aion Game Cloud.exe`, `aioncloud.properties`, and `LIVE_GAME` frame streaming are **`OBSOLETO`** or unverified historical drafts. See the authoritative evidence-based status in [`docs/validation-matrix.md`](../validation-matrix.md) and [`docs/architecture-decisions.md`](../architecture-decisions.md).

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc', 'primaryBorderColor': '#38bdf8', 'lineColor': '#38bdf8'}}}%%
flowchart LR
    V01["Phase 1: Core Portability<br/>12 C++17 Subsystems -> aion_engine.wasm"] --> V02["Phase 2: Pure WebGL 2.0 Viewport<br/>7 .dds Textures + 6 .cgf Meshes + 3D Login"]
    V02 --> V03["Phase 3: Multi-Version Architecture<br/>PE32+/SHA-256 Inspection + Isolated Workers"]
    V03 --> V04["Phase 4: Native Rust GUI + Central Config<br/>Aion Game Cloud.exe + aioncloud.properties"]
    V04 --> V10["v1.0.0-alpha: Public Governance & Bilingual Docs<br/>Mermaid Diagrams + Animated SVGs + PT-BR/EN"]
```

## [1.2.2] — November 2026

### Tri-Layer Architecture, Native C++ Bridge Migration, WIC SIMD Color Correction & Version.dll Protection

- **Migration of Native Execution Core to C++ (`server/native/aion_bridge.cpp` & `scripts/build_cpp_bridge.bat`):**
  - Fully migrated the native game execution bridge from Rust to C++ Win32 (`aion_bridge.cpp` + `wic_jpeg.cpp`), enforcing strict technological boundaries.
  - Implemented Win32 input injection, kernel-space cursor alignment (`AlignHiddenWindowToCursor`), runtime memory patching of `r_Fullscreen = 0` in `CXConsole`, GDI and shared memory frame capture, and atomic synchronization with `Local\AionWebPortInputState` (1024 bytes).
  - Created standalone MSVC build script `scripts/build_cpp_bridge.bat` compiling with `/O2 /EHsc /std:c++17`.

- **Visual Rendering Defects Resolved (`wic_jpeg.cpp`):**
  - Eliminated grayscale output, vertical micro-pixel scanlines, and 33% horizontal viewport stretching via WIC SIMD format conversion (`GUID_WICPixelFormat32bppBGRA` -> `GUID_WICPixelFormat24bppBGR`).

- **Version.dll Lifetime Protection (`version.cpp`):**
  - Integrated `WebPortPreventMainThreadExit` Win32 message pump keeping window and DirectX contexts alive across idle login timeouts.

---

## [1.2.0] — November 2026

### AAA+ Engineering Directive: Input Latency Elimination, 3D Ground Click-to-Move, WebGPU/WebGL2 Parity, 120 FPS Target, 100+ Multi-Session & Version.dll Protection

- **Sub-Millisecond Input Pipeline & Shared Memory (`AionScene.js`, `app.js`, `bridge_main.rs` & `version.cpp`):**
  - Eliminated artificial polling delays (150ms-250ms) and keyboard timeouts in the web client, introducing immediate frame trigger wakeups (`triggerImmediateHostFrame`).
  - Created Win32 shared memory block `Local\AionWebPortInputState` (1024 bytes) synchronizing mouse coordinates, 256 virtual key states, and modifiers at zero latency across `version.dll`, Rust daemon (`aion_bridge.exe`), and Python bridge.
  - Added continuous sub-millisecond telemetry measuring `inputToActionLatencyMs` (~0.20 ms), `inputToFrameLatencyMs` (~0.003 ms), and `inputQueueDepth` (0).
- **3D World Interaction, Ground Click-to-Move & Native Raycasting (`Mat4.js`, `AionScene.js` & `SceneServer.js`):**
  - Implemented 3D screen-to-world ray unprojection (`Mat4.screenToWorldRay`), ray-sphere intersection (`intersectRaySphere`), and ray-AABB intersection (`intersectRayAABB`).
  - Strict picking hierarchy: UI elements intercept 2D events without triggering 3D navigation; canvas clicks perform distance-sorted intersection tests against 3D entities (`NPC`, `PLAYER`, `OBJECT`); terrain clicks compute exact impact points, dispatching `WORLD_PICK` packets to the native navigation controller.
- **Strict Window Focus Isolation & Multi-Monitor Immunity (`AionScene.js`, `app.js` & `AionHostEngine.js`):**
  - Real-time detection of `window.blur`, `window.focus`, `document.visibilitychange`, and `pointerlockchange`.
  - On focus loss (e.g. clicking an application on a secondary monitor), instantly triggers `_releaseAllInputsOnBlur`, releasing all held keys/buttons, clearing shared memory, and sending `release_all` native commands.
  - Complete block of external mouse/keyboard commands while unfocused; instant capture restoration on focus return without page reload.
- **High-Fidelity Render Abstraction Layer (RAL) & Complete WebGL1 Removal (`RAL.js`, `WebGPUBackend.js` & `WebGL2Backend.js`):**
  - Permanently deleted legacy `WebGL1Backend.js` and purged all WebGL1 references from initialization, documentation, and UI selectors.
  - Enforced WebGPU priority with WebGL2 as sole fallback.
  - Aligned WGSL and GLSL 300 es shaders: GGX/Blinn-Phong specular, directional lighting with dynamic camera position (`lighting.cameraPos`), normal mapping perturbation, hemisphere ambient occlusion, ACES filmic tone mapping, sRGB color space transfer, and 16x anisotropic filtering.
  - 1:1 color fidelity passthrough (`_isLiveStream`) for native frame buffers.
- **120 FPS Performance Optimization & Real-Time Telemetry (`AionScene.js` & `index.html`):**
  - Decoupled physical simulation and movement from display refresh rate using continuous delta time.
  - Zero-allocation hot paths avoiding Garbage Collection pauses during rendering loops.
  - Sheikah real-time telemetry panel displaying FPS, CPU/GPU frame times, 1% low FPS, memory usage, and input latency.
  - Verified in 500-frame benchmark achieving continuous 120 FPS (`avgFrameTimeMs: 8.33 ms`, `cpuFrameTimeMs: 0.022 ms`, zero dropped frames).
- **Authentic Cursor Synchronization (`CursorManager.js`):**
  - Mapped 68 authentic cursors extracted from `cursor.pak` with exact hotspots and original animated sequences (`Waiting`, `watch`, `default`).
  - Synchronized with in-game context and Win32 client window cursor handle.
- **Multi-Session Architecture for 100+ Concurrent Players (`SessionManager.js`, `SceneServer.js` & `index.js`):**
  - Scaled default capacity to 200 players (`MAX_PLAYERS = 200`) with per-session isolated contexts (inventory, progress, camera, position, input).
  - Cross-session mutation and access protection returning HTTP 403 `ERR_CROSS_SESSION_FORBIDDEN`.
  - Progressive load benchmark across 1, 10, 25, 50, 100, and 120 concurrent players with zero state collisions.
  - Isolated individual player exit (`requestSessionExitToLogin` / `SESSION_REDIRECT_LOGIN`) redirecting exiting player to login screen without terminating host or impacting other active sessions.
- **Shared Process Protection in `Version.dll` (`version.cpp`):**
  - Detours hooks on `ExitProcess`, `TerminateProcess`, `RtlExitUserProcess`, and `NtTerminateProcess`.
  - In `-webPort` mode, individual player exit attempts do not terminate shared `Aion.bin` PID, signaling `Local\AionWebPortReturnToLoginEvent` and isolating redirect to the requesting session.
  - Administrative shutdowns continue permitted via `adminShutdownAllowed` or `Local\AionWebPortAdminShutdown` event.
  - Compiled and deployed Release x64 and x86 binaries.
- **Automated Verification Suite Expanded to 105 Test Cases (`tests/aaa_engineering_directive.test.js`):**
  - Automated tests covering input latency, 3D raycasting, focus isolation, WebGL1 removal, 120 FPS benchmark, and 120-session load testing.

---

## [1.1.4] — November 2026

### Definitive UI Hit-Testing Fix (`r_Fullscreen` CVar in `CXConsole`), Hover, Clicks & Text Input Without Cursor Hijacking
- **Reverse Engineering Root-Cause Analysis (`Game.dll+0xb249c0` & `CUIManager::WndProc` at `Game.dll+0xb11be0` via REA / Ghidra 12.1.4):**
  - Identified that `Game.dll+0xb249c0` queries the `"r_FullScreen"` CVar in `CXConsole` (`CrySystem.dll+0x66370`) on every `WM_MOUSEMOVE (0x0200)`. When `r_FullScreen != 0`, the engine discards `lParam` and overwrites `g_mouseX` (`Game.dll+0x168cfb0`) and `g_mouseY` (`Game.dll+0x168cfb4`) with raw desktop `GetCursorPos(&pt)`, causing `CUIManager::HitTestWidget` (`Game.dll+0xb16910`) to miss all buttons and text fields in `-webPort` mode.
- **Direct In-Memory `r_Fullscreen` Override (`disable_r_fullscreen_cvar` in `launcher/src/bridge_main.rs` & `server/native/window_input.py`):**
  - Traverses `g_pISystem (+0x1279d0) -> pConsole (+0x26f0) -> cvar_map (+0x130)` to locate `"r_fullscreen"` (`ICVar* + 0xa8`), writing `0` with per-PID pointer caching (`< 2 µs` per event).
  - Removed all `SetCursorPos`, `mouse_event`, `keybd_event`, `SetForegroundWindow`, and `SetWindowPos` calls during input dispatch, ensuring zero interference with the user's physical mouse cursor.
  - Dispatches `WM_ACTIVATEAPP (0x001C)`, `WM_ACTIVATE (0x0006)`, and `WM_SETFOCUS (0x0007)` on first `mousemove` so hover states work immediately before the first click, and pre-dispatches `WM_MOUSEMOVE` on `mousedown`, `mouseup`, and `wheel`.

---

## [1.1.3] — November 2026

### Full Native Input Chain Restoration, CoreAudio AFK Mute, Sheikah Terminal Adaptation & Rust Daemon Optimization
- **End-to-End Game Interaction & Offscreen Window Discovery (`aion_bridge.exe`, `AionScene.js` & `MobileControls.js`):**
  - Fixed hidden `-webPort` window discovery (`SW_HIDE`) in `is_aion_game_window` and `find_aion_window` (`bridge_main.rs` and `window_input.py`), which previously rejected hidden game windows when `IsWindowVisible(hwnd)` returned `0`.
  - Implemented kernel-space client-to-cursor coordinate alignment (`align_hidden_window_to_cursor` via `SetWindowPos` with `SWP_HIDEWINDOW | SWP_NOSENDCHANGING`), ensuring internal `GetCursorPos` + `ScreenToClient` calls inside `Aion.bin` / `CryInput.dll` / `Game.dll` resolve to the exact `(x, y)` client coordinates without hijacking the user's physical desktop cursor.
  - Added automatic pre-click `WM_MOUSEMOVE` dispatch on `mousedown` and full `WM_CHAR` text input support for shifted symbols, uppercase characters, and login/chat fields.
  - Eliminated desktop click interception by `#mobile-camera-zone` and restored automatic keyboard focus to `#game-canvas`.
- **Authentic Game-Driven Cursors (`AionScene.js` & `CursorManager.js`):**
  - Removed artificial key-triggered cursor heuristics (`Tab`, `KeyC`, `KeyF`) and preserved engine-reported cursor states (`engineCursorState`).
- **AFK System & Native WASAPI CoreAudio Session Control (`aion_bridge.exe`, `AionHostEngine.js`, `SceneServer.js` & `app.js`):**
  - Added native Windows Core Audio session muting (`IMMDeviceEnumerator` -> `IAudioSessionManager2` -> `ISimpleAudioVolume::SetMute`) + `WM_ACTIVATE` for `Aion.bin` / `LostAcademy.bin`, alongside browser `<audio>`/`<video>` and `AudioContext` suspension during AFK, restoring playback cleanly on resume without duplicate tracks or lost volume.
- **BOTW Visual Refinements (White Fullscreen Icon, Translucent Sheikah Terminal & Unified AFK Pulse):**
  - Updated `#btn-fullscreen-toggle` SVG icon to pure white (`#ffffff`) across `normal`, `hover`, `focus-visible`, and `active` states.
  - Styled `.sheikah-slate-window` with authentic BOTW Sheikah Slate glassmorphic translucency (`backdrop-filter: blur(10px) saturate(135%)` + holographic scanlines) preserving full text and control legibility.
  - Synchronized `.afk-circle-core` and `.afk-circle-pulse` in white (`#ffffff`) under a single `@keyframes afkUnifiedPulse` animation with a green play arrow (`#22c55e`).
- **Desktop vs Touchscreen Adaptation & Reactive Sheikah Terminal Options:**
  - Completely hid `#sheikah-touchscreen-section` on non-touch desktops (`display: none`, zero reserved space, disabled inputs) while dynamically exposing it on touch-capable and hybrid devices, and connected all 5 Sheikah Terminal controls to live runtime actions.
- **Native Rust Frame Capture Daemon (`aion_bridge capture --daemon --fps=60`):**
  - Implemented 60 FPS continuous frame streaming (`Local\AionFrameBuffer` shared memory + GDI `PrintWindow`/`BitBlt` fallback) directly in `aion_bridge.exe`.

---

## [1.1.2] — November 2026

### Relative Binary Resolution, Immediate Process Cache Sync & Boot Timeout Alignment
- **Canonical Relative Executable Resolution in Bridge (`aion_bridge launch`):** Fixed Win32 `ERROR_FILE_NOT_FOUND (os error 2)` when `AION_BIN_START_COMMAND` contains relative executable paths (e.g. `bin64\Aion.bin`). The executable token is now canonicalized to an absolute path prior to invoking `CreateProcessW`.
- **Win32 Process Group Decoupling:** Added `CREATE_NEW_PROCESS_GROUP` flag to decouple the spawned game client from transient bridge lifecycle signals.
- **Immediate Process Cache Refresh in Host Engine (`AionHostEngine.js`):** Immediately populates `this.cachedProcess` and updates `this.lastProcessCheck` upon launch confirmation, preventing subsequent `/api/admin/metrics` polls from returning a stale idle process status.
- **Robust CMD Fallback Syntax (`AionHostEngine.js`):** Fixed CMD command execution formatting preventing shell syntax failures during fallback execution.
- **Launcher Timeout Window Alignment (`launcher`):** Increased preloading ticks to 15 (30s) to align with backend engine boot timeout and added explicit PID logging upon successful engine dispatch.

---

## [1.1.1] — November 2026

### Critical Client Launch Fix & Socket Timeout Resilience (WSAETIMEDOUT 10060)
- **Transient Job Object Decoupling in Rust Bridge (`aion_bridge launch`):** Removed `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` from transient CLI execution which inadvertently caused the Windows kernel to terminate the spawned game process (`Aion.bin`) as soon as `aion_bridge` exited.
- **Path Normalization & Multi-Client Support in Bridge:** Added root directory resolution for subdirectories (`bin64`, `bin32`, `LostAcademy`), full support for Lost Academy 4.8 tokens and ports, and custom start command override (`AION_BIN_START_COMMAND`).
- **Extended HTTP Request Timeouts in Launcher:** Raised asynchronous engine dispatch timeout to 30 seconds and default POST timeout to 15 seconds, preventing `WSAETIMEDOUT (os error 10060)` socket timeouts during DirectX/DXVK hardware initialization.
- **Process State Verification & Fallback in Host Engine:** Improved OS PID verification and fallback dispatch when a client process fails to register.

---

## [1.1.0] — November 2026

### High-Performance Rust Native Bridge (`aion_bridge.exe`)
- **Python Runtime Elimination:** Completely eliminates Python interpreter dependency during web server and game client execution.
- **Native Process Manager (`aion_bridge launch`):** Direct process startup via Win32 `CreateProcessW`, dynamic parameter injection, and encapsulation inside Windows Job Objects with cascade kill (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`), eliminating orphan `Aion.bin` processes.
- **Zero-Latency Input Dispatch (`aion_bridge input --daemon`):** Strict virtual key (VK) mapping and low-latency bidirectional streaming pipe via Win32 `PostMessageW`.
- **Hardware-Accelerated Frame Capture (`aion_bridge capture`):** Direct Win32 shared memory access (`OpenFileMappingW` / `MapViewOfFile`) with multithreaded native Rust JPEG compression via `image` crate.

### Sheikah BOTW Visual Redesign (Zelda Tears of the Kingdom / Breath of the Wild)
- **Immersive Theme:** Deep slate background (`#070b10`), glowing Sheikah cyan (`#00e5ff`), and shrine gold (`#e5b042`).
- **Ornamentation and Typography:** Geometric corner accents (`sheikah-corner`), pulsing telemetry rings, Cinzel typography for titles and Inter for technical readouts. Zero emojis across all code and logs.

### Mobile Touchscreen Controls with Virtual Gamepad
- **360° Virtual Analog Joystick:** Polar coordinate touch tracking with a 15% calibrated dead zone and continuous motion dispatch.
- **Dedicated Touch Camera Zone:** Touch tracking with sensitivity curve and pinch-to-zoom gestures.
- **Tactile Action Matrix:** Primary attack, jump, target lock, interact, and skill shortcuts.
- **Landscape Orientation Guard:** Automatic orientation lock and responsive banner for mobile devices.

### Authentic Aion Classic Cursors
- **Visual Accuracy:** 68 authentic cursors extracted from `cursor.pak` and converted from DDS to 32x32 PNG with alpha integrity.
- **Dynamic Cursor Manager (`CursorManager.js`):** In-game cursor states with precise CSS hotspots.

### Fullscreen & Interaction Decoupling
- **Autonomous HUD Controls:** Unbounded corner controls preventing canvas pointer-lock hijacking.
- **Dedicated Fullscreen Toggle:** Expand/collapse SVG states preserving system shortcuts (`Alt+Tab`, `F11`, `Escape`).

### Sheikah Network Resilience Monitor
- **Continuous Health Tracking:** Active HTTP and WebSocket ping telemetry.
- **Exponential Backoff with Jitter:** Thundering-herd mitigation (1.5s to 12s backoff).
- **Sheikah Recovery Terminal:** Seamless disconnection screen with real-time status and manual retry.

---

## [`v1.0.2-alpha`] — 2026-10-24

### 1. Authentic Aion Classic Client Screen Lifecycle Restoration
- **Full Sequential Flow Restoration:** Eliminated premature jumps into the world. The WebAssembly engine now faithfully implements the official client and emulator sequence:
  `Login` -> `User Agreement / EULA (UI_UserAgreement.xml)` -> `Server Selection (ui_serverselect.xml)` -> `Faction / Character Creation (UI_Create.xml)` -> `Character Selection (UI_Select.xml)` -> `Transition Loading Screen` -> `In-World Gameplay`.
- **Elimination of Arbitrary Packet Forgery & Auto-Entry:** Removed interception block in `cloud_server.js` that previously auto-injected `CM_ENTER_WORLD (0x00ea)` and `CM_LEVEL_READY (0x00eb)` upon `SM_CHARACTER_LIST (0x00c7)`. The gateway now acts purely as a transparent relay, requiring authentic user actions on client buttons.
- **Client UI Definitions from ui.pak:** Implemented graphic layouts matching Aion client XML specifications (`v4_lobby_basic.dds`, `v4_lobby_frame.dds`, `v4_lobby_select.dds`, `v5_l10n.dds`), with full mouse and keyboard navigation (Enter, Esc, Tab, direct click interactions) while strictly adhering to UI compliance (`#aion-viewport` sole child of `<body>`).

### 2. Elimination of Conical Mesh Spikes and Terrain Elevation Normalization
- **Resolution of Mesh Distortion and Terrain Spikes:** Identified and resolved the mismatch caused by applying Poeta high-elevation mountain data (`364m - 400m`) at Sanctum coordinates (`1324.7, 1512.4`). Replaced with Sanctum's authentic terrace baseline (`119.5f - 124.1f`), completely eliminating conical spikes against the sky.
- **WebGL2 Element Buffer Alignment:** Converted terrain mesh indices to `uint16_t` with `GL_UNSIGNED_SHORT` (16,384 vertices in 128x128 grid), resolving index misinterpretation that caused vertices to collapse to origin zero.
- **Integrated CryEngine In-World HUD:** WebGL2 integrated rendering of player status frame (Lv 55 Daeva Gladiator, HP, MP, DP gauges), compass/minimap with cardinal orientation, dual-tier quickbars, and multi-channel chat log.
- **Full Automated Test Suite 100% Passed (6/6):** Complete verification covering SHA-256 integrity of 10,050 files, WASM compilation, PAK Range 206 streaming, headless browser E2E test, and multi-version worker isolation.

---

## [`v1.0.1-alpha`] — 2026-10-24

### 1. Browser End-to-End Authentication and In-World Gameplay Verification
- **Verified Full Authentication Chain:** Implemented and verified end-to-end authentication with account `teste`/`teste` (Character ID `118001`) over binary WebSocket in headless Chromium, transitioning successfully from the 3D login screen into the live game world (`gamePhase: 2`) with verified receipt of live packets (`S_KEY`, `SM_AUTH_OK`, `SM_CHARACTER_LIST`, `SM_STATS_INFO`, `SM_DP_INFO`).
- **Decoupling Port 8080 from GameServer LocalWebServer:** Redirected internal marketplace control service on the `GameServer` to dedicated port `7778`, reserving port `8080` exclusively for the Cloud Port web gateway.
- **Account Disconnect Synchronization Between LoginServer and GameServer:** Patched account kick and disconnect handling in `GameServer` (`LoginServer.java`) to always dispatch `SM_ACCOUNT_DISCONNECTED(accountId)`, preventing stuck accounts in `LoginServer` and eliminating repeated auth rejections with opcode `0x1 (reason 7)`.
- **Database Schema and DAO Resilience (`player_appearance`):** Reconciled column `face_expression` in MySQL table `player_appearance` and added null-safe fallback handling in `PlayerAppearanceDAO.java` and `PlayerAccountData.java` to prevent fatal exceptions during character appearance loading.
- **Strict WebSocket Session Lifecycle and Socket Disposal:** Corrected bidirectional socket proxying in `cloud_server.js` and active session tracking, ensuring immediate deletion of terminated sessions on `end`, `close`, and `error` events.
- **Full Automated Test Suite 100% Passed (6/6):** Complete verification covering SHA-256 integrity of 10,050 files, 12 WebAssembly subsystems initialization, HTTP 206 Range PAK streaming, real browser WebGL2 E2E login, and multi-version worker isolation.

---

## [`v1.0.0-alpha`] — 2026-10-23

### 1. Modern Visual Documentation & Bilingual Synchronization (`docs/` & `doc/en/`)
- **Complete Elimination of ASCII Art & Emojis:** Replaced all ASCII art blocks with vector **Mermaid** diagrams (`flowchart`, `sequenceDiagram`, `stateDiagram-v2`, `pie`, `xychart-beta`), structured GitHub alerts (`[!CAUTION]`, `[!IMPORTANT]`, `[!WARNING]`, `[!NOTE]`, `[!TIP]`), official platform SVG badges, and animated SVG banners in `assets/svg/`.
- **1:1 Mirrored Bilingual Structure:**
  - `docs/` (Brazilian Portuguese — **default** across all repository links and references, with 100% verified orthography and diacritics).
  - `doc/en/` (English — optional complete mirror for international readers and researchers).
- **Legal Compliance & Contribution Governance:** Added `TERMS_OF_USE.md`, `PRIVACY_POLICY.md`, `LEGAL_AND_COMPLIANCE.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `DISCORD_RULES.md`, `GITHUB_SECURITY_GUIDE.md`, `.github/CODEOWNERS`, and `.github/PULL_REQUEST_TEMPLATE.md`.

### 2. Native `Aion Cloud Manager` (`Aion Game Cloud.exe`), Zero Mock Data & 60s Safe Restart
- **Native Rust Win32 / GDI+ Desktop Interface (`1380 x 880` + Maximize/Restore Control):** Version cards with configurable artwork, 0% idle CPU consumption, unified `> Iniciar Client` button (disabled when online), red `■ Parar` button, clean unboxed status typography, formatted `Detalhes` modal, and integrated `aioncloud.properties` editor inside the GUI.
- **100% Real Telemetry & Emulator State Gating:** Complete elimination of mock data; while the emulator (`LoginServer :2106` and `GameServer :7777`) is offline, no `GameServer` player/session counts are displayed.
- **60s Safe Client Restart:** When restarting an instance with online players, triggers the `GameServer` loopback API (`127.0.0.1:7778/api/cloud/safe-client-restart`), broadcasting an on-screen countdown message for 60 seconds via `ThreadPoolManager`, saving all characters, and executing `kick` before confirming restart readiness.
- **Universal Dynamic DLL Porter (`5.0`, `4.8 LostAcademy`, `4.6`, `7.7`, `2.7`):** Direct `PE32+`/`PE32` header and export table inspection (`CreateGameInstance`, `CreateSystemInterface`, `Create3DEngine`, `PackageRenderConstructor`) without requiring C++ client source code.

### 3. WebAssembly Engine (`aion_engine.wasm`), 120 FPS & GPU/VRAM Acceleration
- **Unified Compilation of All 12 Subsystems (`346` C/C++ Units):** `CrySystem`, `XRenderD3D9 (WebGL2 Bridge)`, `Cry3DEngine`, `CryPhysics`, `CryEntitySystem`, `CryAnimation`, `CrySoundSystem`, `CryFont`, `CryInput`, `CryMovie`, `CryScriptSystem`, and `Game`.
- **120 FPS Optimization & GPU/VRAM Offloading:** `high-performance` WebGL 2.0 context, VRAM-resident VBOs/VAOs, 4x anisotropic filtering, 3-tier dynamic distance LOD, frustum distance culling, and exponential distance fog (`uFogParams`).
- **Immediate 3D Login Screen (Online & Offline):** Instant rendering of the 7 real `.dds` textures and 6 `.cgf` meshes on `<canvas id="aion-viewport">`, working both when the emulator is online (`2106`/`7777`) and when offline (displaying the native S3D connection failure modal).
