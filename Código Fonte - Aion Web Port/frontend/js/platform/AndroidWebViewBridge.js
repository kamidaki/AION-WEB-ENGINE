// frontend/js/platform/AndroidWebViewBridge.js
// Runtime adapter for the APK Android WebView container (immersive mode, orientation, haptics, lifecycle & back button).

export class AndroidWebViewBridge {
  constructor(platformInfo = null) {
    this.platformInfo = platformInfo;
    this.active = Boolean(platformInfo?.isAndroidWebView);
    this._native = null;
    this._onBackHandler = null;
    this._onPauseHandler = null;
    this._onResumeHandler = null;
  }

  init({ onBack = null, onPause = null, onResume = null } = {}, env = null) {
    const win = env?.window ?? (typeof window !== 'undefined' ? window : null);
    this._onBackHandler = typeof onBack === 'function' ? onBack : null;
    this._onPauseHandler = typeof onPause === 'function' ? onPause : null;
    this._onResumeHandler = typeof onResume === 'function' ? onResume : null;
    this._native = win?.AionAndroidWebView || win?.AndroidWebViewBridge || null;
    this.active = Boolean(this.platformInfo?.isAndroidWebView || this._native);

    if (typeof document !== 'undefined' && document.documentElement && this.active) {
      document.documentElement.dataset.platformRuntime = 'android-webview';
    }

    if (win && this.active) {
      win.__aionAndroidLifecycle = {
        onBackPressed: () => {
          if (this._onBackHandler) {
            return Boolean(this._onBackHandler());
          }
          return false;
        },
        onAppPause: () => {
          this._onPauseHandler?.();
        },
        onAppResume: () => {
          this._onResumeHandler?.();
        }
      };
      this.enterImmersiveLandscape();
    }

    return {
      active: this.active,
      hasNativeInterface: Boolean(this._native)
    };
  }

  enterImmersiveLandscape() {
    try { this._native?.enterImmersiveMode?.(); } catch {}
    try { this._native?.setOrientation?.('landscape'); } catch {}
  }

  notifyGameReady() {
    try { this._native?.notifyGameReady?.(); } catch {}
  }

  vibrate(durationMs = 15) {
    const ms = Math.max(5, Math.min(80, Math.round(Number(durationMs) || 15)));
    try {
      if (this._native?.vibrate) {
        this._native.vibrate(ms);
        return true;
      }
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(ms);
        return true;
      }
    } catch {}
    return false;
  }
}

export default AndroidWebViewBridge;
