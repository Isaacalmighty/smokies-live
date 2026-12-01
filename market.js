/* =====================================================================
   MARKETPLACE: buy, sell, give away and "looking for", from neighbors.
   - A listing is a normal post (tag S:sell / S:free / S:wanted) plus a
     row in `listings` with price, town and status, so Report, Block,
     take-downs, the photo check and posting limits all apply
     (supabase/46_market_*.sql).
   - No payments in the app. "Message seller" opens a normal private
     message with a friendly first line ready to send.
   - Listings end after 30 days unless renewed; sold ones show "Sold"
     for 3 days, then leave the list. Your home town's listings come first.
   - Safety: no web links allowed, tips before the first message, and a
     warning when a listing mentions the usual scam payment tricks.
   Reaches the app through window.Social (Cloud, sheet, messageUser, openUser).
   ===================================================================== */
const Market = (() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SITE = 'https://smokieslive.tech/';
  const KINDS = [['sell', '🏷️', 'For sale', 'Sell something'], ['free', '🎁', 'Free', 'Give it away'], ['wanted', '🔎', 'Wanted', 'Looking for something']];
  const KIND = Object.fromEntries(KINDS.map(k => [k[0], k]));
  const CATS = [['home', '🏠', 'Home'], ['furniture', '🛋️', 'Furniture'], ['tools', '🧰', 'Tools'], ['outdoor', '🎣', 'Outdoor'], ['kids', '🧸', 'Kids'], ['clothes', '👕', 'Clothes'], ['electronics', '📱', 'Electronics'], ['vehicles', '🚙', 'Vehicles'], ['farm', '🌾', 'Farm and garden'], ['tickets', '🎟️', 'Tickets'], ['other', '📦', 'Other']];
  const CAT = Object.fromEntries(CATS.map(c => [c[0], c]));
  const CONDS = [['new', 'New'], ['like_new', 'Like new'], ['good', 'Good'], ['fair', 'Fair'], ['parts', 'For parts']];
  const COND = Object.fromEntries(CONDS);
  const TOWNS = ['Sevierville', 'Pigeon Forge', 'Gatlinburg', 'Wears Valley', 'Pittman Center', 'Cosby', 'Townsend', 'Kodak', 'Seymour', 'Strawberry Plains', 'Dandridge', 'Jefferson City', 'Newport', 'Maryville', 'Knoxville', 'Other'];
  // payment tricks scammers lean on; seeing one shows a warning, it doesn't block anything
  const SCAMMY = /\b(zelle|cash ?app|venmo|paypal|gift ?cards?|western union|wire (it|money|transfer)|money ?gram|shipping only|i('| wi)ll ship|cashier'?s check|money order|deposit first|crypto|bitcoin|verification code|google voice)\b/i;

  const M = { list: [], mine: [], loaded: false, loading: null, off: false, q: '', kind: 'all', cat: 'all', stack: [], seller: {}, uid: undefined };
  const So = () => window.Social;
  const C = () => So() && So().Cloud;
  const me = () => { const c = C(); return c && c.user ? c.user.id : null; };
  const toast = m => (window.showToast ? showToast(m) : console.info(m));
  const home = () => ((window.Live && Live.home && Live.home()) || {}).n || '';
  const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('sl-mkt-' + k)) ?? d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('sl-mkt-' + k, JSON.stringify(v)); } catch (e) { } } };
  const saved = () => new Set(store.get('saved', []));
  const ago = t => { const s = (Date.now() - new Date(t)) / 1000; return s < 3600 ? Math.max(1, Math.round(s / 60)) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' hr ago' : s < 604800 ? Math.round(s / 86400) + (Math.round(s / 86400) === 1 ? ' day ago' : ' days ago') : new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
  const daysLeft = l => Math.ceil((new Date(l.expires_at) - Date.now()) / 864e5);
  const price = l => l.kind === 'free' ? 'Free' : l.kind === 'wanted' ? (l.price ? 'Up to $' + l.price.toLocaleString() : 'Wanted') : '$' + (+l.price || 0).toLocaleString();
  const photos = l => [l.posts && l.posts.image_url, ...(l.photos || [])].filter(Boolean);
  const words = l => (l.posts && l.posts.caption) || '';
  const live = l => l.status !== 'sold' ? new Date(l.expires_at) > new Date() : new Date(l.sold_at) > Date.now() - 3 * 864e5;
  const byId = id => M.list.find(l => l.post_id === id) || M.mine.find(l => l.post_id === id);

  /* ---------- data ---------- */
  const SEL = '*, posts!inner(caption, image_url, created_at), profiles(handle, name, avatar_url)';
  function load(force) {
    const c = C(); if (!c || !c.on) return Promise.resolve(false);
    if (M.loading && !force) return M.loading;
    M.loading = (async () => {
      const now = new Date().toISOString(), cut = new Date(Date.now() - 3 * 864e5).toISOString();
      const [all, mine] = await Promise.all([
        c.sb.from('listings').select(SEL).gt('expires_at', now).or(`status.neq.sold,sold_at.gt.${cut}`).order('created_at', { ascending: false }).limit(300),
        c.user ? c.sb.from('listings').select(SEL).eq('user_id', c.user.id).order('created_at', { ascending: false }).limit(60) : { data: [] },
      ]);
      if (all.error) { M.off = true; M.loaded = true; return false; }
      M.off = false; M.list = all.data || []; M.mine = mine.data || []; M.loaded = true; M.uid = me();
      return true;
    })().finally(() => { M.loading = null; });
    return M.loading;
  }
  async function sellerInfo(uid) {
    if (M.seller[uid] !== undefined) return M.seller[uid];
    const { data } = await C().sb.rpc('seller_info', { who: uid }); M.seller[uid] = data || null; return M.seller[uid];
  }
  function sorted(list) { // your town first, then newest; sold ones last
    const h = home();
    return list.slice().sort((a, b) => ((a.status === 'sold') - (b.status === 'sold')) || ((b.town === h) - (a.town === h)) || (new Date(b.created_at) - new Date(a.created_at)));
  }

  /* ---------- the screen ---------- */
  function view() {
    let v = $('#mktView'); if (v) return v;
    v = document.createElement('section'); v.id = 'mktView'; v.hidden = true; v.setAttribute('role', 'dialog'); v.setAttribute('aria-label', 'Marketplace');
    document.body.appendChild(v);
    v.addEventListener('click', onClick); v.addEventListener('input', onInput); v.addEventListener('change', onChange);
    return v;
  }
  function open(page) {
    const v = view(); M.stack = [page || { p: 'dir' }];
    v.hidden = false; v.classList.remove('out'); render(true);
    load(true).then(() => render(false));
  }
  function push(page) { M.stack.push(page); render(true); }
  function back() { if (M.stack.length > 1) { M.stack.pop(); render(true, true); } else close(); }
  function close() {
    const v = $('#mktView'); if (!v || v.hidden) return; v.classList.add('out');
    setTimeout(() => { if (v.classList.contains('out')) { v.hidden = true; v.classList.remove('out'); v.innerHTML = ''; } }, 260);
    if (/^#(sale|market)/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
  }
  function render(anim, rev) {
    const v = view(), top = M.stack[M.stack.length - 1]; if (!top) return;
    const keepY = !anim && v.querySelector('.bz-page') ? v.querySelector('.bz-page').scrollTop : 0;
    v.innerHTML = `<div class="bz-page${anim && !reduce ? (rev ? ' back' : ' in') : ''}">${{ dir: dirHTML, item: itemHTML, sell: sellHTML, mine: mineHTML }[top.p](top)}</div>`;
    v.querySelector('.bz-page').scrollTop = keepY;
    if (top.p === 'item') history.replaceState(null, '', '#sale=' + top.id);
    else if (top.p === 'dir') history.replaceState(null, '', '#market');
  }
  const head = (title, right = '') => `<header class="bz-top"><button class="bz-ib" data-a="back" aria-label="Back">‹</button><b>${esc(title)}</b>${right || '<span class="bz-sp"></span>'}</header>`;

  function tile(l, i) {
    const ph = photos(l)[0], sold = l.status === 'sold', pend = l.status === 'pending';
    return `<button class="mk-tile${sold ? ' sold' : ''}" data-a="item" data-id="${l.post_id}" style="animation-delay:${Math.min(i, 12) * 35}ms">
      <span class="ph">${ph ? `<img src="${esc(ph)}" alt="" loading="lazy">` : `<i>${(CAT[l.category] || CAT.other)[1]}</i>`}${sold ? '<em class="flag">Sold</em>' : pend ? '<em class="flag p">On hold</em>' : l.kind !== 'sell' ? `<em class="flag ${l.kind}">${KIND[l.kind][1]} ${KIND[l.kind][2]}</em>` : ''}${saved().has(l.post_id) ? '<b class="sv">♥</b>' : ''}</span>
      <b class="pr">${esc(price(l))}</b><span class="tt">${esc(l.title)}</span><small>${esc(l.town || '')}${l.town ? ' · ' : ''}${esc(ago(l.created_at))}</small></button>`;
  }
  function dirHTML() {
    const c = C(), on = c && c.on;
    const right = `<button class="bz-add" data-a="sell">+ Sell</button>`;
    if (!on) return head('Marketplace') + `<div class="bz-body"><div class="bz-empty"><span>🏷️</span><b>Marketplace</b><p>Buy, sell and give things away with neighbors. This needs the full Smokies Live site with accounts switched on.</p></div></div>`;
    if (!M.loaded) return head('Marketplace', right) + `<div class="bz-body"><div class="bz-load"><i></i><i></i><i></i></div></div>`;
    if (M.off) return head('Marketplace') + `<div class="bz-body"><div class="bz-empty"><span>🛠️</span><b>Almost ready</b><p>The Marketplace switches on once the database update is in. Check back soon.</p></div></div>`;
    const q = M.q.trim().toLowerCase().split(/\s+/).filter(Boolean), sv = saved();
    const match = l => (M.kind === 'all' || (M.kind === 'saved' ? sv.has(l.post_id) : l.kind === M.kind)) && (M.cat === 'all' || l.category === M.cat) && q.every(w => `${l.title} ${words(l)} ${l.town || ''} ${(CAT[l.category] || [])[2] || ''}`.toLowerCase().includes(w));
    const items = sorted(M.list.filter(l => live(l) && match(l)));
    const mineUp = M.mine.filter(l => l.status !== 'sold' && daysLeft(l) > 0).length, ending = M.mine.filter(l => l.status !== 'sold' && daysLeft(l) <= 3).length;
    const tabs = [['all', 'All'], ...KINDS.map(k => [k[0], k[2]]), ...(sv.size ? [['saved', '♥ Saved']] : [])];
    const h = home();
    return head('Marketplace', right) + `<div class="bz-body">
      <label class="bz-search"><span>⌕</span><input type="search" data-in="q" placeholder="Search: couch, kayak, firewood…" value="${esc(M.q)}" enterkeyhint="search" aria-label="Search the Marketplace"></label>
      <div class="mk-tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" data-a="kind" data-k="${k}" aria-selected="${M.kind === k}">${esc(l)}</button>`).join('')}</div>
      <div class="bz-chips">${[['all', '', 'Everything'], ...CATS].map(([k, ic, l]) => `<button data-a="cat" data-k="${k}" aria-pressed="${M.cat === k}">${ic ? ic + ' ' : ''}${esc(l)}</button>`).join('')}</div>
      ${M.mine.length ? `<button class="bz-note" data-a="mine"><span>📦</span><span><b>Your listings · ${mineUp} up</b><small>${ending ? `${ending} ending soon: tap to renew. ` : ''}Mark sold, renew or change the price.</small></span></button>` : ''}
      ${items.length ? `<div class="bz-eye mk-eye">${h && items.some(l => l.town === h) ? `Near ${esc(h)} first` : 'Newest first'} · ${items.length}</div><div class="mk-grid">${items.map(tile).join('')}</div>`
        : M.list.length && (q.length || M.kind !== 'all' || M.cat !== 'all') ? `<p class="bz-fine pad">Nothing matches. <button class="bz-lnk" data-a="clear">Show everything</button></p>`
        : `<div class="bz-empty sm"><span>🌱</span><b>Be the first to list something</b><p>Got a couch, a kayak or a load of firewood? Post it in a minute. Giving something away counts too.</p><button class="bz-btn go big" data-a="sell">Sell or give away</button></div>`}
      <div class="mk-safe"><b>🛡️ Stay safe</b><span>Meet in a public place in daylight. Look at it before you pay. Never pay ahead, never use gift cards, and never share a code someone texts you.</span></div>
      <p class="bz-fine pad">Smokies Live doesn't handle money or shipping. Listings end after 30 days.</p></div>`;
  }

  /* ---------- one listing ---------- */
  function itemHTML(top) {
    const l = byId(top.id);
    if (!l) return head('Listing') + `<div class="bz-body">${M.loaded ? '<div class="bz-empty"><span>🔍</span><b>This listing is gone</b><p>It may have sold, ended or been taken down.</p></div>' : '<div class="bz-load"><i></i><i></i><i></i></div>'}</div>`;
    const ph = photos(l), mine = l.user_id === me(), p = l.profiles || {}, sv = saved().has(l.post_id);
    if (!mine && M.seller[l.user_id] === undefined) sellerInfo(l.user_id).then(() => render(false));
    const si = M.seller[l.user_id], joined = si && si.joined ? new Date(si.joined).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) : '';
    const fr = So() && So().Friends && So().Friends.ids && So().Friends.ids().has(l.user_id);
    const scam = SCAMMY.test(l.title + ' ' + words(l));
    const face = p.avatar_url ? `<span class="av"><img src="${esc(p.avatar_url)}" alt=""></span>` : `<span class="av e">${esc((p.name || p.handle || '?').slice(0, 1).toUpperCase())}</span>`;
    return head(KIND[l.kind][2], `<button class="bz-ib" data-a="more" data-id="${l.post_id}" aria-label="More">⋯</button>`) + `
      <div class="mk-photos${ph.length > 1 ? ' many' : ''}">${ph.length ? ph.map((u, i) => `<img src="${esc(u)}" alt="Photo ${i + 1} of ${ph.length}" loading="${i ? 'lazy' : 'eager'}">`).join('') : `<i>${(CAT[l.category] || CAT.other)[1]}</i>`}</div>
      ${ph.length > 1 ? `<div class="mk-dots">${ph.map(() => '<i></i>').join('')}</div>` : ''}
      <div class="bz-body">
      <div class="mk-head"><b class="pr">${esc(price(l))}</b>${l.status === 'sold' ? '<span class="mk-st sold">Sold</span>' : l.status === 'pending' ? '<span class="mk-st p">On hold</span>' : ''}<h2>${esc(l.title)}</h2>
        <small>${esc(l.town || '')}${l.town ? ' · ' : ''}Listed ${esc(ago(l.created_at))}${l.condition ? ' · ' + esc(COND[l.condition]) : ''} · ${esc((CAT[l.category] || CAT.other)[2])}</small></div>
      ${scam && !mine ? `<div class="mk-warn">⚠️ <span>This listing mentions paying ahead or a payment app. Scammers often ask for that. Only pay when you're standing there with the item.</span></div>` : ''}
      ${mine ? `<div class="mk-acts">${l.status !== 'sold' ? `<button class="bz-btn go" data-a="status" data-s="sold" data-id="${l.post_id}">✓ Mark sold</button><button class="bz-btn" data-a="status" data-s="${l.status === 'pending' ? 'active' : 'pending'}" data-id="${l.post_id}">${l.status === 'pending' ? 'Back on' : 'On hold'}</button>` : `<button class="bz-btn" data-a="status" data-s="active" data-id="${l.post_id}">Not sold after all</button>`}<button class="bz-btn" data-a="edit" data-id="${l.post_id}">Edit</button></div>
        <p class="bz-fine">${daysLeft(l) > 0 ? `Ends in ${daysLeft(l)} day${daysLeft(l) === 1 ? '' : 's'}.` : 'This listing ended.'} ${l.status !== 'sold' ? `<button class="bz-lnk" data-a="renew" data-id="${l.post_id}">Renew for 30 days</button>` : ''}</p>`
        : `<div class="mk-acts"><button class="bz-btn go big grow" data-a="msg" data-id="${l.post_id}"${l.status === 'sold' ? ' disabled' : ''}>💬 ${l.kind === 'wanted' ? 'I have one' : 'Message seller'}</button><button class="bz-btn mk-save${sv ? ' on' : ''}" data-a="save" data-id="${l.post_id}" aria-pressed="${sv}" aria-label="Save">${sv ? '♥' : '♡'}</button><button class="bz-btn" data-a="share" data-id="${l.post_id}" aria-label="Share">↗</button></div>`}
      ${words(l) ? `<div class="bz-sec"><div class="bz-eye">Details</div><p class="mk-words">${esc(words(l))}</p></div>` : ''}
      <div class="bz-sec"><div class="bz-eye">${l.kind === 'wanted' ? 'Posted by' : 'Seller'}</div>
        <button class="mk-seller" data-a="user" data-id="${l.user_id}">${face}<span class="t"><b>${esc(p.name || p.handle || 'Neighbor')}${fr ? ' <i class="fr">Friend</i>' : ''}</b><small>${joined ? `On Smokies Live since ${esc(joined)}` : '@' + esc(p.handle || '')}${si && si.sold ? ` · ${si.sold} sold` : ''}</small></span><i>›</i></button>
        ${si && si.removed ? '<p class="bz-fine">⚠️ One of this person\'s recent listings was taken down. Be careful.</p>' : ''}</div>
      <div class="mk-safe"><b>🛡️ Before you meet</b><span>Meet somewhere public in daylight, like a store parking lot. Bring someone along. Check it works before you pay. Never pay ahead or with gift cards.</span></div>
      ${mine ? `<button class="bz-lnk del center" data-a="del" data-id="${l.post_id}">Delete this listing</button>` : `<button class="bz-lnk center" data-a="more" data-id="${l.post_id}">Report this listing</button>`}
      </div>`;
  }

  /* ---------- your listings ---------- */
  function mineHTML() {
    const up = M.mine.filter(l => l.status !== 'sold'), done = M.mine.filter(l => l.status === 'sold');
    const row = (l, i) => `<div class="mk-row" style="animation-delay:${Math.min(i, 10) * 40}ms"><button class="mk-rmain" data-a="item" data-id="${l.post_id}">${photos(l)[0] ? `<img src="${esc(photos(l)[0])}" alt="">` : `<i>${(CAT[l.category] || CAT.other)[1]}</i>`}<span class="t"><b>${esc(price(l))} · ${esc(l.title)}</b><small>${l.status === 'sold' ? 'Sold ' + esc(ago(l.sold_at)) : daysLeft(l) > 0 ? (l.status === 'pending' ? 'On hold · ' : '') + `Ends in ${daysLeft(l)} day${daysLeft(l) === 1 ? '' : 's'}` : 'Ended'}</small></span></button>
      ${l.status !== 'sold' ? `<div class="acts">${daysLeft(l) <= 7 ? `<button class="bz-btn" data-a="renew" data-id="${l.post_id}">Renew</button>` : ''}<button class="bz-btn go" data-a="status" data-s="sold" data-id="${l.post_id}">Sold</button></div>` : ''}</div>`;
    return head('Your listings', `<button class="bz-add" data-a="sell">+ Sell</button>`) + `<div class="bz-body">
      ${up.length ? `<div class="bz-eye">Up now · ${up.length}</div>${up.map(row).join('')}` : '<p class="bz-fine pad">Nothing up right now.</p>'}
      ${done.length ? `<div class="bz-sec"><div class="bz-eye">Sold</div>${done.map(row).join('')}</div>` : ''}
      <p class="bz-fine pad">Sold listings leave after 30 days.</p></div>`;
  }

  /* ---------- sell or edit ---------- */
  function blank(kind) { return { kind: kind || 'sell', title: '', price: '', category: 'other', condition: '', town: TOWNS.includes(home()) ? home() : 'Sevierville', words: '', imgs: [] }; }
  function sellHTML(top) {
    const d = top.d, ed = !!top.id, need = d.kind !== 'wanted';
    return head(ed ? 'Edit listing' : 'New listing', `<button class="bz-add" data-a="post">${top.busy ? (ed ? 'Saving…' : 'Posting…') : ed ? 'Save' : 'Post'}</button>`) + `<div class="bz-body bz-form">
      ${ed ? '' : `<div class="bz-kinds row mk-kinds">${KINDS.map(([k, ic, n, s]) => `<button data-a="skind" data-k="${k}" aria-pressed="${d.kind === k}"><span>${ic}</span><b>${esc(s)}</b></button>`).join('')}</div>`}
      ${ed ? '' : `<div class="mk-pics">${d.imgs.map((u, i) => `<span class="mk-pic"><img src="${esc(u)}" alt=""><button data-a="unpic" data-i="${i}" aria-label="Remove photo">✕</button>${i ? '' : '<em>Cover</em>'}</span>`).join('')}${d.imgs.length < 5 ? `<label class="mk-add">📷<small>${d.imgs.length ? 'Add more' : need ? 'Add photos' : 'Add a photo (optional)'}</small><input type="file" accept="image/*" multiple data-file hidden></label>` : ''}</div><p class="bz-fine">${need ? 'Up to 5 photos. Good light and a clear first photo sell faster.' : 'A photo of what you\'re after helps.'}</p>`}
      <label class="bz-f">${d.kind === 'wanted' ? 'What are you looking for?' : 'What is it?'}<input data-in="title" maxlength="80" value="${esc(d.title)}" placeholder="${d.kind === 'wanted' ? 'Used kayak' : d.kind === 'free' ? 'Firewood, you haul' : 'Oak kitchen table'}" autocomplete="off"></label>
      ${d.kind === 'free' ? '' : `<label class="bz-f">${d.kind === 'wanted' ? 'Budget (optional)' : 'Price'}<span class="mk-price"><i>$</i><input data-in="price" inputmode="numeric" maxlength="7" value="${esc(d.price)}" placeholder="${d.kind === 'wanted' ? 'Up to' : '0'}"></span></label>`}
      <label class="bz-f">Category<select data-in="category">${CATS.map(([k, ic, l]) => `<option value="${k}"${d.category === k ? ' selected' : ''}>${ic} ${l}</option>`).join('')}</select></label>
      ${d.kind === 'wanted' ? '' : `<div class="bz-f">Condition<div class="mk-conds">${CONDS.map(([k, l]) => `<button data-a="cond" data-k="${k}" aria-pressed="${d.condition === k}">${l}</button>`).join('')}</div></div>`}
      <label class="bz-f">Town<select data-in="town">${TOWNS.map(t => `<option${t === d.town ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="bz-f">Details<textarea data-in="words" maxlength="800" rows="4" placeholder="Size, age, any flaws, when you can meet. No web links.">${esc(d.words)}</textarea></label>
      <button class="bz-btn go wide big" data-a="post">${top.busy ? (ed ? 'Saving…' : 'Posting…') : ed ? 'Save changes' : 'Post listing'}</button>
      <p class="bz-fine">Your town shows, never your address. Buyers message you here, so you don't have to share your phone number. No selling animals, guns, alcohol, medicine or anything illegal.</p></div>`;
  }
  function shrink(file, max) { return new Promise((res, rej) => { const img = new Image(); img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)); const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k); cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(img.src); res(cv.toDataURL('image/jpeg', 0.82)); }; img.onerror = rej; img.src = URL.createObjectURL(file); }); }
  const LINK = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|co|ly|io|me|link|site|xyz)\b)/i;
  async function post(top) {
    const d = top.d, c = C(); if (top.busy) return;
    const title = d.title.trim(), pr = d.kind === 'free' ? 0 : d.price === '' ? null : parseInt(String(d.price).replace(/[^0-9]/g, ''), 10);
    if (title.length < 2) return toast(d.kind === 'wanted' ? 'Say what you\'re looking for' : 'Say what you\'re selling');
    if (d.kind === 'sell' && (pr == null || isNaN(pr))) return toast('Add a price, or choose Give it away');
    if (!top.id && d.kind !== 'wanted' && !d.imgs.length) return toast('Add at least one photo');
    if (LINK.test(title + ' ' + d.words)) return toast('Please leave web links out. Buyers can message you instead.');
    top.busy = true; render(false);
    try {
      if (top.id) {
        const [a, b] = await Promise.all([
          c.sb.from('listings').update({ title, price: pr, category: d.category, condition: d.condition || null, town: d.town }).eq('post_id', top.id),
          c.sb.from('posts').update({ caption: d.words.trim() || null, place_name: d.town }).eq('id', top.id)]);
        if (a.error || b.error) throw (a.error || b.error);
        await load(true); M.stack.pop(); render(true, true); toast('Saved'); return;
      }
      const id = (crypto.randomUUID && crypto.randomUUID()) || Date.now().toString(36), urls = [];
      try { for (let i = 0; i < d.imgs.length; i++) urls.push(await c.upload(d.imgs[i], `sale-${id}-${i}`)); }
      catch (e) { c.dropFiles(urls); throw e; }
      const p = await c.sb.from('posts').insert({ caption: d.words.trim() || null, tag: 'S:' + d.kind, image_url: urls[0] || null, place_name: d.town }).select('id').single();
      if (p.error) { c.dropFiles(urls); throw p.error; }
      const l = await c.sb.from('listings').insert({ post_id: p.data.id, kind: d.kind, title, price: pr, category: d.category, condition: d.kind === 'wanted' ? null : d.condition || null, town: d.town, photos: urls.slice(1) });
      if (l.error) { await c.sb.from('posts').delete().eq('id', p.data.id); c.dropFiles(urls); throw l.error; }
      await load(true); M.stack = [{ p: 'dir' }, { p: 'item', id: p.data.id }]; render(true);
      toast(d.kind === 'wanted' ? 'Posted. Neighbors can message you.' : 'Listed! Buyers will message you here.');
    } catch (e) { top.busy = false; render(false); toast(/a lot of|25 listings|web links|price|photos/i.test(e.message || '') ? e.message : 'Could not post: ' + String(e.message || e).slice(0, 70)); }
  }

  /* ---------- talking to the seller ---------- */
  function message(l) {
    const so = So(); if (!me()) return so.openSignIn('Sign in to message the seller.');
    const go = () => {
      so.messageUser(l.user_id);
      const line = l.kind === 'wanted' ? `Hi! I saw you're looking for "${l.title}". I have one.` : `Hi! Is your "${l.title}" (${price(l)}) still available?`;
      let n = 0; const t = setInterval(() => { const ta = $('#dmView .dmsend textarea'); if (ta || ++n > 40) { clearInterval(t); if (ta && !ta.value) { ta.value = line; ta.dispatchEvent(new Event('input', { bubbles: true })); ta.focus(); } } }, 150);
    };
    if (store.get('tips', false)) return go();
    so.sheet(`<div class="sf"><div class="sf-big">🛡️</div><h4>Before you meet</h4><ul class="sf-list"><li>Meet in a busy public place in daylight. Bring someone.</li><li>See it, and check it works, before you pay.</li><li>Never pay ahead, and never pay with gift cards.</li><li>Never share a code someone texts you. Real buyers don't need it.</li></ul><button class="btn primary xl" data-ok>Got it</button></div>`, s => {
      s.querySelector('[data-ok]').onclick = () => { store.set('tips', true); so.closeSheet(); setTimeout(go, 250); };
    });
  }

  /* ---------- taps ---------- */
  async function onClick(e) {
    const el = e.target.closest('[data-a]'); if (!el) return;
    const a = el.dataset.a, id = el.dataset.id, top = M.stack[M.stack.length - 1], c = C(), l = id && byId(id);
    if (!reduce) { el.classList.remove('bz-pop'); void el.offsetWidth; el.classList.add('bz-pop'); }
    if (a === 'back') return back();
    if (a === 'kind') { M.kind = el.dataset.k; return render(false); }
    if (a === 'cat') { M.cat = el.dataset.k; return render(false); }
    if (a === 'clear') { M.kind = 'all'; M.cat = 'all'; M.q = ''; return render(false); }
    if (a === 'item') return push({ p: 'item', id });
    if (a === 'mine') return push({ p: 'mine' });
    if (a === 'sell') return sell();
    if (a === 'msg' && l) return message(l);
    if (a === 'user') { if (So().openUser) { close(); setTimeout(() => So().openUser(id), 200); } return; }
    if (a === 'save') { const s = saved(); s.has(id) ? s.delete(id) : s.add(id); store.set('saved', [...s].slice(-200)); toast(s.has(id) ? 'Saved. Find it under ♥ Saved.' : 'Removed from saved'); return render(false); }
    if (a === 'share' && l) { const url = SITE + '#sale=' + id; try { if (navigator.share) await navigator.share({ title: l.title, text: `${price(l)} · ${l.title} on Smokies Live`, url }); else { await navigator.clipboard.writeText(url); toast('Link copied'); } } catch (er) { } return; }
    if (a === 'more' && l) { if (window.Safety) Safety.menu('post', id, { id: l.user_id, handle: (l.profiles || {}).handle }, () => { load(true).then(() => { M.stack = [{ p: 'dir' }]; render(true, true); }); }); return; }
    if (a === 'status' && l) { const r = await c.sb.from('listings').update({ status: el.dataset.s }).eq('post_id', id); if (r.error) return toast('Could not change it'); await load(true); render(false); return toast({ sold: 'Marked sold. Nice!', pending: 'On hold: buyers see it\'s spoken for', active: 'Back on the market' }[el.dataset.s]); }
    if (a === 'renew' && l) { const r = await c.sb.from('listings').update({ expires_at: new Date(Date.now() + 30 * 864e5).toISOString() }).eq('post_id', id); if (r.error) return toast('Could not renew'); await load(true); render(false); return toast('Renewed for 30 days'); }
    if (a === 'edit' && l) return push({ p: 'sell', id, d: { kind: l.kind, title: l.title, price: l.kind === 'free' || l.price == null ? '' : String(l.price), category: l.category, condition: l.condition || '', town: l.town || 'Sevierville', words: words(l), imgs: [] } });
    if (a === 'del' && l) { if (!confirm('Delete this listing? This can\'t be undone.')) return; const r = await c.sb.from('posts').delete().eq('id', id); if (r.error) return toast('Could not delete'); c.dropFiles(photos(l)); await load(true); M.stack = [{ p: 'dir' }]; render(true, true); return toast('Listing deleted'); }
    if (top && top.p === 'sell') {
      const d = top.d;
      if (a === 'skind') { d.kind = el.dataset.k; return render(false); }
      if (a === 'cond') { d.condition = d.condition === el.dataset.k ? '' : el.dataset.k; return render(false); }
      if (a === 'unpic') { d.imgs.splice(+el.dataset.i, 1); return render(false); }
      if (a === 'post') return post(top);
    }
  }
  function onInput(e) {
    const k = e.target.dataset.in, top = M.stack[M.stack.length - 1]; if (!k || !top) return;
    if (top.p === 'dir' && k === 'q') { M.q = e.target.value; clearTimeout(M._qt); M._qt = setTimeout(() => { const pos = e.target.selectionStart; render(false); const i = $('#mktView [data-in="q"]'); if (i) { i.focus(); try { i.setSelectionRange(pos, pos); } catch (er) { } } }, 220); return; }
    if (top.d && k in top.d) top.d[k] = k === 'price' ? e.target.value.replace(/[^0-9]/g, '') : e.target.value;
    if (k === 'price' && e.target.value !== top.d.price) e.target.value = top.d.price;
  }
  async function onChange(e) {
    const top = M.stack[M.stack.length - 1]; if (!top) return;
    if (e.target.dataset.file != null && e.target.files.length) {
      for (const f of [...e.target.files].slice(0, 5 - top.d.imgs.length)) { try { top.d.imgs.push(await shrink(f, 1080)); } catch (er) { toast('That photo could not be opened'); } }
      return render(false);
    }
    if (e.target.tagName === 'SELECT') onInput(e);
  }

  /* ---------- entry points ---------- */
  function sell(kind) {
    if (!$('#mktView') || $('#mktView').hidden) open();
    if (!me()) { close(); return So().openSignIn('Sign in to sell or give something away.'); }
    push({ p: 'sell', d: blank(kind) });
  }
  function todayHTML() { // a strip of what's new near you, for the Today page
    const c = C(); if (!c || !c.on || !M.loaded || M.off) return '';
    const items = sorted(M.list.filter(l => live(l) && l.status === 'active' && l.user_id !== me())).slice(0, 8);
    if (items.length < 2) return '';
    return `<div class="uxsec"><div class="uxeyebrow">Marketplace near you<button class="uxmore" data-market="">See all ›</button></div><div class="mk-strip">${items.map((l, i) => `<button class="mk-tile sm" data-market="${l.post_id}" style="animation-delay:${i * 50}ms"><span class="ph">${photos(l)[0] ? `<img src="${esc(photos(l)[0])}" alt="" loading="lazy">` : `<i>${(CAT[l.category] || CAT.other)[1]}</i>`}</span><b class="pr">${esc(price(l))}</b><span class="tt">${esc(l.title)}</span></button>`).join('')}</div></div>`;
  }
  function route() {
    const h = decodeURIComponent(location.hash || '');
    if (!/^#(sale|market)/.test(h)) return;
    const id = h.startsWith('#sale=') ? h.slice(6) : null, v = $('#mktView');
    if (v && !v.hidden) { const top = M.stack[M.stack.length - 1]; if ((id && top && top.id === id) || (!id && top && top.p === 'dir')) return; }
    open(id ? { p: 'item', id } : { p: 'dir' });
    if (id) M.stack.unshift({ p: 'dir' });
  }
  function boot() {
    document.addEventListener('click', e => {
      const el = e.target.closest('[data-market]'); if (!el || el.closest('#mktView')) return;
      e.preventDefault(); e.stopPropagation();
      const v = el.dataset.market;
      if (v === 'sell') sell(); else if (v) { open({ p: 'dir' }); push({ p: 'item', id: v }); } else open();
    }, true);
    addEventListener('keydown', e => { if (e.key === 'Escape' && $('#mktView') && !$('#mktView').hidden && !($('#dmView') && !$('#dmView').hidden)) back(); });
    addEventListener('hashchange', route);
    let tries = 0;
    const wait = setInterval(() => {
      const c = C();
      if (c && c.on) { clearInterval(wait); load().then(() => { route(); if (document.body.dataset.view === 'today' && window.UX && UX.render) UX.render('today', $('#sv-today')); }); }
      else if (++tries > 60) { clearInterval(wait); route(); }
    }, 500);
    setInterval(() => { if (!document.hidden && M.loaded) load(true).then(() => { const v = $('#mktView'); if (v && !v.hidden && M.stack[M.stack.length - 1].p === 'dir') render(false); }); }, 5 * 60e3);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  return { M, open, close, sell, load, todayHTML };
})();
window.Market = Market;
