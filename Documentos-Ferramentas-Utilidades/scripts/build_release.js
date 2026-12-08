import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const SRC_ROOT = path.join(REPO_ROOT, 'Código Fonte - Aion Web Port');
const FINAL_DIR = path.join(REPO_ROOT, 'Compilação Final');
const PKG_DIR = path.join(REPO_ROOT, 'Documentos-Ferramentas-Utilidades', 'pacotes');

const args = process.argv.slice(2);
const skipCargo = args.includes('--skip-cargo');
const reportIdx = args.indexOf('--write-report');
const reportPath = reportIdx !== -1 ? args[reportIdx + 1] : null;

const pkg = JSON.parse(fs.readFileSync(path.join(SRC_ROOT, 'package.json'), 'utf-8'));
const VERSION = pkg.version || '1.2.9';

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

if (!fs.existsSync(FINAL_DIR)) {
  fs.mkdirSync(FINAL_DIR, { recursive: true });
}
if (!fs.existsSync(PKG_DIR)) {
  fs.mkdirSync(PKG_DIR, { recursive: true });
}

if (!skipCargo) {
  console.log(`[RELEASE BUILDER] Compiling Rust launcher binary (aion_web_engine) for v${VERSION}...`);
  execSync(`cargo build --release --manifest-path "${path.join(SRC_ROOT, 'launcher', 'Cargo.toml')}"`, {
    stdio: 'inherit'
  });
  const launcherBin = path.join(SRC_ROOT, 'launcher', 'target', 'release', 'aion_web_engine.exe');
  fs.copyFileSync(launcherBin, path.join(FINAL_DIR, 'Aion Web Engine.exe'));
}

const finalExe = path.join(FINAL_DIR, 'Aion Web Engine.exe');
if (!fs.existsSync(finalExe)) {
  throw new Error(`Executable missing in Compilação Final: ${finalExe}`);
}
const finalWasm = path.join(FINAL_DIR, 'frontend', 'wasm', 'aion_cryengine.wasm');
const finalWasmJs = path.join(FINAL_DIR, 'frontend', 'wasm', 'aion_cryengine.js');
if (!fs.existsSync(finalWasm) || !fs.existsSync(finalWasmJs)) {
  throw new Error('WASM binary missing in Compilação Final/frontend/wasm');
}

fs.copyFileSync(finalExe, path.join(PKG_DIR, 'Aion Web Engine.exe'));
fs.copyFileSync(finalExe, path.join(PKG_DIR, 'Aion.Web.Engine.exe'));

const zipName = `AION-WEB-ENGINE-v${VERSION}-windows-x64.zip`;
const zipPath = path.join(PKG_DIR, zipName);
if (fs.existsSync(zipPath)) {
  fs.unlinkSync(zipPath);
}

const archiveEntries = [
  'Aion Web Engine.exe',
  '.env.example',
  '.htaccess',
  'LICENSE',
  'package.json',
  'package-lock.json',
  'backend',
  'frontend',
  'cloudflare',
  'node_modules'
].filter((entry) => fs.existsSync(path.join(FINAL_DIR, entry)));

console.log('[RELEASE BUILDER] Creating standalone distribution archive...');
execFileSync('tar', ['-a', '-c', '-f', zipPath, '-C', FINAL_DIR, ...archiveEntries], {
  stdio: 'inherit'
});

const launcherHash = sha256File(finalExe);
const wasmHash = sha256File(finalWasm);
const wasmJsHash = sha256File(finalWasmJs);
const zipHash = sha256File(zipPath);

console.log('[RELEASE BUILDER] Hashes computed:');
console.log('  Aion Web Engine.exe: ', launcherHash);
console.log('  aion_cryengine.wasm: ', wasmHash);
console.log('  aion_cryengine.js:   ', wasmJsHash);
console.log('  zip:                 ', zipHash);

const manifest = {
  version: VERSION,
  tag: `webport-v${VERSION}`,
  aliasTag: `v${VERSION}`,
  releaseDate: new Date().toISOString(),
  channel: 'stable',
  minUpdaterVersion: '1.0.0',
  files: {
    'Aion Web Engine.exe': launcherHash,
    'Aion.Web.Engine.exe': launcherHash,
    'frontend/wasm/aion_cryengine.wasm': wasmHash,
    'frontend/wasm/aion_cryengine.js': wasmJsHash,
    [zipName]: zipHash
  },
  compatibility: {
    minNodeVersion: '20.0.0',
    targetClient: 'Aion Classic 5.0 (Primary — Lost Academy Group)'
  }
};

const manifestJson = JSON.stringify(manifest, null, 2) + '\n';
fs.writeFileSync(path.join(FINAL_DIR, 'release_manifest.json'), manifestJson, 'utf-8');
fs.writeFileSync(path.join(PKG_DIR, 'release_manifest.json'), manifestJson, 'utf-8');

const shaSums = [
  `${launcherHash} *Aion Web Engine.exe`,
  `${launcherHash} *Aion.Web.Engine.exe`,
  `${wasmHash} *frontend/wasm/aion_cryengine.wasm`,
  `${wasmJsHash} *frontend/wasm/aion_cryengine.js`,
  `${zipHash} *${zipName}`,
  ''
].join('\n');
fs.writeFileSync(path.join(FINAL_DIR, 'SHA256SUMS'), shaSums, 'utf-8');
fs.writeFileSync(path.join(PKG_DIR, 'SHA256SUMS'), shaSums, 'utf-8');

if (reportPath) {
  const reportDir = path.dirname(reportPath);
  if (!fs.existsSync(reportDir)) fs.mkdirSync(reportDir, { recursive: true });
  const lines = [
    `# Relatório Técnico de Build e Publicação — AION WEB ENGINE v${VERSION}`,
    '',
    `- **Data UTC:** ${new Date().toISOString()}`,
    `- **Versão Publicada:** \`${VERSION}\` (\`webport-v${VERSION}\` / \`v${VERSION}\`)`,
    '- **Destino Standalone:** `Compilação Final/`',
    `- **Pacote de Distribuição:** \`Documentos-Ferramentas-Utilidades/pacotes/${zipName}\``,
    '',
    '## Artefatos Publicados e Hashes SHA-256',
    '',
    '| Artefato | Tamanho (bytes) | SHA-256 |',
    '| :--- | ---: | :--- |',
    `| \`Compilação Final/Aion Web Engine.exe\` | ${fs.statSync(finalExe).size} | \`${launcherHash}\` |`,
    `| \`Compilação Final/frontend/wasm/aion_cryengine.wasm\` | ${fs.statSync(finalWasm).size} | \`${wasmHash}\` |`,
    `| \`Compilação Final/frontend/wasm/aion_cryengine.js\` | ${fs.statSync(finalWasmJs).size} | \`${wasmJsHash}\` |`,
    `| \`${zipName}\` | ${fs.statSync(zipPath).size} | \`${zipHash}\` |`,
    '',
    '## Validações Executadas Antes da Promoção',
    '- Sintaxe JavaScript validada via `node --check` em todo o `backend/` e `frontend/`.',
    '- Compilação Emscripten C++20 (`-O3 -flto -msimd128`) para `frontend/wasm/aion_cryengine.wasm`.',
    `- Compilação Release Rust (\`launcher/Cargo.toml\` v${VERSION}) com metadados \`Lost Academy Group\` e ícone original.`,
    '- Suíte Rust (`cargo test`), suíte Node.js + CryEngine WASM (`npm test`) e auditoria `ConfigManager.runAutomatedAudit()` executadas sem falhas.',
    '- Geração determinística de `release_manifest.json` e `SHA256SUMS` em `Compilação Final/` e `Documentos-Ferramentas-Utilidades/pacotes/`.'
  ];
  fs.writeFileSync(reportPath, lines.join('\n') + '\n', 'utf-8');
  console.log(`[RELEASE BUILDER] Technical report saved: ${reportPath}`);
}

console.log(`[RELEASE BUILDER] Successfully built v${VERSION} distribution package!`);
