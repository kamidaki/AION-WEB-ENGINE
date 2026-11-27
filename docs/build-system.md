# Sistema de Compilacao e Toolchain

## 1. Inventario do Ambiente e Ferramentas Atuais

| Ferramenta | Estado Inicial no Host | Uso |
| :--- | :--- | :--- |
| **Node.js** (`v26.12.1`) | `IMPLEMENTADO` | Servidor HTTP/WS estatico e executor de testes (`node --test`) |
| **Python** (`3.13.0`) | `IMPLEMENTADO` | Scripts auxiliares (`PakExtractor.py`, automacoes de auditoria) |
| **Git** (`2.48.1`) | `IMPLEMENTADO` | Controle de versao e clonagem do `emsdk` |
| **Rust / Cargo** (`1.95.0`) | `IMPLEMENTADO` | Compila o launcher e painel administrativo desktop `Aion Web Port.exe` (`launcher/`) |
| **MSVC (`cl.exe`), CMake & Ninja** (Visual Studio 2022) | `IMPLEMENTADO` | Toolchain nativa auxiliar e suporte de build Windows |
| **Emscripten SDK (`emcc` / `em++` `7.0.1`)** | `IMPLEMENTADO` (C:\tools\emsdk) | Toolchain ativa via `scripts/build_wasm.bat` + `engine-wasm/CMakeLists.txt` gerando `public/wasm/aion_cryengine.wasm` (`1.641.431` B) e `.js` (`83.673` B) |

---

## 2. Configuracao dos Scripts de Build

### 2.1 Scripts do Repositorio
- `package.json`: scripts `start`, `extract` (`python server/PakExtractor.py`) e `test*` (`node --test --test-concurrency=1 tests`).
- `scripts/build_release.js`: compila o launcher desktop `Aion Web Port.exe` via Cargo release (`launcher/Cargo.toml`) e empacota os binarios e assets estaticos WebGPU/WASM para distribuicao.

### 2.2 Scripts Originais dos Fontes CryEngine (`Códigos bin64`)
Todos os 11 scripts `Build64.bat` / `BuildCrySystem64.bat` examinados invocam `cl.exe` (x64 MSVC) com flags `/D_WINDOWS /DWIN64`. Notavelmente:
- `BuildCrySystem64.bat` NAO compila o projeto completo `CrySystem.vcproj` (`CryPak.cpp` + `ZipDir` + `zlib` + `XML`), compilando apenas `AionSystemCore.cpp` (wrapper minimo). Para o port WASM, e obrigatorio usar os arquivos listados em `CrySystem.vcproj` + o hook `.pak` XOR do AION.

### 2.3 Toolchain Ativa Emscripten / CMake (`engine-wasm/` + `scripts/build_wasm.bat`) — `IMPLEMENTADO`

O pipeline ativo utiliza **Emscripten `7.0.1` (`emcmake.exe` + CMake + Ninja)** mantendo intocados os arquivos originais em `D:\AION CLASSIC 5.0 - EMULADOR`:
1. Instalacao isolada em `C:\tools\emsdk`, ativada automaticamente por `scripts/build_wasm.bat`.
2. Raiz [CMakeLists.txt](../engine-wasm/CMakeLists.txt) em `engine-wasm/`:
   - Compila as bibliotecas estaticas `cryphysics_wasm` (`33` fontes C++ de `Código Fonte - CryPhysics.dll` com guards `__EMSCRIPTEN__` + fix de pointer provenance UB em `Vec3_tpl::permutated`/`Vec2_tpl::operator[]`), `cryanimation_wasm` (`5` fontes `CrySkin*`/`CryVertexBinding` de `Código Fonte - CryAnimation.dll` + `CryAnimationBridge.cpp`), `cryentity_wasm` (`IDGenerator.cpp` de `Código Fonte - CryEntitySystem.dll`), `freetype2_wasm` (`17` unidades C modulares do `FreeType2` embutido em `Código Fonte - CryFont.dll` com assinaturas normalizadas para `call_indirect` do WASM sem mutar o diretorio original) e `lua41_wasm` (`26` arquivos C de `Lua 4.1 alpha` + `vectorlib.c` de `Código Fonte - CryScriptSystem.dll` com `DEBUG_BREAK` sanitizado em staging).
   - Liga no executavel final `9` fontes C originais `CrySystem/zlib/*.c`, `5` fontes C++ originais `Cry3DEngine` (`Geom.cpp`, `Node.cpp`, `Helper.cpp`, `Light.cpp`, `File.cpp`) e `13` modulos Web PAL/bridge (`WebSystemPal.cpp` com orcamento dinamico de cache PAK + sonda OOM em tempo de execucao e helpers multi-camada L10N, `CryStaticModelAion.cpp`, `DdsDecoder.cpp`, `TerrainH32.cpp`, `CryAnimationAion.cpp`, `CryPhysicsSceneAion.cpp`, `CryFontAion.cpp`, `CryInputAion.cpp`, `CrySoundAion.cpp`, `CryScriptAion.cpp`, `AionXmlAion.cpp`, `AionNetAion.cpp`, `CryWasmExports.cpp`).
   - Copia `CryCommon/`, `CryPhysics`, `CryAnimation`, `CryEntitySystem/IDGenerator.*`, `FreeType2/` e `CryScriptSystem/LUA/` para a pasta de build `engine-wasm/build-wasm/` aplicando adaptacoes C/C++ estritas para WASM32 sem alterar os fontes originais em `Códigos bin64`, priorizando `engine-wasm/pal/`.
3. Artefatos gerados publicados em `public/wasm/`:
   - `aion_cryengine.wasm` (`1.641.431` bytes — atualizado com PR #1 e PR #2: sub-materiais CGF globais, `NoDraw`, `PlayerAppearance` 76B, `10` slots esqueleticos e rebasing `Hair_Root -> Bip01 Head`)
   - `aion_cryengine.js` (`83.673` bytes, modulo ES6 `-s MODULARIZE=1 -s EXPORT_ES6=1`)
4. Flags aplicadas: `-std=gnu++14 -O2 -fno-strict-aliasing -DLINUX=1 -DCRY_WASM_BROWSER=1 -fdelayed-template-parsing -s WASM=1 -s ALLOW_MEMORY_GROWTH=1 -s INITIAL_MEMORY=33554432 -s MAXIMUM_MEMORY=2147483648 -s STACK_SIZE=2097152 -s ABORTING_MALLOC=0` (`2 GB`, sem `MEMORY64` e sem pthread obrigatorio).
