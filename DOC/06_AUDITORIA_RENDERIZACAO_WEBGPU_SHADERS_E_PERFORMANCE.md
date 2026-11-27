# 06 — Diagnóstico Profundo de Renderização WebGPU/WebGL2, Shaders AION, DDS, Terreno e VRAM

Este volume documenta o estado atualizado da camada gráfica ([DdsDecoder.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/DdsDecoder.cpp), [CryStaticModelAion.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/CryStaticModelAion.cpp), [TerrainH32.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/TerrainH32.cpp), [WebGPUBackend.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/js/ral/WebGPUBackend.js), [WebGL2Backend.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/js/ral/WebGL2Backend.js), [ShaderVariantManager.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/js/ral/ShaderVariantManager.js) e [WorldStreamingManager.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/js/scene/WorldStreamingManager.js)) após as entregas do **PR #1 (`7d15a24`)** e **PR #2 (`b28af59` / `cf1e718`)**, e especifica as implementações restantes para atingir 100% de fidelidade visual no navegador (`"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`).

---

## 1. Pipeline de Texturas DDS (`DdsDecoder.cpp` -> GPU)

### 1.1 Estado Pós-PR #2 vs. Problemas Críticos Restantes em Texturas de Mundo
- **Já entregue no PR #2**: Geração de cadeia de mipmaps RGBA em CPU para texturas de personagens, reduzindo serrilhado em rostos, cabelos e armaduras a média distância.
1. **Texturas BCn de Mundo/Arquitetura Limitadas ao Mip Level 0 (`mipLevelCount: 1`)**:
   - Em [DdsDecoder.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/DdsDecoder.cpp), `out.compressedLevel0` ainda copia apenas o primeiro nível (`topBytes`) das texturas BC1/BC2/BC3 do cenário, ignorando a cadeia de mipmaps nativa já pré-filtrada dentro dos `.dds` de cidades e terrenos!
   - **Impacto Visual**: Causa o efeito Moiré/cintilação (shimmering) nos pisos de ladrilhos de Sanctum (`step_16`) e folhagens distantes.
2. **Descompressão RGBA8 Dupla Desnecessária em CPU**:
   - Em `DdsDecoder.cpp:140–198`, **toda** textura `BC1`/`BC2`/`BC3`/`BC4` é descomprimida em CPU para `out.rgba8Level0` (`width * height * 4` bytes) mesmo quando o navegador desktop possui `texture-compression-bc` ativo! Uma textura `2048x2048` DXT5 (`4 MB`) aloca inutilmente mais `16 MB` no heap WASM a cada decode.
3. **Formatos DDS do Aion Não Suportados**:
   - **`BC5` / `ATI2` (`FourCC = 'ATI2'` / `'BC5U'`)**: Utilizado em normal maps de alta precisão (armaduras de chefe e rostos no Classic 5.0).
   - **Cubemaps (`dwCaps2 & DDSCAPS2_CUBEMAP = 0x200`, 6 faces `PositiveX..NegativeZ`)**: Utilizados nos reflexos metálicos de espadas/placas (`AION_Ch_Armor` / `EnvCubeMap`) e skyboxes cúbicos.
   - **Formatos não-comprimidos compactos (`R5G6B5`, `A1R5G5B5`, `A4R4G4B4`, `L8`, `A8L8`, `A8`)**: Utilizados em máscaras de tintura, fontes bitmap, mapas de brilho e texturas de partículas antigas.

### 1.2 Especificação da Correção Definitiva em `DdsDecoder.cpp` + `WebGPUBackend.js`
- Adicionar parâmetro `bool wantRgbaFallback` em `aion_dds_decode_entry(vpath, wantRgbaFallback)`: quando `WebGPUBackend.capabilities.textureCompressionBC === true`, passar `false` para **zero descompressão em CPU** (exceto para sprites de UI 2D que precisem de `<canvas>`).
- Exportar o buffer contíguo de **todos os mipmaps válidos** (respeitando alinhamento WebGPU `bytesPerRow` múltiplo de `256` ou fazendo loop por nível `mip = 0..validMips-1`; nota: no WebGPU com BCn, dimensões de `createTexture` devem ser múltiplas de `4`, truncando `mipLevelCount` no último nível onde `mipW >= 4 && mipH >= 4`!).
- Suportar `FourCC == 'ATI2'` -> `bc5-rg-unorm` (reconstruindo `N.z = sqrt(saturate(1.0 - dot(N.xy, N.xy)))` no fragment shader!) e `DDSCAPS2_CUBEMAP` -> `dimension: '2d', depthOrArrayLayers: 6` (`texture_cube<f32>`).

---

## 2. Formato de Vértice CGF e Skinning na GPU

### 2.1 Expansão do Stride de Vértice Estático (`32B` -> `48B`) e Animado (`64B`)
Hoje [CryStaticModelAion.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/CryStaticModelAion.cpp) emite apenas `32 bytes` (`pos: vec3f`, `normal: vec3f`, `uv: vec2f`). Para paridade completa com a CryEngine:

| Offset | Atributo | Formato GPU | Finalidade no Aion Classic |
| :-: | :--- | :--- | :--- |
| `0` | `position` | `float32x3` (`12B`) | Posição local em metros |
| `12` | `normal` | `float32x3` (`12B`) | Normal suavizada por grupo de smoothing |
| `24` | `uv` | `float32x2` (`8B`) | Coordenadas de textura primárias |
| `32` | `tangent` | `snorm8x4` ou `float32x2+handedness` (`8B`) | Base TBN exata sem costuras de `dpdx/dpdy` em rostos/armaduras espelhadas |
| `40` | `color` | `unorm8x4` (`4B`) | Vertex color + Vertex alpha (blending de bordas, AO assado em brushes e peso de vento em folhas!) |
| `44` | `auxFlags` | `uint8x4` (`4B`) | `surfaceId` (terreno) / `subMatId` |

Para malhas esqueléticas (`.chr` / partes de PC, NPCs e monstros), adicionar `joints: uint8x4` + `weights: unorm8x4` (`+8B` -> `56B` ou `64B` alinhado) para **GPU Vertex Skinning**, enviando por frame apenas o array compacto de matrizes ósseas `mat3x4<f32>` (`48 bytes * numBones`) para um `GPUBuffer` `STORAGE`, permitindo **100+ personagens e monstros animados simultaneamente a 120 FPS**!

---

## 3. Shaders Autênticos AION (`WGSL` & `GLSL 3.00 ES`)

A auditoria RTTI de `XRenderD3D9.dll` e dos arquivos `materials.xml` revelou famílias específicas de shaders do Aion. O **PR #2 (`b28af59` / `cf1e718`)** já entregou o **tinting por pixel via `<diffuse>_mask.dds` (`binding 9` `t_tintmask` em WGSL e sampler dedicado em GLSL)** aplicando `skinRGB`, `hairRGB` e `dyeColor` nos backends WebGPU e WebGL2, além de **`cullBackPipeline`** respeitando `twoSided` (`0x0747`). Os refinamentos de iluminação física restantes por família são:

### 3.1 `AION_Ch_Skin` & `AION_Ch_Face` (Pele e Rosto)
- **Já implementado (`PR #2`)**: Multiplicação da máscara `<diffuse>_mask.dds` por `skinRGB` para personagens da conta (`SM_CHARACTER_LIST`).
- **Refinamento restante**:
  1. Estender a mesma aparência para entidades remotas (`SM_PLAYER_INFO`);
  2. Aplicar **Half-Lambert Subsurface Scattering** (`wrap = clamp(dot(N, L) * 0.5 + 0.5, 0.0, 1.0)` com leve tintura quente avermelhada `vec3(1.06, 0.90, 0.86)` na penumbra) + rim light suave de contraluz.

### 3.2 `AION_Ch_Hair` (Cabelo Anisotrópico Kajiya-Kay)
- **Já implementado (`PR #2`)**: Tinting por `hairRGB` e rebasing hierárquico `Hair_Root -> Bip01 Head`.
- **Refinamento restante**: Substituir o especular Blinn-Phong esférico pelo **reflexo anisotrópico deslocado ao longo da tangente do fio (Kajiya-Kay)** com dois lóbulos (primário branco suave + secundário colorido com `uHairColor`).

### 3.3 `AION_Ch_Armor` / `AION_Ch_Weapon` (Tintura `dyeColor` Implementada + Reflexo Cubemap & Brilho +10/+15)
- **Já implementado (`PR #2`)**: Regiões mascaradas de itens tingíveis recebem `dyeColor` em GPU.
- **Refinamento restante**:
  - Partes metálicas (`specularMap.a` ou `EnvMapAmount`) amostram um `texture_cube<f32>` de ambiente modulado por Fresnel (`F0 = mix(0.04, baseColor, metallic)`).
  - Armas encantadas adicionam scroll UV dupla camada no mapa de glow (`TexMod_Scroll`) + emissores `CBindParticleBoneManager`.

### 3.4 Cascaded Shadow Maps (CSM 2 Cascatas) + Contact Shadows + HDR Bloom
1. **CSM 2 Cascatas (`2048x2048` `depth32float` array layer `0..1`)**:
   - Cascata 0 (`0m..28m` ao redor do jogador): alta definição para sombras nítidas do personagem, armas, NPCs e colunas próximas;
   - Cascata 1 (`28m..160m`): sombras de edifícios, pontes, estátuas e árvores no horizonte;
   - Filtro **PCF 3x3 Poisson Disk** com slope-scaled depth bias (`depthBiasSlopeScale: 1.75`) para zero shadow acne.
2. **Render Target Offscreen `rgba16float` + MSAA 4x + Dual-Kawase Bloom**:
   - Renderizar a cena 3D em textura `rgba16float` com `sampleCount: 4` (resolvendo para `resolveTarget` single-sample), extrair pixels com luminância `> 1.15` em 4 passes de downsample/upsample (`CREGlare`) e aplicar ACES Tone Mapping + sRGB no passe final de composição.
3. **Backface Culling Real (`IMPLEMENTADO no PR #2`)**:
   - `CryStaticModelAion.cpp` decodifica a flag `twoSided` do chunk `0x0747` e `WebGPUBackend.js` / `WebGL2Backend.js` despacham malhas opacas de face única pelo `cullBackPipeline` (`cullMode: 'back'` / `gl.CULL_FACE`), mantendo dupla face apenas onde o material exige (`twoSided == true`).

---

## 4. Terreno (`.h32`), `VisAreas` Indoor e Governança Estrita de VRAM

1. **Furos de Cavernas e Evolução do Terrain Splatting (`TerrainH32.cpp`)**:
   - **Já implementado (`PR #1`)**: Remoção da sobreposição entre malha global grossa e tiles ativos do `.h32`, mais amostragem de `DetailTexture` por `SurfaceType` (`leveldata.xml` -> `uTerrainDetail`).
   - **Restante**: Inspecionar o bit de `hole` no 3º byte de cada célula de `land_map.h32` (`(raw[p + 2] & 0x20) != 0` / `0x80` conforme revisão do mapa), suprimindo os 2 triângulos da célula tanto na malha GPU quanto no `CryPhysics` para abrir todas as entradas subterrâneas, e evoluir para `Texture2DArray` multi-camada com pesos suaves nas bordas entre superfícies.
   - Carregar os mapas de cor/oclusão `CHeightColor_Cluster_Terrain` quando presentes no `.pak` do nível.
2. **`VisAreas` e Portais (`CVisAreaManager`)**:
   - Ler volumes `<VisArea>` e `<Portal>` do nível: quando a câmera entrar em uma `VisArea` fechada (ex.: biblioteca de Sanctum, cavernas, templos), ocultar o skybox/terreno externo exceto através do retângulo projetado de portais visíveis, e aplicar o `AmbColor` indoor da sala.
3. **Correção do Vazamento de VRAM em `WorldStreamingManager.js`**:
   - Adicionar `refCount` e `lastUsedTimeMs` a cada entrada de `this.geomCache`: quando um chunk `64m x 64m` sai do raio ativo (`brushActiveRadius + 64m`), decrementar `refCount`. Quando `geomCache` ultrapassar o orçamento de VRAM do perfil gráfico (`LOW: 256 MB`, `MEDIUM: 512 MB`, `HIGH: 1024 MB`), despejar em ordem **LRU** as entradas com `refCount === 0`, invocando `backend.deleteBuffer(mesh)` e `backend.deleteTexture(tex)`!
