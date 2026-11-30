/* =====================================================================
   CHECK-INS: tap "I'm here" at a trail, waterfall, overlook or favorite
   spot, add a photo if you like, and it lands in your own list of places
   you've been (a passport of stamps on your Profile).
   * Private by default: only you see your list. Sharing to the feed or a
     group is a separate choice and makes a normal post.
   * Saves the PLACE you picked, never a GPS trail. The phone's location is
     read once, only when you tap "I'm here", and never in the background.
   * Works before you sign in (kept on this phone) and moves to your account
     when you do. The database side is supabase/12_checkins.sql.
   Reaches the app through window.Social, UX and __smokies.
   ===================================================================== */
const Checkins = (() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem('sl-ck-' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('sl-ck-' + k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  };
  const TZ = 'America/New_York';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
  const niceDate = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: d.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric' });
  const stampDate = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' }).toUpperCase();
  const km = (a, b) => Math.hypot((a.lng - b.lng) * 90.3, (a.lat - b.lat) * 111.2);
  const miles = k => { const m = k * 0.621371; return m < 0.06 ? 'Right here' : m < 10 ? m.toFixed(1) + ' mi away' : Math.round(m) + ' mi away'; };
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));
  const toast = m => { const f = window.__smokies && __smokies.showToast; if (f) return f(m); const t = $('#toast'); if (t) { t.textContent = m; t.hidden = false; setTimeout(() => t.hidden = true, 2800); } };
  const So = () => window.Social || null;
  const cloud = () => { const s = So(); return s && s.Cloud && s.Cloud.on ? s.Cloud : null; };
  const signed = () => { const c = cloud(); return !!(c && c.user); };

  /* ---------- what kind of place is it ---------- */
  // [icon, one, many, colour, how far away it still counts as "near you" (km), how much it is worth suggesting]
  const KIND = {
    trail: ['🥾', 'Trail', 'trails', '#8fbf6a', 2.5, 1.8],
    water: ['💧', 'Waterfall', 'waterfalls', '#5aa6e0', 2.5, 2],
    peak: ['⛰️', 'Peak', 'peaks', '#a9c1d1', 2.5, 1.6],
    view: ['🌄', 'Overlook', 'overlooks', '#f0a35e', 2.5, 2],
    park: ['🌲', 'Park', 'parks', '#93b06c', 2, 1.2],
    camp: ['🏕️', 'Campground', 'campgrounds', '#c9a35a', 2, 1.2],
    lake: ['🛶', 'Lake or river', 'lakes and rivers', '#5ac4b0', 2, 1.2],
    history: ['🏛️', 'Historic spot', 'historic spots', '#d9a37f', 0.9, 1.4],
    fun: ['🎡', 'Attraction', 'attractions', '#c08ae0', 0.8, 1.3],
    food: ['🍽️', 'Food and drink', 'places to eat', '#e0675a', 0.3, 1],
    shop: ['🛍️', 'Shopping', 'shops', '#e0bf5a', 0.6, 0.8],
    town: ['🏘️', 'Community', 'communities', '#8fa9c4', 5, 0.4],
    spot: ['📍', 'Spot', 'other spots', '#c0b9a5', 0, 0],
  };
  const TYPES = [
    ['trail', /recreational trail/], ['water', /waterfall/],
    ['peak', /^(mountain|land feature)$/], ['camp', /campground|rv park/],
    ['park', /^(national park|park|nature reserve|forest|garden|dog park|playground)$/], ['lake', /^(lake|river|marina)$/],
    ['history', /historic site|monument|museum|cemetery|cultural center|art gallery|public fountain|bridge/],
    ['fun', /amusement|aquarium|zoo|arcade|animal attraction|movie theater|theatre|performing arts|music venue|comedy club|stadium|golf course|rural attraction|fairgrounds|casino|skating rink|arts and entertainment|event venue|resort|gaming venue|sports complex/],
    ['food', /restaurant|eatery|cafe|coffee|^bar$|brewery|winery|distillery|food truck|juice bar|lounge|food and drink|beverage venue/],
    ['shop', /shopping|farmers market|^market$/],
  ];
  function kindOf(p) { // p = a search.json row [name, lng, lat, type, rank]
    const n = String(p[0]), t = String(p[3] || '').toLowerCase();
    if (p[4] === 0) return 'peak';
    if (p[4] === 1) return 'town';
    if (/\b(overlook|vista|lookout|observation tower)\b/i.test(n)) return 'view';
    if (/\btrail(head)?s?\b/i.test(n) && /trail|park|travel|mountain/.test(t)) return 'trail';
    if (/\b(falls|cascades?)\b/i.test(n) && !/church|motel|inn\b|lodge|cabin|realty|apartments/i.test(n)) return 'water';
    for (const [k, re] of TYPES) if (re.test(t)) return k;
    if (/\btrail(head)?\b/i.test(n) && /park|travel/.test(t)) return 'trail';
    return null;
  }
  const JUNK = /national park$|^great smok(e)?y mountains|^cades cove,|\bparking\b|\b(cabin|condo|chalet|airbnb|vrbo)\b|\bbr\b|bedroom|hot tub|realty/i;

  /* ---------- your check-ins: on this phone, or in your account ---------- */
  const D = { list: store.get('local', []), cloudFor: null, loading: null, off: false, signedUrls: {}, markers: [], showMap: store.get('map', false) };
  // list items: { id, name, kind, lng, lat, note, date 'YYYY-MM-DD', t, photo (data URL on this phone) | path (private file in your account), cloud: bool }
  function saveLocal() {
    const mine = D.list.filter(x => !x.cloud);
    if (!store.set('local', mine)) { // phone storage is full: keep the places, drop the oldest photos
      mine.slice(10).forEach(x => delete x.photo); store.set('local', mine);
    }
  }
  async function load(force) { // fetch your list from your account (and move anything saved before you signed in)
    const c = cloud(); const who = c && c.user ? c.user.id : null;
    if (!who) { if (D.cloudFor) { D.list = store.get('local', []); D.cloudFor = null; } return; }
    if (D.off || (D.cloudFor === who && !force)) return;
    if (D.loading) return D.loading;
    D.loading = (async () => {
      const { data, error } = await c.sb.from('checkins').select('id,place_name,kind,lng,lat,note,photo_path,visited_on,created_at').order('visited_on', { ascending: false }).order('created_at', { ascending: false }).limit(2000);
      if (error) { D.off = true; console.info('[checkins] kept on this phone:', error.message); return; } // the database update hasn't been run yet
      const local = store.get('local', []);
      D.list = (data || []).map(r => ({ id: r.id, name: r.place_name, kind: r.kind || 'spot', lng: r.lng, lat: r.lat, note: r.note || '', date: r.visited_on, t: r.created_at, path: r.photo_path, cloud: true })).concat(local);
      D.cloudFor = who;
      if (local.length) { // check-ins made before signing in move into the account, photos and all
        for (const x of local) { try { await push(x); } catch (e) { console.info('[checkins] could not move one yet', e && e.message); } }
        saveLocal();
      }
      await signAll();
    })().finally(() => { D.loading = null; });
    return D.loading;
  }
  async function push(x) { // send one check-in to your account
    const c = cloud();
    let path = null;
    if (x.photo && x.photo.startsWith('data:')) {
      path = `${c.user.id}/${x.id}.jpg`;
      const blob = await (await fetch(x.photo)).blob();
      const up = await c.sb.storage.from('checkin-photos').upload(path, blob, { contentType: 'image/jpeg', upsert: true });
      if (up.error) path = null; // the place still counts without its photo
      else D.signedUrls[path] = x.photo;
    }
    const row = { id: x.id, place_name: x.name.slice(0, 120), kind: x.kind, lng: x.lng, lat: x.lat, note: x.note ? x.note.slice(0, 500) : null, photo_path: path, visited_on: x.date };
    const { error } = await c.sb.from('checkins').insert(row);
    if (error) { if (path) c.sb.storage.from('checkin-photos').remove([path]); throw error; }
    x.cloud = true; x.path = path; if (path) delete x.photo;
  }
  async function signAll() { // check-in photos are private: short-lived links for the ones you have
    const c = cloud(); const need = D.list.filter(x => x.path && !D.signedUrls[x.path]).map(x => x.path);
    if (!c || !need.length) return;
    const { data } = await c.sb.storage.from('checkin-photos').createSignedUrls(need, 6 * 3600);
    (data || []).forEach(d => { if (d.signedUrl) D.signedUrls[d.path] = d.signedUrl; });
  }
  const photoOf = x => x.photo || (x.path && D.signedUrls[x.path]) || null;
  const keyOf = x => x.name.toLowerCase().replace(/[^a-z0-9]+/g, '') + '@' + x.lng.toFixed(3) + ',' + x.lat.toFixed(3);
  function places() { // one stamp per place: newest visit first, how many times, the newest photo
    const by = new Map();
    for (const x of D.list) {
      const k = keyOf(x); let p = by.get(k);
      if (!p) { p = { key: k, name: x.name, kind: x.kind, lng: x.lng, lat: x.lat, visits: [] }; by.set(k, p); }
      p.visits.push(x);
    }
    const out = [...by.values()];
    out.forEach(p => { p.visits.sort((a, b) => (b.date + b.t).localeCompare(a.date + a.t)); p.last = p.visits[0].date; p.first = p.visits[p.visits.length - 1].date; p.photo = (p.visits.find(photoOf) || {}); p.img = photoOf(p.photo); });
    return out.sort((a, b) => b.last.localeCompare(a.last) || (b.visits[0].t || '').localeCompare(a.visits[0].t || ''));
  }

  /* ---------- the check-in screen ---------- */
  let ck = null; // the check-in being made
  function view() {
    let v = $('#ckView');
    if (!v) { v = document.createElement('div'); v.id = 'ckView'; v.setAttribute('role', 'dialog'); v.setAttribute('aria-modal', 'true'); document.body.appendChild(v); }
    v.hidden = false; v.classList.remove('out'); return v;
  }
  function close() { const v = $('#ckView'); if (!v || v.hidden) return; v.classList.add('out'); setTimeout(() => { v.hidden = true; v.classList.remove('out'); v.innerHTML = ''; }, 280); ck = null; }
  function swap(v, html, after) { // each screen rises in; the old one steps back
    const old = v.querySelector('.ck-card');
    const put = () => { v.innerHTML = `<div class="ck-scrim" data-x></div><div class="ck-card">${html}</div>`; v.querySelectorAll('[data-x]').forEach(x => x.onclick = close); if (after) after(v.querySelector('.ck-card')); };
    if (old && !reduce) { old.classList.add('leave'); setTimeout(put, 140); } else put();
  }
  const head = (title, sub, back) => `<header class="ck-h">${back ? `<button class="ck-ib" data-back aria-label="Back">‹</button>` : ''}<div><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div><button class="ck-ib" data-x aria-label="Close">✕</button></header>`;

  function open(start) { // step 1: where are you?
    const s = So(); if (s && s.placesReady) s.placesReady();
    ck = { here: null, near: null, gps: 'ask', place: null, date: today(), note: '', img: null, share: null };
    if (start && start.name) { ck.place = { name: start.name, lng: start.lng, lat: start.lat, kind: start.kind || 'spot' }; return details(); }
    where();
    locate();
  }
  function locate() { // one quick location read, only now, never in the background
    if (!navigator.geolocation) { ck.gps = 'none'; return where(); }
    ck.gps = 'wait';
    navigator.geolocation.getCurrentPosition(p => {
      if (!ck) return; ck.here = { lng: p.coords.longitude, lat: p.coords.latitude }; ck.gps = 'ok';
      const s = So(); Promise.resolve(s && s.placesReady ? s.placesReady() : []).then(P => { if (Array.isArray(P) && P.length) window.__ckPlaces = P; if (ck && !ck.place) { ck.near = nearby(ck.here); where(); } });
    }, err => { if (!ck) return; ck.gps = err.code === 1 ? 'denied' : 'fail'; if (!ck.place) where(); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  }
  function nearby(here) {
    const P = window.__ckPlaces || [];
    const out = [], seen = new Map();
    for (const p of P) {
      const k = kindOf(p); if (!k) continue;
      const d = km(here, { lng: p[1], lat: p[2] }), K = KIND[k]; if (d > K[4]) continue;
      if (JUNK.test(p[0]) || p[0].length > 54) continue;
      const nm = p[0].toLowerCase().replace(/[^a-z0-9]+/g, ''), score = (d + 0.05) / K[5];
      const was = seen.get(nm); if (was && was.score <= score) continue;
      const item = { name: p[0], lng: p[1], lat: p[2], kind: k, d, score }; seen.set(nm, item);
    }
    seen.forEach(v => out.push(v));
    return out.sort((a, b) => a.score - b.score).slice(0, 8);
  }
  function where() {
    const v = view();
    const g = ck.gps, list = ck.near || [];
    const body = g === 'wait' || (g === 'ok' && !ck.near) ? `<div class="ck-finding"><i class="ck-ping" aria-hidden="true"></i><b>Finding spots near you…</b><small>Your location is checked once, just now.</small></div>`
      : g === 'ok' && list.length ? `<div class="ck-list">${list.map((p, i) => row(p, i, miles(p.d))).join('')}</div>`
        : `<div class="ck-note">${g === 'ok' ? 'No trails, overlooks or landmarks right around you. Search for the place below, or pick it on the map.' : g === 'denied' ? 'Location is off for Smokies Live, so search for the place instead. You can still check in anywhere.' : g === 'none' ? 'Search for the place you\'re at.' : 'Could not find you just now. Search for the place instead.'}</div>`;
    swap(v, `${head('I\'m here', 'Where are you?')}
      ${body}
      <label class="ck-search"><span aria-hidden="true">🔎</span><input type="search" placeholder="Search trails, falls, overlooks, places" autocomplete="off" enterkeyhint="search" aria-label="Search for a place"></label>
      <div class="ck-res" hidden></div>
      <button class="ck-alt" data-pick><span>🗺️</span><span><b>Pick it on the map</b><small>For a spot with no name, like a creek bend or a pull-off</small></span></button>`, card => {
      card.querySelectorAll('[data-i]').forEach(b => b.onclick = () => choose(list[+b.dataset.i], b));
      const inp = card.querySelector('input'), res = card.querySelector('.ck-res');
      let found = [];
      const show = () => {
        const s = So(); found = s && s.searchPlaces ? s.searchPlaces(inp.value, ck.here || (window.Live && Live.here && Live.here())) : [];
        found = found.map(p => ({ name: p[0], lng: p[1], lat: p[2], kind: kindOf(p) || 'spot', d: ck.here ? km(ck.here, { lng: p[1], lat: p[2] }) : null }));
        res.hidden = !inp.value.trim();
        res.innerHTML = found.length ? found.map((p, i) => row(p, i, p.d != null ? miles(p.d) : KIND[p.kind][1], 'f')).join('') : `<p class="ck-fine">No matches yet. Try a shorter name.</p>`;
        res.querySelectorAll('[data-f]').forEach(b => b.onclick = () => choose(found[+b.dataset.f], b));
      };
      inp.oninput = show; inp.onfocus = () => { const s = So(); if (s && s.placesReady) s.placesReady().then(show); };
      inp.onkeydown = e => { if (e.key === 'Enter') { const b = res.querySelector('button'); if (b) b.click(); } };
      card.querySelector('[data-pick]').onclick = async () => {
        const s = So(); if (!s || !s.pickPlace) return;
        const start = ck.here || (window.__smokies && __smokies.map ? __smokies.map.getCenter() : { lng: -83.51, lat: 35.71 });
        const p = await s.pickPlace({ name: '', lng: start.lng, lat: start.lat }, 'Where are you?');
        if (p && ck) choose({ name: p.name, lng: p.lng, lat: p.lat, kind: guessKind(p) });
      };
    });
  }
  function guessKind(p) { // a spot set by hand: borrow the kind of a named place right there
    const P = window.__ckPlaces || []; let best = null, bd = 0.08;
    for (const q of P) { if (q[0] !== p.name) continue; const d = km(p, { lng: q[1], lat: q[2] }); if (d < bd) { bd = d; best = q; } }
    return best ? (kindOf(best) || 'spot') : 'spot';
  }
  function row(p, i, sub, attr = 'i') {
    const K = KIND[p.kind] || KIND.spot, been = beenTo(p);
    return `<button class="ck-row" data-${attr}="${i}" style="--c:${K[3]};--d:${i * 40}ms"><span class="ck-ic">${K[0]}</span><span class="ck-t"><b>${esc(p.name)}</b><small>${esc(K[1])} · ${esc(sub)}${been ? ` · <em>been here ${been}×</em>` : ''}</small></span><span class="ck-go" aria-hidden="true">›</span></button>`;
  }
  function beenTo(p) { const k = keyOf(p); return D.list.filter(x => keyOf(x) === k).length; }
  function choose(p, el) {
    if (!p || !ck) return;
    if (el && !reduce) { el.classList.add('ck-tap'); }
    ck.place = { name: p.name, lng: p.lng, lat: p.lat, kind: p.kind || 'spot' };
    setTimeout(details, el && !reduce ? 120 : 0);
  }

  function details() { // step 2: the stamp, a photo, a word, who sees it
    const v = view(), P = ck.place, K = KIND[P.kind] || KIND.spot, s = So();
    const groups = signed() && s && s.S && s.S.groups ? s.S.groups : [];
    const been = beenTo(P);
    swap(v, `${head('Check in', been ? `You've been here ${been} time${been > 1 ? 's' : ''} before` : 'A new place for your list', !P.fixed)}
      <div class="ck-hero" style="--c:${K[3]}"><div class="ck-stamp pre" aria-hidden="true">${stampHTML({ name: P.name, kind: P.kind, last: ck.date }, ck.img)}</div><div><b>${esc(P.name)}</b><small>${K[0]} ${esc(K[1])}</small></div></div>
      <label class="ck-photo${ck.img ? ' has' : ''}"><input type="file" accept="image/*" hidden>${ck.img ? `<img src="${ck.img}" alt="Your photo"><span>Change photo</span>` : `<span class="ck-ph">📷</span><span><b>Add a photo</b><small>Optional</small></span>`}</label>
      <textarea class="ck-say" maxlength="500" rows="2" placeholder="How was it? (optional)" aria-label="A note about your visit">${esc(ck.note)}</textarea>
      <div class="ck-when"><small>When</small><div><button data-when="today" class="${ck.date === today() ? 'on' : ''}">Today</button><button data-when="other" class="${ck.date !== today() ? 'on' : ''}">${ck.date !== today() ? esc(niceDate(ck.date)) : 'Another day'}</button><input type="date" max="${today()}" min="1950-01-01" value="${ck.date}" aria-label="Day you were there"></div></div>
      <div class="ck-who"><small>Who sees it</small><div>
        <button data-sh="" class="${!ck.share ? 'on' : ''}"><span>🔒</span>Just me</button>
        ${signed() ? `<button data-sh="public" class="${ck.share === 'public' ? 'on' : ''}"><span>🌎</span>Everyone</button>` : ''}
        ${groups.map(g => `<button data-sh="${esc(g.id)}" class="${ck.share === g.id ? 'on' : ''}" style="--gc:${esc(g.color)}"><span>${esc(g.emoji)}</span>${esc(g.name)}</button>`).join('')}
      </div><p class="ck-fine" data-whofine></p></div>
      <button class="ck-go-btn" data-ok>Check in here</button>`, card => {
      const fine = () => { const f = card.querySelector('[data-whofine]'); const g = groups.find(x => x.id === ck.share); f.textContent = !ck.share ? (signed() ? 'Saved to your list. Only you can see it.' : 'Saved to your list on this phone. Sign in later and it comes with you.') : ck.share === 'public' ? 'Also posted to the feed and map for everyone.' : `Also pinned to ${g ? g.name : 'the group'} wall. Only members see it.`; };
      fine();
      const back = card.querySelector('[data-back]'); if (back) back.onclick = () => { ck.place = null; where(); if (ck.gps === 'ask') locate(); };
      card.querySelector('input[type=file]').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { ck.img = await shrink(f, 1080, 0.84); details(); } catch (er) { toast('That photo could not be opened'); } };
      card.querySelector('textarea').oninput = e => { ck.note = e.target.value; };
      const di = card.querySelector('input[type=date]');
      card.querySelector('[data-when="today"]').onclick = () => { ck.date = today(); details(); };
      card.querySelector('[data-when="other"]').onclick = () => { try { di.showPicker(); } catch (e) { di.focus(); di.click(); } };
      di.onchange = () => { const d = di.value; if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d <= today()) { ck.date = d; details(); } };
      card.querySelectorAll('[data-sh]').forEach(b => b.onclick = () => { ck.share = b.dataset.sh || null; card.querySelectorAll('[data-sh]').forEach(x => x.classList.toggle('on', x === b)); pop(b); fine(); });
      card.querySelector('[data-ok]').onclick = e => save(e.currentTarget);
    });
  }
  function pop(el) { if (!el || reduce) return; el.classList.remove('ck-pop'); void el.offsetWidth; el.classList.add('ck-pop'); }
  function shrink(file, max, q) {
    return new Promise((res, rej) => { const img = new Image(); img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(img.src); res(c.toDataURL('image/jpeg', q)); }; img.onerror = rej; img.src = URL.createObjectURL(file); });
  }
  const small = dataUrl => new Promise(res => { const img = new Image(); img.onload = () => { const k = Math.min(1, 480 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', 0.72)); }; img.onerror = () => res(null); img.src = dataUrl; });

  async function save(btn) {
    if (!ck || ck.busy) return; ck.busy = true;
    btn.disabled = true; btn.textContent = 'Checking in…';
    const P = ck.place, x = { id: uid(), name: P.name, kind: P.kind, lng: P.lng, lat: P.lat, note: ck.note.trim().slice(0, 500), date: ck.date, t: new Date().toISOString(), cloud: false };
    const firstTime = !beenTo(P);
    try {
      await load();
      if (signed() && !D.off) {
        if (ck.img) x.photo = ck.img;
        await push(x);
      } else {
        if (ck.img) x.photo = await small(ck.img);
      }
      D.list.unshift(x); saveLocal();
      if (ck.share) shareOut(x, ck.img, ck.share).catch(e => toast('Saved to your list, but the post did not go out: ' + String(e.message || e).slice(0, 50)));
      celebrate(x, firstTime);
      refreshProfile(); drawMarkers();
    } catch (e) {
      ck.busy = false; btn.disabled = false; btn.textContent = 'Check in here';
      toast('Could not check in: ' + String(e.message || e).slice(0, 60));
    }
  }
  async function shareOut(x, img, to) { // a normal post, so it follows the same rules as any other post
    const c = cloud(), s = So(); if (!c || !c.user) return;
    const gid = to === 'public' ? null : to;
    const K = KIND[x.kind] || KIND.spot;
    const id = uid();
    const image_url = img ? (gid ? await c.uploadGroup(img, gid, id) : await c.upload(img, id)) : null;
    const when = x.date === today() ? '' : ` (${niceDate(x.date)})`;
    const row = { caption: (`${K[0]} Checked in at ${x.name}${when}` + (x.note ? `\n${x.note}` : '')).slice(0, 800), tag: x.kind === 'trail' ? 'Trail' : x.kind === 'food' ? 'Food' : 'View', image_url, place_name: x.name.slice(0, 120), lng: x.lng, lat: x.lat };
    if (gid) row.group_id = gid;
    const { error } = await c.sb.from('posts').insert(row);
    if (error) { if (image_url && c.dropFiles) c.dropFiles([image_url]); throw error; }
    await c.loadFeed(); if (s.refresh) s.refresh();
  }

  function celebrate(x, firstTime) { // step 3: the stamp comes down
    const v = view(), all = places(), n = all.length, P = all.find(p => p.key === keyOf(x)), K = KIND[x.kind] || KIND.spot;
    const visits = P ? P.visits.length : 1;
    const kinds = all.filter(p => p.kind === x.kind).length;
    const line = firstTime ? `Place #${n} in your Smokies passport` : `Visit #${visits} to ${x.name}`;
    const sub = firstTime && x.kind !== 'spot' && kinds > 1 ? `That makes ${kinds} ${K[2]}.` : firstTime && x.kind !== 'spot' ? `Your first ${K[1].toLowerCase()}.` : 'Good to be back.';
    swap(v, `<div class="ck-done">
        <div class="ck-stamp big slam" style="--c:${K[3]}">${stampHTML(P || { name: x.name, kind: x.kind, last: x.date }, photoOf(x) || (P && P.img))}</div>
        <b class="ck-big">${esc(line)}</b><small>${esc(sub)}</small>
        <div class="ck-acts"><button class="ck-btn" data-list>See my places</button><button class="ck-go-btn" data-x>Done</button></div>
      </div>`, card => {
      card.querySelector('[data-list]').onclick = () => { close(); const s = So(); if (s && s.setView) s.setView('profile'); setTimeout(() => list(), 320); };
      if (navigator.vibrate && !reduce) setTimeout(() => navigator.vibrate(18), 380);
    });
  }
  function stampHTML(p, img) {
    const K = KIND[p.kind] || KIND.spot;
    return `<span class="ck-st" style="--c:${K[3]}">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : `<i>${K[0]}</i>`}<span class="ck-st-n">${esc(p.name)}</span><span class="ck-st-d">${esc(stampDate(p.last))}</span></span>`;
  }

  /* ---------- your places: on your Profile, and the full list ---------- */
  function summary(all) {
    const c = {}; all.forEach(p => { c[p.kind] = (c[p.kind] || 0) + 1; });
    return Object.keys(KIND).filter(k => c[k] && k !== 'spot').slice(0, 4).map(k => `<span>${KIND[k][0]} <b>${c[k]}</b> ${c[k] === 1 ? KIND[k][1].toLowerCase() : KIND[k][2]}</span>`).join('');
  }
  function profileBlock() {
    const all = places(), show = all.slice(0, 6);
    const hint = cloud() && !signed() && all.length ? `<p class="ck-fine ck-left">Saved on this phone. Sign in to keep them on every device.</p>` : '';
    return `<section class="ckprof" aria-label="Places I've been">
      <div class="ckp-h"><div><b>Places I've been</b><small>${all.length ? `${all.length} place${all.length > 1 ? 's' : ''} · only you can see this` : 'Your own Smokies passport'}</small></div><button class="ckp-here" data-ck-here><span>📍</span>I'm here</button></div>
      ${all.length ? `<div class="ckp-sum">${summary(all)}</div><div class="ckp-grid">${show.map((p, i) => `<button class="ck-stamp" data-ck-p="${esc(p.key)}" style="--i:${i}">${stampHTML(p, p.img)}${p.visits.length > 1 ? `<em class="ck-x">${p.visits.length}×</em>` : ''}</button>`).join('')}</div>${all.length > show.length ? `<button class="ckp-all" data-ck-all>See all ${all.length} places ›</button>` : `<button class="ckp-all" data-ck-all>See them all ›</button>`}`
        : `<button class="ckp-empty" data-ck-here><span class="ck-stamp ghost"><span class="ck-st"><i>🥾</i><span class="ck-st-n">Your first place</span><span class="ck-st-d">TODAY</span></span></span><span><b>Start your list</b><small>At a trail, waterfall, overlook or favorite restaurant? Tap I'm here and it gets a stamp.</small></span></button>`}
      ${hint}</section>`;
  }
  function wireProfile(el) {
    el.querySelectorAll('[data-ck-here]').forEach(b => b.onclick = () => open());
    el.querySelectorAll('[data-ck-p]').forEach(b => b.onclick = () => detail(b.dataset.ckP));
    const a = el.querySelector('[data-ck-all]'); if (a) a.onclick = () => list();
  }
  function injectProfile() {
    const pv = $('#sv-profile'); if (!pv || !pv.firstElementChild) return;
    const old = pv.querySelector('.ckprof');
    const anchor = pv.querySelector('.pgroups') || pv.querySelector('.psettings') || pv.querySelector('.ptabs');
    const tmp = document.createElement('div'); tmp.innerHTML = profileBlock(); const block = tmp.firstElementChild;
    if (old) old.replaceWith(block); else if (anchor) anchor.before(block); else pv.appendChild(block);
    wireProfile(block);
    if (!old && !D.shown) { block.classList.add('ck-in'); D.shown = true; }
    const c = cloud(); if (c && c.user && D.cloudFor !== c.user.id && !D.off && !D.loading) load().then(() => { if (pv.querySelector('.ckprof')) injectProfile(); });
    else if (!signed() && D.cloudFor) { load(); }
  }
  function refreshProfile() { if (document.body.dataset.view === 'profile') injectProfile(); }

  function list() { // every place, newest first, with a map switch
    const v = view(), all = places();
    swap(v, `${head('Places I\'ve been', all.length ? `${all.length} place${all.length > 1 ? 's' : ''}, ${D.list.length} visit${D.list.length > 1 ? 's' : ''}` : 'Nothing yet')}
      ${all.length ? `<div class="ckp-sum">${summary(all)}</div>
      <button class="ck-sw" role="switch" aria-checked="${D.showMap}" data-map><span>🗺️</span><span><b>Show my places on the map</b><small>Little stamps where you've been. Only on your phone.</small></span><i aria-hidden="true"></i></button>
      <div class="ck-list">${all.map((p, i) => { const K = KIND[p.kind] || KIND.spot; return `<button class="ck-row" data-ck-p="${esc(p.key)}" style="--c:${K[3]};--d:${Math.min(i, 12) * 30}ms">${p.img ? `<span class="ck-ic img"><img src="${esc(p.img)}" alt="" loading="lazy"></span>` : `<span class="ck-ic">${K[0]}</span>`}<span class="ck-t"><b>${esc(p.name)}</b><small>${esc(niceDate(p.last))}${p.visits.length > 1 ? ` · ${p.visits.length} visits` : ''} · ${esc(K[1])}</small></span><span class="ck-go" aria-hidden="true">›</span></button>`; }).join('')}</div>` : `<div class="ck-note">No places yet. Tap I'm here the next time you're out.</div>`}
      <button class="ck-go-btn" data-here>📍 I'm here</button>`, card => {
      card.querySelectorAll('[data-ck-p]').forEach(b => b.onclick = () => detail(b.dataset.ckP, true));
      card.querySelector('[data-here]').onclick = () => open();
      const m = card.querySelector('[data-map]'); if (m) m.onclick = () => { D.showMap = !D.showMap; store.set('map', D.showMap); m.setAttribute('aria-checked', D.showMap); pop(m); drawMarkers(); if (D.showMap) toast('Your places show on the map now'); };
    });
  }
  function detail(key, fromList) { // one place: every visit, photos and notes
    const p = places().find(x => x.key === key); if (!p) return;
    const v = view(), K = KIND[p.kind] || KIND.spot;
    swap(v, `${head(p.name, `${K[0]} ${K[1]} · ${p.visits.length === 1 ? 'Visited once' : `Visited ${p.visits.length} times`}`, fromList)}
      <div class="ck-hero solo" style="--c:${K[3]}"><div class="ck-stamp big">${stampHTML(p, p.img)}</div></div>
      <div class="ck-visits">${p.visits.map(x => `<div class="ck-visit">${photoOf(x) ? `<img src="${esc(photoOf(x))}" alt="" loading="lazy">` : ''}<div><b>${esc(niceDate(x.date))}</b>${x.note ? `<p>${esc(x.note)}</p>` : ''}</div><button class="ck-del" data-del="${esc(x.id)}" aria-label="Remove this visit">Remove</button></div>`).join('')}</div>
      <div class="ck-acts"><button class="ck-btn" data-map>Show on map</button><button class="ck-go-btn" data-again>I'm here again</button></div>`, card => {
      const back = card.querySelector('[data-back]'); if (back) back.onclick = list;
      card.querySelector('[data-map]').onclick = () => showOnMap(p);
      card.querySelector('[data-again]').onclick = () => open({ name: p.name, lng: p.lng, lat: p.lat, kind: p.kind });
      card.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
        if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Tap again to remove'; b.classList.add('sure'); setTimeout(() => { if (b.isConnected) { b.dataset.sure = ''; b.textContent = 'Remove'; b.classList.remove('sure'); } }, 3500); return; }
        remove(b.dataset.del).then(() => { refreshProfile(); drawMarkers(); if (places().some(x => x.key === key)) detail(key, fromList); else if (fromList) list(); else close(); });
      });
    });
  }
  async function remove(id) {
    const x = D.list.find(y => y.id === id); if (!x) return;
    if (x.cloud) {
      const c = cloud(); if (!c || !c.user) return toast('Sign in to remove this one');
      const { error } = await c.sb.from('checkins').delete().eq('id', id);
      if (error) return toast('Could not remove it: ' + error.message.slice(0, 50));
      if (x.path) c.sb.storage.from('checkin-photos').remove([x.path]);
    }
    D.list = D.list.filter(y => y.id !== id); saveLocal(); toast('Removed');
  }
  function showOnMap(p) {
    close(); const s = So(); if (s && s.setView) s.setView('map');
    if (!D.showMap) { D.showMap = true; store.set('map', true); }
    const go = () => { const m = window.__smokies && __smokies.map; if (!m) return setTimeout(go, 300); drawMarkers(); if (__smokies.stopOrbit) __smokies.stopOrbit(); m.flyTo({ center: [p.lng, p.lat], zoom: 15, pitch: 55, duration: reduce ? 0 : 2400, essential: true }); setTimeout(() => { const el = document.querySelector(`.ckpin[data-k="${CSS.escape(p.key)}"]`); if (el) { el.classList.remove('hi'); void el.offsetWidth; el.classList.add('hi'); } }, reduce ? 50 : 2500); };
    setTimeout(go, 320);
  }
  function drawMarkers() { // your stamps on the map, only when you switch them on
    D.markers.forEach(m => m.remove()); D.markers = [];
    const m = window.__smokies && __smokies.map; if (!D.showMap || !m || !window.maplibregl) return;
    places().forEach((p, i) => {
      const K = KIND[p.kind] || KIND.spot, el = document.createElement('button');
      el.className = 'ckpin'; el.dataset.k = p.key; el.style.setProperty('--c', K[3]); el.style.setProperty('--i', Math.min(i, 20)); el.setAttribute('aria-label', p.name); el.title = p.name;
      el.innerHTML = p.img ? `<img src="${esc(p.img)}" alt="">` : `<b>${K[0]}</b>`;
      el.onclick = e => { e.stopPropagation(); detail(p.key); };
      D.markers.push(new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([p.lng, p.lat]).addTo(m));
    });
  }

  /* ---------- hooks into the rest of the app ---------- */
  function addToShare() { // "I'm here" in the Share menu, right after Photo or video
    const g = $('#uxsheet[data-kind="share"] .uxshare'); if (!g || g.querySelector('[data-ck]')) return;
    const b = document.createElement('button'); b.dataset.ck = '1'; b.style.setProperty('--i', 2);
    b.innerHTML = `<span class="ic">📍</span><b>I'm here</b><small>Check in at a trail, overlook or place</small>`;
    b.onclick = () => { if (window.UX && UX.closeSheet) UX.closeSheet(); setTimeout(() => open(), 180); };
    const kids = [...g.children], post = kids.find(k => /^(Post|Photo or video)$/.test((k.querySelector('b') || {}).textContent || '')) || kids[0];
    if (post && post.nextSibling) g.insertBefore(b, post.nextSibling); else g.appendChild(b);
  }
  function hook() {
    document.addEventListener('click', () => requestAnimationFrame(addToShare), true);
    const attach = (n = 0) => {
      const pv = $('#sv-profile'); if (!pv) return n < 120 && setTimeout(() => attach(n + 1), 500);
      new MutationObserver(() => { if (pv.firstElementChild && !pv.querySelector('.ckprof')) injectProfile(); }).observe(pv, { childList: true });
      if (pv.firstElementChild) injectProfile();
    };
    attach();
    const s = So(); if (s && s.placesReady) s.placesReady().then(P => { window.__ckPlaces = P; });
    else setTimeout(() => { const s2 = So(); if (s2 && s2.placesReady) s2.placesReady().then(P => { window.__ckPlaces = P; }); }, 1500);
    const mapGo = (n = 0) => { if (window.__smokies && __smokies.map && __smokies.map.loaded && __smokies.map.loaded()) return drawMarkers(); if (n < 240) setTimeout(() => mapGo(n + 1), 1000); };
    if (D.showMap) mapGo();
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#ckView') && !$('#ckView').hidden) close(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hook); else hook();

  return { open, list, places: () => places(), _kindOf: kindOf, _nearby: nearby };
})();
window.Checkins = Checkins;
