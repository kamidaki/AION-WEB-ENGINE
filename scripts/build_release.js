import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execSync } from 'child_process';

const ROOT_DIR = process.cwd();
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf-8'));
const VERSION = pkg.version;
const TAG = `webport-v${VERSION}`;

if (!fs.existsSync(DIST_DIR)) {
  fs.mkdirSync(DIST_DIR, { recursive: true });
}

console.log(`[RELEASE BUILDER] Compiling C++ native bridge (aion_bridge.exe) for v${VERSION}...`);
const buildCppBat = path.join(ROOT_DIR, 'scripts', 'build_cpp_bridge.bat');
if (fs.existsSync(buildCppBat)) {
  execSync(`cmd.exe /c "${buildCppBat}"`, { stdio: 'inherit' });
}

console.log(`[RELEASE BUILDER] Compiling Rust launcher binary (aion_web_port) for v${VERSION}...`);
execSync('cargo build --release --manifest-path launcher/Cargo.toml', { stdio: 'inherit' });

const bridgeBin = path.join(ROOT_DIR, 'server', 'native', 'aion_bridge.exe');
const launcherBin = path.join(ROOT_DIR, 'launcher', 'target', 'release', 'aion_web_port.exe');

// Copy binaries to canonical repository locations
fs.copyFileSync(bridgeBin, path.join(DIST_DIR, 'aion_bridge.exe'));
fs.copyFileSync(bridgeBin, path.join(ROOT_DIR, 'aion_bridge.exe')); // temporary for zip root

fs.copyFileSync(launcherBin, path.join(ROOT_DIR, 'Aion Web Port.exe'));
fs.copyFileSync(launcherBin, path.join(DIST_DIR, 'Aion Web Port.exe'));
fs.copyFileSync(launcherBin, path.join(DIST_DIR, 'Aion.Web.Port.exe'));

const zipName = `AION-WEB-ENGINE-v${VERSION}-windows-x64.zip`;
const zipPath = path.join(DIST_DIR, zipName);
if (fs.existsSync(zipPath)) {
  fs.unlinkSync(zipPath);
}

console.log('[RELEASE BUILDER] Creating distribution zip archive...');
// Use system tar which supports zip format
execSync(`tar -a -c -f "${zipPath}" "Aion Web Port.exe" aion_bridge.exe .env.example LICENSE package.json README.md docs public server`, { stdio: 'inherit' });

// Remove temporary aion_bridge.exe from root
if (fs.existsSync(path.join(ROOT_DIR, 'aion_bridge.exe'))) {
  fs.unlinkSync(path.join(ROOT_DIR, 'aion_bridge.exe'));
}

function sha256File(filePath) {
  const data = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(data).digest('hex');
}

const launcherHash = sha256File(path.join(DIST_DIR, 'Aion Web Port.exe'));
const bridgeHash = sha256File(path.join(DIST_DIR, 'aion_bridge.exe'));
const zipHash = sha256File(zipPath);

console.log('[RELEASE BUILDER] Hashes computed:');
console.log('  Aion Web Port.exe:', launcherHash);
console.log('  aion_bridge.exe:  ', bridgeHash);
console.log('  zip:              ', zipHash);

// Update release_manifest.json
const manifest = {
  version: VERSION,
  tag: TAG,
  releaseDate: new Date().toISOString(),
  channel: 'stable',
  minUpdaterVersion: '1.0.0',
  files: {
    'Aion Web Port.exe': launcherHash,
    'Aion.Web.Port.exe': launcherHash,
    'aion_bridge.exe': bridgeHash,
    [zipName]: zipHash
  },
  compatibility: {
    minNodeVersion: '18.0.0',
    targetClient: 'Aion Classic 5.0 / Aion 4.8 (Lost Academy)'
  }
};

fs.writeFileSync(path.join(ROOT_DIR, 'release_manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
fs.writeFileSync(path.join(DIST_DIR, 'release_manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

// Write SHA256SUMS
const shaSums = [
  `${launcherHash} *Aion Web Port.exe`,
  `${launcherHash} *Aion.Web.Port.exe`,
  `${bridgeHash} *aion_bridge.exe`,
  `${zipHash} *${zipName}`,
  ''
].join('\n');

fs.writeFileSync(path.join(DIST_DIR, 'SHA256SUMS'), shaSums);

console.log(`[RELEASE BUILDER] Successfully built v${VERSION} distribution package!`);
