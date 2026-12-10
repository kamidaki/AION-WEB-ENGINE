// backend/vfs/QuestNpcIndexService.js
// Extracts authentic questId -> [npcQuestAiNames] bindings from the client's bin64/ScriptDLL64.dll RTTI table.
// Cached in memory by file mtime/size; raw DLL bytes are never served to clients.

import fs from 'node:fs';
import path from 'node:path';

const QUEST_RTTI_RE = /\.\?AVCQ([^@]+)@QNS([^@]+)@QNSQUEST_ID_Q?(\d+)@@/g;

// Known starter missions that auto-start via script hooks outside standard QNSQUEST_ID RTTI
const BUILTIN_MISSION_NPCS = {
  1000: ['kalio'],
  1100: ['kalio'],
  2000: ['munin'],
  2100: ['munin']
};

let cachedKey = '';
let cachedResult = null;

function isLikelyMonsterName(name) {
  return /(?:_\d+_(?:n|an|en|hn|ae|ah|nmd)\b|pouch$|_fobj_|_obj_|_box_|_stone_|_ctrl_|_trigger|_summon)/i.test(name);
}

export function extractQuestNpcIndexFromBuffer(buf) {
  const txt = Buffer.isBuffer(buf) ? buf.toString('latin1') : String(buf || '');
  const byQuest = {};
  const seenPerQuest = new Map();

  for (const [qId, list] of Object.entries(BUILTIN_MISSION_NPCS)) {
    byQuest[qId] = [...list];
    seenPerQuest.set(qId, new Set(list));
  }

  QUEST_RTTI_RE.lastIndex = 0;
  let match;
  let bindingCount = 0;
  while ((match = QUEST_RTTI_RE.exec(txt)) !== null) {
    const npcRaw = String(match[2] || '').trim();
    const qId = String(Number(match[3]) || 0);
    if (!npcRaw || qId === '0') continue;
    const npcKey = npcRaw.toLowerCase();
    let seen = seenPerQuest.get(qId);
    if (!seen) {
      seen = new Set();
      seenPerQuest.set(qId, seen);
      byQuest[qId] = [];
    }
    if (!seen.has(npcKey)) {
      seen.add(npcKey);
      byQuest[qId].push(npcKey);
      bindingCount++;
    }
  }

  // Sort each quest's NPC list so friendly/named NPCs precede monster/object triggers while keeping relative order
  for (const qId of Object.keys(byQuest)) {
    const arr = byQuest[qId];
    if (arr.length > 1) {
      const talkNpcs = [];
      const otherNpcs = [];
      for (const nm of arr) {
        if (isLikelyMonsterName(nm)) otherNpcs.push(nm);
        else talkNpcs.push(nm);
      }
      byQuest[qId] = talkNpcs.length > 0 ? talkNpcs.concat(otherNpcs) : arr;
    }
  }

  return {
    questCount: Object.keys(byQuest).length,
    bindingCount,
    byQuest
  };
}

export function getQuestNpcIndexForClient(clientRoot) {
  const root = String(clientRoot || '').trim();
  if (!root) return { ok: false, questCount: 0, bindingCount: 0, byQuest: {} };
  const candidates = [
    path.join(root, 'bin64', 'ScriptDLL64.dll'),
    path.join(root, 'bin32', 'ScriptDLL.dll')
  ];
  let targetPath = '';
  let stat = null;
  for (const cand of candidates) {
    try {
      const st = fs.statSync(cand);
      if (st.isFile() && st.size > 0) {
        targetPath = cand;
        stat = st;
        break;
      }
    } catch { }
  }
  if (!targetPath || !stat) {
    return { ok: true, source: 'builtin_only', questCount: Object.keys(BUILTIN_MISSION_NPCS).length, bindingCount: 0, byQuest: { ...BUILTIN_MISSION_NPCS } };
  }
  const cacheKey = `${targetPath}:${stat.size}:${Math.trunc(stat.mtimeMs)}`;
  if (cachedKey === cacheKey && cachedResult) {
    return cachedResult;
  }
  try {
    const buf = fs.readFileSync(targetPath);
    const extracted = extractQuestNpcIndexFromBuffer(buf);
    cachedKey = cacheKey;
    cachedResult = {
      ok: true,
      source: path.basename(targetPath),
      ...extracted
    };
    return cachedResult;
  } catch {
    return { ok: true, source: 'builtin_fallback', questCount: Object.keys(BUILTIN_MISSION_NPCS).length, bindingCount: 0, byQuest: { ...BUILTIN_MISSION_NPCS } };
  }
}

export default {
  extractQuestNpcIndexFromBuffer,
  getQuestNpcIndexForClient
};
