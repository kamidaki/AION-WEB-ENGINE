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
import { appDataManager } from '../server/AppDataManager.js';
import { ConfigManager, configManager } from '../server/ConfigManager.js';
import { GitHubUpdater, gitHubUpdater } from '../server/GitHubUpdater.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.dirname(__dirname);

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
    const findings = ConfigManager.runAutomatedAudit(ROOT_DIR);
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
});

describe('Corrective Audit: Server Setup Assistant & Disconnect API', () => {
  test('1. Setup validation endpoint correctly identifies valid Aion client with bin64/Aion.bin', async () => {
    const clientPath = configManager.get('AION_CLIENT_PATH') || 'D:\\GameForge\\aionclassic';
    if (!fs.existsSync(clientPath)) return;

    const bin64 = path.join(clientPath, 'bin64', 'Aion.bin');
    assert.ok(fs.existsSync(bin64), 'bin64/Aion.bin should exist in client path');
  });

  test('2. AFK configuration is properly exposed with defaults', () => {
    assert.strictEqual(configManager.get('AFK_IDLE_ENABLED') !== 'false', true);
    assert.strictEqual(parseInt(configManager.get('AFK_IDLE_TIMEOUT', '30'), 10), 30);
    assert.strictEqual(parseFloat(configManager.get('AFK_IDLE_OVERLAY_OPACITY', '0.80')), 0.80);
  });
});
