# Código de Conduta da Comunidade Técnica — AION WEB ENGINE

Versão em inglês: [English version](Documentos-Ferramentas-Utilidades/documentacao/en/CODE_OF_CONDUCT.en.md)

> [!IMPORTANT]
> **FINALIDADE TÉCNICA, LINHA DE DESENVOLVIMENTO E IDIOMA OBRIGATÓRIO:**
> O **AION WEB ENGINE** (Lost Academy Group) é um projeto Open Source em estágio inicial (< 40% da visão final) dedicado à execução nativa de Aion em navegadores modernos (**WebAssembly C++20 + WebGPU / WebGL 2.0**). Este Código de Conduta rege todas as interações no GitHub (`Issues`, `Pull Requests`, `Commits`) e no servidor oficial do Discord ([`https://discord.gg/Sjdrsg3gcb`](https://discord.gg/Sjdrsg3gcb)).
> - **Idioma Obrigatório:** **Português-Brasil (`PT-BR`)** em todas as discussões de desenvolvimento no Discord.
> - **Diretriz Permanente:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.
> - **Foco Inicial:** Aion Classic 5.0 (Fases 1–3) antes de expandir para múltiplas versões (Fase 4).

<p align="center">
  <img src="Documentos-Ferramentas-Utilidades/diagramas/divider.svg" alt="Divisor Visual" width="100%" />
</p>

## 1. Padrões Técnicos e Comunitários Esperados

1. **Alinhamento à Linha de Desenvolvimento:** Contribuições e propostas devem respeitar as 5 fases oficiais do roadmap, o foco inicial no Aion Classic 5.0 e a arquitetura 100% browser-native sem streaming.
2. **Estudo Prévio Obrigatório:** Antes de ingressar nas discussões técnicas no Discord, explore o repositório, compreenda a organização dos módulos e realize seus próprios testes iniciais.
3. **Validação Proporcional por Escopo:** Contribuições de código em [`Código Fonte - Aion Web Port/`](Código%20Fonte%20-%20Aion%20Web%20Port/) ou [`Documentos-Ferramentas-Utilidades/testes/`](Documentos-Ferramentas-Utilidades/testes/) devem manter 100% de aprovação na suíte automatizada (`npm test` / `cargo test`) e auditoria estática (`ConfigManager.runAutomatedAudit()`). Alterações exclusivas de documentação seguem a via rápida (`docs-only`).
4. **Respeito à Política de Suporte Zero (*AS-IS*):** Mantenedores não prestam suporte técnico individual de instalação, configuração de emuladores ou solução de problemas locais.
5. **Integridade Visual e Documental:** Código, commits e documentação devem permanecer livres de emojis Unicode e arte ASCII, adotando alertas nativos do GitHub e diagramas Mermaid.
6. **Liberação Opcional no Discord:** Colaboradores interessados em liberar permissão de escrita nos canais técnicos do Discord após *merge* de PR podem incluir opcionalmente `Discord-User: @seu_usuario` no commit ou descrição do PR.

---

## 2. Condutas Proibidas e Fluxo Administrativo

```mermaid
flowchart TD
    Incident["Ocorrência Detectada no GitHub ou Discord"]
    Incident --> Type{"Categoria da Ocorrência"}
    Type -->|"Pedido de Suporte ou Instalação"| S1["Encerramento Imediato de Issue/PR<br/>ou Remoção da Mensagem (AS-IS)"]
    Type -->|"PR Fora da Linha de Desenvolvimento / CI Falho"| S2["Bloqueio Automatizado pelo PR Bot<br/>com Apontamento para Adequação"]
    Type -->|"Links de Pirataria (.pak / Binários / Chaves)"| S3["Exclusão Imediata + Banimento Permanente<br/>no GitHub e Discord"]
    Type -->|"Tentativa de Venda ou Uso Comercial"| S4["Banimento Permanente + Registro<br/>de Violação de Licença"]
```

| Violação | Severidade | Ação Administrativa |
| :--- | :---: | :--- |
| Solicitar suporte técnico individual, auxílio de instalação de emulador ou compilação pessoal | Média | Encerramento imediato da Issue/PR ou remoção da mensagem sob cláusula *AS-IS*. |
| Descumprir a regra de idioma obrigatório (`PT-BR`) no Discord oficial | Média | Orientação inicial ou remoção da mensagem para manter a organização dos canais técnicos. |
| Submeter PR de código fora da linha de desenvolvimento, falhando em `npm test`, com segredos expostos ou emojis | Alta | Marcação automática pelo PR Bot (`bot/needs-attention`) até adequação. |
| Compartilhar links para download de clientes completos, `.pak`, `.dll` originais ou chaves privadas | Crítica | Remoção imediata e banimento permanente de todos os canais oficiais. |
| Vender acesso, licenciar comercialmente ou monetizar instâncias da engine | Crítica | Banimento permanente e revogação dos direitos de pesquisa previstos na licença. |
