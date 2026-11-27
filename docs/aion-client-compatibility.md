# Compatibilidade Multi-Versão e Perfis de Cliente (AION WEB PORT)

> [!NOTE]
> **Arquitetura Independente de Versão e Diretriz Permanente:** O **AION WEB PORT / AION WEB ENGINE** utiliza o cliente **AION Classic 5.0** como **primeira base ativa de desenvolvimento e compatibilidade**, sem vincular a arquitetura a uma única versão. Diferenças de VFS, formatos binários (`.cgf`/`.mtl`), dialetos XML de interface e revisões de protocolo são isoladas em [EngineProfileRegistry.js](../public/js/profiles/EngineProfileRegistry.js), [ClientProfileDetector.js](../server/ClientProfileDetector.js) e `launcher/src/client_profiles.rs`.
> - **Regra Absoluta:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.
> - **Escopo do BYOC:** O uso de BYOC (*Bring Your Own Client*) local pelo usuário aplica-se **apenas durante o desenvolvimento** (mantendo zero ativos proprietários no Git). As fases oficiais do projeto são: `1 - Fazer a portabilidade web funcionar 100%`; `2 - Modificar para que só o HOST precise do CLIENT`; `3 - Garantir que o jogador final só precisará acessar a URL para jogar.`; `4 - Garantir que o web port esteja funcionando normalmente como mmorpg, igual era no cryengine windows, só que 100% no navegador` (gerenciamento central de sessões pelo Host Web Port para cada navegador remoto).

**Diretorio de Referencia de Baseline (Somente Leitura):** `D:\GameForge\aionclassic`

Este documento compara os requisitos binarios, bibliotecas e formatos de dados da primeira base de compatibilidade (**AION Classic 5.0**) com os fontes reconstruidos disponiveis e descreve como perfis alternativos (`aion-4.8-lostacademy`, `aion-classic-legacy`, `aion-generic`) se integram sem `ifs` espalhados pelo código.

---

## 1. Inventario do Cliente Original (`bin64` e Diretorios de Dados)

### 1.1 Estrutura de Diretorios Observada

- `bin64/` (1.160 arquivos) & `bin32/` — Executavel, DLLs da CryEngine e do AION, configs (`config.ini`, `aion.ini` criptografado).
- `Data/` (308 entradas) — Dados XML binarios, animacoes de interface, presets (`UI/UI.pak` etc.).
- `Levels/` (3.157 entradas) — Mapas, heightfields `land_map.h32`, texturas de cobertura `.dds`, iluminacao e entidades (`Levels\login\Level.pak`, `ab1/`, `lf1/` etc.).
- `Objects/` (1.213 entradas) — Modelos estaticos/esqueletos `.cgf`, configuracoes de animacao `.cal`, texturas `.dds`, fisica `.phy`.
- `Textures/` (467 entradas) — Texturas globais, agua, ceu, efeitos.
- `Shaders/` (188 entradas) — `shaders.pak` (5.210 arquivos incluindo `.ext`, `.cfx`, `aliases.txt`) e cache compilado `.cgps` (`D3D9_Auto`/`MRTD`).
- `Sounds/` (240 entradas) — Arquivos de audio Ogg Vorbis (`OggS`) e descritores XML binarios dentro de `.pak`.
- `L10N/` (743 entradas) — Pacotes localizados (`BRA\BRA.pak`, cutscenes `.bik`).

### 1.2 Analise PE/Import/Export via REA (`D:\GameForge\aionclassic\bin64`)

| Binario | Tamanho | SHA-256 Verificado | Empacotado / Assinado | Exports Principais | Imports Chave / Funcao | Equivalencia nos Fontes (`Códigos bin64`) |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| `Aion.bin` | 6.364.960 B | `ad113f945fb6a3f740ee238a84e579829f0af729c62ee7c1214af7e8c540817a` | Sim (`NC Corporation`, `SecureEngineSDK64.dll`) | 0 exports | Apenas `lstrcpy` estatico (import table protegida) | Nao possui fonte reconstruido (substituido pelo host WASM/JS) |
| `Game.dll` | 31.753.496 B | `26dc343465c976c0c0cb81e5fe274811f5cb1ba090fcf7e44f3c7768defbe8e2` | Sim (`NC Corporation`, protegido) | `CreateGameInstance`, `CryModuleGetMemoryInfo` | Logica completa do cliente AION, UI, pacotes, criptografia de rede (`beecrypt64`) | **3% apenas** (`Game.dll (INCOMPLETO - 3%)`) |
| `CrySystem.dll` | 8.079.136 B | `78bca8fb6a0067d52ffd151e3d2987bdaa534f7d7961afee1890fc56c3962224` | Sim (`NC Corporation`, protegido) | 27 exports (`CreateSystemInterface`, `CAionPak`, RTTI AION) | Gerenciador principal, VFS `.pak` XOR, XML | CryEngine 1.x `CrySystem` completo no `.vcproj` + stub `AionSystemCore.cpp` |
| `Cry3DEngine.dll` | 2.436.096 B | `d13cdab19395923afe9ea6207cea381f8b3a37fc73c9e3af664d57f8461adddb` | Nao (`MSVCP140`/`VCRUNTIME140`) | `CreateCry3DEngine`, `CryModuleGetMemoryInfo` | `KERNEL32`, `USER32`, CRT | `Código Fonte - Cry3DEngine.dll` (requer patches para `.cgf` `0x0750` e `.mtl` `0x0747`) |
| `XRenderD3D9.dll` | 5.080.576 B | `26ed04ec74b85e8dc3b3f76d98af2e5c10f674ed5c9a32c293333900ed7b870d` | Nao | `PackageRenderConstructor`, `CryModuleGetMemoryInfo` | `d3d9.dll`, `d3dx9_38.dll`, `WINMM`, `GDI32`, `USER32` | `RenderDll\XRenderD3D9` + `Common` + `XRenderNULL` |
| `CryAnimation.dll` | 1.421.824 B | `c2e9c1be3553a70e4489a95e6c3f8d2b82a9db2e43429db811b2a238b14f4059` | Nao | `CreateCharManager`, `CryModuleGetMemoryInfo` | Animacoes `.cal`/`.caf`, skinning | `Código Fonte - CryAnimation.dll` |
| `CryPhysics.dll` | 1.321.984 B | `e53062aa39caedf01297dfb67f87980288186f8601ac65aee4a6a513d8f934d0` | Nao | `CreatePhysicalWorld`, `CryModuleGetMemoryInfo` | Fisica e colisao | `Código Fonte - CryPhysics.dll` |
| `CryEntitySystem.dll` | 462.336 B | `a65807f4160c029900363a84b6ca1ec600251040f5afd38ce3adea592272cf22` | Nao | `CreateEntitySystem`, `CryModuleGetMemoryInfo` | Entidades de mundo | `Código Fonte - CryEntitySystem.dll` |
| `CryFont.dll` | 608.256 B | `84e2cc1fcea0d82cec3f7a770c7aaec90f479666105944759ee8bda76ba2d63c` | Nao | `CreateCryFontInterface`, `CryModuleGetMemoryInfo` | Textos/fontes TTF | `Código Fonte - CryFont.dll` |
| `CryInput.dll` | 29.184 B | `bcacc1108c698215a81294af3f2348e05d0ccce64596126580b609c049115874` | Nao | `CreateInput`, `CryModuleGetMemoryInfo` | `DINPUT8.dll` (`DirectInput8Create`), `USER32` | `Código Fonte - CryInput.dll` |
| `CryMovie.dll` | 817.664 B | `696fec26b8571e6f30aa950dc4907d703decbd8404136dc1f499259fd68f00d2` | Nao | `CreateMovieSystem`, `CryModuleGetMemoryInfo` | Cutscenes e tracks | `Código Fonte - CryMovie.dll` |
| `CryScriptSystem.dll` | 190.464 B | `45cffb70e2733c01c47d9d6b7c8a93fef125aaf26a42dedae2dd2d10473b8c59` | Nao | `CreateScriptSystem` | Lua + CRT | `Código Fonte - CryScriptSystem.dll` |
| `CrySoundSystem.dll` | 327.168 B | `8e7bce6268071f3e6708a0ab47608f4de762fa4d0957d7126cbf5de43c6fbeea` | Nao | `CreateSoundSystem`, `CryModuleGetMemoryInfo` | **Importa `fmodex64.dll` (87 funcoes FMOD)** + `ADVAPI32` | `Código Fonte - CrySoundSystem.dll` |
| `ScriptDLL64.dll` | 21.736.960 B | `9af110b159a17f3fcd1430b5078f83ee70aacefdba8f176ff3c9c382639029fa` | Nao (`ScriptDLL64.pdb`) | 1 export (`GetInterface`) | Handlers C++ de quest/NPC do cliente (`squest\event_quest.xml`, `AVIOneQuestScriptNpc`) | Sem fonte reconstruido; precisa implementacao limpa / adaptador |
| `TextEngine.dll` | 78.848 B | `c967552a52992dc6a44e51bf1ce79365add151b7e237e5ddc8ca1fb43858abf8` | Nao (`TextEngine.pdb`) | `FixupText` (`0x18000115e`) | Formatacao/fixup de texto XML/UI em C++ (`KERNEL32`, `VCRUNTIME140`) | Sem fonte reconstruido |
| `beecrypt64.dll` | 155.136 B | `4b46ed036f999f09a457651c96e814d6520c6ee2962694bf921a4715b3cdd1d9` | Nao | 386 exports (RSA, AES, Blowfish, SHA1/256/512, DH) | Criptografia auxiliar | Substituivel por Web Crypto API / criptografia open-source em C |
| `bb64.dll` | 7.025.360 B | `24e5fb34c31daa38c9667113a2c4e3dae7bac56c45f94b086225dbb148c3b859` | Nao (`New_Build_NCGuardBB`) | Anti-cheat NCGuard BlackBox | `WS2_32`, `bcrypt`, `Win` internals | **Nao aplicavel ao navegador** (anti-cheat proprietario Win32) |
| `version.dll` | 335.872 B | `1325a5fafcccd1e470b6b18c0cf18dfd70b310464b121ea403192ce757834da2` | Proxy custom | 25 exports (`VerQueryValue*`, etc.) | Hooks Win32 legados de compatibilidade de cliente | Match SHA-256 exato com `Código Fonte - Version.dll` (regras de protocolo adaptadas em `WebCompatibilityAdapter.js`) |

---

## 2. Divergencias Reais nos Formatos de Arquivo do AION 5.0

Inspecoes binarias diretas realizadas nos arquivos originais `.pak` comprovaram diferencas especificas do AION 5.0 em relacao ao CryEngine 1.x padrao:

### 2.1 Arquivos `.pak` (ZIP Ofuscado NCSOFT)
- **Signatures customizadas no lugar de `PK` (`0x504B`):** Local File Header usa `\xaf\xb4\xfc\xfb`, Central Directory usa `\xaf\xb4\xfe\xfd` e End of Central Directory usa `\xaf\xb4\xfa\xf9`. *(Excecao observada: `bin32\bin32.pak` usa `PK\x03\x04` padrao).*
- **Tabela XOR nos primeiros 32 bytes comprimidos:** Antes do fluxo deflate bruto (`zlib` sem header, `-MAX_WBITS`), os primeiros `min(32, compressed_size)` bytes recebem XOR contra a `AION_XOR_TABLE` indexada por `(compressed_size & 0x3FF) + i` (ja validado em `server/PakExtractor.py`).
- **Implicacao para `CryPak` em C++:** O modulo `ZipDirStructures.cpp` / `ZipDirCacheFactory.cpp` original de `CrySystem` busca apenas `0x06054b50` (`CDREnd`). Na compilacao WASM, `ZipDir` recebe suporte direto aos magics NCSOFT + tabela XOR de 32 bytes.

### 2.2 Modelos `.cgf` e Animacoes `.caf`
Inspecao real de `Objects\pc\lf\mesh\Mesh_Meshes_000.pak` (`lf.cgf`, `lf001_head.cgf`, `lf001_hair.cgf`), `Objects\objects_Meshes.pak` e `housing\...\exterior_Meshes.pak` (`gardenplant_alryum01.cgf`):
- **Header (`FILE_HEADER`, 20 bytes):**
  - Bytes `0..7`: Assinatura `"NCAion\x00\x00"` (no lugar de `"CryTek\x00"`).
  - Bytes `8..11`: `FileType` = `0xFFFF0000` (`.cgf` geometria) ou `0xFFFF0001` (`.caf` animacao — verificado em `lf_caerial_1hand_001_loop.caf`).
  - Bytes `12..15`: `Version` = **`0x00000750`** (enquanto `CryStaticModel.cpp` / `CryModelGeometryLoader.cpp` originais verificam apenas `GeomFileVersion == 0x0744`).
- **Chunks verificados:**
  - `0xCCCC0000` (`ChunkType_Mesh`): versao **`0x0744`**, layout binario **identico** ao `MESH_CHUNK_DESC_0744` (`HasBoneInfo`, `HasVertexCol`, `nVerts`, `nTVerts`, `nFaces`, `VertAnimID`) seguido por `CryVertex` (24B: pos `vec3` + normal `vec3`), `CryFace` (20B: `v0,v1,v2,MatID,SmGroup`), `CryUV` (8B: `u,v`) e `CryTexFace` (12B: `t0,t1,t2`). Verificado em `lf001_head.cgf` (759 vertices, 1.294 faces, 943 UVs) e `gardenplant_alryum01.cgf` (2.871 vertices, 2.321 faces).
  - `0xCCCC000C` (`ChunkType_Mtl`): versao **`0x0747`** no cliente 5.0 (enquanto `CryStaticModel.cpp` le ate `0x0746`). Necessita decoder ou tolerancia especifica para materiais `0x0747`.
  - `0xCCCC0017`: chunk estendido especifico do AION (72 bytes antes do mesh) — deve ser ignorado com seguranca pelo leitor ate ser mapeado.
  - `0xCCCC0003` (`BoneAnim`, ver `0x0290`), `0xCCCC0005` (`BoneNameList`, ver `0x0745`), `0xCCCC0012` (`BoneInitialPos`, ver `0x0001`) presentes em malhas esqueleticas.

### 2.3 Texturas `.dds`, Terreno `.h32`, XML Binario e Audio `.ogg`
- **Texturas `.dds`:** Header `DDS ` (`0x20534444`) padrao (DXT1/DXT3/DXT5; ex.: `cover_low_000.dds` 174.904 B e `lf001_head_d01_ddn.dds` 87.528 B). Totalmente compativeis com `DDSImage.cpp` + WebGPU BC1/BC3 (`texture-compression-bc`) ou decodificacao DXT->RGBA8 em WASM.
- **Terreno `.h32`:** Matrix 3 bytes por amostra (ex.: `Levels\login\Level.pak` -> `terrain/land_map.h32` tem 3.145.728 B = `1024x1024` amostras de 3 bytes).
- **XML Binario (UI, Materiais e Audio XML):** Arquivos XML dentro de `Data/ui/ui.pak` (`52/52` XMLs decodificados em C++ WASM), `Data/material/material.pak` (`<material>`/`<material_client>`), `Data/Strings/Strings.pak` e `Sounds.pak` iniciam pelo magic `0x80` com tabela de strings UTF-16LE e indices LEB128. Ja `Levels/login/Level.pak -> materials.xml` usa XML plano `<MaterialsLibrary>`, enquanto verificacao direta via REA em `Cry3DEngine.dll` 5.0 confirmou `0` referencias a `.mtln`. `backupshaders.xml` em `shaders.pak` usa UTF-16LE plano (`fffe`).
- **Localizacao e Rich Text (`TextEngine.dll`):** `FixupText` (ordinal `1` em `0x18000115e`) inspecionado via REA e reimplementado em clean-room em `AionXmlAion.cpp` (`[%web:url;label]`, `[color:...]`, `[br]` e busca em `Strings.pak`).
- **Audio:** `Sounds.pak` contem fluxos Ogg Vorbis padrao (`OggS`).
- **Shaders originais:** Cache pre-compilado em `Shaders/Cache/CGPShaders/*.cgps` e bytecode/perfil Direct3D 9 (`D3D9_Auto`/`PS20`/`MRTD`), incompatível diretamente com WebGPU/SPIR-V/WGSL — requer material/shader mapping nativo na camada WebGPU.
