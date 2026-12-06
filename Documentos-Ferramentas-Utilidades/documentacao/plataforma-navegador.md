# Plataforma de Navegador, Audio, Cutscenes e UI XML — AION WEB ENGINE

Versão em inglês: [English version](./plataforma-navegador.en.md)

---

## 1. Inicialização URL-Only e Cache em Navegador

```mermaid
sequenceDiagram
    participant U as Navegador do Jogador
    participant SW as Service Worker (/sw.js)
    participant H as Host Web Port (server.js)
    participant OPFS as OPFS / IndexedDB (AssetCache)

    U->>SW: Abre URL do Jogo (https://dominio)
    SW-->>U: Shell estática em cache + carregamento de aion_cryengine.wasm
    SW->>H: Bypass transparente em /api/* e /ws/aion
    U->>OPFS: Consulta fatias .pak e catálogos binários ACLG v2
    OPFS-->>U: Cache Hit local (SHA-256 validado) ou Fetch Range 206 imutável do Host
```

- **Armazenamento Persistente (`AssetCache.js`):** Fatias HTTP `206` dos `.pak` e índices binários `'ACLG' v2` de `engine/src/data/ClientCatalogsAion.cpp` (itens, skills, quests, fly paths, zonas e lojas) são persistidos localmente em OPFS/IndexedDB com revalidação zero na segunda visita.
- **Compatibilidade Web & Limitações Conhecidas:** Alocação de memória WASM dinâmica (`MAXIMUM_MEMORY=2GB` com fallback single-thread), cursor dinâmico autêntico (`cursor_*.png`) e índice VFS O(1) (`WasmVfsBridge.js`). **Pendências mapeadas:** gate explícito de detecção de compatibilidade antes do carregamento pesado, remoção dos controles flutuantes externos em favor do menu nativo `Options -> Graphics` e Fullscreen (`F11`), isolamento estrito de atalhos (`TAB`/`CTRL`/`ALT`/`SHIFT`), camada Discord Activity e pacote dedicado `L10N/MOB` para mobile/APK WebView (atualmente apenas `MobileControls.js` básico).

---

## 2. UI XML Nativa Classic 5.0 e Diálogos HTML `0x81`

- **Parser XML Binário (`engine/src/data/AionXmlCodec.cpp`) + Motor Stream `0x81` (`AionXmlHtmlStream.cpp`):** Leitura nativa de UI XML `0x80` comprimida em `.pak` e decodificador stream exato `0x81` (descoberto via REA em `CrySystem.dll`, offset `0xed3d8`) para os `.xhtml` criptografados de NPCs e quests, processados com sanitização XSS em [`DialogHtmlEngine.js`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/js/ui/DialogHtmlEngine.js).
- **Fluxo Integral de Lobby e UI PAK Modular (`CryUiRenderer.js` + `CryPakDialogChrome.js`):** Arquitetura dividida em `js/ui/{assets,pak,screens,hud,dialogs,mobile}/` com molduras 9-slice autênticas lidas dos `.pak` e ícones `.dds` resolvidos em O(1) (`CryUiAssetCatalog.js`).
- **HUD e Janelas In-Game — Verificado vs Parcial/Pendente:**
  - *Verificado:* Quickbars 1–4, barra de conjuração, faixas de buffs, proc `[Q]`, Cubo `[I]` 9x3 + barras bloqueadas `Cube 1`, Perfil `[P]` aba `Info` (17 slots DDS + Studio Portrait 3D frontal em fundo safira), Habilidades `[K]`, Diário `[J]` + Tracker, Mapa Mundial `[M]` + Radar `NewMap` recortado (`lc1a` 639 m), Target Frame + anel dourado/carmesim, Menu `[O]`, Chat flutuante transparente e diálogos `0x81`.
  - *Parcial / Pendente de Paridade Nativa:* `Fly Gauge` real com marcadores e dreno efetivo via `SM_FLY_TIME`, hidratação completa das sub-abas do Perfil (`Stigma`, `Rank / Competition`, `Title`, `Account Information`, `Detailed Attributes`), fidelidade integral de âncoras/escalas/fontes (`font/`) dos XMLs nativos e gerenciador unificado de visibilidade condicional da HUD.

---

## 3. Áudio Espacial e Cutscenes In-Engine (`CryMovieAion`)

- **Áudio (`engine/src/media/CrySoundAion.cpp` + `WebAudioSoundBridge.js`):** Decodificação nativa **MS-ADPCM (`0x0002`)** e **IMA-ADPCM (`0x0011`)** em WASM alimentando Web Audio API 3D spatial panner e máquina dual-deck `MusicSystem` com crossfade entre combate, voo e ambiente, respeitando suspensão de áudio durante estado AFK.
- **Cutscenes (`engine/src/media/CryMovieAion.h/.cpp`):** Reprodutor in-engine acionado por `SM_PLAY_MOVIE` com interpolação Hermite/TCB e SLERP de câmera (`-Y_cry -> Web Y-up`), FOV animado, legendas UTF-16LE sincronizadas via `<CutSceneText>` e conclusão formal via `CM_PLAY_MOVIE_END` (`0x0123`).
