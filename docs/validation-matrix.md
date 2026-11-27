# Matriz de Validacao e Evidencias de Testes

Esta matriz registra apenas execucoes reais realizadas e observadas neste workspace (**AION WEB PORT / AION WEB ENGINE**).

---

## 1. Ambiente de Validacao Verificado

- **SO:** Microsoft Windows x64
- **Workspace:** `D:\AION CLASSIC - BROWSER PORT`
- **Node.js:** `v26.12.1`
- **Python:** `3.13.0`
- **Rust / Cargo:** `rustc 1.95.0` / `cargo 1.95.0`
- **Base de Referencia Inicial:** `D:\GameForge\aionclassic` (AION Classic 5.0 como primeira base de compatibilidade; arquitetura multi-versao via perfis)
- **Emscripten SDK:** `emcc` / `em++` `7.0.1` (`C:\tools\emsdk`)
- **REA CLI / MCP:** `C:\tools\rea` + Ghidra `12.1.4` em `C:\tools\ghidra_12.1.4_PUBLIC`

---

## 2. Matriz de Evidencias (Fases 1–12 Verificadas)

| ID | Alvo / Suite | Comando / Ferramenta | Resultado Observado | O que Realmente Valida | O que NAO Valida | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `VAL-01` | Suite Node + CryEngine WASM (`tests/`) | `npm test` (`node --test --test-concurrency=1 tests`) | `177` testes aprovados (`0` falhas, `0` skipped) em `6` suites | Controle de sessoes, zero mock/streaming, VFS real + merge L10N, cena `Levels/login`, XML HUD completo + hot-reload, terreno H32 + `brush.lst` (`eventMask`) + `objects.lst` + `.cgf` `MTL_MULTI`, GPU instancing, `VisibilityCuller`, `WorldStreamingManager`, adaptadores e perfis | Combate, skills e quests pos-spawn | `IMPLEMENTADO` |
| `VAL-02` | Suite Unitaria do Launcher Rust (`launcher/`) | `cargo test --manifest-path launcher/Cargo.toml` | `14/14` testes aprovados (`0` falhas) | Config `.env`, Cloudflare tunnel, maquina de desligamento, auto-update, perfis multi-versao (`Classic`, `Aion48LostAcademy`, `GenericAion`) | Runtime UI Win32 interativo | `IMPLEMENTADO` |
| `VAL-03` | Inspecao PE / Exports / Imports + `Version.dll` via REA | REA `inspect_desktop_application`, `inspect_pe_imports`, `inspect_native_exports`, `search_strings`, `analyze_function` | `Cry3DEngine.dll`, `TextEngine.dll`, `Version.dll` (`sha256: 1325a5...`, `25` exports) auditados | Classificacao Win32-obsoleto vs regras adaptadas em [WebCompatibilityAdapter.js](../public/js/net/WebCompatibilityAdapter.js) (`ip_fix`, `multiserver_fix`, `quna_fix`) | Desempacotamento completo de `Game.dll` | `IMPLEMENTADO` |
| `VAL-04` | Compilacao CryEngine C++ real -> `.wasm` | `cmd /c scripts\build_wasm.bat` (`emcmake.exe cmake` + Ninja + `em++ 7.0.1`) | `public/wasm/aion_cryengine.wasm` (`1.635.062` B) e `.js` (`83.474` B) compilados (`[68/68]`, `MAXIMUM_MEMORY=1073741824`) | VFS prioritario/CD-only, cache FIFO `48 MB` (`EvictCachedEntry`), merge L10N multi-camada, `0x0747`/`MTL_MULTI` `+2560`/`0x0750`/DDS/`BuildTerrainTileFromH32`/`brush.lst` (`eventMask`)/`objects.lst`, `CryAnimation`, `CryPhysics`, `CryFont`, `CryInput`, `CrySoundAion`, `Lua 4.1`, `AionXmlAion`, `AionNetAion` | Combate/quests `Game.dll` | `IMPLEMENTADO` |
| `VAL-05` | Cena Autentica `Levels/login` + `UI_Login.xml` (Fases 4–6) | `tests/vfs_and_l10n.test.js`, `tests/login_scene_render.test.js`, `tests/ui_login_renderer.test.js` | Carrega `Camera_Login_07`, `hdp_daylight` SkyBox, `SkyDome_GAb1_01.cgf`, 6 billboards, `login_bgm-main.ogg`, skins/presets `UI_Login.xml`, fonte `AIONAtreia.ttf`, strings `BRA` e tratamento graceful de LoginServer offline (`< 12 MB` inicial) | Fluxo integral de login nativo sem mock/showcase | Autenticacao contra MySQL/LoginServer externo vivo | `IMPLEMENTADO` |
| `VAL-06` | Protocolo AION + `/ws/aion` + Adaptadores Web (`Fase 7` / `Fase 8`) | `tests/fase5_protocol_and_xml.test.js`, `tests/web_compatibility_adapter.test.js`, `tests/multi_version_profiles.test.js` | Blowfish/XORPass/RSA `'WEBP'`, `SM_KEY`/Rolling-XOR, Quna `0x11B`/`0x10B`, multi-GS porta `7779`, redirecionamento `ip_fix`, allowlist WS->TCP e endpoints `/api/profiles` + `/api/vfs/config` | Fidelidade de criptografia/protocolo e arquitetura independente de versao | Pacotes avancados in-game | `IMPLEMENTADO` |
| `VAL-07` | Runtime WebGPU / WebGL2 ao vivo + `UI_Login.xml` + `Aion Web Port.exe` (`Fases 9–10`) | Servidor `node server/server.js` (`PORT=3199`, BYOC `D:\GameForge\aionclassic`) + Chromium real (`/` e `/?renderer=webgl2`) + smoke test `.exe` | `0` erros no console, `0` erros HTTP `4xx/5xx`, `0` `/api/game/frame`; carregamento real de `Levels/login/` + `UI_Login.xml` em viewport cheia (`alwaysFitToScreen`, câmera animada, `Conta`, `Senha`, `OK`, alternância fullscreen `#btn-fullscreen-toggle` e botões inferiores desktop removidos); submit offline exibe modal autentico; `Aion Web Port.exe` inicializou com janela `AION WEB PORT — AION WEB ENGINE` | Execucao completa ponta-a-ponta do cliente Web no Login + executavel release | Gameplay pos-spawn (combate/quests) | `IMPLEMENTADO` |
| `VAL-08` | Fluxo ao vivo `:2106`/`:7777` + H32 `Poeta` + `world_h32_authenticity.test.js` (`Fase 11`) | Servidor `node server/server.js` contra LoginServer (`:2106`) e GameServer (`:7777`) reais + `tests/world_h32_authenticity.test.js` | Autenticacao real, `ui_serverselect.xml`, `ui_select.xml` no santuario 3D (`login_c50_select_01a.cgf` + `Camera_Select_Light`), `ui_create.xml`, entrada em `Poeta` (`lf1`) com `aion_build_h32_region_from_pak` (`0.03125f`), `UI_GameHUD_s1.xml` + `chat_dialog.xml` e `near/far = 0.5/8000` | Fluxo Login -> Mundo H32 real e catálogos `worldid.xml` / `Strings` sem mocks sinteticos | Combate/skills/inventario/quests `ScriptDLL64.dll`, animacoes `.caf` continuas e NPCs sem `.cgf` local | `IMPLEMENTADO` |
| `VAL-09` | Reorientacao Arquitetural + Playtest E2E `obelisk` em Santuario (`Fase 12`) | [architectural_reorientation.test.js](../tests/architectural_reorientation.test.js) (`Test A`–`Test I`) + Playtest WebGPU ao vivo (`http://127.0.0.1:3000` -> `:2106`/`:7777`) | `Test A`–`I` aprovados em PAKs reais; no navegador (`obelisk`/`obelisk`): Login -> 3 shards -> `6` personagens reais em armor completo sem elmo flutuante -> Wizard Criacao (Etapas 1–3) -> `Obeliskwebb` em Santuario (arquitetura de marmore limpa sem props sazonais ou `bu_id_transform_shadow`, `"Soldado de Sanctum"`, caminhada WASD + orbita `1348,1505 -> 1358,1493`, HUD `F3` em `WebGPU` a `34 FPS / 29.21 ms`, `791 Draw Calls (776 instanced)`, `49 chunks / 49 tiles` sem sobreposicao, `F4` Free Cam, Estagio 6 prolongado com `0` ConsoleErrors / `0` OOM WASM) | Fluxo jogador real completo ponta-a-ponta, streaming `128m` sem crash WASM, UI XML integral e zero mock-data | Combate/quests `Game.dll`/`ScriptDLL64.dll` e malhas `.cgf` ausentes em NPCs sem geometria | `IMPLEMENTADO` |

---

## 3. Ultimas Execucoes de Testes Automatizados

- `cargo test --manifest-path launcher/Cargo.toml`: **14/14** testes aprovados (`0` falhas).
- `npm test` (`node --test --test-concurrency=1 tests`): **177/177** casos aprovados em `6` suites (`0` falhas, `0` skipped, `76.369,1 ms`).
