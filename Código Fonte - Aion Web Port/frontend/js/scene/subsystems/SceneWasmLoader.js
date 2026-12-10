// frontend/js/scene/subsystems/SceneWasmLoader.js
// WASM level/scene state mounting, world streamer handoff, GPU resource upload & VFX initialization.

import { Mat4 } from '../Math3D.js';
import { AnimState } from '../AnimationController.js';
import { VfxParticleSystem } from '../VfxParticleSystem.js';

export const sceneWasmLoaderMethods = {
  _uploadGpuResources() {
    if (!this.backend) return;

    const quadVertices = new Float32Array([
      -1.0, -1.0, 0.0,   0.0, 0.0, 1.0,   0.0, 1.0,
       1.0, -1.0, 0.0,   0.0, 0.0, 1.0,   1.0, 1.0,
       1.0,  1.0, 0.0,   0.0, 0.0, 1.0,   1.0, 0.0,
      -1.0,  1.0, 0.0,   0.0, 0.0, 1.0,   0.0, 0.0
    ]);
    const quadIndices = new Uint16Array([0, 1, 2, 0, 2, 3]);

    this.quadGpuMesh = {
      vertexCount: 4,
      indexCount: 6,
      indexType: 16,
      gpuVertexBuffer: this.backend.createBuffer('vertex', quadVertices),
      gpuIndexBuffer: this.backend.createBuffer('index', quadIndices)
    };

    // Local CryEngine WASM WebGPU/WebGL2 presentation state (zero video/frame streaming).
    this.metrics.vertexCount = 4;
    this.metrics.vramMb = (this.metrics.vertexCount * 32 / (1024 * 1024) + 8.0).toFixed(1);
  },


  setWorldStreamer(streamer) {
    if (this.worldStreamer && this.worldStreamer !== streamer) {
      try { this.worldStreamer.dispose?.(); } catch {}
    }
    this.worldStreamer = streamer || null;
    if (this.worldStreamer && this.envCubemapTex) {
      this.worldStreamer.envCubemapTex = this.envCubemapTex;
    }
  },

  relocateWithinCurrentWorld(spawnEv, localPlayerObjId = null) {
    if (!spawnEv) return false;
    const prevX = Number(this.charPos?.[0]) || 0;
    const prevZ = Number(this.charPos?.[2]) || 0;
    const wx = Number(spawnEv.x) || 0;
    const wy = Number(spawnEv.y) || 0;
    const wz = -wy;
    const rawZ = Number(spawnEv.z);
    let groundY = Number.isFinite(rawZ) ? rawZ : (this.charPos?.[1] || 0);
    const movedDist = Math.hypot(wx - prevX, wz - prevZ);
    this.moveDestination = null;
    this.decalManager?.removeDecal?.('move_target');
    const relocGen = (this._sameMapRelocGen = (this._sameMapRelocGen || 0) + 1);
    this._suspendLivingPhysics = false;
    if (this.worldStreamer) {
      const streamer = this.worldStreamer;
      streamer.update([wx, groundY, wz]);
      const h = streamer.sampleHeight(wx, wz);
      if (Number.isFinite(h) && h > 0.1 && (!Number.isFinite(rawZ) || Math.abs(rawZ) < 0.01 || Math.abs(h - rawZ) <= 2.5)) {
        groundY = h;
      }
      streamer.updatePhysicsAround?.([wx, groundY, wz], { force: true, budgetMs: 120, radius: 64.0 });
      if (movedDist > 45.0 && typeof streamer.preloadNear === 'function') {
        this._suspendLivingPhysics = true;
        streamer.preloadNear([wx, groundY, wz], 150, 96).then(() => {
          if (relocGen !== this._sameMapRelocGen || this.worldStreamer !== streamer || !this.wasmWorldOrigin) return;
          streamer.updatePhysicsAround?.([wx, groundY, wz], { force: true, budgetMs: 120, radius: 64.0 });
          const hit = typeof this.wasmClient?.raycastWorld === 'function'
            ? this.wasmClient.raycastWorld([wx, groundY + 1.2, wz], [0, -1, 0], 18.0)
            : null;
          if (hit?.hit && Array.isArray(hit.hitPos) && (Number(hit.hitNormal?.[1]) || 0) >= 0.45 && Math.abs(hit.hitPos[1] - groundY) <= 4.0) {
            this.setWasmWorldOrigin?.({ ...spawnEv, z: hit.hitPos[1] }, localPlayerObjId);
          }
          this._suspendLivingPhysics = false;
        }).catch(() => {
          if (relocGen === this._sameMapRelocGen) this._suspendLivingPhysics = false;
        });
      }
    }
    this.setWasmWorldOrigin?.({ ...spawnEv, z: groundY }, localPlayerObjId);
    if (Number.isFinite(Number(spawnEv.heading))) {
      const aionHeadingRad = ((Number(spawnEv.heading) || 0) * (Math.PI * 2.0)) / 120.0;
      const yawRad = aionHeadingRad + Math.PI * 0.5;
      this.charRotY = yawRad;
      this.azimuth = (((yawRad * 180.0) / Math.PI) + 180.0 + 360.0) % 360.0;
    }
    this._springCamReset = true;
    this.animationController?.playUpperBodyAction?.('TELEPORT', 0.12);
    this._drainRemoteModelQueue?.();
    return true;
  },

  /**
   * Binds local WebAssembly CryEngine assets (terrain H32 + CryAnimation skinned character slots + placed world props + CryPhysics)
   * and enables interactive orbital camera controls & click raycasting directly on the GPU canvas.
   */
  _disposeSceneItemsGpu(lists) {
    if (!this.backend || !Array.isArray(lists)) return;
    const freedMeshes = new Set();
    const freedTextures = new Set();
    const freeTex = (tex) => {
      if (!tex || tex === this.envCubemapTex || freedTextures.has(tex)) return;
      freedTextures.add(tex);
      try { this.backend.deleteTexture?.(tex); } catch { }
    };
    const freeMat = (mat) => {
      if (!mat || typeof mat !== 'object') return;
      freeTex(mat.diffuse);
      freeTex(mat.normal);
      freeTex(mat.specular);
      freeTex(mat.emissive);
      freeTex(mat.tintMask);
    };
    for (const list of lists) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (!item) continue;
        if (item.gpuMesh && item.gpuMesh !== this.quadGpuMesh && !freedMeshes.has(item.gpuMesh)) {
          freedMeshes.add(item.gpuMesh);
          try { this.backend.deleteBuffer?.(item.gpuMesh); } catch { }
        }
        freeTex(item.gpuTexture);
        freeMat(item.gpuMaterial);
        if (Array.isArray(item.gpuSubmeshes)) {
          for (const sm of item.gpuSubmeshes) {
            if (!sm) continue;
            freeTex(sm.gpuTexture);
            freeMat(sm.gpuMaterial);
          }
        }
      }
    }
  },

  setWasmSceneData({
    terrain = null,
    terrainTexture = null,
    terrainGroundY = null,
    animationSystem = null,
    worldProps = null,
    skyboxFaces = null,
    skydome = null,
    cameraPreset = null,
    environmentLighting = null,
    fontNameplateTex = null,
    audioCatalog = null,
    cgfMesh = null,
    texture = null,
    materialBundle = null,
    particleEmitters = null,
    deferredLights = null,
    ambientSpots = null,
    charAnchorPos = null,
    charAnchorYaw = null,
    animRace = 0,
    animGender = 1,
    animClassId = 1,
    animState = null,
    preserveAnimInstances = false
  } = {}) {
    this._sameMapRelocGen = (this._sameMapRelocGen || 0) + 1;
    this._suspendLivingPhysics = false;
    this._disposeSceneItemsGpu([this.wasmSceneItems, this.wasmSkyboxItems, this.wasmSkydomeItems]);
    if (!preserveAnimInstances) {
      this._releaseAnimInstances();
    }
    this.wasmSceneItems = [];
    this.wasmSkyboxItems = [];
    this.wasmSkydomeItems = [];
    this.wasmTerrainMesh = terrain || this.wasmTerrainMesh;
    this.wasmAudioCatalog = audioCatalog || this.wasmAudioCatalog;
    this.wasmCameraPreset = cameraPreset || null;
    if (cameraPreset) {
      this.wasmWorldOrigin = null;
      this.localPlayerObjectId = 0;
    }
    if (cameraPreset && /camera_select|camera_custom/i.test(cameraPreset.name || '')) {
      this._frontPortraitCaptured = false;
      this._portraitWarmupFrames = 0;
    } else if (!cameraPreset && animationSystem?.slots?.length > 0) {
      this._needStudioPortraitCapture = true;
      this._studioPortraitWarmup = 0;
    }
    this._camLerp = null;
    this._wasmLockedStatePose = Boolean(cameraPreset && /^(?:camera_login|camera_select|camera_race|camera_light_|camera_dark_|camera_custom)/i.test(cameraPreset.name || ''));
    this._wasmParallaxX = 0;
    this._wasmParallaxY = 0;

    if (environmentLighting) {
      this.lighting = {
        ...this.lighting,
        ...environmentLighting
      };
    }

    if (!this.wasmCameraInitialized) {
      this.azimuth = 26.0;
      this.elevation = 16.0;
      this.distance = 6.5;
      this.charPos = Array.isArray(charAnchorPos) ? [...charAnchorPos] : [0, 0, 0];
      if (Number.isFinite(Number(charAnchorYaw))) this.charRotY = Number(charAnchorYaw);
      this.wasmAutoRotate = !cameraPreset;
      this.wasmCameraInitialized = true;
      this._bindWasmOrbitControls();
    } else if (cameraPreset) {
      this.wasmAutoRotate = false;
    }
    if (Array.isArray(charAnchorPos) && charAnchorPos.length >= 3) {
      this.charPos = [Number(charAnchorPos[0]) || 0, Number(charAnchorPos[1]) || 0, Number(charAnchorPos[2]) || 0];
    }
    if (Number.isFinite(Number(charAnchorYaw))) {
      this.charRotY = Number(charAnchorYaw);
    }

    if (Array.isArray(skyboxFaces)) {
      for (const face of skyboxFaces) {
        if (!face?.vertices || !face?.indices) continue;
        this.wasmSkyboxItems.push({
          id: face.id || 'skybox_face',
          name: face.id || 'skybox_face',
          vertices: face.vertices,
          indices: face.indices,
          materialDescs: face.texture ? { diffuse: { ...face.texture, clamp: true } } : null,
          modelMatrix: Mat4.create(),
          unlit: true,
          depthWrite: false,
          ignoreFog: Number.isFinite(face.ignoreFog) ? face.ignoreFog : 1.0,
          opacity: 1.0
        });
      }
    }

    if (skydome?.mesh?.vertices && skydome?.mesh?.indices) {
      this.wasmSkydomeItems.push({
        id: 'wasm_skydome',
        name: skydome.mesh.name || 'skydome.cgf',
        vertices: skydome.mesh.vertices,
        indices: skydome.mesh.indices,
        submeshes: skydome.submeshes || skydome.mesh.submeshes || null,
        materialDescs: skydome.materialBundle || null,
        modelMatrix: Mat4.create(),
        unlit: true,
        depthWrite: false,
        ignoreFog: 1.0,
        opacity: 1.0
      });
    }

    let groundY = Number.isFinite(terrainGroundY) ? terrainGroundY : 0;
    if (terrain && terrain.vertices && terrain.indices) {
      const tVertCount = Math.floor(terrain.vertices.length / 8);
      if (!Number.isFinite(terrainGroundY) && tVertCount > 0) {
        groundY = terrain.vertices[Math.floor(tVertCount / 2) * 8 + 1] || 0;
      }
      this.wasmCharHomeGroundY = groundY;
      const tModel = new Float32Array(16);
      Mat4.identity(tModel);
      this.wasmSceneItems.push({
        id: 'wasm_terrain',
        name: terrain.name || 'terrain.h32',
        vertices: terrain.vertices,
        indices: terrain.indices,
        materialDescs: terrainTexture ? { diffuse: terrainTexture } : null,
        specLevel: 0.08,
        specShininess: 16.0,
        selfIllum: 0.0,
        modelMatrix: tModel,
        isTerrain: true
      });
    }

    if (Array.isArray(worldProps)) {
      for (const prop of worldProps) {
        if (!prop?.mesh?.indices || (!prop?.mesh?.vertices && !prop?.mesh?.skinned64)) continue;
        const propMatrix = prop.modelMatrix ? new Float32Array(prop.modelMatrix) : Mat4.create();
        const isCgaSkinned = Boolean(prop.isCga && prop.mesh?.skinned64 && prop.mesh.skinned64.byteLength > 0);
        this.wasmSceneItems.push({
          id: prop.id || `wasm_prop_${this.wasmSceneItems.length}`,
          physEntityId: prop.physEntityId ?? -1,
          name: prop.label || prop.name || 'prop.cgf',
          vertices: prop.mesh.vertices || new Float32Array(0),
          vertices48: isCgaSkinned ? null : (prop.mesh.vertices48 || null),
          vertices64: isCgaSkinned ? prop.mesh.skinned64 : null,
          indices: prop.mesh.indices,
          submeshes: prop.mesh.submeshes || null,
          materialDescs: prop.materialBundle || null,
          specLevel: prop.materialBundle?.specLevel ?? prop.mesh.material?.specLevel ?? 0.30,
          specShininess: prop.materialBundle?.specShininess ?? prop.mesh.material?.specShininess ?? 32.0,
          selfIllum: prop.materialBundle?.selfIllum ?? prop.mesh.material?.selfIllum ?? 0.0,
          modelMatrix: new Float32Array(propMatrix),
          bufferUsage: 'static',
          isCga: Boolean(prop.isCga),
          freezePose: Boolean(prop.freezePose),
          isSkinned: isCgaSkinned,
          isAttachment: Boolean(prop.isAttachment),
          forceActiveBone: Boolean(prop.forceActiveBone),
          attachKind: prop.attachKind || null,
          attachBone: prop.attachBone || null,
          activeBone: prop.activeBone || null,
          sheathedBone: prop.sheathedBone ?? null,
          parentModelMatrix: prop.parentModelMatrix || null,
          animHandle: (isCgaSkinned || prop.isAttachment) ? (Number(prop.animHandle) || 0) : 0,
          animDuration: isCgaSkinned ? (Number(prop.animDuration) || 1.0) : 0,
          bonePalette: isCgaSkinned ? (prop.bonePalette || null) : null,
          lastAnimEvalSec: 0,
          unlit: Boolean(prop.unlit),
          ignoreFog: Number.isFinite(prop.ignoreFog) ? prop.ignoreFog : (prop.unlit ? 1.0 : 0.0),
          isTransparent: Boolean(prop.isTransparent),
          depthWrite: prop.depthWrite !== undefined ? prop.depthWrite : !prop.isTransparent,
          alphaTest: Number(prop.alphaTest || 0.0),
          twoSided: Boolean(prop.twoSided || prop.materialBundle?.twoSided),
          opacity: Number.isFinite(prop.opacity) ? prop.opacity : 1.0,
          isLocalPlayer: Boolean(prop.isLocalPlayer),
          isLocalPlayerNameplate: Boolean(prop.isLocalPlayerNameplate),
          isLobbyDynamic: Boolean(prop.isLobbyDynamic),
          isProp: true,
          isTerrain: false
        });
      }
    }

    if (animationSystem && Array.isArray(animationSystem.slots) && animationSystem.slots.length > 0) {
      this.wasmLocalAnimHandle = Number(animationSystem.instanceHandle) || 0;
      this.wasmLocalBonePalette = animationSystem.bonePalette || null;
      this.wasmAnimDuration = animationSystem.duration || 5.0;
      this.wasmAnimTimeSec = 0.0;
      this._lastWasmAnimNow = 0;
      const baseH = Number(animationSystem.heightScale);
      this._wasmBaseCharHeight = (Number.isFinite(baseH) && baseH >= 0.7 && baseH <= 1.3) ? baseH : 1.0;
      this.wasmLocalCharScaleMul = 1.0;

      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      for (const sl of animationSystem.slots) {
        if (!sl?.indices || (!sl?.vertices && !sl?.skinned64)) continue;
        const b = sl.bounds || [0, groundY, 0, 0, groundY + 2.0, 0];
        minX = Math.min(minX, b[0]); minY = Math.min(minY, b[1]); minZ = Math.min(minZ, b[2]);
        maxX = Math.max(maxX, b[3]); maxY = Math.max(maxY, b[4]); maxZ = Math.max(maxZ, b[5]);
        const identityM = new Float32Array(16);
        Mat4.identity(identityM);
        const use64 = Boolean(sl.skinned64 && sl.skinned64.byteLength > 0);
        this.wasmSceneItems.push({
          id: `wasm_anim_slot_${sl.slot}`,
          slotIndex: sl.slot,
          physEntityId: 100,
          name: sl.label || sl.name || `slot_${sl.slot}`,
          vertices: sl.vertices || new Float32Array(0),
          vertices64: use64 ? sl.skinned64 : null,
          indices: sl.indices,
          materialDescs: sl.materialBundle || null,
          submeshes: sl.submeshes || null,
          alphaTest: sl.materialBundle?.alphaTest ?? 0.0,
          twoSided: sl.materialBundle?.twoSided !== false,
          additive: Boolean(sl.materialBundle?.additive),
          opacity: Number.isFinite(sl.materialBundle?.opacity) ? sl.materialBundle.opacity : 1.0,
          specLevel: sl.materialBundle?.specLevel ?? 0.38,
          specShininess: sl.materialBundle?.specShininess ?? 42.0,
          selfIllum: sl.materialBundle?.selfIllum ?? 0.0,
          modelMatrix: identityM,
          bufferUsage: use64 ? 'static' : 'dynamic',
          isSkinned: true,
          isLocalSkinnedCharacter: true,
          isLobbyDynamic: Boolean(cameraPreset),
          animHandle: this.wasmLocalAnimHandle,
          bonePalette: this.wasmLocalBonePalette,
          isTerrain: false
        });
      }
      if (Array.isArray(animationSystem.attachments)) {
        for (let ai = 0; ai < animationSystem.attachments.length; ai++) {
          const att = animationSystem.attachments[ai];
          if (!att?.mesh?.indices || (!att?.mesh?.vertices && !att?.mesh?.vertices48)) continue;
          const attM = new Float32Array(16);
          Mat4.identity(attM);
          this.wasmSceneItems.push({
            id: `wasm_local_att_${ai}_${att.itemId || ai}`,
            name: att.meshPath || att.kind || 'attachment',
            vertices: att.mesh.vertices,
            vertices48: att.mesh.vertices48 || null,
            indices: att.mesh.indices,
            materialDescs: att.materialBundle || null,
            submeshes: att.submeshes || att.mesh?.submeshes || null,
            twoSided: att.materialBundle?.twoSided !== false,
            additive: Boolean(att.materialBundle?.additive),
            isTransparent: Boolean(att.materialBundle?.isTransparent || att.materialBundle?.additive),
            opacity: att.materialBundle?.opacity ?? 1.0,
            alphaTest: att.materialBundle?.alphaTest ?? 0.0,
            shaderName: att.materialBundle?.shaderName || '',
            specLevel: att.materialBundle?.specLevel ?? 0.35,
            specShininess: att.materialBundle?.specShininess ?? 42.0,
            selfIllum: att.materialBundle?.selfIllum ?? 0.0,
            fxName: att.fxName || '',
            bladeFx: att.bladeFx || '',
            enchantLevel: Number(att.enchantLevel || 0),
            modelMatrix: attM,
            isAttachment: true,
            isLocalAttachment: true,
            isLobbyDynamic: Boolean(cameraPreset),
            attachKind: att.kind,
            attachBone: att.boneName,
            activeBone: att.activeBone,
            sheathedBone: att.sheathedBone,
            animHandle: this.wasmLocalAnimHandle,
            isTerrain: false
          });
        }
      }
      this.wasmCharBaseBounds = [minX, minY, minZ, maxX, maxY, maxZ];
      if (Array.isArray(charAnchorPos) && charAnchorPos.length >= 3) {
        this.wasmCharHomeCenterY = Number.isFinite(minY) ? minY : 0;
        this.charPos = [Number(charAnchorPos[0]) || 0, Number(charAnchorPos[1]) || 0, Number(charAnchorPos[2]) || 0];
      } else {
        const charCenterY = Number.isFinite(minY) && Number.isFinite(maxY)
          ? ((minY + maxY) * 0.5) - 1.17
          : groundY;
        this.wasmCharHomeCenterY = charCenterY;
        this.charPos = [0, charCenterY, 0];
        this.distance = 6.2;
      }
      const primaryWeaponType = Array.isArray(animationSystem.attachments)
        ? (animationSystem.attachments.find((a) => a?.kind === 'weapon' && a?.weaponType)?.weaponType || '')
        : '';
      this.animationController?.configure?.({
        race: animRace,
        gender: animGender,
        classId: animClassId,
        weaponType: primaryWeaponType,
        state: animState || (this._wasmLockedStatePose ? AnimState.LOBBY_IDLE : AnimState.IDLE),
        activeCafPath: animationSystem.activeCaf || '',
        durationSec: animationSystem.duration || 5.0,
        instanceHandle: this.wasmLocalAnimHandle
      });
      if (!this._wasmLockedStatePose) {
        // Fetch idle/run/combat clips now so the first movement does not wait on the network.
        this.animationController?.prewarm?.();
      }
    }

    this.waterVolumes = (Array.isArray(worldProps) ? worldProps : [])
      .map((wp) => wp?.waterVolume)
      .filter(Boolean);
    this._baseEnvironmentLighting = (!cameraPreset && environmentLighting)
      ? {
          sunDir: Array.isArray(environmentLighting.sunDir) ? [...environmentLighting.sunDir] : [0.45, 0.78, 0.42],
          sunColor: Array.isArray(environmentLighting.sunColor) ? [...environmentLighting.sunColor] : [1.0, 0.96, 0.9],
          ambientColor: Array.isArray(environmentLighting.ambientColor) ? [...environmentLighting.ambientColor] : [0.55, 0.62, 0.75],
          fogColor: Array.isArray(environmentLighting.fogColor) ? [...environmentLighting.fogColor] : [0.65, 0.78, 0.92],
          fogDensity: Number(environmentLighting.fogDensity || 0)
        }
      : null;
    if (!this.vfxSystem) {
      this.vfxSystem = new VfxParticleSystem({ wasmClient: this.wasmClient, backend: this.backend });
    }
    this.vfxSystem.setSceneEffects({
      emitters: Array.isArray(particleEmitters) ? particleEmitters : [],
      deferredLights: Array.isArray(deferredLights) ? deferredLights : [],
      particleDensity: this.graphicsProfile?.particleDensity ?? 1.0,
      focusPos: cameraPreset?.pos || this.charPos || null
    });
    if (this.soundBridge && typeof this.soundBridge.setSceneAmbientSpots === 'function') {
      this.soundBridge.setSceneAmbientSpots(Array.isArray(ambientSpots) ? ambientSpots : [], cameraPreset?.pos || this.charPos || null).catch(() => {});
    }
    if (audioCatalog?.musicTrack && this.soundBridge && typeof this.soundBridge.setMusicTheme === 'function') {
      this.soundBridge.setMusicTheme(audioCatalog.musicTrack, 2.0);
    }

    if (fontNameplateTex && fontNameplateTex.width > 0 && fontNameplateTex.height > 0 && fontNameplateTex.rgbaData) {
      const cleanRgba = new Uint8Array(fontNameplateTex.rgbaData);
      for (let pi = 0; pi < cleanRgba.length; pi += 4) {
        if (cleanRgba[pi] === 6 && cleanRgba[pi + 1] === 14 && cleanRgba[pi + 2] === 24 && cleanRgba[pi + 3] === 165) {
          cleanRgba[pi] = 0; cleanRgba[pi + 1] = 0; cleanRgba[pi + 2] = 0; cleanRgba[pi + 3] = 0;
        }
      }
      const cleanPlateTex = { ...fontNameplateTex, rgbaData: cleanRgba };
      const h = 0.28;
      const hw = h * (cleanPlateTex.width / Math.max(1, cleanPlateTex.height)) * 0.5;
      const hh = h * 0.5;
      const plateVerts = new Float32Array([
        -hw, -hh, 0,  0, 0, 1,  0, 1,
         hw, -hh, 0,  0, 0, 1,  1, 1,
         hw,  hh, 0,  0, 0, 1,  1, 0,
        -hw,  hh, 0,  0, 0, 1,  0, 0
      ]);
      const plateIndices = new Uint32Array([0, 1, 2, 0, 2, 3]);
      const plateM = new Float32Array(16);
      Mat4.identity(plateM);
      plateM[12] = this.charPos[0];
      plateM[13] = (this.wasmCharBaseBounds ? this.wasmCharBaseBounds[4] : groundY + 1.9) + 0.34;
      plateM[14] = this.charPos[2];
      this.wasmSceneItems.push({
        id: 'wasm_font_nameplate',
        name: 'CryFont FreeType2 Nameplate',
        vertices: plateVerts,
        indices: plateIndices,
        materialDescs: { diffuse: cleanPlateTex, emissive: cleanPlateTex },
        specLevel: 0.0,
        specShininess: 1.0,
        selfIllum: 1.35,
        unlit: true,
        isTransparent: true,
        depthWrite: false,
        opacity: 0.99,
        alphaTest: 0.04,
        modelMatrix: plateM,
        isBillboard: true,
        isLocalPlayerNameplate: true,
        isTerrain: false
      });
    }

    if (cgfMesh && cgfMesh.vertices && cgfMesh.indices) {
      const b = cgfMesh.bounds || [-1, 0, -1, 1, 2, 1];
      const cx = (b[0] + b[3]) * 0.5;
      const minY = b[1];
      const cz = (b[2] + b[5]) * 0.5;
      const hasSkinned = Boolean(animationSystem?.slots?.length);
      const offsetX = hasSkinned ? -2.2 : 0.0;
      const offsetZ = hasSkinned ? 1.8 : 0.0;
      const m = new Float32Array(16);
      Mat4.identity(m);
      m[12] = offsetX - cx;
      m[13] = -minY + groundY + (hasSkinned ? 0.05 : 0.6);
      m[14] = offsetZ - cz;

      if (!hasSkinned) {
        const spanY = Math.max(1.0, b[4] - b[1]);
        this.charPos = [0, groundY + 0.6 + spanY * 0.45, 0];
        this.distance = Math.max(4.5, Math.min(28.0, spanY * 2.2));
      }

      const matDescs = materialBundle || (texture ? { diffuse: texture } : null);
      this.wasmSceneItems.push({
        id: 'wasm_cgf_primary',
        name: cgfMesh.name || 'model.cgf',
        vertices: cgfMesh.vertices,
        indices: cgfMesh.indices,
        materialDescs: matDescs,
        specLevel: materialBundle?.specLevel ?? cgfMesh.material?.specLevel ?? 0.35,
        specShininess: materialBundle?.specShininess ?? cgfMesh.material?.specShininess ?? 36.0,
        selfIllum: materialBundle?.selfIllum ?? cgfMesh.material?.selfIllum ?? 0.0,
        modelMatrix: m,
        isTerrain: false
      });
    }

    this._uploadWasmGpuResources();
    if (this._remoteModelGpuCache) {
      for (const entry of this._remoteModelGpuCache.values()) {
        if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
          entry.primaryClaimed = false;
        }
      }
    }
    if (Array.isArray(this._lastRemoteEntities) && this._lastRemoteEntities.length > 0 && typeof this.setWasmRemoteEntities === 'function') {
      this.setWasmRemoteEntities(this._lastRemoteEntities);
    }
  },


  _uploadWasmGpuResources() {
    if (!this.backend) return;
    if (this.wasmClient) {
      this.wasmClient.preferBcNative = Boolean(this.backend?.capabilities?.textureCompressionBC);
      if (!this.envCubemapTex && !this._envCubeLoading && typeof this.wasmClient.loadDdsFromPakAsync === 'function' && typeof this.backend.createRawTexture === 'function') {
        this._envCubeLoading = true;
        const cubePaths = ['textures/default_cubemap.dds', 'textures/defaults/default_cubemap.dds'];
        const wantFallback = !this.backend?.capabilities?.textureCompressionBC;
        (async () => {
          try {
            await this.wasmClient.locateAndMountMissingPaks?.(cubePaths);
            let cd = null;
            for (const cp of cubePaths) {
              cd = await this.wasmClient.loadDdsFromPakAsync(cp, { wantRgbaFallback: wantFallback }).catch(() => null);
              if (cd && cd.isCubemap) break;
            }
            if (cd && cd.isCubemap && this.backend?.createRawTexture) {
              this.envCubemapTex = this.backend.createRawTexture(cd);
              if (this.worldStreamer) this.worldStreamer.envCubemapTex = this.envCubemapTex;
            }
          } catch { }
          this._envCubeLoading = false;
        })();
      }
    }
    let totalVerts = 0;
    const texGpuCache = new WeakMap();
    const meshGpuCache = new WeakMap();
    const supportsBc = Boolean(this.backend?.capabilities?.textureCompressionBC);
    const uploadTex = (desc, withMips = false) => {
      if (!desc || typeof this.backend.createRawTexture !== 'function') return null;
      if (texGpuCache.has(desc)) return texGpuCache.get(desc);
      const hasNativeBc = Boolean(desc.bcFormat && desc.bcData && supportsBc);
      const useMips = !hasNativeBc && withMips && desc.rgbaData && desc.width > 4 && desc.height > 4 && (desc.validMipCount || 1) <= 1;
      const gpuTex = this.backend.createRawTexture(useMips
        ? { width: desc.width, height: desc.height, rgbaData: desc.rgbaData, clamp: desc.clamp, generateMips: true }
        : desc);
      texGpuCache.set(desc, gpuTex);
      return gpuTex;
    };

    const allLists = [this.wasmSkyboxItems || [], this.wasmSkydomeItems || [], this.wasmSceneItems || []];
    for (const itemList of allLists) {
      for (const item of itemList) {
        try {
          const vtxCacheKey = item.vertices64 || item.vertices48 || item.vertices;
          if (vtxCacheKey && meshGpuCache.has(vtxCacheKey)) {
            item.gpuMesh = meshGpuCache.get(vtxCacheKey);
          } else {
            const use64 = Boolean(item.vertices64 && item.vertices64.byteLength > 0);
            const use48 = !use64 && Boolean(item.vertices48 && item.vertices48.byteLength > 0);
            const uploadData = use64 ? item.vertices64 : (use48 ? item.vertices48 : item.vertices);
            const gpuVertexBuffer = this.backend.createBuffer('vertex', uploadData, item.bufferUsage || 'static');
            const gpuIndexBuffer = this.backend.createBuffer('index', item.indices, 'static');
            const vCount = item.vertices && item.vertices.length >= 8
              ? Math.floor(item.vertices.length / 8)
              : (use64 ? Math.floor(item.vertices64.byteLength / 64) : Math.floor((item.vertices48?.byteLength || 0) / 48));
            item.gpuMesh = {
              vertexCount: vCount,
              indexCount: item.indices.length,
              indexType: 32,
              vertexStride: use64 ? 64 : (use48 ? 48 : 32),
              gpuVertexBuffer,
              gpuIndexBuffer
            };
            if (vtxCacheKey) meshGpuCache.set(vtxCacheKey, item.gpuMesh);
            totalVerts += item.gpuMesh.vertexCount;
          }
          const buildMat = (md) => {
            const mips = Boolean(item.isSkinned || item.isAttachment || item.isProp);
            const diffuse = uploadTex(md.diffuse || item.textureDesc, mips);
            const normal = uploadTex(md.normal, mips);
            const specular = uploadTex(md.specular, mips);
            const emissive = uploadTex(md.emissive, mips);
            const tint = md.tint || null;
            const tintMask = (tint && (tint.skin || tint.hair || tint.eye || tint.lip || tint.dye)) ? uploadTex(md.tintMask, mips) : null;
            const gpuMaterial = (diffuse || normal || specular || emissive || md.waterTint)
              ? {
                  diffuse,
                  normal,
                  specular,
                  emissive,
                  tintMask,
                  tintSkin: tintMask ? tint.skin : null,
                  tintHair: tintMask ? tint.hair : null,
                  tintEye: tintMask ? (tint.eye || null) : null,
                  tintLip: tintMask ? (tint.lip || null) : null,
                  tintDye: tintMask ? tint.dye : null,
                  waterTint: Array.isArray(md.waterTint) ? md.waterTint : null,
                  specularGain: Number.isFinite(md.specularGain) ? md.specularGain : 1.8,
                  detailArrayScales: Array.isArray(md.detailArrayScales) ? md.detailArrayScales : undefined,
                  shaderName: md.shaderName || item.shaderName || '',
                  normalStrength: item.isTerrain ? 0.5 : 0.9,
                  emissiveStrength: (() => { const v = Number.isFinite(md.selfIllum) ? md.selfIllum : item.selfIllum; return Number.isFinite(v) && v !== 0 ? v : 0.0; })()
                }
              : null;
            return { diffuse, gpuMaterial };
          };
          const md = item.materialDescs || {};
          const rootMat = buildMat(md);
          item.gpuTexture = rootMat.diffuse;
          item.gpuMaterial = rootMat.gpuMaterial;
          if (Array.isArray(item.submeshes) && item.submeshes.length >= 1) {
            item.gpuSubmeshes = [];
            for (const sm of item.submeshes) {
              if (!sm || !sm.indexCount) continue;
              const smMtl = buildMat(sm.materialBundle || md);
              const smBundle = sm.materialBundle || sm.material || null;
              item.gpuSubmeshes.push({
                firstIndex: sm.firstIndex >>> 0,
                indexCount: sm.indexCount >>> 0,
                gpuTexture: smMtl.diffuse,
                gpuMaterial: smMtl.gpuMaterial,
                shaderName: smBundle?.shaderName || null,
                specLevel: Number.isFinite(smBundle?.specLevel) ? smBundle.specLevel : undefined,
                specShininess: Number.isFinite(smBundle?.specShininess) ? smBundle.specShininess : undefined,
                selfIllum: Number.isFinite(smBundle?.selfIllum) ? smBundle.selfIllum : undefined,
                twoSided: smBundle?.twoSided,
                additive: smBundle?.additive,
                opacity: smBundle?.opacity,
                alphaTest: smBundle?.alphaTest
              });
            }
          }
        } catch (err) {
          console.warn(`[AionScene] WASM GPU upload error for ${item.name}:`, err?.message || err);
        }
      }
    }
    this.metrics.vertexCount = totalVerts;
  }

};
