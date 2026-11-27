# 01 — Mapeamento Completo do Estado Atual e Arquitetura Real

Este documento disseca a arquitetura real implementada hoje em `d:\AION CLASSIC - BROWSER PORT`, cobrindo o funcionamento interno de cada camada (`engine-wasm/`, `public/`, `server/`, `launcher/`), o fluxo de dados binários em tempo de execução e os limites exatos do estado atual.

---

## 1. Visão Arquitetural Ponta a Ponta e as 4 Macro-Fases Oficiais

> [!IMPORTANT]
> - **Diretriz Permanente:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`
> - **Escopo do BYOC (*Bring Your Own Client*):** O modelo BYOC aplica-se **apenas durante o desenvolvimento** (mantendo zero ativos proprietários versionados no Git).
> - **Ciclo Oficial de Implantação (URL-Only MMORPG):**
>   1. `1 - Fazer a portabilidade web funcionar 100%`
>   2. `2 - Modificar para que só o HOST precise do CLIENT`
>   3. `3 - Garantir que o jogador final só precisará acessar a URL para jogar.`
>   4. `4 - Garantir que o web port esteja funcionando normalmente como mmorpg, igual era no cryengine windows, só que 100% no navegador`

O projeto adota uma arquitetura **Browser-Native Engine + Host Web Port Multi-Sessão**:
- **Execução 100% no navegador do jogador**: toda a simulação visual, descompressão de entradas `.pak`, decodificação de chunks `.cgf`/`.caf`/`.h32`/`.dds`/XML `0x80`, skinning de vértices e criptografia de pacotes Aion ocorre **dentro da aba do navegador remoto** (WASM + WebGPU/WebGL2 + WebAudio).
- **Host Web Port (`server/`) como Gerenciador Central de Sessões e Gateway de Dados**: mantém a instalação do cliente em `AION_CLIENT_PATH` no Host (servindo fatias sob demanda via `HTTP 206 Partial Content`), gerencia sessões isoladas, fila FIFO e segurança para cada navegador conectado pela URL, e opera o relay binário puro entre WebSocket (`/ws/aion`) e os sockets TCP do LoginServer (`:2106`) e GameServer (`:7777` / `:7778`).

```mermaid
flowchart LR
    subgraph Disk["Cliente no Host (BYOC apenas no Dev -> Host-Only na Fase 2+)"]
        PAKS["Arquivos .pak / .cfg / .bik<br/>AION_CLIENT_PATH no Host"]
    end

    subgraph Host["Host Web Port (Gerenciamento Multi-Sessão)"]
        LAUNCHER["Launcher Desktop Rust<br/>launcher/src/main.rs (eframe + WinJob)"]
        NODE["Host Web Port HTTP + WS<br/>server/server.js (:3000) + SessionManager"]
        VFS["ClientVfsService.js<br/>CD Scan + bindRoot + HTTP 206"]
        PROXY["AionWsTcpProxy.js<br/>/ws/aion (2B LE Framing por Sessão)"]
    end

    subgraph Emu["Emulador Aion Classic 5.0"]
        LS["LoginServer TCP :2106"]
        GS["GameServer TCP :7777/:7778"]
    end

    subgraph Browser["Navegador do Jogador (Acesso Apenas pela URL)"]
        CACHE["AssetCache.js<br/>OPFS + IndexedDB LRU (1.5 GB)"]
        WASM["aion_cryengine.wasm (1.64 MB)<br/>CWebCryPak + Zlib + XML 0x80 + CGF + H32 +<br/>CrySkin 10-Slots + CryPhysics + FreeType2 + Lua 4.1 + NetCrypto"]
        JS_SCENE["AionScene.js + WorldStreamingManager.js<br/>VisibilityCuller (Frustum + CPU Hi-Z)"]
        RAL["RAL: WebGPUBackend.js / WebGL2Backend.js<br/>Tint Mask + Terrain Detail + cullBackPipeline"]
        UI["CryUiRenderer.js (DOM/CSS 9-Slice)<br/>+ WebAudioSoundBridge.js"]
    end

    LAUNCHER -->|Orquestra & Monitora| NODE
    PAKS -->|Fatias start..end| VFS
    NODE --- VFS
    NODE --- PROXY
    VFS -->|HTTP 206 Range Slices| CACHE
    CACHE <-->|Slices sob demanda| WASM
    WASM -->|Float32/Uint32/BCn Views Zero-Copy| JS_SCENE
    JS_SCENE --> RAL
    WASM <-->|JSON / Ponteiros Heap| UI
    WASM <-->|Pacotes Criptografados| PROXY
    PROXY <-->|TCP Raw| LS
    PROXY <-->|TCP Raw| GS
```

---

## 2. Anatomia Completa do Subsistema `engine-wasm/` (C/C++ -> WebAssembly)

O binário [aion_cryengine.wasm](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/wasm/aion_cryengine.wasm) (`1.641.431` bytes após `PR #1` e `PR #2`) e seu loader ES6 gerado pelo Emscripten [aion_cryengine.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/wasm/aion_cryengine.js) são compilados em `engine-wasm/build-wasm` via Ninja a partir de [CMakeLists.txt](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/CMakeLists.txt) e dos headers de compatibilidade em `engine-wasm/pal/` (`windows.h`, `winbase.h`, `platform.h`, `CryMemoryManager.h`, `validator.h`, `stdafx.h`).

### 2.1 Configuração de Build Emscripten ([CMakeLists.txt](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/CMakeLists.txt#L1-L464))
- **Alvo**: WebAssembly 32-bit (`wasm32-unknown-emscripten`), módulo ES6 (`EXPORT_ES6=1`, `MODULARIZE=1`, `EXPORT_NAME=createAionCryEngineModule`), `FILESYSTEM=0` (todo I/O passa pelo `CWebCryPak` em memória).
- **Memória Linear WASM**:
  - `INITIAL_MEMORY = 134217728` (**128 MB** iniciais);
  - `ALLOW_MEMORY_GROWTH = 1`;
  - `MAXIMUM_MEMORY = 2147483648` (**2 GB** teto máximo).
- **Bibliotecas Estáticas Internas Compiladas**:
  1. `libcryzlib_wasm.a`: 9 arquivos C do `zlib` original de `Crysystem.dll/zlib/` (`inflate`, `inffast`, `inftrees`, `adler32`, `crc32`, etc.);
  2. `libcryphysics_wasm.a`: 33 arquivos C++ de `CryPhysics.dll` (`physicalworld.cpp`, `livingentity.cpp`, `trimesh.cpp`, `rigidentity.cpp`, `aabbtree.cpp`, `obbtree.cpp`, `raygeom.cpp`, etc., compilados com `-fno-strict-aliasing -Wno- narrowing`);
  3. `libcryanimation_core_wasm.a`: 5 arquivos C++ de skinning de `CryAnimation.dll` (`CrySkinBase.cpp`, `CrySkinFull.cpp`, `CrySkinBuilder.cpp`, `CrySkinBuilderBase.cpp`, `CryVertexBinding.cpp`);
  4. `libcryfreetype_wasm.a`: 17 módulos C de `CryFont.dll/FreeType2/` (`truetype.c`, `sfnt.c`, `smooth.c`, `raster.c`, `autohint.c`, etc.);
  5. `libcrylua_wasm.a`: 26 arquivos C da VM **Lua 4.1 (alpha)** + `vectorlib.c` de `CryScriptSystem.dll/`.
- **Exports C (`EXPORTED_FUNCTIONS`)**: **213 funções `aion_*`** + `malloc`/`free` (total de **224 exports** contando símbolos de runtime do Emscripten).

### 2.2 Inventário dos 14 Arquivos C++ Próprios de `engine-wasm/`

| Arquivo | LOC | Papel Real Implementado | Limitações Estruturais Identificadas |
| :--- | :---: | :--- | :--- |
| [WebSystemPal.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/WebSystemPal.cpp) | `974` | `CWebCryPak`: parser EOCD/Central Directory ZIP e PAK ofuscado NCSOFT (`0xAF 0xB4`), decifração XOR 32B (`g_aionPakKeyTable2`), `inflate` raw `-15`, montagem com `bindRoot` + `priority`, override de arquivos soltos e cache FIFO de entradas (`128 MB` padrão, ajustável `48–512 MB`). | Evicção é **FIFO simples** (`m_cacheInsertionOrder`), não LRU por frequência de acesso; buscas fallback por basename exigem cuidado para não sombrear arquivos homônimos entre níveis. |
| [CryStaticModelAion.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/CryStaticModelAion.cpp) | `720+` | Carrega `.cgf` (`0x0744`/`0x0750`), chunks `Mesh`, `Node`, `Mtl` (`0x0746`/`0x0747`), `SourceInfo`; resolve lista global achatada de sub-materiais folha `MTL_MULTI`, filtra materiais `NoDraw`/proxies invisíveis e extrai flag `twoSided` (`PR #1` & `PR #2`); faz parse binário de `brush.lst` e `objects.lst`. | Stride fixo de `32 bytes` (`pos3 + normal3 + uv2`): ainda descarta cores de vértice (`CryIRGB`) e tangentes pré-computadas; nós de colisão são filtrados na malha visual mas ainda não alimentam `GEOM_TRIMESH` na `CryPhysics`. |
| [TerrainH32.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/TerrainH32.cpp) | `335` | Decodifica heightmap `land_map.h32` (`uint16 height * (1/32)` + `surfaceId = byte2 & 0x1F`), gera tiles regionais sem sobreposição com a malha global (`PR #1`) e conecta `SurfaceTypes` -> `DetailTexture` (`leveldata.xml`). | Mascara `raw[p + 2] & 0x1Fu` e **ainda ignora os bits de buraco de terreno (`hole flag`)**, selando entradas de cavernas/subterrâneos; ainda não faz splatting multi-textura suave entre 4 camadas na mesma borda. |
| [DdsDecoder.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/DdsDecoder.cpp) | `209` | Valida header DDS, identifica `DXT1/BC1`, `DXT3/BC2`, `DXT5/BC3`, `ATI1/BC4`, `BGRA8`/`RGBA8`/`BGR8`, expõe bloco comprimido do nível 0 e descomprime fallback RGBA8 em CPU (com geração de cadeia mip RGBA em CPU para personagens no `PR #2`). | **Para texturas BCn do mundo/cidades, extrai apenas o Mip Level 0** (mips BCn `1..N` ainda não são enviados à GPU); descomprime `rgba8Level0` em CPU mesmo com BCn ativo; não suporta Cubemaps nem `BC5/ATI2`. |
| [CryAnimationAion.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/CryAnimationAion.cpp) | `680+` | Parseia `CHRNODE`, `BONENAMELIST`, `BONEINITIALPOS`, `BONEANIM` e chaves `0x0829` em `.caf`; executa `CrySkinFull::skin()` para **`MAX_CHARACTER_SLOTS = 10` slots fixos** (`BODY`..`WING`) com `RemapSlotLinksToSkeleton` (`Hair_Root -> Bip01 Head`) (`PR #2`). | **Singleton global único (`g_anim`)**: só anima 1 esqueleto ativo por vez (NPCs e outros players continuam sem instância própria); sem crossfade/layers; não lê controllers `0x0826`–`0x0828` (TCB/BSpline); sem `.cga`, sem `BoneAttachment` (armas) e sem morph targets faciais. |
| [CryAnimationBridge.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/CryAnimationBridge.cpp) | `174` | Ponte entre `CryVertexBinding` e `CrySkinBuilder` para construir `CrySkinFull` em memória. | Acoplada ao limite de 1 esqueleto ativo do `CryAnimationAion.cpp`. |
| [CryPhysicsSceneAion.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/CryPhysicsSceneAion.cpp) | `523` | Instancia `CPhysicalWorld`, registra heightfield `.h32` (`PE_STATIC`) e caixas AABB de brushes (`PE_STATIC`, `bx.bOriented = 0`) e expõe `RayWorldIntersection` (ground ray + camera/click ray + capsule check manual por 4 raios). | **Não chama `m_world->TimeStep(dt)`**; não cria `PE_LIVING` (`CLivingEntity`); caixas estáticas ignoram rotação (`bOriented = 0`); sem `CTriMesh` real de pontes/escadas/arquitetura. |
| [AionXmlAion.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/AionXmlAion.cpp) | `917` | Decodifica **Binary XML `0x80` UTF-16LE** da NCSOFT e XML texto; indexa tabelas de strings L10N (`client_strings_*.xml`) e bibliotecas `materials.xml` / `material_client.xml`; serializa árvore DOM para JSON. | Árvores XML grandes (catálogos `npc_clients.xml`, `client_items.xml`, `quest.xml`) exigem parse/alocação de strings JSON grandes se não forem indexadas em tabelas C++ compactas no WASM. |
| [AionNetAion.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/AionNetAion.cpp) | `1.630+` | Criptografia LoginServer (Blowfish ECB + RSA-1024 + Checksum) e GameServer (cifra XOR rolling Classic `C7 D9 78 ...`), máquinas de estado de Login (`8` `SM_*` / `5` `CM_*`) e Game (`35` `SM_*` / `13` `CM_*`), agora com decodificação integral dos **76B de `PlayerAppearance`** + `dyeColor` em `SM_CHARACTER_LIST` (`PR #2`). | Apenas `10,8%` dos `SM_*` e `6,2%` dos `CM_*` do Classic 5.0; `RebuildWorldEntitiesJson()` reconstrói JSON de todas as entidades a cada pacote de movimento; `CM_CREATE_CHARACTER` ainda grava aparência padrão + `WriteZeros(49)`. |
| [CryFontAion.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/CryFontAion.cpp) | `304` | Inicializa FreeType 2 sobre `.ttf` dos `.pak` (`AionAtreia.ttf`) e rasteriza strings UTF-8 para bitmap RGBA8 com contorno escuro. | Rasteriza **1 textura inteira por string** em CPU sem `GlyphCache`/`FontTexture` compartilhado na GPU. |
| [CryInputAion.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/CryInputAion.cpp) | `389` | Mapeia códigos DOM `KeyboardEvent.code` e mouse para máscara fixa de 11 bits (`MOVE_FORWARD` a `JUMP`/`INTERACT`). | Sem `XActionMapManager` rebindável, sem barras de atalhos `1..=`, `Alt+1..=`, `Ctrl+1..=`, `F1..F8`, `Tab`, `I/P/K/J/M/O`. |
| [CrySoundAion.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/CrySoundAion.cpp) | `180` | Fila de comandos JSON (`PLAY_2D`, `PLAY_3D`, `PLAY_MUSIC`, `STOP`, `LISTENER`) drenada pelo `WebAudioSoundBridge.js`. | Sem `MusicSystem` dinâmico (temas/moods de zona e combate) e sem oclusão/reverb de zonas. |
| [CryScriptAion.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/CryScriptAion.cpp) | `433` | Inicializa Lua 4.1 e expõe helpers de diagnóstico (`aion_pak_count`, `aion_xml_summary`). | Nenhum `ScriptObjectEntity`/`ScriptObjectSystem`/`ScriptObjectSound` ligado ao mundo. |
| [CryWasmExports.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/CryWasmExports.cpp) | `878` | Fachada `extern "C"` com todas as 213 funções exportadas para o `CryEngineWasmClient.js` + telemetria de heap (`mallinfo` / `emscripten_get_heap_size`). | Muita troca de metadados via strings JSON alocadas temporariamente em vez de structs binárias alinhadas em memória compartilhada. |

---

## 3. Anatomia do Frontend Runtime (`public/js/`)

A auditoria AST via REA (`analyze_javascript_application`, evidência `ev_449e0a6660b619fa67093b9b09b0f180eca682348b603c367f5b3e8cd41b49e0`) confirmou **26 módulos ES6**, totalizando **719.825 bytes** e **113.140 nós AST** com **zero erros de sintaxe**.

### 3.1 Orquestração e Fluxo de Transição de Cenas ([app.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/js/app.js))
1. **Boot (`start()` -> `_continueStartup()`, linhas `975–1237`)**:
   - Detecta capacidades (`detectCapabilities()`), valida contexto seguro e GPU, instancia `AssetCache` (OPFS + IndexedDB), consulta `/api/config/graphics` e inicializa `WebGPUBackend` (com fallback automático para `WebGL2Backend` clonando o `<canvas>`).
   - Instancia `CryEngineWasmClient`, monta apenas os `.pak` de boot em modo **CD-Only** (lendo apenas os últimos `64 KB` EOCD + Central Directory via HTTP 206!), carrega `system.cfg` / `SystemOptionGraphics.cfg` / `aiongraopdeck.dat` / `sc_renew.dat`, tabelas de strings L10N, fonte `AionAtreia.ttf`, `materials.xml` e decodifica os 20 XMLs principais de UI (`ui_login.xml`, `ui_serverselect.xml`, `ui_select.xml`, `ui_create.xml`, `ui_gamehud_s2.xml`, etc.).
   - Carrega a cena 3D de `Levels/login` (`Camera_Login_07`, `TimeEnvOption="Login_07"`, Skybox, Skydome, até 48 props de `brush.lst`, emissores de partículas e luzes diferidas próximas) e renderiza `UI_Login.xml` via `CryUiRenderer`.
2. **Transição para Seleção/Criação de Personagem (`_transitionToCharSelectScene()`, linhas `1239–1331`)**:
   - Seleciona `Camera_Select_Light` (`CH_CL_Select_LF`) para Elyos ou `Camera_Select_Dark` (`CH_Select_DF`) para Asmodians, filtra `brush.lst` num raio de `16m` (priorizando a sala `login_c50_select_*` sobre a legada `login_c27_select_*`) e carrega o personagem via `loadSkinnedCharacterAsync()`.
   - **Bugs de transição diagnosticados no código**:
     - Em [CryUiRenderer.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/js/ui/CryUiRenderer.js#L1575-L1579), ao clicar em `"Reconectar"` na Seleção de Personagem quando `this._lastServers.length > 0`, o código chama `this.renderServerSelectScreen(this._lastServers)` **sem chamar `this.onReturnToLogin()`** (que só está no `else`), mantendo a cena 3D do Santuário e as pernas do personagem atrás da lista de servidores (observado em `step_14.png`!).
     - Quando a lista de personagens retorna vazia (`chars.length === 0`), `selChar` é `null`; se o carregamento dos PAKs da sala `login_c50_select` ainda não estiver montado ou a câmera não atualizar, a cena permanece na floresta verde do login (`step_8.png`).
3. **Transição para o Mundo Aberto (`_transitionToWorldLevel()`, linhas `1333–1504`)**:
   - Resolve `worldId -> pasta Levels/<name>` via `worldid.xml` (ex.: `110010000 -> lc1` Sanctum, `210010000 -> lf1` Poeta), localiza e monta sob demanda os `.pak` de `mission_mission0.xml`, `leveldata.xml`, `land_map.h32` e `cover_low_000.dds`.
   - Instancia `WorldStreamingManager` (grid de chunks `64m x 64m` e tiles de terreno `256m x 256m`), pré-carrega um raio de `150m` em torno do spawn, posiciona o personagem e ativa o HUD `in_world`.

### 3.2 Carregamento Espacial por Chunks, Culling e Memória ([WorldStreamingManager.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/js/scene/WorldStreamingManager.js) & [VisibilityCuller.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/js/scene/VisibilityCuller.js))
- **Particionamento**: Divide `brush.lst` e `objects.lst` em chunks `64m x 64m` com raios configuráveis (`brushActiveRadius = 420m`, `vegetationRadius = 260m`, `terrainTileRadius = 640m`), sem sobreposição de malha global de terreno sobre chunks ativos (`PR #1`).
- **Culling em CPU (`VisibilityCuller.js`)**: Extrai 6 planos do frustum Gribb-Hartmann + buffer **Hi-Z de oclusão em CPU (`64 x 36` `Float32Array`)** rasterizando caixas AABB de grandes oclusores próximos (`radius >= 3.5m`, `dist <= 180m`) + anéis de distância LOD (`near/mid/far`).
- **Vazamento de VRAM Diagnosticado**: `WorldStreamingManager.update()` despeja tiles de terreno distantes (`terrainTiles` acima de `maxCachedTerrainTiles = 48` chamando `backend.deleteBuffer`), **mas `this.geomCache` (`Map<geomPath, entry>`) nunca sofre evicção LRU** — todos os buffers de vértices/índices e texturas DDS de `.cgf` carregados ao caminhar pelo mundo ficam retidos em VRAM até sair do mapa!

### 3.3 Camada RAL: WebGPU e WebGL2 ([WebGPUBackend.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/js/ral/WebGPUBackend.js) & [WebGL2Backend.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/js/ral/WebGL2Backend.js))
- **Paridade entre Backends (Atualizada com PR #1 e PR #2)**: Ambos implementam `drawIndexed` e `drawMeshInstanced` (até `4.096` matrizes por lote no WebGPU via `storage` buffer; VBO divisor no WebGL2), tinting de personagem/equipamento via `<diffuse>_mask.dds` (`t_tintmask` com `skinRGB`/`hairRGB`/`dyeColor`), detalhe de terreno por `SurfaceType` (`uTerrainDetail`), pipelines com backface culling (`cullBackPipeline` respeitando `twoSided` em `0x0747`), iluminação direcional solar + hemisférica + até 4 point lights, normal mapping por derivadas screen-space (`dpdx`/`dpdy`), fog exponencial e tone mapping ACES Filmic.
- **Discrepância Restante entre Capacidades Reportadas e Implementadas**: Ambos os backends declaram em `this.capabilities` `shadowMapping: true`, `shadowResolution: 4096`, `ambientOcclusion: true` e `msaaSamples: 4`, porém **ainda não há passe de Shadow Map (CSM)**, **não há SSAO** e o `WebGPUBackend` renderiza direto na swapchain com `sampleCount = 1` (sem multisampling HDR Bloom).

---

## 4. Anatomia do Host Web Port (`server/`) e Launcher (`launcher/`)

### 4.1 Servidor Host Node.js ([server.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/server/server.js) + [ClientVfsService.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/server/ClientVfsService.js) + [AionWsTcpProxy.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/server/AionWsTcpProxy.js))
- **Descoberta Dinâmica VFS no Host (`ClientVfsService.js`)**:
  - Decodifica `system.cfg` ofuscado com bitwise-NOT (`byte ^ 0xff`), `SystemOptionGraphics.cfg`, `aiongraopdeck.dat` (5 presets binários UTF-16LE de 396 bytes), `sc_renew.dat` e `SurfaceTypes` de `leveldata.xml` (`PR #1`).
  - Calcula `bindRoot` e `priority` idênticos à montagem `CryPak` da NCSOFT (`l10n/bra/data/*` prioridade `60–80`, `levels/<map>/*` prioridade `30`, `data/*` prioridade `10`, arquivos soltos prioridade `100`).
  - Endpoint `POST /api/vfs/locate`: varre e cacheia em RAM os Central Directories de todos os `.pak` instalados no Host para localizar instantaneamente em qual `.pak` mora qualquer caminho virtual (`.cgf`, `.dds`, `.ogg`, `.xml`), viabilizando as **Fases 2 e 3** em que somente o Host possui o cliente e o jogador remoto acessa apenas a URL.
  - Endpoint `GET /api/byoc/video`: converte sob demanda vídeos Bink Video (`.bik`) para `.mp4` (`H.264 + AAC +faststart`) via `ffmpeg` com deduplicação de jobs concorrentes e cache SHA-1 em disco para entrega HTTP `Range 206` de previews de skills na criação de personagem.
- **Proxy Binário `/ws/aion` (`AionWsTcpProxy.js`)**:
  - Reconstrói quadros TCP Aion prefixados por tamanho `uint16 LE` (`2..65535` bytes) entregando cada pacote completo como um frame binário WebSocket individual; aplica allowlist estrita de hosts/portas (`2106`, `7777–7780`) e rate-limit anti-flood de `240 pacotes/s` no sentido cliente->servidor.
- **Segurança Operacional (`SessionManager.js`, `SecurityShield.js`, `GeoIPService.js`)**:
  - Lock de sessão única por conta com takeover explícito, limite de contas por fingerprint de dispositivo, fila de espera FIFO com reserva atômica de 30s, firewall GeoIP/CIDR, proteção contra DNS rebinding, hot-reload de `.env` e mDNS responder (`lostacademygroup.local`).

### 4.2 Launcher Desktop Nativo ([launcher/src/main.rs](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/launcher/src/main.rs))
- Aplicativo Windows em Rust (`7.072` linhas) baseado em `eframe/egui` + `tray-icon` + `sysinfo`.
- Aplica **Win32 Job Objects** reais (`CreateJobObjectW` + `JOB_OBJECT_LIMIT_JOB_MEMORY` + `JOB_OBJECT_CPU_RATE_CONTROL_HARD_CAP`) para limitar teto de RAM e % de CPU da árvore de processos, gerencia desligamento gracioso em 5 estágios (bloqueio de admissões -> desconexão segura -> webhook Discord -> parada do gateway) e consome `0% CPU` quando minimizado para a bandeja.
