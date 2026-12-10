// frontend/js/ui/pak/PakStylePrimitives.js
// Shared CryEngine XML rect/pair/color parsers, 9-slice atlas renderer, skinned surfaces & window drag wire-up.

export function parseRect(str, fallback = [0, 0, 0, 0]) {
  if (!str) return fallback;
  const parts = String(str).split(',').map((n) => Number(n.trim()));
  if (parts.length < 4 || parts.some((n) => !Number.isFinite(n))) return fallback;
  return [parts[0], parts[1], parts[2], parts[3]];
}

export function parsePair(str, fallback = [0, 0]) {
  if (!str) return fallback;
  const parts = String(str).split(',').map((n) => Number(n.trim()));
  if (parts.length < 2 || parts.some((n) => !Number.isFinite(n))) return fallback;
  return [parts[0], parts[1]];
}

export function parseColorRgba(str, fallback = 'rgba(235, 242, 232, 0.96)', colorTable = null, forceByteScale = false) {
  if (str === undefined || str === null || str === '') return fallback;
  const raw = String(str).trim();
  if (!raw) return fallback;
  if (colorTable && colorTable.has(raw.toLowerCase())) {
    return colorTable.get(raw.toLowerCase());
  }
  const parts = raw.split(',').map((n) => Number(n.trim()));
  if (parts.length < 3 || parts.some((n) => !Number.isFinite(n))) return fallback;
  const isByteScale = forceByteScale || parts.some((n) => n > 1.0);
  const norm = (v, isAlpha = false) => {
    const f = isByteScale ? (v / 255.0) : v;
    const clamped = Math.max(0, Math.min(1, f));
    return isAlpha ? clamped : Math.round(clamped * 255);
  };
  const r = norm(parts[0]);
  const g = norm(parts[1]);
  const b = norm(parts[2]);
  const a = parts.length >= 4 && Number.isFinite(parts[3]) ? norm(parts[3], true) : 1;
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

/**
 * True CryEngine 9-slice (and 3-slice horizontal/vertical) tiled renderer.
 * Corners draw at exact pixel dimensions; edges tile along their stretch axis;
 * center tiles cleanly across both axes without smearing ornate frame borders.
 */
export function renderTiledNineSlice(ctx, atlas, attrs, w, h) {
  const lt = parseRect(attrs.src_left_top);
  const mt = parseRect(attrs.src_middle_top);
  const rt = parseRect(attrs.src_right_top);
  const lm = parseRect(attrs.src_left_middle);
  const mm = parseRect(attrs.src_middle_middle);
  const rm = parseRect(attrs.src_right_middle);
  const lb = parseRect(attrs.src_left_bottom);
  const mb = parseRect(attrs.src_middle_bottom);
  const rb = parseRect(attrs.src_right_bottom);

  const sLT = parsePair(attrs.size_left_top, [lt[2], lt[3]]);
  const sRT = parsePair(attrs.size_right_top, [rt[2], rt[3]]);
  const sLM = parsePair(attrs.size_left_middle, [lm[2], lm[3]]);
  const sRM = parsePair(attrs.size_right_middle, [rm[2], rm[3]]);
  const sLB = parsePair(attrs.size_left_bottom, [lb[2], lb[3]]);
  const sRB = parsePair(attrs.size_right_bottom, [rb[2], rb[3]]);

  const rawLeft = Math.max(sLT[0], sLM[0], sLB[0], 0);
  const rawRight = Math.max(sRT[0], sRM[0], sRB[0], 0);
  const rawTop = Math.max(sLT[1], sRT[1], 0);
  const rawBot = Math.max(sLB[1], sRB[1], 0);

  const leftW = rawLeft + rawRight > w ? Math.floor((rawLeft / Math.max(1, rawLeft + rawRight)) * w) : rawLeft;
  const rightW = rawLeft + rawRight > w ? Math.max(0, w - leftW) : rawRight;
  const topH = rawTop + rawBot > h ? Math.floor((rawTop / Math.max(1, rawTop + rawBot)) * h) : rawTop;
  const botH = rawTop + rawBot > h ? Math.max(0, h - topH) : rawBot;
  const midW = Math.max(0, w - leftW - rightW);
  const midH = Math.max(0, h - topH - botH);

  const isTiled = String(attrs.type || '').toLowerCase() === 'tiled';
  const repAttr = String(attrs.repeat ?? '').trim().toLowerCase();
  const repXAttr = String(attrs.repeat_x ?? '').trim().toLowerCase();
  const repYAttr = String(attrs.repeat_y ?? '').trim().toLowerCase();
  const allowRepeat = repAttr !== 'false' && repAttr !== '0';
  const allowTileX = isTiled && allowRepeat && repXAttr !== '0' && repXAttr !== 'false';
  // For 3-slice horizontal skins (no top/bottom bands, e.g. v3_hud_subzone_name_s2, v3_exp_bar_bg),
  // stretch vertically cleanly to avoid 1px wrap seam artifacts unless repeat_y is explicitly enabled.
  const isThreeSliceH = topH === 0 && botH === 0 && (lm[2] > 0 || rm[2] > 0);
  const isThreeSliceV = leftW === 0 && rightW === 0 && (mt[3] > 0 || mb[3] > 0);
  const allowTileY = isTiled && allowRepeat && repYAttr !== '0' && repYAttr !== 'false' && (!isThreeSliceH || repYAttr === '1' || repYAttr === 'true');
  const effTileX = allowTileX && (!isThreeSliceV || repXAttr === '1' || repXAttr === 'true');

  const drawPatch = (src, dx, dy, dw, dh, tileX = false, tileY = false) => {
    if (src[2] <= 0 || src[3] <= 0 || dw <= 0 || dh <= 0) return;
    const doX = tileX && effTileX;
    const doY = tileY && allowTileY;
    if (!doX && !doY) {
      ctx.drawImage(atlas, src[0], src[1], src[2], src[3], dx, dy, dw, dh);
      return;
    }
    const stepX = doX ? Math.max(1, src[2]) : dw;
    const stepY = doY ? Math.max(1, src[3]) : dh;
    for (let y = 0; y < dh; y += stepY) {
      const sliceH = Math.min(stepY, dh - y);
      const srcH = doY ? Math.max(1, Math.round((sliceH / stepY) * src[3])) : src[3];
      for (let x = 0; x < dw; x += stepX) {
        const sliceW = Math.min(stepX, dw - x);
        const srcW = doX ? Math.max(1, Math.round((sliceW / stepX) * src[2])) : src[2];
        ctx.drawImage(atlas, src[0], src[1], srcW, srcH, dx + x, dy + y, sliceW, sliceH);
      }
    }
  };

  drawPatch(lt, 0, 0, leftW, topH, false, false);
  drawPatch(mt, leftW, 0, midW, topH, true, false);
  drawPatch(rt, leftW + midW, 0, rightW, topH, false, false);

  drawPatch(lm, 0, topH, leftW, midH, false, true);
  drawPatch(mm, leftW, topH, midW, midH, true, true);
  drawPatch(rm, leftW + midW, topH, rightW, midH, false, true);

  // Optional 11-slice middle-bottom left/right accents (used by select Classic 5.0 dialogs)
  const mbl = parseRect(attrs.src_middle_bottom_left);
  const mbr = parseRect(attrs.src_middle_bottom_right);
  const sMBL = parsePair(attrs.size_middle_bottom_left, [mbl[2], mbl[3]]);
  const sMBR = parsePair(attrs.size_middle_bottom_right, [mbr[2], mbr[3]]);
  const mblW = (mbl[2] > 0 && midW > sMBL[0] + sMBR[0]) ? Math.max(0, sMBL[0]) : 0;
  const mbrW = (mbr[2] > 0 && midW > sMBL[0] + sMBR[0]) ? Math.max(0, sMBR[0]) : 0;

  drawPatch(lb, 0, topH + midH, leftW, botH, false, false);
  if (mblW > 0) drawPatch(mbl, leftW, topH + midH, mblW, botH, false, false);
  drawPatch(mb, leftW + mblW, topH + midH, Math.max(0, midW - mblW - mbrW), botH, true, false);
  if (mbrW > 0) drawPatch(mbr, leftW + midW - mbrW, topH + midH, mbrW, botH, false, false);
  drawPatch(rb, leftW + midW, topH + midH, rightW, botH, false, false);
}

export function resolveDialogClientOffset(renderer, dialogNode) {
  if (!dialogNode) return { x: 0, y: 0, titleH: 28, border: 3 };
  const flags = String(dialogNode.attrs?.flag || '').toLowerCase();
  const hasTitle = flags.includes('title') || Boolean(dialogNode.attrs?.title_text);
  const presetName = dialogNode.attrs?.preset || '';
  const skinName = renderer?._resolvePresetSkin?.(presetName, 'frame') || presetName;
  const sk = skinName ? renderer?.skins?.get?.(skinName) : null;
  const border = Math.max(0, Number(sk?.attrs?.border ?? (presetName ? 3 : 0)) || 0);
  if (flags.includes('transparent') || (!presetName && !hasTitle)) {
    return { x: 0, y: 0, titleH: 0, border: 0 };
  }
  const isV4Compact = /^v4_dialog/i.test(presetName);
  const titleH = hasTitle ? (isV4Compact ? 18 : 30) : border;
  return { x: border, y: titleH, titleH, border };
}

export function isCheckboxWidget(node) {
  const kind = String(node?.attrs?.type || '').toLowerCase();
  const style = String(node?.attrs?.style || '').toLowerCase();
  const preset = String(node?.attrs?.preset || '').toLowerCase();
  if (preset.includes('expand')) return false;
  return kind === 'checkbox' || style === 'checkbox' || preset === 'v4_check' || preset === 'v3_radio' || preset.includes('_check');
}

export function collectWidgetStateSkins(node) {
  const stateSkins = {};
  let defaultSkin = null;
  for (const gc of (node?.children || [])) {
    if (gc.tag !== 'Skin' || !gc.attrs?.name) continue;
    const st = String(gc.attrs.state ?? '').trim().toLowerCase();
    if (st) {
      stateSkins[st] = gc.attrs.name;
      if (!defaultSkin && (st === '0' || st === 'frame' || st === 'normal' || st === 'up')) {
        defaultSkin = gc.attrs.name;
      }
    } else if (!defaultSkin) {
      defaultSkin = gc.attrs.name;
    }
  }
  return { defaultSkin, stateSkins };
}

export function shouldPreferPresetOverChildSkin(renderer, presetName, childSkinName, refW = 0, refH = 0, widgetKind = '') {
  if (!presetName || !childSkinName || !renderer) return false;
  const prSkinName = renderer._resolvePresetSkin?.(presetName, 'frame') || renderer._resolvePresetSkin?.(presetName, 'up');
  if (!prSkinName || prSkinName === childSkinName) return false;
  const prSk = renderer.skins?.get?.(prSkinName);
  const chSk = renderer.skins?.get?.(childSkinName);
  if (!prSk?.attrs?.src_image || !chSk?.attrs?.src_image) {
    return String(widgetKind).toLowerCase() === 'image';
  }
  const [, , pw, ph] = parseRect(prSk.attrs.src_image);
  const [, , cw, ch] = parseRect(chSk.attrs.src_image);
  if (refW > 0 && refH > 0 && pw > 0 && ph > 0 && cw > 0 && ch > 0) {
    const errPreset = Math.abs(pw - refW) + Math.abs(ph - refH);
    const errChild = Math.abs(cw - refW) + Math.abs(ch - refH);
    if (errPreset < errChild) return true;
  }
  return false;
}

export function resolveFontShaderStyle(renderer, attrs = {}, scale = 1, fallbackColor = '#e6edf4') {
  const shaderName = attrs?.font || '';
  const sh = renderer?.getFontShader?.(shaderName) || null;
  const rawFs = Number(attrs?.font_size);
  const baseSize = (Number.isFinite(rawFs) && rawFs !== 0)
    ? Math.abs(rawFs)
    : (sh?.logicalSize || 12);
  const fontSize = Math.max(9.5, Math.round(baseSize * scale));
  const color = attrs?.text_color
    ? parseColorRgba(attrs.text_color, sh?.color || fallbackColor, renderer?.colorTable)
    : (sh?.color || fallbackColor);
  const overColor = attrs?.text_over_color
    ? parseColorRgba(attrs.text_over_color, sh?.over || color, renderer?.colorTable)
    : (sh?.over || (attrs?.text_color ? color : '#fff6d8'));
  const hasOutline = String(attrs?.text_outline || '').toLowerCase() === 'true';
  const hasShade = String(attrs?.text_shade || '').toLowerCase() === 'true' || Boolean(sh?.shadow);
  let textShadow = '';
  if (hasOutline) {
    textShadow = '0 0 2px #000, 1px 0 1px #000, -1px 0 1px #000, 0 1px 1px #000, 0 -1px 1px #000';
  } else if (hasShade) {
    textShadow = '1px 1px 2px rgba(0, 0, 0, 0.92)';
  }
  const fontStack = renderer?.getUiFontStack?.(shaderName) || '"AionUiSans", "DejaVu Sans", "Segoe UI", "Inter", sans-serif';
  return { fontSize, color, overColor, textShadow, fontStack };
}

export function getWidgetBgSkin(renderer, node, state = 'up', mainState = '0') {
  if (!renderer || !node) return null;
  const { defaultSkin } = collectWidgetStateSkins(node);
  const preset = node.attrs?.preset || null;
  const [, , fw, fh] = parseRect(node.attrs?.frame, [0, 0, 0, 0]);
  const kind = String(node.attrs?.type || '').toLowerCase();
  const preferPreset = shouldPreferPresetOverChildSkin(renderer, preset, defaultSkin, fw, fh, kind);

  if (defaultSkin && !preferPreset && mainState === '0' && (state === 'up' || state === 'bg' || state === 'frame')) {
    return defaultSkin;
  }
  if (preset) {
    const pref = (kind === 'gauge' || kind === 'flygauge')
      ? 'gauge'
      : (kind === 'itemview' ? 'slot' : state);
    return renderer._resolvePresetSkin(preset, pref, mainState)
      || renderer._resolvePresetSkin(preset, 'frame', mainState)
      || renderer._resolvePresetSkin(preset, 'bg', mainState)
      || renderer._resolvePresetSkin(preset, 'up', mainState);
  }
  return defaultSkin || null;
}

export function applySkinnedSurface(renderer, el, skinName, w, h) {
  if (!renderer || !el || !skinName) return false;
  const url = renderer.renderSkinDataUrl(skinName, Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
  if (!url) return false;
  el.style.backgroundImage = `url("${url}")`;
  el.style.backgroundSize = '100% 100%';
  el.style.backgroundRepeat = 'no-repeat';
  el.style.backgroundColor = 'transparent';
  el.style.border = 'none';
  return true;
}

export function wireDragHandle(handleEl, targetEl, excludeEl = null) {
  if (typeof window === 'undefined' || !handleEl || typeof handleEl.addEventListener !== 'function') return;
  const startDrag = (startX, startY, moveEvName, endEvName, getCoords) => {
    if (targetEl?.classList?.contains?.('aion-mob-sheet')) return;
    const rect = targetEl.getBoundingClientRect?.();
    const baseLeft = rect ? rect.left : (parseFloat(targetEl.style.left) || 200);
    const baseTop = rect ? rect.top : (parseFloat(targetEl.style.top) || 100);
    targetEl.style.transform = 'none';
    targetEl.style.left = `${Math.round(baseLeft)}px`;
    targetEl.style.top = `${Math.round(baseTop)}px`;
    const onMove = (mv) => {
      const { x, y } = getCoords(mv);
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 720;
      const nx = Math.max(0, Math.min(vw - 48, Math.round(baseLeft + (x - startX))));
      const ny = Math.max(0, Math.min(vh - 34, Math.round(baseTop + (y - startY))));
      targetEl.style.left = `${nx}px`;
      targetEl.style.top = `${ny}px`;
    };
    const onUp = () => {
      window.removeEventListener?.(moveEvName, onMove);
      window.removeEventListener?.(endEvName, onUp);
      if (endEvName === 'pointerup') window.removeEventListener?.('pointercancel', onUp);
    };
    window.addEventListener?.(moveEvName, onMove, { passive: true });
    window.addEventListener?.(endEvName, onUp);
    if (endEvName === 'pointerup') window.addEventListener?.('pointercancel', onUp);
  };
  handleEl.addEventListener('mousedown', (downEv) => {
    if (excludeEl && (downEv.target === excludeEl || excludeEl.contains?.(downEv.target))) return;
    if (downEv.button !== undefined && downEv.button !== 0) return;
    startDrag(Number(downEv.clientX) || 0, Number(downEv.clientY) || 0, 'mousemove', 'mouseup', (e) => ({
      x: Number(e.clientX) || 0,
      y: Number(e.clientY) || 0
    }));
  });
  handleEl.addEventListener('pointerdown', (downEv) => {
    if (downEv.pointerType === 'mouse') return;
    if (excludeEl && (downEv.target === excludeEl || excludeEl.contains?.(downEv.target))) return;
    startDrag(Number(downEv.clientX) || 0, Number(downEv.clientY) || 0, 'pointermove', 'pointerup', (e) => ({
      x: Number(e.clientX) || 0,
      y: Number(e.clientY) || 0
    }));
  });
}
