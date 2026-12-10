# Relatório Técnico de Build e Publicação — AION WEB ENGINE v1.2.9

- **Data UTC:** 2026-12-10T16:24:47.328Z
- **Versão Publicada:** `1.2.9` (`webport-v1.2.9` / `v1.2.9`)
- **Destino Standalone:** `Compilação Final/`
- **Pacote de Distribuição:** `Documentos-Ferramentas-Utilidades/pacotes/AION-WEB-ENGINE-v1.2.9-windows-x64.zip`

## Artefatos Publicados e Hashes SHA-256

| Artefato | Tamanho (bytes) | SHA-256 |
| :--- | ---: | :--- |
| `Compilação Final/Aion Web Engine.exe` | 12146176 | `d3202175e84f37939ed0d35eced14e24ed030193cd47329db502a84d6f5f1499` |
| `Compilação Final/frontend/wasm/aion_cryengine.wasm` | 2471289 | `363e7bb830229e47c3e5587b51f7b2fe26305aa31e661b18d36014e78f3c8d3a` |
| `Compilação Final/frontend/wasm/aion_cryengine.js` | 91755 | `92e6a29806e58a75521b5fbbd9da0be67fb7c72883957b3a6b389750e86aeb47` |
| `AION-WEB-ENGINE-v1.2.9-windows-x64.zip` | 21524440 | `cb6b752b02f007e9f1301d9c873a5987700cec0b79cfe9bec5f66a415b1b2b91` |

## Validações Executadas Antes da Promoção
- Sintaxe JavaScript validada via `node --check` em todo o `backend/` e `frontend/`.
- Compilação Emscripten C++20 (`-O3 -flto -msimd128`) para `frontend/wasm/aion_cryengine.wasm`.
- Compilação Release Rust (`launcher/Cargo.toml` v1.2.9) com metadados `Lost Academy Group` e ícone original.
- Suíte Rust (`cargo test`), suíte Node.js + CryEngine WASM (`npm test`) e auditoria `ConfigManager.runAutomatedAudit()` executadas sem falhas.
- Geração determinística de `release_manifest.json` e `SHA256SUMS` em `Compilação Final/` e `Documentos-Ferramentas-Utilidades/pacotes/`.
