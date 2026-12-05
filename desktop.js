/* ---------- Desktop: the same app, made for a mouse, a keyboard and a big screen ----------
   - Feed: a right-hand column with the weather, heads-up alerts, a window onto the 3D map,
     trending hashtags and what's coming up.
   - Map: the live feed can sit beside the map (F). Hover a post to see where it is, click to fly there.
   - Keyboard shortcuts everywhere (press ? to see them).
   Phones never run the layout parts: they only switch on at 1100 px and wider. */
const Desk = (() => {
  const WIDE = matchMedia('(min-width:1100px)'), BIG = matchMedia('(min-width:761px)');
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TZ = 'America/New_York';
  const view = () => document.body.dataset.view || 'feed';
  const K = () => window.Social && Social.kit;
  const store = { get(k, d) { try { const v = localStorage.getItem('sl-dk-' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('sl-dk-' + k, JSON.stringify(v)); } catch (e) { } } };
  const ICON = {
    feed: '<svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="7" rx="2"/><rect x="4" y="14" width="16" height="7" rx="2"/></svg>'
  };

  /* ---------- the right-hand column on the Feed ---------- */
  function weatherCard() {
    const L = window.Live && Live.st, w = L && L.wx; if (!w) return '';
    const c = w.current, d = w.daily, h = w.hourly, now = Date.now(), here = Live.home ? Live.home().n : '';
    let k = h.time.findIndex(t => new Date(t + ':00-05:00').valueOf() > now - 3600e3); if (k < 0) k = 0;
    const hrs = h.time.slice(k, k + 6).map((t, j) => { const i = k + j, p = h.precipitation_probability[i] || 0; return `<div><small>${j ? new Date(t + ':00-05:00').toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric' }) : 'Now'}</small>${Live.icon(h.weather_code[i], h.is_day ? h.is_day[i] : 1).replace('id="wxIcon"', 'width="22" height="22"')}<b>${Math.round(h.temperature_2m[i])}°</b><i>${p >= 20 ? p + '%' : ''}</i></div>`; }).join('');
    const fmt = s => new Date(s + ':00-05:00').toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
    return `<button class="dk-card dk-wx" data-dk="today" style="--i:0"><div class="dk-h">Weather in ${esc(here)}<i>Today ›</i></div>
      <div class="now">${Live.icon(c.weather_code, c.is_day).replace('id="wxIcon"', 'width="48" height="48"')}<b>${Math.round(c.temperature_2m)}°</b><span><strong>${esc(Live.WMO[c.weather_code] || '')}</strong>High ${Math.round(d.temperature_2m_max[0])}° · Low ${Math.round(d.temperature_2m_min[0])}°<br>Wind ${Math.round(c.wind_speed_10m)} mph</span></div>
      <div class="hrs">${hrs}</div><div class="sun">🌅 ${fmt(d.sunrise[0])} · 🌇 ${fmt(d.sunset[0])}${L.grid && L.grid.summit ? ` · Le Conte ${Math.round(L.grid.summit.temperature_2m)}°` : ''}</div></button>`;
  }
  function headsUp() {
    const L = window.Live && Live.st; if (!L) return '';
    const rows = [];
    (L.alerts || []).filter(a => !Live.alertHere || Live.alertHere(a)).slice(0, 2).forEach(a => rows.push(['⚠️', a.event, (Live.alertSummary ? Live.alertSummary(a, true) : (a.headline || '')).slice(0, 140)]));
    const fires = (L.fires || []).length; if (fires) rows.push(['🔥', `${fires} fire${fires === 1 ? '' : 's'} spotted by satellite`, 'Heat detections in the last 24 hours']);
    const inc = (L.traffic && L.traffic.incidents) || [], closed = inc.filter(x => /clos/i.test((x.title || '') + ' ' + (x.type || '') + ' ' + (x.desc || ''))).length;
    if (closed) rows.push(['🚧', `${closed} road${closed === 1 ? '' : 's'} closed`, 'From TDOT, NCDOT and the park']);
    if (!rows.length) return '';
    return `<button class="dk-card dk-heads" data-dk="today" style="--i:1"><div class="dk-h">Heads up<i>Details ›</i></div>${rows.map(([e, b, s]) => `<div class="dk-alert"><span>${e}</span><div><b>${esc(b)}</b>${s ? `<small>${esc(s)}</small>` : ''}</div></div>`).join('')}</button>`;
  }
  function mapCard() {
    const sm = window.__smokies, season = sm && sm.seasonId ? sm.seasonId() : '';
    const words = { winter: 'Winter', spring: 'Spring', summer: 'Summer', fall: 'Fall color', peak: 'Fall color' }[season] || 'Live';
    return `<button class="dk-card dk-map" data-dk="map" style="--i:2" aria-label="Open the live 3D map"><img src="thumb.jpg" alt="" loading="lazy"><span class="live">LIVE</span><span class="t"><span><b>The Smokies in 3D</b><small>${esc(words)} · real sky, clouds, roads and rivers</small></span><em>Open map</em></span></button>`;
  }
  function trending() {
    const T = window.Trending && Trending.tags ? Trending.tags() : [];
    if (!T.length) return '';
    return `<div class="dk-card dk-list" style="--i:3;cursor:default"><div class="dk-h">Trending in the Smokies<i data-dk="trall" style="cursor:pointer">See all ›</i></div>${T.slice(0, 5).map((t, i) => `<button class="dk-row" data-dktag="${esc(t.tag)}"><span class="n">${i + 1}</span><span class="t"><b>#${esc(t.tag)}</b><small>${t.people} ${t.people === 1 ? 'person' : 'people'} · ${t.posts} post${t.posts === 1 ? '' : 's'}</small></span></button>`).join('')}</div>`;
  }
  function comingUp() {
    if (!window.Events || !Events.build) return '';
    let list = []; try { list = Events.build() || []; } catch (e) { return ''; }
    list = list.filter(e => !(e.b > e.a && e.a < new Date().toLocaleDateString('en-CA', { timeZone: TZ }))).slice(0, 4);
    if (!list.length) return '';
    const day = s => new Date(s + 'T12:00:00');
    return `<div class="dk-card dk-list" style="--i:4;cursor:default"><div class="dk-h">Coming up<i data-dk="events" style="cursor:pointer">Calendar ›</i></div>${list.map(e => { const d = day(e.a); return `<button class="dk-row" data-dkev="${esc(e.id)}"><span class="cal"><small>${d.toLocaleDateString('en-US', { weekday: 'short' })}</small><b>${d.getDate()}</b></span><span class="t"><b>${esc(e.title)}</b><small>${esc([e.time, e.place && e.place.name, !e.place && e.src].filter(Boolean).join(' · '))}</small></span></button>`; }).join('')}</div>`;
  }
  // two groups of cards: weather and alerts near the top, then (after your groups) the map, trending and events
  const partA = () => weatherCard() + headsUp(), partB = () => mapCard() + trending() + comingUp();
  function side(el) {
    if (!el || !WIDE.matches) return;
    const old = el.querySelector('.sideCard'); if (old) old.remove(); // the small "Right now" line: the weather card below replaces it
    const a = document.createElement('div'); a.className = 'dk-side dk-a'; a.innerHTML = partA();
    const b = document.createElement('div'); b.className = 'dk-side dk-b'; b.innerHTML = partB();
    const rep = el.querySelector('[data-rep]'); if (rep) rep.after(a); else el.prepend(a);
    const acc = [...el.querySelectorAll('.sideHead')].find(h => /^Accounts/.test(h.textContent)); if (acc) acc.before(b); else a.after(b);
    const fine = el.querySelector('p.fine'); if (fine) fine.insertAdjacentHTML('afterend', `<span class="dk-keys">Tip: press <kbd>?</kbd> for <button data-dk="keys">keyboard shortcuts</button></span>`);
    if (window.Trending && Trending.tags && !Trending.tags().length && Trending.load && !side.asked) { side.asked = true; Promise.resolve(Trending.load()).then(() => { if (Trending.tags().length && view() === 'feed') refreshSide(); }).catch(() => { }); }
  }
  function refreshSide() {
    const el = $('#sv-side'); if (!el || !WIDE.matches) return;
    const a = el.querySelector('.dk-a'), b = el.querySelector('.dk-b'); if (!a || !b) { if (el.childElementCount) side(el); return; }
    a.innerHTML = partA(); b.innerHTML = partB(); el.querySelectorAll('.dk-card').forEach(c => c.style.animation = 'none');
  }
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-dk],[data-dktag],[data-dkev]'); if (!t || !t.closest('#sv-side,#dkFeed')) return;
    const d = t.dataset;
    if (d.dktag) { if (window.Trending) Trending.openTag(d.dktag); return; }
    if (d.dkev) { if (window.Events) Events.detail(d.dkev); return; }
    if (d.dk === 'today' || d.dk === 'map') Social.setView(d.dk);
    else if (d.dk === 'trall' && window.Trending) Trending.open();
    else if (d.dk === 'events' && window.Events) Events.open();
    else if (d.dk === 'keys') help(true);
  });


  /* ---------- rows that slide sideways (groups, stories, filters) get arrows, like Instagram ---------- */
  const ROWS = ['#scopes', '#stories', '#fchips'];
  const chev = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d < 0 ? 'M14.5 5.5 8 12l6.5 6.5' : 'M9.5 5.5 16 12l-6.5 6.5'}"/></svg>`;
  function arrows() {
    ROWS.forEach(sel => {
      const row = $(sel); if (!row || row.dkArr) return; row.dkArr = true;
      const host = row.parentElement; host.classList.add('dk-arrhost');
      const mk = d => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'dk-arr ' + (d < 0 ? 'l' : 'r'); b.hidden = true; b.tabIndex = -1;
        b.setAttribute('aria-label', d < 0 ? 'Scroll back' : 'See more'); b.innerHTML = chev(d);
        b.onclick = e => { e.stopPropagation(); row.scrollBy({ left: d * Math.max(180, row.clientWidth * 0.75), behavior: 'smooth' }); };
        host.appendChild(b); return b;
      };
      const L = mk(-1), R = mk(1);
      const sync = () => {
        const on = BIG.matches && !row.hidden && row.offsetParent !== null && row.offsetHeight > 0, max = row.scrollWidth - row.clientWidth;
        const showL = on && row.scrollLeft > 4, showR = on && row.scrollLeft < max - 4;
        row.classList.toggle('dk-fl', showL); row.classList.toggle('dk-fr', showR);
        L.hidden = !showL; R.hidden = !showR; if (!on) return;
        const c = [...row.children].find(x => x.offsetHeight), av = c && (c.querySelector('.av') || c);
        const mid = av ? row.offsetTop + (av === c ? c.offsetTop - row.offsetTop + c.offsetHeight / 2 : c.offsetTop - row.offsetTop + av.offsetTop + av.offsetHeight / 2) : row.offsetTop + row.offsetHeight / 2;
        const y = Math.round(mid - 15) + 'px';
        L.style.top = R.style.top = y; L.style.left = row.offsetLeft + 6 + 'px'; R.style.left = row.offsetLeft + row.clientWidth - 36 + 'px';
      };
      row.addEventListener('scroll', () => requestAnimationFrame(sync), { passive: true });
      new MutationObserver(() => requestAnimationFrame(sync)).observe(row, { childList: true, attributes: true, attributeFilter: ['hidden', 'class'] });
      if (window.ResizeObserver) new ResizeObserver(() => requestAnimationFrame(sync)).observe(host);
      addEventListener('resize', sync); row.dkSync = sync; sync();
      row.addEventListener('load', sync, true); // story pictures change the row's width as they arrive
    });
  }
  const syncRows = () => ROWS.forEach(s => { const r = $(s); if (r && r.dkSync) r.dkSync(); });

  /* ---------- Messages button at the bottom right, and the things the phone header holds, in the left menu ---------- */
  const SVG = {
    send: '<svg class="ic" viewBox="0 0 24 24"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/></svg>',
    search: '<svg class="ic" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    heart: '<svg class="ic" viewBox="0 0 24 24"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/></svg>',
    users: '<svg class="ic" viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/></svg>'
  };
  function chrome() {
    const nav = $('#tabbar'); if (!nav || nav.querySelector('.dk-only')) return;
    const prof = nav.querySelector('[data-v="profile"]');
    const item = (attrs, ic, label, cnt) => { const b = document.createElement('button'); b.className = 'dk-only'; b.setAttribute('aria-label', label); Object.entries(attrs).forEach(([k, v]) => b.setAttribute(k, v)); b.innerHTML = `${ic}<span>${label}</span>${cnt ? '<i class="cnt" hidden></i>' : ''}`; nav.insertBefore(b, prof); return b; };
    item({ 'data-dksearch': '' }, SVG.search, 'Search').onclick = () => { if (window.Search) Search.open(); };
    item({ 'data-dm': '' }, SVG.send, 'Messages', true);
    item({ 'data-v': 'activity' }, SVG.heart, 'Activity').onclick = () => Social.setView('activity');
    item({ 'data-friends': '' }, SVG.users, 'Friends', true);
    const m = document.createElement('button'); m.id = 'dkMsg'; m.setAttribute('data-dm', ''); m.setAttribute('aria-label', 'Messages');
    m.innerHTML = `<span class="ic">${SVG.send}<i class="cnt" hidden></i></span><b>Messages</b>`;
    document.body.appendChild(m);
    try { if (Social.Inbox && Social.Inbox.badge) Social.Inbox.badge(); if (Social.Friends && Social.Friends.badge) Social.Friends.badge(); } catch (e) { }
  }

  /* ---------- the feed beside the map ---------- */
  const P = { on: false, items: [], n: 12, f: 'all', pin: null };
  const TABS = [['all', 'Everything'], ['report', 'Happening now'], ['news', 'News'], ['event', 'Events'], ['user', 'People'], ['cam', 'Cameras']];
  function panelShell() {
    let p = $('#dkFeed'); if (p) return p;
    p = document.createElement('aside'); p.id = 'dkFeed'; p.setAttribute('aria-label', 'Live feed beside the map');
    p.innerHTML = `<header><div><b>Live feed</b><small>Point at a post to see where it is on the map.</small></div><button data-dkclose aria-label="Hide the feed (F)" title="Hide the feed (F)">✕</button></header><div class="dkf-tabs" role="toolbar">${TABS.map(([k, l]) => `<button data-dkf="${k}" aria-pressed="${k === P.f}">${l}</button>`).join('')}</div><div class="dkf-list"></div>`;
    document.body.appendChild(p);
    p.querySelector('[data-dkclose]').onclick = () => setPanel(false);
    p.querySelector('.dkf-tabs').onclick = e => { const b = e.target.closest('[data-dkf]'); if (!b) return; P.f = b.dataset.dkf; P.n = 12; p.querySelectorAll('[data-dkf]').forEach(x => x.setAttribute('aria-pressed', x === b)); fill(); p.querySelector('.dkf-list').scrollTop = 0; };
    const list = p.querySelector('.dkf-list');
    list.addEventListener('click', e => {
      if (e.target.closest('.dkf-more')) { P.n += 12; fill(true); return; }
      const k = K(); if (!k) return;
      if (e.target.closest('[data-act],a,button,video,input,textarea')) { k.onFeedClick(e, P.items); return; }
      const post = e.target.closest('.post'); if (!post) return; const it = P.items.find(x => x.id === post.dataset.id);
      if (it && (it.place || it.refK)) fly(it);
    });
    list.addEventListener('dblclick', e => { const m = e.target.closest('.media'); if (m) { const b = m.closest('.post').querySelector('[data-act="like"]'); if (b && !b.classList.contains('on')) b.click(); } });
    list.addEventListener('mouseover', e => { const post = e.target.closest('.post'); if (post !== P.hover) { P.hover = post; const it = post && P.items.find(x => x.id === post.dataset.id); showPin(it && it.place); } });
    list.addEventListener('mouseleave', () => { P.hover = null; showPin(null); });
    return p;
  }
  function pick() {
    const k = K(); if (!k) return [];
    const all = (k.feedItems() || []).filter(x => x && x.kind !== 'ad');
    if (P.f === 'all') return all;
    return all.filter(x => x.kind === P.f);
  }
  function fill(keep) {
    const p = panelShell(), list = p.querySelector('.dkf-list'), k = K(); if (!k) return;
    P.items = pick();
    if (!P.items.length) { list.innerHTML = `<div class="dkf-empty">Nothing here right now.<br>Try “Everything”.</div>`; return; }
    const top = list.scrollTop;
    list.innerHTML = P.items.slice(0, P.n).map((x, i) => { try { return k.card(x, i); } catch (e) { return ''; } }).join('') + (P.items.length > P.n ? '<button class="dkf-more">Show more</button>' : '');
    list.querySelectorAll('.post').forEach(el => { const it = P.items.find(x => x.id === el.dataset.id); if (it && (it.place || it.refK)) el.classList.add('dk-hasplace'); });
    if (keep) list.scrollTop = top;
  }
  function map() { return window.__smokies && window.__smokies.map; }
  function showPin(pl) {
    const m = map(); if (P.pin) { P.pin.remove(); P.pin = null; }
    if (!m || !pl || pl.lng == null || !window.maplibregl) return;
    const el = document.createElement('div'); el.className = 'dk-pin'; el.innerHTML = '<i></i>';
    P.pin = new maplibregl.Marker({ element: el }).setLngLat([pl.lng, pl.lat]).addTo(m);
  }
  function fly(it) {
    const m = map(); if (!m) return;
    if (it.refK && window.Live && Live.focus) { Live.focus(it.refK, it.refI); return; }
    const sm = window.__smokies; if (sm.stopOrbit) sm.stopOrbit();
    m.flyTo({ center: [it.place.lng, it.place.lat], zoom: Math.max(m.getZoom(), 14.6), pitch: 62, duration: 2600, curve: 1.4, easing: sm.easeInOut, essential: true });
  }
  function pad() { const m = map(); if (!m || !WIDE.matches) return; const r = P.on && view() === 'map' ? 420 : 0; if ((m.getPadding().right || 0) !== r) m.easeTo({ padding: { top: 0, bottom: 0, left: 0, right: r }, duration: 550 }); }
  function setPanel(on, quiet) {
    P.on = !!on; if (!quiet) store.set('feed', P.on);
    document.body.classList.toggle('dk-feed', P.on);
    const b = $('#dkFeedBtn'); if (b) { b.setAttribute('aria-pressed', P.on); b.title = (P.on ? 'Hide' : 'Show') + ' the feed beside the map (F)'; }
    if (P.on) { panelShell(); fill(); } else showPin(null);
    pad();
  }
  function button() {
    let b = $('#dkFeedBtn'); if (b) return b;
    b = document.createElement('button'); b.id = 'dkFeedBtn'; b.className = 'panel'; b.setAttribute('aria-pressed', 'false');
    b.innerHTML = `${ICON.feed}<span>Feed</span>`; b.onclick = () => setPanel(!P.on);
    document.body.appendChild(b); place(); return b;
  }
  function place() { const b = $('#dkFeedBtn'), s = $('#uxshow'); if (!b) return; const r = s && parseFloat(getComputedStyle(s).right); b.style.right = (s && s.offsetWidth && !isNaN(r) ? r + s.offsetWidth + 10 : 330) + 'px'; } // measured without the slide, so it lines up during the animation too

  /* ---------- keyboard ---------- */
  const typing = t => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  const OVERLAYS = '#storyView,#storyMake,#createView,#sheetView,#dmView,#pplView,#reelsView,#newsView,#famView,#wallZoom,#bizView,#mktView,#grpView,#ckView,#evSheet,#buzzView,#srView,#searchView,#adView';
  const overlayOpen = () => [...document.querySelectorAll(OVERLAYS)].some(el => !el.hidden && getComputedStyle(el).display !== 'none' && el.offsetParent !== null) || document.body.classList.contains('ev-open') || document.body.classList.contains('ux-sheet-show');
  let cur = -1;
  function posts() { return [...document.querySelectorAll('#sv-feed #feed .post')].filter(p => p.offsetParent !== null); }
  function step(d) {
    const L = posts(); if (!L.length) return;
    const sv = $('#socialView');
    if (cur < 0 || !L[cur] || !L[cur].classList.contains('dk-on')) { const y = 70; cur = L.findIndex(p => p.getBoundingClientRect().bottom > y); if (cur < 0) cur = 0; if (d < 0) cur = Math.max(0, cur); else if (L[cur].getBoundingClientRect().top >= y - 2 && !L[cur].classList.contains('dk-on')) d = 0; }
    L.forEach(p => p.classList.remove('dk-on'));
    cur = Math.max(0, Math.min(L.length - 1, cur + d));
    const p = L[cur]; p.classList.add('dk-on');
    sv.scrollTo({ top: sv.scrollTop + p.getBoundingClientRect().top - 24, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  }
  function act(a) { const p = document.querySelector('#feed .post.dk-on'); const b = p && p.querySelector(`[data-act="${a}"]`); if (b) b.click(); }
  function help(show) {
    let h = $('#dkHelp');
    if (!show) { if (h) h.hidden = true; return; }
    if (!h) {
      h = document.createElement('div'); h.id = 'dkHelp';
      const k = (label, ...keys) => `<div class="k"><span>${label}</span><span>${keys.map(x => `<kbd>${x}</kbd>`).join('')}</span></div>`;
      h.innerHTML = `<div class="dk-help" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts"><button class="x" data-x aria-label="Close">✕</button><h2>Keyboard shortcuts</h2><p>Smokies Live works with just a keyboard. Press <kbd>?</kbd> any time to see this again.</p><div class="grid">
        <h3>Go to</h3>${k('Feed', '1')}${k('Map', '2')}${k('Today', '3')}${k('Your profile', '4')}${k('Search everything', '/')}${k('Share a post', 'N')}
        <h3>In the feed</h3>${k('Next post', 'J')}${k('Previous post', 'K')}${k('Like', 'L')}${k('Comment', 'C')}${k('Save', 'S')}${k('Show it on the map', 'M')}
        <h3>On the map</h3>${k('Move around', '←', '→', '↑', '↓')}${k('Zoom in / out', '+', '−')}${k('Turn and tilt', 'Shift', '←')}${k('Feed beside the map', 'F')}${k('Show on map switches', 'O')}${k('Find me', 'G')}
        <h3>Anywhere</h3>${k('Close a window', 'Esc')}${k('These shortcuts', '?')}</div></div>`;
      document.body.appendChild(h);
      h.addEventListener('click', e => { if (e.target === h || e.target.closest('[data-x]')) help(false); });
    }
    h.hidden = false; h.querySelector('[data-x]').focus();
  }
  function onKey(e) {
    if (!BIG.matches || e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || e.isComposing) return;
    const h = $('#dkHelp');
    if (h && !h.hidden) { if (e.key === 'Escape' || e.key === '?') { e.preventDefault(); help(false); } return; }
    if (e.key === '?') { e.preventDefault(); help(true); return; }
    if (overlayOpen() || document.body.classList.contains('picking')) return;
    const k = e.key.toLowerCase(), v = view(), go = to => { e.preventDefault(); Social.setView(to); };
    if (k === '1') return go('feed');
    if (k === '2') return go('map');
    if (k === '3') return go('today');
    if (k === '4') return go('profile');
    if (e.key === '/') { e.preventDefault(); if (window.Search) Search.open(); else { const i = $('#search input'); if (i) { go('map'); setTimeout(() => i.focus(), 350); } } return; }
    if (k === 'n') { e.preventDefault(); if (window.UX && UX.share) UX.share(); else Social.openCreate(); return; }
    if (v === 'feed') {
      if (k === 'j') { e.preventDefault(); step(1); } else if (k === 'k') { e.preventDefault(); step(-1); }
      else if (k === 'l') act('like'); else if (k === 'c') act('comment'); else if (k === 's') act('save'); else if (k === 'm') act('map');
      return;
    }
    if (v === 'map') {
      if (k === 'f' && WIDE.matches) { e.preventDefault(); setPanel(!P.on); }
      else if (k === 'o') { const b = $('#uxshow'); if (b) { e.preventDefault(); b.click(); } }
      else if (k === 'g') { const b = $('#mmLocate'); if (b) { e.preventDefault(); b.click(); } }
    }
  }

  /* ---------- follow the app as you move between tabs ---------- */
  function onView() {
    const v = view();
    if (v === 'feed') requestAnimationFrame(syncRows);
    if (v !== 'feed') { cur = -1; document.querySelectorAll('#feed .post.dk-on').forEach(p => p.classList.remove('dk-on')); }
    if (v === 'map' && WIDE.matches) {
      button(); place();
      if (P.on) fill(true);
      const m = map(); if (m) { pad(); if (BIG.matches && !typing(document.activeElement)) m.getCanvas().focus({ preventScroll: true }); }
      else waitMap();
    } else if (P.pin) showPin(null);
  }
  function waitMap() { let n = 0; const t = setInterval(() => { const m = map(); if (m || ++n > 120) { clearInterval(t); if (m) { m.once('idle', () => {}); pad(); if (view() === 'map' && !typing(document.activeElement)) m.getCanvas().focus({ preventScroll: true }); } } }, 250); }
  function init() {
    if (!window.Social || !document.getElementById('tabbar')) return setTimeout(init, 300);
    chrome(); arrows();
    P.on = store.get('feed', innerWidth >= 1280);
    document.body.classList.toggle('dk-feed', P.on && WIDE.matches);
    new MutationObserver(onView).observe(document.body, { attributes: true, attributeFilter: ['data-view'] });
    addEventListener('keydown', onKey);
    addEventListener('resize', () => { place(); if (!WIDE.matches) document.body.classList.remove('dk-feed'); else document.body.classList.toggle('dk-feed', P.on); pad(); });
    WIDE.addEventListener && WIDE.addEventListener('change', () => { const el = $('#sv-side'); if (WIDE.matches && el && !el.querySelector('.dk-side') && Social.setView) side(el); });
    // keep the side column and the map's feed fresh while they're open
    setInterval(() => { if (document.hidden || !WIDE.matches) return; if (view() === 'feed') refreshSide(); if (view() === 'map' && P.on && !P.hover) fill(true); }, 60000);
    let seen = null; setInterval(() => { const L = window.Live && Live.st, k = L && [!!L.wx, L.wx && L.wx.current && L.wx.current.time, (L.alerts || []).length, (L.fires || []).length, (L.events || []).length].join('|'); if (k !== seen) { seen = k; if (view() === 'feed') refreshSide(); } }, 2500); // the weather and alerts land a few seconds after the page opens
    onView();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  return { side, refreshSide, setPanel, help, P };
})();
window.Desk = Desk;
