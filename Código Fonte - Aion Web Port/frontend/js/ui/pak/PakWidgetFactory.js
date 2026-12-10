// frontend/js/ui/pak/PakWidgetFactory.js
// Recursive CryEngine PAK XML Widget builder supporting tabsheets, buttons, checkboxes, comboboxes, editboxes, sliders, gauges, 3D views, itemviews & htmlviews.

import {
  parseRect,
  parsePair,
  parseColorRgba,
  isCheckboxWidget,
  getWidgetBgSkin,
  applySkinnedSurface,
  resolveFontShaderStyle
} from './PakStylePrimitives.js';

export function mountPakWidgetTree(rootNode, rootParentEl, ctx) {
  const {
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
  } = ctx;

  const mountNode = (node, parentEl, tabGroup = null, offsetX = 0, offsetY = 0) => {
  for (const ch of (node.children || [])) {
    if (ch.tag !== 'Widget') continue;
    const name = ch.attrs?.name || '';
    if (skipNames && name && skipNames.has(name)) continue;
    const flags = String(ch.attrs?.flag || '').toLowerCase();
    const forceVisible = Boolean(allowVisibleNames && name && allowVisibleNames.has(name));
    if ((flags.includes('not_visible') && !forceVisible) || name === 'prototype') continue;

    const kind = String(ch.attrs?.type || 'static').toLowerCase();
    // Skip raw CryEngine scrollbar chrome widgets (CSS overflow-y handles scrolling cleanly)
    if (kind === 'scrollbar') continue;

    const [fx, fy, fw, fh] = parseRect(ch.attrs?.frame, [0, 0, 0, 0]);
    if (fw <= 0 || fh <= 0) {
      // Container with 0x0 frame might still hold children or be unused; skip zero-size leaf
      if (!(ch.children || []).some((gc) => gc.tag === 'Widget')) continue;
    }

    const sx = Math.round((offsetX + fx) * scale);
    const sy = Math.round((offsetY + fy) * scale);
    const sw = Math.max(1, Math.round(fw * scale));
    const sh = Math.max(1, Math.round(fh * scale));
    const cleanTxt = renderer?._cleanDisplayText?.(renderer?.tr?.(ch.attrs?.text || '')) || '';
    const fStyle = resolveFontShaderStyle(renderer, ch.attrs, scale, '#e6edf4');
    const txtColor = fStyle.color;
    const txtOverColor = fStyle.overColor;
    const fontSize = fStyle.fontSize;
    const wFontStack = fStyle.fontStack || fontStack;
    const halign = String(ch.attrs?.halign || 'center').toLowerCase();
    const valign = String(ch.attrs?.valign || 'middle').toLowerCase();

    // 1. Tabsheet
    if (kind === 'tabsheet') {
      const sheetName = name || `tabsheet_${tabGroups.size}`;
      const grp = { name: sheetName, buttons: [], pages: [], activeIndex: 0 };
      tabGroups.set(sheetName, grp);

      const el = document.createElement('div');
      el.className = 'cry-pak-tabsheet';
      if (name) el.dataset.xmlWidget = name;
      el.dataset.xmlKind = 'tabsheet';
      el.style.left = `${sx}px`;
      el.style.top = `${sy}px`;
      el.style.width = `${sw}px`;
      el.style.height = `${sh}px`;
      parentEl.appendChild(el);
      registerWidget(name, el);
      if (typeof onWidgetCreated === 'function') onWidgetCreated(ch, el);
      mountNode(ch, el, grp, 0, 0);
      activateTab(0, sheetName);
      continue;
    }

    // 2. Tab bar container inside tabsheet
    if (kind === 'tab') {
      const el = document.createElement('div');
      el.className = 'cry-pak-tabbar-strip';
      if (name) el.dataset.xmlWidget = name;
      el.dataset.xmlKind = 'tab';
      el.style.left = `${sx}px`;
      el.style.top = `${sy}px`;
      el.style.width = `${sw}px`;
      el.style.height = `${sh}px`;
      const sk = getWidgetBgSkin(renderer, ch, 'bg', '0');
      applySkinnedSurface(renderer, el, sk, fw, fh);
      parentEl.appendChild(el);
      registerWidget(name, el);
      if (typeof onWidgetCreated === 'function') onWidgetCreated(ch, el);
      mountNode(ch, el, tabGroup, 0, 0);
      // Compact visible tabbuttons from tab_offset & auto-fit localized labels cleanly (matches native CUiTab)
      const [tabOffX, tabOffY] = parsePair(ch.attrs?.tab_offset, [4, 0]);
      let cursorX = Math.round(tabOffX * scale);
      const tabTop = Math.round(tabOffY * scale);
      for (const tabEl of (el.children || [])) {
        if (tabEl.dataset?.xmlKind !== 'tabbutton') continue;
        const txt = String(tabEl.textContent || '');
        const fs = parseFloat(tabEl.style.fontSize) || Math.round(12 * scale);
        const origW = parseFloat(tabEl.style.width) || Math.round(78 * scale);
        const estW = txt ? Math.ceil(txt.length * fs * 0.60 + 20 * scale) : origW;
        const finalW = Math.max(origW, estW);
        tabEl.style.left = `${cursorX}px`;
        tabEl.style.top = `${tabTop}px`;
        tabEl.style.width = `${finalW}px`;
        cursorX += Math.max(1, finalW - 1);
      }
      continue;
    }

    // 3. Tab Page
    if (kind === 'tabpage') {
      const el = document.createElement('div');
      el.className = 'cry-pak-tabpage';
      if (name) el.dataset.xmlWidget = name;
      el.dataset.xmlKind = 'tabpage';
      el.style.left = `${sx}px`;
      el.style.top = `${sy}px`;
      el.style.width = `${sw}px`;
      el.style.height = `${sh}px`;
      const sk = getWidgetBgSkin(renderer, ch, 'bg', '0');
      applySkinnedSurface(renderer, el, sk, fw, fh);
      if (tabGroup) {
        const idx = tabGroup.pages.length;
        el.dataset.tabPageIndex = String(idx);
        el.dataset.tabSheet = tabGroup.name;
        if (idx > 0) el.style.display = 'none';
        tabGroup.pages.push(el);
      }
      parentEl.appendChild(el);
      registerWidget(name, el);
      if (typeof onWidgetCreated === 'function') onWidgetCreated(ch, el);
      mountNode(ch, el, tabGroup, 0, 0);
      continue;
    }

    // 4. Tab Button
    if (kind === 'tabbutton') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cry-ui-button cry-pak-tabbtn';
      if (name) btn.dataset.xmlWidget = name;
      btn.dataset.xmlKind = 'tabbutton';
      btn.textContent = cleanTxt;
      btn.style.left = `${sx}px`;
      btn.style.top = `${sy}px`;
      btn.style.width = `${sw}px`;
      btn.style.height = `${sh}px`;
      btn.style.color = txtColor;
      btn.style.fontSize = `${fontSize}px`;
      btn.style.fontFamily = fontStack;

      const upSk = getWidgetBgSkin(renderer, ch, 'up', '0');
      const overSk = getWidgetBgSkin(renderer, ch, 'over', '0') || upSk;
      const activeSk = renderer?._resolvePresetSkin?.(ch.attrs?.preset, 'up', '1')
        || renderer?._resolvePresetSkin?.(ch.attrs?.preset, 'down', '0')
        || overSk;
      const upUrl = upSk ? renderer.renderSkinDataUrl(upSk, fw, fh) : null;
      const overUrl = overSk ? renderer.renderSkinDataUrl(overSk, fw, fh) : upUrl;
      const activeUrl = activeSk ? renderer.renderSkinDataUrl(activeSk, fw, fh) : overUrl;

      if (upUrl) {
        btn.style.backgroundImage = `url("${upUrl}")`;
        btn.style.backgroundSize = '100% 100%';
        btn.style.border = 'none';
        btn.style.backgroundColor = 'transparent';
      }

      let myTabIdx = -1;
      let mySheetName = tabGroup?.name || null;
      if (tabGroup) {
        myTabIdx = tabGroup.buttons.length;
        btn.dataset.tabButtonIndex = String(myTabIdx);
        btn.dataset.tabSheetTarget = tabGroup.name;
        tabGroup.buttons.push({ el: btn, name, upUrl, overUrl, activeUrl });
      }

      btn.addEventListener('mouseenter', () => {
        if (btn.dataset.active !== 'true' && overUrl) btn.style.backgroundImage = `url("${overUrl}")`;
        btn.style.color = txtOverColor;
      });
      btn.addEventListener('mouseleave', () => {
        if (btn.dataset.active !== 'true' && upUrl) btn.style.backgroundImage = `url("${upUrl}")`;
        btn.style.color = txtColor;
      });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        renderer?._playUiClickSound?.();
        if (mySheetName && myTabIdx >= 0) {
          activateTab(myTabIdx, mySheetName);
        }
        if (typeof onTabChange === 'function') onTabChange(name, myTabIdx, mySheetName);
        if (typeof onButtonClick === 'function') onButtonClick({ name, kind, rawNode: ch }, btn, e);
      });
      parentEl.appendChild(btn);
      registerWidget(name, btn);
      if (typeof onWidgetCreated === 'function') onWidgetCreated(ch, btn);
      continue;
    }

    // 5. Checkbox / Radio Button (CryEngine uses <Widget type="button" style="checkbox" preset="v4_check"/>)
    if (isCheckboxWidget(ch)) {
      const wrap = document.createElement('button');
      wrap.type = 'button';
      wrap.className = 'cry-pak-checkbox';
      if (name) wrap.dataset.xmlWidget = name;
      wrap.dataset.xmlKind = 'checkbox';
      wrap.dataset.checked = 'false';
      wrap.style.left = `${sx}px`;
      wrap.style.top = `${sy}px`;
      wrap.style.width = `${sw}px`;
      wrap.style.height = `${Math.max(18, sh)}px`;
      wrap.style.fontFamily = fontStack;
      wrap.style.fontSize = `${fontSize}px`;
      wrap.style.color = txtColor;

      const boxSize = Math.max(14, Math.min(20, Math.round(19 * scale)));
      const boxIcon = document.createElement('span');
      boxIcon.className = 'cry-pak-checkbox-box';
      boxIcon.style.width = `${boxSize}px`;
      boxIcon.style.height = `${boxSize}px`;

      const presetName = ch.attrs?.preset || 'v4_check';
      const uncheckSk = renderer?._resolvePresetSkin?.(presetName, 'up', '0')
        || renderer?._resolvePresetSkin?.('v4_check', 'up', '0');
      let checkSk = renderer?._resolvePresetSkin?.(presetName, 'up', '1');
      if (!checkSk || checkSk === uncheckSk) {
        checkSk = renderer?._resolvePresetSkin?.('v4_check', 'up', '1') || uncheckSk;
      }
      const uncheckUrl = uncheckSk ? renderer.renderSkinDataUrl(uncheckSk, 19, 19) : null;
      const checkUrl = checkSk ? renderer.renderSkinDataUrl(checkSk, 19, 19) : null;

      const syncCheckVisual = (checked) => {
        wrap.dataset.checked = checked ? 'true' : 'false';
        wrap.classList?.toggle?.('checked', checked);
        const u = checked ? checkUrl : uncheckUrl;
        if (u) {
          boxIcon.style.backgroundImage = `url("${u}")`;
          boxIcon.style.backgroundSize = '100% 100%';
          boxIcon.style.border = 'none';
          boxIcon.style.backgroundColor = 'transparent';
        }
      };
      wrap._setChecked = syncCheckVisual;
      wrap._isChecked = () => wrap.dataset.checked === 'true';
      syncCheckVisual(false);

      wrap.appendChild(boxIcon);
      if (cleanTxt) {
        const lbl = document.createElement('span');
        lbl.className = 'cry-pak-checkbox-label';
        lbl.textContent = cleanTxt;
        wrap.appendChild(lbl);
      }

      wrap.addEventListener('click', (e) => {
        e.stopPropagation();
        renderer?._playUiClickSound?.();
        const next = wrap.dataset.checked !== 'true';
        syncCheckVisual(next);
        if (typeof onButtonClick === 'function') onButtonClick({ name, kind: 'checkbox', checked: next, rawNode: ch }, wrap, e);
      });
      parentEl.appendChild(wrap);
      registerWidget(name, wrap);
      if (typeof onWidgetCreated === 'function') onWidgetCreated(ch, wrap);
      continue;
    }

    // 6. Standard Button (can have child icon/label widgets like system_menu_dialog tiles or expand toggles!)
    if (kind === 'button') {
      const isExpandToggle = String(ch.attrs?.preset || '').toLowerCase().includes('expand');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = isExpandToggle ? 'cry-ui-button cry-pak-btn cry-pak-expand-btn' : 'cry-ui-button cry-pak-btn';
      if (name) btn.dataset.xmlWidget = name;
      btn.dataset.xmlKind = 'button';
      if (isExpandToggle) btn.dataset.expanded = 'false';
      btn.style.left = `${sx}px`;
      btn.style.top = `${sy}px`;
      btn.style.width = `${sw}px`;
      btn.style.height = `${sh}px`;
      btn.style.color = txtColor;
      btn.style.fontSize = `${fontSize}px`;
      btn.style.fontFamily = fontStack;
      if (isExpandToggle) {
        const lblSpan = document.createElement('span');
        lblSpan.className = 'cry-pak-expand-label';
        lblSpan.textContent = cleanTxt;
        const iconSpan = document.createElement('span');
        iconSpan.className = 'cry-pak-expand-arrow';
        iconSpan.textContent = '>';
        btn.appendChild(lblSpan);
        btn.appendChild(iconSpan);
        btn._setExpanded = (expanded) => {
          btn.dataset.expanded = expanded ? 'true' : 'false';
          btn.classList?.toggle?.('expanded', Boolean(expanded));
          iconSpan.textContent = expanded ? 'v' : '>';
        };
      } else if (String(ch.attrs?.preset || '').toLowerCase() === 'v3_extend') {
        const openSk = renderer?._resolvePresetSkin?.('v3_extend', 'up', '1');
        const closedSk = renderer?._resolvePresetSkin?.('v3_extend', 'up', '0');
        const openUrl = openSk ? renderer.renderSkinDataUrl(openSk, fw, fh) : null;
        const closedUrl = closedSk ? renderer.renderSkinDataUrl(closedSk, fw, fh) : null;
        btn._setExpanded = (expanded) => {
          btn.dataset.expanded = expanded ? 'true' : 'false';
          const u = expanded ? (openUrl || closedUrl) : (closedUrl || openUrl);
          if (u && openUrl !== closedUrl) {
            btn.style.backgroundImage = `url("${u}")`;
            btn.textContent = '';
          } else {
            btn.style.backgroundImage = 'none';
            btn.textContent = expanded ? '−' : '+';
            btn.style.color = '#d8e4f0';
            btn.style.fontWeight = '700';
            btn.style.fontSize = '13px';
            btn.style.lineHeight = '1';
          }
        };
      } else if (cleanTxt) {
        btn.textContent = cleanTxt;
      }

      const upSk = isExpandToggle ? null : getWidgetBgSkin(renderer, ch, 'up', '0');
      const overSk = isExpandToggle ? null : (getWidgetBgSkin(renderer, ch, 'over', '0') || upSk);
      const downSk = isExpandToggle ? null : (getWidgetBgSkin(renderer, ch, 'down', '0') || overSk);
      const upUrl = upSk ? renderer.renderSkinDataUrl(upSk, fw, fh) : null;
      const overUrl = overSk ? renderer.renderSkinDataUrl(overSk, fw, fh) : upUrl;
      const downUrl = downSk ? renderer.renderSkinDataUrl(downSk, fw, fh) : overUrl;

      if (upUrl) {
        btn.style.backgroundImage = `url("${upUrl}")`;
        btn.style.backgroundSize = '100% 100%';
        btn.style.border = 'none';
        btn.style.backgroundColor = 'transparent';
      }
      btn.addEventListener('mouseenter', () => {
        if (overUrl) btn.style.backgroundImage = `url("${overUrl}")`;
        btn.style.color = txtOverColor;
      });
      btn.addEventListener('mouseleave', () => {
        if (upUrl) btn.style.backgroundImage = `url("${upUrl}")`;
        btn.style.color = txtColor;
      });
      btn.addEventListener('mousedown', () => {
        if (downUrl) btn.style.backgroundImage = `url("${downUrl}")`;
      });
      btn.addEventListener('mouseup', () => {
        if (overUrl || upUrl) btn.style.backgroundImage = `url("${overUrl || upUrl}")`;
      });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        renderer?._playUiClickSound?.();
        if (isExpandToggle && typeof btn._setExpanded === 'function') {
          btn._setExpanded(btn.dataset.expanded !== 'true');
        }
        if (typeof onButtonClick === 'function') {
          onButtonClick({ name, kind, checked: isExpandToggle ? btn.dataset.expanded === 'true' : undefined, action: ch.attrs?.action || '', rawNode: ch }, btn, e);
        }
      });
      parentEl.appendChild(btn);
      registerWidget(name, btn);
      if (typeof onWidgetCreated === 'function') onWidgetCreated(ch, btn);
      if ((ch.children || []).some((gc) => gc.tag === 'Widget')) {
        mountNode(ch, btn, tabGroup, 0, 0);
      }
      continue;
    }

    // 7. Combobox (<Items><Item name="..."/></Items>)
    if (kind === 'combobox') {
      const sel = document.createElement('select');
      sel.className = 'cry-pak-combobox';
      if (name) sel.dataset.xmlWidget = name;
      sel.dataset.xmlKind = 'combobox';
      sel.style.left = `${sx}px`;
      sel.style.top = `${sy}px`;
      sel.style.width = `${sw}px`;
      sel.style.height = `${Math.max(22, sh)}px`;
      sel.style.color = txtColor;
      sel.style.fontSize = `${fontSize}px`;
      sel.style.fontFamily = fontStack;
      const sk = getWidgetBgSkin(renderer, ch, 'up', '0');
      applySkinnedSurface(renderer, sel, sk, fw, fh);

      const itemsParent = (ch.children || []).find((gc) => /^items$/i.test(gc.tag || ''));
      if (itemsParent && Array.isArray(itemsParent.children)) {
        itemsParent.children.forEach((itNode, idx) => {
          if (!/^item$/i.test(itNode.tag || '')) return;
          const opt = document.createElement('option');
          opt.value = String(idx);
          const rawLbl = itNode.attrs?.name || itNode.attrs?.text || `Opcao ${idx + 1}`;
          opt.textContent = renderer?._cleanDisplayText?.(renderer?.tr?.(rawLbl)) || rawLbl;
          sel.appendChild(opt);
        });
      }
      sel.addEventListener('keydown', (e) => e.stopPropagation());
      parentEl.appendChild(sel);
      registerWidget(name, sel);
      if (typeof onWidgetCreated === 'function') onWidgetCreated(ch, sel);
      continue;
    }

    // 8. Editbox
    if (kind === 'editbox' || kind === 'edit') {
      const input = document.createElement('input');
      input.type = flags.includes('password') ? 'password' : 'text';
      input.className = 'cry-ui-editbox cry-pak-editbox';
      if (name) input.dataset.xmlWidget = name;
      input.dataset.xmlKind = 'editbox';
      input.style.left = `${sx}px`;
      input.style.top = `${sy}px`;
      input.style.width = `${sw}px`;
      input.style.height = `${Math.max(18, sh)}px`;
      input.style.color = txtColor;
      input.style.fontSize = `${fontSize}px`;
      input.style.fontFamily = fontStack;
      const sk = getWidgetBgSkin(renderer, ch, 'bg', '0');
      applySkinnedSurface(renderer, input, sk, fw, fh);
      input.addEventListener('keydown', (e) => e.stopPropagation());
      parentEl.appendChild(input);
      registerWidget(name, input);
      if (typeof onWidgetCreated === 'function') onWidgetCreated(ch, input);
      continue;
    }

    // 9. Slide
    if (kind === 'slide') {
      const slider = document.createElement('input');
      slider.type = 'range';
      slider.className = 'cry-ui-xml-slider cry-pak-slider';
      if (name) slider.dataset.xmlWidget = name;
      slider.dataset.xmlKind = 'slide';
      const stepCount = Number(ch.attrs?.step);
      slider.min = '0';
      slider.max = Number.isFinite(stepCount) && stepCount > 1 ? String(stepCount) : '100';
      slider.step = '1';
      slider.value = String(Math.round(Number(slider.max) * 0.7));
      slider.style.left = `${sx}px`;
      slider.style.top = `${sy}px`;
      slider.style.width = `${sw}px`;
      slider.style.height = `${Math.max(14, sh)}px`;
      parentEl.appendChild(slider);
      registerWidget(name, slider);
      if (typeof onWidgetCreated === 'function') onWidgetCreated(ch, slider);
      continue;
    }

    // 10. Gauge / Flygauge
    if (kind === 'gauge' || kind === 'flygauge') {
      const wrap = document.createElement('div');
      wrap.className = 'cry-ui-skin cry-ui-xml-gauge cry-pak-gauge';
      if (name) wrap.dataset.xmlWidget = name;
      wrap.dataset.xmlKind = kind;
      wrap.style.left = `${sx}px`;
      wrap.style.top = `${sy}px`;
      wrap.style.width = `${sw}px`;
      wrap.style.height = `${sh}px`;
      const fill = document.createElement('div');
      fill.className = 'cry-ui-xml-gauge-fill';
      const sk = getWidgetBgSkin(renderer, ch, 'gauge', '0');
      applySkinnedSurface(renderer, fill, sk, fw, fh);
      wrap.appendChild(fill);
      parentEl.appendChild(wrap);
      registerWidget(name, wrap);
      if (typeof onWidgetCreated === 'function') onWidgetCreated(ch, wrap);
      continue;
    }

    // 11. 3D View (Portrait canvas inside Profile / HUD — opaque dark Atreian backdrop prevents world bleed-through)
    if (kind === '3dview') {
      const host = document.createElement('div');
      host.className = 'cry-pak-3dview';
      if (name) host.dataset.xmlWidget = name;
      host.dataset.xmlKind = '3dview';
      host.style.left = `${sx}px`;
      host.style.top = `${sy}px`;
      host.style.width = `${sw}px`;
      host.style.height = `${sh}px`;
      host.style.background = 'radial-gradient(ellipse at 50% 38%, rgba(28, 42, 62, 0.96) 0%, rgba(12, 19, 30, 0.98) 68%, rgba(7, 11, 18, 0.99) 100%)';
      const pdBgUrl = renderer?.renderSkinDataUrl?.('v5_paperdoll_bg', Math.min(282, fw), Math.min(384, fh));
      if (pdBgUrl && sw >= 200 && sh >= 240) {
        host.style.backgroundImage = `url("${pdBgUrl}"), radial-gradient(ellipse at 50% 38%, rgba(26, 39, 58, 0.96) 0%, rgba(10, 16, 26, 0.99) 100%)`;
        host.style.backgroundSize = 'cover, 100% 100%';
        host.style.backgroundPosition = 'center, center';
      }
      const canvas = document.createElement('canvas');
      canvas.className = 'cry-pak-3dview-canvas';
      canvas.width = Math.max(64, sw);
      canvas.height = Math.max(64, sh);
      host.appendChild(canvas);
      host._portraitCanvas = canvas;
      parentEl.appendChild(host);
      registerWidget(name, host);
      if (typeof onWidgetCreated === 'function') onWidgetCreated(ch, host);
      continue;
    }

    // 12. ItemView (authentic square inventory / equip / quickbar / buff slot)
    if (kind === 'itemview') {
      const slot = document.createElement('div');
      slot.className = 'cry-pak-itemview';
      if (name) slot.dataset.xmlWidget = name;
      slot.dataset.xmlKind = 'itemview';
      slot.style.left = `${sx}px`;
      slot.style.top = `${sy}px`;
      slot.style.width = `${sw}px`;
      slot.style.height = `${sh}px`;
      const sk = getWidgetBgSkin(renderer, ch, 'slot', '0');
      applySkinnedSurface(renderer, slot, sk, fw, fh);
      parentEl.appendChild(slot);
      registerWidget(name, slot);
      if (typeof onWidgetCreated === 'function') onWidgetCreated(ch, slot);
      continue;
    }

    // 13. Safe DOM HTMLView (NEVER raw innerHTML)
    if (kind === 'htmlview') {
      const box = document.createElement('div');
      box.className = 'cry-pak-htmlview';
      if (name) box.dataset.xmlWidget = name;
      box.dataset.xmlKind = 'htmlview';
      box.style.left = `${sx}px`;
      box.style.top = `${sy}px`;
      box.style.width = `${sw}px`;
      box.style.height = `${sh}px`;
      box.style.fontFamily = fontStack;
      box.style.fontSize = `${fontSize}px`;
      box.style.color = txtColor;
      const sk = getWidgetBgSkin(renderer, ch, 'bg', '0');
      applySkinnedSurface(renderer, box, sk, fw, fh);
      parentEl.appendChild(box);
      registerWidget(name, box);
      if (typeof onWidgetCreated === 'function') onWidgetCreated(ch, box);
      continue;
    }

    // 14. Scrollable / ListView / ListViewEx / ListBox / TreeView / Grid / Container / ContainerEx / Static / Image
    const isTreeKind = kind === 'treeview' || kind === 'tree';
    const isScrollKind = isTreeKind || kind === 'scrollable' || kind === 'listview' || kind === 'listviewex' || kind === 'listbox' || kind === 'grid';
    const div = document.createElement('div');
    div.className = `cry-pak-widget cry-pak-kind-${kind}${isScrollKind ? ' cry-pak-scrollable' : ''}`;
    if (name) div.dataset.xmlWidget = name;
    div.dataset.xmlKind = kind;
    div.dataset.xmlHeight = String(sh);
    div.style.left = `${sx}px`;
    div.style.top = `${sy}px`;
    div.style.width = `${sw}px`;
    div.style.height = `${sh}px`;
    // Never stretch treeview expand-node ('+' icon) preset sprite as full container background
    const sk = isTreeKind ? null : getWidgetBgSkin(renderer, ch, 'bg', '0');
    applySkinnedSurface(renderer, div, sk, fw, fh);

    if (cleanTxt && (kind === 'static' || kind === 'staticex' || kind === 'image')) {
      const isMulti = flags.includes('wordwrap') || flags.includes('multiline');
      const lbl = document.createElement('div');
      lbl.className = 'cry-ui-widget-text';
      lbl.textContent = cleanTxt;
      lbl.style.color = txtColor;
      lbl.style.fontSize = `${fontSize}px`;
      lbl.style.fontFamily = wFontStack;
      if (fStyle.textShadow) lbl.style.textShadow = fStyle.textShadow;
      lbl.style.justifyContent = halign === 'right' ? 'flex-end' : halign === 'left' ? 'flex-start' : 'center';
      lbl.style.alignItems = valign === 'top' ? 'flex-start' : valign === 'bottom' ? 'flex-end' : 'center';
      if (isMulti) {
        lbl.style.whiteSpace = 'normal';
        lbl.style.alignItems = 'flex-start';
      } else {
        lbl.style.whiteSpace = 'nowrap';
        lbl.style.padding = '0 2px';
        if (!sk) {
          div.style.overflow = 'visible';
          lbl.style.overflow = 'visible';
        }
      }
      div.appendChild(lbl);
    }

    parentEl.appendChild(div);
    registerWidget(name, div);
    if (typeof onWidgetCreated === 'function') onWidgetCreated(ch, div);
    if ((ch.children || []).some((gc) => gc.tag === 'Widget')) {
      mountNode(ch, div, tabGroup, 0, 0);
    }
    if (String(ch.attrs?.rearrange || '').toLowerCase() === 'true') {
      const gapPx = Math.round((Number(ch.attrs?.space) || 0) * scale);
      div._rearrangeChildren = () => {
        let curY = 0;
        for (const childEl of (div.children || [])) {
          if (childEl.style?.display === 'none') continue;
          childEl.style.top = `${curY}px`;
          const childH = Number(childEl.dataset?.xmlHeight) || parseFloat(childEl.style?.height) || 0;
          curY += childH + gapPx;
        }
      };
      div._rearrangeChildren();
    }
  }
  };

  mountNode(rootNode, rootParentEl, null, 0, 0);
}
