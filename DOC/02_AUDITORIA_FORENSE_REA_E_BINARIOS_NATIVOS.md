# 02 — Auditoria Forense REA e Comparativo de Binários (`bin64` Windows vs. `aion_cryengine.wasm`)

Em cumprimento estrito à **Política Obrigatória de Uso do REA (Reverse Engineer Anything)**, todos os executáveis e bibliotecas compiladas do cliente Windows 64-bit real (`D:\GameForge\aionclassic\bin64`), o módulo WebAssembly compilado ([aion_cryengine.wasm](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/wasm/aion_cryengine.wasm)) e a aplicação JavaScript (`public/js/`) foram inspecionados utilizando o servidor MCP `rea` integrado ao **Ghidra 12.1.4** (`C:\tools\ghidra_12.1.4_PUBLIC`).

Este documento registra os fatos observados, os identificadores criptográficos de evidência (`evidence_id`), as assinaturas SHA-256, as classes C++ extraídas via descritores RTTI MSVC64 (`.?AV...@@`) e as conclusões arquiteturais derivadas.

> [!IMPORTANT]
> **Diretriz Permanente:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`. Os binários PE64 nativos inspecionados abaixo (`D:\GameForge\aionclassic\bin64`) são utilizados exclusivamente como referência forense somente leitura durante o desenvolvimento (BYOC restrito ao desenvolvimento; nas Fases 2–4 somente o Host retém os arquivos de dados do cliente e o jogador final acessa apenas a URL no navegador).

---

## 1. Registro de Evidências REA dos Binários Nativos (`D:\GameForge\aionclassic\bin64`)

### 1.1 Tabela Mestre de Exports Nativos (`rea:inspect_native_exports`)

| Binário PE64 (`bin64/`) | Tamanho (Bytes) | SHA-256 | REA `evidence_id` (Exports) | Entrypoints Exportados & Endereços RVA/VA |
| :--- | ---: | :--- | :--- | :--- |
| `Game.dll` | `33.249.792` | `26dc3434...` | `ev_01dd09619ba66342f32bb039be3de6f4bb4fa4f9f25dc0ce61e9dc96bf126fbc` | `CreateGameInstance` (`0x180757e30`) |
| `ScriptDLL64.dll` | `21.736.960` | `9af110b159a17f3fcd1430b5078f83ee70aacefdba8f176ff3c9c382639029fa` | `ev_8c464b4f4b5db75b5611598d256455c4615257ac512ac068af1ba1362ea1c92b` | `GetInterface` (`0x18090ce20`) |
| `XRenderD3D9.dll` | `5.080.576` | `26ed04ec74b85e8dc3b3f76d98af2e5c10f674ed5c9a32c293333900ed7b870d` | `ev_0cebdffe5230327b12d4a2d6fa9c3b2b36664e7526c2174a65076f3bfec7f615` | `PackageRenderConstructor` (`0x1801ef680`) |
| `Cry3DEngine.dll` | `2.436.096` | `d13cdab19395923afe9ea6207cea381f8b3a37fc73c9e3af664d57f8461adddb` | `ev_e520d6a586b7e5cc356562ebdc1d4fae50bd1e7031f7d59a0bb67f3dc51c439f` | `CreateCry3DEngine` (`0x1801cb070`) |
| `CryAnimation.dll` | `1.421.824` | `c2e9c1be3553a70e4489a95e6c3f8d2b82a9db2e43429db811b2a238b14f4059` | `ev_bb689aa481c2ab72c5df2efb8526be414cdab056cff426fcbab03e801f05fe13` | `CreateCharManager` (`0x18009ae30`) |
| `CryPhysics.dll` | `1.321.984` | `e53062aa39caedf01297dfb67f87980288186f8601ac65aee4a6a513d8f934d0` | `ev_7bf1434b1ab8a9de787808cddba92c37732cc0c3187680f0fdb1ec554bd34da` | `CreatePhysicalWorld` (`0x180128b40`) |
| `CrySystem.dll` | ~`1.290.000` | `78bca8fb...` | `ev_d6a6acb5559b9f78bc3d5874f7d8134c861d4c21eedbd945e76863f44eea21be` | **27 exports**: `CreateSystemInterface` (`0x180019a80`), `CryMalloc`, `CryRealloc`, `CryFree`, `CryGetMemSize`, `CryStats`, `CryFlushAll`, etc. |
| `CryMovie.dll` | `817.664` | `696fec26b8571e6f30aa950dc4907d703decbd8404136dc1f499259fd68f00d2` | `ev_bd92b9277f13a56db0b52d8f0f9137156ce88cc0c3b0717a0134339643eb29a3` | `CreateMovieSystem` (`0x18006de80`) |
| `CryEntitySystem.dll` | ~`560.000` | — | `ev_9aa2381d7d1544c71383b424282c7ba7af39e2644d1cf6f15ff2e97ad8f167b` | `CreateEntitySystem` (`0x180001200`) |
| `CryFont.dll` | ~`520.000` | — | `ev_e0ecdbedcb28fb01fbb5af44dbe299b63290ecce1559cb6b3d616d595b754755` | `CreateCryFontInterface` (`0x18005ccd0`) |
| `CryScriptSystem.dll` | ~`340.000` | — | `ev_d6af6e06cb3dd043892f5cd858163c0ea873addf036890a2173b41be4aac4ddd` | `CreateScriptSystem` (`0x1800054d0`) |
| `CrySoundSystem.dll` | `327.168` | `8e7bce6268071f3e6708a0ab47608f4de762fa4d0957d7126cbf5de43c6fbeea` | `ev_e996762322112cf79be846c0d72337ed6e17d264f3abb7b431c600510d3ca67b` | `CreateSoundSystem` (`0x1800011f0`) |
| `CryInput.dll` | ~`120.000` | — | `ev_3fcaa1737f103707c0ad6e5b755f8630c076fd86ed665ac038ba0067b799d5c1` | `CreateInput` (`0x1800011f0`) |
| `TextEngine.dll` | ~`98.000` | — | `ev_2fab8286e8b0e599bf57c96a5f5b11e2a5ebbb5983d3c5f702bf96b1c5418` | `FixupText` (`0x18000115e`) — motor auxiliar de word-wrap/formatação tipográfica L10N. |

### 1.2 Tabela de Imports PE64 (`rea:inspect_pe_imports`)

| Binário PE64 | REA `evidence_id` (Imports) | Imphash (MD5) | Qtd. DLLs / Funções | Descobertas Forenses Relevantes para o Port Web |
| :--- | :--- | :--- | :---: | :--- |
| `Cry3DEngine.dll` | `ev_a59d6d231db0ebaf4f72f3ffc02a21c278b6fd546a98fc465884accbd56684c6` | `8351ed5301a72f7d9d83880135bc52c3` | `11` / `142` | Zero dependência direta de D3D9! Comunica-se 100% via ponteiro virtual `IRenderer*` + `ISystem*`, provando que o acoplamento com API gráfica é limpo. |
| `ScriptDLL64.dll` | `ev_354ae07a0ee27417fb25ec05975eee2667824ddd59353196cd8f5d538706ec6f` | `aa85bb64e926c6c22877143c927b46af` | `1` / `82` | Importa **exclusivamente `KERNEL32.dll`** (`CriticalSection`, `MultiByteToWideChar`, etc.). É uma biblioteca C++ pura de lógica/tabelas geradas sem dependências de UI ou GPU. |
| `XRenderD3D9.dll` | `ev_daa1d7ed2d13c06704c33e90bc7f50648815f24ae832fa8eab6f9612930ca9d8` | `256de277b7e28725b7341c7893c9d8db` | `20` / `280` | Importa `Direct3DCreate9` + 41 funções `D3DXMatrix*`/`D3DX*` (`d3dx9_*.dll`) + Win32 GDI/HWND. Confirma que **jamais deve ser recompilado para WASM**, devendo ser substituído pela RAL WebGPU/WebGL2. |
| `CryMovie.dll` | `ev_2f731b9c07f897a2a4e6cb4b3a29761d13fe81f52babf05c70dee0a2ce7c6376` | `e3d8dd7f744556dc46da85e16a510ff2` | `12` / `113` | Apenas CRT matemática (`acos`, `asin`, `atan2`, `cos`, `sin`) + `ISystem*`. Altamente portável para WASM. |
| `CrySoundSystem.dll` | `ev_0ceeaf869a454c4dc8675713195650b18f9d057f53d63a1b5e5f4850e33524c6` | `3c95090a9b2e6cf2a0a00752e1064ef4` | `14` / `176` | **86 de 176 imports são `fmodex64.dll`** (`FMOD::System::createSound`, `createStream`, `setReverbAmbientProperties`), confirmando que a ponte `WebAudioSoundBridge.js` é a substituição arquitetural correta. |
| `CryAnimation.dll` | `ev_78dd8874049d23bd36ce7380bc0a2e4019fc7344298d327e7fa4e7cb942c3702` | `04af0f66403fec83e3fd7bb77592e4d2` | `11` / `105` | CRT C++ + matemática pura + `CriticalSection` (para `CryModelAsyncLoader`). Portável para WASM sem threads ou com Web Workers. |
| `CryPhysics.dll` | `ev_fc70c478b15cf27e2bd2240c6372133441c5950a2bd0df88f44841d5504143e9` | `9fae94d595832ce9f734a84cd52fed8a` | `8` / `69` | Apenas 69 imports (CRT + matemática + TLS), razão pela qual compilou `99,97%` limpo no Emscripten. |

---

## 2. Descobertas de Decompilação Ghidra 12.1.4 e Extração RTTI

### 2.1 Sessão Ghidra em `CryMovie.dll`
- **Evidências REA**:
  - `search_strings("Track")` -> `ev_898089f42e634d3b0d2ed74131853a57edf0420d08084c212badfac084d998de` (`54` strings localizadas; caminho PDB original `CryMovie.pdb`, GUID `b2fd9b4f-1b3d-4d18-8ba8-50a0c5a4eb70`).
  - `analyze_function("0x18006de80")` (`CreateMovieSystem`) -> `ev_f19e710835facc7d32bd64b6bc25733a5313e4852997c64344b05109e1b95f07`.
- **Fato observado**: `CreateMovieSystem(ISystem* pSystem)` aloca `0xa8` (`168` bytes) para `CMovieSystem` e inicializa os tipos de trilhas customizadas da NCSOFT (`SelectTrack`, `CharacterTrack`, `SoundTrack`, `MusicTrack`, `ConsoleTrack`, `EventTrack`, `ExprTrack`), confirmando correspondência 1:1 com os arquivos em `Código Fonte - CryMovie.dll`.

### 2.2 O Que Realmente Existe Dentro das DLLs da NCSOFT (Inspeção RTTI MSVC64)

A extração das tabelas `.rdata` TypeDescriptor (`.?AV...@@`) revelou subsistemas customizados adicionados pela NCSOFT sobre a CryEngine 1 que **explicam por que o visual nativo do Aion difere de um leitor CryEngine 1 genérico**:

1. **`Cry3DEngine.dll` (`77` classes RTTI, `123` structs)**:
   - **Clusters de Iluminação de Altura/Cor (`CHeightColorClusterGen`, `CHeightColor_Cluster_Terrain4`, `CHeightColor_Cluster_Terrain8`, `CHeightColor_Cluster_BrushP2C8D14`)**: A NCSOFT estendeu a `Cry3DEngine` com mapas de cor/oclusão pré-assados para terreno e brushes (`lightmap_info.xml`, `lightmap_fileinfos.xml`) que dão profundidade suave às cidades e florestas mesmo sem raytracing!
   - **Sistemas FX Customizados (`CEffectSeqManager`, `CFxArtifactEffect`, `CFxFullscreenEffect`, `CFxMotionTrail`, `CMaterialFXLoader`, `CGameFx`)**: Trilhas de espada (`CFxMotionTrail`), vinhetas de tela cheia (`CFxFullscreenEffect` — ex.: efeito de voo/morte/stigma) e sequenciadores de efeitos de artefatos do Abyss.
   - **Zonas Espaciais Tipadas (`ShapeZones_Music`, `ShapeZones_CheckArea`, `ShapeZones_Artifact`, `ShapeBoidPath`, `COcTreeNodeVisArea`, `CWaterVolume`)**: Confirma que a música de cada subzona e a visibilidade indoor vêm de volumes `ShapeZones_*` e `VisArea` nos arquivos do nível (`entitycontexts.lst`, `entitycontexts2.lst`, `mission_mission0.xml`).

2. **`CryAnimation.dll` (`40` classes RTTI, `24` structs)**:
   - **`VerletSolver`**: Simulador físico de cordas/tecidos por integração de Verlet embutido na `CryAnimation.dll` nativa para **capas, saias de armaduras longas e mechas de cabelo** se moverem com o vento e corrida!
   - **`CryCharFxTrail` / `CryCharFxJointTrail` / `CryCharFxTrailLong`**: Rastros luminosos de armas presos diretamente às juntas do esqueleto durante animações de skills!
   - **`CBindParticleBoneManager`**: Emissores de partículas colados aos ossos (auras de armas encantadas +10/+15, olhos brilhantes de monstros, chamas em asas).
   - **`CControllerPackedBSpline`, `CControllerTCBQuat`, `CControllerTCBVec3`, `CryModelAnimationContainer` (`.cal`), `CAnimObject` (`.cga`)**: Confirma todos os tipos de controladores de animação que faltam em `CryAnimationAion.cpp`.

3. **`XRenderD3D9.dll` (`80` classes RTTI, `248` structs)**:
   - **`CREScreenDeferred`, `CScreenVars_Deferred`, `AION_MRT_DEPTH`**: O cliente Classic 5.0 da NCSOFT **não é apenas forward rendering puro de 2004** — possui passe de profundidade MRT (`AION_MRT_DEPTH`) e iluminação diferida de tela (`CREScreenDeferred` — usado pelas entidades `DeferredLight` que já vimos no `mission_mission0.xml`!), além de `CREShadowMapGen`, `CRETerrainDetailTextureLayers`, `CREMRTSkyLayerFog`, `CREGlare` (bloom suave nas luzes e céu do login!) e `libSquish` embutido.

4. **`ScriptDLL64.dll` (`25.231` classes RTTI!)**:
   - Contém `25.231` classes C++ geradas automaticamente a partir da DSL interna da NCSOFT:
     - Máquinas de estado de IA/combate (`C1Skill_Bs_Hp35_UseSk1S`, `CAD2_BT15H100...` — espelhadas do servidor de build, em grande parte inertes no cliente pois a IA de combate real roda autoritativamente no GameServer);
     - **Scripts de missões, corredores e eventos de mundo (`CAB1_Corridor_Q3702`, `CABRwd_Door`, strings `QuestScript`, `event_quest`, `squest`)**: No cliente, auxiliam a transição de etapas de diálogos de quest e gatilhos locais de cena, que na Web devem ser interpretados de forma data-driven diretamente dos XMLs `Data/Quest/` e pacotes `SM_QUEST_ACTION` / `SM_DIALOG_WINDOW`.

---

## 3. Anatomia Binária de `public/wasm/aion_cryengine.wasm`

### 3.1 Nota Diagnóstica sobre o Ambiente REA (`REA_WABT_BIN_DIRECTORY`)
Durante a execução de `rea:inspect_wasm_artifact`, o servidor MCP reportou `capability_unavailable: REA_WABT_BIN_DIRECTORY must be an absolute tool directory` (`retryable: false`). Seguindo as diretrizes operacionais do REA, o binário `.wasm` foi auditado diretamente em estrutura binária W3C WASM v1 junto à análise AST do `CryEngineWasmClient.js` (`ev_044ae515e8e6a680b61a3e0196b1c01dacefb52d33cea464db791b5e86284d06`).
> **Recomendação de Ambiente**: Configurar a variável `REA_WABT_BIN_DIRECTORY` em `C:\Users\Fire\.gemini\config\mcp_config.json` apontando para uma instalação local do **WABT 1.0.42** (`C:\tools\wabt\bin`) para habilitar também `wasm-objdump`/`wasm-validate` via REA em sessões futuras.

### 3.2 Mapa de Seções do `aion_cryengine.wasm`
- **Tamanho Atualizado (Pós-PR #1 e PR #2)**: `1.641.431` bytes (`1,57 MiB`; baseline inicial auditado: `1.637.356` bytes)
- **Evolução Recente no Binário**: adição da lista global de sub-materiais folha `0x0747`, descarte `NoDraw`, flag `twoSided`, `MAX_CHARACTER_SLOTS = 10` em `CryAnimationRuntime`, `RemapSlotLinksToSkeleton` (`Hair_Root -> Bip01 Head`) e export `aion_net_get_char_customization` (`PlayerAppearance` 76B).

| ID | Seção WASM | Bytes | Contagem / Observação Técnica |
| :-: | :--- | ---: | :--- |
| `1` | `Type` | `1.110` | Assinaturas de tipos de funções C/C++ |
| `2` | `Import` | `740` | **`29` imports** (`env.*` syscalls/longjmp/invoke_* Emscripten + `wasi_snapshot_preview1` `clock_time_get`/`fd_*`) |
| `3` | `Function` | `2.408` | **`2.402` funções internas compiladas** |
| `4` | `Table` | `7` | Tabela indireta de ponteiros de função virtual (vtables C++ da `CryPhysics`, `CrySkin`, Lua) |
| `5` | `Memory` | `7` | Memória linear inicial `128 MB` (`2.048` páginas de `64 KB`), crescimento habilitado até `2 GB` (`32.768` páginas) |
| `7` | `Export` | `6.441` | **`224` exports** (`213` funções `aion_*` + `malloc`, `free`, `memory`, `__indirect_function_table`, stack helpers) |
| `10` | `Code` | `1.482.518` | `90,5%` do binário — dominado por `CryPhysics` (`27.569` LOC), FreeType 2 e Lua 4.1 |
| `11` | `Data` | `141.022` | Tabelas estáticas (`g_aionPakKeyTable2`, chave Blowfish/XOR Classic, tabelas CRC/inflate, strings) |

### 3.3 Riscos Técnicos Identificados nos Imports do `.wasm`
Observam-se nos 29 imports chamadas de exceção/setjmp Emscripten (`invoke_iii`, `invoke_iiii`, `invoke_iiiii`, `invoke_vii`, `_emscripten_throw_longjmp`, `__cxa_throw`), geradas principalmente pelo `setjmp/longjmp` da VM Lua 4.1 e do FreeType 2. Em loops quentes de física/animação (60–120 FPS), código C++ crítico **nunca deve atravessar trampolins `invoke_*` JS** — recomenda-se habilitar `-fwasm-exceptions` (nativo em todos os browsers com WebGPU modernos: Chrome 95+, Edge 95+, Firefox 100+, Safari 15.2+) na Etapa de otimização do `CMakeLists.txt`, eliminando completamente o overhead de trampolins JS->WASM->JS.
