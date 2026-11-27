# AION WEB PORT — AION WEB ENGINE

Runtime WebAssembly + WebGPU/WebGL2 para execucao nativa do cliente AION no navegador sem streaming de video remoto, acompanhado de orquestrador desktop portátil (`Aion Web Port.exe`) e gateway Node.js BYOC/WebSocket (`/ws/aion`).

---

## 1. Identidade e Arquitetura

- **Aplicacao:** **AION WEB PORT** (`Aion Web Port.exe`, servidor Node.js, painel administrativo `/admin`, firewall GeoIP/WAF e gateway `/ws/aion`)
- **Engine:** **AION WEB ENGINE** (`engine-wasm/` compilada via Emscripten para `public/wasm/aion_cryengine.wasm` + RAL WebGPU/WebGL2 + Web Audio API)
- **Modelo BYOC (Bring Your Own Client):** Zero ativos proprietarios distribuidos no repositorio. Arquivos `.pak`, `.cgf`, `.caf`, `.dds`, `.h32`, XML `0x80` e audios sao lidos diretamente da instalacao local do jogador via HTTP `Range 206` ou selecao local (`File.slice`) com cache em OPFS/IndexedDB.
- **Compatibilidade Multi-Versao:** Arquitetura desacoplada de versao usando adaptadores de perfil (`Classic 5.0` como primeira base de compatibilidade, extensivel para `4.8` e outras builds).

---

## 2. Estrutura do Projeto

| Diretorio / Arquivo | Responsabilidade Real |
| :--- | :--- |
| `engine-wasm/` | Nucleo C/C++ da CryEngine compilado para WebAssembly (`CrySystem/CryPak`, `Cry3DEngine`, `CryAnimation`, `CryPhysics`, `CryEntitySystem`, `CryFont/FreeType2`, `CryInput`, `CrySoundSystem`, `Lua 4.1`, `AionXmlAion`, `AionNetAion`) |
| `public/` | Cliente Web: `AionScene`, `VisibilityCuller`, `WorldStreamingManager`, `GraphicsProfileManager`, `ShaderVariantManager`, `AnimationController`, `VfxParticleSystem`, `LoadingScreenManager`, `CryEngineWasmClient`, backends `WebGPUBackend` / `WebGL2Backend`, `CryUiRenderer`, `AionProtocolClient`, `WebCompatibilityAdapter`, `EngineProfileRegistry`, `AssetCache`, painel `/admin` |
| `server/` | Gateway HTTP/WS (`server.js`), proxy binario `/ws/aion` (`AionWsTcpProxy.js`), VFS/CFGs/videos (`/api/vfs/client-configs`, `/api/byoc/video` em `ClientVfsService.js`), controle de sessao/fila (`SessionManager.js`), segurança (`SecurityShield.js`, `GeoIPService.js`), perfil de cliente (`ClientProfileDetector.js`) e `GitHubUpdater.js` |
| `launcher/` | Orquestrador desktop em Rust (`eframe/egui`) que gerencia o servidor Node.js, firewall, configuracoes `.env` e webhooks Discord |
| `scripts/` | Build WASM (`build_wasm.bat`) e empacotamento de release (`build_release.js`, `publish_release.js`) |
| `docs/` | Documentacao tecnica, auditorias de compatibilidade, guias e matriz de validacao |
| `tests/` | Suites automatizadas Node.js (`npm test`) |

---

## 3. Inicio Rapido

```powershell
# 1. Copie e configure as variaveis de ambiente (inclua AION_CLIENT_PATH)
Copy-Item .env.example .env

# 2. Inicie o servidor Web + proxy /ws/aion
npm start

# Ou abra diretamente o controlador desktop:
# ".\Aion Web Port.exe"
```

---

## 4. Documentacao Canonica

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
