// frontend/js/scene/subsystems/SceneInputController.js
// Keyboard/mouse/orbit input capture, focus loss/gain, latency telemetry & world click dispatch.

import { CursorState } from '../../ui/CursorManager.js';

export const sceneInputMethods = {
  hasInputFocus() {
    if (!this.hasWindowFocus) return false;
    if (typeof document !== 'undefined') {
      if (document.hidden) return false;
      if (typeof document.hasFocus === 'function' && !document.hasFocus()) return false;
    }
    return true;
  },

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
  },

  /**
   * Restores input capture seamlessly when window/tab regains focus without page reload (Requirement 3).
   */
  _handleFocusGain() {
    if (typeof document !== 'undefined' && document.hidden) return;
    this.hasWindowFocus = true;
  },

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
  },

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
  },

  _getCachedCanvasRect() {
    if (this._cachedCanvasRect && this._cachedCanvasRect.width > 0 && this._cachedCanvasRect.height > 0) {
      return this._cachedCanvasRect;
    }
    return this._refreshCanvasRect();
  },

  getInputLatencyReport() {
    return {
      ...this.inputTelemetry,
      inputQueueDepth: this.inputQueueDepth,
      hasWindowFocus: this.hasInputFocus(),
      activeKeysCount: this.activeKeys.size,
      activeButtonsCount: this.activeButtons.size
    };
  },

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
  },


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
  },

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
  },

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
        // Release any held movement keys cleanly on fullscreen exit to avoid stuck input
        this.activeKeys.clear();
        this.activeButtons.clear();
        if (this.wasmClient && typeof this.wasmClient.setInputState === 'function') {
          try { this.wasmClient.setInputState(0, 0, 0, 0, 0); } catch {}
        }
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

    const isOverCustomizerPanel = (e) => {
      const el = e?.target;
      if (!el || el === this.canvas) return false;
      if (typeof el.closest === 'function') {
        return Boolean(el.closest('#settings-modal, #diagnostic-modal, #blocker-modal, #cry-ui-custom_menu, #cry-ui-preset, #cry-ui-voice_preset, #corner-controls-bar, button, input, select, textarea, .cry-hsv-picker, .cry-body-preset-grid, .cry-ui-preset-thumb, .cry-ui-msgbox'));
      }
      return false;
    };

    window.addEventListener('mousedown', (e) => {
      if (!this._customCameraPair || e.button !== 0) return;
      if (isOverCustomizerPanel(e)) return;
      this._customSpinning = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    });

    window.addEventListener('wheel', (e) => {
      if (this._customCameraPair) {
        if (isOverCustomizerPanel(e)) return;
        e.preventDefault();
        const step = e.deltaY < 0 ? 0.25 : -0.25;
        this.applyCustomZoom?.((this._customCameraPair.zoomT || 0) + step, 0.22);
        return;
      }
      if (!this.hasInputFocus() || this._isWasmCameraLocked()) return;
      const el = e?.target;
      if (el && el !== this.canvas && typeof el.closest === 'function') {
        if (el.closest('#settings-modal, #diagnostic-modal, #blocker-modal, .cry-pak-dialog, .cry-ui-chat-host, .cry-ui-chat-log, .cry-ui-msgbox, .cry-ui-dialog-layer, .cry-ui-create-layer, textarea, select')) {
          return;
        }
      }
      e.preventDefault();
      this.wasmClient?.feedMouseWheel?.(e.deltaY);
      const stepDist = Math.sign(e.deltaY) * Math.min(2.2, Math.max(0.55, Math.abs(e.deltaY) * 0.011));
      const baseDist = Number(this._targetDistance ?? this.distance) || Number(this.nativeThirdPersonRange) || 5.95;
      this._targetDistance = Math.max(1.8, Math.min(28.0, baseDist + stepDist));
      if (!Number.isFinite(this.distance)) this.distance = this._targetDistance;
      this._recordInputLatency(e);
    }, { passive: false });

    // Immediate, unthrottled MouseDown handler
    this.canvas.addEventListener('mousedown', (e) => {
      if (!this.hasInputFocus() || this._isWasmCameraLocked()) return;
      if (this.isEventOverUIElement(e)) return;
      if (e.button === 1) {
        e.preventDefault();
        this.autoRun = !this.autoRun;
        this.moveDestination = null;
        return;
      }

      this.isDragging = true;
      this.dragButton = e.button;
      if (this.activeButtons.size === 0) {
        this.dragMovedDistance = 0;
        this._bothMouseChordActive = false;
      }
      this.mouseDownX = e.clientX;
      this.mouseDownY = e.clientY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.activeButtons.add(e.button);
      if (this.activeButtons.has(0) && this.activeButtons.has(2)) {
        this._bothMouseChordActive = true;
        this.dragMovedDistance = Math.max(this.dragMovedDistance, 20);
      }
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
      if (this._customSpinning) {
        const dx = e.clientX - (this.lastMouseX || e.clientX);
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        this.charRotY = (this.charRotY || 0) + dx * 0.014;
        return;
      }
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

      // Native Aion camera orbit: RMB steers camera & character; LMB (>5px) free-orbits camera without spinning character
      const isBothDown = this.activeButtons.has(0) && this.activeButtons.has(2);
      const isRightSteer = this.activeButtons.has(2) || this.dragButton === 2;
      if (isRightSteer || isBothDown || this.dragMovedDistance > 5) {
        const rotRatio = Number.isFinite(Number(this.camRotRatio)) ? Number(this.camRotRatio) : 0.22;
        const sensYaw = rotRatio * 1.48;
        const sensPitch = rotRatio * 1.15;
        const deltaAz = -dx * sensYaw;
        const deltaEl = dy * sensPitch;
        this.azimuth = (((this.azimuth + deltaAz) % 360.0) + 360.0) % 360.0;
        this.elevation = Math.max(-12.0, Math.min(82.0, this.elevation + deltaEl));
        this._isLmbFreeLooking = !isRightSteer && !isBothDown && this.activeButtons.has(0);
        if (this._isLmbFreeLooking) this._hadLmbFreeLook = true;
        if ((isRightSteer || isBothDown) && !this._wasmLockedStatePose) {
          this._hadLmbFreeLook = false;
          this.charRotY = (this.azimuth * (Math.PI / 180.0)) + Math.PI;
        }
        this.wasmClient?.feedMouseMove?.(dx, dy, e.clientX, e.clientY);

        this._pendingOrbitDeltaAzimuth = (this._pendingOrbitDeltaAzimuth || 0) + deltaAz;
        this._pendingOrbitDeltaElevation = (this._pendingOrbitDeltaElevation || 0) + deltaEl;
        this._dispatchCoalescedOrbit(e);
      }
    });

    // Immediate MouseUp & 3D World Ground Click-to-Move handler (Requirement 2)
    window.addEventListener('mouseup', (e) => {
      if (this._customSpinning) {
        this._customSpinning = false;
        return;
      }
      if (!this.hasInputFocus() || this._isWasmCameraLocked()) return;

      const wasDragging = this.isDragging;
      const wasBothChord = Boolean(this._bothMouseChordActive);
      const wasRightDrag = (this.isDragging && this.dragButton === 2) || e.button === 2;
      const totalDragDist = this.dragMovedDistance;
      this.activeButtons.delete(e.button);
      this.isDragging = this.activeButtons.size > 0;
      if (this.isDragging) {
        this.dragButton = this.activeButtons.has(2) ? 2 : 0;
      } else {
        this._bothMouseChordActive = false;
        this._isLmbFreeLooking = false;
      }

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

      // Native 3D World Ground Click & Entity Selection when left-clicking without camera drag or LMB+RMB chord
      if (wasDragging && !wasBothChord && e.button === 0 && totalDragDist <= 6 && !this.isEventOverUIElement(e)) {
        this.handleWorldClick(e.clientX, e.clientY, e);
      } else if (wasDragging && !wasBothChord && e.button === 2 && totalDragDist <= 5 && !this.isEventOverUIElement(e)) {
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
        return;
      }
      // Fallback: if player already has an NPC targeted and double-clicks nearby, open its 0x81 dialog reliably
      const curTargetId = Number(this.selectedTargetObjectId || this.selectedEntity?.objectId || 0);
      if (curTargetId > 0 && curTargetId !== Number(this.localPlayerObjectId || 0) && typeof this.onWorldEntityInteract === 'function') {
        const snap = this._remoteSnapshotState?.get?.(curTargetId) || null;
        this.onWorldEntityInteract({
          hit: true,
          category: 'npc',
          entityId: curTargetId,
          entity: this.selectedEntity || { objectId: curTargetId, isNpc: true, hpPercent: snap?.hpPct }
        });
      }
    });

    const isGameKeyboardTarget = () => {
      if (!this.hasInputFocus()) return false;
      const appRef = window.aionApp || window.app;
      if (appRef?.isAnyModalOpen?.() || appRef?.isAfk) return false;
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

      if (e.altKey || (e.ctrlKey && ['KeyR', 'KeyW', 'KeyT', 'KeyN'].includes(e.code))) {
        return;
      }

      if (e.code === 'F11') {
        e.preventDefault();
        (window.aionApp || window.app)?.toggleFullscreen?.();
        return;
      }

      if (e.code === 'Escape') {
        const appRef = window.aionApp || window.app;
        if (appRef?.isAnyModalOpen?.()) {
          appRef.closeAllModals();
          e.stopImmediatePropagation?.();
          return;
        }
      }

      if (!isGameKeyboardTarget()) return;

      this.activeKeys.add(e.code || e.key);
      // Keyboard WASD/QE movement overrides click-to-move destination and cancels autoRun on W/S
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        this.moveDestination = null;
        if (['KeyW', 'KeyS', 'ArrowUp', 'ArrowDown'].includes(e.code)) this.autoRun = false;
        this.onManualMovementCancelCombat?.();
      }

      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10'].includes(e.code)) {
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
        // KeyL is reserved for Aion Classic 5.0 Alliance dialog (force_dialog.xml); use F8 for optional pointer lock.
        if (e.code === 'F8' && typeof this.canvas.requestPointerLock === 'function') {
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
  },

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
    } else if (!hit.entity && hit.category === 'ground' && Array.isArray(hit.point) && !this._isWasmCameraLocked?.()) {
      const gx = Number(hit.point[0]);
      const gy = Number(hit.point[1]);
      const gz = Number(hit.point[2]);
      if (Number.isFinite(gx) && Number.isFinite(gy) && Number.isFinite(gz)) {
        this.moveDestination = [gx, gy, gz];
        this.wasmAutoRotate = false;
        if (this.backend && this.backend.type !== 'Headless') {
          try {
            this.decalManager?.upsertDecal?.('move_target', {
              x: gx,
              y: gy,
              z: gz,
              radius: 0.72,
              variant: 'aoe',
              colorRgb: [120, 232, 160],
              spinRadPerSec: 1.8,
              sampleHeight: (x, z) => this._sampleWalkableGroundY?.(x, z, gy) ?? gy
            });
          } catch {}
        }
      }
    }

    // Update authentic Aion cursor state
    this.cursorManager?.updateFromWorldContext(hit, false);

    return hit;
  },

  /**
   * Rebuilds the local player's skinned equipment slots and weapon/wing attachments
   * when SM_UPDATE_PLAYER_APPEARANCE or inventory equip state changes in world.
   */

  _bindWasmOrbitControls() {
    if (!this.canvas) return;
    if (this._wasmOrbitAbort) {
      try { this._wasmOrbitAbort.abort(); } catch {}
      this._wasmOrbitAbort = null;
      this._wasmControlsBound = false;
    }
    if (this._wasmControlsBound) return;
    this._wasmControlsBound = true;
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    this._wasmOrbitAbort = ctrl;
    const sigOpt = ctrl ? { signal: ctrl.signal } : undefined;
    const wheelOpt = ctrl ? { passive: false, signal: ctrl.signal } : { passive: false };
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let downX = 0;
    let downY = 0;
    let movedPx = 0;

    this.canvas.addEventListener('mousedown', (e) => {
      if (this.engineMode !== 'WASM_CRYENGINE' || this._isWasmCameraLocked()) return;
      this.wasmAutoRotate = false;
      this.wasmClient?.feedMouseButton?.(e.button, true, (e.ctrlKey ? 1 : 0) | (e.shiftKey ? 16 : 0));
    }, sigOpt);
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
        this.azimuth = (((this.azimuth - dx * 0.35) % 360.0) + 360.0) % 360.0;
        this.elevation = Math.max(-25.0, Math.min(82.0, this.elevation + dy * 0.25));
      }
    }, sigOpt);
    window.addEventListener('mouseup', (e) => {
      this.wasmClient?.feedMouseButton?.(e.button, false, 0);
    }, sigOpt);
  }

};
