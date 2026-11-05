# Client Profiles, Dynamic Fingerprinting & Configurable Card Artwork

<p align="center">
  <a href="../../development/CLIENT_PROFILES.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Default" /></a>
  <a href="./CLIENT_PROFILES.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Binary_Inspection-PE32%2B_(x86__64)-0ea5e9?style=flat-square" alt="PE32+" />
  <img src="https://img.shields.io/badge/Fingerprints-SHA--256_Verified-10b981?style=flat-square" alt="SHA-256" />
  <img src="https://img.shields.io/badge/Client_Mutation-ZERO_(Read--Only)-6366f1?style=flat-square" alt="Read-Only" />
</p>

> [!IMPORTANT]
> **STRICT READ-ONLY INSPECTION (*ZERO MUTATION*):**  
> [`server/client_inspector.js`](../../../server/client_inspector.js) inspects any operator-selected Aion client directory in **strictly read-only mode**, never modifying, renaming, or writing files inside the original client installation.

<p align="center">
  <img src="../../../assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. Dynamic Identification & Readiness Classification Pipeline

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc', 'primaryBorderColor': '#38bdf8', 'lineColor': '#38bdf8'}}}%%
flowchart LR
    Dir["Client Directory<br/>Selected by Operator"] --> Scan["Read-Only Directory Scan<br/>(bin64 / bin32 / .pak)"]
    Scan --> PE["PE Header Parser<br/>(0x8664 x86_64 vs 0x014C x86)"]
    PE --> Hash["SHA-256 Hash Computation<br/>(Game.dll, CrySystem.dll, CryPhysics.dll)"]
    Hash --> DB{"Fingerprint Lookup<br/>config/fingerprint_db.json"}
    DB -->|"Exact Match + Verified .wasm"| Ready["STATUS: BROWSER_READY<br/>Web Execution Enabled"]
    DB -->|"Partial Match / Missing Specific .wasm"| Blocked["STATUS: NOT_BROWSER_READY<br/>Honest Web Execution Block"]
```

---

## 2. Reference Cryptographic Signatures (`European Aion Classic 5.0`)

| Binary Module (`bin64/`) | PE Architecture | Verified `SHA-256` Hash | Associated Subsystem |
| :--- | :---: | :--- | :--- |
| `Game.dll` | `PE32+ (0x8664)` | `e3104c18987236f99f6d704a7d9d447b5903c4e9f5d32827c934d551e4378b47` | Core Aion Classic 5.0 client logic and UI/network state machines. |
| `CrySystem.dll` | `PE32+ (0x8664)` | `936c33b419b82795e0b80758b7722026f73e9e4a9779786716a9f49e89b120e1` | Engine initialization, `.pak` virtual filesystem, console, and high-res timers. |
| `CryPhysics.dll` | `PE32+ (0x8664)` | `5026fc8c448f3180c0d39773f33a8844c549a6b018055e1c3a54c19697b9b59d` | Deterministic physics simulation, terrain collision, and spatial raycasting. |

---

## 3. Registered Profiles in `config/client_profiles.json`

| Instance ID | Profile Name | Identified Build | Confidence | WebAssembly Status | Worker Port |
| :--- | :--- | :---: | :---: | :---: | :---: |
| `classic-5.0-eu` | **European Aion Classic 5.0** | `5.0.2.6 (bin64)` | `100% (EXACT_HASH_MATCH)` | ![Ready](https://img.shields.io/badge/BROWSER__READY-10b981?style=flat-square) | `18081` |
| `classic-5.0-eu-pts` | **European Aion Classic 5.0 (PTS)** | `5.0.2.6 (bin64)` | `100% (EXACT_HASH_MATCH)` | ![Ready](https://img.shields.io/badge/BROWSER__READY-10b981?style=flat-square) | `18084` |
| `classic-2.7-legacy-sample` | **Aion Classic 2.7 Legacy (Stub)** | `2.7.0.0 (bin32)` | `UNVERIFIED_STUB` | ![Blocked](https://img.shields.io/badge/NOT__BROWSER__READY-ef4444?style=flat-square) | `18082` |

> [!WARNING]
> **HONEST BLOCKING FOR UNPORTED CLIENT VERSIONS (`NOT_BROWSER_READY`):**  
> The platform never fakes browser compatibility. If an operator registers a client directory belonging to a version that lacks a compiled and verified `aion_engine.wasm` binary, the manager honestly blocks browser launch with clear diagnostic feedback.

---

## 4. Configurable Card Artwork (`aioncloud.properties`)

Card artwork displayed inside the **Aion Cloud Manager** GUI is dynamically loaded from [`aioncloud.properties`](../../../aioncloud.properties) with safe fallback handling if an image path is missing:

```ini
# Card Artwork Configuration in aioncloud.properties
card.default.image=assets/cards/default-card.png
instance.classic-5.0-eu.card_image=assets/cards/classic-5.0-eu.png
instance.classic-5.0-eu-pts.card_image=assets/cards/classic-5.0-eu-pts.png
instance.classic-2.7-legacy-sample.card_image=assets/cards/classic-2.7-legacy.png
```
