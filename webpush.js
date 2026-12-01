/* Smokies Live: notifications from the website itself (no app store needed).
   Works in Chrome, Edge, Firefox and Samsung Internet on Android and computers, and on iPhone/iPad
   once Smokies Live is added to the Home Screen (iOS 16.4+). The store app uses native.js instead.
   Sends: likes, comments, messages, family group posts and tags (if signed in), and National Weather
   Service warnings for the home town picked in Today. Server side: supabase/functions/send-push. */
(() => {
  if (/SmokiesLiveApp/.test(navigator.userAgent) || (window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform())) return; // native.js handles the app
  const SUPA = { url: 'https://uamuqhkpbszogmdusfqr.supabase.co', key: 'sb_publishable_Y0fiNms2M0TI1Ph_ITWk0Q_hk2TS848' };
  const FN = SUPA.url + '/functions/v1/send-push';
  const LS = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { } } };
  const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && location.protocol === 'https:'
    && !/claude|anthropic|usercontent/.test(location.hostname);
  const toast = t => { try { window.__smokies.showToast(t); } catch (e) { } };
  const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));

  // which kinds the person switched off (More → Notifications); the server reads them as 'no:<kind>' topics
  const prefs = () => { try { return JSON.parse(LS.get('smokies.notify.off') || '[]'); } catch (e) { return []; } };
  const topics = () => { const off = prefs(); return [...(off.includes('alerts') ? [] : ['alerts']), ...off.filter(k => k !== 'alerts').map(k => 'no:' + k)]; };
  let state = 'off'; // on | off | blocked | install (iPhone, not on the Home Screen yet) | unsupported
  const listeners = new Set(); const setState = s => { if (s !== state) { state = s; listeners.forEach(f => { try { f(s); } catch (e) { } }); } };

  // signed-in account, read from supabase-js's saved session (social.js owns refreshing it)
  const accessToken = () => {
    try {
      const raw = LS.get('sb-uamuqhkpbszogmdusfqr-auth-token'); if (!raw) return null;
      const s = JSON.parse(raw); const ses = s.currentSession || s;
      return ses.access_token && (!ses.expires_at || ses.expires_at * 1000 > Date.now() + 30000) ? ses.access_token : null;
    } catch (e) { return null; }
  };
  const home = () => { try { const h = window.Live && Live.home(); if (h && h.lat) return { lng: +(+h.lng).toFixed(3), lat: +(+h.lat).toFixed(3) }; } catch (e) { } return { lng: null, lat: null }; };
  const rpc = (fn, body) => { const jwt = accessToken(); return fetch(`${SUPA.url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: SUPA.key, Authorization: 'Bearer ' + (jwt || SUPA.key), 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); };

  async function registration() {
    let reg = await navigator.serviceWorker.getRegistration();
    if (!reg) reg = await navigator.serviceWorker.register('sw.js');
    return reg.active ? reg : await Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error('sw')), 15000))]);
  }
  // what we last told the server, so we only resend when the account or home town changes (or every few days)
  const stamp = () => { const h = home(); return `${accessToken() ? 'user' : 'anon'}|${h.lng},${h.lat}`; };
  async function save(sub) {
    const h = home();
    const r = await rpc('register_web_push', { p_sub: sub.toJSON(), p_lng: h.lng, p_lat: h.lat, p_topics: topics() });
    if (!r.ok) throw new Error('save ' + r.status);
    LS.set('smokies.wp.saved', stamp()); LS.set('smokies.wp.at', String(Date.now()));
  }

  async function check() {
    if (!supported) { setState(isIOS && !standalone() ? 'install' : 'unsupported'); return; }
    if (Notification.permission === 'denied') { setState('blocked'); return; }
    if (Notification.permission !== 'granted') { setState('off'); return; }
    try {
      const reg = await registration(); let sub = await reg.pushManager.getSubscription();
      if (!sub && LS.get('smokies.wp.want') === '1') sub = await subscribe(reg); // the browser dropped it: quietly renew
      setState(sub ? 'on' : 'off');
      if (sub && (LS.get('smokies.wp.saved') !== stamp() || Date.now() - (+LS.get('smokies.wp.at') || 0) > 3 * 864e5)) save(sub).catch(() => { });
    } catch (e) { setState('off'); }
  }
  async function subscribe(reg) {
    const { key } = await (await fetch(FN + '?vapid')).json();
    if (!key) throw new Error('no key');
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64u(key) });
    await save(sub); return sub;
  }

  async function turnOn() {
    if (!supported) { if (isIOS && !standalone()) sheet('install'); else toast("This browser can't show notifications. Try Chrome."); return false; }
    if (Notification.permission === 'denied') { sheet('blocked'); return false; }
    const p = await Notification.requestPermission();
    LS.set('smokies.wp.asked', String(Date.now()));
    if (p !== 'granted') { setState(p === 'denied' ? 'blocked' : 'off'); return false; }
    try {
      const sub = await subscribe(await registration());
      LS.set('smokies.wp.want', '1'); setState('on');
      fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ test: sub.endpoint }) }).catch(() => { });
      toast('Notifications are on');
      return true;
    } catch (e) { toast("Couldn't turn on notifications. Check your connection and try again."); return false; }
  }
  async function turnOff() {
    LS.set('smokies.wp.want', '0');
    try {
      const reg = await registration(), sub = await reg.pushManager.getSubscription();
      if (sub) { rpc('unregister_web_push', { p_endpoint: sub.endpoint }).catch(() => { }); await sub.unsubscribe(); }
    } catch (e) { }
    setState('off'); toast('Notifications are off'); return true;
  }

  /* ---------- small cards, styled like the app ---------- */
  const css = document.createElement('style');
  css.textContent = `
  .wpb{position:fixed;left:12px;right:12px;bottom:calc(env(safe-area-inset-bottom,0px) + 86px);z-index:9998;max-width:440px;margin:0 auto;
    background:rgba(16,26,21,.94);backdrop-filter:blur(18px) saturate(1.3);-webkit-backdrop-filter:blur(18px) saturate(1.3);
    border:1px solid rgba(240,163,94,.3);border-radius:20px;padding:16px;color:#e9efe8;font:15px/1.4 Barlow,system-ui,sans-serif;
    box-shadow:0 18px 50px rgba(0,0,0,.45);transform:translateY(24px) scale(.96);opacity:0;transition:transform .55s cubic-bezier(.2,1.4,.4,1),opacity .3s}
  .wpb.in{transform:none;opacity:1}
  .wpb .row{display:flex;gap:12px;align-items:flex-start}
  .wpb .bell{flex:none;width:40px;height:40px;border-radius:12px;background:rgba(240,163,94,.16);display:grid;place-items:center;font-size:21px;animation:wpring 1.6s .5s ease-in-out 2}
  @keyframes wpring{0%,100%{transform:rotate(0)}15%{transform:rotate(14deg)}30%{transform:rotate(-12deg)}45%{transform:rotate(8deg)}60%{transform:rotate(-4deg)}}
  .wpb b{display:block;font-size:16.5px;margin-bottom:2px}.wpb p{margin:0;color:#b9c6bc}
  .wpb ol{margin:8px 0 0;padding-left:20px;color:#d7e0d8}.wpb ol li{margin:3px 0}
  .wpb .btns{display:flex;gap:8px;justify-content:flex-end;margin-top:12px}
  .wpb button{border:0;border-radius:99px;padding:10px 16px;font:600 15px Barlow,system-ui,sans-serif;cursor:pointer}
  .wpb .go{background:#f0a35e;color:#1b130b}.wpb .no{background:rgba(255,255,255,.08);color:#e9efe8}
  body.easy .wpb{font-size:18px}body.easy .wpb b{font-size:20px}body.easy .wpb button{font-size:18px;padding:13px 20px}
  @media (prefers-reduced-motion:reduce){.wpb,.wpb .bell{transition:none;animation:none}}`;
  document.head.appendChild(css);
  function card(html, buttons) {
    document.querySelectorAll('.wpb').forEach(n => n.remove());
    const el = document.createElement('div'); el.className = 'wpb'; el.setAttribute('role', 'dialog');
    el.innerHTML = `<div class="row"><span class="bell" aria-hidden="true">🔔</span><div>${html}</div></div><div class="btns">${buttons.map((b, i) => `<button class="${b[2] || 'no'}" data-i="${i}">${b[0]}</button>`).join('')}</div>`;
    document.body.appendChild(el); requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
    const close = () => { el.classList.remove('in'); setTimeout(() => el.remove(), 350); };
    el.querySelectorAll('button').forEach(b => b.onclick = () => { close(); const f = buttons[+b.dataset.i][1]; if (f) f(); });
    return el;
  }
  function sheet(kind) {
    if (kind === 'install') card(`<b>First, add Smokies Live to your Home Screen</b><p>On iPhone, notifications work from the Home Screen app.</p><ol><li>Tap the <b>Share</b> button (square with an arrow).</li><li>Tap <b>Add to Home Screen</b>, then <b>Add</b>.</li><li>Open Smokies Live from your Home Screen and turn on notifications under <b>More</b>.</li></ol>`, [['Got it', null, 'go']]);
    else if (kind === 'blocked') card(`<b>Notifications are blocked</b><p>Your browser is set to block them for Smokies Live. To allow them:</p><ol>${standalone()
      ? '<li>Press and hold the Smokies Live icon on your home screen.</li><li>Tap <b>App info</b> (ⓘ), then <b>Notifications</b>.</li><li>Turn them on, then come back here.</li>'
      : '<li>Tap the icon next to the web address (🔒 or ⓘ).</li><li>Tap <b>Permissions</b> or <b>Site settings</b>.</li><li>Set <b>Notifications</b> to <b>Allow</b>, then reload.</li>'}</ol>`, [['Got it', null, 'go']]);
  }

  // A gentle, one-time invitation once someone is settled in: never on the first visit unless they're signed in,
  // never twice in two weeks, and the browser's own question only comes after they tap "Turn on".
  function maybeInvite() {
    if (state !== 'off') return; // iPhone in Safari sees the Home Screen steps when they tap the switch in More
    if (Date.now() - (+LS.get('smokies.wp.asked') || 0) < 14 * 864e5) return;
    const visits = +LS.get('smokies.wp.visits') || 0;
    if (!accessToken() && visits < 2) return;
    if (document.querySelector('.uxsheet.open, .sheet.open, .wpb, .fw')) { setTimeout(maybeInvite, 30000); return; }
    LS.set('smokies.wp.asked', String(Date.now()));
    card(`<b>Want a heads-up?</b><p>${accessToken() ? 'When family posts, someone messages you, or ' : 'When '}the weather service warns about floods, storms or fire near home.</p>`,
      [['Not now', null], ['Turn on', turnOn, 'go']]);
  }

  // tapping a notification while the app is already open: the service worker tells us where to go
  if (supported) navigator.serviceWorker.addEventListener('message', e => { const u = e.data && e.data.smokiesOpen; if (u && u.startsWith('#')) location.hash = u; });

  async function setPrefs(off) {
    LS.set('smokies.notify.off', JSON.stringify(off));
    try { const sub = await (await registration()).pushManager.getSubscription(); if (sub) await save(sub); } catch (e) { }
  }
  // signing out: this browser stops getting the account's messages and likes (weather warnings stay on)
  async function forget() {
    try { const sub = await (await registration()).pushManager.getSubscription(); if (sub && accessToken()) await rpc('forget_device', { p_token: sub.endpoint }); } catch (e) { }
  }
  window.WebPush = { state: () => state, turnOn, turnOff, prefs, setPrefs, forget, onChange: f => listeners.add(f), check };
  LS.set('smokies.wp.visits', String((+LS.get('smokies.wp.visits') || 0) + 1));
  setTimeout(check, 5000);
  setTimeout(maybeInvite, 45000);
  window.addEventListener('storage', e => { if (e.key && e.key.startsWith('sb-')) check(); }); // signed in or out in another tab
  setInterval(() => { if (state === 'on' && LS.get('smokies.wp.saved') !== stamp()) check(); }, 30000); // signed in, or moved home town
})();
