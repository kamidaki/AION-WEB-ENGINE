# 03 — Auditoria Exaustiva dos Códigos Recompilados da CryEngine vs. Omissões (`Códigos bin64` -> `engine-wasm`)

Este volume apresenta a auditoria linha a linha e arquivo por arquivo entre a árvore de código-fonte C/C++ da CryEngine 1 / Aion (`D:\AION CLASSIC 5.0 - EMULADOR\Ferramentas e Documentos\Códigos bin64`) e o que foi efetivamente incluído na compilação WebAssembly ([engine-wasm/CMakeLists.txt](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/CMakeLists.txt) -> [public/wasm/aion_cryengine.wasm](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/wasm/aion_cryengine.wasm)).

Para cada módulo, validamos:
1. **O que foi compilado** diretamente da árvore `Códigos bin64`;
2. **O que os commits recentes (`PR #1` e `PR #2`) já expandiram** em `engine-wasm/src/`;
3. **O que foi compilado mas não está ligado** no runtime WASM (caso crítico da `CryPhysics`);
4. **O que foi substituído** por implementações customizadas em `engine-wasm/src/` e quais lacunas essas substituições deixaram;
5. **O que não foi incluído** e **qual é o método exato** para portar cada item rumo aos 100% Web (**Recompilar C++ no WASM** vs. **Conectar Código Já Compilado** vs. **Implementar no Backend WebGPU/WGSL/JS**), sempre respeitando `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"` e a evolução das 4 fases até acesso 100% via URL pelo jogador final.

---

## 1. Matriz Quantitativa Global (`Códigos bin64` vs. `engine-wasm`)

| Diretório em `Códigos bin64` | Arquivos Fonte (`.c`/`.cpp`/`.asm`) | Headers (`.h`/`.hpp`) | LOC Totais (excl. `CryCommon`) | Arquivos Compilados no `.wasm` | LOC Compiladas no `.wasm` | % LOC Compilada | Estratégia de Portabilidade no Web Port Atual |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `Código Fonte - Cry3DEngine.dll` | `246` | `196` | `222.876` | **`5`** | `685` | **0,31%** | Apenas `File/Geom/Helper/Light/Node.cpp` compilados; resto reescrito parcialmente em `CryStaticModelAion.cpp` + `TerrainH32.cpp` + JS. |
| `Código Fonte - CryAnimation.dll` | `77` | `81` | `24.358` | **`5`** | `1.149` | **4,72%** | Apenas `CrySkin*` + `CryVertexBinding` compilados; `CryAnimationAion.cpp` implementa singleton global básico. |
| `Código Fonte - CryPhysics.dll` | `34` | `38` | `27.577` | **`33`** | `27.569` | **99,97%** | Compilada quase integralmente em `libcryphysics_wasm.a`, **mas subutilizada** em `CryPhysicsSceneAion.cpp` (sem `TimeStep`, `PE_LIVING` ou `CTriMesh`). |
| `Código Fonte - CryEntitySystem.dll` | `13` | `9` | `9.728` | **`1`** | `98` | **1,01%** | Apenas `IDGenerator.cpp` compilado; sem `CEntitySystem`, `CEntity`, `CEntityCamera` ou `LipSync`. |
| `Código Fonte - CryFont.dll` | `145` | `191` | `88.506` | **`17`** | `3.132` | **3,54%** | Módulos C amalgamados do FreeType 2 compilados; `0/12` arquivos C++ do `CryFont` (`FFont`, `GlyphCache`, `FontTexture`). |
| `Código Fonte - CryScriptSystem.dll` | `36` | `30` | `14.961` | **`26`** | `10.169` | **67,97%** | VM Lua 4.1 C + `vectorlib.c` compiladas; `0/9` arquivos C++ (`ScriptSystem.cpp`, `ScriptObject.cpp`). |
| `Código Fonte - Crysystem.dll` | `90` | `109` | `53.322` | **`9`** | `2.179` | **4,09%** | `zlib` inflate compilado; VFS e XML `0x80` reescritos com sucesso em `WebSystemPal.cpp` + `AionXmlAion.cpp`. |
| `Código Fonte - CryMovie.dll` | `29` | `38` | `14.285` | **`0`** | `0` | **0,00%** | Totalmente ausente; nenhuma sequência `AnimSequence`/câmera/cutscene de engine funciona hoje. |
| `Código Fonte - CrySoundSystem.dll` | `14` | `22` | `7.819` | **`0`** | `0` | **0,00%** | Substituído por fila JSON em `CrySoundAion.cpp` + `WebAudioSoundBridge.js`; falta `MusicSystem` dinâmico. |
| `Código Fonte - CryInput.dll` | `10` | `10` | `7.599` | **`0`** | `0` | **0,00%** | Substituído por bitmask fixo de 11 ações em `CryInputAion.cpp`; falta `XActionMapManager` rebindável. |
| `Código Fonte - Game.dll (INCOMPLETO - 3%)` | `40` | `59` | `14.907` | **`0`** | `0` | **0,00%** | Reconstrução parcial (`3%`); exige clean-room orientado a dados XML + pacotes Classic 5.0. |
| `Código Fonte - Version.dll` | `10` | `13` | `3.007` | **`0`** | `0` | **0,00%** | Proxy DLL Win64 x86_64; na Web suas 4 features Classic 5.0 devem viver direto no protocolo/UI. |
| **TOTAL CONSOLIDADO** | **`744`** | **`796`** | **`488.945`** | **`96`** | **`44.981`** | **9,20%** | Somados aos `6.687` LOC de `engine-wasm/src+pal` = `51.668` LOC C/C++ hoje no `.wasm`. |

*(Nota: Na contagem por pastas, `Cry3DEngine` inclui também a subárvore `RenderDll/` com `135` arquivos de drivers D3D8/D3D9/OGL/PS2/NVParse que somam `152.681` LOC legadas de API gráfica desktop e **não devem** ir para WASM — excluindo `RenderDll` legada, o núcleo real de `Cry3DEngine` possui `111` arquivos e `70.195` LOC).*

---

## 2. Auditoria Detalhada Módulo por Módulo

### 2.1 `Cry3DEngine.dll` (`5 / 246` compilados)

#### O que foi compilado hoje ([CMakeLists.txt](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/CMakeLists.txt#L283-L289))
Apenas os 5 leitores elementares de chunks `.cgf`:
- `File.cpp`, `Geom.cpp`, `Helper.cpp`, `Light.cpp`, `Node.cpp` (`685` LOC somadas).

#### O que foi deixado de fora (`241` arquivos) — Classificação Cirúrgica

1. **Subárvore `RenderDll/XRenderD3D8`, `XRenderD3D9`, `XRenderOGL`, `XRenderPS2`, `XRenderNULL`, `NVParse`, `jpeg6` (`111` arquivos, ~`136.000` LOC)**:
   - **Veredito**: **NÃO recompilar em WASM**. São backends Direct3D 8/9, OpenGL 1.x/NVParse e PlayStation 2 acoplados a Win32/HWND. Seus equivalentes na Web são [WebGPUBackend.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/js/ral/WebGPUBackend.js) e [WebGL2Backend.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/js/ral/WebGL2Backend.js).
2. **Núcleo de Cena 3D, Terreno, VisAreas, Partículas, Água e Vegetação (`64` arquivos na raiz de `Cry3DEngine` + `RenderDll/Common`) — O QUE PRECISA SER PORTADO**:
   - **Geometria Estática Completa (`StatObjLoad.cpp`, `StatObjConstr.cpp`, `StatObjPhys.cpp`, `Meshidx.cpp`, `LeafBufferCreate.cpp`)**:
     - *Avanço entregue no PR #1 e PR #2*: [CryStaticModelAion.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/CryStaticModelAion.cpp) agora achata globalmente os sub-materiais folha de `MTL_MULTI` (`0x0747`), filtra envelopes invisíveis `NoDraw` e exporta a flag `twoSided` para ativar backface culling em malhas opacas.
     - *Lacuna restante*: `CryStaticModelAion.cpp` ainda descarta os triângulos de colisão sem salvá-los para a `CryPhysics`, descarta cores de vértices (`pCols` / alpha de vértice usado para blending de folhagem/vento e bordas de malha) e não calcula base tangente ortogonal (`Tangent` + `Binormal` do `CLeafBuffer`), forçando o shader a aproximar normais com `dpdx`/`dpdy`.
     - *Ação requerida*: Expandir `CryStaticModelAion.cpp` reutilizando a matemática de `Meshidx.cpp` + `StatObjPhys.cpp` para: (a) extrair separadamente os **triângulos físicos de colisão** (`phys_ize` / `NODE_FLAGS_NOPHYSICALIZE` / proxy `mat_nodraw`) e registrá-los como `CTriMesh` na `CryPhysics`; (b) exportar stride de `48 bytes` (`pos3 + normal3 + uv2 + tangent4_RGBA8 + vcolor_RGBA8`).
   - **Terreno Completo (`terrain.cpp`, `terrain_load.cpp`, `terrain_sector.cpp`, `terrain_sector_render.cpp`, `terrain_hmap.cpp`, `terrain_water.cpp`, `detail_grass.cpp`)**:
     - *Avanço entregue no PR #1*: Remoção da malha global grossa sobreposta aos chunks `.h32` e extração das texturas de detalhe por `SurfaceType` (`leveldata.xml` -> `uTerrainDetail`).
     - *Lacuna restante*: [TerrainH32.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/TerrainH32.cpp#L65-L69) faz `raw[p + 2] & 0x1Fu` e **descarta os bits superiores de furo (`hole`)**, fechando entradas de cavernas, criptas e túneis em Poeta/Ishalgen/Eltnen/Morheim; além disso a transição entre superfícies adjacentes ainda não usa splatmap suave de 4 camadas.
     - *Ação requerida*: Ler o bit de `hole` do byte de flags do `.h32` omitindo a emissão dos 2 triângulos na célula furada (tanto na malha visual quanto no `CryPhysics`), e gerar um **splatmap/índice de `surfaceId` por célula (`R8Uint`)** via `Texture2DArray` na GPU.
   - **VisAreas e Portais Indoor (`VisAreas.cpp`, `VisAreaMan.cpp`, `BasicArea.cpp`, `cbuffer.cpp`)**:
     - *Lacuna atual*: `0%` implementado. Interiores de Sanctum, Pandaemonium, cavernas e instâncias não possuem culling por portal nem troca de iluminação ambiente indoor (`AmbColor` da `VisArea`), vazando luz solar externa dentro de salas fechadas.
     - *Ação requerida*: Portar/recompilar a estrutura leve de `CVisArea` + `CVisAreaManager` (carregando `visareas` de `leveldata.xml` / `mission_mission0.xml` / `indor.lst`) no WASM para determinar se a câmera está indoor/outdoor, filtrar chunks visíveis pelos portais 2D clipados na tela e ajustar `ambientColor`/`fog` da sala.
   - **Sistema Autêntico de Partículas `.prt` / `ParticleEffect` (`partman.cpp`, `ParticleEffect.cpp`, `ParticleEmitter.cpp`, `particle.cpp`, `partpolygon.cpp`, `CREBeam.cpp`, `CREPolyBlend.cpp`)**:
     - *Lacuna atual*: [VfxParticleSystem.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/js/scene/VfxParticleSystem.js) usa apenas heurísticas por nome (`fire`, `torch`, `portal`, `leaf`) com quads procedurais genéricos, sem ler os parâmetros reais de curva de cor, gravidade, turbulência, textura de sprite/flipbook, trail (`CREPolyBlend`) e feixes (`CREBeam`) das bibliotecas de partículas dos `.pak` (`Effects/`).
     - *Ação requerida*: Portar o leitor de descritores de efeito (`ParticleEffect` XML/binário em `Effects/*.pak`) no WASM e renderizar sprites/ribbons instanciados no WebGPU.
   - **Decals de Chão (`Decal.cpp`, `DecalManager.cpp` — `1.022` LOC)**:
     - *Lacuna atual*: Ausente — sem **anel de seleção no chão sob o alvo (`Target Selection Circle`)**, indicadores de AoE de bosses/skills, pegadas ou marcas de impacto.
     - *Ação requerida*: Portar projeção de decals sobre terreno/malhas estáticas (essencial para o círculo de target do Aion e telegraphs de AoE).
   - **Água, Oceano, Chuva e Boids (`terrain_water.cpp`, `WaterVolumes.cpp`, `CREOcean.cpp`, `rain.cpp`, `bflyes.cpp`)**:
     - *Lacuna atual*: Ausente — rios, lagos de Poeta/Verteron e cascatas não têm planos de `WaterVolume` com reflexão/refração Fresnel, nem chuva/neve climática ou borboletas/pássaros (`bflyes`).
   - **Parser de Shaders `.cfx` / `.ext` (`RenderDll/Common/Shaders/ShaderParse.cpp`, `ShaderTemplate.cpp`)**:
     - *Lacuna atual*: `ShaderVariantManager.js` faz regex simplificado em 5 modos (`ILLUM`, `WATER`, `SKIN_HAIR`, `GLOW`, `GLASS`).
     - *Ação requerida*: Extrair os parâmetros reais de `PublicParams` dos materiais (`materials.xml` / chunks `Mtl`: `AlphaBlend`, `SpecShininess`, `EnvMapAmount`, `BumpScale`, `FresnelBias`, `TexMod_Rotate/Oscillate/Scroll` UV animators!) no `AionXmlAion.cpp` + `CryStaticModelAion.cpp` e alimentar uber-shaders WGSL/GLSL fiéis aos templates `AION_Ch_*` e `AION_Bg_*`.

---

### 2.2 `CryAnimation.dll` (`5 / 77` compilados — **Gargalo Crítico**)

#### O que foi compilado hoje ([CMakeLists.txt](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/CMakeLists.txt#L263-L273))
Apenas 5 arquivos de deformação matemática de vértices:
- `CrySkinBase.cpp`, `CrySkinBuilder.cpp`, `CrySkinBuilderBase.cpp`, `CrySkinFull.cpp`, `CryVertexBinding.cpp` (`1.149` LOC).

#### Avanços do PR #2 vs. Gargalos Restantes em [CryAnimationAion.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/CryAnimationAion.cpp)
- **Já resolvido no PR #2 (`b28af59`)**: Expansão para `MAX_CHARACTER_SLOTS = 10` slots chaveados (`BODY`, `TORSO`, `GLOVE`, `SHOULDER`, `LEG`, `FOOT`, `HEAD`, `HAIR`, `FACE_DECO`, `WING`) preservando cabelo sem elmo, `RemapSlotLinksToSkeleton` reancorando `Hair_Root` em `Bip01 Head`, e mapeamento de arquétipos `.caf` Asmodian/Elyos com `_cafResolveCache` + `prewarm()` em `AnimationController.js`.
1. **Singleton Global Único (`static CryAnimationRuntime g_anim`)**: Ainda existe **um único esqueleto ativo no módulo WASM**. Se houver 1 jogador local + 15 jogadores remotos + 30 NPCs/monstros na tela, **apenas o jogador local usa `CryAnimationAion`**; NPCs e outros jogadores ainda são carregados como malhas estáticas sem instância de esqueleto própria!
2. **Apenas 1 controlador `.caf` descomprimido (`0x0829`)**: Muitos arquivos `.caf` de monstros, NPCs, asas e skills do Aion usam controladores comprimidos **TCB (`0x0826` — `ControllerTCB.cpp`)** e **Packed B-Spline (`0x0827` / `0x0828` — `ControllerPackedBSpline.cpp`, `BSplineOpen.cpp`, `BSplineKnots.cpp`)**. Hoje `CryAnimationAion.cpp` ignora completamente esses chunks!
3. **Zero Blending / Crossfading / Layering (`CryModEffAnimation.cpp`)**: Transições `IDLE -> RUN -> JUMP -> SKILL` cortam seco num único frame, e não é possível tocar ataque da cintura para cima enquanto corre da cintura para baixo (upper-body/lower-body bone masking).
4. **Zero `IBoneAttachment` (`CryCharInstance.cpp` Bone Attachments)**: É por isso que **as armas equipadas não aparecem nas mãos nem nas costas do personagem** tanto na Seleção de Personagem (`Aion0003.jpg` vs. `step_12.png`) quanto em combate! No Aion, armas, escudos e asas (`wing_bone`) são `.cgf`/`.chr` anexados à matriz world-space de ossos específicos (`weapon_r`, `weapon_l`, `back_weapon_r`, `wing`).
5. **Zero `.cga` Rigid Hierarchy Animation (`AnimObject.cpp`, `AnimObjectLoader.cpp` — `1.145` LOC)**: Portas de fortalezas, baús, catapultas, elevadores e objetos mecânicos do Aion são arquivos `.cga` animados por nós hierárquicos sem skinning.
6. **Zero Morph Targets (`CryGeomMorphTarget.cpp`, `CrySkinMorph.cpp`, `CrySkinMorphBuilder.cpp`, `CryModEffMorph.cpp`)**: Sliders faciais e expressões na Criação de Personagem dependem de morph targets (`CHUNKTYPE_BONEMESH` / `CHUNKTYPE_MORPHTARGET`).
7. **Zero `.cal` Animation Lists (`CryModelAnimationContainer.cpp`)**: O Aion mapeia nomes lógicos de animação (`idle01`, `run`, `atk01`, `cast_fire`) para caminhos `.caf` reais através do arquivo `.cal` irmão de cada `.chr`! Hoje `CryEngineWasmClient.js` tenta adivinhar nomes de `.caf` por regex.

#### Arquivos de `CryAnimation.dll` que DEVEM ser recompilados/integrados no WASM
- **Controladores matemáticos de curvas (100% portáveis, zero Win32)**:
  - `BSplineKnots.cpp`, `BSplineOpen.cpp`, `BSplineVec3dPacked.cpp`, `Controller.cpp`, `ControllerCryBone.cpp`, `ControllerPackedBSpline.cpp`, `ControllerTCB.cpp` (~`1.270` LOC).
- **Morph Targets (100% portáveis)**:
  - `CryGeomMorphTarget.cpp`, `CrySkinMorph.cpp`, `CrySkinMorphBuilder.cpp`, `CryModEffMorph.cpp`.
- **Arquitetura Multi-Instância (`AnimInstancePool` + GPU Skinning)**:
  - Substituir o singleton `g_anim` por um `std::unordered_map<uint32_t, CCharacterInstance>` (handles `animInstanceId` por jogador/NPC/monstro), adicionar parser `.cal`, blending de 2 camadas (base + upper-body action com crossfade de `150–250ms`), sockets de `BoneAttachment` (`GetBoneMatrix(handle, boneName)`) e **mover a multiplicação final dos vértices para Vertex Shader GPU Skinning** (enviando apenas a paleta `mat3x4[128]` de ossos por instância para um `GPUBuffer` de uniforms/storage, reduzindo em 10x o tráfego CPU->GPU com dezenas de entidades na tela!).

---

### 2.3 `CryPhysics.dll` (`33 / 34` compilados — **Ouro Escondido Já Dentro do `.wasm`!**)

#### Achado Forense Principal
Em [CMakeLists.txt](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/CMakeLists.txt#L218-L254), **33 dos 34 arquivos `.cpp` da `CryPhysics.dll` original (`27.569` de `27.577` linhas = `99,97%`!) já estão compilados dentro de `aion_cryengine.wasm`**, incluindo:
- `livingentity.cpp` (`CLivingEntity` — cápsula/cilindro físico oficial de jogador da CryEngine com gravidade, limite de inclinação de rampa, subida automática de degraus/escadas, deslizamento suave em paredes, salto, natação e colisão contra pisos móveis!);
- `trimesh.cpp` + `aabbtree.cpp` + `obbtree.cpp` (`CTriMesh` — malhas de triângulos arbitrárias com árvores BVH AABB/OBB!);
- `boxgeom.cpp` (caixas orientadas 3D com matriz de rotação completa `bx.Basis` e `bx.bOriented = 1`!);
- `physicalworld.cpp` (`CPhysicalWorld::TimeStep(dt)`).

#### Por que a física atual parece rudimentar apesar de 99,97% estar compilada?
Porque [CryPhysicsSceneAion.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/CryPhysicsSceneAion.cpp) **não usa nada disso**:
1. Na linha `237`, registra brushes como `bx.bOriented = 0` (AABB alinhada aos eixos globais — um muro ou ponte rotacionada a 45 graus gera uma caixa gigante quadrada que bloqueia o caminho vazio ao redor!).
2. Como [CryStaticModelAion.cpp:531](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/CryStaticModelAion.cpp#L531) faz `if (isCollisionNode(node)) continue;`, os proxies de colisão reais de Sanctum (escadarias, rampas curvas, pontes, guarda-corpos invisíveis `collision_wall`) nunca viram `IGeometry` `GEOM_TRIMESH`!
3. A movimentação do jogador em [AionScene.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/js/scene/AionScene.js) faz soma manual `x += dx` + raycast vertical simples em vez de enviar `pe_action_move` para uma entidade `PE_LIVING` e rodar `m_world->TimeStep(dt)` a `60 Hz` fixo!

#### Ação Direta (Alto Retorno / Baixo Risco)
Não é preciso recompilar nenhum arquivo novo de `CryPhysics.dll`! Basta expandir `CryStaticModelAion.cpp` + `CryPhysicsSceneAion.cpp` para:
1. Extrair os triângulos de colisão de cada `.cgf` e registrá-los via `geoman->CreatePrimitive(GEOM_TRIMESH, ...)` com `mesh_AABB | mesh_multicontact0` e rotação/escala reais da instância `brush.lst`;
2. Criar uma entidade `PE_LIVING` (`pe_player_dimensions` + `pe_player_dynamics` com `kInertia`, `gravity`, `nslope`, `sizeCollider`) para o jogador local e avançar `m_world->TimeStep(fixedDt)` no loop de frame.

---

### 2.4 `CryEntitySystem.dll` (`1 / 13` compilados)
- **Compilado**: Apenas `IDGenerator.cpp` (`98` LOC).
- **Omitidos Críticos**:
  1. `EntityCamera.cpp` (`365` LOC): Implementa o **braço elástico (spring-arm) com colisão esférica/raycast da câmera em 3ª pessoa** da CryEngine. Na captura `step_16_shot_1_in_world_1280x800.png`, a câmera entra dentro de uma coluna de mármore de Sanctum cobrindo 40% da tela porque `AionScene.js` posiciona a câmera em coordenadas esféricas puras sem lançar `RayWorldIntersection` do pivô da cabeça do personagem até a câmera!
  2. `BasicArea` / `XArea` (triggers espaciais de subzona, música ambiente e som reverb lidos de `mission_mission0.xml` `<Shape>` / `<Area>`): Necessários para disparar `subzone_name_dialog` ("Exalted Path", "Protector's Hall") e trocar a trilha sonora dinamicamente ao caminhar pelo mapa.
  3. `LipSync.cpp` (`750` LOC): Sincronia labial simples de NPCs durante diálogos falados.

---

### 2.5 `CryMovie.dll` (`0 / 29` compilados)
- **Estado atual**: `0%` compilado. Apenas vídeos pré-renderizados `.bik` (transcodificados para `.mp4` em `/api/byoc/video`) têm suporte de endpoint.
- **Evidência Forense Ghidra (`ev_898089f42e634d3b0d2ed74131853a57edf0420d08084c212badfac084d998de`)**: `CryMovie.dll` nativa contém `CMovieSystem` (`Movie.cpp`, `796` LOC), `CAnimSequence` (`420` LOC), `CAnimCameraNode` (`179` LOC), `AionMovieTracks.cpp` (`50` LOC), `CharacterTrack.cpp` (`83` LOC), `SoundTrack.cpp` (`66` LOC), `MusicTrack.cpp` (`69` LOC) e `EventTrack.cpp` (`55` LOC).
- **Por que faz falta para 100% Web**: Cutscenes in-engine do Aion (introdução de criação em Poeta/Ishalgen, ascensão a Daeva, chegada a Sanctum/Pandaemonium, aberturas de bosses de dungeons acionadas por `SM_PLAY_MOVIE` com `isCutsceneEngine`) são sequências XML de curvas spline de câmera + animações de entidades lidas pelo `CryMovie`, e ao terminar exigem que o cliente envie `CM_PLAY_MOVIE_END` (`0x0051` / wire `0x0123`) para destravar o personagem no servidor!
- **Método de Portabilidade**: Os `23` arquivos `.cpp` da raiz de `CryMovie.dll` somam apenas **`4.417` LOC** e são C++ matemático puro (splines + dispatch de callbacks para câmera/som/animação) — podem ser compilados no `engine-wasm` ou portados diretamente sobre o leitor XML existente (`AionXmlAion.cpp`), dispensando o `Expat` legado (`9.342` LOC).

---

### 2.6 `CryFont.dll` (`17 / 145` compilados)
- **Estado atual**: Os 17 módulos C amalgamados do FreeType 2 já compilam tudo que é necessário do rasterizador de fontes (os outros `116` arquivos `.c` não compilados dentro de `FreeType2/src/` são submódulos individuais que o FreeType 2 já inclui via `#include` nos arquivos amalgamados `ftbase.c`, `truetype.c`, `sfnt.c`, `smooth.c` — portanto **não devem** ser adicionados ao CMake para não causar símbolos duplicados!).
- **O que realmente faltou (`0 / 12` arquivos C++ na raiz de `CryFont.dll`, `4.055` LOC)**: `GlyphCache.cpp` (`392` LOC) e `FontTexture.cpp` (`486` LOC). Hoje [CryFontAion.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/CryFontAion.cpp) aloca um buffer RGBA novo e rasteriza cada nameplate/dano flutuante letra por letra a cada mudança. Implementar um **Atlas Dinâmico de Glifos `1024x1024` (ou SDF/RGBA8) compartilhado na GPU** elimina centenas de uploads de texturas pequenas para nameplates de NPCs, títulos de legião e números de dano flutuante (Scrolling Combat Text).

---

### 2.7 `CrySoundSystem.dll` (`0 / 14` compilados) e `CryInput.dll` (`0 / 10` compilados)
- **`CrySoundSystem.dll`**: `SoundSystem.cpp` e `FmodExBridge.cpp` dependem de FMOD Ex nativo Win64 (`fmodex64.dll`), logo **não devem** ser compilados para WASM (o `WebAudioSoundBridge.js` com `PannerNode` HRTF/3D já substitui o FMOD com vantagem). **Porém**, a lógica de máquina de estados de **`MusicSystem.cpp` (`1.775` LOC) + `MusicPattern.cpp`** (que lê `Sounds/Music/*.xml` para alternar suavemente entre `Theme` de zona pacífica, `Mood` de exploração, `Mood` de combate e stingers de vitória/morte) deve ser portada para o subsistema de áudio! Além disso, sons `.wav` ADPCM dentro de `.pak` exigem portar `ADPCMDecoder.cpp` (`558` LOC) no WASM caso o `decodeAudioData` do navegador rejeite blocos IMA-ADPCM específicos.
- **`CryInput.dll`**: Não recompilar DirectInput8 (`XKeyboard.cpp`/`XMouse.cpp`). Em vez disso, substituir a máscara hardcoded de 11 bits de `CryInputAion.cpp` por um **`ActionMapManager` completo** compatível com `ActionPresetTable` / `system.cfg` (suportando combinações `Alt+`, `Ctrl+`, `Shift+`, `Tab` target cycling, `F1..F8` party select, `1..=` quickbars 1–4, auto-run `NumLock`, autorun/walk toggle e Gamepad API).

---

### 2.8 `CryScriptSystem.dll` (`26 / 36` compilados) e `CrySystem.dll` (`9 / 90` compilados)
- **Lua 4.1 (`CryScriptSystem`)**: A VM C (`26` arquivos) já está dentro do `.wasm`. Caso alguma entidade de mapa (`mission_mission0.xml`) dependa de scripts `.lua` locais de ambiente/efeitos, `ScriptObject.cpp` (`1.481` LOC), `ScriptSystem.cpp` (`1.867` LOC) e `LuaCryPakIO.cpp` (`145` LOC) podem ser ligados ao `CWebCryPak`.
- **`CrySystem.dll`**: `WebSystemPal.cpp` e `AionXmlAion.cpp` já cumprem com excelência o papel de `CryPak.cpp` e `XML/`. Dos arquivos em `Crysystem.dll/ncsoft/`, vale portar a regra de distância/orçamento de **`CharacterLODManager.cpp` (`82` LOC)** (essencial em cidades cheias como Sanctum com 100+ jogadores visíveis, trocando malhas distantes para LOD simplificado / silhueta).

---

### 2.9 `Game.dll (INCOMPLETO - 3%)` (`0 / 40` compilados) e `Version.dll` (`0 / 10` compilados)
- **`Game.dll`**: O binário nativo `Game.dll` tem **`31,7 MB`**, enquanto a pasta `Código Fonte - Game.dll (INCOMPLETO - 3%)` possui `14.907` LOC reconstruídas (`CombatMath.cpp`, `SkillGraph.cpp`, `Items.cpp`, `Player.cpp`, `CPathFileReader.cpp`, `FlyPathTable.cpp`, `GameTablesExt.cpp`, `GameDialogsExt.cpp`). Embora não seja um DLL drop-in compilável sozinho, **esses 40 arquivos contêm ouro documental**: estruturas de tabelas XML, leitor de caminhos de voo (`CPathFileReader.cpp`, `182` LOC — usado no teleporte de Windstream e Flight Paths!), grafo de chains de skills (`SkillGraph.cpp`) e lógica de diálogos (`GameDialogsExt.cpp`). Devem ser portados/integrados diretamente na camada de Gameplay WASM/JS (detalhada no Volume [07_AUDITORIA_GAMEPLAY_UI_XML_E_SCRIPTDLL64.md](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/DOC/07_AUDITORIA_GAMEPLAY_UI_XML_E_SCRIPTDLL64.md)).
- **`Version.dll`**: Contém hooks x64 em assembly (`asmfix64.asm`) específicos para desbloquear no binário fechado `Game.dll` do cliente Windows 4 recursos do Classic 5.0: **Multi-Server Select**, **Quna Shop**, **Siel's Aura** e **Global Trade Broker**. Na Web, não há binário fechado para fazer hook: basta suportar nativamente esses pacotes e diálogos XML em `AionNetAion.cpp` + `CryUiRenderer.js`!

---

## 3. Quadro Resumo de Decisão de Engenharia (O Que Incluir na Recompilação vs. Web PAL)

| Componente | Método Correto para 100% Web | Arquivos-Fonte de `Códigos bin64` para Incluir ou Portar |
| :--- | :---: | :--- |
| **Colisão `CTriMesh` + `PE_LIVING` + `TimeStep`** | **Ligar C++ já compilado no `.wasm`** | Já compilado em `libcryphysics_wasm.a` (`livingentity.cpp`, `trimesh.cpp`, `physicalworld.cpp`); atualizar `CryStaticModelAion.cpp` + `CryPhysicsSceneAion.cpp`. |
| **Controladores `.caf` TCB/BSpline + Morphs** | **Recompilar C++ no `.wasm`** | `ControllerTCB.cpp`, `ControllerPackedBSpline.cpp`, `BSplineKnots.cpp`, `BSplineOpen.cpp`, `CryGeomMorphTarget.cpp`, `CrySkinMorph*.cpp`. |
| **Pool Multi-Entidade de Animação + `.cal` + `.cga` + BoneAttachments** | **Expandir C++ WASM + GPU Skinning WGSL** | Baseado em `CryCharInstance.cpp`, `CryModEffAnimation.cpp`, `AnimObject.cpp`, `AnimObjectLoader.cpp` + Vertex Shader Skinning na RAL. |
| **Tangentes CGF + Vertex Colors + Furos `.h32`** | **Expandir C++ no `.wasm`** | Baseado em `Meshidx.cpp`, `StatObjLoad.cpp` e `terrain_load.cpp` dentro de `CryStaticModelAion.cpp` e `TerrainH32.cpp`. |
| **VisAreas / Portais Indoor** | **Portar C++ leve no `.wasm`** | Baseado em `VisAreas.cpp`, `VisAreaMan.cpp`, `BasicArea.cpp`. |
| **Sequenciador de Cutscenes (`CryMovie`)** | **Recompilar/Portar C++ no `.wasm`** | Raiz de `CryMovie.dll` (`Movie.cpp`, `AnimSequence.cpp`, `AnimCameraNode.cpp`, `AionMovieTracks.cpp`, `*Track.cpp` — `4.417` LOC). |
| **Caminhos de Voo (`FlyPath` / `Windstream`)** | **Portar C++ no `.wasm`** | `Game.dll/path/CPathFileReader.cpp`, `PathSector.cpp`, `FlyPathTable.cpp`. |
| **Atlas de Glifos GPU (`CryFont`)** | **Expandir C++ WASM + Textura Dinâmica RAL** | Baseado em `GlyphCache.cpp` e `FontTexture.cpp` sobre `CryFontAion.cpp`. |
| **Música Dinâmica (`MusicSystem`) + ADPCM** | **Recompilar ADPCM C++ + Portar MusicSystem JS** | `ADPCMDecoder.cpp` no WASM + máquina de estados `MusicSystem.cpp` em `WebAudioSoundBridge.js`. |
| **Shaders AION (`Ch_Skin`, `Ch_Hair`, `Armor`, CSM Shadows, Water)** | **Implementar Nativo em WGSL / GLSL 3.00 ES** | Referenciar templates de `ShaderComponents.cpp` / `D3DShaders.cpp`, executando 100% na GPU via `WebGPUBackend` / `WebGL2Backend`. |
