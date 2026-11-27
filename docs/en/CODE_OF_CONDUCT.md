# Technical Community Code of Conduct — AION WEB ENGINE

<p align="center">
  <a href="../../CODE_OF_CONDUCT.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Default" /></a>
  <a href="./CODE_OF_CONDUCT.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Environment-Systems_Engineering_Research-0ea5e9?style=flat-square&logo=github&logoColor=white" alt="Research" />
  <img src="https://img.shields.io/badge/Piracy_Tolerance-ZERO-ef4444?style=flat-square" alt="Zero Piracy" />
  <img src="https://img.shields.io/badge/Support_Requests-STRICTLY_PROHIBITED-dc2626?style=flat-square" alt="No Support Requests" />
</p>

> [!IMPORTANT]
> **PURPOSE OF THIS CODE OF CONDUCT:**  
> **AION WEB ENGINE** is a strictly technical software engineering, WebAssembly, and WebGPU / WebGL 2.0 research environment. This Code of Conduct governs all interactions on GitHub (`Issues`, `Pull Requests`, `Commits`) and on the official Discord server (`https://discord.gg/Sjdrsg3gcb`). Permanent directive: `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.

<p align="center">
  <img src="../../public/assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. Expected Technical Standards

1. **Proportional Scope Validation:** Code submissions (`engine-wasm/`, `public/`, `server/`, `launcher/`) must pass automated verification (`npm test`). Simple documentation edits (`docs-only`, including typo or single-word fixes) follow a Fast-Track reviewed and approved automatically by the PR Bot without requiring test suites or bilingual sync.
2. **Respect for the Zero-Support Policy (*AS-IS*):** Understand that maintainers do not provide installation, configuration, or troubleshooting support.
3. **Visual & Documentation Standards:** Keep all documentation clean, free of emojis and ASCII art, using Mermaid diagrams and native GitHub Markdown alerts.
4. **Optional Discord Access Unlock:** If you wish to unlock Discord chat write access after merging a contribution, optionally include `Discord-User: @your_username` in your commit or PR.

---

## 2. Prohibited Conduct & Administrative Enforcement

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc', 'primaryBorderColor': '#ef4444', 'lineColor': '#ef4444'}}}%%
flowchart TD
    Incident["Incident Detected on GitHub or Discord"]
    Incident --> Type{"Violation Category"}
    Type -->|"Support / Setup Help Request"| S1["Immediate Issue/PR Closure<br/>or Message Removal"]
    Type -->|"Code PR Failing CI / With Emojis"| S2["Automated Feedback Request<br/>by GitHub Actions PR Bot"]
    Type -->|"Piracy Links (.pak / Binaries / Keys)"| S3["Immediate Deletion + Permanent Ban<br/>from GitHub & Discord"]
    Type -->|"Commercial Sale or Monetization Attempt"| S4["Permanent Ban + Formal License<br/>Violation Record"]
```

| Violation | Severity | Administrative Action |
| :--- | :---: | :--- |
| **Requesting technical support, emulator setup help, or compilation assistance** | ![Medium](https://img.shields.io/badge/MEDIUM-f59e0b?style=flat-square) | Immediate closure of the Issue or removal of the message under the *AS-IS* clause. |
| **Submitting a code Pull Request failing `npm test` or containing secrets/emojis** | ![High](https://img.shields.io/badge/HIGH-f97316?style=flat-square) | Flagged automatically by the PR Bot (`bot/needs-attention`) until resolved. |
| **Posting download links to full clients, `.pak` archives, original `.dll` binaries, or private keys** | ![Critical](https://img.shields.io/badge/CRITICAL-ef4444?style=flat-square) | Immediate content removal and permanent ban from both GitHub and Discord. |
| **Offering paid services, selling access, subscriptions, or commercial use of the engine** | ![Critical](https://img.shields.io/badge/CRITICAL-dc2626?style=flat-square) | Permanent ban and immediate revocation of research license rights. |
