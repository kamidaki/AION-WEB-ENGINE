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
