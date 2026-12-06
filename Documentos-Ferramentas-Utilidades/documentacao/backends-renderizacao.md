# Backends de Renderização WebGPU, WebGL 2.0, DDS e Física — AION WEB ENGINE

Versão em inglês: [English version](./backends-renderizacao.en.md)

> [!IMPORTANT]
> Não há fallback legado WebGL 1 em nenhuma parte da engine (`WebGL1Backend.js` permanece permanentemente removido). Todos os renders são executados exclusivamente na GPU local do navegador via **WebGPU** (prioritário) ou **WebGL 2.0** (fallback automático).

---

## 1. Camada de Abstração de Renderização (RAL)

A camada gráfica está modularizada em [`frontend/js/ral/`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/js/ral/) com fachadas `WebGPUBackend.js` e `WebGL2Backend.js`, fontes de shaders desacoplados (`shaders/WebGPUShaders.js` e `shaders/WebGL2Shaders.js`), gestão de pipelines (`webgpu/WebGPUPipelines.js`) e alocadores de recursos/VRAM (`webgpu/WebGPUResources.js` e `webgl2/WebGL2Resources.js`).

| Capacidade Gráfica | Implementação WebGPU (`WebGPUBackend.js`) | Implementação WebGL 2.0 (`WebGL2Backend.js`) |
| :--- | :--- | :--- |
| **Projeção e Picking (`Math3D.js`)** | Matriz perspectiva NDC `[0, 1]` + `unprojectRay` polimórfico | Matriz perspectiva NDC `[-1, 1]` + `unprojectRay` polimórfico |
| **Mipmaps BCn Nativos (`DdsDecoder.cpp`)** | `bc1`–`bc5` (`EXT` nativa WebGPU) com cadeia `0..mipCount-1` | `WEBGL_compressed_texture_s3tc` + `EXT_texture_compression_rgtc` (`ATI1`/`ATI2` `3Dc`) |
| **Cubemaps IBL e Water** | `texture_cube<f32>` + shader `AION_Bg_Water` com Fresnel e onda | `TEXTURE_CUBE_MAP` + reflexão de ambiente metálico e água Fresnel |
| **Layout de Vértices Estáticos** | Stride `48B` (`pos3`, `normal3`, `uv2`, `tangent snorm16x4`, `vcolor rgba8`) | Atributos equivalentes `48B` + normal mapping com reconstrução `N.z` |
| **GPU Vertex Skinning** | Layout `64B` com paleta `mat3x4[128]` via uniform/storage offset dinâmico e neutralização de `vcolor` escuro | Textura de paleta `RGBA32F` amostrada por índice de osso por vértice e neutralização de `vcolor` |
| **Sombras (CSM)** | 2 cascatas `2048x2048` (`PCF 3x3`, snapping por texel em `ShadowCascadeHelper.js`) | Shadow sampler `2048x2048` x 2 cascatas com pass sombreado `vs_shadow_skinned_64` |
| **Pós-Processamento HDR** | Target `rgba16float` MSAA 4x + **Dual-Kawase Bloom** + ACES Tone Mapping | Render target HDR `RGBA16F` + passes Bloom multi-nível + ACES Tone Mapping |
| **Texto Flutuante de Combate (SCT)** | Atlas dinâmico FreeType `1024x1024` (`CryFontAion.cpp`) instanciado (`CombatTextManager.js`) | Batch instanciado sobre atlas dinâmico compartilhado em GPU |
| **Decals no Terreno** | Projeção geométrica orientada sobre `.h32` (`DecalManager.js` — anel target/AoE) | Projeção geométrica compatível sobre chunks do terreno |

---

## 2. Materiais AION, Tinting e Governança de VRAM

- **Sub-materiais `MTL_MULTI` (`0x0747`) e `twoSided`:** Achamento global de folhas em [`CryStaticModelAion.cpp`](../../Código%20Fonte%20-%20Aion%20Web%20Port/engine/src/graphics/CryStaticModelAion.cpp), filtragem de proxies `NoDraw`/`col` na malha visual com extração separada de triângulos físicos e suporte `cullBackPipeline` em folhagens/armaduras.
- **Tinting `<diffuse>_mask.dds` Bilateral:** Cor de pele (`skinRGB` Half-Lambert SSS), cabelo (`hairRGB` Kajiya-Kay anisotrópico) e tintura de equipamentos (`dyeColor`) aplicados para o jogador local e personagens remotos (`SM_PLAYER_INFO`).
- **Terreno `.h32` + `<VisArea>`/`<Portal>`:** Splatting por `SurfaceTypes` em `Texture2DArray`, supressão autêntica de furos de caverna (`STYPE_HOLE = 0x3Fu`) no renderizador e na física, e transição de iluminação indoor em recintos `<VisArea>`.
- **Evicção LRU de VRAM (`WorldStreamingManager.js`):** Contagem de referências (`refCount` em `geomCache` e `_texRefMap`) e descarte automático via `backend.deleteBuffer()` / `deleteTexture()` para evitar crescimento ilimitado de memória de GPU em longas sessões.

---

## 3. Física Autêntica (`CryPhysics` -> `libcryphysics_wasm.a`)

Dos `34` arquivos da `CryPhysics.dll` nativa, `33` (`27.569` linhas = `99,97%`) estão compilados e ativos no runtime:
- `PE_LIVING` (`CLivingEntity`) em `CPhysicalWorld::TimeStep` a `60 Hz` para o jogador local (gravidade, rampa, escadas, salto e voo/glide).
- `GEOM_TRIMESH` (`CTriMesh` com BVH AABB/OBB) e caixas orientadas (`bx.bOriented = 1`) para pontes, escadarias, paredes e rochas sem distorção angular.
- Câmera `EntityCamera` com raycast `RayWorldIntersection` (spring-arm) impedindo travessia de paredes ou chão.
