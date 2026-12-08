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
