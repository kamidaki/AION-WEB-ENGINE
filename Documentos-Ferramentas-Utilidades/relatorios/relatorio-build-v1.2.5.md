# Relatório Técnico de Build e Publicação — AION WEB PORT v1.2.5

- **Data UTC:** 2026-11-28T10:54:57.528Z
- **Versão Publicada:** `1.2.5` (`webport-v1.2.5` / `v1.2.5`)
- **Destino Standalone:** `Compilação Final/`
- **Pacote de Distribuição:** `Documentos-Ferramentas-Utilidades/pacotes/AION-WEB-ENGINE-v1.2.5-windows-x64.zip`

## Artefatos Publicados e Hashes SHA-256

| Artefato | Tamanho (bytes) | SHA-256 |
| :--- | ---: | :--- |
| `Compilação Final/Aion Web Port.exe` | 9661952 | `27869bcc576827b0b4fb8a5404b2de72a0965482a9149e71dd3d7ee093d078c8` |
| `Compilação Final/frontend/wasm/aion_cryengine.wasm` | 2363530 | `e086289ed84ee47114bd5e0a259c376f3950b42e75e303c89ac11c1923bf58e6` |
| `Compilação Final/frontend/wasm/aion_cryengine.js` | 91402 | `2fcf4bb2d69e4882d024a06f773ab623c92db30734c0208e469f05c346fa4f7b` |
| `AION-WEB-ENGINE-v1.2.5-windows-x64.zip` | 19581217 | `7f3a04969ac794ce87a0938ea4943b0f2bb227c309125368d61d22415220c4c1` |

## Validações Executadas Antes da Promoção
- Sintaxe JavaScript validada via `node --check` em todo o `backend/` e `frontend/`.
- Compilação Emscripten C++20 (`-O3 -flto -msimd128`) para `frontend/wasm/aion_cryengine.wasm`.
- Compilação Release Rust (`launcher/Cargo.toml` v1.2.5) com metadados `Lost Academy Group` e ícone unificado.
- Suíte Rust (`cargo test`), suíte Node.js + CryEngine WASM (`npm test`) e auditoria `ConfigManager.runAutomatedAudit()` executadas sem falhas.
- Geração determinística de `release_manifest.json` e `SHA256SUMS` em `Compilação Final/` e `Documentos-Ferramentas-Utilidades/pacotes/`.
