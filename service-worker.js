const CACHE_NAME = 'timetrack-drive-v10-appearance';
const CORE = ['/', '/index.html', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/planner-core.js', '/planner-ui.js', '/planner.css', '/appearance.js', '/appearance.css'];
const STATIC_PATHS = new Set(CORE.slice(2));
const PUBLIC_CDN_ORIGINS = new Set([
  'https://cdn.tailwindcss.com',
  'https://cdn.jsdelivr.net',
  'https://cdnjs.cloudflare.com',
]);

function canCache(response, allowPublicCdnOpaque = false) {
  // Opaque bodies are allowed only for the explicitly allowlisted public CDN
  // assets below. Auth/API responses and all other redirects are never cached.
  if (response.redirected || response.type === 'opaqueredirect') return false;
  if (response.type === 'opaque') return allowPublicCdnOpaque;
  return response.ok && !/(?:no-store|private)/i.test(response.headers.get('Cache-Control') || '');
}

async function saveResponse(cache, key, response, isShell = false, allowPublicCdnOpaque = false) {
  if (!canCache(response, allowPublicCdnOpaque)) return;
  if (isShell && !(response.headers.get('Content-Type') || '').includes('text/html')) return;
  try { await cache.put(key, response.clone()); } catch (_) { /* Storage may be full. */ }
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(CORE.map(async path => {
      const response = await fetch(path, { cache: 'reload', credentials: 'same-origin' });
      await saveResponse(cache, path, response, path === '/' || path === '/index.html');
    }));
    if (!await cache.match('/') && !await cache.match('/index.html')) {
      throw new Error('Không tải được giao diện TimeTrack để dùng ngoại tuyến.');
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith('timetrack-') && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;

  // Authentication and Drive requests must always go directly to the network.
  // In particular, never substitute the app HTML for a failed OAuth/API request.
  if (sameOrigin && (url.pathname === '/api' || url.pathname.startsWith('/api/'))) return;

  const isShell = sameOrigin && (url.pathname === '/' || url.pathname === '/index.html');
  // Callback result pages can contain OAuth error/state parameters. Do not store them.
  if (isShell && url.search) return;

  if (isShell) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request, { cache: 'no-store' });
        await saveResponse(cache, '/index.html', response, true);
        return response;
      } catch (_) {
        return await cache.match('/index.html') || await cache.match('/') ||
          new Response('TimeTrack đang ngoại tuyến. Hãy kết nối mạng rồi mở lại.', {
            status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
      }
    })());
    return;
  }

  const isStatic = sameOrigin && STATIC_PATHS.has(url.pathname) && !url.search;
  const isPublicCdn = PUBLIC_CDN_ORIGINS.has(url.origin) &&
    ['script', 'style', 'font'].includes(request.destination);
  if (!isStatic && !isPublicCdn) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;
    let response;
    if (isPublicCdn) {
      // Request readable public assets so their success can be verified before
      // caching. A public CDN that denies CORS can still be saved for offline use.
      try { response = await fetch(request, { mode: 'cors', credentials: 'omit' }); }
      catch (_) { response = await fetch(request, { credentials: 'omit' }); }
    } else {
      response = await fetch(request);
    }
    await saveResponse(cache, request, response, false, isPublicCdn);
    return response;
  })());
});
