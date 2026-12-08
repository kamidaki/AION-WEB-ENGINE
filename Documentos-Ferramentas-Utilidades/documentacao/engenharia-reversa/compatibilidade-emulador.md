# Compatibilidade com Emuladores Aion Classic 5.0 — AION WEB ENGINE

Versão em inglês: [English version](./compatibilidade-emulador.en.md)

---

## 1. Handshake `CM_LOGIN` (`ncotp = 0x57454250` `'WEBP'`)

No bloco criptografado RSA-1024 de `CM_LOGIN`, o módulo [`AionNetLogin.cpp`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/engine/src/net/AionNetLogin.cpp) grava `ncotp = 0x57454250` (`"WEBP"` em ASCII) para identificar sessões do navegador no LoginServer sem exigir injeção Win32 em servidor ou cliente nativo no navegador.

---

## 2. Adaptações em Emuladores (LoginServer, GameServer e ChatServer)

- **`LoginServer (porta 2106)` / `CM_LOGIN.java`:** Reconhecimento opcional do marcador de cliente WebPort (`isWebClient`), mantendo autenticação Blowfish/RSA padrão compatível com emuladores Classic 5.0.
- **`GameServer (portas 7777 / 7778)` / `AionConnection.java`:** Integração padrão com opcode wire, `SM_KEY` Rolling-XOR de 8 bytes, pacotes de lobby (`SM_SERVER_LIST`, `SM_CHARACTER_SELECT` Passkey, `CM_CREATE_CHARACTER` `76B`, `CM_CHECK_NICKNAME`), Domínios A–H e `CM_PLAY_MOVIE_END` (`0x0123`) ao final de cutscenes.
- **`ChatServer (porta 10241)`:** Encapsulamento via `/ws/aion?target=chat` usando framing `[u16_le len][u8 op][payload]` após recebimento de `SM_CHAT_INIT` (`230`) e envio de `CM_CHAT_AUTH` (`0x017C`).
- **Idiomas Desacoplados:** O Host Web Port lê dinamicamente a pasta `l10n/*` configurada no cliente local do servidor, operando independentemente com `-lang:BRA`, `-lang:ENG` ou `-lang:ENU`.
- **Regras `Version.dll` na Web:** Adaptadas integralmente sem DLL Win32 por [`WebCompatibilityAdapter.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/js/net/WebCompatibilityAdapter.js) conforme auditoria [`VERSION_DLL.md`](./VERSION_DLL.md).
