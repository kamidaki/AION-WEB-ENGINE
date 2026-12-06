// frontend/js/ui/screens/CharCreateWizardController.js
// Multi-step character creation wizard (race, class + skill videos, name check, create/delete responses).

import { getClassSkillVideos } from '../assets/CryUiHelpers.js';

export const charCreateWizardMethods = {
  handleNicknameCheck(ev) {
    if (!ev) return;
    const ok = Boolean(ev.available || ev.code === 0);
    const candidate = this._lastCheckedNickname || '';
    const isBra = /^bra$/i.test(this.wasm?.clientConfig?.activeLanguage || '');
    const availText = this._cleanDisplayText(this.tr('STR_MSG_CHARACTER_NAME_OK'))
      || (isBra ? 'Nome disponível para criação.' : 'This character name is available.');
    const takenText = this._cleanDisplayText(this.tr('STR_MSG_CHARACTER_NAME_EXIST'))
      || (isBra ? 'Nome indisponível ou já utilizado.' : 'This character name is unavailable.');
    const msg = ok
      ? `${candidate ? candidate + ': ' : ''}${availText}`
      : takenText;
    this.showMessageBox({
      title: this._cleanDisplayText(this.tr('STR_LOBBY_CREATE__CUSTOM_NAME_CHECK')) || (isBra ? 'Verificar Nome' : 'Check Name'),
      message: msg
    });
  },

  _createDefaultAppearanceState() {
    return {
      voice: 0,
      skinRGB: 0xFFDFC4B4,
      hairRGB: 0xFF3A2820,
      eyeRGB: 0xFF446688,
      lipRGB: 0xFFB56969,
      face: 1,
      hair: 1,
      tattoo: 0,
      faceContour: 0,
      expression: 0,
      faceExpression: 0,
      sliders: new Array(49).fill(0),
      height: 1.0,
      heightPercent: 100
    };
  },

  async _openCreateCharacterModal() {
    if (typeof document === 'undefined' || !this.rootEl) return;
    this.dismissMessageBox();
    this._createWizardState = {
      step: 1,
      race: 0,
      raceChosen: false,
      classId: 1,
      gender: 1,
      charName: '',
      skillVideoIdx: 0,
      armorMode: 'normal',
      appearance: this._createDefaultAppearanceState()
    };
    await this._renderCreateWizardStep(1);
  },

  async _renderCreateWizardStep(step = 1) {
    if (!this.rootEl || typeof document === 'undefined') return;
    this.closeAllGameplayWindows();
    this._bindInWorldHotkeys();
    this._currentScreenMode = 'char_create';
    const state = (this._createWizardState ||= {
      step: 1, race: 0, raceChosen: false, classId: 1, gender: 1, charName: '', skillVideoIdx: 0, armorMode: 'light',
      appearance: this._createDefaultAppearanceState()
    });
    if (!state.appearance) state.appearance = this._createDefaultAppearanceState();
    state.step = step;
    this._lastScreenArgs = { createStep: step };

    await this.wasm?.ensureClientCatalogsAsync?.();
    const createTree = await this._ensureDialogTree('charCreate', 'ui/ui_create.xml');

    const dialogName = step === 1
      ? 'create_race_dialog'
      : step === 2
        ? 'create_class_dialog'
        : 'create_char_dialog';
    const dlgNode = createTree?.children?.find((d) => d.attrs?.name === dialogName) || null;
    if (!dlgNode) {
      return this._renderCreateFallbackModal();
    }
    await this.prepareUiAssets(dlgNode);

    if (typeof this.onEnterCharSelect === 'function') {
      this.onEnterCharSelect(this._lastCharacters || [], {
        _isCreate: true,
        _createStep: step,
        _raceChosen: Boolean(state.raceChosen),
        race: state.race,
        gender: state.gender,
        classId: state.classId,
        name: state.charName || '',
        appearance: state.appearance,
        _armorMode: state.armorMode || 'light'
      });
    }

    const vw = window.innerWidth || document.documentElement?.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement?.clientHeight || 720;
    const skipNames = step === 3
      ? new Set(['__saveload_buttons__', 'npc_custom', 'custom_preset', 'custom_body'])
      : (step === 2 && this.protocol?.compat?.sessionState?.isClassVisible?.('class_14') === false
        ? new Set(['class_14'])
        : null);
    if (step === 2 && state.classId === 20 && this.protocol?.compat?.sessionState?.isClassVisible?.('class_14') === false) {
      state.classId = 1;
    }

    const wrap = document.createElement('div');
    wrap.id = 'cry-ui-char-create';
    wrap.className = 'cry-ui-dialog-layer cry-ui-create-layer';
    wrap.dataset.createStep = String(step);

    const CREATE_CLASS_BTN_MAP = {
      class_1: 1,
      class_2: 2,
      class_3: 4,
      class_4: 5,
      class_5: 7,
      class_6: 8,
      class_7: 10,
      class_8: 11,
      class_9: 13,
      class_10: 16,
      class_11: 19,
      class_12: 22,
      class_13: 25,
      class_14: 20
    };
    const CLASS_EMBLEM_STATE_BY_ID = {
      1: '0', 2: '1', 4: '2', 5: '3', 7: '4', 8: '5',
      10: '6', 11: '7', 13: '8', 16: '9', 19: '10', 22: '11', 25: '12', 20: '10'
    };
    const ROLE_TAG_STYLE = {
      physical: { cls: 'role-physical', fallback: 'Physical' },
      magical: { cls: 'role-magic', fallback: 'Magic' },
      attack: { cls: 'role-attack', fallback: 'Attack' },
      defend: { cls: 'role-tank', fallback: 'Defense' },
      protect: { cls: 'role-tank', fallback: 'Protect' },
      heal: { cls: 'role-heal', fallback: 'Heal' },
      buff: { cls: 'role-buff', fallback: 'Buff' },
      assassination: { cls: 'role-abnormal', fallback: 'Assassination' },
      abnormal: { cls: 'role-abnormal', fallback: 'Abnormal' },
      shortdistance: { cls: 'role-melee', fallback: 'Melee' },
      middledistance: { cls: 'role-midrange', fallback: 'Mid Range' },
      longdistance: { cls: 'role-ranged', fallback: 'Long Range' }
    };

    const { dialogRect, items } = this.resolveDialogLayout(dlgNode, vw, vh, {
      refScreenW: 1920,
      refScreenH: 1080,
      skipNames
    });
    const dlgScale = dialogRect?.scale || Math.min(vw / 1920, vh / 1080);

    let previewEls = null;
    const syncWizardHighlights = (widgets) => {
      if (step === 1) {
        const lBtn = widgets.get('create_race_light');
        const dBtn = widgets.get('create_race_dark');
        const lLore = widgets.get('htmlview_race_light')?.querySelector?.('.cry-pak-race-lore');
        const dLore = widgets.get('htmlview_race_dark')?.querySelector?.('.cry-pak-race-lore');
        const isLightSel = Boolean(state.raceChosen && state.race === 0);
        const isDarkSel = Boolean(state.raceChosen && state.race === 1);
        if (typeof this.setButtonSelectedSkin === 'function') {
          this.setButtonSelectedSkin(lBtn, isLightSel);
          this.setButtonSelectedSkin(dBtn, isDarkSel);
        } else {
          lBtn?.classList?.toggle?.('selected', isLightSel);
          dBtn?.classList?.toggle?.('selected', isDarkSel);
        }
        lLore?.classList?.toggle?.('selected', isLightSel);
        dLore?.classList?.toggle?.('selected', isDarkSel);
        const nextBtn = widgets.get('next_button');
        if (nextBtn) nextBtn.disabled = !state.raceChosen;
      } else if (step === 2) {
        if (Number(state.classId) === 19) state.gender = 1; // Lumines is female-only
        for (const [btnName, cid] of Object.entries(CREATE_CLASS_BTN_MAP)) {
          const cb = widgets.get(btnName);
          if (typeof this.setButtonSelectedSkin === 'function') this.setButtonSelectedSkin(cb, state.classId === cid);
          else cb?.classList?.toggle?.('selected', state.classId === cid);
        }
        const mBtn = widgets.get('Lobby_men_button');
        const wBtn = widgets.get('Lobby_women_button');
        if (mBtn) mBtn.disabled = Number(state.classId) === 19;
        if (typeof this.setButtonSelectedSkin === 'function') {
          this.setButtonSelectedSkin(mBtn, state.gender === 0);
          this.setButtonSelectedSkin(wBtn, state.gender === 1);
        } else {
          mBtn?.classList?.toggle?.('selected', state.gender === 0);
          wBtn?.classList?.toggle?.('selected', state.gender === 1);
        }
        const clsTitle = widgets.get('class_name_detail');
        const resolvedName = this.wasm?.resolveClassDisplayNameSync?.(state.classId) || String(state.classId);
        if (clsTitle) {
          let lbl = clsTitle.querySelector?.('.cry-ui-widget-text');
          if (!lbl && typeof document !== 'undefined') {
            clsTitle.textContent = '';
            lbl = document.createElement('div');
            lbl.className = 'cry-ui-widget-text cry-class-title-text';
            clsTitle.appendChild(lbl);
          }
          if (lbl) {
            lbl.textContent = resolvedName;
            lbl.style.justifyContent = 'center';
            lbl.style.alignItems = 'center';
            lbl.style.color = '#ffffff';
            lbl.style.fontSize = `${Math.max(20, Math.round(36 * dlgScale))}px`;
            lbl.style.fontFamily = '"Cinzel", "Georgia", "Times New Roman", serif';
            lbl.style.fontWeight = '600';
            lbl.style.letterSpacing = '0.02em';
            lbl.style.textShadow = '0 2px 8px rgba(0, 0, 0, 0.92)';
          } else {
            clsTitle.textContent = resolvedName;
          }
        }
        // Class circular emblem in right sidebar (Aion0014..0015 parity)
        const emblemEl = widgets.get('class_emblem');
        if (emblemEl) {
          const embState = CLASS_EMBLEM_STATE_BY_ID[Number(state.classId)] || '0';
          const embSkin = this._resolvePresetSkin('class_select_emblem', embState) || this._resolvePresetSkin('class_select_emblem', '0');
          const embUrl = embSkin ? this.renderSkinDataUrl(embSkin, 188, 158) : null;
          if (embUrl) {
            emblemEl.style.backgroundImage = `url("${embUrl}")`;
            emblemEl.style.backgroundSize = '100% 100%';
            emblemEl.style.backgroundColor = 'transparent';
          }
        }
        const clsInfo = this.wasm?._classInfoMap?.get?.(Number(state.classId));
        const infoByName = clsInfo?.className ? this.wasm?._classInfoByName?.get?.(String(clsInfo.className).toLowerCase()) : null;
        // Role tag pills (Physical / Magic / Abnormal / Melee / Heal / Ranged)
        const infoGridEl = widgets.get('info_grid');
        if (infoGridEl && typeof document !== 'undefined') {
          infoGridEl.innerHTML = '';
          const pillsWrap = document.createElement('div');
          pillsWrap.className = 'cry-class-role-pills';
          const tags = Array.isArray(infoByName?.tags) && infoByName.tags.length > 0 ? infoByName.tags : ['physical', 'attack', 'shortdistance'];
          for (const rawTag of tags.slice(0, 4)) {
            const key = `STR_UI_CLASS_TAG_${rawTag.toUpperCase()}`;
            const locTag = this._cleanDisplayText(this.tr(key));
            const st = ROLE_TAG_STYLE[rawTag] || { cls: 'role-physical', fallback: rawTag };
            const pill = document.createElement('div');
            pill.className = `cry-class-role-pill ${st.cls}`;
            pill.textContent = locTag || st.fallback;
            pillsWrap.appendChild(pill);
          }
          infoGridEl.appendChild(pillsWrap);
        }
        // 6 stat bars (Power, Health, Accuracy, Agility, Knowledge, Will)
        const stats = infoByName?.stats || { str: 105, vit: 105, dex: 100, agi: 100, kno: 95, wil: 95 };
        const statVals = [stats.str, stats.vit, stats.dex, stats.agi, stats.kno, stats.wil];
        for (let si = 0; si < 6; si++) {
          const gEl = widgets.get(`class_attr_graph_gauge0${si + 1}`);
          if (gEl) {
            const ratio = Math.max(0.18, Math.min(1.0, (Number(statVals[si]) || 90) / 120.0));
            this.setGaugeValue(gEl, ratio);
          }
        }
        if (previewEls) {
          const rawDesc = infoByName?.descRaw ? this._cleanDisplayText(this.tr(infoByName.descRaw)) : '';
          previewEls.descEl.textContent = rawDesc || `Prévia de habilidades da classe ${resolvedName}.`;
          const videos = getClassSkillVideos(state.classId);
          const xmlSkills = Array.isArray(infoByName?.skills) ? infoByName.skills : [];
          const vIdx = Math.max(0, Math.min(videos.length - 1, Number(state.skillVideoIdx) || 0));
          const activeVid = videos[vIdx];
          if (activeVid && previewEls.videoEl.dataset.activeFile !== activeVid.filename) {
            previewEls.videoEl.dataset.activeFile = activeVid.filename;
            previewEls.videoEl.src = activeVid.url;
            if (previewEls.modalEl?.style?.display !== 'none') {
              previewEls.videoEl.play?.().catch(() => { });
            }
          }
          const resolveSkillStrings = (skMeta) => {
            if (!skMeta) return { title: '', desc: '' };
            const stripRank = (s) => String(s || '').replace(/\s+(?:I|II|III|IV|V|eu)$/i, '').trim();
            const iconKey = String(skMeta.iconName || '').replace(/^live_/i, '').trim();
            const tryKeys = (keys) => {
              for (const k of keys) {
                if (!k) continue;
                const v = this._cleanDisplayText(this.tr(k));
                if (v && v !== k) return v;
              }
              return '';
            };
            const titleRaw = tryKeys([
              skMeta.desc,
              iconKey ? `STR_SKILL_${iconKey}` : '',
              iconKey ? `STR_PreChain_${iconKey.replace(/_G\d+$/i, '')}` : ''
            ]);
            const descRaw = tryKeys([
              skMeta.descLong,
              iconKey ? `STR_SKILL_${iconKey}_DESC` : '',
              iconKey ? `STR_${iconKey}_DESC` : ''
            ]);
            return { title: stripRank(titleRaw), desc: descRaw };
          };
          const activeSkillMeta = xmlSkills[vIdx]?.skillName ? this.wasm?.lookupSkillByName?.(xmlSkills[vIdx].skillName) : null;
          const activeSkillTxt = resolveSkillStrings(activeSkillMeta);
          if (previewEls.captionEl) {
            previewEls.captionEl.textContent = activeSkillTxt.desc || activeSkillTxt.title || rawDesc || `${resolvedName} — Habilidade ${vIdx + 1}`;
          }
          previewEls.tabBtns.forEach((tb, idx) => {
            tb.classList.toggle('active', idx === vIdx);
            const skNameRaw = xmlSkills[idx]?.skillName || '';
            const skMeta = skNameRaw ? this.wasm?.lookupSkillByName?.(skNameRaw) : null;
            const skTxt = resolveSkillStrings(skMeta);
            const lblSpan = tb.querySelector?.('.cry-skill-video-tab-label');
            if (lblSpan) lblSpan.textContent = skTxt.title || `Habilidade ${idx + 1}`;
            const icoEl = tb.querySelector?.('.cry-skill-video-tab-icon');
            if (icoEl && skMeta?.iconName && icoEl.dataset.iconKey !== skMeta.iconName) {
              icoEl.dataset.iconKey = skMeta.iconName;
              this.resolveIconDataUrlAsync?.(skMeta.iconName)?.then?.((url) => {
                if (url && icoEl.dataset.iconKey === skMeta.iconName) {
                  icoEl.style.backgroundImage = `url("${url}")`;
                }
              }).catch(() => { });
            }
          });
        }
      }
    };

    let widgetsRef = null;
    const submitCreateFromXml = (nextBtn = null) => {
      const nameInput = widgetsRef?.get('char_name');
      const charName = String(nameInput?.value ?? state.charName ?? '').trim();
      state.charName = charName;
      if (charName.length < 2) {
        this.showMessageBox({
          title: this.tr('STR_LOBBY_SELECT__CREATE_CHARACTER') || 'Create Character',
          message: this.tr('STR_MSG_INVALID_CHAR_NAME') || 'Invalid character name (minimum 2 characters).'
        });
        return;
      }
      if (nextBtn) nextBtn.disabled = true;
      this.protocol?.createCharacter({
        charName,
        race: state.race,
        classId: state.classId,
        gender: state.gender,
        heightPercent: state.appearance?.heightPercent || 100,
        appearance: state.appearance
      });
    };

    const widgets = this._mountResolvedDialogItems(wrap, items, {
      onButtonClick: (item, btn) => {
        if (step === 1) {
          if (item.name === 'create_race_light') {
            state.race = 0;
            state.raceChosen = true;
            syncWizardHighlights(widgets);
            this.onEnterCharSelect?.(this._lastCharacters || [], { _isCreate: true, _createStep: 1, _raceChosen: true, race: 0, gender: state.gender, classId: state.classId, appearance: state.appearance });
            return;
          }
          if (item.name === 'create_race_dark') {
            state.race = 1;
            state.raceChosen = true;
            syncWizardHighlights(widgets);
            this.onEnterCharSelect?.(this._lastCharacters || [], { _isCreate: true, _createStep: 1, _raceChosen: true, race: 1, gender: state.gender, classId: state.classId, appearance: state.appearance });
            return;
          }
          if (item.name === 'next_button') {
            if (!state.raceChosen) return;
            this._renderCreateWizardStep(2);
            return;
          }
          if (item.name === 'prev_button' || item.name === 'quit_button') {
            this.renderCharSelectScreen(this.protocol?.characters || []);
            return;
          }
        } else if (step === 2) {
          if (item.name in CREATE_CLASS_BTN_MAP) {
            state.classId = CREATE_CLASS_BTN_MAP[item.name];
            state.skillVideoIdx = 0;
            syncWizardHighlights(widgets);
            this.onEnterCharSelect?.(this._lastCharacters || [], { _isCreate: true, _createStep: 2, _raceChosen: true, race: state.race, gender: state.gender, classId: state.classId, appearance: state.appearance });
            return;
          }
          if (item.name === 'Lobby_men_button' || item.name === 'Lobby_women_button') {
            state.gender = item.name === 'Lobby_men_button' ? 0 : 1;
            syncWizardHighlights(widgets);
            this.onEnterCharSelect?.(this._lastCharacters || [], { _isCreate: true, _createStep: 2, _raceChosen: true, race: state.race, gender: state.gender, classId: state.classId, appearance: state.appearance });
            return;
          }
          if (item.name === 'class_skilllist_btn') {
            if (previewEls?.modalEl) {
              const isOpen = previewEls.modalEl.style.display !== 'none';
              previewEls.modalEl.style.display = isOpen ? 'none' : 'flex';
              if (!isOpen) {
                Promise.resolve(this.wasm?.ensureExtendedGameCatalogsAsync?.()).then(() => {
                  syncWizardHighlights(widgets);
                }).catch(() => { });
                previewEls.videoEl?.play?.().catch(() => { });
              } else {
                previewEls.videoEl?.pause?.();
              }
            }
            return;
          }
          if (item.name === 'next_button') {
            this._renderCreateWizardStep(3);
            return;
          }
          if (item.name === 'prev_button') {
            this._renderCreateWizardStep(1);
            return;
          }
          if (item.name === 'quit_button') {
            this.renderCharSelectScreen(this.protocol?.characters || []);
            return;
          }
        } else if (step === 3) {
          if (item.name === 'next_button') {
            submitCreateFromXml(btn);
            return;
          }
          if (item.name === 'check_name') {
            const nameInput = widgets.get('char_name');
            const candidate = String(nameInput?.value ?? '').trim();
            const valid = /^[A-Za-zÀ-ÿ]{2,16}$/.test(candidate);
            if (!valid) {
              this.showMessageBox({
                title: this.tr('STR_LOBBY_CREATE__CUSTOM_NAME_CHECK') || 'Check Name',
                message: this.tr('STR_MSG_INVALID_CHAR_NAME') || 'Invalid name: use 2 to 16 letters.'
              });
              return;
            }
            this._lastCheckedNickname = candidate;
            if (!this.protocol?.checkNickname?.(candidate)) {
              this.showMessageBox({
                title: this.tr('STR_LOBBY_CREATE__CUSTOM_NAME_CHECK') || 'Check Name',
                message: `${candidate}: valid name format.`
              });
            }
            return;
          }
          if (item.name === 'prev_button') {
            state.charName = widgets.get('char_name')?.value || state.charName;
            this._renderCreateWizardStep(2);
            return;
          }
          if (item.name === 'quit_button') {
            this.renderCharSelectScreen(this.protocol?.characters || []);
            return;
          }
        }
      }
    });
    widgetsRef = widgets;

    if (step === 3) {
      await this._wireCharCreateStep3Controls({ state, widgets });
    }

    // Make bottom-left Quit / Previous labels clickable across all creation steps
    for (const [txtName, btnName] of [['Create_exit_txt', 'quit_button'], ['Create_back_txt', 'prev_button']]) {
      const tEl = widgets.get(txtName);
      const bEl = widgets.get(btnName);
      if (tEl && bEl) {
        tEl.style.pointerEvents = 'auto';
        tEl.style.cursor = 'pointer';
        tEl.addEventListener('click', (e) => { e.stopPropagation(); bEl.click(); });
      }
    }

    if (step === 1) {
      const resolveRaceLabel = (keys, fallback) => {
        for (const k of keys) {
          const val = this._cleanDisplayText(this.tr(k));
          if (val && val !== k) return val;
        }
        return fallback;
      };
      const parseRaceHtmlDesc = async (htmlPath) => {
        try {
          const rawBytes = await this.wasm?.readEntryBytesAsync?.(htmlPath);
          if (!rawBytes || rawBytes.byteLength < 12) return null;
          const txt = (rawBytes[0] === 0xff && rawBytes[1] === 0xfe)
            ? new TextDecoder('utf-16le').decode(rawBytes.subarray(2))
            : new TextDecoder('utf-8').decode(rawBytes);
          const paras = [...txt.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
            .map((m) => this._cleanDisplayText(m[1].replace(/<[^>]+>/g, ' ').trim()))
            .filter(Boolean);
          if (paras.length >= 2) {
            return { title: paras[0], body: paras.slice(1).join(' ') };
          }
        } catch {}
        return null;
      };
      const [lightHtml, darkHtml] = await Promise.all([
        parseRaceHtmlDesc('ui/Light_Desc.html'),
        parseRaceHtmlDesc('ui/Dark_Desc.html')
      ]);
      const elyosTitle = lightHtml?.title || resolveRaceLabel(['STR_LOBBY_CREATE__RACE_LIGHT', 'STR_RACE_ELYOS', 'STR_COMMON__LIGHT_RACE'], 'Elyos');
      const asmoTitle = darkHtml?.title || resolveRaceLabel(['STR_LOBBY_CREATE__RACE_DARK', 'STR_RACE_DARK', 'STR_COMMON__DARK_RACE'], 'Asmodian');
      const elyosLore = lightHtml?.body || resolveRaceLabel(['STR_LOGINSTAGE_LIGHT_DESC', 'STR_LOBBY_CREATE_RACE_LIGHT_DESC'], 'The Elyos are the rightful rulers of Elysea, the southern half of the broken world of Atreia. Their pride is the only thing that shines brighter than their gracefulness.');
      const asmoLore = darkHtml?.body || resolveRaceLabel(['STR_LOGINSTAGE_DARK_DESC', 'STR_LOBBY_CREATE_RACE_DARK_DESC'], 'Asmodians are the rulers of Asmodae, the northern half of the world of Atreia. Their brutal struggle for survival has made this faction harsh and uncompromising.');
      const populateRaceHtmlView = (hostEl, titleText, loreText, targetBtn) => {
        if (!hostEl || typeof document === 'undefined') return;
        hostEl.innerHTML = '';
        hostEl.style.pointerEvents = 'auto';
        const box = document.createElement('div');
        box.className = 'cry-pak-race-lore';
        const titleEl = document.createElement('div');
        titleEl.className = 'cry-pak-race-title';
        titleEl.textContent = titleText;
        const bodyEl = document.createElement('div');
        bodyEl.className = 'cry-pak-race-desc';
        bodyEl.textContent = loreText;
        box.appendChild(titleEl);
        box.appendChild(bodyEl);
        if (targetBtn) {
          box.addEventListener('click', (e) => { e.stopPropagation(); targetBtn.click(); });
          box.addEventListener('dblclick', (e) => { e.stopPropagation(); targetBtn.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
        }
        hostEl.appendChild(box);
      };
      const lBtn = widgets.get('create_race_light');
      const dBtn = widgets.get('create_race_dark');
      populateRaceHtmlView(widgets.get('htmlview_race_light'), elyosTitle, elyosLore, lBtn);
      populateRaceHtmlView(widgets.get('htmlview_race_dark'), asmoTitle, asmoLore, dBtn);
      if (lBtn) lBtn.addEventListener('dblclick', (e) => { e.stopPropagation(); state.race = 0; state.raceChosen = true; this._renderCreateWizardStep(2); });
      if (dBtn) dBtn.addEventListener('dblclick', (e) => { e.stopPropagation(); state.race = 1; state.raceChosen = true; this._renderCreateWizardStep(2); });
    } else if (step === 2) {
      const maleLabel = this._cleanDisplayText(this.tr('STR_OPTION_SOUND_MALE')) || this._cleanDisplayText(this.tr('STR_TOOLTIP_MAN')) || 'Male';
      const femaleLabel = this._cleanDisplayText(this.tr('STR_OPTION_SOUND_FEMALE')) || this._cleanDisplayText(this.tr('STR_TOOLTIP_LADY')) || 'Female';
      const menBtn = widgets.get('Lobby_men_button');
      const womenBtn = widgets.get('Lobby_women_button');
      if (menBtn) { menBtn.title = maleLabel; menBtn.setAttribute('aria-label', maleLabel); menBtn.textContent = ''; }
      if (womenBtn) { womenBtn.title = femaleLabel; womenBtn.setAttribute('aria-label', femaleLabel); womenBtn.textContent = ''; }
      // Localize the 6 Korean-placeholder stat labels using official client_strings_ui.xml keys (Aion0000..0003 parity)
      const statLabelDefs = [
        ['class_attr_name_1', 'STR_STR', 'Power'],
        ['class_attr_name_2', 'STR_VIT', 'Health'],
        ['class_attr_name_3', 'STR_AGI', 'Accuracy'],
        ['class_attr_name_4', 'STR_DEX', 'Agility'],
        ['class_attr_name_5', 'STR_KNO', 'Knowledge'],
        ['class_attr_name_6', 'STR_WIL', 'Will']
      ];
      for (const [wName, l10nKey, fallback] of statLabelDefs) {
        const el = widgets.get(wName);
        if (!el) continue;
        const inner = el.querySelector?.('.cry-ui-widget-text') || el;
        const loc = this._cleanDisplayText(this.tr(l10nKey));
        inner.textContent = loc || fallback;
        inner.style.whiteSpace = 'nowrap';
        inner.style.fontSize = `${Math.max(10, Math.round(11 * (vw / 1280)))}px`;
      }
      for (let gi = 1; gi <= 6; gi++) {
        const bgEl = widgets.get(`class_attr_graph_bg${gi}`);
        const frEl = widgets.get(`class_attr_graph_frame${gi}`);
        if (bgEl) bgEl.classList.add('cry-class-stat-bg');
        if (frEl) frEl.classList.add('cry-class-stat-frame');
      }
      // Make right panel backdrop flush to viewport top/right/bottom like Aion0000..0003
      const decoBack = widgets.get('create_deco_back');
      if (decoBack) decoBack.classList.add('cry-class-sidebar-back');
      // Sanitize overflowing localized text labels positioned under gender buttons in create_class_dialog
      if (menBtn && womenBtn && typeof wrap.querySelectorAll === 'function') {
        const menLeft = parseFloat(menBtn.style.left) || 0;
        const womenLeft = parseFloat(womenBtn.style.left) || 0;
        const menTop = parseFloat(menBtn.style.top) || 0;
        for (const el of wrap.querySelectorAll('.cry-ui-static, .cry-ui-skin')) {
          if (el === menBtn || el === womenBtn) continue;
          const top = parseFloat(el.style.top) || 0;
          const left = parseFloat(el.style.left) || 0;
          const h = parseFloat(el.style.height) || 0;
          if (top >= menTop + 20 && h > 0 && h <= 24 && Math.abs(left - menLeft) < 90) {
            const inner = el.querySelector?.('.cry-ui-widget-text') || el;
            const rawTxt = String(inner.textContent || '').trim();
            if (rawTxt.length > 14) {
              inner.textContent = Math.abs(left - menLeft) <= Math.abs(left - womenLeft) ? maleLabel : femaleLabel;
              inner.style.whiteSpace = 'nowrap';
              inner.style.overflow = 'hidden';
              inner.style.textOverflow = 'ellipsis';
            }
          }
        }
      }

      let detailHost = widgets.get('htmlview_class_detail');
      if (!detailHost && typeof document !== 'undefined') {
        detailHost = document.createElement('div');
        detailHost.id = 'cry-ui-htmlview_class_detail';
        detailHost.style.position = 'absolute';
        detailHost.style.left = `${Math.max(12, vw - 296)}px`;
        detailHost.style.top = '186px';
        detailHost.style.width = '280px';
        detailHost.style.height = '96px';
        detailHost.style.zIndex = '5';
        wrap.appendChild(detailHost);
      }
      if (detailHost && typeof document !== 'undefined') {
        const rawW = parseFloat(detailHost.style.width);
        const boxW = Math.min(Math.max(Number.isFinite(rawW) && rawW > 0 ? rawW : 265, 220), Math.max(220, vw - 24));
        const rawLeft = parseFloat(detailHost.style.left);
        if (Number.isFinite(rawLeft)) {
          detailHost.style.left = `${Math.round(Math.max(12, Math.min(vw - boxW - 12, rawLeft)))}px`;
        }
        detailHost.style.width = `${Math.round(boxW)}px`;

        const descEl = document.createElement('div');
        descEl.className = 'cry-class-desc-body';
        detailHost.innerHTML = '';
        detailHost.appendChild(descEl);

        // Authentic CryEngine Show Skill modal (create_skillvideo_dialog — Aion0016 parity)
        // Mounted hidden until Show Skill is clicked, keeping #cry-ui-class-skill-video live & synced.
        const modalW = Math.min(Math.round(vw * 0.51), Math.max(460, vw - 340));
        const modalH = Math.round(modalW * 0.614);
        const modalLeft = Math.max(16, Math.round((vw * 0.77 - modalW) * 0.5));
        const modalTop = Math.max(36, Math.round((vh - modalH) * 0.48));
        const modalEl = document.createElement('div');
        modalEl.id = 'cry-ui-skill-video-modal';
        modalEl.className = 'cry-skill-video-modal';
        modalEl.style.left = `${modalLeft}px`;
        modalEl.style.top = `${modalTop}px`;
        modalEl.style.width = `${modalW}px`;
        modalEl.style.height = `${modalH}px`;
        modalEl.style.display = 'none';

        const stageEl = document.createElement('div');
        stageEl.className = 'cry-skill-video-stage';
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.id = 'cry-ui-skill-video-close';
        closeBtn.className = 'cry-skill-video-close';
        closeBtn.textContent = 'X';
        closeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          modalEl.style.display = 'none';
          videoEl.pause?.();
        });

        const videoEl = document.createElement('video');
        videoEl.id = 'cry-ui-class-skill-video';
        videoEl.className = 'cry-ui-skill-video';
        videoEl.autoplay = true;
        videoEl.muted = true;
        videoEl.loop = true;
        videoEl.playsInline = true;
        videoEl.preload = 'metadata';

        const captionEl = document.createElement('div');
        captionEl.className = 'cry-skill-video-caption';

        stageEl.appendChild(videoEl);
        stageEl.appendChild(closeBtn);
        stageEl.appendChild(captionEl);

        const tabRow = document.createElement('div');
        tabRow.className = 'cry-skill-video-tabs';
        const tabBtns = [0, 1, 2].map((idx) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'cry-skill-video-tab';
          const ico = document.createElement('span');
          ico.className = 'cry-skill-video-tab-icon';
          const lbl = document.createElement('span');
          lbl.className = 'cry-skill-video-tab-label';
          lbl.textContent = `Habilidade ${idx + 1}`;
          b.appendChild(ico);
          b.appendChild(lbl);
          b.addEventListener('click', (e) => {
            e.stopPropagation();
            state.skillVideoIdx = idx;
            syncWizardHighlights(widgets);
          });
          tabRow.appendChild(b);
          return b;
        });

        modalEl.appendChild(stageEl);
        modalEl.appendChild(tabRow);
        wrap.appendChild(modalEl);
        previewEls = { descEl, modalEl, videoEl, captionEl, tabBtns };
        Promise.resolve(this.wasm?.ensureExtendedGameCatalogsAsync?.()).then(() => {
          if (this._currentScreenMode === 'char_create' && this._createWizardState?.step === 2) {
            syncWizardHighlights(widgets);
          }
        }).catch(() => { });
      }
    } else if (step === 3) {
      const nameInput = widgets.get('char_name');
      if (nameInput) {
        nameInput.maxLength = 16;
        nameInput.autocomplete = 'off';
        nameInput.value = state.charName || '';
        nameInput.placeholder = this.tr('STR_LOBBY_CREATE__CUSTOM_NAME') || 'Nome';
        nameInput.addEventListener('input', () => { state.charName = nameInput.value; });
        nameInput.addEventListener('keydown', (e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            submitCreateFromXml(widgets.get('next_button'));
          }
        });
      }
    }

    syncWizardHighlights(widgets);
    this.rootEl.innerHTML = '';
    this.rootEl.style.display = 'block';
    this.rootEl.appendChild(wrap);
    if (step === 3) {
      widgets.get('char_name')?.focus?.();
    }
  },


  handleCreateCharacterResult(ev) {
    if (!ev) return;
    if (ev.code === 0) {
      if (ev.character?.objectId) {
        this._selectedCharObjectId = ev.character.objectId;
      }
      this.dismissMessageBox();
      if (this._currentScreenMode !== 'char_select') {
        this.renderCharSelectScreen(this.protocol?.characters || []);
      }
      return;
    }
    if (typeof document !== 'undefined') {
      for (const id of ['cry-ui-next_button', 'cry-create-confirm']) {
        const el = document.getElementById(id);
        if (el) el.disabled = false;
      }
    }
    const errKeyByCode = {
      4: 'STR_CREATE_CHAR_ONLY_MSG',
      5: 'STR_MSG_INVALID_CHAR_NAME',
      9: 'STR_MSG_BANNED_CHAR_NAME',
      10: 'STR_MSG_CHARACTER_NAME_EXIST',
      11: 'STR_MSG_CHARACTER_NAME_EXIST',
      20: 'STR_CANT_GOTO_CREATE_CHAR'
    };
    const key = errKeyByCode[Number(ev.code)] || 'STR_CANT_GOTO_CREATE_CHAR';
    const localized = this.tr(key);
    const msg = (localized && localized !== key) ? localized : `Error #${ev.code ?? '?'}`;
    this.showMessageBox({
      title: this.tr('STR_LOBBY_SELECT__CREATE_CHARACTER') || 'Create',
      message: msg
    });
  },

  handleDeleteCharacterResult(ev) {
    if (!ev) return;
    this.renderCharSelectScreen(this.protocol?.characters || []);
  }

};
