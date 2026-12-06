# Relatório Técnico de Build e Publicação — AION WEB ENGINE v1.2.9

- **Data UTC:** 2026-12-06T07:37:21.748Z
- **Versão Publicada:** `1.2.9` (`webport-v1.2.9` / `v1.2.9`)
- **Destino Standalone:** `Compilação Final/`
- **Pacote de Distribuição:** `Documentos-Ferramentas-Utilidades/pacotes/AION-WEB-ENGINE-v1.2.9-windows-x64.zip`

## Artefatos Publicados e Hashes SHA-256

| Artefato | Tamanho (bytes) | SHA-256 |
| :--- | ---: | :--- |
| `Compilação Final/Aion Web Engine.exe` | 11888128 | `0a09ca1bb28646049c505886585c5219e8d674973eb54a107a9080765891230c` |
| `Compilação Final/frontend/wasm/aion_cryengine.wasm` | 2435395 | `6ef14e99393fbd9831071b712eae9fceb675eb7db05d51b5928804e9280c2a54` |
| `Compilação Final/frontend/wasm/aion_cryengine.js` | 91402 | `a0efcf5e506f0399ce21bd4043fe4ac2fc0076469f155396b80f4a09e2e72913` |
| `AION-WEB-ENGINE-v1.2.9-windows-x64.zip` | 20966161 | `58d8593f246ce3889788cc04813aa0cea95214443f23055dd161029cb7148be0` |

## Validações Executadas Antes da Promoção
- Sintaxe JavaScript validada via `node --check` em todo o `backend/` e `frontend/`.
- Compilação Emscripten C++20 (`-O3 -flto -msimd128`) para `frontend/wasm/aion_cryengine.wasm`.
- Compilação Release Rust (`launcher/Cargo.toml` v1.2.9) com metadados `Lost Academy Group` e ícone original.
- Suíte Rust (`cargo test`), suíte Node.js + CryEngine WASM (`npm test`) e auditoria `ConfigManager.runAutomatedAudit()` executadas sem falhas.
- Geração determinística de `release_manifest.json` e `SHA256SUMS` em `Compilação Final/` e `Documentos-Ferramentas-Utilidades/pacotes/`.
