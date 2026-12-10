// frontend/js/app/SettingsTelemetryController.js
// Sheikah Settings modal persistence, live graphics/backend/mobile apply, modal drag/touchpad bindings, and telemetry HUD.

import { MobileControls } from '../ui/MobileControls.js';

export const settingsTelemetryMethods = {
  hasTouchscreenCapability() {
    return Boolean(this._touchCapabilityDetected || MobileControls.hasTouchscreenCapability());
  },

  _syncTouchscreenSectionVisibility() {
    const hasTouch = this.hasTouchscreenCapability();
    if (this.touchscreenSection) {
      if (hasTouch) {
        this.touchscreenSection.hidden = false;
        this.touchscreenSection.classList.remove('touchscreen-hidden');
        this.touchscreenSection.style.display = 'flex';
      } else {
        this.touchscreenSection.hidden = true;
        this.touchscreenSection.classList.add('touchscreen-hidden');
        this.touchscreenSection.style.display = 'none';
      }
    }
    if (this.mobilePointerGroup) {
      this.mobilePointerGroup.style.display = hasTouch ? 'flex' : 'none';
    }
    if (!hasTouch) {
      if (this.modalMobileToggle) {
        this.modalMobileToggle.checked = false;
        this.modalMobileToggle.disabled = true;
      }
      if (this.modalMobileOpacity) this.modalMobileOpacity.disabled = true;
      if (this.modalPointerToggle) {
        this.modalPointerToggle.checked = false;
        this.modalPointerToggle.disabled = true;
      }
      if (this.virtualPointerLayer) this.virtualPointerLayer.style.display = 'none';
      if (this.mobileControls) this.mobileControls.setEnabled(false);
    } else {
      if (this.modalMobileToggle) this.modalMobileToggle.disabled = false;
      if (this.modalMobileOpacity) this.modalMobileOpacity.disabled = false;
      if (this.modalPointerToggle) this.modalPointerToggle.disabled = false;
    }
  },

  _syncGraphicsModalFromProfile() {
    const snap = this.graphicsProfileManager?.getSnapshot?.();
    if (!snap) return;
    if (this.modalGraphicsSelect) {
      this.modalGraphicsSelect.value = snap.activePreset || 'HIGH';
    }
    const pct = Math.max(50, Math.min(150, Math.round(Number(snap.webSettings?.renderScale || 1.0) * 100)));
    if (this.modalRenderScale) this.modalRenderScale.value = String(pct);
    if (this.modalRenderScaleVal) this.modalRenderScaleVal.textContent = `${pct}%`;
    if (this.modalFogToggle) this.modalFogToggle.checked = snap.webSettings?.fogEnabled !== false;
  },

  _loadSavedSettings() {
    this._syncTouchscreenSectionVisibility();
    const hasTouch = this.hasTouchscreenCapability();
    const isPrimaryTouch = MobileControls.isPrimaryTouchDevice();
    try {
      const saved = JSON.parse(localStorage.getItem('aion_user_settings') || '{}');
      if (saved.graphics && this.modalGraphicsSelect) {
        this.modalGraphicsSelect.value = saved.graphics;
        if (saved.graphics !== 'CUSTOM') {
          this.graphicsProfileManager?.selectPreset?.(saved.graphics);
        }
      }
      if (saved.renderer && this.modalRendererSelect) {
        this.modalRendererSelect.value = saved.renderer;
      }
      this._syncGraphicsModalFromProfile();
      if (hasTouch) {
        const pointerEnabled = typeof saved.pointer === 'boolean' ? saved.pointer : false;
        if (this.modalPointerToggle) this.modalPointerToggle.checked = pointerEnabled;
        if (this.virtualPointerLayer) this.virtualPointerLayer.style.display = pointerEnabled ? 'block' : 'none';
        const mobileEnabled = (typeof saved.mobileControls === 'boolean' && saved.touchPreferenceExplicit === true)
          ? saved.mobileControls
          : isPrimaryTouch;
        if (this.modalMobileToggle) this.modalMobileToggle.checked = mobileEnabled;
        if (typeof saved.mobileOpacity === 'number' && this.modalMobileOpacity) {
          this.modalMobileOpacity.value = Math.round(saved.mobileOpacity * 100);
        }
      } else {
        if (this.modalMobileToggle) this.modalMobileToggle.checked = false;
        if (this.modalPointerToggle) this.modalPointerToggle.checked = false;
        if (this.virtualPointerLayer) this.virtualPointerLayer.style.display = 'none';
      }
    } catch {}
  },

  isAnyModalOpen() {
    const isVisible = (el) => el && el.style.display !== 'none' && el.style.display !== '';
    return isVisible(this.settingsModal) || isVisible(this.diagnosticModal) || isVisible(this.blockerModal);
  },

  closeAllModals() {
    if (this.settingsModal) this.settingsModal.style.display = 'none';
    if (this.diagnosticModal) this.diagnosticModal.style.display = 'none';
    this.canvas?.focus?.();
  },

  async _applySettingsLive({ persist = false, touchExplicit = false, overrides = null } = {}) {
    const hasTouch = this.hasTouchscreenCapability();
    const ov = overrides && typeof overrides === 'object' ? overrides : null;
    const graphics = ov?.graphics || (this.modalGraphicsSelect ? this.modalGraphicsSelect.value : 'HIGH');
    const renderer = ov?.renderer || (this.modalRendererSelect ? this.modalRendererSelect.value : 'AUTO');
    if (ov?.graphics && this.modalGraphicsSelect) this.modalGraphicsSelect.value = graphics;
    if (ov?.renderer && this.modalRendererSelect) this.modalRendererSelect.value = renderer;
    if (Number.isFinite(Number(ov?.renderScale)) && this.modalRenderScale) {
      const pct = Math.max(50, Math.min(150, Math.round(Number(ov.renderScale) * 100)));
      this.modalRenderScale.value = String(pct);
      if (this.modalRenderScaleVal) this.modalRenderScaleVal.textContent = `${pct}%`;
    }
    if (typeof ov?.fogEnabled === 'boolean' && this.modalFogToggle) {
      this.modalFogToggle.checked = ov.fogEnabled;
    }
    if (ov && this.scene?.soundBridge) {
      const sb = this.scene.soundBridge;
      if (Number.isFinite(Number(ov.masterVolume))) sb.masterVolume = Math.max(0, Math.min(1, Number(ov.masterVolume)));
      if (Number.isFinite(Number(ov.sfxVolume))) sb.sfxVolume = Math.max(0, Math.min(1, Number(ov.sfxVolume)));
      if (Number.isFinite(Number(ov.musicVolume))) sb.musicVolume = Math.max(0, Math.min(1, Number(ov.musicVolume)));
      if (Number.isFinite(Number(ov.envVolume))) sb.envVolume = Math.max(0, Math.min(1, Number(ov.envVolume)));
      if (Number.isFinite(Number(ov.uiVolume))) sb.uiVolume = Math.max(0, Math.min(1, Number(ov.uiVolume)));
      if (Number.isFinite(Number(ov.npcVolume))) sb.npcVolume = Math.max(0, Math.min(1, Number(ov.npcVolume)));
      if (Number.isFinite(Number(ov.sysVolume))) sb.sysVolume = Math.max(0, Math.min(1, Number(ov.sysVolume)));
      if (typeof ov.masterMuted === 'boolean') sb.muted = ov.masterMuted;
      if (typeof ov.bgmMuted === 'boolean') sb.bgmMuted = ov.bgmMuted;
      if (typeof ov.bgmLoop === 'boolean') sb.bgmLoop = ov.bgmLoop;
      if (typeof ov.bgmBattle === 'boolean') sb.bgmBattle = ov.bgmBattle;
      if (typeof ov.backgroundSound === 'boolean') sb.backgroundSound = ov.backgroundSound;
      sb._applyGainValues?.();
    }
    const pointer = (hasTouch && this.modalPointerToggle) ? Boolean(this.modalPointerToggle.checked) : false;
    const mobileControls = (hasTouch && this.modalMobileToggle) ? Boolean(this.modalMobileToggle.checked) : false;
    const mobileOpacity = this.modalMobileOpacity
      ? Math.max(0.2, Math.min(1.0, parseInt(this.modalMobileOpacity.value, 10) / 100))
      : 0.85;

    if (this.graphicsProfileManager) {
      if (graphics !== 'CUSTOM') {
        this.graphicsProfileManager.selectPreset(graphics);
      }
      const customFields = [
        'renderScale', 'fogEnabled', 'shadows', 'postProcess', 'particleDensity', 'viewDistance', 'anisotropy',
        'normalMapping', 'specularMapping', 'waterQuality', 'lodBias', 'weatherEffects', 'ambientOcclusion', 'vsync',
        'brightness', 'contrast', 'saturation', 'gamma', 'colorProfile', 'colorTemp', 'sharpness'
      ];
      let appliedOverride = false;
      if (ov) {
        for (const key of customFields) {
          if (ov[key] !== undefined && ov[key] !== null) {
            this.graphicsProfileManager.setCustomOption(key, ov[key]);
            appliedOverride = true;
          }
        }
      }
      if (!appliedOverride && graphics === 'CUSTOM') {
        if (this.modalRenderScale) {
          this.graphicsProfileManager.setCustomOption('renderScale', Number(this.modalRenderScale.value) / 100);
        }
        if (this.modalFogToggle) {
          this.graphicsProfileManager.setCustomOption('fogEnabled', Boolean(this.modalFogToggle.checked));
        }
      }
      this.graphicsProfileManager.webSettings.backend = renderer;
      this.graphicsProfileManager.applyToScene(this.scene, this.activeBackend);
      this._syncGraphicsModalFromProfile();
    } else if (this.scene && typeof this.scene.setGraphicsQuality === 'function') {
      this.scene.setGraphicsQuality(graphics);
    }

    if (renderer && renderer !== 'AUTO' && this.capabilities && this.scene && renderer !== this.activeBackendType) {
      try {
        await this._initBackend(renderer);
        await this.scene.switchBackend(this.activeBackend);
        this.graphicsProfileManager?.applyToScene?.(this.scene, this.activeBackend);
        const wasmBadge = document.getElementById('wasm-hud-backend');
        if (wasmBadge) wasmBadge.textContent = this.activeBackendType || renderer;
      } catch (err) {
        console.warn('[AionApp] Live renderer switch notice:', err?.message || err);
      }
    }

    if (this.virtualPointerLayer) {
      this.virtualPointerLayer.style.display = (hasTouch && pointer) ? 'block' : 'none';
    }
    if (this.mobileControls) {
      this.mobileControls.setEnabled(hasTouch && mobileControls);
      this.mobileControls.setOpacity(mobileOpacity);
    }

    if (persist) {
      this.graphicsProfileManager?.savePersisted?.().catch(() => {});
      try {
        const prev = JSON.parse(localStorage.getItem('aion_user_settings') || '{}');
        localStorage.setItem('aion_user_settings', JSON.stringify({
          graphics,
          renderer,
          pointer,
          mobileControls,
          mobileOpacity,
          touchPreferenceExplicit: Boolean(touchExplicit || prev.touchPreferenceExplicit)
        }));
      } catch {}
    }
  },

  _bindEvents() {
    const onFirstTouch = (e) => {
      if (e.type === 'touchstart' || e.pointerType === 'touch') {
        if (!this._touchCapabilityDetected) {
          this._touchCapabilityDetected = true;
          this._syncTouchscreenSectionVisibility();
        }
      }
    };
    window.addEventListener('touchstart', onFirstTouch, { passive: true });
    window.addEventListener('pointerdown', onFirstTouch, { passive: true });

    if (this.btnSettingsCorner) {
      this.btnSettingsCorner.addEventListener('click', (e) => {
        e.stopPropagation();
        this._syncTouchscreenSectionVisibility();
        if (this.settingsModal) this.settingsModal.style.display = 'flex';
        this.btnSettingsCorner.blur();
      });
    }

    const closeModal = (restoreSaved = false) => {
      if (restoreSaved) {
        this._loadSavedSettings();
        this._applySettingsLive({ persist: false });
      }
      if (this.settingsModal) this.settingsModal.style.display = 'none';
      this.canvas?.focus?.();
    };
    if (this.btnCloseSettings) this.btnCloseSettings.addEventListener('click', () => closeModal(false));
    if (this.btnCancelSettings) this.btnCancelSettings.addEventListener('click', () => closeModal(true));

    if (this.modalGraphicsSelect) {
      this.modalGraphicsSelect.addEventListener('change', () => {
        const val = this.modalGraphicsSelect.value;
        if (val !== 'CUSTOM') {
          this.graphicsProfileManager?.selectPreset?.(val);
          this._syncGraphicsModalFromProfile();
        }
        this._applySettingsLive({ persist: true });
      });
    }
    if (this.modalRenderScale) {
      const onScale = (persist) => {
        const pct = Math.max(50, Math.min(150, parseInt(this.modalRenderScale.value, 10) || 100));
        if (this.modalRenderScaleVal) this.modalRenderScaleVal.textContent = `${pct}%`;
        this.graphicsProfileManager?.setCustomOption?.('renderScale', pct / 100);
        if (this.modalGraphicsSelect) this.modalGraphicsSelect.value = 'CUSTOM';
        this._applySettingsLive({ persist });
      };
      this.modalRenderScale.addEventListener('input', () => onScale(false));
      this.modalRenderScale.addEventListener('change', () => onScale(true));
    }
    if (this.modalFogToggle) {
      this.modalFogToggle.addEventListener('change', () => {
        this.graphicsProfileManager?.setCustomOption?.('fogEnabled', Boolean(this.modalFogToggle.checked));
        if (this.modalGraphicsSelect) this.modalGraphicsSelect.value = 'CUSTOM';
        this._applySettingsLive({ persist: true });
      });
    }
    if (this.modalRendererSelect) {
      this.modalRendererSelect.addEventListener('change', () => this._applySettingsLive({ persist: true }));
    }
    if (this.modalMobileToggle) {
      this.modalMobileToggle.addEventListener('change', () => this._applySettingsLive({ persist: true, touchExplicit: true }));
    }
    if (this.modalMobileOpacity) {
      this.modalMobileOpacity.addEventListener('input', () => this._applySettingsLive({ persist: false }));
      this.modalMobileOpacity.addEventListener('change', () => this._applySettingsLive({ persist: true }));
    }
    if (this.modalPointerToggle) {
      this.modalPointerToggle.addEventListener('change', () => this._applySettingsLive({ persist: true, touchExplicit: true }));
    }

    if (this.settingsModalHeader && this.settingsModalWindow) {
      let isDraggingModal = false;
      let modalStartX = 0, modalStartY = 0;
      let winStartX = 0, winStartY = 0;

      this.settingsModalHeader.addEventListener('mousedown', (e) => {
        if (e.target.closest('button')) return;
        isDraggingModal = true;
        modalStartX = e.clientX;
        modalStartY = e.clientY;
        const rect = this.settingsModalWindow.getBoundingClientRect();
        winStartX = rect.left;
        winStartY = rect.top;
      });
      window.addEventListener('mousemove', (e) => {
        if (!isDraggingModal) return;
        const dx = e.clientX - modalStartX;
        const dy = e.clientY - modalStartY;
        this.settingsModalWindow.style.left = `${Math.max(10, winStartX + dx)}px`;
        this.settingsModalWindow.style.top = `${Math.max(10, winStartY + dy)}px`;
        this.settingsModalWindow.style.transform = 'none';
      });
      window.addEventListener('mouseup', () => { isDraggingModal = false; });
    }

    if (this.btnSaveSettings) {
      this.btnSaveSettings.addEventListener('click', async () => {
        await this._applySettingsLive({ persist: true, touchExplicit: this.hasTouchscreenCapability() });
        closeModal(false);
      });
    }

    if (this.btnTakeover) {
      this.btnTakeover.addEventListener('click', async () => {
        if (this.blockerModal) this.blockerModal.style.display = 'none';
        if (this.loadingScreen) {
          this.loadingScreen.style.display = 'flex';
          this.loadingScreen.classList.remove('fading');
        }
        this._setProgress(25, 'ASSUMINDO SESSÃO EXCLUSIVA...');
        const result = await this.session.forceTakeover();
        if (result.ok) this.start();
      });
    }

    if (this.btnDiagContinue) {
      this.btnDiagContinue.addEventListener('click', () => {
        if (this.diagnosticModal) this.diagnosticModal.style.display = 'none';
        this._continueStartup();
      });
    }

    if (this.virtualTouchpad && this.virtualCursor) {
      let curX = window.innerWidth / 2;
      let curY = window.innerHeight / 2;
      let touchMoved = false;

      this.virtualTouchpad.addEventListener('touchstart', (e) => {
        e.stopPropagation();
        touchMoved = false;
      }, { passive: false });

      this.virtualTouchpad.addEventListener('touchmove', (e) => {
        e.stopPropagation();
        e.preventDefault();
        touchMoved = true;
        if (e.touches.length > 0) {
          const t = e.touches[0];
          const rect = this.virtualTouchpad.getBoundingClientRect();
          const dx = (t.clientX - (rect.left + rect.width / 2)) * 0.15;
          const dy = (t.clientY - (rect.top + rect.height / 2)) * 0.15;

          curX = Math.max(0, Math.min(window.innerWidth, curX + dx));
          curY = Math.max(0, Math.min(window.innerHeight, curY + dy));

          this.virtualCursor.style.left = `${curX}px`;
          this.virtualCursor.style.top = `${curY}px`;

          if (this.scene) {
            this.scene._dispatchInputToHost({
              type: 'mousemove',
              normX: curX / window.innerWidth,
              normY: curY / window.innerHeight,
              timestamp: Date.now()
            });
          }
        }
      }, { passive: false });

      this.virtualTouchpad.addEventListener('touchend', (e) => {
        e.stopPropagation();
        if (!touchMoved && this.scene) {
          const normX = curX / window.innerWidth;
          const normY = curY / window.innerHeight;
          const now = Date.now();
          this.scene._dispatchInputToHost({ type: 'mousedown', button: 0, buttons: 1, normX, normY, timestamp: now }, e);
          this.scene._dispatchInputToHost({ type: 'mouseup', button: 0, buttons: 0, normX, normY, timestamp: now }, e);
        }
      }, { passive: false });
    }
  },

  _bindTelemetryHotkeys() {
    if (typeof window === 'undefined' || this._telemetryKeysBound) return;
    this._telemetryKeysBound = true;
    const overlay = document.getElementById('webport-telemetry-overlay');
    const toggleBtn = document.getElementById('btn-toggle-freecam');
    const refreshFreeCamBtn = () => {
      if (toggleBtn) {
        toggleBtn.textContent = this.scene?.freeCameraEnabled ? 'Free Cam: ON (F4)' : 'Free Cam: OFF (F4)';
      }
    };
    if (toggleBtn) {
      toggleBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.scene?.toggleFreeCamera?.();
        refreshFreeCamBtn();
      });
    }
    window.addEventListener('keydown', (ev) => {
      const activeTag = (document.activeElement?.tagName || '').toUpperCase();
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;
      if (ev.code === 'F3' && overlay) {
        ev.preventDefault();
        overlay.style.display = (overlay.style.display === 'none' || !overlay.style.display) ? 'block' : 'none';
        refreshFreeCamBtn();
      } else if (ev.code === 'F4' && this.scene) {
        ev.preventDefault();
        this.scene.toggleFreeCamera();
        refreshFreeCamBtn();
      }
    });
  },

  _updateTelemetryHud(metrics) {
    if (!metrics) return;
    const setEl = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(val);
    };
    const legacyPanel = typeof document !== 'undefined' ? document.getElementById('sheikah-telemetry-panel') : null;
    const p95Text = Number.isFinite(Number(metrics.p95FrameTimeMs)) ? Number(metrics.p95FrameTimeMs).toFixed(2) : '-';
    const p99Text = Number.isFinite(Number(metrics.p99FrameTimeMs)) ? Number(metrics.p99FrameTimeMs).toFixed(2) : '-';
    const cpuMsText = Number.isFinite(Number(metrics.cpuFrameTimeMs)) ? `${Number(metrics.cpuFrameTimeMs).toFixed(2)} ms` : '-';
    const gpuMsText = (metrics.gpuFrameTimeMs !== null && metrics.gpuFrameTimeMs !== undefined && Number.isFinite(Number(metrics.gpuFrameTimeMs)))
      ? `${Number(metrics.gpuFrameTimeMs).toFixed(2)} ms`
      : 'N/A';
    const triCount = Number(metrics.triangles || 0);
    const triLabel = triCount >= 1000000 ? `${(triCount / 1000000).toFixed(2)}M` : (triCount >= 1000 ? `${(triCount / 1000).toFixed(1)}k` : String(triCount));
    const resTex = Number(metrics.residentTextures ?? metrics.gpuStats?.activeTextures ?? 0);
    const preStats = metrics.preloadStats || this.preloadManager?.getStats?.() || null;
    const pendCount = Number(metrics.pendingAssets || 0) + Number(preStats?.queued || 0) + Number(preStats?.inFlight || 0);
    const zoneMs = Number.isFinite(Number(metrics.zoneLoadTimeMs)) ? `${Math.round(Number(metrics.zoneLoadTimeMs))} ms` : '-';
    if (legacyPanel && legacyPanel.style.display !== 'none' && !legacyPanel.classList.contains('hidden')) {
      setEl('telemetry-fps', metrics.fps ?? 0);
      setEl('telemetry-low1', metrics.low1PercentFps ?? metrics.low1Percent ?? 0);
      setEl('telemetry-frametime', `${metrics.avgFrameTimeMs ?? metrics.frameTimeMs ?? 0} ms`);
      setEl('telemetry-p95-p99', `${p95Text} / ${p99Text} ms`);
      setEl('telemetry-cpu-gpu', `${cpuMsText} / ${gpuMsText}`);
      setEl('telemetry-draws-tris', `${metrics.drawCalls ?? 0} / ${triLabel}`);
      const inLat = metrics.inputLatency?.inputToActionLatencyMs ?? 0;
      const inQueue = metrics.inputLatency?.inputQueueDepth ?? 0;
      setEl('telemetry-input-latency', `${inLat} ms`);
      setEl('telemetry-input-queue', inQueue);
      setEl('telemetry-memory', `${metrics.memoryUsageMb ?? 0} / ${metrics.vramMb ?? 0} MB`);
      setEl('telemetry-assets', `${resTex} tex / ${pendCount} pend`);
      setEl('telemetry-zone-load', zoneMs);
      setEl('telemetry-dropped', metrics.droppedFrames ?? 0);
    }

    const wpOverlay = typeof document !== 'undefined' ? document.getElementById('webport-telemetry-overlay') : null;
    if (wpOverlay && wpOverlay.style.display !== 'none') {
      setEl('wp-tel-backend', metrics.backendType || this.activeBackendType || 'WebGPU');
      const prof = metrics.graphicsProfile || this.graphicsProfileManager?.getSnapshot?.() || {};
      const rScale = Number(prof.renderScale ?? this.scene?.renderScale ?? 1.0);
      setEl('wp-tel-profile', `${prof.activePreset || this.scene?.graphicsQuality || 'HIGH'} (${rScale.toFixed(2)}x)`);
      setEl('wp-tel-fps', `${metrics.fps ?? 0} FPS (${metrics.avgFrameTimeMs ?? 0} ms)`);
      setEl('wp-tel-p95', `${p95Text} / ${p99Text} ms`);
      setEl('wp-tel-cpu-gpu', `${cpuMsText} / ${gpuMsText}`);
      setEl('wp-tel-draws', `${metrics.drawCalls ?? 0} (${metrics.instancedBatches ?? 0} inst) / ${triLabel} tris`);
      setEl('wp-tel-chunks', `${metrics.activeChunks ?? 0} chunks / ${metrics.loadedTerrainTiles ?? 0} tiles`);
      const preText = preStats ? ` | pre:${preStats.completed}/${preStats.inFlight}f/${preStats.queued}q` : '';
      setEl('wp-tel-assets', `${resTex} tex / ${pendCount} pend${preText}`);
      setEl('wp-tel-zone-load', zoneMs);
      setEl('wp-tel-culling', `Vis:${Math.max(0, metrics.renderedInstances ?? 0)} | Culled Frust:${Math.max(0, metrics.frustumCulled ?? 0)} HiZ:${Math.max(0, metrics.occlusionCulled ?? 0)} LOD:${Math.max(0, metrics.lodCulled ?? 0)}`);

      const wm = metrics.wasmMemory || this.wasmClient?.getMemoryDiagnostics?.() || {};
      const toMb = (b) => ((Number(b) || 0) / (1024 * 1024)).toFixed(1);
      setEl('wp-tel-wasm-mem', `${toMb(wm.wasmHeapUsedBytes)} / ${toMb(wm.wasmCommittedBytes)} / ${Math.round((wm.wasmMaxBytes || 2147483648) / (1024 * 1024))} MB`);

      const gs = metrics.gpuStats || this.activeBackend?.getResourceStats?.() || {};
      const vramMb = toMb(gs.totalVramBytes || ((metrics.vramMb || 0) * 1024 * 1024));
      setEl('wp-tel-vram', `${metrics.memoryUsageMb ?? 0} MB JS / ${vramMb} MB GPU (${gs.activeBuffers || 0}B/${gs.activeTextures || 0}T)`);

      setEl('wp-tel-pak-cache', `${toMb(wm.pakCacheBytes)} / ${toMb(wm.pakCacheBudgetBytes || 134217728)} MB (${wm.pakCachedEntries || 0} ent, ev:${wm.pakEvictedTotal || 0})`);

      const sh = gs.shaderStats || this.activeBackend?.shaderVariantManager?.getStats?.() || {};
      setEl('wp-tel-shaders', `${sh.activeVariants || 0} vars / ${sh.basePipelinesCompiled || 0} pipes (sc:${sh.shaderCacheVersion || '-'})`);

      const localInMs = Number(metrics.inputLatency?.localInputLatencyMs ?? metrics.inputLatency?.inputToActionLatencyMs ?? 0).toFixed(2);
      const rttMs = this.protocolClient?.lastRttMs ?? metrics.inputLatency?.networkRttMs;
      const rttText = Number.isFinite(Number(rttMs)) ? `${Math.round(Number(rttMs))} ms` : '- ms';
      setEl('wp-tel-input', `${localInMs} ms local / ${rttText}`);

      const wpPos = metrics.worldPos || [0, 0, 0];
      setEl('wp-tel-coords', `${wpPos[0]}, ${wpPos[1]}, ${wpPos[2]}`);
    }
  }
};
