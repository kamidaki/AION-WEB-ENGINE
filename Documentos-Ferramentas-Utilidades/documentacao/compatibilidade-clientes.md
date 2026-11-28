# Compatibilidade Multi-Versão de Clientes e VFS — AION WEB ENGINE

Versão em inglês: [English version](./compatibilidade-clientes.en.md)

---

## 1. Arquitetura Multi-Perfil de Clientes

O [`ClientProfileDetector.js`](../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/ClientProfileDetector.js) e o registro [`EngineProfileRegistry.js`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/js/profiles/EngineProfileRegistry.js) detectam automaticamente no servidor Host a versão e estrutura do cliente Aion apontado por `AION_CLIENT_PATH`:

| Perfil Suportado | Executável / Estrutura Esperada no Host | Comportamento no Host Web Port |
| :--- | :--- | :--- |
| **Aion Classic 5.0 (Padrão)** | `bin64/Aion.bin`, `Data/*.pak`, `L10N/*/Data/*.pak` | Mapeamento integral de VFS, opcodes Classic 5.0, Login/Game/Chat e UI XML. |
| **Aion 4.8 (Lost Academy)** | `LostAcademy/LostAcademy.bin`, `version.dll` / `dxvk.conf`, `Data/*.pak` | Adaptação de assinaturas de rede/UI compatíveis com emuladores 4.8 via perfis. |

---

## 2. Escopo do BYOC vs Host VFS Autoritativo

- **Desenvolvimento (`BYOC` apenas no ambiente dev):** Permite testar localmente sem comitar `.pak`, `.dll` ou `Aion.bin` no repositório Git.
- **Produção (`HOST_VFS_AUTHORITATIVE=true`):** Somente o computador Host mantém a pasta do cliente configurada em `AION_CLIENT_PATH`. O jogador final acessa apenas a URL do navegador sem instalar o cliente ou selecionar pastas locais.
- **Idiomas Desacoplados (`-lang`):** Embora ambientes internos utilizem `-lang:BRA`, [`ClientVfsService.js`](../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/ClientVfsService.js) descobre dinamicamente subpastas `l10n/*` disponíveis no cliente do Host (`BRA`, `ENG`, `ENU`, etc.), respeitando o pacote idiomático configurado.
