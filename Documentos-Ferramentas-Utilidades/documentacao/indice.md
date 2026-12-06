# Índice Mestre da Documentação Técnica — AION WEB ENGINE

Versão em inglês: [English version](./indice.en.md)

> [!IMPORTANT]
> **DIRETRIZ ARQUITETURAL PERMANENTE:**  
> `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.  
> Todo processamento de física, criptografia binária, decodificação DDS/XML/CGF/CAF/H32, áudio e renderização ocorre localmente no navegador do jogador em **WebAssembly + WebGPU/WebGL2**. O modelo BYOC aplica-se somente ao desenvolvimento; na operação final apenas o **Host Web Port** retém os arquivos do cliente enquanto os jogadores acessam exclusivamente pela URL.

---

## 1. As 4 Macro-Fases Oficiais e Estado Real (Release 1.2.9)

| Macro-Fase | Definição | Estado Real | Documentação Associada |
| :---: | :--- | :---: | :--- |
| **Fase 1** | Fazer a portabilidade web funcionar 100% | **Core Implementado / Paridade em Evolução** (Engine WASM + WebGPU/WebGL2 + Lobby + HUD base ativos; pendentes `Fly Gauge` real, sub-abas de Perfil, `font/`/XML completo, visibilidade condicional e auditoria integral de `Version.dll`) | [`arquitetura.md`](./arquitetura.md), [`backends-renderizacao.md`](./backends-renderizacao.md), [`auditoria-cryengine-rea.md`](./auditoria-cryengine-rea.md) |
| **Fase 2** | Modificar para que só o Host precise do Client | **Concluída** (`HOST_VFS_AUTHORITATIVE`, Range 206 + `ETag`, suporte EU `ENG` e `BRA`) | [`configuracao.md`](./configuracao.md), [`compatibilidade-clientes.md`](./compatibilidade-clientes.md) |
| **Fase 3** | Garantir que o jogador final só precisará acessar a URL para jogar | **Implementada no Desktop / Pendente Multiplataforma** (Service Worker `/sw.js`, OPFS/IndexedDB ativos no Desktop; pendentes gate pré-boot de compatibilidade, Discord Activity, `L10N/MOB` mobile e contêiner APK WebView) | [`plataforma-navegador.md`](./plataforma-navegador.md), [`integracao-web.md`](./integracao-web.md) |
| **Fase 4** | Garantir operação como MMORPG completo no navegador igual ao Windows | **Em Evolução Contínua** (Login/Game/Chat `:10241` e Domínios A–H operando; pendentes testes reais de combate em `Poeta`/`Inggison`, paridade de animações, configurações gráficas nativas, isolamento estrito de input e HUD mobile dedicada) | [`matriz-validacao.md`](./matriz-validacao.md), [`engenharia-reversa/compatibilidade-emulador.md`](./engenharia-reversa/compatibilidade-emulador.md) |

---

## 2. Catálogo Bilíngue Completo de Documentação

| Categoria | Documento Principal (PT-BR) | English Companion (Opcional) |
| :--- | :--- | :--- |
| **Visão Geral** | [`README.md`](../../README.md) | [`en/README.en.md`](./en/README.en.md) |
| **RoadMap Central de Evolução & Auditorias (01–12)** | [`RoadMap/03 — ROADMAP_DE_DESENVOLVIMENTO.md`](../RoadMap/03%20—%20ROADMAP_DE_DESENVOLVIMENTO.md) | [`RoadMap/01 — ESTADO_ATUAL_DO_PROJETO.md`](../RoadMap/01%20—%20ESTADO_ATUAL_DO_PROJETO.md) |
| **Arquitetura & Renderização** | [`arquitetura.md`](./arquitetura.md) | [`arquitetura.en.md`](./arquitetura.en.md) |
| **Sistema de Build & Publicação** | [`sistema-build.md`](./sistema-build.md) | [`sistema-build.en.md`](./sistema-build.en.md) |
| **Backends WebGPU / WebGL2 & Shaders** | [`backends-renderizacao.md`](./backends-renderizacao.md) | [`backends-renderizacao.en.md`](./backends-renderizacao.en.md) |
| **Plataforma Web & UI XML** | [`plataforma-navegador.md`](./plataforma-navegador.md) | [`plataforma-navegador.en.md`](./plataforma-navegador.en.md) |
| **Auditoria CryEngine & REA + Opcodes 5.0** | [`auditoria-cryengine-rea.md`](./auditoria-cryengine-rea.md) | [`auditoria-cryengine-rea.en.md`](./auditoria-cryengine-rea.en.md) |
| **Compatibilidade Multi-Cliente** | [`compatibilidade-clientes.md`](./compatibilidade-clientes.md) | [`compatibilidade-clientes.en.md`](./compatibilidade-clientes.en.md) |
| **Instalação & Execução Standalone** | [`instalacao.md`](./instalacao.md) | [`instalacao.en.md`](./instalacao.en.md) |
| **Configuração `.env` & Variáveis** | [`configuracao.md`](./configuracao.md) | [`configuracao.en.md`](./configuracao.en.md) |
| **Integração Cloudflare & Site Existente** | [`integracao-web.md`](./integracao-web.md) | [`integracao-web.en.md`](./integracao-web.en.md) |
| **Design System & Identidade Visual** | [`design-system.md`](./design-system.md) | [`design-system.en.md`](./design-system.en.md) |
| **Webhooks Discord & Telemetria** | [`webhooks-discord.md`](./webhooks-discord.md) | [`webhooks-discord.en.md`](./webhooks-discord.en.md) |
| **Matriz de Validação & Evidências** | [`matriz-validacao.md`](./matriz-validacao.md) | [`matriz-validacao.en.md`](./matriz-validacao.en.md) |
| **Desenvolvimento, Testes & Governança CI** | [`desenvolvimento-testes.md`](./desenvolvimento-testes.md) | [`desenvolvimento-testes.en.md`](./desenvolvimento-testes.en.md) |
| **Processo de Release** | [`processo-release.md`](./processo-release.md) | [`processo-release.en.md`](./processo-release.en.md) |
| **Pacote UI WebPort (`z_UI_WebPort.pak`)** | [`customizacao-ui.md`](./customizacao-ui.md) | [`customizacao-ui.en.md`](./customizacao-ui.en.md) |
| **Adaptador `Version.dll` (REA)** | [`engenharia-reversa/VERSION_DLL.md`](./engenharia-reversa/VERSION_DLL.md) | [`engenharia-reversa/VERSION_DLL.en.md`](./engenharia-reversa/VERSION_DLL.en.md) |
| **Compatibilidade com Emuladores Classic 5.0** | [`engenharia-reversa/compatibilidade-emulador.md`](./engenharia-reversa/compatibilidade-emulador.md) | [`engenharia-reversa/compatibilidade-emulador.en.md`](./engenharia-reversa/compatibilidade-emulador.en.md) |
| **Jurídico: Termos, Privacidade, Aviso e Discord** | [`juridico/TERMOS.md`](./juridico/TERMOS.md) / [`PRIVACIDADE.md`](./juridico/PRIVACIDADE.md) / [`AVISO_LEGAL.md`](./juridico/AVISO_LEGAL.md) / [`REGRAS_DISCORD.md`](./juridico/REGRAS_DISCORD.md) | [`juridico/TERMOS.en.md`](./juridico/TERMOS.en.md) / [`PRIVACIDADE.en.md`](./juridico/PRIVACIDADE.en.md) / [`AVISO_LEGAL.en.md`](./juridico/AVISO_LEGAL.en.md) / [`REGRAS_DISCORD.en.md`](./juridico/REGRAS_DISCORD.en.md) |
| **Governança de Raiz (`CODE_OF_CONDUCT`, `CONTRIBUTING`, `SECURITY`, `SUPPORT`)** | Arquivos na raiz do repositório | [`en/`](./en/README.en.md) |
