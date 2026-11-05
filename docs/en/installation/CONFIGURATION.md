# Cloudflare Edge Infrastructure, TLS 1.3 & HTTP 206 Caching

<p align="center">
  <a href="../../installation/CONFIGURATION.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Default" /></a>
  <a href="./CONFIGURATION.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Cloudflare-Edge_Network-F38020?style=flat-square&logo=cloudflare&logoColor=white" alt="Cloudflare" />
  <img src="https://img.shields.io/badge/Protocol-TLS_1.3_%2B_HTTP%2F3_(QUIC)-10b981?style=flat-square" alt="TLS 1.3 + HTTP/3" />
  <img src="https://img.shields.io/badge/Streaming-HTTP_206_Range_Requests-0ea5e9?style=flat-square" alt="HTTP 206" />
  <img src="https://img.shields.io/badge/WebSockets-Low_Latency_WSS-6366f1?style=flat-square" alt="WebSockets" />
</p>

> [!NOTE]
> This document specifies the recommended edge architecture (**Cloudflare CDN + Reverse Proxy**) when an operator exposes a `BROWSER_READY` instance for multi-user concurrent testing over HTTPS/WSS.

<p align="center">
  <img src="../../../assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. Intelligent Edge Routing Flow (Static Cache vs. Dynamic WebSocket)

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc', 'primaryBorderColor': '#F38020', 'lineColor': '#38bdf8'}}}%%
flowchart TD
    User["Player Browser<br/>(HTTPS / HTTP/3 / WSS)"] --> CF["Cloudflare Edge<br/>(TLS 1.3 + Brotli + WAF Firewall)"]
    CF --> Type{"Route Classification"}

    Type -->|"GET *.wasm / *.js / /api/pak-entry"| EdgeCache["Cloudflare Edge Cache<br/>(Cache Everything + HTTP 206 Range Support)"]
    EdgeCache -->|"Cache Hit (Instant Delivery)"| User
    EdgeCache -->|"Cache Miss (SHA-256 Revalidation)"| Origin["Local Gateway (:8080)<br/>server/cloud_server.js"]

    Type -->|"Upgrade: websocket (/ws/network)"| WSS["Direct WebSocket Tunnel (Bypass Cache)<br/>Low Latency to LoginServer 2106 / GameServer 7777"]
    WSS <==>|"Binary Aion Frames"| Origin
```

---

## 2. Edge Cache Rules & Header Policy

| Route / URL Pattern | Edge Cache Policy | Recommended TTL | Technical Rationale |
| :--- | :---: | :---: | :--- |
| `/aion/*/wasm/*.wasm` | `Cache Everything` | `30 days` (`immutable`) | `aion_engine.wasm` is hash-verified and benefits from edge Brotli compression. |
| `/aion/*/api/pak-entry*` | `Cache Everything` + `Range` | `7 days` | Allows `.pak` byte-range slices (`HTTP 206`) to be served directly from Cloudflare POPs. |
| `/aion/*/ws/network` | `Bypass Cache` | `N/A (Real-Time)` | Interactive binary authentication and world packets over WebSocket (`WSS`). |
| `/api/instances*` | `Block at Edge WAF` | `Blocked at Edge` | The administrative API must remain strictly accessible only via local loopback (`127.0.0.1`). |

---

## 3. Recommended Cloudflare Dashboard Settings

1. **SSL/TLS:** Set mode to **Full (Strict)** with **TLS 1.3**, **Always Use HTTPS**, and **HTTP/3 (with QUIC)** enabled.
2. **Network:** Enable **WebSockets** and **0-RTT Connection Resumption**.
3. **Speed / Optimization:** Enable **Brotli** compression, but keep **Rocket Loader DISABLED** (`Off`) so it never interferes with synchronous initialization of `runtime.js` and `aion_engine.wasm`.
4. **Transform Rules (Response Headers):** Ensure `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` are preserved on all responses.
