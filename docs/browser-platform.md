# Plataforma Web e Adaptacoes para Execucao no Navegador

Para executar a CryEngine localmente no navegador do jogador com desempenho sustentavel e acesso completo a ativos `.pak` do cliente AION Classic 5.0 (multiplos gigabytes), e obrigatorio implementar uma **Platform Abstraction Layer (PAL) Web** limpa acima das APIs do navegador.

---

## 1. Requisitos Minimos de Execucao no Navegador

| Recurso Web | Papel na Engine | Fallback | Estado Atual |
| :--- | :--- | :--- | :--- |
| **WebAssembly (WASM32)** | Execucao do codigo C/C++ compilado da CryEngine (Emscripten/Clang) | Nao ha fallback JS para C++ nativo | `IMPLEMENTADO` (`CrySystem/zlib`, VFS Streaming, `Cry3DEngine` `0x0747`/`0x0750`/DDS/H32/`brush.lst`, `CryAnimation`, `CryPhysics`, `CryEntitySystem`, `CryFont`/FreeType 2, `CryInput`, `CrySoundSystem`, `CryScriptSystem`/Lua 4.1, `AionXmlAion` `0x80`/`materials.xml` e `AionNetAion` em `public/wasm/aion_cryengine.wasm`) |
| **WebGPU (`navigator.gpu`)** | Pipeline grafico primario, shaders multi-mapa PBR, buffers dinamicos e `texture-compression-bc` | **WebGL2** (`webgl2` + `WEBGL_compressed_texture_s3tc`) | `IMPLEMENTADO` (`WebGPUBackend.js`, `WebGL2Backend.js`, `RAL.js` `createRawTexture` e `updateBuffer` validados em browser real com `D+N+S+E` e billboard FreeType 2 RGBA8) |
| **IndexedDB + OPFS (`OpfsCache`)** | Persistencia local do Central Directory e fatias descomprimidas de `.pak` multi-GB | IndexedDB (`IndexedDbCache`) + Fetch `Range` sob demanda | `IMPLEMENTADO` (`AssetCache.js` com `OpfsCache` + fallback `IndexedDbCache` e indexacao CD-only sem baixar `.pak` inteiro) |
| **File Input (`File.slice`) / HTTP `Range 206` (BYOC)** | Montagem local instantanea via fatias de Central Directory para `.pak` de multiplos GB | Endpoints estaticos read-only `/api/byoc/paks` com `Accept-Ranges: bytes` | `IMPLEMENTADO` (`mountPakStreamFromFile`, `mountPakStreamFromUrl`, `#wasm-file-input` e drop direto em `#game-canvas`) |
| **Web Audio API (`AudioContext`)** | Mixagem, audio espacial 3D e decodificacao de `.ogg` / PCM substituindo `fmodex64` | Mudo seguro ate o primeiro gesto do usuario | `IMPLEMENTADO` (`CrySoundAion.cpp` + `WebAudioSoundBridge.js` decodificando `.ogg` de `Sounds.pak`/`UI.pak`/`Pak_001.pak` via Range 206 com `PannerNode` 3D e desbloqueio em `#wasm-audio-btn`) |
| **Pointer Lock / Keyboard Lock / Gamepad API** | Substituto direto para `CryInput` (`dinput8.dll`) | Eventos de mouse relativos sem pointer lock | `IMPLEMENTADO` (`CWebInput : public IInput` em `CryInputAion.cpp` integrado a `AionScene.js` para teclado, mouse/pointer lock e `navigator.getGamepads()`) |
| **WebSockets Binarios (`wss://`)** | Transporte bidirecional para pacotes AION (Login `:2106` e Game `:7777`) via proxy WS->TCP | Nenhum (browsers nao abrem sockets TCP puros) | `IMPLEMENTADO` (`AionWsTcpProxy.js` em `/ws/aion` com allowlist TCP e framing LE 16-bit + `AionProtocolClient.js`, mantendo `/ws/scene` legado via `server.on('upgrade')`) |
| **Web Workers + `SharedArrayBuffer` (WASM Threads)** | Streaming/descompressao `.pak` em background e physics/skinning paralelo | Execucao single-thread cooperativa por chunk/frame no main worker | `NÃO IMPLEMENTADO` (exige headers HTTP COOP/COEP para `SharedArrayBuffer`) |

---

## 2. Desenho da Platform Abstraction Layer (PAL) Web

O proprio codigo CryEngine ja adota macros `#if defined(WIN32)` / `#if defined(LINUX)` em `Código Fonte - Cry3DEngine.dll/CryCommon/platform.h`, `LinuxSpecific.h` e `CryLibrary.h` (`D:\AION CLASSIC 5.0 - EMULADOR\Ferramentas e Documentos\Códigos bin64`). A camada Web estende esse mecanismo sem remover os caminhos Windows:

1. **Header Canonico `WebSpecific.h` (`#elif defined(__EMSCRIPTEN__)`):**
   - Tipos base (`DWORD`, `HWND`, `HMODULE`, `__int64`), funcoes POSIX seguras (`_stricmp` -> `strcasecmp`, `_strnicmp` -> `strncasecmp`) e adaptadores de memoria (`CryModuleMalloc` via `malloc`/`free` em vez de `VirtualAlloc` customizado).
2. **Modulos Estaticos (`CryLibrary.h`):**
   - No navegador, os modulos nao sao carregados com `dlopen`/`LoadLibrary` em tempo de execucao por padrao; as funcoes `CryLoadLibrary` e `CryGetProcAddress` passam a consultar um registro estatico de fabricas em C++ (`CreateCry3DEngine`, `CreatePhysicalWorld`, etc.), mantendo a assinatura original de inicializacao de `CSystem`.
3. **Sistema de Arquivos Virtual (`CryPak` sobre Web VFS / MEMFS / OPFS):**
   - Arquivos `.pak` selecionados pelo jogador (via `<input type="file">`, Drag-and-Drop ou Directory Handle no navegador) ou servidos sob demanda via HTTP Range sao mapeados por descritores de arquivo ou MEMFS/IDBFS/OPFS para `ICryPak`.
   - Apenas o indice central (Central Directory) do `.pak` precisa ser carregado inicialmente na RAM/IndexedDB, descomprimindo sob demanda arquivos individuais (`.cgf`, `.dds`, `.h32`, `.xml`) via `zlib` compilada em WASM com a tabela XOR de 32 bytes do AION.
4. **Loop Principal (`emscripten_set_main_loop_arg` / `requestAnimationFrame`):**
   - Substitui o `while (PeekMessage)` bloqueante de desktop por passo de frame cooperativo por `rAF`, impedindo travamento da aba do navegador.
5. **Seguranca de Contexto (`COOP`/`COEP` para Threads):**
   - Para usar pthreads em WebAssembly (`-pthread` / `SharedArrayBuffer`), o servidor HTTP devera responder `Cross-Origin-Opener-Policy: same-origin` e `Cross-Origin-Embedder-Policy: require-corp`. Enquanto nao ativados globalmente, a compilacao primaria WASM opera em modo **Single-Thread cooperativo** para garantir compatibilidade maxima em HTTP/HTTPS/LAN sem requisitos especiais de certificado ou quebra de iframes externos.
