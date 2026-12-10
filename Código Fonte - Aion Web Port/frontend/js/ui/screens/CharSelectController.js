// frontend/js/ui/screens/CharSelectController.js
// UI_CharacterSelect.xml 8-slot character roster, class emblems, deletion & randomized 2FA Passkey keypad.

import { LAST_CHAR_STORAGE_KEY, resolveClassSymbolState, shuffleKeypadDigits } from '../assets/CryUiHelpers.js';

export const charSelectMethods = {
  async renderCharSelectScreen(characters = []) {
    if (!this.rootEl || typeof document === 'undefined') return;
    document.getElementById('cry-ui-skill-video-modal')?.remove?.();
    this.closeAllGameplayWindows();
    this.dismissMessageBox?.();
    this.dismissCreditsScreen?.();
    // Clear previous stage DOM immediately so zero Server/Login/Create widgets remain (QA-04)
    this._mobileHud?.destroy?.();
    this._mobileHud = null;
    this._resetInWorldHudState?.();
    this.rootEl.innerHTML = '';
    this._bindInWorldHotkeys();
    this._currentScreenMode = 'char_select';
    const renderGen = (this._charSelectRenderGen = (this._charSelectRenderGen || 0) + 1);
    this._lastCharacters = Array.isArray(characters) ? characters : [];
    this._lastScreenArgs = { characters: this._lastCharacters };

    let validSelected = this._lastCharacters.find((c) => c.objectId === this._selectedCharObjectId);
    if (!validSelected && typeof localStorage !== 'undefined') {
      try {
        const savedId = localStorage.getItem(LAST_CHAR_STORAGE_KEY);
        if (savedId) {
          validSelected = this._lastCharacters.find((c) => String(c.objectId) === String(savedId)) || null;
        }
      } catch { }
    }
    if (!validSelected && this._lastCharacters.length > 0) {
      validSelected = [...this._lastCharacters].sort(
        (a, b) => ((Number(b.lastOnline) || 0) - (Number(a.lastOnline) || 0)) || ((Number(b.level) || 0) - (Number(a.level) || 0))
      )[0];
    }
    this._selectedCharObjectId = validSelected ? validSelected.objectId : null;
    const persistSelectedChar = (objId) => {
      if (objId == null || typeof localStorage === 'undefined') return;
      try { localStorage.setItem(LAST_CHAR_STORAGE_KEY, String(objId)); } catch { }
    };
    persistSelectedChar(this._selectedCharObjectId);
    const selChar = this._lastCharacters.find((c) => c.objectId === this._selectedCharObjectId) || null;

    // Hold transition curtain opaque until the CharSelect 3D stage, camera, lighting & character are 100% mounted
    const transToken = this.onStageTransitionBegin?.();
    const sceneReadyPromise = typeof this.onEnterCharSelect === 'function'
      ? Promise.resolve(this.onEnterCharSelect(this._lastCharacters, selChar || { _defaultEmpty: true, race: 0, gender: 1, classId: 1 }, { isInitialEntry: true })).catch(() => {})
      : Promise.resolve();

    await this.wasm?.ensureClientCatalogsAsync?.();
    const screenTree = await this._ensureDialogTree('charSelect', 'ui/ui_select.xml');
    if (screenTree) await this.prepareUiAssets(screenTree);

    const charLabels = new Map();
    await Promise.all([
      ...this._lastCharacters.map(async (ch) => {
        const cls = await this.wasm?.resolveClassDisplayName?.(ch.classId);
        const world = await this.wasm?.resolveWorldDisplayName?.(ch.mapId);
        charLabels.set(ch.objectId, {
          className: cls || String(ch.classId ?? ''),
          worldName: world || String(ch.mapId ?? '')
        });
      }),
      sceneReadyPromise
    ]);
    if (renderGen !== this._charSelectRenderGen || this._currentScreenMode !== 'char_select') {
      if (transToken != null) this.onStageTransitionReady?.(transToken, 140);
      return;
    }

    const maxSlots = Number(this.protocol?.maxCharacterSlots) || 12;
    const vw = window.innerWidth || document.documentElement?.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement?.clientHeight || 720;
    const selDlg = screenTree?.children?.find((d) => d.attrs?.name === 'select_char_dialog_new') || null;
    const returnToServersOrLogin = () => {
      this.onReturnToLogin?.();
      if (this.protocol?.phase !== 'SERVER_LIST' && this.protocol?.credentials?.username && typeof this.protocol?.returnToServerSelect === 'function') {
        Promise.resolve(this.protocol.returnToServerSelect()).catch(() => { });
      } else if (Array.isArray(this._lastServers) && this._lastServers.length > 0) {
        this.renderServerSelectScreen(this._lastServers, this._lastServerMeta);
      } else {
        this.protocol?.disconnect();
        if (this._lastScreenTree) this._mountLoginDom(this._lastScreenTree, true);
      }
    };

    if (selDlg) {
      const wrap = document.createElement('div');
      wrap.id = 'cry-ui-char-select';
      wrap.className = 'cry-ui-dialog-layer';

      const { dialogRect, items } = this.resolveDialogLayout(selDlg, vw, vh, {
        refScreenW: 1920,
        refScreenH: 1080,
        skipNames: new Set(['char_reason'])
      });
      const widgets = this._mountResolvedDialogItems(wrap, items, {
        onButtonClick: (item, btn) => {
          if (item.name === 'start_button') {
            if (this._selectedCharObjectId == null) return;
            persistSelectedChar(this._selectedCharObjectId);
            const chStart = this._lastCharacters.find((c) => c.objectId === this._selectedCharObjectId) || null;
            btn.disabled = true;
            const sent = this.protocol?.enterWorld(this._selectedCharObjectId);
            if (sent === false) {
              btn.disabled = false;
            } else {
              this.onEnterWorldRequested?.(chStart);
            }
          } else if (item.name === 'select_new') {
            this._openCreateCharacterModal();
          } else if (item.name === 'select_delete') {
            const ch = this._lastCharacters.find((c) => c.objectId === this._selectedCharObjectId);
            if (!ch) return;
            this._openDeleteCharacterConfirmModal(ch);
          } else if (item.name === 'select_restore') {
            const ch = this._lastCharacters.find((c) => c.objectId === this._selectedCharObjectId);
            if (!ch) return;
            this.protocol?.restoreCharacter?.(ch.objectId);
          } else if (item.name === 'lobby_option') {
            this.onOpenOptions?.();
          } else if (item.name === 'lobby_credit') {
            this._showCreditsModal();
          } else if (item.name === 'select_server') {
            btn.disabled = true;
            returnToServersOrLogin();
          } else if (item.name === 'quit_button') {
            this.protocol?.disconnect();
            this.onReturnToLogin?.();
            if (this._lastScreenTree) this._mountLoginDom(this._lastScreenTree, true);
          }
        }
      });

      const listEl = widgets.get('char_list');
      const startBtn = widgets.get('start_button');
      const delBtn = widgets.get('select_delete');
      const restoreBtn = widgets.get('select_restore');
      const newTxtEl = widgets.get('select_new_txt');
      // Match native AAion0003.jpg: dark title ink over bright center cloud god-ray
      for (const el of (wrap.querySelectorAll?.('*') || [])) {
        if (el.children?.length > 1) continue;
        const txt = String(el.textContent || '').trim();
        if (/^(Personagens|Character Selection|Seleção de Personagens)$/i.test(txt)) {
          el.style.color = '#10151c';
          el.style.fontWeight = '600';
          el.style.textShadow = '0 1px 4px rgba(255, 255, 255, 0.6)';
        }
      }

      if (startBtn) {
        startBtn.id = 'cry-ui-btn-enter-world';
        startBtn.style.color = '#f2f7ff';
        startBtn.style.textShadow = '0 1px 4px rgba(0, 0, 0, 0.92)';
      }
      if (newTxtEl) {
        const curTop = parseFloat(newTxtEl.style.top) || 0;
        newTxtEl.style.top = `${Math.round(curTop + 5 * (dialogRect.scale || 0.7))}px`;
        newTxtEl.style.pointerEvents = 'auto';
        newTxtEl.style.cursor = 'pointer';
        newTxtEl.addEventListener('click', (e) => {
          e.stopPropagation();
          this._playUiClickSound();
          this._openCreateCharacterModal();
        });
      }
      // Make bottom-left icon labels clickable as well
      const labelForward = [
        ['create_exit_txt', 'quit_button'],
        ['create_option_txt', 'lobby_option'],
        ['create_back_txt', 'select_server'],
        ['create_team_txt', 'lobby_credit']
      ];
      for (const [txtName, btnName] of labelForward) {
        const tEl = widgets.get(txtName);
        const bEl = widgets.get(btnName);
        if (tEl && bEl) {
          tEl.style.pointerEvents = 'auto';
          tEl.style.cursor = 'pointer';
          tEl.addEventListener('click', (e) => { e.stopPropagation(); bEl.click(); });
        }
      }

      const syncActionButtons = () => {
        const curSel = this._lastCharacters.find((c) => c.objectId === this._selectedCharObjectId) || null;
        const pendingDelete = Boolean(curSel && Number(curSel.deletionTime) > 0);
        if (startBtn) startBtn.disabled = !curSel || pendingDelete;
        if (delBtn) {
          delBtn.disabled = !curSel;
          delBtn.style.display = pendingDelete ? 'none' : '';
        }
        if (restoreBtn) {
          restoreBtn.disabled = !curSel;
          restoreBtn.style.display = pendingDelete ? '' : 'none';
        }
      };

      const slotUpSkin = this._resolvePresetSkin('v5_select_menu_slot', 'up');
      const slotSelSkin = this._resolvePresetSkin('v5_select_menu_selected_slot', 'up') || slotUpSkin;
      const slotInfoSkin = this._resolvePresetSkin('v5_select_Info_slot', 'up');
      const emptySlotText = this._cleanDisplayText(this.tr('STR_LOGINSTAGE_SLOT_CHARACTER_CREATE')) || 'Clique para criar um personagem.';

      if (listEl) {
        listEl.classList.add('cry-ui-xml-char-list');
        const scale = dialogRect.scale || 0.7;
        // Flush right edge seamlessly to viewport right border, aligned to ui_select.xml char_menu top=89, h=888 (Aion0015-0017 parity)
        const listW = Math.round(586 * scale);
        const listTop = Math.round(89 * scale);
        const listH = Math.round(888 * scale);
        listEl.style.left = `${Math.max(0, vw - listW)}px`;
        listEl.style.top = `${listTop}px`;
        listEl.style.width = `${listW}px`;
        listEl.style.height = `${listH}px`;
        listEl.style.padding = '0';
        listEl.style.overflowY = maxSlots > 12 ? 'auto' : 'hidden';
        const cardH = Math.max(30, Math.floor(listH / Math.max(8, maxSlots)));
        const plateNormalW = Math.round(392 * scale);
        const plateSelectedW = Math.round(432 * scale);
        const wingW = Math.round(166 * scale);
        const emblemPx = Math.max(24, Math.round(48 * scale));
        const lvlWord = this._cleanDisplayText(this.tr('STR_LEVEL')) || 'Level';

        const renderCards = () => {
          listEl.innerHTML = '';
          for (let slotIdx = 0; slotIdx < maxSlots; slotIdx++) {
            const ch = this._lastCharacters[slotIdx] || null;
            const card = document.createElement('button');
            card.type = 'button';
            card.style.height = `${cardH}px`;
            card.style.justifyContent = 'flex-end';
            card.dataset.slotIndex = String(slotIdx);

            if (!ch) {
              card.className = 'cry-ui-char-slot empty';
              card.style.opacity = '1';
              const mainWrap = document.createElement('div');
              mainWrap.className = 'cry-ui-char-slot-plate';
              mainWrap.style.flex = '0 0 auto';
              mainWrap.style.width = `${plateNormalW}px`;
              const bgUrl = slotUpSkin ? this.renderSkinDataUrl(slotUpSkin, 396, 74) : null;
              if (bgUrl) {
                mainWrap.style.backgroundImage = `url("${bgUrl}")`;
                mainWrap.style.backgroundSize = '100% 100%';
              }
              const emptyCol = document.createElement('div');
              emptyCol.className = 'cry-ui-char-slot-main cry-ui-char-slot-empty-text';
              emptyCol.style.color = 'rgba(226, 234, 244, 0.88)';
              emptyCol.style.textShadow = '0 1px 3px rgba(0, 0, 0, 0.96)';
              emptyCol.textContent = emptySlotText;
              mainWrap.appendChild(emptyCol);
              card.appendChild(mainWrap);
              card.addEventListener('mouseenter', () => { this._playUiHoverSound?.(); });
              card.addEventListener('click', (e) => {
                e.stopPropagation();
                this._playUiClickSound();
                this._openCreateCharacterModal();
              });
              listEl.appendChild(card);
              continue;
            }

            const isSel = ch.objectId === this._selectedCharObjectId;
            const labels = charLabels.get(ch.objectId) || {};
            const isPendingDel = Number(ch.deletionTime) > 0;
            card.className = `cry-ui-char-slot${isSel ? ' selected' : ''}`;
            card.dataset.objectId = String(ch.objectId);

            // Only show the left info wing when character has a status condition (e.g. pending deletion), matching Aion0015-0017
            if (isPendingDel) {
              const infoCol = document.createElement('div');
              infoCol.className = 'cry-ui-char-slot-info';
              infoCol.style.width = `${wingW}px`;
              if (slotInfoSkin) {
                const iUrl = this.renderSkinDataUrl(slotInfoSkin, 210, 70);
                if (iUrl) {
                  infoCol.style.backgroundImage = `url("${iUrl}")`;
                  infoCol.style.backgroundSize = '100% 100%';
                }
              }
              infoCol.textContent = 'Exclusão pendente';
              card.appendChild(infoCol);
            }

            const plate = document.createElement('div');
            plate.className = 'cry-ui-char-slot-plate';
            plate.style.flex = '0 0 auto';
            plate.style.width = `${isSel ? plateSelectedW : plateNormalW}px`;
            const skName = isSel ? slotSelSkin : slotUpSkin;
            const bgUrl = skName ? this.renderSkinDataUrl(skName, 396, 74) : null;
            if (bgUrl) {
              plate.style.backgroundImage = `url("${bgUrl}")`;
              plate.style.backgroundSize = '100% 100%';
            }

            const emblemState = resolveClassSymbolState(ch.classId);
            const emblemSkin = this._resolvePresetSkin('class_symbol', emblemState) || 'lobby_class_warrior_off';
            const emblemUrl = emblemSkin ? this.renderSkinDataUrl(emblemSkin, 50, 50) : null;
            const emblemEl = document.createElement('div');
            emblemEl.className = 'cry-ui-char-emblem';
            emblemEl.style.width = `${emblemPx}px`;
            emblemEl.style.height = `${emblemPx}px`;
            emblemEl.dataset.classSymbol = emblemState;
            if (emblemUrl) emblemEl.style.backgroundImage = `url("${emblemUrl}")`;

            const bodyCol = document.createElement('div');
            bodyCol.className = 'cry-ui-char-slot-main';
            const top = document.createElement('div');
            top.className = 'cry-ui-char-stat';
            top.textContent = `${lvlWord} ${ch.level || 1}`;
            const desc = document.createElement('div');
            desc.className = 'cry-ui-char-desc';
            desc.textContent = ch.name || `#${ch.objectId}`;
            desc.title = `${labels.className || ''} — ${labels.worldName || ''}`.trim();
            bodyCol.appendChild(top);
            bodyCol.appendChild(desc);

            plate.appendChild(emblemEl);
            plate.appendChild(bodyCol);
            card.appendChild(plate);
            card.addEventListener('mouseenter', () => { this._playUiHoverSound?.(); });
            card.addEventListener('click', (e) => {
              e.stopPropagation();
              this._playUiClickSound();
              this._selectedCharObjectId = ch.objectId;
              persistSelectedChar(ch.objectId);
              if (typeof this.onEnterCharSelect === 'function') {
                this.onEnterCharSelect(this._lastCharacters, ch, { switchOnly: true });
              }
              renderCards();
            });
            card.addEventListener('dblclick', (e) => {
              e.stopPropagation();
              this._playUiClickSound();
              this._selectedCharObjectId = ch.objectId;
              persistSelectedChar(ch.objectId);
              if (startBtn) startBtn.disabled = true;
              const sent = this.protocol?.enterWorld(ch.objectId);
              if (sent === false) {
                if (startBtn) startBtn.disabled = false;
              } else {
                this.onEnterWorldRequested?.(ch);
              }
            });
            listEl.appendChild(card);
          }
          syncActionButtons();
        };
        renderCards();
      } else {
        syncActionButtons();
      }

      const slotCounter = document.createElement('div');
      slotCounter.id = 'cry-ui-char-slot-counter';
      slotCounter.className = 'cry-ui-sr-only';
      slotCounter.textContent = `Personagens: ${this._lastCharacters.length} / ${maxSlots}`;
      wrap.appendChild(slotCounter);

      this.rootEl.innerHTML = '';
      this.rootEl.style.display = 'block';
      this.rootEl.appendChild(wrap);
      this.onStageTransitionReady?.(transToken, 240);
      return;
    }

    const wrap = document.createElement('div');
    wrap.id = 'cry-ui-char-select';
    wrap.className = 'cry-ui-dialog-layer';
    const panel = document.createElement('div');
    panel.className = 'cry-ui-panel cry-ui-char-panel';
    const listEl = document.createElement('div');
    listEl.id = 'cry-ui-char-list';
    listEl.className = 'cry-ui-xml-char-list';
    for (let slotIdx = 0; slotIdx < maxSlots; slotIdx++) {
      const ch = this._lastCharacters[slotIdx] || null;
      const card = document.createElement('button');
      card.type = 'button';
      card.dataset.slotIndex = String(slotIdx);
      if (!ch) {
        card.className = 'cry-ui-char-slot empty';
        card.textContent = this._cleanDisplayText(this.tr('STR_LOGINSTAGE_SLOT_CHARACTER_CREATE')) || 'Clique para criar personagem';
        card.addEventListener('click', () => this._openCreateCharacterModal());
      } else {
        const labels = charLabels.get(ch.objectId) || {};
        card.className = `cry-ui-char-slot${ch.objectId === this._selectedCharObjectId ? ' selected' : ''}`;
        card.textContent = `${ch.name} - Lv.${ch.level || 1} ${labels.className} | ${labels.worldName}`;
        card.addEventListener('click', () => { this._selectedCharObjectId = ch.objectId; });
      }
      listEl.appendChild(card);
    }
    const enterBtn = this._makeSkinnedButton('cry-ui-btn-enter-world', this.tr('STR_LOBBY_SELECT__START') || 'Start', 220, 32, () => {
      if (this._selectedCharObjectId != null) this.protocol?.enterWorld(this._selectedCharObjectId);
    });
    if (this._selectedCharObjectId == null) enterBtn.disabled = true;
    panel.appendChild(listEl);
    panel.appendChild(enterBtn);
    wrap.appendChild(panel);
    this.rootEl.innerHTML = '';
    this.rootEl.style.display = 'block';
    this.rootEl.appendChild(wrap);
    this.onStageTransitionReady?.(transToken, 240);
  },

  /**
   * Authentic native Delete Character confirmation dialog requiring exact confirmation phrase typing (QA-08).
   */
  _openDeleteCharacterConfirmModal(ch) {
    if (!ch || typeof document === 'undefined') return null;
    this.dismissMessageBox?.();

    const isPt = /^bra$/i.test(this.wasm?.clientConfig?.activeLanguage || 'bra');
    const nativePhrase = this._cleanDisplayText(this.tr('STR_SELECT_STAGE_DELETE_NOW'));
    const requiredPhrase = (nativePhrase && !/^STR_/i.test(nativePhrase)) ? nativePhrase : 'Confirm Delete';
    const warnMsg = this._cleanDisplayText(this.tr('STR_CHARACTER_DELETE'))
      || this._cleanDisplayText(this.tr('STR_LOGINSTAGE_CHOICE_CHARACTER_DELETE_CONFIRM'))
      || (isPt ? 'Tem certeza de que deseja excluir esse personagem?' : 'Are you sure you want to delete this character?');
    const wrongInputMsg = this._cleanDisplayText(this.tr('STR_CHARACTER_DELETE_WRONG_INPUT'))
      || (isPt ? 'A entrada está incorreta.' : 'Input is incorrect.');

    const parent = this.rootEl || document.body;
    const backdrop = document.createElement('div');
    backdrop.id = 'cry-ui-msgbox-backdrop';
    backdrop.className = 'cry-ui-msgbox-backdrop';

    const boxW = 432;
    const boxH = 252;
    const box = document.createElement('div');
    box.id = 'cry-ui-delete-confirm-modal';
    box.className = 'cry-ui-msgbox cry-ui-delete-confirm-box';
    box.style.width = `${boxW}px`;
    box.style.minHeight = `${boxH}px`;
    box.style.fontFamily = this.getUiFontStack?.() || `"${this.uiFontFamilyName || 'AionUiSans'}", "DejaVu Sans", "Segoe UI", sans-serif`;

    const bgUrl = this.renderSkinDataUrl?.('v3_dialog02', boxW, boxH) || this.renderSkinDataUrl?.('lobby_dialog_frame', boxW, boxH);
    if (bgUrl) {
      box.style.backgroundImage = `url("${bgUrl}")`;
      box.style.backgroundSize = '100% 100%';
    }

    const titleEl = document.createElement('div');
    titleEl.className = 'cry-ui-msgbox-title';
    titleEl.textContent = `${this._cleanDisplayText(this.tr('STR_LOBBY_SELECT__DELETE')) || (isPt ? 'Excluir' : 'Delete')} — ${ch.name}`;

    const bodyEl = document.createElement('div');
    bodyEl.className = 'cry-ui-msgbox-body';
    bodyEl.textContent = warnMsg;

    const hintEl = document.createElement('div');
    hintEl.className = 'cry-ui-delete-phrase-hint';
    hintEl.textContent = isPt
      ? `Digite "${requiredPhrase}" para confirmar a exclusão:`
      : `Type "${requiredPhrase}" to confirm deletion:`;

    const inputEl = document.createElement('input');
    inputEl.type = 'text';
    inputEl.id = 'cry-ui-delete-confirm-input';
    inputEl.className = 'cry-ui-delete-confirm-input';
    inputEl.autocomplete = 'off';
    inputEl.spellcheck = false;
    inputEl.placeholder = requiredPhrase;

    const actionsRow = document.createElement('div');
    actionsRow.className = 'cry-ui-msgbox-actions';

    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.id = 'cry-ui-delete-confirm-ok';
    okBtn.className = 'cry-ui-msgbox-ok cry-ui-button';
    okBtn.textContent = this.tr('STR_LOBBY_LOGIN__OK') || 'OK';
    okBtn.disabled = true;
    const btnBg = this.renderSkinDataUrl?.('lobby_button_default_up', 96, 28);
    if (btnBg) {
      okBtn.style.backgroundImage = `url("${btnBg}")`;
      okBtn.style.backgroundSize = '100% 100%';
    }

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.id = 'cry-ui-delete-confirm-cancel';
    cancelBtn.className = 'cry-ui-msgbox-cancel cry-ui-button';
    cancelBtn.textContent = this.tr('STR_CANCEL') || (isPt ? 'Cancelar' : 'Cancel');
    if (btnBg) {
      cancelBtn.style.backgroundImage = `url("${btnBg}")`;
      cancelBtn.style.backgroundSize = '100% 100%';
    }

    const isMatch = () => {
      const typed = String(inputEl.value || '').trim();
      return typed === requiredPhrase || typed === 'Confirm Delete';
    };

    const syncState = () => {
      okBtn.disabled = !isMatch();
    };

    const doDelete = () => {
      if (!isMatch()) {
        hintEl.textContent = `${wrongInputMsg} (${requiredPhrase})`;
        hintEl.style.color = '#ff7b7b';
        return;
      }
      this._playUiCloseSound?.();
      this.dismissMessageBox?.();
      this.protocol?.deleteCharacter?.(ch.objectId);
    };

    inputEl.addEventListener('input', () => {
      hintEl.style.color = '';
      syncState();
    });
    inputEl.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        doDelete();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.dismissMessageBox?.();
      }
    });
    okBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      doDelete();
    });
    cancelBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this._playUiCloseSound?.();
      this.dismissMessageBox?.();
    });

    actionsRow.appendChild(okBtn);
    actionsRow.appendChild(cancelBtn);
    box.appendChild(titleEl);
    box.appendChild(bodyEl);
    box.appendChild(hintEl);
    box.appendChild(inputEl);
    box.appendChild(actionsRow);
    backdrop.appendChild(box);
    parent.appendChild(backdrop);
    this._activeModalEl = backdrop;
    inputEl.focus();
    return backdrop;
  },

  handlePasskeyPrompt(ev) {
    if (!ev) return;
    if (ev.mode === 2) {
      if (!ev.wrong && Number(ev.wrongCount || 0) === 0) {
        this.dismissPasskeyDialog();
        return;
      }
      const errText = this._cleanDisplayText(this.tr('STR_SECONDPASSWORD_MSGBOX_INCORRECT_SECONDPASSWORD_CONTENT'))
        .replace('%0', String(ev.maxWrong || 5))
        .replace('%1', String(ev.wrongCount || 1))
        || `Pino incorreto (${ev.wrongCount || 1} / ${ev.maxWrong || 5}).`;
      this.openPasskeyDialog({ mode: 1, errorMessage: errText });
      return;
    }
    this.openPasskeyDialog({ mode: Number(ev.mode) || 1 });
  },

  dismissPasskeyDialog() {
    if (this._passkeyModalEl && this._passkeyModalEl.parentNode) {
      this._passkeyModalEl.parentNode.removeChild(this._passkeyModalEl);
    }
    this._passkeyModalEl = null;
  },

  async openPasskeyDialog({ mode = 1, errorMessage = '' } = {}) {
    if (typeof document === 'undefined') return null;
    this.dismissPasskeyDialog();

    const tree = await this._ensureDialogTree('secondPassword', 'ui/game/second_password_dialog.xml');
    if (tree) await this.prepareUiAssets(tree);
    const spDlg = tree?.children?.find((d) => d.attrs?.name === 'second_password_dialog') || null;

    const backdrop = document.createElement('div');
    backdrop.id = 'cry-ui-passkey-backdrop';
    backdrop.className = 'cry-ui-passkey-backdrop';

    const state = {
      mode, // 0 = register new, 1 = verify, 2 = change
      phase: 0, // 0 = first pin, 1 = confirm new / second entry
      pin1: '',
      pin2: ''
    };
    const needTwoPins = mode === 0 || mode === 2;
    const shuffledDigits = shuffleKeypadDigits();

    const submitPin = () => {
      if (state.pin1.length < 6) return;
      if (needTwoPins && state.pin2.length < 6) return;
      if (mode === 0 && state.pin1 !== state.pin2) {
        this.showMessageBox({
          title: this._cleanDisplayText(this.tr('STR_SECONDPASSWORD_REGISTER')) || 'Pino do personagem',
          message: 'Os pinos digitados não coincidem.'
        });
        state.pin1 = '';
        state.pin2 = '';
        state.phase = 0;
        refreshBoxes?.();
        return;
      }
      const txType = mode === 0 ? 0 : mode === 2 ? 2 : 3;
      this.protocol?.submitPasskey?.({
        type: txType,
        passkey: state.pin1,
        newPasskey: txType === 2 ? state.pin2 : ''
      });
    };

    let refreshBoxes = null;
    if (spDlg) {
      const box = document.createElement('div');
      box.id = 'cry-ui-passkey-dialog';
      box.className = 'cry-ui-passkey-dialog';
      const { dialogRect, items } = this.resolveDialogLayout(spDlg, 486, 243, {
        refScreenW: 486,
        refScreenH: 243
      });
      box.style.width = `${Math.round(dialogRect.w || 486)}px`;
      box.style.height = `${Math.round(dialogRect.h || 243)}px`;

      const widgets = this._mountResolvedDialogItems(box, items, {
        onButtonClick: (item) => {
          if (item.name === 'cancel') {
            this.dismissPasskeyDialog();
          } else if (item.name === 'ok') {
            submitPin();
          } else if (item.name === 'change_password') {
            this.openPasskeyDialog({ mode: 2 });
          } else if (item.name === 'num_clear') {
            if (state.phase === 1 && needTwoPins) state.pin2 = '';
            else state.pin1 = '';
            refreshBoxes();
          } else if (item.name === 'num_back') {
            if (state.phase === 1 && needTwoPins) state.pin2 = state.pin2.slice(0, -1);
            else state.pin1 = state.pin1.slice(0, -1);
            refreshBoxes();
          } else if (/^num([0-9])$/.test(item.name)) {
            const idx = Number(item.name.slice(3));
            const digit = shuffledDigits[idx] ?? String(idx);
            if (state.phase === 1 && needTwoPins) {
              if (state.pin2.length < 8) state.pin2 += digit;
            } else {
              if (state.pin1.length < 8) state.pin1 += digit;
            }
            refreshBoxes();
          }
        }
      });

      for (let i = 0; i <= 9; i++) {
        const numBtn = widgets.get(`num${i}`);
        if (numBtn) {
          numBtn.textContent = shuffledDigits[i];
          numBtn.dataset.passkeyDigit = shuffledDigits[i];
        }
      }
      const descEl = widgets.get('description');
      if (descEl) {
        const key = mode === 0 ? 'STR_SECONDPASSWORD_REGISTER_CONTENT' : mode === 2 ? 'STR_SECONDPASSWORD_CHANGE_SECONDPASSWORD_CONTENT' : 'STR_SECONDPASSWORD_CHECK_CONTENT';
        descEl.textContent = errorMessage || this._cleanDisplayText(this.tr(key)) || 'Use o teclado virtual para inserir seu pino (6 a 8 dígitos).';
      }
      const n1 = widgets.get('name1');
      if (n1) n1.textContent = this._cleanDisplayText(this.tr(mode === 2 ? 'STR_SECONDPASSWORD_ENTER_OLD_SECONDPASSWORD_CONFIRM' : 'STR_SECONDPASSWORD_ENTER_SECONDPASSWORD')) || 'Pino';
      const n2 = widgets.get('name2');
      if (n2) {
        n2.textContent = this._cleanDisplayText(this.tr(mode === 2 ? 'STR_SECONDPASSWORD_ENTER_NEW_SECONDPASSWORD' : 'STR_SECONDPASSWORD_ENTER_SECONDPASSWORD_CONFIRM')) || 'Confirmar';
        if (!needTwoPins) n2.style.display = 'none';
      }
      for (let k = 1; k <= 8; k++) {
        const b1 = widgets.get(`password1_${k}`);
        const b2 = widgets.get(`password2_${k}`);
        if (b1) {
          b1.readOnly = true;
          b1.addEventListener('click', () => { state.phase = 0; refreshBoxes(); });
        }
        if (b2) {
          b2.readOnly = true;
          if (!needTwoPins) b2.style.display = 'none';
          b2.addEventListener('click', () => { state.phase = 1; refreshBoxes(); });
        }
      }
      const okBtn = widgets.get('ok');
      refreshBoxes = () => {
        for (let k = 1; k <= 8; k++) {
          const b1 = widgets.get(`password1_${k}`);
          const b2 = widgets.get(`password2_${k}`);
          if (b1) b1.value = k <= state.pin1.length ? '*' : '';
          if (b2) b2.value = k <= state.pin2.length ? '*' : '';
        }
        if (okBtn) {
          okBtn.disabled = state.pin1.length < 6 || (needTwoPins && state.pin2.length < 6);
        }
      };
      refreshBoxes();
      backdrop.appendChild(box);
    } else {
      const box = document.createElement('div');
      box.id = 'cry-ui-passkey-dialog';
      box.className = 'cry-ui-msgbox cry-ui-passkey-dialog';
      box.style.width = '400px';
      box.style.padding = '14px';
      const ttl = document.createElement('div');
      ttl.className = 'cry-ui-msgbox-title';
      ttl.textContent = this._cleanDisplayText(this.tr('STR_SECONDPASSWORD_CHECK')) || 'Pino do personagem (6-8 dígitos)';
      const pinDisp = document.createElement('input');
      pinDisp.id = 'cry-ui-passkey-display';
      pinDisp.type = 'password';
      pinDisp.readOnly = true;
      pinDisp.className = 'cry-ui-editbox cry-ui-passkey-pin-dot';
      pinDisp.style.position = 'static';
      pinDisp.style.width = '100%';
      pinDisp.style.height = '28px';
      const padGrid = document.createElement('div');
      padGrid.style.display = 'grid';
      padGrid.style.gridTemplateColumns = 'repeat(3, 1fr)';
      padGrid.style.gap = '6px';
      padGrid.style.margin = '10px 0';
      const okBtn = this._makeSkinnedButton('cry-ui-ok', 'OK', 96, 26, submitPin);
      refreshBoxes = () => {
        pinDisp.value = state.pin1;
        okBtn.disabled = state.pin1.length < 6;
      };
      for (const d of shuffledDigits) {
        const b = this._makeSkinnedButton(`cry-ui-num-${d}`, d, 80, 28, () => {
          if (state.pin1.length < 8) state.pin1 += d;
          refreshBoxes();
        });
        b.dataset.passkeyDigit = d;
        padGrid.appendChild(b);
      }
      const clrBtn = this._makeSkinnedButton('cry-ui-num_clear', 'Limpar', 80, 28, () => { state.pin1 = ''; refreshBoxes(); });
      const bspBtn = this._makeSkinnedButton('cry-ui-num_back', 'Apagar', 80, 28, () => { state.pin1 = state.pin1.slice(0, -1); refreshBoxes(); });
      padGrid.appendChild(clrBtn);
      padGrid.appendChild(bspBtn);
      const actRow = document.createElement('div');
      actRow.style.display = 'flex';
      actRow.style.gap = '8px';
      actRow.style.justifyContent = 'flex-end';
      const cancelBtn = this._makeSkinnedButton('cry-ui-cancel', 'Cancelar', 96, 26, () => this.dismissPasskeyDialog());
      actRow.appendChild(okBtn);
      actRow.appendChild(cancelBtn);
      box.appendChild(ttl);
      if (errorMessage) {
        const err = document.createElement('div');
        err.className = 'cry-ui-msgbox-body';
        err.textContent = errorMessage;
        box.appendChild(err);
      }
      box.appendChild(pinDisp);
      box.appendChild(padGrid);
      box.appendChild(actRow);
      refreshBoxes();
      backdrop.appendChild(box);
    }

    const parent = this.rootEl || document.body;
    parent.appendChild(backdrop);
    this._passkeyModalEl = backdrop;
    return backdrop;
  }

};
