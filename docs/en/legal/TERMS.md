# Terms of Use — AION WEB ENGINE

<p align="center">
  <a href="../../legal/TERMS.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Default" /></a>
  <a href="./TERMS.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Compliance-Non--Commercial_Research-0ea5e9?style=flat-square&logo=github&logoColor=white" alt="Non-Commercial Research" />
  <img src="https://img.shields.io/badge/Warranty-AS--IS_(No_Warranty)-f59e0b?style=flat-square" alt="AS-IS" />
  <img src="https://img.shields.io/badge/Technical_Support-NO_SUPPORT_PROVIDED-dc2626?style=flat-square" alt="No Support" />
  <img src="https://img.shields.io/badge/Discord-Restricted_Until_Real_PR-5865F2?style=flat-square&logo=discord&logoColor=white" alt="Discord" />
</p>

> [!CAUTION]
> **ZERO SUPPORT & "AS-IS" DISCLAIMER:**  
> **NO TECHNICAL SUPPORT OR ASSISTANCE WILL BE PROVIDED.** The **AION WEB ENGINE** project is provided strictly **"AS-IS"**, exclusively for **testing, software preservation, and technical interoperability research**. It is not a commercial product nor a continuous commercial development environment with user support.

<p align="center">
  <img src="../../../assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. Full Acceptance of Terms

By cloning, viewing, forking, compiling, running, or interacting with any file in the official **[AION WEB ENGINE](https://github.com/kamidaki/AION-WEB-ENGINE)** repository or its official Discord community (**[https://discord.gg/Sjdrsg3gcb](https://discord.gg/Sjdrsg3gcb)**), you acknowledge that you have read, understood, and fully accepted these **Terms of Use**, the **[Privacy Policy](./PRIVACY.md)**, and the **[General Legal & Compliance Terms](./DISCLAIMER.md)**.

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc', 'primaryBorderColor': '#38bdf8', 'lineColor': '#38bdf8'}}}%%
flowchart LR
    U["Researcher / Operator"] --> Q1{"Strictly Educational &<br/>Non-Commercial Purpose?"}
    Q1 -->|"No"| B1["PROHIBITED USE<br/>Violation of Terms of Use"]
    Q1 -->|"Yes"| Q2{"Zero Assets in Git?<br/>(BYOC dev-only / Host Client)"}
    Q2 -->|"No"| B2["SCOPE VIOLATION<br/>No Assets Included in Repo"]
    Q2 -->|"Yes"| Q3{"Accepts AS-IS Clause<br/>(Zero Technical Support)?"}
    Q3 -->|"No"| B3["DO NOT USE THIS PROJECT"]
    Q3 -->|"Yes"| OK["Authorized for Interoperability<br/>& Systems Research"]
```

---

## 2. Experimental, Unofficial, and Strictly Educational Nature

1. **Independent Systems Research:** **AION WEB ENGINE** is an independent technical study focused on systems engineering, **WebAssembly (Wasm)** cross-compilation, and **WebGPU / WebGL 2.0** browser rendering of *CryEngine 1.x (`bin64`)* client architectures. Permanent directive: `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.
2. **No Corporate Affiliation:** This project is **unofficial** and has no corporate, commercial, contractual, or endorsement affiliation with **NCSoft Corporation**, **Gameforge 4D GmbH**, **Crytek GmbH**, or any of their subsidiaries.
3. **Reference to Group Browser Demo Portal:** The URL **[https://aionlostacademy.com/](https://aionlostacademy.com/)** referenced in the documentation points to a group website showcasing a playable browser version; it is not a commercial sales portal for this research tool.

---

## 3. Strict Prohibition of Commercial Use

> [!WARNING]
> **COMMERCIAL USE OF THIS PROJECT IS STRICTLY PROHIBITED.**  
> Any attempt to monetize or commercially exploit this codebase directly violates the research license of this repository.

| Activity / Usage Mode | Legal Status | Description |
| :--- | :---: | :--- |
| **Academic Study & Wasm/WebGPU Portability Research** | ![Allowed](https://img.shields.io/badge/ALLOWED-10b981?style=flat-square) | Running in a private local testbed to analyze performance, rendering, and protocols. |
| **Audited Open-Source Contributions via Pull Request** | ![Allowed](https://img.shields.io/badge/ALLOWED-10b981?style=flat-square) | Submitting documented improvements in accordance with the [Contribution Guide](../CONTRIBUTING.md). |
| **Selling, Licensing, Renting, or Subscribing the Engine** | ![Prohibited](https://img.shields.io/badge/PROHIBITED-ef4444?style=flat-square) | Direct or indirect fee charging for the source code, `.wasm` binaries, or `Aion Web Port`. |
| **Server Monetization (Cash Shops, VIP Tiers, Paid Access)** | ![Prohibited](https://img.shields.io/badge/PROHIBITED-ef4444?style=flat-square) | Financial exploitation of any environment utilizing this codebase. |
| **Git Redistribution Bundled with Original `.pak` or `.dll` Files** | ![Prohibited](https://img.shields.io/badge/PROHIBITED-ef4444?style=flat-square) | Violation of the zero-proprietary-assets Git rule and copyright laws. |

---

## 4. Zero Proprietary Assets in Git, Development-Only BYOC & Official Phases

Following the legal model established by landmark open-source reimplementations on GitHub (*OpenMW*, *DevilutionX*, *OpenRCT2*, *Ship of Harkinian*):

- This repository **does not provide, host, or distribute** `.pak` archives, standalone proprietary `.dds` textures, `.cgf` meshes, audio tracks, or original binaries (`Aion.bin`, `Game.dll`, `CrySystem.dll`, `CryPhysics.dll`).
- The **BYOC (*Bring Your Own Client*)** model applies **only during development**. The official 4-phase roadmap is:
  1. `1 - Fazer a portabilidade web funcionar 100%`
  2. `2 - Modificar para que só o HOST precise do CLIENT`
  3. `3 - Garantir que o jogador final só precisará acessar a URL para jogar.`
  4. `4 - Garantir que o web port esteja funcionando normalmente como mmorpg, igual era no cryengine windows, só que 100% no navegador` (all players simply open the URL to play, while the Host Web Port manages isolated game sessions for each remote browser).

---

## 5. Discord Access Governance & Optional Unlock Rule

<p align="center">
  <img src="../../../public/assets/svg/discord-gate.svg" alt="Discord Contribution Gate" width="100%" />
</p>

> [!IMPORTANT]
> **DEFAULT READ-ONLY MODE ON DISCORD:**  
> All new members joining the official Discord server (**[https://discord.gg/Sjdrsg3gcb](https://discord.gg/Sjdrsg3gcb)**) start in **read-only mode by default**.

To optionally unlock write access in the technical Discord channels:
1. Submit a contribution via Pull Request to the official GitHub repository following the **[Contribution Guide](../CONTRIBUTING.md)** (with Fast-Track for simple `docs-only` edits and automated PR Bot review).
2. Optionally include `Discord-User: @your_username` in the commit or PR description if you wish to unlock Discord write access.
3. Once merged, your Discord account will be granted permission to post in the technical channels.
