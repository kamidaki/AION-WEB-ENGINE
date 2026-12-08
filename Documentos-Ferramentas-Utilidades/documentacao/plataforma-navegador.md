# Plataforma de Navegador, Áudio, Cutscenes, XML UI e Mobile — AION WEB ENGINE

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
    SW-->>U: Shell estática + XML UI em cache e carregamento de aion_cryengine.wasm
    SW->>H: Bypass transparente em /api/* e /ws/aion
    U->>OPFS: Consulta fatias .pak e catálogos binários ACLG v2
    OPFS-->>U: Cache Hit local (SHA-256 validado) ou Fetch Range 206 imutável do Host
```

- **Armazenamento Persistente (`AssetCache.js`):** Fatias HTTP `206` dos `.pak` e índices binários `'ACLG' v2` de `engine/src/data/ClientCatalogsAion.cpp` (itens, skills, quests, fly paths, zonas e lojas) são persistidos localmente em OPFS/IndexedDB com revalidação zero na segunda visita.
- **Compatibilidade Web & Multiplataforma:** Gate pré-boot (`BrowserCompatibilityGate.js`), alocação dinâmica de memória WASM (`MAXIMUM_MEMORY=2GB`), cursor dinâmico autêntico (`cursor_*.png`), índice VFS O(1) (`WasmVfsBridge.js`), isolamento de atalhos em modo jogo, suporte a 4 perfis de runtime (`desktop-web`, `discord-activity`, `mobile-web`, `android-webview`) e projeto base Android WebView (`Código Fonte - Aion Web Port/android-webview/`).

---

## 2. Arquitetura Declarativa XML UI, HUD Desktop/Mobile e Diálogos `0x81`

- **Sistema Centralizado XML UI (`frontend/ui/xml/` + `frontend/js/ui/xml/`):** 6 arquivos XML genuínos (`ui_manifest.xml`, `tokens.xml`, `components.xml`, `desktop_hud.xml`, `desktop_dialogs.xml`, `mobile_hud.xml`) com validador de schema, herança multinível `extends`, interpolação de tokens e solver de layout responsivo validado ao vivo com `0` colisões e `0` cortes em **12 resoluções** (7 Desktop `1280x720..3840x2160` + Ultrawide `2560x1080`/`3440x1440` e 5 Mobile Portrait/Landscape `360x640..915x412`).
- **Parser XML Binário (`AionXmlCodec.cpp`) + Motor Stream `0x81` (`AionXmlHtmlStream.cpp`):** Leitura nativa de UI XML `0x80` em `.pak` e decodificador stream `0x81` para `.xhtml` criptografados de NPCs e quests, sanitizados contra XSS em [`DialogHtmlEngine.js`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/js/ui/DialogHtmlEngine.js).
- **HUD Desktop & Janelas Nativas:** Quickbar 3×12 empilhada com gap `2px` e cooldown numérico, Target Info com telemetria/atitude e anel rúnico no solo, tooltips nativos com comparação lado a lado (`XmlTooltipManager.js`), Inventário `[I]` com raridade/badges `T`/`B`/`E`/Drag & Drop/menu de contexto (`InventoryInteractionController.js`), Perfil `[P]` com Studio Portrait 3D frontal e abas, Quests `[J]` em pergaminho iluminado, Skills `[K]`, Radar `NewMap` + Mapa `[M]` e Game Menu `[O]` com 5 seções e favoritos.
- **HUD Mobile Exclusiva (`L10N/MOB` + `frontend/js/ui/mobile/`):** Layout dedicado Portrait e Landscape (não uma redução simples do desktop) preservando ativos e estética nativa, com joystick virtual, semi-arco de habilidades, chains por long-press, grade utilitária `2×3` e Mobile Inventory Touch Sheet.

---

## 3. Sistema Centralizado de Efeitos, Áudio Espacial e Cutscenes

- **Efeitos Visuais (`frontend/js/effects/`):** `VisualEffectsCatalog.js` e `VisualEffectsManager.js` unificam os 4 domínios (`world`, `object`, `entity`, `ui`) com pooling sem GC, budgets de prioridade e compatibilidade WebGPU + WebGL 2.0.
- **Áudio (`engine/src/media/CrySoundAion.cpp` + `WebAudioSoundBridge.js`):** Decodificação nativa **MS-ADPCM (`0x0002`)** e **IMA-ADPCM (`0x0011`)** em WASM alimentando Web Audio API 3D spatial panner e máquina dual-deck `MusicSystem`.
- **Cutscenes (`engine/src/media/CryMovieAion.h/.cpp`):** Reprodutor in-engine acionado por `SM_PLAY_MOVIE` com interpolação Hermite/TCB, SLERP de câmera, legendas UTF-16LE e encerramento via `CM_PLAY_MOVIE_END` (`0x0123`).
