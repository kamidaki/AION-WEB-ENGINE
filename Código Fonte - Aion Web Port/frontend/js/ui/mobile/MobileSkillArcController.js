// frontend/js/ui/mobile/MobileSkillArcController.js
// Touch-First Asian Aion Classic Mobile Combat Cluster:
// - Ornate Primary Attack button + 5 Main Skill Slots in a curved semi-arc (7 o'clock -> 1:30 o'clock)
// - Real Aion Chains (wasm.chainQueryNext + SM_CASTSPELL_RESULT active chain procs)
// - Long-Press (~300ms) on any main slot reveals its Additional Skill Slot AND displays that
//   additional slot's chains in a horizontal row directly above the semi-arc (slide-release OR tap-cast)
// - Jump, Bar Swap, Wings/Flight, Quick Potion (live inventory stack), Target Lock & Context Interact.

import { hydrateMobileGameIcon } from './MobileHudEditController.js';

export function isExcludedFromMainMobileArc(entry) {
  if (!entry) return true;
  if (entry.type === 'item' || entry.type === 'rest' || entry.type === 'loot') return true;
  const hay = `${entry.iconName || ''} ${entry.label || ''} ${entry.shortLabel || ''} ${entry.skillName || ''}`.toLowerCase();
  if (/cbt_returnhome|returnhome/.test(hay)) return true;
  if (/^(?:co_p_)?return$|^retornar$|^retorno$|^recall$/.test(String(entry.label || '').trim().toLowerCase())
    || /^(?:co_p_)?return$|^recall$/.test(String(entry.skillName || '').trim().toLowerCase())) return true;
  if (/potion|elixir|serum|scroll|food|drink|bandage|remedy|recovery_crystal|po[cç][aã]o|pergaminho/.test(hay)) return true;
  return false;
}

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

    // Ornate Primary Attack Button (bottom-right focal anchor — real game .dds icon)
    const attackBtn = document.createElement('button');
    attackBtn.type = 'button';
    attackBtn.id = 'aion-mob-btn-attack';
    attackBtn.className = 'aion-mob-attack-btn';
    attackBtn.title = 'Atacar';
    const atkInner = document.createElement('span');
    atkInner.className = 'aion-mob-attack-inner aion-mob-dds-icon';
    hydrateMobileGameIcon(this.cryUi, atkInner, 'attack');
    attackBtn.appendChild(atkInner);
    attackBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.cryUi?._mobileHud?.editCtrl?.isEditing) return;
      globalThis.window?.aionApp?.androidBridge?.vibrate?.(18);
      const prevPage = this.cryUi?._quickbarPage;
      try {
        if (this.cryUi) this.cryUi._quickbarPage = 1;
        this.cryUi?.triggerQuickbarSlot?.(0, 0);
      } finally {
        if (this.cryUi) this.cryUi._quickbarPage = prevPage;
      }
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

    // Secondary Tactical Controls hydrated strictly with real Aion client .dds icons
    const makeAction = (id, cls, iconKey, title, onClick) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = id;
      b.className = `aion-mob-action-btn ${cls}`;
      b.title = title;
      const ico = document.createElement('span');
      ico.className = 'aion-mob-dds-icon';
      hydrateMobileGameIcon(this.cryUi, ico, iconKey);
      b.appendChild(ico);
      b._icoEl = ico;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.cryUi?._mobileHud?.editCtrl?.isEditing) return;
        globalThis.window?.aionApp?.androidBridge?.vibrate?.(12);
        onClick(b);
      });
      wrap.appendChild(b);
      return b;
    };

    makeAction('aion-mob-btn-jump', 'aion-mob-pos-jump', 'jump', 'Pular', () => {
      this._onPulseKey?.('Space', 120);
    });
    const swapBtn = makeAction('aion-mob-btn-swap', 'aion-mob-pos-swap', 'swap', 'Trocar Barra de Habilidades', () => {
      this.dismissLongPress();
      this.activeBarPage = (this.activeBarPage + 1) % 3;
      if (this.pageTagEl) this.pageTagEl.textContent = String(this.activeBarPage + 1);
      this.syncQuickbar();
    });
    const pageTag = document.createElement('span');
    pageTag.className = 'aion-mob-page-tag';
    pageTag.textContent = '1';
    swapBtn.appendChild(pageTag);
    this.pageTagEl = pageTag;

    this.wingsBtn = makeAction('aion-mob-btn-wings', 'aion-mob-pos-wings', 'wings', 'Voar / Planar', () => {
      const sc = this.cryUi?.scene;
      if (!sc) return;
      const evalFly = this.cryUi?.refreshFlyGaugeHud?.();
      if (!sc._flyMode && evalFly && evalFly.canFly === false) return;
      sc.toggleFlightMode?.();
    });

    makeAction('aion-mob-btn-target', 'aion-mob-pos-target', 'target', 'Próximo Alvo', () => {
      this.cryUi?.onNextTargetRequested?.();
    });

    // Vertical middle slot (between Target & Swap): strictly bound to the Return skill (real cbt_returnhome1.dds)
    const returnBtn = makeAction('aion-mob-btn-potion', 'aion-mob-pos-potion', 'returnHome', 'Retornar (Obelisco)', () => {
      this._castReturnSkill();
    });
    returnBtn.dataset.mobRole = 'return';
    returnBtn._icoEl.classList.add('aion-mob-potion-icon');
    const returnCd = document.createElement('span');
    returnCd.className = 'aion-mob-skill-cd';
    returnCd.style.display = 'none';
    const legacyCnt = document.createElement('span');
    legacyCnt.className = 'aion-mob-potion-count';
    returnBtn.appendChild(returnCd);
    returnBtn.appendChild(legacyCnt);
    this.potionBtn = returnBtn;
    this.potionIconEl = returnBtn._icoEl;
    this.potionCountEl = legacyCnt;
    this.returnCdEl = returnCd;

    // Context Interact Button (shown when targeting NPC, corpse or gatherable)
    this.interactBtn = makeAction('aion-mob-btn-interact', 'aion-mob-pos-interact', 'interact', 'Interagir com Alvo', () => {
      const tgt = this.cryUi?.protocol?.selectedTarget || (this.cryUi?.scene?.selectedTargetObjectId ? { objectId: this.cryUi.scene.selectedTargetObjectId } : null);
      if (tgt) this.cryUi?._interactWithTarget?.(tgt);
    });
    const intLbl = document.createElement('span');
    intLbl.className = 'aion-mob-interact-lbl';
    intLbl.textContent = 'Interagir';
    this.interactBtn.appendChild(intLbl);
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

  _resolveCombatArcEntries() {
    const qbs = this.cryUi?._quickbars;
    if (!Array.isArray(qbs)) return [];
    const baseRow = Math.max(0, Number(this.activeBarPage) || 0);
    const row = qbs[baseRow] || [];
    const out = [];
    for (let si = 1; si < row.length && out.length < this.mainSlotCount; si++) {
      const entry = row[si];
      if (entry && !isExcludedFromMainMobileArc(entry)) {
        out.push({ bankIdx: baseRow, slotIdx: si, entry });
      }
    }
    return out;
  }

  _triggerMainSlotOrActiveProc(slotIdx) {
    if (this.cryUi?._mobileHud?.editCtrl?.isEditing) return false;
    const rec = this.skillBtns.find((s) => s.slotIdx === slotIdx);
    const bound = rec?._boundRef || null;
    const entry = bound?.entry || null;
    if (!entry) return false;
    const procs = this.cryUi?._activeChainProcs || [];
    const procIdx = entry.skillId ? procs.findIndex((p) => Number(p.skillId) === Number(entry.skillId)) : -1;
    if (procIdx >= 0 && typeof this.cryUi?.triggerChainProc === 'function') {
      return this.cryUi.triggerChainProc(procIdx);
    }
    const prevPage = this.cryUi._quickbarPage;
    try {
      this.cryUi._quickbarPage = Math.floor(bound.bankIdx / 3) + 1;
      return this.cryUi?.triggerQuickbarSlot?.(bound.bankIdx % 3, bound.slotIdx) ?? false;
    } finally {
      this.cryUi._quickbarPage = prevPage;
    }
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
          if (cand?.type === 'skill' && cand.skillId && !isExcludedFromMainMobileArc(cand) && cand.skillId !== excludeSid && cand.skillId !== Number(fallbackMainEntry?.skillId || 0)) {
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

    const mainEntry = rec._boundRef?.entry || this.cryUi?._quickbars?.[this.activeBarPage]?.[slotIdx] || null;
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
    const prevPage = this.cryUi?._quickbarPage;
    let ok = false;
    try {
      if (this.cryUi) this.cryUi._quickbarPage = 1;
      ok = this.cryUi?.triggerQuickbarSlot?.(addInfo.barIdx, addInfo.slotIdx) ?? false;
    } finally {
      if (this.cryUi) this.cryUi._quickbarPage = prevPage;
    }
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
    const retryDue = iconNm && !iconEl.style.backgroundImage && iconEl.dataset.icon === iconNm && (Number(iconEl.dataset.iconRetryAt) || 0) > 0 && now >= Number(iconEl.dataset.iconRetryAt);
    if (iconEl.dataset.icon !== iconNm || retryDue) {
      iconEl.dataset.icon = iconNm;
      iconEl.dataset.iconRetryAt = '';
      iconEl.style.backgroundImage = '';
      if (iconNm && typeof this.cryUi?.resolveIconDataUrlAsync === 'function') {
        this.cryUi.resolveIconDataUrlAsync(iconNm).then((url) => {
          if (iconEl.dataset.icon !== iconNm) return;
          if (url) {
            iconEl.style.backgroundImage = `url("${url}")`;
            iconEl.dataset.iconRetryAt = '';
            lblEl.style.display = 'none';
          } else {
            iconEl.dataset.iconRetryAt = String((typeof performance !== 'undefined' ? performance.now() : Date.now()) + 3000);
          }
        }).catch(() => {
          if (iconEl.dataset.icon === iconNm) {
            iconEl.dataset.iconRetryAt = String((typeof performance !== 'undefined' ? performance.now() : Date.now()) + 3000);
          }
        });
      }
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

  _resolveReturnSkill() {
    const qbs = this.cryUi?._quickbars;
    if (Array.isArray(qbs)) {
      for (const row of qbs) {
        for (const e of (row || [])) {
          if (!e?.skillId) continue;
          const hay = `${e.iconName || ''} ${e.label || ''} ${e.skillName || ''}`.toLowerCase();
          if (/cbt_returnhome|returnhome/.test(hay)
            || /^(?:co_p_)?return$|^retornar$|^retorno$|^recall$/.test(String(e.label || '').trim().toLowerCase())
            || /^(?:co_p_)?return$|^recall$/.test(String(e.skillName || '').trim().toLowerCase())) {
            return { skillId: Number(e.skillId), level: Number(e.level || 1), iconName: e.iconName || 'cbt_returnhome1', label: e.label || 'Retornar' };
          }
        }
      }
    }
    const learned = this.cryUi?.protocol?.learnedSkills;
    if (learned instanceof Map) {
      for (const sk of learned.values()) {
        const sid = Number(sk?.skillId || 0);
        const tpl = sid ? this.cryUi?.wasm?.lookupSkillById?.(sid) : null;
        if (!tpl) continue;
        if (/cbt_returnhome|returnhome/i.test(tpl.iconName || '') || /^(?:co_p_)?return$/i.test(String(tpl.name || '').trim())) {
          return { skillId: sid, level: Number(sk.level || 1), iconName: tpl.iconName || 'cbt_returnhome1', label: 'Retornar' };
        }
      }
    }
    const isAsmo = Number(this.cryUi?.protocol?.selectedChar?.race || 0) === 1;
    return { skillId: isAsmo ? 244 : 243, level: 1, iconName: 'cbt_returnhome1', label: 'Retornar' };
  }

  _castReturnSkill() {
    const ret = this._resolveReturnSkill();
    const selfId = Number(this.cryUi?.protocol?.selectedChar?.objectId || this.cryUi?.scene?.localPlayerObjectId || 0);
    if (!ret?.skillId || selfId <= 0) return false;
    const cd = this.cryUi?._skillCooldowns?.get?.(Number(ret.skillId));
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (cd && cd.endMs > now) return false;
    return this.cryUi?.protocol?.sendCastSpell?.({
      spellId: ret.skillId,
      level: ret.level || 1,
      targetType: 0,
      targetObjectId: selfId
    }) ?? false;
  }

  syncQuickbar() {
    if (!this.container || !this.cryUi?._quickbars) return;
    const combatEntries = this._resolveCombatArcEntries();
    const chainSkillIds = new Set((this.cryUi._activeChainProcs || []).map((c) => Number(c.skillId)));
    const tgt = this.cryUi.protocol?.selectedTarget || null;
    const targetDist = this._computeTargetDist(tgt);

    this.skillBtns.forEach((s, idx) => {
      const bound = combatEntries[idx] || null;
      s._boundRef = bound;
      const entry = bound?.entry || null;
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
    });

    this._syncLiveProcRow();
    this.syncInventoryPotion();
  }

  syncInventoryPotion() {
    if (!this.potionBtn) return;
    const ret = this._resolveReturnSkill();
    this.potionBtn.title = ret.label || 'Retornar (Obelisco)';
    if (this.potionIconEl) hydrateMobileGameIcon(this.cryUi, this.potionIconEl, [ret.iconName || 'cbt_returnhome1', 'cbt_returnhome1']);
    if (this.returnCdEl) {
      const cd = this.cryUi?._skillCooldowns?.get?.(ret.skillId);
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (cd && cd.endMs > now) {
        const remSec = Math.ceil((cd.endMs - now) / 1000);
        this.returnCdEl.style.display = 'flex';
        this.returnCdEl.textContent = remSec >= 60 ? `${Math.ceil(remSec / 60)}m` : `${remSec}s`;
      } else {
        this.returnCdEl.style.display = 'none';
      }
    }
  }

  _useBoundPotion() {
    return this._castReturnSkill();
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
    this.potionIconEl = null;
    this.potionCountEl = null;
    this.returnCdEl = null;
    this.interactBtn = null;
    this.wingsBtn = null;
  }
}

export default MobileSkillArcController;
