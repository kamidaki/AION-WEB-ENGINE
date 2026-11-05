# Telemetry, Resource Monitoring & Cache Health Auditing

<p align="center">
  <a href="../../development/MONITORING.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Default" /></a>
  <a href="./MONITORING.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Telemetry-Real--Time_(1000ms)-10b981?style=flat-square" alt="1000ms Polling" />
  <img src="https://img.shields.io/badge/Visualization-Fibonacci_Radar_%2B_Sparklines-0ea5e9?style=flat-square" alt="Fibonacci Radar" />
  <img src="https://img.shields.io/badge/Cache_Health-SHA--256_Auditing-a855f7?style=flat-square" alt="Cache Audit" />
</p>

<p align="center">
  <img src="../../../assets/svg/telemetry-gauges.svg" alt="Telemetry Indicators" width="100%" />
</p>

> [!IMPORTANT]
> **STRICT SEPARATION OF OPERATOR TELEMETRY FROM PLAYER VIEWPORT:**  
> All CPU, RAM, network I/O, active session counters, and analytical charts are rendered exclusively inside the native desktop **Aion Cloud Manager** (`Aion Game Cloud.exe`) and local administrative API. **Zero telemetry overlays are ever injected into the player's browser viewport.**

<p align="center">
  <img src="../../../assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. Telemetry Collection & Aggregation Pipeline

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc', 'primaryBorderColor': '#10b981', 'lineColor': '#38bdf8'}}}%%
flowchart LR
    subgraph Workers["ISOLATED PER-INSTANCE WORKERS"]
        W1["Worker #1 (:18081)<br/>CPU / RSS RAM / WS Sessions / Bytes I/O"]
        W2["Worker #2 (:18084)<br/>CPU / RSS RAM / WS Sessions / Bytes I/O"]
    end

    subgraph Aggregator["CENTRAL AGGREGATOR (server/instance_manager.js)"]
        Ring["In-Memory Circular Buffer<br/>(Last 60 Samples per Instance)"]
        Host["Host-Wide Metrics<br/>(Total CPU, Free/Used RAM, Uptime)"]
    end

    subgraph Dashboard["NATIVE RUST DASHBOARD (Aion Game Cloud.exe)"]
        Spark["Historical Sparkline Charts<br/>(CPU % & RAM MB)"]
        Radar["6-Axis Fibonacci Radar Chart<br/>Operational Health Balance"]
    end

    W1 -->|"1s Heartbeat"| Ring
    W2 -->|"1s Heartbeat"| Ring
    Ring --> Spark
    Ring --> Radar
    Host --> Spark
    Host --> Radar
```

---

## 2. Concurrent Load Latency Profile (XY Chart)

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc'}}}%%
xychart-beta
    title "Average HTTP 206 Range Response Time (ms) vs. Concurrent Sessions"
    x-axis ["1 Session", "10 Sessions", "50 Sessions", "100 Sessions", "250 Sessions", "500 Sessions"]
    y-axis "Average Latency (ms)" 0 --> 30
    bar [1.8, 2.4, 4.1, 6.8, 11.5, 18.2]
    line [1.8, 2.4, 4.1, 6.8, 11.5, 18.2]
```

---

## 3. The 6 Axes of the Fibonacci Radar Chart in `Aion Cloud Manager`

| Radar Axis | Evaluated Metric | Optimal Range (100% Healthy) |
| :--- | :--- | :--- |
| **1. CPU Efficiency** | Combined CPU utilization of Gateway + Workers | `< 35%` average core utilization |
| **2. Memory Stability** | RSS memory within ceiling configured in `aioncloud.properties` | `< 70%` of `max_memory_mb` limit |
| **3. Cache Integrity** | Ratio of `.pak` and `.wasm` entries with valid `SHA-256` hash | `100%` (`VERIFIED`) |
| **4. Network Throughput (I/O)** | Delivery rate of HTTP 206 slices and WebSocket frames | Zero TCP backpressure queue |
| **5. Session Availability** | WebSocket handshake success and client retention | `100%` `200` / `206` / `101` responses |
| **6. Fingerprint Confidence** | Cryptographic match confidence of `bin64` DLLs | `100%` (`EXACT_HASH_MATCH`) |
