// frontend/js/scene/EquipmentVfxHelper.js
// Classifies elemental/signature/enchant/godstone VFX emitters for equipped Aion weapons and armor
// (e.g., IDarenaPVP03 magma/flame showcase gear, RS_RuneBlade01a green Soul Reaper aura, Thunder01a arcs,
// godstone elemental prefixes) and spawns lightweight continuous wisps synced to live bone world positions.

const VFX_PROFILES = Object.freeze({
  magma: { bucket: 'gold', color: [1.0, 0.40, 0.08], size: 0.34, radius: 0.24, durationSec: 0.78, count: 3, motion: 'spiral' },
  soul_green: { bucket: 'magic', color: [0.16, 1.0, 0.46], size: 0.36, radius: 0.26, durationSec: 0.85, count: 3, motion: 'spiral' },
  thunder: { bucket: 'magic', color: [0.42, 0.90, 1.0], size: 0.28, radius: 0.24, durationSec: 0.56, count: 3, motion: 'radial' },
  lumines: { bucket: 'magic', color: [0.80, 0.66, 1.0], size: 0.28, radius: 0.26, durationSec: 0.82, count: 3, motion: 'spiral' },
  poison: { bucket: 'smoke', color: [0.30, 0.96, 0.22], size: 0.30, radius: 0.22, durationSec: 0.78, count: 2, motion: 'spiral' },
  ice: { bucket: 'magic', color: [0.48, 0.92, 1.0], size: 0.28, radius: 0.22, durationSec: 0.76, count: 3, motion: 'ring' },
  holy: { bucket: 'gold', color: [1.0, 0.92, 0.56], size: 0.28, radius: 0.22, durationSec: 0.76, count: 3, motion: 'ring' },
  dark: { bucket: 'magic', color: [0.70, 0.24, 1.0], size: 0.30, radius: 0.24, durationSec: 0.78, count: 3, motion: 'spiral' }
});

export function classifyEquipmentVfxProfile(refText = '', shaderName = '', enchantLevel = 0) {
  const s = `${refText} ${shaderName}`.toLowerCase();
  if (/runeblade01|soulreaper|soul_reaper|dmsword.*green|rs_runeblade/.test(s)) return VFX_PROFILES.soul_green;
  if (/idarenapvp03|aion_char_flame|aion_char_weaponflame|tahabata|tiamat|vritra|magma|lava|flame|fire|inferno|blaze/.test(s)) {
    return VFX_PROFILES.magma;
  }
  if (/thunder|lightning|storm|volt|shock/.test(s)) return VFX_PROFILES.thunder;
  if (/lumines|astral|prism|celest/.test(s)) return VFX_PROFILES.lumines;
  if (/poison|venom|toxin|blight|plague/.test(s)) return VFX_PROFILES.poison;
  if (/\b(?:frost|ice|glacial|winter|snow|aqua)\b/.test(s)) return VFX_PROFILES.ice;
  if (/\b(?:darkness|abyssal|shadow|drana|void|doom|cursed)\b/.test(s)) return VFX_PROFILES.dark;
  if (/\b(?:holy|siel|kaisen|lumiel|marchutan|yustiel|radiant)\b/.test(s) || Number(enchantLevel) >= 10) {
    return VFX_PROFILES.holy;
  }
  return null;
}

export function emitEquippedItemVfxStep(vfxParticles, renderItems, modelMatrix, nowMs, state) {
  if (!vfxParticles || typeof vfxParticles.spawnBurst !== 'function' || !Array.isArray(renderItems)) return;
  const lastMs = Number(state?._lastEquipVfxMs || 0);
  if ((nowMs - lastMs) < 90) return;
  if (state) state._lastEquipVfxMs = nowMs;

  let emitted = 0;
  for (let i = 0; i < renderItems.length && emitted < 6; i++) {
    const it = renderItems[i];
    if (!it || it.visible === false || it._hiddenThisFrame === true || it.isNameplate || it.isLocalPlayerNameplate) continue;
    const boneRef = it.attachBone || it.boneName || '';
    const isWeaponOrAttach = it.category === 'weapon' || it.attachKind === 'weapon' || Boolean(boneRef && /hand|weapon|shield|wing/i.test(boneRef));
    const nmPath = String(it.name || it.path || '').toLowerCase();
    const isMagmaChest = /idarenapvp03|runeblade01|aion_char_flame/.test(nmPath) && /body|torso|shoulder/i.test(nmPath);
    if (!isWeaponOrAttach && !isMagmaChest) continue;
    const shName = it.shaderName || it.materialDescs?.shaderName || '';
    const prof = it._equipVfxProfile !== undefined
      ? it._equipVfxProfile
      : (it._equipVfxProfile = classifyEquipmentVfxProfile(`${it.name || ''} ${it.path || ''} ${it.fxName || ''} ${it.bladeFx || ''}`, shName, it.enchantLevel || 0));
    if (!prof) continue;

    const mat = it.worldMatrix || it.modelMatrix || modelMatrix;
    if (!mat || mat.length < 16) continue;
    const bx = mat[12], by = mat[13], bz = mat[14];
    if (!Number.isFinite(bx) || !Number.isFinite(by) || !Number.isFinite(bz)) continue;
    if (isMagmaChest) {
      vfxParticles.spawnBurst({
        position: [bx, by + 0.78, bz],
        bucket: prof.bucket,
        color: prof.color,
        count: 1,
        radius: 0.22,
        size: prof.size * 0.48,
        durationSec: Math.min(0.58, prof.durationSec * 0.75),
        motion: prof.motion || 'spiral'
      });
    } else {
      // Sample along weapon axis (hilt -> mid-blade -> tip) so elemental flames & Soul Reaper runeblades visibly coat the weapon
      const ax = Number(mat[4]) || 0, ay = Number(mat[5]) || 1, az = Number(mat[6]) || 0;
      const aLen = Math.hypot(ax, ay, az) || 1.0;
      const ux = ax / aLen, uy = ay / aLen, uz = az / aLen;
      const phase = ((nowMs * 0.004) + i * 1.7) % 1.0;
      const bladeOff = 0.08 + phase * 0.58;
      vfxParticles.spawnBurst({
        position: [bx + ux * bladeOff, by + uy * bladeOff, bz + uz * bladeOff],
        bucket: prof.bucket,
        color: prof.color,
        count: prof.count,
        radius: Math.min(0.24, prof.radius),
        size: prof.size * 0.82,
        durationSec: Math.min(0.75, prof.durationSec * 0.90),
        motion: prof.motion || 'spiral'
      });
    }
    emitted++;
  }
}

export function spawnLevelUpPillar(vfxParticles, pos) {
  if (!vfxParticles || !Array.isArray(pos) || pos.length < 3) return 0;
  const ox = Number(pos[0]) || 0;
  const oy = Number(pos[1]) || 0;
  const oz = Number(pos[2]) || 0;
  let total = 0;
  if (typeof vfxParticles.spawnBurst === 'function') {
    total += vfxParticles.spawnBurst({
      position: [ox, oy + 0.15, oz],
      bucket: 'gold',
      color: [1.0, 0.90, 0.42],
      count: 22,
      radius: 1.35,
      size: 0.52,
      durationSec: 1.65,
      motion: 'ring'
    }) || 0;
    total += vfxParticles.spawnBurst({
      position: [ox, oy + 0.4, oz],
      bucket: 'gold',
      color: [1.0, 0.96, 0.68],
      count: 28,
      radius: 0.95,
      size: 0.44,
      durationSec: 2.2,
      motion: 'spiral'
    }) || 0;
  }
  if (Array.isArray(vfxParticles.particles)) {
    const beamStyle = {
      texPath: 'effects/share/levelup_lights.dds',
      ambient: [1.0, 0.92, 0.52],
      emissive: 2.4,
      additive: true,
      opacity: 0.68,
      driftSpeed: 0.0
    };
    vfxParticles.particles.push({
      bucket: 'gold',
      oneShot: true,
      originX: ox,
      originY: oy + 2.4,
      originZ: oz,
      x: ox,
      y: oy + 2.4,
      z: oz,
      radius: 0,
      angle: 0,
      life: 0,
      lifeRate: 0.42,
      size: 1.65,
      heightY: 5.2,
      isVerticalBeam: true,
      motion: 'beam',
      styleKey: 'levelup_pillar_gold',
      styleSpec: beamStyle,
      driftSpeed: 0.0,
      isStar: false,
      isLight: true,
      twinklePhase: 0,
      twinkleFreq: 0
    });
    total += 1;
  }
  return total;
}
