# Master Technical Documentation Index — AION WEB ENGINE

English version: [Portuguese version](./indice.md)

> [!IMPORTANT]
> **PERMANENT ARCHITECTURAL DIRECTIVE:**  
> `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"` (never render, stream, or capture frames remotely on the host).  
> All physics, binary cryptography, DDS/XML/CGF/CAF/H32 decoding, audio synthesis, and 3D rendering execute locally inside the player's browser via **WebAssembly + WebGPU/WebGL2**. BYOC is development-only; in production, only the **Host Web Port** holds client files while players connect exclusively via URL.

---

## 1. Official 4 Macro-Phases & Real Status (Release 1.2.9)

| Macro-Phase | Definition | Real Status | Related Documentation |
| :---: | :--- | :---: | :--- |
| **Phase 1** | Achieve 100% browser-native portability | **Core Implemented / Parity Evolving** (WASM Engine + WebGPU/WebGL2 + Lobby + base HUD live; pending live `Fly Gauge`, Profile sub-tabs, full XML/`font/` fidelity, conditional HUD visibility, and full `Version.dll` source audit) | [`arquitetura.en.md`](./arquitetura.en.md), [`backends-renderizacao.en.md`](./backends-renderizacao.en.md), [`auditoria-cryengine-rea.en.md`](./auditoria-cryengine-rea.en.md) |
| **Phase 2** | Host-exclusive client holding | **Completed** (`HOST_VFS_AUTHORITATIVE`, Range 206 + `ETag`, EU `ENG` & `BRA` support) | [`configuracao.en.md`](./configuracao.en.md), [`compatibilidade-clientes.en.md`](./compatibilidade-clientes.en.md) |
| **Phase 3** | URL-only zero-install access for end players | **Desktop Active / Multiplatform Pending** (`/sw.js`, OPFS/IndexedDB live on Desktop; pending pre-boot compatibility gate, Discord Activity, `L10N/MOB` mobile pack & Android WebView APK container) | [`plataforma-navegador.en.md`](./plataforma-navegador.en.md), [`integracao-web.en.md`](./integracao-web.en.md) |
| **Phase 4** | Full browser MMORPG parity matching Windows CryEngine | **In Continuous Evolution** (Login/Game/Chat `:10241` & Domains A–H active; pending live `Poeta`/`Inggison` combat & animation validation, native graphics/fullscreen controls, strict input isolation, and touch-first mobile HUD) | [`matriz-validacao.en.md`](./matriz-validacao.en.md), [`engenharia-reversa/compatibilidade-emulador.en.md`](./engenharia-reversa/compatibilidade-emulador.en.md) |

---

## 2. Complete Bilingual Documentation Catalog

| Category | Portuguese Default (`PT-BR`) | English Companion |
| :--- | :--- | :--- |
| **Overview** | [`README.md`](../../README.md) | [`en/README.en.md`](./en/README.en.md) |
| **Architecture & Rendering Flow** | [`arquitetura.md`](./arquitetura.md) | [`arquitetura.en.md`](./arquitetura.en.md) |
| **Build & Publish System** | [`sistema-build.md`](./sistema-build.md) | [`sistema-build.en.md`](./sistema-build.en.md) |
| **WebGPU / WebGL2 Rendering Backends** | [`backends-renderizacao.md`](./backends-renderizacao.md) | [`backends-renderizacao.en.md`](./backends-renderizacao.en.md) |
| **Browser Platform & XML UI** | [`plataforma-navegador.md`](./plataforma-navegador.md) | [`plataforma-navegador.en.md`](./plataforma-navegador.en.md) |
| **CryEngine & REA Audit + Classic 5.0 Opcodes** | [`auditoria-cryengine-rea.md`](./auditoria-cryengine-rea.md) | [`auditoria-cryengine-rea.en.md`](./auditoria-cryengine-rea.en.md) |
| **Multi-Client Compatibility** | [`compatibilidade-clientes.md`](./compatibilidade-clientes.md) | [`compatibilidade-clientes.en.md`](./compatibilidade-clientes.en.md) |
| **Installation & Standalone Execution** | [`instalacao.md`](./instalacao.md) | [`instalacao.en.md`](./instalacao.en.md) |
| **`.env` & Runtime Configuration** | [`configuracao.md`](./configuracao.md) | [`configuracao.en.md`](./configuracao.en.md) |
| **Cloudflare & Website Integration** | [`integracao-web.md`](./integracao-web.md) | [`integracao-web.en.md`](./integracao-web.en.md) |
| **Visual Design System & Branding** | [`design-system.md`](./design-system.md) | [`design-system.en.md`](./design-system.en.md) |
| **Discord Webhooks & Telemetry** | [`webhooks-discord.md`](./webhooks-discord.md) | [`webhooks-discord.en.md`](./webhooks-discord.en.md) |
| **Validation Matrix & Evidence** | [`matriz-validacao.md`](./matriz-validacao.md) | [`matriz-validacao.en.md`](./matriz-validacao.en.md) |
| **Development, Testing & CI Governance** | [`desenvolvimento-testes.md`](./desenvolvimento-testes.md) | [`desenvolvimento-testes.en.md`](./desenvolvimento-testes.en.md) |
| **Release Process** | [`processo-release.md`](./processo-release.md) | [`processo-release.en.md`](./processo-release.en.md) |
| **UI WebPort Package (`z_UI_WebPort.pak`)** | [`customizacao-ui.md`](./customizacao-ui.md) | [`customizacao-ui.en.md`](./customizacao-ui.en.md) |
| **`Version.dll` Web Adapter (REA)** | [`engenharia-reversa/VERSION_DLL.md`](./engenharia-reversa/VERSION_DLL.md) | [`engenharia-reversa/VERSION_DLL.en.md`](./engenharia-reversa/VERSION_DLL.en.md) |
| **Classic 5.0 Emulator Compatibility** | [`engenharia-reversa/compatibilidade-emulador.md`](./engenharia-reversa/compatibilidade-emulador.md) | [`engenharia-reversa/compatibilidade-emulador.en.md`](./engenharia-reversa/compatibilidade-emulador.en.md) |
| **Legal: Terms, Privacy, Disclaimer, Discord** | [`juridico/`](./juridico/TERMOS.md) | [`juridico/TERMOS.en.md`](./juridico/TERMOS.en.md) |
| **Root Governance Docs** | Repository Root | [`en/`](./en/README.en.md) |
