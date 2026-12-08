# Multi-Version Client Compatibility & VFS — AION WEB ENGINE

Portuguese version (canonical): [Versão em Português (PT-BR)](./compatibilidade-clientes.md)

---

## 1. Mandatory Initial Target & Modular Expansion (Phase 4)

> [!IMPORTANT]
> Current development targets **exclusively the Aion Classic 5.0 client and emulator** until the browser engine reaches a stable, playable baseline. Modular support for additional versions (**Aion Retail NA**, **Aion Retail EU**, and **Aion Classic EU**) belongs to **Phase 4** of the roadmap so each version can be adapted cleanly without disrupting Classic 5.0.

[`ClientProfileDetector.js`](../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/ClientProfileDetector.js) and [`EngineProfileRegistry.js`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/js/profiles/EngineProfileRegistry.js) provide the modular profile foundation on the Host inspecting `AION_CLIENT_PATH`:
- **Aion Classic 5.0 (Primary Initial Target — Phases 1–3):** `bin64/Aion.bin`, `Data/*.pak`, `L10N/*/Data/*.pak`, Classic 5.0 VFS, protocol opcodes, and native XML UI.
- **Aion Retail NA / Retail EU / Classic EU (Phase 4 — Modular Planned):** Isolated version profiles and protocol adapters structured after the Classic 5.0 core stabilizes.

## 2. Dev BYOC (Phase 1) vs Centralized Host VFS (Phase 2)

- **Phase 1 (Development BYOC):** Allows local development and testing without ever committing `.pak`, `.dll`, or `Aion.bin` files to Git.
- **Phase 2 (Centralized Host — `HOST_VFS_AUTHORITATIVE=true`):** Only the Aion Web Engine running on the HOST accesses the original client files. Players connect through their browsers without downloading or installing the complete client locally, relying on on-demand HTTP Range `206` delivery and temporary local OPFS/IndexedDB caching with automatic `L10N/*` locale discovery (`BRA`, `ENG`, `ENU`, `MOB`).
