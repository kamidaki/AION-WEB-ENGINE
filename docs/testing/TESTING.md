# Procedimentos de Teste e Validação Técnica — AION WEB ENGINE

Este documento descreve as suítes de teste automatizadas do **AION WEB ENGINE**, cobrindo 107 casos de teste unitários, de integração, carga multi-sessão e benchmark de performance.

---

## 1. Visão Geral das Suítes de Teste

| Suíte de Testes | Arquivo | Casos de Teste | Escopo de Validação |
| :--- | :--- | :---: | :--- |
| **AAA+ Engineering Directive & Carga 120 Sessões** | `tests/aaa_engineering_directive.test.js` | 12 | Latência de input sub-ms, memória compartilhada Win32, raycast 3D de terreno, isolamento multi-monitor/blur, remoção do WebGL1, benchmark 500 frames (120 FPS), sincronização de cursores, carga progressiva (1 a 120 sessões), isolamento de sessão (`ERR_CROSS_SESSION_FORBIDDEN`), hooks de proteção `Version.dll`. |
| **Reconstrução AAA & Admin** | `tests/aaa_reconstruction.test.js` | 5 | GeoIP, Fila de Espera, Sessão por Dispositivo, Dashboard Admin, Safe Restart. |
| **Centralização Administrativa, Segurança & Cloudflare** | `tests/administrative_migration_and_security.test.js` | 10 | Limite de dispositivo, resiliência DHCP/VPN, conexão manual na fila, protocolo de desconexão segura, host headers (lostacademygroup.com / ext), anti-spoofing CF-Connecting-IP, graceful shutdown por etapas, Cloudflare Edge Worker (anti-bot, WAF, rate limiting). |
| **Backends Gráficos e Matemática** | `tests/graphics_backends.test.js` | 7 | Mat4 3D, LookAt, TRS, Contrato RAL (WebGPU/WebGL2), Malha de Terreno, Malha de Personagem. |
| **Aceitação e Evidência REA** | `tests/rea_acceptance.test.js` | 5 | Inspeção de exportações PE, ausência de deadlocks, verificação estática de DLL via REA MCP. |
| **Requisitos Arquiteturais & Segurança E2E** | `tests/webport_requirements.test.js` | 68 | Fallbacks universais de UUID e SHA-256, Autonomous Login, Bridge de input, version.dll dual mode, Gzip HTTP, proteção contra abas duplicadas e integração E2E. |

---

## 2. Como Executar os Testes

Execute no PowerShell na raiz do projeto:
```powershell
npm test
```

A saída esperada deve relatar:
```text
ℹ tests 107
ℹ suites 5
ℹ pass 107
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```
Nenhum teste ignorado (*skipped*) ou falho é aceitável para publicação.
