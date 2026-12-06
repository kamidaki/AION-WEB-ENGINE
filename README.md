# AION WEB PORT — AION WEB ENGINE

Versão em inglês: [English version](Documentos-Ferramentas-Utilidades/documentacao/en/README.en.md)

<p align="center">
  <img src="Código Fonte - Aion Web Port/frontend/assets/icons/logo-512x512.png" alt="AION WEB ENGINE — LOST ACADEMY GROUP" width="180" />
</p>

<p align="center">
  <a href="Documentos-Ferramentas-Utilidades/documentacao/indice.md">Documentação Técnica (PT-BR)</a> |
  <a href="Documentos-Ferramentas-Utilidades/documentacao/indice.en.md">Documentation (EN)</a> |
  <a href="Documentos-Ferramentas-Utilidades/documentacao/arquitetura.md">Arquitetura</a> |
  <a href="Documentos-Ferramentas-Utilidades/documentacao/sistema-build.md">Build &amp; Publicação</a> |
  <a href="Documentos-Ferramentas-Utilidades/documentacao/matriz-validacao.md">Matriz de Validação</a> |
  <a href="https://aionlostacademy.com/">Portal Web</a>
</p>

> [!IMPORTANT]
> **DIRETRIZES ARQUITETURAIS INEGOCIÁVEIS:**
> 1. **Execução 100% Local no Navegador:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`. Toda renderização 3D (**WebGPU / WebGL 2.0**), física (**CryPhysics**), áudio (**Web Audio + ADPCM**), decodificação `.cgf`/`.chr`/`.caf`/`.cga`/`.dds`/`.h32`/XML e criptografia binária executam diretamente no navegador do jogador em **WebAssembly (`C++20`)**.
> 2. **BYOC Apenas em Desenvolvimento & As 4 Macro-Fases:**
>    - `1 - Fazer a portabilidade web funcionar 100%`
>    - `2 - Modificar para que só o HOST precise do CLIENT`
>    - `3 - Garantir que o jogador final só precisará acessar a URL para jogar.`
>    - `4 - Garantir que o web port esteja funcionando normalmente como mmorpg, igual era no cryengine windows, só que 100% no navegador`
> 3. **Zero Ativos Proprietários no Repositório Git:** Arquivos `.pak` originais, `.dll` nativas e executáveis proprietários (`Aion.bin`) jamais integram este repositório (única exceção de UI aberta: [`z_UI_WebPort.pak`](Documentos-Ferramentas-Utilidades/ferramentas/customizacao-ui/z_UI_WebPort.pak)).

---

**INTERFACE GRÁFICA DO GERENCIADOR E MONITOR (Só algumas):**

<p align="center">
  <img src="https://github.com/user-attachments/assets/7e2f0b12-700e-48f6-8359-f9bff2f90757" width="49%" />
  <img src="https://github.com/user-attachments/assets/e8a41a5b-2213-43d1-af41-af4be21ce672" width="49%" />
</p>

<p align="center">
  <img src="https://github.com/user-attachments/assets/4e40f151-dcae-4c6f-a867-adee10d1b712" width="49%" />
  <img src="https://github.com/user-attachments/assets/e4f33f69-b05e-4616-82c9-3bc00f1b6880" width="49%" />
</p>


**Evolução atual do Aion Web Engine dentro do Jogo:**

<p align="center">
  <img src="https://github.com/user-attachments/assets/1592f1e8-e1b5-4d17-a22f-a0cd61374bfc" width="49%" />
  <img src="https://github.com/user-attachments/assets/1592f1e8-e1b5-4d17-a22f-a0cd61374bfc" width="49%" />
</p>

<p align="center">
  <img src="https://github.com/user-attachments/assets/1592f1e8-e1b5-4d17-a22f-a0cd61374bfc" width="49%" />
  <img src="https://github.com/user-attachments/assets/1592f1e8-e1b5-4d17-a22f-a0cd61374bfc" width="49%" />
</p>

## 1. Identificação e Propósito do Projeto

O **AION WEB PORT — AION WEB ENGINE** (Release atual **`1.2.9`**, mantido pelo **Lost Academy Group** em [github.com/kamidaki/AION-WEB-ENGINE](https://github.com/kamidaki/AION-WEB-ENGINE)) é uma engenharia de portabilidade completa da arquitetura cliente **CryEngine 1 / Aion Classic 5.0** para navegadores modernos, acompanhada de um **Host Web Port Autoritativo** em Node.js e um **Controlador Desktop** nativo em Rust (`Aion Web Engine.exe`).

Enquanto o **Host Web Port** mantém somente leitura os pacotes `.pak` originais e gerencia sessões isoladas, fila FIFO, GeoIP, proteção WAF e proxy binário TCP/WebSocket, cada jogador remoto acessa exclusivamente uma URL padrão em navegador compatível com **WebGPU** ou **WebGL 2.0** — sem instalar clientes desktop ou baixar pacotes manuais.

---

## 2. Estado Real de Implementação (Escopo Verificado vs Pendências)

A tabela abaixo diferencia explicitamente o que está **comprovadamente concluído e testado**, o que está **parcialmente implementado**, o que permanece **pendente de paridade com o cliente nativo Windows** e o que é intencionalmente não suportado por arquitetura:

| Subsistema / Capacidade | Classificação Atual | Escopo Real Verificado, Parciais e Limitações Conhecidas |
| :--- | :---: | :--- |
| **Core WebAssembly (`CryEngine` C++20)** | **Implementado e Verificado** | Compilação Emscripten (`-O3 -flto -msimd128`, `MAXIMUM_MEMORY=2GB`, `374` exports em `exported_functions.json`) com `CryPhysics` (`99,97%` LOC, sem UB C++14 em `trimesh`/`cylindergeom` e `stepHover = 0.42f`), `CryAnimation` + `cryanimation_core_wasm`, `CryStaticModelAion`, `TerrainH32`, `DdsDecoder`, `AionXml*` (`0x80` e stream `0x81`), `ClientCatalogsAion` (`ACLG v2`), `PathAndSkillAion`, `CrySoundAion`, `CryFontAion`, `CryMovieAion` e `AionNet*`. |
| **Renderização WebGPU / WebGL 2.0 (RAL)** | **Implementado e Verificado** | `WebGPUBackend.js` e `WebGL2Backend.js` com mipmaps BCn `0..N`, cubemaps IBL, água Fresnel, terreno `Texture2DArray`, Skin SSS / Hair Kajiya-Kay, CSM 2 cascatas (`2048x2048` PCF 3x3), HDR `rgba16float` MSAA 4x + Dual-Kawase Bloom, GPU Skinning `64B`, SkyDome multicamada, Studio Portrait em fundo safira, índice VFS O(1) (`39–49 FPS` em Sanctum Gate `lc1a`) e evicção LRU de VRAM. |
| **Física 3D & Terreno Autêntico** | **Implementado (Validação Parcial em Combate/Voo)** | `PE_LIVING` (`60Hz`), `GEOM_TRIMESH` + OBB `bOriented=1`, streaming de colisão, filtro `NoDraw`, furos `.h32` (`STYPE_HOLE = 0x3Fu`), câmera spring-arm, `<VisArea>`/`<Portal>` e picking 3D ativos. Pendente auditoria completa ao vivo de transições de animação de combate, voo/planagem, teleporte e colisões em mapas hostis (`Poeta` / `Inggison`). |
| **Lobby Classic 5.0 (Login, EULA, Servidores, Santuário, Criação)** | **Implementado e Verificado** | Fluxo completo validado ao vivo (Splash/Loading com dicas `stringtable_tip.xml`, Login 3D, EULA, Seleção de Servidor, Santuário de 8 slots + exclusão, Criação `76B` em 3 passos). Pendente remoção de controles flutuantes externos de Configurações/Fullscreen em favor dos menus nativos. |
| **HUD In-World, UI XML Nativa & Janelas PAK** | **Parcialmente Implementado** | **Funciona:** Barra HP/MP/DP, retrato facial frontal via Studio Portrait, 3 quickbars com ícones `.dds` O(1), Target Frame + anel dourado/carmesim, Radar `NewMap` recortado (`lc1a` 639 m), Inventário `[I]` 9x3 + barras bloqueadas `Cube 1`, Perfil `[P]` aba `Info` (17 slots DDS + Studio Portrait 3D + Combat Talent), Skills `[K]`, Quests `[J]` + tracker, Mapa `[M]`, Menu `[O]`, Chat transparente e diálogos `0x81`. **Pendente / Parcial:** `Fly Gauge` real com marcadores e dados vivos de `SM_FLY_TIME` (anel atual é visual de zona segura), sub-abas completas do Perfil (`Stigma`, `Rank / Competition`, `Title`, `Account Information`, `Detailed Attributes`, `Equipment Sets`), interpretação completa de âncoras/escalas/fontes (`font/`) dos XMLs nativos, gerenciador unificado de visibilidade condicional da HUD e foco/isolamento completo de atalhos (`TAB`/`CTRL`/`ALT`/`SHIFT`/`F11`). |
| **Compatibilidade `Version.dll` (Clean-Room Web)** | **Parcialmente Implementado** | `WebCompatibilityAdapter.js` cobre 6 áreas de protocolo (Quna `0x11B`/`0x10B`, Global Trade split, Charge Skills 4 estágios, inventário, harpa/cabelo, roteamento multi-servidor). Pendente auditoria integral do código-fonte C++ completo da `Version.dll` do emulador e construção da matriz completa de equivalência função a função. |
| **Host Web Port, VFS URL-Only & Desktop Rust** | **Implementado e Verificado** | Gateway `backend/server.js` (HTTP Range `206` imutável, `ETag`/`304`, multi-sessão, fila, GeoIP, WAF, proxy `/ws/aion`), Service Worker `/sw.js`, cache OPFS/IndexedDB e executável `Compilação Final/Aion Web Engine.exe`. |
| **Multiplataforma (Desktop, Discord Activity, Mobile Browser, APK WebView)** | **Parcialmente Implementado / Pendente** | **Desktop Browser:** operacional (pendente gate explícito pré-carregamento de compatibilidade de navegador/APIs e fluxo guiado de Fullscreen `F11`). **Discord Activity:** pendente camada dedicada de integração, segurança e restrições de iframe. **Mobile Browser:** possui apenas `MobileControls.js` básico sobre UI desktop; pendente localização/pacote dedicado `L10N/MOB` com HUD touch nativa. **APK Android WebView:** pendente especificação e validação completa de contêiner fullscreen e ciclo de vida. |
| **Opcodes Secundários do GameServer** | **Em Expansão Contínua** | `93 SM_*` e `58 CM_*` críticos ativos (Login + Game + Domínios A–H) + `100%` ChatServer; pacotes auxiliares raros do catálogo total (`322 SM` / `211 CM`) permanecem fora do loop crítico e são ignorados sem falha. |
| **Streaming de Quadros / WebGL 1 Legado / `.exe` Extras** | **Não Suportado / Removido** | Removidos permanentemente `AionHostEngine.js`, `SceneServer.js`, `WebGL1Backend.js` e `aion_bridge.exe`. Qualquer envio de vídeo ou captura de tela do jogo como arquitetura de execução é proibido. |

---

## 3. Estrutura Oficial do Repositório

A raiz do repositório é mantida estritamente limpa, isolando código-fonte puro, publicação standalone pronta para execução e materiais auxiliares:

- **`Código Fonte - Aion Web Port/`** — Código-fonte exclusivo de desenvolvimento (zero binários finais compilados misturados, arquitetura modular em backend, frontend e engine C++20/WASM, zero monolitos > 1.000 linhas e zero ciclos):
  - `backend/` — Gateway modular HTTP/WebSocket organizado em fachada (`server.js`), `runtime/` (`ServerState`, `TelemetryCollector`, `NetworkBootstrap`), `http/` (`HttpHelpers`, `SecurityMiddleware`, `StaticFileServer`), `routes/` (`AuthSessionRoutes`, `SetupConfigRoutes`, `UpdateRoutes`, `VfsByocRoutes`, `AdminRoutes`), `session/` (`QueueManager`, `AdminSessionOps`), `vfs/` (`ClientConfigParsers`, `PakDirectoryScanner`), `updater/` (`UpdateTransfer`) e serviços centrais (`SessionManager.js`, `ClientVfsService.js`, `AionWsTcpProxy.js`, `SecurityShield.js`, `GeoIPService.js`, `ConfigManager.js`, `ClientProfileDetector.js`, `AppDataManager.js`, `Logger.js`, `GitHubUpdater.js`).
  - `frontend/` — Aplicação web modular ES6 (`index.html`, `sw.js`, `admin/{modules,styles}/`, `css/modules/`, `assets/`, `js/app.js` + `js/app/`, `js/ral/{shaders,webgpu,webgl2}/`, `js/scene/{subsystems,streaming}/`, `js/wasm/`, `js/net/protocol/`, `js/ui/{assets,pak,screens,hud,dialogs,mobile}/`, `js/audio/`, `js/storage/`, `js/config/`, `js/profiles/`, `js/security/`, `js/utils/`).
  - `engine/` — Núcleo C/C++ Emscripten modularizado (`CMakeLists.txt`, `cmake/` [5 módulos], `build_wasm.bat`, `exported_functions.json`, `pal/` e `56` módulos em `src/{core,graphics,animation,physics,data,media,net,exports}/`).
  - `launcher/` — Aplicativo Desktop em Rust (`Cargo.toml`, `build.rs`, `resource.rc`, `app_icon.ico`, `src/main.rs`).
  - `cloudflare/` — Edge Worker (`worker.js`), configuração (`cloudflared.yml`) e utilitário de túnel.
  - `build and publish.bat` — Pipeline oficial automatizado de compilação, teste e publicação em `Compilação Final/`.
  - `package.json` / `package-lock.json` — Manifestos Node.js do projeto fonte.
- **`Compilação Final/`** — Destino oficial e autossuficiente da aplicação compilada e pronta para execução standalone em host/produção (`Aion Web Engine.exe`, `backend/`, `frontend/` incluindo `frontend/wasm/aion_cryengine.wasm` e `.js`, `package.json`, `.env.example`, `.htaccess`, `release_manifest.json`, `SHA256SUMS` e dependências de produção `node_modules/`).
- **`Documentos-Ferramentas-Utilidades/`** — Documentação técnica bilíngue ([`documentacao/indice.md`](Documentos-Ferramentas-Utilidades/documentacao/indice.md)), diagramas ([`diagramas/`](Documentos-Ferramentas-Utilidades/diagramas/)), suíte de testes automatizados ([`testes/`](Documentos-Ferramentas-Utilidades/testes/)), ferramentas auxiliares ([`ferramentas/`](Documentos-Ferramentas-Utilidades/ferramentas/)), scripts de empacotamento/release ([`scripts/`](Documentos-Ferramentas-Utilidades/scripts/)) e relatórios de build ([`relatorios/`](Documentos-Ferramentas-Utilidades/relatorios/)).
- **Arquivos de Governança e Configuração na Raiz:** `.env` (ignorado pelo Git), `.env.example`, `.gitignore`, `CODE_OF_CONDUCT.md`, `CONTRIBUTING.md`, `LICENSE`, `README.md`, `SECURITY.md`, `SUPPORT.md` e diretório `.github/` para automações de CI/CD e revisão.

```mermaid
flowchart LR
    DEV["Código Fonte - Aion Web Port/<br/>(backend, frontend, engine, launcher)"] -->|"build and publish.bat"| VERIFY["Validação Integral<br/>(npm test + cargo test)"]
    VERIFY -->|"100% Aprovado"| DIST["Compilação Final/<br/>(Execução Standalone Autossuficiente)"]
    DOCS["Documentos-Ferramentas-Utilidades/<br/>(documentacao, testes, ferramentas, diagramas)"] -.->|"Suporta"| DEV
    VERIFY -->|"Relatório + Checksums"| DOCS
```

---

## 4. Arquitetura Ponta a Ponta e Fluxo de Rede

```mermaid
sequenceDiagram
    autonumber
    actor P as Jogador no Navegador
    participant SW as Service Worker
    participant GW as Host Web Port
    participant VFS as ClientVfsService
    participant Proxy as Proxy WSS /ws/aion
    participant Emu as Emulador Classic 5.0

    P->>GW: HTTPS GET / e runtime JS
    GW-->>P: Shell web e aion_cryengine.wasm
    P->>SW: Intercepta estaticos e encaminha /api e /ws ao Host
    P->>GW: GET /api/vfs/config e GET /api/byoc/pak via Range bytes
    GW->>VFS: Le fatias somente leitura em AION_CLIENT_PATH
    VFS-->>P: HTTP 206 Partial Content em cache OPFS ou IndexedDB
    P->>Proxy: WSS /ws/aion para login, game e chat
    Proxy->>Emu: Encaminhamento TCP binario por sessao
    Emu-->>P: Pacotes criptografados decodificados no WASM
```

---

## 5. Núcleo C++20 WebAssembly, Gráficos RAL, Física e Gameplay

- **Pipeline C++20 -> WASM:** Compilado por [`engine/build_wasm.bat`](Código%20Fonte%20-%20Aion%20Web%20Port/engine/build_wasm.bat) diretamente para `Compilação Final/frontend/wasm/` mantendo o diretório fonte livre de binários. Inclui sub-bibliotecas nativas `CryPhysics` (`99,97%` dos fontes C++), `CryAnimation` + `cryanimation_core_wasm` (TCB/B-Spline/Morphs), `CryStaticModel`, `CryScript` Lua 4.1, `zlib` e `FreeType`.
- **Renderização GPU Local (`WebGPUBackend.js` / `WebGL2Backend.js`):** Pipeline HDR `rgba16float` com MSAA 4x, **Dual-Kawase Bloom**, sombras em cascata CSM (`2048x2048` PCF 3x3), splatting de terreno `Texture2DArray`, furos `.h32` `0x3Fu`, `<VisArea>`/`<Portal>`, GPU Skinning `64B` e governança LRU de VRAM (`deleteBuffer`/`deleteTexture`).
- **UI XML, Cutscenes e Áudio Local:** Decodificação `0x80` e stream HTML `0x81` (`CrySystem.dll` `0xed3d8` auditado via REA -> `DialogHtmlEngine.js`), sequenciador in-engine `CryMovieAion` (`Hermite/TCB`, SLERP câmera, legendas UTF-16LE), `MusicSystem` dual-deck e decodificador MS/IMA ADPCM no WASM.
- **Compatibilidade Classic 5.0 sem DLLs Win32:** Funcionalidades legítimas originalmente injetadas por `Version.dll` operam encapsuladas em [`WebCompatibilityAdapter.js`](Código%20Fonte%20-%20Aion%20Web%20Port/frontend/js/net/WebCompatibilityAdapter.js) (detalhes em [`VERSION_DLL.md`](Documentos-Ferramentas-Utilidades/documentacao/engenharia-reversa/VERSION_DLL.md)).

---

## 6. Identidade Visual Unificada (Release `1.2.9`)

- **Marca e Executáveis Unificados:** O emblema oficial original e o conjunto de ícones/favicons (`logo-512x512.png`, `app_icon.ico`, `16px`–`256px`) são preservados integralmente e aplicados em [`Compilação Final/Aion Web Engine.exe`](Compilação%20Final/), tray icon, cabeçalho da janela Desktop (`AION WEB ENGINE / LOST ACADEMY GROUP`), favicons raiz e sub-rotas (`frontend/favicon.ico`, `assets/icons/*`) e cabeçalho do painel `/admin`.
- **Metadados PE Win32:** `CompanyName = "Lost Academy Group"`, `ProductName = "AION WEB ENGINE"`, `FileDescription = "AION WEB ENGINE — Desktop Control Center & Runtime Server"`, `ProductVersion = "1.2.9.0"` e `FileVersion = "1.2.9.0"`.
- **Padrão Gráfico Clean:** Dark Obsidian Glassmorphism (`#06090e` / `#0c121a` / `#162230` / `#00e5ff`), zero emojis Unicode e zero arte ASCII em todo o repositório.

---

## 7. Pipeline Oficial de Compilação, Publicação e Execução Standalone

### 7.1 Execução Direta pela Pasta `Compilação Final/`

1. Configure um arquivo `.env` a partir de `.env.example` definindo `AION_CLIENT_PATH`, `AION_SERVER_IP` e segredos aleatórios (`AION_ADMIN_SECRET`, `AION_SESSION_SECRET`).
2. Execute `Compilação Final\Aion Web Engine.exe` (Launcher Desktop) ou `node backend/server.js` dentro de `Compilação Final/`.
3. A pasta `Compilação Final/` é autossuficiente e não requer acesso a `Código Fonte - Aion Web Port/` ou `Documentos-Ferramentas-Utilidades/`.

### 7.2 Compilação e Publicação Completa a Partir do Código-Fonte

```powershell
# A partir de qualquer diretório dentro ou fora do repositório:
cmd /c "Código Fonte - Aion Web Port\build and publish.bat"
```

O script identifica automaticamente a raiz do repositório, valida pré-requisitos, instala dependências, compila WASM + Rust, executa `npm test` e `cargo test`, interrompe imediatamente em caso de erro sem corromper builds antigos, limpa e publica `Compilação Final/`, empacota artefatos e hashes SHA-256 em `Documentos-Ferramentas-Utilidades/pacotes/` e grava o relatório técnico da compilação em `Documentos-Ferramentas-Utilidades/relatorios/`.

---

## 8. Testes Automatizados e Auditoria Estática

```powershell
# Suíte completa Node.js + WASM + governança + auditoria estática
npm --prefix "Código Fonte - Aion Web Port" test

# Testes unitários do Launcher Desktop Rust
cargo test --manifest-path "Código Fonte - Aion Web Port\launcher\Cargo.toml"

# Auditoria estática isolada (caminhos fixos, IPs hardcoded e chaves duplicadas no .env)
node -e "import('./Código Fonte - Aion Web Port/backend/ConfigManager.js').then(m => console.log(m.ConfigManager.runAutomatedAudit('.')))"
```

---

## 9. Mapa Completo de Documentação

Toda a especificação detalhada do projeto é mantida de forma centralizada e bilíngue (PT-BR padrão com par EN opcional) em [`Documentos-Ferramentas-Utilidades/documentacao/indice.md`](Documentos-Ferramentas-Utilidades/documentacao/indice.md):

- **Arquitetura, Renderização & Plataforma:** [`arquitetura.md`](Documentos-Ferramentas-Utilidades/documentacao/arquitetura.md) | [`backends-renderizacao.md`](Documentos-Ferramentas-Utilidades/documentacao/backends-renderizacao.md) | [`plataforma-navegador.md`](Documentos-Ferramentas-Utilidades/documentacao/plataforma-navegador.md)
- **Build, Instalação & Configuração:** [`sistema-build.md`](Documentos-Ferramentas-Utilidades/documentacao/sistema-build.md) | [`instalacao.md`](Documentos-Ferramentas-Utilidades/documentacao/instalacao.md) | [`configuracao.md`](Documentos-Ferramentas-Utilidades/documentacao/configuracao.md) | [`integracao-web.md`](Documentos-Ferramentas-Utilidades/documentacao/integracao-web.md)
- **Engenharia Reversa REA, CryEngine & Emulador:** [`auditoria-cryengine-rea.md`](Documentos-Ferramentas-Utilidades/documentacao/auditoria-cryengine-rea.md) | [`engenharia-reversa/VERSION_DLL.md`](Documentos-Ferramentas-Utilidades/documentacao/engenharia-reversa/VERSION_DLL.md) | [`engenharia-reversa/compatibilidade-emulador.md`](Documentos-Ferramentas-Utilidades/documentacao/engenharia-reversa/compatibilidade-emulador.md)
- **Qualidade, Design, Release & UI Custom:** [`matriz-validacao.md`](Documentos-Ferramentas-Utilidades/documentacao/matriz-validacao.md) | [`desenvolvimento-testes.md`](Documentos-Ferramentas-Utilidades/documentacao/desenvolvimento-testes.md) | [`design-system.md`](Documentos-Ferramentas-Utilidades/documentacao/design-system.md) | [`webhooks-discord.md`](Documentos-Ferramentas-Utilidades/documentacao/webhooks-discord.md) | [`processo-release.md`](Documentos-Ferramentas-Utilidades/documentacao/processo-release.md) | [`customizacao-ui.md`](Documentos-Ferramentas-Utilidades/documentacao/customizacao-ui.md)
- **Governança & Conformidade:** [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) | [`CONTRIBUTING.md`](CONTRIBUTING.md) | [`SECURITY.md`](SECURITY.md) | [`SUPPORT.md`](SUPPORT.md) | [`TERMOS.md`](Documentos-Ferramentas-Utilidades/documentacao/juridico/TERMOS.md) | [`PRIVACIDADE.md`](Documentos-Ferramentas-Utilidades/documentacao/juridico/PRIVACIDADE.md) | [`AVISO_LEGAL.md`](Documentos-Ferramentas-Utilidades/documentacao/juridico/AVISO_LEGAL.md)

---

## 10. Política de Uso (*AS-IS*), Suporte e Licença

- **Suporte Técnico:** Projeto de pesquisa experimental fornecido rigorosamente **como está (*AS-IS*)** e sem suporte individual ([`SUPPORT.md`](SUPPORT.md)).
- **Uso Comercial Estritamente Proibido:** Uso exclusivamente educacional e de interoperabilidade *clean-room*, sem distribuição de arquivos protegidos de terceiros ([`TERMOS.md`](Documentos-Ferramentas-Utilidades/documentacao/juridico/TERMOS.md)).
- **Licença:** Distribuído sob os termos de [`LICENSE`](LICENSE).
