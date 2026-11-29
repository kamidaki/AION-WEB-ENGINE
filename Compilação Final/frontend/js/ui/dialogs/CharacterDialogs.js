// frontend/js/ui/dialogs/CharacterDialogs.js
// Authentic PAK XML gameplay windows for Inventory/Cube, Character Profile/Equipment, Skillbook, SkillDic & Quests.

import { renderItemViewSlot } from '../CryPakDialogChrome.js';

export const characterDialogMethods = {
  toggleInventoryWindow() {
    if (this._gameplayWindows?.has('cry-ui-inventory-window')) {
      this.closeGameplayWindow('cry-ui-inventory-window');
      return false;
    }
    return Boolean(this.renderInventoryWindow(this._inventoryTab || 'all'));
  },

  renderInventoryWindow(tab = 'all') {
    this._inventoryTab = tab;
    const rec = this._createPakDialogWindow(
      'cry-ui-inventory-window',
      'inventoryDialog',
      'ui/game/inventory_dialog.xml',
      this._cleanDisplayText(this.tr('STR_INVENTORY_DIALOG')) || 'Cubo / Inventario',
      {
        fallbackWidth: 424,
        fallbackHeight: 448,
        skipNames: new Set(['extend', 'extend_lock1', 'extend_lock2', 'button0']),
        tabs: [
          { key: 'all', label: 'Todos' },
          { key: 'equip', label: 'Equipamentos' },
          { key: 'consume', label: 'Consumiveis' }
        ],
        activeTab: tab,
        onTabChange: (nextTab) => this.renderInventoryWindow(nextTab),
        onButtonClick: (item) => {
          if (item.name === 'sort') this.renderInventoryWindow(this._inventoryTab || 'all');
        },
        onAsyncHydrated: () => this.renderInventoryWindow(this._inventoryTab || 'all')
      }
    );
    if (!rec) return null;

    const allItems = [...(this.protocol?.inventoryItems?.values?.() || [])]
      .filter((it) => Number(it.templateId) !== 182400001);
    const filtered = allItems.filter((it) => {
      const tpl = this.wasm?.lookupItemById?.(it.templateId) || null;
      if (tab === 'equip') {
        return Number(it.allowedSlot1 || 0) > 0 || Boolean(tpl?.armorType) || Number(tpl?.maxDamage || 0) > 0 || Number(tpl?.physicalDefend || 0) > 0;
      }
      if (tab === 'consume') {
        return Number(it.allowedSlot1 || 0) === 0 && !tpl?.armorType && !Number(tpl?.maxDamage || 0);
      }
      return true;
    });

    const listHost = rec.widgets.get('list0') || rec.widgets.get('inv_scrollable') || rec.bodyHost;
    this._clearDialogHost(rec, listHost);

    const cubeCap = Math.max(27, Number(this.protocol?.cubeSize || 27));
    const slotGrid = document.createElement('div');
    slotGrid.className = 'cry-pak-cube-grid';

    const bySlot = new Map();
    const unslotted = [];
    for (const it of filtered) {
      const s = Number(it.slot);
      if (Number.isInteger(s) && s >= 0 && s < cubeCap && !bySlot.has(s)) bySlot.set(s, it);
      else unslotted.push(it);
    }
    let nextUn = 0;
    const displaySlots = Math.min(cubeCap, 108);
    for (let idx = 0; idx < displaySlots; idx++) {
      let it = bySlot.get(idx) || null;
      if (!it && nextUn < unslotted.length) it = unslotted[nextUn++];

      const slotEl = document.createElement('div');
      slotEl.className = 'cry-pak-itemview cry-pak-cube-slot';
      if (!it) {
        renderItemViewSlot(this, slotEl, { filled: false, preset: 'v3_itemview' });
        slotGrid.appendChild(slotEl);
        continue;
      }

      const tpl = this.wasm?.lookupItemById?.(it.templateId) || null;
      const dispName = this._resolveItemDisplayName(it.templateId);
      const isEquipable = Number(it.allowedSlot1 || 0) > 0 || Boolean(tpl?.armorType) || Number(tpl?.maxDamage || 0) > 0 || Number(tpl?.physicalDefend || 0) > 0;

      renderItemViewSlot(this, slotEl, {
        filled: true,
        label: dispName,
        shortLabel: dispName.slice(0, 4),
        iconName: tpl?.iconName || '',
        count: Number(it.count || 1),
        enchantLevel: Number(it.enchantLevel || 0),
        tooltip: `${it.enchantLevel > 0 ? `+${it.enchantLevel} ` : ''}${dispName} (x${it.count || 1})`,
        preset: 'v3_itemview',
        onDblClick: () => {
          if (isEquipable) this.protocol?.sendEquipItem?.(0, it.allowedSlot1 || 1, it.objectId, 0);
          else this.protocol?.sendUseItem?.(it.objectId, 0, 0, 0);
        }
      });

      const actBtn = document.createElement('button');
      actBtn.type = 'button';
      actBtn.className = 'cry-pak-slot-action cry-ui-mini-btn';
      actBtn.textContent = isEquipable ? 'Equipar' : 'Usar';
      actBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isEquipable) this.protocol?.sendEquipItem?.(0, it.allowedSlot1 || 1, it.objectId, 0);
        else this.protocol?.sendUseItem?.(it.objectId, 0, 0, 0);
      });
      slotEl.appendChild(actBtn);
      slotGrid.appendChild(slotEl);
    }

    listHost.appendChild(slotGrid);

    const kinahFmt = Number(this.protocol?.kinah || 0).toLocaleString('pt-BR');
    this._setStaticWidgetText(rec.widgets, 'slot_count', `${allItems.length} / ${cubeCap}`);
    this._setStaticWidgetText(rec.widgets, 'money', kinahFmt);
    this._setStaticWidgetText(rec.widgets, 'my_money', '0');
    for (const mKey of ['money', 'my_money']) {
      const mEl = rec.widgets.get(mKey);
      if (mEl) {
        mEl.style.justifyContent = 'flex-end';
        mEl.style.paddingLeft = '24px';
        mEl.style.paddingRight = '8px';
        mEl.style.boxSizing = 'border-box';
        const inner = mEl.querySelector?.('.cry-ui-widget-text');
        if (inner) {
          inner.style.justifyContent = 'flex-end';
          inner.style.paddingRight = '6px';
        }
      }
    }
    if (rec.footer) rec.footer.textContent = `Espaco: ${allItems.length} / ${cubeCap}   |   Kinah: ${kinahFmt}`;
    return rec.el;
  },

  // ---------- 2. Profile / Character Info ('P' -> ui/game/v3_player_info_dialog.xml) ----------
  toggleProfileWindow(initialTabIdx = 0) {
    if (this._gameplayWindows?.has('cry-ui-profile-window')) {
      this.closeGameplayWindow('cry-ui-profile-window');
      return false;
    }
    return Boolean(this.renderProfileWindow(initialTabIdx));
  },

  renderProfileWindow(initialTabIdx = 0) {
    const ch = this.protocol?.selectedChar || {};
    const stats = this.protocol?.playerStats || this._lastStats || {};
    const rec = this._createPakDialogWindow(
      'cry-ui-profile-window',
      'playerInfoDialog',
      'ui/game/v3_player_info_dialog.xml',
      this._cleanDisplayText(this.tr('STR_PLAYER_INFO_DIALOG')) || `Perfil - ${ch.name || 'Personagem'}`,
      {
        fallbackWidth: 686,
        fallbackHeight: 747,
        onAsyncHydrated: () => this.renderProfileWindow(initialTabIdx)
      }
    );
    if (!rec) return null;
    if (initialTabIdx > 0) rec.activateTab(initialTabIdx);

    const portraitHost = rec.widgets.get('portrait');
    if (portraitHost?._portraitCanvas) {
      this.scene?.captureCharacterPortraitTo2D?.(portraitHost._portraitCanvas);
    }

    const clsName = this.wasm?.resolveClassDisplayNameSync?.(ch.classId) || '';
    this._setStaticWidgetText(rec.widgets, 'char_nameguild', ch.name || 'Daeva');
    this._setStaticWidgetText(rec.widgets, 'char_levelclass', `Lv.${stats.level || ch.level || 1} ${clsName}`.trim());

    const slotDefs = [
      { widget: 'equip_rhand', mask: 1, label: 'Mao Principal' },
      { widget: 'equip_lhand', mask: 2, label: 'Mao Secundaria' },
      { widget: 'equip_head', mask: 4, label: 'Elmo' },
      { widget: 'equip_torso', mask: 8, label: 'Armadura' },
      { widget: 'equip_leg', mask: 4096, label: 'Calcas' },
      { widget: 'equip_sleeve', mask: 2048, label: 'Ombros' },
      { widget: 'equip_glove', mask: 16, label: 'Luvas' },
      { widget: 'equip_foot', mask: 32, label: 'Botas' },
      { widget: 'equip_lear', mask: 64, label: 'Brinco Esq.' },
      { widget: 'equip_rear', mask: 128, label: 'Brinco Dir.' },
      { widget: 'equip_neck', mask: 1024, label: 'Colar' },
      { widget: 'equip_lfinger', mask: 256, label: 'Anel Esq.' },
      { widget: 'equip_rfinger', mask: 512, label: 'Anel Dir.' },
      { widget: 'equip_waist', mask: 65536, label: 'Cinto' },
      { widget: 'equip_wing', mask: 32768, label: 'Asas' },
      { widget: 'equip_lbattery', mask: 16384, label: 'Power Shard E.' },
      { widget: 'equip_rbattery', mask: 8192, label: 'Power Shard D.' }
    ];

    const equippedList = [...(this.protocol?.equippedItems?.values?.() || [])];
    if (Array.isArray(ch.visibleItems)) {
      for (const vi of ch.visibleItems) {
        const tid = Number(vi?.itemId || vi?.templateId || 0);
        const smask = Number(vi?.slot || vi?.equippedSlotMask || 0);
        if (!tid || !smask) continue;
        if (!equippedList.some((e) => (Number(e.equippedSlotMask || e.slot || 0) & smask) !== 0)) {
          equippedList.push({ objectId: 0, templateId: tid, equippedSlotMask: smask, enchantLevel: Number(vi?.enchant || 0), _fromVisible: true });
        }
      }
    }
    const fallbackGrid = !rec.isPakXml ? document.createElement('div') : null;
    if (fallbackGrid) fallbackGrid.className = 'cry-pak-cube-grid';

    let gearAtk = 0, gearDef = 0, gearMBoost = 0, gearMRes = 0, gearAcc = 0, gearCrit = 0, gearEva = 0;
    for (const def of slotDefs) {
      const eq = equippedList.find((it) => (Number(it.equippedSlotMask || it.slot || 0) & def.mask) !== 0) || null;
      const tpl = eq ? (this.wasm?.lookupItemById?.(eq.templateId) || null) : null;
      if (tpl) {
        gearAtk += Number(tpl.maxDamage || tpl.minDamage || 0);
        gearDef += Number(tpl.physicalDefend || 0);
        gearMBoost += Number(tpl.magicalSkillBoost || 0);
        gearMRes += Number(tpl.magicalResist || 0);
        gearAcc += Number(tpl.hitAccuracy || 0);
        gearCrit += Number(tpl.critical || 0);
        gearEva += Number(tpl.dodge || 0);
      }
      const slotEl = rec.widgets.get(def.widget) || document.createElement('div');
      slotEl.classList?.add?.('cry-pak-equip-slot', 'cry-ui-item-card');
      slotEl.dataset.equipMask = String(def.mask);

      if (eq) {
        const nm = this._resolveItemDisplayName(eq.templateId);
        renderItemViewSlot(this, slotEl, {
          filled: true,
          label: nm,
          shortLabel: nm.slice(0, 4),
          iconName: tpl?.iconName || '',
          enchantLevel: Number(eq.enchantLevel || 0),
          tooltip: `${def.label}: ${nm}${eq.objectId ? ' (Clique para desequipar)' : ''}`,
          onClick: eq.objectId ? () => this.protocol?.sendEquipItem?.(1, def.mask, eq.objectId, 0) : null
        });
        if (eq.objectId) {
          const unBtn = document.createElement('button');
          unBtn.type = 'button';
          unBtn.className = 'cry-pak-slot-action cry-ui-mini-btn';
          unBtn.textContent = 'Desequipar';
          unBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.protocol?.sendEquipItem?.(1, def.mask, eq.objectId, 0);
          });
          slotEl.appendChild(unBtn);
        }
      } else {
        slotEl.title = `${def.label}: (Vazio)`;
        if (!rec.isPakXml) {
          slotEl.textContent = def.label;
        }
      }
      if (fallbackGrid) fallbackGrid.appendChild(slotEl);
    }
    if (fallbackGrid) rec.bodyHost.appendChild(fallbackGrid);

    // Fix corrupted BRA Combat Talent header & clear empty Stigma placeholder strings
    const leftHeader = rec.widgets.get('status_left_page0');
    if (leftHeader) {
      for (const tx of leftHeader.querySelectorAll?.('.cry-ui-widget-text') || []) {
        if (/Kinah|milh/i.test(tx.textContent || '')) tx.textContent = 'Talento de Combate';
      }
    }
    for (let si = 1; si <= 13; si++) {
      const sd = rec.widgets.get(`stigma_stone_desc_${si}`);
      if (sd) this._setStaticWidgetText(rec.widgets, `stigma_stone_desc_${si}`, '');
    }

    const lv = Math.max(1, Number(stats.level || ch.level || 1));
    const statHost = rec.widgets.get('status_page_grid') || rec.bodyHost;
    if (rec.isPakXml && statHost !== rec.bodyHost) statHost.innerHTML = '';
    const statRows = [
      ['HP', `${stats.hp ?? 0} / ${stats.maxHp ?? 0}`],
      ['MP', `${stats.mp ?? 0} / ${stats.maxMp ?? 0}`],
      ['DP', `${stats.dp ?? 0} / ${stats.maxDp ?? 4000}`],
      ['Ataque Físico', String(stats.mainHandPhysAttack ?? (18 + lv * 3 + gearAtk))],
      ['Precisão', String(stats.mainHandAccuracy ?? (210 + lv * 14 + gearAcc))],
      ['Crítico Físico', String(stats.mainHandPhysCrit ?? (22 + lv * 2 + gearCrit))],
      ['Poder Mágico', String(stats.magicBoost ?? (45 + lv * 8 + gearMBoost))],
      ['Precisão Mágica', String(stats.magicAcc ?? (190 + lv * 12))],
      ['Defesa Física', String(stats.physDef ?? (65 + lv * 10 + gearDef))],
      ['Evasão', String(stats.evasion ?? (180 + lv * 10 + gearEva))],
      ['Resistência Mág.', String(stats.magicResist ?? (175 + lv * 10 + gearMRes))],
      ['Velocidade', `${Number(stats.speed ?? 6.0).toFixed(1)}`]
    ];
    const statList = document.createElement('div');
    statList.className = 'cry-pak-stat-grid';
    for (const [k, v] of statRows) {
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
    statHost.appendChild(statList);
    if (rec.footer) rec.footer.textContent = `Equipados: ${equippedList.length} / ${slotDefs.length} slots`;
    return rec.el;
  },

  // ---------- 3. Skillbook ('K' -> ui/game/skill_dialog.xml + ui/game/skill_dic_dialog.xml) ----------
  toggleSkillbookWindow(tab = null) {
    if (this._gameplayWindows?.has('cry-ui-skillbook-window')) {
      this.closeGameplayWindow('cry-ui-skillbook-window');
      return false;
    }
    return Boolean(this.renderSkillbookWindow(tab || this._skillTab || 'active'));
  },

  renderSkillbookWindow(tab = 'active') {
    this._skillTab = tab;
    const rec = this._createPakDialogWindow(
      'cry-ui-skillbook-window',
      'skillDialog',
      'ui/game/skill_dialog.xml',
      this._cleanDisplayText(this.tr('STR_SKILL_DIALOG')) || 'Habilidades',
      {
        fallbackWidth: 430,
        fallbackHeight: 534,
        tabs: [
          { key: 'active', label: 'Ativas' },
          { key: 'passive', label: 'Passivas' },
          { key: 'chains', label: 'Cadeias' }
        ],
        activeTab: tab,
        onTabChange: (tabNameOrKey) => {
          if (tabNameOrKey === 'skill_tab_passive' || tabNameOrKey === 'passive') this._skillTab = 'passive';
          else if (tabNameOrKey === 'skill_tab_social') this._skillTab = 'social';
          else if (tabNameOrKey === 'chains') this._skillTab = 'chains';
          else this._skillTab = 'active';
          if (!rec.isPakXml) this.renderSkillbookWindow(this._skillTab);
        },
        onButtonClick: (item) => {
          if (item.name === 'open_skill_dic') this.toggleSkillDicWindow();
        },
        onAsyncHydrated: () => this.renderSkillbookWindow(this._skillTab || 'active')
      }
    );
    if (!rec) return null;

    const skills = [...(this.protocol?.learnedSkills?.values?.() || [])];
    const populateSkillList = (hostEl, filterFn, allowQuickbar = true) => {
      if (!hostEl) return;
      hostEl.innerHTML = '';
      const list = skills.filter(filterFn);
      if (list.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'cry-pak-empty';
        empty.textContent = 'Nenhuma habilidade aprendida nesta categoria.';
        hostEl.appendChild(empty);
        return;
      }
      for (const sk of list) {
        const tpl = this.wasm?.lookupSkillById?.(sk.skillId) || null;
        const rawSkillName = (tpl?.desc && this.wasm?.lookupString?.(tpl.desc)) || tpl?.name || `Skill #${sk.skillId}`;
        const nameStr = this._cleanDisplayText(rawSkillName).replace(/\s+(?:eu|i)$/i, ' I') || `Skill #${sk.skillId}`;
        const descLong = (tpl?.descLong && this._cleanDisplayText(this.wasm?.lookupString?.(tpl.descLong))) || '';
        const mpCost = Number(tpl?.costEnd ?? tpl?.costMp ?? 0) || 0;
        const rangeM = Number(tpl?.firstTargetValidDistance ?? tpl?.range ?? 0) || 0;
        const cdSec = (Number(tpl?.delayTimeMs ?? tpl?.cooldownMs ?? 0) || 0) / 1000;
        const castSec = (Number(tpl?.castingDelayMs ?? 0) || 0) / 1000;
        const row = document.createElement('div');
        row.className = 'cry-pak-list-row';
        row.title = [
          `${nameStr} (Nv ${sk.level || 1})`,
          descLong,
          `MP: ${mpCost} | Alcance: ${rangeM}m | Conjuração: ${castSec > 0 ? `${castSec.toFixed(1)}s` : 'Instantânea'} | Recarga: ${cdSec.toFixed(1)}s`
        ].filter(Boolean).join('\n');

        const iconBox = document.createElement('div');
        iconBox.className = 'cry-pak-itemview cry-pak-row-icon';
        renderItemViewSlot(this, iconBox, {
          filled: true,
          label: nameStr,
          shortLabel: nameStr.slice(0, 3),
          iconName: tpl?.iconName || '',
          preset: 'v3_itemview'
        });

        const info = document.createElement('div');
        info.className = 'cry-pak-row-info';
        const nm = document.createElement('div');
        nm.className = 'cry-pak-row-title';
        nm.textContent = `${nameStr} (Nv ${sk.level || 1})`;
        const meta = document.createElement('div');
        meta.className = 'cry-pak-row-meta';
        const castLbl = castSec > 0 ? `${castSec.toFixed(1)}s` : 'Inst.';
        meta.textContent = `MP: ${mpCost} | Alcance: ${rangeM}m | Conj.: ${castLbl} | Recarga: ${cdSec.toFixed(1)}s`;
        info.appendChild(nm);
        info.appendChild(meta);

        row.appendChild(iconBox);
        row.appendChild(info);

        if (allowQuickbar) {
          const acts = document.createElement('div');
          acts.className = 'cry-pak-row-actions';
          const castBtn = document.createElement('button');
          castBtn.type = 'button';
          castBtn.className = 'cry-pak-mini-btn cry-ui-mini-btn';
          castBtn.textContent = 'Usar';
          castBtn.addEventListener('click', () => {
            this.protocol?.sendCastSpell?.({
              spellId: sk.skillId,
              level: sk.level || 1,
              targetType: 0,
              targetObjectId: Number(this.protocol?.selectedTarget?.objectId || this.scene?.selectedTargetObjectId || 0)
            });
          });
          const addBarBtn = document.createElement('button');
          addBarBtn.type = 'button';
          addBarBtn.className = 'cry-pak-mini-btn cry-ui-mini-btn';
          addBarBtn.textContent = '+ Barra';
          addBarBtn.addEventListener('click', () => {
            this._initQuickbarsState();
            const idx = this._quickbars[0].findIndex((s, i) => i > 0 && !s);
            if (idx >= 0) {
              this._quickbars[0][idx] = {
                type: 'skill',
                skillId: sk.skillId,
                level: sk.level || 1,
                label: nameStr,
                shortLabel: nameStr.slice(0, 5),
                iconName: tpl?.iconName || '',
                range: Number(tpl?.range || 25),
                cooldownMs: Number(tpl?.cooldownMs || 0)
              };
              this._refreshQuickbarSlots();
            }
          });
          acts.appendChild(castBtn);
          acts.appendChild(addBarBtn);
          row.appendChild(acts);
        }
        hostEl.appendChild(row);
      }
    };

    if (rec.isPakXml) {
      populateSkillList(rec.widgets.get('active_skill_list'), (sk) => {
        const tpl = this.wasm?.lookupSkillById?.(sk.skillId);
        return String(tpl?.activationAttribute || '').toLowerCase() !== 'passive';
      }, true);
      populateSkillList(rec.widgets.get('passive_skill_list'), (sk) => {
        const tpl = this.wasm?.lookupSkillById?.(sk.skillId);
        return String(tpl?.activationAttribute || '').toLowerCase() === 'passive';
      }, false);
      if (tab === 'passive') rec.activateTab(1);
      else if (tab === 'social') rec.activateTab(3);
    } else {
      populateSkillList(rec.bodyHost, (sk) => {
        const tpl = this.wasm?.lookupSkillById?.(sk.skillId);
        const isPassive = String(tpl?.activationAttribute || '').toLowerCase() === 'passive';
        if (tab === 'passive') return isPassive;
        if (tab === 'chains') return Boolean(tpl?.preChainCategory || tpl?.chainCategory);
        return !isPassive;
      }, tab !== 'passive');
      if (rec.footer) rec.footer.textContent = `Total aprendidas: ${skills.length}`;
    }
    return rec.el;
  },

  toggleSkillDicWindow(forceOpen = false) {
    if (!forceOpen && this._gameplayWindows?.has('cry-ui-skilldic-window')) {
      this.closeGameplayWindow('cry-ui-skilldic-window');
      return false;
    }
    const rec = this._createPakDialogWindow(
      'cry-ui-skilldic-window',
      'skillDicDialog',
      'ui/game/skill_dic_dialog.xml',
      this._cleanDisplayText(this.tr('STR_SKILL_DIC_DIALOG')) || 'Cadeias de Habilidades',
      { fallbackWidth: 813, fallbackHeight: 534, onAsyncHydrated: () => this.toggleSkillDicWindow(true) }
    );
    if (!rec) return false;
    // Dock Skill Information cleanly to the left of Skills [K] (Aion0030 parity)
    const sbWin = this._gameplayWindows?.get('cry-ui-skillbook-window')?.el;
    if (sbWin && typeof window !== 'undefined') {
      const vw = window.innerWidth || 1280;
      const dicW = parseFloat(rec.el.style.width) || 720;
      const sbW = parseFloat(sbWin.style.width) || 430;
      const startX = Math.max(10, Math.round((vw - (dicW + sbW + 8)) * 0.5));
      rec.el.style.left = `${startX}px`;
      sbWin.style.left = `${Math.min(vw - sbW - 10, startX + dicW + 8)}px`;
    }
    const chainHost = rec.widgets.get('chainskill_list') || rec.bodyHost;
    this._clearDialogHost(rec, chainHost);
    const skills = [...(this.protocol?.learnedSkills?.values?.() || [])];
    const chainSkills = skills.filter((sk) => {
      const tpl = this.wasm?.lookupSkillById?.(sk.skillId);
      return Boolean(tpl?.chainCategory || tpl?.preChainCategory);
    });
    const listWrap = document.createElement('div');
    listWrap.className = 'cry-pak-list-stack';
    listWrap.style.paddingTop = '28px';
    if (chainSkills.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'cry-pak-empty';
      empty.textContent = 'Cadeias de habilidades da classe serão exibidas conforme evoluir.';
      listWrap.appendChild(empty);
    } else {
      for (const sk of chainSkills) {
        const tpl = this.wasm?.lookupSkillById?.(sk.skillId);
        const rawNm = (tpl?.desc && this.wasm?.lookupString?.(tpl.desc)) || tpl?.name || `Skill #${sk.skillId}`;
        const dispNm = this._cleanDisplayText(rawNm).replace(/\s+(?:eu|i)$/i, ' I') || `Skill #${sk.skillId}`;
        const row = document.createElement('div');
        row.className = 'cry-pak-chain-row';
        const ic = document.createElement('div');
        ic.className = 'cry-pak-itemview cry-pak-row-icon';
        renderItemViewSlot(this, ic, { filled: true, label: dispNm, iconName: tpl?.iconName || '', preset: 'v3_itemview' });
        const lbl = document.createElement('span');
        lbl.className = 'cry-pak-row-title';
        lbl.textContent = `${dispNm} (Nv ${sk.level || 1})`;
        const arrow = document.createElement('span');
        arrow.className = 'cry-pak-chain-arrow';
        const nextChains = (tpl?.chainCategory && this.wasm?.chainQueryNext)
          ? (this.wasm.chainQueryNext(tpl.chainCategory, this.protocol?.selectedChar?.classId || 0, 0) || [])
          : [];
        const nextNm = nextChains[0]
          ? this._cleanDisplayText((this.wasm?.lookupSkillById?.(nextChains[0].skillId)?.desc && this.wasm?.lookupString?.(this.wasm.lookupSkillById(nextChains[0].skillId).desc)) || nextChains[0].name || '').replace(/\s+(?:eu|i)$/i, ' I')
          : '';
        arrow.textContent = nextNm ? `→ ${nextNm}` : (tpl?.chainLevel > 1 ? `Cadeia Nv.${tpl.chainLevel}` : 'Habilidade Inicial');
        row.appendChild(ic);
        row.appendChild(lbl);
        row.appendChild(arrow);
        listWrap.appendChild(row);
      }
    }
    chainHost.appendChild(listWrap);
    return true;
  },

  // ---------- 4. Quest Journal ('J' -> ui/game/v3_quest_dialog.xml) ----------
  toggleQuestWindow() {
    if (this._gameplayWindows?.has('cry-ui-quest-window')) {
      this.closeGameplayWindow('cry-ui-quest-window');
      return false;
    }
    return Boolean(this.renderQuestWindow(this._questTab || 'active'));
  },

  renderQuestWindow(tab = 'active') {
    this._questTab = tab;
    let selectedQuestId = this._selectedQuestId || 0;
    const rec = this._createPakDialogWindow(
      'cry-ui-quest-window',
      'questDialog',
      'ui/game/v3_quest_dialog.xml',
      this._cleanDisplayText(this.tr('STR_QUEST_DIALOG')) || 'Diario de Missoes',
      {
        fallbackWidth: 966,
        fallbackHeight: 634,
        tabs: [
          { key: 'active', label: 'Ativas' },
          { key: 'completed', label: 'Completas' },
          { key: 'nearby', label: 'Proximas' }
        ],
        activeTab: tab,
        onTabChange: (nextTab) => {
          if (nextTab === 'quest_tab_world') this.renderQuestWindow('active');
          else if (nextTab === 'quest_tab_common') this.renderQuestWindow('completed');
          else if (nextTab === 'quest_tab_task') this.renderQuestWindow('nearby');
          else this.renderQuestWindow(nextTab);
        },
        onButtonClick: (item) => {
          if (item.name === 'giveup' && selectedQuestId > 0) {
            this.protocol?.sendDeleteQuest?.(selectedQuestId);
          }
        },
        onAsyncHydrated: () => this.renderQuestWindow(this._questTab || 'active')
      }
    );
    if (!rec) return null;

    const list = tab === 'completed'
      ? [...(this.protocol?.completedQuests?.values?.() || [])]
      : (tab === 'nearby'
        ? [...(this.protocol?.nearbyQuests?.values?.() || [])]
        : [...(this.protocol?.activeQuests?.values?.() || [])]);

    const listHost = rec.widgets.get('list') || rec.widgets.get('working_list') || rec.bodyHost;
    const summaryHost = rec.widgets.get('quest_summary') || null;
    this._clearDialogHost(rec, listHost);

    const showSummary = (q) => {
      if (!summaryHost) return;
      summaryHost.innerHTML = '';
      if (!q) return;
      selectedQuestId = q.questId;
      this._selectedQuestId = q.questId;
      const meta = this.wasm?.lookupQuestById?.(q.questId) || null;
      const titleStr = this._cleanDisplayText((meta?.desc && this.wasm?.lookupString?.(meta.desc)) || meta?.name) || `Missão #${q.questId}`;
      const bodyStr = this._cleanDisplayText(
        (meta?.desc && this.wasm?.lookupString?.(`${meta.desc}_SUMMARY`))
        || (meta?.desc && this.wasm?.lookupString?.(`STR_QUEST_SUMMARY_${q.questId}`))
        || ''
      );
      const h = document.createElement('div');
      h.className = 'cry-pak-quest-parchment-title';
      h.textContent = titleStr;
      const p = document.createElement('div');
      p.className = 'cry-pak-quest-parchment-body';
      p.textContent = bodyStr || (Number(q.status) === 4
        ? 'Objetivo concluído! Fale com o NPC indicado para entregar a missão e receber sua recompensa.'
        : `Acompanhe o marcador da missão no mapa para avançar na etapa atual (Etapa ${q.vars || 0}).`);
      summaryHost.appendChild(h);
      summaryHost.appendChild(p);
      const rew = document.createElement('div');
      rew.className = 'cry-pak-quest-reward-box';
      const xpVal = Number(meta?.rewardExp1 || meta?.expReward || 0);
      const kinahVal = Number(meta?.rewardGold1 || meta?.kinahReward || 0);
      rew.textContent = xpVal > 0 || kinahVal > 0
        ? `Recompensa: ${xpVal > 0 ? `${xpVal.toLocaleString('pt-BR')} XP` : ''}${xpVal > 0 && kinahVal > 0 ? '  |  ' : ''}${kinahVal > 0 ? `${kinahVal.toLocaleString('pt-BR')} Kinah` : ''}`
        : `Missão #${q.questId} · ${meta?.fMission ? 'Campanha Principal' : 'Missão de Zona'}`;
      summaryHost.appendChild(rew);
    };

    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'cry-pak-empty';
      empty.textContent = 'Nenhuma missao nesta lista.';
      listHost.appendChild(empty);
    } else {
      for (const q of list) {
        const meta = this.wasm?.lookupQuestById?.(q.questId) || null;
        const titleStr = (meta?.desc && this.wasm?.lookupString?.(meta.desc)) || meta?.name || `Missao #${q.questId}`;
        const row = document.createElement('div');
        row.className = 'cry-pak-list-row';
        row.addEventListener('click', () => showSummary(q));

        const infoWrap = document.createElement('div');
        infoWrap.className = 'cry-pak-row-info';
        const nm = document.createElement('div');
        nm.className = 'cry-pak-row-title';
        nm.textContent = `${meta?.fMission ? '[Campanha] ' : ''}${titleStr}`;
        const info = document.createElement('div');
        info.className = 'cry-pak-row-meta';
        if (tab === 'active') {
          info.textContent = `ID ${q.questId} | ${Number(q.status) === 4 ? 'Pronta para entrega' : `Passo ${q.vars || 0}`}`;
        } else if (tab === 'completed') {
          info.textContent = `ID ${q.questId} | Concluida (${q.completeCount || 1}x)`;
        } else {
          info.textContent = `ID ${q.questId} | ${(q.upcoming || q.lockedSoon) ? 'Requisito pendente' : 'Disponivel'}`;
        }
        infoWrap.appendChild(nm);
        infoWrap.appendChild(info);
        row.appendChild(infoWrap);

        if (tab === 'active') {
          const abBtn = document.createElement('button');
          abBtn.type = 'button';
          abBtn.className = 'cry-pak-mini-btn cry-ui-mini-btn';
          abBtn.textContent = 'Abandonar';
          abBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.protocol?.sendDeleteQuest?.(q.questId);
          });
          row.appendChild(abBtn);
        }
        listHost.appendChild(row);
      }
      showSummary(list[0]);
    }
    this._setStaticWidgetText(rec.widgets, 'working_text1', `${this.protocol?.activeQuests?.size || 0} / 40`);
    if (rec.footer) rec.footer.textContent = `Ativas: ${this.protocol?.activeQuests?.size || 0} | Completas: ${this.protocol?.completedQuests?.size || 0}`;
    return rec.el;
  },

  refreshQuestTracker() {
    const tracker = this._questTrackerEl;
    if (!tracker) return;
    const active = [...(this.protocol?.activeQuests?.values?.() || [])].slice(0, 5);
    tracker.innerHTML = '';
    const hdr = document.createElement('div');
    hdr.className = 'cry-pak-tracker-header';
    hdr.textContent = `Missoes (${active.length})`;
    tracker.appendChild(hdr);
    if (active.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'cry-pak-tracker-empty';
      empty.textContent = 'Nenhuma missao ativa.';
      tracker.appendChild(empty);
      return;
    }
    for (const q of active) {
      const meta = this.wasm?.lookupQuestById?.(q.questId) || null;
      const titleStr = (meta?.desc && this.wasm?.lookupString?.(meta.desc)) || meta?.name || `Quest #${q.questId}`;
      const line = document.createElement('div');
      line.className = 'cry-pak-tracker-line';
      line.textContent = `${Number(q.status) === 4 ? '[?] ' : '- '}${titleStr}`;
      tracker.appendChild(line);
    }
  }

  // ---------- 5. NPC HTML Dialog (ui/game/dlg_dialog.xml — safe DOM nodes, zero innerHTML) ----------
};
