# Support Policy & Project Scope — AION WEB ENGINE

<p align="center">
  <a href="../../SUPPORT.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Default" /></a>
  <a href="./SUPPORT.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Technical_Support-NO_SUPPORT_PROVIDED-dc2626?style=flat-square" alt="No Support" />
  <img src="https://img.shields.io/badge/Provision-AS--IS_(No_Warranty)-f59e0b?style=flat-square" alt="AS-IS" />
  <img src="https://img.shields.io/badge/Purpose-Technical_Research_%26_Study-0ea5e9?style=flat-square" alt="Research" />
  <a href="https://discord.gg/Sjdrsg3gcb"><img src="https://img.shields.io/badge/Discord-Restricted_Until_Real_PR-5865F2?style=flat-square&logo=discord&logoColor=white" alt="Discord" /></a>
</p>

> [!CAUTION]
> **OFFICIAL STATEMENT: NO TECHNICAL SUPPORT OR ASSISTANCE WILL BE PROVIDED**  
> **AION WEB ENGINE** is provided strictly **"AS-IS"**, exclusively for **testing, digital preservation, and systems engineering study**.  
> **This repository is NOT a continuous commercial development environment and provides ZERO technical support of any kind.**

<p align="center">
  <img src="../../public/assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. Repository Request Triage Flow

```mermaid
flowchart LR
    User["User / Researcher"] --> Ask{"What is the purpose<br/>of your inquiry?"}
    Ask -->|"Asking for help installing, configuring<br/>emulator, client, or tunnel"| Close1["CLOSED IMMEDIATELY<br/>Zero support is provided (AS-IS)"]
    Ask -->|"Requesting .pak, .dll<br/>or game client files"| Close2["IMMEDIATE BAN<br/>BYOC / Copyright Policy Violation"]
    Ask -->|"Submitting Pull Request (Fast-Track docs<br/>or code passing proportional CI)"| Review["AUTOMATED PR BOT REVIEW<br/>Auto-Approval + Optional Discord Unlock"]
```

---

## 2. What Does NOT Receive Support (No Exceptions)

Do not open Issues, Pull Requests, or messages asking for assistance with:
1. **Local Installation & Configuration:** Questions on installing Node.js, Python, Rust, Cloudflare, or editing `.env`.
2. **Acquiring or Configuring Clients & Emulators:** We never supply Aion client files (`.pak`, `bin64`, `.dll`) and provide zero support for compiling, starting, or configuring third-party emulators. Note that BYOC is used **only during development** (transitioning in Phases 2–4 so only the Host holds the client and players simply open the URL). Permanent directive: `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.
3. **Third-Party Environment Errors:** Firewall port blocks, WebGPU/WebGL 2.0 graphics driver issues, or modified client incompatibilities.
4. **Feature Requests for Private Emulator Forks:** We do not alter the Browser Port core architecture for single-user emulators.

---

## 3. Self-Service Documentation for Researchers

All architecture and operational procedures are thoroughly documented for independent study:

| Research Topic | Português Brasil (Padrão) | English (Optional) |
| :--- | :---: | :---: |
| **System Architecture** | [`docs/architecture.md`](../architecture.md) | [`docs/en/README.md`](./README.md) |
| **Local Deployment Guide** | [`docs/installation/INSTALLATION.md`](../installation/INSTALLATION.md) | [`docs/en/README.md`](./README.md) |
| **Configuration (`.env` & Cloudflare)** | [`docs/installation/CONFIGURATION.md`](../installation/CONFIGURATION.md) | [`docs/en/README.md`](./README.md) |
| **Development & E2E Tests** | [`docs/development/DEVELOPMENT.md`](../development/DEVELOPMENT.md) | [`docs/en/README.md`](./README.md) |
| **Proportional Contribution & PR Flow** | [`CONTRIBUTING.md`](../../CONTRIBUTING.md) | [`docs/en/CONTRIBUTING.md`](./CONTRIBUTING.md) |

---

## 4. Discord Community & Optional Unlock Rule

<p align="center">
  <img src="../../public/assets/svg/discord-gate.svg" alt="Discord Access Governance" width="100%" />
</p>

> [!IMPORTANT]
> The official Discord server (**[https://discord.gg/Sjdrsg3gcb](https://discord.gg/Sjdrsg3gcb)**) **is not a support channel**. Chat channels start in read-only mode; contributors who want write access unlocked after merging a PR may optionally include `Discord-User: @your_username` in their commit or PR description.
