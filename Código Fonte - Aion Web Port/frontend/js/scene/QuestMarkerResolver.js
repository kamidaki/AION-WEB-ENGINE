// frontend/js/scene/QuestMarkerResolver.js
// Resolves authentic Aion Classic overhead & radar quest markers (!, ?, gold mission, grey upcoming)
// by joining SM_NEARBY_QUESTS + SM_QUEST_LIST/SM_QUEST_ACTION against ScriptDLL64 quest->NPC bindings.

let _sharedQuestNpcMap = null;
let _sharedQuestNpcPromise = null;

export function setQuestNpcIndexMap(byQuestObj) {
  const map = new Map();
  if (byQuestObj && typeof byQuestObj === 'object') {
    const entries = byQuestObj instanceof Map ? [...byQuestObj.entries()] : Object.entries(byQuestObj);
    for (const [k, v] of entries) {
      const qId = Number(k);
      if (qId > 0 && Array.isArray(v) && v.length > 0) {
        map.set(qId, v.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean));
      }
    }
  }
  _sharedQuestNpcMap = map;
  return map;
}

export function getQuestNpcIndexMap(wasmClient = null) {
  if (wasmClient?._questNpcIndex instanceof Map) return wasmClient._questNpcIndex;
  return _sharedQuestNpcMap;
}

export async function ensureQuestNpcIndexLoaded(wasmClient = null) {
  if (wasmClient?._questNpcIndex instanceof Map && wasmClient._questNpcIndex.size > 0) {
    return wasmClient._questNpcIndex;
  }
  if (_sharedQuestNpcMap && _sharedQuestNpcMap.size > 0) {
    if (wasmClient) wasmClient._questNpcIndex = _sharedQuestNpcMap;
    return _sharedQuestNpcMap;
  }
  if (!_sharedQuestNpcPromise && typeof fetch === 'function') {
    _sharedQuestNpcPromise = fetch('/api/vfs/quest-npc-index', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const map = setQuestNpcIndexMap(data?.byQuest || {});
        if (wasmClient) wasmClient._questNpcIndex = map;
        return map;
      })
      .catch(() => {
        _sharedQuestNpcPromise = null;
        return null;
      });
  }
  const res = _sharedQuestNpcPromise ? await _sharedQuestNpcPromise : null;
  if (res && wasmClient) wasmClient._questNpcIndex = res;
  return res;
}

function collectNpcKeys(ent, wasmClient) {
  const keys = new Set();
  if (!ent) return keys;
  const tplId = Number(ent.templateId || ent.npcId || 0);
  const tpl = (tplId > 0 && wasmClient?.lookupNpcById) ? wasmClient.lookupNpcById(tplId) : null;
  for (const raw of [tpl?.questAiName, tpl?.name, ent.questAiName, ent.templateName, ent.name, ent.resolvedName]) {
    const clean = String(raw || '').trim().toLowerCase();
    if (clean && !clean.startsWith('#')) keys.add(clean);
  }
  return keys;
}

function isQuestMission(qTpl, qId) {
  if (qTpl) {
    if (Number(qTpl.fMission) > 0) return true;
    const cat = String(qTpl.category1 || '').toLowerCase();
    if (cat === 'mission' || cat === 'important_mission') return true;
  }
  const n = Number(qId) || 0;
  return (n >= 1000 && n < 1101) || (n >= 2000 && n < 2101);
}

function isQuestImportant(qTpl) {
  return String(qTpl?.category1 || '').toLowerCase() === 'important';
}

/**
 * Returns one of:
 *   'mission_reward' | 'reward' | 'mission' | 'quest_important' | 'quest' | 'mission_progress' | 'progress' | 'quest_upcoming' | ''
 */
export function resolveNpcQuestMarker(ent, { nearbyQuests = null, activeQuests = null, wasmClient = null, questNpcMap = null } = {}) {
  if (!ent || !ent.isNpc || ent.isHostile || Number(ent.creatureType) === 8 || Number(ent.creatureType) === 34) {
    return '';
  }
  const objId = Number(ent.objectId || 0);
  const npcId = Number(ent.templateId || ent.npcId || 0);

  // Legacy direct objectId/npcId override support (used by unit tests & synthetic markers)
  if (nearbyQuests instanceof Map) {
    const direct = (objId > 0 ? nearbyQuests.get(objId) : null) || (npcId > 0 ? nearbyQuests.get(npcId) : null);
    if (direct && (direct.state !== undefined || direct.status !== undefined || direct.isMission !== undefined)) {
      const st = Number(direct.state ?? direct.status ?? 0);
      if (direct.isMission || st === 1) return (st === 4 || st === 5) ? 'mission_reward' : 'mission';
      if (st === 4 || st === 5) return 'reward';
      if (st === 3) return 'progress';
      return 'quest';
    }
  }

  const qMap = questNpcMap || getQuestNpcIndexMap(wasmClient);
  if (!(qMap instanceof Map) || qMap.size === 0) return '';
  const npcKeys = collectNpcKeys(ent, wasmClient);
  if (npcKeys.size === 0) return '';

  let bestRank = 0;
  let bestMarker = '';
  const pick = (rank, marker) => {
    if (rank > bestRank) {
      bestRank = rank;
      bestMarker = marker;
    }
  };

  // 1. Active quests (SM_QUEST_LIST / SM_QUEST_ACTION): REWARD (status=4) highest priority, START (status=3) progress
  if (activeQuests instanceof Map) {
    for (const q of activeQuests.values()) {
      const qId = Number(q?.questId || 0);
      const st = Number(q?.status ?? 0);
      if (!qId || (st !== 3 && st !== 4)) continue;
      const npcs = qMap.get(qId);
      if (!Array.isArray(npcs) || npcs.length === 0) continue;
      const qTpl = wasmClient?.lookupQuestById?.(qId) || null;
      const mission = isQuestMission(qTpl, qId);
      const endNpc = npcs[npcs.length - 1];
      const matchesEnd = npcKeys.has(endNpc);
      const matchesAny = matchesEnd || npcs.some((n) => npcKeys.has(n));
      if (!matchesAny) continue;
      if (st === 4) {
        if (matchesEnd || npcs.length === 1) pick(mission ? 90 : 80, mission ? 'mission_reward' : 'reward');
        else pick(mission ? 75 : 70, mission ? 'mission_reward' : 'reward');
      } else if (st === 3) {
        pick(mission ? 45 : 35, mission ? 'mission_progress' : 'progress');
      }
    }
  }

  // 2. Nearby available quests (SM_NEARBY_QUESTS): start NPC gets ! (gold mission, important blue, standard blue, or grey upcoming)
  if (nearbyQuests instanceof Map) {
    for (const q of nearbyQuests.values()) {
      const qId = Number(q?.questId || 0);
      if (!qId) continue;
      if (activeQuests instanceof Map && activeQuests.has(qId)) continue;
      const npcs = qMap.get(qId);
      if (!Array.isArray(npcs) || npcs.length === 0) continue;
      const startNpc = npcs[0];
      if (!npcKeys.has(startNpc)) continue;
      const qTpl = wasmClient?.lookupQuestById?.(qId) || null;
      const mission = isQuestMission(qTpl, qId);
      if (q.upcoming) {
        pick(15, 'quest_upcoming');
      } else if (mission) {
        pick(65, 'mission');
      } else if (isQuestImportant(qTpl)) {
        pick(60, 'quest_important');
      } else {
        pick(55, 'quest');
      }
    }
  }

  return bestMarker;
}
