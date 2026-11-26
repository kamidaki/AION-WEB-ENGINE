# Auditoria dos Codigos-Fonte Reconstruidos da CryEngine

**Diretorio Auditado:** `D:\AION CLASSIC 5.0 - EMULADOR\Ferramentas e Documentos\Códigos bin64`

Esta auditoria inventaria o codigo-fonte real disponivel para recompilacao em WebAssembly (Emscripten/Clang), distinguindo bibliotecas CryEngine completas, stubs especificos do AION e lacunas de implementacao.

---

## 1. Inventario Quantitativo e Arquitetural por Modulo

| Modulo | Arquivos C/C++ | Headers `.h/.hpp` | LOC Modulo (sem `CryCommon`) | `CryCommon` Headers | Responsabilidade Real Observada | Estado dos Fontes | Viabilidade WASM |
| :--- | :---: | :---: | :---: | :---: | :--- | :--- | :--- |
| `Código Fonte - Cry3DEngine.dll` | 246 | 196 | 278.055 | 128 | Motor 3D completo (Crytek 1.x): `.cgf` (`CryStaticModel`, `CIndexedMesh`, `CGeom`), terreno (`CTerrain`, `.h32`), vegetacao, portal/occlusao, particulas + pasta interna `RenderDll` (`Common`, `XRenderNULL`, `XRenderOGL`, `XRenderD3D9`, `XRenderD3D8`, `XRenderPS2`) + binds RTTI `Aion3DEngineBinds.cpp` | `PARCIAL` (base CryEngine completa + `XRenderNULL`/`OGL`/`D3D9`; binds AION e versao CGF `0x0750`/materiais `0x0747` exigem adaptacao) | **Alta** (reutilizar core CGF/terreno/RenderCommon + novo renderer WebGPU; excluir `XRenderD3D9`/`XRenderOGL` fixo) |
| `Código Fonte - Crysystem.dll` | 90 | 109 | 67.418 | 128 | **Dual:** (1) `CrySystem.vcproj` contem Crytek 1.x completo (`System.cpp`, `CryPak.cpp`, `ZipDir*.cpp`, `zlib/` 25 arqs, `XML/` 29 arqs, `XConsole.cpp`, `CPUDetect.cpp`); (2) `BuildCrySystem64.bat` compila apenas o wrapper minimo `AionSystemCore.cpp` | `IMPLEMENTADO` (VFS `ICryPak` + `zlib` + XOR 32B AION em `WebSystemPal.cpp` + decoder Binary XML `0x80` em `AionXmlAion.cpp`) / `PARCIAL` (`XML/` original nao lida `0x80` sem decoder proprio) | **Em producao no WASM** |
| `Código Fonte - CryFont.dll` | 145 | 191 | 134.099 | 128 | Sistema de fontes bitmap/TTF (`CCryFont`, `CFFont`, `FontRenderer`, `FFontXML`) com `FreeType2` completo embutido (133 `.c`, 181 `.h`) | `IMPLEMENTADO` (Fase 4: `freetype2_wasm` compila `FreeType2` autentico com correcao C89 `call_indirect` + `CryFontAion.cpp` lendo `AIONAtreia.ttf` de `fonts.pak` para atlas RGBA8 WebGPU/WebGL2) | **Alta** (em producao no WASM) |
| `Código Fonte - CryAnimation.dll` | 76 | 81 | 35.751 | 128 | Esqueleto, `.cal`, `.caf`, morph targets e skinning (`CryModelGeometryLoader`, `CryBoneHierarchyLoader`, `CrySkinFull`). Possui versao C++ pura (`CrySkinFull::skin`) alem de `CrySkinAMD64.asm`/`SSEUtils.cpp` | `IMPLEMENTADO` (Fase 3: `CrySkinBase`, `CrySkinFull`, `CrySkinBuilder*`, `CryVertexBinding` compilados em `cryanimation_wasm` + parser `.caf` `0x0829` e esqueleto `0x0750` em `CryAnimationAion`) | **Alta** (em producao no WASM) |
| `Código Fonte - CryPhysics.dll` | 34 | 38 | 31.600 | 128 | Simulacao fisica CryEngine (BV trees, rigid bodies, raycasts, geometrias fisicas). Possui guards `WIN64`/`LINUX64`, com trecho `__asm`/`__declspec(naked)` em `matrixnm.cpp` e `utils.h` | `IMPLEMENTADO` (`33` fontes compilados em `cryphysics_wasm` com guards `__EMSCRIPTEN__`, terreno `CHeightfield` via `SetHeightfieldData`, caixas e `RayWorldIntersection`) | **Alta** (em producao no WASM) |
| `Código Fonte - CryMovie.dll` | 29 | 38 | 19.208 | 128 | Sequencias cinematics/camera/material tracks (`CMovieSystem`, splines). `AionMovieTracks.cpp` possui 50 linhas basicas | `PARCIAL` (`#include <io.h>` em `Movie.cpp` e `WIN32`) | **Alta** |
| `Código Fonte - CryScriptSystem.dll` | 36 | 30 | 17.466 | 128 | Binding Lua completo com fonte integral de **Lua 4.1 (alpha)** (`49` arquivos em `LUA/`) | `IMPLEMENTADO` (Fase 4: `26` fontes C `LUA/` + `vectorlib.c` compilados em `lua41_wasm` + `CryScriptAion.cpp` com hooks `ICryPak` e binds C++ `aion_*`; AION 5.0 adicional usa `ScriptDLL64.dll` C++) | **Muito Alta** (em producao no WASM) |
| `Código Fonte - CryEntitySystem.dll` | 13 | 9 | 11.645 | 128 | Gerenciador de entidades (`CEntitySystem`, `CEntity`, `IDGenerator`, iteradores) | `IMPLEMENTADO` (`IDGenerator.cpp` compilado em `cryentity_wasm` gerenciando `EntityId` no runtime Fase 3 e entidades replicadas `CIDGenerator` de `AionNetAion` na Fase 5) | **Muito Alta** (em producao no WASM) |
| `Código Fonte - CrySoundSystem.dll` | 14 | 22 | 10.906 | 128 | Gerenciador de som/musica (`CSoundSystem`, `ADPCMDecoder`, `OGGDecoder`, `PCMDecoder`) ligado a `fmodex64.lib` proprietaria e `.lib` estaticas de Ogg/Vorbis | `IMPLEMENTADO` (Fase 4 — PAL Web: `CrySoundAion.cpp` substitui `fmodex64.dll` com parser nativo `OggS`/Vorbis e fila 2D/3D/BGM para `WebAudioSoundBridge.js` via `AudioContext`/`PannerNode`) | **Alta** (em producao via Web Audio PAL) |
| `Código Fonte - CryInput.dll` | 10 | 10 | 9.348 | 128 | Entrada teclado/mouse/controle via `dinput8.lib` e `USER32.dll` | `IMPLEMENTADO` (Fase 4 — PAL Web: `CWebInput : public IInput` em `CryInputAion.cpp` mapeia teclado DOM, mouse/PointerLock e Gamepad API para `XKEY_*` e ActionMap no WASM) | **Alta** (em producao via DOM/Gamepad PAL) |
| `Código Fonte - Game.dll (INCOMPLETO - 3%)` | 40 | 59 | 30.117 | 0 | Contem `CreateGameInstance` e esqueletos minimos RTTI (`Game.cpp` etc.). Nao contem logica de combate/quests completa | `PARCIAL` (Fase 5 implementa `AionNetAion.cpp` + `AionXmlAion.cpp` cobrindo `LoginCrypt`/`GameCrypt` 5.0, XML `0x80`, `materials.xml` e replicacao `CIDGenerator`; gameplay de combate, inventario e quests segue pendente) | **Modular clean-room** (protocolo ativo em WASM) |
| `Código Fonte - Version.dll` | 9 | 13 | 7.822 | 0 | Proxy DLL Win64 de `version.dll` com hooks Win32 para ocultar janela do `Aion.bin`, evitar encerramento abrupto (`ExitProcess`) e expor SHM para `aion_bridge.exe`. Hash compila identico ao `version.dll` do cliente | `OBSOLETO` para a meta WebGPU/WASM (util apenas para cliente desktop legado) | **Nao aplicavel** (componente exclusivo Windows PE) |

---

## 2. Submodulos Internos de `RenderDll` (Dentro de `Cry3DEngine.dll`)

O repositorio nao tem pasta separada para renderizadores; `RenderDll\` reside dentro de `Código Fonte - Cry3DEngine.dll\RenderDll\`:

- **`RenderDll\Common\`**: Contem `DDSImage.cpp` (`CImageDDSFile`), carregamento de texturas BMP/TGA/JPG/PCX, `CLeafBuffer`, parser de `.cg`/shader scripts e `RendElements\`. **Altamente reaproveitavel** para preparar buffers e texturas em C++ antes do upload para WebGPU.
- **`RenderDll\XRenderNULL\`**: Implementacao headless completa da interface virtual `CRenderer` (`CNULLRenderer` — ~2,4k LOC). Serve de **esqueleto oficial** para derivar o novo backend `CWebGPURenderer` / `CRALRenderer` sem dependencias Win32.
- **`RenderDll\XRenderOGL\`**: Renderizador desktop OpenGL 1.x (~71,6k LOC) acoplado a `wgl*`, extensoes antigas NVIDIA `NVParse` (register combiners) e NVIDIA Cg runtime. **Inviavel** para uso direto em WebGPU/WebGL2 sem reescrita massiva.
- **`RenderDll\XRenderD3D9\`** e `XRenderD3D8\` / `XRenderPS2\`: Exclusivos Windows DirectX / PlayStation 2; **nao portaveis** ao navegador.

---

## 3. Consistencia de `CryCommon` e Dependencias Nativas

### 3.1 Unificacao de `CryCommon`

Uma comparacao por hash SHA-256 de todos os 134 arquivos unicos em `CryCommon/` nos 10 modulos mostrou:
- **129 headers identicos bit-a-bit.**
- Apenas **5 arquivos divergem**: `CryCommon.vcproj`, `ProjectDefines.h` (flags `_DATAPROBE` e `NOT_USE_*`), `ISound.h` (apenas `#ifdef PlaySound / #undef PlaySound` no `CrySoundSystem`), `StlUtils.h` (diferenca trivial de espacamento) e `Cry_Math.h`.
- **Detalhe critico em `Cry_Math.h`:** O `CryCommon\Cry_Math.h` dentro de `Cry3DEngine` usa `sinf`/`cosf`/`cos`/`sin` padrao C (`cry_sinf`, `cry_cosf`), enquanto `CrySystem\CryCommon\Cry_Math.h` declara funcoes assembly externas `fastsincosf`/`fastsinf`/`fastcosf`. Portanto, **o `CryCommon` de `Cry3DEngine` deve ser a raiz canonica unificada** para compilacao WebAssembly.

### 3.2 Classificacao de Dependencias Especificas de Plataforma

1. **Win32 API (`windows.h`, `winmm.lib`, `LoadLibraryA`, `GetProcAddress`, `CriticalSection`, `VirtualAlloc`, `_findfirst`):** Concentradas em `platform.h` / `CryLibrary.h` / `SystemInit.cpp`. O proprio codigo ja possui estrutura `#if defined(LINUX)` / `LINUX64` em `LinuxSpecific.h` e `Linux64Specific.h`, facilitando a introducao de `#elif defined(__EMSCRIPTEN__)` (`WebSpecific.h`) mantendo `#if defined(WIN32)` intacto.
2. **Assembly / SIMD:** Unico `.asm` externo e `CryAnimation\CrySkinAMD64.asm` (fallback C++ `CrySkinFull::skin` ja existe em `CrySkinFull.h`). Blocos inline `__asm` encontrados em `Cry3DEngine\cbuffer.h` e `terrain_hmap.cpp` ja possuem `#else` em C++; `CryPhysics\matrixnm.cpp` (`PIII_SSE`) e `CryPhysics\utils.h` (`GetTicks`/`float2int`) e `CrySoundSystem\OGGDecoder.cpp` (`__rdtsc`) exigem apenas guarda `#if !defined(__EMSCRIPTEN__)` com implementacao C++.
3. **Bibliotecas Terceiras:**
   - **Em fonte C dentro do repositorio:** `zlib` (`Crysystem.dll\zlib`, 25 arqs), `Expat/NanoXML` (`Crysystem.dll\XML`, 29 arqs), `FreeType2` (`CryFont\FreeType2`, 133 `.c` / 181 `.h`), `Lua 4.1` (`CryScriptSystem\LUA`, 49 arqs). **Portaveis imediatamente.**
   - **Binario proprietario sem fonte:** `fmodex64.lib/.dll` (`CrySoundSystem`), `d3d9.dll` + `d3dx9_38.dll` (`XRenderD3D9`), `dinput8.lib` (`CryInput`), NVIDIA Cg (`XRenderOGL`). **Exigem substituicao pelo Browser PAL.**
