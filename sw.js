// RichterTours: Benachrichtigungen + Offline-Zwischenspeicher für die App selbst.
// Die Seite wird immer zuerst frisch geladen; nur wenn das Netz fehlt oder zu langsam ist,
// kommt der zuletzt gespeicherte Stand. Reisedaten speichert die App selbst (localStorage).
const SHELL = 'rt-shell-v6';
// Bibliothek und Schriften liegen auf der eigenen Seite (keine fremden Server)
const STATIC = [
  'vendor/supabase-js-2.49.4.js',
  'fonts/inter-latin-6ab57b.woff2', 'fonts/inter-latin-ext-b6db4a.woff2',
  'fonts/unbounded-latin-f2b2b2.woff2', 'fonts/unbounded-latin-ext-770696.woff2',
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => Promise.all([
    c.addAll(['./', 'manifest.webmanifest', 'icon-192.png']).catch(() => {}),
    ...STATIC.map(u => c.add(u).catch(() => {})),
  ])));
  self.skipWaiting();
});
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('rt-shell-') && k !== SHELL).map(k => caches.delete(k))))
    .then(() => self.clients.claim())
));

// Netz zuerst, nach 5 Sekunden oder bei Fehler der gespeicherte Stand
const netFirst = (req, key) => new Promise(resolve => {
  let done = false;
  const fromCache = () => caches.match(key || req).then(r => r || null);
  const t = setTimeout(() => fromCache().then(r => { if (r && !done) { done = true; resolve(r); } }), 5000);
  // no-cache: immer beim Server nachfragen (ETag), nie den 10-Minuten-Browser-Cache von GitHub Pages nehmen
  fetch(new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' })).then(res => {
    // Weiterleitung (z. B. auf eine neue Adresse): als echte Weiterleitung an den Browser geben, sonst zeigt er einen Fehler
    if (res && res.redirected) { clearTimeout(t); if (!done) { done = true; resolve(Response.redirect(res.url, 302)); } return; }
    if (res && res.ok) { const c = res.clone(); caches.open(SHELL).then(x => x.put(key || req, c)); }
    clearTimeout(t); if (!done) { done = true; resolve(res); }
  }).catch(() => {
    clearTimeout(t);
    fromCache().then(r => { if (!done) { done = true; resolve(r || Response.error()); } });
  });
});
// Gespeichert zuerst, im Hintergrund auffrischen (Bibliothek, Schriften)
const okRes = res => res && res.status === 200 && !/text\/html/i.test(res.headers.get('content-type') || '');
// Gespeichert zuerst; ohne gespeicherte Datei bis zu 3 Versuche (Seite wird gerade veröffentlicht)
const cacheFirst = req => caches.match(req).then(hit => {
  const get = async n => {
    let last = null;
    for (let i = 0; i < 3; i++) {
      try { const res = await fetch(i ? new Request(req.url + '?r=' + Date.now() + i) : req); last = res; if (okRes(res)) return res; } catch (_) {}
      if (n) break;
      await new Promise(r => setTimeout(r, 400));
    }
    return last || Response.error();
  };
  // Mit gespeicherter Datei: Hintergrund-Auffrischung (ein Versuch), Antwort sofort aus dem Speicher
  const net = get(!!hit).then(res => { if (okRes(res)) { const c = res.clone(); caches.open(SHELL).then(x => x.put(req, c)); } return res; });
  return hit || net;
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin === self.location.origin) {
    if (req.mode === 'navigate') return e.respondWith(netFirst(req, './'));
    if (/\.(png|webmanifest|html)$/.test(u.pathname)) return e.respondWith(netFirst(req));
    // Dateinamen enthalten Version/Prüfsumme und ändern sich nie → gespeichert zuerst
    if (/^\/(vendor|fonts)\//.test(u.pathname)) return e.respondWith(cacheFirst(req));
    return;
  }
  // Supabase, Wetter, Wartezeiten: nie zwischenspeichern
});

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'RichterTours', {
    body: d.body || '', icon: 'icon-192.png', data: { url: d.url || './' }, tag: d.tag
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data && e.notification.data.url || './', self.location.href).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if (c.url.startsWith(self.registration.scope)) return c.focus().then(w => (w || c).navigate(url));
    return self.clients.openWindow(url);
  }));
});
