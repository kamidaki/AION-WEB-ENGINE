# 06 — Regras de Aceitação e Critérios de Testes

> **Contrato Objetivo de Qualidade** | Nenhuma entrega pode ser promovida para `APROVADO` sem satisfazer integralmente todos os critérios abaixo.
>
> **Referências cruzadas:** [01 — Estado Atual](./01%20—%20ESTADO_ATUAL_DO_PROJETO.md) · [03 — Roadmap](./03%20—%20ROADMAP_DE_DESENVOLVIMENTO.md) · [05 — Regras de Engenharia](./05%20—%20REGRAS_DE_ENGENHARIA_E_CUIDADOS.md) · [09 — Histórico de Evolução](./09%20—%20HISTORICO_DE_EVOLUCAO.md).

---

## 1. Estados Permitidos e Regras de Transição

| Estado | Significado Rigoroso | Evidência Mínima Exigida |
|---|---|---|
| `NÃO INICIADO` | Ainda não existe implementação no repositório | Registrado em `02 — FUNCIONALIDADES_PENDENTES.md` |
| `EM ANÁLISE` | Diagnóstico técnico, REA ou mapeamento em curso | Notas de causa raiz registradas |
| `EM IMPLEMENTAÇÃO` | Código sendo escrito ou refatorado | Commits/working tree em progresso |
| `IMPLEMENTADO` | Código pronto, compilando e passando em testes unitários, mas **ainda sem validação completa ao vivo** | Compilação verde + `npm test` / `cargo test` |
| `EM TESTES` | Em validação visual/funcional contra o emulador real e referências nativas | Sessão de testes ativa |
| `APROVADO` | Comprovado funcionalmente e visualmente ao vivo, sem regressões, documentado, commitado e enviado ao remoto | Testes 100% + capturas inspecionadas + `git push` confirmado |
| `BLOQUEADO` | Impedido por fator externo ou pré-requisito não disponível | Causa objetiva e plano de desbloqueio registrados |
| `REPROVADO` | Falhou em teste visual, funcional, de rede ou regressão | Captura/log do defeito registrado e tarefa de correção aberta |

> **Regra de ouro:** `IMPLEMENTADO` nunca equivale a `APROVADO`. A existência de uma classe, arquivo CSS ou botão na tela não comprova funcionamento.

---

## 2. Critérios Obrigatórios por Categoria de Entrega

### A. Integridade Técnica e Arquitetural (Todas as Fases)
- [ ] Sintaxe válida em 100% dos arquivos JS (`node --check`), CSS e C++/Rust.
- [ ] `npm test` passando 100% (incluindo `architecture_modularity.test.js`: 0 arquivos > 1.000 linhas, 0 ciclos, 0 emojis).
- [ ] `cargo test` passando 100% (quando houver alteração no launcher/wrapper nativo ou no build final).
- [ ] `ConfigManager.runAutomatedAudit('.')` retornando **0 achados** (zero caminhos hardcoded, zero segredos, zero lixo no repositório).
- [ ] Zero erros críticos ou exceções não tratadas no console do navegador durante a sessão de validação.

### B. Compatibilidade `Version.dll` (Fase 1)
- [ ] Testes unitários validando codificação/decodificação de `SM_VERSION_CHECK` (`GSID`), `SM_QUNA_BALANCE` (`0x11B`), `SM_AIONLOOK_SHOP_LIST` (`0x1E2`), `SM_BR_TEMPLATE_SYNC` (`0x1E3`), `SM_BR_LOBBY_HUD` (`0x1E4`), `SM_DAEVAPASS_SYNC` (`0x1E5`), `CM_USE_CHARGE_SKILL` (`0x3E0`), `CM_GLOBAL_TRADE_BUY` (`0x116` + count + unit price), `SM_SIEL_HAMMER_RESULT` (`0x1A2`) e supressor global/BR de `CM_*`.
- [ ] Isolamento comprovado: ativar regras BR (`GSID == 3`) e retornar para GameForge (`GSID == 1`) restaura 100% das UIs/dados sem resíduos.

### C. Paridade Visual de UI/HUD (Fase 2)
- [ ] Comparação visual direta lado a lado contra `Aion0000.jpg` (Profile `[P]` + Inventory `[I]` + Premium Cube) e `Aion0006.jpg` (HUD normal, Radar, Fly Gauge, Chat, Quickbar, Start Bar).
- [ ] **Fly Gauge** reagindo a dados reais de voo/zona (nunca anel estático fictício).
- [ ] **Chat** abrindo foco imediatamente ao pressionar `<Enter>` e nunca colidindo com o retrato.
- [ ] **Barra inferior direita** exibindo exclusivamente os ícones permitidos pelo `HudConditionManager` + `Version.dll` (5–6 ícones em GameForge, 3 em BR).
- [ ] **Profile `[P]`** exibindo todas as abas ativas (`Info`, `Stigma`, `Rank / Competition`, `Title`, `Motion`; `Account Information` oculta conforme `Version.dll`), `Detailed Attributes`, `Equipment Sets`, `Combat Talent`, 28 atributos reais e toggles `show_helmet`/`show_manteau`.
- [ ] **NPC Dialog (`0x81`)** abrindo ao dar duplo-clique ou pressionar `F` em NPC interativo.

### D. Gameplay, Física, Câmera, 15 Animações e Combate Real (Fase 3)
- [ ] Colisão de câmera validada junto a muretas/pilares sem clipping na textura da parede.
- [ ] Execução comprovada ao vivo em **Poeta** (`.invul`, `.goto poeta`, combate real contra NPCs hostis Lv1) e **Inggison** (`DUMMY`): seleção de alvo, verificação de alcance, ataque básico, skills individuais, combos/chains, interrupções, combat text, VFX e reação/morte de NPC.
- [ ] Matriz dos **15 estados de animação** (`Idle`, `Walk`, `Run`, `Jump`, `Fall`, `Land`, `Flight`, `Glide`, `Attack`, `Skill Cast`, `Skill Impact`, `Hit Reaction`, `Death`, `Teleport`, `Interactions`) auditada e testada sem congelamento nem desync visual.

### E. Options/Graphics Nativo, Fullscreen (`F11`), Input e Gate Pré-Boot (Fase 4)
- [ ] Zero botões externos flutuantes de Settings ou Fullscreen em todas as telas (Login, Seleção, Criação, Mundo).
- [ ] Todas as opções em `Options -> Graphics` produzem efeito real observável no pipeline WebGPU/WebGL2; modo `Fullscreen / Windowed` + `F11` + aviso limpo quando auto-fullscreen bloqueado.
- [ ] Gate Pré-Boot testado para cenários compatível e incompatível (sem WebGL2 -> bloqueio imediato antes do carregamento pesado de WASM/PAKs com tela explicativa clara).
- [ ] Isolamento de `TAB`, `CTRL`, `ALT`, `SHIFT`, `F1..F12`, Pointer Lock e recuperação limpa em `blur`/troca de monitor.

### F. Mobile `L10N/MOB`, HUD Asiática e APK WebView (Fase 5)
- [ ] Verificação por hash de que `L10N/BRA` permanece 100% intocado após gerar `L10N/MOB`.
- [ ] Captura ao vivo em viewport mobile landscape (`844x390`) provando HUD touch-first sem sobreposição, arcos de skills, joystick esquerdo, minimapa + 6 ícones no topo direito e modais fullscreen.
- [ ] Captura de regressão em Desktop (`1280x720`) provando zero impacto na experiência desktop.

### G. Documentação e Versionamento (Todas as Fases)
- [ ] `01`, `02`, `07` e `09` atualizados com evidências reais da fase.
- [ ] `build and publish.bat` executado com código de saída 0 ao encerrar marcos de compilação.
- [ ] Commit coerente e `git push origin main` confirmado.
