# Official Release & Artifact Verification Process — AION WEB ENGINE

English version: [Portuguese version](./processo-release.md)

---

## 1. Tagging & Version Scheme

- **Canonical Release Tag:** `webport-vX.Y.Z` (e.g., `webport-v1.2.5`, GitHub Release title `AION WEB ENGINE webport-v1.2.5`), matching the regex required by [`GitHubUpdater.js`](../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/GitHubUpdater.js) and the Rust launcher updater.
- **Alias Git Tag:** `vX.Y.Z` (`v1.2.5`) pushed to the identical release commit for standard semver reference.

## 2. Packaging & Verification Flow

1. Run `cmd /c "Código Fonte - Aion Web Port\build and publish.bat"` to validate suites (`npm test` & `cargo test`), verify the standalone frontend ESM import graph (`js/wasm/` preserved), rebuild `aion_cryengine.wasm` and `Aion Web Engine.exe`, populate standalone `Compilação Final/`, compute cryptographic SHA-256 digests (`release_manifest.json` & `SHA256SUMS`), and archive `AION-WEB-ENGINE-v1.2.9-windows-x64.zip`.
2. Push commits and tags to `main`, then publish release assets cleanly via [`Documentos-Ferramentas-Utilidades/scripts/publish_release.js`](../scripts/publish_release.js) without attaching `.env` or deprecated binaries.
