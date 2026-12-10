// frontend/js/ui/screens/ServerSelectController.js
// UI_ServerSelect.xml server cards, population status skins, availability modal & realm selection.

import { resolveServerStatusSkinName } from '../assets/CryUiHelpers.js';

export const serverSelectMethods = {
  renderServerSelectOverlay(servers = [], meta = null) {
    return this.renderServerSelectScreen(servers, meta);
  },


  handlePlayFail(ev = null) {
    this.onStageTransitionReady?.(null, 180);
    const hasEnterBtn = typeof document !== 'undefined' && Boolean(document.getElementById('cry-ui-btn-server-enter'));
    if (hasEnterBtn) {
      for (const id of ['cry-ui-btn-server-enter', 'cry-ui-start_button', 'cry-ui-prev_button']) {
        const el = document.getElementById(id);
        if (el) el.disabled = false;
      }
      this._showServerUnavailableModal(ev?.reason ? `Falha ao conectar ao servidor do jogo (código ${ev.reason}).` : null);
    } else if (Array.isArray(this._lastServers) && this._lastServers.length > 0) {
      Promise.resolve(this.renderServerSelectScreen(this._lastServers, this._lastServerMeta)).then(() => {
        if (this._currentScreenMode !== 'server_select') return;
        this._showServerUnavailableModal(ev?.reason ? `Falha ao conectar ao servidor do jogo (código ${ev.reason}).` : null);
      }).catch(() => {});
    } else {
      this._showServerUnavailableModal(ev?.reason ? `Falha ao conectar ao servidor do jogo (código ${ev.reason}).` : null);
    }
  },

  _showServerUnavailableModal(customMsg = null) {
    const rawMsg = customMsg
      || this._cleanDisplayText(this.tr('STR_MSG_CANT_CONNECT_GAMESERVER'))
      || this._cleanDisplayText(this.tr('STR_LOGIN_ERROR_CONNECTION_FAIL'))
      || 'Falha ao conectar ao servidor do jogo.';
    this.showMessageBox({
      title: this._cleanDisplayText(this.tr('STR_LOBBY_SELECT__SERVER_LIST')) || 'Servidores',
      message: rawMsg
    });
  },

  _resolveServerDescription(srv, cardMeta = null) {
    const bits = Number(srv?.bits || 0);
    const cat = String(cardMeta?.category || '').toLowerCase();
    const isSpecial2 = (bits & 0x1000) !== 0 || cat === 'nonpvp' || cat === 'balaurea';
    const isSpecial = (bits & 0x0800) !== 0 || cat === 'special' || cat === 'kinah';
    const key = isSpecial2
      ? 'STR_DIALOG_SERVER_LIST_TITLE_SPECIAL_02_DESC'
      : (isSpecial ? 'STR_DIALOG_SERVER_LIST_TITLE_SPECIAL_01_DESC' : 'STR_DIALOG_SERVER_LIST_TITLE_DESC');
    const localized = this._cleanDisplayText(this.tr(key));
    if (localized && localized !== key && !/^STR_/i.test(localized)) return localized;
    const isPt = /^bra$/i.test(this.wasm?.clientConfig?.activeLanguage || 'bra');
    if (isSpecial2) {
      return isPt ? 'Um servidor onde o conteúdo Balaurea é particularmente jogável.' : 'A server where Balaurea content is particularly playable.';
    }
    if (isSpecial) {
      return isPt ? 'Um servidor cuja moeda principal é Kinah.' : 'A server whose primary currency is Kinah.';
    }
    return isPt ? 'Um servidor onde vários conteúdos podem ser reproduzidos.' : 'A server where various content can be played.';
  },

  async renderServerSelectScreen(servers = [], meta = null) {
    if (!this.rootEl || typeof document === 'undefined') return;
    this.closeAllGameplayWindows();
    this.dismissMessageBox?.();
    this.dismissCreditsScreen?.();
    // Immediately clear prior login widgets so zero stale DOM remains during async hydration (QA-04)
    this.rootEl.innerHTML = '';
    this._bindInWorldHotkeys();
    this._currentScreenMode = 'server_select';
    const srvRenderGen = (this._serverSelectRenderGen = (this._serverSelectRenderGen || 0) + 1);
    this._mobileHud?.destroy?.();
    this._mobileHud = null;
    this.onStageTransitionReady?.(null, 180);
    this._lastServers = Array.isArray(servers) ? servers : [];
    if (meta && meta.lastServerId !== undefined) {
      this._lastServerMeta = { ...(this._lastServerMeta || {}), ...meta };
    }
    const lastServerId = Number(meta?.lastServerId ?? this._lastServerMeta?.lastServerId ?? this.protocol?.lastServerId ?? 0);
    this._lastScreenArgs = { servers: this._lastServers, meta: { lastServerId } };

    await this.wasm?.ensureClientCatalogsAsync?.();
    const screenTree = await this._ensureDialogTree('serverSelect', 'ui/ui_serverselect.xml');
    if (screenTree) await this.prepareUiAssets(screenTree);
    if (srvRenderGen !== this._serverSelectRenderGen || this._currentScreenMode !== 'server_select') return;

    const vw = window.innerWidth || document.documentElement?.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement?.clientHeight || 720;
    const srvDlg = screenTree?.children?.find((d) => d.attrs?.name === 'server_select_dialog') || null;

    const wrap = document.createElement('div');
    wrap.id = 'cry-ui-server-select';
    wrap.className = 'cry-ui-dialog-layer';

    const preferredLast = lastServerId > 0 ? this._lastServers.find((s) => Number(s.id) === lastServerId && s.online) : null;
    let selectedId = (preferredLast || this._lastServers.find((s) => s.online) || this._lastServers[0])?.id ?? null;

    const tryEnterServer = (srv, triggerBtn = null) => {
      if (!srv) return;
      if (!srv.online) {
        this._showServerUnavailableModal();
        return;
      }
      if (triggerBtn) triggerBtn.disabled = true;
      // Immediately hide Server Select widgets when entering server (QA-04: zero overlap before CharSelect)
      if (this.rootEl) this.rootEl.innerHTML = '';
      this.onStageTransitionBegin?.(280);
      this.protocol?.selectServer(srv.id);
    };

    if (srvDlg) {
      const { dialogRect, items } = this.resolveDialogLayout(srvDlg, vw, vh, {
        refScreenW: 1920,
        refScreenH: 1080,
        skipNames: new Set(['serverList_origin', 'security_button'])
      });

      // Dynamically size the central server panel so text, character counts, and status orbs match official native legibility
      const sc = dialogRect?.scale || Math.min(vw / 1920, vh / 1080);
      const uiSc = vw >= 1024 ? Math.max(sc, Math.min(vw / 1420, vh / 800, 0.96)) : Math.max(sc, 0.78);
      const srvBgItem = items.find((it) => it.name === 'server_list_bg');
      const mainGridItem = items.find((it) => it.name === 'main_grid');
      if (srvBgItem && mainGridItem) {
        const panelW = Math.round(Math.min(vw * 0.62, 560 * uiSc));
        const panelX = Math.round((vw - panelW) * 0.5);
        const cardCount = Math.max(3, this._lastServers.length);
        const cardH = Math.max(96, Math.round(112 * uiSc));
        const headerH = Math.round(46 * uiSc);
        const legendH = Math.round(50 * uiSc);
        const gridPadX = Math.round(16 * uiSc);
        const gridH = Math.min(Math.round(vh * 0.58), cardCount * (cardH + 8) + 12);
        const panelH = Math.min(Math.round(vh * 0.74), headerH + gridH + legendH + 14);
        const panelY = Math.max(Math.round(vh * 0.09), Math.round((vh - panelH) * 0.44));
        const scaleRatio = uiSc / Math.max(0.01, sc);
        const oldContainer = items.find((it) => it.name === 'server_container');
        const oldCx = oldContainer ? (oldContainer.x + oldContainer.w * 0.5) : (vw * 0.5);
        const legendItemNames = new Set([
          'server_status_container',
          'server_stat_Green', 'server_stat_Yellow', 'server_stat_Orange', 'server_stat_Red', 'server_stat_Gray',
          'server_text_01', 'server_text_02', 'server_text_03', 'server_text_04', 'server_text_05'
        ]);
        const legendBaseY = panelY + panelH - legendH + Math.round(10 * uiSc);
        const orbSize = Math.max(18, Math.round(20 * uiSc));
        for (const it of items) {
          if (it.name === 'server_container' || it.name === 'server_list_bg') {
            it.x = panelX;
            it.y = panelY;
            it.w = panelW;
            it.h = panelH;
          } else if (it.name === 'main_grid') {
            it.x = panelX + gridPadX;
            it.y = panelY + headerH + 6;
            it.w = panelW - gridPadX * 2;
            it.h = panelH - headerH - legendH - 12;
          } else if (legendItemNames.has(it.name)) {
            if (it.name === 'server_status_container') {
              it.x = panelX + gridPadX;
              it.y = legendBaseY;
              it.w = panelW - gridPadX * 2;
              it.h = legendH - 8;
            } else {
              const orbOrder = { server_stat_Green: 0, server_stat_Yellow: 1, server_stat_Orange: 2, server_stat_Red: 3, server_stat_Gray: 4 };
              const mTxt = /^server_text_0([1-5])$/i.exec(it.name);
              const isOrb = Object.prototype.hasOwnProperty.call(orbOrder, it.name);
              const idx0 = isOrb ? orbOrder[it.name] : (mTxt ? Number(mTxt[1]) - 1 : -1);
              if (idx0 >= 0) {
                const innerW = Math.max(240, panelW - gridPadX * 2);
                const colW = innerW / 5;
                const colLeft = Math.round(panelX + gridPadX + idx0 * colW);
                const effOrb = Math.max(12, Math.min(orbSize, Math.round(colW * 0.2)));
                it.y = legendBaseY + Math.round((isOrb ? 8 : 7) * uiSc);
                if (isOrb) {
                  it.x = colLeft;
                  it.w = effOrb;
                  it.h = effOrb;
                } else {
                  it.x = colLeft + effOrb + Math.max(4, Math.round(5 * uiSc));
                  it.w = Math.max(36, Math.round(colW - effOrb - Math.max(8, Math.round(10 * uiSc))));
                  it.h = Math.max(18, Math.round(22 * uiSc));
                }
              } else {
                const relX = (it.x - oldCx) * scaleRatio;
                it.x = Math.round(vw * 0.5 + relX);
                it.y = legendBaseY + Math.round(8 * uiSc);
                it.w = Math.round(it.w * scaleRatio * 1.15);
                it.h = Math.max(20, Math.round(22 * uiSc));
              }
            }
          }
        }
      }

      const widgets = this._mountResolvedDialogItems(wrap, items, {
        onButtonClick: (item, btn) => {
          if (item.name === 'quit_button') {
            this.protocol?.disconnect();
            this.onReturnToLogin?.();
            if (this._lastScreenTree) this._mountLoginDom(this._lastScreenTree, true);
          } else if (item.name === 'prev_button') {
            const lastSrv = this._lastServers.find((s) => Number(s.id) === lastServerId) || this._lastServers.find((s) => s.online) || null;
            if (!lastSrv) {
              this.protocol?.disconnect();
              this.onReturnToLogin?.();
              if (this._lastScreenTree) this._mountLoginDom(this._lastScreenTree, true);
              return;
            }
            selectedId = lastSrv.id;
            tryEnterServer(lastSrv, btn);
          } else if (item.name === 'start_button' || item.action === 'next_step') {
            const curSrv = this._lastServers.find((s) => s.id === selectedId) || null;
            tryEnterServer(curSrv, btn);
          }
        }
      });

      const gridEl = widgets.get('main_grid') || widgets.get('server_grid');
      const startBtn = widgets.get('start_button');
      const startBtnTxt = widgets.get('start_button_txt');
      if (startBtn) {
        startBtn.id = 'cry-ui-btn-server-enter';
        if (selectedId == null) startBtn.disabled = true;
      }
      if (startBtnTxt && startBtn) {
        startBtnTxt.style.pointerEvents = 'auto';
        startBtnTxt.style.cursor = 'pointer';
        startBtnTxt.addEventListener('click', (e) => {
          e.stopPropagation();
          startBtn.click();
        });
      }
      const prevTxt = widgets.get('create_prev_txt');
      if (prevTxt && lastServerId > 0) {
        prevTxt.style.overflow = 'visible';
        const lbl = prevTxt.querySelector?.('.cry-ui-widget-text') || prevTxt;
        lbl.textContent = this._cleanDisplayText(this.tr('STR_LOBBY_SERVER__LAST_SERVER')) || 'Último servidor';
        lbl.style.whiteSpace = 'nowrap';
        lbl.style.overflow = 'visible';
      }

      const bgTitleEl = widgets.get('server_list_bg')?.querySelector?.('.cry-ui-widget-text');
      if (bgTitleEl) {
        bgTitleEl.style.color = '#e6f0fa';
        bgTitleEl.style.fontSize = `${Math.max(15, Math.round(18 * uiSc))}px`;
        bgTitleEl.style.fontWeight = '600';
      }
      const srvCfg = this.wasm?.clientConfig;
      const srvRawLang = String(srvCfg?.activeLanguage || 'bra');
      const srvEffLang = /^mob$/i.test(srvRawLang) ? String(srvCfg?.desktopBaseLanguage || 'bra') : srvRawLang;
      const isPtServer = /^(bra|pt(-br)?)$/i.test(srvEffLang);
      const statusLegendLabels = isPtServer
        ? { server_text_01: 'Normal', server_text_02: 'Médio', server_text_03: 'Ocupado', server_text_04: 'Cheio', server_text_05: 'Off-line' }
        : { server_text_01: 'Smooth', server_text_02: 'Moderate', server_text_03: 'Busy', server_text_04: 'Full', server_text_05: 'Offline' };
      const legFontPx = Math.max(10, Math.min(Math.round(13.5 * uiSc), Math.round((vw < 960 ? 11 : 13.5))));
      for (const [tName, legendText] of Object.entries(statusLegendLabels)) {
        const el = widgets.get(tName);
        if (!el) continue;
        el.style.overflow = 'visible';
        const inner = el.querySelector?.('.cry-ui-widget-text') || el;
        inner.textContent = legendText;
        inner.style.fontSize = `${legFontPx}px`;
        inner.style.whiteSpace = 'nowrap';
        inner.style.overflow = 'visible';
        inner.style.color = '#e2edf7';
      }

      const cardUpSkin = this._resolvePresetSkin('origin_server_dialog', 'up', '0') || 'origin_server_up';
      const cardOverSkin = this._resolvePresetSkin('origin_server_dialog', 'over', '1') || 'origin_server_over';
      const cardSelSkin = this._resolvePresetSkin('server_seleted', 'up', '0') || 'server_seleted';
      const charInfoSkin = this._resolvePresetSkin('Server_character_info', 'up', '0') || 'v2_Server_character_info_01';
      const lastLoginText = this._cleanDisplayText(this.tr('STR_LOBBY_SERVER__LAST_LOGIN')) || 'Último login';
      const cardHeightPx = Math.max(96, Math.round(112 * uiSc));
      const dotPx = Math.max(18, Math.round(20 * uiSc));
      const charIconPx = Math.max(20, Math.round(22 * uiSc));

      if (gridEl) {
        gridEl.classList.add('cry-ui-xml-server-grid');
        const renderRows = () => {
          gridEl.innerHTML = '';
          if (this._lastServers.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'cry-ui-empty-hint';
            empty.textContent = this.tr('STR_SERVER_LIST_EMPTY') || 'Nenhum servidor informado pelo LoginServer.';
            gridEl.appendChild(empty);
            return;
          }
          for (const srv of this._lastServers) {
            const isSelected = srv.id === selectedId;
            const isLastLogin = lastServerId > 0 && Number(srv.id) === lastServerId;
            const cardMeta = this.wasm?.resolveServerCardMeta?.(srv.id);
            const srvBgPreset = cardMeta?.bgImg || 'origin_server_dialog';
            const cardSkin = this._resolvePresetSkin(srvBgPreset, 'up', '0') || cardUpSkin;
            const hoverSkin = this._resolvePresetSkin(srvBgPreset, 'over', '1') || cardOverSkin;

            const card = document.createElement('button');
            card.type = 'button';
            card.className = `cry-ui-server-card cry-ui-server-row${isSelected ? ' selected' : ''}${srv.online ? '' : ' offline'}`;
            card.dataset.serverId = String(srv.id);
            card.style.height = `${cardHeightPx}px`;
            card.style.minHeight = `${cardHeightPx}px`;

            const bgUrl = cardSkin ? this.renderSkinDataUrl(cardSkin, 497, 112) : null;
            const overUrl = hoverSkin ? this.renderSkinDataUrl(hoverSkin, 497, 112) : bgUrl;
            const selFrameUrl = isSelected && cardSelSkin ? this.renderSkinDataUrl(cardSelSkin, 497, 112) : null;
            const activeBgUrl = isSelected ? (overUrl || bgUrl) : bgUrl;
            if (selFrameUrl) {
              card.style.backgroundImage = `url("${selFrameUrl}")${activeBgUrl ? `, url("${activeBgUrl}")` : ''}`;
            } else if (activeBgUrl) {
              card.style.backgroundImage = `url("${activeBgUrl}")`;
            }
            card.addEventListener('mouseenter', () => {
              this._playUiHoverSound?.();
              if (!isSelected && overUrl && bgUrl) card.style.backgroundImage = `url("${overUrl}")`;
            });
            card.addEventListener('mouseleave', () => {
              if (!isSelected && overUrl && bgUrl) card.style.backgroundImage = `url("${bgUrl}")`;
            });

            const topRow = document.createElement('div');
            topRow.className = 'cry-ui-server-card-top';
            const lastEl = document.createElement('span');
            lastEl.className = 'cry-ui-server-card-lastlogin';
            lastEl.style.fontSize = `${Math.max(12, Math.round(14 * uiSc))}px`;
            lastEl.textContent = isLastLogin ? lastLoginText : '';
            topRow.appendChild(lastEl);

            const nameCol = document.createElement('div');
            nameCol.className = 'cry-ui-server-card-name';
            nameCol.style.fontSize = `${Math.max(15, Math.round(17 * uiSc))}px`;
            const l10nServerName = cardMeta?.name || this.wasm?.resolveServerDisplayName?.(srv.id) || '';
            nameCol.textContent = (l10nServerName && !/^Server #\d+$/i.test(l10nServerName))
              ? l10nServerName
              : (srv.name || String(srv.id));

            const footerRow = document.createElement('div');
            footerRow.className = 'cry-ui-server-card-footer';

            const dot = document.createElement('span');
            dot.className = `cry-ui-server-dot ${srv.online ? 'online' : 'offline'}`;
            dot.style.width = `${dotPx}px`;
            dot.style.height = `${dotPx}px`;
            const dotSkin = resolveServerStatusSkinName(srv);
            const dotUrl = this.renderSkinDataUrl(dotSkin, 20, 20);
            if (dotUrl) {
              dot.style.backgroundImage = `url("${dotUrl}")`;
            } else {
              dot.style.backgroundColor = !srv.online ? '#7f8791' : Number(srv.loadLevel) >= 3 ? '#d84545' : Number(srv.loadLevel) === 2 ? '#e68c32' : Number(srv.loadLevel) === 1 ? '#e2cb4b' : '#43d16f';
            }

            const descEl = document.createElement('span');
            descEl.className = 'cry-ui-server-desc';
            descEl.style.fontSize = `${Math.max(12, Math.round(13.5 * uiSc))}px`;
            descEl.textContent = this._resolveServerDescription(srv, cardMeta);

            const charCol = document.createElement('span');
            charCol.className = 'cry-ui-server-charcount';
            charCol.style.fontSize = `${Math.max(15, Math.round(16 * uiSc))}px`;
            const charIconUrl = charInfoSkin ? this.renderSkinDataUrl(charInfoSkin, 22, 22) : null;
            if (charIconUrl) {
              const img = document.createElement('span');
              img.style.display = 'inline-block';
              img.style.width = `${charIconPx}px`;
              img.style.height = `${charIconPx}px`;
              img.style.backgroundImage = `url("${charIconUrl}")`;
              img.style.backgroundSize = '100% 100%';
              charCol.appendChild(img);
            }
            const cntSpan = document.createElement('span');
            cntSpan.textContent = String(srv.charCount ?? 0);
            charCol.appendChild(cntSpan);

            footerRow.appendChild(dot);
            footerRow.appendChild(descEl);
            footerRow.appendChild(charCol);

            card.appendChild(topRow);
            card.appendChild(nameCol);
            card.appendChild(footerRow);

            card.addEventListener('click', (e) => {
              e.stopPropagation();
              this._playUiClickSound();
              selectedId = srv.id;
              if (startBtn) startBtn.disabled = false;
              renderRows();
            });
            card.addEventListener('dblclick', (e) => {
              e.stopPropagation();
              this._playUiClickSound();
              selectedId = srv.id;
              tryEnterServer(srv, startBtn);
            });
            gridEl.appendChild(card);
          }
        };
        renderRows();
      }
      wrap.tabIndex = -1;
      wrap.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && selectedId != null) {
          const curSrv = this._lastServers.find((s) => s.id === selectedId);
          e.preventDefault();
          tryEnterServer(curSrv, startBtn);
        }
      });
      this.rootEl.innerHTML = '';
      this.rootEl.style.display = 'block';
      this.rootEl.appendChild(wrap);
      return;
    }

    const panel = document.createElement('div');
    panel.className = 'cry-ui-panel cry-ui-server-panel';
    const listEl = document.createElement('div');
    listEl.id = 'cry-ui-server-list';
    listEl.className = 'cry-ui-server-list';
    if (this._lastServers.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'cry-ui-empty-hint';
      empty.textContent = this.tr('STR_SERVER_LIST_EMPTY') || 'Nenhum servidor disponível.';
      listEl.appendChild(empty);
    } else {
      for (const srv of this._lastServers) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `cry-ui-server-card cry-ui-server-row${srv.id === selectedId ? ' selected' : ''}${srv.online ? '' : ' offline'}`;
        card.dataset.serverId = String(srv.id);
        const lastBadge = (lastServerId > 0 && Number(srv.id) === lastServerId) ? 'Último login · ' : '';
        const l10nNameFb = this.wasm?.resolveServerDisplayName?.(srv.id) || '';
        const dispNameFb = (l10nNameFb && !/^Server #\d+$/i.test(l10nNameFb)) ? l10nNameFb : (srv.name || String(srv.id));
        card.textContent = `${lastBadge}${dispNameFb} (${srv.charCount ?? 0})`;
        card.addEventListener('click', () => {
          selectedId = srv.id;
          listEl.querySelectorAll('.cry-ui-server-card').forEach((r) => r.classList.remove('selected'));
          card.classList.add('selected');
        });
        card.addEventListener('dblclick', (e) => {
          e.stopPropagation();
          tryEnterServer(srv, enterBtn);
        });
        listEl.appendChild(card);
      }
    }
    const enterBtn = this._makeSkinnedButton('cry-ui-btn-server-enter', this.tr('STR_LOBBY_SERVER__START') || 'OK', 140, 28, () => {
      const curSrv = this._lastServers.find((s) => s.id === selectedId) || null;
      tryEnterServer(curSrv, enterBtn);
    });
    if (selectedId == null) enterBtn.disabled = true;
    panel.appendChild(listEl);
    panel.appendChild(enterBtn);
    wrap.appendChild(panel);
    this.rootEl.innerHTML = '';
    this.rootEl.style.display = 'block';
    this.rootEl.appendChild(wrap);
  }

};
