# Arquitetura do Sistema — AION WEB ENGINE

Versão em inglês: [English version](./arquitetura.en.md)

> [!IMPORTANT]
> **REGRA ARQUITETURAL PERMANENTE:**  
> `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.  
> Nenhuma renderização remota de vídeo ou frame streaming existe no projeto. O navegador executa integralmente a engine CryEngine C++20 em WebAssembly, a camada gráfica WebGPU / WebGL 2.0, o áudio Web Audio + ADPCM e a criptografia Classic 5.0.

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

## 2. Organização Estrutural e Modular dos Componentes

- **[`Código Fonte - Aion Web Port/`](../../Código%20Fonte%20-%20Aion%20Web%20Port/)**: Fonte puro para desenvolvimento e CI, sem artefatos finais compilados misturados, organizado em **149 módulos JS + 18 módulos CSS + 6 definições XML UI**, zero arquivos acima de 1.000 linhas e zero dependências circulares:
  - [`backend/`](../../Código%20Fonte%20-%20Aion%20Web%20Port/backend/) (**27 módulos JS**):
    - **Fachada e Serviços Centrais**: `server.js` (orquestrador HTTP/WS preservando todos os exports públicos), `ConfigManager.js`, `SessionManager.js`, `ClientVfsService.js`, `AionWsTcpProxy.js`, `SecurityShield.js`, `GeoIPService.js`, `ClientProfileDetector.js`, `AppDataManager.js`, `GitHubUpdater.js`, `Logger.js`.
    - `backend/runtime/`: `ServerState.js` (estado global e recarga centralizada dos 5 subsistemas), `TelemetryCollector.js` (CPU/RAM/rede), `NetworkBootstrap.js` (porta e IP LAN).
    - `backend/http/`: `HttpHelpers.js` (JSON, Range 206, Gzip/ETag), `SecurityMiddleware.js` (WAF/GeoIP/auth admin unificada), `StaticFileServer.js` (serviço estático com ETag/304).
    - `backend/routes/`: `AuthSessionRoutes.js`, `SetupConfigRoutes.js`, `UpdateRoutes.js`, `VfsByocRoutes.js`, `AdminRoutes.js`.
    - `backend/session/`: `QueueManager.js` (fila FIFO e promoções), `AdminSessionOps.js` (desconexão segura e snapshots admin).
    - `backend/vfs/`: `ClientConfigParsers.js` (parsers `.cfg`/`.ini`/XML), `PakDirectoryScanner.js` (indexação de `.pak` e mídia).
    - `backend/updater/`: `UpdateTransfer.js` (download, SHA-256 e extração de pacotes).
  - [`frontend/`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/) (**122 módulos JS + 18 módulos CSS + 6 XML UI**):
    - **Orquestração da Aplicação (`js/app.js` + `js/app/`)**: `HardwareDiagnostics.js`, `AudioGovernance.js`, `FullscreenAfkController.js`, `SettingsTelemetryController.js`, `StageTransitionController.js`.
    - **Camada Gráfica RAL (`js/ral/`)**: `RAL.js`, `WebGPUBackend.js`, `WebGL2Backend.js`, `ShaderVariantManager.js`, `ShadowCascadeHelper.js`, `shaders/` (`WebGPUShaders.js`, `WebGL2Shaders.js`), `webgpu/` (`WebGPUPipelines.js`, `WebGPUResources.js`), `webgl2/` (`WebGL2Resources.js`).
    - **Ponte CryEngine WASM (`js/wasm/`)**: Fachada `CryEngineWasmClient.js` + 10 pontes de domínio (`WasmVfsBridge.js`, `WasmAssetDecoders.js`, `WasmLevelSceneLoader.js`, `WasmAnimationBridge.js`, `WasmCharacterEntityLoader.js`, `WasmAppearanceCodec.js`, `WasmPhysicsBridge.js`, `WasmMediaBridge.js`, `WasmCatalogBridge.js`, `WasmNetBridge.js`).
    - **Cena 3D & Streaming (`js/scene/`)**: Fachadas `AionScene.js` e `WorldStreamingManager.js`, utilitários (`AnimationController.js`, `CharacterLODManager.js`, `CombatTextManager.js`, `CryPrtParser.js`, `DecalManager.js`, `Math3D.js`, `VfxParticleSystem.js`, `VisibilityCuller.js`), `subsystems/` (`SceneCameraController.js`, `SceneInputController.js`, `ScenePhysicsMovement.js`, `SceneRemoteEntities.js`, `SceneWasmLoader.js`, `SceneWasmRenderer.js`) e `streaming/` (`TerrainTileBuilder.js`, `StreamingResourcePool.js`, `WorldChunkRenderer.js`).
    - **Protocolo de Rede (`js/net/`)**: `AionProtocolClient.js`, `ConnectionMonitor.js`, `WebCompatibilityAdapter.js` e `protocol/` (`LoginProtocolHandler.js`, `GamePacketHandlers.js`, `GameCommandBuilders.js`, `ChatServerClient.js`).
    - **Interface PAK CryEngine, XML UI Centralizado & Controles (`js/ui/` + `ui/xml/`):** Fachadas `CryUiRenderer.js`, `CryPakDialogChrome.js` e `MobileControls.js`, definições declarativas XML em `frontend/ui/xml/` (`ui_manifest.xml`, `tokens.xml`, `components.xml`, `desktop_hud.xml`, `desktop_dialogs.xml`, `mobile_hud.xml`), motor XML em `js/ui/xml/` (`XmlUiSchemaValidator.js`, `XmlUiRegistry.js`, `XmlUiLayoutSolver.js`, `XmlUiRuntimeRenderer.js`), sistema global de efeitos em `js/effects/` (`VisualEffectsCatalog.js`, `VisualEffectsManager.js`), auxiliares (`XmlTooltipManager.js`, `DialogHtmlEngine.js`, `CursorManager.js`, `LoadingScreenManager.js`, `MapRadarWidget.js`), `assets/` (`CryUiHelpers.js`, `CryUiAssetCatalog.js`, `CryUiLayoutEngine.js`), `pak/` (`PakStylePrimitives.js`, `PakWidgetFactory.js`, `PakItemSlotRenderer.js`), `screens/`, `hud/` (`InWorldHudController.js`, `InWorldHotkeyController.js`, `InWorldCombatHud.js`, `HudConditionManager.js`, `TargetInfoEnhancer.js`, `DesktopHudReflowHelper.js`), `dialogs/` (`DialogWindowHost.js`, `CharacterDialogs.js`, `InventoryInteractionController.js`, `ProfileTabsRenderer.js`, `OptionsColorPanel.js`, `NpcTradeDialogs.js`, `WorldSystemDialogs.js`, `SocialEndgameDialogs.js`) e `mobile/` (`MobileHudLayoutController.js`, `MobileSkillArcController.js`, `MobileDialogAdapter.js`, `MobileVoiceController.js`, `VirtualJoystickController.js`).
    - **Domínios de Suporte, Estilos & Admin**: `js/audio/`, `js/config/`, `js/profiles/`, `js/security/`, `js/storage/`, `js/utils/`, [`sw.js`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/sw.js) (`v1.4.0`), `css/style.css` + `css/modules/` (14 folhas temáticas, incluindo `cry-xml-ui-parity.css`, `mobile-aion-hud.css` e `mobile-aion-dialogs.css`) e [`admin/`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/admin/) (`admin.js` + `modules/`, `admin.css` + `styles/`).
  - [`engine/`](../../Código%20Fonte%20-%20Aion%20Web%20Port/engine/) (**56 módulos C/C++ + 5 módulos CMake**): Orquestrador [`CMakeLists.txt`](../../Código%20Fonte%20-%20Aion%20Web%20Port/engine/CMakeLists.txt) (< 100 L) apoiado por `cmake/` (`StageCryCommon`, `StageCryPhysics`, `StageCryAnimation`, `StageThirdPartyWasm`, `EngineSources`), PAL em `pal/`, [`exported_functions.json`](../../Código%20Fonte%20-%20Aion%20Web%20Port/engine/exported_functions.json) (`374` exports) e código-fonte dividido em 8 domínios sem arquivos soltos ou monolitos > 1.000 linhas: `src/core/` (`WebSystemPal`, `WebPakVfs`), `src/graphics/` (`CryStaticModelAion`, `DdsDecoder`, `TerrainH32`), `src/animation/` (`CryAnimationBridge`, `CryAnimationMath`, `CryAnimationLoaders`, `CryAnimationRuntime`), `src/physics/` (`CryPhysicsSceneAion`, `BrushSceneLoader`), `src/data/` (`AionXmlCodec`, `AionXmlCatalogStream`, `AionXmlHtmlStream`, `ClientCatalogsAion`, `ClientCatalogsBlob`, `PathAndSkillAion`), `src/media/` (`CryFontAion`, `CryInputAion`, `CrySoundAion`, `CryScriptAion`, `CryMovieAion`), `src/net/` (`AionNetCrypto`, `AionNetLogin`, `AionNetGameAuthWorld`, `AionNetGameGameplay`, `AionNetGameSocial`, `AionNetGameBuilders`, `AionNetChat`) e `src/exports/` (6 módulos ABI `WasmExports*.cpp`), compilados via [`build_wasm.bat`](../../Código%20Fonte%20-%20Aion%20Web%20Port/engine/build_wasm.bat).
  - [`launcher/`](../../Código%20Fonte%20-%20Aion%20Web%20Port/launcher/): Aplicativo Desktop em Rust (`eframe/egui`, tray icon, Job Objects, integrador Discord Webhook, auto-update GitHub, controle do servidor e túnel Cloudflare) que gera `Aion Web Engine.exe`.
  - [`cloudflare/`](../../Código%20Fonte%20-%20Aion%20Web%20Port/cloudflare/): Worker Edge Shield, configuração `cloudflared.yml` e inicializador de túnel.
- **[`Compilação Final/`](../../Compilação%20Final/)**: Distribuição autossuficiente pronta para execução direta em host ou produção (`Aion Web Engine.exe`, `backend/`, `frontend/` com `frontend/wasm/aion_cryengine.wasm` e `aion_cryengine.js`, `package.json`, `node_modules/`, `.env.example`, `release_manifest.json` e `SHA256SUMS`).
- **[`Documentos-Ferramentas-Utilidades/`](../../Documentos-Ferramentas-Utilidades/)**: Documentação técnica bilíngue ([`documentacao/`](./indice.md)), diagramas ([`diagramas/`](../diagramas/)), suítes de testes automatizados ([`testes/`](../testes/), incluindo guarda arquitetural `architecture_modularity.test.js`), utilitários auxiliares ([`ferramentas/`](../ferramentas/)) e scripts de release ([`scripts/`](../scripts/)).

---

## 3. Evolução das 4 Macro-Fases até MMORPG 100% Web

```mermaid
flowchart LR
    M1["Macro-Fase 1<br/>Portabilidade Web 100%<br/>(Física, RAL, Animação, UI XML)"] --> M2["Macro-Fase 2<br/>Cliente Exclusivo no Host<br/>(HOST_VFS_AUTHORITATIVE + Range 206)"]
    M2 --> M3["Macro-Fase 3<br/>Acesso Zero-Install via URL<br/>(/sw.js + OPFS/IDB + ACLG v2)"]
    M3 --> M4["Macro-Fase 4<br/>Operação MMORPG Multi-Sessão<br/>(Login/Game/Chat :10241 + Domínios A-H)"]
```

- **Hot Path Zero-Copy (`WasmEntitySnapshot[]`):** O estado de entidades no mundo compartilhado entre C++ WASM (`engine/src/net/AionNetGameAuthWorld.cpp`) e renderização (`AionScene.js`) opera em vetor alinhado de 64 bytes diretamente na `WebAssembly.Memory`, evitando serialização JSON por quadro.
- **VFS Autoritativo vs BYOC:** O uso de BYOC restringe-se apenas ao desenvolvimento. Em operação padrão (`HOST_VFS_AUTHORITATIVE=true`), apenas o Host acessa os arquivos `.pak` locais; rotas `/api/setup/*` são bloqueadas externamente (`403`) e clientes remotos recebem fatias imutáveis sob demanda via HTTP `206 Partial Content` com cache `ETag`/`304` e persistência local em OPFS/IndexedDB.
