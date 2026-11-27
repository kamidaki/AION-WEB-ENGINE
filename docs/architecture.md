# Arquitetura Tecnica: AION WEB PORT & AION WEB ENGINE

## 1. Arquitetura Ativa: Execucao Nativa em Navegador (`AION WEB ENGINE`)

**AION WEB PORT** executa **AION WEB ENGINE** inteiramente no navegador via WebAssembly (`engine-wasm/` -> `public/wasm/aion_cryengine.wasm`) + WebGPU/WebGL2 + proxy binario `/ws/aion`, sem qualquer arquitetura de video streaming ou processo remoto `Aion.bin`:

1. Carrega [aion_cryengine.wasm](../public/wasm/aion_cryengine.wasm) e [aion_cryengine.js](../public/wasm/aion_cryengine.js) em WebAssembly puro.
2. Descobre e monta arquivos `.pak` via `File.slice()` ou HTTP `Range: bytes=...` (`206 Partial Content` em `/api/byoc/pak`), cacheando fatias individuais em OPFS/IndexedDB ([AssetCache.js](../public/js/storage/AssetCache.js)) e descomprimindo em C++ (XOR 32B NCSOFT + `zlib`).
3. Decodifica `.cgf` (`"NCAion"` `0x0750` com submeshes `MTL_MULTI` em `offset + 2560`), materiais `0x0747` (`materials.xml` / `material.pak`, incl. transparencia `OpacityShiftLayer`), texturas `.dds` (BC1-BC3/RGBA8), terrenos `.h32` em tiles sem costura (`BuildTerrainTileFromH32`), `brush.lst` (`isCollisionOnly` + `eventMask`), `objects.lst` (`0x10` vegetacao), esqueletos/animacoes `.caf` (`0x0829` com `loadSkinnedCharacterAsync`, `switchAnimationClipAsync` e maquina de estados `AnimationController`), efeitos `ParticleEffect` + `DeferredLight` via `VfxParticleSystem`, fisica `CryPhysics` (`CPhysicalWorld`, `RayWorldIntersection`) + `CryEntitySystem` (`CIDGenerator`), submetendo lotes instanciados (`drawMeshInstanced`) via [VisibilityCuller.js](../public/js/scene/VisibilityCuller.js) (frustum 6 planos, LOD, Hi-Z 64x36) e [WorldStreamingManager.js](../public/js/scene/WorldStreamingManager.js) (chunks `128m x 128m`, orcamento `4 ms/frame`, eviccao de VRAM `deleteBuffer`) com [ShaderVariantManager.js](../public/js/ral/ShaderVariantManager.js) (`512 B` uniform stride e 4 luzes pontuais dinamicas) ao `WebGPUBackend` (ou `WebGL2Backend`).
4. Executa nativamente em WASM/Browser: `CryFont` (`FreeType 2`), `CryInput` (`CWebInput : public IInput`), `CrySoundSystem` (`OggS`/Vorbis ligado a `WebAudioSoundBridge.js`) e `CryScriptSystem` (`Lua 4.1 alpha`).
5. Decodifica XMLs binarios `0x80` (`ui.pak`, `Strings.pak`, `l10n/`) com `XmlFixupText` e mesclagem multi-camada L10N (`data.pak` + `z_patch001.pak`), lê configuracoes nativas (`system.cfg`, `SystemOptionGraphics.cfg`, `aiongraopdeck.dat`, `sc_renew.dat`) via `/api/vfs/client-configs` e [GraphicsProfileManager.js](../public/js/config/GraphicsProfileManager.js), gerencia cache PAK com orcamento dinamico e sonda OOM em C++ WASM (`INITIAL_MEMORY=33554432`, `MAXIMUM_MEMORY=2147483648` `2 GB`, `STACK_SIZE=2097152`, `ABORTING_MALLOC=0`, sem `MEMORY64`), utiliza os XMLs nativos como fonte unica de verdade da UI (`UI_Preload.xml`, `ui_colortable.xml`, `UI_Login` sem `Sair`, `UI_ServerSelect` com duplo clique/`Enter`, `UI_Select` com memoria de slot, `UI_Create` passo 2 unificado + stream `/api/byoc/video` `.bik -> .mp4` Range `206`, [LoadingScreenManager.js](../public/js/ui/LoadingScreenManager.js) `.dds`, cursor global `--aion-active-cursor`, HUD completo + hot-reload via `/api/vfs/locate`), captura input sem reflow (`_getCachedCanvasRect`), exibe overlay diagnostico estendido (`F3` WebGPU/VRAM/WASM/PAK/Shaders/Input + `F4` Free Cam) e executa keepalive `CM_PING` (`CHAR_SELECT`/`IN_WORLD`) + `returnToServerSelect()` via [AionProtocolClient.js](../public/js/net/AionProtocolClient.js) e proxy WS->TCP [AionWsTcpProxy.js](../server/AionWsTcpProxy.js) (`/ws/aion`).

*(Arquiteturas historicas de host streaming `AionHostEngine.js`/`/api/game/frame` e mock offline `MODEL_A_SCENE` foram permanentemente removidas.)*

---

## 2. Arquitetura-Alvo: CryEngine Executando Nativamente no Navegador

```mermaid
flowchart TB
    subgraph Browser["Navegador do Jogador (Execucao 100% Local)"]
        DOM["UI / Canvas / Pointer / Keyboard / Gamepad"]
        WASM["Modulos CryEngine C++ -> WebAssembly (CrySystem, Cry3DEngine, CryPhysics, CryAnimation, CryEntitySystem, CryFont, CryMovie, CryScriptSystem, AionGameCore)"]
        PAL["Platform Abstraction Layer Web (WebSpecific.h / CryPak VFS / AudioBridge / InputBridge / NetBridge)"]
        RAL["Render Abstraction Layer JS (WebGPUBackend principal / WebGL2Backend fallback)"]
        Storage["IndexedDB + CacheStorage / OPFS (Assets .pak verificados por SHA-256)"]
        Audio["Web Audio API"]
    end

    subgraph Network["Rede / Backend Minimo"]
        Static["Servidor Estatico / CDN (HTML, JS, WASM, Bundles)"]
        Proxy["Proxy WebSocket /ws/aion -> TCP 2106 (Login) / 7777 (Game)"]
        Assets["Servidor / Origem BYOC de .pak"]
    end

    DOM --> PAL
    Storage <--> PAL
    PAL <--> WASM
    WASM --> RAL
    WASM --> Audio
    WASM <--> Proxy
    Static --> Browser
    Assets --> Storage
```

### Principios Inegociaveis da Arquitetura-Alvo

1. **Zero Streaming de Video ou Captura Remota:** Toda logica de engine, decodificacao de `.pak`, parsing de geometria `.cgf`/`.chr`, materiais, terreno `.h32`, simulacao fisica/animacao e submissao grafica ocorre na CPU/GPU do proprio jogador.
2. **Codigo C/C++ Original da CryEngine Recompilado para WASM:** Os modulos reconstruidos em `D:\AION CLASSIC 5.0 - EMULADOR\Ferramentas e Documentos\Códigos bin64` formam a base C/C++, preservando os caminhos `#if defined(WIN32)` / `WIN64` originais enquanto adicionam uma camada limpa para Emscripten (`__EMSCRIPTEN__` / `CRY_PLATFORM_WEB`).
3. **Linkagem Estatica Modular no WASM:** Ao inves de `LoadLibrary("Cry3DEngine.dll")` e `GetProcAddress`, os subsistemas exportam suas fabricas (`CreateCry3DEngine`, `CreatePhysicalWorld`, `CreateCharManager`, `CreateEntitySystem`, `CreateScriptSystem`, `CreateMovieSystem`, `CreateCryFontInterface`) para registro estatico direto em `CSystem` / ambiente WebAssembly.
4. **WebGPU como Backend Primario:** Geometria indexada, matrizes de instancia/esqueleto e texturas DDS (BC1/BC3 quando suportado por `texture-compression-bc`, ou RGBA8 decodificado em WASM como fallback) sao enviados do heap linear WASM diretamente para `WebGPUBackend` (ou `WebGL2Backend` como alternativa universal).
5. **Reaproveitamento de Componentes Existentes Validos:** `public/js/ral/WebGPUBackend.js`, `public/js/ral/WebGL2Backend.js`, `public/js/storage/AssetCache.js`, `public/js/ui/CursorManager.js`, `public/js/ui/MobileControls.js`, `server/SessionManager.js`, `server/SecurityShield.js` e o algoritmo de deofuscacao `.pak` de `server/PakExtractor.py` sao reaproveitados diretamente.
