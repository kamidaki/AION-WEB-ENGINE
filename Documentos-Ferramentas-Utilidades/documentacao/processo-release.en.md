# Official Release & Artifact Verification Process — AION WEB ENGINE

Portuguese version (canonical): [Versão em Português (PT-BR)](./processo-release.md)

---

## 1. Tagging & Version Scheme

- **Canonical Release Tag:** `webport-vX.Y.Z` (e.g., `webport-v1.2.9`, GitHub Release title `AION WEB ENGINE webport-v1.2.9`), matching the format expected by [`GitHubUpdater.js`](../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/GitHubUpdater.js), `.github/workflows/release.yml`, and the Rust launcher updater.
- **Mirror Semver Tag:** `vX.Y.Z` (`v1.2.9`) pushed to the identical release commit.

## 2. Packaging & Verification Flow

1. Run `cmd /c "Código Fonte - Aion Web Port\build and publish.bat"` to validate all suites (`npm test` & `cargo test`), verify the standalone frontend ESM import graph (`js/wasm/` preserved), rebuild `aion_cryengine.wasm` and `Aion Web Engine.exe`, populate standalone `Compilação Final/`, compute cryptographic SHA-256 digests (`release_manifest.json` & `SHA256SUMS`), and archive `AION-WEB-ENGINE-v1.2.9-windows-x64.zip`.
2. Push commits and tags to `main`, then publish release assets via `.github/workflows/release.yml` or [`Documentos-Ferramentas-Utilidades/scripts/publish_release.js`](../scripts/publish_release.js) without attaching `.env`, credentials, or proprietary client files.
