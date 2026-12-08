# Processo Oficial de Release e Assinatura de Artefatos — AION WEB ENGINE

Versão em inglês: [English version](./processo-release.en.md)

---

## 1. Política de Versionamento e Tags

- **Padrão Canônico de Tag e Auto-Update:** `webport-vX.Y.Z` (ex.: `webport-v1.2.9` -> Título `AION WEB ENGINE webport-v1.2.9`). Esse formato é exigido por [`GitHubUpdater.js`](../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/GitHubUpdater.js), `.github/workflows/release.yml` e pelo atualizador integrado no Launcher Rust.
- **Tag Semântica Espelhada:** Cria-se também a tag Git espelho `vX.Y.Z` (`v1.2.9`) apontando para o mesmo commit de release.

---

## 2. Etapas de Empacotamento e Publicação (`1.2.9`)

1. Sincronizar versão (`1.2.9`) em `Código Fonte - Aion Web Port/package.json`, `package-lock.json`, `launcher/Cargo.toml`, `launcher/build.rs` (`1.2.9.0`) e `launcher/resource.rc` (`1,2,9,0`).
2. Executar `cmd /c "Código Fonte - Aion Web Port\build and publish.bat"` para validar testes (`npm test` + `cargo test`), compilar WASM + Rust, validar o grafo ESM de `frontend/`, popular `Compilação Final/` de forma independente e gerar `Documentos-Ferramentas-Utilidades/pacotes/AION-WEB-ENGINE-v1.2.9-windows-x64.zip`, `Aion.Web.Engine.exe`, `release_manifest.json` e `SHA256SUMS`.
3. Publicar commit em `main`, criar/enviar tags (`webport-vX.Y.Z` e `vX.Y.Z`) e utilizar o workflow `.github/workflows/release.yml` ou [`Documentos-Ferramentas-Utilidades/scripts/publish_release.js`](../scripts/publish_release.js).
4. Jamais incluir `.env`, credenciais, tokens ou arquivos proprietários do cliente (`.pak`, `.dll`, `Aion.bin`) nos assets do release.
