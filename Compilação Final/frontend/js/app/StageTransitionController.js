// frontend/js/app/StageTransitionController.js
// Protocol/UI/Scene wiring, Login -> CharSelect -> World Level 3D transitions, loading fades & session revocation UI.

import { AionProtocolClient } from '../net/AionProtocolClient.js?v=etapa8';
import { CryUiRenderer } from '../ui/CryUiRenderer.js?v=etapa8';
import { WorldStreamingManager } from '../scene/WorldStreamingManager.js?v=phase8';
import { AnimState } from '../scene/AnimationController.js';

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
          for (const r of (ev.results || [])) {
            const isCrit = Number(r.attackStatus) < 0;
            const isDodge = r.attackStatus === 0 || r.attackStatus === 1;
            const isParry = r.attackStatus === 2 || r.attackStatus === 3;
            const isBlock = r.attackStatus === 4 || r.attackStatus === 5;
            const isResist = r.attackStatus === 6 || r.attackStatus === 7;
            const label = isDodge ? 'Desvio' : isParry ? 'Aparo' : isBlock ? 'Bloqueio' : isResist ? 'Resistiu' : String(r.damage || 0);
            const kind = (isDodge || isParry || isBlock || isResist) ? 'status' : (isCrit ? 'crit' : 'hit');
            this.scene?.spawnCombatText?.({ text: label, objectId: ev.targetId, kind });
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
          }
        },
        onCastSpell: (ev) => {
          this.cryUi?.handleCastSpell?.(ev);
          if (!this.protocolClient?.selectedChar?.objectId || ev.effectorId === this.protocolClient.selectedChar.objectId) {
            this.scene?.animationController?.playUpperBodyAction?.('CAST', 0.14);
          }
        },
        onCastSpellResult: (ev) => {
          this.cryUi?.handleCastSpellResult?.(ev);
          this.scene?.soundBridge?.triggerMood?.('combat', 12.0);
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
        onMailUpdate: () => this.cryUi?.refreshOpenGameplayWindows?.('mail'),
        onBrokerUpdate: () => this.cryUi?.refreshOpenGameplayWindows?.('broker'),
        onSiegeUpdate: () => this.cryUi?.refreshOpenGameplayWindows?.('siege'),
        onPlayerSpawn: (spawnEv) => {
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
          if (this.scene) this.scene.serverGameTimeMinutes = gameTimeMin;
        },
        onQunaBalance: (qunaState) => console.log('[AionProtocol] Quna Balance:', qunaState?.paidQuna || '0')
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
          this.protocolClient?.sendMove(ax, ay, az, h, txMask, ax, ay, az, glideFlag, 0);
        }
        this.cryUi?.updateWorldCoords?.(ax, ay, az);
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
          this._lastCharSelectCamKey = null;
          this._lastCharMeshKey = null;
          this.scene?.setWorldStreamer?.(null);
          if (this._loginSceneData && this.scene) {
            this.scene.setWasmSceneData(this._loginSceneData);
          }
        }
      });
      this.cryUi.onEnterCharSelect = (chars, selChar) => {
        this._transitionToCharSelectScene(chars, selChar).catch((err) => {
          console.warn('[AION WEB PORT] Char select 3D notice:', err?.message || err);
        });
      };
      this.cryUi.onUpdateCharPreview = (previewChar) => {
        this._transitionToCharSelectScene(this.protocolClient?.characters || [], previewChar).catch((err) => {
          console.warn('[AION WEB PORT] Char preview 3D notice:', err?.message || err);
        });
      };
      if (typeof window !== 'undefined') {
        window.__aionReloadUiXml = (virtualPath) => this.cryUi?.reloadActiveUiXml?.(virtualPath);
      }
      this._loginSceneData = mergedSceneData;
      return this.cryUi.renderLoginScreen(mergedSceneData.uiScreens.login.tree);
    }
    return Promise.resolve();
  },

  async _transitionToCharSelectScene(_chars, selChar) {
    if (!this.wasmClient || !this.scene) return;
    this._resetAfkTimer?.();
    this.scene.setWorldStreamer?.(null);
    const isDark = Number(selChar?.race) === 1;
    const camName = isDark ? 'Camera_Select_Dark' : 'Camera_Select_Light';
    const envName = isDark ? 'CH_Select_DF' : 'CH_CL_Select_LF';
    const animMode = selChar?._isCreate ? AnimState.CREATE_IDLE : AnimState.LOBBY_IDLE;
    const visSig = Array.isArray(selChar?.visibleItems)
      ? selChar.visibleItems.map((v) => Number(v?.itemId) || 0).filter(Boolean).join(',')
      : '';
    const appObj = selChar?.appearance || {};
    const meshKey = `${camName}:${animMode}:${selChar?.objectId ?? 'preview'}:${selChar?._defaultEmpty ? 'empty' : 'char'}:${selChar?.race ?? 0}:${selChar?.gender ?? 1}:${selChar?.classId ?? 1}:${appObj.face || 1}:${appObj.hair || 1}:${selChar?._armorMode || 'default'}:${visSig}`;
    if (this._lastCharMeshKey === meshKey && this._lastCharSelectCamKey) {
      this.scene.updateLocalCharacterAppearance?.(appObj);
      return;
    }
    const key = `${meshKey}:${appObj.skinRGB || 0}:${appObj.hairRGB || 0}:${appObj.height || 1}`;
    if (this._lastCharSelectCamKey === key) return;
    this._lastCharSelectCamKey = key;
    this._lastCharMeshKey = meshKey;

    const loadPcModelForLobby = async () => {
      if (!selChar || selChar._defaultEmpty) return null;
      try {
        const skinned = await this.wasmClient.loadSkinnedCharacterAsync?.({
          race: selChar.race ?? 0,
          gender: selChar.gender ?? 1,
          classId: selChar.classId ?? 1,
          visibleItems: selChar.visibleItems || [],
          animState: animMode,
          scale: 0.01,
          appearance: selChar.appearance || null
        });
        if (skinned?.ok && skinned.slots?.length > 0) {
          const hVal = Number(selChar.appearance?.height);
          skinned.heightScale = (Number.isFinite(hVal) && hVal >= 0.7 && hVal <= 1.3) ? hVal : 1.0;
          return { skinned };
        }
      } catch {}
      const fallback = await this.wasmClient.resolveEntityMeshAsync?.({
        isNpc: false,
        race: selChar.race ?? 0,
        gender: selChar.gender ?? 1,
        visibleItems: selChar.visibleItems || []
      });
      return fallback ? { staticModel: fallback } : null;
    };

    const [selectScene, pcResult] = await Promise.all([
      this.wasmClient.loadLevelSceneAssets('login', () => {}, {
        cameraName: camName,
        timeEnvName: envName
      }),
      loadPcModelForLobby()
    ]);
    if (this.cryUi?._currentScreenMode !== 'char_select' && this.cryUi?._currentScreenMode !== 'char_create') return;
    const anchor = selectScene?.charSelectAnchors?.[isDark ? 'dark' : 'light'] || null;
    const worldProps = [...(selectScene?.worldProps || [])];
    let animationSystem = null;
    if (anchor && pcResult?.skinned) {
      animationSystem = pcResult.skinned;
    } else if (anchor && pcResult?.staticModel) {
      const yaw = Number.isFinite(anchor.yawRad) ? anchor.yawRad : Math.PI;
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const charMat = new Float32Array([
        c, 0, -s, 0,
        0, 1,  0, 0,
        s, 0,  c, 0,
        anchor.pos[0], anchor.pos[1], anchor.pos[2], 1
      ]);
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
        charAnchorYaw: anchor?.yawRad ?? Math.PI,
        animRace: selChar?.race ?? 0,
        animGender: selChar?.gender ?? 1,
        animClassId: selChar?.classId ?? 1,
        animState: animMode
      });
    }
  },

  async _transitionToWorldLevel(spawnEv) {
    if (!spawnEv || !this.wasmClient || !this.scene) return;
    this._worldTransitionInProgress = true;
    this._resetAfkTimer?.();
    try {
      this._lastCharSelectCamKey = null;
      if (typeof window !== 'undefined') window.__aionWorldTransitionDone = false;
      const worldId = spawnEv.worldId || 0;
      const levelName = await this.wasmClient.resolveWorldLevelName(worldId);
      this.loadingScreenManager?.showForLevel?.(
        this.wasmClient,
        levelName || 'ci',
        `CARREGANDO ${(levelName || 'MUNDO').toUpperCase()}...`
      );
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
      this.loadingScreenManager?.setProgress?.(42, `CARREGANDO TERRENO DE ${levelName.toUpperCase()}...`);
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
            appearance: selChar.appearance || null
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
      this.loadingScreenManager?.setProgress?.(78, `INICIALIZANDO OBJETOS E SHADERS (${levelName.toUpperCase()})...`);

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
            vramBudgetMb: this.graphicsProfileManager?.webSettings?.vramBudgetMb
          })
        : null;

      const rawSpawnZ = Number(spawnEv.z);
      let sampledGroundY = Number.isFinite(rawSpawnZ) ? rawSpawnZ : 0;
      if (streamer) {
        await streamer.preloadNear([spawnCryX, sampledGroundY, spawnWz], 150, 72);
        streamer.update([spawnCryX, sampledGroundY, spawnWz]);
        const h = streamer.sampleHeight(spawnCryX, spawnWz);
        if (Number.isFinite(h) && h > 0.1 && (!Number.isFinite(rawSpawnZ) || Math.abs(rawSpawnZ) < 0.01 || Math.abs(h - rawSpawnZ) <= 2.5)) {
          sampledGroundY = h;
        }
        streamer.updatePhysicsAround?.([spawnCryX, sampledGroundY, spawnWz]);
        this.scene.setWorldStreamer?.(streamer);
      } else {
        this.scene.setWorldStreamer?.(null);
      }

      const filteredProps = (worldScene?.worldProps || []).filter(
        (p) => !/collision_wall|walk_obstacle|occluder/i.test(p?.name || '')
      );
      const yawRad = ((Number(spawnEv.heading) || 0) * (Math.PI * 2.0)) / 120.0;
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
      this.scene.currentLevelName = levelName;
      this.scene.setWasmWorldOrigin(spawnEv, selChar.objectId);
      if (hasLevelData) {
        this.scene.elevation = 8.0;
        this.scene.distance = 9.0;
        this.scene.azimuth = 250.0;
      }
      this.loadingScreenManager?.setProgress?.(100, `${levelName.toUpperCase()} PRONTO`);
      this.canvas?.focus?.();
      if (typeof window !== 'undefined') window.__aionWorldTransitionDone = true;
    } finally {
      this._worldTransitionInProgress = false;
      this.loadingScreenManager?.hide?.();
      this._resetAfkTimer?.();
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

  handleSessionRedirectToLogin(msg = {}) {
    console.log('[Aion Web] Session isolated exit -> Redirecting to Login screen:', msg);
    this.cryUi?.dismissReviveDialog?.();
    if (this.scene) this.scene.pauseRendering();
    if (this.session) this.session.disconnect('IN_GAME_RETURN_TO_LOGIN');
    if (this.loadingScreen) {
      this.loadingScreen.classList.remove('fading');
      this.loadingScreen.style.display = 'flex';
    }
    this._setProgress(100, 'SESSÃO ENCERRADA — REDIRECIONADO PARA TELA DE LOGIN (CLIQUE PARA RECONECTAR)');
    if (this.loadingScreen && !this._reloginListenerAttached) {
      this._reloginListenerAttached = true;
      this.loadingScreen.addEventListener('click', () => {
        if (this.session && !this.session.sessionId) this._continueStartup();
      });
    }
  },

  _handleSessionRevoked(err = {}) {
    if (this.scene) {
      try { this.scene.pauseRendering(); } catch {}
    }
    if (this.connectionMonitor && typeof this.connectionMonitor.stop === 'function') {
      try { this.connectionMonitor.stop(); } catch {}
    }
    const code = err.code || '';
    if (code === 'ERR_SESSION_NOT_FOUND' || code === 'ERR_AFK_DISCONNECTED' || err.status === 401) {
      if (this.afkOverlay) this.afkOverlay.style.display = 'none';
      if (this.blockerModal) this.blockerModal.style.display = 'none';
      if (this.loadingScreen) {
        this.loadingScreen.classList.remove('fading');
        this.loadingScreen.style.display = 'flex';
      }
      const msg = err.message || 'Sessão desconectada pelo servidor ou por inatividade.';
      this._setProgress(100, `${msg.toUpperCase()} (CLIQUE PARA RECONECTAR)`);
      if (this.loadingScreen && !this._reloginListenerAttached) {
        this._reloginListenerAttached = true;
        this.loadingScreen.addEventListener('click', () => {
          if (this.session && !this.session.sessionId && !this._startupInProgress) {
            this._continueStartup();
          }
        });
      }
      return;
    }
    this._showBlockerModal(err);
  },

  _showBlockerModal(_err) {
    if (this.loadingScreen) this.loadingScreen.style.display = 'none';
    if (this.blockerModal) this.blockerModal.style.display = 'flex';
  }
};
