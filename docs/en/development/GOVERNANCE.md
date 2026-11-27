# GitHub Repository Hardening & Maximum Security Guide

<p align="center">
  <a href="../../development/GOVERNANCE.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Default" /></a>
  <a href="./GOVERNANCE.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/GitHub-Branch_Protection-181717?style=flat-square&logo=github&logoColor=white" alt="Branch Protection" />
  <img src="https://img.shields.io/badge/Review-CODEOWNERS_Active-10b981?style=flat-square&logo=git&logoColor=white" alt="CODEOWNERS" />
  <img src="https://img.shields.io/badge/Secrets-Push_Protection-0ea5e9?style=flat-square&logo=cloudflare&logoColor=white" alt="Push Protection" />
</p>

> [!IMPORTANT]
> **PURPOSE OF THIS GUIDE:**  
> Because **[https://github.com/kamidaki/AION-WEB-ENGINE](https://github.com/kamidaki/AION-WEB-ENGINE)** is a **PUBLIC** repository, anyone on the internet can view it, fork it, and open Pull Requests. This document details the defense-in-depth protections built into the repository and the exact GitHub settings required to guarantee **maximum security** against unauthorized commits, history tampering, or credential leaks.

<p align="center">
  <img src="../../../assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. Defense-in-Depth Repository Architecture

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc', 'primaryBorderColor': '#10b981', 'lineColor': '#38bdf8'}}}%%
flowchart LR
    Ext["External Contributor<br/>(Fork or Branch)"] --> L1["Layer 1: .gitignore<br/>Blocks .pak, .dll, .env, logs & keys"]
    L1 --> L2["Layer 2: Secret Scanning<br/>Blocks Token/Key Pushes"]
    L2 --> L3["Layer 3: Proportional PR Checks<br/>Fast-Track docs-only or npm test"]
    L3 --> L4["Layer 4: Automated PR Bot<br/>Labels, Feedback & Formal APPROVE"]
    L4 --> Main["Default Branch<br/>(main)"]
```

---

## 2. Built-In Repository Automation & Protection Files

| Protection File | Status | Governance & Automation Function |
| :--- | :---: | :--- |
| [`.gitignore`](../../../.gitignore) | ![Active](https://img.shields.io/badge/ACTIVE-10b981?style=flat-square) | Prevents accidental staging of `.pak`, `.dll`, `Aion.bin`, `.lib`, `.pdb`, `logs/`, and `.env`/`.pem`/`.key` files. |
| [`.github/CODEOWNERS`](../../../.github/CODEOWNERS) | ![Active](https://img.shields.io/badge/ACTIVE-10b981?style=flat-square) | Notifies `@kamidaki` selectively on core engine, renderer, network, server, and launcher paths without blocking simple documentation PRs. |
| [`.github/PULL_REQUEST_TEMPLATE.md`](../../../.github/PULL_REQUEST_TEMPLATE.md) | ![Active](https://img.shields.io/badge/ACTIVE-10b981?style=flat-square) | Lightweight proportional template supporting quick `docs-only` edits (even single-word fixes) as well as full code contributions. |
| [`.github/workflows/pr-bot-reviewer.yml`](../../../.github/workflows/pr-bot-reviewer.yml) | ![Active](https://img.shields.io/badge/ACTIVE-10b981?style=flat-square) | Automated PR Bot reviewing scope, labeling areas/sizes, and submitting formal `APPROVE` reviews when proportional checks pass. |

---

## 3. Step-by-Step Hardening in the GitHub Web Dashboard

### 3.1 Create a `main` Branch Protection Ruleset

Navigate to **`Settings` -> `Code and automation` -> `Rules` -> `Rulesets` -> `New branch ruleset`**:

| GitHub Setting | Recommended Value | Technical Rationale |
| :--- | :---: | :--- |
| **Ruleset Name** | `Protecao-Maxima-Main` | Clear identification of the security policy. |
| **Enforcement status** | `Active` | Immediately enforces protection against direct modifications. |
| **Target branches** | `Include default branch (main)` | Protects the primary branch of the project. |
| **Restrict deletions** | **Enabled** | Prevents deletion of the `main` branch. |
| **Require linear history** | **Enabled** | Keeps Git history clean and auditable (*Squash* or *Rebase* merges). |
| **Require a pull request before merging** | **Enabled** | Prevents direct third-party pushes to `main`. |
| **Required approvals** | `1` | Requires at least 1 formal review approval. |
| **Dismiss stale pull request approvals when new commits are pushed** | **Enabled** | Invalidates prior approval if new commits are pushed after review. |
| **Require review from Code Owners** | **Enabled** | Ensures only `@kamidaki` can approve merges. |
| **Block force pushes** | **Enabled** | Prevents malicious history rewriting (`git push --force`). |

---

### 3.2 Restrict GitHub Actions on Public Forks

Navigate to **`Settings` -> `Actions` -> `General`**:
1. Under **Fork pull request workflows from outside collaborators**, select:
   - **`Require approval for all outside collaborators`**.
2. Under **Workflow permissions**, select:
   - **`Read repository contents and packages permissions`** (strictly read-only by default).

---

### 3.3 Enable Secret Scanning & Push Protection

Navigate to **`Settings` -> `Security` -> `Code security and analysis`**:
1. Enable **`Dependency graph`** and **`Dependabot alerts`**.
2. Enable **`Secret scanning`**.
3. Enable **`Push protection`** (automatically rejects any `git push` containing a secret or token before it reaches the public repository).
