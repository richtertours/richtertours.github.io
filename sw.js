// RichterTours: Benachrichtigungen + Offline-Zwischenspeicher für die App selbst.
// Die Seite wird immer zuerst frisch geladen; nur wenn das Netz fehlt oder zu langsam ist,
// kommt der zuletzt gespeicherte Stand. Reisedaten speichert die App selbst (localStorage).
const SHELL = 'rt-shell-v3';
const CDN = [
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/dist/umd/supabase.js',
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => Promise.all([
    c.addAll(['./', 'manifest.webmanifest', 'icon-192.png']).catch(() => {}),
    ...CDN.map(u => c.add(new Request(u, { mode: 'cors' })).catch(() => {})),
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
const cacheFirst = req => caches.match(req).then(hit => {
  const net = fetch(req).then(res => { if (res && (res.ok || res.type === 'opaque')) { const c = res.clone(); caches.open(SHELL).then(x => x.put(req, c)); } return res; });
  return hit || net;
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin === self.location.origin) {
    if (req.mode === 'navigate') return e.respondWith(netFirst(req, './'));
    if (/\.(png|webmanifest|html)$/.test(u.pathname)) return e.respondWith(netFirst(req));
    return;
  }
  if (u.hostname === 'cdn.jsdelivr.net' || u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com') {
    e.respondWith(cacheFirst(req));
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
