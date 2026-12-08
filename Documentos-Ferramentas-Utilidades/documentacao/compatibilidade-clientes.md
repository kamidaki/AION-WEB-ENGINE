# Compatibilidade Multi-Versão de Clientes e VFS — AION WEB ENGINE

Versão em inglês: [English version](./compatibilidade-clientes.en.md)

---

## 1. Alvo Inicial Obrigatório e Expansão Modular (Fase 4)

> [!IMPORTANT]
> O desenvolvimento atual concentra-se **exclusivamente no cliente e emulador Aion Classic 5.0** até que o núcleo web atinja uma base estável e jogável. A adaptação para demais versões (**Aion Retail NA**, **Aion Retail EU** e **Aion Classic EU**) integra a **Fase 4** do roadmap e será estruturada de maneira modular para não comprometer o núcleo Classic 5.0.

O [`ClientProfileDetector.js`](../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/ClientProfileDetector.js) e o registro [`EngineProfileRegistry.js`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/js/profiles/EngineProfileRegistry.js) fornecem a fundação modular de detecção automática de perfis no servidor Host sobre o diretório configurado em `AION_CLIENT_PATH`:

| Perfil | Estágio no RoadMap | Estrutura Esperada no Host | Comportamento no Host Web Port |
| :--- | :---: | :--- | :--- |
| **Aion Classic 5.0 (Alvo Inicial Prioritário)** | **Fases 1–3 (Ativo)** | `bin64/Aion.bin`, `Data/*.pak`, `L10N/*/Data/*.pak` | Mapeamento integral de VFS, opcodes Classic 5.0, Login/Game/Chat e UI XML nativa. |
| **Aion Retail NA / Retail EU / Classic EU** | **Fase 4 (Modular Planejada)** | Estrutura modular por versão e tabela de opcodes/VFS específica | Cada versão terá adaptadores isolados sem interferir na implementação estável do Classic 5.0. |

---

## 2. Escopo do BYOC (Fase 1) vs Centralização no HOST (Fase 2)

- **Fase 1 (Desenvolvimento / BYOC):** O modelo *Bring Your Own Client* permite desenvolvimento e validação local sem jamais versionar `.pak`, `.dll` ou `Aion.bin` no repositório Git.
- **Fase 2 (Centralização no HOST — `HOST_VFS_AUTHORITATIVE=true`):** Somente a aplicação Aion Web Engine executada no HOST mantém acesso somente leitura ao diretório do cliente (`AION_CLIENT_PATH`). Jogadores conectam-se diretamente pelo navegador via URL sem baixar ou instalar o cliente completo localmente, recebendo apenas os recursos sob demanda via HTTP Range `206` com cache temporário local (OPFS/IndexedDB).
- **Idiomas Desacoplados (`L10N`):** [`ClientVfsService.js`](../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/ClientVfsService.js) descobre dinamicamente subpastas `L10N/*` disponíveis no cliente do Host (`BRA`, `ENG`, `ENU`, `MOB`), preservando os pacotes originais intactos.
