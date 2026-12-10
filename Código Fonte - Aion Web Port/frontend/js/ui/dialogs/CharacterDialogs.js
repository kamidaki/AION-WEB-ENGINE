// frontend/js/ui/dialogs/CharacterDialogs.js
// Authentic PAK XML gameplay windows for Inventory/Cube, Character Profile/Equipment, Skillbook, SkillDic & Quests.

import { renderItemViewSlot } from '../CryPakDialogChrome.js';
import {
  applyNativeInventoryFitGrid,
  toggleDevaPassInventoryWindow,
  renderNativeQuestTrackerEntry
} from './NativeInventoryAndProfileHelper.js';
import {
  renderProfileStatTable,
  populateProfileCombatTalent,
  populateProfileSecondaryTabs,
  openDetailedAttributesModal,
  toggleEquipmentSetsPopover
} from './ProfileTabsRenderer.js';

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
    const isPt = /^(bra|pt(-br)?)$/i.test(/^mob$/i.test(this.wasm?.clientConfig?.activeLanguage || '') ? (this.wasm?.clientConfig?.desktopBaseLanguage || 'bra') : (this.wasm?.clientConfig?.activeLanguage || 'bra'));
    const invTitleRaw = this._cleanDisplayText(this.tr('STR_INVENTORY_DIALOG'));
    const baseInvTitle = (invTitleRaw && !/^STR_/i.test(invTitleRaw)) ? invTitleRaw : (isPt ? 'Inventário' : 'Inventory');
    const invTitle = `${baseInvTitle.replace(/\s*\[\s*I\s*\]\s*$/i, '')} [ I ]`;
    const invSkip = new Set(['charge_btn', 'button2', 'inv2', 'button3', 'inv3', 'button4', 'inv4']);
    const rec = this._createPakDialogWindow(
      'cry-ui-inventory-window',
      'inventoryDialog',
      'ui/game/inventory_dialog.xml',
      invTitle,
      {
        fallbackWidth: 424,
        fallbackHeight: 448,
        skipNames: invSkip,
        tabs: [
          { key: 'all', label: isPt ? 'Todos' : 'All' },
          { key: 'equip', label: isPt ? 'Equipamentos' : 'Equipment' },
          { key: 'consume', label: isPt ? 'Consumiveis' : 'Consumables' }
        ],
        activeTab: tab,
        onTabChange: (nextTab) => this.renderInventoryWindow(nextTab),
        onButtonClick: (item, btnEl) => {
          if (item.name === 'sort') {
            if (this.protocol?.inventoryItems instanceof Map && this.protocol.inventoryItems.size > 1) {
              const sorted = [...this.protocol.inventoryItems.entries()].sort(([, a], [, b]) => {
                const eqA = Number(a?.allowedSlot1 || 0) > 0 ? 0 : 1;
                const eqB = Number(b?.allowedSlot1 || 0) > 0 ? 0 : 1;
                return (eqA - eqB)
                  || (Number(a?.templateId || 0) - Number(b?.templateId || 0))
                  || (Number(a?.objectId || 0) - Number(b?.objectId || 0));
              });
              this.protocol.inventoryItems.clear();
              sorted.forEach(([k, v], idx) => {
                if (v && typeof v === 'object') v.slot = idx;
                this.protocol.inventoryItems.set(k, v);
              });
            }
            this.renderInventoryWindow(this._inventoryTab || 'all');
          }
          else if (item.name === 'inv_to_coin' || item.name === 'expand') {
            toggleDevaPassInventoryWindow(this, rec?.el || null);
          } else if (item.name === 'extend') {
            this.xmlUi?.triggerUiEffect?.('slotLocked', btnEl);
            if (typeof this.protocol?.sendExpandCube === 'function') {
              this.protocol.sendExpandCube();
            } else {
              this.appendChatMessage?.({
                message: isPt
                  ? 'Visite um Mestre de Cubo em Sanctum ou Pandaemonium para expandir o inventário.'
                  : 'Visit a Cube Artisan in Sanctum or Pandaemonium to expand your inventory.'
              });
            }
          }
        },
        onAsyncHydrated: () => this.renderInventoryWindow(this._inventoryTab || 'all')
      }
    );
    if (!rec) return null;

    const cubeCap = Math.max(27, Number(this.protocol?.cubeSize || 27));
    if (rec.isPakXml) {
      applyNativeInventoryFitGrid(this, rec, { cubeCap, isPt });
    }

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

    const slotGrid = document.createElement('div');
    slotGrid.className = 'cry-pak-cube-grid';
    if (rec.isPakXml) {
      const sc = rec.dialogRect?.scale || 1;
      const cellPx = Math.max(28, Math.round(40 * sc));
      const gapPx = Math.max(1, Math.round(2 * sc));
      slotGrid.style.gridTemplateColumns = `repeat(9, ${cellPx}px)`;
      slotGrid.style.gridAutoRows = `${cellPx}px`;
      slotGrid.style.gap = `${gapPx}px`;
      slotGrid.style.padding = `${Math.round(2 * sc)}px ${Math.round(5 * sc)}px`;
    }

    const bySlot = new Map();
    const unslotted = [];
    for (const it of filtered) {
      const s = Number(it.slot);
      if (Number.isInteger(s) && s >= 0 && s < cubeCap && !bySlot.has(s)) bySlot.set(s, it);
      else unslotted.push(it);
    }
    let nextUn = 0;
    const displaySlots = Math.min(cubeCap, 135);
    for (let idx = 0; idx < displaySlots; idx++) {
      let it = bySlot.get(idx) || null;
      if (!it && nextUn < unslotted.length) it = unslotted[nextUn++];

      const slotEl = document.createElement('div');
      slotEl.className = 'cry-pak-itemview cry-pak-cube-slot';
      if (!it) {
        renderItemViewSlot(this, slotEl, { filled: false, preset: 'v3_itemview' });
        this.inventoryController?.decorateInventorySlot?.(slotEl, null, null, idx, {});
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
      actBtn.textContent = isEquipable ? (isPt ? 'Equipar' : 'Equip') : (isPt ? 'Usar' : 'Use');
      actBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isEquipable) this.protocol?.sendEquipItem?.(0, it.allowedSlot1 || 1, it.objectId, 0);
        else this.protocol?.sendUseItem?.(it.objectId, 0, 0, 0);
      });
      slotEl.appendChild(actBtn);
      this.inventoryController?.decorateInventorySlot?.(slotEl, it, tpl, idx, { isEquipable });
      slotGrid.appendChild(slotEl);
    }

    listHost.appendChild(slotGrid);

    const kinahFmt = Number(this.protocol?.kinah || 0).toLocaleString(isPt ? 'pt-BR' : 'en-US');
    const qunaVal = Number(this.protocol?.qunaBalance?.balance ?? this.protocol?.qunaBalance?.paidQuna ?? 0);
    const qunaFmt = qunaVal.toLocaleString(isPt ? 'pt-BR' : 'en-US');
    this._setStaticWidgetText(rec.widgets, 'slot_count', `${allItems.length} / ${cubeCap}`);
    this._setStaticWidgetText(rec.widgets, 'money', kinahFmt);
    this._setStaticWidgetText(rec.widgets, 'my_money', qunaFmt);
    for (const mKey of ['money', 'my_money']) {
      const mEl = rec.widgets.get(mKey);
      if (mEl) {
        mEl.style.display = 'flex';
        mEl.style.alignItems = 'center';
        mEl.style.justifyContent = 'flex-end';
        mEl.style.paddingLeft = '28px';
        mEl.style.paddingRight = '8px';
        mEl.style.boxSizing = 'border-box';
        const inner = mEl.querySelector?.('.cry-ui-widget-text');
        if (inner) {
          inner.style.justifyContent = 'flex-end';
          inner.style.paddingLeft = '26px';
          inner.style.paddingRight = '6px';
        }
      }
    }
    if (rec.footer) rec.footer.textContent = isPt
      ? `Espaço: ${allItems.length} / ${cubeCap}   |   Kinah: ${kinahFmt}`
      : `Slots: ${allItems.length} / ${cubeCap}   |   Kinah: ${kinahFmt}`;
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
    const isPt = /^(bra|pt(-br)?)$/i.test(/^mob$/i.test(this.wasm?.clientConfig?.activeLanguage || '') ? (this.wasm?.clientConfig?.desktopBaseLanguage || 'bra') : (this.wasm?.clientConfig?.activeLanguage || 'bra'));
    const profTitleRaw = this._cleanDisplayText(this.tr('STR_PLAYER_INFO_DIALOG'));
    const baseProfTitle = (profTitleRaw && !/^STR_/i.test(profTitleRaw)) ? profTitleRaw : (isPt ? 'Perfil' : 'Profile');
    const profTitle = `${baseProfTitle.replace(/\s*\[\s*P\s*\]\s*$/i, '')} [ P ]`;
    const rec = this._createPakDialogWindow(
      'cry-ui-profile-window',
      'playerInfoDialog',
      'ui/game/v3_player_info_dialog.xml',
      profTitle,
      {
        fallbackWidth: 686,
        fallbackHeight: 747,
        skipNames: new Set(['tabbtn_account_info', 'tabpage_account_info', 'legacy_ap_container']),
        allowVisibleNames: new Set(['tabbtn_custom_motion', 'tabpage_custom_motion', 'tabpage_motion']),
        onButtonClick: (item, btnEl) => {
          if (item.name === 'attr_info_btn') {
            openDetailedAttributesModal(this, stats, ch, isPt);
          } else if (item.name === 'equipment_change') {
            toggleEquipmentSetsPopover(this, btnEl, isPt);
          } else if (item.name === 'show_helmet' || item.name === 'show_manteau') {
            const bit = item.name === 'show_helmet' ? 1 : 2;
            const curDisp = Number(this.protocol?.customSettings?.customDisplay || 0);
            const nextDisp = curDisp ^ bit;
            if (this.protocol?.customSettings) this.protocol.customSettings.customDisplay = nextDisp;
            if (this.scene) { this.scene.hideLocalHelmet = (nextDisp & 1) !== 0; this.scene.hideLocalManteau = (nextDisp & 2) !== 0; }
            this.protocol?.sendCustomSettings?.(nextDisp, Number(this.protocol?.customSettings?.customDeny || 0));
          }
        },
        onAsyncHydrated: () => this.renderProfileWindow(initialTabIdx)
      }
    );
    if (!rec) return null;
    if (initialTabIdx > 0) rec.activateTab(initialTabIdx);

    const curDispMask = Number(this.protocol?.customSettings?.customDisplay || 0);
    const helmChk = rec.widgets.get('show_helmet');
    const cloakChk = rec.widgets.get('show_manteau');
    if (helmChk) {
      helmChk.style.zIndex = '8';
      helmChk.title = isPt ? 'Exibir Elmo' : 'Display Helmet';
      helmChk._setChecked?.((curDispMask & 1) === 0);
    }
    if (cloakChk) {
      cloakChk.style.zIndex = '8';
      cloakChk.title = isPt ? 'Exibir Capa' : 'Display Cloak';
      cloakChk._setChecked?.((curDispMask & 2) === 0);
    }
    const eqSetsBtn = rec.widgets.get('equipment_change');
    if (eqSetsBtn) {
      eqSetsBtn.style.zIndex = '8';
      if (!eqSetsBtn.textContent?.trim()) {
        eqSetsBtn.textContent = isPt ? 'Conjuntos' : 'Equipment Sets';
      }
    }
    const attrBtn = rec.widgets.get('attr_info_btn');
    if (attrBtn) attrBtn.style.zIndex = '8';

    const portraitHost = rec.widgets.get('portrait');
    if (portraitHost) portraitHost.style.overflow = 'hidden';
    if (portraitHost?._portraitCanvas) {
      this.scene?.captureCharacterPortraitTo2D?.(portraitHost._portraitCanvas);
    }

    const clsName = this.wasm?.resolveClassDisplayNameSync?.(ch.classId) || '';
    const nameEl = rec.widgets.get('char_nameguild');
    const lvlClsEl = rec.widgets.get('char_levelclass');
    const lvText = isPt
      ? `Nível ${stats.level || ch.level || 1}${clsName ? ` / ${clsName}` : ''}`
      : `Level ${stats.level || ch.level || 1}${clsName ? ` / ${clsName}` : ''}`;
    this._setStaticWidgetText(rec.widgets, 'char_nameguild', ch.name || 'Daeva');
    this._setStaticWidgetText(rec.widgets, 'char_levelclass', lvText);
    if (nameEl) {
      nameEl.style.zIndex = '6';
      nameEl.style.display = 'flex';
      nameEl.style.alignItems = 'center';
      nameEl.style.justifyContent = 'center';
      nameEl.style.color = '#8ef566';
      nameEl.style.fontWeight = '700';
      nameEl.style.fontSize = '13px';
      nameEl.style.textShadow = '0 1px 3px #000, 0 0 6px rgba(0, 0, 0, 0.9)';
      nameEl.style.pointerEvents = 'none';
    }
    if (lvlClsEl) {
      lvlClsEl.style.zIndex = '6';
      lvlClsEl.style.display = 'flex';
      lvlClsEl.style.alignItems = 'center';
      lvlClsEl.style.justifyContent = 'center';
      lvlClsEl.style.color = '#e6eef7';
      lvlClsEl.style.fontWeight = '600';
      lvlClsEl.style.fontSize = '11px';
      lvlClsEl.style.textShadow = '0 1px 2px #000';
      lvlClsEl.style.pointerEvents = 'none';
    }

    // Dock Profile [P] cleanly without overlapping top-right radar or bottom quickbar (Aion0000.jpg parity)
    if (rec.isPakXml && typeof window !== 'undefined' && !rec.el.classList?.contains?.('aion-mob-sheet')) {
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 720;
      const profW = parseFloat(rec.el.style.width) || 540;
      const profH = parseFloat(rec.el.style.height) || 540;
      const radarSafeRight = vw >= 1120 ? 232 : 18;
      const maxProfX = Math.max(16, vw - profW - radarSafeRight);
      const safeTop = Math.max(20, Math.min(vh - profH - 108, Math.round((vh - profH - 96) * 0.44)));
      rec.el.style.top = `${safeTop}px`;
      const invWin = this._gameplayWindows?.get('cry-ui-inventory-window')?.el;
      if (invWin) {
        const invW = parseFloat(invWin.style.width) || 300;
        const startX = Math.max(12, Math.min(maxProfX - invW - 14, Math.round((vw - radarSafeRight - (invW + profW + 14)) * 0.5)));
        invWin.style.left = `${Math.max(12, startX)}px`;
        invWin.style.top = `${safeTop}px`;
        rec.el.style.left = `${Math.min(maxProfX, Math.max(12, startX) + invW + 14)}px`;
      } else {
        rec.el.style.left = `${Math.min(maxProfX, Math.round((vw - radarSafeRight - profW) * 0.56))}px`;
      }
    }

    const slotDefs = [
      { widget: 'equip_rhand', mask: 1, label: isPt ? 'Mão Principal' : 'Main Hand' },
      { widget: 'equip_lhand', mask: 2, label: isPt ? 'Mão Secundária' : 'Off Hand' },
      { widget: 'equip_head', mask: 4, label: isPt ? 'Elmo' : 'Head' },
      { widget: 'equip_torso', mask: 8, label: isPt ? 'Armadura' : 'Torso' },
      { widget: 'equip_leg', mask: 4096, label: isPt ? 'Calças' : 'Legs' },
      { widget: 'equip_sleeve', mask: 2048, label: isPt ? 'Ombros' : 'Shoulders' },
      { widget: 'equip_glove', mask: 16, label: isPt ? 'Luvas' : 'Gloves' },
      { widget: 'equip_foot', mask: 32, label: isPt ? 'Botas' : 'Boots' },
      { widget: 'equip_lear', mask: 64, label: isPt ? 'Brinco Esq.' : 'Left Earring' },
      { widget: 'equip_rear', mask: 128, label: isPt ? 'Brinco Dir.' : 'Right Earring' },
      { widget: 'equip_neck', mask: 1024, label: isPt ? 'Colar' : 'Necklace' },
      { widget: 'equip_lfinger', mask: 256, label: isPt ? 'Anel Esq.' : 'Left Ring' },
      { widget: 'equip_rfinger', mask: 512, label: isPt ? 'Anel Dir.' : 'Right Ring' },
      { widget: 'equip_waist', mask: 65536, label: isPt ? 'Cinto' : 'Belt' },
      { widget: 'equip_wing', mask: 32768, label: isPt ? 'Asas' : 'Wings' },
      { widget: 'equip_lbattery', mask: 16384, label: 'Power Shard L' },
      { widget: 'equip_rbattery', mask: 8192, label: 'Power Shard R' }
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
          tooltip: `${def.label}: ${nm}${eq.objectId ? (isPt ? ' (Clique para desequipar)' : ' (Click to unequip)') : ''}`,
          onClick: eq.objectId ? () => this.protocol?.sendEquipItem?.(1, def.mask, eq.objectId, 0) : null
        });
        if (eq.objectId) {
          const unBtn = document.createElement('button');
          unBtn.type = 'button';
          unBtn.className = 'cry-pak-slot-action cry-ui-mini-btn';
          unBtn.textContent = '×'; unBtn.title = isPt ? 'Desequipar' : 'Unequip'; unBtn.setAttribute?.('aria-label', unBtn.title);
          unBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.protocol?.sendEquipItem?.(1, def.mask, eq.objectId, 0);
          });
          slotEl.appendChild(unBtn);
        }
      } else {
        slotEl.title = `${def.label}: ${isPt ? '(Vazio)' : '(Empty)'}`;
        if (!rec.isPakXml) {
          slotEl.textContent = def.label;
        }
      }
      if (fallbackGrid) fallbackGrid.appendChild(slotEl);
    }
    if (fallbackGrid) rec.bodyHost.appendChild(fallbackGrid);

    // Complete Combat Talent numeric score, all 28 real SM_STATS_INFO attributes & Stigma/Rank/Title/Motion tabs
    populateProfileCombatTalent(this, rec, stats, isPt);
    let statHost = rec.widgets.get('status_page_grid') || null;
    if (!statHost && rec.bodyHost) {
      statHost = document.createElement('div');
      statHost.className = 'cry-pak-profile-stats-fallback';
      rec.bodyHost.appendChild(statHost);
    }
    renderProfileStatTable(statHost, stats, ch, {
      atk: gearAtk, def: gearDef, mBoost: gearMBoost, mRes: gearMRes, acc: gearAcc, crit: gearCrit, eva: gearEva
    }, isPt);
    populateProfileSecondaryTabs(this, rec, { stats, ch, equippedList, isPt });
    if (rec.footer) rec.footer.textContent = isPt
      ? `Equipados: ${equippedList.length} / ${slotDefs.length} espaços`
      : `Equipped: ${equippedList.length} / ${slotDefs.length} slots`;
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
    const isPt = /^(bra|pt(-br)?)$/i.test(/^mob$/i.test(this.wasm?.clientConfig?.activeLanguage || '') ? (this.wasm?.clientConfig?.desktopBaseLanguage || 'bra') : (this.wasm?.clientConfig?.activeLanguage || 'bra'));
    const rec = this._createPakDialogWindow(
      'cry-ui-skillbook-window',
      'skillDialog',
      'ui/game/skill_dialog.xml',
      this._cleanDisplayText(this.tr('STR_SKILL_DIALOG')) || (isPt ? 'Habilidades' : 'Skills'),
      {
        fallbackWidth: 430,
        fallbackHeight: 534,
        tabs: [
          { key: 'active', label: isPt ? 'Ativas' : 'Active' },
          { key: 'passive', label: isPt ? 'Passivas' : 'Passive' },
          { key: 'chains', label: isPt ? 'Cadeias' : 'Chains' }
        ],
        activeTab: tab,
        onTabChange: (tabNameOrKey) => {
          if (tabNameOrKey === 'skill_tab_passive' || tabNameOrKey === 'passive') this._skillTab = 'passive';
          else if (tabNameOrKey === 'skill_tab_produce' || tabNameOrKey === 'produce') this._skillTab = 'produce';
          else if (tabNameOrKey === 'skill_tab_social' || tabNameOrKey === 'social') this._skillTab = 'social';
          else if (tabNameOrKey === 'skill_tab_action' || tabNameOrKey === 'action') this._skillTab = 'action';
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
      hostEl.style.paddingBottom = '24px';
      hostEl.style.boxSizing = 'border-box';
      const list = skills.filter(filterFn);
      if (list.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'cry-pak-empty';
        empty.textContent = isPt ? 'Nenhuma habilidade aprendida nesta categoria.' : 'No learned skills in this category.';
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
        const lvLbl = isPt ? 'Nv' : 'Lv';
        const row = document.createElement('div');
        row.className = 'cry-pak-list-row';
        row.title = [
          `${nameStr} (${lvLbl} ${sk.level || 1})`,
          descLong,
          isPt
            ? `MP: ${mpCost} | Alcance: ${rangeM}m | Conjuração: ${castSec > 0 ? `${castSec.toFixed(1)}s` : 'Instantânea'} | Recarga: ${cdSec.toFixed(1)}s`
            : `MP: ${mpCost} | Range: ${rangeM}m | Cast: ${castSec > 0 ? `${castSec.toFixed(1)}s` : 'Instant'} | Cooldown: ${cdSec.toFixed(1)}s`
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
        nm.textContent = `${nameStr} (${lvLbl} ${sk.level || 1})`;
        const meta = document.createElement('div');
        meta.className = 'cry-pak-row-meta';
        const castLbl = castSec > 0 ? `${castSec.toFixed(1)}s` : 'Inst.';
        meta.textContent = isPt
          ? `MP: ${mpCost} | Alcance: ${rangeM}m | Conj.: ${castLbl} | Recarga: ${cdSec.toFixed(1)}s`
          : `MP: ${mpCost} | Range: ${rangeM}m | Cast: ${castLbl} | CD: ${cdSec.toFixed(1)}s`;
        info.appendChild(nm);
        info.appendChild(meta);

        row.appendChild(iconBox);
        row.appendChild(info);

        if (allowQuickbar) {
          const qbSkillEntry = {
            type: 'skill', skillId: sk.skillId, level: sk.level || 1, label: nameStr,
            shortLabel: nameStr.slice(0, 5), iconName: tpl?.iconName || '',
            range: Number(tpl?.firstTargetValidDistance || tpl?.firstTargetDist || 25) || 25,
            firstTargetDist: Number(tpl?.firstTargetDist || tpl?.firstTargetValidDistance || 0),
            firstTarget: String(tpl?.firstTarget || ''), subType: String(tpl?.subType || ''),
            targetType: /point/i.test(String(tpl?.firstTarget || '')) ? 1 : 0
          };
          row.addEventListener('mousedown', (e) => {
            if (e.button === 0 && !e.target?.closest?.('button')) this.inventoryController?.startSkillDrag?.(e, qbSkillEntry, row);
          });
          const acts = document.createElement('div');
          acts.className = 'cry-pak-row-actions';
          const castBtn = document.createElement('button');
          castBtn.type = 'button';
          castBtn.className = 'cry-pak-mini-btn cry-ui-mini-btn';
          castBtn.textContent = isPt ? 'Usar' : 'Use';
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
          addBarBtn.textContent = isPt ? '+ Barra' : '+ Bar';
          addBarBtn.addEventListener('click', () => {
            this._initQuickbarsState();
            const idx = this._quickbars[0].findIndex((s, i) => i > 0 && !s);
            if (idx >= 0) {
              this._quickbars[0][idx] = { ...qbSkillEntry };
              this._refreshQuickbarSlots();
              this.saveQuickbarsToServer?.();
            }
          });
          acts.appendChild(castBtn);
          acts.appendChild(addBarBtn);
          row.appendChild(acts);
        }
        hostEl.appendChild(row);
      }
    };

    const isProduceSkill = (sk) => {
      const tpl = this.wasm?.lookupSkillById?.(sk.skillId) || null;
      const rawNm = (tpl?.desc && this.wasm?.lookupString?.(tpl.desc)) || tpl?.name || '';
      const sub = String(tpl?.subType || '').toLowerCase();
      return sub === 'craft' || /(?:aether|essence)tapping|\bmorph\b|extra[cç][aã]o|coleta|alquimia|culin[aá]ria|forja|artesanato|costura|constru[cç][aã]o|alchemy|cooking|weaponsmith|armorsmith|handicraft|tailoring|construction/i.test(rawNm);
    };

    if (rec.isPakXml) {
      const renderActive = () => {
        const highestOnly = Boolean(rec.widgets.get('cb_show_highest_level_only')?.classList?.contains?.('checked'));
        let seenNames = null;
        if (highestOnly) {
          seenNames = new Map();
          for (const sk of skills) {
            const tpl = this.wasm?.lookupSkillById?.(sk.skillId);
            if (String(tpl?.activationAttribute || '').toLowerCase() === 'passive' || isProduceSkill(sk)) continue;
            const base = String(tpl?.group || tpl?.name || sk.skillId).replace(/_G\d+$/i, '');
            const prev = seenNames.get(base);
            if (!prev || Number(sk.level || 1) >= Number(prev.level || 1)) seenNames.set(base, sk);
          }
        }
        populateSkillList(rec.widgets.get('active_skill_list'), (sk) => {
          const tpl = this.wasm?.lookupSkillById?.(sk.skillId);
          if (String(tpl?.activationAttribute || '').toLowerCase() === 'passive' || isProduceSkill(sk)) return false;
          if (seenNames) {
            const base = String(tpl?.group || tpl?.name || sk.skillId).replace(/_G\d+$/i, '');
            return seenNames.get(base) === sk;
          }
          return true;
        }, true);
      };
      renderActive();
      rec.widgets.get('cb_show_highest_level_only')?.addEventListener?.('click', () => setTimeout(renderActive, 0));

      populateSkillList(rec.widgets.get('passive_skill_list'), (sk) => {
        const tpl = this.wasm?.lookupSkillById?.(sk.skillId);
        return String(tpl?.activationAttribute || '').toLowerCase() === 'passive' && !isProduceSkill(sk);
      }, false);

      populateSkillList(rec.widgets.get('produce_skill_list'), (sk) => isProduceSkill(sk), true);

      const populateUtilityRows = (hostEl, entries) => {
        if (!hostEl) return;
        hostEl.innerHTML = '';
        hostEl.style.paddingBottom = '24px';
        for (const ent of entries) {
          const row = document.createElement('div');
          row.className = 'cry-pak-list-row';
          const info = document.createElement('div');
          info.className = 'cry-pak-row-info';
          const nm = document.createElement('div');
          nm.className = 'cry-pak-row-title';
          nm.textContent = ent.label;
          const meta = document.createElement('div');
          meta.className = 'cry-pak-row-meta';
          meta.textContent = ent.meta;
          info.appendChild(nm);
          info.appendChild(meta);
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'cry-pak-mini-btn cry-ui-mini-btn';
          btn.textContent = isPt ? 'Usar' : 'Use';
          btn.addEventListener('click', () => ent.run());
          row.appendChild(info);
          row.appendChild(btn);
          hostEl.appendChild(row);
        }
      };

      const emoteSpecs = [
        [2, 'Acenar', 'Wave', '/wave'], [4, 'Rir', 'Laugh', '/laugh'],
        [15, 'Aplaudir', 'Clap', '/clap'], [14, 'Reverência', 'Bow', '/bow'],
        [7, 'Torcer', 'Cheer', '/cheer'], [18, 'Dançar', 'Dance', '/dance'],
        [11, 'Beijo', 'Kiss', '/kiss'], [19, 'Provocar', 'Taunt', '/taunt'],
        [1, 'Sentar / Descansar', 'Sit / Rest', '/sit'], [21, 'Dormir', 'Sleep', '/sleep']
      ];
      populateUtilityRows(rec.widgets.get('social_skill_list'), emoteSpecs.map(([emoId, pt, en, cmd]) => ({
        label: isPt ? pt : en,
        meta: `${isPt ? 'Expressão' : 'Emote'} (${cmd})`,
        run: () => {
          this.scene?.triggerEmotion?.(emoId);
          this.protocol?.sendEmotion?.(21, 0, emoId);
        }
      })));

      const actionSpecs = [
        {
          label: isPt ? 'Atacar / Conversar' : 'Attack / Chat',
          meta: isPt ? 'Interage com o alvo selecionado [C / F]' : 'Interact with selected target [C / F]',
          run: () => this.triggerQuickbarSlot?.(0, 0)
        },
        {
          label: isPt ? 'Alternar Modo de Combate' : 'Toggle Combat Mode',
          meta: isPt ? 'Saca ou guarda a arma equipada [X]' : 'Draw or sheathe equipped weapon [X]',
          run: () => {
            this._combatStanceActive = !this._combatStanceActive;
            this.protocol?.sendEmotion?.(this._combatStanceActive ? 38 : 39, 0);
          }
        },
        {
          label: isPt ? 'Voar / Pousar' : 'Take Off / Land',
          meta: isPt ? 'Abre ou fecha as asas [Page Up / Page Down]' : 'Spread or fold wings [Page Up / Page Down]',
          run: () => {
            if (this.scene?._flyMode) this.scene.toggleFlightMode?.(false);
            else {
              const evFly = this.hudConditions?.evaluateFlyGauge?.({ protocol: this.protocol, scene: this.scene, wasm: this.wasm, worldId: this._currentZoneInfo?.worldId || 0 });
              if (!evFly || evFly.state === 'VISIBLE_ENABLED') this.scene?.toggleFlightMode?.(true);
            }
          }
        },
        {
          label: isPt ? 'Descansar' : 'Rest',
          meta: isPt ? 'Senta para regenerar HP e MP rapidamente [,]' : 'Sit to regenerate HP and MP faster [,]',
          run: () => {
            this._restingStanceActive = !this._restingStanceActive;
            this.protocol?.sendEmotion?.(this._restingStanceActive ? 2 : 3, 0);
          }
        },
        {
          label: isPt ? 'Procurar Grupo (LFG)' : 'Find Group (LFG)',
          meta: isPt ? 'Abre a janela de recrutamento de grupo [Shift+V]' : 'Opens the group recruitment window [Shift+V]',
          run: () => this.toggleLfgWindow(true)
        },
        {
          label: isPt ? 'Loja Privada' : 'Private Store',
          meta: isPt ? 'Abre sua loja pessoal para venda de itens' : 'Opens your personal item store',
          run: () => this.appendChatMessage?.({
            message: isPt ? 'Loja Privada disponível em zonas seguras de Sanctum/Pandaemonium.' : 'Private Store is available in safe zones.'
          })
        }
      ];
      populateUtilityRows(rec.widgets.get('pseudo_skill_list'), actionSpecs);

      if (tab === 'passive') rec.activateTab(1);
      else if (tab === 'produce') rec.activateTab(2);
      else if (tab === 'social') rec.activateTab(3);
      else if (tab === 'action') rec.activateTab(4);
    } else {
      populateSkillList(rec.bodyHost, (sk) => {
        const tpl = this.wasm?.lookupSkillById?.(sk.skillId);
        const isPassive = String(tpl?.activationAttribute || '').toLowerCase() === 'passive';
        if (tab === 'passive') return isPassive;
        if (tab === 'chains') return Boolean(tpl?.preChainCategory || tpl?.chainCategory);
        return !isPassive;
      }, tab !== 'passive');
      if (rec.footer) rec.footer.textContent = isPt ? `Total aprendidas: ${skills.length}` : `Learned Skills: ${skills.length}`;
    }
    return rec.el;
  },

  toggleSkillDicWindow(forceOpen = false) {
    if (!forceOpen && this._gameplayWindows?.has('cry-ui-skilldic-window')) {
      this.closeGameplayWindow('cry-ui-skilldic-window');
      return false;
    }
    const isPt = /^(bra|pt(-br)?)$/i.test(/^mob$/i.test(this.wasm?.clientConfig?.activeLanguage || '') ? (this.wasm?.clientConfig?.desktopBaseLanguage || 'bra') : (this.wasm?.clientConfig?.activeLanguage || 'bra'));
    const rec = this._createPakDialogWindow(
      'cry-ui-skilldic-window',
      'skillDicDialog',
      'ui/game/skill_dic_dialog.xml',
      this._cleanDisplayText(this.tr('STR_SKILL_DIC_DIALOG')) || (isPt ? 'Cadeias de Habilidades' : 'Skill Chains'),
      { fallbackWidth: 813, fallbackHeight: 534, onAsyncHydrated: () => this.toggleSkillDicWindow(true) }
    );
    if (!rec) return false;
    // Dock Skill Information cleanly to the left of Skills [K] without overlap (Aion0030 parity)
    const sbWin = this._gameplayWindows?.get('cry-ui-skillbook-window')?.el;
    if (sbWin && typeof window !== 'undefined' && !rec.el.classList?.contains?.('aion-mob-sheet')) {
      const vw = window.innerWidth || 1280;
      const sbW = Math.round(sbWin.getBoundingClientRect?.().width || parseFloat(sbWin.style.width) || 430);
      const dicW = Math.round(rec.el.getBoundingClientRect?.().width || parseFloat(rec.el.style.width) || 720);
      const maxDicW = Math.max(460, vw - sbW - 24);
      const effDicW = Math.min(dicW, maxDicW);
      if (effDicW < dicW) {
        const sRatio = effDicW / Math.max(1, dicW);
        rec.el.style.transformOrigin = 'top left';
        rec.el.style.transform = `scale(${sRatio.toFixed(3)})`;
      }
      const startX = Math.max(8, Math.round((vw - (effDicW + sbW + 8)) * 0.5));
      rec.el.style.left = `${startX}px`;
      sbWin.style.left = `${Math.min(vw - sbW - 8, startX + effDicW + 8)}px`;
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
      empty.textContent = isPt
        ? 'Cadeias de habilidades da classe serão exibidas conforme evoluir.'
        : 'Class skill chains will appear here as you level up.';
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
        lbl.textContent = `${dispNm} (${isPt ? 'Nv' : 'Lv'} ${sk.level || 1})`;
        const arrow = document.createElement('span');
        arrow.className = 'cry-pak-chain-arrow';
        const nextChains = (tpl?.chainCategory && this.wasm?.chainQueryNext)
          ? (this.wasm.chainQueryNext(tpl.chainCategory, this.protocol?.selectedChar?.classId || 0, 0) || [])
          : [];
        const nextNm = nextChains[0]
          ? this._cleanDisplayText((this.wasm?.lookupSkillById?.(nextChains[0].skillId)?.desc && this.wasm?.lookupString?.(this.wasm.lookupSkillById(nextChains[0].skillId).desc)) || nextChains[0].name || '').replace(/\s+(?:eu|i)$/i, ' I')
          : '';
        arrow.textContent = nextNm
          ? `→ ${nextNm}`
          : (tpl?.chainLevel > 1
            ? (isPt ? `Cadeia Nv.${tpl.chainLevel}` : `Chain Lv.${tpl.chainLevel}`)
            : (isPt ? 'Habilidade Inicial' : 'Starter Skill'));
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
    const isPt = /^(bra|pt(-br)?)$/i.test(/^mob$/i.test(this.wasm?.clientConfig?.activeLanguage || '') ? (this.wasm?.clientConfig?.desktopBaseLanguage || 'bra') : (this.wasm?.clientConfig?.activeLanguage || 'bra'));
    const numLocale = isPt ? 'pt-BR' : 'en-US';
    let selectedQuestId = this._selectedQuestId || 0;
    const rec = this._createPakDialogWindow(
      'cry-ui-quest-window',
      'questDialog',
      'ui/game/v3_quest_dialog.xml',
      this._cleanDisplayText(this.tr('STR_QUEST_DIALOG')) || (isPt ? 'Diário de Missões' : 'Quests'),
      {
        fallbackWidth: 966,
        fallbackHeight: 634,
        tabs: [
          { key: 'active', label: isPt ? 'Ativas' : 'Active' },
          { key: 'completed', label: isPt ? 'Completas' : 'Completed' },
          { key: 'nearby', label: isPt ? 'Próximas' : 'Available' }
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

    const rawList = tab === 'completed'
      ? [...(this.protocol?.completedQuests?.values?.() || [])]
      : (tab === 'nearby'
        ? [...(this.protocol?.nearbyQuests?.values?.() || [])]
        : [...(this.protocol?.activeQuests?.values?.() || [])]);
    const list = tab === 'completed'
      ? rawList.filter((q) => {
          const meta = this.wasm?.lookupQuestById?.(q.questId) || null;
          const nm = this._cleanDisplayText((meta?.desc && this.wasm?.lookupString?.(meta.desc)) || meta?.name || '');
          return !/^(?:tempor[aá]rio|temporary|dummy|test_quest)$/i.test(nm.trim());
        })
      : rawList;

    const listHost = rec.widgets.get('list') || rec.widgets.get('working_list') || rec.bodyHost;
    const summaryHost = rec.widgets.get('quest_summary') || null;
    this._clearDialogHost(rec, listHost);

    const showSummary = (q) => {
      if (!summaryHost) return;
      summaryHost.classList?.add?.('cry-quest-parchment-pane');
      summaryHost.innerHTML = '';
      if (!q) return;
      selectedQuestId = q.questId;
      this._selectedQuestId = q.questId;
      const meta = this.wasm?.lookupQuestById?.(q.questId) || null;
      const titleStr = this._cleanDisplayText((meta?.desc && this.wasm?.lookupString?.(meta.desc)) || meta?.name) || `${isPt ? 'Missão' : 'Quest'} #${q.questId}`;
      const bodyStr = this._cleanDisplayText(
        (meta?.desc && this.wasm?.lookupString?.(`${meta.desc}_SUMMARY`))
        || (meta?.desc && this.wasm?.lookupString?.(`${meta.desc}_DESC`))
        || (meta?.desc && this.wasm?.lookupString?.(`${meta.desc}_01`))
        || this.wasm?.lookupString?.(`STR_QUEST_SUMMARY_${q.questId}`)
        || this.wasm?.lookupString?.(`STR_QUEST_DESC_${q.questId}`)
        || ''
      );
      const h = document.createElement('div');
      h.className = 'cry-pak-quest-parchment-title';
      h.textContent = titleStr;
      const p = document.createElement('div');
      p.className = 'cry-pak-quest-parchment-body';
      p.textContent = bodyStr || (Number(q.status) === 4
        ? (isPt
          ? 'Objetivo concluído! Fale com o NPC indicado para entregar a missão e receber sua recompensa.'
          : 'Objective complete! Speak with the designated NPC to turn in the quest and claim your reward.')
        : (isPt
          ? 'Siga o marcador de missão no radar e no mapa para localizar o NPC ou objetivo atual.'
          : 'Follow the quest marker on your radar and map to reach the current NPC or objective.'));
      summaryHost.appendChild(h);
      summaryHost.appendChild(p);
      const rew = document.createElement('div');
      rew.className = 'cry-pak-quest-reward-box';
      const xpVal = Number(meta?.rewardExp1 || meta?.expReward || 0);
      const kinahVal = Number(meta?.rewardGold1 || meta?.kinahReward || 0);
      rew.textContent = xpVal > 0 || kinahVal > 0
        ? `${isPt ? 'Recompensa' : 'Reward'}: ${xpVal > 0 ? `${xpVal.toLocaleString(numLocale)} XP` : ''}${xpVal > 0 && kinahVal > 0 ? '  |  ' : ''}${kinahVal > 0 ? `${kinahVal.toLocaleString(numLocale)} Kinah` : ''}`
        : `${isPt ? 'Missão' : 'Quest'} #${q.questId} · ${meta?.fMission ? (isPt ? 'Campanha Principal' : 'Campaign') : (isPt ? 'Missão de Zona' : 'Zone Quest')}`;
      summaryHost.appendChild(rew);
    };

    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'cry-pak-empty';
      empty.textContent = isPt ? 'Nenhuma missão nesta lista.' : 'No quests in this list.';
      listHost.appendChild(empty);
    } else {
      for (const q of list) {
        const meta = this.wasm?.lookupQuestById?.(q.questId) || null;
        const titleStr = this._cleanDisplayText((meta?.desc && this.wasm?.lookupString?.(meta.desc)) || meta?.name) || `${isPt ? 'Missão' : 'Quest'} #${q.questId}`;
        const row = document.createElement('div');
        row.className = 'cry-pak-list-row';
        row.addEventListener('click', () => showSummary(q));

        const infoWrap = document.createElement('div');
        infoWrap.className = 'cry-pak-row-info';
        const nm = document.createElement('div');
        nm.className = 'cry-pak-row-title';
        nm.textContent = `${meta?.fMission ? (isPt ? '[Campanha] ' : '[Campaign] ') : ''}${titleStr}`;
        const info = document.createElement('div');
        info.className = 'cry-pak-row-meta';
        if (tab === 'active') {
          info.textContent = Number(q.status) === 4
            ? (isPt ? 'Pronta para entrega' : 'Ready to turn in')
            : (meta?.fMission ? (isPt ? 'Campanha em andamento' : 'Campaign in progress') : (isPt ? 'Em andamento' : 'In progress'));
        } else if (tab === 'completed') {
          info.textContent = isPt ? `Concluída (${q.completeCount || 1}x)` : `Completed (${q.completeCount || 1}x)`;
        } else {
          info.textContent = (q.upcoming || q.lockedSoon)
            ? (isPt ? 'Requisito pendente' : 'Requirement pending')
            : (isPt ? 'Disponível na região' : 'Available nearby');
        }
        infoWrap.appendChild(nm);
        infoWrap.appendChild(info);
        row.appendChild(infoWrap);

        // Show inline Abandon only in headless mode; PAK XML already provides the native bottom Abandon button (`giveup`)
        if (tab === 'active' && !rec.isPakXml) {
          const abBtn = document.createElement('button');
          abBtn.type = 'button';
          abBtn.className = 'cry-pak-mini-btn cry-ui-mini-btn';
          abBtn.textContent = isPt ? 'Abandonar' : 'Abandon';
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
    this._setStaticWidgetText(rec.widgets, 'quest_status', `${this.protocol?.activeQuests?.size || 0} / 40`);
    const wt2 = rec.widgets.get('working_text2')?.querySelector?.('.cry-ui-widget-text');
    if (wt2) wt2.style.justifyContent = 'flex-end';
    if (rec.footer) rec.footer.textContent = isPt
      ? `Ativas: ${this.protocol?.activeQuests?.size || 0} | Completas: ${this.protocol?.completedQuests?.size || 0}`
      : `Active: ${this.protocol?.activeQuests?.size || 0} | Completed: ${this.protocol?.completedQuests?.size || 0}`;
    return rec.el;
  },

  refreshQuestTracker() {
    this._mobileHud?.syncQuestTracker?.();
    const tracker = this._questTrackerEl;
    if (!tracker) return;
    const isPt = /^(bra|pt(-br)?)$/i.test(/^mob$/i.test(this.wasm?.clientConfig?.activeLanguage || '') ? (this.wasm?.clientConfig?.desktopBaseLanguage || 'bra') : (this.wasm?.clientConfig?.activeLanguage || 'bra'));
    const active = [...(this.protocol?.activeQuests?.values?.() || [])].slice(0, 5);
    tracker.innerHTML = '';
    if (active.length === 0) return;
    for (const q of active) {
      renderNativeQuestTrackerEntry(this, tracker, q, isPt);
    }
  }

  // ---------- 5. NPC HTML Dialog (ui/game/dlg_dialog.xml — safe DOM nodes, zero innerHTML) ----------
};
