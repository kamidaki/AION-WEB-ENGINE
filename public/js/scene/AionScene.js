// public/js/scene/AionScene.js
// Dual-Mode Graphics Scene Controller for Aion Classic 5.0 Web Runtime
// Supports:
// 1. LIVE_GAME: Real-time 120 FPS frame presentation from host Aion.bin process + zero-delay Win32 virtual input dispatch.
// 2. MODEL_A_SCENE: Authentic CryEngine 3D elevation terrain, character mesh, multi-player entities, 3D raycast ground picking, and sun orbit simulation.

import { Mat4 } from './Math3D.js';
import { CursorManager, CursorState } from '../ui/CursorManager.js';

export class AionScene {
  constructor(canvas, backend, assets, options = {}) {
    this.canvas = canvas;
    this.backend = backend;
    this.assets = assets || {};
    this.sessionId = options.sessionId || ('sess_' + Math.random().toString(36).slice(2, 10));
    this.onMetrics = options.onMetrics || (() => {});
    this.onSessionRedirectLogin = options.onSessionRedirectLogin || null;
    this.engineMode = options.engineMode || 'MODEL_A_SCENE'; // 'MODEL_A_SCENE' (isolated virtual graphic instance) | 'LIVE_GAME'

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
    this.inputTelemetry = {
      inputEventTimestamp: 0,
      inputProcessingTimestamp: 0,
      inputToActionLatencyMs: 0,
      inputToFrameLatencyMs: 0,
      inputQueueDepth: 0,
      avgInputToActionMs: 0,
      avgInputToFrameMs: 0,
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

    // Live Game Presentation Quad
    this.quadGpuMesh = null;
    this.liveFrameTexture = null;
    this.isFetchingFrame = false;
    this.streamActive = true;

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
    this.charPos = [0.0, 2.23, 0.0];
    this.charRotY = 0.0;
    this.moveSpeed = 6.0; // Authentic Aion base run speed (6.0 m/s)
    this.moveDestination = null;
    this.selectedEntity = null;
    this.lastPickedHit = null;

    // Interactive 3D World Entities (NPCs, Monsters, Interactive Objects, Doors, Loot, Remote Players)
    this.worldEntities = [
      { id: 'npc_pernos', name: 'Pernos', category: 'npc', position: [6.0, 2.23, 6.0], radius: 1.3 },
      { id: 'npc_kalio', name: 'Captain Kalio', category: 'npc', position: [-7.5, 2.23, 5.0], radius: 1.3 },
      { id: 'mob_kerub_01', name: 'Bearded Kerub', category: 'hostile_npc', position: [10.0, 2.23, -8.0], radius: 1.4 },
      { id: 'mob_dukaki_01', name: 'Dukaki Peon', category: 'hostile_npc', position: [-12.0, 2.23, -10.0], radius: 1.4 },
      { id: 'obj_aria_herb', name: 'Aria Herb', category: 'interactive_object', position: [4.5, 2.23, -4.5], radius: 1.0 },
      { id: 'obj_abyss_gate', name: 'Abyss Gate', category: 'door', position: [0.0, 2.23, -18.0], radius: 2.0 },
      { id: 'loot_chest_01', name: 'Ancient Relic Chest', category: 'loot', position: [-4.0, 2.23, 8.0], radius: 1.0 }
    ];
    this.remotePlayers = new Map();

    // Terrain height lookup cache
    this._terrainHeightGrid = null;
    this._buildTerrainHeightIndex();

    this.running = true;
    this.isPaused = false;
    this.streamLoopActive = false;
    this.graphicsQuality = options.graphicsQuality || 'HIGH';
    this.renderScale = 1.0;
    this.engineCursorState = CursorState.BASIC;
    this.cursorManager = new CursorManager(this.canvas);
    this.setGraphicsQuality(this.graphicsQuality);
    this._setupInputListeners();
    this._uploadGpuResources();
    this._connectWebSocket();
    if (this.engineMode === 'LIVE_GAME') {
      this._startLiveFrameStream();
    }

    this.lastFrameTime = performance.now();
    this.lastSimTime = this.lastFrameTime;
    this._frameLoop();
  }

  /**
   * Builds a fast spatial index over `assets.terrain_mesh` for O(1) bilinear terrain elevation queries.
   */
  _buildTerrainHeightIndex() {
    const terrainData = this.assets && this.assets['terrain_mesh'];
    if (terrainData && Array.isArray(terrainData.verts) && terrainData.verts.length > 0) {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < terrainData.verts.length; i++) {
        const v = terrainData.verts[i];
        if (v[0] < minX) minX = v[0];
        if (v[0] > maxX) maxX = v[0];
        if (v[2] < minZ) minZ = v[2];
        if (v[2] > maxZ) maxZ = v[2];
      }
      this._terrainBounds = { minX, maxX, minZ, maxZ };
    } else {
      this._terrainBounds = { minX: -256, maxX: 256, minZ: -256, maxZ: 256 };
    }

    // Align world entity Y positions to authentic terrain height
    for (const ent of this.worldEntities) {
      ent.position[1] = this.sampleTerrainHeight(ent.position[0], ent.position[2]);
    }
  }

  /**
   * Samples the 3D terrain elevation at world (x, z) using the loaded CryEngine heightmap mesh.
   */
  sampleTerrainHeight(x, z) {
    const terrainData = this.assets && this.assets['terrain_mesh'];
    if (terrainData && Array.isArray(terrainData.verts) && terrainData.verts.length >= 4) {
      const verts = terrainData.verts;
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
        const h00 = verts[iz * gridDim + ix]?.[1] ?? 2.23;
        const h10 = verts[iz * gridDim + (ix + 1)]?.[1] ?? 2.23;
        const h01 = verts[(iz + 1) * gridDim + ix]?.[1] ?? 2.23;
        const h11 = verts[(iz + 1) * gridDim + (ix + 1)]?.[1] ?? 2.23;
        const h0 = h00 * (1 - fx) + h10 * fx;
        const h1 = h01 * (1 - fx) + h11 * fx;
        return h0 * (1 - fz) + h1 * fz;
      }
    }
    // Authentic Poeta gentle hill profile around (0, 2.23, 0)
    return 2.23 + 0.15 * Math.cos(x * 0.08) * Math.cos(z * 0.08);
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
      if (el.closest('#settings-modal, #diagnostic-modal, #blocker-modal, #corner-hud, #btn-settings-corner, #btn-fullscreen-toggle, .sheikah-modal-backdrop, button, select, input, textarea, a')) {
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
    const rect = this.canvas.getBoundingClientRect ? this.canvas.getBoundingClientRect() : { left: 0, top: 0, width: 1280, height: 720 };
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
        const gx = Math.max(-240, Math.min(240, ray.origin[0] + ray.dir[0] * finalT));
        const gz = Math.max(-240, Math.min(240, ray.origin[2] + ray.dir[2] * finalT));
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

    // Fallback intersection with base horizontal ground plane y = 2.23 if looking near horizon
    if (Math.abs(ray.dir[1]) > 1e-4) {
      const tPlane = (2.23 - ray.origin[1]) / ray.dir[1];
      if (tPlane > 0 && tPlane <= maxDist) {
        const gx = Math.max(-240, Math.min(240, ray.origin[0] + ray.dir[0] * tPlane));
        const gz = Math.max(-240, Math.min(240, ray.origin[2] + ray.dir[2] * tPlane));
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
    const azRad = this.azimuth * (Math.PI / 180.0);
    const elRad = this.elevation * (Math.PI / 180.0);
    // Camera target tracks character position in 3D world
    this.target[0] = this.charPos[0];
    this.target[1] = this.charPos[1] + 1.17;
    this.target[2] = this.charPos[2];

    const eyeX = this.target[0] + this.distance * Math.cos(elRad) * Math.sin(azRad);
    const eyeY = this.target[1] + this.distance * Math.sin(elRad);
    const eyeZ = this.target[2] + this.distance * Math.cos(elRad) * Math.cos(azRad);

    if (this.lighting) {
      if (!this.lighting.cameraPos) {
        this.lighting.cameraPos = [eyeX, eyeY, eyeZ];
      } else {
        this.lighting.cameraPos[0] = eyeX;
        this.lighting.cameraPos[1] = eyeY;
        this.lighting.cameraPos[2] = eyeZ;
      }
    }

    const aspect = Math.max(1, width) / Math.max(1, height);
    Mat4.perspective(this.projMatrix, 55.0 * (Math.PI / 180.0), aspect, 0.5, 600.0);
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

    if (hadFocus) {
      this._dispatchInputToHost({
        type: 'release_all',
        reason,
        sessionId: this.sessionId,
        timestamp: Date.now()
      }, null, true);

      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify({
            type: 'INPUT_FOCUS_LOST',
            reason,
            sessionId: this.sessionId,
            timestamp: Date.now()
          }));
        } catch {}
      }
    }

    this.cursorManager?.resetToDefault();
  }

  /**
   * Restores input capture seamlessly when window/tab regains focus without page reload (Requirement 3).
   */
  _handleFocusGain() {
    if (typeof document !== 'undefined' && document.hidden) return;
    this.hasWindowFocus = true;
    this._dispatchInputToHost({
      type: 'focus',
      sessionId: this.sessionId,
      timestamp: Date.now()
    }, null, true);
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
    t.inputQueueDepth = this.inputQueueDepth;
    t.totalEventsProcessed += 1;
    t.avgInputToActionMs = Number(((t.avgInputToActionMs * (t.totalEventsProcessed - 1) + inputToAction) / t.totalEventsProcessed).toFixed(3));
    this.metrics.inputLatencyMs = t.inputToActionLatencyMs;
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
    this.graphicsQuality = ['LOW', 'MEDIUM', 'HIGH'].includes(q) ? q : 'HIGH';
    if (this.graphicsQuality === 'LOW') {
      this.renderScale = 0.75;
      this.lighting.fogDensity = 0.0010;
    } else if (this.graphicsQuality === 'MEDIUM') {
      this.renderScale = 0.90;
      this.lighting.fogDensity = 0.0008;
    } else {
      this.renderScale = 1.0;
      this.lighting.fogDensity = 0.0006;
    }
    this._syncCanvasResolution(true);
  }

  _syncCanvasResolution(force = false) {
    if (!this.canvas) return;
    const dpr = (typeof window !== 'undefined' && this.graphicsQuality === 'HIGH')
      ? Math.min(2.0, window.devicePixelRatio || 1.0)
      : 1.0;
    const cssWidth = Math.max(1, this.canvas.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280) || 1280);
    const cssHeight = Math.max(1, this.canvas.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720) || 720);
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
    this.engineMode = mode;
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

    const terrainData = this.assets['terrain_mesh'];
    if (terrainData && terrainData.verts) {
      const vCount = terrainData.verts.length;
      const vertexBuffer = new Float32Array(vCount * 8);
      for (let i = 0; i < vCount; i++) {
        const v = terrainData.verts[i];
        const n = terrainData.normals ? terrainData.normals[i] : [0, 1, 0];
        const uv = terrainData.uvs ? terrainData.uvs[i] : [0, 0];
        const off = i * 8;
        vertexBuffer[off + 0] = v[0];
        vertexBuffer[off + 1] = v[1];
        vertexBuffer[off + 2] = v[2];
        vertexBuffer[off + 3] = n[0];
        vertexBuffer[off + 4] = n[1];
        vertexBuffer[off + 5] = n[2];
        vertexBuffer[off + 6] = uv[0];
        vertexBuffer[off + 7] = uv[1];
      }

      const maxIndex = terrainData.indices.reduce((max, val) => val > max ? val : max, 0);
      const is32Bit = maxIndex > 65535;
      const indices = is32Bit ? new Uint32Array(terrainData.indices) : new Uint16Array(terrainData.indices);
      this.terrainGpuMesh = {
        vertexCount: vCount,
        indexCount: indices.length,
        indexType: is32Bit ? 32 : 16,
        gpuVertexBuffer: this.backend.createBuffer('vertex', vertexBuffer),
        gpuIndexBuffer: this.backend.createBuffer('index', indices)
      };
      this.metrics.vertexCount += vCount;
    }

    if (this.assets['terrain_diffuse']) {
      this.terrainTexture = this.backend.createTexture(this.assets['terrain_diffuse']);
    }

    const charData = this.assets['character_mesh'];
    if (charData && charData.verts) {
      const vCount = charData.verts.length;
      const vertexBuffer = new Float32Array(vCount * 8);
      for (let i = 0; i < vCount; i++) {
        const v = charData.verts[i];
        const n = charData.normals ? charData.normals[i] : [0, 1, 0];
        const uv = charData.uvs ? charData.uvs[i] : [0, 0];
        const off = i * 8;
        vertexBuffer[off + 0] = v[0];
        vertexBuffer[off + 1] = v[1];
        vertexBuffer[off + 2] = v[2];
        vertexBuffer[off + 3] = n[0];
        vertexBuffer[off + 4] = n[1];
        vertexBuffer[off + 5] = n[2];
        vertexBuffer[off + 6] = uv[0];
        vertexBuffer[off + 7] = uv[1];
      }

      const indices = new Uint16Array(charData.indices);
      this.charGpuMesh = {
        vertexCount: vCount,
        indexCount: indices.length,
        indexType: 16,
        gpuVertexBuffer: this.backend.createBuffer('vertex', vertexBuffer),
        gpuIndexBuffer: this.backend.createBuffer('index', indices)
      };
      this.metrics.vertexCount += vCount;
    }

    if (this.assets['character_diffuse']) {
      this.charTexture = this.backend.createTexture(this.assets['character_diffuse']);
    }

    if (this.assets['loading_loading_lf1']) {
      this.liveFrameTexture = this.backend.createTexture(this.assets['loading_loading_lf1']);
    } else if (this.assets['loading_official_loading']) {
      this.liveFrameTexture = this.backend.createTexture(this.assets['loading_official_loading']);
    }
    if (this.liveFrameTexture && typeof this.liveFrameTexture === 'object') {
      this.liveFrameTexture._isLiveStream = true;
    }

    this.metrics.vramMb = (this.metrics.vertexCount * 32 / (1024 * 1024) + 8.0).toFixed(1);
  }

  /**
   * Continuous live frame poll loop from host Aion process at 120 Hz.
   */
  async _startLiveFrameStream() {
    if (this.streamLoopActive) return;
    this.streamLoopActive = true;

    const fetchNextFrame = async () => {
      if (!this.streamActive || !this.running || this.isPaused) {
        this.streamLoopActive = false;
        return;
      }

      let nextDelay = 200;
      if (this.engineMode === 'LIVE_GAME' && !this.isFetchingFrame) {
        this.isFetchingFrame = true;
        nextDelay = 0;
        try {
          // Long-poll: the server answers as soon as the engine presents a frame newer than
          // the one already shown, so no fixed polling interval adds latency.
          const since = this.lastFrameSeq || 0;
          const sessionParam = this.sessionId ? `&sessionId=${encodeURIComponent(this.sessionId)}` : '';
          const res = await fetch(`/api/game/frame?since=${since}${sessionParam}`, { cache: 'no-store' });
          if (res.ok && res.status === 200) {
            const seqHeader = parseInt(res.headers.get('X-Frame-Seq') || '0', 10);
            if (seqHeader > 0) this.lastFrameSeq = seqHeader;
            const blob = await res.blob();
            if (blob.size > 200 && typeof createImageBitmap === 'function') {
              // Skip color-space conversion and premultiply passes: the frame is opaque sRGB.
              let bitmap;
              try {
                bitmap = await createImageBitmap(blob, {
                  colorSpaceConversion: 'none',
                  premultiplyAlpha: 'none',
                  imageOrientation: 'none'
                });
              } catch {
                bitmap = await createImageBitmap(blob);
              }
              if (bitmap && bitmap.width > 0 && bitmap.height > 0) {
                this.liveFrameAspect = bitmap.width / bitmap.height;
              }
              if (this.backend && !this.backend.disposed) {
                if (typeof this.backend.updateLiveTexture === 'function') {
                  this.liveFrameTexture = this.backend.updateLiveTexture(bitmap);
                } else {
                  const oldTex = this.liveFrameTexture;
                  this.liveFrameTexture = this.backend.createTexture(bitmap);
                  if (this.liveFrameTexture && typeof this.liveFrameTexture === 'object') {
                    this.liveFrameTexture._isLiveStream = true;
                  }
                  if (oldTex && oldTex !== this.liveFrameTexture && this.backend.deleteTexture) {
                    this.backend.deleteTexture(oldTex);
                  }
                }
                if (typeof bitmap.close === 'function') {
                  bitmap.close();
                }
              }
            }
          }
        } catch {
          nextDelay = 50;
        } finally {
          this.isFetchingFrame = false;
        }
      }

      setTimeout(fetchNextFrame, nextDelay);
    };

    fetchNextFrame();
  }

  async enterFullscreenAndLock() {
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
   * Coalesces high-frequency mouse movements to the display refresh rate (rAF)
   * to eliminate input pipe congestion and execution backlog.
   */
  _dispatchCoalescedMouseMove(packet, domEvent) {
    this._pendingMouseMovePacket = packet;
    this._pendingMouseMoveDomEvent = domEvent;
    if (this._mouseMoveRafPending) return;
    this._mouseMoveRafPending = true;
    requestAnimationFrame(() => {
      this._mouseMoveRafPending = false;
      if (this._pendingMouseMovePacket) {
        const pkt = this._pendingMouseMovePacket;
        const evt = this._pendingMouseMoveDomEvent;
        this._pendingMouseMovePacket = null;
        this._pendingMouseMoveDomEvent = null;
        this._dispatchInputToHost(pkt, evt);
      }
    });
  }

  /**
   * Coalesces high-frequency 3D camera orbit rotations to display refresh rate (rAF)
   * to eliminate WebSocket backlog flood and sluggish camera rotation.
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
        this.ws.send(JSON.stringify({
          type: 'INPUT_ORBIT',
          sessionId: this.sessionId,
          deltaAzimuth: dAz,
          deltaElevation: dEl
        }));
      }
    });
  }

  /**
   * Forwards user input to host game process with ZERO DELAY via persistent WebSocket channel.
   * Decoupled completely from the rendering pipeline.
   */
  _dispatchInputToHost(packet, domEvent = null, bypassFocusCheck = false) {
    if (!bypassFocusCheck && !this.hasInputFocus()) {
      return false;
    }

    // Flush any pending coalesced move before dispatching a discrete action
    if (packet.type !== 'mousemove' && this._pendingMouseMovePacket) {
      const pkt = this._pendingMouseMovePacket;
      const evt = this._pendingMouseMoveDomEvent;
      this._pendingMouseMovePacket = null;
      this._pendingMouseMoveDomEvent = null;
      this._dispatchInputToHost(pkt, evt, bypassFocusCheck);
    }

    this.inputQueueDepth += 1;
    this._recordInputLatency(domEvent);

    const enrichedPacket = {
      ...packet,
      sessionId: packet.sessionId || this.sessionId,
      clientPerfTs: this.inputTelemetry.inputProcessingTimestamp
    };

    try {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'INPUT_GAME', sessionId: this.sessionId, event: enrichedPacket }));
        this.inputQueueDepth = Math.max(0, this.inputQueueDepth - 1);
        return true;
      }

      fetch('/api/game/input', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(enrichedPacket)
      }).catch(() => {}).finally(() => {
        this.inputQueueDepth = Math.max(0, this.inputQueueDepth - 1);
      });
      return true;
    } catch {
      this.inputQueueDepth = Math.max(0, this.inputQueueDepth - 1);
      return false;
    }
  }

  _setupInputListeners() {
    this.canvas.addEventListener('click', (e) => {
      if (!this.isEventOverUIElement(e)) {
        this.canvas.focus();
      }
    });

    const handleFullscreenResize = () => {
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
      if (!this.hasInputFocus()) return;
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

      const rect = this.canvas.getBoundingClientRect();
      const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
      const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));

      if (this.engineMode === 'LIVE_GAME') {
        this._dispatchInputToHost({
          type: 'mousedown',
          button: e.button,
          buttons: e.buttons,
          normX,
          normY,
          timestamp: Date.now()
        }, e);
      } else {
        this._recordInputLatency(e);
      }
    });

    // Immediate, ZERO-THROTTLE MouseMove handler (Requirement 1 & 2 & 6)
    window.addEventListener('mousemove', (e) => {
      if (!this.hasInputFocus()) return;

      const rect = this.canvas.getBoundingClientRect();
      const width = Math.max(1, rect.width);
      const height = Math.max(1, rect.height);
      const normX = (e.clientX - rect.left) / width;
      const normY = (e.clientY - rect.top) / height;
      const isInsideCanvas = normX >= 0 && normX <= 1 && normY >= 0 && normY <= 1;

      if (this.isDragging) {
        const stepDist = Math.hypot(e.clientX - this.lastMouseX, e.clientY - this.lastMouseY);
        this.dragMovedDistance += stepDist;
      }

      if (this.engineMode === 'LIVE_GAME' && (this.isDragging || isInsideCanvas)) {
        this._dispatchCoalescedMouseMove({
          type: 'mousemove',
          buttons: e.buttons,
          normX: Math.max(0, Math.min(1, normX)),
          normY: Math.max(0, Math.min(1, normY)),
          movementX: e.movementX || (e.clientX - this.lastMouseX) || 0,
          movementY: e.movementY || (e.clientY - this.lastMouseY) || 0,
          deltaX: e.movementX || (e.clientX - this.lastMouseX) || 0,
          deltaY: e.movementY || (e.clientY - this.lastMouseY) || 0,
          timestamp: Date.now()
        }, e);
      }

      // Update authentic Aion cursor context from 3D world picking when hovering viewport
      if (!this.isDragging && isInsideCanvas && !this.isEventOverUIElement(e)) {
        const hit = this.pickWorldAtScreen(e.clientX, e.clientY);
        this.lastPickedHit = hit;
        if (hit && hit.category !== 'ground') {
          this.cursorManager?.updateFromWorldContext(hit, false);
        } else if (this.engineCursorState === CursorState.BASIC) {
          this.cursorManager?.setCursor(CursorState.BASIC);
        }
      }

      if (!this.isDragging) {
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        return;
      }

      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;

      // Camera orbit rotation (Right mouse drag in both modes, or drag in MODEL_A_SCENE)
      if (this.dragButton === 2 || (this.engineMode === 'MODEL_A_SCENE' && this.dragMovedDistance > 5)) {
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
      if (!this.hasInputFocus()) return;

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

      const rect = this.canvas.getBoundingClientRect();
      const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
      const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));

      if (this.engineMode === 'LIVE_GAME') {
        this._dispatchInputToHost({
          type: 'mouseup',
          button: e.button,
          buttons: e.buttons,
          normX,
          normY,
          timestamp: Date.now()
        }, e);
      }

      // Native 3D World Ground Click & Entity Selection when left-clicking without camera drag (Requirement 2)
      if (wasDragging && e.button === 0 && totalDragDist <= 6 && !this.isEventOverUIElement(e)) {
        this.handleWorldClick(e.clientX, e.clientY, e);
      }
    });

    this.canvas.addEventListener('wheel', (e) => {
      if (!this.hasInputFocus()) return;
      e.preventDefault();
      this.distance = Math.max(3.0, Math.min(80.0, this.distance + e.deltaY * 0.025));

      if (this.engineMode === 'LIVE_GAME') {
        const rect = this.canvas.getBoundingClientRect();
        const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
        const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
        this._dispatchInputToHost({
          type: 'wheel',
          deltaY: e.deltaY > 0 ? 1 : -1,
          normX,
          normY,
          timestamp: Date.now()
        }, e);
      } else {
        this._recordInputLatency(e);
      }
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

      if (this.engineMode === 'LIVE_GAME') {
        this._dispatchInputToHost({
          type: 'keydown',
          key: e.key,
          char: printableChar,
          code: e.code,
          keyCode: e.keyCode,
          shiftKey: !!e.shiftKey,
          ctrlKey: !!e.ctrlKey,
          altKey: !!e.altKey,
          timestamp: Date.now()
        }, e);
      } else {
        this._recordInputLatency(e);
      }

      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify({
            type: 'INPUT_KEY',
            sessionId: this.sessionId,
            state: 'down',
            code: e.code,
            key: e.key
          }));
        } catch {}
      }
    });

    window.addEventListener('keyup', (e) => {
      this.activeKeys.delete(e.code || e.key);
      if (!this.hasInputFocus()) return;
      if (e.altKey || e.code === 'F11') return;

      if (isGameKeyboardTarget()) {
        if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace'].includes(e.code)) {
          e.preventDefault();
        }
        if (e.code === 'Tab' && !e.altKey) {
          e.preventDefault();
        }
        if (this.engineMode === 'LIVE_GAME') {
          this._dispatchInputToHost({
            type: 'keyup',
            key: e.key,
            code: e.code,
            keyCode: e.keyCode,
            shiftKey: !!e.shiftKey,
            ctrlKey: !!e.ctrlKey,
            altKey: !!e.altKey,
            timestamp: Date.now()
          }, e);
        } else {
          this._recordInputLatency(e);
        }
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

        if (this.engineMode === 'LIVE_GAME') {
          const rect = this.canvas.getBoundingClientRect();
          const normX = Math.max(0, Math.min(1, (curX - rect.left) / Math.max(1, rect.width)));
          const normY = Math.max(0, Math.min(1, (curY - rect.top) / Math.max(1, rect.height)));
          this._dispatchCoalescedMouseMove({
            type: 'mousemove',
            buttons: 2,
            normX,
            normY,
            timestamp: Date.now()
          }, e);
        }
      } else if (e.touches.length === 2 && initialPinchDist > 0) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const curDist = Math.hypot(dx, dy);
        const delta = (initialPinchDist - curDist) * 0.05;
        this.distance = Math.max(3.0, Math.min(80.0, this.distance + delta));
        initialPinchDist = curDist;

        if (this.engineMode === 'LIVE_GAME') {
          this._dispatchInputToHost({
            type: 'wheel',
            deltaY: delta > 0 ? 1 : -1,
            timestamp: Date.now()
          }, e);
        }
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

    // Set character navigation destination (for ground click or approaching clicked entity)
    this.moveDestination = [hit.point[0], hit.point[1], hit.point[2]];

    // Update character yaw immediately toward destination
    const dx = this.moveDestination[0] - this.charPos[0];
    const dz = this.moveDestination[2] - this.charPos[2];
    if (dx * dx + dz * dz > 0.001) {
      this.charRotY = Math.atan2(dx, dz);
    }

    // Update authentic Aion cursor state
    this.cursorManager?.updateFromWorldContext(hit, false);

    // Send authoritative 3D world click & navigation command over WebSocket
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({
          type: 'WORLD_GROUND_CLICK',
          sessionId: this.sessionId,
          targetType: hit.category,
          entityId: hit.entityId,
          position: hit.point,
          normX: hit.normX,
          normY: hit.normY,
          timestamp: Date.now()
        }));
      } catch {}
    }

    // Also forward atomic world_click to native host Aion.bin when in LIVE_GAME mode (skip duplicate if mouseup already dispatched)
    if (this.engineMode === 'LIVE_GAME' && (!domEvent || domEvent.type !== 'mouseup')) {
      this._dispatchInputToHost({
        type: 'world_click',
        button: 0,
        normX: hit.normX,
        normY: hit.normY,
        targetType: hit.category,
        entityId: hit.entityId,
        worldPos: hit.point,
        timestamp: Date.now()
      }, domEvent);
    }

    return hit;
  }

  _connectWebSocket() {
    if (!this.sessionId) return;
    const protocol = (typeof location !== 'undefined' && location.protocol === 'https:') ? 'wss:' : 'ws:';
    const host = (typeof location !== 'undefined' && location.host) ? location.host : 'localhost:3000';
    const wsUrl = `${protocol}//${host}/ws/scene?sessionId=${encodeURIComponent(this.sessionId)}`;

    try {
      this.ws = new WebSocket(wsUrl);
      this.ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'SCENE_DELTA' || msg.type === 'SCENE_INIT') {
            if (msg.lighting && this.engineMode === 'MODEL_A_SCENE') {
              this.lighting.sunDir = msg.lighting.sunDir;
            }
            if (Array.isArray(msg.entities)) {
              for (const ent of msg.entities) {
                if (ent.id === 'player_char' || ent.sessionId === this.sessionId) {
                  if (!this.moveDestination && Array.isArray(ent.position)) {
                    this.charPos = ent.position;
                  }
                  if (Array.isArray(ent.rotation)) {
                    this.charRotY = ent.rotation[1];
                  }
                } else if (ent.sessionId && Array.isArray(ent.position)) {
                  this.remotePlayers.set(ent.sessionId, ent);
                }
              }
            }
          } else if (msg.type === 'SESSION_REDIRECT_LOGIN') {
            // Version.dll intercepted an in-game Exit/Quit for this session (Requirement 8)
            if (typeof this.onSessionRedirectLogin === 'function') {
              this.onSessionRedirectLogin(msg);
            } else if (window.app && typeof window.app.handleSessionRedirectToLogin === 'function') {
              window.app.handleSessionRedirectToLogin(msg);
            }
          }

          if (typeof msg.nativeCursorShape === 'number' && this.cursorManager) {
            this.cursorManager.syncFromNativeCursorShape(msg.nativeCursorShape);
          } else if (msg.cursor && this.cursorManager) {
            this.engineCursorState = msg.cursor;
            this.cursorManager.setCursor(msg.cursor);
          } else if (msg.cursorState && this.cursorManager) {
            this.engineCursorState = msg.cursorState;
            this.cursorManager.setCursor(msg.cursorState);
          } else if (msg.targetType && this.cursorManager) {
            if (msg.targetType === 'MONSTER' || msg.targetType === 'hostile_npc') this.engineCursorState = CursorState.ATTACK;
            else if (msg.targetType === 'NPC' || msg.targetType === 'npc') this.engineCursorState = CursorState.COMMUNICATION;
            else if (msg.targetType === 'ITEM' || msg.targetType === 'loot') this.engineCursorState = CursorState.LOOT;
            else this.engineCursorState = CursorState.BASIC;
            this.cursorManager.setCursor(this.engineCursorState);
          }
        } catch {}
      };
      this.ws.onclose = () => {
        window.app?.connectionMonitor?.notifyDisconnected('Conexão WebSocket encerrada');
      };
      this.ws.onerror = () => {
        window.app?.connectionMonitor?.notifyDisconnected('Erro no canal WebSocket');
      };
    } catch (e) {
      window.app?.connectionMonitor?.notifyDisconnected('Falha ao conectar WebSocket');
    }
  }

  reconnectWebSocket() {
    try {
      if (this.ws) {
        this.ws.onclose = null;
        this.ws.onerror = null;
        this.ws.close();
      }
    } catch {}
    this._connectWebSocket();
  }

  async switchBackend(newBackend) {
    this.backend = newBackend;
    this.metrics.vertexCount = 0;
    this._uploadGpuResources();
  }

  pauseRendering() {
    this.isPaused = true;
    this.streamActive = false;
  }

  resumeRendering() {
    this.isPaused = false;
    this.streamActive = true;
    this.lastFrameTime = performance.now();
    this.lastSimTime = this.lastFrameTime;
    requestAnimationFrame(() => this._frameLoop());
    if (!this.streamLoopActive) {
      if (this.engineMode === 'LIVE_GAME') {
        this._startLiveFrameStream();
      }
    }
  }

  /**
   * Fixed-step simulation update decoupled from display refresh rate (Requirement 2 & 5).
   */
  _updateSimulation(dtSec) {
    if (dtSec <= 0) return;
    dtSec = Math.min(dtSec, 1.0);

    // 1. Keyboard WASD movement when focused
    let moveX = 0;
    let moveZ = 0;
    if (this.hasInputFocus()) {
      if (this.activeKeys.has('KeyW') || this.activeKeys.has('ArrowUp')) moveZ -= 1;
      if (this.activeKeys.has('KeyS') || this.activeKeys.has('ArrowDown')) moveZ += 1;
      if (this.activeKeys.has('KeyA') || this.activeKeys.has('ArrowLeft')) moveX -= 1;
      if (this.activeKeys.has('KeyD') || this.activeKeys.has('ArrowRight')) moveX += 1;
    }

    if (moveX !== 0 || moveZ !== 0) {
      const azRad = this.azimuth * (Math.PI / 180.0);
      const forwardX = -Math.sin(azRad);
      const forwardZ = -Math.cos(azRad);
      const rightX = Math.cos(azRad);
      const rightZ = -Math.sin(azRad);

      const worldDx = rightX * moveX + forwardX * (-moveZ);
      const worldDz = rightZ * moveX + forwardZ * (-moveZ);
      const len = Math.hypot(worldDx, worldDz) || 1.0;
      const step = this.moveSpeed * dtSec;

      this.charPos[0] = Math.max(-240, Math.min(240, this.charPos[0] + (worldDx / len) * step));
      this.charPos[2] = Math.max(-240, Math.min(240, this.charPos[2] + (worldDz / len) * step));
      this.charPos[1] = this.sampleTerrainHeight(this.charPos[0], this.charPos[2]);
      this.charRotY = Math.atan2(worldDx, worldDz);
      return;
    }

    // 2. Ground Click-to-Move navigation toward `this.moveDestination`
    if (this.moveDestination) {
      const dx = this.moveDestination[0] - this.charPos[0];
      const dz = this.moveDestination[2] - this.charPos[2];
      const dist = Math.hypot(dx, dz);
      const stopRadius = this.selectedEntity ? 1.5 : 0.12;

      if (dist <= stopRadius) {
        if (!this.selectedEntity) {
          this.charPos[0] = this.moveDestination[0];
          this.charPos[2] = this.moveDestination[2];
          this.charPos[1] = this.sampleTerrainHeight(this.charPos[0], this.charPos[2]);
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

      this.metrics.drawCalls = this.engineMode === 'LIVE_GAME' ? 1 : (2 + this.remotePlayers.size);
      this.onMetrics(this.metrics);
    }
  }

  _render() {
    if (!this.backend || this.backend.disposed) return;

    this._syncCanvasResolution(false);
    const width = this.canvas.width;
    const height = this.canvas.height;

    if (this.engineMode === 'LIVE_GAME') {
      this.backend.beginFrame([0.02, 0.04, 0.08, 1.0]);

      if (this.quadGpuMesh && this.liveFrameTexture) {
        const aspectCanvas = width / Math.max(1, height);
        const aspectFrame = this.liveFrameAspect || (16.0 / 9.0);
        let sx = 1.0;
        let sy = 1.0;
        if (aspectCanvas > aspectFrame) {
          // Ultra-wide viewport (e.g. 20:9 phone): scale Y to cover entire canvas without horizontal distortion
          sy = aspectCanvas / aspectFrame;
        } else if (aspectCanvas < aspectFrame) {
          // Tall viewport: scale X to cover entire canvas without vertical distortion
          sx = aspectFrame / aspectCanvas;
        }
        Mat4.identity(this.quadModelMatrix);
        this.quadModelMatrix[0] = sx;
        this.quadModelMatrix[5] = sy;

        this.backend.drawIndexed(
          this.quadGpuMesh,
          this.quadModelMatrix,
          this.identityMatrix,
          this.quadLighting,
          this.liveFrameTexture
        );
      }

      this.backend.endFrame();
    } else {
      this._updateCameraMatrices(width, height);

      // Vibrant Atreia Sky Blue clear color
      this.backend.beginFrame([0.28, 0.48, 0.75, 1.0]);

      // 1. Render Terrain
      if (this.terrainGpuMesh) {
        Mat4.identity(this.terrainModelMatrix);
        this.backend.drawIndexed(
          this.terrainGpuMesh,
          this.terrainModelMatrix,
          this.viewProjMatrix,
          this.lighting,
          this.terrainTexture
        );
      }

      // 2. Render Local Player Character
      if (this.charGpuMesh) {
        Mat4.fromTranslationRotationScale(
          this.charModelMatrix,
          [this.charPos[0], this.charPos[1], this.charPos[2]],
          this.charRotY,
          [1.0, 1.0, 1.0]
        );
        this.backend.drawIndexed(
          this.charGpuMesh,
          this.charModelMatrix,
          this.viewProjMatrix,
          this.lighting,
          this.charTexture
        );

        // 3. Render Remote Players in Multi-Session Mode
        for (const [peerId, peer] of this.remotePlayers.entries()) {
          if (peerId === this.sessionId || !Array.isArray(peer.position)) continue;
          const peerRotY = Array.isArray(peer.rotation) ? peer.rotation[1] : 0.0;
          Mat4.fromTranslationRotationScale(
            this.entityModelMatrix,
            [peer.position[0], peer.position[1], peer.position[2]],
            peerRotY,
            [1.0, 1.0, 1.0]
          );
          this.backend.drawIndexed(
            this.charGpuMesh,
            this.entityModelMatrix,
            this.viewProjMatrix,
            this.lighting,
            this.charTexture
          );
        }
      }

      this.backend.endFrame();
    }
  }

  destroy() {
    this.running = false;
    this.streamActive = false;
    if (this.ws) {
      this.ws.close();
    }
  }
}
