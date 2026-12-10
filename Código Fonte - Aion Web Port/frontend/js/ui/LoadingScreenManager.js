// public/js/ui/LoadingScreenManager.js
// AION WEB ENGINE — Authentic Client DDS Loading Screen & Transition Controller
// Renders official Splash01.bmp, cropped 16:9 loading_*.dds artwork (removing CryEngine's
// 2048x1024 right-edge power-of-two black padding), authentic loading_intro_progressbar.dds,
// localized Tips/Lore from strings/stringtable_tip.xml, and smooth CryEngine stage transitions.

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
  candidates.push('textures/loading/loading_intro01.dds');
  candidates.push('textures/loading/loading_ab1.dds');
  return candidates;
}

/**
 * CryEngine pads 16:9 loading artwork (~1820x1024) into 2048x1024 power-of-two DDS textures,
 * leaving a solid black strip on the right edge. Detects and returns the active content width.
 */
export function detectActiveArtworkWidth(rgbaData, width, height) {
  if (!rgbaData || !width || !height || width <= 64 || height <= 64) return width || 0;
  // Only crop power-of-two wider-than-16:9 textures (e.g. 2048x1024, 1024x512)
  if ((width / height) < 1.85) return width;
  const minAllowed = Math.floor(width * 0.72);
  const rowStep = Math.max(1, Math.floor(height / 32));
  let activeW = width;
  for (let x = width - 1; x >= minAllowed; x--) {
    let lit = false;
    for (let y = 0; y < height; y += rowStep) {
      const idx = (y * width + x) * 4;
      if (rgbaData[idx] > 10 || rgbaData[idx + 1] > 10 || rgbaData[idx + 2] > 10) {
        lit = true;
        break;
      }
    }
    if (lit) {
      activeW = x + 1;
      break;
    }
  }
  // If right edge has significant black padding (> 40px), return exact cropped width
  return (width - activeW) >= 40 ? activeW : width;
}

export class LoadingScreenManager {
  constructor({ loadingScreenEl = null, statusEl = null, progressBarEl = null, tipEl = null, curtainEl = null } = {}) {
    this.loadingScreenEl = loadingScreenEl || (typeof document !== 'undefined' ? document.getElementById('loading-screen') : null);
    this.statusEl = statusEl || (typeof document !== 'undefined' ? document.getElementById('loading-status-text') : null);
    this.progressBarEl = progressBarEl || (typeof document !== 'undefined' ? document.getElementById('loading-progress-bar') : null);
    this.tipEl = tipEl || (typeof document !== 'undefined' ? document.getElementById('loading-tip-text') : null);
    this.curtainEl = curtainEl || (typeof document !== 'undefined' ? document.getElementById('stage-transition-curtain') : null);
    this._urlCache = new Map();
    this._tips = [];
    this._tipsLoaded = false;
    this._progressTexApplied = false;
    this.activeArtworkPath = '';
    this._isVisible = false;
    this._currentProgress = 0;
    this._hideTimer = null;
    this._stageCurtainToken = 0;
    this._stageCurtainSafetyTimer = null;
    this._hasEmbeddedBarFrame = false;
    this._boundIntroResize = () => this._syncEmbeddedBarGeometry();
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this._boundIntroResize, { passive: true });
    }
  }

  _syncEmbeddedBarGeometry() {
    if (!this.loadingScreenEl || typeof window === 'undefined') return;
    const footer = this.loadingScreenEl.querySelector?.('.minimal-footer-loader');
    const track = this.progressBarEl?.parentElement;
    if (!footer || !track) return;
    if (!this._hasEmbeddedBarFrame) {
      this.loadingScreenEl.classList.remove('has-embedded-bar');
      footer.style.cssText = '';
      track.style.cssText = '';
      if (this.statusEl) this.statusEl.style.cssText = '';
      return;
    }
    this.loadingScreenEl.classList.add('has-embedded-bar');
    // Match exact cover-scaled 1820x1024 active artwork rect (painted bar interior: x=24.7%..74.7%, y=89.45%..90.85%)
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const imgW = 1820;
    const imgH = 1024;
    const scale = Math.max(vw / imgW, vh / imgH);
    const drawW = imgW * scale;
    const drawH = imgH * scale;
    const offX = (vw - drawW) * 0.5;
    const offY = (vh - drawH) * 0.5;
    const barLeft = Math.round(offX + drawW * 0.247);
    const barWidth = Math.round(drawW * 0.500);
    const barTop = Math.round(offY + drawH * 0.8955);
    const barHeight = Math.max(6, Math.round(drawH * 0.0130));
    footer.style.position = 'fixed';
    footer.style.left = `${barLeft}px`;
    footer.style.top = `${barTop}px`;
    footer.style.bottom = 'auto';
    footer.style.width = `${barWidth}px`;
    footer.style.maxWidth = 'none';
    footer.style.gap = '0';
    track.style.width = '100%';
    track.style.height = `${barHeight}px`;
    track.style.background = 'transparent';
    track.style.border = 'none';
    track.style.boxShadow = 'none';
    track.style.padding = '0';
    if (this.statusEl) {
      this.statusEl.style.position = 'absolute';
      this.statusEl.style.bottom = `${barHeight + 16}px`;
      this.statusEl.style.left = '0';
      this.statusEl.style.right = '0';
    }
  }

  showInitialSplash() {
    if (!this.loadingScreenEl || typeof document === 'undefined' || typeof Image === 'undefined') return;
    if (this.loadingScreenEl.classList.contains('has-client-artwork') || document.getElementById('splash-client-artwork')) return;
    const splashUrl = '/api/vfs/file?path=Textures/loading/Splash01.bmp';
    const img = new Image();
    img.onload = () => {
      if (!this.loadingScreenEl || this.activeArtworkPath) return;
      this.loadingScreenEl.style.backgroundImage =
        `radial-gradient(ellipse at center, rgba(0,0,0,0.0) 45%, rgba(0,0,0,0.72) 100%), url("${splashUrl}")`;
      this.loadingScreenEl.style.backgroundSize = 'contain';
      this.loadingScreenEl.style.backgroundPosition = 'center center';
      this.loadingScreenEl.style.backgroundRepeat = 'no-repeat';
      this.loadingScreenEl.classList.add('has-client-artwork', 'is-splash-bmp');
    };
    img.src = splashUrl;
  }

  _rgbaToDataUrl(decoded) {
    if (typeof document === 'undefined' || !decoded?.rgbaData || !decoded.width || !decoded.height) {
      return null;
    }
    try {
      const fullW = decoded.width;
      const fullH = decoded.height;
      const activeW = detectActiveArtworkWidth(decoded.rgbaData, fullW, fullH);
      const srcCanvas = document.createElement('canvas');
      srcCanvas.width = fullW;
      srcCanvas.height = fullH;
      const sctx = srcCanvas.getContext('2d');
      if (!sctx) return null;
      const imgData = new ImageData(new Uint8ClampedArray(decoded.rgbaData), fullW, fullH);
      sctx.putImageData(imgData, 0, 0);

      if (activeW > 0 && activeW < fullW) {
        const cropCanvas = document.createElement('canvas');
        cropCanvas.width = activeW;
        cropCanvas.height = fullH;
        const cctx = cropCanvas.getContext('2d');
        if (cctx) {
          cctx.drawImage(srcCanvas, 0, 0, activeW, fullH, 0, 0, activeW, fullH);
          return cropCanvas.toDataURL('image/jpeg', 0.92);
        }
      }
      return srcCanvas.toDataURL('image/jpeg', 0.92);
    } catch {
      return null;
    }
  }

  async loadTipsFromWasm(wasmClient) {
    if (this._tipsLoaded || !wasmClient?.decodeXmlFromPakAsync) return this._tips;
    this._tipsLoaded = true;
    try {
      const dec = await wasmClient.decodeXmlFromPakAsync('strings/stringtable_tip.xml');
      const nodes = dec?.tree?.children || [];
      for (const n of nodes) {
        const bodyNode = (n.children || []).find((c) => c.tag === 'body');
        const txt = String(bodyNode?.text || '').replace(/\\n/g, ' ').replace(/\s+/g, ' ').trim();
        if (txt && txt.length >= 12 && !/[\uAC00-\uD7AF]/.test(txt)) {
          this._tips.push(txt);
        }
      }
    } catch {}
    if (this._tips.length > 0 && this.tipEl && !this.tipEl.textContent) {
      this._showRandomTip();
    }
    return this._tips;
  }

  _showRandomTip() {
    if (!this.tipEl || this._tips.length === 0) return;
    const pick = this._tips[Math.floor(Math.random() * this._tips.length)];
    this.tipEl.textContent = pick;
    this.tipEl.style.display = 'block';
  }

  async _ensureProgressBarTexture(wasmClient) {
    if (this._progressTexApplied || !this.progressBarEl || !wasmClient) return;
    this._progressTexApplied = true;
    try {
      const barPath = 'textures/loading/loading_intro_progressbar.dds';
      await wasmClient.locateAndMountMissingPaks?.([barPath]);
      const dec = await wasmClient.loadDdsFromPakAsync?.(barPath);
      if (dec?.rgbaData && dec.width > 0 && dec.height > 0 && typeof document !== 'undefined') {
        const cv = document.createElement('canvas');
        cv.width = dec.width;
        cv.height = dec.height;
        const ctx = cv.getContext('2d');
        if (ctx) {
          ctx.putImageData(new ImageData(new Uint8ClampedArray(dec.rgbaData), dec.width, dec.height), 0, 0);
          const url = cv.toDataURL('image/png');
          this.progressBarEl.style.backgroundImage = `url("${url}")`;
          this.progressBarEl.style.backgroundSize = 'auto 100%';
          this.progressBarEl.style.backgroundRepeat = 'repeat-x';
        }
      }
    } catch {}
  }

  async applyClientLoadingArtwork(wasmClient, levelName = 'ci') {
    if (!wasmClient) return { ok: false, path: '' };
    const cacheKey = String(levelName || 'ci').toLowerCase();
    const candidates = resolveLoadingDdsCandidates(cacheKey);

    this.loadTipsFromWasm(wasmClient).catch(() => {});
    this._ensureProgressBarTexture(wasmClient).catch(() => {});

    if (this._urlCache.has(cacheKey)) {
      const cached = this._urlCache.get(cacheKey);
      this.activeArtworkPath = cached.path;
      this._applyBackgroundUrl(cached.url, cached.path);
      this._showRandomTip();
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
            this._applyBackgroundUrl(url, candidate);
            this._showRandomTip();
          }
          return { ok: true, path: candidate, width: decoded.width, height: decoded.height };
        }
      } catch {}
    }

    return { ok: false, path: '' };
  }

  _applyBackgroundUrl(dataUrl, artworkPath = '') {
    if (!this.loadingScreenEl || !dataUrl) return;
    this.loadingScreenEl.classList.remove('is-splash-bmp');
    this._hasEmbeddedBarFrame = /loading_intro\d*\.dds$/i.test(String(artworkPath || this.activeArtworkPath || ''));
    const grad = this._hasEmbeddedBarFrame
      ? ''
      : 'linear-gradient(to top, rgba(0,0,0,0.78) 0%, rgba(0,0,0,0.06) 24%, rgba(0,0,0,0.14) 100%), ';
    this.loadingScreenEl.style.backgroundImage = `${grad}url("${dataUrl}")`;
    this.loadingScreenEl.style.backgroundSize = 'cover';
    this.loadingScreenEl.style.backgroundPosition = 'center center';
    this.loadingScreenEl.style.backgroundRepeat = 'no-repeat';
    this.loadingScreenEl.classList.add('has-client-artwork', 'has-dds-artwork');
    this._syncEmbeddedBarGeometry();
  }

  showForLevel(wasmClient, levelName = 'ci', statusText = '') {
    if (this._hideTimer) {
      clearTimeout(this._hideTimer);
      this._hideTimer = null;
    }
    const alreadyShowing = Boolean(
      this._isVisible &&
      this.loadingScreenEl &&
      this.loadingScreenEl.style.display !== 'none' &&
      !this.loadingScreenEl.classList.contains('fading')
    );
    this._isVisible = true;
    if (this.loadingScreenEl) {
      this.loadingScreenEl.classList.remove('fading');
      this.loadingScreenEl.style.display = 'flex';
    }
    if (this.statusEl && statusText) {
      this.statusEl.textContent = statusText;
    }
    // Single coherent monotonic progress flow: never reset backwards to 18% when already showing a world transition
    const nextPct = alreadyShowing ? Math.max(18, this._currentProgress || 18) : 18;
    this._currentProgress = nextPct;
    if (this.progressBarEl) {
      this.progressBarEl.style.display = 'block';
      if (this.progressBarEl.parentElement) this.progressBarEl.parentElement.style.display = 'block';
      this.progressBarEl.style.width = `${nextPct}%`;
    }
    if (!alreadyShowing || !this.tipEl?.textContent) {
      this._showRandomTip();
    }
    if (wasmClient) {
      this._ensureProgressBarTexture(wasmClient).catch(() => {});
      this.applyClientLoadingArtwork(wasmClient, levelName).catch(() => {});
    }
  }

  beginStageTransition() {
    const el = this.curtainEl || (typeof document !== 'undefined' ? document.getElementById('stage-transition-curtain') : null);
    const token = ++this._stageCurtainToken;
    if (!el) return token;
    this.curtainEl = el;
    if (this._stageCurtainTimer) {
      clearTimeout(this._stageCurtainTimer);
      this._stageCurtainTimer = null;
    }
    if (this._stageCurtainSafetyTimer) {
      clearTimeout(this._stageCurtainSafetyTimer);
      this._stageCurtainSafetyTimer = null;
    }
    el.classList.remove('fading-out');
    el.style.transition = 'none';
    el.style.display = 'block';
    el.style.opacity = '1';
    this._stageCurtainSafetyTimer = setTimeout(() => {
      if (this._stageCurtainToken === token) this.endStageTransition(token, 240);
    }, 15000);
    if (this._stageCurtainSafetyTimer?.unref) this._stageCurtainSafetyTimer.unref();
    return token;
  }

  endStageTransition(token = null, fadeMs = 240) {
    const expectedToken = token != null ? token : this._stageCurtainToken;
    if (expectedToken !== this._stageCurtainToken) return;
    const el = this.curtainEl || (typeof document !== 'undefined' ? document.getElementById('stage-transition-curtain') : null);
    if (!el) return;
    this.curtainEl = el;
    if (this._stageCurtainSafetyTimer) {
      clearTimeout(this._stageCurtainSafetyTimer);
      this._stageCurtainSafetyTimer = null;
    }
    if (this._stageCurtainTimer) {
      clearTimeout(this._stageCurtainTimer);
      this._stageCurtainTimer = null;
    }
    const ms = Math.max(140, Number(fadeMs) || 240);
    const doFade = () => {
      if (expectedToken !== this._stageCurtainToken) return;
      el.style.transition = `opacity ${ms}ms cubic-bezier(0.25, 0.8, 0.25, 1)`;
      el.classList.add('fading-out');
      el.style.opacity = '0';
      this._stageCurtainTimer = setTimeout(() => {
        this._stageCurtainTimer = null;
        if (expectedToken === this._stageCurtainToken) {
          el.style.display = 'none';
          el.style.opacity = '0';
        }
      }, ms + 20);
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => requestAnimationFrame(doFade));
    } else {
      doFade();
    }
  }

  playStageTransition(durationMs = 360) {
    const token = this.beginStageTransition();
    this.endStageTransition(token, durationMs);
  }

  setProgress(pct, statusText = '', { allowRegress = false } = {}) {
    const raw = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
    const clamped = allowRegress ? raw : Math.max(this._currentProgress || 0, raw);
    this._currentProgress = clamped;
    if (this.progressBarEl) {
      this.progressBarEl.style.width = `${clamped}%`;
    }
    if (this.statusEl && statusText) {
      this.statusEl.textContent = statusText;
    }
  }

  hide() {
    this._isVisible = false;
    this._currentProgress = 0;
    if (!this.loadingScreenEl) return;
    this.loadingScreenEl.classList.add('fading');
    if (this._hideTimer) clearTimeout(this._hideTimer);
    this._hideTimer = setTimeout(() => {
      this._hideTimer = null;
      if (this.loadingScreenEl && this.loadingScreenEl.classList.contains('fading')) {
        this.loadingScreenEl.style.display = 'none';
      }
    }, 520);
  }
}

export default LoadingScreenManager;
