// frontend/js/scene/subsystems/SceneRemoteEntities.js
// Local character equipment refresh, remote entity instancing, zero-copy snapshot sync & dead reckoning.

import { Mat4 } from '../Math3D.js';
import { AnimState, resolvePcCafCandidates } from '../AnimationController.js';
import { renderAionNameplateRgba, resolveNpcNameplateMeta } from '../NameplateCanvasRenderer.js';
import { resolveNpcQuestMarker } from '../QuestMarkerResolver.js';
import { clearRemoteModelQueue, drainRemoteModelQueue, enqueueRemoteEntityModel } from './RemoteEntityModelQueue.js';
import { triggerRemoteCombatActionOnState, resolveRemoteActionState, isOneShotRemoteMode, resolveRemoteActionCafCandidates, resolveRemoteLocomotionCafCandidates, pickRemoteIdleVariantCandidate } from './RemoteCombatAnimHelper.js';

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
    const removedLocal = [];
    const keptItems = [];
    for (const it of this.wasmSceneItems) {
      if (it) (it.isLocalSkinnedCharacter || it.isLocalAttachment ? removedLocal : keptItems).push(it);
    }
    this.wasmSceneItems = keptItems;
    if (removedLocal.length > 0) this._disposeSceneItemsGpu?.([removedLocal]);
    if (oldHandle > 0 && oldHandle !== skinned.instanceHandle) this.wasmClient.destroyAnimInstance?.(oldHandle);

    this.wasmLocalAnimHandle = Number(skinned.instanceHandle) || 0;
    this.wasmLocalBonePalette = skinned.bonePalette || null;
    this.wasmAnimDuration = skinned.duration || this.wasmAnimDuration || 5.0;
    const baseH = Number(skinned.heightScale);
    if (Number.isFinite(baseH) && baseH >= 0.7 && baseH <= 1.3) this._wasmBaseCharHeight = baseH;

    const newLocalStart = this.wasmSceneItems.length;
    for (const sl of skinned.slots) {
      if (!sl?.indices || (!sl?.vertices && !sl?.skinned64)) continue;
      const identityM = new Float32Array(16);
      Mat4.identity(identityM);
      const use64 = Boolean(sl.skinned64 && sl.skinned64.byteLength > 0);
      const mb = sl.materialBundle || null;
      this.wasmSceneItems.push({
        id: `wasm_anim_slot_${sl.slot}`, slotIndex: sl.slot, physEntityId: 100,
        name: sl.label || sl.name || `slot_${sl.slot}`,
        vertices: sl.vertices || new Float32Array(0), vertices64: use64 ? sl.skinned64 : null,
        indices: sl.indices, materialDescs: mb, submeshes: sl.submeshes || null,
        alphaTest: mb?.alphaTest ?? 0.0, twoSided: mb?.twoSided !== false, additive: Boolean(mb?.additive),
        opacity: Number.isFinite(mb?.opacity) ? mb.opacity : 1.0,
        specLevel: mb?.specLevel ?? 0.38, specShininess: mb?.specShininess ?? 42.0, selfIllum: mb?.selfIllum ?? 0.0,
        modelMatrix: identityM, bufferUsage: use64 ? 'static' : 'dynamic',
        isSkinned: true, isLocalSkinnedCharacter: true,
        animHandle: this.wasmLocalAnimHandle, bonePalette: this.wasmLocalBonePalette, isTerrain: false
      });
    }

    if (Array.isArray(skinned.attachments)) {
      for (let ai = 0; ai < skinned.attachments.length; ai++) {
        const att = skinned.attachments[ai];
        if (!att?.mesh?.indices || (!att?.mesh?.vertices && !att?.mesh?.vertices48)) continue;
        const attM = new Float32Array(16);
        Mat4.identity(attM);
        const m = att.materialBundle, op = m?.opacity ?? 1.0, at = m?.alphaTest ?? 0.0;
        this.wasmSceneItems.push({
          id: `wasm_local_att_${ai}_${att.itemId || ai}`, name: att.meshPath || att.kind || 'attachment',
          vertices: att.mesh.vertices, vertices48: att.mesh.vertices48 || null, indices: att.mesh.indices,
          materialDescs: m || null, submeshes: att.submeshes || att.mesh?.submeshes || null,
          twoSided: m?.twoSided !== false, additive: Boolean(m?.additive),
          isTransparent: Boolean(m?.isTransparent || m?.additive || (op < 0.999 && !(at > 0))), opacity: op, alphaTest: at,
          shaderName: m?.shaderName || '', specLevel: m?.specLevel ?? 0.35, specShininess: m?.specShininess ?? 42.0,
          selfIllum: m?.selfIllum ?? 0.0, fxName: att.fxName || '', bladeFx: att.bladeFx || '',
          enchantLevel: Number(att.enchantLevel) || 0, modelMatrix: attM, isAttachment: true, isLocalAttachment: true,
          attachKind: att.kind, attachBone: att.boneName, activeBone: att.activeBone, sheathedBone: att.sheathedBone,
          animHandle: this.wasmLocalAnimHandle, isTerrain: false
        });
      }
    }

    this.animationController?.configure?.({
      race: charInfo.race ?? 0, gender: charInfo.gender ?? 1, classId: charInfo.classId ?? 1,
      weaponType: (skinned.attachments || []).find((a) => a?.kind === 'weapon' && a?.weaponType)?.weaponType || '',
      state: this.animationController?.state || AnimState.IDLE, activeCafPath: skinned.activeCaf || '',
      durationSec: skinned.duration || 5.0, instanceHandle: this.wasmLocalAnimHandle
    });

    const newLocalItems = this.wasmSceneItems.slice(newLocalStart);
    if (typeof this._uploadWasmItemListGpu === 'function') this._uploadWasmItemListGpu(newLocalItems);
    else this._uploadWasmGpuResources();
    return true;
  },


  disposeRemoteEntityCaches() {
    const freedMeshes = new Set();
    const freedTex = new Set();
    const freeTex = (t) => {
      if (!t || t === this.envCubemapTex || freedTex.has(t)) return;
      freedTex.add(t);
      try { this.backend?.deleteTexture?.(t); } catch { }
    };
    const freePart = (part) => {
      if (!part) return;
      if (part.gpuMesh && !freedMeshes.has(part.gpuMesh)) {
        freedMeshes.add(part.gpuMesh);
        try { this.backend?.deleteBuffer?.(part.gpuMesh); } catch { }
      }
      freeTex(part.gpuTexture);
      if (part.gpuMaterial) {
        freeTex(part.gpuMaterial.diffuse);
        freeTex(part.gpuMaterial.normal);
        freeTex(part.gpuMaterial.specular);
        freeTex(part.gpuMaterial.emissive);
        freeTex(part.gpuMaterial.tintMask);
      }
      if (Array.isArray(part.gpuSubmeshes)) {
        for (const sm of part.gpuSubmeshes) {
          freeTex(sm?.gpuTexture);
          if (sm?.gpuMaterial) {
            freeTex(sm.gpuMaterial.diffuse);
            freeTex(sm.gpuMaterial.normal);
            freeTex(sm.gpuMaterial.specular);
            freeTex(sm.gpuMaterial.emissive);
            freeTex(sm.gpuMaterial.tintMask);
          }
        }
      }
    };
    if (this._remoteAnimInstances) {
      for (const st of this._remoteAnimInstances.values()) {
        if (st?.handle > 0) this.wasmClient?.destroyAnimInstance?.(st.handle);
      }
      this._remoteAnimInstances.clear();
    }
    if (this._remoteModelGpuCache) {
      for (const entry of this._remoteModelGpuCache.values()) {
        if (!entry) continue;
        if (entry.initialHandle > 0) this.wasmClient?.destroyAnimInstance?.(entry.initialHandle);
        const parts = Array.isArray(entry) ? entry : (entry.parts || []);
        for (const p of parts) freePart(p);
        for (const a of (entry.attachments || [])) freePart(a);
      }
      this._remoteModelGpuCache.clear();
    }
    if (this._remotePlateCache) {
      for (const pe of this._remotePlateCache.values()) {
        if (!pe) continue;
        if (pe.gpuMesh && !freedMeshes.has(pe.gpuMesh)) {
          freedMeshes.add(pe.gpuMesh);
          try { this.backend?.deleteBuffer?.(pe.gpuMesh); } catch { }
        }
        freeTex(pe.gpuTexture);
      }
      this._remotePlateCache.clear();
    }
    if (this._remoteSharedTexCache) {
      for (const gpuTex of this._remoteSharedTexCache.values()) freeTex(gpuTex);
      this._remoteSharedTexCache.clear();
    }
    clearRemoteModelQueue(this);
    this._remoteItemsByObjId?.clear?.();
    this._remoteSnapshotState?.clear?.();
    this._registeredRemotePhysIds?.clear?.();
    this.wasmRemoteItems = [];
    this._lastRemoteEntities = [];
    this.wasmClient?._entityMeshCache?.clear?.();
  },

  _drainRemoteModelQueue() {
    drainRemoteModelQueue(this);
  },

  setWasmRemoteEntities(entities) {
    if (!this.backend) return;
    if (!this._remotePlateCache) {
      this._remotePlateCache = new Map();
    }
    if (!this._remoteModelGpuCache) {
      this._remoteModelGpuCache = new Map();
    }
    if (!this._remoteSharedTexCache) {
      this._remoteSharedTexCache = new Map();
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
      // Remote NPCs & players are picked analytically via ray-sphere in pickWorldAtScreen;
      // do not register solid PE_STATIC boxes so players can walk past NPCs naturally without getting blocked.

      const equipSig = (!ent.isNpc && Array.isArray(ent.visibleItems))
        ? ent.visibleItems.filter((x) => (Number(x?.itemId) || 0) > 0).map((x) => `${Number(x?.slot) || 0}:${Number(x?.itemId) || 0}:${Number(x?.color) || 0}:${Number(x?.enchantLevel) || 0}`).sort().join(',')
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
            twoSided: part.twoSided !== false,
            additive: Boolean(part.additive),
            opacity: Number.isFinite(part.opacity) ? part.opacity : 1.0,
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
            id: `remote_att_${ent.objectId}_${ai}`, name: att.name || 'remote_attachment',
            gpuMesh: att.gpuMesh, gpuTexture: att.gpuTexture, gpuMaterial: att.gpuMaterial, gpuSubmeshes: att.gpuSubmeshes || null,
            shaderName: att.shaderName || 'Illum', specLevel: att.specLevel ?? 0.35, specShininess: att.specShininess ?? 42.0,
            selfIllum: att.selfIllum ?? 0.0, alphaTest: att.alphaTest ?? 0.0, twoSided: att.twoSided !== false,
            additive: Boolean(att.additive), isTransparent: Boolean(att.isTransparent || att.additive || (att.opacity < 0.999 && !(att.alphaTest > 0))), opacity: att.opacity ?? 1.0,
            fxName: att.fxName || '', bladeFx: att.bladeFx || '', enchantLevel: Number(att.enchantLevel) || 0,
            modelMatrix: new Float32Array(modelMatrix), parentModelMatrix: modelMatrix,
            isAttachment: true, attachKind: att.kind || 'weapon', attachBone: att.boneName,
            activeBone: att.activeBone, sheathedBone: att.sheathedBone, entityObjectId: ent.objectId,
            animHandle: rAnim.handle, isTerrain: false
          });
        }
      } else if (this.wasmClient?.resolveEntityMeshAsync && !this._remoteModelGpuCache.has(modelKey) && !this._remoteModelPending.has(modelKey)) {
        const px = this.charPos?.[0] ?? wx;
        const py = this.charPos?.[1] ?? gY;
        const pz = this.charPos?.[2] ?? wz;
        const distSq = (wx - px) * (wx - px) + (gY - py) * (gY - py) + (wz - pz) * (wz - pz);
        enqueueRemoteEntityModel(this, modelKey, ent, distSq);
      }

      const resolvedNpcName = ent.isNpc ? (this.wasmClient?.resolveNpcDisplayName?.(ent) || '') : '';
      const cleanNpcName = (resolvedNpcName && !/^#\d+$/.test(resolvedNpcName)) ? resolvedNpcName : '';
      const rawFallbackName = ent.name || `#${ent.objectId}`;
      const rawLabelText = cleanNpcName || rawFallbackName;
      const isInternalTriggerNpc = Boolean(
        ent.isNpc && (
          /^(?:ab\d+_|lf\d+_|df\d+_|id[a-z0-9]+_|fx_|eff_|light_|mist|system_|dummy_light|npc_[a-z0-9_]+_\d+$)/i.test(rawLabelText) ||
          /_(?:set_li|mistoff|ambient|trigger|sound|camera|light|collider)$/i.test(rawLabelText)
        )
      );
      if (isInternalTriggerNpc || (ent.isNpc && Number(ent.creatureType) === 34)) continue;
      const labelText = String(rawLabelText || '').trim();
      const playerLv = Number(this.localPlayerLevel || 1);
      const npMeta = resolveNpcNameplateMeta({ ...ent, resolvedName: labelText }, playerLv, this.wasmClient);
      if (ent.isNpc && /^quest\s*area$/i.test(String(npMeta.titleText || '').trim())) continue;
      const questMarker = resolveNpcQuestMarker(ent, {
        nearbyQuests: this._nearbyQuestsMap,
        activeQuests: this._activeQuestsMap,
        wasmClient: this.wasmClient
      });
      const isTarget = Number(ent.objectId) > 0 && Number(ent.objectId) === Number(this.selectedTargetObjectId || 0);
      const hpPct = isTarget ? Math.max(0, Math.min(100, Math.round(Number(ent.hpPct ?? 100)))) : 100;
      const cacheKey = `${npMeta.category}:${npMeta.nameColor}:${npMeta.rank}:${npMeta.serviceIcon}:${labelText}|${npMeta.titleText}|${questMarker}|${isTarget ? hpPct : '-'}`;
      let plateEntry = this._remotePlateCache.get(cacheKey);
      if (!plateEntry && typeof this.backend.createRawTexture === 'function') {
        let cleanTexDesc = renderAionNameplateRgba({
          name: labelText,
          title: npMeta.titleText,
          category: npMeta.category,
          nameColorOverride: npMeta.nameColor,
          rank: npMeta.rank,
          questMarker,
          serviceIcon: npMeta.serviceIcon,
          isTarget,
          hpPercent: hpPct,
          attitude: npMeta.attitude
        });
        if (!cleanTexDesc && this.wasmClient?.renderTextRgba) {
          const fallbackTxt = labelText.normalize ? labelText.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : labelText;
          const texDesc = this.wasmClient.renderTextRgba(fallbackTxt, 22, ent.isNpc ? 0x63F2C4FF : 0x84FF3AFF);
          if (texDesc && texDesc.rgbaData) {
            const cleanRgba = new Uint8Array(texDesc.rgbaData);
            for (let pi = 0; pi < cleanRgba.length; pi += 4) {
              if (cleanRgba[pi] === 6 && cleanRgba[pi + 1] === 14 && cleanRgba[pi + 2] === 24 && cleanRgba[pi + 3] === 165) {
                cleanRgba[pi] = 0; cleanRgba[pi + 1] = 0; cleanRgba[pi + 2] = 0; cleanRgba[pi + 3] = 0;
              }
            }
            cleanTexDesc = { ...texDesc, rgbaData: cleanRgba, clamp: true };
          }
        }
        if (cleanTexDesc && cleanTexDesc.rgbaData) {
          const h = (cleanTexDesc.hasTitle ? 0.38 : 0.25) + (cleanTexDesc.hasQuest ? 0.16 : 0.0) + (cleanTexDesc.isTarget ? 0.10 : 0.0);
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
      const hasDestFlag = (stateFlags & 4) !== 0;
      const hasVelFlag = (stateFlags & 8) !== 0;
      const isMovingNow = (stateFlags & 1) !== 0;
      const initYaw = (((heading || 0) * (Math.PI * 2.0)) / 120.0) + Math.PI * 0.5;
      if (!st) {
        const destDist = hasDestFlag ? Math.hypot(destX - srvX, destZ - srvZ) : 0;
        const rawVelMag = hasVelFlag ? Math.hypot(vx, vz) : 0;
        const estSpeed = rawVelMag > 0.2 ? Math.min(9.0, rawVelMag) : (destDist > 0 && destDist <= 9.0 ? 2.35 : 4.8);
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
          targetX: isMovingNow && hasDestFlag ? destX : srvX,
          targetY: isMovingNow && hasDestFlag ? destY : srvY,
          targetZ: isMovingNow && hasDestFlag ? destZ : srvZ,
          vx,
          vy,
          vz,
          heading,
          curYaw: initYaw,
          moveSpeed: estSpeed,
          moveTypeMask,
          stateFlags,
          glideFlag,
          timestampMs: tsMs,
          lastSrvPerfMs: nowPerf,
          elapsedSec: 0,
          actuallyMoving: isMovingNow,
          lastPhysSyncX: srvX,
          lastPhysSyncZ: srvZ
        };
        this._remoteSnapshotState.set(objectId, st);
      } else {
        const snapJumpSq = (srvX - st.wx) * (srvX - st.wx) + (srvZ - st.wz) * (srvZ - st.wz);
        const srvDeltaDist = Math.hypot(srvX - st.srvX, srvZ - st.srvZ);
        const dtSrvSec = st.lastSrvPerfMs > 0 ? ((nowPerf - st.lastSrvPerfMs) * 0.001) : 0;
        const packetUpdated = tsMs !== st.timestampMs || srvDeltaDist > 0.01;
        if (packetUpdated && dtSrvSec > 0.08 && dtSrvSec < 3.0 && srvDeltaDist > 0.15) {
          const measured = Math.max(1.4, Math.min(9.0, srvDeltaDist / dtSrvSec));
          st.moveSpeed = st.moveSpeed ? (st.moveSpeed * 0.45 + measured * 0.55) : measured;
        } else if (isMovingNow && hasDestFlag && !hasVelFlag) {
          const dDest = Math.hypot(destX - srvX, destZ - srvZ);
          if (dDest > 0.1 && dDest <= 9.0) st.moveSpeed = Math.min(st.moveSpeed || 2.35, 3.2);
        } else if (hasVelFlag) {
          const vm = Math.hypot(vx, vz);
          if (vm > 0.2) st.moveSpeed = Math.min(9.0, vm);
        }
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
        if (packetUpdated) {
          st.lastSrvPerfMs = nowPerf;
          st.elapsedSec = 0;
        }
        if (snapJumpSq > 225.0) {
          // True long-range teleport (>15m): snap cleanly
          st.wx = srvX;
          st.wy = srvY;
          st.wz = srvZ;
          st.curYaw = initYaw;
          st.elapsedSec = 0;
        }
        st.targetX = isMovingNow && hasDestFlag ? destX : srvX;
        st.targetY = isMovingNow && hasDestFlag ? destY : srvY;
        st.targetZ = isMovingNow && hasDestFlag ? destZ : srvZ;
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

  _syncRemoteLocomotionAnim(objectId, rAnim, movingNow, speedMag, nowPerfMs) {
    if (!rAnim || !rAnim.handle || !this.wasmClient?.switchAnimationClipAsync) return;
    const spec = rAnim.cachedModelRef?.animSpec;
    if (!spec) return;
    const curMode = rAnim.activeAnimMode || 'idle';
    const st = this._remoteSnapshotState?.get(objectId);
    const actionOverride = resolveRemoteActionState(st, rAnim, nowPerfMs, '');
    const actionSeq = st?._combatActionSeq || rAnim._combatActionSeq || 0;
    let desiredMode = curMode;
    if (actionOverride) {
      rAnim._stopPendingAtMs = 0;
      desiredMode = actionOverride;
    } else if (movingNow) {
      rAnim._stopPendingAtMs = 0;
      desiredMode = speedMag > 3.8 ? 'run' : 'walk';
    } else if (curMode !== 'idle') {
      if (!rAnim._stopPendingAtMs) { rAnim._stopPendingAtMs = nowPerfMs; return; }
      if ((nowPerfMs - rAnim._stopPendingAtMs) < 260) return;
      desiredMode = 'idle';
    }
    const replayOneShot = Boolean(actionOverride && isOneShotRemoteMode(desiredMode) && actionSeq !== rAnim._lastPlayedActionSeq);
    if (rAnim._animSwitchInFlight) return;
    if (desiredMode === curMode && !replayOneShot) {
      if (desiredMode === 'idle' && !actionOverride && !movingNow) {
        const variantCaf = pickRemoteIdleVariantCandidate(spec, rAnim, objectId, nowPerfMs);
        if (variantCaf) {
          rAnim._animSwitchInFlight = true;
          const targetHandle = rAnim.handle;
          this.wasmClient.switchAnimationClipAsync([variantCaf], { instanceHandle: targetHandle, layer: 0, blendSec: 0.35, loop: true }).then((res) => {
            const cur = this._remoteAnimInstances?.get(objectId);
            if (cur && cur.handle === targetHandle) {
              cur._animSwitchInFlight = false;
              if (res?.ok && res.duration) cur.duration = res.duration;
            }
          }).catch(() => {
            const cur = this._remoteAnimInstances?.get(objectId);
            if (cur) cur._animSwitchInFlight = false;
          });
        }
      }
      return;
    }
    rAnim._lastPlayedActionSeq = actionSeq;

    if (!this._remoteAnimClipCache) this._remoteAnimClipCache = new Map();
    const clipKey = `${spec.skeletonPath || spec.code || ''}|${desiredMode}`;
    if (this._remoteAnimClipCache.has(clipKey) && this._remoteAnimClipCache.get(clipKey) === null) {
      rAnim.activeAnimMode = desiredMode;
      return;
    }

    const cachedClip = this._remoteAnimClipCache.get(clipKey);
    const candidates = cachedClip
      ? [cachedClip]
      : (resolveRemoteActionCafCandidates(spec, desiredMode) || resolveRemoteLocomotionCafCandidates(spec, desiredMode));
    if (!candidates || candidates.length === 0) return;

    rAnim._animSwitchInFlight = true;
    const targetHandle = rAnim.handle;
    this.wasmClient.switchAnimationClipAsync(candidates, {
      instanceHandle: targetHandle,
      layer: 0,
      blendSec: isOneShotRemoteMode(desiredMode) ? 0.08 : 0.16,
      loop: !isOneShotRemoteMode(desiredMode)
    }).then((res) => {
      const cur = this._remoteAnimInstances?.get(objectId);
      if (cur && cur.handle === targetHandle) {
        cur._animSwitchInFlight = false;
        cur.activeAnimMode = desiredMode;
        if (res?.ok && res.duration) cur.duration = res.duration;
      }
      if (res?.ok && res.cafPath) {
        this._remoteAnimClipCache.set(clipKey, res.cafPath);
      } else if (!cachedClip) {
        this._remoteAnimClipCache.set(clipKey, null);
      }
    }).catch(() => {
      const cur = this._remoteAnimInstances?.get(objectId);
      if (cur) cur._animSwitchInFlight = false;
    });
  },

  _applyRemoteTransformState(objectId, st) {
    const isMoving = Boolean(st.actuallyMoving || ((st.stateFlags & 1) !== 0));
    const isGlide = (st.stateFlags & 2) !== 0;
    const yawRad = Number.isFinite(st.curYaw) ? st.curYaw : ((((st.heading || 0) * (Math.PI * 2.0)) / 120.0) + Math.PI * 0.5);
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
      const isMovingFlag = (st.stateFlags & 1) !== 0;
      const isGlide = (st.stateFlags & 2) !== 0;
      const isFall = (st.stateFlags & 32) !== 0;
      const hasDest = (st.stateFlags & 4) !== 0;
      const hasVel = (st.stateFlags & 8) !== 0;
      const goalX = isMovingFlag && hasDest ? st.destX : st.srvX;
      const goalY = isMovingFlag && hasDest ? st.destY : st.srvY;
      const goalZ = isMovingFlag && hasDest ? st.destZ : st.srvZ;
      const toGoalX = goalX - st.wx;
      const toGoalY = goalY - st.wy;
      const toGoalZ = goalZ - st.wz;
      const distToGoal = Math.hypot(toGoalX, toGoalZ);

      let movedNow = false;
      let moveVx = 0;
      let moveVz = 0;
      let activeSpeed = 0;

      if (isMovingFlag && hasVel && !hasDest && st.elapsedSec < 2.5) {
        const velMag = Math.hypot(st.vx, st.vz);
        if (velMag > 0.05) {
          st.elapsedSec += dtSec;
          st.wx += st.vx * dtSec;
          st.wz += st.vz * dtSec;
          const nextY = st.wy + st.vy * dtSec;
          st.wy = (isGlide || isFall) ? nextY : this._sampleRemoteGroundY(st.wx, st.wz, nextY, false);
          moveVx = st.vx;
          moveVz = st.vz;
          activeSpeed = velMag;
          movedNow = true;
        }
      } else if (!isMovingFlag && distToGoal <= 0.6) {
        st.wx = goalX;
        st.wz = goalZ;
        st.wy = (isGlide || isFall) ? goalY : this._sampleRemoteGroundY(st.wx, st.wz, goalY, false);
      } else if (distToGoal > 0.04) {
        const baseSpd = isGlide ? 9.0 : Math.max(1.6, Math.min(9.0, st.moveSpeed || 2.4));
        // Gentle catch-up if slightly behind server anchor while never teleporting
        const catchup = distToGoal > 3.0 ? Math.min(1.5, 1.0 + (distToGoal - 3.0) * 0.12) : 1.0;
        const effSpeed = baseSpd * catchup;
        const step = Math.min(distToGoal, effSpeed * dtSec);
        const ratio = step / distToGoal;
        st.wx += toGoalX * ratio;
        st.wz += toGoalZ * ratio;
        const interpY = st.wy + toGoalY * ratio;
        st.wy = (isGlide || isFall) ? interpY : this._sampleRemoteGroundY(st.wx, st.wz, interpY, false);
        moveVx = toGoalX;
        moveVz = toGoalZ;
        activeSpeed = effSpeed;
        movedNow = true;
      } else if (distToGoal > 0.001) {
        st.wx = goalX;
        st.wz = goalZ;
        st.wy = (isGlide || isFall) ? goalY : this._sampleRemoteGroundY(st.wx, st.wz, goalY, false);
      }

      st.actuallyMoving = movedNow;
      const desiredYaw = movedNow
        ? Math.atan2(moveVx, moveVz)
        : ((((st.heading || 0) * (Math.PI * 2.0)) / 120.0) + Math.PI * 0.5);
      if (!Number.isFinite(st.curYaw)) {
        st.curYaw = desiredYaw;
      } else {
        let diffYaw = desiredYaw - st.curYaw;
        while (diffYaw > Math.PI) diffYaw -= Math.PI * 2;
        while (diffYaw < -Math.PI) diffYaw += Math.PI * 2;
        const turnAlpha = Math.min(1.0, dtSec * 10.0);
        st.curYaw += diffYaw * turnAlpha;
      }

      this._applyRemoteTransformState(objectId, st);

      const rAnim = this._remoteAnimInstances?.get(objectId);
      if (rAnim) {
        this._syncRemoteLocomotionAnim(objectId, rAnim, movedNow, activeSpeed, nowPerfMs);
      }
    }
  },


  triggerRemoteCombatAction(objectId, action, durationSec = 0.85, nowMs = null) {
    return triggerRemoteCombatActionOnState(this, objectId, action, durationSec, nowMs);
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
    const eye = typeof toRgb === 'function' ? toRgb(appearance.eyeRGB) : null;
    const lip = typeof toRgb === 'function' ? toRgb(appearance.lipRGB) : null;
    let updated = false;
    for (const item of (this.wasmSceneItems || [])) {
      if (!item?.isLocalSkinnedCharacter) continue;
      const mats = [item.gpuMaterial, ...(Array.isArray(item.gpuSubmeshes) ? item.gpuSubmeshes.map((sm) => sm.gpuMaterial) : [])];
      for (const gm of mats) {
        if (!gm || !gm.tintMask) continue;
        if (skin) gm.tintSkin = skin;
        if (hair) gm.tintHair = hair;
        if (eye) gm.tintEye = eye;
        if (lip) gm.tintLip = lip;
        updated = true;
      }
    }
    if (this.applyCharacterBoneCustomSliders?.(appearance)) {
      updated = true;
    }
    return updated;
  },

  refreshRemoteNameplates() {
    if (!Array.isArray(this._lastRemoteEntities) || this._lastRemoteEntities.length === 0) return false;
    if (this._plateRefreshQueued) return true;
    this._plateRefreshQueued = true;
    const run = () => {
      this._plateRefreshQueued = false;
      if (Array.isArray(this._lastRemoteEntities) && this._lastRemoteEntities.length > 0) {
        this.setWasmRemoteEntities(this._lastRemoteEntities);
      }
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
    else run();
    return true;
  }

};
