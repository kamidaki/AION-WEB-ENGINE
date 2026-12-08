// frontend/js/ui/hud/InWorldHudController.js
// In-world CryEngine HUD mounting (player/target frames, XP/DP/Flight gauges, quickbars, radar & chat).

import { MobileHudLayoutController } from '../mobile/MobileHudLayoutController.js';

export const inWorldHudMethods = {
  async _preloadGameplayDialogsAsync() {
    const specs = [
      ['inventoryDialog', 'ui/game/inventory_dialog.xml'],
      ['playerInfoDialog', 'ui/game/v3_player_info_dialog.xml'],
      ['skillDialog', 'ui/game/skill_dialog.xml'],
      ['skillDicDialog', 'ui/game/skill_dic_dialog.xml'],
      ['questDialog', 'ui/game/v3_quest_dialog.xml'],
      ['worldMapDialog', 'ui/game/v3_map_dialog.xml'],
      ['transparentMapDialog', 'ui/game/transparent_map_dialog.xml'],
      ['guildInfoDialog', 'ui/game/guild_info_dialog.xml'],
      ['searchGuildDialog', 'ui/game/search_guild_dialog.xml'],
      ['forceDialog', 'ui/game/force_dialog.xml'],
      ['partyDialog', 'ui/game/party_dialog.xml'],
      ['whoDialog', 'ui/game/who_dialog.xml'],
      ['partyMatchDialog', 'ui/game/party_match_dialog.xml'],
      ['systemMenuDialog', 'ui/game/system_menu_dialog.xml'],
      ['macroDialog', 'ui/game/macro_dialog.xml'],
      ['globalOptionDialog', 'ui/game/global_option_dialog.xml'],
      ['lobbyOptionDialog', 'ui/game/lobby_option_dialog_select.xml'],
      ['vendorWorldDialog', 'ui/game/vendor_world_dialog.xml'],
      ['vendorDialog', 'ui/game/vendor_dialog.xml'],
      ['mailboxDialog', 'ui/game/mailbox_dialog.xml'],
      ['warehouseDialog', 'ui/game/warehouse_dialog.xml'],
      ['lootDialog', 'ui/game/loot_dialog.xml'],
      ['npcHtmlDialog', 'ui/game/dlg_dialog.xml'],
      ['resurrectDialog', 'ui/game/resurrect_dialog_new.xml'],
      ['commonAlertDialog', 'ui/game/common_alert_dialog.xml'],
      ['worldInfluenceDialog', 'ui/game/world_influence_dialog.xml']
    ];
    const missingXmls = specs
      .filter(([key]) => !this.wasm?.uiScreens?.[key]?.tree)
      .map(([, p]) => p);
    if (missingXmls.length > 0) {
      try {
        await this.wasm?.locateAndMountMissingPaks?.(missingXmls);
      } catch { }
    }
    const trees = await Promise.all(specs.map(([key, p]) => this._ensureDialogTree(key, p).catch(() => null)));
    const valid = trees.filter(Boolean);
    if (valid.length > 0) {
      await this.prepareUiAssets(valid).catch(() => { });
    }
    return valid.length;
  },

  async renderInWorldHud(spawnEv = null, stats = null) {
    if (!this.rootEl || typeof document === 'undefined') return;
    this.closeAllGameplayWindows();
    this._currentScreenMode = 'in_world';
    this._lastScreenArgs = { spawnEv, stats };

    await this.wasm?.ensureClientCatalogsAsync?.();
    const ch = this.protocol?.selectedChar || {};
    const worldId = spawnEv?.worldId || ch.mapId || 0;
    const zoneName = (await this.wasm?.resolveWorldDisplayName?.(worldId)) || (worldId ? String(worldId) : '');
    this._currentZoneInfo = { worldId, zoneName };

    // Prefer Classic 5.0 game_hud_s2 dialogs, falling back to game_hud_s1
    const pickDlg = async (key, name) => {
      const s2 = await this._ensureDialogTree(key, `ui/game_hud_s2/${name}.xml`);
      if (s2) return s2;
      return this._ensureDialogTree(key, `ui/game_hud_s1/${name}.xml`);
    };

    const hudSpecs = [
      pickDlg('basicStatus', 'basic_status_dialog'),
      pickDlg('expBar', 'exp_bar_dialog'),
      pickDlg('radarDialog', 'radar_dialog'),
      pickDlg('quickbarDialog', 'quickbar_dialog'),
      pickDlg('startDialog', 'start_dialog'),
      this._ensureDialogTree('chatDialog', 'ui/game/chat_dialog.xml'),
      this._ensureDialogTree('targetDialog', 'ui/game/target_dialog.xml'),
      this._ensureDialogTree('quickbarAlt', 'ui/game/quickbar_dialog_alt.xml'),
      this._ensureDialogTree('quickbarCtrl', 'ui/game/quickbar_dialog_ctrl.xml'),
      this._ensureDialogTree('skillDelayDialog', 'ui/game/skill_delay_dialog.xml'),
      this._ensureDialogTree('buffStatusDialog', 'ui/game/buff_status_dialog.xml'),
      this._ensureDialogTree('targetBuffStatusDialog', 'ui/game/target_buff_status_dialog.xml'),
      this._ensureDialogTree('questIndicatorDialog', 'ui/game/quest_indicator_dialog.xml')
    ];

    const [
      basicTree, expTree, radarTree, quickbarTree, startTree, chatTree, targetTree,
      qbAltTree, qbCtrlTree, skillDelayTree, buffStatusTree, targetBuffTree, questIndTree
    ] = await Promise.all(hudSpecs);

    // One batched texture mount + decode across all HUD XMLs
    const hudTrees = [
      basicTree, expTree, radarTree, quickbarTree, startTree, chatTree, targetTree,
      qbAltTree, qbCtrlTree, skillDelayTree, buffStatusTree, targetBuffTree, questIndTree
    ].filter(Boolean);
    if (hudTrees.length > 0) {
      await this.prepareUiAssets(hudTrees);
    }

    const hud = document.createElement('div');
    hud.id = 'cry-ui-inworld-hud';
    hud.className = 'cry-ui-hud';

    const vw = window.innerWidth || document.documentElement?.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement?.clientHeight || 720;

    const mountTree = (tree, { skipNames = null, onButtonClick = null, forceHAlign = null, forceVAlign = null, leftOffset = 0, topOffset = 0, bottomOffset = 0, rightOffset = 0, targetParent = hud } = {}) => {
      const dlg = tree?.tag === 'Dialog' ? tree : tree?.children?.find((c) => c.tag === 'Dialog');
      if (!dlg) return { wrap: null, widgets: new Map(), dialogRect: { x: 0, y: 0, w: 0, h: 0, scale: 1 } };
      const layer = document.createElement('div');
      layer.className = 'cry-ui-hud-dialog';
      layer.dataset.xmlDialog = dlg.attrs?.name || '';
      const { dialogRect, items } = this.resolveDialogLayout(dlg, vw, vh, {
        refScreenW: 1920,
        refScreenH: 1080,
        skipNames,
        hudDock: true,
        forceHAlign,
        forceVAlign,
        leftOffset,
        topOffset,
        bottomOffset,
        rightOffset
      });
      const widgets = this._mountResolvedDialogItems(layer, items, { onButtonClick });
      targetParent.appendChild(layer);
      return { wrap: layer, widgets, dialogRect };
    };

    // 1. Basic Status Dialog (Classic 5.0 bottom-left Character Unit Frame next to quickbar: Portrait, Level, HP, MP, DP)
    const hudUiScale = Number.isFinite(Number(this.hudUiScale)) ? Math.max(0.75, Math.min(1.25, Number(this.hudUiScale))) : 1.0;
    const effHudScale = Math.max(0.72, Math.min(1.15, Math.min(vw / 1180, vh / 680, 1.0) * hudUiScale));
    const qbEstW = Math.round(541 * effHudScale);
    const bsEstW = Math.round(384 * effHudScale);
    const basicLeftOffset = Math.max(8, Math.round((vw - qbEstW) * 0.5 - bsEstW - 10));
    const basicRes = mountTree(basicTree, {
      skipNames: new Set(['sp_gauge_bg', 'sp_gauge', 'ep_gauge_bg', 'ep_gauge', 'dp_level']),
      forceHAlign: 'left',
      forceVAlign: 'bottom',
      leftOffset: basicLeftOffset,
      bottomOffset: 8
    });
    const basicW = basicRes.widgets;
    const hudPortraitHost = basicW.get('portrait') || null;
    let hudPortraitCanvas = null;
    if (hudPortraitHost) {
      hudPortraitCanvas = document.createElement('canvas');
      hudPortraitCanvas.className = 'cry-pak-3dview-canvas';
      hudPortraitCanvas.style.borderRadius = '50%';
      hudPortraitCanvas.width = 64;
      hudPortraitCanvas.height = 64;
      hudPortraitHost.appendChild(hudPortraitCanvas);
      this.scene?.captureCharacterPortraitTo2D?.(hudPortraitCanvas);
    }
    for (const dpKey of ['dp_gauge_1', 'dp_gauge_2', 'dp_gauge_3']) {
      const dpEl = basicW.get(dpKey);
      if (dpEl) this.setGaugeValue(dpEl, 0, null);
    }
    const lvlEl = basicW.get('level');
    if (lvlEl) {
      const txtNode = lvlEl.querySelector?.('.cry-ui-widget-text');
      const lvStr = String(stats?.level || ch.level || 1);
      if (txtNode) {
        txtNode.textContent = lvStr;
        txtNode.style.justifyContent = 'center';
        txtNode.style.color = '#f6e7b8';
        txtNode.style.fontWeight = '700';
      } else {
        lvlEl.textContent = lvStr;
        lvlEl.style.display = 'flex';
        lvlEl.style.alignItems = 'center';
        lvlEl.style.justifyContent = 'center';
        lvlEl.style.color = '#f6e7b8';
        lvlEl.style.fontWeight = '700';
      }
    }

    // 2. Exp Bar Dialog (bottom full-width XML gauge — Aion0006.jpg parity)
    const expRes = mountTree(expTree, {
      skipNames: new Set(['reward_prototype']),
      forceHAlign: 'left',
      forceVAlign: 'bottom',
      leftOffset: 0,
      bottomOffset: 0
    });
    if (expRes.wrap) {
      expRes.wrap.classList.add('cry-ui-exp-bar-root');
      expRes.wrap.style.left = '0px';
      expRes.wrap.style.right = '0px';
      expRes.wrap.style.bottom = '0px';
      expRes.wrap.style.top = 'auto';
      expRes.wrap.style.width = '100%';
      expRes.wrap.style.height = '6px';
      for (const chEl of Array.from(expRes.wrap.children || [])) {
        chEl.style.left = '0px';
        chEl.style.top = '0px';
        chEl.style.width = '100%';
        chEl.style.height = '6px';
      }
    }
    const expDlgEl = expRes.widgets.get('exp_bar_dialog') || null;
    if (expDlgEl) {
      expDlgEl.style.left = '0px';
      expDlgEl.style.top = '0px';
      expDlgEl.style.width = '100%';
      expDlgEl.style.height = '6px';
    }
    const tempExpGaugeEl = expRes.widgets.get('temp_exp_gauge') || null;
    if (tempExpGaugeEl) {
      tempExpGaugeEl.style.left = '0px';
      tempExpGaugeEl.style.top = '0px';
      tempExpGaugeEl.style.width = '100%';
      tempExpGaugeEl.style.height = '6px';
      this.setGaugeValue(tempExpGaugeEl, 0, null);
    }
    const expGaugeEl = expRes.widgets.get('exp_gauge') || null;
    if (expGaugeEl) {
      expGaugeEl.style.left = '0px';
      expGaugeEl.style.top = '0px';
      expGaugeEl.style.width = '100%';
      expGaugeEl.style.height = '6px';
      this.setGaugeValue(expGaugeEl, 0, null);
    }

    // 3. Authentic PAK Combat HUD (quickbar_dialog + alt/ctrl rows + skill_delay + buff_status + quest_indicator)
    this._mountAuthenticCombatHud(hud, {
      mountTree,
      quickbarTree,
      qbAltTree,
      qbCtrlTree,
      skillDelayTree,
      buffStatusTree,
      targetBuffTree,
      questIndTree
    });

    // 4. Radar Dialog (Top-right compass + subzone_text + fly_gauge + time_text)
    const radarRes = mountTree(radarTree, {
      onButtonClick: (item) => {
        if (item.name === 'btn_zoom' || item.name === 'btn_scale') {
          this.toggleWorldMapWindow();
        }
      }
    });
    const radarCircleEl = radarRes.widgets.get('radar_wnd')
      || radarRes.widgets.get('radar_bg')
      || radarRes.widgets.get('radar')
      || null;
    let radarHostEl = radarCircleEl || radarRes.wrap || null;
    if (!radarHostEl && typeof document !== 'undefined') {
      const fallbackRadar = document.createElement('div');
      fallbackRadar.className = 'cry-ui-radar-host';
      fallbackRadar.style.position = 'fixed';
      fallbackRadar.style.top = '14px';
      fallbackRadar.style.right = '14px';
      fallbackRadar.style.width = '132px';
      fallbackRadar.style.height = '132px';
      hud.appendChild(fallbackRadar);
      radarHostEl = fallbackRadar;
    }
    if (radarHostEl && typeof document !== 'undefined') {
      const radar = this._getMapRadar();
      radar.setSkinRenderer?.(this);
      radar.currentWorldId = Number(worldId) || 0;
      radar.currentZoneName = zoneName || '';
      radar.attachToRadarContainer(radarRes.wrap || radarHostEl, radarCircleEl || radarHostEl);
      if (worldId > 0) {
        Promise.resolve(this.wasm?.resolveWorldLevelName?.(worldId))
          .then((lvl) => radar.ensureZoneMapLoadedAsync(worldId, lvl || ''))
          .catch(() => { });
      }
    }
    const timeSlotEl = radarRes.widgets.get('time_slot') || null;
    const radarArrowEl = radarRes.widgets.get('radar_arrow') || null;
    const flyGauge2El = radarRes.widgets.get('fly_gauge02') || null;
    if (flyGauge2El) this.setGaugeValue(flyGauge2El, 0, null);

    // Authentic Native CryUI Fly Button (v3_fly_btn DDS states from radar_dialog.xml / hud_s2.xml — QA-03, zero invented SVG/CSS)
    const flyBtnEl = radarRes.widgets.get('fly_btn') || null;
    const flyTimeBadgeEl = this.hudConditions?.attachNativeFlyButton?.(flyBtnEl, this, () => {
      const evalFly = this.hudConditions?.evaluateFlyGauge({
        protocol: this.protocol,
        scene: this.scene,
        wasm: this.wasm,
        worldId: this._currentZoneInfo?.worldId || worldId
      });
      if (evalFly && evalFly.state === 'VISIBLE_ENABLED') {
        this.scene?.toggleFlightMode?.();
        this.refreshFlyGaugeHud?.();
      } else {
        const isPtNow = /^bra$/i.test(this.wasm?.clientConfig?.activeLanguage || 'bra');
        const msg = evalFly?.reason === 'REQUIRES_DAEVA_LV10'
          ? (isPtNow ? 'Voo disponível após Ascensão Daeva (Nível 10).' : 'Flight requires Daeva Ascension (Level 10).')
          : (isPtNow ? 'Não é possível voar nesta área.' : 'You cannot fly in this area.');
        this.appendChatMessage?.({ message: msg });
      }
    }) || null;
    const subzoneEl = radarRes.widgets.get('subzone_text') || null;
    if (subzoneEl) {
      subzoneEl.style.overflow = 'hidden';
      subzoneEl.style.paddingRight = '32px';
      subzoneEl.style.boxSizing = 'border-box';
      const curW = parseFloat(subzoneEl.style.width);
      if (Number.isFinite(curW) && curW > 0 && curW < 156) subzoneEl.style.width = '156px';
      const tEl = subzoneEl.querySelector?.('.cry-ui-widget-text');
      if (tEl) {
        tEl.textContent = zoneName;
        tEl.style.display = 'block';
        tEl.style.textAlign = 'left';
        tEl.style.whiteSpace = 'nowrap';
        tEl.style.overflow = 'hidden';
        tEl.style.textOverflow = 'ellipsis';
        tEl.style.width = '100%';
        tEl.style.fontSize = '11px';
      } else {
        subzoneEl.textContent = zoneName;
        subzoneEl.style.display = 'block';
        subzoneEl.style.whiteSpace = 'nowrap';
        subzoneEl.style.textOverflow = 'ellipsis';
        subzoneEl.style.color = '#f3eedc';
        subzoneEl.style.fontSize = '11px';
        subzoneEl.style.fontFamily = `"${this.fontFamilyName}", "Cinzel", "Inter", sans-serif`;
      }
    }
    const timeTextEl = radarRes.widgets.get('time_text') || null;
    if (timeTextEl) {
      timeTextEl.style.display = 'flex';
      timeTextEl.style.alignItems = 'center';
      timeTextEl.style.justifyContent = 'flex-end';
      timeTextEl.style.paddingRight = '4px';
      timeTextEl.style.whiteSpace = 'nowrap';
      timeTextEl.style.fontSize = '10.5px';
      timeTextEl.style.zIndex = '4';
    }

    // 5. Start Dialog (Authentic bottom-right XML Game Menu & Quick Shortcuts governed by HudConditionManager + Version.dll)
    const startRes = mountTree(startTree, {
      skipNames: new Set(['default_quna', 'etc_full_mail', 'etc_shugo_mail', 'etc_express_mail', 'etc_indun_reg', 'etc_indun_wait', 'etc_gatha', 'etc_dailyquest']),
      onButtonClick: (item) => {
        const nm = item.name || '';
        if (nm === 'default_game_menu' || nm === 'start_button') {
          this.toggleSystemMenuWindow();
        } else if (nm === 'default_highcraft') {
          this.toggleBrokerWindow?.();
        } else if (nm === 'default_exchange') {
          this.toggleBrokerWindow();
        } else if (nm === 'default_devapass') {
          this.toggleQuestWindow();
        } else if (nm === 'default_aionlook') {
          this.toggleProfileWindow();
        } else if (nm === 'user_01') {
          this.toggleInventoryWindow();
        } else if (nm === 'user_02') {
          this.toggleWorldMapWindow();
        } else if (nm === 'user_03') {
          this.toggleSkillbookWindow();
        } else if (nm === 'etc_mail') {
          this.toggleMailWindow();
        } else if (nm === 'etc_party_search' || nm === 'etc_indun') {
          this.toggleLfgWindow();
        } else if (nm === 'etc_missionAchv') {
          this.toggleQuestWindow();
        }
      }
    });
    this._startBarWidgets = startRes.widgets;
    this._startBarScale = startRes.dialogRect?.scale || Math.min(vw / 1920, vh / 1080);
    this.refreshStartBarConditions?.();

    // 6. Target Dialog (mounted hidden initially; activates ONLY container1)
    const targetRes = mountTree(targetTree, {
      skipNames: new Set(['container2', 'container3', 'container4', 'container5', 'container6'])
    });
    if (targetRes.wrap) {
      targetRes.wrap.id = 'cry-ui-target-dialog';
      targetRes.wrap.style.display = 'none';
    }

    // 7. Chat Dialog (XML tabsheet + tabbuttons + server chat stream + chat input)
    let activeChannel = 0;
    const chatRes = mountTree(chatTree, {
      skipNames: new Set(['ch_tab_2', 'ch_tab_3', 'ch_tab_4', 'ch_tab_5', 'ch_tab_6', 'ch_tabpage_2', 'ch_tabpage_3', 'ch_tabpage_4', 'ch_tabpage_5', 'ch_tabpage_6', 'chat_scroll_0', 'chat_scroll_1']),
      forceHAlign: 'left',
      forceVAlign: 'bottom',
      bottomOffset: 158,
      leftOffset: 8,
      onButtonClick: (item) => {
        const m = /^ch_tab_(\d+)$/.exec(item.name || '');
        if (m) {
          activeChannel = Number(m[1]) || 0;
          this._activeChatTab = activeChannel;
          if (chatRes.wrap) {
            this.activateTabPage(chatRes.wrap, 'chat_tabframe', activeChannel);
          }
        }
      }
    });
    const isPtLang = /^bra$/i.test(this.wasm?.clientConfig?.activeLanguage || 'bra');
    const chatTab0 = chatRes.widgets.get('ch_tab_0');
    const chatTab1 = chatRes.widgets.get('ch_tab_1');
    if (chatTab0) {
      const allStr = this._cleanDisplayText(this.tr('STR_CHAT_DIALOG__CHAT_TABFRAME_CH_TAB_0'));
      chatTab0.textContent = (allStr && !/^STR_/i.test(allStr)) ? allStr : (isPtLang ? 'Todos' : 'All');
      chatTab0.style.width = '52px';
    }
    if (chatTab1) {
      const combatRaw = this._cleanDisplayText(this.tr('STR_CHAT_GROUP_COMBAT'));
      const combatLbl = (combatRaw && !/^STR_/i.test(combatRaw)) ? combatRaw : (isPtLang ? 'Combate' : 'Combat');
      chatTab1.textContent = combatLbl;
      const tab0Left = parseFloat(chatTab0?.style?.left || '42') || 42;
      chatTab1.style.left = `${Math.round(tab0Left + 56)}px`;
      chatTab1.style.width = '68px';
    }
    let chatLog = null;
    if (chatRes.wrap) {
      const tabPageEl = chatRes.widgets.get('ch_tabpage_0') || chatRes.wrap;
      const chatHost = document.createElement('div');
      chatHost.className = 'cry-ui-chat-host';
      chatHost.style.position = 'absolute';
      const origTop = parseFloat(tabPageEl.style.top) || 18;
      const origH = parseFloat(tabPageEl.style.height) || 84;
      const desiredH = Math.max(origH, 146);
      const growH = Math.max(0, desiredH - origH);
      if (growH > 0) {
        const curTop = parseFloat(chatRes.wrap.style.top);
        if (Number.isFinite(curTop)) chatRes.wrap.style.top = `${Math.max(12, curTop - growH)}px`;
        const curWrapH = parseFloat(chatRes.wrap.style.height);
        if (Number.isFinite(curWrapH)) chatRes.wrap.style.height = `${Math.round(curWrapH + growH)}px`;
        if (tabPageEl !== chatRes.wrap) tabPageEl.style.height = `${Math.round(desiredH)}px`;
      }
      chatHost.style.left = tabPageEl.style.left || '0px';
      chatHost.style.top = `${Math.round(origTop)}px`;
      chatHost.style.width = `${Math.max(parseFloat(tabPageEl.style.width) || 260, 290)}px`;
      chatHost.style.height = `${Math.round(desiredH)}px`;
      chatHost.style.pointerEvents = 'auto';

      const logHost = document.createElement('div');
      logHost.id = 'cry-ui-chat-log';
      logHost.className = 'cry-ui-chat-log cry-ui-xml-chat-log';
      chatHost.appendChild(logHost);
      chatLog = logHost;

      let chatInputRef = null;
      const chatInput = document.createElement('input');
      chatInput.id = 'cry-ui-chat-input';
      chatInput.type = 'text';
      chatInput.className = 'cry-ui-chat-input';
      chatInput.placeholder = this.tr('STR_CHAT_DIALOG__CHAT_TABFRAME_CH_TAB_0') || 'Chat';
      chatInput.style.fontFamily = `"${this.fontFamilyName}", "Cinzel", "Inter", sans-serif`;
      chatInput.addEventListener('focus', () => {
        chatRes.wrap?.classList?.add?.('chat-typing');
      });
      chatInput.addEventListener('blur', () => {
        chatRes.wrap?.classList?.remove?.('chat-typing');
      });
      chatInput.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          chatInput.blur();
          this.scene?.canvas?.focus?.();
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          const msg = chatInput.value.trim();
          if (msg) {
            if (/^\/(invite|convidar)\s+(.+)$/i.test(msg)) {
              const nm = msg.replace(/^\/(invite|convidar)\s+/i, '').trim();
              this.protocol?.sendInviteToGroup?.(nm, 0);
            } else if (/^\/(alliance|alianca)\s+(.+)$/i.test(msg)) {
              const nm = msg.replace(/^\/(alliance|alianca)\s+/i, '').trim();
              this.protocol?.sendInviteToGroup?.(nm, 12);
            } else if (/^\/(friend|amigo)\s+(.+)$/i.test(msg)) {
              const nm = msg.replace(/^\/(friend|amigo)\s+/i, '').trim();
              this.protocol?.sendFriendAdd?.(nm, '');
            } else if (/^\/(channel|trade|lfg)\s+(.+)$/i.test(msg) && this.protocol?.chatChannels?.size > 0) {
              const body = msg.replace(/^\/(channel|trade|lfg)\s+/i, '').trim();
              const firstChan = this.protocol.chatChannels.keys().next().value;
              this.protocol.sendChannelChatMessage?.(firstChan, body);
            } else {
              this.protocol?.sendChat(msg, activeChannel);
              const myName = this.protocol?.selectedChar?.name || 'Daeva';
              if (this._pendingLocalChatEcho?.timer) clearTimeout(this._pendingLocalChatEcho.timer);
              this._pendingLocalChatEcho = {
                msg,
                timer: setTimeout(() => {
                  if (this._pendingLocalChatEcho?.msg === msg) {
                    this._pendingLocalChatEcho = null;
                    this.appendChatMessage?.({ senderName: myName, message: msg, kind: 'say' });
                  }
                }, 380)
              };
            }
            chatInput.value = '';
          }
          chatInput.blur();
          this.scene?.canvas?.focus?.();
        }
      });
      chatHost.appendChild(chatInput);
      chatInputRef = chatInput;
      chatRes.wrap.appendChild(chatHost);
      this._chatInputEl = chatInputRef;
      this._chatWrapEl = chatRes.wrap;
    }

    this.rootEl.innerHTML = '';
    this.rootEl.style.display = 'block';
    this.rootEl.appendChild(hud);

    this._hudWidgets = {
      hud,
      zoneName,
      lvlEl,
      hudPortraitCanvas,
      hpGaugeEl: basicW.get('hp_gauge') || null,
      mpGaugeEl: basicW.get('mp_gauge') || null,
      dpGauge1El: basicW.get('dp_gauge_1') || null,
      dpGauge2El: basicW.get('dp_gauge_2') || null,
      dpGauge3El: basicW.get('dp_gauge_3') || null,
      dpTextEl: basicW.get('dp_gauge_text') || null,
      expGaugeEl,
      subzoneEl,
      timeTextEl,
      timeSlotEl,
      radarArrowEl,
      flyGaugeEl: radarRes.widgets.get('fly_gauge01') || null,
      flyBtnEl,
      flyTimeBadgeEl,
      targetWrap: targetRes.wrap,
      targetNameEl: targetRes.widgets.get('name') || null,
      targetLvlEl: targetRes.widgets.get('level') || null,
      targetHpGaugeEl: targetRes.widgets.get('hp_gauge') || null,
      targetDistEl: targetRes.widgets.get('target_dist') || null,
      chatLog,
      chatWrap: this._chatWrapEl || null,
      chatInput: this._chatInputEl || null
    };

    // Pre-decode all gameplay dialogs asynchronously so M, G, K, L, I, P, J, N, O, U, V, Options open synchronously!
    this._preloadGameplayDialogsAsync().catch(() => { });

    // Etapa 10/11: Mount Asian touch-first Mobile HUD ONLY on mobile-web / android-webview runtimes
    this._mobileHud?.destroy?.();
    this._mobileHud = null;
    if (typeof window !== 'undefined' && window.aionApp?.platformInfo?.isMobile) {
      this._mobileHud = new MobileHudLayoutController(this);
      this._mobileHud.mount(hud);
      if (this._mapRadar && this._mobileHud._els?.miniCanvas) {
        this._mobileHud._els.miniCanvas.width = 168;
        this._mobileHud._els.miniCanvas.height = 168;
        this._mapRadar.radarCanvas = this._mobileHud._els.miniCanvas;
      }
    }

    if (spawnEv) this.updateWorldCoords(spawnEv.x || 0, spawnEv.y || 0, spawnEv.z || 0);
    const latestStats = this.protocol?.playerStats || this._lastStats || stats;
    if (latestStats) this.updatePlayerStats(latestStats);
    this.refreshFlyGaugeHud?.();
    this._refreshQuickbarSlots();
    this.prewarmInventoryIcons?.().catch?.(() => {});
    this.xmlUi?.ensureLoaded?.().then(() => this.xmlUi?.applyResponsiveReflow?.()).catch(() => {});
  },

  refreshStartBarConditions() {
    return this.hudConditions?.applyStartBarLayout?.(this._startBarWidgets, this._startBarScale, {
      protocol: this.protocol,
      scene: this.scene,
      wasm: this.wasm
    }) || null;
  },

  refreshFlyGaugeHud(precomputed = null) {
    if (!this._hudWidgets || !this.hudConditions) return null;
    const evalFly = precomputed || this.hudConditions.evaluateFlyGauge({
      protocol: this.protocol,
      scene: this.scene,
      wasm: this.wasm,
      worldId: this._currentZoneInfo?.worldId || this.protocol?.selectedChar?.mapId || 0
    });
    if (this._hudWidgets.flyGaugeEl) this.setGaugeValue(this._hudWidgets.flyGaugeEl, evalFly.ratio, null);
    const isPt = /^bra$/i.test(this.wasm?.clientConfig?.activeLanguage || 'bra');
    this.hudConditions.applyFlyButtonVisual(this._hudWidgets, evalFly, isPt);
    return evalFly;
  },

  _initQuickbarsState() {
    if (this._quickbars) return;
    const isPt = /^bra$/i.test(this.wasm?.clientConfig?.activeLanguage || 'bra');
    const makeRow = () => new Array(12).fill(null);
    this._quickbars = [makeRow(), makeRow(), makeRow(), makeRow()];
    this._quickbars[0][0] = { type: 'attack', label: isPt ? 'Atq' : 'Atk', skillId: 0, range: 4 };
    this._skillCooldowns = new Map();
    this._activeChainProcs = [];
    this._chainProcExpiresAt = 0;
    this._activeCastState = null;
    this._playerBuffs = [];
    this._targetBuffs = [];
  },

  _mountEtapa6CombatHud(hud = this.rootEl) {
    return this._mountAuthenticCombatHud(hud);
  },

  _mountAuthenticCombatHud(hud = this.rootEl, {
    mountTree = null,
    quickbarTree = null,
    qbAltTree = null,
    qbCtrlTree = null,
    skillDelayTree = null,
    buffStatusTree = null,
    targetBuffTree = null,
    questIndTree = null
  } = {}) {
    if (!hud) return;
    this._initQuickbarsState();
    const keyLabels = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '='];
    const slotEls = [[], [], [], []];

    const qbRoot = document.createElement('div');
    qbRoot.id = 'cry-ui-quickbars';
    qbRoot.className = 'cry-pak-quickbars-layer';

    const wireSlotWidget = (slotEl, barIdx, slotIdx, prefix) => {
      slotEl.classList?.add?.('cry-ui-qb-slot');
      slotEl.style.pointerEvents = 'auto';
      if (slotEl.dataset) {
        slotEl.dataset.bar = String(barIdx);
        slotEl.dataset.slot = String(slotIdx);
      }
      const hk = document.createElement('span');
      hk.className = 'cry-ui-qb-hotkey';
      hk.textContent = `${prefix}${keyLabels[slotIdx]}`;
      const iconEl = document.createElement('span');
      iconEl.className = 'cry-pak-slot-icon';
      const lbl = document.createElement('span');
      lbl.className = 'cry-ui-qb-label';
      const lvBadge = document.createElement('span');
      lvBadge.className = 'cry-ui-qb-lv';
      lvBadge.style.display = 'none';
      const cd = document.createElement('span');
      cd.className = 'cry-ui-qb-cd-sweep';
      slotEl.appendChild(hk);
      slotEl.appendChild(iconEl);
      slotEl.appendChild(lbl);
      slotEl.appendChild(lvBadge);
      slotEl.appendChild(cd);
      slotEl.addEventListener('click', (e) => {
        e.stopPropagation();
        this.triggerQuickbarSlot(barIdx, slotIdx);
      });
      slotEl.addEventListener('mouseenter', (e) => {
        const entry = this._quickbars?.[barIdx]?.[slotIdx];
        if (entry) this.tooltipManager?.showSkillTooltip?.(entry, e.clientX, e.clientY);
      });
      slotEl.addEventListener('mouseleave', () => this.tooltipManager?.hide?.());
      slotEls[barIdx][slotIdx] = { btn: slotEl, lbl, cd, iconEl, lvBadge };
    };

    const shiftLayerWidgets = (layerEl, dx, dy) => {
      if (!layerEl || (!dx && !dy)) return;
      for (const child of (layerEl.children || [])) {
        const curL = parseFloat(child.style?.left);
        const curT = parseFloat(child.style?.top);
        if (Number.isFinite(curL)) child.style.left = `${Math.round(curL + dx)}px`;
        if (Number.isFinite(curT)) child.style.top = `${Math.round(curT + dy)}px`;
      }
    };

    const mountQuickbarRow = (tree, barIdx, prefix, bottomOffset) => {
      if (mountTree && tree) {
        const res = mountTree(tree, {
          targetParent: qbRoot,
          forceHAlign: 'center',
          forceVAlign: 'bottom',
          bottomOffset
        });
        let foundAny = false;
        for (let si = 0; si < 12; si++) {
          const wEl = res.widgets.get(`shortcut${si + 1}`);
          if (wEl) {
            wireSlotWidget(wEl, barIdx, si, prefix);
            foundAny = true;
          }
        }
        if (foundAny) return res;
      }
      // Headless / unmounted fallback row using authentic v3_quickbar_slot skin if available
      const row = document.createElement('div');
      row.className = barIdx === 0 ? 'cry-pak-qb-row' : 'cry-pak-qb-row secondary';
      if (Number.isFinite(bottomOffset)) row.style.bottom = `${Math.round(bottomOffset)}px`;
      const slotSk = this._resolvePresetSkin('v3_quickbar_slot', 'slot');
      const slotBg = slotSk ? this.renderSkinDataUrl(slotSk, 38, 38) : null;
      for (let si = 0; si < 12; si++) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cry-pak-qb-slot-btn';
        if (slotBg) {
          btn.style.backgroundImage = `url("${slotBg}")`;
          btn.style.backgroundSize = '100% 100%';
          btn.style.border = 'none';
          btn.style.backgroundColor = 'transparent';
        }
        wireSlotWidget(btn, barIdx, si, prefix);
        row.appendChild(btn);
      }
      qbRoot.appendChild(row);
      return null;
    };

    const mainRes = mountQuickbarRow(quickbarTree, 0, '', 12);
    const altRes = mountQuickbarRow(qbAltTree, 1, 'A+', 54);
    const ctrlRes = mountQuickbarRow(qbCtrlTree, 2, 'C+', 94);
    if (mainRes?.widgets) {
      this._quickbarPage = this._quickbarPage || 1;
      this._quickbarLocked = Boolean(this._quickbarLocked);
      const pageEl = mainRes.widgets.get('page');
      const upBtn = mainRes.widgets.get('page_up');
      const dnBtn = mainRes.widgets.get('page_down');
      const lockBtn = mainRes.widgets.get('lock');
      const syncPageLabel = () => {
        if (!pageEl) return;
        const inner = pageEl.querySelector?.('.cry-ui-widget-text') || pageEl;
        inner.textContent = String(this._quickbarPage);
        inner.style.color = '#f5e6ba';
        inner.style.fontWeight = '700';
        inner.style.justifyContent = 'center';
      };
      syncPageLabel();
      if (upBtn) {
        upBtn.style.pointerEvents = 'auto';
        upBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this._quickbarPage = this._quickbarPage >= 4 ? 1 : this._quickbarPage + 1;
          syncPageLabel();
        });
      }
      if (dnBtn) {
        dnBtn.style.pointerEvents = 'auto';
        dnBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this._quickbarPage = this._quickbarPage <= 1 ? 4 : this._quickbarPage - 1;
          syncPageLabel();
        });
      }
      if (lockBtn) {
        lockBtn.style.pointerEvents = 'auto';
        lockBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this._quickbarLocked = !this._quickbarLocked;
          lockBtn.classList.toggle('locked', this._quickbarLocked);
        });
      }
    }
    if (mainRes?.widgets?.get('shortcut1')) {
      const m1 = mainRes.widgets.get('shortcut1');
      const mLeft = parseFloat(m1.style?.left);
      const mTop = parseFloat(m1.style?.top);
      const alignRowAbove = (rowRes, rowIndex) => {
        const s1 = rowRes?.widgets?.get('shortcut1');
        if (!s1 || !Number.isFinite(mLeft) || !Number.isFinite(mTop)) return;
        const sLeft = parseFloat(s1.style?.left);
        const sTop = parseFloat(s1.style?.top);
        const sH = parseFloat(s1.style?.height) || parseFloat(m1.style?.height) || 28;
        if (!Number.isFinite(sLeft) || !Number.isFinite(sTop)) return;
        const targetTop = mTop - rowIndex * (sH + 2);
        shiftLayerWidgets(rowRes.wrap, mLeft - sLeft, targetTop - sTop);
      };
      alignRowAbove(altRes, 1);
      alignRowAbove(ctrlRes, 2);
    }
    hud.appendChild(qbRoot);

    // Cast bar: authentic ui/game/skill_delay_dialog.xml
    let castWrap = null;
    let castNameEl = null;
    let castTimeEl = null;
    let castFillEl = null;
    let castGaugeEl = null;
    if (mountTree && skillDelayTree) {
      const castRes = mountTree(skillDelayTree, {
        forceHAlign: 'center',
        forceVAlign: 'bottom',
        bottomOffset: 184
      });
      if (castRes.wrap) {
        castWrap = castRes.wrap;
        castWrap.id = 'cry-ui-castbar';
        castWrap.style.display = 'none';
        castNameEl = castRes.widgets.get('name') || null;
        if (castNameEl) {
          const curTop = parseFloat(castNameEl.style.top);
          if (Number.isFinite(curTop)) castNameEl.style.top = `${curTop - 7}px`;
          castNameEl.style.fontSize = '12px';
          castNameEl.style.lineHeight = '14px';
          castNameEl.style.textShadow = '0 1px 3px #000, 0 0 4px #000';
        }
        castGaugeEl = castRes.widgets.get('delay') || null;
        if (castGaugeEl) {
          const gTxt = castGaugeEl.querySelector?.('.cry-ui-widget-text');
          if (gTxt) {
            gTxt.style.fontSize = '9.5px';
            gTxt.style.lineHeight = '10px';
          }
        }
        castFillEl = castGaugeEl?.querySelector?.('.cry-ui-xml-gauge-fill') || null;
      }
    }
    if (!castWrap) {
      castWrap = document.createElement('div');
      castWrap.id = 'cry-ui-castbar';
      castWrap.className = 'cry-pak-castbar-wrap';
      castNameEl = document.createElement('span');
      castNameEl.id = 'cry-ui-cast-name';
      castTimeEl = document.createElement('span');
      castTimeEl.id = 'cry-ui-cast-time';
      castFillEl = document.createElement('div');
      castFillEl.id = 'cry-ui-cast-fill';
      castFillEl.className = 'cry-pak-castbar-fill';
      castWrap.appendChild(castNameEl);
      castWrap.appendChild(castTimeEl);
      castWrap.appendChild(castFillEl);
      hud.appendChild(castWrap);
    }

    // Chain Skill Proc strip (styled with v3_quickbar_slot / v3_button2)
    const chainPopup = document.createElement('div');
    chainPopup.id = 'cry-ui-chain-popup';
    chainPopup.className = 'cry-pak-chain-popup';
    hud.appendChild(chainPopup);

    // Player & Target Buff Strips: authentic ui/game/buff_status_dialog.xml & target_buff_status_dialog.xml
    let buffStrip = null;
    let buffSlotWidgets = null;
    if (mountTree && buffStatusTree) {
      const bRes = mountTree(buffStatusTree, {
        forceHAlign: 'left',
        forceVAlign: 'top',
        leftOffset: 16,
        topOffset: 14
      });
      if (bRes.wrap) {
        buffStrip = bRes.wrap;
        buffStrip.id = 'cry-ui-buff-strip';
        buffStrip.style.display = 'none';
        for (const el of bRes.widgets.values()) el.style.display = 'none';
        buffSlotWidgets = [];
        for (let i = 1; i <= 16; i++) {
          const w = bRes.widgets.get(`buff_item${i}`);
          if (w) {
            w.style.display = 'none';
            buffSlotWidgets.push(w);
          }
        }
      }
    }
    if (!buffStrip) {
      buffStrip = document.createElement('div');
      buffStrip.id = 'cry-ui-buff-strip';
      buffStrip.className = 'cry-pak-buff-strip';
      buffStrip.style.display = 'none';
      hud.appendChild(buffStrip);
    }

    let targetBuffStrip = null;
    let targetBuffSlotWidgets = null;
    if (mountTree && targetBuffTree) {
      const tbRes = mountTree(targetBuffTree, {
        forceHAlign: 'center',
        forceVAlign: 'top',
        topOffset: 74
      });
      if (tbRes.wrap) {
        targetBuffStrip = tbRes.wrap;
        targetBuffStrip.id = 'cry-ui-target-buff-strip';
        targetBuffStrip.style.display = 'none';
        for (const el of tbRes.widgets.values()) el.style.display = 'none';
        targetBuffSlotWidgets = [];
        for (let i = 1; i <= 16; i++) {
          const w = tbRes.widgets.get(`buff_item${i}`);
          if (w) {
            w.style.display = 'none';
            targetBuffSlotWidgets.push(w);
          }
        }
      }
    }
    if (!targetBuffStrip) {
      targetBuffStrip = document.createElement('div');
      targetBuffStrip.id = 'cry-ui-target-buff-strip';
      targetBuffStrip.className = 'cry-pak-target-buff-strip';
      targetBuffStrip.style.display = 'none';
      hud.appendChild(targetBuffStrip);
    }

    // Quest Tracker: authentic ui/game/quest_indicator_dialog.xml (anchored cleanly below top-right Radar)
    let trackerEl = null;
    if (mountTree && questIndTree) {
      const qRes = mountTree(questIndTree, {
        forceHAlign: 'right',
        forceVAlign: 'top',
        topOffset: 374,
        rightOffset: 10
      });
      if (qRes.wrap) {
        trackerEl = qRes.widgets.get('quest_grid') || qRes.wrap;
        trackerEl.id = 'cry-ui-quest-tracker';
        trackerEl.classList?.add?.('cry-pak-quest-tracker');
      }
    }
    if (!trackerEl) {
      trackerEl = document.createElement('div');
      trackerEl.id = 'cry-ui-quest-tracker';
      trackerEl.className = 'cry-pak-quest-tracker';
      hud.appendChild(trackerEl);
    }
    this._questTrackerEl = trackerEl;
    this.refreshQuestTracker();

    this._combatHud = {
      slotEls,
      castWrap,
      castNameEl,
      castTimeEl,
      castFillEl,
      castGaugeEl,
      chainPopup,
      buffStrip,
      buffSlotWidgets,
      targetBuffStrip,
      targetBuffSlotWidgets
    };

    this._bindInWorldHotkeys();

    if (this._combatTickTimer) clearInterval(this._combatTickTimer);
    this._combatTickTimer = setInterval(() => this._tickCombatHud(), 100);
    if (this._combatTickTimer.unref) this._combatTickTimer.unref();
  },

  showZoneEntryBanner(spawnEv = null) {
    if (typeof document === 'undefined' || !this.rootEl) return;
    document.getElementById('cry-ui-zone-banner')?.remove?.();
    if (this._zoneBannerTimer) clearTimeout(this._zoneBannerTimer);
    const isPt = /^bra$/i.test(this.wasm?.clientConfig?.activeLanguage || 'bra');
    const rawTitle = this._cleanDisplayText(this.tr('STR_ENTER_NEUTRAL_ZONE'));
    const rawSub = this._cleanDisplayText(this.tr('STR_CANT_ATTACK_ENEMY_IN_NEUTRAL_ZONE'));
    const title = (rawTitle && !/^STR_/i.test(rawTitle))
      ? rawTitle
      : (isPt ? 'Você entrou na zona neutra.' : 'You have entered a neutral zone.');
    const sub = (rawSub && !/^STR_/i.test(rawSub))
      ? rawSub
      : (isPt ? 'Você não pode atacar a facção inimiga nesta região.' : 'You cannot attack the enemy faction in this area.');
    const banner = document.createElement('div');
    banner.id = 'cry-ui-zone-banner';
    banner.className = 'cry-ui-zone-banner';
    banner.style.fontFamily = `"${this.fontFamilyName}", "Cinzel", Georgia, serif`;
    const h = document.createElement('div');
    h.className = 'cry-ui-zone-banner-title';
    h.textContent = title;
    const s = document.createElement('div');
    s.className = 'cry-ui-zone-banner-sub';
    s.textContent = sub;
    banner.appendChild(h);
    banner.appendChild(s);
    this.rootEl.appendChild(banner);
    const zoneLabel = this._currentZoneInfo?.zoneName || 'Sanctum Gate';
    const clsName = this.wasm?.resolveClassDisplayNameSync?.(this.protocol?.selectedChar?.classId) || '';
    if (!isPt) {
      this.appendChatMessage?.({ message: `You have joined the ${zoneLabel} region channel.`, kind: 'channel' });
      this.appendChatMessage?.({ message: `You have joined the ${zoneLabel} trade channel.`, kind: 'channel' });
      this.appendChatMessage?.({ message: 'You have joined the LFG Channel.', kind: 'channel' });
      if (clsName) this.appendChatMessage?.({ message: `You have joined the ${clsName} Channel.`, kind: 'channel' });
    } else {
      this.appendChatMessage?.({ message: title });
      this.appendChatMessage?.({ message: sub });
    }
    this._zoneBannerTimer = setTimeout(() => {
      banner.style.opacity = '0';
      setTimeout(() => banner.remove(), 950);
    }, 6800);
    if (this._zoneBannerTimer.unref) this._zoneBannerTimer.unref();
  }

};
