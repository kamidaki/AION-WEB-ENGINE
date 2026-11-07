// public/js/app.js
// Aion Classic 5.0 — Web Client Orchestrator
// Coordinates Minimal Loading Screen (Footer Progress Bar + Cinzel White Text),
// Hardware RAL, Single-Session Lock, Settings Modal, Zero-Delay WebSocket Input, and Mobile Orientation.

import { detectCapabilities, BackendType } from './ral/RAL.js';
import { WebGPUBackend } from './ral/WebGPUBackend.js';
import { WebGL2Backend } from './ral/WebGL2Backend.js';
import { WebGL1Backend } from './ral/WebGL1Backend.js';
import { ClientSession } from './security/ClientSession.js';
import { AssetCache } from './storage/AssetCache.js';
import { AionScene } from './scene/AionScene.js';
import { installClientProtection } from './security/ClientProtection.js';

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

    // Minimal Loading Screen DOM Elements (Requirement 1)
    this.loadingScreen = document.getElementById('loading-screen');
    this.loadingStatusText = document.getElementById('loading-status-text');
    this.loadingProgressBar = document.getElementById('loading-progress-bar');

    // Corner Settings & Floating Modal DOM Elements (Requirement 8)
    this.btnSettingsCorner = document.getElementById('btn-settings-corner');
    this.settingsModal = document.getElementById('settings-modal');
    this.settingsModalWindow = document.getElementById('settings-modal-window');
    this.settingsModalHeader = document.getElementById('settings-modal-header');
    this.btnCloseSettings = document.getElementById('btn-close-settings');
    this.btnCancelSettings = document.getElementById('btn-cancel-settings');
    this.btnSaveSettings = document.getElementById('btn-save-settings');
    this.modalGraphicsSelect = document.getElementById('modal-graphics-select');
    this.modalRendererSelect = document.getElementById('modal-renderer-select');
    this.mobilePointerGroup = document.getElementById('mobile-pointer-group');
    this.modalPointerToggle = document.getElementById('modal-pointer-toggle');

    // Mobile Orientation & Virtual Pointer Elements (Requirement 9)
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

    // Audio Governance (Requirement 7.2)
    this.audioElements = new Set();
    this.audioMutedByFocus = false;

    this._loadSavedSettings();
    this._bindEvents();
    this._initMobileOrientation();
    this._initAfkSystem();
    this._initAudioGovernance();
  }

  _loadSavedSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem('aion_user_settings') || '{}');
      if (saved.graphics && this.modalGraphicsSelect) {
        this.modalGraphicsSelect.value = saved.graphics;
      }
      if (saved.renderer && this.modalRendererSelect) {
        this.modalRendererSelect.value = saved.renderer;
      }
      if (typeof saved.pointer === 'boolean' && this.modalPointerToggle) {
        this.modalPointerToggle.checked = saved.pointer;
        if (this.virtualPointerLayer) {
          this.virtualPointerLayer.style.display = saved.pointer ? 'block' : 'none';
        }
      }
    } catch {}
  }

  _initAudioGovernance() {
    const registerAudio = (el) => {
      if (el instanceof HTMLMediaElement) {
        this.audioElements.add(el);
        if (this.audioMutedByFocus) el.muted = true;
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
      const isVisible = !document.hidden;
      const isFocused = document.hasFocus ? document.hasFocus() : true;
      const shouldMute = !isVisible || !isFocused || this.isAfk;

      if (!isVisible && this.scene) {
        this.scene.pauseRendering();
      } else if (isVisible && !this.isAfk && this.scene) {
        this.scene.resumeRendering();
      }

      this.audioMutedByFocus = shouldMute;

      this.audioElements.forEach(el => {
        try { el.muted = shouldMute; } catch {}
      });

      if (this.audioContext && this.audioContext.state !== 'closed') {
        if (shouldMute && this.audioContext.state === 'running') {
          this.audioContext.suspend().catch(() => {});
        } else if (!shouldMute && this.audioContext.state === 'suspended') {
          this.audioContext.resume().catch(() => {});
        }
      }
    };

    document.addEventListener('visibilitychange', this._handleAudioFocus);
    window.addEventListener('blur', this._handleAudioFocus);
    window.addEventListener('focus', this._handleAudioFocus);
    window.addEventListener('pagehide', () => {
      this.audioElements.forEach(el => { try { el.muted = true; } catch {} });
    });
  }

  _bindEvents() {
    // Open Settings Modal
    if (this.btnSettingsCorner) {
      this.btnSettingsCorner.addEventListener('click', () => {
        if (this.settingsModal) this.settingsModal.style.display = 'flex';
      });
    }

    // Close Settings Modal
    const closeModal = () => {
      if (this.settingsModal) this.settingsModal.style.display = 'none';
    };
    if (this.btnCloseSettings) this.btnCloseSettings.addEventListener('click', closeModal);
    if (this.btnCancelSettings) this.btnCancelSettings.addEventListener('click', closeModal);

    // Draggable Settings Modal Window
    if (this.settingsModalHeader && this.settingsModalWindow) {
      let isDraggingModal = false;
      let modalStartX = 0, modalStartY = 0;
      let winStartX = 0, winStartY = 0;

      this.settingsModalHeader.addEventListener('mousedown', (e) => {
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

    // Save Settings without restarting server game process (Requirement 7)
    if (this.btnSaveSettings) {
      this.btnSaveSettings.addEventListener('click', async () => {
        const graphics = this.modalGraphicsSelect ? this.modalGraphicsSelect.value : 'HIGH';
        const renderer = this.modalRendererSelect ? this.modalRendererSelect.value : 'AUTO';
        const pointer = this.modalPointerToggle ? this.modalPointerToggle.checked : false;

        localStorage.setItem('aion_user_settings', JSON.stringify({ graphics, renderer, pointer }));

        if (this.virtualPointerLayer) {
          this.virtualPointerLayer.style.display = pointer ? 'block' : 'none';
        }

        closeModal();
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

    // Diagnostic Modal Continue Button (Requirement 13/14)
    if (this.btnDiagContinue) {
      this.btnDiagContinue.addEventListener('click', () => {
        if (this.diagnosticModal) this.diagnosticModal.style.display = 'none';
        this._continueStartup();
      });
    }

    // Virtual Pointer Touchpad (Requirement 9)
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

          // Forward to scene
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
          // Tap to click at virtual pointer location
          const normX = curX / window.innerWidth;
          const normY = curY / window.innerHeight;
          this.scene._dispatchInputToHost({
            type: 'mousedown',
            button: 0,
            buttons: 1,
            normX,
            normY,
            timestamp: Date.now()
          });
          setTimeout(() => {
            this.scene._dispatchInputToHost({
              type: 'mouseup',
              button: 0,
              buttons: 0,
              normX,
              normY,
              timestamp: Date.now()
            });
          }, 50);
        }
      }, { passive: false });
    }
  }

  _initMobileOrientation() {
    const checkOrientation = () => {
      const isMobile = /Android|iPhone|iPad|iPod|webOS|Windows Phone/i.test(navigator.userAgent) || ('ontouchstart' in window);
      const isPortrait = window.innerHeight > window.innerWidth;

      if (this.mobilePointerGroup) {
        this.mobilePointerGroup.style.display = isMobile ? 'flex' : 'none';
      }

      if (isMobile && isPortrait) {
        if (this.orientationOverlay) this.orientationOverlay.style.display = 'flex';
        if (this.scene) this.scene.streamActive = false;
      } else {
        if (this.orientationOverlay) this.orientationOverlay.style.display = 'none';
        if (this.scene) this.scene.streamActive = true;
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

    // 1. Check Secure Context (LAN HTTP vs HTTPS)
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

    // 2. Hardware Acceleration and GPU Renderer
    let isSoftwareGpu = false;
    let rendererName = '';
    try {
      const probeCanvas = document.createElement('canvas');
      const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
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

    // 3. WebGPU / WebGL Support
    if (this.capabilities.webgpuAvailable) {
      diagItems.push({ label: 'API Gráfica', status: 'WebGPU (120 FPS Ativo)', warn: false });
    } else if (this.capabilities.webgl2Available) {
      diagItems.push({ label: 'API Gráfica', status: 'WebGL 2.0 Nativo', warn: false });
    } else {
      hasWarning = true;
      diagItems.push({ label: 'API Gráfica', status: 'WebGL 1.0 Legado (Atualize o Navegador)', warn: true });
    }

    // Populate UI
    if (this.diagnosticItems) {
      this.diagnosticItems.innerHTML = diagItems.map(item => `
        <div class="diag-item">
          <span class="diag-item-label">${item.label}:</span>
          <span class="diag-item-status ${item.warn ? 'diag-status-warn' : 'diag-status-ok'}">${item.status}</span>
        </div>
      `).join('');
    }

    // Show non-invasive recommendation if issues found and not yet dismissed in this tab
    const dismissed = sessionStorage.getItem('aion_diag_dismissed');
    if (hasWarning && !dismissed && this.diagnosticModal) {
      this.diagnosticModal.style.display = 'flex';
      sessionStorage.setItem('aion_diag_dismissed', '1');
      return false; // User will click continue to advance
    }

    return true;
  }

  async start() {
    try {
      // =========================================================================
      // STAGE 1: PROBING GPU & VALIDATING ENVIRONMENT (Requirement 13/14)
      // =========================================================================
      this._setProgress(15, 'INICIALIZANDO SUBSISTEMAS GRÁFICOS...');
      this.capabilities = await detectCapabilities();
      console.log('[Aion Web] Detected Capabilities:', this.capabilities);

      // Disable unavailable backend options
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
      if (!proceed) {
        return; // Paused until user clicks continue on diagnostic modal
      }

      await this._continueStartup();
    } catch (err) {
      console.error('[Aion Web] Startup Error:', err);
      this._setProgress(0, 'ERRO DE INICIALIZAÇÃO: ' + err.message);
      if (this.loadingStatusText) this.loadingStatusText.style.color = '#ff334b';
    }
  }

  async _continueStartup() {
    try {
      // =========================================================================
      // STAGE 2: MMORPG SINGLE-SESSION AUTHENTICATION & EXCLUSIVE LOCK
      // =========================================================================
      this._setProgress(35, 'AUTENTICANDO SESSÃO EXCLUSIVA...');
      if (!this.session) {
        this.session = new ClientSession({
          onDuplicateDetected: (err) => this._showBlockerModal(err),
          onSessionRevoked: (err) => this._showBlockerModal({ message: err.message || 'Sessão Revogada' }),
          onSessionAcquired: (sess) => {
            console.log('[Aion Web] Exclusive Session Granted:', sess.sessionId);
          }
        });
      }

      if (!this.session.sessionId) {
        const sessionRes = await this.session.acquire();
        if (!sessionRes.ok) {
          return;
        }
      }

      // =========================================================================
      // STAGE 3: AUTHENTIC CRYENGINE ASSET DOWNLOAD & INTEGRITY CACHE
      // =========================================================================
      this._setProgress(55, 'SINCRONIZANDO DADOS E CACHE DO JOGO...');

      const assetCache = new AssetCache({
        onProgress: (info) => {
          const mappedPct = 50 + Math.round(info.progress * 30);
          this._setProgress(mappedPct, (info.status || 'CARREGANDO RECURSOS...').toUpperCase());
        }
      });

      this.assets = await assetCache.loadAndVerifyAssets();

      // =========================================================================
      // STAGE 4: AUTONOMOUS AION HOST PROCESS INITIALIZATION (bin64\\Aion.bin)
      // =========================================================================
      this._setProgress(82, 'CONECTANDO AO CLIENTE DO JOGO...');

      try {
        const statusRes = await fetch('/api/game/status');
        const statusData = await statusRes.json();

        // Trigger autonomous launch if process is not running
        if (!statusData.process?.running) {
          this._setProgress(86, 'INICIANDO MOTOR NATIVO (AION.BIN)...');
          await fetch('/api/game/launch', { method: 'POST' });
        }
      } catch (e) {
        console.warn('[Aion Web] Host process bridge notice:', e.message);
      }

      // =========================================================================
      // STAGE 5: INITIALIZE SELECTED GRAPHICS BACKEND & VIEWPORT
      // =========================================================================
      this._setProgress(94, 'COMPILANDO SHADERS E CRIANDO VIEWPORT...');

      const savedSettings = JSON.parse(localStorage.getItem('aion_user_settings') || '{}');
      const targetBackendType = savedSettings.renderer && savedSettings.renderer !== 'AUTO'
        ? savedSettings.renderer
        : this.capabilities.recommendedBackend;

      await this._initBackend(targetBackendType);

      // Start Viewport Scene
      this.scene = new AionScene(this.canvas, this.activeBackend, this.assets, {
        sessionId: this.session.sessionId,
        engineMode: 'LIVE_GAME'
      });
      window.scene = this.scene;

      // =========================================================================
      // STAGE 6: FINALIZE LOADING & SMOOTH FADE TO GAME SCREEN (Requirement 1)
      // =========================================================================
      this._setProgress(100, 'ENTRANDO EM ATREIA...');

      // Fade loading screen smoothly into the game
      setTimeout(() => {
        this._fadeLoadingScreen();
      }, 600);

      console.log('[Aion Web] Authentic Aion Classic Engine Viewport Active.');
    } catch (err) {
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
    if (this.activeBackend) {
      this.activeBackend.dispose();
      this.activeBackend = null;
    }

    let backend = null;
    if (type === BackendType.WEBGPU && this.capabilities.webgpuAvailable) {
      try {
        backend = new WebGPUBackend(this.canvas);
        await backend.initialize();
        this.activeBackend = backend;
        this.activeBackendType = BackendType.WEBGPU;
        return;
      } catch (gpuErr) {
        console.warn('[Aion Web] WebGPU initialization failed, falling back to WebGL 2.0:', gpuErr);
        type = BackendType.WEBGL2;
      }
    }

    if (type === BackendType.WEBGL2 || (type === BackendType.WEBGPU && !this.capabilities.webgpuAvailable)) {
      try {
        backend = new WebGL2Backend(this.canvas);
        await backend.initialize();
        this.activeBackend = backend;
        this.activeBackendType = BackendType.WEBGL2;
        return;
      } catch (gl2Err) {
        console.warn('[Aion Web] WebGL2 initialization failed, falling back to WebGL 1.0:', gl2Err);
        type = BackendType.WEBGL1;
      }
    }

    backend = new WebGL1Backend(this.canvas);
    await backend.initialize();
    this.activeBackend = backend;
    this.activeBackendType = BackendType.WEBGL1;
  }

  async _initAfkSystem() {
    try {
      const res = await fetch('/api/config/afk');
      if (res.ok) {
        const data = await res.json();
        if (data.ok) {
          this.afkEnabled = data.enabled !== false;
          this.afkTimeoutMs = (data.timeoutSeconds || 30) * 1000;
          this.afkOverlayOpacity = data.overlayOpacity || 0.80;
        }
      }
    } catch {}

    if (!this.afkEnabled) return;

    if (this.afkOverlay) {
      this.afkOverlay.style.background = `rgba(0, 0, 0, ${this.afkOverlayOpacity})`;
      this.afkOverlay.addEventListener('click', () => {
        this._resumeFromAfk();
      });
    }

    const activityEvents = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'wheel'];
    const onUserActivity = () => {
      if (this.isAfk) {
        this._resumeFromAfk();
      } else {
        this._resetAfkTimer();
      }
    };

    activityEvents.forEach(evt => {
      window.addEventListener(evt, onUserActivity, { passive: true });
    });

    this._resetAfkTimer();
  }

  _resetAfkTimer() {
    if (!this.afkEnabled || this.isAfk) return;
    if (this.afkTimer) clearTimeout(this.afkTimer);
    this.afkTimer = setTimeout(() => {
      this._enterAfk();
    }, this.afkTimeoutMs);
  }

  _enterAfk() {
    if (this.isAfk || !this.scene) return;
    this.isAfk = true;
    console.log('[Aion Web] Inactivity detected (30s). Entering AFK/IDLE power-saving mode.');

    // 1. Pause Scene rendering and 0 FPS stream freeze
    this.scene.pauseRendering();

    // 2. Show AFK overlay
    if (this.afkOverlay) {
      this.afkOverlay.classList.remove('fade-out');
      this.afkOverlay.style.display = 'flex';
    }

    // Release pointer lock if active
    if (document.exitPointerLock && document.pointerLockElement) {
      try { document.exitPointerLock(); } catch {}
    }

    // Mute audio in AFK power-saving mode (Requirement 7.2)
    if (this._handleAudioFocus) this._handleAudioFocus();
  }

  _resumeFromAfk() {
    if (!this.isAfk) return;
    console.log('[Aion Web] User interaction detected. Resuming from AFK/IDLE mode.');

    // Smooth fade out
    if (this.afkOverlay) {
      this.afkOverlay.classList.add('fade-out');
      setTimeout(() => {
        if (this.afkOverlay && !this.isAfk) {
          this.afkOverlay.style.display = 'none';
        }
      }, 400);
    }

    // Resume rendering and streaming
    if (this.scene) {
      this.scene.resumeRendering();
    }

    this.isAfk = false;
    // Restore audio when resuming from AFK
    if (this._handleAudioFocus) this._handleAudioFocus();
    this._resetAfkTimer();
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
