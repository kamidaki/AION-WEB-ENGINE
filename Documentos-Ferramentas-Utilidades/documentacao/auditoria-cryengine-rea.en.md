# CryEngine, REA Forensics & Classic 5.0 Protocol Audit — AION WEB ENGINE

English version: [Portuguese version](./auditoria-cryengine-rea.md)

---

## 1. CryEngine Source Coverage (`Códigos bin64` -> `aion_cryengine.wasm`)

- **Consolidated Compilation Scope:** `107` of `744` native CryEngine files (`46,655` of `488,945` LOC excluding `CryCommon`, `9.54%`) compiled into WASM alongside clean-room Web C++ implementations (`WebSystemPal`, `CryStaticModelAion`, `TerrainH32`, `CryAnimationAion`, `CryPhysicsSceneAion`, `CrySoundAion`, `CryFontAion`, `CryMovieAion`, `ClientCatalogsAion`, `PathAndSkillAion`, `AionNetAion`).
- **`CryPhysics` (`33/34` = `99.97%` LOC):** Fully wired to `PE_LIVING` (`60Hz` `TimeStep`), `GEOM_TRIMESH`, oriented boxes (`bOriented=1`), spring-arm camera raycast, and terrain hole collision.
- **Legacy Desktop Drivers Excluded:** `111` files from `RenderDll/` (D3D8/D3D9/OGL/PS2) are deliberately omitted and superseded by `WebGPUBackend.js` and `WebGL2Backend.js`.

---

## 2. Key Forensic Findings via REA + Ghidra 12.1.4

- **`Cry3DEngine.dll`:** Confirmed exact hole surface constant **`STYPE_HOLE = 0x3Fu`** and `CVisAreaManager` indoor enclosure model.
- **`CrySystem.dll` (`0xed3d8`):** Recovered bit-exact stream cipher `0x81` used for NPC/quest `.xhtml` dialogs, implemented cleanly in `XmlDecodeDialogHtmlBytes` + XSS-safe `DialogHtmlEngine.js`.
- **`Version.dll` (`1325a5fafcccd1e470b6b18c0cf18dfd70b310464b121ea403192ce757834da2`):** Audited and encapsulated in [`WebCompatibilityAdapter.js`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/js/net/WebCompatibilityAdapter.js) (see [`engenharia-reversa/VERSION_DLL.en.md`](./engenharia-reversa/VERSION_DLL.en.md)).

---

## 3. Classic 5.0 Network Protocol Coverage

- **LoginServer (`:2106`):** `8/11` `SM_*` (`72.7%`), `5/6` `CM_*` (`83.3%`), Blowfish ECB + RSA-1024 (`ncotp = 'WEBP'`), scrambled Passkey, Nickname validation.
- **GameServer (`:7777` / `:7778`):** `85` `SM_*` + `53` `CM_*` implemented across Zero-Copy world sync (`WasmEntitySnapshot[]`) and Domains A–H (`TimeCheck`, Combat/Chains/Flight/Windstreams, Inventory `ItemInfoBlob`/Quests/Loot/Shops/Map, Cutscenes/Group/Alliance/Legion/Friends/Mail/Broker `138B`/Siege).
- **ChatServer (`:10241`):** `100%` (`4` `SM` + `6` `CM`) over `/ws/aion?target=chat`.
