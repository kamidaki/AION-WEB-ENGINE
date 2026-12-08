// frontend/js/ui/mobile/MobileDialogAdapter.js
// Touch-First Mobile Dialog Sheet Adapter, Cinematic Bottom NPC Dialog (0:10 reference),
// and Right Slide-Over Touch Menu Drawer (0:17 reference), driven by L10N/MOB mobile_dialog_rules.xml.

import { findXmlTagNode } from './MobileSkillArcController.js';

const MENU_SVGS = {
  inventory: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 8h12l1.2 12H4.8L6 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>',
  profile: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8" r="4"/><path d="M4 20c1.6-4 5-6 8-6s6.4 2 8 6"/></svg>',
  skills: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2l3 7h7l-5.5 4.2L18.5 21 12 16.5 5.5 21l2-7.8L2 9h7z"/></svg>',
  quests: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 3h12v18l-6-3-6 3V3z"/><path d="M9 8h6M9 12h4"/></svg>',
  map: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2V6z"/><path d="M9 4v14M15 6v14"/></svg>',
  party: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="8" r="3"/><circle cx="16.5" cy="9" r="2.5"/><path d="M3 19c1.2-3 3.4-4.5 6-4.5s4.8 1.5 6 4.5"/><path d="M14.5 14.5c2 0 4 1.2 5 3.5"/></svg>',
  legion: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3l7 3v5c0 4.6-3 8.2-7 10-4-1.8-7-5.4-7-10V6l7-3z"/></svg>',
  friends: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="8.5" cy="8" r="3"/><path d="M3 19c1-3 3-4.5 5.5-4.5S13 16 14 19"/><path d="M17 8v6M14 11h6"/></svg>',
  mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
  broker: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8"/><path d="M12 7v10M9.5 9.5c0-1 1.1-1.5 2.5-1.5s2.5.5 2.5 1.5-1 1.5-2.5 1.8-2.5.8-2.5 1.9 1.1 1.8 2.5 1.8 2.5-.6 2.5-1.6"/></svg>',
  settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.2a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.2a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3h.1a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.2a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8v.1a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.2a1.6 1.6 0 0 0-1.5 1z"/></svg>',
  camera: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 7h3l2-2h6l2 2h3v12H4V7z"/><circle cx="12" cy="13" r="3.5"/></svg>'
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

/**
 * Adapts any opened CryEngine PAK window into a responsive touch-first sheet on Mobile.
 */
export function adaptOpenedDialogForMobile(cryUi, rec, screenKey = '') {
  if (!rec?.el || !isMobileRuntimeActive()) return false;
  const rules = readMobileDialogRules(cryUi?.wasm);
  const el = rec.el;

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
  if (typeof window !== 'undefined' && el.dataset?.pakXml === 'true') {
    const vw = Math.max(320, window.innerWidth || 844);
    const vh = Math.max(240, window.innerHeight || 390);
    const rawW = parseFloat(el.style.width) || 440;
    const rawH = parseFloat(el.style.height) || 460;
    const fitScale = Math.max(0.55, Math.min(1.0, (vw - 24) / Math.max(1, rawW), (vh - 20) / Math.max(1, rawH)));
    el.style.position = 'fixed';
    el.style.left = '50%';
    el.style.top = '50%';
    el.style.transformOrigin = 'center center';
    el.style.transform = `translate(-50%, -50%) scale(${fitScale.toFixed(3)})`;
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

  const items = [
    ['inventory', 'Inventário', () => cryUi?.toggleInventoryWindow?.()],
    ['profile', 'Perfil', () => cryUi?.toggleProfileWindow?.()],
    ['skills', 'Habilidades', () => cryUi?.toggleSkillbookWindow?.()],
    ['quests', 'Missões', () => cryUi?.toggleQuestWindow?.()],
    ['map', 'Mapa-Múndi', () => cryUi?.toggleWorldMapWindow?.()],
    ['party', 'Grupo', () => cryUi?.togglePartyWindow?.()],
    ['legion', 'Legião', () => cryUi?.toggleLegionWindow?.()],
    ['friends', 'Amigos', () => cryUi?.toggleFriendsWindow?.()],
    ['mail', 'Correio', () => cryUi?.toggleMailWindow?.()],
    ['broker', 'Broker', () => cryUi?.toggleBrokerWindow?.()],
    ['settings', 'Opções', () => cryUi?.toggleOptionsWindow?.()],
    ['camera', 'Câmera Livre', () => cryUi?.scene?.toggleFreeCamera?.()]
  ];

  for (const [iconKey, label, action] of items) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'aion-mob-drawer-tile';
    tile.dataset.mobMenu = iconKey;
    tile.innerHTML = `<span class="aion-mob-drawer-ico">${MENU_SVGS[iconKey] || ''}</span><span class="aion-mob-drawer-lbl">${label}</span>`;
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
