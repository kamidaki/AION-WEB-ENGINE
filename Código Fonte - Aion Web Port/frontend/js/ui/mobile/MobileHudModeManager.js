// frontend/js/ui/mobile/MobileHudModeManager.js
// Allows mobile players to pick between the exclusive Mobile HUD (default) and the responsive
// Desktop HUD inside Options / Menu Drawer. In Desktop mode on mobile, gameplay is permitted ONLY
// in landscape (horizontal); opening in or rotating to portrait automatically pauses the engine
// and displays a full-screen rotate prompt until returned to landscape (or switched back to Mobile).

import { resolveEffectivePtLang } from '../dialogs/DefaultOptionsHelper.js';

const MODE_STORAGE_KEY = 'aion_mobile_hud_mode';

export class MobileHudModeManager {
  constructor(cryUi) {
    this.cryUi = cryUi;
    this.mode = this._readSavedMode();
    this.overlayEl = null;
    this.returnChipEl = null;
    this._boundCheck = null;
    this._attached = false;
  }

  _readSavedMode() {
    try {
      const v = typeof localStorage !== 'undefined' ? localStorage.getItem(MODE_STORAGE_KEY) : '';
      return v === 'desktop' ? 'desktop' : 'mobile';
    } catch {
      return 'mobile';
    }
  }

  _isPt() {
    return resolveEffectivePtLang(this.cryUi);
  }

  _isPortrait() {
    if (typeof window === 'undefined') return false;
    const vw = Number(window.visualViewport?.width || window.innerWidth || 0);
    const vh = Number(window.visualViewport?.height || window.innerHeight || 0);
    return vh > vw;
  }

  getMode() {
    return this.mode;
  }

  attach() {
    if (this._attached || typeof window === 'undefined') return;
    this._attached = true;
    this._boundCheck = () => this.enforceOrientationAndLayout();
    window.addEventListener('resize', this._boundCheck);
    window.addEventListener('orientationchange', this._boundCheck);
    try { window.screen?.orientation?.addEventListener?.('change', this._boundCheck); } catch { }
    this.applyMode(this.mode, true);
  }

  setMode(nextMode) {
    const clean = String(nextMode || '').toLowerCase() === 'desktop' ? 'desktop' : 'mobile';
    this.mode = clean;
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(MODE_STORAGE_KEY, clean);
    } catch { }
    this.applyMode(clean, true);
    return clean;
  }

  applyMode(mode = this.mode, reflow = true) {
    if (typeof document === 'undefined') return;
    const isDesktop = mode === 'desktop';
    const mobRoot = this.cryUi?._mobileHud?.root || document.getElementById('aion-mobile-hud-root');
    if (isDesktop) {
      this.cryUi?._mobileHud?.exitEditMode?.(false);
      document.getElementById('aion-mob-menu-drawer')?.remove?.();
      document.body.classList.remove('aion-mobile-hud-active');
      document.body.classList.add('aion-mobile-desktop-hud-mode');
      if (mobRoot) mobRoot.style.display = 'none';
      this._ensureReturnChip();
    } else {
      document.body.classList.remove('aion-mobile-desktop-hud-mode');
      document.body.classList.add('aion-mobile-hud-active');
      if (mobRoot) mobRoot.style.display = '';
      this._removeReturnChip();
      this._setPortraitPause(false);
    }
    this.enforceOrientationAndLayout(reflow);
  }

  _ensureReturnChip() {
    if (typeof document === 'undefined') return;
    if (this.returnChipEl && this.returnChipEl.isConnected) return;
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.id = 'aion-mob-return-mobile-chip';
    chip.className = 'aion-mob-return-mobile-chip';
    chip.textContent = this._isPt() ? 'HUD Mobile' : 'Mobile HUD';
    chip.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setMode('mobile');
    });
    document.body.appendChild(chip);
    this.returnChipEl = chip;
  }

  _removeReturnChip() {
    this.returnChipEl?.remove?.();
    this.returnChipEl = null;
  }

  _setPortraitPause(shouldPause) {
    const sc = this.cryUi?.scene;
    if (typeof document !== 'undefined' && document.body?.dataset) {
      if (shouldPause) document.body.dataset.aionDesktopPortraitLock = '1';
      else delete document.body.dataset.aionDesktopPortraitLock;
    }
    if (shouldPause) {
      if (sc) {
        sc._pausedForPortrait = true;
        if (typeof sc.pauseRendering === 'function') sc.pauseRendering();
        else sc.isPaused = true;
        sc.activeKeys?.clear?.();
        sc.clearPendingCombatIntent?.();
      }
      this._mountRotateOverlay();
    } else {
      this.overlayEl?.remove?.();
      this.overlayEl = null;
      if (sc && sc._pausedForPortrait) {
        sc._pausedForPortrait = false;
        if (typeof sc.resumeRendering === 'function') sc.resumeRendering();
        else {
          sc.isPaused = false;
          sc.lastFrameTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
          sc.lastSimTime = sc.lastFrameTime;
        }
      }
    }
  }

  _mountRotateOverlay() {
    if (typeof document === 'undefined') return;
    if (this.overlayEl && this.overlayEl.isConnected) return;
    const isPt = this._isPt();
    const ov = document.createElement('div');
    ov.id = 'aion-mob-rotate-overlay';
    ov.className = 'aion-mob-rotate-overlay';
    ov.setAttribute('role', 'alertdialog');
    ov.setAttribute('aria-modal', 'true');
    const card = document.createElement('div');
    card.className = 'aion-mob-rotate-card';
    const title = document.createElement('div');
    title.className = 'aion-mob-rotate-title';
    title.textContent = isPt ? 'Gire o dispositivo para a horizontal' : 'Rotate your device to landscape';
    const body = document.createElement('div');
    body.className = 'aion-mob-rotate-body';
    body.textContent = isPt
      ? 'O jogo foi pausado. No modelo de HUD Desktop em dispositivos móveis, jogue com a tela na horizontal.'
      : 'Game paused. Desktop HUD mode on mobile requires landscape orientation.';
    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'aion-mob-rotate-btn';
    backBtn.textContent = isPt ? 'Voltar para HUD Mobile' : 'Switch to Mobile HUD';
    backBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setMode('mobile');
    });
    card.appendChild(title);
    card.appendChild(body);
    card.appendChild(backBtn);
    ov.appendChild(card);
    document.body.appendChild(ov);
    this.overlayEl = ov;
  }

  enforceOrientationAndLayout(reflow = true) {
    if (this.mode === 'desktop') {
      const portrait = this._isPortrait();
      this._setPortraitPause(portrait);
      if (!portrait && typeof window !== 'undefined') {
        const vw = Math.max(480, window.innerWidth || 844);
        const vh = Math.max(280, window.innerHeight || 390);
        if (reflow) this.cryUi?.reflowDesktopHudClusters?.({ viewport: { width: vw, height: vh } });
        const hudEl = typeof document !== 'undefined' ? document.getElementById('cry-ui-inworld-hud') : null;
        if (hudEl) {
          const fit = Math.max(0.52, Math.min(1.0, vw / 1280, vh / 720));
          hudEl.style.setProperty('--aion-mob-desk-scale', fit.toFixed(3));
        }
      }
    } else {
      this._setPortraitPause(false);
    }
  }

  injectOptionsSelector(rec) {
    if (!rec?.el || typeof document === 'undefined') return;
    if (!document.body.classList.contains('aion-mobile-runtime')) return;
    const host = rec.el;
    host.querySelector?.('.aion-mob-hudmode-opt-row')?.remove?.();
    const isPt = this._isPt();
    const defEl = rec.widgets?.get?.('default');
    const okEl = rec.widgets?.get?.('ok');
    const sc = Number(rec.dialogRect?.scale) || 1;
    const defL = parseFloat(defEl?.style?.left), defW = parseFloat(defEl?.style?.width);
    const okL = parseFloat(okEl?.style?.left);
    const defRight = (Number.isFinite(defL) && Number.isFinite(defW)) ? (defL + defW) : Math.round(116 * sc);
    const okLeft = Number.isFinite(okL) ? okL : Math.round(359 * sc);
    const gap = okLeft - defRight;
    const fitInFooter = gap >= 210;
    const posCss = fitInFooter
      ? `left:${Math.round(defRight + 6)}px;width:${Math.round(gap - 12)}px;bottom:6px;height:28px;`
      : 'left:4px;right:4px;width:auto;top:100%;margin-top:4px;bottom:auto;height:28px;';
    const row = document.createElement('div');
    row.className = 'aion-mob-hudmode-opt-row';
    row.style.cssText = `position:absolute;${posCss}z-index:45;display:flex;align-items:center;justify-content:space-between;gap:4px;min-width:0;overflow:hidden;padding:2px 6px;border-radius:8px;border:none;background:linear-gradient(135deg,rgba(255,252,248,0.94),rgba(236,228,248,0.94));color:#241b30;font-size:10.5px;font-weight:700;box-shadow:0 2px 8px rgba(18,14,28,0.32);box-sizing:border-box;`;
    const lbl = document.createElement('label');
    lbl.htmlFor = 'aion-opt-hud-mode-select';
    lbl.title = isPt ? 'Modelo da HUD (Mobile)' : 'HUD Layout Model';
    lbl.setAttribute?.('aria-label', lbl.title);
    lbl.style.flexShrink = '0';
    lbl.textContent = 'HUD';
    const right = document.createElement('div');
    right.style.cssText = 'display:flex;align-items:center;gap:4px;min-width:0;flex:1 1 auto;justify-content:flex-end;';
    const sel = document.createElement('select');
    sel.id = 'aion-opt-hud-mode-select';
    sel.style.cssText = 'height:22px;min-height:22px;min-width:0;flex:1 1 auto;padding:0 5px;border-radius:6px;border:none;background:rgba(244,234,214,0.96);color:#1f1b24;font-weight:700;font-size:10px;line-height:20px;cursor:pointer;';
    for (const [val, txt] of [['mobile', 'HUD Mobile'], ['desktop', 'HUD Desktop']]) {
      const o = document.createElement('option');
      o.value = val;
      o.textContent = txt;
      if (this.mode === val) o.selected = true;
      sel.appendChild(o);
    }
    sel.addEventListener('change', () => this.setMode(sel.value));
    right.appendChild(sel);
    if (this.cryUi?._mobileHud) {
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.textContent = isPt ? 'Editar HUD' : 'Edit HUD';
      editBtn.style.cssText = 'height:22px;min-height:22px;flex-shrink:0;padding:0 7px;border-radius:6px;border:none;background:rgba(220,206,244,0.95);color:#1f1b24;font-weight:700;font-size:10px;white-space:nowrap;cursor:pointer;';
      editBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.cryUi?.closeGameplayWindow?.('cry-ui-options-window');
        if (this.mode === 'desktop') this.setMode('mobile');
        this.cryUi?._mobileHud?.enterEditMode?.();
      });
      right.appendChild(editBtn);
    }
    row.appendChild(lbl);
    row.appendChild(right);
    host.appendChild(row);
  }

  destroy() {
    if (this._boundCheck && typeof window !== 'undefined') {
      window.removeEventListener('resize', this._boundCheck);
      window.removeEventListener('orientationchange', this._boundCheck);
      try { window.screen?.orientation?.removeEventListener?.('change', this._boundCheck); } catch { }
    }
    this._attached = false;
    this._setPortraitPause(false);
    this._removeReturnChip();
    document.body?.classList?.remove?.('aion-mobile-desktop-hud-mode');
  }
}
