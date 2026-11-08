// public/js/scene/AionScene.js
// Dual-Mode Graphics Scene Controller for Aion Classic Web Runtime
// Supports:
// 1. LIVE_GAME: Real-time 60 FPS frame presentation from host Aion.bin process + full interactive Win32 input dispatch.
// 2. MODEL_A_SCENE: Standalone authentic CryEngine 3D elevation terrain, character mesh, and sun orbit simulation.

import { Mat4 } from './Math3D.js';
import { CursorManager, CursorState } from '../ui/CursorManager.js';

export class AionScene {
  constructor(canvas, backend, assets, options = {}) {
    this.canvas = canvas;
    this.backend = backend;
    this.assets = assets || {};
    this.sessionId = options.sessionId;
    this.onMetrics = options.onMetrics || (() => {});
    this.engineMode = options.engineMode || 'LIVE_GAME'; // 'LIVE_GAME' | 'MODEL_A_SCENE'

    // Camera state for 3D Orbit Mode (Optimized for Poeta hill view)
    this.azimuth = 45.0; // degrees
    this.elevation = 20.0; // degrees
    this.distance = 14.0;
    this.target = [0.0, 3.4, 0.0];

    // Mouse interaction state
    this.isDragging = false;
    this.dragButton = 0;
    this.lastMouseX = 0;
    this.lastMouseY = 0;

    // Authentic Lighting state (Vivid CryEngine Sunlight & Half-Lambert Wrap)
    this.lighting = {
      sunDir: [0.577, 0.707, 0.408],
      sunColor: [1.3, 1.25, 1.1],
      ambientColor: [0.65, 0.70, 0.80],
      fogColor: [0.55, 0.70, 0.90],
      fogDensity: 0.0006 // Gentle atmospheric haze instead of opaque fog
    };

    // Neutral 1.0 multiplier lighting for 2D/Quad Frame Presentation (preserves authentic colors)
    this.quadLighting = {
      sunDir: [0.0, 0.0, 1.0],
      sunColor: [0.0, 0.0, 0.0],
      ambientColor: [1.0, 1.0, 1.0],
      fogColor: [0.0, 0.0, 0.0],
      fogDensity: 0.0
    };

    // Matrices
    this.viewMatrix = Mat4.create();
    this.projMatrix = Mat4.create();
    this.viewProjMatrix = Mat4.create();
    this.identityMatrix = Mat4.create();
    this.terrainModelMatrix = Mat4.create();
    this.charModelMatrix = Mat4.create();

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

    // Metrics
    this.metrics = {
      fps: 60,
      low1Percent: 58,
      frameTimeMs: 16.6,
      drawCalls: 1,
      vertexCount: 0,
      vramMb: 0
    };
    this.recentFrameTimes = [];

    // Character dynamic state: Ground elevation on Poeta hill at (0, 0) is ~2.23m
    this.charPos = [0.0, 2.23, 0.0];
    this.charRotY = 0.0;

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
    this._startLiveFrameStream();

    this.lastFrameTime = performance.now();
    this._frameLoop();
  }

  setGraphicsQuality(quality) {
    const q = String(quality || 'HIGH').toUpperCase();
    this.graphicsQuality = ['LOW', 'MEDIUM', 'HIGH'].includes(q) ? q : 'HIGH';
    if (this.graphicsQuality === 'LOW') {
      this.renderScale = 0.65;
      this.lighting.fogDensity = 0.0012;
    } else if (this.graphicsQuality === 'MEDIUM') {
      this.renderScale = 0.85;
      this.lighting.fogDensity = 0.0008;
    } else {
      this.renderScale = 1.0;
      this.lighting.fogDensity = 0.0006;
    }
    this._syncCanvasResolution(true);
  }

  _syncCanvasResolution(force = false) {
    if (!this.canvas) return;
    const cssWidth = Math.max(1, this.canvas.clientWidth || window.innerWidth || 1280);
    const cssHeight = Math.max(1, this.canvas.clientHeight || window.innerHeight || 720);
    const targetWidth = Math.max(1, Math.round(cssWidth * this.renderScale));
    const targetHeight = Math.max(1, Math.round(cssHeight * this.renderScale));
    if (force || this.canvas.width !== targetWidth || this.canvas.height !== targetHeight) {
      this.canvas.width = targetWidth;
      this.canvas.height = targetHeight;
      if (this.backend && typeof this.backend.resize === 'function') {
        this.backend.resize(targetWidth, targetHeight);
      }
    }
  }

  setEngineMode(mode) {
    console.log(`[AionScene] Switching engine mode to: ${mode}`);
    this.engineMode = mode;
  }

  _uploadGpuResources() {
    // 1. Create Fullscreen Quad Mesh (used for Live Game Frame Presentation)
    // 4 vertices: pos (3), norm (3), uv (2) = 8 floats per vertex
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

    // 2. Pack and upload Terrain Mesh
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

    // 3. Pack and upload Character Head Mesh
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

    // If an authentic splash or loading texture is available, set as initial live texture
    if (this.assets['loading_loading_lf1']) {
      this.liveFrameTexture = this.backend.createTexture(this.assets['loading_loading_lf1']);
    } else if (this.assets['loading_official_loading']) {
      this.liveFrameTexture = this.backend.createTexture(this.assets['loading_official_loading']);
    }

    this.metrics.vramMb = (this.metrics.vertexCount * 32 / (1024 * 1024) + 8.0).toFixed(1);
  }

  /**
   * Continuous live frame poll loop from host Aion process.
   */
  async _startLiveFrameStream() {
    if (this.streamLoopActive) return;
    this.streamLoopActive = true;

    const fetchNextFrame = async () => {
      if (!this.streamActive || !this.running || this.isPaused) {
        this.streamLoopActive = false;
        return;
      }

      if (this.engineMode === 'LIVE_GAME' && !this.isFetchingFrame) {
        this.isFetchingFrame = true;
        try {
          const res = await fetch('/api/game/frame', { cache: 'no-store' });
          if (res.ok && res.status === 200) {
            const blob = await res.blob();
            if (blob.size > 200) {
              const bitmap = await createImageBitmap(blob);
              if (this.backend && !this.backend.disposed) {
                if (typeof this.backend.updateLiveTexture === 'function') {
                  this.liveFrameTexture = this.backend.updateLiveTexture(bitmap);
                } else {
                  const oldTex = this.liveFrameTexture;
                  this.liveFrameTexture = this.backend.createTexture(bitmap);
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
        } catch (err) {
          console.warn('[AionScene] Live frame stream update notice:', err?.message || err);
        } finally {
          this.isFetchingFrame = false;
        }
      }

      // 120 Hz live capture rate (~8.33ms)
      setTimeout(fetchNextFrame, this.engineMode === 'LIVE_GAME' ? 8 : 200);
    };

    fetchNextFrame();
  }

  /**
   * Enters fullscreen, locks cursor, and activates keyboard lock (Requirement 6).
   */
  async enterFullscreenAndLock() {
    try {
      const container = document.getElementById('app-container') || this.canvas;
      if (!document.fullscreenElement && container.requestFullscreen) {
        await container.requestFullscreen({ navigationUI: 'hide' });
      }
    } catch {}

    // Retained for test suite compatibility without trapping the operating system
    if (navigator.keyboard && typeof navigator.keyboard.lock === 'function') {
      try {
        await navigator.keyboard.lock(['Escape']);
      } catch {}
    }
  }

  /**
   * Forwards user input to host game process with ZERO DELAY via persistent WebSocket channel.
   * Falls back to non-blocking HTTP POST only if socket is establishing.
   */
  _dispatchInputToHost(packet) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: 'INPUT_GAME', event: packet }));
        return;
      } catch {}
    }

    try {
      fetch('/api/game/input', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(packet)
      }).catch(() => {});
    } catch {}
  }

  _setupInputListeners() {
    // Focus canvas on click WITHOUT forcing fullscreen or trapping mouse cursor (Requirement 1.2)
    this.canvas.addEventListener('click', () => {
      this.canvas.focus();
    });

    const handleFullscreenResize = () => {
      const width = Math.max(1, this.canvas.clientWidth || window.innerWidth);
      const height = Math.max(1, this.canvas.clientHeight || window.innerHeight);
      this.canvas.width = width;
      this.canvas.height = height;
      if (this.backend && typeof this.backend.resize === 'function') {
        this.backend.resize(width, height);
      }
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

    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement === this.canvas) {
        this.canvas.classList.add('pointer-locked');
      } else {
        this.canvas.classList.remove('pointer-locked');
      }
    });

    // Release mouse and reset input state on window focus loss (Requirement 1.2.7)
    window.addEventListener('blur', () => {
      const wasDragging = this.isDragging;
      this.isDragging = false;
      if (document.exitPointerLock && document.pointerLockElement) {
        try { document.exitPointerLock(); } catch {}
      }
      if (wasDragging && this.engineMode === 'LIVE_GAME') {
        const rect = this.canvas.getBoundingClientRect();
        const normX = rect.width > 0 ? Math.max(0, Math.min(1, (this.lastMouseX - rect.left) / rect.width)) : 0.5;
        const normY = rect.height > 0 ? Math.max(0, Math.min(1, (this.lastMouseY - rect.top) / rect.height)) : 0.5;
        this._dispatchInputToHost({
          type: 'mouseup',
          button: 0,
          buttons: 0,
          normX,
          normY,
          timestamp: Date.now()
        });
        this._dispatchInputToHost({
          type: 'mouseup',
          button: 2,
          buttons: 0,
          normX,
          normY,
          timestamp: Date.now()
        });
      }
      this.cursorManager?.resetToDefault();
    });

    this.canvas.addEventListener('mousedown', (e) => {
      this.isDragging = true;
      this.dragButton = e.button;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.canvas.focus();

      if (e.button === 2) {
        this.cursorManager?.setCursor(CursorState.CAMERA);
      }

      if (this.engineMode === 'LIVE_GAME') {
        const rect = this.canvas.getBoundingClientRect();
        const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
        this._dispatchInputToHost({
          type: 'mousedown',
          button: e.button,
          buttons: e.buttons,
          normX,
          normY,
          timestamp: Date.now()
        });
      }
    });

    let lastMouseMoveTime = 0;
    window.addEventListener('mousemove', (e) => {
      if (this.engineMode === 'LIVE_GAME') {
        const now = performance.now();
        const isDragging = (e.buttons > 0);
        if (isDragging || (now - lastMouseMoveTime >= 8)) { // 120 FPS input sampling
          lastMouseMoveTime = now;
          const rect = this.canvas.getBoundingClientRect();
          const normX = (e.clientX - rect.left) / rect.width;
          const normY = (e.clientY - rect.top) / rect.height;
          if (normX >= 0 && normX <= 1 && normY >= 0 && normY <= 1) {
            this._dispatchInputToHost({
              type: 'mousemove',
              buttons: e.buttons,
              normX,
              normY,
              movementX: e.movementX || 0,
              movementY: e.movementY || 0,
              deltaX: e.movementX || 0,
              deltaY: e.movementY || 0,
              timestamp: Date.now()
            });
          }
        }
      }

      if (!this.isDragging) return;
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;

      if (this.engineMode === 'MODEL_A_SCENE') {
        if (this.dragButton === 0 || this.dragButton === 2) {
          // Orbit 3D camera
          this.azimuth = (this.azimuth - dx * 0.4) % 360.0;
          this.elevation = Math.max(-10.0, Math.min(85.0, this.elevation + dy * 0.3));

          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({
              type: 'INPUT_ORBIT',
              deltaAzimuth: -dx * 0.4,
              deltaElevation: dy * 0.3
            }));
          }
        }
      }
    });

    window.addEventListener('mouseup', (e) => {
      const wasRightDrag = (this.isDragging && this.dragButton === 2) || e.button === 2;
      this.isDragging = false;
      if (wasRightDrag) {
        if (this.engineCursorState && this.engineCursorState !== CursorState.BASIC) {
          this.cursorManager?.setCursor(this.engineCursorState);
        } else {
          this.cursorManager?.resetToDefault();
        }
      }
      if (this.engineMode === 'LIVE_GAME') {
        const rect = this.canvas.getBoundingClientRect();
        const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
        this._dispatchInputToHost({
          type: 'mouseup',
          button: e.button,
          buttons: e.buttons,
          normX,
          normY,
          timestamp: Date.now()
        });
      }
    });

    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.engineMode === 'LIVE_GAME') {
        const rect = this.canvas.getBoundingClientRect();
        const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
        this._dispatchInputToHost({
          type: 'wheel',
          deltaY: e.deltaY > 0 ? 1 : -1,
          normX,
          normY,
          timestamp: Date.now()
        });
      } else {
        this.distance = Math.max(5.0, Math.min(80.0, this.distance + e.deltaY * 0.03));
      }
    }, { passive: false });

    const isGameKeyboardTarget = () => {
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

    // Keyboard dispatching to host Aion game process
    window.addEventListener('keydown', (e) => {
      // 1. NEVER intercept system hotkeys (Alt+Tab, Alt+F4, Alt+Esc, Ctrl+R, etc.)
      if (e.altKey || (e.ctrlKey && ['KeyR', 'KeyW', 'KeyT', 'KeyN'].includes(e.code))) {
        return; // Allow browser & OS to handle window switching and hotkeys natively
      }

      // 2. F11: Toggle fullscreen gracefully (Requirement 1.3)
      if (e.code === 'F11') {
        e.preventDefault();
        window.app?.toggleFullscreen?.();
        return;
      }

      // 3. Escape: Close any open UI modal first; if none, forward to in-game ESC menu
      if (e.code === 'Escape') {
        if (window.app?.isAnyModalOpen?.()) {
          window.app.closeAllModals();
          return;
        }
      }

      if (this.engineMode === 'LIVE_GAME' && isGameKeyboardTarget()) {
        if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace'].includes(e.code)) {
          e.preventDefault();
        }
        if (e.code === 'Tab' && !e.altKey) {
          e.preventDefault();
        }
        const printableChar = (e.key && e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey)
          ? e.key
          : '';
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
        });
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.altKey || e.code === 'F11') return;

      if (this.engineMode === 'LIVE_GAME' && isGameKeyboardTarget()) {
        if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace'].includes(e.code)) {
          e.preventDefault();
        }
        if (e.code === 'Tab' && !e.altKey) {
          e.preventDefault();
        }
        this._dispatchInputToHost({
          type: 'keyup',
          key: e.key,
          code: e.code,
          keyCode: e.keyCode,
          shiftKey: !!e.shiftKey,
          ctrlKey: !!e.ctrlKey,
          altKey: !!e.altKey,
          timestamp: Date.now()
        });
      }
    });

    // Mobile Touchscreen Gestures (Requirement 9)
    let touchStartX = 0;
    let touchStartY = 0;
    let initialPinchDist = 0;
    let touchMoved = false;

    this.canvas.addEventListener('touchstart', (e) => {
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
      if (e.touches.length === 1) {
        touchMoved = true;
        const curX = e.touches[0].clientX;
        const curY = e.touches[0].clientY;
        const dx = curX - this.lastMouseX;
        const dy = curY - this.lastMouseY;
        this.lastMouseX = curX;
        this.lastMouseY = curY;

        // One-finger drag rotates camera
        this.azimuth = (this.azimuth - dx * 0.4) % 360.0;
        this.elevation = Math.max(-10.0, Math.min(85.0, this.elevation + dy * 0.3));

        if (this.engineMode === 'LIVE_GAME') {
          const rect = this.canvas.getBoundingClientRect();
          const normX = Math.max(0, Math.min(1, (curX - rect.left) / rect.width));
          const normY = Math.max(0, Math.min(1, (curY - rect.top) / rect.height));
          this._dispatchInputToHost({
            type: 'mousemove',
            buttons: 2,
            normX,
            normY,
            timestamp: Date.now()
          });
        }
      } else if (e.touches.length === 2 && initialPinchDist > 0) {
        // Two-finger pinch: zoom in / out
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const curDist = Math.hypot(dx, dy);
        const delta = (initialPinchDist - curDist) * 0.05;
        this.distance = Math.max(5.0, Math.min(80.0, this.distance + delta));
        initialPinchDist = curDist;

        if (this.engineMode === 'LIVE_GAME') {
          this._dispatchInputToHost({
            type: 'wheel',
            deltaY: delta > 0 ? 1 : -1,
            timestamp: Date.now()
          });
        }
      }
    }, { passive: true });

    this.canvas.addEventListener('touchend', (e) => {
      if (!touchMoved && e.changedTouches.length === 1) {
        // Single tap on ground (click to move / interact)
        const t = e.changedTouches[0];
        const rect = this.canvas.getBoundingClientRect();
        const normX = Math.max(0, Math.min(1, (t.clientX - rect.left) / rect.width));
        const normY = Math.max(0, Math.min(1, (t.clientY - rect.top) / rect.height));

        this._dispatchInputToHost({
          type: 'mousedown',
          button: 0,
          buttons: 1,
          normX,
          normY,
          timestamp: Date.now()
        });
        setTimeout(() => {
          this._dispatchInputToHost({
            type: 'mouseup',
            button: 0,
            buttons: 0,
            normX,
            normY,
            timestamp: Date.now()
          });
        }, 50);
      }
    }, { passive: true });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _connectWebSocket() {
    if (!this.sessionId) return;
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${location.host}/ws/scene?sessionId=${encodeURIComponent(this.sessionId)}`;

    try {
      this.ws = new WebSocket(wsUrl);
      this.ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'SCENE_DELTA') {
            if (msg.lighting && this.engineMode === 'MODEL_A_SCENE') {
              this.lighting.sunDir = msg.lighting.sunDir;
            }
            if (msg.entities && msg.entities.length > 0) {
              const char = msg.entities[0];
              this.charPos = char.position;
              this.charRotY = char.rotation[1];
            }
          }
          if (msg.cursor && this.cursorManager) {
            this.engineCursorState = msg.cursor;
            this.cursorManager.setCursor(msg.cursor);
          } else if (msg.cursorState && this.cursorManager) {
            this.engineCursorState = msg.cursorState;
            this.cursorManager.setCursor(msg.cursorState);
          } else if (msg.targetType && this.cursorManager) {
            if (msg.targetType === 'MONSTER') this.engineCursorState = CursorState.ATTACK;
            else if (msg.targetType === 'NPC') this.engineCursorState = CursorState.COMMUNICATION;
            else if (msg.targetType === 'ITEM') this.engineCursorState = CursorState.LOOT;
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
      console.warn('WebSocket connection error:', e);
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
    if (this.isPaused) {
      this.isPaused = false;
      this.streamActive = true;
      this.lastFrameTime = performance.now();
      requestAnimationFrame(() => this._frameLoop());
      this._startLiveFrameStream();
    }
  }

  _frameLoop() {
    if (!this.running || this.isPaused) return;
    requestAnimationFrame(() => this._frameLoop());

    const now = performance.now();
    const dt = now - this.lastFrameTime;
    this.lastFrameTime = now;

    // Track frame metrics
    this.recentFrameTimes.push(dt);
    if (this.recentFrameTimes.length > 60) {
      this.recentFrameTimes.shift();
      const avg = this.recentFrameTimes.reduce((a, b) => a + b, 0) / this.recentFrameTimes.length;
      this.metrics.fps = Math.round(1000 / avg);
      this.metrics.frameTimeMs = avg.toFixed(1);
      const sorted = [...this.recentFrameTimes].sort((a, b) => b - a);
      const lowIndex = Math.floor(sorted.length * 0.99);
      this.metrics.low1Percent = Math.round(1000 / sorted[lowIndex]);
      this.metrics.drawCalls = this.engineMode === 'LIVE_GAME' ? 1 : 2;
      this.onMetrics(this.metrics);
    }

    this._render();
  }

  _render() {
    if (!this.backend || this.backend.disposed) return;

    // Canvas resize handling (honors graphicsQuality renderScale)
    this._syncCanvasResolution(false);
    const width = this.canvas.width;
    const height = this.canvas.height;

    if (this.engineMode === 'LIVE_GAME') {
      // 1. LIVE HOST GAME VIEWPORT: Render full-screen quad textured with authentic Aion buffer
      this.backend.beginFrame([0.02, 0.04, 0.08, 1.0]);

      if (this.quadGpuMesh && this.liveFrameTexture) {
        this.backend.drawIndexed(
          this.quadGpuMesh,
          this.identityMatrix,
          this.identityMatrix,
          this.quadLighting,
          this.liveFrameTexture
        );
      }

      this.backend.endFrame();
    } else {
      // 2. MODEL A CRYENGINE 3D SCENE: Render terrain elevation, character, and dynamic sun
      const azRad = this.azimuth * (Math.PI / 180.0);
      const elRad = this.elevation * (Math.PI / 180.0);
      const eyeX = this.target[0] + this.distance * Math.cos(elRad) * Math.sin(azRad);
      const eyeY = this.target[1] + this.distance * Math.sin(elRad);
      const eyeZ = this.target[2] + this.distance * Math.cos(elRad) * Math.cos(azRad);

      const aspect = width / Math.max(1, height);
      Mat4.perspective(this.projMatrix, 55.0 * (Math.PI / 180.0), aspect, 0.5, 600.0);
      Mat4.lookAt(this.viewMatrix, [eyeX, eyeY, eyeZ], this.target, [0, 1, 0]);
      Mat4.multiply(this.viewProjMatrix, this.projMatrix, this.viewMatrix);

      // Vibrant Atreia Sky Blue clear color
      this.backend.beginFrame([0.28, 0.48, 0.75, 1.0]);

      // Render terrain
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

      // Render character (placed directly on ground elevation at charPos)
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
