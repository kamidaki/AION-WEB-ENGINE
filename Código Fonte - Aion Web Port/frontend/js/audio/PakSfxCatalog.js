// frontend/js/audio/PakSfxCatalog.js
// Verified Aion Classic 5.0 client PAK .ogg audio catalogs scanned directly from
// Sounds/UI/UI.pak (205 entries) and Sounds/effect/*.pak (1,876 entries).

export const UI_PAK_SFX = Object.freeze({
  window_open: ['sounds/ui/01open.ogg'],
  window_close: ['sounds/ui/01close.ogg'],
  click: ['sounds/ui/button_click_a.ogg'],
  tab: ['sounds/ui/button_change_a.ogg', 'sounds/ui/button_click_a.ogg'],
  fly: ['sounds/ui/button_fly_a.ogg', 'sounds/item/item_acc_wing.ogg'],
  equip: ['sounds/ui/alert_equip_item_a.ogg'],
  use_item: ['sounds/ui/alert_useitem_a.ogg'],
  loot: ['sounds/ui/alert_item_a.ogg'],
  drop: ['sounds/ui/alert_drop_item_a.ogg'],
  delete_item: ['sounds/ui/alert_delete_item_a.ogg'],
  mail: ['sounds/ui/alert_mail_a.ogg'],
  quest_accept: ['sounds/ui/alert_quest_get_a.ogg'],
  quest_complete: ['sounds/ui/alert_quest_reward_a.ogg'],
  levelup: ['sounds/effect/levelup.ogg', 'sounds/ui/alert_levelup_a.ogg']
});

export const SKILL_EFFECT_PAK_SFX = Object.freeze({
  heal: [
    'sounds/effect/d2_mskill_normalheal_fire_01.ogg',
    'sounds/effect/d2_mskill_normalheal_cast_01.ogg',
    'sounds/effect/godelitedm_heal_fire.ogg'
  ],
  teleport: [
    'sounds/effect/recall_corridor_fire_01.ogg',
    'sounds/effect/direct_portal.ogg',
    'sounds/effect/idtartaros_h_skill_teleport_fire_01.ogg'
  ],
  fire: [
    'sounds/effect/burst_fireball_02.ogg',
    'sounds/effect/d2_mskill_ballfire_cast_01.ogg',
    'sounds/effect/d2_mskill_stormfire_cast_01.ogg'
  ],
  ice: [
    'sounds/effect/d2_mskill_common_icehit_01.ogg',
    'sounds/effect/d2_mskill_common_iceammo_01.ogg',
    'sounds/effect/drakanscientist_ice_poweratk_01_fire.ogg'
  ],
  thunder: [
    'sounds/effect/altar_thunder_dragon_01.ogg',
    'sounds/effect/d2_mskill_stormlight_cast_01.ogg'
  ],
  buff: [
    'sounds/effect/drakanrider_ere_shield_fire_01.ogg',
    'sounds/effect/drakanere_buff_01.ogg',
    'sounds/effect/f6_named_soul_buff_fire_01.ogg'
  ],
  magic: [
    'sounds/effect/d2_mskill_balllight_cast_01.ogg',
    'sounds/effect/d2_mskill_ballfire_cast_01.ogg',
    'sounds/effect/burst_fireball_02.ogg'
  ],
  cast: [
    'sounds/effect/d2_mskill_balllight_cast_01.ogg',
    'sounds/effect/antrika_pointfire_cast_01.ogg',
    'sounds/effect/d2_mskill_normalheal_cast_01.ogg'
  ],
  skill: [
    'sounds/effect/skill_warpoweratk_fire_a.ogg',
    'sounds/effect/d2_mskill_stormfire_cast_01.ogg',
    'sounds/effect/d2_mskill_balllight_cast_01.ogg'
  ]
});

export function resolveSkillEffectPakCandidates(category = '', hint = '') {
  const cat = String(category || '').trim().toLowerCase();
  const h = String(hint || '').trim().toLowerCase();
  if (cat === 'heal' || /heal|cure|recover|regen|cura|restaur/.test(h)) return SKILL_EFFECT_PAK_SFX.heal;
  if (cat === 'teleport' || /teleport|return|recall|portal|retorno/.test(h)) return SKILL_EFFECT_PAK_SFX.teleport;
  if (cat === 'ice' || /ice|frost|freeze|cold|gelo|congel/.test(h)) return SKILL_EFFECT_PAK_SFX.ice;
  if (cat === 'thunder' || /thunder|lightning|shock|storm|raio|trov/.test(h)) return SKILL_EFFECT_PAK_SFX.thunder;
  if (cat === 'fire' || /fire|flame|blaze|inferno|magma|fogo|chama/.test(h)) return SKILL_EFFECT_PAK_SFX.fire;
  if (cat === 'buff' || /buff|shield|protect|bless|aura|barrier|escudo|ben[cç]/.test(h)) return SKILL_EFFECT_PAK_SFX.buff;
  if (SKILL_EFFECT_PAK_SFX[cat]) return SKILL_EFFECT_PAK_SFX[cat];
  return [];
}
