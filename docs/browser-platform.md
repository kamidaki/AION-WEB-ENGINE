# Plataforma Web e Adaptacoes para Execucao 100% no Navegador

> [!CAUTION]
> **DIRETRIZ ABSOLUTA:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.  
> O modelo BYOC e utilizado apenas durante o desenvolvimento. Nas fases de consolidacao (Fases 1 a 4), somente o servidor HOST possui o CLIENT instalado, servindo fatias autenticadas sob demanda e gerenciando sessoes isoladas para que cada jogador final precise apenas abrir a URL no navegador para jogar.

---

## 1. Requisitos e Componentes de Execucao no Navegador

| Recurso Web | Papel na Engine | Fallback | Estado Atual |
| :--- | :--- | :--- | :--- |
| **WebAssembly (WASM32)** | Execucao do codigo C/C++ compilado da CryEngine (Emscripten/Clang) | Nao ha fallback JS para C++ nativo | `IMPLEMENTADO` (`CrySystem/zlib`, `CWebCryPak`, `Cry3DEngine` `0x0747`/`0x0750`/DDS/H32/`brush.lst`, `CryAnimation` `10` slots + bone remap, `CryPhysics`, `CryEntitySystem`, `CryFont`/FreeType 2, `CryInput`, `CrySoundSystem`, `Lua 4.1`, `AionXmlAion` `0x80` e `AionNetAion` em `public/wasm/aion_cryengine.wasm`) |
| **WebGPU (`navigator.gpu`)** | Pipeline grafico primario, shaders multi-mapa + tint mask `_mask.dds`, detalhe de terreno, backface culling seletivo e `texture-compression-bc` | **WebGL2** (`webgl2` + `WEBGL_compressed_texture_s3tc`) | `IMPLEMENTADO` (`WebGPUBackend.js`, `WebGL2Backend.js`, `RAL.js`) |
| **IndexedDB + OPFS (`OpfsCache`)** | Persistencia local no navegador do Central Directory e fatias descomprimidas de `.pak` | IndexedDB (`IndexedDbCache`) + Fetch `Range 206` sob demanda do Host | `IMPLEMENTADO` (`AssetCache.js` com indexacao CD-only sem baixar `.pak` inteiro) |
| **HTTP `Range 206` a partir do Host (BYOC apenas em Dev)** | Entrega sob demanda de entradas `.pak` a partir do cliente hospedado no Host (e `File.slice` auxiliar apenas em ambiente de desenvolvimento) | Cache local OPFS/IDB | `IMPLEMENTADO` (`/api/byoc/paks`, `/api/byoc/pak`, `/api/vfs/locate`) |
| **Web Audio API (`AudioContext`)** | Mixagem, audio espacial 3D e decodificacao de `.ogg` / PCM substituindo `fmodex64` | Mudo seguro ate o primeiro gesto do usuario | `IMPLEMENTADO` (`CrySoundAion.cpp` + `WebAudioSoundBridge.js`) |
| **Pointer Lock / Keyboard / Gamepad API** | Substituto direto para `CryInput` (`dinput8.dll`) | Eventos de mouse relativos sem pointer lock | `IMPLEMENTADO` (`CWebInput : public IInput` em `CryInputAion.cpp`) |
| **WebSockets Binarios (`wss://`)** | Transporte bidirecional para pacotes AION (`:2106` Login e `:7777+` Game) via proxy WS->TCP do Host | — | `IMPLEMENTADO` (`AionWsTcpProxy.js` em `/ws/aion` + `AionProtocolClient.js`) |
| **Web Workers + `SharedArrayBuffer`** | Descompressao `.pak` em background e simulacao paralela futura | Execucao single-thread cooperativa por frame | `PLANEJADO` (exige headers COOP/COEP) |

---

## 2. Desenho da Platform Abstraction Layer (PAL) Web

1. **Headers de Compatibilidade (`engine-wasm/pal/`):** Fornece tipos base e funcoes portaveis para compilar os modulos C/C++ da CryEngine sob `__EMSCRIPTEN__`.
2. **Modulos Estaticos:** Registro estatico direto dos subsistemas C++ dentro de `aion_cryengine.wasm`.
3. **Sistema de Arquivos Virtual (`CWebCryPak`):** Carrega inicialmente apenas o Central Directory dos arquivos `.pak` disponibilizados pelo Host via HTTP `Range 206`, decifrando a tabela XOR de 32 bytes da NCSOFT e descomprimindo via `zlib` apenas os ativos solicitados pela cena atual.
4. **Loop Principal Cooperativo (`requestAnimationFrame`):** Mantem responsividade de 60–120 FPS na aba do navegador sem bloqueios.
