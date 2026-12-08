#!/usr/bin/env node
// Documentos-Ferramentas-Utilidades/ferramentas/mobile-l10n/build_l10n_mob.mjs
// Reproducible builder for dedicated L10N/MOB (Mobile UI Data.pak + ui_mobile.pak).
// Clones L10N/BRA (or active client base L10N when BRA is absent) into L10N/MOB
// WITHOUT EVER modifying source L10N/BRA or L10N/ENG (verified via SHA-256 before & after).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(1024 * 1024);
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(bytesRead === buf.length ? buf : buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

// CRC-32 table for valid standard ZIP/CryPak archive generation
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

export function createCryPakZipBuffer(entries) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const ent of entries) {
    const nameBuf = Buffer.from(String(ent.name).replace(/\\/g, '/'), 'utf8');
    const rawBuf = Buffer.isBuffer(ent.data) ? ent.data : Buffer.from(String(ent.data), 'utf8');
    const compBuf = zlib.deflateRawSync(rawBuf, { level: 6 });
    const useDeflate = compBuf.length < rawBuf.length;
    const payload = useDeflate ? compBuf : rawBuf;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(rawBuf);

    const lh = Buffer.alloc(30 + nameBuf.length);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt16LE(0, 10);
    lh.writeUInt16LE(0, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(payload.length, 18);
    lh.writeUInt32LE(rawBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    nameBuf.copy(lh, 30);

    localParts.push(lh, payload);

    const ch = Buffer.alloc(46 + nameBuf.length);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 8);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt16LE(0, 12);
    ch.writeUInt16LE(0, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(payload.length, 20);
    ch.writeUInt32LE(rawBuf.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30);
    ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34);
    ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE(0, 38);
    ch.writeUInt32LE(offset, 42);
    nameBuf.copy(ch, 46);

    cdParts.push(ch);
    offset += lh.length + payload.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function buildMobileUiXmlEntries() {
  const hudProfileXml = `<?xml version="1.0" encoding="utf-8"?>
<MobileHudProfile version="5.0" orientation="landscape" reference="aion-classic-asian-mobile">
  <Viewport centerClearRatio="0.78" safeAreaInsets="true" minTouchTargetPx="44" />
  <Zone id="top_left" anchor="top-left">
    <UnitFrame emblemStyle="hex-class" portraitDiameter="50" showLevelBadge="true" barWidth="148" barHeight="11" maxBuffs="6" />
    <QuestTracker collapsible="true" defaultCollapsed="false" maxLines="3" opacity="0.72" />
  </Zone>
  <Zone id="top_center" anchor="top-center">
    <TargetFrame width="216" showDistance="true" showTargetOfTarget="true" showDismissButton="true" />
  </Zone>
  <Zone id="top_right" anchor="top-right">
    <UtilityBar collapsible="true" iconStyle="silver-glass" minHitPx="40" icons="bag,map,quests,skills,profile,menu" />
    <MiniMap shape="circle" diameter="108" showCoords="true" showZoneName="true" showFlightRing="true" />
  </Zone>
  <Zone id="bottom_left" anchor="bottom-left">
    <VirtualJoystick dynamicAnchor="true" diameter="114" deadzone="0.10" maxRadius="40" />
  </Zone>
  <Zone id="bottom_center" anchor="bottom-center">
    <CastBar aboveChat="true" width="230" />
    <CompactChat maxLines="3" translucent="true" tapToExpand="true" />
    <ExpBar flushBottom="true" height="4" showBadge="true" />
  </Zone>
  <Zone id="bottom_right" anchor="bottom-right">
    <PrimaryAttack diameter="68" slot="0" />
    <SkillArc slots="5" arcRadius="116" startDeg="168" endDeg="272" buttonDiameter="46" longPressMs="300" secondaryBarOffset="1" chainRowAbove="true" maxChainSlots="5" />
    <ActionControls pageSwitch="true" jump="true" flight="true" potion="true" targetLock="true" interact="true" minHitPx="44" />
  </Zone>
</MobileHudProfile>
`;

  const dialogRulesXml = `<?xml version="1.0" encoding="utf-8"?>
<MobileDialogRules version="5.0">
  <CinematicBottom dialogs="dlg_dialog,npcHtmlDialog">
    <Layout mode="cinematic-bottom" dividerGlow="#63ddff" actionMinHeightPx="44" closeButtonPx="44" />
  </CinematicBottom>
  <MenuDrawer dialogs="system_menu_dialog,mobileMenuDrawer">
    <Layout mode="right-drawer-grid" columns="3" tileMinPx="64" />
  </MenuDrawer>
  <TouchSheet dialogs="inventory_dialog,v3_player_info_dialog,skill_dialog,quest_dialog,v3_map_dialog,shop_dialog,warehouse_dialog,trade_dialog,mail_dialog,party_dialog,friend_dialog,global_option_dialog,loot_dialog">
    <Layout mode="fullscreen-sheet" singleWindowFocus="true" maxWidthPct="94" maxHeightPct="88" closeButtonPx="44" />
  </TouchSheet>
  <DesktopParity preserveSourceL10n="BRA" neverMutateSource="true" />
</MobileDialogRules>
`;

  const touchRulesXml = `<?xml version="1.0" encoding="utf-8"?>
<MobileTouchRules version="5.0">
  <Gestures longPressMs="300" slideCancelPx="26" doubleTapMs="260" pinchZoom="true" cameraOrbitSensitivity="0.28" />
  <Targets minHitTargetPx="44" safeAreaAware="true" hapticFeedback="true" />
</MobileTouchRules>
`;

  return [
    { name: 'ui/mobile/mobile_hud_profile.xml', data: hudProfileXml },
    { name: 'ui/mobile/mobile_dialog_rules.xml', data: dialogRulesXml },
    { name: 'ui/mobile/touch_rules.xml', data: touchRulesXml }
  ];
}

function copyOrLinkFile(src, dst, useHardlink = true) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  if (fs.existsSync(dst)) {
    fs.unlinkSync(dst);
  }
  if (useHardlink) {
    try {
      fs.linkSync(src, dst);
      return 'hardlink';
    } catch {
      // Cross-volume or permissions fallback to copy
    }
  }
  fs.copyFileSync(src, dst);
  return 'copy';
}

function copyDirectoryTree(srcDir, dstDir, useHardlink = true) {
  if (!fs.existsSync(srcDir)) return 0;
  let count = 0;
  const walk = (curSrc, curDst) => {
    fs.mkdirSync(curDst, { recursive: true });
    for (const ent of fs.readdirSync(curSrc, { withFileTypes: true })) {
      const s = path.join(curSrc, ent.name);
      const d = path.join(curDst, ent.name);
      if (ent.isDirectory()) {
        walk(s, d);
      } else if (ent.isFile()) {
        copyOrLinkFile(s, d, useHardlink);
        count++;
      }
    }
  };
  walk(srcDir, dstDir);
  return count;
}

export function buildL10nMob({
  clientRoot,
  preferredSourceLang = 'BRA',
  useHardlink = false
} = {}) {
  if (!clientRoot || !fs.existsSync(clientRoot)) {
    throw new Error(`Client root directory not found: ${clientRoot}`);
  }
  const resolvedRoot = path.resolve(clientRoot);
  const l10nRoot = path.join(resolvedRoot, 'L10N');
  if (!fs.existsSync(l10nRoot)) {
    throw new Error(`L10N directory not found under: ${resolvedRoot}`);
  }

  const dirs = fs.readdirSync(l10nRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

  const findLangDir = (code) => dirs.find((d) => d.toUpperCase() === String(code || '').toUpperCase()) || null;
  const sourceLangDirName =
    findLangDir(preferredSourceLang) ||
    findLangDir('BRA') ||
    findLangDir('ENG') ||
    dirs.find((d) => d.toUpperCase() !== 'MOB') ||
    null;

  if (!sourceLangDirName) {
    throw new Error(`No source L10N language directory found under ${l10nRoot}`);
  }
  if (sourceLangDirName.toUpperCase() === 'MOB') {
    throw new Error('Refusing to use MOB as its own source language.');
  }

  const sourceDir = path.join(l10nRoot, sourceLangDirName);
  const mobDir = path.join(l10nRoot, 'MOB');

  // Locate source Data.pak (case-insensitive)
  const findCaseInsensitive = (dir, targetLower) => {
    if (!fs.existsSync(dir)) return null;
    const hit = fs.readdirSync(dir).find((n) => n.toLowerCase() === targetLower);
    return hit ? path.join(dir, hit) : null;
  };
  const srcDataDir = findCaseInsensitive(sourceDir, 'data');
  const srcDataPak = srcDataDir ? findCaseInsensitive(srcDataDir, 'data.pak') : null;
  if (!srcDataPak || !fs.existsSync(srcDataPak)) {
    throw new Error(`Source Data.pak not found under ${sourceDir}`);
  }

  // Record source Data.pak SHA-256 BEFORE build (immutability proof)
  const sourceShaBefore = sha256File(srcDataPak);

  fs.mkdirSync(path.join(mobDir, 'Data'), { recursive: true });
  fs.mkdirSync(path.join(mobDir, 'Textures'), { recursive: true });

  // 1. Clone base Data.pak intact into L10N/MOB/Data/Data.pak (never touching source)
  const mobDataPak = path.join(mobDir, 'Data', 'Data.pak');
  const dataCopyMode = copyOrLinkFile(srcDataPak, mobDataPak, useHardlink);

  // 2. Clone Textures.pak if present
  const srcTexDir = findCaseInsensitive(sourceDir, 'textures');
  const srcTexPak = srcTexDir ? findCaseInsensitive(srcTexDir, 'textures.pak') : null;
  let texCopyMode = 'none';
  if (srcTexPak && fs.existsSync(srcTexPak)) {
    texCopyMode = copyOrLinkFile(srcTexPak, path.join(mobDir, 'Textures', 'Textures.pak'), useHardlink);
  }

  // 3. Clone root <LANG>.pak -> MOB.pak if present
  const srcLangPak = findCaseInsensitive(sourceDir, `${sourceLangDirName.toLowerCase()}.pak`);
  if (srcLangPak && fs.existsSync(srcLangPak)) {
    copyOrLinkFile(srcLangPak, path.join(mobDir, 'MOB.pak'), useHardlink);
  }

  // 4. Clone loose Data/Strings if present
  const srcStringsDir = srcDataDir ? findCaseInsensitive(srcDataDir, 'strings') : null;
  const copiedStrings = srcStringsDir ? copyDirectoryTree(srcStringsDir, path.join(mobDir, 'Data', 'Strings'), useHardlink) : 0;

  // 5. Generate dedicated L10N/MOB/Data/ui_mobile.pak (priority=70 override in ClientVfsService)
  const mobileXmlEntries = buildMobileUiXmlEntries();
  const uiMobilePakBuf = createCryPakZipBuffer(mobileXmlEntries);
  const uiMobilePakPath = path.join(mobDir, 'Data', 'ui_mobile.pak');
  fs.writeFileSync(uiMobilePakPath, uiMobilePakBuf);

  // 6. Verify source Data.pak SHA-256 AFTER build (must be byte-for-byte identical)
  const sourceShaAfter = sha256File(srcDataPak);
  if (sourceShaBefore !== sourceShaAfter) {
    throw new Error(`CRITICAL: Source L10N/${sourceLangDirName}/Data/Data.pak hash changed!`);
  }

  const manifest = {
    schema: 'aion-l10n-mob-v1',
    builtAt: new Date().toISOString(),
    clientRoot: resolvedRoot,
    sourceLanguage: sourceLangDirName.toUpperCase(),
    sourceDataPakSha256: sourceShaAfter,
    sourceIntegrityVerified: sourceShaBefore === sourceShaAfter,
    dataCopyMode,
    texCopyMode,
    copiedStringsCount: copiedStrings,
    uiMobilePakBytes: uiMobilePakBuf.length,
    uiMobileEntries: mobileXmlEntries.map((e) => e.name)
  };
  fs.writeFileSync(path.join(mobDir, 'mob_manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

  return manifest;
}

const isCli = Boolean(process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url)));
if (isCli) {
  const args = process.argv.slice(2);
  let clientRoot = process.env.AION_CLIENT_PATH || 'D:\\GameForge\\Aion Classic 5.0';
  let preferredSourceLang = 'BRA';
  let useHardlink = true;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--client' && args[i + 1]) clientRoot = args[++i];
    else if (args[i] === '--source-lang' && args[i + 1]) preferredSourceLang = args[++i];
    else if (args[i] === '--copy') useHardlink = false;
  }
  const result = buildL10nMob({ clientRoot, preferredSourceLang, useHardlink });
  console.log(JSON.stringify(result, null, 2));
}
