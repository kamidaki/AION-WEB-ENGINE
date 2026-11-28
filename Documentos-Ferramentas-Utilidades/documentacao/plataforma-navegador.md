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

- **Armazenamento Persistente (`AssetCache.js`):** Fatias HTTP `206` dos `.pak` e índices binários `'ACLG' v2` de `ClientCatalogsAion.cpp` (itens, skills, quests, fly paths, zonas e lojas) são persistidos localmente em OPFS/IndexedDB com revalidação zero na segunda visita.
- **Compatibilidade Web:** Alocação de memória WASM dinâmica (`MAXIMUM_MEMORY=2GB` com fallback compatível para navegadores padrão sem `SharedArrayBuffer` ou headers restritivos quando executando em single-thread WASM), lock de teclado em tela cheia (`navigator.keyboard.lock(['Escape'])`), cursor dinâmico autêntico (`cursor_*.png`) e HUD adaptativo em touchscreens (`MobileControls.js`).

---

## 2. UI XML Nativa Classic 5.0 e Diálogos HTML `0x81`

- **Parser XML Binário (`AionXmlAion.cpp`) + Motor Stream `0x81`:** Leitura nativa de UI XML `0x80` comprimida em `.pak` e decodificador stream exato `0x81` (descoberto via REA em `CrySystem.dll`, offset `0xed3d8`) para os `.xhtml` criptografados de NPCs e quests, processados com sanitização XSS em [`DialogHtmlEngine.js`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/js/ui/DialogHtmlEngine.js).
- **Fluxo Integral de Lobby e UI PAK Modular (`CryUiRenderer.js` + `CryPakDialogChrome.js`):** Arquitetura dividida em `js/ui/{assets,pak,screens,hud,dialogs,mobile}/` com molduras 9-slice autênticas lidas dos `.pak`:
  - Cartões de seleção de servidor (`ui_serverselect`) com indicador `"Último login"`, estado online e modal `SM_PLAY_FAIL` preservando lista de servidores;
  - Santuário `login_c50_select` com 8 slots fixos, teclado virtual embaralhado (`second_password_dialog` -> `CM_CHARACTER_PASSKEY`), verificação de apelido (`CM_CHECK_NICKNAME`) e criação interativa completa com 76 bytes de `PlayerAppearance` (presets, 42 sliders, altura, paletas de cor e prévias de voz `vlogin1_*.ogg`).
- **HUD e Janelas In-Game (14 Hotkeys PAK):** Quickbars 1–4, barra de conjuração, faixas de buffs, proc reativo `[Q]` de chain skills (`PathAndSkillAion.cpp`), Cubo `I`, Perfil `P` (17 slots com troca visual 3D imediata), Habilidades `K`, Diário `J` + Tracker lateral, Mapa Mundial `M` + Radar circular DDS (`MapRadarWidget.js`), Saque (`"Pegar Tudo"`), Loja NPC, Armazém, Grupo/Aliança, Legião `G`, Amigos `V`, Correio, Trade Broker `N`, Abyss Siege e janela de chat com canais do `ChatServer :10241` — todos renderizados por chrome PAK autêntico mesmo com foco ativo no canvas 3D.

---

## 3. Áudio Espacial e Cutscenes In-Engine (`CryMovieAion`)

- **Áudio (`CrySoundAion.cpp` + `WebAudioSoundBridge.js`):** Decodificação nativa **MS-ADPCM (`0x0002`)** e **IMA-ADPCM (`0x0011`)** em WASM alimentando Web Audio API 3D spatial panner e máquina dual-deck `MusicSystem` com crossfade entre combate, voo e ambiente, respeitando suspensão de áudio durante estado AFK.
- **Cutscenes (`CryMovieAion.h/.cpp`):** Reprodutor in-engine acionado por `SM_PLAY_MOVIE` com interpolação Hermite/TCB e SLERP de câmera (`-Y_cry -> Web Y-up`), FOV animado, legendas UTF-16LE sincronizadas via `<CutSceneText>` e conclusão formal via `CM_PLAY_MOVIE_END` (`0x0123`).
