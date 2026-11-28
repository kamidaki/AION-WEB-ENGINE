# Aion Classic 5.0 Emulator Compatibility — AION WEB ENGINE

English version: [Portuguese version](./compatibilidade-emulador.md)

---

## 1. Protocol & Server Integration

- **LoginServer (`:2106`):** Standard Blowfish ECB + RSA-1024 `CM_LOGIN` carrying `ncotp = 0x57454250` (`'WEBP'`), Passkey PIN validation, and nickname availability checks.
- **GameServer (`:7777` / `:7778`):** Classic 5.0 Rolling-XOR cipher (`SM_KEY`), `76B` bilateral appearance payloads, `WasmEntitySnapshot[]` state updates, Domains A–H packets, and `CM_PLAY_MOVIE_END` (`0x0123`) acknowledgments.
- **ChatServer (`:10241`):** Proxied transparently over `/ws/aion?target=chat` with `[u16_le len][u8 op][payload]` framing following `SM_CHAT_INIT`.
- **Language Independence & Version Rules:** Dynamically resolves available `l10n/*` locales on the Host and supersedes Win32 `version.dll` hooks cleanly inside [`WebCompatibilityAdapter.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/js/net/WebCompatibilityAdapter.js) (see [`VERSION_DLL.en.md`](./VERSION_DLL.en.md)).
