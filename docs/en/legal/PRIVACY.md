# Privacy Policy & Data Protection Compliance — AION WEB ENGINE

<p align="center">
  <a href="../../legal/PRIVACY.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Default" /></a>
  <a href="./PRIVACY.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/LGPD-Law_No._13.709%2F2018-10b981?style=flat-square" alt="LGPD" />
  <img src="https://img.shields.io/badge/GDPR-EU_2016%2F679-3b82f6?style=flat-square" alt="GDPR" />
  <img src="https://img.shields.io/badge/CCPA-California_Privacy-6366f1?style=flat-square" alt="CCPA" />
  <img src="https://img.shields.io/badge/External_Telemetry-ZERO_(100%25_Local)-0ea5e9?style=flat-square" alt="Zero Telemetry" />
</p>

> [!IMPORTANT]
> **PRIVACY BY DESIGN & ZERO EXTERNAL TELEMETRY:**  
> **AION WEB ENGINE** is engineered around strict data minimization and local execution. The source code distributed in this repository **contains zero hidden trackers, collects zero personal data to third-party servers, and never sells or monetizes user information**.

<p align="center">
  <img src="../../../assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. International Data Protection Compliance

This Privacy Policy transparently documents how technical data is handled when running the **AION WEB ENGINE** source code, the **Aion Web Port** dashboard, and associated community channels, in compliance with:
- **LGPD (Brazilian General Data Protection Law — Federal Law No. 13.709/2018)**;
- **GDPR (General Data Protection Regulation — EU Regulation 2016/679)**;
- **CCPA (California Consumer Privacy Act — United States)**.

---

## 2. Data Flow Architecture & Privacy Boundary

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc', 'primaryBorderColor': '#10b981', 'lineColor': '#38bdf8'}}}%%
flowchart TB
    subgraph LocalUser["PLAYER BROWSER ENVIRONMENT (URL ACCESS)"]
        IDB["IndexedDB / OPFS<br/>SHA-256 Verified .pak Slices & Shader Cache"]
        Session["Volatile Session Memory<br/>WebGPU / WebGL 2.0 State + Input Ring Buffer"]
    end

    subgraph LocalHost["HOST WEB PORT ENVIRONMENT (SESSION MANAGER)"]
        Metrics["Local Operational Telemetry (127.0.0.1)<br/>CPU, RAM, Network I/O & Session Health"]
        Logs["Local Operational Logs<br/>logs/ (Excluded via .gitignore)"]
    end

    subgraph External["EXTERNAL THIRD-PARTY ANALYTICS / TRACKERS"]
        Trackers["External Telemetry / Ad / Analytics Servers"]
    end

    IDB <==>|"SHA-256 Hash Verification"| LocalHost
    Session <==>|"Ephemeral Binary WebSocket"| LocalHost
    LocalHost -.->|"BLOCKED: ZERO DATA EXFILTRATION"| Trackers
```

---

## 3. Data Processing Matrix

| Data Category | Processing Location | Retention | External Sharing | Technical Purpose |
| :--- | :--- | :--- | :---: | :--- |
| **Asset Cache (`.pak` / `.wasm`)** | User's own browser (`IndexedDB` / `OPFS`) | Until cleared by the user in browser settings | **None** | Prevent redundant asset transfers and verify SHA-256 integrity. |
| **Hardware Telemetry (`CPU`, `RAM`, `I/O`)** | Local loopback (`127.0.0.1`) in `Aion Web Port` | Ephemeral in-memory ring buffer (`60` samples) | **None** | Render operational health charts for the local administrator. |
| **Game Authentication Packets** | Volatile memory between browser and operator's configured emulator | Ephemeral (active TCP/WS session only) | **None** | Perform standard `LoginServer (2106)` / `GameServer (7777)` handshake. |
| **Public Commit & PR Metadata** | Public GitHub repository (`kamidaki/AION-WEB-ENGINE`) | Permanent in public Git history | Public on GitHub | Audit technical contributions and optional Discord unlock (`Discord-User`). |

---

## 4. Browser Local Storage (`IndexedDB`, `OPFS`, and `CacheStorage`)

> [!NOTE]
> The web client relies exclusively on standard browser storage APIs (`IndexedDB`, *Origin Private File System*, and `CacheStorage`) to cache `SHA-256`-verified `.pak` slices. Zero advertising cookies or external behavioral fingerprinting scripts are used. Permanent directive: `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.

Users can purge all locally cached assets at any time via browser settings or by running the following command in the browser developer console:

```javascript
indexedDB.deleteDatabase('aion_asset_cache_v1');
```

---

## 5. Data Subject Rights (LGPD Art. 18 & GDPR Arts. 15–22)

Because **AION WEB ENGINE** operates no centralized end-user database:
1. **Complete Local Autonomy:** All logs, caches, and configuration files generated on your machine belong solely to you and can be deleted directly from your operating system or browser.
2. **Third-Party Platforms (GitHub & Discord):** Interactions with GitHub or Discord are governed by the respective privacy policies of *GitHub, Inc.* and *Discord Inc.*
