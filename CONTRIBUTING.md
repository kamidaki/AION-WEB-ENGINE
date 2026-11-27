# Guia de Contribuicao e Fluxo Proporcional de Pull Request — AION WEB ENGINE

<p align="center">
  <a href="./CONTRIBUTING.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Padrao" /></a>
  <a href="./docs/en/CONTRIBUTING.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Pull_Requests-Fluxo_Proporcional_%26_Bot_Auto--Review-0ea5e9?style=flat-square&logo=github&logoColor=white" alt="Fluxo Proporcional" />
  <img src="https://img.shields.io/badge/Docs_Only-Via_R%C3%A1pida_Autom%C3%A1tica-10b981?style=flat-square&logo=markdown&logoColor=white" alt="Via Rapida Docs" />
  <img src="https://img.shields.io/badge/Visual-Zero_Emojis_%26_Zero_ASCII_Art-ef4444?style=flat-square" alt="Zero Emojis & Zero ASCII" />
</p>

> [!TIP]
> **CONTRIBUICOES SIMPLES E VIA RAPIDA (`docs-only`):**  
> Voce pode abrir Pull Requests simples livremente — inclusive para corrigir uma unica palavra, ajustar formatacao ou atualizar qualquer arquivo `.md` (`README.md`, `docs/`, `DOC/`).  
> Em PRs de documentacao (`docs-only`), **nenhum build pesado de Node.js, C++/WASM ou Rust e exigido**: o Bot Revisor executa apenas checagens instantaneas de higiene, aplica as labels correspondentes e **aprova automaticamente** o Pull Request!

> [!CAUTION]
> **DIRETRIZES ESTRUTURAIS DO PROJETO:**  
> 1. **"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"** — Toda a execucao grafica e de engine ocorre 100% no navegador (WebAssembly + WebGPU/WebGL2).  
> 2. **BYOC Apenas no Desenvolvimento:** O uso de *Bring Your Own Client* (BYOC) existe apenas durante o desenvolvimento (mantendo zero ativos proprietarios no Git). O roadmap oficial segue 4 fases: (1) fazer a portabilidade web funcionar 100%; (2) modificar para que so o HOST precise do CLIENT; (3) garantir que o jogador final so precisara acessar a URL para jogar; (4) garantir funcionamento completo de MMORPG 100% no navegador com gerenciamento de sessoes pelo Host Web Port.  
> 3. **Fornecimento AS-IS:** O projeto e disponibilizado para pesquisa e interoperabilidade (consulte [`SUPPORT.md`](./SUPPORT.md)).

---

## 1. Fluxo Automatico de Revisao e Aprovacao por Bot

```mermaid
sequenceDiagram
    autonumber
    actor Dev as Colaborador
    participant GH as GitHub (Pull Request)
    participant Checks as Verificacoes Proporcionais
    participant Bot as PR Bot Revisor

    Dev->>GH: Abre Pull Request (simples / docs-only ou codigo)
    GH->>Checks: Classifica arquivos alterados automaticamente
    alt PR apenas de Documentacao (.md / imagens de docs)
        Checks-->>Bot: Via Rapida (dispensa npm test e cargo build)
        Bot->>GH: Padroniza titulo (se necessario), rotula e APROVA automaticamente
    else PR altera Codigo (engine-wasm, public, server, launcher)
        Checks->>Checks: Executa apenas os testes do escopo afetado
        Checks-->>Bot: Relatorio de sintaxe, seguranca e CI proporcional
        Bot->>GH: Publica revisao tecnica e APROVA automaticamente se passou
    end
```

---

## 2. Regras Proporcionais de Contribuicao

| # | Diretriz | Escopo de Aplicacao |
| :---: | :--- | :--- |
| **01** | **Validacao Proporcional ao Escopo** | PRs de texto/documentacao usam a Via Rapida (`docs-only`) sem exigir testes locais. PRs que alteram codigo JS/WASM acionam `npm test`; PRs em `launcher/` acionam `cargo build`. |
| **02** | **O Port e a Referencia de Arquitetura** | Emuladores externos adaptam-se ao contrato do **AION WEB PORT / AION WEB ENGINE**, mantendo a execucao 100% no navegador. |
| **03** | **Idioma Padrao em Portugues (PT-BR)** | Descricoes, documentacao principal e comentarios tecnicos utilizam Portugues do Brasil. |
| **04** | **Escopo Limpo e Objetivo** | Prefira alteracoes focadas no problema ou melhoria proposta, podendo usar `/autofix` nos comentarios do PR para normalizar espacos/EOF automaticamente. |
| **05** | **Zero Caminhos Pessoais e Zero Segredos** | Nao inclua tokens, chaves privadas ou caminhos locais pessoais no codigo operacional; use variaveis em `.env.example`. |
| **06** | **Zero Emojis e Zero Arte ASCII** | Evite emojis e blocos de arte ASCII no codigo e na documentacao; utilize Markdown limpo e diagramas Mermaid. |
| **07** | **Zero Binarios Proprietarios no Git** | Nunca comite arquivos `.pak` do cliente base, `.dll` proprietarias ou `Aion.bin` no repositorio (unica excecao: `z_UI_WebPort.pak`). |

*(Opcional: caso participe do servidor Discord da comunidade e deseje vincular sua contribuicao, voce pode informar `Discord-User: @seu_usuario` na descricao do PR ou rodape do commit).*
