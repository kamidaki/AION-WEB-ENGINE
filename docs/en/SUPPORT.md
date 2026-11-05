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
  <img src="../../assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. Repository Request Triage Flow

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc', 'primaryBorderColor': '#ef4444', 'lineColor': '#38bdf8'}}}%%
flowchart LR
    User["User / Researcher"] --> Ask{"What is the purpose<br/>of your inquiry?"}
    Ask -->|"Asking for help installing, configuring<br/>emulator, client, or tunnel"| Close1["CLOSED IMMEDIATELY<br/>Zero support is provided (AS-IS)"]
    Ask -->|"Requesting .pak, .dll<br/>or game client files"| Close2["IMMEDIATE BAN<br/>BYOC / Copyright Policy Violation"]
    Ask -->|"Submitting tested Pull Request (6/6)<br/>with Client/Emulator version"| Review["TECHNICAL AUDIT<br/>Maintainer Review + Discord Unlock"]
```

---

## 2. What Does NOT Receive Support (No Exceptions)

Do not open Issues, Pull Requests, or messages asking for assistance with:
1. **Local Installation & Configuration:** Questions on installing Node.js, Python, Rust, Apache, Cloudflare, or editing `aioncloud.properties`.
2. **Acquiring or Configuring Clients & Emulators:** We never supply Aion client files (`.pak`, `bin64`, `.dll`) and provide zero support for compiling, starting, or configuring Java/C++ emulators.
3. **Third-Party Environment Errors:** Firewall port blocks, WebGL 2.0 graphics driver issues, or modified client incompatibilities.
4. **Feature Requests or Release Timelines (Roadmaps):** This project has no SLA and no commitment to continuous maintenance.

---

## 3. Self-Service Documentation for Researchers

All architecture and operational procedures are thoroughly documented for independent study:

| Research Topic | Português Brasil (Padrão) | English (Optional) |
| :--- | :---: | :---: |
| **System & WebAssembly Architecture** | [`docs/development/ARCHITECTURE.md`](../development/ARCHITECTURE.md) | [`docs/en/development/ARCHITECTURE.md`](./development/ARCHITECTURE.md) |
| **Local Deployment & Reverse Proxy Guide** | [`docs/installation/INSTALLATION.md`](../installation/INSTALLATION.md) | [`docs/en/installation/INSTALLATION.md`](./installation/INSTALLATION.md) |
| **Configuration (`aioncloud.properties` & Cloudflare)** | [`docs/installation/CONFIGURATION.md`](../installation/CONFIGURATION.md) | [`docs/en/installation/CONFIGURATION.md`](./installation/CONFIGURATION.md) |
| **Development, Wasm Subsystems & E2E Tests** | [`docs/development/DEVELOPMENT.md`](../development/DEVELOPMENT.md) | [`docs/en/development/DEVELOPMENT.md`](./development/DEVELOPMENT.md) |
| **Explicit Contribution & PR Rules** | [`CONTRIBUTING.md`](../../CONTRIBUTING.md) | [`docs/en/CONTRIBUTING.md`](./CONTRIBUTING.md) |

---

## 4. Discord Community & Unlock Rule

<p align="center">
  <img src="../../assets/svg/discord-gate.svg" alt="Discord Access Governance" width="100%" />
</p>

> [!IMPORTANT]
> The official Discord server (**[https://discord.gg/Sjdrsg3gcb](https://discord.gg/Sjdrsg3gcb)**) **is not a support channel**. All chat channels remain locked in read-only mode until a contributor has at least **one real technical Pull Request merged** in this repository containing `Discord-User: @your_username` in the commit.
