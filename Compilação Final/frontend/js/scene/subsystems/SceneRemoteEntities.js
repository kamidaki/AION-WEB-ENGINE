// frontend/js/scene/subsystems/SceneRemoteEntities.js
// Local character equipment refresh, remote entity instancing, zero-copy snapshot sync & dead reckoning.

import { Mat4 } from '../Math3D.js';
import { AnimState } from '../AnimationController.js';

export const sceneRemoteEntityMethods = {
  async refreshLocalCharacterEquipmentAsync(charInfo = {}) {
    if (this.engineMode !== 'WASM_CRYENGINE' || !this.wasmClient?.loadSkinnedCharacterAsync || !this.wasmSceneItems) {
      return false;
    }
    const skinned = await this.wasmClient.loadSkinnedCharacterAsync({
      race: charInfo.race ?? 0,
      gender: charInfo.gender ?? 1,
      classId: charInfo.classId ?? 1,
      visibleItems: Array.isArray(charInfo.visibleItems) ? charInfo.visibleItems : [],
      animState: this.animationController?.state || AnimState.IDLE,
      scale: 0.01,
      appearance: charInfo.appearance || null,
      useNewInstance: true,
      useGpuSkinning: true
    });
    if (!skinned?.ok || !Array.isArray(skinned.slots) || skinned.slots.length === 0) {
      return false;
    }

    const oldHandle = Number(this.wasmLocalAnimHandle) || 0;
    this.wasmSceneItems = this.wasmSceneItems.filter(
      (it) => it && !it.isLocalSkinnedCharacter && !it.isLocalAttachment
    );
    if (oldHandle > 0 && oldHandle !== skinned.instanceHandle) {
      this.wasmClient.destroyAnimInstance?.(oldHandle);
    }

    this.wasmLocalAnimHandle = Number(skinned.instanceHandle) || 0;
    this.wasmLocalBonePalette = skinned.bonePalette || null;
    this.wasmAnimDuration = skinned.duration || this.wasmAnimDuration || 5.0;
    const baseH = Number(skinned.heightScale);
    if (Number.isFinite(baseH) && baseH >= 0.7 && baseH <= 1.3) {
      this._wasmBaseCharHeight = baseH;
    }

    for (const sl of skinned.slots) {
      if (!sl?.indices || (!sl?.vertices && !sl?.skinned64)) continue;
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
        specLevel: sl.materialBundle?.specLevel ?? 0.38,
        specShininess: sl.materialBundle?.specShininess ?? 42.0,
        selfIllum: sl.materialBundle?.selfIllum ?? 0.0,
        modelMatrix: identityM,
        bufferUsage: use64 ? 'static' : 'dynamic',
        isSkinned: true,
        isLocalSkinnedCharacter: true,
        animHandle: this.wasmLocalAnimHandle,
        bonePalette: this.wasmLocalBonePalette,
        isTerrain: false
      });
    }

    if (Array.isArray(skinned.attachments)) {
      for (let ai = 0; ai < skinned.attachments.length; ai++) {
        const att = skinned.attachments[ai];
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
          twoSided: att.materialBundle?.twoSided !== false,
          alphaTest: att.materialBundle?.alphaTest ?? 0.0,
          specLevel: att.materialBundle?.specLevel ?? 0.35,
          specShininess: att.materialBundle?.specShininess ?? 42.0,
          selfIllum: att.materialBundle?.selfIllum ?? 0.0,
          modelMatrix: attM,
          isAttachment: true,
          isLocalAttachment: true,
          attachKind: att.kind,
          attachBone: att.boneName,
          activeBone: att.activeBone,
          sheathedBone: att.sheathedBone,
          animHandle: this.wasmLocalAnimHandle,
          isTerrain: false
        });
      }
    }

    this.animationController?.configure?.({
      race: charInfo.race ?? 0,
      gender: charInfo.gender ?? 1,
      classId: charInfo.classId ?? 1,
      state: this.animationController?.state || AnimState.IDLE,
      activeCafPath: skinned.activeCaf || '',
      durationSec: skinned.duration || 5.0,
      instanceHandle: this.wasmLocalAnimHandle
    });

    this._uploadWasmGpuResources();
    return true;
  },


  setWasmRemoteEntities(entities) {
    if (!this.backend) return;
    if (!this._remotePlateCache) {
      this._remotePlateCache = new Map();
    }
    if (!this._remoteModelGpuCache) {
      this._remoteModelGpuCache = new Map();
    }
    if (!this._remoteModelPending) {
      this._remoteModelPending = new Set();
    }
    const list = Array.isArray(entities) ? entities : [];
    this._lastRemoteEntities = list;
    const nextItems = [];

    for (let i = 0; i < list.length; i++) {
      const ent = list[i];
      if (!ent || (this.localPlayerObjectId && Number(ent.objectId) === Number(this.localPlayerObjectId))) {
        continue;
      }
      const wx = Number(ent.x) || 0;
      const wz = -(Number(ent.y) || 0);
      const rawZ = Number(ent.z);
      let gY = Number.isFinite(rawZ) ? rawZ : (this.wasmCharHomeGroundY || 0);
      let sampled = NaN;
      if (this.worldStreamer) {
        sampled = this.worldStreamer.sampleHeight(wx, wz);
      } else if (this.wasmClient && this.wasmTerrainMesh) {
        sampled = this.wasmClient.constructor.sampleHeightFromTerrainMesh(this.wasmTerrainMesh, wx, wz);
      }
      if (Number.isFinite(sampled) && sampled !== 0 && (!Number.isFinite(rawZ) || Math.abs(rawZ) < 0.01 || Math.abs(sampled - rawZ) <= 2.5)) {
        gY = sampled;
      }
      const yawRad = ((Number(ent.heading) || 0) * (Math.PI * 2.0)) / 120.0;
      const c = Math.cos(yawRad);
      const s = Math.sin(yawRad);
      const modelMatrix = new Float32Array([
        c, 0, -s, 0,
        0, 1,  0, 0,
        s, 0,  c, 0,
        wx, gY, wz, 1
      ]);

      const physEntityId = 2000 + (Number(ent.localEntityId) || (i + 1));
      if (!this._registeredRemotePhysIds) this._registeredRemotePhysIds = new Set();
      this._registeredRemotePhysIds.add(physEntityId);
      if (this.wasmClient?.updatePhysicsEntityBox) {
        const minB = [wx - 0.45, gY, wz - 0.45];
        const maxB = [wx + 0.45, gY + 1.85, wz + 0.45];
        if (!this.wasmClient.updatePhysicsEntityBox(physEntityId, minB, maxB)) {
          this.wasmClient.registerPhysicsEntityBox?.(ent.name || `Entity #${ent.objectId}`, minB, maxB, physEntityId);
        }
      }

      const equipSig = (!ent.isNpc && Array.isArray(ent.visibleItems))
        ? ent.visibleItems.map((x) => `${Number(x?.slot) || 0}:${Number(x?.itemId) || 0}:${Number(x?.color) || 0}`).filter((s) => !s.includes(':0:')).sort().join(',')
        : '';
      const appSig = (!ent.isNpc && ent.appearance)
        ? `${ent.appearance.skinRGB || 0}_${ent.appearance.hairRGB || 0}_${ent.appearance.face || 0}_${ent.appearance.hair || 0}`
        : '';
      const modelKey = ent.isNpc ? `npc_${ent.templateId || 0}` : `pc_${ent.race || 0}_${ent.gender || 0}_${appSig}_${equipSig}`;
      const cachedModel = this._remoteModelGpuCache.get(modelKey);
      if (cachedModel) {
        const parts = Array.isArray(cachedModel) ? cachedModel : (cachedModel.parts || []);
        const isSkinnedRemote = Boolean(!Array.isArray(cachedModel) && cachedModel.isSkinned);
        let rAnim = null;
        if (isSkinnedRemote) {
          rAnim = this._remoteAnimInstances.get(ent.objectId);
          if (!rAnim) {
            if (!cachedModel.primaryClaimed && cachedModel.initialHandle > 0) {
              cachedModel.primaryClaimed = true;
              rAnim = {
                handle: cachedModel.initialHandle,
                cachedModelRef: cachedModel,
                duration: cachedModel.duration || 2.0,
                animTimeSec: 0,
                lastEvalSec: 0,
                bonePalette: cachedModel.initialPalette || null
              };
            } else {
              const dur = cachedModel.duration || 2.0;
              rAnim = {
                handle: 0,
                cachedModelRef: cachedModel,
                duration: dur,
                animTimeSec: (i * 0.37) % Math.max(0.1, dur),
                lastEvalSec: 0,
                bonePalette: cachedModel.initialPalette || null
              };
              if (this.wasmClient?.spawnLightweightAnimInstanceAsync && cachedModel.animSpec) {
                const objIdCapture = ent.objectId;
                this.wasmClient.spawnLightweightAnimInstanceAsync(cachedModel.animSpec).then((newHandle) => {
                  const cur = this._remoteAnimInstances.get(objIdCapture);
                  if (!cur) {
                    if (newHandle > 0) this.wasmClient?.destroyAnimInstance?.(newHandle);
                    return;
                  }
                  if (newHandle > 0) {
                    cur.handle = newHandle;
                    cur.bonePalette = this.wasmClient?.getInstanceBonePalette?.(newHandle, true) || cur.bonePalette;
                    const grp = this._remoteItemsByObjId?.get(objIdCapture);
                    if (grp) {
                      for (const it of grp.items) it.animHandle = newHandle;
                    }
                  }
                }).catch(() => {});
              }
            }
            this._remoteAnimInstances.set(ent.objectId, rAnim);
          }
          rAnim.worldMatrix = modelMatrix;
          rAnim.entityWorldPos = [wx, gY, wz];
        }
        for (let pi = 0; pi < parts.length; pi++) {
          const part = parts[pi];
          if (!part?.gpuMesh) continue;
          nextItems.push({
            id: `remote_ent_${ent.objectId}_${pi}`,
            physEntityId,
            name: ent.name || `Entity #${ent.objectId}`,
            gpuMesh: part.gpuMesh,
            gpuTexture: part.gpuTexture,
            gpuMaterial: part.gpuMaterial,
            gpuSubmeshes: part.gpuSubmeshes || null,
            shaderName: part.shaderName || 'Illum',
            specLevel: part.specLevel ?? 0.32,
            specShininess: part.specShininess ?? 36.0,
            selfIllum: part.selfIllum ?? 0.0,
            alphaTest: part.alphaTest ?? 0.0,
            modelMatrix,
            isSkinned: Boolean(part.gpuMesh?.vertexStride === 64 && rAnim),
            entityObjectId: ent.objectId,
            animHandle: rAnim ? rAnim.handle : 0,
            bonePalette: rAnim ? rAnim.bonePalette : null,
            isRemoteEntity: pi === 0,
            isTerrain: false
          });
        }
        const remoteAtts = !Array.isArray(cachedModel) ? (cachedModel.attachments || []) : [];
        for (let ai = 0; ai < remoteAtts.length; ai++) {
          const att = remoteAtts[ai];
          if (!att?.gpuMesh || !rAnim) continue;
          nextItems.push({
            id: `remote_att_${ent.objectId}_${ai}`,
            name: att.name || 'remote_attachment',
            gpuMesh: att.gpuMesh,
            gpuTexture: att.gpuTexture,
            gpuMaterial: att.gpuMaterial,
            shaderName: att.shaderName || 'Illum',
            specLevel: att.specLevel ?? 0.35,
            specShininess: att.specShininess ?? 42.0,
            selfIllum: att.selfIllum ?? 0.0,
            alphaTest: att.alphaTest ?? 0.0,
            twoSided: att.twoSided !== false,
            modelMatrix: new Float32Array(modelMatrix),
            parentModelMatrix: modelMatrix,
            isAttachment: true,
            attachKind: att.kind || 'weapon',
            attachBone: att.boneName,
            activeBone: att.activeBone,
            sheathedBone: att.sheathedBone,
            entityObjectId: ent.objectId,
            animHandle: rAnim.handle,
            isTerrain: false
          });
        }
      } else if (this.wasmClient?.resolveEntityMeshAsync && !this._remoteModelGpuCache.has(modelKey) && !this._remoteModelPending.has(modelKey)) {
        this._remoteModelPending.add(modelKey);
        this.wasmClient.resolveEntityMeshAsync(ent).then((resolved) => {
          this._remoteModelPending.delete(modelKey);
          const rawParts = Array.isArray(resolved?.parts)
            ? resolved.parts
            : (resolved?.mesh ? [resolved] : []);
          const uploadPart = (rp) => {
            if (!rp?.mesh?.indices || (!rp?.mesh?.vertices && !rp?.mesh?.vertices48 && !rp?.mesh?.skinned64)) return null;
            const use64 = Boolean(rp.mesh.skinned64 && rp.mesh.skinned64.byteLength > 0);
            const use48 = !use64 && Boolean(rp.mesh.vertices48 && rp.mesh.vertices48.byteLength > 0);
            const vBuf = use64 ? rp.mesh.skinned64 : (use48 ? rp.mesh.vertices48 : rp.mesh.vertices);
            const vCount = rp.mesh.vertexCount || Math.floor((rp.mesh.vertices?.length || 0) / 8);
            const gpuVertexBuffer = this.backend.createBuffer('vertex', vBuf, 'static');
            const gpuIndexBuffer = this.backend.createBuffer('index', rp.mesh.indices, 'static');
            const gpuMesh = {
              vertexCount: vCount,
              indexCount: rp.mesh.indices.length,
              indexType: 32,
              vertexStride: use64 ? 64 : (use48 ? 48 : 32),
              gpuVertexBuffer,
              gpuIndexBuffer
            };
            const md = rp.materialBundle || {};
            const upTex = (d) => (d && typeof this.backend.createRawTexture === 'function') ? this.backend.createRawTexture(d) : null;
            const upMat = (mDesc) => {
              const d = upTex(mDesc?.diffuse);
              const n = upTex(mDesc?.normal);
              const s = upTex(mDesc?.specular);
              const e = upTex(mDesc?.emissive);
              const t = mDesc?.tint || null;
              const tm = (t && (t.skin || t.hair || t.dye)) ? upTex(mDesc?.tintMask) : null;
              return {
                diffuse: d,
                gpuMaterial: (d || n || s || e)
                  ? {
                      diffuse: d || e,
                      normal: n,
                      specular: s,
                      emissive: e,
                      tintMask: tm,
                      tintSkin: tm ? t.skin : null,
                      tintHair: tm ? t.hair : null,
                      tintDye: tm ? t.dye : null,
                      shaderName: mDesc?.shaderName || '',
                      specularLevel: mDesc?.specLevel ?? 0.32,
                      shininess: mDesc?.specShininess ?? 36.0,
                      emissiveStrength: mDesc?.selfIllum ?? 0.0
                    }
                  : null
              };
            };
            const mainMat = upMat(md);
            const gpuSubmeshes = Array.isArray(rp.submeshes) && rp.submeshes.length > 0
              ? rp.submeshes.map((sm) => {
                  const smMb = sm.materialBundle || md;
                  const smUp = upMat(smMb);
                  return {
                    firstIndex: sm.firstIndex,
                    indexCount: sm.indexCount,
                    gpuTexture: smUp.diffuse || mainMat.diffuse,
                    gpuMaterial: smUp.gpuMaterial || mainMat.gpuMaterial,
                    twoSided: smMb?.twoSided !== false,
                    alphaTest: smMb?.alphaTest ?? (md.alphaTest ?? 0.0)
                  };
                })
              : null;
            return {
              gpuMesh,
              gpuTexture: mainMat.diffuse,
              gpuMaterial: mainMat.gpuMaterial,
              gpuSubmeshes,
              shaderName: md.shaderName || rp.mesh?.material?.shaderName || 'Illum',
              specLevel: md.specLevel ?? 0.32,
              specShininess: md.specShininess ?? 36.0,
              selfIllum: md.selfIllum ?? 0.0,
              alphaTest: md.alphaTest ?? 0.0
            };
          };
          if (rawParts.length > 0 && this.backend) {
            const uploadedParts = [];
            for (const rp of rawParts) {
              const up = uploadPart(rp);
              if (up) uploadedParts.push(up);
            }
            const uploadedAtts = [];
            for (const att of (resolved.attachments || [])) {
              const up = uploadPart(att);
              if (up) {
                uploadedAtts.push({
                  ...up,
                  name: att.meshPath || att.kind,
                  kind: att.kind,
                  boneName: att.boneName,
                  activeBone: att.activeBone,
                  sheathedBone: att.sheathedBone,
                  twoSided: att.materialBundle?.twoSided !== false
                });
              }
            }
            const cacheEntry = uploadedParts.length > 0
              ? {
                  parts: uploadedParts,
                  attachments: uploadedAtts,
                  isSkinned: Boolean(resolved.isSkinned),
                  initialHandle: resolved.instanceHandle || 0,
                  primaryClaimed: false,
                  duration: resolved.duration || 2.0,
                  initialPalette: resolved.bonePalette || null,
                  animSpec: resolved.animSpec || null
                }
              : null;
            this._remoteModelGpuCache.set(modelKey, cacheEntry);
            if (cacheEntry && this._lastRemoteEntities) this.setWasmRemoteEntities(this._lastRemoteEntities);
          } else {
            this._remoteModelGpuCache.set(modelKey, null);
          }
        }).catch(() => {
          this._remoteModelPending.delete(modelKey);
          this._remoteModelGpuCache.set(modelKey, null);
        });
      }

      const resolvedNpcName = ent.isNpc ? (this.wasmClient?.resolveNpcDisplayName?.(ent) || '') : '';
      const cleanNpcName = (resolvedNpcName && !/^#\d+$/.test(resolvedNpcName)) ? resolvedNpcName : '';
      const rawLabelText = cleanNpcName || ent.name || `#${ent.objectId}`;
      const labelText = rawLabelText.normalize ? rawLabelText.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : rawLabelText;
      const cacheKey = `${ent.isNpc ? 'n' : 'p'}:${labelText}`;
      let plateEntry = this._remotePlateCache.get(cacheKey);
      if (!plateEntry && this.wasmClient?.renderTextRgba && typeof this.backend.createRawTexture === 'function') {
        const texDesc = this.wasmClient.renderTextRgba(labelText, 22, ent.isNpc ? 0x63F2C4FF : 0x84FF3AFF);
        if (texDesc && texDesc.rgbaData) {
          const cleanRgba = new Uint8Array(texDesc.rgbaData);
          for (let pi = 0; pi < cleanRgba.length; pi += 4) {
            if (cleanRgba[pi] === 6 && cleanRgba[pi + 1] === 14 && cleanRgba[pi + 2] === 24 && cleanRgba[pi + 3] === 165) {
              cleanRgba[pi] = 0; cleanRgba[pi + 1] = 0; cleanRgba[pi + 2] = 0; cleanRgba[pi + 3] = 0;
            }
          }
          const cleanTexDesc = { ...texDesc, rgbaData: cleanRgba };
          const h = 0.26;
          const hw = h * (cleanTexDesc.width / Math.max(1, cleanTexDesc.height)) * 0.5;
          const hh = h * 0.5;
          const pv = new Float32Array([
            -hw, -hh, 0, 0, 0, 1, 0, 1,
             hw, -hh, 0, 0, 0, 1, 1, 1,
             hw,  hh, 0, 0, 0, 1, 1, 0,
            -hw,  hh, 0, 0, 0, 1, 0, 0
          ]);
          const pi = new Uint32Array([0, 1, 2, 0, 2, 3]);
          const gpuTex = this.backend.createRawTexture(cleanTexDesc);
          plateEntry = {
            gpuMesh: {
              vertexCount: 4,
              indexCount: 6,
              indexType: 32,
              gpuVertexBuffer: this.backend.createBuffer('vertex', pv, 'static'),
              gpuIndexBuffer: this.backend.createBuffer('index', pi, 'static')
            },
            gpuTexture: gpuTex,
            gpuMaterial: gpuTex ? { diffuse: gpuTex, emissive: gpuTex, emissiveStrength: 1.35 } : null
          };
          this._remotePlateCache.set(cacheKey, plateEntry);
        }
      }
      if (plateEntry) {
        const pm = new Float32Array(16);
        Mat4.identity(pm);
        pm[12] = wx; pm[13] = gY + 2.15; pm[14] = wz;
        nextItems.push({
          id: `remote_plate_${ent.objectId}`,
          name: `${labelText} Nameplate`,
          gpuMesh: plateEntry.gpuMesh,
          gpuTexture: plateEntry.gpuTexture,
          gpuMaterial: plateEntry.gpuMaterial,
          specLevel: 0.0,
          specShininess: 1.0,
          selfIllum: 1.35,
          unlit: true,
          isTransparent: true,
          depthWrite: false,
          opacity: 0.99,
          alphaTest: 0.04,
          modelMatrix: pm,
          isBillboard: true,
          billboardAnchor: [wx, gY + 2.15, wz],
          isTerrain: false
        });
      }
    }

    const activePhysIds = new Set(nextItems.filter((it) => it.isRemoteEntity).map((it) => it.physEntityId));
    if (this._registeredRemotePhysIds && this.wasmClient?.updatePhysicsEntityBox) {
      for (const oldId of this._registeredRemotePhysIds) {
        if (!activePhysIds.has(oldId)) {
          this.wasmClient.updatePhysicsEntityBox(oldId, [0, -9999, 0], [0.1, -9998.9, 0.1]);
        }
      }
      this._registeredRemotePhysIds = activePhysIds;
    }

    if (this._remoteAnimInstances && this._remoteAnimInstances.size > 0) {
      const activeObjectIds = new Set(
        list
          .filter((ent) => ent && (!this.localPlayerObjectId || Number(ent.objectId) !== Number(this.localPlayerObjectId)))
          .map((ent) => ent.objectId)
      );
      for (const [objId, st] of this._remoteAnimInstances.entries()) {
        if (!activeObjectIds.has(objId)) {
          if (st?.handle > 0) {
            if (st.cachedModelRef?.initialHandle === st.handle) {
              st.cachedModelRef.initialHandle = 0;
            }
            this.wasmClient?.destroyAnimInstance?.(st.handle);
          }
          this._remoteAnimInstances.delete(objId);
        }
      }
    }

    this.wasmRemoteItems = nextItems;
    this._rebuildRemoteItemsByObjId(nextItems);
  },

  _rebuildRemoteItemsByObjId(items) {
    if (!this._remoteItemsByObjId) this._remoteItemsByObjId = new Map();
    this._remoteItemsByObjId.clear();
    if (!Array.isArray(items)) return;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it) continue;
      let objId = it.entityObjectId;
      if (objId == null && typeof it.id === 'string') {
        const m = /^remote_(?:ent|att|plate|fb)_(\d+)/.exec(it.id);
        if (m) objId = Number(m[1]);
      }
      if (!Number.isFinite(objId) || objId <= 0) continue;
      let group = this._remoteItemsByObjId.get(objId);
      if (!group) {
        group = { primaryMatrix: null, items: [], attachments: [], billboards: [], physEntityId: 0 };
        this._remoteItemsByObjId.set(objId, group);
      }
      group.items.push(it);
      if (it.physEntityId && !group.physEntityId) group.physEntityId = it.physEntityId;
      if (it.isAttachment) {
        group.attachments.push(it);
      } else if (it.isBillboard) {
        group.billboards.push(it);
      } else if (!group.primaryMatrix && it.modelMatrix) {
        group.primaryMatrix = it.modelMatrix;
      }
    }
    if (this._remoteSnapshotState && this._remoteSnapshotState.size > 0) {
      for (const [objId, st] of this._remoteSnapshotState.entries()) {
        if (this._remoteItemsByObjId.has(objId)) {
          this._applyRemoteTransformState(objId, st);
        }
      }
    }
  },

  _sampleRemoteGroundY(wx, wz, fallbackY, skipTerrainClamp = false) {
    if (skipTerrainClamp) return Number.isFinite(fallbackY) ? fallbackY : (this.wasmCharHomeGroundY || 0);
    let gY = Number.isFinite(fallbackY) ? fallbackY : (this.wasmCharHomeGroundY || 0);
    let sampled = NaN;
    if (this.worldStreamer) {
      sampled = this.worldStreamer.sampleHeight(wx, wz);
    } else if (this.wasmClient && this.wasmTerrainMesh) {
      sampled = this.wasmClient.constructor.sampleHeightFromTerrainMesh(this.wasmTerrainMesh, wx, wz);
    }
    if (Number.isFinite(sampled) && sampled !== 0 && (!Number.isFinite(fallbackY) || Math.abs(fallbackY) < 0.01 || Math.abs(sampled - fallbackY) <= 0.45)) {
      gY = sampled;
    }
    return gY;
  },

  /**
   * Reads WASM WasmEntitySnapshot[] directly via zero-copy TypedArray views.
   * Rebuilds GPU mesh descriptors only when spawnVersion changes; updates
   * dead-reckoning kinematics in-place when snapshotVersion changes.
   */
  syncWorldSnapshotsZeroCopy(ev = null) {
    const wasm = this.wasmClient;
    if (!wasm?.getWorldEntitySnapshotsView) return false;
    const snap = wasm.getWorldEntitySnapshotsView();
    if (!snap || !snap.u32) return false;

    const spawnChanged = snap.spawnVersion !== this._lastWorldSpawnVersion;
    const snapChanged = snap.snapshotVersion !== this._lastWorldSnapshotVersion;
    if (!spawnChanged && !snapChanged) return false;

    if (spawnChanged) {
      this._lastWorldSpawnVersion = snap.spawnVersion;
      const world = wasm.getWorldEntities();
      this.setWasmRemoteEntities(world.entities);
    }
    this._lastWorldSnapshotVersion = snap.snapshotVersion;

    if (!this._remoteSnapshotState) this._remoteSnapshotState = new Map();
    const { u32, f32, baseWordOffset, wordsPerEntity } = snap;
    const localId = this.localPlayerObjectId ? Number(this.localPlayerObjectId) : 0;
    const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const seenIds = new Set();

    for (let i = 0; i < snap.count; i++) {
      const b = baseWordOffset + i * wordsPerEntity;
      const objectId = u32[b] >>> 0;
      if (!objectId || (localId && objectId === localId)) continue;
      seenIds.add(objectId);

      const packedMeta = u32[b + 4] >>> 0;
      const packedState = u32[b + 5] >>> 0;
      const stateFlags = (packedState >>> 16) & 0xFF;
      const heading = packedState & 0xFF;
      const moveTypeMask = (packedState >>> 8) & 0xFF;
      const glideFlag = (packedMeta >>> 23) & 0xFF;
      const srvX = f32[b + 6];
      const srvZ = -f32[b + 7];
      const isAirborne = ((stateFlags & 2) !== 0) || ((stateFlags & 32) !== 0) || glideFlag > 0;
      const srvY = this._sampleRemoteGroundY(srvX, srvZ, f32[b + 8], isAirborne);
      const destX = f32[b + 9];
      const destZ = -f32[b + 10];
      const destY = f32[b + 11];
      const vx = f32[b + 12];
      const vz = -f32[b + 13];
      const vy = f32[b + 14];
      const tsMs = u32[b + 15] >>> 0;

      let st = this._remoteSnapshotState.get(objectId);
      if (!st) {
        st = {
          objectId,
          wx: srvX,
          wy: srvY,
          wz: srvZ,
          srvX,
          srvY,
          srvZ,
          destX,
          destY,
          destZ,
          vx,
          vy,
          vz,
          heading,
          moveTypeMask,
          stateFlags,
          glideFlag,
          timestampMs: tsMs,
          elapsedSec: 0,
          lastPhysSyncX: srvX,
          lastPhysSyncZ: srvZ
        };
        this._remoteSnapshotState.set(objectId, st);
      } else {
        const snapJumpSq = (srvX - st.wx) * (srvX - st.wx) + (srvZ - st.wz) * (srvZ - st.wz);
        const isMovingNow = (stateFlags & 1) !== 0;
        const packetUpdated = tsMs !== st.timestampMs || snapJumpSq > 0.0001;
        st.srvX = srvX;
        st.srvY = srvY;
        st.srvZ = srvZ;
        st.destX = destX;
        st.destY = destY;
        st.destZ = destZ;
        st.vx = vx;
        st.vy = vy;
        st.vz = vz;
        st.heading = heading;
        st.moveTypeMask = moveTypeMask;
        st.stateFlags = stateFlags;
        st.glideFlag = glideFlag;
        st.timestampMs = tsMs;
        if (!isMovingNow || snapJumpSq > 144.0 || (packetUpdated && snapJumpSq > 4.0)) {
          st.wx = srvX;
          st.wy = srvY;
          st.wz = srvZ;
          st.elapsedSec = 0;
        } else if (packetUpdated) {
          // Suaviza deriva mantendo ancora autoritativa atualizada
          st.wx = st.wx * 0.35 + srvX * 0.65;
          st.wy = st.wy * 0.35 + srvY * 0.65;
          st.wz = st.wz * 0.35 + srvZ * 0.65;
          st.elapsedSec = 0;
        }
      }
      this._applyRemoteTransformState(objectId, st);
    }

    for (const oldObjId of this._remoteSnapshotState.keys()) {
      if (!seenIds.has(oldObjId)) {
        this._remoteSnapshotState.delete(oldObjId);
      }
    }
    if (!this._lastDeadReckonPerfMs) {
      this._lastDeadReckonPerfMs = nowPerf;
    }
    return true;
  },

  _applyRemoteTransformState(objectId, st) {
    const isMoving = (st.stateFlags & 1) !== 0;
    const isGlide = (st.stateFlags & 2) !== 0;
    const yawRad = ((st.heading || 0) * (Math.PI * 2.0)) / 120.0;
    const c = Math.cos(yawRad);
    const s = Math.sin(yawRad);

    const rAnim = this._remoteAnimInstances?.get(objectId);
    if (rAnim) {
      if (!rAnim.entityWorldPos) rAnim.entityWorldPos = [st.wx, st.wy, st.wz];
      else {
        rAnim.entityWorldPos[0] = st.wx;
        rAnim.entityWorldPos[1] = st.wy;
        rAnim.entityWorldPos[2] = st.wz;
      }
      rAnim.isMoving = isMoving;
      rAnim.isGlide = isGlide;
      if (rAnim.worldMatrix) {
        const wm = rAnim.worldMatrix;
        wm[0] = c; wm[2] = -s; wm[8] = s; wm[10] = c;
        wm[12] = st.wx; wm[13] = st.wy; wm[14] = st.wz;
      }
    }

    const group = this._remoteItemsByObjId?.get(objectId);
    if (group) {
      if (group.primaryMatrix) {
        const pm = group.primaryMatrix;
        pm[0] = c; pm[2] = -s; pm[8] = s; pm[10] = c;
        pm[12] = st.wx; pm[13] = st.wy; pm[14] = st.wz;
      }
      for (let i = 0; i < group.items.length; i++) {
        const it = group.items[i];
        it._isMoving = isMoving;
        if (!it.isBillboard && !it.isAttachment) {
          it.basePosY = st.wy;
          if (it.modelMatrix && it.modelMatrix !== group.primaryMatrix) {
            const im = it.modelMatrix;
            im[0] = c; im[2] = -s; im[8] = s; im[10] = c;
            im[12] = st.wx; im[13] = st.wy; im[14] = st.wz;
          }
        }
      }
      for (let i = 0; i < group.billboards.length; i++) {
        const bb = group.billboards[i];
        if (Array.isArray(bb.billboardAnchor)) {
          bb.billboardAnchor[0] = st.wx;
          bb.billboardAnchor[1] = st.wy + 2.15;
          bb.billboardAnchor[2] = st.wz;
        }
        if (bb.modelMatrix) {
          bb.modelMatrix[12] = st.wx;
          bb.modelMatrix[13] = st.wy + 2.15;
          bb.modelMatrix[14] = st.wz;
        }
      }
    }
  },

  /**
   * Advances zero-allocation dead-reckoning interpolation/extrapolation for
   * all remote entities using WASM snapshot velocities and destinations.
   */
  updateRemoteDeadReckoning(nowPerfMs = (typeof performance !== 'undefined' ? performance.now() : Date.now())) {
    if (this.wasmClient?.initialized && typeof this.wasmClient.module?._aion_world_get_snapshot_version === 'function') {
      const m = this.wasmClient.module;
      const curSnapVer = m._aion_world_get_snapshot_version() >>> 0;
      const curSpawnVer = typeof m._aion_world_get_spawn_version === 'function'
        ? (m._aion_world_get_spawn_version() >>> 0)
        : this._lastWorldSpawnVersion;
      if (curSnapVer !== this._lastWorldSnapshotVersion || curSpawnVer !== this._lastWorldSpawnVersion) {
        this.syncWorldSnapshotsZeroCopy();
      }
    }

    if (!this._remoteSnapshotState || this._remoteSnapshotState.size === 0) {
      this._lastDeadReckonPerfMs = nowPerfMs;
      return;
    }

    const rawDt = this._lastDeadReckonPerfMs > 0 ? (nowPerfMs - this._lastDeadReckonPerfMs) * 0.001 : 0.0;
    this._lastDeadReckonPerfMs = nowPerfMs;
    const dtSec = Math.max(0.0, Math.min(0.1, rawDt));
    if (dtSec <= 0.0) return;

    for (const [objectId, st] of this._remoteSnapshotState.entries()) {
      const isMoving = (st.stateFlags & 1) !== 0;
      if (!isMoving) continue;

      st.elapsedSec += dtSec;
      if (st.elapsedSec > 2.5) continue;

      const isGlide = (st.stateFlags & 2) !== 0;
      const isFall = (st.stateFlags & 32) !== 0;
      const hasDest = (st.stateFlags & 4) !== 0;
      const hasVel = (st.stateFlags & 8) !== 0;
      const speedMag = hasVel ? Math.hypot(st.vx, st.vy, st.vz) : 0;

      if (hasVel && speedMag > 0.01) {
        const nextX = st.wx + st.vx * dtSec;
        const nextZ = st.wz + st.vz * dtSec;
        const nextY = st.wy + st.vy * dtSec;
        if (hasDest) {
          const toDestX = st.destX - st.wx;
          const toDestZ = st.destZ - st.wz;
          const dotRemain = (st.destX - nextX) * st.vx + (st.destZ - nextZ) * st.vz;
          if (dotRemain <= 0 && (toDestX * toDestX + toDestZ * toDestZ) > 0.0001) {
            st.wx = st.destX;
            st.wz = st.destZ;
            st.wy = isGlide || isFall ? st.destY : this._sampleRemoteGroundY(st.wx, st.wz, st.destY, false);
          } else {
            st.wx = nextX;
            st.wz = nextZ;
            st.wy = isGlide || isFall ? nextY : this._sampleRemoteGroundY(st.wx, st.wz, nextY, false);
          }
        } else {
          st.wx = nextX;
          st.wz = nextZ;
          st.wy = isGlide || isFall ? nextY : this._sampleRemoteGroundY(st.wx, st.wz, nextY, false);
        }
      } else if (hasDest) {
        const dx = st.destX - st.wx;
        const dy = st.destY - st.wy;
        const dz = st.destZ - st.wz;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.02) {
          const speed = isGlide ? 9.0 : 6.0;
          const step = Math.min(dist, speed * dtSec);
          const ratio = step / dist;
          st.wx += dx * ratio;
          st.wz += dz * ratio;
          const interpY = st.wy + dy * ratio;
          st.wy = isGlide || isFall ? interpY : this._sampleRemoteGroundY(st.wx, st.wz, interpY, false);
        }
      }

      this._applyRemoteTransformState(objectId, st);

      const group = this._remoteItemsByObjId?.get(objectId);
      if (group?.physEntityId && this.wasmClient?.updatePhysicsEntityBox) {
        const pDx = st.wx - st.lastPhysSyncX;
        const pDz = st.wz - st.lastPhysSyncZ;
        if ((pDx * pDx + pDz * pDz) > 0.04) {
          st.lastPhysSyncX = st.wx;
          st.lastPhysSyncZ = st.wz;
          this.wasmClient.updatePhysicsEntityBox(
            group.physEntityId,
            [st.wx - 0.35, st.wy, st.wz - 0.35],
            [st.wx + 0.35, st.wy + 1.85, st.wz + 0.35]
          );
        }
      }
    }
  },


  updateLocalCharacterAppearance(appearance = {}) {
    if (!appearance || typeof appearance !== 'object') return false;
    const hVal = Number(appearance.height);
    if (Number.isFinite(hVal) && hVal >= 0.7 && hVal <= 1.3) {
      const baseH = this._wasmBaseCharHeight || 1.0;
      this.wasmLocalCharScaleMul = hVal / baseH;
    }
    const toRgb = this.wasmClient?.constructor?.aionColorToRgb;
    const skin = typeof toRgb === 'function' ? toRgb(appearance.skinRGB) : null;
    const hair = typeof toRgb === 'function' ? toRgb(appearance.hairRGB) : null;
    let updated = false;
    for (const item of (this.wasmSceneItems || [])) {
      if (!item?.isLocalSkinnedCharacter) continue;
      const mats = [item.gpuMaterial, ...(Array.isArray(item.gpuSubmeshes) ? item.gpuSubmeshes.map((sm) => sm.gpuMaterial) : [])];
      for (const gm of mats) {
        if (!gm || !gm.tintMask) continue;
        if (skin) gm.tintSkin = skin;
        if (hair) gm.tintHair = hair;
        updated = true;
      }
    }
    return updated;
  }

};
