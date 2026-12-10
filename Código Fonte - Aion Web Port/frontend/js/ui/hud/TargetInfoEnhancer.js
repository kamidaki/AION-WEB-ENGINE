// frontend/js/ui/hud/TargetInfoEnhancer.js
// Authentic Aion Classic 5.0 Target Info DISK emblems (Aion0036.jpg), grade frame switching
// (normal / elite / hero / legend), CreatureType attitude colors, Altitude/Distance box, and floor ring.

const _diskDataUrlCache = new Map();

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
  const altText = Math.abs(altDiff) < 0.8 ? '=' : `${altSymbol} ${Math.abs(Math.round(altDiff))}m`;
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
  const ct = Number(target?.creatureType);
  if (ct === 8) return 'hostile';      // CreatureType.AGGRESSIVE
  if (ct === 0) return 'neutral';      // CreatureType.ATTACKABLE
  if (ct === 38 || ct === 54 || ct === 2 || ct === 10) return 'friendly';
  if (ct === 34) return 'none';
  if (target?.isHostile || target?.isEnemy || target?.npcType === 'AGGRESSIVE') return 'hostile';
  if (target?.npcType === 'ATTACKABLE' || target?.isNeutral || target?.npcType === 'NEUTRAL') return 'neutral';
  return 'friendly';
}

export function classifyTargetGrade(target, npcTpl = null) {
  const raw = String(target?.rating || target?.rank || npcTpl?.rating || npcTpl?.uiType || '').toLowerCase();
  if (/legend|overlord|world_?boss|raid|boss|dragon_?lord/.test(raw)) return 'legend';
  if (/hero|commander|named/.test(raw)) return 'hero';
  if (/elite|champion|guard/.test(raw)) return 'elite';
  return 'normal';
}

function buildTargetDiskCanvasUrl(faction, attitude, grade) {
  const key = `${faction}|${attitude}|${grade}`;
  if (_diskDataUrlCache.has(key)) return _diskDataUrlCache.get(key);
  if (typeof document === 'undefined') return '';
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext?.('2d');
  if (!ctx) return '';
  const cx = size * 0.5;
  const cy = size * 0.5;
  const palettes = {
    friendly_light: { rim1: '#f0d898', rim2: '#7a5c2a', bg1: '#524024', bg2: '#1b140b', glyph: '#f6eed6', kind: 'elyos' },
    friendly_dark:  { rim1: '#c8d2ec', rim2: '#46506e', bg1: '#2b3248', bg2: '#10131e', glyph: '#e2eafc', kind: 'asmo' },
    neutral:        { rim1: '#f0ca6a', rim2: '#7e5814', bg1: '#4d3a12', bg2: '#1a1206', glyph: '#ffe69a', kind: 'diamond' },
    hostile:        { rim1: '#e66c5c', rim2: '#5f1812', bg1: '#4a1714', bg2: '#180706', glyph: '#ffb8ae', kind: 'balaur' }
  };
  const pal = attitude === 'hostile'
    ? palettes.hostile
    : (attitude === 'neutral' ? palettes.neutral : (faction === 'dark' ? palettes.friendly_dark : palettes.friendly_light));

  // Outer beveled bronze/gold/silver/crimson DISK ring matching native Aion0036.jpg target_dialog emblem
  const bg = ctx.createRadialGradient(cx, cy - 8, 4, cx, cy, 27);
  bg.addColorStop(0, pal.bg1);
  bg.addColorStop(1, pal.bg2);
  ctx.beginPath();
  ctx.arc(cx, cy, 27, 0, Math.PI * 2);
  ctx.fillStyle = bg;
  ctx.fill();

  const rim = ctx.createLinearGradient(0, 4, 0, 60);
  rim.addColorStop(0, pal.rim1);
  rim.addColorStop(0.55, pal.rim2);
  rim.addColorStop(1, pal.rim1);
  ctx.lineWidth = grade === 'legend' ? 4.5 : (grade === 'hero' ? 3.8 : 3.2);
  ctx.strokeStyle = rim;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 21.5, 0, Math.PI * 2);
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = 'rgba(255,244,210,0.45)';
  ctx.stroke();

  // Stylized faction / attitude crest
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = pal.glyph;
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 3;
  if (pal.kind === 'elyos') {
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.scale(s, 1);
      ctx.beginPath();
      ctx.moveTo(1, 10);
      ctx.quadraticCurveTo(10, 4, 15, -8);
      ctx.quadraticCurveTo(9, -5, 5, -1);
      ctx.quadraticCurveTo(10, -8, 10, -14);
      ctx.quadraticCurveTo(4, -8, 1, -2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.moveTo(0, -15); ctx.lineTo(3, -3); ctx.lineTo(0, 14); ctx.lineTo(-3, -3); ctx.closePath();
    ctx.fill();
  } else if (pal.kind === 'asmo') {
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.scale(s, 1);
      ctx.beginPath();
      ctx.moveTo(1, 9);
      ctx.lineTo(14, -12);
      ctx.lineTo(10, 1);
      ctx.lineTo(15, 3);
      ctx.lineTo(4, 12);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(0, -3, 3.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (pal.kind === 'balaur') {
    ctx.beginPath();
    ctx.moveTo(0, -15); ctx.lineTo(5, -4); ctx.lineTo(15, -7); ctx.lineTo(7, 3);
    ctx.lineTo(11, 14); ctx.lineTo(0, 7); ctx.lineTo(-11, 14); ctx.lineTo(-7, 3);
    ctx.lineTo(-15, -7); ctx.lineTo(-5, -4); ctx.closePath();
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(0, -13); ctx.lineTo(11, 0); ctx.lineTo(0, 13); ctx.lineTo(-11, 0); ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, -6); ctx.lineTo(5, 0); ctx.lineTo(0, 6); ctx.lineTo(-5, 0); ctx.closePath();
    ctx.fillStyle = pal.bg2;
    ctx.fill();
  }
  ctx.restore();

  const url = c.toDataURL('image/png');
  _diskDataUrlCache.set(key, url);
  return url;
}

export function renderTargetDiskEmblem(cryUi, emblemEl, mergedTgt, npcTpl, { isSelf = false, attitude = 'friendly', grade = 'normal' } = {}) {
  if (!emblemEl) return;
  const raceRaw = String(npcTpl?.race || mergedTgt?.race || '');
  const isDark = /asmod|dark|^1$/i.test(raceRaw) || (isSelf && Number(cryUi?.protocol?.selectedChar?.race) === 1);
  const faction = isDark ? 'dark' : 'light';
  const skinKey = isSelf || mergedTgt?.isNpc === false
    ? `v3_target_emblem_${faction}`
    : (attitude === 'hostile' ? 'v3_target_emblem_dragon' : `v3_target_emblem_${faction}`);
  const diskKey = `${skinKey}:${attitude}:${grade}:${mergedTgt?.classId || 0}`;
  if (emblemEl.dataset.diskKey === diskKey) return;
  emblemEl.dataset.diskKey = diskKey;
  emblemEl.style.display = 'block';
  emblemEl.style.visibility = 'visible';
  emblemEl.style.opacity = '1';
  emblemEl.style.zIndex = '6';
  emblemEl.style.backgroundColor = 'transparent';
  emblemEl.style.backgroundSize = 'contain';
  emblemEl.style.backgroundRepeat = 'no-repeat';
  emblemEl.style.backgroundPosition = 'center';
  // Prefer native PAK skin only when indexed and produces a real image; otherwise paint ornate metallic DISK matching Aion0036.jpg
  if (grade === 'normal') {
    const url = buildTargetDiskCanvasUrl(faction, attitude, grade);
    if (url) {
      emblemEl.style.backgroundImage = `url("${url}")`;
      return;
    }
  }
  if (typeof cryUi?.setWidgetSkinState === 'function' && cryUi?._skinMap?.has?.(skinKey)) {
    cryUi.setWidgetSkinState(emblemEl, '0', { mainState: '0', fallbackSkin: skinKey });
    if (emblemEl.style.backgroundImage && emblemEl.style.backgroundImage !== 'none') return;
  }
  const url = buildTargetDiskCanvasUrl(faction, attitude, grade);
  if (url) emblemEl.style.backgroundImage = `url("${url}")`;
}

export function syncTargetTelemetryAndRing(cryUi, targetWrap, mergedTgt, { isSelf = false, objectId = 0 } = {}) {
  const vfx = cryUi?.visualEffects || cryUi?.scene?.visualEffects || null;
  if (!targetWrap || (!mergedTgt && !objectId)) {
    vfx?.stopByOwner?.('active_target_ring');
    return null;
  }
  const attitude = classifyTargetAttitude(mergedTgt, isSelf);
  targetWrap.dataset.targetAttitude = attitude;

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
    teleBox.append(altEl, distEl);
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
  const targetHeightEl = cryUi?._hudWidgets?.targetHeightEl || null;
  if (targetHeightEl && typeof cryUi?.setWidgetSkinState === 'function') {
    const diff = telemetry.altitudeDiffM;
    let hState = '0', fallbackSkin = 'v4_target_same';
    if (diff >= 10) { hState = '1'; fallbackSkin = 'v4_target_higher'; }
    else if (diff >= 2) { hState = '2'; fallbackSkin = 'v4_target_high'; }
    else if (diff <= -10) { hState = '4'; fallbackSkin = 'v4_target_lower'; }
    else if (diff <= -2) { hState = '3'; fallbackSkin = 'v4_target_low'; }
    cryUi.setWidgetSkinState(targetHeightEl, hState, { mainState: hState, fallbackSkin });
  }
  if (teleBox) {
    const cfg = cryUi?.wasm?.clientConfig;
    const isPt = /^(bra|pt)/i.test(String(cfg?.desktopBaseLanguage || cfg?.activeLanguage || 'bra'));
    const altEl = teleBox.querySelector('.cry-target-alt');
    const distEl = teleBox.querySelector('.cry-target-dist');
    if (altEl) altEl.textContent = `${isPt ? 'Alt' : 'Altitude'} ${telemetry.altitudeText}`;
    if (distEl) distEl.textContent = `${isPt ? 'Dist' : 'Distance'} ${telemetry.distanceText}`;
  }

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
