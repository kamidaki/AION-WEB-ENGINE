# Backends de Renderizacao: WebGPU Principal e WebGL2 Compatibilidade

## 1. Decisao Estrategica sobre os Renderizadores Originais

Nos fontes reconstruidos em `Códigos bin64\Código Fonte - Cry3DEngine.dll\RenderDll\`, existem tres caminhos principais:

1. **`XRenderD3D9` (`d3d9.dll` + `d3dx9_38.dll`)**: Nao portavel para WebAssembly/Browser (APIs Win32 e shaders HLSL/DXBC legados).
2. **`XRenderOGL`**: Embora use OpenGL, e codigo de ~2002-2004 altamente dependente de OpenGL 1.x fixed-function (`glBegin`, matrix stacks), `wgl*` (Windows), parser NVIDIA proprietario (`NVParse` para GeForce3/FX register combiners) e runtime antigo da NVIDIA `Cg`. Portar `XRenderOGL` diretamente exigiria emular OpenGL antigo sobre WebGL2 — nao funcionaria em WebGPU e geraria enorme overhead e incompatibilidades de shader.
3. **`RenderDll\Common` + `XRenderNULL`**: `Common/` contem carregamento de texturas DDS/TGA/JPG (`DDSImage.cpp`), gerenciador de `CLeafBuffer`, formatos de vertice CryEngine (`VERTEX_FORMAT_P3F_COL4UB_TEX2F`, normais, UVs) e estruturacao de shaders; `XRenderNULL/` (`2.4k LOC`) demonstra a implementacao minima limpa da interface virtual `CRenderer` de `IRenderer.h`.

**Conclusao:** O backend grafico alvo combina **`RenderDll\Common` (preparacao de dados/CGF/DDS em C++ WASM)** com um novo adaptador **`CRendererWebGPU` / `RALBridge`** conectado diretamente ao **`WebGPUBackend.js`** (primario) e **`WebGL2Backend.js`** (fallback).

> [!IMPORTANT]
> **Diretriz Arquitetural Inegociavel:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`. Toda a cena 3D e UI e processada e rasterizada localmente pela GPU do navegador.

---

## 2. Estado Atual do RAL no Navegador (`public/js/ral/`)

Ambos os backends JS herdam `IRenderBackend` em [RAL.js](../public/js/ral/RAL.js):

- **[RAL.js](../public/js/ral/RAL.js)** (`IMPLEMENTADO`): implementa `createRawTexture({ width, height, bcFormat, bcBytesPerRow, bcData, rgbaData, mipChain })` compartilhado para upload direto de blocos DDS `bc1-rgba-unorm`/`bc2-rgba-unorm`/`bc3-rgba-unorm` (WebGPU `queue.writeTexture`) e `WEBGL_compressed_texture_s3tc` (`compressedTexImage2D` no WebGL2) com fallback `rgba8unorm`/`RGBA8` decodificado em WASM e cadeias de mipmaps RGBA para texturas de personagens.
- **[ShaderVariantManager.js](../public/js/ral/ShaderVariantManager.js)** (`IMPLEMENTADO`): classifica tecnicas de material e flags de renderizacao da CryEngine, controla o conjunto ativo de variantes em GPU e sincroniza invalidacao de cache contra `sc_renew.dat` (`sc:13`).
- **[WebGPUBackend.js](../public/js/ral/WebGPUBackend.js)** (`IMPLEMENTADO` em pipeline PBR 5-mapas + tinting `<diffuse>_mask.dds` + detalhe de terreno `SurfaceType` + GPU instancing + BC/RGBA8 + buffers dinamicos + billboards/VFX + rastreamento VRAM): remove o teto anterior de `MAX_DRAWS_PER_FRAME = 256` (`INITIAL_DRAW_CAPACITY = 2048` com crescimento dinamico), adota layout de 2 grupos (`@group(0)` uniform buffer com stride `512 B` transportando `uTime`, `uShaderMode`, cores `skinRGB`/`hairRGB`/`dyeColor` e ate 4 luzes pontuais dinamicas + `@group(1)` bind groups cacheados de material), pipelines dedicados com e sem backface culling (`cullBackPipeline` respeitando `twoSided` em `0x0747`), renderiza malhas estaticas `.cgf` (com resolucao global de sub-materiais folha `MTL_MULTI` e descarte `NoDraw`) e terreno `.h32` (camadas de detalhe por `SurfaceId` `DetailTexture`) com `submeshRange` e shader `@vertex fn vs_instanced` (`drawMeshInstanced`, `stepMode: 'instance'`), billboards RGBA8 rasterizados por FreeType 2, particulas instanciadas de [VfxParticleSystem.js](../public/js/scene/VfxParticleSystem.js) e malhas esqueleticas de 10 slots via `updateBuffer` (`dynamic: true`, `COPY_DST`) com bindings `t_diffuse`, `t_normal` (`_ddn`), `t_specular` (`_sp`), `t_emissive` (`_illum`) e `t_tintmask` (`_mask`), suporte a transparencia `OpacityShiftLayer`, liberacao e contabilizacao ao vivo de recursos (`geometryBytes`, `textureBytes`, `uniformBufferBytes`, `activeBuffers`, `activeTextures`, `deleteBuffer`, `deleteTexture`) integrados a [VisibilityCuller.js](../public/js/scene/VisibilityCuller.js) e [WorldStreamingManager.js](../public/js/scene/WorldStreamingManager.js).
- **[WebGL2Backend.js](../public/js/ral/WebGL2Backend.js)** (`IMPLEMENTADO` em pipeline PBR 5-mapas + tinting `_mask` + detalhe de terreno + GPU instancing + S3TC/RGBA8 + `DYNAMIC_DRAW` + billboards/VFX + paridade de luzes/VRAM): paridade em GLSL `#version 300 es` com `VS_INSTANCED_GLSL` (`vertexAttribDivisor` + `drawElementsInstanced` / `drawMeshInstanced`), `uTime`, `uShaderMode`, `uTintSkin`/`uTintHair`/`uTintDye`, `uTerrainDetail`, 4 luzes pontuais dinamicas, backface culling condicional (`gl.CULL_FACE` quando `!twoSided`), `submeshRange`, contadores e descarte de buffers/texturas (`deleteBuffer`, `deleteTexture`), `OpacityShiftLayer`, unidades de textura para difusa, normal, especular, emissiva e mascara de tinting, `updateBuffer` (`gl.DYNAMIC_DRAW` + `bufferSubData`), `dFdx`/`dFdy` cotangent normal mapping, `extS3tc` e `EXT_texture_filter_anisotropic`. `_initBackend()` em `AionScene.js` substitui o `<canvas>` na reinicializacao para evitar travamento de contexto entre WebGPU e WebGL2 (`?renderer=webgl2` suportado).

---

## 3. Pipeline de Integracao CryEngine WASM -> WebGPU / WebGL2

### Etapa Imediata (Prova de Conceito Real)

1. **Decodificacao Nativa em C++ WASM:**
   - Modulo C++ le `.pak` -> extrai `.cgf` via `CryStaticModel`/`CGeom` adaptado (aceitando `NCAion` e versao `0x0750`) -> converte vertices `(x, y, z) CryEngine -> (x, z, -y)` + normais + UVs para layout interleaved `float32[8]` (`32 bytes/vert`) em memoria linear WASM.
   - Modulo C++ le `.dds` -> analisa `DDS_HEADER` (largura, altura, mips, `FOURCC` `DXT1`/`DXT3`/`DXT5` ou `RGBA8`):
     - Se navegador/WebGPU suportar `texture-compression-bc` (ou WebGL2 `WEBGL_compressed_texture_s3tc`): copia blocos DXT diretamente via `queue.writeTexture` / `compressedTexImage2D` com **zero decodificacao CPU**.
     - Fallback universal em dispositivos sem S3TC/BC (ex.: mobile sem extensao): decodificador C++ DXT1/DXT3/DXT5 -> RGBA8 dentro do WASM, enviando `Uint8Array` RGBA8 ao `WebGPUBackend`/`WebGL2Backend`.

### Evolucao Completa (`CRenderer` Completo)

2. **Ponte `CWebGPURenderer : public CRenderer` (`RenderDll\XRenderWebGPU`):**
   - Implementa `CreateBuffer`, `UpdateBuffer`, `CreateIndexBuffer`, `EF_LoadTexture`, `DrawBuffer`, `BeginFrame`, `Update`.
   - Submete batches compactos de renderizacao por comando tipado em memoria compartilhada JS/WASM (ou via `<webgpu/webgpu.h>` nativo do Emscripten `emdawnwebgpu`), eliminando roundtrips por triangulo.
3. **Substituicao dos Shaders `.cgps` / `.cfx`:**
   - Como o cache em `Shaders/Cache/CGPShaders/` e exclusivo D3D9 Shader Model 2/3, os materiais de AION mapeiam parametrizacoes (diffuse, specular `_sp.dds`, emissive `_illum.dds`, normal `_ddn.dds`, alpha test/mask) para familias de pipelines WGSL/GLSL equivalentes.
