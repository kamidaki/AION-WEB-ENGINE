# Installation & Standalone Execution — AION WEB PORT

English version: [Portuguese version](./instalacao.md)

---

## 1. Host Prerequisites

- **OS & Runtime:** Windows x64 for [`Compilação Final/Aion Web Engine.exe`](../../Compilação%20Final/), or Node.js v20+ for headless server hosting.
- **Game Servers & Host Client:** Reachable Aion Classic 5.0 Login/Game/Chat ports and a local host client directory pointed to via `.env` (`AION_CLIENT_PATH`).

## 2. Running Standalone from `Compilação Final/`

1. Copy `.env.example` to `.env`, set `AION_CLIENT_PATH`, `AION_SERVER_IP`, and strong random secrets (`AION_ADMIN_SECRET`, `AION_SESSION_SECRET`).
2. Launch `Compilação Final\Aion Web Engine.exe`, or run `node backend/server.js` directly inside `Compilação Final/`.
3. Open `http://127.0.0.1:3000/` in a WebGPU/WebGL2 browser.

## 3. Rebuilding from Source

```powershell
cmd /c "Código Fonte - Aion Web Port\build and publish.bat"
```
