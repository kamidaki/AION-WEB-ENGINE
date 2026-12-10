// frontend/js/ui/assets/CryUiLayoutEngine.js
// Responsive CryEngine XML screen/dialog layout solver, skinned backgrounds, gauges, tabpages & generic widgets.

import {
  parseRect,
  parseColorRgba,
  collectWidgetStateSkins,
  shouldPreferPresetOverChildSkin,
  resolveFontShaderStyle
} from '../pak/PakStylePrimitives.js';

export const cryUiLayoutEngineMethods = {
  resolveScreenLayout(screenTree, viewportW = 1280, viewportH = 720) {
    if (!screenTree?.children) return [];
    const results = [];

    const deco = screenTree.children.find((d) => d.attrs?.name === 'decoration_dialog');
    if (deco) {
      const decoFlags = String(deco.attrs?.flag || '').toLowerCase();
      if (!decoFlags.includes('not_visible')) {
        const [, , refW, refH] = parseRect(deco.attrs?.frame, [0, 0, 1680, 1050]);
        // Span decorative wing frames cleanly edge-to-edge (1634px active span inside 1680px ref)
        const activeSpanW = Math.max(1, refW - 46);
        const scaleX = viewportW / activeSpanW;
        const scaleY = Math.max(0.65, Math.min(1.05, viewportH / 1050));
        const collectDeco = (node, offsetX = 0, offsetY = 0, vAlignParent = null) => {
          for (const ch of (node.children || [])) {
            if (ch.tag === 'Skin') {
              results.push({
                kind: 'skin',
                skin: ch.attrs?.name,
                x: (offsetX - 23) * scaleX,
                y: offsetY,
                w: (node.attrs?.frame ? parseRect(node.attrs.frame)[2] : 0) * scaleX,
                h: (node.attrs?.frame ? parseRect(node.attrs.frame)[3] : 0) * scaleY,
                vAlign: vAlignParent || node.attrs?.v_pos_align || 'top'
              });
              continue;
            }
            const chFlags = String(ch.attrs?.flag || '').toLowerCase();
            if (chFlags.includes('not_visible')) continue;
            const [fx, fy, fw, fh] = parseRect(ch.attrs?.frame);
            const vAlign = ch.attrs?.v_pos_align || vAlignParent || 'top';
            let baseY = offsetY + fy * scaleY;
            if (vAlign === 'bottom' && ch.attrs?.v_pos_align === 'bottom') {
              baseY = viewportH - (refH - fy) * scaleY;
            }
            const childHasSkins = (ch.children || []).some((gc) => gc.tag === 'Skin');
            if (childHasSkins) {
              const sk = ch.children.find((gc) => gc.tag === 'Skin');
              const isCopyright = /copyright/i.test(sk.attrs?.name || '');
              const drawW = isCopyright ? Math.min(viewportW * 0.9, fw * Math.min(1.0, viewportW / 1280)) : (fw * scaleX);
              const drawH = isCopyright ? Math.round(fh * Math.min(1.0, viewportW / 1280)) : (fh * scaleY);
              const drawX = isCopyright
                ? (viewportW - drawW) * 0.5
                : ((offsetX + fx - 23) * scaleX);
              const drawY = isCopyright
                ? (viewportH - drawH - 5)
                : baseY;
              results.push({
                kind: 'skin',
                skin: sk.attrs?.name,
                x: drawX,
                y: drawY,
                w: drawW,
                h: drawH,
                vAlign
              });
            } else {
              collectDeco(ch, offsetX + fx, baseY, vAlign);
            }
          }
        };
        collectDeco(deco, 0, 0, 'top');
      }
    }

    const loginDlg = screenTree.children.find((d) => d.attrs?.name === 'login_dialog');
    if (loginDlg) {
      const [, , refW, refH] = parseRect(loginDlg.attrs?.frame, [0, 0, 1280, 960]);
      // CryEngine renders UI_Login widgets at crisp 1:1 native pixel resolution on >=1280x720 screens,
      // anchoring centered widgets to viewport middle and bottom bar buttons to viewport bottom.
      const scale = Math.max(0.75, Math.min(1.0, viewportW / Math.max(1, refW), viewportH / 720));
      const originX = (viewportW - refW * scale) * 0.5;
      const originY = (viewportH - refH * scale) * 0.5;

      const walkWidgets = (node, px = 0, py = 0) => {
        for (const ch of (node.children || [])) {
          if (ch.tag !== 'Widget') continue;
          const flags = String(ch.attrs?.flag || '').toLowerCase();
          if (flags.includes('not_visible') || (ch.attrs?.name || '') === 'prototype') continue;

          const [fx, fy, fw, fh] = parseRect(ch.attrs?.frame);
          const absX = px + fx;
          const absY = py + fy;
          const screenX = originX + absX * scale;
          let screenY = originY + absY * scale;
          if (ch.attrs?.v_pos_align === 'bottom' && node === loginDlg) {
            const marginBottom = Math.max(28, (refH - fy - fh)) * scale;
            screenY = viewportH - marginBottom - fh * scale;
          }

          const skinChild = (ch.children || []).find((gc) => gc.tag === 'Skin');
          const item = {
            kind: ch.attrs?.type || 'static',
            name: ch.attrs?.name || '',
            action: ch.attrs?.action || '',
            flags,
            preset: ch.attrs?.preset || null,
            skin: skinChild?.attrs?.name || null,
            text: this.tr(ch.attrs?.text || ''),
            textKey: ch.attrs?.text || '',
            textColor: parseColorRgba(ch.attrs?.text_color, undefined, this.colorTable),
            textOverColor: parseColorRgba(ch.attrs?.text_over_color || ch.attrs?.text_color, undefined, this.colorTable),
            halign: ch.attrs?.halign || 'center',
            valign: ch.attrs?.valign || 'middle',
            fontSize: Math.max(11, Math.round(Math.abs(Number(ch.attrs?.font_size) || 12) * scale)),
            tabstop: Number(ch.attrs?.tabstop) || 0,
            x: screenX,
            y: screenY,
            w: fw * scale,
            h: fh * scale,
            refW: fw,
            refH: fh,
            rawNode: ch
          };
          results.push(item);

          if ((ch.children || []).some((gc) => gc.tag === 'Widget')) {
            walkWidgets(ch, absX, absY);
          }
        }
      };
      walkWidgets(loginDlg, 0, 0);
    }

    return results;
  },


  _resolvePresetSkin(presetName, state = 'up', mainState = '0') {
    const pr = presetName ? this.presets.get(presetName) : null;
    if (!pr?.states) {
      return presetName && this.skins.has(presetName) ? presetName : null;
    }
    const st = String(state || 'up').toLowerCase();
    const effMain = (st === 'checked' || st === 'selected') ? '1' : String(mainState ?? '0');
    const effSub = (st === 'checked' || st === 'selected') ? 'up' : (st === 'push' ? 'down' : st);
    if (pr.statesByMain) {
      const exact = pr.statesByMain[`${effMain}:${effSub}`]
        || pr.statesByMain[`${effMain}:frame`]
        || pr.statesByMain[`${effMain}:slot`]
        || pr.statesByMain[`${effMain}:gauge`]
        || pr.statesByMain[`${effMain}:bg`];
      if (exact) return exact;
    }
    return pr.states[effSub]
      || pr.states.frame
      || pr.states.slot
      || pr.states.gauge
      || pr.states.fly_time
      || pr.states.bg
      || pr.states.normal
      || pr.states.default
      || pr.states.up
      || Object.values(pr.states)[0]
      || null;
  },

  _applyWidgetBackground(el, item) {
    if (!el || !item) return false;
    const w = Math.max(1, Math.round(item.refW || item.w || 64));
    const h = Math.max(1, Math.round(item.refH || item.h || 32));
    el._cryStateSkins = item.stateSkins || null;
    el._cryPreset = item.preset || null;
    el._cryRefW = w;
    el._cryRefH = h;

    const applyDirectSkin = (skinName) => {
      if (!skinName) return false;
      const url = this.renderSkinDataUrl(skinName, w, h);
      if (!url) return false;
      el.style.backgroundImage = `url("${url}")`;
      el.style.backgroundSize = '100% 100%';
      el.style.border = 'none';
      el.style.backgroundColor = 'transparent';
      if (el.dataset) el.dataset.crySkinKey = skinName;
      return true;
    };

    const applyPresetSkin = () => {
      if (!item.preset) return false;
      const preferredState = item.name === 'fly_btn'
        ? 'normal'
        : (item.kind === 'flygauge'
          ? 'fly_time'
          : (item.kind === 'gauge' ? 'gauge' : 'up'));
      const skUp = this._resolvePresetSkin(item.preset, preferredState)
        || this._resolvePresetSkin(item.preset, 'bg')
        || this._resolvePresetSkin(item.preset, 'up');
      const skOver = this._resolvePresetSkin(item.preset, 'over') || skUp;
      const skDown = this._resolvePresetSkin(item.preset, 'down') || skOver;
      const skSel = this._resolvePresetSkin(item.preset, 'selected') || skOver;
      const upUrl = skUp ? this.renderSkinDataUrl(skUp, w, h) : null;
      const overUrl = skOver ? this.renderSkinDataUrl(skOver, w, h) : upUrl;
      const downUrl = skDown ? this.renderSkinDataUrl(skDown, w, h) : overUrl;
      const selUrl = skSel ? this.renderSkinDataUrl(skSel, w, h) : overUrl;
      if (!upUrl) return false;
      el.style.backgroundImage = `url("${upUrl}")`;
      el.style.backgroundSize = '100% 100%';
      el.style.border = 'none';
      el.style.backgroundColor = 'transparent';
      if (el.dataset && skUp) el.dataset.crySkinKey = skUp;
      el._crySkins = { upUrl, overUrl, downUrl, selUrl };
      if (item.kind === 'button' || item.kind === 'tabbutton') {
        const restUrl = () => ((el.classList?.contains?.('selected') || el.classList?.contains?.('active')) && selUrl) ? selUrl : upUrl;
        el.addEventListener('mouseenter', () => {
          const u = (el.classList?.contains?.('selected') || el.classList?.contains?.('active')) ? (selUrl || overUrl) : overUrl;
          if (u) el.style.backgroundImage = `url("${u}")`;
          this._playUiHoverSound?.();
        });
        el.addEventListener('mouseleave', () => {
          const u = restUrl();
          if (u) el.style.backgroundImage = `url("${u}")`;
        });
        el.addEventListener('mousedown', () => { if (downUrl) el.style.backgroundImage = `url("${downUrl}")`; });
        el.addEventListener('mouseup', () => {
          const u = (el.classList?.contains?.('selected') || el.classList?.contains?.('active')) ? (selUrl || overUrl) : (overUrl || upUrl);
          if (u) el.style.backgroundImage = `url("${u}")`;
        });
      }
      return true;
    };

    const preferPreset = shouldPreferPresetOverChildSkin(this, item.preset, item.skin, w, h, item.kind);
    if (preferPreset) {
      if (applyPresetSkin()) return true;
      return applyDirectSkin(item.skin);
    }
    if (applyDirectSkin(item.skin)) return true;
    return applyPresetSkin();
  },

  setWidgetSkinState(el, stateKey, { mainState = null, tintCss = null, fallbackSkin = null } = {}) {
    if (!el) return false;
    const target = el.querySelector?.('.cry-ui-xml-gauge-fill') || el;
    const st = String(stateKey ?? '0').toLowerCase();
    const stateSkins = el._cryStateSkins || target._cryStateSkins || null;
    const preset = el._cryPreset || target._cryPreset || null;
    let skinName = (stateSkins instanceof Map ? stateSkins.get(st) : stateSkins?.[st]) || null;
    if (!skinName && preset) {
      skinName = this._resolvePresetSkin(preset, st, mainState !== null ? String(mainState) : st);
    }
    if (!skinName && fallbackSkin && (!this.skins || this.skins.size === 0 || this.skins.has(fallbackSkin))) {
      skinName = fallbackSkin;
    }
    if (!skinName) return false;
    const cacheTag = `${skinName}|${tintCss || ''}`;
    if (target.dataset?.crySkinKey === cacheTag) return true;
    const w = Math.max(1, Math.round(el._cryRefW || target._cryRefW || parseFloat(el.style?.width) || 32));
    const h = Math.max(1, Math.round(el._cryRefH || target._cryRefH || parseFloat(el.style?.height) || 32));
    const url = (tintCss && typeof this.renderTintedSkinDataUrl === 'function')
      ? this.renderTintedSkinDataUrl(skinName, w, h, tintCss)
      : this.renderSkinDataUrl(skinName, w, h);
    if (!url) return false;
    target.style.backgroundImage = `url("${url}")`;
    target.style.backgroundSize = '100% 100%';
    target.style.border = 'none';
    target.style.backgroundColor = 'transparent';
    if (target.dataset) target.dataset.crySkinKey = cacheTag;
    return true;
  },

  setButtonSelectedSkin(btn, isSelected) {
    if (!btn) return;
    btn.classList?.toggle?.('selected', Boolean(isSelected));
    const sk = btn._crySkins;
    if (!sk) return;
    const url = isSelected ? (sk.selUrl || sk.overUrl || sk.upUrl) : sk.upUrl;
    if (url) btn.style.backgroundImage = `url("${url}")`;
  },

  setGaugeValue(gaugeEl, ratio, labelText = null) {
    if (!gaugeEl) return;
    const clamped = Math.max(0, Math.min(1, Number.isFinite(Number(ratio)) ? Number(ratio) : 0));
    const fill = gaugeEl.querySelector?.('.cry-ui-xml-gauge-fill') || gaugeEl;
    const isCircular = gaugeEl.dataset?.gaugeAlign === 'circle'
      || (gaugeEl.dataset?.xmlKind === 'flygauge' && gaugeEl.dataset?.xmlWidget !== 'fly_btn');
    if (isCircular) {
      fill.style.clipPath = 'none';
      if (clamped <= 0.002) {
        fill.style.opacity = '0';
        fill.style.webkitMaskImage = 'none';
        fill.style.maskImage = 'none';
      } else if (clamped >= 0.998) {
        fill.style.opacity = '1';
        fill.style.webkitMaskImage = 'none';
        fill.style.maskImage = 'none';
      } else {
        const deg = (clamped * 360).toFixed(1);
        const mask = `conic-gradient(from 0deg, #000 0deg ${deg}deg, transparent ${deg}deg 360deg)`;
        fill.style.opacity = '1';
        fill.style.webkitMaskImage = mask;
        fill.style.maskImage = mask;
      }
    } else {
      fill.style.clipPath = `inset(0 ${((1 - clamped) * 100).toFixed(2)}% 0 0)`;
    }
    if (labelText !== null && labelText !== undefined) {
      let lbl = gaugeEl.querySelector?.('.cry-ui-widget-text');
      if (!lbl && typeof document !== 'undefined') {
        lbl = document.createElement('div');
        lbl.className = 'cry-ui-widget-text';
        lbl.style.fontFamily = this.getUiFontStack?.() || `"${this.uiFontFamilyName || 'AionUiSans'}", "Segoe UI", sans-serif`;
        lbl.style.justifyContent = 'center';
        lbl.style.fontSize = '11px';
        lbl.style.color = '#f4f6ee';
        gaugeEl.appendChild(lbl);
      }
      if (lbl) lbl.textContent = String(labelText);
    }
  },

  resolveDialogLayout(dialogNode, viewportW = 1280, viewportH = 720, { refScreenW = 1920, refScreenH = 1080, skipNames = null, hudDock = false, localCoords = false, forceHAlign = null, forceVAlign = null, leftOffset = 0, topOffset = 0, bottomOffset = 0, rightOffset = 0 } = {}) {
    if (!dialogNode) return { dialogRect: { x: 0, y: 0, w: viewportW, h: viewportH, refW: viewportW, refH: viewportH, scale: 1, localCoords }, items: [] };
    const [dfx, dfy, dfw, dfh] = parseRect(dialogNode.attrs?.frame, [0, 0, refScreenW, refScreenH]);
    const flagsDlg = String(dialogNode.attrs?.flag || '').toLowerCase();
    const isFullScreen = !hudDock && !localCoords && (flagsDlg.includes('alwaysfittoscreen') || (dfw >= refScreenW * 0.9 && dfh >= refScreenH * 0.9));
    let scale = 1.0;
    let dlgX = 0, dlgY = 0, dlgW = viewportW, dlgH = viewportH;
    let anchorX = 0, anchorY = 0;

    if (localCoords) {
      // Pure 1:1 native XML dialog-local coordinates: children sit inside the dialog root (0,0..dfw,dfh);
      // DesktopHudReflowHelper positions & scales only the dialog root box (zero per-child remounting!).
      scale = 1.0;
      dlgX = 0;
      dlgY = 0;
      dlgW = Math.max(1, dfw);
      dlgH = Math.max(1, dfh);
      const ha = forceHAlign || dialogNode.attrs?.h_pos_align || 'left';
      const va = forceVAlign || dialogNode.attrs?.v_pos_align || 'top';
      if (ha === 'right') anchorX = Math.max(0, viewportW - dlgW - (rightOffset || 8));
      else if (ha === 'center') anchorX = Math.max(0, Math.round((viewportW - dlgW) * 0.5));
      else anchorX = Math.max(4, leftOffset || dfx);
      if (va === 'bottom') anchorY = Math.max(0, viewportH - dlgH - (bottomOffset || 8));
      else if (va === 'middle') anchorY = Math.max(0, Math.round((viewportH - dlgH) * 0.5));
      else anchorY = Math.max(4, topOffset || dfy);
    } else if (isFullScreen) {
      scale = Math.min(viewportW / Math.max(1, dfw), viewportH / Math.max(1, dfh));
      dlgW = dfw * scale;
      dlgH = dfh * scale;
      dlgX = (viewportW - dlgW) * 0.5;
      dlgY = (viewportH - dlgH) * 0.5;
      anchorX = dlgX;
      anchorY = dlgY;
    } else if (hudDock) {
      const userUiScale = Number.isFinite(Number(this.hudUiScale))
        ? Math.max(0.75, Math.min(1.25, Number(this.hudUiScale)))
        : 1.0;
      const minFitScale = Math.min(viewportW / 1180, viewportH / 680, 1.0);
      scale = Math.max(0.72, Math.min(1.15, minFitScale * userUiScale));
      dlgW = Math.max(1, Math.min(viewportW, dfw * scale));
      dlgH = Math.max(1, dfh * scale);
      const ha = forceHAlign || dialogNode.attrs?.h_pos_align || 'left';
      const va = forceVAlign || dialogNode.attrs?.v_pos_align || 'top';
      if (ha === 'right') dlgX = Math.max(0, viewportW - dlgW - (rightOffset || 6));
      else if (ha === 'center') dlgX = Math.max(0, (viewportW - dlgW) * 0.5);
      else dlgX = Math.max(4, Math.min(viewportW - dlgW, leftOffset || (dfx * scale)));

      if (va === 'bottom') dlgY = Math.max(0, viewportH - dlgH - (bottomOffset || 4));
      else if (va === 'middle') dlgY = Math.max(0, (viewportH - dlgH) * 0.5);
      else dlgY = Math.max(4, Math.min(viewportH - dlgH, topOffset || (dfy * scale)));
      anchorX = dlgX;
      anchorY = dlgY;
    } else {
      scale = Math.max(0.65, Math.min(viewportW / Math.max(1, refScreenW), viewportH / Math.max(1, refScreenH), 1.15));
      dlgW = Math.max(1, dfw * scale);
      dlgH = Math.max(1, dfh * scale);
      const ha = forceHAlign || dialogNode.attrs?.h_pos_align || 'left';
      const va = forceVAlign || dialogNode.attrs?.v_pos_align || 'top';
      dlgX = ha === 'right'
        ? viewportW - Math.max(12, (refScreenW - dfx - dfw) * scale) - dlgW
        : ha === 'center'
          ? (viewportW - refScreenW * scale) * 0.5 + dfx * scale
          : dfx * scale;
      dlgY = va === 'bottom'
        ? viewportH - Math.max(8, (refScreenH - dfy - dfh) * scale) - dlgH
        : va === 'middle'
          ? (viewportH - refScreenH * scale) * 0.5 + dfy * scale
          : dfy * scale;
      anchorX = dlgX;
      anchorY = dlgY;
    }

    const items = [];
    const { defaultSkin: dlgDefaultSkin, stateSkins: dlgStateSkins } = collectWidgetStateSkins(dialogNode);
    if (!flagsDlg.includes('transparent') && (dialogNode.attrs?.preset || dlgDefaultSkin)) {
      items.push({
        kind: 'dialog_bg',
        name: dialogNode.attrs?.name || 'dialog',
        parentName: '',
        preset: dialogNode.attrs?.preset || null,
        skin: dlgDefaultSkin,
        stateSkins: dlgStateSkins,
        flags: flagsDlg,
        text: '',
        textColor: 'rgba(240,245,236,1)',
        textOverColor: 'rgba(255,255,255,1)',
        halign: 'left',
        valign: 'middle',
        fontSize: 13,
        fontStack: this.getUiFontStack?.() || `"${this.uiFontFamilyName || 'AionUiSans'}", sans-serif`,
        textShadow: '',
        x: dlgX,
        y: dlgY,
        w: dlgW,
        h: dlgH,
        refW: dfw,
        refH: dfh
      });
    }

    const walk = (node, px = 0, py = 0, parentName = '', tabCtx = null) => {
      for (const ch of (node.children || [])) {
        if (ch.tag !== 'Widget') continue;
        const name = ch.attrs?.name || '';
        if (skipNames && skipNames.has(name)) continue;
        const flags = String(ch.attrs?.flag || '').toLowerCase();
        if (flags.includes('not_visible') || name === 'prototype') continue;

        const kind = ch.attrs?.type || 'static';
        const [fx, fy, fw, fh] = parseRect(ch.attrs?.frame);
        if (node === dialogNode && isFullScreen && (fy >= dfh || fx >= dfw || fx + fw <= 0 || fy + fh <= 0)) {
          continue;
        }

        let childTabCtx = tabCtx;
        let itemTabsheet = tabCtx?.tabsheetName || null;
        let itemTabPageIdx = tabCtx?.tabPageIndex;
        let itemTabBtnIdx = undefined;

        if (kind === 'tabsheet') {
          childTabCtx = { tabsheetName: name || 'tabsheet', tabPageIndex: undefined, _nextPage: 0, _nextBtn: 0 };
        } else if (kind === 'tabpage' && tabCtx?.tabsheetName) {
          itemTabsheet = tabCtx.tabsheetName;
          itemTabPageIdx = tabCtx._nextPage++;
          childTabCtx = { ...tabCtx, tabPageIndex: itemTabPageIdx };
        } else if (kind === 'tabbutton' && tabCtx?.tabsheetName) {
          itemTabsheet = tabCtx.tabsheetName;
          itemTabBtnIdx = tabCtx._nextBtn++;
        }

        let absX = px + fx;
        let absY = py + fy;
        let sx = dlgX + absX * scale;
        let sy = dlgY + absY * scale;
        const isRootLevel = node === dialogNode || (node.attrs?.type === 'containerex' && !node.attrs?.name);
        if (isRootLevel && isFullScreen) {
          const ha = ch.attrs?.h_pos_align;
          const va = ch.attrs?.v_pos_align;
          if (ha === 'right') sx = viewportW - Math.max(8, (dfw - fx - fw) * scale) - fw * scale;
          else if (ha === 'left') sx = Math.max(8, fx * scale);
          if (va === 'bottom') sy = viewportH - Math.max(8, (dfh - fy - fh) * scale) - fh * scale;
          else if (va === 'top') sy = Math.max(8, fy * scale);
          absX = (sx - dlgX) / scale;
          absY = (sy - dlgY) / scale;
        }
        const rawColor = ch.attrs?.text_color;
        const isCharSelectTitle = ch.attrs?.text === 'STR_LOBBY_SELECT__TITLE';
        const fallbackColor = (rawColor === '0.0,0.0,0.0,1.0' && isFullScreen)
          ? (isCharSelectTitle ? '#eef4fc' : '#f0edd4')
          : parseColorRgba(rawColor, undefined, this.colorTable);
        const fStyle = resolveFontShaderStyle(this, ch.attrs, scale, fallbackColor);
        const textColor = isCharSelectTitle
          ? '#eef4fc'
          : ((rawColor === '0.0,0.0,0.0,1.0' && isFullScreen) ? '#f0edd4' : fStyle.color);
        const { defaultSkin, stateSkins } = collectWidgetStateSkins(ch);
        items.push({
          kind,
          name,
          parentName,
          tabsheetName: itemTabsheet,
          tabPageIndex: itemTabPageIdx,
          tabButtonIndex: itemTabBtnIdx,
          action: ch.attrs?.action || '',
          flags,
          preset: ch.attrs?.preset || null,
          skin: defaultSkin,
          stateSkins,
          text: this.tr(ch.attrs?.text || ''),
          textKey: ch.attrs?.text || '',
          tooltip: ch.attrs?.tooltip || '',
          textColor,
          textOverColor: fStyle.overColor || parseColorRgba(ch.attrs?.text_over_color || ch.attrs?.text_color, textColor, this.colorTable),
          halign: ch.attrs?.halign || 'center',
          valign: ch.attrs?.valign || fStyle.valign || 'middle',
          fontSize: fStyle.fontSize,
          fontName: fStyle.fontName,
          fontStack: fStyle.fontStack,
          textShadow: fStyle.textShadow,
          gaugeAlign: String(ch.attrs?.align || '').toLowerCase(),
          x: sx,
          y: sy,
          w: Math.max(0, fw * scale),
          h: Math.max(0, fh * scale),
          refW: fw,
          refH: fh,
          rawNode: ch
        });
        if ((ch.children || []).some((gc) => gc.tag === 'Widget')) {
          walk(ch, absX, absY, name || parentName, childTabCtx);
        }
      }
    };
    walk(dialogNode, 0, 0, '', null);
    return {
      dialogRect: { x: anchorX, y: anchorY, w: dlgW, h: dlgH, refW: dfw, refH: dfh, scale, localCoords },
      items
    };
  },

  async _ensureDialogTree(screenKey, fallbackPath) {
    const existing = this.wasm?.uiScreens?.[screenKey]?.tree;
    if (existing) return existing;
    if (!this.wasm?.decodeXmlFromPakAsync || !fallbackPath) return null;
    await this.wasm.locateAndMountMissingPaks?.([fallbackPath]);
    const dec = await this.wasm.decodeXmlFromPakAsync(fallbackPath);
    if (dec?.ok && dec.tree) {
      if (!this.wasm.uiScreens) this.wasm.uiScreens = {};
      this.wasm.uiScreens[screenKey] = { path: fallbackPath, rootTag: dec.rootTag, nodeCount: dec.nodeCount, tree: dec.tree };
      return dec.tree;
    }
    return null;
  },

  activateTabPage(container, tabsheetName, pageIndex) {
    if (!container || !tabsheetName) return;
    const idxStr = String(pageIndex);
    const children = container.children || [];
    for (let i = 0; i < children.length; i++) {
      const el = children[i];
      if (!el?.dataset) continue;
      if (el.dataset.tabSheet === tabsheetName && el.dataset.tabPageIndex !== undefined) {
        el.style.display = el.dataset.tabPageIndex === idxStr ? '' : 'none';
      }
      if (el.dataset.tabSheetTarget === tabsheetName && el.dataset.tabButtonIndex !== undefined) {
        el.classList?.toggle?.('active', el.dataset.tabButtonIndex === idxStr);
      }
    }
  },

  _mountResolvedDialogItems(container, items, { onButtonClick = null, onWidgetCreated = null, dialogName = '', usedIds = null } = {}) {
    const defaultUiFont = this.getUiFontStack?.() || `"${this.uiFontFamilyName || 'AionUiSans'}", "Segoe UI", sans-serif`;
    const createdByName = new Map();
    const listByName = new Map();
    const seenIds = usedIds instanceof Set ? usedIds : new Set();
    const assignUniqueId = (el, name) => {
      if (!name) return;
      const baseId = `cry-ui-${name}`;
      const existsInDoc = typeof document !== 'undefined' && typeof document.getElementById === 'function' && Boolean(document.getElementById(baseId));
      if (!seenIds.has(baseId) && !existsInDoc) {
        el.id = baseId;
        seenIds.add(baseId);
        return;
      }
      if (dialogName) {
        let scoped = `cry-ui-${dialogName}__${name}`;
        let suffix = 2;
        while (seenIds.has(scoped) || (typeof document !== 'undefined' && typeof document.getElementById === 'function' && Boolean(document.getElementById(scoped)))) {
          scoped = `cry-ui-${dialogName}__${name}_${suffix++}`;
        }
        el.id = scoped;
        seenIds.add(scoped);
      }
    };
    const register = (item, el) => {
      if (item.tooltip) {
        const tipText = this._cleanDisplayText(this.tr(item.tooltip));
        if (tipText && !/^STR_/i.test(tipText) && !el.title) el.title = tipText;
      }
      if (item.tabsheetName) el.dataset.tabSheet = item.tabsheetName;
      if (Number.isInteger(item.tabPageIndex)) {
        el.dataset.tabPageIndex = String(item.tabPageIndex);
        if (item.tabPageIndex > 0) el.style.display = 'none';
      }
      if (Number.isInteger(item.tabButtonIndex)) {
        el.dataset.tabButtonIndex = String(item.tabButtonIndex);
        el.dataset.tabSheetTarget = item.tabsheetName || '';
        if (item.tabButtonIndex === 0) el.classList?.add?.('active');
      }
      if (item.name) {
        if (!createdByName.has(item.name)) createdByName.set(item.name, el);
        if (!listByName.has(item.name)) listByName.set(item.name, []);
        listByName.get(item.name).push(el);
      }
      if (typeof onWidgetCreated === 'function') onWidgetCreated(item, el);
    };

    for (const item of items) {
      if (item.w <= 0 || item.h <= 0) continue;
      if (item.kind === 'container' && !item.skin && !item.preset
        && item.name !== 'radarcontainer' && item.name !== 'dist_info'
        && item.name !== 'htmlview_class_detail' && item.name !== 'class_desc'
        && item.name !== 'main_grid' && item.name !== 'server_grid' && item.name !== 'char_list') continue;

      const itemFont = item.fontStack || defaultUiFont;

      if (item.kind === 'button' || item.kind === 'tabbutton') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = item.kind === 'tabbutton' ? 'cry-ui-button cry-ui-xml-tabbtn' : 'cry-ui-button cry-ui-xml-btn';
        assignUniqueId(btn, item.name);
        btn.dataset.xmlWidget = item.name || '';
        btn.dataset.xmlKind = item.kind;
        if (item.parentName) btn.dataset.xmlParent = item.parentName;
        btn.textContent = this._cleanDisplayText(item.text);
        btn.style.left = `${Math.round(item.x)}px`;
        btn.style.top = `${Math.round(item.y)}px`;
        btn.style.width = `${Math.round(item.w)}px`;
        btn.style.height = `${Math.round(item.h)}px`;
        btn.style.color = item.textColor;
        btn.style.fontSize = `${item.fontSize}px`;
        btn.style.fontFamily = itemFont;
        if (item.textShadow) btn.style.textShadow = item.textShadow;
        if (item.valign === 'bottom') btn.style.alignItems = 'flex-end';
        else if (item.valign === 'top') btn.style.alignItems = 'flex-start';
        this._applyWidgetBackground(btn, item);
        btn.addEventListener('mouseenter', () => { btn.style.color = item.textOverColor; });
        btn.addEventListener('mouseleave', () => { btn.style.color = item.textColor; });
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this._playUiClickSound();
          if (item.kind === 'tabbutton' && item.tabsheetName && Number.isInteger(item.tabButtonIndex)) {
            this.activateTabPage(container, item.tabsheetName, item.tabButtonIndex);
          }
          if (typeof onButtonClick === 'function') onButtonClick(item, btn, e);
        });
        container.appendChild(btn);
        register(item, btn);
        continue;
      }

      if (item.kind === 'editbox' || item.kind === 'edit') {
        const input = document.createElement('input');
        input.type = item.flags.includes('password') ? 'password' : 'text';
        input.className = 'cry-ui-editbox';
        assignUniqueId(input, item.name);
        input.dataset.xmlWidget = item.name || '';
        input.dataset.xmlKind = item.kind;
        const maxLen = Number(item.rawNode?.attrs?.max_length);
        if (Number.isInteger(maxLen) && maxLen > 0) input.maxLength = maxLen;
        input.style.left = `${Math.round(item.x)}px`;
        input.style.top = `${Math.round(item.y)}px`;
        input.style.width = `${Math.round(item.w)}px`;
        input.style.height = `${Math.round(item.h)}px`;
        input.style.zIndex = '2';
        input.style.color = item.textColor || '#f4f0dc';
        input.style.fontSize = `${item.fontSize}px`;
        input.style.fontFamily = itemFont;
        this._applyWidgetBackground(input, item);
        container.appendChild(input);
        register(item, input);
        continue;
      }

      if (item.kind === 'slide') {
        const slider = document.createElement('input');
        slider.type = 'range';
        slider.className = 'cry-ui-xml-slider';
        assignUniqueId(slider, item.name);
        slider.dataset.xmlWidget = item.name || '';
        slider.dataset.xmlKind = 'slide';
        if (item.name === 'height_ruler') {
          slider.min = '85';
          slider.max = '115';
          slider.step = '1';
          slider.value = '100';
        } else {
          slider.min = '-100';
          slider.max = '100';
          slider.step = '1';
          slider.value = '0';
        }
        slider.style.left = `${Math.round(item.x)}px`;
        slider.style.top = `${Math.round(item.y)}px`;
        slider.style.width = `${Math.round(item.w)}px`;
        slider.style.height = `${Math.max(14, Math.round(item.h))}px`;
        slider.style.zIndex = '4';
        container.appendChild(slider);
        register(item, slider);
        continue;
      }

      if (item.kind === 'gauge' || item.kind === 'flygauge') {
        const wrap = document.createElement('div');
        wrap.className = 'cry-ui-skin cry-ui-xml-gauge';
        assignUniqueId(wrap, item.name);
        wrap.dataset.xmlWidget = item.name || '';
        wrap.dataset.xmlKind = item.kind;
        if (item.gaugeAlign) wrap.dataset.gaugeAlign = item.gaugeAlign;
        if (item.parentName) wrap.dataset.xmlParent = item.parentName;
        wrap.style.left = `${Math.round(item.x)}px`;
        wrap.style.top = `${Math.round(item.y)}px`;
        wrap.style.width = `${Math.round(item.w)}px`;
        wrap.style.height = `${Math.round(item.h)}px`;

        const fill = document.createElement('div');
        fill.className = 'cry-ui-xml-gauge-fill';
        this._applyWidgetBackground(fill, item);
        wrap._cryStateSkins = fill._cryStateSkins;
        wrap._cryPreset = fill._cryPreset;
        wrap._cryRefW = fill._cryRefW;
        wrap._cryRefH = fill._cryRefH;
        wrap.appendChild(fill);
        if (item.text) {
          this.setGaugeValue(wrap, 1, item.text);
        }
        container.appendChild(wrap);
        register(item, wrap);
        continue;
      }

      if (item.kind === 'checkbox') {
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'cry-ui-xml-checkbox';
        assignUniqueId(cb, item.name);
        cb.dataset.xmlWidget = item.name || '';
        cb.dataset.xmlKind = item.kind;
        cb.style.left = `${Math.round(item.x)}px`;
        cb.style.top = `${Math.round(item.y)}px`;
        cb.style.width = `${Math.round(item.w)}px`;
        cb.style.height = `${Math.round(item.h)}px`;
        container.appendChild(cb);
        register(item, cb);
        continue;
      }

      const div = document.createElement('div');
      div.className = item.kind === 'dialog_bg' ? 'cry-ui-skin cry-ui-dialog-bg' : `cry-ui-skin cry-ui-kind-${item.kind}`;
      assignUniqueId(div, item.name);
      div.dataset.xmlWidget = item.name || '';
      div.dataset.xmlKind = item.kind;
      if (item.parentName) div.dataset.xmlParent = item.parentName;
      div.style.left = `${Math.round(item.x)}px`;
      div.style.top = `${Math.round(item.y)}px`;
      div.style.width = `${Math.round(item.w)}px`;
      div.style.height = `${Math.round(item.h)}px`;
      if (item.kind === 'grid' || item.kind === 'listbox' || item.kind === 'combobox' || item.kind === 'itemview' || item.kind === 'staticex' || item.flags.includes('active')) {
        div.style.pointerEvents = 'auto';
      }
      this._applyWidgetBackground(div, item);
      const cleanLabel = this._cleanDisplayText(item.text);
      if (cleanLabel && item.kind !== 'grid') {
        const lbl = document.createElement('div');
        lbl.className = 'cry-ui-widget-text';
        lbl.textContent = cleanLabel;
        lbl.style.color = item.textColor;
        if (item.textKey === 'STR_LOBBY_SELECT__TITLE') {
          lbl.style.textShadow = '0 0 8px rgba(215, 238, 255, 0.55)';
          lbl.style.fontWeight = '600';
          lbl.style.letterSpacing = '0.02em';
        } else if (item.textShadow) {
          lbl.style.textShadow = item.textShadow;
        }
        lbl.style.fontSize = `${item.fontSize}px`;
        lbl.style.fontFamily = itemFont;
        lbl.style.justifyContent = item.halign === 'right' ? 'flex-end' : item.halign === 'left' ? 'flex-start' : 'center';
        lbl.style.alignItems = item.valign === 'top' ? 'flex-start' : item.valign === 'bottom' ? 'flex-end' : 'center';
        if (item.valign === 'top') {
          lbl.style.paddingTop = `${Math.max(4, Math.round(7 * (item.h / Math.max(1, item.refH || item.h))))}px`;
        }
        if (item.flags.includes('truncate')) {
          lbl.style.whiteSpace = 'nowrap';
          lbl.style.overflow = 'hidden';
          lbl.style.textOverflow = 'ellipsis';
          lbl.style.display = 'block';
          lbl.style.lineHeight = `${Math.max(14, Math.round(item.h))}px`;
          lbl.style.textAlign = item.halign === 'right' ? 'right' : item.halign === 'left' ? 'left' : 'center';
        }
        div.appendChild(lbl);
      }
      container.appendChild(div);
      register(item, div);
    }
    createdByName._allByName = listByName;
    return createdByName;
  },

  _makeSkinnedButton(id, text, w = 132, h = 28, onClick = null) {
    const btn = document.createElement('button');
    btn.type = 'button';
    if (id) btn.id = id;
    btn.className = 'cry-ui-panel-btn';
    btn.textContent = text;
    btn.style.fontFamily = this.getUiFontStack?.() || `"${this.uiFontFamilyName || 'AionUiSans'}", "Segoe UI", sans-serif`;
    const upSkin = this._resolvePresetSkin('v4_button', 'up') || 'lobby_button_default_up';
    const overSkin = this._resolvePresetSkin('v4_button', 'over') || 'lobby_button_default_over';
    const downSkin = this._resolvePresetSkin('v4_button', 'down') || 'lobby_button_default_down';
    const upUrl = this.renderSkinDataUrl(upSkin, w, h);
    const overUrl = this.renderSkinDataUrl(overSkin, w, h) || upUrl;
    const downUrl = this.renderSkinDataUrl(downSkin, w, h) || overUrl;
    if (upUrl) {
      btn.style.backgroundImage = `url("${upUrl}")`;
      btn.style.backgroundSize = '100% 100%';
      btn.style.border = 'none';
      btn.style.backgroundColor = 'transparent';
    }
    btn.addEventListener('mouseenter', () => { if (overUrl) btn.style.backgroundImage = `url("${overUrl}")`; });
    btn.addEventListener('mouseleave', () => { if (upUrl) btn.style.backgroundImage = `url("${upUrl}")`; });
    btn.addEventListener('mousedown', () => { if (downUrl) btn.style.backgroundImage = `url("${downUrl}")`; });
    btn.addEventListener('mouseup', () => { if (overUrl || upUrl) btn.style.backgroundImage = `url("${overUrl || upUrl}")`; });
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      this._playUiClickSound();
      if (typeof onClick === 'function') onClick(e);
    });
    return btn;
  }

};
