// frontend/js/ui/XmlTooltipManager.js
// Centralized Aion Classic 5.0 Native Tooltip Manager (AAion0031 parity).
// Driven by XML tooltip_card tokens, supports rich Item/Skill tooltips, live Equipment Comparison,
// smart viewport clamping, and centralized VisualEffectsManager entrance hooks.

const RARITY_META = {
  junk:   { color: '#9a9a9a', pt: 'Sucata',    en: 'Junk' },
  common: { color: '#e6e6e6', pt: 'Comum',     en: 'Common' },
  rare:   { color: '#5cd678', pt: 'Raro',      en: 'Rare' },
  legend: { color: '#4ca8ff', pt: 'Lendário',  en: 'Fabled' },
  unique: { color: '#f5c044', pt: 'Único',     en: 'Eternal' },
  epic:   { color: '#ff8b3d', pt: 'Épico',     en: 'Mythic' },
  mythic: { color: '#c06eff', pt: 'Mítico',    en: 'Ultimate' }
};

export function inferItemRarity(item, tpl = null) {
  const raw = String(tpl?.quality || item?.quality || '').toLowerCase();
  if (raw.includes('mythic') || raw.includes('ultimate')) return 'mythic';
  if (raw.includes('epic') || raw.includes('heroic')) return 'epic';
  if (raw.includes('unique') || raw.includes('eternal')) return 'unique';
  if (raw.includes('legend') || raw.includes('fabled')) return 'legend';
  if (raw.includes('rare') || raw.includes('superior')) return 'rare';
  if (raw.includes('junk') || raw.includes('trash')) return 'junk';
  const ench = Number(item?.enchantLevel || 0);
  if (ench >= 12) return 'epic';
  if (ench >= 8) return 'unique';
  if (ench >= 4) return 'legend';
  return 'common';
}

export function computeTooltipPosition(anchorX, anchorY, tipW, tipH, viewportW, viewportH, margin = 10) {
  const vw = Math.max(320, Number(viewportW) || 1280);
  const vh = Math.max(240, Number(viewportH) || 720);
  const w = Math.min(vw - margin * 2, Math.max(120, Number(tipW) || 280));
  const h = Math.min(vh - margin * 2, Math.max(60, Number(tipH) || 160));
  let x = Number(anchorX) + 16;
  let y = Number(anchorY) + 14;
  if (x + w + margin > vw) x = Number(anchorX) - w - 14;
  if (y + h + margin > vh) y = vh - h - margin;
  x = Math.max(margin, Math.min(vw - w - margin, x));
  y = Math.max(margin, Math.min(vh - h - margin, y));
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}

export class XmlTooltipManager {
  constructor(cryUi) {
    this.cryUi = cryUi || null;
    this.containerEl = null;
    this.primaryEl = null;
    this.compareEl = null;
    this._visible = false;
    this._awaitPointerMove = false;
    this._suppressStartPos = null;
    this._onUnlockMove = null;
  }

  suppressUntilPointerMove() {
    this.hide();
    this._awaitPointerMove = true;
    this._suppressStartPos = null;
    if (typeof window === 'undefined' || this._onUnlockMove) return;
    this._onUnlockMove = (ev) => {
      const x = Number(ev?.clientX);
      const y = Number(ev?.clientY);
      if (!this._suppressStartPos) {
        this._suppressStartPos = { x, y };
        return;
      }
      if (Math.hypot(x - this._suppressStartPos.x, y - this._suppressStartPos.y) >= 4) {
        this._awaitPointerMove = false;
        this._suppressStartPos = null;
        window.removeEventListener('pointermove', this._onUnlockMove, true);
        this._onUnlockMove = null;
      }
    };
    window.addEventListener('pointermove', this._onUnlockMove, { capture: true, passive: true });
  }

  _ensureDom() {
    if (this.containerEl || typeof document === 'undefined') return this.containerEl;
    const wrap = document.createElement('div');
    wrap.id = 'cry-ui-xml-tooltip';
    wrap.className = 'cry-xml-tooltip-wrap';
    wrap.style.display = 'none';
    const uiFont = this.cryUi?.getUiFontStack?.();
    if (uiFont) wrap.style.fontFamily = uiFont;

    const primary = document.createElement('div');
    primary.className = 'cry-xml-tooltip-card';
    const compare = document.createElement('div');
    compare.className = 'cry-xml-tooltip-card cry-xml-tooltip-compare';
    compare.style.display = 'none';

    wrap.appendChild(primary);
    wrap.appendChild(compare);
    document.body.appendChild(wrap);
    this.containerEl = wrap;
    this.primaryEl = primary;
    this.compareEl = compare;
    return wrap;
  }

  _findEquippedComparisonItem(item, tpl) {
    const equipped = this.cryUi?.protocol?.equippedItems;
    if (!equipped) return null;
    const slotMask = Number(item?.allowedSlot1 || tpl?.slot || 0);
    if (!slotMask) return null;
    const iter = equipped instanceof Map ? equipped.values() : (Array.isArray(equipped) ? equipped : Object.values(equipped));
    for (const eq of iter) {
      if (!eq || eq.objectId === item.objectId) continue;
      const eqMask = Number(eq.equipmentSlot || eq.slot || eq.allowedSlot1 || 0);
      if (eqMask && (eqMask & slotMask)) return eq;
    }
    return null;
  }

  _extractStats(item, tpl) {
    const stats = [];
    const ench = Number(item?.enchantLevel || 0);
    const minD = Number(tpl?.minDamage || 0);
    const maxD = Number(tpl?.maxDamage || 0);
    if (maxD > 0) stats.push({ key: 'atk', label: 'Ataque', val: Math.round((minD + maxD) * 0.5 + ench * 3), text: `${minD + ench * 2} - ${maxD + ench * 4}` });
    const pDef = Number(tpl?.physicalDefend || 0);
    if (pDef > 0) stats.push({ key: 'pdef', label: 'Defesa Física', val: pDef + ench * 4, text: `${pDef + ench * 4}` });
    const mBoost = Number(tpl?.magicalSkillBoost || tpl?.magicBoost || 0);
    if (mBoost > 0) stats.push({ key: 'mb', label: 'Aumento Mágico', val: mBoost + ench * 8, text: `+${mBoost + ench * 8}` });
    const mRes = Number(tpl?.magicalResist || 0);
    if (mRes > 0) stats.push({ key: 'mr', label: 'Resist. Mágica', val: mRes + ench * 2, text: `${mRes + ench * 2}` });
    const crit = Number(tpl?.physicalCritical || 0);
    if (crit > 0) stats.push({ key: 'crit', label: 'Crítico', val: crit, text: `+${crit}` });
    const hp = Number(tpl?.maxHp || 0);
    if (hp > 0) stats.push({ key: 'hp', label: 'HP Máx.', val: hp, text: `+${hp}` });
    return stats;
  }

  _populateItemCard(cardEl, item, tpl, { isCompare = false, compareBaseStats = null } = {}) {
    const isPt = /^bra$/i.test(this.cryUi?.wasm?.clientConfig?.activeLanguage || 'bra');
    const rarity = inferItemRarity(item, tpl);
    const rMeta = RARITY_META[rarity] || RARITY_META.common;
    const dispName = this.cryUi?._resolveItemDisplayName?.(item.templateId, item.name) || item.name || `Item #${item.templateId}`;
    const ench = Number(item.enchantLevel || 0);
    const tradeable = item.soulBound ? false : (tpl?.canExchange !== false);

    cardEl.innerHTML = '';
    cardEl.dataset.rarity = rarity;

    if (isCompare) {
      const tag = document.createElement('div');
      tag.className = 'cry-tip-compare-banner';
      tag.textContent = isPt ? 'EQUIPADO ATUALMENTE' : 'CURRENTLY EQUIPPED';
      cardEl.appendChild(tag);
    }

    const head = document.createElement('div');
    head.className = 'cry-tip-header';
    const title = document.createElement('div');
    title.className = 'cry-tip-title';
    title.style.color = rMeta.color;
    title.textContent = `${ench > 0 ? `+${ench} ` : ''}${dispName}`;
    const sub = document.createElement('div');
    sub.className = 'cry-tip-subtitle';
    const kindLbl = tpl?.armorType || tpl?.weaponType || (Number(item.allowedSlot1) > 0 ? (isPt ? 'Equipamento' : 'Equipment') : (isPt ? 'Consumível / Material' : 'Consumable / Material'));
    sub.textContent = `${isPt ? rMeta.pt : rMeta.en}  ·  ${kindLbl}`;
    head.appendChild(title);
    head.appendChild(sub);
    cardEl.appendChild(head);

    const badges = document.createElement('div');
    badges.className = 'cry-tip-badges';
    const bTrade = document.createElement('span');
    bTrade.className = `cry-tip-badge ${tradeable ? 'tradeable' : 'bound'}`;
    bTrade.textContent = tradeable ? (isPt ? 'Negociável' : 'Tradeable') : (isPt ? 'Vinculado' : 'Soulbound');
    badges.appendChild(bTrade);
    if (Number(item.count || 1) > 1) {
      const bQty = document.createElement('span');
      bQty.className = 'cry-tip-badge qty';
      bQty.textContent = `x${item.count}`;
      badges.appendChild(bQty);
    }
    if (Number(tpl?.level || 0) > 1) {
      const bLv = document.createElement('span');
      bLv.className = 'cry-tip-badge level';
      bLv.textContent = `Lv.${tpl.level}`;
      badges.appendChild(bLv);
    }
    cardEl.appendChild(badges);

    const stats = this._extractStats(item, tpl);
    if (stats.length > 0) {
      const statList = document.createElement('div');
      statList.className = 'cry-tip-stats';
      const baseByKey = compareBaseStats ? new Map(compareBaseStats.map((s) => [s.key, s.val])) : null;
      for (const st of stats) {
        const row = document.createElement('div');
        row.className = 'cry-tip-stat-row';
        const lEl = document.createElement('span');
        lEl.textContent = st.label;
        const vEl = document.createElement('strong');
        vEl.textContent = st.text;
        if (baseByKey && baseByKey.has(st.key)) {
          const delta = st.val - baseByKey.get(st.key);
          if (delta !== 0) {
            const dEl = document.createElement('span');
            dEl.className = `cry-tip-delta ${delta > 0 ? 'pos' : 'neg'}`;
            dEl.textContent = delta > 0 ? ` (+${delta})` : ` (${delta})`;
            vEl.appendChild(dEl);
          }
        }
        row.appendChild(lEl);
        row.appendChild(vEl);
        statList.appendChild(row);
      }
      cardEl.appendChild(statList);
    }

    const foot = document.createElement('div');
    foot.className = 'cry-tip-footer';
    foot.textContent = isCompare
      ? (isPt ? 'Comparação automática ativa' : 'Live equipment comparison')
      : (Number(item.allowedSlot1 || 0) > 0
        ? (isPt ? 'Clique duplo: Equipar  ·  Botão direito: Menu' : 'Double-click: Equip  ·  Right-click: Menu')
        : (isPt ? 'Clique duplo: Usar  ·  Arraste para Barra Rápida' : 'Double-click: Use  ·  Drag to Quickbar'));
    cardEl.appendChild(foot);
    return stats;
  }

  showItemTooltip(item, anchorX, anchorY) {
    if (this._awaitPointerMove || !item || typeof document === 'undefined') return false;
    const wrap = this._ensureDom();
    if (!wrap) return false;
    const tpl = this.cryUi?.wasm?.lookupItemById?.(item.templateId) || null;
    const eqComp = this._findEquippedComparisonItem(item, tpl);
    const eqTpl = eqComp ? (this.cryUi?.wasm?.lookupItemById?.(eqComp.templateId) || null) : null;
    const compStats = eqComp ? this._populateItemCard(this.compareEl, eqComp, eqTpl, { isCompare: true }) : null;
    this._populateItemCard(this.primaryEl, item, tpl, { isCompare: false, compareBaseStats: compStats });
    this.compareEl.style.display = eqComp ? 'block' : 'none';
    this._positionAndReveal(anchorX, anchorY);
    return true;
  }

  showSkillTooltip(skill, anchorX, anchorY) {
    if (this._awaitPointerMove || !skill || typeof document === 'undefined') return false;
    const wrap = this._ensureDom();
    if (!wrap) return false;
    const isPt = /^bra$/i.test(this.cryUi?.wasm?.clientConfig?.activeLanguage || 'bra');
    const tpl = skill.skillId ? (this.cryUi?.wasm?.lookupSkillById?.(skill.skillId) || null) : null;
    const titleStr = skill.label || tpl?.name || `Skill #${skill.skillId || 0}`;
    const isPassive = /passive/i.test(String(tpl?.activationAttribute || skill.activationAttribute || ''));

    this.compareEl.style.display = 'none';
    this.primaryEl.innerHTML = '';
    this.primaryEl.dataset.rarity = 'legend';

    const head = document.createElement('div');
    head.className = 'cry-tip-header';
    const t = document.createElement('div');
    t.className = 'cry-tip-title';
    t.style.color = '#f5d98a';
    t.textContent = titleStr;
    const s = document.createElement('div');
    s.className = 'cry-tip-subtitle';
    s.textContent = isPassive ? (isPt ? 'Habilidade Passiva' : 'Passive Skill') : (isPt ? 'Habilidade Ativa' : 'Active Skill');
    head.appendChild(t);
    head.appendChild(s);
    this.primaryEl.appendChild(head);

    const grid = document.createElement('div');
    grid.className = 'cry-tip-stats';
    const mpCost = Number(tpl?.costMp || skill.costMp || 0);
    const castMs = Number(tpl?.duration || skill.castMs || 0);
    const cdMs = Number(tpl?.delayTimeMs || skill.cooldownMs || 0);
    const rng = Number(tpl?.firstTargetValidDistance || skill.range || 0);
    const rows = [
      [isPt ? 'Custo MP' : 'MP Cost', mpCost > 0 ? String(mpCost) : '-'],
      [isPt ? 'Conjuração' : 'Cast Time', castMs > 0 ? `${(castMs / 1000).toFixed(1)}s` : (isPt ? 'Instantâneo' : 'Instant')],
      [isPt ? 'Recarga' : 'Cooldown', cdMs > 0 ? `${(cdMs / 1000).toFixed(1)}s` : '-'],
      [isPt ? 'Alcance' : 'Range', rng > 0 ? `${rng}m` : (isPt ? 'Corpo a corpo' : 'Melee')]
    ];
    for (const [k, v] of rows) {
      const r = document.createElement('div');
      r.className = 'cry-tip-stat-row';
      r.innerHTML = `<span>${k}</span><strong>${v}</strong>`;
      grid.appendChild(r);
    }
    this.primaryEl.appendChild(grid);

    const foot = document.createElement('div');
    foot.className = 'cry-tip-footer cry-tip-footer-gold';
    const chainCat = skill.chainCategory || tpl?.chainCategory || '';
    let chainDisplay = '';
    if (chainCat) {
      const nextChains = this.cryUi?.wasm?.chainQueryNext?.(
        chainCat,
        this.cryUi?.protocol?.selectedChar?.classId || 0,
        0
      ) || [];
      if (nextChains[0]) {
        const ntpl = this.cryUi?.wasm?.lookupSkillById?.(nextChains[0].skillId);
        const rawNext = (ntpl?.desc && this.cryUi?.wasm?.lookupString?.(ntpl.desc)) || nextChains[0].name || '';
        chainDisplay = this.cryUi?._cleanDisplayText?.(rawNext)?.replace(/\s+(?:eu|i)$/i, ' I') || '';
      }
      if (!chainDisplay && !/^[A-Z]{2,5}_/i.test(String(chainCat))) {
        chainDisplay = String(chainCat);
      }
    }
    foot.textContent = chainCat
      ? (chainDisplay
        ? (isPt ? `Cadeia: ${chainDisplay}` : `Chain: ${chainDisplay}`)
        : (isPt ? 'Habilidade em Cadeia' : 'Chain Skill'))
      : (isPt ? 'Clique para usar ou arraste para a Barra Rápida' : 'Click to cast or drag to Quickbar');
    this.primaryEl.appendChild(foot);

    this._positionAndReveal(anchorX, anchorY);
    return true;
  }

  _applyNativeTooltipSkin(cardEl) {
    if (!cardEl || !this.cryUi?.renderSkinDataUrl) return;
    if (!this.cryUi.skins?.has?.('v4_tooltip')) return;
    const w = Math.max(226, Math.round(cardEl.offsetWidth || 280));
    const h = Math.max(96, Math.round(cardEl.offsetHeight || 160));
    const url = this.cryUi.renderSkinDataUrl('v4_tooltip', w, h);
    if (url) {
      cardEl.style.backgroundImage = `url("${url}")`;
      cardEl.style.backgroundSize = '100% 100%';
      cardEl.style.backgroundColor = 'transparent';
      cardEl.style.border = 'none';
      cardEl.classList?.add?.('cry-xml-tooltip-native-skin');
    }
  }

  _positionAndReveal(anchorX, anchorY) {
    if (!this.containerEl) return;
    this.containerEl.style.display = 'flex';
    this._applyNativeTooltipSkin(this.primaryEl);
    if (this.compareEl && this.compareEl.style.display !== 'none') {
      this._applyNativeTooltipSkin(this.compareEl);
    }
    const vw = typeof window !== 'undefined' ? (window.innerWidth || 1280) : 1280;
    const vh = typeof window !== 'undefined' ? (window.innerHeight || 720) : 720;
    const w = this.containerEl.offsetWidth || (this.compareEl.style.display === 'none' ? 284 : 568);
    const h = this.containerEl.offsetHeight || 190;
    const pos = computeTooltipPosition(anchorX, anchorY, w, h, vw, vh, 10);
    this.containerEl.style.left = `${pos.x}px`;
    this.containerEl.style.top = `${pos.y}px`;
    if (!this._visible) {
      this._visible = true;
      this.cryUi?.xmlUi?.triggerUiEffect?.('tooltipEnter', this.containerEl);
    }
  }

  hide() {
    this._visible = false;
    if (this.containerEl) this.containerEl.style.display = 'none';
  }

  dispose() {
    this.hide();
    if (this._onUnlockMove && typeof window !== 'undefined') {
      window.removeEventListener('pointermove', this._onUnlockMove, true);
      this._onUnlockMove = null;
    }
    this._awaitPointerMove = false;
    if (this.containerEl?.parentNode) this.containerEl.parentNode.removeChild(this.containerEl);
    this.containerEl = null;
    this.primaryEl = null;
    this.compareEl = null;
  }
}
