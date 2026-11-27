# Matriz de Validacao e Evidencias de Testes

> [!CAUTION]
> **DIRETRIZ ABSOLUTA:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.  
> BYOC e utilizado apenas durante o desenvolvimento; na operacao final apenas o HOST precisa do CLIENT e o jogador final apenas acessa a URL no navegador.

Esta matriz registra as execucoes reais realizadas e observadas neste workspace (**AION WEB PORT / AION WEB ENGINE**).

---

## 1. Ambiente de Validacao Verificado

- **SO:** Microsoft Windows x64
- **Workspace:** `D:\AION CLASSIC - BROWSER PORT`
- **Node.js / Rust / Python:** Node LTS/Current, `rustc` / `cargo`, Python 3
- **Cliente de Referencia no Host (Desenvolvimento):** `AION Classic 5.0` (arquitetura multi-versao via perfis)
- **Emscripten SDK + Ninja:** `emcc` / `em++` (`scripts\build_wasm.bat` -> `engine-wasm/build-wasm`)
- **REA CLI / MCP:** `C:\tools\rea` + Ghidra `12.1.4` em `C:\tools\ghidra_12.1.4_PUBLIC`

---

## 2. Matriz de Evidencias Verificadas

| ID | Alvo / Suite | Comando / Ferramenta | Resultado Observado | O que Realmente Valida | O que Falta para 100% MMORPG | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `VAL-01` | Suite Node + CryEngine WASM (`tests/`) | `npm test` (`node --test --test-concurrency=1 tests`) | `100%` dos casos aprovados (`0` falhas) | Isolamento de sessoes no Host, VFS Range 206 + merge L10N, perfis graficos, variantes shader + VRAM, cena `Levels/login` + VFX + luzes pontuais, animacoes `IDLE/RUN` + `AnimationController`, loading `.dds`, XML UI/HUD base, keepalive `CM_PING`, terreno H32 + `brush.lst`/`objects.lst` + `.cgf` `MTL_MULTI`, GPU instancing, `VisibilityCuller`, `WorldStreamingManager`, adaptadores e perfis | Combate, skills, inventario e quests pos-spawn | `IMPLEMENTADO` |
| `VAL-02` | Suite Unitaria do Launcher Rust (`launcher/`) | `cargo test --manifest-path launcher/Cargo.toml` | `14/14` testes aprovados (`0` falhas) | Config `.env`, Cloudflare tunnel, maquina de desligamento, auto-update, perfis multi-versao | — | `IMPLEMENTADO` |
| `VAL-03` | Inspecao PE / Exports / Imports / RTTI via REA | REA `inspect_pe_imports`, `inspect_native_exports`, `search_strings`, `analyze_function`, `analyze_javascript_application` | Todas as 14 DLLs de `bin64/` + `Version.dll` + `public/js/` auditadas (ver `DOC/02`) | Evidencias forenses dos subsistemas nativos e regras adaptadas em [WebCompatibilityAdapter.js](../public/js/net/WebCompatibilityAdapter.js) | Implementacao clean-room dos fluxos restantes de `Game.dll` e `ScriptDLL64.dll` | `IMPLEMENTADO` |
| `VAL-04` | Compilacao CryEngine C++ real -> `.wasm` (incl. PRs #1 e #2) | `cmd /c scripts\build_wasm.bat` | `public/wasm/aion_cryengine.wasm` (`1.641.431` B) compilado (`MAXIMUM_MEMORY=2147483648` `2 GB`) | Sub-materiais globais `MTL_MULTI`, camadas de detalhe de terreno por `surfaceId`, leitura dos `76` bytes de `PlayerAppearance` em `SM_CHARACTER_LIST`, `10` slots esqueleto, `RemapSlotLinksToSkeleton` (`Bip01 Head`), tintura `_mask.dds`, backface culling `twoSided` e cache/prewarm de clips `.caf` | Pool multi-entidade de animacao, `PE_LIVING`/`CTriMesh`, `CryMovie` e catalogos completos | `IMPLEMENTADO` |
| `VAL-05` | Fluxo Autenticado ao Vivo (`:2106`/`:7777`) | Servidor Host Node.js + navegador Chromium WebGPU/WebGL2 | `0` erros de console/WASM; Login -> Selecao de Servidor -> Santuario 3D -> Criacao -> Entrada em `Poeta` (`lf1`) e `Sanctum` (`lc1`) | Criptografia RSA/Blowfish/XOR, carregamento espacial de chunks `128m`, UI XML `0x80`, videos `.bik -> .mp4` `Range 206` | Cards ilustrados no Server Select, 8 slots completos, customizacao interativa 76B e gameplay MMORPG | `IMPLEMENTADO` |
