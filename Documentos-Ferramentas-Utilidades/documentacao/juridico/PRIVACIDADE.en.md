# Privacy Policy — AION WEB ENGINE

English version: [Portuguese version](./PRIVACIDADE.md)

> [!IMPORTANT]
> **ZERO EXTERNAL TELEMETRY:**  
> Aligned with **LGPD**, **GDPR**, and **CCPA**, this repository collects zero external analytics or advertising telemetry.

- `.pak` slices and `ACLG` binary catalogs reside purely inside the user's local `OPFS` / `IndexedDB` browser storage and can be wiped at any time via site storage settings or `indexedDB.deleteDatabase('aion_asset_cache_v1')`.
- Process hardware telemetry executes exclusively on localhost (`127.0.0.1`); optional Discord alerts run only if explicitly configured by the operator in `.env`.
