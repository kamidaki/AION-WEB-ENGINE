# Contribution Guide & Proportional Pull Request Flow — AION WEB ENGINE

English version: [Portuguese version](../../../CONTRIBUTING.md)

> [!IMPORTANT]
> **PROPORTIONAL PULL REQUEST POLICY & NON-NEGOTIABLE RULES:**
> 1. **Permanent Directive:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`. Rendering, audio, physics, and cryptography execute locally inside the browser via WebAssembly + WebGPU/WebGL2.
> 2. **Strict Repository Layout:** Development sources remain in [`Código Fonte - Aion Web Port/`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/), final standalone build artifacts in [`Compilação Final/`](../../../Compilação%20Final/), and tests/documentation/utilities in [`Documentos-Ferramentas-Utilidades/`](../../).
> 3. **Zero Proprietary Binaries in Git:** Never commit `.pak`, `.dll`, `Aion.bin`, `.lib`, or `.pdb` files (only open UI custom package [`z_UI_WebPort.pak`](../../ferramentas/customizacao-ui/z_UI_WebPort.pak) is tracked).
> 4. **Default Language:** Brazilian Portuguese (`PT-BR`) is canonical, paired optionally with `.en.md` translations cross-linked at the top.

---

## 1. Automated CI & PR Bot Flow

```mermaid
sequenceDiagram
    autonumber
    actor Dev as Contributor
    participant GH as GitHub Pull Request
    participant Bot as PR Bot (.github/scripts/pr_analyzer.py)
    participant CI as Proportional CI (.github/workflows/ci.yml)

    Dev->>GH: Opens Pull Request (docs-only or code change)
    GH->>Bot: Scans scope, secrets, hardcoded paths, and formatting
    alt Documentation-only PR (docs-only)
        CI-->>GH: Skips Node/Rust build suites (Fast-Track)
        Bot->>GH: Labels docs-only and submits automatic APPROVE
    else Code PR (backend, frontend, engine, launcher, tests)
        CI->>GH: Runs npm test (--prefix "Código Fonte - Aion Web Port") and cargo build
        Bot->>GH: Submits APPROVE once proportional checks pass
    end
```

---

## 2. Core Contribution Checks

- **Architectural Modularity:** Zero loose root files in `engine/src/`, zero files above `1,000` lines, and zero circular dependencies across `backend/`, `frontend/`, and `engine/`, enforced continuously by [`architecture_modularity.test.js`](../../testes/architecture_modularity.test.js).
- **Full Test Verification:** Functional changes must achieve 100% pass rates across [`Documentos-Ferramentas-Utilidades/testes/`](../../testes/) (`npm --prefix "Código Fonte - Aion Web Port" test` — 247 cases) and `cargo test --manifest-path "Código Fonte - Aion Web Port\launcher\Cargo.toml"` (14 cases).
- **Source vs Compiled Isolation:** Keep compiled binaries out of `Código Fonte - Aion Web Port/` and keep dev sources/tools out of `Compilação Final/`.
- **Zero Hardcoded Paths, Secrets, Emojis, or ASCII Art:** Verified automatically via `ConfigManager.runAutomatedAudit()` and PR tests.
- **Standalone Build Verification:** Validate production packaging with `cmd /c "Código Fonte - Aion Web Port\build and publish.bat"`.
