// tests/fullscreen_audio_mobile_viewport_audit.test.js
// Verification suite for:
// 1. Live Game multi-session streaming without stale frame isolation
// 2. Audio protection during active and transitioning fullscreen
// 3. Complete purge of hardcoded mock terrain and mock entity meshes
// 4. Mobile full-bleed viewport without white borders or overscroll bounce
// 5. Mobile fullscreen button suppression across touch and coarse pointer viewports
// 6. Zero emoji directive compliance

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCssBundle, readJsModuleTree } from './_modular_source_helper.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const ROOT_DIR = path.join(REPO_ROOT, 'Código Fonte - Aion Web Port');

test('Fullscreen Audio, Multi-Session Live Streaming & Mobile Viewport Audit Suite', async (t) => {

  // =========================================================================
  // 1. Browser-Native Execution (Zero Video/Frame Streaming)
  // =========================================================================
  await t.test('1. Zero Streaming Policy: Host frame streaming & AionHostEngine completely removed', async () => {
    assert.strictEqual(fs.existsSync(path.join(ROOT_DIR, 'backend', 'AionHostEngine.js')), false);
    assert.strictEqual(fs.existsSync(path.join(ROOT_DIR, 'backend', 'SceneServer.js')), false);
    assert.strictEqual(fs.existsSync(path.join(ROOT_DIR, 'backend', 'native')), false);
    const serverSrc = readJsModuleTree(path.join(ROOT_DIR, 'backend', 'server.js'));
    assert.strictEqual(serverSrc.includes('/api/game/frame'), false);
    assert.strictEqual(serverSrc.includes('/ws/scene'), false);
  });

  // =========================================================================
  // 2. Fullscreen Audio Governance & Transition Protection
  // =========================================================================
  await t.test('2. Fullscreen Audio: Never suspends AudioContext or dispatches host mute during fullscreen', () => {
    const appJsPath = path.join(ROOT_DIR, 'frontend', 'js', 'app.js');
    const appJs = readJsModuleTree(appJsPath);

    assert.ok(appJs.includes('isFullscreen()'), 'App must define an isFullscreen helper method');
    assert.ok(appJs.includes('display-mode: fullscreen'), 'isFullscreen must detect browser F11 display mode');
    assert.ok(appJs.includes('if (this.isFullscreen())'), '_handleAudioFocus must guard active fullscreen state');
    assert.ok(appJs.includes('this.audioMutedByFocus = false'), 'Fullscreen guard must ensure audioMutedByFocus is false');
    assert.ok(appJs.includes('this._syncHostAudioMute(false)'), 'Fullscreen guard must ensure host audio is unmuted');
    assert.ok(appJs.includes('if (this.isFullscreen()) return;'), 'pagehide and AFK must be guarded against active fullscreen');
  });

  // =========================================================================
  // 3. AionScene Focus Loss Guarding During Fullscreen
  // =========================================================================
  await t.test('3. Focus Isolation Guard: AionScene suppresses focus drop and key release during fullscreen', () => {
    const sceneJsPath = path.join(ROOT_DIR, 'frontend', 'js', 'scene', 'AionScene.js');
    const sceneJs = readJsModuleTree(sceneJsPath);

    assert.ok(sceneJs.includes('this._isFullscreenTransitioning'), 'AionScene must track _isFullscreenTransitioning');
    assert.ok(sceneJs.includes('display-mode: fullscreen'), 'AionScene must check display-mode fullscreen');
    assert.ok(sceneJs.includes('if (isFs)'), 'AionScene _handleFocusLoss must return early during fullscreen');
    const appJs = readJsModuleTree(path.join(ROOT_DIR, 'frontend', 'js', 'app.js'));
    assert.ok(appJs.includes('_resetAfkTimer()'), 'app.js must reset AFK timer on user input');
  });

  // =========================================================================
  // 4. Complete Removal of Hardcoded Mock Terrain & Mock Entities
  // =========================================================================
  await t.test('4. Mock Data Purge: Zero hardcoded mock world entities or streaming flags in client rendering', () => {
    const sceneJsPath = path.join(ROOT_DIR, 'frontend', 'js', 'scene', 'AionScene.js');
    const sceneJs = readJsModuleTree(sceneJsPath);

    // Confirm hardcoded mock entities are completely absent
    assert.ok(!sceneJs.includes('npc_pernos'), 'npc_pernos must not exist in AionScene');
    assert.ok(!sceneJs.includes('npc_kalio'), 'npc_kalio must not exist in AionScene');
    assert.ok(!sceneJs.includes('mob_kerub_01'), 'mob_kerub_01 must not exist in AionScene');
    assert.ok(!sceneJs.includes('mob_dukaki_01'), 'mob_dukaki_01 must not exist in AionScene');
    assert.ok(!sceneJs.includes('obj_aria_herb'), 'obj_aria_herb must not exist in AionScene');
    assert.ok(!sceneJs.includes('obj_abyss_gate'), 'obj_abyss_gate must not exist in AionScene');
    assert.ok(!sceneJs.includes('loot_chest_01'), 'loot_chest_01 must not exist in AionScene');

    // Confirm default engineMode is WASM_CRYENGINE and streaming liveFrameTexture is gone
    assert.ok(sceneJs.includes("this.engineMode = options.engineMode || 'WASM_CRYENGINE'"), 'AionScene must default to WASM_CRYENGINE');
    assert.ok(!sceneJs.includes('liveFrameTexture'), 'AionScene must not reference liveFrameTexture');
    assert.ok(sceneJs.includes('beginFrame('), 'AionScene _render must begin RAL frame cleanly');
  });

  // =========================================================================
  // 5. Mobile Full-Bleed Viewport & White Border Prevention
  // =========================================================================
  await t.test('5. Mobile Full-Bleed Viewport: color-scheme dark, overscroll-behavior none, and zero white borders', () => {
    const htmlPath = path.join(ROOT_DIR, 'frontend', 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf-8');

    assert.ok(html.includes('meta name="color-scheme" content="dark"'), 'index.html must specify dark color-scheme');
    assert.ok(html.includes('overscroll-behavior: none'), 'index.html must set inline overscroll-behavior none');
    assert.ok(html.includes('background-color: #000000'), 'index.html must set inline background-color #000000');

    const cssPath = path.join(ROOT_DIR, 'frontend', 'css', 'style.css');
    const css = readCssBundle(cssPath);

    assert.ok(css.includes('color-scheme: dark !important'), 'style.css must set color-scheme dark');
    assert.ok(css.includes('overscroll-behavior: none !important'), 'style.css must set overscroll-behavior none');
    assert.ok(css.includes('inset: 0 !important'), 'style.css must anchor canvas with inset 0');
  });

  // =========================================================================
  // 6. Mobile Fullscreen Toggle Icon Suppression
  // =========================================================================
  await t.test('6. Mobile HUD: Fullscreen toggle button is hidden on mobile screens, touchscreens and coarse pointers', () => {
    const cssPath = path.join(ROOT_DIR, 'frontend', 'css', 'style.css');
    const css = readCssBundle(cssPath);

    assert.ok(css.includes('@media (max-width: 1024px), (max-height: 550px), (pointer: coarse)'),
      'style.css must query max-width 1024px, max-height 550px, and pointer coarse');
    assert.ok(css.includes('#btn-fullscreen-toggle') && css.includes('display: none !important'),
      'btn-fullscreen-toggle must have display none !important on mobile');

    const appJsPath = path.join(ROOT_DIR, 'frontend', 'js', 'app.js');
    const appJs = readJsModuleTree(appJsPath);
    assert.ok(appJs.includes("this.btnFullscreen.style.setProperty('display', 'none', 'important')"),
      'app.js must dynamically enforce display none !important on mobile devices');
  });

  // =========================================================================
  // 7. Strict Zero-Emoji Directive Across All Touched Files
  // =========================================================================
  await t.test('7. Zero Emoji Directive: Zero emojis across all modified code and test files', () => {
    const emojiRegex = /[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FA6F}\u{1FA70}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;

    const files = [
      'Código Fonte - Aion Web Port/backend/server.js',
      'Código Fonte - Aion Web Port/frontend/js/scene/AionScene.js',
      'Código Fonte - Aion Web Port/frontend/js/app.js',
      'Código Fonte - Aion Web Port/frontend/js/ui/MobileControls.js',
      'Código Fonte - Aion Web Port/frontend/css/style.css',
      'Código Fonte - Aion Web Port/frontend/index.html',
      'Documentos-Ferramentas-Utilidades/testes/fullscreen_audio_mobile_viewport_audit.test.js'
    ];

    for (const file of files) {
      const fullPath = path.join(REPO_ROOT, file);
      assert.ok(fs.existsSync(fullPath), `${file} must exist`);
      const text = fs.readFileSync(fullPath, 'utf-8');
      const match = emojiRegex.exec(text);
      assert.strictEqual(match, null, `File ${file} must contain 0 emojis, but found: ${match ? match[0] : ''}`);
    }
  });

});
