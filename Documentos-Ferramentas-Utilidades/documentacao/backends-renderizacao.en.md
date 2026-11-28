# Rendering Backends (WebGPU / WebGL 2.0), DDS & CryPhysics — AION WEB ENGINE

English version: [Portuguese version](./backends-renderizacao.md)

> [!IMPORTANT]
> Legacy WebGL 1 fallback has been permanently removed. All rendering executes strictly locally on the client GPU via **WebGPU** (primary) or **WebGL 2.0** (automatic fallback).

---

## 1. Render Abstraction Layer (RAL) Matrix

The RAL layer is organized under `frontend/js/ral/` with thin backend facades (`WebGPUBackend.js`, `WebGL2Backend.js`), separated WGSL/GLSL sources (`shaders/WebGPUShaders.js`, `shaders/WebGL2Shaders.js`), pipeline builders (`webgpu/WebGPUPipelines.js`), and GPU/VRAM resource managers (`webgpu/WebGPUResources.js`, `webgl2/WebGL2Resources.js`).

- **Projection & Picking Parity (`Math3D.js`):** Explicit `[0, 1]` NDC perspective for WebGPU and `[-1, 1]` NDC perspective for WebGL 2.0 with polymorphic `unprojectRay` parity.
- **Native BCn Mipmaps (`DdsDecoder.cpp`):** Full `0..mipCount-1` chain for `BC1`–`BC5` (`ATI1`/`ATI2` `3Dc` with `N.z` reconstruction), cubemaps (`DDSCAPS2_CUBEMAP`), DX10 headers, `A16B16G16R16F`, and uncompressed pixel formats with optional RGBA fallback toggle (`wantRgbaFallback`).
- **Static & Skinned Geometry:** `48B` static vertex layout (`pos3 + normal3 + uv2 + snorm16x4 tangent + rgba8 color`) and `64B` GPU skinning palette (`mat3x4[128]`) with skinned `vcolor` neutralization, paired with `ShaderVariantManager.js` (Half-Lambert SSS skin, Kajiya-Kay hair, cubemap metal reflections, `AION_Bg_Water` Fresnel, `TERRAIN_SPLAT` `Texture2DArray`).
- **CSM Shadows & HDR Bloom:** 2x `2048x2048` Cascaded Shadow Maps (PCF 3x3 + texel snapping), `rgba16float` MSAA 4x HDR target, Dual-Kawase Bloom, ACES tone mapping, GPU `1024x1024` FreeType glyph atlas for SCT (`CombatTextManager.js`), and terrain decals (`DecalManager.js`).
- **Terrain `.h32`, `<VisArea>` & VRAM LRU:** Hole flag suppression (`STYPE_HOLE = 0x3Fu`) in both visual mesh and `CHeightfield` physics, `<VisArea>`/`<Portal>` indoor transitions, and `refCount`-tracked LRU eviction calling `deleteBuffer`/`deleteTexture`.
- **Authentic CryPhysics:** `33/34` native C++ files (`99.97%` LOC) compiled into `libcryphysics_wasm.a` and bound to `PE_LIVING` (`60Hz` `TimeStep`), `GEOM_TRIMESH`, oriented bounding boxes (`bx.bOriented = 1`), and camera spring-arm `RayWorldIntersection`.
