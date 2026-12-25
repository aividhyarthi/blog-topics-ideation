// Minimal service worker: makes the site installable. Nothing is cached, so
// pages and rankings always come fresh from the network.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
