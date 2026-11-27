# Código de Conduta da Comunidade Técnica — AION WEB ENGINE

<p align="center">
  <a href="./CODE_OF_CONDUCT.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Padrão" /></a>
  <a href="./docs/en/CODE_OF_CONDUCT.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Ambiente-Pesquisa_de_Engenharia-0ea5e9?style=flat-square&logo=github&logoColor=white" alt="Pesquisa" />
  <img src="https://img.shields.io/badge/Toler%C3%A2ncia_a_Pirataria-ZERO-ef4444?style=flat-square" alt="Zero Pirataria" />
  <img src="https://img.shields.io/badge/Suporte_T%C3%A9cnico-PROIBIDO_SOLICITAR-dc2626?style=flat-square" alt="Proibido Pedir Suporte" />
</p>

> [!IMPORTANT]
> **PROPÓSITO DESTE CÓDIGO DE CONDUTA:**  
> O **AION WEB ENGINE** é um ambiente estritamente técnico de estudo em engenharia de software, WebAssembly e WebGPU / WebGL 2.0. Este Código de Conduta aplica-se a todas as interações no GitHub (`Issues`, `Pull Requests`, `Commits`) e no servidor oficial do Discord (`https://discord.gg/Sjdrsg3gcb`).
> **Diretriz Permanente:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.

<p align="center">
  <img src="./assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. Diretrizes de Postura Técnica Esperada

1. **Validação Proporcional por Escopo:** Contribuições de código (`engine-wasm/`, `public/`, `server/`, `launcher/`) devem vir acompanhadas de validação objetiva (`npm test`). Contribuições simples de documentação (`docs-only`, incluindo correções ortográficas ou ajuste de uma única palavra) seguem via rápida (*Fast-Track*) com revisão automática do bot de Pull Requests, sem exigência de suítes de compilação.
2. **Respeito à Política de Zero Suporte (*AS-IS*):** Compreenda que os mantenedores não prestam consultoria nem auxílio de instalação ou configuração (consulte [`SUPPORT.md`](./SUPPORT.md)).
3. **Preservação do Padrão Visual e Linguístico:** Mantenha toda a documentação técnica limpa, em Português do Brasil, sem emojis e sem arte ASCII, utilizando diagramas Mermaid e alertas nativos do Markdown.
4. **Respeito à Regra Opcional de Acesso ao Discord:** Caso deseje desbloquear escrita nos canais técnicos do Discord após o merge de uma contribuição, informe opcionalmente `Discord-User: @seu_usuario` no commit ou PR.

---

## 2. Condutas Estritamente Proibidas e Sanções Aplicáveis

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc', 'primaryBorderColor': '#ef4444', 'lineColor': '#ef4444'}}}%%
flowchart TD
    Incident["Ocorrência Identificada no GitHub ou no Discord"]
    Incident --> Type{"Classificação da Violação"}
    Type -->|"Pedido de Suporte / Ajuda de Instalação"| S1["Fechamento Imediato da Issue/PR<br/>ou Remoção da Mensagem"]
    Type -->|"PR de Código Quebrando CI / Com Emojis"| S2["Solicitação Automática de Ajuste<br/>pelo Bot Revisor de PR"]
    Type -->|"Links de Pirataria (.pak / Binários / Chaves)"| S3["Exclusão Imediata + Banimento Permanente<br/>do GitHub e do Discord"]
    Type -->|"Tentativa de Venda ou Uso Comercial"| S4["Banimento Permanente + Registro<br/>de Violação de Licença"]
```

| Infração | Nível de Gravidade | Medida Administrativa |
| :--- | :---: | :--- |
| **Solicitar suporte técnico, ajuda para configurar emulador ou compilar o projeto** | ![Média](https://img.shields.io/badge/M%C3%89DIA-f59e0b?style=flat-square) | Fechamento sumário da *Issue* ou exclusão da mensagem por violação da cláusula *AS-IS*. |
| **Submeter Pull Request de código quebrando a suíte `npm test` ou inserindo segredos/emojis** | ![Alta](https://img.shields.io/badge/ALTA-f97316?style=flat-square) | Sinalização automática pelo Bot de PR (`bot/needs-attention`) até correção das validações. |
| **Publicar links para download de clientes completos, arquivos `.pak`, `.dll` originais ou chaves privadas** | ![Crítica](https://img.shields.io/badge/CR%C3%8DTICA-ef4444?style=flat-square) | Remoção imediata do conteúdo e banimento definitivo do GitHub e do Discord. |
| **Oferecer serviços pagos, venda de acesso, assinaturas ou uso comercial da engine** | ![Crítica](https://img.shields.io/badge/CR%C3%8DTICA-dc2626?style=flat-square) | Banimento definitivo e revogação imediata da licença de pesquisa. |
