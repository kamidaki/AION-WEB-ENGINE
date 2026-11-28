# Security Policy & Architecture — AION WEB ENGINE

English version: [Portuguese version](../../../SECURITY.md)

> [!IMPORTANT]
> **ADMINISTRATIVE SURFACE ISOLATION:**  
> All administrative routes (`/api/admin/*`, `/api/setup/*`, `/api/instances/*`) accept requests strictly from loopback (`127.0.0.1` / `::1`) or authenticated `X-Aion-Admin-Token` (`AION_ADMIN_SECRET`). When `HOST_VFS_AUTHORITATIVE=true`, remote setup endpoints return `403 Forbidden` and host paths are masked as `[HOST_AUTHORITATIVE]`.

---

## 1. Implemented Security Controls

| Security Domain | Mechanism | Module |
| :--- | :--- | :--- |
| **Admin API Protection** | Physical TCP socket validation (`remoteAddress`), loopback restriction, `AION_ADMIN_SECRET`, remote `/api/setup/*` lockdown | [`Código Fonte - Aion Web Port/backend/server.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/server.js) |
| **GeoIP & Edge WAF** | Country allowlist (`BR` default + LAN), brute-force throttling, flood rate limiting, trusted Cloudflare CIDR validation | [`GeoIPService.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/GeoIPService.js), [`SecurityShield.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/SecurityShield.js) |
| **WebSocket Relay Allowlist** | Target validation restricting `/ws/aion` exclusively to configured Aion Login/Game/Chat ports (anti-SSRF) | [`AionWsTcpProxy.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/AionWsTcpProxy.js) |
| **Updater Boundary Enforcement** | `path.basename()` sanitization, canonical `path.resolve()` prefix guard (`CWE-22`), S3 redirect token stripping, SHA-256 verification | [`GitHubUpdater.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/GitHubUpdater.js) |
| **XSS-Free Dialog Engine** | `0x81` binary HTML decoding in WASM with strict sanitizer disabling scripts and inline handlers | [`DialogHtmlEngine.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/js/ui/DialogHtmlEngine.js) |
| **Secret & Static Audit** | `.env` isolation via `.gitignore` and automated scanner preventing committed credentials/paths | [`ConfigManager.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/ConfigManager.js) |

---

## 2. Vulnerability Disclosure

Please do not report security vulnerabilities via public GitHub issues. Submit private reports via GitHub Private Security Advisories or `databranfuture@gmail.com` with clear reproduction details.
