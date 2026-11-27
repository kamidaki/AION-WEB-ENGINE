# Decisoes Arquiteturais (ADRs)

> [!CAUTION]
> **DIRETRIZ ABSOLUTA DE ENGENHARIA:**  
> **"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"**

---

## ADR-001 (ATIVA): Execucao Exclusiva 100% no Navegador e Evolucao BYOC Dev -> Host URL-Only
- **Decisao:** Toda a simulacao visual, fisica, animacao, audio, UI XML e criptografia de protocolo roda localmente no navegador do jogador em WebAssembly + WebGPU/WebGL2. O modelo BYOC (*Bring Your Own Client*) e restrito apenas ao periodo de desenvolvimento. A arquitetura segue obrigatoriamente 4 fases:
  1. Fazer a portabilidade web funcionar 100%;
  2. Modificar para que so o HOST precise do CLIENT;
  3. Garantir que o jogador final so precisara acessar a URL para jogar;
  4. Garantir que o web port funcione normalmente como MMORPG, igual no CryEngine Windows, porem 100% no navegador, com o Host Web Port gerenciando corretamente as sessoes de cada navegador remoto.

## ADR-002 (ATIVA): Politica Estrita de Classificacao Baseada em Evidencias Reais
- **Decisao:** Todo status arquitetural e documental deve refletir estritamente o que esta compilado, testado e verificado por evidencias binarias (REA / Ghidra 12.1.4) e testes automatizados (`npm test` / `cargo test`).

## ADR-003 (ATIVA / `IMPLEMENTADO` na Base): Compilacao Nativa dos Fontes CryEngine (`Códigos bin64`) para WebAssembly
- **Decisao:** Adotar os fontes em C/C++ de `Códigos bin64` como base do motor no navegador, utilizando Emscripten/Clang (`emcc`/`em++`) via CMake/Ninja e linkagem estatica dos subsistemas (`cryphysics_wasm`, `cryanimation_wasm`, `cryentity_wasm`, `freetype2_wasm`, `lua41_wasm`, `zlib`, `Cry3DEngine` e adaptadores Web PAL `CryInputAion`/`CrySoundAion`).
- **Justificativa:** Permite compatibilidade binaria direta com os formatos do cliente AION Classic 5.0 (`"NCAion"` `0x0750`, `.pak` XOR 32B, `.h32`, `.caf`) limpando dependencias Win32 (`fmodex64`, `dinput8`, `d3d9`).

## ADR-004 (ATIVA / `IMPLEMENTADO`): WebGPU como Backend Primario via `RAL`
- **Decisao:** Nao portar `XRenderOGL` legado (OpenGL 1.x / `NVParse` / Cg); utilizar `WebGPUBackend.js` como renderizador primario de alta performance e `WebGL2Backend.js` como fallback compativel, suportando instancing em GPU, camadas de detalhe de terreno por `surfaceId`, backface culling seletivo (`twoSided`) e tintura de personagens/itens via `<diffuse>_mask.dds`.

## ADR-005 (ATIVA / `IMPLEMENTADO`): Proxy Binario WebSocket -> TCP (`/ws/aion`) e Gerenciamento de Sessoes no Host
- **Decisao:** O transporte de pacotes binarios AION ocorre via [AionWsTcpProxy.js](../server/AionWsTcpProxy.js) em `/ws/aion` conectado apenas aos endpoints autorizados (`LoginServer :2106`, `GameServer :7777+` e futuramente `ChatServer`), com toda criptografia executada no C++ WASM (`AionNetAion.cpp`) e isolamento de sessoes remotas governado por [SessionManager.js](../server/SessionManager.js).

## ADR-006 (ATIVA / `IMPLEMENTADO`): Politica HTTP `Cache-Control: no-cache` + `ETag` e URLs WASM Versionadas
- **Decisao:** Servir artefatos mutaveis (`.html`, `.js`, `.css`, `.wasm`, `.wgsl`, `.json`) em `server/server.js` com `Cache-Control: no-cache` + `ETag` (`304 Not Modified`), garantindo entrega imediata de novas builds WASM aos navegadores remotos sem cache obsoleto.

## ADR-007 (ATIVA / `IMPLEMENTADO`): Decoder Nativo C++ WASM de Binary XML `0x80` e `materials.xml`
- **Decisao:** O carregador de materiais externos e UI em `engine-wasm/src/AionXmlAion.cpp` decodifica XML binario `0x80` (`ui.pak`, `material.pak`, `Strings.pak`) e `<MaterialsLibrary>` (`materials.xml`), combinado a `FixupText` clean-room inspirado em `TextEngine.dll`.
