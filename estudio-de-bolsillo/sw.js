/* sw.js — service worker de Estudio de Bolsillo (app instalable y sin internet).
   tools/build.mjs lo copia a dist/sw.js y pone la versión en el marcador de VERSION (cambia con cada build).
   - La app (HTML): primero la red (con 3 s de espera como mucho) y, si no hay, la copia guardada.
   - Sonidos que se descargan (snd/*.mp3): primero la copia guardada; si falta, de la red, y se guarda.
     Usa la misma caché que la app («ebolsillo-snd», ver sounds/recorded.js): nunca se borra aquí.
   - Peticiones con Range, que no son GET o de otra web: no se tocan.
   - No toca las canciones (IndexedDB ni localStorage).
   - No se activa sola: la app avisa y, al tocar «Actualizar», manda 'skipWaiting'. */
const VERSION = 'b1d32c422541';
const APP = 'ebolsillo-app-', APP_CACHE = APP + VERSION, SND_CACHE = 'ebolsillo-snd';
/* se guarda solo index.html (estudio-de-bolsillo.html es idéntico: no se guarda dos veces, se sirve index.html si no hay red) */
const APP_FILES = ['index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'];

self.addEventListener('install', ev => {
  ev.waitUntil(caches.open(APP_CACHE).then(c => Promise.all(APP_FILES.map(f =>
    fetch(new Request(f, { cache: 'reload' })).then(r => { if (r.ok) return c.put(f, r); }).catch(() => {})))));
});
self.addEventListener('activate', ev => {
  ev.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith(APP) && k !== APP_CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('message', ev => { if (ev.data === 'skipWaiting') self.skipWaiting(); });

const isSnd = u => /\/snd\/[^/]+\.mp3$/.test(u.pathname);
const isPage = u => /\/(index\.html|estudio-de-bolsillo\.html)?$/.test(u.pathname);
const isApp = (req, u) => (req.mode === 'navigate' ? isPage(u) : APP_FILES.some(f => u.pathname.endsWith('/' + f)));

async function sndFirst(req) {
  let cache = null;
  try { cache = await caches.open(SND_CACHE); const hit = await cache.match(req, { ignoreSearch: true }); if (hit) return hit; } catch (e) { cache = null; }
  const r = await fetch(req);
  if (cache && r.ok && r.status === 200) { try { await cache.put(req, r.clone()); } catch (e) {} }   // cuota llena: se sirve igual
  return r;
}
async function netFirst(req, u) {
  const cache = await caches.open(APP_CACHE).catch(() => null);
  /* la app se guarda siempre como index.html (sea cual sea la dirección con que se abra) */
  const key = req.mode === 'navigate' ? 'index.html' : u.pathname;
  const net = fetch(req).then(r => {
    if (cache && r.ok && r.status === 200 && r.type === 'basic' && !r.redirected) cache.put(key, r.clone()).catch(() => {});   // cuota llena: se sirve igual
    return r;
  });
  const timeout = new Promise(res => setTimeout(res, 3000, null));
  const r = await Promise.race([net.catch(() => null), timeout]);
  if (r) return r;
  const hit = cache && await cache.match(key, { ignoreSearch: true });
  if (hit) return hit;
  return net;   // sin copia guardada: se espera a la red (o su error)
}
self.addEventListener('fetch', ev => {
  const req = ev.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  let u; try { u = new URL(req.url); } catch (e) { return; }
  if (u.origin !== self.location.origin) return;
  if (isSnd(u)) ev.respondWith(sndFirst(req));
  else if (isApp(req, u)) ev.respondWith(netFirst(req, u));
});
