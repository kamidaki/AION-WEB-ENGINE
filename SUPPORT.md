# Política de Suporte Técnico e Comunicação — AION WEB ENGINE

Versão em inglês: [English version](Documentos-Ferramentas-Utilidades/documentacao/en/SUPPORT.en.md)

> [!CAUTION]
> **DECLARAÇÃO OFICIAL: NENHUM SUPORTE TÉCNICO INDIVIDUAL É FORNECIDO**
> O projeto **AION WEB ENGINE** (Lost Academy Group) está em estágio inicial de desenvolvimento (< 40% da visão final) e é disponibilizado estritamente no estado em que se encontra (**"COMO ESTÁ" / *AS-IS***), sem garantias, para pesquisa de interoperabilidade técnica, WebAssembly e renderização nativa em navegadores modernos.

---

## 1. Fluxo de Triagem de Solicitações

```mermaid
flowchart LR
    User["Usuário / Desenvolvedor"] --> Ask{"Natureza da Solicitação"}
    Ask -->|"Pedido de ajuda para instalar,<br/>configurar emulador, túneis ou .env"| Close1["ENCERRAMENTO IMEDIATO<br/>Zero suporte operacional prestado (AS-IS)"]
    Ask -->|"Solicitação de .pak, .dll<br/>ou binários proprietários do cliente"| Close2["BLOQUEIO / BANIMENTO<br/>Violação da política zero ativos no Git"]
    Ask -->|"Discussão técnica de desenvolvimento<br/>após testes próprios"| Discord["DISCORD OFICIAL (PT-BR OBRIGATÓRIO)<br/>https://discord.gg/Sjdrsg3gcb"]
    Ask -->|"Pull Request alinhado ao RoadMap<br/>ou melhoria documental"| Review["REVISÃO AUTOMATIZADA<br/>CI Proporcional + Bot Revisor"]
```

---

## 2. Itens Fora de Escopo (Sem Exceções)

Não fornecemos suporte, atendimento individual ou troubleshooting em fóruns (como RageZone), GitHub Issues ou Discord para:
1. Instalação ou configuração local de Node.js, Rust, Emscripten, Cloudflare, Android Studio ou edição particular de `.env`.
2. Obtenção, montagem ou manutenção de clientes de jogo ou servidores emuladores de terceiros (BYOC aplica-se apenas à Fase 1/desenvolvimento; na Fase 2 o cliente permanece exclusivamente no HOST; `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`).
3. Erros locais de drivers WebGPU/WebGL2, firewalls domésticos ou incompatibilidades de forks externos.

---

## 3. Documentação Oficial para Autoatendimento Técnico

| Assunto | Português-Brasil (Padrão) | English Companion |
| :--- | :---: | :---: |
| **Índice Mestre da Documentação** | [`indice.md`](Documentos-Ferramentas-Utilidades/documentacao/indice.md) | [`indice.en.md`](Documentos-Ferramentas-Utilidades/documentacao/indice.en.md) |
| **Arquitetura do Sistema** | [`arquitetura.md`](Documentos-Ferramentas-Utilidades/documentacao/arquitetura.md) | [`arquitetura.en.md`](Documentos-Ferramentas-Utilidades/documentacao/arquitetura.en.md) |
| **Sistema de Build & Publicação** | [`sistema-build.md`](Documentos-Ferramentas-Utilidades/documentacao/sistema-build.md) | [`sistema-build.en.md`](Documentos-Ferramentas-Utilidades/documentacao/sistema-build.en.md) |
| **Instalação e Execução Standalone** | [`instalacao.md`](Documentos-Ferramentas-Utilidades/documentacao/instalacao.md) | [`instalacao.en.md`](Documentos-Ferramentas-Utilidades/documentacao/instalacao.en.md) |
| **Configuração `.env` e Rede** | [`configuracao.md`](Documentos-Ferramentas-Utilidades/documentacao/configuracao.md) | [`configuracao.en.md`](Documentos-Ferramentas-Utilidades/documentacao/configuracao.en.md) |
| **Desenvolvimento, Testes & CI** | [`desenvolvimento-testes.md`](Documentos-Ferramentas-Utilidades/documentacao/desenvolvimento-testes.md) | [`desenvolvimento-testes.en.md`](Documentos-Ferramentas-Utilidades/documentacao/desenvolvimento-testes.en.md) |

---

## 4. Participação na Comunidade Discord (PT-BR Obrigatório)

> [!IMPORTANT]
> Todas as discussões sobre desenvolvimento, dúvidas técnicas de engenharia, sugestões e alinhamento de contribuições acontecem exclusivamente no servidor oficial do Discord (**`https://discord.gg/Sjdrsg3gcb`**).
> - **Idioma Obrigatório:** **Português-Brasil (`PT-BR`)** — regra organizacional obrigatória para todos os participantes e colaboradores.
> - **Estudo Prévio:** Espera-se que interessados explorem o repositório, entendam a estrutura do projeto e executem testes iniciais por conta própria antes de participar das discussões de desenvolvimento.
> - **Acesso aos Canais Técnicos:** Os canais iniciam em modo somente leitura para novos membros; colaboradores com PR aprovado e incorporado (*merged*) no GitHub podem incluir `Discord-User: @seu_usuario` no commit ou PR para liberar escrita nos canais técnicos.
