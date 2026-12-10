// frontend/js/scene/subsystems/SceneWasmRenderer.js
// Main requestAnimationFrame loop, CSM shadow passes, instanced/skinned rendering & frame telemetry.

import { Mat4 } from '../Math3D.js';
import { computeCsmCascades } from '../../ral/ShadowCascadeHelper.js';
import { computeTimeOfDayAndWeatherLighting, applyEntityVfxStateToLighting } from '../EnvironmentWeatherController.js';
import { emitEquippedItemVfxStep } from '../EquipmentVfxHelper.js';

export const sceneWasmRendererMethods = {
  _frameLoop() {
    if (!this.running || this.isPaused) return;
    requestAnimationFrame(() => this._frameLoop());

    const now = performance.now();
    const dtMs = Math.max(0.1, now - this.lastFrameTime);
    this.lastFrameTime = now;
    if (this.lighting) {
      this.lighting.timeSec = now * 0.001;
    }

    // Update Input-to-Frame latency if an input arrived before this frame
    if (this._pendingInputForFrame && this._lastInputPerfTs > 0) {
      const inToFrame = Math.max(0, now - this._lastInputPerfTs);
      const t = this.inputTelemetry;
      t.inputToFrameLatencyMs = Number(inToFrame.toFixed(3));
      t.avgInputToFrameMs = Number(((t.avgInputToFrameMs * Math.max(0, t.totalEventsProcessed - 1) + inToFrame) / Math.max(1, t.totalEventsProcessed)).toFixed(3));
      this._pendingInputForFrame = false;
    }

    // Decoupled simulation update (capped at 100ms to prevent spiral of death on tab switch)
    const simDtSec = Math.min(0.1, (now - this.lastSimTime) * 0.001);
    this.lastSimTime = now;
    this._updateSimulation(simDtSec);
    this.visualEffects?.update?.(simDtSec);

    // Render frame and measure CPU frame submission cost
    const cpuStart = performance.now();
    this._render();
    const cpuElapsed = Math.max(0.05, performance.now() - cpuStart);

    // Record frame time in zero-allocation ring buffer
    this.frameTimeRing[this.frameTimeIndex] = dtMs;
    this.frameTimeIndex = (this.frameTimeIndex + 1) % 120;
    if (this.frameTimeCount < 120) this.frameTimeCount++;

    if (dtMs > 33.4) {
      this.metrics.droppedFrames += 1;
    }

    // Recompute aggregated telemetry every 15 frames (~8 times/sec) with zero heap allocations
    if ((this.frameTimeIndex & 15) === 0 && this.frameTimeCount > 0) {
      // Recompute real FPS, P95/P99 frame times, GPU timer query, triangles & resident counts using pre-allocated scratch
      let sum = 0;
      let maxDt = 0;
      const nFrames = this.frameTimeCount;
      const scratch = this.frameTimeScratch || (this.frameTimeScratch = new Float32Array(120));
      for (let i = 0; i < nFrames; i++) {
        const v = this.frameTimeRing[i];
        scratch[i] = v;
        sum += v;
        if (v > maxDt) maxDt = v;
      }
      const sortedView = scratch.subarray(0, nFrames);
      sortedView.sort();
      const p95Dt = sortedView[Math.min(nFrames - 1, Math.floor(nFrames * 0.95))];
      const p99Dt = sortedView[Math.min(nFrames - 1, Math.floor(nFrames * 0.99))];
      const avg = sum / nFrames;
      const fps = Math.round(1000 / Math.max(0.1, avg));
      const low1Fps = Math.round(1000 / Math.max(avg, p99Dt || maxDt));

      this.metrics.fps = fps;
      this.metrics.avgFrameTimeMs = Number(avg.toFixed(2));
      this.metrics.frameTimeMs = avg.toFixed(1);
      this.metrics.p95FrameTimeMs = Number(p95Dt.toFixed(2));
      this.metrics.p99FrameTimeMs = Number(p99Dt.toFixed(2));
      this.metrics.low1PercentFps = low1Fps;
      this.metrics.low1Percent = low1Fps;
      this.metrics.cpuFrameTimeMs = Number(cpuElapsed.toFixed(2));
      const realGpuMs = this.backend?.lastGpuFrameTimeMs;
      this.metrics.gpuFrameTimeMs = Number.isFinite(realGpuMs) ? Number(realGpuMs.toFixed(2)) : null;
      this.metrics.triangles = Number(this.backend?.frameTriangles || 0);

      if (typeof performance !== 'undefined' && performance.memory && performance.memory.usedJSHeapSize) {
        this.metrics.memoryUsageMb = Number((performance.memory.usedJSHeapSize / (1024 * 1024)).toFixed(1));
      }

      const streamStats = this.worldStreamer?.getStats?.() || {};
      const cullStats = this.visibilityCuller?.getStats?.() || {};
      this.metrics.drawCalls = this._lastFrameDrawCalls || 1;
      this.metrics.instancedBatches = streamStats.instancedBatches || 0;
      this.metrics.activeChunks = streamStats.activeChunks || 0;
      this.metrics.loadedTerrainTiles = streamStats.loadedTerrainTiles || 0;
      this.metrics.renderedInstances = streamStats.renderedInstances || 0;
      this.metrics.frustumCulled = cullStats.frustumCulled || 0;
      this.metrics.occlusionCulled = cullStats.occlusionCulled || 0;
      this.metrics.lodCulled = cullStats.lodCulled || 0;
      this.metrics.backendType = this.backend?.type || 'WebGPU';
      this.metrics.freeCamera = Boolean(this.freeCameraEnabled);
      this.metrics.worldPos = this.freeCameraEnabled && this.freeCameraPos
        ? [Math.round(this.freeCameraPos[0]), Math.round(-this.freeCameraPos[2]), Math.round(this.freeCameraPos[1])]
        : [Math.round(this.charPos[0]), Math.round(-this.charPos[2]), Math.round(this.charPos[1])];
      this.metrics.gpuStats = typeof this.backend?.getResourceStats === 'function'
        ? this.backend.getResourceStats()
        : null;
      this.metrics.residentTextures = Number(this.metrics.gpuStats?.activeTextures || 0);
      this.metrics.pendingAssets = Number(streamStats.pendingUploads || 0) + Number(this.worldStreamer?._pendingGeomQueue?.length || 0);
      this.metrics.preloadStats = this.wasmClient?.preloadManager?.getStats?.() || null;
      this.metrics.wasmMemory = typeof this.wasmClient?.getMemoryDiagnostics === 'function'
        ? this.wasmClient.getMemoryDiagnostics()
        : null;
      this.metrics.vramMb = this.metrics.gpuStats
        ? Number(((this.metrics.gpuStats.totalVramBytes || 0) / (1024 * 1024)).toFixed(1))
        : (this.metrics.vramMb ?? 8.0);
      this.metrics.graphicsProfile = this.graphicsProfile || {
        activePreset: this.graphicsQuality,
        renderScale: this.renderScale
      };
      this.metrics.inputLatency = {
        ...this.inputTelemetry,
        networkRttMs: this.metrics.networkRttMs ?? null
      };
      this.onMetrics(this.metrics);
    }
  },

  _render() {
    if (!this.backend || this.backend.disposed) return;

    this._syncCanvasResolution(false);
    const width = this.canvas.width;
    const height = this.canvas.height;

    if (this.engineMode === 'WASM_CRYENGINE') {
      if (this.wasmAutoRotate) {
        this.azimuth = (this.azimuth + 0.14) % 360.0;
      }
      const animNow = performance.now();
      const animDt = this._lastWasmAnimNow > 0 ? Math.min(0.1, (animNow - this._lastWasmAnimNow) * 0.001) : 0.0;
      const animNowSec = animNow * 0.001;
      this._lastWasmAnimNow = animNow;
      if (this.activeCutscene && !this.activeCutscene.isMovie && this.wasmClient?.movieStep) {
        const stillPlaying = this.wasmClient.movieStep(animDt);
        const csState = this.wasmClient.movieGetState?.() || null;
        this._activeCutsceneState = csState;
        if (csState) {
          for (const cue of (csState.audioCues || [])) {
            if (cue?.filename) this.wasmClient.playSound2D?.(cue.filename, cue.volume ?? 1.0, false);
          }
          if (typeof this.onCutsceneFrame === 'function') this.onCutsceneFrame(csState);
        }
        if (!stillPlaying || csState?.finished) {
          this.stopCryMovieCutscene(true);
        }
      }
      const localHandle = this.wasmLocalAnimHandle || 0;
      const hasLocalGpuSkin = this.wasmSceneItems?.some((it) => it.isLocalSkinnedCharacter && it.gpuMesh?.vertexStride === 64);
      const hasLocalCpuSkin = this.wasmSceneItems?.some((it) => it.isSkinned && !it.isCga && !it.entityObjectId && it.gpuMesh?.gpuVertexBuffer && it.gpuMesh.vertexStride !== 64);
      if (this.wasmClient && this.wasmAnimEnabled && (hasLocalGpuSkin || hasLocalCpuSkin)) {
        const dur = Math.max(0.05, this.wasmAnimDuration || 5.0);
        const animSpeed = this.animationController ? (this.animationController.speed ?? 1.0) : 1.0;
        const scaledDt = animDt * animSpeed;
        this.wasmAnimTimeSec = this.animationController
          ? this.animationController.step(animDt)
          : ((this.wasmAnimTimeSec + scaledDt) % dur);
        this.wasmClient.updateAnimation(scaledDt > 0 ? scaledDt : this.wasmAnimTimeSec, {
          instanceHandle: localHandle,
          advance: scaledDt > 0,
          cpuSkin: Boolean(hasLocalCpuSkin)
        });
        if (hasLocalGpuSkin && typeof this.wasmClient.getInstanceBonePalette === 'function') {
          const pal = this.wasmClient.getInstanceBonePalette(localHandle, false);
          if (pal) this.wasmLocalBonePalette = pal;
        }
        for (let i = 0; i < this.wasmSceneItems.length; i++) {
          const it = this.wasmSceneItems[i];
          if (!it.isLocalSkinnedCharacter && (!it.isSkinned || it.isCga || it.entityObjectId)) continue;
          if (it.gpuMesh?.vertexStride === 64) {
            it.bonePalette = this.wasmLocalBonePalette;
          } else if (typeof this.backend.updateBuffer === 'function' && it.gpuMesh?.gpuVertexBuffer) {
            const vView = this.wasmClient.getSlotVerticesView(it.slotIndex, localHandle);
            if (vView) {
              this.backend.updateBuffer(it.gpuMesh.gpuVertexBuffer, vView, 0, 'vertex');
            }
          }
        }
      }
      this._updateCameraMatrices(width, height);
      if (this.wasmClient && this.soundBridge) {
        const eye = this.lighting?.cameraPos || [0, 6, 12];
        const fx = this.target[0] - eye[0];
        const fy = this.target[1] - eye[1];
        const fz = this.target[2] - eye[2];
        const fLen = Math.hypot(fx, fy, fz) || 1.0;
        this.wasmClient.setAudioListener(eye, [fx / fLen, fy / fLen, fz / fLen], [0, 1, 0]);
        this.soundBridge.drainWasmCommands();
        this.soundBridge.updateMusicSystem?.(animDt);
        this.soundBridge.updateAmbientSpots?.(this.charPos || eye)?.catch?.(() => {});
      }
      if (this.decalManager) {
        if (this.selectedTargetObjectId) {
          if (this.localPlayerObjectId && this.selectedTargetObjectId === Number(this.localPlayerObjectId)) {
            this.decalManager.upsertDecal('target_ring', {
              x: this.charPos[0],
              y: this.charPos[1],
              z: this.charPos[2],
              sampleHeight: (x, z) => this._sampleRemoteGroundY(x, z, this.charPos[1], false)
            });
          } else {
            const tgtSt = this._remoteSnapshotState?.get(this.selectedTargetObjectId);
            if (tgtSt) {
              this.decalManager.upsertDecal('target_ring', {
                x: tgtSt.wx,
                y: tgtSt.wy,
                z: tgtSt.wz,
                sampleHeight: (x, z) => this._sampleRemoteGroundY(x, z, tgtSt.wy, false)
              });
            }
          }
        }
        this.decalManager.update(animDt, (x, z) => this._sampleRemoteGroundY(x, z, this.charPos[1], false));
      }
      if (this.combatTextManager) {
        const eye = this.lighting?.cameraPos || [0, 6, 12];
        this.combatTextManager.update(animDt, eye);
      }
      this.visualEffects?.update?.(animDt * 1000);
      const wasmLighting = this.lighting || {
        sunDir: [0.45, 0.78, 0.42],
        sunColor: [1.18, 1.12, 1.02],
        ambientColor: [0.36, 0.42, 0.54],
        fogColor: [0.05, 0.09, 0.16],
        fogDensity: 0.0022,
        cameraPos: [0, 6, 12],
        specularStrength: 0.35,
        shininess: 48.0,
        gamma: 2.2
      };
      // Continuous TimeEnvOption time-of-day interpolation + SM_WEATHER atmosphere modulation on world maps
      if (!this.wasmCameraPreset && this._baseEnvironmentLighting) {
        const tod = computeTimeOfDayAndWeatherLighting(
          this._baseEnvironmentLighting,
          Number.isFinite(Number(this.gameTimeMinutes)) ? Number(this.gameTimeMinutes) : 720,
          Number(this.weatherCode) || 0,
          { weatherEnabled: this.weatherEffectsEnabled !== false }
        );
        wasmLighting.sunDir = tod.sunDir;
        wasmLighting.sunColor = tod.sunColor;
        wasmLighting.ambientColor = tod.ambientColor;
        wasmLighting.fogColor = tod.fogColor;
        if (this.fogEnabled !== false) wasmLighting.fogDensity = tod.fogDensity;
        this.vfxSystem?.setWeather?.(tod.weather.precipKind, tod.weather.precipIntensity, this.charPos || wasmLighting.cameraPos);
      }
      if (!this.wasmCameraPreset) {
        this.vfxSystem?.updateSpatialFocus?.(this.charPos || wasmLighting.cameraPos);
        const eyeY = Number(wasmLighting.cameraPos?.[1]);
        const waterY = Number(this.activeWaterSurfaceY);
        const isUnderwater = Number.isFinite(waterY) && Number.isFinite(eyeY) && eyeY < (waterY - 0.05);
        this._isCameraUnderwater = isUnderwater;
        if (isUnderwater) {
          wasmLighting.fogColor = [0.05, 0.23, 0.33];
          wasmLighting.fogDensity = Math.max(Number(wasmLighting.fogDensity) || 0, 0.036);
          wasmLighting.ambientColor = [0.14, 0.42, 0.54];
          wasmLighting.sunColor = [0.36, 0.78, 0.88];
        }
      } else {
        this._isCameraUnderwater = false;
      }
      wasmLighting.shadows = this.shadowsEnabled !== false;
      wasmLighting.normalMapping = this.normalMappingEnabled !== false;
      wasmLighting.specularMapping = this.specularMappingEnabled !== false;
      wasmLighting.ambientOcclusion = this.ambientOcclusionEnabled !== false;
      wasmLighting.waterQuality = this.waterQuality || 'HIGH';
      wasmLighting.envCubemap = this.envCubemapTex || null;
      if (this.colorGrading) {
        wasmLighting.colorGrading = this.colorGrading;
        wasmLighting.gamma = this.colorGrading.gamma ?? 2.2;
        this.backend?.setColorGrading?.(this.colorGrading);
      }

      const opaqueItems = this._opaqueItemsScratch || (this._opaqueItemsScratch = []);
      const transparentItems = this._transparentItemsScratch || (this._transparentItemsScratch = []);
      opaqueItems.length = 0;
      transparentItems.length = 0;
      const dyChar = Number.isFinite(this.wasmCharHomeCenterY) ? (this.charPos[1] - this.wasmCharHomeCenterY) : 0;
      const yawC = Math.cos(this.charRotY || 0);
      const yawS = Math.sin(this.charRotY || 0);
      const eyeCam = this.lighting?.cameraPos || [0, 6, 12];
      const billYaw = Math.atan2(eyeCam[0] - this.charPos[0], eyeCam[2] - this.charPos[2]);
      const bC = Math.cos(billYaw);
      const bS = Math.sin(billYaw);
      const activePointLights = this.vfxSystem?.getNearestPointLights(eyeCam, 4) || [];
      if (wasmLighting) {
        wasmLighting.pointLights = activePointLights;
      }

      // Extract view frustum planes before culling remote NPCs, animations & attachments
      const hasFrustumCuller = Boolean(this.visibilityCuller?.extractFrustumPlanes && this.viewProjMatrix);
      if (hasFrustumCuller) {
        this.visibilityCuller.extractFrustumPlanes(this.viewProjMatrix);
      }

      // Evaluate animated .cga props & remote skeletons using CharacterLODManager distance cadence
      if (this.wasmClient && this.wasmAnimEnabled && this.charLodManager) {
        const steppedCgaHandles = this._cgaHandlesScratch || (this._cgaHandlesScratch = new Set());
        steppedCgaHandles.clear();
        for (let i = 0; i < (this.wasmSceneItems?.length || 0); i++) {
          const item = this.wasmSceneItems[i];
          if (!item.isCga || !item.animHandle) continue;
          const dist = Math.hypot(
            (item.modelMatrix?.[12] || 0) - eyeCam[0],
            (item.modelMatrix?.[13] || 0) - eyeCam[1],
            (item.modelMatrix?.[14] || 0) - eyeCam[2]
          );
          const lod = this.charLodManager.evaluateEntityLod(dist, { isLocalPlayer: false });
          item._lodVisible = lod.visible;
          item._lodCastShadow = lod.castShadow;
          if (lod.visible && (animNowSec - (item.lastAnimEvalSec || 0)) >= lod.animIntervalSec) {
            if (item.freezePose) {
              if (!item._poseFrozenEvaluated) {
                this.wasmClient.updateAnimation(0.0, { instanceHandle: item.animHandle, advance: false, cpuSkin: false });
                item.bonePalette = this.wasmClient.getInstanceBonePalette?.(item.animHandle, true) || item.bonePalette;
                item._poseFrozenEvaluated = true;
              }
            } else {
              if (!steppedCgaHandles.has(item.animHandle)) {
                steppedCgaHandles.add(item.animHandle);
                const dtEval = item.lastAnimEvalSec > 0 ? Math.min(0.25, animNowSec - item.lastAnimEvalSec) : animDt;
                this.wasmClient.updateAnimation(dtEval, { instanceHandle: item.animHandle, advance: true, cpuSkin: false });
              }
              item.bonePalette = this.wasmClient.getInstanceBonePalette?.(item.animHandle, true) || item.bonePalette;
            }
            item.lastAnimEvalSec = animNowSec;
          }
        }
        if (this._remoteSnapshotState || this.wasmClient?.initialized) {
          this.updateRemoteDeadReckoning(animNow);
        }
        if (this._remoteAnimInstances && this._remoteAnimInstances.size > 0) {
          for (const rAnim of this._remoteAnimInstances.values()) {
            const wp = rAnim.entityWorldPos || [0, 0, 0];
            const dist = Math.hypot(wp[0] - eyeCam[0], wp[1] - eyeCam[1], wp[2] - eyeCam[2]);
            const lod = this.charLodManager.evaluateEntityLod(dist, { isLocalPlayer: false });
            const inFrustum = !hasFrustumCuller || dist <= 4.0 || this.visibilityCuller.testSphereFrustum(wp[0], wp[1] + 1.0, wp[2], 3.2);
            rAnim.lod = lod;
            rAnim._inFrustum = inFrustum;
            rAnim._dist = dist;
            if (rAnim.handle > 0 && lod.visible && inFrustum && (animNowSec - (rAnim.lastEvalSec || 0)) >= lod.animIntervalSec) {
              const dtEval = rAnim.lastEvalSec > 0 ? Math.min(0.25, animNowSec - rAnim.lastEvalSec) : animDt;
              this.wasmClient.updateAnimation(dtEval, { instanceHandle: rAnim.handle, advance: true, cpuSkin: false });
              rAnim.bonePalette = this.wasmClient.getInstanceBonePalette?.(rAnim.handle, true) || rAnim.bonePalette;
              rAnim.lastEvalSec = animNowSec;
            }
          }
        }
      }

      const sMulLocal = this.wasmLocalCharScaleMul || 1.0;
      const localCharWorldMatrix = new Float32Array([
        yawC * sMulLocal, 0, -yawS * sMulLocal, 0,
        0, sMulLocal, 0, 0,
        yawS * sMulLocal, 0, yawC * sMulLocal, 0,
        this.charPos[0], dyChar, this.charPos[2], 1
      ]);
      // Prepare scene item transforms first so CSM shadow passes see accurate character & prop transforms
      const renderLists = [this.wasmSceneItems || [], this.wasmRemoteItems || []];
      for (const items of renderLists) {
        const isRemoteList = items === this.wasmRemoteItems;
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          if (!item.gpuMesh) continue;
          item._hiddenThisFrame = false;
          const rAnim = (item.entityObjectId != null && this._remoteAnimInstances)
            ? this._remoteAnimInstances.get(item.entityObjectId)
            : null;
          if (rAnim) {
            if (rAnim.lod && !rAnim.lod.visible) continue;
            if (rAnim._inFrustum === false) continue;
            if (item.isAttachment && rAnim.lod && !rAnim.lod.renderAttachments) continue;
            if (this.worldStreamer?.isPointHiddenByVisArea?.(rAnim.entityWorldPos)) continue;
          } else if (isRemoteList) {
            const rx = item.billboardAnchor ? item.billboardAnchor[0] : (item.modelMatrix?.[12] || 0);
            const ry = item.billboardAnchor ? item.billboardAnchor[1] : (item.modelMatrix?.[13] || 0);
            const rz = item.billboardAnchor ? item.billboardAnchor[2] : (item.modelMatrix?.[14] || 0);
            if (this.worldStreamer?.isPointHiddenByVisArea?.([rx, ry, rz])) continue;
            const rdx = rx - eyeCam[0], rdy = ry - eyeCam[1], rdz = rz - eyeCam[2];
            const rDistSq = rdx * rdx + rdy * rdy + rdz * rdz;
            const maxSq = item.isBillboard ? (38.0 * 38.0) : (85.0 * 85.0);
            if (rDistSq > maxSq) continue;
            if (hasFrustumCuller && rDistSq > 16.0 && !this.visibilityCuller.testSphereFrustum(rx, ry + (item.isBillboard ? 0 : 1.0), rz, item.isBillboard ? 1.8 : 3.2)) {
              continue;
            }
          }
          if (item.isCga && item._lodVisible === false) continue;

          if (item.isLocalPlayer) {
            const m = item.modelMatrix;
            m[0] = yawC;  m[1] = 0; m[2] = -yawS; m[3] = 0;
            m[4] = 0;     m[5] = 1; m[6] = 0;     m[7] = 0;
            m[8] = yawS;  m[9] = 0; m[10] = yawC; m[11] = 0;
            m[12] = this.charPos[0]; m[13] = this.charPos[1]; m[14] = this.charPos[2]; m[15] = 1;
          } else if (item.isLocalPlayerNameplate) {
            const m = item.modelMatrix;
            m[0] = bC;  m[1] = 0; m[2] = -bS; m[3] = 0;
            m[4] = 0;   m[5] = 1; m[6] = 0;   m[7] = 0;
            m[8] = bS;  m[9] = 0; m[10] = bC; m[11] = 0;
            m[12] = this.charPos[0]; m[13] = this.charPos[1] + 2.15; m[14] = this.charPos[2]; m[15] = 1;
          } else if (item.isAttachment) {
            const parentMat = item.isLocalAttachment ? localCharWorldMatrix : item.parentModelMatrix;
            if (parentMat) {
              const effHandle = rAnim ? (rAnim.handle || rAnim.cachedModelRef?.initialHandle || 0) : item.animHandle;
              const localAnimSt = String(this.animationController?.state || '').toUpperCase();
              const activeCaf = String(this.animationController?.activeCafPath || '');
              const hasActiveCombatClip = /(?:cidle|cattack|cskill|ccast|create_001)/i.test(activeCaf);
              const useActiveBone = item.attachKind === 'wing' || Boolean(item.forceActiveBone)
                ? true
                : (item.isLocalAttachment && hasActiveCombatClip && (
                    localAnimSt === 'COMBAT_IDLE'
                    || localAnimSt === 'ATTACK'
                    || localAnimSt === 'CAST'
                    || localAnimSt === 'CLASS_SHOWCASE'
                  ));
              const targetBone = item.attachKind === 'wing'
                ? (item.attachBone || 'Wing_bone')
                : (useActiveBone
                    ? (item.activeBone || item.attachBone || 'Rhand_bone')
                    : (item.sheathedBone !== undefined && item.sheathedBone !== null ? item.sheathedBone : (item.attachBone || 'Rback_bone')));
              if (!targetBone) {
                // Sheathed harp stick or intentionally hidden offhand attachment
                item._hiddenThisFrame = true;
                continue;
              }
              const isOffOrShield = /shield|lhand|lback|back_bone/i.test(targetBone);
              const readBone = (bn) => {
                if (!this.wasmClient?.getInstanceBoneMatrix) return null;
                if (effHandle > 0) return this.wasmClient.getInstanceBoneMatrix(effHandle, bn, this._attachmentTmpBoneMat);
                if (item.isLocalAttachment && effHandle === 0) return this.wasmClient.getInstanceBoneMatrix(0, bn, this._attachmentTmpBoneMat);
                return null;
              };
              let bm = readBone(targetBone);
              if (!bm || Math.abs(bm[13]) < 0.25) {
                bm = readBone(isOffOrShield ? 'Lback_bone' : 'Rback_bone') || readBone(isOffOrShield ? 'Bip01 L Hand' : 'Bip01 R Hand') || bm;
              }
              if (bm && Math.abs(bm[13]) >= 0.25) {
                if (!useActiveBone && item.attachKind === 'shield' && /back_bone/i.test(targetBone)) {
                  // Clear back armor thickness so curved sheathed shields rest cleanly outside the torso
                  bm[14] -= 0.065;
                }
                Mat4.multiply(item.modelMatrix, parentMat, bm);
              } else {
                const fb = this._attachmentTmpBoneMat || new Float32Array(16);
                fb.set(isOffOrShield
                  ? [0, -1, 0, 0, 0, 0, -1, 0, 1, 0, 0, 0, 0.0, 1.32, -0.15, 1]
                  : [0.40, 0.67, -0.62, 0, 0.81, 0.06, 0.59, 0, 0.43, -0.74, -0.52, 0, 0.16, 1.10, 0.14, 1]);
                Mat4.multiply(item.modelMatrix, parentMat, fb);
              }
            }
          } else if (item.isSkinned && !item.isCga && !item.entityObjectId) {
            const m = item.modelMatrix;
            m.set(localCharWorldMatrix);
          } else if (item.isSkinned && rAnim) {
            item.bonePalette = rAnim.bonePalette;
          } else if (item.isRemoteEntity) {
            if (!Number.isFinite(item.basePosY)) item.basePosY = item.modelMatrix[13];
            item.modelMatrix[13] = item._isMoving
              ? item.basePosY
              : item.basePosY + Math.sin(animNow * 0.0024 + (item.animPhase || i)) * 0.018;
          } else if (item.isBillboard) {
            const m = item.modelMatrix;
            if (Array.isArray(item.billboardAnchor)) {
              const ax = item.billboardAnchor[0], ay = item.billboardAnchor[1], az = item.billboardAnchor[2];
              const rYaw = Math.atan2(eyeCam[0] - ax, eyeCam[2] - az);
              const rc = Math.cos(rYaw), rs = Math.sin(rYaw);
              m[0] = rc;  m[1] = 0; m[2] = -rs; m[3] = 0;
              m[4] = 0;   m[5] = 1; m[6] = 0;   m[7] = 0;
              m[8] = rs;  m[9] = 0; m[10] = rc; m[11] = 0;
              m[12] = ax; m[13] = ay; m[14] = az; m[15] = 1;
            } else {
              m[0] = bC;  m[1] = 0; m[2] = -bS; m[3] = 0;
              m[4] = 0;   m[5] = 1; m[6] = 0;   m[7] = 0;
              m[8] = bS;  m[9] = 0; m[10] = bC; m[11] = 0;
              m[12] = this.charPos[0];
              m[13] = (this.wasmCharBaseBounds ? this.wasmCharBaseBounds[4] : 2.0) + dyChar + 0.34;
              m[14] = this.charPos[2];
              m[15] = 1;
            }
          }
          if (item.isTransparent || item.depthWrite === false) {
            const dx = item.modelMatrix[12] - eyeCam[0];
            const dy = item.modelMatrix[13] - eyeCam[1];
            const dz = item.modelMatrix[14] - eyeCam[2];
            item._sortDistSq = dx * dx + dy * dy + dz * dz;
            transparentItems.push(item);
          } else {
            opaqueItems.push(item);
          }
        }
      }

      const focusVec = [
        (this.target?.[0] ?? 0) - eyeCam[0],
        0,
        (this.target?.[2] ?? 0) - eyeCam[2]
      ];
      if (this.worldStreamer) {
        this.worldStreamer.update(eyeCam, focusVec);
      }

      const wantHdrPost = this.postProcessEnabled !== false && this.postProcessMode !== 'minimal' && this.postProcessMode !== 'standard';
      // Dedicated dark-sapphire front studio pass for HUD circular face portrait & Profile [P] 3D full-body preview (zero flicker: world pass immediately overwrites swapchain)
      if (this._needStudioPortraitCapture && !this.wasmCameraPreset && localCharWorldMatrix) {
        this._studioPortraitWarmup = (this._studioPortraitWarmup || 0) + 1;
        if (this._studioPortraitWarmup >= 2) {
          this._renderStudioPortraitPass?.(opaqueItems, transparentItems, localCharWorldMatrix, wantHdrPost);
        }
      }

      // 0. 2-Cascade CSM Shadow Passes (0..28m near every frame; 28..160m far throttled to 1/4 frames or >1.5m move for steady 60+ FPS)
      if (this.shadowsEnabled !== false && typeof this.backend.beginShadowPass === 'function') {
        const csm = computeCsmCascades({
          cameraPos: eyeCam,
          focusDir: focusVec,
          sunDir: wasmLighting.sunDir,
          splits: [28.0, 160.0],
          shadowResolution: 2048,
          zeroToOneDepth: this.backend.type === 'WebGPU'
        });
        this._csmFrameCounter = (this._csmFrameCounter || 0) + 1;
        const farMoved = !this._lastFarCsmCamPos || Math.hypot(
          eyeCam[0] - this._lastFarCsmCamPos[0],
          eyeCam[2] - this._lastFarCsmCamPos[2]
        ) > 1.5;
        const updateFarCascade = farMoved || (this._csmFrameCounter % 4 === 1);
        if (updateFarCascade) {
          this._lastFarCsmCamPos = [eyeCam[0], eyeCam[1], eyeCam[2]];
        }
        const maxCascade = updateFarCascade ? 2 : 1;
        for (let ci = 0; ci < maxCascade; ci++) {
          if (this.backend.beginShadowPass(ci, csm.matrices[ci], csm.splits[ci])) {
            this.worldStreamer?.renderShadowCasters?.(this.backend, csm.matrices[ci], wasmLighting, ci === 0 ? 32.0 : 165.0);
            for (let i = 0; i < opaqueItems.length; i++) {
              const item = opaqueItems[i];
              if (item.unlit || item.isBillboard || item.isLocalPlayerNameplate) continue;
              if (item.isCga && item._lodCastShadow === false) continue;
              if (item.entityObjectId != null) {
                if (ci > 0) continue;
                const rAnim = this._remoteAnimInstances?.get(item.entityObjectId) || null;
                if (rAnim?.lod && !rAnim.lod.castShadow) continue;
              }
              const shadowLighting = item.bonePalette
                ? { ...wasmLighting, bonePalette: item.bonePalette }
                : wasmLighting;
              this.backend.drawIndexed(item.gpuMesh, item.modelMatrix, csm.matrices[ci], shadowLighting, null);
            }
            this.backend.endShadowPass?.();
          }
        }
      }

      this.backend.beginFrame([0.04, 0.07, 0.12, 1.0], 1.0, { postProcess: wantHdrPost });

      let totalDrawCalls = 0;

      // 1. Render SkyBox (centered on eye, depthWrite=false, unlit)
      for (let i = 0; i < (this.wasmSkyboxItems?.length || 0); i++) {
        const sb = this.wasmSkyboxItems[i];
        if (!sb.gpuMesh) continue;
        sb.modelMatrix[12] = eyeCam[0];
        sb.modelMatrix[13] = eyeCam[1];
        sb.modelMatrix[14] = eyeCam[2];
        this.backend.drawIndexed(
          sb.gpuMesh,
          sb.modelMatrix,
          this.viewProjMatrix,
          {
            ...wasmLighting,
            fogDensity: 0.0,
            ignoreFog: 1.0,
            unlitMode: 2.0,
            depthWrite: false,
            opacity: 1.0,
            alphaTest: 0.0,
            hasTexture: sb.gpuTexture ? 1.0 : 0.0
          },
          sb.gpuMaterial || sb.gpuTexture || null
        );
        totalDrawCalls++;
      }

      // 2. Render SkyDome (gently rotating multi-layer horizon clouds around eye, blended smoothly at horizon)
      const skyAngle = animNow * 0.000010;
      for (let i = 0; i < (this.wasmSkydomeItems?.length || 0); i++) {
        const sd = this.wasmSkydomeItems[i];
        if (!sd.gpuMesh) continue;
        const m = sd.modelMatrix;
        m[12] = eyeCam[0];
        m[13] = eyeCam[1] - 10.0;
        m[14] = eyeCam[2];
        const drawDomeLayer = (ang, sub, texOrMat, opacityVal) => {
          const sc = Math.cos(ang), ss = Math.sin(ang);
          m[0] = sc;  m[2] = -ss;
          m[8] = ss;  m[10] = sc;
          this.backend.drawIndexed(
            sd.gpuMesh,
            m,
            this.viewProjMatrix,
            {
              ...wasmLighting,
              fogDensity: Math.max(0.00012, (Number(wasmLighting.fogDensity) || 0) * 0.22),
              ignoreFog: 0.45,
              unlitMode: 2.0,
              depthWrite: false,
              twoSided: true,
              opacity: opacityVal,
              alphaTest: 0.0,
              hasTexture: texOrMat ? 1.0 : 0.0
            },
            texOrMat,
            sub || null
          );
          totalDrawCalls++;
        };
        if (Array.isArray(sd.gpuSubmeshes) && sd.gpuSubmeshes.length > 0) {
          for (let si = 0; si < sd.gpuSubmeshes.length; si++) {
            const sm = sd.gpuSubmeshes[si];
            const layerAng = skyAngle * (si === 0 ? 0.6 : 1.4);
            const layerOp = si === 0 ? 1.0 : (Number.isFinite(sm.opacity) ? Math.min(0.95, sm.opacity) : 0.92);
            drawDomeLayer(layerAng, sm, sm.gpuMaterial || sm.gpuTexture || sd.gpuMaterial || sd.gpuTexture || null, layerOp);
          }
        } else {
          drawDomeLayer(skyAngle, null, sd.gpuMaterial || sd.gpuTexture || null, sd.opacity ?? 1.0);
        }
      }

      // 2b. Full-map spatial streaming, terrain tiles, GPU instancing & Frustum/LOD/Hi-Z culling
      if (this.worldStreamer) {
        const visArea = this.worldStreamer.activeVisArea || this.worldStreamer.getActiveVisArea?.(eyeCam);
        const isInteriorVis = Boolean(visArea && visArea.affectedBySun === false && Array.isArray(visArea.ambientColor));
        const streamerLighting = isInteriorVis
          ? {
              ...wasmLighting,
              ambientColor: visArea.ambientColor.map((c) => Math.max(0.06, Math.pow(Math.max(0.02, Math.min(1.0, c)), 2.2) * 0.65)),
              sunColor: [0.18, 0.18, 0.20]
            }
          : wasmLighting;
        totalDrawCalls += this.worldStreamer.render(this.backend, this.viewProjMatrix, streamerLighting, this.visibilityCuller);
      }

      if (this.decalManager) {
        const dItems = this.decalManager.getRenderItems();
        for (let di = 0; di < dItems.length; di++) transparentItems.push(dItems[di]);
      }
      if (this.combatTextManager) {
        const sItems = this.combatTextManager.getRenderItems();
        for (let si = 0; si < sItems.length; si++) transparentItems.push(sItems[si]);
      }
      transparentItems.sort((a, b) => (b._sortDistSq || 0) - (a._sortDistSq || 0));

      for (const bucket of [opaqueItems, transparentItems]) {
        for (let i = 0; i < bucket.length; i++) {
          const item = bucket[i];
          if (item.isLocalSkinnedCharacter && this.hideLocalHelmet && (item.slotIndex === 1 || /helmet|hat|headgear/i.test(item.name || ''))) {
            continue;
          }
          if (item.isLocalAttachment && this.hideLocalHelmet && /helmet|hat|headgear|crown|circlet/i.test(`${item.attachKind || ''} ${item.name || ''}`)) {
            continue;
          }
          if (item.isLocalAttachment && this.hideLocalManteau && /wing|cloak|manteau|cape/i.test(`${item.attachKind || ''} ${item.name || ''}`)) {
            continue;
          }
          const rawBaseLighting = {
            ...wasmLighting,
            specularStrength: this.specularMappingEnabled === false ? 0.0 : (item.specLevel ?? wasmLighting.specularStrength ?? 0.32),
            shininess: item.specShininess ?? wasmLighting.shininess ?? 36.0,
            emissiveStrength: item.selfIllum ?? 0.0,
            ambientColor: item.ambientColor || wasmLighting.ambientColor,
            ignoreFog: Number.isFinite(item.ignoreFog) ? item.ignoreFog : (item.unlit ? 1.0 : 0.0),
            unlitMode: Number.isFinite(item.unlitMode) ? item.unlitMode : (item.unlit ? 2.0 : 0.0),
            depthWrite: item.depthWrite !== false,
            additive: Boolean(item.additive),
            alphaTest: Number(item.alphaTest || 0.0),
            opacity: Number.isFinite(item.opacity) ? item.opacity : 1.0,
            tint: item.tint || null,
            dyeColor: item.dyeColor || null,
            // only skinned character parts carry a reliable flag; everything else stays double-sided
            twoSided: item.isSkinned ? item.twoSided !== false : true,
            shaderName: item.materialDescs?.shaderName || item.shaderName || 'Illum',
            waterTint: item.materialDescs?.waterTint || null,
            hasTexture: item.gpuTexture ? 1.0 : 0.0,
            bonePalette: item.bonePalette || null
          };
          const entVfxState = item.vfxState
            || (item.isLocalSkinnedCharacter || item.isLocalAttachment ? this.localEntityVfxState : null)
            || (item.serverObjId ? this._remoteSnapshotState?.get(Number(item.serverObjId))?.vfxState : null);
          const baseLighting = entVfxState ? applyEntityVfxStateToLighting(rawBaseLighting, entVfxState, now) : rawBaseLighting;
          if (Array.isArray(item.gpuSubmeshes) && item.gpuSubmeshes.length > 0) {
            for (const sm of item.gpuSubmeshes) {
              this.backend.drawIndexed(
                item.gpuMesh,
                item.modelMatrix,
                this.viewProjMatrix,
                {
                  ...baseLighting,
                  shaderName: sm.shaderName || baseLighting.shaderName,
                  specularStrength: Number.isFinite(sm.specLevel) ? sm.specLevel : baseLighting.specularStrength,
                  shininess: Number.isFinite(sm.specShininess) ? sm.specShininess : baseLighting.shininess,
                  emissiveStrength: Number.isFinite(sm.selfIllum) ? sm.selfIllum : baseLighting.emissiveStrength,
                  twoSided: sm.twoSided ?? baseLighting.twoSided,
                  additive: Boolean(sm.additive ?? baseLighting.additive),
                  opacity: Number.isFinite(sm.opacity) ? sm.opacity : baseLighting.opacity,
                  alphaTest: Number.isFinite(sm.alphaTest) ? sm.alphaTest : baseLighting.alphaTest,
                  hasTexture: sm.gpuTexture ? 1.0 : baseLighting.hasTexture
                },
                sm.gpuMaterial || sm.gpuTexture || item.gpuMaterial || item.gpuTexture || null,
                sm
              );
              totalDrawCalls++;
            }
          } else {
            this.backend.drawIndexed(
              item.gpuMesh,
              item.modelMatrix,
              this.viewProjMatrix,
              baseLighting,
              item.gpuMaterial || item.gpuTexture || null
            );
            totalDrawCalls++;
          }
        }
      }
      if (this.vfxSystem) {
        const vfxNowMs = (typeof performance !== 'undefined' ? performance.now() : Date.now());
        emitEquippedItemVfxStep(this.vfxSystem, this.wasmSceneItems, null, vfxNowMs, this);
        if (Array.isArray(this.wasmRemoteItems) && this.wasmRemoteItems.length > 0) {
          emitEquippedItemVfxStep(this.vfxSystem, this.wasmRemoteItems, null, vfxNowMs, this._remoteEquipVfxState || (this._remoteEquipVfxState = {}));
        }
        totalDrawCalls += this.vfxSystem.render(this.backend, this.viewProjMatrix, wasmLighting, eyeCam);
      }
      this._lastFrameDrawCalls = totalDrawCalls;
      this.metrics.drawCalls = totalDrawCalls;
      this.backend.endFrame();
      if (typeof this._pendingScreenshotCb === 'function') {
        const cb = this._pendingScreenshotCb;
        this._pendingScreenshotCb = null;
        try { cb(); } catch { }
      }
      if (!this._frontPortraitCaptured && this.wasmCameraPreset && /camera_select|camera_custom/i.test(this.wasmCameraPreset.name || '')) {
        const hasLocalChar = this.wasmSceneItems?.some((it) => it.isLocalSkinnedCharacter);
        if (hasLocalChar) {
          this._portraitWarmupFrames = (this._portraitWarmupFrames || 0) + 1;
          if (this._portraitWarmupFrames >= 3 && this.captureFrontPortraitSnapshot?.()) {
            this._frontPortraitCaptured = true;
          }
        }
      }
      this._flushPendingPortraits();
      return;
    }

    this.backend.beginFrame([0.04, 0.05, 0.08, 1.0]);
    this.metrics.drawCalls = 0;
    this.backend.endFrame();
  }

};
