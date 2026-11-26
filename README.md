# AION Classic 5.0 Browser Port

> [!IMPORTANT]
> **Reorientacao Arquitetural Ativa:** O objetivo deste projeto e executar o cliente **AION Classic 5.0** diretamente no navegador do jogador utilizando **C/C++ da CryEngine compilado para WebAssembly (Emscripten/Clang)**, renderizacao nativa via **WebGPU** (com fallback em **WebGL2**), armazenamento local em **IndexedDB/CacheStorage**, **Web Audio API** e rede via **WebSockets**.  
> **O modo legado `LIVE_GAME` (streaming de frames JPEG capturados de `Aion.bin` em servidor Windows) foi formalmente classificado como `OBSOLETO` e proibido como arquitetura final.**

---

## Estado Real do Projeto (Classificacao Baseada em Evidencias)

| Componente | Classificacao | Evidencia Tecnica |
| :--- | :--- | :--- |
| Documentacao e auditoria tecnica reorientada | `IMPLEMENTADO` | Auditoria integral de `D:\AION CLASSIC - BROWSER PORT`, `Códigos bin64` e `D:\GameForge\aionclassic` registrada em `docs/` |
| Camada WebGPU / WebGL2 no navegador (`public/js/ral/`) | `IMPLEMENTADO` (Primitivas 3D + BC/RGBA8) / `PARCIAL` (Renderer completo CryEngine) | `WebGPUBackend.js`, `WebGL2Backend.js` e `RAL.js` (`createRawTexture`) renderizam malhas 3D WASM (layout 32B) + texturas BC1/BC2/BC3/S3TC/RGBA8 nativas em WebGPU e WebGL2 |
| Armazenamento e cache local (`public/js/storage/AssetCache.js`) | `IMPLEMENTADO` (Streaming CD-only + Cache OPFS/IndexedDB) | `AssetCache.js` armazena Central Directory e fatias `.pak` em OPFS/IndexedDB e `CryEngineWasmClient.js` monta streams `File.slice()` / HTTP `Range 206` multi-GB sob demanda (`< 6,0 MB` na inicializacao de `22` PAKs / `2.744` entradas incl. fontes, audio, UI XML `0x80`, materiais e strings) |
| UI Web / Controles / Cursores (`public/js/ui/`, `public/assets/cursors/`) | `PARCIAL` (`ui.pak` `0x80` + HUD Fase 5 ativos) | `CursorManager.js` (68+ cursores `.png`), `MobileControls.js`, `#wasm-hud-phase4`, `#wasm-hud-phase5` + `AionGameUiOverlay.js` (`ui_login.xml`, `ui_serverselect.xml`, `ui_select.xml`, `ui_game.xml` decodificados de `ui.pak`), `Daeva [Lv.50]` via FreeType 2 operacionais; inventario/skills/quests completos seguem pendentes |
| Sessao, Fila e Seguranca HTTP/WS (`server/SessionManager.js`, `SecurityShield.js`, `AionWsTcpProxy.js`) | `IMPLEMENTADO` | Validado em `npm test` (controle de sessoes, fila, rate-limit, GeoIP, `.wasm` MIME, `Cache-Control: no-cache` + `ETag`, allowlist BYOC `22` PAKs e proxy binario WS<->TCP `/ws/aion` para `:2106`/`:7777`) |
| Leitor de arquivos `.pak` AION (`server/PakExtractor.py`) | `IMPLEMENTADO` | Le entradas ZIP com signatures `0xaf b4 ...` e tabela XOR de 32 bytes (`AION_XOR_TABLE`) sobre arquivos reais do cliente 5.0 |
| Runtime CryEngine C++ compilado para WebAssembly (`engine-wasm/`) | `IMPLEMENTADO` (Fases 1–5: `CrySystem/zlib`, `Cry3DEngine`, `CryAnimation`, `CryPhysics`, `CryEntitySystem`, `CryFont`/FreeType 2, `CryInput`, `CrySoundSystem`, `CryScriptSystem`/Lua 4.1, `AionXmlAion`, `AionNetAion`) / `PARCIAL` (`Game.dll` combate/quests, `CryMovie`) | Emscripten `7.0.1` compila `cryphysics_wasm`, `cryanimation_wasm`, `cryentity_wasm`, `freetype2_wasm`, `lua41_wasm`, `zlib`, `Cry3DEngine` e `13` modulos Web PAL/bridge em `public/wasm/aion_cryengine.wasm` (`1.554.228` B) |
| Backend WebGPU conectado a CryEngine WASM (`CryEngineWasmClient.js`, `AionScene.js`, `AionProtocolClient.js`, `WebAudioSoundBridge.js`) | `IMPLEMENTADO` (Terreno `.h32`, personagem animado `.cgf`/`.caf`, `brush.lst`, `CryPhysics`, FreeType 2, `IInput`, `Web Audio API`, `Lua 4.1`, XML `0x80`, `materials.xml` e replicacao 3D) | Validado em Chromium real via WebGPU e WebGL2: `22` PAKs (`2.744` entradas), `5` slots `CrySkinFull` (`105` ossos), `XML 0x80` + `materials.xml` (`26` entradas no boot), placa `Daeva [Lv.50]`, `CryInput` + raycast `CryPhysics`, audio Web Audio, Lua 4.1 e entidade remota via E2E `/ws/aion` |
| Reconstrucao de gameplay/rede (`Game.dll` / protocolo 5.0) no navegador | `IMPLEMENTADO` (Rede Login `:2106` + Game `:7777` + Replicacao `CIDGenerator`) / `PARCIAL` (Combate, inventario e `ScriptDLL64.dll` quests) | `AionNetAion.cpp` + `AionProtocolClient.js` implementam `LoginCrypt` (Blowfish/XORPass/RSA `'WEBP'`), `GameCrypt` (`SM_KEY`/Rolling-XOR) e replicacao 3D (`SM_PLAYER_SPAWN`, `SM_PLAYER_INFO`, `SM_NPC_INFO`, `SM_MOVE`, `SM_DELETE`, `SM_MESSAGE`); gameplay de combate/quests permanece pendente |
| Streaming de frames via `AionHostEngine.js` + `aion_bridge.exe` + `version.dll` | `OBSOLETO` | Modelo cloud/frame-streaming que executa `Aion.bin` no host Windows; proibido como destino arquitetural |

---

## Estrutura de Documentacao Obrigatoria

- [architecture.md](docs/architecture.md) — Arquitetura atual real vs. arquitetura-alvo nativa em navegador.
- [cryengine-source-audit.md](docs/cryengine-source-audit.md) — Inventario completo dos codigos-fonte da CryEngine em `Códigos bin64`.
- [aion-client-compatibility.md](docs/aion-client-compatibility.md) — Auditoria de binarios e formatos do cliente original `D:\GameForge\aionclassic`.
- [browser-platform.md](docs/browser-platform.md) — Requisitos Web Platform, PAL, IndexedDB/CacheStorage, Web Audio, Input e WebSockets.
- [rendering-backends.md](docs/rendering-backends.md) — Estrategia de renderizacao WebGPU (principal) e WebGL2 (compatibilidade).
- [build-system.md](docs/build-system.md) — Sistema de compilacao e toolchain Emscripten/Clang/CMake/Ninja para WASM.
- [migration-roadmap.md](docs/migration-roadmap.md) — Fases objetivas de reorientacao e migracao.
- [technical-debt.md](docs/technical-debt.md) — Debitos tecnicos, lacunas reais de codigo-fonte e limitacoes.
- [architecture-decisions.md](docs/architecture-decisions.md) — Registro historico de decisoes arquiteturais (ADRs) e decisoes superadas.
- [validation-matrix.md](docs/validation-matrix.md) — Matriz de testes executados, ambiente e evidencias verificadas.

---

## Diretorios Oficiais de Referencia

1. **Projeto Browser Port:** `D:\AION CLASSIC - BROWSER PORT`
2. **Fontes Reconstruidos CryEngine:** `D:\AION CLASSIC 5.0 - EMULADOR\Ferramentas e Documentos\Códigos bin64`
3. **Cliente Original Somente-Leitura (AION Classic 5.0):** `D:\GameForge\aionclassic`

---

## Compilacao WASM e Execucao dos Testes

```powershell
# Recompilar CryEngine C/C++ -> public/wasm/aion_cryengine.wasm (Emscripten 7.0.1)
cmd /c scripts\build_wasm.bat

# Executar todas as suites automatizadas (Node.js + CryEngine WASM + WebGPU/WebGL2 + Protocolo 5.0)
node --test --test-concurrency=1 tests
```

> [!NOTE]
> A suite completa totaliza **156/156** casos aprovados em **6** suites cobrindo o runtime CryEngine C++ WASM (`22` PAKs BYOC, `0x80` Binary XML, `LoginCrypt` RSA `'WEBP'`, `GameCrypt` e E2E `/ws/aion`), RAL WebGPU/WebGL2, seguranca HTTP/WS, controle de sessoes e testes de compatibilidade retroativa. Veja os detalhes verificados em [validation-matrix.md](docs/validation-matrix.md).
