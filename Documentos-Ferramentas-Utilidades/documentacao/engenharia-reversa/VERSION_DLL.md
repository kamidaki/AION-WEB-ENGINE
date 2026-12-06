# Auditoria REA e Adaptação Web de `Version.dll` — AION WEB ENGINE

Versão em inglês: [English version](./VERSION_DLL.en.md)

---

## 1. Classificação Técnica do Binário Analisado

- **Arquivo Auditado (Externo / Somente Leitura em Cliente de Desenvolvimento):** `Version.dll` (proxy DLL Win64 x86_64)
- **SHA-256 Verificado via REA:** `1325a5fafcccd1e470b6b18c0cf18dfd70b310464b121ea403192ce757834da2`
- **Status na Arquitetura Browser-Native:** **PORTADO INTEGRALMENTE PARA WEB (CLEAN-ROOM)** via [`WebCompatibilityAdapter.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/js/net/WebCompatibilityAdapter.js) + [`VersionDllProtocolBridge.js`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/js/net/VersionDllProtocolBridge.js) + exports WASM `aion_net_get_last_rx_plain_*` / `aion_net_game_build_raw_wire` (zero DLL nativa carregada no navegador). Auditoria completa dos 27 arquivos-fonte C++/ASM e matriz de equivalência em [`11 — AUDITORIA_VERSION_DLL.md`](../../RoadMap/11%20—%20AUDITORIA_VERSION_DLL.md).

---

## 2. Mapeamento Funcional para Camada Web Clean-Room

| Funcionalidade Original Injetada (`Version.dll`) | Implementação Equivalente em `WebCompatibilityAdapter.js` | Status |
| :--- | :--- | :---: |
| **Redirecionamento de Domínios/IPs Oficiais Legados** | `resolveEndpointHost()`, `isOfficialLegacyIp()`, `isOfficialLegacyHost()` | **ADAPTADO PARA WEB** |
| **Suporte a Quna & Bypass STS (`0x11B` / `0x10B`)** | Flags `quna` (`serverOpcode: 0x11B`, `wireOpcode: 0x10B`, `stsPortBypass: true`) | **ADAPTADO PARA WEB** |
| **Compra Fracionada no Global Trade (`0x116` / `0x1EC`)** | `globalTrade` (`splitBuyEnabled`, `appendCountU32`) | **ADAPTADO PARA WEB** |
| **Skills Carregáveis até 4 Estágios (`0x3E0` / `0x492`)** | `chargeSkills` (`maxStages: 4`, perfis `classic` e `aion48`) | **ADAPTADO PARA WEB** |
| **Armazenamento & Cubo Lista Única / Siel Hammer / Harpa** | Perfis `inventory`, `sielHammer`, `hairColor` (`20000..29999`) e `harp` (`_harp`) | **ADAPTADO PARA WEB** |
| **Roteamento Multi-Servidor por `serverId`** | `multiServer` (`routeByServerId: true`, `bypassIpCollisionMap: true`) | **ADAPTADO PARA WEB** |
