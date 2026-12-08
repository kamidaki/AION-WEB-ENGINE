// frontend/js/ui/mobile/MobileSkillArcController.js
// Touch-First Asian Aion Classic Mobile Combat Cluster:
// - Ornate Primary Attack button + 5 Main Skill Slots in a curved semi-arc (7 o'clock -> 1:30 o'clock)
// - Real Aion Chains (wasm.chainQueryNext + SM_CASTSPELL_RESULT active chain procs)
// - Long-Press (~300ms) on any main slot reveals its Additional Skill Slot AND displays that
//   additional slot's chains in a horizontal row directly above the semi-arc (slide-release OR tap-cast)
// - Jump, Bar Swap, Wings/Flight, Quick Potion (live inventory stack), Target Lock & Context Interact.

const ARC_SVGS = {
  attack: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M14.5 4L20 9.5 9.5 20H4v-5.5L14.5 4z"/><path d="M12 6.5l5.5 5.5"/><path d="M5 19l3.5-3.5"/></svg>',
  jump: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 19V5"/><path d="M6.5 10.5L12 5l5.5 5.5"/></svg>',
  wings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 12c3.2-5 7-6 10-1.8C15 6 18.8 7 22 12c-3.2 2-6.2 4.2-10 7.2C8.2 16.2 5.2 14 2 12z"/></svg>',
  swap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 8h12l-3-3"/><path d="M18 16H6l3 3"/></svg>',
  target: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
  potion: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 3h6M10 3v4l-4.5 7.5A4 4 0 0 0 9 20h6a4 4 0 0 0 3.5-5.5L14 7V3"/><path d="M7.5 14.5h9"/></svg>',
  interact: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M7 12V6a1.5 1.5 0 1 1 3 0v4.5M10 9V5a1.5 1.5 0 1 1 3 0v5M13 9.5V6a1.5 1.5 0 1 1 3 0v6.5a6.5 6.5 0 0 1-6.5 6.5H9a4.5 4.5 0 0 1-4.5-4.5V11a1.5 1.5 0 1 1 3 0"/></svg>'
};

export function findXmlTagNode(tree, tagName) {
  if (!tree) return null;
  if (String(tree.tag || '').toLowerCase() === String(tagName || '').toLowerCase()) return tree;
  for (const ch of (tree.children || [])) {
    const found = findXmlTagNode(ch, tagName);
    if (found) return found;
  }
  return null;
}

export class MobileSkillArcController {
  constructor(cryUi, options = {}) {
    this.cryUi = cryUi;
    this.activeBarPage = 0;
    this.longPressMs = Math.max(180, Number(options.longPressMs) || 300);
    this.arcRadius = Math.max(106, Number(options.arcRadius) || 116);
    this.mainSlotCount = Math.max(5, Math.min(5, Number(options.mainSlots) || 5));
    this.secondaryBarOffset = Number(options.secondaryBarOffset) || 1;
    this.maxChainSlots = Math.max(3, Math.min(6, Number(options.maxChainSlots) || 5));

    this.container = null;
    this.skillBtns = [];
    this.chainRowEl = null;
    this.additionalSlotEl = null;
    this.potionBtn = null;
    this.potionIconEl = null;
    this.potionCountEl = null;
    this.interactBtn = null;
    this.wingsBtn = null;
    this.pageTagEl = null;

    this._longPressState = null; // { slotIdx, mainEntry, additionalEntry, chains, stickyTimer, activePointerId, hoveredTarget }
    this._pressTimer = null;
    this._suppressNextClickSlot = -1;
    this._boundPotionItem = null;
    this._lastChainSig = '';
    this._onDocPointerDown = null;
  }

  updateArcRadius(newRadius) {
    const r = Math.max(88, Math.min(132, Math.round(Number(newRadius) || 114)));
    if (r === this.arcRadius && this.skillBtns.length > 0) return;
    this.arcRadius = r;
    const anglesDeg = [168, 194, 220, 246, 272];
    const centerR = 48;
    const centerB = 48;
    this.skillBtns.forEach((entry, idx) => {
      const btnEl = entry?.btn || entry;
      if (!btnEl?.style || idx >= anglesDeg.length) return;
      const rad = (anglesDeg[idx] * Math.PI) / 180;
      btnEl.style.right = `${Math.round(centerR - Math.cos(rad) * this.arcRadius - 23)}px`;
      btnEl.style.bottom = `${Math.round(centerB - Math.sin(rad) * this.arcRadius - 23)}px`;
    });
  }

  mount(parentEl, { onPulseKey = null } = {}) {
    this.destroy();
    this._onPulseKey = onPulseKey;

    const wrap = document.createElement('div');
    wrap.id = 'aion-mob-bottom-right';
    wrap.className = 'aion-mob-bottom-right';

    // Horizontal Chain Row directly ABOVE the semi-arc (shows live chain procs OR long-press additional slot's chains)
    const chainRow = document.createElement('div');
    chainRow.id = 'aion-mob-chain-row';
    chainRow.className = 'aion-mob-chain-row';
    chainRow.style.display = 'none';
    wrap.appendChild(chainRow);
    this.chainRowEl = chainRow;

    // Additional Skill Slot revealed when holding any of the 5 main arc slots
    const addSlot = document.createElement('button');
    addSlot.type = 'button';
    addSlot.id = 'aion-mob-additional-slot';
    addSlot.className = 'aion-mob-additional-slot';
    addSlot.style.display = 'none';
    addSlot.innerHTML = '<span class="aion-mob-skill-icon"></span><span class="aion-mob-skill-lbl"></span><span class="aion-mob-add-tag">SUB</span><span class="aion-mob-skill-cd" style="display:none"></span>';
    addSlot.addEventListener('click', (e) => {
      e.stopPropagation();
      this._activateAdditionalSkill();
    });
    wrap.appendChild(addSlot);
    this.additionalSlotEl = addSlot;

    // Ornate Primary Attack Button (bottom-right focal anchor)
    const attackBtn = document.createElement('button');
    attackBtn.type = 'button';
    attackBtn.id = 'aion-mob-btn-attack';
    attackBtn.className = 'aion-mob-attack-btn';
    attackBtn.title = 'Atacar';
    attackBtn.innerHTML = `<span class="aion-mob-attack-inner">${ARC_SVGS.attack}</span>`;
    attackBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      globalThis.window?.aionApp?.androidBridge?.vibrate?.(18);
      this.cryUi?.triggerQuickbarSlot?.(this.activeBarPage, 0);
    });
    wrap.appendChild(attackBtn);

    // 5 Main Skill Slots in a curved semi-arc (7 o'clock -> 1:30 o'clock around Primary Attack)
    // Mathematically verified zero-overlap against Attack (R:14..82, B:14..82), Jump (R:90..132), Swap (R:194..236), Wings (B:90..132)
    const anglesDeg = [168, 194, 220, 246, 272];
    const centerR = 48;
    const centerB = 48;
    this.skillBtns = [];

    anglesDeg.forEach((deg, idx) => {
      const slotIdx = idx + 1; // Quickbar slots 1..5
      const rad = (deg * Math.PI) / 180;
      const dx = Math.cos(rad) * this.arcRadius; // negative = left of attack
      const dy = Math.sin(rad) * this.arcRadius; // negative = above attack
      const rightPx = Math.round(centerR - dx - 23);
      const bottomPx = Math.round(centerB - dy - 23);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'aion-mob-skill-btn aion-mob-skill-arc-slot';
      btn.dataset.mobSlot = String(slotIdx);
      btn.style.right = `${rightPx}px`;
      btn.style.bottom = `${bottomPx}px`;

      const icon = document.createElement('span');
      icon.className = 'aion-mob-skill-icon';
      const lbl = document.createElement('span');
      lbl.className = 'aion-mob-skill-lbl';
      lbl.textContent = String(slotIdx);
      const pill = document.createElement('span');
      pill.className = 'aion-mob-chain-pill';
      pill.style.display = 'none';
      const subDot = document.createElement('span');
      subDot.className = 'aion-mob-sub-dot';
      subDot.style.display = 'none';
      const cd = document.createElement('span');
      cd.className = 'aion-mob-skill-cd';
      cd.style.display = 'none';

      btn.appendChild(icon);
      btn.appendChild(lbl);
      btn.appendChild(pill);
      btn.appendChild(subDot);
      btn.appendChild(cd);

      const rec = { slotIdx, angleDeg: deg, rightPx, bottomPx, btn, icon, lbl, pill, subDot, cd };
      this._bindMainSlotTouch(rec);
      wrap.appendChild(btn);
      this.skillBtns.push(rec);
    });

    // Secondary Tactical Controls (all >= 44px hit targets)
    const makeAction = (id, cls, html, title, onClick) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = id;
      b.className = `aion-mob-action-btn ${cls}`;
      b.title = title;
      b.innerHTML = html;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        globalThis.window?.aionApp?.androidBridge?.vibrate?.(12);
        onClick(b);
      });
      wrap.appendChild(b);
      return b;
    };

    makeAction('aion-mob-btn-jump', 'aion-mob-pos-jump', ARC_SVGS.jump, 'Pular', () => {
      this._onPulseKey?.('Space', 120);
    });
    const swapBtn = makeAction(
      'aion-mob-btn-swap',
      'aion-mob-pos-swap',
      `${ARC_SVGS.swap}<span class="aion-mob-page-tag">1</span>`,
      'Trocar Barra de Habilidades',
      () => {
        this.dismissLongPress();
        this.activeBarPage = (this.activeBarPage + 1) % 3;
        if (this.pageTagEl) this.pageTagEl.textContent = String(this.activeBarPage + 1);
        this.syncQuickbar();
      }
    );
    this.pageTagEl = swapBtn.querySelector?.('.aion-mob-page-tag') || null;

    this.wingsBtn = makeAction('aion-mob-btn-wings', 'aion-mob-pos-wings', ARC_SVGS.wings, 'Voar / Planar', () => {
      this.cryUi?.scene?.toggleFlightMode?.();
    });

    makeAction('aion-mob-btn-target', 'aion-mob-pos-target', ARC_SVGS.target, 'Próximo Alvo', () => {
      this.cryUi?.onNextTargetRequested?.();
    });

    // Quick Potion slot (bottom-left of arc) connected to real inventory recovery potion
    const potionBtn = makeAction(
      'aion-mob-btn-potion',
      'aion-mob-pos-potion',
      `<span class="aion-mob-potion-icon">${ARC_SVGS.potion}</span><span class="aion-mob-potion-count"></span>`,
      'Poção Rápida',
      () => this._useBoundPotion()
    );
    this.potionBtn = potionBtn;
    this.potionIconEl = potionBtn.querySelector?.('.aion-mob-potion-icon') || null;
    this.potionCountEl = potionBtn.querySelector?.('.aion-mob-potion-count') || null;

    // Context Interact Button (shown when targeting NPC, corpse or gatherable)
    this.interactBtn = makeAction(
      'aion-mob-btn-interact',
      'aion-mob-pos-interact',
      `${ARC_SVGS.interact}<span class="aion-mob-interact-lbl">Interagir</span>`,
      'Interagir com Alvo',
      () => {
        const tgt = this.cryUi?.protocol?.selectedTarget || (this.cryUi?.scene?.selectedTargetObjectId ? { objectId: this.cryUi.scene.selectedTargetObjectId } : null);
        if (tgt) this.cryUi?._interactWithTarget?.(tgt);
      }
    );
    this.interactBtn.style.display = 'none';

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      this._onDocPointerDown = (ev) => {
        if (!this._longPressState) return;
        const t = ev?.target;
        if (t && wrap.contains?.(t)) return;
        this.dismissLongPress();
      };
      document.addEventListener('pointerdown', this._onDocPointerDown, { passive: true });
    }

    parentEl.appendChild(wrap);
    this.container = wrap;
    this.syncQuickbar();
    return wrap;
  }

  _bindMainSlotTouch(rec) {
    const { btn, slotIdx } = rec;
    let downX = 0;
    let downY = 0;
    let activePtrId = null;

    const clearPressTimer = () => {
      if (this._pressTimer) {
        clearTimeout(this._pressTimer);
        this._pressTimer = null;
      }
    };

    const onPointerDown = (e) => {
      e.stopPropagation?.();
      clearPressTimer();
      downX = Number(e.clientX) || 0;
      downY = Number(e.clientY) || 0;
      activePtrId = e.pointerId ?? 0;
      btn.classList?.add?.('pressing');

      this._pressTimer = setTimeout(() => {
        this._pressTimer = null;
        this._suppressNextClickSlot = slotIdx;
        this.openLongPressForSlot(slotIdx, activePtrId);
      }, this.longPressMs);
      if (this._pressTimer?.unref) this._pressTimer.unref();
    };

    const onPointerMove = (e) => {
      if (activePtrId === null || (e.pointerId ?? 0) !== activePtrId) return;
      const cx = Number(e.clientX) || 0;
      const cy = Number(e.clientY) || 0;
      if (this._pressTimer && Math.hypot(cx - downX, cy - downY) > 26) {
        clearPressTimer();
      }
      if (this._longPressState && this._longPressState.slotIdx === slotIdx) {
        this._updateSlideHover(cx, cy);
      }
    };

    const onPointerUp = (e) => {
      btn.classList?.remove?.('pressing');
      const hadTimer = Boolean(this._pressTimer);
      clearPressTimer();
      const isLongOpen = Boolean(this._longPressState && this._longPressState.slotIdx === slotIdx);
      if (isLongOpen) {
        const hovered = this._longPressState.hoveredTarget;
        if (hovered) {
          this._executeLongPressTarget(hovered);
          this.dismissLongPress();
        } else {
          // Released on the main slot after long-press opened: keep Additional + Chain Row sticky for tap cast
          this._scheduleStickyDismiss();
        }
      } else if (hadTimer && e?.type === 'pointerup') {
        // Quick tap handled via click or direct trigger
        this._suppressNextClickSlot = -1;
      }
      activePtrId = null;
    };

    btn.addEventListener('pointerdown', onPointerDown);
    btn.addEventListener('pointermove', onPointerMove);
    btn.addEventListener('pointerup', onPointerUp);
    btn.addEventListener('pointercancel', () => {
      btn.classList?.remove?.('pressing');
      clearPressTimer();
      activePtrId = null;
    });
    btn.addEventListener('click', (e) => {
      e.stopPropagation?.();
      if (this._suppressNextClickSlot === slotIdx) {
        this._suppressNextClickSlot = -1;
        return;
      }
      this.dismissLongPress();
      globalThis.window?.aionApp?.androidBridge?.vibrate?.(14);
      this._triggerMainSlotOrActiveProc(slotIdx);
    });
  }

  _triggerMainSlotOrActiveProc(slotIdx) {
    const bar = this.cryUi?._quickbars?.[this.activeBarPage] || [];
    const entry = bar[slotIdx] || null;
    if (!entry) return false;
    // If this skill's chain just procced, tapping casts the chain proc directly; otherwise casts the slot
    const procs = this.cryUi?._activeChainProcs || [];
    const procIdx = entry.skillId ? procs.findIndex((p) => Number(p.skillId) === Number(entry.skillId)) : -1;
    if (procIdx >= 0 && typeof this.cryUi?.triggerChainProc === 'function') {
      return this.cryUi.triggerChainProc(procIdx);
    }
    return this.cryUi?.triggerQuickbarSlot?.(this.activeBarPage, slotIdx) ?? false;
  }

  resolveAdditionalSkill(slotIdx) {
    const bars = this.cryUi?._quickbars;
    if (!Array.isArray(bars)) return null;
    const secBar = (this.activeBarPage + this.secondaryBarOffset) % Math.max(1, Math.min(3, bars.length));
    const direct = bars[secBar]?.[slotIdx] || null;
    if (direct) return { barIdx: secBar, slotIdx, entry: direct };
    // Secondary fallback: slots 6..10 on active bar so characters with <=12 skills still get a real additional skill!
    const overflowSlot = slotIdx + 5;
    const overflow = bars[this.activeBarPage]?.[overflowSlot] || null;
    if (overflow) return { barIdx: this.activeBarPage, slotIdx: overflowSlot, entry: overflow };
    return null;
  }

  resolveChainsForSkill(entry, fallbackMainEntry = null) {
    const results = [];
    const seen = new Set();
    const classId = Number(this.cryUi?.protocol?.selectedChar?.classId || 0);
    const excludeSid = Number(entry?.skillId || 0);
    const pushChain = (ch, isLiveProc = false, procIdx = -1) => {
      const sid = Number(ch?.skillId || 0);
      if (!sid || sid === excludeSid || seen.has(sid)) return;
      seen.add(sid);
      const tpl = this.cryUi?.wasm?.lookupSkillById?.(sid) || null;
      const rawName = (tpl?.desc && this.cryUi?.wasm?.lookupString?.(tpl.desc)) || ch.name || ch.label || tpl?.name || `Skill #${sid}`;
      const cleanName = (this.cryUi?._cleanDisplayText?.(rawName) || rawName).replace(/\s+(?:eu|i)$/i, ' I');
      results.push({
        skillId: sid,
        level: Number(ch.reqLevel || ch.level || 1),
        name: cleanName,
        iconName: ch.iconName || tpl?.iconName || '',
        chainCategory: ch.chainCategory || tpl?.chainCategory || '',
        isLiveProc,
        procIdx
      });
    };

    // 1. Query real Aion C++ chain graph using both CryEngine chainCategory AND internal XML skill name
    const querySources = [entry, fallbackMainEntry].filter(Boolean);
    if (typeof this.cryUi?.wasm?.chainQueryNext === 'function') {
      const visitedCats = new Set();
      for (const src of querySources) {
        if (results.length >= this.maxChainSlots) break;
        const srcTpl = src.skillId ? (this.cryUi?.wasm?.lookupSkillById?.(src.skillId) || null) : null;
        let frontier = [
          src.chainCategory || '',
          srcTpl?.chainCategory || '',
          srcTpl?.name || '',
          src.name || ''
        ].filter(Boolean);
        for (let depth = 0; depth < 3 && results.length < this.maxChainSlots && frontier.length > 0; depth++) {
          const nextFrontier = [];
          for (const cat of frontier) {
            const cleanCat = String(cat || '').trim();
            if (!cleanCat || visitedCats.has(cleanCat)) continue;
            visitedCats.add(cleanCat);
            const nextList = this.cryUi.wasm.chainQueryNext(cleanCat, classId, 0) || [];
            for (const ch of nextList) {
              pushChain(ch, false, -1);
              const chTpl = ch.skillId ? (this.cryUi?.wasm?.lookupSkillById?.(ch.skillId) || null) : null;
              const nextCat = ch.chainCategory || chTpl?.chainCategory || chTpl?.name || ch.name || '';
              if (nextCat && !visitedCats.has(nextCat)) nextFrontier.push(nextCat);
              if (results.length >= this.maxChainSlots) break;
            }
          }
          frontier = nextFrontier;
        }
      }
    }

    // 2. Merge active live combat chain procs from SM_CASTSPELL_RESULT
    const procs = this.cryUi?._activeChainProcs || [];
    procs.forEach((p, idx) => {
      if (results.length < this.maxChainSlots) pushChain(p, true, idx);
    });

    // 3. When a low-level character's additional skill has no static C++ chain edges yet,
    // surface the character's real server-learned follow-up skills from the secondary quickbar
    // in the horizontal row above the semi-arc so long-press combo access is always actionable.
    if (results.length === 0 && Array.isArray(this.cryUi?._quickbars)) {
      const bars = this.cryUi._quickbars;
      const secBar = (this.activeBarPage + this.secondaryBarOffset) % Math.max(1, Math.min(3, bars.length));
      const altBar = (this.activeBarPage + 2) % Math.max(1, Math.min(3, bars.length));
      for (const bIdx of [secBar, altBar]) {
        const row = bars[bIdx] || [];
        for (let si = 0; si < row.length && results.length < this.maxChainSlots; si++) {
          const cand = row[si];
          if (cand?.type === 'skill' && cand.skillId && cand.skillId !== excludeSid && cand.skillId !== Number(fallbackMainEntry?.skillId || 0)) {
            pushChain(cand, false, -1);
          }
        }
      }
    }
    return results;
  }

  openLongPressForSlot(slotIdx, pointerId = null) {
    const rec = this.skillBtns.find((s) => s.slotIdx === slotIdx);
    if (!rec) return null;
    this.dismissLongPress();

    const mainEntry = this.cryUi?._quickbars?.[this.activeBarPage]?.[slotIdx] || null;
    const addInfo = this.resolveAdditionalSkill(slotIdx);
    const chains = this.resolveChainsForSkill(addInfo?.entry || null, mainEntry);

    rec.btn.classList?.add?.('long-press-open');
    globalThis.window?.aionApp?.androidBridge?.vibrate?.(22);

    this._longPressState = {
      slotIdx,
      mainEntry,
      additionalInfo: addInfo,
      chains,
      pointerId,
      hoveredTarget: null,
      stickyTimer: null
    };

    // Position & populate the Additional Skill Slot radially outward from the held main arc slot
    if (this.additionalSlotEl) {
      const rad = (rec.angleDeg * Math.PI) / 180;
      const outR = this.arcRadius + 54;
      const addRight = Math.round(48 - Math.cos(rad) * outR - 23);
      const addBottom = Math.round(48 - Math.sin(rad) * outR - 23);
      this.additionalSlotEl.style.right = `${addRight}px`;
      this.additionalSlotEl.style.bottom = `${addBottom}px`;
      this.additionalSlotEl.style.display = 'flex';
      this.additionalSlotEl.classList?.toggle?.('has-skill', Boolean(addInfo?.entry));
      this._renderSlotVisual(
        this.additionalSlotEl.querySelector?.('.aion-mob-skill-icon'),
        this.additionalSlotEl.querySelector?.('.aion-mob-skill-lbl'),
        this.additionalSlotEl.querySelector?.('.aion-mob-skill-cd'),
        addInfo?.entry || null,
        '+'
      );
      this.additionalSlotEl.title = addInfo?.entry?.label || 'Slot Adicional';
    }

    this._renderChainRow(chains, {
      mode: 'longpress',
      sourceLabel: addInfo?.entry?.label || mainEntry?.label || ''
    });

    return this._longPressState;
  }

  _renderChainRow(chains = [], { mode = 'proc', sourceLabel = '' } = {}) {
    if (!this.chainRowEl) return;
    const list = Array.isArray(chains) ? chains.slice(0, this.maxChainSlots) : [];
    const sig = `${mode}:${sourceLabel}:${list.map((c) => `${c.skillId}:${c.isLiveProc ? 1 : 0}`).join(',')}`;
    if (sig === this._lastChainSig && this.chainRowEl.style.display !== 'none') {
      return;
    }
    this._lastChainSig = sig;
    this.chainRowEl.innerHTML = '';

    if (list.length === 0) {
      this.chainRowEl.style.display = 'none';
      return;
    }

    this.chainRowEl.dataset.mode = mode;
    this.chainRowEl.style.display = 'flex';
    list.forEach((ch, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `aion-mob-chain-slot${ch.isLiveProc ? ' is-proc' : ''}`;
      btn.dataset.chainIdx = String(idx);
      btn.dataset.skillId = String(ch.skillId);
      btn.title = ch.name;

      const icon = document.createElement('span');
      icon.className = 'aion-mob-skill-icon';
      const lbl = document.createElement('span');
      lbl.className = 'aion-mob-chain-lbl';
      lbl.textContent = (ch.name || '').slice(0, 8);
      const cd = document.createElement('span');
      cd.className = 'aion-mob-skill-cd';
      cd.style.display = 'none';

      btn.appendChild(icon);
      btn.appendChild(lbl);
      btn.appendChild(cd);
      this._renderSlotVisual(icon, lbl, cd, { skillId: ch.skillId, iconName: ch.iconName, shortLabel: ch.name.slice(0, 6), label: ch.name }, ch.name.slice(0, 5));

      btn.addEventListener('click', (e) => {
        e.stopPropagation?.();
        this._castChainEntry(ch);
        this.dismissLongPress();
      });
      this.chainRowEl.appendChild(btn);
    });
  }

  _updateSlideHover(clientX, clientY) {
    if (!this._longPressState) return;
    let hit = null;
    const checkRect = (el, targetSpec) => {
      if (!el || el.style.display === 'none' || typeof el.getBoundingClientRect !== 'function') return false;
      const r = el.getBoundingClientRect();
      const inside = clientX >= r.left - 6 && clientX <= r.right + 6 && clientY >= r.top - 6 && clientY <= r.bottom + 6;
      el.classList?.toggle?.('slide-hover', inside);
      if (inside) hit = targetSpec;
      return inside;
    };

    checkRect(this.additionalSlotEl, { kind: 'additional' });
    const chainBtns = this.chainRowEl?.children || [];
    for (let i = 0; i < chainBtns.length; i++) {
      checkRect(chainBtns[i], { kind: 'chain', index: i });
    }
    this._longPressState.hoveredTarget = hit;
  }

  _executeLongPressTarget(target) {
    if (!target || !this._longPressState) return false;
    if (target.kind === 'additional') {
      return this._activateAdditionalSkill();
    }
    if (target.kind === 'chain') {
      const ch = this._longPressState.chains?.[target.index];
      if (ch) return this._castChainEntry(ch);
    }
    return false;
  }

  _activateAdditionalSkill() {
    const addInfo = this._longPressState?.additionalInfo;
    if (!addInfo) return false;
    globalThis.window?.aionApp?.androidBridge?.vibrate?.(16);
    const ok = this.cryUi?.triggerQuickbarSlot?.(addInfo.barIdx, addInfo.slotIdx) ?? false;
    this.dismissLongPress();
    return ok;
  }

  _castChainEntry(ch) {
    if (!ch) return false;
    globalThis.window?.aionApp?.androidBridge?.vibrate?.(16);
    if (ch.isLiveProc && ch.procIdx >= 0 && typeof this.cryUi?.triggerChainProc === 'function') {
      return this.cryUi.triggerChainProc(ch.procIdx);
    }
    const tgtId = Number(this.cryUi?.protocol?.selectedTarget?.objectId || this.cryUi?.scene?.selectedTargetObjectId || 0);
    const selfId = Number(this.cryUi?.protocol?.selectedChar?.objectId || this.cryUi?.scene?.localPlayerObjectId || 0);
    return this.cryUi?.protocol?.sendCastSpell?.({
      spellId: ch.skillId,
      level: ch.level || 1,
      targetType: 0,
      targetObjectId: tgtId || selfId
    }) ?? false;
  }

  _scheduleStickyDismiss() {
    if (!this._longPressState) return;
    if (this._longPressState.stickyTimer) clearTimeout(this._longPressState.stickyTimer);
    this._longPressState.stickyTimer = setTimeout(() => {
      this.dismissLongPress();
    }, 4500);
    if (this._longPressState.stickyTimer?.unref) this._longPressState.stickyTimer.unref();
  }

  dismissLongPress() {
    if (this._longPressState?.stickyTimer) {
      clearTimeout(this._longPressState.stickyTimer);
    }
    for (const s of this.skillBtns) {
      s.btn.classList?.remove?.('long-press-open');
      s.btn.classList?.remove?.('pressing');
    }
    this._longPressState = null;
    if (this.additionalSlotEl) {
      this.additionalSlotEl.style.display = 'none';
      this.additionalSlotEl.classList?.remove?.('slide-hover');
    }
    this._lastChainSig = '';
    this._syncLiveProcRow();
  }

  _syncLiveProcRow() {
    if (this._longPressState) return;
    const procs = this.cryUi?._activeChainProcs || [];
    if (procs.length === 0) {
      if (this.chainRowEl) {
        this.chainRowEl.style.display = 'none';
        this.chainRowEl.innerHTML = '';
      }
      this._lastChainSig = '';
      return;
    }
    const mapped = procs.slice(0, this.maxChainSlots).map((ch, idx) => {
      const tpl = this.cryUi?.wasm?.lookupSkillById?.(ch.skillId) || null;
      const rawName = (tpl?.desc && this.cryUi?.wasm?.lookupString?.(tpl.desc)) || ch.name || tpl?.name || `Chain #${ch.skillId}`;
      return {
        skillId: Number(ch.skillId),
        level: Number(ch.reqLevel || 1),
        name: this.cryUi?._cleanDisplayText?.(rawName) || rawName,
        iconName: ch.iconName || tpl?.iconName || '',
        isLiveProc: true,
        procIdx: idx
      };
    });
    this._renderChainRow(mapped, { mode: 'proc' });
  }

  _renderSlotVisual(iconEl, lblEl, cdEl, entry, emptyText = '') {
    if (!iconEl || !lblEl) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!entry) {
      iconEl.style.backgroundImage = '';
      iconEl.dataset.icon = '';
      lblEl.style.display = '';
      lblEl.textContent = emptyText;
      if (cdEl) cdEl.style.display = 'none';
      return;
    }
    const iconNm = entry.iconName || '';
    if (iconNm && iconEl.dataset.icon !== iconNm && typeof this.cryUi?.resolveIconDataUrlAsync === 'function') {
      iconEl.dataset.icon = iconNm;
      this.cryUi.resolveIconDataUrlAsync(iconNm).then((url) => {
        if (url && iconEl.dataset.icon === iconNm) {
          iconEl.style.backgroundImage = `url("${url}")`;
          lblEl.style.display = 'none';
        }
      }).catch(() => {});
    }
    if (!iconEl.style.backgroundImage) {
      lblEl.style.display = '';
      lblEl.textContent = (entry.shortLabel || entry.label || '').slice(0, 5);
    }
    if (cdEl) {
      const cdInfo = entry.skillId ? this.cryUi?._skillCooldowns?.get?.(Number(entry.skillId)) : null;
      if (cdInfo && cdInfo.endMs > now) {
        const remMs = cdInfo.endMs - now;
        const totalMs = Math.max(1000, cdInfo.totalMs || 5000);
        const deg = Math.round(Math.min(100, Math.max(0, (remMs / totalMs) * 100)) * 3.6);
        cdEl.style.display = 'flex';
        cdEl.style.background = `conic-gradient(rgba(4, 10, 20, 0.80) ${deg}deg, rgba(4, 10, 20, 0.08) ${deg}deg)`;
        cdEl.textContent = remMs >= 1000 ? String(Math.ceil(remMs / 1000)) : (remMs / 1000).toFixed(1);
      } else {
        cdEl.style.display = 'none';
      }
    }
  }

  syncQuickbar() {
    if (!this.container || !this.cryUi?._quickbars) return;
    const bar = this.cryUi._quickbars[this.activeBarPage] || [];
    const chainSkillIds = new Set((this.cryUi._activeChainProcs || []).map((c) => Number(c.skillId)));
    const tgt = this.cryUi.protocol?.selectedTarget || null;
    const targetDist = this._computeTargetDist(tgt);

    for (const s of this.skillBtns) {
      const entry = bar[s.slotIdx] || null;
      s.btn.classList?.toggle?.('has-skill', Boolean(entry));
      s.btn.title = entry?.label || `Habilidade ${s.slotIdx}`;
      this._renderSlotVisual(s.icon, s.lbl, s.cd, entry, '');

      const hasSub = Boolean(this.resolveAdditionalSkill(s.slotIdx));
      if (s.subDot) s.subDot.style.display = hasSub ? 'block' : 'none';

      const isProc = Boolean(entry?.skillId && chainSkillIds.has(Number(entry.skillId)));
      const hasChain = Boolean(entry?.chainCategory);
      s.btn.classList?.toggle?.('active-proc', isProc);
      const outRange = Boolean(entry && Number.isFinite(targetDist) && Number(entry.range) > 0 && targetDist > Number(entry.range));
      s.btn.classList?.toggle?.('out-of-range', outRange);
      if (s.pill) {
        if (isProc) {
          s.pill.style.display = 'block';
          s.pill.textContent = 'CHAIN';
          s.pill.className = 'aion-mob-chain-pill is-proc';
        } else if (hasChain && entry) {
          s.pill.style.display = 'block';
          s.pill.textContent = 'C';
          s.pill.className = 'aion-mob-chain-pill';
        } else {
          s.pill.style.display = 'none';
        }
      }
    }

    this._syncLiveProcRow();
    this.syncInventoryPotion();
  }

  syncInventoryPotion() {
    if (!this.potionBtn) return;
    const rawMap = this.cryUi?.protocol?.inventoryItems;
    const inv = rawMap instanceof Map ? [...rawMap.values()] : (Array.isArray(this.cryUi?.protocol?.inventory) ? this.cryUi.protocol.inventory : []);
    const potion = inv.find((it) => {
      if (!it || Number(it.count || 0) <= 0) return false;
      const tid = Number(it.templateId || it.itemId || 0);
      if (!tid || tid === 182400001) return false;
      const tpl = this.cryUi?.wasm?.lookupItemById?.(tid) || null;
      const disp = (tpl?.desc && this.cryUi?.wasm?.lookupString?.(tpl.desc)) || tpl?.name || it.name || '';
      return /potion|elixir|serum|recovery|remedy|po[cç][aã]o|vida|hp/i.test(`${tpl?.name || ''} ${disp}`);
    }) || null;
    this._boundPotionItem = potion;
    if (this.potionCountEl) {
      this.potionCountEl.textContent = potion ? String(potion.count || 1) : '';
    }
    this.potionBtn.classList?.toggle?.('has-potion', Boolean(potion));
    if (potion && this.potionIconEl && typeof this.cryUi?.resolveIconDataUrlAsync === 'function') {
      const tid = Number(potion.templateId || potion.itemId || 0);
      const tpl = this.cryUi?.wasm?.lookupItemById?.(tid) || null;
      const iconNm = tpl?.iconName || '';
      if (iconNm && this.potionIconEl.dataset.icon !== iconNm) {
        this.potionIconEl.dataset.icon = iconNm;
        this.cryUi.resolveIconDataUrlAsync(iconNm).then((url) => {
          if (url && this.potionIconEl.dataset.icon === iconNm) {
            this.potionIconEl.innerHTML = '';
            this.potionIconEl.style.backgroundImage = `url("${url}")`;
          }
        }).catch(() => {});
      }
    }
  }

  _useBoundPotion() {
    const it = this._boundPotionItem;
    if (!it) {
      this.cryUi?.toggleInventoryWindow?.();
      return false;
    }
    return this.cryUi?.protocol?.sendUseItem?.(it.objectId || it.itemObjId || it.templateId || it.itemId, 0, 0, 0) ?? false;
  }

  syncInteractState(target = null) {
    if (!this.interactBtn) return;
    const objId = Number(target?.objectId || 0);
    const selfId = Number(this.cryUi?.protocol?.selectedChar?.objectId || this.cryUi?.scene?.localPlayerObjectId || 0);
    if (!objId || objId === selfId) {
      this.interactBtn.style.display = 'none';
      return;
    }
    const isDead = target?.hpPercent !== undefined && Number(target.hpPercent) <= 0;
    const lblEl = this.interactBtn.querySelector?.('.aion-mob-interact-lbl');
    if (lblEl) {
      lblEl.textContent = isDead ? 'Saquear' : (target?.isNpc !== false ? 'Conversar' : 'Interagir');
    }
    this.interactBtn.style.display = 'flex';
  }

  syncFlightState(flyState = null) {
    if (!this.wingsBtn) return;
    const flying = Boolean(flyState?.isFlying || this.cryUi?.scene?.isFlying);
    this.wingsBtn.classList?.toggle?.('is-flying', flying);
  }

  _computeTargetDist(tgt) {
    if (!tgt || !this.cryUi?.scene?.charPos) return NaN;
    const tid = Number(tgt.objectId || 0);
    const selfId = Number(this.cryUi?.protocol?.selectedChar?.objectId || this.cryUi?.scene?.localPlayerObjectId || 0);
    if (!tid || tid === selfId) return 0;
    const snap = this.cryUi.scene._remoteSnapshotState?.get?.(tid);
    const tx = snap ? snap.wx : (Number(tgt.x) || 0);
    const tz = snap ? snap.wz : -(Number(tgt.y) || 0);
    return Math.hypot(tx - this.cryUi.scene.charPos[0], tz - this.cryUi.scene.charPos[2]);
  }

  destroy() {
    if (this._pressTimer) {
      clearTimeout(this._pressTimer);
      this._pressTimer = null;
    }
    this.dismissLongPress();
    if (this._onDocPointerDown && typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('pointerdown', this._onDocPointerDown);
      this._onDocPointerDown = null;
    }
    if (this.container) {
      this.container.remove?.();
      this.container = null;
    }
    this.skillBtns = [];
    this.chainRowEl = null;
    this.additionalSlotEl = null;
    this.potionBtn = null;
    this.interactBtn = null;
    this.wingsBtn = null;
  }
}

export default MobileSkillArcController;
