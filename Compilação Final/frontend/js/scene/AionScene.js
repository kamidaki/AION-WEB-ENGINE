// public/js/scene/AionScene.js
// AION WEB ENGINE Scene Controller (WASM_CRYENGINE + WebGPU / WebGL2 RAL)

import { Mat4 } from './Math3D.js';
import { CursorManager, CursorState } from '../ui/CursorManager.js';
import { WebAudioSoundBridge } from '../audio/WebAudioSoundBridge.js';
import { VisibilityCuller } from './VisibilityCuller.js';
import { AnimationController, AnimState } from './AnimationController.js';
import { CharacterLODManager } from './CharacterLODManager.js';
import { VfxParticleSystem } from './VfxParticleSystem.js';
import { DecalManager } from './DecalManager.js';
import { CombatTextManager } from './CombatTextManager.js';
import { computeCsmCascades } from '../ral/ShadowCascadeHelper.js';

export class AionScene {
  constructor(canvas, backend, assets, options = {}) {
    this.canvas = canvas;
    this.backend = backend;
    this.assets = assets || {};
    this.sessionId = options.sessionId || ('sess_' + Math.random().toString(36).slice(2, 10));
    this.onMetrics = options.onMetrics || (() => {});
    this.onSessionRedirectLogin = options.onSessionRedirectLogin || null;
    this.engineMode = options.engineMode || 'WASM_CRYENGINE';

    // Camera state for 3D Orbit Mode (Optimized for Poeta hill view)
    this.azimuth = 45.0; // degrees
    this.elevation = 20.0; // degrees
    this.distance = 14.0;
    this.target = [0.0, 3.4, 0.0];

    // Mouse interaction state
    this.isDragging = false;
    this.dragButton = 0;
    this.dragMovedDistance = 0;
    this.mouseDownX = 0;
    this.mouseDownY = 0;
    this.lastMouseX = 0;
    this.lastMouseY = 0;

    // Multi-Monitor / Window Focus Isolation State (Requirement 3)
    this.hasWindowFocus = typeof document !== 'undefined'
      ? (!document.hidden && (typeof document.hasFocus === 'function' ? document.hasFocus() : true))
      : true;
    this.activeKeys = new Set();
    this.activeButtons = new Set();
    this.focusIsolationEvents = 0;

    // Input Latency Instrumentation (Requirement 1)
    this.inputQueueDepth = 0;
    this._pendingInputForFrame = false;
    this._lastInputPerfTs = 0;
    this._cachedCanvasRect = null;
    this._pendingHoverPick = null;
    this.inputTelemetry = {
      inputEventTimestamp: 0,
      inputProcessingTimestamp: 0,
      inputToActionLatencyMs: 0,
      localInputLatencyMs: 0,
      inputToFrameLatencyMs: 0,
      inputQueueDepth: 0,
      avgInputToActionMs: 0,
      avgInputToFrameMs: 0,
      networkRttMs: null,
      totalEventsProcessed: 0
    };

    // Authentic Lighting state (Vivid CryEngine Sunlight & Half-Lambert Wrap)
    this.lighting = {
      sunDir: [0.577, 0.707, 0.408],
      sunColor: [1.3, 1.25, 1.1],
      ambientColor: [0.65, 0.70, 0.80],
      fogColor: [0.55, 0.70, 0.90],
      fogDensity: 0.0006
    };

    // Neutral 1.0 multiplier lighting for 2D/Quad Frame Presentation (preserves authentic colors)
    this.quadLighting = {
      sunDir: [0.0, 0.0, 1.0],
      sunColor: [0.0, 0.0, 0.0],
      ambientColor: [1.0, 1.0, 1.0],
      fogColor: [0.0, 0.0, 0.0],
      fogDensity: 0.0
    };

    // Pre-allocated Matrices (Zero GC allocation per frame)
    this.viewMatrix = Mat4.create();
    this.projMatrix = Mat4.create();
    this.viewProjMatrix = Mat4.create();
    this.identityMatrix = Mat4.create();
    this.terrainModelMatrix = Mat4.create();
    this.charModelMatrix = Mat4.create();
    this.entityModelMatrix = Mat4.create();
    this.quadModelMatrix = Mat4.create();
    this.liveFrameAspect = 16.0 / 9.0;

    // Coalesced camera orbit state
    this._pendingOrbitDeltaAzimuth = 0;
    this._pendingOrbitDeltaElevation = 0;
    this._orbitRafPending = false;

    // Scene Meshes & Textures
    this.terrainGpuMesh = null;
    this.terrainTexture = null;
    this.charGpuMesh = null;
    this.charTexture = null;

    // 3D Viewport Presentation State
    this.quadGpuMesh = null;

    // Pre-allocated 120-frame ring buffer for zero-GC telemetry (Requirement 5)
    this.frameTimeRing = new Float32Array(120);
    this.frameTimeScratch = new Float32Array(120);
    this.frameTimeIndex = 0;
    this.frameTimeCount = 0;
    this.recentFrameTimes = []; // Backward-compatible view updated periodically

    this.metrics = {
      fps: 120,
      avgFrameTimeMs: 8.33,
      frameTimeMs: '8.3',
      low1PercentFps: 110,
      low1Percent: 110,
      cpuFrameTimeMs: 0.45,
      gpuFrameTimeMs: 1.20,
      memoryUsageMb: 48.0,
      vramMb: '12.5',
      droppedFrames: 0,
      inputLatencyMs: 0.15,
      drawCalls: 1,
      vertexCount: 0
    };

    // Character & World Navigation State (Requirement 2)
    this.charPos = [0.0, 0.0, 0.0];
    this.charRotY = 0.0;
    this.moveSpeed = 6.0; // Authentic Aion base run speed (6.0 m/s)
    this.moveDestination = null;
    this._wasMovingLocally = false;
    this._lastNetMoveSentMs = 0;
    this.freeCameraEnabled = false;
    this.freeCameraPos = null;
    this.freeCameraSpeed = 48.0;
    this.visibilityCuller = new VisibilityCuller();
    this.worldStreamer = null;
    this._lastFrameDrawCalls = 0;
    this.selectedEntity = null;
    this.lastPickedHit = null;

    // Dynamic 3D World Entities (received from server delta sync, zero hardcoded mock entities)
    this.worldEntities = [];
    this.remotePlayers = new Map();
    this._remoteSnapshotState = new Map();
    this._remoteItemsByObjId = new Map();
    this._lastWorldSpawnVersion = -1;
    this._lastWorldSnapshotVersion = -1;
    this._lastDeadReckonPerfMs = 0;

    // Terrain height lookup cache
    this._terrainHeightGrid = null;
    this._buildTerrainHeightIndex();

    this.running = true;
    this.isPaused = false;
    this.wasmClient = options.wasmClient || null;
    this.soundBridge = options.soundBridge || (this.wasmClient ? new WebAudioSoundBridge(this.wasmClient) : null);
    this.onWasmRaycastHit = options.onWasmRaycastHit || null;
    this.onWasmInputState = options.onWasmInputState || null;
    this.lastWasmRaycastHit = null;
    this.lastWasmInputState = { actionMask: 0, moveX: 0, moveZ: 0, summary: 'IDLE', eventCount: 0 };
    this.wasmTerrainMesh = null;
    this.wasmCharHomeGroundY = 0;
    this.wasmCharHomeCenterY = 0;
    this.wasmCharBaseBounds = null;
    this.wasmAudioCatalog = null;
    this.wasmCameraPreset = null;
    this.wasmSkyboxItems = [];
    this.wasmSkydomeItems = [];
    this._wasmParallaxX = 0;
    this._wasmParallaxY = 0;
    this.wasmAnimTimeSec = 0.0;
    this.wasmAnimDuration = 5.0;
    this.wasmAnimEnabled = true;
    this._lastWasmAnimNow = 0;
    this.wasmLocalAnimHandle = 0;
    this.wasmLocalBonePalette = null;
    this._remoteAnimInstances = new Map();
    this._attachmentTmpBoneMat = new Float32Array(16);
    this.charLodManager = new CharacterLODManager();
    this.graphicsQuality = options.graphicsQuality || 'HIGH';
    this.renderScale = 1.0;
    this.engineCursorState = CursorState.BASIC;
    this.cursorManager = new CursorManager(this.canvas);
    this.animationController = new AnimationController(this.wasmClient);
    this.vfxSystem = null;
    this.decalManager = new DecalManager({ backend: this.backend });
    this.combatTextManager = new CombatTextManager({ wasmClient: this.wasmClient, backend: this.backend });
    this._flyMode = 0; // 0 = ground, 1 = flying, 2 = gliding
    this._inWindstream = null;
    this.noGlideZones = [];
    this.onEmotionAction = options.onEmotionAction || null;
    this.onWindstreamStep = options.onWindstreamStep || null;
    this.onCutsceneFrame = options.onCutsceneFrame || null;
    this.onCutsceneEnded = options.onCutsceneEnded || null;
    this.activeCutscene = null;
    this._activeCutsceneState = null;
    this.selectedTargetObjectId = 0;
    this._wasmLockedStatePose = false;
    this.setGraphicsQuality(this.graphicsQuality);
    if (Number.isFinite(Number(options.renderScale)) && Number(options.renderScale) > 0) {
      this.renderScale = Math.max(0.25, Math.min(2.0, Number(options.renderScale)));
      this._syncCanvasResolution(true);
    }
    this._setupInputListeners();
    if (this.engineMode !== 'WASM_CRYENGINE') {
      this._uploadGpuResources();
    }

    this.lastFrameTime = performance.now();
    this.lastSimTime = this.lastFrameTime;
    this._frameLoop();
  }

  /**
   * Builds a spatial height index over a loaded terrain mesh or heightfield for bilinear queries.
   */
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
  }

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
  }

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
  }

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

    const ray = Mat4.unprojectRay(ndcX, ndcY, this.viewProjMatrix);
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
  }

  _updateCameraMatrices(width, height) {
    const aspect = Math.max(1, width) / Math.max(1, height);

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
      Mat4.perspective(this.projMatrix, fovRad, aspect, 0.5, 8000.0);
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
      Mat4.perspective(this.projMatrix, vFov, aspect, cp.near || 0.5, cp.far || 6000.0);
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

    Mat4.perspective(this.projMatrix, 55.0 * (Math.PI / 180.0), aspect, 0.5, 8000.0);
    Mat4.lookAt(this.viewMatrix, [eyeX, eyeY, eyeZ], this.target, [0, 1, 0]);
    Mat4.multiply(this.viewProjMatrix, this.projMatrix, this.viewMatrix);
  }

  /**
   * Returns true if this browser tab and window currently hold active user focus (Requirement 3).
   */
  hasInputFocus() {
    if (!this.hasWindowFocus) return false;
    if (typeof document !== 'undefined') {
      if (document.hidden) return false;
      if (typeof document.hasFocus === 'function' && !document.hasFocus()) return false;
    }
    return true;
  }

  /**
   * Immediately halts input capture and releases all held keys/buttons when focus is lost (Requirement 3).
   */
  _handleFocusLoss(reason = 'window_blur') {
    const isFs = Boolean(
      this._isFullscreenTransitioning ||
      (typeof document !== 'undefined' && (
        document.fullscreenElement ||
        document.webkitFullscreenElement ||
        document.mozFullScreenElement ||
        document.msFullscreenElement ||
        (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(display-mode: fullscreen)').matches) ||
        (typeof window !== 'undefined' && typeof screen !== 'undefined' && Math.abs(window.innerHeight - screen.height) <= 4 && Math.abs(window.innerWidth - screen.width) <= 4)
      ))
    );
    if (isFs) {
      return;
    }
    const hadFocus = this.hasWindowFocus || this.isDragging || this.activeKeys.size > 0 || this.activeButtons.size > 0;
    this.hasWindowFocus = false;
    this.isDragging = false;
    this.focusIsolationEvents++;

    if (typeof document !== 'undefined' && document.exitPointerLock && document.pointerLockElement) {
      try { document.exitPointerLock(); } catch {}
    }

    // Release all tracked keys and mouse buttons
    this.activeKeys.clear();
    this.activeButtons.clear();

    if (hadFocus && this.wasmClient && typeof this.wasmClient.setInputState === 'function') {
      try {
        this.wasmClient.setInputState(0, 0, 0, 0, 0);
      } catch {}
    }

    this.cursorManager?.resetToDefault();
  }

  /**
   * Restores input capture seamlessly when window/tab regains focus without page reload (Requirement 3).
   */
  _handleFocusGain() {
    if (typeof document !== 'undefined' && document.hidden) return;
    this.hasWindowFocus = true;
  }

  /**
   * Records millisecond-resolution input latency telemetry (Requirement 1).
   */
  _recordInputLatency(domEvent) {
    const procNow = performance.now();
    let evtTs = procNow;
    if (domEvent && typeof domEvent.timeStamp === 'number' && domEvent.timeStamp > 0 && domEvent.timeStamp <= procNow + 1) {
      evtTs = domEvent.timeStamp;
    }
    const inputToAction = Math.max(0, procNow - evtTs);
    this._lastInputPerfTs = evtTs;
    this._pendingInputForFrame = true;

    const t = this.inputTelemetry;
    t.inputEventTimestamp = Number(evtTs.toFixed(3));
    t.inputProcessingTimestamp = Number(procNow.toFixed(3));
    t.inputToActionLatencyMs = Number(inputToAction.toFixed(3));
    t.localInputLatencyMs = t.inputToActionLatencyMs;
    t.inputQueueDepth = this.inputQueueDepth;
    t.totalEventsProcessed += 1;
    t.avgInputToActionMs = Number(((t.avgInputToActionMs * (t.totalEventsProcessed - 1) + inputToAction) / t.totalEventsProcessed).toFixed(3));
    this.metrics.inputLatencyMs = t.inputToActionLatencyMs;
  }

  _refreshCanvasRect() {
    if (!this.canvas || typeof this.canvas.getBoundingClientRect !== 'function') {
      this._cachedCanvasRect = { left: 0, top: 0, width: 1280, height: 720 };
      return this._cachedCanvasRect;
    }
    const r = this.canvas.getBoundingClientRect();
    this._cachedCanvasRect = {
      left: Number(r.left || 0),
      top: Number(r.top || 0),
      width: Math.max(1, Number(r.width || this.canvas.clientWidth || this.canvas.width || 1280)),
      height: Math.max(1, Number(r.height || this.canvas.clientHeight || this.canvas.height || 720))
    };
    return this._cachedCanvasRect;
  }

  _getCachedCanvasRect() {
    if (this._cachedCanvasRect && this._cachedCanvasRect.width > 0 && this._cachedCanvasRect.height > 0) {
      return this._cachedCanvasRect;
    }
    return this._refreshCanvasRect();
  }

  getInputLatencyReport() {
    return {
      ...this.inputTelemetry,
      inputQueueDepth: this.inputQueueDepth,
      hasWindowFocus: this.hasInputFocus(),
      activeKeysCount: this.activeKeys.size,
      activeButtonsCount: this.activeButtons.size
    };
  }

  getPerformanceTelemetry() {
    return {
      fps: this.metrics.fps,
      avgFrameTimeMs: Number(this.metrics.avgFrameTimeMs),
      low1PercentFps: this.metrics.low1PercentFps,
      cpuFrameTimeMs: Number(this.metrics.cpuFrameTimeMs),
      gpuFrameTimeMs: Number(this.metrics.gpuFrameTimeMs),
      memoryUsageMb: Number(this.metrics.memoryUsageMb),
      droppedFrames: this.metrics.droppedFrames,
      inputLatencyMs: Number(this.metrics.inputLatencyMs),
      inputTelemetry: this.getInputLatencyReport()
    };
  }

  setGraphicsQuality(quality) {
    const q = String(quality || 'HIGH').toUpperCase();
    this.graphicsQuality = ['LOW', 'MEDIUM', 'HIGH', 'ULTRA', 'CUSTOM'].includes(q) ? q : 'HIGH';
    if (this.graphicsQuality === 'LOW') {
      this.renderScale = 0.72;
      this.lighting.fogDensity = 0.0010;
    } else if (this.graphicsQuality === 'MEDIUM') {
      this.renderScale = 0.88;
      this.lighting.fogDensity = 0.0008;
    } else if (this.graphicsQuality === 'ULTRA') {
      this.renderScale = 1.25;
      this.lighting.fogDensity = 0.0005;
    } else if (this.graphicsQuality === 'HIGH') {
      this.renderScale = 1.0;
      this.lighting.fogDensity = 0.0006;
    }
    this._syncCanvasResolution(true);
  }

  setRenderScale(scale) {
    const val = Number(scale);
    if (Number.isFinite(val) && val > 0) {
      this.renderScale = Math.max(0.5, Math.min(2.0, val));
      this._syncCanvasResolution(true);
    }
  }

  _syncCanvasResolution(force = false) {
    if (!this.canvas) return;
    if (force) {
      this._refreshCanvasRect();
    }
    const dpr = (typeof window !== 'undefined' && (this.graphicsQuality === 'HIGH' || this.graphicsQuality === 'ULTRA' || this.graphicsQuality === 'CUSTOM'))
      ? Math.min(2.0, window.devicePixelRatio || 1.0)
      : 1.0;
    const winW = (typeof window !== 'undefined' ? (window.innerWidth || (document.documentElement && document.documentElement.clientWidth) || (window.screen && window.screen.width)) : 0) || 0;
    const winH = (typeof window !== 'undefined' ? (window.innerHeight || (document.documentElement && document.documentElement.clientHeight) || (window.screen && window.screen.height)) : 0) || 0;
    const cssWidth = Math.max(1, winW || this.canvas.clientWidth || 1280);
    const cssHeight = Math.max(1, winH || this.canvas.clientHeight || 720);
    const targetWidth = Math.max(1, Math.round(cssWidth * this.renderScale * dpr));
    const targetHeight = Math.max(1, Math.round(cssHeight * this.renderScale * dpr));
    if (force || this.canvas.width !== targetWidth || this.canvas.height !== targetHeight) {
      this.canvas.width = targetWidth;
      this.canvas.height = targetHeight;
      if (this.backend && typeof this.backend.resize === 'function') {
        this.backend.resize(targetWidth, targetHeight);
      }
    }
  }

  setEngineMode(mode) {
    this.engineMode = mode || 'WASM_CRYENGINE';
  }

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
  }

  async enterFullscreenAndLock() {
    this._isFullscreenTransitioning = true;
    if (this._fsTimer) clearTimeout(this._fsTimer);
    this._fsTimer = setTimeout(() => { this._isFullscreenTransitioning = false; }, 1500);

    try {
      const container = document.getElementById('app-container') || this.canvas;
      if (!document.fullscreenElement && container.requestFullscreen) {
        await container.requestFullscreen({ navigationUI: 'hide' });
      }
    } catch {}

    if (navigator.keyboard && typeof navigator.keyboard.lock === 'function') {
      try {
        await navigator.keyboard.lock(['Escape']);
      } catch {}
    }
  }

  /**
   * Coalesces high-frequency 3D camera orbit input tracking to display refresh rate (rAF).
   */
  _dispatchCoalescedOrbit(domEvent = null) {
    if (this._orbitRafPending) return;
    this._orbitRafPending = true;
    requestAnimationFrame(() => {
      this._orbitRafPending = false;
      if ((this._pendingOrbitDeltaAzimuth !== 0 || this._pendingOrbitDeltaElevation !== 0) &&
          this.ws && this.ws.readyState === WebSocket.OPEN) {
        const dAz = this._pendingOrbitDeltaAzimuth;
        const dEl = this._pendingOrbitDeltaElevation;
        this._pendingOrbitDeltaAzimuth = 0;
        this._pendingOrbitDeltaElevation = 0;
        this._recordInputLatency(domEvent);
      }
    });
  }

  _setupInputListeners() {
    this.canvas.addEventListener('click', (e) => {
      if (!this.isEventOverUIElement(e)) {
        this.canvas.focus();
      }
    });

    const handleFullscreenResize = () => {
      this._isFullscreenTransitioning = true;
      if (this._fsTimer) clearTimeout(this._fsTimer);
      this._fsTimer = setTimeout(() => { this._isFullscreenTransitioning = false; }, 1500);
      this.hasWindowFocus = true;
      this._syncCanvasResolution(true);
      if (document.fullscreenElement) {
        if (navigator.keyboard && typeof navigator.keyboard.lock === 'function') {
          navigator.keyboard.lock(['Escape']).catch?.(() => {});
        }
      } else {
        if (navigator.keyboard && typeof navigator.keyboard.unlock === 'function') {
          navigator.keyboard.unlock();
        }
      }
      window.dispatchEvent(new CustomEvent('aion-fullscreen-change', {
        detail: { isFullscreen: !!document.fullscreenElement }
      }));
    };

    document.addEventListener('fullscreenchange', handleFullscreenResize);
    document.addEventListener('webkitfullscreenchange', handleFullscreenResize);
    document.addEventListener('mozfullscreenchange', handleFullscreenResize);

    // Multi-Monitor / Window / Tab / PointerLock Focus Isolation Listeners (Requirement 3)
    window.addEventListener('blur', () => this._handleFocusLoss('window_blur'));
    window.addEventListener('focus', () => this._handleFocusGain());
    window.addEventListener('pagehide', () => this._handleFocusLoss('pagehide'));

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this._handleFocusLoss('visibility_hidden');
      } else {
        this._handleFocusGain();
      }
    });

    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement === this.canvas) {
        this.canvas.classList.add('pointer-locked');
      } else {
        this.canvas.classList.remove('pointer-locked');
        if (!document.hasFocus?.()) {
          this._handleFocusLoss('pointerlock_lost');
        }
      }
    });

    // Immediate, unthrottled MouseDown handler
    this.canvas.addEventListener('mousedown', (e) => {
      if (!this.hasInputFocus() || this._isWasmCameraLocked()) return;
      if (this.isEventOverUIElement(e)) return;

      this.isDragging = true;
      this.dragButton = e.button;
      this.dragMovedDistance = 0;
      this.mouseDownX = e.clientX;
      this.mouseDownY = e.clientY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.activeButtons.add(e.button);
      this.canvas.focus();

      if (e.button === 2) {
        this.cursorManager?.setCursor(CursorState.CAMERA);
      }

      const rect = this._getCachedCanvasRect();
      const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
      const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));

      this._recordInputLatency(e);
    });

    // Immediate, ZERO-THROTTLE MouseMove handler with zero-reflow rect cache & frame-coalesced hover pick
    window.addEventListener('mousemove', (e) => {
      if (!this.hasInputFocus() || this._isWasmCameraLocked()) return;

      const rect = this._getCachedCanvasRect();
      const width = Math.max(1, rect.width);
      const height = Math.max(1, rect.height);
      const normX = (e.clientX - rect.left) / width;
      const normY = (e.clientY - rect.top) / height;
      const isInsideCanvas = normX >= 0 && normX <= 1 && normY >= 0 && normY <= 1;

      if (this.isDragging) {
        const stepDist = Math.hypot(e.clientX - this.lastMouseX, e.clientY - this.lastMouseY);
        this.dragMovedDistance += stepDist;
      } else if (isInsideCanvas) {
        this._pendingHoverPick = {
          clientX: e.clientX,
          clientY: e.clientY,
          overUi: this.isEventOverUIElement(e)
        };
      } else {
        this._pendingHoverPick = null;
      }
      this._recordInputLatency(e);

      if (!this.isDragging) {
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        return;
      }

      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;

      // Camera orbit rotation (Right mouse drag or sustained 3D scene drag)
      if (this.dragButton === 2 || this.dragMovedDistance > 5) {
        const deltaAz = -dx * 0.4;
        const deltaEl = dy * 0.3;
        this.azimuth = (this.azimuth + deltaAz) % 360.0;
        this.elevation = Math.max(-10.0, Math.min(85.0, this.elevation + deltaEl));

        this._pendingOrbitDeltaAzimuth = (this._pendingOrbitDeltaAzimuth || 0) + deltaAz;
        this._pendingOrbitDeltaElevation = (this._pendingOrbitDeltaElevation || 0) + deltaEl;
        this._dispatchCoalescedOrbit(e);
      }
    });

    // Immediate MouseUp & 3D World Ground Click-to-Move handler (Requirement 2)
    window.addEventListener('mouseup', (e) => {
      if (!this.hasInputFocus() || this._isWasmCameraLocked()) return;

      const wasDragging = this.isDragging;
      const wasRightDrag = (this.isDragging && this.dragButton === 2) || e.button === 2;
      const totalDragDist = this.dragMovedDistance;
      this.isDragging = false;
      this.activeButtons.delete(e.button);

      // Flush any pending orbit deltas immediately on release
      if (this._pendingOrbitDeltaAzimuth !== 0 || this._pendingOrbitDeltaElevation !== 0) {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({
            type: 'INPUT_ORBIT',
            sessionId: this.sessionId,
            deltaAzimuth: this._pendingOrbitDeltaAzimuth,
            deltaElevation: this._pendingOrbitDeltaElevation
          }));
        }
        this._pendingOrbitDeltaAzimuth = 0;
        this._pendingOrbitDeltaElevation = 0;
      }

      if (wasRightDrag) {
        if (this.engineCursorState && this.engineCursorState !== CursorState.BASIC) {
          this.cursorManager?.setCursor(this.engineCursorState);
        } else {
          this.cursorManager?.resetToDefault();
        }
      }

      const rect = this._getCachedCanvasRect();
      const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
      const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));

      this._recordInputLatency(e);

      // Native 3D World Ground Click & Entity Selection when left-clicking without camera drag
      if (wasDragging && e.button === 0 && totalDragDist <= 6 && !this.isEventOverUIElement(e)) {
        this.handleWorldClick(e.clientX, e.clientY, e);
      } else if (wasDragging && e.button === 2 && totalDragDist <= 5 && !this.isEventOverUIElement(e)) {
        const hit = this.pickWorldAtScreen(e.clientX, e.clientY);
        if (hit?.entity && typeof this.onWorldEntityInteract === 'function') {
          this.onWorldEntityInteract(hit);
        }
      }
    });

    this.canvas.addEventListener('dblclick', (e) => {
      if (!this.hasInputFocus() || this._isWasmCameraLocked() || this.isEventOverUIElement(e)) return;
      const hit = this.pickWorldAtScreen(e.clientX, e.clientY);
      if (hit?.entity && typeof this.onWorldEntityInteract === 'function') {
        this.onWorldEntityInteract(hit);
      }
    });

    this.canvas.addEventListener('wheel', (e) => {
      if (!this.hasInputFocus() || this._isWasmCameraLocked()) return;
      e.preventDefault();
      this.distance = Math.max(3.0, Math.min(80.0, this.distance + e.deltaY * 0.025));
      this._recordInputLatency(e);
    }, { passive: false });

    const isGameKeyboardTarget = () => {
      if (!this.hasInputFocus()) return false;
      if (window.app?.isAnyModalOpen?.() || window.app?.isAfk) return false;
      const active = document.activeElement;
      if (!active) return true;
      const tag = (active.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active.isContentEditable) {
        return false;
      }
      if (tag === 'BUTTON' && active !== this.canvas) {
        try { this.canvas.focus(); } catch {}
      }
      return true;
    };

    window.addEventListener('keydown', (e) => {
      if (!this.hasInputFocus()) return;
      const tgtTag = String(e.target?.tagName || '').toUpperCase();
      if (tgtTag === 'INPUT' || tgtTag === 'TEXTAREA') return;

      if (e.code === 'PageUp' || e.code === 'PageDown') {
        e.preventDefault();
        this.toggleFlightMode?.();
        return;
      }

      if (e.altKey || (e.ctrlKey && ['KeyR', 'KeyW', 'KeyT', 'KeyN'].includes(e.code))) {
        return;
      }

      if (e.code === 'F11') {
        e.preventDefault();
        window.app?.toggleFullscreen?.();
        return;
      }

      if (e.code === 'Escape') {
        if (window.app?.isAnyModalOpen?.()) {
          window.app.closeAllModals();
          return;
        }
      }

      if (!isGameKeyboardTarget()) return;

      this.activeKeys.add(e.code || e.key);
      // Keyboard WASD movement overrides click-to-move destination
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        this.moveDestination = null;
      }

      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.code === 'Tab' && !e.altKey) {
        e.preventDefault();
      }

      const printableChar = (e.key && e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey)
        ? e.key
        : '';

      if (this.engineMode === 'WASM_CRYENGINE' && this.wasmClient) {
        const modMask = (e.ctrlKey ? 1 : 0) | (e.altKey ? 4 : 0) | (e.shiftKey ? 16 : 0);
        this.wasmClient.feedKeyEvent(e.code, true, modMask);
        if (e.code === 'KeyL' && typeof this.canvas.requestPointerLock === 'function') {
          if (document.pointerLockElement === this.canvas) {
            try { document.exitPointerLock?.(); } catch {}
          } else {
            try { this.canvas.requestPointerLock(); } catch {}
          }
        }
      }

      this._recordInputLatency(e);
    });

    window.addEventListener('keyup', (e) => {
      this.activeKeys.delete(e.code || e.key);
      if (this.engineMode === 'WASM_CRYENGINE' && this.wasmClient) {
        const modMask = (e.ctrlKey ? 1 : 0) | (e.altKey ? 4 : 0) | (e.shiftKey ? 16 : 0);
        this.wasmClient.feedKeyEvent(e.code, false, modMask);
      }
      if (!this.hasInputFocus()) return;
      if (e.altKey || e.code === 'F11') return;

      if (isGameKeyboardTarget()) {
        if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace'].includes(e.code)) {
          e.preventDefault();
        }
        if (e.code === 'Tab' && !e.altKey) {
          e.preventDefault();
        }
        this._recordInputLatency(e);
      }
    });

    // Mobile Touchscreen Gestures (Immediate, no 50ms setTimeout delay)
    let touchStartX = 0;
    let touchStartY = 0;
    let initialPinchDist = 0;
    let touchMoved = false;

    this.canvas.addEventListener('touchstart', (e) => {
      if (!this.hasInputFocus()) return;
      if (e.touches.length === 1) {
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
        touchMoved = false;
        this.lastMouseX = touchStartX;
        this.lastMouseY = touchStartY;
      } else if (e.touches.length === 2) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        initialPinchDist = Math.hypot(dx, dy);
      }
    }, { passive: true });

    this.canvas.addEventListener('touchmove', (e) => {
      if (!this.hasInputFocus()) return;
      if (e.touches.length === 1) {
        touchMoved = true;
        const curX = e.touches[0].clientX;
        const curY = e.touches[0].clientY;
        const dx = curX - this.lastMouseX;
        const dy = curY - this.lastMouseY;
        this.lastMouseX = curX;
        this.lastMouseY = curY;

        this.azimuth = (this.azimuth - dx * 0.4) % 360.0;
        this.elevation = Math.max(-10.0, Math.min(85.0, this.elevation + dy * 0.3));
      } else if (e.touches.length === 2 && initialPinchDist > 0) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const curDist = Math.hypot(dx, dy);
        const delta = (initialPinchDist - curDist) * 0.05;
        this.distance = Math.max(3.0, Math.min(80.0, this.distance + delta));
        initialPinchDist = curDist;
      }
    }, { passive: true });

    this.canvas.addEventListener('touchend', (e) => {
      if (!this.hasInputFocus()) return;
      if (!touchMoved && e.changedTouches.length === 1) {
        const t = e.changedTouches[0];
        this.handleWorldClick(t.clientX, t.clientY, e);
      }
    }, { passive: true });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /**
   * Handles a direct click on the 3D world viewport (Requirement 2).
   * Differentiates ground, NPCs, hostile monsters, players, and interactive objects,
   * sets the character navigation destination, and forwards to both the scene server and host Aion.bin.
   */
  handleWorldClick(clientX, clientY, domEvent = null) {
    if (!this.hasInputFocus()) return null;

    const hit = this.pickWorldAtScreen(clientX, clientY);
    if (!hit) return null;

    this._recordInputLatency(domEvent);
    this.lastPickedHit = hit;
    this.selectedEntity = hit.entity || null;
    if (hit.entity && typeof this.onWorldEntityClicked === 'function') {
      this.onWorldEntityClicked(hit);
    }

    // Update authentic Aion cursor state
    this.cursorManager?.updateFromWorldContext(hit, false);

    return hit;
  }

  /**
   * Rebuilds the local player's skinned equipment slots and weapon/wing attachments
   * when SM_UPDATE_PLAYER_APPEARANCE or inventory equip state changes in world.
   */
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
      appearance: charInfo.appearance || null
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
  }

  reconnectWebSocket() {
    // WebSocket binary transport (/ws/aion) is managed by AionProtocolClient when active.
  }

  async switchBackend(newBackend) {
    this.backend = newBackend;
    this.metrics.vertexCount = 0;
    if (this.engineMode === 'WASM_CRYENGINE') {
      this._uploadWasmGpuResources();
    } else {
      this._uploadGpuResources();
    }
  }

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
            const diffuse = upTex(md.diffuse);
            const normal = upTex(md.normal);
            const specular = upTex(md.specular);
            const emissive = upTex(md.emissive);
            const tint = md.tint || null;
            const tintMask = (tint && (tint.skin || tint.hair || tint.dye)) ? upTex(md.tintMask) : null;
            const gpuMaterial = (diffuse || normal || specular || emissive)
              ? {
                  diffuse: diffuse || emissive,
                  normal,
                  specular,
                  emissive,
                  tintMask,
                  tintSkin: tintMask ? tint.skin : null,
                  tintHair: tintMask ? tint.hair : null,
                  tintDye: tintMask ? tint.dye : null,
                  shaderName: md.shaderName || '',
                  specularLevel: md.specLevel ?? 0.32,
                  shininess: md.specShininess ?? 36.0,
                  emissiveStrength: md.selfIllum ?? 0.0
                }
              : null;
            return {
              gpuMesh,
              gpuTexture: diffuse,
              gpuMaterial,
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
      const labelText = cleanNpcName || ent.name || `#${ent.objectId}`;
      const cacheKey = `${ent.isNpc ? 'n' : 'p'}:${labelText}`;
      let plateEntry = this._remotePlateCache.get(cacheKey);
      if (!plateEntry && this.wasmClient?.renderTextRgba && typeof this.backend.createRawTexture === 'function') {
        const texDesc = this.wasmClient.renderTextRgba(labelText, 22, ent.isNpc ? 0xFFF2C266 : 0xFF7CEEFF);
        if (texDesc && texDesc.rgbaData) {
          const h = 0.28;
          const hw = h * (texDesc.width / Math.max(1, texDesc.height)) * 0.5;
          const hh = h * 0.5;
          const pv = new Float32Array([
            -hw, -hh, 0, 0, 0, 1, 0, 1,
             hw, -hh, 0, 0, 0, 1, 1, 1,
             hw,  hh, 0, 0, 0, 1, 1, 0,
            -hw,  hh, 0, 0, 0, 1, 0, 0
          ]);
          const pi = new Uint32Array([0, 1, 2, 0, 2, 3]);
          const gpuTex = this.backend.createRawTexture(texDesc);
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
  }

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
  }

  _sampleRemoteGroundY(wx, wz, fallbackY, skipTerrainClamp = false) {
    if (skipTerrainClamp) return Number.isFinite(fallbackY) ? fallbackY : (this.wasmCharHomeGroundY || 0);
    let gY = Number.isFinite(fallbackY) ? fallbackY : (this.wasmCharHomeGroundY || 0);
    let sampled = NaN;
    if (this.worldStreamer) {
      sampled = this.worldStreamer.sampleHeight(wx, wz);
    } else if (this.wasmClient && this.wasmTerrainMesh) {
      sampled = this.wasmClient.constructor.sampleHeightFromTerrainMesh(this.wasmTerrainMesh, wx, wz);
    }
    if (Number.isFinite(sampled) && sampled !== 0 && (!Number.isFinite(fallbackY) || Math.abs(fallbackY) < 0.01 || Math.abs(sampled - fallbackY) <= 2.5)) {
      gY = sampled;
    }
    return gY;
  }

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
  }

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
        if (!it.isBillboard) {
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
  }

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
  }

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
  }

  _isInsideNoGlideArea(wx, wz) {
    for (const z of (this.noGlideZones || [])) {
      if (wx >= z.minX && wx <= z.maxX && wz >= z.minZ && wz <= z.maxZ) return true;
    }
    return false;
  }

  startGlide() {
    if (this._flyMode === 2 || this._flyMode === 1) return false;
    if (this._isInsideNoGlideArea(this.charPos[0], this.charPos[2])) return false;
    this._flyMode = 2;
    this.onEmotionAction?.(46); // START_GLIDE = 46
    this.animationController?.setState?.(AnimState.GLIDE);
    return true;
  }

  stopGlide(emitPacket = true) {
    if (this._flyMode !== 2) return false;
    this._flyMode = 0;
    if (emitPacket) this.onEmotionAction?.(47); // STOP_GLIDE = 47
    this.animationController?.setState?.(AnimState.IDLE);
    return true;
  }

  async startWindstreamAsync(seqPath, teleportId = 0) {
    if (!this.wasmClient?.pathLoadSeqFromPakAsync || !seqPath) return false;
    const ok = await this.wasmClient.pathLoadSeqFromPakAsync(seqPath);
    if (!ok) return false;
    const dur = Math.max(0.5, this.wasmClient.pathGetSeqDuration() || 5.0);
    this._inWindstream = { seqPath, teleportId, elapsedSec: 0, durationSec: dur };
    this._flyMode = 1;
    this.onWindstreamStep?.('ENTER', teleportId, 0);
    return true;
  }

  startWindstreamFromLoaded(teleportId = 0, durationSec = null) {
    const dur = Math.max(0.5, Number(durationSec || this.wasmClient?.pathGetSeqDuration?.() || 5.0));
    this._inWindstream = { seqPath: '', teleportId, elapsedSec: 0, durationSec: dur };
    this._flyMode = 1;
    this.onWindstreamStep?.('ENTER', teleportId, 0);
    return true;
  }

  setSelectedTargetDecal(target = null) {
    const objId = Number(target?.objectId || 0);
    this.selectedTargetObjectId = objId;
    if (!objId) {
      this.decalManager?.removeDecal?.('target_ring');
      return false;
    }
    const st = this._remoteSnapshotState?.get(objId);
    const wx = st ? st.wx : (Number(target?.x) || 0);
    const wz = st ? st.wz : -(Number(target?.y) || 0);
    const wy = st ? st.wy : (Number(target?.z) || this.charPos[1]);
    const colorRgb = target?.isNpc ? [246, 98, 74] : [255, 212, 92];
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
  }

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
  }

  clearGroundAoEReticle() {
    this.decalManager?.removeDecal?.('aoe_reticle');
  }

  spawnCombatText({ text = '', objectId = 0, x = null, y = null, z = null, kind = 'hit' } = {}) {
    if (!this.combatTextManager || !text) return null;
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
  }

  _isWasmCameraLocked() {
    return Boolean(
      this.engineMode === 'WASM_CRYENGINE' &&
      this.wasmCameraPreset &&
      this.wasmCameraPreset.allowOrbit === false
    );
  }

  /**
   * Releases fixed lobby camera lock and switches to orbital in-world gameplay view.
   */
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
      this.wasmClient.createLivingPlayer(this.charPos, 0.4, 1.8);
    }
  }

  toggleFreeCamera(enabled) {
    const next = typeof enabled === 'boolean' ? enabled : !this.freeCameraEnabled;
    this.freeCameraEnabled = next;
    if (next && !this.freeCameraPos) {
      this.freeCameraPos = [this.charPos[0], this.charPos[1] + 4.0, this.charPos[2]];
    }
    return this.freeCameraEnabled;
  }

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
  }

  stopCryMovieCutscene(sendEnd = true) {
    const cur = this.activeCutscene;
    if (!cur) return false;
    this.activeCutscene = null;
    this._activeCutsceneState = null;
    if (!cur.isMovie) this.wasmClient?.movieStop?.();
    if (typeof this.onCutsceneFrame === 'function') this.onCutsceneFrame({ playing: false, finished: true });
    if (sendEnd && typeof this.onCutsceneEnded === 'function') this.onCutsceneEnded(cur);
    return true;
  }

  setWorldStreamer(streamer) {
    if (this.worldStreamer && this.worldStreamer !== streamer) {
      try { this.worldStreamer.dispose?.(); } catch {}
    }
    this.worldStreamer = streamer || null;
  }

  /**
   * Binds local WebAssembly CryEngine assets (terrain H32 + CryAnimation skinned character slots + placed world props + CryPhysics)
   * and enables interactive orbital camera controls & click raycasting directly on the GPU canvas.
   */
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
    charAnchorPos = null,
    charAnchorYaw = null,
    animRace = 0,
    animGender = 1,
    animClassId = 1,
    animState = null
  } = {}) {
    this._releaseAnimInstances();
    this.wasmSceneItems = [];
    this.wasmSkyboxItems = [];
    this.wasmSkydomeItems = [];
    this.wasmTerrainMesh = terrain || this.wasmTerrainMesh;
    this.wasmAudioCatalog = audioCatalog || this.wasmAudioCatalog;
    this.wasmCameraPreset = cameraPreset || null;
    this._wasmLockedStatePose = Boolean(cameraPreset && /^(?:camera_login|camera_select)/i.test(cameraPreset.name || ''));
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
          materialDescs: face.texture ? { diffuse: face.texture } : null,
          modelMatrix: Mat4.create(),
          unlit: true,
          depthWrite: false,
          ignoreFog: 1.0,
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
        materialDescs: skydome.materialBundle || null,
        modelMatrix: Mat4.create(),
        unlit: true,
        depthWrite: false,
        ignoreFog: 0.72,
        opacity: 0.92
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
          isSkinned: isCgaSkinned,
          animHandle: isCgaSkinned ? (Number(prop.animHandle) || 0) : 0,
          animDuration: isCgaSkinned ? (Number(prop.animDuration) || 1.0) : 0,
          bonePalette: isCgaSkinned ? (prop.bonePalette || null) : null,
          lastAnimEvalSec: 0,
          unlit: Boolean(prop.unlit),
          ignoreFog: Number.isFinite(prop.ignoreFog) ? prop.ignoreFog : (prop.unlit ? 1.0 : 0.0),
          isTransparent: Boolean(prop.isTransparent),
          depthWrite: prop.depthWrite !== undefined ? prop.depthWrite : !prop.isTransparent,
          alphaTest: Number(prop.alphaTest || 0.0),
          opacity: Number.isFinite(prop.opacity) ? prop.opacity : 1.0,
          isLocalPlayer: Boolean(prop.isLocalPlayer),
          isLocalPlayerNameplate: Boolean(prop.isLocalPlayerNameplate),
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
      this.animationController?.configure?.({
        race: animRace,
        gender: animGender,
        classId: animClassId,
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

    if (!this.vfxSystem) {
      this.vfxSystem = new VfxParticleSystem({ wasmClient: this.wasmClient, backend: this.backend });
    }
    this.vfxSystem.setSceneEffects({
      emitters: Array.isArray(particleEmitters) ? particleEmitters : [],
      deferredLights: Array.isArray(deferredLights) ? deferredLights : [],
      particleDensity: this.graphicsProfile?.particleDensity ?? 1.0
    });

    if (fontNameplateTex && fontNameplateTex.width > 0 && fontNameplateTex.height > 0 && fontNameplateTex.rgbaData) {
      const h = 0.34;
      const hw = h * (fontNameplateTex.width / Math.max(1, fontNameplateTex.height)) * 0.5;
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
        materialDescs: { diffuse: fontNameplateTex, emissive: fontNameplateTex },
        specLevel: 0.0,
        specShininess: 1.0,
        selfIllum: 1.35,
        modelMatrix: plateM,
        isBillboard: true,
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
  }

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
    const ray = Mat4.unprojectRay(ndcX, ndcY, this.viewProjMatrix, camPos);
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

  _bindWasmOrbitControls() {
    if (this._wasmControlsBound || !this.canvas) return;
    this._wasmControlsBound = true;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let downX = 0;
    let downY = 0;
    let movedPx = 0;

    this.canvas.addEventListener('mousedown', (e) => {
      if (this.engineMode !== 'WASM_CRYENGINE' || this._isWasmCameraLocked()) return;
      dragging = true;
      lastX = downX = e.clientX;
      lastY = downY = e.clientY;
      movedPx = 0;
      this.wasmAutoRotate = false;
      this.wasmClient?.feedMouseButton?.(e.button, true, (e.ctrlKey ? 1 : 0) | (e.shiftKey ? 16 : 0));
    });
    window.addEventListener('mousemove', (e) => {
      if (this.engineMode === 'WASM_CRYENGINE' && this.wasmCameraPreset) {
        if (this.wasmCameraPreset.disableHoverParallax || this.wasmCameraPreset.allowOrbit === false) {
          this._wasmParallaxX = 0;
          this._wasmParallaxY = 0;
          return;
        }
        const r = this._getCachedCanvasRect();
        if (r && r.width > 0 && r.height > 0) {
          const nx = ((e.clientX - r.left) / r.width) * 2.0 - 1.0;
          const ny = ((e.clientY - r.top) / r.height) * 2.0 - 1.0;
          this._wasmParallaxX = Math.max(-0.014, Math.min(0.014, nx * 0.012));
          this._wasmParallaxY = Math.max(-0.010, Math.min(0.010, -ny * 0.008));
        }
        return;
      }
      if (this.engineMode !== 'WASM_CRYENGINE') return;
      const isLocked = typeof document !== 'undefined' && document.pointerLockElement === this.canvas;
      if (isLocked) {
        const dx = e.movementX || 0;
        const dy = e.movementY || 0;
        this.wasmClient?.feedMouseMove?.(dx, dy, e.clientX, e.clientY);
        this.azimuth = (this.azimuth - dx * 0.35) % 360.0;
        this.elevation = Math.max(-25.0, Math.min(82.0, this.elevation + dy * 0.25));
        return;
      }
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      movedPx = Math.max(movedPx, Math.hypot(e.clientX - downX, e.clientY - downY));
      lastX = e.clientX;
      lastY = e.clientY;
      this.wasmClient?.feedMouseMove?.(dx, dy, e.clientX, e.clientY);
      this.azimuth = (this.azimuth - dx * 0.45) % 360.0;
      this.elevation = Math.max(-25.0, Math.min(82.0, this.elevation + dy * 0.35));
    });
    window.addEventListener('mouseup', (e) => {
      const wasDragging = dragging;
      dragging = false;
      this.wasmClient?.feedMouseButton?.(e.button, false, 0);
      if (wasDragging && this.engineMode === 'WASM_CRYENGINE' && !this._isWasmCameraLocked() && movedPx < 6 && !this.isEventOverUIElement(e)) {
        this.pickWasmWorldAtClientXY(e.clientX, e.clientY);
      }
    });
    this.canvas.addEventListener('wheel', (e) => {
      if (this.engineMode !== 'WASM_CRYENGINE' || this._isWasmCameraLocked()) return;
      e.preventDefault();
      this.wasmClient?.feedMouseWheel?.(e.deltaY);
      this.distance = Math.max(2.0, Math.min(90.0, this.distance + e.deltaY * 0.01));
    }, { passive: false });
  }

  _uploadWasmGpuResources() {
    if (!this.backend) return;
    if (this.wasmClient) {
      this.wasmClient.preferBcNative = Boolean(this.backend?.capabilities?.textureCompressionBC);
      if (!this.envCubemapTex && !this._envCubeLoading && typeof this.wasmClient.loadDdsFromPakAsync === 'function' && typeof this.backend.createRawTexture === 'function') {
        this._envCubeLoading = true;
        this.wasmClient.loadDdsFromPakAsync('textures/defaults/default_cubemap.dds', { wantRgbaFallback: !this.backend?.capabilities?.textureCompressionBC })
          .then((cd) => {
            this._envCubeLoading = false;
            if (cd && cd.isCubemap && this.backend?.createRawTexture) {
              this.envCubemapTex = this.backend.createRawTexture(cd);
              if (this.worldStreamer) this.worldStreamer.envCubemapTex = this.envCubemapTex;
            }
          })
          .catch(() => { this._envCubeLoading = false; });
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
            const mips = Boolean(item.isSkinned);
            const diffuse = uploadTex(md.diffuse || item.textureDesc, mips);
            const normal = uploadTex(md.normal, mips);
            const specular = uploadTex(md.specular, mips);
            const emissive = uploadTex(md.emissive, mips);
            const tint = md.tint || null;
            const tintMask = (tint && (tint.skin || tint.hair || tint.dye)) ? uploadTex(md.tintMask, mips) : null;
            const gpuMaterial = (diffuse || normal || specular || emissive)
              ? {
                  diffuse,
                  normal,
                  specular,
                  emissive,
                  tintMask,
                  tintSkin: tintMask ? tint.skin : null,
                  tintHair: tintMask ? tint.hair : null,
                  tintDye: tintMask ? tint.dye : null,
                  shaderName: md.shaderName || item.shaderName || '',
                  normalStrength: item.isTerrain ? 0.5 : 0.9,
                  emissiveStrength: item.selfIllum > 0 ? item.selfIllum : 0.75
                }
              : null;
            return { diffuse, gpuMaterial };
          };
          const md = item.materialDescs || {};
          const rootMat = buildMat(md);
          item.gpuTexture = rootMat.diffuse;
          item.gpuMaterial = rootMat.gpuMaterial;
          if (Array.isArray(item.submeshes) && item.submeshes.length > 1) {
            item.gpuSubmeshes = [];
            for (const sm of item.submeshes) {
              if (!sm || !sm.indexCount) continue;
              const smMtl = buildMat(sm.materialBundle || md);
              item.gpuSubmeshes.push({
                firstIndex: sm.firstIndex >>> 0,
                indexCount: sm.indexCount >>> 0,
                gpuTexture: smMtl.diffuse,
                gpuMaterial: smMtl.gpuMaterial,
                twoSided: sm.materialBundle?.twoSided,
                additive: sm.materialBundle?.additive,
                opacity: sm.materialBundle?.opacity,
                alphaTest: sm.materialBundle?.alphaTest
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

  pauseRendering() {
    this.isPaused = true;
  }

  resumeRendering() {
    this.isPaused = false;
    this.lastFrameTime = performance.now();
    this.lastSimTime = this.lastFrameTime;
    requestAnimationFrame(() => this._frameLoop());
  }

  /**
   * Fixed-step simulation update decoupled from display refresh rate (Requirement 2 & 5).
   */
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

    // 1. Keyboard WASD + Gamepad movement when focused
    let moveX = wasmInputState ? wasmInputState.moveX : 0;
    let moveZ = wasmInputState ? wasmInputState.moveZ : 0;
    if (this.hasInputFocus() && moveX === 0 && moveZ === 0) {
      if (this.activeKeys.has('KeyW') || this.activeKeys.has('ArrowUp')) moveZ -= 1;
      if (this.activeKeys.has('KeyS') || this.activeKeys.has('ArrowDown')) moveZ += 1;
      if (this.activeKeys.has('KeyA') || this.activeKeys.has('ArrowLeft')) moveX -= 1;
      if (this.activeKeys.has('KeyD') || this.activeKeys.has('ArrowRight')) moveX += 1;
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
        this.wasmAutoRotate = false;
      } else if (this.moveDestination) {
        const dx = this.moveDestination[0] - this.charPos[0];
        const dz = this.moveDestination[2] - this.charPos[2];
        const dist = Math.hypot(dx, dz);
        const stopRadius = this.selectedEntity ? 1.5 : 0.12;
        if (dist <= stopRadius) {
          this.moveDestination = null;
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
          this.wasmClient.setLivingPlayerPos?.(sx, sy, sz, true);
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

        phys = this.wasmClient.stepLivingPlayer(dtSec, [wishVelX, wishVelY, wishVelZ], jumpFlag, this._flyMode);
        if (phys && Array.isArray(phys.pos)) {
          this.charPos[0] = phys.pos[0];
          this.charPos[1] = phys.pos[1];
          this.charPos[2] = phys.pos[2];
          if (this._flyMode === 2 && Number.isFinite(phys.groundHeight) && (phys.pos[1] - phys.groundHeight) <= 0.08 && phys.vel?.[1] <= 0.1) {
            this.stopGlide(true);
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
        if (this._flyMode === 1) {
          this.animationController?.setState?.(movingNow ? AnimState.FLY_RUN : AnimState.FLY_IDLE);
        } else if (this._flyMode === 2) {
          this.animationController?.setState?.(AnimState.GLIDE);
        } else if (phys?.bFlying) {
          this.animationController?.setState?.(AnimState.JUMP || AnimState.RUN);
        } else {
          this.animationController?.setState?.(movingNow ? AnimState.RUN : AnimState.IDLE);
        }
      }
      if (movingNow) {
        this._wasMovingLocally = true;
        const nowMoveMs = performance.now();
        if (typeof this.onWasmPlayerMoved === 'function' && (!this._lastNetMoveSentMs || (nowMoveMs - this._lastNetMoveSentMs) >= 200)) {
          this._lastNetMoveSentMs = nowMoveMs;
          const aionHeading = Math.round((((this.charRotY % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) * (120 / (Math.PI * 2))) & 0xFF;
          this.onWasmPlayerMoved(this.charPos[0], -this.charPos[2], this.charPos[1], aionHeading, 0xE0, this._flyMode || 0);
        }
      } else if (this._wasMovingLocally) {
        this._wasMovingLocally = false;
        this._lastNetMoveSentMs = 0;
        if (typeof this.onWasmPlayerMoved === 'function') {
          const aionHeading = Math.round((((this.charRotY % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) * (120 / (Math.PI * 2))) & 0xFF;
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
      let sampledH = NaN;
      if (this.engineMode === 'WASM_CRYENGINE' && this.worldStreamer) {
        sampledH = this.worldStreamer.sampleHeight(this.charPos[0], this.charPos[2]);
      } else if (this.engineMode === 'WASM_CRYENGINE' && this.terrainSampler) {
        sampledH = this.terrainSampler.sampleHeight(this.charPos[0], -this.charPos[2]);
      } else if (this.engineMode === 'WASM_CRYENGINE' && this.wasmTerrainMesh) {
        const gY = this.wasmClient.constructor.sampleHeightFromTerrainMesh(this.wasmTerrainMesh, this.charPos[0], this.charPos[2]);
        if (Number.isFinite(gY) && gY !== 0) {
          sampledH = this.wasmCharHomeCenterY
            ? (this.wasmCharHomeCenterY + (gY - this.wasmCharHomeGroundY))
            : gY;
        }
      } else {
        sampledH = this.sampleTerrainHeight(this.charPos[0], this.charPos[2]);
      }
      if (Number.isFinite(sampledH) && Math.abs(sampledH - this.charPos[1]) <= 3.5) {
        this.charPos[1] = sampledH;
      }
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

    // 2. Server-authorized or benchmark destination interpolation
    if (this.moveDestination) {
      const dx = this.moveDestination[0] - this.charPos[0];
      const dz = this.moveDestination[2] - this.charPos[2];
      const dist = Math.hypot(dx, dz);
      const stopRadius = this.selectedEntity ? 1.5 : 0.12;

      if (dist <= stopRadius) {
        if (!this.selectedEntity) {
          this.charPos[0] = this.moveDestination[0];
          this.charPos[2] = this.moveDestination[2];
          this.charPos[1] = this.moveDestination[1] ?? this.sampleTerrainHeight(this.charPos[0], this.charPos[2]);
        }
        this.moveDestination = null;
      } else {
        const step = Math.min(dist, this.moveSpeed * dtSec);
        this.charPos[0] += (dx / dist) * step;
        this.charPos[2] += (dz / dist) * step;
        this.charPos[1] = this.sampleTerrainHeight(this.charPos[0], this.charPos[2]);
        this.charRotY = Math.atan2(dx, dz);
      }
    }
  }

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
      let sum = 0;
      let maxDt = 0;
      for (let i = 0; i < this.frameTimeCount; i++) {
        const v = this.frameTimeRing[i];
        sum += v;
        if (v > maxDt) maxDt = v;
      }
      const avg = sum / this.frameTimeCount;
      const fps = Math.round(1000 / Math.max(0.1, avg));
      const low1Fps = Math.round(1000 / Math.max(avg, maxDt));

      this.metrics.fps = fps;
      this.metrics.avgFrameTimeMs = Number(avg.toFixed(2));
      this.metrics.frameTimeMs = avg.toFixed(1);
      this.metrics.low1PercentFps = low1Fps;
      this.metrics.low1Percent = low1Fps;
      this.metrics.cpuFrameTimeMs = Number(cpuElapsed.toFixed(2));
      this.metrics.gpuFrameTimeMs = Number(Math.max(0.2, avg * 0.22).toFixed(2));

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
  }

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
        this.wasmAnimTimeSec = this.animationController
          ? this.animationController.step(animDt)
          : ((this.wasmAnimTimeSec + animDt) % dur);
        this.wasmClient.updateAnimation(animDt > 0 ? animDt : this.wasmAnimTimeSec, {
          instanceHandle: localHandle,
          advance: animDt > 0,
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
      }
      if (this.decalManager) {
        if (this.selectedTargetObjectId) {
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
        this.decalManager.update(animDt, (x, z) => this._sampleRemoteGroundY(x, z, this.charPos[1], false));
      }
      if (this.combatTextManager) {
        const eye = this.lighting?.cameraPos || [0, 6, 12];
        this.combatTextManager.update(animDt, eye);
      }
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
      wasmLighting.shadows = this.shadowsEnabled !== false;
      wasmLighting.envCubemap = this.envCubemapTex || null;

      const opaqueItems = [];
      const transparentItems = [];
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

      // Evaluate animated .cga props & remote skeletons using CharacterLODManager distance cadence
      if (this.wasmClient && this.wasmAnimEnabled && this.charLodManager) {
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
            const dtEval = item.lastAnimEvalSec > 0 ? Math.min(0.25, animNowSec - item.lastAnimEvalSec) : animDt;
            this.wasmClient.updateAnimation(dtEval, { instanceHandle: item.animHandle, advance: true, cpuSkin: false });
            item.bonePalette = this.wasmClient.getInstanceBonePalette?.(item.animHandle, true) || item.bonePalette;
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
            rAnim.lod = lod;
            if (rAnim.handle > 0 && lod.visible && (animNowSec - (rAnim.lastEvalSec || 0)) >= lod.animIntervalSec) {
              const dtEval = rAnim.lastEvalSec > 0 ? Math.min(0.25, animNowSec - rAnim.lastEvalSec) : animDt;
              this.wasmClient.updateAnimation(dtEval, { instanceHandle: rAnim.handle, advance: true, cpuSkin: false });
              rAnim.bonePalette = this.wasmClient.getInstanceBonePalette?.(rAnim.handle, true) || rAnim.bonePalette;
              rAnim.lastEvalSec = animNowSec;
            }
          }
        }
      }

      let localCharWorldMatrix = null;
      // Prepare scene item transforms first so CSM shadow passes see accurate character & prop transforms
      const renderLists = [this.wasmSceneItems || [], this.wasmRemoteItems || []];
      for (const items of renderLists) {
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          if (!item.gpuMesh) continue;
          const rAnim = (item.entityObjectId != null && this._remoteAnimInstances)
            ? this._remoteAnimInstances.get(item.entityObjectId)
            : null;
          if (rAnim?.lod) {
            if (!rAnim.lod.visible) continue;
            if (item.isAttachment && !rAnim.lod.renderAttachments) continue;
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
              const targetBone = item.attachBone || item.activeBone || 'Rhand_bone';
              const bm = (item.animHandle >= 0 && this.wasmClient?.getInstanceBoneMatrix)
                ? this.wasmClient.getInstanceBoneMatrix(item.animHandle, targetBone, this._attachmentTmpBoneMat)
                : null;
              if (bm) {
                Mat4.multiply(item.modelMatrix, parentMat, bm);
              } else {
                item.modelMatrix.set(parentMat);
              }
            }
          } else if (item.isSkinned && !item.isCga && !item.entityObjectId) {
            const sMul = this.wasmLocalCharScaleMul || 1.0;
            const m = item.modelMatrix;
            m[0] = yawC * sMul; m[1] = 0;    m[2] = -yawS * sMul; m[3] = 0;
            m[4] = 0;           m[5] = sMul; m[6] = 0;            m[7] = 0;
            m[8] = yawS * sMul; m[9] = 0;    m[10] = yawC * sMul; m[11] = 0;
            m[12] = this.charPos[0]; m[13] = dyChar; m[14] = this.charPos[2]; m[15] = 1;
            if (!localCharWorldMatrix) localCharWorldMatrix = m;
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

      if (this.worldStreamer) {
        this.worldStreamer.update(eyeCam);
      }

      // 0. 2-Cascade CSM Shadow Passes (0..28m near, 28..160m far)
      if (this.shadowsEnabled !== false && typeof this.backend.beginShadowPass === 'function') {
        const focusVec = [
          (this.target?.[0] ?? 0) - eyeCam[0],
          0,
          (this.target?.[2] ?? 0) - eyeCam[2]
        ];
        const csm = computeCsmCascades({
          cameraPos: eyeCam,
          focusDir: focusVec,
          sunDir: wasmLighting.sunDir,
          splits: [28.0, 160.0],
          shadowResolution: 2048,
          zeroToOneDepth: this.backend.type === 'WebGPU'
        });
        for (let ci = 0; ci < 2; ci++) {
          if (this.backend.beginShadowPass(ci, csm.matrices[ci], csm.splits[ci])) {
            this.worldStreamer?.renderShadowCasters?.(this.backend, csm.matrices[ci], wasmLighting, ci === 0 ? 32.0 : 165.0);
            for (let i = 0; i < opaqueItems.length; i++) {
              const item = opaqueItems[i];
              if (item.unlit || item.isBillboard || item.isLocalPlayerNameplate) continue;
              if (item.isCga && item._lodCastShadow === false) continue;
              const rAnim = item.entityObjectId != null ? this._remoteAnimInstances?.get(item.entityObjectId) : null;
              if (rAnim?.lod && !rAnim.lod.castShadow) continue;
              const shadowLighting = item.bonePalette
                ? { ...wasmLighting, bonePalette: item.bonePalette }
                : wasmLighting;
              this.backend.drawIndexed(item.gpuMesh, item.modelMatrix, csm.matrices[ci], shadowLighting, null);
            }
            this.backend.endShadowPass?.();
          }
        }
      }

      const wantHdrPost = this.postProcessEnabled !== false && this.postProcessMode !== 'minimal' && this.postProcessMode !== 'standard';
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

      // 2. Render SkyDome (gently rotating horizon clouds around eye, depthWrite=false, unlit)
      const skyAngle = animNow * 0.000012;
      const sc = Math.cos(skyAngle);
      const ss = Math.sin(skyAngle);
      for (let i = 0; i < (this.wasmSkydomeItems?.length || 0); i++) {
        const sd = this.wasmSkydomeItems[i];
        if (!sd.gpuMesh) continue;
        const m = sd.modelMatrix;
        m[0] = sc;  m[2] = -ss;
        m[8] = ss;  m[10] = sc;
        m[12] = eyeCam[0];
        m[13] = eyeCam[1] - 45.0;
        m[14] = eyeCam[2];
        this.backend.drawIndexed(
          sd.gpuMesh,
          m,
          this.viewProjMatrix,
          {
            ...wasmLighting,
            ignoreFog: 0.75,
            unlitMode: 2.0,
            depthWrite: false,
            opacity: sd.opacity ?? 0.92,
            alphaTest: 0.0,
            hasTexture: sd.gpuTexture ? 1.0 : 0.0
          },
          sd.gpuMaterial || sd.gpuTexture || null
        );
        totalDrawCalls++;
      }

      // 2b. Full-map spatial streaming, terrain tiles, GPU instancing & Frustum/LOD/Hi-Z culling
      if (this.worldStreamer) {
        const visArea = this.worldStreamer.activeVisArea || this.worldStreamer.getActiveVisArea?.(eyeCam);
        const streamerLighting = visArea && Array.isArray(visArea.ambientColor)
          ? {
              ...wasmLighting,
              ambientColor: visArea.ambientColor,
              sunColor: visArea.affectedBySun === false ? [0.15, 0.15, 0.15] : wasmLighting.sunColor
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
          const baseLighting = {
            ...wasmLighting,
            specularStrength: item.specLevel ?? wasmLighting.specularStrength ?? 0.32,
            shininess: item.specShininess ?? wasmLighting.shininess ?? 36.0,
            emissiveStrength: item.selfIllum ?? 0.75,
            ignoreFog: Number.isFinite(item.ignoreFog) ? item.ignoreFog : (item.unlit ? 1.0 : 0.0),
            unlitMode: item.unlit ? 2.0 : 0.0,
            depthWrite: item.depthWrite !== false,
            additive: Boolean(item.additive),
            alphaTest: Number(item.alphaTest || 0.0),
            opacity: Number.isFinite(item.opacity) ? item.opacity : 1.0,
            // only skinned character parts carry a reliable flag; everything else stays double-sided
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
                this.viewProjMatrix,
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
        totalDrawCalls += this.vfxSystem.render(this.backend, this.viewProjMatrix, wasmLighting, eyeCam);
      }
      this._lastFrameDrawCalls = totalDrawCalls;
      this.metrics.drawCalls = totalDrawCalls;
      this.backend.endFrame();
      return;
    }

    this.backend.beginFrame([0.04, 0.05, 0.08, 1.0]);
    this.metrics.drawCalls = 0;
    this.backend.endFrame();
  }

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

  _releaseAnimInstances() {
    if (this._remoteAnimInstances) {
      for (const st of this._remoteAnimInstances.values()) {
        if (st?.handle > 0) {
          if (st.cachedModelRef?.initialHandle === st.handle) st.cachedModelRef.initialHandle = 0;
          this.wasmClient?.destroyAnimInstance?.(st.handle);
        }
      }
      this._remoteAnimInstances.clear();
    }
    if (Array.isArray(this.wasmSceneItems)) {
      const freed = new Set();
      for (const it of this.wasmSceneItems) {
        if (it?.isCga && it.animHandle > 0 && !freed.has(it.animHandle)) {
          freed.add(it.animHandle);
          this.wasmClient?.destroyAnimInstance?.(it.animHandle);
        }
      }
    }
    this.wasmLocalAnimHandle = 0;
    this.wasmLocalBonePalette = null;
  }

  destroy() {
    this.running = false;
    this._releaseAnimInstances();
    this.setWorldStreamer(null);
    this.vfxSystem?.dispose?.();
    this.decalManager?.dispose?.();
    this.combatTextManager?.dispose?.();
    if (this.ws) {
      this.ws.close();
    }
  }
}
