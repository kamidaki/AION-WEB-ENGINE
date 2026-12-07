// frontend/js/scene/subsystems/ScenePhysicsMovement.js
// Player movement simulation, flight/glide/windstreams, decals, combat text, cutscenes & world origin.

import { CursorState } from '../../ui/CursorManager.js';
import { AnimState } from '../AnimationController.js';

export const scenePhysicsMovementMethods = {
  toggleFlightMode(forceFlying = null) {
    const nextFly = forceFlying === null ? (this._flyMode === 1 ? 0 : 1) : (forceFlying ? 1 : 0);
    if (this._flyMode === nextFly) return this._flyMode;
    this._flyMode = nextFly;
    this.onEmotionAction?.(nextFly === 1 ? 13 : 14); // FLY = 13, LAND = 14
    if (nextFly === 1) {
      this.soundBridge?.triggerMood?.('flight', 15.0);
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

  startGlide() {
    if (this._flyMode === 2 || this._flyMode === 1) return false;
    if (this._isInsideNoGlideArea(this.charPos[0], this.charPos[2])) return false;
    this._flyMode = 2;
    this.onEmotionAction?.(46); // START_GLIDE = 46
    this.animationController?.setState?.(AnimState.GLIDE);
    return true;
  },

  stopGlide(emitPacket = true) {
    if (this._flyMode !== 2) return false;
    this._flyMode = 0;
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
        tx = st ? st.wx : this.charPos[0];
        ty = st ? (st.wy + 2.15) : (this.charPos[1] + 2.15);
        tz = st ? st.wz : this.charPos[2];
      }
    }
    return this.combatTextManager.spawn({ text, x: tx, y: Number.isFinite(ty) ? ty : 2.1, z: tz, kind });
  },


  _sampleWalkableGroundY(wx, wz, refY = 0) {
    const baseY = Number.isFinite(refY) ? refY : (Number(this.charPos?.[1]) || 0);
    if (this.engineMode === 'WASM_CRYENGINE' && this.wasmClient?.initialized && typeof this.wasmClient.raycastWorld === 'function') {
      let probeY = baseY + 1.65;
      for (let step = 0; step < 4; step++) {
        const hit = this.wasmClient.raycastWorld([wx, probeY, wz], [0, -1, 0], 10.0);
        if (!hit?.hit || !Array.isArray(hit.hitPos)) break;
        const isBarrier = /nowalk_obstacle|collision_wall|occluder/i.test(hit.label || '')
          || hit.entityId === 100
          || hit.entityId >= 2000;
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
    if (Number.isFinite(sampled) && sampled !== 0 && (!Number.isFinite(rawZ) || Math.abs(rawZ) < 0.01 || Math.abs(sampled - rawZ) <= 2.5)) {
      groundY = sampled;
    }
    this.wasmCharHomeGroundY = groundY;
    this.charPos = [wx, groundY, wz];
    this.charRotY = ((Number(spawnEv.heading) || 0) * (Math.PI * 2.0)) / 120.0;
    this.distance = 8.5;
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
      this.wasmClient.createLivingPlayer([this.charPos[0], this.charPos[1] + 0.08, this.charPos[2]], 0.4, 1.8);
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

    // 1. Keyboard WASD + Simultaneous LMB+RMB forward run + Gamepad movement when focused
    let moveX = wasmInputState ? wasmInputState.moveX : 0;
    let moveZ = wasmInputState ? wasmInputState.moveZ : 0;
    const bothMouseRun = this.hasInputFocus()
      && Boolean(this.activeButtons?.has?.(0) && this.activeButtons?.has?.(2))
      && !this._isWasmCameraLocked?.();
    if (this.hasInputFocus() && moveX === 0 && moveZ === 0) {
      if (this.activeKeys.has('KeyW') || this.activeKeys.has('ArrowUp')) moveZ -= 1;
      if (this.activeKeys.has('KeyS') || this.activeKeys.has('ArrowDown')) moveZ += 1;
      if (this.activeKeys.has('KeyA') || this.activeKeys.has('ArrowLeft')) moveX -= 1;
      if (this.activeKeys.has('KeyD') || this.activeKeys.has('ArrowRight')) moveX += 1;
    }
    if (bothMouseRun) {
      moveZ = -1;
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

    if (useLivingPhysics) {
      let wishVelX = 0;
      let wishVelZ = 0;
      let wishVelY = 0;
      let movingNow = false;
      let yawDx = 0;
      let yawDz = 0;

      if (moveX !== 0 || moveZ !== 0) {
        const azRad = this.azimuth * (Math.PI / 180.0);
        const forwardX = -Math.sin(azRad);
        const forwardZ = -Math.cos(azRad);
        const rightX = Math.cos(azRad);
        const rightZ = -Math.sin(azRad);
        const worldDx = rightX * moveX + forwardX * (-moveZ);
        const worldDz = rightZ * moveX + forwardZ * (-moveZ);
        const len = Math.hypot(worldDx, worldDz) || 1.0;
        wishVelX = (worldDx / len) * this.moveSpeed;
        wishVelZ = (worldDz / len) * this.moveSpeed;
        yawDx = worldDx;
        yawDz = worldDz;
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
          wishVelX = (dx / dist) * this.moveSpeed;
          wishVelZ = (dz / dist) * this.moveSpeed;
          yawDx = dx;
          yawDz = dz;
          movingNow = true;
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
        if (jumpEdge) {
          const livingCur = this.wasmClient.getLivingPlayerState?.();
          const curGroundY = Number.isFinite(livingCur?.groundHeight) ? livingCur.groundHeight : this.charPos[1];
          const heightAboveGround = this.charPos[1] - curGroundY;
          if (this._flyMode === 0 && heightAboveGround > 0.35) {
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
        } else {
          jumpFlag = jumpEdge ? 1 : 0;
          if (jumpFlag > 0) wishVelY = 6.8;
        }

        const prevX = this.charPos[0];
        const prevY = this.charPos[1];
        const prevZ = this.charPos[2];
        phys = this.wasmClient.stepLivingPlayer(dtSec, [wishVelX, wishVelY, wishVelZ], jumpFlag, this._flyMode);
        if (phys && Array.isArray(phys.pos) && phys.pos.every(Number.isFinite)) {
          this.charPos[0] = phys.pos[0];
          this.charPos[1] = phys.pos[1];
          this.charPos[2] = phys.pos[2];
          if (this._flyMode === 2 && Number.isFinite(phys.groundHeight) && (phys.pos[1] - phys.groundHeight) <= 0.08 && phys.vel?.[1] <= 0.1) {
            this.stopGlide(true);
          }
        }
        // Anti-stuck recovery: if PE_LIVING makes < 18% forward progress along wishDir with no steep wall ahead, advance smoothly
        if (movingNow && this._flyMode === 0) {
          const wishHoriz = Math.hypot(wishVelX, wishVelZ);
          const expectedStep = wishHoriz * dtSec;
          const forwardProgress = wishHoriz > 1e-4
            ? (((this.charPos[0] - prevX) * wishVelX + (this.charPos[2] - prevZ) * wishVelZ) / wishHoriz)
            : 0;
          if (expectedStep > 0.004 && forwardProgress < expectedStep * 0.18) {
            let blockedByWall = false;
            if (typeof this.wasmClient.raycastWorld === 'function' && wishHoriz > 1e-4) {
              const dirX = wishVelX / wishHoriz;
              const dirZ = wishVelZ / wishHoriz;
              const wallHit = this.wasmClient.raycastWorld([prevX, prevY + 0.95, prevZ], [dirX, 0, dirZ], 0.72);
              if (wallHit?.hit && !wallHit.isTerrain && wallHit.entityId !== 100 && wallHit.entityId < 2000) {
                const ny = Math.abs(Number(wallHit.hitNormal?.[1]) || 0);
                if (ny < 0.45 && !/nowalk_obstacle|occluder/i.test(wallHit.label || '')) {
                  blockedByWall = true;
                }
              }
            }
            if (!blockedByWall) {
              const nextX = prevX + wishVelX * dtSec;
              const nextZ = prevZ + wishVelZ * dtSec;
              const nextY = this._sampleWalkableGroundY(nextX, nextZ, prevY);
              this.charPos[0] = nextX;
              this.charPos[1] = nextY;
              this.charPos[2] = nextZ;
              this.wasmClient.setLivingPlayerPos?.([nextX, nextY + 0.06, nextZ], false);
            }
          }
        }
      }
      if (movingNow && (yawDx * yawDx + yawDz * yawDz) > 1e-6) {
        this.charRotY = Math.atan2(yawDx, yawDz);
      }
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
        const isAirborneNow = Boolean(this._flyMode === 0 && (phys?.bFlying || heightOverGround > 0.42));

        if (this._flyMode === 1) {
          this._wasAirborne = false;
          this.animationController?.setState?.(movingNow ? AnimState.FLY_RUN : AnimState.FLY_IDLE);
        } else if (this._flyMode === 2) {
          this._wasAirborne = false;
          this.animationController?.setState?.(AnimState.GLIDE);
        } else if (isAirborneNow) {
          this._wasAirborne = true;
          this.animationController?.setState?.(vy < -1.4 ? AnimState.FALL : AnimState.JUMP);
        } else if (this._wasAirborne) {
          this._wasAirborne = false;
          this._landAnimUntilMs = nowAnimMs + 220;
          this.animationController?.setState?.(AnimState.LAND);
        } else if (this._landAnimUntilMs && nowAnimMs < this._landAnimUntilMs && !movingNow) {
          // Hold brief landing clip until elapsed or interrupted by movement
        } else if (movingNow) {
          if (this._activeCastInterruptOnMove) {
            this._activeCastInterruptOnMove = false;
            this.animationController?.stopUpperBodyAction?.(0.1);
          }
          this.animationController?.setState?.(this._walkMode ? AnimState.WALK : AnimState.RUN);
        } else {
          this.animationController?.setState?.(isInCombatStance ? AnimState.COMBAT_IDLE : AnimState.IDLE);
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
      const step = this.moveSpeed * dtSec;

      this.charPos[0] += (worldDx / len) * step;
      this.charPos[2] += (worldDz / len) * step;
      this.charPos[1] = this._sampleWalkableGroundY(this.charPos[0], this.charPos[2], this.charPos[1]);
      this.charRotY = Math.atan2(worldDx, worldDz);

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
        const aionHeading = Math.round((((this.charRotY % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) * (120 / (Math.PI * 2))) & 0xFF;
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
        const aionHeading = Math.round((((this.charRotY % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) * (120 / (Math.PI * 2))) & 0xFF;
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
