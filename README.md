# Aion Web Engine — Lost Academy Group | Open Source

Versão em inglês: [English version](Documentos-Ferramentas-Utilidades/documentacao/en/README.en.md)

<p align="center">
  <img src="Código Fonte - Aion Web Port/frontend/assets/icons/logo-512x512.png" alt="AION WEB ENGINE — LOST ACADEMY GROUP" width="180" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Aion_Classic-5.0_(Alvo_Inicial)-0ea5e9?style=for-the-badge" alt="Aion Classic 5.0" />
  <img src="https://img.shields.io/badge/Runtime-WebAssembly_C++20_%2B_WebGPU-3b82f6?style=for-the-badge" alt="WebAssembly + WebGPU" />
  <img src="https://img.shields.io/badge/Est%C3%A1gio-Desenvolvimento_Inicial_(%3C40%25)-f59e0b?style=for-the-badge" alt="Desenvolvimento Inicial" />
  <img src="https://img.shields.io/badge/Idioma_Obrigat%C3%B3rio-Portugu%C3%AAs_(PT--BR)-10b981?style=for-the-badge" alt="Português PT-BR" />
</p>

<p align="center">
  <a href="Documentos-Ferramentas-Utilidades/documentacao/indice.md">Documentação Técnica (PT-BR)</a> |
  <a href="Documentos-Ferramentas-Utilidades/documentacao/indice.en.md">Documentation (EN)</a> |
  <a href="Documentos-Ferramentas-Utilidades/documentacao/arquitetura.md">Arquitetura</a> |
  <a href="Documentos-Ferramentas-Utilidades/documentacao/sistema-build.md">Build &amp; Publicação</a> |
  <a href="Documentos-Ferramentas-Utilidades/documentacao/matriz-validacao.md">Matriz de Validação</a> |
  <a href="https://discord.gg/Sjdrsg3gcb">Discord Oficial (PT-BR)</a> |
  <a href="https://aionlostacademy.com/">Portal Web</a>
</p>

> [!WARNING]
> **ESTADO ATUAL DO DESENVOLVIMENTO (< 40% DA VISÃO FINAL):**
> Este projeto encontra-se em **estágio inicial de desenvolvimento**, não tendo alcançado sequer **40%** do escopo previsto para sua versão final. Este repositório público não representa um produto finalizado: seu objetivo é apresentar o projeto à comunidade, compartilhar o progresso técnico atual com transparência e convidar desenvolvedores alinhados à proposta para colaborar na sua evolução.

> [!IMPORTANT]
> **DIRETRIZES ARQUITETURAIS E LINHA DE DESENVOLVIMENTO INEGOCIÁVEIS:**
> 1. **Execução 100% Nativa no Navegador (Zero Streaming):** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`. Toda renderização 3D (**WebGPU / WebGL 2.0**), física (**CryPhysics**), áudio (**Web Audio + ADPCM**), decodificação `.cgf`/`.chr`/`.caf`/`.cga`/`.dds`/`.h32`/XML e criptografia de rede executam localmente no navegador via **WebAssembly (`C++20`)**.
> 2. **Alvo Inicial Exclusivo — Aion Classic 5.0:** O desenvolvimento atual baseia-se exclusivamente no **cliente e emulador [Aion Classic 5.0 EU — Lost Academy Group](https://forum.ragezone.com/threads/aion-classic-5-0-%E2%80%94-lost-academy-group-open-source.1278965/)**. A prioridade absoluta é consolidar uma base estável e jogável no Classic 5.0 antes de iniciar a adaptação modular para outras versões (Retail NA/EU e Classic EU na Fase 4).
> 3. **Zero Ativos Proprietários no Git:** Arquivos `.pak`, `.dll`, `Aion.bin`, `.lib`, `.pdb` ou `.env` reais jamais integram este repositório (zero exceções).
> 4. **Comunicação Exclusiva em Português-Brasil (PT-BR):** Todas as discussões técnicas, dúvidas de desenvolvimento, sugestões e alinhamento de contribuições ocorrem exclusivamente no servidor oficial do Discord ([`https://discord.gg/Sjdrsg3gcb`](https://discord.gg/Sjdrsg3gcb)), com **Português-Brasil (`PT-BR`) como idioma obrigatório**.

---

**Interface Gráfica do Gerenciador e Monitor (Host Desktop):**

<p align="center">
  <img src="https://github.com/user-attachments/assets/7e2f0b12-700e-48f6-8359-f9bff2f90757" width="49%" />
  <img src="https://github.com/user-attachments/assets/e8a41a5b-2213-43d1-af41-af4be21ce672" width="49%" />
</p>

<p align="center">
  <img src="https://github.com/user-attachments/assets/4e40f151-dcae-4c6f-a867-adee10d1b712" width="49%" />
  <img src="https://github.com/user-attachments/assets/e4f33f69-b05e-4616-82c9-3bc00f1b6880" width="49%" />
</p>

**Evolução Atual do Aion Web Engine Dentro do Jogo:**

<p align="center">
  <img src="https://github.com/user-attachments/assets/7aed773d-0038-4ea9-b064-baa8958865a4" width="49%" />
  <img src="https://github.com/user-attachments/assets/cb8ab976-d4e5-469a-8ed1-32119d36f856" width="49%" />
</p>

<p align="center">
  <img src="https://github.com/user-attachments/assets/067d625c-153d-4df1-9a40-a035ef13bb42" width="49%" />
  <img src="https://github.com/user-attachments/assets/e9811359-bee5-4efd-9ef1-d2ec6759e827" width="49%" />
</p>

---

## 1. Objetivo Principal e Ecossistema

O **Aion Web Engine** (Release técnica atual **`1.2.9`**, mantido em código aberto pelo **Lost Academy Group** em [github.com/kamidaki/AION-WEB-ENGINE](https://github.com/kamidaki/AION-WEB-ENGINE)) tem como objetivo permitir que **Aion** seja executado diretamente em navegadores modernos — desktop e mobile (Android e iOS) — sem exigir que o jogador baixe ou instale o cliente tradicional de Windows.

- **Projeto Irmão (Emulador):** [Aion Classic 5.0 EU — Lost Academy Group (Open Source)](https://forum.ragezone.com/threads/aion-classic-5-0-%E2%80%94-lost-academy-group-open-source.1278965/).
- **Plataformas Alvo:** Navegadores modernos em Windows, Linux, macOS, Android e iOS.
- **Aplicativos Mobile:**
  - **iOS:** Atualmente **não existem planos** para desenvolver um aplicativo dedicado para iOS (acesso planejado via navegador compatível).
  - **Android:** Duas frentes no roadmap: (1) **APK WebView** leve abrindo o Aion Web Engine hospedado publicamente; (2) **Engine Android Nativo (Opcional)** de longo prazo, fora das prioridades imediatas.

---

## 2. Roadmap Oficial de Desenvolvimento (5 Fases)

O desenvolvimento segue rigorosamente cinco fases sequenciais para evitar dispersão técnica antes de consolidar a base principal:

| Fase | Título Oficial | Escopo e Prioridade |
| :---: | :--- | :--- |
| **Fase 1** | **Primeira Versão Estável para Navegadores** | Tornar a engine estável e jogável em navegadores desktop e mobile sobre o **Aion Classic 5.0**, inicialmente utilizando o modelo BYOC (*Bring Your Own Client*) em desenvolvimento. |
| **Fase 2** | **Centralização do Client no HOST** | Garantir que os arquivos originais do cliente permaneçam exclusivamente no **HOST** (`HOST_VFS_AUTHORITATIVE=true`), entregando fatias sob demanda aos navegadores sem que o jogador precise baixar ou instalar o cliente completo localmente. |
| **Fase 3** | **Aplicativo Android WebView** | Desenvolver e publicar um APK Android leve (`Código Fonte - Aion Web Port/android-webview/`) que se conecta diretamente ao Aion Web Engine hospedado publicamente via WebView acelerado por hardware. |
| **Fase 4** | **Compatibilidade com Múltiplas Versões** | Expandir a arquitetura modular de perfis para suportar **Aion Retail NA**, **Aion Retail EU** e **Aion Classic EU** somente após o núcleo Classic 5.0 estar estável e consolidado. |
| **Fase 5** | **Engine Android Nativo (Opcional)** | Estudo de longo prazo para portabilidade nativa completa para tecnologias Android independentes de WebView (opcional; não integra as prioridades imediatas). |

---

## 3. Por que o Aion Web Engine é Importante?

Além de levar o jogo ao navegador, a arquitetura propõe uma mudança estrutural na distribuição, operação, manutenção e proteção do ambiente:

1. **Redução da Exposição a Hacks e Cheats Tradicionais:** A maioria das ferramentas de trapaça foi projetada para injeção e manipulação direta do cliente nativo Windows; abandonar essa arquitetura inviabiliza grande parte dos métodos tradicionais (sem afirmar imunidade absoluta).
2. **Fim da Necessidade de Baixar o Client Completo:** Os recursos ficam sob controle do HOST e são carregados progressivamente conforme a necessidade, utilizando apenas cache local temporário/OPFS para desempenho.
3. **Atualizações Simplificadas:** Correções e evoluções são publicadas centralmente no HOST sem exigir novos instaladores ou launchers tradicionais em cada máquina.
4. **Infraestrutura Web Moderna e Proteção:** Compatibilidade nativa com Cloudflare, WAF, mitigação DDoS, regras de firewall, filtragem de tráfego e rate limiting por rota.
5. **Controle Centralizado de Acesso e Abusos:** Gestão unificada de sessões, limites por dispositivo, fila de espera FIFO, GeoIP, auditoria e prevenção de abusos.
6. **Maior Controle Sobre a Distribuição do Jogo:** O operador controla quais versões e recursos são disponibilizados às sessões conectadas.
7. **Acessibilidade Multiplataforma:** Execução potencial em Windows, Linux, macOS, Android e iOS via navegadores modernos compatíveis, sem manter um cliente nativo distinto por sistema operacional.
8. **Manutenção e Evolução Simplificadas:** Correções, monitoramento e melhorias alcançam todos os usuários instantaneamente pela infraestrutura central.

---

## 4. Estado Técnico Atual por Subsistema (Base Classic 5.0 — Release `1.2.9`)

A tabela abaixo resume o estágio real dos blocos técnicos já construídos na base atual (em evolução contínua dentro da etapa inicial `< 40%` da visão global):

| Subsistema | Classificação Atual | Resumo Técnico Verificado e Limitações Conhecidas |
| :--- | :---: | :--- |
| **Core WebAssembly (`CryEngine` C++20)** | **Base Ativa e Verificada** | Emscripten (`-O3 -flto -msimd128`, `MAXIMUM_MEMORY=2GB`, `374` exports) com `CryPhysics` (`99,97%` LOC), `CryAnimation` + remapeamento de ossos extras/slots rígidos (`16` slots), `CryStaticModelAion` (multi-mesh e winding espelhado corrigido), `TerrainH32`, `DdsDecoder`, `AionXml*` (`0x80`/`0x81`), `ClientCatalogsAion` (`ACLG v2`), `CrySoundAion` (MS/IMA ADPCM), `CryFontAion`, `CryMovieAion` e `AionNet*`. |
| **Renderização WebGPU / WebGL 2.0 (RAL) & VFX** | **Base Ativa e Verificada** | `WebGPUBackend.js` e `WebGL2Backend.js` com mipmaps BCn `0..N`, cubemaps IBL, água Fresnel, terreno `Texture2DArray`, CSM 2 cascatas (`2048x2048`), HDR `rgba16float` MSAA 4x + Dual-Kawase Bloom, GPU Skinning `64B`, pipeline global de personagens/NPCs com política BC1/DXT5 + `twoSided`, e sistema centralizado `VisualEffectsManager` (`world`, `object`, `entity`, `ui`). |
| **Arquitetura Declarativa XML UI & HUD Desktop/Mobile** | **Base Ativa e Verificada** | 6 definições XML reais (`frontend/ui/xml/`), validador de schema, herança `extends`, tokens, layout solver e reflow contínuo validado ao vivo em **12 resoluções** (7 Desktop `1280x720..3840x2160` + 5 Mobile Portrait/Landscape `360x640..915x412`), tooltips nativos com comparação ao vivo, inventário Drag & Drop, Target Info + anel rúnico, Quests pergaminho `[J]`, Menu `[O]` e HUD Mobile exclusiva. |
| **Host Web Port, VFS Range 206 & Segurança** | **Base Ativa e Endurecida** | Gateway modular `backend/server.js` (`HOST_VFS_AUTHORITATIVE`, HTTP Range `206`, `ETag`/`304`, multi-sessão FIFO, GeoIP, WAF, proxy `/ws/aion` com filtro no upgrade, proteção anti-CSRF/CORS em `/api/admin/*`, allowlist de configurações, CSPRNG no Launcher Rust `Aion Web Engine.exe`). |
| **Cobertura Completa MMORPG Classic 5.0** | **Em Desenvolvimento Contínuo (< 40%)** | `93 SM_*` e `58 CM_*` críticos ativos + `100%` ChatServer; permanecem em expansão contínua os demais opcodes secundários, instâncias completas, habilidades/cadeias avançadas, áudio completo de mapas, polimento visual de todas as zonas e build físico `.apk` / testes em hardware mobile real (Android & iOS Safari). |
| **Streaming de Vídeo / WebGL 1 Legado** | **Proibido / Não Suportado** | Qualquer arquitetura baseada em transmissão de vídeo/frames do cliente Windows ou WebGL 1 é permanentemente proibida. |

---

## 5. Estrutura Oficial do Repositório

```mermaid
flowchart LR
    DEV["Código Fonte - Aion Web Port/<br/>(backend, frontend, engine, launcher, cloudflare, android-webview)"] -->|"build and publish.bat"| VERIFY["Validação Integral<br/>(npm test + cargo test + auditoria)"]
    VERIFY -->|"100% Aprovado"| DIST["Compilação Final/<br/>(Execução Standalone Autossuficiente)"]
    DOCS["Documentos-Ferramentas-Utilidades/<br/>(documentacao, RoadMap, testes, ferramentas, diagramas)"] -.->|"Suporta"| DEV
    VERIFY -->|"Relatório + Checksums"| DOCS
```

- **`Código Fonte - Aion Web Port/`** — Código-fonte puro e modular (zero binários finais compilados misturados, zero arquivos > `1.000` linhas e zero dependências circulares):
  - `backend/` — Gateway HTTP/WebSocket (`server.js`, `runtime/`, `http/`, `routes/`, `session/`, `vfs/`, `updater/`, `ConfigManager.js`, `SessionManager.js`, `ClientVfsService.js`, `AionWsTcpProxy.js`, `SecurityShield.js`, `GeoIPService.js`, `GitHubUpdater.js`).
  - `frontend/` — Cliente Web modular ES6 (`index.html`, `sw.js`, `ui/xml/`, `css/modules/`, `admin/`, `js/{app,ral,wasm,scene,effects,net,ui,audio,storage,config,profiles,security,platform,utils}/`).
  - `engine/` — Núcleo C++20 Emscripten (`CMakeLists.txt`, `cmake/`, `exported_functions.json`, `pal/`, `src/{core,graphics,animation,physics,data,media,net,exports}/`).
  - `launcher/` — Aplicativo Desktop de gerenciamento e monitoramento em Rust (`Aion Web Engine.exe`).
  - `cloudflare/` — Edge Worker Shield (`worker.js`) e configuração de túnel (`cloudflared.yml`).
  - `android-webview/` — Projeto base Kotlin/Gradle para o APK Android WebView (Fase 3).
- **`Compilação Final/`** — Distribuição standalone pronta para execução direta em host (`Aion Web Engine.exe`, `backend/`, `frontend/` incluindo `frontend/wasm/aion_cryengine.wasm` e `.js`, `package.json`, `.env.example`, `release_manifest.json`, `SHA256SUMS` e `node_modules/` de produção).
- **`Documentos-Ferramentas-Utilidades/`** — Documentação técnica bilíngue ([`documentacao/indice.md`](Documentos-Ferramentas-Utilidades/documentacao/indice.md)), [`RoadMap/`](Documentos-Ferramentas-Utilidades/RoadMap/03%20%E2%80%94%20ROADMAP_DE_DESENVOLVIMENTO.md), diagramas, suíte de testes automatizados (`testes/`), ferramentas (`ferramentas/`), scripts de release (`scripts/`) e relatórios de build (`relatorios/`).

---

## 6. Execução, Build e Testes Automatizados

### 6.1 Execução Standalone (`Compilação Final/`)

1. Copie `.env.example` para `.env` (jamais versione `.env`) e configure `AION_CLIENT_PATH`, `AION_SERVER_IP` e chaves aleatórias seguras (`AION_ADMIN_SECRET`, `AION_SESSION_SECRET`).
2. Execute `Compilação Final\Aion Web Engine.exe` (Launcher Desktop) ou `node backend/server.js` dentro de `Compilação Final/`.

### 6.2 Build Completo e Validação a Partir do Código-Fonte

```powershell
# Compilação completa (WASM + Rust + staging + testes + Compilação Final)
cmd /c "Código Fonte - Aion Web Port\build and publish.bat"

# Suíte automatizada Node.js + WASM + segurança + modularidade
npm --prefix "Código Fonte - Aion Web Port" test

# Testes unitários do Launcher Desktop Rust
cargo test --manifest-path "Código Fonte - Aion Web Port\launcher\Cargo.toml"

# Auditoria estática de segurança e caminhos
node -e "import('./Código Fonte - Aion Web Port/backend/ConfigManager.js').then(m => console.log(m.ConfigManager.runAutomatedAudit('.')))"
```

---

## 7. Participação da Comunidade, Linha de Desenvolvimento e Política de PRs

> [!IMPORTANT]
> **OBRIGATORIEDADE DE SEGUIR A LINHA DE DESENVOLVIMENTO:**
> Pull Requests somente serão aceitos quando estiverem estritamente alinhados ao roadmap e à arquitetura oficial:
> - Foco prioritário no **Aion Classic 5.0** antes da Fase 4 (múltiplas versões).
> - Execução **100% nativa no navegador** (`WASM C++20 + WebGPU/WebGL2`, proibição absoluta de streaming).
> - Conformidade com os guardas automatizados de segurança, modularidade e testes (com **Via Rápida `docs-only`** para documentação e revisão/aprovação automática via Bot do GitHub).

- **Comunicação Exclusiva no Discord (PT-BR Obrigatório):** Todas as discussões de desenvolvimento, dúvidas técnicas, sugestões e contribuições ocorrem exclusivamente no servidor oficial do Discord ([`https://discord.gg/Sjdrsg3gcb`](https://discord.gg/Sjdrsg3gcb)). **O idioma obrigatório de comunicação é Português-Brasil (PT-BR).**
- **Pré-requisito de Participação:** Antes de ingressar nas discussões técnicas, explore o repositório, compreenda a estrutura do projeto e realize seus próprios testes iniciais.
- **Zero Suporte Individual (*AS-IS*):** Este projeto é distribuído no modelo *AS-IS* sem suporte individual de instalação ou configuração ([`SUPPORT.md`](SUPPORT.md)).

---

## 8. Mapa de Documentação e Governança

Consulte o índice completo bilíngue em [`Documentos-Ferramentas-Utilidades/documentacao/indice.md`](Documentos-Ferramentas-Utilidades/documentacao/indice.md) (ou [`indice.en.md`](Documentos-Ferramentas-Utilidades/documentacao/indice.en.md)):

- **Arquitetura, Renderização & Plataforma:** [`arquitetura.md`](Documentos-Ferramentas-Utilidades/documentacao/arquitetura.md) | [`backends-renderizacao.md`](Documentos-Ferramentas-Utilidades/documentacao/backends-renderizacao.md) | [`plataforma-navegador.md`](Documentos-Ferramentas-Utilidades/documentacao/plataforma-navegador.md)
- **Build, Instalação & Configuração:** [`sistema-build.md`](Documentos-Ferramentas-Utilidades/documentacao/sistema-build.md) | [`instalacao.md`](Documentos-Ferramentas-Utilidades/documentacao/instalacao.md) | [`configuracao.md`](Documentos-Ferramentas-Utilidades/documentacao/configuracao.md) | [`integracao-web.md`](Documentos-Ferramentas-Utilidades/documentacao/integracao-web.md)
- **Engenharia Reversa REA & Compatibilidade:** [`auditoria-cryengine-rea.md`](Documentos-Ferramentas-Utilidades/documentacao/auditoria-cryengine-rea.md) | [`compatibilidade-clientes.md`](Documentos-Ferramentas-Utilidades/documentacao/compatibilidade-clientes.md) | [`engenharia-reversa/VERSION_DLL.md`](Documentos-Ferramentas-Utilidades/documentacao/engenharia-reversa/VERSION_DLL.md) | [`engenharia-reversa/compatibilidade-emulador.md`](Documentos-Ferramentas-Utilidades/documentacao/engenharia-reversa/compatibilidade-emulador.md)
- **Qualidade, Testes, Design & Release:** [`matriz-validacao.md`](Documentos-Ferramentas-Utilidades/documentacao/matriz-validacao.md) | [`desenvolvimento-testes.md`](Documentos-Ferramentas-Utilidades/documentacao/desenvolvimento-testes.md) | [`design-system.md`](Documentos-Ferramentas-Utilidades/documentacao/design-system.md) | [`webhooks-discord.md`](Documentos-Ferramentas-Utilidades/documentacao/webhooks-discord.md) | [`processo-release.md`](Documentos-Ferramentas-Utilidades/documentacao/processo-release.md)
- **Governança, Segurança & Jurídico:** [`CONTRIBUTING.md`](CONTRIBUTING.md) | [`SECURITY.md`](SECURITY.md) | [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) | [`SUPPORT.md`](SUPPORT.md) | [`LICENSE`](LICENSE) | [`TERMOS.md`](Documentos-Ferramentas-Utilidades/documentacao/juridico/TERMOS.md) | [`PRIVACIDADE.md`](Documentos-Ferramentas-Utilidades/documentacao/juridico/PRIVACIDADE.md) | [`AVISO_LEGAL.md`](Documentos-Ferramentas-Utilidades/documentacao/juridico/AVISO_LEGAL.md) | [`REGRAS_DISCORD.md`](Documentos-Ferramentas-Utilidades/documentacao/juridico/REGRAS_DISCORD.md)
