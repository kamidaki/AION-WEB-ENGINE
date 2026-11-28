// public/js/app.js
// AION WEB PORT — AION WEB ENGINE Web Client Orchestrator
// Coordinates Loading Screen, Hardware RAL, Single-Session Lock, Zelda BOTW Sheikah Settings Modal,
// Standalone Naked Corner HUD Icons, CryEngine XML UI (UI_Login.xml), WebSocket Auth & Mobile Controls.

import { detectCapabilities, BackendType } from './ral/RAL.js';
import { WebGPUBackend } from './ral/WebGPUBackend.js';
import { WebGL2Backend } from './ral/WebGL2Backend.js';
import { ClientSession } from './security/ClientSession.js';
import { AssetCache } from './storage/AssetCache.js';
import { AionScene } from './scene/AionScene.js?v=etapa8';
import { installClientProtection } from './security/ClientProtection.js';
import { ConnectionMonitor } from './net/ConnectionMonitor.js';
import { MobileControls } from './ui/MobileControls.js';
import { CryEngineWasmClient } from './wasm/CryEngineWasmClient.js?v=etapa8';
import { AionProtocolClient } from './net/AionProtocolClient.js?v=etapa8';
import { CryUiRenderer } from './ui/CryUiRenderer.js?v=etapa8';
import { resolveEngineProfile } from './profiles/EngineProfileRegistry.js';
import { WorldStreamingManager } from './scene/WorldStreamingManager.js?v=phase8';
import { GraphicsProfileManager } from './config/GraphicsProfileManager.js';
import { LoadingScreenManager } from './ui/LoadingScreenManager.js';
import { AnimState } from './scene/AnimationController.js';

class AionApp {
  constructor() {
    installClientProtection();
    this.canvas = document.getElementById('game-canvas');
    this.capabilities = null;
    this.activeBackend = null;
    this.activeBackendType = null;
    this.session = null;
    this.scene = null;
    this.assets = null;
    this.mobileControls = null;
    this.wasmClient = null;
    this.wasmSceneState = null;

    // Minimal Loading Screen DOM Elements (Requirement 1)
    this.loadingScreen = document.getElementById('loading-screen');
    this.loadingStatusText = document.getElementById('loading-status-text');
    this.loadingProgressBar = document.getElementById('loading-progress-bar');
    this.loadingScreenManager = new LoadingScreenManager({
      loadingScreenEl: this.loadingScreen,
      statusEl: this.loadingStatusText,
      progressBarEl: this.loadingProgressBar
    });

    // Standalone Naked Corner Controls HUD (Requirement 1.1 & 1.4)
    this.btnSettingsCorner = document.getElementById('btn-settings-corner');
    this.btnFullscreen = document.getElementById('btn-fullscreen-toggle');
    this.iconFullscreenEnter = document.getElementById('icon-fullscreen-enter');
    this.iconFullscreenExit = document.getElementById('icon-fullscreen-exit');

    // Sheikah Slate Settings Modal (Requirement 3 & 8)
    this.settingsModal = document.getElementById('settings-modal');
    this.settingsModalWindow = document.getElementById('settings-modal-window');
    this.settingsModalHeader = document.getElementById('settings-modal-header');
    this.btnCloseSettings = document.getElementById('btn-close-settings');
    this.btnCancelSettings = document.getElementById('btn-cancel-settings');
    this.btnSaveSettings = document.getElementById('btn-save-settings');
    this.modalGraphicsSelect = document.getElementById('modal-graphics-select');
    this.modalRenderScale = document.getElementById('modal-render-scale');
    this.modalRenderScaleVal = document.getElementById('modal-render-scale-val');
    this.modalFogToggle = document.getElementById('modal-fog-toggle');
    this.modalRendererSelect = document.getElementById('modal-renderer-select');
    this.graphicsProfileManager = new GraphicsProfileManager();
    this.touchscreenSection = document.getElementById('sheikah-touchscreen-section');
    this.modalMobileToggle = document.getElementById('modal-mobile-toggle');
    this.modalMobileOpacity = document.getElementById('modal-mobile-opacity');
    this.mobilePointerGroup = document.getElementById('mobile-pointer-group');
    this.modalPointerToggle = document.getElementById('modal-pointer-toggle');

    // Mobile Orientation & Virtual Pointer Elements (Requirement 4 & 9)
    this.orientationOverlay = document.getElementById('mobile-orientation-overlay');
    this.virtualPointerLayer = document.getElementById('virtual-pointer-layer');
    this.virtualCursor = document.getElementById('virtual-cursor');
    this.virtualTouchpad = document.getElementById('virtual-touchpad');

    // Single-Session Blocker Alert
    this.blockerModal = document.getElementById('blocker-modal');
    this.btnTakeover = document.getElementById('btn-takeover');

    // System Compatibility & Diagnostic Recommendations Modal (Requirement 13/14)
    this.diagnosticModal = document.getElementById('diagnostic-modal');
    this.diagnosticItems = document.getElementById('diagnostic-items');
    this.btnDiagContinue = document.getElementById('btn-diag-continue');

    // AFK Inactivity & Power-Saving IDLE System (Requirement 12)
    this.afkOverlay = document.getElementById('afk-idle-overlay');
    this.afkTimeoutMs = 30000;
    this.afkOverlayOpacity = 0.80;
    this.afkEnabled = true;
    this.afkTimer = null;
    this.isAfk = false;

    // Audio Governance (Requirement 7.2 & Phase 4 AFK Audio)
    this.audioElements = new Set();
    this.audioContexts = new Set();
    this.mediaSavedStates = new WeakMap();
    this.audioMutedByFocus = false;
    this._lastHostAudioMuted = false;
    this._touchCapabilityDetected = MobileControls.hasTouchscreenCapability();

    // Connection Monitor & Auto-Reconnect
    this.connectionMonitor = new ConnectionMonitor({
      statusEndpoint: '/api/status',
      onDisconnect: (reason) => {
        console.warn('[AionApp] Disconnect hook triggered:', reason);
      },
      onReconnectSuccess: async () => {
        console.log('[AionApp] Connection restored. Resuming session and scene.');
        if (this.session && this.session.sessionId) {
          try {
            await this.session.heartbeat();
          } catch {}
        }
        if (this.scene) {
          this.scene.resumeRendering();
        }
      }
    });

    this._loadSavedSettings();
    window.aionApp = this;
    this._startupInitiated = false;
    this._startupInProgress = false;
    this._startupCompleted = false;
    this._audioHardwareProbed = false;
    this._bindEvents();
    this._initFullscreenControls();
    this._initMobileOrientation();
    this._initAfkSystem();
    this._initAudioGovernance();
  }

  hasTouchscreenCapability() {
    return Boolean(this._touchCapabilityDetected || MobileControls.hasTouchscreenCapability());
  }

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
      if (this.modalMobileOpacity) {
        this.modalMobileOpacity.disabled = true;
      }
      if (this.modalPointerToggle) {
        this.modalPointerToggle.checked = false;
        this.modalPointerToggle.disabled = true;
      }
      if (this.virtualPointerLayer) {
        this.virtualPointerLayer.style.display = 'none';
      }
      if (this.mobileControls) {
        this.mobileControls.setEnabled(false);
      }
    } else {
      if (this.modalMobileToggle) this.modalMobileToggle.disabled = false;
      if (this.modalMobileOpacity) this.modalMobileOpacity.disabled = false;
      if (this.modalPointerToggle) this.modalPointerToggle.disabled = false;
    }
  }

  _syncGraphicsModalFromProfile() {
    const snap = this.graphicsProfileManager?.getSnapshot?.();
    if (!snap) return;
    if (this.modalGraphicsSelect) {
      this.modalGraphicsSelect.value = snap.activePreset || 'HIGH';
    }
    const pct = Math.max(50, Math.min(150, Math.round(Number(snap.webSettings?.renderScale || 1.0) * 100)));
    if (this.modalRenderScale) {
      this.modalRenderScale.value = String(pct);
    }
    if (this.modalRenderScaleVal) {
      this.modalRenderScaleVal.textContent = `${pct}%`;
    }
    if (this.modalFogToggle) {
      this.modalFogToggle.checked = snap.webSettings?.fogEnabled !== false;
    }
  }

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
        if (this.modalPointerToggle) {
          this.modalPointerToggle.checked = pointerEnabled;
        }
        if (this.virtualPointerLayer) {
          this.virtualPointerLayer.style.display = pointerEnabled ? 'block' : 'none';
        }
        const mobileEnabled = (typeof saved.mobileControls === 'boolean' && saved.touchPreferenceExplicit === true)
          ? saved.mobileControls
          : isPrimaryTouch;
        if (this.modalMobileToggle) {
          this.modalMobileToggle.checked = mobileEnabled;
        }
        if (typeof saved.mobileOpacity === 'number' && this.modalMobileOpacity) {
          this.modalMobileOpacity.value = Math.round(saved.mobileOpacity * 100);
        }
      } else {
        if (this.modalMobileToggle) this.modalMobileToggle.checked = false;
        if (this.modalPointerToggle) this.modalPointerToggle.checked = false;
        if (this.virtualPointerLayer) this.virtualPointerLayer.style.display = 'none';
      }
    } catch {}
  }

  isFullscreen() {
    if (this._isFullscreenTransitioning) return true;
    if (typeof document === 'undefined') return false;
    return Boolean(
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.mozFullScreenElement ||
      document.msFullscreenElement ||
      (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(display-mode: fullscreen)').matches) ||
      (typeof window !== 'undefined' && typeof screen !== 'undefined' && Math.abs(window.innerHeight - screen.height) <= 4 && Math.abs(window.innerWidth - screen.width) <= 4)
    );
  }

  _initFullscreenControls() {
    const updateFullscreenVisibility = () => {
      const isMobile = MobileControls.isPrimaryTouchDevice() ||
        MobileControls.hasTouchscreenCapability() ||
        (typeof window !== 'undefined' && (
          window.matchMedia('(pointer: coarse)').matches ||
          window.matchMedia('(hover: none)').matches ||
          window.matchMedia('(max-width: 1024px)').matches ||
          window.matchMedia('(max-height: 550px)').matches ||
          ('ontouchstart' in window && Math.min(window.innerWidth, window.innerHeight) <= 768)
        ));
      if (this.btnFullscreen) {
        if (isMobile) {
          this.btnFullscreen.style.setProperty('display', 'none', 'important');
          this.btnFullscreen.style.setProperty('visibility', 'hidden', 'important');
          this.btnFullscreen.style.setProperty('pointer-events', 'none', 'important');
        } else {
          this.btnFullscreen.style.removeProperty('display');
          this.btnFullscreen.style.removeProperty('visibility');
          this.btnFullscreen.style.removeProperty('pointer-events');
        }
      }
    };

    const updateFullscreenIcons = () => {
      updateFullscreenVisibility();
      const isFs = this.isFullscreen();
      if (this.iconFullscreenEnter && this.iconFullscreenExit) {
        this.iconFullscreenEnter.style.display = isFs ? 'none' : 'block';
        this.iconFullscreenExit.style.display = isFs ? 'block' : 'none';
      }
      if (this.btnFullscreen) {
        this.btnFullscreen.title = isFs ? 'Sair da Tela Cheia' : 'Entrar em Tela Cheia';
      }
    };

    const handleFullscreenState = () => {
      this._isFullscreenTransitioning = true;
      if (this._fullscreenTransitionTimer) clearTimeout(this._fullscreenTransitionTimer);
      this._fullscreenTransitionTimer = setTimeout(() => {
        this._isFullscreenTransitioning = false;
      }, 1500);

      updateFullscreenIcons();

      // Guard: entering or exiting fullscreen must NEVER mute or suspend audio
      this.audioMutedByFocus = false;
      this._syncHostAudioMute(false);
      this.resumeAudio();

      if (this.scene) {
        this.scene.hasWindowFocus = true;
        this.scene.resumeRendering();
      }
    };

    if (this.btnFullscreen) {
      this.btnFullscreen.addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggleFullscreen();
        this.btnFullscreen.blur();
        this.canvas?.focus?.();
      });
    }

    document.addEventListener('fullscreenchange', handleFullscreenState);
    document.addEventListener('webkitfullscreenchange', handleFullscreenState);
    document.addEventListener('mozfullscreenchange', handleFullscreenState);
    window.addEventListener('aion-fullscreen-change', handleFullscreenState);
    window.addEventListener('resize', updateFullscreenVisibility, { passive: true });
    window.addEventListener('orientationchange', updateFullscreenVisibility, { passive: true });
    updateFullscreenIcons();
  }

  toggleFullscreen() {
    const isFs = this.isFullscreen();
    this._isFullscreenTransitioning = true;
    if (this._fullscreenTransitionTimer) clearTimeout(this._fullscreenTransitionTimer);
    this._fullscreenTransitionTimer = setTimeout(() => {
      this._isFullscreenTransitioning = false;
    }, 1500);

    const target = document.getElementById('app-container') || document.documentElement;
    if (!isFs) {
      if (target.requestFullscreen) {
        target.requestFullscreen({ navigationUI: 'hide' }).catch(() => {
          target.requestFullscreen().catch(() => {
            document.documentElement.requestFullscreen?.().catch(() => {});
          });
        });
      } else if (target.webkitRequestFullscreen) {
        target.webkitRequestFullscreen();
      } else if (target.mozRequestFullScreen) {
        target.mozRequestFullScreen();
      }
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      } else if (document.webkitExitFullscreen) {
        document.webkitExitFullscreen();
      } else if (document.mozCancelFullScreen) {
        document.mozCancelFullScreen();
      }
    }
  }

  isAnyModalOpen() {
    const isVisible = (el) => el && el.style.display !== 'none' && el.style.display !== '';
    return isVisible(this.settingsModal) || isVisible(this.diagnosticModal) || isVisible(this.blockerModal);
  }

  closeAllModals() {
    if (this.settingsModal) this.settingsModal.style.display = 'none';
    if (this.diagnosticModal) this.diagnosticModal.style.display = 'none';
    this.canvas?.focus?.();
  }

  _syncHostAudioMute(shouldMute) {
    const sid = this.session?.sessionId || null;
    if (!sid) return;
    const muteFlag = Boolean(shouldMute);
    if (this._lastHostAudioMuted === muteFlag && !this.isAfk) return;
    this._lastHostAudioMuted = muteFlag;

    if (this.scene && this.scene.ws && this.scene.ws.readyState === WebSocket.OPEN) {
      try {
        this.scene.ws.send(JSON.stringify({
          type: 'AFK_STATE',
          isAfk: muteFlag
        }));
      } catch {}
    }

    if (this.scene?.soundBridge && typeof this.scene.soundBridge.setMasterMuted === 'function') {
      this.scene.soundBridge.setMasterMuted(muteFlag);
    }
  }

  _initAudioGovernance() {
    const self = this;
    const NativeAudioCtx = window.AudioContext || window.webkitAudioContext;
    if (NativeAudioCtx && !NativeAudioCtx.__aionWrapped) {
      const WrappedAudioContext = function (...args) {
        const ctx = new NativeAudioCtx(...args);
        self.audioContexts.add(ctx);
        if (self.audioMutedByFocus || self.isAfk) {
          ctx.suspend?.().catch(() => {});
        }
        return ctx;
      };
      WrappedAudioContext.prototype = NativeAudioCtx.prototype;
      WrappedAudioContext.__aionWrapped = true;
      window.AudioContext = WrappedAudioContext;
      if (window.webkitAudioContext) window.webkitAudioContext = WrappedAudioContext;
    }

    const registerAudio = (el) => {
      if (el instanceof HTMLMediaElement) {
        this.audioElements.add(el);
        if (this.audioMutedByFocus || this.isAfk) {
          if (!this.mediaSavedStates.has(el)) {
            this.mediaSavedStates.set(el, {
              volume: el.volume,
              muted: el.muted,
              wasPlaying: !el.paused && !el.ended
            });
          }
          el.muted = true;
          try { el.pause(); } catch {}
        }
      }
    };

    document.querySelectorAll('audio, video').forEach(registerAudio);
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        m.addedNodes.forEach(node => {
          if (node instanceof HTMLMediaElement) registerAudio(node);
          else if (node.querySelectorAll) node.querySelectorAll('audio, video').forEach(registerAudio);
        });
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    this._handleAudioFocus = () => {
      if (this.isFullscreen()) {
        // Fullscreen transitions or active fullscreen must NEVER mute or suspend audio.
        this.audioMutedByFocus = false;
        this._syncHostAudioMute(false);
        this.resumeAudio();
        if (this.scene) {
          this.scene.hasWindowFocus = true;
          this.scene.resumeRendering();
        }
        return;
      }

      const isVisible = !document.hidden;
      const isAfkActive = Boolean(this.afkEnabled && this.isAfk);
      const shouldMute = !isVisible || isAfkActive;

      if (!isVisible && this.scene) {
        this.scene.pauseRendering();
      } else if (isVisible && !isAfkActive && this.scene) {
        this.scene.resumeRendering();
      }

      this.audioMutedByFocus = shouldMute;
      this._syncHostAudioMute(shouldMute);

      this.audioElements.forEach(el => {
        try {
          if (shouldMute) {
            if (!this.mediaSavedStates.has(el)) {
              this.mediaSavedStates.set(el, {
                volume: el.volume,
                muted: el.muted,
                wasPlaying: !el.paused && !el.ended
              });
            }
            el.muted = true;
            if (!el.paused) {
              el.pause();
            }
          } else {
            const saved = this.mediaSavedStates.get(el);
            if (saved) {
              el.volume = typeof saved.volume === 'number' ? saved.volume : el.volume;
              el.muted = Boolean(saved.muted);
              this.mediaSavedStates.delete(el);
              if (saved.wasPlaying && el.paused) {
                el.play().catch(() => {});
              }
            } else {
              el.muted = false;
            }
          }
        } catch {}
      });

      const allContexts = new Set(this.audioContexts);
      if (this.audioContext) allContexts.add(this.audioContext);
      allContexts.forEach(ctx => {
        if (!ctx || ctx.state === 'closed') return;
        if (shouldMute && ctx.state === 'running') {
          ctx.suspend().catch(() => {});
        } else if (!shouldMute && ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
      });
    };

    document.addEventListener('visibilitychange', this._handleAudioFocus);
    window.addEventListener('blur', this._handleAudioFocus);
    window.addEventListener('focus', this._handleAudioFocus);
    window.addEventListener('pagehide', () => {
      if (this.isFullscreen()) return;
      this._syncHostAudioMute(true);
      this.audioElements.forEach(el => { try { el.muted = true; el.pause(); } catch {} });
    });

    // Mobile Audio Unlock: resume AudioContext and unlock hardware audio pipeline on user touches
    const unlockAudio = () => {
      this.resumeAudio();
      if (this.scene?.soundBridge && !this.audioMutedByFocus && !this.isAfk) {
        this.scene.soundBridge.unlock().then(() => {
          this.scene.soundBridge.drainWasmCommands();
        }).catch(() => {});
      }
      try {
        if (!this._audioHardwareProbed) {
          this._audioHardwareProbed = true;
          const NativeAudio = window.AudioContext || window.webkitAudioContext;
          if (NativeAudio) {
            const probe = new NativeAudio();
            const buf = probe.createBuffer(1, 1, 22050);
            const src = probe.createBufferSource();
            src.buffer = buf;
            src.connect(probe.destination);
            src.start(0);
            probe.resume().catch(() => {});
          }
        }
      } catch {}
    };
    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('touchstart', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio, { passive: true });
  }

  resumeAudio() {
    const allContexts = new Set(this.audioContexts);
    if (this.audioContext) allContexts.add(this.audioContext);
    allContexts.forEach(ctx => {
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
    });
    this.audioElements.forEach(el => {
      try {
        if (el.paused && !this.audioMutedByFocus && !this.isAfk) {
          el.play().catch(() => {});
        }
      } catch {}
    });
  }

  async _applySettingsLive({ persist = false, touchExplicit = false } = {}) {
    const hasTouch = this.hasTouchscreenCapability();
    const graphics = this.modalGraphicsSelect ? this.modalGraphicsSelect.value : 'HIGH';
    const renderer = this.modalRendererSelect ? this.modalRendererSelect.value : 'AUTO';
    const pointer = (hasTouch && this.modalPointerToggle) ? Boolean(this.modalPointerToggle.checked) : false;
    const mobileControls = (hasTouch && this.modalMobileToggle) ? Boolean(this.modalMobileToggle.checked) : false;
    const mobileOpacity = this.modalMobileOpacity
      ? Math.max(0.2, Math.min(1.0, parseInt(this.modalMobileOpacity.value, 10) / 100))
      : 0.85;

    if (this.graphicsProfileManager) {
      if (graphics !== 'CUSTOM') {
        this.graphicsProfileManager.selectPreset(graphics);
      } else {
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
        if (wasmBadge) {
          wasmBadge.textContent = this.activeBackendType || renderer;
        }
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
  }

  _bindEvents() {
    // Dynamically detect hybrid touchscreen input if user touches screen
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

    // Open Settings Modal
    if (this.btnSettingsCorner) {
      this.btnSettingsCorner.addEventListener('click', (e) => {
        e.stopPropagation();
        this._syncTouchscreenSectionVisibility();
        if (this.settingsModal) this.settingsModal.style.display = 'flex';
        this.btnSettingsCorner.blur();
      });
    }

    // Close / Cancel Settings Modal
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

    // Real-time interactive listeners for all Sheikah Terminal controls (Phase 6.2 & 6.3)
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
      this.modalRendererSelect.addEventListener('change', () => {
        this._applySettingsLive({ persist: true });
      });
    }
    if (this.modalMobileToggle) {
      this.modalMobileToggle.addEventListener('change', () => {
        this._applySettingsLive({ persist: true, touchExplicit: true });
      });
    }
    if (this.modalMobileOpacity) {
      this.modalMobileOpacity.addEventListener('input', () => {
        this._applySettingsLive({ persist: false });
      });
      this.modalMobileOpacity.addEventListener('change', () => {
        this._applySettingsLive({ persist: true });
      });
    }
    if (this.modalPointerToggle) {
      this.modalPointerToggle.addEventListener('change', () => {
        this._applySettingsLive({ persist: true, touchExplicit: true });
      });
    }

    // Draggable Settings Modal Window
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

      window.addEventListener('mouseup', () => {
        isDraggingModal = false;
      });
    }

    // Save Settings
    if (this.btnSaveSettings) {
      this.btnSaveSettings.addEventListener('click', async () => {
        await this._applySettingsLive({ persist: true, touchExplicit: this.hasTouchscreenCapability() });
        closeModal(false);
      });
    }

    // Takeover Session
    if (this.btnTakeover) {
      this.btnTakeover.addEventListener('click', async () => {
        if (this.blockerModal) this.blockerModal.style.display = 'none';
        if (this.loadingScreen) {
          this.loadingScreen.style.display = 'flex';
          this.loadingScreen.classList.remove('fading');
        }
        this._setProgress(25, 'ASSUMINDO SESSÃO EXCLUSIVA...');
        const result = await this.session.forceTakeover();
        if (result.ok) {
          this.start();
        }
      });
    }

    // Diagnostic Modal Continue Button
    if (this.btnDiagContinue) {
      this.btnDiagContinue.addEventListener('click', () => {
        if (this.diagnosticModal) this.diagnosticModal.style.display = 'none';
        this._continueStartup();
      });
    }

    // Virtual Pointer Touchpad (backward compatibility)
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
          const centerX = rect.left + rect.width / 2;
          const centerY = rect.top + rect.height / 2;
          const dx = (t.clientX - centerX) * 0.15;
          const dy = (t.clientY - centerY) * 0.15;

          curX = Math.max(0, Math.min(window.innerWidth, curX + dx));
          curY = Math.max(0, Math.min(window.innerHeight, curY + dy));

          this.virtualCursor.style.left = `${curX}px`;
          this.virtualCursor.style.top = `${curY}px`;

          if (this.scene) {
            const normX = curX / window.innerWidth;
            const normY = curY / window.innerHeight;
            this.scene._dispatchInputToHost({
              type: 'mousemove',
              normX,
              normY,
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
          this.scene._dispatchInputToHost({
            type: 'mousedown',
            button: 0,
            buttons: 1,
            normX,
            normY,
            timestamp: now
          }, e);
          this.scene._dispatchInputToHost({
            type: 'mouseup',
            button: 0,
            buttons: 0,
            normX,
            normY,
            timestamp: now
          }, e);
        }
      }, { passive: false });
    }
  }

  _initMobileOrientation() {
    const checkOrientation = () => {
      this._syncTouchscreenSectionVisibility();
      const isPrimaryMobile = MobileControls.isPrimaryTouchDevice();
      const isPortrait = window.innerHeight > window.innerWidth;

      if (isPrimaryMobile && isPortrait) {
        if (this.orientationOverlay) this.orientationOverlay.style.display = 'flex';
        if (this.scene) {
          this.scene.streamActive = false;
          this.scene.pauseRendering();
        }
        // Attempt orientation lock with silent fallback
        try {
          if (screen.orientation && screen.orientation.lock) {
            screen.orientation.lock('landscape').catch(() => {});
          }
        } catch {}
      } else {
        if (this.orientationOverlay) this.orientationOverlay.style.display = 'none';
        if (this.scene && !this.isAfk) {
          this.scene.resumeRendering();
          this.scene._syncCanvasResolution(true);
        } else if (!this._startupCompleted && !this._startupInProgress && this._startupInitiated) {
          this._continueStartup().catch(() => {});
        }
      }
    };

    window.addEventListener('resize', checkOrientation);
    window.addEventListener('orientationchange', checkOrientation);
    if (screen.orientation && screen.orientation.addEventListener) {
      screen.orientation.addEventListener('change', checkOrientation);
    }
    checkOrientation();
  }

  _setProgress(pct, statusText) {
    pct = Math.max(0, Math.min(100, Math.round(pct)));
    if (this.loadingProgressBar) {
      this.loadingProgressBar.style.width = `${pct}%`;
    }
    if (this.loadingStatusText && statusText) {
      this.loadingStatusText.textContent = statusText;
    }
  }

  async _validateEnvironmentAndHardware() {
    this._setProgress(10, 'VALIDANDO AMBIENTE E HARDWARE DO SISTEMA...');
    const diagItems = [];
    let hasWarning = false;

    const isSecure = window.isSecureContext || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!isSecure) {
      hasWarning = true;
      diagItems.push({
        label: 'Contexto de Rede',
        status: 'HTTP Local (WebGPU requer HTTPS)',
        warn: true
      });
    } else {
      diagItems.push({
        label: 'Contexto de Rede',
        status: 'Origem Segura Ativa',
        warn: false
      });
    }

    let isSoftwareGpu = false;
    let rendererName = '';
    try {
      const probeCanvas = document.createElement('canvas');
      const gl = probeCanvas.getContext('webgl2');
      if (gl) {
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        if (dbg) {
          const unmasked = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '';
          if (/swiftshader|llvmpipe|software/i.test(unmasked)) {
            isSoftwareGpu = true;
            rendererName = 'Software Rasterizer';
          } else {
            rendererName = unmasked.substring(0, 32);
          }
        }
      }
    } catch {}

    if (isSoftwareGpu) {
      hasWarning = true;
      diagItems.push({
        label: 'GPU / Aceleração',
        status: 'Renderizador por Software (Aceleração Desativada)',
        warn: true
      });
    } else {
      diagItems.push({
        label: 'GPU / Aceleração',
        status: rendererName || 'Hardware Dedicado OK',
        warn: false
      });
    }

    if (this.capabilities.webgpuAvailable) {
      diagItems.push({ label: 'API Gráfica', status: 'WebGPU (Prioritário 120 FPS Ativo)', warn: false });
    } else if (this.capabilities.webgl2Available) {
      diagItems.push({ label: 'API Gráfica', status: 'WebGL 2.0 (Fallback de Alta Fidelidade)', warn: false });
    } else {
      hasWarning = true;
      diagItems.push({ label: 'API Gráfica', status: 'Incompatível (Requer WebGPU ou WebGL 2.0)', warn: true });
    }

    if (this.diagnosticItems) {
      this.diagnosticItems.innerHTML = diagItems.map(item => `
        <div class="diag-item">
          <span class="diag-item-label">${item.label}:</span>
          <span class="diag-item-status ${item.warn ? 'diag-status-warn' : 'diag-status-ok'}">${item.status}</span>
        </div>
      `).join('');
    }

    if (!this.capabilities.webgpuAvailable && !this.capabilities.webgl2Available) {
      if (this.diagnosticModal) this.diagnosticModal.style.display = 'flex';
      return false;
    }

    // Never halt startup on LAN HTTP warnings or software GPU
    return true;
  }

  async start() {
    if (typeof window !== 'undefined') window.__aionAppBooted = true;
    this._startupInitiated = true;
    this._startupInProgress = true;
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
    }
    try {
      this._setProgress(15, 'INICIALIZANDO SUBSISTEMAS GRÁFICOS...');
      this.capabilities = await detectCapabilities();
      console.log('[Aion Web] Detected Capabilities:', this.capabilities);

      if (this.modalRendererSelect) {
        if (!this.capabilities.webgpuAvailable) {
          const opt = this.modalRendererSelect.querySelector('option[value="WebGPU"]');
          if (opt) opt.disabled = true;
        }
        if (!this.capabilities.webgl2Available) {
          const opt = this.modalRendererSelect.querySelector('option[value="WebGL 2"]');
          if (opt) opt.disabled = true;
        }
      }

      const proceed = await this._validateEnvironmentAndHardware();
      if (!proceed) return;

      await this._continueStartup();
    } catch (err) {
      this._startupInProgress = false;
      console.error('[Aion Web] Startup Error:', err);
      this._setProgress(0, 'ERRO DE INICIALIZAÇÃO: ' + err.message);
      if (this.loadingStatusText) this.loadingStatusText.style.color = '#ff334b';
    }
  }

  async _continueStartup() {
    this._startupInProgress = true;
    try {
      this._setProgress(25, 'PREPARANDO CACHE LOCAL VFS (OPFS / INDEXEDDB)...');
      const assetCache = new AssetCache();
      this.assets = {};

      let serverGraphics = null;
      try {
        const gfxRes = await fetch('/api/config/graphics');
        if (gfxRes.ok) {
          serverGraphics = await gfxRes.json();
        }
      } catch {}

      const savedSettings = JSON.parse(localStorage.getItem('aion_user_settings') || '{}');
      const mapBackendName = (val) => {
        const norm = String(val || '').trim().toUpperCase();
        if (norm === 'WEBGPU') return BackendType.WEBGPU;
        if (norm === 'WEBGL2' || norm === 'WEBGL 2') return BackendType.WEBGL2;
        return null;
      };

      const urlRenderer = (typeof window !== 'undefined' && window.location)
        ? mapBackendName(new URLSearchParams(window.location.search).get('renderer'))
        : null;

      const targetBackendType = urlRenderer || (
        (savedSettings.renderer && savedSettings.renderer !== 'AUTO')
          ? savedSettings.renderer
          : (mapBackendName(serverGraphics?.defaultBackend) || this.capabilities.recommendedBackend)
      );
      const targetQuality = savedSettings.graphics || String(serverGraphics?.defaultQuality || 'HIGH').toUpperCase();
      const targetRenderScale = (!savedSettings.graphics && Number.isFinite(Number(serverGraphics?.renderScale)))
        ? Number(serverGraphics.renderScale)
        : undefined;

      if (this.modalGraphicsSelect && !savedSettings.graphics) {
        this.modalGraphicsSelect.value = targetQuality;
      }
      if (this.modalRendererSelect && !savedSettings.renderer) {
        this.modalRendererSelect.value = targetBackendType;
      }

      this._setProgress(65, `INICIALIZANDO RENDERIZADOR (${targetBackendType})...`);
      await this._initBackend(targetBackendType);

      this._setProgress(75, 'INICIALIZANDO AION WEB ENGINE (WEBASSEMBLY)...');
      this.wasmClient = new CryEngineWasmClient({ assetCache });
      const sceneData = await this.wasmClient.discoverAndMountClientPaks((msg) => {
        this._setProgress(84, msg);
      });
      this.loadingScreenManager?.applyClientLoadingArtwork?.(this.wasmClient, 'ci').catch(() => {});
      const nativeConfigs = await this.wasmClient.loadClientNativeConfigs();
      if (nativeConfigs) {
        this.graphicsProfileManager.loadFromNativeConfigs(nativeConfigs);
      }
      await this.graphicsProfileManager.loadPersisted();
      this.activeBackend?.shaderVariantManager?.syncScRenewVersion?.(nativeConfigs?.scRenew?.shaderCacheVersion || '');
      let loginScene = {};
      try {
        loginScene = await this.wasmClient.loadLevelSceneAssets('login', (msg) => {
          this._setProgress(92, msg);
        });
      } catch (lvlErr) {
        console.warn('[AION WEB PORT] Level scene load notice:', lvlErr?.message || lvlErr);
      }
      const mergedSceneData = {
        ...sceneData,
        ...loginScene,
        audioCatalog: {
          ...(sceneData.audioCatalog || {}),
          ...(loginScene.audioCatalog || {})
        }
      };
      this.wasmSceneState = mergedSceneData;
      this.engineProfile = resolveEngineProfile(
        sceneData.clientConfig?.engineProfile || sceneData.clientConfig?.profileId || 'aion-classic-5.0'
      );

      this.scene = new AionScene(this.canvas, this.activeBackend, this.assets, {
        sessionId: 'wasm_local',
        engineMode: 'WASM_CRYENGINE',
        wasmClient: this.wasmClient,
        graphicsQuality: targetQuality,
        renderScale: targetRenderScale,
        onMetrics: (m) => this._updateTelemetryHud(m),
        onEmotionAction: (emotionType, arg = 0) => this.protocolClient?.sendEmotion?.(emotionType, arg),
        onWindstreamStep: (_actionName, teleportId, state) => this.protocolClient?.sendWindstream?.(teleportId, 0, state),
        onCutsceneFrame: (csState) => this.cryUi?.handleCutsceneFrame?.(csState, this.scene),
        onCutsceneEnded: (cur) => {
          this.cryUi?.dismissCutsceneOverlay?.();
          if (cur) this.protocolClient?.sendPlayMovieEnd?.(cur);
        },
        onSessionRedirectLogin: (msg) => this.handleSessionRedirectToLogin(msg)
      });
      window.scene = this.scene;
      this.graphicsProfileManager.applyToScene(this.scene, this.activeBackend);
      this._syncGraphicsModalFromProfile();
      this.scene.setWasmSceneData(mergedSceneData);

      // Unlock WebAudio & queue authentic Login BGM without triggering browser autoplay warnings
      if (!this._audioGestureBound && typeof window !== 'undefined') {
        this._audioGestureBound = true;
        const unlockAudio = () => {
          this.scene?.soundBridge?.unlock?.().catch(() => {});
        };
        window.addEventListener('pointerdown', unlockAudio, { once: true, passive: true });
        window.addEventListener('keydown', unlockAudio, { once: true, passive: true });
      }
      if (mergedSceneData.audioCatalog?.musicTrack) {
        this.wasmClient.playMusic(mergedSceneData.audioCatalog.musicTrack, 0.48, true);
      }

      if (!this.protocolClient && this.wasmClient) {
        const netCfg = this.wasmClient.clientConfig?.network || {};
        this.protocolClient = new AionProtocolClient(this.wasmClient, {
          versionKey: this.engineProfile?.protocolDialect?.capabilitiesKey || 'classic',
          loginHost: netCfg.loginHost || undefined,
          loginPort: netCfg.loginPort || undefined,
          gameHost: netCfg.gameHost || undefined,
          gamePort: netCfg.gamePort || undefined,
          chatHost: netCfg.chatHost || undefined,
          chatPort: netCfg.chatPort || undefined,
          onStatus: (stObj) => console.log('[AionProtocol] Status:', stObj?.phase || ''),
          onPlayFail: (ev) => this.cryUi?.handlePlayFail?.(ev),
          onPasskeyPrompt: (ev) => this.cryUi?.handlePasskeyPrompt?.(ev),
          onNicknameCheck: (ev) => this.cryUi?.handleNicknameCheck?.(ev),
          onCharacters: (chars) => this.cryUi?.renderCharSelectScreen?.(chars),
          onCharacterCreated: (ev) => this.cryUi?.handleCreateCharacterResult?.(ev),
          onCharacterDeleted: (ev) => this.cryUi?.handleDeleteCharacterResult?.(ev),
          onPlayerStats: (stats) => this.cryUi?.updatePlayerStats?.(stats),
          onTargetChanged: (tgt, ev) => {
            this.cryUi?.updateTargetFrame?.(tgt, ev);
            this.scene?.setSelectedTargetDecal?.(tgt);
          },
          onServerPositionCorrection: (ev) => this.scene?.setWasmWorldOrigin?.(ev),
          onChatMessage: (msg) => this.cryUi?.appendChatMessage?.(msg),
          onAttack: (ev) => {
            this.scene?.soundBridge?.triggerMood?.('combat', 12.0);
            for (const r of (ev.results || [])) {
              const isCrit = Number(r.attackStatus) < 0;
              const isDodge = r.attackStatus === 0 || r.attackStatus === 1;
              const isParry = r.attackStatus === 2 || r.attackStatus === 3;
              const isBlock = r.attackStatus === 4 || r.attackStatus === 5;
              const isResist = r.attackStatus === 6 || r.attackStatus === 7;
              const label = isDodge ? 'Desvio' : isParry ? 'Aparo' : isBlock ? 'Bloqueio' : isResist ? 'Resistiu' : String(r.damage || 0);
              const kind = (isDodge || isParry || isBlock || isResist) ? 'status' : (isCrit ? 'crit' : 'hit');
              this.scene?.spawnCombatText?.({ text: label, objectId: ev.targetId, kind });
            }
          },
          onAttackStatus: (ev) => {
            const val = Number(ev.value || 0);
            if (val !== 0) {
              const kind = ev.statusType === 21 || ev.statusType === 4
                ? 'mana'
                : (val > 0 ? 'heal' : 'recv');
              this.scene?.spawnCombatText?.({
                text: val > 0 ? `+${val}` : String(val),
                objectId: ev.objectId,
                kind
              });
            }
          },
          onCastSpell: (ev) => {
            this.cryUi?.handleCastSpell?.(ev);
            if (!this.protocolClient?.selectedChar?.objectId || ev.effectorId === this.protocolClient.selectedChar.objectId) {
              this.scene?.animationController?.playUpperBodyAction?.('CAST', 0.14);
            }
          },
          onCastSpellResult: (ev) => {
            this.cryUi?.handleCastSpellResult?.(ev);
            this.scene?.soundBridge?.triggerMood?.('combat', 12.0);
          },
          onSkillList: (ev) => this.cryUi?.setSkillList?.(ev),
          onSkillRemove: () => {},
          onSkillCooldown: (ev) => this.cryUi?.handleSkillCooldowns?.(ev),
          onSkillCancel: (ev) => this.cryUi?.handleSkillCancel?.(ev),
          onAbnormalState: (ev) => this.cryUi?.updateAbnormalEffects?.(ev),
          onAbnormalEffect: (ev) => this.cryUi?.updateAbnormalEffects?.(ev),
          onWindstream: (ev) => {
            if (ev?.streamId) this.scene?.startWindstreamFromLoaded?.(ev.streamId);
          },
          onDie: (ev) => {
            this.scene?.soundBridge?.triggerMood?.('death', 10.0);
            this.scene?.animationController?.setState?.('DIE');
            this.cryUi?.handleDieEvent?.(ev);
          },
          onInventoryUpdate: () => {
            this.cryUi?.refreshOpenGameplayWindows?.('inventory');
            this.cryUi?.refreshOpenGameplayWindows?.('profile');
          },
          onCubeUpdate: () => this.cryUi?.refreshOpenGameplayWindows?.('inventory'),
          onWarehouseUpdate: (wh) => this.cryUi?.handleWarehouseUpdate?.(wh),
          onPlayerAppearanceChanged: (ev) => {
            if (ev && this.protocolClient?.selectedChar && Number(ev.objectId) === Number(this.protocolClient.selectedChar.objectId)) {
              this.scene?.refreshLocalCharacterEquipmentAsync?.(this.protocolClient.selectedChar)?.catch?.(() => {});
            }
          },
          onDialogWindow: (dlg) => this.cryUi?.handleDialogWindow?.(dlg),
          onQuestUpdate: () => {
            this.cryUi?.refreshQuestTracker?.();
            this.cryUi?.refreshOpenGameplayWindows?.('quests');
          },
          onNearbyQuests: () => {
            this.cryUi?.refreshQuestTracker?.();
            this.cryUi?.refreshOpenGameplayWindows?.('quests');
          },
          onLootUpdate: (loot) => this.cryUi?.handleLootUpdate?.(loot),
          onTradeList: (shop) => this.cryUi?.handleTradeList?.(shop),
          onPlayMovie: (mv) => this.scene?.startCryMovieCutscene?.(mv),
          onQuestionWindow: (q) => this.cryUi?.showQuestionModal?.(q),
          onCloseQuestionWindow: () => this.cryUi?.dismissQuestionModal?.(),
          onGroupUpdate: (grp) => this.cryUi?.updateGroupPartyPanel?.(grp),
          onAllianceUpdate: (aln) => this.cryUi?.updateAlliancePanel?.(aln),
          onLegionUpdate: () => this.cryUi?.refreshOpenGameplayWindows?.('legion'),
          onFriendUpdate: () => this.cryUi?.refreshOpenGameplayWindows?.('friends'),
          onMailUpdate: () => this.cryUi?.refreshOpenGameplayWindows?.('mail'),
          onBrokerUpdate: () => this.cryUi?.refreshOpenGameplayWindows?.('broker'),
          onSiegeUpdate: () => this.cryUi?.refreshOpenGameplayWindows?.('siege'),
          onPlayerSpawn: (spawnEv) => {
            this.scene?.setWasmWorldOrigin?.(spawnEv, this.protocolClient?.selectedChar?.objectId);
            this.cryUi?.renderInWorldHud?.(spawnEv, this.protocolClient?.playerStats);
            this.protocolClient?.sendChatAuth?.();
            this._transitionToWorldLevel(spawnEv).catch((err) => {
              console.warn('[AION WEB PORT] World transition notice:', err?.message || err);
            });
          },
          onWorldSnapshot: (ev) => this.scene?.syncWorldSnapshotsZeroCopy?.(ev),
          onPingRtt: (rttMs) => {
            if (this.scene?.metrics) this.scene.metrics.networkRttMs = rttMs;
          },
          onGameTime: (gameTimeMin) => {
            if (this.scene) this.scene.serverGameTimeMinutes = gameTimeMin;
          },
          onQunaBalance: (qunaState) => console.log('[AionProtocol] Quna Balance:', qunaState?.paidQuna || '0')
        });
        // Pré-aquece índices estendidos (skills, quests, fly_path, zonemap, goodslists, items, npcs, cutscenes)
        Promise.resolve().then(() => Promise.all([
          this.wasmClient?.ensureExtendedGameCatalogsAsync?.(),
          this.wasmClient?.ensureItemAndNpcCatalogsAsync?.(),
          this.wasmClient?.ensureMovieCatalogsAsync?.()
        ])).then(() => {
          this.wasmClient?.prewarmSecondaryAssetsInBackground?.();
        }).catch(() => {});
      }

      if (mergedSceneData.uiScreens?.login?.tree) {
        this._setProgress(96, 'DECODIFICANDO UI_LOGIN.XML E SKINS L10N...');
        this.cryUi = new CryUiRenderer({
          wasmClient: this.wasmClient,
          protocolClient: this.protocolClient,
          scene: this.scene,
          engineProfile: this.engineProfile,
          onOpenOptions: () => {
            this._syncTouchscreenSectionVisibility();
            if (this.settingsModal) this.settingsModal.style.display = 'flex';
          },
          onReturnToLogin: () => {
            this._lastCharSelectCamKey = null;
            this._lastCharMeshKey = null;
            this.scene?.setWorldStreamer?.(null);
            if (this._loginSceneData && this.scene) {
              this.scene.setWasmSceneData(this._loginSceneData);
            }
          }
        });
        this.cryUi.onEnterCharSelect = (chars, selChar) => {
          this._transitionToCharSelectScene(chars, selChar).catch((err) => {
            console.warn('[AION WEB PORT] Char select 3D notice:', err?.message || err);
          });
        };
        this.cryUi.onUpdateCharPreview = (previewChar) => {
          this._transitionToCharSelectScene(this.protocolClient?.characters || [], previewChar).catch((err) => {
            console.warn('[AION WEB PORT] Char preview 3D notice:', err?.message || err);
          });
        };
        if (typeof window !== 'undefined') {
          window.__aionReloadUiXml = (virtualPath) => this.cryUi?.reloadActiveUiXml?.(virtualPath);
        }
        this._loginSceneData = mergedSceneData;
        await this.cryUi.renderLoginScreen(mergedSceneData.uiScreens.login.tree);
      }

      if (typeof window !== 'undefined' && !this._telemetryKeysBound) {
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
      }
      if (this.scene) {
        this.scene.onWasmPlayerMoved = (ax, ay, az, h, mask = 0xE0, flyMode = 0) => {
          if (flyMode === 1 && mask !== 0) {
            this.protocolClient?.sendMoveInAir?.(ax, ay, az, h, 0, 0, 0);
          } else {
            const txMask = flyMode === 2 ? (mask | 0x04) : mask;
            const glideFlag = flyMode === 2 ? 4 : 0;
            this.protocolClient?.sendMove(ax, ay, az, h, txMask, ax, ay, az, glideFlag, 0);
          }
          this.cryUi?.updateWorldCoords?.(ax, ay, az);
        };
        this.scene.onWorldEntityClicked = (hit) => {
          const objId = Number(hit?.entity?.objectId || hit?.entity?.serverObjId || 0);
          if (objId > 0) this.protocolClient?.sendTargetSelect?.(objId, false);
        };
        this.scene.onWorldEntityInteract = (hit) => {
          const ent = hit?.entity || null;
          const objId = Number(ent?.objectId || ent?.serverObjId || 0);
          if (!objId || !this.protocolClient) return;
          this.protocolClient.sendTargetSelect?.(objId, false);
          if (ent?.hpPercent !== undefined && Number(ent.hpPercent) <= 0) {
            this.protocolClient.sendStartLoot?.(objId, 2);
          } else {
            this.protocolClient.sendShowDialog?.(objId);
          }
        };
      }

      this.mobileControls = new MobileControls(this.scene);
      window.mobileControls = this.mobileControls;
      this._syncTouchscreenSectionVisibility();
      if (this.modalMobileToggle) {
        this.modalMobileToggle.checked = this.mobileControls.enabled;
      }
      this.canvas?.focus?.();

      this.connectionMonitor.statusEndpoint = '/api/status';
      this.connectionMonitor.start();

      this._setProgress(100, 'AION WEB ENGINE PRONTA NO NAVEGADOR');
      setTimeout(() => {
        this._fadeLoadingScreen();
      }, 400);

      this._startupInProgress = false;
      this._startupCompleted = true;
      console.log('[AION WEB PORT] Native Browser AION WEB ENGINE Active.');
    } catch (err) {
      this._startupInProgress = false;
      console.error('[AION WEB PORT] Startup Error:', err);
      this._setProgress(0, 'ERRO DE INICIALIZAÇÃO: ' + err.message);
      if (this.loadingStatusText) this.loadingStatusText.style.color = '#ff334b';
    }
  }

  async _transitionToCharSelectScene(_chars, selChar) {
    if (!this.wasmClient || !this.scene) return;
    this._resetAfkTimer?.();
    this.scene.setWorldStreamer?.(null);
    const isDark = Number(selChar?.race) === 1;
    const camName = isDark ? 'Camera_Select_Dark' : 'Camera_Select_Light';
    const envName = isDark ? 'CH_Select_DF' : 'CH_CL_Select_LF';
    const animMode = selChar?._isCreate ? AnimState.CREATE_IDLE : AnimState.LOBBY_IDLE;
    const visSig = Array.isArray(selChar?.visibleItems)
      ? selChar.visibleItems.map((v) => Number(v?.itemId) || 0).filter(Boolean).join(',')
      : '';
    const appObj = selChar?.appearance || {};
    const meshKey = `${camName}:${animMode}:${selChar?.objectId ?? 'preview'}:${selChar?._defaultEmpty ? 'empty' : 'char'}:${selChar?.race ?? 0}:${selChar?.gender ?? 1}:${selChar?.classId ?? 1}:${appObj.face || 1}:${appObj.hair || 1}:${selChar?._armorMode || 'default'}:${visSig}`;
    if (this._lastCharMeshKey === meshKey && this._lastCharSelectCamKey) {
      this.scene.updateLocalCharacterAppearance?.(appObj);
      return;
    }
    const key = `${meshKey}:${appObj.skinRGB || 0}:${appObj.hairRGB || 0}:${appObj.height || 1}`;
    if (this._lastCharSelectCamKey === key) return;
    this._lastCharSelectCamKey = key;
    this._lastCharMeshKey = meshKey;

    const loadPcModelForLobby = async () => {
      if (!selChar || selChar._defaultEmpty) return null;
      try {
        const skinned = await this.wasmClient.loadSkinnedCharacterAsync?.({
          race: selChar.race ?? 0,
          gender: selChar.gender ?? 1,
          classId: selChar.classId ?? 1,
          visibleItems: selChar.visibleItems || [],
          animState: animMode,
          scale: 0.01,
          appearance: selChar.appearance || null
        });
        if (skinned?.ok && skinned.slots?.length > 0) {
          const hVal = Number(selChar.appearance?.height);
          skinned.heightScale = (Number.isFinite(hVal) && hVal >= 0.7 && hVal <= 1.3) ? hVal : 1.0;
          return { skinned };
        }
      } catch {}
      const fallback = await this.wasmClient.resolveEntityMeshAsync?.({
        isNpc: false,
        race: selChar.race ?? 0,
        gender: selChar.gender ?? 1,
        visibleItems: selChar.visibleItems || []
      });
      return fallback ? { staticModel: fallback } : null;
    };

    const [selectScene, pcResult] = await Promise.all([
      this.wasmClient.loadLevelSceneAssets('login', () => {}, {
        cameraName: camName,
        timeEnvName: envName
      }),
      loadPcModelForLobby()
    ]);
    if (this.cryUi?._currentScreenMode !== 'char_select' && this.cryUi?._currentScreenMode !== 'char_create') return;
    const anchor = selectScene?.charSelectAnchors?.[isDark ? 'dark' : 'light'] || null;
    const worldProps = [...(selectScene?.worldProps || [])];
    let animationSystem = null;
    if (anchor && pcResult?.skinned) {
      animationSystem = pcResult.skinned;
    } else if (anchor && pcResult?.staticModel) {
      const yaw = Number.isFinite(anchor.yawRad) ? anchor.yawRad : Math.PI;
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const charMat = new Float32Array([
        c, 0, -s, 0,
        0, 1,  0, 0,
        s, 0,  c, 0,
        anchor.pos[0], anchor.pos[1], anchor.pos[2], 1
      ]);
      const parts = Array.isArray(pcResult.staticModel.parts)
        ? pcResult.staticModel.parts
        : (pcResult.staticModel.mesh ? [pcResult.staticModel] : []);
      parts.forEach((part, idx) => {
        if (!part?.mesh) return;
        worldProps.push({
          id: `char_select_pc_${idx}`,
          name: part.path || 'pc.cgf',
          label: selChar.name || 'Character',
          mesh: part.mesh,
          materialBundle: part.materialBundle,
          modelMatrix: charMat,
          unlit: false,
          alphaTest: part.mesh.material?.alphaTest || 0.0,
          opacity: 1.0
        });
      });
    }
    if (selectScene?.cameraPreset) {
      this.scene.setWasmSceneData({
        ...selectScene,
        worldProps,
        animationSystem,
        charAnchorPos: anchor?.pos || null,
        charAnchorYaw: anchor?.yawRad ?? Math.PI,
        animRace: selChar?.race ?? 0,
        animGender: selChar?.gender ?? 1,
        animClassId: selChar?.classId ?? 1,
        animState: animMode
      });
    }
  }

  async _transitionToWorldLevel(spawnEv) {
    if (!spawnEv || !this.wasmClient || !this.scene) return;
    this._worldTransitionInProgress = true;
    this._resetAfkTimer?.();
    try {
      this._lastCharSelectCamKey = null;
      if (typeof window !== 'undefined') window.__aionWorldTransitionDone = false;
      const worldId = spawnEv.worldId || 0;
      const levelName = await this.wasmClient.resolveWorldLevelName(worldId);
      this.loadingScreenManager?.showForLevel?.(
        this.wasmClient,
        levelName || 'ci',
        `CARREGANDO ${(levelName || 'MUNDO').toUpperCase()}...`
      );
      if (!levelName || levelName === 'login') {
        this.scene.setWasmWorldOrigin(spawnEv);
        if (typeof window !== 'undefined') window.__aionWorldTransitionDone = true;
        return;
      }
      const prefix = `levels/${levelName}`;
      await this.wasmClient.locateAndMountMissingPaks([
        `${prefix}/mission_mission0.xml`,
        `${prefix}/leveldata.xml`,
        `${prefix}/terrain/land_map.h32`,
        `${prefix}/terrain/cover_low_000.dds`
      ]);
      this.loadingScreenManager?.setProgress?.(42, `CARREGANDO TERRENO DE ${levelName.toUpperCase()}...`);
      const levelInfo = await this.wasmClient.parseLevelDataXml(levelName);
      const mapWorldSize = levelInfo?.mapWorldSize || 3072.0;
      const spawnCryX = Number(spawnEv.x) || 0;
      const spawnCryY = Number(spawnEv.y) || 0;
      const spawnWz = -spawnCryY;
      const h32Entries = this.wasmClient.listEntries?.('.h32') || [];
      const ddsEntries = this.wasmClient.listEntries?.('.dds') || [];
      const levelH32 = h32Entries.find((e) => e.toLowerCase().startsWith(prefix + '/')) || null;
      const levelCoverDds = ddsEntries.find((e) => e.toLowerCase().startsWith(prefix + '/terrain/') && /cover.*\.dds$/i.test(e)) || null;
      const selChar = this.protocolClient?.selectedChar || {};

      const loadWorldPc = async () => {
        try {
          const skinned = await this.wasmClient.loadSkinnedCharacterAsync?.({
            race: selChar.race ?? 0,
            gender: selChar.gender ?? 1,
            classId: selChar.classId ?? 1,
            visibleItems: selChar.visibleItems || [],
            animState: AnimState.IDLE,
            scale: 0.01,
            appearance: selChar.appearance || null
          });
          if (skinned?.ok && skinned.slots?.length > 0) {
            return { skinned };
          }
        } catch {}
        const fallback = await this.wasmClient.resolveEntityMeshAsync?.({
          isNpc: false,
          race: selChar.race ?? 0,
          gender: selChar.gender ?? 1,
          visibleItems: selChar.visibleItems || []
        });
        return fallback ? { staticModel: fallback } : null;
      };

      const [terrainTexture, worldScene, pcResult] = await Promise.all([
        levelCoverDds ? this.wasmClient.loadDdsFromPakAsync(levelCoverDds) : Promise.resolve(null),
        this.wasmClient.loadLevelSceneAssets(levelName, () => {}, { focusPos: [spawnCryX, Number(spawnEv.z) || 0, spawnWz] }),
        loadWorldPc(),
        levelH32 ? this.wasmClient.ensureEntryAvailable(levelH32) : Promise.resolve(false)
      ]);
      this.loadingScreenManager?.setProgress?.(78, `INICIALIZANDO OBJETOS E SHADERS (${levelName.toUpperCase()})...`);

      const streamer = (levelH32 || worldScene?.rawBrushScene || worldScene?.rawObjectsScene)
        ? new WorldStreamingManager({
            wasmClient: this.wasmClient,
            backend: this.activeBackend,
            levelName,
            levelInfo: worldScene?.levelInfo || levelInfo || { mapWorldSize },
            h32Path: levelH32,
            coverTexture: terrainTexture,
            brushScene: worldScene?.rawBrushScene || null,
            objectsScene: worldScene?.rawObjectsScene || null,
            visAreas: worldScene?.visAreas || [],
            vramBudgetMb: this.graphicsProfileManager?.webSettings?.vramBudgetMb
          })
        : null;

      const rawSpawnZ = Number(spawnEv.z);
      let sampledGroundY = Number.isFinite(rawSpawnZ) ? rawSpawnZ : 0;
      if (streamer) {
        await streamer.preloadNear([spawnCryX, sampledGroundY, spawnWz], 150, 72);
        streamer.update([spawnCryX, sampledGroundY, spawnWz]);
        const h = streamer.sampleHeight(spawnCryX, spawnWz);
        if (Number.isFinite(h) && h > 0.1 && (!Number.isFinite(rawSpawnZ) || Math.abs(rawSpawnZ) < 0.01 || Math.abs(h - rawSpawnZ) <= 2.5)) {
          sampledGroundY = h;
        }
        streamer.updatePhysicsAround?.([spawnCryX, sampledGroundY, spawnWz]);
        this.scene.setWorldStreamer?.(streamer);
      } else {
        this.scene.setWorldStreamer?.(null);
      }

      const filteredProps = (worldScene?.worldProps || []).filter(
        (p) => !/collision_wall|walk_obstacle|occluder/i.test(p?.name || '')
      );
      const yawRad = ((Number(spawnEv.heading) || 0) * (Math.PI * 2.0)) / 120.0;
      let animationSystem = null;
      if (pcResult?.skinned) {
        animationSystem = pcResult.skinned;
      } else if (pcResult?.staticModel) {
        const c = Math.cos(yawRad), s = Math.sin(yawRad);
        const pm = new Float32Array([
          c, 0, -s, 0,
          0, 1,  0, 0,
          s, 0,  c, 0,
          spawnCryX, sampledGroundY, spawnWz, 1
        ]);
        const parts = Array.isArray(pcResult.staticModel.parts)
          ? pcResult.staticModel.parts
          : (pcResult.staticModel.mesh ? [pcResult.staticModel] : []);
        parts.forEach((part, idx) => {
          if (!part?.mesh) return;
          filteredProps.push({
            id: `local_pc_part_${idx}`,
            name: part.path || 'pc.cgf',
            label: selChar.name || 'Player',
            mesh: part.mesh,
            materialBundle: part.materialBundle,
            modelMatrix: new Float32Array(pm),
            isLocalPlayer: true,
            unlit: false,
            alphaTest: part.mesh.material?.alphaTest || 0.0,
            opacity: 1.0
          });
        });
      }

      const hasLevelData = Boolean(
        streamer ||
        worldScene?.skyboxFaces?.length ||
        filteredProps.length ||
        worldScene?.skydome
      );
      if (hasLevelData) {
        this.scene.setWasmSceneData({
          ...worldScene,
          worldProps: filteredProps,
          terrain: null,
          terrainTexture: null,
          terrainGroundY: sampledGroundY,
          cameraPreset: null,
          animationSystem,
          charAnchorPos: [spawnCryX, sampledGroundY, spawnWz],
          charAnchorYaw: yawRad,
          animRace: selChar.race ?? 0,
          animGender: selChar.gender ?? 1,
          animClassId: selChar.classId ?? 1,
          animState: AnimState.IDLE
        });
        if (streamer?.coarseTerrain?.mesh) {
          this.scene.wasmTerrainMesh = streamer.coarseTerrain.mesh;
        }
      }
      this.scene.currentLevelName = levelName;
      this.scene.setWasmWorldOrigin(spawnEv, selChar.objectId);
      if (hasLevelData) {
        this.scene.elevation = 8.0;
        this.scene.distance = 9.0;
        this.scene.azimuth = 250.0;
      }
      this.loadingScreenManager?.setProgress?.(100, `${levelName.toUpperCase()} PRONTO`);
      this.canvas?.focus?.();
      if (typeof window !== 'undefined') window.__aionWorldTransitionDone = true;
    } finally {
      this._worldTransitionInProgress = false;
      this.loadingScreenManager?.hide?.();
      this._resetAfkTimer?.();
    }
  }

  _fadeLoadingScreen() {
    if (this.loadingScreen) {
      this.loadingScreen.classList.add('fading');
      setTimeout(() => {
        this.loadingScreen.style.display = 'none';
      }, 1200);
    }
  }

  async _initBackend(type) {
    const hadPriorBackend = Boolean(this.activeBackend);
    if (this.activeBackend) {
      this.activeBackend.dispose();
      this.activeBackend = null;
    }

    // Browsers disallow calling getContext('webgl2') on a canvas previously bound to 'webgpu' (and vice versa)
    if (hadPriorBackend && this.canvas && this.canvas.parentNode) {
      const freshCanvas = this.canvas.cloneNode(false);
      this.canvas.parentNode.replaceChild(freshCanvas, this.canvas);
      this.canvas = freshCanvas;
      if (this.scene) {
        this.scene.canvas = freshCanvas;
        this.scene._wasmControlsBound = false;
        this.scene._bindWasmOrbitControls?.();
      }
    }

    let backend = null;
    if (type === BackendType.WEBGPU && this.capabilities.webgpuAvailable) {
      try {
        backend = new WebGPUBackend(this.canvas);
        await backend.initialize();
        this.activeBackend = backend;
        this.activeBackendType = BackendType.WEBGPU;
        this.backendCapabilityReport = typeof backend.getCapabilityReport === 'function' ? backend.getCapabilityReport() : null;
        return;
      } catch (gpuErr) {
        console.warn('[Aion Web] WebGPU initialization failed, falling back to WebGL 2.0:', gpuErr);
        type = BackendType.WEBGL2;
      }
    }

    backend = new WebGL2Backend(this.canvas);
    await backend.initialize();
    this.activeBackend = backend;
    this.activeBackendType = BackendType.WEBGL2;
    this.backendCapabilityReport = typeof backend.getCapabilityReport === 'function' ? backend.getCapabilityReport() : null;
  }

  /**
   * Updates the real-time telemetry panel in the Sheikah Terminal modal (Requirements 1 & 5).
   */
  _updateTelemetryHud(metrics) {
    if (!metrics) return;
    const setEl = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(val);
    };
    setEl('telemetry-fps', metrics.fps ?? 120);
    setEl('telemetry-low1', metrics.low1PercentFps ?? metrics.low1Percent ?? 120);
    setEl('telemetry-frametime', `${metrics.avgFrameTimeMs ?? metrics.frameTimeMs ?? 8.33} ms`);
    setEl('telemetry-cpu-gpu', `${metrics.cpuFrameTimeMs ?? 0.4} / ${metrics.gpuFrameTimeMs ?? 1.8} ms`);
    const inLat = metrics.inputLatency?.inputToActionLatencyMs ?? 0.05;
    const inQueue = metrics.inputLatency?.inputQueueDepth ?? 0;
    setEl('telemetry-input-latency', `${inLat} ms`);
    setEl('telemetry-input-queue', inQueue);
    setEl('telemetry-memory', `${metrics.memoryUsageMb ?? 64.0} / ${metrics.vramMb ?? 8.0} MB`);
    setEl('telemetry-dropped', metrics.droppedFrames ?? 0);

    const wpOverlay = typeof document !== 'undefined' ? document.getElementById('webport-telemetry-overlay') : null;
    if (wpOverlay && wpOverlay.style.display !== 'none') {
      setEl('wp-tel-backend', metrics.backendType || this.activeBackendType || 'WebGPU');
      const prof = metrics.graphicsProfile || this.graphicsProfileManager?.getSnapshot?.() || {};
      const rScale = Number(prof.renderScale ?? this.scene?.renderScale ?? 1.0);
      setEl('wp-tel-profile', `${prof.activePreset || this.scene?.graphicsQuality || 'HIGH'} (${rScale.toFixed(2)}x)`);
      setEl('wp-tel-fps', `${metrics.fps ?? 0} FPS (${metrics.avgFrameTimeMs ?? 0} ms)`);
      setEl('wp-tel-draws', `${metrics.drawCalls ?? 0} (${metrics.instancedBatches ?? 0} instanced)`);
      setEl('wp-tel-chunks', `${metrics.activeChunks ?? 0} chunks / ${metrics.loadedTerrainTiles ?? 0} tiles`);
      setEl('wp-tel-culling', `Vis:${metrics.renderedInstances ?? 0} Frust:-${metrics.frustumCulled ?? 0} HiZ:-${metrics.occlusionCulled ?? 0} LOD:-${metrics.lodCulled ?? 0}`);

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

  /**
   * Handles isolated session exit / return-to-login when Version.dll intercepts an in-game Quit/Exit
   * without terminating the shared host Aion.bin process or disturbing other connected sessions (Requirement 8).
   */
  handleSessionRedirectToLogin(msg = {}) {
    console.log('[Aion Web] Session isolated exit -> Redirecting to Login screen:', msg);
    this.cryUi?.dismissReviveDialog?.();
    if (this.scene) {
      this.scene.pauseRendering();
    }
    if (this.session) {
      this.session.disconnect('IN_GAME_RETURN_TO_LOGIN');
    }
    if (this.loadingScreen) {
      this.loadingScreen.classList.remove('fading');
      this.loadingScreen.style.display = 'flex';
    }
    this._setProgress(100, 'SESSÃO ENCERRADA — REDIRECIONADO PARA TELA DE LOGIN (CLIQUE PARA RECONECTAR)');
    if (this.loadingScreen && !this._reloginListenerAttached) {
      this._reloginListenerAttached = true;
      this.loadingScreen.addEventListener('click', () => {
        if (this.session && !this.session.sessionId) {
          this._continueStartup();
        }
      });
    }
  }

  async _initAfkSystem() {
    try {
      const res = await fetch('/api/config/afk');
      if (res.ok) {
        const data = await res.json();
        if (data.ok) {
          this.afkEnabled = data.enabled !== false;
          this.afkDisconnectEnabled = data.disconnectEnabled === true;
          this.afkTimeoutMs = (data.timeoutSeconds || 30) * 1000;
          this.afkOverlayOpacity = data.overlayOpacity || 0.80;
        }
      }
    } catch {}

    if (!this.afkEnabled && !this.afkDisconnectEnabled) return;

    if (this.afkOverlay) {
      this.afkOverlay.style.background = `rgba(0, 0, 0, ${this.afkOverlayOpacity})`;
      this.afkOverlay.addEventListener('click', () => {
        this._resumeFromAfk();
      });
    }

    const hasWindowFocus = () => !document.hidden && (this.isFullscreen() || (typeof document.hasFocus === 'function' ? document.hasFocus() : true));
    const resumeEvents = ['mousedown', 'keydown', 'touchstart'];
    const timerResetEvents = ['mousemove', 'wheel'];

    resumeEvents.forEach(evt => {
      window.addEventListener(evt, () => {
        if (!hasWindowFocus()) return;
        if (this.isAfk) {
          this._resumeFromAfk();
        } else {
          this._resetAfkTimer();
        }
      }, { passive: true });
    });

    timerResetEvents.forEach(evt => {
      window.addEventListener(evt, () => {
        if (!hasWindowFocus()) return;
        if (!this.isAfk) {
          this._resetAfkTimer();
        }
      }, { passive: true });
    });

    this._resetAfkTimer();
  }

  _resetAfkTimer() {
    if (this.afkDisconnectTimer) {
      clearTimeout(this.afkDisconnectTimer);
      this.afkDisconnectTimer = null;
    }
    if ((!this.afkEnabled && !this.afkDisconnectEnabled) || this.isAfk) return;
    if (this.afkTimer) clearTimeout(this.afkTimer);
    this.afkTimer = setTimeout(() => {
      this._enterAfk();
    }, this.afkTimeoutMs);
  }

  _enterAfk() {
    if (this.isAfk || !this.scene || this._worldTransitionInProgress) return;
    if (this.isFullscreen()) return;
    this.isAfk = true;
    console.log('[Aion Web] Inactivity detected. Entering AFK/IDLE power-saving mode.');

    if (this.afkEnabled) {
      this.scene.pauseRendering();
      if (this.afkOverlay) {
        this.afkOverlay.classList.remove('fade-out');
        this.afkOverlay.style.display = 'flex';
      }
    }

    if (this.afkDisconnectEnabled && this.session && this.session.sessionId) {
      const graceDelayMs = Math.max(this.afkTimeoutMs, 30000);
      this.afkDisconnectTimer = setTimeout(() => {
        if (this.isAfk && this.session && this.session.sessionId) {
          console.log('[Aion Web] AFK_DISCONNECT_ENABLED triggered after extended inactivity.');
          this.session.disconnect('AFK_IDLE_DISCONNECT');
          this._handleSessionRevoked({
            code: 'ERR_AFK_DISCONNECTED',
            message: 'Sessão encerrada automaticamente por ociosidade para liberar o slot no servidor.'
          });
        }
      }, graceDelayMs);
    }

    if (document.exitPointerLock && document.pointerLockElement) {
      try { document.exitPointerLock(); } catch {}
    }

    if (this._handleAudioFocus) this._handleAudioFocus();
  }

  _resumeFromAfk() {
    if (this.afkDisconnectTimer) {
      clearTimeout(this.afkDisconnectTimer);
      this.afkDisconnectTimer = null;
    }
    if (!this.isAfk) return;
    this.isAfk = false;
    console.log('[Aion Web] User interaction detected. Resuming from AFK/IDLE mode.');

    if (this.afkOverlay) {
      this.afkOverlay.classList.add('fade-out');
      setTimeout(() => {
        if (this.afkOverlay && !this.isAfk) {
          this.afkOverlay.style.display = 'none';
        }
      }, 400);
    }

    if (this.scene) {
      this.scene.resumeRendering();
    }

    if (this._handleAudioFocus) this._handleAudioFocus();
    this._resetAfkTimer();
    this.canvas?.focus?.();
  }

  _handleSessionRevoked(err = {}) {
    if (this.scene) {
      try { this.scene.pauseRendering(); } catch {}
    }
    if (this.connectionMonitor && typeof this.connectionMonitor.stop === 'function') {
      try { this.connectionMonitor.stop(); } catch {}
    }
    const code = err.code || '';
    if (code === 'ERR_SESSION_NOT_FOUND' || code === 'ERR_AFK_DISCONNECTED' || err.status === 401) {
      if (this.afkOverlay) this.afkOverlay.style.display = 'none';
      if (this.blockerModal) this.blockerModal.style.display = 'none';
      if (this.loadingScreen) {
        this.loadingScreen.classList.remove('fading');
        this.loadingScreen.style.display = 'flex';
      }
      const msg = err.message || 'Sessão desconectada pelo servidor ou por inatividade.';
      this._setProgress(100, `${msg.toUpperCase()} (CLIQUE PARA RECONECTAR)`);
      if (this.loadingScreen && !this._reloginListenerAttached) {
        this._reloginListenerAttached = true;
        this.loadingScreen.addEventListener('click', () => {
          if (this.session && !this.session.sessionId && !this._startupInProgress) {
            this._continueStartup();
          }
        });
      }
      return;
    }
    this._showBlockerModal(err);
  }

  _showBlockerModal(err) {
    if (this.loadingScreen) this.loadingScreen.style.display = 'none';
    if (this.blockerModal) this.blockerModal.style.display = 'flex';
  }
}

function bootAionApp() {
  if (typeof window !== 'undefined') {
    if (window.__aionAppStarted) return;
    window.__aionAppStarted = true;
    window.__aionAppBooted = true;
  }
  try {
    const app = new AionApp();
    window.app = app;
    app.start();
  } catch (err) {
    console.error('[Aion Web] Fatal boot error:', err);
    const statusEl = typeof document !== 'undefined' ? document.getElementById('loading-status-text') : null;
    if (statusEl) {
      statusEl.textContent = 'ERRO DE INICIALIZAÇÃO: ' + (err?.message || String(err));
      statusEl.style.color = '#ff334b';
    }
  }
}

if (typeof document !== 'undefined' && document.readyState !== 'loading') {
  bootAionApp();
} else if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', bootAionApp, { once: true });
}
