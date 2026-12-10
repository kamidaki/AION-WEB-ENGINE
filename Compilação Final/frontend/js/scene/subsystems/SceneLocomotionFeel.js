// frontend/js/scene/subsystems/SceneLocomotionFeel.js
// Authentic CryEngine locomotion feel helpers: damped yaw turn, auto-follow camera, smooth zoom,
// server speed sync, and surface-aware footstep audio cadence.

export function smoothApproachAngleRad(cur, target, maxRateRadSec, dtSec) {
  const c = Number(cur) || 0;
  const t = Number(target) || 0;
  let diff = ((t - c + Math.PI) % (Math.PI * 2));
  if (diff < 0) diff += Math.PI * 2;
  diff -= Math.PI;
  const step = Math.max(0.01, (Number(maxRateRadSec) || 15.0) * Math.max(0, Number(dtSec) || 0));
  if (Math.abs(diff) <= step) return t;
  return c + Math.sign(diff) * step;
}

export function stepSmoothCameraZoom(scene, dtSec) {
  if (!scene || scene.wasmCameraPreset || !Number.isFinite(scene._targetDistance)) return;
  const cur = Number.isFinite(scene.distance) ? scene.distance : scene._targetDistance;
  const diff = scene._targetDistance - cur;
  if (Math.abs(diff) < 0.004) {
    scene.distance = scene._targetDistance;
    return;
  }
  const alpha = 1.0 - Math.exp(-14.0 * Math.max(0.001, Math.min(0.1, Number(dtSec) || 0.016)));
  scene.distance = cur + diff * alpha;
}

export function stepAutoFollowCamera(scene, dtSec, movingForward, isFreeLooking) {
  if (!scene || !movingForward || isFreeLooking || scene.freeCameraEnabled || scene.wasmCameraPreset) return;
  if (scene.autoCameraFollow === false || scene.activeButtons?.has?.(0) || scene.activeButtons?.has?.(2)) return;
  const desiredAz = (((Number(scene.charRotY) || 0) * (180.0 / Math.PI)) + 180.0 + 360.0) % 360.0;
  const curAz = (((Number(scene.azimuth) || 0) % 360.0) + 360.0) % 360.0;
  let diff = desiredAz - curAz;
  if (diff > 180.0) diff -= 360.0;
  if (diff < -180.0) diff += 360.0;
  if (Math.abs(diff) < 0.35) {
    scene._hadLmbFreeLook = false;
    return;
  }
  const alpha = 1.0 - Math.exp(-4.2 * Math.max(0.001, Math.min(0.1, Number(dtSec) || 0.016)));
  scene.azimuth = ((curAz + diff * alpha) % 360.0 + 360.0) % 360.0;
}

export function computeEffectiveMoveSpeed(scene, { walkMode = false, backpedal = false } = {}) {
  const srv = Number(scene?.serverMoveSpeed);
  const base = (Number.isFinite(srv) && srv > 0.5 && srv < 22.0)
    ? srv
    : (Number(scene?.moveSpeed) || 6.0);
  if (walkMode) return base * 0.42;
  if (backpedal) return base * 0.62;
  return base;
}

export function resolveFootstepSurface(scene) {
  if (scene?.isSwimming) return 'under_water';
  const wy = Number(scene?.activeWaterSurfaceY);
  const py = Number(scene?.charPos?.[1]);
  if (Number.isFinite(wy) && Number.isFinite(py) && (wy - py) > 0.12) return 'under_water';
  const lvl = String(scene?.currentLevelName || '').toLowerCase();
  if (/^(?:lc1|dc1|id|arena)/.test(lvl)) return 'stone_marble';
  if (/^(?:df1|df2|df3|ldf)/.test(lvl)) return 'dirt';
  return 'grass';
}

export function stepFootstepAudio(scene, dtSec, { moving = false, horizSpeed = 0, walkMode = false, flyMode = 0, isAirborne = false } = {}) {
  if (!scene?.soundBridge?.playFootstep) return;
  if (!moving || flyMode !== 0 || isAirborne || horizSpeed < 0.4) {
    scene._footstepDistAccum = 0;
    return;
  }
  const strideM = walkMode ? 1.05 : 1.72;
  const nextAccum = (Number(scene._footstepDistAccum) || 0) + horizSpeed * Math.max(0, Number(dtSec) || 0);
  if (nextAccum >= strideM) {
    scene._footstepDistAccum = nextAccum % strideM;
    const surface = resolveFootstepSurface(scene);
    const vol = walkMode ? 0.18 : 0.28;
    scene.soundBridge.playFootstep(surface, vol);
  } else {
    scene._footstepDistAccum = nextAccum;
  }
}

export function sampleWaterSurfaceAt(scene, wx, wz) {
  const vols = scene?.waterVolumes;
  let highestY = null;
  const globalWl = Number(scene?.worldStreamer?.levelInfo?.waterLevel);
  if (scene?.worldStreamer && Number.isFinite(globalWl) && globalWl > 0.01) highestY = globalWl;
  if (!Array.isArray(vols) || vols.length === 0) return highestY;
  for (let vi = 0; vi < vols.length; vi++) {
    const v = vols[vi];
    if (!v || !Number.isFinite(v.waterY)) continue;
    const b = v.bounds;
    if (b && (wx < b.minX || wx > b.maxX || wz < b.minZ || wz > b.maxZ)) continue;
    const poly = v.polygonXZ;
    if (Array.isArray(poly) && poly.length >= 3) {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const xi = poly[i][0], zi = poly[i][1], xj = poly[j][0], zj = poly[j][1];
        if (((zi > wz) !== (zj > wz)) && (wx < ((xj - xi) * (wz - zi)) / ((zj - zi) || 1e-9) + xi)) inside = !inside;
      }
      if (!inside) continue;
    }
    if (highestY === null || v.waterY > highestY) highestY = v.waterY;
  }
  return highestY;
}

export function updateSwimmingAndBreath(scene, dtSec, waterY, movingNow = false) {
  const prevSwim = Boolean(scene.isSwimming);
  const prevInWater = Boolean(scene._inWaterShallow);
  const prevBreath = Number.isFinite(scene.breathRatio) ? scene.breathRatio : 1.0;
  const prevDrown = Boolean(scene.isDrowning);
  const px = Number(scene.charPos?.[0]) || 0;
  const py = Number(scene.charPos?.[1]) || 0;
  const pz = Number(scene.charPos?.[2]) || 0;
  let inWaterNow = false;
  if (scene._flyMode === 1 || waterY === null) {
    scene.isSwimming = false;
    scene._inWaterShallow = false;
    scene.activeWaterSurfaceY = null;
    scene.breathRatio = Math.min(1.0, prevBreath + dtSec * 0.25);
    scene.isDrowning = false;
    scene._swimRippleAccum = 0;
    scene._swimStrokeAudioAccum = 0;
  } else {
    scene.activeWaterSurfaceY = waterY;
    const subDepth = waterY - py;
    inWaterNow = subDepth >= 0.25;
    scene._inWaterShallow = inWaterNow;
    scene.isSwimming = subDepth >= (prevSwim ? 0.72 : 0.95);
    if (scene.isSwimming && scene._flyMode === 2) scene.stopGlide(true);
    const headUnder = py + 1.55 < waterY;
    scene.breathRatio = headUnder ? Math.max(0.0, prevBreath - dtSec / 60.0) : Math.min(1.0, prevBreath + dtSec * 0.25);
    scene.isDrowning = headUnder && scene.breathRatio <= 0.0;
    const enteredWater = (!prevInWater && inWaterNow) || (!prevSwim && scene.isSwimming);
    const exitedWater = prevInWater && !inWaterNow;
    if (enteredWater || exitedWater) {
      scene.vfxSystem?.spawnBurst?.({
        pos: [px, waterY + 0.06, pz],
        count: enteredWater ? 14 : 8,
        color: [0.76, 0.92, 0.99],
        speed: enteredWater ? 2.1 : 1.3,
        life: 0.65,
        size: enteredWater ? 0.56 : 0.40,
        additive: false
      });
      scene.soundBridge?.playWaterSplash?.(scene.isSwimming ? 0.42 : 0.28, false);
      scene._swimRippleAccum = 0;
      scene._swimStrokeAudioAccum = 0;
    } else if (inWaterNow && movingNow) {
      scene._swimRippleAccum = (Number(scene._swimRippleAccum) || 0) + Math.max(0, Number(dtSec) || 0);
      if (scene._swimRippleAccum >= 0.40) {
        scene._swimRippleAccum = 0;
        scene.vfxSystem?.spawnBurst?.({
          pos: [px, waterY + 0.04, pz],
          count: 6,
          color: [0.82, 0.95, 1.0],
          speed: 0.9,
          life: 0.72,
          size: 0.44,
          additive: false
        });
      }
      if (scene.isSwimming) {
        scene._swimStrokeAudioAccum = (Number(scene._swimStrokeAudioAccum) || 0) + Math.max(0, Number(dtSec) || 0);
        if (scene._swimStrokeAudioAccum >= 0.95) {
          scene._swimStrokeAudioAccum = 0;
          scene.soundBridge?.playWaterSplash?.(0.22, true);
        }
      }
    }
  }
  const breathDelta = Math.abs(scene.breathRatio - (Number.isFinite(scene._lastPatchedBreathRatio) ? scene._lastPatchedBreathRatio : -1));
  if (prevSwim !== scene.isSwimming || prevDrown !== scene.isDrowning || breathDelta >= 0.01) {
    scene._lastPatchedBreathRatio = scene.breathRatio;
    scene.cryUi?.hudStore?.patch?.({ isSwimming: scene.isSwimming, breathRatio: scene.breathRatio, isDrowning: scene.isDrowning });
  }
  return scene.isSwimming;
}
