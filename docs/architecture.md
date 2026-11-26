# Arquitetura Tecnica: Estado Real vs. Arquitetura-Alvo WebAssembly/WebGPU

## 1. Diagnostico da Arquitetura Existente no Repositorio

A auditoria direta do codigo-fonte em `D:\AION CLASSIC - BROWSER PORT` revelou tres camadas distintas e frequentemente contraditorias na documentacao historica:

### 1.1 Modo Padrao Ativo Atual: `WASM_CRYENGINE` (Fases 1–5: `CrySystem/CryPak` + `Cry3DEngine` + `CryAnimation` + `CryPhysics` + `CryEntitySystem` + `CryFont` + `CryInput` + `CrySoundSystem` + `CryScriptSystem` + `AionXmlAion` + `AionNetAion` sobre 22 PAKs) — `IMPLEMENTADO`

Apos a execucao da Fase 5 em [app.js](../public/js/app.js), [AionScene.js](../public/js/scene/AionScene.js), [WebAudioSoundBridge.js](../public/js/audio/WebAudioSoundBridge.js), [AionProtocolClient.js](../public/js/net/AionProtocolClient.js), [AionGameUiOverlay.js](../public/js/ui/AionGameUiOverlay.js) e [CryEngineWasmClient.js](../public/js/wasm/CryEngineWasmClient.js), a rota padrao (`/` e `/?mode=wasm`, com `?renderer=webgl2` opcional) executa localmente sem `Aion.bin` e sem `/api/game/frame`:
1. Carrega [aion_cryengine.wasm](../public/wasm/aion_cryengine.wasm) (`1.554.228` bytes, SHA-256 `8813E34777EF70D8CABCA09628E257BEEC650F9EB21013953E1B6F8C1EBFC245`) e [aion_cryengine.js](../public/wasm/aion_cryengine.js) (`80.355` bytes, SHA-256 `6A6B9867888446281B4B5E656636254A78943440EB7563D920A6191808B2CD9A`) com `locateFile` versionado (`?v=phase5`) e `Cache-Control: no-cache` + `ETag` em `server.js`.
2. Indexa apenas o tail EOCD + Central Directory de `22` arquivos `.pak` (`2.744` entradas, incluindo `Data/ui/ui.pak`, `Data/material/material.pak`, `Data/Strings/Strings.pak`, `data/fonts/fonts.pak`, `Sounds/Sounds.pak`, `Sounds/UI/UI.pak` e `Sounds/music/Pak_001.pak`) via `File.slice()` ou `Range: bytes=...` (`206 Partial Content` em `/api/byoc/pak`), cacheando fatias individuais em OPFS/IndexedDB ([AssetCache.js](../public/js/storage/AssetCache.js)) com download frio inicial `< 6,0 MB` e descompressao em C++ (XOR 32B NCSOFT + `zlib`).
3. Decodifica `.cgf` (`"NCAion"` `0x0750`), layout `MTL_CHUNK_DESC_0747` (diffuse, `_ddn`, `_sp`, `_illum`), XML `materials.xml` externo (`<MaterialsLibrary>`) e `material.pak` (`<material>`/`<material_client>`), texturas `.dds` (BC1-BC3/RGBA8), terrenos `.h32` (`land_map.h32` + `cover_low_000.dds`), lista `brush.lst` (`21` geometrias / `257` instancias), esqueleto `lf.cgf` (`105` ossos) com skinning C++ (`CrySkinFull`) em `5` slots equipaveis animados por `.caf` (`0x0829`) e simulacao/raycast nativos em `CryPhysics` (`CPhysicalWorld`, `SetHeightfieldData`, `RayWorldIntersection`) + `CryEntitySystem` (`CIDGenerator`), submetendo atualizacoes dinamicas de vertices por frame ao `WebGPUBackend` (ou `WebGL2Backend`).
4. Executa nativamente em WASM/Browser: `CryFont` (`FreeType 2` rasterizando `AIONAtreia.ttf` — `12.263` glifos — para billboard RGBA8 `Daeva [Lv.50]` e placas remotas), `CryInput` (`CWebInput : public IInput`), `CrySoundSystem` (`OggS`/Vorbis drenado por `WebAudioSoundBridge.js`) e `CryScriptSystem` (`Lua 4.1 alpha` com binds `aion_xml_*`, `aion_net_status` e `aion_*`).
5. Decodifica `52/52` XMLs binarios `0x80` de `Data/ui/ui.pak` (`ui_login.xml`, `ui_serverselect.xml`, `ui_select.xml`, `ui_game.xml`) e tabelas de `Strings.pak` (`AionXmlAion.cpp` + `FixupText`), e executa o protocolo binario AION Classic 5.0 (`AionNetAion.cpp`: `LoginCrypt` Blowfish PI/XORPass/Checksum/RSA-1024 `'WEBP'`, `GameCrypt` `SM_KEY`/Rolling-XOR, `CM_*`/`SM_*` e entidades `CIDGenerator`) via proxy WS->TCP transparente [AionWsTcpProxy.js](../server/AionWsTcpProxy.js) (`/ws/aion`, Login `:2106` / Game `:7777`).

### 1.2 Modo Legado Isolado (`?mode=legacy` / `LIVE_GAME` / Host Frame Streaming) — `OBSOLETO`

Mantido estritamente atras de `?mode=legacy` (e rotas de API legadas) apenas para compatibilidade temporaria com suites anteriores da engenharia de streaming (`AionHostEngine.js`, `aion_bridge.cpp`, `version.dll`). **Nao e executado no fluxo padrao e e proibido como destino arquitetural.**

### 1.3 Modo Cena JSON Offline (`MODEL_A_SCENE`) — `OBSOLETO`

Sustentava anteriormente [terrain_mesh.json](../public/assets/terrain_mesh.json) e [character_mesh.json](../public/assets/character_mesh.json) via [PakExtractor.py](../server/PakExtractor.py), superado agora pelo carregamento direto em C++ WebAssembly no navegador.

### 1.4 Documentacao Historica Legada em `docs/en/` — `OBSOLETO`

Os documentos sob `docs/en/development/` descreviam uma compilacao `aion_engine.wasm` em `src/wasm_engine/` (12/12 modulos) inexistente; foram limpos e substituidos pela documentacao em `docs/`.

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
