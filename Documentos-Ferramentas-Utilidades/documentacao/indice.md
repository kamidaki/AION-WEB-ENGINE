# Índice Mestre da Documentação Técnica — AION WEB ENGINE

Versão em inglês: [English version](./indice.en.md)

> [!IMPORTANT]
> **DIRETRIZ ARQUITETURAL E ESTÁGIO DO PROJETO:**
> `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.
> O **Aion Web Engine** encontra-se em **estágio inicial de desenvolvimento (< 40% da visão final)**, com foco prioritário no **cliente e emulador Aion Classic 5.0**. Todo processamento de física, criptografia binária, decodificação DDS/XML/CGF/CAF/H32, áudio e renderização ocorre localmente no navegador do jogador em **WebAssembly (`C++20`) + WebGPU / WebGL 2.0**.

---

## 1. Roadmap Oficial de Desenvolvimento (5 Fases)

| Fase | Título Oficial | Escopo & Estado Atual | Documentação Associada |
| :---: | :--- | :--- | :--- |
| **Fase 1** | **Primeira Versão Estável para Navegadores** | **Em Desenvolvimento Ativo (< 40% da visão final)** — Núcleo WASM C++20, WebGPU/WebGL2, XML UI responsiva (12 resoluções Desktop/Mobile), efeitos centralizados e pipeline global de personagens/NPCs já ativos sobre o Aion Classic 5.0 (BYOC em dev); cobertura integral de gameplay MMORPG em evolução contínua. | [`arquitetura.md`](./arquitetura.md), [`backends-renderizacao.md`](./backends-renderizacao.md), [`plataforma-navegador.md`](./plataforma-navegador.md) |
| **Fase 2** | **Centralização do Client no HOST** | **Base Implementada e Endurecida** — `HOST_VFS_AUTHORITATIVE=true`, HTTP Range `206` imutável + `ETag`/`304`, `/sw.js` (`v1.4.0`) + OPFS/IndexedDB, permitindo acesso via URL sem download completo do cliente pelos jogadores. | [`configuracao.md`](./configuracao.md), [`compatibilidade-clientes.md`](./compatibilidade-clientes.md), [`integracao-web.md`](./integracao-web.md) |
| **Fase 3** | **Aplicativo Android WebView** | **Contêiner Base Criado / Build Físico Pendente** — Projeto Kotlin/Gradle em `Código Fonte - Aion Web Port/android-webview/` com bridge bidirecional e HUD mobile dedicada (`L10N/MOB`); empacotamento `.apk` físico e validação em aparelhos reais pendentes. Sem planos de app nativo para iOS. | [`plataforma-navegador.md`](./plataforma-navegador.md), [`android-webview/README.md`](../../Código%20Fonte%20-%20Aion%20Web%20Port/android-webview/README.md) |
| **Fase 4** | **Compatibilidade com Múltiplas Versões** | **Planejada (Após Estabilizar Classic 5.0)** — Expansão modular de perfis para **Aion Retail NA**, **Aion Retail EU** e **Aion Classic EU** sem comprometer o núcleo Classic 5.0. | [`compatibilidade-clientes.md`](./compatibilidade-clientes.md) |
| **Fase 5** | **Engine Android Nativo (Opcional)** | **Opcional / Longo Prazo** — Portabilidade nativa independente de WebView; não integra as prioridades atuais. | [`RoadMap/08 — ARQUITETURA_MULTIPLATAFORMA.md`](../RoadMap/08%20—%20ARQUITETURA_MULTIPLATAFORMA.md) |

---

## 2. Catálogo Bilíngue Completo de Documentação

| Categoria | Documento Principal (PT-BR) | English Companion |
| :--- | :--- | :--- |
| **Visão Geral** | [`README.md`](../../README.md) | [`en/README.en.md`](./en/README.en.md) |
| **RoadMap Central de Evolução & Auditorias (01–12)** | [`RoadMap/03 — ROADMAP_DE_DESENVOLVIMENTO.md`](../RoadMap/03%20—%20ROADMAP_DE_DESENVOLVIMENTO.md) | [`RoadMap/01 — ESTADO_ATUAL_DO_PROJETO.md`](../RoadMap/01%20—%20ESTADO_ATUAL_DO_PROJETO.md) |
| **Arquitetura & Renderização** | [`arquitetura.md`](./arquitetura.md) | [`arquitetura.en.md`](./arquitetura.en.md) |
| **Sistema de Build & Publicação** | [`sistema-build.md`](./sistema-build.md) | [`sistema-build.en.md`](./sistema-build.en.md) |
| **Backends WebGPU / WebGL2 & Shaders** | [`backends-renderizacao.md`](./backends-renderizacao.md) | [`backends-renderizacao.en.md`](./backends-renderizacao.en.md) |
| **Plataforma Web, XML UI & Mobile** | [`plataforma-navegador.md`](./plataforma-navegador.md) | [`plataforma-navegador.en.md`](./plataforma-navegador.en.md) |
| **Auditoria CryEngine & REA + Opcodes 5.0** | [`auditoria-cryengine-rea.md`](./auditoria-cryengine-rea.md) | [`auditoria-cryengine-rea.en.md`](./auditoria-cryengine-rea.en.md) |
| **Compatibilidade Multi-Versão & VFS** | [`compatibilidade-clientes.md`](./compatibilidade-clientes.md) | [`compatibilidade-clientes.en.md`](./compatibilidade-clientes.en.md) |
| **Instalação & Execução Standalone** | [`instalacao.md`](./instalacao.md) | [`instalacao.en.md`](./instalacao.en.md) |
| **Configuração `.env` & Variáveis** | [`configuracao.md`](./configuracao.md) | [`configuracao.en.md`](./configuracao.en.md) |
| **Integração Cloudflare & Site Existente** | [`integracao-web.md`](./integracao-web.md) | [`integracao-web.en.md`](./integracao-web.en.md) |
| **Design System & Identidade Visual** | [`design-system.md`](./design-system.md) | [`design-system.en.md`](./design-system.en.md) |
| **Webhooks Discord & Telemetria** | [`webhooks-discord.md`](./webhooks-discord.md) | [`webhooks-discord.en.md`](./webhooks-discord.en.md) |
| **Matriz de Validação & Evidências** | [`matriz-validacao.md`](./matriz-validacao.md) | [`matriz-validacao.en.md`](./matriz-validacao.en.md) |
| **Desenvolvimento, Testes & Governança CI** | [`desenvolvimento-testes.md`](./desenvolvimento-testes.md) | [`desenvolvimento-testes.en.md`](./desenvolvimento-testes.en.md) |
| **Processo de Release** | [`processo-release.md`](./processo-release.md) | [`processo-release.en.md`](./processo-release.en.md) |
| **Adaptador `Version.dll` (REA)** | [`engenharia-reversa/VERSION_DLL.md`](./engenharia-reversa/VERSION_DLL.md) | [`engenharia-reversa/VERSION_DLL.en.md`](./engenharia-reversa/VERSION_DLL.en.md) |
| **Compatibilidade com Emulador Classic 5.0** | [`engenharia-reversa/compatibilidade-emulador.md`](./engenharia-reversa/compatibilidade-emulador.md) | [`engenharia-reversa/compatibilidade-emulador.en.md`](./engenharia-reversa/compatibilidade-emulador.en.md) |
| **Jurídico: Termos, Privacidade, Aviso e Discord** | [`juridico/TERMOS.md`](./juridico/TERMOS.md) / [`PRIVACIDADE.md`](./juridico/PRIVACIDADE.md) / [`AVISO_LEGAL.md`](./juridico/AVISO_LEGAL.md) / [`REGRAS_DISCORD.md`](./juridico/REGRAS_DISCORD.md) | [`juridico/TERMOS.en.md`](./juridico/TERMOS.en.md) / [`PRIVACIDADE.en.md`](./juridico/PRIVACIDADE.en.md) / [`AVISO_LEGAL.en.md`](./juridico/AVISO_LEGAL.en.md) / [`REGRAS_DISCORD.en.md`](./juridico/REGRAS_DISCORD.en.md) |
| **Governança de Raiz (`CODE_OF_CONDUCT`, `CONTRIBUTING`, `SECURITY`, `SUPPORT`)** | Arquivos na raiz do repositório | [`en/`](./en/README.en.md) |
