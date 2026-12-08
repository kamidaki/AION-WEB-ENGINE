# Matriz de Validação e Evidências Técnicas — AION WEB ENGINE

Versão em inglês: [English version](./matriz-validacao.en.md)

> [!CAUTION]
> **DIRETRIZ ABSOLUTA:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.

Esta matriz consolida as evidências verificáveis da base atual (Etapas 1–7 validadas ao vivo em paridade visual/funcional contra o emulador Classic 5.0) e registra a entrega **`1.2.9`**.

---

## 1. Ambiente de Referência Validado

- **Sistema Operacional:** Microsoft Windows x64
- **Runtimes:** Node.js, Rust / Cargo (`aion_web_engine.exe`), Emscripten SDK + CMake + Ninja, Python 3
- **Auditoria Estática:** `ConfigManager.runAutomatedAudit()` + suítes ESM em [`Documentos-Ferramentas-Utilidades/testes/`](../testes/)
- **Engenharia Reversa:** REA CLI/MCP + Ghidra `12.1.4` sobre binários externos de referência (fora do Git)

---

## 2. Evidências Base Verificadas

| ID | Alvo | Comando | Evidência Registrada | Status |
| :--- | :--- | :--- | :--- | :---: |
| **`VAL-01`** | Suíte Node + CryEngine WASM + Arquitetura | `npm --prefix "Código Fonte - Aion Web Port" test` | Cobertura completa das Etapas 1–8, fidelidade WebGPU/PAK UI, XML UI, VFX, segurança pública e guarda modular de `backend/`, `frontend/` e `engine/` (`280+` casos em `testes/`, 0 ciclos, 0 arquivos > 1.000 L) | Ativo |
| **`VAL-02`** | Suíte Rust Launcher | `cargo test --manifest-path "Código Fonte - Aion Web Port\launcher\Cargo.toml"` | Validação de `.env`, Cloudflare tunnel, shutdown e perfis (`14/14` casos na base) | Ativo |
| **`VAL-03`** | Auditoria REA PE64/JS | `rea` (`inspect_pe_imports`, `inspect_native_exports`, `analyze_function`) | `STYPE_HOLE = 0x3Fu`, `CVisAreaManager`, stream HTML `0x81` (`0xed3d8` em `CrySystem.dll`) e `Version.dll` | Concluído |
| **`VAL-04`** | Build C++20 CryEngine -> WASM | `cmd /c "Código Fonte - Aion Web Port\engine\build_wasm.bat"` | Compila `56` módulos em `engine/src/{core,graphics,animation,physics,data,media,net,exports}/` gerando `Compilação Final/frontend/wasm/aion_cryengine.wasm` (`-O3 -flto -msimd128`, `MAXIMUM_MEMORY=2GB`, `374` exports) | Ativo |
| **`VAL-05`** | Build & Publicação Standalone | `cmd /c "Código Fonte - Aion Web Port\build and publish.bat"` | Sintaxe em `149` arquivos JS, grafo ESM recursivo (`js/app.js` + `admin/admin.js`), `14+` Rust, `280+` Node/WASM, `0` achados de auditoria e relatório em [`relatorios/`](../relatorios/) | Ativo (v1.2.9) |
| **`VAL-06`** | Paridade Visual/Funcional Ao Vivo (Lobby + Sanctum Gate `lc1a` / `dc1a`) | Host standalone + Emulador Aion Classic 5.0 (`LoginServer` `:2106`, `GameServer-GameForge` `:7777`, `ChatServer` `:10241`) + Navegador WebGPU (`1280x720`) | Validação ao vivo lado a lado com `Aion0000.jpg` e `Aion0006.jpg`: Splash/Loading com dicas localizadas, Login 3D (`119 FPS`), EULA, Servidores, Santuário + exclusão, Criação 3 passos (`76B`), Sanctum Gate `lc1a` (`39–49 FPS` com VFS O(1), SkyDome multicamada, sombras CSM, BGM nativa, Studio Portrait 3D frontal em fundo safira, ícones `.dds` O(1) em Inventário `[I]` 9x3 + Perfil `[P]` aba `Info`, Radar `NewMap` 639 m, chat flutuante sem sobreposição, Target Frame + anel dourado, Skills `[K]`, Quests `[J]`, Mapa `[M]`, Menu `[O]`) com `0` erros de console e `0` falhas HTTP (`50/50`). | Concluído no Escopo Base (v1.2.9) |
| **`VAL-07`** | Pendências de Paridade Total & Multiplataforma (Fases 1–12) | Auditoria de `Version.dll`, testes reais de combate (`.goto poeta` / Inggison Dummy), XML/`font/` nativo, `Fly Gauge` real, visibilidade condicional, Options/Fullscreen nativos, gate pré-boot, Discord Activity, `L10N/MOB` mobile & APK WebView | Fases 1–12 concluídas e validadas ao vivo em WebGPU, WebGL2 e Mobile `L10N/MOB`; mantidos abertos apenas build físico `.apk` (aguardando Android SDK), hardware físico iOS Safari, walk-up visual dedicado em costa aberta Poeta/Verteron e Hi-Z occlusion culling. | Concluído com Limitações Documentadas |
| **`VAL-08`** | Missão AAA+ — UI XML, 12 Resoluções, Efeitos Centralizados & Pipeline Global Personagens/NPCs | `build and publish.bat` + `aaa_plus_xml_effects_char_parity.test.js` + `compare_visual_parity.mjs` + QA Ao Vivo 12 Resoluções | **`280/280`** `npm test`, **`14/14`** `cargo test`, **`0`** achados em `ConfigManager.runAutomatedAudit`, **`149`** arquivos JS válidos, **`0`** OOB e **`0`** colisões comprovados ao vivo nas 7 resoluções Desktop (`1280x720..3840x2160`, `193 FPS` WebGPU) e 5 resoluções Mobile Portrait/Landscape (`360x640..915x412`, `201 FPS` WebGPU), `0` erros de console, `lfch_a001_helmet.cgf` e `lfac_c001_earring.cgf` carregando `ok=1` na cabeça/orelha no WASM e comparação objetiva SSIM/MAE (`Game Menu MAE 17.34 / ΔLuma -1.6`). | Aprovado e Validado (v1.2.9) |
