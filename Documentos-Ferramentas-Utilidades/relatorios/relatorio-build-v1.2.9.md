# Relatório Técnico de Build e Publicação — AION WEB ENGINE v1.2.9

- **Data UTC:** 2026-12-08T11:50:59.974Z
- **Versão Publicada:** `1.2.9` (`webport-v1.2.9` / `v1.2.9`)
- **Destino Standalone:** `Compilação Final/`
- **Pacote de Distribuição:** `Documentos-Ferramentas-Utilidades/pacotes/AION-WEB-ENGINE-v1.2.9-windows-x64.zip`

## Artefatos Publicados e Hashes SHA-256

| Artefato | Tamanho (bytes) | SHA-256 |
| :--- | ---: | :--- |
| `Compilação Final/Aion Web Engine.exe` | 11894784 | `6c252fc5482c4838db8e432187f4ab685ae13f04795cb552b903506657482efb` |
| `Compilação Final/frontend/wasm/aion_cryengine.wasm` | 2453269 | `d23b2916a7dfbad041f4ec3af2ee9f6334fd457614a53987261303b4299d9f72` |
| `Compilação Final/frontend/wasm/aion_cryengine.js` | 91581 | `5fa9a4c58609b118a16c808eb2d602ad9d789810f61caaaaf0a17bb60b903fb8` |
| `AION-WEB-ENGINE-v1.2.9-windows-x64.zip` | 21159972 | `c4e01d46ae5f40729bf5a118b46eed4cfa695b7106389ed379360b8854b7a9cc` |

## Validações Executadas Antes da Promoção
- Sintaxe JavaScript validada via `node --check` em todo o `backend/` e `frontend/`.
- Compilação Emscripten C++20 (`-O3 -flto -msimd128`) para `frontend/wasm/aion_cryengine.wasm`.
- Compilação Release Rust (`launcher/Cargo.toml` v1.2.9) com metadados `Lost Academy Group` e ícone original.
- Suíte Rust (`cargo test`), suíte Node.js + CryEngine WASM (`npm test`) e auditoria `ConfigManager.runAutomatedAudit()` executadas sem falhas.
- Geração determinística de `release_manifest.json` e `SHA256SUMS` em `Compilação Final/` e `Documentos-Ferramentas-Utilidades/pacotes/`.
