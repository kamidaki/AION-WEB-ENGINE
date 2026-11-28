# Matriz de Validação e Evidências Técnicas — AION WEB ENGINE

Versão em inglês: [English version](./matriz-validacao.en.md)

> [!CAUTION]
> **DIRETRIZ ABSOLUTA:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.

Esta matriz consolida as evidências verificáveis da base atual (pós-Etapas 1–8) e registra a entrega **`1.2.7`**.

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
| **`VAL-01`** | Suíte Node + CryEngine WASM | `npm --prefix "Código Fonte - Aion Web Port" test` | Cobertura completa das Etapas 1–8 (`235/235` casos na suíte original reorganizada em `testes/`) | Ativo |
| **`VAL-02`** | Suíte Rust Launcher | `cargo test --manifest-path "Código Fonte - Aion Web Port\launcher\Cargo.toml"` | Validação de `.env`, Cloudflare tunnel, shutdown e perfis (`14/14` casos na base) | Ativo |
| **`VAL-03`** | Auditoria REA PE64/JS | `rea` (`inspect_pe_imports`, `inspect_native_exports`, `analyze_function`) | `STYPE_HOLE = 0x3Fu`, `CVisAreaManager`, stream HTML `0x81` (`0xed3d8` em `CrySystem.dll`) e `Version.dll` | Concluído |
| **`VAL-04`** | Build C++20 CryEngine -> WASM | `cmd /c "Código Fonte - Aion Web Port\engine\build_wasm.bat"` | Gera `Compilação Final/frontend/wasm/aion_cryengine.wasm` (`-O3 -flto -msimd128`, `MAXIMUM_MEMORY=2GB`, `374` exports) | Ativo |
| **`VAL-05`** | Build & Publicação Standalone | `cmd /c "Código Fonte - Aion Web Port\build and publish.bat"` | Compilação completa, verificação integral do grafo ESM standalone (`Compilação Final/frontend/js/wasm/`), testes (`236/236`) e relatório em [`relatorios/`](../relatorios/) | Ativo (v1.2.7) |
| **`VAL-06`** | Execução E2E URL-Only Chrome | Servidor standalone `Compilação Final/backend/server.js` + Navegador WebGPU/WebGL2 | Boot completo de `/sw.js`, `/js/wasm/CryEngineWasmClient.js`, `aion_cryengine.wasm`, montagem de PAKs (`data/ui/ui.pak`, `l10n/BRA/...`) e renderização real de `UI_Login.xml` (`0` erros) | Concluído |
