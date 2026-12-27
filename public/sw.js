// Service worker: the app from the cache (instant start, also offline), push notifications, notification clicks.
// V is written by scripts/version.mjs. A new version is fetched as a whole and only then takes over; app.js reloads at a quiet moment.
const V = '781006d4aa';
const CACHE = 'ntd-' + V;
const FILES = ['/css/app.css', '/js/app.js', '/js/parse.js', '/js/rules.js', '/js/habits.js', '/js/plan.js', '/js/notes.js', '/js/icons.js'].map((u) => `${u}?v=${V}`);
const ICONS = ['/manifest.webmanifest', '/icons/logo-v5.png', '/icons/icon-v5-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const get = async (u) => { // cache: 'reload' = past the HTTP cache
      const res = await fetch(new Request(u, { cache: 'reload' }));
      if (!res.ok || res.redirected) throw new Error(`${u}: ${res.status}`);
      return [u, res];
    };
    const page = await get('/');
    // while a deploy is spreading, a server may still answer with the old page: fail then, the next check tries again
    if (!(await page[1].clone().text()).includes(`?v=${V}`)) throw new Error('old page');
    const all = [page, ...await Promise.all([...FILES, ...ICONS].map(get))], cache = await caches.open(CACHE);
    await Promise.all(all.map(([u, res]) => cache.put(u, res)));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.registration.navigationPreload?.disable().catch(() => {}); // earlier versions had it on
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  const page = req.mode === 'navigate' && ['/', '/index.html'].includes(url.pathname);
  if (!page && (req.mode === 'navigate' || !/^\/(css|js|icons)\/|^\/manifest\.webmanifest$/.test(url.pathname))) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE), hit = await cache.match(page ? '/' : req);
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res.ok && !res.redirected && url.pathname.startsWith('/icons/')) event.waitUntil(cache.put(req, res.clone()));
      return res;
    } catch (err) { // offline with a page from another version: better its successor than nothing
      const near = await cache.match(req, { ignoreSearch: true });
      if (near) return near;
      throw err;
    }
  })());
});

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: event.data?.text() || 'Erinnerung' }; }
  event.waitUntil(Promise.all([
    self.registration.showNotification(data.title || 'Erinnerung', {
      body: data.body || '',
      tag: data.tag,
      renotify: !!data.tag,
      icon: '/icons/icon-v5-192.png',
      badge: '/icons/badge-72.png',
      timestamp: Date.now(),
      data: { url: data.url || '/' },
    }),
    typeof data.badge === 'number' && self.navigator.setAppBadge
      ? (data.badge ? self.navigator.setAppBadge(data.badge) : self.navigator.clearAppBadge()).catch(() => {})
      : null,
  ]));
});

// The browser rotated the subscription (expired / key change): subscribe again and tell the server,
// so reminders keep arriving even if the app is not opened.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    try {
      const key = event.oldSubscription?.options?.applicationServerKey
        || (await (await fetch('/api/push/key', { credentials: 'include' })).json()).key;
      const sub = event.newSubscription || (await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
      await fetch('/api/push/subscribe', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...sub.toJSON(), device: 'erneuert', replaces: event.oldSubscription?.endpoint || null }),
      });
    } catch { /* next app start re-subscribes */ }
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).origin === self.location.origin) {
        await c.focus();
        c.navigate ? c.navigate(url) : c.postMessage({ url });
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
