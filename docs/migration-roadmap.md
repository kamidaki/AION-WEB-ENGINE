# Roadmap de Reorientacao e Migracao

Este roadmap substitui todas as estimativas e cronogramas anteriores baseados em `LIVE_GAME` streaming ou em status ficticios de 12/12 modulos WASM.

---

## Fase 0 — Auditoria e Reorientacao Documental (Concluida nesta entrega)
- Auditar integralmente repositorio, fontes `Códigos bin64` e cliente original `D:\GameForge\aionclassic`.
- Classificar `LIVE_GAME` / `aion_bridge.exe` / `version.dll -webPort` como `OBSOLETO`.
- Publicar documentacao baseada estritamente em evidencias (`docs/` + `README.md`).

## Fase 1 — Toolchain WebAssembly + Prova de Conceito CryEngine WASM + WebGPU (`IMPLEMENTADO` — PoC Concluida)
- **Etapa A (WASM + CrySystem/CryPak) — `IMPLEMENTADO`:** Emscripten `7.0.1` instalado e compilacao CMake/Ninja gerando `public/wasm/aion_cryengine.wasm` (`84.657` B) a partir de fontes reais `CrySystem/zlib` + `Cry3DEngine` (`Geom.cpp`, `Node.cpp`, `Helper.cpp`, `Light.cpp`, `File.cpp`) e Web PAL (`WebSystemPal`, `CryStaticModelAion`, `DdsDecoder`, `TerrainH32`).
- **Etapa B (WebGPU 3D Nativo) — `IMPLEMENTADO`:** `RAL.js` (`createRawTexture`), `WebGPUBackend.js` e `WebGL2Backend.js` integrados para receber malhas 32B/vtx (`gpuVertexBuffer`/`gpuIndexBuffer`) e texturas BC1-BC3/RGBA8 diretamente da memoria linear WASM.
- **Etapa C e D (Ativos Reais AION 5.0 no Navegador) — `IMPLEMENTADO`:** Validado em Chromium real (`WebGPU` e `WebGL 2` com 0 erros de console e 0 chamadas `/api/game/frame`), montando `Mesh_Meshes_000.pak`, `Texture_Textures_001.pak` e `Level.pak` via IndexedDB / BYOC local e renderizando interativamente `lf001_head.cgf` (`943` vtx / `3882` idx, `0x0750`), `lf001_head_d24.dds` (`512x256` BC1) e `land_map.h32`.

## Fase 2 — `Cry3DEngine` Materiais `0x0747`, Cobertura `.h32` e VFS Streaming (`IMPLEMENTADO`)
- **Decodificador Estrutural `MTL_CHUNK_DESC_0747` (`IMPLEMENTADO`):** Parser binario exato (`2.560` bytes) em `CryStaticModelAion.cpp` extraindo shader em parenteses (`AION_Ch_Face`), diffuse, normal `_ddn`, specular `_sp`, emissive `_illum`, opacity e escalares especulares sem sobrescrita por `DefaultNoUVs.dds`.
- **Terreno `.h32` + Textura Real `cover_low_000.dds` + Shaders PBR 4-Mapas (`IMPLEMENTADO`):** `WebGPUBackend` e `WebGL2Backend` bindam 4 texturas por material (`D+N+S+E`) com mapeamento normal cotangente e emissivo real, exibindo `land_map.h32` com `terrain/cover_low_000.dds` de `Level.pak`.
- **VFS Streaming Assincrono Range/OPFS (`IMPLEMENTADO`):** `WebSystemPal` (`_aion_pak_probe_eocd`, `_aion_pak_mount_cd`, `_aion_pak_cache_entry_slice`), `AssetCache` (`OpfsCache` + `IndexedDbCache`), `/api/byoc/pak` (`HTTP 206 Partial Content`) e `File.slice()` montam `.pak` de `59`–`131 MB` em tempo real baixando `< 1 MB` inicial.
- **Evolucao para Cena (`brush.lst`) (`IMPLEMENTADO` nas Fases 3 e 5):** Leitura de `brush.lst` em C++ implementada (`21` geometrias / `257` instancias no nivel) e parser XML externo `<MaterialsLibrary>` + `0x80` `material.pak` implementado na Fase 5 (`Cry3DEngine.dll` 5.0 nao utiliza `.mtln`).

## Fase 3 — Animacao (`CryAnimation`), Fisica (`CryPhysics`) e Entidades (`CryEntitySystem`) (`IMPLEMENTADO` no escopo de personagem/mundo)
- **`CryAnimation` (`IMPLEMENTADO`):** `cryanimation_wasm` compila `CrySkinBase.cpp`, `CrySkinFull.cpp`, `CrySkinBuilder.cpp`, `CrySkinBuilderBase.cpp` e `CryVertexBinding.cpp` (skinning C++ puro sem `.asm`) integrados a `CryAnimationAion.cpp`: esqueleto `lf.cgf` (`105` ossos), controlador `.caf` (`0x0829` incl. `lf_nidle_001_loop.caf`, `5.00s` e troca dinamica em runtime) e ate `6` slots equipaveis (`body`, `head`, `leg`, `hand`, `foot`) com upload dinamico de vertices em `WebGPUBackend`/`WebGL2Backend`.
- **`CryPhysics` (`IMPLEMENTADO`):** `cryphysics_wasm` compila `33` `.cpp` originais de `Código Fonte - CryPhysics.dll` (guardas `__EMSCRIPTEN__` e correcao de provenance UB em `Vec3_tpl::permutated`/`Vec2_tpl::operator[]` em `CMakeLists.txt`), integrados a `CryPhysicsSceneAion.cpp` via `CPhysicalWorld::SetHeightfieldData` (terreno nativo `CHeightfield`), entidades caixa estaticas e `RayWorldIntersection` ao clicar no `<canvas>`.
- **`CryEntitySystem` & Cena Multi-Objeto (`IMPLEMENTADO`):** `cryentity_wasm` compila `IDGenerator.cpp` autentico para alocacao de `EntityId`, combinado a `brush.lst` e posicionamento de props reais (`login_c50_select_01a.cgf`, `testbox_01a.cgf`, `pr_r_loginplatform_04d.cgf`).

## Fase 4 — Entrada, Fontes, Audio e Scripts (`CryInput`, `CryFont`, `CrySoundSystem`, `CryScriptSystem`) (`IMPLEMENTADO`)
- **`CryInput` (`IMPLEMENTADO`):** `CWebInput : public IInput` (`CryInputAion.cpp` + `CryInputAion.h`) mapeia DOM Keyboard (`WASD`/setas/espaco/modifiers), Pointer Lock/Mouse e Gamepad API para CryEngine `XKEY_*` + bitmask ActionMap (`FWD`, `BACK`, `LEFT`, `RIGHT`, `JUMP`, `ATK`, `USE`, `SIT`) acionando movimentacao 3D da personagem sobre altura do terreno e colisor `CryPhysics`.
- **`CryFont` (`IMPLEMENTADO`):** `freetype2_wasm` (`FreeType 2` autentico com correcao de ponteiros de funcao `call_indirect` em staging) + `CryFontAion.cpp` decodificam `AIONAtreia.ttf` (`fonts.pak`, `12.263` glifos) via Range `206` e rasterizam RGBA8 com sombra para billboard 3D (`Daeva [Lv.50]`) em `WebGPUBackend`/`WebGL2Backend`.
- **`CrySoundSystem` (`IMPLEMENTADO`):** Substituicao completa de `fmodex64.dll` por `CrySoundAion.cpp` (parser de headers `OggS`/Vorbis sobre `Sounds.pak`/`UI.pak`/`Music_Pak_001.pak` + fila 2D/3D/BGM + listener espacial) drenada no browser por [WebAudioSoundBridge.js](../public/js/audio/WebAudioSoundBridge.js) (`AudioContext`, `PannerNode`, `AudioListener`).
- **`CryScriptSystem` (`IMPLEMENTADO`):** `lua41_wasm` compila os fontes originais de **Lua 4.1 (alpha)** (`26` `.c` incl. `vectorlib.c`) integrados em `CryScriptAion.cpp` com hooks `ICryPak` (`CryPakOpen`/`CryPakFRead`/`CryPakFGets`), CVars e binds C++ (`aion_pak_count`, `aion_anim_info`, `aion_phys_raycast`, `aion_font_measure`, `aion_input_key`, `aion_sound_play`, `aion_cvar_*`).

## Fase 5 — Rede, Autenticacao e Reconstrucao do Protocolo (`IMPLEMENTADO` na camada de transporte/criptografia/XML; `PARCIAL` em combate/quests de `Game.dll`)
- **Decoder XML `0x80` + Materiais + `TextEngine::FixupText` (`IMPLEMENTADO`):** `AionXmlAion.cpp` decodifica `52/52` XMLs de `Data/ui/ui.pak` (`ui_login.xml`, `ui_serverselect.xml`, `ui_select.xml`, `ui_game.xml`), `Levels/login/Level.pak` (`<MaterialsLibrary>`), `Data/material/material.pak` (`<material>`/`<material_client>`) e `Data/Strings/Strings.pak`.
- **Criptografia Nativa + Protocolo AION Classic 5.0 (`IMPLEMENTADO`):** `AionNetAion.cpp` implementa `LoginCrypt` (`Blowfish` PI, `XORPass`, checksum e RSA-1024 `'WEBP'` `0x57454250`), `GameCrypt` (`SM_KEY`, `EncryptionKeyPair` XOR + opcodes `(op+0xC4)^0x36`/`^0xD4`, `0x6F`/`0x65`) e entidades mundiais mapeadas via `CIDGenerator` (`SM_PLAYER_SPAWN`, `SM_PLAYER_INFO`, `SM_NPC_INFO`, `SM_MOVE`, `SM_DELETE`, `SM_MESSAGE`).
- **Proxy WebSocket <-> TCP (`/ws/aion`) + Overlay UI + Replicacao 3D (`IMPLEMENTADO`):** [AionWsTcpProxy.js](../server/AionWsTcpProxy.js) (`server.on('upgrade')` em `:2106`/`:7777` com allowlist), [AionProtocolClient.js](../public/js/net/AionProtocolClient.js), [AionGameUiOverlay.js](../public/js/ui/AionGameUiOverlay.js) e renderizacao de jogadores/NPCs remotos com placas FreeType 2 + colisor `CryPhysics` em [AionScene.js](../public/js/scene/AionScene.js).

## Fase 6 — Horizonte Futuro: Gameplay Avancado (`Game.dll` & `ScriptDLL64.dll`) (`NÃO IMPLEMENTADO`)
- Reconstrucao de combate, arvore de habilidades, inventario/equipamento em tempo real, artesanato, legiao e execucao de quests (`squest\event_quest.xml` / `ScriptDLL64.dll`).
