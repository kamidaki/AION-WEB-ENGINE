// frontend/js/ui/screens/CharCreateWizardController.js
// Multi-step character creation wizard (race, class + skill videos, name check, create/delete responses).

import { getClassSkillVideos } from '../assets/CryUiHelpers.js';

export const charCreateWizardMethods = {
  handleNicknameCheck(ev) {
    if (!ev) return;
    const ok = Boolean(ev.available || ev.code === 0);
    const candidate = this._lastCheckedNickname || '';
    const msg = ok
      ? `${candidate ? candidate + ': ' : ''}Nome disponível para criação.`
      : (this._cleanDisplayText(this.tr('STR_MSG_CHARACTER_NAME_EXIST')) || 'Nome indisponível ou já utilizado.');
    this.showMessageBox({
      title: this._cleanDisplayText(this.tr('STR_LOBBY_CREATE__CUSTOM_NAME_CHECK')) || 'Verificar Nome',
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
      classId: 1,
      gender: 1,
      charName: '',
      skillVideoIdx: 0,
      armorMode: 'light',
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
      step: 1, race: 0, classId: 1, gender: 1, charName: '', skillVideoIdx: 0, armorMode: 'light',
      appearance: this._createDefaultAppearanceState()
    });
    if (!state.appearance) state.appearance = this._createDefaultAppearanceState();
    state.step = step;
    this._lastScreenArgs = { createStep: step };

    await this.wasm?.ensureClientCatalogsAsync?.();
    const createTree = await this._ensureDialogTree('charCreate', 'ui/ui_create.xml');
    if (createTree) await this.prepareUiAssets(createTree);

    const dialogName = step === 1
      ? 'create_race_dialog'
      : step === 2
        ? 'create_class_dialog'
        : 'create_char_dialog';
    const dlgNode = createTree?.children?.find((d) => d.attrs?.name === dialogName) || null;
    if (!dlgNode) {
      return this._renderCreateFallbackModal();
    }

    if (typeof this.onEnterCharSelect === 'function') {
      this.onEnterCharSelect(this._lastCharacters || [], {
        _isCreate: true,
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
    const skipNames = step === 2
      ? new Set(['class_skilllist_btn', 'class_stat_graph', 'info_grid'])
      : step === 3
        ? new Set(['__saveload_buttons__', 'npc_custom', 'custom_preset'])
        : null;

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

    const { items } = this.resolveDialogLayout(dlgNode, vw, vh, {
      refScreenW: 1920,
      refScreenH: 1080,
      skipNames
    });

    let previewEls = null;
    const syncWizardHighlights = (widgets) => {
      if (step === 1) {
        const lBtn = widgets.get('create_race_light');
        const dBtn = widgets.get('create_race_dark');
        lBtn?.classList?.toggle?.('selected', state.race === 0);
        dBtn?.classList?.toggle?.('selected', state.race === 1);
      } else if (step === 2) {
        for (const [btnName, cid] of Object.entries(CREATE_CLASS_BTN_MAP)) {
          widgets.get(btnName)?.classList?.toggle?.('selected', state.classId === cid);
        }
        widgets.get('Lobby_men_button')?.classList?.toggle?.('selected', state.gender === 0);
        widgets.get('Lobby_women_button')?.classList?.toggle?.('selected', state.gender === 1);
        const clsTitle = widgets.get('class_name_detail');
        const resolvedName = this.wasm?.resolveClassDisplayNameSync?.(state.classId) || String(state.classId);
        if (clsTitle) {
          const lbl = clsTitle.querySelector?.('.cry-ui-widget-text');
          if (lbl) lbl.textContent = resolvedName;
          else clsTitle.textContent = resolvedName;
        }
        if (previewEls) {
          previewEls.titleEl.textContent = resolvedName;
          const clsInfo = this.wasm?._classInfoMap?.get?.(Number(state.classId));
          const infoByName = clsInfo?.className ? this.wasm?._classInfoByName?.get?.(String(clsInfo.className).toLowerCase()) : null;
          const rawDesc = infoByName?.descRaw ? this._cleanDisplayText(this.tr(infoByName.descRaw)) : '';
          previewEls.descEl.textContent = rawDesc || `Prévia de habilidades da classe ${resolvedName}.`;
          const videos = getClassSkillVideos(state.classId);
          const vIdx = Math.max(0, Math.min(videos.length - 1, Number(state.skillVideoIdx) || 0));
          const activeVid = videos[vIdx];
          if (activeVid && previewEls.videoEl.dataset.activeFile !== activeVid.filename) {
            previewEls.videoEl.dataset.activeFile = activeVid.filename;
            previewEls.videoEl.src = activeVid.url;
            previewEls.videoEl.play?.().catch(() => { });
          }
          previewEls.tabBtns.forEach((tb, idx) => {
            tb.classList.toggle('active', idx === vIdx);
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
          title: this.tr('STR_LOBBY_SELECT__CREATE_CHARACTER') || 'Criar Personagem',
          message: this.tr('STR_MSG_INVALID_CHAR_NAME') || 'Nome do personagem inválido (mínimo 2 caracteres).'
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
            syncWizardHighlights(widgets);
            this.onEnterCharSelect?.(this._lastCharacters || [], { _isCreate: true, race: 0, gender: state.gender, classId: state.classId, appearance: state.appearance });
            return;
          }
          if (item.name === 'create_race_dark') {
            state.race = 1;
            syncWizardHighlights(widgets);
            this.onEnterCharSelect?.(this._lastCharacters || [], { _isCreate: true, race: 1, gender: state.gender, classId: state.classId, appearance: state.appearance });
            return;
          }
          if (item.name === 'next_button') {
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
            this.onEnterCharSelect?.(this._lastCharacters || [], { _isCreate: true, race: state.race, gender: state.gender, classId: state.classId, appearance: state.appearance });
            return;
          }
          if (item.name === 'Lobby_men_button' || item.name === 'Lobby_women_button') {
            state.gender = item.name === 'Lobby_men_button' ? 0 : 1;
            syncWizardHighlights(widgets);
            this.onEnterCharSelect?.(this._lastCharacters || [], { _isCreate: true, race: state.race, gender: state.gender, classId: state.classId, appearance: state.appearance });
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
                title: this.tr('STR_LOBBY_CREATE__CUSTOM_NAME_CHECK') || 'Verificar Nome',
                message: this.tr('STR_MSG_INVALID_CHAR_NAME') || 'Nome inválido: utilize apenas 2 a 16 letras.'
              });
              return;
            }
            this._lastCheckedNickname = candidate;
            if (!this.protocol?.checkNickname?.(candidate)) {
              this.showMessageBox({
                title: this.tr('STR_LOBBY_CREATE__CUSTOM_NAME_CHECK') || 'Verificar Nome',
                message: `${candidate}: formato válido para o servidor.`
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

    if (step === 1) {
      const resolveRaceLabel = (keys, fallback) => {
        for (const k of keys) {
          const val = this._cleanDisplayText(this.tr(k));
          if (val) return val;
        }
        return fallback;
      };
      const elyosTitle = resolveRaceLabel(['STR_RACE_ELYOS', 'STR_LIGHT_RACE', 'STR_COMMON__LIGHT_RACE'], 'Elyos');
      const asmoTitle = resolveRaceLabel(['STR_RACE_ASMODIAN', 'STR_DARK_RACE', 'STR_COMMON__DARK_RACE'], 'Asmodian');
      const elyosLore = resolveRaceLabel(['STR_LOBBY_CREATE_RACE_LIGHT_DESC', 'STR_CREATE_RACE_LIGHT_DESC'], 'Filhos da Luz · Santuário');
      const asmoLore = resolveRaceLabel(['STR_LOBBY_CREATE_RACE_DARK_DESC', 'STR_CREATE_RACE_DARK_DESC'], 'Filhos das Trevas · Pandaemônio');
      const populateRaceHtmlView = (hostEl, titleText, loreText) => {
        if (!hostEl || typeof document === 'undefined') return;
        hostEl.innerHTML = '';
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
        hostEl.appendChild(box);
      };
      const lBtn = widgets.get('create_race_light');
      const dBtn = widgets.get('create_race_dark');
      populateRaceHtmlView(widgets.get('htmlview_race_light'), elyosTitle, elyosLore);
      populateRaceHtmlView(widgets.get('htmlview_race_dark'), asmoTitle, asmoLore);
      if (lBtn) lBtn.addEventListener('dblclick', (e) => { e.stopPropagation(); state.race = 0; this._renderCreateWizardStep(2); });
      if (dBtn) dBtn.addEventListener('dblclick', (e) => { e.stopPropagation(); state.race = 1; this._renderCreateWizardStep(2); });
    } else if (step === 2) {
      const menBtn = widgets.get('Lobby_men_button');
      const womenBtn = widgets.get('Lobby_women_button');
      if (menBtn) { menBtn.title = 'Masculino'; menBtn.textContent = ''; }
      if (womenBtn) { womenBtn.title = 'Feminino'; womenBtn.textContent = ''; }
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
              inner.textContent = Math.abs(left - menLeft) <= Math.abs(left - womenLeft) ? 'Masculino' : 'Feminino';
              inner.style.whiteSpace = 'nowrap';
              inner.style.overflow = 'hidden';
              inner.style.textOverflow = 'ellipsis';
            }
          }
        }
      }

      let detailHost = widgets.get('htmlview_class_detail') || widgets.get('class_desc');
      if (!detailHost && typeof document !== 'undefined') {
        detailHost = document.createElement('div');
        detailHost.id = 'cry-ui-htmlview_class_detail';
        detailHost.style.position = 'absolute';
        detailHost.style.right = '24px';
        detailHost.style.top = '160px';
        detailHost.style.width = '400px';
        detailHost.style.zIndex = '5';
        wrap.appendChild(detailHost);
      }
      if (detailHost && typeof document !== 'undefined') {
        const rawW = parseFloat(detailHost.style.width);
        const boxW = Math.min(Math.max(Number.isFinite(rawW) && rawW > 0 ? rawW : 320, 290), Math.max(260, vw - 24));
        const rawLeft = parseFloat(detailHost.style.left);
        if (Number.isFinite(rawLeft)) {
          const clampedLeft = Math.max(12, Math.min(vw - boxW - 12, rawLeft));
          detailHost.style.left = `${Math.round(clampedLeft)}px`;
        }
        detailHost.style.width = `${Math.round(boxW)}px`;
        const rawH = parseFloat(detailHost.style.height);
        const boxH = Math.max(Number.isFinite(rawH) ? rawH : 0, 285);
        const rawTop = parseFloat(detailHost.style.top);
        if (Number.isFinite(rawTop)) {
          const clampedTop = Math.max(12, Math.min(Math.max(12, vh - boxH - 12), rawTop));
          detailHost.style.top = `${Math.round(clampedTop)}px`;
          if (!Number.isFinite(rawH) || rawH < boxH) detailHost.style.height = `${Math.round(boxH)}px`;
        }
        const previewBox = document.createElement('div');
        previewBox.id = 'cry-ui-skill-preview-box';
        previewBox.className = 'cry-ui-skill-preview-box';
        const panelSk = this._resolvePresetSkin('v4_staticbox', 'bg') || this._resolvePresetSkin('v3_dialog02', 'frame');
        const panelUrl = panelSk ? this.renderSkinDataUrl(panelSk, Math.round(boxW), Math.round(boxH)) : null;
        if (panelUrl) {
          previewBox.style.backgroundImage = `url("${panelUrl}")`;
          previewBox.style.backgroundSize = '100% 100%';
          previewBox.style.backgroundColor = 'transparent';
          previewBox.style.border = 'none';
        }

        const hdr = document.createElement('div');
        hdr.className = 'cry-ui-skill-preview-header';
        const titleEl = document.createElement('div');
        titleEl.className = 'cry-ui-skill-preview-title';
        hdr.appendChild(titleEl);

        const descEl = document.createElement('div');
        descEl.className = 'cry-ui-skill-preview-desc';

        const videoEl = document.createElement('video');
        videoEl.id = 'cry-ui-class-skill-video';
        videoEl.className = 'cry-ui-skill-video';
        videoEl.autoplay = true;
        videoEl.muted = true;
        videoEl.loop = true;
        videoEl.playsInline = true;
        videoEl.controls = true;
        videoEl.preload = 'metadata';

        const tabRow = document.createElement('div');
        tabRow.className = 'cry-ui-skill-tabs';
        const tabUpSk = this._resolvePresetSkin('v4_button', 'up') || this._resolvePresetSkin('v3_tab01_button', 'up');
        const tabUpUrl = tabUpSk ? this.renderSkinDataUrl(tabUpSk, 96, 24) : null;
        const tabBtns = [0, 1, 2].map((idx) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'cry-ui-skill-tab';
          b.textContent = `Skill ${idx + 1}`;
          if (tabUpUrl) {
            b.style.backgroundImage = `url("${tabUpUrl}")`;
            b.style.backgroundSize = '100% 100%';
            b.style.border = 'none';
            b.style.backgroundColor = 'transparent';
          }
          b.addEventListener('click', (e) => {
            e.stopPropagation();
            state.skillVideoIdx = idx;
            syncWizardHighlights(widgets);
          });
          tabRow.appendChild(b);
          return b;
        });

        previewBox.appendChild(hdr);
        previewBox.appendChild(descEl);
        previewBox.appendChild(videoEl);
        previewBox.appendChild(tabRow);
        detailHost.innerHTML = '';
        detailHost.style.pointerEvents = 'auto';
        detailHost.appendChild(previewBox);
        previewEls = { titleEl, descEl, videoEl, tabBtns };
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
      this.renderCharSelectScreen(this.protocol?.characters || []);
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
