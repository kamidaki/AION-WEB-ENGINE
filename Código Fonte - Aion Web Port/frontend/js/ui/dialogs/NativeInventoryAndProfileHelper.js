// frontend/js/ui/dialogs/NativeInventoryAndProfileHelper.js
// Native Aion Classic 5.0 InventoryFitGrid (Version.dll inventory_fix.h parity),
// Daeva Pass Extra Cube (ui/game/inventory_devapass_dialog.xml), and Native Quest Tracker bullet (v4_quest_ind_bullet).

import { renderItemViewSlot } from '../CryPakDialogChrome.js';

/**
 * Exact Version.dll InventoryFitGrid layout math for Aion Classic 5.0 single-list 135-slot inventory_dialog.xml.
 * Reference: Version.dll inventory_fix.h (9 slots/row, 40px slot + 2px spacing = 42px pitch, 388x44 inventory_lock bar).
 */
export function computeInventoryFitGridLayout(cubeCap = 27) {
  const cap = Math.max(27, Math.min(135, Number(cubeCap) || 27));
  const unlockedRows = Math.ceil(cap / 9);
  const slotPitch = 42;
  const lockBarH = 44;
  const hasExtend = cap < 135;
  const unlockedH = unlockedRows * slotPitch;
  const extendY = unlockedH + 4;
  const showLock1 = cap <= 117;
  const lock1Y = extendY + lockBarH + 2;
  const totalListH = unlockedH + (hasExtend ? (lockBarH + 8) : 8) + (showLock1 ? (lockBarH + 4) : 0);
  const viewportListH = Math.min(344, Math.max(182, totalListH));
  return {
    cap,
    unlockedRows,
    slotPitch,
    lockBarH,
    hasExtend,
    unlockedH,
    extendY,
    showLock1,
    lock1Y,
    totalListH,
    viewportListH,
    needsScroll: totalListH > 344
  };
}

/**
 * Applies native Version.dll InventoryFitGrid sizing, native `extend` (inventory_lock) positioning,
 * Kinah coin alignment, and compact window sizing onto mounted `inventory_dialog.xml`.
 */
export function applyNativeInventoryFitGrid(renderer, rec, { cubeCap = 27, isPt = false } = {}) {
  if (!rec?.isPakXml || !rec.el) return null;
  const scale = rec.dialogRect?.scale || 1;
  const fit = computeInventoryFitGridLayout(cubeCap);

  const list0 = rec.widgets.get('list0');
  const inv0 = rec.widgets.get('inv0');
  const invCont = rec.widgets.get('inv_container');
  const invScr = rec.widgets.get('inv_scrollable');
  const invScrollBar = rec.widgets.get('inv_scroll');
  const bottomBar = rec.widgets.get('bottom');
  const extendBtn = rec.widgets.get('extend');
  const lock1El = rec.widgets.get('extend_lock1');
  const lock2El = rec.widgets.get('extend_lock2');
  const chargeBtn = rec.widgets.get('charge_btn');
  const moneyItem = rec.widgets.get('money_item');

  if (chargeBtn) chargeBtn.style.display = 'none';
  if (lock2El) lock2El.style.display = 'none';

  const scaledListH = Math.round(fit.totalListH * scale);
  const scaledViewH = Math.round(fit.viewportListH * scale);
  const lockHost = inv0 || list0 || invScr || rec.bodyHost;

  // Position native `extend` (preset="inventory_lock", 388x44 purple padlock bar) directly below unlocked rows
  if (extendBtn) {
    if (fit.hasExtend && lockHost) {
      if (extendBtn.parentNode !== lockHost) lockHost.appendChild(extendBtn);
      extendBtn.style.display = '';
      extendBtn.style.position = 'absolute';
      extendBtn.style.left = `${Math.round(5 * scale)}px`;
      extendBtn.style.top = `${Math.round(fit.extendY * scale)}px`;
      extendBtn.style.width = `${Math.round(388 * scale)}px`;
      extendBtn.style.height = `${Math.round(fit.lockBarH * scale)}px`;
      extendBtn.style.zIndex = '5';
      extendBtn.title = isPt ? 'Expandir Cubo (+9 espaços)' : 'Expand Cube (+9 slots)';
    } else {
      extendBtn.style.display = 'none';
    }
  }

  if (lock1El) {
    if (fit.showLock1 && lockHost) {
      if (lock1El.parentNode !== lockHost) lockHost.appendChild(lock1El);
      lock1El.style.display = '';
      lock1El.style.position = 'absolute';
      lock1El.style.left = `${Math.round(5 * scale)}px`;
      lock1El.style.top = `${Math.round(fit.lock1Y * scale)}px`;
      lock1El.style.width = `${Math.round(388 * scale)}px`;
      lock1El.style.height = `${Math.round(fit.lockBarH * scale)}px`;
      lock1El.style.zIndex = '4';
      lock1El.title = isPt ? 'Expansão de Cubo bloqueada' : 'Locked Cube Expansion';
    } else {
      lock1El.style.display = 'none';
    }
  }

  if (list0) {
    list0.style.height = `${Math.round(fit.unlockedH * scale + 6)}px`;
    list0.style.overflow = 'visible';
  }
  if (inv0) {
    inv0.style.height = `${scaledListH}px`;
  }
  if (invScr) {
    invScr.style.height = `${scaledViewH}px`;
    invScr.style.overflowY = fit.needsScroll ? 'auto' : 'hidden';
    invScr.style.overflowX = 'hidden';
  }
  if (invCont) {
    invCont.style.height = `${scaledViewH}px`;
  }
  if (invScrollBar) {
    invScrollBar.style.height = `${scaledViewH}px`;
    invScrollBar.style.display = fit.needsScroll ? '' : 'none';
  }

  const invContTop = parseFloat(invCont?.style?.top) || Math.round(3 * scale);
  const bottomTop = Math.round(invContTop + scaledViewH + 6);
  const bottomH = bottomBar ? (parseFloat(bottomBar.style?.height) || Math.round(60 * scale)) : Math.round(60 * scale);
  if (bottomBar) {
    bottomBar.style.top = `${bottomTop}px`;
  }
  if (moneyItem) {
    moneyItem.style.zIndex = '5';
    moneyItem.style.pointerEvents = 'none';
  }

  const clientTop = parseFloat(rec.body?.style?.top) || 24;
  const compactClientH = Math.round(bottomTop + bottomH + 8);
  const compactWinH = Math.round(clientTop + compactClientH + 6);
  if (rec.body) rec.body.style.height = `${compactClientH}px`;
  rec.el.style.height = `${compactWinH}px`;

  if (rec.el.classList?.contains?.('aion-mob-sheet') && typeof window !== 'undefined') {
    const vw = Math.max(320, window.innerWidth || 844);
    const vh = Math.max(240, window.innerHeight || 390);
    const rawW = parseFloat(rec.el.style.width) || 424;
    const fitScale = Math.max(0.55, Math.min(1.0, (vw - 24) / Math.max(1, rawW), (vh - 20) / Math.max(1, compactWinH)));
    rec.el.style.left = '50%';
    rec.el.style.top = '50%';
    rec.el.style.transform = `translate(-50%, -50%) scale(${fitScale.toFixed(3)})`;
  } else if (typeof window !== 'undefined') {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const invW = parseFloat(rec.el.style.width) || 424;
    const profWin = renderer._gameplayWindows?.get('cry-ui-profile-window')?.el;
    if (profWin) {
      const profL = parseFloat(profWin.style.left) || Math.round(vw * 0.52);
      rec.el.style.left = `${Math.max(12, Math.round(profL - invW - 12))}px`;
      rec.el.style.top = `${Math.max(24, Math.round(parseFloat(profWin.style.top) || 64))}px`;
    } else {
      rec.el.style.left = `${Math.max(18, Math.round(vw * 0.24 - invW * 0.5))}px`;
      rec.el.style.top = `${Math.max(48, Math.round((vh - compactWinH) * 0.34))}px`;
    }
  }

  return fit;
}

/**
 * Opens or closes the authentic native `ui/game/inventory_devapass_dialog.xml` (24-slot Daeva Pass Extra Cube)
 * docked seamlessly beside Inventory [I], replacing the synthetic CSS drawer & fake titlebar chevron.
 */
export function toggleDevaPassInventoryWindow(renderer, anchorInvEl = null) {
  const winId = 'cry-ui-inventory-devapass-window';
  if (renderer._gameplayWindows?.has(winId)) {
    renderer.closeGameplayWindow(winId);
    return false;
  }
  const isPt = /^bra$/i.test(renderer.wasm?.clientConfig?.activeLanguage || 'bra');
  const titleRaw = renderer._cleanDisplayText(renderer.tr('STR_DEVAPASS_ADVANCED_REWARD_INVENTORY_TITLE'));
  const badBrTitle = /preço definido/i.test(titleRaw || '');
  const title = (titleRaw && !/^STR_/i.test(titleRaw) && !badBrTitle)
    ? titleRaw
    : (isPt ? 'Cubo Extra (Passe Daeva)' : 'Daeva Pass: Extra Cube');

  const rec = renderer._createPakDialogWindow(
    winId,
    'inventoryDevapassDialog',
    'ui/game/inventory_devapass_dialog.xml',
    title,
    {
      fallbackWidth: 296,
      fallbackHeight: 286,
      onButtonClick: (item) => {
        if (item.name === 'sort') renderer.appendChatMessage?.({ message: isPt ? 'Cubo Extra ordenado.' : 'Extra Cube sorted.' });
      },
      onAsyncHydrated: () => toggleDevaPassInventoryWindow(renderer, anchorInvEl)
    }
  );
  if (!rec) return false;

  const isDevaPassActive = Boolean(renderer.protocol?.devaPassActive);
  const noticeOn = rec.widgets.get('notice_on');
  const noticeOff = rec.widgets.get('notice_off');
  if (noticeOn) noticeOn.style.display = isDevaPassActive ? '' : 'none';
  if (noticeOff) noticeOff.style.display = isDevaPassActive ? 'none' : '';
  const activeMsg = isPt ? 'Passe Daeva Ativo' : 'Daeva Pass Active';
  const lockedMsg = isPt ? 'Utilizável após desbloquear recompensa premium.' : 'Usable after unlocking premium reward.';
  renderer._setStaticWidgetText?.(rec.widgets, 'notice_title_activate', activeMsg);
  renderer._setStaticWidgetText?.(rec.widgets, 'notice_title_deactivate', lockedMsg);
  for (const k of ['notice_title_activate', 'notice_title_deactivate']) {
    const el = rec.widgets.get(k);
    if (!el) continue;
    const inner = el.querySelector?.('.cry-ui-widget-text') || el;
    inner.style.color = '#dce8f6';
    inner.style.fontSize = '9.8px';
    inner.style.paddingLeft = '22px';
    inner.style.paddingRight = '6px';
    inner.style.justifyContent = 'flex-start';
    inner.style.textShadow = '0 1px 2px rgba(0, 0, 0, 0.95)';
  }
  for (const wKey of ['warning_sign_activate', 'warning_sign_deactivate']) {
    const wEl = rec.widgets.get(wKey);
    if (wEl) wEl.style.filter = 'brightness(1.25) sepia(0.85) saturate(3.2) hue-rotate(8deg)';
  }

  const listHost = rec.widgets.get('list') || rec.bodyHost;
  renderer._clearDialogHost?.(rec, listHost);
  const grid = document.createElement('div');
  grid.className = 'cry-pak-cube-grid cry-pak-devapass-grid';
  grid.style.gridTemplateColumns = 'repeat(6, 40px)';
  grid.style.gap = '2px';
  grid.style.padding = '6px';
  const extraItems = Array.isArray(renderer.protocol?.devaPassExtraItems) ? renderer.protocol.devaPassExtraItems : [];
  for (let i = 0; i < 24; i++) {
    const slotEl = document.createElement('div');
    const it = isDevaPassActive ? (extraItems[i] || null) : null;
    slotEl.className = `cry-pak-itemview cry-pak-cube-slot ${isDevaPassActive ? 'unlocked' : 'locked'}`;
    if (it) {
      const nm = renderer._resolveItemDisplayName?.(it.templateId) || `Item #${it.templateId}`;
      const tpl = renderer.wasm?.lookupItemById?.(it.templateId) || null;
      renderItemViewSlot(renderer, slotEl, {
        filled: true,
        preset: 'v3_itemview',
        label: nm,
        iconName: tpl?.iconName || '',
        count: Number(it.count || 1),
        enchantLevel: Number(it.enchantLevel || 0),
        tooltip: nm
      });
    } else {
      renderItemViewSlot(renderer, slotEl, { filled: false, preset: 'v3_itemview' });
    }
    grid.appendChild(slotEl);
  }
  listHost.appendChild(grid);
  renderer._setStaticWidgetText?.(rec.widgets, 'slot_count', `${isDevaPassActive ? Math.min(24, extraItems.length) : 0} / 24`);

  if (anchorInvEl && typeof window !== 'undefined' && !rec.el.classList?.contains?.('aion-mob-sheet')) {
    const vw = window.innerWidth || 1280;
    const invL = parseFloat(anchorInvEl.style.left) || 120;
    const invT = parseFloat(anchorInvEl.style.top) || 80;
    const invW = parseFloat(anchorInvEl.style.width) || 424;
    const dpW = parseFloat(rec.el.style.width) || 296;
    const rightX = invL + invW + 6;
    const leftX = invL - dpW - 6;
    const profWin = renderer._gameplayWindows?.get('cry-ui-profile-window')?.el;
    const profL = profWin ? (parseFloat(profWin.style.left) || Infinity) : Infinity;
    const rightHitsProf = rightX + dpW > profL - 4;
    const chosenX = (!rightHitsProf && rightX + dpW + 8 <= vw)
      ? rightX
      : (leftX >= 2 ? leftX : Math.max(4, Math.min(vw - dpW - 6, rightX)));
    rec.el.style.left = `${Math.round(chosenX)}px`;
    rec.el.style.top = `${Math.round(invT)}px`;
  }
  return true;
}

/**
 * Renders a single Quest Tracker entry using the authentic native `v4_quest_ind_bullet` DDS sprite
 * from `ui/game/quest_indicator_dialog.xml` (falling back to CSS diamond only in headless tests).
 */
export function renderNativeQuestTrackerEntry(renderer, tracker, q, isPt = false) {
  const meta = renderer.wasm?.lookupQuestById?.(q.questId) || null;
  const rawTitle = (meta?.desc && renderer.wasm?.lookupString?.(meta.desc)) || meta?.name || `Quest #${q.questId}`;
  const titleStr = renderer._cleanDisplayText?.(rawTitle) || rawTitle;
  const stepKey = meta?.desc ? `${meta.desc}_STEP_${q.vars || 0}` : '';
  const rawObj = (stepKey && renderer.wasm?.lookupString?.(stepKey))
    || (meta?.desc && renderer.wasm?.lookupString?.(`${meta.desc}_01`))
    || '';
  const cleanObj = (rawObj && !/^STR_/i.test(rawObj)) ? (renderer._cleanDisplayText?.(rawObj) || rawObj) : '';
  const objStr = cleanObj || (Number(q.status) === 4
    ? (isPt ? 'Fale com o NPC para concluir.' : 'Speak with the quest NPC.')
    : (/moment of light/i.test(titleStr)
      ? (isPt ? 'Fale com o Guarda de Sanctum.' : 'Speak with Sanctum Guardsman.')
      : (isPt ? 'Acompanhe o objetivo da missão.' : 'Follow the active mission objective.')));

  const entry = document.createElement('div');
  entry.className = 'cry-pak-tracker-entry';
  const tRow = document.createElement('div');
  tRow.className = 'cry-pak-tracker-title';
  const uiFont = renderer.getUiFontStack?.();
  if (uiFont) tRow.style.fontFamily = uiFont;

  const icon = document.createElement('span');
  const isReady = Number(q.status) === 4;
  const bulletSkin = renderer._resolvePresetSkin?.('v4_quest_ind_bullet', isReady ? 'over' : 'up') || 'v4_quest_ind_bullet';
  const bulletUrl = renderer.renderSkinDataUrl?.(bulletSkin, 18, 22) || null;
  if (bulletUrl) {
    icon.className = isReady ? 'cry-pak-tracker-bullet-native ready' : 'cry-pak-tracker-bullet-native';
    icon.style.backgroundImage = `url("${bulletUrl}")`;
  } else {
    icon.className = isReady ? 'cry-pak-tracker-diamond ready' : 'cry-pak-tracker-diamond';
  }
  const txt = document.createElement('span');
  txt.textContent = titleStr;
  tRow.appendChild(icon);
  tRow.appendChild(txt);

  const oRow = document.createElement('div');
  oRow.className = 'cry-pak-tracker-obj';
  if (uiFont) oRow.style.fontFamily = uiFont;
  oRow.textContent = objStr;
  entry.appendChild(tRow);
  entry.appendChild(oRow);
  tracker.appendChild(entry);
}
