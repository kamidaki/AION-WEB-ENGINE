# Relatório Técnico de Build e Publicação — AION WEB ENGINE v1.2.7

- **Data UTC:** 2026-11-28T17:18:23.448Z
- **Versão Publicada:** `1.2.7` (`webport-v1.2.7` / `v1.2.7`)
- **Destino Standalone:** `Compilação Final/`
- **Pacote de Distribuição:** `Documentos-Ferramentas-Utilidades/pacotes/AION-WEB-ENGINE-v1.2.7-windows-x64.zip`

## Artefatos Publicados e Hashes SHA-256

| Artefato | Tamanho (bytes) | SHA-256 |
| :--- | ---: | :--- |
| `Compilação Final/Aion Web Engine.exe` | 11888640 | `04bb1fcf4f8bad7a438b2ca36107182085adecf73bda1781e7848a5ea8c41a06` |
| `Compilação Final/frontend/wasm/aion_cryengine.wasm` | 2363530 | `e086289ed84ee47114bd5e0a259c376f3950b42e75e303c89ac11c1923bf58e6` |
| `Compilação Final/frontend/wasm/aion_cryengine.js` | 91402 | `2fcf4bb2d69e4882d024a06f773ab623c92db30734c0208e469f05c346fa4f7b` |
| `AION-WEB-ENGINE-v1.2.7-windows-x64.zip` | 20886304 | `5d335fee7fc889fa776bda6704647676443cdf919098b1486453295ad4bea589` |

## Validações Executadas Antes da Promoção
- Sintaxe JavaScript validada via `node --check` em todo o `backend/` e `frontend/`.
- Compilação Emscripten C++20 (`-O3 -flto -msimd128`) para `frontend/wasm/aion_cryengine.wasm`.
- Compilação Release Rust (`launcher/Cargo.toml` v1.2.7) com metadados `Lost Academy Group` e ícone original.
- Suíte Rust (`cargo test`), suíte Node.js + CryEngine WASM (`npm test`) e auditoria `ConfigManager.runAutomatedAudit()` executadas sem falhas.
- Geração determinística de `release_manifest.json` e `SHA256SUMS` em `Compilação Final/` e `Documentos-Ferramentas-Utilidades/pacotes/`.
