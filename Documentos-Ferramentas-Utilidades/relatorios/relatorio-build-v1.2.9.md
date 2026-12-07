# Relatório Técnico de Build e Publicação — AION WEB ENGINE v1.2.9

- **Data UTC:** 2026-12-07T22:49:32.182Z
- **Versão Publicada:** `1.2.9` (`webport-v1.2.9` / `v1.2.9`)
- **Destino Standalone:** `Compilação Final/`
- **Pacote de Distribuição:** `Documentos-Ferramentas-Utilidades/pacotes/AION-WEB-ENGINE-v1.2.9-windows-x64.zip`

## Artefatos Publicados e Hashes SHA-256

| Artefato | Tamanho (bytes) | SHA-256 |
| :--- | ---: | :--- |
| `Compilação Final/Aion Web Engine.exe` | 11894784 | `e80f412883ee919795944a63ffeb3462e47645b547f572d3076d2116efcb26f7` |
| `Compilação Final/frontend/wasm/aion_cryengine.wasm` | 2440065 | `4461d06a0b6d13e7b67b6eb75479c11aa39ff6f17e1f1cd92f400b6563b77d28` |
| `Compilação Final/frontend/wasm/aion_cryengine.js` | 91581 | `ef207856c28a37a262685281ca341f4b80a5823c3f33262c17d6d699cce3d412` |
| `AION-WEB-ENGINE-v1.2.9-windows-x64.zip` | 21050762 | `eb1b52281662d590163888dd33b62e6dcff5ccedadbfbc80b139f16ddbe2bbe1` |

## Validações Executadas Antes da Promoção
- Sintaxe JavaScript validada via `node --check` em todo o `backend/` e `frontend/`.
- Compilação Emscripten C++20 (`-O3 -flto -msimd128`) para `frontend/wasm/aion_cryengine.wasm`.
- Compilação Release Rust (`launcher/Cargo.toml` v1.2.9) com metadados `Lost Academy Group` e ícone original.
- Suíte Rust (`cargo test`), suíte Node.js + CryEngine WASM (`npm test`) e auditoria `ConfigManager.runAutomatedAudit()` executadas sem falhas.
- Geração determinística de `release_manifest.json` e `SHA256SUMS` em `Compilação Final/` e `Documentos-Ferramentas-Utilidades/pacotes/`.
