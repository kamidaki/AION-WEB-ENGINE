// frontend/js/scene/subsystems/RemoteCombatAnimHelper.js
// Timed combat/cast/hit/death action animation overlay & CAF clip candidate lookup for remote PC/NPC entities.

import { AnimState, resolvePcCafCandidates } from '../AnimationController.js';

const ACTION_MODES = new Set(['attack', 'cast', 'hit', 'die']);
const ACTION_PRIORITY = Object.freeze({ hit: 1, attack: 2, cast: 2, die: 3 });

function monotonicNowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

function pickCanonicalRecord(st, rAnim) {
  if (st && rAnim) {
    const sSeq = Number(st._combatActionSeq) || 0;
    const rSeq = Number(rAnim._combatActionSeq) || 0;
    return rSeq > sSeq ? rAnim : st;
  }
  return st || rAnim || null;
}

function writeBoth(st, rAnim, deadLocked, mode, untilMs, seq) {
  for (const rec of [st, rAnim]) {
    if (!rec) continue;
    rec._deadLocked = deadLocked;
    rec._combatActionMode = mode;
    rec._combatActionUntilMs = untilMs;
    rec._combatActionSeq = seq;
  }
}

export function normalizeRemoteCombatAction(action) {
  const raw = String(action || '').trim().toUpperCase();
  if (raw === 'REVIVE' || raw === 'RESURRECT' || raw === 'ALIVE') return 'revive';
  if (raw === 'DIE' || raw === 'DEATH' || raw === 'DEAD') return 'die';
  if (raw === 'CAST' || raw === 'SPELL' || raw === 'SKILL_CAST') return 'cast';
  if (raw === 'HIT' || raw === 'HIT_REACTION' || raw === 'DAMAGE' || raw === 'DMG') return 'hit';
  if (raw === 'ATTACK' || raw === 'SWING' || raw === 'SKILL' || raw === 'SHOOT') return 'attack';
  return '';
}

export function triggerRemoteCombatActionOnState(scene, objectId, action, durationSec = 0.85, nowMs = null) {
  const id = Number(objectId || 0);
  const mode = normalizeRemoteCombatAction(action);
  if (!scene || !id || !mode) return false;
  const st = scene._remoteSnapshotState?.get?.(id) || null;
  const rAnim = scene._remoteAnimInstances?.get?.(id) || null;
  const primary = pickCanonicalRecord(st, rAnim);
  if (!primary) return false;
  const now = Number.isFinite(nowMs) ? nowMs : monotonicNowMs();
  const nextSeq = (Math.max(Number(st?._combatActionSeq) || 0, Number(rAnim?._combatActionSeq) || 0) + 1) >>> 0;
  if (mode === 'revive') {
    writeBoth(st, rAnim, false, '', 0, nextSeq);
    return true;
  }
  if (mode === 'die') {
    writeBoth(st, rAnim, true, 'die', Infinity, nextSeq);
    return true;
  }
  if (primary._deadLocked) return false;
  const curMode = primary._combatActionMode;
  const curUntil = Number(primary._combatActionUntilMs) || 0;
  if (curMode && ACTION_MODES.has(curMode) && now < curUntil && (ACTION_PRIORITY[mode] || 0) < (ACTION_PRIORITY[curMode] || 0)) {
    return false;
  }
  const rawDur = Number(durationSec);
  const durSec = Number.isFinite(rawDur) ? rawDur : 0.85;
  const durMs = Math.max(180, Math.min(8000, Math.round(durSec * 1000)));
  writeBoth(st, rAnim, false, mode, now + durMs, nextSeq);
  return true;
}

export function resolveRemoteActionState(st, rAnim, nowMs, baseMoveMode) {
  const primary = pickCanonicalRecord(st, rAnim);
  if (!primary) return baseMoveMode;
  if (primary._deadLocked) return 'die';
  const now = Number.isFinite(nowMs) ? nowMs : monotonicNowMs();
  const mode = primary._combatActionMode || '';
  const until = Number(primary._combatActionUntilMs) || 0;
  if (mode && ACTION_MODES.has(mode) && now < until) {
    return mode;
  }
  if (mode && now >= until) {
    if (st && st._combatActionMode) { st._combatActionMode = ''; st._combatActionUntilMs = 0; }
    if (rAnim && rAnim._combatActionMode) { rAnim._combatActionMode = ''; rAnim._combatActionUntilMs = 0; }
  }
  return baseMoveMode;
}

export function isOneShotRemoteMode(mode) {
  return mode === 'attack' || mode === 'hit' || mode === 'die';
}

function extractStems(spec) {
  const base = String(spec?.meshLower || '').replace(/\.cgf$/i, '').toLowerCase();
  const baseDir = String(spec?.baseDir || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase();
  const leafDir = baseDir.split('/').pop() || '';
  return { baseDir, stems: [...new Set([base, leafDir].filter(Boolean))] };
}

function collectCalMatches(calClips, regexes) {
  if (!calClips || typeof calClips !== 'object') return [];
  const entries = Object.entries(calClips);
  if (entries.length === 0) return [];
  const out = [];
  for (const re of regexes) {
    for (const [k, v] of entries) {
      if (v && re.test(k) && !out.includes(v)) out.push(v);
    }
  }
  return out;
}

export function resolveRemoteActionCafCandidates(spec, desiredMode) {
  if (!spec || !ACTION_MODES.has(desiredMode)) return null;
  if (spec.code) {
    const stateMap = {
      attack: AnimState.ATTACK || AnimState.COMBAT_IDLE,
      cast: AnimState.CAST || AnimState.ATTACK || AnimState.COMBAT_IDLE,
      hit: AnimState.HIT_REACTION || AnimState.COMBAT_IDLE,
      die: AnimState.DIE || AnimState.DEATH || AnimState.IDLE
    };
    const cid = Number.isFinite(Number(spec.classId)) ? Number(spec.classId) : 1;
    return resolvePcCafCandidates(spec.code, stateMap[desiredMode], cid);
  }
  const { baseDir: b, stems } = extractStems(spec);
  if (!b && stems.length === 0 && !spec.calClips) return null;
  const out = [];
  if (desiredMode === 'attack') {
    out.push(...collectCalMatches(spec.calClips, [/^cattack_noweapon/, /^cattack/, /^attack/, /^atk/, /^cfire/]));
    for (const m of stems) {
      out.push(`${b}/${m}_cattack_noweapon_001.caf`, `${b}/${m}_attack_001.caf`, `${b}/${m}_cattack_001.caf`, `${b}/${m}_atk_001.caf`, `${b}/${m}_attack.caf`);
    }
  } else if (desiredMode === 'cast') {
    out.push(...collectCalMatches(spec.calClips, [/^c?cast/, /^c?spell/, /^c?fire/, /^skill/, /^cattack/]));
    for (const m of stems) {
      out.push(`${b}/${m}_cast_001_loop.caf`, `${b}/${m}_ccast_noweapon_001.caf`, `${b}/${m}_cast_001.caf`, `${b}/${m}_skill_001.caf`, `${b}/${m}_cattack_noweapon_001.caf`, `${b}/${m}_attack_001.caf`);
    }
  } else if (desiredMode === 'hit') {
    out.push(...collectCalMatches(spec.calClips, [/^cdamage_noweapon/, /^c?damage/, /^dmg/, /^hit/]));
    for (const m of stems) {
      out.push(`${b}/${m}_cdamage_noweapon_001.caf`, `${b}/${m}_dmg_001.caf`, `${b}/${m}_cdamage_001.caf`, `${b}/${m}_hit_001.caf`, `${b}/${m}_damage_001.caf`);
    }
  } else if (desiredMode === 'die') {
    out.push(...collectCalMatches(spec.calClips, [/^cdie_noweapon/, /^c?die/, /^death/, /^dead/]));
    for (const m of stems) {
      out.push(`${b}/${m}_cdie_noweapon_001.caf`, `${b}/${m}_die_001.caf`, `${b}/${m}_cdie_001.caf`, `${b}/${m}_death_001.caf`, `${b}/${m}_dead_001.caf`, `${b}/${m}_die.caf`);
    }
  }
  return out.length > 0 ? [...new Set(out)] : null;
}

export function resolveRemoteLocomotionCafCandidates(spec, desiredMode) {
  if (!spec) return null;
  if (spec.code) {
    const targetSt = desiredMode === 'run' ? AnimState.RUN : (desiredMode === 'walk' ? AnimState.WALK : AnimState.IDLE);
    return resolvePcCafCandidates(spec.code, targetSt, spec.classId || 1);
  }
  const { baseDir: b, stems } = extractStems(spec);
  if (desiredMode === 'walk') {
    const out = collectCalMatches(spec.calClips, [/^nwalk/, /^cwalk_noweapon/, /^cwalk/, /^walk/, /^nrun/, /^crun/]);
    for (const m of stems) {
      out.push(
        `${b}/${m}_nwalk_001_loop.caf`, `${b}/${m}_nwalk_001.caf`, `${b}/${m}_nwalk.caf`,
        `${b}/${m}_walk_001_loop.caf`, `${b}/${m}_cwalk_noweapon_001_loop.caf`, `${b}/${m}_cwalk_001_loop.caf`,
        `${b}/${m}_nrun_001_loop.caf`, `${b}/${m}_crun_noweapon_001_loop.caf`, `${b}/${m}_nrun.caf`
      );
    }
    return [...new Set(out)];
  }
  if (desiredMode === 'run') {
    const out = collectCalMatches(spec.calClips, [/^nrun/, /^crun_noweapon/, /^crun/, /^run/, /^nwalk/, /^walk/]);
    for (const m of stems) {
      out.push(
        `${b}/${m}_nrun_001_loop.caf`, `${b}/${m}_crun_noweapon_001_loop.caf`, `${b}/${m}_crun_001_loop.caf`,
        `${b}/${m}_nrun.caf`, `${b}/${m}_nwalk_001_loop.caf`, `${b}/${m}_nwalk.caf`
      );
    }
    return [...new Set(out)];
  }
  const idleOut = collectCalMatches(spec.calClips, [/^nidle_001/, /^nidle_002/, /^nidle/, /^idle/]);
  if (Array.isArray(spec.cafCandidates)) idleOut.push(...spec.cafCandidates);
  if (spec.cafPath) idleOut.push(spec.cafPath);
  return [...new Set(idleOut)];
}

export function pickRemoteIdleVariantCandidate(spec, rAnim, objectId, nowMs) {
  if (!spec || !rAnim || spec.code) return null;
  const now = Number.isFinite(nowMs) ? nowMs : monotonicNowMs();
  let pool = rAnim._idleVariantPool;
  if (!pool) {
    const found = collectCalMatches(spec.calClips, [
      /^nidle_00[1-4]/, /^nidle[0-9]/, /^idle_00[1-4]/, /^nidle$/, /^stand/, /^ambient/, /^fly_idle/, /^hover/
    ]);
    if (spec.cafPath && !found.includes(spec.cafPath)) found.unshift(spec.cafPath);
    pool = [...new Set(found.filter((p) => p && !/(?:die|dead|walk|run|damage|attack|hit|stumble)/i.test(p)))].slice(0, 4);
    rAnim._idleVariantPool = pool;
    const hash = ((Number(objectId || 1) * 2654435761) >>> 0) % 5500;
    rAnim._nextIdleVariantMs = now + 7500 + hash;
    rAnim._idleVariantIdx = 0;
  }
  if (pool.length < 2) return null;
  if (now < (rAnim._nextIdleVariantMs || 0)) return null;
  const hash = ((Number(objectId || 1) * 1664525 + Math.floor(now)) >>> 0) % 5000;
  rAnim._nextIdleVariantMs = now + 8000 + hash;
  rAnim._idleVariantIdx = ((rAnim._idleVariantIdx || 0) + 1) % pool.length;
  return pool[rAnim._idleVariantIdx];
}
