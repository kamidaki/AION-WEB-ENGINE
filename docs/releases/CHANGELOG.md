# HISTÓRICO DE MUDANÇAS (CHANGELOG)
## AION WEB PORT / AION WEB ENGINE — Browser-Native WebAssembly / WebGPU (Arquitetura Multi-Versão; Base inicial: Classic 5.0)

> [!IMPORTANT]
> - **Diretriz Arquitetural Inegociável:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.
> - **Escopo do BYOC e Fases Oficiais:** O modelo BYOC (*Bring Your Own Client*) aplica-se **apenas durante o desenvolvimento** (mantendo zero ativos proprietários no Git). As 4 fases oficiais do projeto são:
>   1. `1 - Fazer a portabilidade web funcionar 100%`
>   2. `2 - Modificar para que só o HOST precise do CLIENT`
>   3. `3 - Garantir que o jogador final só precisará acessar a URL para jogar.`
>   4. `4 - Garantir que o web port esteja funcionando normalmente como mmorpg, igual era no cryengine windows, só que 100% no navegador` (todos os jogadores abrem apenas a URL para jogar, enquanto o Host Web Port realiza o gerenciamento isolado de sessões para cada navegador remoto).

---

## [Não Lançado / `main`] — Novembro de 2026

### PR #2 (`b28af59` / `cf1e718`) — Aparência Real 76B, Tinting `<diffuse>_mask.dds`, 10 Slots Esqueléticos, Rebasing de Cabelo, Clipes `.caf` Asmodian/Elyos e Backface Culling

- **Decodificação Completa de `PlayerAppearance` (76 Bytes) e Tinting em GPU (`AionNetAion.cpp`, `WebGPUBackend.js`, `WebGL2Backend.js`):**
  - `AionNetAion.cpp` passa a decodificar o bloco completo de `76 bytes` de `PlayerAppearance` em `SM_CHARACTER_LIST` (`voice`, `skinRGB`, `hairRGB`, `eyeRGB`, `lipRGB`, `face`, `hair`, `deco`, `tattoo`, `faceContour`, `expression`, `jawLine`, `forehead..height`) e `dyeColor` por slot equipado, exportando `aion_net_get_char_customization`.
  - `CryEngineWasmClient.js`, `WebGPUBackend.js` e `WebGL2Backend.js` adicionam carregamento automático de `<diffuse>_mask.dds` (`binding 9` `t_tintmask` em WGSL e textura dedicada em GLSL `#version 300 es`), aplicando tinting por pixel de `skinRGB`, `hairRGB` e `dyeColor` sobre rosto, cabelo e armaduras equipadas.
- **10 Slots Esqueléticos Fixos e Rebasing Hierárquico `Hair_Root -> Bip01 Head` (`CryAnimationAion.cpp`):**
  - `CryAnimationRuntime` expandido de lista dinâmica sem chaveamento para `MAX_CHARACTER_SLOTS = 10` slots fixos (`BODY`, `TORSO`, `GLOVE`, `SHOULDER`, `LEG`, `FOOT`, `HEAD`, `HAIR`, `FACE_DECO`, `WING`), preservando cabelo e cabeça quando o elmo está oculto ou ausente.
  - Novo `RemapSlotLinksToSkeleton` detecta raízes locais sintéticas em malhas de cabelo (`Hair_Root`, `HairRoot`) e reancora automaticamente os pesos ao osso `Bip01 Head` do esqueleto principal, eliminando cabelos destacados na origem `(0,0,0)`.
- **Arquétipos de Animação `.caf` Asmodian/Elyos, Cache de Clipes e Backface Culling (`AnimationController.js`, `CryStaticModelAion.cpp`):**
  - `AnimationController.js` resolve prefixos reais de `.caf` por raça/gênero (`lf`/`lm`/`df`/`dm` mapeados aos arquétipos `hf`/`hm`), introduz `_cafResolveCache` (evitando sondas repetidas `404` na troca `IDLE <-> RUN`) e `prewarm()` assíncrono durante o carregamento.
  - `CryStaticModelAion.cpp` decodifica flags `twoSided` do chunk `0x0747`, ativando `cullBackPipeline` (`cullMode: 'back'` / `gl.CULL_FACE`) em malhas opacas de face única e gerando cadeia de mipmaps RGBA em CPU para texturas de personagens.

### PR #1 (`7d15a24`) — Sub-Materiais Globais CGF, Descarte `NoDraw` e Camadas `DetailTexture` do Terreno `.h32`

- **Resolução Global de Sub-Materiais Folha em `.cgf` (`CryStaticModelAion.cpp`):**
  - Construção de lista global achatada de todos os sub-materiais folha dos blocos `MTL_MULTI` (`0x0747`), resolvendo `CryFace::MatID` para o índice global real em vez de colapsar toda a geometria arquitetônica no sub-material `0`.
  - Filtragem de materiais `NoDraw` / proxy físico invisível (`MAT_NODRAW` / nomes proxy), impedindo envelopes de colisão opacos sobre prédios e escadarias.
- **Camadas de Detalhe por `SurfaceType` e Remoção de Sobreposição de Terreno (`WorldStreamingManager.js`, `ClientVfsService.js`, `WebGPUBackend.js`, `WebGL2Backend.js`):**
  - Remoção da malha global grossa redundante sobre os chunks ativos do terreno `.h32`, eliminando Z-fighting e costuras de elevação.
  - Extração de `SurfaceType` / `DetailTexture` do `leveldata.xml` do mapa em `ClientVfsService.js` e amostragem por `surfaceId` de vértice nos shaders WGSL/GLSL (`uTerrainDetail`), eliminando o aspecto borrado de `cover.ctc` puro a curta distância.
  - `public/wasm/aion_cryengine.wasm` atualizado para `1.641.431` bytes.

### Governança GitHub, Fast-Track de PRs e Atualização Documental (`DOC/` & `docs/`)

- **Automação Proporcional de Pull Requests e Bot Revisor (`.github/`):**
  - Remoção da rigidez excessiva para PRs simples: contribuições `docs-only` (incluindo correção de uma única palavra em `.md`) seguem via rápida (*Fast-Track*) sem disparar `npm test` nem compilação Rust, recebendo revisão, classificação de labels e aprovação automática (`APPROVE`) pelo `github-actions[bot]`.
  - Novos workflows `pr-review-checks.yml`, `pr-bot-reviewer.yml`, `pr-autofix.yml`, `commitlint.yml` e `dependabot.yml`, espelhando e adaptando a infraestrutura automatizada do ecossistema Classic 5.0.

---

## [1.2.4] — Novembro de 2026

### Fase 13 — Memória WASM 2 GB, Perfis Gráficos, Shaders PBR, Animações Multi-Estado, VFX, Loading `.dds`, Vídeos `.bik` e Keepalive

- **Memória WASM 2 GB, Orçamento Inteligente e Rastreamento de GPU/VRAM (`Onda 1`):**
  - `engine-wasm/CMakeLists.txt`, `WebSystemPal.{h,cpp}`, `CryWasmExports.cpp`: compilação com `INITIAL_MEMORY=33554432`, `MAXIMUM_MEMORY=2147483648` (`2048 MB` / `2 GB`), `STACK_SIZE=2097152`, `ABORTING_MALLOC=0`, orçamento dinâmico de cache PAK + sonda de pressão OOM.
  - `RAL.js`, `WebGPUBackend.js`, `WebGL2Backend.js`: contabilização ao vivo de `geometryBytes`, `textureBytes`, `uniformBufferBytes`, `activeBuffers`, `activeTextures`, `loadedResources` e `unloadedResources` + descarte via `deleteBuffer`/`deleteTexture` expostos no overlay `F3`.
- **Configs Nativas, Perfis Gráficos, Variantes de Shader, Cursor Global e Input Zero-Reflow (`Onda 1`):**
  - `server/ClientVfsService.js` + `server/server.js`: parsers completos de `system.cfg`, `SystemOptionGraphics.cfg`, `aiongraopdeck.dat` e `sc_renew.dat` em `GET /api/vfs/client-configs`; entrega HTTP `Range 206` de vídeos promocionais de skills `.bik` convertidos sob demanda em `.mp4` (`GET|HEAD /api/byoc/video`).
  - `public/js/config/GraphicsProfileManager.js` & `public/js/ral/ShaderVariantManager.js`: presets `LOW`/`MEDIUM`/`HIGH`/`ULTRA`/`CUSTOM` + `PRESET_1..5` persistidos em IndexedDB/`localStorage`, invalidação por `sc_renew.dat` (`sc:13`), uniform stride de `512 B` com `uTime`, `uShaderMode` e 4 luzes pontuais em WGSL/GLSL.
  - `CursorManager.js`, `style.css` & `AionScene.js`: cursor global `--aion-active-cursor`, cache `_getCachedCanvasRect` sem reflow síncrono no `mousemove` e hover pick coalescido em `_updateSimulation`.
- **Animações Multi-Estado, VFX, Loading `.dds`, Telas UI XML & Keepalive (`Onda 2`):**
  - `AnimationController.js` + `CryEngineWasmClient.js`: carregador dedicado `loadSkinnedCharacterAsync`, `switchAnimationClipAsync`, poses de criação `CLASS_CREATE_ANIM_GROUP` e transições `IDLE <-> RUN`.
  - `VfxParticleSystem.js` + `LoadingScreenManager.js`: renderizador instanciado de `ParticleEffect` (`mission_mission0.xml`), seleção das 4 luzes `DeferredLight` mais próximas e artes originais `.dds` no boot (`ci`) e transições de mapa (`loading_<level>.dds`).
  - `CryUiRenderer.js` & `AionProtocolClient.js`: `UI_Login` limpa para navegador, `UI_ServerSelect` com duplo clique/`Enter`, `UI_Select` com última seleção persistida e `#cry-ui-char-slot-counter`, `UI_Create` passo 2 para as 13 classes Classic 5.0, keepalive `CM_PING` (`25s`) em `CHAR_SELECT`/`IN_WORLD` e `returnToServerSelect()`.
  - **Validação Completa:** Suíte `npm test` aprovada (**192/192** casos em `6` suites, `0` falhas).

### Fase 12 — Renderização Integral de Mapas em GPU, Carregamento Espacial por Chunks, Zero Mock-Data e UI XML Nativa

- **Eliminação Definitiva de Mock-Data:**
  - Removidos estados fictícios de personagem/inventário/câmera em `SessionManager.js`, placeholders sintéticos de NPCs e mapeamentos legados, adotando `pc/client_character_class_info.xml` Classic 5.0 e `visibleItems` reais de `340B`.
- **Renderização Integral de Mapas em GPU & Carregamento Espacial (`VisibilityCuller.js` + `WorldStreamingManager.js`):**
  - `CryPhysicsSceneAion.cpp` + `CryStaticModelAion.cpp` + `TerrainH32.cpp`: parser `objects.lst` (`0x10`), separação de `eventMask` (`eventThemeMask` em `brush.lst`) de `isCollisionOnly` para ocultar `3.143` adereços sazonais inativos, suporte a submeshes `MTL_MULTI` (`0x0747`), transparência `OpacityShiftLayer` e tiles H32 sem costura (`65x65` vértices).
  - `WebGPUBackend.js` / `WebGL2Backend.js`: capacidade dinâmica (`INITIAL_DRAW_CAPACITY = 2048`), shader instanciado `vs_instanced` (`drawMeshInstanced`), `submeshRange`, `deleteBuffer`, culling (frustum 6 planos, LOD, Hi-Z `64x36`) e chunks `128m x 128m` com orçamento `4 ms/frame`.
- **Protocolo Classic 5.0 e Mesclagem L10N Multi-Camada:**
  - `AionNetAion.cpp`: bloco de aparência de `76` bytes em `CM_CREATE_CHARACTER`, parsing de `visibleItems` em `SM_CREATE_CHARACTER` e EXP em `SM_STATS_INFO`.
  - `WebSystemPal.cpp` + `AionXmlAion.cpp`: mesclagem ordenada de camadas L10N (`data.pak` + `z_patch001.pak`) com fallback case-insensitive `g_stringsLower`.
- **UI XML Nativa Integral:**
  - `CryUiRenderer.js`: suporte a `UI_Preload.xml`, `ui_colortable.xml` e HUD (`basic_status_dialog`, `exp_bar_dialog`, `quickbar_dialog`, `radar_dialog`, `start_dialog`, `target_dialog`, `chat_dialog`).

### Fases 0 a 11 — Portabilidade CryEngine C/C++ para WebAssembly, Backends WebGPU/WebGL2 e Relay `/ws/aion`

- **Motor Nativo em WebAssembly (`engine-wasm/` + `scripts/build_wasm.bat`):**
  - Pipeline `emcmake` + Ninja + Emscripten `7.0.1` compilando subsistemas reais da CryEngine sem alterar os fontes originais de referência: `CrySystem/zlib` (VFS HTTP `Range 206` / OPFS sobre `.pak` XOR NCSOFT), `Cry3DEngine` (`.cgf` `0x0750`, `.mtl` `0x0747`, `.dds` BC1-BC3/RGBA8, terreno `.h32` column-major `0.03125f`, `brush.lst`), `CryAnimation` (`CrySkinFull` + `.caf` `0x0829`), `CryPhysics` (`33` unidades `.cpp` com `CHeightfield` e `RayWorldIntersection`), `CryEntitySystem` (`CIDGenerator`), `CryFont` (`FreeType 2` + `AIONAtreia.ttf`), `CryInput` (`CWebInput`), `CrySoundSystem` (`OggS`/Vorbis -> `WebAudioSoundBridge.js`) e `CryScriptSystem` (`Lua 4.1 alpha`).
- **Protocolo Nativo `/ws/aion` e Adaptadores Multi-Versão:**
  - `AionNetAion.cpp` + `AionProtocolClient.js` + `WebCompatibilityAdapter.js` + `EngineProfileRegistry.js` + `AionWsTcpProxy.js`: criptografia AION no navegador (`BlowfishCipher`, `XORPass`, RSA-1024 `'WEBP'` `0x57454250`, `SM_KEY`, rolling XOR) e relay TCP/WS para `:2106` e `:7777`.
- **Infraestrutura Host Web Port, Segurança e Launcher Desktop (`server/` + `launcher/`):**
  - Isolamento multi-sessão no Host Web Port (`SessionManager.js`, até `200` sessões concorrentes testadas com proteção `ERR_CROSS_SESSION_FORBIDDEN`), fila FIFO com reserva atômica, firewall GeoIP (`GeoIPService.js`), rate limiting L7 (`SecurityShield.js`), cache local IndexedDB/OPFS (`AssetCache.js`), controles mobile táteis e por voz (`MobileControls.js`), 68 cursores autênticos (`CursorManager.js`), webhooks Discord assíncronos e painel administrativo desktop opcional em Rust (`Aion Web Port.exe`).
