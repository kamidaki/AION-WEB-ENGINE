# Discord Webhooks, Telemetry & Graceful Shutdown — AION WEB ENGINE

English version: [Portuguese version](./webhooks-discord.md)

---

## 1. Asynchronous Webhook Pipeline

The Rust desktop launcher emits structured telemetry notifications when `DISCORD_WEBHOOK_URL` is configured in `.env`, featuring deduplication for sustained conditions and automatic HTTP `429 Retry-After` backoff:
- `ENGINE_STARTED`, `ENGINE_RESTARTED`, `SERVER_FULL`, `RESOURCE_ALERT`, `RESOURCE_RECOVERED`, `SECURITY_VIOLATION`, `ENGINE_STOPPED`.

## 2. 5-Step Graceful Shutdown Sequence

1. Lock admissions and block new queue/WebSocket entries.
2. Trigger clean session disconnect handshakes.
3. Drain `/ws/aion` TCP relays and release session leases.
4. Dispatch synchronous final summary webhook (`dispatch_sync` with safety timeout).
5. Terminate child `node.exe` cleanly and exit the launcher.
