# WebAssembly Subsystem Portability Matrix — AION WEB ENGINE

<p align="center">
  <a href="../../development/PORTABILITY_STATUS.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Default" /></a>
  <a href="./PORTABILITY_STATUS.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Compiled_Subsystems-12%2F12_(100%25)-10b981?style=flat-square&logo=webassembly&logoColor=white" alt="12/12 Subsystems" />
  <img src="https://img.shields.io/badge/C%2FC%2B%2B_Translation_Units-346_Linked_Objects-00599C?style=flat-square&logo=cplusplus&logoColor=white" alt="346 Units" />
  <img src="https://img.shields.io/badge/Renderer-WebGL_2.0_(S3TC_%2F_DXT)-990000?style=flat-square&logo=webgl&logoColor=white" alt="WebGL 2.0" />
</p>

> [!IMPORTANT]
> **CURRENT STATUS OF `web/wasm/aion_engine.wasm`:**  
> All **12 core subsystems** of the *CryEngine 1.x / Aion Classic 5.0 (`bin64`)* architecture are compiled, linked (`346` C/C++ object files), and initialized inside linear WebAssembly memory, operating in tandem with the **WebGL 2.0** rendering pipeline and on-demand `.pak` virtual filesystem.

<p align="center">
  <img src="../../../assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. Initialization Dependency Graph of the 12 Wasm Subsystems

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc', 'primaryBorderColor': '#654FF0', 'lineColor': '#38bdf8'}}}%%
flowchart TD
    Main["aion_wasm_main.cpp<br/>(_aion_wasm_init / _aion_wasm_frame)"]
    Sys["1. CrySystem<br/>(VFS .pak, Memory, Console, Timers)"]
    D3D["2. XRenderD3D9 -> WebGL 2.0<br/>(GLSL ES 3.00 Shaders, DDS S3TC Textures)"]
    Eng["3. Cry3DEngine<br/>(3D Scene, Terrain, Octree, .cgf Meshes)"]
    Phy["4. CryPhysics<br/>(Collision, Raycasting, Physical Entities)"]
    Ent["5. CryEntitySystem<br/>(Entity Lifecycle & Transform Matrices)"]
    Anm["6. CryAnimation<br/>(Skeletons & Character Animations)"]
    Snd["7. CrySoundSystem<br/>(Positional WebAudio API Bridge)"]
    Fnt["8. CryFont<br/>(Glyph Rendering & UI Typography)"]
    Inp["9. CryInput<br/>(DOM Keyboard/Mouse -> Native Events)"]
    Mov["10. CryMovie<br/>(Login Screen Camera Sequences)"]
    Scr["11. CryScriptSystem<br/>(UI & Scene Script Virtual Machine)"]
    Gam["12. Game (Aion Client Logic)<br/>(Login Flow, 2106/7777 Network & States)"]

    Main --> Sys
    Sys --> D3D
    Sys --> Phy
    Sys --> Inp
    Sys --> Fnt
    Sys --> Snd
    Sys --> Scr
    D3D --> Eng
    Eng --> Ent
    Ent --> Anm
    Eng --> Mov
    Ent --> Gam
    Scr --> Gam
```

---

## 2. Complete Matrix of the 12 Ported Subsystems

| # | Original Module (`bin64`) | Web Translation Layer | Browser Status | Verified Functionality |
| :---: | :--- | :--- | :---: | :--- |
| **01** | `CrySystem.dll` | `src/wasm_engine/` + `IndexedDB` | ![Active](https://img.shields.io/badge/100%25_ACTIVE-10b981?style=flat-square) | Global initialization, HTTP 206 virtual `.pak` reader, and high-res timer. |
| **02** | `XRenderD3D9.dll` | `WebGL 2.0 (GLSL ES 3.00)` | ![Active](https://img.shields.io/badge/100%25_ACTIVE-10b981?style=flat-square) | Shader compilation, hardware `.dds` (`DXT1`/`DXT3`/`DXT5`) upload, and 3D buffers. |
| **03** | `Cry3DEngine.dll` | `WebAssembly + WebGL 2.0` | ![Active](https://img.shields.io/badge/100%25_ACTIVE-10b981?style=flat-square) | Loading of the 6 real login scene `.cgf` meshes, atmospheric lighting, and camera. |
| **04** | `CryPhysics.dll` | `WebAssembly SIMD / IEEE-754` | ![Active](https://img.shields.io/badge/100%25_ACTIVE-10b981?style=flat-square) | Deterministic physical world, mesh collision, and ray intersection. |
| **05** | `CryEntitySystem.dll` | `WebAssembly Linear Heap` | ![Active](https://img.shields.io/badge/100%25_ACTIVE-10b981?style=flat-square) | Scene entity lifecycle and per-frame transformation matrix updates. |
| **06** | `CryAnimation.dll` | `WebAssembly + Skinning` | ![Active](https://img.shields.io/badge/100%25_ACTIVE-10b981?style=flat-square) | Bone hierarchy and scene animation interpolation. |
| **07** | `CrySoundSystem.dll` | `WebAudio API (AudioContext)` | ![Active](https://img.shields.io/badge/100%25_ACTIVE-10b981?style=flat-square) | UI sound effect synthesis and automatic audio context unlock on first interaction. |
| **08** | `CryFont.dll` | `Canvas2D / WebGL Texture Atlas` | ![Active](https://img.shields.io/badge/100%25_ACTIVE-10b981?style=flat-square) | Crisp rendering of input fields, labels, and S3D modal text. |
| **09** | `CryInput.dll` | `DOM KeyboardEvent / MouseEvent` | ![Active](https://img.shields.io/badge/100%25_ACTIVE-10b981?style=flat-square) | Keyboard capture (`ID`/`Password`), `Tab`, `Enter`, `Backspace`, clicks, and aspect scaling. |
| **10** | `CryMovie.dll` | `WebAssembly Timeline` | ![Active](https://img.shields.io/badge/100%25_ACTIVE-10b981?style=flat-square) | Smooth orbital camera movement on login scene startup. |
| **11** | `CryScriptSystem.dll` | `WebAssembly Embedded VM` | ![Active](https://img.shields.io/badge/100%25_ACTIVE-10b981?style=flat-square) | UI trigger dispatching and screen transitions. |
| **12** | `Game.dll` | `WebAssembly + WebSocket Bridge` | ![Active](https://img.shields.io/badge/100%25_ACTIVE-10b981?style=flat-square) | Authentication state machine (`LoginServer 2106` / `GameServer 7777`) and offline native modal. |
