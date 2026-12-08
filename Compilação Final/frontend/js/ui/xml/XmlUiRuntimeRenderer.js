// frontend/js/ui/xml/XmlUiRuntimeRenderer.js
// Applies centralized XML UI definitions and continuous responsive reflow to live Desktop/Mobile HUD & Dialogs.

import { XmlUiRegistry } from './XmlUiRegistry.js';
import { solveXmlLayout, solveDialogRect } from './XmlUiLayoutSolver.js';

export class XmlUiRuntimeRenderer {
  constructor(cryUi, options = {}) {
    this.cryUi = cryUi || null;
    this.registry = options.registry || new XmlUiRegistry(options);
    this.lastSolution = null;
    this._rafId = 0;
    this._boundResize = null;
    this._initialized = false;
    this._vfxBridge = options.vfxManager || null;
  }

  setVisualEffectsManager(vfxManager) {
    this._vfxBridge = vfxManager || null;
  }

  async ensureLoaded() {
    if (this.registry.loaded) return { ok: this.registry.validationErrors.length === 0 };
    try {
      const res = await this.registry.loadFromManifest();
      this._initialized = true;
      this.bindResponsiveEvents();
      return res;
    } catch (err) {
      return { ok: false, errors: [{ code: 'LOAD_ERROR', message: err.message }] };
    }
  }

  bindResponsiveEvents() {
    if (this._boundResize || typeof window === 'undefined') return;
    this._boundResize = () => {
      if (this._rafId) cancelAnimationFrame(this._rafId);
      this._rafId = requestAnimationFrame(() => {
        this._rafId = 0;
        this.applyResponsiveReflow();
      });
    };
    window.addEventListener('resize', this._boundResize, { passive: true });
    window.addEventListener('orientationchange', this._boundResize, { passive: true });
    window.visualViewport?.addEventListener?.('resize', this._boundResize, { passive: true });
  }

  dispose() {
    if (this._rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._rafId);
      this._rafId = 0;
    }
    if (this._boundResize && typeof window !== 'undefined') {
      window.removeEventListener('resize', this._boundResize);
      window.removeEventListener('orientationchange', this._boundResize);
      window.visualViewport?.removeEventListener?.('resize', this._boundResize);
      this._boundResize = null;
    }
  }

  _readSafeAreaInsets() {
    if (typeof window === 'undefined' || typeof getComputedStyle !== 'function' || !document.documentElement) {
      return { top: 0, bottom: 0, left: 0, right: 0 };
    }
    const cs = getComputedStyle(document.documentElement);
    const px = (prop) => parseFloat(cs.getPropertyValue(prop)) || 0;
    return {
      top: px('--safe-area-top'),
      bottom: px('--safe-area-bottom'),
      left: px('--safe-area-left'),
      right: px('--safe-area-right')
    };
  }

  _detectViewport() {
    if (typeof window === 'undefined') return { width: 1920, height: 1080, isMobile: false };
    const width = Math.round(window.visualViewport?.width || window.innerWidth || document.documentElement?.clientWidth || 1920);
    const height = Math.round(window.visualViewport?.height || window.innerHeight || document.documentElement?.clientHeight || 1080);
    const isMobile = Boolean(
      window.aionApp?.platformInfo?.isMobile
      || document.body?.classList?.contains?.('aion-mobile-hud-active')
      || (Math.min(width, height) <= 520 && Math.max(width, height) <= 960)
    );
    return { width, height, isMobile };
  }

  applyResponsiveReflow(overrideViewport = null) {
    if (!this.registry.loaded || typeof document === 'undefined') return null;
    const vp = overrideViewport || this._detectViewport();
    const isMobile = vp.isMobile !== undefined ? Boolean(vp.isMobile) : false;
    const hudUiScale = Number(this.cryUi?.hudUiScale) || 1.0;

    // Build visibility map from live DOM so hidden optional clusters (e.g. target bar when no target) are accurate
    const visibilityMap = {};
    const targetEl = document.getElementById('cry-ui-target-dialog') || document.getElementById('aion-mob-target-box');
    const castEl = document.getElementById('cry-ui-castbar') || document.getElementById('aion-mob-cast-bar');
    const chainEl = document.getElementById('cry-ui-chain-popup');
    const buffEl = document.getElementById('cry-ui-buff-strip');
    const tgtBuffEl = document.getElementById('cry-ui-target-buff-strip');
    visibilityMap.target_info_cluster = Boolean(targetEl && targetEl.style.display !== 'none');
    visibilityMap.mob_target_box = Boolean(targetEl && targetEl.style.display !== 'none');
    visibilityMap.cast_bar_cluster = Boolean(castEl && castEl.style.display !== 'none');
    visibilityMap.mob_cast_bar = Boolean(castEl && castEl.style.display !== 'none');
    visibilityMap.chain_proc_cluster = Boolean(chainEl && chainEl.style.display !== 'none' && chainEl.childElementCount > 0);
    visibilityMap.player_buff_cluster = Boolean(buffEl && buffEl.style.display !== 'none');
    visibilityMap.target_buff_cluster = Boolean(tgtBuffEl && tgtBuffEl.style.display !== 'none');

    const solution = solveXmlLayout(this.registry, vp.width, vp.height, {
      isMobile,
      hudUiScale,
      safeArea: this._readSafeAreaInsets(),
      visibilityMap
    });
    this.lastSolution = solution;

    // Update root attributes & CSS layout variables (consumed by responsive HUD & Mobile Portrait/Landscape CSS)
    const docEl = document.documentElement;
    if (docEl) {
      docEl.dataset.uiProfile = solution.profileId;
      docEl.dataset.uiOrientation = solution.orientation;
      docEl.dataset.uiRuntime = isMobile ? 'mobile' : 'desktop';
      docEl.style.setProperty('--aion-hud-scale', String(solution.scale));
      if (solution.meta?.radarSize) {
        docEl.style.setProperty('--aion-radar-size', `${solution.meta.radarSize}px`);
      }
      if (solution.meta?.arcRadius) {
        docEl.style.setProperty('--aion-mob-arc-radius', `${solution.meta.arcRadius}px`);
      }
      if (solution.meta?.joystickSize) {
        docEl.style.setProperty('--aion-mob-joy-size', `${solution.meta.joystickSize}px`);
      }
      if (solution.meta?.minimapSize) {
        docEl.style.setProperty('--aion-mob-map-size', `${solution.meta.minimapSize}px`);
      }
    }

    // Apply layout attributes + geometry hooks to mounted elements
    if (isMobile) {
      this._applyMobileSolution(solution);
    } else {
      this._applyDesktopSolution(solution);
    }

    // Keep any open gameplay dialogs safely clamped within viewport on continuous resize!
    this._clampOpenGameplayDialogs(vp.width, vp.height);

    return solution;
  }

  _applyDesktopSolution(solution) {
    const hud = document.getElementById('cry-ui-inworld-hud');
    if (!hud) return;
    hud.dataset.xmlProfile = solution.profileId;
    hud.dataset.xmlScale = String(solution.scale);

    // Reposition key XML-anchored clusters cleanly without destroying PAK widget sub-coordinates
    const shiftCluster = (el, rect) => {
      if (!el || !rect) return;
      el.dataset.xmlElement = rect.id;
      el.style.zIndex = String(rect.zIndex);
      if (el.dataset.xmlAnchored === 'box') {
        el.style.left = `${rect.x}px`;
        el.style.top = `${rect.y}px`;
        el.style.width = `${rect.w}px`;
        el.style.height = `${rect.h}px`;
        el.style.right = 'auto';
        el.style.bottom = 'auto';
      }
    };

    const expRect = solution.rects.get('exp_bar_cluster');
    const expEl = hud.querySelector('.cry-ui-exp-bar-root');
    if (expEl && expRect) {
      expEl.style.height = `${expRect.h}px`;
      expEl.style.zIndex = String(expRect.zIndex);
    }

    const qTrackerRect = solution.rects.get('quest_tracker_cluster');
    const qTrackerEl = document.getElementById('cry-ui-quest-tracker');
    if (qTrackerEl && qTrackerRect) {
      qTrackerEl.style.top = `${qTrackerRect.y}px`;
      qTrackerEl.style.right = `${Math.max(8, solution.viewport.width - (qTrackerRect.x + qTrackerRect.w))}px`;
      qTrackerEl.style.maxHeight = `${qTrackerRect.h}px`;
      qTrackerEl.style.zIndex = String(qTrackerRect.zIndex);
    }

    const targetRect = solution.rects.get('target_info_cluster');
    const targetEl = document.getElementById('cry-ui-target-dialog');
    if (targetEl && targetRect) {
      targetEl.style.zIndex = String(targetRect.zIndex);
    }

    const chatRect = solution.rects.get('chat_cluster');
    const chatEl = this.cryUi?._chatWrapEl || hud.querySelector('[data-xml-dialog="chat_dialog"]');
    if (chatEl && chatRect) {
      chatEl.style.zIndex = String(chatRect.zIndex);
      if (chatEl.dataset.xmlAnchored === 'box') shiftCluster(chatEl, chatRect);
    }

    // Always enforce true bounding-box reflow on Desktop HUD (initial mount AND continuous resize)
    this.cryUi?.reflowDesktopHudClusters?.(solution);
    this._lastDesktopW = solution.viewport.width;
    this._lastDesktopH = solution.viewport.height;
  }

  _applyMobileSolution(solution) {
    const mobRoot = document.getElementById('aion-mobile-hud-root');
    if (!mobRoot) return;
    mobRoot.dataset.orientation = solution.orientation;
    mobRoot.dataset.xmlProfile = solution.profileId;
    mobRoot.classList.toggle('is-portrait', solution.orientation === 'portrait');
    mobRoot.classList.toggle('is-landscape', solution.orientation === 'landscape');

    // Sync Mobile Skill Arc radius dynamically when orientation/viewport changes
    const arc = this.cryUi?._mobileHud?.skillArc;
    if (arc && solution.meta?.arcRadius && typeof arc.updateArcRadius === 'function') {
      arc.updateArcRadius(solution.meta.arcRadius);
    }
  }

  _clampOpenGameplayDialogs(vw, vh) {
    const wins = this.cryUi?._gameplayWindows;
    if (!wins) return;
    for (const rec of wins.values()) {
      const el = rec?.el;
      if (!el || !el.style) continue;
      const w = el.offsetWidth || parseFloat(el.style.width) || 400;
      const h = el.offsetHeight || parseFloat(el.style.height) || 320;
      const curL = parseFloat(el.style.left);
      const curT = parseFloat(el.style.top);
      if (Number.isFinite(curL)) {
        el.style.left = `${Math.max(6, Math.min(Math.max(6, vw - w - 6), curL))}px`;
      }
      if (Number.isFinite(curT)) {
        el.style.top = `${Math.max(6, Math.min(Math.max(6, vh - h - 6), curT))}px`;
      }
    }
  }

  resolveDialogPosition(dialogId, viewportW, viewportH, options = {}) {
    return solveDialogRect(this.registry, dialogId, viewportW, viewportH, options);
  }

  triggerUiEffect(effectRefKey, targetEl, payload = {}) {
    const effectId = this.registry.getToken('effectsRef', effectRefKey, effectRefKey);
    if (this._vfxBridge && typeof this._vfxBridge.spawn === 'function') {
      return this._vfxBridge.spawn(effectId, { domain: 'ui', element: targetEl, ...payload });
    }
    return null;
  }

  getDiagnostics() {
    return {
      loaded: this.registry.loaded,
      theme: this.registry.theme,
      schemaVersion: this.registry.schemaVersion,
      tokenCount: this.registry.tokens.size,
      componentCount: this.registry.resolvedComponents.size,
      dialogCount: this.registry.dialogs.size,
      validationErrors: this.registry.validationErrors,
      lastSolution: this.lastSolution ? {
        profileId: this.lastSolution.profileId,
        orientation: this.lastSolution.orientation,
        scale: this.lastSolution.scale,
        viewport: this.lastSolution.viewport,
        collisions: this.lastSolution.collisions,
        outOfBounds: this.lastSolution.outOfBounds
      } : null
    };
  }
}
