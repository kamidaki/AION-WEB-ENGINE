# Auditoria Técnica de `Version.dll` e Adaptadores Web (AION WEB ENGINE)

Este documento registra a auditoria via **REA (Reverse Engineer Anything)** e código-fonte C++ (`Código Fonte - Version.dll/src/AionVersionDll`) do proxy nativo `Version.dll`, classificando cada recurso entre hooks exclusivos Win32 (obsoletos na arquitetura WebAssembly/WebGPU) e regras legítimas de compatibilidade adaptadas nativamente ao **AION WEB PORT / AION WEB ENGINE**.

---

## 1. Evidências REA do Binário Compilado

- **Artefato analisado:** `D:\GameForge\aionclassic\bin64\Version.dll`
- **SHA-256:** `1325a5fafcccd1e470b6b18c0cf18dfd70b310464b121ea403192ce757834da2`
- **Tabela de Exports (`inspect_native_exports`, 25 exports):** Inclui forwarders padrão de `version.dll` e símbolos auxiliares do antigo modo host (`IsWebPortClient` em `0x180011f10`, `DispatchWebVoiceCommand` em `0x180011cd0`, `RequestHostShutdown`).
- **Contexto arquitetural:** Nenhum processo Windows `Aion.bin -webPort` nem injeção Detours é executado pela aplicação principal no modelo atual ([architecture.md](../architecture.md)). Todo o pipeline roda no navegador sobre CryEngine WASM + WebGPU/WebGL 2 + `/ws/aion`.

---

## 2. Classificação por Módulo de `AionVersionDll`

| Módulo C++ Original | Mecanismo no Cliente Windows | Classificação | Equivalente / Destino no AION WEB ENGINE |
| :--- | :--- | :--- | :--- |
| `shader_fix.cpp` (`zzPresent` + DX9 shared memory) | Captura de backbuffer D3D9 em memória compartilhada `AionSharedFrameHeader` | **OBSOLETO (Streaming removido)** | Removido totalmente. Renderização local via [WebGPUBackend.js](../../public/js/ral/WebGPUBackend.js) e [WebGL2Backend.js](../../public/js/ral/WebGL2Backend.js). |
| `shader_fix.cpp` (`zzD3DXCompileShader`) | Evita divisão por zero em neblina vertical (`exp(-t)/t`) no HLSL DX9 | **Substituído** | Shaders WGSL/GLSL nativos já implementados sem divisão por zero no RAL Web. |
| `version.cpp` (`-webPort`, `CreateWindowExA`, `ShowWindow`, `ExitProcess`, DirectInput8) | Ocultação de janela Win32 e isolamento de instância em host compartilhado | **OBSOLETO (Win32)** | Navegador gerencia DOM/Canvas, eventos Web Input e ciclos de aba isolados naturalmente. |
| `stack_fix_x64.cpp` / `asmfix64.asm` | Alinhamento de stack VEH em `Game.dll` empacotada (WinLicense/Themida) | **OBSOLETO (WinLicense)** | Emscripten WebAssembly possui stack linear determinística e tipagem segura. |
| `version.cpp` (Unlock 4096x4096 & >32 cores) | Patch de resolução máxima e afinidade de threads Windows | **Substituído** | WebGPU/WebGL 2 adaptam-se dinamicamente ao `devicePixelRatio` e ao compositor do navegador. |
| `ip_fix.cpp` (`zzgethostbyname`, `kOfficialIpPool`, guarda `-ip:`) | Redireciona domínios `plaync`/`ncsoft`/`gameforge` e IPs oficiais após `SM_SERVER_LIST` | **ADAPTADO PARA WEB** | [WebCompatibilityAdapter.js](../../public/js/net/WebCompatibilityAdapter.js) (`resolveEndpointHost`, `sanitizeGameServerIp`) + [AionWsTcpProxy.js](../../server/AionWsTcpProxy.js). |
| `multiserver_fix.h` (Patches `0x1806474a7`, `0x18088de10`, `0x18088df08`) | Corrige sobrescrita no mapa por IP em `Game.dll` quando múltiplos shards usam mesmo IP e portas distintas (`7777`, `7778`, `7779`) | **ADAPTADO PARA WEB** | [WebCompatibilityAdapter.js](../../public/js/net/WebCompatibilityAdapter.js) (`selectGameServerEntry`) e [AionProtocolClient.js](../../public/js/net/AionProtocolClient.js) indexam sempre pelo par exato `serverId` + `(host, port)`. |
| `quna_fix.h` (`S 0x11B` / wire `0x10B`) | Lê saldo Quna `[H code][Q balance]` sem depender do serviço legado NCSoft STS (`:6600`) | **ADAPTADO PARA WEB** | Decodificado nativamente em [AionNetAion.cpp](../../engine-wasm/src/AionNetAion.cpp) (`SM_QUNA_BALANCE`) e [WebCompatibilityAdapter.js](../../public/js/net/WebCompatibilityAdapter.js) (`decodeQunaBalancePacket`). |
| `globaltrade_fix.h` (`C_GLOBAL_TRADE_BUY` `0x116` / wire `0x1EC`) | Compra fracionada ("buy each") anexando `[D count]` no broker | **ADAPTADO PARA WEB** | Capacidade declarativa e encoder `buildGlobalTradeBuyPayload` em `WebCompatibilityAdapter.js`. |
| `charge_fix.h` (`CM_USE_CHARGE_SKILL` `0x3E0` / wire `0x492`) | Segundo disparo de skills de carga do Bardo sem conflitar com opcode `234` do cliente 5.0 | **ADAPTADO PARA WEB** | Mapeado na tabela de capacidades de protocolo de perfil Classic (`chargeSkills.fireClientOpcode: 0x3E0`). |
| `inventory_fix.h` (`135` slots em lista única) | Remove limite visual legado de 27 slots por aba | **ADAPTADO PARA WEB** | Capacidade declarada no adaptador de perfil (`inventory.singleListLayout: true, maxSlots: 135`). |
| `hair_color_fix.h` (`20000..29999`), `siel_hammer_fix.h`, `harp_fix.h` (`weapon_type 19` `_harp`) | Cores especiais, reset automático em disassembly e animação/osso da Harpa em 5.0 | **ADAPTADO PARA WEB** | Expostos como flags estruturadas por perfil de versão via `getCapabilitiesForVersion`. |

---

## 3. Fluxo WebResultante (Sem DLL / Sem Detours)

1. O navegador carrega [WebCompatibilityAdapter.js](../../public/js/net/WebCompatibilityAdapter.js) junto a [AionProtocolClient.js](../../public/js/net/AionProtocolClient.js).
2. Ao conectar ao LoginServer, eventuais hosts oficiais legados (`plaync`, `ncsoft`, `gameforge`) convergem com segurança para o endpoint configurado, enquanto conexões não autorizadas continuam bloqueadas na allowlist de [AionWsTcpProxy.js](../../server/AionWsTcpProxy.js).
3. Ao receber `SM_SERVER_LIST`, cada GameServer mantém integralmente seu `id`, `ip` sanitizado e `port` próprio (`7777`, `7778`, `7779`, `7780`).
4. No GameServer, pacotes `S 0x11B` (`SM_QUNA_BALANCE`) são decodificados diretamente pelo módulo CryNet em WASM (`AionNetAion.cpp`) e entregues ao estado da sessão sem STS.
