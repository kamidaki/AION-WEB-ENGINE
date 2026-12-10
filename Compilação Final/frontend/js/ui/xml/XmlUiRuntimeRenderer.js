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
    this._disposed = false;
    this._reflowing = false;
    this._loadPromise = null;
    this._unsubBreath = null;
    this._breathEl = null;
    this._vfxBridge = options.vfxManager || null;
    this._bindBreathGauge();
  }

  _bindBreathGauge() {
    const store = this.cryUi?.hudStore;
    if (!store || typeof store.subscribe !== 'function' || this._unsubBreath) return;
    this._unsubBreath = store.subscribe((_v, snap) => {
      if (this._disposed || typeof document === 'undefined') return;
      const ratio = Number.isFinite(Number(snap?.breathRatio)) ? Math.max(0, Math.min(1, Number(snap.breathRatio))) : 1;
      const drowning = Boolean(snap?.isDrowning);
      const show = drowning || ratio < 0.995;
      if (!show) {
        if (this._breathEl) this._breathEl.style.display = 'none';
        return;
      }
      if (!this._breathEl) {
        const wrap = document.createElement('div');
        wrap.id = 'cry-ui-breath-gauge';
        wrap.style.cssText = 'position:fixed;left:50%;bottom:178px;transform:translateX(-50%);width:220px;height:14px;background:rgba(8,14,26,0.86);border:1px solid rgba(168,196,226,0.72);border-radius:3px;z-index:3420;pointer-events:none;overflow:hidden;box-shadow:0 2px 6px rgba(0,0,0,0.75);';
        const fill = document.createElement('div');
        fill.dataset.role = 'fill';
        fill.style.cssText = 'height:100%;width:100%;background:linear-gradient(90deg,#1c7ed6,#4dabf7);transition:width 0.1s linear;';
        const lbl = document.createElement('div');
        lbl.dataset.role = 'label';
        lbl.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;color:#eef6ff;text-shadow:0 1px 2px #000;';
        wrap.append(fill, lbl);
        document.body.appendChild(wrap);
        this._breathEl = wrap;
      }
      this._breathEl.style.display = 'block';
      const fill = this._breathEl.firstChild;
      const lbl = this._breathEl.lastChild;
      if (fill?.style) {
        fill.style.width = `${Math.round(ratio * 100)}%`;
        fill.style.background = drowning || ratio < 0.25
          ? 'linear-gradient(90deg,#c92a2a,#ff6b6b)'
          : 'linear-gradient(90deg,#1c7ed6,#4dabf7)';
      }
      if (lbl) lbl.textContent = drowning ? '0s' : `${Math.ceil(ratio * 60)}s`;
    }, ['isSwimming', 'breathRatio', 'isDrowning']);
  }

  setVisualEffectsManager(vfxManager) {
    this._vfxBridge = vfxManager || null;
  }

  async ensureLoaded() {
    if (this._disposed) return { ok: false, errors: [{ code: 'DISPOSED', message: 'Renderer disposed' }] };
    if (this.registry.loaded) {
      this.bindResponsiveEvents();
      return { ok: this.registry.validationErrors.length === 0 };
    }
    if (!this._loadPromise) {
      this._loadPromise = this.registry.loadFromManifest()
        .then((res) => {
          if (!this._disposed) this.bindResponsiveEvents();
          return res;
        })
        .catch((err) => ({ ok: false, errors: [{ code: 'LOAD_ERROR', message: err.message }] }))
        .finally(() => { this._loadPromise = null; });
    }
    return this._loadPromise;
  }

  bindResponsiveEvents() {
    if (this._disposed || this._boundResize || typeof window === 'undefined') return;
    this._boundResize = () => {
      if (typeof requestAnimationFrame === 'function') {
        if (this._rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._rafId);
        this._rafId = requestAnimationFrame(() => {
          this._rafId = 0;
          if (!this._disposed) this.applyResponsiveReflow();
        });
      } else if (!this._disposed) {
        this.applyResponsiveReflow();
      }
    };
    window.addEventListener('resize', this._boundResize, { passive: true });
    window.addEventListener('orientationchange', this._boundResize, { passive: true });
    window.visualViewport?.addEventListener?.('resize', this._boundResize, { passive: true });
  }

  dispose() {
    this._disposed = true;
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
    if (this._unsubBreath) {
      this._unsubBreath();
      this._unsubBreath = null;
    }
    if (this._breathEl) {
      this._breathEl.remove?.();
      this._breathEl = null;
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
    if (this._disposed || this._reflowing || !this.registry.loaded || typeof document === 'undefined') return null;
    this._reflowing = true;
    try {
    const vp = overrideViewport || this._detectViewport();
    const mobRootMounted = Boolean(document.getElementById('aion-mobile-hud-root'));
    const requestedMobile = vp.isMobile !== undefined ? Boolean(vp.isMobile) : false;
    const isMobile = requestedMobile && (mobRootMounted || !document.getElementById('cry-ui-inworld-hud'));
    const rawScale = Number(this.cryUi?.hudUiScale);
    const hudUiScale = (Number.isFinite(rawScale) && rawScale > 0) ? Math.max(0.5, Math.min(1.5, rawScale)) : 1.0;

    // Inspect desktop and mobile elements separately so hidden desktop IDs never shadow mobile elements
    const isVis = (el) => Boolean(el && !el.hidden && el.style?.display !== 'none');
    const deskTargetEl = document.getElementById('cry-ui-target-dialog');
    const mobTargetEl = document.getElementById('aion-mob-target-box');
    const deskCastEl = document.getElementById('cry-ui-castbar');
    const mobCastEl = document.getElementById('aion-mob-cast-bar');
    const chainEl = document.getElementById('cry-ui-chain-popup');
    const buffEl = document.getElementById('cry-ui-buff-strip');
    const tgtBuffEl = document.getElementById('cry-ui-target-buff-strip');
    const visibilityMap = {
      target_info_cluster: isVis(deskTargetEl),
      mob_target_box: isVis(mobTargetEl),
      cast_bar_cluster: isVis(deskCastEl),
      mob_cast_bar: isVis(mobCastEl),
      chain_proc_cluster: Boolean(isVis(chainEl) && chainEl.childElementCount > 0),
      player_buff_cluster: isVis(buffEl),
      target_buff_cluster: isVis(tgtBuffEl)
    };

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
    this.cryUi?.hudStore?.patch?.({
      uiScale: solution.scale,
      profileId: solution.profileId,
      orientation: solution.orientation,
      runtimeMode: isMobile ? 'mobile' : 'desktop',
      viewportWidth: vp.width,
      viewportHeight: vp.height
    });

    // Keep any open gameplay dialogs safely clamped within viewport on continuous resize!
    this._clampOpenGameplayDialogs(vp.width, vp.height);

    return solution;
    } finally {
      this._reflowing = false;
    }
  }

  _applyDesktopSolution(solution) {
    const hud = document.getElementById('cry-ui-inworld-hud');
    if (!hud) return;
    hud.dataset.xmlProfile = solution.profileId;
    hud.dataset.xmlScale = String(solution.scale);
    hud.style.setProperty('--aion-desktop-scale', String(solution.scale));

    // Reposition key XML-anchored clusters cleanly without destroying PAK widget sub-coordinates
    const shiftCluster = (el, rect) => {
      if (!el || !rect) return;
      el.dataset.xmlElement = rect.id;
      el.dataset.xmlScale = String(solution.scale);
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

    if (solution.rects && typeof solution.rects.entries === 'function') {
      for (const [id, rect] of solution.rects.entries()) {
        if (!rect) continue;
        const cssKey = String(id).replace(/[^a-z0-9_-]/gi, '-');
        hud.style.setProperty(`--aion-xml-${cssKey}-x`, `${Math.round(rect.x)}px`);
        hud.style.setProperty(`--aion-xml-${cssKey}-y`, `${Math.round(rect.y)}px`);
        hud.style.setProperty(`--aion-xml-${cssKey}-w`, `${Math.round(rect.w)}px`);
        hud.style.setProperty(`--aion-xml-${cssKey}-h`, `${Math.round(rect.h)}px`);
        if (rect.domId) {
          const el = document.getElementById(rect.domId);
          if (el) shiftCluster(el, rect);
        }
      }
    }

    const expRect = solution.rects.get('exp_bar_cluster');
    const expEl = hud.querySelector('.cry-ui-exp-bar-root');
    if (expEl && expRect) {
      expEl.style.height = `${expRect.h}px`;
      expEl.style.zIndex = String(expRect.zIndex);
    }

    const qTrackerRect = solution.rects.get('quest_tracker_cluster');
    const qTrackerEl = document.getElementById('cry-ui-quest-tracker');
    const qParentIsLocal = qTrackerEl?.parentElement?.dataset?.localDialog === '1';
    if (qTrackerEl && qTrackerRect) {
      if (!qParentIsLocal) {
        qTrackerEl.style.top = `${qTrackerRect.y}px`;
        qTrackerEl.style.right = `${Math.max(8, solution.viewport.width - (qTrackerRect.x + qTrackerRect.w))}px`;
        qTrackerEl.style.maxHeight = `${qTrackerRect.h}px`;
      }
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
  }

  _applyMobileSolution(solution) {
    const mobRoot = document.getElementById('aion-mobile-hud-root');
    if (!mobRoot) return;
    mobRoot.dataset.orientation = solution.orientation;
    mobRoot.dataset.xmlProfile = solution.profileId;
    mobRoot.dataset.xmlScale = String(solution.scale);
    mobRoot.style.setProperty('--aion-mob-scale', String(solution.scale));
    mobRoot.classList.toggle('is-portrait', solution.orientation === 'portrait');
    mobRoot.classList.toggle('is-landscape', solution.orientation === 'landscape');

    if (solution.rects && typeof solution.rects.entries === 'function') {
      for (const [id, rect] of solution.rects.entries()) {
        if (!rect) continue;
        const cssKey = String(id).replace(/[^a-z0-9_-]/gi, '-');
        mobRoot.style.setProperty(`--aion-xml-${cssKey}-x`, `${Math.round(rect.x)}px`);
        mobRoot.style.setProperty(`--aion-xml-${cssKey}-y`, `${Math.round(rect.y)}px`);
        mobRoot.style.setProperty(`--aion-xml-${cssKey}-w`, `${Math.round(rect.w)}px`);
        mobRoot.style.setProperty(`--aion-xml-${cssKey}-h`, `${Math.round(rect.h)}px`);
        if (rect.domId) {
          const el = document.getElementById(rect.domId);
          if (el) {
            el.dataset.xmlElement = rect.id || id;
            el.dataset.xmlScale = String(solution.scale);
            if (Number.isFinite(rect.zIndex)) el.style.zIndex = String(rect.zIndex);
            if (el.dataset.xmlAnchored === 'box') {
              el.style.left = `${Math.round(rect.x)}px`;
              el.style.top = `${Math.round(rect.y)}px`;
              el.style.width = `${Math.round(rect.w)}px`;
              el.style.height = `${Math.round(rect.h)}px`;
              el.style.right = 'auto';
              el.style.bottom = 'auto';
            }
          }
        }
      }
    }

    // Sync Mobile Skill Arc radius dynamically when orientation/viewport changes
    const arc = this.cryUi?._mobileHud?.skillArc;
    if (arc && solution.meta?.arcRadius && typeof arc.updateArcRadius === 'function') {
      arc.updateArcRadius(solution.meta.arcRadius);
    }
  }

  _clampOpenGameplayDialogs(vw, vh) {
    const wins = this.cryUi?._gameplayWindows;
    if (!wins) return;
    const updates = [];
    for (const rec of wins.values()) {
      const el = rec?.el;
      if (!el || !el.style) continue;
      if (el.style.transform && /translate/i.test(el.style.transform)) continue;
      const w = el.offsetWidth || parseFloat(el.style.width) || 400;
      const h = el.offsetHeight || parseFloat(el.style.height) || 320;
      const curL = parseFloat(el.style.left);
      const curT = parseFloat(el.style.top);
      updates.push({ el, w, h, curL, curT });
    }
    for (const u of updates) {
      if (Number.isFinite(u.curL)) u.el.style.left = `${Math.max(6, Math.min(Math.max(6, vw - u.w - 6), u.curL))}px`;
      if (Number.isFinite(u.curT)) u.el.style.top = `${Math.max(6, Math.min(Math.max(6, vh - u.h - 6), u.curT))}px`;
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
