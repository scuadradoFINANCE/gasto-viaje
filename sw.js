// Deja la app disponible sin internet. Al cambiar algún archivo, subí el número de versión.
const VERSION = 'gastos-v6';
const FILES = ['./', 'index.html', 'config.js', 'datos.js', 'estilos.css', 'manifest.webmanifest', 'lib/chart.js', 'lib/lucide.js', 'lib/inter.woff2', 'iconos/icono-180.png', 'iconos/icono-192.png', 'iconos/icono-512.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('gastos-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // Primero internet, para recibir las mejoras; si tarda o no hay, lo guardado.
  e.respondWith((async () => {
    const saved = await caches.match(e.request, { ignoreSearch: true });
    const fresh = fetch(e.request).then(async r => { if (r.ok) (await caches.open(VERSION)).put(e.request, r.clone()); return r; });
    if (!saved) return fresh;
    fresh.catch(() => {});
    return Promise.race([fresh.catch(() => saved), new Promise(ok => setTimeout(() => ok(saved), 2500))]);
  })());
});
