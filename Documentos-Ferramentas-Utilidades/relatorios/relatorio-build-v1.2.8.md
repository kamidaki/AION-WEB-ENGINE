# Relatório Técnico de Build e Publicação — AION WEB ENGINE v1.2.8

- **Data UTC:** 2026-11-28T18:03:02.972Z
- **Versão Publicada:** `1.2.8` (`webport-v1.2.8` / `v1.2.8`)
- **Destino Standalone:** `Compilação Final/`
- **Pacote de Distribuição:** `Documentos-Ferramentas-Utilidades/pacotes/AION-WEB-ENGINE-v1.2.8-windows-x64.zip`

## Artefatos Publicados e Hashes SHA-256

| Artefato | Tamanho (bytes) | SHA-256 |
| :--- | ---: | :--- |
| `Compilação Final/Aion Web Engine.exe` | 11888128 | `bc37970fa553b6650117456a84112b53d87fab20481c721095d66164725c939a` |
| `Compilação Final/frontend/wasm/aion_cryengine.wasm` | 2427913 | `d539996440580428418e8570b5c7edf90c0ffe956bb907b2ca29a4f329a011dc` |
| `Compilação Final/frontend/wasm/aion_cryengine.js` | 91402 | `5108ab172ac65d9e44d9806f584197cef3e2029713193e3fc2ae2e6bf6c69536` |
| `AION-WEB-ENGINE-v1.2.8-windows-x64.zip` | 20900366 | `278c54022fa641ecbe5169c165763ae3ba8a289691e162334330156a68f668b7` |

## Validações Executadas Antes da Promoção
- Sintaxe JavaScript validada via `node --check` em todo o `backend/` e `frontend/`.
- Compilação Emscripten C++20 (`-O3 -flto -msimd128`) para `frontend/wasm/aion_cryengine.wasm`.
- Compilação Release Rust (`launcher/Cargo.toml` v1.2.8) com metadados `Lost Academy Group` e ícone original.
- Suíte Rust (`cargo test`), suíte Node.js + CryEngine WASM (`npm test`) e auditoria `ConfigManager.runAutomatedAudit()` executadas sem falhas.
- Geração determinística de `release_manifest.json` e `SHA256SUMS` em `Compilação Final/` e `Documentos-Ferramentas-Utilidades/pacotes/`.
