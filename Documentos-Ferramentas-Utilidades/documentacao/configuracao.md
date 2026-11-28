# Guia Completo de Configuração (`.env`) — AION WEB ENGINE

Versão em inglês: [English version](./configuracao.en.md)

O arquivo `.env.example` na raiz e em `Compilação Final/.env.example` fornece o modelo seguro sem credenciais ou caminhos pessoais. O [`ConfigManager.js`](../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/ConfigManager.js) valida duplicidades, aplica cache LRU e suporta Hot Reload ao salvar via painel.

---

## 1. Variáveis Principais

| Variável | Padrão Seguro (`.env.example`) | Função Operacional |
| :--- | :--- | :--- |
| **`PORT`** | `3000` | Porta de escuta HTTP/WebSocket do gateway `backend/server.js`. |
| **`AION_CLIENT_PATH`** | *(configurar no host)* | Pasta raiz do cliente Aion no Host (nunca comitada no Git). |
| **`HOST_VFS_AUTHORITATIVE`** | `true` | Restringe VFS exclusivamente ao Host e bloqueia `/api/setup/*` externo. |
| **`AION_SERVER_IP`** | `127.0.0.1` | Endereço TCP do emulador (`LoginServer`, `GameServer`, `ChatServer`). |
| **`AION_LOGIN_PORT`** | `2106` | Porta TCP do LoginServer repassada por `/ws/aion?target=login`. |
| **`AION_GAME_PORT`** | `7777` | Porta TCP do GameServer (`7777` ou `7778`) via `/ws/aion?target=game`. |
| **`AION_CHAT_PORT`** | `10241` | Porta TCP do ChatServer via `/ws/aion?target=chat`. |
| **`MAX_PLAYERS` / `MAX_SESSIONS_PER_DEVICE`** | `50` / `1` | Capacidade simultânea antes da fila FIFO e limite por navegador/IP. |
| **`SESSION_LEASE_MS` / `AION_RECONNECT_GRACE_MS`** | `15000` / `30000` | Tempo de lease de sessão e janela de reconexão sem perda de fila. |
| **`AION_ADMIN_SECRET` / `AION_SESSION_SECRET`** | *(gerar localmente)* | Chaves secretas para `/api/admin/*` e tokens de sessão. |
| **`TARGET_FPS`** | `120` | Meta de taxa de quadros entregue em `/api/config/graphics`. |
| **`GEOIP_ENABLED` / `GEOIP_ALLOWED_COUNTRIES`** | `false` / `BR` | Filtro geográfico por país usando tabelas `backend/geoip/`. |
| **`CLOUDFLARE_CUSTOM_DOMAIN`** | *(opcional)* | Domínio HTTPS externo exposto via Cloudflare Tunnel + Edge Worker. |
| **`DISCORD_WEBHOOK_URL`** | *(vazio)* | URL opcional para eventos de telemetria e shutdown seguro. |
| **`AFK_IDLE_TIMEOUT`** | `30` | Segundos até reduzir renders em repouso e silenciar áudio local. |

> [!WARNING]
> **Segurança do `.env`:** Nunca comite seu `.env` real no Git. Caso precise validar conformidade estática após edições, execute `npm --prefix "Código Fonte - Aion Web Port" test` (executa `ConfigManager.runAutomatedAudit()`).
