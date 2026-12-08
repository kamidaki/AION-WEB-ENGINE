# Relatório Técnico de Build e Publicação — AION WEB ENGINE v1.2.9

- **Data UTC:** 2026-12-08T02:49:36.905Z
- **Versão Publicada:** `1.2.9` (`webport-v1.2.9` / `v1.2.9`)
- **Destino Standalone:** `Compilação Final/`
- **Pacote de Distribuição:** `Documentos-Ferramentas-Utilidades/pacotes/AION-WEB-ENGINE-v1.2.9-windows-x64.zip`

## Artefatos Publicados e Hashes SHA-256

| Artefato | Tamanho (bytes) | SHA-256 |
| :--- | ---: | :--- |
| `Compilação Final/Aion Web Engine.exe` | 11894784 | `6c252fc5482c4838db8e432187f4ab685ae13f04795cb552b903506657482efb` |
| `Compilação Final/frontend/wasm/aion_cryengine.wasm` | 2440065 | `9f12fbf8300780aea0cac25f70fa1df1ade8b0a714dcd58026e4c156e1928484` |
| `Compilação Final/frontend/wasm/aion_cryengine.js` | 91581 | `ef207856c28a37a262685281ca341f4b80a5823c3f33262c17d6d699cce3d412` |
| `AION-WEB-ENGINE-v1.2.9-windows-x64.zip` | 21102067 | `5f1303bc666aba919080e979b35f56747dea088a45cf03f171273debe3db9b4f` |

## Validações Executadas Antes da Promoção
- Sintaxe JavaScript validada via `node --check` em todo o `backend/` e `frontend/`.
- Compilação Emscripten C++20 (`-O3 -flto -msimd128`) para `frontend/wasm/aion_cryengine.wasm`.
- Compilação Release Rust (`launcher/Cargo.toml` v1.2.9) com metadados `Lost Academy Group` e ícone original.
- Suíte Rust (`cargo test`), suíte Node.js + CryEngine WASM (`npm test`) e auditoria `ConfigManager.runAutomatedAudit()` executadas sem falhas.
- Geração determinística de `release_manifest.json` e `SHA256SUMS` em `Compilação Final/` e `Documentos-Ferramentas-Utilidades/pacotes/`.
