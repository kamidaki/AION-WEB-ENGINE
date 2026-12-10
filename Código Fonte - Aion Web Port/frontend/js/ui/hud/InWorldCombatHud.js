// frontend/js/ui/hud/InWorldCombatHud.js
// Skill list, castbar, cooldowns, abnormal buffs/debuffs, chain-skill procs, revive dialog, stats & chat stream.

import { buildXmlDialogWindow, renderItemViewSlot } from '../CryPakDialogChrome.js';
import { resolveEffectivePtLang } from '../dialogs/DefaultOptionsHelper.js';
import { syncTargetTelemetryAndRing, classifyTargetAttitude, classifyTargetGrade, renderTargetDiskEmblem } from './TargetInfoEnhancer.js';
import { renderRichChainSkillPopup, updateGatherProgressUi, dismissGatherGaugeUi } from './GatherAndChainHudHelper.js';

export const inWorldCombatHudMethods = {
  saveQuickbarsToServer(immediate = false) {
    if (!this.protocol?.sendUiSettings || !Array.isArray(this._quickbars)) return false;
    const flush = () => {
      this._qbSaveTimer = null;
      try {
        const compact = this._quickbars.slice(0, 12).map((row) =>
          (Array.isArray(row) ? row.slice(0, 12) : []).map((s) => {
            if (!s) return null;
            if (s.type === 'skill') return { type: 'skill', skillId: Number(s.skillId) || 0, level: Number(s.level) || 1, label: s.label || '', shortLabel: s.shortLabel || '', iconName: s.iconName || '', range: Number(s.range) || 25, firstTargetDist: Number(s.firstTargetDist) || 0, firstTarget: s.firstTarget || '', subType: s.subType || '', targetType: Number(s.targetType) || 0 };
            if (s.type === 'item') return { type: 'item', itemObjectId: Number(s.itemObjectId) || 0, templateId: Number(s.templateId) || 0, label: s.label || '', shortLabel: s.shortLabel || '', iconName: s.iconName || '' };
            if (s.type === 'macro') return { type: 'macro', slot: Number(s.slot) || 1, label: s.label || '', shortLabel: s.shortLabel || '', commands: s.commands || '', iconName: s.iconName || 'icon_action_macro' };
            return { type: s.type, label: s.label || '', shortLabel: s.shortLabel || '', iconName: s.iconName || '' };
          })
        );
        const body = new TextEncoder().encode(`AWP1${JSON.stringify(compact)}`);
        this._hasServerShortcuts = true;
        this.protocol.sendUiSettings(1, body);
      } catch { }
    };
    if (this._qbSaveTimer) clearTimeout(this._qbSaveTimer);
    if (immediate) { flush(); return true; }
    this._qbSaveTimer = setTimeout(flush, 350);
    return true;
  },

  handleServerUiSettings(ev) {
    if (!ev?.dataB64) return;
    try {
      const bin = atob(ev.dataB64);
      let hasNonZero = false;
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
        if (bytes[i] !== 0) hasNonZero = true;
      }
      if (!hasNonZero) return;
      const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
      const trimEnd = bytes.indexOf(0, 4);
      const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(4, trimEnd > 4 ? trimEnd : bytes.length));
      if (Number(ev.settingsType) === 0 && magic === 'AWP0') {
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed === 'object') this._serverUiOptionPrefs = parsed;
      } else if (Number(ev.settingsType) === 1 && magic === 'AWP1') {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed) && parsed.length >= 3) {
          this._initQuickbarsState();
          for (let r = 0; r < Math.min(12, parsed.length); r++) {
            if (Array.isArray(parsed[r])) this._quickbars[r] = parsed[r].slice(0, 12);
          }
          this._hasServerShortcuts = true;
          this._refreshQuickbarSlots?.();
        }
      }
    } catch { }
  },

  seedStarterConsumablesOnQuickbar() {
    this._initQuickbarsState();
    if (this._hasServerShortcuts) return;
    const inv = this.protocol?.inventoryItems;
    if (!inv || typeof inv.values !== 'function') return;
    const items = [...inv.values()];
    const pick = (re) => items.find((it) => {
      if (!it || Number(it.count || 0) <= 0) return false;
      const tpl = this.wasm?.lookupItemById?.(it.templateId) || null;
      const txt = `${tpl?.name || ''} ${tpl?.iconName || ''} ${it.name || ''}`.toLowerCase();
      return re.test(txt) && !/scroll|pergaminho/.test(txt);
    });
    const toEntry = (it, fallbackLbl) => {
      const tpl = this.wasm?.lookupItemById?.(it.templateId) || null;
      const nm = (tpl?.desc && this.wasm?.lookupString?.(tpl.desc)) || tpl?.name || it.name || fallbackLbl;
      return { type: 'item', itemObjectId: it.objectId, templateId: it.templateId, label: this._cleanDisplayText?.(nm) || nm, shortLabel: fallbackLbl, iconName: tpl?.iconName || '' };
    };
    if (!this._quickbars[2][6]) {
      const hpPot = pick(/potion.*(?:life|hp|heal|recover|minor|lesser)|remedy|healing_potion|item_potion_r/);
      if (hpPot) this._quickbars[2][6] = toEntry(hpPot, 'HP');
    }
    if (!this._quickbars[2][7]) {
      const mpPot = pick(/potion.*(?:mana|mp|mental)|serum.*mana|item_potion_b/);
      if (mpPot) this._quickbars[2][7] = toEntry(mpPot, 'MP');
    }
  },

  setSkillList(evOrSkills) {
    this._initQuickbarsState();
    const list = Array.isArray(evOrSkills) ? evOrSkills : (evOrSkills?.skills || []);
    const assigned = new Set();
    for (const row of this._quickbars) {
      for (const s of row) {
        if (s?.skillId) assigned.add(Number(s.skillId));
      }
    }

    let nextIdx = 1;
    for (const sk of list) {
      const sid = Number(sk.skillId || 0);
      if (!sid || assigned.has(sid)) continue;
      const tpl = this.wasm?.lookupSkillById?.(sid) || null;
      const isPassive = tpl && /passive/i.test(String(tpl.activationAttribute || ''));
      if (isPassive) continue;

      const labelRaw = (tpl?.desc && this.wasm?.lookupString?.(tpl.desc)) || tpl?.name || `Skill ${sid}`;
      const cleanLabel = this._cleanDisplayText(labelRaw) || `Skill ${sid}`;
      const entry = {
        type: 'skill',
        skillId: sid,
        level: Number(sk.level || 1),
        label: cleanLabel.replace(/\s+(?:eu|i)$/i, ' I'),
        shortLabel: cleanLabel.slice(0, 6),
        iconName: tpl?.iconName || '',
        range: Number(tpl?.firstTargetValidDistance || tpl?.firstTargetDist || 25) || 25,
        firstTargetDist: Number(tpl?.firstTargetDist || tpl?.firstTargetValidDistance || 0),
        firstTarget: String(tpl?.firstTarget || ''),
        subType: String(tpl?.subType || ''),
        targetType: /point/i.test(String(tpl?.firstTarget || '')) ? 1 : 0,
        chainCategory: tpl?.chainCategory || ''
      };
      // Native starter layout (Aion0035.jpg): place Return strictly at C+= (row 2, slot 11), never in row 0 combat slots
      const isReturn = /cbt_returnhome|returnhome/i.test(entry.iconName)
        || /^(?:co_p_)?return$|^retornar$|^retorno$/i.test(`${tpl?.name || ''}`.trim())
        || /^(?:return|retornar|retorno)$/i.test(entry.label.trim());
      if (isReturn && !this._hasServerShortcuts && !this._quickbars[2][11]) {
        entry.iconName = entry.iconName || 'cbt_returnhome1';
        this._quickbars[2][11] = entry;
        assigned.add(sid);
        continue;
      }
      // Keep starter active skills inside Row 0 (1..=) and Row 1 (A+1..A+=), preserving Row 2 (C+) for consumables & actions
      while (nextIdx < 24) {
        const b = Math.floor(nextIdx / 12);
        const s = nextIdx % 12;
        if (!this._quickbars[b][s]) {
          this._quickbars[b][s] = entry;
          assigned.add(sid);
          break;
        }
        nextIdx++;
      }
    }
    this.seedStarterConsumablesOnQuickbar();
    this._refreshQuickbarSlots();
  },

  handleSkillCooldowns(evOrList) {
    this._initQuickbarsState();
    const list = Array.isArray(evOrList) ? evOrList : (evOrList?.cooldowns || []);
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    for (const cd of list) {
      const sid = Number(cd.skillId || 0);
      if (!sid) continue;
      const remMs = (Number(cd.remainingSec || 0) * 1000) || Number(cd.cooldownMs || 0);
      if (remMs > 0) {
        this._skillCooldowns.set(sid, { endMs: now + remMs, totalMs: remMs });
      } else {
        this._skillCooldowns.delete(sid);
      }
    }
    this._refreshQuickbarSlots();
  },

  handleCastSpell(ev) {
    if (!ev) return;
    const dur = Math.max(0, Number(ev.castDurationMs || 0));
    const myId = this.protocol?.selectedChar?.objectId;
    if (myId && ev.effectorId && ev.effectorId !== myId) return;
    if (dur <= 0) return;

    const tpl = this.wasm?.lookupSkillById?.(ev.spellId) || null;
    const rawName = (tpl?.desc && this.wasm?.lookupString?.(tpl.desc)) || tpl?.name || `Skill #${ev.spellId}`;
    const cleanCastName = (this._cleanDisplayText(rawName) || `Skill #${ev.spellId}`).replace(/\s+(?:eu|i)$/i, ' I');
    this._activeCastState = {
      spellId: ev.spellId,
      name: cleanCastName,
      startMs: typeof performance !== 'undefined' ? performance.now() : Date.now(),
      durationMs: dur
    };
    this._mobileHud?.syncCastBar?.(this._activeCastState, cleanCastName);
    if (this._combatHud?.castWrap) {
      this._combatHud.castWrap.style.display = 'block';
      if (this._combatHud.castNameEl) {
        const inner = this._combatHud.castNameEl.querySelector?.('.cry-ui-widget-text') || this._combatHud.castNameEl;
        inner.textContent = cleanCastName;
      }
      if (this._combatHud.castGaugeEl) {
        this.setGaugeValue(this._combatHud.castGaugeEl, 0, `${(dur / 1000).toFixed(1)}s`);
      } else if (this._combatHud.castFillEl) {
        this._combatHud.castFillEl.style.width = '0%';
      }
      if (this._combatHud.castTimeEl) this._combatHud.castTimeEl.textContent = `${(dur / 1000).toFixed(1)}s`;
    }
  },

  handleCastSpellResult(ev) {
    if (!ev) return;
    this._activeCastState = null;
    this._mobileHud?.syncCastBar?.(null);
    if (this._combatHud?.castWrap) this._combatHud.castWrap.style.display = 'none';
    const myId = this.protocol?.selectedChar?.objectId;
    if (!myId || ev.effectorId === myId) {
      const tpl = this.wasm?.lookupSkillById?.(ev.spellId);
      const cdMs = Number(ev.cooldownMs || 0) || Number(tpl?.delayTimeMs || 0);
      if (cdMs > 0) {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        this._skillCooldowns.set(Number(ev.spellId), { endMs: now + cdMs, totalMs: cdMs });
      }
      const triggerCat = tpl?.chainCategory || tpl?.name || '';
      if (triggerCat && this.wasm?.chainQueryNext) {
        const chains = this.wasm.chainQueryNext(triggerCat, this.protocol?.selectedChar?.classId || 0, 0);
        if (chains && chains.length > 0) {
          this.showChainSkillProc(chains, chains[0].timeWindowMs || 5000);
        }
      }
    }
    this._refreshQuickbarSlots();
  },

  handleSkillCancel(ev) {
    this._activeCastState = null;
    this._mobileHud?.syncCastBar?.(null);
    if (this._combatHud?.castWrap) this._combatHud.castWrap.style.display = 'none';
  },

  updateAbnormalEffects(ev) {
    if (!ev) return;
    const isSelf = ev.type === 'SM_ABNORMAL_STATE' ||
      (this.protocol?.selectedChar?.objectId && ev.objectId === this.protocol.selectedChar.objectId);
    const incoming = Array.isArray(ev.effects) ? ev.effects : [];
    let list;
    if (ev.type === 'SM_ABNORMAL_STATE') {
      list = incoming;
    } else {
      const prev = (isSelf ? this._playerBuffs : this._targetBuffs) || [];
      const merged = new Map(prev.map((e) => [Number(e.skillId), e]));
      for (const ef of incoming) {
        const sid = Number(ef.skillId || 0);
        if (!sid) continue;
        if (Number(ef.remainingMs || 0) <= 0) merged.delete(sid);
        else merged.set(sid, ef);
      }
      list = [...merged.values()];
    }
    if (isSelf) {
      this._playerBuffs = list;
      this._mobileHud?.syncBuffs?.(list);
    } else this._targetBuffs = list;

    const stripEl = isSelf ? this._combatHud?.buffStrip : this._combatHud?.targetBuffStrip;
    if (stripEl) {
      stripEl.style.display = list.length > 0 ? '' : 'none';
    }
    const slotWidgets = isSelf ? this._combatHud?.buffSlotWidgets : this._combatHud?.targetBuffSlotWidgets;
    if (Array.isArray(slotWidgets) && slotWidgets.length > 0) {
      for (let i = 0; i < slotWidgets.length; i++) {
        const slot = slotWidgets[i];
        const ef = list[i] || null;
        if (!ef) {
          slot.style.display = 'none';
          slot.innerHTML = '';
          continue;
        }
        slot.style.display = '';
        const tpl = this.wasm?.lookupSkillById?.(ef.skillId) || null;
        const sec = Math.max(0, Math.ceil((Number(ef.remainingMs) || 0) / 1000));
        const buffName = (tpl?.desc && this.wasm?.lookupString?.(tpl.desc)) || tpl?.name || `#${ef.skillId}`;
        renderItemViewSlot(this, slot, {
          label: `${this._cleanDisplayText?.(buffName) || buffName}${sec > 0 ? ` (${sec}s)` : ''}`,
          shortLabel: sec > 0 ? `${sec}s` : `#${ef.skillId}`,
          iconName: tpl?.iconName || '',
          preset: 'v4_buff_slot',
          filled: true
        });
        slot.dataset.buffSkillId = String(ef.skillId || 0);
        slot.dataset.buffRemSec = String(sec);
        if (!slot.dataset.buffTooltipWired) {
          slot.dataset.buffTooltipWired = '1';
          slot.style.pointerEvents = 'auto';
          slot.addEventListener('mouseenter', (evMouse) => {
            const sid = Number(slot.dataset.buffSkillId || 0);
            if (sid > 0) this.tooltipManager?.showSkillTooltip?.({ skillId: sid, level: 1, remainingSec: Number(slot.dataset.buffRemSec || 0) }, evMouse.clientX, evMouse.clientY);
          });
          slot.addEventListener('mouseleave', () => this.tooltipManager?.hide?.());
          if (isSelf) {
            slot.addEventListener('contextmenu', (evCtx) => {
              evCtx.preventDefault();
              this.protocol?.sendSkillCancel?.();
            });
          }
        }
      }
      return;
    }

    const host = isSelf ? this._combatHud?.buffStrip : this._combatHud?.targetBuffStrip;
    if (!host) return;
    host.innerHTML = '';
    for (let i = 0; i < Math.min(12, list.length); i++) {
      const ef = list[i];
      const badge = document.createElement('div');
      badge.className = 'cry-ui-buff-badge';
      const sec = Math.max(0, Math.ceil((Number(ef.remainingMs) || 0) / 1000));
      badge.textContent = sec > 0 ? `#${ef.skillId}\n${sec}s` : `#${ef.skillId}`;
      host.appendChild(badge);
    }
  },

  showChainSkillProc(chains = [], timeWindowMs = 5000) {
    this._initQuickbarsState();
    this._activeChainProcs = Array.isArray(chains) ? chains : [];
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const dur = Math.max(1000, Number(timeWindowMs) || 5000);
    this._chainProcExpiresAt = now + dur;
    renderRichChainSkillPopup(this, this._activeChainProcs, dur);
    this._refreshQuickbarSlots();
  },

  handleGatherUpdate(ev) {
    return updateGatherProgressUi(this, ev);
  },

  dismissGatherGauge() {
    dismissGatherGaugeUi(this);
  },

  clearChainSkillProc() {
    this._activeChainProcs = [];
    this._chainProcExpiresAt = 0;
    if (this._combatHud?.chainPopup) {
      this._combatHud.chainPopup.style.display = 'none';
      this._combatHud.chainPopup.innerHTML = '';
    }
    this._refreshQuickbarSlots();
  },

  triggerChainProc(index = 0) {
    const ch = this._activeChainProcs?.[index];
    if (!ch) return false;
    const tgtId = Number(this.protocol?.selectedTarget?.objectId || this.scene?.selectedTargetObjectId || 0);
    const ok = this.protocol?.sendCastSpell?.({
      spellId: ch.skillId,
      level: ch.reqLevel || 1,
      targetType: 0,
      targetObjectId: tgtId
    }) ?? false;
    this.clearChainSkillProc();
    return ok;
  },


  handleDieEvent(ev = {}) {
    if (typeof document === 'undefined' || !this.rootEl) return;
    this.dismissReviveDialog();
    const bd = document.createElement('div');
    bd.id = 'cry-ui-revive-backdrop';
    bd.className = 'cry-ui-passkey-backdrop';

    const tree = this.wasm?.uiScreens?.resurrectDialog?.tree || null;
    const dlgNode = tree?.tag === 'Dialog' ? tree : (tree?.children?.find((c) => c.tag === 'Dialog') || null);
    const vw = typeof window !== 'undefined' ? (window.innerWidth || 1280) : 1280;
    const vh = typeof window !== 'undefined' ? (window.innerHeight || 720) : 720;

    let selectedReviveType = 0;
    const rec = buildXmlDialogWindow(this, {
      id: 'cry-ui-revive-window',
      dialogNode: dlgNode,
      titleText: this._cleanDisplayText(this.tr('STR_RESURRECT_DIALOG__TITLE')) || 'Ressuscitacao',
      fallbackWidth: 440,
      fallbackHeight: 320,
      viewportW: vw,
      viewportH: vh,
      draggable: true,
      zIndex: 4250,
      onClose: () => this.dismissReviveDialog(),
      onButtonClick: (item) => {
        if (item.name === 'ok') {
          this.protocol?.sendRevive?.(selectedReviveType);
          this.dismissReviveDialog();
        }
      }
    });

    const infoHost = rec.widgets.get('resurrect_info') || rec.bodyHost;
    const listHost = rec.widgets.get('resurrect_list') || rec.footer || rec.bodyHost;
    const infoEl = document.createElement('div');
    infoEl.className = 'cry-pak-prose';
    infoEl.textContent = this._cleanDisplayText(this.tr('STR_RESURRECT_MESSAGE')) || 'Seu personagem foi derrotado. Escolha onde ressuscitar:';
    infoHost.appendChild(infoEl);

    const actionsTarget = rec.isPakXml ? document.createElement('div') : listHost;
    if (rec.isPakXml) actionsTarget.className = 'cry-pak-list-stack';
    const addOption = (label, reviveType) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cry-pak-action-btn cry-ui-chain-btn';
      btn.textContent = label;
      btn.addEventListener('click', () => {
        selectedReviveType = reviveType;
        this.protocol?.sendRevive?.(reviveType);
        this.dismissReviveDialog();
      });
      actionsTarget.appendChild(btn);
    };

    addOption('Ressuscitar no Obelisco', 0);
    if (ev.allowReviveByItem) addOption('Pedra de Ressurreicao', 2);
    if (ev.allowReviveBySkill) addOption('Habilidade de Ressurreicao', 3);
    if (ev.remainingKiskSeconds > 0) addOption('Ressuscitar no Kisk', 4);
    if (ev.allowInstanceRevive) addOption('Entrada da Instancia', 6);
    if (rec.isPakXml) listHost.appendChild(actionsTarget);

    bd.appendChild(rec.el);
    document.body.appendChild(bd);
  },

  dismissReviveDialog() {
    if (typeof document === 'undefined') return;
    document.getElementById('cry-ui-revive-backdrop')?.remove?.();
  },

  updatePlayerStats(stats) {
    if (!stats) return;
    this._lastStats = stats;
    this.hudStore?.patch?.({
      playerStats: stats,
      hp: Number(stats.hp ?? 0),
      maxHp: Math.max(1, Number(stats.maxHp || 1)),
      mp: Number(stats.mp ?? 0),
      maxMp: Math.max(1, Number(stats.maxMp || 1)),
      dp: Number(stats.dp ?? 0),
      maxDp: Math.max(1, Number(stats.maxDp || 4000))
    });
    if (!this._hudWidgets) return;
    const { lvlEl, hpGaugeEl, mpGaugeEl, dpGauge1El, dpGauge2El, dpGauge3El, dpTextEl, expGaugeEl, boostMarkerEl } = this._hudWidgets;
    if (boostMarkerEl) {
      const inCombat = Boolean(stats.inCombat || this.scene?.inCombat || this.protocol?.inCombat);
      boostMarkerEl.style.display = inCombat ? '' : 'none';
    }
    if (lvlEl && stats.level) {
      const txt = lvlEl.querySelector?.('.cry-ui-widget-text');
      if (txt) txt.textContent = String(stats.level);
      else lvlEl.textContent = String(stats.level);
    }
    const isPt = resolveEffectivePtLang(this);
    const numLoc = isPt ? 'pt-BR' : 'en-US';
    const maxHp = Math.max(1, Number(stats.maxHp || 1));
    const curHp = Math.max(0, Number(stats.hp ?? maxHp));
    if (hpGaugeEl) this.setGaugeValue(hpGaugeEl, curHp / maxHp, `${curHp.toLocaleString(numLoc)}/${maxHp.toLocaleString(numLoc)}`);

    const maxMp = Math.max(1, Number(stats.maxMp || 1));
    const curMp = Math.max(0, Number(stats.mp ?? maxMp));
    if (mpGaugeEl) this.setGaugeValue(mpGaugeEl, curMp / maxMp, `${curMp.toLocaleString(numLoc)}/${maxMp.toLocaleString(numLoc)}`);

    const maxDp = Math.max(1, Number(stats.maxDp || 4000));
    const curDp = Math.max(0, Number(stats.dp ?? 0));
    if (dpGauge1El) this.setGaugeValue(dpGauge1El, Math.max(0, Math.min(1, curDp / 2000)), null);
    if (dpGauge2El) this.setGaugeValue(dpGauge2El, Math.max(0, Math.min(1, (curDp - 2000) / 2000)), null);
    if (dpGauge3El) this.setGaugeValue(dpGauge3El, Math.max(0, Math.min(1, (curDp - 4000) / 2000)), null);
    if (dpTextEl) {
      const dpLabel = `${curDp.toLocaleString(numLoc)}/${maxDp.toLocaleString(numLoc)}`;
      const dpTxt = dpTextEl.querySelector?.('.cry-ui-widget-text');
      if (dpTxt) {
        dpTxt.textContent = dpLabel;
        dpTxt.style.justifyContent = 'center';
        dpTxt.style.color = '#ffe9a6';
        dpTxt.style.fontWeight = '700';
        dpTxt.style.textShadow = '0 1px 2px #000, 0 0 4px #000';
      } else {
        dpTextEl.textContent = dpLabel;
        dpTextEl.style.color = '#ffe9a6';
        dpTextEl.style.fontSize = '10px';
        dpTextEl.style.fontWeight = '700';
        dpTextEl.style.textShadow = '0 1px 2px #000, 0 0 4px #000';
      }
    }

    if (expGaugeEl && Number.isFinite(Number(stats.exp)) && Number(stats.maxExp) > 0) {
      this.setGaugeValue(expGaugeEl, Number(stats.exp) / Number(stats.maxExp), null);
    }
    this.refreshFlyGaugeHud?.();
    this._mobileHud?.syncStats?.(stats);
  },

  updateTargetFrame(target = null, ev = null) {
    if (!this._hudWidgets?.targetWrap) return;
    const {
      targetWrap, targetNameEl, targetLvlEl, targetHpGaugeEl, targetDistEl,
      targetBoostMarkerEl, targetExecMarkEl
    } = this._hudWidgets;
    const objectId = Number(target?.objectId || ev?.targetObjectId || 0);
    if (!target && !objectId) {
      targetWrap.style.display = 'none';
      this.hudStore?.patch?.({ target: null, targetObjectId: 0 });
      syncTargetTelemetryAndRing(this, null, null, { isSelf: false, objectId: 0 });
      this._mobileHud?.syncTarget?.(null);
      return;
    }
    this.hudStore?.patch?.({ target: target || { objectId }, targetObjectId: objectId });
    targetWrap.style.display = 'block';
    const selfId = Number(this.protocol?.selectedChar?.objectId || this.scene?.localPlayerObjectId || 0);
    const isSelf = Boolean(selfId && objectId === selfId);
    const remoteEnt = (!isSelf && objectId)
      ? (this.scene?._lastRemoteEntities || this.wasm?.getWorldEntities?.()?.entities || []).find((e) => Number(e?.objectId) === objectId) || null
      : null;
    const mergedTgt = remoteEnt ? { ...remoteEnt, ...target } : (target || {});
    const npcTpl = (mergedTgt.isNpc && mergedTgt.templateId) ? (this.wasm?.lookupNpcById?.(mergedTgt.templateId) || null) : null;
    const attitude = classifyTargetAttitude(mergedTgt, isSelf);
    const grade = classifyTargetGrade(mergedTgt, npcTpl);
    const containers = this._targetContainers || null;
    let activeNameEl = targetNameEl;
    let activeLvlEl = targetLvlEl;
    let activeHpEl = targetHpGaugeEl;
    let activeBoostEl = targetBoostMarkerEl;
    let activeExecEl = targetExecMarkEl;
    let activeEmblemEl = this._hudWidgets?.targetEmblemEl || null;
    if (containers) {
      const picked = containers[grade] || containers.normal;
      for (const cRec of Object.values(containers)) {
        if (cRec?.root) cRec.root.style.display = (cRec === picked) ? 'block' : 'none';
      }
      if (picked) {
        activeNameEl = picked.nameEl || activeNameEl;
        activeLvlEl = picked.levelEl || activeLvlEl;
        activeHpEl = picked.hpGaugeEl || activeHpEl;
        activeBoostEl = picked.boostMarkerEl || activeBoostEl;
        activeExecEl = picked.execMarkEl || activeExecEl;
        activeEmblemEl = picked.emblemEl || activeEmblemEl;
      }
    }
    targetWrap.dataset.targetGrade = grade;
    renderTargetDiskEmblem(this, activeEmblemEl, mergedTgt, npcTpl, { isSelf, attitude, grade });
    let rawName = mergedTgt.name || '';
    if ((!rawName || /^#\d+$/.test(rawName)) && isSelf) rawName = this.protocol?.selectedChar?.name || '';
    if ((!rawName || /^#\d+$/.test(rawName)) && mergedTgt.templateId) {
      rawName = this.wasm?.resolveNpcDisplayName?.(mergedTgt) || '';
    }
    const nameStr = (rawName && !/^#\d+$/.test(rawName))
      ? (this._cleanDisplayText?.(rawName) || rawName)
      : (objectId ? `#${objectId}` : '');
    const nameColor = attitude === 'hostile' ? '#ff9d94' : (attitude === 'neutral' ? '#ffeaa0' : '#f4f0e0');
    if (activeNameEl) {
      const lbl = activeNameEl.querySelector?.('.cry-ui-widget-text') || activeNameEl;
      lbl.textContent = nameStr;
      lbl.style.color = nameColor;
      lbl.style.fontWeight = '700';
      lbl.style.textShadow = '0 1px 2px rgba(0,0,0,0.98), 0 0 4px rgba(0,0,0,0.92)';
      lbl.style.fontSize = nameStr.length > 20 ? '9.5px' : '11.5px';
      lbl.style.whiteSpace = 'nowrap';
      lbl.style.overflow = 'hidden';
      lbl.style.textOverflow = 'ellipsis';
      if (lbl === activeNameEl) {
        activeNameEl.style.display = 'flex';
        activeNameEl.style.alignItems = 'center';
      }
    }
    if (activeLvlEl) {
      const lvVal = mergedTgt.level || (isSelf ? (this.protocol?.playerStats?.level || this.protocol?.selectedChar?.level) : 0);
      const lvStr = lvVal ? String(lvVal) : '';
      const lbl = activeLvlEl.querySelector?.('.cry-ui-widget-text');
      if (lbl) lbl.textContent = lvStr;
      else {
        activeLvlEl.textContent = lvStr;
        activeLvlEl.style.color = '#f2cf72';
        activeLvlEl.style.fontSize = '11px';
        activeLvlEl.style.display = 'flex';
        activeLvlEl.style.alignItems = 'center';
        activeLvlEl.style.justifyContent = 'center';
      }
    }
    if (activeHpEl) {
      const rawPct = ev?.hpPercent ?? mergedTgt.hpPercent ?? mergedTgt.hpPct;
      const hpPct = Number.isFinite(Number(rawPct)) ? Math.max(0, Math.min(1, Number(rawPct) / 100)) : 1.0;
      this.setGaugeValue(activeHpEl, hpPct, null);
    }
    if (targetDistEl && this.scene?.charPos) {
      let dist = 0;
      if (!isSelf) {
        const snap = objectId ? this.scene?._remoteSnapshotState?.get(objectId) : null;
        const px = Number(this.scene.charPos[0]) || 0;
        const py = -(Number(this.scene.charPos[2]) || 0);
        const tx = snap ? snap.wx : (Number(mergedTgt.x) || 0);
        const ty = snap ? -snap.wz : (Number(mergedTgt.y) || 0);
        dist = Math.hypot(tx - px, ty - py);
      }
      const distLabel = dist < 10 ? `${dist.toFixed(1)}m` : `${Math.round(dist)}m`;
      targetDistEl.textContent = distLabel;
      targetDistEl.style.color = '#d9e7ef';
      targetDistEl.style.fontSize = '10.5px';
      targetDistEl.style.display = 'flex';
      targetDistEl.style.alignItems = 'center';
      targetDistEl.style.justifyContent = 'center';
    }
    if (activeBoostEl) {
      activeBoostEl.style.display = mergedTgt.inCombat ? '' : 'none';
    }
    if (activeExecEl) {
      activeExecEl.style.display = mergedTgt.isExecutable ? '' : 'none';
    }
    syncTargetTelemetryAndRing(this, targetWrap, mergedTgt, { isSelf, objectId });
    this._mobileHud?.syncTarget?.(mergedTgt, ev);
  },

  updateWorldCoords(x, y, z) {
    if (!this._hudWidgets) return;
    if (this._hudWidgets.timeTextEl && Number.isFinite(Number(x))) {
      // Authentic Atreia server clock from SM_GAME_TIME (1 real sec = 12 game sec = 0.2 game min)
      let atreiaMin;
      if (Number.isFinite(Number(this.scene?.serverGameTimeMinutes))) {
        const elapsedSec = this.scene?.serverGameTimeReceivedAtMs
          ? Math.max(0, (Date.now() - this.scene.serverGameTimeReceivedAtMs) * 0.001)
          : 0;
        atreiaMin = Math.floor(Number(this.scene.serverGameTimeMinutes) + elapsedSec * 0.2) % 1440;
      } else {
        atreiaMin = Math.floor((Date.now() * 0.0002) % 1440);
      }
      const hr = Math.floor(atreiaMin / 60) % 24;
      const mn = atreiaMin % 60;
      this._hudWidgets.timeTextEl.textContent = `${String(hr).padStart(2, '0')}:${String(mn).padStart(2, '0')}`;
      this._hudWidgets.timeTextEl.title = `X: ${Math.round(x)}, Y: ${Math.round(y)}, Z: ${Math.round(Number(z) || 0)}`;
      this._hudWidgets.timeTextEl.style.color = '#dde9f0';
      this._hudWidgets.timeTextEl.style.fontSize = '11px';

      // Authentic game_hud_s2 radar_dialog time_notice: state 0 = v3_hud_map_sun (06:00-18:59), state 1 = v3_hud_map_moon (19:00-05:59)
      const timeNoticeEl = this._hudWidgets.timeNoticeEl;
      if (timeNoticeEl) {
        const isNight = hr < 6 || hr >= 19;
        const noticeState = isNight ? '1' : '0';
        this.setWidgetSkinState?.(timeNoticeEl, noticeState, {
          fallbackSkin: isNight ? 'v3_hud_map_moon' : 'v3_hud_map_sun'
        });
      }

      const timeSlotEl = this._hudWidgets.timeSlotEl;
      if (timeSlotEl && typeof this.renderSkinDataUrl === 'function') {
        const phase = hr >= 5 && hr < 7 ? 'dawn'
          : (hr >= 7 && hr < 11 ? 'morning'
            : (hr >= 11 && hr < 17 ? 'day'
              : (hr >= 17 && hr < 19 ? 'dusk'
                : (hr >= 19 && hr < 21 ? 'evening' : 'night'))));
        if (this._lastRadarTimePhase !== phase) {
          this._lastRadarTimePhase = phase;
          const skinName = `v5_radar_time_${phase}`;
          const url = this.renderSkinDataUrl(skinName, 26, 26);
          if (url) {
            timeSlotEl.style.backgroundImage = `url("${url}")`;
            timeSlotEl.style.backgroundSize = '100% 100%';
          }
        }
      }
    }
  },

  appendChatMessage(ev) {
    const log = this._hudWidgets?.chatLog;
    if (!log || !ev?.message) return;
    const rawClean = String(ev.message).replace(/[\x00-\x1f\x7f\uE000-\uF8FF]/g, '').trim();
    const userClassLabel = this._lastStats?.className
      || this.protocol?.selectedChar?.className
      || 'Daeva';
    let cleanBody = rawClean.replace(/\[%userclass\]/gi, userClassLabel);
    if (!ev.senderName) {
      if (resolveEffectivePtLang(this)) {
        cleanBody = cleanBody
          .replace(/^You have joined the LFG Channel\.?$/i, 'Você entrou no canal Procurando Grupo.')
          .replace(/^You have joined the (.+?) trade channel\.?$/i, 'Você entrou no canal de comércio de $1.')
          .replace(/^You have joined the (.+?) region channel\.?$/i, 'Você entrou no canal regional de $1.')
          .replace(/^You have joined the (.+?) channel\.?$/i, 'Você entrou no canal $1.');
      }
    }
    if (!cleanBody) return;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!ev.senderName && this._lastSysChatBody === cleanBody && (nowMs - (this._lastSysChatAtMs || 0)) < 1500) {
      return;
    }
    if (!ev.senderName) {
      this._lastSysChatBody = cleanBody;
      this._lastSysChatAtMs = nowMs;
    }
    if (ev.senderName && this._pendingLocalChatEcho?.msg === cleanBody) {
      clearTimeout(this._pendingLocalChatEcho.timer);
      this._pendingLocalChatEcho = null;
    }
    const row = document.createElement('div');
    const rowKind = ev.kind === 'channel'
      ? ' cry-ui-chat-channel'
      : ((ev.kind === 'say' || ev.senderName) ? ' cry-ui-chat-say' : '');
    row.className = `cry-ui-chat-row${rowKind}`;
    const prefix = ev.senderName ? `[${ev.senderName}]: ` : '';
    const lineText = `${prefix}${cleanBody}`;
    row.textContent = lineText;
    log.appendChild(row);
    this._mobileHud?.appendChat?.(lineText);
    while (log.children.length > 60) {
      log.removeChild(log.firstChild);
    }
    log.scrollTop = log.scrollHeight;
  }

};
