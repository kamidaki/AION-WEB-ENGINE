# Arquitetura do Sistema — AION WEB ENGINE

Versão em inglês: [English version](./arquitetura.en.md)

> [!IMPORTANT]
> **REGRA ARQUITETURAL PERMANENTE:**  
> `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.  
> Nenhuma renderização remota de vídeo (`AionHostEngine`, `SceneServer`, `aion_bridge.exe`) existe no projeto. O navegador executa integralmente a engine CryEngine C++20 em WebAssembly, a camada gráfica WebGPU / WebGL 2.0, o áudio Web Audio + ADPCM e a criptografia Classic 5.0.

---

## 1. Visão Macro da Separação de Responsabilidades

```mermaid
flowchart TB
    subgraph Repo["Estrutura do Repositório AION-WEB-ENGINE"]
        SRC["Código Fonte - Aion Web Port/<br/>backend/, frontend/, engine/, launcher/, cloudflare/"]
        BIN["Compilação Final/<br/>Execução Standalone (.exe, backend/, frontend/wasm/, node_modules/)"]
        DOC["Documentos-Ferramentas-Utilidades/<br/>documentacao/, diagramas/, testes/, ferramentas/, scripts/, pacotes/"]
    end

    subgraph Browser["Navegador do Jogador (Acesso Exclusivo por URL)"]
        SW["Service Worker (/sw.js)<br/>Cache estático JS/WGSL/HTML + bypass Range /api e /ws"]
        WASM["aion_cryengine.wasm<br/>VFS PAK, CGF/CHR/CAF/CGA, H32, CryPhysics, XML 0x80, HTML 0x81, AionNet"]
        RAL["RAL: WebGPUBackend / WebGL2Backend<br/>BCn Mips, CSM 2x2048, HDR MSAA 4x, Bloom, GPU Skinning 64B"]
        OPFS["OPFS / IndexedDB (AssetCache)<br/>Fatias .pak + Catálogo Binário ACLG v2"]
        SW --> WASM
        WASM <--> RAL
        WASM <--> OPFS
    end

    subgraph Host["Host Web Port (Autoritativo)"]
        SRV["backend/server.js<br/>HTTP Range 206 Imutável + ETag 304 + Auth Loopback /admin"]
        VFS["ClientVfsService.js<br/>Leitura somente leitura dos .pak do cliente no Host"]
        SESS["SessionManager.js + GeoIP + SecurityShield<br/>Isolamento multi-sessão FIFO + Antifraude + WAF"]
        PROXY["AionWsTcpProxy.js (/ws/aion)<br/>Relay binário transparente para Login/Game/Chat"]
        SRV --> VFS
        SRV --> SESS
        SRV --> PROXY
    end

    subgraph Emu["Infraestrutura de Emulador Aion Classic 5.0"]
        LS["LoginServer (:2106)"]
        GS["GameServer (:7777 / :7778)"]
        CS["ChatServer (:10241)"]
    end

    Browser <==>|"HTTPS GET Range 206 / ETag"| Host
    Browser <==>|"WSS /ws/aion?target=login,game,chat"| PROXY
    PROXY <==>|"TCP Nativo Criptografado"| Emu
```

---

## 2. Organização Estrutural dos Componentes

- **[`Código Fonte - Aion Web Port/`](../../Código%20Fonte%20-%20Aion%20Web%20Port/)**: Fonte puro para desenvolvimento e CI, sem artefatos finais compilados misturados:
  - [`backend/`](../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/): Gateway HTTP/WebSocket, firewall GeoIP (`GeoIPService.js`), WAF (`SecurityShield.js`), gerenciador de sessões e fila (`SessionManager.js`), provedor VFS Range 206 (`ClientVfsService.js`), proxy binário `/ws/aion` (`AionWsTcpProxy.js`), configuração dinâmica (`ConfigManager.js`), detector multi-versão (`ClientProfileDetector.js`) e atualizador (`GitHubUpdater.js`).
  - [`frontend/`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/): Runtime modular ES6 do cliente web (`js/ral/`, `js/scene/`, `js/wasm/`, `js/net/`, `js/ui/`, `js/audio/`, `js/storage/`, `js/config/`, `js/security/`), Service Worker [`sw.js`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/sw.js), painéis [`index.html`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/index.html) e [`admin/`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/admin/).
  - [`engine/`](../../Código%20Fonte%20-%20Aion%20Web%20Port/engine/): Fontes C/C++ Emscripten (`CMakeLists.txt`, `src/*.cpp`, `pal/WebSystemPal.*`, sub-bibliotecas CryEngine `cryphysics_wasm`, `cryanimation_wasm`, `cryanimation_core_wasm`, `cry3dengine_wasm`, `cryscript_lua_wasm`, `freetype_wasm`, `zlib_wasm`) e script [`build_wasm.bat`](../../Código%20Fonte%20-%20Aion%20Web%20Port/engine/build_wasm.bat).
  - [`launcher/`](../../Código%20Fonte%20-%20Aion%20Web%20Port/launcher/): Aplicativo Desktop em Rust (`eframe/egui`, tray icon, Job Objects, integrador Discord Webhook, auto-update GitHub, controle do servidor e túnel Cloudflare) que gera `Aion Web Port.exe`.
  - [`cloudflare/`](../../Código%20Fonte%20-%20Aion%20Web%20Port/cloudflare/): Worker Edge Shield, configuração `cloudflared.yml` e inicializador de túnel.
- **[`Compilação Final/`](../../Compilação%20Final/)**: Distribuição autossuficiente pronta para execução direta em host ou produção (`Aion Web Port.exe`, `backend/`, `frontend/` com `frontend/wasm/aion_cryengine.wasm` e `aion_cryengine.js`, `package.json`, `node_modules/`, `.env.example`, `release_manifest.json` e `SHA256SUMS`).
- **[`Documentos-Ferramentas-Utilidades/`](../../Documentos-Ferramentas-Utilidades/)**: Documentação técnica bilíngue ([`documentacao/`](./indice.md)), diagramas visuais e banner oficial ([`diagramas/`](../diagramas/)), suítes de testes automatizados ([`testes/`](../testes/)), utilitários auxiliares ([`ferramentas/`](../ferramentas/)) e scripts de release ([`scripts/`](../scripts/)).

---

## 3. Evolução das 4 Macro-Fases até MMORPG 100% Web

```mermaid
flowchart LR
    M1["Macro-Fase 1<br/>Portabilidade Web 100%<br/>(Física, RAL, Animação, UI XML)"] --> M2["Macro-Fase 2<br/>Cliente Exclusivo no Host<br/>(HOST_VFS_AUTHORITATIVE + Range 206)"]
    M2 --> M3["Macro-Fase 3<br/>Acesso Zero-Install via URL<br/>(/sw.js + OPFS/IDB + ACLG v2)"]
    M3 --> M4["Macro-Fase 4<br/>Operação MMORPG Multi-Sessão<br/>(Login/Game/Chat :10241 + Domínios A-H)"]
```

- **Hot Path Zero-Copy (`WasmEntitySnapshot[]`):** O estado de entidades no mundo compartilhado entre C++ WASM (`AionNetAion.cpp`) e renderização (`AionScene.js`) opera em vetor alinhado de 64 bytes diretamente na `WebAssembly.Memory`, evitando serialização JSON por quadro.
- **VFS Autoritativo vs BYOC:** O uso de BYOC restringe-se apenas ao desenvolvimento. Em operação padrão (`HOST_VFS_AUTHORITATIVE=true`), apenas o Host acessa os arquivos `.pak` locais; rotas `/api/setup/*` são bloqueadas externamente (`403`) e clientes remotos recebem fatias imutáveis sob demanda via HTTP `206 Partial Content` com cache `ETag`/`304` e persistência local em OPFS/IndexedDB.
