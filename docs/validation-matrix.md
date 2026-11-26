# Matriz de Validacao e Evidencias de Testes

Esta matriz registra apenas execucoes reais realizadas e observadas neste workspace, distinguindo testes do legado (`AionHostEngine`), testes de infraestrutura web (`RAL`, `SessionManager`, `AssetCache`) e testes da nova arquitetura WASM/WebGPU.

---

## 1. Ambiente de Validacao Verificado

- **SO:** Microsoft Windows x64
- **Workspace:** `D:\AION CLASSIC - BROWSER PORT`
- **Node.js:** `v26.12.1`
- **Python:** `3.13.0`
- **Rust / Cargo:** `rustc 1.95.0` / `cargo 1.95.0`
- **Cliente Original Referencia:** `D:\GameForge\aionclassic` (AION Classic 5.0)
- **Emscripten SDK:** `emcc` / `em++` `7.0.1` (`C:\tools\emsdk`)
- **REA CLI / MCP:** `C:\tools\rea` + Ghidra `12.1.4` em `C:\tools\ghidra_12.1.4_PUBLIC`

---

## 2. Matriz de Evidencias (PoC WASM + WebGPU/WebGL2 Verificada)

| ID | Alvo / Suite | Comando / Ferramenta | Resultado Observado | O que Realmente Valida | O que NAO Valida | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `VAL-01` | Suite Node + CryEngine WASM (`tests/`) | `node --test --test-concurrency=1 tests` | `156` testes em `6` suites aprovados (`0` falhas, `0` skipped) apos conclusao da Fase 5 | Controle de sessoes, fila, seguranca HTTP/WS, scanner zero emojis, Math3D, RAL (`createRawTexture` + `updateBuffer`), runtime WASM sobre `22` PAKs (`.cgf`/`.dds`/`.h32`/`.caf`/fisica/entidades/`CryFont`/`CryInput`/`CrySoundSystem`/`Lua 4.1`/`XML 0x80`/`materials.xml`), criptografia AION 5.0 (`LoginCrypt`/`GameCrypt`) e proxy E2E `/ws/aion` | Gameplay completo `Game.dll` (combate/quests) | `IMPLEMENTADO` |
| `VAL-02` | Extracao real `.pak` / `.cgf` / `.dds` / `.h32` / `.cal` / `.caf` / `.xml` | `PakExtractor.py` + `tests/fase5_protocol_and_xml.test.js` em `D:\GameForge\aionclassic` | Leitura e decodificacao bem-sucedida de `Level.pak` (`1024x1024`, `brush.lst`, `materials.xml`), `Mesh_Meshes_000.pak`, `Texture_Textures_001.pak`, `Animation_Animations_000.pak`/`003`/`004`, `fonts.pak`, `Sounds.pak`/`UI.pak`/`Pak_001.pak`, `ui.pak` (`52/52` XMLs `0x80`), `material.pak` e `Strings.pak` | Compatibilidade binaria completa em runtime C++ WASM para assets 5.0 incl. XML `0x80` e `<MaterialsLibrary>` | Widgets completos DX9 de `UI.pak` | `IMPLEMENTADO` |
| `VAL-03` | Inspecao PE / Exports / Imports dos binarios 5.0 via REA | REA `inspect_desktop_application`, `inspect_pe_imports`, `inspect_native_exports`, `search_strings`, `search_bytes`, `analyze_function` | Todos os 18+ binarios de `bin64` inventariados; `Cry3DEngine.dll` (`sha256: d13cdab...`) confirmado com **0** ocorrencias de `.mtln`/`.mtl`; `TextEngine.dll` (`sha256: c967552...`) `FixupText` em `0x18000115e` inspecionado (`585` u. de codigo); `CrySoundSystem`, `CryInput`, `CryFont`, `CryScriptSystem` mapeados | Evidencia binaria direta do uso de `materials.xml` + `0x80` XML e comportamento de `FixupText` | Desempacotamento completo de `Game.dll` (`SecureEngine`) | `IMPLEMENTADO` |
| `VAL-04` | Auditoria de `CryCommon` e inline ASM (`Códigos bin64`) | Comparacao SHA-256 + compilacao Emscripten real de `CryPhysics`, `CryAnimation`, `CryEntitySystem`, `FreeType2` e `Lua 4.1` | 129/134 headers `CryCommon` identicos; fallbacks C++ (`CrySkinFull::skin`, `Cry_Math.h` `LINUX=1`), guards em `CMakeLists.txt`, patches C89 `call_indirect` em `FreeType2` e `DEBUG_BREAK` em `Lua 4.1` compilam em LLVM/Clang sem mutar `Códigos bin64` | Unificacao limpa de headers e compilacao Clang/Emscripten sem alterar `Códigos bin64` | `CryMovie.dll` e `Game.dll` | `IMPLEMENTADO` |
| `VAL-05` | Compilacao CryEngine C++ real -> `.wasm` (Fases 1–5) | `scripts\build_wasm.bat` (`emcmake.exe cmake` + Ninja + `em++ 7.0.1`) | Compilou `cryphysics_wasm`, `cryanimation_wasm`, `cryentity_wasm`, `freetype2_wasm`, `lua41_wasm`, `9` fontes `zlib`, `5` fontes `Cry3DEngine` e `13` modulos Web PAL (`+ AionXmlAion`, `+ AionNetAion`) gerando `public/wasm/aion_cryengine.wasm` (`1.554.228` bytes, SHA-256 `8813E34777EF70D8CABCA09628E257BEEC650F9EB21013953E1B6F8C1EBFC245`) e `.js` (`80.355` bytes, SHA-256 `6A6B9867888446281B4B5E656636254A78943440EB7563D920A6191808B2CD9A`) | Execucao C/C++ WASM completa com Streaming VFS (`22` PAKs), `0x0747`, `.dds`, `.h32`, `CryAnimation`, `CryPhysics`, `CIDGenerator`, `FreeType 2`, `IInput`, `CrySoundAion`, `Lua 4.1`, XML `0x80`/`materials.xml` e `AionNetAion` | Combate/quests `Game.dll` | `IMPLEMENTADO` (Fases 1–5) |
| `VAL-06` | Renderizacao WebGPU e WebGL2 + Fases 4–5 ao vivo em Browser Real | Servidor `node server/server.js` (`PORT=3099`, `AION_CLIENT_PATH` BYOC `Range 206`) + Chromium (`?mode=wasm` e `?mode=wasm&renderer=webgl2`) | **WebGPU e WebGL2 validados ao vivo na Fase 5** com **0 erros no console**, **0 erros HTTP 4xx/5xx** e **0 `/api/game/frame`**: `PAKs: 22 \| Entradas: 2744 \| Personagem 5 slots (3 props) \| DDS: 512x512 (BC:2 D+N+S+E)`; `#wasm-hud-phase5`: `XML 0x80: 4 \| Mats: 26 \| Rede: DISCONNECTED (0 ent)`; drawer `#wasm-net-drawer` (`#wasm-net-toggle`) exibindo `login(404n/0b) serverSelect(50n/0b) charSelect(525n/0b) gameHud(322n/0b)`; `Lua4.1 ok \| PAK entries=2744 \| uiFiles=4 materials=26 strings=0 root=Screen nodes=322`; clique no viewport -> raycast `Character: Daeva (105 bones)` e placa `Daeva [Lv.50]` visivel nos dois renderizadores | Execucao 100% local WebGPU/WebGL2 + FreeType 2 + `CWebInput` + Web Audio + Lua 4.1 + XML `0x80`/`materials.xml` + invalidacao HTTP `?v=phase5` | Sessao ao vivo contra servidor MySQL/Java externo (coberta por E2E local em `VAL-08`) | `IMPLEMENTADO` (Fases 1–5) |
| `VAL-07` | Streaming VFS + Animacao/Fisica/Scene + Fase 4 + BYOC 22-PAK em Suite WASM | `tests/wasm_cryengine.test.js` subtestes `6`–`14` (`Mesh_Meshes_062.pak` 131 MB, `22`-PAK `bootstrapByocScene`) | `AzphelApostleLF.cgf`, `lf.cgf` (`105` ossos) + `.caf`, `RayWorldIntersection`, `brush.lst` (`21`/`257`), cold stream `< 6,0 MB` sobre `22` PAKs (incl. `ui.pak`, `material.pak`, `Strings.pak`), `AIONAtreia.ttf` (`12.263` glifos), `Lua 4.1`, `CWebInput` e Vorbis `OggS` | Cobertura automatizada do runtime WASM Fases 1–5 | Audio stream > 64KB fora do browser | `IMPLEMENTADO` |
| `VAL-08` | Suite Protocolo AION 5.0 & XML `0x80` (`fase5_protocol_and_xml.test.js`) | `node --test tests/fase5_protocol_and_xml.test.js` (`5` subtestes) | **5/5** aprovados: sintese/roundtrip `0x80` + `FixupText`; `ui.pak` (`52/52` XMLs `0x80`) + `Level.pak` `materials.xml` + `material.pak` + `Strings.pak`; `LoginCrypt` RSA-1024 `'WEBP'` (`0x57454250`) + Blowfish/XORPass; `GameCrypt` (`SM_KEY` + rolling XOR + `SM_NPC_INFO`/`SM_MOVE`/`SM_DELETE` + `CIDGenerator`); fluxo E2E completo `AionProtocolClient` sobre `/ws/aion` (`AionWsTcpProxy`) <-> TCP Mock Login/Game + rejeicao `TARGET_NOT_ALLOWED` (`1008`) | Fidelidade binaria bit-a-bit Login `:2106` e Game `:7777` + seguranca de allowlist WS->TCP | Pacotes avancados de combate/quests | `IMPLEMENTADO` |

---

## 3. Ultimas Execucoes de Testes Automatizados

- `node --test tests/fase5_protocol_and_xml.test.js`: **5/5** subtestes (`6` casos reportados pelo Node test runner) aprovados (Fase 5, `0` falhas).
- `node --test tests/wasm_cryengine.test.js`: **14/14** subtestes (`15` casos reportados pelo Node test runner) aprovados (Fases 1–5, `0` falhas).
- `node --test --test-concurrency=1 tests`: **156/156** casos aprovados em **6** suites completas do workspace (`0` falhas, `0` skipped) executados apos todas as edicoes finais.
