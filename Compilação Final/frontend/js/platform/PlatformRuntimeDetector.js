// frontend/js/platform/PlatformRuntimeDetector.js
// Detects the exact host environment across all 4 supported runtimes:
//   1. desktop-web      (Standard Desktop Browser)
//   2. discord-activity (Discord Embedded App Activity iframe / SDK)
//   3. mobile-web       (Mobile Browser)
//   4. android-webview  (APK Android WebView native container)

export const PlatformRuntime = Object.freeze({
  DESKTOP_WEB: 'desktop-web',
  DISCORD_ACTIVITY: 'discord-activity',
  MOBILE_WEB: 'mobile-web',
  ANDROID_WEBVIEW: 'android-webview'
});

export function parseBrowserInfo(userAgent = '') {
  const ua = String(userAgent || '');
  const matchers = [
    { name: 'Edge', re: /EdgA?\/(\d+(?:\.\d+)?)/i },
    { name: 'Opera', re: /OPR\/(\d+(?:\.\d+)?)/i },
    { name: 'Chrome', re: /Chrome\/(\d+(?:\.\d+)?)/i },
    { name: 'Firefox', re: /Firefox\/(\d+(?:\.\d+)?)/i },
    { name: 'Safari', re: /Version\/(\d+(?:\.\d+)?).*Safari/i }
  ];
  for (const m of matchers) {
    const hit = m.re.exec(ua);
    if (hit) {
      return { name: m.name, version: hit[1], major: parseInt(hit[1], 10) || 0 };
    }
  }
  return { name: 'Unknown', version: '0', major: 0 };
}

export function detectPlatformRuntime(env = null) {
  const win = env?.window ?? (typeof window !== 'undefined' ? window : null);
  const nav = env?.navigator ?? (typeof navigator !== 'undefined' ? navigator : null);
  const loc = env?.location ?? win?.location ?? null;
  const ua = String(nav?.userAgent || '');
  const href = String(loc?.href || '');
  const host = String(loc?.hostname || '').toLowerCase();
  const search = String(loc?.search || '');
  const params = new URLSearchParams(search);

  const rawForced = String(params.get('platform') || params.get('runtime') || '').trim().toLowerCase().replace(/_/g, '-');
  const mobileFlag = String(params.get('mobile') || '').trim().toLowerCase();
  const aliasMap = {
    'desktop': PlatformRuntime.DESKTOP_WEB,
    'desktop-web': PlatformRuntime.DESKTOP_WEB,
    'discord': PlatformRuntime.DISCORD_ACTIVITY,
    'discord-activity': PlatformRuntime.DISCORD_ACTIVITY,
    'mobile': PlatformRuntime.MOBILE_WEB,
    'mobile-web': PlatformRuntime.MOBILE_WEB,
    'android': PlatformRuntime.ANDROID_WEBVIEW,
    'android-webview': PlatformRuntime.ANDROID_WEBVIEW
  };
  const forcedRuntime = aliasMap[rawForced] || ((mobileFlag === '1' || mobileFlag === 'true') ? PlatformRuntime.MOBILE_WEB : '');

  const hasAndroidBridge = Boolean(
    win?.AionAndroidWebView ||
    win?.AndroidWebViewBridge ||
    /AionWebViewAPK/i.test(ua) ||
    (/Android/i.test(ua) && /;\s*wv\)/i.test(ua))
  );

  const inIframe = (() => {
    try {
      return Boolean(win && win.self !== win.top);
    } catch {
      return true;
    }
  })();

  const isDiscordHost = Boolean(
    host.endsWith('.discordsays.com') ||
    host.endsWith('.discord.com') ||
    (params.has('frame_id') && params.has('instance_id')) ||
    Boolean(win?.DiscordSDK)
  );

  const hasTouch = Boolean(
    (nav && Number(nav.maxTouchPoints) > 0) ||
    (win && 'ontouchstart' in win) ||
    (win?.matchMedia?.('(pointer: coarse)')?.matches)
  );
  const isMobileUa = /Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile/i.test(ua);
  const viewportW = Number(win?.innerWidth || 1280);
  const viewportH = Number(win?.innerHeight || 720);
  const isCompactViewport = Math.min(viewportW, viewportH) <= 600 && Math.max(viewportW, viewportH) <= 1024;
  const isMobileTouch = Boolean(isMobileUa || (hasTouch && isCompactViewport));

  let runtime = PlatformRuntime.DESKTOP_WEB;
  if (Object.values(PlatformRuntime).includes(forcedRuntime)) {
    runtime = forcedRuntime;
  } else if (hasAndroidBridge) {
    runtime = PlatformRuntime.ANDROID_WEBVIEW;
  } else if (isDiscordHost) {
    runtime = PlatformRuntime.DISCORD_ACTIVITY;
  } else if (isMobileTouch) {
    runtime = PlatformRuntime.MOBILE_WEB;
  }

  const isMobile = runtime === PlatformRuntime.MOBILE_WEB || runtime === PlatformRuntime.ANDROID_WEBVIEW;
  const isDiscord = runtime === PlatformRuntime.DISCORD_ACTIVITY;
  const isAndroidWebView = runtime === PlatformRuntime.ANDROID_WEBVIEW;
  const preferMobileL10n = Boolean(isMobile || params.get('l10n')?.toUpperCase() === 'MOB');

  const deviceMemoryGb = (nav && Number.isFinite(Number(nav.deviceMemory)))
    ? Number(nav.deviceMemory)
    : null;
  const hardwareConcurrency = (nav && Number.isFinite(Number(nav.hardwareConcurrency)))
    ? Number(nav.hardwareConcurrency)
    : null;

  return {
    runtime,
    isDesktop: runtime === PlatformRuntime.DESKTOP_WEB,
    isMobile,
    isTouch: hasTouch || isMobile,
    isDiscord,
    isAndroidWebView,
    inIframe,
    preferMobileL10n,
    recommendedL10n: preferMobileL10n ? 'MOB' : 'BRA',
    supportsFullscreenApi: Boolean(!isDiscord && (typeof document !== 'undefined'
      ? (document.fullscreenEnabled || document.webkitFullscreenEnabled)
      : true)),
    browser: parseBrowserInfo(ua),
    deviceMemoryGb,
    hardwareConcurrency,
    viewport: { width: viewportW, height: viewportH },
    href
  };
}

export default detectPlatformRuntime;
