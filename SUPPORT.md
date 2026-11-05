# Política de Suporte e Escopo do Projeto — AION WEB ENGINE

<p align="center">
  <a href="./SUPPORT.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Padrão" /></a>
  <a href="./docs/en/SUPPORT.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Suporte_T%C3%A9cnico-NENHUM_SUPORTE_CONCEDIDO-dc2626?style=flat-square" alt="Nenhum Suporte" />
  <img src="https://img.shields.io/badge/Fornecimento-COMO_%C3%89_(AS--IS)-f59e0b?style=flat-square" alt="Como É" />
  <img src="https://img.shields.io/badge/Finalidade-Pesquisa_e_Estudo_T%C3%A9cnico-0ea5e9?style=flat-square" alt="Pesquisa" />
  <a href="https://discord.gg/Sjdrsg3gcb"><img src="https://img.shields.io/badge/Discord-Acesso_Restrito_por_PR-5865F2?style=flat-square&logo=discord&logoColor=white" alt="Discord" /></a>
</p>

> [!CAUTION]
> **DECLARAÇÃO OFICIAL: NENHUM SUPORTE OU AJUDA TÉCNICA SERÁ CONCEDIDA**  
> O **AION WEB ENGINE** é disponibilizado estritamente **"COMO É" (*AS-IS*)**, exclusivamente para **testes, preservação digital e estudos técnicos de engenharia**.  
> **A equipe responsável pelo projeto NÃO fornece suporte técnico para emuladores particulares, clientes customizados, códigos binários ou infraestruturas externas.**

---

## 1. Fluxo de Triagem de Solicitações no Repositório

```mermaid
flowchart LR
    User["Usuário / Desenvolvedor"] --> Ask{"Qual é o objetivo<br/>do seu contato?"}
    Ask -->|"Pedir ajuda para instalar, configurar<br/>emulador, cliente ou túnel"| Close1["FECHADO IMEDIATAMENTE<br/>Nenhum suporte é concedido (AS-IS)"]
    Ask -->|"Pedir arquivos .pak, .dll<br/>ou cliente do jogo"| Close2["BANIMENTO IMEDIATO<br/>Violação da Política BYOC / Direitos Autorais"]
    Ask -->|"Pedir adaptação do Port<br/>para emulador particular"| Close3["REJEITADO<br/>O Port é a Referência de Arquitetura"]
    Ask -->|"Submeter Pull Request testado (100%)<br/>preservando arquitetura oficial"| Review["AUDITORIA TÉCNICA<br/>Avaliação pelo Mantenedor + Liberação no Discord"]
```

---

## 2. O Que NÃO Recebe Suporte (Sem Exceções)

A equipe responsável pelo AION WEB ENGINE:
1. **Não fornece suporte para emuladores de terceiros:** Dúvidas sobre configuração de Java, GameServer, LoginServer ou banco de dados MySQL de emuladores particulares não serão respondidas.
2. **Não fornece suporte para clientes customizados:** Não prestamos auxílio para edições particulares de executáveis, modificações em shaders ou empacotamento de pacotes PAK.
3. **Não corrige bugs específicos de emuladores de usuários:** Se uma falha ocorrer apenas em uma implementação particular de servidor, cabe ao desenvolvedor do servidor adaptá-lo ao contrato do Web Port.
4. **Não ajuda a desenvolver emuladores ou clientes particulares:** O projeto foca exclusivamente no runtime de portabilidade web.
5. **Não se responsabiliza pela compatibilidade de implementações externas:** Cada usuário é responsável por verificar e adaptar seu ambiente ao contrato de interoperabilidade.
6. **Não garante que o projeto funcione com qualquer cliente ou emulador:** O fornecimento é experimental e educacional.
7. **Não distribui arquivos protegidos por direitos autorais:** O modelo oficial é estritamente **BYOC (Bring Your Own Client)**.

---

## 3. Documentação de Autoatendimento para Pesquisadores

Toda a arquitetura e os guias técnicos estão documentados para consulta pública e estudo autônomo:

| Tema de Estudo | Português Brasil (Padrão) | English (Opcional) |
| :--- | :---: | :---: |
| **Arquitetura do Motor e Runtime Web** | [`docs/architecture/ARCHITECTURE.md`](./docs/architecture/ARCHITECTURE.md) | [`docs/en/development/ARCHITECTURE.md`](./docs/en/development/ARCHITECTURE.md) |
| **Guia de Instalação e Configuração** | [`docs/installation/INSTALLATION.md`](./docs/installation/INSTALLATION.md) | [`docs/en/installation/INSTALLATION.md`](./docs/en/installation/INSTALLATION.md) |
| **Variáveis de Ambiente (`.env.example`)** | [`docs/installation/CONFIGURATION.md`](./docs/installation/CONFIGURATION.md) | [`docs/en/installation/CONFIGURATION.md`](./docs/en/installation/CONFIGURATION.md) |
| **Contrato de Compatibilidade com Emuladores** | [`docs/reverse-engineering/EMULATOR_COMPATIBILITY.md`](./docs/reverse-engineering/EMULATOR_COMPATIBILITY.md) | — |
| **Integração com Website Existente e Cloudflare** | [`docs/integration/EXISTING_WEBSITE.md`](./docs/integration/EXISTING_WEBSITE.md) | — |
| **Regras Explícitas de Contribuição e PR** | [`CONTRIBUTING.md`](./CONTRIBUTING.md) | [`docs/en/CONTRIBUTING.md`](./docs/en/CONTRIBUTING.md) |

---

## 4. Comunidade no Discord e Regra de Desbloqueio

O servidor oficial no Discord (**[https://discord.gg/Sjdrsg3gcb](https://discord.gg/Sjdrsg3gcb)**) **não é um canal de suporte ao usuário final**. Todos os canais de bate-papo permanecem bloqueados em modo somente leitura até que o colaborador tenha pelo menos **um Pull Request técnico real aprovado (*merged*)** neste repositório contendo `Discord-User: @seu_usuario` no commit.
