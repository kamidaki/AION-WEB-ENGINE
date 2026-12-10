// public/js/scene/AnimationController.js
// AION WEB ENGINE — CryAnimation Skeletal State Machine & Multi-State .caf Selector
// Coordinates authentic Classic 5.0 PC animation clips across Lobby, Create, Idle, Run, Combat & Attack.

export const AnimState = {
  IDLE: 'IDLE',
  LOBBY_IDLE: 'LOBBY_IDLE',
  LOBBY_SELECT: 'LOBBY_SELECT',
  CREATE_IDLE: 'CREATE_IDLE',
  CLASS_SHOWCASE: 'CLASS_SHOWCASE',
  WALK: 'WALK',
  RUN: 'RUN',
  COMBAT_IDLE: 'COMBAT_IDLE',
  ATTACK: 'ATTACK',
  JUMP: 'JUMP',
  FALL: 'FALL',
  LAND: 'LAND',
  CAST: 'CAST',
  SKILL_IMPACT: 'SKILL_IMPACT',
  HIT_REACTION: 'HIT_REACTION',
  FLY_IDLE: 'FLY_IDLE',
  FLY_RUN: 'FLY_RUN',
  GLIDE: 'GLIDE',
  SWIM: 'SWIM',
  TELEPORT: 'TELEPORT',
  INTERACT: 'INTERACT',
  REST: 'REST',
  DIE: 'DIE'
};

export const ANIM_STATE_PRIORITY = Object.freeze({
  IDLE: 10,
  REST: 12,
  LOBBY_IDLE: 10,
  CREATE_IDLE: 10,
  CLASS_SHOWCASE: 10,
  COMBAT_IDLE: 15,
  WALK: 20,
  RUN: 25,
  SWIM: 28,
  LAND: 30,
  JUMP: 35,
  FALL: 36,
  FLY_IDLE: 40,
  FLY_RUN: 42,
  GLIDE: 44,
  INTERACT: 48,
  LOBBY_SELECT: 50,
  HIT_REACTION: 52,
  ATTACK: 60,
  CAST: 65,
  SKILL_IMPACT: 70,
  TELEPORT: 85,
  DIE: 100
});

const ONE_SHOT_ANIM_STATES = new Set([
  AnimState.LOBBY_SELECT,
  AnimState.ATTACK,
  AnimState.JUMP,
  AnimState.LAND,
  AnimState.SKILL_IMPACT,
  AnimState.HIT_REACTION,
  AnimState.TELEPORT,
  AnimState.INTERACT,
  AnimState.DIE
]);

export const CLASS_CREATE_ANIM_GROUP = {
  0: 'warrior',
  1: 'warrior',
  2: 'warrior',
  3: 'scout',
  4: 'scout',
  5: 'scout',
  6: 'mage',
  7: 'mage',
  8: 'mage',
  9: 'cleric',
  10: 'cleric',
  11: 'cleric',
  12: 'monk',
  13: 'monk',
  15: 'striker',
  16: 'striker',
  17: 'lumines',
  18: 'lumines',
  19: 'lumines',
  20: 'bard',
  21: 'gunner',
  22: 'gunner',
  24: 'runeblade',
  25: 'runeblade'
};

export const CLASS_EXACT_CREATE_TOKEN = {
  1: 'fighter', 2: 'knight', 4: 'assassin', 5: 'ranger',
  7: 'wizard', 8: 'elementalist', 10: 'priest', 11: 'chanter',
  13: 'thunderer', 16: 'battlemaster', 19: 'lumines', 20: 'bard',
  22: 'gunner', 25: 'runeblade'
};

export function resolvePcCode(race = 0, gender = 1) {
  const racePrefix = Number(race) === 1 ? 'd' : 'l';
  const genderChar = Number(gender) === 0 ? 'm' : 'f';
  return `${racePrefix}${genderChar}`;
}

// Peaceful idle clips only exist for four archetypes (<code>_nidle_<archetype>_001_loop.caf); newer classes
// borrow the closest one. Elyos (lf/lm) also ship a generic <code>_nidle_001_loop.caf, Asmodians (df/dm) do not.
const IDLE_ARCHETYPE = {
  warrior: 'warrior', scout: 'scout', mage: 'mage', cleric: 'cleric',
  monk: 'warrior', striker: 'warrior', gunner: 'scout', bard: 'mage', lumines: 'cleric', runeblade: 'warrior'
};

export function resolveWeaponAnimToken(weaponType = '', classId = 1) {
  const wt = String(weaponType || '').toLowerCase();
  if (wt.includes('polearm')) return 'polearm';
  if (wt.includes('2h_sword')) return '2hand';
  if (wt.includes('bow')) return 'bow';
  if (wt.includes('orb')) return 'orb';
  if (wt.includes('book')) return 'book';
  if (wt.includes('staff')) return 'staff';
  if (wt.includes('harp')) return 'harp';
  if (wt.includes('gun')) return 'gun';
  if (wt.includes('2h_blade') || wt.includes('dagger')) return '2weapon';
  if (wt.includes('gauntlet')) return 'hth';
  if (wt.includes('1h_')) return '1hand';
  const cid = Number(classId);
  if (cid === 5) return 'bow';
  if (cid === 7) return 'orb';
  if (cid === 8) return 'book';
  if (cid === 11) return 'staff';
  if (cid === 20) return 'harp';
  return '1hand';
}

export function resolvePcCafCandidates(code = 'lf', animState = AnimState.IDLE, classId = 1, weaponType = '') {
  const c = String(code || 'lf').toLowerCase();
  const st = String(animState || AnimState.IDLE).toUpperCase();
  const clsGroup = CLASS_CREATE_ANIM_GROUP[Number(classId)] || 'warrior';
  const idleGroup = IDLE_ARCHETYPE[clsGroup] || 'warrior';
  const wpnTok = resolveWeaponAnimToken(weaponType, classId);
  const baseDir = `objects/pc/${c}/animation`;
  const peacefulIdle = [
    `${baseDir}/${c}_nidle_${idleGroup}_001_loop.caf`,
    `${baseDir}/${c}_nidle_001_loop.caf`,
    `${baseDir}/${c}_nidle_warrior_001_loop.caf`
  ];

  if (st === AnimState.LOBBY_SELECT) {
    return [
      `${baseDir}/${c}_nselect_${clsGroup}_lobby_001.caf`,
      `${baseDir}/${c}_nselect_${idleGroup}_lobby_001.caf`,
      `${baseDir}/${c}_nidle_${clsGroup}_lobby_001_loop.caf`,
      `${baseDir}/${c}_nidle_${idleGroup}_lobby_001_loop.caf`,
      ...peacefulIdle
    ];
  }
  if (st === AnimState.CLASS_SHOWCASE) {
    const exactTok = CLASS_EXACT_CREATE_TOKEN[Number(classId)] || clsGroup;
    const gCh = c.endsWith('m') ? 'm' : 'f';
    // Official dm.cal / df.cal / lm.cal / lf.cal cross-race mapping:
    // Bard uses DM/DF_Nidle_bard_create_001_loop.caf for BOTH races; all other 13 Classic 5.0 classes
    // use LM/LF_Nidle_<Class>_create_001_loop.caf for BOTH races so Male (+X) and Female (-X) stand back-to-back!
    const calPrimary = exactTok === 'bard'
      ? `objects/pc/d${gCh}/animation/d${gCh}_nidle_bard_create_001_loop.caf`
      : `objects/pc/l${gCh}/animation/l${gCh}_nidle_${exactTok}_create_001_loop.caf`;
    return [
      calPrimary,
      `${baseDir}/${c}_nidle_${exactTok}_create_001_loop.caf`,
      `${baseDir}/${c}_nidle_${clsGroup}_create_001_loop.caf`,
      `${baseDir}/${c}_cidle_1hand_001_loop.caf`,
      `${baseDir}/${c}_nidle_${clsGroup}_lobby_001_loop.caf`,
      ...peacefulIdle
    ];
  }
  if (st === AnimState.LOBBY_IDLE) {
    return [
      `${baseDir}/${c}_nidle_${clsGroup}_lobby_001_loop.caf`,
      `${baseDir}/${c}_nidle_${idleGroup}_lobby_001_loop.caf`,
      `${baseDir}/${c}_nidle_001_loop.caf`,
      `${baseDir}/${c}_nidle_custom_001_loop.caf`,
      ...peacefulIdle,
      `${baseDir}/${c}_nidle_${clsGroup}_create_001_loop.caf`
    ];
  }
  if (st === AnimState.CREATE_IDLE) {
    return [
      `${baseDir}/${c}_nidle_custom_001_loop.caf`,
      `${baseDir}/${c}_nidle_001_loop.caf`,
      `${baseDir}/${c}_nidle_${idleGroup}_001_loop.caf`,
      `${baseDir}/${c}_nidle_${clsGroup}_lobby_001_loop.caf`,
      ...peacefulIdle,
      `${baseDir}/${c}_nidle_${clsGroup}_create_001_loop.caf`
    ];
  }
  if (st === AnimState.SWIM) {
    const gCh = c.endsWith('m') ? 'm' : 'f';
    return [
      `${baseDir}/${c}_nidle_water_001_loop.caf`,
      `objects/pc/l${gCh}/animation/l${gCh}_nidle_water_001_loop.caf`,
      `${baseDir}/${c}_nwalk_001_loop.caf`,
      ...peacefulIdle
    ];
  }
  if (st === AnimState.WALK) {
    return [
      `${baseDir}/${c}_nwalk_001_loop.caf`,
      `${baseDir}/${c}_nrun_001_loop.caf`,
      `${baseDir}/${c}_crun_1hand_001_loop.caf`,
      ...peacefulIdle
    ];
  }
  if (st === AnimState.RUN) {
    // _nrun_001 is the normal out-of-combat run; _nrun_fast is the sprint variant.
    return [
      `${baseDir}/${c}_nrun_001_loop.caf`,
      `${baseDir}/${c}_nrun_fast_001_loop.caf`,
      `${baseDir}/${c}_crun_1hand_001_loop.caf`,
      `${baseDir}/${c}_crun_hth_001_loop.caf`,
      ...peacefulIdle
    ];
  }
  if (st === AnimState.REST) {
    const gCh = c.endsWith('m') ? 'm' : 'f';
    return [
      `${baseDir}/${c}_ridle_001_loop.caf`,
      `objects/pc/l${gCh}/animation/l${gCh}_ridle_001_loop.caf`,
      `${baseDir}/${c}_nquest_actsitting_001_loop.caf`,
      `objects/pc/l${gCh}/animation/l${gCh}_nquest_actsitting_001_loop.caf`,
      ...peacefulIdle
    ];
  }
  if (st === AnimState.COMBAT_IDLE) {
    return [
      `${baseDir}/${c}_cidle_${wpnTok}_001_loop.caf`,
      `${baseDir}/${c}_cidle_1hand_001_loop.caf`,
      `${baseDir}/${c}_cidle_2hand_001_loop.caf`,
      `${baseDir}/${c}_cidle_hth_001_loop.caf`,
      ...peacefulIdle
    ];
  }
  if (st === AnimState.ATTACK) {
    return [
      `${baseDir}/${c}_cattack_${wpnTok}_run_001.caf`,
      `${baseDir}/${c}_cattack_${wpnTok}_001.caf`,
      `${baseDir}/${c}_cattack_1hand_run_001.caf`,
      `${baseDir}/${c}_cattack_hth_run_001.caf`,
      `${baseDir}/${c}_cidle_${wpnTok}_001_loop.caf`,
      `${baseDir}/${c}_cidle_1hand_001_loop.caf`
    ];
  }
  if (st === AnimState.SKILL_IMPACT) {
    return [
      `${baseDir}/${c}_cskill_1hand_001.caf`,
      `${baseDir}/${c}_cattack_1hand_run_001.caf`,
      `${baseDir}/${c}_cattack_hth_run_001.caf`,
      `${baseDir}/${c}_cidle_1hand_001_loop.caf`
    ];
  }
  if (st === AnimState.HIT_REACTION) {
    return [
      `${baseDir}/${c}_cdamage_001.caf`,
      `${baseDir}/${c}_chit_001.caf`,
      `${baseDir}/${c}_cidle_1hand_001_loop.caf`,
      ...peacefulIdle
    ];
  }
  if (st === AnimState.JUMP) {
    return [
      `${baseDir}/${c}_cjump_air_1hand_run_001.caf`,
      `${baseDir}/${c}_cjump_air_hth_run_001.caf`,
      `${baseDir}/${c}_nidle_001_loop.caf`
    ];
  }
  if (st === AnimState.FALL) {
    return [
      `${baseDir}/${c}_cfall_001_loop.caf`,
      `${baseDir}/${c}_cjump_air_1hand_run_001.caf`,
      `${baseDir}/${c}_cjump_air_hth_run_001.caf`,
      ...peacefulIdle
    ];
  }
  if (st === AnimState.LAND) {
    return [
      `${baseDir}/${c}_cland_001.caf`,
      `${baseDir}/${c}_cjump_end_001.caf`,
      `${baseDir}/${c}_nidle_001_loop.caf`,
      ...peacefulIdle
    ];
  }
  if (st === AnimState.FLY_IDLE || st === AnimState.GLIDE) {
    return [
      `${baseDir}/${c}_nfly_idle_001_loop.caf`,
      `${baseDir}/${c}_cfly_idle_001_loop.caf`,
      `${baseDir}/${c}_cfly_glide_001_loop.caf`,
      ...peacefulIdle
    ];
  }
  if (st === AnimState.FLY_RUN) {
    return [
      `${baseDir}/${c}_nfly_run_001_loop.caf`,
      `${baseDir}/${c}_cfly_run_001_loop.caf`,
      `${baseDir}/${c}_nrun_fast_001_loop.caf`,
      ...peacefulIdle
    ];
  }
  if (st === AnimState.CAST || st === AnimState.TELEPORT) {
    return [
      `${baseDir}/${c}_ccast_spell_001_loop.caf`,
      `${baseDir}/${c}_cattack_1hand_run_001.caf`,
      `${baseDir}/${c}_cidle_1hand_001_loop.caf`
    ];
  }
  if (st === AnimState.INTERACT) {
    return [
      `${baseDir}/${c}_cgather_001_loop.caf`,
      `${baseDir}/${c}_ccast_spell_001_loop.caf`,
      ...peacefulIdle
    ];
  }
  if (st === AnimState.DIE) {
    return [
      `${baseDir}/${c}_cdie_001.caf`,
      `${baseDir}/${c}_ndie_001.caf`,
      ...peacefulIdle
    ];
  }
  return [
    ...peacefulIdle,
    `${baseDir}/${c}_cidle_1hand_001_loop.caf`,
    `${baseDir}/${c}_nidle_warrior_create_001_loop.caf`
  ];
}

export class AnimationController {
  constructor(wasmClient = null) {
    this.wasmClient = wasmClient;
    this.state = AnimState.IDLE;
    this.baseLoopState = AnimState.IDLE;
    this.race = 0;
    this.gender = 1;
    this.classId = 1;
    this.weaponType = '';
    this.code = 'lf';
    this.activeCafPath = '';
    this.timeSec = 0;
    this.durationSec = 5.0;
    this.speed = 1.0;
    this.loop = true;
    this.instanceHandle = 0;
    this.switching = false;
    this._switchToken = 0;
    this._failedStates = new Set();
  }

  configure({ race = 0, gender = 1, classId = 1, weaponType = '', state = AnimState.IDLE, activeCafPath = '', durationSec = 5.0, instanceHandle = 0 } = {}) {
    const newCode = resolvePcCode(race, gender);
    const nextWpn = String(weaponType || '');
    if (newCode !== this.code || Number(classId) !== this.classId || nextWpn !== this.weaponType) {
      this._failedStates.clear();
    }
    this.race = Number(race) || 0;
    this.gender = Number(gender ?? 1);
    this.classId = Number(classId) || 1;
    this.weaponType = nextWpn;
    this.code = newCode;
    this.state = state;
    if (!ONE_SHOT_ANIM_STATES.has(state)) {
      this.baseLoopState = state;
    }
    this.activeCafPath = activeCafPath || '';
    this.durationSec = Math.max(0.1, Number(durationSec) || 5.0);
    this.instanceHandle = Number(instanceHandle) || 0;
    this.timeSec = 0;
    this.loop = !ONE_SHOT_ANIM_STATES.has(state);
  }

  canInterrupt(nextState, { force = false } = {}) {
    if (force) return true;
    const target = String(nextState || AnimState.IDLE).toUpperCase();
    if (this.state === AnimState.DIE && target !== AnimState.DIE) return false;
    const curP = ANIM_STATE_PRIORITY[this.state] ?? 10;
    const nextP = ANIM_STATE_PRIORITY[target] ?? 10;
    if (ONE_SHOT_ANIM_STATES.has(this.state) && this.timeSec < Math.min(0.28, this.durationSec * 0.45) && nextP < curP) {
      return false;
    }
    return true;
  }

  async setState(newState, { force = false, blendSec = 0.18 } = {}) {
    const target = String(newState || AnimState.IDLE).toUpperCase();
    if (!force && target === this.state) return false;
    if (!this.canInterrupt(target, { force })) return false;
    this.state = target;
    this.loop = !ONE_SHOT_ANIM_STATES.has(target);
    if (target === AnimState.IDLE || target === AnimState.COMBAT_IDLE || target === AnimState.REST) this.baseLoopState = target;
    this.timeSec = 0;

    if (!this.wasmClient || typeof this.wasmClient.switchAnimationClipAsync !== 'function') {
      return false;
    }
    if (this._failedStates.has(`${this.code}:${this.classId}:${target}`)) {
      return false;
    }

    const token = ++this._switchToken;
    this.switching = true;
    try {
      const candidates = resolvePcCafCandidates(this.code, target, this.classId, this.weaponType);
      const res = await this.wasmClient.switchAnimationClipAsync(candidates, {
        instanceHandle: this.instanceHandle,
        layer: 0,
        blendSec: Number(blendSec) || 0.18,
        loop: this.loop
      });
      if (token !== this._switchToken) return false;
      if (res && res.ok) {
        this.activeCafPath = res.cafPath || candidates[0];
        this.durationSec = Math.max(0.1, Number(res.duration) || 2.0);
        this.timeSec = 0;
        return true;
      }
      this._failedStates.add(`${this.code}:${this.classId}:${target}`);
      return false;
    } catch {
      return false;
    } finally {
      if (token === this._switchToken) {
        this.switching = false;
      }
    }
  }

  async playUpperBodyCandidates(candidates = [], fallbackState = AnimState.ATTACK, blendSec = 0.09, loop = false) {
    if (!this.wasmClient || typeof this.wasmClient.switchAnimationClipAsync !== 'function') return false;
    const expanded = [];
    const baseDir = `objects/pc/${this.code}/animation`;
    for (const raw of (Array.isArray(candidates) ? candidates : [])) {
      if (!raw) continue;
      if (!raw.endsWith('.caf') && typeof this.wasmClient.resolveCalClip === 'function') {
        const mapped = this.wasmClient.resolveCalClip(this.instanceHandle, raw);
        if (mapped) {
          const norm = String(mapped).replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
          expanded.push(norm.startsWith('objects/') ? norm : `objects/${norm}`);
          expanded.push(`${baseDir}/${norm.split('/').pop()}`);
        }
      } else if (raw.endsWith('.caf')) {
        expanded.push(raw);
      }
    }
    const unique = [...new Set(expanded)];
    if (unique.length > 0) {
      await this.wasmClient.locateAndMountMissingPaks?.(unique.slice(0, 12)).catch(() => {});
      const res = await this.wasmClient.switchAnimationClipAsync(unique, {
        instanceHandle: this.instanceHandle,
        layer: 1,
        blendSec: Number(blendSec) || 0.09,
        loop: Boolean(loop)
      });
      if (res && res.ok) return true;
    }
    return this.playUpperBodyAction(fallbackState, blendSec);
  }

  async playUpperBodyAction(actionState = AnimState.ATTACK, blendSec = 0.12) {
    if (!this.wasmClient || typeof this.wasmClient.switchAnimationClipAsync !== 'function') return false;
    const candidates = resolvePcCafCandidates(this.code, String(actionState || AnimState.ATTACK).toUpperCase(), this.classId, this.weaponType);
    const res = await this.wasmClient.switchAnimationClipAsync(candidates, {
      instanceHandle: this.instanceHandle,
      layer: 1,
      blendSec: Number(blendSec) || 0.12,
      loop: false
    });
    return Boolean(res && res.ok);
  }

  stopUpperBodyAction(fadeOutSec = 0.15) {
    return Boolean(this.wasmClient?.stopAnimationLayer?.(1, fadeOutSec, this.instanceHandle));
  }

  /**
   * Resolves and downloads the clips of the given states ahead of time so later setState() calls only
   * parse an already-cached .caf (a few ms) instead of locating/listing/fetching it on the first switch.
   */
  async prewarm(states = [AnimState.IDLE, AnimState.RUN, AnimState.COMBAT_IDLE, AnimState.REST]) {
    if (!this.wasmClient || typeof this.wasmClient.resolveAnimationClipAsync !== 'function') return;
    for (const st of states) {
      try {
        await this.wasmClient.resolveAnimationClipAsync(
          resolvePcCafCandidates(this.code, st, this.classId, this.weaponType),
          { fetch: true, instanceHandle: this.instanceHandle }
        );
      } catch {}
    }
  }

  setCharacterProfile({ race = 0, gender = 1, classId = 1 } = {}) {
    const newCode = resolvePcCode(race, gender);
    if (newCode !== this.code || Number(classId) !== this.classId) {
      this._failedStates.clear();
    }
    this.race = Number(race) || 0;
    this.gender = Number(gender ?? 1);
    this.classId = Number(classId) || 1;
    this.code = newCode;
  }

  setBaseLoopState(loopState = AnimState.IDLE) {
    this.baseLoopState = String(loopState || AnimState.IDLE).toUpperCase();
  }

  async playPresentationOneShot(oneShotState = AnimState.LOBBY_SELECT, returnLoopState = AnimState.LOBBY_IDLE) {
    this.baseLoopState = String(returnLoopState || AnimState.LOBBY_IDLE).toUpperCase();
    const ok = await this.setState(oneShotState, { force: true, blendSec: 0.14 });
    if (!ok) {
      return this.setState(this.baseLoopState, { force: true, blendSec: 0.14 });
    }
    return true;
  }

  step(dtSec = 0) {
    const dt = Math.max(0, Number(dtSec) || 0) * this.speed;
    const dur = Math.max(0.1, this.durationSec || 5.0);
    if (this.loop) {
      this.timeSec = (this.timeSec + dt) % dur;
    } else {
      this.timeSec += dt;
      if (this.timeSec >= dur) {
        this.timeSec = dur;
        if (this.state !== AnimState.DIE) {
          this.setState(this.baseLoopState || AnimState.IDLE, { force: true }).catch(() => {});
        }
      }
    }
    return this.timeSec;
  }

  getDiagnostics() {
    return {
      state: this.state,
      code: this.code,
      classId: this.classId,
      activeCafPath: this.activeCafPath,
      timeSec: Number(this.timeSec.toFixed(3)),
      durationSec: Number(this.durationSec.toFixed(3)),
      loop: this.loop
    };
  }
}

export default AnimationController;
