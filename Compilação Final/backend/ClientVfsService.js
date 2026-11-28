// server/ClientVfsService.js
// Version-agnostic dynamic client VFS discovery, config parser (cc.ini, system.cfg, bin64/config.ini, .bat),
// CryPak bindRoot/priority calculation, and safe read-only loose/PAK file resolver.

import fs from 'node:fs';
import path from 'node:path';

export const IGNORED_VFS_DIRS = new Set(['bin32', 'bin64', 'locales', 'cef', '$patch$', '__pycache__', '.git']);
export const IGNORED_PAK_FILES = new Set([
  'resources.pak',
  'chrome_100_percent.pak',
  'chrome_200_percent.pak',
  'headless_lib.pak',
  'headless_lib_data.pak',
  'cef.pak',
  'cef_100_percent.pak',
  'cef_200_percent.pak',
  'cef_extensions.pak',
  'devtools_resources.pak'
]);

const FORBIDDEN_LOOSE_EXTS = new Set(['.exe', '.dll', '.pdb', '.sys', '.bin', '.asi', '.flt', '.com', '.msi']);

/**
 * Decodes AION's bitwise-NOT (~byte) obfuscated lines in system.cfg while preserving plain comments/lines.
 */
export function decodeSystemCfgBuffer(buf) {
  return parseSystemCfgBuffer(buf).cvars;
}

/**
 * Parses AION's bitwise-NOT (~byte) obfuscated system.cfg into header metadata + CVar map.
 */
export function parseSystemCfgBuffer(buf) {
  if (!buf || buf.length === 0) return { version: '', rawHeader: '', cvars: {} };
  const rawBuf = Buffer.from(buf);
  const latin1 = rawBuf.toString('latin1');
  const lines = latin1.split(/\r?\n/);
  const cvars = {};
  const headerLines = [];
  let version = '';

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('--')) {
      headerLines.push(trimmed);
      const verMatch = /Ver([\d.]+)/i.exec(trimmed);
      if (verMatch) version = verMatch[1];
      continue;
    }
    let decoded = '';
    const hasHighBytes = trimmed.includes('\xdf\xc2\xdf\xdd') || /[\x80-\xff]/.test(trimmed);
    if (hasHighBytes) {
      for (let i = 0; i < trimmed.length; i++) {
        decoded += String.fromCharCode(trimmed.charCodeAt(i) ^ 0xff);
      }
    } else {
      decoded = trimmed;
    }
    for (const subLine of decoded.split(/\r?\n/)) {
      const cleanSub = subLine.trim();
      if (!cleanSub || cleanSub.startsWith('--')) continue;
      const eqIdx = cleanSub.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = cleanSub.slice(0, eqIdx).trim();
      const val = cleanSub.slice(eqIdx + 1).trim().replace(/^"(.*)"$/, '$1');
      if (key) cvars[key] = val;
    }
  }
  return { version, rawHeader: headerLines.join('\n'), cvars };
}

/**
 * Parses SystemOptionGraphics.cfg ([AION] INI section).
 */
export function parseSystemOptionGraphicsBuffer(buf) {
  if (!buf || buf.length === 0) return { section: 'AION', options: {} };
  const text = Buffer.from(buf).toString('utf-8');
  const ini = parseSimpleIni(text);
  const options = ini.AION ? { ...ini.AION } : { ...ini };
  return { section: 'AION', options };
}

/**
 * Parses AION's binary aiongraopdeck.dat (5 graphic preset slots of 396 bytes each when using 12-char UTF-16LE names).
 * Layout verified in Game.dll & binary inspection:
 *   uint32 version, uint32 activeSlot, followed by preset records:
 *   uint32 nameLen, char16_t name[nameLen], uint32 count1 (pairs uint32 id, int32 val), uint32 count2 (pairs uint32 id, int32 val).
 */
export function parseAionGraOpDeckBuffer(buf) {
  if (!buf || buf.length < 8) {
    return { version: 0, activeSlot: 0, presets: [] };
  }
  const b = Buffer.from(buf);
  const version = b.readUInt32LE(0);
  const activeSlot = b.readUInt32LE(4);
  const presets = [];

  let offset = 8;
  const maxPresets = 8;
  for (let p = 0; p < maxPresets && offset + 4 <= b.length; p++) {
    const startOff = offset;
    const nameLen = b.readUInt32LE(offset);
    if (nameLen > 128) break;
    const nameByteLen = nameLen * 2;
    const c1Off = offset + 4 + nameByteLen;
    if (c1Off + 4 > b.length) break;

    let name = `Preset No. ${p + 1}`;
    if (nameByteLen > 0) {
      name = b.slice(offset + 4, c1Off).toString('utf16le').replace(/\0+$/g, '').trim() || name;
    }

    const c1 = b.readUInt32LE(c1Off);
    const c2Off = c1Off + 4 + c1 * 8;
    if (c1 > 128 || c2Off + 4 > b.length) break;

    const primaryOptions = {};
    for (let i = 0; i < c1; i++) {
      const pairOff = c1Off + 4 + i * 8;
      primaryOptions[b.readUInt32LE(pairOff)] = b.readInt32LE(pairOff + 4);
    }

    const c2 = b.readUInt32LE(c2Off);
    const endOff = c2Off + 4 + c2 * 8;
    if (c2 > 64 || endOff > b.length) break;

    const extraOptions = {};
    for (let i = 0; i < c2; i++) {
      const pairOff = c2Off + 4 + i * 8;
      extraOptions[b.readUInt32LE(pairOff)] = b.readInt32LE(pairOff + 4);
    }

    presets.push({ index: p, name, primaryOptions, extraOptions, byteLength: endOff - startOff });
    offset = endOff;
  }

  return { version, activeSlot, presets };
}

/**
 * Parses sc_renew.dat (CryEngine shader cache invalidation stamp).
 */
export function parseScRenewBuffer(buf) {
  if (!buf || buf.length === 0) return { shaderCacheVersion: '' };
  return { shaderCacheVersion: Buffer.from(buf).toString('utf-8').replace(/\0+$/g, '').trim() };
}

function parseSimpleIni(text) {
  const data = {};
  let section = '';
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';') || line.startsWith('#') || line.startsWith('//')) continue;
    const secMatch = /^\[([^\]]+)\]$/.exec(line);
    if (secMatch) {
      section = secMatch[1].trim();
      if (!data[section]) data[section] = {};
      continue;
    }
    const eq = line.indexOf('=');
    if (eq > 0) {
      const k = line.slice(0, eq).trim();
      const v = line.slice(eq + 1).trim().replace(/^"(.*)"$/, '$1');
      if (section) data[section][k] = v;
      else data[k] = v;
    }
  }
  return data;
}

function parseStartBatCommandLines(clientRoot) {
  const profiles = [];
  let entries = [];
  try {
    entries = fs.readdirSync(clientRoot, { withFileTypes: true });
  } catch {
    return profiles;
  }
  for (const ent of entries) {
    if (!ent.isFile() || !ent.name.toLowerCase().endsWith('.bat')) continue;
    try {
      const text = fs.readFileSync(path.join(clientRoot, ent.name), 'utf-8');
      for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || /^rem\b/i.test(line) || /^@echo\b/i.test(line)) continue;
        if (!/Aion\.bin|LostAcademy\.bin/i.test(line)) continue;
        const ipMatch = /-ip:([^\s]+)/i.exec(line);
        const portMatch = /-port:(\d+)/i.exec(line);
        const langMatch = /-lang:([A-Za-z0-9_]+)/i.exec(line);
        const ccMatch = /-cc:(\d+)/i.exec(line);
        profiles.push({
          script: ent.name,
          ip: ipMatch ? ipMatch[1] : null,
          port: portMatch ? parseInt(portMatch[1], 10) : null,
          lang: langMatch ? langMatch[1].toUpperCase() : null,
          cc: ccMatch ? ccMatch[1] : null,
          commandLine: line
        });
      }
    } catch {}
  }
  return profiles;
}

/**
 * Computes CryPak mount bindRoot and override priority based on AION directory conventions.
 */
export function computePakMountMeta(relPosix, preferredLang = 'BRA') {
  const key = String(relPosix || '').replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  const langLower = String(preferredLang || 'BRA').trim().toLowerCase();
  const parentDir = path.posix.dirname(key);
  let bindRoot = (!parentDir || parentDir === '.') ? '' : `${parentDir}/`;
  let priority = 10;

  if (key.startsWith(`l10n/${langLower}/data/`)) {
    bindRoot = '';
    if (/z_patch|patch/i.test(key)) priority = 80;
    else if (/ui/i.test(key)) priority = 70;
    else priority = 60;
  } else if (key.startsWith(`l10n/${langLower}/textures/`)) {
    bindRoot = 'textures/';
    priority = 65;
  } else if (key.startsWith('l10n/')) {
    priority = 5;
  } else if (parentDir === 'data') {
    bindRoot = '';
  } else if (parentDir.startsWith('data/')) {
    bindRoot = `${parentDir.slice(5)}/`;
  } else if (key.startsWith('levels/common/')) {
    bindRoot = 'levels/common/';
    priority = 20;
  } else if (key.startsWith('levels/')) {
    const segs = key.split('/');
    bindRoot = segs.length >= 3 ? `${segs[0]}/${segs[1]}/` : `${parentDir}/`;
    priority = 30;
  } else if (/z_patch|patch/i.test(key)) {
    priority = 70;
  }

  return { key, bindRoot, priority };
}

export class ClientVfsService {
  constructor(options = {}) {
    this.cacheTtlMs = options.cacheTtlMs || 30000;
    this.pakCache = { clientRoot: '', timestamp: 0, lang: 'BRA', items: [] };
    this.pakCdIndexCache = new Map(); // clientRoot -> Map(pakKey -> Set/Map(entry -> bound/raw))
  }

  isAllowedPakRel(relPosixLower) {
    if (!relPosixLower || relPosixLower.includes('..') || relPosixLower.includes('\0') || /^[a-z]:/i.test(relPosixLower)) {
      return false;
    }
    if (!relPosixLower.endsWith('.pak')) return false;
    const parts = relPosixLower.split('/');
    for (let i = 0; i < parts.length - 1; i++) {
      if (!parts[i] || IGNORED_VFS_DIRS.has(parts[i]) || parts[i].startsWith('.')) return false;
    }
    const base = parts[parts.length - 1];
    if (!base || IGNORED_PAK_FILES.has(base) || base.startsWith('chrome_')) return false;
    return true;
  }

  isAllowedLooseRel(relPosixLower) {
    if (!relPosixLower || relPosixLower.includes('..') || relPosixLower.includes('\0') || /^[a-z]:/i.test(relPosixLower)) {
      return false;
    }
    const parts = relPosixLower.split('/');
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i];
      if (!seg || seg === '.git' || seg === '__pycache__') return false;
    }
    const ext = path.posix.extname(relPosixLower);
    if (ext && FORBIDDEN_LOOSE_EXTS.has(ext)) return false;
    return true;
  }

  readClientConfiguration(clientRoot) {
    const empty = {
      available: false,
      clientRoot: '',
      cc: null,
      activeLanguage: 'BRA',
      l10nLanguages: [],
      serverAddr: null,
      launchProfiles: [],
      systemCfg: {},
      graphicsOptionCfg: {}
    };
    if (!clientRoot || !fs.existsSync(clientRoot)) return empty;
    const resolvedRoot = path.resolve(clientRoot);

    let cc = null;
    const ccPath = path.join(resolvedRoot, 'cc.ini');
    if (fs.existsSync(ccPath)) {
      try {
        const parsed = parseSimpleIni(fs.readFileSync(ccPath, 'utf-8'));
        cc = parsed.cc || null;
      } catch {}
    }

    let serverAddr = null;
    for (const cfgRel of ['bin64/config.ini', 'bin32/config.ini']) {
      const p = path.join(resolvedRoot, ...cfgRel.split('/'));
      if (fs.existsSync(p)) {
        try {
          const parsed = parseSimpleIni(fs.readFileSync(p, 'utf-8'));
          serverAddr = {
            source: cfgRel,
            host: parsed.ServerAddr?.BIND_ADDR || parsed.SET_DNS_TCP_CLIENT?.BIND_ADDR || '127.0.0.1',
            port: parseInt(parsed.ServerAddr?.BIND_PORT || '2106', 10) || 2106,
            dnsTcpClient: parsed.SET_DNS_TCP_CLIENT?.BIND_ADDR || null
          };
          break;
        } catch {}
      }
    }

    const launchProfiles = parseStartBatCommandLines(resolvedRoot);

    let l10nLanguages = [];
    const l10nDir = path.join(resolvedRoot, 'L10N');
    if (fs.existsSync(l10nDir)) {
      try {
        l10nLanguages = fs.readdirSync(l10nDir, { withFileTypes: true })
          .filter((d) => d.isDirectory())
          .map((d) => d.name.toUpperCase())
          .sort();
      } catch {}
    }

    const envLang = (process.env.AION_LANGUAGE || '').trim().toUpperCase();
    const matchedProfile = (cc ? launchProfiles.find((p) => p.cc === cc && p.lang === 'BRA') : null)
      || launchProfiles.find((p) => p.lang === 'BRA')
      || (cc ? launchProfiles.find((p) => p.cc === cc && p.lang) : null)
      || launchProfiles.find((p) => p.lang);
    const activeLanguage = (
      envLang ||
      matchedProfile?.lang ||
      (l10nLanguages.includes('BRA') ? 'BRA' : (l10nLanguages[0] || 'ENG'))
    );

    let systemCfg = {};
    const sysCfgPath = path.join(resolvedRoot, 'system.cfg');
    if (fs.existsSync(sysCfgPath)) {
      try {
        systemCfg = decodeSystemCfgBuffer(fs.readFileSync(sysCfgPath));
      } catch {}
    }

    let graphicsOptionCfg = {};
    const gfxCfgPath = path.join(resolvedRoot, 'SystemOptionGraphics.cfg');
    if (fs.existsSync(gfxCfgPath)) {
      try {
        const ini = parseSimpleIni(fs.readFileSync(gfxCfgPath, 'utf-8'));
        graphicsOptionCfg = ini.AION || ini;
      } catch {}
    }

    return {
      available: true,
      clientRoot: resolvedRoot,
      cc,
      activeLanguage,
      l10nLanguages,
      serverAddr,
      launchProfiles,
      systemCfg,
      graphicsOptionCfg
    };
  }

  discoverPaks(clientRoot, forceRefresh = false, langOverride = null) {
    if (!clientRoot || !fs.existsSync(clientRoot)) {
      this.pakCache = { clientRoot: '', timestamp: 0, lang: 'BRA', items: [] };
      return { clientRoot: '', activeLanguage: 'BRA', items: [] };
    }
    const resolvedRoot = path.resolve(clientRoot);
    const cfg = this.readClientConfiguration(resolvedRoot);
    const activeLang = String(langOverride || cfg.activeLanguage || 'BRA').trim().toUpperCase() || 'BRA';
    const now = Date.now();
    if (!forceRefresh && this.pakCache.clientRoot === resolvedRoot && this.pakCache.lang === activeLang && (now - this.pakCache.timestamp) < this.cacheTtlMs) {
      return { clientRoot: resolvedRoot, activeLanguage: this.pakCache.lang, items: this.pakCache.items };
    }

    const items = [];

    const walk = (dir, depth = 0) => {
      if (depth > 8) return;
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        const nameLower = ent.name.toLowerCase();
        const abs = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          if (!IGNORED_VFS_DIRS.has(nameLower) && !nameLower.startsWith('.')) {
            walk(abs, depth + 1);
          }
          continue;
        }
        if (!ent.isFile() || !nameLower.endsWith('.pak')) continue;
        if (IGNORED_PAK_FILES.has(nameLower) || nameLower.startsWith('chrome_')) continue;
        const relPosix = path.relative(resolvedRoot, abs).replace(/\\/g, '/');
        const meta = computePakMountMeta(relPosix, activeLang);
        try {
          const st = fs.statSync(abs);
          items.push({
            key: meta.key,
            filename: ent.name,
            relPath: relPosix,
            bindRoot: meta.bindRoot,
            priority: meta.priority,
            absPath: abs,
            sizeBytes: st.size
          });
        } catch {}
      }
    };
    walk(resolvedRoot, 0);
    items.sort((a, b) => (a.priority - b.priority) || a.key.localeCompare(b.key));
    this.pakCache = { clientRoot: resolvedRoot, timestamp: now, lang: activeLang, items };
    return { clientRoot: resolvedRoot, activeLanguage: activeLang, items };
  }

  discoverLooseFiles(clientRoot, subDirPrefix = '') {
    if (!clientRoot || !fs.existsSync(clientRoot)) return [];
    const resolvedRoot = path.resolve(clientRoot);
    const cleanPrefix = String(subDirPrefix || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (cleanPrefix && !this.isAllowedLooseRel(cleanPrefix.toLowerCase())) return [];
    const startDir = cleanPrefix ? path.resolve(resolvedRoot, ...cleanPrefix.split('/')) : resolvedRoot;
    if (!startDir.startsWith(resolvedRoot) || !fs.existsSync(startDir)) return [];

    const files = [];
    const walk = (dir, depth = 0) => {
      if (depth > 5) return;
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        const nameLower = ent.name.toLowerCase();
        const abs = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          if (nameLower === 'bin32' || nameLower === 'bin64' || nameLower === 'locales') continue;
          walk(abs, depth + 1);
          continue;
        }
        if (!ent.isFile() || nameLower.endsWith('.pak')) continue;
        const relPosix = path.relative(resolvedRoot, abs).replace(/\\/g, '/');
        const key = relPosix.toLowerCase();
        if (!this.isAllowedLooseRel(key)) continue;
        try {
          const st = fs.statSync(abs);
          files.push({
            key,
            filename: ent.name,
            relPath: relPosix,
            sizeBytes: st.size
          });
        } catch {}
      }
    };
    walk(startDir, 0);
    files.sort((a, b) => a.key.localeCompare(b.key));
    return files;
  }

  _readPakCdEntries(pakItem) {
    let cached = this.pakCdIndexCache.get(pakItem.absPath);
    if (cached) return cached;

    cached = [];
    let fd = null;
    try {
      fd = fs.openSync(pakItem.absPath, 'r');
      const tailLen = Math.min(65536, pakItem.sizeBytes);
      if (tailLen < 22) return cached;
      const tail = Buffer.allocUnsafe(tailLen);
      fs.readSync(fd, tail, 0, tailLen, pakItem.sizeBytes - tailLen);
      let eocd = -1;
      for (let i = tailLen - 22; i >= 0; i--) {
        const s = tail.readUInt32LE(i);
        if (s === 0x06054b50 || s === 0xf9fab4af) {
          eocd = i;
          break;
        }
      }
      if (eocd >= 0) {
        const cdSize = tail.readUInt32LE(eocd + 12);
        const cdOff = tail.readUInt32LE(eocd + 16);
        if (cdSize > 0 && cdOff + cdSize <= pakItem.sizeBytes) {
          const cd = Buffer.allocUnsafe(cdSize);
          fs.readSync(fd, cd, 0, cdSize, cdOff);
          let pos = 0;
          while (pos + 46 <= cdSize) {
            const sig = cd.readUInt32LE(pos);
            if (sig !== 0x02014b50 && sig !== 0xfdfeb4af) break;
            const nl = cd.readUInt16LE(pos + 28);
            const el = cd.readUInt16LE(pos + 30);
            const cl = cd.readUInt16LE(pos + 32);
            const raw = cd.slice(pos + 46, pos + 46 + nl).toString('utf8').replace(/\\/g, '/').replace(/^\/+/, '');
            if (raw && !raw.endsWith('/')) {
              const lower = raw.toLowerCase();
              const bound = pakItem.bindRoot ? `${pakItem.bindRoot}${lower}` : lower;
              cached.push({ lower, bound });
            }
            pos += 46 + nl + el + cl;
          }
        }
      }
      this.pakCdIndexCache.set(pakItem.absPath, cached);
    } catch {
    } finally {
      if (fd !== null) {
        try { fs.closeSync(fd); } catch {}
      }
    }
    return cached;
  }

  /**
   * Dynamically resolves virtual asset paths (e.g. CGF, DDS, OGG) to owning client .pak files
   * by scanning Central Directories on disk without hardcoding PAK filenames.
   */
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

    // 1. Loose file override check (L10N directory first, then client root / Data) BEFORE PAKs so edited XML/cfg reflect immediately.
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
        if (pfx.startsWith('textures/') && pak.key.startsWith(`l10n/${activeLanguage.toLowerCase()}/textures/`)) return true;
        if (pfx.startsWith('strings/') || pfx.startsWith('ui/')) {
          if (pak.key.startsWith('data/') || pak.key.startsWith(`l10n/${activeLanguage.toLowerCase()}/data/`)) return true;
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
          if (wantedSet.has(e.bound) && !matches[e.bound]) {
            matches[e.bound] = {
              key: pak.key,
              filename: pak.filename,
              relPath: pak.relPath,
              bindRoot: pak.bindRoot,
              priority: pak.priority,
              sizeBytes: pak.sizeBytes
            };
          }
          if (wantedSet.has(e.lower) && !matches[e.lower]) {
            matches[e.lower] = {
              key: pak.key,
              filename: pak.filename,
              relPath: pak.relPath,
              bindRoot: pak.bindRoot,
              priority: pak.priority,
              sizeBytes: pak.sizeBytes
            };
          }
        }
      }
    };

    checkList(candidatePaks);

    // Fallback scan for any unresolved paths (e.g. texture refs relative to Textures/ or Objects/)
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
    if (this.pakCache.clientRoot === resolvedRoot && this.pakCache.items.length > 0) {
      const cached = this.pakCache.items.find((i) => i.key === normKey);
      if (cached) return cached;
    }
    const targetAbs = path.resolve(resolvedRoot, ...cleanRel.split('/'));
    if (!targetAbs.startsWith(resolvedRoot + path.sep) || !fs.existsSync(targetAbs)) return null;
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
    const targetAbs = path.resolve(resolvedRoot, ...cleanRel.split('/'));
    if (!targetAbs.startsWith(resolvedRoot + path.sep) || !fs.existsSync(targetAbs)) return null;
    try {
      const st = fs.statSync(targetAbs);
      if (!st.isFile()) return null;
      return { key: normKey, relPath: cleanRel, absPath: targetAbs, sizeBytes: st.size, mtimeMs: st.mtimeMs, immutable: true };
    } catch {
      return null;
    }
  }

  getClientNativeConfigs(clientRoot, langOverride = null) {
    const cfg = this.readClientConfiguration(clientRoot);
    if (!cfg.available || !cfg.clientRoot) {
      return {
        available: false,
        clientRoot: '',
        activeLanguage: 'BRA',
        systemCfg: { version: '', rawHeader: '', cvars: {} },
        systemOptionGraphics: { section: 'AION', options: {} },
        aionGraOpDeck: { version: 0, activeSlot: 0, presets: [] },
        scRenew: { shaderCacheVersion: '' }
      };
    }

    const resolvedRoot = cfg.clientRoot;
    const activeLanguage = String(langOverride || cfg.activeLanguage || 'BRA').trim().toUpperCase() || 'BRA';

    let systemCfg = { version: '', rawHeader: '', cvars: {} };
    const sysCfgPath = path.join(resolvedRoot, 'system.cfg');
    if (fs.existsSync(sysCfgPath)) {
      try {
        systemCfg = parseSystemCfgBuffer(fs.readFileSync(sysCfgPath));
      } catch {}
    }

    let systemOptionGraphics = { section: 'AION', options: {} };
    const optPath = path.join(resolvedRoot, 'SystemOptionGraphics.cfg');
    if (fs.existsSync(optPath)) {
      try {
        systemOptionGraphics = parseSystemOptionGraphicsBuffer(fs.readFileSync(optPath));
      } catch {}
    }

    let aionGraOpDeck = { version: 0, activeSlot: 0, presets: [] };
    const deckPath = path.join(resolvedRoot, 'aiongraopdeck.dat');
    if (fs.existsSync(deckPath)) {
      try {
        aionGraOpDeck = parseAionGraOpDeckBuffer(fs.readFileSync(deckPath));
      } catch {}
    }

    let scRenew = { shaderCacheVersion: '' };
    const scRenewPath = path.join(resolvedRoot, 'sc_renew.dat');
    if (fs.existsSync(scRenewPath)) {
      try {
        scRenew = parseScRenewBuffer(fs.readFileSync(scRenewPath));
      } catch {}
    }

    return {
      available: true,
      clientRoot: resolvedRoot,
      activeLanguage,
      l10nLanguages: cfg.l10nLanguages,
      systemCfg,
      systemOptionGraphics,
      aionGraOpDeck,
      scRenew
    };
  }

  resolveSafeVideoPath(clientRoot, rawRelPath, langOverride = null) {
    if (!clientRoot || !fs.existsSync(clientRoot)) return null;
    const cleanRaw = String(rawRelPath || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (!cleanRaw || cleanRaw.includes('..') || cleanRaw.includes('\0') || /^[a-z]:/i.test(cleanRaw)) {
      return null;
    }
    if (!/\.(bik|mp4|webm)$/i.test(cleanRaw)) {
      return null;
    }
    const resolvedRoot = path.resolve(clientRoot);
    const cfg = this.readClientConfiguration(resolvedRoot);
    const activeLang = String(langOverride || cfg.activeLanguage || 'BRA').trim().toUpperCase() || 'BRA';
    const baseName = cleanRaw.split('/').pop();

    const candidates = [
      cleanRaw,
      `L10N/${activeLang}/${cleanRaw}`,
      `L10N/${activeLang}/Data/${cleanRaw}`,
      `L10N/${activeLang}/Data/CutScene/${cleanRaw}`,
      `L10N/${activeLang}/Data/CutScene/skill/${baseName}`,
      `Data/${cleanRaw}`,
      `Data/CutScene/${cleanRaw}`,
      `Data/CutScene/skill/${baseName}`,
      `CutScene/${cleanRaw}`,
      `CutScene/skill/${baseName}`
    ];

    const tried = new Set();
    for (const relCandidate of candidates) {
      const norm = relCandidate.replace(/\/+/g, '/').replace(/^\/+/, '');
      const lower = norm.toLowerCase();
      if (tried.has(lower) || !this.isAllowedLooseRel(lower)) continue;
      tried.add(lower);

      const targetAbs = path.resolve(resolvedRoot, ...norm.split('/'));
      if (!targetAbs.startsWith(resolvedRoot + path.sep)) continue;
      try {
        if (fs.existsSync(targetAbs)) {
          const st = fs.statSync(targetAbs);
          if (st.isFile()) {
            return {
              key: lower,
              relPath: norm,
              absPath: targetAbs,
              sizeBytes: st.size,
              ext: path.posix.extname(lower)
            };
          }
        }
      } catch {}
    }

    // Fallback: case-insensitive scan inside L10N/<lang>/Data/CutScene (or CutScene/skill)
    const searchDirs = [
      path.join(resolvedRoot, 'L10N', activeLang, 'Data', 'CutScene', 'skill'),
      path.join(resolvedRoot, 'L10N', activeLang, 'Data', 'CutScene'),
      path.join(resolvedRoot, 'Data', 'CutScene', 'skill'),
      path.join(resolvedRoot, 'Data', 'CutScene')
    ];
    const targetLowerBase = baseName.toLowerCase();
    for (const dir of searchDirs) {
      if (!fs.existsSync(dir)) continue;
      try {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const ent of entries) {
          if (ent.isFile() && ent.name.toLowerCase() === targetLowerBase) {
            const absPath = path.join(dir, ent.name);
            const relPath = path.relative(resolvedRoot, absPath).replace(/\\/g, '/');
            const st = fs.statSync(absPath);
            return {
              key: relPath.toLowerCase(),
              relPath,
              absPath,
              sizeBytes: st.size,
              ext: path.posix.extname(ent.name.toLowerCase())
            };
          }
        }
      } catch {}
    }
    return null;
  }
}

export const clientVfsService = new ClientVfsService();
export default clientVfsService;
