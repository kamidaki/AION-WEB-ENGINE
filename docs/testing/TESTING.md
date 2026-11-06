# Procedimentos de Teste e Validação Técnica — AION WEB ENGINE

Este documento descreve as 8 suítes de teste automatizadas do **AION WEB ENGINE**, cobrindo 75 casos de teste unitários e de integração.

---

## 1. Visão Geral das Suítes de Teste

| Suíte de Testes | Arquivo | Casos de Teste | Escopo de Validação |
| :--- | :--- | :---: | :--- |
| **Migração Administrativa e Segurança** | `tests/administrative_migration_and_security.test.js` | 7 | Limite de contas por máquina, token persistente/fingerprint, conexão manual administrativa, desconexão segura, host header mDNS, restrição anti-spoofing de proxy. |
| **Reconstrução AAA & Admin** | `tests/aaa_reconstruction.test.js` | 5 | GeoIP, Fila de Espera, Sessão por Dispositivo, Dashboard Admin, Safe Restart. |
| **Auditoria Corretiva (Fase 1 a 4)** | `tests/corrective_audit_suite.test.js` | 12 | Isolamento de AppData, ConfigManager LRU, GitHubUpdater, Downgrade Defense, Traversal Defense, Assistente de Setup. |
| **Backends Gráficos e Matemática** | `tests/graphics_backends.test.js` | 7 | Mat4 3D, LookAt, TRS, Contrato RAL (WebGPU/WebGL2), Malha de Terreno, Malha de Personagem. |
| **Aceitação e Evidência REA** | `tests/rea_acceptance.test.js` | 13 | Inspeção de exportações PE, ausência de deadlocks, verificação estática de DLL. |
| **Integração E2E do Servidor** | `tests/server_e2e.test.js` | 12 | Login/Logout, WebSocket /ws/scene, Frame Buffer, Dispatch de Input, Restart limpo. |
| **Segurança Estrita de Sessão** | `tests/session_security.test.js` | 9 | Conflito 409 em múltiplas abas, renovação de heartbeat, force takeover, expiração por timeout. |
| **Requisitos Arquiteturais** | `tests/webport_requirements.test.js` | 10 | Fallbacks universais de UUID e SHA-256, Autonomous Login, Bridge de input, version.dll dual mode, Gzip HTTP. |

---

## 2. Como Executar os Testes

Execute no PowerShell na raiz do projeto:
```powershell
npm test
```

A saída esperada deve relatar:
```text
ℹ tests 75
ℹ suites 4
ℹ pass 75
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```
Nenhum teste ignorado (*skipped*) ou falho é aceitável para publicação.
