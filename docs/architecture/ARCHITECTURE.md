# Arquitetura Legada (OBSOLETO — Substituido por `docs/architecture.md`)

> [!WARNING]
> **DOCUMENTO OBSOLETO:** A arquitetura descrita anteriormente neste arquivo ("Xbox Cloud Mode", servidor Windows executando `Aion.bin -webPort`, `version.dll`, `Local\AionFrameBuffer_<PID>` e `aion_bridge.exe`) foi formalmente classificada como **`OBSOLETO`** durante a reorientacao arquitetural do projeto.

A arquitetura oficial vigente — execucao nativa da CryEngine compilada em **WebAssembly (Emscripten/Clang)** com backend **WebGPU** (fallback **WebGL2**) diretamente no navegador, sem streaming de video — encontra-se em:

- [architecture.md](../architecture.md)
- [architecture-decisions.md](../architecture-decisions.md)
- [rendering-backends.md](../rendering-backends.md)
- [migration-roadmap.md](../migration-roadmap.md)

## Resumo de Conformidade da Transicao

1. **O que foi descontinuado como arquitetura final:** execucao de `Aion.bin` no host (`server/AionHostEngine.js`), captura WIC JPEG em memoria compartilhada (`server/native/aion_bridge.cpp`), hooks de ocultacao de janela (`version.dll -webPort`) e quad 2D de streaming (`LIVE_GAME`).
2. **O que permanece valido e reutilizado:** backends WebGPU/WebGL2 (`public/js/ral/`), cache IndexedDB/CacheStorage (`public/js/storage/AssetCache.js`), gerenciador de sessoes (`server/SessionManager.js`), seguranca HTTP/WS (`server/SecurityShield.js`), cursores nativos e parser `.pak` AION (`server/PakExtractor.py`).
