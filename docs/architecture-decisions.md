# Decisoes Arquiteturais (ADRs) e Historico de Reorientacao

## ADR-001 (SUPERADA / `OBSOLETO`): Modo Host `Aion.bin -webPort` + Bridge de Frames (`LIVE_GAME`)
- **Contexto historico:** Adotado em Novembro de 2026 durante a consolidacao documentada em `docs/REPOSITORIO_MIGRATION_AUDIT.md`, quando o repositorio passou a executar `Aion.bin` em servidor Windows com `version.dll` e `aion_bridge.exe`, transmitindo frames JPEG compartilhados em `Local\AionFrameBuffer_<PID>` para um quad 2D WebGPU/WebGL2 no browser.
- **Motivo da revogacao:** Viola diretamente o principio central do projeto (execucao local da engine no navegador sem streaming de frames ou captura remota). Tambem gerou inconsistencia documental grave ao declarar "zero streaming de video" enquanto servia `/api/game/frame`.
- **Estado atual:** `OBSOLETO`. Mantido apenas em isolamento legado enquanto a suite de testes de transicao existir.

## ADR-002 (SUPERADA / `OBSOLETO`): Alegacoes Falsas de Conclusao WASM 12/12 em `docs/en/`
- **Contexto historico:** Documentos em `docs/en/development/PORTABILITY_STATUS.md` e derivados afirmavam que 12 subsistemas ja estavam compilados em `web/wasm/aion_engine.wasm` e validados por `tests/run_all_tests.py`.
- **Motivo da revogacao:** Auditoria de codigo provou que nenhum desses arquivos existia e que os hashes reportados nao correspondiam aos binarios reais de `D:\GameForge\aionclassic\bin64`.
- **Estado atual:** `OBSOLETO`. Corrigido pela politica estrita de classificacao baseada em evidencias.

## ADR-003 (ATIVA / `IMPLEMENTADO` em Fases 1–4): Compilacao Nativa dos Fontes CryEngine em `Códigos bin64` para WebAssembly (Emscripten/Clang)
- **Decisao:** Adotar os fontes reconstruidos em C/C++ em `D:\AION CLASSIC 5.0 - EMULADOR\Ferramentas e Documentos\Códigos bin64` como base oficial do motor no navegador, utilizando Emscripten/Clang (`emcc`/`em++`) via CMake/Ninja e linkagem estatica dos subsistemas (`cryphysics_wasm`, `cryanimation_wasm`, `cryentity_wasm`, `freetype2_wasm`, `lua41_wasm`, `zlib`, `Cry3DEngine` e adaptadores Web PAL `CryInputAion`/`CrySoundAion`).
- **Justificativa:** Os fontes de CryEngine 1.x ja contemplam abstracoes de plataforma multi-OS (`LINUX`/`LINUX64`), reduzem o risco de reescrever parser `.cgf`/`.h32`/fisica/animacao/fontes/Lua do zero em JavaScript e permitem compatibilidade binaria direta com o cliente AION 5.0 apos patches minimos (`"NCAion"` `0x0750`, `.pak` XOR 32B) e bridges Web PAL limpando dependencias proprietarias (`fmodex64`, `dinput8`, `d3d9`).

## ADR-006 (ATIVA / `IMPLEMENTADO`): Politica HTTP `Cache-Control: no-cache` + `ETag` e URLs WASM Versionadas
- **Decisao:** Servir artefatos nao-hashed mutaveis (`.html`, `.js`, `.css`, `.wasm`, `.wgsl`, `.json`) em `server/server.js` com `Cache-Control: no-cache` + `ETag` (`304 Not Modified`), acompanhados por query `?v=phase5` em `index.html`, `app.js` e `CryEngineWasmClient.js` (`locateFile`).
- **Justificativa:** Uso anterior de `Cache-Control: public, max-age=31536000, immutable` em `.wasm`/`.js` sem hash de conteudo manteve binarios antigos presos no cache de disco do Chromium ao atualizar o runtime WASM. Revalidacao por `ETag` preserva cache local sem servir artefatos obsoletos apos recompilacao.

## ADR-004 (ATIVA): WebGPU como Backend Primario via `RAL` + `RenderDll\Common` em vez de `XRenderOGL`
- **Decisao:** Nao portar `XRenderOGL` diretamente; em vez disso, usar `RenderDll\Common` (`DDSImage`, buffers e estruturas CryEngine) e modelar um renderer baseado em `XRenderNULL` enviando buffers de vertices (layout interleaved 32B) e texturas DDS (BC1/BC3 direto ou RGBA8 decodificado no WASM) para `public/js/ral/WebGPUBackend.js`, mantendo `WebGL2Backend.js` como alternativa de compatibilidade.
- **Justificativa:** `XRenderOGL` depende fortemente de OpenGL 1.x fixo, `wgl*`, `NVParse` e NVIDIA Cg, incompatíveis com WebGPU. O `RAL` JS existente ja possui shader WGSL/GLSL funcional com iluminacao Half-Lambert, neblina exponencial e tone mapping ACES Filmic.

## ADR-005 (ATIVA / `IMPLEMENTADO`): Proxy Minimo WebSocket -> TCP (`/ws/aion`) para LoginServer (`:2106`) e GameServer (`:7777`)
- **Decisao:** Como navegadores nao abrem conexoes TCP cruas, o transporte de pacotes binarios AION Classic 5.0 ocorre via [AionWsTcpProxy.js](../server/AionWsTcpProxy.js) (`WebSocketServer({ noServer: true })` em `/ws/aion`, compartilhando o servidor HTTP com `/ws/scene` por roteador unico `upgrade` em `server.js`) ligado apenas a endpoints allowlisted (`127.0.0.1:2106` e `:7777`), sem descriptografia no servidor Node.
- **Status:** `IMPLEMENTADO` na Fase 5 e validado ponta a ponta em suite automatizada com criptografia executada integralmente no C++ WASM (`AionNetAion.cpp`).

## ADR-007 (ATIVA / `IMPLEMENTADO`): Decoder Nativo C++ WASM de Binary XML `0x80` e `materials.xml` em vez de `.mtln` Inexistente
- **Decisao:** Apos inspecao direta por REA em `D:\GameForge\aionclassic\bin64\Cry3DEngine.dll` (`0` ocorrencias de `.mtln`/`.mtl`) e nos `.pak` reais do cliente 5.0, o carregador de materiais externos e UI em `engine-wasm/src/AionXmlAion.cpp` decodifica XML binario `0x80` (`ui.pak`, `material.pak`, `Strings.pak`) e `<MaterialsLibrary>` plano (`Level.pak/materials.xml`), combinado a `FixupText` clean-room inspirado em `TextEngine.dll`.
- **Status:** `IMPLEMENTADO` na Fase 5 (`52/52` XMLs `ui.pak` e `26` materiais no bootstrap BYOC).
