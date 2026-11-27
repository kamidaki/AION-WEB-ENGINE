# Contribution Guide & Proportional Pull Request Flow — AION WEB ENGINE

<p align="center">
  <a href="../../CONTRIBUTING.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Default" /></a>
  <a href="./CONTRIBUTING.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Pull_Requests-Proportional_Fast--Track-0ea5e9?style=flat-square&logo=github&logoColor=white" alt="Fast-Track" />
  <img src="https://img.shields.io/badge/PR_Bot-Automated_Review_%26_Approve-10b981?style=flat-square&logo=githubactions&logoColor=white" alt="PR Bot" />
  <img src="https://img.shields.io/badge/Official_Language-Portuguese_(PT--BR)-6366f1?style=flat-square&logo=markdown&logoColor=white" alt="Language PT-BR" />
  <img src="https://img.shields.io/badge/Visual-Zero_Emojis_%26_Zero_ASCII_Art-ef4444?style=flat-square" alt="Zero Emojis & Zero ASCII" />
</p>

> [!IMPORTANT]
> **PROPORTIONAL PULL REQUEST POLICY & ARCHITECTURAL RULES:**
> 1. **Simple PRs Welcome (`docs-only` Fast-Track):** Documentation fixes, typo corrections, or even single-word improvements do **not** run `npm test` or Rust builds and are automatically reviewed and approved (`APPROVE`) by our GitHub Actions PR Bot (`pr-bot-reviewer.yml`).
> 2. **Code PRs (`engine-wasm/`, `public/`, `server/`, `launcher/`):** Automatically validated against `npm test` and reviewed by the PR Bot.
> 3. **Permanent Directive:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.
> 4. **BYOC Scope & Official Phases:** BYOC (*Bring Your Own Client*) is used **only during development** (keeping zero proprietary assets in Git). Official roadmap phases: `1 - Fazer a portabilidade web funcionar 100%`; `2 - Modificar para que só o HOST precise do CLIENT`; `3 - Garantir que o jogador final só precisará acessar a URL para jogar.`; `4 - Garantir que o web port esteja funcionando normalmente como mmorpg, igual era no cryengine windows, só que 100% no navegador`.

<p align="center">
  <img src="../../public/assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. Automated PR Review & Auto-Approval Flow

```mermaid
sequenceDiagram
    autonumber
    actor Dev as Contributor
    participant GH as GitHub Pull Request
    participant Bot as Automated PR Bot (pr_analyzer.py + pr_bot.js)
    participant CI as Proportional CI (ci.yml)

    Dev->>GH: Opens Pull Request (docs-only edit or code change)
    GH->>Bot: Inspects changed scope, formatting, and safety rules
    alt Documentation-only PR (docs-only)
        CI-->>GH: Skips heavy Node/Rust suites (Fast-Track)
        Bot->>GH: Applies docs-only + bot/approved labels and submits formal APPROVE
    else Code PR (engine-wasm, public, server, launcher)
        CI->>GH: Runs npm test (and Cargo build if launcher/ changed)
        Bot->>GH: Submits formal APPROVE when proportional checks pass
    end
```

---

## 2. Core Contribution Guidelines

| # | Guideline | Proportional Requirement |
| :---: | :--- | :--- |
| **01** | **Proportional Testing** | Required for code changes (`npm test`); automatically skipped for `docs-only` PRs. |
| **02** | **Reference Web Architecture** | External emulators adapt to **AION WEB PORT**, keeping WebAssembly/WebGPU architecture clean. |
| **03** | **Portuguese Default (`PT-BR`)** | Commits, PR descriptions, and canonical documentation use Brazilian Portuguese (`docs/en/` sync is optional, never blocking simple PRs). |
| **04** | **Optional Discord Unlock** | Optionally add `Discord-User: @your_username` if you want Discord chat write access unlocked after merge. |
| **05** | **Focused Scope** | Prefer clear, focused commits describing what changed and why. |
| **06** | **Zero Hardcoded Paths & Secrets** | Never commit local paths (`C:\`, `D:\`) in runtime code or secrets (`.env`, tokens, keys). |
| **07** | **Zero Emojis & Zero ASCII Art** | Keep commits, PRs, code, and `.md` files free of Unicode emojis and ASCII box art; use Mermaid diagrams. |
| **08** | **Zero Proprietary Binaries** | Never commit `.pak`, `.dll`, or `Aion.bin` files (BYOC is dev-only; Host holds client files in Phase 2+). |
