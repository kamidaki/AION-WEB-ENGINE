# Relatório Técnico de Build e Publicação — AION WEB ENGINE v1.2.6

- **Data UTC:** 2026-11-28T11:42:16.178Z
- **Versão Publicada:** `1.2.6` (`webport-v1.2.6` / `v1.2.6`)
- **Destino Standalone:** `Compilação Final/`
- **Pacote de Distribuição:** `Documentos-Ferramentas-Utilidades/pacotes/AION-WEB-ENGINE-v1.2.6-windows-x64.zip`

## Artefatos Publicados e Hashes SHA-256

| Artefato | Tamanho (bytes) | SHA-256 |
| :--- | ---: | :--- |
| `Compilação Final/Aion Web Engine.exe` | 11888640 | `8d0d95241bbbea97f534bac5c45d31c64fc33d156404ddd9d163dfe536d2ed3d` |
| `Compilação Final/frontend/wasm/aion_cryengine.wasm` | 2363530 | `e086289ed84ee47114bd5e0a259c376f3950b42e75e303c89ac11c1923bf58e6` |
| `Compilação Final/frontend/wasm/aion_cryengine.js` | 91402 | `2fcf4bb2d69e4882d024a06f773ab623c92db30734c0208e469f05c346fa4f7b` |
| `AION-WEB-ENGINE-v1.2.6-windows-x64.zip` | 20738995 | `f0c9266342bc20d6504c4c52234d36004d437f8b7933581158ed570d02bf0ba9` |

## Validações Executadas Antes da Promoção
- Sintaxe JavaScript validada via `node --check` em todo o `backend/` e `frontend/`.
- Compilação Emscripten C++20 (`-O3 -flto -msimd128`) para `frontend/wasm/aion_cryengine.wasm`.
- Compilação Release Rust (`launcher/Cargo.toml` v1.2.6) com metadados `Lost Academy Group` e ícone original.
- Suíte Rust (`cargo test`), suíte Node.js + CryEngine WASM (`npm test`) e auditoria `ConfigManager.runAutomatedAudit()` executadas sem falhas.
- Geração determinística de `release_manifest.json` e `SHA256SUMS` em `Compilação Final/` e `Documentos-Ferramentas-Utilidades/pacotes/`.
