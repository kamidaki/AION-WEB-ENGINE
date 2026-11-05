# Contribution Guide & Explicit Pull Request Rules — AION WEB ENGINE

<p align="center">
  <a href="../../CONTRIBUTING.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Default" /></a>
  <a href="./CONTRIBUTING.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Pull_Requests-10_Mandatory_Rules-0ea5e9?style=flat-square&logo=github&logoColor=white" alt="10 Rules" />
  <img src="https://img.shields.io/badge/E2E_Tests-6%2F6_PASSED_Required-10b981?style=flat-square&logo=python&logoColor=white" alt="6/6 PASSED" />
  <img src="https://img.shields.io/badge/Docs-Bilingual_Sync_PT--BR_%2B_EN-6366f1?style=flat-square&logo=markdown&logoColor=white" alt="Bilingual Sync" />
  <img src="https://img.shields.io/badge/Visual-Zero_Emojis_%26_Zero_ASCII_Art-ef4444?style=flat-square" alt="Zero Emojis & Zero ASCII" />
  <img src="https://img.shields.io/badge/Commits-Minimal_Commit_Rule-f59e0b?style=flat-square" alt="Minimal Commit Rule" />
</p>

> [!CAUTION]
> **MANDATORY READING BEFORE SUBMITTING ANY CODE OR PULL REQUEST:**  
> 1. **NO TECHNICAL SUPPORT WILL BE PROVIDED:** This project is provided strictly *AS-IS* for testing and study (see [`SUPPORT.md`](./SUPPORT.md)).  
> 2. **IMMEDIATE REJECTION OF INCOMPLETE PRs:** Any Pull Request submitted without verified test output (`6/6 PASSED`), without complying with the **Minimal Commit Rule**, without declaring the exact Client version and SHA-256 DLL hashes, without declaring the Emulator version, without simultaneously updating `docs/` and `docs/en/`, containing emojis or ASCII art, or omitting the contributor's Discord username in the commit will be **closed and rejected immediately without review**.

<p align="center">
  <img src="../../assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. Contribution Workflow & Discord Chat Unlock Pipeline

<p align="center">
  <img src="../../assets/svg/discord-gate.svg" alt="Discord Contribution Gate" width="100%" />
</p>

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc', 'primaryBorderColor': '#38bdf8', 'lineColor': '#38bdf8'}}}%%
sequenceDiagram
    autonumber
    actor Dev as Contributor
    participant Local as Local Testbed (E2E Suite)
    participant GH as GitHub (Pull Request)
    participant Maintainer as Maintainer (@kamidaki)
    participant Discord as Official Discord Server

    Dev->>Local: Implements smallest effective change (Minimal Commit Rule)
    Dev->>Local: Executes python tests/run_all_tests.py
    Local-->>Dev: Output: 6/6 SUITES PASSED (100%)
    Dev->>Local: Updates documentation in docs/ and docs/en/ simultaneously
    Dev->>GH: Submits Commit + PR with Client-Version, DLL Hashes, Emulator-Version & Discord-User
    GH->>Maintainer: Triggers mandatory review via CODEOWNERS
    alt PR Complies with all 10 Explicit Rules and Minimal Commit Rule
        Maintainer->>GH: Approves and merges into main branch
        Maintainer->>Discord: Unlocks chat write permission for the declared Discord-User
    else PR Violates any rule, includes superfluous churn, or lacks test evidence
        Maintainer->>GH: Immediately closes and rejects the Pull Request
    end
```

---

## 2. The 10 Explicit Pull Request Rules

| # | Mandatory Rule | Technical Audit Requirement |
| :---: | :--- | :--- |
| **01** | **Strict Prohibition of Untested Code** | Never submit untested commits. Every PR must include the complete output of `python tests/run_all_tests.py` proving `6/6 PASSED`. |
| **02** | **Mandatory Client Version Declaration** | Explicitly state the exact Client version tested (e.g., `Aion Classic 5.0 EU — 5.0.2.6 bin64`) and the SHA-256 hashes of `Game.dll`, `CrySystem.dll`, and `CryPhysics.dll`. |
| **03** | **Mandatory Emulator Version & Mode Declaration** | State the Emulator revision used (e.g., `Aion Classic 5.0 — Java 25 LTS`) and verify behavior with the Emulator both **Online** (`2106`/`7777`) and **Offline** (native login failure modal). |
| **04** | **Mandatory Discord Username in Commit** | Include `Discord-User: @your_username` in the commit message footer and PR template to unlock Discord chat permissions after merge. |
| **05** | **Atomic Scope & Minimal Commit Rule** | Commits must contain strictly the smallest effective changes necessary to address the specific issue or implement the planned feature. Speculative modifications, premature optimizations, style churn, and large-scale rewrites are strictly prohibited. |
| **06** | **Zero Hardcoded Paths & Zero Secrets** | Never hardcode drive letters (`C:\`, `D:\`) or credentials in source files. All settings must be read from `aioncloud.properties`. |
| **07** | **Zero Emojis & Zero ASCII Art** | Never use emojis or ASCII art boxes in commits, Pull Requests, code comments, or `.md` files. Use Mermaid diagrams, GitHub alerts, and official SVG icons. |
| **08** | **Mandatory Bilingual Sync (`docs/` + `docs/en/`)** | No extra `.md` files may be placed in the root directory. Any documentation change must update **both** the default Brazilian Portuguese version (`docs/`, with accurate accents and orthography) and the optional English version (`docs/en/`) in the same PR. |
| **09** | **Strict Game Viewport Integrity (`web/index.html`)** | Never inject HTML menus, admin HUDs, or blue backgrounds over `<canvas id="aion-viewport">`. |
| **10** | **Zero Proprietary Binaries or Assets** | Never commit `.pak` files, original `.dll` binaries, `Aion.bin`, `.lib`, `.pdb`, or `toolchain/` and `target/` directories. |

---

## 3. Minimal Commit Rule & Scope Guidelines

> [!IMPORTANT]
> **Minimal Commit Rule Definition:**  
> Commits must contain only the smallest effective changes necessary to address the specific issue or implement the intended feature.
>
> 1. **Speculative Modifications Are Prohibited:** Do not add speculative code or abstractions for hypothetical scenarios that lack a reproducible test case or demonstrated bottleneck.
> 2. **Premature Optimizations Are Prohibited:** Apply optimizations only where supported by reproducible measurements rather than assumptions.
> 3. **Prohibition of Style Churn:** Avoid global reformatting, whitespace modifications on untouched lines, changing established indentation patterns, or deleting existing docstrings and comments.
> 4. **Prohibition of Unnecessary Rewrites:** Prefer simple, localized, maintainable fixes over expansive structural overhauls unless evidence demonstrates an architectural rewrite is indispensable.
> 5. **Line-by-Line Purpose:** Every line of code touched in a commit must have a clear, justifiable purpose directly tied to the primary objective.

### Conventional Commit Types

Adhere to the *Conventional Commits* specification:

- `feat`: Delimited new user-facing or architectural capability.
- `fix`: Targeted resolution of a specific defect or bug.
- `perf`: Measurable performance or resource consumption improvement.
- `refactor`: Structural code change that neither fixes a bug nor adds a feature (must be atomic and justified).
- `docs`: Documentation modifications (must remain synchronized across `docs/` and `docs/en/`).
- `test`: Addition, correction, or stabilization of test suites.
- `chore`: Routine maintenance, build system, dependency, or tooling updates.

### Recommended Scopes

- `manager`: Rust native GUI application (`Aion Game Cloud.exe`).
- `cloud`: Node.js gateway server, instance management, and admin REST APIs.
- `wasm`: WebAssembly engine, WebGL2 rendering pipeline, and emulation bridge.
- `web`: Frontend web client, JavaScript runtime, and canvas event layer.
- `config`: Client profiles, properties files, and PE DLL fingerprinting database.
- `tests`: Automated integration suites, E2E runners, and test fixtures.

---

## 4. Pre-Commit Verification Checklist

Before recording any Git commit, verify that all checklist items have been fulfilled:

```markdown
- [ ] 1. Clean Compilation: Rust manager compiles without warnings or errors (`cargo build --release` in `manager/`).
- [ ] 2. Binary Synchronized: Built executable has been refreshed at repository root (`Aion Game Cloud.exe`) if manager changed.
- [ ] 3. Complete Test Suite: `python tests/run_all_tests.py` reports `6/6 PASSED (100%)`.
- [ ] 4. Clean Process Table: No zombie or orphaned Node/Python/worker processes retain TCP ports (`18081` through `18085`).
- [ ] 5. Minimal Commit Rule Checked: `git diff` has been reviewed line-by-line; only necessary changes are staged.
- [ ] 6. Zero Emojis and Zero ASCII Art: Commit messages, code comments, and documentation are strictly compliant.
- [ ] 7. Bilingual Documentation Synchronized: Updates are reflected in both Brazilian Portuguese (`docs/`) and English (`docs/en/`).
- [ ] 8. Mandatory Footer Present: Commit message includes all required metadata headers.
```

---

## 5. Mandatory Commit Message Format

> [!IMPORTANT]
> Every commit submitted to this repository must follow the exact structure below, including the validation metadata footer:

```gitcommit
<type>(<scope>): <concise technical summary without emojis>

Detailed technical explanation of the issue resolved, architectural changes
made, and verified runtime behavior. Wrap lines at 72 characters maximum.

Client-Version: 5.0.2.6 (bin64)
Client-DLL-Hashes: Game.dll=e3104c18, CrySystem.dll=936c33b4, CryPhysics.dll=5026fc8c
Emulator-Version: Aion Classic 5.0 (Java 25 LTS)
Emulator-Mode-Tested: Online (2106/7777) + Offline Login Modal
Tests-Executed: python tests/run_all_tests.py (6/6 PASSED)
Docs-Synced: docs (pt-br) + docs/en
Discord-User: @your_discord_username
```

---

## 6. Branch, Remote & Push Guidelines

1. **Protected Main Branch:** The `main` branch is protected; changes must be merged through approved Pull Requests via `CODEOWNERS` (@kamidaki).
2. **Contextual Feature Branches:** Create well-named topic branches for independent changes (e.g., `fix/window-maximize-monitor`, `perf/web-viewport-debouncing`).
3. **Clean & Atomic Commits:** Do not bundle unrelated changes together. If solving multiple distinct issues, create atomic commits that each satisfy the Minimal Commit Rule.
4. **Pushing to Appropriate Remotes:** Push only to the designated target branch on the remote (`origin`). Never force-push (`--force`) to shared branches.

---

## 7. Quick Comparison: Acceptable vs. Unacceptable Submissions

| Acceptable Submission (Reviewable) | Unacceptable Submission (Immediate Closure) |
| :--- | :--- |
| Targeted commits strictly adhering to the Minimal Commit Rule. | Bloated commits with unsolicited refactoring or global formatting changes. |
| Pull Request containing full `6/6 PASSED` output from `python tests/run_all_tests.py`. | Pull Request without test logs or with failing test suites. |
| Complete declaration of Client version, SHA-256 DLL hashes, and Emulator version. | Omitting which client build or emulator revision was used for testing. |
| Simultaneous update of `docs/` (with proper Portuguese accents) and `docs/en/`. | Updating only one language, writing unaccented Portuguese, or adding root `.md` files. |
| Clean Mermaid diagrams, GitHub alerts, and official SVG platform badges. | Using emojis or ASCII art boxes/headers. |
