// ================================================================
//  SAMX — Service Worker v25.3.20
//  المالك: Smeer.S.A | المطور: SAMX Team
//  © 2026 SAMX - جميع الحقوق محفوظة
//  يعمل: Network-First للتنقل مع Fallback للكاش، Offline-First للأصول، Network-Only لـ /api/*
// ================================================================

const CACHE_VERSION = 'samx-v25.3.20';
const CACHE_STATIC = `${CACHE_VERSION}-static`;
const CACHE_RUNTIME = `${CACHE_VERSION}-runtime`;
const CACHE_EXPORT_TEMP = 'samx-export-temp';
const EXPORT_FILES_MAP = new Map();

// ⭐ v25.3.11: كافة أصول التشغيل الأساسية المحلية وتوليد الصور وخط الريال تُخزَّن مسبقاً عند التثبيت (Pure Offline-First)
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
  './seed-data.js',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './libs/dexie.min.js',
  './libs/vue.global.prod.js',
  './libs/chart.umd.min.js',
  './libs/html2canvas.min.js',
  './libs/cairo-base64.css',
  './libs/saudi-riyal-font.css',
  './libs/fonts/saudi-riyal/saudi_riyal.ttf',
  './libs/fonts/saudi-riyal/saudi_riyal_bold.ttf',
  './libs/i18n/index.js',
  './libs/i18n/ar.js',
  './libs/i18n/en.js',
  './libs/stats-engine.js',
];

// مكتبات التصدير والطباعة الثقيلة المحمّلة كسولاً — تُخزَّن في الخلفية بدون حجب التثبيت
const LAZY_ASSETS = [
  './libs/xlsx.bundle.js',
  './libs/html-to-image.min.js',
  './libs/jspdf.umd.min.js',
  './libs/jspdf.plugin.autotable.min.js',
  './libs/Amiri-Regular.ttf',
];

async function precacheLazyAssets() {
  try {
    const cache = await caches.open(CACHE_STATIC);
    await Promise.allSettled(
      LAZY_ASSETS.map(async (url) => {
        try {
          const existing = await cache.match(url, { ignoreSearch: true });
          if (!existing) {
            await cache.add(url);
          }
        } catch (err) {}
      })
    );
  } catch (e) {}
}

// دالة حماية مساحة التخزين من التضخم (Runtime Cache Limiter)
async function trimCache(cacheName, maxItems = 50) {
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
  console.log(`[SW] Installing ${CACHE_VERSION} (Streamlined Core Pre-cache)...`);
  self.skipWaiting();
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_STATIC);
      const results = await Promise.allSettled(
        STATIC_ASSETS.map(url =>
          cache.add(url).catch(err => {
            console.warn('[SW] Failed to cache:', url, err);
          })
        )
      );
      const failed = results.filter(r => r.status === 'rejected').length;
      if (failed > 0) {
        console.warn(`[SW] ${failed} / ${STATIC_ASSETS.length} assets failed to cache (proceeding anyway)`);
      } else {
        console.log(`[SW] ✅ All ${STATIC_ASSETS.length} core assets cached`);
      }
    })()
  );
});

// ================================================================
//  ACTIVATE
// ================================================================
self.addEventListener('activate', (event) => {
  console.log(`[SW] Activating ${CACHE_VERSION}...`);
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(key =>
            (key.startsWith('samx-') || key.startsWith('shiaka-')) &&
            key !== CACHE_STATIC &&
            key !== CACHE_RUNTIME &&
            key !== CACHE_EXPORT_TEMP
          )
          .map(key => {
            console.log('[SW] 🧹 Purging obsolete cache:', key);
            return caches.delete(key);
          })
      );
      await self.clients.claim();
      // تخزين خلفي غير حاجب لمكتبات التصدير الثقيلة لتعمل ميزة بطاقة اليوم وExcel وPDF دون إنترنت
      precacheLazyAssets().catch(() => {});
    })()
  );
});

// ================================================================
//  FETCH
// ================================================================
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (url.pathname.includes('/__samx_download__/')) {
    event.respondWith(handleExportDownload(url));
    return;
  }

  // 1. تجاوز قطعي لكافة طلبات الـ API والمزامنة لتمر مباشرة للشبكة بدون اعتراض أو كاش (Cache-Bypass)
  if (url.pathname.includes('/api/') || request.url.includes('/api/')) {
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

async function handleExportDownload(url) {
  try {
    const rawPart = (url.pathname.split('/__samx_download__/')[1] || '').split('?')[0];
    const id = decodeURIComponent(rawPart);
    if (id && EXPORT_FILES_MAP.has(id)) {
      const entry = EXPORT_FILES_MAP.get(id);
      return new Response(entry.blob, {
        status: 200,
        headers: {
          'Content-Type': entry.mimeType || 'image/png',
          'Content-Disposition': `attachment; filename="${entry.filename || 'SAMX-Daily-Report.png'}"`,
          'Cache-Control': 'no-store',
        },
      });
    }
    if (id) {
      const cache = await caches.open(CACHE_EXPORT_TEMP);
      const cached = await cache.match(`/__samx_download__/${id}`);
      if (cached) return cached;
    }
  } catch (e) {
    console.warn('[SW] handleExportDownload error:', e);
  }
  return new Response('Export file expired', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

// ================================================================
//  Same-origin handler
// ================================================================
async function handleSameOrigin(request) {
  const url = new URL(request.url);
  const isNavigation = request.mode === 'navigate' ||
                       request.destination === 'document' ||
                       (request.headers.get('accept') && request.headers.get('accept').includes('text/html'));

  // 1. طلبات فتح التطبيق والتنقل (PWA Launch / Navigation)
  // استراتيجية Network-First مع Cache Fallback إلى index.html
  if (isNavigation) {
    try {
      const networkResponse = await fetch(request);
      if (networkResponse && networkResponse.status === 200) {
        const clone = networkResponse.clone();
        caches.open(CACHE_STATIC).then(cache => {
          cache.put('/index.html', clone.clone()).catch(() => {});
          cache.put('./index.html', clone.clone()).catch(() => {});
          cache.put('/', clone).catch(() => {});
        }).catch(() => {});
        return networkResponse;
      }
    } catch (netErr) {
      // انقطاع الشبكة
    }

    const cachedPage = (await caches.match('/index.html')) ||
                       (await caches.match('./index.html')) ||
                       (await caches.match('/')) ||
                       (await caches.match('./')) ||
                       (await caches.match(request));

    if (cachedPage) {
      return cachedPage;
    }

    return offlineFallback(request);
  }

  // 2. كود التطبيق الأساسي (app.js و db.js و seed-data.js و stats-engine.js): استراتيجية Network-First صارمة
  // يضمن حصول كافة الهواتف على أحدث كود فور نشره بدون أن يعلق في الكاش القديم
  const isCoreScript = url.pathname.endsWith('app.js') || url.pathname.endsWith('db.js') || url.pathname.endsWith('seed-data.js') || url.pathname.endsWith('stats-engine.js');
  if (isCoreScript) {
    try {
      const networkResponse = await fetch(request);
      if (networkResponse && networkResponse.ok) {
        const ct = networkResponse.headers.get('content-type') || '';
        if (!ct.includes('text/html')) {
          const clone = networkResponse.clone();
          caches.open(CACHE_STATIC).then(cache => cache.put(request, clone)).catch(() => {});
          return networkResponse;
        }
      }
    } catch (netErr) {
      // offline — استخدام الكاش المخزن
    }
    const cached = (await caches.match(request)) || (await caches.match(request, { ignoreSearch: true }));
    if (cached) return cached;
    const fallback = await caches.match(url.pathname);
    if (fallback) return fallback;
  }

  // 3. باقي الأصول والملفات المحلية (Cache-First + Stale-While-Revalidate)
  const cached = (await caches.match(request)) || (await caches.match(request, { ignoreSearch: true }));

  if (cached) {
    fetch(request)
      .then(response => {
        if (response && response.ok) {
          const ct = response.headers.get('content-type') || '';
          const isScriptOrStyle = request.destination === 'script' || request.destination === 'style' || url.pathname.endsWith('.js') || url.pathname.endsWith('.css');
          if (isScriptOrStyle && ct.includes('text/html')) {
            console.warn('[SW] Shield: Blocked HTML caching for asset:', request.url);
            return;
          }
          caches.open(CACHE_RUNTIME).then(cache => cache.put(request, response.clone()));
        }
      })
      .catch(() => { /* offline — ignore */ });
    return cached;
  }

  try {
    const response = await fetch(request);
    if (response && response.ok) {
      const ct = response.headers.get('content-type') || '';
      const isScriptOrStyle = request.destination === 'script' || request.destination === 'style' || url.pathname.endsWith('.js') || url.pathname.endsWith('.css');
      if (isScriptOrStyle && ct.includes('text/html')) {
        console.warn('[SW] Shield: Server returned HTML for script/style. Refusing HTML response:', request.url);
        return new Response('// Asset not found (HTML refused)', {
          status: 404,
          headers: { 'Content-Type': 'application/javascript; charset=utf-8' }
        });
      }
      const clone = response.clone();
      caches.open(CACHE_RUNTIME).then(cache => {
        cache.put(request, clone);
        trimCache(CACHE_RUNTIME, 50);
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
      caches.open(CACHE_RUNTIME).then(cache => cache.put(request, clone));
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
  const url = new URL(request.url);
  const isNavigation = request.mode === 'navigate' ||
                       request.destination === 'document' ||
                       request.headers.get('accept')?.includes('text/html');

  if (isNavigation) {
    const html = (await caches.match('/index.html', { ignoreSearch: true })) ||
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
      '<p style="color:#94a3b8;margin:0 0 16px;">جاري تشغيل التطبيق...</p>' +
      '<button onclick="location.reload()" style="background:#d4a84b;color:#0b1220;border:none;padding:10px 20px;border-radius:8px;font-weight:bold;cursor:pointer;">إعادة المحاولة</button>' +
      '</div></body></html>',
      { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }

  if (request.destination === 'image') {
    return new Response('', {
      status: 503,
      headers: { 'Content-Type': 'image/svg+xml' }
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

  if (event.data.type === 'CACHE_EXPORT_FILE') {
    const id = String(event.data.id || `dl_${Date.now()}`).replace(/[^a-zA-Z0-9._-]/g, '_');
    const blob = event.data.blob;
    const rawName = String(event.data.filename || 'SAMX-Daily-Report.png');
    const safeFilename = rawName.replace(/["\\\r\n]/g, '_').replace(/[^a-zA-Z0-9._-]/g, '_') || 'SAMX-Daily-Report.png';
    if (!blob) {
      event.ports[0]?.postMessage({ ok: false, error: 'Missing blob' });
      return;
    }
    const mimeType = blob.type || 'image/png';
    EXPORT_FILES_MAP.set(id, { blob, filename: safeFilename, mimeType, createdAt: Date.now() });

    const persistPromise = caches.open(CACHE_EXPORT_TEMP).then(cache =>
      cache.put(
        `/__samx_download__/${id}`,
        new Response(blob, {
          status: 200,
          headers: {
            'Content-Type': mimeType,
            'Content-Disposition': `attachment; filename="${safeFilename}"`,
            'Cache-Control': 'no-store',
          },
        })
      )
    ).catch(() => {});

    if (typeof event.waitUntil === 'function') {
      event.waitUntil(persistPromise);
    }

    setTimeout(() => {
      EXPORT_FILES_MAP.delete(id);
      caches.open(CACHE_EXPORT_TEMP).then(cache => cache.delete(`/__samx_download__/${id}`)).catch(() => {});
    }, 120000);

    event.ports[0]?.postMessage({ ok: true, url: `./__samx_download__/${id}` });
    return;
  }

  if (event.data.type === 'CLEAR_ALL_CACHES') {
    EXPORT_FILES_MAP.clear();
    caches.keys().then(keys => Promise.all(keys.map(k => caches.delete(k)))).then(() => {
      event.ports[0]?.postMessage({ cleared: true });
    }).catch(() => {
      event.ports[0]?.postMessage({ cleared: false });
    });
  }
});

console.log(`[SW] ${CACHE_VERSION} loaded ✅`);
