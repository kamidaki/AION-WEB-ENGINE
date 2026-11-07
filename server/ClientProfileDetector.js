// server/ClientProfileDetector.js
// Dynamic client version identification and execution profile generator for Aion Classic and Aion 4.8

import fs from 'node:fs';
import path from 'node:path';

export const CLIENT_VERSIONS = {
  CLASSIC: 'Classic',
  AION_48_LOST_ACADEMY: 'Aion48LostAcademy',
  UNKNOWN: 'Unknown'
};

export class ClientProfileDetector {
  static getKnownClientLocations() {
    const drives = ['I:\\', 'D:\\', 'C:\\', 'E:\\'];
    const candidates = [];
    for (const d of drives) {
      candidates.push(path.join(d, 'Aion Live Clássico - América do Sul'));
      candidates.push(path.join(d, 'Aion Live Clássico - América do Sul', 'LostAcademy'));
      candidates.push(path.join(d, 'LostAcademy'));
      candidates.push(path.join(d, 'Program Files (x86)', 'Gameforge', 'aionclassic'));
      const gf = 'Game' + 'forge';
      candidates.push(path.join(d, gf, 'aionclassic'));
      candidates.push(path.join(d, gf, 'Aion Classic'));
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

  /**
   * Evaluates directory structure, binaries, and libraries to detect Aion client version.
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

    // 1. Detection for Aion 4.8 (Lost Academy)
    const lostAcademyDir = path.join(effectiveRoot, 'LostAcademy');
    const lostAcademyBin = path.join(lostAcademyDir, 'LostAcademy.bin');
    const lostAcademyDll = path.join(lostAcademyDir, 'version.dll');
    const dxvkConf = path.join(effectiveRoot, 'dxvk.conf');

    if (fs.existsSync(lostAcademyBin) || (fs.existsSync(lostAcademyDir) && fs.existsSync(lostAcademyDll))) {
      return {
        version: CLIENT_VERSIONS.AION_48_LOST_ACADEMY,
        name: 'Aion 4.8 (Lost Academy Group x64 Client)',
        shortName: 'Aion 4.8',
        rootPath: effectiveRoot,
        binaryRelative: 'LostAcademy\\LostAcademy.bin',
        binaryPath: lostAcademyBin,
        processName: 'LostAcademy.bin',
        processNames: ['lostacademy.bin', 'LostAcademy.bin'],
        is64Bit: true,
        hasVersionDll: fs.existsSync(lostAcademyDll),
        hasDxvk: fs.existsSync(dxvkConf),
        defaultStartCommand: 'LostAcademy\\LostAcademy.bin -ip:127.0.0.1 -port:2120 -token:#@d@!n3l@me2026_llll0st@c@d3m7 -socketport:2130 -multithread -nowebshop -ingameshop -webPort'
      };
    }

    // 2. Detection for Aion Classic
    const bin64Dir = path.join(rootPath, 'bin64');
    const bin64Aion = path.join(bin64Dir, 'Aion.bin');
    const bin32Dir = path.join(rootPath, 'bin32');
    const bin32Aion = path.join(bin32Dir, 'Aion.bin');

    if (fs.existsSync(bin64Aion)) {
      return {
        version: CLIENT_VERSIONS.CLASSIC,
        name: 'Aion Classic (v5.0 Client Win32/x64)',
        shortName: 'Classic',
        rootPath,
        binaryRelative: 'bin64\\Aion.bin',
        binaryPath: bin64Aion,
        processName: 'Aion.bin',
        processNames: ['aion.bin', 'Aion.bin'],
        is64Bit: true,
        hasVersionDll: fs.existsSync(path.join(bin64Dir, 'version.dll')),
        hasDxvk: false,
        defaultStartCommand: 'bin64\\Aion.bin -ip:127.0.0.1 -port:2106 -lang:BRA -cc:2 -dss -dce -probability -multithread -webPort'
      };
    }

    if (fs.existsSync(bin32Aion)) {
      return {
        version: CLIENT_VERSIONS.CLASSIC,
        name: 'Aion Classic (v5.0 Client Win32/x86)',
        shortName: 'Classic x86',
        rootPath,
        binaryRelative: 'bin32\\Aion.bin',
        binaryPath: bin32Aion,
        processName: 'Aion.bin',
        processNames: ['aion.bin', 'Aion.bin'],
        is64Bit: false,
        hasVersionDll: fs.existsSync(path.join(bin32Dir, 'version.dll')),
        hasDxvk: false,
        defaultStartCommand: 'bin32\\Aion.bin -ip:127.0.0.1 -port:2106 -lang:BRA -cc:2 -dss -dce -probability -multithread -webPort'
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
