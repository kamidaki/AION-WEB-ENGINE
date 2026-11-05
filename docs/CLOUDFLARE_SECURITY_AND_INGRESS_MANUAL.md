# Aion Classic 5.0 — Cloudflare Security & Ingress Manual
**Lost Academy Group — Confidential Infrastructure Specification**
**Target System:** Aion Classic 5.0 Clientless Web Runtime
**Last Updated:** November 2026

---

## 1. Executive Summary & Topology

To allow external players worldwide to access the Aion Classic Web Runtime without exposing origin IP addresses or opening inbound firewall ports, the architecture utilizes **Cloudflare Argo Tunnels** coupled with an **Edge Worker Shield** and **Origin Rate Limiting**.

```
[ External Player Browser ]
            │  HTTPS / WSS (Port 443)
            ▼
┌────────────────────────────────────────────────────────┐
│               Cloudflare Edge Infrastructure           │
│  - Cloudflare Edge Worker Shield (worker.js)           │
│  - Layer 7 DDoS Mitigation & Anycast Routing           │
│  - Edge Rate Limiting (Token Bucket / Sliding Window)  │
│  - WAF & Exploit Signature Inspection (SQLi, XSS, Path)│
│  - Bad Bot / Vulnerability Scanner Filter              │
│  - WebSocket Upgrade Gateway (/ws/scene)               │
└────────────────────────────────────────────────────────┘
            │  Encrypted Argo Tunnel (QUIC / HTTP2)
            ▼
┌────────────────────────────────────────────────────────┐
│           Host Environment (Windows x64)               │
│  - cloudflared.exe (Argo Tunnel Ingress Daemon)         │
│  - Aion Web Port.exe (Rust Admin Dashboard & Tray)     │
│  - Node.js Gateway Server (server/server.js :3000)     │
│  - Native Aion Host Engine (bin64\Aion.bin)            │
│  - High-Security .htaccess Hardening                   │
└────────────────────────────────────────────────────────┘
```

---

## 2. Edge Security & Threat Mitigation (Cloudflare Worker)

The Edge Worker (`cloudflare/worker.js`) intercepts all incoming HTTP and WebSocket traffic before it reaches the tunnel:

### 2.1 Origin & Client Integrity Verification
- **Header Check**: Endpoints under `/api/` (except public health checks) require the cryptographic handshake header `X-Aion-Client-Token: aion_lost_academy_secure_v5` or an authorized browser Origin (`https://aion.aionlostacademy.com`).
- Requests from unauthorized tools or foreign domains receive `401 Unauthorized`.

### 2.2 Layer 7 Rate Limiting
- **Sliding-Window Throttling**: Limits requests to 120 requests/minute per client IP.
- **API Burst Guard**: Enforces a strict maximum of 25 API requests per 10-second window to prevent automated credential stuffing, session spam, or DDoS attempts.
- Exceeded thresholds return `429 Too Many Requests` with a `Retry-After: 10` header.

### 2.3 Bad Bot & Vulnerability Scanner Blocking
- Rejects automated security scanners matching: `sqlmap`, `nikto`, `acunetix`, `dirbuster`, `nmap`, `zgrab`, `python-requests`, `curl`, `go-http-client`, `masscan`.
- Returns immediate `403 Forbidden`.

### 2.4 Payload Signature Inspection
- Blocks malicious patterns in request paths and parameters:
  - Directory Traversal: `../`, `..\`
  - Cross-Site Scripting: `<script`
  - SQL Injections: `union select`, `exec(`

---

## 3. Cloudflare Argo Tunnel Configuration

The tunnel is declared in `cloudflare/cloudflared.yml`:

```yaml
tunnel: aion-classic-web-port
originRequest:
  connectTimeout: 10s
  tcpKeepAlive: 30s
  keepAliveConnections: 128
  keepAliveTimeout: 90s
  http2Origin: true

ingress:
  # 1. WebSocket Scene Delta & Input Sync
  - hostname: aion.aionlostacademy.com
    path: ^/ws/scene
    service: http://127.0.0.1:3000

  # 2. Authentic Game API Endpoints
  - hostname: aion.aionlostacademy.com
    path: ^/api/
    service: http://127.0.0.1:3000

  # 3. Static Web Client & 3D Assets Viewport
  - hostname: aion.aionlostacademy.com
    service: http://127.0.0.1:3000

  # 4. Fallback
  - service: http_status:404
```

### 3.1 Quick Launch
To start the tunnel immediately, execute:
```cmd
cloudflare\start_cloudflare_tunnel.bat
```
This script checks local server availability on port 3000 and establishes an instant encrypted tunnel URL.

---

## 4. Origin Hardening & .htaccess Enforcement

All server folders feature tailored `.htaccess` policies:
1. **Root (`.htaccess`)**: Disables directory indexing (`Options -Indexes`), denies access to hidden files (`.env`, `.git`), blocks direct browsing of `server/`, `tests/`, `launcher/`, and injects security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `X-XSS-Protection`).
2. **Public Assets (`public/.htaccess` & `public/assets/.htaccess`)**: Restricts file execution (`Options -ExecCGI`), disables scripts, allows only legitimate static web extensions (`.html`, `.css`, `.js`, `.json`, `.png`, `.jpg`, `.ico`, `.dds`, `.bin`).
3. **Backend & Test Folders (`server/.htaccess`, `tests/.htaccess`)**: Full block with `Require all denied`.

---

## 5. Client Anti-Tamper & Inspection Shield

Implemented in `public/js/security/ClientProtection.js`:
- Right-click context menu is strictly disabled.
- Developer Tools shortcuts (`F12`, `Ctrl+Shift+I`, `Ctrl+Shift+J`, `Ctrl+Shift+C`) are blocked.
- Source viewing shortcut (`Ctrl+U`) and save shortcut (`Ctrl+S`) are blocked.
- Asset dragging and text selection are prevented to safeguard proprietary meshes and UI elements.
