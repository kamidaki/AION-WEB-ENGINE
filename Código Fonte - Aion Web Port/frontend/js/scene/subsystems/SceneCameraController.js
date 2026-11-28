// frontend/js/scene/subsystems/SceneCameraController.js
// Camera projection/view matrices, terrain height sampling, 3D ray picking, free-cam & portrait capture.

import { Mat4 } from '../Math3D.js';

export const sceneCameraMethods = {
  _buildTerrainHeightIndex() {
    const heightfield = this.assets && this.assets.heightfield;
    const wTerrain = this.wasmTerrainMesh;
    if (wTerrain && wTerrain.vertices && Number.isFinite(wTerrain.sourceDim) && wTerrain.sourceDim >= 2) {
      const dim = wTerrain.sourceDim;
      const v = wTerrain.vertices;
      this._terrainBounds = {
        minX: v[0],
        maxX: v[((dim - 1) * 8) + 0],
        minZ: v[2],
        maxZ: v[((dim * (dim - 1)) * 8) + 2]
      };
    } else if (heightfield && Array.isArray(heightfield.verts) && heightfield.verts.length > 0) {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < heightfield.verts.length; i++) {
        const v = heightfield.verts[i];
        if (v[0] < minX) minX = v[0];
        if (v[0] > maxX) maxX = v[0];
        if (v[2] < minZ) minZ = v[2];
        if (v[2] > maxZ) maxZ = v[2];
      }
      this._terrainBounds = { minX, maxX, minZ, maxZ };
    } else {
      this._terrainBounds = { minX: -256, maxX: 256, minZ: -256, maxZ: 256 };
    }

    // Align dynamic world entity Y positions if entities exist
    for (const ent of this.worldEntities) {
      if (Array.isArray(ent.position) && ent.position.length >= 3) {
        ent.position[1] = this.sampleTerrainHeight(ent.position[0], ent.position[2]);
      }
    }
  },

  /**
   * Samples the 3D terrain elevation at world (x, z) using the loaded CryEngine heightmap mesh.
   */
  sampleTerrainHeight(x, z) {
    if (this.worldStreamer) {
      const streamedY = this.worldStreamer.sampleHeight(x, z);
      if (Number.isFinite(streamedY)) return streamedY;
    }
    const wTerrain = this.wasmTerrainMesh;
    if (wTerrain && wTerrain.vertices && Number.isFinite(wTerrain.sourceDim) && wTerrain.sourceDim >= 2) {
      const gridDim = wTerrain.sourceDim;
      const v = wTerrain.vertices;
      const bounds = this._terrainBounds || { minX: -90, maxX: 90, minZ: -90, maxZ: 90 };
      const spanX = Math.max(0.001, bounds.maxX - bounds.minX);
      const spanZ = Math.max(0.001, bounds.maxZ - bounds.minZ);
      const u = Math.max(0, Math.min(1, (x - bounds.minX) / spanX)) * (gridDim - 1);
      const w = Math.max(0, Math.min(1, (z - bounds.minZ) / spanZ)) * (gridDim - 1);
      const ix = Math.min(gridDim - 2, Math.floor(u));
      const iz = Math.min(gridDim - 2, Math.floor(w));
      const fx = u - ix;
      const fz = w - iz;
      const h00 = v[(iz * gridDim + ix) * 8 + 1] ?? 0;
      const h10 = v[(iz * gridDim + (ix + 1)) * 8 + 1] ?? 0;
      const h01 = v[((iz + 1) * gridDim + ix) * 8 + 1] ?? 0;
      const h11 = v[((iz + 1) * gridDim + (ix + 1)) * 8 + 1] ?? 0;
      return (h00 * (1 - fx) + h10 * fx) * (1 - fz) + (h01 * (1 - fx) + h11 * fx) * fz;
    }

    const heightfield = this.assets && this.assets.heightfield;
    if (heightfield && Array.isArray(heightfield.verts) && heightfield.verts.length >= 4) {
      const verts = heightfield.verts;
      const gridDim = Math.round(Math.sqrt(verts.length));
      if (gridDim * gridDim === verts.length && this._terrainBounds) {
        const { minX, maxX, minZ, maxZ } = this._terrainBounds;
        const spanX = Math.max(0.001, maxX - minX);
        const spanZ = Math.max(0.001, maxZ - minZ);
        const u = Math.max(0, Math.min(1, (x - minX) / spanX)) * (gridDim - 1);
        const v = Math.max(0, Math.min(1, (z - minZ) / spanZ)) * (gridDim - 1);
        const ix = Math.min(gridDim - 2, Math.floor(u));
        const iz = Math.min(gridDim - 2, Math.floor(v));
        const fx = u - ix;
        const fz = v - iz;
        const h00 = verts[iz * gridDim + ix]?.[1] ?? 0;
        const h10 = verts[iz * gridDim + (ix + 1)]?.[1] ?? 0;
        const h01 = verts[(iz + 1) * gridDim + ix]?.[1] ?? 0;
        const h11 = verts[(iz + 1) * gridDim + (ix + 1)]?.[1] ?? 0;
        const h0 = h00 * (1 - fx) + h10 * fx;
        const h1 = h01 * (1 - fx) + h11 * fx;
        return h0 * (1 - fz) + h1 * fz;
      }
    }
    return Number.isFinite(this.wasmCharHomeGroundY) ? this.wasmCharHomeGroundY : 0;
  },

  /**
   * Returns true if the DOM event target belongs to a UI overlay/button/modal rather than the 3D game viewport.
   */
  isEventOverUIElement(e) {
    if (window.app?.isAnyModalOpen?.()) return true;
    if (!e || !e.target) return false;
    if (e.target === this.canvas) return false;
    const el = e.target;
    if (typeof el.closest === 'function') {
      if (el.closest('#settings-modal, #diagnostic-modal, #blocker-modal, #corner-hud, #cry-ui-root, #btn-settings-corner, #btn-fullscreen-toggle, .sheikah-modal-backdrop, button, select, input, textarea, label, a')) {
        return true;
      }
    }
    return el !== this.canvas;
  },

  /**
   * Performs 3D world raycasting from screen coordinates (clientX, clientY) (Requirement 2).
   * Differentiates: 'npc', 'hostile_npc', 'player', 'interactive_object', 'door', 'loot', and 'ground'.
   */
  pickWorldAtScreen(clientX, clientY) {
    if (!this.canvas) return null;
    const rect = this._getCachedCanvasRect();
    const width = Math.max(1, rect.width || this.canvas.width || 1280);
    const height = Math.max(1, rect.height || this.canvas.height || 720);

    const normX = Math.max(0, Math.min(1, (clientX - (rect.left || 0)) / width));
    const normY = Math.max(0, Math.min(1, (clientY - (rect.top || 0)) / height));
    const ndcX = normX * 2.0 - 1.0;
    const ndcY = 1.0 - normY * 2.0;

    // Ensure camera matrices are up to date before unprojecting
    this._updateCameraMatrices(width, height);

    const ray = Mat4.unprojectRay(ndcX, ndcY, this.viewProjMatrix, null, this.isZeroToOneDepth());
    if (!ray) return null;

    // 1. Test interactive entities & remote players first (closest bounding sphere intersection)
    let closestEntityHit = null;
    let closestT = Infinity;

    const allEntities = [...this.worldEntities];
    for (const [peerId, peer] of this.remotePlayers.entries()) {
      if (peerId !== this.sessionId && Array.isArray(peer.position)) {
        allEntities.push({
          id: peerId,
          name: peer.name || peerId,
          category: 'player',
          position: peer.position,
          radius: 1.2
        });
      }
    }

    for (let i = 0; i < allEntities.length; i++) {
      const ent = allEntities[i];
      const center = [ent.position[0], ent.position[1] + 0.9, ent.position[2]];
      const t = Mat4.intersectRaySphere(ray.origin, ray.dir, center, ent.radius || 1.2);
      if (t !== null && t < closestT && t < 150.0) {
        closestT = t;
        const hitPoint = [
          ray.origin[0] + ray.dir[0] * t,
          this.sampleTerrainHeight(ent.position[0], ent.position[2]),
          ray.origin[2] + ray.dir[2] * t
        ];
        closestEntityHit = {
          hit: true,
          category: ent.category || 'npc',
          entityId: ent.id,
          entity: ent,
          point: hitPoint,
          distance: t,
          normX,
          normY
        };
      }
    }

    if (closestEntityHit) {
      return closestEntityHit;
    }

    // 2. Ray-march against the 3D terrain heightfield (with binary refinement)
    const maxDist = 250.0;
    const stepSize = 1.0;
    let prevT = 0.5;
    let prevDiff = (ray.origin[1] + ray.dir[1] * prevT) - this.sampleTerrainHeight(ray.origin[0] + ray.dir[0] * prevT, ray.origin[2] + ray.dir[2] * prevT);

    for (let t = 1.0; t <= maxDist; t += stepSize) {
      const rx = ray.origin[0] + ray.dir[0] * t;
      const ry = ray.origin[1] + ray.dir[1] * t;
      const rz = ray.origin[2] + ray.dir[2] * t;
      const terrainY = this.sampleTerrainHeight(rx, rz);
      const diff = ry - terrainY;

      if (diff <= 0.0 && prevDiff >= 0.0) {
        // Binary search refinement (8 iterations -> sub-centimeter precision)
        let lo = prevT;
        let hi = t;
        for (let iter = 0; iter < 8; iter++) {
          const mid = 0.5 * (lo + hi);
          const mx = ray.origin[0] + ray.dir[0] * mid;
          const my = ray.origin[1] + ray.dir[1] * mid;
          const mz = ray.origin[2] + ray.dir[2] * mid;
          if (my - this.sampleTerrainHeight(mx, mz) > 0) {
            lo = mid;
          } else {
            hi = mid;
          }
        }
        const finalT = 0.5 * (lo + hi);
        const gx = ray.origin[0] + ray.dir[0] * finalT;
        const gz = ray.origin[2] + ray.dir[2] * finalT;
        const gy = this.sampleTerrainHeight(gx, gz);
        return {
          hit: true,
          category: 'ground',
          entityId: null,
          entity: null,
          point: [gx, gy, gz],
          normal: [0, 1, 0],
          distance: finalT,
          normX,
          normY
        };
      }
      prevT = t;
      prevDiff = diff;
    }

    // Fallback intersection with current character elevation plane if ray aims near horizon
    if (Math.abs(ray.dir[1]) > 1e-4) {
      const basePlaneY = Number.isFinite(this.charPos?.[1]) ? this.charPos[1] : 0.0;
      const tPlane = (basePlaneY - ray.origin[1]) / ray.dir[1];
      if (tPlane > 0 && tPlane <= maxDist) {
        const gx = ray.origin[0] + ray.dir[0] * tPlane;
        const gz = ray.origin[2] + ray.dir[2] * tPlane;
        const gy = this.sampleTerrainHeight(gx, gz);
        return {
          hit: true,
          category: 'ground',
          entityId: null,
          entity: null,
          point: [gx, gy, gz],
          normal: [0, 1, 0],
          distance: tPlane,
          normX,
          normY
        };
      }
    }

    return null;
  },

  isZeroToOneDepth() {
    return this.backend?.type === 'WebGPU';
  },

  _blitPortraitNow(targetCanvas) {
    if (!targetCanvas || !this.canvas || typeof targetCanvas.getContext !== 'function') return false;
    const ctx = targetCanvas.getContext('2d');
    if (!ctx) return false;
    const sw = this.canvas.width || 1280;
    const sh = this.canvas.height || 720;
    if (sw <= 0 || sh <= 0) return false;
    const tw = Math.max(1, targetCanvas.width || 240);
    const th = Math.max(1, targetCanvas.height || 340);
    const targetAspect = tw / th;
    const cropH = Math.min(sh, Math.round(sh * 0.72));
    const cropW = Math.min(sw, Math.round(cropH * targetAspect));
    const sx = Math.max(0, Math.round((sw - cropW) * 0.5));
    const sy = Math.max(0, Math.round((sh - cropH) * 0.42));
    try {
      ctx.clearRect(0, 0, tw, th);
      ctx.drawImage(this.canvas, sx, sy, cropW, cropH, 0, 0, tw, th);
      return true;
    } catch {
      return false;
    }
  },

  captureCharacterPortraitTo2D(targetCanvas) {
    if (!targetCanvas || !this.canvas || typeof targetCanvas.getContext !== 'function') return false;
    if (!this._pendingPortraitCanvases) this._pendingPortraitCanvases = new Set();
    this._pendingPortraitCanvases.add(targetCanvas);
    return this._blitPortraitNow(targetCanvas);
  },

  _flushPendingPortraits() {
    if (!this._pendingPortraitCanvases || this._pendingPortraitCanvases.size === 0) return;
    for (const cv of this._pendingPortraitCanvases) {
      this._blitPortraitNow(cv);
    }
    this._pendingPortraitCanvases.clear();
  },

  _updateCameraMatrices(width, height) {
    const aspect = Math.max(1, width) / Math.max(1, height);
    const zeroToOneDepth = this.isZeroToOneDepth();

    if (this.activeCutscene && this._activeCutsceneState?.playing && this._activeCutsceneState.hasCamera) {
      const cs = this._activeCutsceneState;
      const eyeX = Number(cs.pos?.[0] || 0);
      const eyeY = Number(cs.pos?.[1] || 0);
      const eyeZ = Number(cs.pos?.[2] || 0);
      const dx = Number(cs.dir?.[0] || 0);
      const dy = Number(cs.dir?.[1] || 0);
      const dz = Number(cs.dir?.[2] ?? -1);
      this.target[0] = eyeX + dx * 100.0;
      this.target[1] = eyeY + dy * 100.0;
      this.target[2] = eyeZ + dz * 100.0;
      if (this.lighting) this.lighting.cameraPos = [eyeX, eyeY, eyeZ];
      const fovRad = Math.max(0.25, Math.min(2.0, ((Number(cs.fovDeg) || 60.0) * Math.PI) / 180.0));
      Mat4.perspective(this.projMatrix, fovRad, aspect, 0.5, 8000.0, zeroToOneDepth);
      Mat4.lookAt(this.viewMatrix, [eyeX, eyeY, eyeZ], this.target, [0, 1, 0]);
      Mat4.multiply(this.viewProjMatrix, this.projMatrix, this.viewMatrix);
      return;
    }

    if (this.wasmCameraPreset && Array.isArray(this.wasmCameraPreset.pos) && Array.isArray(this.wasmCameraPreset.dir)) {
      const cp = this.wasmCameraPreset;
      const eyeX = cp.pos[0];
      const eyeY = cp.pos[1];
      const eyeZ = cp.pos[2];
      const dx = cp.dir[0];
      const dy = cp.dir[1];
      const dz = cp.dir[2];

      // Subtle atmospheric camera drift only when not explicitly disabled (official fixed Login camera has no hover parallax)
      const allowParallax = !(cp.disableHoverParallax || cp.allowOrbit === false);
      const driftAz = allowParallax ? (this._wasmParallaxX || 0) : 0;
      const driftEl = allowParallax ? (this._wasmParallaxY || 0) : 0;
      const lookX = eyeX + (dx * Math.cos(driftAz) - dz * Math.sin(driftAz)) * 100.0;
      const lookY = eyeY + (dy + driftEl) * 100.0;
      const lookZ = eyeZ + (dx * Math.sin(driftAz) + dz * Math.cos(driftAz)) * 100.0;

      this.target[0] = lookX;
      this.target[1] = lookY;
      this.target[2] = lookZ;
      if (this.lighting) {
        this.lighting.cameraPos = [eyeX, eyeY, eyeZ];
      }

      const rawFov = cp.fovRad || (60.0 * Math.PI / 180.0);
      const safeAspect = Math.max(0.5, aspect);
      let vFov;
      if (cp.fovIsHorizontal) {
        const halfTanX = Math.tan(rawFov * 0.5);
        let halfTanY = halfTanX / safeAspect;
        if (cp.maxHalfTanY > 0) halfTanY = Math.min(halfTanY, cp.maxHalfTanY);
        if (cp.maxHalfTanX > 0) halfTanY = Math.min(halfTanY, cp.maxHalfTanX / safeAspect);
        vFov = Math.max(0.35, Math.min(1.65, 2.0 * Math.atan(halfTanY)));
      } else {
        vFov = rawFov;
        if (cp.maxHalfTanY > 0 || cp.maxHalfTanX > 0) {
          let halfTanY = Math.tan(vFov * 0.5);
          if (cp.maxHalfTanY > 0) halfTanY = Math.min(halfTanY, cp.maxHalfTanY);
          if (cp.maxHalfTanX > 0) halfTanY = Math.min(halfTanY, cp.maxHalfTanX / safeAspect);
          vFov = Math.max(0.35, Math.min(1.65, 2.0 * Math.atan(halfTanY)));
        }
      }
      Mat4.perspective(this.projMatrix, vFov, aspect, cp.near || 0.5, cp.far || 6000.0, zeroToOneDepth);
      Mat4.lookAt(this.viewMatrix, [eyeX, eyeY, eyeZ], this.target, [0, 1, 0]);
      Mat4.multiply(this.viewProjMatrix, this.projMatrix, this.viewMatrix);
      return;
    }

    const azRad = this.azimuth * (Math.PI / 180.0);
    const elRad = this.elevation * (Math.PI / 180.0);
    const anchor = (this.freeCameraEnabled && Array.isArray(this.freeCameraPos))
      ? this.freeCameraPos
      : this.charPos;
    const targetHeightOffset = this.freeCameraEnabled ? 0.0 : 1.17;
    // Camera target tracks either free camera inspector anchor or authoritative player position
    this.target[0] = anchor[0];
    this.target[1] = anchor[1] + targetHeightOffset;
    this.target[2] = anchor[2];

    const orbitDist = this.freeCameraEnabled ? Math.max(0.5, this.distance) : this.distance;
    const dirX = Math.cos(elRad) * Math.sin(azRad);
    const dirY = Math.sin(elRad);
    const dirZ = Math.cos(elRad) * Math.cos(azRad);
    let eyeX = this.target[0] + orbitDist * dirX;
    let eyeY = this.target[1] + orbitDist * dirY;
    let eyeZ = this.target[2] + orbitDist * dirZ;

    if (!this.freeCameraEnabled &&
        !this.wasmCameraPreset &&
        this.engineMode === 'WASM_CRYENGINE' &&
        this.wasmClient?.initialized &&
        (this.wasmClient.getPhysicsEntityCount?.() || 0) > 0 &&
        typeof this.wasmClient.computeCameraSpringArm === 'function') {
      const spring = this.wasmClient.computeCameraSpringArm(
        this.target,
        [dirX, dirY, dirZ],
        orbitDist,
        { minDist: 0.75, radiusPad: 0.25, smoothAlpha: 0.2, resetHistory: Boolean(this._springCamReset) }
      );
      this._springCamReset = false;
      if (spring && Array.isArray(spring.cameraPos)) {
        eyeX = spring.cameraPos[0];
        eyeY = spring.cameraPos[1];
        eyeZ = spring.cameraPos[2];
      }
    }

    if (this.lighting) {
      if (!this.lighting.cameraPos) {
        this.lighting.cameraPos = [eyeX, eyeY, eyeZ];
      } else {
        this.lighting.cameraPos[0] = eyeX;
        this.lighting.cameraPos[1] = eyeY;
        this.lighting.cameraPos[2] = eyeZ;
      }
    }

    Mat4.perspective(this.projMatrix, 55.0 * (Math.PI / 180.0), aspect, 0.5, 8000.0, zeroToOneDepth);
    Mat4.lookAt(this.viewMatrix, [eyeX, eyeY, eyeZ], this.target, [0, 1, 0]);
    Mat4.multiply(this.viewProjMatrix, this.projMatrix, this.viewMatrix);
  },

  /**
   * Returns true if this browser tab and window currently hold active user focus (Requirement 3).
   */

  _isWasmCameraLocked() {
    return Boolean(
      this.engineMode === 'WASM_CRYENGINE' &&
      this.wasmCameraPreset &&
      this.wasmCameraPreset.allowOrbit === false
    );
  },

  /**
   * Releases fixed lobby camera lock and switches to orbital in-world gameplay view.
   */

  toggleFreeCamera(enabled) {
    const next = typeof enabled === 'boolean' ? enabled : !this.freeCameraEnabled;
    this.freeCameraEnabled = next;
    if (next && !this.freeCameraPos) {
      this.freeCameraPos = [this.charPos[0], this.charPos[1] + 4.0, this.charPos[2]];
    }
    return this.freeCameraEnabled;
  },


  pickWasmWorldAtClientXY(clientX, clientY) {
    if (!this.canvas || !this.wasmClient) return null;
    const rect = this._getCachedCanvasRect();
    const width = Math.max(1, rect.width || this.canvas.width || 1280);
    const height = Math.max(1, rect.height || this.canvas.height || 720);
    const normX = Math.max(0, Math.min(1, (clientX - (rect.left || 0)) / width));
    const normY = Math.max(0, Math.min(1, (clientY - (rect.top || 0)) / height));
    const ndcX = normX * 2.0 - 1.0;
    const ndcY = 1.0 - normY * 2.0;

    this._updateCameraMatrices(this.canvas.width || width, this.canvas.height || height);
    const camPos = this.lighting?.cameraPos || [0, 6, 12];
    const ray = Mat4.unprojectRay(ndcX, ndcY, this.viewProjMatrix, camPos, this.isZeroToOneDepth());
    if (!ray) return null;

    const hit = this.wasmClient.raycastWorld(ray.origin, ray.dir, 300.0);
    this.lastWasmRaycastHit = hit;
    if (hit?.hit && this.wasmAudioCatalog?.uiClick && this.soundBridge?.ctx?.state === 'running') {
      this.wasmClient.playSound2D(this.wasmAudioCatalog.uiClick, 0.7, false);
    }
    if (typeof this.onWasmRaycastHit === 'function') {
      this.onWasmRaycastHit(hit);
    }
    return hit;
  }

};
