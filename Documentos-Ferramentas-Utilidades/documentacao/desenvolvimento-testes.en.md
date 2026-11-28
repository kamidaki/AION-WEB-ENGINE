# Development, Testing & CI Governance — AION WEB ENGINE

English version: [Portuguese version](./desenvolvimento-testes.md)

---

## 1. Automated Verification Commands

All automated JS/WASM test suites live in [`Documentos-Ferramentas-Utilidades/testes/`](../testes/) (`247` Node/WASM tests + `14` Rust launcher tests), including permanent architectural and rendering fidelity guards:

- [`architecture_modularity.test.js`](../testes/architecture_modularity.test.js) + [`_modular_source_helper.js`](../testes/_modular_source_helper.js): enforce zero broken JS/CSS imports, zero circular dependencies, zero loose root files in `engine/src/`, zero files > 1,000 lines across `backend/`, `frontend/`, and `engine/`, zero emojis, and 100% preserved public facade exports.
- [`webgpu_and_pak_ui_fidelity.test.js`](../testes/webgpu_and_pak_ui_fidelity.test.js): verifies WebGPU `[0,1]` vs WebGL2 `[-1,1]` projection parity, skinned `vcolor` neutralization, authentic PAK 9-slice dialog chrome, and all `14` in-world hotkeys.

```powershell
# Run full Node.js + WASM + static audit test suite
npm --prefix "Código Fonte - Aion Web Port" test

# Run Rust desktop launcher unit tests
cargo test --manifest-path "Código Fonte - Aion Web Port\launcher\Cargo.toml"

# Run automated static security/path audit
node -e "import('./Código Fonte - Aion Web Port/backend/ConfigManager.js').then(m => console.log(m.ConfigManager.runAutomatedAudit('.')))"
```

## 2. Proportional CI & Repository Hardening

- `.github/workflows/ci.yml` triggers full Node/Rust validation only when code paths (`Código Fonte - Aion Web Port/`, `Compilação Final/`, `Documentos-Ferramentas-Utilidades/testes/`, `scripts/`) are modified, fast-tracking pure documentation PRs.
- `.github/scripts/pr_analyzer.py` blocks secrets, hardcoded personal paths, and proprietary `.pak`/`.dll`/`Aion.bin` binaries while preserving clean repository governance alongside `.github/CODEOWNERS`.
