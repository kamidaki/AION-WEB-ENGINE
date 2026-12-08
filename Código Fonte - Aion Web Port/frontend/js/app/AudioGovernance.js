// frontend/js/app/AudioGovernance.js
// WebAudio unlock, visibility/focus/AFK audio muting, fullscreen audio preservation, and session mute sync.

export const audioGovernanceMethods = {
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
  },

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
            if (!el.paused) el.pause();
          } else {
            const saved = this.mediaSavedStates.get(el);
            if (saved) {
              el.volume = typeof saved.volume === 'number' ? saved.volume : el.volume;
              el.muted = Boolean(saved.muted);
              this.mediaSavedStates.delete(el);
              if (saved.wasPlaying && el.paused) el.play().catch(() => {});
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
  },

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
};
