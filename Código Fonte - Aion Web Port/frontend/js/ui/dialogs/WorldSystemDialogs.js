// frontend/js/ui/dialogs/WorldSystemDialogs.js
// Authentic PAK XML windows for World Map, Transparent AlphaMap, System Menu, Options & Cutscene overlay.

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

    const rec = this._createPakDialogWindow(
      'cry-ui-worldmap-modal',
      'worldMapDialog',
      'ui/game/v3_map_dialog.xml',
      this._cleanDisplayText(this.tr('STR_NEW_MAP_DIALOG')) || `Mapa - ${zoneName}`,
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

    // Prevent collapsible sub-filter checkboxes in v3_map_dialog's left panel from stacking onto parent rows
    if (rec.isPakXml && typeof rec.el.querySelectorAll === 'function') {
      const seenY = [];
      for (const cb of rec.el.querySelectorAll('.cry-pak-checkbox')) {
        const left = parseFloat(cb.style.left) || 0;
        const top = parseFloat(cb.style.top) || 0;
        if (left >= 360) continue;
        const collides = seenY.some((sy) => Math.abs(sy - top) < 16);
        if (collides) {
          cb.style.display = 'none';
        } else {
          seenY.push(top);
        }
      }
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
    const rec = this._createPakDialogWindow(
      'cry-ui-system-menu-window',
      'systemMenuDialog',
      'ui/game/system_menu_dialog.xml',
      this._cleanDisplayText(this.tr('STR_DLG_START_SHORT_CUTS_MENU_ALL')) || 'Menu do Jogo',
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
          else if (nm === 'cha_motion') runAndClose(() => this.toggleSkillbookWindow('social'));
          else if (nm === 'menu_mission') runAndClose(() => this.toggleQuestWindow());
          else if (nm === 'menu_map') runAndClose(() => this.toggleWorldMapWindow());
          else if (nm === 'menu_personal_shop' || nm === 'menu_exchange') runAndClose(() => this.toggleBrokerWindow());
          else if (nm === 'menu_party' || nm === 'menu_indun') runAndClose(() => this.toggleLfgWindow());
          else if (nm === 'menu_friend') runAndClose(() => this.toggleFriendsWindow());
          else if (nm === 'menu_region') runAndClose(() => this.toggleLegionWindow());
          else if (nm === 'menu_region_search') runAndClose(() => this.toggleSearchLegionWindow());
          else if (nm === 'menu_force' || nm === 'menu_force_union') runAndClose(() => this.toggleAllianceWindow());
          else if (nm === 'menu_macro') runAndClose(() => this.toggleMacroWindow());
          else if (nm === 'menu_setting') runAndClose(() => this.toggleOptionsWindow({ lobby: false }));
          else if (nm === 'menu_cha_select') {
            this.closeAllGameplayWindows();
            this.renderCharSelectScreen(this.protocol?.characters || []);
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

    const rec = this._createPakDialogWindow(
      'cry-ui-options-window',
      screenKey,
      xmlPath,
      this._cleanDisplayText(this.tr('STR_GLOBAL_OPTION_DIALOG')) || 'Opcoes',
      {
        fallbackWidth: 600,
        fallbackHeight: isLobby ? 612 : 700,
        skipNames: new Set(['con_detail_low']),
        onButtonClick: (item) => {
          if (item.name === 'apply') {
            applyPending();
          } else if (item.name === 'ok') {
            applyPending();
            this.closeGameplayWindow('cry-ui-options-window');
          } else if (item.name === 'cancel') {
            this.closeGameplayWindow('cry-ui-options-window');
          } else if (item.name === 'default') {
            Object.assign(pending, { graphics: 'HIGH', renderer: 'AUTO', renderScale: 1.0, fogEnabled: true, masterVolume: 0.85, musicVolume: 0.5, sfxVolume: 0.85 });
            applyPending();
          } else if (item.name === 'cb_weather' || item.name === 'mrt_cb_weatherlayer') {
            pending.fogEnabled = Boolean(item.checked);
          } else if (item.name === 'cb_mute_master') {
            pending.masterVolume = item.checked ? 0.0 : 0.85;
          } else if (item.name === 'cb_mute_bg') {
            pending.musicVolume = item.checked ? 0.0 : 0.5;
          }
        },
        onAsyncHydrated: () => this.toggleOptionsWindow({ lobby: isLobby, forceOpen: true })
      }
    );
    if (!rec) return false;

    const engSel = rec.widgets.get('cb_engine_select');
    if (engSel && engSel.tagName === 'SELECT') {
      engSel.innerHTML = '';
      const activeType = this.scene?.backend?.type || 'WebGPU';
      for (const [val, lbl] of [['WebGPU', 'Motor Alta Qualidade (WebGPU)'], ['WebGL 2', 'Motor Padrao (WebGL 2)'], ['AUTO', 'Automatico']]) {
        const opt = document.createElement('option');
        opt.value = val;
        opt.textContent = lbl;
        if (val === activeType) opt.selected = true;
        engSel.appendChild(opt);
      }
      engSel.addEventListener('change', () => { pending.renderer = engSel.value; });
    }

    const qualSlider = rec.widgets.get('slide_overallquality');
    if (qualSlider) {
      qualSlider.min = '0';
      qualSlider.max = '3';
      const presets = ['LOW', 'MEDIUM', 'HIGH', 'ULTRA'];
      qualSlider.value = '2';
      qualSlider.addEventListener('input', () => {
        pending.graphics = presets[Math.max(0, Math.min(3, Number(qualSlider.value) || 2))];
      });
    }

    const brightSlider = rec.widgets.get('slide_brightness');
    if (brightSlider) {
      brightSlider.min = '50';
      brightSlider.max = '150';
      brightSlider.value = '100';
      brightSlider.addEventListener('input', () => {
        pending.renderScale = Math.max(0.5, Math.min(1.5, Number(brightSlider.value) / 100));
      });
    }

    const bindVol = (widgetName, field) => {
      const sl = rec.widgets.get(widgetName);
      if (!sl) return;
      sl.min = '0';
      sl.max = '100';
      sl.value = '80';
      sl.addEventListener('input', () => {
        pending[field] = Math.max(0, Math.min(1, Number(sl.value) / 100));
      });
    };
    bindVol('slide_sound_master', 'masterVolume');
    bindVol('slide_sound_bg', 'musicVolume');
    bindVol('slide_sound_fx', 'sfxVolume');

    const winModeSel = rec.widgets.get('cb_window_mode');
    if (winModeSel && winModeSel.tagName === 'SELECT') {
      winModeSel.addEventListener('change', () => {
        if (winModeSel.value === '1' && typeof window !== 'undefined' && window.aionApp && !window.aionApp.isFullscreen()) {
          window.aionApp.toggleFullscreen();
        } else if (winModeSel.value === '0' && typeof window !== 'undefined' && window.aionApp?.isFullscreen?.()) {
          window.aionApp.toggleFullscreen();
        }
      });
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
