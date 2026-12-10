# Política e Arquitetura de Segurança — AION WEB ENGINE

Versão em inglês: [English version](Documentos-Ferramentas-Utilidades/documentacao/en/SECURITY.en.md)

<p align="center">
  <a href="./SECURITY.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_(PT--BR)-10b981?style=for-the-badge" alt="PT-BR Padrão" /></a>
  <a href="./Documentos-Ferramentas-Utilidades/documentacao/arquitetura.md"><img src="https://img.shields.io/badge/Arquitetura-arquitetura.md-3b82f6?style=for-the-badge" alt="Arquitetura" /></a>
  <a href="./CONTRIBUTING.md"><img src="https://img.shields.io/badge/Contribui%C3%A7%C3%A3o-CONTRIBUTING.md-0ea5e9?style=for-the-badge" alt="CONTRIBUTING.md" /></a>
</p>

> [!IMPORTANT]
> **ISOLAMENTO ESTRITO DE SUPERFÍCIE ADMINISTRATIVA E ZERO VAZAMENTO DE CREDENCIAIS:**
> Todos os endpoints privilegiados (`/api/admin/*`, `/api/setup/*`, `/api/update/*`) exigem obrigatoriamente origem loopback/LAN local ou cabeçalho autenticado (`X-Aion-Admin-Token` / `Authorization: Bearer`) validado por comparação em tempo constante (`crypto.timingSafeEqual`) contra `AION_ADMIN_SECRET`. Segredos de exemplo/placeholder são rejeitados automaticamente, requisições cross-origin de sites terceiros são bloqueadas (anti-CSRF/DNS-rebinding em localhost) e nenhum segredo ou token é serializado em respostas HTTP.

---

## 1. Pipeline de Filtragem e Fronteiras de Proteção

```mermaid
flowchart TD
    Req["Requisição HTTP ou Upgrade WS no Host Web Port (:3000)"]
    Req --> Guard["SecurityShield + GeoIPService<br/>(Host Header + IP Real TCP + Rate Limit + WAF)"]
    Guard -->|"Host Inválido / IP Bloqueado / Flood"| Block["HTTP 400 / 403 / 429<br/>Bloqueio Imediato + Evento de Auditoria"]
    Guard -->|"Tráfego Autorizado"| Route{"Superfície Acessada"}

    Route -->|"/api/admin/*, /api/setup/*, /api/update/*"| CheckOrigin{"Mesma Origem / Local<br/>e Admin Autorizado?"}
    CheckOrigin -->|"Não"| Deny403["HTTP 403 Forbidden (Sem CORS *)"]
    CheckOrigin -->|"Sim"| ExecAdmin["Operação Controlada + Allowlist de Chaves"]

    Route -->|"/api/byoc/pak e /api/vfs/file"| CheckPak{"Traversal Guard + Allowlist<br/>(Sem '..', bin32/bin64, Screenshot ou .env/.key)"}
    CheckPak -->|"Inválido"| Deny400["HTTP 403 / 404"]
    CheckPak -->|"Válido"| Slice206["Fatia Somente Leitura Range 206<br/>+ ETag Imutável / Cache"]

    Route -->|"WS Upgrade /ws/aion?target=..."| CheckWs{"Host/GeoIP/IP Válidos<br/>+ Alvo Permitido (login/game/chat)"}
    CheckWs -->|"Não Autorizado"| DenyWs["HTTP 403 / TARGET_NOT_ALLOWED"]
    CheckWs -->|"Autorizado"| ProxyTcp["Relay Binário Isolado por Sessão"]
```

---

## 2. Matriz de Controles de Segurança Implementados

| Domínio de Segurança | Mecanismo Implementado | Módulo Responsável |
| :--- | :--- | :--- |
| **Autenticação Admin & Anti-CSRF Localhost** | Validação em tempo constante (`crypto.timingSafeEqual`), rejeição de placeholders/segredos curtos (`< 16` chars), bloqueio de requisições cross-origin e remoção de `Access-Control-Allow-Origin: *` em rotas privilegiadas (`/api/admin/*`, `/api/setup/*`, `/api/update/*`). | [`SecurityMiddleware.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/http/SecurityMiddleware.js), [`HttpHelpers.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/http/HttpHelpers.js) |
| **Proteção de Configurações & Painel `/admin`** | Autenticação obrigatória em `/api/admin/metrics`, `/api/admin/logs` e `/api/admin/settings` (inclusive quando `ADMIN_ACCESS_LAN_ONLY=false`), mascaramento de tokens, allowlist explícita de variáveis mutáveis (bloqueando `NODE_OPTIONS`/`PATH`/`LD_PRELOAD`), cabeçalhos `X-Frame-Options: DENY` e `CSP frame-ancestors 'none'` em `/admin`. | [`AdminRoutes.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/routes/AdminRoutes.js), [`StaticFileServer.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/http/StaticFileServer.js) |
| **Isolamento de Setup e Caminhos do Host** | Mascaramento de `currentClientPath` (`[HOST_AUTHORITATIVE]`) e omissão de `appData` para não-admins em `/api/setup/status`; bloqueio `403` em `/api/setup/validate-path` e `/api/setup/save` para clientes não autorizados. | [`SetupConfigRoutes.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/routes/SetupConfigRoutes.js) |
| **Segurança do Auto-Updater** | Autenticação admin obrigatória em `/api/update/*` sem expor `token`/`publicKey`, remoção completa de leitura automática de `git credential fill`, exigência de `HTTPS` e allowlist de domínios GitHub (`api.github.com`, `github.com`, `*.githubusercontent.com`), proteção anti-traversal (`CWE-22`) e verificação SHA-256 / anti-downgrade. | [`UpdateRoutes.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/routes/UpdateRoutes.js), [`GitHubUpdater.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/GitHubUpdater.js), [`UpdateTransfer.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/updater/UpdateTransfer.js) |
| **Geração Criptográfica de Segredos no Launcher** | Geração automática de chaves aleatórias de 256 bits (`64` hex) via `BCryptGenRandom` (Win32 CNG) / `/dev/urandom` na criação de `.env`, sem nenhum segredo fixo no código-fonte. | [`launcher/src/main.rs`](Código%20Fonte%20-%20Aion%20Web%20Port/launcher/src/main.rs) |
| **Firewall GeoIP, WAF & Proteção WebSocket** | Validação de `Host`, `GeoIPService` e lista de IPs bloqueados aplicada tanto em HTTP quanto no evento `upgrade` de `/ws/aion`, além de allowlist anti-SSRF de alvos TCP (`login`/`game`/`chat`). | [`server.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/server.js), [`GeoIPService.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/GeoIPService.js), [`SecurityShield.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/SecurityShield.js), [`AionWsTcpProxy.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/AionWsTcpProxy.js) |
| **Proteção de VFS Somente Leitura** | Normalização canônica anti-traversal (`path.resolve`) + bloqueio de diretórios sensíveis (`bin32`, `bin64`, `Screenshot`, `.git`) e extensões proibidas (`.exe`, `.dll`, `.env`, `.key`, `.pem`, `.pfx`, `.p12`). | [`ClientVfsService.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/ClientVfsService.js), [`PakDirectoryScanner.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/vfs/PakDirectoryScanner.js) |
| **Edge Worker Cloudflare** | Bloqueio na borda de `/api/admin/*`, `/api/setup/*` e `/api/update/*`, comparação exata de `Origin`/`Referer`, rejeição de token placeholder, proteção contra percent-encoding malformado, bloqueio de scanners e cabeçalhos de segurança. | [`cloudflare/worker.js`](Código%20Fonte%20-%20Aion%20Web%20Port/cloudflare/worker.js) |
| **Sanitização HTML de Diálogos & CI Público** | Renderizador `0x81` livre de XSS (`DialogHtmlEngine.js`); workflows públicos do GitHub executam `pr_analyzer.py` e `pr_autofix.py` exclusivamente a partir da branch base confiável (`main`), bloqueando auto-aprovação de PRs externos que alterem `.github/`. | [`DialogHtmlEngine.js`](Código%20Fonte%20-%20Aion%20Web%20Port/frontend/js/ui/DialogHtmlEngine.js), [`.github/workflows/pr-review-checks.yml`](.github/workflows/pr-review-checks.yml), [`.github/scripts/pr_bot.js`](.github/scripts/pr_bot.js) |
| **Guarda Pré-Commit para Repositório Público e Agentes de IA** | Regras obrigatórias em `AGENTS.md` + scanner local `pre_commit_guard.mjs` que bloqueia arquivos proibidos (`.env`, `.pem`, `.key`, `.pak`, `.dll`, `.sqlite`, `.db`) e segredos (webhooks, tokens, JWTs, chaves privadas, senhas) antes de qualquer `git commit`/`git push`. | [`AGENTS.md`](AGENTS.md), [`pre_commit_guard.mjs`](Documentos-Ferramentas-Utilidades/ferramentas/security/pre_commit_guard.mjs) |

---

## 3. Histórico Verificado de Remediações de Segurança

| Identificador / CWE | Severidade | Componente | Remediação Aplicada |
| :--- | :---: | :--- | :--- |
| **CWE-200 / CWE-306 (Exposição de Token GitHub)** | Crítica | [`UpdateRoutes.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/routes/UpdateRoutes.js), [`GitHubUpdater.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/GitHubUpdater.js) | Autenticação admin obrigatória em `/api/update/status`, remoção total de `token`/`publicKey` da resposta JSON e remoção da leitura automática via `git credential fill`. |
| **CWE-798 (Segredos Padrão em Código Público)** | Crítica | [`launcher/src/main.rs`](Código%20Fonte%20-%20Aion%20Web%20Port/launcher/src/main.rs), [`SecurityMiddleware.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/http/SecurityMiddleware.js) | Substituição de segredos estáticos por geração aleatória CSPRNG (`BCryptGenRandom` 256-bit) e rejeição explícita de valores placeholder no backend. |
| **CWE-306 / CWE-94 (Bypass Admin & Injeção `.env`)** | Alta | [`AdminRoutes.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/routes/AdminRoutes.js) | Exigência incondicional de `isAuthorizedAdmin` em `/api/admin/metrics`, `/api/admin/logs` e `/api/admin/settings` e allowlist estrita de variáveis mutáveis (impedindo `NODE_OPTIONS`/`PATH`). |
| **CWE-352 / CWE-942 (CORS `*` em Admin Localhost)** | Alta | [`SecurityMiddleware.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/http/SecurityMiddleware.js), [`HttpHelpers.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/http/HttpHelpers.js) | Remoção de `Access-Control-Allow-Origin: *` e bloqueio de origens cross-origin em rotas privilegiadas `/api/admin/*`, `/api/setup/*` e `/api/update/*`. |
| **CWE-863 (Spoofing de CI em Repositório Público)** | Alta | [`.github/workflows/pr-review-checks.yml`](.github/workflows/pr-review-checks.yml), [`.github/scripts/pr_bot.js`](.github/scripts/pr_bot.js) | Checkout confiável de `pr_analyzer.py` e `pr_autofix.py` da branch base, validação de `pr_number`/`head_sha` + `isOwner` via API GitHub e bloqueio de auto-aprovação em PRs externos que alterem `.github/`. |
| **CWE-284 (Bypass GeoIP/WAF em WebSocket Upgrade)** | Alta | [`server.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/server.js) | Validação obrigatória de `Host`, `GeoIPService` e `isIpBlocked` no handler `server.on('upgrade')` de `/ws/aion`. |
| **CWE-22 / CWE-200 (Path Traversal & VFS Leak)** | Alta | [`SetupConfigRoutes.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/routes/SetupConfigRoutes.js), [`PakDirectoryScanner.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/vfs/PakDirectoryScanner.js), [`UpdateTransfer.js`](Código%20Fonte%20-%20Aion%20Web%20Port/backend/updater/UpdateTransfer.js) | Mascaramento de caminhos do host em `/api/setup/status`, bloqueio de `bin32`/`bin64`/`Screenshot`/`.env`/`.key` em `isAllowedLooseRel` e restrição HTTPS + domínios GitHub no updater. |
| **CWE-346 / CWE-400 (Origin Bypass & `ws` DoS)** | Média | [`cloudflare/worker.js`](Código%20Fonte%20-%20Aion%20Web%20Port/cloudflare/worker.js), [`package.json`](Código%20Fonte%20-%20Aion%20Web%20Port/package.json) | Comparação exata de `URL.origin` no Worker, bloqueio edge de `/api/setup/*` e `/api/update/*`, `try/catch` em `decodeURIComponent` e `ws >= 8.23.0` (`0` vulnerabilidades no `npm audit`). |

---

## 4. Divulgação Responsável de Vulnerabilidades

Se você identificar uma vulnerabilidade técnica explorável neste projeto:

1. **NÃO abra uma Issue pública** detalhando o vetor ou provas de conceito de exploração.
2. Submeta um relatório confidencial exclusivamente através dos [**GitHub Private Security Advisories**](https://github.com/kamidaki/AION-WEB-ENGINE/security/advisories/new) deste repositório.
3. Inclua passos objetivos de reprodução, componente afetado e impacto técnico estimado.
