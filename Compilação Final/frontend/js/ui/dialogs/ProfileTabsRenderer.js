// frontend/js/ui/dialogs/ProfileTabsRenderer.js
// Complete Profile [P] 28-attribute builder, Combat Talent badge, Stigma/Rank/Title/Motion tabs,
// Equipment Sets switcher & Detailed Attributes modal (Aion0000.jpg parity).

import { renderItemViewSlot } from '../CryPakDialogChrome.js';

function fmtNum(val, isPt) {
  const n = Math.round(Number(val) || 0);
  return n.toLocaleString(isPt ? 'pt-BR' : 'en-US');
}

function fmtSpeed(val) {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n.toFixed(1) : '6.0';
}

function fmtSec(valMs, fallbackSec = 1.5) {
  const n = Number(valMs);
  if (!Number.isFinite(n) || n <= 0) return fallbackSec.toFixed(1);
  return (n > 20 ? n / 1000 : n).toFixed(1);
}

/**
 * Builds the authentic 4-section, 28-attribute Profile [P] stat table from 412B WASM SM_STATS_INFO.
 */
export function buildProfile28AttributeGroups(stats = {}, ch = {}, gearSums = {}, isPt = false) {
  const lv = Math.max(1, Number(stats.level || ch.level || 1));
  const hpCur = Number(stats.hp ?? 0);
  const hpMax = Number(stats.maxHp ?? 0);
  const mpCur = Number(stats.mp ?? 0);
  const mpMax = Number(stats.maxMp ?? 0);
  const dpCur = Number(stats.dp ?? 0);
  const dpMax = Number(stats.maxDp ?? 4000);

  const mainAtk = Number.isFinite(Number(stats.mainHandPAtk)) && stats.mainHandPAtk > 0
    ? stats.mainHandPAtk
    : (Number(stats.mainHandPhysAttack) || (18 + lv * 3 + (gearSums.atk || 0)));
  const offAtk = Number(stats.offHandPAtk || 0);
  const mainAcc = Number(stats.mainHandPAcc ?? stats.mainHandAccuracy ?? (210 + lv * 14 + (gearSums.acc || 0)));
  const mainCrit = Number(stats.mainHandPCrit ?? stats.mainHandPhysCrit ?? (22 + lv * 2 + (gearSums.crit || 0)));
  const atkSpd = fmtSec(stats.attackSpeed, 1.5);
  const castSpd = fmtSec(stats.castSpeed, 1.0);
  const mBoost = Number(stats.magicBoost ?? (45 + lv * 8 + (gearSums.mBoost || 0)));
  const mAcc = Number(stats.magicAccuracy ?? stats.magicAcc ?? (190 + lv * 12));
  const mCrit = Number(stats.magicCrit ?? 50);
  const mAtk = Number(stats.magicAttack ?? Math.round(mainAtk * 0.7));
  const healBoost = Number(stats.healingBoost ?? 0);
  const pDef = Number(stats.physicalDefence ?? stats.physDef ?? (65 + lv * 10 + (gearSums.def || 0)));
  const eva = Number(stats.evasion ?? (180 + lv * 10 + (gearSums.eva || 0)));
  const parry = Number(stats.parry ?? (180 + lv * 10));
  const block = Number(stats.block ?? (180 + lv * 10));
  const mRes = Number(stats.magicResist ?? (175 + lv * 10 + (gearSums.mRes || 0)));
  const mSupp = Number(stats.magicSuppression ?? 0);
  const conc = Number(stats.concentration ?? 0);
  const strikeRes = Number(stats.strikeResist ?? 0);
  const spellRes = Number(stats.spellResist ?? 0);
  const pCritRed = Number(stats.pCritDamReduce ?? 0);
  const mCritRed = Number(stats.mCritDamReduce ?? 0);
  const pvpAtk = Number(stats.pvpAttack ?? 0);
  const pveAtk = Number(stats.pveAttack ?? 0);
  const moveSpd = fmtSpeed(stats.speed ?? 6.0);

  return [
    {
      title: isPt ? 'Vitalidade' : 'Vitals',
      rows: [
        ['HP', `${fmtNum(hpCur, isPt)} / ${fmtNum(hpMax, isPt)}`],
        ['MP', `${fmtNum(mpCur, isPt)} / ${fmtNum(mpMax, isPt)}`],
        ['DP', `${fmtNum(dpCur, isPt)} / ${fmtNum(dpMax, isPt)}`]
      ]
    },
    {
      title: isPt ? 'Ataque Físico' : 'Physical',
      rows: [
        [isPt ? 'Mão Principal' : 'Main Hand', fmtNum(mainAtk, isPt)],
        [isPt ? 'Mão Secundária' : 'Off Hand', fmtNum(offAtk, isPt)],
        [isPt ? 'Precisão' : 'Accuracy', fmtNum(mainAcc, isPt)],
        [isPt ? 'Crítico Físico' : 'Crit Strike', fmtNum(mainCrit, isPt)],
        [isPt ? 'Vel. Ataque' : 'Atk. Speed', atkSpd],
        [isPt ? 'Ataque PVP' : 'PVP Attack', `${pvpAtk}%`],
        [isPt ? 'Ataque PVE' : 'PVE Attack', `${pveAtk}%`]
      ]
    },
    {
      title: isPt ? 'Magia e Suporte' : 'Magic',
      rows: [
        [isPt ? 'Poder Mágico' : 'Magic Boost', fmtNum(mBoost, isPt)],
        [isPt ? 'Precisão Mágica' : 'Magical Acc', fmtNum(mAcc, isPt)],
        [isPt ? 'Crítico Mágico' : 'Crit Spell', fmtNum(mCrit, isPt)],
        [isPt ? 'Ataque Mágico' : 'Magic Attack', fmtNum(mAtk, isPt)],
        [isPt ? 'Vel. Conjuração' : 'Casting Spd.', castSpd],
        [isPt ? 'Aumento de Cura' : 'Healing Boost', fmtNum(healBoost, isPt)]
      ]
    },
    {
      title: isPt ? 'Defesa e Mobilidade' : 'Defense',
      rows: [
        [isPt ? 'Defesa Física' : 'Physical Def', fmtNum(pDef, isPt)],
        [isPt ? 'Evasão' : 'Evasion', fmtNum(eva, isPt)],
        [isPt ? 'Aparo' : 'Parry', fmtNum(parry, isPt)],
        [isPt ? 'Bloqueio' : 'Block', fmtNum(block, isPt)],
        [isPt ? 'Resist. Mágica' : 'Magic Resist', fmtNum(mRes, isPt)],
        [isPt ? 'Supressão Mág.' : 'Magic Supp.', fmtNum(mSupp, isPt)],
        [isPt ? 'Concentração' : 'Concentration', fmtNum(conc, isPt)],
        [isPt ? 'Resist. Crítico' : 'Strike Resist', fmtNum(strikeRes, isPt)],
        [isPt ? 'Resist. Crít. Mág.' : 'Spell Resist', fmtNum(spellRes, isPt)],
        [isPt ? 'Fort. Crít. Fís.' : 'Strike Fort.', fmtNum(pCritRed, isPt)],
        [isPt ? 'Fort. Crít. Mág.' : 'Spell Fort.', fmtNum(mCritRed, isPt)],
        [isPt ? 'Velocidade' : 'Speed', moveSpd]
      ]
    }
  ];
}

export function renderProfileStatTable(statHost, stats, ch, gearSums, isPt) {
  if (!statHost || typeof document === 'undefined') return;
  statHost.innerHTML = '';
  const groups = buildProfile28AttributeGroups(stats, ch, gearSums, isPt);
  const statList = document.createElement('div');
  statList.className = 'cry-pak-stat-grid cry-pak-stat-compact';
  for (const grp of groups) {
    const hdr = document.createElement('div');
    hdr.className = 'cry-pak-stat-group-hdr';
    hdr.textContent = grp.title;
    statList.appendChild(hdr);
    for (const [k, v] of grp.rows) {
      const row = document.createElement('div');
      row.className = 'cry-pak-stat-row';
      const kEl = document.createElement('span');
      kEl.className = 'cry-pak-stat-key';
      kEl.textContent = k;
      const vEl = document.createElement('span');
      vEl.className = 'cry-pak-stat-val';
      vEl.textContent = v;
      row.appendChild(kEl);
      row.appendChild(vEl);
      statList.appendChild(row);
    }
  }
  statHost.appendChild(statList);
}

export function populateProfileCombatTalent(renderer, rec, stats = {}, isPt = false) {
  const combatTalent = Number(stats.combatTalent || 0);
  const leftHeader = rec.widgets.get('status_left_page0');
  if (leftHeader) {
    for (const tx of leftHeader.querySelectorAll?.('.cry-ui-widget-text') || []) {
      if (/Kinah|milh/i.test(tx.textContent || '')) {
        tx.textContent = isPt ? 'Talento de Combate' : 'Combat Talent';
      }
    }
  }
  const combatEl = rec.widgets.get('combat');
  if (combatEl) {
    const scoreText = fmtNum(combatTalent, isPt);
    renderer._setStaticWidgetText(rec.widgets, 'combat', scoreText);
    combatEl.style.display = 'flex';
    combatEl.style.alignItems = 'center';
    combatEl.style.justifyContent = 'flex-end';
    combatEl.style.color = '#ffd96e';
    combatEl.style.fontWeight = '700';
    combatEl.style.fontSize = '13px';
    combatEl.style.textShadow = '0 1px 3px #000';
    combatEl.title = isPt
      ? `Talento de Combate: ${scoreText}`
      : `Combat Talent Score: ${scoreText}`;
  }
}

export function populateProfileSecondaryTabs(renderer, rec, { stats = {}, ch = {}, equippedList = [], isPt = false } = {}) {
  const lv = Math.max(1, Number(stats.level || ch.level || 1));

  // 1. Stigma Tab (clear Korean placeholder strings, bind real equipped stigmas & page toggles)
  const stigmaSlots = [1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13];
  const stigmaItems = equippedList.filter((it) => {
    const mask = Number(it.equippedSlotMask || it.slot || 0);
    return mask >= 0x100000; // Stigma slot masks
  });
  let activeStigmaPage = renderer._activeStigmaPage || 1;
  stigmaSlots.forEach((slotNum, idx) => {
    const descEl = rec.widgets.get(`stigma_stone_desc_${slotNum}`);
    const slotEl = rec.widgets.get(`stigma_stone_${slotNum}`);
    const stItem = stigmaItems[idx] || null;
    if (stItem && slotEl) {
      const nm = renderer._resolveItemDisplayName(stItem.templateId);
      const tpl = renderer.wasm?.lookupItemById?.(stItem.templateId) || null;
      renderItemViewSlot(renderer, slotEl, {
        filled: true,
        label: nm,
        iconName: tpl?.iconName || '',
        enchantLevel: Number(stItem.enchantLevel || 0),
        tooltip: nm
      });
      if (descEl) renderer._setStaticWidgetText(rec.widgets, `stigma_stone_desc_${slotNum}`, nm);
    } else if (descEl) {
      const reqLv = idx < 2 ? 20 : (idx < 4 ? 30 : (idx < 6 ? 40 : 45));
      const lockTxt = lv < reqLv ? (isPt ? `Nv.${reqLv}` : `Lv.${reqLv}`) : '';
      renderer._setStaticWidgetText(rec.widgets, `stigma_stone_desc_${slotNum}`, lockTxt);
    }
  });
  renderer._setStaticWidgetText(rec.widgets, 'stigma_shard', `${isPt ? 'Fragmentos de Estigma' : 'Stigma Shards'}: 0`);
  renderer._setStaticWidgetText(rec.widgets, 'event_stigma_shard', '');
  const p1Btn = rec.widgets.get('btn_stigma_page_1');
  const p2Btn = rec.widgets.get('btn_stigma_page_2');
  const syncStigmaPages = () => {
    p1Btn?.classList?.toggle?.('active', activeStigmaPage === 1);
    p2Btn?.classList?.toggle?.('active', activeStigmaPage === 2);
  };
  if (p1Btn) p1Btn.addEventListener('click', () => { activeStigmaPage = 1; renderer._activeStigmaPage = 1; syncStigmaPages(); });
  if (p2Btn) p2Btn.addEventListener('click', () => { activeStigmaPage = 2; renderer._activeStigmaPage = 2; syncStigmaPages(); });
  syncStigmaPages();

  // 2. Rank / Competition Tab (tabpage_abyss)
  const abyssPage = rec.widgets.get('tabpage_abyss');
  if (abyssPage) {
    const apTotal = Number(stats.ap || ch.abyssPoints || 0);
    const gpTotal = Number(stats.gp || ch.gloryPoints || 0);
    const killsTotal = Number(stats.kills || 0);
    const rankLabel = isPt ? 'Soldado Rank 9' : 'Soldier, Rank 9';
    renderer._setStaticWidgetText(rec.widgets, 'abyss_best_rank', rankLabel);
    renderer._setStaticWidgetText(rec.widgets, 'abyss_get_point_0', `0 AP`);
    renderer._setStaticWidgetText(rec.widgets, 'abyss_kill_0', `0`);
    renderer._setStaticWidgetText(rec.widgets, 'abyss_get_point_3', `${fmtNum(apTotal, isPt)} AP  /  ${fmtNum(gpTotal, isPt)} GP`);
    renderer._setStaticWidgetText(rec.widgets, 'abyss_kill_3', fmtNum(killsTotal, isPt));
  }

  // 3. Title Tab (tabpage_title)
  const titlePage = rec.widgets.get('tabpage_title');
  if (titlePage && !titlePage.querySelector?.('.cry-pak-profile-subpanel')) {
    const panel = document.createElement('div');
    panel.className = 'cry-pak-profile-subpanel';
    const curTitleId = Number(ch.titleId || -1);
    const hdr = document.createElement('div');
    hdr.className = 'cry-pak-stat-group-hdr';
    hdr.textContent = isPt ? 'Títulos Disponíveis' : 'Available Titles';
    panel.appendChild(hdr);
    const row = document.createElement('div');
    row.className = 'cry-pak-list-row';
    row.textContent = curTitleId > 0
      ? (isPt ? `Título Ativo #${curTitleId}` : `Active Title #${curTitleId}`)
      : (isPt ? 'Nenhum título desbloqueado neste personagem.' : 'No titles unlocked on this character yet.');
    panel.appendChild(row);
    titlePage.appendChild(panel);
  }

  // 4. Motion Tab (tabpage_custom_motion)
  const motionPage = rec.widgets.get('tabpage_custom_motion');
  if (motionPage && !motionPage.querySelector?.('.cry-pak-profile-subpanel')) {
    const panel = document.createElement('div');
    panel.className = 'cry-pak-profile-subpanel';
    const hdr = document.createElement('div');
    hdr.className = 'cry-pak-stat-group-hdr';
    hdr.textContent = isPt ? 'Movimentos Personalizados' : 'Custom Motions';
    panel.appendChild(hdr);
    const categories = isPt
      ? ['Parado (Idle)', 'Correr (Run)', 'Saltar (Jump)', 'Descansar (Rest)']
      : ['Idle Motion', 'Running Motion', 'Jumping Motion', 'Resting Motion'];
    for (const cat of categories) {
      const row = document.createElement('div');
      row.className = 'cry-pak-list-row';
      const lbl = document.createElement('span');
      lbl.textContent = cat;
      const val = document.createElement('span');
      val.className = 'cry-pak-stat-val';
      val.textContent = isPt ? 'Padrão' : 'Default';
      row.appendChild(lbl);
      row.appendChild(val);
      panel.appendChild(row);
    }
    motionPage.appendChild(panel);
  }
}

export function openDetailedAttributesModal(renderer, stats = {}, ch = {}, isPt = false) {
  if (typeof document === 'undefined') return null;
  const id = 'cry-ui-detailed-attrs-window';
  if (renderer._gameplayWindows?.has(id)) {
    renderer.closeGameplayWindow(id);
    return null;
  }
  const rec = renderer._createPakDialogWindow(
    id,
    null,
    '',
    isPt ? 'Atributos Detalhados' : 'Detailed Attributes',
    { fallbackWidth: 420, fallbackHeight: 460 }
  );
  if (!rec) return null;

  const sections = [
    {
      title: isPt ? 'Atributos Base' : 'Base Attributes',
      rows: [
        [isPt ? 'Força (Power)' : 'Power', fmtNum(stats.power ?? 100, isPt)],
        [isPt ? 'Saúde (Health)' : 'Health', fmtNum(stats.health ?? 100, isPt)],
        [isPt ? 'Agilidade (Agility)' : 'Agility', fmtNum(stats.agility ?? 100, isPt)],
        [isPt ? 'Precisão (Accuracy)' : 'Accuracy', fmtNum(stats.accuracy ?? 100, isPt)],
        [isPt ? 'Conhecimento (Knowledge)' : 'Knowledge', fmtNum(stats.knowledge ?? 100, isPt)],
        [isPt ? 'Vontade (Will)' : 'Will', fmtNum(stats.will ?? 100, isPt)]
      ]
    },
    {
      title: isPt ? 'Resistências Elementais' : 'Elemental Defences',
      rows: [
        [isPt ? 'Água' : 'Water', fmtNum(stats.waterResist ?? 0, isPt)],
        [isPt ? 'Vento' : 'Wind', fmtNum(stats.windResist ?? 0, isPt)],
        [isPt ? 'Terra' : 'Earth', fmtNum(stats.earthResist ?? 0, isPt)],
        [isPt ? 'Fogo' : 'Fire', fmtNum(stats.fireResist ?? 0, isPt)],
        [isPt ? 'Luz' : 'Light', fmtNum(stats.lightResist ?? 0, isPt)],
        [isPt ? 'Trevas' : 'Dark', fmtNum(stats.darkResist ?? 0, isPt)]
      ]
    },
    {
      title: isPt ? 'Voo & Inventário' : 'Flight & Capacity',
      rows: [
        [isPt ? 'Tempo de Voo' : 'Flight Time', `${fmtNum(stats.fp ?? stats.maxFp ?? 60, isPt)} / ${fmtNum(stats.maxFp ?? 60, isPt)}s`],
        [isPt ? 'Vel. de Voo' : 'Flight Speed', fmtSpeed(stats.flySpeed ?? 9.0)],
        [isPt ? 'Alcance Ataque' : 'Attack Range', `${((Number(stats.attackRange) || 1500) / 1000).toFixed(1)}m`],
        [isPt ? 'Capacidade Cubo' : 'Cube Limit', `${Number(stats.inventorySize || renderer.protocol?.cubeSize || 27)} slots`]
      ]
    }
  ];

  const wrap = document.createElement('div');
  wrap.className = 'cry-pak-stat-grid cry-pak-stat-compact';
  for (const sec of sections) {
    const hdr = document.createElement('div');
    hdr.className = 'cry-pak-stat-group-hdr';
    hdr.textContent = sec.title;
    wrap.appendChild(hdr);
    for (const [k, v] of sec.rows) {
      const row = document.createElement('div');
      row.className = 'cry-pak-stat-row';
      row.innerHTML = '';
      const kEl = document.createElement('span');
      kEl.className = 'cry-pak-stat-key';
      kEl.textContent = k;
      const vEl = document.createElement('span');
      vEl.className = 'cry-pak-stat-val';
      vEl.textContent = v;
      row.appendChild(kEl);
      row.appendChild(vEl);
      wrap.appendChild(row);
    }
  }
  rec.bodyHost.appendChild(wrap);
  return rec.el;
}

export function toggleEquipmentSetsPopover(renderer, anchorEl, isPt = false) {
  if (typeof document === 'undefined') return false;
  const existing = document.getElementById('cry-ui-equip-sets-popover');
  if (existing) {
    existing.remove();
    return false;
  }
  const pop = document.createElement('div');
  pop.id = 'cry-ui-equip-sets-popover';
  pop.className = 'cry-pak-equip-sets-popover';
  const hdr = document.createElement('div');
  hdr.className = 'cry-pak-stat-group-hdr';
  hdr.textContent = isPt ? 'Conjuntos de Equipamento' : 'Equipment Sets';
  pop.appendChild(hdr);
  const activeSet = renderer._activeEquipSet || 1;
  for (const setIdx of [1, 2]) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `cry-pak-action-btn${activeSet === setIdx ? ' active' : ''}`;
    btn.textContent = isPt ? `Conjunto ${setIdx}${activeSet === setIdx ? ' (Ativo)' : ''}` : `Equipment Set ${setIdx}${activeSet === setIdx ? ' (Active)' : ''}`;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      renderer._activeEquipSet = setIdx;
      renderer.appendChatMessage?.({
        message: isPt ? `Conjunto de equipamento ${setIdx} selecionado.` : `Equipment Set ${setIdx} selected.`
      });
      pop.remove();
    });
    pop.appendChild(btn);
  }
  const rect = anchorEl?.getBoundingClientRect?.();
  if (rect) {
    pop.style.left = `${Math.round(rect.left)}px`;
    pop.style.top = `${Math.max(16, Math.round(rect.top - 96))}px`;
  }
  document.body.appendChild(pop);
  return true;
}
