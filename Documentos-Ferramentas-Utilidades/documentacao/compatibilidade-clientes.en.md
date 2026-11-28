# Multi-Version Client Compatibility & VFS — AION WEB ENGINE

English version: [Portuguese version](./compatibilidade-clientes.md)

---

## 1. Client Profile Auto-Detection

[`ClientProfileDetector.js`](../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/ClientProfileDetector.js) and [`EngineProfileRegistry.js`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/js/profiles/EngineProfileRegistry.js) inspect `AION_CLIENT_PATH` on the Host to configure VFS discovery and protocol decoding:
- **Aion Classic 5.0 (Primary):** `bin64/Aion.bin`, standard `Data/*.pak` + `L10N/*/Data/*.pak`.
- **Aion 4.8 (Lost Academy):** `LostAcademy/LostAcademy.bin`, `version.dll` / `dxvk.conf`, multi-version profile negotiation.

## 2. Dev-Only BYOC vs Authoritative Host VFS

BYOC applies strictly to development. In production (`HOST_VFS_AUTHORITATIVE=true`), only the Host holds the client directory while remote browsers consume immutable Range `206` PAK slices purely through the web URL, with automatic `l10n/*` locale detection (`BRA`, `ENG`, `ENU`).
