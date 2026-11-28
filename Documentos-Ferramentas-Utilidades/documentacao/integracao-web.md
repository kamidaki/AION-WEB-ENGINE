# Integração Web, Reverse Proxy Nginx e Cloudflare — AION WEB ENGINE

Versão em inglês: [English version](./integracao-web.en.md)

---

## 1. Topologia de Domínios Recomendada

Separar o acesso dos jogadores (`game.exemplo.com`) do painel administrativo (`admin-game.exemplo.com`) e proteger a origem com Cloudflare Argo Tunnel ([`Código Fonte - Aion Web Port/cloudflare/`](../../Código%20Fonte%20-%20Aion%20Web%20Port/cloudflare/)):

```mermaid
flowchart LR
    P["Jogador no Navegador"] -->|"HTTPS / WSS 443"| CF["Cloudflare Edge + Worker Shield<br/>(Sem Cache em /api e /ws)"]
    CF -->|"Tunnel / Origem Protegida"| NGX["Nginx Reverse Proxy"]
    NGX -->|"Bloqueia /admin na URL pública"| GW["Host Web Port (:3000)"]
    Admin["Administrador"] -->|"Subdomínio / Loopback + X-Aion-Admin-Token"| NGX
```

---

## 2. Regras Essenciais de Proxy, WebSocket e Cache

1. **Nginx (`/api` e `/ws/aion`):** Manter `proxy_http_version 1.1`, headers `Upgrade` / `Connection "upgrade"`, timeouts longos (`proxy_read_timeout 3600s`) e `set_real_ip_from` estritamente limitado aos CIDRs oficiais da Cloudflare com `real_ip_header CF-Connecting-IP`.
2. **Isolamento de Rota Admin:** Bloquear `/admin` e `/api/admin` no servidor HTTP público voltado ao jogador final (`return 404;`), permitindo apenas loopback ou subdomínio administrativo protegido por Zero Trust / IP Allowlist.
3. **Cache Rules na Cloudflare:** Criar regra **Bypass Cache** para URIs iniciadas em `/api/` e `/ws`, preservando cabeçalhos `Range` e respostas `206 Partial Content` de `/api/byoc/pak`.
4. **Cloudflare Worker (`cloudflare/worker.js`):** Valida origem permitida e encaminha cabeçalho `X-Aion-Client-Token` autenticado para tráfego de borda.
