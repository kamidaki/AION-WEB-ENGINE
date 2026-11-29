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
| **`VAL-01`** | Suíte Node + CryEngine WASM + Arquitetura | `npm --prefix "Código Fonte - Aion Web Port" test` | Cobertura completa das Etapas 1–8, fidelidade WebGPU/PAK UI e guarda modular de `backend/`, `frontend/` e `engine/` (`247/247` casos em `testes/`, 0 ciclos, 0 arquivos > 1.000 L) | Ativo |
| **`VAL-02`** | Suíte Rust Launcher | `cargo test --manifest-path "Código Fonte - Aion Web Port\launcher\Cargo.toml"` | Validação de `.env`, Cloudflare tunnel, shutdown e perfis (`14/14` casos na base) | Ativo |
| **`VAL-03`** | Auditoria REA PE64/JS | `rea` (`inspect_pe_imports`, `inspect_native_exports`, `analyze_function`) | `STYPE_HOLE = 0x3Fu`, `CVisAreaManager`, stream HTML `0x81` (`0xed3d8` em `CrySystem.dll`) e `Version.dll` | Concluído |
| **`VAL-04`** | Build C++20 CryEngine -> WASM | `cmd /c "Código Fonte - Aion Web Port\engine\build_wasm.bat"` | Compila `56` módulos em `engine/src/{core,graphics,animation,physics,data,media,net,exports}/` gerando `Compilação Final/frontend/wasm/aion_cryengine.wasm` (`-O3 -flto -msimd128`, `MAXIMUM_MEMORY=2GB`, `374` exports) | Ativo |
| **`VAL-05`** | Build & Publicação Standalone | `cmd /c "Código Fonte - Aion Web Port\build and publish.bat"` | Sintaxe em `120` arquivos JS, grafo ESM recursivo (`js/app.js` + `admin/admin.js`), `14/14` Rust, `247/247` Node/WASM, `0` achados de auditoria e relatório em [`relatorios/`](../relatorios/) | Ativo (v1.2.9) |
| **`VAL-06`** | Paridade Visual/Funcional Ao Vivo (Etapas 1–7) | Host standalone + Emulador Aion Classic 5.0 (`LoginServer` `:2106`, `GameServer-GameForge` `:7777`, `ChatServer` `:10241`) + Navegador WebGPU (`1280x720`) | Validação ao vivo lado a lado com `Aion0000`–`Aion0040`: Login 3D, Servidor, Santuário, Criação (Facção/Classe/Customizador), Mundo `dc1a` com física de escadas e 47 trimeshes, Perfil/Skills/Quests/Mapa/Menu, Combate (castbar, VFX 3D, buffs limpos, cooldown sweeps, Target Frame real, decalques carmesim/verde, picking 3D, NPCs humanoides 3D armados e diálogo `0x81` via `F`) com `0` erros de console e `0` requisições com falha (`50/50`) | Concluído (v1.2.9) |
