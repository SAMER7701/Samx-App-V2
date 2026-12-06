// ================================================================
//  SAMX — Service Worker v26.0.1
//  المالك: Smeer.S.A | المطور: SAMX Team
//  © 2026 SAMX - جميع الحقوق محفوظة
//  يعمل: Network-First للتنقل وملفات التطبيق الأساسية، Offline-First للأصول المضمنة
// ================================================================

const CACHE_VERSION = 'samx-v26.0.1';
const CACHE_STATIC = `${CACHE_VERSION}-static`;
const CACHE_RUNTIME = `${CACHE_VERSION}-runtime`;

// جميع أصول التطبيق الأساسية والمكتبات المحلية تُخزّن مسبقاً لضمان العمل 100% بدون إنترنت
const STATIC_ASSETS = [
  '/',
  '/index.html',
  './',
  './index.html',
  './manifest.json',
  './styles.css',
  './app.js',
  './db.js',
  './samx-logo.svg',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './seed-data.js',
  './libs/vue.global.prod.js',
  './libs/chart.umd.min.js',
  './libs/dexie.min.js',
  './libs/samx-math.js',
  './libs/xlsx.bundle.js',
  './libs/html-to-image.min.js',
  './libs/html2canvas.min.js',
  './libs/jspdf.umd.min.js',
  './libs/jspdf.plugin.autotable.min.js',
  './libs/Amiri-Regular.ttf',
  './libs/cairo-base64.css',
  './libs/saudi-riyal-font.css',
  './libs/i18n/ar.js',
  './libs/i18n/en.js',
  './libs/i18n/index.js',
];

async function trimCache(cacheName, maxItems = 60) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length > maxItems) {
      await cache.delete(keys[0]);
      await trimCache(cacheName, maxItems);
    }
  } catch (e) {}
}

// ================================================================
//  INSTALL
// ================================================================
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_STATIC);
      await Promise.allSettled(
        STATIC_ASSETS.map((url) =>
          cache.add(url).catch((err) => {
            console.warn('[SW] Failed to cache:', url, err);
          })
        )
      );
    })()
  );
});

// ================================================================
//  ACTIVATE
// ================================================================
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(
            (key) =>
              (key.startsWith('samx-') || key.startsWith('shiaka-')) &&
              key !== CACHE_STATIC &&
              key !== CACHE_RUNTIME
          )
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

// ================================================================
//  FETCH
// ================================================================
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // تجاوز قطعي لكافة طلبات الـ API والمصادقة والمزامنة بدون أي كاش
  if (url.pathname.startsWith('/api/') || url.pathname.includes('/api/')) {
    return;
  }

  if (request.method !== 'GET') return;
  if (!url.protocol.startsWith('http')) return;
  if (url.protocol === 'chrome-extension:') return;

  if (url.origin === location.origin) {
    event.respondWith(handleSameOrigin(request));
    return;
  }

  event.respondWith(handleCrossOrigin(request));
});

// ================================================================
//  Same-origin handler
// ================================================================
async function handleSameOrigin(request) {
  const url = new URL(request.url);
  const isNavigation =
    request.mode === 'navigate' ||
    request.destination === 'document' ||
    (request.headers.get('accept') && request.headers.get('accept').includes('text/html'));

  // 1. طلبات التنقل: Network-First مع Fallback إلى الكاش
  if (isNavigation) {
    try {
      const networkResponse = await fetch(request);
      if (networkResponse && networkResponse.status === 200) {
        const clone = networkResponse.clone();
        caches
          .open(CACHE_STATIC)
          .then((cache) => {
            cache.put('/index.html', clone.clone()).catch(() => {});
            cache.put('./index.html', clone.clone()).catch(() => {});
            cache.put('/', clone).catch(() => {});
          })
          .catch(() => {});
        return networkResponse;
      }
    } catch (netErr) {
      // Offline fallback below
    }

    const cachedPage =
      (await caches.match('/index.html', { ignoreSearch: true })) ||
      (await caches.match('./index.html', { ignoreSearch: true })) ||
      (await caches.match('/', { ignoreSearch: true })) ||
      (await caches.match('./', { ignoreSearch: true })) ||
      (await caches.match(request, { ignoreSearch: true }));

    if (cachedPage) return cachedPage;
    return offlineFallback(request);
  }

  // 2. سكربتات وأنماط التطبيق الأساسية: Network-First ثم الكاش مع تجاهل معاملات الإصدار (?v=)
  const isCoreAsset =
    url.pathname.endsWith('/app.js') ||
    url.pathname.endsWith('/styles.css') ||
    url.pathname.endsWith('/db.js') ||
    url.pathname.endsWith('/seed-data.js');

  if (isCoreAsset) {
    try {
      const networkResponse = await fetch(request);
      if (networkResponse && networkResponse.ok) {
        const ct = networkResponse.headers.get('content-type') || '';
        if (!ct.includes('text/html')) {
          const clone = networkResponse.clone();
          caches
            .open(CACHE_STATIC)
            .then((cache) => {
              cache.put(request, clone.clone()).catch(() => {});
              cache.put(url.pathname, clone).catch(() => {});
            })
            .catch(() => {});
          return networkResponse;
        }
      }
    } catch (netErr) {
      // Offline fallback below
    }
    const cachedCore =
      (await caches.match(request, { ignoreSearch: true })) ||
      (await caches.match(url.pathname, { ignoreSearch: true }));
    if (cachedCore) return cachedCore;
  }

  // 3. باقي الأصول والمكتبات المحلية: Cache-First + Stale-While-Revalidate
  const cached =
    (await caches.match(request, { ignoreSearch: true })) ||
    (await caches.match(url.pathname, { ignoreSearch: true }));

  if (cached) {
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const ct = response.headers.get('content-type') || '';
          const isScriptOrStyle =
            request.destination === 'script' ||
            request.destination === 'style' ||
            url.pathname.endsWith('.js') ||
            url.pathname.endsWith('.css');
          if (isScriptOrStyle && ct.includes('text/html')) return;
          caches.open(CACHE_RUNTIME).then((cache) => cache.put(request, response.clone()));
        }
      })
      .catch(() => {});
    return cached;
  }

  try {
    const response = await fetch(request);
    if (response && response.ok) {
      const ct = response.headers.get('content-type') || '';
      const isScriptOrStyle =
        request.destination === 'script' ||
        request.destination === 'style' ||
        url.pathname.endsWith('.js') ||
        url.pathname.endsWith('.css');
      if (isScriptOrStyle && ct.includes('text/html')) {
        return new Response('// Asset not found (HTML refused)', {
          status: 404,
          headers: { 'Content-Type': 'application/javascript; charset=utf-8' },
        });
      }
      const clone = response.clone();
      caches.open(CACHE_RUNTIME).then((cache) => {
        cache.put(request, clone);
        trimCache(CACHE_RUNTIME, 60);
      });
    }
    return response;
  } catch (err) {
    return offlineFallback(request);
  }
}

// ================================================================
//  Cross-origin handler
// ================================================================
async function handleCrossOrigin(request) {
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      const clone = response.clone();
      caches.open(CACHE_RUNTIME).then((cache) => cache.put(request, clone));
    }
    return response;
  } catch (err) {
    const cached = await caches.match(request, { ignoreSearch: true });
    if (cached) return cached;
    return new Response('', { status: 503, statusText: 'Offline' });
  }
}

// ================================================================
//  Offline fallback
// ================================================================
async function offlineFallback(request) {
  const isNavigation =
    request.mode === 'navigate' ||
    request.destination === 'document' ||
    request.headers.get('accept')?.includes('text/html');

  if (isNavigation) {
    const html =
      (await caches.match('/index.html', { ignoreSearch: true })) ||
      (await caches.match('./index.html', { ignoreSearch: true })) ||
      (await caches.match('/', { ignoreSearch: true })) ||
      (await caches.match('./', { ignoreSearch: true }));
    if (html) return html;
    return new Response(
      '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8">' +
        '<meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<title>SAMX</title></head>' +
        '<body style="background:#0b1220;color:#e6c074;font-family:system-ui,sans-serif;' +
        'display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;' +
        'text-align:center;padding:20px;">' +
        '<div><h1 style="font-size:48px;margin:0 0 12px;">🏢</h1>' +
        '<h2 style="color:#fff;margin:0 0 8px;">SAMX</h2>' +
        '<p style="color:#94a3b8;margin:0 0 16px;">تعذر الاتصال — يرجى المحاولة عند عودة الشبكة</p>' +
        '<button onclick="location.reload()" style="background:#d4a84b;color:#0b1220;border:none;padding:10px 20px;border-radius:8px;font-weight:bold;cursor:pointer;">إعادة المحاولة</button>' +
        '</div></body></html>',
      { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }

  if (request.destination === 'image') {
    return new Response('', {
      status: 503,
      headers: { 'Content-Type': 'image/svg+xml' },
    });
  }

  return new Response('', { status: 503, statusText: 'Offline' });
}

// ================================================================
//  MESSAGES
// ================================================================
self.addEventListener('message', (event) => {
  if (!event.data) return;

  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }

  if (event.data.type === 'GET_VERSION') {
    event.ports[0]?.postMessage({ version: CACHE_VERSION });
  }

  if (event.data.type === 'CLEAR_RUNTIME_CACHE') {
    caches.delete(CACHE_RUNTIME).then(() => {
      event.ports[0]?.postMessage({ cleared: true });
    });
  }

  if (event.data.type === 'CLEAR_ALL_CACHES') {
    caches
      .keys()
      .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
      .then(() => {
        event.ports[0]?.postMessage({ cleared: true });
      })
      .catch(() => {
        event.ports[0]?.postMessage({ cleared: false });
      });
  }
});
