# 03 — Roadmap de Desenvolvimento Ordenado

> **Estágio Global do Projeto (< 40% da Visão Final) | Alvo Inicial Obrigatório: Aion Classic 5.0**
>
> **Macro-Roadmap Público de 5 Fases (Lost Academy Group):**
> 1. **Fase 1 — Primeira Versão Estável para Navegadores:** Versão estável e jogável em navegadores desktop e mobile sobre o Aion Classic 5.0 (inicialmente BYOC em desenvolvimento).
> 2. **Fase 2 — Centralização do Client no HOST:** Cliente original mantido exclusivamente no HOST (`HOST_VFS_AUTHORITATIVE=true`), sem necessidade de download completo pelos jogadores.
> 3. **Fase 3 — Aplicativo Android WebView:** APK Android leve abrindo o Aion Web Engine hospedado publicamente em WebView (sem planos de app dedicado para iOS).
> 4. **Fase 4 — Compatibilidade com Múltiplas Versões:** Expansão modular para **Aion Retail NA**, **Aion Retail EU** e **Aion Classic EU** após estabilizar o Classic 5.0.
> 5. **Fase 5 — Engine Android Nativo (Opcional):** Estudo opcional de longo prazo independente de WebView (fora das prioridades imediatas).
>
> **Plano Mestre de Execução Técnica (Sprints Internos da Fase 1/2)** | Cada sprint segue o ciclo: **Implementar -> Compilar -> Testar (`npm test` + `cargo test` + validação ao vivo no navegador) -> Atualizar RoadMap -> Commit Coerente -> `git push`**.
>
> **Referências cruzadas:** [01 — Estado Atual](./01%20—%20ESTADO_ATUAL_DO_PROJETO.md) · [02 — Funcionalidades Pendentes](./02%20—%20FUNCIONALIDADES_PENDENTES.md) · [05 — Regras de Engenharia](./05%20—%20REGRAS_DE_ENGENHARIA_E_CUIDADOS.md) · [06 — Regras de Aceitação](./06%20—%20REGRAS_DE_ACEITACAO_E_TESTES.md) · [09 — Histórico de Evolução](./09%20—%20HISTORICO_DE_EVOLUCAO.md).

---

## Visão Geral das Fases

```mermaid
flowchart LR
    F0["Fase 0: Docs & RoadMap (APROVADO)"] --> F1["Fase 1: Version.dll & XML (APROVADO)"]
    F1 --> F2["Fase 2: UI/HUD & Fly Gauge (APROVADO)"]
    F2 --> F3["Fase 3: Física & Combate (APROVADO)"]
    F3 --> F4["Fase 4: Options & Gate (APROVADO)"]
    F4 --> F5["Fase 5: L10N/MOB & Mobile (APROVADO)"]
    F5 --> F6["Fase 6: Baseline v1.2.9 (APROVADO)"]
    F6 --> F7["Fases 7-11: QA-01..QA-14 (APROVADO)"]
    F7 --> F12["Fase 12: Auditoria Profunda, Graficos, Perf & Mobile (VALIDADO)"]
```

---

## Fase 0 — Documentação, Auditoria Visual (74 Capturas), Auditoria `Version.dll`, Pesquisa Mobile e RoadMap Central

- **Estado:** `APROVADO` (2026-12-06)
- **Objetivo:** Sincronizar documentação existente com o estado real, auditar 100% das 74 capturas anteriores, auditar 100% dos 27 arquivos da `Version.dll`, pesquisar visualmente o Aion Mobile asiático e consolidar o RoadMap central.
- **Entregas:**
  - Commit documental da Etapa 1 (`77cba4a` enviado para `origin/main`).
  - Criação integral dos 12 documentos do `RoadMap/`.
  - Commit e push organizados do pacote v1.2.9 já validado + documentos do `RoadMap/`.
- **Critério de conclusão:** Todos os documentos criados, sem contradições, referenciados em `indice.md`, `ConfigManager.runAutomatedAudit('.')` com 0 achados, push confirmado em `origin/main`.

---

## Fase 1 — Paridade Funcional `Version.dll` e Base de Interpretação XML/`font/` do `Data.pak` (Prioridade 1)

- **Estado:** `APROVADO` (2026-12-06 — commit `86ebfe8`, validado ao vivo nas Fases 2–11)
- **Itens cobertos:** `VDLL-01`, `VDLL-02`, `VDLL-03`, `VDLL-04`, `VDLL-05`, `VDLL-06`, `VDLL-07`, `VDLL-08`, `UI-01`.
- **Dependências:** Fase 0.
- **Módulos e arquivos afetados:**
  - `frontend/js/net/WebCompatibilityAdapter.js` + novo submódulo `frontend/js/net/VersionDllProtocolBridge.js` (mantendo cada arquivo < 600 linhas).
  - `frontend/js/net/AionProtocolClient.js`, `frontend/js/wasm/WasmNetBridge.js`, `frontend/js/wasm/WasmCatalogBridge.js`.
  - `backend/AionWsTcpProxy.js` (suporte opcional a telemetria HWID sanitizada na porta `loginPort + 1` e endpoint WS BR `2132`).
  - `frontend/js/ui/assets/CryUiAssetCatalog.js`, `CryUiLayoutEngine.js`, `frontend/js/ui/pak/PakItemSlotRenderer.js`, `frontend/css/modules/cry-hud.css`, `cry-pak-dialogs.css`.
  - `Documentos-Ferramentas-Utilidades/testes/web_compatibility_adapter.test.js` + novos testes para todos os opcodes e supressões.
- **Estratégia de implementação:**
  1. Portar fielmente toda a lógica `OBRIGATÓRIA` e `ADAPTADA` identificada em [11 — AUDITORIA_VERSION_DLL.md](./11%20—%20AUDITORIA_VERSION_DLL.md): detecção antecipada de `GSID` (`SM_VERSION_CHECK`), `capFlags`, decodificadores binários `SM_AIONLOOK_SHOP_LIST` (`0x1E2`), `SM_BR_TEMPLATE_SYNC` (`0x1E3`), `SM_BR_LOBBY_HUD` (`0x1E4`), `SM_DAEVAPASS_SYNC` (`0x1E5`), envio `CM_USE_CHARGE_SKILL` (`0x3E0`), `CM_AIONLOOK_SHOP_REQ`/`BUY` (`0x3E1`/`0x3E2`), `CM_BR_CLIENT_INFO`/`ITEM_QUERY` (`0x3E3`/`0x3E4`), supressor global + BR de pacotes `CM_*`, regras de limpeza global/BR de diálogos e widgets, preço unitário Global Trade e supressão do falso aviso Stop no Siel Hammer (`0x1A2`).
  2. Auditar os arquivos de `font/` no `Data.pak` e calibrar `@font-face` + tamanhos/pesos + renderização full-bleed (95% área útil) dos ícones de slot em `PakItemSlotRenderer.js` e CSS.
- **Testes obrigatórios:** Testes unitários completos para cada codec/supressor/regra em `npm test`, verificação real de login e recepção de pacotes do GameServer ativo, atualização de `VERSION_DLL.md` e `RoadMap`.
- **Critério de conclusão:** Matriz de equivalência `Version.dll` 100% implementada e testada sem regressões; ícones e fontes calibrados.

---

## Fase 2 — Paridade Visual de UI/HUD, Fly Gauge Real e `HudConditionManager` Unificado (Prioridade 2)

- **Estado:** `APROVADO` (2026-12-06 — commit `ca54465`)
- **Itens cobertos:** `UI-02`, `UI-03`, `UI-04`, `UI-05`, `UI-06`, `UI-07`, `HUD-01`.
- **Dependências:** Fase 1.
- **Módulos e arquivos afetados:**
  - Novo `frontend/js/ui/hud/HudConditionManager.js` (máquina de 5 estados + integração direta com regras globais/BR da `Version.dll` e estado real de classe/raça/nível/zona/combate/voo).
  - `frontend/js/ui/MapRadarWidget.js` (**Fly Gauge real** alimentado por `SM_FLY_TIME` e permissão de voo da zona, substituindo o anel verde estático).
  - `frontend/js/ui/hud/InWorldHudController.js`, `InWorldHotkeyController.js`, `frontend/css/modules/cry-hud.css` (chat `<Enter>` focus imediato, zero colisão com retrato, formatação HP/MP/DP, barra EXP, Quickbar 3×12 full-bleed, barra inferior direita filtrada para 5–6 ícones autênticos).
  - `frontend/js/ui/dialogs/CharacterDialogs.js` + novo submódulo `frontend/js/ui/dialogs/ProfileTabsRenderer.js` (6 abas sem `Account Information`, `Motion`, `Stigma`, `Rank / Competition`, `Title`, `Detailed Attributes`, `Equipment Sets`, `Combat Talent`, 28 atributos reais, checkboxes `show_helmet`/`show_manteau`, `Inventory [ I ]` + painel acoplado `Daeva Pass: Premium Cube` sem botão `+` Quna).
  - `frontend/js/ui/dialogs/WorldSystemDialogs.js`, `SocialEndgameDialogs.js`, `DialogWindowHost.js`, `LoadingScreenManager.js`, `SceneInputController.js` (Quests sem debug/placeholder, World Map categorias + `Bind Points` + `Nearby`, Skills sem recorte, Game Menu reflow sem itens mortos, NPC Dialog `0x81` no duplo-clique/`F`, loading scroll bar preservada).
- **Testes obrigatórios:** Testes unitários de `HudConditionManager` e Fly Gauge + captura ao vivo no navegador comparada lado a lado com `Aion0000.jpg` e `Aion0006.jpg`.
- **Critério de conclusão:** Paridade visual comprovada em capturas ao vivo para HUD normal, Fly Gauge, Chat `<Enter>`, Profile `[P]` + Inventory `[I]` + Premium Cube, NPC Dialog `0x81`, Quests, Skills e World Map.

---

## Fase 3 — Gameplay, Física, Câmera, 15 Estados de Animação e Combate Real ao Vivo (Prioridade 3)

- **Estado:** `APROVADO` (2026-12-06 — commit `7bd7c1a`)
- **Itens cobertos:** `GAME-01`, `GAME-02`, `GAME-03`.
- **Dependências:** Fase 2.
- **Módulos e arquivos afetados:**
  - `frontend/js/scene/subsystems/SceneCameraController.js` (raycast/spherecast anti-clipping de câmera contra muretas/paredes).
  - `frontend/js/scene/VisibilityCuller.js` (corrigir contador negativo `Frust`), `WorldChunkRenderer.js` (costura do horizonte).
  - `frontend/js/scene/AnimationController.js`, `WasmAnimationBridge.js`, `ScenePhysicsMovement.js`, `SceneRemoteEntities.js` (cobertura dos 15 estados de animação, blending, interrupções e voo/planagem).
  - `frontend/js/ui/hud/InWorldCombatHud.js`, `CombatTextManager.js`, `VfxParticleSystem.js`, `AionProtocolClient.js` (skills, chains, feedback de combate e eliminação do spam de teleporte).
- **Testes obrigatórios (AO VIVO NO NAVEGADOR CONTRA EMULADOR REAL):**
  1. Ativar `.invul`.
  2. Executar `.goto poeta`, localizar NPCs hostis Lv1 (usando `.moveto` se necessário), validar alvo, alcance, ataque básico, skills individuais, combos/chains, animações, VFX, dano e resposta/morte do NPC.
  3. Testar no `DUMMY` de Inggison (`.goto inggison` / `.moveto`), validando rotação completa de skills, tempo de cast, cooldowns, Charge/impacto e combat text.
  4. Capturar e inspecionar visualmente screenshots de cada estado e corrigir qualquer defeito encontrado antes de aprovar.
- **Critério de conclusão:** Combate real comprovado em Poeta e Inggison `DUMMY` com evidência visual, zero clipping de câmera, 15 estados de animação mapeados/testados.

---

## Fase 4 — Options/Graphics Nativo, Fullscreen (`F11`), Isolamento de Input e Gate Pré-Boot (Prioridade 4)

- **Estado:** `APROVADO` (2026-12-06 — commit `fbd7d21`)
- **Itens cobertos:** `OPT-01`, `OPT-02`, `OPT-03`, `OPT-04`, `PLAT-01`, `PLAT-02`.
- **Dependências:** Fase 3.
- **Módulos e arquivos afetados:**
  - `frontend/index.html`, `frontend/css/modules/shell-controls.css`, `frontend/js/app/SettingsTelemetryController.js`, `FullscreenAfkController.js` (remoção dos botões externos flutuantes e do overlay de pausa intrusivo; `F11` e aviso discreto de fullscreen).
  - `frontend/js/ui/dialogs/WorldSystemDialogs.js`, `frontend/js/config/GraphicsProfileManager.js`, `frontend/js/scene/AionScene.js` (`Options -> Graphics` nativo ligado a parâmetros reais WebGPU/WebGL2 + modo `Fullscreen / Windowed`).
  - `frontend/js/scene/subsystems/SceneInputController.js`, `InWorldHotkeyController.js` (isolamento total de `TAB`, `CTRL`, `ALT`, `SHIFT`, `F1..F12`, Pointer Lock, foco/multi-monitor).
  - Novos módulos: `frontend/js/app/BrowserCompatibilityGate.js`, `frontend/js/platform/PlatformRuntimeDetector.js`, `frontend/js/platform/DiscordActivityBridge.js`, `frontend/js/platform/AndroidWebViewBridge.js`.
- **Testes obrigatórios:** Testes unitários do gate (WebGL2 ausente -> bloqueio claro; WebGL2 presente -> boot liberado; Discord/Mobile/WebView detection), testes de foco/teclas/fullscreen e validação visual ao vivo em `Options -> Graphics` sem nenhum ícone flutuante externo.
- **Critério de conclusão:** Zero botões externos flutuantes; todas as opções gráficas funcionais dentro do diálogo nativo; gate pré-boot comprovado antes do carregamento pesado; isolamento de input validado.

---

## Fase 5 — `L10N/MOB` Dedicado, HUD Mobile Touch-First (Referência Asiática) e Container APK WebView (Prioridade 5)

- **Estado:** `APROVADO` (`MOB-01`/`MOB-02` `APROVADO`; `MOB-03` `IMPLEMENTADO` — 2026-12-06, commit `56e70c4`)
- **Itens cobertos:** `MOB-01`, `MOB-02`, `MOB-03`.
- **Dependências:** Fase 4.
- **Módulos e arquivos afetados:**
  - `Documentos-Ferramentas-Utilidades/ferramentas/mobile-l10n/build_l10n_mob.mjs` (copia `L10N/BRA` intacto para `L10N/MOB` sem nunca alterar `BRA` e empacota XMLs mobile).
  - `backend/ClientVfsService.js`, `backend/routes/VfsByocRoutes.js`, `frontend/js/wasm/WasmVfsBridge.js` (seleção automática `L10N/MOB` em mobile/APK, preservando `BRA`/`ENG` no desktop).
  - `frontend/js/ui/MobileControls.js`, novo `frontend/js/ui/mobile/MobileHudLayoutController.js`, `frontend/css/modules/mobile-controls.css` (HUD mobile inspirada no Aion Classic Mobile: arcos curvos de skills, ataque central direito, joystick dinâmico esquerdo, topo compacto de 6 ícones + minimapa circular, painéis fullscreen touch).
  - Novo `Código Fonte - Aion Web Port/android-webview/` (container Android WebView fullscreen/landscape/touch/ciclo de vida).
- **Testes obrigatórios:** Teste automatizado de geração `L10N/MOB` (comprovando hash inalterado de `L10N/BRA`), teste ao vivo no navegador em viewport mobile landscape (`844x390`) e tablet + verificação de zero regressão no Desktop (`1280x720`).
- **Critério de conclusão:** `L10N/MOB` operacional sem alterar `BRA`, HUD mobile verificada visualmente sem sobreposição e projeto APK WebView estruturado e documentado.

---

## Fase 6 — Consolidação, Build Final (`build and publish.bat`) e Sign-Off (v1.2.9 Baseline)

- **Estado:** `APROVADO` (2026-12-06)
- **Objetivo:** Executar suíte integral (`npm test`, `cargo test`, `build and publish.bat`, `ConfigManager.runAutomatedAudit('.')`), verificar todos os critérios de [06 — REGRAS_DE_ACEITACAO_E_TESTES.md](./06%20—%20REGRAS_DE_ACEITACAO_E_TESTES.md), atualizar `01`, `02`, `07` e `09`, realizar commit final e `git push origin main`.

---

## Fase 7 — Cliente `Aion Classic 5.0`, Gráficos Color/Bright/Filtros e Ícone de Voo Nativo (`QA-01`, `QA-02`, `QA-03`)

- **Estado:** `APROVADO` (2026-12-07)
- **Objetivo:** Consolidar suporte ao cliente **Aion Classic 5.0** via `AION_CLIENT_PATH` (atualizando `L10N/MOB` a partir de `L10N/BRA`), implementar controles reais de Cor/Brilho/Contraste/Saturação/Gamma/Filtros no shader WebGPU/WebGL2 sem perda de desempenho e restaurar o skin nativo do botão de voo em `radar_dialog.xml`.
- **Critério de conclusão:** Cliente `Aion Classic 5.0` carregado com `L10N/BRA` + `L10N/MOB`, sliders/filtros de cor e brilho visivelmente funcionais no shader sem queda de FPS, e ícone de voo 100% nativo (`v3_fly_btn`) sem SVG azul artificial.

---

## Fase 8 — Fluxo Instantâneo de Lobby, Nomes Reais de Servidores, Animações de Character Selection, `"Confirm Delete"` e Tela Fullscreen de Credits (`QA-04`, `QA-05`, `QA-06`, `QA-07`, `QA-08`)

- **Estado:** `APROVADO` (2026-12-07)
- **Objetivo:** Eliminar os atrasos de 3–30 s e sobreposição de telas no fluxo `Login → EULA → Server Select → Char Select → Race → Class`, ler nomes/descrições oficiais de `L10N/BRA`/`L10N/ENG`, cachear modelos da Character Selection com animação visual + sonora de apresentação, exigir frase `"Confirm Delete"` / `"Confirme excluir"` na exclusão, criar a tela fullscreen rolante de Credits encabeçada pelo **Lost Academy Group** e garantir retorno limpo `Sel. Personagem` (`CM_QUIT 0x00F1`) + reentrada em Sanctum.
- **Critério de conclusão:** Transições de lobby < 1 s sem widgets residuais (`EULA -> Server` `721 ms`, `Char -> Race` `528 ms`), nomes de servidor fiéis, troca de personagem em `471–992 ms` com apresentação visual+sonora, confirmação textual de delete ativa e tela fullscreen de Credits verificada ao vivo.

---

## Fase 9 — Paridade Completa da Tela de Seleção de Classe (`QA-09`)

- **Estado:** `APROVADO` (2026-12-07)
- **Objetivo:** Posicionar e selecionar **Soul Reaper** por padrão, carregar os presets oficiais de armadura/escudo/arma do cliente nativo, posicionar todas as classes e gêneros em pose fixa de combate com armas sacadas + parceiro de gênero oposto, exibir **Bard** no servidor GameForge (ocultando apenas no Battle Royale), eliminar completamente som/animação repetitiva de fundo nessa tela e exibir o modal `.bik` de Skill Preview (`Runeblade_01.bik`).
- **Critério de conclusão:** Capturas ao vivo comprovam Soul Reaper selecionado por padrão, Bard visível no GameForge, equipamentos oficiais, pose estática de combate com armas nas mãos, zero áudio em loop e vídeo `.bik` tocando ao vivo no modal de habilidade.

---

## Fase 10 — Fidelidade de Personagem, Cor RGB/BGR, Texturas Sem Piscar e Anexação de Armas/Escudos (`QA-10`, `QA-11`)

- **Estado:** `APROVADO` (2026-12-07)
- **Objetivo:** Corrigir troca de canais RGB/BGR (`COLORREF 0xAABBGGRR` vs tintura `0x00RRGGBB` — cabelo vermelho carmesim renderizado fielmente no Customizer e pós-DB), corrigir lookup exato de equipamentos equipados (`meshChange="1"`), eliminar piscadas/granulação via mipmaps + anisotropia + cache acelerado, e corrigir matrizes de osso (`Rhand_bone`, `Lhand_bone`, `Rback_bone`, `Lback_bone`, `Back_bone`) para armas e escudos não atravessarem o corpo.
- **Critério de conclusão:** Personagens renderizam rápido e estáveis, cores de cabelo/pele idênticas ao nativo, equipamentos fiéis e armas/escudos corretamente encaixados nas mãos/costas.

---

## Fase 11 — Movimentação Completa (WASD + LMB+RMB + Click-to-Move), NPCs Animados e Streaming 60+ FPS Sem Estruturas Cortadas (`QA-12`, `QA-13`, `QA-14`)

- **Estado:** `APROVADO` (2026-12-07 — build final v1.2.9 publicado via `build and publish.bat`, `269/269` `npm test`, `14/14` `cargo test`, `0` achados de auditoria)
- **Objetivo:** Corrigir o travamento de deslocamento no WASD, habilitar corrida com LMB+RMB simultâneos e Click-to-Move no chão; eliminar estruturas renderizadas pela metade via CryEngine `VisArea` + `Portal` + bounds dinâmicos por chunk e otimizar o pipeline WebGPU/WebGL2 para 60+ FPS sustentados (**65–189 FPS** em Sanctum / **134–257 FPS** em Poeta); interpolar suavemente NPCs com troca real de animação `WALK`/`RUN`/`IDLE` sem micro-teleportes congelados.
- **Critério de conclusão:** Testes unitários + validação ao vivo (Rodadas #1–#3) comprovando movimento WASD/LMB+RMB/Click-to-Move com mudança real de coordenadas, NPCs caminhando animados sem teleporte, cenário completo sem cortes e FPS estável, seguidos por `build and publish.bat` (100% PASS) e push final em `origin/main`.

---

## Fase 12 — Auditoria Profunda Pós-v1.2.9, Evolução Gráfica (Terreno/Água/Shaders), Correções Desktop, Preloading/Telemetria Real e Reconstrução Mobile `L10N/MOB` (`EVO-01`..`EVO-06`)

- **Estado:** `APROVADO E VALIDADO` (Desktop WebGPU/WebGL2 + Mobile `L10N/MOB` ao vivo, com limitações remanescentes documentadas com honestidade em `01` e `02` — 2026-12-08)
- **Objetivo:** Reauditar integralmente o projeto sem confiar em marcas anteriores do RoadMap, corrigir causas raiz em terreno (`H32`/`cover.ctc`), água de mundo, reflexos/mipmaps/deferred lights, câmera `system.cfg`, ícones full-bleed 64→40px, radar nativo por entidade, Quest Tracker sem sobreposição, Nameplates HiDPI PT-BR, loading único, preloading em 4 camadas, telemetria real GPU/CPU no F3 e reconstrução integral da UX Mobile touch-first consumindo XMLs reais de `L10N/MOB`.
- **Critério de conclusão:** `build and publish.bat` 100% PASS (`274/274` `npm test`, `14/14` `cargo test`, `139` arquivos JS checados, `0` achados de auditoria), validação ao vivo sem erros de console em Desktop WebGPU (`210 FPS / GPU 2.23 ms`), Desktop WebGL2 (`?renderer=webgl2`, `0` erros GLSL) e Mobile `844×390` (`185 FPS / GPU 1.97 ms`, `L10N/MOB` ativo), commits semânticos granulares e `git push origin main`.

---

## Fase 20 — Paridade de Animações, VFX, Combate Autoritativo, HUD Desktop (DISK/Quickbar/Opções/Mapa/Atalhos) e Reconstrução Visual/Editável da HUD Mobile (`R1`–`R13`, `C0`)

- **Estado:** `IMPLEMENTADO E VALIDADO` (Desktop + Mobile ao vivo em `http://localhost:3001`, com pendências/fronteiras externas documentadas sem estimativas percentuais — 2026-12-09)
- **Evidências de build (`v1.2.9`, `build and publish.bat` exit `0`):**
  - `aion_cryengine.wasm`: `4a260ec1148cc16e719a529eeaf40ff3f9aafe752437f0ada26b184fc467ae89`
  - `aion_cryengine.js`: `92e6a29806e58a75521b5fbbd9da0be67fb7c72883957b3a6b389750e86aeb47`
  - `Aion Web Engine.exe`: `d3202175e84f37939ed0d35eced14e24ed030193cd47329db502a84d6f5f1499`
  - ZIP: `b800c01abe1d42299566a8a4682e27ad4908d31fdc827e05ebcdb2f9d8905900`
  - Suítes: `336/336` Node.js (`7 suites`, `0` falhas), `14/14` Rust (`cargo test`), `ConfigManager.runAutomatedAudit`: `0` achados, `over1000=0` (maior arquivo alterado: `InWorldHudController.js` com `996` linhas; `WorldSystemDialogs.js` e `VfxParticleSystem.js` em `999` linhas).
- **Escopo entregue:**
  - **C++20 / WASM (`engine/src/`):** `stepHover = 0.52f` em `CryPhysicsSceneAion.cpp`; decodificação/propagação de `titleId` (com máscara `0xFFFFFFFFu` → `0u` em `SM_NPC_INFO`), `creatureType` e `entityState` em `AionNetInternal.h`, `AionNetGameAuthWorld.cpp`, `AionNetLogin.cpp` (incluindo o caminho zero-copy `WorldGetEntityMetaJson` e `snprintf`/`std::isfinite` em `buf[512]` de `WorldGetEntitiesJson`) e `WasmNetBridge.js`; evento `SM_ATTACK_RESPONSE` (`op == 114`) em `AionNetGameGameplay.cpp`; `fxName`/`bladeFx` e `npcFunctionType`/`rating`/`race`/`titleKey` em `AionXmlInternal.h` / `AionXmlCatalogStream.cpp`.
  - **Terreno, colisões e combate autoritativo (`R3`, `R12`):** exclusão de proxies não-sólidos em `StreamingResourcePool.js` e `WorldChunkRenderer.js`; wall-slide lateral, step-up `0.56m`, ground-sticking em degraus/valas rasas `<= 0.62m` e histerese aérea `220ms` em `ScenePhysicsMovement.js`; fila `_pendingCombatIntent` com leitura de alcance em metros/milímetros, mira em coordenadas vivas e envio de `CM_ATTACK` / `CM_CASTSPELL` sob autoridade do GameServer, mantendo `SM_ATTACK`, `SM_ATTACK_RESPONSE`, `SM_CASTSPELL` e `SM_CASTSPELL_RESULT` como gatilhos de animação/VFX/SFX; correção de métodos inexistentes em `InWorldHotkeyController.js` (`sendStartLoot`, `sendToggleFly`, `sendEmotion`).
  - **Animações e VFX (`R1`, `R2`, `R7`, `R10`):** resolução `.cal` sob `objects/` com montagem de PAKs em `NpcAnimationResolver.js` (ex.: `pr_l_postbox_01a.cal` → `objects/npc/level_object/postbox/pr_l_postbox_01a_loop.caf`, `griffonre2.cal` → `objects/monster/griffon/griffon_nidle_001_loop.caf`); seleção de combos e clipes por arma/gênero/`motionName` em `SkillActionResolver.js`; feixe vertical centrado nos Obeliscos (`sys_bindpoint.bindpoint.*`) em `VfxParticleSystem.js`; variante de combate `*c.cgf` (`rs_runeblade01ac.cgf`) e multi-submalha em `WasmCharacterEntityLoader.js` / `SceneWasmLoader.js`; filtro de máscaras `_illum.dds` em `objects/pc|npc|monster` preservando shaders flame e submalhas `OpacityShiftLayer` / `*_aura.dds` / `*_glow.dds` em `WasmAssetDecoders.js` e `WasmAnimationBridge.js`; partículas ancoradas em `attachBone` com filtro `_hiddenThisFrame` e limites de palavra em `EquipmentVfxHelper.js`.
  - **HUD Desktop (`R4`, `R6`, `R8`, `R9`, `R11`, `R13`):** subcamadas isoladas `container1..4` alinhadas em `y=0`, criação do `emblem` (`32,22,42,42`) omitido por `flag="not_visible"` com DISK metálico circular e sombra no nome em `InWorldHudController.js`, `InWorldCombatHud.js`, `InWorldHudClusterWiring.js` e `TargetInfoEnhancer.js`; decodificação de entidades HTML (`&lt;`/`&gt;`/`&quot;`/`&apos;`/`&#...;`) em `NameplateCanvasRenderer.js` (eliminando `<&lt;Teleportador&gt;>`); paginação das 3 fileiras padrão (`1..=`, `A+1..=`, `C+1..=`) across 4 páginas com dígito `11px` `#e8dcc0` ancorado entre `page_up` e `page_down`, barra inicial (`1` Ataque, `C+7`/`C+8` poções, `C+9` Saquear, `C+0` Descansar, `C+=` Retornar) e limpeza de `_serverUiOptionPrefs`/`_hasServerShortcuts` em `_resetInWorldHudState()`; 32 checkboxes reais de `ui/game/global_option_dialog.xml` em `DefaultOptionsHelper.js`; painel limpo do `Aion Look` em `VersionDllFeatureDialogs.js`; anotações de subzonas/serviços/windstreams no mapa `[M]`/`[N]` com filtro dos hotspots desalinhados em `lc1` (`MapAnnotationsHelper.js`); atalhos padrão expandidos (`33` entradas em `AION_KEYMAP_ENTRIES`, `Shift+R`, `Shift+P`, `Escape` com foco em `<select>` e filtro `sensoryarea` no `Tab`).
  - **HUD Mobile exclusiva (`R5`, `C0`):** remoção de todos os `<svg>` inline (substituídos por ícones `.dds` reais do cliente via `hydrateMobileGameIcon`), superfície translúcida clara (branco/bege/lilás) sem linhas sólidas de borda (`mobile-aion-hud.css` + `mobile-aion-hud-extras.css` + `mobile-aion-dialogs.css`), 5 slots principais do arco reservados a habilidades ativas de combate, `Retornar` fixado no slot vertical central (`data-mob-role="return"`), coluna vertical dedicada de 5 consumíveis incluindo pergaminhos (`MobileConsumableRail.js`), Modo Edição com arraste/escala e até 3 barras extras (`MobileHudEditController.js`), seletor `Modelo da HUD (Mobile)` (`HUD Mobile` padrão vs `HUD Desktop` em paisagem com pausa automática em retrato e retomada automática em paisagem em `MobileHudModeManager.js`, coordenado com `AionScene.js` e `FullscreenAfkController.js`) e localização PT-BR de splash e separador `.` (`1.435/1.435`).
- **Pendências residuais registradas:** vide relatório `egm_audit_phase20_report.md` (sobreposição inicial `22×27px` entre a barra extra arrastável recém-criada em `x=236..588, y=82..134` e `#aion-mob-target-box` em `x=566..790, y=58..109` no modo edição mobile; faixas verdes na calça inicial de `Sanctumb`; verificação `Domesticado Griffon` fora do FOV no frame Round-3; medição WebGL 2 dedicada pós-cap; SDK Android / iOS físico / pacotes `GSID 3` / textos crus do emulador e `L10N/BRA`).

---

## Fase 21 — Desempacotamento Nativo `sampleIRRAD` (CryCG), Cap WebGL 2, Projeção UV de Mapas Externos Recortados, Ajuste Mobile Landscape e Fechamento `egm-codebase-details`

- **Estado:** `IMPLEMENTADO E VALIDADO` (escopo exclusivo Web Desktop WebGPU/WebGL 2 e Web Mobile `?platform=mobile-web`; pendências residuais `MINOR`/`NIT` e escopo de auditoria documentados em `egm_audit_phase21_report.md`, sem estimativas percentuais — 2026-12-10)
- **Evidências de build final (`v1.2.9`, `build and publish.bat` exit `0`):**
  - `aion_cryengine.wasm`: `363e7bb830229e47c3e5587b51f7b2fe26305aa31e661b18d36014e78f3c8d3a`
  - `aion_cryengine.js`: `92e6a29806e58a75521b5fbbd9da0be67fb7c72883957b3a6b389750e86aeb47`
  - `Aion Web Engine.exe`: `d3202175e84f37939ed0d35eced14e24ed030193cd47329db502a84d6f5f1499`
  - ZIP (`Documentos-Ferramentas-Utilidades/pacotes/AION-WEB-ENGINE-v1.2.9-windows-x64.zip`): `ba6c8363b2a2d71f07a561b32c68a02b4f9a95d6c9f1f5efa125f62b4b720255`
  - Suítes: `339/339` Node.js (`7 suites`, `0` falhas), `14/14` Rust (`cargo test`), `ConfigManager.runAutomatedAudit`: `0` achados, `architecture_modularity`: `0` arquivos acima de `1.000` linhas (`WebGPUShaders.js` em `1.000`).
- **Escopo entregue:**
  - **Desempacotamento nativo `sampleIRRAD` (evidência CryCG `Shaders/shaders.pak`):** a leitura de `CGRCAion_CharFlameBestDir.crycg` e `CGRC_AIONFXCharLuxuryFaceMaskDir.crycg` confirmou que `*_illum.dds` empacota canais distintos (`AION_Char_Flame`: `R = FlameMask`, `G = fScattering`, `B = fIrradiance`; `Aion_Char_Lux`: `R = fVelvet`, `G = fScattering`, `B = fIrradiance`). `WasmAssetDecoders.js` passou a priorizar `_glow.dds` / `mtl.emissiveTex` antes de `_illum.dds`, encaminhar `path: cgfMesh.path || cgfMesh.name || ''` em `loadSubmeshMaterialsForMesh` e codificar sentinelas negativas (`-2.4` para `AION_Char_Flame`/`AION_Char_WeaponFlame`, `-10.65` para `Aion_Char_Lux`). `WebGPUShaders.js` e `WebGL2Shaders.js` desempacotam os canais sem injetar `G` (`fScattering`) como emissivo verde, com guarda NaN `pow(max(fFl, 1e-5), 1.25)`. `WebGPUResources.js`, `WebGL2Resources.js`, `SceneWasmLoader.js`, `SceneRemoteEntities.js` e `SceneLobbyFastSwap.js` preservam sentinelas negativas tanto em `matEmissive` quanto em `lightEmissive` e em recargas de equipamento/lobby fast-swap.
  - **WebGL 2 (`renderScale` e `dpr <= 1.0x`):** `GraphicsProfileManager.js` agora grava `renderScale` efetivo limitado a `1.0` em `scene.graphicsProfile`; `AionScene.js` adiciona `_isWebGl2Backend()` limitando `renderScale <= 1.0` e `dpr <= 1.0` em `setGraphicsQuality`, `setRenderScale`, `_syncCanvasResolution` e `switchBackend`.
  - **Projeção UV de mapas externos recortados e subzonas (`[M]`/`[N]`):** `computeZoneMapUv` em `MapRadarWidget.js` trata mapas externos recortados de `world/zonemap.xml` (`LF1` Poeta `1540m ox=697`, `DF1` Ishalgen `2300m ox=740`, `DF1A` Altgard `2790m ox=63 oy=541`) com `u = (cryY - ox) / mapW`, `v = (cryX - oy) / mapH` e `croppedCity: false, croppedZone: true`; `MapAnnotationsHelper.js` inclui subzonas `ui_map="fly_path"` (ex.: `Aldeia Akarios`).
  - **Diálogos PAK XML no Mobile landscape e modo edição:** `MobileDialogAdapter.js` extrai `fitMobilePakDialog(el)` (piso de escala `0.32`, centralização fixa, reajuste em `requestAnimationFrame` e listener compartilhado de `resize`/`orientationchange`/`visualViewport.resize`); `DialogWindowHost.js` omite `windowOpen` VFX em `.aion-mob-sheet`; `mobile-aion-dialogs.css` fixa `animation: none !important` para evitar sobrescrita de `transform` por `aionVfxWindowOpen` e exclui `.cry-pak-combobox`, `.cry-pak-editbox`, `.cry-pak-slider`, `.cry-ui-native-chat-input` e `[type="range"]` de `min-height: 36px`. `MobileHudEditController.js` deslocou a barra extra criada para `top: 128 + idx * 58` (eliminando sobreposição com `#aion-mob-target-box`), alinhou `scale` mínimo para `0.75`, envolveu troca de `_quickbarPage` em `try/finally` e reaproveitou `resolveEffectivePtLang` junto com `MobileHudModeManager.js` (que migrou `_isPortrait()` para `visualViewport`). `MobileSkillArcController.js` tornou simétrica a detecção de `return` e limpou referências em `destroy()`.
  - **Animações, VFX, rede, atalhos, opções, `Aion Look` e chat PT-BR:** `NpcAnimationResolver.js` preserva caminhos `.caf` entre aspas com espaços e retorna `''` sem correspondência confirmada; `EquipmentVfxHelper.js` respeita `prof.motion || 'ring'` com duração ajustada; `AionNetGameGameplay.cpp` aceita `SM_ATTACK_RESPONSE` de 1 byte (`>= 1`); `StageTransitionController.js` limpa `_pendingCombatIntent` também no código `1`; `InWorldHotkeyController.js` isola `Shift+Key/Digit` (incluindo `Shift+Digit5..0`/`Minus`/`Equal`, impedindo vazamento para a barra principal), adiciona `chat-typing` em `/` e `T` e alterna `_restingStanceActive` no slot `rest`; `DefaultOptionsHelper.js` e `WorldSystemDialogs.js` mantêm rascunho de checkboxes até `OK`/`Aplicar`, revertendo em `Cancelar`/fechamento; `InWorldHudController.js` reutiliza `setQuickbarPage`; `InWorldCombatHud.js` localiza em PT-BR apenas na apresentação as mensagens cruas de entrada em canal do emulador; `cry-pak-dialogs.css` ajusta `max-height: 24px; line-height: 22px;` em `.cry-pak-combobox`; `VersionDllFeatureDialogs.js` hidrata miniaturas `.dds` `28×28` nos cartões do `Aion Look`.
- **Pendências residuais registradas:** `0 BLOCKER` e `0 MAJOR` abertos pós-correção da auditoria `egm-codebase-details`; `10 MINOR` e `8 NIT` documentados em `egm_audit_phase21_report.md`, além de ajustes menores de UX mobile (fechar o menu lateral ao abrir `Opções` e evitar sobreposição da barra flutuante `#aion-opt-hud-mode-select` sobre a porção inferior da área rolável `Personagem`), calibração visual da orientação da seta do minimapa em projeção `croppedZone` e medição de FPS WebGL 2 em hardware com GPU dedicada.

---

## Fase 22 — Fechamento Integral dos Itens `MINOR`/`NIT`, Orientação do Cone do Minimapa (`computeRadarHeadingRad`), Layout Dinâmico de `Opções` no Mobile e Protocolo `CM_EMOTION`/`SM_EMOTION`

- **Estado:** `IMPLEMENTADO E VALIDADO` (escopo exclusivo Web Desktop WebGPU/WebGL 2 e Web Mobile `?platform=mobile-web`; pendências residuais objetivas da próxima rodada documentadas em `egm_audit_phase22_report.md`, sem estimativas percentuais — 2026-12-10)
- **Evidências de build final (`v1.2.9` / `p22b`, `build and publish.bat` exit `0`):**
  - `aion_cryengine.wasm`: `363e7bb830229e47c3e5587b51f7b2fe26305aa31e661b18d36014e78f3c8d3a`
  - `aion_cryengine.js`: `92e6a29806e58a75521b5fbbd9da0be67fb7c72883957b3a6b389750e86aeb47`
  - `Aion Web Engine.exe`: `d3202175e84f37939ed0d35eced14e24ed030193cd47329db502a84d6f5f1499`
  - ZIP (`Documentos-Ferramentas-Utilidades/pacotes/AION-WEB-ENGINE-v1.2.9-windows-x64.zip`): `0d360d726625ce4cebe62fa0973a1722786fbb1ca397c1882ec25d4317f9a6c5`
  - Suítes: `340/340` Node.js (`7 suites`, `0` falhas), `14/14` Rust (`cargo test`), `ConfigManager.runAutomatedAudit`: `0` achados, `architecture_modularity`: `0` arquivos acima de `1.000` linhas (`WebGPUShaders.js` reduzido de `1.000` para `983`; `VfxParticleSystem.js` em `1.000`).
- **Escopo entregue:**
  - **Auditoria `egm-codebase-details` da Fase 21 e Fase 22 (`10/10 MINOR` e `8/8 NIT` da Fase 21 + `1 BLOCKER`, `4 MAJOR` e `11 MINOR` da Fase 22):**
    - `WasmAssetDecoders.js`: `exactDirOnly` em `findMatch` para `_glow.dds` (bloqueando sequestro por basename idêntico de outra pasta), qualificação por `diffStemFull` para `_ddn`/`_sp`/`_illum`/`_mask`, remoção do dead code `glowFallback` e expansão de companheiros em `loadSubmeshMaterialsForMesh`.
    - `WasmCharacterEntityLoader.js`, `RemoteEntityModelQueue.js`, `SceneRemoteEntities.js`, `SceneLobbyFastSwap.js` e `SceneWasmRenderer.js`: busca de companheiros em armas de submalha única, propagação de `isTransparent` (incluindo opacidade não-aditiva `< 0.999` sem `alphaTest`), `additive`, `opacity`, `fxName`, `bladeFx`, `enchantLevel` normalizado (`Number(...) || 0`), `shaderName` no fast-swap e `weaponType` em `animationController.configure`; inclusão de `enchantLevel` no `equipSig` (corrigindo filtro `.filter((x) => (Number(x?.itemId) || 0) > 0)` para não descartar itens com `color = 0`); segunda chamada `emitEquippedItemVfxStep` dedicada para `wasmRemoteItems` com `_remoteEquipVfxState` isolado.
    - `NpcAnimationResolver.js`: regex com backreference e fronteira `(?:\s|$)` rejeitando aspas despareadas ou soltas, `dirPrefix` sem barra inicial, remoção de `/` inicial em `normCgf` e `cafEntries`, `calClips` criado com `Object.create(null)` e preenchimento `first-wins` confirmado.
    - `VfxParticleSystem.js`: ramo `'spiral'` rente à arma (semeado em `y = cy` e fator radial `0.55` para evitar salto vertical no primeiro frame) e pisos de `spawnBurst` ajustados (`count >= 1` arredondado, `ttl >= 0.15`, `radius >= 0.08`).
    - `AionScene.js` e `GraphicsProfileManager.js`: preservação de `_requestedRenderScale` no construtor, em `setGraphicsQuality` (preservando sob `'CUSTOM'`), em `applyToScene` e na transição `WebGPU → WebGL 2 → WebGPU`, com `_syncCanvasResolution(true)` incondicional em `switchBackend`.
    - `WebGPUShaders.js`: compactação de ramos `applyColorProfileLinear` liberando margem (`1.000 → 983` linhas).
    - `PakWidgetFactory.js`, `DefaultOptionsHelper.js`, `OptionsColorPanel.js`, `WorldSystemDialogs.js` e `cry-pak-dialogs.css`: exposição de `wrap._isChecked()`, estado `rec._nativeOptState` com fallback `dataset.checked`, limpeza visual de chaves extras removidas em `revert()`/`resetDefaults()`, `commitPreview()` em `OptionsColorPanel.js` cobrindo `colorTemp`/`sharpness` sem mascarar atualizações de `scene`, reset de `committedChanges = false` em `Aplicar` e `line-height: normal` em `.cry-pak-combobox`.
    - Idioma efetivo PT-BR: padronização de `resolveEffectivePtLang` em `StageTransitionController.js`, `InWorldHudController.js` (incluindo `ut <= dt ? uh : dh` em `syncPageLabel`), `InWorldHudClusterWiring.js`, `InWorldCombatHud.js`, `VersionDllFeatureDialogs.js` e `MapRadarWidget.js`.
    - `MapRadarWidget.js`: `computeRadarHeadingRad(playerYawDeg, uv)` validado matematicamente e ao vivo em Poeta (`croppedZone`: deslocamento `du=+7, dv=-4` coincidente com o cone/seta do minimapa).
    - `InWorldHotkeyController.js`, `StageTransitionController.js`, `AnimationController.js` e `ScenePhysicsMovement.js`: alinhamento aos IDs oficiais de `EmotionType.java` (`SIT = 2`, `STAND = 3`, `ATTACKMODE_IN_STANDING = 38`, `NEUTRALMODE_IN_STANDING = 39`), leitura de `ev.senderObjectId` no broadcast `SM_EMOTION`, definição de `AnimState.REST` (`${c}_rsit_001.caf`), guarda `!e.shiftKey` em `Comma`/`Period` e suporte a `IntlRo` / `e.key === '/'` + `evaluateChatInput` em `/` e `T`.
    - Mobile HUD e `Opções`: `mobIconPending` + backoff `5000ms` em `hydrateMobileGameIcon` e retry `3000ms` em `MobileSkillArcController.js`; guarda `Number.isFinite(cur.scale)` e `typeof document !== 'undefined'`; `WeakSet` (`_mobSheetBoundWins`) e fechamento automático de `.aion-mob-drawer-backdrop` em `MobileDialogAdapter.js`; posicionamento dinâmico de `.aion-mob-hudmode-opt-row` medindo a folga entre `Padrão` e `OK` (com fallback abaixo do diálogo quando `gap < 210` e ocultação de `Editar HUD` fora do mundo).
- **Pendências residuais registradas (Fase 23):**
  1. `AnimationController.js:407-408`: `setState()` (camada 0) ainda não chama `locateAndMountMissingPaks` antes de `switchAnimationClipAsync` (diferente da camada 1 na linha `451`); na inspeção visual das capturas `step_220_shot_1_p22b_sit.png` e `step_222_shot_1_p22b_stand.png`, `Sanctumb` permaneceu de pé (e nos frames `step_225_*` estava correndo por clique no chão), portanto o efeito visual de `,` (`lf_rsit_001.caf`) e `X` (postura de combate parado) segue em aberto para validação ao vivo após adicionar a montagem sob demanda na camada 0.
  2. Layout retrato estreito `390×844` em `final_step_238.png`: o agrupamento de ícones rápidos no topo direito desce sob o minimapa e a coluna vertical de 5 consumíveis sobrepõe parcialmente o joystick/mini-chat (em paisagem `844×390` não ocorre).
  3. Compactação/extração preventiva em `VfxParticleSystem.js` (atualmente em `1.000` linhas).
  4. Medição de FPS do backend WebGL 2 em `1.00x` fora do ambiente headless e verificação de calibração em mais mapas (`Ishalgen`/`DF1`, `Altgard`/`DF1A`, `Sanctum`/`LC1`).

---

## Fase 23 — Posturas Estacionárias (`lf_ridle_001_loop.caf` / `COMBAT_IDLE`), Eliminação de Loop de Microtasks no Mapa-Múndi `[M]` Multi-Zona e Layout Retrato Mobile `390×844` (`0 / 21` Sobreposições)

- **Estado:** `IMPLEMENTADO E VALIDADO` (escopo exclusivo Web Desktop WebGPU/WebGL 2 e Web Mobile `?platform=mobile-web`; pendências residuais objetivas da próxima rodada documentadas em `egm_audit_phase23_report.md`, sem estimativas percentuais — 2026-12-10)
- **Evidências de build final (`v1.2.9` / `p23c`, `build and publish.bat` exit `0`):**
  - `aion_cryengine.wasm`: `363e7bb830229e47c3e5587b51f7b2fe26305aa31e661b18d36014e78f3c8d3a`
  - `aion_cryengine.js`: `92e6a29806e58a75521b5fbbd9da0be67fb7c72883957b3a6b389750e86aeb47`
  - `Aion Web Engine.exe`: `d3202175e84f37939ed0d35eced14e24ed030193cd47329db502a84d6f5f1499`
  - ZIP (`Documentos-Ferramentas-Utilidades/pacotes/AION-WEB-ENGINE-v1.2.9-windows-x64.zip`): `364a61d43a0c00683b0bda0fe5564c312d48f30ac79f4da6833f1216a0bb73d8`
  - Suítes: `341/341` Node.js (`7 suites`, `0` falhas), `14/14` Rust (`cargo test`), `ConfigManager.runAutomatedAudit`: `0` achados, `architecture_modularity`: `0` arquivos acima de `1.000` linhas (`VfxParticleSystem.js` reduzido de `1.000` para `969`; `WorldSystemDialogs.js` em `988`).
- **Escopo entregue:**
  - **Posturas estacionárias `,` (`SIT`/`STAND`) e `X` (`COMBAT_IDLE`/`PEACE`) com prova empírica de `.caf` nativo:** a inspeção binária em `Animation_Animations_004.pak` confirmou que `lf_rsit_001.caf` (`1.33s`, `headY: 1.476m -> 0.641m`) é a transição de sentar (que retornava de pé ao fazer loop), enquanto `objects/pc/lf/animation/lf_ridle_001_loop.caf` (`1.667s`, `103` controladores, `headY: 0.644..0.646m` contínuo) é o loop sentado oficial (com fallback compartilhado `l${gCh}` para `df`/`dm` Asmodian). `AnimationController.js` (`554` linhas) passou a priorizar `${c}_ridle_001_loop.caf`, atualizar `baseLoopState` apenas para loops de postura (`IDLE`, `COMBAT_IDLE`, `REST`) e incluir `AnimState.REST` no `prewarm`. `WasmAnimationBridge.js` (`572` linhas) protegeu `locateAndMountMissingPaks` em `try/catch` e impediu o cache permanente de fallback `*_nidle_001_loop.caf` em `_cafResolveCache`. `StageTransitionController.js` (`869` linhas) passou a aceitar fallback `|| this.scene?.localPlayerObjectId` em `onEmotion` e disparar `setState(..., { force: true })` para `38/24`, `39/25`, `2/4` e `3/5`. Validado visualmente ao vivo em Poeta (sentar no chão com `,`, levantar com `,` e postura de combate parada com `X` sem anel verde de clique no chão).
  - **Mapa-Múndi `[M]` multi-zona (`Poeta → Sanctum`) sem travamento de microtasks:** identificada e corrigida a causa raiz do `OP_TIMEOUT` ao selecionar uma zona não cacheada (`Sanctum`/`lc1`): quando `ensureZoneMapLoadedAsync` retornava `null` durante carga em voo (`_loadingKeys.has(loadTag)`), o `.then(() => this.renderRadarFrame(this._lastRadarArgs))` em `MapRadarWidget.js` realimentava a fila de microtasks em loop infinito, bloqueando `fetch`, renderização e IPC. `MapRadarWidget.js` (`846` linhas) passou a checar `!this._loadingKeys.has(fullLoadTag)`, só agendar repintura quando `entry` é não-nulo via `_scheduleFullMapRepaint()` (`requestAnimationFrame`/`setTimeout`), separar `fullMapZoneName` de `currentZoneName` e propagar `targetLevelName` + callback `onReady` para `MapAnnotationsHelper.js` (`273` linhas, deduplicado via `_zoneAnnoCallbacks`). `WorldSystemDialogs.js` (`988` linhas) manteve o minimapa na zona real do jogador durante a troca do dropdown e no botão `btn_where` (`Onde estou`), além de remover o `revert()` redundante no botão `Cancelar` de `Opções`. `DialogWindowHost.js` (`217` linhas) omitiu `windowOpen` na re-hidratação assíncrona e `cry-xml-ui-parity.css` (`454` linhas) elevou o frame inicial de `aionVfxWindowOpen` para `opacity: 0.92`. Validado ao vivo em Poeta → Sanctum (`Mapa - Sanctum` com todas as 9 subzonas e marcadores de serviço pintados sem travamento).
  - **HUD Mobile retrato estreito `390×844` (`0 / 21` sobreposições):** `mobile-aion-hud-extras.css` (`234` linhas) estruturou `@media (max-width: 560px) and (orientation: portrait)` empilhando a barra de utilidades abaixo do minimapa e a coluna vertical de 5 consumíveis acima do joystick; `cry-xml-ui-parity.css` (`454` linhas, carregado por último na cascata) moveu `#aion-mobile-hud-root.is-portrait .aion-mob-bottom-center:not([data-mob-moved="1"])` para `bottom: calc(258px + var(--safe-area-bottom))`, `left: calc(64px + var(--safe-area-left))`, `right: calc(10px + var(--safe-area-right))`, `max-height: 54px`. Medição ao vivo das 7 caixas em `390×844` confirmou `0 / 21` pares sobrepostos (mini-chat com `+10px` à direita dos consumíveis e `+13.4px` acima do arco de habilidades) e `844×390` paisagem pós-loading preservado.
  - **Compactação e higiene técnica:** `VfxParticleSystem.js` reduzido de `1.000` para `969` linhas; comentário de contrato de `playerYawDeg` (`scene.azimuth`) adicionado em `MapRadarWidget.js`.
- **Pendências residuais registradas (Fase 24):**
  1. `Escape` enquanto `<select>` (`region_selection`/`continent_selection`) detém foco dentro do Mapa-Múndi `[M]`: atualmente o primeiro `Escape` só fecha o popup nativo do `<select>` (o diálogo só fecha ao mover o foco para fora ou desfocar o `<select>`).
  2. Auditoria independente `egm-codebase-details` pós-Fase 23 (subagente `1c16042b` retornou `HTTP 429 RESOURCE_EXHAUSTED` nesta sessão; revisão de diff executada manualmente até renovação da cota).
  3. Validação ao vivo dedicada em mapas adicionais (`Ishalgen`/`DF1`, `Altgard`/`DF1A` e navegação presencial em `Sanctum`/`LC1`) e medição de FPS do backend WebGL 2 em `1.00x` em GPU dedicada fora do ambiente headless.

---

## Fases 24–27 — Jogabilidade Nativa, Missões/Saque/Drag-Drop, Sombras/Animações/VFX/Obelisk/Vento e Paridade Final de Lobby/WebGL 2/Mobile

- **Estado:** `IMPLEMENTADO E VALIDADO` (Fases 24, 25, 26 e 27A validadas ao vivo no navegador publicado com `0` erros de console e `0` HTTP `>= 400`; build final v1.2.9 publicado com `354/354` testes Node.js, `14/14` Rust e `0` achados de auditoria; revalidação visual pós-`p27` de WebGL 2 e Web Mobile bloqueada exclusivamente por cota `429 RESOURCE_EXHAUSTED` do subagente de navegador `flash`, documentada em `egm_audit_phases24_27_report.md` — 2026-12-10)
- **Evidências de build final (`v1.2.9` / `p27`, `build and publish.bat` exit `0`):**
  - `aion_cryengine.wasm`: `363e7bb830229e47c3e5587b51f7b2fe26305aa31e661b18d36014e78f3c8d3a`
  - `aion_cryengine.js`: `92e6a29806e58a75521b5fbbd9da0be67fb7c72883957b3a6b389750e86aeb47`
  - `Aion Web Engine.exe`: `d3202175e84f37939ed0d35eced14e24ed030193cd47329db502a84d6f5f1499`
  - ZIP (`Documentos-Ferramentas-Utilidades/pacotes/AION-WEB-ENGINE-v1.2.9-windows-x64.zip`): `55b2161b3eec6f78688962092766e68847c21781e5e0f8cd66dddb11fb452eab`
  - Suítes: `354/354` Node.js (`7 suites`, `0` falhas — incluindo `phase24_gameplay_feel_and_combat.test.js`, `phase25_quests_loot_and_dragdrop.test.js`, `phase26_shadows_animations_and_vfx.test.js` `5/5` e `phase27_final_parity_and_mobile.test.js` `4/4`), `14/14` Rust (`cargo test`), `ConfigManager.runAutomatedAudit`: `0` achados, `architecture_modularity`: `0` arquivos acima de `1.000` linhas.
- **Escopo entregue:**
  - **Fase 24 (Controles, Câmera, Auto-Ataque e Passos PAK):** `SceneLocomotionFeel.js`, passos `.ogg` reais por superfície e hits/críticos por arma em `WebAudioSoundBridge.js`, remoção de órbita/picking duplicados e `PageUp`/`PageDown` duplicado em `SceneInputController.js`, yaw amortecido + `autoRun` (`NumLock`) + `Q/E` strafe + sincronização de velocidade do servidor em `ScenePhysicsMovement.js`, auto-ataque contínuo + `KeyF`/`1`/`C` inteligente + `Escape` em fase de captura fechando `[M]` mesmo com foco em `<select>` (`InWorldHotkeyController.js`, `CryUiRenderer.js`, `WorldSystemDialogs.js`). Validado ao vivo em `final_step_356.png`.
  - **Fase 25 (Missões `ScriptDLL64.dll`, Saque, Armazém, Drag-Drop & Proteção TX):** `QuestNpcIndexService.js` (`5.515` missões, `14.767` vínculos RTTI via `GET /api/vfs/quest-npc-index`), `QuestMarkerResolver.js`, `lootableCorpses` + faísca dourada em `SM_LOOT_STATUS(0)`, correção `CM_START_LOOT` `action=0` (abrir) / `action=1` (fechar), aba `Depositar` no Armazém (`NpcTradeDialogs.js`), drag-drop Skillbook `[K]` → Quickbar + reorganização/limpeza de slots com persistência `AWP1` (`InventoryInteractionController.js`, `InWorldCombatHud.js`), tooltips e cancelamento com botão direito nos buffs, e guarda de `550ms` em `CM_ATTACK` + backoff `750ms`/limite 4 tentativas em `SM_ATTACK_RESPONSE code=4` eliminando `Client TX packet rate limit exceeded`. Validado ao vivo em `final_step_415.png` (3 abates sem rate-limit, `Punhos de Urso I` arrastado para `C+1`).
  - **Fase 26 (Sombras com Skinning, Props Animados, VFX Obelisk/Armas, Vento `AION_Plants_Leaf` e Level-Up):** remoção do corte prematuro `rAnim.lod.lodTier > 0` e inclusão de anexos remotos no passe Cascade 0 (`SceneWasmRenderer.js`), preservação de `_shadowCascadeMat[1]` entre quadros (`WebGPUBackend.js`), bias ancorado aos pés (`depthBias 1/1.2` + `baseBias 0.022 / slopeBias 0.020` em WGSL/GLSL), fallback `${baseDir}/${leafDir}.cal` em `NpcAnimationResolver.js`, classificação exata de `sys_bindpoint.prt` em `VfxParticleSystem.js` (feixe transcendente alinhado ao pedestal em Poeta e Ishalgen sem blocos retangulares de 7 m), emissão ao longo do eixo da lâmina em `EquipmentVfxHelper.js`, detecção de `AION_Plants_Leaf`/`cloth`/`flag`/`banner` em `ShaderVariantManager.js` (mantendo `AION_Plants_Bark` rígido), e pilar dourado + fanfarra PAK (`sounds/effect/levelup.ogg`) no aumento de nível em `StageTransitionController.js`/`WebAudioSoundBridge.js`. Validado ao vivo em Poeta (`final_step_457.png`), Ishalgen (`df1`) e Sanctum (`final_step_495.png`), incluindo `.goto sanctum` intra-mapa com `loadingEverVisible: false`.
  - **Fase 27 (Paridade Lobby/Criação/Personalização, `<QuestArea>`, WebGL 2 & Mobile):** auditoria ao vivo de Loading único, Seleção de Servidores (`16px`/`15px` + ícones `21px`), Seleção de Personagens sem flash sobre fundo de Login, Seleção de Classes (`506–831ms`, armaduras/magma/Ceifador de Almas esmeralda + piso obsidiana espelhado) e Personalização (`300–826ms`, `final_step_548.png`); filtro de nameplates internos `<QuestArea>`/`NPC_*_<id>` (`SceneRemoteEntities.js`), redução da partícula de peito no zoom de Personalização (`EquipmentVfxHelper.js`) e `POLYGON_OFFSET_FILL` (`polygonOffset(1.2, 1.0)`) no passe de sombras do `WebGL2Backend.js`.

---

## Fases 28–31 — Mundo Vivo & Água, Loops de Jogabilidade/Sociais, Áudio PAK Completo & Batching WebGPU

- **Estado:** `IMPLEMENTADO E PUBLICADO` (build final v1.2.9 publicado via `build and publish.bat` exit `0` com `366/366` testes Node.js, `14/14` Rust, `0` achados de auditoria e `0` arquivos `> 1.000` linhas; servidor publicado ativo em `http://localhost:3001` pronto para playtest imediato; captura automatizada do subagente `browser` segue pausada devido à cota `429 RESOURCE_EXHAUSTED` do modelo `flash`, documentada em `egm_audit_phases28_31_report.md` — 2026-12-10)
- **Evidências de build final (`v1.2.9` / `p31`, `build and publish.bat` exit `0`):**
  - `aion_cryengine.wasm`: `363e7bb830229e47c3e5587b51f7b2fe26305aa31e661b18d36014e78f3c8d3a`
  - `aion_cryengine.js`: `92e6a29806e58a75521b5fbbd9da0be67fb7c72883957b3a6b389750e86aeb47`
  - `Aion Web Engine.exe`: `d3202175e84f37939ed0d35eced14e24ed030193cd47329db502a84d6f5f1499`
  - ZIP (`Documentos-Ferramentas-Utilidades/pacotes/AION-WEB-ENGINE-v1.2.9-windows-x64.zip`): `cb6b752b02f007e9f1301d9c873a5987700cec0b79cfe9bec5f66a415b1b2b91`
  - Suítes: `366/366` Node.js (`7 suites`, `0` falhas — incluindo `phase28_living_world_and_water.test.js` `4/4`, `phase29_gameplay_loops_and_social.test.js` `4/4` e `phase30_pak_audio_and_gpu_batching.test.js` `4/4`), `14/14` Rust (`cargo test`), `ConfigManager.runAutomatedAudit`: `0` achados, `174` arquivos JS validados sintaticamente, `architecture_modularity`: `0` arquivos `> 1.000` linhas e `0` emojis.
- **Escopo entregue:**
  - **Fase 28 (Mundo Vivo, Variedade de Idle/Combate em NPCs & Sensação na Água):** `RemoteCombatAnimHelper.js` e `SceneRemoteEntities.js` passaram a priorizar `spec.calClips` + sufixos `*_noweapon_001` + `${leafDir}` em combate/locomoção e alternar `nidle_001`↔`nidle_002` com `blendSec: 0.35` escalonado por `objectId`; `LevelEnvironmentHelpers.js` e `WasmLevelSceneLoader.js` hidratam props animados permanentes `.cga` do `mission_mission0.xml` em mapas de mundo (`lf1`: 7, `lc1`: 8, `df1`: 12, `dc1`: 5, descartando `EventType`) com deduplicação de `animHandle` em `SceneWasmRenderer.js`; `SceneLocomotionFeel.js`, `ScenePhysicsMovement.js`, `SceneWasmRenderer.js` e `WebAudioSoundBridge.js` adicionaram respingos de entrada/saída, ondulações de nado, áudio PAK de água e neblina/tinta subaquática quando a câmera mergulha abaixo de `activeWaterSurfaceY`.
  - **Fase 29 (Chain Skill HUD, Coleta, Planagem, Macros `[U]`, Correio e Leilão Global):** `ExtendedPacketCodecs.js`, `GameCommandBuilders.js`, `GamePacketHandlers.js` e `AionProtocolClient.js` implementaram `CM_GATHER` (`19`), `CM_MACRO_CREATE` (`175`), `CM_MACRO_DELETE` (`176`) e `SM_MACRO_LIST` (`231`) verificados contra `game-server-gameforge`; `GatherAndChainHudHelper.js` e `InWorldCombatHud.js` entregaram barra dupla de coleta (azul/vermelha + `AnimState.INTERACT` + SFX/VFX PAK) e popup rico de Chain Skills com ícones DDS e cronômetro vivo; `MacroEngineHelper.js`, `SocialEndgameDialogs.js`, `InWorldHotkeyController.js` e `DialogWindowHost.js` habilitaram criação/edição/execução/cancelamento de Macros (`/select`, `/skill`, `/delay`, `/attack`, `/use`, `/loot`, `/sit`, chat) atribuíveis à Quickbar (`AWP1`), aba `Escrever` + `Excluir` no Correio e filtro + `Registrar` + `Vendas` no Leilão Global; `ScenePhysicsMovement.js` e `WebAudioSoundBridge.js` adicionaram áudio PAK (`item_acc_wing.ogg`) e rastro aéreo ao planar/voar.
  - **Fase 30 (Catálogo PAK Real de SFX & Batching WebGPU de Buffer Único):** `PakSfxCatalog.js` (`51/51` `.ogg` verificados diretamente em `Sounds/UI`, `Sounds/effect`, `Sounds/motion`, `Sounds/voice`, `Sounds/item`, `Sounds/ambient`, `Sounds/step`) substituiu beeps sintéticos de `magic`/`heal`/`teleport`/`skill`/`cast`/`buff` por efeitos PAK reais e conectou `playUiSfx` à abertura/fechamento de janelas, equipar, usar item, saque, correio e missões; `WebGPUResources.js` e `WebGPUBackend.js` consolidaram uniformes, instâncias, paletas de ossos e pós-processo em buffers CPU contíguos (`uniformFrameStaging`, `instanceFrameStaging`, `bonePaletteStaging`, `_postAllStaging`) descarregados em um único lote (`_flushFrameStagingBuffers`) antes de `queue.submit`, reduzindo centenas/milhares de chamadas IPC `queue.writeBuffer` por quadro para `3–4`; `WorldChunkRenderer.js` eliminou alocações `{ ...lighting }` por lote via `_batchLightingScratch` e filtrou micro-props distantes nas sombras.
  - **Fase 31 (Publicação & Servidor Pronto para Jogar):** `build and publish.bat` executado com `EXIT=0`, RoadMap (`01`, `02`, `03`, `07`) e relatório `egm_audit_phases28_31_report.md` atualizados, e servidor publicado reiniciado em `http://localhost:3001`.


---

## 12. O Que Falta Fazer — Backlog para a Próxima Sessão (2026-12-10, pós-Fase 31)

> Nenhuma porcentagem estimada. Itens abaixo estão IMPLEMENTADO, MAS NÃO VALIDADO ou ainda não iniciados.

| ID | Pendência | Prioridade | Observação |
|---|---|---|---|
| NEXT-01 | **Playtest visual ao vivo das Fases 28–30** em `http://localhost:3001` (Desktop WebGPU, `?renderer=webgl2`, `?platform=mobile-web` em 844×390 e 390×844): props .cga animados (moinho, churrasqueira, aceleradores, gourdlotus), idle 
idle_001↔
idle_002 em Griffons/NPCs, respingos/ondulações/neblina subaquática, barra de coleta, popup de Chain Skills, Macros [U] + Quickbar, Correio (Escrever/Excluir), Leilão (Registrar/Vendas), SFX PAK de UI/skills | P0 | Subagente rowser bloqueado por cota 429 (reset ~143 h). Testar manualmente ou com outro modelo autorizado. |
| NEXT-02 | Medir FPS/GPU real em Sanctum após o batching WebGPU (_flushFrameStagingBuffers) e confirmar zero erros de validação WebGPU | P0 | Só há teste unitário com device simulado. |
| NEXT-03 | Confirmar em jogo a posição/orientação dos props .cga (matriz uildCryEntityWorldMatrix, Z-up→Y-up) e o limite 24 props / raio 450 m | P1 | Verificado só contra XML real, não visualmente. |
| NEXT-04 | Validar CM_GATHER, CM_MACRO_CREATE/DELETE e SM_MACRO_LIST contra o GameServer ao vivo (códigos conferidos no código-fonte Java, não em sessão real); validar que creatureType === 3 / isGatherable identifica nós coletáveis | P0 | Ajustar heurística se o servidor usar outro campo. |
| NEXT-05 | Efeitos visuais de armas elementais/godstones (fogo, veneno, raio) ainda parciais; Magma/Soul Reaper só aproximados | P1 | Pendência do pedido original. |
| NEXT-06 | Animações/VFX/SFX por skill (tabela completa de skills x clipes x partículas x sons) — hoje só categorias (heal, ire, ice, 	hunder, uff, 	eleport) | P1 | Mapear skill_*.xml/.prt real. |
| NEXT-07 | Rótulos de NPC (cor/ícone/título por rank, categoria, raça), ícones de missão/serviço no mapa [M] e Aion Look/Siel's Anvil/Auction House abrindo menus errados | P1 | Pedido original ainda aberto. |
| NEXT-08 | Quickbar/opções iniciais por classe (definidas pelo servidor), alternador de quickbar e checkboxes padrão de novos personagens | P1 | — |
| NEXT-09 | Física: paredes invisíveis, queda falsa em valas rasas, escadas | P1 | Revalidar ao vivo. |
| NEXT-10 | Teclas padrão ainda não mapeadas; opção Desktop/Mobile de HUD revalidada em retrato/paisagem reais | P2 | — |
| NEXT-11 | FSB5_VORBIS, ragdoll, física de mola de cabelo/capa, .apk (fora de escopo agora), iOS Safari físico | P3 | .apk/Android SDK **não** deve ser tratado sem orientação. |
