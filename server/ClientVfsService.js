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
  if (!buf || buf.length === 0) return {};
  const lines = Buffer.from(buf).toString('latin1').split(/\r?\n/);
  const result = {};
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('--')) continue;
    let decoded = '';
    const encodedMarkers = trimmed.includes('\xdf\xc2\xdf\xdd') || /[\x80-\xff]/.test(trimmed);
    if (encodedMarkers) {
      for (let i = 0; i < trimmed.length; i++) {
        decoded += String.fromCharCode(trimmed.charCodeAt(i) ^ 0xff);
      }
    } else {
      decoded = trimmed;
    }
    const eqIdx = decoded.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = decoded.slice(0, eqIdx).trim();
    const val = decoded.slice(eqIdx + 1).trim().replace(/^"(.*)"$/, '$1');
    if (key) result[key] = val;
  }
  return result;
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
      return { key: normKey, relPath: cleanRel, absPath: targetAbs, sizeBytes: st.size };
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
      return { key: normKey, relPath: cleanRel, absPath: targetAbs, sizeBytes: st.size };
    } catch {
      return null;
    }
  }
}

export const clientVfsService = new ClientVfsService();
export default clientVfsService;
