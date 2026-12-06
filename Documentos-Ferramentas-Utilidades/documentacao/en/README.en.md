# AION WEB PORT — AION WEB ENGINE

English version: [Portuguese version](../../../README.md)

<p align="center">
  <img src="../../../Código Fonte - Aion Web Port/frontend/assets/icons/logo-512x512.png" alt="AION WEB ENGINE — LOST ACADEMY GROUP" width="180" />
</p>

<p align="center">
  <a href="../indice.en.md">Documentation (EN)</a> |
  <a href="../indice.md">Documentação Técnica (PT-BR)</a> |
  <a href="../arquitetura.en.md">Architecture</a> |
  <a href="../sistema-build.en.md">Build &amp; Publish</a> |
  <a href="../matriz-validacao.en.md">Validation Matrix</a> |
  <a href="https://aionlostacademy.com/">Web Portal</a>
</p>

> [!IMPORTANT]
> **NON-NEGOTIABLE ARCHITECTURAL DIRECTIVES:**
> 1. **100% Browser-Native Execution:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"` (zero remote frame or video streaming). All 3D graphics (**WebGPU / WebGL 2.0**), **CryPhysics**, spatial audio (**Web Audio + ADPCM**), CryEngine asset decoding, and binary packet cryptography run locally inside the player's browser in **WebAssembly (`C++20`)**.
> 2. **Development-Only BYOC & Official 4-Phase Roadmap:**
>    - `1 - Fazer a portabilidade web funcionar 100%`
>    - `2 - Modificar para que só o HOST precise do CLIENT`
>    - `3 - Garantir que o jogador final só precisará acessar a URL para jogar.`
>    - `4 - Garantir que o web port esteja funcionando normalmente como mmorpg, igual era no cryengine windows, só que 100% no navegador`
> 3. **Zero Proprietary Assets in Git:** Original `.pak`, `.dll`, and `Aion.bin` client files are never committed to this repository (only open UI custom package [`z_UI_WebPort.pak`](../../ferramentas/customizacao-ui/z_UI_WebPort.pak) is tracked).

---

## 1. Overview & Architecture

Maintained by **Lost Academy Group** at [github.com/kamidaki/AION-WEB-ENGINE](https://github.com/kamidaki/AION-WEB-ENGINE) (Release **`1.2.9`**), **AION WEB PORT — AION WEB ENGINE** pairs a clean **Host Web Port** (`backend/server.js` + `Aion Web Engine.exe`) with an Emscripten-compiled CryEngine WebAssembly client running directly inside modern browsers.

Only the Host maintains read-only access to local client packages (`AION_CLIENT_PATH`). End players visit the web URL without installing any native client or configuring local directories.

```mermaid
flowchart LR
    DEV["Código Fonte - Aion Web Port/<br/>(backend, frontend, engine, launcher)"] -->|"build and publish.bat"| VERIFY["Full Validation<br/>(npm test + cargo test)"]
    VERIFY -->|"100% Passing"| DIST["Compilação Final/<br/>(Standalone Production Bundle)"]
    DOCS["Documentos-Ferramentas-Utilidades/<br/>(documentacao, testes, ferramentas, diagramas)"] -.->|"Supports"| DEV
```

---

## 2. Implemented & Verified Subsystems vs Partial / Pending Scope

- **Implemented & Verified:** C++20 WebAssembly core (`-O3 -flto -msimd128`, `2GB` heap limit, `374` exports, `CryPhysics` trimeshes + `stepHover = 0.42f`, humanoid NPC `<appearance>` + `<visible_equipments>`), modular WebGPU/WebGL2 RAL (`js/ral/{shaders,webgpu,webgl2}/`, native BCn mipmaps, NDC `[0,1]`/`[-1,1]` parity, CSM shadows, HDR MSAA 4x + Bloom, 64B GPU skinning, multi-layer SkyDome, dedicated dark-sapphire Studio Portrait pass, O(1) VFS entry index delivering `39–49 FPS` in `lc1a` Sanctum Gate, VRAM LRU), Lobby Stages 0–4 (Splash/Loading tips, 3D Login, EULA, Server Select, 8-slot Sanctuary, 76B Character Creator), core HUD (status frame, 3 quickbars with O(1) `.dds` icons, Target Frame, cropped `NewMap` Radar, Inventory `[I]` 9x3 + Cube 1 locked bars, Profile `[P]` `Info` tab, Skills `[K]`, Quests `[J]`, Map `[M]`, Menu `[O]`, floating transparent chat), `CryMovieAion`, `MusicSystem` ADPCM audio, Authoritative Host VFS Range 206, `/sw.js` + OPFS cache, Login/Game/Chat `:10241` proxy, modular admin dashboard (`/admin`), and unified Desktop Launcher (`Aion Web Engine.exe`).
- **Partially Implemented / Pending Native Parity:** Full C++ source audit and equivalence matrix of `Version.dll`; genuine `Fly Gauge` markers/drain driven by live `SM_FLY_TIME` data; complete Profile sub-tabs (`Stigma`, `Rank / Competition`, `Title`, `Account Information`, `Detailed Attributes`, `Equipment Sets`); full native CryEngine XML & `font/` interpreter fidelity; unified HUD conditional visibility controller; systematic live combat & animation validation in `Poeta` / `Inggison` Dummy; removal of floating non-native Settings/Fullscreen shell icons in favor of native `Options -> Graphics` + `F11` Fullscreen/Windowed + strict browser input isolation; pre-boot browser compatibility gate; Discord Activity runtime adaptation; dedicated mobile `L10N/MOB` UI pack & Android WebView APK container.
- **Ongoing Expansion:** Auxiliary non-core GameServer opcodes beyond the `93 SM_*` / `58 CM_*` core gameplay domains remain gracefully ignored.
- **Explicitly Unsupported:** Remote game streaming (`AionHostEngine`, `SceneServer`, `aion_bridge.exe`) and legacy WebGL 1 (`WebGL1Backend.js`) are permanently removed.

---

## 3. Repository Layout

- **`Código Fonte - Aion Web Port/`:** Pure modular source code (`backend/` [27 JS across `runtime/`, `http/`, `routes/`, `session/`, `vfs/`, `updater/`], `frontend/` [93 JS + 15 CSS across `js/app/`, `js/ral/`, `js/wasm/`, `js/scene/`, `js/net/protocol/`, `js/ui/`, `css/modules/` (10 stylesheets), `admin/{modules,styles}/`], and `engine/` [`56` C/C++ units across `src/{core,graphics,animation,physics,data,media,net,exports}/` + `5` CMake modules in `cmake/`], plus `launcher/`, `cloudflare/`, `build and publish.bat`, `package.json`) with zero monoliths > 1,000 lines, zero circular dependencies, and zero compiled outputs mixed inside.
- **`Compilação Final/`:** Standalone production bundle containing `Aion Web Engine.exe`, `backend/`, `frontend/` (with compiled `wasm/aion_cryengine.wasm` & `.js`), `node_modules/` (`--omit=dev`), `release_manifest.json`, `SHA256SUMS`, and `.env.example`.
- **`Documentos-Ferramentas-Utilidades/`:** Bilingual technical docs ([`indice.en.md`](../indice.en.md)), visual diagrams ([`diagramas/`](../../diagramas/)), automated tests ([`testes/`](../../testes/)), utilities ([`ferramentas/`](../../ferramentas/)), release scripts ([`scripts/`](../../scripts/)), and build reports ([`relatorios/`](../../relatorios/)).
- **Root Metadata:** `.env` (gitignored), `.env.example`, `.gitignore`, `CODE_OF_CONDUCT.md`, `CONTRIBUTING.md`, `LICENSE`, `README.md`, `SECURITY.md`, `SUPPORT.md`.

---

## 4. Build, Test & Standalone Execution

```powershell
# Standalone host run
cd "Compilação Final"
node backend/server.js

# Full clean build, test verification & publication from source
cmd /c "Código Fonte - Aion Web Port\build and publish.bat"

# Run Node + WASM automated suite & Rust unit tests
npm --prefix "Código Fonte - Aion Web Port" test
cargo test --manifest-path "Código Fonte - Aion Web Port\launcher\Cargo.toml"
```

---

## 5. Technical Index & Policies

See [`indice.en.md`](../indice.en.md) for architecture, build pipeline, rendering backends, REA forensic audits (`VERSION_DLL.en.md`), validation matrix, security policy, and legal interoperability terms (*AS-IS*, strictly non-commercial, zero individual support).
