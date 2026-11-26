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

## 2. Matriz de Evidencias (Fases 1–8 Verificadas)

| ID | Alvo / Suite | Comando / Ferramenta | Resultado Observado | O que Realmente Valida | O que NAO Valida | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `VAL-01` | Suite Node + CryEngine WASM (`tests/`) | `node --test --test-concurrency=1 tests` | `166` testes aprovados (`0` falhas, `0` skipped) em `6` suites + suites individuais | Controle de sessoes, fila, seguranca HTTP/WS, zero emojis, ZERO streaming/mock, VFS real + L10N, cena `Levels/login`, `UI_Login.xml`, adaptadores `WebCompatibilityAdapter` e perfis multi-versao | Gameplay in-game pos-selecao | `IMPLEMENTADO` |
| `VAL-02` | Suite Unitaria do Launcher Rust (`launcher/`) | `cargo test --manifest-path launcher/Cargo.toml` | `14/14` testes aprovados (`0` falhas) | Config `.env`, Cloudflare tunnel, maquina de desligamento, auto-update, perfis multi-versao (`Classic`, `Aion48LostAcademy`, `GenericAion`) | Runtime UI Win32 interativo | `IMPLEMENTADO` |
| `VAL-03` | Inspecao PE / Exports / Imports + `Version.dll` via REA | REA `inspect_desktop_application`, `inspect_pe_imports`, `inspect_native_exports`, `search_strings`, `analyze_function` | `Cry3DEngine.dll`, `TextEngine.dll`, `Version.dll` (`sha256: 1325a5...`, `25` exports) auditados | Classificacao Win32-obsoleto vs regras adaptadas em [WebCompatibilityAdapter.js](../public/js/net/WebCompatibilityAdapter.js) (`ip_fix`, `multiserver_fix`, `quna_fix`) | Desempacotamento completo de `Game.dll` | `IMPLEMENTADO` |
| `VAL-04` | Compilacao CryEngine C++ real -> `.wasm` | `cmd /c scripts\build_wasm.bat` (`emcmake.exe cmake` + Ninja + `em++ 7.0.1`) | `public/wasm/aion_cryengine.wasm` (`1.557.154` B) e `.js` (`80.597` B) compilados | VFS prioritario/CD-only, `0x0747`/`0x0750`/DDS/H32/`brush.lst`, `CryAnimation`, `CryPhysics`, `CryFont`, `CryInput`, `CrySoundAion`, `Lua 4.1`, `AionXmlAion`, `AionNetAion` (`SM_QUNA_BALANCE`) | Combate/quests `Game.dll` | `IMPLEMENTADO` |
| `VAL-05` | Cena Autentica `Levels/login` + `UI_Login.xml` (Fases 4–6) | `tests/vfs_and_l10n.test.js`, `tests/login_scene_render.test.js`, `tests/ui_login_renderer.test.js` | Carrega `Camera_Login_07`, `hdp_daylight` SkyBox, `SkyDome_GAb1_01.cgf`, 6 billboards, `login_bgm-main.ogg`, skins/presets `UI_Login.xml`, fonte `AIONAtreia.ttf`, strings `BRA` e tratamento graceful de LoginServer offline | Fluxo integral de login nativo sem mock/showcase | Autenticacao contra MySQL/LoginServer externo vivo | `IMPLEMENTADO` |
| `VAL-06` | Protocolo AION + `/ws/aion` + Adaptadores Web (`Fase 7` / `Fase 8`) | `tests/fase5_protocol_and_xml.test.js`, `tests/web_compatibility_adapter.test.js`, `tests/multi_version_profiles.test.js` | Blowfish/XORPass/RSA `'WEBP'`, `SM_KEY`/Rolling-XOR, Quna `0x11B`/`0x10B`, multi-GS porta `7779`, redirecionamento `ip_fix`, allowlist WS->TCP e endpoints `/api/profiles` + `/api/vfs/config` | Fidelidade de criptografia/protocolo e arquitetura independente de versao | Pacotes avancados in-game | `IMPLEMENTADO` |
| `VAL-07` | Runtime WebGPU / WebGL2 ao vivo + `UI_Login.xml` + `Aion Web Port.exe` (`Fases 9–10`) | Servidor `node server/server.js` (`PORT=3199`, BYOC `D:\GameForge\aionclassic`) + Chromium real (`/` e `/?renderer=webgl2`) + smoke test `.exe` | `0` erros no console, `0` erros HTTP `4xx/5xx`, `0` `/api/game/frame`; carregamento real de `Levels/login/` + `UI_Login.xml` (`Conta`, `Senha`, `OK`, `Registrar-se`, `Mudar Senha`, `Opções`, `Créditos`, `Sair`); submit de credenciais exibe modal `Conectar: Não é possível conectar-se ao servidor de login.`; `Aion Web Port.exe` inicializou com janela `AION WEB PORT — AION WEB ENGINE` | Execucao completa ponta-a-ponta do cliente Web + executavel release | Autenticacao completa contra emulador externo em execucao | `IMPLEMENTADO` |

---

## 3. Ultimas Execucoes de Testes Automatizados

- `cargo test --manifest-path launcher/Cargo.toml`: **14/14** testes aprovados (`0` falhas).
- `node --test --test-concurrency=1 tests`: **166/166** casos aprovados (`0` falhas, `0` skipped).
