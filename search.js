/* =====================================================================
   SEARCH: one box that finds everything.
   People, posts, #hashtags, places on the map, events, local businesses,
   deals and local news, grouped by kind, best matches first.

   Privacy: people, posts and hashtags come from the database function
   search_everything (supabase/44_search.sql), which runs as the person
   searching, so it can only return what they could already open: family
   group posts for members only, friends-only posts for friends only,
   nothing from blocked or banned accounts, no taken-down posts. Before
   that update is run, it falls back to the app's normal reads, which go
   through the same rules.

   New kinds of results (Marketplace, public groups...) plug in with:
     Search.addKind({ key: 'market', label: 'Marketplace', icon: '🛒', order: 45,
       find: async (q, words) => [{ id, title, sub, img, icon, badge, score, open() }] })
   score: 0 exact, 1 starts with, 2 a word starts with, 3 contains (lower is better).
   ===================================================================== */
const Search = (() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const K = () => window.Social && Social.kit;
  const C = () => { const k = K(); return k && k.Cloud && k.Cloud.on ? k.Cloud : null; };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const svg = (k, c) => (K() ? K().svg(k, c) : '');
  const toast = m => (window.__smokies && __smokies.showToast ? __smokies.showToast(m) : console.info(m));
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9#@ ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const wordsOf = q => norm(q).replace(/[#@]/g, ' ').split(' ').filter(Boolean).slice(0, 5);
  const when = t => { const a = K() && K().ago ? K().ago(t) : ''; return /^\d+[mhd]$/.test(a) ? a + ' ago' : a === 'now' ? 'just now' : a; };
  const cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : '';

  /* ---------- how well does some text match? ---------- */
  function score(text, q, ws) {
    const t = norm(text).replace(/[#@]/g, ''), n = ws.join(' ');
    if (!t || !ws.every(w => t.includes(w))) return null;
    if (t === n) return 0;
    if (t.startsWith(n)) return 1;
    if ((' ' + t).includes(' ' + ws[0])) return 2;
    return 3;
  }
  function mark(text, ws) { // highlight the typed words
    let h = esc(text); if (!ws.length) return h;
    const re = new RegExp('(' + ws.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length).join('|') + ')', 'gi');
    return h.replace(/(<[^>]*>)|([^<]+)/g, (m, tag, txt) => tag || txt.replace(re, '<mark>$1</mark>'));
  }
  const snippet = (text, ws, len = 110) => { // the part of a long caption around the first match
    const t = String(text || '').replace(/\s+/g, ' ').trim(); if (t.length <= len) return t;
    const i = ws.length ? t.toLowerCase().indexOf(ws[0]) : 0;
    const a = Math.max(0, Math.min(t.length - len, i - 30));
    return (a ? '…' : '') + t.slice(a, a + len).trim() + (a + len < t.length ? '…' : '');
  };
  const miles = (a, b) => Math.hypot((a.lng - b.lng) * 56.1, (a.lat - b.lat) * 69.1);
  const here = () => { try { const h = window.Live && Live.here && Live.here(); if (h && h.lng != null) return h; } catch (e) { } const m = window.__smokies && __smokies.map; return m ? m.getCenter() : null; };

  /* ---------- the database part: one call per search, shared by people, posts and tags ---------- */
  const cache = new Map();
  function server(q, kind, lim) {
    const c = C(); if (!c) return Promise.resolve(null);
    const key = q + '|' + (kind || '') + '|' + (lim || 6);
    if (cache.has(key)) return cache.get(key);
    const p = c.sb.rpc('search_everything', { q, lim: lim || 6, kind: kind || null }).then(({ data, error }) => {
      if (error) { if (/function|does not exist|schema cache|PGRST202/i.test(error.message || '') || error.code === 'PGRST202') return fallback(q, lim || 6); cache.delete(key); return null; }
      return data || {};
    }).catch(() => { cache.delete(key); return null; });
    cache.set(key, p); if (cache.size > 60) cache.delete(cache.keys().next().value);
    return p;
  }
  // before update 44: the same reads the app already makes (they follow the same privacy rules)
  async function fallback(q, lim) {
    const k = K(), c = C(), ws = wordsOf(q); if (!c || !ws.length) return {};
    const w = ws.slice().sort((a, b) => b.length - a.length)[0];
    const [people, posts] = await Promise.all([
      k.findPeople(q).catch(() => []),
      c.sb.from('post_feed').select('id,caption,image_url,video_url,place_name,tag,created_at,group_id,friends_only,lng,lat,user_id,handle,name,avatar_url,hashtags,repost_of')
        .or(`caption.ilike.%${w}%,place_name.ilike.%${w}%`).eq('hidden', false).order('created_at', { ascending: false }).limit(60).then(r => r.data || [], () => []),
    ]);
    const okPost = p => !/^story/.test(p.tag || '') && !(p.repost_of && !p.caption) && score((p.caption || '') + ' ' + (p.place_name || ''), q, ws) != null;
    const tags = new Map();
    const tw = ws.join('');
    [...posts, ...(k.feedItems() || []).filter(x => x.ref && x.hashtags)].forEach(p => (p.hashtags || []).forEach(h => { if (h.startsWith(tw)) tags.set(h, (tags.get(h) || 0) + 1); }));
    ((window.Buzz && Buzz.tags()) || []).forEach(t => { if (t.tag.startsWith(tw) && !tags.has(t.tag)) tags.set(t.tag, t.posts || 1); });
    return {
      people: people.slice(0, lim),
      posts: posts.filter(okPost).slice(0, lim).map(p => ({ ...p, video: !!p.video_url })),
      tags: [...tags].sort((a, b) => b[1] - a[1]).slice(0, lim).map(([tag, n]) => ({ tag, posts: n })),
    };
  }

  /* ---------- kinds of results ---------- */
  const KINDS = [];
  const S = { open: false, q: '', kind: 'all', res: {}, n: 0, busy: false, last: '' };
  function addKind(k) {
    if (!k || !k.key || typeof k.find !== 'function') return;
    const i = KINDS.findIndex(x => x.key === k.key); if (i >= 0) KINDS.splice(i, 1);
    KINDS.push({ order: 50, icon: '🔎', ...k }); KINDS.sort((a, b) => a.order - b.order);
    if (S.open && S.q) run();
  }
  const signedOut = () => { const c = C(); return !c || !c.user; };

  addKind({
    key: 'people', label: 'People', icon: '🙂', order: 10, server: true,
    async find(q, ws, all) {
      const r = await server(q, all ? 'people' : null, all ? 40 : 6); if (!r) return [];
      const k = K(), F = k.Friends, me = C() && C().user && C().user.id;
      return (r.people || []).map(p => {
        const st = F && !F.off && me ? F.state(p.id) : null;
        const rel = p.id === me ? 'You' : st === 'friends' ? 'Friend' : st === 'incoming' ? 'Wants to be friends' : st === 'asked' ? 'Request sent' : '';
        return { id: p.id, title: p.name || p.handle, sub: '@' + (p.handle || '') + (p.bio ? ' · ' + p.bio : ''), av: k.avatar(k.authorOf(p), 46), badge: rel,
          score: Math.min(score(p.name || '', q, ws) ?? 3, score(p.handle || '', q, ws) ?? 3), open: () => k.openUser(p.id) };
      });
    },
  });

  addKind({
    key: 'places', label: 'Places', icon: '📍', order: 20,
    async find(q, ws, all) {
      const So = window.Social; if (!So || !So.placesReady) return [];
      const P = await So.placesReady(); if (!Array.isArray(P)) return [];
      const near = here(), n = ws.join(' '), seen = new Map();
      for (const p of P) {
        const nm = p._sn || (p._sn = norm(p[0])); if (!ws.every(w => nm.includes(w))) continue;
        if (/,/.test(p[0]) && /great smok|nat'?l park|national park/i.test(p[0])) continue; // listings that claim the whole park, pinned in the wrong spot
        const m = nm === n ? 0 : nm.startsWith(n) ? 1 : (' ' + nm).includes(' ' + ws[0]) ? 2 : 3;
        const t = p[3] || '', d = near ? miles(near, { lng: p[1], lat: p[2] }) : 0;
        const kind = /waterfall|ft peak|national park|^park$|trail|historic|campground|attraction|visitor|overlook|scenic/.test(t) || p[4] <= 1 ? -1.4 : /lodging|real estate|home service|beauty|financial|apartment|civic|professional/.test(t) ? 0.9 : 0;
        const sc = m + kind + Math.min(1.6, d / 18) + nm.length / 80;
        const key = nm, had = seen.get(key);
        if (!had || (sc < had.sc && miles({ lng: had.p[1], lat: had.p[2] }, { lng: p[1], lat: p[2] }) < 3)) seen.set(key, { p, sc, m });
        else if (had && miles({ lng: had.p[1], lat: had.p[2] }, { lng: p[1], lat: p[2] }) >= 3) seen.set(key + '|' + p[1], { p, sc, m });
      }
      const list = [...seen.values()].sort((a, b) => a.sc - b.sc).slice(0, all ? 12 : 4);
      return list.map(({ p, m }) => {
        const d = near ? miles(near, { lng: p[1], lat: p[2] }) : null;
        return { id: p[0] + p[1], title: p[0], sub: [cap(p[3]), d != null ? (d < 0.2 ? 'Right here' : (d < 10 ? d.toFixed(1) : Math.round(d)) + ' mi away') : ''].filter(Boolean).join(' · '),
          icon: /ft peak/.test(p[3]) ? '⛰️' : /waterfall|falls/i.test(p[0] + p[3]) ? '💧' : /trail/.test(p[3]) ? '🥾' : /town|city|village|hamlet/.test(p[3]) ? '🏘️' : /restaurant|eatery|cafe|food|bar/.test(p[3]) ? '🍽️' : /lodging|hotel|cabin/.test(p[3]) ? '🛏️' : /park|camp/.test(p[3]) ? '🌲' : '📍',
          score: m, open: () => goPlace(p) };
      });
    },
  });

  addKind({
    key: 'posts', label: 'Posts', icon: '📝', order: 30, server: true,
    async find(q, ws, all) {
      const r = await server(q, all ? 'posts' : null, all ? 40 : 6); if (!r) return [];
      const k = K();
      return (r.posts || []).map(p => {
        const priv = p.group_id ? `${p.group_emoji || '👪'} ${p.group_name || 'Family group'}` : p.friends_only ? '🔒 Friends only' : '';
        return { id: p.id, title: p.name || p.handle || 'Someone', body: snippet(p.caption || p.place_name || '', ws), sub: [p.place_name, when(p.created_at)].filter(Boolean).join(' · '),
          img: p.image_url || null, video: !!p.video, av: p.image_url ? null : k.avatar(k.authorOf(p), 46), badge: priv,
          score: score(p.caption || '', q, ws) ?? 3, open: () => (window.Buzz ? Buzz.openPost(p.id) : null) };
      });
    },
  });

  addKind({
    key: 'events', label: 'Events', icon: '📅', order: 40,
    async find(q, ws) {
      if (!window.Events || !Events.build) return [];
      let L = []; try { L = Events.build() || []; } catch (e) { }
      const fmt = s => new Date(s + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
      return L.map(e => ({ e, s: score(e.title + ' ' + (e.place && e.place.name || ''), q, ws) ?? (score(e.sum, q, ws) != null ? 3.5 : null) })).filter(x => x.s != null).slice(0, 20)
        .map(({ e, s }) => ({ id: e.id, title: e.title, sub: [e.a === e.b ? fmt(e.a) : fmt(e.a) + ' to ' + fmt(e.b), e.time, e.place && e.place.name].filter(Boolean).join(' · '), icon: '📅', img: e.img || null, score: s - 0.6, open: () => Events.detail(e.id) })); // what's coming up soon beats a shop with the same word
    },
  });

  addKind({
    key: 'biz', label: 'Businesses', icon: '🏪', order: 50,
    async find(q, ws) {
      const B = window.Biz && Biz.B; if (!B) return [];
      if (!B.loaded) { try { await Biz.load(); } catch (e) { } }
      const live = (B.list || []).filter(b => b.status === 'live'), out = [], now = Date.now();
      const kind = { food: 'Food & drink', shop: 'Shop', fun: 'Things to do', stay: 'Places to stay', service: 'Services' };
      live.forEach(b => {
        const s = score(b.name, q, ws) ?? (score([kind[b.kind], b.town, b.about].join(' '), q, ws) != null ? 3.5 : null); if (s == null) return;
        out.push({ id: b.id, title: b.name, sub: [kind[b.kind], b.town].filter(Boolean).join(' · '), img: b.logo_url || null, icon: '🏪', score: s, open: () => Biz.open({ p: 'page', id: b.id }) });
      });
      (B.deals || []).forEach(d => {
        if (new Date(d.ends_at) < now) return; const b = live.find(x => x.id === d.business_id); if (!b) return;
        const s = score((d.title || '') + ' ' + (d.details || ''), q, ws); if (s == null) return;
        out.push({ id: 'd' + d.id, title: d.title || 'Deal', sub: 'Deal at ' + b.name, img: d.image_url || null, icon: '🏷️', badge: 'Deal', score: s + 0.2, open: () => Biz.open({ p: 'page', id: b.id }) });
      });
      return out.sort((a, b) => a.score - b.score).slice(0, 20);
    },
  });

  addKind({
    key: 'news', label: 'News', icon: '📰', order: 60,
    async find(q, ws) {
      const k = K(); if (!k || !k.newsItems) return [];
      return k.newsItems().map(n => ({ n, s: score(n.title, q, ws) ?? (score(n.text, q, ws) != null ? 3.5 : null) })).filter(x => x.s != null).slice(0, 20)
        .map(({ n, s }) => ({ id: n.id, title: n.title, sub: [n.a && n.a.name, when(n.t)].filter(Boolean).join(' · '), img: n.img || null, icon: '📰', score: s + 0.3, open: () => k.openArticle(n) }));
    },
  });

  addKind({
    key: 'tags', label: 'Hashtags', icon: '#', order: 70, server: true,
    async find(q, ws, all) {
      const r = await server(q, all ? 'tags' : null, all ? 40 : 6); if (!r) return [];
      const tw = ws.join('');
      return (r.tags || []).map(t => ({ id: t.tag, title: '#' + t.tag, sub: t.posts === 1 ? '1 post' : t.posts + ' posts', icon: '#', tag: true, score: t.tag === tw ? 0 : 1, open: () => (window.Buzz ? Buzz.openTag(t.tag) : null) }));
    },
  });

  addKind({ // Marketplace (market.js): the listings it already loaded, so sold-long-ago and expired ones are left out
    key: 'market', label: 'Marketplace', icon: '🏷️', order: 45,
    async find(q, ws) {
      const M = window.Market && Market.M; if (!M) return [];
      if (!M.loaded) { try { await Market.load(); } catch (e) { } }
      const price = l => l.kind === 'free' ? 'Free' : l.kind === 'wanted' ? 'Wanted' : '$' + (+l.price || 0).toLocaleString();
      return (M.list || []).map(l => ({ l, s: score(l.title, q, ws) ?? (score([l.category, l.town, l.posts && l.posts.caption].join(' '), q, ws) != null ? 3.5 : null) })).filter(x => x.s != null).slice(0, 20)
        .map(({ l, s }) => ({ id: l.post_id, title: l.title, sub: [price(l), l.town, l.status === 'sold' ? 'Sold' : l.status === 'pending' ? 'On hold' : ''].filter(Boolean).join(' · '), img: (l.posts && l.posts.image_url) || null, icon: '🏷️', score: s, open: () => Market.open({ p: 'item', id: l.post_id }) }));
    },
  });

  addKind({ // public interest groups (groups.js); family groups are private and never listed here
    key: 'groups', label: 'Groups', icon: '🥾', order: 48,
    async find(q, ws) {
      const G = window.Groups && Groups.G; if (!G) return [];
      if (!G.loaded) { try { await Groups.load(); } catch (e) { } }
      return (G.list || []).filter(g => g.status === 'live').map(g => ({ g, s: score(g.name, q, ws) ?? (score([g.topic, g.town, g.about].join(' '), q, ws) != null ? 3.5 : null) })).filter(x => x.s != null).slice(0, 20)
        .map(({ g, s }) => ({ id: g.id, title: g.name, sub: [g.members === 1 ? '1 member' : (g.members || 0) + ' members', g.town].filter(Boolean).join(' · '), icon: g.emoji || '🥾', badge: g.joined ? 'Joined' : '', score: s, open: () => Groups.open({ p: 'group', id: g.id }) }));
    },
  });

  /* ---------- going to a place on the map ---------- */
  let pin = null;
  function goPlace(p) {
    close(true);
    if (document.body.dataset.view !== 'map') window.__noIntro = true; // go straight to the place, no welcome glide first
    if (window.Social) Social.setView('map');
    const t0 = Date.now();
    const go = () => {
      const s = window.__smokies, m = s && s.map;
      if (!m || (!(m.getTerrain && m.getTerrain()) && Date.now() - t0 < 8000)) return setTimeout(go, 300); // wait for the 3D map to finish loading
      const z = /ft peak/.test(p[3]) ? 13.4 : /town|city|village|hamlet/.test(p[3]) ? 13.6 : 16.2;
      if (s.stopOrbit) try { s.stopOrbit(); } catch (e) { }
      if (s.cinematic && !calm()) s.cinematic({ center: [p[1], p[2]], zoom: z, pitch: 60, bearing: m.getBearing() }, 3400);
      else m.jumpTo({ center: [p[1], p[2]], zoom: z });
      if (window.maplibregl) {
        if (pin) pin.remove();
        const el = document.createElement('div'); el.className = 'srpinw'; el.innerHTML = `<div class="srpin"><i></i><b>${esc(p[0])}</b></div>`;
        pin = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([p[1], p[2]]).addTo(m);
        const mine = pin; setTimeout(() => { if (pin === mine) { el.firstChild.classList.add('out'); setTimeout(() => { mine.remove(); if (pin === mine) pin = null; }, 600); } }, 12000);
      }
    };
    setTimeout(go, 320);
  }

  /* ---------- recent searches (kept on this phone only) ---------- */
  const RKEY = 'sl-search-recent';
  const recent = () => { try { return JSON.parse(localStorage.getItem(RKEY) || '[]').filter(x => typeof x === 'string').slice(0, 8); } catch (e) { return []; } };
  function remember(q) {
    q = String(q || '').trim(); if (q.length < 2) return;
    const L = [q, ...recent().filter(x => x.toLowerCase() !== q.toLowerCase())].slice(0, 8);
    try { localStorage.setItem(RKEY, JSON.stringify(L)); } catch (e) { }
  }
  function forget(q) { try { localStorage.setItem(RKEY, JSON.stringify(q == null ? [] : recent().filter(x => x !== q))); } catch (e) { } }

  /* ---------- the screen ---------- */
  function shell() {
    let v = $('#srView');
    if (!v) {
      v = document.createElement('div'); v.id = 'srView'; v.hidden = true; v.setAttribute('role', 'dialog'); v.setAttribute('aria-label', 'Search');
      v.innerHTML = `<header class="srtop"><button class="srback" data-srx aria-label="Back">${svg('back')}</button><label class="srbox">${svg('search', 'sm')}<input type="search" placeholder="Search everything" autocomplete="off" autocapitalize="off" enterkeyhint="search" aria-label="Search people, posts, places, events and businesses"><button class="srclear" data-srclear aria-label="Clear" hidden>✕</button></label></header>
        <div class="srchips" role="tablist" hidden></div><div class="srbody" aria-live="polite"></div>`;
      document.body.appendChild(v);
      const inp = v.querySelector('input');
      let tm = 0;
      inp.addEventListener('input', () => { S.q = inp.value; v.querySelector('[data-srclear]').hidden = !S.q; clearTimeout(tm); if (S.q.trim().length < 2) { S.kind = 'all'; return draw(); } S.busy = true; draw(); tm = setTimeout(run, 230); });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); remember(S.q); const first = v.querySelector('.srrow'); if (first && S.kind !== 'all') first.focus(); } else if (e.key === 'Escape') close(); });
      v.addEventListener('click', onClick);
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.open && document.activeElement !== inp && !document.querySelector('#pplView:not([hidden]), #buzzView:not([hidden]), #evSheet .evcard, #bizView:not([hidden]), #newsView:not([hidden]), #mktView:not([hidden]), #grpView:not([hidden]), #evView:not([hidden])')) close(); });
    }
    return v;
  }
  function open(q) {
    const v = shell(); S.open = true; v.hidden = false; v.classList.remove('out');
    const inp = v.querySelector('input');
    if (q != null) { inp.value = q; S.q = q; S.kind = 'all'; }
    else inp.value = S.q;
    v.querySelector('[data-srclear]').hidden = !S.q;
    if (S.q.trim().length >= 2) run(); else draw();
    setTimeout(() => { try { inp.focus({ preventScroll: true }); } catch (e) { } }, calm() ? 0 : 120);
    if (window.Buzz && !Buzz.tags().length) Buzz.load().then(() => { if (S.open && !S.q) draw(); }).catch(() => { });
  }
  function close(keep) {
    const v = $('#srView'); if (!v || v.hidden) return; S.open = false;
    if (S.q.trim().length >= 2) remember(S.q);
    if (!keep) { S.q = ''; S.kind = 'all'; S.res = {}; }
    v.classList.add('out'); setTimeout(() => { v.hidden = true; v.classList.remove('out'); }, 240);
  }

  async function run() {
    const q = S.q.trim(), ws = wordsOf(q), my = ++S.n;
    if (q.length < 2 || !ws.length) { S.busy = false; return draw(); }
    S.busy = true;
    const all = S.kind !== 'all';
    const kinds = all ? KINDS.filter(k => k.key === S.kind) : KINDS;
    const got = {}; let first = true;
    await Promise.all(kinds.map(k => Promise.resolve().then(() => k.find(q, ws, all)).then(L => { got[k.key] = Array.isArray(L) ? L : []; }, e => { console.warn('[search]', k.key, e); got[k.key] = []; })
      .then(() => { if (my === S.n && !all) { S.res = first ? { ...got } : { ...S.res, ...got }; first = false; draw(); } })));
    if (my !== S.n) return;
    S.res = all ? { ...S.res, ...got } : got; S.busy = false; S.last = q; draw();
  }

  function order(q) { // which kind of result leads: the one with the closest match
    const lead = q.startsWith('#') ? 'tags' : q.startsWith('@') ? 'people' : null;
    return KINDS.filter(k => (S.res[k.key] || []).length).map(k => {
      const L = S.res[k.key], best = Math.min(...L.map(x => x.score ?? 3));
      return { k, w: (k.key === lead ? -10 : 0) + best * 10 + k.order / 10 };
    }).sort((a, b) => a.w - b.w).map(x => x.k);
  }

  function row(x, i, ws, d = i) {
    const thumb = x.img ? `<span class="srth${x.video ? ' vid' : ''}" style="background-image:url('${esc(x.img).replace(/'/g, '%27')}')"></span>` : x.av ? `<span class="srav">${x.av}</span>` : `<span class="sric${x.tag ? ' tg' : ''}">${esc(x.icon || '🔎')}</span>`;
    return `<button class="srrow" data-k="${esc(x._k)}" data-i="${i}" style="--d:${Math.min(d, 10) * 28}ms">${thumb}<span class="srtx"><b>${mark(x.title, ws)}</b>${x.body ? `<span class="srbd">${mark(x.body, ws)}</span>` : ''}${x.sub || x.badge ? `<small>${x.badge ? `<em class="srbadge">${esc(x.badge)}</em>` : ''}${mark(x.sub || '', ws)}</small>` : ''}</span><i class="srgo" aria-hidden="true">›</i></button>`;
  }

  function draw() {
    const v = $('#srView'); if (!v) return;
    const body = v.querySelector('.srbody'), chips = v.querySelector('.srchips'), q = S.q.trim(), ws = wordsOf(q);
    if (q.length < 2) { chips.hidden = true; body.innerHTML = idle(); return; }
    const kinds = order(q), counts = Object.fromEntries(KINDS.map(k => [k.key, (S.res[k.key] || []).length]));
    chips.hidden = !kinds.length && S.kind === 'all';
    chips.innerHTML = `<button role="tab" data-srk="all" aria-selected="${S.kind === 'all'}">All</button>` + KINDS.filter(k => counts[k.key] || S.kind === k.key).map(k => `<button role="tab" data-srk="${k.key}" aria-selected="${S.kind === k.key}">${esc(k.label)}</button>`).join('');
    if (S.kind !== 'all') {
      const k = KINDS.find(x => x.key === S.kind), L = (S.res[S.kind] || []).map(x => ({ ...x, _k: S.kind }));
      body.innerHTML = L.length ? `<section class="srsec"><h3><span>${esc(k.icon)}</span>${esc(k.label)}</h3>${L.map((x, i) => row(x, i, ws)).join('')}</section>`
        : S.busy ? wait() : none(q);
      return;
    }
    if (!kinds.length) { body.innerHTML = S.busy ? wait() : none(q); return; }
    let i = 0;
    body.innerHTML = kinds.map(k => {
      const L = S.res[k.key], show = L.slice(0, k.key === 'people' || k.key === 'places' ? 4 : 3);
      const more = L.length > show.length || (k.server && L.length >= 6);
      return `<section class="srsec"><h3><span>${esc(k.icon)}</span>${esc(k.label)}</h3>${show.map((x, j) => row({ ...x, _k: k.key }, j, ws, i++)).join('')}${more ? `<button class="srmore" data-srk="${k.key}">See all ${esc(k.label.toLowerCase())} ›</button>` : ''}</section>`;
    }).join('') + (S.busy ? '<p class="srwait small">Still looking…</p>' : '') + (signedOut() && C() ? `<p class="srnote">Sign in to also find posts your friends and family shared with you.</p>` : '');
  }
  const wait = () => `<div class="srwait"><i></i><i></i><i></i><span>Searching…</span></div>`;
  const none = q => `<div class="srnone">${svg('search', 'big')}<b>Nothing found for “${esc(q)}”</b><p>Check the spelling, or try fewer words. For a person, try just their first name.</p></div>`;
  function idle() {
    const R = recent(), T = ((window.Buzz && Buzz.tags()) || []).slice(0, 6);
    const tries = ['Cades Cove', 'Laurel Falls', 'pancakes', 'this weekend', '#sunrise'];
    return `<div class="sridle">
      ${R.length ? `<section class="srsec"><h3><span>🕘</span>Recent<button class="srwipe" data-srwipe>Clear</button></h3><div class="srrecent">${R.map(r => `<span class="srrc"><button data-srq="${esc(r)}">${esc(r)}</button><button class="srrx" data-srforget="${esc(r)}" aria-label="Remove ${esc(r)}">✕</button></span>`).join('')}</div></section>` : ''}
      ${T.length ? `<section class="srsec"><h3><span>🔥</span>Trending in the Smokies</h3><div class="srtry">${T.map(t => `<button data-srq="#${esc(t.tag)}">#${esc(t.tag)}</button>`).join('')}</div></section>` : ''}
      <section class="srsec"><h3><span>✨</span>Try searching</h3><div class="srtry">${tries.map(t => `<button data-srq="${esc(t)}">${esc(t)}</button>`).join('')}</div></section>
      <p class="srhint">One search finds <b>people</b>, <b>posts</b>, <b>places</b> on the map, <b>events</b>, <b>local businesses</b>, <b>deals</b>, <b>Marketplace</b> items, <b>groups</b>, <b>news</b> and <b>#hashtags</b>.</p></div>`;
  }

  function onClick(e) {
    const t = e.target;
    if (t.closest('[data-srx]')) return close();
    if (t.closest('[data-srclear]')) { const inp = $('#srView input'); inp.value = ''; S.q = ''; S.kind = 'all'; S.res = {}; t.closest('[data-srclear]').hidden = true; draw(); inp.focus(); return; }
    const kb = t.closest('[data-srk]'); if (kb) { S.kind = kb.dataset.srk; draw(); const b = $('#srView .srbody'); if (b) b.scrollTop = 0; run(); return; }
    const qb = t.closest('[data-srq]'); if (qb) {
      const q = qb.dataset.srq;
      if (q === 'this weekend' && window.Events) { close(true); return Events.open('weekend'); }
      const inp = $('#srView input'); inp.value = q; S.q = q; S.kind = 'all'; $('#srView [data-srclear]').hidden = false; remember(q); run(); draw(); return;
    }
    const fb = t.closest('[data-srforget]'); if (fb) { forget(fb.dataset.srforget); draw(); return; }
    if (t.closest('[data-srwipe]')) { forget(null); draw(); return; }
    const r = t.closest('.srrow'); if (r) {
      const x = (S.res[r.dataset.k] || [])[+r.dataset.i]; if (!x || !x.open) return;
      remember(S.q); r.classList.add('tap');
      try { x.open(); } catch (err) { console.warn('[search] open', err); toast('Could not open that. Try again.'); }
    }
  }

  /* ---------- the search bar at the top of the Feed ---------- */
  function addBar() {
    const head = $('#sv-feed header.top'); if (!head || head.nextElementSibling && head.nextElementSibling.classList.contains('srbar')) return;
    const b = document.createElement('button'); b.className = 'srbar'; b.setAttribute('data-search', '');
    b.innerHTML = `${svg('search', 'sm')}<span>Search people, places, posts, events…</span>`;
    head.insertAdjacentElement('afterend', b);
  }

  function boot() {
    document.addEventListener('click', e => { const b = e.target.closest('[data-search]'); if (!b) return; e.preventDefault(); if (K() && K().closeSheet && b.closest('#sheetView')) K().closeSheet(); open(b.dataset.search || null); }, true);
    const tick = () => { if (window.Social && Social.kit) addBar(); };
    tick(); setInterval(tick, 1500);
    // something opened from a result went to the map (an event's "See on the map", a business address...): step aside
    new MutationObserver(() => { if (S.open && document.body.dataset.view === 'map') close(true); }).observe(document.body, { attributes: true, attributeFilter: ['data-view'] });
    const route = () => { const h = decodeURIComponent(location.hash || ''); if (/^#search\b/.test(h)) { const q = h.split('=')[1]; const go = () => (window.Social && Social.kit ? open(q || null) : setTimeout(go, 400)); go(); } };
    route(); addEventListener('hashchange', route);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  return { open, close, addKind, kinds: () => KINDS.map(k => k.key), run, S };
})();
window.Search = Search;
