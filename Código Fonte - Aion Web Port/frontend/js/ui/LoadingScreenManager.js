// public/js/ui/LoadingScreenManager.js
// AION WEB ENGINE — Authentic Client DDS Loading Screen Controller
// Extracts loading_XX.dds / loading_ci.dds from Textures/loading via CryEngine WASM
// without leaving hardcoded placeholder splashes over level transitions.

export function resolveLoadingDdsCandidates(levelName = 'ci') {
  const clean = String(levelName || 'ci').trim().toLowerCase();
  const candidates = [];
  if (clean && clean !== 'ci') {
    candidates.push(`textures/loading/loading_${clean}.dds`);
    if (/\d[a-z]$/i.test(clean)) {
      candidates.push(`textures/loading/loading_${clean.slice(0, -1)}.dds`);
    }
  }
  candidates.push('textures/loading/loading_ci.dds');
  candidates.push('textures/loading/loading_ab1.dds');
  return candidates;
}

export class LoadingScreenManager {
  constructor({ loadingScreenEl = null, statusEl = null, progressBarEl = null } = {}) {
    this.loadingScreenEl = loadingScreenEl || (typeof document !== 'undefined' ? document.getElementById('loading-screen') : null);
    this.statusEl = statusEl || (typeof document !== 'undefined' ? document.getElementById('loading-status-text') : null);
    this.progressBarEl = progressBarEl || (typeof document !== 'undefined' ? document.getElementById('loading-progress-bar') : null);
    this._urlCache = new Map();
    this.activeArtworkPath = '';
  }

  _rgbaToDataUrl(decoded) {
    if (typeof document === 'undefined' || !decoded?.rgbaData || !decoded.width || !decoded.height) {
      return null;
    }
    try {
      const canvas = document.createElement('canvas');
      canvas.width = decoded.width;
      canvas.height = decoded.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      const imgData = new ImageData(new Uint8ClampedArray(decoded.rgbaData), decoded.width, decoded.height);
      ctx.putImageData(imgData, 0, 0);
      return canvas.toDataURL('image/jpeg', 0.9);
    } catch {
      return null;
    }
  }

  async applyClientLoadingArtwork(wasmClient, levelName = 'ci') {
    if (!wasmClient) return { ok: false, path: '' };
    const cacheKey = String(levelName || 'ci').toLowerCase();
    const candidates = resolveLoadingDdsCandidates(cacheKey);

    if (this._urlCache.has(cacheKey)) {
      const cached = this._urlCache.get(cacheKey);
      this._applyBackgroundUrl(cached.url);
      this.activeArtworkPath = cached.path;
      return { ok: true, path: cached.path, cached: true };
    }

    try {
      if (typeof wasmClient.locateAndMountMissingPaks === 'function') {
        await wasmClient.locateAndMountMissingPaks(candidates);
      }
    } catch {}

    for (const candidate of candidates) {
      try {
        const decoded = await wasmClient.loadDdsFromPakAsync?.(candidate);
        if (decoded && decoded.width > 0 && decoded.height > 0 && decoded.rgbaData) {
          this.activeArtworkPath = candidate;
          const url = this._rgbaToDataUrl(decoded);
          if (url) {
            this._urlCache.set(cacheKey, { path: candidate, url });
            this._applyBackgroundUrl(url);
          }
          return { ok: true, path: candidate, width: decoded.width, height: decoded.height };
        }
      } catch {}
    }

    return { ok: false, path: '' };
  }

  _applyBackgroundUrl(dataUrl) {
    if (!this.loadingScreenEl || !dataUrl) return;
    this.loadingScreenEl.style.backgroundImage = `linear-gradient(to top, rgba(0,0,0,0.84) 0%, rgba(0,0,0,0.12) 40%, rgba(0,0,0,0.28) 100%), url("${dataUrl}")`;
    this.loadingScreenEl.style.backgroundSize = 'cover';
    this.loadingScreenEl.style.backgroundPosition = 'center center';
    this.loadingScreenEl.classList.add('has-client-artwork');
  }

  showForLevel(wasmClient, levelName = 'ci', statusText = '') {
    if (this.loadingScreenEl) {
      this.loadingScreenEl.classList.remove('fading');
      this.loadingScreenEl.style.display = 'flex';
    }
    if (this.statusEl && statusText) {
      this.statusEl.textContent = statusText;
    }
    if (this.progressBarEl) {
      this.progressBarEl.style.width = '18%';
    }
    if (wasmClient) {
      this.applyClientLoadingArtwork(wasmClient, levelName).catch(() => {});
    }
  }

  setProgress(pct, statusText = '') {
    const clamped = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
    if (this.progressBarEl) {
      this.progressBarEl.style.width = `${clamped}%`;
    }
    if (this.statusEl && statusText) {
      this.statusEl.textContent = statusText;
    }
  }

  hide() {
    if (!this.loadingScreenEl) return;
    this.loadingScreenEl.classList.add('fading');
    setTimeout(() => {
      if (this.loadingScreenEl && this.loadingScreenEl.classList.contains('fading')) {
        this.loadingScreenEl.style.display = 'none';
      }
    }, 450);
  }
}

export default LoadingScreenManager;
