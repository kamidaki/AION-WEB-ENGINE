# REA Forensic Audit & Clean-Room Web Adapter for `Version.dll`

English version: [Portuguese version](./VERSION_DLL.md)

---

## 1. Binary Classification & Web Adaptation Status

- **Audited Reference Binary (External Client, Never Tracked):** `Version.dll` (Win64 x86_64 proxy DLL)
- **SHA-256 Digest:** `1325a5fafcccd1e470b6b18c0cf18dfd70b310464b121ea403192ce757834da2`
- **Browser Engine Verdict:** **PARTIALLY ADAPTED FOR WEB** — currently superseded in pure ES6 inside [`WebCompatibilityAdapter.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/js/net/WebCompatibilityAdapter.js) covering 6 high-level areas (legacy endpoint rewriting, Quna `0x11B`/`0x10B`, split Global Trade `0x116`/`0x1EC`, 4-stage charge skills, inventory single-list sizing, special hair IDs, Bard harp attachment bones, and multi-server routing). **Open gap:** full function-by-function C++ source audit and complete equivalence matrix against the emulator's `Version.dll` source tree (scheduled in RoadMap Phase 4).
