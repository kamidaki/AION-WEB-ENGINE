# Runtime Configuration Guide (`.env`) — AION WEB ENGINE

Portuguese version (canonical): [Versão em Português (PT-BR)](./configuracao.md)

Use `.env.example` as the template for host configuration (never commit your real `.env` file). [`ConfigManager.js`](../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/ConfigManager.js) loads `.env` safely, detects duplicate keys, exposes immutable snapshots, and applies allowlisted hot-reload updates via `/api/admin/settings`.

Key settings:
- **Gateway & Client:** `PORT` (`3000`), `AION_CLIENT_PATH`, `HOST_VFS_AUTHORITATIVE=true`.
- **Emulator Proxy:** `AION_SERVER_IP` (`127.0.0.1`), `AION_LOGIN_PORT=2106`, `AION_GAME_PORT=7777`, `AION_CHAT_PORT=10241`.
- **Sessions & Capacity:** `MAX_PLAYERS`, `MAX_SESSIONS_PER_DEVICE`, `SESSION_LEASE_MS`, `AION_RECONNECT_GRACE_MS`.
- **Security & Edge:** `AION_ADMIN_SECRET` (must be replaced with a strong random secret >= 16 chars; placeholders are rejected automatically), `AION_SESSION_SECRET`, `GEOIP_ENABLED`, `GEOIP_ALLOWED_COUNTRIES`, `CLOUDFLARE_CUSTOM_DOMAIN`, `DISCORD_WEBHOOK_URL`.
- **Browser Telemetry & AFK:** `TARGET_FPS=120`, `AFK_IDLE_TIMEOUT=30`.
