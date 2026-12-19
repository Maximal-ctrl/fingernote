/*
 * Service Worker von FingerNote: speichert alle Programmdateien auf dem Gerät,
 * damit die App sofort (und auch ohne Internet) startet. Notizen liegen NICHT hier, sondern
 * im App-Speicher (IndexedDB) – sie verlassen das Gerät nie (außer zur eigenen Google Drive).
 *
 * Schnellstart: Dateien kommen zuerst aus dem Gerätespeicher dieser Version. Eine neue Version
 * wird im Hintergrund komplett geladen und erst aktiviert, wenn die App es erlaubt
 * (Nachricht 'skip') – danach lädt die Seite neu. So mischen sich nie alte und neue Programmteile.
 * Bei jeder Veröffentlichung VERSION erhöhen.
 */
const VERSION = 'fingernote-v5.03';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css', 'css/glass.css', 'js/boot.js',
  'js/app.js', 'js/util.js', 'js/db.js', 'js/store.js', 'js/ink.js', 'js/shapes.js', 'js/tools.js',
  'js/ruler.js', 'js/rec3d.js', 'js/phasor.js', 'js/symed.js', 'js/importers.js', 'js/editor.js', 'js/plants.js', 'js/editor-ui.js', 'js/library.js', 'js/ui.js', 'js/icons.js',
  'js/pickers.js', 'js/pdfio.js', 'js/accounts.js', 'js/config.js', 'js/msnotes.js', 'js/gdrive.js', 'js/legal.js', 'js/friends.js', 'js/friends-ui.js', 'js/world.js', 'js/schematic.js', 'js/schem-symbols.js',
  'lib/pdf.min.js', 'lib/pdf.worker.min.js', 'lib/three.module.min.js', 'lib/OrbitControls.js', 'js/cab3d.js', 'js/cabwire.js', 'js/cabparts.js', 'js/sim.js', 'js/plant3d.js', 'js/fup.js', 'js/qetlib.js', 'js/circuits.js', 'js/audio.js', 'js/kop.js', 'js/calc.js', 'js/lupe.js', 'js/quiz.js', 'js/grafcet.js', 'js/grafcet-ed.js',
  'apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
];

self.addEventListener('install', (event) => {
  // cache: 'reload' umgeht den Browser-Zwischenspeicher – sonst landen alte Dateien im neuen Speicher
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const nav = req.mode === 'navigate';
    const hit = await cache.match(nav ? 'index.html' : req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    } catch (e) {
      return (nav && (await cache.match('./'))) || Response.error();
    }
  })());
});
