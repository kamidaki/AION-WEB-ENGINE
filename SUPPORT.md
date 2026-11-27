# Politica de Suporte e Escopo do Projeto — AION WEB PORT

<p align="center">
  <a href="./SUPPORT.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Padrao" /></a>
  <a href="./docs/en/SUPPORT.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Suporte_T%C3%A9cnico-NENHUM_SUPORTE_CONCEDIDO-dc2626?style=flat-square" alt="Nenhum Suporte" />
  <img src="https://img.shields.io/badge/Fornecimento-COMO_%C3%89_(AS--IS)-f59e0b?style=flat-square" alt="Como E" />
  <img src="https://img.shields.io/badge/Finalidade-Pesquisa_e_Estudo_T%C3%A9cnico-0ea5e9?style=flat-square" alt="Pesquisa" />
  <a href="https://discord.gg/Sjdrsg3gcb"><img src="https://img.shields.io/badge/Discord-Comunidade_T%C3%A9cnica-5865F2?style=flat-square&logo=discord&logoColor=white" alt="Discord" /></a>
</p>

> [!CAUTION]
> **DECLARACAO OFICIAL: NENHUM SUPORTE OU AJUDA TECNICA SERA CONCEDIDA**  
> O **AION WEB PORT** e a **AION WEB ENGINE** sao disponibilizados estritamente **"COMO E" (*AS-IS*)**, para **testes, preservacao digital e estudos tecnicos de engenharia**.  
> Diretriz absoluta de engenharia: **"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"**.

---

## 1. Fluxo de Triagem de Solicitacoes no Repositorio

```mermaid
flowchart LR
    User["Usuario / Colaborador"] --> Ask{"Qual e o objetivo<br/>do seu contato?"}
    Ask -->|"Pedir ajuda para instalar, configurar<br/>emulador, cliente ou tunel"| Close1["FECHADO IMEDIATAMENTE<br/>Nenhum suporte e concedido (AS-IS)"]
    Ask -->|"Pedir arquivos .pak, .dll<br/>ou cliente proprietario"| Close2["BLOQUEADO<br/>Zero distribuicao de ativos no Git"]
    Ask -->|"Pedir adaptacao do Port<br/>para emulador particular"| Close3["REJEITADO<br/>O Port e a Referencia de Arquitetura"]
    Ask -->|"Submeter Pull Request (docs-only ou codigo)<br/>validado pelo Bot Revisor"| Review["REVISAO AUTOMATICA PELO BOT<br/>Validacao proporcional e auto-aprovacao"]
```

---

## 2. O Que NAO Recebe Suporte (Sem Excecoes)

A equipe responsavel pelo AION WEB ENGINE:
1. **Nao fornece suporte para emuladores de terceiros:** Duvidas sobre configuracao de Java, GameServer, LoginServer ou banco de dados MySQL de emuladores particulares nao serao respondidas.
2. **Nao fornece suporte para clientes customizados:** Nao prestamos auxilio para edicoes particulares de executaveis, modificacoes em shaders ou empacotamento de pacotes PAK.
3. **Nao corrige bugs especificos de emuladores de usuarios:** Se uma falha ocorrer apenas em uma implementacao particular de servidor, cabe ao desenvolvedor do servidor adapta-lo ao contrato do Web Port.
4. **Nao ajuda a desenvolver emuladores ou clientes particulares:** O projeto foca exclusivamente no runtime de portabilidade 100% web.
5. **Nao distribui arquivos protegidos por direitos autorais no repositorio:** O modelo BYOC (*Bring Your Own Client*) e utilizado apenas durante o desenvolvimento; na operacao final do projeto (Fases 1 a 4), apenas o servidor HOST retem o cliente instalado enquanto os jogadores acessam diretamente via URL no navegador.

---

## 3. Documentacao de Autoatendimento para Pesquisadores

| Tema de Estudo | Portugues Brasil (Padrao) | English (Opcional) |
| :--- | :---: | :---: |
| **Auditoria Completa & Plano Diretor 100% Web** | [`DOC/README.md`](./DOC/README.md) | — |
| **Arquitetura do Motor e Runtime Web** | [`docs/architecture.md`](./docs/architecture.md) | [`docs/en/README.md`](./docs/en/README.md) |
| **Guia de Instalacao e Configuracao do Host** | [`docs/installation/INSTALLATION.md`](./docs/installation/INSTALLATION.md) | — |
| **Variaveis de Ambiente (`.env.example`)** | [`docs/installation/CONFIGURATION.md`](./docs/installation/CONFIGURATION.md) | — |
| **Contrato de Compatibilidade com Emuladores** | [`docs/reverse-engineering/EMULATOR_COMPATIBILITY.md`](./docs/reverse-engineering/EMULATOR_COMPATIBILITY.md) | — |
| **Integracao com Website Existente e Cloudflare** | [`docs/integration/EXISTING_WEBSITE.md`](./docs/integration/EXISTING_WEBSITE.md) | — |
| **Guia Proporcional de Contribuicao e PR** | [`CONTRIBUTING.md`](./CONTRIBUTING.md) | [`docs/en/CONTRIBUTING.md`](./docs/en/CONTRIBUTING.md) |
