// frontend/js/ui/mobile/MobileDialogAdapter.js
// Touch-First Mobile Dialog Sheet Adapter, Cinematic Bottom NPC Dialog (0:10 reference),
// and Right Slide-Over Touch Menu Drawer (0:17 reference), driven by L10N/MOB mobile_dialog_rules.xml.

import { findXmlTagNode } from './MobileSkillArcController.js';
import { hydrateMobileGameIcon } from './MobileHudEditController.js';

const DRAWER_ICON_KEY = {
  inventory: 'bag', profile: 'profile', skills: 'skills', quests: 'quests',
  map: 'map', party: 'profile', legion: 'legion', friends: 'friends',
  mail: 'mail', broker: 'broker', devapass: 'quests', aionlook: 'skills',
  editHud: 'editHud', hudMode: 'hudMode', settings: 'settings', camera: 'camera'
};

export function isMobileRuntimeActive() {
  if (typeof window !== 'undefined' && window.aionApp?.platformInfo?.isMobile) return true;
  if (typeof document !== 'undefined' && (document.body?.classList?.contains?.('aion-mobile-hud-active') || document.body?.classList?.contains?.('aion-mobile-runtime'))) {
    return true;
  }
  return false;
}

export function readMobileDialogRules(wasmClient) {
  const tree = wasmClient?.uiScreens?.mobileDialogRules?.tree || null;
  const sheetNode = findXmlTagNode(tree, 'TouchSheet');
  const layoutNode = findXmlTagNode(sheetNode, 'Layout');
  const cinNode = findXmlTagNode(tree, 'CinematicBottom');
  const menuNode = findXmlTagNode(tree, 'MenuDrawer');
  return {
    loadedFromPak: Boolean(tree),
    singleWindowFocus: String(layoutNode?.attrs?.singleWindowFocus ?? 'true').toLowerCase() !== 'false',
    cinematicNpcDialog: Boolean(cinNode || true),
    menuColumns: Math.max(2, Number(findXmlTagNode(menuNode, 'Layout')?.attrs?.columns) || 3)
  };
}

const _mobSheetBoundWins = new WeakSet();

export function fitMobilePakDialog(el) {
  if (!el || typeof window === 'undefined') return 1.0;
  const vw = Math.max(320, window.visualViewport?.width || window.innerWidth || 844);
  const vh = Math.max(240, window.visualViewport?.height || window.innerHeight || 390);
  const rawW = Math.max(parseFloat(el.style?.width) || 0, el.offsetWidth || 0, 1);
  const rawH = Math.max(parseFloat(el.style?.height) || 0, el.offsetHeight || 0, 1);
  const fitScale = Math.max(0.32, Math.min(1.0, (vw - 20) / rawW, (vh - 12) / rawH));
  el.classList?.remove?.('aion-vfx-window-open');
  el.style.position = 'fixed';
  el.style.left = '50%';
  el.style.top = '50%';
  el.style.animation = 'none';
  el.style.transformOrigin = 'center center';
  el.style.transform = `translate(-50%, -50%) scale(${fitScale.toFixed(3)})`;
  return fitScale;
}

function _ensureMobileSheetResizeListener() {
  if (typeof window === 'undefined' || typeof document === 'undefined' || _mobSheetBoundWins.has(window)) return;
  _mobSheetBoundWins.add(window);
  const refitAll = () => {
    if (!isMobileRuntimeActive()) return;
    document.querySelectorAll?.('.cry-pak-dialog.aion-mob-sheet[data-pak-xml="true"]')?.forEach?.((node) => {
      fitMobilePakDialog(node);
    });
  };
  window.addEventListener?.('resize', refitAll);
  window.addEventListener?.('orientationchange', refitAll);
  window.visualViewport?.addEventListener?.('resize', refitAll);
}

/**
 * Adapts any opened CryEngine PAK window into a responsive touch-first sheet on Mobile.
 */
export function adaptOpenedDialogForMobile(cryUi, rec, screenKey = '') {
  if (!rec?.el || !isMobileRuntimeActive()) return false;
  const rules = readMobileDialogRules(cryUi?.wasm);
  const el = rec.el;

  // Dismiss any slide-over menu drawer backdrop so sheets open cleanly with zero background clutter
  if (typeof document !== 'undefined') {
    document.querySelectorAll?.('.aion-mob-drawer-backdrop')?.forEach?.((n) => n.remove?.());
  }

  // Enforce single-window focus on compact touch viewports so panels never stack messily
  if (rules.singleWindowFocus && cryUi?._gameplayWindows) {
    for (const [otherId] of [...cryUi._gameplayWindows.entries()]) {
      if (otherId !== rec.id && otherId !== 'cry-ui-dialog-window') {
        cryUi.closeGameplayWindow(otherId);
      }
    }
  }

  el.classList?.add?.('aion-mob-sheet');
  if (screenKey) el.dataset.mobScreen = screenKey;

  // Elevate strictly above Mobile HUD (3300) and Menu Drawer (3950)
  cryUi._zIndexCounter = Math.max(3980, (cryUi._zIndexCounter || 3980) + 1);
  el.style.zIndex = String(cryUi._zIndexCounter);

  // Preserve exact PAK XML pixel height/width (children are position:absolute) and scale cleanly into mobile viewport!
  if (typeof window !== 'undefined' && (el.dataset?.pakXml === 'true' || rec.isPakXml)) {
    if (el.dataset && el.dataset.pakXml !== 'true') el.dataset.pakXml = 'true';
    _ensureMobileSheetResizeListener();
    fitMobilePakDialog(el);
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => { if (el.isConnected) fitMobilePakDialog(el); });
    }
  }
  return true;
}

/**
 * Renders the authentic Asian Aion Mobile cinematic bottom-band NPC Dialog (0:10 reference),
 * preserving 100% real server dialog actions (sendDialogSelect / sendCloseDialog).
 */
export function renderCinematicNpcDialog(cryUi, vm) {
  if (!vm || typeof document === 'undefined' || !isMobileRuntimeActive()) return null;
  cryUi.closeGameplayWindow?.('cry-ui-dialog-window');

  const wrap = document.createElement('div');
  wrap.id = 'cry-ui-dialog-window';
  wrap.className = 'aion-mob-cinematic-dialog';
  cryUi._zIndexCounter = (cryUi._zIndexCounter || 3500) + 1;
  wrap.style.zIndex = String(cryUi._zIndexCounter);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'aion-mob-cin-close';
  closeBtn.title = 'Fechar';
  closeBtn.textContent = 'X';
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation?.();
    cryUi.closeGameplayWindow?.('cry-ui-dialog-window');
    cryUi.protocol?.sendCloseDialog?.(vm.targetObjectId);
  });

  const band = document.createElement('div');
  band.className = 'aion-mob-cin-band';

  const leftCol = document.createElement('div');
  leftCol.className = 'aion-mob-cin-text-col';

  const head = document.createElement('div');
  head.className = 'aion-mob-cin-speaker';
  head.textContent = vm.questTitle ? `${vm.npcTitle} — ${vm.questTitle}` : (vm.npcTitle || 'NPC');

  const divider = document.createElement('div');
  divider.className = 'aion-mob-cin-divider';

  const prose = document.createElement('div');
  prose.className = 'aion-mob-cin-prose';
  prose.textContent = vm.bodyText || '';

  leftCol.appendChild(head);
  leftCol.appendChild(divider);
  leftCol.appendChild(prose);

  const actionsCol = document.createElement('div');
  actionsCol.className = 'aion-mob-cin-actions';
  for (const act of (vm.actions || [])) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'aion-mob-cin-action-btn';
    btn.textContent = act.label;
    btn.addEventListener('click', (e) => {
      e.stopPropagation?.();
      globalThis.window?.aionApp?.androidBridge?.vibrate?.(12);
      if (/armaz|warehouse|deposito|legion.*bank/i.test(act.label || '') || act.actionId === 26 || act.actionId === 27 || act.actionId === 56) {
        cryUi._warehouseOpenRequested = true;
      }
      cryUi.protocol?.sendDialogSelect?.(
        vm.targetObjectId,
        act.actionId,
        act.rewardIndex || 0,
        vm.dialogPageId,
        vm.questId || 0,
        0
      );
    });
    actionsCol.appendChild(btn);
  }

  band.appendChild(leftCol);
  band.appendChild(actionsCol);
  wrap.appendChild(closeBtn);
  wrap.appendChild(band);

  document.body?.appendChild?.(wrap);
  if (!cryUi._gameplayWindows) cryUi._gameplayWindows = new Map();
  cryUi._gameplayWindows.set('cry-ui-dialog-window', { id: 'cry-ui-dialog-window', el: wrap, isMobileCinematic: true });
  return wrap;
}

/**
 * Toggles the authentic Right Slide-Over Touch Menu Drawer (0:17 reference) with >=64px tiles.
 */
export function toggleMobileMenuDrawer(cryUi, forceState = null) {
  if (typeof document === 'undefined') return null;
  const existing = document.getElementById('aion-mob-menu-drawer');
  const shouldOpen = forceState === null ? !existing : Boolean(forceState);
  if (!shouldOpen) {
    existing?.remove?.();
    return null;
  }
  if (existing) existing.remove();

  const rules = readMobileDialogRules(cryUi?.wasm);
  const backdrop = document.createElement('div');
  backdrop.id = 'aion-mob-menu-drawer';
  backdrop.className = 'aion-mob-drawer-backdrop';
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) backdrop.remove();
  });

  const panel = document.createElement('div');
  panel.className = 'aion-mob-drawer-panel';

  const header = document.createElement('div');
  header.className = 'aion-mob-drawer-header';
  const title = document.createElement('span');
  title.textContent = 'MENU DE ATREIA';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'aion-mob-drawer-close';
  closeBtn.textContent = 'X';
  closeBtn.addEventListener('click', () => backdrop.remove());
  header.appendChild(title);
  header.appendChild(closeBtn);

  const grid = document.createElement('div');
  grid.className = 'aion-mob-drawer-grid';
  grid.style.gridTemplateColumns = `repeat(${rules.menuColumns}, minmax(0, 1fr))`;

  const rawItems = [
    ['inventory', 'Inventário', () => cryUi?.toggleInventoryWindow?.(), 'default_inventory'],
    ['profile', 'Perfil', () => cryUi?.toggleProfileWindow?.(), 'cha_info'],
    ['skills', 'Habilidades', () => cryUi?.toggleSkillbookWindow?.(), 'cha_skill'],
    ['quests', 'Missões', () => cryUi?.toggleQuestWindow?.(), 'menu_mission'],
    ['map', 'Mapa-Múndi', () => cryUi?.toggleWorldMapWindow?.(), 'menu_map'],
    ['party', 'Grupo', () => cryUi?.togglePartyWindow?.(), 'menu_party'],
    ['legion', 'Legião', () => cryUi?.toggleLegionWindow?.(), 'menu_region'],
    ['friends', 'Amigos', () => cryUi?.toggleFriendsWindow?.(), 'menu_friend'],
    ['mail', 'Correio', () => cryUi?.toggleMailWindow?.(), 'etc_mail'],
    ['broker', 'Broker', () => cryUi?.toggleBrokerWindow?.(), 'default_exchange'],
    ['devapass', 'Passe Daeva', () => cryUi?.toggleDaevaPassWindow?.(), 'default_devapass'],
    ['aionlook', 'Aion Look', () => cryUi?.toggleAionLookShopWindow?.(), 'default_aionlook'],
    ['editHud', 'Editar HUD', () => cryUi?._mobileHud?.enterEditMode?.(), null],
    ['hudMode', 'HUD Desktop', () => cryUi?._mobileHudMode?.setMode?.('desktop'), null],
    ['settings', 'Opções', () => cryUi?.toggleOptionsWindow?.(), 'menu_setting'],
    ['camera', 'Câmera Livre', () => cryUi?.scene?.toggleFreeCamera?.(), null]
  ];
  const isBr = Boolean(cryUi?.protocol?.compat?.sessionState?.isBattleRoyale?.() || cryUi?.protocol?.compat?.sessionState?.gsid === 3);
  const brHiddenKeys = new Set(['legion', 'friends', 'mail', 'broker', 'aionlook']);
  const items = rawItems.filter(([iconKey, , , condKey]) => {
    if (isBr && brHiddenKeys.has(iconKey)) return false;
    if (condKey && typeof cryUi?.hudConditions?.evaluateStartButton === 'function') {
      const st = cryUi.hudConditions.evaluateStartButton(condKey);
      if (st?.state === 'HIDDEN') return false;
    }
    return true;
  });

  for (const [iconKey, label, action] of items) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'aion-mob-drawer-tile';
    tile.dataset.mobMenu = iconKey;
    const icoSpan = document.createElement('span');
    icoSpan.className = 'aion-mob-drawer-ico';
    hydrateMobileGameIcon(cryUi, icoSpan, DRAWER_ICON_KEY[iconKey] || iconKey);
    const lblSpan = document.createElement('span');
    lblSpan.className = 'aion-mob-drawer-lbl';
    lblSpan.textContent = label;
    tile.appendChild(icoSpan);
    tile.appendChild(lblSpan);
    tile.addEventListener('click', (e) => {
      e.stopPropagation?.();
      globalThis.window?.aionApp?.androidBridge?.vibrate?.(12);
      backdrop.remove();
      action();
    });
    grid.appendChild(tile);
  }

  const footer = document.createElement('div');
  footer.className = 'aion-mob-drawer-footer';
  const sysBtn = document.createElement('button');
  sysBtn.type = 'button';
  sysBtn.className = 'aion-mob-drawer-sys-btn';
  sysBtn.textContent = 'Menu do Sistema / Personagens';
  sysBtn.addEventListener('click', () => {
    backdrop.remove();
    cryUi?.toggleSystemMenuWindow?.();
  });
  footer.appendChild(sysBtn);

  panel.appendChild(header);
  panel.appendChild(grid);
  panel.appendChild(footer);
  backdrop.appendChild(panel);
  document.body?.appendChild?.(backdrop);
  return backdrop;
}
