// frontend/js/app.js
// AION WEB PORT — Modular Web Client Orchestrator Bootstrap
// Composes HardwareDiagnostics, AudioGovernance, FullscreenAfkController, SettingsTelemetryController & StageTransitionController.

import { detectCapabilities, BackendType } from './ral/RAL.js';
import { ClientSession } from './security/ClientSession.js';
import { AssetCache } from './storage/AssetCache.js';
import { AssetPreloadManager } from './storage/AssetPreloadManager.js';
import { AionScene } from './scene/AionScene.js?v=etapa8';
import { installClientProtection } from './security/ClientProtection.js';
import { ConnectionMonitor } from './net/ConnectionMonitor.js';
import { MobileControls } from './ui/MobileControls.js';
import { CryEngineWasmClient } from './wasm/CryEngineWasmClient.js?v=etapa8';
import { resolveEngineProfile } from './profiles/EngineProfileRegistry.js';
import { GraphicsProfileManager } from './config/GraphicsProfileManager.js';
import { LoadingScreenManager } from './ui/LoadingScreenManager.js';
import { detectPlatformRuntime } from './platform/PlatformRuntimeDetector.js';
import { DiscordActivityBridge } from './platform/DiscordActivityBridge.js';
import { AndroidWebViewBridge } from './platform/AndroidWebViewBridge.js';
import {
  evaluateBrowserCompatibility,
  renderCompatibilityBlockerScreen
} from './app/BrowserCompatibilityGate.js';

import { hardwareDiagnosticsMethods } from './app/HardwareDiagnostics.js';
import { audioGovernanceMethods } from './app/AudioGovernance.js';
import { fullscreenAfkMethods } from './app/FullscreenAfkController.js';
import { settingsTelemetryMethods } from './app/SettingsTelemetryController.js';
import { stageTransitionMethods } from './app/StageTransitionController.js';
import { lobbyPreviewMethods } from './app/LobbyPreviewController.js';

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

    this.loadingScreen = document.getElementById('loading-screen');
    this.loadingStatusText = document.getElementById('loading-status-text');
    this.loadingProgressBar = document.getElementById('loading-progress-bar');
    this.loadingScreenManager = new LoadingScreenManager({
      loadingScreenEl: this.loadingScreen,
      statusEl: this.loadingStatusText,
      progressBarEl: this.loadingProgressBar
    });

    this.btnSettingsCorner = document.getElementById('btn-settings-corner');
    this.btnFullscreen = document.getElementById('btn-fullscreen-toggle');
    this.iconFullscreenEnter = document.getElementById('icon-fullscreen-enter');
    this.iconFullscreenExit = document.getElementById('icon-fullscreen-exit');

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

    this.orientationOverlay = document.getElementById('mobile-orientation-overlay');
    this.virtualPointerLayer = document.getElementById('virtual-pointer-layer');
    this.virtualCursor = document.getElementById('virtual-cursor');
    this.virtualTouchpad = document.getElementById('virtual-touchpad');

    this.blockerModal = document.getElementById('blocker-modal');
    this.btnTakeover = document.getElementById('btn-takeover');

    this.diagnosticModal = document.getElementById('diagnostic-modal');
    this.diagnosticItems = document.getElementById('diagnostic-items');
    this.btnDiagContinue = document.getElementById('btn-diag-continue');

    this.afkOverlay = document.getElementById('afk-idle-overlay');
    this.afkTimeoutMs = 30000;
    this.afkOverlayOpacity = 0.80;
    this.afkEnabled = false;
    this.afkOverlayForced = false;
    this.afkTimer = null;
    this.isAfk = false;

    this.platformInfo = detectPlatformRuntime();
    this.discordBridge = new DiscordActivityBridge(this.platformInfo);
    this.androidBridge = new AndroidWebViewBridge(this.platformInfo);
    this.compatibilityReport = null;
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.dataset.platformRuntime = this.platformInfo.runtime;
      document.body?.classList?.toggle?.('aion-mobile-runtime', Boolean(this.platformInfo.isMobile));
    }

    this.audioElements = new Set();
    this.audioContexts = new Set();
    this.mediaSavedStates = new WeakMap();
    this.audioMutedByFocus = false;
    this._lastHostAudioMuted = false;
    this._touchCapabilityDetected = MobileControls.hasTouchscreenCapability();

    this.connectionMonitor = new ConnectionMonitor({
      statusEndpoint: '/api/status',
      onDisconnect: (reason) => {
        console.warn('[AionApp] Disconnect hook triggered:', reason);
      },
      onReconnectSuccess: async () => {
        console.log('[AionApp] Connection restored. Resuming session and scene.');
        if (this.session && this.session.sessionId) {
          try { await this.session.heartbeat(); } catch {}
        }
        if (this.scene) this.scene.resumeRendering();
      }
    });

    this._loadSavedSettings();
    window.aionApp = this;
    window.app = this;
    this.discordBridge.init();
    this.androidBridge.init({
      onBack: () => {
        if (this.cryUi?.closeAllGameplayWindows) {
          this.cryUi.closeAllGameplayWindows();
          return true;
        }
        return false;
      },
      onPause: () => {
        this.scene?.pauseRendering?.();
        this._handleAudioFocus?.();
      },
      onResume: () => {
        this.scene?.resumeRendering?.();
        this.resumeAudio?.();
      }
    });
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

  _setProgress(pct, statusText) {
    pct = Math.max(0, Math.min(100, Math.round(pct)));
    if (this.loadingProgressBar) {
      this.loadingProgressBar.style.width = `${pct}%`;
    }
    if (this.loadingStatusText && statusText) {
      this.loadingStatusText.textContent = statusText;
    }
  }

  async start() {
    if (typeof window !== 'undefined') window.__aionAppBooted = true;
    this._startupInitiated = true;
    this._startupInProgress = true;
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
    }
    this.loadingScreenManager?.showInitialSplash?.();
    try {
      this._setProgress(15, 'INICIALIZANDO SUBSISTEMAS GRÁFICOS...');
      this.capabilities = await detectCapabilities();
      console.log('[Aion Web] Detected Capabilities:', this.capabilities);

      // Etapa 9 — Pre-boot Compatibility Gate (executes BEFORE heavy WASM/PAK loading)
      this.compatibilityReport = evaluateBrowserCompatibility(this.capabilities, {
        platform: this.platformInfo
      });
      if (!this.compatibilityReport.compatible) {
        this._startupInProgress = false;
        if (this.loadingScreen) this.loadingScreen.style.display = 'none';
        renderCompatibilityBlockerScreen(this.compatibilityReport);
        return;
      }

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
        if (gfxRes.ok) serverGraphics = await gfxRes.json();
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
      this.preloadManager = new AssetPreloadManager({ wasmClient: this.wasmClient, assetCache, maxConcurrent: 6 });
      this.wasmClient.preloadManager = this.preloadManager;
      if (typeof window !== 'undefined') window.assetPreloadManager = this.preloadManager;
      const sceneData = await this.wasmClient.discoverAndMountClientPaks((msg) => {
        this._setProgress(84, msg);
      });
      this.loadingScreenManager?.applyClientLoadingArtwork?.(this.wasmClient, 'intro01').catch(() => {});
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

      await this._initProtocolAndUi(mergedSceneData);
      this._bindTelemetryHotkeys();

      const hasTouch = Boolean(
        this.cryUi?.isMobileMode
        || this.platformInfo?.isMobile
        || this.platformInfo?.hasTouch
        || (typeof navigator !== 'undefined' && (navigator.maxTouchPoints || 0) > 0)
        || (typeof window !== 'undefined' && 'ontouchstart' in window)
      );
      this.mobileControls = hasTouch ? new MobileControls(this.scene) : null;
      window.mobileControls = this.mobileControls;
      this._syncTouchscreenSectionVisibility();
      if (this.modalMobileToggle) {
        this.modalMobileToggle.checked = Boolean(this.mobileControls?.enabled);
      }
      this.canvas?.focus?.();

      this.connectionMonitor.statusEndpoint = '/api/status';
      this.connectionMonitor.start();

      this._setProgress(100, 'AION WEB ENGINE PRONTA NO NAVEGADOR');
      setTimeout(() => {
        this._fadeLoadingScreen();
        // Warm shared water/cubemap/UI atlases asynchronously after first frame without blocking boot
        this.preloadManager?.scheduleBootCritical?.();
        this.preloadManager?.scheduleSharedWorld?.();
      }, 120);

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
}

Object.assign(
  AionApp.prototype,
  hardwareDiagnosticsMethods,
  audioGovernanceMethods,
  fullscreenAfkMethods,
  settingsTelemetryMethods,
  stageTransitionMethods,
  lobbyPreviewMethods
);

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
