/* =====================================================================
   SPONSORED POSTS: Instagram-style ads from local businesses.
   - A business owner taps "Boost" on one of their own public posts or
     deals, picks who should see it (near the business, visitors or
     locals, interests) and for how long. The admin approves every ad
     before it runs (supabase/34_ads_*.sql enforces it).
   - In the Feed, a sponsored post looks like any other post, marked
     "Sponsored", with one clear button ("Get directions", "See the deal").
     Never above weather warnings or "happening now" reports, never two
     close together, never from someone you blocked.
   - Family group and friends-only posts can never be boosted, and the
     server re-checks this every time an ad is shown.
   - Owners see how many people saw and tapped it, never who.
   - Google ads (AdSense in-feed, shaped like a post) fill empty ad spots
     on the website once GOOGLE below has Isaac's IDs. Until then nothing
     from Google loads at all. Not inside the phone app (that needs AdMob).
   Reaches the app through window.Social.kit and window.Biz.
   ===================================================================== */
const Ads = (() => {
  'use strict';
  // Isaac's Google AdSense IDs. Empty = no Google ads, nothing from Google loads.
  // client looks like 'ca-pub-1234567890123456'; slot is the In-feed ad unit's number.
  const GOOGLE = { client: 'ca-pub-5527056237364647', slot: '' }; // slot: the In-feed ad unit number, once AdSense approves the site
  const FIRST = 4, EVERY = 7;          // first ad after 4 posts (below warnings), then every 7th
  const PLANS = [['3d', 3, 500, 'A long weekend'], ['7d', 7, 1000, 'A full week'], ['14d', 14, 2500, 'Two weeks']]; // same as ad_plan_* in 34_ads_1.sql
  const BUTTONS = [['learn', 'Learn more'], ['deal', 'See the deal'], ['directions', 'Get directions'], ['call', 'Call now'], ['website', 'Visit website'], ['menu', 'See the menu'], ['book', 'Book now']];
  const BTN = Object.fromEntries(BUTTONS);
  const TAGS = [['hiking', '🥾'], ['food', '🍽️'], ['waterfalls', '💦'], ['wildlife', '🦌'], ['music', '🎶'], ['event', '🎉'], ['camping', '🏕️'], ['fishing', '🎣'], ['shopping', '🛍️'], ['family', '👨‍👩‍👧'], ['cabins', '🏡'], ['fallcolor', '🍁'], ['sunrise', '🌅'], ['photography', '📷'], ['pets', '🐕']];
  const TZ = 'America/New_York';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const K = () => window.Social && Social.kit;
  const sb = () => K() && K().Cloud.sb;
  const me = () => { const k = K(); return k && k.Cloud.user ? k.Cloud.user.id : null; };
  const toast = m => (window.showToast ? showToast(m) : console.info(m));
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const native = () => !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());
  const get = (k, d) => { try { const v = JSON.parse(localStorage.getItem('sl-ad-' + k)); return v == null ? d : v; } catch (e) { return d; } };
  const put = (k, v) => { try { localStorage.setItem('sl-ad-' + k, JSON.stringify(v)); } catch (e) { } };
  const money = c => '$' + (c / 100).toFixed(c % 100 ? 2 : 0);
  const mi = km => Math.round(km * 0.621 / 5) * 5;
  const day = d => new Date(d).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric' });

  const A = { list: get('last', []), at: 0, busy: null, off: false, hidden: new Set(get('hidden', [])), views: new Set(), q: { view: new Set(), tap: new Set() }, g: false, stack: [] };
  const device = (() => { let d = get('dev', null); if (!d) { d = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()).slice(0, 36); put('dev', d); } return d; })();

  /* ---------- asking the server which ads fit this person ---------- */
  function load(force) {
    const k = K(); if (!k || !k.Cloud.on || !sb() || A.off) return Promise.resolve();
    if (A.busy) return A.busy;
    if (!force && Date.now() - A.at < 5 * 60e3) return Promise.resolve();
    A.at = Date.now();
    A.busy = (async () => {
      const h = (window.Live && Live.home && Live.home()) || null;
      const round = x => x == null ? null : Math.round(x * 100) / 100; // about 1 km is plenty
      let mode = null; try { mode = JSON.parse(localStorage.getItem('sl-who')); } catch (e) { }
      let picks = []; try { picks = JSON.parse(localStorage.getItem('sl-fy-picks')) || []; } catch (e) { }
      const { data, error } = await sb().rpc('serve_ads', { near_lng: h ? round(h.lng) : null, near_lat: h ? round(h.lat) : null, mode, picks, lim: 6 });
      if (error) { if (/serve_ads|function|schema|does not exist/i.test(error.message || '')) A.off = true; return; } // not set up yet
      const was = A.list.map(a => a.id).join();
      A.list = data || []; put('last', A.list);
      if (A.list.map(a => a.id).join() !== was) { // first ads arrived: redraw only if you're at the top, so nothing jumps
        const v = $('#socialView'); if (k.S.view === 'feed' && (!v || v.scrollTop < 160) && window.Social && Social.refresh) Social.refresh();
      }
    })().finally(() => { A.busy = null; });
    return A.busy;
  }

  /* ---------- putting ads between posts ---------- */
  function mix(arr, offset) { // arr: post cards (HTML) for feed positions offset, offset+1, ...
    const k = K(); if (!k || k.S.filter !== 'all' || k.S.scope !== 'public') return arr;
    load();
    const items = k.feedItems() || [];
    const lead = Math.max(0, items.findIndex(x => x.kind !== 'alert' && x.kind !== 'report')); // warnings and reports always stay above
    if (offset === 0) A.slot = 0;
    for (let j = arr.length - 1; j >= 0; j--) {
      const g = offset + j + 1 - lead; // posts above this point, not counting warnings
      if (g >= FIRST && (g - FIRST) % EVERY === 0) { const h = slotHTML((g - FIRST) / EVERY); if (h) arr.splice(j + 1, 0, h); }
    }
    return arr;
  }
  function slotHTML(n) {
    const list = A.list.filter(a => !A.hidden.has(a.id));
    if (list.length && n < list.length * 2) return card(list[n % list.length]); // each local ad at most twice in a scroll
    if (googleOn()) return googleCard();
    if (App.ready) return appCard(n);
    return '';
  }
  const googleOn = () => !!(GOOGLE.client && GOOGLE.slot && !native() && !A.gFail);

  /* ---------- the sponsored post card ---------- */
  function logo(a) { return a.biz_logo ? `<img src="${esc(a.biz_logo)}" alt="" loading="lazy">` : `<span>${({ food: '🍽️', shop: '🛍️', fun: '🎢', stay: '🏡', service: '🧰' })[a.biz_kind] || '🏪'}</span>`; }
  function card(a, preview) {
    const img = a.post_id ? a.image_url : a.deal_image;
    const pic = img && !String(img).startsWith('gp:') ? `<img src="${esc(img)}" alt="" loading="lazy">` : '';
    const text = a.post_id ? (a.caption || '') : [a.deal_title, a.deal_details].filter(Boolean).join(' · ');
    const media = pic ? `<div class="media sp-media" data-ad="go">${pic}</div>`
      : `<div class="media txt sp-txt" data-ad="go"><div><small>${esc(a.biz_name)}</small><h3>${esc(a.post_id ? (a.caption || '').slice(0, 120) : a.deal_title || '')}</h3>${!a.post_id && a.deal_details ? `<p>${esc(a.deal_details)}</p>` : ''}</div></div>`;
    return `<article class="post sp-ad${preview ? ' pv' : ''}" data-ad-id="${esc(a.id || '')}">
      <header><span class="sp-logo">${logo(a)}</span><div class="who"><b>${esc(a.biz_name)}</b><span class="sp-tag">Sponsored${a.biz_town ? ' · ' + esc(a.biz_town) : ''}</span></div>${preview ? '' : `<button class="ib" data-ad="more" aria-label="About this ad">⋯</button>`}</header>
      ${media}
      <button class="sp-cta" data-ad="go"><span>${esc(BTN[a.button] || 'Learn more')}</span><i>›</i></button>
      ${text && (pic || a.post_id && (a.caption || '').length > 120) ? `<div class="cap"><b>${esc(a.biz_name)}</b> ${esc(text.slice(0, 300))}</div>` : ''}
      ${!a.post_id && a.deal_ends ? `<div class="sp-ends">Deal ends ${esc(day(a.deal_ends))}</div>` : ''}
    </article>`;
  }
  function googleCard() {
    return `<article class="post sp-ad sp-g"><header><span class="sp-logo"><span>📣</span></span><div class="who"><b>Sponsored</b><span class="sp-tag">Ad from Google</span></div></header>
      <div class="sp-gbox"><ins class="adsbygoogle" style="display:block" data-ad-format="fluid" data-ad-client="${esc(GOOGLE.client)}" data-ad-slot="${esc(GOOGLE.slot)}"></ins></div></article>`;
  }

  /* ---------- after the feed draws: count views, start Google ads ---------- */
  let io = null;
  function after(root) {
    if (!root) return;
    if (App.ready) App.attach(root);
    if (!io && 'IntersectionObserver' in window) io = new IntersectionObserver(es => es.forEach(e => {
      const el = e.target;
      if (e.isIntersecting) el._t = setTimeout(() => { mark(el.dataset.adId, 'view'); io.unobserve(el); }, 1000); // on screen for a second
      else clearTimeout(el._t);
    }), { threshold: 0.5 });
    root.querySelectorAll('.sp-ad[data-ad-id]:not([data-w])').forEach(el => { el.dataset.w = 1; if (el.dataset.adId && io) io.observe(el); });
    const ins = root.querySelectorAll('ins.adsbygoogle:not([data-q])');
    if (ins.length && googleOn()) {
      if (!A.g && !document.querySelector('script[src*="adsbygoogle.js"]')) {
        A.g = true; const s = document.createElement('script'); s.async = true; s.crossOrigin = 'anonymous';
        s.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(GOOGLE.client);
        s.onerror = () => { A.gFail = true; document.querySelectorAll('.sp-g').forEach(x => x.remove()); }; // blocked by an ad blocker: just leave no gap
        document.head.appendChild(s);
      }
      ins.forEach(el => { el.dataset.q = 1; try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch (e) { } });
      setTimeout(() => root.querySelectorAll('ins.adsbygoogle:not([data-ad-status="filled"])').forEach(x => { const c = x.closest('.sp-g'); if (c) c.remove(); }), 6000); // Google had nothing (or an ad blocker): no empty box
    }
  }
  function mark(id, what) {
    if (!id || (what === 'view' && A.views.has(id))) return;
    if (what === 'view') A.views.add(id);
    A.q[what].add(id); clearTimeout(A.qt); A.qt = setTimeout(flush, 3000);
  }
  function flush() {
    if (!sb()) return;
    ['view', 'tap'].forEach(w => { const ids = [...A.q[w]].slice(0, 10); A.q[w].clear(); if (ids.length) sb().rpc('ad_seen', { ids, what: w, device }).then(() => { }, () => { }); });
  }
  addEventListener('pagehide', flush);

  /* ---------- taps on an ad ---------- */
  function adOf(el) { const c = el.closest('.sp-ad'); return c && A.list.find(a => a.id === c.dataset.adId); }
  function go(a) {
    mark(a.id, 'tap'); flush();
    const maps = a.biz_lng != null ? `https://www.google.com/maps/dir/?api=1&destination=${a.biz_lat},${a.biz_lng}` : null;
    if (a.button === 'directions' && maps) return open(maps);
    if (a.button === 'call' && a.biz_phone) return (location.href = 'tel:' + a.biz_phone.replace(/[^0-9+]/g, ''));
    if ((a.button === 'website' || a.button === 'book' || a.button === 'menu') && a.biz_website) return open(a.biz_website);
    if (window.Biz) Biz.open({ p: 'page', id: a.business_id });
  }
  function open(url) { const w = window.open(url, '_blank', 'noopener'); if (!w) location.href = url; }
  function more(a, cardEl) {
    const k = K(); if (!k) return;
    const why = (a.why || '').startsWith('tag:') ? `You're into #${a.why.slice(4)}` : a.why === 'near' ? `You're near ${a.biz_town || 'this business'}` : a.why === 'local' ? 'You live in the Smokies' : a.why === 'visitor' ? 'You\'re visiting the Smokies' : 'It\'s shown to everyone in the Smokies';
    k.sheet(`<div class="sp-sheet"><span class="sp-logo big">${logo(a)}</span><h4>Why you're seeing this ad</h4><p class="sp-big">${esc(why)}</p>
      <p class="sp-how">${esc(a.biz_name)} paid to show this post. Every ad is checked by Smokies Live before it runs. Businesses never learn who saw their ad, only how many people did. Weather warnings always stay above ads.</p>
      <button class="sp-act" data-s="hide"><b>Hide this ad</b><small>You won't see it again</small></button>
      ${a.post_id && window.Safety ? `<button class="sp-act" data-s="report"><b>Report this ad</b><small>Misleading, offensive or a scam</small></button>` : ''}
      <button class="sp-act" data-s="own"><b>Advertise your business</b><small>Boost a post or deal from ${money(PLANS[0][2])}</small></button>
      <button class="tr-cancel" data-x>Close</button></div>`, sh => {
      sh.querySelectorAll('[data-s]').forEach(b => b.onclick = () => {
        k.closeSheet(); const s = b.dataset.s;
        if (s === 'hide') { A.hidden.add(a.id); put('hidden', [...A.hidden].slice(-100)); if (cardEl) { cardEl.classList.add('sp-gone'); setTimeout(() => cardEl.remove(), reduce ? 0 : 320); } toast('Ad hidden'); }
        if (s === 'report') setTimeout(() => Safety.report('post', a.post_id, null), 280);
        if (s === 'own') setTimeout(() => pitch(), 260);
      });
    });
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-ad]'); if (!b || b.closest('.pv')) return;
    const a = adOf(b); if (!a) return;
    e.preventDefault(); e.stopPropagation();
    if (b.dataset.ad === 'go') go(a); else if (b.dataset.ad === 'more') more(a, b.closest('.sp-ad'));
  }, true);

  /* =====================================================================
     BUSINESS OWNER SCREENS: boost, your ads + results, admin approvals
     ===================================================================== */
  const myBiz = () => (window.Biz && Biz.B.list || []).filter(b => b.owner === me() && b.status === 'live');
  const canBoost = () => !!me() && myBiz().length > 0;
  function view() {
    let v = $('#adView'); if (v) return v;
    v = document.createElement('section'); v.id = 'adView'; v.hidden = true; v.setAttribute('role', 'dialog'); v.setAttribute('aria-label', 'Sponsored posts');
    document.body.appendChild(v); v.addEventListener('click', onClick);
    addEventListener('keydown', e => { if (e.key === 'Escape' && !v.hidden) back(); });
    return v;
  }
  function show(page) { const v = view(); A.stack = [page]; v.hidden = false; v.classList.remove('out'); render(true); }
  function pushPage(page) { A.stack.push(page); render(true); }
  function back() { if (A.stack.length > 1) { A.stack.pop(); render(true, true); } else close(); }
  function close() { const v = $('#adView'); if (!v || v.hidden) return; v.classList.add('out'); setTimeout(() => { if (v.classList.contains('out')) { v.hidden = true; v.classList.remove('out'); v.innerHTML = ''; } }, 260); }
  function render(anim, rev) {
    const v = view(), top = A.stack[A.stack.length - 1]; if (!top) return;
    const html = { boost: boostHTML, mine: mineHTML, results: resultsHTML, admin: adminPageHTML, pitch: pitchHTML }[top.p](top);
    v.innerHTML = `<div class="bz-page${anim && !reduce ? (rev ? ' back' : ' in') : ''}">${html}</div>`;
  }
  const head = (t, right = '') => `<header class="bz-top"><button class="bz-ib" data-a="back" aria-label="Back">‹</button><b>${esc(t)}</b>${right || '<span class="bz-sp"></span>'}</header>`;
  const wait = t => head(t) + `<div class="bz-body"><div class="bz-load"><i></i><i></i><i></i></div></div>`;
  async function ready() { if (window.Biz && !Biz.B.loaded) await Biz.load(true); }

  /* ---------- boost: what, who, how long ---------- */
  async function boost(src) { // src: { postId } or { dealId, bizId }
    if (!me()) { toast('Sign in to boost a post'); if (window.Social) Social.setView('profile'); return; }
    show({ p: 'boost', loading: true }); await ready();
    const biz = myBiz();
    if (!biz.length) { A.stack = [{ p: 'pitch' }]; return render(false); }
    let item = null;
    if (src.postId) {
      const { data } = await sb().from('post_feed').select('*').eq('id', src.postId).maybeSingle();
      if (!data || data.group_id || data.friends_only || data.hidden || /^(story|R:)/.test(data.tag || '')) { close(); return toast('Only posts shared with everyone can be boosted'); }
      item = { post_id: data.id, caption: data.caption, image_url: data.image_url, place_name: data.place_name };
    } else {
      const d = (Biz.B.deals || []).find(x => x.id === src.dealId); if (!d) { close(); return toast('That deal has ended'); }
      item = { deal_id: d.id, deal_kind: d.kind, deal_title: d.title, deal_details: d.details, deal_image: d.image_url, deal_ends: d.ends_at };
    }
    const b = biz.find(x => x.id === src.bizId) || biz[0];
    A.stack = [{ p: 'boost', item, f: { biz: b.id, button: item.deal_id ? 'deal' : b.lng != null ? 'directions' : 'learn', reach: b.lng != null ? 24 : null, audience: 'all', tags: [], plan: '7d' } }];
    render(false);
  }
  function asAd(top) {
    const b = myBiz().find(x => x.id === top.f.biz) || {};
    return Object.assign({ biz_name: b.name, biz_logo: b.logo_url, biz_kind: b.kind, biz_town: b.town, button: top.f.button }, top.item);
  }
  function boostHTML(top) {
    if (top.loading) return wait('Boost');
    const f = top.f, b = myBiz().find(x => x.id === f.biz) || {}, plan = PLANS.find(p => p[0] === f.plan);
    const chip = (a, k, v, label, on, dis) => `<button data-a="${a}" data-k="${esc(k)}" aria-pressed="${on}"${dis ? ' disabled' : ''}>${label}</button>`;
    const okBtn = k => !(k === 'call' && !b.phone) && !((k === 'website' || k === 'book' || k === 'menu') && !b.website) && !(k === 'directions' && b.lng == null) && !(k === 'deal' && !top.item.deal_id);
    return head('Boost ' + (top.item.deal_id ? 'this deal' : 'this post')) + `<div class="bz-body sp-form">
      <p class="bz-lead">Your ${top.item.deal_id ? 'deal' : 'post'} shows up in people's Feed as a sponsored post. Here's how it will look:</p>
      <div class="sp-prev">${card(asAd(top), true)}</div>
      ${myBiz().length > 1 ? `<div class="bz-sec"><div class="bz-eye">For which business</div><div class="bz-chips wrap">${myBiz().map(x => chip('biz', x.id, 0, esc(x.name), x.id === f.biz)).join('')}</div></div>` : ''}
      <div class="bz-sec"><div class="bz-eye">The button people tap</div><div class="bz-chips wrap">${BUTTONS.map(([k, l]) => chip('button', k, 0, esc(l), f.button === k, !okBtn(k))).join('')}</div>
        ${!b.phone || !b.website ? `<p class="bz-fine">Add a phone number or website to your business page for more button choices.</p>` : ''}</div>
      <div class="bz-sec"><div class="bz-eye">Where</div><div class="bz-chips wrap">${b.lng != null ? [8, 24, 48].map(km => chip('reach', km, 0, `Within ${mi(km)} miles`, f.reach === km)).join('') : ''}${chip('reach', '', 0, 'All of the Smokies', f.reach == null)}</div>
        <p class="bz-fine">${f.reach ? `People within about ${mi(f.reach)} miles of ${esc(b.town || 'your business')}.` : 'Everyone using Smokies Live.'}</p></div>
      <div class="bz-sec"><div class="bz-eye">Who</div><div class="bz-chips wrap">${chip('aud', 'all', 0, 'Everyone', f.audience === 'all')}${chip('aud', 'visitor', 0, '🧳 Visitors', f.audience === 'visitor')}${chip('aud', 'local', 0, '🏡 Locals', f.audience === 'local')}</div></div>
      <div class="bz-sec"><div class="bz-eye">Into (optional, up to 5)</div><div class="bz-chips wrap">${TAGS.map(([t, e]) => chip('tag', t, 0, `${e} #${t}`, f.tags.includes(t))).join('')}</div>
        <p class="bz-fine">${f.tags.length ? `Only people into ${f.tags.map(t => '#' + t).join(', ')}. Fewer people, but the right ones.` : 'Leave these off to reach the most people.'}</p></div>
      <div class="bz-sec"><div class="bz-eye">How long</div><div class="sp-plans">${PLANS.map(([k, d, c, l]) => `<button class="sp-plan" data-a="plan" data-k="${k}" aria-pressed="${f.plan === k}"><b>${money(c)}</b><span>${d} days</span><small>${l}</small></button>`).join('')}</div></div>
      <div class="sp-sum"><b>${money(plan[2])} for ${plan[1]} days</b><small>Starts when Smokies Live approves it, usually within a day. No card needed now: once it's approved we'll get in touch about paying.</small></div>
      <button class="bz-btn go wide" data-a="send">Send for approval</button>
      <p class="bz-fine pad">Ads must be honest and about your own business. Family and friends-only posts can never be boosted.</p></div>`;
  }
  async function send(top) {
    if (top.sending) return; top.sending = true;
    const f = top.f, row = { business_id: f.biz, post_id: top.item.post_id || null, deal_id: top.item.deal_id || null, button: f.button, reach_km: f.reach, audience: f.audience, interests: f.tags, plan: f.plan };
    const { error } = await sb().from('ads').insert(row);
    top.sending = false;
    if (error) return toast(error.message || 'Could not send it. Try again.');
    toast('Sent! We\'ll check it soon.');
    A.stack = [{ p: 'mine', biz: f.biz }]; render(true); loadMine(A.stack[0]);
  }

  /* ---------- your ads and how they're doing ---------- */
  function mine(bizId) { if (!me()) return toast('Sign in first'); const t = { p: 'mine', biz: bizId }; show(t); ready().then(() => loadMine(t)); }
  async function fill(rows) { // the post or deal each ad shows
    const pids = rows.map(r => r.post_id).filter(Boolean), dids = rows.map(r => r.deal_id).filter(Boolean);
    const [p, d] = await Promise.all([pids.length ? sb().from('post_feed').select('id,caption,image_url,place_name').in('id', pids) : { data: [] }, dids.length ? sb().from('deals').select('*').in('id', dids) : { data: [] }]);
    const P = Object.fromEntries((p.data || []).map(x => [x.id, x])), D = Object.fromEntries((d.data || []).map(x => [x.id, x]));
    const all = (window.Biz && Biz.B.list) || [];
    return rows.map(r => { const b = all.find(x => x.id === r.business_id) || {}, po = P[r.post_id] || {}, de = D[r.deal_id] || {};
      return Object.assign({}, r, { biz_name: b.name || 'Business', biz_logo: b.logo_url, biz_kind: b.kind, biz_town: b.town, caption: po.caption, image_url: po.image_url, deal_title: de.title, deal_details: de.details, deal_image: de.image_url, deal_ends: de.ends_at }); });
  }
  async function loadMine(t) {
    let q = sb().from('ads').select('*').eq('owner', me()).order('created_at', { ascending: false }).limit(40);
    const { data, error } = await q;
    if (error) { t.err = /ads|schema|exist/i.test(error.message || '') ? 'off' : 'err'; return render(false); }
    t.rows = await fill(data || []); render(false);
  }
  const state = r => r.status === 'live' && new Date(r.ends_at) < new Date() ? ['ended', 'Finished'] : ({ pending: ['pending', 'Waiting for approval'], live: ['live', 'Running'], rejected: ['rejected', 'Not approved'], ended: ['ended', 'Finished'] })[r.status];
  function mineHTML(t) {
    if (!t.rows && !t.err) return wait('Your ads');
    if (t.err) return head('Your ads') + `<div class="bz-body"><div class="bz-empty"><span>🛠️</span><b>${t.err === 'off' ? 'Almost ready' : 'Could not load'}</b><p>${t.err === 'off' ? 'Sponsored posts switch on once the database update is in.' : 'Check your connection and try again.'}</p></div></div>`;
    const b = myBiz().find(x => x.id === t.biz) || myBiz()[0];
    return head('Your ads') + `<div class="bz-body">
      <div class="sp-hero"><b>Reach more people</b><small>Boost a post or deal and it shows up in people's Feed as a sponsored post, to the people you pick.</small>
        <div class="sp-two">${b && (Biz.B.deals || []).some(d => d.business_id === b.id && new Date(d.ends_at) > new Date()) ? `<button class="bz-btn go" data-a="pickdeal" data-id="${b.id}">Boost a deal</button>` : ''}<button class="bz-btn" data-a="howpost">Boost a post</button></div></div>
      ${t.rows.length ? `<div class="bz-sec"><div class="bz-eye">Your ads</div>${t.rows.map((r, i) => { const s = state(r); return `<button class="sp-row" data-a="res" data-id="${r.id}" style="animation-delay:${i * 40}ms"><span class="sp-st ${s[0]}">${esc(s[1])}</span><b>${esc(r.post_id ? (r.caption || 'Photo post').slice(0, 60) : r.deal_title || 'Deal')}</b><small>${esc(r.biz_name)} · ${money(r.price_cents)} · ${r.starts_at ? day(r.starts_at) + ' to ' + day(r.ends_at) : PLANS.find(p => p[0] === r.plan)[1] + ' days'}</small>${r.status === 'rejected' && r.note ? `<em>${esc(r.note)}</em>` : ''}<i>›</i></button>`; }).join('')}</div>` : '<p class="bz-fine pad">No ads yet.</p>'}</div>`;
  }

  /* ---------- results for one ad ---------- */
  async function results(id, fromAdmin) {
    const t = { p: 'results', id, admin: fromAdmin }; pushPage(t);
    const [{ data: rows }, r] = await Promise.all([sb().from('ads').select('*').eq('id', id), sb().rpc('ad_results', { aid: id })]);
    t.ad = (await fill(rows || []))[0]; t.res = r.data || { views: 0, taps: 0, people: 0, days: [] }; render(false);
  }
  function resultsHTML(t) {
    if (!t.ad) return wait('Results');
    const a = t.ad, r = t.res, s = state(a), rate = r.views ? Math.round(1000 * r.taps / r.views) / 10 : 0;
    const days = (r.days || []).slice(-14), top = Math.max(1, ...days.map(d => d.v));
    return head('Results') + `<div class="bz-body">
      <div class="sp-resh"><span class="sp-st ${s[0]}">${esc(s[1])}</span>${a.starts_at ? `<small>${day(a.starts_at)} to ${day(a.ends_at)}</small>` : ''}</div>
      <div class="sp-nums"><div><b>${r.views.toLocaleString()}</b><small>Views</small></div><div><b>${r.people.toLocaleString()}</b><small>People reached</small></div><div><b>${r.taps.toLocaleString()}</b><small>Taps on "${esc(BTN[a.button] || 'Learn more')}"</small></div><div><b>${rate}%</b><small>Tap rate</small></div></div>
      ${days.length ? `<div class="bz-sec"><div class="bz-eye">Views each day</div><div class="sp-bars">${days.map((d, i) => `<div class="sp-bar" title="${esc(day(d.d + 'T12:00:00'))}: ${d.v} views, ${d.t} taps"><i style="height:${Math.max(4, Math.round(100 * d.v / top))}%;animation-delay:${i * 40}ms"></i><span>${new Date(d.d + 'T12:00:00').getDate()}</span></div>`).join('')}</div></div>` : `<p class="bz-fine pad">${a.status === 'pending' ? 'Numbers show up here once it\'s approved and running.' : 'No views yet. They show up within a few minutes.'}</p>`}
      <p class="bz-fine">A view is one person seeing it for at least a second, once a day. You never see who, only how many.</p>
      <div class="bz-sec"><div class="bz-eye">The ad</div><div class="sp-prev">${card(a, true)}</div></div>
      <p class="bz-fine">${esc(a.reach_km ? `Within about ${mi(a.reach_km)} miles` : 'All of the Smokies')} · ${esc({ all: 'Everyone', visitor: 'Visitors', local: 'Locals' }[a.audience])}${a.interests && a.interests.length ? ' · ' + a.interests.map(x => '#' + x).join(' ') : ''} · ${money(a.price_cents)}${a.paid ? ' · Paid' : ''}</p>
      ${t.admin ? adminButtons(a) : ''}
      ${(a.status === 'live' && s[0] === 'live') || a.status === 'pending' ? `<button class="bz-btn wide" data-a="stop" data-id="${a.id}">${a.status === 'pending' ? 'Cancel this ad' : 'Stop this ad now'}</button>` : ''}
    </div>`;
  }

  /* ---------- admin: approve ads ---------- */
  function adminButtons(a) {
    return `<div class="bz-sec adm"><div class="bz-eye">Admin</div><div class="acts">${a.status === 'pending' ? `<button class="bz-btn go" data-a="approve" data-id="${a.id}">Approve</button><button class="bz-btn" data-a="reject" data-id="${a.id}">Turn down</button>` : ''}
      <button class="bz-btn" data-a="paid" data-id="${a.id}" data-v="${!a.paid}">${a.paid ? 'Mark not paid' : 'Mark paid / free'}</button></div>
      <p class="bz-fine">Approve only if it's honest, about their own business, and fine for families to see. The clock starts when you approve.</p></div>`;
  }
  async function loadAdmin(t) {
    const { data, error } = await sb().from('ads').select('*').in('status', ['pending', 'live']).order('created_at', { ascending: true }).limit(60);
    if (error) { t.err = true; return render(false); }
    t.rows = await fill((data || []).filter(r => r.status === 'pending' || new Date(r.ends_at) > new Date())); render(false);
  }
  function adminPageHTML(t) {
    if (!t.rows && !t.err) return wait('Ads to check');
    if (t.err) return head('Ads to check') + '<div class="bz-body"><p class="bz-fine pad">Could not load. Is update 34 in?</p></div>';
    const pend = t.rows.filter(r => r.status === 'pending'), live = t.rows.filter(r => r.status === 'live');
    const row = r => `<button class="sp-row" data-a="ares" data-id="${r.id}"><span class="sp-st ${state(r)[0]}">${esc(state(r)[1])}</span><b>${esc(r.biz_name)}: ${esc(r.post_id ? (r.caption || 'Photo post').slice(0, 50) : r.deal_title || 'Deal')}</b><small>${money(r.price_cents)} · ${r.paid ? 'Paid' : 'Not paid yet'}${r.ends_at ? ' · ends ' + day(r.ends_at) : ''}</small><i>›</i></button>`;
    return head('Ads to check') + `<div class="bz-body">
      <div class="bz-sec"><div class="bz-eye hot">Waiting for your OK · ${pend.length}</div>${pend.length ? pend.map(row).join('') : '<p class="bz-fine">Nothing waiting.</p>'}</div>
      <div class="bz-sec"><div class="bz-eye">Running now · ${live.length}</div>${live.length ? live.map(row).join('') : '<p class="bz-fine">No ads running.</p>'}</div>
      <p class="bz-fine pad">This month so far: ${money(t.rows.filter(r => r.paid).reduce((s, r) => s + r.price_cents, 0))} marked paid on running ads.</p></div>`;
  }
  function adminHTML() { // a line on the Local businesses screen for the admin
    return `<button class="bz-note" data-ads="admin"><span>📣</span><span><b>Sponsored posts</b><small>Approve ads and see what's running</small></span></button>`;
  }
  function admin() { const t = { p: 'admin' }; show(t); ready().then(() => loadAdmin(t)); }

  /* ---------- for people with no business page yet ---------- */
  function pitch() { show({ p: 'pitch' }); }
  function pitchHTML() {
    return head('Advertise') + `<div class="bz-body"><div class="sp-hero big"><span>📣</span><b>Put your business in front of the Smokies</b><small>Sponsored posts show up in the Feed between people's posts, to the people you pick: near your business, visitors or locals, and what they're into.</small></div>
      <div class="sp-steps"><div><i>1</i><span><b>Make a free business page</b><small>We check it's really yours.</small></span></div><div><i>2</i><span><b>Tap Boost on a post or deal</b><small>Pick who sees it and for how long, from ${money(PLANS[0][2])}.</small></span></div><div><i>3</i><span><b>Watch the results</b><small>See how many people saw it and tapped it.</small></span></div></div>
      <button class="bz-btn go wide" data-a="newbiz">${(window.Biz && Biz.B.list || []).some(b => b.owner === me()) ? 'Go to your business page' : 'Make your free page'}</button></div>`;
  }

  /* ---------- taps inside the ad screens ---------- */
  async function onClick(e) {
    const el = e.target.closest('[data-a]'); if (!el) return;
    const a = el.dataset.a, top = A.stack[A.stack.length - 1], id = el.dataset.id;
    if (!reduce) { el.classList.remove('bz-pop'); void el.offsetWidth; el.classList.add('bz-pop'); }
    if (a === 'back') return back();
    if (top && top.p === 'boost' && top.f) {
      const f = top.f, k = el.dataset.k;
      if (a === 'biz') { f.biz = k; return render(false); }
      if (a === 'button') { f.button = k; return render(false); }
      if (a === 'reach') { f.reach = k ? +k : null; return render(false); }
      if (a === 'aud') { f.audience = k; return render(false); }
      if (a === 'tag') { f.tags = f.tags.includes(k) ? f.tags.filter(x => x !== k) : f.tags.length < 5 ? [...f.tags, k] : f.tags; if (f.tags.length === 5 && !f.tags.includes(k)) toast('Up to 5'); return render(false); }
      if (a === 'plan') { f.plan = k; return render(false); }
      if (a === 'send') return send(top);
    }
    if (a === 'res') return results(id);
    if (a === 'ares') return results(id, true);
    if (a === 'howpost') { close(); toast('Open one of your posts, tap ⋯ and choose "Boost this post"'); if (window.Social) Social.setView('profile'); return; }
    if (a === 'pickdeal') { const d = (Biz.B.deals || []).filter(x => x.business_id === id && new Date(x.ends_at) > new Date()).sort((x, y) => new Date(y.created_at) - new Date(x.created_at))[0]; return d ? boost({ dealId: d.id, bizId: id }) : toast('Post a deal first'); }
    if (a === 'newbiz') { close(); const m = (Biz.B.list || []).find(b => b.owner === me()); return m ? Biz.open({ p: 'page', id: m.id }) : (Biz.open(), Biz.startEdit(null)); }
    if (a === 'stop') { if (!confirm(top.ad && top.ad.status === 'pending' ? 'Cancel this ad?' : 'Stop this ad now? It can\'t be restarted.')) return; const r = await sb().rpc('stop_ad', { aid: id }); if (r.error) return toast('Could not stop it'); toast('Stopped'); A.at = 0; return back(), refreshUnder(); }
    if (a === 'approve' || a === 'reject') {
      const why = a === 'reject' ? prompt('Reason, shown to the owner:', 'This ad doesn\'t meet our guidelines.') : null; if (a === 'reject' && why === null) return;
      const r = await sb().rpc('review_ad', { aid: id, decision: a === 'approve' ? 'live' : 'rejected', why }); if (r.error) return toast('Could not change it: ' + r.error.message);
      toast(a === 'approve' ? 'Approved. It\'s running now.' : 'Turned down'); A.at = 0; return back(), refreshUnder();
    }
    if (a === 'paid') { const r = await sb().rpc('mark_ad_paid', { aid: id, yes: el.dataset.v === 'true' }); if (r.error) return toast('Could not change it'); top.ad.paid = el.dataset.v === 'true'; toast(top.ad.paid ? 'Marked paid' : 'Marked not paid'); return render(false); }
  }
  function refreshUnder() { const t = A.stack[A.stack.length - 1]; if (t && t.p === 'mine') { t.rows = null; render(false); loadMine(t); } if (t && t.p === 'admin') { t.rows = null; render(false); loadAdmin(t); } }

  // [data-ads] buttons anywhere (business pages, admin line)
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-ads]'); if (!el) return;
    e.preventDefault(); e.stopPropagation();
    const v = el.dataset.ads;
    if (v === 'admin') return admin();
    if (v === 'mine') return mine(el.dataset.id);
    if (v === 'deal') return boost({ dealId: el.dataset.id, bizId: el.dataset.b });
    if (v === 'pitch') return pitch();
  }, true);


  /* =====================================================================
     GOOGLE ADS INSIDE THE PHONE APP (AdMob native ads, shaped like a post)
     The ad itself is drawn by Google's own code on top of an empty box in
     the feed (vendor/admob.js, @capacitor-community/admob), so taps and
     views are counted by Google the way its rules require. Until Isaac's
     ad unit IDs are in ADMOB below, Google's test ads show.
     Only in an app build that has the AdMob plugin (older test APKs skip it).
     ===================================================================== */
  const ADMOB = { android: 'ca-app-pub-5527056237364647/5794803330', ios: '' }; // native ad unit IDs, like 'ca-app-pub-5527056237364647/1234567890'
  const App = { ready: false, feed: null, els: new Set(), shown: true };
  async function appBoot() {
    const C = window.Capacitor;
    if (!native() || !C.Plugins || !C.Plugins.AdMob) return;
    try {
      window.capacitorExports = window.capacitorExports || { Capacitor: C, registerPlugin: n => C.Plugins[n], WebPlugin: class { } };
      if (!window.capacitorStripe) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/admob.js?v=8.5.1'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
      const { AdMob, NativeAdFeed } = window.capacitorStripe; // (the plugin's bundle happens to use this global name)
      const id = ADMOB[C.getPlatform()] || '';
      await AdMob.initialize({ initializeForTesting: !id });
      // privacy first: Google's consent form where the law asks for it (Europe), then Apple's tracking question
      try { const ci = await AdMob.requestConsentInfo(); if (ci.isConsentFormAvailable && ci.status === 'REQUIRED') await AdMob.showConsentForm(); } catch (e) { }
      if (C.getPlatform() === 'ios') { try { const t = await AdMob.trackingAuthorizationStatus(); if (t.status === 'notDetermined') await AdMob.requestTrackingAuthorization(); } catch (e) { } }
      const bar = () => document.querySelector('#tabbar');
      App.feed = await NativeAdFeed.create({
        feedId: 'smokies-feed', template: 'medium', adId: id || undefined, isTesting: !id,
        scrollElement: C.getPlatform() === 'ios' ? (document.querySelector('#socialView') || undefined) : undefined,
        visibleArea: () => { const b = bar(), r = b && b.getBoundingClientRect(); const bottom = r && r.height && r.top > innerHeight / 2 ? r.top : innerHeight; return { x: 0, y: 0, width: innerWidth, height: bottom }; },
        style: { backgroundColor: '#0d1411', borderColor: '#0d1411', borderWidth: 0, cornerRadius: 0, headlineColor: '#f4eedf', headlineFontSize: 16, bodyColor: '#c9c3b0', bodyFontSize: 14, callToActionBackgroundColor: '#f0a35e', callToActionTextColor: '#1d1308', callToActionFontSize: 15 },
      });
      App.ready = true;
      // hide the ad whenever something covers its spot (a menu, a sheet, another tab), show it again after
      setInterval(() => {
        if (!App.feed) return;
        const box = [...App.els].find(el => el.isConnected);
        let vis = !document.hidden && document.body.dataset.view === 'feed';
        if (vis && box) { const r = box.getBoundingClientRect(); if (r.bottom > 0 && r.top < innerHeight) { const at = document.elementFromPoint(r.left + r.width / 2, Math.max(r.top, 1) + Math.min(r.height, innerHeight - Math.max(r.top, 1)) / 2); vis = !!(at && box.contains(at) || at === box); } }
        if (vis !== App.shown) { App.shown = vis; vis ? App.feed.resume() : App.feed.pause().catch(() => { }); }
      }, 500);
      const k = K(); if (k && k.S.view === 'feed' && window.Social && Social.refresh) { const v = $('#socialView'); if (!v || v.scrollTop < 160) Social.refresh(); }
    } catch (e) { console.info('[ads] app ads off', e && e.message); App.ready = false; }
  }
  App.attach = root => {
    App.els.forEach(el => { if (!el.isConnected) { try { App.feed.detach(el); } catch (e) { } App.els.delete(el); } });
    root.querySelectorAll('.sp-nbox:not([data-on])').forEach(el => { el.dataset.on = 1; try { App.feed.attach(el.dataset.slot, el); App.els.add(el); } catch (e) { } });
  };
  function appCard(n) {
    return `<article class="post sp-ad sp-n"><header><span class="sp-logo"><span>📣</span></span><div class="who"><b>Sponsored</b><span class="sp-tag">Ad from Google</span></div></header><div class="sp-nbox" data-slot="g${n % 6}"></div></article>`;
  }
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', () => setTimeout(appBoot, 2500)); else setTimeout(appBoot, 2500);

  return { load, mix, after, app: App, admob: ADMOB, boost, mine, admin, adminHTML, canBoost, pitch, google: GOOGLE, A };
})();
window.Ads = Ads;
