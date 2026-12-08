// frontend/js/ui/hud/TargetInfoEnhancer.js
// Authentic Aion Classic 5.0 Target Info telemetry (AAion0032..AAion0040):
// Altitude/Distance dual box, Hostile/Neutral/Friendly attitude styling, and glowing runic ground target ring VFX.

export function computeTargetTelemetry(playerPos, targetPos) {
  const px = Number(playerPos?.[0]) || 0;
  const py = Number(playerPos?.[1]) || 0;
  const pz = Number(playerPos?.[2]) || 0;
  const tx = Number(targetPos?.[0]) || 0;
  const ty = Number(targetPos?.[1]) || 0;
  const tz = Number(targetPos?.[2]) || 0;
  const dist2d = Math.hypot(tx - px, tz - pz);
  const altDiff = ty - py;
  const altSymbol = Math.abs(altDiff) < 0.8 ? '=' : (altDiff > 0 ? '\u2191' : '\u2193');
  const altText = Math.abs(altDiff) < 0.8
    ? '='
    : `${altSymbol} ${Math.abs(Math.round(altDiff))}m`;
  return {
    distanceM: Number(dist2d.toFixed(1)),
    altitudeDiffM: Number(altDiff.toFixed(1)),
    altitudeSymbol: altSymbol,
    altitudeText: altText,
    distanceText: `${dist2d.toFixed(1)}m`
  };
}

export function classifyTargetAttitude(target, isSelf = false) {
  if (isSelf) return 'friendly';
  if (target?.isHostile || target?.isEnemy || target?.npcType === 'ATTACKABLE' || target?.npcType === 'AGGRESSIVE') {
    return 'hostile';
  }
  if (target?.isNpc === false && !target?.isHostile) return 'friendly';
  if (target?.isNeutral || target?.npcType === 'NEUTRAL') return 'neutral';
  return 'friendly';
}

export function syncTargetTelemetryAndRing(cryUi, targetWrap, mergedTgt, { isSelf = false, objectId = 0 } = {}) {
  const vfx = cryUi?.visualEffects || cryUi?.scene?.visualEffects || null;
  if (!targetWrap || (!mergedTgt && !objectId)) {
    vfx?.stopByOwner?.('active_target_ring');
    return null;
  }

  const attitude = classifyTargetAttitude(mergedTgt, isSelf);
  targetWrap.dataset.targetAttitude = attitude;

  // Only inject fallback telemetry box when native PAK target_dialog does not already provide target_dist
  const hasNativeDist = Boolean(cryUi?._hudWidgets?.targetDistEl);
  let teleBox = targetWrap.querySelector?.('.cry-target-telemetry-box');
  if (hasNativeDist && teleBox?.parentNode) {
    teleBox.parentNode.removeChild(teleBox);
    teleBox = null;
  } else if (!hasNativeDist && !teleBox && typeof document !== 'undefined') {
    teleBox = document.createElement('div');
    teleBox.className = 'cry-target-telemetry-box';
    const altEl = document.createElement('span');
    altEl.className = 'cry-target-alt';
    const distEl = document.createElement('span');
    distEl.className = 'cry-target-dist';
    teleBox.appendChild(altEl);
    teleBox.appendChild(distEl);
    targetWrap.appendChild(teleBox);
  }

  const snap = (!isSelf && objectId) ? cryUi?.scene?._remoteSnapshotState?.get(objectId) : null;
  const pPos = cryUi?.scene?.charPos || [0, 0, 0];
  const tPos = isSelf
    ? pPos
    : [
      snap ? snap.wx : (Number(mergedTgt?.x) || pPos[0]),
      snap ? snap.wy : (Number(mergedTgt?.z) || pPos[1]),
      snap ? snap.wz : -(Number(mergedTgt?.y) || -pPos[2])
    ];

  const telemetry = computeTargetTelemetry(pPos, tPos);
  if (teleBox) {
    const isPt = /^bra$/i.test(cryUi?.wasm?.clientConfig?.activeLanguage || 'bra');
    const altEl = teleBox.querySelector('.cry-target-alt');
    const distEl = teleBox.querySelector('.cry-target-dist');
    if (altEl) altEl.textContent = `${isPt ? 'Alt' : 'Altitude'} ${telemetry.altitudeText}`;
    if (distEl) distEl.textContent = `${isPt ? 'Dist' : 'Distance'} ${telemetry.distanceText}`;
  }

  // Spawn or update centralized glowing runic target ground ring (AAion0033..0035 red/green/amber ring)
  if (vfx && !isSelf) {
    const ringEffectId = attitude === 'hostile'
      ? 'entity.target.ring'
      : (attitude === 'neutral' ? 'entity.target.ring_neutral' : 'entity.target.ring_friendly');
    vfx.stopByOwner('active_target_ring');
    vfx.spawn(ringEffectId, {
      ownerId: 'active_target_ring',
      decalId: 'selected_target_ring',
      position: tPos,
      radius: Math.max(0.95, Math.min(2.2, Number(mergedTgt?.boundRadius) || 1.15))
    });
  } else if (vfx && isSelf) {
    vfx.stopByOwner('active_target_ring');
  }

  return { attitude, telemetry };
}
