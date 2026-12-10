// frontend/js/ui/dialogs/DialogWindowHost.js
// Shared PAK dialog window factory, caching, z-order stacking, refresh routing, DialogHtmlEngine & MapRadar accessors.

import { DialogHtmlEngine } from '../DialogHtmlEngine.js';
import { MapRadarWidget } from '../MapRadarWidget.js';
import { buildXmlDialogWindow } from '../CryPakDialogChrome.js';
import { adaptOpenedDialogForMobile } from '../mobile/MobileDialogAdapter.js';

export const dialogWindowHostMethods = {
  _getDialogEngine() {
    if (!this._dialogEngine) {
      this._dialogEngine = new DialogHtmlEngine(this.wasm, { tr: (k) => this.tr(k) });
    }
    return this._dialogEngine;
  },

  _getMapRadar() {
    if (!this._mapRadar) {
      this._mapRadar = new MapRadarWidget(this.wasm, { mapWorldSize: 3072 });
    }
    return this._mapRadar;
  },

  _resolveItemDisplayName(itemId, fallbackName = '') {
    const ov = itemId > 0 ? this.protocol?.templateOverrides?.get?.(Number(itemId)) : null;
    if (ov?.name) return String(ov.name);
    const tpl = itemId > 0 ? this.wasm?.lookupItemById?.(itemId) : null;
    if (tpl?.desc) {
      const s = this.wasm?.lookupString?.(tpl.desc) || this.tr(tpl.desc);
      if (s && s !== tpl.desc) return s;
    }
    return tpl?.name || fallbackName || (itemId ? `Item #${itemId}` : 'Item');
  },

  _interactWithTarget(target) {
    const objId = Number(target?.objectId || target?.serverObjId || 0);
    if (!objId || !this.protocol) return false;
    const hpPct = target?.hpPercent;
    if (hpPct !== undefined && Number(hpPct) <= 0) {
      return this.protocol.sendStartLoot?.(objId, 2) ?? false;
    }
    return this.protocol.sendShowDialog?.(objId) ?? false;
  },

  _getCachedDialogNode(screenKey) {
    const tree = this.wasm?.uiScreens?.[screenKey]?.tree || null;
    if (!tree) return null;
    return tree.tag === 'Dialog' ? tree : (tree.children?.find((c) => c.tag === 'Dialog') || null);
  },

  _setStaticWidgetText(widgets, name, text) {
    const el = widgets?.get?.(name);
    if (!el) return;
    const inner = el.querySelector?.('.cry-ui-widget-text') || el;
    inner.textContent = String(text ?? '');
  },

  _clearDialogHost(rec, host) {
    if (!host) return;
    // Never wipe rec.bodyHost when PAK XML chrome is mounted inside it
    if (rec?.isPakXml && host === rec.bodyHost) return;
    host.innerHTML = '';
  },

  _createPakDialogWindow(id, screenKey, xmlVirtualPath, fallbackTitle, opts = {}) {
    if (typeof document === 'undefined') return null;
    if (!this._gameplayWindows) this._gameplayWindows = new Map();
    const existing = this._gameplayWindows.get(id);
    if (existing?.el?.parentNode) existing.el.parentNode.removeChild(existing.el);

    const dialogNode = this._getCachedDialogNode(screenKey);
    const vw = typeof window !== 'undefined' ? (window.innerWidth || document.documentElement?.clientWidth || 1280) : 1280;
    const vh = typeof window !== 'undefined' ? (window.innerHeight || document.documentElement?.clientHeight || 720) : 720;

    // If XML wasn't preloaded yet (e.g. opened directly before preload finished), trigger async load & re-render
    if (!dialogNode && xmlVirtualPath && this.wasm?.decodeXmlFromPakAsync && !this._pendingDialogLoads?.has(screenKey)) {
      if (!this._pendingDialogLoads) this._pendingDialogLoads = new Set();
      this._pendingDialogLoads.add(screenKey);
      this._ensureDialogTree(screenKey, xmlVirtualPath)
        .then((tree) => (tree ? this.prepareUiAssets(tree).then(() => tree) : null))
        .then((tree) => {
          this._pendingDialogLoads.delete(screenKey);
          if (tree && this._gameplayWindows?.has(id) && typeof opts.onAsyncHydrated === 'function') {
            opts.onAsyncHydrated();
          }
        })
        .catch(() => { this._pendingDialogLoads?.delete(screenKey); });
    }

    const zIndex = ++this._zIndexCounter;
    let rec = null;
    let closedNotified = false;
    const notifyCloseOnce = () => {
      if (closedNotified || rec?._closedNotified) return;
      closedNotified = true;
      if (rec) rec._closedNotified = true;
      if (typeof opts.onClose === 'function') {
        try { opts.onClose(); } catch {}
      }
    };
    rec = buildXmlDialogWindow(this, {
      id,
      dialogNode,
      titleText: fallbackTitle,
      fallbackWidth: opts.fallbackWidth || 460,
      fallbackHeight: opts.fallbackHeight || 480,
      viewportW: vw,
      viewportH: vh,
      draggable: opts.draggable !== false,
      zIndex,
      skipNames: opts.skipNames || null,
      allowVisibleNames: opts.allowVisibleNames || null,
      extraClass: opts.extraClass || '',
      tabs: opts.tabs || null,
      activeTab: opts.activeTab || '',
      onClose: opts.onClose ? notifyCloseOnce : null,
      onButtonClick: opts.onButtonClick || null,
      onTabChange: opts.onTabChange || null,
      onWidgetCreated: opts.onWidgetCreated || null
    });
    if (!rec) return null;
    rec._onClose = opts.onClose || null;
    rec._closedNotified = closedNotified;

    rec.el.addEventListener?.('mousedown', () => {
      rec.el.style.zIndex = String(++this._zIndexCounter);
    });

    document.body.appendChild(rec.el);
    this._gameplayWindows.set(id, rec);
    adaptOpenedDialogForMobile(this, rec, screenKey);
    if (!existing && !rec.el.classList?.contains?.('aion-mob-sheet')) {
      this.xmlUi?.triggerUiEffect?.('windowOpen', rec.el);
    }
    if (!existing) {
      this.scene?.soundBridge?.playUiSfx?.('window_open', 0.32);
    }
    return rec;
  },

  closeGameplayWindow(id) {
    this.tooltipManager?.hide?.();
    this.inventoryController?.closeContextMenu?.();
    const rec = this._gameplayWindows?.get(id);
    this._gameplayWindows?.delete(id);
    if (rec?.el?.parentNode) {
      rec.el.parentNode.removeChild(rec.el);
      this.scene?.soundBridge?.playUiSfx?.('window_close', 0.28);
    }
    if (rec && typeof rec._onClose === 'function' && !rec._closedNotified) {
      rec._closedNotified = true;
      try { rec._onClose(); } catch {}
    }
    if (id === 'cry-ui-worldmap-modal') {
      this._mapRadar?.toggleFullMap?.(false);
    } else if (id === 'cry-ui-alphamap-window') {
      this._mapRadar?.detachTransparentMapCanvas?.();
    }
  },

  closeAllGameplayWindows() {
    this.tooltipManager?.hide?.();
    this.inventoryController?.closeContextMenu?.();
    if (this._gameplayWindows) {
      for (const id of [...this._gameplayWindows.keys()]) {
        this.closeGameplayWindow(id);
      }
    }
    if (this._partyPanelEl?.parentNode) {
      this._partyPanelEl.parentNode.removeChild(this._partyPanelEl);
    }
    this._partyPanelEl = null;
    this._mapRadar?.toggleFullMap?.(false);
    this._mapRadar?.detachTransparentMapCanvas?.();
    this.dismissQuestionModal();
    this.dismissCutsceneOverlay();
    this.dismissReviveDialog();
    this.dismissMessageBox();
  },

  refreshOpenGameplayWindows(kind = null) {
    if (!kind || kind === 'inventory') {
      this.prewarmInventoryIcons?.().catch?.(() => {});
      this._mobileHud?.skillArc?.syncInventoryPotion?.();
    }
    if (!this._gameplayWindows) return;
    if ((!kind || kind === 'inventory') && this._gameplayWindows.has('cry-ui-inventory-window')) {
      this.renderInventoryWindow(this._inventoryTab || 'all');
    }
    if ((!kind || kind === 'profile') && this._gameplayWindows.has('cry-ui-profile-window')) {
      this.renderProfileWindow();
    }
    if ((!kind || kind === 'skills') && this._gameplayWindows.has('cry-ui-skillbook-window')) {
      this.renderSkillbookWindow(this._skillTab || 'active');
    }
    if ((!kind || kind === 'quests') && this._gameplayWindows.has('cry-ui-quest-window')) {
      this.renderQuestWindow(this._questTab || 'active');
    }
    if ((!kind || kind === 'legion') && this._gameplayWindows.has('cry-ui-legion-window')) {
      this.renderLegionWindow();
    }
    if ((!kind || kind === 'friends') && this._gameplayWindows.has('cry-ui-friends-window')) {
      this.renderFriendsWindow();
    }
    if ((!kind || kind === 'mail') && this._gameplayWindows.has('cry-ui-mail-window')) {
      this.renderMailWindow();
    }
    if ((!kind || kind === 'broker') && this._gameplayWindows.has('cry-ui-broker-window')) {
      this.renderBrokerWindow(this._brokerTab || 'search');
    }
    if ((!kind || kind === 'siege') && this._gameplayWindows.has('cry-ui-siege-window')) {
      this.renderSiegeWindow();
    }
    if ((!kind || kind === 'alliance') && this._gameplayWindows.has('cry-ui-alliance-window')) {
      this.renderAllianceWindow();
    }
    if ((!kind || kind === 'macros') && this._gameplayWindows.has('cry-ui-macro-window')) {
      this.toggleMacroWindow(true);
    }
  }

  // ---------- 1. Inventory / Cube ('I'/'B' -> ui/game/inventory_dialog.xml) ----------
};
