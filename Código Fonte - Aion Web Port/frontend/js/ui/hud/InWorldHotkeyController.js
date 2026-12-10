// frontend/js/ui/hud/InWorldHotkeyController.js
// In-world keyboard shortcuts (I/P/K/J/M/N/G/V/O/Y/ESC/Tab/1-0), quickbar refresh, cooldown tick & target cycling.

import { formatAionCooldownText } from './DesktopHudReflowHelper.js';
import { tickChainSkillCountdown, dismissGatherGaugeUi } from './GatherAndChainHudHelper.js';
import { executeMacroScript, cancelActiveMacro } from '../dialogs/MacroEngineHelper.js';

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
      const isTextTyping = tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable;
      if (isTextTyping && e.code !== 'Escape') return;
      if (tag === 'SELECT' && e.code !== 'Escape') return;

      if (this._currentScreenMode !== 'in_world') {
        if (e.code === 'Escape' && ((this._gameplayWindows && this._gameplayWindows.size > 0) || this._activeModalEl)) {
          e.preventDefault();
          this.closeAllGameplayWindows();
        }
        return;
      }

      if (e.code === 'Escape') {
        if (tag === 'SELECT') {
          try { e.target.blur(); } catch { }
        }
        if (window.aionApp?.isAnyModalOpen?.() || window.app?.isAnyModalOpen?.()) {
          return;
        }
        if (this.scene?.activeCutscene?.canSkip) {
          e.preventDefault();
          this.scene.stopCryMovieCutscene(true);
          return;
        }
        if (this.protocol?.activeGather || this._gatherBarEl) {
          e.preventDefault();
          this.protocol?.sendGather?.(-1);
          dismissGatherGaugeUi(this);
          return;
        }
        if (cancelActiveMacro(this)) {
          e.preventDefault();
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
          e.preventDefault();
          this.closeAllGameplayWindows();
        } else if (this._autoAttackTargetId > 0 || Number(this.protocol?.selectedTarget?.objectId || this.scene?.selectedTargetObjectId || 0) > 0) {
          e.preventDefault();
          this.stopAutoAttack?.('escape');
          this.scene?.clearPendingCombatIntent?.();
          this.protocol?.sendTargetSelect?.(0, false);
          this.updateTargetFrame?.(null);
          this.scene?.setSelectedTargetDecal?.(null);
        } else {
          e.preventDefault();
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
            this._hudWidgets?.chatInputDialogEl?.classList?.add?.('chat-typing');
            inp.focus();
            return;
          }
        }
      }

      if (e.metaKey) return;
      const slotIdx = codeToSlot.get(e.code);
      if (slotIdx !== undefined) {
        if (e.shiftKey && !e.ctrlKey && !e.altKey) {
          if (slotIdx >= 0 && slotIdx <= 3) {
            e.preventDefault();
            this.setQuickbarPage?.(slotIdx + 1);
          }
          return;
        }
        const barIdx = e.ctrlKey ? 2 : (e.altKey ? 1 : 0);
        if (barIdx > 0) e.preventDefault();
        this.triggerQuickbarSlot(barIdx, slotIdx);
        return;
      }

      // Never intercept browser Ctrl/Alt/Meta shortcuts (Ctrl+P, Ctrl+L, Ctrl+N, Ctrl+V, Ctrl+F, etc.)
      if (e.ctrlKey || e.altKey || e.metaKey) return;

      // Exact ui/keymaps.xml Shift+ combinations (must precede plain single-key routes)
      if (e.shiftKey) {
        if (e.code === 'KeyR' || String(e.key || '').toUpperCase() === 'R') { e.preventDefault(); this.toggleAionLookShopWindow?.(); return; }
        if (e.code === 'KeyP' || String(e.key || '').toUpperCase() === 'P') { e.preventDefault(); this.toggleDaevaPassWindow?.(); return; }
        if (e.code === 'KeyL') { e.preventDefault(); this.toggleAllianceWindow?.(); return; }
        if (e.code === 'KeyM') { e.preventDefault(); this.toggleMacroWindow?.(); return; }
        if (e.code === 'KeyG') { e.preventDefault(); this.toggleSearchLegionWindow?.(); return; }
        if (e.code === 'KeyV') { e.preventDefault(); this.toggleLfgWindow?.(); return; }
        if (e.code === 'KeyC') {
          e.preventDefault();
          this._triggerNearestOrTargetLoot();
          return;
        }
        if (e.code === 'KeyZ') {
          e.preventDefault();
          this._combatStanceActive = !this._combatStanceActive;
          if (this.scene) this.scene._combatStanceUntilMs = this._combatStanceActive ? (performance.now() + 60000) : 0;
          this.protocol?.sendEmotion?.(this._combatStanceActive ? 6 : 7, 0);
          return;
        }
        if (e.code === 'F12') {
          e.preventDefault();
          if (this.scene) this.scene.hideOtherPlayers = !this.scene.hideOtherPlayers;
          return;
        }
        if (/^(?:Key|Digit)/.test(e.code)) return;
      }
      if ((e.code === 'Slash' || e.code === 'IntlRo' || e.key === '/') && !e.shiftKey) {
        const chatPerm = this.hudConditions?.evaluateChatInput?.({ protocol: this.protocol, scene: this.scene });
        const inp = (!chatPerm || chatPerm.state === 'VISIBLE_ENABLED') ? (this._hudWidgets?.chatInput || (typeof document !== 'undefined' ? document.getElementById('cry-ui-chat-input') : null)) : null;
        if (inp) {
          e.preventDefault();
          this._hudWidgets?.chatWrap?.classList?.add?.('chat-typing');
          (this._hudWidgets?.chatInputDialogEl || this._chatInputDialogEl)?.classList?.add?.('chat-typing');
          inp.value = '/';
          inp.focus();
          return;
        }
      }
      if (e.code === 'KeyT') {
        const chatPerm = this.hudConditions?.evaluateChatInput?.({ protocol: this.protocol, scene: this.scene });
        const inp = (!chatPerm || chatPerm.state === 'VISIBLE_ENABLED') ? (this._hudWidgets?.chatInput || (typeof document !== 'undefined' ? document.getElementById('cry-ui-chat-input') : null)) : null;
        if (inp) {
          e.preventDefault();
          this._hudWidgets?.chatWrap?.classList?.add?.('chat-typing');
          (this._hudWidgets?.chatInputDialogEl || this._chatInputDialogEl)?.classList?.add?.('chat-typing');
          inp.value = '/w ';
          inp.focus();
          return;
        }
      }
      if (e.code === 'F1') {
        e.preventDefault();
        const selfId = Number(this.protocol?.selectedChar?.objectId || this.scene?.localPlayerObjectId || 0);
        if (selfId > 0) this.protocol?.sendTargetSelect?.(selfId, false);
        return;
      }
      if (/^F[2-6]$/.test(e.code)) {
        e.preventDefault();
        const idx = Number(e.code.slice(1)) - 2;
        const member = (this.protocol?.partyMembers || [])[idx];
        if (member?.objectId) this.protocol?.sendTargetSelect?.(member.objectId, false);
        return;
      }
      if (e.code === 'Backquote') {
        e.preventDefault();
        const totId = Number(this.protocol?.selectedTarget?.targetObjectId || 0);
        if (totId > 0) this.protocol?.sendTargetSelect?.(totId, false);
        return;
      }
      if (e.code === 'Tab' || e.code === 'F8') {
        e.preventDefault();
        this.onNextTargetRequested?.();
        return;
      }
      if (e.code === 'KeyC') { e.preventDefault(); this.triggerQuickbarSlot(0, 0); return; }
      if (e.code === 'KeyX') {
        e.preventDefault();
        const wantCombat = !this._combatStanceActive;
        // Official Aion Classic 5.0 EmotionType: ATTACKMODE_IN_STANDING = 38, NEUTRALMODE_IN_STANDING = 39
        this.protocol?.sendEmotion?.(wantCombat ? 38 : 39, 0);
        return;
      }
      if (e.code === 'Comma' && !e.shiftKey) {
        e.preventDefault();
        this._toggleRestStance();
        return;
      }
      if (e.code === 'Period' && !e.shiftKey) {
        e.preventDefault();
        if (this.scene) this.scene._walkMode = !this.scene._walkMode;
        return;
      }
      if (e.code === 'NumLock') {
        e.preventDefault();
        if (this.scene) this.scene.autoRun = !this.scene.autoRun;
        return;
      }
      if (e.code === 'PageUp') {
        e.preventDefault();
        const evalFly = this.hudConditions?.evaluateFlyGauge?.({
          protocol: this.protocol, scene: this.scene, wasm: this.wasm, worldId: this._currentZoneInfo?.worldId || 0
        });
        if (!evalFly || evalFly.state === 'VISIBLE_ENABLED') {
          this.scene?.toggleFlightMode?.(true);
          this.refreshFlyGaugeHud?.();
        } else {
          const isPtNow = /^(bra|pt(-br)?)$/i.test(this.wasm?.clientConfig?.activeLanguage || 'bra');
          this.appendChatMessage?.({
            message: evalFly.reason === 'REQUIRES_DAEVA_LV10'
              ? (isPtNow ? 'Voo disponível após Ascensão Daeva (Nível 10).' : 'Flight requires Daeva Ascension (Level 10).')
              : (isPtNow ? 'Não é possível voar nesta área.' : 'You cannot fly in this area.')
          });
        }
        return;
      }
      if (e.code === 'PageDown') {
        e.preventDefault();
        if (this.scene?._flyMode === 2) this.scene.stopGlide(true);
        else if (this.scene?._flyMode === 1) this.scene.toggleFlightMode(false);
        this.refreshFlyGaugeHud?.();
        return;
      }
      if (e.code === 'F12') {
        e.preventDefault();
        if (this.rootEl) this.rootEl.style.visibility = this.rootEl.style.visibility === 'hidden' ? '' : 'hidden';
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
      if (e.code === 'Semicolon' || e.key === ';') {
        e.preventDefault();
        this.togglePartyWindow();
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
          this.interactWithWorldEntity({ entity: this.protocol?.selectedTarget || { objectId: tgtId } });
        } else if (this._findNearestLootableCorpse?.(6.5)) {
          e.preventDefault();
          this._triggerNearestOrTargetLoot();
        }
        return;
      }
      if ((e.code === 'KeyQ' || e.code === 'BracketRight') && this._activeChainProcs?.length > 0) {
        e.preventDefault();
        this.triggerChainProc(0);
      }
    };
    window.addEventListener('keydown', this._onWindowKeyDown, { capture: true });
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
      const bankIdx = this._resolveQuickbarBankIndex ? this._resolveQuickbarBankIndex(bi) : bi;
      const bankRow = this._quickbars[bankIdx] || this._quickbars[bi];
      for (let si = 0; si < 12; si++) {
        const ui = this._combatHud.slotEls[bi]?.[si];
        if (!ui) continue;
        const entry = bankRow?.[si];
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
        const wantedIcon = entry.iconName
          || (entry.type === 'attack' ? 'icon_action_combatmode' : (entry.type === 'loot' ? 'icon_action_get_item' : (entry.type === 'rest' ? 'icon_action_restmode' : '')));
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
    this._tickAutoAttack?.(now);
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

    if (this._activeChainProcs?.length > 0 && this._chainProcExpiresAt > 0) {
      if (now >= this._chainProcExpiresAt) this.clearChainSkillProc();
      else tickChainSkillCountdown(this, now);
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
      this._hudWidgets.targetDistEl.textContent = dist < 10 ? `${dist.toFixed(1)}m` : `${Math.round(dist)}m`;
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

    const remoteMetaById = new Map();
    const rawWasmWorld = this.wasm?.getWorldEntities?.();
    const wasmEntList = Array.isArray(rawWasmWorld) ? rawWasmWorld : (rawWasmWorld?.entities || []);
    for (const src of [this.scene.worldEntities, this.scene._lastRemoteEntities, wasmEntList]) {
      for (const re of (src || [])) {
        const rid = Number(re?.objectId || re?.entityId || 0);
        if (rid > 0) remoteMetaById.set(rid, re);
      }
    }
    const isHiddenControllerNpc = (objId, ent = null) => {
      const meta = ent || remoteMetaById.get(objId) || this.protocol?.knownEntities?.get?.(objId) || null;
      if (meta?.isInvisible || meta?.hidden || meta?.selectable === false || Number(meta?.creatureType) === 34) return true;
      const tplId = Number(meta?.npcId || meta?.templateId || 0);
      const tpl = (tplId > 0 && this.wasm?.lookupNpcById) ? this.wasm.lookupNpcById(tplId) : null;
      const rawNm = `${meta?.name || ''} ${meta?.templateName || ''} ${meta?.desc || ''} ${tpl?.name || ''} ${tpl?.desc || ''}`;
      return /(?:^|_)noshow(?:_|$)|(?:^|_)ctrl(?:_|$)|npc_noshow|questarea|sensoryarea|invis_?trigger|system_?ctrl/i.test(rawNm);
    };

    if (this.scene._remoteSnapshotState && this.scene._remoteSnapshotState.size > 0) {
      for (const [objId, st] of this.scene._remoteSnapshotState.entries()) {
        if (!objId || objId === localId || st?.isInvisible || isHiddenControllerNpc(objId)) continue;
        const dSq = (st.wx - px) ** 2 + (st.wy - py) ** 2 + (st.wz - pz) ** 2;
        candidates.push({ objectId: objId, dSq });
      }
    } else if (this.wasm?.getWorldEntities) {
      const rawEnts = this.wasm.getWorldEntities();
      const entList = Array.isArray(rawEnts) ? rawEnts : (rawEnts?.entities || []);
      for (const ent of entList) {
        const objId = Number(ent?.objectId || ent?.entityId || 0);
        if (!objId || objId === localId || isHiddenControllerNpc(objId, ent)) continue;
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

  _resolveTargetEntityAndDist(tgtId) {
    if (!tgtId) return { ent: null, dist: Infinity, st: null };
    const st = this.scene?._remoteSnapshotState?.get?.(tgtId) || null;
    const ent = (Number(this.protocol?.selectedTarget?.objectId || 0) === tgtId ? this.protocol.selectedTarget : null)
      || this.scene?._lastRemoteEntities?.find?.((e) => Number(e?.objectId) === tgtId)
      || null;
    if (!this.scene?.charPos) return { ent, dist: 0, st };
    const wx = st ? st.wx : (Number.isFinite(Number(ent?.x)) ? Number(ent.x) : NaN);
    const wz = st ? st.wz : (Number.isFinite(Number(ent?.y)) ? -Number(ent.y) : NaN);
    const dist = Number.isFinite(wx) && Number.isFinite(wz)
      ? Math.hypot(wx - this.scene.charPos[0], wz - this.scene.charPos[2])
      : 0;
    return { ent, dist, st, wx, wz };
  },

  _resolveEffectiveAttackRange(isFriendlyNpc = false) {
    if (isFriendlyNpc) return 4.2;
    const rawAtkRange = Number(this.protocol?.playerStats?.attackRange || 0);
    const clsId = Number(this.protocol?.selectedChar?.classId ?? this.scene?.selectedClassId ?? 0);
    const defaultRange = [5, 6, 7, 8, 17, 18, 19, 20, 21, 22].includes(clsId) ? 20.0 : 2.6;
    return rawAtkRange > 500 ? rawAtkRange / 1000 : (rawAtkRange > 0 ? Math.max(1.5, rawAtkRange) : defaultRange);
  },

  _isFriendlyInteractNpc(ent) {
    const cType = Number(ent?.creatureType);
    return Boolean(ent?.isNpc && !ent?.isHostile && (cType === 38 || cType === 54 || cType === 2));
  },

  stopAutoAttack() {
    this._autoAttackTargetId = 0;
    this._autoAttackNextAtMs = 0;
    this._outOfRangeStreak = 0;
    this._autoAttackRangeTighten = 0;
  },

  startAutoAttack(targetObjectId) {
    const tgtId = Number(targetObjectId || 0);
    const selfId = Number(this.protocol?.selectedChar?.objectId || this.scene?.localPlayerObjectId || 0);
    if (!tgtId || (selfId > 0 && tgtId === selfId)) {
      this.stopAutoAttack();
      return false;
    }
    this._autoAttackTargetId = tgtId;
    this._autoAttackNextAtMs = 0;
    this._outOfRangeStreak = 0;
    this._autoAttackRangeTighten = 0;
    this._tickAutoAttack(typeof performance !== 'undefined' ? performance.now() : Date.now(), true);
    return true;
  },

  handleAttackOutOfRange() {
    const tgtId = Number(this._autoAttackTargetId || 0);
    if (!tgtId) return false;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this._outOfRangeStreak = (this._outOfRangeStreak || 0) + 1;
    if (this._outOfRangeStreak >= 4) {
      this.scene?.clearPendingCombatIntent?.();
      this.stopAutoAttack();
      return false;
    }
    this._autoAttackRangeTighten = Math.min(1.1, (this._autoAttackRangeTighten || 0) + 0.45);
    this._autoAttackNextAtMs = Math.max(this._autoAttackNextAtMs || 0, now + 750);
    const { dist } = this._resolveTargetEntityAndDist(tgtId);
    const tightRange = Math.max(1.25, this._resolveEffectiveAttackRange(false) - this._autoAttackRangeTighten);
    if (Number.isFinite(dist) && dist > tightRange && typeof this.scene?.setPendingCombatIntent === 'function') {
      this.scene.setPendingCombatIntent({
        kind: 'attack',
        targetId: tgtId,
        range: tightRange,
        execute: () => {
          if (this._autoAttackTargetId !== tgtId) return;
          this._emitThrottledAttack(tgtId);
        }
      });
    }
    return true;
  },

  _emitThrottledAttack(tgtId, nowOverride = 0) {
    const now = Number(nowOverride) > 0 ? Number(nowOverride) : (typeof performance !== 'undefined' ? performance.now() : Date.now());
    if (this._lastAttackSentMs && (now - this._lastAttackSentMs) < 550) return false;
    this._lastAttackSentMs = now;
    if (!this._lastApproachSyncMs || (now - this._lastApproachSyncMs) >= 300) {
      this._lastApproachSyncMs = now;
      this.scene?._syncImmediateMoveToServer?.(0x00);
    }
    this.protocol?.sendAttack?.(tgtId);
    const atkSpd = Math.max(650, Math.min(4000, Number(this.protocol?.playerStats?.attackSpeed) || 1400));
    this._autoAttackNextAtMs = now + atkSpd;
    return true;
  },

  _tickAutoAttack(nowMs = 0, immediate = false) {
    const tgtId = Number(this._autoAttackTargetId || 0);
    if (!tgtId) return false;
    const selId = Number(this.protocol?.selectedTarget?.objectId || this.scene?.selectedTargetObjectId || 0);
    if (selId > 0 && selId !== tgtId) {
      this.stopAutoAttack();
      return false;
    }
    const { ent, dist, st, wx, wz } = this._resolveTargetEntityAndDist(tgtId);
    const hpPct = ent?.hpPercent ?? st?.hpPct;
    if ((hpPct !== undefined && Number(hpPct) <= 0) || Number(ent?.creatureType) === 34) {
      this.stopAutoAttack();
      return false;
    }
    if (!immediate && (this._activeCastState || this.scene?._pendingCombatIntent)) return false;
    const baseRange = this._resolveEffectiveAttackRange(false);
    const effRange = Math.max(1.25, baseRange - (this._autoAttackRangeTighten || 0));
    const canApproach = typeof this.scene?.setPendingCombatIntent === 'function';
    if (Number.isFinite(dist) && dist > effRange + 0.35 && canApproach) {
      this.scene.setPendingCombatIntent({
        kind: 'attack',
        targetId: tgtId,
        range: effRange,
        execute: () => {
          if (this._autoAttackTargetId !== tgtId) return;
          this._emitThrottledAttack(tgtId);
        }
      });
      return true;
    }
    if (nowMs < (this._autoAttackNextAtMs || 0)) return false;
    if (Number.isFinite(wx) && Number.isFinite(wz)) this.scene?.faceWorldPoint?.(wx, wz);
    return this._emitThrottledAttack(tgtId, nowMs);
  },

  _findNearestLootableCorpse(maxDist = 6.5) {
    const px = this.scene?.charPos?.[0];
    const pz = this.scene?.charPos?.[2];
    if (!Number.isFinite(px) || !Number.isFinite(pz)) return 0;
    const lootSet = this.protocol?.lootableCorpses;
    const snaps = this.scene?._remoteSnapshotState;
    const ents = this.scene?._lastRemoteEntities || [];
    let bestId = 0;
    let bestD = maxDist;
    const check = (oid, wx, wz, isLootable) => {
      if (!oid || !isLootable || !Number.isFinite(wx) || !Number.isFinite(wz)) return;
      const d = Math.hypot(wx - px, wz - pz);
      if (d <= bestD) { bestD = d; bestId = oid; }
    };
    if (lootSet instanceof Set && lootSet.size > 0) {
      for (const oid of lootSet) {
        const st = snaps?.get?.(oid);
        const ent = ents.find((e) => Number(e?.objectId) === oid);
        const wx = st ? st.wx : Number(ent?.x);
        const wz = st ? st.wz : -Number(ent?.y);
        check(oid, wx, wz, true);
      }
      if (bestId > 0) return bestId;
    }
    for (const ent of ents) {
      const oid = Number(ent?.objectId || 0);
      const st = snaps?.get?.(oid);
      const hp = ent?.hpPercent ?? st?.hpPct;
      if (oid > 0 && ent?.isNpc && hp !== undefined && Number(hp) <= 0) {
        check(oid, st ? st.wx : Number(ent.x), st ? st.wz : -Number(ent.y), true);
      }
    }
    return bestId;
  },

  _triggerNearestOrTargetLoot() {
    const curTgt = this.protocol?.selectedTarget || null;
    const curId = Number(curTgt?.objectId || this.scene?.selectedTargetObjectId || 0);
    const curSt = curId ? this.scene?._remoteSnapshotState?.get?.(curId) : null;
    const curDead = Boolean(curId && ((curTgt?.hpPercent !== undefined && Number(curTgt.hpPercent) <= 0) || (curSt?.hpPct !== undefined && Number(curSt.hpPct) <= 0) || this.protocol?.lootableCorpses?.has?.(curId)));
    const targetId = curDead ? curId : (this._findNearestLootableCorpse(6.5) || curId);
    if (!targetId) return false;
    return this.interactWithWorldEntity({ entity: { ...(curId === targetId ? curTgt : {}), objectId: targetId, hpPercent: 0 } });
  },

  interactWithWorldEntity(hit) {
    const rawEnt = hit?.entity || null;
    const objId = Number(rawEnt?.objectId || rawEnt?.serverObjId || hit?.entityId || 0);
    const selfId = Number(this.protocol?.selectedChar?.objectId || this.scene?.localPlayerObjectId || 0);
    if (!objId || (selfId > 0 && objId === selfId) || !this.protocol) return false;
    this.protocol.sendTargetSelect?.(objId, false);
    const { ent, dist, st, wx, wz } = this._resolveTargetEntityAndDist(objId);
    const merged = { ...(rawEnt || {}), ...(ent || {}), objectId: objId };
    if (Number(merged.creatureType) === 34) return false;
    const hpPct = merged.hpPercent ?? st?.hpPct;
    const canApproach = typeof this.scene?.setPendingCombatIntent === 'function';
    if (hpPct !== undefined && Number(hpPct) <= 0) {
      this.stopAutoAttack();
      const lootNow = () => this.protocol?.sendStartLoot?.(objId, 0);
      if (Number.isFinite(dist) && dist > 3.8 && canApproach) {
        this.scene.setPendingCombatIntent({ kind: 'loot', targetId: objId, range: 3.4, execute: lootNow });
      } else {
        lootNow();
      }
      return true;
    }
    const isGatherable = Boolean(
      merged.isGatherable
      || merged.entityKind === 'gatherable'
      || hit?.category === 'gather'
      || Number(merged.creatureType) === 3
    );
    if (isGatherable) {
      this.stopAutoAttack();
      const startGatherNow = (fromApproach = false) => {
        if (!fromApproach && Number.isFinite(wx) && Number.isFinite(wz)) this.scene?.faceWorldPoint?.(wx, wz);
        this.protocol?.sendGather?.(0);
      };
      if (Number.isFinite(dist) && dist > 3.6 && canApproach) {
        this.scene.setPendingCombatIntent({ kind: 'gather', targetId: objId, range: 3.2, execute: startGatherNow });
      } else {
        startGatherNow(false);
      }
      return true;
    }
    const isAttackable = Boolean(
      merged.isHostile
      || hit?.category === 'hostile_npc'
      || (merged.isNpc && (Number(merged.creatureType) === 8 || Number(merged.creatureType) === 0))
    );
    if (isAttackable && !this._isFriendlyInteractNpc(merged)) {
      return this.startAutoAttack(objId);
    }
    this.stopAutoAttack();
    const openDlg = (fromApproach = false) => {
      if (!fromApproach && Number.isFinite(wx) && Number.isFinite(wz)) this.scene?.faceWorldPoint?.(wx, wz);
      this.protocol?.sendShowDialog?.(objId);
    };
    if (Number.isFinite(dist) && dist > 4.4 && canApproach) {
      this.scene.setPendingCombatIntent({ kind: 'talk', targetId: objId, range: 4.0, execute: openDlg });
    } else {
      openDlg(false);
    }
    return true;
  },

  _toggleRestStance() {
    // Official Aion Classic 5.0 EmotionType: SIT = 2, STAND = 3 (state/animation confirmed by GameServer SM_EMOTION broadcast)
    this.stopAutoAttack();
    const wantRest = !Boolean(this.scene?._restingStanceActive ?? this._restingStanceActive);
    this.protocol?.sendEmotion?.(wantRest ? 2 : 3, 0);
  },

  triggerQuickbarSlot(barIdx = 0, slotIdx = 0) {
    this._initQuickbarsState();
    const bankIdx = this._resolveQuickbarBankIndex ? this._resolveQuickbarBankIndex(barIdx) : barIdx;
    const entry = this._quickbars[bankIdx]?.[slotIdx];
    if (!entry) return false;
    if (entry.type === 'rest') {
      this._toggleRestStance();
      return true;
    }
    if (entry.type === 'loot') {
      return this._triggerNearestOrTargetLoot();
    }
    if (entry.type === 'macro') {
      executeMacroScript(this, entry.commands || entry.macroText || '');
      return true;
    }
    const tgtId = Number(this.protocol?.selectedTarget?.objectId || this.scene?.selectedTargetObjectId || 0);
    if (entry.type === 'attack') {
      if (!tgtId) return false;
      const { ent, dist, st, wx, wz } = this._resolveTargetEntityAndDist(tgtId);
      const cType = Number(ent?.creatureType);
      if (cType === 34) return false; // CreatureType.NONE level object (non-interactive)
      const hpPct = ent?.hpPercent ?? st?.hpPct;
      if (hpPct !== undefined && Number(hpPct) <= 0) {
        return this.interactWithWorldEntity({ entity: { ...(ent || {}), objectId: tgtId, hpPercent: 0 } });
      }
      if (this._isFriendlyInteractNpc(ent)) {
        const effRange = this._resolveEffectiveAttackRange(true);
        const openDlg = (fromApproach = false) => {
          if (!fromApproach && Number.isFinite(wx) && Number.isFinite(wz)) this.scene?.faceWorldPoint?.(wx, wz);
          this.protocol?.sendShowDialog?.(tgtId);
        };
        const canApproach = typeof this.scene?.setPendingCombatIntent === 'function';
        if (Number.isFinite(dist) && dist > effRange + 0.45 && canApproach) {
          this.scene.setPendingCombatIntent({ kind: 'talk', targetId: tgtId, range: effRange, execute: openDlg });
          return true;
        }
        openDlg(false);
        return true;
      }
      return this.startAutoAttack(tgtId);
    }
    if (entry.type === 'item') {
      const invMap = this.protocol?.inventoryItems;
      const liveItem = (invMap?.get?.(entry.itemObjectId))
        || (invMap ? [...invMap.values()].find((it) => Number(it?.templateId) === Number(entry.templateId)) : null);
      if (!liveItem) return false;
      const tpl = this.wasm?.lookupItemById?.(liveItem.templateId) || null;
      const eqSlots = String(tpl?.equipmentSlots || '').trim();
      const isEquip = Boolean(eqSlots && eqSlots !== 'none' && Number(liveItem.allowedSlot1 || 0) > 0 && !/consumable|potion|scroll/i.test(String(tpl?.itemType || '')));
      if (isEquip) {
        this.scene?.soundBridge?.playUiSfx?.('equip', 0.38);
        this.protocol?.sendEquipItem?.(0, liveItem.allowedSlot1 || 1, liveItem.objectId, 0);
      } else {
        this.scene?.soundBridge?.playUiSfx?.('use_item', 0.36);
        this.protocol?.sendUseItem?.(liveItem.objectId, 0, 0, 0);
      }
      return true;
    }
    if (!Number.isFinite(Number(entry.skillId)) || Number(entry.skillId) <= 0) return false;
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
        || /return|recall/i.test(String(entry.name || entry.skillName || ''))
        || (!tgtId && /heal|buff/i.test(String(entry.subType || '')));
      const resolvedTgtId = isSelfSpell ? selfId : (tgtId || selfId);
      const castNow = (fromApproach = false) => {
        if (!fromApproach && !isSelfSpell && resolvedTgtId > 0) {
          const info = this._resolveTargetEntityAndDist(resolvedTgtId);
          if (Number.isFinite(info.wx) && Number.isFinite(info.wz)) this.scene?.faceWorldPoint?.(info.wx, info.wz);
          this.scene?._syncImmediateMoveToServer?.(0x00);
        }
        this.protocol?.sendCastSpell?.({
          spellId: entry.skillId,
          level: entry.level || 1,
          targetType: 0,
          targetObjectId: resolvedTgtId
        });
      };
      const skillDist = Number(entry.firstTargetDist || this.wasm?.lookupSkillById?.(entry.skillId)?.firstTargetDist || 0);
      if (!isSelfSpell && resolvedTgtId > 0 && resolvedTgtId !== selfId && skillDist > 0) {
        const info = this._resolveTargetEntityAndDist(resolvedTgtId);
        if (Number.isFinite(info.dist) && info.dist > skillDist + 0.5 && typeof this.scene?.setPendingCombatIntent === 'function') {
          this.scene.setPendingCombatIntent({ kind: 'skill', targetId: resolvedTgtId, range: skillDist, execute: castNow });
          return true;
        }
      }
      castNow();
    }
    return true;
  }

};
