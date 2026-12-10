// frontend/js/scene/AionScene.js
// 3D CryEngine WebGPU/WebGL2 Scene Facade — orchestrates Camera, Input, RemoteEntities, PhysicsMovement, WasmLoader & WasmRenderer.

import { Mat4 } from './Math3D.js';
import { CursorManager, CursorState } from '../ui/CursorManager.js';
import { WebAudioSoundBridge } from '../audio/WebAudioSoundBridge.js';
import { VisibilityCuller } from './VisibilityCuller.js';
import { AnimationController } from './AnimationController.js';
import { CharacterLODManager } from './CharacterLODManager.js';
import { DecalManager } from './DecalManager.js';
import { CombatTextManager } from './CombatTextManager.js';
import { VisualEffectsManager } from '../effects/VisualEffectsManager.js';

import { sceneCameraMethods } from './subsystems/SceneCameraController.js';
import { sceneInputMethods } from './subsystems/SceneInputController.js';
import { sceneRemoteEntityMethods } from './subsystems/SceneRemoteEntities.js';
import { scenePhysicsMovementMethods } from './subsystems/ScenePhysicsMovement.js';
import { sceneWasmLoaderMethods } from './subsystems/SceneWasmLoader.js';
import { sceneLobbyFastSwapMethods } from './subsystems/SceneLobbyFastSwap.js';
import { sceneWasmRendererMethods } from './subsystems/SceneWasmRenderer.js';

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
      fps: 0,
      avgFrameTimeMs: 0,
      frameTimeMs: '0.0',
      p95FrameTimeMs: 0,
      p99FrameTimeMs: 0,
      low1PercentFps: 0,
      low1Percent: 0,
      cpuFrameTimeMs: 0,
      gpuFrameTimeMs: null,
      memoryUsageMb: 0,
      vramMb: 0,
      droppedFrames: 0,
      inputLatencyMs: 0,
      drawCalls: 0,
      triangles: 0,
      residentTextures: 0,
      pendingAssets: 0,
      zoneLoadTimeMs: null,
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
    this.visualEffects = options.visualEffects || new VisualEffectsManager({ scene: this });
    this.visualEffects.attachScene(this);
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
      this._requestedRenderScale = Math.max(0.25, Math.min(2.0, Number(options.renderScale)));
      this.renderScale = this._isWebGl2Backend() ? Math.min(1.0, this._requestedRenderScale) : this._requestedRenderScale;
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

  _isWebGl2Backend() {
    return String(this.backend?.type || '').toLowerCase().includes('webgl');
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
    if (this.graphicsQuality !== 'CUSTOM') this._requestedRenderScale = this.renderScale;
    if (this._isWebGl2Backend()) this.renderScale = Math.min(1.0, this.renderScale);
    this._syncCanvasResolution(true);
  }

  setRenderScale(scale) {
    const val = Number(scale);
    if (Number.isFinite(val) && val > 0) {
      this._requestedRenderScale = Math.max(0.5, Math.min(2.0, val));
      const maxScale = this._isWebGl2Backend() ? 1.0 : 2.0;
      this.renderScale = Math.min(maxScale, this._requestedRenderScale);
      this._syncCanvasResolution(true);
    }
  }

  _syncCanvasResolution(force = false) {
    if (!this.canvas) return;
    if (force) {
      this._refreshCanvasRect();
    }
    const isWebGl2 = this._isWebGl2Backend();
    if (isWebGl2 && this.renderScale > 1.0) this.renderScale = 1.0;
    const dpr = (!isWebGl2 && typeof window !== 'undefined' && (this.graphicsQuality === 'HIGH' || this.graphicsQuality === 'ULTRA' || this.graphicsQuality === 'CUSTOM'))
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


  reconnectWebSocket() {
    // WebSocket binary transport (/ws/aion) is managed by AionProtocolClient when active.
  }

  async switchBackend(newBackend) {
    this.backend = newBackend;
    const reqScale = Number.isFinite(this._requestedRenderScale) ? this._requestedRenderScale : (Number(this.renderScale) || 1.0);
    const nextScale = Math.max(0.25, Math.min(this._isWebGl2Backend() ? 1.0 : 2.0, reqScale));
    if (nextScale !== this.renderScale || (this.graphicsProfile && Number(this.graphicsProfile.renderScale) !== nextScale)) {
      this.renderScale = nextScale;
      if (this.graphicsProfile) {
        this.graphicsProfile = { ...this.graphicsProfile, renderScale: nextScale };
      }
    }
    this._syncCanvasResolution(true);
    // Purge stale GPU handles from the prior backend so zero cross-backend resources are submitted
    this.envCubemapTex = null;
    this._remoteModelGpuCache?.clear?.();
    this._remotePlateCache?.clear?.();
    this.wasmRemoteItems = [];
    if (this.decalManager) {
      this.decalManager.backend = newBackend;
      this.decalManager._texCache?.clear?.();
    }
    if (this.combatTextManager) this.combatTextManager.backend = newBackend;
    this.visualEffects?.attachScene?.(this);
    if (this.vfxSystem) {
      this.vfxSystem.backend = newBackend;
      this.vfxSystem.unitQuadMesh = null;
      this.vfxSystem.textures = {};
      this.vfxSystem._customTextures?.clear?.();
      this.vfxSystem._texturesPromise = null;
      this.vfxSystem._texCache?.clear?.();
    }
    if (this.worldStreamer) {
      this.worldStreamer.backend = newBackend;
      if (typeof this.worldStreamer.disposeGpuResources === 'function') {
        this.worldStreamer.disposeGpuResources();
      } else {
        this.worldStreamer.chunkMeshes?.clear?.();
        this.worldStreamer.chunks?.forEach?.((ch) => {
          if (ch) { ch.gpuMesh = null; ch.gpuMaterial = null; ch.gpuTexture = null; }
        });
      }
    }
    for (const list of [this.wasmSkyboxItems || [], this.wasmSkydomeItems || [], this.wasmSceneItems || []]) {
      for (const item of list) {
        if (!item) continue;
        item.gpuMesh = null;
        item.gpuMaterial = null;
        item.gpuTexture = null;
        item.gpuSubmeshes = null;
      }
    }
    this.metrics.vertexCount = 0;
    if (this.engineMode === 'WASM_CRYENGINE') {
      this._uploadWasmGpuResources();
    } else {
      this._uploadGpuResources();
    }
  }


  pauseRendering() {
    this.isPaused = true;
    if (this._resumeRafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._resumeRafId);
      this._resumeRafId = 0;
    }
  }

  resumeRendering() {
    if (typeof document !== 'undefined' && document.body?.dataset?.aionDesktopPortraitLock === '1') return;
    if (!this.isPaused && this._resumeRafId) return;
    this.isPaused = false;
    this.lastFrameTime = performance.now();
    this.lastSimTime = this.lastFrameTime;
    if (!this._resumeRafId && typeof requestAnimationFrame === 'function') {
      this._resumeRafId = requestAnimationFrame(() => {
        this._resumeRafId = 0;
        if (!this.isPaused) this._frameLoop();
      });
    }
  }

  /**
   * Fixed-step simulation update decoupled from display refresh rate (Requirement 2 & 5).
   */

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
    if (this.wasmLocalAnimHandle > 0) {
      this.wasmClient?.destroyAnimInstance?.(this.wasmLocalAnimHandle);
      this.wasmLocalAnimHandle = 0;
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
    this.visualEffects?.dispose?.();
    this.decalManager?.dispose?.();
    this.combatTextManager?.dispose?.();
    if (this.ws) {
      this.ws.close();
    }
  }
}

Object.assign(
  AionScene.prototype,
  sceneCameraMethods,
  sceneInputMethods,
  sceneRemoteEntityMethods,
  scenePhysicsMovementMethods,
  sceneWasmLoaderMethods,
  sceneLobbyFastSwapMethods,
  sceneWasmRendererMethods
);
