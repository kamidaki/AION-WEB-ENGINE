# AION WEB PORT — AION WEB ENGINE

Runtime WebAssembly + WebGPU/WebGL2 para execucao 100% nativa do AION diretamente no navegador, acompanhado de orquestrador desktop portatil (`Aion Web Port.exe`) e gateway Host Node.js (`/ws/aion`) responsavel pelo gerenciamento isolado de sessoes para cada navegador remoto.

> [!CAUTION]
> **DIRETRIZ ABSOLUTA E INEGOCIAVEL:**  
> **"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"**

---

## 1. Identidade, Modelo Operacional e Fases do Projeto

- **Aplicacao Host:** **AION WEB PORT** (`Aion Web Port.exe`, servidor Host Node.js, painel administrativo `/admin`, firewall GeoIP/WAF, gerenciamento multi-sessao `SessionManager` e proxy binario `/ws/aion`).
- **Engine no Navegador:** **AION WEB ENGINE** (`engine-wasm/` compilada via Emscripten para `public/wasm/aion_cryengine.wasm` + RAL WebGPU/WebGL2 + Web Audio API).
- **BYOC Apenas Durante o Desenvolvimento:** O modelo *Bring Your Own Client* (BYOC) aplica-se **apenas durante o desenvolvimento** (e garante zero ativos proprietarios versionados no repositorio Git). Em operacao, **somente o servidor HOST possui o CLIENT instalado**, enquanto todos os jogadores abrem exclusivamente a **URL no navegador** para jogar, cabendo ao Host Web Port realizar todo o gerenciamento correto de sessoes de jogo para cada navegador remoto.
- **Compatibilidade Multi-Versao:** Arquitetura desacoplada de versao usando adaptadores de perfil (`Classic 5.0` como base principal de compatibilidade, extensivel para `4.8` e outras builds).

### As 4 Macro-Fases do Projeto

1. **Fase 1:** Fazer a portabilidade web funcionar 100%.
2. **Fase 2:** Modificar para que so o HOST precise do CLIENT.
3. **Fase 3:** Garantir que o jogador final so precisara acessar a URL para jogar.
4. **Fase 4:** Garantir que o web port esteja funcionando normalmente como MMORPG, igual era no CryEngine Windows, so que 100% no navegador (com o Host Web Port gerenciando todas as sessoes de jogo para cada navegador remoto).

---

## 2. Estrutura do Projeto

| Diretorio / Arquivo | Responsabilidade Real |
| :--- | :--- |
| `engine-wasm/` | Nucleo C/C++ da CryEngine compilado para WebAssembly (`CrySystem/CryPak`, `Cry3DEngine`, `CryAnimation`, `CryPhysics`, `CryEntitySystem`, `CryFont/FreeType2`, `CryInput`, `CrySoundSystem`, `Lua 4.1`, `AionXmlAion`, `AionNetAion`) |
| `public/` | Cliente Web executado no navegador do jogador: `AionScene`, `VisibilityCuller`, `WorldStreamingManager`, `GraphicsProfileManager`, `ShaderVariantManager`, `AnimationController`, `VfxParticleSystem`, `LoadingScreenManager`, `CryEngineWasmClient`, backends `WebGPUBackend` / `WebGL2Backend`, `CryUiRenderer`, `AionProtocolClient`, `WebCompatibilityAdapter`, `EngineProfileRegistry`, `AssetCache`, painel `/admin` |
| `server/` | Host Gateway HTTP/WS (`server.js`), proxy binario `/ws/aion` (`AionWsTcpProxy.js`), servico VFS/CFGs/videos do Host (`ClientVfsService.js`), gerenciamento de sessoes remotas e fila (`SessionManager.js`), seguranca (`SecurityShield.js`, `GeoIPService.js`), perfil de cliente (`ClientProfileDetector.js`) e `GitHubUpdater.js` |
| `launcher/` | Orquestrador desktop do Host em Rust (`eframe/egui`) que gerencia o servidor Node.js, limites de recursos Win32 JobObject, firewall, configuracoes `.env` e webhooks Discord |
| `scripts/` | Build WASM (`build_wasm.bat`) e empacotamento de release (`build_release.js`, `publish_release.js`) |
| `DOC/` | Auditoria forense completa da engine, comparativo de codigo CryEngine C++ vs. WASM e Plano Diretor ate 100% jogavel na Web |
| `docs/` | Documentacao tecnica modular, guias operacionais, compatibilidade e matriz de validacao |
| `tests/` | Suites automatizadas Node.js (`npm test`) |

---

## 3. Inicio Rapido (Ambiente de Desenvolvimento / Host)

```powershell
# 1. Copie e configure as variaveis de ambiente no Host (inclua AION_CLIENT_PATH no Host)
Copy-Item .env.example .env

# 2. Inicie o Host Web Port + proxy /ws/aion
npm start

# Ou abra diretamente o controlador desktop do Host:
# ".\Aion Web Port.exe"
```

---

## 4. Documentacao Canonica

- [Auditoria Completa & Plano Diretor 100% Web (`DOC/`)](DOC/README.md)
- [Arquitetura Tecnica](docs/architecture.md)
- [Decisoes Arquiteturais](docs/architecture-decisions.md)
- [Guia de Instalacao](docs/installation/INSTALLATION.md)
- [Configuracao (.env)](docs/installation/CONFIGURATION.md)
- [Plataforma Browser](docs/browser-platform.md)
- [Backends WebGPU / WebGL2](docs/rendering-backends.md)
- [Compatibilidade do Cliente AION](docs/aion-client-compatibility.md)
- [Auditoria dos Fontes CryEngine](docs/cryengine-source-audit.md)
- [Auditoria de `version.dll`](docs/reverse-engineering/VERSION_DLL.md)
- [Compatibilidade de Emuladores](docs/reverse-engineering/EMULATOR_COMPATIBILITY.md)
- [Sistema de Build e WASM](docs/build-system.md)
- [Matriz de Validacao](docs/validation-matrix.md)
- [Roadmap de Evolucao](docs/migration-roadmap.md)
- [Debito Tecnico](docs/technical-debt.md)
