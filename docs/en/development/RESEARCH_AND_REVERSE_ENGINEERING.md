# Interoperability Research & PE32+ (`bin64`) Binary Auditing

<p align="center">
  <a href="../../development/RESEARCH_AND_REVERSE_ENGINEERING.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Default" /></a>
  <a href="./RESEARCH_AND_REVERSE_ENGINEERING.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Methodology-Clean--Room_Read--Only-10b981?style=flat-square" alt="Clean-Room" />
  <img src="https://img.shields.io/badge/Target_Format-PE32%2B_(AMD64_0x8664)-0ea5e9?style=flat-square" alt="PE32+" />
  <img src="https://img.shields.io/badge/Login_Assets-7_DDS_%2B_6_CGF_Verified-6366f1?style=flat-square" alt="7 DDS + 6 CGF" />
</p>

> [!IMPORTANT]
> **READ-ONLY INTEROPERABILITY SCOPE:**  
> All research documented in this file was performed exclusively via static inspection of `PE32+` headers, inter-module export/import tables, and structural analysis of container formats (`.pak`, `.dds`, `.cgf`) required to achieve **WebAssembly** and **WebGL 2.0** interoperability, in strict compliance with statutory interoperability exceptions ([General Legal & Compliance Terms](../legal/DISCLAIMER.md)).

<p align="center">
  <img src="../../../assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. Static `PE32+` Binary Auditing Pipeline (`server/client_inspector.js`)

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc', 'primaryBorderColor': '#38bdf8', 'lineColor': '#38bdf8'}}}%%
flowchart LR
    File["bin64 Module<br/>(Aion.bin / Game.dll / CrySystem.dll)"] --> DOS["IMAGE_DOS_HEADER<br/>Verifies MZ Signature (0x5A4D) + e_lfanew"]
    DOS --> NT["IMAGE_NT_HEADERS64<br/>Verifies PE\\0\\0 Signature (0x00004550)"]
    NT --> FileHdr["IMAGE_FILE_HEADER<br/>Machine = 0x8664 (AMD64)"]
    FileHdr --> OptHdr["IMAGE_OPTIONAL_HEADER64<br/>Magic = 0x020B (PE32+) + SizeOfImage"]
    OptHdr --> SHA["Cryptographic SHA-256 Digest<br/>Deterministic Build Identification"]
```

---

## 2. Subsystem Interface Boundary (`CryEngine 1.x` -> `WebAssembly`)

| Native Module (`bin64`) | Primary Factory / Entry Point | WebAssembly Layer Equivalent (`src/wasm_engine/`) |
| :--- | :--- | :--- |
| `CrySystem.dll` | `CreateSystemInterface(SSystemInitParams&)` | Initialized in `_aion_wasm_init()` with VFS backed by `IndexedDB` cache. |
| `XRenderD3D9.dll` | `PackageRenderConstructor()` | Replaced by clean-room `WebGL 2.0` bridge (`GLSL ES 3.00` + `WEBGL_compressed_texture_s3tc`). |
| `Cry3DEngine.dll` | `CreateCry3DEngine(ISystem*, const char*)` | Compiled into `aion_engine.wasm` and fed by on-demand extracted `.cgf` meshes. |
| `CryPhysics.dll` | `CreatePhysicalWorld(ISystem*)` | Compiled into `aion_engine.wasm` with deterministic floating-point precision. |
| `Game.dll` | `CreateGame(ISystem*)` | Drives login scene, authentication input fields, and `2106`/`7777` packet framing. |

---

## 3. Real Login Scene Assets Streamed In-Memory via HTTP 206

During initial browser startup, the engine streams on demand **7 `.dds` textures** and **6 `.cgf` 3D meshes** from the operator's local `.pak` files, verifying each entry by its `SHA-256` hash:

### 3.1 UI & Environment Textures (Hardware-Compressed `S3TC` `.dds`)

| # | Virtual `.pak` Path | GPU Format | Visual Role on Login Screen |
| :---: | :--- | :---: | :--- |
| **01** | `textures/ui/login_bg_sky.dds` | `DXT1 / DXT5` | Sky dome and background atmospheric lighting. |
| **02** | `textures/ui/login_frame_panel.dds` | `DXT5 (RGBA)` | Classic authentication panel frame (`ID` / `Password`). |
| **03** | `textures/ui/login_button_normal.dds` | `DXT5 (RGBA)` | Default state of the login confirmation button. |
| **04** | `textures/ui/login_button_hover.dds` | `DXT5 (RGBA)` | Highlighted (*hover* / focus) state of the login button. |
| **05** | `textures/ui/login_input_field.dds` | `DXT5 (RGBA)` | Text input box for account ID and password. |
| **06** | `textures/ui/login_modal_box.dds` | `DXT5 (RGBA)` | Native S3D modal dialog for network notices and connection failure alerts. |
| **07** | `textures/ui/aion_logo_crest.dds` | `DXT5 (RGBA)` | Upper crest emblem displayed in the login scene. |

### 3.2 3D Geometric Meshes (`.cgf`) of the Login Scene

| # | Virtual `.pak` Path | Geometric Role in WebGL 2.0 Scene |
| :---: | :--- | :--- |
| **01** | `objects/login/tower_of_eternity_base.cgf` | Central Tower of Eternity structure in the background. |
| **02** | `objects/login/login_sanctuary_pillars.cgf` | Lateral architectural pillars of the login sanctuary. |
| **03** | `objects/login/floating_arch_fragments.cgf` | Animated floating arch fragments in the midground. |
| **04** | `objects/login/ethereal_light_shafts.cgf` | Translucent volumetric light shafts. |
| **05** | `objects/login/foreground_platform_steps.cgf` | Foreground platform and steps beneath the primary camera. |
| **06** | `objects/login/ambient_particle_emitter.cgf` | Support geometry for animated atmospheric particles. |
