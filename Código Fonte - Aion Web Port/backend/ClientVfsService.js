// backend/ClientVfsService.js
// Read-only BYOC Client VFS Facade — delegates config decoding to vfs/ClientConfigParsers.js
// and PAK/loose/Central Directory scanning to vfs/PakDirectoryScanner.js.

import fs from 'node:fs';
import path from 'node:path';
import {
  decodeSystemCfgBuffer,
  parseSystemCfgBuffer,
  parseSystemOptionGraphicsBuffer,
  parseAionGraOpDeckBuffer,
  parseScRenewBuffer,
  computePakMountMeta,
  readClientConfigurationData,
  readClientNativeConfigsData
} from './vfs/ClientConfigParsers.js';
import {
  IGNORED_VFS_DIRS,
  IGNORED_PAK_FILES,
  isAllowedPakRel,
  isAllowedLooseRel,
  scanPakFiles,
  scanLooseFiles,
  readPakCdEntries,
  resolveSafeVideoFile
} from './vfs/PakDirectoryScanner.js';

export {
  IGNORED_VFS_DIRS,
  IGNORED_PAK_FILES,
  decodeSystemCfgBuffer,
  parseSystemCfgBuffer,
  parseSystemOptionGraphicsBuffer,
  parseAionGraOpDeckBuffer,
  parseScRenewBuffer,
  computePakMountMeta
};

export class ClientVfsService {
  constructor(options = {}) {
    this.cacheTtlMs = options.cacheTtlMs || 30000;
    this.pakCacheByLang = new Map();
    this.pakCache = { clientRoot: '', timestamp: 0, lang: 'BRA', items: [] };
    this.pakCdIndexCache = new Map();
  }

  isAllowedPakRel(relPosixLower) {
    return isAllowedPakRel(relPosixLower);
  }

  isAllowedLooseRel(relPosixLower) {
    return isAllowedLooseRel(relPosixLower);
  }

  readClientConfiguration(clientRoot) {
    return readClientConfigurationData(clientRoot);
  }

  getClientNativeConfigs(clientRoot, langOverride = null) {
    return readClientNativeConfigsData(clientRoot, langOverride);
  }

  discoverPaks(clientRoot, forceRefresh = false, langOverride = null) {
    if (!clientRoot || !fs.existsSync(clientRoot)) {
      this.pakCacheByLang.clear();
      this.pakCache = { clientRoot: '', timestamp: 0, lang: 'BRA', items: [] };
      return { clientRoot: '', activeLanguage: 'BRA', items: [] };
    }
    const resolvedRoot = path.resolve(clientRoot);
    const cfg = this.readClientConfiguration(resolvedRoot);
    let activeLang = String(langOverride || cfg.activeLanguage || 'BRA').trim().toUpperCase() || 'BRA';
    if (activeLang === 'MOB' && !fs.existsSync(path.join(resolvedRoot, 'L10N', 'MOB'))) {
      activeLang = String(cfg.activeLanguage || 'BRA').trim().toUpperCase() || 'BRA';
    }
    const now = Date.now();
    const cacheKey = `${resolvedRoot}|${activeLang}`;
    const hit = !forceRefresh ? this.pakCacheByLang.get(cacheKey) : null;
    if (hit && (now - hit.timestamp) < this.cacheTtlMs) {
      this.pakCache = hit;
      return { clientRoot: resolvedRoot, activeLanguage: hit.lang, items: hit.items };
    }

    const items = scanPakFiles(resolvedRoot, activeLang);
    const entry = { clientRoot: resolvedRoot, timestamp: now, lang: activeLang, items };
    const maxLangEntries = this.maxLangCacheEntries || 16;
    if (!this.pakCacheByLang.has(cacheKey) && this.pakCacheByLang.size >= maxLangEntries) {
      const oldestKey = this.pakCacheByLang.keys().next().value;
      if (oldestKey !== undefined) this.pakCacheByLang.delete(oldestKey);
    }
    this.pakCacheByLang.set(cacheKey, entry);
    this.pakCache = entry;
    return { clientRoot: resolvedRoot, activeLanguage: activeLang, items };
  }

  discoverLooseFiles(clientRoot, subDirPrefix = '') {
    if (!clientRoot || !fs.existsSync(clientRoot)) return [];
    return scanLooseFiles(path.resolve(clientRoot), subDirPrefix);
  }

  _readPakCdEntries(pakItem) {
    return readPakCdEntries(pakItem, this.pakCdIndexCache);
  }

  locateVirtualPaths(clientRoot, virtualPaths = [], langOverride = null) {
    const resolvedRoot = clientRoot && fs.existsSync(clientRoot) ? path.resolve(clientRoot) : '';
    if (!resolvedRoot) {
      return { ok: false, activeLanguage: 'BRA', matches: {}, missing: [] };
    }
    const { items, activeLanguage } = this.discoverPaks(resolvedRoot, false, langOverride);
    const wantedList = [];
    for (const raw of (Array.isArray(virtualPaths) ? virtualPaths : [])) {
      const clean = String(raw || '').trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
      if (clean && !clean.includes('..') && !clean.includes('\0')) {
        wantedList.push(clean);
      }
    }
    if (wantedList.length === 0) {
      return { ok: true, activeLanguage, matches: {}, missing: [] };
    }

    const wantedSet = new Set(wantedList);
    const matches = {};

    const langLower = String(activeLanguage || 'BRA').toLowerCase();
    for (const w of wantedList) {
      const looseCandidates = [`l10n/${langLower}/${w}`];
      if (!w.startsWith('data/') && !w.startsWith('levels/') && !w.startsWith('l10n/')) {
        looseCandidates.push(`l10n/${langLower}/data/${w}`);
      }
      looseCandidates.push(w);
      if (!w.startsWith('data/') && !w.startsWith('levels/') && !w.startsWith('l10n/')) {
        looseCandidates.push(`data/${w}`);
      }
      for (const cand of looseCandidates) {
        const lf = this.resolveLooseFile(resolvedRoot, cand);
        if (lf) {
          matches[w] = {
            loose: true,
            key: w,
            filename: path.posix.basename(lf.relPath),
            relPath: lf.relPath,
            bindRoot: '',
            priority: 100,
            sizeBytes: lf.sizeBytes
          };
          break;
        }
      }
    }

    const prefixes = new Set();
    for (const w of wantedList) {
      const segs = w.split('/');
      if (segs.length >= 2) prefixes.add(`${segs[0]}/${segs[1]}/`);
      else if (segs.length === 1) prefixes.add(`${segs[0]}/`);
    }

    const isCandidatePak = (pak) => {
      if (pak.priority === 5 && pak.key.startsWith('l10n/')) return false;
      for (const pfx of prefixes) {
        if (pak.key.startsWith(pfx) || pfx.startsWith(pak.bindRoot || '\0')) return true;
        if (pfx.startsWith('textures/') && pak.key.startsWith(`l10n/${langLower}/textures/`)) return true;
        if (pfx.startsWith('strings/') || pfx.startsWith('ui/')) {
          if (pak.key.startsWith('data/') || pak.key.startsWith(`l10n/${langLower}/data/`)) return true;
        }
      }
      return false;
    };

    const candidatePaks = items.filter(isCandidatePak).sort((a, b) => (b.priority - a.priority) || a.key.localeCompare(b.key));
    const checkList = (pakList) => {
      for (const pak of pakList) {
        if (Object.keys(matches).length === wantedSet.size) break;
        const entries = this._readPakCdEntries(pak);
        for (const e of entries) {
          const hit = (k) => {
            if (wantedSet.has(k) && !matches[k]) {
              matches[k] = {
                key: pak.key,
                filename: pak.filename,
                relPath: pak.relPath,
                bindRoot: pak.bindRoot,
                priority: pak.priority,
                sizeBytes: pak.sizeBytes
              };
            }
          };
          hit(e.bound);
          hit(e.lower);
        }
      }
    };

    checkList(candidatePaks);

    if (Object.keys(matches).length < wantedSet.size) {
      const remainingPaks = items
        .filter((p) => !isCandidatePak(p) && !(p.priority === 5 && p.key.startsWith('l10n/')))
        .filter((p) => /^(data\/|levels\/common\/|objects\/system\/|textures\/|sounds\/|l10n\/)/i.test(p.key))
        .sort((a, b) => (b.priority - a.priority) || a.key.localeCompare(b.key));
      checkList(remainingPaks);
    }

    const missing = wantedList.filter((w) => !matches[w]);
    return { ok: true, activeLanguage, matches, missing };
  }

  resolvePakFile(clientRoot, rawPathOrKey) {
    if (!clientRoot || !fs.existsSync(clientRoot)) return null;
    const cleanRel = String(rawPathOrKey || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
    const normKey = cleanRel.toLowerCase();
    if (!this.isAllowedPakRel(normKey)) return null;
    const resolvedRoot = path.resolve(clientRoot);
    const rootPrefix = resolvedRoot.endsWith(path.sep) ? resolvedRoot : resolvedRoot + path.sep;
    const now = Date.now();
    for (const [k, entry] of this.pakCacheByLang.entries()) {
      if ((now - (entry.timestamp || 0)) >= this.cacheTtlMs) {
        this.pakCacheByLang.delete(k);
        continue;
      }
      if (entry.clientRoot === resolvedRoot && entry.items.length > 0) {
        const cached = entry.items.find((i) => i.key === normKey);
        if (cached) return cached;
      }
    }
    const targetAbs = path.resolve(resolvedRoot, ...cleanRel.split('/'));
    if (!targetAbs.startsWith(rootPrefix) || !fs.existsSync(targetAbs)) return null;
    try {
      const st = fs.statSync(targetAbs);
      if (!st.isFile()) return null;
      return { key: normKey, relPath: cleanRel, absPath: targetAbs, sizeBytes: st.size, mtimeMs: st.mtimeMs, immutable: true };
    } catch {
      return null;
    }
  }

  resolveLooseFile(clientRoot, rawRelPath) {
    if (!clientRoot || !fs.existsSync(clientRoot)) return null;
    const cleanRel = String(rawRelPath || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
    const normKey = cleanRel.toLowerCase();
    if (!this.isAllowedLooseRel(normKey)) return null;
    const resolvedRoot = path.resolve(clientRoot);
    const rootPrefix = resolvedRoot.endsWith(path.sep) ? resolvedRoot : resolvedRoot + path.sep;
    const targetAbs = path.resolve(resolvedRoot, ...cleanRel.split('/'));
    if (!targetAbs.startsWith(rootPrefix) || !fs.existsSync(targetAbs)) return null;
    try {
      const st = fs.statSync(targetAbs);
      if (!st.isFile()) return null;
      return { key: normKey, relPath: cleanRel, absPath: targetAbs, sizeBytes: st.size, mtimeMs: st.mtimeMs, immutable: true };
    } catch {
      return null;
    }
  }

  resolveSafeVideoPath(clientRoot, rawRelPath, langOverride = null) {
    if (!clientRoot || !fs.existsSync(clientRoot)) return null;
    const resolvedRoot = path.resolve(clientRoot);
    const cfg = this.readClientConfiguration(resolvedRoot);
    let activeLang = String(langOverride || cfg.activeLanguage || 'BRA').trim().toUpperCase() || 'BRA';
    if (activeLang === 'MOB' && !fs.existsSync(path.join(resolvedRoot, 'L10N', 'MOB'))) {
      activeLang = String(cfg.activeLanguage || 'BRA').trim().toUpperCase() || 'BRA';
    }
    return resolveSafeVideoFile(resolvedRoot, activeLang, rawRelPath);
  }
}

export const clientVfsService = new ClientVfsService();
export default clientVfsService;
