// public/js/profiles/EngineProfileRegistry.js
// Version-agnostic profile strategy registry for AION WEB ENGINE.
// Encapsulates VFS layouts, asset format revisions, UI XML dialects,
// protocol handshakes, and compatibility adapters per client build without
// scattering version conditionals through core engine modules.

import { getCapabilitiesForVersion } from '../net/WebCompatibilityAdapter.js';

const PROFILE_STORE = new Map();

function freezeDeep(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  Object.freeze(obj);
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object' && !Object.isFrozen(val)) {
      freezeDeep(val);
    }
  }
  return obj;
}

export function registerEngineProfile(profile) {
  if (!profile || !profile.id) {
    throw new Error('Engine profile must define a non-empty id');
  }
  const normalized = {
    id: String(profile.id).trim().toLowerCase(),
    family: String(profile.family || 'generic'),
    label: String(profile.label || profile.id),
    isPrimaryCompatibilityBase: Boolean(profile.isPrimaryCompatibilityBase),
    aliases: Array.isArray(profile.aliases) ? [...profile.aliases] : [],
    vfsLayout: {
      pakRoots: ['data', 'l10n', 'levels', 'objects', 'textures', 'sounds', 'shaders'],
      l10nPrefix: 'l10n/',
      dataPrefixStrip: true,
      stringsPak: 'data/strings/strings.pak',
      uiPak: 'data/ui/ui.pak',
      ...(profile.vfsLayout || {})
    },
    assetFormats: {
      cgfMagic: 'NCAion',
      cgfVersion: 0x0750,
      mtlVersion: 0x0747,
      cafVersion: 0x0829,
      binaryXmlMagic: 0x80,
      worldScaleMetersPerUnit: 0.01,
      ...(profile.assetFormats || {})
    },
    uiDialect: {
      loginXml: 'ui_login.xml',
      preloadSkinXmls: ['v3_lobby.xml', 'v4_lobby.xml', 'login.xml', 'ver5.xml'],
      creditsHtml: ['credit_ver_5_0.html', 'credit.html'],
      ...(profile.uiDialect || {})
    },
    protocolDialect: {
      family: 'classic',
      revision: 192,
      loginRsaTag: 'WEBP',
      defaultLoginPort: 2106,
      defaultGamePort: 7777,
      capabilitiesKey: 'classic',
      ...(profile.protocolDialect || {})
    },
    capabilities: profile.capabilities || getCapabilitiesForVersion(profile.protocolDialect?.capabilitiesKey || 'classic')
  };
  freezeDeep(normalized);
  PROFILE_STORE.set(normalized.id, normalized);
  return normalized;
}

registerEngineProfile({
  id: 'aion-classic-5.0',
  family: 'classic',
  label: 'AION Classic 5.x (Base Adapter)',
  isPrimaryCompatibilityBase: true,
  aliases: ['classic', 'classic50', 'classic-5.0', 'aion-classic'],
  vfsLayout: {
    pakRoots: ['data', 'l10n', 'levels', 'objects', 'textures', 'sounds', 'shaders'],
    l10nPrefix: 'l10n/',
    dataPrefixStrip: true,
    stringsPak: 'data/strings/strings.pak',
    uiPak: 'data/ui/ui.pak'
  },
  assetFormats: {
    cgfMagic: 'NCAion',
    cgfVersion: 0x0750,
    mtlVersion: 0x0747,
    cafVersion: 0x0829,
    binaryXmlMagic: 0x80,
    worldScaleMetersPerUnit: 0.01
  },
  uiDialect: {
    loginXml: 'ui_login.xml',
    preloadSkinXmls: ['v3_lobby.xml', 'v4_lobby.xml', 'login.xml', 'ver5.xml'],
    creditsHtml: ['credit_ver_5_0.html', 'credit.html']
  },
  protocolDialect: {
    family: 'classic',
    revision: 192,
    loginRsaTag: 'WEBP',
    defaultLoginPort: 2106,
    defaultGamePort: 7777,
    capabilitiesKey: 'classic'
  },
  capabilities: getCapabilitiesForVersion('classic')
});

registerEngineProfile({
  id: 'aion-classic-legacy',
  family: 'classic',
  label: 'AION Classic 1.x-3.x (Legacy Adapter)',
  isPrimaryCompatibilityBase: false,
  aliases: ['classiclegacy', 'classic-legacy', 'classic-2.0', 'classic-3.0'],
  assetFormats: {
    cgfMagic: 'NCAion',
    cgfVersion: 0x0744,
    mtlVersion: 0x0746,
    cafVersion: 0x0829,
    binaryXmlMagic: 0x80,
    worldScaleMetersPerUnit: 0.01
  },
  uiDialect: {
    loginXml: 'ui_login.xml',
    preloadSkinXmls: ['v3_lobby.xml', 'login.xml'],
    creditsHtml: ['credit.html', 'credit_ver_5_0.html']
  },
  protocolDialect: {
    family: 'classic-legacy',
    revision: 175,
    loginRsaTag: 'WEBP',
    defaultLoginPort: 2106,
    defaultGamePort: 7777,
    capabilitiesKey: 'classic'
  },
  capabilities: getCapabilitiesForVersion('classic')
});

registerEngineProfile({
  id: 'aion-4.8-lostacademy',
  family: 'retail-4.x',
  label: 'AION 4.8 (Retail / Lost Academy Adapter)',
  isPrimaryCompatibilityBase: false,
  aliases: ['aion48lostacademy', 'aion-4.8', '4.8', 'lostacademy'],
  assetFormats: {
    cgfMagic: 'NCAion',
    cgfVersion: 0x0744,
    mtlVersion: 0x0746,
    cafVersion: 0x0829,
    binaryXmlMagic: 0x80,
    worldScaleMetersPerUnit: 0.01
  },
  uiDialect: {
    loginXml: 'ui_login.xml',
    preloadSkinXmls: ['v3_lobby.xml', 'login.xml'],
    creditsHtml: ['credit.html']
  },
  protocolDialect: {
    family: 'retail-4.8',
    revision: 185,
    loginRsaTag: 'WEBP',
    defaultLoginPort: 2106,
    defaultGamePort: 7777,
    capabilitiesKey: 'aion48'
  },
  capabilities: getCapabilitiesForVersion('aion48')
});

registerEngineProfile({
  id: 'aion-generic',
  family: 'generic',
  label: 'AION Generic Adaptive Runtime',
  isPrimaryCompatibilityBase: false,
  aliases: ['genericaion', 'generic', 'unknown'],
  assetFormats: {
    cgfMagic: 'NCAion',
    cgfVersion: 0x0750,
    mtlVersion: 0x0747,
    cafVersion: 0x0829,
    binaryXmlMagic: 0x80,
    worldScaleMetersPerUnit: 0.01
  },
  uiDialect: {
    loginXml: 'ui_login.xml',
    preloadSkinXmls: ['v4_lobby.xml', 'v3_lobby.xml', 'login.xml', 'ver5.xml'],
    creditsHtml: ['credit.html', 'credit_ver_5_0.html']
  },
  protocolDialect: {
    family: 'adaptive',
    revision: 192,
    loginRsaTag: 'WEBP',
    defaultLoginPort: 2106,
    defaultGamePort: 7777,
    capabilitiesKey: 'classic'
  },
  capabilities: getCapabilitiesForVersion('classic')
});

export function getEngineProfile(id) {
  if (!id) return null;
  const key = String(id).trim().toLowerCase();
  if (PROFILE_STORE.has(key)) return PROFILE_STORE.get(key);
  for (const prof of PROFILE_STORE.values()) {
    if (prof.aliases.includes(key)) return prof;
  }
  return null;
}

export function resolveEngineProfile(hint = null) {
  if (typeof hint === 'string') {
    return getEngineProfile(hint) || PROFILE_STORE.get('aion-generic');
  }
  if (hint && typeof hint === 'object') {
    const candidates = [
      hint.engineProfileId,
      hint.id,
      hint.version,
      hint.shortName,
      hint.family
    ];
    for (const c of candidates) {
      const matched = getEngineProfile(c);
      if (matched) return matched;
    }
  }
  return PROFILE_STORE.get('aion-classic-5.0');
}

export function listEngineProfiles() {
  return Array.from(PROFILE_STORE.values());
}

export default {
  registerEngineProfile,
  getEngineProfile,
  resolveEngineProfile,
  listEngineProfiles
};
