# Guia Prático de Integração do AION WEB ENGINE em Website Existente
## Implantação Web, Cloudflare Reverse Proxy e Separação de Portais

Este guia ensina, passo a passo, como integrar o **AION WEB ENGINE** a uma infraestrutura de website já existente e ativa, utilizando **Cloudflare** como camada de proxy, proteção e terminação TLS.

---

## 1. Visão Geral da Arquitetura

Neste cenário de produção, o operador possui um domínio próprio (ex: `exemplo.com`) gerenciado na Cloudflare e disponibiliza o MMORPG diretamente no navegador: **somente o Host precisa da instalação do cliente (`AION_CLIENT_PATH`)**, enquanto **todos os jogadores finais precisam apenas abrir a URL (`https://game.exemplo.com`) para jogar**, cabendo ao Host Web Port todo o gerenciamento isolado de sessões de jogo para cada navegador remoto.

> [!IMPORTANT]
> - **Diretriz Permanente:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.
> - **Escopo do BYOC e Fases Oficiais:** O modelo BYOC aplica-se **apenas durante o desenvolvimento** (mantendo zero arquivos proprietários no repositório Git). O ciclo de evolução segue: `1 - Fazer a portabilidade web funcionar 100%`; `2 - Modificar para que só o HOST precise do CLIENT`; `3 - Garantir que o jogador final só precisará acessar a URL para jogar.`; `4 - Garantir que o web port esteja funcionando normalmente como mmorpg, igual era no cryengine windows, só que 100% no navegador`.

A arquitetura adota a **segregação completa de subdomínios**:
1. **URL do Jogador (`https://game.exemplo.com`)**: Servida publicamente para acesso imediato pela URL ao motor WebAssembly + WebGPU/WebGL2, fatias sob demanda do Host VFS (`Range 206`) e proxy `/ws/aion`.
2. **URL Administrativa (`https://admin-game.exemplo.com`)**: Painel de orquestração técnica, telemetria de CPU/RAM, gerenciamento de sessões e fila de espera, estritamente protegido por autenticação e regras de firewall Cloudflare.

```mermaid
flowchart TD
    subgraph Internet ["Rede Externa (Jogadores & Admins)"]
        Player["Jogador Final (Apenas URL)"] -->|"HTTPS / WSS"| CF_Player["Cloudflare Proxy<br/>game.exemplo.com"]
        Admin["Administrador"] -->|"HTTPS / WSS + WAF Rules"| CF_Admin["Cloudflare Proxy<br/>admin-game.exemplo.com"]
    end

    subgraph Origin ["Servidor de Aplicação (Host Web Port)"]
        Nginx["Reverse Proxy (Nginx)"]
        NodeServer["Host Web Port + Sessões + Relay /ws/aion (Node.js :3000)"]
        ByocStore["Cliente Somente no Host (VFS Range 206)"]
        
        CF_Player --> Nginx
        CF_Admin --> Nginx
        
        Nginx -->|"Proxy Pass /ws/aion e /api"| NodeServer
        NodeServer --> ByocStore
    end

    subgraph Emulador ["Infraestrutura de Emulador (Local ou Remota)"]
        LS["LoginServer (:2106)"]
        GS["GameServer (:7777)"]
        NodeServer <-->|"TCP Raw Allowlist"| LS
        NodeServer <-->|"TCP Raw Allowlist"| GS
    end
```

---

## 2. Compilação e Preparação dos Arquivos de Produção

### 2.1 Requisitos do Servidor de Origem
- **SO:** Linux ou Windows Server/Desktop x64 (CryEngine WASM roda 100% no navegador do jogador; não requer DirectX no servidor).
- **Node.js:** Versão 20 LTS ou superior.
- **Emscripten SDK (`emcc 7.0.1`) (Opcional):** Necessário apenas caso deseje recompilar `engine-wasm/`.
- **Nginx** ou Apache com suporte WebSocket (`Upgrade`/`Connection`).

### 2.2 Preparação da Aplicação
1. Clone o repositório ou faça o download da release oficial:
   ```powershell
   git clone https://github.com/kamidaki/AION-WEB-ENGINE.git C:\aion-web-engine
   cd C:\aion-web-engine
   ```
2. Instale as dependências de produção:
   ```powershell
   npm ci --omit=dev
   ```
3. Valide a integridade do ambiente executando a suite de testes:
   ```powershell
   npm test
   ```

---

## 3. Configuração do `.env` de Produção

Crie o arquivo `.env` na raiz da aplicação a partir do `.env.example`:

```ini
# ==============================================================================
# CONFIGURAÇÃO DE PRODUÇÃO — AION WEB ENGINE
# ==============================================================================
NODE_ENV=production
PORT=3000

# Capacidade e Fila
MAX_PLAYERS=100
MAX_SESSIONS_PER_DEVICE=2

# Controle Geográfico (Restrito ao Brasil por Padrão)
GEOIP_ENABLED=true
GEOIP_ALLOWED_COUNTRIES=BR
GEOIP_ALLOW_UNKNOWN_COUNTRY=false
EXTERNAL_ACCESS_ENABLED=true

# Segurança, WAF e Limites
SECURITY_ENABLED=true
BRUTE_FORCE_ENABLED=true
RATE_LIMIT_ENABLED=true
FLOOD_PROTECTION_ENABLED=true
WEBSOCKET_RATE_LIMIT=60
MAX_CONNECTIONS_PER_IP=15
MAX_REQUESTS_PER_MINUTE=180

# Segredos Criptográficos (Gere strings seguras e aleatórias)
AION_ADMIN_SECRET=c58a9e4b7f12e841da928bc31e0f47285a9df61c719e8310d6e241
AION_SESSION_SECRET=e79b1850ce540dca418bc2589e472652ea921680deff6f8e3a4a44
AION_SESSION_LEASE_MS=15000
AION_RECONNECT_GRACE_MS=30000

# Caminhos do Cliente Aion Local (BYOC) e Relay /ws/aion
AION_CLIENT_PATH=C:\AionClient
AION_LOGIN_HOST=127.0.0.1
AION_LOGIN_PORT=2106
AION_GAME_HOST=127.0.0.1
AION_GAME_PORT=7777

# Otimização AFK
AFK_IDLE_ENABLED=true
AFK_IDLE_TIMEOUT=30
```

---

## 4. Configuração do Reverse Proxy (Nginx)

O Nginx no servidor de origem realiza a separação de tráfego entre a interface pública do jogador e o painel administrativo, roteando WebSocket e repassando os cabeçalhos de IP real da Cloudflare:

```nginx
# /etc/nginx/conf.d/aion_web_engine.conf

# 1. Definição dos IPs confiáveis da Cloudflare para leitura correta do CF-Connecting-IP
set_real_ip_from 173.245.48.0/20;
set_real_ip_from 103.21.244.0/22;
set_real_ip_from 103.22.200.0/22;
set_real_ip_from 103.31.4.0/22;
set_real_ip_from 141.101.64.0/18;
set_real_ip_from 108.162.192.0/18;
set_real_ip_from 190.93.240.0/20;
set_real_ip_from 188.114.96.0/20;
set_real_ip_from 197.234.240.0/22;
set_real_ip_from 198.41.128.0/17;
set_real_ip_from 162.158.0.0/15;
set_real_ip_from 104.16.0.0/13;
set_real_ip_from 104.24.0.0/14;
set_real_ip_from 172.64.0.0/13;
set_real_ip_from 131.0.72.0/22;
real_ip_header CF-Connecting-IP;

# ------------------------------------------------------------------------------
# URL 1: JOGADOR (https://game.exemplo.com)
# ------------------------------------------------------------------------------
server {
    listen 80;
    server_name game.exemplo.com;

    # Bloqueia acesso à rota administrativa através da URL do jogador
    location /admin {
        return 404;
    }

    # Arquivos estáticos da interface web
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }

    # WebSocket do Game Viewport e RPC de Input
    location /ws {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}

# ------------------------------------------------------------------------------
# URL 2: DASHBOARD ADMINISTRATIVO (https://admin-game.exemplo.com)
# ------------------------------------------------------------------------------
server {
    listen 80;
    server_name admin-game.exemplo.com;

    location / {
        # Redireciona raiz do subdomínio admin para o painel /admin
        rewrite ^/$ /admin/ permanent;
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }

    location /admin {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }

    # Métricas e APIs administrativas
    location /api/admin {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```

---

## 5. Configuração no Painel da Cloudflare

### 5.1 Registros DNS
No painel do domínio na Cloudflare:
1. Adicione registro `A` para `game`: Apontando para o IP público do seu servidor (com proxy ativado / nuvem laranja).
2. Adicione registro `A` para `admin-game`: Apontando para o IP público do seu servidor (com proxy ativado / nuvem laranja).

### 5.2 Configuração de SSL/TLS
- Selecione o modo **Full (Strict)** ou **Full**.
- Instale um certificado Cloudflare Origin CA no Nginx ou utilize Let's Encrypt na origem.

### 5.3 Regras de Cache (Cache Rules)
> [!WARNING]
> O WebSocket (`/ws/aion`), as APIs de sessão e rotas administrativas **NUNCA** devem ser armazenados em cache pela CDN.

Crie uma regra de cache para `game.exemplo.com`:
- **Condição:** `URI Path` começa com `/api/` OU `URI Path` começa com `/ws`
- **Ação:** *Bypass Cache* (Desativar Cache).

### 5.4 Proteção do Painel Administrativo (WAF & Access Rules)
Crie uma regra de firewall (WAF Custom Rule) para o subdomínio `admin-game.exemplo.com`:
- **Condição:** `(http.host eq "admin-game.exemplo.com" and not ip.src in {SEU_IP_ADMIN})`
- **Ação:** *Block* (ou desafiar via Cloudflare Zero Trust / Managed Challenge).

---

## 6. Checklist de Validação em Produção

- [ ] Node.js rodando em segundo plano via PM2 ou serviço do Windows (`nssm install AionWebPort`).
- [ ] Subdomínio `game.exemplo.com` abre a tela do cliente sem exibir barra de scroll interna.
- [ ] Subdomínio `admin-game.exemplo.com` exige segredo administrativo para acessar `/api/admin/*`.
- [ ] O arquivo `z_UI_WebPort.pak` está copiado em `<AION_CLIENT_PATH>\l10n\BRA\Data\`.
- [ ] Conexões WebSocket operando com keepalive ativo sem sofrer desconexão prematura.
- [ ] Testes de GeoIP bloqueando IPs internacionais e liberando tráfego do Brasil.
