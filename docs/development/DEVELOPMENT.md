# Guia de Desenvolvimento — AION WEB PORT / AION WEB ENGINE

> [!NOTE]
> Este guia reflete a arquitetura 100% nativa em navegador (**AION WEB ENGINE** em CryEngine C/C++ WebAssembly + WebGPU/WebGL2). Para detalhes completos de toolchain e modulos nativos, consulte [build-system.md](../build-system.md) e [cryengine-source-audit.md](../cryengine-source-audit.md).
> - **Diretriz Permanente:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.
> - **BYOC Apenas Durante o Desenvolvimento:** O uso de BYOC (*Bring Your Own Client*) ocorre apenas durante o desenvolvimento (zero ativos proprietarios no Git). As 4 fases oficiais sao: `1 - Fazer a portabilidade web funcionar 100%`; `2 - Modificar para que só o HOST precise do CLIENT`; `3 - Garantir que o jogador final só precisará acessar a URL para jogar.`; `4 - Garantir que o web port esteja funcionando normalmente como mmorpg, igual era no cryengine windows, só que 100% no navegador`.

## 1. Estrutura Real do Repositorio

- `engine-wasm/`: runtime C/C++ WebAssembly (`AION WEB ENGINE`, Emscripten/Clang via `CMakeLists.txt` + PAL Web) gerando `public/wasm/aion_cryengine.wasm` e `aion_cryengine.js`.
- `public/`: cliente Web (`AION WEB PORT` — HTML, JS ESM, `js/wasm/CryEngineWasmClient.js`, `js/ral/WebGPUBackend.js`, `js/ral/WebGL2Backend.js`, `js/net/AionProtocolClient.js`, `js/net/WebCompatibilityAdapter.js`, `js/profiles/EngineProfileRegistry.js`, `js/ui/CryUiRenderer.js`, `js/audio/WebAudioSoundBridge.js`, `js/storage/AssetCache.js`, `js/scene/AionScene.js`).
- `server/`: Host Web Port Node.js HTTP/WS (`server.js`), proxy binario `/ws/aion` (`AionWsTcpProxy.js`), VFS e configs reais do cliente no Host (`ClientVfsService.js`), gerenciamento isolado de sessoes e fila (`SessionManager.js`, `SecurityShield.js`, `GeoIPService.js`), detector de perfil multi-versao (`ClientProfileDetector.js`) e `GitHubUpdater.js`.
- `launcher/`: orquestrador desktop (`Aion Web Port.exe`) em Rust (`eframe/egui`) para controle do servidor Host Node.js, firewall e `.env`.
- `tests/`: suite Node.js (`node --test --test-concurrency=1 tests` / `npm test`) e testes unitarios Rust (`cargo test --manifest-path launcher/Cargo.toml`).
- `docs/`: documentacao canonica reorientada baseada em evidencias.

## 2. Fontes Oficiais da Engine e Cliente de Referencia

1. **Codigos-fonte CryEngine C/C++:** `D:\AION CLASSIC 5.0 - EMULADOR\Ferramentas e Documentos\Códigos bin64`
2. **Cliente original somente leitura:** `D:\GameForge\aionclassic`

## 3. Comandos Principais

```powershell
# Recompilar CryEngine C/C++ para WebAssembly (Emscripten 7.0.1)
cmd /c scripts\build_wasm.bat

# Executar suite completa de testes Node.js
npm test

# Iniciar servidor web local (porta 3000 padrao, BYOC + /ws/aion)
npm start

# Extrair ativos de referencia offline (.pak -> .json/.png)
python server/PakExtractor.py
```

Para compilacao C/C++ -> WebAssembly com Emscripten/Clang, consulte o fluxo CMake + Ninja documentado em [build-system.md](../build-system.md).
