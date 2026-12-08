// frontend/js/ui/hud/HudConditionManager.js
// Unified 5-state conditional visibility & availability governor for Aion Classic 5.0 HUD and system menus.
// Integrates character state (class, race, level, gear, skills, combat, flight/glide, transforms),
// zone rules, quests, Version.dll server rules (GSID / capFlags / Global + BR cleanup), and platform profile.

import {
  GLOBAL_HIDDEN_SYSTEM_MENU_ITEMS,
  BR_HIDDEN_SYSTEM_MENU_ITEMS,
  START_BAR_STANDARD_ORDER,
  START_BAR_BR_ORDER
} from '../../net/VersionDllProtocolBridge.js';

export const HudElementState = Object.freeze({
  VISIBLE_ENABLED: 'VISIBLE_ENABLED',
  VISIBLE_DISABLED: 'VISIBLE_DISABLED',
  HIDDEN: 'HIDDEN',
  CONDITIONALLY_AVAILABLE: 'CONDITIONALLY_AVAILABLE',
  TEMPORARILY_UNAVAILABLE: 'TEMPORARILY_UNAVAILABLE'
});

// Authentic Aion Classic 5.0 zones where free flight (wings) is permitted natively (worldId or lowercase levelName).
const NATIVE_FLY_WORLD_IDS = new Set([
  110010000, // Sanctum (upper flight zones / Daeva flight)
  120010000, // Pandaemonium
  210020000, // Eltnen
  210030000, // Verteron
  210040000, // Heiron
  210050000, // Inggison
  220020000, // Morheim
  220030000, // Altgard
  220040000, // Beluslan
  220050000, // Gelkmaros
  400010000, // Reshanta (Abyss)
  400020000, // Apheta Beluslan / Abyss Core
  600010000, // Silentera / Balaurea flight
  600020000,
  600030000
]);

const NATIVE_FLY_LEVEL_PREFIXES = [
  'ab1', 'lf2', 'lf3', 'lf4', 'df2', 'df3', 'df4', 'ldf4', 'idab'
];

const ALWAYS_HIDDEN_START_BAR_WIDGETS = new Set([
  'default_quna',
  'etc_full_mail',
  'etc_shugo_mail',
  'etc_express_mail',
  'etc_indun_reg',
  'etc_indun_wait',
  'etc_gatha',
  'etc_dailyquest',
  'etc_dice',
  'etc_attendance'
]);

export class HudConditionManager {
  constructor(options = {}) {
    this.pinnedFavorites = Array.isArray(options.pinnedFavorites) ? [...options.pinnedFavorites] : [];
  }

  _extractContext(raw = {}) {
    const protocol = raw.protocol || null;
    const scene = raw.scene || null;
    const wasm = raw.wasm || null;
    const stats = raw.stats || protocol?.playerStats || {};
    const selectedChar = raw.selectedChar || protocol?.selectedChar || {};
    const vdll = raw.versionDllState || protocol?.compat?.sessionState || null;
    const isBr = Boolean(vdll?.isBrServerActive || Number(vdll?.serverId) === 3 || vdll?.disableRemovedSystems);
    const freeFly = Boolean(vdll?.freeFlyEnabled || ((Number(vdll?.capFlags || 0) & 0x01) !== 0));
    const noChat = Boolean(vdll?.isChatInputLocked?.() || (isBr && (vdll?.disableChatInput || ((Number(vdll?.capFlags || 0) & 0x04) !== 0))));
    const level = Math.max(1, Number(stats.level || selectedChar.level || 1));
    const worldId = Number(raw.worldId || selectedChar.mapId || scene?.currentWorldId || 0);
    const levelName = String(raw.levelName || scene?.currentLevelName || '').toLowerCase();
    const inCombat = Boolean(raw.inCombat || scene?.inCombat || protocol?.inCombat);
    const isDead = Boolean(raw.isDead || (Number.isFinite(Number(stats.hp)) && Number(stats.hp) <= 0 && Number(stats.maxHp || 0) > 0));
    const isTransformed = Boolean(raw.isTransformed || scene?.isTransformed);
    const platform = String(raw.platform || 'desktop').toLowerCase();
    return {
      protocol,
      scene,
      wasm,
      stats,
      selectedChar,
      vdll,
      isBr,
      freeFly,
      noChat,
      level,
      worldId,
      levelName,
      inCombat,
      isDead,
      isTransformed,
      platform
    };
  }

  /**
   * Evaluates authentic Classic 5.0 Fly Gauge & Wings Toggle Button state.
   * Respects SM_FLY_TIME, zone flight rules, character level (>= 10 Daeva or freeFly), death/combat locks, and glide.
   */
  evaluateFlyGauge(raw = {}) {
    const ctx = this._extractContext(raw);
    const flyTime = ctx.protocol?.flyTime || null;
    const maxFp = Math.max(1, Number(flyTime?.maxFp || ctx.stats?.maxFp || 60));
    const currentFp = Math.max(0, Math.min(maxFp, Number(flyTime?.currentFp ?? ctx.stats?.fp ?? maxFp)));
    const ratio = Math.max(0, Math.min(1, currentFp / maxFp));

    const isFlying = Boolean(raw.isFlying ?? ctx.scene?.isFlying ?? ((Number(ctx.stats?.flyState || 0) & 1) !== 0));
    const isGliding = Boolean(raw.isGliding ?? ctx.scene?.isGliding ?? ((Number(ctx.stats?.flyState || 0) & 2) !== 0));

    const zonePermitsFly = ctx.freeFly
      || NATIVE_FLY_WORLD_IDS.has(ctx.worldId)
      || NATIVE_FLY_LEVEL_PREFIXES.some((p) => ctx.levelName.startsWith(p));
    const isDaeva = ctx.level >= 10 || ctx.freeFly;
    const canGlide = !ctx.isDead && (isDaeva || ctx.freeFly) && ratio > 0.02;
    const canFly = !ctx.isDead && zonePermitsFly && isDaeva && (isFlying || ratio > 0.05);

    let buttonState = HudElementState.VISIBLE_DISABLED;
    let reason = 'ZONE_RESTRICTED';
    if (ctx.isDead) {
      buttonState = HudElementState.TEMPORARILY_UNAVAILABLE;
      reason = 'CHARACTER_DEAD';
    } else if (isFlying || isGliding) {
      buttonState = HudElementState.VISIBLE_ENABLED;
      reason = isFlying ? 'FLYING' : 'GLIDING';
    } else if (canFly) {
      buttonState = HudElementState.VISIBLE_ENABLED;
      reason = 'FLIGHT_READY';
    } else if (!isDaeva) {
      buttonState = HudElementState.VISIBLE_DISABLED;
      reason = 'REQUIRES_DAEVA_LV10';
    } else if (!zonePermitsFly) {
      buttonState = HudElementState.VISIBLE_DISABLED;
      reason = 'NO_FLY_ZONE';
    } else if (ratio <= 0.05) {
      buttonState = HudElementState.TEMPORARILY_UNAVAILABLE;
      reason = 'LOW_FLIGHT_TIME';
    }

    const severity = ratio <= 0.20 ? 'critical' : (ratio <= 0.40 ? 'warning' : 'normal');
    return {
      state: buttonState,
      gaugeState: (canFly || isFlying || isGliding || ratio < 0.999)
        ? HudElementState.VISIBLE_ENABLED
        : HudElementState.VISIBLE_DISABLED,
      canFly,
      canGlide,
      zonePermitsFly,
      isFlying,
      isGliding,
      currentFp,
      maxFp,
      ratio,
      severity,
      reason
    };
  }

  /**
   * Evaluates Start Bar (bottom-right) icon visibility and exact right-to-left reflow order.
   * Matches Aion0000.jpg / Aion0006.jpg: 5 core icons on GameForge/Remake, 3 core icons on BR, zero Quna Shop.
   */
  evaluateStartBar(raw = {}) {
    const ctx = this._extractContext(raw);
    const coreOrder = ctx.isBr ? [...START_BAR_BR_ORDER] : [...START_BAR_STANDARD_ORDER];
    const unreadMail = Number(ctx.protocol?.mailboxState?.unreadCount || 0);
    const hasSurvey = Boolean(ctx.protocol?.pendingQuestions?.length > 0 && raw.hasSurvey);
    const inInstanceQueue = Boolean(raw.inInstanceQueue);
    const hasLfgActive = Boolean(raw.hasLfgActive);
    const hasPendingAchievement = Boolean(raw.hasPendingAchievement);

    const states = new Map();
    for (const w of ALWAYS_HIDDEN_START_BAR_WIDGETS) {
      states.set(w, HudElementState.HIDDEN);
    }

    const allCoreCandidates = ['default_highcraft', 'default_exchange', 'default_devapass', 'default_aionlook', 'default_game_menu'];
    for (const nm of allCoreCandidates) {
      states.set(nm, coreOrder.includes(nm) ? HudElementState.VISIBLE_ENABLED : HudElementState.HIDDEN);
    }

    // Optional user-pinned quick shortcuts (up to 3, hidden unless explicitly pinned by user)
    for (let i = 0; i < 3; i++) {
      const wName = `user_0${i + 1}`;
      const pinned = !ctx.isBr && Boolean(this.pinnedFavorites[i]);
      states.set(wName, pinned ? HudElementState.VISIBLE_ENABLED : HudElementState.HIDDEN);
    }

    // Dynamic notification icons above the main bar (only shown when actually triggered)
    states.set('etc_mail', (!ctx.isBr && unreadMail > 0) ? HudElementState.CONDITIONALLY_AVAILABLE : HudElementState.HIDDEN);
    states.set('etc_poll', (!ctx.isBr && hasSurvey) ? HudElementState.CONDITIONALLY_AVAILABLE : HudElementState.HIDDEN);
    states.set('etc_indun', (!ctx.isBr && inInstanceQueue) ? HudElementState.CONDITIONALLY_AVAILABLE : HudElementState.HIDDEN);
    states.set('etc_party_search', (!ctx.isBr && hasLfgActive) ? HudElementState.CONDITIONALLY_AVAILABLE : HudElementState.HIDDEN);
    states.set('etc_missionAchv', (!ctx.isBr && hasPendingAchievement) ? HudElementState.CONDITIONALLY_AVAILABLE : HudElementState.HIDDEN);

    const visibleBottomRow = [];
    for (let i = 0; i < 3; i++) {
      if (states.get(`user_0${i + 1}`) === HudElementState.VISIBLE_ENABLED) {
        visibleBottomRow.push(`user_0${i + 1}`);
      }
    }
    for (const nm of coreOrder) {
      visibleBottomRow.push(nm);
    }

    const visibleTopRow = ['etc_mail', 'etc_indun', 'etc_poll', 'etc_party_search', 'etc_missionAchv']
      .filter((nm) => states.get(nm) === HudElementState.CONDITIONALLY_AVAILABLE);

    return {
      states,
      visibleBottomRow,
      visibleTopRow,
      coreCount: coreOrder.length,
      isBr: ctx.isBr
    };
  }

  /**
   * Evaluates each Game Menu [O] tile using Version.dll global/BR cleanup + combat state.
   */
  evaluateSystemMenuItem(widgetName, raw = {}) {
    const ctx = this._extractContext(raw);
    const cleanName = String(widgetName || '').replace(/_icon$|_txt$|_hotkey$/, '');
    if (!cleanName) return HudElementState.HIDDEN;
    if (ctx.vdll?.isSystemMenuItemVisible && ctx.vdll.isSystemMenuItemVisible(cleanName) === false) {
      return HudElementState.HIDDEN;
    }
    if (GLOBAL_HIDDEN_SYSTEM_MENU_ITEMS.has(cleanName)) {
      return HudElementState.HIDDEN;
    }
    if (ctx.isBr && BR_HIDDEN_SYSTEM_MENU_ITEMS.has(cleanName)) {
      return HudElementState.HIDDEN;
    }
    if (ctx.inCombat && (cleanName === 'menu_cha_select' || cleanName === 'menu_logout')) {
      return HudElementState.TEMPORARILY_UNAVAILABLE;
    }
    return HudElementState.VISIBLE_ENABLED;
  }

  /**
   * Evaluates Profile [P] tabs: shows Motion (even if XML marks not_visible) and hides Account Information (Version.dll).
   */
  evaluateProfileTabs(raw = {}) {
    const ctx = this._extractContext(raw);
    return {
      tabbtn_info: HudElementState.VISIBLE_ENABLED,
      tabbtn_stigma: ctx.level >= 20 ? HudElementState.VISIBLE_ENABLED : HudElementState.CONDITIONALLY_AVAILABLE,
      tabbtn_abyss: HudElementState.VISIBLE_ENABLED,
      tabbtn_title: HudElementState.VISIBLE_ENABLED,
      tabbtn_custom_motion: HudElementState.VISIBLE_ENABLED,
      tabbtn_account_info: HudElementState.HIDDEN
    };
  }

  /**
   * Evaluates Inventory [I] special widgets (Quna charge button hidden per Version.dll; Premium Cube toggle available).
   */
  evaluateInventoryWidgets(raw = {}) {
    const ctx = this._extractContext(raw);
    return {
      charge_btn: HudElementState.HIDDEN,
      expand: ctx.isBr ? HudElementState.HIDDEN : HudElementState.CONDITIONALLY_AVAILABLE,
      inv_to_toypet: ctx.isBr ? HudElementState.HIDDEN : HudElementState.VISIBLE_ENABLED,
      inv_to_crush_item: ctx.isBr ? HudElementState.HIDDEN : HudElementState.VISIBLE_ENABLED
    };
  }

  /**
   * Evaluates Chat input availability (blocked in BR when noChat capability bit is active).
   */
  evaluateChatInput(raw = {}) {
    const ctx = this._extractContext(raw);
    if (ctx.noChat) {
      return { state: HudElementState.TEMPORARILY_UNAVAILABLE, reason: 'BR_CHAT_LOCKED' };
    }
    return { state: HudElementState.VISIBLE_ENABLED, reason: 'READY' };
  }

  /**
   * Evaluates whether a Quickbar slot entry is usable right now (dead, cooldown, out-of-range, MP cost).
   */
  evaluateQuickbarSlot(entry, raw = {}) {
    if (!entry) return { state: HudElementState.HIDDEN, reason: 'EMPTY' };
    const ctx = this._extractContext(raw);
    if (ctx.isDead) return { state: HudElementState.TEMPORARILY_UNAVAILABLE, reason: 'DEAD' };
    if (raw.onCooldown) return { state: HudElementState.TEMPORARILY_UNAVAILABLE, reason: 'COOLDOWN' };
    if (raw.outOfRange) return { state: HudElementState.VISIBLE_DISABLED, reason: 'OUT_OF_RANGE' };
    if (Number(entry.mpCost || 0) > 0 && Number(ctx.stats?.mp ?? 999999) < Number(entry.mpCost)) {
      return { state: HudElementState.VISIBLE_DISABLED, reason: 'INSUFFICIENT_MP' };
    }
    return { state: HudElementState.VISIBLE_ENABLED, reason: 'READY' };
  }

  /**
   * Applies evaluated Start Bar visibility and right-to-left zero-gap reflow onto mounted XML widgets.
   */
  applyStartBarLayout(startBarWidgets, scale = 0.72, raw = {}) {
    if (!startBarWidgets) return null;
    const plan = this.evaluateStartBar(raw);
    const pitch = Math.round(51 * (scale || 0.72));
    const anchorEl = startBarWidgets.get('default_game_menu');
    const rightAnchorX = anchorEl ? (parseFloat(anchorEl.style.left) || Math.round(478 * scale)) : Math.round(478 * scale);

    for (const [wName, state] of plan.states.entries()) {
      const el = startBarWidgets.get(wName);
      if (!el) continue;
      el.style.display = state === HudElementState.HIDDEN ? 'none' : '';
      el.dataset.hudState = state;
    }

    const bottomVis = plan.visibleBottomRow;
    for (let i = 0; i < bottomVis.length; i++) {
      const el = startBarWidgets.get(bottomVis[bottomVis.length - 1 - i]);
      if (el) {
        el.style.display = '';
        el.style.left = `${Math.round(rightAnchorX - i * pitch)}px`;
      }
    }
    const topVis = plan.visibleTopRow;
    for (let i = 0; i < topVis.length; i++) {
      const el = startBarWidgets.get(topVis[i]);
      if (el) {
        el.style.display = '';
        el.style.left = `${Math.round(rightAnchorX - i * pitch)}px`;
      }
    }
    return plan;
  }

  /**
   * Synchronizes Fly Gauge wings button DOM classes, tooltip & MM:SS timer badge from evaluated flight state.
   */
  applyFlyButtonVisual(hudWidgets, evalFly, isPt = false) {
    if (!hudWidgets || !evalFly) return;
    const { flyBtnEl, flyTimeBadgeEl } = hudWidgets;
    if (!flyBtnEl) return;
    flyBtnEl.dataset.flyState = evalFly.state;
    flyBtnEl.classList.toggle('enabled', evalFly.state === HudElementState.VISIBLE_ENABLED);
    flyBtnEl.classList.toggle('flying', Boolean(evalFly.isFlying || evalFly.isGliding));
    flyBtnEl.classList.toggle('critical', evalFly.severity === 'critical');
    if (typeof flyBtnEl._paintFlySkin === 'function') {
      if (evalFly.state !== HudElementState.VISIBLE_ENABLED) {
        flyBtnEl._flyVisualMode = 'cooltime';
      } else if (evalFly.severity === 'critical') {
        flyBtnEl._flyVisualMode = 'warn';
      } else if (evalFly.isFlying || evalFly.isGliding) {
        flyBtnEl._flyVisualMode = 'flying';
      } else {
        flyBtnEl._flyVisualMode = 'normal';
      }
      flyBtnEl._paintFlySkin('normal');
    }
    const mins = Math.floor(evalFly.currentFp / 60);
    const secs = Math.floor(evalFly.currentFp % 60);
    const timeStr = `${mins}:${String(secs).padStart(2, '0')}`;
    flyBtnEl.title = evalFly.isFlying
      ? (isPt ? `Voando (${timeStr}) — Clique ou PageDown para pousar` : `Flying (${timeStr}) — Click or PageDown to land`)
      : (evalFly.state === HudElementState.VISIBLE_ENABLED
        ? (isPt ? `Alçar Voo (${timeStr}) [PageUp]` : `Take Flight (${timeStr}) [PageUp]`)
        : (evalFly.reason === 'REQUIRES_DAEVA_LV10'
          ? (isPt ? 'Voo bloqueado até Nível 10 (Ascensão Daeva)' : 'Flight locked until Level 10 (Daeva Ascension)')
          : (isPt ? 'Área sem permissão de voo' : 'Flight not permitted in this zone')));
    if (flyTimeBadgeEl) {
      const showTime = evalFly.isFlying || evalFly.isGliding || evalFly.ratio < 0.99;
      flyTimeBadgeEl.textContent = showTime ? timeStr : '';
      flyTimeBadgeEl.style.display = showTime ? 'block' : 'none';
    }
  }

  /**
   * Attaches authentic native CryUI v3_fly_btn DDS sprite states and click/hover listeners (QA-03).
   */
  attachNativeFlyButton(flyBtnEl, renderer, onClick) {
    if (!flyBtnEl) return null;
    flyBtnEl.classList.add('cry-ui-fly-btn-native');
    flyBtnEl.style.pointerEvents = 'auto';
    flyBtnEl.style.cursor = 'pointer';
    flyBtnEl.style.zIndex = '6';
    const resolveFlySkin = (st) => {
      const sk = renderer?._resolvePresetSkin?.('v3_fly_btn', st);
      return sk ? renderer.renderSkinDataUrl(sk, 42, 42) : null;
    };
    const flySkins = {
      normal: resolveFlySkin('normal'),
      over: resolveFlySkin('over'),
      down: resolveFlySkin('down'),
      flying_normal: resolveFlySkin('flying_normal'),
      flying_over: resolveFlySkin('flying_over'),
      flying_down: resolveFlySkin('flying_down'),
      warn_normal: resolveFlySkin('warn_normal'),
      warn_over: resolveFlySkin('warn_over'),
      warn_down: resolveFlySkin('warn_down'),
      cooltime: resolveFlySkin('cooltime')
    };
    flyBtnEl._flyNativeSkins = flySkins;
    flyBtnEl._flyVisualMode = 'normal';
    const paintFlySkin = (sub = 'normal') => {
      const fill = flyBtnEl.querySelector?.('.cry-ui-xml-gauge-fill') || flyBtnEl;
      const mode = flyBtnEl._flyVisualMode || 'normal';
      const key = mode === 'cooltime' ? 'cooltime' : (mode === 'normal' ? sub : `${mode}_${sub}`);
      const url = flySkins[key] || flySkins[`${mode}_normal`] || flySkins.normal;
      if (url && fill) {
        fill.style.backgroundImage = `url("${url}")`;
        fill.style.backgroundSize = '100% 100%';
        fill.style.clipPath = 'none';
      }
    };
    flyBtnEl._paintFlySkin = paintFlySkin;
    paintFlySkin('normal');
    flyBtnEl.addEventListener('mouseenter', () => {
      if (flyBtnEl.dataset.flyState === 'VISIBLE_ENABLED') paintFlySkin('over');
    });
    flyBtnEl.addEventListener('mouseleave', () => paintFlySkin('normal'));
    flyBtnEl.addEventListener('mousedown', () => {
      if (flyBtnEl.dataset.flyState === 'VISIBLE_ENABLED') paintFlySkin('down');
    });
    flyBtnEl.addEventListener('mouseup', () => {
      paintFlySkin(flyBtnEl.dataset.flyState === 'VISIBLE_ENABLED' ? 'over' : 'normal');
    });
    const badgeEl = typeof document !== 'undefined' ? document.createElement('span') : null;
    if (badgeEl) {
      badgeEl.className = 'cry-ui-fly-time-badge';
      flyBtnEl.appendChild(badgeEl);
    }
    if (typeof onClick === 'function') {
      flyBtnEl.addEventListener('click', (e) => {
        e.stopPropagation();
        onClick();
      });
    }
    return badgeEl;
  }
}

export default HudConditionManager;
