# Automated E2E Test Suite & Integrity Validation — AION WEB ENGINE

<p align="center">
  <a href="../../development/TESTING.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Default" /></a>
  <a href="./TESTING.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Automated_Suites-6%2F6_PASSED_(100%25)-10b981?style=flat-square&logo=python&logoColor=white" alt="6/6 PASSED" />
  <img src="https://img.shields.io/badge/Multi--Version_Requirements-15%2F15_Verified-0ea5e9?style=flat-square" alt="15/15 Requirements" />
  <img src="https://img.shields.io/badge/Client_Integrity-10,042_SHA--256_Hashes-a855f7?style=flat-square" alt="10,042 Hashes" />
</p>

<p align="center">
  <img src="../../../assets/svg/telemetry-gauges.svg" alt="Validation Indicators" width="100%" />
</p>

> [!CAUTION]
> **MANDATORY EXECUTION BEFORE ANY COMMIT OR PULL REQUEST:**  
> Under **Rule 1** of the [Contribution Guide](../CONTRIBUTING.md), no Pull Request is reviewed without pasting the complete execution output of `python tests/run_all_tests.py` proving `6/6 PASSED`.

<p align="center">
  <img src="../../../assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. Execution Pipeline of the 6 Automated Suites (`tests/run_all_tests.py`)

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc', 'primaryBorderColor': '#10b981', 'lineColor': '#38bdf8'}}}%%
flowchart LR
    Start["python tests/run_all_tests.py"] --> T1["Suite 1: run_all_tests.py<br/>Verifies Virtual .pak Streaming & Hashes"]
    T1 --> T2["Suite 2: run_all_tests.py<br/>Verifies 12 Subsystems in aion_engine.wasm"]
    T2 --> T3["Suite 3: run_all_tests.py<br/>Verifies HTTP 206 Range + WS/TCP Bridge"]
    T3 --> T4["Suite 4: browser_e2e_test.js<br/>Headless WebGL2 + Online/Offline Login"]
    T4 --> T5["Suite 5: multi_version_manager_test.js<br/>Verifies 15 Multi-Version Requirements"]
    T5 --> T6["Suite 6: verify_integrity.py<br/>Audits 10,042 Client SHA-256 Hashes"]
    T6 --> Pass["FINAL RESULT: 6/6 PASSED (100%)"]
```

---

## 2. Breakdown of the 6 Test Suites

| # | Test Script | Verified Scope | Acceptance Criterion | Status |
| :---: | :--- | :--- | :--- | :---: |
| **01** | [`tests/run_all_tests.py`](../../../tests/run_all_tests.py) | In-memory `.pak` archive streaming, decompression, and `SHA-256` hashing. | Exact extraction without writing temporary files into original client. | ![PASS](https://img.shields.io/badge/PASSED-10b981?style=flat-square) |
| **02** | [`tests/run_all_tests.py`](../../../tests/run_all_tests.py) | Loading `web/wasm/aion_engine.wasm` and invoking `_aion_wasm_init` and `_aion_wasm_frame`. | All 12 subsystems report initialized state (`12/12`). | ![PASS](https://img.shields.io/badge/PASSED-10b981?style=flat-square) |
| **03** | [`tests/run_all_tests.py`](../../../tests/run_all_tests.py) | `COOP`/`COEP` headers, `HTTP 206 Partial Content` slices, and binary WebSocket bridge. | 100% of slices delivered with intact hashes and per-session isolation. | ![PASS](https://img.shields.io/badge/PASSED-10b981?style=flat-square) |
| **04** | [`tests/browser_e2e_test.js`](../../../tests/browser_e2e_test.js) | Real headless browser execution: pure viewport, 7 `.dds` textures, 6 `.cgf` meshes, login typing, and offline modal. | Zero prohibited HTML overlays, steady `60 FPS`, and working auth flow. | ![PASS](https://img.shields.io/badge/PASSED-10b981?style=flat-square) |
| **05** | [`tests/multi_version_manager_test.js`](../../../tests/multi_version_manager_test.js) | Verification of all 15 multi-version requirements, PE64 inspection, and honest `NOT_BROWSER_READY` blocking. | `15/15` multi-instance assertions pass with zero 5.0 regressions. | ![PASS](https://img.shields.io/badge/PASSED-10b981?style=flat-square) |
| **06** | [`tests/verify_integrity.py`](../../../tests/verify_integrity.py) | Cryptographic comparison against the baseline of `10,042` local client and emulator files. | `0` modified, added, or deleted files. | ![PASS](https://img.shields.io/badge/PASSED-10b981?style=flat-square) |

---

## 3. How to Run Locally

```powershell
# Run all 6 automated suites sequentially with a consolidated summary:
python tests/run_all_tests.py

# Run only the 15 multi-version architecture checks:
node tests/multi_version_manager_test.js

# Run only the SHA-256 integrity audit of the local client:
python tests/verify_integrity.py
```
