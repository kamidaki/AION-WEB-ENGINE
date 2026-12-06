// frontend/js/ui/mobile/MobileHudLayoutController.js
// Asian Aion Classic Mobile touch-first HUD (Etapa 10 & 11 — RoadMap/12 specification).
// Strictly scoped to mobile-web / android-webview runtimes (zero Desktop HUD regression).

const SVG_ICONS = {
  profile: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8" r="4"/><path d="M4 20c1.6-4 5-6 8-6s6.4 2 8 6"/></svg>',
  skills: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2l3 7h7l-5.5 4.2L18.5 21 12 16.5 5.5 21l2-7.8L2 9h7z"/></svg>',
  quests: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 3h12v18l-6-3-6 3V3z"/><path d="M9 8h6M9 12h4"/></svg>',
  map: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2V6z"/><path d="M9 4v14M15 6v14"/></svg>',
  bag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 8h12l1.2 12H4.8L6 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  attack: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14.5 4.5L19.5 9.5 9 20H4v-5L14.5 4.5z"/><path d="M12 7l5 5"/></svg>',
  jump: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
  wings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 12c3-5 7-6 10-2 3-4 7-3 10 2-3 2-6 4-10 7-4-3-7-5-10-7z"/></svg>',
  target: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
  interact: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M7 11V6a2 2 0 1 1 4 0v4M11 8V5a2 2 0 1 1 4 0v5M15 9V7a2 2 0 1 1 4 0v7a6 6 0 0 1-6 6h-2a5 5 0 0 1-5-5v-4a2 2 0 1 1 4 0"/></svg>',
  swap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 8h11l-3-3M17 16H6l3 3"/></svg>'
};

export class MobileHudLayoutController {
  constructor(cryUi) {
    this.cryUi = cryUi;
    this.root = null;
    this.activeBarPage = 0; // 0, 1, 2
    this.utilityCollapsed = false;
    this.questCollapsed = false;
    this._joyActive = false;
    this._joyPointerId = null;
    this._joyKeys = new Set();
    this._skillBtns = [];
    this._els = {};
  }

  mount(parentEl) {
    if (typeof document === 'undefined' || !parentEl) return null;
    this.destroy();

    document.body?.classList?.add('aion-mobile-hud-active');
    const root = document.createElement('div');
    root.id = 'aion-mobile-hud-root';
    root.className = 'aion-mob-hud';

    // 1. TOP-LEFT: Compact Player Unit Frame + Target Strip + Collapsible Quest Tracker
    const topLeft = document.createElement('div');
    topLeft.id = 'aion-mob-top-left';
    topLeft.className = 'aion-mob-top-left';

    const unitRow = document.createElement('div');
    unitRow.className = 'aion-mob-unit-row';

    const portraitWrap = document.createElement('button');
    portraitWrap.type = 'button';
    portraitWrap.className = 'aion-mob-portrait-btn';
    portraitWrap.title = 'Profile';
    portraitWrap.addEventListener('click', (e) => {
      e.stopPropagation();
      this.cryUi?.toggleProfileWindow?.();
    });
    const portraitCanvas = document.createElement('canvas');
    portraitCanvas.width = 48;
    portraitCanvas.height = 48;
    portraitCanvas.className = 'aion-mob-portrait-canvas';
    const lvlBadge = document.createElement('span');
    lvlBadge.className = 'aion-mob-lvl-badge';
    lvlBadge.textContent = '1';
    portraitWrap.appendChild(portraitCanvas);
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

    // Compact Target Pill (hidden when no target selected)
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
    tgtHeader.appendChild(tgtName);
    tgtHeader.appendChild(tgtDist);
    const tgtHpTrack = document.createElement('div');
    tgtHpTrack.className = 'aion-mob-bar aion-mob-bar-hp';
    const tgtHpFill = document.createElement('div');
    tgtHpFill.className = 'aion-mob-bar-fill';
    tgtHpFill.style.width = '100%';
    tgtHpTrack.appendChild(tgtHpFill);
    targetBox.appendChild(tgtHeader);
    targetBox.appendChild(tgtHpTrack);
    unitRow.appendChild(targetBox);

    // Collapsible translucent Quest Tracker
    const questCard = document.createElement('div');
    questCard.id = 'aion-mob-quest-card';
    questCard.className = 'aion-mob-quest-card';
    const questHead = document.createElement('button');
    questHead.type = 'button';
    questHead.className = 'aion-mob-quest-head';
    questHead.textContent = 'Quest Tracker';
    const questBody = document.createElement('div');
    questBody.className = 'aion-mob-quest-body';
    questBody.textContent = 'Speak with Sanctum Guardsman.';
    questHead.addEventListener('click', (e) => {
      e.stopPropagation();
      this.questCollapsed = !this.questCollapsed;
      questBody.style.display = this.questCollapsed ? 'none' : 'block';
      questCard.classList.toggle('collapsed', this.questCollapsed);
    });
    questCard.appendChild(questHead);
    questCard.appendChild(questBody);

    topLeft.appendChild(unitRow);
    topLeft.appendChild(questCard);

    // 2. TOP-RIGHT: 6 Minimalist White SVG Utility Icons (Collapsible) + Compact Circular Minimap
    const topRight = document.createElement('div');
    topRight.id = 'aion-mob-top-right';
    topRight.className = 'aion-mob-top-right';

    const utilBar = document.createElement('div');
    utilBar.className = 'aion-mob-util-bar';
    const collapseBtn = document.createElement('button');
    collapseBtn.type = 'button';
    collapseBtn.className = 'aion-mob-util-toggle';
    collapseBtn.textContent = '<';
    const iconStrip = document.createElement('div');
    iconStrip.className = 'aion-mob-util-icons';

    const utilActions = [
      ['profile', 'Profile', () => this.cryUi?.toggleProfileWindow?.()],
      ['skills', 'Skills', () => this.cryUi?.toggleSkillbookWindow?.()],
      ['quests', 'Quests', () => this.cryUi?.toggleQuestWindow?.()],
      ['map', 'Map', () => this.cryUi?.toggleWorldMapWindow?.()],
      ['bag', 'Inventory', () => this.cryUi?.toggleInventoryWindow?.()],
      ['menu', 'Menu', () => this.cryUi?.toggleSystemMenuWindow?.()]
    ];
    for (const [id, title, fn] of utilActions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'aion-mob-util-btn';
      btn.dataset.mobUtil = id;
      btn.title = title;
      btn.innerHTML = SVG_ICONS[id];
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        globalThis.window?.aionApp?.androidBridge?.vibrate?.(12);
        fn();
      });
      iconStrip.appendChild(btn);
    }
    collapseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.utilityCollapsed = !this.utilityCollapsed;
      iconStrip.style.display = this.utilityCollapsed ? 'none' : 'flex';
      collapseBtn.textContent = this.utilityCollapsed ? '>' : '<';
    });
    utilBar.appendChild(collapseBtn);
    utilBar.appendChild(iconStrip);

    const miniMapWrap = document.createElement('button');
    miniMapWrap.type = 'button';
    miniMapWrap.id = 'aion-mob-minimap';
    miniMapWrap.className = 'aion-mob-minimap';
    miniMapWrap.title = 'World Map';
    miniMapWrap.addEventListener('click', (e) => {
      e.stopPropagation();
      this.cryUi?.toggleWorldMapWindow?.();
    });
    const miniCanvas = document.createElement('canvas');
    miniCanvas.width = 84;
    miniCanvas.height = 84;
    miniCanvas.className = 'aion-mob-minimap-canvas';
    const miniCoords = document.createElement('div');
    miniCoords.className = 'aion-mob-minimap-coords';
    miniCoords.textContent = 'Sanctum';
    miniMapWrap.appendChild(miniCanvas);
    miniMapWrap.appendChild(miniCoords);

    topRight.appendChild(utilBar);
    topRight.appendChild(miniMapWrap);

    // 3. BOTTOM-LEFT: Dynamic Virtual Joystick + 2-Line Translucent Chat + Tiny EXP Ring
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

    const chatMini = document.createElement('div');
    chatMini.id = 'aion-mob-chat-mini';
    chatMini.className = 'aion-mob-chat-mini';
    chatMini.title = 'Tap to open chat';
    chatMini.addEventListener('click', (e) => {
      e.stopPropagation();
      const inp = document.getElementById('cry-ui-chat-input');
      if (inp) {
        inp.closest?.('.cry-ui-hud-dialog')?.classList?.add('chat-typing');
        inp.focus();
      }
    });

    const expRing = document.createElement('div');
    expRing.id = 'aion-mob-exp-ring';
    expRing.className = 'aion-mob-exp-ring';
    expRing.textContent = '0%';

    bottomLeft.appendChild(joyZone);
    bottomLeft.appendChild(chatMini);
    bottomLeft.appendChild(expRing);

    // 4. BOTTOM-RIGHT: Large Primary Attack + 2 Concentric Skill Arcs + Jump/Wings/Target/Swap
    const bottomRight = document.createElement('div');
    bottomRight.id = 'aion-mob-bottom-right';
    bottomRight.className = 'aion-mob-bottom-right';

    const attackBtn = document.createElement('button');
    attackBtn.type = 'button';
    attackBtn.id = 'aion-mob-btn-attack';
    attackBtn.className = 'aion-mob-attack-btn';
    attackBtn.title = 'Attack';
    attackBtn.innerHTML = SVG_ICONS.attack;
    attackBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      globalThis.window?.aionApp?.androidBridge?.vibrate?.(18);
      this.cryUi?.triggerQuickbarSlot?.(this.activeBarPage, 0);
    });
    bottomRight.appendChild(attackBtn);

    // Inner arc (4 circular skill slots: 1..4) & Outer arc (4 circular skill slots: 5..8)
    this._skillBtns = [];
    const innerAnglesDeg = [184, 214, 244, 274];
    const outerAnglesDeg = [178, 206, 234, 262];
    const makeArcSkill = (slotIdx, radiusPx, angleDeg, ringName) => {
      const rad = (angleDeg * Math.PI) / 180;
      const dx = Math.cos(rad) * radiusPx;
      const dy = Math.sin(rad) * radiusPx;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `aion-mob-skill-btn aion-mob-skill-${ringName}`;
      btn.dataset.mobSlot = String(slotIdx);
      btn.style.right = `${Math.round(32 - dx)}px`;
      btn.style.bottom = `${Math.round(32 - dy)}px`;

      const icon = document.createElement('span');
      icon.className = 'aion-mob-skill-icon';
      const lbl = document.createElement('span');
      lbl.className = 'aion-mob-skill-lbl';
      lbl.textContent = String(slotIdx + 1);
      const cd = document.createElement('span');
      cd.className = 'aion-mob-skill-cd';
      cd.style.display = 'none';

      btn.appendChild(icon);
      btn.appendChild(lbl);
      btn.appendChild(cd);
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        globalThis.window?.aionApp?.androidBridge?.vibrate?.(14);
        this.cryUi?.triggerQuickbarSlot?.(this.activeBarPage, slotIdx);
      });
      bottomRight.appendChild(btn);
      this._skillBtns.push({ slotIdx, btn, icon, lbl, cd });
    };
    innerAnglesDeg.forEach((deg, idx) => makeArcSkill(idx + 1, 84, deg, 'inner'));
    outerAnglesDeg.forEach((deg, idx) => makeArcSkill(idx + 5, 138, deg, 'outer'));

    // Secondary action buttons: Page Switch, Jump, Flight/Wings, Target Lock, Interact
    const makeActionBtn = (id, cls, iconSvg, title, onClick) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = id;
      b.className = `aion-mob-action-btn ${cls}`;
      b.title = title;
      b.innerHTML = iconSvg;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        globalThis.window?.aionApp?.androidBridge?.vibrate?.(12);
        onClick(b);
      });
      bottomRight.appendChild(b);
      return b;
    };

    const pageBtn = makeActionBtn('aion-mob-btn-swap', 'aion-mob-pos-swap', `${SVG_ICONS.swap}<span class="aion-mob-page-tag">1</span>`, 'Switch Skill Bar', (b) => {
      this.activeBarPage = (this.activeBarPage + 1) % 3;
      const tag = b.querySelector('.aion-mob-page-tag');
      if (tag) tag.textContent = String(this.activeBarPage + 1);
      this.syncQuickbar();
    });
    const jumpBtn = makeActionBtn('aion-mob-btn-jump', 'aion-mob-pos-jump', SVG_ICONS.jump, 'Jump', () => {
      this._pulseKey('Space', 120);
    });
    const wingsBtn = makeActionBtn('aion-mob-btn-wings', 'aion-mob-pos-wings', SVG_ICONS.wings, 'Flight / Glide', () => {
      this.cryUi?.scene?.toggleFlightMode?.();
    });
    const targetBtn = makeActionBtn('aion-mob-btn-target', 'aion-mob-pos-target', SVG_ICONS.target, 'Target Lock', () => {
      this.cryUi?.onNextTargetRequested?.();
    });
    const interactBtn = makeActionBtn('aion-mob-btn-interact', 'aion-mob-pos-interact', SVG_ICONS.interact, 'Interact', () => {
      const tgt = this.cryUi?.protocol?.selectedTarget || (this.cryUi?.scene?.selectedTargetObjectId ? { objectId: this.cryUi.scene.selectedTargetObjectId } : null);
      if (tgt) this.cryUi?._interactWithTarget?.(tgt);
    });

    root.appendChild(topLeft);
    root.appendChild(topRight);
    root.appendChild(bottomLeft);
    root.appendChild(bottomRight);
    parentEl.appendChild(root);

    this.root = root;
    this._els = {
      portraitCanvas, lvlBadge, nameEl, hpFill, hpTxt, mpFill, mpTxt,
      targetBox, tgtName, tgtDist, tgtHpFill,
      questCard, questHead, questBody,
      miniCanvas, miniCoords, chatMini, expRing,
      pageBtn, jumpBtn, wingsBtn, targetBtn, interactBtn
    };

    this.cryUi?.scene?.captureCharacterPortraitTo2D?.(portraitCanvas);
    // Re-capture portrait once StudioPortraitPass completes after world settle
    const pTimer = setTimeout(() => {
      if (this.root && this._els.portraitCanvas) {
        this.cryUi?.scene?.captureCharacterPortraitTo2D?.(this._els.portraitCanvas);
      }
    }, 1500);
    if (pTimer?.unref) pTimer.unref();
    this.syncQuickbar();
    return root;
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
    const maxR = 36;
    const applyDir = (nx, ny) => {
      const sc = this.cryUi?.scene;
      const wanted = new Set();
      if (ny < -0.22) wanted.add('KeyW');
      if (ny > 0.22) wanted.add('KeyS');
      if (nx < -0.22) wanted.add('KeyA');
      if (nx > 0.22) wanted.add('KeyD');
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
      e.stopPropagation();
      this._joyActive = true;
      this._joyPointerId = e.pointerId;
      zone.setPointerCapture?.(e.pointerId);
      updateFromClient(e.clientX, e.clientY);
    });
    zone.addEventListener('pointermove', (e) => {
      if (!this._joyActive || e.pointerId !== this._joyPointerId) return;
      e.stopPropagation();
      updateFromClient(e.clientX, e.clientY);
    });
    zone.addEventListener('pointerup', (e) => {
      if (e.pointerId === this._joyPointerId) resetJoy();
    });
    zone.addEventListener('pointercancel', resetJoy);
  }

  syncStats(stats = null) {
    if (!this.root || !stats) return;
    const fmt = (n) => Math.max(0, Math.round(Number(n) || 0)).toLocaleString('en-US');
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
    }
  }

  syncTarget(target = null, ev = null) {
    if (!this.root || !this._els.targetBox) return;
    const objId = Number(target?.objectId || ev?.targetObjectId || 0);
    if (!target && !objId) {
      this._els.targetBox.style.display = 'none';
      return;
    }
    this._els.targetBox.style.display = 'flex';
    const name = target?.name || `#${objId}`;
    this._els.tgtName.textContent = target?.level ? `Lv${target.level} ${name}` : name;
    const hpPct = Number.isFinite(Number(ev?.hpPercent))
      ? Number(ev.hpPercent)
      : (Number.isFinite(Number(target?.hpPercent)) ? Number(target.hpPercent) : 100);
    this._els.tgtHpFill.style.width = `${Math.max(0, Math.min(100, hpPct)).toFixed(1)}%`;
  }

  syncQuickbar() {
    if (!this.root || !this.cryUi?._quickbars) return;
    const bar = this.cryUi._quickbars[this.activeBarPage] || [];
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    for (const s of this._skillBtns) {
      const entry = bar[s.slotIdx] || null;
      if (!entry) {
        s.icon.style.backgroundImage = '';
        s.lbl.textContent = '';
        s.cd.style.display = 'none';
        s.btn.classList.remove('has-skill');
        continue;
      }
      s.btn.classList.add('has-skill');
      s.btn.title = entry.label || '';
      const iconNm = entry.iconName || '';
      if (iconNm && s.icon.dataset.icon !== iconNm && typeof this.cryUi.resolveIconDataUrlAsync === 'function') {
        s.icon.dataset.icon = iconNm;
        this.cryUi.resolveIconDataUrlAsync(iconNm).then((url) => {
          if (url && s.icon.dataset.icon === iconNm) {
            s.icon.style.backgroundImage = `url("${url}")`;
            s.lbl.style.display = 'none';
          }
        }).catch(() => {});
      }
      if (!s.icon.style.backgroundImage) {
        s.lbl.style.display = '';
        s.lbl.textContent = (entry.shortLabel || entry.label || '').slice(0, 4);
      }
      const cdInfo = entry.skillId ? this.cryUi._skillCooldowns?.get(Number(entry.skillId)) : null;
      if (cdInfo && cdInfo.endMs > now) {
        s.cd.style.display = 'flex';
        s.cd.textContent = String(Math.ceil((cdInfo.endMs - now) / 1000));
      } else {
        s.cd.style.display = 'none';
      }
    }
  }

  syncMinimap(zoneName = '', x = 0, y = 0, srcCanvas = null) {
    if (!this.root) return;
    if (this._els.miniCoords) {
      const label = zoneName || 'Atreia';
      this._els.miniCoords.textContent = Number.isFinite(Number(x)) ? `${label} ${Math.round(x)},${Math.round(y)}` : label;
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
  }

  appendChat(lineText = '') {
    if (!this.root || !this._els.chatMini || !lineText) return;
    const row = document.createElement('div');
    row.className = 'aion-mob-chat-line';
    row.textContent = lineText;
    this._els.chatMini.appendChild(row);
    while (this._els.chatMini.children.length > 2) {
      this._els.chatMini.removeChild(this._els.chatMini.firstChild);
    }
  }

  destroy() {
    if (typeof document !== 'undefined') {
      document.body?.classList?.remove('aion-mobile-hud-active');
    }
    if (this.root) {
      this.root.remove();
      this.root = null;
    }
    this._skillBtns = [];
    this._els = {};
  }
}

export default MobileHudLayoutController;
