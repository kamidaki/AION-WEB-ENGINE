# Código de Conduta da Comunidade Técnica — AION WEB ENGINE

Versão em inglês: [English version](Documentos-Ferramentas-Utilidades/documentacao/en/CODE_OF_CONDUCT.en.md)

> [!IMPORTANT]
> **FINALIDADE TÉCNICA DO AMBIENTE:**  
> O **AION WEB ENGINE** é um ambiente estritamente voltado à pesquisa de engenharia de sistemas, WebAssembly (`WASM`) e renderização **WebGPU / WebGL 2.0** em navegador. Este Código de Conduta rege todas as interações no GitHub (`Issues`, `Pull Requests`, `Commits`) e no servidor oficial do Discord (`https://discord.gg/Sjdrsg3gcb`).
> - **Diretriz Permanente:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.
> - **Modelo BYOC:** Restrito ao desenvolvimento; em operação, apenas o Host retém os arquivos do cliente enquanto os jogadores acessam exclusivamente pela URL.

<p align="center">
  <img src="Documentos-Ferramentas-Utilidades/diagramas/divider.svg" alt="Divisor Visual" width="100%" />
</p>

## 1. Padrões Técnicos Esperados

1. **Validação Proporcional por Escopo:** Contribuições de código em [`Código Fonte - Aion Web Port/`](Código%20Fonte%20-%20Aion%20Web%20Port/) ou [`Documentos-Ferramentas-Utilidades/testes/`](Documentos-Ferramentas-Utilidades/testes/) devem preservar 100% de aprovação na suíte automatizada (`npm test`) e auditoria estática (`ConfigManager.runAutomatedAudit()`). Alterações simples de documentação seguem via rápida (*Fast-Track*) revisada automaticamente pelo PR Bot.
2. **Respeito à Política de Suporte Zero (*AS-IS*):** Mantenedores não prestam suporte técnico individual de instalação, configuração de emuladores ou solução de problemas locais.
3. **Integridade Visual e Documental:** Documentos, mensagens de commit e código devem permanecer totalmente livres de emojis Unicode e arte ASCII, adotando alertas nativos do GitHub e diagramas Mermaid.
4. **Liberação Opcional no Discord:** Colaboradores interessados em liberar permissão de escrita nos canais técnicos do Discord após *merge* de PR podem incluir opcionalmente `Discord-User: @seu_usuario` no commit ou descrição do PR.

---

## 2. Condutas Proibidas e Fluxo Administrativo

```mermaid
flowchart TD
    Incident["Ocorrência Detectada no GitHub ou Discord"]
    Incident --> Type{"Categoria da Ocorrência"}
    Type -->|"Pedido de Suporte ou Instalação"| S1["Encerramento Imediato de Issue/PR<br/>ou Remoção da Mensagem (AS-IS)"]
    Type -->|"PR de Código com Falha em CI / Emojis"| S2["Bloqueio Automatizado pelo PR Bot<br/>com Apontamento para Correção"]
    Type -->|"Links de Pirataria (.pak / Binários / Chaves)"| S3["Exclusão Imediata + Banimento Permanente<br/>no GitHub e Discord"]
    Type -->|"Tentativa de Venda ou Uso Comercial"| S4["Banimento Permanente + Registro<br/>de Violação de Licença"]
```

| Violação | Severidade | Ação Administrativa |
| :--- | :---: | :--- |
| Solicitar suporte técnico, auxílio de instalação de emulador ou compilação pessoal | Média | Encerramento imediato da Issue/PR ou remoção da mensagem sob cláusula *AS-IS*. |
| Submeter PR de código com falha em `npm test`, segredos expostos ou emojis | Alta | Marcação automática pelo PR Bot (`bot/needs-attention`) até adequação. |
| Compartilhar links para download de clientes completos, `.pak`, `.dll` originais ou chaves privadas | Crítica | Remoção imediata e banimento permanente de todos os canais oficiais. |
| Vender acesso, licenciar comercialmente ou monetizar instâncias da engine | Crítica | Banimento permanente e revogação dos direitos de pesquisa previstos na licença. |
