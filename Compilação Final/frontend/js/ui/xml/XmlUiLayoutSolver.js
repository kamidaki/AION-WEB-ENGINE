// frontend/js/ui/xml/XmlUiLayoutSolver.js
// True XML-driven responsive layout & collision-avoidance solver for Desktop (720p..4K & Ultrawide)
// and exclusive Mobile Portrait & Landscape profiles.

function num(v, fallback = 0) {
  const n = Number(String(v ?? '').replace(/px$/i, '').trim());
  return Number.isFinite(n) ? n : fallback;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function rectsOverlap(a, b, pad = 2) {
  if (!a || !b) return false;
  return (a.x + pad) < (b.x + b.w) && (a.x + a.w - pad) > b.x
    && (a.y + pad) < (b.y + b.h) && (a.y + a.h - pad) > b.y;
}

export function selectDesktopBreakpoint(breakpoints, viewportW, viewportH) {
  const aspect = viewportW / Math.max(1, viewportH);
  const list = Array.isArray(breakpoints) ? breakpoints : [];
  let best = null;
  for (const bp of list) {
    const minW = num(bp.minWidth, 0);
    const maxW = num(bp.maxWidth, 99999);
    const minAspect = bp.minAspect !== undefined ? num(bp.minAspect, 0) : 0;
    if (viewportW >= minW && viewportW <= maxW && aspect >= minAspect) {
      if (!best || minAspect > num(best.minAspect, 0)) best = bp;
    }
  }
  return best || list[0] || { id: 'desktop_1080', hudScale: '1.0', radarSize: '190' };
}

export function selectMobileProfile(mobileLayout, viewportW, viewportH) {
  const orientation = viewportH >= viewportW ? 'portrait' : 'landscape';
  const profiles = mobileLayout?.profiles || [];
  const exact = profiles.find((p) => p.orientation === orientation);
  return { orientation, profile: exact || profiles[0] || null };
}

function topologicalOrder(elements) {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const visited = new Set();
  const visiting = new Set();
  const out = [];
  const visit = (el) => {
    if (!el || visited.has(el.id)) return;
    if (visiting.has(el.id)) return;
    visiting.add(el.id);
    const depId = el.attrs?.anchorTo;
    if (depId && byId.has(depId)) visit(byId.get(depId));
    visiting.delete(el.id);
    visited.add(el.id);
    out.push(el);
  };
  for (const el of elements) visit(el);
  return out;
}

function resolveDimension(rawVal, availPx, scale, minV, maxV) {
  const s = String(rawVal ?? '').trim();
  let px;
  if (s.endsWith('%')) {
    px = (parseFloat(s) / 100) * availPx;
  } else {
    px = num(s, 0) * scale;
  }
  const lo = minV !== undefined ? num(minV, 0) : 0;
  const hi = maxV !== undefined ? num(maxV, availPx) : availPx;
  return Math.round(clamp(px, lo, Math.min(hi, availPx)));
}

export function solveXmlLayout(registry, viewportW = 1920, viewportH = 1080, options = {}) {
  const vw = Math.max(320, Math.round(Number(viewportW) || 1920));
  const vh = Math.max(240, Math.round(Number(viewportH) || 1080));
  const isMobile = Boolean(options.isMobile);
  const userScale = clamp(Number(options.hudUiScale) || 1.0, 0.75, 1.25);
  const visibility = options.visibilityMap || null;

  let profileId = 'desktop_1080';
  let orientation = vh >= vw ? 'portrait' : 'landscape';
  let baseScale = 1.0;
  let elements = [];
  let safe = {
    top: num(options.safeArea?.top, 0),
    bottom: num(options.safeArea?.bottom, 0),
    left: num(options.safeArea?.left, 0),
    right: num(options.safeArea?.right, 0)
  };
  let meta = {};

  if (isMobile && registry?.mobileLayout) {
    const sel = selectMobileProfile(registry.mobileLayout, vw, vh);
    orientation = sel.orientation;
    const prof = sel.profile;
    profileId = prof?.id || `mobile_${orientation}`;
    elements = prof?.elements || [];
    const pAttrs = prof?.attrs || {};
    const refScale = orientation === 'portrait'
      ? clamp(vw / 390, 0.84, 1.08)
      : clamp(Math.min(vw / 844, vh / 390), 0.85, 1.12);
    baseScale = clamp(num(pAttrs.hudScale, 1.0) * refScale * userScale, 0.80, 1.15);
    safe = {
      top: Math.max(safe.top, num(pAttrs.safeTop, 6)),
      bottom: Math.max(safe.bottom, num(pAttrs.safeBottom, 10)),
      left: Math.max(safe.left, num(pAttrs.safeLeft, 8)),
      right: Math.max(safe.right, num(pAttrs.safeRight, 8))
    };
    meta = {
      arcRadius: Math.round(num(pAttrs.arcRadius, 104) * refScale),
      joystickSize: Math.round(num(pAttrs.joystickSize, 108) * refScale),
      minimapSize: Math.round(num(pAttrs.minimapSize, 88) * refScale)
    };
  } else if (registry?.desktopLayout) {
    const bp = selectDesktopBreakpoint(registry.desktopLayout.breakpoints, vw, vh);
    profileId = bp.id || 'desktop_1080';
    elements = registry.desktopLayout.elements || [];
    baseScale = clamp(num(bp.hudScale, 1.0) * userScale, 0.72, 1.32);
    meta = {
      radarSize: Math.round(num(bp.radarSize, 190) * userScale),
      quickbarWidth: num(bp.quickbarWidth, 536),
      statusWidth: num(bp.statusWidth, 368),
      chatWidth: num(bp.chatWidth, 356),
      chatHeight: num(bp.chatHeight, 192)
    };
  }

  const availW = Math.max(200, vw - safe.left - safe.right);
  const availH = Math.max(180, vh - safe.top - safe.bottom);
  const ordered = topologicalOrder(elements);
  const rects = new Map();

  for (const el of ordered) {
    const a = el.attrs || {};
    const isVisible = visibility && Object.prototype.hasOwnProperty.call(visibility, el.id)
      ? Boolean(visibility[el.id])
      : true;

    let w = resolveDimension(a.width, availW, baseScale, a.minWidth, a.maxWidth);
    let h = resolveDimension(a.height, availH, baseScale, a.minHeight, a.maxHeight);

    // Respect desktop breakpoint exact overrides for radar/quickbar/status/chat proportions
    if (!isMobile) {
      if (el.id === 'radar_cluster' && meta.radarSize) {
        w = Math.round(clamp(meta.radarSize + 24, num(a.minWidth, 170), num(a.maxWidth, 280)));
        h = Math.round(clamp(meta.radarSize + 44, num(a.minHeight, 190), num(a.maxHeight, 300)));
      } else if (el.id === 'quickbar_cluster' && meta.quickbarWidth) {
        w = Math.round(clamp(meta.quickbarWidth * userScale, num(a.minWidth, 400), Math.min(num(a.maxWidth, 680), availW - 16)));
      } else if (el.id === 'player_status_cluster' && meta.statusWidth) {
        w = Math.round(clamp(meta.statusWidth * userScale, num(a.minWidth, 260), num(a.maxWidth, 460)));
      } else if (el.id === 'chat_cluster' && meta.chatWidth) {
        w = Math.round(clamp(meta.chatWidth * userScale, num(a.minWidth, 250), num(a.maxWidth, 460)));
        h = Math.round(clamp((meta.chatHeight || 180) * userScale, num(a.minHeight, 130), num(a.maxHeight, 260)));
      }
    }

    const ox = Math.round(num(a.offsetX, 0) * baseScale);
    const oy = Math.round(num(a.offsetY, 0) * baseScale);
    const gap = Math.round(num(a.gap, 8) * baseScale);
    let x = safe.left;
    let y = safe.top;

    const depRect = a.anchorTo ? rects.get(a.anchorTo) : null;
    if (depRect) {
      const edge = a.anchorEdge || 'bottom';
      const align = a.anchorAlign || 'center';
      if (edge === 'left') {
        x = depRect.x - gap - w + ox;
        if (align === 'top') y = depRect.y + oy;
        else if (align === 'bottom') y = depRect.y + depRect.h - h - oy;
        else y = Math.round(depRect.y + (depRect.h - h) * 0.5 + oy);
      } else if (edge === 'right') {
        x = depRect.x + depRect.w + gap + ox;
        if (align === 'top') y = depRect.y + oy;
        else if (align === 'bottom') y = depRect.y + depRect.h - h - oy;
        else y = Math.round(depRect.y + (depRect.h - h) * 0.5 + oy);
      } else if (edge === 'top') {
        y = depRect.y - gap - h - oy;
        if (align === 'left') x = depRect.x + ox;
        else if (align === 'right') x = depRect.x + depRect.w - w - ox;
        else x = Math.round(depRect.x + (depRect.w - w) * 0.5 + ox);
      } else {
        // bottom
        y = depRect.y + depRect.h + gap + oy;
        if (align === 'left') x = depRect.x + ox;
        else if (align === 'right') x = depRect.x + depRect.w - w - ox;
        else x = Math.round(depRect.x + (depRect.w - w) * 0.5 + ox);
      }
    } else {
      const anchor = a.anchor || 'top-left';
      if (anchor.endsWith('left')) x = safe.left + ox;
      else if (anchor.endsWith('right')) x = vw - safe.right - w - ox;
      else x = Math.round((vw - w) * 0.5 + ox);

      if (anchor.startsWith('top')) y = safe.top + oy;
      else if (anchor.startsWith('bottom')) y = vh - safe.bottom - h - oy;
      else y = Math.round((vh - h) * 0.5 + oy);
    }

    // Special horizontal centering for mobile portrait target box stacked below top bar
    if (isMobile && orientation === 'portrait' && el.id === 'mob_target_box') {
      x = Math.round((vw - w) * 0.5);
    }

    // Clamp cleanly inside safe viewport bounds
    if (String(a.width || '').trim() === '100%') {
      x = 0;
      w = vw;
    } else {
      x = clamp(Math.round(x), safe.left, Math.max(safe.left, vw - safe.right - w));
    }
    y = clamp(Math.round(y), safe.top, Math.max(safe.top, vh - safe.bottom - h));

    const rect = {
      id: el.id,
      domId: el.domId,
      x,
      y,
      w,
      h,
      zIndex: num(el.styleProps?.zLayer, 3100),
      visible: isVisible,
      collisionGroup: a.collisionGroup || 'default',
      avoidOverlap: String(a.avoidOverlap || '').split(',').map((s) => s.trim()).filter(Boolean),
      styleProps: el.styleProps,
      component: el.component
    };

    // Automatic collision resolution against explicitly declared avoidOverlap targets
    for (const avoidId of rect.avoidOverlap) {
      const other = rects.get(avoidId);
      if (!other || !other.visible || !rectsOverlap(rect, other, 1)) continue;
      if (el.id === 'chat_cluster') {
        // Shift Chat cleanly above Player Status / Quickbar on tight 1280x720 screens
        rect.y = Math.max(safe.top + 48, other.y - rect.h - 10);
      } else if (el.id === 'quest_tracker_cluster') {
        // Shrink height cleanly above Start Bar
        const maxBottom = other.y - 10;
        if (rect.y + rect.h > maxBottom) {
          rect.h = Math.max(84, maxBottom - rect.y);
        }
      } else if (el.id === 'start_bar_cluster') {
        // Clamp Start Bar width or nudge right so it stays clear of Quickbar
        const availRight = Math.max(120, (vw - safe.right) - (other.x + other.w + 8));
        if (rect.w > availRight) {
          rect.w = availRight;
          rect.x = vw - safe.right - rect.w;
        }
      } else if (el.id === 'mob_chat_box') {
        // On tight mobile viewports, keep chat left of action cluster or shrink width cleanly
        const maxRight = other.x - 8;
        if (rect.x + rect.w > maxRight) {
          const nextW = Math.max(120, maxRight - rect.x);
          if (nextW < 126) {
            rect.y = Math.max(safe.top + 80, other.y - rect.h - 8);
          } else {
            rect.w = nextW;
          }
        }
      } else if (el.id === 'mob_target_box') {
        const minLeft = rects.get('mob_top_left') ? (rects.get('mob_top_left').x + rects.get('mob_top_left').w + 6) : safe.left;
        const maxRight = rects.get('mob_top_right') ? (rects.get('mob_top_right').x - 6) : (vw - safe.right);
        const span = maxRight - minLeft;
        if (span >= 156) {
          rect.w = Math.min(rect.w, span);
          rect.x = Math.round(minLeft + (span - rect.w) * 0.5);
        } else {
          rect.y = Math.max(rect.y, other.y + other.h + 6);
        }
      } else if (el.id === 'mob_top_right') {
        const maxW = Math.max(92, (vw - safe.right) - (other.x + other.w + 6));
        rect.w = Math.min(rect.w, maxW);
        rect.x = vw - safe.right - rect.w;
      } else if (el.id === 'mob_action_cluster') {
        const maxW = Math.max(164, (vw - safe.right) - (other.x + other.w + 6));
        rect.w = Math.min(rect.w, maxW);
        rect.x = vw - safe.right - rect.w;
      }
    }

    // Re-clamp safely after collision adjustment
    if (String(a.width || '').trim() !== '100%') {
      rect.x = clamp(Math.round(rect.x), safe.left, Math.max(safe.left, vw - safe.right - rect.w));
    }
    rect.y = clamp(Math.round(rect.y), safe.top, Math.max(safe.top, vh - safe.bottom - rect.h));
    rects.set(el.id, rect);
  }

  // Compute collision & out-of-bounds audit report across visible elements
  const collisions = [];
  const outOfBounds = [];
  const visList = [...rects.values()].filter((r) => r.visible);
  for (let i = 0; i < visList.length; i++) {
    const a = visList[i];
    if (a.x < -1 || a.y < -1 || a.x + a.w > vw + 1 || a.y + a.h > vh + 1) {
      outOfBounds.push({ id: a.id, rect: { x: a.x, y: a.y, w: a.w, h: a.h }, viewport: { vw, vh } });
    }
    for (let j = i + 1; j < visList.length; j++) {
      const b = visList[j];
      if (a.collisionGroup === 'bottom-edge' || b.collisionGroup === 'bottom-edge') continue;
      if (rectsOverlap(a, b, 2)) {
        collisions.push({ a: a.id, b: b.id });
      }
    }
  }

  return {
    profileId,
    orientation,
    isMobile,
    viewport: { width: vw, height: vh },
    scale: Number(baseScale.toFixed(3)),
    safeArea: safe,
    meta,
    rects,
    collisions,
    outOfBounds
  };
}

export function solveDialogRect(registry, dialogId, viewportW = 1920, viewportH = 1080, options = {}) {
  const vw = Math.max(320, Math.round(viewportW || 1920));
  const vh = Math.max(240, Math.round(viewportH || 1080));
  const spec = registry?.getDialogSpec?.(dialogId) || null;
  if (!spec) {
    const w = Math.min(vw - 24, options.fallbackWidth || 460);
    const h = Math.min(vh - 24, options.fallbackHeight || 480);
    return { x: Math.round((vw - w) * 0.5), y: Math.round((vh - h) * 0.5), w, h, zIndex: 3420, spec: null };
  }
  const a = spec.attrs;
  const scale = clamp(Math.min(vw / 1920, vh / 1080), 0.78, 1.15);
  const w = resolveDimension(a.width, vw - 24, scale, a.minWidth, a.maxWidth);
  const h = resolveDimension(a.height, vh - 24, scale, a.minHeight, a.maxHeight);
  const ox = Math.round(num(a.offsetX, 0) * scale);
  const oy = Math.round(num(a.offsetY, 0) * scale);
  const anchor = a.anchor || 'center';

  let x = Math.round((vw - w) * 0.5 + ox);
  let y = Math.round((vh - h) * 0.5 + oy);
  if (anchor.endsWith('left')) x = 12 + ox;
  else if (anchor.endsWith('right')) x = vw - 12 - w - ox;
  if (anchor.startsWith('top')) y = 12 + oy;
  else if (anchor.startsWith('bottom')) y = vh - 12 - h - oy;

  // Optional parent dock (e.g. Premium Cube docked to Inventory, Skill Chain docked to Skillbook)
  if (options.parentRect && a.anchorTo) {
    const p = options.parentRect;
    const gap = Math.round(num(a.gap, 6));
    const rightSpace = vw - (p.x + p.w + gap + 12);
    x = rightSpace >= w ? (p.x + p.w + gap) : Math.max(12, p.x - gap - w);
    y = clamp(p.y, 12, Math.max(12, vh - 12 - h));
  }

  return {
    x: clamp(Math.round(x), 8, Math.max(8, vw - w - 8)),
    y: clamp(Math.round(y), 8, Math.max(8, vh - h - 8)),
    w,
    h,
    zIndex: num(spec.styleProps?.zLayer, 3420),
    spec
  };
}
