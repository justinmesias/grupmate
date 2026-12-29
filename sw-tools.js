/* GrupMate © 2026 John Justin C. Mesias. All rights reserved.
 * Lets NameWheel, CodeName and QuizBee open without internet after the first visit. It looks after those pages only.
 * Live sessions keep using sw.js, which always uses the network. */
const CACHE = 'grupmate-tools-v1';
// Save the page and everything it uses during the first visit.
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil((async () => {
    const c = await caches.open(CACHE), page = self.registration.scope;
    const r = await fetch(page, { cache: 'reload' }); if (!r.ok) return;
    const html = await r.clone().text(); await c.put(page, r);
    const files = [...html.matchAll(/(?:src|href)="((?:js|css|img)\/[^"]+|https:\/\/fonts\.googleapis[^"]+css2[^"]+)"/g)].map((m) => new URL(m[1].replace(/&amp;/g, '&'), page)).concat(new URL('./img/logo.png', page));
    await Promise.all(files.map(async (u) => { try { const f = await fetch(u); if (f.ok) await c.put(u.origin === location.origin ? u.origin + u.pathname : u.href, f); } catch (err) { /* saved on the next visit */ } }));
  })().catch(() => {}));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
// Newest copy first; the saved copy only when there is no connection.
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  const mine = u.origin === location.origin, font = /^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname) || (u.hostname === 'cdn.jsdelivr.net' && u.pathname.startsWith('/npm/katex@'));
  if (e.request.method !== 'GET' || !(mine || font) || u.searchParams.has('check')) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE), key = mine ? u.origin + u.pathname : e.request.url;
    try {
      const r = await fetch(e.request);
      if (r.ok || r.type === 'opaque') e.waitUntil(c.put(key, r.clone()));
      return r;
    } catch (err) { const old = await c.match(key); if (old) return old; throw err; }
  })());
});
