/* GrupMate © 2026 John Justin C. Mesias. All rights reserved.
 * Makes GrupMate installable as an app. It does not store pages offline,
 * so students always get the newest version. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => { /* always use the network */ });
