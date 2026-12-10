// frontend/js/ui/hud/DesktopHudReflowHelper.js
// Continuous live reflow of Desktop HUD clusters driven by XmlUiLayoutSolver (zero page reload on resize)
// plus Game Menu favourites synchronization (AAion0040 -> Start Bar).

const FAV_STORAGE_KEY = 'aion_web_game_menu_favourites_v1';
const DEFAULT_FAVOURITES = ['cha_inven', 'menu_map', 'cha_skill'];

export function loadGameMenuFavourites() {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(FAV_STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const clean = [...new Set(parsed.filter((v) => typeof v === 'string' && v.length > 0))].slice(0, 3);
        if (clean.length === parsed.length) return clean;
      }
    }
  } catch {}
  return [...DEFAULT_FAVOURITES];
}

export function toggleGameMenuFavourite(menuId) {
  const cur = loadGameMenuFavourites();
  if (typeof menuId !== 'string' || menuId.length === 0) return cur;
  const idx = cur.indexOf(menuId);
  if (idx >= 0) {
    cur.splice(idx, 1);
  } else {
    if (cur.length >= 3) cur.shift();
    cur.push(menuId);
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(cur));
    }
  } catch {}
  return cur;
}

export function formatAionCooldownText(remMs) {
  const ms = Math.max(0, Number(remMs) || 0);
  if (ms <= 0) return '0s';
  if (ms >= 60000) return `${Math.ceil(ms / 60000)}m`;
  if (ms >= 1000) return `${Math.ceil(ms / 1000)}s`;
  return `${(ms / 1000).toFixed(1)}`;
}

function measureLocalVisibleBounds(layerEl) {
  if (!layerEl) return null;
  const nativeW = parseFloat(layerEl.dataset?.nativeW) || parseFloat(layerEl.style?.width) || 0;
  const nativeH = parseFloat(layerEl.dataset?.nativeH) || parseFloat(layerEl.style?.height) || 0;
  const children = [...(layerEl.children || [])].filter((c) => {
    if (c.style?.display === 'none') return false;
    const l = parseFloat(c.style?.left);
    const t = parseFloat(c.style?.top);
    return Number.isFinite(l) && Number.isFinite(t);
  });
  let minL = Infinity;
  let minT = Infinity;
  let maxR = -Infinity;
  let maxB = -Infinity;
  for (const c of children) {
    const l = parseFloat(c.style.left);
    const t = parseFloat(c.style.top);
    const w = parseFloat(c.style.width) || c.offsetWidth || 0;
    const h = parseFloat(c.style.height) || c.offsetHeight || 0;
    if (w <= 0 && h <= 0) continue;
    if (l < minL) minL = l;
    if (t < minT) minT = t;
    if (l + w > maxR) maxR = l + w;
    if (t + h > maxB) maxB = t + h;
  }
  if (!Number.isFinite(minL) || !Number.isFinite(minT) || maxR <= minL || maxB <= minT) {
    if (nativeW > 0 && nativeH > 0) {
      return { children, minL: 0, minT: 0, maxR: nativeW, maxB: nativeH, w: nativeW, h: nativeH, nativeW, nativeH };
    }
    return null;
  }
  return {
    children,
    minL,
    minT,
    maxR,
    maxB,
    w: maxR - minL,
    h: maxB - minT,
    nativeW: nativeW || maxR,
    nativeH: nativeH || maxB
  };
}

function placeDialogBox(layerEl, screenX, screenY, scale = 1.0, bounds = null) {
  if (!layerEl) return null;
  const b = bounds || measureLocalVisibleBounds(layerEl);
  if (!b) return null;

  if (layerEl.dataset?.localDialog === '1') {
    const s = Math.max(0.5, Number(scale) || 1.0);
    // Align visible bounding box origin (b.minL, b.minT) to exact screen (screenX, screenY)
    const rootLeft = Math.round(screenX - b.minL * s);
    const rootTop = Math.round(screenY - b.minT * s);
    layerEl.style.left = `${rootLeft}px`;
    layerEl.style.top = `${rootTop}px`;
    layerEl.style.right = 'auto';
    layerEl.style.bottom = 'auto';
    layerEl.style.width = `${Math.round(b.nativeW)}px`;
    layerEl.style.height = `${Math.round(b.nativeH)}px`;
    layerEl.style.transformOrigin = 'top left';
    layerEl.style.transform = Math.abs(s - 1.0) > 0.004 ? `scale(${s.toFixed(4)})` : 'none';
    const visW = b.w * s;
    const visH = b.h * s;
    return {
      x: screenX,
      y: screenY,
      rootX: rootLeft,
      rootY: rootTop,
      w: visW,
      h: visH,
      right: screenX + visW,
      bottom: screenY + visH,
      scale: s,
      bounds: b
    };
  }

  // Legacy fullscreen-overlay fallback (shifts all positioned children including temporarily hidden nodes)
  const dx = Math.round(screenX - b.minL);
  const dy = Math.round(screenY - b.minT);
  if (dx !== 0 || dy !== 0) {
    for (const c of (layerEl.children || [])) {
      const cl = parseFloat(c.style?.left);
      const ct = parseFloat(c.style?.top);
      if (Number.isFinite(cl) && Number.isFinite(ct)) {
        c.style.left = `${Math.round(cl + dx)}px`;
        c.style.top = `${Math.round(ct + dy)}px`;
      }
    }
  }
  return {
    x: b.minL + dx,
    y: b.minT + dy,
    rootX: 0,
    rootY: 0,
    w: b.w,
    h: b.h,
    right: b.minL + dx + b.w,
    bottom: b.minT + dy + b.h,
    scale: 1,
    bounds: b
  };
}

export function computeDesktopHudScale(vw, vh, userUiScale = 1.0) {
  const userS = Number.isFinite(Number(userUiScale))
    ? Math.max(0.75, Math.min(1.35, Number(userUiScale)))
    : 1.0;
  // Crisp 1:1 native CryEngine pixels at 1920x1080; gentle proportional shrink below 1260x760
  // so Basic Status (384) + Quickbar (541) + Start Bar (255) never collide even at 1280x720.
  const fitW = vw < 1260 ? vw / 1260 : 1.0;
  const fitH = vh < 760 ? vh / 760 : 1.0;
  const fitScale = Math.min(fitW, fitH, 1.0);
  const minScale = (vw < 900 || vh < 520) ? 0.52 : 0.70;
  return Math.max(minScale, Math.min(1.35, fitScale * userS));
}

export function applyDesktopHudReflow(cryUi, solution) {
  if (!cryUi || !solution || typeof document === 'undefined') return false;
  const hud = document.getElementById('cry-ui-inworld-hud');
  if (!hud || typeof hud.querySelector !== 'function' || typeof hud.querySelectorAll !== 'function') return false;

  const vw = Math.max(320, Math.round(solution.viewport.width));
  const vh = Math.max(240, Math.round(solution.viewport.height));
  const solvedScale = Number(solution.scale);
  const rawU = cryUi.hudUiScale;
  const userUiScale = (rawU != null && rawU !== '' && Number.isFinite(Number(rawU)) && Number(rawU) > 0)
    ? Math.max(0.75, Math.min(1.35, Number(rawU)))
    : 1.0;
  const fallbackScale = computeDesktopHudScale(vw, vh, userUiScale);
  // XmlUiLayoutSolver already incorporates userUiScale inside solution.scale; avoid multiplying twice.
  const fitCap = Math.min(vw < 1260 ? vw / 1260 : (vw >= 2201 ? 1.35 : 1.32), vh < 760 ? Math.max(0.52, vh / 760) : 1.35);
  let s = (Number.isFinite(solvedScale) && solvedScale > 0)
    ? Math.max(0.52, Math.min(1.35, Math.min(fitCap, solvedScale)))
    : fallbackScale;
  const solvedExpH = Number(solution.rects?.get?.('exp_bar_cluster')?.h);
  const expH = (Number.isFinite(solvedExpH) && solvedExpH >= 4 && solvedExpH <= 10) ? Math.round(solvedExpH) : 6;
  const safeBottom = vh - expH - 6;

  // 1. Flush bottom full-width EXP bar
  const expEl = hud.querySelector('.cry-ui-exp-bar-root');
  if (expEl) {
    expEl.style.left = '0px';
    expEl.style.bottom = '0px';
    expEl.style.top = 'auto';
    expEl.style.width = `${vw}px`;
    expEl.style.height = `${expH}px`;
    expEl.style.transform = 'none';
  }

  // 2. Measure Bottom Clusters (Basic Status + Quickbars + Start Bar) using true native bounds
  const basicLayer = hud.querySelector('[data-xml-dialog="basic_status_dialog"]');
  const startLayer = hud.querySelector('[data-xml-dialog="start_dialog"]');
  const qbLayers = [...hud.querySelectorAll('#cry-ui-quickbars > .cry-ui-hud-dialog')];
  const qbMainLayer = qbLayers[0] || null;
  const qbAltLayer = qbLayers[1] || null;
  const qbCtrlLayer = qbLayers[2] || null;

  const statusB = measureLocalVisibleBounds(basicLayer);
  const startB = measureLocalVisibleBounds(startLayer);
  const qbMainB = measureLocalVisibleBounds(qbMainLayer);
  const qbAltB = measureLocalVisibleBounds(qbAltLayer);
  const qbCtrlB = measureLocalVisibleBounds(qbCtrlLayer);
  const radarLayer = hud.querySelector('[data-xml-dialog="radar_dialog"]');
  const radarB = measureLocalVisibleBounds(radarLayer);
  const questLayer = hud.querySelector('[data-xml-dialog="quest_indicator_dialog"]');
  const qB = measureLocalVisibleBounds(questLayer);
  const chatLayer = cryUi._chatWrapEl || hud.querySelector('[data-xml-dialog="chat_dialog"]');
  const chatInputLayer = cryUi._chatInputDialogEl || hud.querySelector('[data-xml-dialog="chat_input_dialog"]');
  const chatB = measureLocalVisibleBounds(chatLayer);
  const chatInputB = measureLocalVisibleBounds(chatInputLayer);
  const targetLayer = document.getElementById('cry-ui-target-dialog');
  const targetB = measureLocalVisibleBounds(targetLayer);
  const targetBuffLayer = document.getElementById('cry-ui-target-buff-strip');
  const tbB = targetBuffLayer?.dataset?.localDialog === '1' ? measureLocalVisibleBounds(targetBuffLayer) : null;
  const castLayer = document.getElementById('cry-ui-castbar');
  const cB = castLayer?.dataset?.localDialog === '1' ? measureLocalVisibleBounds(castLayer) : null;

  const sumScalableW = (basicLayer?.dataset?.localDialog === '1' && statusB ? statusB.w : 0)
    + (qbMainLayer?.dataset?.localDialog === '1' && qbMainB ? qbMainB.w : 0)
    + (startLayer?.dataset?.localDialog === '1' && startB ? startB.w : 0);
  const sumFixedW = (basicLayer?.dataset?.localDialog !== '1' && statusB ? statusB.w : 0)
    + (qbMainLayer?.dataset?.localDialog !== '1' && qbMainB ? qbMainB.w : 0)
    + (startLayer?.dataset?.localDialog !== '1' && startB ? startB.w : 0);
  if (sumScalableW > 0 && sumScalableW * s + sumFixedW + 36 > vw) {
    s = Math.max(0.52, (vw - sumFixedW - 36) / sumScalableW);
  }

  const scaleOf = (layer) => (layer?.dataset?.localDialog === '1' ? s : 1.0);
  const statusW = statusB ? statusB.w * scaleOf(basicLayer) : 0;
  const startW = startB ? startB.w * scaleOf(startLayer) : 0;
  const qbW = qbMainB ? qbMainB.w * scaleOf(qbMainLayer) : 541 * s;
  const qbH = qbMainB ? qbMainB.h * scaleOf(qbMainLayer) : 122 * s;

  // Compute guaranteed collision-free horizontal positions for Status | Quickbar | Start Bar
  let qbX = Math.round((vw - qbW) * 0.5);
  const minQbX = statusW > 0 ? Math.round(8 + statusW + 10) : 8;
  const maxQbX = startW > 0 ? Math.round(vw - 8 - startW - 10 - qbW) : Math.round(vw - 8 - qbW);
  if (qbX < minQbX && minQbX <= maxQbX) {
    qbX = minQbX;
  } else if (qbX > maxQbX && maxQbX >= minQbX) {
    qbX = maxQbX;
  } else if (minQbX > maxQbX) {
    qbX = Math.max(8, Math.min(vw - qbW - 8, minQbX));
  }

  // Place main Quickbar dialog root cleanly ABOVE EXP bar
  let qbPlaced = null;
  if (qbMainLayer && qbMainB) {
    const qbY = Math.max(8, Math.round(safeBottom - qbH));
    qbPlaced = placeDialogBox(qbMainLayer, qbX, qbY, scaleOf(qbMainLayer), qbMainB);
  }

  // Lock Alt & Ctrl Quickbar rows directly onto shortcut1's screen X with exact 2px CryEngine vertical gap
  const mainS = scaleOf(qbMainLayer);
  const mainSlot1 = qbMainLayer?.querySelector?.('[data-xml-widget="shortcut1"]');
  const mainSlot1LocalL = mainSlot1 ? parseFloat(mainSlot1.style?.left) : 3;
  const mainSlot1LocalT = mainSlot1 ? parseFloat(mainSlot1.style?.top) : 81;
  const alignSlotScreenX = qbPlaced
    ? (qbMainLayer?.dataset?.localDialog === '1'
      ? qbPlaced.rootX + (Number.isFinite(mainSlot1LocalL) ? mainSlot1LocalL : 3) * mainS
      : (Number.isFinite(mainSlot1LocalL) ? mainSlot1LocalL : qbPlaced.x))
    : qbX;
  let qbStackScreenTop = qbPlaced
    ? (qbMainLayer?.dataset?.localDialog === '1'
      ? qbPlaced.rootY + (Number.isFinite(mainSlot1LocalT) ? mainSlot1LocalT : 81) * mainS
      : (Number.isFinite(mainSlot1LocalT) ? mainSlot1LocalT : qbPlaced.y))
    : (safeBottom - 44 * s);

  const stackRowAbove = (rowLayer, rowB) => {
    if (!rowLayer || !rowB) return;
    const rs = scaleOf(rowLayer);
    const s1 = rowLayer.querySelector?.('[data-xml-widget="shortcut1"]');
    const s1OffX = s1 && Number.isFinite(parseFloat(s1.style?.left))
      ? (parseFloat(s1.style.left) - rowB.minL) * rs
      : 0;
    const rowW = rowB.w * rs;
    const rowH = rowB.h * rs;
    const targetX = Math.max(8, Math.min(vw - rowW - 8, Math.round(alignSlotScreenX - s1OffX)));
    const targetY = Math.max(8, Math.round(qbStackScreenTop - rowH - 2 * rs));
    const placed = placeDialogBox(rowLayer, targetX, targetY, rs, rowB);
    if (placed) qbStackScreenTop = placed.y;
  };
  stackRowAbove(qbAltLayer, qbAltB);
  stackRowAbove(qbCtrlLayer, qbCtrlB);

  // Place Player Status cleanly to the LEFT of Quickbar and ABOVE EXP bar (Aion0006.jpg parity)
  let statusPlaced = null;
  if (basicLayer && statusB) {
    const bs = scaleOf(basicLayer);
    const stH = statusB.h * bs;
    const targetStatusX = Math.max(8, Math.round((qbPlaced ? qbPlaced.x : qbX) - statusW - 10));
    const targetStatusY = Math.max(8, Math.round(safeBottom - stH));
    if (qbPlaced && targetStatusX + statusW > qbPlaced.x - 4) {
      statusPlaced = placeDialogBox(basicLayer, 8, Math.max(8, Math.round(qbStackScreenTop - stH - 8)), bs, statusB);
    } else {
      statusPlaced = placeDialogBox(basicLayer, targetStatusX, targetStatusY, bs, statusB);
    }
  }

  // Place Start Bar cleanly at bottom-right ABOVE EXP bar (zero dead space, zero EXP overlap)
  let startPlaced = null;
  if (startLayer && startB) {
    const ss = scaleOf(startLayer);
    const startX = Math.max(8, Math.round(vw - startB.w * ss - 8));
    let startY = Math.max(8, Math.round(safeBottom - startB.h * ss));
    if (qbPlaced && startX < qbPlaced.right + 4) {
      startY = Math.max(8, Math.round(qbStackScreenTop - startB.h * ss - 8));
    }
    startPlaced = placeDialogBox(startLayer, startX, startY, ss, startB);
  }

  // 3. Top-Right Radar strictly clamped inside [8..vw-8]
  let radarPlaced = null;
  if (radarLayer && radarB) {
    const rs = scaleOf(radarLayer);
    const radarX = Math.max(8, Math.round(vw - radarB.w * rs - 8));
    const radarY = 8;
    radarPlaced = placeDialogBox(radarLayer, radarX, radarY, rs, radarB);
  }

  // 4. Quest Tracker strictly BELOW Radar's TRUE bottom edge
  const qEl = document.getElementById('cry-ui-quest-tracker');
  const qTop = Math.round((radarPlaced ? radarPlaced.bottom : 374 * s) + 10);
  const qMaxBottom = (startPlaced ? startPlaced.y : safeBottom) - 10;
  const qMaxH = Math.max(0, Math.min(300, qMaxBottom - qTop));
  if (questLayer && qB) {
    const qs = scaleOf(questLayer);
    placeDialogBox(questLayer, Math.max(8, Math.round(vw - qB.w * qs - 10)), qTop, qs, qB);
  }
  if (qEl) {
    const qInsideScaledLocal = Boolean(questLayer && questLayer.dataset?.localDialog === '1' && qEl.parentElement === questLayer);
    if (!qInsideScaledLocal) {
      qEl.style.top = `${qTop}px`;
      qEl.style.right = '10px';
      qEl.style.left = 'auto';
    }
    qEl.style.maxHeight = `${Math.round(qMaxH / (qInsideScaledLocal ? s : 1))}px`;
  }

  // 5. Chat Dialog + Native Chat Input Dialog cleanly left-aligned ABOVE Player Status
  const chatInputH = chatInputB ? chatInputB.h * scaleOf(chatInputLayer) : 0;
  if (chatLayer && chatB) {
    const cs = scaleOf(chatLayer);
    const chatBottomLimit = Math.round((statusPlaced ? statusPlaced.y : (qbPlaced ? qbPlaced.y : safeBottom)) - 10 - (chatInputH > 0 ? chatInputH + 2 : 0));
    const chatY = Math.max(48, Math.round(chatBottomLimit - chatB.h * cs));
    const chatPlaced = placeDialogBox(chatLayer, 8, chatY, cs, chatB);
    if (chatInputLayer && chatInputB && chatPlaced) {
      placeDialogBox(chatInputLayer, 8, Math.round(chatPlaced.bottom + 2), scaleOf(chatInputLayer), chatInputB);
    }
  }

  // 6. Top-Center Target Info + Target Buffs strictly centered inside viewport
  let targetPlaced = null;
  if (targetLayer && targetB) {
    const ts = scaleOf(targetLayer);
    const tgtW = targetB.w * ts;
    const tgtX = Math.max(8, Math.min(vw - tgtW - 8, Math.round((vw - tgtW) * 0.5)));
    targetPlaced = placeDialogBox(targetLayer, tgtX, 10, ts, targetB);
  }
  if (targetBuffLayer?.dataset?.localDialog === '1' && tbB) {
    const tbs = scaleOf(targetBuffLayer);
    const tbX = Math.max(8, Math.round((vw - tbB.w * tbs) * 0.5));
    const tbY = Math.round((targetPlaced ? targetPlaced.bottom : 96 * s) + 4);
    placeDialogBox(targetBuffLayer, tbX, tbY, tbs, tbB);
  }

  // 7. Cast Bar (skill_delay_dialog) directly above quickbar stack
  if (castLayer?.dataset?.localDialog === '1' && cB) {
    const cs = scaleOf(castLayer);
    const cX = Math.max(8, Math.round((vw - cB.w * cs) * 0.5));
    const cY = Math.max(12, Math.round(qbStackScreenTop - cB.h * cs - 14));
    placeDialogBox(castLayer, cX, cY, cs, cB);
  }

  return true;
}
