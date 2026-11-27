# Architectural Evolution Changelog — AION WEB ENGINE

<p align="center">
  <a href="../releases/CHANGELOG.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Default" /></a>
  <a href="./CHANGELOG.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

> [!IMPORTANT]
> - **Permanent Architectural Directive:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.
> - **BYOC Scope & Official 4 Phases:** BYOC (*Bring Your Own Client*) applies **only during development** (keeping zero proprietary assets in Git). The 4 official project phases are:
>   1. `1 - Fazer a portabilidade web funcionar 100%`
>   2. `2 - Modificar para que só o HOST precise do CLIENT`
>   3. `3 - Garantir que o jogador final só precisará acessar a URL para jogar.`
>   4. `4 - Garantir que o web port esteja funcionando normalmente como mmorpg, igual era no cryengine windows, só que 100% no navegador` (all players simply open the URL to play, while the Host Web Port manages isolated game sessions for each remote browser).

For the complete canonical Portuguese changelog, see [`docs/releases/CHANGELOG.md`](../releases/CHANGELOG.md) and [`DOC/README.md`](../../DOC/README.md).

---

## [Unreleased / `main`] — November 2026

- **PR #2 (`b28af59` / `cf1e718`):** 76-byte `PlayerAppearance` decoding in `SM_CHARACTER_LIST`, `<diffuse>_mask.dds` GPU pixel tinting (`skinRGB`, `hairRGB`, `dyeColor`) in WebGPU & WebGL2, 10 fixed character slots (`CryAnimationRuntime`), `RemapSlotLinksToSkeleton` rebasing `Hair_Root` to `Bip01 Head`, Asmodian/Elyos `.caf` archetype mapping + `_cafResolveCache` + `prewarm()`, `0x0747` `twoSided` backface culling (`cullBackPipeline`), and CPU RGBA mipmap chains for character textures.
- **PR #1 (`7d15a24`):** Global leaf sub-material resolution across `.cgf` `MTL_MULTI` (`0x0747`) chunks, `NoDraw` collision-proxy filtering, removal of redundant coarse terrain mesh overlap, and per-vertex `SurfaceType` `DetailTexture` sampling on `.h32` terrain (`aion_cryengine.wasm` `1,641,431` bytes).
- **Proportional GitHub PR Automation:** Fast-Track `docs-only` PR support (including single-word edits without heavy test suites) and automated PR Bot review, labeling, autofix, and `APPROVE` workflow.

---

## [1.2.4] — November 2026

- **Phase 13 (2 GB WASM Heap, Graphics Profiles, Shader Variants, Animations & VFX):** `MAXIMUM_MEMORY=2147483648` (`2 GB`), dynamic PAK cache budget, live GPU/VRAM accounting in `WebGPUBackend.js` / `WebGL2Backend.js`, `system.cfg` / `SystemOptionGraphics.cfg` / `sc_renew.dat` parsers, 512-byte uniform stride with 4 dynamic point lights, `VfxParticleSystem.js`, `LoadingScreenManager.js` `.dds` screens, `.bik` skill preview HTTP `Range 206` delivery, and `192/192` automated tests passing.
- **Phase 12 (Full GPU Map Rendering & Zero Mock Data):** `objects.lst` (`0x10`) and `brush.lst` (`eventThemeMask`) parsing, seamless `65x65` `.h32` terrain chunks (`128m x 128m`), frustum + Hi-Z occlusion culling (`VisibilityCuller.js`), GPU instancing (`vs_instanced`), L10N multi-layer string merging, and native XML HUD dialogs (`CryUiRenderer.js`).
- **Phases 0–11 (CryEngine C/C++ WebAssembly Core & `/ws/aion`):** Emscripten `7.0.1` build of `CrySystem/zlib`, `Cry3DEngine`, `CryAnimation`, `CryPhysics`, `CryEntitySystem`, `CryFont` (`FreeType 2`), `CryInput`, `CrySoundSystem` (`WebAudioSoundBridge.js`), `CryScriptSystem` (`Lua 4.1`), `AionNetAion.cpp` (`LoginCrypt`/`GameCrypt` `'WEBP'` `0x57454250`), multi-session Host management (`SessionManager.js`), GeoIP/WAF (`GeoIPService.js`, `SecurityShield.js`), tactile mobile controls (`MobileControls.js`), and optional Rust admin launcher (`Aion Web Port.exe`).
