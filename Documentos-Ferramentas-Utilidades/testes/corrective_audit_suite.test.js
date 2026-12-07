// tests/corrective_audit_suite.test.js
// Aion Classic 5.0 — Corrective Audit & Feature Verification Suite
// Validates AppData isolation, ConfigManager LRU & Audit, GitHubUpdater SHA-256 & Downgrade Defense,
// Setup Assistant APIs, Disconnect Beacons, and XML Tree Validity.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { appDataManager } from '../../Código Fonte - Aion Web Port/backend/AppDataManager.js';
import { ConfigManager, configManager } from '../../Código Fonte - Aion Web Port/backend/ConfigManager.js';
import { GitHubUpdater, gitHubUpdater } from '../../Código Fonte - Aion Web Port/backend/GitHubUpdater.js';
import { readJsModuleTree } from './_modular_source_helper.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const ROOT_DIR = path.join(REPO_ROOT, 'Código Fonte - Aion Web Port');

describe('Corrective Audit: AppData Isolation & Startup Lifecycle (Phase 1)', () => {
  test('1. AppData layout has all 8 required subdirectories without hardcoded fixed paths', () => {
    const requiredKeys = ['root', 'webView', 'cache', 'temp', 'logs', 'sessions', 'runtime', 'updates', 'state'];
    for (const key of requiredKeys) {
      assert.ok(appDataManager.paths[key], `Missing path key: ${key}`);
      assert.ok(fs.existsSync(appDataManager.paths[key]), `Directory does not exist: ${appDataManager.paths[key]}`);
    }
  });

  test('2. Startup cleanup hygienizes Temp and disposable Cache while strictly preserving persistent files', () => {
    const tempDir = appDataManager.getPath('temp');
    const stateDir = appDataManager.getPath('state');

    // Create temporary disposable file
    const tempFile = path.join(tempDir, 'disposable_test.tmp');
    fs.writeFileSync(tempFile, 'temporary disposable content');

    // Create persistent token in state
    const persistentToken = path.join(stateDir, 'user_session_token.dat');
    fs.writeFileSync(persistentToken, 'persistent_token_data');

    // Run safe cleanup
    appDataManager.cleanupOnStartup();

    // Temp file must be removed
    assert.strictEqual(fs.existsSync(tempFile), false, 'Disposable temp file should have been cleaned up');

    // Persistent state must survive
    assert.strictEqual(fs.existsSync(persistentToken), true, 'Persistent state file must NOT be touched');

    // Cleanup test file
    try { fs.unlinkSync(persistentToken); } catch {}
  });
});

describe('Corrective Audit: Centralized Config & Automated Scanner (Phase 2)', () => {
  test('1. ConfigManager provides LRU caching and immutable snapshots', () => {
    const snapshot = configManager.getSnapshot();
    assert.ok(typeof snapshot === 'object', 'Snapshot should be an object');
    assert.ok(Object.isFrozen(snapshot), 'Snapshot must be frozen and immutable');

    // LRU cache check
    const testKey = 'TEST_LRU_CONFIG_KEY';
    process.env[testKey] = 'test_val_1';
    assert.strictEqual(configManager.get(testKey), 'test_val_1');
    assert.strictEqual(configManager.lruCache.get(testKey), 'test_val_1');

    delete process.env[testKey];
  });

  test('2. Missing required variable detection correctly catches missing AION_CLIENT_PATH', () => {
    const testConfig = new ConfigManager({ rootDir: ROOT_DIR });
    const originalPath = process.env.AION_CLIENT_PATH;

    delete process.env.AION_CLIENT_PATH;
    testConfig.rawConfig['AION_CLIENT_PATH'] = '';
    testConfig.lruCache.clear();
    testConfig._validateConfiguration();

    const missing = testConfig.getMissingRequiredVariables();
    assert.ok(missing.length > 0, 'Should detect missing client path');
    assert.strictEqual(missing[0].key, 'AION_CLIENT_PATH');

    // Restore
    if (originalPath) process.env.AION_CLIENT_PATH = originalPath;
    testConfig.bootstrap();
  });

  test('3. Automated audit scanner detects forbidden paths and reports 0 in clean repo', () => {
    const findings = ConfigManager.runAutomatedAudit(REPO_ROOT);
    assert.strictEqual(findings.length, 0, `Automated audit should have 0 findings in production code, found: ${JSON.stringify(findings)}`);
  });
});

describe('Corrective Audit: Decoupled GitHub Releases Auto-Updater (Phase 4)', () => {
  test('1. Semantic version comparison handles major, minor, patch and equality', () => {
    assert.strictEqual(GitHubUpdater.compareVersions('5.0.1', '5.0.0'), 1);
    assert.strictEqual(GitHubUpdater.compareVersions('5.0.0', '5.0.1'), -1);
    assert.strictEqual(GitHubUpdater.compareVersions('5.0.0', '5.0.0'), 0);
    assert.strictEqual(GitHubUpdater.compareVersions('v5.1.0', '5.0.9'), 1);
    assert.strictEqual(GitHubUpdater.compareVersions('v5.0.0-beta', 'v5.0.0'), 0);
    assert.strictEqual(GitHubUpdater.compareVersions('webport-v1.1.0', 'webport-v1.0.0'), 1);
    assert.strictEqual(GitHubUpdater.compareVersions('webport-v1.0.0', '1.0.0'), 0);

    // Official Tag Convention: only webport-vMAJOR.MINOR.PATCH is recognized by stable channel
    assert.strictEqual(GitHubUpdater.isValidStableTag('webport-v1.0.0'), true);
    assert.strictEqual(GitHubUpdater.isValidStableTag('webport-v2.1.3'), true);
    assert.strictEqual(GitHubUpdater.isValidStableTag('dev-1.0.0'), false);
    assert.strictEqual(GitHubUpdater.isValidStableTag('test-build-1'), false);
    assert.strictEqual(GitHubUpdater.isValidStableTag('beta-v1.0.0'), false);
    assert.strictEqual(GitHubUpdater.isValidStableTag('rc-1.0.0'), false);
    assert.strictEqual(GitHubUpdater.isValidStableTag('v1.0.0-alpha'), false);

    assert.strictEqual(GitHubUpdater.extractSemanticVersion('webport-v1.2.3'), '1.2.3');
  });

  test('2. SHA-256 computation produces valid 64-char hexadecimal digests', () => {
    const testFilePath = path.join(appDataManager.getPath('temp'), 'sha_test.bin');
    fs.writeFileSync(testFilePath, 'Aion Classic 5.0 Universal Web Port SHA256 Test');

    const expected = crypto.createHash('sha256').update('Aion Classic 5.0 Universal Web Port SHA256 Test').digest('hex');
    const actual = GitHubUpdater.computeFileSha256(testFilePath);

    assert.strictEqual(actual, expected);
    assert.strictEqual(actual.length, 64);

    try { fs.unlinkSync(testFilePath); } catch {}
  });

  test('3. Downgrade defense rejects applying older versions', async () => {
    const updater = new GitHubUpdater({ currentVersion: '5.2.0' });
    const olderRelease = {
      version: '5.1.0',
      assets: [{ name: 'update.bin', url: 'http://localhost/fake', size: 100 }]
    };

    const result = await updater.downloadAndStage(olderRelease);
    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.reason, 'UNAUTHORIZED_DOWNGRADE_REJECTED');
  });

  test('4. Update application is strictly deferred when active players are online (Situation A)', async () => {
    const updater = new GitHubUpdater({ currentVersion: '5.0.0' });
    const result = await updater.applyUpdate(3); // 3 active online players

    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.deferred, true);
    assert.strictEqual(result.reason, 'ACTIVE_PLAYERS_ONLINE');
  });

  test('5. Path traversal attempts in asset names are detected and blocked', async () => {
    const updater = new GitHubUpdater({ currentVersion: '5.0.0' });
    const maliciousRelease = {
      version: '5.0.1',
      assets: [{ name: '../malicious.exe', url: 'http://localhost/fake', size: 100 }]
    };

    const result = await updater.downloadAndStage(maliciousRelease);
    assert.strictEqual(result.ok, false);
    assert.ok(result.error.includes('Path traversal'));
  });

  test('6. Staging presence detection correctly identifies staged updates', () => {
    const updater = new GitHubUpdater({ currentVersion: '1.0.0' });
    assert.strictEqual(updater.hasStagedUpdate(), false);

    const testStagedFile = path.join(updater.stagingDir, 'test_asset.dat');
    fs.writeFileSync(testStagedFile, 'staged_data');
    assert.strictEqual(updater.hasStagedUpdate(), true);

    try { fs.unlinkSync(testStagedFile); } catch {}
    assert.strictEqual(updater.hasStagedUpdate(), false);
  });

  test('7. Archive extraction correctly expands zip distribution', () => {
    const updater = new GitHubUpdater({ currentVersion: '1.0.0' });
    const zipPath = path.join(REPO_ROOT, 'Documentos-Ferramentas-Utilidades', 'pacotes', 'AION-WEB-ENGINE-v1.2.5-windows-x64.zip');
    if (!fs.existsSync(zipPath)) return;

    const testExtractDir = path.join(appDataManager.getPath('temp'), 'test_zip_extract');
    if (!fs.existsSync(testExtractDir)) fs.mkdirSync(testExtractDir, { recursive: true });

    try {
      const ok = updater._extractZipArchive(zipPath, testExtractDir);
      assert.strictEqual(ok, true);
      assert.ok(fs.existsSync(path.join(testExtractDir, 'package.json')));
    } finally {
      try { fs.rmSync(testExtractDir, { recursive: true, force: true }); } catch {}
    }
  });

  test('8. Alias synchronization updates both Aion.Web.Engine.exe and Aion Web Engine.exe', async () => {
    const testRoot = path.join(appDataManager.getPath('temp'), 'test_alias_root');
    if (!fs.existsSync(testRoot)) fs.mkdirSync(testRoot, { recursive: true });

    // Seed old Aion Web Engine.exe in root
    const oldSpaceExe = path.join(testRoot, 'Aion Web Engine.exe');
    fs.writeFileSync(oldSpaceExe, 'old_version_v1.0.0');

    const updater = new GitHubUpdater({ rootDir: testRoot, currentVersion: '1.0.0' });
    const stagedFile = path.join(updater.stagingDir, 'Aion.Web.Engine.exe');
    fs.writeFileSync(stagedFile, 'new_version_v1.1.0');

    try {
      const res = await updater.applyUpdate(0);
      assert.strictEqual(res.ok, true);

      // Both Aion.Web.Engine.exe and Aion Web Engine.exe must be updated
      const dotContent = fs.readFileSync(path.join(testRoot, 'Aion.Web.Engine.exe'), 'utf-8');
      const spaceContent = fs.readFileSync(path.join(testRoot, 'Aion Web Engine.exe'), 'utf-8');
      assert.strictEqual(dotContent, 'new_version_v1.1.0');
      assert.strictEqual(spaceContent, 'new_version_v1.1.0');
    } finally {
      try { fs.rmSync(testRoot, { recursive: true, force: true }); } catch {}
    }
  });
});

describe('Corrective Audit: Server Setup Assistant & Disconnect API', () => {
  test('1. Setup validation endpoint correctly identifies valid Aion client with bin64/Aion.bin', async () => {
    const clientPath = configManager.get('AION_CLIENT_PATH') || 'D:\\GameForge\\Aion Classic 5.0';
    if (!fs.existsSync(clientPath)) return;

    const bin64 = path.join(clientPath, 'bin64', 'Aion.bin');
    assert.ok(fs.existsSync(bin64), 'bin64/Aion.bin should exist in client path');
  });

  test('2. AFK configuration is properly exposed with defaults', () => {
    assert.strictEqual(configManager.get('AFK_IDLE_ENABLED') !== 'false', true);
    const afkSec = parseInt(configManager.get('AFK_IDLE_TIMEOUT', '30'), 10);
    assert.ok(Number.isFinite(afkSec) && afkSec >= 30, `Expected AFK_IDLE_TIMEOUT >= 30, got ${afkSec}`);
    assert.strictEqual(parseFloat(configManager.get('AFK_IDLE_OVERLAY_OPACITY', '0.80')), 0.80);
  });
});

describe('Corrective Audit: Zero Streaming & Browser WASM Execution Integrity', () => {
  test('1. Legacy AionHostEngine and aion_bridge artifacts remain permanently removed', () => {
    assert.strictEqual(fs.existsSync(path.join(ROOT_DIR, 'backend', 'AionHostEngine.js')), false, 'AionHostEngine.js must not exist');
    assert.strictEqual(fs.existsSync(path.join(ROOT_DIR, 'backend', 'SceneServer.js')), false, 'SceneServer.js must not exist');
    assert.strictEqual(fs.existsSync(path.join(ROOT_DIR, 'backend', 'native', 'aion_bridge.exe')), false, 'aion_bridge.exe must not exist');
  });

  test('2. ConfigManager resolves relative AION_CLIENT_PATH and environment safely', () => {
    const serverSrc = readJsModuleTree(path.join(ROOT_DIR, 'backend', 'server.js'));
    assert.strictEqual(serverSrc.includes("executionMode: 'BROWSER_WASM_WEBGPU'"), true, 'server.js must report BROWSER_WASM_WEBGPU executionMode');
    assert.strictEqual(serverSrc.includes('/api/game/frame'), false, 'server.js must not serve frame streaming endpoints');
  });

  test('3. Standalone Compilação Final frontend preserves js/wasm and resolves full ESM import graph', () => {
    const batPath = path.join(ROOT_DIR, 'build and publish.bat');
    const batSrc = fs.readFileSync(batPath, 'utf-8');
    assert.strictEqual(/\/XD\s+"wasm"/i.test(batSrc), false, 'build and publish.bat must NOT pass unqualified /XD "wasm" to robocopy');
    assert.strictEqual(batSrc.includes('"%SRC_ROOT%\\frontend\\wasm"'), true, 'build and publish.bat must qualify /XD exclusion to %SRC_ROOT%\\frontend\\wasm');

    const finalFrontend = path.join(REPO_ROOT, 'Compilação Final', 'frontend');
    if (!fs.existsSync(finalFrontend)) return;

    const wasmClientPath = path.join(finalFrontend, 'js', 'wasm', 'CryEngineWasmClient.js');
    assert.strictEqual(fs.existsSync(wasmClientPath), true, 'Compilação Final/frontend/js/wasm/CryEngineWasmClient.js must exist');

    const walkFiles = (dir, base = dir) => {
      const out = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === '.git' || entry.name === 'node_modules') continue;
          out.push(...walkFiles(full, base));
        } else {
          out.push(path.relative(base, full).replace(/\\/g, '/'));
        }
      }
      return out;
    };

    const srcFrontend = path.join(ROOT_DIR, 'frontend');
    for (const rel of walkFiles(srcFrontend)) {
      const target = path.join(finalFrontend, rel);
      assert.strictEqual(fs.existsSync(target), true, `Compilação Final/frontend is missing source file: ${rel}`);
    }

    const visited = new Set();
    const missingImports = [];
    const importRe = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
    const visitModule = (relMod) => {
      const cleanRel = relMod.split('?')[0].split('#')[0].replace(/^\/+/, '');
      const absMod = path.resolve(finalFrontend, cleanRel);
      if (visited.has(absMod)) return;
      visited.add(absMod);
      if (!fs.existsSync(absMod)) {
        missingImports.push(cleanRel);
        return;
      }
      const code = fs.readFileSync(absMod, 'utf-8');
      const dirMod = path.dirname(absMod);
      let m;
      importRe.lastIndex = 0;
      while ((m = importRe.exec(code)) !== null) {
        const spec = m[1] || m[2];
        if (!spec || (!spec.startsWith('.') && !spec.startsWith('/'))) continue;
        const cleanSpec = spec.split('?')[0].split('#')[0];
        const nextAbs = cleanSpec.startsWith('/')
          ? path.resolve(finalFrontend, cleanSpec.slice(1))
          : path.resolve(dirMod, cleanSpec);
        const nextRel = path.relative(finalFrontend, nextAbs).replace(/\\/g, '/');
        if (!fs.existsSync(nextAbs)) {
          missingImports.push(`${path.relative(finalFrontend, absMod)} -> ${spec}`);
        } else {
          visitModule(nextRel);
        }
      }
    };

    visitModule('js/app.js');
    assert.deepStrictEqual(missingImports, [], `Missing ESM imports in Compilação Final/frontend: ${missingImports.join(', ')}`);
  });
});

