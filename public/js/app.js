// public/js/app.js
// Aion Classic 5.0 — Web Client Orchestrator
// Coordinates Minimal Loading Screen (Footer Progress Bar + Cinzel White Text),
// Hardware RAL, Single-Session Lock, Zelda BOTW Sheikah Settings Modal,
// Standalone Naked Corner HUD Icons, Server Disconnect & Auto-Reconnect,
// Zero-Delay WebSocket Input, Mobile Landscape Orientation, and Touchpad/Joystick Controls.

import { detectCapabilities, BackendType } from './ral/RAL.js';
import { WebGPUBackend } from './ral/WebGPUBackend.js';
import { WebGL2Backend } from './ral/WebGL2Backend.js';
import { ClientSession } from './security/ClientSession.js';
import { AssetCache } from './storage/AssetCache.js';
import { AionScene } from './scene/AionScene.js?v=phase5';
import { installClientProtection } from './security/ClientProtection.js';
import { ConnectionMonitor } from './net/ConnectionMonitor.js';
import { MobileControls } from './ui/MobileControls.js';
import { CryEngineWasmClient } from './wasm/CryEngineWasmClient.js?v=phase5';
import { AionProtocolClient } from './net/AionProtocolClient.js?v=phase5';
import { AionGameUiOverlay } from './ui/AionGameUiOverlay.js?v=phase5';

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
    this.modalRendererSelect = document.getElementById('modal-renderer-select');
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

    // Phase 2: Connection Monitor & Auto-Reconnect
    this.connectionMonitor = new ConnectionMonitor({
      statusEndpoint: '/api/game/status',
      onDisconnect: (reason) => {
        console.warn('[AionApp] Disconnect hook triggered:', reason);
        if (this.scene && this.scene.engineMode === 'LIVE_GAME') {
          this.scene.pauseRendering();
        }
      },
      onReconnectSuccess: async () => {
        console.log('[AionApp] Connection restored. Resuming session and scene.');
        if (this.session && this.session.sessionId) {
          try {
            await this.session.heartbeat();
          } catch {}
        }
        if (this.scene) {
          this.scene.reconnectWebSocket();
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

  _loadSavedSettings() {
    this._syncTouchscreenSectionVisibility();
    const hasTouch = this.hasTouchscreenCapability();
    const isPrimaryTouch = MobileControls.isPrimaryTouchDevice();
    try {
      const saved = JSON.parse(localStorage.getItem('aion_user_settings') || '{}');
      if (saved.graphics && this.modalGraphicsSelect) {
        this.modalGraphicsSelect.value = saved.graphics;
      }
      if (saved.renderer && this.modalRendererSelect) {
        this.modalRendererSelect.value = saved.renderer;
      }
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
    this._isFullscreenTransitioning = true;
    if (this._fullscreenTransitionTimer) clearTimeout(this._fullscreenTransitionTimer);
    this._fullscreenTransitionTimer = setTimeout(() => {
      this._isFullscreenTransitioning = false;
    }, 1500);

    const target = document.getElementById('app-container') || document.documentElement;
    const isFs = this.isFullscreen();
    if (!isFs) {
      if (target.requestFullscreen) {
        target.requestFullscreen({ navigationUI: 'hide' }).catch(() => {
          document.documentElement.requestFullscreen?.().catch(() => {});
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

    const packet = {
      type: 'audio_mute',
      sessionId: sid,
      muted: muteFlag,
      timestamp: Date.now()
    };

    if (this.scene && typeof this.scene._dispatchInputToHost === 'function') {
      this.scene._dispatchInputToHost(packet);
    } else {
      try {
        fetch('/api/game/input', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(sid ? { 'X-Aion-Session-Id': sid } : {})
          },
          body: JSON.stringify(packet)
        }).catch(() => {});
      } catch {}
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

    if (this.scene && typeof this.scene.setGraphicsQuality === 'function') {
      this.scene.setGraphicsQuality(graphics);
    }

    if (renderer && renderer !== 'AUTO' && this.capabilities && this.scene && renderer !== this.activeBackendType) {
      try {
        await this._initBackend(renderer);
        await this.scene.switchBackend(this.activeBackend);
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
          this.scene.streamActive = true;
          this.scene.resumeRendering();
          if (this.scene.engineMode === 'LIVE_GAME' && !this.scene.streamLoopActive) {
            this.scene._startLiveFrameStream();
          }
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
    this._startupInitiated = true;
    this._startupInProgress = true;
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

  _initWasmHud(sceneData) {
    const hud = document.getElementById('wasm-engine-hud');
    const badge = document.getElementById('wasm-hud-backend');
    const status = document.getElementById('wasm-hud-status');
    const refreshPhase4 = () => {
      const phase4El = document.getElementById('wasm-hud-phase4');
      if (!phase4El) return;
      const st = this.wasmSceneState || {};
      const fontLabel = st.fontSystem?.fontName
        ? `${st.fontSystem.fontName.split('/').pop()} (FT2)`
        : 'N/A';
      const inputSummary = this.scene?.lastWasmInputState?.summary || 'IDLE';
      const audioSt = this.scene?.soundBridge?.getStatusSummary?.() || { state: 'standby', muted: false };
      const audioLabel = audioSt.muted ? 'MUDO' : (audioSt.state === 'running' ? 'ATIVO' : audioSt.state.toUpperCase());
      const luaLabel = st.luaInit?.ok ? 'Lua4.1 OK' : 'Lua4.1';
      phase4El.textContent = `Fonte: ${fontLabel} | Input: ${inputSummary} | Audio: ${audioLabel} | ${luaLabel}`;

      const phase5El = document.getElementById('wasm-hud-phase5');
      if (phase5El) {
        const xSum = st.xmlUiSummary || {};
        const netPhase = this.protocolClient?.phase || 'OFFLINE';
        const remCount = this.wasmClient?.getWorldEntities?.().count || 0;
        phase5El.textContent = `XML 0x80: ${xSum.decodedFiles || 0} | Mats: ${xSum.materialCount || 0} | Rede: ${netPhase} (${remCount} ent)`;
      }
    };

    const telemetry = document.getElementById('wasm-hud-telemetry');
    const cafSel = document.getElementById('wasm-caf-select');
    const cgfSel = document.getElementById('wasm-cgf-select');
    const ddsSel = document.getElementById('wasm-dds-select');
    const fileInput = document.getElementById('wasm-file-input');
    const audioBtn = document.getElementById('wasm-audio-btn');
    const lockBtn = document.getElementById('wasm-lock-btn');
    const luaInput = document.getElementById('wasm-lua-input');
    const luaRun = document.getElementById('wasm-lua-run');
    const luaOut = document.getElementById('wasm-lua-output');
    if (!hud) return;

    hud.style.display = 'block';
    this.wasmSceneState = sceneData;

    const refreshTelemetry = () => {
      if (!telemetry) return;
      const st = this.wasmSceneState || {};
      const anim = st.animationSystem;
      const bones = anim?.boneCount || 0;
      const animName = anim?.activeCaf ? anim.activeCaf.split('/').pop() : 'estático';
      const physEnts = st.physicsSummary?.entityCount || 0;
      const propCount = st.worldProps?.length || 0;
      const hit = this.scene?.lastWasmRaycastHit;
      const rayStr = hit?.hit
        ? `${hit.label} (${hit.distance.toFixed(1)}m @ [${hit.hitPos.map((v) => v.toFixed(1)).join(', ')}])`
        : 'clique no viewport';
      telemetry.textContent = `Ossos: ${bones} | Anim: ${animName} | Objetos: ${propCount + (anim ? 1 : 0)} (Phys: ${physEnts}) | Raycast: ${rayStr}`;
      refreshPhase4();
    };

    const refreshHud = () => {
      if (badge) {
        badge.textContent = this.activeBackendType || 'WebGPU';
      }
      const st = this.wasmSceneState || {};
      const pakCount = this.wasmClient ? this.wasmClient.mountedPaks.length : (st.mountedCount || 0);
      const entryCount = this.wasmClient?.module ? this.wasmClient.module._aion_pak_get_entry_count() : (st.totalEntries || 0);
      const slotCount = st.animationSystem?.slots?.length || 0;
      const meshInfo = st.cgfMesh
        ? `${st.cgfMesh.vertexCount} vtx / ${st.cgfMesh.indexCount} idx (ver 0x${st.cgfMesh.cgfVersion.toString(16)})`
        : (slotCount > 0 ? `Personagem ${slotCount} slots (${st.worldProps?.length || 0} props)` : 'Terreno H32 ativo');
      const mb = st.materialBundle || {};
      const mapFlags = [
        (mb.diffuse || st.texture) ? 'D' : null,
        mb.normal ? 'N' : null,
        mb.specular ? 'S' : null,
        mb.emissive ? 'E' : null
      ].filter(Boolean).join('+') || 'N/A';
      const activeDiff = mb.diffuse || st.texture;
      const texInfo = activeDiff
        ? `${activeDiff.width}x${activeDiff.height} (BC:${activeDiff.bcFormat} ${mapFlags})`
        : 'Sem DDS';
      const netKb = this.wasmClient ? Math.round((this.wasmClient.bytesFetchedOverNetwork || 0) / 1024) : 0;
      if (status) {
        status.textContent = `PAKs: ${pakCount} | Entradas: ${entryCount} | ${meshInfo} | DDS: ${texInfo} | VFS: ${netKb} KB`;
      }
      if (cafSel) {
        const list = (st.cafEntries || []).slice(0, 250);
        cafSel.textContent = '';
        if (list.length === 0) {
          const opt = document.createElement('option');
          opt.value = '';
          opt.textContent = 'Sem animações .CAF montadas';
          cafSel.appendChild(opt);
        } else {
          for (const n of list) {
            const opt = document.createElement('option');
            opt.value = n;
            opt.textContent = n;
            cafSel.appendChild(opt);
          }
          if (st.animationSystem?.activeCaf && list.includes(st.animationSystem.activeCaf)) {
            cafSel.value = st.animationSystem.activeCaf;
          }
        }
      }
      if (cgfSel) {
        const list = (st.cgfEntries || []).slice(0, 250);
        cgfSel.textContent = '';
        if (list.length === 0) {
          const opt = document.createElement('option');
          opt.value = '';
          opt.textContent = 'Solte ou importe um .PAK / .CGF';
          cgfSel.appendChild(opt);
        } else {
          for (const n of list) {
            const opt = document.createElement('option');
            opt.value = n;
            opt.textContent = n;
            cgfSel.appendChild(opt);
          }
          if (st.cgfMesh?.name && list.includes(st.cgfMesh.name)) {
            cgfSel.value = st.cgfMesh.name;
          }
        }
      }
      if (ddsSel) {
        const list = (st.ddsEntries || []).slice(0, 250);
        ddsSel.textContent = '';
        if (list.length === 0) {
          const opt = document.createElement('option');
          opt.value = '';
          opt.textContent = 'Solte ou importe um .DDS';
          ddsSel.appendChild(opt);
        } else {
          for (const n of list) {
            const opt = document.createElement('option');
            opt.value = n;
            opt.textContent = n;
            ddsSel.appendChild(opt);
          }
          if (activeDiff?.name && list.includes(activeDiff.name)) {
            ddsSel.value = activeDiff.name;
          }
        }
      }
      refreshTelemetry();
    };

    this._refreshWasmHud = refreshHud;
    if (!this.protocolClient && this.wasmClient) {
      this.protocolClient = new AionProtocolClient(this.wasmClient, {
        onStatus: (stObj) => {
          this.gameUiOverlay?.updateStatus(stObj);
          refreshPhase4();
        },
        onServers: (servers) => {
          this.gameUiOverlay?.renderServers(servers);
        },
        onCharacters: (chars) => {
          this.gameUiOverlay?.renderCharacters(chars);
        },
        onPlayerSpawn: (spawnEv) => {
          this.scene?.setWasmWorldOrigin?.(spawnEv);
          refreshPhase4();
        },
        onWorldEntities: (entities) => {
          this.scene?.setWasmRemoteEntities?.(entities);
          refreshTelemetry();
        },
        onChatMessage: (chat) => {
          this.gameUiOverlay?.appendChatLine(chat.senderName || `#${chat.senderObjectId}`, chat.message);
        },
        onError: (errMsg) => {
          this.gameUiOverlay?.appendChatLine('Rede', errMsg);
          refreshPhase4();
        }
      });
    }
    if (!this.gameUiOverlay && this.wasmClient) {
      this.gameUiOverlay = new AionGameUiOverlay({
        wasmClient: this.wasmClient,
        protocolClient: this.protocolClient,
        scene: this.scene,
        uiScreens: sceneData?.uiScreens || {},
        externalMaterials: sceneData?.externalMaterials || [],
        xmlUiSummary: sceneData?.xmlUiSummary || {}
      });
    }
    if (this.scene) {
      this.scene.onWasmRaycastHit = () => refreshTelemetry();
      this.scene.onWasmInputState = () => refreshPhase4();
      this.scene.onWasmPlayerMoved = (ax, ay, az, h) => {
        this.protocolClient?.sendMove(ax, ay, az, h, 0xE0);
      };
    }
    if (luaOut && sceneData?.luaInit?.output) {
      luaOut.textContent = sceneData.luaInit.output;
    }
    refreshHud();

    if (audioBtn && !audioBtn._wasmBound) {
      audioBtn._wasmBound = true;
      let bgmPlaying = false;
      audioBtn.addEventListener('click', async () => {
        if (!this.wasmClient || !this.scene?.soundBridge) return;
        const sb = this.scene.soundBridge;
        await sb.unlock();
        const cat = this.wasmSceneState?.audioCatalog || {};
        if (!bgmPlaying) {
          bgmPlaying = true;
          sb.setMuted(false);
          if (cat.uiClick) this.wasmClient.playSound2D(cat.uiClick, 0.75, false);
          if (cat.musicTrack) {
            this.wasmClient.playMusic(cat.musicTrack, 0.5, true);
          } else if (cat.ambientLoop) {
            this.wasmClient.playSound3D(cat.ambientLoop, [-3.2, 2.0, 2.2], 0.85, true, 2.0, 45.0);
          }
          audioBtn.textContent = 'BGM/Audio: ON';
        } else {
          bgmPlaying = false;
          this.wasmClient.stopMusic();
          sb.setMuted(true);
          audioBtn.textContent = 'BGM/Audio: OFF';
        }
        sb.drainWasmCommands();
        refreshPhase4();
      });
    }

    if (lockBtn && !lockBtn._wasmBound) {
      lockBtn._wasmBound = true;
      lockBtn.addEventListener('click', () => {
        if (!this.canvas || typeof this.canvas.requestPointerLock !== 'function') return;
        try { this.canvas.requestPointerLock(); } catch {}
      });
    }

    const executeLuaConsole = () => {
      if (!this.wasmClient || !luaInput || !luaOut) return;
      const expr = luaInput.value.trim();
      if (!expr) return;
      const res = this.wasmClient.evalLua(expr);
      luaOut.textContent = res.ok
        ? (res.output || '(ok)')
        : `ERR: ${res.error || 'falha Lua'}`;
      if (this.scene?.soundBridge) {
        this.scene.soundBridge.drainWasmCommands();
      }
      refreshPhase4();
    };
    if (luaRun && !luaRun._wasmBound) {
      luaRun._wasmBound = true;
      luaRun.addEventListener('click', executeLuaConsole);
    }
    if (luaInput && !luaInput._wasmBound) {
      luaInput._wasmBound = true;
      luaInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          executeLuaConsole();
        }
      });
    }

    if (cafSel && !cafSel._wasmBound) {
      cafSel._wasmBound = true;
      cafSel.addEventListener('change', async () => {
        if (!this.wasmClient || !cafSel.value) return;
        const res = await this.wasmClient.loadCafAnimation(cafSel.value);
        if (res?.ok && this.wasmSceneState?.animationSystem) {
          this.wasmSceneState.animationSystem.activeCaf = res.cafPath;
          this.wasmSceneState.animationSystem.duration = res.duration;
          this.wasmSceneState.animationSystem.controllerCount = res.controllerCount;
          if (this.scene) {
            this.scene.wasmAnimDuration = res.duration || 5.0;
            this.scene.wasmAnimTimeSec = 0.0;
          }
          refreshHud();
        }
      });
    }

    if (cgfSel && !cgfSel._wasmBound) {
      cgfSel._wasmBound = true;
      cgfSel.addEventListener('change', async () => {
        if (!this.wasmClient || !cgfSel.value) return;
        const mesh = await this.wasmClient.loadCgfFromPakAsync(cgfSel.value, 0.28);
        if (mesh) {
          this.wasmSceneState.cgfMesh = mesh;
          this.wasmSceneState.materialBundle = await this.wasmClient.loadMaterialBundleForMesh(
            mesh,
            null,
            this.wasmSceneState.ddsEntries
          );
          this.wasmSceneState.texture = this.wasmSceneState.materialBundle.diffuse || this.wasmSceneState.texture;
          this.scene.setWasmSceneData(this.wasmSceneState);
          refreshHud();
        }
      });
    }

    if (ddsSel && !ddsSel._wasmBound) {
      ddsSel._wasmBound = true;
      ddsSel.addEventListener('change', async () => {
        if (!this.wasmClient || !ddsSel.value) return;
        const bundle = await this.wasmClient.loadMaterialBundleForMesh(
          this.wasmSceneState.cgfMesh,
          ddsSel.value,
          this.wasmSceneState.ddsEntries
        );
        if (bundle && bundle.diffuse) {
          this.wasmSceneState.materialBundle = bundle;
          this.wasmSceneState.texture = bundle.diffuse;
          this.scene.setWasmSceneData(this.wasmSceneState);
          refreshHud();
        }
      });
    }

    const handleLocalFiles = async (fileList) => {
      if (!this.wasmClient || !fileList || fileList.length === 0) return;
      for (const file of fileList) {
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.pak')) {
          await this.wasmClient.mountPakStreamFromFile(file);
        } else if (lower.endsWith('.cgf')) {
          const buf = await file.arrayBuffer();
          const mesh = this.wasmClient.loadCgfBytes(file.name, buf, 0.28);
          if (mesh) this.wasmSceneState.cgfMesh = mesh;
        } else if (lower.endsWith('.caf')) {
          const buf = new Uint8Array(await file.arrayBuffer());
          const m = this.wasmClient.module;
          const ptr = m._malloc(buf.byteLength);
          try {
            m.HEAPU8.set(buf, ptr);
            const ok = this.wasmClient._withCStr(file.name, (np) => m._aion_anim_load_caf_from_pak?.(np) ? 1 : 0);
            if (!ok) {
              // Fallback if dropped loose .caf outside mounted PAK
              this.wasmClient.mountPak?.(file.name, buf);
            }
          } finally {
            m._free(ptr);
          }
        } else if (lower.endsWith('.dds')) {
          const buf = await file.arrayBuffer();
          const tex = this.wasmClient.loadDdsBytes(buf, file.name);
          if (tex) {
            this.wasmSceneState.texture = tex;
            this.wasmSceneState.materialBundle = { diffuse: tex };
          }
        }
      }
      this.wasmSceneState.cgfEntries = this.wasmClient.listEntries('.cgf');
      this.wasmSceneState.ddsEntries = this.wasmClient.listEntries('.dds');
      this.wasmSceneState.h32Entries = this.wasmClient.listEntries('.h32');
      this.wasmSceneState.cafEntries = this.wasmClient.listEntries('.caf');
      if (this.wasmSceneState.h32Entries.length > 0) {
        const t = await this.wasmClient.buildTerrainH32FromPakAsync(this.wasmSceneState.h32Entries[0], 64, 180.0, 0.008);
        if (t) this.wasmSceneState.terrain = t;
      }
      if (!this.wasmSceneState.cgfMesh && this.wasmSceneState.cgfEntries.length > 0) {
        this.wasmSceneState.cgfMesh = await this.wasmClient.loadCgfFromPakAsync(this.wasmSceneState.cgfEntries[0], 0.28);
      }
      if (this.wasmSceneState.cgfMesh && !this.wasmSceneState.materialBundle?.diffuse) {
        const bundle = await this.wasmClient.loadMaterialBundleForMesh(this.wasmSceneState.cgfMesh, null, this.wasmSceneState.ddsEntries);
        if (bundle?.diffuse) {
          this.wasmSceneState.materialBundle = bundle;
          this.wasmSceneState.texture = bundle.diffuse;
        }
      }
      this.scene.setWasmSceneData(this.wasmSceneState);
      refreshHud();
    };

    if (fileInput && !fileInput._wasmBound) {
      fileInput._wasmBound = true;
      fileInput.addEventListener('change', (e) => handleLocalFiles(e.target.files));
    }

    if (this.canvas && !this.canvas._wasmDropBound) {
      this.canvas._wasmDropBound = true;
      this.canvas.addEventListener('dragover', (e) => e.preventDefault());
      this.canvas.addEventListener('drop', (e) => {
        e.preventDefault();
        if (e.dataTransfer?.files) handleLocalFiles(e.dataTransfer.files);
      });
    }
  }

  async _continueStartup() {
    this._startupInProgress = true;
    try {
      const urlMode = (typeof window !== 'undefined' && window.location)
        ? new URLSearchParams(window.location.search).get('mode')
        : null;
      const isLegacyHostMode = urlMode === 'legacy';

      if (isLegacyHostMode) {
        this._setProgress(35, 'AUTENTICANDO SESSÃO EXCLUSIVA...');
        if (!this.session) {
          this.session = new ClientSession({
            onDuplicateDetected: (err) => this._showBlockerModal(err),
            onSessionRevoked: (err) => this._handleSessionRevoked(err),
            onQueueWaiting: (info) => {
              const pos = info.position || (info.ticket && info.ticket.position) || 1;
              const est = info.estimatedWaitSec || (info.ticket && info.ticket.estimatedWaitSec) || 15;
              this._setProgress(35, `FILA DE ESPERA — POSIÇÃO #${pos} (ESTIMATIVA ${est}s — AGUARDANDO LIBERAÇÃO)...`);
            },
            onQueuePromoted: () => {
              this._continueStartup();
            },
            onQueueRejected: (err) => {
              this._startupInProgress = false;
              this._setProgress(0, 'FILA EXPIRADA: ' + (err.message || 'Recarregue para tentar novamente'));
            },
            onSessionAcquired: (sess) => {
              console.log('[Aion Web] Exclusive Session Granted:', sess.sessionId);
            }
          });
        }

        const sessionRes = this.session.sessionId
          ? await this.session.heartbeat()
          : await this.session.acquire();
        if (!sessionRes.ok) {
          if (sessionRes.queued) {
            this._startupInProgress = false;
          }
          return;
        }
      }

      this._setProgress(45, 'SINCRONIZANDO CACHE LOCAL (INDEXEDDB)...');
      const assetCache = new AssetCache({
        onProgress: (info) => {
          const mappedPct = 45 + Math.round(info.progress * 20);
          this._setProgress(mappedPct, (info.status || 'CARREGANDO RECURSOS...').toUpperCase());
        }
      });
      this.assets = await assetCache.loadAndVerifyAssets().catch(() => ({ files: {} }));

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

      if (!isLegacyHostMode) {
        this._setProgress(75, 'INICIALIZANDO CRYENGINE WEBASSEMBLY NO NAVEGADOR...');
        this.wasmClient = new CryEngineWasmClient({ assetCache });
        const sceneData = await this.wasmClient.bootstrapByocScene((msg) => {
          this._setProgress(86, msg);
        });

        this.scene = new AionScene(this.canvas, this.activeBackend, this.assets, {
          sessionId: 'wasm_local',
          engineMode: 'WASM_CRYENGINE',
          wasmClient: this.wasmClient,
          graphicsQuality: targetQuality,
          renderScale: targetRenderScale,
          onMetrics: (m) => this._updateTelemetryHud(m),
          onSessionRedirectLogin: (msg) => this.handleSessionRedirectToLogin(msg)
        });
        window.scene = this.scene;
        this.scene.setWasmSceneData(sceneData);
        this._initWasmHud(sceneData);

        this.mobileControls = new MobileControls(this.scene);
        window.mobileControls = this.mobileControls;
        this._syncTouchscreenSectionVisibility();
        if (this.modalMobileToggle) {
          this.modalMobileToggle.checked = this.mobileControls.enabled;
        }
        this.canvas?.focus?.();

        this._setProgress(100, 'CRYENGINE WASM ATIVA NO NAVEGADOR');
        setTimeout(() => {
          this._fadeLoadingScreen();
        }, 400);

        this._startupInProgress = false;
        this._startupCompleted = true;
        console.log('[Aion Web] Native Browser CryEngine WASM Viewport Active.');
        return;
      }

      this._setProgress(82, 'CONECTANDO AO CLIENTE LEGADO...');
      try {
        const sidQuery = encodeURIComponent(this.session.sessionId);
        const statusRes = await fetch(`/api/game/status?sessionId=${sidQuery}`);
        const statusData = await statusRes.json();
        if (!statusData.sessionWorkerRunning) {
          this._setProgress(86, 'INICIANDO INSTÂNCIA EXCLUSIVA (AION.BIN)...');
          const launchRes = await fetch('/api/game/launch', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Aion-Session-Id': this.session.sessionId
            },
            body: JSON.stringify({
              sessionId: this.session.sessionId,
              accountId: this.session.accountId || null,
              headless: true
            })
          });
          await launchRes.json().catch(() => null);
        }
      } catch (e) {
        console.warn('[Aion Web] Host process bridge notice:', e.message);
      }

      // Deprecated legacy host-stream viewport (?mode=legacy)
      this.scene = new AionScene(this.canvas, this.activeBackend, this.assets, {
        sessionId: this.session.sessionId,
        engineMode: 'LIVE_GAME',
        graphicsQuality: targetQuality,
        renderScale: targetRenderScale,
        onMetrics: (m) => this._updateTelemetryHud(m),
        onSessionRedirectLogin: (msg) => this.handleSessionRedirectToLogin(msg)
      });
      window.scene = this.scene;

      // Initialize Mobile Touch Controls
      this.mobileControls = new MobileControls(this.scene);
      window.mobileControls = this.mobileControls;
      this._syncTouchscreenSectionVisibility();
      if (this.modalMobileToggle) {
        this.modalMobileToggle.checked = this.mobileControls.enabled;
      }
      this.canvas?.focus?.();

      // Start Connection Health Monitor scoped to this player's session
      if (Number.isFinite(Number(serverGraphics?.reconnectGraceMs)) && Number(serverGraphics.reconnectGraceMs) > 0) {
        this.connectionMonitor.maxReconnectAttempts = Math.max(
          3,
          Math.min(60, Math.ceil(Number(serverGraphics.reconnectGraceMs) / 2500))
        );
      }
      this.connectionMonitor.statusEndpoint = `/api/game/status?sessionId=${encodeURIComponent(this.session.sessionId)}`;
      this.connectionMonitor.start();

      this._setProgress(100, 'ENTRANDO EM ATREIA...');
      setTimeout(() => {
        this._fadeLoadingScreen();
      }, 600);

      this._startupInProgress = false;
      this._startupCompleted = true;
      console.log('[Aion Web] Authentic Aion Classic Engine Viewport Active.');
    } catch (err) {
      this._startupInProgress = false;
      console.error('[Aion Web] Startup Error:', err);
      this._setProgress(0, 'ERRO DE INICIALIZAÇÃO: ' + err.message);
      if (this.loadingStatusText) this.loadingStatusText.style.color = '#ff334b';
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
  }

  /**
   * Handles isolated session exit / return-to-login when Version.dll intercepts an in-game Quit/Exit
   * without terminating the shared host Aion.bin process or disturbing other connected sessions (Requirement 8).
   */
  handleSessionRedirectToLogin(msg = {}) {
    console.log('[Aion Web] Session isolated exit -> Redirecting to Login screen:', msg);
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
    if (this.isAfk || !this.scene || this.isFullscreen()) return;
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

window.addEventListener('DOMContentLoaded', () => {
  const app = new AionApp();
  window.app = app;
  app.start();
});
