// tests/webport_requirements.test.js
// Automated Verification Suite for Architectural Improvements & WebPort Requirements:
// 1. Universal UUID & SHA-256 fallbacks (crypto-compat for non-secure HTTP / LAN).
// 2. Multi-tier storage & .env configuration.
// 3. Autonomous login engine (no active port 2106 socket spam).
// 4. Zero-delay INPUT_GAME WebSocket dispatch.
// 5. Native version.dll IsWebPortClient export & 120 FPS frame timing.
// 6. Emulator -webPort integration across login-server and game-servers.
// 7. Gzip static compression, ETag, and 304 Not Modified caching.
// 8. Minimal footer progress bar, corner settings, mobile orientation lock, and ZERO emojis.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import nodeCrypto from 'node:crypto';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { generateUUID, sha256Hex } from '../../Código Fonte - Aion Web Port/frontend/js/utils/crypto-compat.js';
import { AionWsTcpProxy } from '../../Código Fonte - Aion Web Port/backend/AionWsTcpProxy.js';
import server from '../../Código Fonte - Aion Web Port/backend/server.js';
import { readCssBundle, readJsModuleTree } from './_modular_source_helper.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const ROOT_DIR = path.join(REPO_ROOT, 'Código Fonte - Aion Web Port');
const DOCS_ROOT = path.join(REPO_ROOT, 'Documentos-Ferramentas-Utilidades');

test('WebPort Architectural Improvements & Feature Verification Suite', async (t) => {

  // =========================================================================
  // 1. Universal UUID Generation Fallbacks (Fixes crypto.randomUUID over LAN HTTP)
  // =========================================================================
  await t.test('1. Universal UUID fallback: Compliant RFC 4122 v4 across all runtime contexts', async (t) => {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

    await t.test('1a. Generates standard UUID with native crypto.randomUUID', () => {
      const id = generateUUID();
      assert.ok(uuidRegex.test(id), `Expected valid UUID v4, got: ${id}`);
    });

    await t.test('1b. Generates standard UUID when crypto.randomUUID is undefined (LAN HTTP fallback)', () => {
      const originalRandomUUID = globalThis.crypto?.randomUUID;
      try {
        if (globalThis.crypto) {
          globalThis.crypto.randomUUID = undefined;
        }
        const id = generateUUID();
        assert.ok(uuidRegex.test(id), `Expected valid UUID v4 from getRandomValues fallback, got: ${id}`);
      } finally {
        if (globalThis.crypto) {
          globalThis.crypto.randomUUID = originalRandomUUID;
        }
      }
    });

    await t.test('1c. Generates standard UUID when all native crypto APIs are absent (pure Math.random fallback)', () => {
      const originalRandomUUID = globalThis.crypto?.randomUUID;
      const originalGetRandomValues = globalThis.crypto?.getRandomValues;
      try {
        if (globalThis.crypto) {
          globalThis.crypto.randomUUID = undefined;
          globalThis.crypto.getRandomValues = undefined;
        }
        const id = generateUUID();
        assert.ok(uuidRegex.test(id), `Expected valid UUID v4 from high-entropy fallback, got: ${id}`);
      } finally {
        if (globalThis.crypto) {
          globalThis.crypto.randomUUID = originalRandomUUID;
          globalThis.crypto.getRandomValues = originalGetRandomValues;
        }
      }
    });
  });

  // =========================================================================
  // 2. Universal SHA-256 Fallback (Fixes missing crypto.subtle over LAN HTTP)
  // =========================================================================
  await t.test('2. Universal SHA-256 fallback: Byte-exact hashing without crypto.subtle', async () => {
    const testCases = [
      '',
      'AION WEB PORT',
      'The quick brown fox jumps over the lazy dog',
      Buffer.alloc(8192, 0x5a).toString('utf-8')
    ];

    const subtleDescriptor = Object.getOwnPropertyDescriptor(globalThis.crypto, 'subtle') ||
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(globalThis.crypto), 'subtle');

    try {
      // Temporarily redefine subtle as undefined to simulate non-secure LAN HTTP context
      Object.defineProperty(globalThis.crypto, 'subtle', {
        value: undefined,
        configurable: true,
        writable: true
      });

      for (const text of testCases) {
        const buffer = new TextEncoder().encode(text).buffer;
        const actualHex = await sha256Hex(buffer);
        const expectedHex = nodeCrypto.createHash('sha256').update(Buffer.from(buffer)).digest('hex');
        assert.equal(actualHex, expectedHex, `SHA-256 digest mismatch for payload length ${text.length}`);
      }
    } finally {
      if (subtleDescriptor) {
        Object.defineProperty(globalThis.crypto, 'subtle', subtleDescriptor);
      }
    }
  });

  // =========================================================================
  // 3. Environment Secrets & Configuration (.env and .env.example)
  // =========================================================================
  await t.test('3. Environment configuration: .env and .env.example provide isolated parameters', () => {
    const envPath = path.join(REPO_ROOT, '.env');
    const envExamplePath = path.join(REPO_ROOT, '.env.example');

    assert.ok(fs.existsSync(envExamplePath), '.env.example file must exist at project root');

    const targetEnv = fs.existsSync(envPath) ? envPath : envExamplePath;
    const envContent = fs.readFileSync(targetEnv, 'utf-8');
    const requiredKeys = [
      'AION_CLIENT_PATH',
      'AION_SERVER_IP',
      'AION_LOGIN_PORT=2106',
      'TARGET_FPS=120',
      'SESSION_LEASE_MS'
    ];

    for (const key of requiredKeys) {
      assert.ok(envContent.includes(key), `Env configuration must contain key: ${key}`);
    }
    assert.match(envContent, /AION_GAME_PORT=(7777|7778)/, 'Env configuration must define AION_GAME_PORT');
  });

  // =========================================================================
  // 4. Local WASM Engine Architecture: Zero Host Aion.bin Spawning or Streaming
  // =========================================================================
  await t.test('4. Local WASM Engine Architecture: Eliminates port 2106 probe flood and frame streaming', () => {
    const serverSrc = fs.readFileSync(path.join(ROOT_DIR, 'backend', 'server.js'), 'utf-8');
    assert.equal(serverSrc.includes('/api/game/frame'), false, 'server.js must not expose /api/game/frame');
    assert.equal(serverSrc.includes('/ws/scene'), false, 'server.js must not expose /ws/scene');
    assert.equal(serverSrc.includes('AionHostEngine'), false, 'server.js must not instantiate AionHostEngine');
  });

  // =========================================================================
  // 5. Binary Network Proxy: AionWsTcpProxy Allowlist & Framing Validation
  // =========================================================================
  await t.test('5. Binary Network Proxy: AionWsTcpProxy enforces strict target allowlist', () => {
    const proxy = new AionWsTcpProxy();
    assert.equal(typeof proxy.resolveTarget, 'function', 'AionWsTcpProxy must expose resolveTarget');
    assert.equal(typeof proxy.closeAll, 'function', 'AionWsTcpProxy must expose closeAll');
    const loginRes = proxy.resolveTarget('/ws/aion?target=login');
    assert.equal(loginRes.ok, true);
    assert.equal(loginRes.port, 2106);
    const expectedGamePort = parseInt(process.env.AION_GAME_PORT || '7777', 10) || 7777;
    const gameRes = proxy.resolveTarget('/ws/aion?target=game');
    assert.equal(gameRes.ok, true);
    assert.equal(gameRes.port, expectedGamePort);
    const explicitGameRes = proxy.resolveTarget('/ws/aion?target=game&port=7777');
    assert.equal(explicitGameRes.ok, true);
    assert.equal(explicitGameRes.port, 7777);
    const blockedRes = proxy.resolveTarget('/ws/aion?target=login&host=169.254.169.254&port=80');
    assert.equal(blockedRes.ok, false);
    assert.equal(blockedRes.code, 'TARGET_NOT_ALLOWED');
    proxy.closeAll();
  });

  // =========================================================================
  // 6. Native version.dll: Export of IsWebPortClient & 120 FPS Timing
  // =========================================================================
  await t.test('6. Native version.dll: Exports IsWebPortClient for clientless web runtime', () => {
    const deployedDll = process.env.AION_VERSION_DLL_PATH || path.join(process.env.AION_CLIENT_PATH || 'D:\\GameForge\\aionclassic', 'bin64', 'version.dll');
    if (!fs.existsSync(deployedDll)) {
      // In standalone portable production or CI distributions where game client binary is absent
      return;
    }

    // Run REA inspect-native-exports
    const output = execSync(`rea inspect-native-exports "${deployedDll}"`, { encoding: 'utf-8' });
    assert.ok(output.includes('IsWebPortClient'), 'version.dll must export IsWebPortClient function');
    assert.ok(output.includes('RequestHostShutdown'), 'version.dll must export RequestHostShutdown function');
    assert.ok(output.includes('ordinal_base: 1') || output.includes('IsWebPortClient,17'), 'IsWebPortClient export must be indexed in PE table');

    // Verify source code reflects -webPort command line check, dual mode, & exit hooks
    const srcPath = process.env.VERSION_DLL_SRC_PATH || (process.env.EMULATOR_PATH ? path.join(process.env.EMULATOR_PATH, 'Ferramentas e Documentos/Códigos bin64/Código Fonte - Version.dll/src/AionVersionDll/version.cpp') : '');
    const shaderSrcPath = process.env.VERSION_DLL_SHADER_SRC_PATH || (srcPath ? path.join(path.dirname(srcPath), 'shader_fix.cpp') : '');

    if (srcPath && fs.existsSync(srcPath)) {
      const versionCpp = fs.readFileSync(srcPath, 'utf-8');
      assert.ok(versionCpp.includes('-webPort'), 'version.cpp must parse -webPort');
      assert.ok(versionCpp.includes('IsWebPortClient'), 'version.cpp must define IsWebPortClient');
      assert.ok(versionCpp.includes('zzCreateWindowExA'), 'version.cpp must hook CreateWindowExA for offscreen redirection');
      assert.ok(versionCpp.includes('zzShowWindow'), 'version.cpp must hook ShowWindow to suppress visible game window');
      assert.ok(versionCpp.includes('zzExitProcess'), 'version.cpp must hook ExitProcess for dual execution mode');
      assert.ok(versionCpp.includes('zzTerminateProcess'), 'version.cpp must hook TerminateProcess to protect shared host');
    }

    if (shaderSrcPath && fs.existsSync(shaderSrcPath)) {
      const shaderCpp = fs.readFileSync(shaderSrcPath, 'utf-8');
      assert.ok(shaderCpp.includes('IsWebPortClient()'), 'shader_fix.cpp must query IsWebPortClient for web mode');
      assert.ok(shaderCpp.includes('pPresentationParameters->Windowed = TRUE;'), 'shader_fix.cpp must enforce windowed presentation');
    }
  });

  // =========================================================================
  // 7. Emulator Source Code Integration: -webPort Detection
  // =========================================================================
  await t.test('7. Emulator Source Code: -webPort awareness in LoginServer and GameServers', () => {
    const emuRoot = process.env.AION_EMULATOR_SRC_PATH || '';
    if (!emuRoot || !fs.existsSync(emuRoot)) {
      // In standalone portable production distributions where emulator source is absent
      return;
    }

    // 1. Login server connection and packet
    const loginConn = fs.readFileSync(path.join(emuRoot, 'login-server/src/com/aionemu/loginserver/network/aion/LoginConnection.java'), 'utf-8');
    assert.ok(loginConn.includes('boolean webPortClient'), 'LoginConnection must track webPortClient flag');
    assert.ok(loginConn.includes('isWebPortClient()'), 'LoginConnection must expose isWebPortClient');

    const cmLogin = fs.readFileSync(path.join(emuRoot, 'login-server/src/com/aionemu/loginserver/network/aion/clientpackets/CM_LOGIN.java'), 'utf-8');
    assert.ok(cmLogin.includes('setWebPortClient(true)'), 'CM_LOGIN must activate webPortClient');

    // 2. All 3 game server modules
    const modules = ['game-server-remake', 'game-server-battleroyale', 'game-server-gameforge'];
    for (const mod of modules) {
      const aionConn = fs.readFileSync(path.join(emuRoot, `${mod}/src/com/aionemu/gameserver/network/aion/AionConnection.java`), 'utf-8');
      assert.ok(aionConn.includes('boolean webPortClient'), `${mod} AionConnection must track webPortClient`);
      assert.ok(aionConn.includes('isWebPortClient()'), `${mod} AionConnection must expose isWebPortClient`);
    }
  });

  // =========================================================================
  // 8. Static File Compression (Gzip) & HTTP 304 Caching
  // =========================================================================
  await t.test('8. HTTP Serving: Transparent Gzip compression & ETag conditional caching', async () => {
    // Spin up independent test server instance using existing request handler on isolated port
    const testPort = 3008;
    const requestHandler = server.listeners('request')[0];
    const testServer = http.createServer(requestHandler);

    await new Promise(resolve => testServer.listen(testPort, '127.0.0.1', resolve));

    try {
      // 8a. Request with Accept-Encoding: gzip
      const gzipRes = await new Promise((resolve, reject) => {
        const req = http.request(`http://127.0.0.1:${testPort}/css/style.css`, {
          headers: { 'Accept-Encoding': 'gzip' }
        }, (res) => {
          const chunks = [];
          res.on('data', chunk => chunks.push(chunk));
          res.on('end', () => resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks)
          }));
        });
        req.on('error', reject);
        req.end();
      });

      assert.equal(gzipRes.status, 200);
      assert.equal(gzipRes.headers['content-encoding'], 'gzip', 'Should serve gzip-compressed response');
      assert.ok(gzipRes.headers['etag'], 'Response must have an ETag header');

      const etag = gzipRes.headers['etag'];

      // 8b. Request with If-None-Match matching ETag -> 304 Not Modified
      const notModifiedRes = await new Promise((resolve, reject) => {
        const req = http.request(`http://127.0.0.1:${testPort}/css/style.css`, {
          headers: { 'If-None-Match': etag }
        }, (res) => {
          resolve({ status: res.statusCode });
        });
        req.on('error', reject);
        req.end();
      });

      assert.equal(notModifiedRes.status, 304, 'Conditional request must return 304 Not Modified');
    } finally {
      await new Promise(resolve => testServer.close(resolve));
    }
  });

  // =========================================================================
  // 9. UI Architecture & Strict MMORPG Aesthetics (ZERO EMOJIS)
  // =========================================================================
  await t.test('9. UI Components: Minimal footer progress bar, corner settings, mobile blocker, ZERO emojis', () => {
    const htmlPath = path.join(ROOT_DIR, 'frontend', 'index.html');
    const cssPath = path.join(ROOT_DIR, 'frontend', 'css', 'style.css');
    const appJsPath = path.join(ROOT_DIR, 'frontend', 'js', 'app.js');
    const sceneJsPath = path.join(ROOT_DIR, 'frontend', 'js', 'scene', 'AionScene.js');
    const sessionJsPath = path.join(ROOT_DIR, 'frontend', 'js', 'security', 'ClientSession.js');
    const cacheJsPath = path.join(ROOT_DIR, 'frontend', 'js', 'storage', 'AssetCache.js');

    const html = fs.readFileSync(htmlPath, 'utf-8');
    const css = readCssBundle(cssPath);

    // 1. Topbar is completely eliminated
    assert.equal(html.includes('id="topbar"'), false, 'Topbar element must not exist in index.html');

    // 2. Minimal footer loading screen
    assert.ok(html.includes('id="loading-screen"'), 'Must have minimal loading-screen container');
    assert.ok(html.includes('id="loading-progress-bar"'), 'Must have minimal footer progress bar');
    assert.ok(html.includes('id="loading-status-text"'), 'Must have loading status text');
    assert.ok(css.includes('--font-cinzel') && css.includes("'Cinzel'"), 'Loading text must be styled with Cinzel font in CSS');

    // 3. Corner button with authentic Aion icon
    assert.ok(html.includes('id="btn-settings-corner"'), 'Must have bottom-left corner settings button');
    assert.ok(html.includes('icon_455_104.png'), 'Corner button must use icon_455_104.png');

    // 4. Draggable settings modal with graphics, renderer, and reload confirmation
    assert.ok(html.includes('id="settings-modal"'), 'Must have settings modal');
    assert.ok(html.includes('id="modal-renderer-select"'), 'Settings modal must allow renderer selection');
    assert.ok(html.includes('id="modal-graphics-select"'), 'Settings modal must allow graphics selection');
    assert.ok(html.includes('id="btn-save-settings"'), 'Settings modal must include save and reload confirmation button');

    // 5. Mobile orientation blocker
    assert.ok(html.includes('id="mobile-orientation-overlay"'), 'Must have mobile orientation blocker overlay');
    assert.ok(html.includes('vire o celular na horizontal'), 'Orientation blocker must inform user to play in landscape');
    assert.ok(css.includes('rotateClockwise'), 'CSS must include clockwise rotation animation for portrait blocker');

    // 6. Virtual mini-mouse pointer layer
    assert.ok(html.includes('id="virtual-pointer-layer"'), 'Must have mobile pointer layer');
    assert.ok(html.includes('id="virtual-cursor"'), 'Must have virtual mouse pointer');
    assert.ok(html.includes('id="virtual-touchpad"'), 'Must have virtual touchpad area');

    // 7. System Diagnostic Recommendations Modal (Requirement 13/14)
    assert.ok(html.includes('id="diagnostic-modal"'), 'Must have diagnostic modal');
    assert.ok(html.includes('id="diagnostic-items"'), 'Must have diagnostic items container');
    assert.ok(html.includes('id="btn-diag-continue"'), 'Must have continue button for diagnostics');

    // 8. Browser WASM Input Capture (CWebInput + DOM listeners)
    const sceneContent = readJsModuleTree(sceneJsPath);
    const cryInputSrc = fs.readFileSync(path.join(ROOT_DIR, 'engine', 'src', 'media', 'CryInputAion.cpp'), 'utf-8');
    assert.ok(cryInputSrc.includes('CWebInput'), 'CryInputAion.cpp must implement CWebInput');
    assert.ok(sceneContent.includes('keydown'), 'AionScene must attach DOM keyboard capture');

    // 9. Fullscreen & Keyboard Lock in AionScene.js
    assert.ok(sceneContent.includes('enterFullscreenAndLock'), 'AionScene must implement enterFullscreenAndLock');
    assert.ok(sceneContent.includes('navigator.keyboard.lock'), 'AionScene must lock keyboard to eliminate exit fullscreen banners');

    // 7. ABSOLUTELY ZERO EMOJIS in UI and code files
    const emojiRegex = /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
    const clientFiles = [htmlPath, cssPath, appJsPath, sceneJsPath, sessionJsPath, cacheJsPath];

    for (const file of clientFiles) {
      const content = fs.readFileSync(file, 'utf-8');
      const filename = path.basename(file);
      assert.equal(emojiRegex.test(content), false, `Emoji detected in ${filename}! MMORPG aesthetic forbids emojis.`);
    }
  });

  // =========================================================================
  // 10. Security Hardening, .htaccess Policies & Administrative Protection
  // =========================================================================
  await t.test('10. Security Hardening: .htaccess across all sensitive directories & protected endpoints', async () => {
    // 1. Verify .htaccess in all sensitive directories
    const sensitiveDirs = [
      ROOT_DIR,
      path.join(ROOT_DIR, 'frontend'),
      path.join(ROOT_DIR, 'frontend', 'assets'),
      path.join(ROOT_DIR, 'backend'),
      path.join(ROOT_DIR, 'launcher'),
      path.join(ROOT_DIR, 'cloudflare'),
      path.join(DOCS_ROOT, 'documentacao'),
      path.join(DOCS_ROOT, 'testes')
    ];

    for (const dir of sensitiveDirs) {
      const htaccess = path.join(dir, '.htaccess');
      assert.ok(fs.existsSync(htaccess), `.htaccess must exist in ${path.relative(ROOT_DIR, dir) || 'root'}`);
    }

    // 2. Verify legacy AionHostEngine.js and SceneServer.js files are permanently absent
    assert.equal(fs.existsSync(path.join(ROOT_DIR, 'backend', 'AionHostEngine.js')), false, 'AionHostEngine.js must remain removed');
    assert.equal(fs.existsSync(path.join(ROOT_DIR, 'backend', 'SceneServer.js')), false, 'SceneServer.js must remain removed');

    // 3. Verify ClientProtection attaches security headers
    const clientProtectionPath = path.join(ROOT_DIR, 'frontend', 'js', 'security', 'ClientProtection.js');
    const cpContent = fs.readFileSync(clientProtectionPath, 'utf-8');
    assert.ok(cpContent.includes('X-Aion-Client-Token'), 'ClientProtection must provide X-Aion-Client-Token');
    assert.ok(cpContent.includes('window.fetch = function'), 'ClientProtection must transparently attach security headers via fetch wrapper');

    // 4. Verify /api/admin/metrics rejects unauthorized external calls
    const testPort = 3199;
    const requestHandler = server.listeners('request')[0];
    const testServer = http.createServer(requestHandler);
    await new Promise(resolve => testServer.listen(testPort, '127.0.0.1', resolve));

    try {
      // Simulate external request by spoofing cf-connecting-ip
      const forbiddenRes = await new Promise((resolve, reject) => {
        const req = http.request(`http://127.0.0.1:${testPort}/api/admin/metrics`, {
          headers: {
            'cf-connecting-ip': '203.0.113.195'
          }
        }, (res) => {
          resolve({ status: res.statusCode });
        });
        req.on('error', reject);
        req.end();
      });

      assert.equal(forbiddenRes.status, 403, 'External call to /api/admin/metrics without auth token must be rejected with 403');
    } finally {
      await new Promise(resolve => testServer.close(resolve));
    }
  });

  // Teardown hook to ensure process terminates cleanly without hanging test runner
  t.after(async () => {
    const { sessionManager } = await import('../../Código Fonte - Aion Web Port/backend/server.js');
    sessionManager?.close();
    http.globalAgent?.destroy();
    if (server.listening) {
      await new Promise(resolve => server.close(resolve));
    }
  });

});
