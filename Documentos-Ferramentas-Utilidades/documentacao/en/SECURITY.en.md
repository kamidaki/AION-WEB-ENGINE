# Security Policy & Architecture — AION WEB ENGINE

Portuguese version (canonical): [Versão em Português (PT-BR)](../../../SECURITY.md)

> [!IMPORTANT]
> **STRICT ADMINISTRATIVE SURFACE ISOLATION & ZERO CREDENTIAL LEAKS:**
> All privileged endpoints (`/api/admin/*`, `/api/setup/*`, `/api/update/*`) strictly require local loopback/LAN origin or an authenticated `X-Aion-Admin-Token` / `Authorization: Bearer` header verified in constant time (`crypto.timingSafeEqual`) against `AION_ADMIN_SECRET`. Placeholder/example secrets are rejected automatically, cross-origin browser requests from third-party websites are blocked (preventing localhost CSRF/DNS-rebinding takeover), and no secret or token is ever serialized in HTTP responses.

---

## 1. Implemented Security Controls

| Security Domain | Mechanism | Responsible Module |
| :--- | :--- | :--- |
| **Admin Auth & Localhost Anti-CSRF** | Constant-time token verification (`crypto.timingSafeEqual`), rejection of placeholder/short secrets (`< 16` chars), cross-origin blocking, and no wildcard CORS (`*`) on `/api/admin/*`, `/api/setup/*`, `/api/update/*`. | [`SecurityMiddleware.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/http/SecurityMiddleware.js), [`HttpHelpers.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/http/HttpHelpers.js) |
| **Settings Lockdown & `/admin` Hardening** | Unconditional `isAuthorizedAdmin` enforcement on `/api/admin/metrics`, `/api/admin/logs`, and `/api/admin/settings` (even when `ADMIN_ACCESS_LAN_ONLY=false`), token masking, strict allowlist of mutable config keys (blocking `NODE_OPTIONS`/`PATH`/`LD_PRELOAD`), plus `X-Frame-Options: DENY` and `CSP frame-ancestors 'none'` on `/admin`. | [`AdminRoutes.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/routes/AdminRoutes.js), [`StaticFileServer.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/http/StaticFileServer.js) |
| **Setup & Host Path Masking** | Masks `currentClientPath` as `[HOST_AUTHORITATIVE]` and omits `appData` for non-admins on `/api/setup/status`; rejects unauthorized `/api/setup/validate-path` and `/api/setup/save` calls with `403`. | [`SetupConfigRoutes.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/routes/SetupConfigRoutes.js) |
| **Auto-Updater Boundary Enforcement** | Admin-only `/api/update/*`, strips `token`/`publicKey` from JSON responses, removes silent `git credential fill` harvesting, enforces `HTTPS` + GitHub-only download/redirect allowlist, canonical path-traversal guard (`CWE-22`), and SHA-256 + anti-downgrade validation. | [`UpdateRoutes.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/routes/UpdateRoutes.js), [`GitHubUpdater.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/GitHubUpdater.js), [`UpdateTransfer.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/updater/UpdateTransfer.js) |
| **CSPRNG Secrets in Rust Launcher** | Generates unique 256-bit (`64`-hex) random `AION_ADMIN_SECRET` and `AION_SESSION_SECRET` via `BCryptGenRandom` (Win32 CNG) / `/dev/urandom` on `.env` bootstrap with zero hardcoded secrets. | [`launcher/src/main.rs`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/launcher/src/main.rs) |
| **GeoIP, WAF & WebSocket Upgrade Guard** | Enforces `validateHostHeader`, `GeoIPService`, and `isIpBlocked` on both HTTP requests and `/ws/aion` WebSocket `upgrade` handshakes, paired with anti-SSRF TCP target allowlisting. | [`server.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/server.js), [`GeoIPService.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/GeoIPService.js), [`SecurityShield.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/SecurityShield.js), [`AionWsTcpProxy.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/AionWsTcpProxy.js) |
| **Read-Only VFS Isolation** | Canonical `path.resolve` prefix check + explicit blocking of sensitive directories (`bin32`, `bin64`, `Screenshot`, `.git`) and forbidden extensions (`.exe`, `.dll`, `.env`, `.key`, `.pem`, `.pfx`, `.p12`). | [`ClientVfsService.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/ClientVfsService.js), [`PakDirectoryScanner.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/vfs/PakDirectoryScanner.js) |
| **Cloudflare Edge Shield** | Blocks `/api/admin/*`, `/api/setup/*`, and `/api/update/*` at edge, validates exact `URL.origin`, rejects placeholder tokens, guards `decodeURIComponent` safely, and injects security headers. | [`cloudflare/worker.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/cloudflare/worker.js) |
| **XSS-Free Dialogs & Hardened Public CI** | WASM `0x81` HTML sanitizer (`DialogHtmlEngine.js`); GitHub workflows run `pr_analyzer.py` and `pr_autofix.py` strictly from the trusted base branch and block auto-approval on external PRs editing `.github/`. | [`DialogHtmlEngine.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/js/ui/DialogHtmlEngine.js), [`.github/workflows/pr-review-checks.yml`](../../../.github/workflows/pr-review-checks.yml), [`.github/scripts/pr_bot.js`](../../../.github/scripts/pr_bot.js) |

---

## 2. Public Repository & AI Agent Pre-Commit Security Policy

Because this repository is **public**, every AI coding agent and human contributor **must** follow [`AGENTS.md`](../../../AGENTS.md) before any `git commit` or `git push`:

1. Never run blind `git add -A` without reviewing `git status --short` and `git diff --cached --name-only`.
2. Run `node "Documentos-Ferramentas-Utilidades/ferramentas/security/pre_commit_guard.mjs"` before every commit to block forbidden files (`.env`, `.pem`, `.key`, `.pak`, `.dll`, `.sqlite`, `.db`) and hardcoded secrets (webhooks, tokens, private keys, JWTs, passwords).
3. Never paste real credentials, private IPs, or personal machine paths into code, commit messages, PR descriptions, or documentation.

---

## 3. Responsible Vulnerability Disclosure

Please do **NOT** report exploitable security vulnerabilities through public GitHub issues. Submit confidential reports exclusively through [**GitHub Private Security Advisories**](https://github.com/kamidaki/AION-WEB-ENGINE/security/advisories/new) with clear reproduction steps, affected component, and impact assessment.
