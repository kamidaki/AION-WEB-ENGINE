# Technical Context & Non-Negotiable Constraints — AION WEB ENGINE

<p align="center">
  <a href="../../development/DEVELOPMENT.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Default" /></a>
  <a href="./DEVELOPMENT.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Baseline-European_Aion_Classic_5.0-0ea5e9?style=flat-square" alt="Baseline 5.0" />
  <img src="https://img.shields.io/badge/Configuration-aioncloud.properties-10b981?style=flat-square" alt="Configuration" />
  <img src="https://img.shields.io/badge/Viewport-100%25_Pure_Zero_Overlays-6366f1?style=flat-square" alt="Pure Viewport" />
</p>

> [!IMPORTANT]
> **ARCHITECTURAL SOURCE OF TRUTH:**  
> This document consolidates the engineering assumptions and non-negotiable operational constraints of **AION WEB ENGINE**. Every contributor or researcher must review this context before proposing changes.

<p align="center">
  <img src="../../../assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. System Module Relationship Graph

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc', 'primaryBorderColor': '#6366f1', 'lineColor': '#38bdf8'}}}%%
flowchart TD
    Props["aioncloud.properties<br/>(Single Source of Configuration)"]
    Loader["server/config_loader.js"]
    Inspector["server/client_inspector.js"]
    Manager["server/instance_manager.js"]
    Gateway["server/cloud_server.js"]
    RustGUI["manager/src/main.rs<br/>(Aion Game Cloud.exe)"]
    WasmEngine["src/wasm_engine/aion_wasm_main.cpp<br/>(web/wasm/aion_engine.wasm)"]
    WebRuntime["web/index.html + web/runtime.js"]
    TestSuite["tests/run_all_tests.py<br/>(6 Automated E2E Suites)"]

    Props --> Loader
    Props --> RustGUI
    Loader --> Manager
    Inspector --> Manager
    Manager --> Gateway
    RustGUI <-->|"Loopback Admin API"| Gateway
    Gateway --> WebRuntime
    WasmEngine --> WebRuntime
    TestSuite -.->|"Audits & Verifies"| Gateway
    TestSuite -.->|"Audits & Verifies"| WebRuntime
```

---

## 2. The 7 Non-Negotiable Architectural Constraints

| # | Non-Negotiable Constraint | Enforcement & Verification Mechanism |
| :---: | :--- | :--- |
| **01** | **Strict Immutability of Original Client & Emulator** | The platform operates in 100% read-only mode over `.pak` and `bin64` files, verified by `tests/verify_integrity.py` (`10,042` intact SHA-256 hashes). |
| **02** | **Strict Purity of the Web Viewport (`web/index.html`)** | The browser `<body>` contains exclusively `<canvas id="aion-viewport">` and `<script src="runtime.js">`. Zero HTML menus, zero HUD overlays, and zero blue backgrounds. |
| **03** | **Immediate 3D Login Screen (Online & Offline)** | Every new browser session immediately renders the 3D login scene. When the emulator is offline, attempting to log in displays the native S3D connection failure modal. |
| **04** | **Centralized Configuration in `aioncloud.properties`** | Zero hardcoded drive letters (`C:\`, `D:\`) or credentials in source code. |
| **05** | **Bilingual Documentation Structure (`docs/` & `doc/en/`)** | Only `README.md` stays in root. All 19 technical and legal documents reside in `docs/` (default) and `doc/en/` (optional) and must be updated together. |
| **06** | **Clean Visual Standard (Zero Emojis & Zero ASCII Art)** | All documentation uses Mermaid diagrams, native GitHub alerts, and official SVG icons, with zero emojis and zero ASCII art boxes. |
| **07** | **Contribution Governance & Discord Unlock** | No PR is accepted without verified tests (`6/6 PASSED`), Client/Emulator version metadata, and `Discord-User: @your_username` in the commit. |
