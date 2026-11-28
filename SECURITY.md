# Política e Arquitetura de Segurança — AION WEB ENGINE

Versão em inglês: [English version](Documentos-Ferramentas-Utilidades/documentacao/en/SECURITY.en.md)

> [!IMPORTANT]
> **ISOLAMENTO DE SUPERFÍCIE ADMINISTRATIVA:**  
> Todos os endpoints administrativos (`/api/admin/*`, `/api/setup/*`, `/api/instances/*`) aceitam solicitações exclusivamente via loopback local (`127.0.0.1` / `::1`) ou mediante cabeçalho autenticado `X-Aion-Admin-Token` validado por `AION_ADMIN_SECRET`. Em modo `HOST_VFS_AUTHORITATIVE=true`, rotas de setup local respondem `403 Forbidden` a origens externas e mascaram caminhos internos como `[HOST_AUTHORITATIVE]`.

---

## 1. Pipeline de Filtragem e Fronteiras de Proteção

```mermaid
flowchart TD
    Req["Requisição Recebida no Host Web Port (:3000)"]
    Req --> Guard["SecurityShield + GeoIPService<br/>(IP Real TCP + Rate Limit + WAF)"]
    Guard -->|"IP Bloqueado / Flood"| Block["HTTP 403 / 429<br/>Bloqueio Imediato + Evento Auditoria"]
    Guard -->|"Tráfego Autorizado"| Route{"Rota Solicitada"}

    Route -->|"/api/admin/* e /api/setup/*"| CheckAdmin{"Origem Loopback (127.0.0.1)<br/>ou Token Admin Válido?"}
    CheckAdmin -->|"Não"| Deny403["HTTP 403 Forbidden"]
    CheckAdmin -->|"Sim"| ExecAdmin["Operação Administrativa Controlada"]

    Route -->|"/api/byoc/pak"| CheckPak{"Traversal Guard + Allowlist<br/>(Sem '..' / Somente .pak indexados)"}
    CheckPak -->|"Inválido"| Deny400["HTTP 400 / 403"]
    CheckPak -->|"Válido"| Slice206["Fatia Somente Leitura Range 206<br/>+ ETag Imutável / Cache"]

    Route -->|"/ws/aion?target=..."| CheckWs{"Alvo Permitido<br/>(login :2106 / game :7777 / chat :10241)"}
    CheckWs -->|"Host Não Autorizado"| DenyWs["Fechamento TARGET_NOT_ALLOWED"]
    CheckWs -->|"Autorizado"| ProxyTcp["Relay Binário Isolado por Sessão"]
```

---

## 2. Matriz de Controles Implementados no Repositório

| Domínio de Segurança | Mecanismo Implementado | Módulo Responsável |
| :--- | :--- | :--- |
| **Proteção de Painel e API Admin** | Validação estrita do socket TCP (`remoteAddress`), restrição loopback + `AION_ADMIN_SECRET` e bloqueio de `/api/setup/*` externo | [`Código Fonte - Aion Web Port/backend/server.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/server.js) |
| **Controle Geográfico e WAF** | Regras GeoIP por país (`BR` por padrão + LAN), proteção anti-brute-force, flood HTTP e leitura estrita de cabeçalhos Cloudflare Edge | [`GeoIPService.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/GeoIPService.js), [`SecurityShield.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/SecurityShield.js) |
| **Isolamento de Proxy WebSocket** | Allowlist estrita de destinos `login`/`game`/`chat` bloqueando SSRF contra IPs arbitrários ou metadata cloud (`169.254.169.254`) | [`AionWsTcpProxy.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/AionWsTcpProxy.js) |
| **Segurança do Auto-Updater** | Sanitização `path.basename()`, checagem canônica anti-traversal (`CWE-22`), redirecionamento sem vazamento de `Bearer` ao S3 CDN e checagem SHA-256 | [`GitHubUpdater.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/GitHubUpdater.js) |
| **Prevenção de Vazamento de Segredos** | Variáveis sensíveis isoladas em `.env` ignorado pelo `.gitignore` e varredura automatizada em tempo de teste e PR | [`ConfigManager.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/ConfigManager.js) |
| **Sanitização HTML de Diálogos** | Decodificação `0x81` no WASM + renderizador livre de XSS sem `eval` ou scripts inline no DOM | [`DialogHtmlEngine.js`](Código%20Fonte%20-%20Aion%20Web%20Port/frontend/js/ui/DialogHtmlEngine.js) |

---

## 3. Histórico Verificado de Remediações de Segurança

| Identificador / CWE | Severidade | Componente | Remediação Aplicada |
| :--- | :---: | :--- | :--- |
| **CWE-22 (Path Traversal)** | Alta | [`GitHubUpdater.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/GitHubUpdater.js) e [`server.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/server.js) | Normalização canônica com `path.resolve()` + prefixo obrigatório antes de qualquer acesso em disco. |
| **CWE-362 (Race Condition)** | Média | [`SessionManager.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/SessionManager.js) | Tickets atômicos de fila (`QueueTicket`) com expiração determinística e limite estrito por dispositivo. |
| **CWE-20 / CWE-918 (Host Injection / SSRF)** | Média | [`server.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/server.js) e [`AionWsTcpProxy.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/AionWsTcpProxy.js) | Verificação via socket físico TCP, confiança condicional apenas a CIDRs Cloudflare verificados e allowlist de portas Aion. |
| **CWE-400 (Consumo Ocioso / `ws` DoS)** | Média | [`SessionManager.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/SessionManager.js) e [`package.json`](Código%20Fonte%20-%20Aion%20Web%20Port/package.json) | Timers sob demanda (0% uso ocioso) e biblioteca `ws >= 8.18.0` protegida contra upgrade excessivo de headers. |
| **CWE-200 / CWE-798 (Segredos e Caminhos)** | Baixa | `.env.example` e [`ConfigManager.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/ConfigManager.js) | Remoção de caminhos fixos em código operacional, armazenamento portátil em `%APPDATA%` e auditoria automatizada na suíte. |

---

## 4. Divulgação Responsável de Vulnerabilidades

Caso encontre uma vulnerabilidade de segurança neste projeto:
1. **NÃO abra uma Issue pública** detalhando a exploração.
2. Utilize **GitHub Private Security Advisories** no repositório oficial ou envie relatório privado ao mantenedor (`databranfuture@gmail.com`).
3. Inclua passos objetivos de reprodução, componente afetado e impacto técnico.
