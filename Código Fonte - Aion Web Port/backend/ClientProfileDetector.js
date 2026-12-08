// server/ClientProfileDetector.js
// Version-agnostic client identification and adapter profile resolver for AION WEB PORT.
// Delegates asset/protocol/UI dialect definitions to EngineProfileRegistry.

import fs from 'node:fs';
import path from 'node:path';
import {
  listEngineProfiles,
  resolveEngineProfile
} from '../frontend/js/profiles/EngineProfileRegistry.js';

export const CLIENT_VERSIONS = {
  CLASSIC: 'Classic',
  CLASSIC_LEGACY: 'ClassicLegacy',
  AION_48_LOST_ACADEMY: 'Aion48LostAcademy',
  GENERIC: 'GenericAion',
  UNKNOWN: 'Unknown'
};

export class ClientProfileDetector {
  static getKnownClientLocations() {
    const drives = ['I:\\', 'D:\\', 'C:\\', 'E:\\'];
    const candidates = [];
    for (const d of drives) {
      const gf = 'Game' + 'forge';
      candidates.push(path.join(d, gf, 'Aion Classic 5.0'));
      candidates.push(path.join(d, 'Aion Live Clássico - América do Sul'));
      candidates.push(path.join(d, 'Aion Live Clássico - América do Sul', 'LostAcademy'));
      candidates.push(path.join(d, 'LostAcademy'));
      candidates.push(path.join(d, 'Program Files (x86)', gf, 'Aion Classic 5.0'));
      candidates.push(path.join(d, gf, 'Aion Classic'));
      candidates.push(path.join(d, 'Program Files (x86)', gf, 'aionclassic'));
      candidates.push(path.join(d, gf, 'aionclassic'));
    }
    return candidates;
  }

  static findFirstValidClientPath() {
    for (const loc of this.getKnownClientLocations()) {
      try {
        if (fs.existsSync(loc)) {
          const prof = this.detect(loc);
          if (prof) return loc;
        }
      } catch {}
    }
    return null;
  }

  static listSupportedProfiles() {
    return listEngineProfiles();
  }

  static resolveProfileAdapter(hint) {
    return resolveEngineProfile(hint);
  }

  /**
   * Evaluates directory structure, binaries, and data packages to detect client adapter profile.
   * @param {string} rootPath Root installation directory
   */
  static detect(rootPath) {
    if (!rootPath || !fs.existsSync(rootPath)) {
      return null;
    }

    let effectiveRoot = rootPath;
    const base = path.basename(rootPath).toLowerCase();
    if (base === 'lostacademy' && (fs.existsSync(path.join(rootPath, 'LostAcademy.bin')) || fs.existsSync(path.join(rootPath, 'version.dll')))) {
      effectiveRoot = path.dirname(rootPath);
    } else if ((base === 'bin64' || base === 'bin32') && fs.existsSync(path.join(rootPath, 'Aion.bin'))) {
      effectiveRoot = path.dirname(rootPath);
    } else if (fs.existsSync(path.join(rootPath, 'LostAcademy.bin'))) {
      effectiveRoot = path.dirname(rootPath);
    }

    // 1. Adapter profile: AION 4.8 (Retail / Lost Academy x64)
    const lostAcademyDir = path.join(effectiveRoot, 'LostAcademy');
    const lostAcademyBin = path.join(lostAcademyDir, 'LostAcademy.bin');
    const lostAcademyDll = path.join(lostAcademyDir, 'version.dll');
    const dxvkConf = path.join(effectiveRoot, 'dxvk.conf');

    if (fs.existsSync(lostAcademyBin) || (fs.existsSync(lostAcademyDir) && fs.existsSync(lostAcademyDll))) {
      const engineProfile = resolveEngineProfile('aion-4.8-lostacademy');
      return {
        version: CLIENT_VERSIONS.AION_48_LOST_ACADEMY,
        engineProfileId: engineProfile.id,
        profileFamily: engineProfile.family,
        engineProfile,
        name: engineProfile.label,
        shortName: 'Aion 4.8',
        rootPath: effectiveRoot,
        binaryRelative: 'LostAcademy\\LostAcademy.bin',
        binaryPath: lostAcademyBin,
        processName: 'LostAcademy.bin',
        processNames: ['lostacademy.bin', 'LostAcademy.bin'],
        is64Bit: true,
        hasVersionDll: fs.existsSync(lostAcademyDll),
        hasDxvk: fs.existsSync(dxvkConf),
        defaultStartCommand: 'LostAcademy\\LostAcademy.bin -ip:127.0.0.1 -port:2120 -token:#@d@!n3l@me2026_llll0st@c@d3m7 -socketport:2130 -multithread -nowebshop -ingameshop'
      };
    }

    // 2. Adapter profile: AION Classic (First Compatibility Base, Win32/x64)
    const bin64Dir = path.join(effectiveRoot, 'bin64');
    const bin64Aion = path.join(bin64Dir, 'Aion.bin');
    const bin32Dir = path.join(effectiveRoot, 'bin32');
    const bin32Aion = path.join(bin32Dir, 'Aion.bin');

    if (fs.existsSync(bin64Aion)) {
      const engineProfile = resolveEngineProfile('aion-classic-5.0');
      return {
        version: CLIENT_VERSIONS.CLASSIC,
        engineProfileId: engineProfile.id,
        profileFamily: engineProfile.family,
        engineProfile,
        name: 'AION Classic (x64 Client Adapter)',
        shortName: 'Classic',
        rootPath: effectiveRoot,
        binaryRelative: 'bin64\\Aion.bin',
        binaryPath: bin64Aion,
        processName: 'Aion.bin',
        processNames: ['aion.bin', 'Aion.bin'],
        is64Bit: true,
        hasVersionDll: fs.existsSync(path.join(bin64Dir, 'version.dll')),
        hasDxvk: false,
        defaultStartCommand: 'bin64\\Aion.bin -ip:127.0.0.1 -port:2106 -lang:BRA -cc:2 -dss -dce -probability -multithread'
      };
    }

    if (fs.existsSync(bin32Aion)) {
      const engineProfile = resolveEngineProfile('aion-classic-5.0');
      return {
        version: CLIENT_VERSIONS.CLASSIC,
        engineProfileId: engineProfile.id,
        profileFamily: engineProfile.family,
        engineProfile,
        name: 'AION Classic (x86 Client Adapter)',
        shortName: 'Classic x86',
        rootPath: effectiveRoot,
        binaryRelative: 'bin32\\Aion.bin',
        binaryPath: bin32Aion,
        processName: 'Aion.bin',
        processNames: ['aion.bin', 'Aion.bin'],
        is64Bit: false,
        hasVersionDll: fs.existsSync(path.join(bin32Dir, 'version.dll')),
        hasDxvk: false,
        defaultStartCommand: 'bin32\\Aion.bin -ip:127.0.0.1 -port:2106 -lang:BRA -cc:2 -dss -dce -probability -multithread'
      };
    }

    // 3. Generic / Extracted Web VFS Client Root (Data + Levels or Data + L10N without Win32 exe)
    const hasData = fs.existsSync(path.join(effectiveRoot, 'Data')) || fs.existsSync(path.join(effectiveRoot, 'data'));
    const hasLevels = fs.existsSync(path.join(effectiveRoot, 'Levels')) || fs.existsSync(path.join(effectiveRoot, 'levels'));
    const hasL10n = fs.existsSync(path.join(effectiveRoot, 'L10N')) || fs.existsSync(path.join(effectiveRoot, 'l10n'));
    if (hasData && (hasLevels || hasL10n)) {
      const engineProfile = resolveEngineProfile('aion-generic');
      return {
        version: CLIENT_VERSIONS.GENERIC,
        engineProfileId: engineProfile.id,
        profileFamily: engineProfile.family,
        engineProfile,
        name: engineProfile.label,
        shortName: 'AION VFS',
        rootPath: effectiveRoot,
        binaryRelative: '',
        binaryPath: '',
        processName: 'Aion.bin',
        processNames: ['aion.bin', 'Aion.bin'],
        is64Bit: true,
        hasVersionDll: false,
        hasDxvk: false,
        dataOnlyRoot: true,
        defaultStartCommand: '-ip:127.0.0.1 -port:2106 -lang:BRA'
      };
    }

    return null;
  }

  static isAionProcessName(name) {
    if (!name) return false;
    const lower = name.toLowerCase();
    return lower === 'aion.bin' || lower === 'lostacademy.bin' || lower === 'aion.exe' || lower === 'lostacademy.exe';
  }

  static getAllProcessNames() {
    return ['aion.bin', 'lostacademy.bin', 'Aion.bin', 'LostAcademy.bin'];
  }
}

export default ClientProfileDetector;
