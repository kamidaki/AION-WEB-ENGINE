# Matriz de Validação e Evidências Técnicas — AION WEB ENGINE

Versão em inglês: [English version](./matriz-validacao.en.md)

> [!CAUTION]
> **DIRETRIZ ABSOLUTA:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.

Esta matriz consolida as evidências verificáveis da base atual (pós-Etapas 1–8) e registra a entrega **`1.2.8`**.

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
| **`VAL-05`** | Build & Publicação Standalone | `cmd /c "Código Fonte - Aion Web Port\build and publish.bat"` | Sintaxe em `119` arquivos JS, grafo ESM em `91` módulos (`js/app.js` + `admin/admin.js`), `14/14` Rust, `247/247` Node/WASM, `0` achados de auditoria e relatório em [`relatorios/`](../relatorios/) | Ativo (v1.2.8) |
| **`VAL-06`** | Execução E2E URL-Only Chrome | Servidor standalone `Compilação Final/backend/server.js` + Chrome Headless (`WebGPU`, `WebGL2`, `/admin`) | Boot completo (`30/30` rotas HTTP 200), renderização `WebGPU` e `WebGL2`, montagem de PAKs (`data/ui/ui.pak`, `l10n/BRA/...`) e painel `/admin` com todas as 9 abas operacionais (`0` erros de console/página/rede) | Concluído |
