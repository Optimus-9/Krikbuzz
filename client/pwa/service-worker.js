// CACHE_NAME and PRECACHE are injected by the Vite build plugin.
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(PRECACHE.map(path => new Request(path, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('krikbuzz-shell-') && key !== CACHE_NAME) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || /^\/(?:api|ws)(?:\/|$)/.test(url.pathname)) return;
  // Never cache auth, chat, predictions, API responses or WebSocket traffic.
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request, { signal: AbortSignal.timeout(6000) });
        if (response.ok) return response;
      } catch { /* use the coherent precached build */ }
      return (await (await caches.open(CACHE_NAME)).match('/index.html')) || new Response('Krikbuzz is offline. Connect once to download the app shell.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    })());
  } else if (PRECACHE.includes(url.pathname)) {
    event.respondWith((async () => (await (await caches.open(CACHE_NAME)).match(url.pathname)) || fetch(request))());
  }
});
self.addEventListener('push', event => {
  event.waitUntil((async () => {
    let data;
    try { data = event.data?.json(); } catch { return; }
    if (!data || !Number.isSafeInteger(data.seq) || typeof data.body !== 'string') return;
    await self.registration.showNotification('Wicket! Krikbuzz Live', {
      body: data.body.slice(0,240), icon: '/icon-192.png', badge: '/icon-192.png', tag: `krikbuzz-wicket-${data.seq}`,
      data: { path: '/' },
    });
  })());
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const match = windows.find(client => new URL(client.url).origin === self.location.origin);
    if (match) return match.focus();
    return self.clients.openWindow('/');
  })());
});
