# AION WEB ENGINE — Manual de Segurança e Ingress com Cloudflare
## Arquitetura de Túneis Argo, Proteção de Borda e Mitigação de Ameaças L7

Este documento orienta sobre a arquitetura de borda utilizada pelo AION WEB ENGINE para expor com segurança o motor web sem abrir portas no roteador/firewall local.

---

## 1. Topologia de Ingress e Tunelamento

```text
[ Navegador do Jogador ]
            │  HTTPS / WSS (Porta 443)
            ▼
┌────────────────────────────────────────────────────────┐
│            Infraestrutura Cloudflare Edge              │
│  - Cloudflare Edge Worker Shield (worker.js)           │
│  - Mitigação de DDoS L7 & Anycast Routing              │
│  - Rate Limiting de Borda (Janela Deslizante)          │
│  - Inspeção WAF (Anti-SQLi, Anti-XSS, Path Traversal)  │
│  - Bloqueio de Scanners / Bad Bots Automatizados       │
│  - Gateway de Upgrade WebSocket (/ws/aion e /ws/scene)  │
└────────────────────────────────────────────────────────┘
            │  Túnel Criptografado Argo (QUIC / HTTP2)
            ▼
┌────────────────────────────────────────────────────────┐
│             Ambiente Hospedeiro (Host)                 │
│  - cloudflared (Ingress Daemon)                        │
│  - Servidor Node.js (AION CryEngine WASM :3000)        │
│  - Relay Binário WS->TCP (/ws/aion -> :2106 e :7777)   │
│  - Catálogo BYOC HTTP Range 206 (/api/byoc/*)          │
│  - Políticas Estritas .htaccess em Pastas Sensíveis    │
└────────────────────────────────────────────────────────┘
```

---

## 2. Proteção de Borda (Cloudflare Worker)

O script `cloudflare/worker.js` intercepta requisições antes que alcancem o túnel local:

### 2.1 Verificação de Origem e Token de Integridade
- Requisições sob `/api/` exigem cabeçalho de integridade ou origem autorizada correspondente ao domínio do portal.
- Requisições não autorizadas recebem `HTTP 401 Unauthorized`.

### 2.2 Limitação de Taxa L7 (Rate Limiting)
- **Janela Deslizante:** Limita requisições a 120 req/min por IP.
- **Proteção contra Rajada na API:** Limita chamadas críticas a no máximo 25 requisições por intervalo de 10 segundos.
- Excedentes recebem `HTTP 429 Too Many Requests` com cabeçalho `Retry-After: 10`.

### 2.3 Bloqueio de Scanners e Ferramentas Maliciosas
- Rejeita *User-Agents* conhecidos de scanners e ferramentas de varredura (`sqlmap`, `nikto`, `acunetix`, `dirbuster`, `nmap`, `zgrab`, `python-requests`, `curl`, `masscan`).
- Retorna `HTTP 403 Forbidden`.

### 2.4 Inspeção de Assinaturas Maliciosas
- Detecta e bloqueia sequências nos caminhos e consultas:
  - Directory Traversal: `../`, `..\`
  - Cross-Site Scripting (XSS): `<script`
  - SQL Injection (SQLi): `union select`, `exec(`

---

## 3. Configuração do Túnel Argo (`cloudflare/cloudflared.yml`)

Exemplo de configuração declarativa para o túnel:

```yaml
tunnel: aion-web-port
# credentials-file: ~/.cloudflared/<tunnel-id>.json

originRequest:
  connectTimeout: 10s
  tcpKeepAlive: 30s
  noHappyEyeballs: false
  keepAliveConnections: 128
  keepAliveTimeout: 90s
  http2Origin: true
  disableChunkedEncoding: false

ingress:
  # 1. Proxy Binário AION Protocol (/ws/aion) e Cena (/ws/scene)
  - hostname: game.exemplo.com
    path: ^/ws/(aion|scene)
    service: http://127.0.0.1:3000
    originRequest:
      noTLSVerify: true

  # 2. APIs do Motor Web
  - hostname: game.exemplo.com
    path: ^/api/
    service: http://127.0.0.1:3000

  # 3. Viewport Web e Arquivos Estáticos
  - hostname: game.exemplo.com
    service: http://127.0.0.1:3000

  # 4. Fallback padrão
  - service: http_status:404
```

---

## 4. Endurecimento na Origem (`.htaccess`)

As pastas contam com proteção via `.htaccess`:
1. **Raiz (`.htaccess`):** Desabilita listagem de diretórios (`Options -Indexes`), bloqueia arquivos ocultos (`.env`, `.git`), impede acesso direto a diretórios de backend e injeta cabeçalhos de segurança (`X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `X-XSS-Protection`).
2. **Assets Públicos (`public/.htaccess` e `public/assets/.htaccess`):** Desabilita execução de scripts CGI (`Options -ExecCGI`), restringindo apenas extensões seguras de mídia e dados (`.html`, `.css`, `.js`, `.json`, `.png`, `.jpg`, `.ico`, `.dds`, `.bin`).
3. **Diretórios de Servidor e Testes (`server/.htaccess`, `tests/.htaccess`):** Bloqueio irrestrito (`Require all denied`).
