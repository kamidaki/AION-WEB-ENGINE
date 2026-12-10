// frontend/js/app/ClassShowcasePresets.js
// Authentic Aion Classic 5.0 Class Selection equipment presets (exact *_login_* item IDs from client_items.xml).
// Covers armor sets, mainhand weapons, offhand dual-wields, shields, and Bard harps for all 14 classes,
// both factions (Elyos / Asmodian), and both genders (QA-09 Items 2B & 2C).

export const CLASS_PRESET_TOKEN = Object.freeze({
  1: 'fighter', 2: 'knight', 4: 'assassin', 5: 'ranger',
  7: 'wizard', 8: 'elementalist', 10: 'priest', 11: 'chanter',
  13: 'thunderer', 16: 'battlemaster', 19: 'lumines', 20: 'lumines',
  22: 'gunner', 25: 'runeblade'
});

/**
 * Helper to pick [elyosM, elyosF, asmoM, asmoF] index (0..3).
 */
function rgIdx(race, gender) {
  const isDark = Number(race) === 1 ? 1 : 0;
  const isFemale = Number(gender) === 0 ? 0 : 1;
  return isDark * 2 + isFemale;
}

const ARMOR_SETS = {
  // Official Classic 5.0 Arena PVP 03 showcase sets (rb/lt/ch/pl_*_login_[d_]man/woman_01)
  PL_LOGIN_01: {
    torso:    [110600485, 110600486, 110600487, 110600488],
    glove:    [111600456, 111600457, 111600458, 111600459],
    shoulder: [112600438, 112600439, 112600440, 112600441],
    leg:      [113600453, 113600454, 113600455, 113600456],
    foot:     [114600443, 114600444, 114600445, 114600446]
  },
  LT_LOGIN_01: {
    torso:    [110300460, 110300461, 110300462, 110300463],
    glove:    [111300431, 111300432, 111300433, 111300434],
    shoulder: [112300395, 112300396, 112300397, 112300398],
    leg:      [113300444, 113300445, 113300446, 113300447],
    foot:     [114300458, 114300459, 114300460, 114300461]
  },
  RB_LOGIN_01: {
    torso:    [110100499, 110100500, 110100501, 110100502],
    glove:    [111100429, 111100430, 111100431, 111100432],
    shoulder: [112100395, 112100396, 112100397, 112100398],
    leg:      [113100428, 113100429, 113100430, 113100431],
    foot:     [114100445, 114100446, 114100447, 114100448]
  },
  CH_LOGIN_01: {
    torso:    [110500488, 110500489, 110500490, 110500491],
    glove:    [111500468, 111500469, 111500470, 111500471],
    shoulder: [112500433, 112500434, 112500435, 112500436],
    leg:      [113500467, 113500468, 113500469, 113500470],
    foot:     [114500474, 114500475, 114500476, 114500477]
  },
  // Revenant / Thunderer (LT_Thunder01a + official headgear)
  LT_THUNDER_02: {
    helmet:   [125003043, 125003044, 125003043, 125003044],
    torso:    [110301331, 110301332, 110301333, 110301334],
    glove:    [111301276, 111301277, 111301278, 111301279],
    shoulder: [112301220, 112301221, 112301222, 112301223],
    leg:      [113301300, 113301301, 113301302, 113301303],
    foot:     [114301334, 114301335, 114301336, 114301337]
  },
  // Brawler / BattleMaster (LT_Battle01a)
  LT_BATTLE_04: {
    torso:    [110301389, 110301390, 110301391, 110301392],
    glove:    [111301332, 111301333, 111301334, 111301335],
    shoulder: [112301276, 112301277, 112301278, 112301279],
    leg:      [113301356, 113301357, 113301358, 113301359],
    foot:     [114301392, 114301393, 114301394, 114301395]
  },
  // Luminess (RB_Lumines01a — iridescent pastel dress)
  RB_LUMINES_01: {
    torso:    [110101549, 110101549, 110101549, 110101549],
    glove:    [111101417, 111101417, 111101417, 111101417],
    shoulder: [112101376, 112101376, 112101376, 112101376],
    leg:      [113101435, 113101435, 113101435, 113101435],
    foot:     [114101465, 114101465, 114101465, 114101465]
  },
  // Phoenix / Gunner (LT_Gunner01a + official headgear)
  LT_GUNNER_05: {
    helmet:   [125003442, 125003442, 125003442, 125003442],
    torso:    [110301462, 110301462, 110301462, 110301462],
    glove:    [111301392, 111301392, 111301392, 111301392],
    shoulder: [112301340, 112301340, 112301340, 112301340],
    leg:      [113301413, 113301413, 113301413, 113301413],
    foot:     [114301452, 114301452, 114301452, 114301452]
  },
  // Soul Reaper / Runeblade (PL_RuneBlade01a + spiked crown helm AAion0014)
  PL_RUNEBLADE_02: {
    helmet:   [125300045, 125300045, 125300045, 125300045],
    torso:    [110601376, 110601376, 110601376, 110601376],
    glove:    [111601346, 111601346, 111601346, 111601346],
    shoulder: [112601325, 112601325, 112601325, 112601325],
    leg:      [113601334, 113601334, 113601334, 113601334],
    foot:     [114601335, 114601335, 114601335, 114601335]
  }
};

const SHIELD_LOGIN = [115001380, 115001379, 115001382, 115001381]; // [LM, LF, DM, DF]

/**
 * Builds the exact authentic Class Selection visibleItems array (armor + drawn weapons/shield)
 * for any of the 14 Aion Classic 5.0 classes, race (0=Elyos, 1=Asmo), and gender (0=Male, 1=Female).
 */
export function buildClassShowcaseVisibleItems(race, gender, classId) {
  const cid = Number(classId) || 25;
  const isDark = Number(race) === 1;
  const isFemale = Number(gender) !== 0;
  const idx = rgIdx(race, gender);

  let armorKey = 'PL_LOGIN_01';
  let mainWeapon = 0;
  let subWeapon = 0;

  switch (cid) {
    case 1: // Gladiator (Polearm + Plate)
      armorKey = 'PL_LOGIN_01';
      mainWeapon = isDark ? 101300009 : 101300008; // PA_IDarenaPVP03
      break;
    case 2: // Templar (Sword + Shield + Plate)
      armorKey = 'PL_LOGIN_01';
      mainWeapon = isDark ? 100000035 : 100000034; // SW_IDarenaPVP03
      subWeapon = SHIELD_LOGIN[idx];               // SH_IDarenaPVP03
      break;
    case 4: // Assassin (Dual Daggers + Leather)
      armorKey = 'LT_LOGIN_01';
      mainWeapon = isDark ? 100200089 : 100200088; // DA_IDarenaPVP03
      subWeapon = mainWeapon;
      break;
    case 5: // Ranger (Bow + Leather)
      armorKey = 'LT_LOGIN_01';
      mainWeapon = isDark ? 101700022 : 101700021; // BW_IDarenaPVP03
      break;
    case 7: // Sorcerer (Orb + Cloth Robe)
      armorKey = 'RB_LOGIN_01';
      mainWeapon = isDark ? 100500011 : 100500010; // OR_IDarenaPVP03
      break;
    case 8: // Spiritmaster (Spellbook + Cloth Robe)
      armorKey = 'RB_LOGIN_01';
      mainWeapon = isDark ? 100600011 : 100600010; // BO_IDarenaPVP03
      break;
    case 10: // Cleric (Fiery Mace + Chain — official AAion0015 has NO shield!)
      armorKey = 'CH_LOGIN_01';
      mainWeapon = isDark ? 100100006 : 100100005; // MA_IDarenaPVP03
      break;
    case 11: // Chanter (Staff + Chain)
      armorKey = 'CH_LOGIN_01';
      mainWeapon = isDark ? 101500014 : 101500013; // ST_IDarenaPVP03
      break;
    case 13: // Revenant / Thunderer (Dual Chainblades + Thunder01a Leather)
      armorKey = 'LT_THUNDER_02';
      mainWeapon = isDark ? 102400004 : 102400003; // CB_Thunder01a (_r + _l auto-paired)
      break;
    case 16: // Brawler / BattleMaster (Dual Gauntlets + Battle01a Leather)
      armorKey = 'LT_BATTLE_04';
      mainWeapon = isDark ? 102500003 : 102500002; // GT_Battle01a (_r + _l auto-paired)
      break;
    case 19: // Luminess (Dimension Sword + Lumines01a Robe)
      armorKey = 'RB_LUMINES_01';
      mainWeapon = isDark ? 102600048 : 102600047; // DS_Lumines01a
      break;
    case 20: // Bard / Songweaver (Official Harp + Luminess F / Sorcerer M showcase outfit, per harp_fix.h:952)
      armorKey = isFemale ? 'RB_LUMINES_01' : 'RB_LOGIN_01';
      mainWeapon = isDark ? 102001020 : (isFemale ? 102099908 : 102000908); // HA_IDVritra01a / HA_IDRun01a + stick
      break;
    case 22: // Phoenix / Gunner (Dual Pistols + Gunner01a Leather)
      armorKey = 'LT_GUNNER_05';
      mainWeapon = 101800053; // GU_IDTiamat01a
      subWeapon = 101800053;
      break;
    case 25: // Soul Reaper / Runeblade (Runesword + RuneBlade01a Plate)
    default:
      armorKey = 'PL_RUNEBLADE_02';
      mainWeapon = 102700001; // RS_RuneBlade01a
      break;
  }

  const set = ARMOR_SETS[armorKey] || ARMOR_SETS.PL_RUNEBLADE_02;
  const items = [];
  if (mainWeapon > 0) items.push({ slot: 1, itemId: mainWeapon, color: 0 });
  if (subWeapon > 0) items.push({ slot: 2, itemId: subWeapon, color: 0 });
  if (set.helmet && set.helmet[idx]) items.push({ slot: 4, itemId: set.helmet[idx], color: 0 });
  items.push(
    { slot: 8, itemId: set.torso[idx], color: 0 },
    { slot: 16, itemId: set.glove[idx], color: 0 },
    { slot: 32, itemId: set.foot[idx], color: 0 },
    { slot: 2048, itemId: set.shoulder[idx], color: 0 },
    { slot: 4096, itemId: set.leg[idx], color: 0 }
  );
  return items;
}

/**
 * Fallback mesh-prefix list if client_items.xml has not finished indexing yet.
 */
export function resolveClassShowcaseArmorSets(race, gender, classId) {
  const c = `${Number(race) === 1 ? 'd' : 'l'}${Number(gender) === 0 ? 'm' : 'f'}`;
  const isFemale = Number(gender) !== 0;
  const id = Number(classId) || 25;
  if (id === 25) return [`${c}pl_runeblade01a`, `${c}pl_idarenapvp03`, `${c}pl_core01`];
  if (id === 22) return [`${c}lt_gunner01a`, `${c}lt_idarenapvp03`, `${c}lt_core01`];
  if (id === 19) return [`${c}rb_lumines01a`, `${c}rb_idarenapvp03`, `${c}rb_core01`];
  if (id === 20) return isFemale ? [`${c}rb_lumines01a`, `${c}rb_idarenapvp03`] : [`${c}rb_idarenapvp03`, `${c}rb_core01`];
  if (id === 13) return [`${c}lt_thunder01a`, `${c}lt_idarenapvp03`, `${c}lt_core01`];
  if (id === 16) return [`${c}lt_battle01a`, `${c}lt_idarenapvp03`, `${c}lt_core01`];
  if (id === 1 || id === 2) return [`${c}pl_idarenapvp03`, `${c}pl_core01`, `${c}pl_a003`];
  if (id === 4 || id === 5) return [`${c}lt_idarenapvp03`, `${c}lt_core01`, `${c}lt_a003`];
  if (id === 7 || id === 8) return [`${c}rb_idarenapvp03`, `${c}rb_core01`, `${c}rb_a003`];
  return [`${c}ch_idarenapvp03`, `${c}ch_core01`, `${c}ch_a003`];
}

export function resolveClassPresetFilenameToken(gender, classId) {
  const id = Number(classId) || 25;
  if (id === 20) return Number(gender) === 0 ? 'wizard' : 'lumines';
  return CLASS_PRESET_TOKEN[id] || 'runeblade';
}
