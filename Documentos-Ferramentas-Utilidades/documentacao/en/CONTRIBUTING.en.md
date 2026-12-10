# Contribution Guide, Development Line & Pull Requests — AION WEB ENGINE

Portuguese version (canonical): [Versão em Português (PT-BR)](../../../CONTRIBUTING.md)

> [!IMPORTANT]
> **MANDATORY DEVELOPMENT LINE & NON-NEGOTIABLE RULES:**
> 1. **Permanent Directive (Zero Streaming):** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`. All 3D rendering, physics, audio, asset decoding, and cryptography must run locally inside the browser via **WebAssembly (`C++20`) + WebGPU / WebGL 2.0**.
> 2. **Mandatory Initial Target — Aion Classic 5.0:** Current work focuses exclusively on making the engine stable and playable on the **Aion Classic 5.0 client and emulator** (Phases 1–3). Modular multi-version expansion (Retail NA/EU, Classic EU) belongs to **Phase 4** and must not derail the Classic 5.0 core.
> 3. **Strict Repository Layout:** Development code lives in [`Código Fonte - Aion Web Port/`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/), compiled standalone builds in [`Compilação Final/`](../../../Compilação%20Final/), and docs/RoadMap/tests/tools in [`Documentos-Ferramentas-Utilidades/`](../../).
> 4. **Zero Proprietary Binaries & Zero Secrets:** Never commit `.pak`, `.dll`, `Aion.bin`, `Aion.exe`, `.lib`, `.pdb`, real `.env` files, tokens, private webhooks, or local personal paths (`C:\Users\<user>\...`, `D:\AionClient\...`). There are zero `.pak` exceptions.
> 5. **Mandatory Communication Language (`PT-BR`):** Development discussions on the official Discord server ([`https://discord.gg/Sjdrsg3gcb`](https://discord.gg/Sjdrsg3gcb)) and canonical documentation/commits use **Brazilian Portuguese (`PT-BR`)**, keeping `.en.md` translations synchronized.

---

## 1. Proportional CI — Fast-Track vs Full Validation

| Change Type | Required Checks | Waived Checks | Bot & Auto-Approval |
| :--- | :--- | :--- | :--- |
| **Documentation (`docs-only`)**<br>`.md`, `.txt`, diagrams | Clean content (no secrets/personal paths) and valid links | `npm test`, `cargo test`, WASM build, strict PR title | Labeled `documentation` + `docs-only`, title standardized if needed, **automatic `APPROVE`** |
| **Web / Backend / Engine / Tests**<br>`backend/`, `frontend/`, `engine/`, `cloudflare/`, `testes/` | Conventional Commit title, development-line compliance, green `npm test` | Rust build (if `launcher/` untouched) | Labeled `area/*` + `size/*` + `kind/*`, **automatic `APPROVE`** once green |
| **Rust Launcher**<br>`Código Fonte - Aion Web Port/launcher/` | Conventional Commit title, green `cargo test` & `cargo build --release` | `npm test` (if JS/WASM untouched) | Labeled `area/launcher-rust`, **automatic `APPROVE`** once green |
| **External PR Touching `.github/`**<br>Workflows, CI scripts, `CODEOWNERS` | Static scan + mandatory human audit | — | Auto-approval disabled for public-repo security; requires `@kamidaki` manual review |
| **Administrator PRs (`@kamidaki`)** | Advisory diagnostic report preserved | Full admin immunity in CI workflows & PR Bot | Repository owner can open PRs and merge without being blocked by failing checks/tests |

---

## 2. Repository Automation (Dependabot, PR Bot, Labels & `/autofix`)

1. **Dependabot (`.github/dependabot.yml`):** Weekly automated dependency updates for `npm` (`Código Fonte - Aion Web Port`), `cargo` (`launcher`), `gradle` (`android-webview`), and `github-actions`.
2. **Hardened PR Review Bot (`pr-review-checks.yml` + `pr-bot-reviewer.yml`):**
   - Executes `pr_analyzer.py` strictly from the trusted base branch (`main`) so untrusted external forks cannot spoof check results.
   - Automatically applies `area/*`, `kind/*`, and `size/*` labels, blocks proprietary files/secrets/development-line violations, posts a single sticky summary comment, and submits `APPROVE` automatically when checks pass.
3. **`/autofix` Command (`pr-autofix.yml`):** Comment `/autofix` on non-fork PRs to mechanically fix `CRLF -> LF` in workflows/scripts, trailing whitespace, and EOF newlines using the trusted base-branch `pr_autofix.py`.
4. **Administrator Bypass (`@kamidaki`):** Matching the companion emulator repository, workflows (`ci.yml`, `commitlint.yml`, `pr-review-checks.yml`) and `pr_bot.js` ensure full owner bypass so the administrator can merge without being blocked by tests/validations.

---

## 3. Conventional Commits & Core Technical Standards

Use Conventional Commits for code PRs (`feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`, `security`, `l10n`):

- **Architectural Modularity:** Zero files > `1,000` lines across `backend/`, `frontend/`, and `engine/`, zero loose root files in `engine/src/`, and zero circular dependencies ([`architecture_modularity.test.js`](../../testes/architecture_modularity.test.js)).
- **100% Test Pass Rate:** Validate locally with `npm --prefix "Código Fonte - Aion Web Port" test` (`366+` tests) and `cargo test --manifest-path "Código Fonte - Aion Web Port\launcher\Cargo.toml"` (`14+` tests).
- **Mandatory Pre-Commit Security Guard (AI Agents & Contributors):** Before every commit/push, follow [`AGENTS.md`](../../../AGENTS.md), review `git diff --cached --name-only`, and run `node "Documentos-Ferramentas-Utilidades/ferramentas/security/pre_commit_guard.mjs"`.
- **Zero Hardcoded Paths, Secrets, Emojis, or ASCII Art:** Enforced by `ConfigManager.runAutomatedAudit()`, `pre_commit_guard.mjs`, and `pr_analyzer.py`.
- **Standalone Build Verification:** Validate packaging with `cmd /c "Código Fonte - Aion Web Port\build and publish.bat"`.
