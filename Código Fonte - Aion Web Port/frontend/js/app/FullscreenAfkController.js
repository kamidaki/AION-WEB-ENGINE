// frontend/js/app/FullscreenAfkController.js
// Fullscreen toggle/visibility governance, mobile landscape orientation guard, and AFK power-saving lifecycle.

import { MobileControls } from '../ui/MobileControls.js';

export const fullscreenAfkMethods = {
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
  },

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
  },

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
  },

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
  },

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
        if (this.isAfk) this._resumeFromAfk();
        else this._resetAfkTimer();
      }, { passive: true });
    });

    timerResetEvents.forEach(evt => {
      window.addEventListener(evt, () => {
        if (!hasWindowFocus()) return;
        if (!this.isAfk) this._resetAfkTimer();
      }, { passive: true });
    });

    this._resetAfkTimer();
  },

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
  },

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
  },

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

    if (this.scene) this.scene.resumeRendering();
    if (this._handleAudioFocus) this._handleAudioFocus();
    this._resetAfkTimer();
    this.canvas?.focus?.();
  }
};
