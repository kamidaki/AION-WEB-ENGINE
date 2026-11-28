# Development, Testing & CI Governance — AION WEB ENGINE

English version: [Portuguese version](./desenvolvimento-testes.md)

---

## 1. Automated Verification Commands

All automated JS/WASM test suites live in [`Documentos-Ferramentas-Utilidades/testes/`](../testes/):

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
