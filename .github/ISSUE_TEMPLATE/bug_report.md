---
name: "Relatório Técnico de Falha Reproduzível (Sem Suporte de Instalação)"
about: "Exclusivo para documentar regressões técnicas reproduzíveis acompanhadas de logs 6/6 e hashes SHA-256."
title: "[BUG] "
labels: ["bug", "triage"]
assignees: ["kamidaki"]
---

> [!CAUTION]
> **AVISO OBRIGATÓRIO — NENHUM SUPORTE TÉCNICO SERÁ CONCEDIDO (`SUPPORT.md`):**  
> Este formulário **NÃO** se destina a pedidos de ajuda para instalar, configurar emulador, configurar cliente ou resolver problemas locais. Qualquer *Issue* solicitando suporte ou sem comprovação técnica completa será **fechada imediatamente**.

---

## [01] Especificações Obrigatórias do Ambiente

| Parâmetro Obrigatório | Valor Verificado |
| :--- | :--- |
| **Versão Exata do Client Aion** | Ex.: `Aion Classic 5.0 EU — 5.0.2.6 (bin64)` |
| **SHA-256 `Game.dll`** | `` |
| **SHA-256 `CrySystem.dll`** | `` |
| **SHA-256 `CryPhysics.dll`** | `` |
| **Versão / Revisão do Emulador** | Ex.: `Aion Classic 5.0 — Java 25 LTS` |
| **Modo do Emulador Testado** | `[ ] Online (2106/7777)   [ ] Offline (Modal Nativo de Login)` |

---

## [02] Saída Completa da Suíte Automatizada (`python tests/run_all_tests.py`)

```powershell
# Cole aqui a saída completa da execução de python tests/run_all_tests.py
```

---

## [03] Descrição Técnica e Passos para Reprodução Determinística

1. **Módulo afetado (`src/wasm_engine`, `server`, `manager`, `web`):**
2. **Passos exatos para reproduzir:**
3. **Comportamento técnico observado vs. esperado:**
