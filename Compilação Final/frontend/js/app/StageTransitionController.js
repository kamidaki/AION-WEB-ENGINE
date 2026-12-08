// frontend/js/app/StageTransitionController.js
// Protocol/UI/Scene wiring, Login -> CharSelect -> World Level 3D transitions, loading fades & session revocation UI.

import { AionProtocolClient } from '../net/AionProtocolClient.js?v=etapa8';
import { CryUiRenderer } from '../ui/CryUiRenderer.js?v=etapa8';
import { WorldStreamingManager } from '../scene/WorldStreamingManager.js?v=phase8';
import { AnimState } from '../scene/AnimationController.js';
import { renderAionNameplateRgba } from '../scene/NameplateCanvasRenderer.js';
import {
  LobbyStageCache,
  CLASS_CAM_TOKEN,
  resolveClassShowcaseArmorSets,
  resolveClassShowcaseAppearance,
  buildClassShowcaseVisibleItems,
  buildClassPartnerWorldProps,
  playCharSelectPresentation
} from './LobbyStageCache.js';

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
        onPlayerStats: (stats) => this.cryUi?.updatePlayerStats?.(stats),
        onTargetChanged: (tgt, ev) => {
          this.cryUi?.updateTargetFrame?.(tgt, ev);
          this.scene?.setSelectedTargetDecal?.(tgt);
        },
        onServerPositionCorrection: (ev) => this.scene?.setWasmWorldOrigin?.(ev),
        onChatMessage: (msg) => this.cryUi?.appendChatMessage?.(msg),
        onAttack: (ev) => {
          this.scene?.soundBridge?.triggerMood?.('combat', 12.0);
          const tgtSt = ev.targetId ? this.scene?._remoteSnapshotState?.get(Number(ev.targetId)) : null;
          if (tgtSt) {
            this.scene?.vfxSystem?.spawnSkillBurst?.([tgtSt.wx, tgtSt.wy, tgtSt.wz], { bucket: 'gold', count: 12, durationSec: 0.75, radius: 0.65, size: 0.7 });
          }
          const tgtName = this.protocolClient?.selectedTarget?.name || 'alvo';
          for (const r of (ev.results || [])) {
            const isCrit = Number(r.attackStatus) < 0;
            const isDodge = r.attackStatus === 0 || r.attackStatus === 1;
            const isParry = r.attackStatus === 2 || r.attackStatus === 3;
            const isBlock = r.attackStatus === 4 || r.attackStatus === 5;
            const isResist = r.attackStatus === 6 || r.attackStatus === 7;
            const label = isDodge ? 'Desvio' : isParry ? 'Aparo' : isBlock ? 'Bloqueio' : isResist ? 'Resistiu' : String(r.damage || 0);
            const kind = (isDodge || isParry || isBlock || isResist) ? 'status' : (isCrit ? 'crit' : 'hit');
            this.scene?.spawnCombatText?.({ text: label, objectId: ev.targetId, kind });
            if (this.scene) this.scene._combatStanceUntilMs = performance.now() + 6000;
            if (this.protocolClient?.selectedChar?.objectId && Number(ev.targetId) === Number(this.protocolClient.selectedChar.objectId) && Number(r.damage) > 0) {
              this.scene?.animationController?.playUpperBodyAction?.('HIT_REACTION', 0.08);
            }
            if (Number(r.damage) > 0) {
              this.cryUi?.appendChatMessage?.({
                message: isCrit
                  ? `Acerto Crítico! Você causou ${r.damage} de dano crítico em ${tgtName}.`
                  : `Você causou ${r.damage} de dano em ${tgtName}.`
              });
            }
          }
        },
        onAttackStatus: (ev) => {
          const val = Number(ev.value || 0);
          if (val !== 0) {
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
          const isHealOrHoly = /heal|buff/i.test(String(tpl?.subType || ''));
          if (!this.protocolClient?.selectedChar?.objectId || ev.effectorId === this.protocolClient.selectedChar.objectId) {
            this.scene?.animationController?.playUpperBodyAction?.('CAST', 0.14);
            if (this.scene?.charPos) {
              this.scene.vfxSystem?.spawnSkillBurst?.(this.scene.charPos, {
                bucket: isHealOrHoly ? 'gold' : 'magic',
                count: 14,
                durationSec: Math.max(0.9, (Number(ev.castDurationMs) || 900) / 1000),
                radius: 0.75,
                size: 0.85
              });
            }
          }
        },
        onCastSpellResult: (ev) => {
          this.cryUi?.handleCastSpellResult?.(ev);
          this.scene?.soundBridge?.triggerMood?.('combat', 12.0);
          const tpl = this.wasmClient?.lookupSkillById?.(ev.spellId) || null;
          const isHealOrBuff = /heal|buff/i.test(String(tpl?.subType || ''));
          const rawNm = (tpl?.desc && this.wasmClient?.lookupString?.(tpl.desc)) || tpl?.name || `Habilidade #${ev.spellId}`;
          const cleanNm = (this.cryUi?._cleanDisplayText?.(rawNm) || rawNm).replace(/\s+(?:eu|i)$/i, ' I');
          const tgtSt = ev.targetId ? this.scene?._remoteSnapshotState?.get(Number(ev.targetId)) : null;
          const fxPos = tgtSt ? [tgtSt.wx, tgtSt.wy, tgtSt.wz] : (this.scene?.charPos || null);
          if (fxPos) {
            this.scene?.vfxSystem?.spawnSkillBurst?.(fxPos, {
              bucket: isHealOrBuff ? 'gold' : 'magic',
              count: 22,
              durationSec: 1.35,
              radius: 0.95,
              size: 1.05
            });
          }
          if (!this.protocolClient?.selectedChar?.objectId || ev.effectorId === this.protocolClient.selectedChar.objectId) {
            if (this.scene) this.scene._combatStanceUntilMs = performance.now() + 6000;
            this.scene?.animationController?.playUpperBodyAction?.('SKILL_IMPACT', 0.10);
            this.cryUi?.appendChatMessage?.({ message: `Você usou ${cleanNm}.` });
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
        onDie: (ev) => {
          this.scene?.soundBridge?.triggerMood?.('death', 10.0);
          this.scene?.animationController?.setState?.('DIE');
          this.cryUi?.handleDieEvent?.(ev);
        },
        onInventoryUpdate: () => {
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
        onQuestUpdate: () => {
          this.cryUi?.refreshQuestTracker?.();
          this.cryUi?.refreshOpenGameplayWindows?.('quests');
        },
        onNearbyQuests: () => {
          if (this.scene) this.scene._nearbyQuestsMap = this.protocolClient?.nearbyQuests || null;
          this.cryUi?.refreshQuestTracker?.();
          this.cryUi?.refreshOpenGameplayWindows?.('quests');
        },
        onLootUpdate: (loot) => this.cryUi?.handleLootUpdate?.(loot),
        onTradeList: (shop) => this.cryUi?.handleTradeList?.(shop),
        onPlayMovie: (mv) => this.scene?.startCryMovieCutscene?.(mv),
        onQuestionWindow: (q) => this.cryUi?.showQuestionModal?.(q),
        onCloseQuestionWindow: () => this.cryUi?.dismissQuestionModal?.(),
        onGroupUpdate: (grp) => this.cryUi?.updateGroupPartyPanel?.(grp),
        onAllianceUpdate: (aln) => this.cryUi?.updateAlliancePanel?.(aln),
        onLegionUpdate: () => this.cryUi?.refreshOpenGameplayWindows?.('legion'),
        onFriendUpdate: () => this.cryUi?.refreshOpenGameplayWindows?.('friends'),
        onMailUpdate: () => { this.cryUi?.refreshOpenGameplayWindows?.('mail'); this.cryUi?.refreshStartBarConditions?.(); },
        onFlyTime: () => this.cryUi?.refreshFlyGaugeHud?.(),
        onVersionDllState: () => { this.cryUi?.refreshStartBarConditions?.(); this.cryUi?.refreshFlyGaugeHud?.(); },
        onBrokerUpdate: () => this.cryUi?.refreshOpenGameplayWindows?.('broker'),
        onSiegeUpdate: () => this.cryUi?.refreshOpenGameplayWindows?.('siege'),
        onPlayerSpawn: (spawnEv) => {
          const sameMap = Boolean(spawnEv?.worldId && Number(spawnEv.worldId) === Number(this._activeWorldId) && this.scene?.worldStreamer && !this._worldTransitionInProgress);
          if (sameMap) {
            this.scene.relocateWithinCurrentWorld?.(spawnEv, this.protocolClient?.selectedChar?.objectId);
            return;
          }
          this.scene?.setWasmWorldOrigin?.(spawnEv, this.protocolClient?.selectedChar?.objectId);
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
          if (this.scene) {
            this.scene.serverGameTimeMinutes = gameTimeMin;
            this.scene.serverGameTimeReceivedAtMs = Date.now();
          }
        },
        onQunaBalance: () => this.cryUi?.refreshOpenGameplayWindows?.('inventory')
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
        const ent = hit?.entity || null;
        const objId = Number(ent?.objectId || ent?.serverObjId || 0);
        if (!objId || !this.protocolClient) return;
        this.protocolClient.sendTargetSelect?.(objId, false);
        if (ent?.hpPercent !== undefined && Number(ent.hpPercent) <= 0) {
          this.protocolClient.sendStartLoot?.(objId, 2);
        } else {
          this.protocolClient.sendShowDialog?.(objId);
        }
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
          this.loadingScreenManager?.playStageTransition?.(340);
          this._lastCharSelectCamKey = null;
          this._lastCharMeshKey = null;
          this._lastLobbyStage = null;
          this._lobbyCamerasByName = null;
          this._lobbyCache?.disposeAll?.(this.wasmClient);
          if (this.scene?.animationController) this.scene.animationController.speed = 1.0;
          this.scene?.setWorldStreamer?.(null);
          if (this._loginSceneData && this.scene) {
            this.scene.setWasmSceneData(this._loginSceneData);
          }
        }
      });
      this.cryUi.onStageTransitionBegin = (ms = 240) => {
        this.loadingScreenManager?.playStageTransition?.(ms);
      };
      this.cryUi.onReturnToCharSelect = () => {
        this.loadingScreenManager?.playStageTransition?.(300);
        this._activeWorldId = 0;
        this._lastCharSelectCamKey = null;
        this._lastCharMeshKey = null;
        this._lastLobbyStage = null;
        this.wasmClient?.module?._aion_phys_reset?.();
        if (this.scene) {
          this.scene.freeCameraEnabled = false;
          this.scene.wasmWorldOrigin = null;
          this.scene.moveDestination = null;
          this.scene.setWorldStreamer?.(null);
          this.scene.disposeRemoteEntityCaches?.();
          if (this.scene.animationController) this.scene.animationController.speed = 1.0;
        }
      };
      this.cryUi.onEnterCharSelect = (chars, selChar, opts = null) => {
        if (!opts?.switchOnly) {
          this.loadingScreenManager?.playStageTransition?.(240);
        }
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
        const isPt = /^bra$/i.test(this.wasmClient?.clientConfig?.activeLanguage || '');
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

  _buildCryEntityMatrix(pos, anglesDeg = [0, 0, 0]) {
    const px = Number(pos?.[0]) || 0;
    const py = Number(pos?.[1]) || 0;
    const pz = Number(pos?.[2]) || 0;
    const pitch = ((Number(anglesDeg?.[0]) || 0) * Math.PI) / 180.0;
    const roll = ((Number(anglesDeg?.[1]) || 0) * Math.PI) / 180.0;
    const yaw = ((Number(anglesDeg?.[2]) || 0) * Math.PI) / 180.0;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const cr = Math.cos(roll), sr = Math.sin(roll);
    // CryEngine Z-Y-X rotation mapped to Web coords (x_web = x_cry, y_web = z_cry, z_web = -y_cry)
    // Yaw around +Y_web, Pitch around +X_web, Roll around -Z_web
    const m00 = cy * cr + sy * sp * sr;
    const m01 = cp * sr;
    const m02 = -sy * cr + cy * sp * sr;
    const m10 = -cy * sr + sy * sp * cr;
    const m11 = cp * cr;
    const m12 = sy * sr + cy * sp * cr;
    const m20 = sy * cp;
    const m21 = -sp;
    const m22 = cy * cp;
    return new Float32Array([
      m00, m01, m02, 0,
      m10, m11, m12, 0,
      m20, m21, m22, 0,
      px,  py,  pz,  1
    ]);
  },

  async _loadAnimatedShowcaseNpcAsync({ cgfPath, cafPath, calPath, pos, anglesDeg, label = 'showcase' }) {
    if (!this.wasmClient || !cgfPath) return [];
    const locateList = [cgfPath, cafPath, calPath].filter(Boolean);
    await this.wasmClient.locateAndMountMissingPaks?.(locateList);
    try {
      const animRes = await this.wasmClient.initAnimationSystem({
        skeletonPath: cgfPath,
        cafPath: cafPath || cgfPath.replace(/\.cgf$/i, '_nidle_001_loop.caf'),
        calPath: calPath || cgfPath.replace(/\.cgf$/i, '.cal'),
        slots: [{ slot: 0, path: cgfPath, scale: 0.01 }],
        useNewInstance: true,
        cpuSkin: false
      });
      if (animRes?.slots?.length > 0) {
        const modelMatrix = this._buildCryEntityMatrix(pos, anglesDeg);
        return animRes.slots.map((sl, idx) => {
          if (sl.materialBundle) sl.materialBundle.twoSided = true;
          if (Array.isArray(sl.submeshes)) {
            for (const sm of sl.submeshes) {
              if (sm?.materialBundle) sm.materialBundle.twoSided = true;
            }
          }
          return {
            id: `showcase_${label}_${idx}`,
            name: cgfPath,
            label,
            mesh: {
              vertices: sl.vertices || new Float32Array(0),
              skinned64: sl.skinned64 || null,
              indices: sl.indices,
              submeshes: sl.submeshes || null,
              material: sl.materialBundle || {}
            },
            materialBundle: sl.materialBundle,
            modelMatrix,
            isCga: true,
            animHandle: animRes.instanceHandle >>> 0,
            animDuration: animRes.duration || 4.0,
            bonePalette: animRes.bonePalette || null,
            unlit: false,
            alphaTest: sl.materialBundle?.alphaTest || 0.0,
            opacity: 1.0
          };
        });
      }
    } catch (err) {
      console.warn(`[AION WEB PORT] Showcase NPC anim fallback (${label}):`, err?.message || err);
    }
    return [];
  },

  async _transitionToCharSelectScene(_chars, selChar, opts = null) {
    if (!this.wasmClient || !this.scene) return;
    this._lobbyCache ||= new LobbyStageCache();
    this._resetAfkTimer?.();
    this.scene.setWorldStreamer?.(null);
    const isDark = Number(selChar?.race) === 1;
    const isCreate = Boolean(selChar?._isCreate);
    const createStep = isCreate ? Number(selChar?._createStep || 3) : 0;

    const getCachedStageScene = async (camName, envName) => {
      const cached = this._lobbyCache.getStageScene(camName, envName);
      if (cached) return cached;
      const loaded = await this.wasmClient.loadLevelSceneAssets('login', () => {}, {
        cameraName: camName,
        timeEnvName: envName
      });
      if (loaded) this._lobbyCache.setStageScene(camName, envName, loaded);
      return loaded;
    };

    // Stage 4A: Select Faction (Race_New — shattered Tower of Eternity + animated winged LFLT_Login01 & DMRB_Login01)
    if (isCreate && createStep === 1) {
      const raceChosen = Boolean(selChar?._raceChosen);
      const camName = !raceChosen
        ? 'Camera_Race_Center'
        : (isDark ? 'Camera_Race_Dark_New' : 'Camera_Race_Light_New');
      const camLower = camName.toLowerCase();
      if (this._lastLobbyStage === 'race' && this._lobbyCamerasByName?.[camLower]) {
        this._lastCharSelectCamKey = `race:${camName}`;
        this.scene.setCameraPresetSmooth?.(this._lobbyCamerasByName[camLower], 0.45);
        return;
      }
      const transitionGen = (this._charSelectTransitionGen = (this._charSelectTransitionGen || 0) + 1);
      this._lastCharSelectCamKey = `race:${camName}`;
      this._lastCharMeshKey = `race:${camName}`;
      this._lastLobbyStage = 'race';
      const raceScene = await getCachedStageScene(camName, 'Race_New');
      if (transitionGen !== this._charSelectTransitionGen) return;
      if (this.cryUi?._currentScreenMode !== 'char_create') return;
      this._lobbyCamerasByName = raceScene?.camerasByName || {};
      if (!this._lobbyCache.raceShowcaseProps && this._lobbyCache._racePrewarmPromise) {
        await this._lobbyCache._racePrewarmPromise;
      }
      let flatShowcase = this._lobbyCache.raceShowcaseProps;
      if (!flatShowcase) {
        const showcaseDefs = (raceScene?.raceShowcaseEntities?.length > 0)
          ? raceScene.raceShowcaseEntities
          : [
              { side: 'light', pos: [1238.9103, 267.78354, -1102.6149], anglesDeg: [8.517, -2.919, -71.217], modelPath: 'objects/npc/login_object/lflt_login01.cgf' },
              { side: 'dark', pos: [1239.6874, 268.56662, -1100.0267], anglesDeg: [0, 0, -94], modelPath: 'objects/npc/login_object/dmrb_login01.cgf' }
            ];
        const loadedShowcase = await Promise.all(showcaseDefs.map((sd) => this._loadAnimatedShowcaseNpcAsync({
          cgfPath: sd.modelPath,
          cafPath: sd.modelPath.replace(/\.cgf$/i, '_nidle_001_loop.caf'),
          calPath: sd.modelPath.replace(/\.cgf$/i, '.cal'),
          pos: sd.pos,
          anglesDeg: sd.anglesDeg,
          label: `race_${sd.side}`
        })));
        flatShowcase = loadedShowcase.flat();
        this._lobbyCache.raceShowcaseProps = flatShowcase;
      }
      if (transitionGen !== this._charSelectTransitionGen || this.cryUi?._currentScreenMode !== 'char_create') return;
      const worldProps = [...(raceScene?.worldProps || []), ...flatShowcase];
      if (raceScene?.cameraPreset) {
        this.scene.setWasmSceneData({
          ...raceScene,
          worldProps,
          animationSystem: null,
          preserveAnimInstances: true
        });
      }
      return;
    }

    let camName = isDark ? 'Camera_Select_Dark' : 'Camera_Select_Light';
    let envName = 'CH_CL_Select_LF';
    let stageTag = 'select';
    if (isCreate && createStep === 2) {
      const clsToken = CLASS_CAM_TOKEN[Number(selChar?.classId)] || 'Fighter';
      const gTok = Number(selChar?.gender) === 0 ? 'M' : 'F';
      const raceTok = isDark ? 'Dark' : 'Light';
      const effGender = (clsToken === 'Lumines') ? 'F' : gTok;
      camName = `Camera_${raceTok}_${clsToken}_${effGender}`;
      envName = 'CH_CL_Select_LF';
      stageTag = 'class';
    } else if (isCreate && createStep === 3) {
      camName = isDark ? 'Camera_Custom_Dark' : 'Camera_Custom_Light';
      envName = 'Custom_c27';
      stageTag = 'custom';
    }

    const animMode = stageTag === 'class'
      ? AnimState.CLASS_SHOWCASE
      : (isCreate ? AnimState.CREATE_IDLE : AnimState.LOBBY_IDLE);
    const visSig = Array.isArray(selChar?.visibleItems)
      ? selChar.visibleItems.map((v) => Number(v?.itemId) || 0).filter(Boolean).join(',')
      : '';
    const appObj = selChar?.appearance || {};
    const meshKey = `${stageTag}:${camName}:${animMode}:${selChar?.objectId ?? 'preview'}:${selChar?._defaultEmpty ? 'empty' : 'char'}:${selChar?.race ?? 0}:${selChar?.gender ?? 1}:${selChar?.classId ?? 1}:${appObj.face || 1}:${appObj.hair || 1}:${selChar?._armorMode || 'default'}:${visSig}`;
    if (this._lastCharMeshKey === meshKey && this._lastCharSelectCamKey && this._lastLobbyStage === stageTag) {
      this.scene.updateLocalCharacterAppearance?.(appObj);
      if (stageTag === 'select' && (opts?.isInitialEntry || opts?.switchOnly)) {
        playCharSelectPresentation(this.scene, this.wasmClient, selChar).catch(() => {});
      }
      return;
    }
    const key = `${meshKey}:${appObj.skinRGB || 0}:${appObj.hairRGB || 0}:${appObj.height || 1}`;
    const transitionGen = (this._charSelectTransitionGen = (this._charSelectTransitionGen || 0) + 1);
    this._lastCharSelectCamKey = key;
    this._lastCharMeshKey = meshKey;
    this._lastLobbyStage = stageTag;

    const loadPcModelForLobby = async (raceVal, genderVal, classVal, baseApp, visItems, isPartner = false) => {
      if (!isPartner && (!selChar || selChar._defaultEmpty)) return null;
      if (stageTag === 'select' && !isPartner) {
        const cKey = this._lobbyCache.buildCharCacheKey(selChar);
        const cachedPc = this._lobbyCache.getCharModel(cKey);
        if (cachedPc) return cachedPc;
      } else if (stageTag === 'class') {
        const cachedCls = this._lobbyCache.getClassShowcaseModel(raceVal, genderVal, classVal);
        if (cachedCls) return cachedCls;
      }
      try {
        const effAppearance = await resolveClassShowcaseAppearance(this.wasmClient, stageTag, raceVal, genderVal, classVal, baseApp);
        const armorSetOverride = stageTag === 'class' ? resolveClassShowcaseArmorSets(raceVal, genderVal, classVal) : null;
        const effVisibleItems = stageTag === 'class'
          ? buildClassShowcaseVisibleItems(raceVal, genderVal, classVal)
          : (visItems || []);
        const skinned = await this.wasmClient.loadSkinnedCharacterAsync?.({
          race: raceVal,
          gender: genderVal,
          classId: classVal,
          visibleItems: effVisibleItems,
          animState: animMode,
          scale: 0.01,
          appearance: effAppearance,
          armorMode: isPartner ? null : (selChar._armorMode || null),
          armorSetOverride,
          useNewInstance: true,
          useGpuSkinning: true
        });
        if (skinned?.ok && skinned.slots?.length > 0) {
          const hVal = Number(effAppearance?.height ?? baseApp?.height);
          skinned.heightScale = (Number.isFinite(hVal) && hVal >= 0.7 && hVal <= 1.3) ? hVal : 1.0;
          const out = { skinned };
          if (stageTag === 'select' && !isPartner) {
            this._lobbyCache.setCharModel(this._lobbyCache.buildCharCacheKey(selChar), out, this.wasmClient);
          } else if (stageTag === 'class') {
            this._lobbyCache.setClassShowcaseModel(raceVal, genderVal, classVal, out, this.wasmClient);
          }
          return out;
        }
      } catch {}
      if (isPartner) return null;
      const fallback = await this.wasmClient.resolveEntityMeshAsync?.({
        isNpc: false,
        race: raceVal,
        gender: genderVal,
        visibleItems: visItems || []
      });
      return fallback ? { staticModel: fallback } : null;
    };

    const effRace = selChar?.race ?? 0;
    const effGender = selChar?.gender ?? 1;
    const effClass = selChar?.classId ?? 1;
    const wantPartner = stageTag === 'class' && Number(effClass) !== 19;
    const oppGender = Number(effGender) === 0 ? 1 : 0;

    // Load stage scene, primary hero, and opposite-gender partner concurrently (eliminates 30s sequential stall!)
    const [selectScene, pcResult, oppResult] = await Promise.all([
      getCachedStageScene(camName, envName),
      loadPcModelForLobby(effRace, effGender, effClass, selChar?.appearance, selChar?.visibleItems || [], false),
      wantPartner ? loadPcModelForLobby(effRace, oppGender, effClass, null, selChar?.visibleItems || [], true) : Promise.resolve(null)
    ]);
    if (transitionGen !== this._charSelectTransitionGen) return;
    if (this.cryUi?._currentScreenMode !== 'char_select' && this.cryUi?._currentScreenMode !== 'char_create') return;
    this._lobbyCamerasByName = selectScene?.camerasByName || {};

    let anchor = selectScene?.charSelectAnchors?.[isDark ? 'dark' : 'light'] || null;
    if (stageTag === 'custom') {
      anchor = selectScene?.customAnchors?.[isDark ? 'dark' : 'light'] || anchor;
    } else if (stageTag === 'class' && selectScene?.cameraPreset?.pos && selectScene?.classAnchors) {
      if (Number(effClass) === 20) {
        const bardKey = isDark
          ? (Number(effGender) === 0 ? 'CLASS_POSITION_D26' : 'CLASS_POSITION_D27')
          : (Number(effGender) === 0 ? 'CLASS_POSITION_L26' : 'CLASS_POSITION_L27');
        if (selectScene.classAnchors[bardKey]) anchor = selectScene.classAnchors[bardKey];
      }
      if (!anchor || Number(effClass) !== 20) {
        const cp = selectScene.cameraPreset.pos;
        let best = null;
        let bestD = Infinity;
        const prefix = isDark ? 'CLASS_POSITION_D' : 'CLASS_POSITION_L';
        for (const [k, cand] of Object.entries(selectScene.classAnchors)) {
          if (!k.startsWith(prefix)) continue;
          const d = Math.hypot(cand.pos[0] - cp[0], cand.pos[1] - cp[1], cand.pos[2] - cp[2]);
          if (d < bestD) { bestD = d; best = cand; }
        }
        if (best) anchor = best;
      }
    }

    if (stageTag === 'custom' && selectScene?.camerasByName) {
      const fullKey = (isDark ? 'camera_custom_dark' : 'camera_custom_light');
      const zoomKey = (isDark ? 'camera_custom_zoomin_dark' : 'camera_custom_zoomin_light');
      this.scene._customCameraPair = {
        full: selectScene.camerasByName[fullKey] || selectScene.cameraPreset,
        zoom: selectScene.camerasByName[zoomKey] || selectScene.cameraPreset,
        zoomT: 0
      };
    } else {
      this.scene._customCameraPair = null;
    }

    const worldProps = [...(selectScene?.worldProps || [])];
    let animationSystem = null;
    let effectiveAnchorYaw = anchor?.yawRad ?? Math.PI;
    if (stageTag === 'class' && anchor && selectScene?.cameraPreset?.pos) {
      const dxC = selectScene.cameraPreset.pos[0] - anchor.pos[0];
      const dzC = selectScene.cameraPreset.pos[2] - anchor.pos[2];
      effectiveAnchorYaw = Math.atan2(dxC, dzC);
      const oppSkinned = oppResult?.skinned || null;
      if (oppSkinned?.ok && oppSkinned.slots?.length > 0) {
        const distC = Math.hypot(dxC, dzC) || 1.0;
        let backPos = [
          anchor.pos[0] - (dxC / distC) * 0.48 + (dzC / distC) * 0.18,
          anchor.pos[1],
          anchor.pos[2] - (dzC / distC) * 0.48 - (dxC / distC) * 0.18
        ];
        if (Number(effClass) === 20 && selectScene?.classAnchors) {
          const oppKey = isDark
            ? (Number(oppGender) === 0 ? 'CLASS_POSITION_D26' : 'CLASS_POSITION_D27')
            : (Number(oppGender) === 0 ? 'CLASS_POSITION_L26' : 'CLASS_POSITION_L27');
          if (selectScene.classAnchors[oppKey]?.pos) backPos = selectScene.classAnchors[oppKey].pos;
        }
        const partnerYawDeg = ((effectiveAnchorYaw + Math.PI * 0.85) * 180) / Math.PI;
        const partnerMat = this._buildCryEntityMatrix(backPos, [0, 0, partnerYawDeg]);
        worldProps.push(...buildClassPartnerWorldProps(oppSkinned, partnerMat));
      }
    }
    if (anchor && pcResult?.skinned) {
      animationSystem = pcResult.skinned;
    } else if (anchor && pcResult?.staticModel) {
      const charMat = this._buildCryEntityMatrix(anchor.pos, [0, 0, (effectiveAnchorYaw * 180) / Math.PI]);
      const parts = Array.isArray(pcResult.staticModel.parts)
        ? pcResult.staticModel.parts
        : (pcResult.staticModel.mesh ? [pcResult.staticModel] : []);
      parts.forEach((part, idx) => {
        if (!part?.mesh) return;
        worldProps.push({
          id: `char_select_pc_${idx}`,
          name: part.path || 'pc.cgf',
          label: selChar.name || 'Character',
          mesh: part.mesh,
          materialBundle: part.materialBundle,
          modelMatrix: charMat,
          unlit: false,
          alphaTest: part.mesh.material?.alphaTest || 0.0,
          opacity: 1.0
        });
      });
    }
    if (selectScene?.cameraPreset) {
      this.scene.setWasmSceneData({
        ...selectScene,
        worldProps,
        animationSystem,
        charAnchorPos: anchor?.pos || null,
        charAnchorYaw: effectiveAnchorYaw,
        animRace: effRace,
        animGender: effGender,
        animClassId: effClass,
        animState: animMode,
        preserveAnimInstances: true
      });
      if (stageTag === 'class') {
        // Class Selection uses fixed static combat-ready poses with zero looped presentation sound (Item 2E)
        this.scene.soundBridge?.stopAmbientSpots?.();
        if (this.scene.animationController) this.scene.animationController.speed = 0.0;
      } else if (stageTag === 'select') {
        if (this.scene.animationController) this.scene.animationController.speed = 1.0;
        playCharSelectPresentation(this.scene, this.wasmClient, selChar).catch(() => {});
        // Silently prewarm Race_New + Elyos/Asmodian showcase NPCs so clicking Create transitions instantaneously (QA-04)
        this._lobbyCache.prewarmRaceStageInBackground(this.wasmClient, (d) => this._loadAnimatedShowcaseNpcAsync(d));
      } else if (this.scene.animationController) {
        this.scene.animationController.speed = 1.0;
      }
    }
  },

  async _transitionToWorldLevel(spawnEv) {
    if (!spawnEv || !this.wasmClient || !this.scene) return;
    const zoneLoadStartMs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    this._worldTransitionInProgress = true;
    this.scene._suspendLivingPhysics = true;
    this._resetAfkTimer?.();
    try {
      this._lastCharSelectCamKey = null;
      this._lastCharMeshKey = null;
      this._lastLobbyStage = null;
      this.scene._customCameraPair = null;
      this._lobbyCache?.disposeAll?.(this.wasmClient);
      if (this.scene.animationController) this.scene.animationController.speed = 1.0;
      if (typeof window !== 'undefined') window.__aionWorldTransitionDone = false;
      this.scene.setWorldStreamer?.(null);
      this.scene.disposeRemoteEntityCaches?.();
      this.wasmClient.module?._aion_phys_reset?.();
      const worldId = spawnEv.worldId || 0;
      const levelName = await this.wasmClient.resolveWorldLevelName(worldId);
      const isPt = /^bra$/i.test(this.wasmClient?.clientConfig?.activeLanguage || '');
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
      if (this.scene) {
        this.scene._suspendLivingPhysics = false;
        this.scene._drainRemoteModelQueue?.();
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
      this.loadingScreen.classList.add('fading');
      setTimeout(() => {
        this.loadingScreen.style.display = 'none';
      }, 1200);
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
