# Política de Suporte Técnico e Escopo — AION WEB ENGINE

Versão em inglês: [English version](Documentos-Ferramentas-Utilidades/documentacao/en/SUPPORT.en.md)

> [!CAUTION]
> **DECLARAÇÃO OFICIAL: NENHUM SUPORTE TÉCNICO INDIVIDUAL É FORNECIDO**  
> O projeto **AION WEB ENGINE / AION WEB PORT** é disponibilizado estritamente no estado em que se encontra (**"COMO ESTÁ" / *AS-IS***), sem garantias, exclusivamente para pesquisa de interoperabilidade técnica, compilação cruzada em WebAssembly e renderização gráfica em navegadores modernos.

---

## 1. Fluxo de Triagem de Solicitações

```mermaid
flowchart LR
    User["Usuário / Pesquisador"] --> Ask{"Natureza da Solicitação"}
    Ask -->|"Pedido de ajuda para instalar,<br/>configurar emulador, túneis ou .env"| Close1["ENCERRAMENTO IMEDIATO<br/>Zero suporte operacional prestado (AS-IS)"]
    Ask -->|"Solicitação de .pak, .dll<br/>ou binários proprietários do cliente"| Close2["BLOQUEIO / BANIMENTO<br/>Violação da política zero ativos no Git"]
    Ask -->|"Pull Request técnico com testes<br/>ou correção documental"| Review["REVISÃO AUTOMATIZADA<br/>CI Proporcional + Bot Revisor"]
```

---

## 2. Itens Fora de Escopo (Sem Exceções)

Não fornecemos suporte, atendimento individual ou troubleshooting para:
1. Instalação ou configuração local de Node.js, Rust, Emscripten, Cloudflare ou edição particular de `.env`.
2. Obtenção, montagem ou manutenção de clientes de jogo ou servidores emuladores de terceiros (BYOC restringe-se apenas ao desenvolvimento; em operação final apenas o Host retém o cliente e jogadores acessam via URL; `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`).
3. Erros locais de drivers WebGPU/WebGL2, firewalls domésticos ou incompatibilidades de forks externos.

---

## 3. Documentação Oficial para Autoatendimento Técnico

| Assunto | Português Brasil (Padrão) | English (Opcional) |
| :--- | :---: | :---: |
| **Índice Mestre da Documentação** | [`indice.md`](Documentos-Ferramentas-Utilidades/documentacao/indice.md) | [`indice.en.md`](Documentos-Ferramentas-Utilidades/documentacao/indice.en.md) |
| **Arquitetura do Sistema** | [`arquitetura.md`](Documentos-Ferramentas-Utilidades/documentacao/arquitetura.md) | [`arquitetura.en.md`](Documentos-Ferramentas-Utilidades/documentacao/arquitetura.en.md) |
| **Sistema de Build & Publicação** | [`sistema-build.md`](Documentos-Ferramentas-Utilidades/documentacao/sistema-build.md) | [`sistema-build.en.md`](Documentos-Ferramentas-Utilidades/documentacao/sistema-build.en.md) |
| **Instalação e Execução Standalone** | [`instalacao.md`](Documentos-Ferramentas-Utilidades/documentacao/instalacao.md) | [`instalacao.en.md`](Documentos-Ferramentas-Utilidades/documentacao/instalacao.en.md) |
| **Configuração `.env` e Rede** | [`configuracao.md`](Documentos-Ferramentas-Utilidades/documentacao/configuracao.md) | [`configuracao.en.md`](Documentos-Ferramentas-Utilidades/documentacao/configuracao.en.md) |
| **Desenvolvimento e Testes** | [`desenvolvimento-testes.md`](Documentos-Ferramentas-Utilidades/documentacao/desenvolvimento-testes.md) | [`desenvolvimento-testes.en.md`](Documentos-Ferramentas-Utilidades/documentacao/desenvolvimento-testes.en.md) |

---

## 4. Comunidade Discord e Regra Opcional de Desbloqueio

> [!IMPORTANT]
> O servidor oficial no Discord (**`https://discord.gg/Sjdrsg3gcb`**) **não é canal de suporte**. Os canais de bate-papo iniciam em modo somente leitura para novos membros. Colaboradores com contribuição aprovada e incorporada (*merged*) no repositório GitHub que desejem liberar escrita nos canais técnicos podem incluir `Discord-User: @seu_usuario` no commit ou Pull Request.
