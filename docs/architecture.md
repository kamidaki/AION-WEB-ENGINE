# Arquitetura Tecnica: AION WEB PORT & AION WEB ENGINE

> [!CAUTION]
> **REGRA ARQUITETURAL ABSOLUTA:**  
> **"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"**

## 1. Arquitetura Ativa: Execucao 100% Nativa no Navegador + Gerenciamento de Sessoes no Host

**AION WEB PORT** executa **AION WEB ENGINE** integralmente no navegador de cada jogador via WebAssembly (`engine-wasm/` -> `public/wasm/aion_cryengine.wasm`) + WebGPU/WebGL2 + proxy binario `/ws/aion`:

- **BYOC Apenas Durante o Desenvolvimento:** O modelo *Bring Your Own Client* (BYOC) e empregado apenas durante o desenvolvimento (garantindo tambem ausencia total de binarios proprietarios no Git). Na arquitetura operacional consolidada nas **4 Macro-Fases**:
  1. **Fase 1:** Fazer a portabilidade web funcionar 100%.
  2. **Fase 2:** Modificar para que so o HOST precise do CLIENT (`AION_CLIENT_PATH` permanece exclusivamente no servidor Host Web Port).
  3. **Fase 3:** Garantir que o jogador final so precisara acessar a URL para jogar (zero instalacao local na maquina do jogador).
  4. **Fase 4:** Garantir que o web port esteja funcionando normalmente como MMORPG, igual era no CryEngine Windows, so que 100% no navegador, com o Host Web Port realizando todo o gerenciamento correto e isolado de sessoes de jogo para cada navegador remoto.

### Pipeline Tecnico Atual Verificado

1. Carrega [aion_cryengine.wasm](../public/wasm/aion_cryengine.wasm) (`1.641.431` B) e [aion_cryengine.js](../public/wasm/aion_cryengine.js) em WebAssembly puro no navegador.
2. Monta indices Central Directory de `.pak` servidos pelo Host via HTTP `Range: bytes=...` (`206 Partial Content`), cacheando fatias verificadas em OPFS/IndexedDB ([AssetCache.js](../public/js/storage/AssetCache.js)) e descomprimindo em C++ (XOR 32B NCSOFT + `zlib`).
3. Decodifica `.cgf` (`"NCAion"` `0x0750` com resolucao global/local de sub-materiais `MTL_MULTI` `0x0747`), texturas `.dds` (BC1-BC3/RGBA8 com mip chain em CPU para personagens e camadas de detalhe), terrenos `.h32` em tiles sem costura (`BuildTerrainTileFromH32` + projecao `DetailTexture` por `surfaceId` e exclusao de sobreposicao coarse), `brush.lst` (`isCollisionOnly` + `eventMask`), `objects.lst` (`0x10` vegetacao), esqueletos e animacoes `.caf` (`0x0829` com `10` slots equipaveis fixos, remapeamento de links por nome de osso `RemapSlotLinksToSkeleton` para cabelo/partes no `Bip01 Head`, cache/prewarm de clips sem lag de troca, flag `twoSided` com backface culling e tintura `skinRGB`/`hairRGB`/`dyeColor` via `<diffuse>_mask.dds` a partir dos `76` bytes de `PlayerAppearance`), efeitos `ParticleEffect` + `DeferredLight` via `VfxParticleSystem`, fisica `CryPhysics` (`CPhysicalWorld`, `RayWorldIntersection`) + `CryEntitySystem` (`CIDGenerator`), submetendo lotes instanciados (`drawMeshInstanced`) via [VisibilityCuller.js](../public/js/scene/VisibilityCuller.js) e [WorldStreamingManager.js](../public/js/scene/WorldStreamingManager.js) ao `WebGPUBackend` (ou `WebGL2Backend`).
4. Executa nativamente em WASM/Browser: `CryFont` (`FreeType 2`), `CryInput` (`CWebInput : public IInput`), `CrySoundSystem` (`OggS`/Vorbis ligado a `WebAudioSoundBridge.js`) e `CryScriptSystem` (`Lua 4.1 alpha`).
5. Decodifica XMLs binarios `0x80` (`ui.pak`, `Strings.pak`, `l10n/`) com `XmlFixupText` e mesclagem multi-camada L10N, le configuracoes nativas (`system.cfg`, `SystemOptionGraphics.cfg`, `aiongraopdeck.dat`, `sc_renew.dat`) via `/api/vfs/client-configs` e [GraphicsProfileManager.js](../public/js/config/GraphicsProfileManager.js), reproduz videos `.bik -> .mp4` (`Range 206`), exibe telas `.dds` em [LoadingScreenManager.js](../public/js/ui/LoadingScreenManager.js), gerencia sessoes isoladas por navegador remoto em [SessionManager.js](../server/SessionManager.js) e trafega pacotes criptografados via [AionProtocolClient.js](../public/js/net/AionProtocolClient.js) e [AionWsTcpProxy.js](../server/AionWsTcpProxy.js) (`/ws/aion`).

---

## 2. Diagrama da Arquitetura Host -> Navegador Remoto via URL

```mermaid
flowchart TB
    subgraph Browser["Navegador Remoto do Jogador (Acesso Apenas via URL)"]
        DOM["UI XML / Canvas / Pointer / Keyboard / Gamepad"]
        WASM["Modulos CryEngine C++ -> WebAssembly (CrySystem, Cry3DEngine, CryPhysics, CryAnimation, CryEntitySystem, CryFont, CryMovie, CryScriptSystem)"]
        PAL["Platform Abstraction Layer Web (CWebCryPak / AudioBridge / InputBridge / NetBridge)"]
        RAL["Render Abstraction Layer JS (WebGPUBackend principal / WebGL2Backend fallback)"]
        Storage["IndexedDB + OPFS (Cache Local de Fatias .pak)"]
        Audio["Web Audio API"]
    end

    subgraph Host["Host Web Port (Unico Detentor do Client em Producao)"]
        SessionMgr["SessionManager + SecurityShield + GeoIP (Sessoes Isoladas por Navegador)"]
        HostVfs["ClientVfsService (Fatias sob demanda HTTP Range 206 do Client no Host)"]
        Proxy["AionWsTcpProxy (/ws/aion -> TCP 2106 Login / 7777+ Game)"]
    end

    DOM --> PAL
    Storage <--> PAL
    PAL <--> WASM
    WASM --> RAL
    WASM --> Audio
    HostVfs --> Storage
    SessionMgr --- HostVfs
    SessionMgr --- Proxy
    WASM <--> Proxy
```

### Principios Inegociaveis da Arquitetura

1. **Proibicao Absoluta:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`. Toda decodificacao de `.pak`, parsing de geometria `.cgf`/`.chr`, materiais, terreno `.h32`, simulacao fisica/animacao e renderizacao ocorre na CPU/GPU do navegador do jogador.
2. **Codigo C/C++ Original da CryEngine Recompilado para WASM:** Os modulos em `Códigos bin64` formam a base C/C++ compilada com Emscripten (`__EMSCRIPTEN__`).
3. **Linkagem Estatica Modular no WASM:** Subsistemas registrados estaticamente sem `LoadLibrary` Win32.
4. **WebGPU como Backend Primario:** Geometria indexada, matrizes de instancia, tinturas de mascara `_mask.dds` e texturas DDS sao processadas diretamente em `WebGPUBackend` (com `WebGL2Backend` como alternativa automatica).
5. **Host Centralizado e Jogador Zero-Install (URL-Only):** Apenas o Host armazena o cliente original na Fase 2+, gerenciando fila, seguranca e sessoes independentes para cada jogador conectado via URL.
