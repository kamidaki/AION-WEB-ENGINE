// frontend/js/ui/hud/InWorldHotkeyController.js
// In-world keyboard shortcuts (I/P/K/J/M/N/G/V/O/Y/ESC/Tab/1-0), quickbar refresh, cooldown tick & target cycling.

import { formatAionCooldownText } from './DesktopHudReflowHelper.js';

export const inWorldHotkeyMethods = {
  _bindInWorldHotkeys() {
    if (this._combatHotkeysBound || typeof window === 'undefined') return;
    this._combatHotkeysBound = true;
    const codeToSlot = new Map([
      ['Digit1', 0], ['Digit2', 1], ['Digit3', 2], ['Digit4', 3],
      ['Digit5', 4], ['Digit6', 5], ['Digit7', 6], ['Digit8', 7],
      ['Digit9', 8], ['Digit0', 9], ['Minus', 10], ['Equal', 11]
    ]);
    this._onWindowKeyDown = (e) => {
      const tag = String(e.target?.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;

      if (this._currentScreenMode !== 'in_world') {
        if (e.code === 'Escape' && ((this._gameplayWindows && this._gameplayWindows.size > 0) || this._activeModalEl)) {
          e.preventDefault();
          this.closeAllGameplayWindows();
        }
        return;
      }

      if (e.code === 'Escape') {
        if (window.aionApp?.isAnyModalOpen?.() || window.app?.isAnyModalOpen?.()) {
          return;
        }
        if (this.scene?.activeCutscene?.canSkip) {
          e.preventDefault();
          this.scene.stopCryMovieCutscene(true);
          return;
        }
        const hadOpen = Boolean(
          (this._gameplayWindows && this._gameplayWindows.size > 0)
          || this._partyPanelEl
          || this._mapRadar?.isFullMapOpen
          || this._mapRadar?.isTransparentMapOpen
          || this._questionModalEl
          || this._activeModalEl
          || (typeof document !== 'undefined' && document.getElementById('cry-ui-revive-backdrop'))
        );
        if (hadOpen) {
          this.closeAllGameplayWindows();
        } else {
          this.toggleSystemMenuWindow();
        }
        return;
      }

      if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        const chatPerm = this.hudConditions?.evaluateChatInput({ protocol: this.protocol, scene: this.scene });
        if (!chatPerm || chatPerm.state === 'VISIBLE_ENABLED') {
          const inp = this._hudWidgets?.chatInput || (typeof document !== 'undefined' ? document.getElementById('cry-ui-chat-input') : null);
          if (inp) {
            e.preventDefault();
            this._hudWidgets?.chatWrap?.classList?.add?.('chat-typing');
            inp.focus();
            return;
          }
        }
      }

      const slotIdx = codeToSlot.get(e.code);
      if (slotIdx !== undefined) {
        const barIdx = e.ctrlKey ? 2 : (e.altKey ? 1 : 0);
        if (barIdx > 0) e.preventDefault();
        this.triggerQuickbarSlot(barIdx, slotIdx);
        return;
      }

      // Never intercept browser Ctrl/Alt/Meta shortcuts (Ctrl+P, Ctrl+L, Ctrl+N, Ctrl+V, Ctrl+F, etc.)
      if (e.ctrlKey || e.altKey || e.metaKey) return;

      if (e.code === 'F1') {
        e.preventDefault();
        const selfId = Number(this.protocol?.selectedChar?.objectId || this.scene?.localPlayerObjectId || 0);
        if (selfId > 0) this.protocol?.sendTargetSelect?.(selfId, false);
        return;
      }
      if (e.code === 'Tab') {
        e.preventDefault();
        this.onNextTargetRequested?.();
        return;
      }
      if (e.code === 'KeyI' || e.code === 'KeyB') {
        e.preventDefault();
        this.toggleInventoryWindow();
        return;
      }
      if (e.code === 'KeyP') {
        e.preventDefault();
        this.toggleProfileWindow();
        return;
      }
      if (e.code === 'KeyK') {
        e.preventDefault();
        this.toggleSkillbookWindow();
        return;
      }
      if (e.code === 'KeyJ') {
        e.preventDefault();
        this.toggleQuestWindow();
        return;
      }
      if (e.code === 'KeyM') {
        e.preventDefault();
        this.toggleWorldMapWindow();
        return;
      }
      if (e.code === 'KeyN') {
        e.preventDefault();
        this.toggleTransparentMapWindow();
        return;
      }
      // Shift+G (Search Legion) MUST precede plain G (Legion)
      if (e.shiftKey && e.code === 'KeyG') {
        e.preventDefault();
        this.toggleSearchLegionWindow();
        return;
      }
      if (e.code === 'KeyG') {
        e.preventDefault();
        this.toggleLegionWindow();
        return;
      }
      if (e.code === 'KeyL') {
        e.preventDefault();
        this.toggleAllianceWindow();
        return;
      }
      if (e.code === 'Semicolon') {
        e.preventDefault();
        this.togglePartyWindow();
        return;
      }
      // Shift+V (Find Group / LFG) MUST precede plain V (Friends/Who)
      if (e.shiftKey && e.code === 'KeyV') {
        e.preventDefault();
        this.toggleLfgWindow();
        return;
      }
      if (e.code === 'KeyV') {
        e.preventDefault();
        this.toggleFriendsWindow();
        return;
      }
      if (e.code === 'KeyO') {
        e.preventDefault();
        this.toggleSystemMenuWindow();
        return;
      }
      if (e.code === 'KeyU') {
        e.preventDefault();
        this.toggleMacroWindow();
        return;
      }
      if (e.code === 'KeyF') {
        const tgtId = Number(this.protocol?.selectedTarget?.objectId || this.scene?.selectedTargetObjectId || 0);
        if (tgtId > 0) {
          e.preventDefault();
          this._interactWithTarget(this.protocol?.selectedTarget || { objectId: tgtId });
        }
        return;
      }
      if ((e.code === 'KeyQ' || e.code === 'BracketRight') && this._activeChainProcs?.length > 0) {
        e.preventDefault();
        this.triggerChainProc(0);
      }
    };
    window.addEventListener('keydown', this._onWindowKeyDown);
  },

  _refreshQuickbarSlots() {
    this._initQuickbarsState();
    if (!this._combatHud?.slotEls) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const tgt = this.protocol?.selectedTarget;
    let targetDist = NaN;
    if (tgt && this.scene?.charPos) {
      targetDist = Math.hypot((Number(tgt.x) || 0) - this.scene.charPos[0], -(Number(tgt.y) || 0) - this.scene.charPos[2]);
    }
    const chainSkillIds = new Set((this._activeChainProcs || []).map((c) => Number(c.skillId)));

    for (let bi = 0; bi < 3; bi++) {
      for (let si = 0; si < 12; si++) {
        const ui = this._combatHud.slotEls[bi]?.[si];
        if (!ui) continue;
        const entry = this._quickbars[bi][si];
        if (!entry) {
          ui.lbl.textContent = '';
          ui.lbl.style.display = 'none';
          if (ui.iconEl) {
            ui.iconEl.style.backgroundImage = '';
            ui.iconEl.dataset.loadedIcon = '';
          }
          if (ui.lvBadge) ui.lvBadge.style.display = 'none';
          ui.cd.style.display = 'none';
          ui.btn.classList?.remove?.('active-proc', 'out-of-range', 'has-icon');
          continue;
        }
        ui.btn.title = entry.label || '';
        const wantedIcon = entry.iconName || (entry.type === 'attack' ? 'icon_action_combatmode' : '');
        if (ui.iconEl && wantedIcon && ui.iconEl.dataset.loadedIcon !== wantedIcon && typeof this.resolveIconDataUrlAsync === 'function') {
          ui.iconEl.dataset.loadedIcon = wantedIcon;
          this.resolveIconDataUrlAsync(wantedIcon).then((url) => {
            if (url && ui.iconEl.dataset.loadedIcon === wantedIcon) {
              ui.iconEl.style.backgroundImage = `url("${url}")`;
              ui.iconEl.style.backgroundSize = '100% 100%';
              ui.btn.classList?.add?.('has-icon');
              ui.lbl.style.display = 'none';
            }
          }).catch(() => {});
        }
        const hasIcon = ui.btn.classList?.contains?.('has-icon');
        ui.lbl.textContent = hasIcon ? '' : (entry.shortLabel || entry.label || `#${entry.skillId}`);
        ui.lbl.style.display = hasIcon ? 'none' : '';
        if (ui.lvBadge) {
          if (entry.level > 0 && entry.type === 'skill') {
            ui.lvBadge.textContent = `Lv${entry.level}`;
            ui.lvBadge.style.display = '';
          } else {
            ui.lvBadge.style.display = 'none';
          }
        }
        const outRange = Number.isFinite(targetDist) && Number(entry.range) > 0 && targetDist > Number(entry.range);
        ui.btn.classList?.toggle?.('out-of-range', outRange);
        ui.btn.classList?.toggle?.('active-proc', entry.skillId > 0 && chainSkillIds.has(Number(entry.skillId)));

        const cdInfo = entry.skillId ? this._skillCooldowns?.get(Number(entry.skillId)) : null;
        if (cdInfo && cdInfo.endMs > now) {
          const remMs = cdInfo.endMs - now;
          const totalMs = Math.max(1000, cdInfo.totalMs || 5000);
          const pct = Math.min(100, Math.max(0, (remMs / totalMs) * 100));
          const deg = Math.round((pct / 100) * 360);
          ui.cd.style.display = 'flex';
          ui.cd.style.background = `conic-gradient(rgba(4, 8, 16, 0.78) ${deg}deg, rgba(4, 8, 16, 0.08) ${deg}deg)`;
          ui.cd.textContent = formatAionCooldownText(remMs);
          ui.btn.dataset.onCooldown = '1';
        } else {
          if (ui.btn.dataset.onCooldown === '1') {
            ui.btn.dataset.onCooldown = '';
            this.xmlUi?.triggerUiEffect?.('cooldownReady', ui.btn);
          }
          ui.cd.style.display = 'none';
        }
      }
    }
    this._mobileHud?.syncQuickbar?.();
  },

  _tickCombatHud() {
    if (this._currentScreenMode !== 'in_world') return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this._refreshQuickbarSlots();
    if (this._mapRadar && (this._mapRadar.radarCanvas || this._mapRadar.isFullMapOpen || this._mapRadar.isTransparentMapOpen)) {
      const worldId = Number(this._lastScreenArgs?.spawnEv?.worldId || this.protocol?.selectedChar?.mapId || this._mapRadar.currentWorldId || 0);
      const ents = this.scene?._lastRemoteEntities || this.wasm?.getWorldEntities?.()?.entities || [];
      const flyState = this.refreshFlyGaugeHud?.() || this.hudConditions?.evaluateFlyGauge({
        protocol: this.protocol,
        scene: this.scene,
        wasm: this.wasm,
        worldId
      }) || null;
      this._mapRadar.renderRadarFrame({
        worldId,
        playerPos: this.scene?.charPos || [0, 0, 0],
        playerYawDeg: this.scene?.charYawDeg ?? this.scene?.azimuth ?? 0,
        entities: ents,
        nearbyQuests: this.protocol?.nearbyQuests,
        activeQuests: this.protocol?.activeQuests,
        flyState
      });
      if (this._mobileHud && this.scene?.charPos) {
        this._mobileHud.syncMinimap(
          this._mapRadar.currentZoneName || this._currentZoneInfo?.zoneName || '',
          this.scene.charPos[0],
          -this.scene.charPos[2],
          this._mapRadar.radarCanvas || null,
          this.scene.charPos[1],
          flyState
        );
      }
    }

    if (this._activeChainProcs?.length > 0 && this._chainProcExpiresAt > 0 && now >= this._chainProcExpiresAt) {
      this.clearChainSkillProc();
    }

    if (this._activeCastState && this._combatHud?.castWrap) {
      const elapsed = Math.max(0, now - this._activeCastState.startMs);
      const dur = Math.max(1, this._activeCastState.durationMs);
      const frac = Math.min(1, elapsed / dur);
      if (this._combatHud.castGaugeEl) {
        this.setGaugeValue(this._combatHud.castGaugeEl, frac, `${Math.max(0, (dur - elapsed) / 1000).toFixed(1)}s`);
      } else if (this._combatHud.castFillEl) {
        this._combatHud.castFillEl.style.width = `${Math.round(frac * 100)}%`;
      }
      if (this._combatHud.castTimeEl) this._combatHud.castTimeEl.textContent = `${Math.max(0, (dur - elapsed) / 1000).toFixed(1)}s`;
      if (frac >= 1) {
        this._combatHud.castWrap.style.display = 'none';
        this._activeCastState = null;
        this._mobileHud?.syncCastBar?.(null);
      } else {
        this._mobileHud?.syncCastBar?.(this._activeCastState, this._activeCastState.name || '');
      }
    }
    if (this._hudWidgets?.targetDistEl && this.protocol?.selectedTarget && this.scene?.charPos) {
      const tgt = this.protocol.selectedTarget;
      const tid = Number(tgt.objectId || 0);
      const selfId = Number(this.protocol?.selectedChar?.objectId || this.scene?.localPlayerObjectId || 0);
      let dist = 0;
      if (!selfId || tid !== selfId) {
        const snap = tid ? this.scene?._remoteSnapshotState?.get(tid) : null;
        const tx = snap ? snap.wx : (Number(tgt.x) || 0);
        const tz = snap ? snap.wz : -(Number(tgt.y) || 0);
        dist = Math.hypot(tx - this.scene.charPos[0], tz - this.scene.charPos[2]);
      }
      this._hudWidgets.targetDistEl.textContent = `${dist.toFixed(1)}m`;
    }
    if (this._hudWidgets?.hudPortraitCanvas && (Math.floor(now / 500) !== this._lastPortraitTick)) {
      this._lastPortraitTick = Math.floor(now / 500);
      this.scene?.captureCharacterPortraitTo2D?.(this._hudWidgets.hudPortraitCanvas);
    }
  },


  selectNextTarget() {
    if (!this.protocol || !this.scene) return 0;
    const localId = Number(this.scene.localPlayerObjectId || this.protocol.selectedChar?.objectId || 0);
    const px = this.scene.charPos?.[0] || 0;
    const py = this.scene.charPos?.[1] || 0;
    const pz = this.scene.charPos?.[2] || 0;
    const candidates = [];

    if (this.scene._remoteSnapshotState && this.scene._remoteSnapshotState.size > 0) {
      for (const [objId, st] of this.scene._remoteSnapshotState.entries()) {
        if (!objId || objId === localId) continue;
        const dSq = (st.wx - px) ** 2 + (st.wy - py) ** 2 + (st.wz - pz) ** 2;
        candidates.push({ objectId: objId, dSq });
      }
    } else if (this.wasm?.getWorldEntities) {
      const rawEnts = this.wasm.getWorldEntities();
      const entList = Array.isArray(rawEnts) ? rawEnts : (rawEnts?.entities || []);
      for (const ent of entList) {
        const objId = Number(ent?.objectId || ent?.entityId || 0);
        if (!objId || objId === localId) continue;
        const wx = Number(ent.x) || 0;
        const wz = -(Number(ent.y) || 0);
        const wy = Number(ent.z) || py;
        const dSq = (wx - px) ** 2 + (wy - py) ** 2 + (wz - pz) ** 2;
        candidates.push({ objectId: objId, dSq });
      }
    }
    if (candidates.length === 0) return 0;
    candidates.sort((a, b) => a.dSq - b.dSq || a.objectId - b.objectId);
    const curId = Number(this.protocol.selectedTarget?.objectId || this.scene.selectedTargetObjectId || 0);
    const curIdx = candidates.findIndex((c) => c.objectId === curId);
    const nextId = candidates[(curIdx + 1) % candidates.length].objectId;
    this.protocol.sendTargetSelect?.(nextId, false);
    return nextId;
  },

  triggerQuickbarSlot(barIdx = 0, slotIdx = 0) {
    this._initQuickbarsState();
    const entry = this._quickbars[barIdx]?.[slotIdx];
    if (!entry) return false;
    const tgtId = Number(this.protocol?.selectedTarget?.objectId || this.scene?.selectedTargetObjectId || 0);
    if (entry.type === 'attack') {
      if (!tgtId) return false;
      this.protocol?.sendAttack?.(tgtId);
      return true;
    }
    const cd = this._skillCooldowns?.get(Number(entry.skillId));
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (cd && cd.endMs > now) return false;

    if (entry.targetType === 1 && this.scene?.charPos) {
      this.protocol?.sendCastSpell?.({
        spellId: entry.skillId,
        level: entry.level || 1,
        targetType: 1,
        x: this.scene.charPos[0],
        y: -this.scene.charPos[2],
        z: this.scene.charPos[1]
      });
    } else {
      const selfId = Number(this.protocol?.selectedChar?.objectId || this.scene?.localPlayerObjectId || 0);
      const isSelfSpell = /^me$/i.test(String(entry.firstTarget || ''))
        || (!tgtId && /heal|buff/i.test(String(entry.subType || '')));
      this.protocol?.sendCastSpell?.({
        spellId: entry.skillId,
        level: entry.level || 1,
        targetType: 0,
        targetObjectId: isSelfSpell ? selfId : (tgtId || selfId)
      });
    }
    return true;
  }

};
