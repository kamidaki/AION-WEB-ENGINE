# Local Deployment & Reverse Proxy Guide — AION WEB ENGINE

<p align="center">
  <a href="../../installation/INSTALLATION.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Default" /></a>
  <a href="./INSTALLATION.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Windows_10%2F11-x86__64-0078D6?style=flat-square&logo=windows11&logoColor=white" alt="Windows" />
  <img src="https://img.shields.io/badge/Node.js-v20%2B_LTS-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js" />
  <img src="https://img.shields.io/badge/Apache_HTTPD-2.4_(Reverse_Proxy)-D22128?style=flat-square&logo=apache&logoColor=white" alt="Apache" />
  <img src="https://img.shields.io/badge/Cloudflare-Edge_TLS_1.3-F38020?style=flat-square&logo=cloudflare&logoColor=white" alt="Cloudflare" />
</p>

> [!CAUTION]
> **LOCAL RESEARCH EXECUTION & ZERO SUPPORT NOTICE:**  
> This guide documents the deployment architecture for research and study purposes. As stated in the [Terms of Use](../legal/TERMS.md), **no technical support for network, Apache, Cloudflare, or emulator configuration will be provided**.

<p align="center">
  <img src="../../../assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. Deployment Flow & Network Topology

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc', 'primaryBorderColor': '#10b981', 'lineColor': '#38bdf8'}}}%%
flowchart LR
    subgraph PublicEdge["OPTIONAL EDGE LAYER (HTTPS / WSS)"]
        CF["Cloudflare Edge<br/>TLS 1.3 + HTTP/3 + .wasm/.pak Cache"]
        Apache["Apache 2.4 Reverse Proxy<br/>(deploy/apache-aion-cloud.conf)"]
    end

    subgraph LocalHost["LOCAL HOST SERVER (127.0.0.1)"]
        GUI["Aion Game Cloud.exe<br/>(Desktop Manager)"]
        GW["Node.js Gateway (:8080)<br/>Multi-Instance Router"]
        W1["Worker classic-5.0-eu (:18081)"]
        W2["Worker classic-5.0-eu-pts (:18084)"]
    end

    CF ==>|"HTTPS / WSS :443"| Apache
    Apache ==>|"ProxyPass 127.0.0.1:8080"| GW
    GUI <-->|"Loopback API"| GW
    GW ==> W1
    GW ==> W2
```

---

## 2. Research Environment Prerequisites

| Component | Recommended Minimum Version | Purpose |
| :--- | :---: | :--- |
| **Operating System** | Windows 10 / 11 (64-bit) | Executes the native `Aion Game Cloud.exe` dashboard and local workers. |
| **Node.js** | `v20.x LTS` or `v22.x` | Runs `server/cloud_server.js` and `server/instance_manager.js`. |
| **Python** | `3.10+` | Runs the automated validation suite `tests/run_all_tests.py`. |
| **Local Client (BYOC)** | `Aion Classic 5.0 EU (bin64)` | Supplies read-only local `.pak` archives. |

---

## 3. Centralized Configuration in `aioncloud.properties`

Before launching the gateway or desktop GUI, review [`aioncloud.properties`](../../../aioncloud.properties) (or create a local override `aioncloud.local.properties`, which is ignored by Git):

```ini
# [01] Central Gateway Server
server.host=127.0.0.1
server.port=8080
server.public_base_url=http://127.0.0.1:8080

# [02] TCP Bridge to Local Emulator (LoginServer & GameServer)
emulator.login.host=127.0.0.1
emulator.login.port=2106
emulator.game.host=127.0.0.1
emulator.game.port=7777
```

---

## 4. Operational Startup & Verification Commands

```powershell
# Option A: Launch the native Aion Cloud Manager desktop GUI
.\Aion Game Cloud.exe

# Option B: Launch the Multi-Instance Gateway via command line
node server/cloud_server.js --mode gateway

# Option C: Validate the entire setup with the 6 automated E2E suites
python tests/run_all_tests.py
```

---

## 5. Required WebAssembly Isolation Headers (`COOP` / `COEP`)

> [!IMPORTANT]
> To enable high-performance shared memory (`SharedArrayBuffer`) and high-resolution timers in the browser, the gateway and any reverse proxy must preserve the following HTTP response headers:

| HTTP Header | Required Value | Browser Purpose |
| :--- | :--- | :--- |
| `Cross-Origin-Opener-Policy` | `same-origin` | Isolates top-level browsing context (`crossOriginIsolated = true`). |
| `Cross-Origin-Embedder-Policy` | `require-corp` | Enables shared WebAssembly memory allocation and Wasm threads. |
| `Accept-Ranges` | `bytes` | Enables HTTP 206 partial byte-range streaming for `.pak` slices. |
