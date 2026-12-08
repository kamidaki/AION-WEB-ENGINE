// frontend/js/ui/dialogs/WorldSystemDialogs.js
// Authentic PAK XML windows for World Map, Transparent AlphaMap, System Menu, Options & Cutscene overlay.

import { wireGraphicsColorAndBrightness, DEFAULT_COLOR_GRADING } from './OptionsColorPanel.js';
import { loadGameMenuFavourites, toggleGameMenuFavourite } from '../hud/DesktopHudReflowHelper.js';

export const worldSystemDialogMethods = {
  toggleWorldMapWindow(open = null) {
    const isCurrentlyOpen = this._gameplayWindows?.has('cry-ui-worldmap-modal');
    const nextOpen = open === null ? !isCurrentlyOpen : Boolean(open);
    if (!nextOpen) {
      this.closeGameplayWindow('cry-ui-worldmap-modal');
      return false;
    }

    const radar = this._getMapRadar();
    const worldId = Number(this._lastScreenArgs?.spawnEv?.worldId || this.protocol?.selectedChar?.mapId || this._currentZoneInfo?.worldId || 0);
    const zoneName = this._hudWidgets?.zoneName || this._currentZoneInfo?.zoneName || 'Atreia';
    const levelName = this.scene?.currentLevelName || '';

    const isPt = /^bra$/i.test(this.wasm?.clientConfig?.activeLanguage || '');
    const mapTitleRaw = this._cleanDisplayText(this.tr('STR_NEW_MAP_DIALOG'));
    const mapTitle = (mapTitleRaw && !/^STR_/i.test(mapTitleRaw)) ? mapTitleRaw : (isPt ? `Mapa - ${zoneName}` : `World Map [ M ]`);
    const rec = this._createPakDialogWindow(
      'cry-ui-worldmap-modal',
      'worldMapDialog',
      'ui/game/v3_map_dialog.xml',
      mapTitle,
      {
        fallbackWidth: 1256,
        fallbackHeight: 667,
        skipNames: new Set([
          'region_light_container',
          'region_dark_container',
          'region_dragon_container',
          'region_dragon_container_special',
          'region_abyss_container'
        ]),
        onClose: () => radar.toggleFullMap(false),
        onButtonClick: (item) => {
          if (item.name === 'btn_where') {
            radar.setContinentView(null);
            radar.renderRadarFrame({
              worldId,
              levelName,
              playerPos: this.scene?.charPos || [0, 0, 0],
              playerYawDeg: this.scene?.charYawDeg ?? this.scene?.azimuth ?? 0,
              entities: this.scene?._lastRemoteEntities || [],
              nearbyQuests: this.protocol?.nearbyQuests,
              activeQuests: this.protocol?.activeQuests
            });
          }
        },
        onAsyncHydrated: () => this.toggleWorldMapWindow(true)
      }
    );
    if (!rec) return false;

    const mapHost = rec.widgets.get('mapctrl') || rec.widgets.get('default_image') || rec.bodyHost;
    this._clearDialogHost(rec, mapHost);
    const hostW = Math.max(360, parseInt(mapHost.style?.width, 10) || 780);
    const hostH = Math.max(280, parseInt(mapHost.style?.height, 10) || 560);

    const infoOverlay = document.createElement('div');
    infoOverlay.className = 'cry-pak-map-coords';
    mapHost.appendChild(infoOverlay);

    const contSel = rec.widgets.get('continent_selection');
    if (contSel && contSel.tagName === 'SELECT') {
      if (contSel.options?.length === 0) {
        for (const [val, lbl] of [['zone', zoneName || 'Zona Atual'], ['light', 'Elysea'], ['dark', 'Asmodae'], ['abyss', 'Abyss'], ['dragon', 'Balaurea'], ['globe', 'Atreia']]) {
          const opt = document.createElement('option');
          opt.value = val;
          opt.textContent = lbl;
          contSel.appendChild(opt);
        }
      }
      contSel.addEventListener('change', () => {
        const v = contSel.value;
        radar.setContinentView(v === 'zone' ? null : v);
        radar.renderRadarFrame({
          worldId, levelName,
          playerPos: this.scene?.charPos || [0, 0, 0],
          playerYawDeg: this.scene?.charYawDeg ?? this.scene?.azimuth ?? 0,
          entities: this.scene?._lastRemoteEntities || [],
          nearbyQuests: this.protocol?.nearbyQuests,
          activeQuests: this.protocol?.activeQuests
        });
      });
    }

    const qListHost = rec.widgets.get('quest_list');
    if (qListHost) {
      qListHost.innerHTML = '';
      for (const q of (this.protocol?.activeQuests?.values?.() || [])) {
        const meta = this.wasm?.lookupQuestById?.(q.questId);
        const row = document.createElement('div');
        row.className = 'cry-pak-list-row';
        row.textContent = (meta?.desc && this.wasm?.lookupString?.(meta.desc)) || meta?.name || `Quest #${q.questId}`;
        qListHost.appendChild(row);
      }
    }

    // Fix BRA "Exemplo" tab mistranslation, cleanly organize collapsible Show-on-Map categories & populate Bind Points
    if (rec.isPakXml && typeof rec.el.querySelectorAll === 'function') {
      for (const tb of rec.el.querySelectorAll('.cry-pak-tabbtn')) {
        if (/^Exemplo$/i.test((tb.textContent || '').trim())) tb.textContent = 'Instância';
      }
      const groupFallbacks = isPt
        ? ['Raça / Facção', 'Geral', 'Missões', 'NPCs Funcionais']
        : ['Owner / Faction', 'General', 'Quests', 'Function NPCs'];
      const optScroll = rec.widgets.get('option_scroll');
      if (optScroll) {
        const scale = rec.dialogRect?.scale || 1;
        const rowH = Math.max(20, Math.round(24 * scale));
        for (let gi = 0; gi < 4; gi++) {
          const extEl = rec.widgets.get(`show_ext_${gi}`);
          const grpCb = rec.widgets.get(`cb_show_group_${gi}`);
          if (extEl) {
            extEl.style.top = `${gi * rowH}px`;
            extEl.style.height = `${rowH}px`;
            for (const ch of (extEl.children || [])) {
              const nm = ch.dataset?.xmlWidget || '';
              if (/^cb_show_\d+$/.test(nm)) ch.style.display = 'none';
            }
          }
          if (grpCb) {
            grpCb.style.display = '';
            grpCb._setChecked?.(true);
            const lbl = grpCb.querySelector?.('.cry-pak-checkbox-label');
            if (lbl && !lbl.textContent?.trim()) lbl.textContent = groupFallbacks[gi];
            else if (!lbl && !grpCb.textContent?.trim()) grpCb.textContent = groupFallbacks[gi];
          }
        }
      }
    }
    const bindHost = rec.widgets.get('return_world_grid') || rec.widgets.get('teleport_list') || rec.widgets.get('bind_list') || null;
    if (bindHost) {
      bindHost.innerHTML = '';
      const defaultCity = Number(this.protocol?.selectedChar?.race || 0) === 1 ? 'Pandaemonium' : 'Sanctum';
      const points = [
        `${zoneName || defaultCity}  ·  ${isPt ? 'Obelisco' : 'Obelisk'}`,
        `${defaultCity}  ·  ${isPt ? 'Capital' : 'Capital City'}`
      ];
      const seen = new Set();
      for (const ptLabel of points) {
        if (seen.has(ptLabel)) continue;
        seen.add(ptLabel);
        const bp = document.createElement('div');
        bp.className = 'cry-pak-list-row';
        bp.textContent = ptLabel;
        bindHost.appendChild(bp);
      }
    }
    const retCdEl = rec.widgets.get('txt_return_cooltime');
    if (retCdEl) {
      this._setStaticWidgetText(rec.widgets, 'txt_return_cooltime', isPt ? 'Retorno pronto' : 'Return Ready');
    }

    radar.toggleFullMap(true, {
      worldId,
      levelName,
      zoneName,
      protocol: this.protocol,
      hostEl: mapHost,
      infoEl: infoOverlay,
      width: hostW,
      height: hostH
    });
    const ents = this.scene?._lastRemoteEntities || this.wasm?.getWorldEntities?.()?.entities || [];
    radar.renderRadarFrame({
      worldId,
      levelName,
      playerPos: this.scene?.charPos || [0, 0, 0],
      playerYawDeg: this.scene?.charYawDeg ?? this.scene?.azimuth ?? 0,
      entities: ents,
      nearbyQuests: this.protocol?.nearbyQuests,
      activeQuests: this.protocol?.activeQuests
    });
    return true;
  },

  toggleTransparentMapWindow(open = null) {
    const isOpen = this._gameplayWindows?.has('cry-ui-alphamap-window');
    const nextOpen = open === null ? !isOpen : Boolean(open);
    if (!nextOpen) {
      this.closeGameplayWindow('cry-ui-alphamap-window');
      return false;
    }
    const radar = this._getMapRadar();
    const worldId = Number(this._lastScreenArgs?.spawnEv?.worldId || this.protocol?.selectedChar?.mapId || this._currentZoneInfo?.worldId || 0);
    const levelName = this.scene?.currentLevelName || '';

    const rec = this._createPakDialogWindow(
      'cry-ui-alphamap-window',
      'transparentMapDialog',
      'ui/game/transparent_map_dialog.xml',
      '',
      {
        fallbackWidth: 596,
        fallbackHeight: 596,
        skipNames: new Set(['frame_bg', 'mapctrl']),
        extraClass: 'cry-pak-alphamap-dialog',
        onClose: () => radar.detachTransparentMapCanvas(),
        onAsyncHydrated: () => this.toggleTransparentMapWindow(true)
      }
    );
    if (!rec) return false;
    const host = rec.widgets.get('full_mapctrl') || rec.widgets.get('mapctrl') || rec.bodyHost;
    this._clearDialogHost(rec, host);
    radar.attachTransparentMapCanvas(host, {
      width: Math.max(256, parseInt(host.style?.width, 10) || 590),
      height: Math.max(256, parseInt(host.style?.height, 10) || 590)
    });
    radar.renderRadarFrame({
      worldId,
      levelName,
      playerPos: this.scene?.charPos || [0, 0, 0],
      playerYawDeg: this.scene?.charYawDeg ?? this.scene?.azimuth ?? 0,
      entities: this.scene?._lastRemoteEntities || [],
      nearbyQuests: this.protocol?.nearbyQuests,
      activeQuests: this.protocol?.activeQuests
    });
    return true;
  },

  // ---------- 10. Game Menu ('O' -> ui/game/system_menu_dialog.xml) ----------
  toggleSystemMenuWindow(forceOpen = false) {
    if (!forceOpen && this._gameplayWindows?.has('cry-ui-system-menu-window')) {
      this.closeGameplayWindow('cry-ui-system-menu-window');
      return false;
    }
    const isPt = /^bra$/i.test(this.wasm?.clientConfig?.activeLanguage || '');
    const rec = this._createPakDialogWindow(
      'cry-ui-system-menu-window',
      'systemMenuDialog',
      'ui/game/system_menu_dialog.xml',
      isPt ? 'Menu do Jogo [ O ]' : 'Game Menu [ O ]',
      {
        fallbackWidth: 1196,
        fallbackHeight: 828,
        onButtonClick: (item) => {
          const nm = String(item.name || '').replace(/_icon$/, '');
          const runAndClose = (fn) => {
            this.closeGameplayWindow('cry-ui-system-menu-window');
            fn();
          };
          if (nm === 'cha_info') runAndClose(() => this.toggleProfileWindow(0));
          else if (nm === 'cha_stigma') runAndClose(() => this.toggleProfileWindow(1));
          else if (nm === 'cha_title') runAndClose(() => this.toggleProfileWindow(3));
          else if (nm === 'cha_rank') runAndClose(() => this.toggleSiegeWindow());
          else if (nm === 'cha_inven') runAndClose(() => this.toggleInventoryWindow());
          else if (nm === 'cha_skill') runAndClose(() => this.toggleSkillbookWindow('active'));
          else if (nm === 'cha_motion') runAndClose(() => this.toggleProfileWindow(4));
          else if (nm === 'menu_mission') runAndClose(() => this.toggleQuestWindow());
          else if (nm === 'menu_map') runAndClose(() => this.toggleWorldMapWindow());
          else if (nm === 'menu_personal_shop' || nm === 'menu_exchange' || nm === 'menu_highcraft') runAndClose(() => this.toggleBrokerWindow());
          else if (nm === 'menu_devapass') runAndClose(() => this.toggleQuestWindow());
          else if (nm === 'menu_aionlook') runAndClose(() => this.toggleProfileWindow(0));
          else if (nm === 'menu_party' || nm === 'menu_indun') runAndClose(() => this.toggleLfgWindow());
          else if (nm === 'menu_friend') runAndClose(() => this.toggleFriendsWindow());
          else if (nm === 'menu_region') runAndClose(() => this.toggleLegionWindow());
          else if (nm === 'menu_region_search') runAndClose(() => this.toggleSearchLegionWindow());
          else if (nm === 'menu_force' || nm === 'menu_force_union') runAndClose(() => this.toggleAllianceWindow());
          else if (nm === 'menu_macro') runAndClose(() => this.toggleMacroWindow());
          else if (nm === 'menu_setting') runAndClose(() => this.toggleOptionsWindow({ lobby: false }));
          else if (nm === 'menu_cha_select') {
            this.closeAllGameplayWindows();
            this.dismissReviveDialog?.();
            if (typeof document !== 'undefined') {
              const tel = document.getElementById('webport-telemetry-overlay');
              if (tel) tel.style.display = 'none';
            }
            if (this.rootEl) this.rootEl.innerHTML = '';
            this.onReturnToCharSelect?.();
            const sentQuit = this.protocol?.quitToCharSelect?.();
            if (!sentQuit) {
              this.renderCharSelectScreen(this.protocol?.characters || []);
            } else {
              const fbTmr = setTimeout(() => {
                if (this._currentScreenMode !== 'char_select') {
                  this.renderCharSelectScreen(this.protocol?.characters || []);
                }
              }, 1400);
              if (fbTmr?.unref) fbTmr.unref();
            }
          } else if (nm === 'menu_logout') {
            this.closeAllGameplayWindows();
            this.protocol?.disconnect?.();
            this.onReturnToLogin?.();
            if (this._lastScreenTree) this._mountLoginDom(this._lastScreenTree, true);
          }
        },
        onAsyncHydrated: () => this.toggleSystemMenuWindow(true)
      }
    );
    if (!rec) return false;
    // Game.dll populates system_menu_dialog hotkeys dynamically & BRA stringtable_dialog.xml shifts menu labels
    if (rec.isPakXml) {
      const hotkeyMap = {
        cha_info_hotkey: 'P', cha_title_hotkey: 'P', cha_rank_hotkey: 'P',
        cha_inven_hotkey: 'I', cha_skill_hotkey: 'K', cha_stigma_hotkey: 'P',
        cha_motion_hotkey: 'P', menu_mission_hotkey: 'J', menu_map_hotkey: 'M',
        menu_party_hotkey: 'SHIFT+V', menu_friend_hotkey: 'V',
        menu_region_hotkey: 'G', menu_region_search_hotkey: 'SHIFT+G',
        menu_force_hotkey: 'L', menu_force_union_hotkey: 'SHIFT+L',
        menu_macro_hotkey: 'U', menu_memo_hotkey: 'SHIFT+M',
        menu_devapass_hotkey: 'SHIFT+P', menu_aionlook_hotkey: 'SHIFT+R'
      };
      const tileLabelMap = isPt ? {
        game_menu_notice: 'Até 3 menus abaixo podem ser marcados como favoritos para acesso rápido no canto inferior direito.',
        cha_info_txt: 'Perfil (Equip.)', cha_title_txt: 'Título', cha_rank_txt: 'Rank / Comp.',
        cha_inven_txt: 'Inventário', cha_skill_txt: 'Habilidades', cha_stigma_txt: 'Estigmas',
        cha_pet_txt: 'Mascotes', cha_motion_txt: 'Movimentos', item_skill_enchant_txt: 'Reatribuir',
        menu_mission_txt: 'Missões', menu_moros_txt: 'Moreth', menu_map_txt: 'Mapa Mundi',
        menu_storybook_txt: 'Livro de Lendas', menu_artifact_cal_txt: 'Avaliador',
        menu_indun_txt: 'Fila de Instância', menu_highcraft_txt: 'Bigorna de Siel',
        menu_option_clear_txt: 'Remover Pedras', menu_item_compose_txt: 'Altar',
        menu_party_txt: 'Buscar Grupo', menu_friend_txt: 'Amigos',
        menu_personal_channel_txt: 'Canal Próprio', menu_ranking01_txt: 'Rank Abismo',
        menu_ranking02_txt: 'Classificação', menu_ranking03_txt: 'Talento Combate',
        menu_region_txt: 'Legião', menu_region_search_txt: 'Buscar Legião',
        menu_force_txt: 'Aliança', menu_force_union_txt: 'Liga',
        menu_macro_txt: 'Macro', menu_memo_txt: 'Bloco de Notas',
        menu_channel_change_txt: 'Trocar Canal', menu_schedule_txt: 'AION Hoje',
        menu_reward_txt: 'Recompensa', menu_gamegrade_txt: 'Nível de Uso',
        menu_devapass_txt: 'Passe Daeva', menu_aionlook_txt: 'Visual AION',
        menu_quna_txt: 'Loja AION', menu_exchange_txt: 'Leilão Global',
        menu_hud_txt: 'Editar HUD', menu_ratio_txt: 'Influência',
        menu_setting_txt: 'Opções', menu_cha_select_txt: 'Sel. Personagem',
        menu_logout_txt: 'Sair'
      } : {
        game_menu_notice: 'Up to 3 menus below can be pinned as favorites for quick access in the bottom-right corner.',
        cha_info_txt: 'Profile', cha_title_txt: 'Title', cha_rank_txt: 'Rank / Comp.',
        cha_inven_txt: 'Inventory', cha_skill_txt: 'Skills', cha_stigma_txt: 'Stigma',
        cha_pet_txt: 'Pets', cha_motion_txt: 'Motions', item_skill_enchant_txt: 'Reassign',
        menu_mission_txt: 'Quests', menu_moros_txt: 'Moreth', menu_map_txt: 'World Map',
        menu_storybook_txt: 'Storybook', menu_artifact_cal_txt: 'Appraiser',
        menu_indun_txt: 'Instance Queue', menu_highcraft_txt: "Siel's Anvil",
        menu_option_clear_txt: 'Remove Stones', menu_item_compose_txt: 'Altar',
        menu_party_txt: 'Find Group', menu_friend_txt: 'Friends',
        menu_personal_channel_txt: 'Private Channel', menu_ranking01_txt: 'Abyss Rank',
        menu_ranking02_txt: 'Ranking', menu_ranking03_txt: 'Combat Talent',
        menu_region_txt: 'Legion', menu_region_search_txt: 'Search Legion',
        menu_force_txt: 'Alliance', menu_force_union_txt: 'League',
        menu_macro_txt: 'Macro', menu_memo_txt: 'Memo Pad',
        menu_channel_change_txt: 'Switch Channel', menu_schedule_txt: 'AION Today',
        menu_reward_txt: 'Rewards', menu_gamegrade_txt: 'Usage Tier',
        menu_devapass_txt: 'Daeva Pass', menu_aionlook_txt: 'AION Look',
        menu_quna_txt: 'AION Shop', menu_exchange_txt: 'Global Broker',
        menu_hud_txt: 'Edit HUD', menu_ratio_txt: 'Influence',
        menu_setting_txt: 'Options', menu_cha_select_txt: 'Select Character',
        menu_logout_txt: 'Quit'
      };
      const heads = rec.widgets._allByName?.get('cha_head_txt') || [];
      const catNames = isPt
        ? ['Personagem', 'Conteúdo', 'Comunidade', 'Suporte', 'Menu Rápido']
        : ['Character', 'Content', 'Community', 'Support', 'Quick Menu'];
      heads.forEach((hEl, idx) => {
        const inner = hEl.querySelector?.('.cry-ui-widget-text') || hEl;
        if (catNames[idx]) inner.textContent = catNames[idx];
        hEl.style.borderBottom = '1px solid rgba(72, 184, 240, 0.55)';
      });
      const favSet = new Set(loadGameMenuFavourites());
      for (const [wName, el] of rec.widgets.entries()) {
        if (/^(?:cha_|menu_)/.test(wName) && !wName.endsWith('_txt') && !wName.endsWith('_hotkey') && !wName.endsWith('_icon') && !wName.endsWith('_fav')) {
          const favBtn = rec.widgets.get(`${wName}_fav`);
          if (favBtn) {
            const syncStar = (active) => {
              favBtn.classList?.toggle?.('selected', active);
              favBtn.style.filter = active ? 'drop-shadow(0 0 4px rgba(245, 200, 72, 0.9))' : 'grayscale(1) opacity(0.55)';
            };
            syncStar(favSet.has(wName));
            favBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              const nextFavs = new Set(toggleGameMenuFavourite(wName));
              for (const [k2, fEl] of rec.widgets.entries()) {
                if (k2.endsWith('_fav')) {
                  const base = k2.slice(0, -4);
                  fEl.classList?.toggle?.('selected', nextFavs.has(base));
                  fEl.style.filter = nextFavs.has(base) ? 'drop-shadow(0 0 4px rgba(245, 200, 72, 0.9))' : 'grayscale(1) opacity(0.55)';
                }
              }
              this.refreshStartBarConditions?.();
            });
          }
        }
      }
      for (const [wName, el] of rec.widgets.entries()) {
        if (wName.endsWith('_hotkey')) {
          const inner = el.querySelector?.('.cry-ui-widget-text') || el;
          inner.textContent = hotkeyMap[wName] || '';
        } else if (tileLabelMap[wName]) {
          const inner = el.querySelector?.('.cry-ui-widget-text') || el;
          inner.textContent = tileLabelMap[wName];
          inner.style.fontSize = '10.5px';
          inner.style.lineHeight = '1.15';
        }
      }
      // Enforce Version.dll Global + BR Game Menu filtering & zero-gap left-to-right reflow per category
      if (this.hudConditions) {
        const scale = rec.dialogRect?.scale || 1;
        const tilePitch = Math.round(118 * scale);
        const tileStartX = Math.round(6 * scale);
        for (const catName of ['character', 'contents', 'community', 'service', 'quick_menu']) {
          const catEl = rec.widgets.get(catName);
          if (!catEl) continue;
          let colIdx = 0;
          for (const child of (catEl.children || [])) {
            const wNm = child.dataset?.xmlWidget || '';
            if (!wNm || child.dataset?.xmlKind !== 'button') continue;
            const state = this.hudConditions.evaluateSystemMenuItem(wNm, {
              protocol: this.protocol,
              scene: this.scene
            });
            if (state === 'HIDDEN') {
              child.style.display = 'none';
            } else {
              child.style.display = '';
              child.style.left = `${tileStartX + colIdx * tilePitch}px`;
              child.disabled = state === 'TEMPORARILY_UNAVAILABLE';
              child.style.opacity = state === 'TEMPORARILY_UNAVAILABLE' ? '0.45' : '';
              colIdx++;
            }
          }
        }
      }
    }
    if (!rec.isPakXml) {
      const quickActions = [
        ['Perfil [P]', () => this.toggleProfileWindow()],
        ['Inventario [I]', () => this.toggleInventoryWindow()],
        ['Habilidades [K]', () => this.toggleSkillbookWindow()],
        ['Missoes [J]', () => this.toggleQuestWindow()],
        ['Mapa [M]', () => this.toggleWorldMapWindow()],
        ['Legiao [G]', () => this.toggleLegionWindow()],
        ['Alianca [L]', () => this.toggleAllianceWindow()],
        ['Amigos [V]', () => this.toggleFriendsWindow()],
        ['Macros [U]', () => this.toggleMacroWindow()],
        ['Opcoes', () => this.toggleOptionsWindow({ lobby: false })]
      ];
      const grid = document.createElement('div');
      grid.className = 'cry-pak-cube-grid';
      for (const [lbl, fn] of quickActions) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cry-pak-action-btn';
        b.textContent = lbl;
        b.addEventListener('click', () => {
          this.closeGameplayWindow('cry-ui-system-menu-window');
          fn();
        });
        grid.appendChild(b);
      }
      rec.bodyHost.appendChild(grid);
    }
    return true;
  },

  // ---------- 11. Options Dialog (ui/game/global_option_dialog.xml & lobby_option_dialog_select.xml) ----------
  toggleOptionsWindow({ lobby = false, forceOpen = false } = {}) {
    if (!forceOpen && this._gameplayWindows?.has('cry-ui-options-window')) {
      this.closeGameplayWindow('cry-ui-options-window');
      return false;
    }
    const isLobby = Boolean(lobby || this._currentScreenMode !== 'in_world');
    const screenKey = isLobby ? 'lobbyOptionDialog' : 'globalOptionDialog';
    const xmlPath = isLobby ? 'ui/game/lobby_option_dialog_select.xml' : 'ui/game/global_option_dialog.xml';

    const pending = {};
    const applyPending = () => {
      if (typeof this.onOptionsChanged === 'function') {
        this.onOptionsChanged({ ...pending });
      }
    };

    let detailExpanded = false;
    let syncDetailPanels = () => {};
    let colorPanelCtrl = null;
    let committedChanges = false;

    const rec = this._createPakDialogWindow(
      'cry-ui-options-window',
      screenKey,
      xmlPath,
      this._cleanDisplayText(this.tr('STR_GLOBAL_OPTION_DIALOG')) || 'Opcoes',
      {
        fallbackWidth: 600,
        fallbackHeight: isLobby ? 612 : 700,
        onClose: () => {
          if (!committedChanges) colorPanelCtrl?.revertPreview?.();
        },
        onButtonClick: (item) => {
          if (item.name === 'apply') {
            committedChanges = true;
            applyPending();
          } else if (item.name === 'ok') {
            committedChanges = true;
            applyPending();
            this.closeGameplayWindow('cry-ui-options-window');
          } else if (item.name === 'cancel') {
            committedChanges = false;
            colorPanelCtrl?.revertPreview?.();
            this.closeGameplayWindow('cry-ui-options-window');
          } else if (item.name === 'default') {
            committedChanges = true;
            Object.assign(pending, {
              graphics: 'HIGH', renderer: 'AUTO', renderScale: 1.0, fogEnabled: true,
              ...DEFAULT_COLOR_GRADING,
              masterVolume: 1.0, musicVolume: 0.3, sfxVolume: 0.8, envVolume: 0.8,
              uiVolume: 0.9, npcVolume: 0.9, sysVolume: 0.8, bgmMuted: false, masterMuted: false
            });
            applyPending();
            this.toggleOptionsWindow({ lobby: isLobby, forceOpen: true });
          } else if (item.name === 'detect') {
            pending.graphics = 'HIGH';
            pending.renderer = 'AUTO';
            if (qualSlider) qualSlider.value = '3';
            applyPending();
          } else if (item.name === 'showdetail') {
            detailExpanded = Boolean(item.checked);
            syncDetailPanels();
          } else if (item.name === 'show_fps') {
            const tel = typeof document !== 'undefined' ? document.getElementById('webport-telemetry-overlay') : null;
            if (tel) tel.style.display = item.checked ? 'block' : 'none';
          } else if (item.name === 'cb_weather' || item.name === 'mrt_cb_weatherlayer') {
            pending.fogEnabled = Boolean(item.checked);
          } else if (item.name === 'cb_modelshader' || item.name === 'cb_shadow' || item.name === 'mrt_cb_shadow') {
            pending.shadows = Boolean(item.checked);
          } else if (item.name === 'cb_glow' || item.name === 'mrt_cb_glow' || item.name === 'cb_bloom') {
            pending.postProcess = item.checked ? 'aces' : 'standard';
          } else if (item.name === 'cb_mute_master') {
            pending.masterMuted = Boolean(item.checked);
          } else if (item.name === 'cb_mute_bg') {
            pending.bgmMuted = Boolean(item.checked);
          } else if (item.name === 'cb_bgm_loop') {
            pending.bgmLoop = Boolean(item.checked);
          } else if (item.name === 'cb_bgm_battle') {
            pending.bgmBattle = Boolean(item.checked);
          } else if (item.name === 'cb_background_sound') {
            pending.backgroundSound = Boolean(item.checked);
          }
        },
        onAsyncHydrated: () => this.toggleOptionsWindow({ lobby: isLobby, forceOpen: true })
      }
    );
    if (!rec) return false;

    const fillSelect = (widgetName, items, selectedVal = null) => {
      const sel = rec.widgets.get(widgetName);
      if (!sel || sel.tagName !== 'SELECT') return null;
      sel.innerHTML = '';
      for (const [val, lbl] of items) {
        const opt = document.createElement('option');
        opt.value = String(val);
        opt.textContent = String(lbl);
        if (selectedVal !== null && String(val) === String(selectedVal)) opt.selected = true;
        sel.appendChild(opt);
      }
      return sel;
    };

    const setReadout = (widgetName, text) => {
      const el = rec.widgets.get(widgetName);
      if (!el) return;
      let inner = el.querySelector?.('.cry-ui-widget-text');
      if (!inner && typeof document !== 'undefined') {
        inner = document.createElement('div');
        inner.className = 'cry-ui-widget-text';
        inner.style.fontFamily = `"${this.fontFamilyName}", "Cinzel", "Inter", sans-serif`;
        inner.style.fontSize = '11px';
        inner.style.color = '#e6edf4';
        inner.style.justifyContent = 'center';
        inner.style.whiteSpace = 'nowrap';
        inner.style.padding = '0';
        el.appendChild(inner);
      }
      if (inner) inner.textContent = String(text);
    };

    // Screen Settings dropdowns & Brightness readout (Etapa 8 OPT-03: strictly Janela / Tela Cheia synced with F11)
    const isPtLang = /^bra$/i.test(this.wasm?.clientConfig?.activeLanguage || 'bra');
    const isFsNow = Boolean(typeof window !== 'undefined' && (window.aionApp || window.app)?.isFullscreen?.());
    const winModeSel = fillSelect('cb_window_mode', [
      ['0', isPtLang ? 'Janela' : 'Windowed'],
      ['1', isPtLang ? 'Tela Cheia' : 'Fullscreen']
    ], isFsNow ? '1' : '0');
    if (winModeSel) {
      winModeSel.addEventListener('change', () => {
        const appRef = typeof window !== 'undefined' ? (window.aionApp || window.app) : null;
        if (winModeSel.value === '1' && appRef && !appRef.isFullscreen()) {
          appRef.toggleFullscreen();
        } else if (winModeSel.value === '0' && appRef?.isFullscreen?.()) {
          appRef.toggleFullscreen();
        }
      });
    }

    const curW = typeof window !== 'undefined' ? (window.screen?.width || window.innerWidth || 1920) : 1920;
    const curH = typeof window !== 'undefined' ? (window.screen?.height || window.innerHeight || 1080) : 1080;
    const resList = [...new Set([`${curW}x${curH}`, '1920x1080', '1600x900', '1280x720'])];
    fillSelect('cb_resolution', resList.map((r) => [r, r]), resList[0]);

    // Real GPU Color Profile (cb_color), Brightness (slide_brightness) & extended Color/Filter Calibration panel (QA-02)
    colorPanelCtrl = wireGraphicsColorAndBrightness({
      rec,
      scene: this.scene,
      pending,
      isPtLang,
      fontFamilyName: this.fontFamilyName,
      fillSelect,
      setReadout
    });

    // Graphics Engine dropdown & expandable Advanced detail panels (Aion0001 parity)
    const activeType = this.scene?.backend?.type || 'WebGPU';
    const highLbl = this._cleanDisplayText(this.tr('STR_GLOBAL_OPTION_DIALOG__GRAPHIC_ENGINE_CHOICE_HIGH')) || 'Alta Qualidade';
    const normLbl = this._cleanDisplayText(this.tr('STR_GLOBAL_OPTION_DIALOG__GRAPHIC_ENGINE_CHOICE_NORMAL')) || 'Normal';
    const engSel = fillSelect('cb_engine_select', [
      ['WebGPU', highLbl],
      ['WebGL 2', normLbl]
    ], activeType === 'WebGL 2' ? 'WebGL 2' : 'WebGPU');

    const videoScroll = rec.widgets.get('video_scrollable');
    const detailHeader = rec.widgets.get('graphicdetail');
    const detailLow = rec.widgets.get('con_detail_low');
    const detailMrt = rec.widgets.get('con_detail_mrt');
    syncDetailPanels = () => {
      const useHigh = !engSel || engSel.value !== 'WebGL 2';
      if (detailHeader) detailHeader.style.display = detailExpanded ? '' : 'none';
      if (detailMrt) detailMrt.style.display = (detailExpanded && useHigh) ? '' : 'none';
      if (detailLow) detailLow.style.display = (detailExpanded && !useHigh) ? '' : 'none';
      videoScroll?._rearrangeChildren?.();
    };
    syncDetailPanels();

    if (engSel) {
      engSel.addEventListener('change', () => {
        pending.renderer = engSel.value;
        syncDetailPanels();
      });
    }

    const presetSel = rec.widgets.get('cb_preset_select');
    const presetEdit = rec.widgets.get('eb_preset_name');
    if (presetEdit && presetSel && presetSel.options?.length > 0) {
      presetEdit.value = presetSel.options[presetSel.selectedIndex]?.textContent || 'Predefinição 1';
      presetSel.addEventListener('change', () => {
        presetEdit.value = presetSel.options[presetSel.selectedIndex]?.textContent || '';
      });
    }

    const qualSlider = rec.widgets.get('slide_overallquality');
    const presets = ['LOW', 'MEDIUM', 'HIGH', 'ULTRA', 'CUSTOM'];
    if (qualSlider) {
      qualSlider.min = '0';
      qualSlider.max = '4';
      const curPreset = String(this.scene?.graphicsQuality || 'HIGH').toUpperCase();
      const idx = presets.indexOf(curPreset);
      qualSlider.value = String(idx >= 0 ? idx : 2);
      qualSlider.addEventListener('input', () => {
        pending.graphics = presets[Math.max(0, Math.min(4, Number(qualSlider.value) || 2))];
      });
    }

    // Align the 5 quality tick labels cleanly under slide_overallquality without collision
    const tickSpecs = [
      ['st_oq_1', 96],
      ['st_oq_2', 178],
      ['st_oq_3', 246],
      ['st_oq_4', 316],
      ['st_oq_5', 382]
    ];
    for (const [tName, xPos] of tickSpecs) {
      const el = rec.widgets.get(tName);
      if (!el) continue;
      el.style.left = `${Math.round(xPos * (rec.dialogRect?.scale || 1))}px`;
      const txtEl = el.querySelector?.('.cry-ui-widget-text');
      if (txtEl) {
        txtEl.style.fontSize = `${Math.max(9, Math.round(10 * (rec.dialogRect?.scale || 1)))}px`;
        txtEl.style.color = '#c7d5e4';
      }
    }

    // con_render defaults & real WebGPU/WebGL2 controls (Etapa 8 OPT-02 — zero fake toggles)
    const gpSnap = this.scene?.graphicsProfile || {};
    rec.widgets.get('cb_modelshader')?._setChecked?.(this.scene?.shadowsEnabled !== false);
    rec.widgets.get('cb_shadow')?._setChecked?.(this.scene?.shadowsEnabled !== false);
    rec.widgets.get('mrt_cb_shadow')?._setChecked?.(this.scene?.shadowsEnabled !== false);
    rec.widgets.get('cb_glow')?._setChecked?.(this.scene?.postProcessEnabled !== false);
    rec.widgets.get('mrt_cb_glow')?._setChecked?.(this.scene?.postProcessEnabled !== false);
    rec.widgets.get('cb_weather')?._setChecked?.(gpSnap.fogEnabled !== false);
    const telEl = typeof document !== 'undefined' ? document.getElementById('webport-telemetry-overlay') : null;
    rec.widgets.get('show_fps')?._setChecked?.(Boolean(telEl && telEl.style.display !== 'none'));
    const charHideSel = fillSelect('cb_charhide', [
      ['260', isPtLang ? 'Curta (260m)' : 'Near (260m)'],
      ['460', isPtLang ? 'Média (460m)' : 'Medium (460m)'],
      ['720', isPtLang ? 'Longa (720m)' : 'Far (720m)'],
      ['1050', isPtLang ? 'Máxima (1050m)' : 'Max (1050m)']
    ], String(gpSnap.viewDistance || 720));
    if (charHideSel) {
      charHideSel.addEventListener('change', () => {
        pending.viewDistance = Number(charHideSel.value) || 720;
      });
    }
    const fxSel = fillSelect('cb_fxlevel', [
      ['0.35', isPtLang ? 'Baixo' : 'Low'],
      ['0.65', isPtLang ? 'Médio' : 'Medium'],
      ['1', isPtLang ? 'Alto' : 'High'],
      ['1.25', isPtLang ? 'Ultra' : 'Ultra']
    ], String(gpSnap.particleDensity ?? 1));
    if (fxSel) {
      fxSel.addEventListener('change', () => {
        pending.particleDensity = Number(fxSel.value) || 1.0;
      });
    }
    const anisoSel = fillSelect('cb_aniso', [
      ['1', '1x (Off)'],
      ['4', '4x'],
      ['8', '8x'],
      ['16', '16x']
    ], String(gpSnap.anisotropy || 16));
    if (anisoSel) {
      anisoSel.addEventListener('change', () => {
        pending.anisotropy = Number(anisoSel.value) || 16;
      });
    }

    // Sound Options tab sliders, live (XX%) readouts, dropdowns & checkboxes (Aion0002 parity)
    const sb = this.scene?.soundBridge;
    const bindVol = (widgetName, staticName, field, initVal) => {
      const sl = rec.widgets.get(widgetName);
      const pct0 = Math.max(0, Math.min(100, Math.round((Number.isFinite(initVal) ? initVal : 0.8) * 100)));
      setReadout(staticName, `(${pct0}%)`);
      if (!sl) return;
      sl.min = '0';
      sl.max = '100';
      sl.value = String(pct0);
      sl.addEventListener('input', () => {
        const pct = Math.max(0, Math.min(100, Number(sl.value) || 0));
        setReadout(staticName, `(${pct}%)`);
        pending[field] = pct / 100;
      });
    };
    bindVol('slide_sound_bg', 'static_sound_bg', 'musicVolume', sb?.musicVolume ?? 0.30);
    bindVol('slide_sound_fx', 'static_sound_fx', 'sfxVolume', sb?.sfxVolume ?? 0.80);
    bindVol('slide_sound_env', 'static_sound_env', 'envVolume', sb?.envVolume ?? 0.80);
    bindVol('slide_sound_ui', 'static_sound_ui', 'uiVolume', sb?.uiVolume ?? 0.90);
    bindVol('slide_sound_npc', 'static_sound_npc', 'npcVolume', sb?.npcVolume ?? 0.90);
    bindVol('slide_sound_systemmsg', 'static_sound_systemmsg', 'sysVolume', sb?.sysVolume ?? 0.80);
    bindVol('slide_sound_master', 'static_sound_master', 'masterVolume', sb?.masterVolume ?? 1.00);

    fillSelect('cb_systemmsg_gender', [['female', 'Feminino'], ['male', 'Masculino']], 'female');
    fillSelect('cb_systemmsg_theme', [['voice1', 'Voz 1'], ['default', 'Padrão']], 'voice1');

    rec.widgets.get('cb_mute_bg')?._setChecked?.(Boolean(sb?.bgmMuted));
    rec.widgets.get('cb_mute_master')?._setChecked?.(Boolean(sb?.muted));
    rec.widgets.get('cb_bgm_loop')?._setChecked?.(sb?.bgmLoop !== false);
    rec.widgets.get('cb_bgm_battle')?._setChecked?.(sb?.bgmBattle !== false);
    rec.widgets.get('cb_background_sound')?._setChecked?.(Boolean(sb?.backgroundSound));

    // Keep left-column Graphics & Sound labels crisp without spilling over controls
    const clipLabel = (widgetName, maxW, fSize = 11) => {
      const el = rec.widgets.get(widgetName);
      const txtEl = el?.querySelector?.('.cry-ui-widget-text');
      if (!txtEl) return;
      txtEl.style.fontSize = `${fSize}px`;
      txtEl.style.maxWidth = `${maxW}px`;
      txtEl.style.display = 'block';
      txtEl.style.lineHeight = el.style.height || '16px';
      txtEl.style.overflow = 'hidden';
      txtEl.style.textOverflow = 'ellipsis';
      el.title = txtEl.textContent || '';
    };
    clipLabel('st_oq_00', 88, 11);
    clipLabel('st_charhide', 114, 10.5);

    const vsyncEl = rec.widgets.get('cb_vsync');
    if (vsyncEl) vsyncEl.style.width = `${Math.round(180 * (rec.dialogRect?.scale || 1))}px`;
    const detectBtn = rec.widgets.get('detect');
    if (detectBtn) {
      const curW = parseFloat(detectBtn.style.width) || 100;
      const curL = parseFloat(detectBtn.style.left) || 0;
      detectBtn.style.width = `${Math.round(curW + 18)}px`;
      if (curL > 18) detectBtn.style.left = `${Math.round(curL - 9)}px`;
      detectBtn.style.fontSize = '9.5px';
      detectBtn.style.lineHeight = '1.05';
      detectBtn.style.whiteSpace = 'nowrap';
      detectBtn.style.overflow = 'visible';
      detectBtn.style.padding = '0 4px';
    }

    if (rec.isPakXml && typeof rec.el.querySelectorAll === 'function') {
      for (const lbl of rec.el.querySelectorAll('.cry-pak-kind-static .cry-ui-widget-text')) {
        const parentW = parseFloat(lbl.parentNode?.style?.width) || 0;
        const parentLeft = parseFloat(lbl.parentNode?.style?.left) || 0;
        if (parentLeft >= 24 && parentLeft <= 46 && parentW > 60 && parentW <= 110) {
          lbl.style.fontSize = '11px';
          lbl.style.maxWidth = '96px';
          lbl.style.display = 'block';
          lbl.style.lineHeight = lbl.parentNode?.style?.height || '16px';
          lbl.style.overflow = 'hidden';
          lbl.style.textOverflow = 'ellipsis';
          if (lbl.parentNode) lbl.parentNode.title = lbl.textContent || '';
        }
      }
    }

    return true;
  },

  // ---------- 12. Cutscenes CryMovie + Domain G-H Social & Endgame PAK Dialogs ----------
  handleCutsceneFrame(csState = null, scene = null) {
    if (typeof document === 'undefined') return null;
    if (!csState || (!csState.playing && csState.finished)) {
      this.dismissCutsceneOverlay();
      return null;
    }
    if (!this._cutsceneOverlay) {
      const ov = document.createElement('div');
      ov.id = 'webport-cutscene-overlay';
      ov.className = 'webport-cutscene-overlay';
      const topBar = document.createElement('div');
      topBar.className = 'webport-cutscene-bar';
      const skipBtn = document.createElement('button');
      skipBtn.type = 'button';
      skipBtn.className = 'cry-pak-mini-btn cry-ui-mini-btn';
      skipBtn.textContent = 'Pular Cutscene [ESC]';
      skipBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        (scene || this.scene)?.stopCryMovieCutscene?.(true);
      });
      topBar.appendChild(skipBtn);
      const midVeil = document.createElement('div');
      midVeil.style.cssText = 'position:fixed;inset:0;background:#000;pointer-events:none;opacity:0;z-index:-1;';
      const subEl = document.createElement('div');
      subEl.className = 'webport-cutscene-subtitle';
      const botBar = document.createElement('div');
      botBar.className = 'webport-cutscene-bar';
      ov.appendChild(topBar);
      ov.appendChild(midVeil);
      ov.appendChild(subEl);
      ov.appendChild(botBar);
      document.body.appendChild(ov);
      this._cutsceneOverlay = { ov, topBar, botBar, subEl, midVeil, skipBtn, videoEl: null };
    }
    const { topBar, botBar, subEl, midVeil, skipBtn } = this._cutsceneOverlay;
    topBar.style.display = csState.letterbox !== false ? 'flex' : 'none';
    botBar.style.display = csState.letterbox !== false ? 'flex' : 'none';
    skipBtn.style.display = csState.canSkip === false ? 'none' : 'inline-block';
    midVeil.style.opacity = String(Math.max(0, Math.min(1, Number(csState.fadeAlpha || 0))));
    subEl.textContent = csState.subtitleText || '';

    if (csState.isMovie && csState.movieFile && !this._cutsceneOverlay.videoEl) {
      const vid = document.createElement('video');
      vid.className = 'webport-cutscene-video';
      vid.src = `/api/byoc/video?path=${encodeURIComponent(csState.movieFile)}`;
      vid.autoplay = true;
      vid.playsInline = true;
      vid.onended = () => (scene || this.scene)?.stopCryMovieCutscene?.(true);
      vid.onerror = () => (scene || this.scene)?.stopCryMovieCutscene?.(true);
      document.body.appendChild(vid);
      this._cutsceneOverlay.videoEl = vid;
    }
    return this._cutsceneOverlay.ov;
  },

  dismissCutsceneOverlay() {
    if (this._cutsceneOverlay) {
      try {
        if (this._cutsceneOverlay.videoEl) {
          this._cutsceneOverlay.videoEl.pause?.();
          this._cutsceneOverlay.videoEl.parentNode?.removeChild(this._cutsceneOverlay.videoEl);
        }
        this._cutsceneOverlay.ov?.parentNode?.removeChild(this._cutsceneOverlay.ov);
      } catch { }
      this._cutsceneOverlay = null;
    }
  }

};
