/* Smokies Live service worker: makes the app installable and opens it instantly, like a phone app.
   The page and app files open straight from the phone and refresh quietly behind (a new version shows on the next open, or right away with the "Update ready" note).
   Live data, map tile packs and accounts always go to the network. */
importScripts('sw-push.js'); // notifications
const V = 'smokies-v3'; // a new name clears every phone's old saved copy the moment this file updates
const SHELL = ['./', 'manifest.webmanifest', 'icons/icon-192.png', 'native.js', 'locals.css?v=2'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).catch(() => {}).then(() => self.skipWaiting())));
// on activate: drop older saved copies; a page that opened from one of them reloads once, so the fix reaches phones that had no update note yet
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => {
  const old = ks.filter(k => k !== V);
  return Promise.all(old.map(k => caches.delete(k))).then(() => self.clients.claim()).then(() => {
    if (old.some(k => /^smokies-v[12]$/.test(k))) return self.clients.matchAll({ type: 'window' }).then(cs => cs.forEach(c => c.navigate && c.navigate(c.url).catch(() => {})));
  });
})));
const put = (req, res) => { if (res && (res.ok || res.type === 'opaque')) { const copy = res.clone(); caches.open(V).then(c => c.put(req, copy)); } return res; };
// show the saved copy now and fetch a fresh one for next time; with nothing saved yet, wait for the network
// the refresh asks the server every time (no-cache), so the browser's own 10-minute cache can't hand back the old copy
const fromPhoneThenRefresh = (e, key, page) => e.respondWith(caches.match(key).then(hit => {
  const was = page && hit ? hit.clone().text() : null; // read the saved copy before it is handed to the page
  const net = fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then(res => {
    if (was && res.ok) { // the app page changed: save it, then tell the open app an update is ready
      const fresh = res.clone();
      Promise.all([was, fresh.text()]).then(([a, b]) => { if (a !== b) caches.open(V).then(c => c.put(key, new Response(b, { headers: res.headers }))).then(() => tellUpdate()); }).catch(() => {});
      return res;
    }
    return put(key, res);
  });
  if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
  return net;
}));
const tellUpdate = () => setTimeout(() => self.clients.matchAll({ type: 'window' }).then(cs => cs.forEach(c => c.postMessage({ smokiesUpdate: true }))), 1500);
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET' || r.headers.has('range')) return;
  const u = new URL(r.url);
  if (r.mode === 'navigate') { // the app page itself (a link with #post=… still opens the same page)
    if (u.origin === self.location.origin && /\/(index\.html)?$/.test(u.pathname) && !u.search) return fromPhoneThenRefresh(e, './', true);
    return;
  }
  if (/^(cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com)$/.test(u.hostname) || (u.origin === self.location.origin && /\/models\/nsfw\d+\//.test(u.pathname))) { // the photo-check model folder is versioned too // pinned library versions and fonts never change
    e.respondWith(caches.match(r).then(hit => hit || fetch(r).then(res => put(r, res))));
    return;
  }
  if (u.origin === self.location.origin && /\/(data\/glyphs\/|data\/search\.json|data\/manifest\.json|icons\/|[a-z]+\.(js|css)$|manifest\.webmanifest$)/.test(u.pathname) && !/\/sw\.js$/.test(u.pathname)) { // app files
    fromPhoneThenRefresh(e, r);
  }
});
