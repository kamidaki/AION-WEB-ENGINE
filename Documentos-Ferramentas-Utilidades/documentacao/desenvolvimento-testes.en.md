# Development, Testing & CI Governance — AION WEB ENGINE

Portuguese version (canonical): [Versão em Português (PT-BR)](./desenvolvimento-testes.md)

---

## 1. Automated Verification Commands

All automated JS/WASM/Security test suites live in [`Documentos-Ferramentas-Utilidades/testes/`](../testes/) (`280+` Node/WASM tests + `14+` Rust launcher tests), including permanent architectural, security, and visual-parity guards:

- [`architecture_modularity.test.js`](../testes/architecture_modularity.test.js) + [`_modular_source_helper.js`](../testes/_modular_source_helper.js): enforce zero broken JS/CSS imports, zero circular dependencies, zero loose root files in `engine/src/`, zero files > `1,000` lines across `backend/`, `frontend/`, and `engine/`, zero Unicode emojis, and 100% preserved public facade exports.
- [`webgpu_and_pak_ui_fidelity.test.js`](../testes/webgpu_and_pak_ui_fidelity.test.js) & [`aaa_plus_xml_effects_char_parity.test.js`](../testes/aaa_plus_xml_effects_char_parity.test.js): verify WebGPU/WebGL2 projection parity, declarative XML UI schema/inheritance across 12 resolutions, `VisualEffectsManager`, global character/NPC WASM loading, and objective SSIM/MAE parity metrics.
- [`administrative_migration_and_security.test.js`](../testes/administrative_migration_and_security.test.js), [`cloud_isolation_and_telemetry.test.js`](../testes/cloud_isolation_and_telemetry.test.js), and [`public_release_security_governance.test.js`](../testes/public_release_security_governance.test.js): verify admin anti-CSRF/CORS lockdown, mutable env allowlist, `/api/update/status` token scrubbing, `/api/setup/*` path masking, `/ws/aion` upgrade GeoIP/WAF filtering, `cloudflare/worker.js`, `pr_analyzer.py` (zero `.pak` exceptions & development-line enforcement), and `pr_bot.js` admin bypass.

```powershell
# Run full Node.js + WASM + security + static audit test suite
npm --prefix "Código Fonte - Aion Web Port" test

# Run Rust desktop launcher unit tests
cargo test --manifest-path "Código Fonte - Aion Web Port\launcher\Cargo.toml"

# Run automated static security/path audit
node -e "import('./Código Fonte - Aion Web Port/backend/ConfigManager.js').then(m => console.log(m.ConfigManager.runAutomatedAudit('.')))"
```

---

## 2. Public Repository Governance & Proportional CI (`.github/`)

- **Dependabot (`.github/dependabot.yml`):** Weekly dependency updates across `npm`, `cargo` (`launcher/`), `gradle` (`android-webview/`), and `github-actions`.
- **Proportional CI & `docs-only` Fast-Track (`.github/workflows/ci.yml` + `commitlint.yml`):** Pure documentation edits skip Node/Rust test suites and receive fast-track automated approval.
- **Hardened PR Review Bot (`pr-review-checks.yml` + `pr-bot-reviewer.yml`):**
  - Checks out `pr_analyzer.py` and `pr_autofix.py` strictly from the trusted base branch (`main`) to prevent fork-PR spoofing in a public repository.
  - Applies area/kind/size labels, blocks `.pak`/`.dll`/`.lib`/`.pdb`/`Aion.bin`/`.env` (zero exceptions), detects secrets and personal local paths, enforces the mandatory development line (blocks game streaming / removed legacy components), and automatically approves passing PRs.
  - External PRs touching `.github/workflows/`, `.github/scripts/`, or `.github/CODEOWNERS` never auto-approve and require `@kamidaki` manual review.
- **Administrator Bypass (`@kamidaki`):** Matching the companion emulator repository, workflows (`ci.yml`, `commitlint.yml`, `pr-review-checks.yml`) and `pr_bot.js` grant full owner immunity so the administrator can open PRs and merge without being blocked by checks/tests.
- **Recommended GitHub Repository Settings:**
  1. **Settings -> Actions -> General:** Enable **Allow GitHub Actions to create and approve pull requests**.
  2. **Settings -> Rules / Branch protection (`main`):** Require PRs and status checks while adding **Repository admin (`@kamidaki`)** to the **Bypass list**.
  3. **Settings -> Code security:** Enable **Dependabot alerts**, **Dependabot security updates**, **Secret scanning**, and **Push protection**.
