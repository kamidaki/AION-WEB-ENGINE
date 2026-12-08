// frontend/sw.js
// AION WEB PORT — Service Worker Cache & Offline-First Static Asset Accelerator (Release 1.3.0)
// Caches versioned WASM/JS/CSS/WGSL/UI assets on host origin for instant boot without client installation.

const CACHE_NAME = 'aion-web-engine-static-v1.3.0';
const CORE_SHELL_URLS = [
  '/',
  '/index.html',
  '/css/style.css?v=etapa8',
  '/js/app.js?v=etapa8',
  '/js/storage/AssetCache.js',
  '/js/storage/AssetPreloadManager.js',
  '/js/wasm/CryEngineWasmClient.js?v=etapa8',
  '/js/wasm/LevelEnvironmentHelpers.js',
  '/js/net/AionProtocolClient.js?v=etapa8',
  '/js/scene/AionScene.js?v=etapa8',
  '/js/scene/WorldStreamingManager.js?v=phase8',
  '/js/scene/streaming/TerrainCoverCtcDecoder.js',
  '/js/scene/NameplateCanvasRenderer.js',
  '/js/ui/CryUiRenderer.js?v=etapa8',
  '/js/ui/mobile/MobileSkillArcController.js',
  '/js/ui/mobile/MobileDialogAdapter.js',
  '/js/ui/mobile/MobileHudLayoutController.js',
  '/css/modules/mobile-aion-hud.css',
  '/css/modules/mobile-aion-dialogs.css'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.allSettled(CORE_SHELL_URLS.map((u) => cache.add(u))))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (!req || req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never cache dynamic control/telemetry/session/VFS range responses in SW cache;
  // OPFS handles multi-GB PAK slices directly with byte-range parity.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws/')) {
    return;
  }

  const isStaticExt = /\.(js|css|wasm|wgsl|png|ico|svg|json|html)$/i.test(url.pathname) || url.pathname === '/';
  if (!isStaticExt) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      try {
        const networkRes = await fetch(req);
        if (networkRes && networkRes.ok && networkRes.status === 200) {
          cache.put(req, networkRes.clone()).catch(() => {});
        }
        return networkRes;
      } catch {
        const cached = await cache.match(req);
        if (cached) return cached;
        throw new Error('Network unavailable and no cached entry');
      }
    })
  );
});
