# Política de Segurança e Arquitetura de Proteção — AION WEB ENGINE

<p align="center">
  <a href="./SECURITY.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Padrão" /></a>
  <a href="./docs/en/SECURITY.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Admin_API-LAN_Only_%2B_Bearer_Token-10b981?style=flat-square" alt="Admin Protected" />
  <img src="https://img.shields.io/badge/Firewall-GeoIP_Brasil_(BR)-0ea5e9?style=flat-square" alt="GeoIP BR" />
  <img src="https://img.shields.io/badge/Sess%C3%B5es-Single--Session_Lock-6366f1?style=flat-square" alt="Single Session" />
  <img src="https://img.shields.io/badge/WAF-Anti--DDoS_%26_Rate_Limit-f59e0b?style=flat-square" alt="WAF Protected" />
</p>

> [!IMPORTANT]
> **ISOLAMENTO DE SUPERFÍCIE ADMINISTRATIVA E CONTROLE DE ACESSO:**  
> Todos os endpoints administrativos (`/api/admin/*`) e o painel `/admin` aceitam exclusivamente conexões originadas de rede local (LAN / Loopback) ou com cabeçalho de autorização `Bearer <AION_ADMIN_SECRET>`. Jogadores externos na web jamais possuem acesso direto às funções de controle do servidor.

---

## 1. Política Geográfica e Limitação Regional (GeoIP)

Por padrão de fábrica, o **AION WEB ENGINE** restringe conexões de rede exclusivamente a IPs originados do **Brasil (BR)** e endereços de rede local privada (LAN):
- Conexões internacionais sem IP brasileiro registrado no banco de dados GeoIP são rejeitadas com `HTTP 403 Forbidden` (`reason: GEOGRAPHIC_POLICY_BLOCKED`).
- Operadores que desejem estender o acesso a outras localidades devem configurar explicitamente `GEOIP_ALLOWED_COUNTRIES` no seu arquivo `.env`.

---

## 2. Camadas de Segurança e Filtragem de Requisições

```mermaid
flowchart TD
    Req["Requisição Web / WebSocket (:3000)"] --> Geo{"GeoIP Firewall<br/>IP é do Brasil (BR) ou LAN?"}
    Geo -->|"Não"| DenyGeo["HTTP 403 Forbidden<br/>Bloqueio Geográfico"]
    Geo -->|"Sim"| Rate{"Rate Limiting & WAF<br/>Limite de Requisições OK?"}
    Rate -->|"Não"| DenyRate["HTTP 429 Too Many Requests<br/>Bloqueio Temporário"]
    Rate -->|"Sim"| Route{"Tipo de Rota Solicitada"}
    
    Route -->|"/api/admin/*"| AuthCheck{"É LAN ou possui<br/>AION_ADMIN_SECRET?"}
    AuthCheck -->|"Não"| DenyAdmin["HTTP 403 Forbidden"]
    AuthCheck -->|"Sim"| AllowAdmin["Acesso Administrativo"]
    
    Route -->|"/api/auth/login"| SessionLock{"Sessão Já Ativa<br/>para esta Conta?"}
    SessionLock -->|"Sim (Mesma Conta em outra aba)"| DenyLock["HTTP 409 Conflict<br/>ERR_SESSION_ALREADY_ACTIVE"]
    SessionLock -->|"Não"| GrantSession["Concede Lease de Sessão Exclusiva"]
```

---

## 3. Matriz de Controles de Segurança Implementados

| Domínio de Segurança | Mecanismo Implementado | Componente Responsável |
| :--- | :--- | :--- |
| **Proteção de Endpoints Admin** | Restrição LAN/Loopback + segredo `AION_ADMIN_SECRET` | [`server/server.js`](./server/server.js) |
| **Defesa Contra Multicontas** | `MAX_SESSIONS_PER_DEVICE` (limite por fingerprint) | [`server/SessionManager.js`](./server/SessionManager.js) |
| **Exclusividade de Sessão** | Lock estrito de sessão única com lease TTL (15s) | [`server/SessionManager.js`](./server/SessionManager.js) |
| **Proteção Anti-Traversal** | Validação de nomes de arquivos em downloads do updater | [`server/GitHubUpdater.js`](./server/GitHubUpdater.js) |
| **Integridade de Atualizações** | Validação SHA-256 e rejeição de downgrades | [`server/GitHubUpdater.js`](./server/GitHubUpdater.js) |
| **Proteção de Segredos** | `.env` protegido pelo `.gitignore`, template seguro em `.env.example` | [`.gitignore`](./.gitignore) |

---

## 4. Reporte Responsável de Vulnerabilidades

Se você identificar qualquer vulnerabilidade de segurança:
1. **NÃO crie uma Issue pública. (Desativado por padrão)**
2. Envie um e-mail confidencial para `databranfuture@gmail.com` ou reporte através do canal privado de Security Advisories do GitHub.
3. Inclua detalhes técnicos, código de reprodução e ambiente utilizado.

---

## 5. Histórico e Relatório Oficial de Vulnerabilidades Corrigidas

Em estrita conformidade com os requisitos de auditoria contínua, governança e conformidade institucional, a tabela abaixo registra todas as vulnerabilidades de segurança identificadas, mitigadas e auditadas no ecossistema **AION WEB ENGINE**, suas respectivas classificações CWE, datas de remediação e fontes oficiais:

| ID de Referência / CWE | Severidade | Componente Afetado | Descrição da Vulnerabilidade e Risco | Solução / Remediação Implementada | Data da Correção | Fonte Oficial do Report |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **CWE-22**<br/>Path Traversal | **Alta** (CVSS 7.5) | [`server/GitHubUpdater.js`](./server/GitHubUpdater.js) | Metadados de assets do GitHub Release com nomes arbitrários (`../`) podiam escapar da pasta de destino e sobrescrever arquivos no disco do host. | Sanitização estrita com `path.basename()`, filtragem de caracteres alfanuméricos seguros e validação de limites canônicos com `path.resolve()`. | 05/11/2026 | **GitHub Advisory Database**<br/>(CWE-22 Standard) |
| **CWE-362**<br/>Race Condition | **Média** (CVSS 6.5) | [`server/SessionManager.js`](./server/SessionManager.js) | Condição de corrida na fila de espera onde múltiplos clientes simultâneos podiam reivindicar o mesmo slot liberado ou burlar a cota de sessões por dispositivo. | Sistema transacional de ingressos (QueueTickets) com timeout de reserva (`reservationTimeoutMs`), verificação atômica de posse e limpeza de tickets órfãos. | 05/11/2026 | **OWASP API Security**<br/>(API3:2023 / CWE-362) |
| **CWE-20 / CWE-918**<br/>Host Injection & SSRF | **Média** (CVSS 6.1) | [`server/server.js`](./server/server.js) | Injeção no cabeçalho HTTP `Host` podia iludir verificações de LAN/Loopback e expor endpoints administrativos a agentes externos não autenticados. | Validação estrita baseada exclusivamente no IP de transporte TCP (`req.socket.remoteAddress`), rejeição de headers forjados e exigência de token Bearer `AION_ADMIN_SECRET`. | 05/11/2026 | **GitHub Advisory Database**<br/>(CWE-20 / CWE-918) |
| **CWE-400**<br/>Uncontrolled Resource Consumption | **Média** (CVSS 5.3) | [`server/SceneServer.js`](./server/SceneServer.js)<br/>[`server/SessionManager.js`](./server/SessionManager.js)<br/>[`server/SecurityShield.js`](./server/SecurityShield.js) | Loops contínuos de simulação (30Hz) e intervalos ativos de limpeza mesmo com 0 jogadores conectados, provocando consumo periódico desnecessário de CPU em modo ocioso. | Arquitetura de ticks orientada a demanda (`_ensureTickLoop`, `_ensureReaper`, `_ensureCleanup`): timers são pausados imediatamente quando o servidor está ocioso, garantindo 0% de CPU. | 05/11/2026 | **MITRE CVE Standard**<br/>(CWE-400 Resource Drain) |
| **CWE-200 / CWE-798**<br/>Information Exposure | **Baixa** (CVSS 3.8) | `.env.example`<br/>[`server/AionHostEngine.js`](./server/AionHostEngine.js) | Presença de caminhos absolutos do ambiente local do desenvolvedor (`D:\...`) e segredos padrão em código rastreado pelo Git. | Migração total para isolamento portátil no `%APPDATA%` via `AppDataManager`, higienização de templates públicos e resolução dinâmica de caminhos de instalação. | 05/11/2026 | **CWE / NIST NVD**<br/>(CWE-200 / CWE-798) |
| **CVE-2024-37890**<br/>GHSA-3h5v-q93c-6h6q<br/>(CWE-400 DoS) | **Média** (CVSS 7.5) | `node_modules/ws`<br/>[`package.json`](./package.json) | Vulnerabilidade no pacote `ws` onde requisições HTTP com excesso de headers ultrapassando `server.maxHeadersCount` podiam causar encerramento anormal (DoS) do processo. | Atualização estrita da dependência para `ws >= 8.17.1` (versão instalada e fixada: `8.22.1`), além de limites estritos em `server.maxHeadersCount` e `MAX_REQUEST_BODY_SIZE`. | 05/11/2026 | **GitHub Dependabot Alert #1**<br/>(Advisory Database / NIST NVD) |
