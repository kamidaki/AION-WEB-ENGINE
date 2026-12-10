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
    const seenPickIds = new Set();
    for (const ent of (this._lastRemoteEntities || [])) {
      const oid = Number(ent?.objectId || 0);
      if (!oid || (this.localPlayerObjectId && oid === Number(this.localPlayerObjectId)) || seenPickIds.has(oid)) continue;
      seenPickIds.add(oid);
      const snap = this._remoteSnapshotState?.get(oid);
      const wx = snap ? snap.wx : (Number(ent.x) || 0);
      const wy = snap ? snap.wy : (Number(ent.z) || this.charPos?.[1] || 0);
      const wz = snap ? snap.wz : -(Number(ent.y) || 0);
        allEntities.push({
        ...ent,
        id: oid,
        objectId: oid,
        category: ent.isNpc ? (ent.isHostile ? 'hostile_npc' : 'npc') : 'player',
        position: [wx, wy, wz],
        radius: Math.max(1.45, Number(ent.boundRadius) || 1.55)
      });
    }
    if (this._remoteSnapshotState && typeof this._remoteSnapshotState.entries === 'function') {
      for (const [oidNum, snap] of this._remoteSnapshotState.entries()) {
        const oid = Number(oidNum || 0);
        if (!oid || (this.localPlayerObjectId && oid === Number(this.localPlayerObjectId)) || seenPickIds.has(oid)) continue;
        seenPickIds.add(oid);
        allEntities.push({
          id: oid,
          objectId: oid,
          isNpc: snap.entityType !== 1,
          name: snap.name || '',
          hpPercent: snap.hpPct,
          category: snap.entityType === 1 ? 'player' : 'npc',
          position: [snap.wx, snap.wy, snap.wz],
          radius: 1.55
        });
      }
    }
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

    // 2. Native CryPhysics walkable floor / terrain raycast in WASM_CRYENGINE mode
    if (this.engineMode === 'WASM_CRYENGINE' && this.wasmClient?.initialized && typeof this.wasmClient.raycastWorld === 'function') {
      let curOrigin = [ray.origin[0], ray.origin[1], ray.origin[2]];
      let traveled = 0;
      for (let pass = 0; pass < 4 && traveled < 220.0; pass++) {
        const pHit = this.wasmClient.raycastWorld(curOrigin, ray.dir, 220.0 - traveled);
        if (!pHit?.hit || !Array.isArray(pHit.hitPos)) break;
        const isBarrier = /nowalk_obstacle|collision_wall|occluder/i.test(pHit.label || '')
          || pHit.entityId === 100
          || pHit.entityId >= 2000;
        const ny = Number(pHit.hitNormal?.[1]) || 0;
        if (!isBarrier && (pHit.isTerrain || ny >= 0.35)) {
          return {
            hit: true,
            category: 'ground',
            entityId: null,
            entity: null,
            point: [pHit.hitPos[0], pHit.hitPos[1], pHit.hitPos[2]],
            normal: pHit.hitNormal || [0, 1, 0],
            distance: traveled + (Number(pHit.distance) || 0),
            normX,
            normY
          };
        }
        const adv = Math.max(0.35, (Number(pHit.distance) || 0) + 0.25);
        traveled += adv;
        curOrigin = [
          curOrigin[0] + ray.dir[0] * adv,
          curOrigin[1] + ray.dir[1] * adv,
          curOrigin[2] + ray.dir[2] * adv
        ];
      }
    }

    // 3. Ray-march against the 3D terrain heightfield (WorldStreamingManager H32 or fallback grid)
    const samplePickY = (x, z) => {
      if (this.engineMode === 'WASM_CRYENGINE' && this.worldStreamer?.sampleHeight) {
        const h = this.worldStreamer.sampleHeight(x, z);
        if (Number.isFinite(h)) return h;
      }
      if (this.engineMode === 'WASM_CRYENGINE' && Number.isFinite(this.charPos?.[1])) {
        return this.charPos[1];
      }
      return this.sampleTerrainHeight(x, z);
    };
    const maxDist = 250.0;
    const stepSize = 1.0;
    let prevT = 0.5;
    let prevDiff = (ray.origin[1] + ray.dir[1] * prevT) - samplePickY(ray.origin[0] + ray.dir[0] * prevT, ray.origin[2] + ray.dir[2] * prevT);

    for (let t = 1.0; t <= maxDist; t += stepSize) {
      const rx = ray.origin[0] + ray.dir[0] * t;
      const ry = ray.origin[1] + ray.dir[1] * t;
      const rz = ray.origin[2] + ray.dir[2] * t;
      const terrainY = samplePickY(rx, rz);
      const diff = ry - terrainY;

      if (diff <= 0.0 && prevDiff >= 0.0) {
        let lo = prevT;
        let hi = t;
        for (let iter = 0; iter < 8; iter++) {
          const mid = 0.5 * (lo + hi);
          const mx = ray.origin[0] + ray.dir[0] * mid;
          const my = ray.origin[1] + ray.dir[1] * mid;
          const mz = ray.origin[2] + ray.dir[2] * mid;
          if (my - samplePickY(mx, mz) > 0) lo = mid;
          else hi = mid;
        }
        const finalT = 0.5 * (lo + hi);
        const gx = ray.origin[0] + ray.dir[0] * finalT;
        const gz = ray.origin[2] + ray.dir[2] * finalT;
        const gy = samplePickY(gx, gz);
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
        const gy = this.engineMode === 'WASM_CRYENGINE' ? basePlaneY : samplePickY(gx, gz);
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

  _projectWorldToCanvas(wx, wy, wz, sw, sh, vpMatrix = null) {
    const m = vpMatrix || this.viewProjMatrix;
    if (!m || m.length < 16) return null;
    const cx = m[0] * wx + m[4] * wy + m[8] * wz + m[12];
    const cy = m[1] * wx + m[5] * wy + m[9] * wz + m[13];
    const cw = m[3] * wx + m[7] * wy + m[11] * wz + m[15];
    if (!Number.isFinite(cw) || cw <= 0.05) return null;
    return [((cx / cw) * 0.5 + 0.5) * sw, (0.5 - (cy / cw) * 0.5) * sh];
  },

  _capturePortraitFromCurrentCanvas(vpMatrix = null, opts = null) {
    if (!this.canvas || typeof document === 'undefined') return false;
    const sw = this.canvas.width || 1280;
    const sh = this.canvas.height || 720;
    if (sw <= 0 || sh <= 0) return false;
    const px = Number(opts?.cx ?? this.charPos?.[0]) || 0;
    const py = Number(opts?.feetY ?? this.charPos?.[1]) || 0;
    const pz = Number(opts?.cz ?? this.charPos?.[2]) || 0;
    const charH = Number(opts?.charHeight) || 1.76;
    const feetPt = this._projectWorldToCanvas(px, py, pz, sw, sh, vpMatrix);
    const headPt = this._projectWorldToCanvas(px, py + charH * 0.87, pz, sw, sh, vpMatrix);
    const crownPt = this._projectWorldToCanvas(px, py + charH * 1.03, pz, sw, sh, vpMatrix);
    let sx, sy, side;
    let bx, by, bw, bh;
    if (headPt && crownPt && feetPt && Math.abs(feetPt[1] - crownPt[1]) >= 40) {
      const bodyPx = Math.abs(feetPt[1] - crownPt[1]);
      side = Math.max(40, Math.min(Math.round(sh * 0.30), Math.round(bodyPx * 0.27)));
      sx = Math.max(0, Math.min(sw - side, Math.round(headPt[0] - side * 0.5)));
      sy = Math.max(0, Math.min(sh - side, Math.round(headPt[1] - side * 0.44)));
      bh = Math.max(140, Math.min(sh, Math.round(bodyPx * 1.14)));
      bw = Math.min(sw, Math.round(bh * (320 / 480)));
      bx = Math.max(0, Math.min(sw - bw, Math.round(headPt[0] - bw * 0.5)));
      by = Math.max(0, Math.min(sh - bh, Math.round(crownPt[1] - bodyPx * 0.07)));
    } else {
      side = Math.round(Math.min(sw, sh) * 0.16);
      sx = Math.max(0, Math.round((sw - side) * 0.5));
      sy = Math.max(0, Math.round(sh * 0.24));
      bh = Math.round(sh * 0.72);
      bw = Math.round(bh * (320 / 480));
      bx = Math.max(0, Math.round((sw - bw) * 0.5));
      by = Math.max(0, Math.round(sh * 0.14));
    }
    try {
      const snap = document.createElement('canvas');
      snap.width = 128;
      snap.height = 128;
      const sctx = snap.getContext('2d');
      if (!sctx) return false;
      sctx.clearRect(0, 0, 128, 128);
      sctx.drawImage(this.canvas, sx, sy, side, side, 0, 0, 128, 128);
      const probes = [[64, 64], [52, 56], [76, 56], [64, 80], [64, 42]];
      let hasNonZero = false;
      for (const [qx, qy] of probes) {
        const d = sctx.getImageData(qx, qy, 1, 1).data;
        if (d && d[3] >= 16 && (d[0] > 4 || d[1] > 4 || d[2] > 4)) {
          hasNonZero = true;
          break;
        }
      }
      if (!hasNonZero) return false;

      const bodySnap = document.createElement('canvas');
      bodySnap.width = 320;
      bodySnap.height = 480;
      const bctx = bodySnap.getContext('2d');
      if (bctx) {
        bctx.clearRect(0, 0, 320, 480);
        bctx.drawImage(this.canvas, bx, by, bw, bh, 0, 0, 320, 480);
        if (opts?.requireForeground) {
          const bg = bctx.getImageData(6, 6, 1, 1).data;
          let hasFg = false;
          for (const [fx, fy] of [[160, 140], [160, 220], [160, 300], [140, 200], [180, 200]]) {
            const p = bctx.getImageData(fx, fy, 1, 1).data;
            const diff = Math.abs(p[0] - bg[0]) + Math.abs(p[1] - bg[1]) + Math.abs(p[2] - bg[2]);
            if (diff > 18) { hasFg = true; break; }
          }
          if (!hasFg) return false;
        }
        this._cachedFullBodyPortraitCanvas = bodySnap;
      }
      this._cachedHudPortraitCanvas = snap;
      return true;
    } catch {
      return false;
    }
  },

  captureFrontPortraitSnapshot() {
    return this._capturePortraitFromCurrentCanvas(this.viewProjMatrix, null);
  },

  _renderStudioPortraitPass(opaqueItems, transparentItems, localCharWorldMatrix, wantHdrPost = true) {
    if (!this.backend || !this.canvas || !localCharWorldMatrix) return false;
    const sw = this.canvas.width || 1280;
    const sh = this.canvas.height || 720;
    if (sw <= 0 || sh <= 0) return false;
    const localItems = [];
    for (const bucket of [opaqueItems, transparentItems]) {
      for (let i = 0; i < (bucket?.length || 0); i++) {
        const it = bucket[i];
        if (it?.gpuMesh && (it.isLocalSkinnedCharacter || it.isLocalAttachment)) {
          localItems.push(it);
        }
      }
    }
    if (localItems.length === 0) return false;

    const cx = localCharWorldMatrix[12];
    const cy = localCharWorldMatrix[13];
    const cz = localCharWorldMatrix[14];
    const b = this.wasmCharBaseBounds;
    const rawH = (b && Number.isFinite(b[4] - b[1])) ? (b[4] - b[1]) : 1.76;
    const charHeight = Math.max(1.2, Math.min(2.4, rawH * (this.wasmLocalCharScaleMul || 1.0)));
    const feetY = Number.isFinite(this.charPos?.[1]) ? this.charPos[1] : (cy + (b?.[1] || 0));
    const midY = feetY + charHeight * 0.52;

    let fx = localCharWorldMatrix[8];
    let fz = localCharWorldMatrix[10];
    const fLen = Math.hypot(fx, fz) || 1.0;
    fx /= fLen;
    fz /= fLen;
    const rx = fz;
    const rz = -fx;
    const dist = Math.max(2.6, charHeight * 1.68);
    const eye = [cx + fx * dist + rx * 0.14, midY + 0.08, cz + fz * dist + rz * 0.14];
    const target = [cx, midY, cz];

    const sProj = Mat4.create();
    const sView = Mat4.create();
    const sVP = Mat4.create();
    Mat4.perspective(sProj, 38.0 * Math.PI / 180.0, sw / Math.max(1, sh), 0.25, 25.0, this.isZeroToOneDepth());
    Mat4.lookAt(sView, eye, target, [0, 1, 0]);
    Mat4.multiply(sVP, sProj, sView);

    const kDirX = fx * 0.72 + rx * 0.44;
    const kDirY = 0.52;
    const kDirZ = fz * 0.72 + rz * 0.44;
    const kLen = Math.hypot(kDirX, kDirY, kDirZ) || 1.0;
    const studioLighting = {
      sunDir: [kDirX / kLen, kDirY / kLen, kDirZ / kLen],
      sunColor: [1.14, 1.10, 1.06],
      ambientColor: [0.34, 0.39, 0.50],
      fogColor: [0.024, 0.052, 0.108],
      fogDensity: 0.0,
      cameraPos: eye,
      specularStrength: 0.38,
      shininess: 44.0,
      gamma: 2.2,
      shadows: false,
      envCubemap: this.envCubemapTex || null
    };

    // Deep sapphire studio clear color matching Aion Classic 5.0 Profile [P] (Aion0000.jpg)
    this.backend.beginFrame([0.022, 0.048, 0.102, 1.0], 1.0, { postProcess: wantHdrPost });
    for (let i = 0; i < localItems.length; i++) {
      const item = localItems[i];
      const baseLighting = {
        ...studioLighting,
        specularStrength: item.specLevel ?? 0.38,
        shininess: item.specShininess ?? 44.0,
        emissiveStrength: item.selfIllum ?? 0.5,
        ignoreFog: 1.0,
        unlitMode: 0.0,
        depthWrite: item.depthWrite !== false,
        additive: Boolean(item.additive),
        alphaTest: Number(item.alphaTest || 0.0),
        opacity: Number.isFinite(item.opacity) ? item.opacity : 1.0,
        twoSided: item.isSkinned ? item.twoSided !== false : true,
        shaderName: item.materialDescs?.shaderName || item.shaderName || 'Illum',
        hasTexture: item.gpuTexture ? 1.0 : 0.0,
        bonePalette: item.bonePalette || null
      };
      if (Array.isArray(item.gpuSubmeshes) && item.gpuSubmeshes.length > 0) {
        for (const sm of item.gpuSubmeshes) {
          this.backend.drawIndexed(
            item.gpuMesh,
            item.modelMatrix,
            sVP,
            {
              ...baseLighting,
              twoSided: sm.twoSided ?? baseLighting.twoSided,
              additive: Boolean(sm.additive ?? baseLighting.additive),
              opacity: Number.isFinite(sm.opacity) ? sm.opacity : baseLighting.opacity,
              alphaTest: Number.isFinite(sm.alphaTest) ? sm.alphaTest : baseLighting.alphaTest,
              hasTexture: sm.gpuTexture ? 1.0 : baseLighting.hasTexture
            },
            sm.gpuMaterial || sm.gpuTexture || item.gpuMaterial || item.gpuTexture || null,
            sm
          );
        }
      } else {
        this.backend.drawIndexed(
          item.gpuMesh,
          item.modelMatrix,
          sVP,
          baseLighting,
          item.gpuMaterial || item.gpuTexture || null
        );
      }
    }
    this.backend.endFrame();

    const ok = this._capturePortraitFromCurrentCanvas(sVP, {
      cx,
      feetY,
      cz,
      charHeight,
      requireForeground: true
    });
    if (ok) {
      this._needStudioPortraitCapture = false;
      this._frontPortraitCaptured = true;
      this._flushPendingPortraits();
    }
    return ok;
  },

  _blitPortraitNow(targetCanvas) {
    if (!targetCanvas || !this.canvas || typeof targetCanvas.getContext !== 'function') return false;
    const ctx = targetCanvas.getContext('2d');
    if (!ctx) return false;
    const tw = Math.max(1, targetCanvas.width || 240);
    const th = Math.max(1, targetCanvas.height || 340);
    const isSmallHudPortrait = tw <= 128 && th <= 128;
    if (isSmallHudPortrait && this._cachedHudPortraitCanvas) {
      try {
        ctx.clearRect(0, 0, tw, th);
        ctx.save();
        if (typeof ctx.beginPath === 'function' && typeof ctx.arc === 'function' && typeof ctx.clip === 'function') {
          ctx.beginPath();
          ctx.arc(tw * 0.5, th * 0.5, Math.min(tw, th) * 0.48, 0, Math.PI * 2);
          ctx.closePath();
          ctx.clip();
        }
        ctx.drawImage(this._cachedHudPortraitCanvas, 0, 0, 128, 128, 0, 0, tw, th);
        ctx.restore();
        return true;
      } catch { }
    }
    if (!isSmallHudPortrait && this._cachedFullBodyPortraitCanvas) {
      try {
        const bw = this._cachedFullBodyPortraitCanvas.width || 320;
        const bh = this._cachedFullBodyPortraitCanvas.height || 480;
        ctx.clearRect(0, 0, tw, th);
        const grad = typeof ctx.createRadialGradient === 'function'
          ? ctx.createRadialGradient(tw * 0.5, th * 0.44, tw * 0.08, tw * 0.5, th * 0.5, Math.max(tw, th) * 0.68)
          : null;
        if (grad) {
          grad.addColorStop(0, '#142640');
          grad.addColorStop(0.65, '#0b182c');
          grad.addColorStop(1, '#050b15');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, tw, th);
        }
        const scale = Math.min(tw / bw, (th * 0.90) / bh);
        const dw = Math.round(bw * scale);
        const dh = Math.round(bh * scale);
        const dx = Math.round((tw - dw) * 0.5);
        const dy = Math.round(th * 0.08 + ((th * 0.90) - dh) * 0.5);
        ctx.drawImage(this._cachedFullBodyPortraitCanvas, 0, 0, bw, bh, dx, dy, dw, dh);
        // Subtle radial vignette around outer edges so the studio crop melts smoothly into the navy backdrop
        if (typeof ctx.createRadialGradient === 'function') {
          const vig = ctx.createRadialGradient(tw * 0.5, th * 0.52, Math.min(dw, dh) * 0.36, tw * 0.5, th * 0.52, Math.max(tw, th) * 0.58);
          vig.addColorStop(0, 'rgba(5, 11, 21, 0)');
          vig.addColorStop(0.75, 'rgba(5, 11, 21, 0.25)');
          vig.addColorStop(1, 'rgba(5, 11, 21, 0.82)');
          ctx.fillStyle = vig;
          ctx.fillRect(0, 0, tw, th);
        }
        return true;
      } catch { }
    }
    // Never overwrite Profile [P]'s native v5_paperdoll_bg studio backdrop with a raw world-camera crop
    // when the offscreen full-body character portrait has not been captured yet.
    if (!isSmallHudPortrait) {
      ctx.clearRect(0, 0, tw, th);
      return false;
    }
    if (!this._cachedHudPortraitCanvas && !this.localPlayerObjectId && this.mode !== 'in_world') {
      ctx.clearRect(0, 0, tw, th);
      return false;
    }
    const sw = this.canvas.width || 1280;
    const sh = this.canvas.height || 720;
    if (sw <= 0 || sh <= 0) return false;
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

  applyCustomZoom(targetZoomT = 0, durationSec = 0.22) {
    const pair = this._customCameraPair;
    if (!pair || !pair.full || !pair.zoom) return;
    const t = Math.max(0, Math.min(1, Number(targetZoomT) || 0));
    pair.zoomT = t;
    const f = pair.full;
    const z = pair.zoom;
    const pos = [
      f.pos[0] + (z.pos[0] - f.pos[0]) * t,
      f.pos[1] + (z.pos[1] - f.pos[1]) * t,
      f.pos[2] + (z.pos[2] - f.pos[2]) * t
    ];
    let dx = f.dir[0] + (z.dir[0] - f.dir[0]) * t;
    let dy = f.dir[1] + (z.dir[1] - f.dir[1]) * t;
    let dz = f.dir[2] + (z.dir[2] - f.dir[2]) * t;
    const dLen = Math.hypot(dx, dy, dz) || 1.0;
    const fovRad = (Number(f.fovRad) || 0.78) + ((Number(z.fovRad) || 0.42) - (Number(f.fovRad) || 0.78)) * t;
    this.setCameraPresetSmooth({
      ...f,
      pos,
      dir: [dx / dLen, dy / dLen, dz / dLen],
      fovRad
    }, durationSec);
  },

  setCameraPresetSmooth(targetPreset, durationSec = 0.45) {
    if (!targetPreset || !Array.isArray(targetPreset.pos) || !Array.isArray(targetPreset.dir)) return;
    if (!this.wasmCameraPreset || durationSec <= 0.01) {
      this._camLerp = null;
      this.wasmCameraPreset = { ...targetPreset, pos: [...targetPreset.pos], dir: [...targetPreset.dir] };
      return;
    }
    const cur = this.wasmCameraPreset;
    this._camLerp = {
      fromPos: [...cur.pos],
      fromDir: [...cur.dir],
      fromFov: Number(cur.fovRad) || 1.0472,
      toPreset: { ...targetPreset, pos: [...targetPreset.pos], dir: [...targetPreset.dir] },
      startMs: (typeof performance !== 'undefined' ? performance.now() : Date.now()),
      durationMs: Math.max(50, durationSec * 1000)
    };
  },

  _updateCameraMatrices(width, height) {
    const aspect = Math.max(1, width) / Math.max(1, height);
    const zeroToOneDepth = this.isZeroToOneDepth();

    if (this._camLerp && this.wasmCameraPreset) {
      const nowMs = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      const rawT = Math.max(0, Math.min(1, (nowMs - this._camLerp.startMs) / this._camLerp.durationMs));
      const t = rawT * rawT * (3 - 2 * rawT);
      const to = this._camLerp.toPreset;
      const p0 = this._camLerp.fromPos;
      const d0 = this._camLerp.fromDir;
      const lx = d0[0] + (to.dir[0] - d0[0]) * t;
      const ly = d0[1] + (to.dir[1] - d0[1]) * t;
      const lz = d0[2] + (to.dir[2] - d0[2]) * t;
      const dLen = Math.hypot(lx, ly, lz) || 1.0;
      this.wasmCameraPreset = {
        ...to,
        pos: [
          p0[0] + (to.pos[0] - p0[0]) * t,
          p0[1] + (to.pos[1] - p0[1]) * t,
          p0[2] + (to.pos[2] - p0[2]) * t
        ],
        dir: [lx / dLen, ly / dLen, lz / dLen],
        fovRad: this._camLerp.fromFov + ((Number(to.fovRad) || 1.0472) - this._camLerp.fromFov) * t
      };
      if (rawT >= 1.0) this._camLerp = null;
    }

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
        vFov = Math.max(0.20, Math.min(1.65, 2.0 * Math.atan(halfTanY)));
      } else {
        vFov = rawFov;
        if (cp.maxHalfTanY > 0 || cp.maxHalfTanX > 0) {
          let halfTanY = Math.tan(vFov * 0.5);
          if (cp.maxHalfTanY > 0) halfTanY = Math.min(halfTanY, cp.maxHalfTanY);
          if (cp.maxHalfTanX > 0) halfTanY = Math.min(halfTanY, cp.maxHalfTanX / safeAspect);
          vFov = Math.max(0.20, Math.min(1.65, 2.0 * Math.atan(halfTanY)));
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
        this.wasmClient?.initialized) {
      const hasPhys = (this.wasmClient.getPhysicsEntityCount?.() || 0) > 0;
      let resolvedDist = orbitDist;
      const minCamDist = 1.25;
      const padDist = 0.34;
      const selfSkipDist = 0.65;

      if (hasPhys && typeof this.wasmClient.computeCameraSpringArm === 'function') {
        const spring = this.wasmClient.computeCameraSpringArm(
          this.target,
          [dirX, dirY, dirZ],
          orbitDist,
          { minDist: minCamDist, radiusPad: padDist, smoothAlpha: 1.0, resetHistory: Boolean(this._springCamReset) }
        );
        if (spring && Number.isFinite(Number(spring.resolvedDistance))) {
          resolvedDist = Math.min(resolvedDist, Math.max(minCamDist, Number(spring.resolvedDistance)));
        }
      }
      // Multi-whisker raycast guard starting outside player capsule & ignoring character/NPC capsules (id=100 or >=2000)
      if (hasPhys && typeof this.wasmClient.raycastWorld === 'function' && orbitDist > selfSkipDist + 0.1) {
        const rightX = Math.cos(azRad);
        const rightZ = -Math.sin(azRad);
        const offsets = [
          [0, 0, 0],
          [rightX * 0.24, 0, rightZ * 0.24],
          [-rightX * 0.24, 0, -rightZ * 0.24],
          [0, 0.20, 0]
        ];
        const rayMax = (orbitDist - selfSkipDist) + 0.15;
        for (let oi = 0; oi < offsets.length; oi++) {
          const off = offsets[oi];
          const origin = [
            this.target[0] + off[0] + dirX * selfSkipDist,
            this.target[1] + off[1] + dirY * selfSkipDist,
            this.target[2] + off[2] + dirZ * selfSkipDist
          ];
          const hit = this.wasmClient.raycastWorld(origin, [dirX, dirY, dirZ], rayMax);
          const hitEntId = Number(hit?.entityId || 0);
          if (hitEntId === 100 || hitEntId >= 2000) continue;
          if (hit?.hit && Number.isFinite(hit.distance) && hit.distance > 0.02) {
            const totalHitDist = selfSkipDist + hit.distance;
            if (totalHitDist < resolvedDist + padDist) {
              const safeD = Math.max(minCamDist, totalHitDist - padDist);
              if (safeD < resolvedDist) resolvedDist = safeD;
            }
          }
        }
      }
      // Instant pull-in when occluded; smooth release outward when obstruction clears
      const prevCamDist = Number.isFinite(this._smoothedCamDist) ? this._smoothedCamDist : orbitDist;
      if (this._springCamReset || resolvedDist <= prevCamDist) {
        this._smoothedCamDist = resolvedDist;
      } else {
        this._smoothedCamDist = prevCamDist + (resolvedDist - prevCamDist) * 0.16;
      }
      this._springCamReset = false;
      const effDist = Math.max(minCamDist, Math.min(orbitDist, this._smoothedCamDist));
      eyeX = this.target[0] + effDist * dirX;
      eyeY = this.target[1] + effDist * dirY;
      eyeZ = this.target[2] + effDist * dirZ;

      // Clamp camera strictly above terrain/bridge floor so low elevation never clips underground
      const floorH = this.worldStreamer?.sampleHeight?.(eyeX, eyeZ);
      if (Number.isFinite(floorH) && Math.abs(floorH - this.target[1]) < 12.0 && eyeY < floorH + 0.38) {
        eyeY = floorH + 0.38;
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

    // Authentic CryEngine 1 Aion Classic vertical FOV (50 deg matches native 16:9 Aion0006/Aion0013 framing without edge distortion)
    const worldFovDeg = Number.isFinite(Number(this.worldFovDeg)) ? this.worldFovDeg : 50.0;
    Mat4.perspective(this.projMatrix, worldFovDeg * (Math.PI / 180.0), aspect, 0.25, 8000.0, zeroToOneDepth);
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
