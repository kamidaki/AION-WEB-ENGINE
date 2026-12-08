# 05 — Regras Permanentes de Engenharia e Cuidados

> **Constituição Técnica do Aion Classic 5.0 — Browser Port** | Regras obrigatórias e inegociáveis para qualquer desenvolvimento presente ou futuro.
>
> **Referências cruzadas:** [03 — Roadmap](./03%20—%20ROADMAP_DE_DESENVOLVIMENTO.md) · [04 — Matriz de Dependências](./04%20—%20MATRIZ_DE_DEPENDENCIAS_E_RELACIONAMENTOS.md) · [06 — Regras de Aceitação](./06%20—%20REGRAS_DE_ACEITACAO_E_TESTES.md) · [08 — Arquitetura Multiplataforma](./08%20—%20ARQUITETURA_MULTIPLATAFORMA.md).

---

## 1. Regras de Arquitetura e Evolução

1. **Nunca reconstruir o projeto do zero nem criar arquiteturas paralelas:** evoluir integralmente a arquitetura modular já existente em `Código Fonte - Aion Web Port/` (`backend/`, `engine/`, `frontend/`).
2. **Arquitetura 100% browser-native (zero streaming de vídeo/frames):** proibida qualquer solução baseada em captura de tela de `Aion.bin`, WebRTC/JPEG frame streaming ou carga de DLL nativa Windows no navegador.
3. **Renderização moderna obrigatória:** suportar estritamente **WebGPU** (primário) e **WebGL2** (fallback obrigatório). **WebGL1 é proibido** e deve ser rejeitado pelo Gate Pré-Boot.
4. **Proibição de código descartável, mocks permanentes ou valores fictícios em gameplay:** nenhum indicador da HUD (HP, MP, DP, Fly Time, atributos, Combat Talent, Nearby, Bind Points, cooldowns, opções gráficas) pode exibir dados falsos ou decorativos simulando estado real do servidor ou da engine.
5. **Modularidade estrita (`< 1.000` linhas por arquivo):** todo arquivo `.js`, `.css` e `.cpp` do projeto deve permanecer abaixo de 1.000 linhas, com responsabilidade única, zero ciclos de importação (`architecture_modularity.test.js`) e **zero emojis** no código-fonte.
6. **Preservação de integridade da pasta do cliente e do emulador:**
   - **Nunca alterar** o executável Windows (`Aion.bin`, `Game.dll`, `Version.dll`), nem o emulador Java.
   - **Nunca alterar `L10N/BRA`** para fins mobile; a interface mobile usa estritamente a pasta dedicada `L10N/MOB` gerada por cópia integral de `L10N/BRA` seguida de sobrescrita exclusiva dos XMLs mobile.
   - **Nunca versionar no Git** arquivos proprietários `.pak` do cliente (exceto o micro-override open-source já rastreado se aplicável), binários temporários, caches ou caminhos absolutos locais (`ConfigManager.runAutomatedAudit('.')` deve retornar 0 achados).

---

## 2. Regras de UI, HUD e Paridade com `Data.pak`

7. **Fonte oficial de verdade:** sempre consultar primeiro os XMLs oficiais em `Data.pak` (`ui/*.xml`, `font/*`), os binários nativos via **REA** (Regra Global #2) e as referências visuais oficiais (`Aion0000.jpg`, `Aion0006.jpg`) antes de ajustar posicionamento, escala ou tipografia.
8. **Zero controles externos flutuantes sobre o jogo:** configurações gráficas e modo de tela cheia vivem exclusivamente dentro da interface nativa do Aion (`Options -> Graphics`) e atalho `F11`. Proibidos botões flutuantes de engrenagem ou fullscreen sobre o canvas.
9. **Visibilidade condicional obrigatória (`HudConditionManager`):** todo ícone de barra, botão de domínio, widget ou janela deve obedecer à máquina de 5 estados e às regras globais/por-servidor da `Version.dll` (`br_ui_cleanup.h`, `daevapass_sync.h`, `aionlook_shop_fix.h`).
10. **Z-Order e foco limpos:** modais e janelas flutuantes respeitam pilha de foco consistente (`DialogWindowHost.js`), sem sobreposição quebrada sobre o Target Frame ou vazamento de cliques para o canvas 3D.

---

## 3. Regras de Compatibilidade `Version.dll` e Multi-Servidor

11. **Isolamento estrito entre GameServers:** toda regra específica do Battle Royale (`GSID == 3` / `capFlags & 0x08`) deve permanecer completamente dormente no GameForge (`GSID == 1`) e no Remake (`GSID == 2`), sendo restaurada integralmente em troca de servidor ou retorno ao lobby.
12. **Roteamento sem colisão de IP:** sempre selecionar GameServers pelo `serverId` e `(host, port)` individuais recebidos em `SM_SERVER_LIST`, jamais agrupando ou sobrescrevendo portas por endereço IP comum (`127.0.0.1:7777/7778/7779`).
13. **Segurança de protocolo:** nunca enviar pacotes `CM_*` globalmente suprimidos (`0x0146`, `0x0147`, `0x01B0`, `0x018C`, `0x018D`, `0x0192`) nem pacotes removidos do BR quando conectado ao `GSID == 3`.

---

## 4. Regras de Input, Multiplataforma e Higiene

14. **Isolamento completo de input no navegador:** interceptar com `preventDefault()` teclas críticas em gameplay (`TAB`, `ALT`, `F1..F12`, `Space` fora de inputs, `Ctrl+1..=`), liberando automaticamente o estado de todas as teclas/botões em `blur`, `visibilitychange` e entrada/saída de Pointer Lock ou Fullscreen.
15. **Compatibilidade simultânea nos 4 ambientes:** toda feature de UI/rede/render deve ser avaliada quanto ao impacto em **Desktop Browser**, **Discord Activity**, **Mobile Browser** e **APK Android WebView**.
16. **Higiene de workspace e Git:** scripts temporários ficam exclusivamente em `scratch/` fora do repositório; nunca descartar alterações preexistentes do usuário; cada fase finalizada gera commit claro e `git push` verificado.
17. **Política REA obrigatória:** qualquer dúvida sobre formato binário, estrutura de memória, XML nativo ou comportamento da `Game.dll`/`CrySystem.dll`/`Version.dll` deve ser investigada usando REA MCP + Ghidra antes de criar suposições.
