/* Smokies Live notifications, loaded by sw.js. Shows a notification when one arrives
   (even with the app closed) and opens the right place when it is tapped. */
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : '' }; }
  const base = self.registration.scope;
  const opts = { body: d.body || '', icon: base + 'icons/icon-192.png', badge: base + 'icons/badge-96.png', data: { url: d.url || '' }, vibrate: [90, 50, 90] };
  if (d.tag) { opts.tag = d.tag; opts.renotify = true; } // a second message in the same chat replaces the first
  e.waitUntil(self.registration.showNotification(d.title || 'Smokies Live', opts));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const hash = (e.notification.data && e.notification.data.url) || '';
  const scope = self.registration.scope;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => {
    const w = ws.find(c => c.url.startsWith(scope));
    if (w) { if (hash) w.postMessage({ smokiesOpen: hash }); return w.focus(); }
    return self.clients.openWindow(scope + hash);
  }));
});
