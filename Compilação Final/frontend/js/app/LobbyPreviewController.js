// frontend/js/app/LobbyPreviewController.js
// Fast zero-teardown Login/CharSelect/Race/Class/Customizer 3D stage orchestrator.
// Caches one hall stage per faction, hot-swaps dynamic actors in VRAM, prewarms roster & classes,
// preserves authentic native CLASS_Position anchors + create poses, and surgical-swaps hair/face slots.

import { AnimState } from '../scene/AnimationController.js';
import {
  LobbyStageCache,
  CLASS_CAM_TOKEN,
  resolveClassShowcaseArmorSets,
  resolveClassShowcaseAppearance,
  buildClassShowcaseVisibleItems,
  buildClassPartnerWorldProps,
  playCharSelectPresentation
} from './LobbyStageCache.js';

const PREWARM_CLASS_ORDER = [25, 1, 2, 4, 5, 7, 8, 10, 11, 13, 16, 19, 22, 20];

export const lobbyPreviewMethods = {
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

  _prefetchCustomizerPartsAsync(race, gender, hairNum, faceNum) {
    if (!this.wasmClient?.locateAndMountMissingPaks) return;
    const code = `${Number(race) === 1 ? 'd' : 'l'}${Number(gender) === 0 ? 'm' : 'f'}`;
    const pad3 = (n) => String(Math.max(1, n)).padStart(3, '0');
    const cands = [];
    for (const d of [-2, -1, 1, 2, 3]) {
      const h = (Number(hairNum) || 1) + d;
      if (h >= 1 && h <= 65) cands.push(`objects/pc/${code}/mesh/${code}${pad3(h)}_hair.cgf`);
      const f = (Number(faceNum) || 1) + d;
      if (f >= 1 && f <= 45) cands.push(`objects/pc/${code}/mesh/${code}${pad3(f)}_head.cgf`);
    }
    if (cands.length > 0) {
      this.wasmClient.locateAndMountMissingPaks(cands).catch(() => {});
    }
  },

  _getProtectedLobbyHandles() {
    const set = new Set();
    const loc = Number(this.scene?.wasmLocalAnimHandle) >>> 0;
    if (loc > 0) set.add(loc);
    for (const it of (this.scene?.wasmSceneItems || [])) {
      const h = Number(it?.animHandle) >>> 0;
      if (h > 0 && (it.isCga || it.isSkinned || it.isLobbyDynamic)) set.add(h);
    }
    return set;
  },

  _destroyTransientLobbyHandle(handle) {
    const h = Number(handle) >>> 0;
    if (!h || !this.wasmClient) return;
    if (this._lobbyCache?.isHandleCached?.(h)) return;
    if (this._getProtectedLobbyHandles().has(h)) return;
    try { this.wasmClient.destroyAnimInstance?.(h); } catch {}
  },

  _scheduleLobbyRosterPrewarm(chars, activeChar) {
    if (!Array.isArray(chars) || chars.length <= 1 || !this.wasmClient || !this._lobbyCache) return;
    const gen = this._charSelectTransitionGen;
    const others = chars.filter((c) => c && c.objectId !== activeChar?.objectId);
    if (others.length === 0) return;
    (async () => {
      for (const ch of others) {
        if (gen !== this._charSelectTransitionGen || this.cryUi?._currentScreenMode !== 'char_select') return;
        const cKey = this._lobbyCache.buildCharCacheKey(ch);
        if (this._lobbyCache.getCharModel(cKey)) continue;
        try {
          const skinned = await this.wasmClient.loadSkinnedCharacterAsync?.({
            race: ch.race ?? 0,
            gender: ch.gender ?? 1,
            classId: ch.classId ?? 1,
            visibleItems: ch.visibleItems || [],
            animState: AnimState.LOBBY_IDLE,
            scale: 0.01,
            appearance: ch.appearance || null,
            useNewInstance: true,
            useGpuSkinning: true
          });
          if (skinned?.ok && skinned.slots?.length > 0) {
            const hVal = Number(ch.appearance?.height);
            skinned.heightScale = (Number.isFinite(hVal) && hVal >= 0.7 && hVal <= 1.3) ? hVal : 1.0;
            this._lobbyCache.setCharModel(cKey, { skinned }, this.wasmClient, this._getProtectedLobbyHandles());
          }
        } catch {}
      }
    })();
  },

  _scheduleClassShowcasePrewarm(race, gender, activeClassId) {
    if (!this.wasmClient || !this._lobbyCache) return;
    const gen = this._charSelectTransitionGen;
    const r = Number(race) === 1 ? 1 : 0;
    const g = Number(gender) === 0 ? 0 : 1;
    const idx = PREWARM_CLASS_ORDER.indexOf(Number(activeClassId));
    const ordered = idx >= 0
      ? [...PREWARM_CLASS_ORDER.slice(idx + 1), ...PREWARM_CLASS_ORDER.slice(0, idx)]
      : PREWARM_CLASS_ORDER;
    const bardVisible = this.protocol?.compat?.sessionState?.isBardClassVisible?.() !== false
      && this.protocol?.compat?.isBardClassVisible?.() !== false;
    const queue = bardVisible ? ordered : ordered.filter((cid) => Number(cid) !== 20);
    (async () => {
      for (const cid of queue) {
        if (gen !== this._charSelectTransitionGen || this.cryUi?._currentScreenMode !== 'char_create' || this._lastLobbyStage !== 'class') return;
        const gList = Number(cid) === 19 ? [1] : [g, g === 0 ? 1 : 0];
        await Promise.all(gList.map(async (gv) => {
          if (gen !== this._charSelectTransitionGen || this._lastLobbyStage !== 'class') return;
          if (this._lobbyCache.getClassShowcaseModel(r, gv, cid)) return;
          try {
            const app = await resolveClassShowcaseAppearance(this.wasmClient, 'class', r, gv, cid, null);
            const skinned = await this.wasmClient.loadSkinnedCharacterAsync?.({
              race: r,
              gender: gv,
              classId: cid,
              visibleItems: buildClassShowcaseVisibleItems(r, gv, cid),
              animState: AnimState.CLASS_SHOWCASE,
              scale: 0.01,
              appearance: app,
              armorSetOverride: resolveClassShowcaseArmorSets(r, gv, cid),
              useNewInstance: true,
              useGpuSkinning: true
            });
            if (skinned?.ok && skinned.slots?.length > 0) {
              const hVal = Number(app?.height);
              skinned.heightScale = (Number.isFinite(hVal) && hVal >= 0.7 && hVal <= 1.3) ? hVal : 1.0;
              this._lobbyCache.setClassShowcaseModel(r, gv, cid, { skinned }, this.wasmClient, this._getProtectedLobbyHandles());
            }
          } catch {}
        }));
      }
    })();
  },

  async _transitionToCharSelectScene(chars, selChar, opts = null) {
    if (!this.wasmClient || !this.scene) return;
    this._lobbyCache ||= new LobbyStageCache();
    this._resetAfkTimer?.();
    this.scene.setWorldStreamer?.(null);
    const isDark = Number(selChar?.race) === 1;
    const isCreate = Boolean(selChar?._isCreate);
    const createStep = isCreate ? Number(selChar?._createStep || 3) : 0;

    const getCachedHallScene = async (hallKey, camName, envName, focusPos = null) => {
      const cached = this._lobbyCache.getStageScene(hallKey, envName);
      if (cached) return cached;
      const loaded = await this.wasmClient.loadLevelSceneAssets('login', () => {}, {
        cameraName: camName,
        timeEnvName: envName,
        focusPos
      });
      if (loaded) this._lobbyCache.setStageScene(hallKey, envName, loaded);
      return loaded;
    };

    // Stage 4A: Select Faction (Race_New — shattered Tower of Eternity + winged Elyos & Asmodian)
    if (isCreate && createStep === 1) {
      const raceChosen = Boolean(selChar?._raceChosen);
      const camName = !raceChosen
        ? 'Camera_Race_Center'
        : (isDark ? 'Camera_Race_Dark_New' : 'Camera_Race_Light_New');
      const camLower = camName.toLowerCase();
      if (this._lastLobbyStage === 'race' && this._mountedLobbyHallKey === 'race' && this._lobbyCamerasByName?.[camLower]) {
        this._lastCharSelectCamKey = `race:${camName}`;
        this.scene.setCameraPresetSmooth?.(this._lobbyCamerasByName[camLower], 0.45);
        return;
      }
      const transitionGen = (this._charSelectTransitionGen = (this._charSelectTransitionGen || 0) + 1);
      this._lastCharSelectCamKey = `race:${camName}`;
      this._lastCharMeshKey = `race:${camName}`;
      this._lastLobbyStage = 'race';
      const raceScene = await getCachedHallScene('race', camName, 'Race_New');
      if (transitionGen !== this._charSelectTransitionGen || this.cryUi?._currentScreenMode !== 'char_create') return;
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
      const activeCam = raceScene?.camerasByName?.[camLower] || raceScene?.cameraPreset;
      if (activeCam) {
        this._mountedLobbyHallKey = 'race';
        this.scene.setWasmSceneData({
          ...raceScene,
          cameraPreset: activeCam,
          worldProps: [...(raceScene?.worldProps || []), ...flatShowcase],
          animationSystem: null,
          preserveAnimInstances: true
        });
      }
      return;
    }

    let camName = isDark ? 'Camera_Select_Dark' : 'Camera_Select_Light';
    let envName = isDark ? 'CH_CL_Select_DF' : 'CH_CL_Select_LF';
    let stageTag = 'select';
    let hallKey = isDark ? 'select_dark' : 'select_light';
    let hallFocus = null;
    if (isCreate && createStep === 2) {
      const clsToken = CLASS_CAM_TOKEN[Number(selChar?.classId)] || 'Fighter';
      const gTok = Number(selChar?.gender) === 0 ? 'M' : 'F';
      const raceTok = isDark ? 'Dark' : 'Light';
      const effGender = (clsToken === 'Lumines') ? 'F' : gTok;
      camName = `Camera_${raceTok}_${clsToken}_${effGender}`;
      envName = isDark ? 'CH_CL_Select_DF' : 'CH_CL_Select_LF';
      stageTag = 'class';
      hallKey = isDark ? 'class_dark' : 'class_light';
      hallFocus = isDark ? [656.0, 300.0, -1844.0] : [970.0, 300.0, -1534.0];
    } else if (isCreate && createStep === 3) {
      camName = isDark ? 'Camera_Custom_Dark' : 'Camera_Custom_Light';
      envName = 'Custom_c27';
      stageTag = 'custom';
      hallKey = isDark ? 'custom_dark' : 'custom_light';
    }

    const animMode = stageTag === 'class'
      ? AnimState.CLASS_SHOWCASE
      : (isCreate ? AnimState.CREATE_IDLE : AnimState.LOBBY_IDLE);
    const visSig = Array.isArray(selChar?.visibleItems)
      ? selChar.visibleItems.map((v) => Number(v?.itemId) || 0).filter(Boolean).join(',')
      : '';
    const appObj = selChar?.appearance || {};
    const armorKey = selChar?._armorMode || 'default';
    const baseBodyKey = `${stageTag}:${hallKey}:${animMode}:${selChar?.objectId ?? 'preview'}:${selChar?._defaultEmpty ? 'empty' : 'char'}:${selChar?.race ?? 0}:${selChar?.gender ?? 1}:${selChar?.classId ?? 1}:${armorKey}:${visSig}`;
    const meshKey = `${baseBodyKey}:${appObj.face || 1}:${appObj.hair || 1}`;

    // Fast Path 1: Only colors, height, or 49 facial/body sliders changed -> immediate < 1ms GPU uniform & bone update!
    if (this._lastCharMeshKey === meshKey && this._mountedLobbyHallKey === hallKey && this._lastLobbyStage === stageTag) {
      this.scene.updateLocalCharacterAppearance?.(appObj);
      if (stageTag === 'select' && (opts?.isInitialEntry || opts?.switchOnly)) {
        playCharSelectPresentation(this.scene, this.wasmClient, selChar).catch(() => {});
      }
      return;
    }

    // Fast Path 2: Step-3 Customizer ONLY changed Hair or Face -> surgical single-slot GPU hot-swap (< 40ms)!
    if (
      stageTag === 'custom' &&
      this._lastLobbyStage === 'custom' &&
      this._mountedLobbyHallKey === hallKey &&
      this._lastCustomBaseBodyKey === baseBodyKey &&
      this.scene.wasmLocalAnimHandle > 0 &&
      typeof this.wasmClient.swapCharacterPartSlotAsync === 'function'
    ) {
      const prevHair = this._lastCustomHair;
      const prevFace = this._lastCustomFace;
      const nextHair = Number(appObj.hair || 1);
      const nextFace = Number(appObj.face || 1);
      const swapGen = (this._customPartSwapGen = (this._customPartSwapGen || 0) + 1);
      this._lastCharMeshKey = meshKey;
      this._lastCustomHair = nextHair;
      this._lastCustomFace = nextFace;
      const jobs = [];
      if (nextHair !== prevHair) {
        jobs.push(this.wasmClient.swapCharacterPartSlotAsync({
          instanceHandle: this.scene.wasmLocalAnimHandle,
          race: selChar?.race ?? 0,
          gender: selChar?.gender ?? 1,
          partKind: 'hair',
          partNumber: nextHair,
          appearance: appObj
        }));
      }
      if (nextFace !== prevFace) {
        jobs.push(this.wasmClient.swapCharacterPartSlotAsync({
          instanceHandle: this.scene.wasmLocalAnimHandle,
          race: selChar?.race ?? 0,
          gender: selChar?.gender ?? 1,
          partKind: 'head',
          partNumber: nextFace,
          appearance: appObj
        }));
      }
      const results = await Promise.all(jobs);
      if (swapGen !== this._customPartSwapGen || this._lastLobbyStage !== 'custom') return;
      let anySwapped = false;
      for (const r of results) {
        if (r?.slotData) {
          this.scene.swapLocalCharacterSlotGpu?.(r.slotIndex, r.slotData);
          anySwapped = true;
        }
      }
      if (anySwapped) {
        this.scene.updateLocalCharacterAppearance?.(appObj);
        this._prefetchCustomizerPartsAsync(selChar?.race ?? 0, selChar?.gender ?? 1, nextHair, nextFace);
        return;
      }
    }

    const transitionGen = (this._charSelectTransitionGen = (this._charSelectTransitionGen || 0) + 1);
    this._lastCharSelectCamKey = `${meshKey}:${appObj.skinRGB || 0}:${appObj.hairRGB || 0}:${appObj.height || 1}`;
    this._lastCharMeshKey = meshKey;
    this._lastLobbyStage = stageTag;
    this._lastCustomBaseBodyKey = stageTag === 'custom' ? baseBodyKey : null;
    this._lastCustomHair = Number(appObj.hair || 1);
    this._lastCustomFace = Number(appObj.face || 1);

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
        const useClassArmor = stageTag === 'class' || (stageTag === 'custom' && (!armorKey || armorKey === 'default' || armorKey === 'class'));
        const armorSetOverride = useClassArmor ? resolveClassShowcaseArmorSets(raceVal, genderVal, classVal) : null;
        // Customizer omits helmets & drawn weapons by default so face/hair remain unobstructed (AAion0017/0018)
        let effVisibleItems = visItems || [];
        if (stageTag === 'class') {
          effVisibleItems = buildClassShowcaseVisibleItems(raceVal, genderVal, classVal);
        } else if (useClassArmor) {
          effVisibleItems = buildClassShowcaseVisibleItems(raceVal, genderVal, classVal)
            .filter((it) => it.slot !== 1 && it.slot !== 2 && it.slot !== 4);
        }
        const skinned = await this.wasmClient.loadSkinnedCharacterAsync?.({
          race: raceVal,
          gender: genderVal,
          classId: classVal,
          visibleItems: effVisibleItems,
          animState: animMode,
          scale: 0.01,
          appearance: effAppearance,
          armorMode: isPartner || useClassArmor ? null : armorKey,
          armorSetOverride,
          useNewInstance: true,
          useGpuSkinning: true
        });
        if (skinned?.ok && skinned.slots?.length > 0) {
          const hVal = Number(effAppearance?.height ?? baseApp?.height);
          skinned.heightScale = (Number.isFinite(hVal) && hVal >= 0.7 && hVal <= 1.3) ? hVal : 1.0;
          const out = { skinned, resolvedAppearance: effAppearance };
          if (stageTag === 'select' && !isPartner) {
            this._lobbyCache.setCharModel(this._lobbyCache.buildCharCacheKey(selChar), out, this.wasmClient, this._getProtectedLobbyHandles());
          } else if (stageTag === 'class') {
            this._lobbyCache.setClassShowcaseModel(raceVal, genderVal, classVal, out, this.wasmClient, this._getProtectedLobbyHandles());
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

    const oppCached = wantPartner ? this._lobbyCache.getClassShowcaseModel(effRace, oppGender, effClass) : null;
    const oppPromise = wantPartner
      ? (oppCached ? Promise.resolve(oppCached) : loadPcModelForLobby(effRace, oppGender, effClass, null, selChar?.visibleItems || [], true))
      : Promise.resolve(null);
    const sameHallFastPath = Boolean(this._mountedLobbyHallKey === hallKey && typeof this.scene.attachLobbyPartnerProps === 'function');

    // On initial hall mount or when partner is cached, await both together for a single synchronized frame.
    // On same-hall cold class switch, display hero immediately when ready and attach partner cleanly on arrival!
    const [selectScene, pcResult, oppResult] = await Promise.all([
      getCachedHallScene(hallKey, camName, envName, hallFocus),
      loadPcModelForLobby(effRace, effGender, effClass, selChar?.appearance, selChar?.visibleItems || [], false),
      (!wantPartner || oppCached || !sameHallFastPath) ? oppPromise : Promise.resolve(null)
    ]);
    if (transitionGen !== this._charSelectTransitionGen || (this.cryUi?._currentScreenMode !== 'char_select' && this.cryUi?._currentScreenMode !== 'char_create')) {
      this._destroyTransientLobbyHandle(pcResult?.skinned?.instanceHandle);
      this._destroyTransientLobbyHandle(oppResult?.skinned?.instanceHandle);
      return;
    }
    this._lobbyCamerasByName = selectScene?.camerasByName || {};
    const activeCamPreset = selectScene?.camerasByName?.[camName.toLowerCase()] || selectScene?.cameraPreset || null;

    let anchor = selectScene?.charSelectAnchors?.[isDark ? 'dark' : 'light'] || null;
    let partnerAnchor = null;
    if (stageTag === 'custom') {
      anchor = selectScene?.customAnchors?.[isDark ? 'dark' : 'light'] || anchor;
    } else if (stageTag === 'class' && activeCamPreset?.pos && selectScene?.classAnchors) {
      if (Number(effClass) === 20) {
        const heroKey = isDark
          ? (Number(effGender) === 0 ? 'CLASS_POSITION_D26' : 'CLASS_POSITION_D27')
          : (Number(effGender) === 0 ? 'CLASS_POSITION_L26' : 'CLASS_POSITION_L27');
        const oppKey = isDark
          ? (Number(oppGender) === 0 ? 'CLASS_POSITION_D26' : 'CLASS_POSITION_D27')
          : (Number(oppGender) === 0 ? 'CLASS_POSITION_L26' : 'CLASS_POSITION_L27');
        if (selectScene.classAnchors[heroKey]) anchor = selectScene.classAnchors[heroKey];
        if (selectScene.classAnchors[oppKey]) partnerAnchor = selectScene.classAnchors[oppKey];
      } else {
        const cp = activeCamPreset.pos;
        let best = null;
        let bestD = Infinity;
        const prefix = isDark ? 'CLASS_POSITION_D' : 'CLASS_POSITION_L';
        for (const [k, cand] of Object.entries(selectScene.classAnchors)) {
          if (!k.startsWith(prefix)) continue;
          const d = Math.hypot(cand.pos[0] - cp[0], cand.pos[1] - cp[1], cand.pos[2] - cp[2]);
          if (d < bestD) { bestD = d; best = cand; }
        }
        if (best) {
          anchor = best;
          // Non-Bard create CAF clips bake Male (+X) and Female (-X) back-to-back offsets & facing directly into Bip01!
          partnerAnchor = best;
        }
      }
    }

    if (stageTag === 'custom' && selectScene?.camerasByName) {
      const fullKey = isDark ? 'camera_custom_dark' : 'camera_custom_light';
      const zoomKey = isDark ? 'camera_custom_zoomin_dark' : 'camera_custom_zoomin_light';
      this.scene._customCameraPair = {
        full: selectScene.camerasByName[fullKey] || activeCamPreset,
        zoom: selectScene.camerasByName[zoomKey] || activeCamPreset,
        zoomT: 0
      };
    } else {
      this.scene._customCameraPair = null;
    }

    // Authentic native yaw: keep exact CLASS_Position / Character_Position yawRad (NEVER overwrite with camera vector!)
    const effectiveAnchorYaw = anchor?.yawRad ?? Math.PI;
    const partnerProps = [];
    if (stageTag === 'class' && partnerAnchor && oppResult?.skinned?.ok && oppResult.skinned.slots?.length > 0) {
      const pYawDeg = ((partnerAnchor.yawRad ?? effectiveAnchorYaw) * 180.0) / Math.PI;
      const partnerMat = this._buildCryEntityMatrix(partnerAnchor.pos, [0, 0, pYawDeg]);
      partnerProps.push(...buildClassPartnerWorldProps(oppResult.skinned, partnerMat));
    }

    let animationSystem = null;
    const staticFallbackProps = [];
    if (anchor && pcResult?.skinned) {
      animationSystem = pcResult.skinned;
    } else if (anchor && pcResult?.staticModel) {
      const charMat = this._buildCryEntityMatrix(anchor.pos, [0, 0, (effectiveAnchorYaw * 180) / Math.PI]);
      const parts = Array.isArray(pcResult.staticModel.parts)
        ? pcResult.staticModel.parts
        : (pcResult.staticModel.mesh ? [pcResult.staticModel] : []);
      parts.forEach((part, idx) => {
        if (!part?.mesh) return;
        staticFallbackProps.push({
          id: `char_select_pc_${idx}`,
          name: part.path || 'pc.cgf',
          label: selChar.name || 'Character',
          mesh: part.mesh,
          materialBundle: part.materialBundle,
          modelMatrix: charMat,
          isLobbyDynamic: true,
          unlit: false,
          alphaTest: part.mesh.material?.alphaTest || 0.0,
          opacity: 1.0
        });
      });
    }

    if (activeCamPreset) {
      const prevLocalHandle = Number(this.scene.wasmLocalAnimHandle) >>> 0;
      const nextLocalHandle = Number(animationSystem?.instanceHandle) >>> 0;
      const canFastSwap = Boolean(
        this._mountedLobbyHallKey === hallKey &&
        typeof this.scene.swapLobbyDynamicActors === 'function'
      );
      if (canFastSwap) {
        this.scene.swapLobbyDynamicActors({
          animationSystem,
          partnerProps,
          staticFallbackProps,
          cameraPreset: activeCamPreset,
          environmentLighting: selectScene.environmentLighting || null,
          charAnchorPos: anchor?.pos || null,
          charAnchorYaw: effectiveAnchorYaw,
          animRace: effRace,
          animGender: effGender,
          animClassId: effClass,
          animState: animMode,
          appearance: stageTag === 'custom' ? (pcResult?.resolvedAppearance || appObj) : null
        });
      } else {
        this._mountedLobbyHallKey = hallKey;
        this.scene.setWasmSceneData({
          ...selectScene,
          cameraPreset: activeCamPreset,
          worldProps: [...(selectScene?.worldProps || []), ...partnerProps, ...staticFallbackProps],
          animationSystem,
          charAnchorPos: anchor?.pos || null,
          charAnchorYaw: effectiveAnchorYaw,
          animRace: effRace,
          animGender: effGender,
          animClassId: effClass,
          animState: animMode,
          preserveAnimInstances: true
        });
        if (stageTag === 'custom') {
          this.scene.applyCharacterBoneCustomSliders?.(pcResult?.resolvedAppearance || appObj, this.scene.wasmLocalAnimHandle);
        }
      }

      if (prevLocalHandle > 0 && prevLocalHandle !== nextLocalHandle) {
        this._destroyTransientLobbyHandle(prevLocalHandle);
      }
      if (this.scene.animationController) this.scene.animationController.speed = 1.0;
      if (stageTag === 'class' && wantPartner && !oppResult && partnerAnchor && typeof this.scene.attachLobbyPartnerProps === 'function') {
        oppPromise.then((lateOpp) => {
          if (transitionGen !== this._charSelectTransitionGen || this._lastLobbyStage !== 'class') {
            this._destroyTransientLobbyHandle(lateOpp?.skinned?.instanceHandle);
            return;
          }
          if (lateOpp?.skinned?.ok && lateOpp.skinned.slots?.length > 0) {
            const prevPartnerHandles = (this.scene?.wasmSceneItems || [])
              .filter((it) => it?.isLobbyPartner && Number(it.animHandle) > 0)
              .map((it) => Number(it.animHandle) >>> 0);
            const pYawDeg = ((partnerAnchor.yawRad ?? effectiveAnchorYaw) * 180.0) / Math.PI;
            const partnerMat = this._buildCryEntityMatrix(partnerAnchor.pos, [0, 0, pYawDeg]);
            this.scene.attachLobbyPartnerProps(buildClassPartnerWorldProps(lateOpp.skinned, partnerMat));
            for (const ph of new Set(prevPartnerHandles)) this._destroyTransientLobbyHandle(ph);
          }
        }).catch(() => {});
      }
      if (stageTag === 'class') {
        this.scene.soundBridge?.stopAmbientSpots?.();
        this._scheduleClassShowcasePrewarm(effRace, effGender, effClass);
      } else if (stageTag === 'select') {
        playCharSelectPresentation(this.scene, this.wasmClient, selChar).catch(() => {});
        this._lobbyCache.prewarmRaceStageInBackground(this.wasmClient, (d) => this._loadAnimatedShowcaseNpcAsync(d));
        this._scheduleLobbyRosterPrewarm(chars, selChar);
      } else if (stageTag === 'custom') {
        this._prefetchCustomizerPartsAsync(effRace, effGender, appObj.hair || 1, appObj.face || 1);
      }
    }
  }
};
