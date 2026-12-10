// frontend/js/scene/subsystems/SceneLobbyFastSwap.js
// Zero-teardown lobby actor hot-swap, surgical single-slot hair/face GPU replacement,
// and real-time CryAnimation bone customization for all 49 appearance sliders.

import { Mat4 } from '../Math3D.js';
import { AnimState } from '../AnimationController.js';

function decodeSignedSliderByte(raw) {
  const b = Number(raw) || 0;
  if (b === 0) return 0;
  // Aion PlayerAppearance slider bytes encode signed delta [-127..127] as two's complement [0..255] or raw 0..255
  if (b >= 128 && b <= 255) return (b - 256) / 100.0;
  return b / 100.0;
}

function getSliderNorm(app, sliders, key, byteIdx) {
  if (app && app[key] !== undefined && app[key] !== null) {
    const v = Number(app[key]);
    if (Number.isFinite(v)) {
      if (v > 127 && v <= 255) return (v - 256) / 100.0;
      return Math.max(-1.0, Math.min(1.0, v / 100.0));
    }
  }
  if (Array.isArray(sliders) && byteIdx < sliders.length) {
    return Math.max(-1.0, Math.min(1.0, decodeSignedSliderByte(sliders[byteIdx])));
  }
  return 0.0;
}

export const sceneLobbyFastSwapMethods = {
  _uploadWasmItemListGpu(items) {
    if (!this.backend || !Array.isArray(items) || items.length === 0) return 0;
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

    for (const item of items) {
      if (!item) continue;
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
        console.warn(`[AionScene] FastSwap GPU upload error for ${item.name}:`, err?.message || err);
      }
    }
    return totalVerts;
  },

  _buildSkinnedSlotSceneItem(sl, animHandle, bonePalette) {
    const identityM = new Float32Array(16);
    Mat4.identity(identityM);
    const use64 = Boolean(sl.skinned64 && sl.skinned64.byteLength > 0);
    return {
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
      isLobbyDynamic: true,
      animHandle,
      bonePalette,
      isTerrain: false
    };
  },

  /**
   * Swaps ONLY the dynamic lobby hero + attachments + class partner while keeping all static
   * stage architecture, skybox, skydome, water plane & textures 100% resident in GPU VRAM.
   */
  _buildLobbyDynamicPropItem(prop, idx = 0) {
    if (!prop?.mesh?.indices || (!prop?.mesh?.vertices && !prop?.mesh?.skinned64)) return null;
    const propMatrix = prop.modelMatrix ? new Float32Array(prop.modelMatrix) : Mat4.create();
    const isCgaSkinned = Boolean(prop.isCga && prop.mesh?.skinned64 && prop.mesh.skinned64.byteLength > 0);
    return {
      id: prop.id || `wasm_dyn_${idx}`,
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
      isLobbyDynamic: true,
      isProp: true,
      isTerrain: false
    };
  },

  attachLobbyPartnerProps(partnerProps = []) {
    if (!this.backend || !Array.isArray(this.wasmSceneItems)) return false;
    const oldPartner = [];
    const kept = [];
    for (const it of this.wasmSceneItems) {
      if (/^class_partner_/.test(it?.id || '')) oldPartner.push(it);
      else kept.push(it);
    }
    // Detach oldPartner BEFORE disposing/uploading so no freed GPU handle remains reachable on error
    this.wasmSceneItems = kept;
    if (oldPartner.length > 0) this._disposeSceneItemsGpu([oldPartner]);
    const built = [];
    for (const prop of (partnerProps || [])) {
      const it = this._buildLobbyDynamicPropItem(prop, built.length);
      if (it) built.push(it);
    }
    if (built.length > 0) {
      this._uploadWasmItemListGpu(built);
      this.wasmSceneItems = [...kept, ...built];
      return true;
    }
    return false;
  },

  swapLobbyDynamicActors({
    animationSystem = null,
    partnerProps = [],
    staticFallbackProps = [],
    cameraPreset = null,
    environmentLighting = null,
    charAnchorPos = null,
    charAnchorYaw = null,
    animRace = 0,
    animGender = 1,
    animClassId = 1,
    animState = null,
    appearance = null
  } = {}) {
    if (!this.backend || !Array.isArray(this.wasmSceneItems)) return false;

    const oldDynamic = [];
    const keptStatic = [];
    for (const it of this.wasmSceneItems) {
      if (it?.isLobbyDynamic || it?.isLocalSkinnedCharacter || it?.isLocalAttachment || it?.isLocalPlayer || /^class_partner_/.test(it?.id || '')) {
        oldDynamic.push(it);
      } else {
        keptStatic.push(it);
      }
    }
    this._disposeSceneItemsGpu([oldDynamic]);
    this.wasmSceneItems = keptStatic;

    if (cameraPreset) {
      this.wasmCameraPreset = cameraPreset;
      this._camLerp = null;
      this.wasmAutoRotate = false;
      this._wasmLockedStatePose = Boolean(/^(?:camera_login|camera_select|camera_race|camera_light_|camera_dark_|camera_custom)/i.test(cameraPreset.name || ''));
    }
    if (environmentLighting) {
      this.lighting = { ...this.lighting, ...environmentLighting };
    }
    if (Array.isArray(charAnchorPos) && charAnchorPos.length >= 3) {
      this.charPos = [Number(charAnchorPos[0]) || 0, Number(charAnchorPos[1]) || 0, Number(charAnchorPos[2]) || 0];
    }
    if (Number.isFinite(Number(charAnchorYaw))) {
      this.charRotY = Number(charAnchorYaw);
    }

    const newDynamic = [];
    for (const prop of [...(partnerProps || []), ...(staticFallbackProps || [])]) {
      const built = this._buildLobbyDynamicPropItem(prop, newDynamic.length);
      if (built) newDynamic.push(built);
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
        if (Array.isArray(sl.bounds) && sl.bounds.length >= 6) {
          minX = Math.min(minX, sl.bounds[0]); minY = Math.min(minY, sl.bounds[1]); minZ = Math.min(minZ, sl.bounds[2]);
          maxX = Math.max(maxX, sl.bounds[3]); maxY = Math.max(maxY, sl.bounds[4]); maxZ = Math.max(maxZ, sl.bounds[5]);
        }
        newDynamic.push(this._buildSkinnedSlotSceneItem(sl, this.wasmLocalAnimHandle, this.wasmLocalBonePalette));
      }
      if (Array.isArray(animationSystem.attachments)) {
        for (let ai = 0; ai < animationSystem.attachments.length; ai++) {
          const att = animationSystem.attachments[ai];
          if (!att?.mesh?.indices || (!att?.mesh?.vertices && !att?.mesh?.vertices48)) continue;
          const attM = new Float32Array(16);
          Mat4.identity(attM);
          const mb = att.materialBundle;
          newDynamic.push({
            id: `wasm_local_att_${ai}_${att.itemId || ai}`,
            name: att.meshPath || att.kind || 'attachment',
            vertices: att.mesh.vertices,
            vertices48: att.mesh.vertices48 || null,
            indices: att.mesh.indices,
            materialDescs: mb || null,
            submeshes: att.submeshes || att.mesh?.submeshes || null,
            twoSided: mb?.twoSided !== false,
            additive: Boolean(mb?.additive),
            isTransparent: Boolean(mb?.isTransparent || mb?.additive || (Number.isFinite(mb?.opacity) && mb.opacity < 0.999 && !(mb?.alphaTest > 0))),
            opacity: mb?.opacity ?? 1.0,
            alphaTest: mb?.alphaTest ?? 0.0,
            shaderName: mb?.shaderName || '',
            specLevel: mb?.specLevel ?? 0.35,
            specShininess: mb?.specShininess ?? 42.0,
            selfIllum: mb?.selfIllum ?? 0.0,
            fxName: att.fxName || '',
            bladeFx: att.bladeFx || '',
            enchantLevel: Number(att.enchantLevel) || 0,
            modelMatrix: attM,
            isAttachment: true,
            isLocalAttachment: true,
            isLobbyDynamic: true,
            attachKind: att.kind,
            attachBone: att.boneName,
            activeBone: att.activeBone,
            sheathedBone: att.sheathedBone,
            animHandle: this.wasmLocalAnimHandle,
            isTerrain: false
          });
        }
      }
      if (Number.isFinite(minY)) {
        this.wasmCharBaseBounds = [minX, minY, minZ, maxX, maxY, maxZ];
        this.wasmCharHomeCenterY = minY;
      }
      const primaryWeaponType = Array.isArray(animationSystem.attachments)
        ? (animationSystem.attachments.find((a) => a?.kind === 'weapon' && a?.weaponType)?.weaponType || '')
        : '';
      this.animationController?.configure?.({
        race: animRace,
        gender: animGender,
        classId: animClassId,
        weaponType: primaryWeaponType,
        state: animState || AnimState.LOBBY_IDLE,
        activeCafPath: animationSystem.activeCaf || '',
        durationSec: animationSystem.duration || 5.0,
        instanceHandle: this.wasmLocalAnimHandle
      });
      if (appearance) {
        this.applyCharacterBoneCustomSliders?.(appearance, this.wasmLocalAnimHandle);
      }
    }

    this._uploadWasmItemListGpu(newDynamic);
    for (const item of newDynamic) this.wasmSceneItems.push(item);
    return true;
  },

  /**
   * Surgical single-slot GPU hot-swap for instant Hair/Face changes in Customizer (< 40ms).
   */
  swapLocalCharacterSlotGpu(slotIndex, slotData) {
    if (!this.backend || !Array.isArray(this.wasmSceneItems) || !slotData) return false;
    const targetId = `wasm_anim_slot_${slotIndex}`;
    const oldIdx = this.wasmSceneItems.findIndex((it) => it?.id === targetId || (it?.isLocalSkinnedCharacter && it?.slotIndex === slotIndex));
    if (oldIdx >= 0) {
      const removed = this.wasmSceneItems.splice(oldIdx, 1);
      this._disposeSceneItemsGpu([removed]);
    }
    const newItem = this._buildSkinnedSlotSceneItem(slotData, this.wasmLocalAnimHandle, this.wasmLocalBonePalette);
    this._uploadWasmItemListGpu([newItem]);
    if (oldIdx >= 0) {
      this.wasmSceneItems.splice(oldIdx, 0, newItem);
    } else {
      this.wasmSceneItems.push(newItem);
    }
    return true;
  },

  /**
   * Maps all 49 PlayerAppearance customization sliders to real CryEngine PC skeleton bones
   * via WASM aion_anim_inst_set_bone_custom and immediately refreshes the GPU bone palette.
   */
  applyCharacterBoneCustomSliders(appearance, instanceHandle = null) {
    const wc = this.wasmClient;
    if (!wc?.initialized || typeof wc.setAnimBoneCustom !== 'function') return false;
    const h = (instanceHandle ?? this.wasmLocalAnimHandle ?? 0) >>> 0;
    wc.clearAnimBoneCustoms?.(h);
    if (!appearance || typeof appearance !== 'object') {
      wc.updateAnimation?.(this.wasmAnimTimeSec || 0.0, { instanceHandle: h, advance: false, cpuSkin: false });
      const pal = wc.getInstanceBonePalette?.(h, true);
      if (pal && h === (this.wasmLocalAnimHandle >>> 0)) {
        this.wasmLocalBonePalette = pal;
        for (const it of (this.wasmSceneItems || [])) {
          if (it?.isLocalSkinnedCharacter) it.bonePalette = pal;
        }
      }
      return true;
    }

    const sl = Array.isArray(appearance.sliders) ? appearance.sliders : [];
    const s = (key, idx) => getSliderNorm(appearance, sl, key, idx);
    const setB = (name, skin, hier = [1, 1, 1], off = [0, 0, 0]) => {
      wc.setAnimBoneCustom(h, name, skin, hier, off);
    };

    // Body proportion sliders (bytes 28..45)
    const headSize = 1.0 + s('headSize', 28) * 0.24;
    const faceShape = s('faceShape', 45);
    const jawLine = s('jawLine', 4);
    const neckThick = 1.0 + s('neck', 29) * 0.26;
    const neckLen = 1.0 + s('neckLength', 30) * 0.22;
    const shoulderSize = 1.0 + s('shoulderSize', 31) * 0.28;
    const shoulderWidth = s('shoulders', 44) * 3.2;
    const torso = 1.0 + s('torso', 32) * 0.24;
    const chest = 1.0 + s('chest', 33) * 0.35;
    const waist = 1.0 + s('waist', 34) * 0.28;
    const hips = 1.0 + s('hips', 35) * 0.28;
    const armThick = 1.0 + s('armThickness', 36) * 0.28;
    const handSize = 1.0 + s('handSize', 37) * 0.25;
    const legThick = 1.0 + s('legThickness', 38) * 0.28;
    const footSize = 1.0 + s('footSize', 39) * 0.24;
    const armLen = 1.0 + s('armLength', 42) * 0.16;
    const legLen = 1.0 + s('legLength', 43) * 0.16;

    setB('Bip01 Head', [headSize, headSize * (1.0 + faceShape * 0.12), headSize * (1.0 + jawLine * 0.10)], [headSize, headSize, headSize]);
    setB('Bip01 Neck', [neckLen, neckThick, neckThick], [neckLen, 1.0, 1.0]);
    setB('Bip01 Spine', [1.0, waist, waist]);
    setB('Bip01 Spine1', [1.0, torso, torso]);
    setB('Bip01 Pelvis', [1.0, hips, hips]);
    setB('L_Bust', [chest, chest, chest]);
    setB('R_Bust', [chest, chest, chest]);
    setB('Bip01 L Clavicle', [1.0, 1.0, 1.0], [1.0, 1.0, 1.0], [0, shoulderWidth, 0]);
    setB('Bip01 R Clavicle', [1.0, 1.0, 1.0], [1.0, 1.0, 1.0], [0, -shoulderWidth, 0]);
    setB('L_ShCustom', [shoulderSize, shoulderSize, shoulderSize]);
    setB('R_ShCustom', [shoulderSize, shoulderSize, shoulderSize]);
    setB('Bip01 L UpperArm', [armLen, armThick, armThick], [armLen, 1.0, 1.0]);
    setB('Bip01 R UpperArm', [armLen, armThick, armThick], [armLen, 1.0, 1.0]);
    setB('Bip01 L Forearm', [armLen, armThick, armThick], [armLen, 1.0, 1.0]);
    setB('Bip01 R Forearm', [armLen, armThick, armThick], [armLen, 1.0, 1.0]);
    setB('Bip01 L Hand', [handSize, handSize, handSize], [handSize, handSize, handSize]);
    setB('Bip01 R Hand', [handSize, handSize, handSize], [handSize, handSize, handSize]);
    setB('Bip01 L Thigh', [legLen, legThick, legThick], [legLen, 1.0, 1.0]);
    setB('Bip01 R Thigh', [legLen, legThick, legThick], [legLen, 1.0, 1.0]);
    setB('Bip01 L Calf', [legLen, legThick, legThick], [legLen, 1.0, 1.0]);
    setB('Bip01 R Calf', [legLen, legThick, legThick], [legLen, 1.0, 1.0]);
    setB('Bip01 L Foot', [footSize, footSize, footSize], [footSize, footSize, footSize]);
    setB('Bip01 R Foot', [footSize, footSize, footSize], [footSize, footSize, footSize]);

    // Facial feature bones (bytes 5..27)
    const eyeH = s('eyeHeight', 6) * 0.9;
    const eyeSpace = s('eyeSpace', 7) * 0.8;
    const eyeW = 1.0 + s('eyeWidth', 8) * 0.25;
    const eyeSz = 1.0 + s('eyeSize', 9) * 0.28;
    const browH = s('browHeight', 12) * 0.9;
    const lipH = s('lipHeight', 20) * 0.8;
    const mouthSz = 1.0 + s('mouthSize', 21) * 0.28;
    const lipSz = 1.0 + s('lipSize', 22) * 0.26;
    const smile = s('smile', 23) * 0.6;
    const chinJut = s('chinJut', 26) * 0.9;
    const earSz = 1.0 + s('earShape', 27) * 0.35;

    setB('L_eye_upper', [eyeSz, eyeW, eyeSz], [1, 1, 1], [eyeH, eyeSpace, 0]);
    setB('L_eye_under', [eyeSz, eyeW, eyeSz], [1, 1, 1], [eyeH, eyeSpace, 0]);
    setB('R_eye_upper', [eyeSz, eyeW, eyeSz], [1, 1, 1], [eyeH, -eyeSpace, 0]);
    setB('R_eye_under', [eyeSz, eyeW, eyeSz], [1, 1, 1], [eyeH, -eyeSpace, 0]);
    setB('L_Sup', [1, 1, 1], [1, 1, 1], [browH, eyeSpace * 0.5, 0]);
    setB('R_Sup', [1, 1, 1], [1, 1, 1], [browH, -eyeSpace * 0.5, 0]);
    setB('Mouth', [lipSz, mouthSz, lipSz], [1, 1, 1], [lipH, 0, chinJut]);
    setB('Mouth_bone', [lipSz, mouthSz, lipSz], [1, 1, 1], [lipH, 0, chinJut]);
    setB('L_Mouth_side', [1, 1, 1], [1, 1, 1], [smile, (mouthSz - 1.0) * 1.4, 0]);
    setB('R_Mouth_side', [1, 1, 1], [1, 1, 1], [smile, -(mouthSz - 1.0) * 1.4, 0]);
    setB('Lear_bone', [earSz, earSz, earSz]);
    setB('Rear_bone', [earSz, earSz, earSz]);

    // Immediately re-evaluate bone palette so the 3D mesh reflects the slider change on the very next frame
    wc.updateAnimation?.(this.wasmAnimTimeSec || 0.0, { instanceHandle: h, advance: false, cpuSkin: false });
    const pal = wc.getInstanceBonePalette?.(h, true);
    if (pal && h === (this.wasmLocalAnimHandle >>> 0)) {
      this.wasmLocalBonePalette = pal;
      for (const it of (this.wasmSceneItems || [])) {
        if (it?.isLocalSkinnedCharacter) it.bonePalette = pal;
      }
    }
    return true;
  }
};
