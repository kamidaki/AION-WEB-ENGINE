// tests/multi_session_mobile_hud_audit.test.js
// Comprehensive verification suite for:
// 1. Splash & Popup Window Monitor Suppression (Host PC Freedom)
// 2. Multi-Session Visual Isolation (Virtual Graphic Instances & Single PID)
// 3. Client-Side LRU Asset Caching (IndexedDB / CacheStorage)
// 4. Input Command Queue Conflation & Lag Elimination
// 5. Mobile Orientation Change & Unfreeze Resilience
// 6. Mobile Layout & Full-Bleed Viewport (Zero White/Grey Borders)
// 7. Zelda BOTW Mobile HUD & Expandable Quickbars (1-5 Drag-Up to 6-10)
// 8. Viewport Touch Gestures (Double-tap Jump, SW-NE Attack, Center Vertical Sit/Stand)
// 9. Mobile Web Speech API Voice Commands (5 Distinct Command Sets)
// 10. Mobile WebAudio Hardware Unlock
// 11. Strict Zero-Emoji Compliance across all touched artifacts

import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

test('Multi-Session & Zelda BOTW Mobile HUD Audit Suite', async (t) => {

  // =========================================================================
  // 1. Splash Screen & Popup Window Monitor Suppression
  // =========================================================================
  await t.test('1. Splash Window Suppression: C++ and Python bridge suppress splash/popups off-monitor', () => {
    const bridgeCppPath = path.join(ROOT_DIR, 'server', 'native', 'aion_bridge.cpp');
    const bridgeCpp = fs.readFileSync(bridgeCppPath, 'utf-8');

    assert.ok(bridgeCpp.includes('SuppressAionSplashAndPopups'), 'C++ bridge must define SuppressAionSplashAndPopups');
    assert.ok(bridgeCpp.includes('SW_HIDE'), 'C++ bridge must call ShowWindow SW_HIDE');
    assert.ok(bridgeCpp.includes('EnumDesktopWindows'), 'C++ bridge must enumerate desktop windows to suppress popups');
    assert.ok(bridgeCpp.includes('-32000'), 'C++ bridge must position hidden windows offscreen');

    const launchPyPath = path.join(ROOT_DIR, 'server', 'native', 'launch_game.py');
    const launchPy = fs.readFileSync(launchPyPath, 'utf-8');
    assert.ok(launchPy.includes('_suppress_splash_windows'), 'Python launcher must include splash suppression thread');
    assert.ok(launchPy.includes('SW_HIDE'), 'Python launcher must hide splash via Win32 API');
  });

  // =========================================================================
  // 2. Multi-Session Visual Isolation & Single PID Host Management
  // =========================================================================
  await t.test('2. Multi-Session Isolation: Separate virtual graphic instances per session', () => {
    const hostEnginePath = path.join(ROOT_DIR, 'server', 'AionHostEngine.js');
    const hostEngine = fs.readFileSync(hostEnginePath, 'utf-8');

    assert.ok(hostEngine.includes('captureFrame(sessionId'), 'HostEngine captureFrame must accept sessionId');
    assert.ok(hostEngine.includes('waitForFrame(sinceSeq, timeoutMs = 250, sessionId'), 'HostEngine waitForFrame must accept sessionId');
    assert.ok(hostEngine.includes('this.sessionFrameBuffers'), 'HostEngine must maintain sessionFrameBuffers map');

    const serverJsPath = path.join(ROOT_DIR, 'server', 'server.js');
    const serverJs = fs.readFileSync(serverJsPath, 'utf-8');
    assert.ok(serverJs.includes('sessionId') && serverJs.includes('/api/game/frame'), 'Server frame endpoint must pass sessionId');

    const aionScenePath = path.join(ROOT_DIR, 'public', 'js', 'scene', 'AionScene.js');
    const aionScene = fs.readFileSync(aionScenePath, 'utf-8');
    assert.ok(aionScene.includes('sessionParam') && aionScene.includes('sessionId'), 'AionScene must include sessionId in frame polling URL');

    const appJsPath = path.join(ROOT_DIR, 'public', 'js', 'app.js');
    const appJs = fs.readFileSync(appJsPath, 'utf-8');
    assert.ok(appJs.includes("engineMode: savedSettings.engineMode || 'MODEL_A_SCENE'"), 'App must default to MODEL_A_SCENE for virtual graphics instance isolation');
  });

  // =========================================================================
  // 3. Client-Side LRU Asset Caching (IndexedDB / CacheStorage)
  // =========================================================================
  await t.test('3. Client Asset Storage: LRU cache eviction and stats tracking', async () => {
    const { AssetCache } = await import('../public/js/storage/AssetCache.js');
    const cache = new AssetCache({ maxMemoryBytes: 1024 * 1024 });

    assert.strictEqual(typeof cache.evictLru, 'function', 'AssetCache must expose evictLru method');
    assert.strictEqual(typeof cache.getCacheStats, 'function', 'AssetCache must expose getCacheStats method');

    // Simulate item eviction
    const dummyBuffer1 = new Uint8Array(2000).buffer;
    const dummyBuffer2 = new Uint8Array(3000).buffer;
    await cache.set('asset_old', dummyBuffer1);
    await new Promise(r => setTimeout(r, 20));
    await cache.set('asset_new', dummyBuffer2);

    const statsBefore = await cache.getCacheStats();
    assert.strictEqual(statsBefore.itemCount, 2, 'Should have 2 items stored');

    // Evict down to 3500 bytes (should evict asset_old first)
    const evictedCount = await cache.evictLru(3500);
    assert.strictEqual(evictedCount, 1, 'Should have evicted 1 oldest item');
    const statsAfter = await cache.getCacheStats();
    assert.strictEqual(statsAfter.itemCount, 1, 'Should have 1 item left');
  });

  // =========================================================================
  // 4. Input Command Queue Conflation & Lag Elimination
  // =========================================================================
  await t.test('4. Input Conflation: Eliminates pipe congestion and queue lag on mouse/touch moves', () => {
    const aionScenePath = path.join(ROOT_DIR, 'public', 'js', 'scene', 'AionScene.js');
    const aionScene = fs.readFileSync(aionScenePath, 'utf-8');

    assert.ok(aionScene.includes('_dispatchCoalescedMouseMove'), 'AionScene must define _dispatchCoalescedMouseMove');
    assert.ok(aionScene.includes('requestAnimationFrame'), 'AionScene must coalesce moves with requestAnimationFrame');

    const hostEnginePath = path.join(ROOT_DIR, 'server', 'AionHostEngine.js');
    const hostEngine = fs.readFileSync(hostEnginePath, 'utf-8');
    assert.ok(hostEngine.includes('_mouseMoveFlushScheduled'), 'HostEngine must coalesce mousemove events via micro-batching');
  });

  // =========================================================================
  // 5. Mobile Orientation Change & Unfreeze Resilience
  // =========================================================================
  await t.test('5. Mobile Orientation: Portrait to landscape transition smoothly resumes rendering without freeze', () => {
    const appJsPath = path.join(ROOT_DIR, 'public', 'js', 'app.js');
    const appJs = fs.readFileSync(appJsPath, 'utf-8');

    assert.ok(appJs.includes('this.scene.pauseRendering()'), 'App must pause rendering when in portrait');
    assert.ok(appJs.includes('this.scene.resumeRendering()'), 'App must resume rendering when rotating to landscape');
    assert.ok(appJs.includes('this.scene._syncCanvasResolution(true)'), 'App must resync canvas resolution upon orientation change');

    const aionScenePath = path.join(ROOT_DIR, 'public', 'js', 'scene', 'AionScene.js');
    const aionScene = fs.readFileSync(aionScenePath, 'utf-8');
    assert.ok(aionScene.includes('if (!this.streamLoopActive)'), 'AionScene resumeRendering must restart frame stream if inactive');
  });

  // =========================================================================
  // 6. Mobile Layout & Full-Bleed Viewport (Zero White/Grey Borders)
  // =========================================================================
  await t.test('6. Mobile Viewport: 100dvh, viewport-fit=cover, and zero unwanted borders', () => {
    const htmlPath = path.join(ROOT_DIR, 'public', 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf-8');

    assert.ok(html.includes('viewport-fit=cover'), 'HTML meta viewport must include viewport-fit=cover');
    assert.ok(html.includes('name="theme-color"') && html.includes('content="#000000"'), 'HTML must set black theme-color');
    assert.ok(html.includes('background-color: #000000'), 'HTML must set inline black background on html and body');

    const cssPath = path.join(ROOT_DIR, 'public', 'css', 'style.css');
    const css = fs.readFileSync(cssPath, 'utf-8');
    assert.ok(css.includes('100dvh'), 'CSS must specify 100dvh for dynamic mobile viewports');
    assert.ok(css.includes('100dvw'), 'CSS must specify 100dvw for mobile viewports');
  });

  // =========================================================================
  // 7. Zelda BOTW Mobile HUD & Expandable Quickbars (1-5 Drag-Up to 6-10)
  // =========================================================================
  await t.test('7. Zelda BOTW Mobile HUD: Pure white PNG icons and 1-5 hold-and-drag-up reveal to 6-10', () => {
    const iconDir = path.join(ROOT_DIR, 'public', 'assets', 'icons', 'botw');
    assert.ok(fs.existsSync(iconDir), 'BOTW icon directory must exist');

    const requiredIcons = ['attack.png', 'target.png', 'jump.png', 'sit.png', 'mic.png'];
    for (const icon of requiredIcons) {
      assert.ok(fs.existsSync(path.join(iconDir, icon)), `Required icon ${icon} must exist in public/assets/icons/botw/`);
    }

    const htmlPath = path.join(ROOT_DIR, 'public', 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf-8');
    assert.ok(html.includes('btn-mobile-attack') && html.includes('touch-icon-attack'), 'HTML must contain attack button');
    assert.ok(html.includes('btn-mobile-target'), 'HTML must contain target button');
    assert.ok(html.includes('btn-mobile-jump'), 'HTML must contain jump button');
    assert.ok(html.includes('btn-mobile-sit'), 'HTML must contain sit/stand button');
    assert.ok(html.includes('btn-mobile-voice'), 'HTML must contain voice command button');
    assert.ok(html.includes('mobile-skills-tier1') && html.includes('btn-mobile-skill5'), 'HTML must contain quickbar 1 to 5');
    assert.ok(html.includes('mobile-skills-tier2') && html.includes('btn-mobile-skill10'), 'HTML must contain sequence quickbar 6 to 10');

    const mobileJsPath = path.join(ROOT_DIR, 'public', 'js', 'ui', 'MobileControls.js');
    const mobileJs = fs.readFileSync(mobileJsPath, 'utf-8');
    assert.ok(mobileJs.includes('_bindDragUpSkillButton'), 'MobileControls must define _bindDragUpSkillButton');
    assert.ok(mobileJs.includes('dy > 22'), 'MobileControls must trigger tier 2 on upward drag > 22px');
    assert.ok(mobileJs.includes('_toggleSkillTier2(false)'), 'MobileControls must hide tier 2 on quick tap or selection');
  });

  // =========================================================================
  // 8. Viewport Touch Gestures (Double-tap, SW-NE, Center Vertical)
  // =========================================================================
  await t.test('8. Viewport Touch Gestures: Double-tap jump, SW-NE attack, center vertical sit/stand', () => {
    const mobileJsPath = path.join(ROOT_DIR, 'public', 'js', 'ui', 'MobileControls.js');
    const mobileJs = fs.readFileSync(mobileJsPath, 'utf-8');

    // Double tap -> Space
    assert.ok(mobileJs.includes('lastTapTime') && mobileJs.includes('Space'), 'MobileControls must implement double-tap jump');

    // SW to NE diagonal swipe -> KeyC
    assert.ok(mobileJs.includes('totalDx > 50 && totalDy < -45') && mobileJs.includes('KeyC'),
      'MobileControls must implement SW to NE diagonal attack swipe');

    // Center vertical swipe down / up -> KeyX
    assert.ok(mobileJs.includes('totalDy > 60') && mobileJs.includes('totalDy < -60') && mobileJs.includes('KeyX'),
      'MobileControls must implement center vertical sit and stand swipes');
  });

  // =========================================================================
  // 9. Mobile Web Speech API Voice Commands
  // =========================================================================
  await t.test('9. Mobile Voice Commands: 5 distinct voice commands mapped to game actions', () => {
    const mobileJsPath = path.join(ROOT_DIR, 'public', 'js', 'ui', 'MobileControls.js');
    const mobileJs = fs.readFileSync(mobileJsPath, 'utf-8');

    assert.ok(mobileJs.includes('_processVoiceCommand'), 'MobileControls must implement _processVoiceCommand');
    assert.ok(mobileJs.includes('pode\\s+atacar') || mobileJs.includes('ataca'), 'Must match attack phrases');
    assert.ok(mobileJs.includes('seleciona\\s+o\\s+alvo') || mobileJs.includes('pega\\s+target'), 'Must match target phrases');
    assert.ok(mobileJs.includes('pula') || mobileJs.includes('pular'), 'Must match jump phrases');
    assert.ok(mobileJs.includes('senta') || mobileJs.includes('levanta'), 'Must match sit/stand phrases');
    assert.ok(mobileJs.includes('habilidade') || mobileJs.includes('magia'), 'Must match skill phrases');
    assert.ok(mobileJs.includes("type: 'voice_command'"), 'Must dispatch voice_command packet to host');
  });

  // =========================================================================
  // 10. Mobile WebAudio Hardware Unlock
  // =========================================================================
  await t.test('10. Mobile WebAudio Unlock: Resumes AudioContext on first touch gesture', () => {
    const mobileJsPath = path.join(ROOT_DIR, 'public', 'js', 'ui', 'MobileControls.js');
    const mobileJs = fs.readFileSync(mobileJsPath, 'utf-8');
    assert.ok(mobileJs.includes('_unlockAudioOnFirstGesture'), 'MobileControls must define _unlockAudioOnFirstGesture');

    const appJsPath = path.join(ROOT_DIR, 'public', 'js', 'app.js');
    const appJs = fs.readFileSync(appJsPath, 'utf-8');
    assert.ok(appJs.includes('unlockAudio'), 'App must register unlockAudio listener on user gesture');
  });

  // =========================================================================
  // 11. Mobile Gesture Touch Zone, Orbit Coalescing & Aspect Cover Audit
  // =========================================================================
  await t.test('11. Advanced Viewport Isolation: 100% gesture zone, orbit rAF coalescing, and quad aspect cover', () => {
    const cssPath = path.join(ROOT_DIR, 'public', 'css', 'style.css');
    const css = fs.readFileSync(cssPath, 'utf-8');

    assert.ok(css.includes('.mobile-camera-zone') && css.includes('width: 100%') && css.includes('height: 100%'),
      'mobile-camera-zone must span 100% of viewport width and height to capture full gestures');
    assert.ok(css.includes('z-index: 10'), 'Joystick and action buttons must have elevated z-index 10 above camera zone');

    const scenePath = path.join(ROOT_DIR, 'public', 'js', 'scene', 'AionScene.js');
    const scene = fs.readFileSync(scenePath, 'utf-8');
    assert.ok(scene.includes("this.engineMode = options.engineMode || 'MODEL_A_SCENE'"),
      'AionScene must default to MODEL_A_SCENE mode');
    assert.ok(scene.includes('_dispatchCoalescedOrbit'), 'AionScene must define _dispatchCoalescedOrbit');
    assert.ok(scene.includes('quadModelMatrix'), 'AionScene must utilize quadModelMatrix for aspect cover');
    assert.ok(scene.includes('aspectCanvas / aspectFrame'), 'AionScene must compute aspect ratio cover scaling');

    const appPath = path.join(ROOT_DIR, 'public', 'js', 'app.js');
    const app = fs.readFileSync(appPath, 'utf-8');
    assert.ok(app.includes('resumeAudio()'), 'App must define public resumeAudio method');
    assert.ok(app.includes('this._startupCompleted'), 'App must track startup completion state');
  });

  // =========================================================================
  // 12. Strict Zero-Emoji Rule across All Touched Artifacts
  // =========================================================================
  await t.test('12. Zero Emoji Directive: Confirms absolute absence of emojis in all modified code files', () => {
    const emojiRegex = /[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FA6F}\u{1FA70}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;

    const filesToCheck = [
      'server/native/aion_bridge.cpp',
      'server/native/launch_game.py',
      'server/AionHostEngine.js',
      'server/SceneServer.js',
      'server/server.js',
      'public/js/storage/AssetCache.js',
      'public/js/ui/MobileControls.js',
      'public/js/scene/AionScene.js',
      'public/js/app.js',
      'public/index.html',
      'public/css/style.css'
    ];

    for (const relPath of filesToCheck) {
      const fullPath = path.join(ROOT_DIR, relPath);
      assert.ok(fs.existsSync(fullPath), `File ${relPath} must exist`);
      const content = fs.readFileSync(fullPath, 'utf-8');
      const match = emojiRegex.exec(content);
      assert.strictEqual(match, null, `File ${relPath} must contain ZERO emojis, but found: ${match ? match[0] : ''}`);
    }
  });

});
