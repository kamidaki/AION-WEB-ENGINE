# Master Technical Documentation Index — AION WEB ENGINE

Portuguese version (canonical): [Versão em Português (PT-BR)](./indice.md)

> [!IMPORTANT]
> **PERMANENT ARCHITECTURAL DIRECTIVE & PROJECT STAGE:**
> `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"` (never perform remote game video/frame streaming).
> **Aion Web Engine** is in **early development (< 40% of its intended final vision)**, focusing initially on the **Aion Classic 5.0 client and emulator**. All physics, binary cryptography, DDS/XML/CGF/CAF/H32 decoding, audio synthesis, and 3D rendering execute locally inside the player's browser via **WebAssembly (`C++20`) + WebGPU / WebGL 2.0**.

---

## 1. Official 5-Phase Development Roadmap

| Phase | Official Milestone | Real Status & Scope | Related Documentation |
| :---: | :--- | :--- | :--- |
| **Phase 1** | **Stable Browser Version** | **In Active Development (< 40% overall vision)** — C++20 WASM core, WebGPU/WebGL2 RAL, declarative XML UI across 12 Desktop/Mobile resolutions, centralized VFX, and global character/NPC rendering pipeline active on Aion Classic 5.0 (BYOC in dev); full MMORPG gameplay parity ongoing. | [`arquitetura.en.md`](./arquitetura.en.md), [`backends-renderizacao.en.md`](./backends-renderizacao.en.md), [`plataforma-navegador.en.md`](./plataforma-navegador.en.md) |
| **Phase 2** | **Centralized Client Hosting** | **Core Implemented & Hardened** — `HOST_VFS_AUTHORITATIVE=true`, immutable HTTP Range `206` + `ETag`/`304`, `/sw.js` (`v1.4.0`) + OPFS/IndexedDB caching so only the HOST needs original client files while players connect via browser URL. | [`configuracao.en.md`](./configuracao.en.md), [`compatibilidade-clientes.en.md`](./compatibilidade-clientes.en.md), [`integracao-web.en.md`](./integracao-web.en.md) |
| **Phase 3** | **Android WebView Application** | **Container Scaffolded / Physical APK Pending** — Kotlin/Gradle project in `Código Fonte - Aion Web Port/android-webview/` with bidirectional bridge and touch-first Mobile HUD (`L10N/MOB`); physical `.apk` build and device testing pending. No dedicated iOS app planned. | [`plataforma-navegador.en.md`](./plataforma-navegador.en.md) |
| **Phase 4** | **Multi-Version Compatibility** | **Planned (After Classic 5.0 Stabilizes)** — Modular adaptation for **Aion Retail NA**, **Aion Retail EU**, and **Aion Classic EU** without compromising the Classic 5.0 core. | [`compatibilidade-clientes.en.md`](./compatibilidade-clientes.en.md) |
| **Phase 5** | **Native Android Engine (Optional)** | **Optional / Long-Term** — Independent native Android port beyond WebView; not an immediate priority. | [`RoadMap/08 — ARQUITETURA_MULTIPLATAFORMA.md`](../RoadMap/08%20—%20ARQUITETURA_MULTIPLATAFORMA.md) |

---

## 2. Complete Bilingual Documentation Catalog

| Category | Portuguese Default (`PT-BR`) | English Companion |
| :--- | :--- | :--- |
| **Overview** | [`README.md`](../../README.md) | [`en/README.en.md`](./en/README.en.md) |
| **Architecture & Rendering Flow** | [`arquitetura.md`](./arquitetura.md) | [`arquitetura.en.md`](./arquitetura.en.md) |
| **Build & Publish System** | [`sistema-build.md`](./sistema-build.md) | [`sistema-build.en.md`](./sistema-build.en.md) |
| **WebGPU / WebGL2 Rendering Backends** | [`backends-renderizacao.md`](./backends-renderizacao.md) | [`backends-renderizacao.en.md`](./backends-renderizacao.en.md) |
| **Browser Platform, XML UI & Mobile** | [`plataforma-navegador.md`](./plataforma-navegador.md) | [`plataforma-navegador.en.md`](./plataforma-navegador.en.md) |
| **CryEngine & REA Audit + Classic 5.0 Opcodes** | [`auditoria-cryengine-rea.md`](./auditoria-cryengine-rea.md) | [`auditoria-cryengine-rea.en.md`](./auditoria-cryengine-rea.en.md) |
| **Multi-Version Client Compatibility & VFS** | [`compatibilidade-clientes.md`](./compatibilidade-clientes.md) | [`compatibilidade-clientes.en.md`](./compatibilidade-clientes.en.md) |
| **Installation & Standalone Execution** | [`instalacao.md`](./instalacao.md) | [`instalacao.en.md`](./instalacao.en.md) |
| **`.env` & Runtime Configuration** | [`configuracao.md`](./configuracao.md) | [`configuracao.en.md`](./configuracao.en.md) |
| **Cloudflare & Website Integration** | [`integracao-web.md`](./integracao-web.md) | [`integracao-web.en.md`](./integracao-web.en.md) |
| **Visual Design System & Branding** | [`design-system.md`](./design-system.md) | [`design-system.en.md`](./design-system.en.md) |
| **Discord Webhooks & Telemetry** | [`webhooks-discord.md`](./webhooks-discord.md) | [`webhooks-discord.en.md`](./webhooks-discord.en.md) |
| **Validation Matrix & Evidence** | [`matriz-validacao.md`](./matriz-validacao.md) | [`matriz-validacao.en.md`](./matriz-validacao.en.md) |
| **Development, Testing & CI Governance** | [`desenvolvimento-testes.md`](./desenvolvimento-testes.md) | [`desenvolvimento-testes.en.md`](./desenvolvimento-testes.en.md) |
| **Release Process** | [`processo-release.md`](./processo-release.md) | [`processo-release.en.md`](./processo-release.en.md) |
| **`Version.dll` Web Adapter (REA)** | [`engenharia-reversa/VERSION_DLL.md`](./engenharia-reversa/VERSION_DLL.md) | [`engenharia-reversa/VERSION_DLL.en.md`](./engenharia-reversa/VERSION_DLL.en.md) |
| **Classic 5.0 Emulator Compatibility** | [`engenharia-reversa/compatibilidade-emulador.md`](./engenharia-reversa/compatibilidade-emulador.md) | [`engenharia-reversa/compatibilidade-emulador.en.md`](./engenharia-reversa/compatibilidade-emulador.en.md) |
| **Legal: Terms, Privacy, Disclaimer, Discord** | [`juridico/`](./juridico/TERMOS.md) | [`juridico/`](./juridico/TERMOS.en.md) |
| **Root Governance Docs** | Repository Root | [`en/`](./en/README.en.md) |
