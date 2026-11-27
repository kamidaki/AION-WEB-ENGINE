# Roadmap de Evolucao e Portabilidade 100% Web

> [!CAUTION]
> **DIRETRIZ ABSOLUTA DE ENGENHARIA:**  
> **"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"**

---

## Diretriz Estrategica: BYOC Apenas no Desenvolvimento e As 4 Macro-Fases

Durante a construcao atual, o modelo **BYOC (*Bring Your Own Client*)** e utilizado **apenas durante o desenvolvimento** (assegurando tambem zero ativos proprietarios dentro do repositorio Git). O ciclo completo ate o produto final segue **4 Macro-Fases**:

1. **Fase 1:** Fazer a portabilidade web funcionar 100%.
2. **Fase 2:** Modificar para que so o HOST precise do CLIENT (`AION_CLIENT_PATH` centralizado exclusivamente no servidor Host Web Port).
3. **Fase 3:** Garantir que o jogador final so precisara acessar a URL para jogar (nenhum download ou instalacao do cliente na maquina do jogador).
4. **Fase 4:** Garantir que o web port esteja funcionando normalmente como MMORPG, igual era no CryEngine Windows, so que 100% no navegador — todos os jogadores abrem apenas a URL e o Host Web Port realiza todo o gerenciamento correto e isolado de sessoes de jogo para cada navegador remoto.

*(Para o Plano Diretor detalhado em 8 etapas tecnicas de engenharia, consulte [DOC/08_PLANO_DIRETOR_ETAPAS_E_METODOS_100_WEB.md](../DOC/08_PLANO_DIRETOR_ETAPAS_E_METODOS_100_WEB.md)).*

---

## Historico de Entregas Tecnicas Concluidas na Base Atual

### Etapa 1 — Toolchain WebAssembly + CryEngine WASM + WebGPU (`IMPLEMENTADO`)
- Emscripten + CMake/Ninja gerando `public/wasm/aion_cryengine.wasm` a partir de fontes reais `CrySystem/zlib` + `Cry3DEngine` (`Geom.cpp`, `Node.cpp`, `Helper.cpp`, `Light.cpp`, `File.cpp`) e Web PAL (`WebSystemPal`, `CryStaticModelAion`, `DdsDecoder`, `TerrainH32`).
- `RAL.js`, `WebGPUBackend.js` e `WebGL2Backend.js` integrados diretamente a memoria linear WASM.

### Etapa 2 — `Cry3DEngine` Materiais `0x0747`, Sub-Materiais, Terreno `.h32` + Detalhe e VFS HTTP `206` (`IMPLEMENTADO`)
- **Decodificador `MTL_CHUNK_DESC_0747` e Sub-Materiais Globais (`PR #1` — `7d15a24`):** Resolucao exata de `CryFace::MatID` pelo indice global de folhas de material em modelos multi-material `MTL_MULTI`, eliminando troncos/paredes brancos e filtrando faces `NoDraw`/colisao pura.
- **Terreno `.h32` Sem Sobreposicao + Camadas de Detalhe por `SurfaceType` (`PR #1` — `7d15a24`):** Malha coarse de fundo alinhada ao grid de `32m` removendo dinamicamente os triangulos de chunks ja cobertos por tiles de detalhe `128m`; carregamento das `DetailTexture` do `leveldata.xml` agrupadas pelo `surfaceId` por vertice com projecao world-space (`ProjAxis` Z/X/Y) e mip chain em CPU.
- **VFS Range `206` + OPFS/IndexedDB:** Montagem CD-only de arquivos `.pak` de multiplos GB baixando apenas os metadados necessarios sob demanda.

### Etapa 3 — Animacao (`CryAnimation`), Aparencia `76B`, Fisica (`CryPhysics`) e Entidades (`IMPLEMENTADO` na Base do Jogador Local)
- **Animacoes sem Lag, `10` Slots, Remapeamento `Bip01 Head`, Tintura `_mask.dds` e Anti-Flicker (`PR #2` — `b28af59`):**
  - Clips autenticos por arquetipo (`<code>_nidle_<archetype>_001_loop.caf` para Elyos e Asmodians + `<code>_nrun_001_loop.caf`), cache de resolucao e `prewarm()` eliminando o atraso de ~55ms na troca `IDLE <-> RUN`.
  - Leitura real dos `76` bytes de `PlayerAppearance` em `SM_CHARACTER_LIST` (`skinRGB`, `hairRGB`, `eyeRGB`, `lipRGB`, `face`, `hair`, `height`), expansao para `10` slots fixos em `CryAnimationRuntime` (preservando o cabelo mesmo com set completo de armadura) e `RemapSlotLinksToSkeleton` ancorando `Hair_Root` no espaco de `Bip01 Head`.
  - Tintura fiel em WGSL e GLSL via `<diffuse>_mask.dds` (`R = pele`, `G = cabelo`, `B = dyeColor` do item), `alphaTest >= 0.5` para recortes DXT1, `cullMode: 'back'` em partes single-sided (`twoSided` de `0x0747`) eliminando z-fighting de tecidos e mip chain RGBA para nitidez de armaduras em movimento.
- **`CryPhysics` (`33` `.cpp` compilados) + `CryEntitySystem` (`IDGenerator.cpp`):** Terreno heightfield nativo e `RayWorldIntersection` ativos (proximos passos: conectar `PE_LIVING`, `CTriMesh` e `TimeStep` conforme `DOC/08`).

### Etapa 4 — Fontes (`FreeType 2`), Entrada (`CryInput`), Audio (`WebAudio`) e Lua 4.1 (`IMPLEMENTADO` na Base)
- `AIONAtreia.ttf` via FreeType 2 em WASM, `CWebInput`, `WebAudioSoundBridge.js` e VM Lua 4.1 integrados.

### Etapa 5 — Criptografia AION, Proxy `/ws/aion`, UI XML `0x80`, Heap WASM `2 GB` e Perfis Multi-Versao (`IMPLEMENTADO`)
- `AionNetAion.cpp` (`LoginCrypt` RSA/Blowfish + `GameCrypt` XOR + Quna `0x11B`), `AionWsTcpProxy.js`, `WebCompatibilityAdapter.js`, `EngineProfileRegistry.js`, `GraphicsProfileManager.js`, videos `.bik -> .mp4` HTTP `206`, `LoadingScreenManager.js` `.dds` e `CryUiRenderer.js` (`UI_Login`, `UI_ServerSelect`, `UI_Select`, `UI_Create`, HUD base).

---

## Proximas Etapas Rumo aos 100% Jogavel via URL (Detalhadas em `DOC/`)

1. **Fisica `PE_LIVING` + `CTriMesh` + Furos de Cavernas `.h32` + Colisao de Camera + Eviccao LRU de `geomCache`**.
2. **Mipmaps DDS Completos no Mundo (`BC1-BC5` + Cubemaps) + Cascaded Shadow Maps + HDR Bloom + `VisAreas` Indoor**.
3. **Pool Multi-Entidade de Animacao + GPU Skinning + Controladores TCB/BSpline + `.cal`/`.cga` + `BoneAttachments` (Armas/Asas)**.
4. **Paridade 100% de Lobby (Cards de Servidor Ilustrados, 8 Slots, Customizacao Interativa 76B, Passkey PIN)**.
5. **Buffer Binario Zero-Copy de Entidades + Heartbeats Classic 5.0 (`CM_TIME_CHECK`/`CM_CLIENT_PING_STATE`) + Indexador de Catalogos XML**.
6. **Combate Completo, Auto-Attack, Skills/Chains, Castbar, Buffs, SCT GPU, Voo/Glide/Windstream e `MusicSystem`**.
7. **Inventario/Cubo `I`, Perfil `P`, Motor Clean-Room XHTML de Quests (`ScriptDLL64`), Loot, Lojas, Radar `.dds` e Mapa `M`**.
8. **Consolidacao Host-Only Client -> Acesso Puro via URL, Sistemas Sociais (Party/Legion/Broker/Abyss), `ChatServer` e `CryMovie`**.
