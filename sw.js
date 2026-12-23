/* TotorTool – service worker: funzionamento offline e aggiornamenti.
   La riga VERSION cambia a ogni build: il browser vede un nuovo service worker,
   lo installa in attesa e la pagina mostra il banner "Nuova versione disponibile". */
const VERSION = '2026.12.24-10a8a83';
const CACHE = 'totortool-' + VERSION;
const ASSETS = ['./', './index.html', './manifest.webmanifest', './icon.svg', './icon-192.png', './icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS))); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('totortool-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', e => { if (e.data === 'skipWaiting') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(r => r || fetch(req).catch(() => req.mode === 'navigate' ? caches.match('./index.html') : Response.error())));
});
