# Web Integration, Nginx Reverse Proxy & Cloudflare — AION WEB ENGINE

English version: [Portuguese version](./integracao-web.md)

---

## 1. Production Topology

Separate the public game domain (`game.example.com`) from internal administration (`admin-game.example.com`), fronting the host via Cloudflare Tunnel & Edge Worker ([`Código Fonte - Aion Web Port/cloudflare/`](../../Código%20Fonte%20-%20Aion%20Web%20Port/cloudflare/)):
- **Nginx:** Forward WebSocket connections (`Upgrade` + `3600s` read/send timeouts), block `/admin` on the player virtual host, and accept `CF-Connecting-IP` exclusively from official Cloudflare IPv4 ranges.
- **Cloudflare Cache Rules:** Bypass edge caching on `/api/*` and `/ws/*` so HTTP `206 Partial Content` ranges and WebSocket streams remain uncorrupted.
- **Standalone Launcher Support:** `Aion Web Engine.exe` locates `cloudflare/cloudflared.exe` or system `cloudflared` and establishes secure tunnels cleanly.
