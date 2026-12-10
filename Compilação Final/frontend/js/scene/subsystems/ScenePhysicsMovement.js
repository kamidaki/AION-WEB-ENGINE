// frontend/js/scene/subsystems/ScenePhysicsMovement.js
// Player movement simulation, flight/glide/windstreams, decals, combat text, cutscenes & world origin.

import { CursorState } from '../../ui/CursorManager.js';
import { AnimState } from '../AnimationController.js';
import {
  smoothApproachAngleRad,
  stepSmoothCameraZoom,
  stepAutoFollowCamera,
  computeEffectiveMoveSpeed,
  stepFootstepAudio,
  sampleWaterSurfaceAt,
  updateSwimmingAndBreath
} from './SceneLocomotionFeel.js';

export const scenePhysicsMovementMethods = {
  toggleFlightMode(forceFlying = null) {
    const nextFly = forceFlying === null ? (this._flyMode === 1 ? 0 : 1) : (forceFlying ? 1 : 0);
    if (this._flyMode === nextFly) return this._flyMode;
    if (forceFlying === null && nextFly === 1 && this.cryUi?.refreshFlyGaugeHud?.()?.canFly === false) return this._flyMode;
    this._flyMode = nextFly;
    this.isFlying = nextFly === 1;
    this.isGliding = nextFly === 2;
    this.onEmotionAction?.(nextFly === 1 ? 13 : 14); // FLY = 13, LAND = 14
    if (nextFly === 1) {
      this.soundBridge?.triggerMood?.('flight', 15.0);
      this.soundBridge?.playWingDeploy?.(0.46);
      this.vfxSystem?.spawnBurst?.({
        pos: [this.charPos[0], this.charPos[1] + 1.25, this.charPos[2]],
        count: 14, color: [0.78, 0.90, 1.0], speed: 2.2, life: 0.65, size: 0.45, additive: true
      });
      this.animationController?.setState?.(AnimState.FLY_IDLE);
    } else {
      this.soundBridge?.triggerMood?.('peace', 0);
      this.animationController?.setState?.(AnimState.IDLE);
    }
    return this._flyMode;
  },

  _isInsideNoGlideArea(wx, wz) {
    for (const z of (this.noGlideZones || [])) {
      if (wx >= z.minX && wx <= z.maxX && wz >= z.minZ && wz <= z.maxZ) return true;
    }
    return false;
  },

  _sampleWaterSurfaceAt(wx, wz) {
    return sampleWaterSurfaceAt(this, wx, wz);
  },

  _updateSwimmingAndBreath(dtSec, waterY, movingNow = false) {
    return updateSwimmingAndBreath(this, dtSec, waterY, movingNow);
  },

  startGlide() {
    if (this.isSwimming || this._flyMode === 2 || this._flyMode === 1) return false;
    if (this._isInsideNoGlideArea(this.charPos[0], this.charPos[2])) return false;
    this._flyMode = 2;
    this.isFlying = false;
    this.isGliding = true;
    this.onEmotionAction?.(46); // START_GLIDE = 46
    this.soundBridge?.playWingDeploy?.(0.42);
    this.vfxSystem?.spawnBurst?.({
      pos: [this.charPos[0], this.charPos[1] + 1.2, this.charPos[2]],
      count: 10, color: [0.80, 0.92, 1.0], speed: 1.8, life: 0.55, size: 0.40, additive: true
    });
    this._glideTrailAccum = 0;
    this.animationController?.setState?.(AnimState.GLIDE);
    return true;
  },

  stopGlide(emitPacket = true) {
    if (this._flyMode !== 2) return false;
    this._flyMode = 0;
    this.isFlying = false;
    this.isGliding = false;
    if (emitPacket) this.onEmotionAction?.(47); // STOP_GLIDE = 47
    this.animationController?.setState?.(AnimState.IDLE);
    return true;
  },

  async startWindstreamAsync(seqPath, teleportId = 0) {
    if (!this.wasmClient?.pathLoadSeqFromPakAsync || !seqPath) return false;
    const ok = await this.wasmClient.pathLoadSeqFromPakAsync(seqPath);
    if (!ok) return false;
    const dur = Math.max(0.5, this.wasmClient.pathGetSeqDuration() || 5.0);
    this._inWindstream = { seqPath, teleportId, elapsedSec: 0, durationSec: dur };
    this._flyMode = 1;
    this.onWindstreamStep?.('ENTER', teleportId, 0);
    return true;
  },

  startWindstreamFromLoaded(teleportId = 0, durationSec = null) {
    const dur = Math.max(0.5, Number(durationSec || this.wasmClient?.pathGetSeqDuration?.() || 5.0));
    this._inWindstream = { seqPath: '', teleportId, elapsedSec: 0, durationSec: dur };
    this._flyMode = 1;
    this.onWindstreamStep?.('ENTER', teleportId, 0);
    return true;
  },

  setSelectedTargetDecal(target = null) {
    const objId = Number(target?.objectId || 0);
    this.selectedTargetObjectId = objId;
    if (!objId) {
      this.decalManager?.removeDecal?.('target_ring');
      return false;
    }
    const isSelf = Boolean(this.localPlayerObjectId && objId === Number(this.localPlayerObjectId));
    const st = isSelf ? null : this._remoteSnapshotState?.get(objId);
    const wx = isSelf ? this.charPos[0] : (st ? st.wx : (Number(target?.x) || 0));
    const wz = isSelf ? this.charPos[2] : (st ? st.wz : -(Number(target?.y) || 0));
    const wy = isSelf ? this.charPos[1] : (st ? st.wy : (Number(target?.z) || this.charPos[1]));
    const colorRgb = isSelf ? [116, 232, 134] : ((target?.isNpc && target?.isHostile) ? [246, 86, 72] : [255, 224, 96]);
    this.decalManager?.upsertDecal?.('target_ring', {
      x: wx,
      y: wy,
      z: wz,
      radius: Math.max(1.1, Number(target?.boundRadius) || 1.45),
      variant: 'target',
      colorRgb,
      sampleHeight: (x, z) => this._sampleRemoteGroundY(x, z, wy, false)
    });
    return true;
  },

  setGroundAoEReticle(wx, wy, wz, radius = 4.0) {
    this.decalManager?.upsertDecal?.('aoe_reticle', {
      x: wx,
      y: wy,
      z: wz,
      radius,
      variant: 'aoe',
      colorRgb: [96, 198, 255],
      spinRadPerSec: -0.75,
      sampleHeight: (x, z) => this._sampleRemoteGroundY(x, z, wy, false)
    });
  },

  clearGroundAoEReticle() {
    this.decalManager?.removeDecal?.('aoe_reticle');
  },

  spawnCombatText({ text = '', objectId = 0, x = null, y = null, z = null, kind = 'hit' } = {}) {
    if (!this.combatTextManager || !text) return null;
    if (!this.combatTextManager.wasmClient && this.wasmClient) this.combatTextManager.wasmClient = this.wasmClient;
    if (!this.combatTextManager.backend && this.backend) this.combatTextManager.backend = this.backend;
    let tx = Number(x);
    let ty = Number(y);
    let tz = Number(z);
    if (!Number.isFinite(tx) || !Number.isFinite(tz)) {
      if (this.localPlayerObjectId && Number(objectId) === Number(this.localPlayerObjectId)) {
        tx = this.charPos[0];
        ty = this.charPos[1] + 2.1;
        tz = this.charPos[2];
      } else {
        const st = objectId ? this._remoteSnapshotState?.get(Number(objectId)) : null;
        if (objectId && !st) return null;
        tx = st ? st.wx : this.charPos[0];
        ty = st ? (st.wy + 2.15) : (this.charPos[1] + 2.15);
        tz = st ? st.wz : this.charPos[2];
      }
    }
    return this.combatTextManager.spawn({ text, x: tx, y: Number.isFinite(ty) ? ty : 2.1, z: tz, kind });
  },


  _raycastEnvSkipDynamic(origin, dir, maxDist, livingId = -1) {
    if (!this.wasmClient?.initialized || typeof this.wasmClient.raycastWorld !== 'function') return null;
    const len = Math.hypot(dir[0], dir[1], dir[2]);
    if (len < 1e-6) return null;
    const ux = dir[0] / len;
    const uy = dir[1] / len;
    const uz = dir[2] / len;
    let ox = origin[0];
    let oy = origin[1];
    let oz = origin[2];
    let rem = maxDist;
    for (let step = 0; step < 6 && rem > 0.05; step++) {
      const hit = this.wasmClient.raycastWorld([ox, oy, oz], [ux, uy, uz], rem);
      if (!hit?.hit || !Array.isArray(hit.hitPos)) return null;
      const isDynamicSelf = !hit.isTerrain && (
        hit.entityId === 100
        || (livingId >= 0 && hit.entityId === livingId)
        || hit.entityId >= 2000
      );
      if (!isDynamicSelf) return hit;
      const adv = Math.max(0.15, (Number(hit.distance) || 0) + 0.08);
      ox += ux * adv;
      oy += uy * adv;
      oz += uz * adv;
      rem -= adv;
    }
    return null;
  },

  _isBarrierColliderLabel(label) {
    const s = String(label || '');
    if (/vis_?occluder|portal_?plane|trigger_?box|cam_?col|cam_?block|nocollid|windbox|sound_?area/i.test(s)) return false;
    return /(?:^|\/)(?:col_|nowalk_)|_col(?:_|\.)|collision_wall|walk_obstacle|phys_proxy/i.test(s);
  },

  _probeWallHit(fromX, fromY, fromZ, dirX, dirZ, stepDist, livingId = -1) {
    if (!this.wasmClient?.initialized || typeof this.wasmClient.raycastWorld !== 'function') return null;
    const probeDist = Math.max(0.68, stepDist + 0.44);
    const rightX = -dirZ;
    const rightZ = dirX;
    // Start horizontal probes above CryEngine Aion staircase riser height (0.58m) to avoid false stops on steps/curbs
    const heights = [0.58, 0.96, 1.34, 1.65];
    const offsets = [-0.30, 0.0, 0.30];
    for (let hi = 0; hi < heights.length; hi++) {
      const py = fromY + heights[hi];
      for (let oi = 0; oi < offsets.length; oi++) {
        const lat = offsets[oi];
        const hit = this._raycastEnvSkipDynamic(
          [fromX + rightX * lat, py, fromZ + rightZ * lat],
          [dirX, 0, dirZ],
          probeDist,
          livingId
        );
        if (hit?.hit && !hit.isTerrain) {
          const ny = Math.abs(Number(hit.hitNormal?.[1]) || 0);
          if (ny < 0.62 || this._isBarrierColliderLabel(hit.label)) return hit;
        }
      }
    }
    const diagCos = 0.927;
    const diagSin = 0.375;
    for (const sgn of [-1, 1]) {
      const ddx = dirX * diagCos - dirZ * diagSin * sgn;
      const ddz = dirX * diagSin * sgn + dirZ * diagCos;
      for (const hOff of [0.66, 1.28]) {
        const hit = this._raycastEnvSkipDynamic([fromX, fromY + hOff, fromZ], [ddx, 0, ddz], probeDist * 0.9, livingId);
        if (hit?.hit && !hit.isTerrain) {
          const ny = Math.abs(Number(hit.hitNormal?.[1]) || 0);
          if (ny < 0.62 || this._isBarrierColliderLabel(hit.label)) return hit;
        }
      }
    }
    return null;
  },

  _isPathBlockedByWall(fromX, fromY, fromZ, dirX, dirZ, stepDist, livingId = -1) {
    const probe = typeof this._probeWallHit === 'function' ? this._probeWallHit : scenePhysicsMovementMethods._probeWallHit;
    return Boolean(probe.call(this, fromX, fromY, fromZ, dirX, dirZ, stepDist, livingId));
  },

  setPendingCombatIntent(intent) {
    this._pendingCombatIntent = (intent && Number(intent.targetId) && typeof intent.execute === 'function')
      ? { targetId: Number(intent.targetId), kind: intent.kind || 'attack', range: Math.max(1.8, Number(intent.range) || 2.6), startedMs: performance.now(), execute: intent.execute }
      : null;
  },
  clearPendingCombatIntent() { this._pendingCombatIntent = null; },
  faceWorldPoint(wx, wz) {
    if (!this.charPos || !Number.isFinite(wx) || !Number.isFinite(wz)) return;
    const dx = wx - this.charPos[0], dz = wz - this.charPos[2];
    if (dx * dx + dz * dz > 1e-4) this.charRotY = Math.atan2(dx, dz);
  },
  _syncImmediateMoveToServer(mask = 0x00) {
    if (typeof this.onWasmPlayerMoved !== 'function' || !this.charPos) return;
    const a = this.charRotY - Math.PI * 0.5;
    const h = Math.round((((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) * (120 / (Math.PI * 2))) & 0xFF;
    this.onWasmPlayerMoved(this.charPos[0], -this.charPos[2], this.charPos[1], h, mask, this._flyMode || 0);
  },

  _sampleWalkableGroundY(wx, wz, refY = 0) {
    const baseY = Number.isFinite(refY) ? refY : (Number(this.charPos?.[1]) || 0);
    if (this.engineMode === 'WASM_CRYENGINE' && this.wasmClient?.initialized && typeof this.wasmClient.raycastWorld === 'function') {
      let probeY = baseY + 1.65;
      for (let step = 0; step < 4; step++) {
        const hit = this._raycastEnvSkipDynamic([wx, probeY, wz], [0, -1, 0], 10.0, this._livingEntityId ?? -1);
        if (!hit?.hit || !Array.isArray(hit.hitPos)) break;
        const isBarrier = /nowalk_obstacle|collision_wall|occluder/i.test(hit.label || '');
        const ny = Number(hit.hitNormal?.[1]) || 0;
        if (!isBarrier && (hit.isTerrain || ny >= 0.35)) {
          if (Math.abs(hit.hitPos[1] - baseY) <= 3.5) {
            return hit.hitPos[1];
          }
          break;
        }
        probeY = hit.hitPos[1] - 0.25;
      }
    }
    let sampled = NaN;
    if (this.engineMode === 'WASM_CRYENGINE' && this.worldStreamer) {
      sampled = this.worldStreamer.sampleHeight(wx, wz);
    } else if (this.engineMode === 'WASM_CRYENGINE' && this.terrainSampler) {
      sampled = this.terrainSampler.sampleHeight(wx, -wz);
    } else if (this.engineMode === 'WASM_CRYENGINE' && this.wasmTerrainMesh) {
      const gY = this.wasmClient?.constructor?.sampleHeightFromTerrainMesh?.(this.wasmTerrainMesh, wx, wz);
      if (Number.isFinite(gY) && gY !== 0) {
        sampled = this.wasmCharHomeCenterY
          ? (this.wasmCharHomeCenterY + (gY - this.wasmCharHomeGroundY))
          : gY;
      }
    } else if (typeof this.sampleTerrainHeight === 'function') {
      sampled = this.sampleTerrainHeight(wx, wz);
    }
    if (Number.isFinite(sampled) && Math.abs(sampled - baseY) <= 4.0) {
      return sampled;
    }
    return baseY;
  },

  setWasmWorldOrigin(spawnEv, localObjectId = null) {
    if (!spawnEv) return;
    if (localObjectId != null || spawnEv.objectId != null) {
      this.localPlayerObjectId = Number(localObjectId ?? spawnEv.objectId ?? 0) || 0;
    }
    this.wasmCameraPreset = null;
    this._wasmParallaxX = 0;
    this._wasmParallaxY = 0;
    this.wasmAutoRotate = false;
    this.wasmCharHomeCenterY = 0;
    this.moveDestination = null;
    this._wasMovingLocally = false;
    this._lastNetMoveSentMs = 0;
    this.freeCameraEnabled = false;
    this.freeCameraPos = null;
    const wx = Number(spawnEv.x || 0);
    const wz = -(Number(spawnEv.y || 0));
    const rawZ = Number(spawnEv.z);
    let groundY = Number.isFinite(rawZ) ? rawZ : 0;
    let sampled = NaN;
    if (this.worldStreamer) {
      sampled = this.worldStreamer.sampleHeight(wx, wz);
    } else if (this.wasmClient && this.wasmTerrainMesh) {
      sampled = this.wasmClient.constructor.sampleHeightFromTerrainMesh(this.wasmTerrainMesh, wx, wz);
    }
    if (Number.isFinite(sampled) && sampled > 0.1 && (!Number.isFinite(rawZ) || Math.abs(rawZ) < 0.01 || Math.abs(sampled - rawZ) <= 2.5 || rawZ < sampled - 0.25)) {
      groundY = rawZ < sampled - 0.25 ? (sampled + 0.08) : sampled;
    }
    this.wasmCharHomeGroundY = groundY;
    this.charPos = [wx, groundY, wz];
    this.charRotY = (((Number(spawnEv.heading) || 0) * (Math.PI * 2.0)) / 120.0) + Math.PI * 0.5;
    this.distance = 8.5;
    this._targetDistance = 8.5;
    this.elevation = 20.0;
    this.wasmWorldOrigin = {
      worldId: spawnEv.worldId || 0,
      x: Number(spawnEv.x || 0),
      y: Number(spawnEv.y || 0),
      z: Number(spawnEv.z || 0),
      heading: Number(spawnEv.heading || 0)
    };
    this._springCamReset = true;
    this._jumpLatch = false;
    if (this.engineMode === 'WASM_CRYENGINE' && this.wasmClient?.initialized && typeof this.wasmClient.createLivingPlayer === 'function') {
      this.worldStreamer?.updatePhysicsAround?.(this.charPos);
      // Spawn slightly above floor plane (+0.08m) so PE_LIVING capsule never starts embedded in a floor trimesh
      this._livingEntityId = this.wasmClient.createLivingPlayer([this.charPos[0], this.charPos[1] + 0.08, this.charPos[2]], 0.4, 1.8);
    }
  },


  async startCryMovieCutscene(cutsceneEv = {}) {
    if (!this.wasmClient?.initialized) return { started: false, isMovie: Boolean(cutsceneEv.isMovie) };
    const isMovie = Boolean(cutsceneEv.isMovie);
    const cutsceneId = Number(cutsceneEv.cutsceneId || 0) >>> 0;
    const objectId = Number(cutsceneEv.objectId || 0) >>> 0;
    const questId = Number(cutsceneEv.questId || 0) >>> 0;
    const canSkip = cutsceneEv.canSkip !== false;

    if (typeof this.wasmClient.ensureMovieCatalogsAsync === 'function') {
      await this.wasmClient.ensureMovieCatalogsAsync().catch(() => {});
    }
    const meta = this.wasmClient.movieLookup?.(cutsceneId, isMovie) || null;
    if (isMovie) {
      this.activeCutscene = { isMovie: true, cutsceneId, objectId, questId, canSkip, movieFile: meta?.file || '' };
      this._activeCutsceneState = { playing: true, isMovie: true, cutsceneId, objectId, questId, canSkip, movieFile: meta?.file || '', letterbox: true, subtitleText: '' };
      if (typeof this.onCutsceneFrame === 'function') this.onCutsceneFrame(this._activeCutsceneState);
      return { started: true, isMovie: true, movieFile: meta?.file || '' };
    }
    const played = this.wasmClient.moviePlay?.({ cutsceneId, isMovie: false, objectId, questId, canSkip });
    if (!played) return { started: false, isMovie: false };
    const st = this.wasmClient.movieGetState?.() || null;
    this.activeCutscene = { isMovie: false, cutsceneId, objectId, questId, canSkip, meta };
    this._activeCutsceneState = st;
    if (st && typeof this.onCutsceneFrame === 'function') this.onCutsceneFrame(st);
    return { started: true, isMovie: false, state: st };
  },

  stopCryMovieCutscene(sendEnd = true) {
    const cur = this.activeCutscene;
    if (!cur) return false;
    this.activeCutscene = null;
    this._activeCutsceneState = null;
    if (!cur.isMovie) this.wasmClient?.movieStop?.();
    if (typeof this.onCutsceneFrame === 'function') this.onCutsceneFrame({ playing: false, finished: true });
    if (sendEnd && typeof this.onCutsceneEnded === 'function') this.onCutsceneEnded(cur);
    return true;
  },


  _updateSimulation(dtSec) {
    if (dtSec <= 0) return;
    dtSec = Math.min(dtSec, 1.0);
    stepSmoothCameraZoom(this, dtSec);

    // Frame-coalesced 3D hover picking (avoids repeated raycasts per mousemove event)
    if (this._pendingHoverPick && !this.isDragging) {
      const hp = this._pendingHoverPick;
      this._pendingHoverPick = null;
      if (!hp.overUi) {
        const hit = this.pickWorldAtScreen(hp.clientX, hp.clientY);
        this.lastPickedHit = hit;
        if (hit && hit.category !== 'ground') {
          this.cursorManager?.updateFromWorldContext(hit, false);
        } else if (this.engineCursorState === CursorState.BASIC) {
          this.cursorManager?.setCursor(CursorState.BASIC);
        }
      }
    }

    if (this.vfxSystem) {
      this.vfxSystem.update(dtSec);
    }

    // 0. Poll CryInput + Gamepad state in WASM_CRYENGINE mode
    let wasmInputState = null;
    if (this.engineMode === 'WASM_CRYENGINE' && this.wasmClient && this.wasmClient.initialized) {
      try {
        const pads = typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : null;
        const gp = pads ? pads[0] : null;
        if (gp && gp.axes) {
          let btnMask = 0;
          if (gp.buttons) {
            for (let b = 0; b < Math.min(16, gp.buttons.length); b++) {
              if (gp.buttons[b]?.pressed) btnMask |= (1 << b);
            }
          }
          this.wasmClient.feedGamepadState(gp.axes[0] || 0, gp.axes[1] || 0, gp.axes[2] || 0, gp.axes[3] || 0, btnMask);
        }
      } catch {}
      wasmInputState = this.wasmClient.updateInput(this.hasInputFocus());
      if (wasmInputState.summary !== this.lastWasmInputState?.summary) {
        this.lastWasmInputState = wasmInputState;
        if (typeof this.onWasmInputState === 'function') this.onWasmInputState(wasmInputState);
      } else {
        this.lastWasmInputState = wasmInputState;
      }
    }

    // 1. Keyboard WASD/QE + AutoRun (NumLock / Middle-Click) + Simultaneous LMB+RMB forward run + Gamepad
    let moveX = wasmInputState ? wasmInputState.moveX : 0;
    let moveZ = wasmInputState ? wasmInputState.moveZ : 0;
    const focused = this.hasInputFocus();
    const bothMouseRun = focused
      && Boolean(this.activeButtons?.has?.(0) && this.activeButtons?.has?.(2))
      && !this._isWasmCameraLocked?.();
    if (focused) {
      if (moveZ === 0) {
        if (this.activeKeys.has('KeyW') || this.activeKeys.has('ArrowUp')) moveZ -= 1;
        if (this.activeKeys.has('KeyS') || this.activeKeys.has('ArrowDown')) moveZ += 1;
      }
      if (moveX === 0) {
        if (this.activeKeys.has('KeyA') || this.activeKeys.has('ArrowLeft') || (this.activeKeys.has('KeyQ') && !(this.cryUi?._activeChainProcs?.length > 0))) moveX -= 1;
        if (this.activeKeys.has('KeyD') || this.activeKeys.has('ArrowRight') || this.activeKeys.has('KeyE')) moveX += 1;
      }
      if (moveZ === 0 && (bothMouseRun || this.autoRun) && !this._isWasmCameraLocked?.()) {
        moveZ = -1;
      }
    }
    if (bothMouseRun || this.autoRun) {
      this.moveDestination = null;
      this.decalManager?.removeDecal?.('move_target');
    }

    if (this.freeCameraEnabled) {
      if (!this.freeCameraPos) {
        this.freeCameraPos = [this.charPos[0], this.charPos[1] + 4.0, this.charPos[2]];
      }
      const flyUp = (this.activeKeys.has('Space') || this.activeKeys.has('KeyE') ? 1 : 0)
        - (this.activeKeys.has('KeyC') || this.activeKeys.has('ControlLeft') ? 1 : 0);
      if (moveX !== 0 || moveZ !== 0 || flyUp !== 0) {
        const azRad = this.azimuth * (Math.PI / 180.0);
        const forwardX = -Math.sin(azRad);
        const forwardZ = -Math.cos(azRad);
        const rightX = Math.cos(azRad);
        const rightZ = -Math.sin(azRad);
        const worldDx = rightX * moveX + forwardX * (-moveZ);
        const worldDz = rightZ * moveX + forwardZ * (-moveZ);
        const horizLen = Math.hypot(worldDx, worldDz);
        const boost = this.activeKeys.has('ShiftLeft') || this.activeKeys.has('ShiftRight') ? 3.5 : 1.0;
        const speed = this.freeCameraSpeed * boost * dtSec;
        if (horizLen > 1e-5) {
          this.freeCameraPos[0] += (worldDx / horizLen) * speed;
          this.freeCameraPos[2] += (worldDz / horizLen) * speed;
        }
        if (flyUp !== 0) {
          this.freeCameraPos[1] += flyUp * speed * 0.75;
        }
      }
      return;
    }

    const jumpPressed = this.hasInputFocus() && this.activeKeys.has('Space');
    const jumpEdge = jumpPressed && !this._jumpLatch;
    this._jumpLatch = jumpPressed;

    const useLivingPhysics = Boolean(
      !this._suspendLivingPhysics &&
      !this._wasmLockedStatePose &&
      !this.wasmCameraPreset &&
      this.engineMode === 'WASM_CRYENGINE' &&
      this.wasmClient?.initialized &&
      this.wasmClient.hasLivingPlayer?.() &&
      (this.wasmClient.getPhysicsEntityCount?.() || 0) > 0
    );
    this._useLivingPhysics = useLivingPhysics;

    if (useLivingPhysics) {
      let wishVelX = 0;
      let wishVelZ = 0;
      let wishVelY = 0;
      let movingNow = false;
      let yawDx = 0;
      let yawDz = 0;
      const isBackpedal = Boolean(moveZ > 0 && this.activeButtons?.has?.(2));
      const effMoveSpd = computeEffectiveMoveSpeed(this, { walkMode: Boolean(this._walkMode), backpedal: isBackpedal });

      if (moveX !== 0 || moveZ !== 0) {
        const azRad = this.azimuth * (Math.PI / 180.0);
        const forwardX = -Math.sin(azRad);
        const forwardZ = -Math.cos(azRad);
        const rightX = Math.cos(azRad);
        const rightZ = -Math.sin(azRad);
        const worldDx = rightX * moveX + forwardX * (-moveZ);
        const worldDz = rightZ * moveX + forwardZ * (-moveZ);
        const len = Math.hypot(worldDx, worldDz) || 1.0;
        wishVelX = (worldDx / len) * effMoveSpd;
        wishVelZ = (worldDz / len) * effMoveSpd;
        yawDx = isBackpedal ? forwardX : worldDx;
        yawDz = isBackpedal ? forwardZ : worldDz;
        movingNow = true;
        this.moveDestination = null;
        this.decalManager?.removeDecal?.('move_target');
        this.wasmAutoRotate = false;
      } else if (this.moveDestination) {
        const dx = this.moveDestination[0] - this.charPos[0];
        const dz = this.moveDestination[2] - this.charPos[2];
        const dist = Math.hypot(dx, dz);
        const stopRadius = this.selectedEntity ? 1.5 : 0.25;
        if (dist <= stopRadius) {
          this.moveDestination = null;
          this.decalManager?.removeDecal?.('move_target');
        } else {
          wishVelX = (dx / dist) * effMoveSpd;
          wishVelZ = (dz / dist) * effMoveSpd;
          yawDx = dx;
          yawDz = dz;
          movingNow = true;
        }
      }

      if (movingNow && this._pendingCombatIntent) {
        this._pendingCombatIntent = null;
      } else if (!movingNow && this._pendingCombatIntent) {
        const intent = this._pendingCombatIntent;
        const st = this._remoteSnapshotState?.get?.(intent.targetId);
        if (!st || (performance.now() - intent.startedMs) > 15000) {
          this._pendingCombatIntent = null;
        } else {
          const dx = st.wx - this.charPos[0], dz = st.wz - this.charPos[2], d = Math.hypot(dx, dz);
          if (d <= intent.range) {
            this._pendingCombatIntent = null;
            this.faceWorldPoint(st.wx, st.wz);
            this._syncImmediateMoveToServer(0x00);
            intent.execute(true);
          } else {
            wishVelX = (dx / d) * effMoveSpd; wishVelZ = (dz / d) * effMoveSpd; yawDx = dx; yawDz = dz; movingNow = true;
          }
        }
      }

      let phys = null;
      if (this._inWindstream && this.wasmClient?.pathEvalSeqAtTime) {
        const ws = this._inWindstream;
        ws.elapsedSec += dtSec;
        const pt = this.wasmClient.pathEvalSeqAtTime(ws.elapsedSec);
        if (pt?.valid) {
          const sx = pt.x;
          const sz = -pt.y;
          const sy = pt.z;
          this.charPos[0] = sx;
          this.charPos[1] = sy;
          this.charPos[2] = sz;
          this.wasmClient.setLivingPlayerPos?.([sx, sy, sz], true);
          if (Math.hypot(pt.dx || 0, -(pt.dy || 0)) > 0.01) {
            this.charRotY = Math.atan2(pt.dx || 0, -(pt.dy || 0));
          }
        }
        if ((pt && pt.progress >= 0.999) || ws.elapsedSec >= ws.durationSec) {
          const tid = ws.teleportId;
          this._inWindstream = null;
          this._flyMode = 2; // exit windstream smoothly into glide
          this.onWindstreamStep?.('EXIT', tid, 2);
        }
      } else {
        const waterY = this._sampleWaterSurfaceAt(this.charPos[0], this.charPos[2]);
        const swimmingNow = this._updateSwimmingAndBreath(dtSec, waterY, movingNow);
        const effMoveMode = swimmingNow ? 3 : this._flyMode;
        if (jumpEdge && !swimmingNow) {
          const livingCur = this.wasmClient.getLivingPlayerState?.();
          const curGroundY = Number.isFinite(livingCur?.groundHeight) ? livingCur.groundHeight : this.charPos[1];
          const heightAboveGround = this.charPos[1] - curGroundY;
          if (this._flyMode === 0 && (this._wasAirborne || heightAboveGround > 0.72)) {
            this.startGlide();
          } else if (this._flyMode === 2) {
            this.stopGlide(true);
          }
        }

        let jumpFlag = 0;
        if (this._flyMode === 1) {
          const rDown = this.hasInputFocus() && (this.activeKeys.has('KeyR') || this.activeKeys.has('Space'));
          const fDown = this.hasInputFocus() && this.activeKeys.has('KeyF');
          if (rDown) wishVelY = 7.5;
          else if (fDown) wishVelY = -7.5;
          if (movingNow) {
            const boost = 1.55;
            wishVelX *= boost;
            wishVelZ *= boost;
          }
        } else if (this._flyMode === 2) {
          // Aerodynamic forward glide thrust & controlled sink rate
          const glideSpeed = 9.2;
          if (movingNow && (yawDx * yawDx + yawDz * yawDz) > 1e-6) {
            wishVelX = yawDx * glideSpeed;
            wishVelZ = yawDz * glideSpeed;
          } else {
            wishVelX = Math.sin(this.charRotY) * (glideSpeed * 0.75);
            wishVelZ = Math.cos(this.charRotY) * (glideSpeed * 0.75);
          }
          wishVelY = -2.1;
          this._glideTrailAccum = (Number(this._glideTrailAccum) || 0) + dtSec;
          if (this._glideTrailAccum >= 0.16) {
            this._glideTrailAccum = 0;
            this.vfxSystem?.spawnBurst?.({
              pos: [this.charPos[0] - Math.sin(this.charRotY) * 0.45, this.charPos[1] + 1.15, this.charPos[2] - Math.cos(this.charRotY) * 0.45],
              count: 3, color: [0.74, 0.88, 1.0], speed: 0.65, life: 0.42, size: 0.28, additive: true
            });
          }
        } else if (swimmingNow) {
          const upDown = this.hasInputFocus() && (this.activeKeys.has('Space') || this.activeKeys.has('KeyR'));
          const diveDown = this.hasInputFocus() && (this.activeKeys.has('KeyC') || this.activeKeys.has('KeyF'));
          wishVelX *= 0.68;
          wishVelZ *= 0.68;
          const surfaceFeetY = waterY - 0.85;
          if (upDown) wishVelY = this.charPos[1] < surfaceFeetY ? 3.8 : 0.0;
          else if (diveDown) wishVelY = -3.6;
          else if (movingNow && this.elevation > 28) wishVelY = -2.0;
          else wishVelY = Math.max(-0.6, Math.min(0.9, (surfaceFeetY - this.charPos[1]) * 0.35));
        } else {
          jumpFlag = jumpEdge ? 1 : 0;
          if (jumpFlag > 0) {
            wishVelY = 6.8;
            this._explicitJumpUntilMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) + 460;
          }
        }

        const prevX = this.charPos[0];
        const prevY = this.charPos[1];
        const prevZ = this.charPos[2];
        let voidBlocked = false;
        phys = this.wasmClient.stepLivingPlayer(dtSec, [wishVelX, wishVelY, wishVelZ], jumpFlag, effMoveMode);
        const livingId = Number.isFinite(phys?.entityId) ? phys.entityId : (this._livingEntityId ?? -1);
        if (phys && Array.isArray(phys.pos) && phys.pos.every(Number.isFinite)) {
          let acceptStep = true;
          // Void-fall guard: allow falling onto real lower floors (up to 45m), but block walking off floating islands into empty sky abyss
          if (this._flyMode === 0 && jumpFlag === 0 && phys.pos[1] < prevY - 0.14) {
            let hasLandingBelow = false;
            const downHit = this._raycastEnvSkipDynamic([phys.pos[0], prevY + 1.5, phys.pos[2]], [0, -1, 0], 45.0, livingId);
            const isBarr = this._isBarrierColliderLabel(downHit?.label);
            if (downHit?.hit && !isBarr && (downHit.isTerrain || (Number(downHit.hitNormal?.[1]) || 0) >= 0.4)) {
              hasLandingBelow = true;
            }
            if (!hasLandingBelow && typeof this.worldStreamer?.sampleHeight === 'function') {
              const th = this.worldStreamer.sampleHeight(phys.pos[0], phys.pos[2]);
              if (Number.isFinite(th) && th > 0.1 && Math.abs(th - prevY) <= 45.0) {
                hasLandingBelow = true;
              }
            }
            if (!hasLandingBelow) {
              acceptStep = false;
              voidBlocked = true;
              this.charPos[0] = prevX;
              this.charPos[1] = prevY;
              this.charPos[2] = prevZ;
              this.wasmClient.setLivingPlayerPos?.([prevX, prevY + 0.04, prevZ], false);
            }
          }
          if (acceptStep) {
            this.charPos[0] = phys.pos[0];
            this.charPos[1] = phys.pos[1];
            this.charPos[2] = phys.pos[2];
            if ((this._flyMode === 0 || this.isSwimming) && typeof this.worldStreamer?.sampleHeight === 'function') {
              const terrFloor = this.worldStreamer.sampleHeight(this.charPos[0], this.charPos[2]);
              if (Number.isFinite(terrFloor) && terrFloor > 0.1 && this.charPos[1] < terrFloor - 0.18 && (terrFloor - prevY) <= 4.0) {
                this.charPos[1] = terrFloor;
                this.wasmClient.setLivingPlayerPos?.([this.charPos[0], terrFloor + 0.04, this.charPos[2]], false);
              }
            }
            // Stick cleanly when stepping down stairs or shallow terrain dips (<= 0.62m) without launching airborne
            const nowStickMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
            if (this._flyMode === 0 && !this.isSwimming && jumpFlag === 0 && movingNow && !this._wasAirborne && !(this._explicitJumpUntilMs > nowStickMs)) {
              const gY = Number.isFinite(phys.groundHeight) ? phys.groundHeight : this._sampleWalkableGroundY(this.charPos[0], this.charPos[2], prevY);
              const dropGap = Number.isFinite(gY) ? (this.charPos[1] - gY) : 0;
              if (dropGap > 0.05 && dropGap <= 0.62) {
                this.charPos[1] = gY;
                this.wasmClient.setLivingPlayerPos?.([this.charPos[0], gY + 0.02, this.charPos[2]], false);
              }
            }
            if (this._flyMode === 2 && Number.isFinite(phys.groundHeight) && (phys.pos[1] - phys.groundHeight) <= 0.08 && phys.vel?.[1] <= 0.1) {
              this.stopGlide(true);
            }
          }
        }
        // Stair step-up & lateral wall-slide recovery without bypassing real vertical walls
        if (movingNow && this._flyMode === 0 && !voidBlocked && !phys?.bFlying) {
          const wishHoriz = Math.hypot(wishVelX, wishVelZ);
          const expectedStep = wishHoriz * dtSec;
          const forwardProgress = wishHoriz > 1e-4
            ? (((this.charPos[0] - prevX) * wishVelX + (this.charPos[2] - prevZ) * wishVelZ) / wishHoriz)
            : 0;
          if (expectedStep > 0.004 && forwardProgress < expectedStep * 0.22 && wishHoriz > 1e-4) {
            const dirX = wishVelX / wishHoriz;
            const dirZ = wishVelZ / wishHoriz;
            const wallHit = this._probeWallHit(prevX, prevY, prevZ, dirX, dirZ, expectedStep, livingId);
            let stepVx = wishVelX;
            let stepVz = wishVelZ;
            let canAdvance = !wallHit;
            if (wallHit?.hitNormal) {
              const nx = Number(wallHit.hitNormal[0]) || 0, nz = Number(wallHit.hitNormal[2]) || 0, nLen = Math.hypot(nx, nz);
              const into = nLen > 0.1 ? (wishVelX * nx + wishVelZ * nz) / nLen : 0;
              if (into < 0) {
                stepVx = wishVelX - (nx / nLen) * into; stepVz = wishVelZ - (nz / nLen) * into;
                const sLen = Math.hypot(stepVx, stepVz);
                canAdvance = sLen > wishHoriz * 0.2 && !this._probeWallHit(prevX, prevY, prevZ, stepVx / sLen, stepVz / sLen, sLen * dtSec, livingId);
              }
            }
            if (canAdvance) {
              const nextX = prevX + stepVx * dtSec;
              const nextZ = prevZ + stepVz * dtSec;
              let hasSolidFloor = false;
              let nextY = prevY;
              const floorHit = this._raycastEnvSkipDynamic([nextX, prevY + 0.80, nextZ], [0, -1, 0], 2.4, livingId);
              const fNy = Number(floorHit?.hitNormal?.[1]) || 0;
              const isBarrier = this._isBarrierColliderLabel(floorHit?.label);
              if (floorHit?.hit && !isBarrier && (floorHit.isTerrain || fNy >= 0.48)) {
                const dyFloor = floorHit.hitPos[1] - prevY;
                if (dyFloor <= 0.56 && dyFloor >= -1.25) {
                  hasSolidFloor = true;
                  nextY = floorHit.hitPos[1];
                }
              }
              if (!hasSolidFloor && typeof this.worldStreamer?.sampleHeight === 'function') {
                const terrH = this.worldStreamer.sampleHeight(nextX, nextZ);
                if (Number.isFinite(terrH) && (terrH - prevY) <= 0.56 && (terrH - prevY) >= -1.25) {
                  hasSolidFloor = true;
                  nextY = terrH;
                }
              }
              if (hasSolidFloor) {
                this.charPos[0] = nextX;
                this.charPos[1] = nextY;
                this.charPos[2] = nextZ;
                this.wasmClient.setLivingPlayerPos?.([nextX, nextY + 0.04, nextZ], false);
              }
            }
          }
        }
      }
      if (movingNow && (yawDx * yawDx + yawDz * yawDz) > 1e-6) {
        this.charRotY = smoothApproachAngleRad(this.charRotY, Math.atan2(yawDx, yawDz), this._flyMode ? 11.0 : 16.0, dtSec);
      }
      const wantAutoFollow = Boolean(movingNow && (this.moveDestination || this._pendingCombatIntent || (moveZ < 0 && this._hadLmbFreeLook)));
      stepAutoFollowCamera(this, dtSec, wantAutoFollow, Boolean(this._isLmbFreeLooking));
      stepFootstepAudio(this, dtSec, { moving: movingNow, horizSpeed: Math.hypot(wishVelX, wishVelZ), walkMode: Boolean(this._walkMode), flyMode: this._flyMode || 0, isAirborne: Boolean(this._wasAirborne) });
      this.worldStreamer?.updatePhysicsAround?.(this.charPos);

      if (this.wasmCharBaseBounds) {
        const dy = this.charPos[1] - this.wasmCharHomeCenterY;
        const b = this.wasmCharBaseBounds;
        this.wasmClient.updatePhysicsEntityBox(
          100,
          [b[0] + this.charPos[0] - 0.15, b[1] + dy, b[2] + this.charPos[2] - 0.15],
          [b[3] + this.charPos[0] + 0.15, b[4] + dy + 0.05, b[5] + this.charPos[2] + 0.15]
        );
      }
      if (!this._wasmLockedStatePose) {
        const nowAnimMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const isInCombatStance = Boolean(this._combatStanceUntilMs && nowAnimMs < this._combatStanceUntilMs);
        const vy = Number(phys?.vel?.[1]) || 0;
        const heightOverGround = Number.isFinite(phys?.groundHeight) ? (this.charPos[1] - phys.groundHeight) : 0;
        const explicitJump = Boolean(this._explicitJumpUntilMs && nowAnimMs < this._explicitJumpUntilMs);
        const rawUngrounded = Boolean(this._flyMode === 0 && !this.isSwimming && (heightOverGround > 0.72 || (phys?.bFlying && heightOverGround > 0.56)));
        if (rawUngrounded) {
          if (!this._airborneSinceMs) this._airborneSinceMs = nowAnimMs;
          this._airbornePeakHeight = Math.max(this._airbornePeakHeight || 0, heightOverGround);
        } else {
          this._airborneSinceMs = 0;
        }
        const airborneMs = this._airborneSinceMs ? (nowAnimMs - this._airborneSinceMs) : 0;
        const isAirborneNow = Boolean(
          this._flyMode === 0 && !this.isSwimming && (
            (explicitJump && (phys?.bFlying || heightOverGround > 0.16 || vy > 0.5)) ||
            (rawUngrounded && airborneMs >= 220) ||
            (heightOverGround > 1.35 && vy < -3.2)
          )
        );

        if (this._flyMode === 1) {
          this._wasAirborne = false;
          this._airborneSinceMs = 0;
          this._airbornePeakHeight = 0;
          this.animationController?.setState?.(movingNow ? AnimState.FLY_RUN : AnimState.FLY_IDLE);
        } else if (this.isSwimming) {
          this._wasAirborne = false;
          this._airborneSinceMs = 0;
          this._airbornePeakHeight = 0;
          this.animationController?.setState?.(AnimState.SWIM || (movingNow ? AnimState.GLIDE : AnimState.IDLE));
        } else if (this._flyMode === 2) {
          this._wasAirborne = false;
          this._airborneSinceMs = 0;
          this.animationController?.setState?.(AnimState.GLIDE);
        } else if (isAirborneNow) {
          this._wasAirborne = true;
          this.animationController?.setState?.(vy < -2.2 ? AnimState.FALL : AnimState.JUMP);
        } else if (this._wasAirborne) {
          const hadRealDrop = (this._airbornePeakHeight || 0) >= 0.72 || explicitJump;
          this._wasAirborne = false;
          this._airbornePeakHeight = 0;
          this._explicitJumpUntilMs = 0;
          if (hadRealDrop && !movingNow) {
            this._landAnimUntilMs = nowAnimMs + 200;
            this.animationController?.setState?.(AnimState.LAND);
          }
        } else if (this._landAnimUntilMs && nowAnimMs < this._landAnimUntilMs && !movingNow) {
          // Hold brief landing clip until elapsed or interrupted by movement
        } else if (movingNow) {
          if (this._restingStanceActive) this._restingStanceActive = false;
          if (this._activeCastInterruptOnMove) {
            this._activeCastInterruptOnMove = false;
            this.animationController?.stopUpperBodyAction?.(0.1);
          }
          this.animationController?.setState?.(this._walkMode ? AnimState.WALK : AnimState.RUN);
        } else {
          this.animationController?.setState?.(isInCombatStance ? AnimState.COMBAT_IDLE : (this._restingStanceActive ? AnimState.REST : AnimState.IDLE));
        }
      }
      if (movingNow) {
        this._wasMovingLocally = true;
        const nowMoveMs = performance.now();
        if (typeof this.onWasmPlayerMoved === 'function' && (!this._lastNetMoveSentMs || (nowMoveMs - this._lastNetMoveSentMs) >= 200)) {
          this._lastNetMoveSentMs = nowMoveMs;
          const aionAngle = this.charRotY - Math.PI * 0.5;
          const aionHeading = Math.round((((aionAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) * (120 / (Math.PI * 2))) & 0xFF;
          this.onWasmPlayerMoved(this.charPos[0], -this.charPos[2], this.charPos[1], aionHeading, 0xE0, this._flyMode || 0);
        }
      } else if (this._wasMovingLocally) {
        this._wasMovingLocally = false;
        this._lastNetMoveSentMs = 0;
        if (typeof this.onWasmPlayerMoved === 'function') {
          const aionAngle = this.charRotY - Math.PI * 0.5;
          const aionHeading = Math.round((((aionAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) * (120 / (Math.PI * 2))) & 0xFF;
          this.onWasmPlayerMoved(this.charPos[0], -this.charPos[2], this.charPos[1], aionHeading, 0x00, this._flyMode || 0);
        }
      }
      return;
    }

    if (moveX !== 0 || moveZ !== 0) {
      if (!this._wasmLockedStatePose) {
        this.animationController?.setState?.(AnimState.RUN);
      }
      this._wasMovingLocally = true;
      this.wasmAutoRotate = false;
      const azRad = this.azimuth * (Math.PI / 180.0);
      const forwardX = -Math.sin(azRad);
      const forwardZ = -Math.cos(azRad);
      const rightX = Math.cos(azRad);
      const rightZ = -Math.sin(azRad);

      const worldDx = rightX * moveX + forwardX * (-moveZ);
      const worldDz = rightZ * moveX + forwardZ * (-moveZ);
      const len = Math.hypot(worldDx, worldDz) || 1.0;
      const dirX = worldDx / len;
      const dirZ = worldDz / len;
      const step = computeEffectiveMoveSpeed(this, { walkMode: Boolean(this._walkMode) }) * dtSec;
      const wallBlocked = this.engineMode === 'WASM_CRYENGINE'
        && this._flyMode === 0
        && this._isPathBlockedByWall(this.charPos[0], this.charPos[1], this.charPos[2], dirX, dirZ, step, this._livingEntityId ?? -1);
      if (!wallBlocked) {
        this.charPos[0] += dirX * step;
        this.charPos[2] += dirZ * step;
        this.charPos[1] = this._sampleWalkableGroundY(this.charPos[0], this.charPos[2], this.charPos[1]);
      }
      this.charRotY = smoothApproachAngleRad(this.charRotY, Math.atan2(worldDx, worldDz), 16.0, dtSec);
      stepAutoFollowCamera(this, dtSec, moveZ < 0, Boolean(this._isLmbFreeLooking));
      stepFootstepAudio(this, dtSec, { moving: !wallBlocked, horizSpeed: step / Math.max(0.001, dtSec), walkMode: Boolean(this._walkMode), flyMode: this._flyMode || 0, isAirborne: false });

      if (this.engineMode === 'WASM_CRYENGINE' && this.wasmCharBaseBounds) {
        const dy = this.charPos[1] - this.wasmCharHomeCenterY;
        const b = this.wasmCharBaseBounds;
        this.wasmClient.updatePhysicsEntityBox(
          100,
          [b[0] + this.charPos[0] - 0.15, b[1] + dy, b[2] + this.charPos[2] - 0.15],
          [b[3] + this.charPos[0] + 0.15, b[4] + dy + 0.05, b[5] + this.charPos[2] + 0.15]
        );
      }
      const nowMoveMs = performance.now();
      if (typeof this.onWasmPlayerMoved === 'function' && (!this._lastNetMoveSentMs || (nowMoveMs - this._lastNetMoveSentMs) >= 200)) {
        this._lastNetMoveSentMs = nowMoveMs;
        const aionAngle = this.charRotY - Math.PI * 0.5;
        const aionHeading = Math.round((((aionAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) * (120 / (Math.PI * 2))) & 0xFF;
        // WebGPU world coords [x, y, z] map cleanly back to CryEngine world coords [x, -z, y] without double-adding spawn origin.
        this.onWasmPlayerMoved(this.charPos[0], -this.charPos[2], this.charPos[1], aionHeading, 0xE0, this._flyMode || 0);
      }
      return;
    }

    if (this._wasMovingLocally) {
      this._wasMovingLocally = false;
      this._lastNetMoveSentMs = 0;
      if (!this._wasmLockedStatePose) {
        this.animationController?.setState?.(AnimState.IDLE);
      }
      if (typeof this.onWasmPlayerMoved === 'function') {
        const aionAngle = this.charRotY - Math.PI * 0.5;
        const aionHeading = Math.round((((aionAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) * (120 / (Math.PI * 2))) & 0xFF;
        this.onWasmPlayerMoved(this.charPos[0], -this.charPos[2], this.charPos[1], aionHeading, 0x00, this._flyMode || 0);
      }
    }

    if (!this._wasmLockedStatePose && moveX === 0 && moveZ === 0) {
      this.animationController?.setState?.(this.moveDestination ? AnimState.RUN : AnimState.IDLE);
    }

    // 2. Server-authorized or click-to-move destination interpolation
    if (this.moveDestination) {
      const dx = this.moveDestination[0] - this.charPos[0];
      const dz = this.moveDestination[2] - this.charPos[2];
      const dist = Math.hypot(dx, dz);
      const stopRadius = this.selectedEntity ? 1.5 : 0.25;

      if (dist <= stopRadius) {
        if (!this.selectedEntity) {
          this.charPos[0] = this.moveDestination[0];
          this.charPos[2] = this.moveDestination[2];
          this.charPos[1] = this._sampleWalkableGroundY(this.charPos[0], this.charPos[2], this.moveDestination[1] ?? this.charPos[1]);
        }
        this.moveDestination = null;
        this.decalManager?.removeDecal?.('move_target');
        if (typeof this.onWasmPlayerMoved === 'function') {
          const aionAngle = this.charRotY - Math.PI * 0.5;
          const aionHeading = Math.round((((aionAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) * (120 / (Math.PI * 2))) & 0xFF;
          this.onWasmPlayerMoved(this.charPos[0], -this.charPos[2], this.charPos[1], aionHeading, 0x00, this._flyMode || 0);
        }
      } else {
        const step = Math.min(dist, this.moveSpeed * dtSec);
        this.charPos[0] += (dx / dist) * step;
        this.charPos[2] += (dz / dist) * step;
        this.charPos[1] = this._sampleWalkableGroundY(this.charPos[0], this.charPos[2], this.charPos[1]);
        this.charRotY = Math.atan2(dx, dz);
        this._wasMovingLocally = true;
        const nowMoveMs = performance.now();
        if (typeof this.onWasmPlayerMoved === 'function' && (!this._lastNetMoveSentMs || (nowMoveMs - this._lastNetMoveSentMs) >= 200)) {
          this._lastNetMoveSentMs = nowMoveMs;
          const aionAngle = this.charRotY - Math.PI * 0.5;
          const aionHeading = Math.round((((aionAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) * (120 / (Math.PI * 2))) & 0xFF;
          this.onWasmPlayerMoved(this.charPos[0], -this.charPos[2], this.charPos[1], aionHeading, 0xE0, this._flyMode || 0);
        }
      }
    }
  }

};
