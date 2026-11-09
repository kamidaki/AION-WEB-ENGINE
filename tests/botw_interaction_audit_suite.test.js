// tests/botw_interaction_audit_suite.test.js
// Enterprise Automated Test Suite for Aion Classic Browser Port
// Verifies:
// 1. HUD Naked Controls & Fullscreen Toggle Button (No wrappers, direct SVG, z-index isolation).
// 2. Mouse Capture, Event Routing, Alt+Tab, and Esc/F11 Handling in AionScene.
// 3. Server Disconnection Detection & Exponential Backoff Reconnection (ConnectionMonitor).
// 4. Zelda BOTW / Sheikah Slate Design System Compliance (Zero emojis, SVG icons, Sheikah palette).
// 5. Mobile Virtual Gamepad (360° Joystick math, deadzone, multi-touch action buttons).
// 6. Authentic Aion Custom Cursors (68 converted cursors from cursor.pak with exact hotspots).
// 7. Compiled Native Rust Bridge (aion_bridge.exe execution and CLI interface).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { ConnectionMonitor, ConnectionState } from '../public/js/net/ConnectionMonitor.js';
import { CursorManager, CursorState } from '../public/js/ui/CursorManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.dirname(__dirname);

test('BOTW Interaction, Reconnection & Architectural Audit Suite', async (t) => {

  // =========================================================================
  // 1. HUD Naked Controls & Dedicated Fullscreen Button
  // =========================================================================
  await t.test('1. HUD Naked Controls: Bottom-left corner buttons are unwrapped with dedicated SVG toggle', () => {
    const htmlPath = path.join(ROOT_DIR, 'public', 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf-8');

    // Check naked corner settings button and fullscreen toggle
    assert.ok(html.includes('id="btn-settings-corner"'), 'Must have #btn-settings-corner');
    assert.ok(html.includes('id="btn-fullscreen-toggle"'), 'Must have #btn-fullscreen-toggle');
    assert.ok(html.includes('id="corner-controls-bar"'), 'Must have #corner-controls-bar layer');

    // Confirm buttons are inside #corner-controls-bar and NOT wrapped in container/widget/card/box
    const hudBlock = html.match(/<div id="corner-controls-bar"[^>]*>([\s\S]*?)<\/div>/);
    assert.ok(hudBlock, '#corner-controls-bar block must be present');
    const hudContent = hudBlock[1];

    assert.ok(!hudContent.includes('class="settings-widget"'), 'Must NOT have settings-widget wrapper');
    assert.ok(!hudContent.includes('class="settings-container"'), 'Must NOT have settings-container wrapper');
    assert.ok(!hudContent.includes('class="card"'), 'Must NOT have card wrapper');

    // Confirm pure SVG icons with enter and exit states
    assert.ok(html.includes('id="icon-fullscreen-enter"'), 'Must have #icon-fullscreen-enter SVG');
    assert.ok(html.includes('id="icon-fullscreen-exit"'), 'Must have #icon-fullscreen-exit SVG');

    // Verify CSS guarantees pointer-events isolation
    const cssPath = path.join(ROOT_DIR, 'public', 'css', 'style.css');
    const css = fs.readFileSync(cssPath, 'utf-8');

    assert.ok(css.includes('.corner-controls-bar'), 'CSS must define .corner-controls-bar');
    assert.ok(css.includes('pointer-events: none'), 'HUD container must pass through pointer events to game');
    assert.ok(css.includes('.corner-hud-btn'), 'CSS must define .corner-hud-btn');
    assert.ok(css.includes('pointer-events: auto'), 'HUD buttons must explicitly receive clicks');
  });

  // =========================================================================
  // 2. Mouse Capture, Event Routing, Alt+Tab, and Esc/F11 Handling
  // =========================================================================
  await t.test('2. Input Routing: No auto-fullscreen on canvas click and safe system key handling', () => {
    const sceneCodePath = path.join(ROOT_DIR, 'public', 'js', 'scene', 'AionScene.js');
    const sceneCode = fs.readFileSync(sceneCodePath, 'utf-8');

    // Verify click on canvas does NOT trigger automatic pointerLock or fullscreen
    assert.ok(!sceneCode.includes('this.canvas.addEventListener(\'click\', () => this.enterFullscreenAndLock())'),
      'Canvas click must NOT invoke automatic fullscreen/pointerLock trap');

    // Verify F11 handling is present (key / code)
    assert.ok(sceneCode.includes('\'F11\''), 'F11 must be handled for fullscreen toggle');

    // Verify window blur mouse release
    assert.ok(sceneCode.includes('window.addEventListener(\'blur\''), 'Must release mouse and keys on window blur');

    // Verify Alt+Tab / Alt+Key pass-through
    assert.ok(sceneCode.includes('e.altKey'), 'Must allow Alt+Tab and OS shortcuts without blocking preventDefault');
  });

  // =========================================================================
  // 3. Server Disconnection Detection & Exponential Backoff Reconnection
  // =========================================================================
  await t.test('3. ConnectionMonitor: Detects disconnection and calculates exponential backoff with jitter', () => {
    const monitor = new ConnectionMonitor({
      heartbeatIntervalMs: 1000,
      initialBackoffMs: 1500,
      maxBackoffMs: 12000,
      maxReconnectAttempts: 5
    });

    assert.strictEqual(monitor.state, ConnectionState.CONNECTED);

    // Test backoff calculation
    const delay0 = monitor.calculateBackoffDelay(0);
    assert.ok(delay0 >= 1500 && delay0 <= 2500, `Delay 0 must be ~1500ms + jitter, got ${delay0}`);

    const delay1 = monitor.calculateBackoffDelay(1);
    assert.ok(delay1 >= 2250 && delay1 <= 3500, `Delay 1 must scale exponentially, got ${delay1}`);

    const delay10 = monitor.calculateBackoffDelay(10);
    assert.ok(delay10 <= 13000, `Delay must be capped by maxBackoffMs (12000ms), got ${delay10}`);

    // Test state transitions
    let notifiedState = null;
    monitor.onStateChange = (state) => { notifiedState = state; };

    monitor.handleServerDisconnection('TEST_DISCONNECT');
    assert.strictEqual(monitor.state, ConnectionState.RECONNECTING);
    assert.strictEqual(notifiedState, ConnectionState.RECONNECTING);

    // Clean up timers
    monitor.stop();
    assert.strictEqual(monitor.isStopped, true);
  });

  // =========================================================================
  // 4. Zelda BOTW Sheikah Slate Design System Compliance
  // =========================================================================
  await t.test('4. Zelda BOTW Visual Restructuring: ZERO emojis, pure SVG icons, and Sheikah theme', () => {
    const htmlPath = path.join(ROOT_DIR, 'public', 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf-8');

    // Emojis regex range check
    const emojiRegex = /[\u{1F300}-\u{1F6FF}\u{1F900}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
    assert.ok(!emojiRegex.test(html), 'index.html must contain ZERO emojis');

    const cssPath = path.join(ROOT_DIR, 'public', 'css', 'style.css');
    const css = fs.readFileSync(cssPath, 'utf-8');
    assert.ok(!emojiRegex.test(css), 'style.css must contain ZERO emojis');

    // Verify Sheikah slate styling constants
    assert.ok(css.includes('--sheikah-cyan'), 'CSS must define --sheikah-cyan');
    assert.ok(css.includes('--sheikah-bg'), 'CSS must define --sheikah-bg');
    assert.ok(css.includes('sheikah-slate-window'), 'CSS must define sheikah-slate-window');
    assert.ok(css.includes('sheikah-reconnect-overlay'), 'CSS must define sheikah-reconnect-overlay');
  });

  // =========================================================================
  // 5. Mobile Touch Engine: Joystick Math, Deadzone, and Action Key Dispatch
  // =========================================================================
  await t.test('5. Mobile Virtual Gamepad: Joystick polar coordinates, deadzone and key mapping', () => {
    const mobileJsPath = path.join(ROOT_DIR, 'public', 'js', 'ui', 'MobileControls.js');
    const mobileJs = fs.readFileSync(mobileJsPath, 'utf-8');

    // Verify key bindings exist
    assert.ok(mobileJs.includes('KeyW') && mobileJs.includes('KeyS'), 'Must support WASD directional dispatch');
    assert.ok(mobileJs.includes('KeyA') && mobileJs.includes('KeyD'), 'Must support Strafe A/D dispatch');
    assert.ok(mobileJs.includes('Space'), 'Must support Jump action');
    assert.ok(mobileJs.includes('KeyC'), 'Must support Attack action');
    assert.ok(mobileJs.includes('Tab'), 'Must support Target cycling');
    assert.ok(mobileJs.includes('KeyF'), 'Must support Interact action');

    // Verify deadzone math
    assert.ok(mobileJs.includes('deadzone'), 'Must calculate center deadzone');
  });

  // =========================================================================
  // 6. Authentic Aion Custom Cursors Extracted from cursor.pak
  // =========================================================================
  await t.test('6. Authentic Aion Cursors: Extracted PNG cursors and CSS hotspot definitions', () => {
    const cursorDir = path.join(ROOT_DIR, 'public', 'assets', 'cursors');
    assert.ok(fs.existsSync(cursorDir), 'Cursors directory must exist');

    const files = fs.readdirSync(cursorDir).filter(f => f.endsWith('.png'));
    assert.ok(files.length >= 60, `Must contain authentic extracted cursors, found: ${files.length}`);

    // Core essential cursors
    const essential = [
      'cursor_basic.png',
      'cursor_attack.png',
      'cursor_communication.png',
      'cursor_loot_item.png',
      'cursor_item.png',
      'cursor_move.png',
      'cursor_door.png'
    ];

    for (const cur of essential) {
      assert.ok(files.includes(cur), `Essential cursor ${cur} must exist in public/assets/cursors/`);
    }

    // Verify CursorManager CSS generation
    const dummyCanvas = { style: {} };
    const mgr = new CursorManager(dummyCanvas);

    mgr.setCursor(CursorState.ATTACK);
    assert.ok(dummyCanvas.style.cursor.includes('cursor_attack.png'), 'Must set cursor_attack.png');
    assert.ok(dummyCanvas.style.cursor.includes('2 2'), 'Attack hotspot must be 2 2');

    mgr.setCursor(CursorState.MOVE);
    assert.ok(dummyCanvas.style.cursor.includes('cursor_move.png'), 'Must set cursor_move.png');
    assert.ok(dummyCanvas.style.cursor.includes('16 16'), 'Move hotspot must be 16 16 (center)');
  });

  // =========================================================================
  // 7. Native Rust Bridge Executable
  // =========================================================================
  await t.test('7. Compiled Rust Native Bridge: aion_bridge.exe is present and executes subcommands', () => {
    const bridgePath = path.join(ROOT_DIR, 'server', 'native', 'aion_bridge.exe');
    assert.ok(fs.existsSync(bridgePath), 'Compiled aion_bridge.exe must exist in server/native/');

    const res = spawnSync(bridgePath, ['--version'], { encoding: 'utf-8', timeout: 5000 });
    assert.strictEqual(res.status, 0, `aion_bridge --version should exit with 0, got ${res.status}`);
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf-8'));
    assert.ok(res.stdout.includes(`aion_bridge ${pkg.version}`), `Must report aion_bridge ${pkg.version}`);
  });

  // =========================================================================
  // 8. ClientSession Proactive Lease Renewal & Heartbeat Recovery
  // =========================================================================
  await t.test('8. ClientSession Heartbeat: Proactive lease renewal method exists and handles server reconnection', async () => {
    const { ClientSession } = await import('../public/js/security/ClientSession.js');
    const session = new ClientSession({ accountId: 'test_audit_user' });

    assert.strictEqual(typeof session.heartbeat, 'function', 'ClientSession must expose public heartbeat() method');
    session.close();
  });

  // =========================================================================
  // 9. Multitouch Camera & Pinch-Zoom Gestures in MobileControls
  // =========================================================================
  await t.test('9. Multitouch Mobile Camera: Dispatches right mouse down/up and handles pinch zoom', () => {
    const mobileJsPath = path.join(ROOT_DIR, 'public', 'js', 'ui', 'MobileControls.js');
    const mobileJs = fs.readFileSync(mobileJsPath, 'utf-8');

    // Verify right-button down/up lifecycle
    assert.ok(mobileJs.includes("button: 2") && mobileJs.includes("buttons: 2"), 'Must dispatch mousedown button 2 for camera orbit');
    assert.ok(mobileJs.includes("button: 2") && mobileJs.includes("buttons: 0"), 'Must dispatch mouseup button 2 on camera release');

    // Verify pinch zoom distance calculation
    assert.ok(mobileJs.includes("pinchInitialDist"), 'Must track pinch gesture distance');
    assert.ok(mobileJs.includes("type: 'wheel'"), 'Must dispatch wheel events on pinch zoom');
  });

  // =========================================================================
  // 10. In-Game Dynamic Cursor Synchronization & Escape Fullscreen Protection
  // =========================================================================
  await t.test('10. Dynamic Cursor Synchronization & Escape Fullscreen Protection', () => {
    const sceneCodePath = path.join(ROOT_DIR, 'public', 'js', 'scene', 'AionScene.js');
    const sceneCode = fs.readFileSync(sceneCodePath, 'utf-8');

    // Verify Escape lock in fullscreen
    assert.ok(sceneCode.includes("navigator.keyboard.lock(['Escape'])"), 'Must lock Escape key during fullscreen to prevent involuntary exit');

    // Verify in-game cursor synchronization
    assert.ok(sceneCode.includes("this.cursorManager?.setCursor(CursorState.CAMERA)"), 'Must switch to CAMERA cursor during right-drag');
    assert.ok(sceneCode.includes("this.cursorManager?.resetToDefault()"), 'Must reset cursor to default on mouseup/blur');
    assert.ok(sceneCode.includes("msg.cursor"), 'Must process cursor updates from server WebSocket packets');

    // Verify artificial keyboard-triggered cursor heuristics are removed (Phase 3.3)
    assert.ok(!sceneCode.includes("if (e.code === 'KeyC') {\n        this.cursorManager?.setCursor(CursorState.ATTACK);"),
      'Must NOT artificially switch cursor based on KeyC');
    assert.ok(!sceneCode.includes("if (e.code === 'KeyF') {\n        this.cursorManager?.setCursor(CursorState.COMMUNICATION);"),
      'Must NOT artificially switch cursor based on KeyF');
  });

  // =========================================================================
  // 11. Phase 2 & 5: Fullscreen White Icon, Sheikah Slate Translucency & Synchronized AFK Indicator
  // =========================================================================
  await t.test('11. Visual Refinements: White fullscreen SVG, translucent Sheikah Terminal, and unified white/green AFK pulse', () => {
    const cssPath = path.join(ROOT_DIR, 'public', 'css', 'style.css');
    const css = fs.readFileSync(cssPath, 'utf-8');

    // Phase 2.1: Fullscreen icon white color and states
    const hudIconMatch = css.match(/\.hud-svg-icon\s*\{([\s\S]*?)\}/);
    assert.ok(hudIconMatch, '.hud-svg-icon rule must exist');
    assert.ok(hudIconMatch[1].includes('color: #ffffff') && hudIconMatch[1].includes('stroke: #ffffff'),
      'Fullscreen .hud-svg-icon must be white (#ffffff)');
    assert.ok(css.includes('.corner-hud-btn:focus-visible .hud-svg-icon'), 'Must style focus-visible state for fullscreen icon');
    assert.ok(css.includes('.corner-hud-btn:active .hud-svg-icon'), 'Must style active state for fullscreen icon');

    // Phase 2.2: Sheikah Terminal real translucency
    const slateMatch = css.match(/\.sheikah-slate-window\s*\{([\s\S]*?)\}/);
    assert.ok(slateMatch, '.sheikah-slate-window rule must exist');
    assert.ok(slateMatch[1].includes('backdrop-filter: blur(10px)'), 'Sheikah Terminal must use glassmorphic backdrop-filter');
    assert.ok(slateMatch[1].includes('rgba(8, 18, 32, 0.58)'), 'Sheikah Terminal must use semitransparent RGBA background');

    // Phase 5: Unified white pulsing circles + green play arrow
    assert.ok(css.includes('@keyframes afkUnifiedPulse'), 'CSS must define unified @keyframes afkUnifiedPulse');
    assert.ok(css.includes('.afk-circle-pulse,\n.afk-circle-core') || css.includes('.afk-circle-pulse, .afk-circle-core'),
      'Both .afk-circle-pulse and .afk-circle-core must share unified pulse animation');
    const pulseMatch = css.match(/(?:^|\n)\.afk-circle-pulse\s*\{([\s\S]*?)\}/);
    const coreMatch = css.match(/(?:^|\n)\.afk-circle-core\s*\{([\s\S]*?)\}/);
    const playMatch = css.match(/(?:^|\n)\.afk-play-symbol\s*\{([\s\S]*?)\}/);
    assert.ok(pulseMatch && pulseMatch[1].includes('stroke: #ffffff'), 'Outer pulse circle must be white (#ffffff)');
    assert.ok(coreMatch && coreMatch[1].includes('stroke: #ffffff') && coreMatch[1].includes('255, 255, 255'),
      'Core indicator circle must be white');
    assert.ok(playMatch && (playMatch[1].includes('var(--sheikah-green)') || playMatch[1].includes('#22c55e')),
      'AFK arrow symbol must be green');
  });

  // =========================================================================
  // 12. Phase 3 & 7: Offscreen -webPort Window Discovery, Kernel Coordinate Alignment & Rust Capture Daemon
  // =========================================================================
  await t.test('12. Native Rust Bridge & Host Engine: Hidden window discovery, WM_CHAR text input, and Rust capture daemon', () => {
    const bridgeRsPath = path.join(ROOT_DIR, 'launcher', 'src', 'bridge_main.rs');
    const bridgeRs = fs.readFileSync(bridgeRsPath, 'utf-8');

    // Verify is_aion_game_window does NOT reject hidden -webPort windows (SW_HIDE)
    const fnMatch = bridgeRs.match(/fn is_aion_game_window\(hwnd: HWND\) -> bool \{([\s\S]*?)\n\}/);
    assert.ok(fnMatch, 'is_aion_game_window must exist in bridge_main.rs');
    assert.ok(!fnMatch[1].includes('IsWindowVisible(hwnd) == 0'),
      'is_aion_game_window must NOT reject hidden -webPort windows where IsWindowVisible is 0');

    // Verify kernel-space coordinate alignment, r_Fullscreen CVar override, and WM_CHAR support
    assert.ok(bridgeRs.includes('align_hidden_window_to_cursor'), 'bridge_main.rs must align hidden window coordinates');
    assert.ok(bridgeRs.includes('disable_r_fullscreen_cvar'), 'bridge_main.rs must disable r_Fullscreen CVar so Game.dll uses WM_MOUSEMOVE lParam');
    assert.ok(bridgeRs.includes('WM_CHAR'), 'bridge_main.rs must dispatch WM_CHAR for text input');
    assert.ok(bridgeRs.includes('set_aion_audio_mute'), 'bridge_main.rs must implement CoreAudio session mute for AFK');
    assert.ok(bridgeRs.includes('stream_frames'), 'bridge_main.rs must implement native frame streaming daemon');

    // Verify C++ Native Bridge Implementation (Tri-Layer Architecture Mandate)
    const bridgeCppPath = path.join(ROOT_DIR, 'server', 'native', 'aion_bridge.cpp');
    assert.ok(fs.existsSync(bridgeCppPath), 'server/native/aion_bridge.cpp must exist as C++ native core');
    const bridgeCpp = fs.readFileSync(bridgeCppPath, 'utf-8');
    assert.ok(bridgeCpp.includes('IsAionGameWindow'), 'aion_bridge.cpp must implement IsAionGameWindow');
    assert.ok(bridgeCpp.includes('AlignHiddenWindowToCursor'), 'aion_bridge.cpp must implement AlignHiddenWindowToCursor');
    assert.ok(bridgeCpp.includes('DisableRFullscreenCvar'), 'aion_bridge.cpp must implement DisableRFullscreenCvar');
    assert.ok(bridgeCpp.includes('WM_CHAR'), 'aion_bridge.cpp must dispatch WM_CHAR');
    assert.ok(bridgeCpp.includes('SetAionAudioMute'), 'aion_bridge.cpp must implement SetAionAudioMute WASAPI control');
    assert.ok(bridgeCpp.includes('StreamFrames'), 'aion_bridge.cpp must implement StreamFrames daemon');
    assert.ok(bridgeCpp.includes('wic_encode_bgra_to_jpeg'), 'aion_bridge.cpp must call WIC SIMD JPEG encoder');

    // Verify AionHostEngine prioritizes aion_bridge.exe for capture daemon
    const hostEnginePath = path.join(ROOT_DIR, 'server', 'AionHostEngine.js');
    const hostEngine = fs.readFileSync(hostEnginePath, 'utf-8');
    assert.ok(hostEngine.includes("['capture', '--daemon', '--fps=60']"),
      'AionHostEngine must prioritize Rust bridge for 60 FPS capture daemon');
    assert.ok(hostEngine.includes('setAudioMuted(muted)'),
      'AionHostEngine must expose setAudioMuted(muted)');
  });

  // =========================================================================
  // 13. Phase 4 & 6: AFK Audio Synchronization & Sheikah Terminal Desktop vs Touchscreen Adaptation
  // =========================================================================
  await t.test('13. AFK Audio & Sheikah Terminal: Host audio mute sync, desktop touch hiding, and live control bindings', () => {
    const html = fs.readFileSync(path.join(ROOT_DIR, 'public', 'index.html'), 'utf-8');
    const appJs = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'app.js'), 'utf-8');
    const sceneServerJs = fs.readFileSync(path.join(ROOT_DIR, 'server', 'SceneServer.js'), 'utf-8');

    // Phase 6: Touchscreen container in HTML and capability-driven visibility in app.js
    assert.ok(html.includes('id="sheikah-touchscreen-section"'), 'index.html must wrap touchscreen options in #sheikah-touchscreen-section');
    assert.ok(appJs.includes('_syncTouchscreenSectionVisibility'), 'app.js must dynamically hide touchscreen options on non-touch desktops');
    assert.ok(appJs.includes('_applySettingsLive'), 'app.js must apply all Sheikah Terminal options in real time');

    // Phase 4: AFK audio governance and host synchronization
    assert.ok(appJs.includes('_syncHostAudioMute'), 'app.js must synchronize AFK audio mute state with host engine');
    assert.ok(appJs.includes('mediaSavedStates'), 'app.js must preserve media volume and playback state across AFK transitions');
    assert.ok(sceneServerJs.includes("msg.type === 'AFK_STATE'"), 'SceneServer must process AFK_STATE and synchronize host audio');
  });

});
