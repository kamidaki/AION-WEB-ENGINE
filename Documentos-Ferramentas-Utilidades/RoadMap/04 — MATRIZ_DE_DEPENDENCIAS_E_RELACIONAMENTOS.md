# 04 — Matriz de Dependências e Relacionamentos

> **Mapa Arquitetural Relacional** | Demonstra quais módulos dependem de quais fontes oficiais, como alterações se propagam e quais componentes exigem sincronização obrigatória.
>
> **Referências cruzadas:** [01 — Estado Atual](./01%20—%20ESTADO_ATUAL_DO_PROJETO.md) · [03 — Roadmap](./03%20—%20ROADMAP_DE_DESENVOLVIMENTO.md) · [05 — Regras de Engenharia](./05%20—%20REGRAS_DE_ENGENHARIA_E_CUIDADOS.md) · [08 — Arquitetura Multiplataforma](./08%20—%20ARQUITETURA_MULTIPLATAFORMA.md) · [11 — Auditoria Version.dll](./11%20—%20AUDITORIA_VERSION_DLL.md).

---

## 1. Diagrama de Fluxo e Dependências Estruturais

```mermaid
flowchart TD
    EMU["Backend & Emulador (Login 2106 / Game 7777-7779 / Chat 10241)"]
    VDLL["Version.dll -> WebCompatibilityAdapter + VersionDllProtocolBridge"]
    PAK["Data.pak & L10N (ENG / BRA / MOB)"]
    UIXML["XMLs de UI (ui/*.xml) & Fontes (font/*)"]
    TEX["Texturas (.dds) & Modelos (.cgf/.chr/.caf)"]
    WASM["Engine C++/WASM (56 unidades, 374 exports)"]
    RAL["Renderizador WebGPU / WebGL2 (RAL)"]
    GAME["Gameplay: Movimento, Câmera, Input, Combate, Skills"]
    COND["HudConditionManager (5 Estados + Regras Servidor)"]
    HUD["HUD, Radar, Fly Gauge, Chat, Quickbar, Widgets"]
    DLG["Janelas: Inventory, Profile, Skills, Quests, Map, Options"]
    PLAT["Runtimes: Desktop / Discord Activity / Mobile Web / APK WebView"]

    EMU <--> VDLL
    VDLL --> WASM
    VDLL --> COND
    PAK --> UIXML
    PAK --> TEX
    UIXML --> WASM
    TEX --> WASM
    WASM --> RAL
    WASM --> GAME
    RAL --> GAME
    GAME --> COND
    UIXML --> HUD
    UIXML --> DLG
    TEX --> HUD
    TEX --> DLG
    COND --> HUD
    COND --> DLG
    PLAT --> VDLL
    PLAT --> PAK
    PLAT --> RAL
    PLAT --> GAME
    PLAT --> COND
```

---

## 2. Matriz Relacional Completa (20 Componentes)

| Componente | Fonte Oficial de Dados / Verdade | Depende Diretamente de | Impacta / Alimenta | Requisito de Sincronização Obrigatória |
|---|---|---|---|---|
| **1. `Version.dll` (Adaptação Web)** | `Código Fonte - Version.dll` (27 arquivos) + Emulador | Backend/Emulador (`SM_VERSION_CHECK`, `0x11B`, `0x1E2`–`0x1E5`), Browser Runtime | Protocolo WASM, `HudConditionManager`, Inventário, Profile, Aion Look, Daeva Pass, Charge Skills, Global Trade, Harpa/Bard | Qualquer mudança de opcode ou `capFlags` no emulador exige atualização sincronizada em `WebCompatibilityAdapter.js` e `VersionDllProtocolBridge.js` |
| **2. `Data.pak` (VFS / L10N)** | Instalação do cliente (`l10n/ENG`, `BRA`, `MOB`, `data/*.pak`) | Backend `ClientVfsService.js`, `WasmVfsBridge.js`, Plataforma (Desktop vs Mobile) | XMLs de UI, Fontes, Texturas, Strings, Tabelas de Itens/Skills/Quests | `L10N/MOB` deriva de `L10N/BRA` por cópia sem jamais alterar `BRA`; cliente Windows lê `ENG`/`BRA` intactos |
| **3. XMLs de UI (`ui/*.xml`)** | `Data.pak` (`ui/game/`, `ui/login/`, `ui/common/`, `ui/style/`) | `Data.pak`, Parser BXML/XML WASM | `CryUiAssetCatalog.js`, `CryUiLayoutEngine.js`, `PakWidgetFactory.js`, HUD, Widgets, Janelas | Coordenadas, âncoras, hierarquias e nomes de widgets (`default_quna`, `charge_btn`, `fly_gauge01`, `tabbtn_account_info`) devem corresponder aos nomes oficiais dos XMLs |
| **4. Fontes (`font/*`)** | `Data.pak` (`font/AIONAtreia.ttf`, XMLs de estilo/fonte) | `Data.pak`, Browser FontFace API | HUD, Chat, Nameplates, Combat Text, Janelas de Inventário/Profile/Quests/Options | Mesma família/métrica e fallbacks entre Canvas 2D (nameplates/radar) e DOM/CSS |
| **5. Texturas (`.dds`)** | `Data.pak`, `Textures/*.pak`, `Objects/**/*.pak` | `Data.pak`, Decodificador DDS/BCn WASM | Renderizador 3D, Ícones de Itens/Skills, Skins 9-slice, Radar `NewMap`, Fumaça BR | Evitar re-decodificação por frame; cache O(1) sincronizado com `AssetCache.js` e `StreamingResourcePool.js` |
| **6. Renderizador (WebGPU / WebGL2)** | Especificações WebGPU / WebGL2 + Shaders CryEngine | Engine WASM, Texturas, `GraphicsProfileManager`, Gate Pré-Boot | Cena 3D, Studio Portrait, Avatar 3D no Profile, VFX, Performance Multiplataforma | Opções em `Options -> Graphics` devem refletir 100% em pipelines reais de ambos os backends (WebGPU e WebGL2) |
| **7. Engine (C++ / WASM)** | `engine/src/**` + `AionEngine.wasm` | Browser WASM Runtime, `Data.pak`, Protocolo de Rede | Renderizador, Física, Animações, Decodificadores, Criptografia de Rede | Recompilação via `build and publish.bat` atualiza `frontend/wasm/` e `Compilação Final/` |
| **8. Sistemas de Gameplay** | Pacotes autoritativos do Emulador + Tabelas `Data.pak` | Engine WASM, Backend/Emulador, Input, Câmera | Animações (15 estados), Combate, Voo/Planagem, Teleporte, Quests, `HudConditionManager` | Cliente nunca inventa dano/HP/voo; reconcilia sempre com `SM_ATTACK`, `SM_CASTSPELL_RESULT`, `SM_FLY_TIME`, `SM_STATUPDATE_*` |
| **9. HUD Principal** | `ui/*.xml` + `HudConditionManager` + `Aion0006.jpg` | XMLs, Fontes, Texturas, Gameplay, `HudConditionManager`, Plataforma | Retrato 3D, HP/MP/DP, EXP, Target Frame, Chat, Quickbar, Start Bar | Alterna layout completo entre Desktop (`cry-hud.css`) e Mobile (`mobile-controls.css` + `L10N/MOB`) |
| **10. Widgets (Radar, Fly Gauge, Quest Tracker, Cast Bar)** | `radar_dialog.xml`, `fly_gauge`, `skill_delay_dialog.xml` | XMLs, Texturas `NewMap`, `SM_FLY_TIME`, `SM_CASTSPELL`, `HudConditionManager` | Navegação, percepção espacial, tempo de voo real, barra de charge 1–4 | Fly Gauge depende de `SM_FLY_TIME` e flag de zona; nunca desenhar anel estático fictício |
| **11. Interface de Inventário (`[I]`)** | `inventory_dialog.xml` + `inventory_fix.h` + `Aion0000.jpg` | XMLs, Texturas de ícones, `SM_INVENTORY_INFO`/`UPDATE`, `Version.dll` | Uso/equipamento de itens, Kinah, Quna, Premium Cube, descarte/ordenação | Sincronizado com `SM_QUNA_BALANCE` (`0x11B`), capacidade 27..135 e ocultação global de `charge_btn` |
| **12. Interface de Personagem / Profile (`[P]`)** | `player_info_dialog.xml` + `br_ui_cleanup.h` + `Aion0000.jpg` | XMLs, Avatar 3D WebGPU, `SM_STATS_INFO`, `SM_PLAYER_INFO`, `SM_STIGMA`, `SM_TITLE_INFO` | Equipamentos, 28 atributos, `Combat Talent`, `Stigma`, `Rank`, `Title`, `Motion`, `Detailed Attributes`, `Equipment Sets` | Sincronizado com visibilidade de elmo/capa (`CM_PLAYER_STATUS_INFO`/flags) e ocultação global de `tabbtn_account_info` |
| **13. Sistema de Habilidades (`[K]` & Quickbar)** | `client_skills`, `client_default_key.xml`, `SM_SKILL_LIST`, `charge_fix.h` | `Data.pak`, Emulador, `Version.dll`, Combate, Input | Barra 3×12 (Desktop) ou arcos curvos (Mobile), cooldowns (`0x33`/`0x48`), chains, charge 1–4 | Cooldown de Charge Stage 2+ sincronizado com `S 0x48` + `S 0x33` |
| **14. Sistema de Combate** | Emulador (`CM_ATTACK`, `CM_CASTSPELL`, `SM_ATTACK`, `SM_CASTSPELL_RESULT`) | Habilidades, Input, Câmera, Animações, VFX | Combat Text, reações de hit/morte, target/assist, estado de combate na HUD | Restrições de combate (`inCombat`) atualizam imediatamente `HudConditionManager` |
| **15. Sistema de Câmera** | `SceneCameraController.js` + Geometria de colisão `level.pak` | Engine WASM (raycast), Input (mouse/touch/Pointer Lock), Gameplay | Renderizador 3D, enquadramento de alvo/combate, prevenção de clipping em paredes | Sincronizado com `Options -> Graphics/Camera`, Pointer Lock e sensibilidade touch |
| **16. Sistema de Input** | `SceneInputController.js`, `InWorldHotkeyController.js`, `VirtualJoystickController.js` | Browser Events (Keyboard/Mouse/Pointer/Touch), Foco/Fullscreen, Plataforma | Movimento, Câmera, Quickbar, Chat (`<Enter>`), Janelas, Isolamento de atalhos do browser | Deve bloquear vazamento de `TAB`, `ALT`, `CTRL`, `F1..F12` e liberar teclas presas em `blur`/`visibilitychange` |
| **17. Backend e Emulador** | Emulador Aion Classic 5.0 (imutável) + `backend/` | Rede TCP local/remota, `AionWsTcpProxy.js`, `ClientVfsService.js` | Todo o estado autoritativo de sessão, mundo, combate, inventário e assets `.pak` | Emulador nunca é quebrado ou reescrito; adaptações ocorrem na camada proxy/web |
| **18. Browser Runtime (Desktop)** | Chrome/Edge/Firefox modernos (WebGPU ou WebGL2 + WASM) | `BrowserCompatibilityGate.js`, `FullscreenAfkController.js` | Renderizador, Áudio, Fullscreen `F11`, Input, Persistência local | Gate bloqueia antes de baixar/montar WASM/PAKs se faltar WebGL2 ou WASM |
| **19. Discord Activity** | Discord Embedded App SDK + CSP/Proxy de Origem | `PlatformRuntimeDetector.js`, `DiscordActivityBridge.js`, `SecurityMiddleware.js` | URLs relativas/proxy, headers CSP/COOP/COEP compatíveis com iframe, input contido, áudio após gesto | Não pode depender de popups externos, `window.open` nem origens bloqueadas pelo proxy Discord |
| **20. Mobile Runtime (Browser + APK Android WebView)** | Navegadores móveis modernos + Container Android WebView | `PlatformRuntimeDetector.js`, `AndroidWebViewBridge.js`, `L10N/MOB`, `MobileHudLayoutController.js` | Seleção `L10N/MOB`, HUD touch-first asiática, fullscreen imersivo, recuperação pós-suspensão | Escala de resolução dinâmica e redução de VRAM/draw-calls sem quebrar paridade funcional |
