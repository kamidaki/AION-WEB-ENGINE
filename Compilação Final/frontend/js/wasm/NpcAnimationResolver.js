// frontend/js/wasm/NpcAnimationResolver.js
// Parses CryEngine .cal clip tables (paths relative to objects/) and mounts the matching
// Animation PAKs before initAnimationSystem runs, fixing frozen NPCs & animated level objects
// such as Postbox (pr_l_postbox_01a.cal -> npc/level_object/postbox/pr_l_postbox_01a_loop.caf)
// and variant monsters such as Griffon (griffonre2.cal -> monster/griffon/griffon_nidle_001_loop.caf).

const _calCache = new Map();

export function normalizeCalClipCandidates(rawPath, baseDir = '') {
  const normBase = String(baseDir || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase();
  const cleaned = String(rawPath || '')
    .replace(/\/\/.*$/, '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .toLowerCase();
  if (!cleaned || !cleaned.endsWith('.caf')) return [];
  const out = [];
  if (cleaned.startsWith('objects/')) {
    out.push(cleaned);
  } else {
    out.push(`objects/${cleaned}`);
    if (normBase) out.push(`${normBase}/${cleaned}`);
    out.push(cleaned);
  }
  const baseName = cleaned.split('/').pop();
  if (normBase && baseName) {
    out.push(`${normBase}/${baseName}`);
    const parentDir = normBase.replace(/\/[^/]+$/, '');
    if (parentDir && parentDir !== normBase) {
      out.push(`${parentDir}/animation/${baseName}`);
    }
  }
  return [...new Set(out)];
}

export function parseCalText(text, baseDir = '') {
  const entries = [];
  if (!text) return entries;
  const lines = String(text).split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.replace(/\/\/.*$/, '').replace(/;.*$/, '').trim();
    if (!line || line.startsWith('#') || line.startsWith('$')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim().toLowerCase();
    const rhs = line.slice(eq + 1).trim();
    if (!key || !rhs || !/\.caf\b/i.test(rhs)) continue;
    const qMatch = rhs.match(/^(["'])([^"']+\.caf)\1(?:\s|$)/i);
    if (/^["']/.test(rhs) && !qMatch) continue;
    const cafToken = qMatch ? qMatch[2] : rhs.split(/\s+/)[0];
    if (!qMatch && /["']/.test(cafToken)) continue;
    const candidates = normalizeCalClipCandidates(cafToken, baseDir);
    if (candidates.length > 0) entries.push({ key, candidates });
  }
  return entries;
}

function scoreIdleEntry(entry) {
  const k = entry.key;
  const p = entry.candidates[0] || '';
  if (k === 'nidle_001' || k === 'nidle01') return 100;
  if (k === 'nidle_002' || k === 'nidle02') return 96;
  if (k === 'nidle') return 94;
  if (/^nidle.*loop/.test(k) || (/^nidle/.test(k) && p.includes('_loop.caf'))) return 92;
  if (/^nidle/.test(k)) return 88;
  if (k === 'idle_001' || k === 'idle01' || k === 'idle') return 84;
  if (k.includes('idle') && p.includes('_loop.caf')) return 80;
  if (k.includes('fly_idle') || k.includes('hover')) return 78;
  if (k.includes('idle')) return 74;
  if (/^(stand|wait|default|loop|normal|ambient)/.test(k)) return 68;
  if (/^cidle/.test(k)) return 60;
  if (p.includes('_loop.caf') && !/die|dead|walk|run|stumble|damage|hit/.test(k)) return 52;
  if (!/die|dead|walk|run|attack|damage|hit|stumble/.test(k)) return 35;
  return 10;
}

export async function resolveNpcIdleAnimationAsync(wasm, matchedCgf, meshLower) {
  const normCgf = String(matchedCgf || '').replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  const slashIdx = normCgf.lastIndexOf('/');
  const baseDir = slashIdx >= 0 ? normCgf.slice(0, slashIdx) : '';
  const leafDir = baseDir.split('/').pop() || '';
  const primaryCal = normCgf.replace(/\.cgf$/i, '.cal');
  const fallbackCal = (baseDir && leafDir && `${baseDir}/${leafDir}.cal` !== primaryCal) ? `${baseDir}/${leafDir}.cal` : '';
  let calCand = primaryCal;
  const meshBase = String(meshLower || '').replace(/\.cgf$/i, '').toLowerCase();

  const tryLoadCal = async (targetCal) => {
    if (!targetCal) return [];
    const hit = _calCache.get(targetCal);
    if (hit) return hit;
    let ok = false;
    let entries = [];
    try {
      await wasm.locateAndMountMissingPaks?.([targetCal]);
      const bytes = await wasm.readEntryBytesAsync?.(targetCal);
      ok = true;
      if (bytes && bytes.byteLength > 0) {
        const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        entries = parseCalText(text, baseDir);
      }
    } catch { ok = false; }
    if (ok) {
      if (_calCache.size > 512) _calCache.clear();
      _calCache.set(targetCal, entries);
    }
    return entries;
  };

  let parsed = await tryLoadCal(primaryCal);
  if (parsed.length === 0 && fallbackCal) {
    const fb = await tryLoadCal(fallbackCal);
    if (fb.length > 0) {
      parsed = fb;
      calCand = fallbackCal;
    }
  }

  const ordered = [];
  const calClips = Object.create(null);
  if (parsed.length > 0) {
    const ranked = [...parsed].sort((a, b) => scoreIdleEntry(b) - scoreIdleEntry(a));
    for (const e of ranked.slice(0, 6)) {
      for (const c of e.candidates) ordered.push(c);
    }
  }

  const dirPrefix = baseDir ? `${baseDir}/` : '';
  const stems = [...new Set([meshBase, leafDir].filter(Boolean))];
  for (const st of stems) {
    ordered.push(
      `${dirPrefix}${st}_nidle_001_loop.caf`,
      `${dirPrefix}${st}_loop.caf`,
      `${dirPrefix}${st}_nidle_001.caf`,
      `${dirPrefix}${st}_nidle_002_loop.caf`,
      `${dirPrefix}${st}_nidle.caf`,
      `${dirPrefix}${st}_idle_001_loop.caf`,
      `${dirPrefix}${st}_idle_loop.caf`,
      `${dirPrefix}${st}_idle.caf`,
      `${dirPrefix}${st}_cidle_001_loop.caf`,
      `${dirPrefix}${st}_cidle_noweapon_001_loop.caf`,
      `${dirPrefix}${st}_cidle.caf`
    );
  }
  const unique = [...new Set(ordered)];
  if (unique.length > 0) {
    await wasm.locateAndMountMissingPaks?.(unique);
  }
  const cafEntries = new Set((wasm.listEntries?.('.caf') || []).map((e) => e.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase()));
  if (parsed.length > 0) {
    for (const e of parsed) {
      if (calClips[e.key]) continue;
      const confirmed = cafEntries.size > 0 ? e.candidates.find((c) => cafEntries.has(c)) : e.candidates[0];
      if (confirmed) calClips[e.key] = confirmed;
    }
  }
  let chosen = unique.find((c) => cafEntries.has(c)) || '';
  if (!chosen && baseDir) {
    // Prefix scan inside already-mounted directory entries for uniquely named props/birds
    const prefix = `${baseDir}/`;
    const localCafs = [];
    for (const e of cafEntries) {
      if (e.startsWith(prefix)) localCafs.push(e);
    }
    if (localCafs.length > 0) {
      localCafs.sort((a, b) => {
        const sc = (p) => (p.includes('nidle') ? 40 : 0) + (p.includes('idle') ? 30 : 0) + (p.includes('_loop') ? 20 : 0) - (/die|walk|run|damage|attack/.test(p) ? 25 : 0);
        return sc(b) - sc(a) || a.localeCompare(b);
      });
      chosen = localCafs[0];
    }
  }
  return { baseDir, calCand, cafPath: chosen || '', cafCandidates: unique, calClips };
}
