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

## Fase 2 — Paridade UI/HUD, Fly Gauge Real, `HudConditionManager.js` e Diálogos Nativos (`EM TESTES` / HUD `APROVADO`)

- **Data:** 2026-12-06
- **Decisões & ações:**
  - Criado **`HudConditionManager.js`** (5 estados: `VISIBLE_ENABLED`, `VISIBLE_DISABLED`, `HIDDEN`, `CONDITIONALLY_AVAILABLE`, `TEMPORARILY_UNAVAILABLE`) e **`ProfileTabsRenderer.js`** (28 atributos reais do `SM_STATS_INFO` 412B, `Combat Talent`, abas `Stigma`/`Rank / Competition`/`Title`/`Motion`, modal `Detailed Attributes` e popover `Equipment Sets`).
  - Substituído o anel verde estático no radar (`MapRadarWidget.js`) pelo **Fly Gauge real** em arco radial + botão interativo `fly_btn` + badge `MM:SS`; Start Bar filtrada para **5 ícones** (`GameForge`) / 3 (`BR`) sem `default_quna`; EXP Bar fina no rodapé; chat `<Enter>` com foco/blur limpo acima do retrato; HP/MP/DP compacto (`1,625/1,625`, `0/4,000`).
  - `Inventory [ I ]` com `10,000,000` Kinah, `1,000` Quna, `charge_btn` removido e chevron `»/«` acoplando `Daeva Pass: Premium Cube` (24 slots); `Quests [ J ]` sem `ID 10153 | Step 0` nem botão duplicado; `Skills [ K ]` sem recorte inferior; `World Map [ M ]` com `Bind Points` (`return_world_grid`), 4 categorias `Show on Map` e `Nearby` real; `Game Menu [ O ]` filtrando o container `service` com reflow sem buracos; clique/duplo-clique de NPC reforçado via `_remoteSnapshotState`.
- **Validação ao vivo & correções imediatas:** capturas `step_313`, `step_315`, `step_320`, `step_322` confirmaram HUD, Fly Gauge, 5 ícones, Chat `<Enter>`, `Combat Talent: 4,143` e os 28 atributos reais; 4 ajustes pontuais identificados visualmente (`expand` no titlebar, `equipment_change` z-index, `return_world_grid` / `show_ext_0..3` e `service` no Game Menu) foram corrigidos imediatamente e validados por `hud_condition_and_ui_parity.test.js` + `architecture_modularity.test.js` (`26/26` PASS, 0 achados de auditoria).
- **Próxima fase:** Execução imediata da **Fase 3** (Colisão de câmera, contador `Frust`, SkyDome, 15 estados de animação e combate real ao vivo em Poeta + `DUMMY` de Inggison).
