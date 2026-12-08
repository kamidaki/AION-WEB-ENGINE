import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PlatformRuntime,
  detectPlatformRuntime
} from '../../Código Fonte - Aion Web Port/frontend/js/platform/PlatformRuntimeDetector.js';
import { DiscordActivityBridge } from '../../Código Fonte - Aion Web Port/frontend/js/platform/DiscordActivityBridge.js';
import { AndroidWebViewBridge } from '../../Código Fonte - Aion Web Port/frontend/js/platform/AndroidWebViewBridge.js';
import { evaluateBrowserCompatibility } from '../../Código Fonte - Aion Web Port/frontend/js/app/BrowserCompatibilityGate.js';
import { GraphicsProfileManager } from '../../Código Fonte - Aion Web Port/frontend/js/config/GraphicsProfileManager.js';
import { fullscreenAfkMethods } from '../../Código Fonte - Aion Web Port/frontend/js/app/FullscreenAfkController.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..', '..', 'Código Fonte - Aion Web Port');

test('Fase 4 (Etapa 9) - BrowserCompatibilityGate approves WebGPU/WebGL2 and rejects WebGL1-only or missing WASM before boot', () => {
  const desktopEnv = {
    navigator: { userAgent: 'Mozilla/5.0 Chrome/126.0.0.0', deviceMemory: 8, hardwareConcurrency: 8, maxTouchPoints: 0 },
    location: { hostname: 'localhost', href: 'http://localhost:3000/', search: '' },
    window: { innerWidth: 1920, innerHeight: 1080 }
  };

  const gpuOk = evaluateBrowserCompatibility({ webgpuAvailable: true, webgl2Available: true }, desktopEnv);
  assert.equal(gpuOk.compatible, true);
  assert.equal(gpuOk.graphicsTier, 'webgpu');
  assert.equal(gpuOk.blockers.length, 0);

  const gl2Ok = evaluateBrowserCompatibility({ webgpuAvailable: false, webgl2Available: true }, desktopEnv);
  assert.equal(gl2Ok.compatible, true);
  assert.equal(gl2Ok.graphicsTier, 'webgl2');
  assert.ok(gl2Ok.warnings.some((w) => w.code === 'WEBGPU_FALLBACK_WEBGL2'));

  // Strictly reject WebGL 1 / missing WebGL 2
  const gl1Blocked = evaluateBrowserCompatibility({ webgpuAvailable: false, webgl2Available: false }, desktopEnv);
  assert.equal(gl1Blocked.compatible, false);
  assert.equal(gl1Blocked.graphicsTier, 'unsupported');
  assert.ok(gl1Blocked.blockers.some((b) => b.code === 'GRAPHICS_UNSUPPORTED'));

  // Strictly reject missing WebAssembly
  const wasmBlocked = evaluateBrowserCompatibility(
    { webgpuAvailable: true, webgl2Available: true },
    { ...desktopEnv, wasmAvailable: false }
  );
  assert.equal(wasmBlocked.compatible, false);
  assert.ok(wasmBlocked.blockers.some((b) => b.code === 'WASM_UNSUPPORTED'));
});

test('Fase 4 (Etapa 9) - PlatformRuntimeDetector & Discord/Android bridges identify all 4 environments accurately', () => {
  const desktop = detectPlatformRuntime({
    navigator: { userAgent: 'Mozilla/5.0 Chrome/126.0', maxTouchPoints: 0 },
    location: { hostname: 'localhost', search: '', href: 'http://localhost:3000/' },
    window: { innerWidth: 1920, innerHeight: 1080 }
  });
  assert.equal(desktop.runtime, PlatformRuntime.DESKTOP_WEB);
  assert.equal(desktop.preferMobileL10n, false);
  assert.equal(desktop.recommendedL10n, 'BRA');

  const discord = detectPlatformRuntime({
    navigator: { userAgent: 'Mozilla/5.0 Chrome/126.0', maxTouchPoints: 0 },
    location: { hostname: '12345.discordsays.com', search: '?frame_id=f1&instance_id=i1', href: 'https://12345.discordsays.com/.proxy/' },
    window: { innerWidth: 1280, innerHeight: 720 }
  });
  assert.equal(discord.runtime, PlatformRuntime.DISCORD_ACTIVITY);
  const dBridge = new DiscordActivityBridge(discord);
  dBridge.init({ location: { pathname: '/.proxy/', search: '?frame_id=f1&instance_id=i1' }, window: {} });
  assert.equal(dBridge.resolveApiPath('/api/status'), '/.proxy/api/status');
  assert.equal(dBridge.resolveWsUrl('wss://12345.discordsays.com/ws/aion'), 'wss://12345.discordsays.com/.proxy/ws/aion');

  const mobileWeb = detectPlatformRuntime({
    navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari/537.36', maxTouchPoints: 5 },
    location: { hostname: 'play.example.com', search: '', href: 'https://play.example.com/' },
    window: { innerWidth: 844, innerHeight: 390 }
  });
  assert.equal(mobileWeb.runtime, PlatformRuntime.MOBILE_WEB);
  assert.equal(mobileWeb.preferMobileL10n, true);
  assert.equal(mobileWeb.recommendedL10n, 'MOB');

  let immersiveCalled = false;
  let orientSet = '';
  let paused = false;
  const androidWin = {
    innerWidth: 915,
    innerHeight: 412,
    AionAndroidWebView: {
      enterImmersiveMode: () => { immersiveCalled = true; },
      setOrientation: (o) => { orientSet = o; }
    }
  };
  const androidInfo = detectPlatformRuntime({
    navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14; wv) AionWebViewAPK/1.0', maxTouchPoints: 5 },
    location: { hostname: 'play.example.com', search: '', href: 'https://play.example.com/' },
    window: androidWin
  });
  assert.equal(androidInfo.runtime, PlatformRuntime.ANDROID_WEBVIEW);
  assert.equal(androidInfo.preferMobileL10n, true);
  const aBridge = new AndroidWebViewBridge(androidInfo);
  aBridge.init({ onPause: () => { paused = true; } }, { window: androidWin });
  assert.equal(immersiveCalled, true);
  assert.equal(orientSet, 'landscape');
  androidWin.__aionAndroidLifecycle.onAppPause();
  assert.equal(paused, true);
});

test('Fase 4 (Etapa 8) - External corner controls hidden, intrusive AFK overlay disabled in-world, real Options Graphics applied', () => {
  const shellCss = fs.readFileSync(path.join(ROOT_DIR, 'frontend', 'css', 'modules', 'shell-controls.css'), 'utf8');
  assert.ok(shellCss.includes('#corner-controls-bar'), 'shell-controls.css must explicitly suppress #corner-controls-bar');
  assert.ok(shellCss.includes('display: none !important;'), 'corner controls must stay hidden');

  // AFK overlay must never dim/pause active gameplay unless explicitly forced
  let paused = false;
  const appStub = {
    isAfk: false,
    afkEnabled: false,
    afkOverlayForced: false,
    _worldTransitionInProgress: false,
    cryUi: { _currentScreenMode: 'in_world' },
    scene: { pauseRendering: () => { paused = true; } },
    isFullscreen: () => false
  };
  fullscreenAfkMethods._enterAfk.call(appStub);
  assert.equal(appStub.isAfk, false);
  assert.equal(paused, false);

  // Real GraphicsProfileManager controls propagate to scene & backend
  const gpm = new GraphicsProfileManager({ storage: null });
  gpm.selectPreset('HIGH');
  gpm.setCustomOption('renderScale', 0.8);
  gpm.setCustomOption('shadows', false);
  gpm.setCustomOption('postProcess', 'standard');
  gpm.setCustomOption('particleDensity', 0.35);
  gpm.setCustomOption('viewDistance', 460);
  gpm.setCustomOption('anisotropy', 4);

  let lodCalled = false;
  const sceneStub = {
    setGraphicsQuality: (q) => { sceneStub.q = q; },
    setRenderScale: (rs) => { sceneStub.rs = rs; },
    vfxSystem: { particleDensity: 1.0 },
    visibilityCuller: { maxDrawDistance: 1400 },
    charLodManager: { setLODDistances: () => { lodCalled = true; } },
    lighting: { fogDensity: 0.002 }
  };
  const backendStub = { maxAnisotropy: 16 };
  gpm.applyToScene(sceneStub, backendStub);

  assert.equal(sceneStub.rs, 0.8);
  assert.equal(sceneStub.shadowsEnabled, false);
  assert.equal(sceneStub.postProcessEnabled, false);
  assert.equal(sceneStub.vfxSystem.particleDensity, 0.35);
  assert.equal(sceneStub.visibilityCuller.maxDrawDistance, 460);
  assert.equal(backendStub.maxAnisotropy, 4);
  assert.equal(lodCalled, true);
});
