// frontend/js/ui/mobile/MobileHudLayoutController.js
// Touch-First Asian Aion Classic Mobile HUD (driven by L10N/MOB mobile_hud_profile.xml & touch_rules.xml).
// Strictly scoped to mobile-web / android-webview runtimes (zero Desktop HUD regression).

import { MobileSkillArcController, findXmlTagNode } from './MobileSkillArcController.js';
import { toggleMobileMenuDrawer } from './MobileDialogAdapter.js';
import { MobileHudEditController, hydrateMobileGameIcon } from './MobileHudEditController.js';
import { MobileHudModeManager } from './MobileHudModeManager.js';
import { MobileConsumableRail } from './MobileConsumableRail.js';

const CLASS_SHORT_TAG = {
  0: 'WAR', 1: 'GLD', 2: 'TMP', 3: 'SCT', 4: 'ASN', 5: 'RNG',
  6: 'MAG', 7: 'SRC', 8: 'SMN', 9: 'PRS', 10: 'CLR', 11: 'CHT',
  12: 'MNK', 13: 'REV', 15: 'STR', 16: 'BRW', 17: 'LUM', 18: 'LUM',
  19: 'LUM', 20: 'BRD', 21: 'ENG', 22: 'GNR', 24: 'SLR', 25: 'SLR'
};

export function parseMobileHudProfileFromWasm(wasmClient) {
  const hudTree = wasmClient?.uiScreens?.mobileHudProfile?.tree || null;
  const touchTree = wasmClient?.uiScreens?.mobileTouchRules?.tree || null;
  const arcNode = findXmlTagNode(hudTree, 'SkillArc');
  const joyNode = findXmlTagNode(hudTree, 'VirtualJoystick');
  const mapNode = findXmlTagNode(hudTree, 'MiniMap');
  const chatNode = findXmlTagNode(hudTree, 'CompactChat');
  const gestNode = findXmlTagNode(touchTree, 'Gestures');
  return {
    loadedFromPak: Boolean(hudTree || touchTree),
    mainSlots: Math.max(5, Math.min(5, Number(arcNode?.attrs?.slots) || 5)),
    arcRadius: Math.max(106, Number(arcNode?.attrs?.arcRadius) || 116),
    longPressMs: Math.max(180, Number(gestNode?.attrs?.longPressMs || arcNode?.attrs?.longPressMs) || 300),
    secondaryBarOffset: Number(arcNode?.attrs?.secondaryBarOffset) || 1,
    maxChainSlots: Math.max(3, Math.min(6, Number(arcNode?.attrs?.maxChainSlots) || 5)),
    joystickDeadzone: Math.max(0.05, Math.min(0.35, Number(joyNode?.attrs?.deadzone) || 0.10)),
    joystickMaxRadius: Math.max(28, Number(joyNode?.attrs?.maxRadius) || 40),
    cameraOrbitSensitivity: Math.max(0.1, Number(gestNode?.attrs?.cameraOrbitSensitivity) || 0.28),
    minimapDiameter: Math.max(84, Number(mapNode?.attrs?.diameter) || 108),
    chatMaxLines: Math.max(2, Math.min(5, Number(chatNode?.attrs?.maxLines) || 3))
  };
}

export class MobileHudLayoutController {
  constructor(cryUi) {
    this.cryUi = cryUi;
    this.root = null;
    this.mobProfile = parseMobileHudProfileFromWasm(cryUi?.wasm);
    this.skillArc = null;
    this.consumableRail = null;
    this.editCtrl = null;
    this.modeManager = null;
    this.utilityCollapsed = false;
    this.questCollapsed = false;
    this._joyActive = false;
    this._joyPointerId = null;
    this._joyKeys = new Set();
    this._camPointers = new Map();
    this._camPinchDist = 0;
    this._skillBtns = [];
    this._els = {};
  }

  get activeBarPage() {
    return this.skillArc ? this.skillArc.activeBarPage : 0;
  }

  set activeBarPage(val) {
    if (this.skillArc) this.skillArc.activeBarPage = Number(val) || 0;
  }

  mount(parentEl) {
    if (typeof document === 'undefined' || !parentEl) return null;
    this.destroy();

    this.mobProfile = parseMobileHudProfileFromWasm(this.cryUi?.wasm);
    document.body?.classList?.add?.('aion-mobile-runtime', 'aion-mobile-hud-active');

    const root = document.createElement('div');
    root.id = 'aion-mobile-hud-root';
    root.className = 'aion-mob-hud';
    root.dataset.l10nMobLoaded = this.mobProfile.loadedFromPak ? 'true' : 'false';

    // 0. Full-viewport open-area Touch Camera Orbit + Two-Finger Pinch-Zoom + Tap-to-Target layer
    const camZone = document.createElement('div');
    camZone.id = 'aion-mob-camera-zone';
    camZone.className = 'aion-mob-camera-zone';
    this._bindCameraZone(camZone);
    root.appendChild(camZone);

    // 1. TOP-LEFT: Hex Class/Faction Portrait + HP/MP Bars + Live Buff Strip + Collapsible Quest Tracker
    const topLeft = document.createElement('div');
    topLeft.id = 'aion-mob-top-left';
    topLeft.className = 'aion-mob-top-left';

    const unitRow = document.createElement('div');
    unitRow.className = 'aion-mob-unit-row';

    const portraitWrap = document.createElement('button');
    portraitWrap.type = 'button';
    portraitWrap.className = 'aion-mob-portrait-btn';
    portraitWrap.title = 'Perfil';
    portraitWrap.addEventListener('click', (e) => {
      e.stopPropagation?.();
      this.cryUi?.toggleProfileWindow?.();
    });
    const portraitCanvas = document.createElement('canvas');
    portraitCanvas.width = 52;
    portraitCanvas.height = 52;
    portraitCanvas.className = 'aion-mob-portrait-canvas';
    const classBadge = document.createElement('span');
    classBadge.className = 'aion-mob-class-badge';
    const clsId = Number(this.cryUi?.protocol?.selectedChar?.classId ?? -1);
    classBadge.textContent = CLASS_SHORT_TAG[clsId] || 'DAE';
    const lvlBadge = document.createElement('span');
    lvlBadge.className = 'aion-mob-lvl-badge';
    lvlBadge.textContent = String(this.cryUi?.protocol?.selectedChar?.level || 1);
    portraitWrap.appendChild(portraitCanvas);
    portraitWrap.appendChild(classBadge);
    portraitWrap.appendChild(lvlBadge);

    const barsWrap = document.createElement('div');
    barsWrap.className = 'aion-mob-bars';
    const nameEl = document.createElement('div');
    nameEl.className = 'aion-mob-char-name';
    nameEl.textContent = this.cryUi?.protocol?.selectedChar?.name || 'Daeva';

    const hpTrack = document.createElement('div');
    hpTrack.className = 'aion-mob-bar aion-mob-bar-hp';
    const hpFill = document.createElement('div');
    hpFill.className = 'aion-mob-bar-fill';
    hpFill.style.width = '100%';
    const hpTxt = document.createElement('span');
    hpTxt.className = 'aion-mob-bar-txt';
    hpTxt.textContent = '1,625/1,625';
    hpTrack.appendChild(hpFill);
    hpTrack.appendChild(hpTxt);

    const mpTrack = document.createElement('div');
    mpTrack.className = 'aion-mob-bar aion-mob-bar-mp';
    const mpFill = document.createElement('div');
    mpFill.className = 'aion-mob-bar-fill';
    mpFill.style.width = '100%';
    const mpTxt = document.createElement('span');
    mpTxt.className = 'aion-mob-bar-txt';
    mpTxt.textContent = '230/230';
    mpTrack.appendChild(mpFill);
    mpTrack.appendChild(mpTxt);

    barsWrap.appendChild(nameEl);
    barsWrap.appendChild(hpTrack);
    barsWrap.appendChild(mpTrack);
    unitRow.appendChild(portraitWrap);
    unitRow.appendChild(barsWrap);

    const buffStrip = document.createElement('div');
    buffStrip.id = 'aion-mob-buff-strip';
    buffStrip.className = 'aion-mob-buff-strip';
    buffStrip.style.display = 'none';

    const questCard = document.createElement('div');
    questCard.id = 'aion-mob-quest-card';
    questCard.className = 'aion-mob-quest-card';
    const questHead = document.createElement('button');
    questHead.type = 'button';
    questHead.className = 'aion-mob-quest-head';
    questHead.textContent = 'Missões';
    const questBody = document.createElement('div');
    questBody.className = 'aion-mob-quest-body';
    questBody.textContent = 'Sem missões ativas.';
    questHead.addEventListener('click', (e) => {
      e.stopPropagation?.();
      this.questCollapsed = !this.questCollapsed;
      questBody.style.display = this.questCollapsed ? 'none' : 'block';
      questCard.classList?.toggle?.('collapsed', this.questCollapsed);
    });
    questBody.addEventListener('click', (e) => {
      e.stopPropagation?.();
      this.cryUi?.toggleQuestWindow?.();
    });
    questCard.appendChild(questHead);
    questCard.appendChild(questBody);

    topLeft.appendChild(unitRow);
    topLeft.appendChild(buffStrip);
    topLeft.appendChild(questCard);

    // 2. TOP-CENTER: Authentic Target Frame (Dismiss X, Level/Name, Distance, Crimson HP Bar, Target-of-Target)
    const targetBox = document.createElement('div');
    targetBox.id = 'aion-mob-target-box';
    targetBox.className = 'aion-mob-target-box';
    targetBox.style.display = 'none';
    const tgtHeader = document.createElement('div');
    tgtHeader.className = 'aion-mob-tgt-header';
    const tgtName = document.createElement('span');
    tgtName.className = 'aion-mob-tgt-name';
    const tgtDist = document.createElement('span');
    tgtDist.className = 'aion-mob-tgt-dist';
    const tgtDismiss = document.createElement('button');
    tgtDismiss.type = 'button';
    tgtDismiss.className = 'aion-mob-tgt-close';
    tgtDismiss.textContent = 'X';
    tgtDismiss.title = 'Desmarcar Alvo';
    tgtDismiss.addEventListener('click', (e) => {
      e.stopPropagation?.();
      this.cryUi?.protocol?.sendTargetSelect?.(0, false);
      this.syncTarget(null);
    });
    tgtHeader.appendChild(tgtName);
    tgtHeader.appendChild(tgtDist);
    tgtHeader.appendChild(tgtDismiss);

    const tgtHpTrack = document.createElement('div');
    tgtHpTrack.className = 'aion-mob-bar aion-mob-bar-hp aion-mob-tgt-bar';
    const tgtHpFill = document.createElement('div');
    tgtHpFill.className = 'aion-mob-bar-fill';
    tgtHpFill.style.width = '100%';
    const tgtHpPctTxt = document.createElement('span');
    tgtHpPctTxt.className = 'aion-mob-bar-txt';
    tgtHpPctTxt.textContent = '100%';
    tgtHpTrack.appendChild(tgtHpFill);
    tgtHpTrack.appendChild(tgtHpPctTxt);

    const totLine = document.createElement('div');
    totLine.className = 'aion-mob-tot-line';
    totLine.style.display = 'none';

    targetBox.appendChild(tgtHeader);
    targetBox.appendChild(tgtHpTrack);
    targetBox.appendChild(totLine);

    // 3. TOP-RIGHT: Collapsible Utility Bar + Circular HiDPI Minimap (Zone + X,Y,Z)
    const topRight = document.createElement('div');
    topRight.id = 'aion-mob-top-right';
    topRight.className = 'aion-mob-top-right';

    const utilBar = document.createElement('div');
    utilBar.className = 'aion-mob-util-bar';
    const collapseBtn = document.createElement('button');
    collapseBtn.type = 'button';
    collapseBtn.className = 'aion-mob-util-toggle';
    collapseBtn.textContent = '\u2039';
    collapseBtn.setAttribute?.('aria-label', 'Recolher barra de utilitários');
    const iconStrip = document.createElement('div');
    iconStrip.className = 'aion-mob-util-icons';

    const utilActions = [
      ['bag', 'Inventário', () => this.cryUi?.toggleInventoryWindow?.()],
      ['map', 'Mapa', () => this.cryUi?.toggleWorldMapWindow?.()],
      ['quests', 'Missões', () => this.cryUi?.toggleQuestWindow?.()],
      ['skills', 'Habilidades', () => this.cryUi?.toggleSkillbookWindow?.()],
      ['profile', 'Perfil', () => this.cryUi?.toggleProfileWindow?.()],
      ['menu', 'Menu', () => toggleMobileMenuDrawer(this.cryUi)]
    ];
    for (const [id, title, fn] of utilActions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'aion-mob-util-btn';
      btn.dataset.mobUtil = id;
      btn.title = title;
      const ico = document.createElement('span');
      ico.className = 'aion-mob-dds-icon';
      btn.appendChild(ico);
      hydrateMobileGameIcon(this.cryUi, ico, id);
      btn.addEventListener('click', (e) => {
        e.stopPropagation?.();
        globalThis.window?.aionApp?.androidBridge?.vibrate?.(12);
        fn();
      });
      iconStrip.appendChild(btn);
    }
    collapseBtn.addEventListener('click', (e) => {
      e.stopPropagation?.();
      this.utilityCollapsed = !this.utilityCollapsed;
      iconStrip.style.display = this.utilityCollapsed ? 'none' : 'flex';
      collapseBtn.textContent = this.utilityCollapsed ? '\u203A' : '\u2039';
    });
    utilBar.appendChild(collapseBtn);
    utilBar.appendChild(iconStrip);

    const miniCol = document.createElement('div');
    miniCol.className = 'aion-mob-minimap-col';

    const miniMapWrap = document.createElement('button');
    miniMapWrap.type = 'button';
    miniMapWrap.id = 'aion-mob-minimap';
    miniMapWrap.className = 'aion-mob-minimap';
    miniMapWrap.style.width = `${this.mobProfile.minimapDiameter}px`;
    miniMapWrap.style.height = `${this.mobProfile.minimapDiameter}px`;
    miniMapWrap.title = 'Mapa-Múndi';
    miniMapWrap.addEventListener('click', (e) => {
      e.stopPropagation?.();
      this.cryUi?.toggleWorldMapWindow?.();
    });
    const miniCanvas = document.createElement('canvas');
    miniCanvas.width = 168;
    miniCanvas.height = 168;
    miniCanvas.className = 'aion-mob-minimap-canvas';
    miniMapWrap.appendChild(miniCanvas);

    const miniCoords = document.createElement('div');
    miniCoords.className = 'aion-mob-minimap-coords';
    miniCoords.textContent = 'Atreia';
    miniCol.appendChild(miniMapWrap);
    miniCol.appendChild(miniCoords);

    topRight.appendChild(utilBar);
    topRight.appendChild(miniCol);

    // 4. BOTTOM-LEFT: Clean Translucent Floating Virtual Joystick
    const bottomLeft = document.createElement('div');
    bottomLeft.id = 'aion-mob-bottom-left';
    bottomLeft.className = 'aion-mob-bottom-left';

    const joyZone = document.createElement('div');
    joyZone.id = 'aion-mob-joystick';
    joyZone.className = 'aion-mob-joystick';
    const joyRing = document.createElement('div');
    joyRing.className = 'aion-mob-joy-ring';
    const joyThumb = document.createElement('div');
    joyThumb.className = 'aion-mob-joy-thumb';
    joyZone.appendChild(joyRing);
    joyZone.appendChild(joyThumb);
    this._bindJoystick(joyZone, joyThumb);
    bottomLeft.appendChild(joyZone);

    // 5. BOTTOM-CENTER: Cast Bar + 3-Line Translucent Chat + Razor-Thin Cyan EXP Bar Flush at Bottom
    const bottomCenter = document.createElement('div');
    bottomCenter.id = 'aion-mob-bottom-center';
    bottomCenter.className = 'aion-mob-bottom-center';

    const castBar = document.createElement('div');
    castBar.id = 'aion-mob-cast-bar';
    castBar.className = 'aion-mob-cast-bar';
    castBar.style.display = 'none';
    const castFill = document.createElement('div');
    castFill.className = 'aion-mob-cast-fill';
    const castLabel = document.createElement('span');
    castLabel.className = 'aion-mob-cast-lbl';
    const castTime = document.createElement('span');
    castTime.className = 'aion-mob-cast-time';
    castBar.appendChild(castFill);
    castBar.appendChild(castLabel);
    castBar.appendChild(castTime);

    const chatMini = document.createElement('div');
    chatMini.id = 'aion-mob-chat-mini';
    chatMini.className = 'aion-mob-chat-mini';
    chatMini.title = 'Toque para abrir o chat';
    chatMini.addEventListener('click', (e) => {
      e.stopPropagation?.();
      const inp = document.getElementById('cry-ui-chat-input');
      if (inp) {
        inp.closest?.('.cry-ui-hud-dialog')?.classList?.add?.('chat-typing');
        inp.focus();
      }
    });

    bottomCenter.appendChild(castBar);
    bottomCenter.appendChild(chatMini);

    const expBarWrap = document.createElement('div');
    expBarWrap.id = 'aion-mob-exp-bar';
    expBarWrap.className = 'aion-mob-exp-bar';
    const expBarFill = document.createElement('div');
    expBarFill.className = 'aion-mob-exp-bar-fill';
    expBarFill.style.width = '0%';
    const expRing = document.createElement('span');
    expRing.id = 'aion-mob-exp-ring';
    expRing.className = 'aion-mob-exp-pct';
    expRing.textContent = '0%';
    expBarWrap.appendChild(expBarFill);
    expBarWrap.appendChild(expRing);

    // 6. BOTTOM-RIGHT: Authentic 5-Slot Semi-Arc + Vertical 5-Slot Consumable Rail
    this.skillArc = new MobileSkillArcController(this.cryUi, this.mobProfile);
    this.skillArc.mount(root, { onPulseKey: (code, ms) => this._pulseKey(code, ms) });
    this._skillBtns = this.skillArc.skillBtns;

    this.consumableRail = new MobileConsumableRail(this.cryUi);
    this.consumableRail.mount(root);

    root.appendChild(topLeft);
    root.appendChild(targetBox);
    root.appendChild(topRight);
    root.appendChild(bottomLeft);
    root.appendChild(bottomCenter);
    root.appendChild(expBarWrap);
    parentEl.appendChild(root);

    this.root = root;
    this.editCtrl = new MobileHudEditController(this.cryUi, this);
    this.editCtrl.loadAndApply(root);
    this.modeManager = this.cryUi?._mobileHudMode || new MobileHudModeManager(this.cryUi);
    if (this.cryUi) this.cryUi._mobileHudMode = this.modeManager;
    this.modeManager.attach();
    this._els = {
      portraitCanvas, classBadge, lvlBadge, nameEl, hpFill, hpTxt, mpFill, mpTxt,
      buffStrip, targetBox, tgtName, tgtDist, tgtHpFill, tgtHpPctTxt, totLine,
      questCard, questHead, questBody,
      miniCanvas, miniCoords, chatMini, castBar, castFill, castLabel, castTime,
      expBarWrap, expBarFill, expRing
    };

    this.cryUi?.scene?.captureCharacterPortraitTo2D?.(portraitCanvas);
    const pTimer = setTimeout(() => {
      if (this.root && this._els.portraitCanvas) {
        this.cryUi?.scene?.captureCharacterPortraitTo2D?.(this._els.portraitCanvas);
      }
    }, 1500);
    if (pTimer?.unref) pTimer.unref();

    this.syncQuestTracker();
    this.syncQuickbar();
    if (typeof window !== 'undefined') {
      const vw = Math.round(window.visualViewport?.width || window.innerWidth || 844);
      const vh = Math.round(window.visualViewport?.height || window.innerHeight || 390);
      const isPort = vh >= vw;
      root.classList.toggle('is-portrait', isPort);
      root.classList.toggle('is-landscape', !isPort);
      root.dataset.orientation = isPort ? 'portrait' : 'landscape';
      requestAnimationFrame(() => this.cryUi?.xmlUi?.applyResponsiveReflow?.());
    }
    return root;
  }

  _bindCameraZone(zone) {
    let downX = 0;
    let downY = 0;
    let downAt = 0;
    let moved = false;
    const sens = this.mobProfile.cameraOrbitSensitivity || 0.28;

    zone.addEventListener('pointerdown', (e) => {
      if (this.editCtrl?.isEditing) return;
      this._camPointers.set(e.pointerId ?? 0, { x: Number(e.clientX) || 0, y: Number(e.clientY) || 0 });
      zone.setPointerCapture?.(e.pointerId);
      if (this._camPointers.size === 1) {
        downX = Number(e.clientX) || 0;
        downY = Number(e.clientY) || 0;
        downAt = Date.now();
        moved = false;
      } else if (this._camPointers.size === 2) {
        const pts = [...this._camPointers.values()];
        this._camPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        moved = true;
      }
    });

    zone.addEventListener('pointermove', (e) => {
      const pid = e.pointerId ?? 0;
      const prev = this._camPointers.get(pid);
      if (!prev) return;
      const nx = Number(e.clientX) || 0;
      const ny = Number(e.clientY) || 0;
      const dx = nx - prev.x;
      const dy = ny - prev.y;
      prev.x = nx;
      prev.y = ny;

      const sc = this.cryUi?.scene;
      if (!sc) return;

      if (this._camPointers.size === 2) {
        const pts = [...this._camPointers.values()];
        const curDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (this._camPinchDist > 1) {
          const delta = (this._camPinchDist - curDist) * 0.045;
          sc.distance = Math.max(1.8, Math.min(28.0, (Number(sc.distance) || 5.95) + delta));
        }
        this._camPinchDist = curDist;
        moved = true;
      } else if (this._camPointers.size === 1) {
        if (Math.hypot(nx - downX, ny - downY) > 8) moved = true;
        if (moved) {
          sc.azimuth = ((Number(sc.azimuth) || 0) - dx * sens + 360) % 360;
          sc.elevation = Math.max(-25, Math.min(82, (Number(sc.elevation) || 14) + dy * sens * 0.72));
        }
      }
    });

    const endPtr = (e) => {
      const pid = e.pointerId ?? 0;
      const wasSingle = this._camPointers.size === 1 && this._camPointers.has(pid);
      this._camPointers.delete(pid);
      if (this._camPointers.size < 2) this._camPinchDist = 0;
      if (wasSingle && !moved && (Date.now() - downAt) < 320) {
        // Clean tap on open 3D world selects NPC/monster or triggers world pick
        this.skillArc?.dismissLongPress?.();
        const sc = this.cryUi?.scene;
        if (sc && typeof sc.handleWorldClick === 'function') {
          sc.handleWorldClick(Number(e.clientX) || 0, Number(e.clientY) || 0, e);
        }
      }
    };
    zone.addEventListener('pointerup', endPtr);
    zone.addEventListener('pointercancel', endPtr);
  }

  _pulseKey(code, holdMs = 100) {
    const sc = this.cryUi?.scene;
    if (!sc) return;
    sc.activeKeys?.add?.(code);
    sc.wasmClient?.feedKeyEvent?.(code, true, 0);
    const t = setTimeout(() => {
      sc.activeKeys?.delete?.(code);
      sc.wasmClient?.feedKeyEvent?.(code, false, 0);
    }, holdMs);
    if (t?.unref) t.unref();
  }

  _bindJoystick(zone, thumb) {
    const maxR = this.mobProfile.joystickMaxRadius || 40;
    const dz = this.mobProfile.joystickDeadzone || 0.10;
    const applyDir = (nx, ny) => {
      const sc = this.cryUi?.scene;
      const wanted = new Set();
      if (ny < -dz * 2.0) wanted.add('KeyW');
      if (ny > dz * 2.0) wanted.add('KeyS');
      if (nx < -dz * 2.0) wanted.add('KeyA');
      if (nx > dz * 2.0) wanted.add('KeyD');
      for (const k of this._joyKeys) {
        if (!wanted.has(k)) {
          sc?.activeKeys?.delete?.(k);
          sc?.wasmClient?.feedKeyEvent?.(k, false, 0);
        }
      }
      for (const k of wanted) {
        if (!this._joyKeys.has(k)) {
          sc?.activeKeys?.add?.(k);
          sc?.wasmClient?.feedKeyEvent?.(k, true, 0);
        }
      }
      this._joyKeys = wanted;
    };

    const resetJoy = () => {
      this._joyActive = false;
      this._joyPointerId = null;
      thumb.style.transform = 'translate(0px, 0px)';
      zone.classList?.remove?.('active');
      applyDir(0, 0);
    };

    const updateFromClient = (clientX, clientY) => {
      const rect = zone.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      thumb.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
      applyDir(dx / maxR, dy / maxR);
    };

    zone.addEventListener('pointerdown', (e) => {
      if (this.editCtrl?.isEditing) return;
      e.stopPropagation?.();
      this._joyActive = true;
      this._joyPointerId = e.pointerId ?? 0;
      zone.classList?.add?.('active');
      zone.setPointerCapture?.(e.pointerId);
      updateFromClient(e.clientX, e.clientY);
    });
    zone.addEventListener('pointermove', (e) => {
      if (!this._joyActive || (e.pointerId ?? 0) !== this._joyPointerId) return;
      e.stopPropagation?.();
      updateFromClient(e.clientX, e.clientY);
    });
    zone.addEventListener('pointerup', (e) => {
      if ((e.pointerId ?? 0) === this._joyPointerId) resetJoy();
    });
    zone.addEventListener('pointercancel', resetJoy);
  }

  syncStats(stats = null) {
    if (!this.root || !stats) return;
    const mCfg = this.cryUi?.wasm?.clientConfig;
    const mRaw = String(mCfg?.activeLanguage || '');
    const mEff = /^mob$/i.test(mRaw) ? String(mCfg?.desktopBaseLanguage || 'bra') : mRaw;
    const numLoc = (mCfg && /^(bra|pt(-br)?)$/i.test(mEff)) ? 'pt-BR' : 'en-US';
    const fmt = (n) => Math.max(0, Math.round(Number(n) || 0)).toLocaleString(numLoc);
    const hp = Number(stats.currentHp ?? stats.hp ?? 0);
    const maxHp = Math.max(1, Number(stats.maxHp ?? 1));
    const mp = Number(stats.currentMp ?? stats.mp ?? 0);
    const maxMp = Math.max(1, Number(stats.maxMp ?? 1));
    this._els.hpFill.style.width = `${Math.max(0, Math.min(100, (hp / maxHp) * 100)).toFixed(1)}%`;
    this._els.hpTxt.textContent = `${fmt(hp)}/${fmt(maxHp)}`;
    this._els.mpFill.style.width = `${Math.max(0, Math.min(100, (mp / maxMp) * 100)).toFixed(1)}%`;
    this._els.mpTxt.textContent = `${fmt(mp)}/${fmt(maxMp)}`;
    if (stats.level) this._els.lvlBadge.textContent = String(stats.level);
    if (Number.isFinite(Number(stats.exp)) && Number(stats.maxExp) > 0) {
      const expPct = Math.min(100, Math.max(0, Math.round((Number(stats.exp) / Number(stats.maxExp)) * 100)));
      this._els.expRing.textContent = `${expPct}%`;
      if (this._els.expBarFill) this._els.expBarFill.style.width = `${expPct}%`;
    }
  }

  syncTarget(target = null, ev = null) {
    if (!this.root || !this._els.targetBox) return;
    const objId = Number(target?.objectId || ev?.targetObjectId || 0);
    if (!target && !objId) {
      this._els.targetBox.style.display = 'none';
      this.skillArc?.syncInteractState?.(null);
      return;
    }
    this._els.targetBox.style.display = 'flex';
    const name = target?.name || `#${objId}`;
    this._els.tgtName.textContent = target?.level ? `Lv${target.level} ${name}` : name;
    const hpPct = Number.isFinite(Number(ev?.hpPercent))
      ? Number(ev.hpPercent)
      : (Number.isFinite(Number(target?.hpPercent)) ? Number(target.hpPercent) : 100);
    const clampedPct = Math.max(0, Math.min(100, hpPct));
    this._els.tgtHpFill.style.width = `${clampedPct.toFixed(1)}%`;
    if (this._els.tgtHpPctTxt) this._els.tgtHpPctTxt.textContent = `${Math.round(clampedPct)}%`;

    const dist = this.skillArc?._computeTargetDist?.(target);
    if (this._els.tgtDist) {
      this._els.tgtDist.textContent = Number.isFinite(dist) ? `${dist.toFixed(1)}m` : '';
    }
    if (this._els.totLine) {
      const totName = target?.targetOfTargetName || ev?.targetOfTargetName || '';
      if (totName) {
        this._els.totLine.style.display = 'block';
        this._els.totLine.textContent = `Alvo: ${totName}`;
      } else {
        this._els.totLine.style.display = 'none';
      }
    }
    this.skillArc?.syncInteractState?.(target);
  }

  syncBuffs(buffs = []) {
    if (!this.root || !this._els.buffStrip) return;
    const list = Array.isArray(buffs) ? buffs.slice(0, 6) : [];
    const strip = this._els.buffStrip;
    strip.innerHTML = '';
    if (list.length === 0) {
      strip.style.display = 'none';
      return;
    }
    strip.style.display = 'flex';
    for (const ef of list) {
      const badge = document.createElement('div');
      badge.className = 'aion-mob-buff-ico';
      const tpl = this.cryUi?.wasm?.lookupSkillById?.(ef.skillId) || null;
      const sec = Math.max(0, Math.ceil((Number(ef.remainingMs) || 0) / 1000));
      badge.title = tpl?.name || `#${ef.skillId}`;
      badge.textContent = sec > 0 ? `${sec}s` : '';
      if (tpl?.iconName && typeof this.cryUi?.resolveIconDataUrlAsync === 'function') {
        this.cryUi.resolveIconDataUrlAsync(tpl.iconName).then((url) => {
          if (url) badge.style.backgroundImage = `url("${url}")`;
        }).catch(() => {});
      }
      strip.appendChild(badge);
    }
  }

  syncCastBar(castState = null, skillName = '') {
    if (!this.root || !this._els.castBar) return;
    if (!castState) {
      this._els.castBar.style.display = 'none';
      return;
    }
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const elapsed = Math.max(0, now - Number(castState.startMs || now));
    const dur = Math.max(1, Number(castState.durationMs || 1));
    const frac = Math.min(1, elapsed / dur);
    if (frac >= 1) {
      this._els.castBar.style.display = 'none';
      return;
    }
    this._els.castBar.style.display = 'flex';
    this._els.castFill.style.width = `${Math.round(frac * 100)}%`;
    if (skillName) this._els.castLabel.textContent = skillName;
    this._els.castTime.textContent = `${Math.max(0, (dur - elapsed) / 1000).toFixed(1)}s`;
  }

  syncQuestTracker() {
    if (!this.root || !this._els.questBody) return;
    const active = this.cryUi?.protocol?.activeQuests;
    const rows = [];
    const resolveTitle = (qid, q) => {
      if (q?.title) return q.title;
      const meta = this.cryUi?.wasm?.lookupQuestById?.(qid) || null;
      const raw = (meta?.desc && this.cryUi?.wasm?.lookupString?.(meta.desc)) || meta?.name || '';
      const clean = raw ? (this.cryUi?._cleanDisplayText?.(raw) || raw) : '';
      return clean || `Missão #${qid}`;
    };
    if (active instanceof Map) {
      for (const [qid, q] of active.entries()) {
        if (q?.status === 4) continue;
        rows.push(resolveTitle(qid, q));
        if (rows.length >= 3) break;
      }
    } else if (Array.isArray(active)) {
      for (const q of active.slice(0, 3)) {
        rows.push(resolveTitle(q?.questId || 0, q));
      }
    }
    this._els.questBody.textContent = rows.length > 0 ? rows.join('\n') : 'Nenhuma missão ativa.';
  }

  enterEditMode() {
    this.editCtrl?.enter?.();
  }

  exitEditMode(commit = true) {
    this.editCtrl?.exit?.(commit);
  }

  syncQuickbar() {
    this.skillArc?.syncQuickbar?.();
    this.consumableRail?.sync?.();
    this.editCtrl?.syncExtraBars?.();
  }

  syncMinimap(zoneName = '', x = 0, y = 0, srcCanvas = null, z = null, flyState = null) {
    if (!this.root) return;
    if (this._els.miniCoords) {
      const label = zoneName || 'Atreia';
      if (Number.isFinite(Number(x)) && Number.isFinite(Number(y))) {
        const zPart = Number.isFinite(Number(z)) ? `,${Math.round(z)}` : '';
        this._els.miniCoords.textContent = `${label} ${Math.round(x)},${Math.round(y)}${zPart}`;
      } else {
        this._els.miniCoords.textContent = label;
      }
    }
    if (srcCanvas && this._els.miniCanvas && srcCanvas !== this._els.miniCanvas && srcCanvas.width > 0 && srcCanvas.height > 0) {
      try {
        const ctx = this._els.miniCanvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, this._els.miniCanvas.width, this._els.miniCanvas.height);
          ctx.drawImage(srcCanvas, 0, 0, srcCanvas.width, srcCanvas.height, 0, 0, this._els.miniCanvas.width, this._els.miniCanvas.height);
        }
      } catch {}
    }
    if (flyState) this.skillArc?.syncFlightState?.(flyState);
  }

  appendChat(lineText = '') {
    if (!this.root || !this._els.chatMini || !lineText) return;
    const row = document.createElement('div');
    row.className = 'aion-mob-chat-line';
    row.textContent = lineText;
    this._els.chatMini.appendChild(row);
    const maxLines = this.mobProfile.chatMaxLines || 3;
    while (this._els.chatMini.children.length > maxLines) {
      this._els.chatMini.removeChild(this._els.chatMini.firstChild);
    }
  }

  destroy() {
    if (this._joyKeys && this._joyKeys.size > 0) {
      const sc = this.cryUi?.scene;
      for (const code of this._joyKeys) {
        sc?.activeKeys?.delete?.(code);
        sc?.wasmClient?.feedKeyEvent?.(code, false, 0);
      }
      this._joyKeys.clear();
    }
    if (typeof document !== 'undefined') {
      document.body?.classList?.remove?.('aion-mobile-hud-active');
      document.getElementById('aion-mob-menu-drawer')?.remove?.();
    }
    this.editCtrl?.destroy?.();
    this.editCtrl = null;
    this.consumableRail?.destroy?.();
    this.consumableRail = null;
    if (this.modeManager) {
      this.modeManager.destroy?.();
      if (this.cryUi?._mobileHudMode === this.modeManager) this.cryUi._mobileHudMode = null;
      this.modeManager = null;
    }
    this.skillArc?.destroy?.();
    this.skillArc = null;
    if (this.root) {
      this.root.remove?.();
      this.root = null;
    }
    this._skillBtns = [];
    this._camPointers.clear();
    this._els = {};
  }
}

export default MobileHudLayoutController;
