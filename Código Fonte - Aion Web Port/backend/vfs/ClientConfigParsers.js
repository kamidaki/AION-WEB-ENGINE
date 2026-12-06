// backend/vfs/ClientConfigParsers.js
// Native AION client configuration decoders: system.cfg (~byte), SystemOptionGraphics.cfg, aiongraopdeck.dat,
// sc_renew.dat, cc.ini, bin64/config.ini, launch .bat profiles, and CryPak mount metadata rules.

import fs from 'node:fs';
import path from 'node:path';

export function decodeSystemCfgBuffer(buf) {
  return parseSystemCfgBuffer(buf).cvars;
}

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

export function parseSimpleIni(text) {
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

export function parseSystemOptionGraphicsBuffer(buf) {
  if (!buf || buf.length === 0) return { section: 'AION', options: {} };
  const text = Buffer.from(buf).toString('utf-8');
  const ini = parseSimpleIni(text);
  const options = ini.AION ? { ...ini.AION } : { ...ini };
  return { section: 'AION', options };
}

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

export function parseScRenewBuffer(buf) {
  if (!buf || buf.length === 0) return { shaderCacheVersion: '' };
  return { shaderCacheVersion: Buffer.from(buf).toString('utf-8').replace(/\0+$/g, '').trim() };
}

export function parseStartBatCommandLines(clientRoot) {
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

export function readClientConfigurationData(clientRoot) {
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

  const envLangRaw = (process.env.AION_LANGUAGE || '').trim().toUpperCase();
  const envParamMatch = /-lang:([A-Za-z0-9_]+)/i.exec(process.env.AION_LANG_PARAM || '');
  const envParamLang = envParamMatch ? envParamMatch[1].trim().toUpperCase() : '';
  const hasLang = (code) => Boolean(code) && (l10nLanguages.length === 0 || l10nLanguages.includes(code));

  const matchedProfile = (cc ? launchProfiles.find((p) => p.cc === cc && p.lang === 'BRA' && hasLang('BRA')) : null)
    || launchProfiles.find((p) => p.lang === 'BRA' && hasLang('BRA'))
    || (cc ? launchProfiles.find((p) => p.cc === cc && p.lang && hasLang(p.lang)) : null)
    || launchProfiles.find((p) => p.lang && hasLang(p.lang));

  const activeLanguage = (
    (hasLang(envLangRaw) ? envLangRaw : '') ||
    (hasLang(envParamLang) ? envParamLang : '') ||
    matchedProfile?.lang ||
    (l10nLanguages.includes('BRA') ? 'BRA' : (l10nLanguages.includes('ENG') ? 'ENG' : (l10nLanguages[0] || 'ENG')))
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

export function readClientNativeConfigsData(clientRoot, langOverride = null) {
  const cfg = readClientConfigurationData(clientRoot);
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
    try { systemCfg = parseSystemCfgBuffer(fs.readFileSync(sysCfgPath)); } catch {}
  }

  let systemOptionGraphics = { section: 'AION', options: {} };
  const optPath = path.join(resolvedRoot, 'SystemOptionGraphics.cfg');
  if (fs.existsSync(optPath)) {
    try { systemOptionGraphics = parseSystemOptionGraphicsBuffer(fs.readFileSync(optPath)); } catch {}
  }

  let aionGraOpDeck = { version: 0, activeSlot: 0, presets: [] };
  const deckPath = path.join(resolvedRoot, 'aiongraopdeck.dat');
  if (fs.existsSync(deckPath)) {
    try { aionGraOpDeck = parseAionGraOpDeckBuffer(fs.readFileSync(deckPath)); } catch {}
  }

  let scRenew = { shaderCacheVersion: '' };
  const scRenewPath = path.join(resolvedRoot, 'sc_renew.dat');
  if (fs.existsSync(scRenewPath)) {
    try { scRenew = parseScRenewBuffer(fs.readFileSync(scRenewPath)); } catch {}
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
