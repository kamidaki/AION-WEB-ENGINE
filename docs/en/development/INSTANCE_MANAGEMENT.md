# Instance Management & Process Isolation — AION WEB ENGINE

<p align="center">
  <a href="../../development/INSTANCE_MANAGEMENT.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Default" /></a>
  <a href="./INSTANCE_MANAGEMENT.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Orchestrator-server%2Finstance__manager.js-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Instance Manager" />
  <img src="https://img.shields.io/badge/Isolation-Independent_OS_Processes-0ea5e9?style=flat-square" alt="OS Process Isolation" />
  <img src="https://img.shields.io/badge/System_Tray-Background_Execution-6366f1?style=flat-square" alt="System Tray" />
</p>

> [!IMPORTANT]
> **PROCESS-LEVEL FAULT ISOLATION:**  
> Every registered client version runs inside its own dedicated child OS process (`node server/cloud_server.js --mode worker`) orchestrated by [`server/instance_manager.js`](../../../server/instance_manager.js). If one instance crashes or is restarted by the operator, all other active instances continue serving connected players without interruption.

<p align="center">
  <img src="../../../assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. Instance Lifecycle State Machine

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc', 'primaryBorderColor': '#38bdf8', 'lineColor': '#38bdf8'}}}%%
stateDiagram-v2
    [*] --> REGISTERED : Registration & PE32+/SHA-256 Inspection
    REGISTERED --> NOT_BROWSER_READY : Missing or Incompatible .wasm Binary
    REGISTERED --> STOPPED : BROWSER_READY Verification Passed
    STOPPED --> STARTING : Start Action (Port Allocation + Worker Spawn)
    STARTING --> ONLINE : Healthcheck /api/status Returns 200 OK
    ONLINE --> STOPPING : Stop Action Requested by Operator
    STOPPING --> STOPPED : Clean Socket & Process Shutdown
    ONLINE --> DEGRADED : Healthcheck Failure or Timeout
    DEGRADED --> RECOVERING : Auto-Recovery Triggered
    RECOVERING --> ONLINE : Worker Successfully Restarted
    RECOVERING --> ERROR : Max Recovery Attempts Exceeded
    ERROR --> STOPPED : Manual Operator Reset
```

---

## 2. Per-Instance Resource Isolation

| Isolated Resource | Allocation Pattern | Example (`classic-5.0-eu`) |
| :--- | :--- | :--- |
| **Worker HTTP/WS Port** | Dedicated port in range `18081–18099` | `127.0.0.1:18081` |
| **Gateway Public Route** | `/aion/<instanceId>/*` | `http://127.0.0.1:8080/aion/classic-5.0-eu/` |
| **Browser Cache Namespace** | `AionCloudCache_<instanceId>` | `AionCloudCache_classic-5.0-eu` |
| **Disk Asset Manifest** | `cache_manifests/<instanceId>.manifest.json` | `cache_manifests/classic-5.0-eu.manifest.json` |
| **State & Log Files** | `instances/<instanceId>/` & `logs/<instanceId>.log` | `instances/classic-5.0-eu/state.json` |

---

## 3. Administrative Control Endpoints (`Loopback 127.0.0.1`)

| Method | Endpoint | Action Performed |
| :---: | :--- | :--- |
| `GET` | `/api/instances` | Lists all registered instances, live states, telemetry, and Wasm readiness. |
| `POST` | `/api/instances/register` | Inspects a local directory in read-only mode and registers a new profile. |
| `POST` | `/api/instances/:id/start` | Starts the isolated worker process if the instance is `BROWSER_READY`. |
| `POST` | `/api/instances/:id/stop` | Stops the instance worker process without affecting other instances. |
| `POST` | `/api/instances/:id/restart` | Cleanly restarts the worker and revalidates its cache manifest. |

---

## 4. Windows System Tray Integration

> [!NOTE]
> Clicking the close button (`X`) on the `Aion Cloud Manager` window (`Aion Game Cloud.exe`) **does not terminate running servers**: it hides the dashboard window to the Windows System Tray while keeping all connected player sessions alive. To completely shut down all workers, select **Exit** from the System Tray context menu.
