// frontend/js/effects/VisualEffectsCatalog.js
// Centralized Visual Effects Catalog for AION WEB ENGINE across ALL 4 domains:
// World, Objects, NPCs/Players (Entities), and UI.
// Calibrated directly against native Aion Classic 5.0 screenshots (AAion0003..AAion0040).

export const VFX_DOMAINS = Object.freeze({
  WORLD: 'world',
  OBJECT: 'object',
  ENTITY: 'entity',
  UI: 'ui'
});

export const VFX_PRIORITY = Object.freeze({
  AMBIENT: 1,
  NORMAL: 2,
  HIGH: 3,
  CRITICAL: 4
});

export const VISUAL_EFFECTS_CATALOG = Object.freeze({
  // ======================== 1. WORLD DOMAIN ========================
  'world.atmosphere.fog': {
    id: 'world.atmosphere.fog',
    domain: VFX_DOMAINS.WORLD,
    kind: 'atmosphere',
    priority: VFX_PRIORITY.AMBIENT,
    loop: true,
    durationMs: 0,
    color: [0.55, 0.70, 0.90],
    intensity: 1.0,
    backends: ['webgpu', 'webgl2']
  },
  'world.atmosphere.dust': {
    id: 'world.atmosphere.dust',
    domain: VFX_DOMAINS.WORLD,
    kind: 'particles',
    priority: VFX_PRIORITY.AMBIENT,
    loop: true,
    durationMs: 0,
    bucket: 'gold',
    count: 14,
    radius: 12.0,
    color: [1.0, 0.90, 0.68],
    opacity: 0.36,
    backends: ['webgpu', 'webgl2']
  },
  'world.atmosphere.sunshaft': {
    id: 'world.atmosphere.sunshaft',
    domain: VFX_DOMAINS.WORLD,
    kind: 'post_grade',
    priority: VFX_PRIORITY.AMBIENT,
    loop: true,
    durationMs: 0,
    color: [1.0, 0.92, 0.76],
    intensity: 0.42,
    backends: ['webgpu', 'webgl2']
  },
  'world.portal.shimmer': {
    id: 'world.portal.shimmer',
    domain: VFX_DOMAINS.WORLD,
    kind: 'particles',
    priority: VFX_PRIORITY.NORMAL,
    loop: true,
    durationMs: 0,
    bucket: 'magic',
    count: 18,
    radius: 2.2,
    color: [0.38, 0.80, 1.0],
    opacity: 0.62,
    backends: ['webgpu', 'webgl2']
  },

  // ======================== 2. OBJECT DOMAIN ========================
  'object.hover.rim': {
    id: 'object.hover.rim',
    domain: VFX_DOMAINS.OBJECT,
    kind: 'rim_highlight',
    priority: VFX_PRIORITY.NORMAL,
    loop: true,
    durationMs: 0,
    color: [0.95, 0.82, 0.46],
    intensity: 0.68,
    backends: ['webgpu', 'webgl2']
  },
  'object.select.pulse': {
    id: 'object.select.pulse',
    domain: VFX_DOMAINS.OBJECT,
    kind: 'decal',
    priority: VFX_PRIORITY.HIGH,
    loop: true,
    durationMs: 0,
    decalVariant: 'target',
    colorRgb: [242, 206, 102],
    radius: 1.45,
    backends: ['webgpu', 'webgl2']
  },
  'object.interact.sparkle': {
    id: 'object.interact.sparkle',
    domain: VFX_DOMAINS.OBJECT,
    kind: 'particles',
    priority: VFX_PRIORITY.NORMAL,
    loop: false,
    durationMs: 1100,
    bucket: 'gold',
    count: 10,
    radius: 0.9,
    color: [1.0, 0.88, 0.48],
    opacity: 0.75,
    backends: ['webgpu', 'webgl2']
  },

  // ======================== 3. ENTITY (NPC / PLAYER) DOMAIN ========================
  // Native red runic ground target ring (AAion0033..AAion0035)
  'entity.target.ring': {
    id: 'entity.target.ring',
    domain: VFX_DOMAINS.ENTITY,
    kind: 'decal',
    priority: VFX_PRIORITY.CRITICAL,
    loop: true,
    durationMs: 0,
    decalVariant: 'target_runic',
    colorRgb: [255, 42, 34],
    radius: 1.35,
    spinSpeed: 0.65,
    backends: ['webgpu', 'webgl2']
  },
  'entity.target.ring_friendly': {
    id: 'entity.target.ring_friendly',
    domain: VFX_DOMAINS.ENTITY,
    kind: 'decal',
    priority: VFX_PRIORITY.CRITICAL,
    loop: true,
    durationMs: 0,
    decalVariant: 'target_runic',
    colorRgb: [72, 232, 122],
    radius: 1.32,
    spinSpeed: 0.45,
    backends: ['webgpu', 'webgl2']
  },
  'entity.target.ring_neutral': {
    id: 'entity.target.ring_neutral',
    domain: VFX_DOMAINS.ENTITY,
    kind: 'decal',
    priority: VFX_PRIORITY.CRITICAL,
    loop: true,
    durationMs: 0,
    decalVariant: 'target_runic',
    colorRgb: [248, 204, 72],
    radius: 1.32,
    spinSpeed: 0.50,
    backends: ['webgpu', 'webgl2']
  },
  'entity.weapon.enchant_emerald': {
    id: 'entity.weapon.enchant_emerald',
    domain: VFX_DOMAINS.ENTITY,
    kind: 'enchant_glow',
    priority: VFX_PRIORITY.HIGH,
    loop: true,
    durationMs: 0,
    color: [0.30, 1.0, 0.62],
    emissive: 1.65,
    backends: ['webgpu', 'webgl2']
  },
  'entity.weapon.enchant_amethyst': {
    id: 'entity.weapon.enchant_amethyst',
    domain: VFX_DOMAINS.ENTITY,
    kind: 'enchant_glow',
    priority: VFX_PRIORITY.HIGH,
    loop: true,
    durationMs: 0,
    color: [0.76, 0.40, 1.0],
    emissive: 1.72,
    backends: ['webgpu', 'webgl2']
  },
  'entity.weapon.enchant_crimson': {
    id: 'entity.weapon.enchant_crimson',
    domain: VFX_DOMAINS.ENTITY,
    kind: 'enchant_glow',
    priority: VFX_PRIORITY.HIGH,
    loop: true,
    durationMs: 0,
    color: [1.0, 0.34, 0.18],
    emissive: 1.80,
    backends: ['webgpu', 'webgl2']
  },
  'entity.combat.hit_flash': {
    id: 'entity.combat.hit_flash',
    domain: VFX_DOMAINS.ENTITY,
    kind: 'hit_flash',
    priority: VFX_PRIORITY.HIGH,
    loop: false,
    durationMs: 220,
    color: [1.0, 0.86, 0.65],
    intensity: 1.35,
    backends: ['webgpu', 'webgl2']
  },
  'entity.combat.skill_cast': {
    id: 'entity.combat.skill_cast',
    domain: VFX_DOMAINS.ENTITY,
    kind: 'particles',
    priority: VFX_PRIORITY.HIGH,
    loop: false,
    durationMs: 1200,
    bucket: 'magic',
    count: 14,
    radius: 1.25,
    color: [0.46, 0.84, 1.0],
    opacity: 0.72,
    backends: ['webgpu', 'webgl2']
  },
  'entity.combat.skill_impact': {
    id: 'entity.combat.skill_impact',
    domain: VFX_DOMAINS.ENTITY,
    kind: 'particles',
    priority: VFX_PRIORITY.CRITICAL,
    loop: false,
    durationMs: 750,
    bucket: 'gold',
    count: 18,
    radius: 1.65,
    color: [1.0, 0.62, 0.20],
    opacity: 0.88,
    backends: ['webgpu', 'webgl2']
  },
  'entity.combat.damage_text': {
    id: 'entity.combat.damage_text',
    domain: VFX_DOMAINS.ENTITY,
    kind: 'combat_text',
    priority: VFX_PRIORITY.CRITICAL,
    loop: false,
    durationMs: 1600,
    sctKind: 'hit',
    backends: ['webgpu', 'webgl2']
  },
  'entity.combat.stun_text': {
    id: 'entity.combat.stun_text',
    domain: VFX_DOMAINS.ENTITY,
    kind: 'combat_text',
    priority: VFX_PRIORITY.CRITICAL,
    loop: false,
    durationMs: 1750,
    sctKind: 'status',
    backends: ['webgpu', 'webgl2']
  },
  'entity.aura.buff': {
    id: 'entity.aura.buff',
    domain: VFX_DOMAINS.ENTITY,
    kind: 'particles',
    priority: VFX_PRIORITY.NORMAL,
    loop: false,
    durationMs: 1400,
    bucket: 'gold',
    count: 12,
    radius: 1.1,
    color: [0.96, 0.86, 0.42],
    opacity: 0.68,
    backends: ['webgpu', 'webgl2']
  },
  'entity.aura.debuff': {
    id: 'entity.aura.debuff',
    domain: VFX_DOMAINS.ENTITY,
    kind: 'particles',
    priority: VFX_PRIORITY.NORMAL,
    loop: false,
    durationMs: 1300,
    bucket: 'smoke',
    count: 10,
    radius: 1.0,
    color: [0.88, 0.24, 0.36],
    opacity: 0.62,
    backends: ['webgpu', 'webgl2']
  },
  'entity.lifecycle.spawn': {
    id: 'entity.lifecycle.spawn',
    domain: VFX_DOMAINS.ENTITY,
    kind: 'fade_spawn',
    priority: VFX_PRIORITY.NORMAL,
    loop: false,
    durationMs: 420,
    color: [0.68, 0.88, 1.0],
    backends: ['webgpu', 'webgl2']
  },
  'entity.lifecycle.despawn': {
    id: 'entity.lifecycle.despawn',
    domain: VFX_DOMAINS.ENTITY,
    kind: 'fade_despawn',
    priority: VFX_PRIORITY.NORMAL,
    loop: false,
    durationMs: 360,
    color: [0.50, 0.62, 0.82],
    backends: ['webgpu', 'webgl2']
  },
  'entity.flight.wing_burst': {
    id: 'entity.flight.wing_burst',
    domain: VFX_DOMAINS.ENTITY,
    kind: 'particles',
    priority: VFX_PRIORITY.HIGH,
    loop: false,
    durationMs: 950,
    bucket: 'gold',
    count: 16,
    radius: 1.8,
    color: [0.94, 0.96, 1.0],
    opacity: 0.80,
    backends: ['webgpu', 'webgl2']
  },

  // ======================== 4. UI DOMAIN ========================
  'ui.window.open': {
    id: 'ui.window.open',
    domain: VFX_DOMAINS.UI,
    kind: 'css_class',
    priority: VFX_PRIORITY.NORMAL,
    loop: false,
    durationMs: 180,
    cssClass: 'aion-vfx-window-open',
    backends: ['webgpu', 'webgl2']
  },
  'ui.window.close': {
    id: 'ui.window.close',
    domain: VFX_DOMAINS.UI,
    kind: 'css_class',
    priority: VFX_PRIORITY.NORMAL,
    loop: false,
    durationMs: 140,
    cssClass: 'aion-vfx-window-close',
    backends: ['webgpu', 'webgl2']
  },
  'ui.slot.hover': {
    id: 'ui.slot.hover',
    domain: VFX_DOMAINS.UI,
    kind: 'css_class',
    priority: VFX_PRIORITY.AMBIENT,
    loop: false,
    durationMs: 220,
    cssClass: 'aion-vfx-slot-hover',
    backends: ['webgpu', 'webgl2']
  },
  'ui.slot.select': {
    id: 'ui.slot.select',
    domain: VFX_DOMAINS.UI,
    kind: 'css_class',
    priority: VFX_PRIORITY.NORMAL,
    loop: false,
    durationMs: 280,
    cssClass: 'aion-vfx-slot-select',
    backends: ['webgpu', 'webgl2']
  },
  'ui.slot.equip': {
    id: 'ui.slot.equip',
    domain: VFX_DOMAINS.UI,
    kind: 'css_class',
    priority: VFX_PRIORITY.HIGH,
    loop: false,
    durationMs: 520,
    cssClass: 'aion-vfx-slot-equip',
    backends: ['webgpu', 'webgl2']
  },
  'ui.slot.locked': {
    id: 'ui.slot.locked',
    domain: VFX_DOMAINS.UI,
    kind: 'css_class',
    priority: VFX_PRIORITY.NORMAL,
    loop: false,
    durationMs: 360,
    cssClass: 'aion-vfx-slot-locked-shake',
    backends: ['webgpu', 'webgl2']
  },
  'ui.slot.rarity_glint': {
    id: 'ui.slot.rarity_glint',
    domain: VFX_DOMAINS.UI,
    kind: 'css_class',
    priority: VFX_PRIORITY.AMBIENT,
    loop: false,
    durationMs: 700,
    cssClass: 'aion-vfx-rarity-glint',
    backends: ['webgpu', 'webgl2']
  },
  'ui.cooldown.ready': {
    id: 'ui.cooldown.ready',
    domain: VFX_DOMAINS.UI,
    kind: 'css_class',
    priority: VFX_PRIORITY.HIGH,
    loop: false,
    durationMs: 420,
    cssClass: 'aion-vfx-cooldown-ready',
    backends: ['webgpu', 'webgl2']
  },
  'ui.chain.ready': {
    id: 'ui.chain.ready',
    domain: VFX_DOMAINS.UI,
    kind: 'css_class',
    priority: VFX_PRIORITY.HIGH,
    loop: true,
    durationMs: 0,
    cssClass: 'aion-vfx-chain-ready',
    backends: ['webgpu', 'webgl2']
  },
  'ui.tooltip.enter': {
    id: 'ui.tooltip.enter',
    domain: VFX_DOMAINS.UI,
    kind: 'css_class',
    priority: VFX_PRIORITY.NORMAL,
    loop: false,
    durationMs: 130,
    cssClass: 'aion-vfx-tooltip-enter',
    backends: ['webgpu', 'webgl2']
  },
  'ui.toast.banner': {
    id: 'ui.toast.banner',
    domain: VFX_DOMAINS.UI,
    kind: 'css_class',
    priority: VFX_PRIORITY.HIGH,
    loop: false,
    durationMs: 520,
    cssClass: 'aion-vfx-toast-enter',
    backends: ['webgpu', 'webgl2']
  }
});

export function getCatalogPreset(effectId) {
  return VISUAL_EFFECTS_CATALOG[effectId] || null;
}

export function listCatalogIdsByDomain(domain = null) {
  const all = Object.values(VISUAL_EFFECTS_CATALOG);
  return (domain ? all.filter((e) => e.domain === domain) : all).map((e) => e.id);
}
