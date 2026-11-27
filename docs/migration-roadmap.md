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

## Fase 5 — Rede, Autenticacao e Protocolo Base (`IMPLEMENTADO` em transporte/criptografia/XML; `PARCIAL` em gameplay avancado de `Game.dll`)
- **Decoder XML `0x80` + Materiais + `TextEngine::FixupText` (`IMPLEMENTADO`):** `AionXmlAion.cpp` decodifica `52/52` XMLs de `Data/ui/ui.pak`, `Levels/login/Level.pak` (`<MaterialsLibrary>`), `Data/material/material.pak` e `Data/Strings/Strings.pak`.
- **Criptografia Nativa + Protocolo (`/ws/aion`) (`IMPLEMENTADO`):** `AionNetAion.cpp` implementa `LoginCrypt` (`Blowfish` PI, `XORPass`, checksum e RSA-1024 `'WEBP'` `0x57454250`), `GameCrypt` (`SM_KEY`, `EncryptionKeyPair` XOR + `SM_QUNA_BALANCE` `0x11B`/`0x10B`) e entidades mundiais mapeadas via `CIDGenerator`.
- **Proxy WebSocket <-> TCP (`/ws/aion`) + Cena Real (`IMPLEMENTADO`):** [AionWsTcpProxy.js](../server/AionWsTcpProxy.js) com allowlist TCP e framing 16-bit LE, [AionProtocolClient.js](../public/js/net/AionProtocolClient.js), cena real `Levels/login/` (`Camera_Login_07`, SkyBox/SkyDome/clouds, 6 billboards, `login_bgm-main.ogg`) e remoção integral de streaming e mock data em [AionScene.js](../public/js/scene/AionScene.js).

## Fases 6–8 — Interface `UI_Login.xml`, Auditoria `Version.dll` e Perfis Multi-Versao (`IMPLEMENTADO`)
- **UI Nativa `UI_Login.xml` (`IMPLEMENTADO`):** [CryUiRenderer.js](../public/js/ui/CryUiRenderer.js) decodifica skins/presets, carrega atlas DDS reais (`v4_lobby_*`), fonte `AIONAtreia.ttf` e strings PT-BR (`Strings.pak`/`BRA`), tratando erros de LoginServer offline via modal CryEngine autentico.
- **Adaptadores Web `Version.dll` (`IMPLEMENTADO`):** Auditoria REA de `Version.dll` com adaptação nativa de redirecionamento `ip_fix`, roteamento multi-GS exato `multiserver_fix`, Quna `0x11B`, trade fracionado e flags Classic/4.8 em [WebCompatibilityAdapter.js](../public/js/net/WebCompatibilityAdapter.js).
- **Arquitetura Multi-Versao por Perfis (`IMPLEMENTADO`):** Perfis desacoplados em [EngineProfileRegistry.js](../public/js/profiles/EngineProfileRegistry.js), [ClientProfileDetector.js](../server/ClientProfileDetector.js) e `launcher/src/client_profiles.rs` (`aion-classic-5.0` como primeira base + `aion-4.8-lostacademy`, `aion-classic-legacy`, `aion-generic`).

## Fases 9–11 — Fluxo Autenticado ao Vivo, Terreno H32 Real e Mundo In-Game (`IMPLEMENTADO` — Base Navegavel)
- **Login & Fullscreen Web (`IMPLEMENTADO`):** `UI_Login.xml` expandido em viewport cheia (`alwaysFitToScreen`) sobre cena animada de `Levels/login/`, botao de tela cheia funcional (`#btn-fullscreen-toggle`) e remocao dos botoes inferiores desktop sem funcao web; erros de conexao reportados via modal autentico.
- **Telas XML Reais Pos-Login (`IMPLEMENTADO`):** [CryUiRenderer.js](../public/js/ui/CryUiRenderer.js) renderiza selecao de servidor (`data/ui/ui_serverselect.xml`), selecao de personagem (`data/ui/ui_select.xml`) no santuario 3D (`login_c50_select_01a.cgf`, `Camera_Select_Light`, `CH_CL_Select_LF`), criacao de personagem (`data/ui/ui_create.xml`), HUD inferior (`UI_GameHUD_s1.xml`) e chat (`ui/game/chat_dialog.xml`).
- **Terreno `.h32` Real & Autenticidade de Mundo (`IMPLEMENTADO`):** [TerrainH32.cpp](../engine-wasm/src/TerrainH32.cpp) (`aion_build_h32_region_from_pak` com layout column-major `ix * hmapDim + iy` e fator `0.03125f`) validado em `Poeta` (`lf1`), com leitura dinamica de catálogos (`worldid.xml`, `Strings`), estruturas `.cgf` locais e plano de recorte distante ajustado (`0.5` a `6000.0`/`8000.0`); particulas/prismas sinteticos e tabelas fixas eliminados.

## Horizonte Futuro — Gameplay Completo, Animacoes `.caf` e Quests (`Game.dll` & `ScriptDLL64.dll`) (`NÃO IMPLEMENTADO`)
- Combate, habilidades, inventario em tempo real, quests (`squest\event_quest.xml` / `ScriptDLL64.dll`), animacao continua `.caf` em mundo, texturizacao completa multi-subset em `.cgf` e resolucao de malhas 3D locais para todos os NPCs.
