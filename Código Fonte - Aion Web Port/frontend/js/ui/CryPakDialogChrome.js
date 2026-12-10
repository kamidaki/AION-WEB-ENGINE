// frontend/js/ui/CryPakDialogChrome.js
// PAK-Driven CryEngine XML Dialog Builder Facade — delegates primitives, widget tree & item slots to ui/pak/*.

import {
  parseRect,
  parsePair,
  parseColorRgba,
  renderTiledNineSlice,
  resolveDialogClientOffset,
  getWidgetBgSkin,
  applySkinnedSurface,
  wireDragHandle
} from './pak/PakStylePrimitives.js';
import { mountPakWidgetTree } from './pak/PakWidgetFactory.js';
import { renderItemViewSlot } from './pak/PakItemSlotRenderer.js';

export {
  parseRect,
  parsePair,
  parseColorRgba,
  renderTiledNineSlice,
  resolveDialogClientOffset,
  renderItemViewSlot
};

export function buildXmlDialogWindow(renderer, {
  id,
  dialogNode = null,
  titleText = '',
  fallbackWidth = 440,
  fallbackHeight = 460,
  viewportW = 1280,
  viewportH = 720,
  draggable = true,
  zIndex = 3420,
  skipNames = null,
  allowVisibleNames = null,
  extraClass = '',
  tabs = null,
  activeTab = '',
  onClose = null,
  onButtonClick = null,
  onTabChange = null,
  onWidgetCreated = null
} = {}) {
  if (typeof document === 'undefined') return null;

  const vw = Math.max(320, Number(viewportW) || 1280);
  const vh = Math.max(240, Number(viewportH) || 720);
  const fontStack = renderer?.getUiFontStack?.(dialogNode?.attrs?.font || '')
    || `"${renderer?.uiFontFamilyName || 'AionUiSans'}", "DejaVu Sans", "Segoe UI", "Inter", sans-serif`;

  const widgets = new Map();
  const allWidgetsByName = new Map();
  const tabGroups = new Map();

  const registerWidget = (name, el) => {
    if (!name) return;
    if (!widgets.has(name)) widgets.set(name, el);
    if (!allWidgetsByName.has(name)) allWidgetsByName.set(name, []);
    allWidgetsByName.get(name).push(el);
  };

  // Headless / no-PAK structural fallback (used only in isolated Node tests without client PAKs)
  if (!dialogNode) {
    const win = document.createElement('div');
    win.id = id;
    win.className = `cry-pak-dialog cry-pak-headless-fallback ${extraClass}`.trim();
    win.style.zIndex = String(zIndex);
    win.style.fontFamily = fontStack;
    const w = Math.min(fallbackWidth, vw - 24);
    const h = Math.min(fallbackHeight, vh - 84);
    win.style.width = `${Math.round(w)}px`;
    win.style.height = `${Math.round(h)}px`;
    win.style.maxHeight = `${Math.round(vh - 84)}px`;
    win.style.display = 'flex';
    win.style.flexDirection = 'column';
    win.style.background = 'rgba(10, 15, 24, 0.96)';
    win.style.left = `${Math.max(12, Math.round((vw - w) * 0.5))}px`;
    win.style.top = `${Math.max(20, Math.round((vh - 56 - h) * 0.5))}px`;

    const header = document.createElement('div');
    header.className = 'cry-pak-titlebar';
    const titleSpan = document.createElement('span');
    titleSpan.className = 'cry-pak-title-text';
    titleSpan.textContent = titleText || '';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'cry-pak-close-btn cry-ui-window-close';
    closeBtn.style.right = '8px';
    closeBtn.textContent = 'X';
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      renderer?.closeGameplayWindow?.(id);
      if (typeof onClose === 'function') onClose();
    });
    header.appendChild(titleSpan);
    header.appendChild(closeBtn);
    win.appendChild(header);
    if (draggable) wireDragHandle(header, win, closeBtn);

    if (Array.isArray(tabs) && tabs.length > 0) {
      const tabBar = document.createElement('div');
      tabBar.className = 'cry-pak-tabbar';
      for (const tab of tabs) {
        const tb = document.createElement('button');
        tb.type = 'button';
        tb.className = `cry-pak-tabbtn${tab.key === activeTab ? ' active' : ''}`;
        tb.textContent = tab.label;
        tb.addEventListener('click', (e) => {
          e.stopPropagation();
          if (typeof onTabChange === 'function') onTabChange(tab.key, 0, 'headless');
        });
        tabBar.appendChild(tb);
      }
      win.appendChild(tabBar);
    }

    const bodyHost = document.createElement('div');
    bodyHost.className = 'cry-pak-client cry-pak-headless-body';
    bodyHost.style.cssText = 'position:relative;flex:1 1 auto;min-height:0;overflow:hidden;';
    const footer = document.createElement('div');
    footer.className = 'cry-pak-footer';
    win.appendChild(bodyHost);
    win.appendChild(footer);
    widgets._allByName = allWidgetsByName;

    return {
      id,
      el: win,
      body: bodyHost,
      bodyHost,
      footer,
      titleSpan,
      widgets,
      dialogRect: { x: 0, y: 0, w, h, scale: 1 },
      isPakXml: false,
      activateTab: () => false
    };
  }

  // Authentic PAK XML Dialog construction
  const [dfx, dfy, rawW, rawH] = parseRect(dialogNode.attrs?.frame, [100, 100, fallbackWidth, fallbackHeight]);
  const dfw = Math.max(120, rawW || fallbackWidth);
  const dfh = Math.max(90, rawH || fallbackHeight);
  const flagsDlg = String(dialogNode.attrs?.flag || '').toLowerCase();
  const isTransparent = flagsDlg.includes('transparent');
  const maxAvailW = Math.max(300, vw - 24);
  const maxAvailH = Math.max(220, vh - 86);
  const scale = Math.max(0.50, Math.min(1.0, maxAvailW / dfw, maxAvailH / dfh));
  const scaledW = Math.round(dfw * scale);
  const scaledH = Math.round(dfh * scale);

  const alignType = String(dialogNode.attrs?.align_type || dialogNode.attrs?.h_pos_align || '').toLowerCase();
  let dlgX = Math.round((vw - scaledW) * 0.5);
  if (alignType === 'left') dlgX = Math.round(dfx * scale);
  else if (alignType === 'right') dlgX = vw - scaledW - 18;
  dlgX = Math.max(10, Math.min(vw - scaledW - 10, dlgX));
  let dlgY = Math.max(10, Math.min(vh - scaledH - 68, Math.round((vh - 64 - scaledH) * 0.46)));

  const win = document.createElement('div');
  win.id = id;
  win.className = `cry-pak-dialog${isTransparent ? ' transparent' : ''} ${extraClass}`.trim();
  win.dataset.xmlDialog = dialogNode.attrs?.name || '';
  win.dataset.pakXml = 'true';
  win.style.left = `${dlgX}px`;
  win.style.top = `${dlgY}px`;
  win.style.width = `${scaledW}px`;
  win.style.height = `${scaledH}px`;
  win.style.zIndex = String(zIndex);
  win.style.fontFamily = fontStack;

  if (!isTransparent) {
    const bgSkin = getWidgetBgSkin(renderer, dialogNode, 'frame', '0');
    applySkinnedSurface(renderer, win, bgSkin, dfw, dfh);
  }

  const clientOff = resolveDialogClientOffset(renderer, dialogNode);
  const resolvedTitle = titleText || renderer?._cleanDisplayText?.(renderer?.tr?.(dialogNode.attrs?.title_text || '')) || '';

  let titleSpan = null;
  let closeBtn = null;
  if (!isTransparent && (flagsDlg.includes('title') || resolvedTitle || flagsDlg.includes('close') || dialogNode.attrs?.close_preset)) {
    const titleBar = document.createElement('div');
    titleBar.className = 'cry-pak-titlebar';
    titleBar.style.left = '0px';
    titleBar.style.top = '0px';
    titleBar.style.width = `${scaledW}px`;
    titleBar.style.height = `${Math.max(24, Math.round(clientOff.titleH * scale))}px`;

    const [, tOffY] = parsePair(dialogNode.attrs?.title_offset, [0, 5]);
    titleSpan = document.createElement('span');
    titleSpan.className = 'cry-pak-title-text';
    titleSpan.textContent = resolvedTitle;
    titleSpan.style.paddingTop = `${Math.max(1, Math.round(tOffY * scale * 0.5))}px`;
    titleSpan.style.color = parseColorRgba(dialogNode.attrs?.text_color, '#d8e6f4', renderer?.colorTable);
    titleSpan.style.fontSize = `${Math.max(11, Math.round(13 * scale))}px`;
    titleBar.appendChild(titleSpan);

    if (flagsDlg.includes('close') || dialogNode.attrs?.close_preset) {
      const closePreset = dialogNode.attrs?.close_preset || 'v3_close3';
      const [cOffX, cOffY] = parsePair(dialogNode.attrs?.close_offset, [5, 5]);
      const cw = Math.max(18, Math.round(24 * scale));
      const ch = Math.max(18, Math.round(24 * scale));
      closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'cry-pak-close-btn cry-ui-window-close';
      closeBtn.title = 'Fechar [ESC]';
      closeBtn.style.right = `${Math.max(3, Math.round(cOffX * scale))}px`;
      closeBtn.style.top = `${Math.max(3, Math.round(cOffY * scale))}px`;
      closeBtn.style.width = `${cw}px`;
      closeBtn.style.height = `${ch}px`;

      const upSk = renderer?._resolvePresetSkin?.(closePreset, 'up');
      const overSk = renderer?._resolvePresetSkin?.(closePreset, 'over') || upSk;
      const downSk = renderer?._resolvePresetSkin?.(closePreset, 'down') || overSk;
      const upUrl = upSk ? renderer.renderSkinDataUrl(upSk, 24, 24) : null;
      const overUrl = overSk ? renderer.renderSkinDataUrl(overSk, 24, 24) : upUrl;
      const downUrl = downSk ? renderer.renderSkinDataUrl(downSk, 24, 24) : overUrl;
      if (upUrl) {
        closeBtn.style.backgroundImage = `url("${upUrl}")`;
        closeBtn.style.backgroundSize = '100% 100%';
        closeBtn.style.border = 'none';
        closeBtn.style.backgroundColor = 'transparent';
        closeBtn.textContent = '';
        closeBtn.addEventListener('mouseenter', () => { if (overUrl) closeBtn.style.backgroundImage = `url("${overUrl}")`; });
        closeBtn.addEventListener('mouseleave', () => { if (upUrl) closeBtn.style.backgroundImage = `url("${upUrl}")`; });
        closeBtn.addEventListener('mousedown', () => { if (downUrl) closeBtn.style.backgroundImage = `url("${downUrl}")`; });
      } else {
        closeBtn.textContent = 'X';
      }
      closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        renderer?._playUiClickSound?.();
        renderer?.closeGameplayWindow?.(id);
        if (typeof onClose === 'function') onClose();
      });
      titleBar.appendChild(closeBtn);
    }

    if (draggable) wireDragHandle(titleBar, win, closeBtn);
    win.appendChild(titleBar);
  }

  const clientHost = document.createElement('div');
  clientHost.className = 'cry-pak-client';
  clientHost.style.left = `${Math.round(clientOff.x * scale)}px`;
  clientHost.style.top = `${Math.round(clientOff.y * scale)}px`;
  clientHost.style.width = `${Math.max(1, scaledW - Math.round(clientOff.x * 2 * scale))}px`;
  clientHost.style.height = `${Math.max(1, scaledH - Math.round((clientOff.y + clientOff.border) * scale))}px`;
  win.appendChild(clientHost);

  const activateTab = (pageIdx, sheetName = null) => {
    const group = sheetName
      ? tabGroups.get(sheetName)
      : (tabGroups.size > 0 ? tabGroups.values().next().value : null);
    if (!group) return false;
    const clampedIdx = Math.max(0, Math.min(Math.max(0, group.pages.length - 1, group.buttons.length - 1), Number(pageIdx) || 0));
    group.activeIndex = clampedIdx;
    group.pages.forEach((pg, i) => {
      pg.style.display = i === clampedIdx ? '' : 'none';
    });
    group.buttons.forEach((btnInfo, i) => {
      const isAct = i === clampedIdx;
      btnInfo.el.classList?.toggle?.('active', isAct);
      btnInfo.el.dataset.active = isAct ? 'true' : 'false';
      const targetUrl = isAct ? (btnInfo.activeUrl || btnInfo.upUrl) : btnInfo.upUrl;
      if (targetUrl) btnInfo.el.style.backgroundImage = `url("${targetUrl}")`;
    });
    return true;
  };


  mountPakWidgetTree(dialogNode, clientHost, {
    renderer,
    scale,
    fontStack,
    skipNames,
    allowVisibleNames,
    tabGroups,
    registerWidget,
    activateTab,
    onButtonClick,
    onTabChange,
    onWidgetCreated
  });
  widgets._allByName = allWidgetsByName;

  return {
    id,
    el: win,
    body: clientHost,
    bodyHost: clientHost,
    footer: null,
    titleSpan,
    widgets,
    dialogRect: { x: dlgX, y: dlgY, w: scaledW, h: scaledH, scale, refW: dfw, refH: dfh },
    isPakXml: true,
    activateTab
  };
}
