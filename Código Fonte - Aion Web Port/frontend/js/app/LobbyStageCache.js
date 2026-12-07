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
  if (stageTag !== 'class' || !wasmClient) return baseApp || null;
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

  getStageScene(camName, envName) {
    const key = `${String(camName || '').toLowerCase()}|${String(envName || '').toLowerCase()}`;
    return this.stageScenes.get(key) || null;
  }

  setStageScene(camName, envName, sceneData) {
    if (!sceneData) return;
    const key = `${String(camName || '').toLowerCase()}|${String(envName || '').toLowerCase()}`;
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

  setCharModel(key, pcResult, wasmClient = null) {
    if (!key || !pcResult) return;
    if (this.charSelectModels.has(key)) {
      this.charSelectModels.delete(key);
    } else if (this.charSelectModels.size >= this._maxCharCache) {
      const oldestKey = this.charSelectModels.keys().next().value;
      const oldest = this.charSelectModels.get(oldestKey);
      if (oldest?.skinned?.instanceHandle > 0) {
        try { wasmClient?.destroyAnimInstance?.(oldest.skinned.instanceHandle); } catch {}
      }
      this.charSelectModels.delete(oldestKey);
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

  setClassShowcaseModel(race, gender, classId, pcResult, wasmClient = null) {
    if (!pcResult) return;
    const key = `cls:${Number(race) || 0}:${Number(gender) || 0}:${Number(classId) || 1}`;
    if (this.classShowcaseModels.has(key)) {
      this.classShowcaseModels.delete(key);
    } else if (this.classShowcaseModels.size >= this._maxClassCache) {
      const oldestKey = this.classShowcaseModels.keys().next().value;
      const oldest = this.classShowcaseModels.get(oldestKey);
      if (oldest?.skinned?.instanceHandle > 0) {
        try { wasmClient?.destroyAnimInstance?.(oldest.skinned.instanceHandle); } catch {}
      }
      this.classShowcaseModels.delete(oldestKey);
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
        let raceScene = this.getStageScene('Camera_Race_Center', 'Race_New');
        if (!raceScene) {
          raceScene = await wasmClient.loadLevelSceneAssets('login', () => {}, {
            cameraName: 'Camera_Race_Center',
            timeEnvName: 'Race_New'
          });
          if (raceScene) this.setStageScene('Camera_Race_Center', 'Race_New', raceScene);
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
      freezePose: true,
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
        modelMatrix: new Float32Array(partnerMat),
        parentModelMatrix: partnerMat,
        isAttachment: true,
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

/**
 * Triggers the authentic Character Selection class presentation animation (one-shot Nselect -> LOBBY_IDLE)
 * and class presentation audio SFX / voice line (QA-06).
 */
export async function playCharSelectPresentation(scene, wasmClient, selChar) {
  if (!scene || !selChar || selChar._defaultEmpty) return false;
  const race = Number(selChar.race) === 1 ? 1 : 0;
  const gender = Number(selChar.gender) === 0 ? 0 : 1;
  const classId = Number(selChar.classId) || 1;
  const voiceIdx = Math.max(0, Math.min(3, Number(selChar.appearance?.voice) || 0));
  const voiceChar = ['a', 'b', 'c', 'd'][voiceIdx] || 'a';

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

  // 2. Authentic presentation audio SFX + class voice (never blocks UI/rendering)
  const sb = scene.soundBridge;
  if (sb && wasmClient) {
    const uiSfx = PRESENTATION_UI_SFX[classId] || 'sounds/ui/login_class_warrior_a.ogg';
    const vCls = PRESENTATION_VOICE_CLASS[classId] || 'warrior';
    const gCh = gender === 0 ? 'm' : 'f';
    const rCh = race === 1 ? 'd' : 'l';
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
    try {
      await wasmClient.locateAndMountMissingPaks?.([uiSfx, ...voiceCandidates]);
      const oggs = wasmClient.listEntries?.('.ogg') || [];
      const oggsLow = new Map(oggs.map((e) => [e.toLowerCase(), e]));
      const pick = (cand) => oggsLow.get(cand.toLowerCase()) || oggs.find((e) => e.toLowerCase().endsWith('/' + cand.split('/').pop().toLowerCase()));
      const sfxHit = pick(uiSfx);
      if (sfxHit) sb._executePlay2D?.({ path: sfxHit, volume: 0.72, loop: false });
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
