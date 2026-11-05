# Platform Security Architecture — AION WEB ENGINE

<p align="center">
  <a href="../../SECURITY.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Default" /></a>
  <a href="./SECURITY.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Admin_API-Loopback_Only_(127.0.0.1)-10b981?style=flat-square" alt="Loopback Only" />
  <img src="https://img.shields.io/badge/VFS_Guard-Anti_Path_Traversal-0ea5e9?style=flat-square" alt="Path Traversal Protection" />
  <img src="https://img.shields.io/badge/Cache-SHA--256_Verification-6366f1?style=flat-square" alt="SHA-256" />
</p>

> [!IMPORTANT]
> **ADMINISTRATIVE SURFACE ISOLATION:**  
> All instance management endpoints (`/api/instances/*`) accept requests exclusively from `127.0.0.1` / `::1` (*loopback*) or requests bearing the `X-Aion-Admin-Token` header configured via environment variable. Remote browser players never have access to the administrative API.

<p align="center">
  <img src="../../assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. Security Layers & Request Filtering Pipeline

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc', 'primaryBorderColor': '#10b981', 'lineColor': '#38bdf8'}}}%%
flowchart TD
    Req["Incoming Request at Gateway (:8080)"]
    Req --> Route{"Requested Route Type"}

    Route -->|"/api/instances/* (Admin)"| CheckIP{"Is Origin Loopback (127.0.0.1)<br/>or Valid Admin Token?"}
    CheckIP -->|"No"| Deny403["HTTP 403 Forbidden<br/>Immediate Block"]
    CheckIP -->|"Yes"| AllowAdmin["Executes Administrative Action"]

    Route -->|"/aion/:id/api/pak-entry"| Sanitize{"Anti Path-Traversal Check<br/>(No '..' / Within .pak Whitelist)"}
    Sanitize -->|"Suspicious Path"| Deny400["HTTP 400 / 403<br/>Attempt Blocked"]
    Sanitize -->|"Valid Path"| Stream206["Read-Only HTTP 206 Stream<br/>+ SHA-256 Header Digest"]
```

---

## 2. Implemented Security Controls Matrix

| Security Domain | Implemented Mechanism | Responsible Module |
| :--- | :--- | :--- |
| **Admin Endpoint Protection** | Loopback restriction (`127.0.0.1` / `::1`) + optional `${ENV:AION_ADMIN_TOKEN}` | [`server/cloud_server.js`](../../server/cloud_server.js) |
| **Path Traversal Prevention** | `path.resolve()` normalization + strict prefix enforcement inside authorized `.pak` root | [`server/cloud_server.js`](../../server/cloud_server.js) |
| **Browser Memory Isolation** | `COOP: same-origin`, `COEP: require-corp`, and `X-Content-Type-Options: nosniff` headers | [`server/cloud_server.js`](../../server/cloud_server.js) |
| **Asset Cache Integrity** | `SHA-256` hash verification on every `.pak` slice prior to `IndexedDB` write or read | [`web/cache_worker.js`](../../web/cache_worker.js) |
| **Secret Leak Prevention** | Dynamic runtime `${ENV:VAR}` resolution and `.env`/`.key` exclusion in `.gitignore` | [`server/config_loader.js`](../../server/config_loader.js) |

---

## 3. Vulnerability Disclosure Policy

If you discover a security vulnerability:
1. **DO NOT file a public issue.**
2. Send an encrypted or confidential report to `databranfuture@gmail.com` or via GitHub Private Security Advisories.
3. Include technical reproduction steps, environment details, and proof of concept.

---

## 4. Official Remediation History & Security Audit Report

In accordance with enterprise compliance and security governance requirements, the following table documents all identified, patched, and verified security vulnerabilities within the **AION WEB ENGINE** ecosystem:

| Reference ID / CWE | Severity | Affected Component | Description & Security Impact | Implemented Remediation | Patch Date | Official Report Source |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **CWE-22**<br/>Path Traversal | **High** (CVSS 7.5) | [`server/GitHubUpdater.js`](../../server/GitHubUpdater.js) | Arbitrary asset filenames received from GitHub releases (`../`) could escape the download directory and overwrite host filesystem files. | Enforced strict sanitization with `path.basename()`, alphanumeric character whitelisting, and canonical boundary check with `path.resolve()`. | 2026-11-05 | **GitHub Advisory Database**<br/>(CWE-22 Standard) |
| **CWE-362**<br/>Race Condition | **Medium** (CVSS 6.5) | [`server/SessionManager.js`](../../server/SessionManager.js) | Concurrency race condition during waiting queue promotion where simultaneous clients could claim the same slot or exceed per-device limits. | Atomic reservation tickets (`QueueTicket`) with timeout enforcement (`reservationTimeoutMs`), atomic possession verification, and stale ticket purging. | 2026-11-05 | **OWASP API Security**<br/>(API3:2023 / CWE-362) |
| **CWE-20 / CWE-918**<br/>Host Injection & SSRF | **Medium** (CVSS 6.1) | [`server/server.js`](../../server/server.js) | Unvalidated HTTP `Host` header could allow spoofing of LAN/Loopback origin checks and expose administrative routes. | Switched origin validation strictly to TCP transport socket (`req.socket.remoteAddress`), dropped forged headers, and enforced `AION_ADMIN_SECRET` Bearer auth. | 2026-11-05 | **GitHub Advisory Database**<br/>(CWE-20 / CWE-918) |
| **CWE-400**<br/>Uncontrolled Resource Consumption | **Medium** (CVSS 5.3) | [`server/SceneServer.js`](../../server/SceneServer.js)<br/>[`server/SessionManager.js`](../../server/SessionManager.js)<br/>[`server/SecurityShield.js`](../../server/SecurityShield.js) | Continuous 30Hz simulation loops and active cleanup intervals running with 0 players connected, causing unnecessary periodic CPU spikes while idle. | Dynamic demand-driven tick loops (`_ensureTickLoop`, `_ensureReaper`, `_ensureCleanup`): intervals pause immediately when the server is idle, guaranteeing 0% idle CPU. | 2026-11-05 | **MITRE CVE Standard**<br/>(CWE-400 Resource Drain) |
| **CWE-200 / CWE-798**<br/>Information Exposure | **Low** (CVSS 3.8) | `.env.example`<br/>[`server/AionHostEngine.js`](../../server/AionHostEngine.js) | Local developer environment absolute filesystem paths (`D:\...`) and default credentials tracked in repository history. | Full isolation to portable `%APPDATA%` via `AppDataManager`, sanitized public distribution templates, and relative path discovery. | 2026-11-05 | **CWE / NIST NVD**<br/>(CWE-200 / CWE-798) |
| **CVE-2024-37890**<br/>GHSA-3h5v-q93c-6h6q<br/>(CWE-400 DoS) | **Medium** (CVSS 7.5) | `node_modules/ws`<br/>[`package.json`](../../package.json) | Denial of Service in `ws` library triggered by HTTP upgrade requests exceeding `server.maxHeadersCount`, crashing the process on unhandled error. | Strict dependency upgrade to `ws >= 8.17.1` (installed and locked: `8.22.1`), paired with payload size limiting and header enforcement. | 2026-11-05 | **GitHub Dependabot Alert #1**<br/>(Advisory Database / NIST NVD) |
