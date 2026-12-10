# Aion Web Engine — Lost Academy Group | Open Source

Portuguese version (canonical): [Versão em Português (PT-BR)](../../../README.md)

<p align="center">
  <img src="../../../Código Fonte - Aion Web Port/frontend/assets/icons/logo-512x512.png" alt="AION WEB ENGINE — LOST ACADEMY GROUP" width="180" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Aion_Classic-5.0_(Initial_Target)-0ea5e9?style=for-the-badge" alt="Aion Classic 5.0" />
  <img src="https://img.shields.io/badge/Runtime-WebAssembly_C++20_%2B_WebGPU-3b82f6?style=for-the-badge" alt="WebAssembly + WebGPU" />
  <img src="https://img.shields.io/badge/Status-Early_Development_(%3C40%25)-f59e0b?style=for-the-badge" alt="Early Development" />
  <img src="https://img.shields.io/badge/Discord_Language-PT--BR_Mandatory-10b981?style=for-the-badge" alt="PT-BR Mandatory" />
</p>

<p align="center">
  <a href="../indice.en.md">Documentation (EN)</a> |
  <a href="../indice.md">Documentação Técnica (PT-BR)</a> |
  <a href="../arquitetura.en.md">Architecture</a> |
  <a href="../sistema-build.en.md">Build &amp; Publish</a> |
  <a href="../matriz-validacao.en.md">Validation Matrix</a> |
  <a href="https://discord.gg/Sjdrsg3gcb">Official Discord (PT-BR)</a> |
  <a href="https://aionlostacademy.com/">Web Portal</a>
</p>

> [!WARNING]
> **CURRENT DEVELOPMENT STATUS (< 40% OF FINAL VISION):**
> This project is still in its **early development stages** and has not yet reached **40%** of its intended final state. This public repository is not a finished product release: its purpose is to introduce the project, share current technical progress transparently, and invite interested developers aligned with the roadmap to collaborate toward completion.

> [!IMPORTANT]
> **NON-NEGOTIABLE ARCHITECTURAL DIRECTIVES & MANDATORY DEVELOPMENT LINE:**
> 1. **100% Browser-Native Execution (Zero Streaming):** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"` (zero remote frame or video streaming). All 3D graphics (**WebGPU / WebGL 2.0**), **CryPhysics**, spatial audio (**Web Audio + ADPCM**), CryEngine asset decoding (`.cgf`/`.chr`/`.caf`/`.cga`/`.dds`/`.h32`/XML), and binary packet cryptography execute locally inside the player's browser via **WebAssembly (`C++20`)**.
> 2. **Mandatory Initial Target — Aion Classic 5.0:** Current development is based exclusively on the **[Aion Classic 5.0 EU client and emulator (Lost Academy Group)](https://forum.ragezone.com/threads/aion-classic-5-0-%E2%80%94-lost-academy-group-open-source.1278965/)**. The priority is making the engine stable and playable on Classic 5.0 before structuring modular support for additional versions (Retail NA/EU and Classic EU in Phase 4).
> 3. **Zero Proprietary Assets in Git:** Original `.pak`, `.dll`, `Aion.bin`, `.lib`, `.pdb`, and real `.env` files are never committed to this repository (zero exceptions).
> 4. **Mandatory Community Communication Language (`PT-BR`):** All development discussions, technical questions, suggestions, and contribution coordination happen exclusively on the official Discord server ([`https://discord.gg/Sjdrsg3gcb`](https://discord.gg/Sjdrsg3gcb)), where **Brazilian Portuguese (`PT-BR`) is mandatory** for all participants and contributors.

---

**Desktop Host Manager & Monitor Interface:**

<p align="center">
  <img src="https://github.com/user-attachments/assets/7e2f0b12-700e-48f6-8359-f9bff2f90757" width="49%" />
  <img src="https://github.com/user-attachments/assets/e8a41a5b-2213-43d1-af41-af4be21ce672" width="49%" />
</p>

<p align="center">
  <img src="https://github.com/user-attachments/assets/4e40f151-dcae-4c6f-a867-adee10d1b712" width="49%" />
  <img src="https://github.com/user-attachments/assets/e4f33f69-b05e-4616-82c9-3bc00f1b6880" width="49%" />
</p>

**Current In-Game Progress of Aion Web Engine:**

<p align="center">
  <img src="https://github.com/user-attachments/assets/1592f1e8-e1b5-4d17-a22f-a0cd61374bfc" width="72%" />
</p>

---

## 1. Main Objective & Ecosystem

Maintained by **Lost Academy Group** at [github.com/kamidaki/AION-WEB-ENGINE](https://github.com/kamidaki/AION-WEB-ENGINE) (current technical release **`1.2.9`**), **Aion Web Engine** aims to make **Aion** playable directly through modern desktop and mobile web browsers (including Android and iOS), without requiring players to download or install the traditional Windows game client.

- **Companion Emulator Project:** [Aion Classic 5.0 EU — Lost Academy Group (Open Source)](https://forum.ragezone.com/threads/aion-classic-5-0-%E2%80%94-lost-academy-group-open-source.1278965/).
- **Target Platforms:** Modern web browsers on Windows, Linux, macOS, Android, and iOS.
- **Mobile Application Strategy:**
  - **iOS:** There are currently **no plans** to develop a dedicated native iOS application (browser access is targeted instead).
  - **Android:** Two roadmap options: (1) a lightweight **Android WebView APK** opening the hosted Aion Web Engine; (2) an **Optional Native Android Port** as a long-term exploration outside immediate priorities.

---

## 2. Official Development Roadmap (5 Phases)

| Phase | Official Milestone | Scope & Priority |
| :---: | :--- | :--- |
| **Phase 1** | **Stable Browser Version** | Build a stable, playable version for desktop and mobile browsers targeting **Aion Classic 5.0**, initially using the BYOC (*Bring Your Own Client*) development model. |
| **Phase 2** | **Centralized Client Hosting** | Store the original game client exclusively on the **HOST** (`HOST_VFS_AUTHORITATIVE=true`) so players connect via browser URL without downloading or installing the full client locally. |
| **Phase 3** | **Android WebView Application** | Ship a lightweight Android APK (`Código Fonte - Aion Web Port/android-webview/`) connecting directly to the publicly hosted Aion Web Engine through an embedded hardware-accelerated WebView. |
| **Phase 4** | **Multi-Version Compatibility** | Expand the modular profile architecture to support **Aion Retail NA**, **Aion Retail EU**, and **Aion Classic EU** once the Classic 5.0 core is stable. |
| **Phase 5** | **Native Android Engine (Optional)** | Long-term optional study of a full native Android port independent of WebView (not an immediate priority). |

---

## 3. Why Is This Project Important?

Beyond running Aion in a browser, this architecture introduces structural improvements in distribution, maintenance, accessibility, and security:

1. **Reduced Exposure to Traditional Hacks and Cheats:** Most legacy Aion cheats target the native Windows executable; moving execution to a browser-native WASM/WebGPU runtime breaks compatibility with many traditional client modifications (without claiming absolute immunity).
2. **No Complete Client Download Required:** Game resources are managed centrally by the HOST and streamed on demand with local OPFS/IndexedDB caching rather than full local installations.
3. **Simplified Updates:** Fixes and updates roll out centrally on the HOST without new client installers or traditional launchers.
4. **Modern Web Infrastructure and Protection:** Native compatibility with Cloudflare, WAF, DDoS mitigation, firewall rules, traffic filtering, and rate limiting.
5. **Centralized Access and Abuse Management:** Unified session governance, per-device limits, FIFO waiting queue, GeoIP filtering, and audit logging.
6. **Greater Control Over Game Distribution:** Operators control available versions and served resources without distributing raw local installs.
7. **Cross-Platform Accessibility:** Potential access from Windows, Linux, macOS, Android, and iOS via modern compatible browsers.
8. **Easier Long-Term Maintenance:** Centralized runtime deployment accelerates bug fixes, monitoring, and continuous evolution.

---

## 4. Current Technical Status by Subsystem (Classic 5.0 Base — Release `1.2.9`)

| Subsystem | Current Status | Verified Scope & Known Limitations |
| :--- | :---: | :--- |
| **C++20 WebAssembly Core (`CryEngine`)** | **Active Base & Verified** | Emscripten (`-O3 -flto -msimd128`, `MAXIMUM_MEMORY=2GB`, `378` exports) with `CryPhysics` (`99.97%` LOC, ground/fly/glide/swim), `CryAnimation` + extra-bone remapping, `.cal` clip tables & rigid character slots (`16` slots), `CryStaticModelAion` (multi-mesh & negative-det winding fix), `TerrainH32`, `DdsDecoder`, `AionXml*` (`0x80`/`0x81`), `ClientCatalogsAion` (`ACLG v2`), `CrySoundAion` (MS/IMA ADPCM + FMOD `.fsb`), `CryFontAion`, `CryMovieAion`, and `AionNet*`. |
| **WebGPU / WebGL 2.0 (RAL) & VFX** | **Active Base & Verified** | `WebGPUBackend.js` (single-flush frame staging for uniform/instance/bone/post buffers) and `WebGL2Backend.js` with native BCn mipmaps `0..N`, IBL cubemaps, Fresnel water + splash/underwater camera fog, `Texture2DArray` terrain, 2-cascade `2048x2048` CSM with skinned shadows, HDR `rgba16float` MSAA 4x + Dual-Kawase Bloom + depth SSAO, `64B` GPU skinning, permanent world `.cga` animated props, wind-swaying `AION_Plants_Leaf`, and centralized `VisualEffectsManager` + verified client PAK SFX catalog (`PakSfxCatalog.js`). |
| **Declarative XML UI & Desktop/Mobile HUD** | **Active Base & Verified** | 6 genuine XML UI files (`frontend/ui/xml/`), schema validator, `extends` inheritance, design tokens, layout solver, and continuous reflow verified across Desktop & Web Mobile (`?platform=mobile-web`), native tooltips with live equipment comparison, Drag & Drop Inventory + Skillbook-to-Quickbar, Target Info + ground runic ring, Quests parchment `[J]` + `ScriptDLL64.dll` quest-NPC index, rich Chain Skill popup, dual-bar Gathering gauge, executable Macros `[U]`, Mail compose/delete, Trade Broker search/register/settle, and dedicated touch-first Mobile HUD. |
| **Host Gateway, VFS Range 206 & Security** | **Active Base & Hardened** | Modular `backend/server.js` (`HOST_VFS_AUTHORITATIVE`, HTTP Range `206`, `ETag`/`304`, FIFO sessions, GeoIP, WAF, `/ws/aion` upgrade filtering, anti-CSRF/CORS guard on `/api/admin/*`, mutable env allowlist, CSPRNG secret generation in Rust Launcher `Aion Web Engine.exe`). |
| **Full Classic 5.0 MMORPG Coverage** | **In Active Development (< 40%)** | `93 SM_*` and `58 CM_*` core gameplay opcodes + `100%` ChatServer active; secondary opcodes, full instance/skill breadth, full zone polish, physical `.apk` builds, and real Android/iOS hardware validation remain ongoing. |
| **Video Streaming / Legacy WebGL 1** | **Prohibited / Unsupported** | Any remote video/frame streaming architecture or WebGL 1 fallback is permanently prohibited. |

---

## 5. Repository Layout, Build & Automated Tests

- **`Código Fonte - Aion Web Port/`:** Pure modular source tree (`backend/`, `frontend/`, `engine/`, `launcher/`, `cloudflare/`, `android-webview/`, `build and publish.bat`, `package.json`) with zero monoliths > `1,000` lines, zero circular dependencies, and zero compiled outputs mixed in.
- **`Compilação Final/`:** Standalone runtime bundle (`Aion Web Engine.exe`, `backend/`, `frontend/` including compiled `wasm/aion_cryengine.wasm` & `.js`, production `node_modules/`, `release_manifest.json`, `SHA256SUMS`, `.env.example`).
- **`Documentos-Ferramentas-Utilidades/`:** Bilingual technical docs ([`indice.en.md`](../indice.en.md)), `RoadMap/`, diagrams, automated tests (`testes/`, `366/366` Node.js + `14/14` Rust passing), tooling (`ferramentas/`, including [`pre_commit_guard.mjs`](../../ferramentas/security/pre_commit_guard.mjs)), release scripts (`scripts/`), and build reports (`relatorios/`).
- **`AGENTS.md`:** Mandatory public-repository security rules and pre-commit secret/file checks for AI agents and contributors.

```powershell
# Standalone host execution (after configuring .env from .env.example)
cd "Compilação Final"
node backend/server.js

# Full clean build, test verification & publication from source
cmd /c "Código Fonte - Aion Web Port\build and publish.bat"

# Run full Node.js + WASM + security + modularity suite & Rust unit tests
npm --prefix "Código Fonte - Aion Web Port" test
cargo test --manifest-path "Código Fonte - Aion Web Port\launcher\Cargo.toml"
```

---

## 6. Community Participation, Mandatory Development Line & Policies

- **Mandatory Adherence to the Development Line:** Pull Requests are accepted only when strictly aligned with the official 5-phase roadmap, the **Aion Classic 5.0** initial focus, and the 100% browser-native zero-streaming architecture. See [`CONTRIBUTING.en.md`](./CONTRIBUTING.en.md) for proportional CI, Dependabot, PR Bot auto-review/approval, and administrator bypass rules.
- **Official Discord (PT-BR Mandatory):** All technical discussions, questions, suggestions, and contribution alignment happen exclusively on the official Discord server ([`https://discord.gg/Sjdrsg3gcb`](https://discord.gg/Sjdrsg3gcb)). **Brazilian Portuguese (`PT-BR`) is mandatory** for everyone participating in development.
- **Self-Study Prerequisite & Zero Individual Support (*AS-IS*):** Explore the repository and run your own initial tests before joining development discussions on Discord. No individual setup or troubleshooting support is provided ([`SUPPORT.en.md`](./SUPPORT.en.md)).
- **Security & Legal:** Report security vulnerabilities privately via [GitHub Security Advisories](https://github.com/kamidaki/AION-WEB-ENGINE/security/advisories/new) ([`SECURITY.en.md`](./SECURITY.en.md)). Distributed strictly *AS-IS* and non-commercially under [`LICENSE`](../../../LICENSE).
