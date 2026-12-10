// frontend/js/app/StageTransitionController.js
// Protocol/UI/Scene wiring, Login -> CharSelect -> World Level 3D transitions, loading fades & session revocation UI.

import { AionProtocolClient } from '../net/AionProtocolClient.js?v=etapa8';
import { CryUiRenderer } from '../ui/CryUiRenderer.js?v=etapa8';
import { WorldStreamingManager } from '../scene/WorldStreamingManager.js?v=phase8';
import { AnimState } from '../scene/AnimationController.js';
import { renderAionNameplateRgba } from '../scene/NameplateCanvasRenderer.js';
import { ensureQuestNpcIndexLoaded } from '../scene/QuestMarkerResolver.js';
import { resolveSkillVfxStyle } from '../scene/EnvironmentWeatherController.js';
import { spawnLevelUpPillar } from '../scene/EquipmentVfxHelper.js';
import { resolveEffectivePtLang } from '../ui/dialogs/DefaultOptionsHelper.js';
import { playResolvedUpperBodyAction, resolveCombatSfxCategory, resolvePlayerWeaponToken } from '../scene/SkillActionResolver.js';
import {
  toggleAionLookShopWindow,
  toggleDaevaPassWindow,
  renderBrLobbyHudBanner,
  applyTemplateSyncOverrides,
  showSielHammerFeedback
} from '../ui/dialogs/VersionDllFeatureDialogs.js';

export const stageTransitionMethods = {
  _initProtocolAndUi(mergedSceneData) {
    if (!this.protocolClient && this.wasmClient) {
      const netCfg = this.wasmClient.clientConfig?.network || {};
      this.protocolClient = new AionProtocolClient(this.wasmClient, {
        versionKey: this.engineProfile?.protocolDialect?.capabilitiesKey || 'classic',
        loginHost: netCfg.loginHost || undefined,
        loginPort: netCfg.loginPort || undefined,
        gameHost: netCfg.gameHost || undefined,
        gamePort: netCfg.gamePort || undefined,
        chatHost: netCfg.chatHost || undefined,
        chatPort: netCfg.chatPort || undefined,
        onStatus: (stObj) => console.log('[AionProtocol] Status:', stObj?.phase || ''),
        onPlayFail: (ev) => this.cryUi?.handlePlayFail?.(ev),
        onPasskeyPrompt: (ev) => this.cryUi?.handlePasskeyPrompt?.(ev),
        onNicknameCheck: (ev) => this.cryUi?.handleNicknameCheck?.(ev),
        onCharacters: (chars) => this.cryUi?.renderCharSelectScreen?.(chars),
        onCharacterCreated: (ev) => this.cryUi?.handleCreateCharacterResult?.(ev),
        onCharacterDeleted: (ev) => this.cryUi?.handleDeleteCharacterResult?.(ev),
        onPlayerStats: (stats) => {
          const newLv = Number(stats?.level || 0);
          const prevLv = Number(this._lastKnownPlayerLevel || 0);
          if (newLv > 0) {
            if (this.scene) this.scene.localPlayerLevel = newLv;
            if (prevLv > 0 && newLv > prevLv && this.cryUi?._currentScreenMode === 'in_world') {
              spawnLevelUpPillar(this.scene?.vfxSystem, this.scene?.charPos);
              this.scene?.soundBridge?.playLevelUpFanfare?.();
              this.scene?.spawnCombatText?.({ text: `LEVEL UP! (${newLv})`, objectId: this.scene?.localPlayerObjectId, kind: 'crit' });
              const isPt = resolveEffectivePtLang({ wasm: this.wasmClient });
              this.cryUi?.appendChatMessage?.({ message: isPt ? `Você alcançou o nível ${newLv}!` : `You have reached level ${newLv}!` });
              this.scene?.refreshRemoteNameplates?.();
            }
            this._lastKnownPlayerLevel = newLv;
          }
          this.cryUi?.updatePlayerStats?.(stats);
        },
        onTargetChanged: (tgt, ev) => {
          const nextId = Number(tgt?.objectId || 0);
          if (!tgt || nextId !== Number(this.scene?._pendingCombatIntent?.targetId || 0)) {
            this.scene?.clearPendingCombatIntent?.();
          }
          if (!tgt || nextId !== Number(this.cryUi?._autoAttackTargetId || 0)) {
            this.cryUi?.stopAutoAttack?.();
          }
          this.cryUi?.updateTargetFrame?.(tgt, ev);
          this.scene?.setSelectedTargetDecal?.(tgt);
          this.scene?.refreshRemoteNameplates?.();
        },
        onUiSettings: (ev) => this.cryUi?.handleServerUiSettings?.(ev),
        onServerPositionCorrection: (ev) => this.scene?.setWasmWorldOrigin?.(ev),
        onChatMessage: (msg) => this.cryUi?.appendChatMessage?.(msg),
        onAttackResponse: (ev) => {
          const code = Number(ev?.code || 0);
          const isPt = resolveEffectivePtLang({ wasm: this.wasmClient });
          const msgs = {
            1: isPt ? 'O alvo está em outra área.' : 'Target is in a different area.',
            2: isPt ? 'Alvo inválido.' : 'Invalid target.',
            4: isPt ? 'O alvo está muito longe.' : 'Target is too far away.',
            5: isPt ? 'Há um obstáculo no caminho.' : 'An obstacle is in the way.',
            6: isPt ? 'Você está muito perto do alvo.' : 'You are too close to attack.'
          };
          if (code === 1 || code === 2 || code === 5 || code === 6 || code === 7) {
            this.scene?.clearPendingCombatIntent?.();
            this.cryUi?.stopAutoAttack?.();
          } else if (code === 4 && Number(this.cryUi?._autoAttackTargetId || 0) > 0) {
            this.cryUi.handleAttackOutOfRange?.();
          }
          if (msgs[code]) this.cryUi?.appendChatMessage?.({ message: msgs[code] });
        },
        onAttack: (ev) => {
          this.scene?.soundBridge?.triggerMood?.('combat', 12.0);
          const selfId = Number(this.protocolClient?.selectedChar?.objectId || this.scene?.localPlayerObjectId || 0);
          const tgtSt = ev.targetId ? this.scene?._remoteSnapshotState?.get(Number(ev.targetId)) : null;
          if (ev.attackerId && selfId > 0 && Number(ev.attackerId) === selfId) {
            if (this.cryUi) this.cryUi._outOfRangeStreak = 0;
            if (tgtSt) this.scene?.faceWorldPoint?.(tgtSt.wx, tgtSt.wz);
            const comboIdx = Number(ev.attackNo ?? this._localAttackComboIdx ?? 0);
            this._localAttackComboIdx = (comboIdx + 1) % 3;
            playResolvedUpperBodyAction(this.scene, this.protocolClient, { kind: 'attack', comboIdx, blendSec: 0.06, fallbackState: 'ATTACK' });
            const wTok = resolvePlayerWeaponToken(this.scene, this.protocolClient);
            const anySelfCrit = (ev.results || []).some((r) => Number(r.attackStatus) < 0);
            this.scene?.soundBridge?.playCombatCue?.(resolveCombatSfxCategory(null, 'attack', wTok), wTok, anySelfCrit);
          } else if (ev.attackerId && Number(ev.attackerId) !== selfId) {
            this.scene?.triggerRemoteCombatAction?.(ev.attackerId, 'ATTACK', 0.65);
          }
          if (tgtSt) {
            if (!tgtSt.vfxState) tgtSt.vfxState = {};
            const anyCrit = (ev.results || []).some((r) => Number(r.attackStatus) < 0);
            this.scene?.visualEffects?.spawn?.('entity.combat.hit_flash', {
              ownerId: ev.targetId,
              entity: tgtSt,
              durationMs: anyCrit ? 300 : 200,
              color: anyCrit ? [1.0, 0.72, 0.35] : [1.0, 0.88, 0.68]
            });
            this.scene?.visualEffects?.spawn?.('entity.combat.skill_impact', {
              ownerId: ev.targetId,
              position: [tgtSt.wx, tgtSt.wy + 0.95, tgtSt.wz],
              bucket: 'gold',
              color: anyCrit ? [1.0, 0.48, 0.16] : [1.0, 0.80, 0.45],
              motion: 'radial',
              count: anyCrit ? 18 : 12,
              radius: anyCrit ? 0.95 : 0.65,
              size: anyCrit ? 0.85 : 0.65,
              durationMs: 720
            });
            if ((ev.results || []).some((r) => Number(r.damage) > 0)) {
              this.scene?.triggerRemoteCombatAction?.(ev.targetId, 'HIT_REACTION', 0.42);
            }
          }
          const atkSelfId = Number(this.protocolClient?.selectedChar?.objectId || this.scene?.localPlayerObjectId || 0);
          const atkId = Number(ev.attackerId || 0);
          const tgtId = Number(ev.targetId || 0);
          const isSelfAtk = atkSelfId > 0 && atkId === atkSelfId;
          const isSelfTgt = atkSelfId > 0 && tgtId === atkSelfId;
          const tgtEnt = (Number(this.protocolClient?.selectedTarget?.objectId || 0) === tgtId ? this.protocolClient.selectedTarget : null)
            || this.protocolClient?.knownEntities?.get?.(tgtId)
            || this.scene?._lastRemoteEntities?.find?.((e) => Number(e?.objectId) === tgtId)
            || null;
          const tgtName = tgtEnt?.name || 'alvo';
          for (const r of (ev.results || [])) {
            const isCrit = Number(r.attackStatus) < 0;
            const isDodge = r.attackStatus === 0 || r.attackStatus === 1;
            const isParry = r.attackStatus === 2 || r.attackStatus === 3;
            const isBlock = r.attackStatus === 4 || r.attackStatus === 5;
            const isResist = r.attackStatus === 6 || r.attackStatus === 7;
            const label = isDodge ? 'Desvio' : isParry ? 'Aparo' : isBlock ? 'Bloqueio' : isResist ? 'Resistiu' : String(r.damage || 0);
            const kind = (isDodge || isParry || isBlock || isResist) ? 'status' : (isCrit ? 'crit' : 'hit');
            if (isSelfAtk || isSelfTgt) {
              this.scene?.spawnCombatText?.({ text: label, objectId: ev.targetId, kind });
              if (this.scene) this.scene._combatStanceUntilMs = performance.now() + 6000;
            }
            if (isSelfTgt && Number(r.damage) > 0) {
              this.scene?.animationController?.playUpperBodyAction?.('HIT_REACTION', 0.08);
            }
            if (Number(r.damage) > 0 && isSelfAtk) {
              this.cryUi?.appendChatMessage?.({
                message: isCrit
                  ? `Acerto Crítico! Você causou ${r.damage} de dano crítico em ${tgtName}.`
                  : `Você causou ${r.damage} de dano em ${tgtName}.`
              });
            } else if (Number(r.damage) > 0 && isSelfTgt) {
              this.cryUi?.appendChatMessage?.({
                message: `Você recebeu ${r.damage} de dano.`
              });
            }
          }
        },
        onAttackStatus: (ev) => {
          const val = Number(ev.value || 0);
          const selfId = Number(this.protocolClient?.selectedChar?.objectId || this.scene?.localPlayerObjectId || 0);
          const isSelf = selfId > 0 && Number(ev.objectId || 0) === selfId;
          if (val !== 0 && isSelf) {
            const kind = ev.statusType === 21 || ev.statusType === 4
              ? 'mana'
              : (val > 0 ? 'heal' : 'recv');
            this.scene?.spawnCombatText?.({
              text: val > 0 ? `+${val}` : String(val),
              objectId: ev.objectId,
              kind
            });
            if (kind === 'heal' && val > 0) {
              this.cryUi?.appendChatMessage?.({ message: `Você recuperou ${val} de HP.` });
            }
          }
        },
        onCastSpell: (ev) => {
          this.cryUi?.handleCastSpell?.(ev);
          const tpl = this.wasmClient?.lookupSkillById?.(ev.spellId) || null;
          const style = resolveSkillVfxStyle(tpl, 'cast');
          const selfId = Number(this.protocolClient?.selectedChar?.objectId || this.scene?.localPlayerObjectId || 0);
          const durMs = Math.max(600, Number(ev.castDurationMs) || 900);
          if (selfId > 0 && Number(ev.effectorId) === selfId) {
            const cTgtSt = ev.targetObjectId ? this.scene?._remoteSnapshotState?.get(Number(ev.targetObjectId)) : null;
            if (cTgtSt) this.scene?.faceWorldPoint?.(cTgtSt.wx, cTgtSt.wz);
            playResolvedUpperBodyAction(this.scene, this.protocolClient, { kind: 'skill', tpl, phase: 'cast', blendSec: 0.12, fallbackState: 'CAST' });
            this.scene?.soundBridge?.playCombatCue?.(resolveCombatSfxCategory(tpl, 'cast'));
            if (this.scene?.charPos) {
              this.scene.visualEffects?.spawn?.('entity.combat.skill_cast', {
                ownerId: ev.effectorId || selfId,
                position: [this.scene.charPos[0], this.scene.charPos[1] + 0.9, this.scene.charPos[2]],
                bucket: style.bucket,
                color: style.color,
                motion: style.motion,
                count: 14,
                radius: style.radius,
                durationMs: durMs
              });
            }
          } else if (ev.effectorId) {
            this.scene?.triggerRemoteCombatAction?.(ev.effectorId, 'CAST', durMs / 1000);
            const effSt = this.scene?._remoteSnapshotState?.get(Number(ev.effectorId));
            if (effSt) {
              this.scene.visualEffects?.spawn?.('entity.combat.skill_cast', {
                ownerId: ev.effectorId,
                position: [effSt.wx, effSt.wy + 0.9, effSt.wz],
                bucket: style.bucket,
                color: style.color,
                motion: style.motion,
                count: 10,
                radius: style.radius,
                durationMs: durMs
              });
            }
          }
        },
        onCastSpellResult: (ev) => {
          this.cryUi?.handleCastSpellResult?.(ev);
          const spellSelfId = Number(this.protocolClient?.selectedChar?.objectId || this.scene?.localPlayerObjectId || 0);
          if (spellSelfId > 0 && (Number(ev.effectorId) === spellSelfId || Number(ev.targetId) === spellSelfId)) {
            this.scene?.soundBridge?.triggerMood?.('combat', 12.0);
          }
          const tpl = this.wasmClient?.lookupSkillById?.(ev.spellId) || null;
          const style = resolveSkillVfxStyle(tpl, 'impact');
          const rawNm = (tpl?.desc && this.wasmClient?.lookupString?.(tpl.desc)) || tpl?.name || `Habilidade #${ev.spellId}`;
          const cleanNm = (this.cryUi?._cleanDisplayText?.(rawNm) || rawNm).replace(/\s+(?:eu|i)$/i, ' I');
          const tgtSt = ev.targetId ? this.scene?._remoteSnapshotState?.get(Number(ev.targetId)) : null;
          const isSelfTargetSpell = spellSelfId > 0 && (!ev.targetId || Number(ev.targetId) === spellSelfId);
          const fxPos = tgtSt
            ? [tgtSt.wx, tgtSt.wy + 0.95, tgtSt.wz]
            : (isSelfTargetSpell && this.scene?.charPos ? [this.scene.charPos[0], this.scene.charPos[1] + 0.95, this.scene.charPos[2]] : null);
          if (fxPos) {
            this.scene?.visualEffects?.spawn?.('entity.combat.skill_impact', {
              ownerId: ev.targetId || ev.effectorId,
              position: fxPos,
              bucket: style.bucket,
              color: style.color,
              motion: style.motion,
              count: 22,
              radius: style.radius,
              size: 0.95,
              durationMs: 1200
            });
          }
          const isHelpfulSkill = Boolean(
            style?.bucket === 'heal'
            || /heal|buff|bless|cure|regen|shield|protect|revive|resurrect|cura|bênção|escudo/i.test(`${tpl?.subType || ''} ${tpl?.targetRelation || ''} ${cleanNm}`)
          );
          if (tgtSt && !isHelpfulSkill) {
            if (!tgtSt.vfxState) tgtSt.vfxState = {};
            this.scene?.visualEffects?.spawn?.('entity.combat.hit_flash', {
              ownerId: ev.targetId,
              entity: tgtSt,
              durationMs: 260,
              color: style.color
            });
            this.scene?.triggerRemoteCombatAction?.(ev.targetId, 'HIT_REACTION', 0.45);
          }
          const selfId = spellSelfId;
          if (selfId > 0 && Number(ev.effectorId) === selfId) {
            if (this.scene) this.scene._combatStanceUntilMs = performance.now() + 6000;
            if (tgtSt) this.scene?.faceWorldPoint?.(tgtSt.wx, tgtSt.wz);
            playResolvedUpperBodyAction(this.scene, this.protocolClient, { kind: 'skill', tpl, phase: 'fire', blendSec: 0.08, fallbackState: 'SKILL_IMPACT' });
            this.scene?.soundBridge?.playCombatCue?.(resolveCombatSfxCategory(tpl, 'impact'));
            this.cryUi?.appendChatMessage?.({ message: `Você usou ${cleanNm}.` });
          } else if (ev.effectorId) {
            this.scene?.triggerRemoteCombatAction?.(ev.effectorId, 'ATTACK', 0.65);
          }
        },
        onSkillList: (ev) => this.cryUi?.setSkillList?.(ev),
        onSkillRemove: () => {},
        onSkillCooldown: (ev) => this.cryUi?.handleSkillCooldowns?.(ev),
        onSkillCancel: (ev) => this.cryUi?.handleSkillCancel?.(ev),
        onAbnormalState: (ev) => this.cryUi?.updateAbnormalEffects?.(ev),
        onAbnormalEffect: (ev) => this.cryUi?.updateAbnormalEffects?.(ev),
        onWindstream: (ev) => {
          if (ev?.streamId) this.scene?.startWindstreamFromLoaded?.(ev.streamId);
        },
        onEmotion: (ev) => {
          const selfId = Number(this.protocolClient?.selectedChar?.objectId || this.scene?.localPlayerObjectId || 0);
          const emo = Number(ev?.emotionType ?? ev?.emotion ?? -1);
          const objId = Number(ev?.senderObjectId ?? ev?.objectId ?? ev?.playerId ?? 0);
          if (selfId > 0 && objId === selfId && this.cryUi) {
            const srvSpd = Number(ev?.speed);
            if (this.scene && Number.isFinite(srvSpd) && srvSpd > 0.5 && srvSpd < 22.0) {
              this.scene.serverMoveSpeed = srvSpd;
            }
            if (emo === 13 && this.scene) {
              this.scene._flyMode = 1; this.scene.isFlying = true; this.scene.isGliding = false;
              this.cryUi.refreshFlyGaugeHud?.();
            } else if (emo === 14 && this.scene) {
              this.scene._flyMode = 0; this.scene.isFlying = false; this.scene.isGliding = false;
              this.cryUi.refreshFlyGaugeHud?.();
            } else if (emo === 38 || emo === 24) {
              this.cryUi._combatStanceActive = true;
              this.cryUi._restingStanceActive = false;
              if (this.scene) {
                this.scene._restingStanceActive = false;
                this.scene._combatStanceUntilMs = performance.now() + 60000;
                if (!this.scene._wasMovingLocally) this.scene.animationController?.setState?.(AnimState.COMBAT_IDLE, { force: true });
              }
            } else if (emo === 39 || emo === 25) {
              this.cryUi._combatStanceActive = false;
              if (this.scene) {
                this.scene._combatStanceUntilMs = 0;
                if (!this.scene._wasMovingLocally && !this.scene._restingStanceActive) this.scene.animationController?.setState?.(AnimState.IDLE, { force: true });
              }
            } else if (emo === 2 || emo === 4) {
              this.cryUi._restingStanceActive = true;
              if (this.scene) {
                this.scene._restingStanceActive = true;
                this.scene._combatStanceUntilMs = 0;
                this.scene.animationController?.setState?.(AnimState.REST, { force: true });
              }
            } else if (emo === 3 || emo === 5) {
              this.cryUi._restingStanceActive = false;
              if (this.scene) {
                this.scene._restingStanceActive = false;
                this.scene.animationController?.setState?.(AnimState.IDLE, { force: true });
              }
            }
          } else if (objId > 0 && objId !== selfId) {
            if (emo === 18) this.scene?.triggerRemoteCombatAction?.(objId, 'DIE', 999);
            else if (emo === 19) this.scene?.triggerRemoteCombatAction?.(objId, 'REVIVE', 0);
            else if (emo === 17) this.scene?.triggerRemoteCombatAction?.(objId, 'ATTACK', 0.65);
          }
        },
        onWeatherChange: (ev) => {
          const code = Number(ev?.primaryCode || 0);
          if (this.scene) this.scene.weatherCode = code;
          this.cryUi?.hudStore?.patch?.({ weatherCode: code });
        },
        onAbyssRankUpdate: () => this.cryUi?.refreshOpenGameplayWindows?.('profile'),
        onTitlesUpdate: () => this.cryUi?.refreshOpenGameplayWindows?.('profile'),
        onMotionsUpdate: () => this.cryUi?.refreshOpenGameplayWindows?.('profile'),
        onBindPointUpdate: () => this.cryUi?.refreshOpenGameplayWindows?.('worldmap'),
        onAionLookShop: () => {
          if (this.cryUi?._gameplayWindows?.has('cry-ui-aionlook-shop-window')) {
            toggleAionLookShopWindow(this.cryUi, true);
          }
        },
        onTemplateSync: (ev) => applyTemplateSyncOverrides(this.cryUi, ev),
        onBrLobbyHud: (hud) => renderBrLobbyHudBanner(this.cryUi, hud),
        onDaevaPassSync: () => {
          if (this.cryUi?._gameplayWindows?.has('cry-ui-daevapass-window')) {
            toggleDaevaPassWindow(this.cryUi, true);
          }
          if (this.cryUi?._gameplayWindows?.has('cry-ui-inventory-devapass-window')) {
            this.cryUi.closeGameplayWindow('cry-ui-inventory-devapass-window');
            this.cryUi.refreshOpenGameplayWindows?.('inventory');
          }
        },
        onSielHammerResult: (ev) => showSielHammerFeedback(this.cryUi, ev),
        onDie: (ev) => {
          const selfId = Number(this.protocolClient?.selectedChar?.objectId || 0);
          const deadId = Number(ev?.objectId ?? 0);
          if (deadId > 0 && selfId > 0 && deadId !== selfId) {
            if (deadId === Number(this.cryUi?._autoAttackTargetId || 0)) {
              this.cryUi.stopAutoAttack?.();
            }
            this.scene?.triggerRemoteCombatAction?.(deadId, 'DIE', 999);
            return;
          }
          this.cryUi?.stopAutoAttack?.();
          this.scene?.soundBridge?.triggerMood?.('death', 10.0);
          this.scene?.animationController?.setState?.('DIE');
          this.cryUi?.handleDieEvent?.(ev);
        },
        onInventoryUpdate: () => {
          this.cryUi?.seedStarterConsumablesOnQuickbar?.();
          this.cryUi?._refreshQuickbarSlots?.();
          this.cryUi?.refreshOpenGameplayWindows?.('inventory');
          this.cryUi?.refreshOpenGameplayWindows?.('profile');
        },
        onCubeUpdate: () => this.cryUi?.refreshOpenGameplayWindows?.('inventory'),
        onWarehouseUpdate: (wh) => this.cryUi?.handleWarehouseUpdate?.(wh),
        onPlayerAppearanceChanged: (ev) => {
          if (ev && this.protocolClient?.selectedChar && Number(ev.objectId) === Number(this.protocolClient.selectedChar.objectId)) {
            this.scene?.refreshLocalCharacterEquipmentAsync?.(this.protocolClient.selectedChar)?.catch?.(() => {});
          }
        },
        onDialogWindow: (dlg) => this.cryUi?.handleDialogWindow?.(dlg),
        onQuestUpdate: (qEv) => {
          if (this.scene) this.scene._activeQuestsMap = this.protocolClient?.activeQuests || null;
          if (qEv?.type === 'SM_QUEST_ACTION') {
            if (Number(qEv.action) === 1) this.scene?.soundBridge?.playUiSfx?.('quest_accept', 0.44);
            else if (Number(qEv.action) === 2 && Number(qEv.status) === 4) this.scene?.soundBridge?.playUiSfx?.('quest_complete', 0.50);
          }
          this.scene?.refreshRemoteNameplates?.();
          this.cryUi?.refreshQuestTracker?.();
          this.cryUi?.refreshOpenGameplayWindows?.('quests');
        },
        onNearbyQuests: () => {
          if (this.scene) {
            this.scene._nearbyQuestsMap = this.protocolClient?.nearbyQuests || null;
            this.scene._activeQuestsMap = this.protocolClient?.activeQuests || null;
          }
          this.scene?.refreshRemoteNameplates?.();
          this.cryUi?.refreshQuestTracker?.();
          this.cryUi?.refreshOpenGameplayWindows?.('quests');
        },
        onLootUpdate: (loot, ev) => {
          if (ev?.type === 'SM_LOOT_STATUS' && Number(ev.status) === 0 && Number(ev.targetObjectId) > 0) {
            const st = this.scene?._remoteSnapshotState?.get?.(Number(ev.targetObjectId));
            if (st) {
              this.scene?.visualEffects?.spawn?.('entity.combat.skill_impact', {
                ownerId: Number(ev.targetObjectId),
                position: [st.wx, st.wy + 0.55, st.wz],
                bucket: 'gold',
                color: [1.0, 0.86, 0.34],
                motion: 'swirl',
                count: 16,
                radius: 0.72,
                size: 0.65,
                durationMs: 12000
              });
            }
          }
          this.cryUi?.handleLootUpdate?.(loot);
        },
        onTradeList: (shop) => this.cryUi?.handleTradeList?.(shop),
        onGatherUpdate: (ev) => this.cryUi?.handleGatherUpdate?.(ev),
        onMacroListUpdate: () => this.cryUi?.refreshOpenGameplayWindows?.('macros'),
        onPlayMovie: (mv) => this.scene?.startCryMovieCutscene?.(mv),
        onQuestionWindow: (q) => this.cryUi?.showQuestionModal?.(q),
        onCloseQuestionWindow: () => this.cryUi?.dismissQuestionModal?.(),
        onGroupUpdate: (grp) => this.cryUi?.updateGroupPartyPanel?.(grp),
        onAllianceUpdate: (aln) => this.cryUi?.updateAlliancePanel?.(aln),
        onLegionUpdate: () => this.cryUi?.refreshOpenGameplayWindows?.('legion'),
        onFriendUpdate: () => this.cryUi?.refreshOpenGameplayWindows?.('friends'),
        onMailUpdate: () => {
          const unread = Number(this.protocolClient?.mailboxState?.unreadCount || 0);
          if (unread > (this._lastUnreadMailCount || 0)) this.scene?.soundBridge?.playUiSfx?.('mail', 0.42);
          this._lastUnreadMailCount = unread;
          this.cryUi?.refreshOpenGameplayWindows?.('mail');
          this.cryUi?.refreshStartBarConditions?.();
        },
        onFlyTime: () => this.cryUi?.refreshFlyGaugeHud?.(),
        onVersionDllState: () => { this.cryUi?.refreshStartBarConditions?.(); this.cryUi?.refreshFlyGaugeHud?.(); },
        onBrokerUpdate: () => this.cryUi?.refreshOpenGameplayWindows?.('broker'),
        onSiegeUpdate: () => this.cryUi?.refreshOpenGameplayWindows?.('siege'),
        onSameMapRelocate: (ev) => {
          if (!ev || !this.scene?.worldStreamer || this._worldTransitionInProgress) return;
          const dist = Math.hypot((Number(ev.x) || 0) - (this.scene.charPos?.[0] || 0), -(Number(ev.y) || 0) - (this.scene.charPos?.[2] || 0));
          if (dist > 1.5) {
            this.scene.relocateWithinCurrentWorld?.(ev, this.protocolClient?.selectedChar?.objectId);
            this.cryUi?.updateWorldCoords?.(ev.x, ev.y, ev.z);
          }
        },
        onPlayerSpawn: (spawnEv) => {
          const wId = Number(spawnEv?.worldId) || 0;
          const curLvl = String(this.scene?.currentLevelName || '').toLowerCase();
          const tgtLvl = wId ? String(this.wasmClient?.resolveWorldLevelNameSync?.(wId) || '').toLowerCase() : '';
          const sameLvl = Boolean(curLvl && tgtLvl && tgtLvl === curLvl);
          const sameMap = Boolean(wId && this.scene?.worldStreamer && (wId === Number(this._activeWorldId) || sameLvl));
          if (this._worldTransitionInProgress) {
            if (sameMap || (tgtLvl && tgtLvl === this._pendingTransitionLevel) || wId === this._pendingTransitionWorldId) {
              this._pendingSameMapSpawn = spawnEv;
              return;
            }
          }
          if (sameMap && !this._worldTransitionInProgress) {
            this._activeWorldId = wId;
            if (this.scene) {
              this.scene._nearbyQuestsMap = this.protocolClient?.nearbyQuests || this.scene._nearbyQuestsMap || null;
              this.scene._activeQuestsMap = this.protocolClient?.activeQuests || this.scene._activeQuestsMap || null;
            }
            this.scene.relocateWithinCurrentWorld?.(spawnEv, this.protocolClient?.selectedChar?.objectId);
            this.cryUi?.updateWorldCoords?.(spawnEv.x, spawnEv.y, spawnEv.z);
            this.scene?.refreshRemoteNameplates?.();
            return;
          }
          this.scene?.setWasmWorldOrigin?.(spawnEv, this.protocolClient?.selectedChar?.objectId);
          if (this.scene) {
            this.scene._nearbyQuestsMap = this.protocolClient?.nearbyQuests || null;
            this.scene._activeQuestsMap = this.protocolClient?.activeQuests || null;
          }
          ensureQuestNpcIndexLoaded(this.wasmClient).then(() => {
            if (this.scene) {
              this.scene._nearbyQuestsMap = this.protocolClient?.nearbyQuests || this.scene._nearbyQuestsMap || null;
              this.scene._activeQuestsMap = this.protocolClient?.activeQuests || this.scene._activeQuestsMap || null;
            }
            this.scene?.refreshRemoteNameplates?.();
          }).catch(() => {});
          this.cryUi?.renderInWorldHud?.(spawnEv, this.protocolClient?.playerStats);
          this.protocolClient?.sendChatAuth?.();
          this._transitionToWorldLevel(spawnEv).catch((err) => {
            console.warn('[AION WEB PORT] World transition notice:', err?.message || err);
          });
        },
        onWorldSnapshot: (ev) => this.scene?.syncWorldSnapshotsZeroCopy?.(ev),
        onPingRtt: (rttMs) => {
          if (this.scene?.metrics) this.scene.metrics.networkRttMs = rttMs;
        },
        onGameTime: (gameTimeMin) => {
          const mins = Number(gameTimeMin) || 0;
          if (this.scene) {
            this.scene.serverGameTimeMinutes = mins;
            this.scene.gameTimeMinutes = mins;
            this.scene.serverGameTimeReceivedAtMs = Date.now();
          }
          this.cryUi?.hudStore?.patch?.({ gameTimeMinutes: mins });
        },
        onQunaBalance: () => { this.cryUi?.refreshOpenGameplayWindows?.('inventory'); if (this.cryUi?._gameplayWindows?.has('cry-ui-aionlook-shop-window')) this.cryUi.toggleAionLookShopWindow(true); }
      });

      Promise.resolve().then(() => Promise.all([
        this.wasmClient?.ensureExtendedGameCatalogsAsync?.(),
        this.wasmClient?.ensureItemAndNpcCatalogsAsync?.(),
        this.wasmClient?.ensureMovieCatalogsAsync?.()
      ])).then(() => {
        this.wasmClient?.prewarmSecondaryAssetsInBackground?.();
      }).catch(() => {});
    }

    if (this.scene) {
      this.scene.onWasmPlayerMoved = (ax, ay, az, h, mask = 0xE0, flyMode = 0) => {
        if (flyMode === 1 && mask !== 0) {
          this.protocolClient?.sendMoveInAir?.(ax, ay, az, h, 0, 0, 0);
        } else {
          const txMask = flyMode === 2 ? (mask | 0x04) : mask;
          const glideFlag = flyMode === 2 ? 4 : 0;
          const hRad = ((Number(h) || 0) * (Math.PI * 2.0)) / 120.0;
          const lookDist = mask !== 0 ? 1.5 : 0.0;
          const x2 = ax + Math.cos(hRad) * lookDist;
          const y2 = ay + Math.sin(hRad) * lookDist;
          this.protocolClient?.sendMove(ax, ay, az, h, txMask, x2, y2, az, glideFlag, 0);
        }
        this.cryUi?.updateWorldCoords?.(ax, ay, az);
      };
      this.scene.onEmotionAction = (emotionId) => {
        this.protocolClient?.sendEmotion?.(emotionId);
      };
      this.scene.onWorldEntityClicked = (hit) => {
        const objId = Number(hit?.entity?.objectId || hit?.entity?.serverObjId || 0);
        if (objId > 0) this.protocolClient?.sendTargetSelect?.(objId, false);
      };
      this.scene.onWorldEntityInteract = (hit) => {
        if (this.cryUi?.interactWithWorldEntity) {
          this.cryUi.interactWithWorldEntity(hit);
          return;
        }
        const ent = hit?.entity || null;
        const objId = Number(ent?.objectId || ent?.serverObjId || 0);
        if (!objId || !this.protocolClient) return;
        this.protocolClient.sendTargetSelect?.(objId, false);
        if (ent?.hpPercent !== undefined && Number(ent.hpPercent) <= 0) this.protocolClient.sendStartLoot?.(objId, 0);
        else this.protocolClient.sendShowDialog?.(objId);
      };
      this.scene.onManualMovementCancelCombat = () => {
        this.scene?.clearPendingCombatIntent?.();
      };
    }

    if (mergedSceneData.uiScreens?.login?.tree) {
      this._setProgress(96, 'DECODIFICANDO UI_LOGIN.XML E SKINS L10N...');
      this.cryUi = new CryUiRenderer({
        wasmClient: this.wasmClient,
        protocolClient: this.protocolClient,
        scene: this.scene,
        engineProfile: this.engineProfile,
        onOpenOptions: () => {
          const isLobby = this.cryUi?._currentScreenMode !== 'in_world';
          if (typeof this.cryUi?.toggleOptionsWindow === 'function') {
            this.cryUi.toggleOptionsWindow({ lobby: isLobby });
          } else {
            this._syncTouchscreenSectionVisibility();
            if (this.settingsModal) this.settingsModal.style.display = 'flex';
          }
        },
        onOptionsChanged: (overrides) => {
          this._applySettingsLive({ persist: true, overrides });
        },
        onReturnToLogin: () => {
          this._lastKnownPlayerLevel = 0;
          this.loadingScreenManager?.playStageTransition?.(340);
          this._lastCharSelectCamKey = null;
          this._lastCharMeshKey = null;
          this._lastLobbyStage = null;
          this._mountedLobbyHallKey = null;
          this._lobbyCamerasByName = null;
          this._lobbyCache?.disposeAll?.(this.wasmClient);
          if (this.scene?.animationController) this.scene.animationController.speed = 1.0;
          this.scene?.setWorldStreamer?.(null);
          if (this._loginSceneData && this.scene) {
            this.scene.setWasmSceneData(this._loginSceneData);
          }
        }
      });
      this.cryUi.onStageTransitionBegin = () => {
        return this.loadingScreenManager?.beginStageTransition?.();
      };
      this.cryUi.onStageTransitionReady = (token = null, ms = 240) => {
        this.loadingScreenManager?.endStageTransition?.(token, ms);
      };
      this.cryUi.onReturnToCharSelect = () => {
        this._lastKnownPlayerLevel = 0;
        this.loadingScreenManager?.beginStageTransition?.();
        this._activeWorldId = 0;
        this._lastCharSelectCamKey = null;
        this._lastCharMeshKey = null;
        this._lastLobbyStage = null;
        this._mountedLobbyHallKey = null;
        this.wasmClient?.module?._aion_phys_reset?.();
        if (this.scene) {
          const prevHandle = Number(this.scene.wasmLocalAnimHandle) >>> 0;
          if (prevHandle > 0 && !this._lobbyCache?.isHandleCached?.(prevHandle)) {
            try { this.wasmClient?.destroyAnimInstance?.(prevHandle); } catch {}
            this.scene.wasmLocalAnimHandle = 0;
          }
          this.scene.freeCameraEnabled = false;
          this.scene.wasmWorldOrigin = null;
          this.scene.moveDestination = null;
          this.scene.setWorldStreamer?.(null);
          this.scene.disposeRemoteEntityCaches?.();
          if (this.scene.animationController) this.scene.animationController.speed = 1.0;
        }
      };
      this.cryUi.onEnterCharSelect = (chars, selChar, opts = null) => {
        return this._transitionToCharSelectScene(chars, selChar, opts).catch((err) => {
          console.warn('[AION WEB PORT] Char select 3D notice:', err?.message || err);
        });
      };
      this.cryUi.onUpdateCharPreview = (previewChar) => {
        return this._transitionToCharSelectScene(this.protocolClient?.characters || [], previewChar, { switchOnly: true }).catch((err) => {
          console.warn('[AION WEB PORT] Char preview 3D notice:', err?.message || err);
        });
      };
      this.cryUi.onEnterWorldRequested = (ch) => {
        this.scene?.captureFrontPortraitSnapshot?.();
        const wid = Number(ch?.mapId || 0);
        const isPt = resolveEffectivePtLang({ wasm: this.wasmClient });
        const startSplash = (lvlName, dispName) => {
          const zoneLabel = String(dispName || lvlName || (isPt ? 'MUNDO' : 'WORLD')).toUpperCase();
          this.loadingScreenManager?.showForLevel?.(this.wasmClient, lvlName || 'ci', `${isPt ? 'CARREGANDO' : 'LOADING'} ${zoneLabel}...`);
        };
        if (wid > 0 && typeof this.wasmClient?.resolveWorldLevelName === 'function') {
          Promise.all([
            this.wasmClient.resolveWorldLevelName(wid),
            this.wasmClient.resolveWorldDisplayName?.(wid)
          ]).then(([lvl, disp]) => startSplash(lvl, disp)).catch(() => startSplash('ci', ''));
        } else {
          startSplash('ci', '');
        }
      };
      if (typeof window !== 'undefined') {
        window.__aionReloadUiXml = (virtualPath) => this.cryUi?.reloadActiveUiXml?.(virtualPath);
      }
      this._loginSceneData = mergedSceneData;
      return this.cryUi.renderLoginScreen(mergedSceneData.uiScreens.login.tree);
    }
    return Promise.resolve();
  },

  async _transitionToWorldLevel(spawnEv) {
    if (!spawnEv || !this.wasmClient || !this.scene) return;
    const zoneLoadStartMs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    this._worldTransitionInProgress = true;
    this._pendingTransitionWorldId = Number(spawnEv.worldId) || 0;
    this._pendingTransitionLevel = String(this.wasmClient.resolveWorldLevelNameSync?.(spawnEv.worldId) || '').toLowerCase();
    this._pendingSameMapSpawn = null;
    this.scene._suspendLivingPhysics = true;
    this._resetAfkTimer?.();
    try {
      this._lastCharSelectCamKey = null;
      this._lastCharMeshKey = null;
      this._lastLobbyStage = null;
      this._mountedLobbyHallKey = null;
      this.scene._customCameraPair = null;
      this._lobbyCache?.disposeAll?.(this.wasmClient);
      if (this.scene.animationController) this.scene.animationController.speed = 1.0;
      if (typeof window !== 'undefined') window.__aionWorldTransitionDone = false;
      this.scene.setWorldStreamer?.(null);
      this.scene.disposeRemoteEntityCaches?.();
      this.wasmClient.module?._aion_phys_reset?.();
      const worldId = spawnEv.worldId || 0;
      const levelName = await this.wasmClient.resolveWorldLevelName(worldId);
      const isPt = resolveEffectivePtLang({ wasm: this.wasmClient });
      const worldDisplay = (typeof this.wasmClient.resolveWorldDisplayName === 'function')
        ? (await this.wasmClient.resolveWorldDisplayName(worldId).catch(() => ''))
        : '';
      const zoneLabel = String(worldDisplay || levelName || (isPt ? 'MUNDO' : 'WORLD')).toUpperCase();
      this.loadingScreenManager?.showForLevel?.(this.wasmClient, levelName || 'ci', `${isPt ? 'CARREGANDO' : 'LOADING'} ${zoneLabel}...`);
      if (!levelName || levelName === 'login') {
        this.scene.setWasmWorldOrigin(spawnEv);
        if (typeof window !== 'undefined') window.__aionWorldTransitionDone = true;
        return;
      }
      const prefix = `levels/${levelName}`;
      await this.wasmClient.locateAndMountMissingPaks([
        `${prefix}/mission_mission0.xml`,
        `${prefix}/leveldata.xml`,
        `${prefix}/terrain/land_map.h32`,
        `${prefix}/terrain/cover_low_000.dds`
      ]);
      this.loadingScreenManager?.setProgress?.(42, isPt ? `CARREGANDO TERRENO DE ${zoneLabel}...` : `LOADING TERRAIN (${zoneLabel})...`);
      const levelInfo = await this.wasmClient.parseLevelDataXml(levelName);
      const mapWorldSize = levelInfo?.mapWorldSize || 3072.0;
      const spawnCryX = Number(spawnEv.x) || 0;
      const spawnCryY = Number(spawnEv.y) || 0;
      const spawnWz = -spawnCryY;
      const h32Entries = this.wasmClient.listEntries?.('.h32') || [];
      const ddsEntries = this.wasmClient.listEntries?.('.dds') || [];
      const levelH32 = h32Entries.find((e) => e.toLowerCase().startsWith(prefix + '/')) || null;
      const levelCoverDds = ddsEntries.find((e) => e.toLowerCase().startsWith(prefix + '/terrain/') && /cover.*\.dds$/i.test(e)) || null;
      const selChar = this.protocolClient?.selectedChar || {};

      const loadWorldPc = async () => {
        try {
          const skinned = await this.wasmClient.loadSkinnedCharacterAsync?.({
            race: selChar.race ?? 0,
            gender: selChar.gender ?? 1,
            classId: selChar.classId ?? 1,
            visibleItems: selChar.visibleItems || [],
            animState: AnimState.IDLE,
            scale: 0.01,
            appearance: selChar.appearance || null,
            useNewInstance: true,
            useGpuSkinning: true
          });
          if (skinned?.ok && skinned.slots?.length > 0) return { skinned };
        } catch {}
        const fallback = await this.wasmClient.resolveEntityMeshAsync?.({
          isNpc: false,
          race: selChar.race ?? 0,
          gender: selChar.gender ?? 1,
          visibleItems: selChar.visibleItems || []
        });
        return fallback ? { staticModel: fallback } : null;
      };

      const [terrainTexture, worldScene, pcResult] = await Promise.all([
        levelCoverDds ? this.wasmClient.loadDdsFromPakAsync(levelCoverDds) : Promise.resolve(null),
        this.wasmClient.loadLevelSceneAssets(levelName, () => {}, { focusPos: [spawnCryX, Number(spawnEv.z) || 0, spawnWz] }),
        loadWorldPc(),
        levelH32 ? this.wasmClient.ensureEntryAvailable(levelH32) : Promise.resolve(false)
      ]);
      this.loadingScreenManager?.setProgress?.(78, isPt ? `INICIALIZANDO OBJETOS E SHADERS (${zoneLabel})...` : `INITIALIZING WORLD OBJECTS (${zoneLabel})...`);

      const streamer = (levelH32 || worldScene?.rawBrushScene || worldScene?.rawObjectsScene)
        ? new WorldStreamingManager({
            wasmClient: this.wasmClient,
            backend: this.activeBackend,
            levelName,
            levelInfo: worldScene?.levelInfo || levelInfo || { mapWorldSize },
            h32Path: levelH32,
            coverTexture: terrainTexture,
            brushScene: worldScene?.rawBrushScene || null,
            objectsScene: worldScene?.rawObjectsScene || null,
            visAreas: worldScene?.visAreas || [],
            levelWaterTint: worldScene?.levelWaterTint,
            detailLayerSize: this.graphicsProfileManager?.activePreset === 'LOW' ? 256 : 512,
            vramBudgetMb: this.graphicsProfileManager?.webSettings?.vramBudgetMb
          })
        : null;

      const rawSpawnZ = Number(spawnEv.z);
      let sampledGroundY = Number.isFinite(rawSpawnZ) ? rawSpawnZ : 0;
      if (streamer) {
        await streamer.preloadNear([spawnCryX, sampledGroundY, spawnWz], 190, 140);
        streamer.update([spawnCryX, sampledGroundY, spawnWz]);
        const h = streamer.sampleHeight(spawnCryX, spawnWz);
        if (Number.isFinite(h) && h > 0.1 && (!Number.isFinite(rawSpawnZ) || Math.abs(rawSpawnZ) < 0.01 || Math.abs(h - rawSpawnZ) <= 2.5)) {
          sampledGroundY = h;
        }
        streamer.updatePhysicsAround?.([spawnCryX, sampledGroundY, spawnWz], { force: true, budgetMs: 350, radius: 48.0 });
        if (typeof this.wasmClient?.raycastWorld === 'function') {
          let probeY = sampledGroundY + 0.45;
          let passedBarrier = false;
          for (let step = 0; step < 12; step++) {
            const hit = this.wasmClient.raycastWorld([spawnCryX, probeY, spawnWz], [0, -1, 0], 45.0);
            if (!hit?.hit || !Array.isArray(hit.hitPos)) break;
            const isBarrier = /nowalk_obstacle|collision_wall|occluder/i.test(hit.label || '');
            const ny = Number(hit.hitNormal?.[1]) || 0;
            if (!isBarrier && ny >= 0.35) {
              if (passedBarrier || Math.abs(hit.hitPos[1] - sampledGroundY) <= 3.0) {
                sampledGroundY = hit.hitPos[1];
              }
              break;
            }
            if (isBarrier) passedBarrier = true;
            probeY = hit.hitPos[1] - 0.25;
          }
        }
        this.scene.setWorldStreamer?.(streamer);
      } else {
        this.scene.setWorldStreamer?.(null);
      }

      const filteredProps = (worldScene?.worldProps || []).filter(
        (p) => !/collision_wall|walk_obstacle|occluder/i.test(p?.name || '')
      );
      // Aion heading 0..120 is CCW from +X (East); Web charRotY=0 faces +Z, so charRotY = aionAngle + PI/2
      const aionHeadingRad = ((Number(spawnEv.heading) || 0) * (Math.PI * 2.0)) / 120.0;
      const yawRad = aionHeadingRad + Math.PI * 0.5;
      let animationSystem = null;
      if (pcResult?.skinned) {
        animationSystem = pcResult.skinned;
      } else if (pcResult?.staticModel) {
        const c = Math.cos(yawRad), s = Math.sin(yawRad);
        const pm = new Float32Array([
          c, 0, -s, 0,
          0, 1,  0, 0,
          s, 0,  c, 0,
          spawnCryX, sampledGroundY, spawnWz, 1
        ]);
        const parts = Array.isArray(pcResult.staticModel.parts)
          ? pcResult.staticModel.parts
          : (pcResult.staticModel.mesh ? [pcResult.staticModel] : []);
        parts.forEach((part, idx) => {
          if (!part?.mesh) return;
          filteredProps.push({
            id: `local_pc_part_${idx}`,
            name: part.path || 'pc.cgf',
            label: selChar.name || 'Player',
            mesh: part.mesh,
            materialBundle: part.materialBundle,
            modelMatrix: new Float32Array(pm),
            isLocalPlayer: true,
            unlit: false,
            alphaTest: part.mesh.material?.alphaTest || 0.0,
            opacity: 1.0
          });
        });
      }

      const localPlateTex = selChar.name
        ? (renderAionNameplateRgba({ name: String(selChar.name), title: selChar.title || '', category: 'self' })
          || (typeof this.wasmClient?.renderTextRgba === 'function' ? this.wasmClient.renderTextRgba(String(selChar.name), 26, 0x84FF3AFF) : null))
        : null;
      const hasLevelData = Boolean(
        streamer ||
        worldScene?.skyboxFaces?.length ||
        filteredProps.length ||
        worldScene?.skydome
      );
      if (hasLevelData) {
        this.scene.setWasmSceneData({
          ...worldScene,
          worldProps: filteredProps,
          terrain: null,
          terrainTexture: null,
          terrainGroundY: sampledGroundY,
          cameraPreset: null,
          fontNameplateTex: localPlateTex,
          animationSystem,
          charAnchorPos: [spawnCryX, sampledGroundY, spawnWz],
          charAnchorYaw: yawRad,
          animRace: selChar.race ?? 0,
          animGender: selChar.gender ?? 1,
          animClassId: selChar.classId ?? 1,
          animState: AnimState.IDLE
        });
        if (streamer?.coarseTerrain?.mesh) {
          this.scene.wasmTerrainMesh = streamer.coarseTerrain.mesh;
        }
      }
      const resolvedSpawnEv = { ...spawnEv, z: sampledGroundY };
      this.scene.currentLevelName = levelName;
      this._activeWorldId = worldId;
      this.scene.setWasmWorldOrigin(resolvedSpawnEv, selChar.objectId);
      if (hasLevelData) {
        this.scene.elevation = 14.0;
        this.scene.distance = this.scene.nativeThirdPersonRange || 5.95;
        this.scene.azimuth = (((yawRad * 180.0) / Math.PI) + 180.0 + 360.0) % 360.0;
        this.scene._springCamReset = true;
      }
      if (Number.isFinite(rawSpawnZ) && Math.abs(sampledGroundY - rawSpawnZ) > 0.5) {
        this.scene.onWasmPlayerMoved?.(spawnCryX, spawnCryY, sampledGroundY, Number(spawnEv.heading) || 0, 0xE0, 0);
      }
      const zoneLoadMs = Math.round(((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - zoneLoadStartMs);
      if (this.scene?.metrics) this.scene.metrics.zoneLoadTimeMs = zoneLoadMs;
      this.loadingScreenManager?.setProgress?.(100, isPt ? `${zoneLabel} PRONTO` : `${zoneLabel} READY`);
      this.canvas?.focus?.();
      if (typeof window !== 'undefined') window.__aionWorldTransitionDone = true;
    } finally {
      this._worldTransitionInProgress = false;
      this._pendingTransitionWorldId = 0;
      this._pendingTransitionLevel = '';
      if (this.scene) {
        this.scene._suspendLivingPhysics = false;
        this.scene._drainRemoteModelQueue?.();
      }
      const queuedSame = this._pendingSameMapSpawn;
      this._pendingSameMapSpawn = null;
      if (queuedSame && this.scene?.worldStreamer) {
        this.scene.relocateWithinCurrentWorld?.(queuedSame, this.protocolClient?.selectedChar?.objectId);
      }
      this.loadingScreenManager?.hide?.();
      this._resetAfkTimer?.();
      const bannerEv = spawnEv;
      const tmr = setTimeout(() => {
        if (this.cryUi?._currentScreenMode === 'in_world') {
          this.cryUi?.showZoneEntryBanner?.(bannerEv);
        }
      }, 220);
      if (tmr?.unref) tmr.unref();
    }
  },

  _fadeLoadingScreen() {
    if (this.loadingScreen) {
      // Immediately clear bottom loading bar & status text so they never cross-fade over Login footer buttons
      const barNodes = this.loadingScreen.querySelectorAll?.('.loading-progress-container, #loading-bar-container, #loading-status, .loading-status, .aion-loading-bar-wrap');
      barNodes?.forEach?.((n) => { n.style.visibility = 'hidden'; });
      if (this.loadingStatusText) this.loadingStatusText.style.visibility = 'hidden';
      this.loadingScreen.classList.add('fading');
      const hideTmr = setTimeout(() => {
        if (this.loadingScreen) this.loadingScreen.style.display = 'none';
      }, 260);
      hideTmr?.unref?.();
    }
  },

  _showReloginPrompt(statusText) {
    if (this.loadingScreen) {
      this.loadingScreen.classList.remove('fading');
      this.loadingScreen.style.display = 'flex';
    }
    this._setProgress(100, statusText);
    if (this.loadingScreen && !this._reloginListenerAttached) {
      this._reloginListenerAttached = true;
      this.loadingScreen.addEventListener('click', () => {
        if (this.session && !this.session.sessionId && !this._startupInProgress) this._continueStartup();
      });
    }
  },

  handleSessionRedirectToLogin(msg = {}) {
    console.log('[Aion Web] Session isolated exit -> Redirecting to Login screen:', msg);
    this.cryUi?.dismissReviveDialog?.();
    if (this.scene) this.scene.pauseRendering();
    if (this.session) this.session.disconnect('IN_GAME_RETURN_TO_LOGIN');
    this._showReloginPrompt('SESSÃO ENCERRADA — REDIRECIONADO PARA TELA DE LOGIN (CLIQUE PARA RECONECTAR)');
  },

  _handleSessionRevoked(err = {}) {
    if (this.scene) { try { this.scene.pauseRendering(); } catch {} }
    if (this.connectionMonitor?.stop) { try { this.connectionMonitor.stop(); } catch {} }
    const code = err.code || '';
    if (code === 'ERR_SESSION_NOT_FOUND' || code === 'ERR_AFK_DISCONNECTED' || err.status === 401) {
      if (this.afkOverlay) this.afkOverlay.style.display = 'none';
      if (this.blockerModal) this.blockerModal.style.display = 'none';
      const msg = err.message || 'Sessão desconectada pelo servidor ou por inatividade.';
      this._showReloginPrompt(`${msg.toUpperCase()} (CLIQUE PARA RECONECTAR)`);
      return;
    }
    this._showBlockerModal(err);
  },

  _showBlockerModal(_err) {
    if (this.loadingScreen) this.loadingScreen.style.display = 'none';
    if (this.blockerModal) this.blockerModal.style.display = 'flex';
  }
};
