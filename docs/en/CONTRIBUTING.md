# Contribution Guide & Explicit Pull Request Rules — AION WEB ENGINE

<p align="center">
  <a href="../../CONTRIBUTING.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Default" /></a>
  <a href="./CONTRIBUTING.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Pull_Requests-10_Mandatory_Rules-0ea5e9?style=flat-square&logo=github&logoColor=white" alt="10 Rules" />
  <img src="https://img.shields.io/badge/Test_Suite-100%25_PASSED_Required-10b981?style=flat-square&logo=node.js&logoColor=white" alt="100% PASSED" />
  <img src="https://img.shields.io/badge/Official_Language-Portuguese_(PT--BR)-6366f1?style=flat-square&logo=markdown&logoColor=white" alt="Language PT-BR" />
  <img src="https://img.shields.io/badge/Visual-Zero_Emojis_%26_Zero_ASCII_Art-ef4444?style=flat-square" alt="Zero Emojis & Zero ASCII" />
  <img src="https://img.shields.io/badge/Commits-Minimal_Commit_Rule-f59e0b?style=flat-square" alt="Minimal Commit Rule" />
</p>

> [!CAUTION]
> **MANDATORY READING BEFORE SUBMITTING ANY CODE OR PULL REQUEST:**  
> 1. **NO TECHNICAL SUPPORT WILL BE PROVIDED:** This project is provided strictly *AS-IS* for testing and study (see [`SUPPORT.md`](./SUPPORT.md)).  
> 2. **OFFICIAL CONTRIBUTION LANGUAGE IS PORTUGUESE (PT-BR):** In accordance with project governance (Phase 8), all contributions, commit messages, issues, and PR descriptions must be written in **Brazilian Portuguese**. Submissions in other languages will be rejected.  
> 3. **THE AION WEB PORT IS THE REFERENCE ARCHITECTURE:** External emulators and clients must adapt to the Port, never the other way around. Pull Requests modifying core architecture for private third-party emulators are strictly prohibited.  
> 4. **IMMEDIATE REJECTION OF INCOMPLETE PRs:** Any Pull Request submitted without verified test output (`npm test` 100% passed), without complying with the **Minimal Commit Rule**, containing emojis or ASCII art, or omitting the contributor's Discord username in the commit will be **closed and rejected immediately without review**.

<p align="center">
  <img src="../../public/assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. Contribution Workflow & Discord Chat Unlock Pipeline

```mermaid
sequenceDiagram
    autonumber
    actor Dev as Contributor
    participant Local as Local Testbed (npm test)
    participant GH as GitHub (Pull Request)
    participant Maintainer as Maintainer (@kamidaki)
    participant Discord as Official Discord Server

    Dev->>Local: Implements smallest effective change (Minimal Commit Rule)
    Dev->>Local: Executes npm test (68/68 passed)
    Local-->>Dev: Output: 100% SUITES PASSED
    Dev->>Local: Updates documentation in docs/ and docs/en/ simultaneously
    Dev->>GH: Submits Commit in Portuguese with Discord-User in footer
    GH->>Maintainer: Triggers mandatory review via CODEOWNERS
    alt PR Complies with all 10 Explicit Rules and Preserves Architecture
        Maintainer->>GH: Approves and merges into main branch
        Maintainer->>Discord: Unlocks chat write permission for the declared Discord-User
    else PR Violates rules, alters core architecture for private emulator, or fails tests
        Maintainer->>GH: Immediately closes and rejects the Pull Request
    end
```

---

## 2. The 10 Explicit Pull Request Rules

| # | Mandatory Rule | Technical Audit Requirement |
| :---: | :--- | :--- |
| **01** | **Strict Prohibition of Untested Code** | Never submit untested commits. Every PR must include verified test logs proving `npm test` passed 100%. |
| **02** | **The Port is the Architectural Reference** | External emulators must adapt to **AION WEB PORT**. PRs adapting core engine architecture for single-user emulators are forbidden. |
| **03** | **Official Language in Portuguese (PT-BR)** | All commit titles, comments, PR descriptions, and technical interactions must be written in Brazilian Portuguese. |
| **04** | **Mandatory Discord Username in Commit** | Include `Discord-User: @your_username` in the commit message footer and PR template to unlock Discord chat permissions after merge. |
| **05** | **Atomic Scope & Minimal Commit Rule** | Commits must contain strictly the smallest effective changes necessary to address the specific issue. Speculative modifications or large-scale rewrites are forbidden. |
| **06** | **Zero Hardcoded Paths & Zero Secrets** | Never hardcode drive letters (`C:\`, `D:\`) or credentials in source files. All settings must be read from `.env` (based on `.env.example`). |
| **07** | **Zero Emojis & Zero ASCII Art** | Never use emojis or ASCII art boxes in commits, Pull Requests, code comments, or `.md` files. Use Mermaid diagrams, GitHub alerts, and official SVG platform badges. |
| **08** | **Modular Documentation (`docs/` + `docs/en/`)** | No loose `.md` files may be placed in the repository root. Any documentation change must update the default Portuguese version (`docs/`) and English mirror (`docs/en/`). |
| **09** | **Strict Viewport Integrity** | Never compromise the clean presentation of the web player canvas or inject unwanted telemetry into the player screen. |
| **10** | **Zero Proprietary Binaries or Game Clients (BYOC)** | Never commit `.pak` files, original game binaries (`Aion.bin`, `Game.dll`), or private emulator files. BYOC policy is strictly enforced. |

---

## 3. Minimal Commit Rule & Scope Guidelines

> [!IMPORTANT]
> **Minimal Commit Rule Definition:**  
> Commits must contain only the smallest effective changes necessary to address the specific issue or implement the intended feature.

### Conventional Commit Scopes

- `launcher`: Rust native GUI application (`Aion Web Port.exe`).
- `server`: Node.js host engine, session management, and admin REST APIs.
- `web`: Frontend web client (`public/`), WebGPU/WebGL2 rendering pipeline.
- `docs`: Documentation modifications.
- `tests`: Automated integration suites.
