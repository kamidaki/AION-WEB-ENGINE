// frontend/js/app/LobbyStageCache.js
// Persistent lobby scene, showcase NPC, and per-character skinned model cache + Character Selection presentation player.
// Eliminates 3-30s stage transition stalls (QA-04) and 5s character switch stalls (QA-06).

import { AnimState } from '../scene/AnimationController.js';
import {
  CLASS_PRESET_TOKEN,
  resolveClassShowcaseArmorSets,
  resolveClassPresetFilenameToken,
  buildClassShowcaseVisibleItems
} from './ClassShowcasePresets.js';

export { CLASS_PRESET_TOKEN, resolveClassShowcaseArmorSets, buildClassShowcaseVisibleItems };

export const CLASS_CAM_TOKEN = Object.freeze({
  1: 'Fighter', 2: 'Knight', 4: 'Assassin', 5: 'Ranger',
  7: 'Wizard', 8: 'Elementalist', 10: 'Priest', 11: 'Chanter',
  13: 'Thunderer', 16: 'BattleMaster', 19: 'Lumines', 20: 'Bard',
  22: 'gunner', 25: 'RuneBlade'
});

export async function resolveClassShowcaseAppearance(wasmClient, stageTag, race, gender, classId, baseApp) {
  if (!wasmClient) return baseApp || null;
  if (stageTag !== 'class' && !(stageTag === 'custom' && !baseApp?._userCustomized)) {
    return baseApp || null;
  }
  const c = `${Number(race) === 1 ? 'd' : 'l'}${Number(gender) === 0 ? 'm' : 'f'}`;
  const tok = resolveClassPresetFilenameToken(gender, classId);
  try {
    const preset = await wasmClient.loadCustomPresetAsync?.(`${c}${tok}`);
    if (preset) return { ...(baseApp || {}), ...preset };
  } catch {}
  return baseApp || null;
}

const PRESENTATION_VOICE_CLASS = {
  1: 'warrior', 2: 'warrior',
  4: 'assassin', 5: 'ranger',
  7: 'wizard', 8: 'elementalist',
  10: 'priest', 11: 'chanter',
  13: 'monk', 16: 'striker',
  19: 'lumines', 20: 'orchestrator',
  22: 'gunner', 25: 'runeblade'
};

const PRESENTATION_UI_SFX = {
  1: 'sounds/ui/login_class_warrior_a.ogg',
  2: 'sounds/ui/login_class_warrior_a.ogg',
  4: 'sounds/ui/login_class_scout_a.ogg',
  5: 'sounds/ui/login_class_scout_a.ogg',
  7: 'sounds/ui/login_class_mage_a.ogg',
  8: 'sounds/ui/login_class_mage_a.ogg',
  10: 'sounds/ui/login_class_cleric_a.ogg',
  11: 'sounds/ui/login_class_cleric_a.ogg',
  13: 'sounds/ui/login_class_monk_a.ogg',
  16: 'sounds/ui/login_class_striker_a.ogg',
  19: 'sounds/ui/login_class_orchestrator_a.ogg',
  20: 'sounds/ui/login_class_orchestrator_a.ogg',
  22: 'sounds/ui/login_class_gunner_a.ogg',
  25: 'sounds/ui/login_class_runewarrior_a.ogg'
};

export class LobbyStageCache {
  constructor() {
    this.stageScenes = new Map();
    this.raceShowcaseProps = null;
    this.charSelectModels = new Map();
    this.classShowcaseModels = new Map();
    this._maxCharCache = 12;
    this._maxClassCache = 28;
  }

  getStageScene(hallKey, envName = '') {
    const key = `${String(hallKey || '').toLowerCase()}|${String(envName || '').toLowerCase()}`;
    return this.stageScenes.get(key) || null;
  }

  setStageScene(hallKey, envName, sceneData) {
    if (!sceneData) return;
    const key = `${String(hallKey || '').toLowerCase()}|${String(envName || '').toLowerCase()}`;
    this.stageScenes.set(key, sceneData);
  }

  buildCharCacheKey(selChar) {
    if (!selChar || selChar._defaultEmpty) return 'empty';
    const visSig = Array.isArray(selChar.visibleItems)
      ? selChar.visibleItems.map((v) => `${Number(v?.slot) || 0}:${Number(v?.itemId) || 0}`).filter(Boolean).join(',')
      : '';
    const app = selChar.appearance || {};
    return `pc:${selChar.objectId ?? 'x'}:${selChar.race ?? 0}:${selChar.gender ?? 1}:${selChar.classId ?? 1}:${app.face || 1}:${app.hair || 1}:${app.skinRGB || 0}:${app.hairRGB || 0}:${visSig}`;
  }

  getCharModel(key) {
    const hit = this.charSelectModels.get(key);
    if (!hit) return null;
    // Touch LRU order
    this.charSelectModels.delete(key);
    this.charSelectModels.set(key, hit);
    return hit;
  }

  isHandleCached(handle) {
    const h = Number(handle) >>> 0;
    if (!h) return false;
    for (const rec of this.charSelectModels.values()) {
      if ((Number(rec?.skinned?.instanceHandle) >>> 0) === h) return true;
    }
    for (const rec of this.classShowcaseModels.values()) {
      if ((Number(rec?.skinned?.instanceHandle) >>> 0) === h) return true;
    }
    return false;
  }

  _evictOldestUnprotected(map, maxEntries, wasmClient, protectedHandles = null) {
    if (map.size < maxEntries) return;
    const isProtected = (h) => protectedHandles && h > 0 && protectedHandles.has(h >>> 0);
    for (const [k, rec] of map.entries()) {
      const h = Number(rec?.skinned?.instanceHandle) >>> 0;
      if (isProtected(h)) continue;
      if (h > 0) {
        try { wasmClient?.destroyAnimInstance?.(h); } catch {}
      }
      map.delete(k);
      if (map.size < maxEntries) return;
    }
  }

  setCharModel(key, pcResult, wasmClient = null, protectedHandles = null) {
    if (!key || !pcResult) return;
    const nextH = Number(pcResult?.skinned?.instanceHandle) >>> 0;
    if (this.charSelectModels.has(key)) {
      const prevH = Number(this.charSelectModels.get(key)?.skinned?.instanceHandle) >>> 0;
      if (prevH > 0 && prevH !== nextH && !(protectedHandles && protectedHandles.has(prevH))) {
        try { wasmClient?.destroyAnimInstance?.(prevH); } catch {}
      }
      this.charSelectModels.delete(key);
    } else {
      this._evictOldestUnprotected(this.charSelectModels, this._maxCharCache, wasmClient, protectedHandles);
    }
    this.charSelectModels.set(key, pcResult);
  }

  getClassShowcaseModel(race, gender, classId) {
    const key = `cls:${Number(race) || 0}:${Number(gender) || 0}:${Number(classId) || 1}`;
    const hit = this.classShowcaseModels.get(key);
    if (!hit) return null;
    this.classShowcaseModels.delete(key);
    this.classShowcaseModels.set(key, hit);
    return hit;
  }

  setClassShowcaseModel(race, gender, classId, pcResult, wasmClient = null, protectedHandles = null) {
    if (!pcResult) return;
    const key = `cls:${Number(race) || 0}:${Number(gender) || 0}:${Number(classId) || 1}`;
    const nextH = Number(pcResult?.skinned?.instanceHandle) >>> 0;
    if (this.classShowcaseModels.has(key)) {
      const prevH = Number(this.classShowcaseModels.get(key)?.skinned?.instanceHandle) >>> 0;
      if (prevH > 0 && prevH !== nextH && !(protectedHandles && protectedHandles.has(prevH))) {
        try { wasmClient?.destroyAnimInstance?.(prevH); } catch {}
      }
      this.classShowcaseModels.delete(key);
    } else {
      this._evictOldestUnprotected(this.classShowcaseModels, this._maxClassCache, wasmClient, protectedHandles);
    }
    this.classShowcaseModels.set(key, pcResult);
  }

  disposeAll(wasmClient = null, activeHandle = 0) {
    const freed = new Set();
    const freeOne = (h) => {
      const num = Number(h) >>> 0;
      if (num > 0 && num !== (Number(activeHandle) >>> 0) && !freed.has(num)) {
        freed.add(num);
        try { wasmClient?.destroyAnimInstance?.(num); } catch {}
      }
    };
    for (const rec of this.charSelectModels.values()) freeOne(rec?.skinned?.instanceHandle);
    for (const rec of this.classShowcaseModels.values()) freeOne(rec?.skinned?.instanceHandle);
    if (Array.isArray(this.raceShowcaseProps)) {
      for (const p of this.raceShowcaseProps) freeOne(p?.animHandle);
    }
    this.charSelectModels.clear();
    this.classShowcaseModels.clear();
    this.raceShowcaseProps = null;
    this.stageScenes.clear();
    this._racePrewarmPromise = null;
  }

  prewarmRaceStageInBackground(wasmClient, loadShowcaseNpcFn) {
    if (!wasmClient || this._racePrewarmPromise || this.raceShowcaseProps) return this._racePrewarmPromise || null;
    this._racePrewarmPromise = (async () => {
      try {
        let raceScene = this.getStageScene('race', 'Race_New');
        if (!raceScene) {
          raceScene = await wasmClient.loadLevelSceneAssets('login', () => {}, {
            cameraName: 'Camera_Race_Center',
            timeEnvName: 'Race_New'
          });
          if (raceScene) this.setStageScene('race', 'Race_New', raceScene);
        }
        if (!this.raceShowcaseProps && typeof loadShowcaseNpcFn === 'function') {
          const showcaseDefs = (raceScene?.raceShowcaseEntities?.length > 0)
            ? raceScene.raceShowcaseEntities
            : [
                { side: 'light', pos: [1238.9103, 267.78354, -1102.6149], anglesDeg: [8.517, -2.919, -71.217], modelPath: 'objects/npc/login_object/lflt_login01.cgf' },
                { side: 'dark', pos: [1239.6874, 268.56662, -1100.0267], anglesDeg: [0, 0, -94], modelPath: 'objects/npc/login_object/dmrb_login01.cgf' }
              ];
          const loaded = await Promise.all(showcaseDefs.map((sd) => loadShowcaseNpcFn({
            cgfPath: sd.modelPath,
            cafPath: sd.modelPath.replace(/\.cgf$/i, '_nidle_001_loop.caf'),
            calPath: sd.modelPath.replace(/\.cgf$/i, '.cal'),
            pos: sd.pos,
            anglesDeg: sd.anglesDeg,
            label: `race_${sd.side}`
          })));
          this.raceShowcaseProps = loaded.flat();
        }
      } catch {
        this._racePrewarmPromise = null;
      }
    })();
    return this._racePrewarmPromise;
  }
}

/**
 * Builds frozen skinned body + active-hand weapon/shield attachment props for the opposite-gender
 * partner character standing behind the selected class hero on Class Selection (QA-09 Items 2B/2C/2E).
 */
export function buildClassPartnerWorldProps(oppSkinned, partnerMat) {
  if (!oppSkinned?.ok || !Array.isArray(oppSkinned.slots) || oppSkinned.slots.length === 0) return [];
  const props = [];
  const handle = oppSkinned.instanceHandle >>> 0;
  for (const sl of oppSkinned.slots) {
    if (!sl?.indices || (!sl?.vertices && !sl?.skinned64)) continue;
    props.push({
      id: `class_partner_slot_${sl.slot}`,
      name: sl.name || `partner_${sl.slot}`,
      label: 'class_partner',
      mesh: {
        vertices: sl.vertices || new Float32Array(0),
        skinned64: sl.skinned64 || null,
        indices: sl.indices,
        submeshes: sl.submeshes || null,
        material: sl.materialBundle || {}
      },
      materialBundle: sl.materialBundle,
      modelMatrix: partnerMat,
      isCga: true,
      freezePose: false,
      isLobbyDynamic: true,
      animHandle: handle,
      animDuration: oppSkinned.duration || 4.0,
      bonePalette: oppSkinned.bonePalette || null,
      unlit: false,
      alphaTest: sl.materialBundle?.alphaTest || 0.0,
      opacity: 1.0
    });
  }
  if (Array.isArray(oppSkinned.attachments)) {
    for (let ai = 0; ai < oppSkinned.attachments.length; ai++) {
      const att = oppSkinned.attachments[ai];
      if (!att?.mesh?.vertices || !att?.mesh?.indices) continue;
      props.push({
        id: `class_partner_att_${ai}_${att.itemId || 0}`,
        name: att.meshPath || `partner_att_${ai}`,
        label: 'class_partner_att',
        mesh: att.mesh,
        materialBundle: att.materialBundle,
        submeshes: att.submeshes || null,
        selfIllum: att.materialBundle?.selfIllum ?? 0.0,
        additive: Boolean(att.materialBundle?.additive),
        twoSided: att.materialBundle?.twoSided !== false,
        fxName: att.fxName || '',
        bladeFx: att.bladeFx || '',
        modelMatrix: new Float32Array(partnerMat),
        parentModelMatrix: partnerMat,
        isAttachment: true,
        isLobbyDynamic: true,
        forceActiveBone: true,
        attachKind: att.kind || 'weapon',
        attachBone: att.activeBone || att.boneName || 'Rhand_bone',
        activeBone: att.activeBone || att.boneName || 'Rhand_bone',
        sheathedBone: att.sheathedBone ?? 'Rback_bone',
        animHandle: handle,
        unlit: false,
        alphaTest: att.materialBundle?.alphaTest || 0.0,
        opacity: 1.0
      });
    }
  }
  return props;
}

const PRESENTATION_CLASS_VFX = {
  1: { prt: 'nselect_lobby.{g}.warrior_01', color: [1.0, 0.62, 0.26], bucket: 'gold', fxGroup: 'warrior' },
  2: { prt: 'nselect_lobby.{g}.warrior_02', color: [1.0, 0.84, 0.36], bucket: 'gold', fxGroup: 'warrior' },
  4: { prt: 'nselect_lobby.{g}.scout_01', color: [0.68, 0.36, 1.0], bucket: 'magic', fxGroup: 'scout' },
  5: { prt: 'nselect_lobby.{g}.scout_02', color: [0.46, 0.94, 0.56], bucket: 'magic', fxGroup: 'scout' },
  7: { prt: 'nselect_lobby.{g}.mage_01', color: [0.38, 0.78, 1.0], bucket: 'magic', fxGroup: 'mage' },
  8: { prt: 'nselect_lobby.{g}.mage_02', color: [0.44, 0.96, 0.86], bucket: 'magic', fxGroup: 'mage' },
  10: { prt: 'nselect_lobby.{g}.priest_01', color: [1.0, 0.92, 0.62], bucket: 'gold', fxGroup: 'cleric' },
  11: { prt: 'nselect_lobby.{g}.priest_02', color: [0.96, 0.82, 0.44], bucket: 'gold', fxGroup: 'cleric' },
  13: { prt: 'nselect_lobby.{g}.warrior_01', color: [0.52, 0.86, 1.0], bucket: 'magic', fxGroup: 'warrior' },
  16: { prt: 'striker_lobby.{g}.striker_01', color: [1.0, 0.48, 0.22], bucket: 'gold', fxGroup: 'striker' },
  19: { prt: 'lumies_lobby.{g}.lumies_01', color: [0.76, 0.68, 1.0], bucket: 'magic', fxGroup: 'mage' },
  20: { prt: 'sys_lobby.bard.bard_01', color: [0.88, 0.56, 1.0], bucket: 'magic', fxGroup: 'cleric' },
  22: { prt: 'sys_lobby.gunner.gunner_01', color: [0.44, 0.82, 1.0], bucket: 'magic', fxGroup: 'scout' },
  25: { prt: 'nselect_lobby.{g}.warrior_01', color: [0.64, 0.42, 1.0], bucket: 'magic', fxGroup: 'warrior' }
};

/**
 * Triggers the authentic Character Selection class presentation animation (one-shot Nselect -> LOBBY_IDLE),
 * synchronized CryEngine class VFX (.prt + aura burst + rim light), and class effect/UI/voice audio (QA-06).
 */
export async function playCharSelectPresentation(scene, wasmClient, selChar) {
  if (!scene || !selChar || selChar._defaultEmpty) return false;
  const race = Number(selChar.race) === 1 ? 1 : 0;
  const gender = Number(selChar.gender) === 0 ? 0 : 1;
  const classId = Number(selChar.classId) || 1;
  const voiceIdx = Math.max(0, Math.min(3, Number(selChar.appearance?.voice) || 0));
  const voiceChar = ['a', 'b', 'c', 'd'][voiceIdx] || 'a';
  const gCh = gender === 0 ? 'm' : 'f';
  const rCh = race === 1 ? 'd' : 'l';

  // 1. Visual presentation one-shot CAF ({c}_nselect_<group>_lobby_001.caf -> returns to LOBBY_IDLE)
  const ac = scene.animationController;
  if (ac) {
    ac.setCharacterProfile?.({ race, gender, classId });
    ac.setBaseLoopState?.(AnimState.LOBBY_IDLE);
    if (typeof ac.playPresentationOneShot === 'function') {
      ac.playPresentationOneShot(AnimState.LOBBY_SELECT, AnimState.LOBBY_IDLE).catch(() => {});
    } else if (typeof ac.setState === 'function') {
      ac.setState(AnimState.LOBBY_SELECT, { force: true }).catch(() => {});
    }
  }

  // 2. Synchronized native class VFX burst + .prt library hydration + class rim light
  const vfxSpec = PRESENTATION_CLASS_VFX[classId] || PRESENTATION_CLASS_VFX[1];
  if (scene.vfxSystem && typeof scene.vfxSystem.triggerClassPresentationVfx === 'function' && Array.isArray(scene.charPos)) {
    scene.vfxSystem.triggerClassPresentationVfx(scene.charPos, {
      prtEffectName: vfxSpec.prt.replace('{g}', gender === 0 ? 'm' : 'f'),
      color: vfxSpec.color,
      bucket: vfxSpec.bucket,
      durationSec: 2.8,
      radius: 1.15
    });
  }

  // 3. Synchronized authentic presentation audio: class FX (Sounds/effect/effect.pak) + UI chime + voice line
  const sb = scene.soundBridge;
  if (sb && wasmClient) {
    const uiSfx = PRESENTATION_UI_SFX[classId] || 'sounds/ui/login_class_warrior_a.ogg';
    const vCls = PRESENTATION_VOICE_CLASS[classId] || 'warrior';
    const fxGrp = vfxSpec.fxGroup || 'warrior';
    const classFxCandidates = fxGrp === 'scout'
      ? [`sounds/effect/class_scout_lobby_fx_${gender === 0 ? 'male' : 'female'}_01.ogg`, 'sounds/effect/class_scout_lobby_fx_leaves_01.ogg']
      : (fxGrp === 'striker'
        ? ['sounds/effect/class_striker_lobby_fx_cast_01.ogg', 'sounds/effect/class_striker_lobby_fx_fire_01.ogg']
        : [`sounds/effect/class_${fxGrp}_lobby_fx_${rCh}${gCh}_01.ogg`, `sounds/effect/class_${fxGrp}_lobby_fx_l${gCh}_01.ogg`]);

    const voiceDir = `sounds/motion/voice/voice_${gender === 0 ? 'male' : 'female'}`;
    const isMagicClass = classId === 7 || classId === 8 || classId === 10 || classId === 11 || classId === 19 || classId === 20;
    const motionVoiceFolder = isMagicClass ? 'loginmagic' : 'loginphysic';
    const voiceCandidates = [];
    if (vCls === 'lumines') {
      voiceCandidates.push(`sounds/voice/login/vlogin1_lumines_${gender === 0 ? 'm_1' : '01'}.ogg`, 'sounds/voice/login/vlogin1_lumines_1.ogg');
    } else if (vCls === 'orchestrator') {
      voiceCandidates.push(`sounds/voice/login/vlogin1_orchestrator_${gender === 0 ? 'm_1' : '1'}.ogg`);
    } else {
      voiceCandidates.push(
        `sounds/voice/login/vlogin1_${vCls}_${gCh}${rCh}${voiceChar}.ogg`,
        `sounds/voice/login/vlogin1_${vCls}_${gCh}${rCh}a.ogg`,
        `sounds/voice/login/vlogin2_${vCls}_${gCh}${rCh}a.ogg`
      );
    }
    voiceCandidates.push(`${voiceDir}/${motionVoiceFolder}/login_select_01.ogg`);

    try {
      await wasmClient.locateAndMountMissingPaks?.([uiSfx, ...classFxCandidates, ...voiceCandidates]);
      const oggs = wasmClient.listEntries?.('.ogg') || [];
      const oggsLow = new Map(oggs.map((e) => [e.toLowerCase(), e]));
      const pick = (cand) => oggsLow.get(cand.toLowerCase()) || oggs.find((e) => e.toLowerCase().endsWith('/' + cand.split('/').pop().toLowerCase()));
      const sfxHit = pick(uiSfx);
      if (sfxHit) sb._executePlay2D?.({ path: sfxHit, volume: 0.68, loop: false });
      for (const fc of classFxCandidates) {
        const fxHit = pick(fc);
        if (fxHit) {
          sb._executePlay2D?.({ path: fxHit, volume: 0.78, loop: false });
          break;
        }
      }
      for (const vc of voiceCandidates) {
        const vHit = pick(vc);
        if (vHit) {
          sb._executePlay2D?.({ path: vHit, volume: 0.82, loop: false });
          break;
        }
      }
    } catch {}
  }
  return true;
}
