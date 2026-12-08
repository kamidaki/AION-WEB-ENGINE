# 09 — Histórico de Evolução Técnica

> **Registro Cronológico de Implementações, Auditorias, Decisões Arquiteturais, Testes e Resultados**
>
> **Referências cruzadas:** [01 — Estado Atual](./01%20—%20ESTADO_ATUAL_DO_PROJETO.md) · [02 — Funcionalidades Pendentes](./02%20—%20FUNCIONALIDADES_PENDENTES.md) · [03 — Roadmap](./03%20—%20ROADMAP_DE_DESENVOLVIMENTO.md) · [06 — Regras de Aceitação](./06%20—%20REGRAS_DE_ACEITACAO_E_TESTES.md).

---

## Marco 0 — Baseline v1.2.9 (Paridade Inicial Telas 1–6)

- **Escopo concluído na base de código:**
  - Fluxo pré-mundo real conectado ao emulador (Splash, Login 119 FPS, EULA, Seleção de Servidores, Seleção/Deleção 3D de Personagem, Criador 3 etapas).
  - Entrada em Sanctum Gate (`lc1a`) a 39–49 FPS em WebGPU com índice VFS O(1), SkyDome multi-camada, Studio Portrait 3D, ícones `.dds` O(1), Inventário `[I]` 9×3 + barras cadeado `Cube 1`, Profile `[P]` aba `Info` inicial, Radar circular `NewMap` 639m e chat transparente em repouso.
  - Validação automatizada: `120` arquivos JS checados, `247/247` `npm test`, `14/14` `cargo test`, `0` achados em `ConfigManager.runAutomatedAudit('.')`, `Compilação Final/` reconstruída com sucesso via `build and publish.bat`.
- **Pendências identificadas após revisão rigorosa:** todas registradas em [02 — FUNCIONALIDADES_PENDENTES.md](./02%20—%20FUNCIONALIDADES_PENDENTES.md).

---

## Etapa 1 — Atualização Documental Integral & Versionamento (Concluída)

- **Data:** 2026-12-06
- **Decisões & ações:**
  - Sincronizado `main` com `origin/main` (`5b536b4`, preservando integralmente as capturas oficiais adicionadas pelo usuário no `README.md`).
  - Auditados e atualizados 16 documentos técnicos (`README.md`, `en/README.en.md`, `indice.md`, `indice.en.md`, `arquitetura.md`, `arquitetura.en.md`, `matriz-validacao.md`, `matriz-validacao.en.md`, `backends-renderizacao.md`, `plataforma-navegador.md`, `plataforma-navegador.en.md`, `sistema-build.md`, `auditoria-cryengine-rea.md`, `compatibilidade-emulador.md`, `VERSION_DLL.md`, `VERSION_DLL.en.md`).
  - Corrigidos caminhos C++ desatualizados, contagens exatas de módulos (`135`: `120` JS + `15` CSS; `56` C/C++; `374` exports WASM), ordem de rollback em `sistema-build.md` e registro honesto de todas as pendências.
- **Resultado:** Commit `77cba4a` (`docs(audit): atualizar documentacao tecnica com estado real, limites e lacunas de paridade`) enviado e verificado em `origin/main`, preservando intactas todas as alterações preexistentes do working tree.
- **Estado:** `APROVADO`.

---

## Etapas 2, 3, 4 (Auditoria) e 11 (Pesquisa) — Auditoria Visual das 74 Capturas, Auditoria Completa dos 27 Arquivos da `Version.dll`, Pesquisa Visual Aion Mobile Asiático e RoadMap Central

- **Data:** 2026-12-06
- **Decisões & ações:**
  - **Etapa 2:** Listados, classificados por SHA-256 e abertos visualmente **74 / 74** arquivos PNG de testes anteriores, comparados pixel a pixel contra `Aion0000.jpg` e `Aion0006.jpg`, correlacionando cada defeito ao módulo exato em [10 — AUDITORIA_VISUAL_TESTES_ANTERIORES.md](./10%20—%20AUDITORIA_VISUAL_TESTES_ANTERIORES.md).
  - **Etapa 4 (Auditoria):** Lidos e auditados todos os **27 arquivos-fonte C++/ASM** da `Version.dll` (25 exports, hooks WinSock/Win32/D3D9/Game.dll, opcodes `0x11B`, `0x1E2`–`0x1E5`, `0x3E0`–`0x3E4`, `0x116`, `0x1A2`, 54 opcodes suprimidos global/BR e limpeza de UI), classificados nas 4 categorias obrigatórias em [11 — AUDITORIA_VERSION_DLL.md](./11%20—%20AUDITORIA_VERSION_DLL.md).
  - **Etapa 11 (Pesquisa):** Navegação verificada em `https://aionm.web.sdo.com/Web/web1/#/pc` e no guia oficial de interface do Aion Classic Mobile (`mp.weixin.qq.com`), capturando e analisando HUD de exploração/combate, personalização de botões em 2 arcos curvos, tela de gráficos/estilo de HP bar, seleção de classe, trading post, stigma e perfil em [12 — PESQUISA_VISUAL_AION_MOBILE_ASIATICO.md](./12%20—%20PESQUISA_VISUAL_AION_MOBILE_ASIATICO.md).
  - **Etapa 3:** Criada a pasta central `Documentos-Ferramentas-Utilidades/RoadMap/` com todos os 9 documentos obrigatórios + 3 relatórios completos de auditoria, referenciados cruzadamente.
- **Próxima fase:** Execução imediata da **Fase 1** (`Version.dll` Clean-Room Web + base XML/`font/` do `Data.pak`), seguida das Fases 2, 3, 4, 5 e 6 conforme [03 — ROADMAP_DE_DESENVOLVIMENTO.md](./03%20—%20ROADMAP_DE_DESENVOLVIMENTO.md).

---

## Fase 1 — Paridade Clean-Room `Version.dll`, WASM `SM_STATS_INFO` 412B e Fontes `Data.pak` (`IMPLEMENTADO`)

- **Data:** 2026-12-06
- **Decisões & ações:**
  - **Engine WASM (`aion_cryengine.wasm`, 2.440.065 bytes, 377 exports):** expandido parser `SM_STATS_INFO` em `AionNetGameAuthWorld.cpp` de 104B para os **412 bytes completos** do Classic 5.0 (emitindo `combatTalent` no offset 212 e todos os 28 atributos reais de ataque, defesa, críticos, precisão, velocidade, resistências elementais e limites de inventário) e adicionados os 3 exports genéricos `_aion_net_get_last_rx_plain_ptr`, `_aion_net_get_last_rx_plain_size` e `_aion_net_game_build_raw_wire` para frames customizados encriptados com a cifra rolante real.
  - **Camada Clean-Room `Version.dll` (`VersionDllProtocolBridge.js` + `WebCompatibilityAdapter.js` + `GamePacketHandlers.js` + `GameCommandBuilders.js` + `WasmNetBridge.js`):** implementados `GSID` antecipado em `SM_VERSION_CHECK`, ocultação da classe Bard (`class_14`) no `GSID === 3` (`CharCreateWizardController.js`), codecs `0x1E2` (Aion Look + dedup 300 ms + countdown 12h), `0x1E3` (Template/L10N Sync + rollback ao trocar de servidor), `0x1E4` (BR Lobby HUD), `0x1E5` (Daeva Pass Standard-Only), `0x1A2` (Siel Hammer scope), `0x48` (Charge CD), supressão de 6 opcodes globais + 48 opcodes BR (preservando `0x018F`), `CM_USE_CHARGE_SKILL` (`0x492`), cálculo unitário de Global Trade (`ceil(min/count)`, `unitPrice * count`), `-probability2` / `-lang:BRA -> -cc:2`.
  - **Backend & Fontes (`AionWsTcpProxy.js` + `CryUiAssetCatalog.js`):** adicionado proxy WS `target=br` (`2132`), ponte opcional `POST /hwid/report` (`2107`, opt-in via `AION_ENABLE_HWID_TELEMETRY=1`) e carregamento de pesos regular/bold da fonte nativa do `Data.pak` (`font/*.ttf|otf`).
- **Validação:** `web_compatibility_adapter.test.js` + `architecture_modularity.test.js` + `corrective_audit_suite.test.js` + `npm test` (`248/248` PASS) e `ConfigManager.runAutomatedAudit('.')` (`0` achados).
- **Estado:** `IMPLEMENTADO` (aguardando validação visual integrada ao vivo junto à Fase 2).

---

## Fase 2 — Paridade UI/HUD, Fly Gauge Real, `HudConditionManager.js` e Diálogos Nativos (`APROVADO`)

- **Data:** 2026-12-06
- **Decisões & ações:**
  - Criado **`HudConditionManager.js`** (5 estados: `VISIBLE_ENABLED`, `VISIBLE_DISABLED`, `HIDDEN`, `CONDITIONALLY_AVAILABLE`, `TEMPORARILY_UNAVAILABLE`) e **`ProfileTabsRenderer.js`** (28 atributos reais do `SM_STATS_INFO` 412B, `Combat Talent`, abas `Stigma`/`Rank / Competition`/`Title`/`Motion`, modal `Detailed Attributes` e popover `Equipment Sets`).
  - Substituído o anel verde estático no radar (`MapRadarWidget.js`) pelo **Fly Gauge real** em arco radial + botão interativo `fly_btn` + badge `MM:SS`; Start Bar filtrada para **5 ícones** (`GameForge`) / 3 (`BR`) sem `default_quna`; EXP Bar fina no rodapé; chat `<Enter>` com foco/blur limpo acima do retrato; HP/MP/DP compacto (`1,625/1,625`, `0/4,000`).
  - `Inventory [ I ]` com `10,000,000` Kinah, `1,000` Quna, `charge_btn` removido e chevron `»/«` acoplando `Daeva Pass: Premium Cube` (24 slots); `Quests [ J ]` sem `ID 10153 | Step 0` nem botão duplicado; `Skills [ K ]` sem recorte inferior; `World Map [ M ]` com `Bind Points` (`return_world_grid`), 4 categorias `Show on Map` e `Nearby` real; `Game Menu [ O ]` filtrando o container `service` com reflow sem buracos; clique/duplo-clique de NPC reforçado via `_remoteSnapshotState`.
- **Validação ao vivo & correções imediatas:** capturas `step_313`, `step_315`, `step_341_shot_1..3` e `step_347_shot_1` confirmaram HUD, Fly Gauge, 5 ícones, Chat `<Enter>`, `Combat Talent: 4,143`, 28 atributos reais, Inventory + Premium Cube, Game Menu filtrado, World Map com Bind Points e diálogo NPC HTML `0x81`; `hud_condition_and_ui_parity.test.js` + `architecture_modularity.test.js` (`26/26` PASS, 0 achados de auditoria).
- **Estado:** `APROVADO` (commit `ca54465`).

---

## Fase 3 — Protocolo Real (`0x0099`/`0x00FE`), Colisão de Câmera, 15 Animações, Liberação de VRAM e Combate Real em Poeta + Inggison (`APROVADO`)

- **Data:** 2026-12-06
- **Decisões & ações:**
  - **Protocolo WASM Real (`AionNetGameBuilders.cpp` relinkado em `aion_cryengine.wasm`):** corrigido `NetGameBuildChat` de `0x00E9` (`CM_FIND_NPC_POS`) para **`0x0099` (`CM_CHAT_MESSAGE_PUBLIC`)** e `NetGameBuildPing` de `0x00C6` para **`0x00FE` (`CM_PING`)**, eliminando completamente o spam `"A short check is performed before teleporting."` e habilitando chat/comandos reais (`.invul`, `.goto poeta`, `.goto inggison`, `.moveto`, `.goto sanctum`).
  - **Câmera, Culling, SkyDome e 15 Estados de Animação (`SceneCameraController.js`, `SettingsTelemetryController.js`, `SceneWasmRenderer.js`, `AnimationController.js`, `ScenePhysicsMovement.js`):** raycast multi-whisker ignorando cápsula local (`id=100`) e NPCs (`id>=2000`) com clamp acima do piso; corrigido `Frust:-2429` para `Vis:... | Culled Frust:...`; ajustada costura do SkyDome (`eyeCam[1] - 10.0` + blend de neblina); completados os **15 estados** (`IDLE`, `WALK`, `RUN`, `JUMP`, `FALL`, `LAND`, `FLY_IDLE`/`FLY_RUN`, `GLIDE`, `ATTACK`, `CAST`, `SKILL_IMPACT`, `HIT_REACTION`, `DIE` com lock de prioridade, `TELEPORT`, `INTERACT`).
  - **Estabilidade de Memória/VRAM, Fila Limitada de NPCs e Teleporte Mesmo Mapa (`RemoteEntityModelQueue.js`, `SceneWasmLoader.js`, `SceneRemoteEntities.js`, `StreamingResourcePool.js`, `WorldStreamingManager.js`, `StageTransitionController.js`):** fila de modelos remotos limitada a 2 concorrentes priorizados por distância e pausada durante loading de mapa; deduplicação de texturas por `desc.name` e liberação imediata de cópias de CPU após upload GPU; limpeza completa de VRAM/buffers/texturas/instâncias WASM ao trocar de mapa; `relocateWithinCurrentWorld()` instantâneo para `.moveto` no mesmo mapa; frustum culling de NPCs/nameplates + sombras CSM somente em Cascade 0 (`lodTier === 0`); filtro de nameplates internos (`Ab1_1011_Mistoff_Set_Li`), resolução de `[%userclass]` e trava `bottom: 0` em `#cry-ui-exp_bar_dialog`.
- **Validação ao vivo & automatizada:**
  - `253/253` testes passando em `npm test` (incluindo `gameplay_camera_anim_combat.test.js` com cobertura dos 15 estados, colisão de câmera, fila max-2, deduplicação e `disposeRemoteEntityCaches`).
  - Evidências visuais reais: Sanctum (`step_390_shot_1`, `42 FPS`, zero spam), Poeta combate real (`step_400_shot_1`, `34 FPS`, danos e críticos reais via `SM_ATTACK`), Inggison otimizado (`step_26_shot_1`, VRAM caiu de `943.6 MB / 6279T` para `125.3 MB / 471T` e draw calls de `1564` para `226`), Inggison Training Dummy combate real (`step_18_shot_1`, `.moveto 1310 403 549` instantâneo, `Training Dummy` em `12.3m`, `Doom Lure I` consumindo MP `230->163`, crítico `2917`, EXP bar em `y=795..801` / `1280x800`, zero `Ab1_1011_Mistoff_Set_Li`), retorno `Inggison -> Sanctum` (`step_24_shot_1`, VRAM limpa de `234.0 MB` para `105.6 MB`, `0` erros de console).
- **Estado:** `APROVADO` (commit `7bd7c1a`).

---

## Fase 4 — `Options -> Graphics` Nativo Real, Remoção de `shell-controls`/AFK, `F11`, Isolamento de Input, Gate Pré-Boot e Adaptadores Multiplataforma (`APROVADO`)

- **Data:** 2026-12-06
- **Decisões & ações:**
  - **Remoção de Ícones Flutuantes & Overlay AFK (`OPT-01`):** `#corner-controls-bar` ocultado em todas as telas e modos (`shell-controls.css`), mantendo compatibilidade estrutural dos testes; overlay intrusivo `"CLIQUE NA TELA PARA RETOMAR"` desativado durante gameplay ativo (`FullscreenAfkController.js`) + toast discreto `.aion-fs-toast` quando o navegador bloqueia auto-fullscreen por política de gesto.
  - **`Options -> Graphics` Nativo Real & `F11` (`OPT-02`, `OPT-03`, `OPT-04`):** `cb_window_mode` restrito a `Windowed / Fullscreen` (`Janela / Tela Cheia`) sincronizado em tempo real com `fullscreenchange` e `F11` (corrigido `window.aionApp || window.app`); controles reais ligados ao motor WebGPU/WebGL2 (`shadows`, `postProcess`, `particleDensity`, `viewDistance`, `anisotropy`, `renderScale`, `fogEnabled`, `show_fps`, `cb_engine_select`) sem controles falsos (`WorldSystemDialogs.js`, `SettingsTelemetryController.js`, `GraphicsProfileManager.js`); isolamento de teclas `F1`–`F10`/`Tab`/`Space`/`Backspace` e limpeza de teclas presas na saída de tela cheia (`SceneInputController.js`).
  - **Gate Pré-Boot & Adaptadores Multiplataforma (`PLAT-01`, `PLAT-02`):** criados `BrowserCompatibilityGate.js` (executado em `app.js` antes de WASM/PAKs, rejeitando WebGL 1 e falta de WASM/BigInt64/WebSocket com tela clara `#aion-compat-gate-screen`), `PlatformRuntimeDetector.js` (Desktop, Discord Activity, Mobile Browser, APK Android WebView), `DiscordActivityBridge.js` (`/.proxy`), `AndroidWebViewBridge.js` (imersivo/landscape/lifecycle/back) e header `Content-Security-Policy: frame-ancestors 'self' https://discord.com https://*.discord.com https://*.discordsays.com` em `StaticFileServer.js`.
- **Validação ao vivo & automatizada:**
  - `44/44` testes passando em `options_gate_platform.test.js`, `botw_interaction_audit_suite.test.js`, `fullscreen_audio_mobile_viewport_audit.test.js`, `webport_requirements.test.js` e `architecture_modularity.test.js`.
  - Captura ao vivo `step_43_shot_1_fase4_options_graphics_clean.png`: canto superior esquerdo 100% limpo (`#corner-controls-bar` e `#afk-idle-overlay` invisíveis), `html[data-platform-runtime="desktop-web"]`, `Options -> Graphics` nativo com `Windowed / Fullscreen`, `cb_charhide=460` + `cb_fxlevel=0.65` aplicados ao vivo alterando `Perfil: HIGH -> CUSTOM (1.00x)` rodando a **`126–135 FPS`** em WebGPU com `0` erros de console.
- **Estado:** `APROVADO` (commit `fbd7d21`).

---

## Fase 5 — Pipeline `L10N/MOB` Dedicado, HUD Mobile Asiática Touch-First e Container APK Android WebView (`APROVADO` / `MOB-03` `IMPLEMENTADO`)

- **Data:** 2026-12-06
- **Decisões & ações:**
  - **Pipeline Reproduzível `L10N/MOB` (`MOB-01`):** criado `Documentos-Ferramentas-Utilidades/ferramentas/mobile-l10n/build_l10n_mob.mjs` gerando `L10N/MOB/Data/Data.pak`, `L10N/MOB/Data/ui_mobile.pak` (`priority = 70`), `L10N/MOB/Textures/Textures.pak` e `mob_manifest.json` a partir do L10N base sem jamais alterar `L10N/BRA` ou `L10N/ENG` (comprovação SHA-256 antes e depois); wired seleção automática em `ClientVfsService.js`, `VfsByocRoutes.js` (`/api/vfs/config?platform=mobile-web&lang=MOB` → `activeLanguage: "MOB"`) e `WasmVfsBridge.js`.
  - **HUD Mobile Touch-First Asiática (`MOB-02`):** criado `frontend/js/ui/mobile/MobileHudLayoutController.js` + estilos estritamente escopados sob `body.aion-mobile-hud-active` em `mobile-controls.css` (retrato circular + nível + HP/MP + Quest Tracker retrátil no topo esquerdo; barra retrátil `<` com 6 ícones SVG minimalistas brancos + minimapa circular com coordenadas no topo direito; joystick analógico + chat compacto 2 linhas + anel de EXP no canto inferior esquerdo; botão Attack + 2 arcos curvos com 8 slots reais de skills + Swap/Jump/Wings/Target/Interact no canto inferior direito). Corrigido conflito da regra global `canvas` de `cursors.css` via overrides `#aion-mobile-hud-root canvas.*` e guarda `srcCanvas !== this._els.miniCanvas`.
  - **Container APK Android WebView (`MOB-03`):** criado projeto Kotlin/Gradle completo em `Código Fonte - Aion Web Port/android-webview/` (`settings.gradle.kts`, `build.gradle.kts`, `app/build.gradle.kts`, `AndroidManifest.xml`, `MainActivity.kt`, `README.md`) com modo imersivo landscape, aceleração de hardware OpenGL ES 3.0/WebGL2/WebGPU, bridge `window.AionAndroidWebView` e encaminhamento de ciclo de vida (`onPause`/`onResume`/`onBackPressed`).
- **Validação ao vivo & automatizada:**
  - `8/8` testes passando em `mobile_l10n_and_hud.test.js` + `architecture_modularity.test.js` (incluindo prova SHA-256 de imutabilidade de `L10N/BRA` e isolamento de prioridades `70/60` vs `5`).
  - Capturas ao vivo `step_61_shot_1_fase5_mobile_inventory_drawer.png` e `step_98_shot_1_fase5_mobile_hud_final.png` em `844x390` (`?platform=mobile-web`, `activeLanguage: "MOB"`): cena 3D de Sanctum amplamente livre, zero quickbar/faixa desktop residual, minimapa circular real de Sanctum, 6 ícones minimalistas, 2 arcos de skills, joystick, chat 2 linhas, `0` erros de console; confirmação explícita em `1280x720` (`desktop-web`) de zero regressão no Desktop.
- **Estado:** `MOB-01` e `MOB-02` **`APROVADO`**; `MOB-03` **`IMPLEMENTADO`** (commit `56e70c4`; aguarda compilação física do APK em ambiente com Android SDK/dispositivo físico para `APROVADO`).

---

## Fase 6 — Build Final (`build and publish.bat`), Suites Completas e Sign-Off de Release v1.2.9 (`APROVADO`)

- **Data:** 2026-12-06
- **Decisões & ações:**
  - Executado integralmente o pipeline oficial `Código Fonte - Aion Web Port/build and publish.bat` (Etapas 1/9 a 9/9) com retorno `0`:
    - Sintaxe validada em **129 arquivos JS** (`node --check`).
    - Engine C++20/WASM compilada via Emscripten + Ninja (`aion_cryengine.wasm` SHA-256 `4461d06a0b6d13e7b67b6eb75479c11aa39ff6f17e1f1cd92f400b6563b77d28`; `aion_cryengine.js` SHA-256 `ef207856c28a37a262685281ca341f4b80a5823c3f33262c17d6d699cce3d412`) e sincronizada com `Código Fonte - Aion Web Port/frontend/wasm/`.
    - Launcher Desktop Rust compilado em release (`Aion Web Engine.exe` SHA-256 `0a09ca1bb28646049c505886585c5219e8d674973eb54a107a9080765891230c`).
    - Grafo ESM completo do frontend validado em staging sem imports quebrados.
    - **`cargo test`:** 100% PASS (`14/14`).
    - **`npm test`:** **`258/258` PASS** (`0` falhas, `0` ignorados, `0` cancelados).
    - **`ConfigManager.runAutomatedAudit('.')`:** **`0` achados**.
    - Gerados `Compilação Final/SHA256SUMS`, `Compilação Final/release_manifest.json`, pacote ZIP (`055fde2516c2cd3ad1bdc8fd2b5f09eff23f84ef39c297527ff7c3d90ae8f85d`) e relatório `Documentos-Ferramentas-Utilidades/relatorios/relatorio-build-v1.2.9.md`.
- **Estado:** `APROVADO` (baseline inicial v1.2.9).

---

## Fases 7–11 — Resolução Integral da Auditoria Hands-On (`QA-01`..`QA-14`) & Release Final v1.2.9 (`APROVADO`)

- **Data:** 2026-12-07
- **Decisões & ações:**
  - **Fase 7 (`QA-01`, `QA-02`, `QA-03`):**
    - Suporte padrão consolidado para o cliente **Aion Classic 5.0** via `AION_CLIENT_PATH` (com `L10N/BRA`, `L10N/ENG` e `L10N/MOB`) em `.env`, `backend/ClientProfileDetector.js`, `launcher/src/client_profiles.rs` e `build_l10n_mob.mjs`.
    - Criado `frontend/js/ui/dialogs/OptionsColorPanel.js` e expandidos `GraphicsProfileManager.js`, `WebGPUShaders.js`, `WebGL2Shaders.js`, `WebGPUBackend.js`, `WebGL2Backend.js` e `WorldSystemDialogs.js`: **9 perfis `cb_color`** + `slide_brightness` + **6 controles GPU zero-FPS-cost** (Contraste, Saturação, Gamma, Temperatura de Cor, Nitidez, Escala de Resolução) e botão `"Detecção automática"` alargado sem recorte.
    - Substituído o círculo azul artificial do botão de voo pelo sprite nativo autêntico **`v3_fly_btn`** do `ui.pak` (`InWorldHudController.js`, `HudConditionManager.js`, `cry-hud.css`).
  - **Fase 8 (`QA-04`, `QA-05`, `QA-06`, `QA-07`, `QA-08`):**
    - Criado `frontend/js/app/LobbyStageCache.js` com pré-aquecimento em segundo plano do palco `Race_New` (`LFLT_Login01`/`DMRB_Login01`), preservação do `_loginAssetCache` entre entradas no mundo e fallback `locateAndMountMissingPaks` para `login/mission_mission0.xml`; ajustado `LoadingScreenManager.js` (cancelamento seguro de timers + double-rAF) e sincronia DOM↔3D em `StageTransitionController.js`.
    - Implementado `quitToCharSelect()` (`GameCommandBuilders.js` enviando `CM_QUIT(1)` em `wire 0x00F1` + `CM_CHARACTER_LIST`), gancho `onReturnToCharSelect` resetando `_activeWorldId`/câmera/física, guarda `!_wasmLockedStatePose && !wasmCameraPreset` em `ScenePhysicsMovement.js` e fechamento automático do F3 ao clicar em `Sel. Personagem`.
    - Nomes e descrições exatos de servidores lidos de `L10N/BRA`/`ENG` + legenda limpa (`Normal`, `Médio`, `Ocupado`, `Cheio`, `Off-line`) em `ServerSelectController.js`; confirmação textual obrigatória (`"Confirme excluir"` / `"Confirm Delete"`) no diálogo de exclusão em `CharSelectController.js`; tela fullscreen cinematográfica de **Credits** em `CreditsScreenController.js` com os 6 créditos oficiais do **Lost Academy Group** no topo e abas limpas `AION 5.0`..`AION 1.0`.
    - Cache de modelos/instâncias na Character Selection com troca em `471–992 ms` e execução visual (`Nselect`) + sonora de apresentação na entrada e na troca de personagem.
  - **Fase 9 (`QA-09`):**
    - Criado `frontend/js/app/ClassShowcasePresets.js` e corrigido `CharCreateWizardController.js`: **Soul Reaper (`class_13` / `25`)** selecionado por padrão, equipamentos oficiais de showcase (armadura/arma/escudo), pose fixa de combate com armas sacadas + parceiro de gênero oposto, **Bard (`class_14`)** visível no GameForge/Remake e oculto apenas no Battle Royale, zero áudio repetitivo, `#cry-ui-create_deco_back` fixado em `zIndex=0; pointerEvents=none` (barra direita brilhante e desobstruída) e modal `#cry-ui-skill-video-modal` montado em `document.body` (`z-index: 4400`) reproduzindo `.bik` ao vivo (`Runeblade_01.bik`) com 3 abas interativas de habilidades.
  - **Fase 10 (`QA-10`, `QA-11`):**
    - Corrigido lookup de equipamentos (`meshChange="1"`), decodificação fiel `COLORREF 0xAABBGGRR` (aparência: cabelo/pele) vs `0x00RRGGBB` (tintura de itens) em `WasmAppearanceCodec.js`/`CharCreateCustomizer.js`, ordenação `onCharacterCreated` antes de `onCharacters` em `GamePacketHandlers.js`, mipmaps/anisotropia em `WebGPUResources.js`/`WebGL2Resources.js` e matrizes de osso (`Rhand_bone`/`Lhand_bone`/`Rback_bone`/`Lback_bone`/`Back_bone` com folga `-0.065m` para escudo) em `SceneWasmRenderer.js`.
  - **Fase 11 (`QA-12`, `QA-13`, `QA-14`):**
    - Movimentação completa em `ScenePhysicsMovement.js` e `SceneInputController.js`: WASD com recuperação anti-stuck, corrida simultânea `LMB+RMB` e `Click-to-Move`; corrigidos `ReviveType` IDs (`0, 2, 3, 4, 6`) em `InWorldCombatHud.js`.
    - Isolamento autêntico CryEngine **`VisArea` + `Portal`** (brushes e NPCs remotos), bounds dinâmicos de frustum por chunk para edifícios de pivô deslocado (`56–130m`), `activeRadiusChunks=3` / `evictRadiusChunks=5`, proteção refCount de `preloadNear` e liberação não-destrutiva de vértices de CPU preservando `_decodedCgfCache` (`WorldStreamingManager.js`, `StreamingResourcePool.js`, `WorldChunkRenderer.js`, `WasmAssetDecoders.js`, `SceneWasmRenderer.js`).
    - Dead-reckoning suave e troca dinâmica `WALK`/`RUN`/`IDLE` no CAF de NPCs em `SceneRemoteEntities.js` e `AnimationController.js`.
- **Validação ao vivo (3 rodadas no navegador contra emulador real, 0 erros de console, verificadas visualmente):**
  - **Rodada #1 (`34100f50`):** `QA-01`, `QA-02`, `QA-03` (`v3_fly_btn` acende com `PageUp`), `QA-08` (`"Confirme excluir"`), `QA-11`, `QA-12` (WASD `3.0m`, LMB+RMB `5.0m`, Click-to-Move `4.24m`).
  - **Rodada #2 (`c5cec9c2`):** `QA-07` (`step_4_media_0.png`), `QA-02` (`step_8_media_0.png`), `QA-04`/`QA-05` (`EULA -> Server` `721 ms`, `Char -> Race` `528 ms`, `step_10`/`step_14`), `QA-09` (`step_20_media_0.jpg`), `QA-10`/`QA-06` (Customizer cabelo vermelho carmesim `step_29_media_0.png` + pós-DB `Rubiqa` em apresentação `step_43_media_0.jpg`, troca `471–992 ms`), `QA-13` (Sanctum sólido sem cortes a **65–189 FPS** WebGPU, `step_53`/`step_78`/`step_80`/`step_84`), `QA-14` (Poeta **134–257 FPS** WebGPU, 4 quadros sequenciais de 1,0 s `step_221_shot_1..4.png`).
  - **Rodada #3 (`5b8896d3`):** `QA-09` (`step_18_shot_1_skill_modal_open.png` com vídeo `Runeblade_01.bik` tocando ao vivo), `QA-04`/`QA-06` (`step_26_shot_1_after_sel_personagem_elyotaqa.png` retornando limpo ao pedestal 3D com saudação de classe e F3 fechado) e `step_30_shot_1_reentered_sanctum.png` (reentrada limpa em Sanctum a 100%).
- **Build Final Oficial (`build and publish.bat` — Exit Code 0 em 2026-12-07T22:49:32Z):**
  - **Sintaxe JS:** `133` arquivos validados (`node --check`), todos os arquivos JS/CSS estritamente `<= 1.000` linhas.
  - **WASM Engine:** `aion_cryengine.wasm` (`4461d06a0b6d13e7b67b6eb75479c11aa39ff6f17e1f1cd92f400b6563b77d28`), `aion_cryengine.js` (`ef207856c28a37a262685281ca341f4b80a5823c3f33262c17d6d699cce3d412`).
  - **Launcher Rust:** `Compilação Final/Aion Web Engine.exe` (`e80f412883ee919795944a63ffeb3462e47645b547f572d3076d2116efcb26f7`).
  - **Testes & Auditoria:** `cargo test` **`14/14` PASS**, `npm test` **`269/269` PASS** (`0` falhas, `0` ignorados, incluindo `qa_parity_fases7_11.test.js`), `ConfigManager.runAutomatedAudit('.')` **`0` achados**.
  - **Pacote ZIP:** `AION-WEB-ENGINE-v1.2.9-windows-x64.zip` (`eb1b52281662d590163888dd33b62e6dcff5ccedadbfbc80b139f16ddbe2bbe1`) + `Documentos-Ferramentas-Utilidades/relatorios/relatorio-build-v1.2.9.md`.
- **Estado:** **`APROVADO`** (`QA-01`..`QA-14` 100% aprovados).

---

## Fase 12 — Auditoria Profunda Pós-v1.2.9, Evolução Gráfica, Correções Desktop, Preloading/Telemetria Real e Reconstrução Mobile `L10N/MOB` (`EVO-01`..`EVO-06`)

- **Data:** 2026-12-08
- **Decisões & ações:**
  - **Auditoria Técnica & REA:** Inspecionados `Cry3DEngine.dll` via REA MCP / Ghidra 12.1.4, `system.cfg`, `SystemOptionGraphics.cfg`, PAKs nativos do cliente Aion Classic 5.0 (`AION_CLIENT_PATH`) e referências oficiais do Aion Classic Mobile (`aionm.web.sdo.com` e gameplay mobile), identificando regressões e lacunas reais que haviam passado despercebidas sob aprovações anteriores.
  - **Terreno, Água, Shaders, Iluminação & Câmera (`EVO-01`, `EVO-02`, `EVO-03`):**
    - Corrigidos UVs transpostos de terreno (`u = CryY/S, v = CryX/S`) simultaneamente em `engine/src/graphics/TerrainH32.cpp` (recompilado em `aion_cryengine.wasm`) e `TerrainTileBuilder.js` (salto comprovado de correlação `R²` de `0.0271` para `0.5830`/`0.6906`).
    - Criados `frontend/js/scene/streaming/TerrainCoverCtcDecoder.js` (decodificação nativa de `terrain/cover.ctc`, BC1 128×128 + cadeia de mipmaps + DXT1 RGBA fallback) e `frontend/js/wasm/LevelEnvironmentHelpers.js` (`staticdeferredlights.lst` v3 220B, `materials.xml` de água, triangulador ear-clipping côncavo XZ e VisArea).
    - Paridade 1:1 WebGPU (`WebGPUShaders.js`) e WebGL2 (`WebGL2Shaders.js`): splatting bilinear 4-tap por `surfaceId`, projeção triplanar de penhasco (`ProjAxis`), separação entre Água de Mundo (`ShaderMode.WATER = 1`) e Espelho de Login (`LOGIN_WATER = 8`), reflexos especulares/env cubemap, geração padrão de mipmaps (`RAL.js`/`WebGPUResources.js`), FOV 50° / zoom `1.8..28.0` alinhados ao `system.cfg`, e GPU timer queries reais (`timestamp-query` WebGPU, `EXT_disjoint_timer_query_webgl2` WebGL2) + contagem real de triângulos.
  - **Desktop HUD, Radar, Nameplates, Ícones, CharSelect & Loading (`EVO-04`):**
    - Criado `frontend/js/scene/NameplateCanvasRenderer.js` (HiDPI Unicode/PT-BR com contorno+sombra, `<Title>`, paletas de facção/NPC e emblema de quest, protegido para ambiente headless).
    - Corrigido padding `64×64 -> 40×40` de ícones CryEngine em `CryUiAssetCatalog.js`, removidas margens internas em Quickbar/Inventário/Baú/Loja NPC (`NpcTradeDialogs.js`), adicionado `prewarmInventoryIcons()` + indexação multi-PAK de itens (`items/`, `special/`, `special2/`, `europe/items/`) e limite `WorldStreamingManager.maxConcurrentLoads = 6` contra exaustão de sockets HTTP/1.1.
    - Corrigido Radar (`MapRadarWidget.js`) para renderizar sprites nativos `v5_common.dds` por NPC/quest (resolvendo `objectId` e `npcId`), relógio real do servidor (`SM_GAME_TIME`) e reposicionado Quest Tracker (`topOffset: 374`) com folga limpa de 10px abaixo do Radar.
    - Restaurada escala Desktop 1:1 (`CryUiLayoutEngine.js`), VFX + áudio sincronizados na seleção de classe (`VfxParticleSystem.js`, `LobbyStageCache.js`, `WebAudioSoundBridge.js`) e carregamento único monotônico sem duplicação de branding (`LoadingScreenManager.js`).
  - **Preloading em 4 Camadas, Zero-GC & Telemetria F3 Real (`EVO-05`):**
    - Criado `frontend/js/storage/AssetPreloadManager.js` (4 camadas: Boot Critical, Shared World, Current Zone, Proximity Predictive; cap 6 concorrências; deduplicação + upgrade de prioridade; cancelamento `AbortController` na troca de zona), integrado em `app.js`, `WasmLevelSceneLoader.js` e `WorldStreamingManager.js`; Service Worker `sw.js` atualizado para `aion-web-engine-static-v1.3.0`; eliminadas alocações por frame em `WorldChunkRenderer.js` e `SceneWasmRenderer.js`; F3 (`#webport-telemetry-overlay`) e painel de telemetria exibindo FPS, Avg/P95/P99 ms, CPU/GPU ms reais, Draws/Tris, texturas residentes/preload e tempo real de carregamento de zona.
  - **Reconstrução Completa Mobile & `L10N/MOB` (`EVO-06`):**
    - Atualizado `build_l10n_mob.mjs` para gerar XMLs reais (`mobile_hud_profile.xml`, `mobile_dialog_rules.xml`, `touch_rules.xml`) em `L10N/MOB/Data/ui_mobile.pak` preservando `L10N/BRA/Data/Data.pak` 100% imutável (SHA-256 `34e5ec95869662ad570967cde75a06ada537a6d08a76c1e942c6355b7d34ab53`), consumidos em runtime por `WasmVfsBridge.js` -> `MobileHudLayoutController.js` & `MobileDialogAdapter.js`.
    - Criados `MobileSkillArcController.js` (Ataque + 5 slots curvos sem sobreposição + long-press ~300 ms revelando Slot Adicional e Fileira Horizontal de Chains + Poção rápida vinculada ao `protocol.inventoryItems` + Jump/Wings/Swap/Target/Interact), `MobileDialogAdapter.js` (Diálogo NPC Cinemático inferior `0:10`, Drawer lateral direito `0:17`, adaptação responsiva centralizada para Touch Sheets) e CSS modularizado em `mobile-aion-hud.css` (857 linhas) e `mobile-aion-dialogs.css` (215 linhas), com drag touch/pointer em `PakStylePrimitives.js` e supressão da camada legada em `MobileControls.js`.
- **Validação Automatizada, Build e 3 Rodadas Ao Vivo (0 erros de console):**
  - **`build and publish.bat` (Exit Code 0 — 2026-12-08):** `139` arquivos JS validados, `aion_cryengine.wasm` (`9f12fbf8300780aea0cac25f70fa1df1ade8b0a714dcd58026e4c156e1928484`), `Aion Web Engine.exe` (`6c252fc5482c4838db8e432187f4ab685ae13f04795cb552b903506657482efb`), ZIP (`5f1303bc666aba919080e979b35f56747dea088a45cf03f171273debe3db9b4f`), `cargo test` **`14/14` PASS**, `npm test` **`274/274` PASS** (incluindo `evolution_audit_verification.test.js`), `ConfigManager.runAutomatedAudit('.')` **`0` achados**, todos os arquivos `<= 1.000` linhas.
  - **Ao Vivo Desktop WebGPU (`step_150_shot_1.png`):** `210 FPS / 4.75 ms`, GPU real `2.23 ms`, `176.7k tris`, `49/49` chunks/tiles, 7/7 ícones DDS nítidos no Inventário, Quest Tracker em `y=374` com folga limpa de 10px abaixo do Radar (`y=364`), `0` erros de console.
  - **Ao Vivo Desktop WebGL2 (`?renderer=webgl2`):** `0` erros de compilação GLSL, paridade visual confirmada, GPU timer real `31.91 ms`, `0` erros de console.
  - **Ao Vivo Mobile `L10N/MOB` (`844×390`, `step_134_shot_1..2.png`, `step_158_shot_1.png`):** `185 FPS / GPU 1.97 ms` WebGPU, `data-l10n-mob-loaded="true"` (45 requisições HTTP 206), semi-arco de 5 skills limpo, long-press revelando Slot Adicional (`SUB`) + 5 ícones na fileira horizontal de Chains, Poção automática ligada ao item real (`10`), pill do minimapa centralizado (`centerX=1085 === 1085`), `Inventário [ I ]` Touch Sheet perfeitamente centralizado (`366.5..790.5`) com 7/7 ícones DDS nítidos e `0` erros de console.
- **Estado:** **`APROVADO E VALIDADO`** (com limitações objetivas registradas em `01` e `02`: walk-up visual dedicado em água costeira aberta Poeta/Verteron, Hi-Z occlusion culled `0`, build físico `.apk` aguardando Android SDK e teste em hardware físico iOS Safari).

---

## Fase 13 — Missão AAA+: Engenharia Reversa Visual (`AAion0003..0040`), Arquitetura XML UI, Responsividade 12 Resoluções, Efeitos Centralizados e Correção Global de Personagens/NPCs (`AAA-01`..`AAA-07`)

- **Data:** 2026-12-08
- **Decisões & ações:**
  - **Engenharia Reversa & Auditoria Binária:** Inspecionadas todas as 29 capturas oficiais `1920x1080` (`AAion0003..AAion0040.jpg`), descompilada `CryAnimation.dll` via REA MCP / Ghidra 12.1.4 (`FUN_180012b80` com os 11 sufixos de peças e `FUN_180026d50` física de cabelo), escaneados 2.015 `.cgf` nativos + histogramas de alpha DDS + `Shaders/shaders.pak` (`CGRCAion_CharBaseDir.crycg`).
  - **Arquitetura Centralizada de UI em XML & Responsividade Real:** Criados 6 XMLs declarativos em `frontend/ui/xml/` (`ui_manifest.xml`, `tokens.xml`, `components.xml`, `desktop_hud.xml`, `desktop_dialogs.xml`, `mobile_hud.xml`), suporte HTTP `.xml` em `HttpHelpers.js`/`StaticFileServer.js`, e o motor real `frontend/js/ui/xml/` (`XmlUiSchemaValidator.js`, `XmlUiRegistry.js`, `XmlUiLayoutSolver.js`, `XmlUiRuntimeRenderer.js`) + `DesktopHudReflowHelper.js`, garantindo reflow contínuo sem reload e `0` colisões / `0` OOB em todas as 12 resoluções obrigatórias (`1280x720..3840x2160`, `2560x1080`, `3440x1440`, `360x640..412x915`, `844x390..915x412`).
  - **Paridade Visual Integral da HUD/UI & Mobile Portrait/Landscape:** Criados `XmlTooltipManager.js` (tooltips nativos slate-navy + comparação ao vivo + auto-hide), `InventoryInteractionController.js` (raridades, badges `T`/`B`/`E`, drag & drop com ghost, menu de contexto), `TargetInfoEnhancer.js` + esferas rubi em `NameplateCanvasRenderer.js`, pergaminho iluminado em Quests `[J]`, favoritos sincronizados no Game Menu `[O]`, estilo unificado `cry-xml-ui-parity.css`, Service Worker `v1.4.0` e layout exclusivo Mobile Portrait (`390x844`) sem sobreposição de chat/utilitários/controles.
  - **Sistema Global e Centralizado de Efeitos Visuais:** Criados `frontend/js/effects/VisualEffectsCatalog.js` e `VisualEffectsManager.js` cobrindo `world`, `object`, `entity` e `ui` com pooling, budgets por prioridade, eventos, anel rúnico translúcido em `DecalManager.js` (`target_runic`) e `VfxParticleSystem.spawnBurst()` compatível com WebGPU e WebGL2.
  - **Correção Global do Pipeline de Personagens e NPCs (C++20 WASM + JS + Shaders):** Corrigidas na origem todas as 8 causas raiz sem hacks por modelo: slots rígidos `hasBoneInfo=0` (capacetes/brincos), multi-mesh skinned `.cgf` (`vertexMeshChunkIds`), remapeamento hierárquico/semântico/espacial de ossos extras + `kMaxSlots=16`, export `additive`/`opacity`/`alphaTest`, política BC1 cutout `[0.36..0.46]` + `twoSided=true` global, winding/cofator para sub-nós espelhados (`det<0`), preservação de `submeshes` em NPCs e attachments/remotos, fallbacks de armadura sempre anexados após candidatos equipados e fórmula de tint NCSoft `CGRCAion_CharBaseDir.crycg` em WGSL/GLSL.
- **Validação Automatizada, Build & 3 Rodadas Ao Vivo (`0` erros de console):**
  - **`build and publish.bat` (Exit Code 0 — 2026-12-08):** `149` arquivos JS validados, `aion_cryengine.wasm` (`d23b2916a7dfbad041f4ec3af2ee9f6334fd457614a53987261303b4299d9f72`), `aion_cryengine.js` (`5fa9a4c58609b118a16c808eb2d602ad9d789810f61caaaaf0a17bb60b903fb8`), `Aion Web Engine.exe` (`6c252fc5482c4838db8e432187f4ab685ae13f04795cb552b903506657482efb`), ZIP (`c4e01d46ae5f40729bf5a118b46eed4cfa695b7106389ed379360b8854b7a9cc`), `cargo test` **`14/14` PASS**, `npm test` **`280/280` PASS** (incluindo `aaa_plus_xml_effects_char_parity.test.js` provando `lfch_a001_helmet.cgf` e `lfac_c001_earring.cgf` `ok=1` em altura real de cabeça/orelha no WASM), `ConfigManager.runAutomatedAudit('.')` **`0` achados**, todos os arquivos `<= 1.000` linhas.
  - **Ao Vivo Desktop (`193 FPS` WebGPU) & Mobile (`201 FPS` WebGPU):** `0` OOB e `0` colisões comprovados em TODAS as 7 resoluções Desktop (`step_245`, `step_308`) e TODAS as 5 resoluções Mobile Portrait + Landscape (`step_260`, `step_320`, `step_338`), `0` erros de console, comparação objetiva `compare_visual_parity.mjs` (`Game Menu MAE 17.34 / ΔLuma -1.6 / ΔRGB [-1.3,-1.7,-2.1]`, `Radar sharpnessRatio 1.106`).
- **Estado:** **`APROVADO E VALIDADO`** (limitações conhecidas preservadas com transparência).
