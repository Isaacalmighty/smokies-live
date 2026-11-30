/* Smokies Live service worker: makes the app installable and opens it instantly, like a phone app.
   The page and app files open straight from the phone and refresh quietly behind (a new version shows on the next open).
   Live data, map tile packs and accounts always go to the network. */
importScripts('sw-push.js'); // notifications
const V = 'smokies-v2';
const SHELL = ['./', 'manifest.webmanifest', 'icons/icon-192.png', 'native.js', 'locals.css?v=2'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())));
const put = (req, res) => { if (res && (res.ok || res.type === 'opaque')) { const copy = res.clone(); caches.open(V).then(c => c.put(req, copy)); } return res; };
// show the saved copy now and fetch a fresh one for next time; with nothing saved yet, wait for the network
const fromPhoneThenRefresh = (e, key) => e.respondWith(caches.match(key).then(hit => {
  const net = fetch(e.request).then(res => put(key, res));
  if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
  return net;
}));
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET' || r.headers.has('range')) return;
  const u = new URL(r.url);
  if (r.mode === 'navigate') { // the app page itself (a link with #post=… still opens the same page)
    if (u.origin === self.location.origin && /\/(index\.html)?$/.test(u.pathname) && !u.search) return fromPhoneThenRefresh(e, './');
    return;
  }
  if (/^(cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com)$/.test(u.hostname)) { // pinned library versions and fonts never change
    e.respondWith(caches.match(r).then(hit => hit || fetch(r).then(res => put(r, res))));
    return;
  }
  if (u.origin === self.location.origin && /\/(data\/glyphs\/|data\/search\.json|data\/manifest\.json|icons\/|[a-z]+\.(js|css)$|manifest\.webmanifest$)/.test(u.pathname) && !/\/sw\.js$/.test(u.pathname)) { // app files
    fromPhoneThenRefresh(e, r);
  }
});
