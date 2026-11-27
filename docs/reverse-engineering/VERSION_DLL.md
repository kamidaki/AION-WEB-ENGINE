# Auditoria Tecnica de `Version.dll` e Adaptadores Web (AION WEB ENGINE)

> [!CAUTION]
> **DIRETRIZ ABSOLUTA:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.  
> O modelo BYOC aplica-se apenas durante o desenvolvimento; na arquitetura final apenas o HOST possui o CLIENT e o jogador final acessa unicamente a URL no navegador.

Este documento registra a auditoria via **REA (Reverse Engineer Anything)** e codigo-fonte C++ (`Código Fonte - Version.dll/src/AionVersionDll`) do proxy nativo `Version.dll`, classificando cada recurso entre hooks exclusivos Win32 (desnecessarios na arquitetura WebAssembly/WebGPU) e regras legitimas de compatibilidade portadas nativamente ao **AION WEB PORT / AION WEB ENGINE**.

---

## 1. Evidencias REA do Binario Compilado

- **Artefato analisado:** `Version.dll` (`bin64`)
- **SHA-256:** `1325a5fafcccd1e470b6b18c0cf18dfd70b310464b121ea403192ce757834da2`
- **Tabela de Exports (`inspect_native_exports`, 25 exports):** Forwarders padrao de `version.dll` do Windows e simbolos auxiliares Win32.
- **Contexto arquitetural:** Nenhum processo `Aion.bin` nem injecao Detours existe no **AION WEB ENGINE** ([architecture.md](../architecture.md)). Todo o pipeline grafico e de simulacao roda 100% no navegador sobre CryEngine WASM + WebGPU/WebGL 2 + `/ws/aion`.

---

## 2. Classificacao por Modulo de `AionVersionDll`

| Modulo C++ Original | Mecanismo no Cliente Windows | Classificacao | Equivalente / Destino no AION WEB ENGINE |
| :--- | :--- | :--- | :--- |
| `shader_fix.cpp` (`zzD3DXCompileShader`) | Evita divisao por zero em neblina vertical (`exp(-t)/t`) no HLSL DX9 | **Substituido** | Shaders WGSL/GLSL nativos ja implementados sem divisao por zero em [WebGPUBackend.js](../../public/js/ral/WebGPUBackend.js) e [WebGL2Backend.js](../../public/js/ral/WebGL2Backend.js). |
| `version.cpp` (Hooks Win32 `CreateWindowExA`, `ExitProcess`, DirectInput8) | Gerenciamento de janela Win32 e teclado desktop | **Desnecessario na Web** | Navegador gerencia DOM/Canvas, eventos Web Input e sessoes isoladas por aba naturalmente. |
| `stack_fix_x64.cpp` / `asmfix64.asm` | Alinhamento de stack VEH em `Game.dll` empacotada (WinLicense/Themida) | **Desnecessario na Web** | Emscripten WebAssembly possui stack linear deterministica e tipagem segura. |
| `version.cpp` (Unlock 4096x4096 & >32 cores) | Patch de resolucao maxima e afinidade de threads Windows | **Substituido** | WebGPU/WebGL 2 adaptam-se dinamicamente ao `devicePixelRatio` e ao compositor do navegador. |
| `ip_fix.cpp` (`zzgethostbyname`, `kOfficialIpPool`, guarda `-ip:`) | Redireciona dominios `plaync`/`ncsoft`/`gameforge` e IPs oficiais apos `SM_SERVER_LIST` | **ADAPTADO PARA WEB** | [WebCompatibilityAdapter.js](../../public/js/net/WebCompatibilityAdapter.js) (`resolveEndpointHost`, `sanitizeGameServerIp`) + [AionWsTcpProxy.js](../../server/AionWsTcpProxy.js). |
| `multiserver_fix.h` (Patches `0x1806474a7`, `0x18088de10`, `0x18088df08`) | Corrige sobrescrita no mapa por IP em `Game.dll` quando multiplos shards usam mesmo IP e portas distintas (`7777`, `7778`, `7779`) | **ADAPTADO PARA WEB** | [WebCompatibilityAdapter.js](../../public/js/net/WebCompatibilityAdapter.js) (`selectGameServerEntry`) e [AionProtocolClient.js](../../public/js/net/AionProtocolClient.js) indexam sempre pelo par exato `serverId` + `(host, port)`. |
| `quna_fix.h` (`S 0x11B` / wire `0x10B`) | Le saldo Quna `[H code][Q balance]` sem depender do servico legado NCSoft STS (`:6600`) | **ADAPTADO PARA WEB** | Decodificado nativamente em [AionNetAion.cpp](../../engine-wasm/src/AionNetAion.cpp) (`SM_QUNA_BALANCE`) e [WebCompatibilityAdapter.js](../../public/js/net/WebCompatibilityAdapter.js) (`decodeQunaBalancePacket`). |
| `globaltrade_fix.h` (`C_GLOBAL_TRADE_BUY` `0x116` / wire `0x1EC`) | Compra fracionada ("buy each") anexando `[D count]` no broker | **ADAPTADO PARA WEB** | Capacidade declarativa e encoder `buildGlobalTradeBuyPayload` em `WebCompatibilityAdapter.js`. |
| `charge_fix.h` (`CM_USE_CHARGE_SKILL` `0x3E0` / wire `0x492`) | Segundo disparo de skills de carga do Bardo sem conflitar com opcode `234` do cliente 5.0 | **ADAPTADO PARA WEB** | Mapeado na tabela de capacidades de protocolo de perfil Classic (`chargeSkills.fireClientOpcode: 0x3E0`). |
| `inventory_fix.h` (`135` slots em lista unica) | Remove limite visual legado de 27 slots por aba | **ADAPTADO PARA WEB** | Capacidade declarada no adaptador de perfil (`inventory.singleListLayout: true, maxSlots: 135`). |
| `hair_color_fix.h` (`20000..29999`), `siel_hammer_fix.h`, `harp_fix.h` (`weapon_type 19` `_harp`) | Cores especiais, reset automatico em disassembly e animacao/osso da Harpa em 5.0 | **ADAPTADO PARA WEB** | Expostos como flags estruturadas por perfil de versao via `getCapabilitiesForVersion`. |

---

## 3. Fluxo Web Resultante (Sem DLL / Sem Detours)

1. O navegador carrega [WebCompatibilityAdapter.js](../../public/js/net/WebCompatibilityAdapter.js) junto a [AionProtocolClient.js](../../public/js/net/AionProtocolClient.js).
2. Ao conectar ao LoginServer via `/ws/aion`, eventuais hosts oficiais legados (`plaync`, `ncsoft`, `gameforge`) convergem com seguranca para o endpoint configurado no Host, mantendo conexoes nao autorizadas bloqueadas na allowlist de [AionWsTcpProxy.js](../../server/AionWsTcpProxy.js).
3. Ao receber `SM_SERVER_LIST`, cada GameServer mantem integralmente seu `id`, `ip` sanitizado e `port` proprio (`7777`, `7778`, `7779`, `7780`).
4. No GameServer, pacotes `S 0x11B` (`SM_QUNA_BALANCE`) sao decodificados diretamente pelo modulo C++ em WASM (`AionNetAion.cpp`).
