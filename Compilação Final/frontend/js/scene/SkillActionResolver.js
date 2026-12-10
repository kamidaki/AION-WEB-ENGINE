// frontend/js/scene/SkillActionResolver.js
// Resolves authentic per-skill, per-weapon-type, and per-gender animation clips,
// VFX descriptors, and SFX paths from client skill_base_clients.xml (motionName, fireFx, hitFx)
// and CryAnimation .cal clip bindings instead of playing one hardcoded clip for every skill.

const WEAPON_TOKEN_BY_CLASS = Object.freeze({
  0: '1hand', 1: '2hand', 2: '1hand',       // Warrior, Gladiator, Templar
  3: '1hand', 4: '2dagger', 5: 'bow',       // Scout, Assassin, Ranger
  6: 'orb', 7: 'book', 8: 'orb',            // Mage, Sorcerer, Spiritmaster
  9: '1hand', 10: '1hand', 11: 'staff',     // Priest, Cleric, Chanter
  12: 'gun', 13: 'gun', 14: 'cannon',       // Technist, Gunslinger, Aethertech
  15: 'harp', 16: 'harp',                   // Muse, Songweaver
  17: '2hand', 18: 'keyblade',              // Brawler / Aethertech alt
  24: '2dagger', 25: 'runeblade'            // Revenant / Soul Reaper
});

const WEAPON_FALLBACK_CHAIN = Object.freeze({
  runeblade: ['2dagger', '2hand', '1hand'],
  keyblade: ['2hand', '1hand'],
  gun: ['bow', '1hand'],
  cannon: ['2hand', 'bow', '1hand'],
  harp: ['book', 'orb', 'staff'],
  book: ['orb', 'staff', '1hand'],
  orb: ['book', 'staff', '1hand'],
  staff: ['2hand', '1hand'],
  '2dagger': ['1hand'],
  '2hand': ['1hand'],
  bow: ['1hand'],
  '1hand': ['noweapon']
});

export function resolvePlayerWeaponToken(scene, protocol = null) {
  const explicit = String(scene?.activeWeaponType || scene?.animationController?.weaponType || '').trim().toLowerCase();
  if (explicit) {
    if (/2h|great|pole|spear|halberd/.test(explicit)) return '2hand';
    if (/bow/.test(explicit)) return 'bow';
    if (/staff/.test(explicit)) return 'staff';
    if (/orb/.test(explicit)) return 'orb';
    if (/book|tome/.test(explicit)) return 'book';
    if (/harp|string/.test(explicit)) return 'harp';
    if (/gun|revolver|pistol/.test(explicit)) return 'gun';
    if (/cannon|keyblade/.test(explicit)) return 'cannon';
    if (/dagger|dual|chainblade/.test(explicit)) return '2dagger';
    if (/sword|mace|1h/.test(explicit)) return '1hand';
  }
  const classId = Number(protocol?.selectedChar?.classId ?? scene?.selectedClassId ?? 0);
  return WEAPON_TOKEN_BY_CLASS[classId] || '1hand';
}

export function resolveBodyPrefix(scene, protocol = null) {
  const race = Number(protocol?.selectedChar?.race ?? scene?.selectedRace ?? 0);
  const gender = Number(protocol?.selectedChar?.gender ?? scene?.selectedGender ?? 0);
  return `${race === 1 ? 'd' : 'l'}${gender === 1 ? 'f' : 'm'}`;
}

export function buildAutoAttackClipCandidates(prefix, weaponToken, comboIdx = 0) {
  const n = (Math.abs(Number(comboIdx) || 0) % 3) + 1;
  const tag = String(n).padStart(3, '0');
  const tokens = [weaponToken, ...(WEAPON_FALLBACK_CHAIN[weaponToken] || [])];
  const out = [];
  for (const tk of tokens) {
    out.push(`cattack_${tk}_${tag}`);
    out.push(`objects/pc/${prefix}/animation/${prefix}_cattack_${tk}_${tag}.caf`);
    out.push(`objects/pc/${prefix}/animation/${prefix}_cattack_${tk}_001.caf`);
  }
  return out;
}

export function buildSkillClipCandidates(prefix, weaponToken, tpl = null, phase = 'fire') {
  const motion = String(tpl?.motionName || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
  const sub = `${tpl?.subType || ''} ${tpl?.skillCategory || ''} ${tpl?.type || ''} ${tpl?.name || ''}`.toLowerCase();
  const isCast = phase === 'cast';
  const tokens = [weaponToken, ...(WEAPON_FALLBACK_CHAIN[weaponToken] || [])];
  const out = [];

  if (motion) {
    for (const tk of tokens) {
      if (isCast) {
        out.push(`ccast_${tk}_${motion}_loop`);
        out.push(`ccast_${motion}_loop`);
        out.push(`objects/pc/${prefix}/animation/${prefix}_ccast_${tk}_${motion}_loop.caf`);
        out.push(`objects/pc/${prefix}/animation/${prefix}_ccast_${motion}_loop.caf`);
      } else {
        out.push(`cfire_${tk}_${motion}`);
        out.push(`cskill_${tk}_${motion}`);
        out.push(`cfire_${motion}`);
        out.push(motion);
        out.push(`objects/pc/${prefix}/animation/${prefix}_cfire_${tk}_${motion}.caf`);
        out.push(`objects/pc/${prefix}/animation/${prefix}_cskill_${tk}_${motion}.caf`);
        out.push(`objects/pc/${prefix}/animation/${prefix}_cfire_${motion}.caf`);
        out.push(`objects/pc/${prefix}/animation/${prefix}_${motion}.caf`);
      }
    }
  }

  const isHealOrBuff = /heal|buff|bless|cure|recover|shield|chant|song|return/.test(sub);
  const isMagic = /magical|spell|fire|ice|wind|earth|dark|light/.test(sub);
  const isHeavy = /power|smash|slam|cleave|heavy|strike|ferocious|rupture/.test(sub);
  const idx = String((Number(tpl?.id || 1) % 3) + 1).padStart(3, '0');

  for (const tk of tokens) {
    if (isCast) {
      out.push(`ccast_${tk}_${isHealOrBuff ? 'heal' : 'spell'}_001_loop`);
      out.push(`ccast_spell_001_loop`);
      out.push(`objects/pc/${prefix}/animation/${prefix}_ccast_${tk}_${isHealOrBuff ? 'heal' : 'magic'}_001_loop.caf`);
      out.push(`objects/pc/${prefix}/animation/${prefix}_ccast_spell_001_loop.caf`);
    } else if (isHealOrBuff) {
      out.push(`cfire_${tk}_heal_001`);
      out.push(`cfire_${tk}_buff_001`);
      out.push(`objects/pc/${prefix}/animation/${prefix}_cfire_${tk}_heal_001.caf`);
      out.push(`objects/pc/${prefix}/animation/${prefix}_cfire_${tk}_buff_001.caf`);
    } else if (isMagic) {
      out.push(`cfire_${tk}_magic_${idx}`);
      out.push(`cfire_${tk}_spell_001`);
      out.push(`objects/pc/${prefix}/animation/${prefix}_cfire_${tk}_magic_001.caf`);
      out.push(`objects/pc/${prefix}/animation/${prefix}_cskill_${tk}_001.caf`);
    } else if (isHeavy) {
      out.push(`cfire_${tk}_poweratk_001`);
      out.push(`cskill_${tk}_${idx}`);
      out.push(`objects/pc/${prefix}/animation/${prefix}_cskill_${tk}_001.caf`);
      out.push(`objects/pc/${prefix}/animation/${prefix}_cattack_${tk}_${idx}.caf`);
    } else {
      out.push(`cskill_${tk}_${idx}`);
      out.push(`cattack_${tk}_${idx}`);
      out.push(`objects/pc/${prefix}/animation/${prefix}_cskill_${tk}_001.caf`);
      out.push(`objects/pc/${prefix}/animation/${prefix}_cattack_${tk}_${idx}.caf`);
    }
  }
  return [...new Set(out)];
}

export function resolveCombatSfxCategory(tpl = null, phase = 'attack', weaponToken = '1hand') {
  if (phase === 'attack') {
    if (weaponToken === 'bow' || weaponToken === 'gun' || weaponToken === 'cannon') return 'ranged';
    if (weaponToken === 'orb' || weaponToken === 'book' || weaponToken === 'harp') return 'magic';
    return 'melee';
  }
  const text = `${tpl?.fireFx || ''} ${tpl?.hitFx || ''} ${tpl?.name || ''} ${tpl?.subType || ''}`.toLowerCase();
  if (/return/.test(text)) return 'teleport';
  if (/heal|cure|bless|buff|shield|song/.test(text)) return 'heal';
  if (/fire|flame|blaze|ice|frost|wind|lightning|dark|shadow|magic|spell/.test(text)) return 'magic';
  if (/bow|arrow|shot|gun/.test(text)) return 'ranged';
  return 'skill';
}

export function playResolvedUpperBodyAction(scene, protocol, { kind = 'attack', tpl = null, phase = 'fire', comboIdx = 0, blendSec = 0.08, fallbackState = 'ATTACK' } = {}) {
  const ctrl = scene?.animationController;
  if (!ctrl) return false;
  const prefix = resolveBodyPrefix(scene, protocol);
  const weaponToken = resolvePlayerWeaponToken(scene, protocol);
  const candidates = kind === 'attack'
    ? buildAutoAttackClipCandidates(prefix, weaponToken, comboIdx)
    : buildSkillClipCandidates(prefix, weaponToken, tpl, phase);
  if (typeof ctrl.playUpperBodyCandidates === 'function') {
    const started = ctrl.playUpperBodyCandidates(candidates, fallbackState, blendSec, phase === 'cast');
    if (started) return true;
  }
  return Boolean(ctrl.playUpperBodyAction?.(fallbackState, blendSec));
}
