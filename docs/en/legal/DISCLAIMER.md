# General Legal & Compliance Terms — AION WEB ENGINE

<p align="center">
  <a href="../../legal/DISCLAIMER.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Default" /></a>
  <a href="./DISCLAIMER.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Doctrine-Clean--Room_%26_BYOC-10b981?style=flat-square" alt="Clean-Room BYOC" />
  <img src="https://img.shields.io/badge/Brazil-Law_No._9.609%2F98_Art._6-0ea5e9?style=flat-square" alt="Brazilian Software Law" />
  <img src="https://img.shields.io/badge/European_Union-Directive_2009%2F24%2FEC_Art._6-6366f1?style=flat-square" alt="EU Directive" />
  <img src="https://img.shields.io/badge/USA-17_U.S.C._%C2%A7_1201(f)_DMCA-8b5cf6?style=flat-square" alt="DMCA 1201(f)" />
</p>

> [!IMPORTANT]
> **CLEAN-ROOM INTEROPERABILITY & ZERO-ASSETS-IN-GIT LEGAL FRAMEWORK:**  
> **AION WEB ENGINE** is an experimental systems interoperability and digital preservation research framework. This repository contains exclusively cross-platform adaptation code, read-only static inspection utilities, and infrastructure orchestration tools, **without ever hosting or redistributing third-party proprietary binaries or game assets**.
> - **Permanent Directive:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.
> - **BYOC Scope & Official Phases:** BYOC (*Bring Your Own Client*) applies **only during development** (keeping zero proprietary assets in Git). Official project phases: `1 - Fazer a portabilidade web funcionar 100%`; `2 - Modificar para que só o HOST precise do CLIENT`; `3 - Garantir que o jogador final só precisará acessar a URL para jogar.`; `4 - Garantir que o web port esteja funcionando normalmente como mmorpg, igual era no cryengine windows, só que 100% no navegador`.

<p align="center">
  <img src="../../../assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. International Legal Basis for Interoperability Research

Technical interoperability research and the creation of compatibility layers to execute legacy software on modern platforms (such as WebAssembly browsers) are expressly protected under international copyright and software statutes:

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc', 'primaryBorderColor': '#6366f1', 'lineColor': '#38bdf8'}}}%%
flowchart TD
    Root["Legal Foundation of AION WEB ENGINE<br/>(Non-Commercial Interoperability Research)"]
    BR["BRAZIL<br/>Federal Law No. 9.609/1998 (Art. 6, II & III)<br/>Law No. 9.610/1998 (Scientific/Educational Use)"]
    EU["EUROPEAN UNION<br/>Directive 2009/24/EC (Art. 5(3) & Art. 6)<br/>Statutory Interoperability Exception"]
    US["UNITED STATES<br/>17 U.S.C. § 1201(f) (DMCA Interoperability)<br/>17 U.S.C. § 107 (Fair Use — Sega v. Accolade / Sony v. Connectix)"]
    BYOC["ZERO ASSETS IN PUBLIC GIT REPO<br/>BYOC only in development; Host-held Client in Phase 2+"]

    Root --> BR
    Root --> EU
    Root --> US
    BR --> BYOC
    EU --> BYOC
    US --> BYOC
```

### 1.1 Applicable Statutes by Jurisdiction

| Jurisdiction | Statute / Directive | Protected Scope |
| :--- | :--- | :--- |
| **Brazil** | **Federal Law No. 9.609/1998 (Software Law)** | **Article 6, items II and III:** Explicitly exempts software integration technically indispensable to user needs and functional similarity arising from application characteristics or technical interoperability requirements. |
| **European Union** | **Directive 2009/24/EC of the European Parliament** | **Article 5(3) and Article 6:** Authorizes observing, studying, and testing the functioning of a computer program and obtaining the information necessary to achieve the interoperability of an independently created program with other programs. |
| **United States** | **17 U.S.C. § 1201(f) (DMCA) & § 107 (Fair Use)** | **§ 1201(f) (*Reverse Engineering for Interoperability*):** Permits identifying and analyzing program elements necessary to achieve interoperability of an independently created computer program, as upheld in landmark precedents (*Sega Enterprises Ltd. v. Accolade, Inc.*, 977 F.2d 1510; *Sony Computer Entertainment, Inc. v. Connectix Corp.*, 203 F.3d 596). |

---

## 2. Clean-Room Portability Precedents on GitHub

The operational and legal model of **AION WEB ENGINE** mirrors well-established open-source engine portability projects hosted on GitHub:

| Reference Project | Target Game / Engine | Legal Model Adopted | Parallel with AION WEB ENGINE |
| :--- | :--- | :--- | :--- |
| **OpenMW** | *The Elder Scrolls III: Morrowind* | Clean-room engine reimplementation + BYOC | Requires user's lawful local data files; zero proprietary assets in repository. |
| **DevilutionX** | *Diablo I* | Cross-platform portability + BYOC | Distributes only engine portability code; requires user's lawful `DIABDAT.MPQ`. |
| **OpenRCT2** | *RollerCoaster Tycoon 2* | Modern interoperability layer + BYOC | Distributes zero original textures or audio; operates strictly over local install. |
| **Ship of Harkinian** | *The Legend of Zelda: Ocarina of Time* | Native port with cryptographic hash verification | Verifies SHA-256 hash of user's local copy without distributing copyrighted assets. |

---

## 3. Proprietary Asset Exclusion Enforcement (`.gitignore`)

> [!CAUTION]
> **CLEAN REPOSITORY GUARANTEE:**  
> The root [`.gitignore`](../../../.gitignore) file technically blocks the accidental staging or committing of any copyrighted file (`*.pak`, `Aion.bin`, `Aion.exe`, `*.dll`, `*.lib`, `*.pdb`, `Data/`, `Levels/`, `Textures/`, `Sounds/`, `Objects/`, `L10N/`).

---

## 4. Intellectual Property Notice & DMCA Contact

- All third-party trademarks referenced solely for nominative and descriptive identification (*Aion*, *NCSoft*, *Gameforge*, *CryEngine*, *Crytek*, *WebAssembly*, *WebGL*) belong to their respective owners.
- Any rights holder who identifies material they believe should not be present in this research repository may submit a formal notice via an administrative GitHub Issue for immediate review and removal.
