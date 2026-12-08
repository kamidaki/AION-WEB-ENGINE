// backend/vfs/PakDirectoryScanner.js
// Safe read-only client PAK/loose file traversal, ZIP/CryPak Central Directory scanner, and cutscene resolver.

import fs from 'node:fs';
import path from 'node:path';
import { computePakMountMeta } from './ClientConfigParsers.js';

export const IGNORED_VFS_DIRS = new Set(['bin32', 'bin64', 'locales', 'cef', '$patch$', '__pycache__', '.git', 'screenshot', 'screenshots']);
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
export const FORBIDDEN_LOOSE_EXTS = new Set(['.exe', '.dll', '.pdb', '.sys', '.bin', '.asi', '.flt', '.com', '.msi', '.env', '.key', '.pem', '.pfx', '.p12']);

export function isAllowedPakRel(relPosixLower) {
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

export function isAllowedLooseRel(relPosixLower) {
  if (!relPosixLower || relPosixLower.includes('..') || relPosixLower.includes('\0') || /^[a-z]:/i.test(relPosixLower)) {
    return false;
  }
  const parts = relPosixLower.split('/');
  for (let i = 0; i < parts.length - 1; i++) {
    const seg = parts[i];
    if (!seg || IGNORED_VFS_DIRS.has(seg) || (seg.startsWith('.') && seg !== '.aion_cache')) return false;
  }
  const base = parts[parts.length - 1];
  if (!base || base.startsWith('.env')) return false;
  const ext = path.posix.extname(relPosixLower);
  if (ext && FORBIDDEN_LOOSE_EXTS.has(ext)) return false;
  return true;
}

export function scanPakFiles(resolvedRoot, activeLang) {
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
  return items;
}

export function scanLooseFiles(resolvedRoot, subDirPrefix = '') {
  const cleanPrefix = String(subDirPrefix || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (cleanPrefix && !isAllowedLooseRel(cleanPrefix.toLowerCase())) return [];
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
      if (!isAllowedLooseRel(key)) continue;
      try {
        const st = fs.statSync(abs);
        files.push({ key, filename: ent.name, relPath: relPosix, sizeBytes: st.size });
      } catch {}
    }
  };
  walk(startDir, 0);
  files.sort((a, b) => a.key.localeCompare(b.key));
  return files;
}

export function readPakCdEntries(pakItem, cacheMap) {
  let cached = cacheMap.get(pakItem.absPath);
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
    cacheMap.set(pakItem.absPath, cached);
  } catch {
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
    }
  }
  return cached;
}

export function resolveSafeVideoFile(resolvedRoot, activeLang, rawRelPath) {
  const cleanRaw = String(rawRelPath || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleanRaw || cleanRaw.includes('..') || cleanRaw.includes('\0') || /^[a-z]:/i.test(cleanRaw)) {
    return null;
  }
  if (!/\.(bik|mp4|webm)$/i.test(cleanRaw)) {
    return null;
  }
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
    if (tried.has(lower) || !isAllowedLooseRel(lower)) continue;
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
