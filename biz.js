/* =====================================================================
   LOCAL BUSINESSES: pages and deals.
   Restaurants, shops, attractions, cabins and services each get a page
   (photo, hours, call, directions, website) and post deals and specials
   that end on their own. People follow the places they like.
   - New pages and renamed pages wait for the admin's OK before anyone
     else sees them (supabase/12_businesses.sql enforces it), so nobody
     can make a fake page for someone else's business. Map place names
     are never changed by this.
   - "Featured" is set only by the admin: room for paid spots later.
   Reaches the app through window.Social, Locals, UX, __smokies.map.
   ===================================================================== */
const Biz = (() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TZ = 'America/New_York';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SITE = 'https://smokieslive.tech/';
  const KINDS = [['food', '🍽️', 'Food', 'Restaurant, cafe, bakery'], ['shop', '🛍️', 'Shops', 'Store, gallery, market'], ['fun', '🎢', 'Things to do', 'Attraction, show, tour'], ['stay', '🏡', 'Places to stay', 'Cabins, motel, campground'], ['service', '🧰', 'Services', 'Repairs, salon, rentals']];
  const KIND = Object.fromEntries(KINDS.map(k => [k[0], k]));
  const DEALS = [['deal', '🏷️', 'Deal'], ['special', '🍽️', 'Today\'s special'], ['locals', '🔑', 'Locals only'], ['music', '🎶', 'Live music'], ['hiring', '🧰', 'Hiring']];
  const DEAL = Object.fromEntries(DEALS.map(k => [k[0], k]));
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const TOWNS = ['Sevierville', 'Pigeon Forge', 'Gatlinburg', 'Wears Valley', 'Pittman Center', 'Cosby', 'Townsend', 'Kodak', 'Seymour', 'Strawberry Plains', 'Dandridge', 'Jefferson City', 'Newport', 'Maryville', 'Knoxville', 'Bryson City', 'Cherokee', 'Other'];

  const B = { list: [], deals: [], follows: new Set(), counts: {}, admin: false, loaded: false, loading: null, cat: 'all', q: '', stack: [], markers: [], pinsOn: false };
  const C = () => window.Social && Social.Cloud;
  const me = () => { const c = C(); return c && c.user ? c.user.id : null; };
  function toast(msg) { const t = $('#toast'); if (!t) return; t.textContent = msg; t.hidden = false; clearTimeout(t._t); t._t = setTimeout(() => t.hidden = true, 3200); }
  const resident = () => !!(window.Locals && Locals.S.resident && Locals.S.resident.ok);

  /* ---------- time, in Smokies time ---------- */
  function et(d = new Date()) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
    return { dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), min: (+p.hour % 24) * 60 + +p.minute };
  }
  const hm = s => +s.slice(0, 2) * 60 + +s.slice(2);
  const nice = s => { const h = +s.slice(0, 2), m = s.slice(2); return (h % 12 || 12) + (m !== '00' ? ':' + m : '') + (h < 12 || h === 24 ? ' AM' : ' PM'); };
  const range = r => r ? `${nice(r.slice(0, 4))} to ${nice(r.slice(5))}` : 'Closed';
  function openNow(b) { // { open, text } from the 7-day hours, handling past-midnight closings
    const h = b.hours; if (!h || h.every(x => !x)) return null;
    const t = et(), y = (t.dow + 6) % 7;
    const inside = (r, m) => { if (!r) return false; const a = hm(r.slice(0, 4)), z = hm(r.slice(5)); return z > a ? m >= a && m < z : m >= a || m < z; };
    const yr = h[y]; if (yr && hm(yr.slice(5)) < hm(yr.slice(0, 4)) && t.min < hm(yr.slice(5))) return { open: true, text: 'Open until ' + nice(yr.slice(5)) };
    const r = h[t.dow];
    if (r && inside(r, t.min) && !(hm(r.slice(5)) < hm(r.slice(0, 4)) && t.min < hm(r.slice(5)))) { const left = (hm(r.slice(5)) - t.min + 1440) % 1440; return { open: true, soon: left <= 45, text: left <= 45 ? 'Closes soon · ' + nice(r.slice(5)) : 'Open until ' + nice(r.slice(5)) }; }
    if (r && t.min < hm(r.slice(0, 4))) return { open: false, text: 'Opens ' + nice(r.slice(0, 4)) };
    for (let i = 1; i <= 7; i++) { const d = (t.dow + i) % 7; if (h[d]) return { open: false, text: `Opens ${i === 1 ? 'tomorrow' : DAYS[d].slice(0, 3)} ${nice(h[d].slice(0, 4))}` }; }
    return null;
  }
  function ends(d) {
    const t = new Date(d), now = new Date(), days = Math.round((startOf(t) - startOf(now)) / 864e5);
    const clock = t.toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).replace(':00', '');
    return days <= 0 ? (t - now < 3 * 3600e3 ? 'Ends ' + clock : 'Today until ' + clock) : days === 1 ? 'Ends tomorrow' : days < 7 ? 'Ends ' + t.toLocaleDateString('en-US', { timeZone: TZ, weekday: 'long' }) : 'Ends ' + t.toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric' });
  }
  function startOf(d) { const s = d.toLocaleDateString('en-CA', { timeZone: TZ }); return new Date(s + 'T00:00:00'); }
  const featured = b => !!b.featured_until && new Date(b.featured_until) > new Date() && b.status === 'live';
  const mine = b => b.owner === me();
  const live = () => B.list.filter(b => b.status === 'live');
  const dealsOf = id => B.deals.filter(d => d.business_id === id && new Date(d.ends_at) > new Date() && new Date(d.starts_at) <= new Date(Date.now() + 864e5));
  const byId = id => B.list.find(b => b.id === id);

  /* ---------- data ---------- */
  function load(force) {
    const c = C(); if (!c || !c.on) return Promise.resolve(false);
    if (B.loading && !force) return B.loading;
    B.loading = (async () => {
      const [bz, dl, fc, ad, fo] = await Promise.all([
        c.sb.from('businesses').select('*').order('name'),
        c.sb.from('deals').select('*').gt('ends_at', new Date().toISOString()).order('ends_at').limit(400),
        c.sb.rpc('follower_counts'),
        c.user ? c.sb.rpc('is_admin') : { data: false },
        c.user ? c.sb.from('business_follows').select('business_id').eq('user_id', c.user.id) : { data: [] },
      ]);
      if (bz.error) { B.off = true; B.loaded = true; return false; }
      B.off = false; B.list = bz.data || []; B.deals = dl.data || [];
      B.counts = Object.fromEntries((fc.data || []).map(r => [r.business_id, +r.n]));
      B.admin = ad.data === true; B.follows = new Set((fo.data || []).map(r => r.business_id));
      B.loaded = true; B.uid = c.user && c.user.id;
      if (!B.ch && c.sb.channel) B.ch = c.sb.channel('deals').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'deals' }, () => load(true).then(redraw)).subscribe();
      return true;
    })().finally(() => { B.loading = null; });
    return B.loading;
  }
  function redraw() {
    const v = $('#bizView'); if (v && !v.hidden) render(false);
    drawPins();
    if (document.body.dataset.view === 'today' && window.UX && UX.render) UX.render('today', $('#sv-today'));
  }

  /* ---------- the screen: a stack of pages over everything ---------- */
  function view() {
    let v = $('#bizView'); if (v) return v;
    v = document.createElement('section'); v.id = 'bizView'; v.hidden = true; v.setAttribute('role', 'dialog'); v.setAttribute('aria-label', 'Local businesses');
    document.body.appendChild(v);
    v.addEventListener('click', onClick); v.addEventListener('input', onInput); v.addEventListener('change', onChange);
    return v;
  }
  function open(page) {
    const v = view(); B.stack = [page || { p: 'dir' }];
    v.hidden = false; v.classList.remove('out'); document.body.classList.add('biz-open');
    render(true);
    if (!B.loaded || (me() || null) !== (B.uid || null)) load(true).then(() => render(false));
  }
  function push(page) { B.stack.push(page); render(true); }
  function back() { if (B.stack.length > 1) { B.stack.pop(); render(true, true); } else close(); }
  function close() {
    const v = $('#bizView'); if (!v || v.hidden) return; v.classList.add('out'); document.body.classList.remove('biz-open');
    setTimeout(() => { if (v.classList.contains('out')) { v.hidden = true; v.classList.remove('out'); v.innerHTML = ''; } }, 260);
    if (/^#biz/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
  }
  function render(anim, rev) {
    const v = view(), top = B.stack[B.stack.length - 1]; if (!top) return;
    const keepY = !anim && v.querySelector('.bz-page') ? v.querySelector('.bz-page').scrollTop : 0;
    const html = { dir: dirHTML, page: pageHTML, edit: editHTML, deal: dealHTML }[top.p](top);
    v.innerHTML = `<div class="bz-page${anim && !reduce ? (rev ? ' back' : ' in') : ''}">${html}</div>`;
    const pg = v.querySelector('.bz-page'); pg.scrollTop = keepY;
    if (top.p === 'page') { const b = byId(top.id); if (b) history.replaceState(null, '', '#biz=' + b.id); }
    else if (top.p === 'dir') history.replaceState(null, '', '#biz');
  }
  const head = (title, right = '') => `<header class="bz-top"><button class="bz-ib" data-a="back" aria-label="Back">‹</button><b>${esc(title)}</b>${right || '<span class="bz-sp"></span>'}</header>`;

  /* ---------- directory ---------- */
  function logo(b, cls = '') { return b.logo_url ? `<span class="bz-logo ${cls}"><img src="${esc(b.logo_url)}" alt="" loading="lazy"></span>` : `<span class="bz-logo ${cls} e">${KIND[b.kind] ? KIND[b.kind][1] : '🏪'}</span>`; }
  function pill(b) { const o = openNow(b); return o ? `<span class="bz-pill ${o.open ? (o.soon ? 'soon' : 'open') : 'shut'}">${esc(o.text)}</span>` : ''; }
  function dealCard(d, i) {
    const b = byId(d.business_id); if (!b) return '';
    const lock = d.kind === 'locals' && !resident() && !mine(b);
    return `<button class="bz-deal${lock ? ' lock' : ''}" data-a="biz" data-id="${b.id}" style="animation-delay:${Math.min(i, 8) * 45}ms">
      <span class="ph">${d.image_url && !lock ? `<img src="${esc(d.image_url)}" alt="" loading="lazy">` : `<i>${lock ? '🔒' : DEAL[d.kind][1]}</i>`}</span>
      <span class="k">${DEAL[d.kind][1]} ${esc(DEAL[d.kind][2])}</span><b>${esc(lock ? 'A deal just for locals' : d.title)}</b><small>${esc(b.name)}</small><em>${esc(ends(d.ends_at))}</em></button>`;
  }
  function row(b, i) {
    const n = dealsOf(b.id).length, f = featured(b);
    return `<button class="bz-row${f ? ' feat' : ''}" data-a="biz" data-id="${b.id}" style="animation-delay:${Math.min(i, 12) * 40}ms">${logo(b)}
      <span class="t"><b>${esc(b.name)}${B.follows.has(b.id) ? ' <i class="fl" title="Following">★</i>' : ''}</b><small>${esc(KIND[b.kind] ? KIND[b.kind][2] : '')}${b.town ? ' · ' + esc(b.town) : ''}</small>${pill(b)}</span>
      ${f ? '<span class="bz-feat">Featured</span>' : n ? `<span class="bz-n">${n} deal${n > 1 ? 's' : ''}</span>` : ''}<i class="ch">›</i></button>`;
  }
  function sortDeals(list) {
    const score = d => { const b = byId(d.business_id); return (b && featured(b) ? 0 : 1e13) + (B.follows.has(d.business_id) ? 0 : 5e12) + +new Date(d.ends_at); };
    return list.slice().sort((a, b) => score(a) - score(b));
  }
  function dirHTML() {
    const c = C(), on = c && c.on;
    const myPages = B.list.filter(mine);
    const right = `<button class="bz-add" data-a="${myPages.length ? (myPages.length === 1 ? 'biz' : 'mine') : 'new'}" ${myPages.length === 1 ? `data-id="${myPages[0].id}"` : ''}>${myPages.length ? 'Your business' : '+ Add yours'}</button>`;
    if (!on) return head('Local businesses', '') + `<div class="bz-body"><div class="bz-empty"><span>🏪</span><b>Local business pages</b><p>Restaurants, shops and cabins post their deals and specials here. This needs the full Smokies Live site with accounts switched on.</p></div></div>`;
    if (!B.loaded) return head('Local businesses', right) + `<div class="bz-body"><div class="bz-load"><i></i><i></i><i></i></div></div>`;
    if (B.off) return head('Local businesses', '') + `<div class="bz-body"><div class="bz-empty"><span>🛠️</span><b>Almost ready</b><p>Business pages switch on once the database update is in. Check back soon.</p></div></div>`;
    const q = B.q.trim().toLowerCase(), words = q.split(/\s+/).filter(Boolean);
    const match = b => (B.cat === 'all' || (B.cat === 'follow' ? B.follows.has(b.id) : b.kind === B.cat)) && words.every(w => `${b.name} ${b.town || ''} ${b.about || ''} ${KIND[b.kind] ? KIND[b.kind][2] : ''}`.toLowerCase().includes(w));
    const pages = live().filter(match).sort((a, b) => (featured(b) - featured(a)) || (B.follows.has(b.id) - B.follows.has(a.id)) || (dealsOf(b.id).length > 0) - (dealsOf(a.id).length > 0) || a.name.localeCompare(b.name));
    const deals = sortDeals(B.deals.filter(d => { const b = byId(d.business_id); return b && b.status === 'live' && match(b) && dealsOf(b.id).includes(d); }));
    const pend = B.admin ? B.list.filter(b => b.status === 'pending') : [];
    const waiting = myPages.filter(b => b.status !== 'live');
    const board = window.Locals && Locals.itemsOf ? Locals.itemsOf('B').slice(0, 6) : [];
    const chips = [['all', '', 'All'], ...KINDS.map(k => [k[0], k[1], k[2]]), ...(B.follows.size ? [['follow', '★', 'Following']] : [])];
    return head('Local businesses', right) + `<div class="bz-body">
      <label class="bz-search"><span>⌕</span><input type="search" data-in="q" placeholder="Search restaurants, shops, towns" value="${esc(B.q)}" enterkeyhint="search" aria-label="Search local businesses"></label>
      <div class="bz-chips">${chips.map(([k, ic, l]) => `<button data-a="cat" data-k="${k}" aria-pressed="${B.cat === k}">${ic ? ic + ' ' : ''}${esc(l)}</button>`).join('')}</div>
      ${B.admin && window.Ads ? Ads.adminHTML() : ''}
      ${pend.length ? `<div class="bz-sec"><div class="bz-eye hot">Waiting for your OK · ${pend.length}</div>${pend.map(b => `<div class="bz-rev">${row(b, 0)}<div class="acts"><button class="bz-btn go" data-a="review" data-id="${b.id}" data-s="live">Approve</button><button class="bz-btn" data-a="review" data-id="${b.id}" data-s="hidden">Turn down</button></div></div>`).join('')}<p class="bz-fine">Only approve a page if it really belongs to the person who made it. A quick call to the business is the surest check.</p></div>` : ''}
      ${waiting.length ? waiting.map(b => `<button class="bz-note" data-a="biz" data-id="${b.id}"><span>${b.status === 'pending' ? '⏳' : '🚫'}</span><span><b>${esc(b.name)} is ${b.status === 'pending' ? 'waiting for approval' : 'not approved'}</b><small>${b.status === 'pending' ? 'We check every page belongs to its real owner, usually within a day. You can set it up and post deals meanwhile.' : esc(b.note || 'Tap to see why or make changes.')}</small></span></button>`).join('') : ''}
      ${deals.length ? `<div class="bz-sec"><div class="bz-eye">Deals right now</div><div class="bz-deals">${deals.slice(0, 14).map(dealCard).join('')}</div></div>` : ''}
      <div class="bz-sec"><div class="bz-eye">${B.cat === 'follow' ? 'Places you follow' : B.cat === 'all' ? 'Local places' : esc(KIND[B.cat][2])}${pages.length ? ` · ${pages.length}` : ''}</div>
        ${pages.length ? `<div class="bz-list">${pages.map(row).join('')}</div>` : q || B.cat !== 'all' ? `<p class="bz-fine pad">Nothing matches yet. ${B.cat !== 'all' ? '<button class="bz-lnk" data-a="cat" data-k="all">Show all</button>' : ''}</p>` : `<div class="bz-empty sm"><span>🌱</span><b>The first pages are on their way</b><p>Know a great local spot? Tell the owner they can make a free page here.</p></div>`}
      </div>
      ${myPages.length ? '' : `<button class="bz-own" data-a="new"><span>🏪</span><span><b>Own a restaurant, shop or cabin?</b><small>Make a free page. Post your specials, deals, live music and job openings. People nearby see them on the map and in Today.</small></span><i>›</i></button>`}
      ${board.length ? `<div class="bz-sec"><div class="bz-eye">From the neighbor board<button class="bz-more" data-a="board">See all ›</button></div><div class="bz-list">${board.map((it, i) => { const lock = it.cat === 'local' && !resident(); return `<div class="bz-row small" style="animation-delay:${i * 40}ms"><span class="bz-logo e">${lock ? '🔒' : it.def[1]}</span><span class="t"><b>${esc(lock ? 'Locals-only deal' : it.def[0] + (it.name ? ' · ' + it.name : ''))}</b><small>${esc(lock ? 'Check that you live here to see it' : (it.text || '').slice(0, 90))}</small></span></div>`; }).join('')}</div></div>` : ''}
      <p class="bz-fine pad">Every page is checked to belong to its real owner before it shows. Deals end on their own.</p></div>`;
  }

  /* ---------- a business page ---------- */
  function pageHTML(top) {
    const b = byId(top.id);
    if (!b) return head('Business') + `<div class="bz-body"><div class="bz-empty"><span>${B.loaded ? '🔍' : '⏳'}</span><b>${B.loaded ? 'This page isn\'t available' : 'Loading…'}</b>${B.loaded ? '<p>It may be waiting for approval or was taken down.</p>' : ''}</div></div>`;
    const o = openNow(b), t = et(), list = sortDeals(dealsOf(b.id)), own = mine(b), fol = B.follows.has(b.id), n = B.counts[b.id] || 0;
    const later = own ? B.deals.filter(d => d.business_id === b.id && new Date(d.starts_at) > new Date(Date.now() + 864e5)) : [];
    const acts = [
      b.phone ? `<a class="bz-act" href="tel:${esc(b.phone.replace(/[^0-9+]/g, ''))}"><i>📞</i>Call</a>` : '',
      b.lng != null ? `<a class="bz-act" href="https://www.google.com/maps/dir/?api=1&destination=${b.lat},${b.lng}" target="_blank" rel="noopener"><i>🧭</i>Directions</a>` : '',
      b.website ? `<a class="bz-act" href="${esc(b.website)}" target="_blank" rel="noopener"><i>🌐</i>Website</a>` : '',
      b.lng != null ? `<button class="bz-act" data-a="fly" data-id="${b.id}"><i>🗺️</i>Map</button>` : '',
      `<button class="bz-act" data-a="share" data-id="${b.id}"><i>↗</i>Share</button>`,
    ].join('');
    const st = b.status !== 'live' ? `<div class="bz-note static"><span>${b.status === 'pending' ? '⏳' : '🚫'}</span><span><b>${b.status === 'pending' ? 'Waiting for approval' : 'Not approved'}</b><small>${b.status === 'pending' ? 'Only you can see this page until it\'s checked. Usually within a day.' : esc(b.note || 'This page is hidden. Make changes and it can be checked again.')}</small></span></div>` : '';
    const dealRow = (d, i) => { const lock = d.kind === 'locals' && !resident() && !own; return `<div class="bz-dl${lock ? ' lock' : ''}" style="animation-delay:${i * 50}ms">${d.image_url && !lock ? `<img src="${esc(d.image_url)}" alt="" loading="lazy">` : ''}<div><span class="k">${lock ? '🔒' : DEAL[d.kind][1]} ${esc(DEAL[d.kind][2])}</span><b>${esc(lock ? 'A deal just for locals' : d.title)}</b>${d.details && !lock ? `<p>${esc(d.details)}</p>` : ''}${lock ? `<p>Check that you live in Sevier County to see it. <button class="bz-lnk" data-a="resident">Check with my location</button></p>` : ''}<em>${new Date(d.starts_at) > new Date() ? 'Starts ' + new Date(d.starts_at).toLocaleDateString('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' }) + ' · ' : ''}${esc(ends(d.ends_at))}</em>${own && b.status === 'live' && window.Ads && new Date(d.ends_at) > new Date() ? `<button class="bz-lnk" data-ads="deal" data-id="${d.id}" data-b="${b.id}">📣 Boost</button> ` : ''}${own || B.admin ? `<button class="bz-lnk del" data-a="deldeal" data-id="${d.id}">Remove</button>` : ''}</div></div>`; };
    return `<header class="bz-top over"><button class="bz-ib" data-a="back" aria-label="Back">‹</button><span class="bz-sp"></span>${own ? `<button class="bz-ib txt" data-a="edit" data-id="${b.id}">Edit</button>` : '<span class="bz-sp"></span>'}</header>
      <div class="bz-cover">${b.cover_url ? `<img src="${esc(b.cover_url)}" alt="">` : `<div class="bz-art k-${esc(b.kind)}"><span>${KIND[b.kind] ? KIND[b.kind][1] : '🏪'}</span></div>`}</div>
      <div class="bz-body bz-hero">${logo(b, 'big')}
        <h2>${esc(b.name)}</h2>
        <div class="bz-sub">${esc(KIND[b.kind] ? KIND[b.kind][2] : '')}${b.town ? ' · ' + esc(b.town) : ''}${featured(b) ? ' · <span class="bz-feat">Featured</span>' : ''}</div>
        <div class="bz-sub2">${o ? `<span class="bz-pill ${o.open ? (o.soon ? 'soon' : 'open') : 'shut'}">${esc(o.text)}</span>` : ''}${n ? `<span class="bz-cnt">${n} follower${n > 1 ? 's' : ''}</span>` : ''}</div>
        ${b.status === 'live' && !own ? `<button class="bz-follow${fol ? ' on' : ''}" data-a="follow" data-id="${b.id}" aria-pressed="${fol}">${fol ? '★ Following' : '☆ Follow'}</button>` : ''}
        ${st}
        <div class="bz-acts">${acts}</div>
        ${own ? `<button class="bz-btn go wide" data-a="deal" data-id="${b.id}">＋ Post a deal or special</button>` : ''}
        ${own && b.status === 'live' && window.Ads ? `<button class="bz-btn wide" data-ads="mine" data-id="${b.id}">📣 Boost and see your ad results</button>` : ''}
        <div class="bz-sec"><div class="bz-eye">${list.length ? 'Deals and specials' : own ? 'Your deals' : 'Deals and specials'}</div>${list.length ? list.map(dealRow).join('') : `<p class="bz-fine">${own ? 'Nothing running. Post today\'s special or a deal and followers see it first.' : 'No deals right now. Follow to see them first.'}</p>`}${later.length ? `<div class="bz-eye" style="margin-top:14px">Coming up</div>${later.map(dealRow).join('')}` : ''}</div>
        ${(own || B.admin) && b.status === 'live' ? `<div class="bz-sec gw-qrsec"><div class="bz-eye">Bring customers in</div><button class="bz-btn wide" data-grow="bizqr" data-id="${b.id}">▦ Get your QR code sign</button><p class="bz-fine" data-grow-scans="${b.id}">Print it for the counter, menus or the cabin fridge. A phone camera opens this page.</p></div>` : ''}
        ${b.about ? `<div class="bz-sec"><div class="bz-eye">About</div><p class="bz-about">${esc(b.about)}</p></div>` : ''}
        ${b.hours && b.hours.some(Boolean) ? `<div class="bz-sec"><div class="bz-eye">Hours</div><div class="bz-hours">${[1, 2, 3, 4, 5, 6, 0].map(d => `<div class="${d === t.dow ? 'today' : ''}"><span>${DAYS[d]}</span><b>${esc(range(b.hours[d]))}</b></div>`).join('')}</div></div>` : ''}
        ${b.address ? `<div class="bz-sec"><div class="bz-eye">Address</div><p class="bz-about">${esc(b.address)}${b.town ? ', ' + esc(b.town) : ''}</p></div>` : ''}
        ${B.admin ? `<div class="bz-sec adm"><div class="bz-eye">Admin</div><div class="acts">${b.status !== 'live' ? `<button class="bz-btn go" data-a="review" data-id="${b.id}" data-s="live">Approve</button>` : `<button class="bz-btn" data-a="review" data-id="${b.id}" data-s="hidden">Hide page</button>`}${featured(b) ? `<button class="bz-btn" data-a="feature" data-id="${b.id}" data-d="0">Stop featuring</button>` : b.status === 'live' ? `<button class="bz-btn" data-a="feature" data-id="${b.id}" data-d="30">Feature 30 days</button>` : ''}</div>${featured(b) ? `<p class="bz-fine">Featured until ${new Date(b.featured_until).toLocaleDateString('en-US', { timeZone: TZ, month: 'long', day: 'numeric' })}. Shows first in the list and in Today.</p>` : ''}</div>` : ''}
        ${b.status === 'live' ? '<p class="bz-fine pad">✓ Checked to belong to its owner.</p>' : ''}
      </div>`;
  }

  /* ---------- make or edit a page ---------- */
  function blank() { return { name: '', kind: 'food', about: '', phone: '', website: '', address: '', town: 'Sevierville', lng: null, lat: null, place: '', hours: ['', '1100-2100', '1100-2100', '1100-2100', '1100-2100', '1100-2200', '1100-2200'], logo: null, cover: null, logo_url: null, cover_url: null }; }
  function editHTML(top) {
    const d = top.d; const hr = s => s ? s.slice(0, 2) + ':' + s.slice(2) : '';
    return head(top.id ? 'Edit your page' : 'Your business page', `<button class="bz-add" data-a="save">${top.busy ? 'Saving…' : 'Save'}</button>`) + `<div class="bz-body bz-form">
      ${top.id ? '' : '<p class="bz-lead">Make a free page for your restaurant, shop, attraction or cabin. We check that it\'s really yours before it goes public, usually within a day.</p>'}
      <label class="bz-photo cover">${d.cover || d.cover_url ? `<img src="${esc(d.cover || d.cover_url)}" alt="">` : '<span>📷 Add a cover photo<small>Your storefront, dining room or best dish</small></span>'}<input type="file" accept="image/*" data-file="cover" hidden></label>
      <div class="bz-frow"><label class="bz-photo logo">${d.logo || d.logo_url ? `<img src="${esc(d.logo || d.logo_url)}" alt="">` : '<span>Logo</span>'}<input type="file" accept="image/*" data-file="logo" hidden></label>
        <label class="bz-f grow">Business name<input data-in="name" maxlength="60" value="${esc(d.name)}" placeholder="Joe's Diner" autocomplete="organization"></label></div>
      ${top.id && top.wasLive ? '<p class="bz-fine">Changing the name sends the page back to be checked again.</p>' : ''}
      <div class="bz-f">What kind of place?<div class="bz-kinds">${KINDS.map(([k, ic, n, s]) => `<button data-a="kind" data-k="${k}" aria-pressed="${d.kind === k}"><span>${ic}</span><b>${esc(n)}</b><small>${esc(s)}</small></button>`).join('')}</div></div>
      <label class="bz-f">About<textarea data-in="about" maxlength="600" rows="3" placeholder="What you're known for, in a sentence or two.">${esc(d.about)}</textarea></label>
      <label class="bz-f">Phone<input data-in="phone" type="tel" maxlength="20" value="${esc(d.phone)}" placeholder="(865) 555-0100" autocomplete="tel"></label>
      <label class="bz-f">Website<input data-in="website" type="url" maxlength="200" value="${esc(d.website)}" placeholder="yourplace.com" autocomplete="url" inputmode="url"></label>
      <label class="bz-f">Street address<input data-in="address" maxlength="120" value="${esc(d.address)}" placeholder="123 Parkway" autocomplete="street-address"></label>
      <label class="bz-f">Town<select data-in="town">${TOWNS.map(t => `<option${t === d.town ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
      <button class="bz-place" data-a="pick"><span>📍</span><span><b>${d.lng != null ? esc(d.place || 'Pinned on the map') : 'Put it on the map'}</b><small>${d.lng != null ? 'Tap to move the pin' : 'So people can find you and get directions'}</small></span></button>
      <div class="bz-f">Hours <button class="bz-lnk" data-a="copyhours">Same as Monday every day</button>
        <div class="bz-hedit">${[1, 2, 3, 4, 5, 6, 0].map(i => { const r = d.hours[i]; return `<div class="${r ? '' : 'off'}"><span>${DAYS[i].slice(0, 3)}</span><input type="time" data-h="${i}:0" value="${hr(r && r.slice(0, 4))}" ${r ? '' : 'disabled'} aria-label="${DAYS[i]} opens"><i>to</i><input type="time" data-h="${i}:1" value="${hr(r && r.slice(5))}" ${r ? '' : 'disabled'} aria-label="${DAYS[i]} closes"><button data-a="closed" data-i="${i}" aria-pressed="${!r}">${r ? 'Open' : 'Closed'}</button></div>`; }).join('')}</div></div>
      <button class="bz-btn go wide big" data-a="save">${top.busy ? 'Saving…' : top.id ? 'Save changes' : 'Send for approval'}</button>
      ${top.id ? `<button class="bz-lnk del center" data-a="delbiz" data-id="${top.id}">Delete this page</button>` : '<p class="bz-fine">By making a page you confirm you own or manage this business.</p>'}
    </div>`;
  }
  function startEdit(id) {
    if (!me()) return needSign('Sign in to make a page for your business', () => startEdit(id));
    const b = id && byId(id);
    if (!id && B.list.filter(mine).length >= 3) return toast('You can have up to 3 business pages');
    const d = b ? { ...blank(), ...b, about: b.about || '', phone: b.phone || '', website: b.website || '', address: b.address || '', town: b.town || 'Sevierville', place: b.lng != null ? 'Pinned on the map' : '', hours: (b.hours || blank().hours).slice(), logo: null, cover: null } : blank();
    push({ p: 'edit', id: id || null, d, wasLive: b && b.status === 'live' });
  }
  async function save(top) {
    const d = top.d, c = C(); if (top.busy) return;
    if (d.name.trim().length < 2) return toast('Add the business name');
    let web = d.website.trim(); if (web && !/^https?:\/\//i.test(web)) web = 'https://' + web; web = web.replace(/^http:/i, 'https:');
    if (web && !/^https:\/\/[^\s/]+\.[^\s]+$/i.test(web)) return toast('That website doesn\'t look right');
    const phone = d.phone.trim(); if (phone && !/^[0-9 ()+.-]{7,20}$/.test(phone)) return toast('That phone number doesn\'t look right');
    top.busy = true; render(false);
    try {
      const stamp = Date.now().toString(36);
      const logo_url = d.logo ? await c.upload(d.logo, 'biz-logo-' + stamp) : d.logo_url;
      const cover_url = d.cover ? await c.upload(d.cover, 'biz-cover-' + stamp) : d.cover_url;
      const row = { name: d.name.trim().slice(0, 60), kind: d.kind, about: d.about.trim().slice(0, 600) || null, phone: phone || null, website: web || null, address: d.address.trim().slice(0, 120) || null, town: d.town, lng: d.lng, lat: d.lat, hours: d.hours.some(Boolean) ? d.hours : null, logo_url: logo_url || null, cover_url: cover_url || null };
      const r = top.id ? await c.sb.from('businesses').update(row).eq('id', top.id).select().single() : await c.sb.from('businesses').insert(row).select().single();
      if (r.error) throw r.error;
      await load(true); B.stack.pop();
      if (top.id) { toast(top.wasLive && r.data.status === 'pending' ? 'Saved. The new name will be checked first.' : 'Saved'); render(true, true); }
      else { push({ p: 'page', id: r.data.id }); toast('Sent for approval. You can post deals meanwhile.'); }
    } catch (e) { top.busy = false; render(false); toast('Could not save: ' + String(e.message || e).slice(0, 70)); }
  }

  /* ---------- post a deal ---------- */
  function dateKey(d) { return d.toLocaleDateString('en-CA', { timeZone: TZ }); }
  function etDate(day, hhmm) { // a wall-clock time in the Smokies, as a real Date
    const guess = new Date(`${day}T${hhmm}:00-05:00`), off = new Date(guess.toLocaleString('en-US', { timeZone: TZ })) - new Date(guess.toLocaleString('en-US', { timeZone: 'UTC' }));
    return new Date(new Date(`${day}T${hhmm}:00Z`) - off);
  }
  const WHEN = [['today', 'Today'], ['tomorrow', 'Tomorrow'], ['weekend', 'This weekend'], ['week', 'A week'], ['month', 'A month'], ['pick', 'Pick a day']];
  function dealWindow(d) {
    const now = new Date(), day = dateKey(now), add = n => dateKey(new Date(Date.now() + n * 864e5)), t = et();
    if (d.when === 'today') return [now, etDate(day, '23:59')];
    if (d.when === 'tomorrow') return [etDate(add(1), '00:00'), etDate(add(1), '23:59')];
    if (d.when === 'weekend') { const toFri = (5 - t.dow + 7) % 7, toSun = (7 - t.dow) % 7; return [t.dow === 5 || t.dow === 6 || t.dow === 0 ? now : etDate(add(toFri), '00:00'), etDate(add(toSun), '23:59')]; }
    if (d.when === 'week') return [now, etDate(add(7), '23:59')];
    if (d.when === 'month') return [now, new Date(Date.now() + 30 * 864e5)];
    return [now, etDate(d.until, '23:59')];
  }
  function dealHTML(top) {
    const d = top.d, b = byId(top.id);
    return head('Post a deal', `<button class="bz-add" data-a="post">${top.busy ? 'Posting…' : 'Post'}</button>`) + `<div class="bz-body bz-form">
      <p class="bz-lead">From <b>${esc(b ? b.name : '')}</b>. Shows on your page, in the deals list and on the map until it ends.</p>
      <div class="bz-kinds row">${DEALS.map(([k, ic, n]) => `<button data-a="dkind" data-k="${k}" aria-pressed="${d.kind === k}"><span>${ic}</span><b>${esc(n)}</b></button>`).join('')}</div>
      ${d.kind === 'locals' ? '<p class="bz-fine">Only people who checked that they live in Sevier County see the details.</p>' : ''}
      <label class="bz-f">Headline<input data-in="title" maxlength="80" value="${esc(d.title)}" placeholder="${{ deal: '2-for-1 pancakes before 10', special: 'Smoked trout with cornbread, $14', locals: '15% off with a Sevier County ID', music: 'The Ridge Runners, 7 to 10 PM', hiring: 'Hiring line cooks, $18 an hour' }[d.kind]}"></label>
      <label class="bz-f">Details <small>(optional)</small><textarea data-in="details" maxlength="400" rows="3" placeholder="Times, the fine print, how to claim it.">${esc(d.details)}</textarea></label>
      <label class="bz-photo wide">${d.img ? `<img src="${esc(d.img)}" alt="">` : '<span>📷 Add a photo<small>Deals with a photo get noticed</small></span>'}<input type="file" accept="image/*" data-file="img" hidden></label>
      <div class="bz-f">How long does it run?<div class="bz-when">${WHEN.map(([k, l]) => `<button data-a="when" data-k="${k}" aria-pressed="${d.when === k}">${esc(l)}</button>`).join('')}</div>
        ${d.when === 'pick' ? `<input type="date" data-in="until" value="${esc(d.until)}" min="${dateKey(new Date())}" max="${dateKey(new Date(Date.now() + 30 * 864e5))}" aria-label="Last day">` : ''}
        <p class="bz-fine">${esc(ends(dealWindow(d)[1].toISOString()))}. It disappears on its own after that.</p></div>
      <button class="bz-btn go wide big" data-a="post">${top.busy ? 'Posting…' : 'Post it'}</button></div>`;
  }
  async function postDeal(top) {
    const d = top.d, c = C(); if (top.busy) return;
    if (d.title.trim().length < 2) return toast('Add a headline');
    const [s, e] = dealWindow(d); if (!(e > new Date())) return toast('Pick a day that hasn\'t passed');
    top.busy = true; render(false);
    try {
      const image_url = d.img ? await c.upload(d.img, 'deal-' + Date.now().toString(36)) : null;
      const { error } = await c.sb.from('deals').insert({ business_id: top.id, kind: d.kind, title: d.title.trim().slice(0, 80), details: d.details.trim().slice(0, 400) || null, image_url, starts_at: s.toISOString(), ends_at: e.toISOString() });
      if (error) throw error;
      await load(true); B.stack.pop(); render(true, true); toast('Deal posted'); drawPins();
    } catch (er) { top.busy = false; render(false); toast('Could not post: ' + String(er.message || er).slice(0, 70)); }
  }

  /* ---------- photos ---------- */
  function shrink(file, max) { return new Promise((res, rej) => { const img = new Image(); img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)); const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k); cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(img.src); res(cv.toDataURL('image/jpeg', 0.84)); }; img.onerror = rej; img.src = URL.createObjectURL(file); }); }

  /* ---------- taps ---------- */
  function needSign(why, after) {
    toast(why); close();
    if (window.Social && Social.setView) Social.setView('profile');
  }
  async function onClick(e) {
    const el = e.target.closest('[data-a]'); if (!el) return;
    const a = el.dataset.a, top = B.stack[B.stack.length - 1], c = C(), id = el.dataset.id;
    if (el.tagName === 'BUTTON') e.preventDefault();
    if (!reduce && el.classList) { el.classList.remove('bz-pop'); void el.offsetWidth; el.classList.add('bz-pop'); }
    if (a === 'back') return back();
    if (a === 'cat') { B.cat = el.dataset.k; return render(false); }
    if (a === 'biz') return push({ p: 'page', id });
    if (a === 'mine') { B.cat = 'all'; B.q = ''; const m = B.list.filter(mine); return push({ p: 'page', id: m[0].id }); }
    if (a === 'new') return startEdit(null);
    if (a === 'edit') return startEdit(id);
    if (a === 'deal') { if (!me()) return needSign('Sign in to post a deal'); return push({ p: 'deal', id, d: { kind: 'special', title: '', details: '', img: null, when: 'today', until: dateKey(new Date(Date.now() + 2 * 864e5)) } }); }
    if (a === 'board') { close(); if (window.Locals) { if (window.Social) Social.setView('map'); setTimeout(() => Locals.openHub('board'), 150); } return; }
    if (a === 'fly') { const b = byId(id); close(); if (window.Social) Social.setView('map'); setPins(true); setTimeout(() => { const m = window.__smokies && __smokies.map; if (m) m.flyTo({ center: [b.lng, b.lat], zoom: 16.2, pitch: 58, duration: 2600, essential: true }); }, 350); return; }
    if (a === 'share') { const b = byId(id), url = SITE + '#biz=' + id; try { if (navigator.share) await navigator.share({ title: b.name, text: b.name + ' on Smokies Live', url }); else { await navigator.clipboard.writeText(url); toast('Link copied'); } } catch (er) { } return; }
    if (a === 'follow') {
      if (!me()) return needSign('Sign in to follow places you like');
      const on = B.follows.has(id); on ? B.follows.delete(id) : B.follows.add(id); B.counts[id] = Math.max(0, (B.counts[id] || 0) + (on ? -1 : 1)); render(false);
      const r = on ? await c.sb.from('business_follows').delete().eq('user_id', me()).eq('business_id', id) : await c.sb.from('business_follows').insert({ business_id: id });
      if (r.error) { on ? B.follows.add(id) : B.follows.delete(id); B.counts[id] += on ? 1 : -1; render(false); toast('Could not update. Try again.'); }
      else if (!on) toast('Following. Their deals show first for you.');
      return;
    }
    if (a === 'resident') { close(); if (window.Locals) { Social.setView('map'); setTimeout(() => Locals.openHub('board'), 150); } return; }
    if (a === 'review') { const why = el.dataset.s === 'hidden' ? (prompt('Reason, shown to the owner (optional):', 'We could not confirm this is your business.') ?? null) : null; if (el.dataset.s === 'hidden' && why === null) return; const r = await c.sb.rpc('review_business', { bid: id, new_status: el.dataset.s, why }); if (r.error) return toast('Could not change it: ' + r.error.message); toast(el.dataset.s === 'live' ? 'Approved. It\'s public now.' : 'Hidden'); await load(true); return render(false); }
    if (a === 'feature') { const r = await c.sb.rpc('feature_business', { bid: id, days: +el.dataset.d }); if (r.error) return toast('Could not change it'); toast(+el.dataset.d ? 'Featured for 30 days' : 'No longer featured'); await load(true); return render(false); }
    if (a === 'deldeal') { if (!confirm('Remove this deal?')) return; const r = await c.sb.from('deals').delete().eq('id', id); if (r.error) return toast('Could not remove it'); B.deals = B.deals.filter(d => d.id !== id); drawPins(); return render(false); }
    if (a === 'delbiz') { if (!confirm('Delete this page and all its deals? This can\'t be undone.')) return; const r = await c.sb.from('businesses').delete().eq('id', id); if (r.error) return toast('Could not delete it'); await load(true); B.stack = [{ p: 'dir' }]; toast('Page deleted'); drawPins(); return render(true, true); }
    if (!top) return;
    if (top.p === 'edit') {
      const d = top.d;
      if (a === 'kind') { d.kind = el.dataset.k; return render(false); }
      if (a === 'closed') { const i = +el.dataset.i; d.hours[i] = d.hours[i] ? '' : (d.hours[1] || '1100-2100'); return render(false); }
      if (a === 'copyhours') { for (let i = 0; i < 7; i++) d.hours[i] = d.hours[1]; return render(false); }
      if (a === 'pick') {
        if (!(window.Social && Social.pickPlace)) return;
        const v = $('#bizView'); v.hidden = true;
        const m = window.__smokies && __smokies.map, cc = m ? m.getCenter() : { lng: -83.56, lat: 35.87 };
        const p = await Social.pickPlace(d.lng != null ? { name: d.name || d.place, lng: d.lng, lat: d.lat } : { name: '', lng: cc.lng, lat: cc.lat }, 'Where is ' + (d.name.trim() || 'your business') + '?');
        v.hidden = false; if (p) { d.lng = p.lng; d.lat = p.lat; d.place = p.name; } return render(false);
      }
      if (a === 'save') return save(top);
    }
    if (top.p === 'deal') {
      const d = top.d;
      if (a === 'dkind') { d.kind = el.dataset.k; return render(false); }
      if (a === 'when') { d.when = el.dataset.k; return render(false); }
      if (a === 'post') return postDeal(top);
    }
  }
  function onInput(e) {
    const k = e.target.dataset.in, top = B.stack[B.stack.length - 1]; if (!k || !top) return;
    if (top.p === 'dir' && k === 'q') { B.q = e.target.value; clearTimeout(B._qt); B._qt = setTimeout(() => { const pos = e.target.selectionStart; render(false); const i = $('#bizView [data-in="q"]'); if (i) { i.focus(); try { i.setSelectionRange(pos, pos); } catch (er) { } } }, 220); return; }
    if (top.d && k in top.d) top.d[k] = e.target.value;
    if (top.p === 'deal' && k === 'until') render(false);
  }
  async function onChange(e) {
    const top = B.stack[B.stack.length - 1]; if (!top) return;
    const f = e.target.dataset.file, h = e.target.dataset.h;
    if (f && e.target.files[0]) { top.d[f] = await shrink(e.target.files[0], f === 'logo' ? 400 : 1280); return render(false); }
    if (h) { const [i, w] = h.split(':').map(Number), v = e.target.value.replace(':', ''); if (!/^\d{4}$/.test(v)) return; const cur = top.d.hours[i] || '1100-2100'; top.d.hours[i] = w ? cur.slice(0, 4) + '-' + v : v + '-' + cur.slice(5); }
    if (e.target.tagName === 'SELECT' && e.target.dataset.in) top.d[e.target.dataset.in] = e.target.value;
  }

  /* ---------- map pins: shown with the "Local businesses" switch ---------- */
  function setPins(on) { if (window.Locals && Locals.setLayer) Locals.setLayer('board', on); B.pinsOn = on; drawPins(); }
  function drawPins() {
    B.markers.forEach(m => m.remove()); B.markers = [];
    const m = window.__smokies && __smokies.map; if (!m || typeof maplibregl === 'undefined') return;
    if (!(window.Locals && Locals.S.layers.board)) return;
    live().filter(b => b.lng != null).forEach((b, i) => {
      const n = dealsOf(b.id).length, el = document.createElement('button');
      el.className = 'bz-pin' + (featured(b) ? ' feat' : '') + (n ? ' has' : '');
      el.setAttribute('aria-label', b.name + (n ? `, ${n} deal${n > 1 ? 's' : ''}` : ''));
      el.innerHTML = `<div class="in" style="animation-delay:${(i % 30) * 25}ms">${b.logo_url ? `<img src="${esc(b.logo_url)}" alt="">` : `<span>${KIND[b.kind] ? KIND[b.kind][1] : '🏪'}</span>`}${n ? `<i>${n}</i>` : ''}<em>${esc(b.name)}</em></div>`;
      el.onclick = ev => { ev.stopPropagation(); open({ p: 'page', id: b.id }); };
      B.markers.push(new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([b.lng, b.lat]).addTo(m));
    });
  }

  /* ---------- the Today card: featured place, else deals, else an invite ---------- */
  function todayHTML() {
    const c = C();
    const invite = `<div class="uxsponsor"><span class="tag">Local</span><b>Own a restaurant or shop?</b><small>Make a free page for your business and post today's specials, deals and live music. People nearby see them here.</small><button class="uxlink" data-biz="new">Make your free page ›</button></div>`;
    if (!c || !c.on || !B.loaded || B.off) return invite;
    const f = live().filter(featured).sort(() => Math.random() - 0.5)[0];
    const deals = sortDeals(B.deals.filter(d => { const b = byId(d.business_id); return b && b.status === 'live' && dealsOf(b.id).includes(d) && !(d.kind === 'locals' && !resident()); }));
    let h = '';
    if (f) { const d = sortDeals(dealsOf(f.id))[0]; h += `<button class="bz-today feat" data-biz="${f.id}"><span class="bz-feat">Featured</span>${f.cover_url ? `<img class="cv" src="${esc(f.cover_url)}" alt="" loading="lazy">` : ''}<span class="row">${logo(f)}<span class="t"><b>${esc(f.name)}</b><small>${esc(d ? DEAL[d.kind][1] + ' ' + d.title : (KIND[f.kind] ? KIND[f.kind][2] : '') + (f.town ? ' · ' + f.town : ''))}</small></span><i>›</i></span></button>`; }
    const rest = deals.filter(d => !f || d.business_id !== f.id).slice(0, 3);
    if (rest.length) h += `<div class="bz-tlist">${rest.map((d, i) => { const b = byId(d.business_id); return `<button class="bz-trow" data-biz="${b.id}" style="animation-delay:${i * 60}ms">${logo(b)}<span class="t"><b>${esc(d.title)}</b><small>${esc(b.name)} · ${esc(ends(d.ends_at))}</small></span><i>›</i></button>`; }).join('')}</div>`;
    if (!h) return invite;
    return `<div class="uxsec"><div class="uxeyebrow">Local deals<button class="uxmore" data-biz="">All local places ›</button></div>${h}</div>`;
  }

  /* ---------- wiring ---------- */
  function boot() {
    // any [data-biz] anywhere opens it; the old "Local business board" entries open the new pages
    document.addEventListener('click', e => {
      const el = e.target.closest('[data-biz], [data-hub="board"]'); if (!el || el.closest('#bizView')) return;
      if (el.closest('#lhub') && !('biz' in el.dataset)) return; // the hub's own Board tab stays as it is
      e.preventDefault(); e.stopPropagation();
      const v = el.dataset.biz;
      if (v === 'new') { open(); startEdit(null); } else if (v) open({ p: 'page', id: v }); else open();
    }, true);
    addEventListener('keydown', e => { if (e.key === 'Escape' && $('#bizView') && !$('#bizView').hidden) back(); });
    addEventListener('hashchange', route);
    let tries = 0;
    const wait = setInterval(() => {
      const c = C();
      if (c && c.on) { clearInterval(wait); load().then(() => { redraw(); route(); }); }
      else if (++tries > 60) { clearInterval(wait); route(); }
    }, 500);
    setInterval(() => { const on = !!(window.Locals && Locals.S.layers.board); if (on !== B.pinsOn) { B.pinsOn = on; drawPins(); } if (C() && C().on && (me() || null) !== (B.uid || null) && B.loaded && !B.loading) load(true).then(redraw); }, 1500);
    setInterval(() => { if (!document.hidden && B.loaded) load(true).then(redraw); }, 5 * 60e3);
  }
  function share() { // the Share menu: post a deal from your page, or make one
    open();
    const go = () => { const m = B.list.filter(mine); if (!me()) return needSign('Sign in to post for your business'); if (!m.length) return startEdit(null); push({ p: 'page', id: m[0].id }); push({ p: 'deal', id: m[0].id, d: { kind: 'special', title: '', details: '', img: null, when: 'today', until: dateKey(new Date(Date.now() + 2 * 864e5)) } }); };
    B.loaded ? go() : load().then(go);
  }
  function route() {
    const h = decodeURIComponent(location.hash || '');
    if (!h.startsWith('#biz')) return;
    const id = h.split('=')[1]; const v = $('#bizView');
    if (v && !v.hidden) { const top = B.stack[B.stack.length - 1]; if ((id && top && top.id === id) || (!id && top && top.p === 'dir')) return; }
    open(id ? { p: 'page', id } : { p: 'dir' });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  return { B, open, close, share, load, todayHTML, openNow, drawPins, startEdit };
})();
window.Biz = Biz;
