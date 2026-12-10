// frontend/js/ui/dialogs/ProfileTabsRenderer.js
// Complete Profile [P] 28-attribute builder, Combat Talent badge, Stigma/Rank/Title/Motion tabs,
// Equipment Sets switcher & Detailed Attributes modal (Aion0000.jpg parity).

import { renderItemViewSlot } from '../CryPakDialogChrome.js';
import { formatAbyssRankName } from '../../net/protocol/ExtendedPacketCodecs.js';

function getCharStorageSuffix(renderer, ch = {}) {
  const oid = Number(ch?.objectId || renderer?.protocol?.selectedChar?.objectId || 0);
  return oid > 0 ? String(oid) : 'default';
}

function readJsonStorage(key, fallback) {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key, value) {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadSavedEquipmentSets(renderer, ch = {}) {
  return readJsonStorage(`aion_equip_sets_${getCharStorageSuffix(renderer, ch)}`, {});
}

export function saveCurrentEquipmentSet(renderer, setIdx, ch = {}) {
  const key = `aion_equip_sets_${getCharStorageSuffix(renderer, ch)}`;
  const all = readJsonStorage(key, {});
  const equipped = [...(renderer?.protocol?.equippedItems?.values?.() || [])]
    .filter((it) => Number(it?.objectId) > 0)
    .map((it) => ({
      objectId: Number(it.objectId),
      templateId: Number(it.templateId || 0),
      slot: Number(it.equippedSlotMask || it.slot || 0)
    }));
  all[String(setIdx)] = equipped;
  writeJsonStorage(key, all);
  return equipped;
}

export function applySavedEquipmentSet(renderer, setIdx, ch = {}) {
  const all = loadSavedEquipmentSets(renderer, ch);
  const items = Array.isArray(all[String(setIdx)]) ? all[String(setIdx)] : [];
  let sent = 0;
  for (const it of items) {
    if (renderer?.protocol?.equippedItems?.has?.(it.objectId)) continue;
    if (renderer?.protocol?.inventoryItems?.has?.(it.objectId) && typeof renderer.protocol?.sendEquipItem === 'function') {
      renderer.protocol.sendEquipItem(it.objectId, it.slot);
      sent++;
    }
  }
  return { totalSaved: items.length, equippedSent: sent };
}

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
  statHost.style.paddingBottom = '18px';
  statHost.style.boxSizing = 'border-box';
  const groups = buildProfile28AttributeGroups(stats, ch, gearSums, isPt);
  const statList = document.createElement('div');
  statList.className = 'cry-pak-stat-grid cry-pak-stat-compact';
  statList.style.paddingBottom = '16px';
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
      if (/Kinah|milh|Talento|Combat/i.test(tx.textContent || '')) {
        tx.textContent = isPt ? 'Talento de Combate' : 'Combat Talent';
        tx.style.fontSize = '10.5px';
        tx.style.paddingRight = '56px';
        tx.style.boxSizing = 'border-box';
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
    combatEl.style.fontSize = '12px';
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
  let stdShards = 0;
  let evtShards = 0;
  for (const invItem of (renderer.protocol?.inventoryItems?.values?.() || [])) {
    const tid = Number(invItem?.templateId || 0);
    const cnt = Math.max(0, Number(invItem?.count || 0));
    if (tid === 141000001) stdShards += cnt;
    else if (tid === 141000002 || tid === 141000003) evtShards += cnt;
    else if (tid > 0 && cnt > 0) {
      const nm = String(renderer._resolveItemDisplayName?.(tid) || '').toLowerCase();
      if (/stigma shard|fragmento de estigma/.test(nm)) {
        if (/event|\[evento\]/.test(nm)) evtShards += cnt;
        else stdShards += cnt;
      }
    }
  }
  renderer._setStaticWidgetText(rec.widgets, 'stigma_shard', fmtNum(stdShards, isPt));
  renderer._setStaticWidgetText(rec.widgets, 'event_stigma_shard', fmtNum(evtShards, isPt));
  for (const shKey of ['stigma_shard', 'event_stigma_shard']) {
    const shEl = rec.widgets.get(shKey);
    if (!shEl) continue;
    const inner = shEl.querySelector?.('.cry-ui-widget-text') || shEl;
    inner.style.justifyContent = 'flex-end';
    inner.style.paddingRight = '8px';
    inner.style.color = '#f2e8cf';
    inner.style.fontWeight = '600';
  }
  const stShortcutSel = rec.widgets.get('stigma_page_shorcut');
  if (stShortcutSel && stShortcutSel.tagName === 'SELECT' && stShortcutSel.options.length === 0) {
    for (const [val, lbl] of [
      ['0', isPt ? 'Inalterada' : 'Unchanged'],
      ['1', isPt ? 'Barra 1' : 'Bar 1'],
      ['2', isPt ? 'Barra 2' : 'Bar 2']
    ]) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = lbl;
      stShortcutSel.appendChild(opt);
    }
  }
  const p1Btn = rec.widgets.get('btn_stigma_page_1');
  const p2Btn = rec.widgets.get('btn_stigma_page_2');
  const syncStigmaPages = () => {
    p1Btn?.classList?.toggle?.('active', activeStigmaPage === 1);
    p2Btn?.classList?.toggle?.('active', activeStigmaPage === 2);
  };
  if (p1Btn) p1Btn.addEventListener('click', () => { activeStigmaPage = 1; renderer._activeStigmaPage = 1; syncStigmaPages(); });
  if (p2Btn) p2Btn.addEventListener('click', () => { activeStigmaPage = 2; renderer._activeStigmaPage = 2; syncStigmaPages(); });
  syncStigmaPages();

  // 2. Rank / Competition Tab (tabpage_abyss -> modern 5.0 new_ap_container; legacy_ap_container skipped)
  const abyssPage = rec.widgets.get('tabpage_abyss');
  if (abyssPage) {
    const ar = renderer.protocol?.abyssRank || null;
    const apTotal = Number(ar?.ap ?? stats.ap ?? ch.abyssPoints ?? 0);
    const gpTotal = Number(stats.gp ?? ch.gloryPoints ?? ar?.weeklyAp ?? 0);
    const killsTotal = Number(ar?.allKill ?? stats.kills ?? 0);
    const rankLabel = formatAbyssRankName(ar?.rankId || 1, isPt);
    const bestRankLabel = formatAbyssRankName(ar?.maxRank || ar?.rankId || 1, isPt);
    const orderLabel = (ar && ar.rankingPosition > 0) ? `#${fmtNum(ar.rankingPosition, isPt)}` : '-';
    const setAbyssValue = (wName, text) => {
      const all = rec.widgets._allByName?.get(wName) || [];
      const target = all.find((el) => el.dataset?.xmlKind === 'static') || rec.widgets.get(wName);
      if (!target) return;
      let tx = target.querySelector?.('.cry-ui-widget-text');
      if (!tx && typeof document !== 'undefined') {
        tx = document.createElement('div');
        tx.className = 'cry-ui-widget-text';
        target.appendChild(tx);
      }
      if (tx) {
        tx.textContent = String(text);
        tx.style.justifyContent = 'flex-end';
        tx.style.paddingRight = '10px';
        tx.style.color = '#f4ead2';
        tx.style.fontWeight = '600';
      }
    };
    setAbyssValue('abyss_rank', rankLabel);
    setAbyssValue('abyss_order', orderLabel);
    setAbyssValue('abyss_point', fmtNum(gpTotal, isPt));
    setAbyssValue('abyss_get_point_0', fmtNum(ar?.dailyAp ?? 0, isPt));
    setAbyssValue('abyss_kill_0', fmtNum(ar?.dailyKill ?? 0, isPt));
    setAbyssValue('abyss_best_rank', bestRankLabel);
    setAbyssValue('abyss_kill_3', fmtNum(killsTotal, isPt));
    setAbyssValue('abyss_get_point_3', fmtNum(apTotal, isPt));

    for (const hName of ['abyss_rank_title', 'abyss_pvp_info', 'abyss_today_point_title', 'abyss_point_sum_title', 'abyss_ap_info_title']) {
      const hEl = rec.widgets.get(hName);
      const tx = hEl?.querySelector?.('.cry-ui-widget-text');
      if (tx) {
        tx.style.color = '#f0ddb2';
        tx.style.fontWeight = '700';
      }
    }
    for (const dName of ['abyss_rank_title_desc', 'abyss_rank_ap_info_desc']) {
      const dEl = rec.widgets.get(dName);
      const tx = dEl?.querySelector?.('.cry-ui-widget-text');
      if (tx) tx.style.color = '#b8cadc';
    }
  }

  // 3. Title Tab (tabpage_title -> mount inside title_list so right-hand current/selection headers stay unobstructed)
  const titlePage = rec.widgets.get('tabpage_title');
  if (titlePage) {
    const curTitleId = Number(renderer.protocol?.activeTitleId > 0 ? renderer.protocol.activeTitleId : (ch.titleId || -1));
    const bonusTitleId = Number(renderer.protocol?.bonusTitleId || -1);
    const ownedTitles = Array.isArray(renderer.protocol?.titles) ? renderer.protocol.titles : [];
    const titleListHost = rec.widgets.get('title_list') || titlePage;
    titleListHost.querySelector?.('.cry-pak-profile-subpanel')?.remove?.();
    const panel = document.createElement('div');
    panel.className = 'cry-pak-profile-subpanel';
    const setHtmlNote = (wName, txt) => {
      const el = rec.widgets.get(wName);
      if (!el) return;
      el.innerHTML = '';
      const p = document.createElement('div');
      p.style.cssText = 'padding:8px 10px;color:#d6e3f0;font-size:11px;line-height:1.45;';
      p.textContent = txt;
      el.appendChild(p);
    };
    if (ownedTitles.length === 0) {
      const row = document.createElement('div');
      row.className = 'cry-pak-list-row';
      row.textContent = curTitleId > 0
        ? (isPt ? `Título Ativo #${curTitleId}` : `Active Title #${curTitleId}`)
        : (isPt ? 'Nenhum título desbloqueado.' : 'No titles unlocked.');
      panel.appendChild(row);
    } else {
      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'cry-pak-list-row';
      clearBtn.style.cssText = 'width:100%;text-align:left;cursor:pointer;';
      clearBtn.textContent = isPt ? '[Remover título ativo]' : '[Clear active title]';
      clearBtn.addEventListener('click', () => {
        renderer.protocol?.sendSetTitle?.(-1, -1);
      });
      panel.appendChild(clearBtn);
      for (const t of ownedTitles) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `cry-pak-list-row${t.id === curTitleId ? ' active' : ''}`;
        btn.style.cssText = 'width:100%;text-align:left;cursor:pointer;display:flex;justify-content:space-between;';
        const titleTxt = isPt ? `Título #${t.id}` : `Title #${t.id}`;
        btn.textContent = `${titleTxt}${t.id === curTitleId ? (isPt ? ' (Ativo)' : ' (Active)') : ''}`;
        btn.addEventListener('click', () => {
          setHtmlNote('selection_title_html', titleTxt);
          renderer.protocol?.sendSetTitle?.(t.id, bonusTitleId > 0 ? bonusTitleId : t.id);
        });
        panel.appendChild(btn);
      }
    }
    titleListHost.appendChild(panel);
    for (const secName of ['current', 'selection_title', 'selection_attr']) {
      const box = rec.widgets.get(secName);
      if (!box) continue;
      for (const st of box.querySelectorAll?.(':scope > [data-xml-kind="static"]') || []) {
        const tx = st.querySelector?.('.cry-ui-widget-text');
        if (tx) {
          tx.style.color = '#f2dfb4';
          tx.style.fontWeight = '700';
        }
      }
    }
    setHtmlNote('current_title_html', curTitleId > 0
      ? (isPt ? `Título Atual: #${curTitleId}` : `Current Title: #${curTitleId}`)
      : (isPt ? 'Nenhum título equipado.' : 'No title equipped.'));
    setHtmlNote('selection_title_html', isPt ? 'Clique em um título à esquerda para equipar.' : 'Click a title on the left to equip.');
    setHtmlNote('selection_attr_html', bonusTitleId > 0
      ? (isPt ? `Atributo de bônus ativo: Título #${bonusTitleId}` : `Active bonus stat title: #${bonusTitleId}`)
      : (isPt ? 'Nenhum atributo de título selecionado.' : 'No title attribute effects selected.'));
  }

  // 4. Motion Tab (tabpage_motion in native v3_player_info_dialog.xml)
  const motionPage = rec.widgets.get('tabpage_motion') || rec.widgets.get('tabpage_custom_motion');
  if (motionPage) {
    const defaultLbl = isPt ? 'Padrão' : 'Default';
    const motionRows = isPt
      ? [
          ['static_idle', 'cur_idle', 'Parado'],
          ['static_run', 'cur_run', 'Correr'],
          ['static_jump', 'cur_jump', 'Saltar'],
          ['static_rest', 'cur_rest', 'Descansar'],
          ['static_shop', 'cur_shop', 'Loja Privada'],
          ['static_provoc', 'cur_provoc', 'Provocar'],
          ['static_away', 'cur_away', 'Ausente']
        ]
      : [
          ['static_idle', 'cur_idle', 'Idle'],
          ['static_run', 'cur_run', 'Run'],
          ['static_jump', 'cur_jump', 'Jump'],
          ['static_rest', 'cur_rest', 'Rest'],
          ['static_shop', 'cur_shop', 'Private Store'],
          ['static_provoc', 'cur_provoc', 'Taunt'],
          ['static_away', 'cur_away', 'Away']
        ];
    const activeSlots = renderer.protocol?.activeMotionSlots || {};
    const ownedMotions = Array.isArray(renderer.protocol?.motions) ? renderer.protocol.motions : [];
    const formatMotionVal = (slotIdx) => {
      const mid = Number(activeSlots[slotIdx] || 0);
      return mid > 0 ? `#${mid}` : defaultLbl;
    };
    renderer._setStaticWidgetText(rec.widgets, 'current_motion_desc_title', isPt ? 'Movimentos Atuais' : 'Current Motions');
    motionRows.forEach(([sName, cName, lbl], idx) => {
      renderer._setStaticWidgetText(rec.widgets, sName, lbl);
      renderer._setStaticWidgetText(rec.widgets, cName, formatMotionVal(idx + 1));
      const sEl = rec.widgets.get(sName)?.querySelector?.('.cry-ui-widget-text');
      if (sEl) sEl.style.color = '#d8e4f0';
      const cEl = rec.widgets.get(cName)?.querySelector?.('.cry-ui-widget-text');
      if (cEl) {
        cEl.style.justifyContent = 'center';
        cEl.style.color = '#f0dfa9';
      }
    });
    const selDescEl = rec.widgets.get('selected_motion_desc');
    const setMotionDesc = (txt) => {
      if (!selDescEl) return;
      selDescEl.innerHTML = '';
      const d = document.createElement('div');
      d.style.cssText = 'padding:8px 10px;color:#d6e3f0;font-size:11px;line-height:1.45;';
      d.textContent = txt;
      selDescEl.appendChild(d);
    };
    setMotionDesc(ownedMotions.length > 0
      ? (isPt ? `${ownedMotions.length} movimento(s) disponíveis. Clique em uma linha para alternar.` : `${ownedMotions.length} motion(s) available. Click a row to switch.`)
      : (isPt ? 'Movimento Padrão de Daeva ativo. Cartões adquiridos aparecerão aqui.' : 'Default Daeva motion active. Acquired cards will appear here.'));

    const motionHost = rec.widgets.get('motion_list') || motionPage;
    if (motionHost) motionHost.style.backgroundImage = 'none';
    motionHost.querySelector?.('.cry-pak-profile-subpanel')?.remove?.();
    const mPanel = document.createElement('div');
    mPanel.className = 'cry-pak-profile-subpanel';
    const hdr = document.createElement('div');
    hdr.className = 'cry-pak-stat-group-hdr';
    hdr.textContent = isPt ? 'Movimentos Disponíveis' : 'Available Motions';
    mPanel.appendChild(hdr);
    motionRows.forEach(([, , lbl], idx) => {
      const slotIdx = idx + 1;
      const row = document.createElement('div');
      row.className = 'cry-pak-list-row';
      row.style.cursor = 'pointer';
      const lSpan = document.createElement('span');
      lSpan.textContent = lbl;
      const vSpan = document.createElement('span');
      vSpan.className = 'cry-pak-stat-val';
      vSpan.textContent = formatMotionVal(slotIdx);
      row.appendChild(lSpan);
      row.appendChild(vSpan);
      row.addEventListener('click', () => {
        const curId = Number(activeSlots[slotIdx] || 0);
        const ids = [0, ...ownedMotions.map((m) => m.id)];
        const nextId = ids[(ids.indexOf(curId) + 1) % ids.length] || 0;
        if (nextId !== curId) renderer.protocol?.sendSetMotion?.(nextId, slotIdx);
        setMotionDesc(isPt
          ? `Categoria "${lbl}": ${nextId > 0 ? `movimento #${nextId} selecionado.` : `usando animação ${defaultLbl}.`}`
          : `Category "${lbl}": ${nextId > 0 ? `motion #${nextId} selected.` : `using ${defaultLbl} animation.`}`);
      });
      mPanel.appendChild(row);
    });
    motionHost.appendChild(mPanel);
  }
}

export function openDetailedAttributesModal(renderer, stats = {}, ch = {}, isPt = false) {
  if (typeof document === 'undefined') return null;
  const id = 'cry-ui-detailed-attrs-window';
  if (renderer._gameplayWindows?.has(id)) {
    renderer.closeGameplayWindow(id);
    return null;
  }
  const titleRaw = renderer._cleanDisplayText?.(renderer.tr?.('STR_DIALOG_PC_ATTR_INFO_TITLE'));
  const title = (titleRaw && !/^STR_/i.test(titleRaw))
    ? titleRaw
    : (isPt ? 'Atributos Detalhados' : 'Detailed Attributes');

  const rec = renderer._createPakDialogWindow(
    id,
    'attrInfoDialog',
    'ui/game/attr_info_dialog.xml',
    title,
    {
      fallbackWidth: 320,
      fallbackHeight: 747,
      onButtonClick: (item) => {
      const prefKey = `aion_attr_prefs_${getCharStorageSuffix(renderer, ch)}`;
      if (item.name === 'save') {
          const prefs = {};
          for (const cb of rec?.el?.querySelectorAll?.('.cry-attr-row-check') || []) {
            if (cb.dataset?.attrKey) prefs[cb.dataset.attrKey] = Boolean(cb.checked);
          }
          if (!(renderer._profileAttrPrefs instanceof Map)) renderer._profileAttrPrefs = new Map();
          renderer._profileAttrPrefs.set(prefKey, prefs);
          writeJsonStorage(prefKey, prefs);
          renderer.closeGameplayWindow(id);
        } else if (item.name === 'reset') {
          for (const cb of rec?.el?.querySelectorAll?.('.cry-attr-row-check') || []) {
            cb.checked = true;
          }
        }
      },
      onAsyncHydrated: () => openDetailedAttributesModal(renderer, stats, ch, isPt)
    }
  );
  if (!rec) return null;

  const sections = [
    ...buildProfile28AttributeGroups(stats, ch, {}, isPt),
    {
      title: isPt ? 'Atributos Base' : 'Base Attributes',
      rows: [
        [isPt ? 'Força' : 'Power', fmtNum(stats.power ?? 100, isPt)],
        [isPt ? 'Saúde' : 'Health', fmtNum(stats.health ?? 100, isPt)],
        [isPt ? 'Agilidade' : 'Agility', fmtNum(stats.agility ?? 100, isPt)],
        [isPt ? 'Precisão' : 'Accuracy', fmtNum(stats.accuracy ?? 100, isPt)],
        [isPt ? 'Conhecimento' : 'Knowledge', fmtNum(stats.knowledge ?? 100, isPt)],
        [isPt ? 'Vontade' : 'Will', fmtNum(stats.will ?? 100, isPt)]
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
      title: isPt ? 'Voo e Inventário' : 'Flight & Capacity',
      rows: [
        [isPt ? 'Tempo de Voo' : 'Flight Time', `${fmtNum(stats.fp ?? stats.maxFp ?? 60, isPt)} / ${fmtNum(stats.maxFp ?? 60, isPt)}s`],
        [isPt ? 'Vel. de Voo' : 'Flight Speed', fmtSpeed(stats.flySpeed ?? 9.0)],
        [isPt ? 'Alcance Ataque' : 'Attack Range', `${(() => { const r = Number(stats.attackRange); return (Number.isFinite(r) && r > 0) ? (r >= 100 ? r / 1000 : r) : 2.0; })().toFixed(1)}m`],
        [isPt ? 'Capacidade Cubo' : 'Cube Limit', `${Number(stats.inventorySize || renderer.protocol?.cubeSize || 27)} ${isPt ? 'espaços' : 'slots'}`]
      ]
    }
  ];

  const host = rec.widgets.get('status_page_grid') || rec.bodyHost;
  renderer._clearDialogHost?.(rec, host);
  host.style.overflowY = 'auto';
  host.style.paddingBottom = '16px';
  const totalAttrCount = sections.reduce((sum, s) => sum + s.rows.length, 0);
  const helpEl = rec.widgets.get('puzzle_help_static');
  if (helpEl) {
    const helpTxt = helpEl.querySelector?.('.cry-ui-widget-text') || helpEl;
    helpTxt.textContent = isPt
      ? `Selecione estatísticas favoritas para exibir no Perfil (${totalAttrCount}/${totalAttrCount}).`
      : `Select favorite stats to highlight on Profile (${totalAttrCount}/${totalAttrCount}).`;
  }
  const resetBtn = rec.widgets.get('reset');
  if (resetBtn) resetBtn.textContent = isPt ? 'Redefinir' : 'Reset';
  const saveBtn = rec.widgets.get('save');
  if (saveBtn) saveBtn.textContent = isPt ? 'Salvar' : 'Save';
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
      const leftGrp = document.createElement('span');
      leftGrp.style.display = 'inline-flex';
      leftGrp.style.alignItems = 'center';
      leftGrp.style.gap = '6px';
      if (rec.isPakXml) {
        const rowPrefKey = `aion_attr_prefs_${getCharStorageSuffix(renderer, ch)}`;
        const savedPrefs = (renderer._profileAttrPrefs instanceof Map ? renderer._profileAttrPrefs.get(rowPrefKey) : null) || readJsonStorage(rowPrefKey, null);
        const chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.dataset.attrKey = k;
        chk.checked = savedPrefs && k in savedPrefs ? Boolean(savedPrefs[k]) : true;
        chk.className = 'cry-attr-row-check';
        leftGrp.appendChild(chk);
      }
      const kEl = document.createElement('span');
      kEl.className = 'cry-pak-stat-key';
      kEl.textContent = k;
      leftGrp.appendChild(kEl);
      const vEl = document.createElement('span');
      vEl.className = 'cry-pak-stat-val';
      vEl.textContent = v;
      row.appendChild(leftGrp);
      row.appendChild(vEl);
      wrap.appendChild(row);
    }
  }
  host.appendChild(wrap);

  // Dock cleanly beside Profile [P] window
  const profWin = renderer._gameplayWindows?.get('cry-ui-profile-window')?.el;
  if (profWin && typeof window !== 'undefined' && !rec.el.classList?.contains?.('aion-mob-sheet')) {
    const vw = window.innerWidth || 1280;
    const pL = parseFloat(profWin.style.left) || 200;
    const pT = parseFloat(profWin.style.top) || 40;
    const pW = parseFloat(profWin.style.width) || 686;
    const aW = parseFloat(rec.el.style.width) || 320;
    rec.el.style.left = `${pL + pW + 8 + aW <= vw ? pL + pW + 8 : Math.max(8, pL - aW - 8)}px`;
    rec.el.style.top = `${pT}px`;
  }
  return rec.el;
}

export function toggleEquipmentSetsPopover(renderer, anchorEl, isPt = false) {
  if (typeof document === 'undefined') return false;
  const winId = 'cry-ui-equip-sets-window';
  if (renderer._gameplayWindows?.has(winId)) {
    renderer.closeGameplayWindow(winId);
    return false;
  }
  // Prefer authentic native ui/game/equipment_change_dialog.xml when available
  const hasXml = Boolean(renderer.wasm?.uiScreens?.equipmentChangeDialog?.tree || renderer.wasm?.decodeXmlFromPakAsync);
  if (hasXml && typeof renderer._createPakDialogWindow === 'function') {
    const titleRaw = renderer._cleanDisplayText?.(renderer.tr?.('STR_EQUIPMENT_CHANGE_DIALOG'));
    const title = (titleRaw && !/^STR_/i.test(titleRaw))
      ? titleRaw
      : (isPt ? 'Conjuntos de Equipamento' : 'Equipment Sets');
    const rec = renderer._createPakDialogWindow(
      winId,
      'equipmentChangeDialog',
      'ui/game/equipment_change_dialog.xml',
      title,
      {
        fallbackWidth: 710,
        fallbackHeight: 747,
        onAsyncHydrated: () => toggleEquipmentSetsPopover(renderer, anchorEl, isPt)
      }
    );
    if (rec) {
      const portraitHost = rec.widgets.get('portrait');
      if (portraitHost?._portraitCanvas) {
        renderer.scene?.captureCharacterPortraitTo2D?.(portraitHost._portraitCanvas);
      }
      const listHost = rec.widgets.get('set_list') || rec.widgets.get('equipment_list') || rec.bodyHost;
      if (listHost && !rec.widgets.get('set_list')) {
        const bar = document.createElement('div');
        bar.style.position = 'absolute';
        bar.style.left = '14px';
        bar.style.top = '18px';
        bar.style.width = '216px';
        bar.style.display = 'flex';
        bar.style.flexDirection = 'column';
        bar.style.gap = '6px';
        bar.style.zIndex = '8';
        const activeSet = renderer._activeEquipSet || 1;
        const savedSets = loadSavedEquipmentSets(renderer);
        for (const setIdx of [1, 2, 3]) {
          const rowDiv = document.createElement('div');
          rowDiv.style.cssText = 'display:flex;gap:4px;';
          const savedCount = Array.isArray(savedSets[String(setIdx)]) ? savedSets[String(setIdx)].length : 0;
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.style.flex = '1';
          btn.className = `cry-pak-action-btn${activeSet === setIdx ? ' active' : ''}`;
          btn.textContent = isPt
            ? `Conjunto ${setIdx} (${savedCount})${activeSet === setIdx ? ' *' : ''}`
            : `Set ${setIdx} (${savedCount})${activeSet === setIdx ? ' *' : ''}`;
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            renderer._activeEquipSet = setIdx;
            const res = applySavedEquipmentSet(renderer, setIdx);
            renderer.appendChatMessage?.({
              message: res.totalSaved === 0
                ? (isPt ? `Conjunto ${setIdx} vazio. Clique em Salvar para gravar o equipamento atual.` : `Set ${setIdx} is empty. Click Save to store equipped gear.`)
                : (isPt ? `Conjunto ${setIdx} aplicado (${res.equippedSent} item(ns) enviados via CM_EQUIP_ITEM).` : `Set ${setIdx} applied (${res.equippedSent} item(s) sent via CM_EQUIP_ITEM).`)
            });
            renderer.closeGameplayWindow(winId);
          });
          const saveSetBtn = document.createElement('button');
          saveSetBtn.type = 'button';
          saveSetBtn.className = 'cry-pak-action-btn';
          saveSetBtn.textContent = isPt ? 'Salvar' : 'Save';
          saveSetBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const stored = saveCurrentEquipmentSet(renderer, setIdx);
            btn.textContent = isPt ? `Conjunto ${setIdx} (${stored.length})` : `Set ${setIdx} (${stored.length})`;
          });
          rowDiv.append(btn, saveSetBtn);
          bar.appendChild(rowDiv);
        }
        listHost.appendChild(bar);
      }
      return true;
    }
  }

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
