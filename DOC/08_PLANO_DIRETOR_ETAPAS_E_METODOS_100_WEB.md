# 08 — Plano Diretor de Engenharia: As 4 Macro-Fases Oficiais, Etapas, Métodos e Critérios de Aceite até 100% Jogável via URL

Este volume consolida o **roteiro técnico oficial e executável passo a passo** para conduzir o **AION CLASSIC - BROWSER PORT** do estado atual (**~28%**, pós-`PR #1` `7d15a24` e `PR #2` `b28af59` / `cf1e718`) até **100% de paridade funcional, visual e multi-sessão jogável diretamente por URL no navegador**.

> [!IMPORTANT]
> **DIRETRIZ INEGOCIÁVEL DE ARQUITETURA**
> - `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`
> - O modelo **BYOC (*Bring Your Own Client*)** é utilizado **apenas durante o desenvolvimento** (mantendo zero arquivos proprietários no repositório Git).

---

## 1. As 4 Macro-Fases Oficiais do Projeto

Toda a engenharia do projeto converge para quatro fases macro sequenciais e definitivas:

| Macro-Fase | Definição Oficial | Escopo Arquitetural e Operacional | Etapas Técnicas Associadas |
| :---: | :--- | :--- | :--- |
| **Fase 1** | **1 - Fazer a portabilidade web funcionar 100%** | Completar física (`PE_LIVING`/`CTriMesh`), mipmaps BCn globais, sombras CSM, animação multi-entidade + GPU skinning, `BoneAttachments` (armas/asas), UI XML integral, diálogos XHTML clean-room e opcodes Classic 5.0. | Etapas `1`, `2`, `3`, `4`, `5`, `6` e `7` |
| **Fase 2** | **2 - Modificar para que só o HOST precise do CLIENT** | Centralizar 100% da leitura de `.pak`, `.cfg`, `.bik` e catálogos no **Host Web Port** (`ClientVfsService.js`), desativando qualquer exigência de pasta/arquivo local no dispositivo do jogador final. | Etapa `5` + Etapa `8.1` |
| **Fase 3** | **3 - Garantir que o jogador final só precisará acessar a URL para jogar.** | Fluxo zero-install imediato: o jogador abre `https://seu-dominio` em qualquer navegador compatível com WebGPU/WebGL2, baixa automaticamente o runtime `.wasm` + fatias sob demanda cacheadas em `OPFS`/`IndexedDB` e entra na tela de Login 3D sem configuração manual. | Etapa `8.2` |
| **Fase 4** | **4 - Garantir que o web port esteja funcionando normalmente como mmorpg, igual era no cryengine windows, só que 100% no navegador** | Todos os jogadores jogam simultaneamente pela URL enquanto o **Host Web Port** (`SessionManager.js` + `AionWsTcpProxy.js`) gerencia sessões isoladas, fila FIFO, reconexão, `ChatServer`, grupos, legiões, comércio, instâncias e cercos do Abyss a 60–120 FPS. | Etapas `6`, `7` e `8.3`–`8.5` |

```mermaid
flowchart TD
    F1["FASE 1: Portabilidade Web 100%<br/>Física, Gráficos, Animação Multi-Entidade, Combate, Quests e UI XML"]
    F2["FASE 2: Cliente Exclusivo no Host<br/>VFS 100% provido pelo Host Web Port (BYOC encerrado após dev)"]
    F3["FASE 3: Jogador Final Só Acessa a URL<br/>Zero instalação, zero seleção de arquivos locais, cache OPFS automático"]
    F4["FASE 4: MMORPG Completo 100% no Navegador<br/>Host Web Port gerencia sessões isoladas para cada navegador remoto"]

    F1 --> F2 --> F3 --> F4
```

---

## 2. Entregas Recentes Já Concluídas (`PR #1` e `PR #2`)

Antes de executar as etapas restantes, os seguintes itens do diagnóstico original **já estão implementados e ativos em `main` (`cf1e718`, `aion_cryengine.wasm` = `1.641.431` B)**:
- **[CONCLUÍDO — PR #1 `7d15a24`]** Resolução global achatada de sub-materiais folha `MTL_MULTI` (`0x0747`) em `CryStaticModelAion.cpp` + filtragem de proxies invisíveis `NoDraw`.
- **[CONCLUÍDO — PR #1 `7d15a24`]** Remoção da sobreposição de malha global grossa sobre chunks ativos do terreno `.h32` + extração de `SurfaceTypes`/`DetailTexture` (`leveldata.xml` -> `uTerrainDetail`).
- **[CONCLUÍDO — PR #2 `b28af59` / `cf1e718`]** Decodificação integral dos `76 bytes` de `PlayerAppearance` em `SM_CHARACTER_LIST` + `dyeColor` por item equipado (`AionNetAion.cpp`).
- **[CONCLUÍDO — PR #2 `b28af59` / `cf1e718`]** Tinting em GPU via `<diffuse>_mask.dds` (`t_tintmask` com `skinRGB`, `hairRGB`, `dyeColor`) em `WebGPUBackend.js` e `WebGL2Backend.js`.
- **[CONCLUÍDO — PR #2 `b28af59` / `cf1e718`]** Expansão para `10` slots esqueléticos fixos (`BODY`..`WING`) preservando cabelo sem elmo + `RemapSlotLinksToSkeleton` (`Hair_Root -> Bip01 Head`) em `CryAnimationAion.cpp`.
- **[CONCLUÍDO — PR #2 `b28af59` / `cf1e718`]** Arquétipos `.caf` Asmodian/Elyos + `_cafResolveCache` + `prewarm()` em `AnimationController.js`, `cullBackPipeline` (`twoSided` `0x0747`) e cadeia de mipmaps RGBA em CPU para texturas de personagens.

---

## 3. Mapa de Dependências entre as 8 Etapas de Engenharia Restantes

```mermaid
flowchart LR
    E1["Etapa 1: Física Real & Terreno<br/>PE_LIVING + CTriMesh + Cave Holes + Spring-Arm Cam + VRAM LRU"]
    E2["Etapa 2: Mipmaps BCn & Sombras<br/>Mips 1..N Cenário + BC5/Cubemap + Tinting Remoto + CSM + Bloom"]
    E3["Etapa 3: Animação Multi-Entidade<br/>Pool C++ + GPU Skinning + TCB/BSpline + .cal/.cga + BoneAttachments"]
    E4["Etapa 4: Paridade 100% de Lobby<br/>Cards de Servidor + 8 Slots + Sliders 76B Interativos + Passkey"]
    E5["Etapa 5: Rede Zero-Copy & Catálogos<br/>Struct Array Entidades + Catálogos XML WASM + Heartbeats 5.0"]
    E6["Etapa 6: Combate, Skills, Voo & Áudio<br/>Auto-Attack + Cast/Chains + Buffs + SCT + Voo/Glide + MusicSystem"]
    E7["Etapa 7: Inventário, Quests & Janelas<br/>Cubo I + Perfil P + Diálogo XHTML Quest + Loot + Radar/Mapa M"]
    E8["Etapa 8: Fases 2-4 URL-Only & Escala<br/>Host-Only VFS + Zero-Setup URL + Multi-Sessão MMORPG + CryMovie"]

    E1 --> E2 --> E3 --> E4
    E3 --> E5 --> E6 --> E7 --> E8
    E4 --> E6
```

---

## 4. Detalhamento Técnico de Cada Etapa (Métodos, Arquivos e Aceite)

### ETAPA 1 — Física Autêntica (`CryPhysics`), Furos de Terreno, Colisão de Câmera e Governança de VRAM
- **Objetivo**: Fazer a locomoção no mundo, colisão com arquitetura/escadas/pontes, cavernas e câmera em 3ª pessoa funcionarem exatamente como na CryEngine nativa, eliminando o crescimento ilimitado de VRAM.
- **Método de Engenharia**:
  1. **Conectar o código C++ já compilado em `libcryphysics_wasm.a`** (`livingentity.cpp`, `trimesh.cpp`, `physicalworld.cpp`).
  2. Em [CryStaticModelAion.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/CryStaticModelAion.cpp): além de filtrar `NoDraw` da malha visual (já feito no `PR #1`), extrair um fluxo separado `collisionVertices` + `collisionIndices` para alimentar a física.
  3. Em [CryPhysicsSceneAion.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/CryPhysicsSceneAion.cpp):
     - Registrar malhas de arquitetura/pontes como `GEOM_TRIMESH` (`mesh_AABB | mesh_multicontact0`) com rotação 3x3 real (`pe_geomparams.q`) e `bx.bOriented = 1`;
     - Instanciar `PE_LIVING` (`CLivingEntity`) para o jogador local e expor `aion_phys_step_living(dt, moveX, moveY, jumpFlag, flyMode)` chamando `m_world->TimeStep(fixedDt)` em substeps de `1/60s`;
     - Expor `aion_phys_camera_spring_arm(...)` (portando `CryEntitySystem/EntityCamera.cpp`).
  4. Em [TerrainH32.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/TerrainH32.cpp): ler o bit de `hole` no 3º byte de `land_map.h32` e omitir triângulos nos buracos de cavernas.
  5. Em [WorldStreamingManager.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/js/scene/WorldStreamingManager.js): adicionar contagem de referências (`refCount`) e fila **LRU** em `geomCache` chamando `backend.deleteBuffer` / `backend.deleteTexture` acima do teto de VRAM, além de suporte a `VisAreas` indoor (`CVisAreaManager`).
- **Critério de Aceite**:
  - Câmera nunca atravessa pilares em Sanctum; jogador sobe escadarias curvas via `PE_LIVING`, entra em cavernas sem barreira invisível e mantém VRAM estável após `2 km` de travessia.

---

### ETAPA 2 — Mipmaps BCn Nativos para Cenário, Refinamento de Shaders AION, Sombras CSM e HDR Bloom
- **Objetivo**: Eliminar o efeito Moiré nas texturas BCn de cidades/terreno, estender tinting para jogadores remotos e entregar sombras CSM + pós-processamento HDR equivalentes ao cliente nativo.
- **Método de Engenharia**:
  1. **Recompilar [DdsDecoder.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/DdsDecoder.cpp)**: extrair toda a cadeia nativa `0..mipCount-1` dos blocos BC1/BC2/BC3 para texturas de mundo, tornar `rgba8Level0` opcional (`wantRgbaFallback`), e adicionar `BC5/ATI2` (`3Dc`), `DDSCAPS2_CUBEMAP` e `R5G6B5`/`A8`/`L8`.
  2. **Expandir vértices em `CryStaticModelAion.cpp`**: exportar tangentes ortogonais + `vertexColor` (`48B` stride).
  3. **Atualizar [WebGPUBackend.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/js/ral/WebGPUBackend.js), [WebGL2Backend.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/js/ral/WebGL2Backend.js) e [ShaderVariantManager.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/js/ral/ShaderVariantManager.js)**:
     - Upload de todos os níveis de mipmap BCn válidos (`mipLevelCount > 1` até `mipW >= 4 && mipH >= 4`);
     - Estender o tinting `<diffuse>_mask.dds` já ativo no `PR #2` para jogadores remotos (`SM_PLAYER_INFO`), adicionar Half-Lambert SSS na pele, especular anisotrópico Kajiya-Kay no cabelo, `texture_cube` em armaduras metálicas e shader `AION_Bg_Water` (Fresnel + refração);
     - Evoluir o detalhe de terreno (`PR #1`) para `Texture2DArray` com pesos suaves nas transições de `SurfaceTypes`;
     - Implementar **Cascaded Shadow Maps (2 cascatas `2048x2048` PCF 3x3)**, render target HDR `rgba16float` com **MSAA 4x** real e **Dual-Kawase Bloom** (`CREGlare`).
- **Critério de Aceite**:
  - Ladrilhos distantes de Sanctum suaves e nítidos com filtro trilinear + anisotrópico 16x; sombras dinâmicas suaves em personagens/NPCs/colunas e bloom dourado na tela de Login (`Aion0007.jpg`).

---

### ETAPA 3 — Subsistema de Animação Multi-Entidade, Controladores TCB/BSpline, `.cga` e `BoneAttachments` (Armas/Asas)
- **Objetivo**: Converter o singleton global `g_anim` (já expandido para 10 slots no `PR #2`) em um pool multi-entidade com GPU skinning para que dezenas de jogadores, NPCs e monstros animem simultaneamente com armas e asas anexadas.
- **Método de Engenharia**:
  1. **Incluir em `CMakeLists.txt` (`libcryanimation_core_wasm.a`)**: `BSplineKnots.cpp`, `BSplineOpen.cpp`, `BSplineVec3dPacked.cpp`, `Controller.cpp`, `ControllerCryBone.cpp`, `ControllerPackedBSpline.cpp`, `ControllerTCB.cpp`, `CryGeomMorphTarget.cpp`, `CrySkinMorph.cpp`, `CrySkinMorphBuilder.cpp`.
  2. **Expandir [CryAnimationAion.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/CryAnimationAion.cpp) para Pool de Instâncias (`AnimInstanceHandle`)**:
     - Múltiplos esqueletos simultâneos preservando os 10 slots e o `RemapSlotLinksToSkeleton` do `PR #2`;
     - Leitura de `.cal`, chunks `0x0826`/`0x0827`/`0x0828`/`0x0829`, crossfade de 2 camadas (pernas vs. tronco) e animações rígidas `.cga` (`AnimObject.cpp`);
     - Sockets `IBoneAttachment` (`weapon_r`, `weapon_l`, `back_weapon_*`, `shield`, `wing`) retornando matrizes `mat4` mundiais por osso;
     - Upload de paleta `mat3x4[128]` por instância para **GPU Vertex Skinning** + `CharacterLODManager`.
- **Critério de Aceite**:
  - Jogador local, jogadores remotos e todos os NPCs/monstros animam independentemente com crossfade suave, armas visíveis nas mãos/costas e asas funcionais.

---

### ETAPA 4 — Paridade 100% de Lobby (Cards de Servidor, Santuário 8 Slots, Sliders 76B Interativos e Passkey)
- **Objetivo**: Tornar toda a jornada pré-mundo visualmente indistinguível das capturas nativas `Aion0000.jpg`–`Aion0007.jpg`.
- **Método de Engenharia**:
  1. Em [CryUiRenderer.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/js/ui/CryUiRenderer.js):
     - Reconstruir `renderServerSelectScreen` usando os **cartões verticais ilustrados Classic 5.0**, badge `"Último login"`, descrições L10N, contagem de personagens e modal de servidor indisponível (`Aion0001.jpg`), invocando `this.onReturnToLogin?.()` ao retornar da seleção de personagens;
     - Em `renderCharSelectScreen`: garantir montagem imediata de `login_c50_select` mesmo com `0` personagens, renderizar os **8 slots** com emblemas de classe, anexar armas via `BoneAttachment` e implementar o teclado virtual **Character Passkey** (`CM_CHARACTER_PASSKEY`);
     - Em `renderCharCreate`: conectar controles interativos de presets, rostos, cabelos, vozes (`.ogg`), paletas RGB (atualizando em tempo real o tinting `<diffuse>_mask.dds` do `PR #2`) e os 36 sliders corporais/faciais, serializando todos os **76 bytes reais** em `BuildCmCreateCharacter` ([AionNetAion.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/AionNetAion.cpp)) em vez de `WriteZeros(49)`.
- **Critério de Aceite**:
  - Paridade visual e funcional completa em Login, Seleção de Servidor, Seleção de Personagem e Criação de Personagem persistindo todos os 76B no banco do GameServer.

---

### ETAPA 5 — Arquitetura de Rede Zero-Copy, Heartbeats Classic 5.0 e Indexador de Catálogos XML no WASM
- **Objetivo**: Eliminar gargalos de GC por pacote e indexar as tabelas de dados do cliente para suportar todos os loops de MMORPG.
- **Método de Engenharia**:
  1. **Substituir `RebuildWorldEntitiesJson()` em `AionNetAion.cpp`** por `WasmEntitySnapshot[]` (`64 bytes` por entidade) lido direto da `WebAssembly.Memory` pelo `AionScene.js`, com interpolação dead-reckoning completa usando `(x2, y2, z2)` + `moveTypeMask` de `SM_MOVE`.
  2. **Implementar Heartbeats e Sincronia Obrigatória (Domínio A)**: `SM_TIME_CHECK` -> `CM_TIME_CHECK`, `CM_CLIENT_PING_STATE`, `CM_PROTOCOL_PING_ACK`, `SM_PONG`, `SM_GAME_TIME`, `SM_UI_SETTINGS` / `CM_UI_SETTINGS`, `SM_CUSTOM_SETTINGS`.
  3. **Criar `engine-wasm/src/ClientCatalogsAion.cpp`**: indexador sob demanda das tabelas binárias XML `0x80` (`skills`, `client_items_*`, `npc_clients`, `quest`, `fly_path`, `zonemap`) com cache persistente em `OPFS`/`AssetCache`.
- **Critério de Aceite**:
  - Zero chamadas `JSON.parse` no loop de movimento; sessão contínua por 2+ horas sem queda por time-check; consultas de templates em `< 0,05 ms`.

---

### ETAPA 6 — Combate Completo, Skills/Chains, Buffs, SCT (Atlas GPU), Voo/Glide/Windstream e `MusicSystem`
- **Objetivo**: Tornar o loop central de ação do Aion (combate, chains, voo, glide e áudio reativo) 100% funcional.
- **Método de Engenharia**:
  1. **Rede & Lógica (Domínio B)**: `CM_ATTACK`, `SM_ATTACK`, `SM_ATTACK_STATUS`, `CM_CASTSPELL`, `SM_CASTSPELL`, `SM_CASTSPELL_RESULT`, `SM_SKILL_LIST`, `SM_SKILL_COOLDOWN`, `SM_SKILL_CANCEL`, `SM_ABNORMAL_STATE`, `SM_ABNORMAL_EFFECT`, `SM_EMOTION`, `SM_LOOKATOBJECT`, `SM_FLY_TIME`, `SM_WINDSTREAM`, `SM_DIE`, `CM_REVIVE`.
  2. **UI & VFX de Combate**: Atlas Dinâmico de Glifos GPU em `CryFontAion.cpp` para Scrolling Combat Text (SCT), projetor de Decals (`DecalManager`) para anel de target/AoE, Quickbars 1–4, `cast_gauge_dialog`, buffs/debuffs e gatilhos de **Chain Skills** (`SkillGraph.cpp`).
  3. **Voo, Glide e Windstream**: Portar `CPathFileReader.cpp` no WASM e integrar `FLY`/`GLIDE` na `PE_LIVING`.
  4. **Áudio Dinâmico**: Portar a máquina de estados `MusicSystem` em `WebAudioSoundBridge.js` + `ADPCMDecoder.cpp` no WASM.
- **Critério de Aceite**:
  - Combate completo solo/grupo contra monstros, uso de skills/chains, voo livre, glide na Barra de Espaço e travessia de Windstreams.

---

### ETAPA 7 — Inventário/Cubo, Equipamentos, Motor XHTML de Quests (`ScriptDLL64` Clean-Room), Loot, Lojas e Mapa/Radar
- **Objetivo**: Habilitar toda a progressão de RPG do nível 1 ao 50+ no navegador.
- **Método de Engenharia**:
  1. **Rede (Domínios C, D, E e F básico)**: `SM_INVENTORY_INFO`, `SM_INVENTORY_ADD_ITEM`, `SM_INVENTORY_UPDATE_ITEM`, `SM_DELETE_ITEM`, `SM_CUBE_UPDATE`, `CM_EQUIP_ITEM`, `CM_MOVE_ITEM`, `CM_USE_ITEM`, `SM_LOOT_*`, `CM_START_LOOT`, `CM_LOOT_ITEM`, `CM_SHOW_DIALOG`, `SM_DIALOG_WINDOW`, `CM_DIALOG_SELECT`, `SM_QUEST_LIST`, `SM_QUEST_ACTION`, `SM_NEARBY_QUESTS`, `SM_TRADELIST`, `CM_BUY_ITEM`, `SM_GATHER_*`, `SM_CRAFT_*`.
  2. **UI XML & Sistemas**: Janelas arrastáveis `I` (Cubo), `P` (Perfil 3D em tempo real), `K` (Skills/Stigmas), `J` (Quests + Tracker), `Loot`, `Shop`, `Warehouse`, **Motor Clean-Room de Diálogos XHTML** (`HTMLPages/*.xhtml`), **Minimapa Radar** (`radar_map.dds`) e **Mapa Mundial `M`** (`zonemap.xml`).
- **Critério de Aceite**:
  - Conclusão integral das missões iniciais de Poeta/Ishalgen até a **Ascensão a Daeva (Nível 9–10)** diretamente no navegador.

---

### ETAPA 8 — Consolidação das Macro-Fases 2, 3 e 4 (Host-Only Client, Jogador URL-Only e Escala MMORPG Completa)
- **Objetivo**: Transicionar do modo de desenvolvimento para produção completa onde **só o Host possui o cliente**, **o jogador final só abre a URL** e o **Host Web Port gerencia dezenas/centenas de sessões MMORPG simultâneas 100% no navegador**.
- **Método de Engenharia**:
  1. **8.1 — Macro-Fase 2 (Cliente Exclusivo no Host)**:
     - Travar `ClientVfsService.js` e `server.js` em modo `HOST_VFS_AUTHORITATIVE`: toda resolução de `.pak`, `.cfg`, `.bik` e catálogos provém exclusivamente de `AION_CLIENT_PATH` no Host Web Port com cache HTTP `Range 206` imutável (`ETag` + `SHA-256`) e compressão Brotli/Gzip nos manifestos de Central Directory;
     - Encerrar o ciclo de BYOC de desenvolvimento para o usuário final (mantendo zero ativos proprietários no Git).
  2. **8.2 — Macro-Fase 3 (Acesso Zero-Install Apenas pela URL)**:
     - Remover/ocultar da interface pública qualquer seletor manual de pasta/arquivo `.pak` local, garantindo que ao acessar `https://dominio-do-jogo` o jogador caia diretamente na tela de carregamento `.dds` -> Login 3D;
     - Pré-aquecer em background no `Service Worker` / `OPFS` (`AssetCache.js`) os pacotes essenciais de UI/fontes/login enquanto o jogador digita suas credenciais.
  3. **8.3 — Macro-Fase 4 (Orquestração Multi-Sessão pelo Host Web Port)**:
     - Garantir isolamento total por aba/navegador remoto em `SessionManager.js` + `AionWsTcpProxy.js`: cada jogador conectado via URL recebe lease JWT próprio, socket TCP independente rumo ao `LoginServer (:2106)`, `GameServer (:7777)` e `ChatServer (:10241)`, fila FIFO automática em picos de lotação e reconexão transparente sem colisão entre sessões.
  4. **8.4 — Sistemas Sociais, Economia, Endgame & `CryMovie`**:
     - Incluir os `23` arquivos `.cpp` da raiz de `Código Fonte - CryMovie.dll` (`4.417` LOC) no WASM para cutscenes in-engine (`CM_PLAY_MOVIE_END`);
     - Adicionar `target=chat` em `AionWsTcpProxy.js` e finalizar Party, Alliance, Auto-Group, Legion (`G`), Trade, Global Trade Broker, Mail, Pets e Abyss/Siege (`SM_SIEGE_LOCATION_INFO`).
  5. **8.5 — Otimização Final SIMD/LTO 120 FPS**:
     - Compilar `aion_cryengine.wasm` com `-O3 -flto -msimd128 -fwasm-exceptions` e validar controles mobile/gamepad.
- **Critério de Aceite Final (Fases 1 a 4 Concluídas)**:
  - Qualquer jogador remoto abre apenas a URL em um navegador limpo (sem cliente instalado em sua máquina) e joga o Aion Classic 5.0 completo como MMORPG (solo, grupo, quests, voo, comércio, legião e Abyss) a `60–120 FPS`, enquanto o Host Web Port sustenta múltiplas sessões simultâneas isoladas com zero vazamentos de memória.

---

## 5. Comando Padrão de Recompilação e Validação Contínua

```powershell
# 1. Configurar e recompilar o módulo WASM com Emscripten SDK + Ninja
cmd /c scripts\build_wasm.bat

# 2. Executar suíte automatizada de testes de regressão
npm test
```
