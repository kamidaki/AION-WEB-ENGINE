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
      if (Array.isArray(parsed) && parsed.length <= 3) return parsed;
    }
  } catch {}
  return [...DEFAULT_FAVOURITES];
}

export function toggleGameMenuFavourite(menuId) {
  const cur = loadGameMenuFavourites();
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
  if (ms >= 60000) return `${Math.ceil(ms / 60000)}m`;
  if (ms >= 1000) return `${Math.ceil(ms / 1000)}s`;
  return `${(ms / 1000).toFixed(1)}`;
}

function measureLayerBounds(layerEl) {
  if (!layerEl) return null;
  const children = [...(layerEl.children || [])].filter((c) => {
    if (c.style?.display === 'none') return false;
    const l = parseFloat(c.style?.left);
    const t = parseFloat(c.style?.top);
    return Number.isFinite(l) && Number.isFinite(t);
  });
  if (children.length === 0) return null;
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
  if (!Number.isFinite(minL) || !Number.isFinite(minT) || maxR <= minL || maxB <= minT) return null;
  return { children, minL, minT, maxR, maxB, w: maxR - minL, h: maxB - minT };
}

function moveLayerTo(layerEl, targetX, targetY) {
  const b = measureLayerBounds(layerEl);
  if (!b) return null;
  const dx = Math.round(targetX - b.minL);
  const dy = Math.round(targetY - b.minT);
  if (dx !== 0 || dy !== 0) {
    for (const c of b.children) {
      c.style.left = `${Math.round(parseFloat(c.style.left) + dx)}px`;
      c.style.top = `${Math.round(parseFloat(c.style.top) + dy)}px`;
    }
  }
  return { x: b.minL + dx, y: b.minT + dy, w: b.w, h: b.h, right: b.minL + dx + b.w, bottom: b.minT + dy + b.h };
}

export function applyDesktopHudReflow(cryUi, solution) {
  if (!cryUi || !solution || typeof document === 'undefined') return false;
  const hud = document.getElementById('cry-ui-inworld-hud');
  if (!hud) return false;

  const vw = Math.max(320, Math.round(solution.viewport.width));
  const vh = Math.max(240, Math.round(solution.viewport.height));
  const expH = 6;
  const safeBottom = vh - expH - 6;

  // 1. Flush bottom full-width EXP bar
  const expEl = hud.querySelector('.cry-ui-exp-bar-root');
  if (expEl) {
    expEl.style.left = '0px';
    expEl.style.bottom = '0px';
    expEl.style.top = 'auto';
    expEl.style.width = `${vw}px`;
    expEl.style.height = `${expH}px`;
  }

  // 2. Measure Bottom Clusters (Status + Quickbars + Start Bar) using TRUE PAK bounding boxes
  const basicLayer = hud.querySelector('[data-xml-dialog="basic_status_dialog"]');
  const startLayer = hud.querySelector('[data-xml-dialog="start_dialog"]');
  const qbLayers = [...hud.querySelectorAll('#cry-ui-quickbars > .cry-ui-hud-dialog')];
  const qbMainLayer = qbLayers[0] || null;
  const qbAltLayer = qbLayers[1] || null;
  const qbCtrlLayer = qbLayers[2] || null;

  const statusB = measureLayerBounds(basicLayer);
  const startB = measureLayerBounds(startLayer);
  const qbMainB = measureLayerBounds(qbMainLayer);
  const qbAltB = measureLayerBounds(qbAltLayer);
  const qbCtrlB = measureLayerBounds(qbCtrlLayer);

  const startW = startB ? startB.w : 0;
  const statusW = statusB ? statusB.w : 0;
  const qbW = qbMainB ? qbMainB.w : 520;

  // Compute guaranteed collision-free horizontal positions for Status | Quickbar | Start Bar
  let qbX = Math.round((vw - qbW) * 0.5);
  const minQbX = statusW > 0 ? (8 + statusW + 10) : 8;
  const maxQbX = startW > 0 ? (vw - 8 - startW - 10 - qbW) : (vw - 8 - qbW);
  if (qbX < minQbX && minQbX <= maxQbX) {
    qbX = minQbX;
  } else if (qbX > maxQbX && maxQbX >= minQbX) {
    qbX = maxQbX;
  } else if (minQbX > maxQbX) {
    // Very compact viewport (e.g. 1280px wide): clamp tightly so Quickbar & Status never overlap
    qbX = Math.max(8, Math.min(vw - qbW - 8, Math.round(minQbX)));
  }

  // Place main Quickbar row cleanly ABOVE EXP bar
  let qbPlaced = null;
  if (qbMainLayer && qbMainB) {
    const qbY = Math.max(8, safeBottom - qbMainB.h);
    qbPlaced = moveLayerTo(qbMainLayer, qbX, qbY);
  }

  // Stack Alt & Ctrl Quickbar rows tightly above main Quickbar shortcut1 (exact 2px CryEngine gap, AAion0020..0035)
  const mainSlot1 = qbMainLayer?.querySelector?.('[data-xml-widget="shortcut1"]');
  const alignSlotX = mainSlot1 ? parseFloat(mainSlot1.style?.left) : (qbPlaced ? qbPlaced.x : qbX);
  const mainSlotTop = mainSlot1 ? parseFloat(mainSlot1.style?.top) : NaN;
  let qbStackTop = Number.isFinite(mainSlotTop) ? mainSlotTop : (qbPlaced ? qbPlaced.y : (safeBottom - 44));

  const stackRowAbove = (rowLayer, rowB) => {
    if (!rowLayer || !rowB) return;
    const s1 = rowLayer.querySelector?.('[data-xml-widget="shortcut1"]');
    const s1OffX = s1 && Number.isFinite(parseFloat(s1.style?.left)) ? (parseFloat(s1.style.left) - rowB.minL) : 0;
    const targetX = Number.isFinite(alignSlotX) ? Math.max(8, Math.min(vw - rowB.w - 8, alignSlotX - s1OffX)) : qbX;
    const targetY = Math.max(8, qbStackTop - rowB.h - 2);
    const placed = moveLayerTo(rowLayer, targetX, targetY);
    if (placed) qbStackTop = placed.y;
  };
  stackRowAbove(qbAltLayer, qbAltB);
  stackRowAbove(qbCtrlLayer, qbCtrlB);

  // Place Player Status cleanly to the LEFT of Quickbar and ABOVE EXP bar (zero overlap with qb0/qb1/expBar!)
  let statusPlaced = null;
  if (basicLayer && statusB) {
    const targetStatusX = Math.max(8, (qbPlaced ? qbPlaced.x : qbX) - statusB.w - 10);
    const targetStatusY = Math.max(8, safeBottom - statusB.h);
    // If viewport is too narrow to fit beside Quickbar without collision, dock cleanly above Quickbar's left corner
    if (qbPlaced && targetStatusX + statusB.w > qbPlaced.x - 4) {
      statusPlaced = moveLayerTo(basicLayer, 8, Math.max(8, qbStackTop - statusB.h - 8));
    } else {
      statusPlaced = moveLayerTo(basicLayer, targetStatusX, targetStatusY);
    }
  }

  // Place Start Bar cleanly at bottom-right ABOVE EXP bar (never clips right edge or EXP bar)
  let startPlaced = null;
  if (startLayer && startB) {
    const startX = Math.max(8, vw - startB.w - 8);
    const startY = Math.max(8, safeBottom - startB.h);
    startPlaced = moveLayerTo(startLayer, startX, startY);
  }

  // 3. Top-Right Radar strictly clamped INSIDE [8..vw-8] (zero right-edge clipping!)
  const radarLayer = hud.querySelector('[data-xml-dialog="radar_dialog"]');
  const radarB = measureLayerBounds(radarLayer);
  let radarPlaced = null;
  if (radarLayer && radarB) {
    const radarX = Math.max(8, vw - radarB.w - 8);
    const radarY = 8;
    radarPlaced = moveLayerTo(radarLayer, radarX, radarY);
  }

  // 4. Quest Tracker strictly BELOW Radar's TRUE bottom edge (zero overlap with Radar or Start Bar!)
  const questLayer = hud.querySelector('[data-xml-dialog="quest_indicator_dialog"]');
  const qEl = document.getElementById('cry-ui-quest-tracker');
  const qTop = Math.round((radarPlaced ? radarPlaced.bottom : 240) + 12);
  const qMaxBottom = (startPlaced ? startPlaced.y : safeBottom) - 12;
  const qMaxH = Math.max(72, Math.min(280, qMaxBottom - qTop));
  if (questLayer) {
    const qB = measureLayerBounds(questLayer);
    if (qB) {
      moveLayerTo(questLayer, Math.max(8, vw - qB.w - 10), qTop);
    }
  }
  if (qEl) {
    qEl.style.top = `${qTop}px`;
    qEl.style.right = '10px';
    qEl.style.left = 'auto';
    qEl.style.maxHeight = `${qMaxH}px`;
  }

  // 5. Chat Dialog cleanly left-aligned ABOVE Player Status (zero collision with Status/Quickbar)
  const chatLayer = cryUi._chatWrapEl || hud.querySelector('[data-xml-dialog="chat_dialog"]');
  const chatB = measureLayerBounds(chatLayer);
  if (chatLayer && chatB) {
    const chatBottomLimit = (statusPlaced ? statusPlaced.y : (qbPlaced ? qbPlaced.y : safeBottom)) - 12;
    const chatY = Math.max(48, chatBottomLimit - chatB.h);
    moveLayerTo(chatLayer, 8, chatY);
  }

  // 6. Top-Center Target Info strictly centered and clamped inside viewport
  const targetLayer = document.getElementById('cry-ui-target-dialog');
  const targetB = measureLayerBounds(targetLayer);
  if (targetLayer && targetB) {
    const tgtX = Math.max(8, Math.min(vw - targetB.w - 8, Math.round((vw - targetB.w) * 0.5)));
    moveLayerTo(targetLayer, tgtX, 10);
  }

  return true;
}
